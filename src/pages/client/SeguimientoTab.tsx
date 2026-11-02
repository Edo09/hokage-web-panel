import { useId, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, AlertCircle, CheckCircle2, ChevronDown, TrendingUp } from 'lucide-react';
import type { ClientWithMeta, ExerciseCompletionWithContext, ProgramExerciseContext, SetLogWithContext } from '@/types';
import { getClientCompletions, getClientSetLogs } from '@/services/tracking';
import { qk } from '@/lib/queryClient';
import { cn, fmtShort, plural } from '@/lib/utils';
import { useWeightUnit } from '@/hooks/useWeightUnit';
import { formatWeight, type WeightUnit } from '@/lib/weightUnit';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { InfoTip } from '@/components/ui/info-tip';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/shared/EmptyState';
import { MuscleMap } from '@/components/muscles/MuscleMap';

/** Epley estimated 1RM; unilateral sets count the same load per side. */
const e1rm = (weight: number, reps: number): number => Math.round(weight * (1 + reps / 30));

const repRange = (a: number | null, b: number | null): string =>
  a != null && b != null ? (a === b ? `${a}` : `${a}–${b}`) : a != null ? `${a}+` : b != null ? `≤${b}` : '—';

interface ExGroup {
  key: string;
  name: string;
  program: string | null;
  presc: string;
  isUnilateral: boolean;
  /** Coach-prescribed RIR for this exercise ("2", "1–2" or "—"). Clients no
   *  longer report RIR — it's the target, so the set table shows that. */
  rirTarget: string;
  sets: SetLogWithContext[];
  /** Weeks the client checked this exercise done — independent of whether any
   *  set in that week has logged numbers (a client can check a day done
   *  without entering weight/reps). */
  completedWeeks: number[];
  lastDate: number;
  best: { weight: number; reps: number; e1rm: number } | null;
}

/** Logs whose prescription the coach removed survive detached (null
 *  program_exercise_id) and carry a snapshot of what they were — group those
 *  by that name so each removed exercise keeps its own card. */
const groupKey = (programExerciseId: string | null, snapshotName: string | null): string =>
  programExerciseId ?? `removed:${snapshotName ?? ''}`;

function ensureGroup(
  map: Map<string, ExGroup>,
  key: string,
  pe: ProgramExerciseContext | null,
  snapshot: { name: string | null; isUnilateral: boolean | null },
): ExGroup {
  let g = map.get(key);
  if (!g) {
    const rir = repRange(pe?.rir_min ?? null, pe?.rir_max ?? null);
    const parts = [`${pe?.sets ?? '—'}×${repRange(pe?.rep_min ?? null, pe?.rep_max ?? null)}`];
    if (rir !== '—') parts.push(`RIR ${rir}`);
    if (pe?.load_pct_1rm != null) parts.push(`${pe.load_pct_1rm}% 1RM`);
    g = {
      key,
      name: pe?.exercise?.name ?? pe?.custom_name ?? snapshot.name ?? 'Ejercicio',
      program: pe ? (pe.program_day?.program?.name ?? null) : 'Ya no está en el programa',
      presc: pe ? parts.join(' · ') : '—',
      isUnilateral: pe?.is_unilateral ?? snapshot.isUnilateral ?? false,
      rirTarget: rir,
      sets: [],
      completedWeeks: [],
      lastDate: 0,
      best: null,
    };
    map.set(key, g);
  }
  return g;
}

