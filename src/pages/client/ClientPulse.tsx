import { useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Dumbbell, Scale, type LucideIcon } from 'lucide-react';
import { getClientNote, saveClientNote } from '@/services/clients';
import { errorMessage } from '@/lib/dbError';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import type { ClientWithMeta, SetLogWithContext } from '@/types';
import { listProgramsForClient } from '@/services/programs';
import { getClientCompletions, getClientMeasurements, getClientSetLogs, getClientSupplementDays } from '@/services/tracking';
import { keyDaysAgo, toKey } from '@/services/insights';
import { qk } from '@/lib/queryClient';
import { cn, fmtShort } from '@/lib/utils';
import { formatWeight, kgToDisplay } from '@/lib/weightUnit';
import { nonEmptyMeals } from '@/lib/mealRegistrations';
import { useWeightUnit } from '@/hooks/useWeightUnit';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { TrendAreaChart } from '@/components/shared/charts';
import { GoLink } from '@/components/shared/GoLink';

/*
 * The client at a glance, on Resumen: where they are in their block, what
 * they did last session against the prescription, how consistent the last 4
 * weeks were, and where their weight is going. Reads the same queries the
 * Programas / Seguimiento / Progreso tabs use, so the data is shared.
 *
 * Renders grid items, not a box of its own: the first two rows of Resumen's
 * card grid (OverviewTab: 2 columns from md, 3 from xl). Each row is full at
 * both widths, so no card leaves a hole beside it.
 */

const DAY = 86_400_000;
const keyToDate = (k: string) => {
  const [y, m, d] = k.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
};

export function ClientPulse({ client, onGoTab }: { client: ClientWithMeta; onGoTab: (tab: string) => void }) {
  const programs = useQuery({ queryKey: qk.programs(client.id), queryFn: () => listProgramsForClient(client.id) });
  const setLogs = useQuery({ queryKey: qk.setLogs(client.id), queryFn: () => getClientSetLogs(client.id) });
  const completions = useQuery({ queryKey: qk.completions(client.id), queryFn: () => getClientCompletions(client.id) });
  const measurements = useQuery({ queryKey: qk.measurements(client.id), queryFn: () => getClientMeasurements(client.id) });
  const supplementDays = useQuery({
    queryKey: qk.supplementDays(client.id),
    queryFn: () => getClientSupplementDays(client.id, keyDaysAgo(27)),
  });

  const program = programs.data?.find((p) => p.status === 'active') ?? null;

  /** Every day with program or legacy training activity. */
  const activeDays = useMemo(() => {
    const s = new Set<string>();
    for (const l of setLogs.data ?? []) s.add(l.date.slice(0, 10));
    for (const c of completions.data ?? []) s.add(toKey(new Date(c.completed_at)));
    for (const l of client.logs) s.add(l.date.slice(0, 10));
    return s;
  }, [setLogs.data, completions.data, client.logs]);

  const loading = programs.isPending || setLogs.isPending || completions.isPending;

  // xl: block (2) + adherence, then last session (2) + weight. md: the wide
  // cards and adherence take a row each; weight shares one with Métricas.
  return (
    <>
      <BlockTimeline
        className="min-w-0 md:col-span-2"
        program={program}
        activeDays={activeDays}
        loading={loading}
        onGoTab={onGoTab}
      />
      <Adherence
        className="md:col-span-2 xl:col-span-1"
        client={client}
        daysPerWeek={program ? Math.max(1, program.program_days.length) : client.days_per_week}
        activeDays={activeDays}
        supplementDays={supplementDays.data ?? null}
        hasSupplementPlan={client.supplementPlans.some((p) => p.status === 'active')}
        loading={loading}
      />
      <LastSession className="min-w-0 md:col-span-2" logs={setLogs.data} loading={setLogs.isPending} onGoTab={onGoTab} />
      <WeightCard data={measurements.data} loading={measurements.isPending} onGoTab={onGoTab} />
    </>
  );
}

/* ---------------------------------------------------------------- timeline */

