import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, AlertCircle, CheckCircle2, Dumbbell, Medal, Plus, Users } from 'lucide-react';
import { listClientSummaries } from '@/services/clients';
import { getRecentActivity } from '@/services/tracking';
import { getRosterActivity } from '@/services/insights';
import { isActiveClient } from '@/lib/access';
import { activeClientsPerWeek, ACTIVITY_WORDS, coachDay, trendWeeks } from '@/lib/client-activity';
import { buildAttention, buildPulse, lastDays, weeklyAdherence } from '@/lib/insights';
import { AttentionList, ConsistencyGrid } from '@/components/dashboard/AttentionPanels';
import { qk } from '@/lib/queryClient';
import { avatarColor, daysDiff, monthAbbr, relTime } from '@/lib/utils';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { InfoTip } from '@/components/ui/info-tip';
import { Skeleton } from '@/components/ui/skeleton';
import { StatTile } from '@/components/shared/StatTile';
import { Avatar } from '@/components/shared/Avatar';
import { EmptyState } from '@/components/shared/EmptyState';
import { TrendAreaChart, WeeklyBarChart, type WeekBar } from '@/components/shared/charts';
import { AddClientDialog } from '@/components/shared/AddClientDialog';

interface FeedItem {
  clientId: string;
  clientName: string;
  /** What they did, then what it was done to. */
  verb: string;
  subject: string;
  kind: 'done' | 'trained';
  time: string;
  date: number;
}

