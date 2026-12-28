import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, ArrowDown, ArrowUp, Dumbbell, Minus, Ruler } from 'lucide-react';
import type { BodyMeasurement, ClientWithMeta } from '@/types';
import { getClientCompletions, getClientMeasurements, getClientSetLogs } from '@/services/tracking';
import { coachDay } from '@/lib/client-activity';
import { averageMinutes, trainingDays, trainingDaysPerWeek, type TrainingDay } from '@/lib/training-days';
import { qk } from '@/lib/queryClient';
import { fmtShort, plural } from '@/lib/utils';
import { kgToDisplay, type WeightUnit } from '@/lib/weightUnit';
import { useWeightUnit } from '@/hooks/useWeightUnit';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { InfoTip } from '@/components/ui/info-tip';
import { EmptyState } from '@/components/shared/EmptyState';
import { TrendAreaChart, WeeklyBarChart, type WeekBar } from '@/components/shared/charts';

export function ProgressTab({ client }: { client: ClientWithMeta }) {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(300px,1.1fr)_minmax(320px,1.6fr)]">
      <MeasurementsCard client={client} />
      <TrainingCards client={client} />
    </div>
  );
}

const WEEKS = 6;
/** The history shows the last ones only. */
const SHOWN = 10;

/** What was done on a day, of what was recorded of it. */
const facts = (d: TrainingDay): string =>
  [
    d.exercises > 0 && plural(d.exercises, 'ejercicio', 'ejercicios'),
    d.sets > 0 && plural(d.sets, 'serie', 'series'),
    d.minutes != null && `${d.minutes} min`,
  ]
    .filter(Boolean)
    .join(' · ');

/** How often the client trains and what they last did: two cards of the grid
 *  above. The reads are those of Resumen and Seguimiento, so they are shared. */