function BlockTimeline({
  program,
  activeDays,
  loading,
  onGoTab,
  className,
}: {
  className?: string;
  program: { name: string; start_date: string; duration_weeks: number; program_days: unknown[]; program_weeks: { week_number: number; label: string | null; is_deload: boolean }[] } | null;
  activeDays: Set<string>;
  loading: boolean;
  onGoTab: (tab: string) => void;
}) {
  if (loading) return <Skeleton className={cn('h-[170px] rounded-2xl', className)} />;
  if (!program) {
    return (
      <Card className={className}>
        <CardHeader className="flex-row items-baseline justify-between space-y-0">
          <CardTitle>Sin bloque activo</CardTitle>
          <GoLink onClick={() => onGoTab('programs')} className="-mr-2 gap-1 px-2 text-[13px]">
            Asignar programa
          </GoLink>
        </CardHeader>
        <CardContent>
          <Empty icon={Dumbbell}>Sin programa, no hay semanas que seguir.</Empty>
        </CardContent>
      </Card>
    );
  }

  const start = keyToDate(program.start_date);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const current = Math.floor((today.getTime() - start.getTime()) / DAY / 7) + 1;
  const perWeek = Math.max(1, program.program_days.length);
  const weeks = Array.from({ length: program.duration_weeks }, (_, i) => {
    const from = new Date(start.getTime() + i * 7 * DAY);
    let done = 0;
    for (let d = 0; d < 7; d++) if (activeDays.has(toKey(new Date(from.getTime() + d * DAY)))) done++;
    const meta = program.program_weeks.find((w) => w.week_number === i + 1);
    return { n: i + 1, done, label: meta?.label ?? null, deload: meta?.is_deload ?? false };
  });

  return (
    <Card className={className}>
      <CardHeader className="flex-row items-baseline justify-between gap-3 space-y-0">
        <div className="min-w-0">
          <CardTitle className="truncate">{program.name}</CardTitle>
          <p className="mt-1 text-xs text-faint">
            {current < 1
              ? `Empieza el ${fmtShort(program.start_date)}`
              : current > program.duration_weeks
                ? `Terminó · ${program.duration_weeks} semanas`
                : `Semana ${current} de ${program.duration_weeks} · empezó el ${fmtShort(program.start_date)}`}
          </p>
        </div>
        <GoLink onClick={() => onGoTab('programs')} className="-mr-2 flex-none gap-1 px-2 text-[13px]">
          Ver o editar
        </GoLink>
      </CardHeader>
      <CardContent>
        <ol className="grid grid-cols-4 gap-1.5 sm:grid-cols-6 lg:grid-cols-8">
          {weeks.map((w) => {
            const past = w.n < current;
            const now = w.n === current;
            const good = w.done >= perWeek;
            return (
              <li
                key={w.n}
                className={cn(
                  'flex min-w-0 flex-col gap-0.5 overflow-hidden rounded-lg border p-2',
                  now ? 'border-2 border-primary bg-primary/10' : past ? (good ? 'border-success/40 bg-success/10' : 'border-warning/40 bg-warning/10') : 'border-border bg-background',
                  w.deload && !now && 'border-dashed',
                )}
              >
                <span className="truncate text-[13px] font-semibold">Sem {w.n}</span>
                <span className={cn('truncate text-xs font-semibold tabular-nums', past ? (good ? 'text-success' : 'text-warning') : now ? 'text-foreground' : 'text-faint')}>
                  {past || now ? `${w.done}/${perWeek} días` : w.deload ? 'Descarga' : (w.label ?? '—')}
                </span>
              </li>
            );
          })}
        </ol>
      </CardContent>
    </Card>
  );
}

/* ------------------------------------------------------------ last session */

const exName = (l: SetLogWithContext) => l.program_exercise?.exercise?.name ?? l.program_exercise?.custom_name ?? l.exercise_name ?? 'Ejercicio';

/** A quiet "nothing here yet" line with an icon, for a card with no data. */
function Empty({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
      <Icon className="h-4 w-4 flex-none text-faint" strokeWidth={1.8} aria-hidden="true" />
      {children}
    </p>
  );
}

