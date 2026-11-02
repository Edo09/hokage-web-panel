import { useState } from 'react';
import { toast } from 'sonner';
import { ArrowRight, Dumbbell } from 'lucide-react';
import type { ClientWithMeta } from '@/types';
import { cn, expiryInfo } from '@/lib/utils';
import { updateClient } from '@/services/clients';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { InfoTip } from '@/components/ui/info-tip';
import { Input } from '@/components/ui/input';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { MuscleMap } from '@/components/muscles/MuscleMap';
import { ClientPulse, CoachNotes } from './ClientPulse';

const TONE_CLASS = {
  normal: 'text-muted-foreground',
  warning: 'text-warning',
  danger: 'text-destructive',
  muted: 'text-faint',
} as const;

/* available_days is stored 3-letter Monday-first ("Mon".."Sun") — must match the
   mobile app (app/(tabs)/profile.tsx DAY_VALUES) so the client sees the same set. */
const WEEK_DAYS: { value: string; label: string }[] = [
  { value: 'Mon', label: 'Lun' },
  { value: 'Tue', label: 'Mar' },
  { value: 'Wed', label: 'Mié' },
  { value: 'Thu', label: 'Jue' },
  { value: 'Fri', label: 'Vie' },
  { value: 'Sat', label: 'Sáb' },
  { value: 'Sun', label: 'Dom' },
];
const clampInt = (s: string, lo: number, hi: number): number | null => {
  const t = s.trim();
  if (!t) return null;
  const v = parseInt(t, 10);
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null;
};

// Coach-assigned training plan — the same "Plan de entrenamiento" the client
// sees in their mobile profile (days/week, session length, available days).
// These drive the Progress dashboard's weekly session goal + day dots, so the
// coach owning them keeps the client's targets aligned with the assigned block.
function TrainingPlanCard({ client, onChanged }: { client: ClientWithMeta; onChanged: () => void }) {
  const [dpw, setDpw] = useState(client.days_per_week != null ? String(client.days_per_week) : '');
  const [dur, setDur] = useState(client.session_duration != null ? String(client.session_duration) : '');
  const [days, setDays] = useState<string[]>(client.available_days ?? []);
  const [saving, setSaving] = useState(false);

  const baseDays = client.available_days ?? [];
  const dirty =
    dpw !== (client.days_per_week != null ? String(client.days_per_week) : '') ||
    dur !== (client.session_duration != null ? String(client.session_duration) : '') ||
    days.length !== baseDays.length ||
    days.some((d) => !baseDays.includes(d));

  const toggleDay = (v: string) =>
    setDays((prev) => (prev.includes(v) ? prev.filter((d) => d !== v) : [...prev, v]));

  const save = async () => {
    setSaving(true);
    try {
      await updateClient(client.id, {
        days_per_week: clampInt(dpw, 1, 7),
        session_duration: clampInt(dur, 5, 240),
        // Keep stored order Monday-first regardless of click order.
        available_days: WEEK_DAYS.filter((d) => days.includes(d.value)).map((d) => d.value),
      });
      onChanged();
      toast.success('Plan de entrenamiento actualizado');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo actualizar el plan');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="md:col-span-2">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Dumbbell className="h-4 w-4 text-muted-foreground" strokeWidth={2.25} />
          Plan de entrenamiento
          <InfoTip label="Qué es el plan de entrenamiento">
            Es lo que el cliente ve en su perfil. Define su meta semanal de sesiones y los días en que entrena.
          </InfoTip>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-4">
          <Field label="Días por semana" htmlFor="tp-dpw" className="w-32">
            <Input
              id="tp-dpw"
              type="number"
              inputMode="numeric"
              min={1}
              max={7}
              value={dpw}
              onChange={(e) => setDpw(e.target.value)}
            />
          </Field>
          <Field label="Duración por sesión" htmlFor="tp-dur" className="w-40">
            <div className="relative">
              <Input
                id="tp-dur"
                type="number"
                inputMode="numeric"
                min={5}
                max={240}
                className="pr-12"
                value={dur}
                onChange={(e) => setDur(e.target.value)}
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-faint">
                min
              </span>
            </div>
          </Field>
        </div>
        <Field label="Días disponibles">
          <div role="group" aria-label="Días disponibles" className="flex flex-wrap gap-2">
            {WEEK_DAYS.map((d) => {
              const on = days.includes(d.value);
              return (
                <button
                  key={d.value}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleDay(d.value)}
                  className={cn(
                    'h-9 min-w-[52px] rounded-lg border px-3 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    on
                      ? 'border-foreground bg-foreground text-background'
                      : 'border-border bg-card text-muted-foreground hover:border-border-strong hover:text-foreground',
                  )}
                >
                  {d.label}
                </button>
              );
            })}
          </div>
        </Field>
        <div className="flex items-center gap-3">
          <Button size="sm" disabled={!dirty || saving} onClick={() => void save()}>
            {saving ? 'Guardando…' : 'Guardar plan'}
          </Button>
          {days.length > 0 && (
            <span className="text-xs text-faint">
              {days.length} {days.length === 1 ? 'día' : 'días'} seleccionados
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

/** A row that jumps to the tab where that thing is managed. */
function GlanceRow({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  const body = (
    <>
      <span className="text-[13px] text-muted-foreground">{label}</span>
      <span className="flex min-w-0 items-center gap-2 text-sm font-semibold">
        {children}
        {onClick && <ArrowRight className="h-4 w-4 flex-none text-faint" strokeWidth={2} aria-hidden="true" />}
      </span>
    </>
  );
  const cls = 'flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2.5 text-left';
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      className={cn(cls, 'transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')}
    >
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export function OverviewTab({
  client,
  onGoTab,
  onChanged,
}: {
  client: ClientWithMeta;
  onGoTab: (tab: string) => void;
  onChanged: () => void;
}) {
  // BMI is always computed from the stored kg value.
  const bmi =
    client.height_cm && client.weight_kg
      ? (client.weight_kg / Math.pow(client.height_cm / 100, 2)).toFixed(1)
      : '—';
  const m = client.membership;
  const exp = expiryInfo(m);

  return (
    <div className="flex flex-col gap-4">
      {/* One grid, every row full; cards in a row share its height.
          xl: block (2) + adherence / last session (2) + weight /
              de un vistazo + plan (2) / notes.
          md: two columns, the wide cards take a row each. */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <ClientPulse client={client} onGoTab={onGoTab} />

        <Card>
          <CardHeader>
            <CardTitle>De un vistazo</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-0.5">
            <GlanceRow label="IMC">{bmi}</GlanceRow>
            <GlanceRow label="Meta de calorías" onClick={() => onGoTab('nutrition')}>
              {client.calorie_goal ? `${client.calorie_goal.toLocaleString('en-US')} kcal` : 'Sin meta'}
            </GlanceRow>
            <GlanceRow label="Membresía" onClick={() => onGoTab('membership')}>
              <StatusBadge status={m?.status ?? 'none'} />
              {m?.expires_at && <span className={cn('truncate text-xs font-medium', TONE_CLASS[exp.tone])}>{exp.label}</span>}
            </GlanceRow>
          </CardContent>
        </Card>

        <TrainingPlanCard client={client} onChanged={onChanged} />
        <CoachNotes clientId={client.id} className="md:col-span-2 xl:col-span-3" />
      </div>

      <MuscleMap client={client} />
    </div>
  );
}
