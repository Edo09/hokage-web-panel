import { Link } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import type { ClientSummary } from '@/types';
import { avatarColor, cn, initials } from '@/lib/utils';
import { lastDays, type AttentionItem, type AttentionTone, type ClientPulse } from '@/lib/insights';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

const TONE: Record<AttentionTone, string> = {
  danger: 'bg-destructive/15 text-destructive',
  warning: 'bg-warning/15 text-warning',
  info: 'bg-secondary/15 text-secondary',
  success: 'bg-success/15 text-success',
};

/** Weekday initial of a YYYY-MM-DD key (L M X J V S D). */
const dayLetter = (key: string) => 'DLMXJVS'[new Date(`${key}T00:00:00`).getDay()];

// The consistency grid's columns: name, the days (7 on phones, 14 from sm), total.
const GRID_COLS =
  '[grid-template-columns:96px_repeat(7,minmax(0,1fr))_24px] sm:[grid-template-columns:112px_repeat(14,minmax(0,1fr))_28px]';

const nameOf = (c: ClientSummary) => c.display_name ?? c.email;

/** "Hoy necesita tu atención": one row per actionable fact, most urgent first,
 *  each with the one action that resolves it. */
export function AttentionList({ items, loading }: { items: AttentionItem[] | null; loading: boolean }) {
  const shown = items?.slice(0, 8) ?? [];
  const more = (items?.length ?? 0) - shown.length;

  return (
    <Card className="flex flex-col">
      <CardHeader className="flex-row items-baseline justify-between space-y-0">
        <CardTitle>Hoy necesita tu atención</CardTitle>
        <span className="text-xs text-faint">{items ? `${items.length} pendientes` : ' '}</span>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {loading || !items ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[62px] rounded-xl" />)
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <CheckCircle2 className="h-7 w-7 text-success" strokeWidth={1.8} />
            <p className="text-sm font-semibold">Todo al día</p>
            <p className="text-[13px] text-muted-foreground">Nada que atender hoy.</p>
          </div>
        ) : (
          <>
            {shown.map((it, i) => (
              <div key={i} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-background px-3 py-2.5">
                <span
                  aria-hidden="true"
                  className={cn('flex h-10 w-10 flex-none items-center justify-center rounded-full text-[13px] font-bold', TONE[it.tone])}
                >
                  {initials(nameOf(it.client))}
                </span>
                <div className="min-w-0 flex-1 basis-[calc(100%-52px)] sm:basis-0">
                  <div className="truncate text-sm font-semibold">
                    <Link to={`/clients/${it.client.id}`} className="hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      {nameOf(it.client)}
                    </Link>{' '}
                    · {it.title}
                  </div>
                  <div className="truncate text-[13px] text-muted-foreground">{it.detail}</div>
                </div>
                <Button variant="outline" size="sm" className="ml-[52px] h-9 flex-none sm:ml-0" asChild>
                  {it.action.external ? (
                    <a href={it.action.href} target="_blank" rel="noreferrer">
                      {it.action.label}
                    </a>
                  ) : (
                    <Link to={it.action.href}>{it.action.label}</Link>
                  )}
                </Button>
              </div>
            ))}
            {more > 0 && <p className="px-1 text-xs text-faint">y {more} más…</p>}
          </>
        )}
      </CardContent>
    </Card>
  );
}

/** Clients × last 14 days: did they train that day. Most active first. */
export function ConsistencyGrid({
  clients,
  pulse,
  loading,
}: {
  clients: ClientSummary[] | undefined;
  pulse: Map<string, ClientPulse> | null;
  loading: boolean;
}) {
  const days = lastDays(14);
  const today = days[days.length - 1];
  const rows = (clients ?? [])
    .filter((c) => c.membership?.status !== 'cancelled')
    .map((c) => {
      const active = pulse?.get(c.id)?.activeDays ?? new Set<string>();
      return { c, active, count: days.filter((d) => active.has(d)).length };
    })
    .sort((a, b) => b.count - a.count || nameOf(a.c).localeCompare(nameOf(b.c), 'es'))
    .slice(0, 12);

  return (
    <Card className="flex flex-col">
      <CardHeader className="flex-row items-baseline justify-between space-y-0">
        <CardTitle>Constancia</CardTitle>
        <span className="text-xs text-faint">
          últimos <span className="sm:hidden">7</span>
          <span className="hidden sm:inline">14</span> días
        </span>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-2">
        {loading || !pulse ? (
          <Skeleton className="h-[220px] rounded-xl" />
        ) : rows.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-muted-foreground">Aún no hay clientes.</p>
        ) : (
          <>
            <div role="table" aria-label="Días entrenados por cliente" className="flex flex-col gap-1">
              {/* Weekday initials; each cell also names its date for screen readers. */}
              <div aria-hidden="true" className={cn('grid items-center gap-1 text-xs text-faint', GRID_COLS)}>
                <span />
                {days.map((d, di) => (
                  <span key={d} className={cn('text-center', di < days.length - 7 && 'hidden sm:block', d === today && 'font-semibold text-foreground')}>
                    {dayLetter(d)}
                  </span>
                ))}
                <span />
              </div>
              {rows.map(({ c, active, count }) => (
                <div role="row" key={c.id} className={cn('grid items-center gap-1', GRID_COLS)}>
                  <Link
                    role="rowheader"
                    to={`/clients/${c.id}`}
                    className="flex min-w-0 items-center gap-1.5 truncate text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span aria-hidden="true" className="h-2 w-2 flex-none rounded-full" style={{ background: avatarColor(c.id) }} />
                    <span className="truncate">{nameOf(c)}</span>
                  </Link>
                  {days.map((d, di) => (
                    <span
                      role="cell"
                      key={d}
                      title={`${d}${active.has(d) ? ' · entrenó' : ''}`}
                      aria-label={active.has(d) ? `${d}: entrenó` : `${d}: sin sesión`}
                      className={cn(
                        'h-5 rounded-[3px]',
                        di < days.length - 7 && 'hidden sm:block',
                        active.has(d) ? 'bg-success' : 'bg-muted',
                        d === today && 'outline outline-1 outline-offset-1 outline-border-strong',
                      )}
                    />
                  ))}
                  <span role="cell" className="text-right text-xs font-semibold tabular-nums">
                    {count}
                  </span>
                </div>
              ))}
            </div>
            <div className="mt-auto flex items-center gap-4 pt-2 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-[3px] bg-success" /> Entrenó
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-[3px] bg-muted" /> Sin sesión
              </span>
              <Link to="/clients" className="ml-auto text-[13px] font-semibold text-foreground underline decoration-border-strong underline-offset-4 hover:decoration-foreground">
                Todos los clientes
              </Link>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