function LastSession({
  logs,
  loading,
  onGoTab,
  className,
}: {
  logs: SetLogWithContext[] | undefined;
  loading: boolean;
  onGoTab: (tab: string) => void;
  className?: string;
}) {
  const { unit } = useWeightUnit();
  if (loading) return <Skeleton className={cn('h-[220px] rounded-2xl', className)} />;
  const withData = (logs ?? []).filter((l) => l.weight_kg != null || l.reps != null);
  if (withData.length === 0) {
    return (
      <Card className={className}>
        <CardHeader>
          <CardTitle>Última sesión</CardTitle>
        </CardHeader>
        <CardContent>
          <Empty icon={Dumbbell}>Aún no ha registrado series en la app.</Empty>
        </CardContent>
      </Card>
    );
  }

  const lastDate = withData.reduce((m, l) => (l.date > m ? l.date : m), withData[0].date);
  const session = withData.filter((l) => l.date === lastDate);
  const groups = new Map<string, SetLogWithContext[]>();
  for (const l of session) {
    const k = exName(l);
    groups.set(k, [...(groups.get(k) ?? []), l].sort((a, b) => a.set_index - b.set_index));
  }

  /** Best weight for the same exercise the last time it was done in an
   *  EARLIER program week (progression is week over week); falls back to the
   *  most recent earlier day for logs without a comparable week. */
  const previousBest = (name: string, week: number): number | null => {
    const same = withData.filter((l) => exName(l) === name && l.date < lastDate && l.weight_kg != null);
    const prevWeeks = same.filter((l) => l.week_number < week);
    const earlier = prevWeeks.length > 0 ? prevWeeks : same;
    if (earlier.length === 0) return null;
    const d = earlier.reduce((m, l) => (l.date > m ? l.date : m), earlier[0].date);
    return Math.max(...earlier.filter((l) => l.date === d).map((l) => l.weight_kg!));
  };

  const w = (kg: number | null) => (kg == null ? '—' : String(Math.round(kgToDisplay(kg, unit) * 10) / 10));

  const rows = [...groups.entries()].map(([name, sets]) => {
    const pe = sets[0].program_exercise;
    const reps = pe ? (pe.rep_min != null && pe.rep_max != null && pe.rep_min !== pe.rep_max ? `${pe.rep_min}–${pe.rep_max}` : String(pe.rep_max ?? pe.rep_min ?? '—')) : '—';
    const top = Math.max(...sets.map((s) => s.weight_kg ?? 0));
    const prev = previousBest(name, sets[0].week_number);
    const delta = prev != null && top > 0 ? kgToDisplay(top - prev, unit) : null;
    return {
      name,
      plan: pe ? `${pe.sets} × ${reps}${pe.is_unilateral ? ' / lado' : ''}` : '—',
      done: `${w(sets[0].weight_kg)} × ${sets.map((s) => s.reps ?? '—').join(', ')}`,
      deltaText: delta == null ? '—' : delta === 0 ? '=' : `${delta > 0 ? '+' : ''}${Math.round(delta * 10) / 10} ${unit}`,
      deltaClass: delta == null ? 'text-faint' : delta > 0 ? 'text-success' : delta < 0 ? 'text-warning' : 'text-muted-foreground',
    };
  });

  return (
    <Card className={className}>
      <CardHeader className="flex-row items-baseline justify-between space-y-0">
        <CardTitle>Última sesión vs. plan</CardTitle>
        <span className="text-xs text-faint">{fmtShort(lastDate)}</span>
      </CardHeader>
      <CardContent>
        {/* A table from md; on phones each exercise folds into three short lines. */}
        <table className="hidden w-full text-[13px] md:table">
          <thead>
            <tr className="border-b border-border text-left text-xs font-medium text-faint">
              <th className="py-2 pr-3 font-medium">Ejercicio</th>
              <th className="py-2 pr-3 font-medium">Plan</th>
              <th className="py-2 pr-3 font-medium">Hecho ({unit})</th>
              <th className="py-2 font-medium">Vs. semana anterior</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name} className="border-b border-border last:border-0">
                <td className="py-2.5 pr-3 font-semibold">{r.name}</td>
                <td className="py-2.5 pr-3 text-muted-foreground">{r.plan}</td>
                <td className="py-2.5 pr-3 tabular-nums">{r.done}</td>
                <td className={cn('py-2.5 font-semibold tabular-nums', r.deltaClass)}>{r.deltaText}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <ul className="flex flex-col md:hidden">
          {rows.map((r) => (
            <li key={r.name} className="border-b border-border py-2.5 last:border-0">
              <div className="text-sm font-semibold">{r.name}</div>
              <div className="text-xs text-muted-foreground">{r.plan}</div>
              <div className="mt-1 flex items-baseline justify-between gap-3 text-[13px]">
                <span className="tabular-nums">
                  {r.done} <span className="text-xs text-faint">{unit}</span>
                </span>
                <span className={cn('font-semibold tabular-nums', r.deltaClass)}>{r.deltaText}</span>
              </div>
            </li>
          ))}
        </ul>
        <GoLink onClick={() => onGoTab('tracking')} className="-ml-2 mt-1 w-fit gap-1 px-2 text-[13px]">
          Ver todo el seguimiento
        </GoLink>
      </CardContent>
    </Card>
  );
}