function TrainingCards({ client }: { client: ClientWithMeta }) {
  const setLogs = useQuery({ queryKey: qk.setLogs(client.id), queryFn: () => getClientSetLogs(client.id) });
  const completions = useQuery({ queryKey: qk.completions(client.id), queryFn: () => getClientCompletions(client.id) });

  const days = useMemo(
    () =>
      setLogs.data && completions.data
        ? trainingDays({ completions: completions.data, setLogs: setLogs.data, workoutLogs: client.logs })
        : null,
    [setLogs.data, completions.data, client.logs],
  );

  if (!days) {
    if (setLogs.isError || completions.isError) {
      return (
        <Card className="lg:col-span-2">
          <EmptyState icon={AlertCircle} title="No se pudieron cargar los entrenos">
            <Button
              variant="outline"
              onClick={() => {
                void setLogs.refetch();
                void completions.refetch();
              }}
            >
              Reintentar
            </Button>
          </EmptyState>
        </Card>
      );
    }
    return (
      <>
        <Skeleton className="h-[280px] rounded-2xl" />
        <Skeleton className="h-[280px] rounded-2xl" />
      </>
    );
  }

  const bars = trainingDaysPerWeek(days, coachDay(new Date()), WEEKS).map((value, i): WeekBar => {
    const weeksAgo = WEEKS - 1 - i;
    return { label: weeksAgo === 0 ? 'Esta' : `-${weeksAgo}`, value, current: weeksAgo === 0 };
  });
  const minutes = averageMinutes(days);

  return (
    <>
      <Card>
        <CardHeader className="flex-row items-baseline justify-between space-y-0">
          <div className="flex items-center gap-1.5">
            <CardTitle>Frecuencia semanal</CardTitle>
            <InfoTip label="Qué cuenta como un entreno">
              Cada día en que marcó un ejercicio, registró una serie o hizo una rutina cuenta como un entreno. Las semanas
              son de 7 días y la última termina hoy.
            </InfoTip>
          </div>
          <span className="text-xs text-faint">{WEEKS} semanas</span>
        </CardHeader>
        <CardContent>
          <WeeklyBarChart data={bars} height={130} />
          <div className="mt-4 flex gap-4 border-t border-border pt-3.5">
            <div>
              <div className="text-xs text-muted-foreground">Total registrado</div>
              <div className="display mt-1 text-[22px]">{plural(days.length, 'entreno', 'entrenos')}</div>
            </div>
            {/* A program records no duration: only the old routines do. */}
            {minutes != null && (
              <div>
                <div className="text-xs text-muted-foreground">Duración media de las rutinas</div>
                <div className="display mt-1 text-[22px]">{minutes} min</div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-baseline justify-between space-y-0">
          <CardTitle>Historial de entrenos</CardTitle>
          {days.length > SHOWN && <span className="text-xs text-faint">últimos {SHOWN}</span>}
        </CardHeader>
        <CardContent>
          {days.length === 0 ? (
            <EmptyState
              icon={Dumbbell}
              title="Aún sin entrenos"
              description={`Aparecerán cuando ${(client.display_name ?? client.email).split(' ')[0]} registre entrenos en la app.`}
              className="py-9"
            />
          ) : (
            <div className="flex flex-col">
              {days.slice(0, SHOWN).map((d) => (
                <div key={d.day} className="flex gap-3.5 border-b border-border py-[11px]">
                  <div className="w-16 flex-none pt-0.5 text-xs font-medium text-faint">{fmtShort(d.day)}</div>
                  <div className="flex w-2 flex-none flex-col items-center pt-[5px]">
                    <span className="h-2 w-2 rounded-full bg-foreground/50" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold">{d.title}</div>
                    {facts(d) && <p className="mt-0.5 text-xs text-muted-foreground">{facts(d)}</p>}
                    {d.notes.map((note, i) => (
                      <p key={i} className="mt-0.5 text-xs text-faint">
                        {note}
                      </p>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </>
  );
}

type MetricKey = 'weight_kg' | 'body_fat_pct' | 'waist_cm' | 'chest_cm' | 'arm_cm' | 'thigh_cm';

const METRICS: { key: MetricKey; label: string }[] = [
  { key: 'weight_kg', label: 'Peso' },
  { key: 'body_fat_pct', label: 'Grasa corporal' },
  { key: 'waist_cm', label: 'Cintura' },
  { key: 'chest_cm', label: 'Pecho' },
  { key: 'arm_cm', label: 'Brazo' },
  { key: 'thigh_cm', label: 'Muslo' },
];

const round1 = (n: number) => Math.round(n * 10) / 10;

/** A metric in display units: weight follows the coach's kg/lb choice. */
function displayValue(key: MetricKey, value: number, unit: WeightUnit): { value: number; suffix: string } {
  if (key === 'weight_kg') return { value: round1(kgToDisplay(value, unit)), suffix: unit };
  if (key === 'body_fat_pct') return { value: round1(value), suffix: '%' };
  return { value: round1(value), suffix: 'cm' };
}

/** Latest value of each metric, with the change since the first time it was
 *  measured. Metrics the client never logged are left out. */
function summarize(rows: BodyMeasurement[]) {
  return METRICS.flatMap(({ key, label }) => {
    const points = rows.filter((r) => r[key] != null);
    if (points.length === 0) return [];
    const first = points[0];
    const last = points[points.length - 1];
    return [{ key, label, latest: last[key]!, delta: last[key]! - first[key]!, since: first.measured_on, on: last.measured_on }];
  });
}

function MeasurementsCard({ client }: { client: ClientWithMeta }) {
  const { unit } = useWeightUnit();
  const { data: rows, isLoading, isError, refetch } = useQuery({
    queryKey: qk.measurements(client.id),
    queryFn: () => getClientMeasurements(client.id),
  });

  const weights = useMemo(
    () => (rows ?? []).filter((r) => r.weight_kg != null).map((r) => round1(kgToDisplay(r.weight_kg!, unit))),
    [rows, unit],
  );
  const metrics = useMemo(() => summarize(rows ?? []), [rows]);

  return (
    <Card className="lg:col-span-2">
      <CardHeader className="flex-row items-baseline justify-between space-y-0">
        <CardTitle>Medidas corporales</CardTitle>
        {metrics.length > 0 && (
          <span className="text-xs text-faint">
            {rows!.length} registro{rows!.length === 1 ? '' : 's'} · desde {fmtShort(rows![0].measured_on)}
          </span>
        )}
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Skeleton className="h-[150px] rounded-xl" />
        ) : isError ? (
          <EmptyState icon={AlertCircle} title="No se pudieron cargar las medidas" className="py-9">
            <Button variant="outline" onClick={() => void refetch()}>
              Reintentar
            </Button>
          </EmptyState>
        ) : metrics.length === 0 ? (
          <EmptyState
            icon={Ruler}
            title="Aún sin medidas"
            description={`Aparecerán cuando ${(client.display_name ?? client.email).split(' ')[0]} registre su peso o medidas en la app.`}
            className="py-9"
          />
        ) : (
          <div className="flex flex-col gap-4">
            {weights.length >= 2 && (
              <div>
                <div className="mb-1 text-xs font-medium text-muted-foreground">Tendencia de peso ({unit})</div>
                <TrendAreaChart data={weights} />
              </div>
            )}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {metrics.map((m) => {
                const latest = displayValue(m.key, m.latest, unit);
                const delta = displayValue(m.key, m.delta, unit).value;
                // Up or down isn't good or bad without knowing the goal: a neutral chip.
                const Trend = delta === 0 ? Minus : delta > 0 ? ArrowUp : ArrowDown;
                return (
                  <div key={m.key} className="rounded-xl border border-border px-3 py-2.5">
                    <div className="text-xs font-medium text-muted-foreground">{m.label}</div>
                    <div className="display text-[22px]">
                      {latest.value} <span className="text-xs font-semibold text-muted-foreground">{latest.suffix}</span>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-xs">
                      <span className="inline-flex flex-none items-center gap-0.5 rounded-md bg-muted px-1.5 py-0.5 font-semibold tabular-nums text-foreground">
                        <Trend className="h-3 w-3" strokeWidth={2.25} aria-hidden="true" />
                        {delta === 0 ? 'Igual' : `${Math.abs(delta)} ${latest.suffix}`}
                      </span>
                      <span className="truncate text-faint">desde {fmtShort(m.since)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