function buildGroups(
  logs: SetLogWithContext[],
  completions: ExerciseCompletionWithContext[],
): ExGroup[] {
  const map = new Map<string, ExGroup>();
  for (const log of logs) {
    const g = ensureGroup(map, groupKey(log.program_exercise_id, log.exercise_name), log.program_exercise, {
      name: log.exercise_name,
      isUnilateral: log.is_unilateral,
    });
    g.sets.push(log);
    // Bare 'YYYY-MM-DD' — fine for RELATIVE ordering (grouping sort only,
    // never displayed), unlike the display-path bug fixed in the summary below.
    const t = new Date(log.date).getTime();
    if (t > g.lastDate) g.lastDate = t;
    if (log.weight_kg != null && log.reps != null) {
      const est = e1rm(log.weight_kg, log.reps);
      if (!g.best || est > g.best.e1rm) g.best = { weight: log.weight_kg, reps: log.reps, e1rm: est };
    }
  }
  for (const c of completions) {
    const g = ensureGroup(map, groupKey(c.program_exercise_id, c.exercise_name), c.program_exercise, {
      name: c.exercise_name,
      isUnilateral: null,
    });
    g.completedWeeks.push(c.week_number);
    const t = new Date(c.completed_at).getTime(); // real timestamptz instant
    if (t > g.lastDate) g.lastDate = t;
  }
  // Deduped: detached rows of the same lift (e.g. prescribed on two days of a
  // program the coach later deleted) share one card and can repeat a week.
  for (const g of map.values()) g.completedWeeks = [...new Set(g.completedWeeks)].sort((a, b) => a - b);
  return [...map.values()].sort((a, b) => b.lastDate - a.lastDate);
}

const SET_GRID =
  'grid gap-1 [grid-template-columns:52px_32px_36px_minmax(64px,1fr)_36px_44px] sm:gap-1.5 sm:[grid-template-columns:64px_46px_44px_1fr_44px_44px]';

export function SeguimientoTab({ client }: { client: ClientWithMeta }) {
  const logsQuery = useQuery({ queryKey: qk.setLogs(client.id), queryFn: () => getClientSetLogs(client.id) });
  const complQuery = useQuery({
    queryKey: qk.completions(client.id),
    queryFn: () => getClientCompletions(client.id),
  });

  const { unit } = useWeightUnit();
  const logs = logsQuery.data;
  const completions = complQuery.data;
  const isPending = logsQuery.isPending || complQuery.isPending;
  const isError = logsQuery.isError || complQuery.isError;
  const refetchAll = () => {
    void logsQuery.refetch();
    void complQuery.refetch();
  };

  const groups = useMemo(() => (logs && completions ? buildGroups(logs, completions) : []), [logs, completions]);
  const summary = useMemo(() => {
    if (!logs || !completions || (logs.length === 0 && completions.length === 0)) return null;
    // Set-log dates are bare 'YYYY-MM-DD'; completion dates are full
    // timestamptz instants — mixed formats, so compare via real Date parsing
    // (fine for ORDERING only) but keep and display each row's ORIGINAL
    // string. Round-tripping the winner through `new Date(...).toISOString()`
    // is what caused the previous off-by-one-day display bug.
    let lastStr: string | null = null;
    let lastMs = -Infinity;
    for (const l of logs) {
      const ms = new Date(l.date).getTime();
      if (ms > lastMs) {
        lastMs = ms;
        lastStr = l.date;
      }
    }
    for (const c of completions) {
      const ms = new Date(c.completed_at).getTime();
      if (ms > lastMs) {
        lastMs = ms;
        lastStr = c.completed_at;
      }
    }
    return { totalSets: logs.length, totalCompletions: completions.length, exercises: groups.length, last: lastStr };
  }, [logs, completions, groups]);

  if (isError) {
    return (
      <Card className="shadow-none">
        <EmptyState icon={AlertCircle} title="No se pudo cargar" description="Hubo un problema al cargar el seguimiento.">
          <Button variant="outline" onClick={refetchAll} className="mt-1">
            Reintentar
          </Button>
        </EmptyState>
      </Card>
    );
  }
  if (isPending) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <Skeleton className="h-[320px] rounded-2xl" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-[76px] rounded-xl" />
          ))}
        </div>
        <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 340px), 1fr))' }}>
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-[150px] rounded-2xl" />
          ))}
        </div>
      </div>
    );
  }
  if (groups.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <MuscleMap client={client} />
        <Card className="border-dashed border-border-strong shadow-none">
          <EmptyState
            icon={Activity}
            title="Aún sin registros"
            description={`Cuando ${(client.display_name ?? client.email).split(' ')[0]} marque ejercicios o registre series en la app, verás aquí su progreso real.`}
          />
        </Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <MuscleMap client={client} />
      {summary && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Metric label="Series" value={summary.totalSets} />
          <Metric label="Hechos" value={summary.totalCompletions} />
          <Metric label="Ejercicios" value={summary.exercises} />
          {summary.last && <Metric label="Última actividad" value={fmtShort(summary.last)} small />}
        </div>
      )}

      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 340px), 1fr))' }}>
        {groups.map((g) => (
          <ExerciseCard key={g.key} g={g} unit={unit} />
        ))}
      </div>
    </div>
  );
}