/* --------------------------------------------------------------- adherence */

function Adherence({
  client,
  daysPerWeek,
  activeDays,
  supplementDays,
  hasSupplementPlan,
  loading,
  className,
}: {
  className?: string;
  client: ClientWithMeta;
  daysPerWeek: number | null;
  activeDays: Set<string>;
  supplementDays: string[] | null;
  hasSupplementPlan: boolean;
  loading: boolean;
}) {
  if (loading) return <Skeleton className={cn('h-[170px] rounded-2xl', className)} />;
  const window28 = new Set(Array.from({ length: 28 }, (_, i) => keyDaysAgo(i)));
  const trained = [...activeDays].filter((d) => window28.has(d)).length;
  const planned = daysPerWeek ? daysPerWeek * 4 : null;
  const pct = planned ? Math.min(100, Math.round((trained / planned) * 100)) : null;
  // Any registration counts, «No la comí» included; containers emptied by an
  // undo don't.
  const mealDays = new Set(
    nonEmptyMeals(client.meals)
      .filter((m) => window28.has(m.date.slice(0, 10)))
      .map((m) => m.date.slice(0, 10)),
  ).size;

  const R = 46;
  const C = 2 * Math.PI * R;

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>Adherencia · 4 semanas</CardTitle>
      </CardHeader>
      <CardContent className="flex items-center gap-5">
        <svg width="112" height="112" viewBox="0 0 112 112" role="img" aria-label={pct != null ? `Adherencia ${pct} %` : 'Sin plan de días'} className="flex-none">
          <circle cx="56" cy="56" r={R} fill="none" stroke="hsl(var(--muted))" strokeWidth="10" />
          {pct != null && (
            <circle
              cx="56"
              cy="56"
              r={R}
              fill="none"
              stroke={pct >= 80 ? 'hsl(var(--success))' : 'hsl(var(--warning))'}
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={`${(C * pct) / 100} ${C}`}
              transform="rotate(-90 56 56)"
            />
          )}
          <text x="56" y="62" textAnchor="middle" className="fill-foreground font-display" fontSize="26">
            {pct != null ? `${pct}%` : '—'}
          </text>
        </svg>
        <dl className="flex min-w-0 flex-1 flex-col gap-2 text-[13px]">
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">Entrenos</dt>
            <dd className="font-semibold tabular-nums">{planned ? `${trained} / ${planned}` : trained}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">Días con comidas</dt>
            <dd className="font-semibold tabular-nums">{mealDays} / 28</dd>
          </div>
          {hasSupplementPlan && (
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">Días con suplementos</dt>
              <dd className="font-semibold tabular-nums">{supplementDays ? `${supplementDays.length} / 28` : '—'}</dd>
            </div>
          )}
        </dl>
      </CardContent>
    </Card>
  );
}

/* ------------------------------------------------------------------ weight */