export default function Dashboard() {
  const clientsQuery = useQuery({ queryKey: qk.clientSummaries, queryFn: listClientSummaries });
  const activityQuery = useQuery({ queryKey: qk.recentActivity, queryFn: () => getRecentActivity() });
  const rosterQuery = useQuery({ queryKey: qk.rosterActivity, queryFn: getRosterActivity });
  const queryClient = useQueryClient();
  const [addOpen, setAddOpen] = useState(false);

  const clients = clientsQuery.data;
  const activity = activityQuery.data;
  const isError = clientsQuery.isError || activityQuery.isError || rosterQuery.isError;

  // Per-client training/nutrition facts → the attention list and grid.
  const pulse = useMemo(() => (rosterQuery.data ? buildPulse(rosterQuery.data) : null), [rosterQuery.data]);
  const attention = useMemo(() => (clients && pulse ? buildAttention(clients, pulse) : null), [clients, pulse]);

  const onCreated = () => queryClient.invalidateQueries({ queryKey: qk.clientSummaries });

  // «Clientes activos», the 12-week line: the clients with any activity each
  // week, by the same rule as «Última actividad» in the clients list. No history
  // of memberships exists to count.
  const today = coachDay(new Date());
  const weeks = useMemo(() => trendWeeks(today), [today]);
  const trend = useMemo(
    () => (clients && rosterQuery.data ? activeClientsPerWeek(rosterQuery.data, clients.map((c) => c.id), weeks) : null),
    [clients, rosterQuery.data, weeks],
  );
  // The months under it, each one once.
  const monthTicks = useMemo(() => weeks.map(monthAbbr).filter((month, i, all) => month !== all[i - 1]), [weeks]);

  const stats = useMemo(() => {
    if (!clients) return null;
    // «Clientes activos»: the active memberships while Premium is not enforced
    // (clients with no membership are not counted, as always), access once it is.
    const active = clients.filter(isActiveClient);
    const paused = clients.filter((c) => c.membership?.status === 'paused');
    // Expiring is about the coach's own membership dates, whoever else has access.
    const expiring = clients.filter((c) => {
      if (c.membership?.status !== 'active' || !c.membership.expires_at) return false;
      const d = daysDiff(c.membership.expires_at);
      return d >= 0 && d <= 7;
    });
    // Training days (program sets/check-offs + legacy routine logs), one per
    // client per day — the old count only saw legacy routine logs.
    const clientDays: string[] = [];
    for (const p of pulse?.values() ?? []) clientDays.push(...p.activeDays);
    const weekStarts = Array.from({ length: 8 }, (_, i) => lastDays(7 * (8 - i))[0]);
    const weekBars: WeekBar[] = weekStarts.map((start, i) => {
      const end = i === 7 ? '9999' : weekStarts[i + 1];
      return {
        label: i === 7 ? 'Esta' : `-${7 - i}`,
        value: clientDays.filter((d) => d >= start && d < end).length,
        current: i === 7,
      };
    });
    const adherence = pulse ? weeklyAdherence(pulse) : null;
    const records = [...(pulse?.values() ?? [])].filter((p) => p.record).length;

    return { active, paused, expiring, weekBars, adherence, records };
  }, [clients, pulse]);

  // Feed merges legacy routine completions (workout_logs, via summaries) with
  // PROGRAM activity (exercise check-offs + set logs) — the latter was the gap:
  // coaches saw nothing here while clients trained programs in the app.
  const feed: FeedItem[] = useMemo(() => {
    const legacy: FeedItem[] = (clients ?? []).flatMap((c) => {
      const clientName = c.display_name ?? c.email;
      return c.logs.map((l) => ({
        clientId: c.id,
        clientName,
        verb: 'completó',
        subject: l.routine_name,
        kind: 'done' as const,
        time: relTime(l.date),
        date: new Date(l.date).getTime(),
      }));
    });
    const program: FeedItem[] = (activity ?? []).map((a) => ({
      clientId: a.clientId,
      clientName: a.clientName,
      verb: a.kind === 'completion' ? 'marcó como hecho' : 'registró series de',
      subject: a.exerciseName,
      kind: a.kind === 'completion' ? ('done' as const) : ('trained' as const),
      time: relTime(a.at),
      date: new Date(a.at).getTime(),
    }));
    return [...legacy, ...program].sort((a, b) => b.date - a.date).slice(0, 8);
  }, [clients, activity]);

  if (isError) {
    return (
      <Card className="animate-fade-up">
        <EmptyState
          icon={AlertCircle}
          title="No se pudo cargar el panel"
          description="Hubo un problema al cargar los datos. Revisa tu conexión e inténtalo de nuevo."
        >
          <Button
            variant="outline"
            onClick={() => {
              void clientsQuery.refetch();
              void rosterQuery.refetch();
            }}
            className="mt-1"
          >
            Reintentar
          </Button>
        </EmptyState>
      </Card>
    );
  }

  return (
    <div className="flex animate-fade-up flex-col gap-4 sm:gap-5">
      {/* The two things a coach starts from, first on every screen size. */}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="outline" asChild>
          <Link to="/programs">
            <Dumbbell strokeWidth={1.8} />
            Crear programa
          </Link>
        </Button>
        <Button onClick={() => setAddOpen(true)}>
          <Plus strokeWidth={2.5} />
          Añadir cliente
        </Button>
      </div>

      {/* KPI tiles: two across on a phone, so the day's list stays near the top. */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        {!stats || !clients ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[104px] rounded-2xl sm:h-[116px]" />)
        ) : (
          <>
            <StatTile
              label="Clientes activos"
              value={stats.active.length}
              sub={`${clients.length} en total · ${stats.paused.length} en pausa`}
              icon={Users}
              tone="primary"
            />
            <StatTile
              label="Adherencia · 7 días"
              value={
                stats.adherence && stats.adherence.planned > 0
                  ? `${Math.round((stats.adherence.done / stats.adherence.planned) * 100)} %`
                  : '—'
              }
              sub={
                stats.adherence && stats.adherence.planned > 0
                  ? `${stats.adherence.done} de ${stats.adherence.planned} sesiones del plan`
                  : 'Sin programas activos'
              }
              icon={Activity}
              tone="success"
            />
            <StatTile
              label="Récords esta semana"
              value={pulse ? stats.records : '—'}
              sub="clientes que superaron su mejor marca"
              icon={Medal}
              tone="secondary"
            />
            <StatTile
              label="Vencen en 7 días"
              value={stats.expiring.length}
              sub={stats.expiring.length ? 'Requieren renovación' : 'Todo al día'}
              subTone={stats.expiring.length ? 'warning' : 'muted'}
              icon={AlertCircle}
              tone="warning"
              to="/memberships?filter=expiring"
            />
          </>
        )}
      </div>

      {/* What needs the coach today + who's showing up */}
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <AttentionList items={attention} loading={clientsQuery.isPending || rosterQuery.isPending} />
        <ConsistencyGrid clients={clients} pulse={pulse} loading={clientsQuery.isPending || rosterQuery.isPending} />
      </div>

      {/* Charts */}
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))' }}>
        <Card>
          <CardHeader className="flex-row items-baseline justify-between space-y-0">
            <div className="flex items-center gap-1.5">
              <CardTitle>Clientes activos</CardTitle>
              <InfoTip label="A quién cuenta esta gráfica">
                Cuántos clientes registraron algo en la app cada semana: {ACTIVITY_WORDS}.
              </InfoTip>
            </div>
            <span className="text-xs text-faint">últimas 12 semanas</span>
          </CardHeader>
          <CardContent>
            {trend ? <TrendAreaChart data={trend} /> : <Skeleton className="h-[150px] rounded-xl" />}
            <div className="mt-2 flex justify-between text-xs text-faint">
              {monthTicks.map((mo, i) => (
                <span key={i}>{mo}</span>
              ))}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex-row items-baseline justify-between space-y-0">
            <CardTitle>Entrenos por semana</CardTitle>
            <span className="text-xs text-faint">todos los clientes</span>
          </CardHeader>
          <CardContent>
            {stats ? <WeeklyBarChart data={stats.weekBars} /> : <Skeleton className="h-[150px] rounded-xl" />}
          </CardContent>
        </Card>
      </div>

      {/* Recent activity */}
      <Card>
        <CardHeader>
          <CardTitle>Actividad reciente</CardTitle>
        </CardHeader>
        <CardContent>
          {!stats || activityQuery.isPending ? (
            <div className="flex flex-col gap-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3">
                  <Skeleton className="h-[34px] w-[34px] rounded-full" />
                  <Skeleton className="h-3 flex-1 rounded-md" />
                </div>
              ))}
            </div>
          ) : feed.length === 0 ? (
            <EmptyState
              icon={Activity}
              title="Sin actividad todavía"
              description="Aquí verás lo que hacen tus clientes."
              className="py-6"
            >
              {clients?.length === 0 && (
                <Button variant="outline" onClick={() => setAddOpen(true)}>
                  <Plus strokeWidth={2.5} /> Añadir cliente
                </Button>
              )}
            </EmptyState>
          ) : (
            <div className="flex flex-col">
              {feed.map((a, i) => (
                <div key={i} className="flex items-center gap-3 border-b border-border px-0.5 py-[11px] last:border-b-0">
                  <Avatar name={a.clientName} color={avatarColor(a.clientId)} size={34} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{a.clientName}</span>
                    <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                      {a.kind === 'done' ? (
                        <CheckCircle2 className="h-3.5 w-3.5 flex-none text-success" strokeWidth={2} aria-hidden="true" />
                      ) : (
                        <Dumbbell className="h-3.5 w-3.5 flex-none text-secondary" strokeWidth={2} aria-hidden="true" />
                      )}
                      <span className="truncate">
                        {a.verb} «{a.subject}»
                      </span>
                    </span>
                  </span>
                  <span className="flex-none text-xs text-faint">{a.time}</span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <AddClientDialog open={addOpen} onOpenChange={setAddOpen} onCreated={onCreated} />
    </div>
  );
}