/** One exercise: what was prescribed and how it's going, with the set table a
 *  tap away. */
function ExerciseCard({ g, unit }: { g: ExGroup; unit: WeightUnit }) {
  const [open, setOpen] = useState(false);
  const tableId = useId();
  const shown = g.sets.slice(0, 8);

  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-semibold">{g.name}</span>
            {g.isUnilateral && (
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">Por lado</span>
            )}
          </div>
          {g.program && <div className="mt-0.5 text-xs text-faint">{g.program}</div>}
        </div>
        {g.best && (
          <span className="flex flex-none items-center gap-1 rounded-lg bg-success/15 px-2 py-1 text-xs font-bold text-success">
            <TrendingUp className="h-3 w-3" strokeWidth={2.25} />
            1RM est. {formatWeight(g.best.e1rm, unit)}
          </span>
        )}
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        {g.presc !== '—' && (
          <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">{g.presc}</span>
        )}
        {g.completedWeeks.length > 0 && (
          <span className="flex items-center gap-1 text-xs font-semibold text-success">
            <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden="true" />
            Hecho en {g.completedWeeks.map((wk) => `S${wk}`).join(' · ')}
          </span>
        )}
      </div>

      {g.sets.length === 0 ? (
        <p className="mt-3 text-xs text-muted-foreground">Marcado como hecho, sin peso ni repeticiones.</p>
      ) : (
        <>
          {g.best && (
            <p className="mt-3 text-[13px] text-muted-foreground">
              Mejor serie{' '}
              <span className="font-semibold text-foreground">
                {formatWeight(g.best.weight, unit)} × {g.best.reps}
              </span>
            </p>
          )}
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-controls={tableId}
            className="mt-2 flex items-center gap-1.5 rounded-md py-1 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {open ? 'Ocultar series' : `Ver series (${g.sets.length})`}
            <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} />
          </button>
          {open && (
            <div id={tableId} className="mt-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-faint">Últimas series</span>
                <InfoTip label="Qué es el RIR">
                  RIR son las repeticiones que le quedaban antes del fallo. Es la meta que le pusiste, no algo que el
                  cliente registre.
                </InfoTip>
              </div>
              <div className={`${SET_GRID} mt-1 border-b border-border pb-1 text-xs font-medium text-faint`}>
                <span>Fecha</span>
                <span className="text-center">Sem</span>
                <span className="text-center">Serie</span>
                <span className="text-right">Peso</span>
                <span className="text-center">Reps</span>
                <span className="text-center">RIR</span>
              </div>
              {shown.map((s) => (
                <div key={s.id} className={`${SET_GRID} items-center border-b border-border py-[6px] text-[13px]`}>
                  <span className="text-faint">{fmtShort(s.date)}</span>
                  <span className="text-center text-muted-foreground">{s.week_number}</span>
                  <span className="text-center text-muted-foreground">{s.set_index}</span>
                  <span className="text-right font-semibold">{formatWeight(s.weight_kg, unit)}</span>
                  <span className="text-center text-muted-foreground">{s.reps ?? '—'}</span>
                  <span className="text-center text-faint">{g.rirTarget}</span>
                </div>
              ))}
              {g.sets.length > shown.length && (
                <div className="pt-2 text-xs text-faint">+ {plural(g.sets.length - shown.length, 'serie', 'series')} más</div>
              )}
            </div>
          )}
        </>
      )}
    </Card>
  );
}

function Metric({ label, value, small }: { label: string; value: string | number; small?: boolean }) {
  return (
    <Card className="flex flex-col gap-1 p-3 sm:p-4">
      <span className="truncate text-xs text-muted-foreground">{label}</span>
      <span className={cn('display tabular-nums', small ? 'text-[22px]' : 'text-[28px]')}>{value}</span>
    </Card>
  );
}