function WeightCard({
  data,
  loading,
  onGoTab,
}: {
  data: { measured_on: string; weight_kg: number | null }[] | undefined;
  loading: boolean;
  onGoTab: (tab: string) => void;
}) {
  const { unit } = useWeightUnit();
  if (loading) return <Skeleton className="h-[190px] rounded-2xl" />;
  const rows = (data ?? []).filter((r) => r.weight_kg != null);
  const latest = rows.at(-1);
  const cutoff = keyDaysAgo(30);
  const base = rows.find((r) => r.measured_on >= cutoff) ?? rows[0];
  const delta = latest && base && latest !== base ? kgToDisplay(latest.weight_kg! - base.weight_kg!, unit) : null;
  const series = rows.slice(-12).map((r) => Math.round(kgToDisplay(r.weight_kg!, unit) * 10) / 10);

  return (
    <Card className="flex flex-col">
      <CardHeader className="flex-row items-baseline justify-between space-y-0">
        <CardTitle>Peso corporal</CardTitle>
        {delta != null && (
          <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-semibold tabular-nums">
            {delta > 0 ? '+' : ''}
            {Math.round(delta * 10) / 10} {unit} · 30 d
          </span>
        )}
      </CardHeader>
      <CardContent className="flex flex-1 flex-col">
        {!latest ? (
          <Empty icon={Scale}>Aún no ha registrado su peso.</Empty>
        ) : (
          <>
            <div className="display text-[30px]">{formatWeight(latest.weight_kg, unit)}</div>
            <div className="mt-1 text-xs text-faint">Último registro: {fmtShort(latest.measured_on)}</div>
            {series.length >= 2 && (
              <div className="mt-2">
                <TrendAreaChart data={series} />
              </div>
            )}
          </>
        )}
        {/* Keeps the link at the bottom when the row is taller */}
        <div className="flex-1" />
        <GoLink onClick={() => onGoTab('progress')} className="-ml-2 mt-1 w-fit gap-1 px-2 text-[13px]">
          Ver medidas
        </GoLink>
      </CardContent>
    </Card>
  );
}

/* ------------------------------------------------------------- coach notes */

/** Private to the coach (client_notes has coach-only RLS): injuries, context,
 *  reminders. Saved explicitly, not on every keystroke. The text box grows
 *  to the height of its grid row. */
export function CoachNotes({ clientId, className }: { clientId: string; className?: string }) {
  const queryClient = useQueryClient();
  const note = useQuery({ queryKey: qk.clientNote(clientId), queryFn: () => getClientNote(clientId) });
  // Only the coach's unsaved edit lives in state; otherwise show the saved note.
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? note.data ?? '';

  const save = useMutation({
    mutationFn: () => saveClientNote(clientId, text.trim()),
    onSuccess: () => {
      toast.success('Nota guardada');
      queryClient.setQueryData(qk.clientNote(clientId), text.trim());
      setDraft(null);
    },
    onError: (e) => toast.error(errorMessage(e, 'No se pudo guardar la nota')),
  });

  const dirty = typeof note.data === 'string' && text.trim() !== note.data.trim();

  return (
    <Card className={cn('flex flex-col', className)}>
      <CardHeader className="flex-row items-baseline justify-between space-y-0">
        <CardTitle>Notas privadas</CardTitle>
        <span className="text-xs text-faint">solo las ves tú</span>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-2.5">
        {note.isPending ? (
          <Skeleton className="h-24 rounded-xl" />
        ) : note.data === null ? (
          <p className="text-[13px] text-muted-foreground">Las notas no están disponibles por ahora.</p>
        ) : (
          <>
            <label htmlFor={`note-${clientId}`} className="sr-only">
              Notas privadas del coach
            </label>
            <Textarea
              id={`note-${clientId}`}
              rows={4}
              className="min-h-24 flex-1"
              placeholder="Lesiones, contexto, recordatorios… El cliente no lo ve."
              value={text}
              onChange={(e) => setDraft(e.target.value)}
            />
            <Button size="sm" className="w-fit" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? 'Guardando…' : 'Guardar nota'}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
