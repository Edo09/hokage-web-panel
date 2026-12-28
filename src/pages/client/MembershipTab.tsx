import { useState } from 'react';
import { toast } from 'sonner';
import { CreditCard, Pause, Pencil, Play, RotateCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { ClientAccess, ClientWithMeta, Membership, MembershipStatus } from '@/types';
import { renewMembership, updateMembership } from '@/services/clients';
import { accessSummary, describeAccess } from '@/lib/access';
import { cn, expiryInfo, fmtDate, fromDateInput, money, STATUS_LABELS, toDateInput } from '@/lib/utils';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { EmptyState } from '@/components/shared/EmptyState';
import { SubscriptionCard } from '@/components/shared/SubscriptionDetails';
import { PaymentLog, PremiumOffNote } from '@/components/shared/PaymentLog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

const TONE_CLASS = {
  normal: 'text-foreground',
  warning: 'text-warning',
  danger: 'text-destructive',
  muted: 'text-faint',
} as const;

const STATUSES: MembershipStatus[] = ['active', 'paused', 'expired', 'cancelled'];

// The plans the coach sells; anything else is written in by hand.
const PLANS = ['Mensual', 'Trimestral'];
const CUSTOM = '__custom';

const toastError = (e: unknown, fallback: string) => toast.error(e instanceof Error ? e.message : fallback);

export function MembershipTab({ client, onChanged }: { client: ClientWithMeta; onChanged: () => void }) {
  const m = client.membership;
  const exp = expiryInfo(m);
  const [editing, setEditing] = useState(false);
  const [pauseOpen, setPauseOpen] = useState(false);
  const firstName = (client.display_name ?? client.email).split(' ')[0];

  const renew = async () => {
    try {
      const updated = await renewMembership(client.id);
      onChanged();
      toast.success(`Membresía activa hasta ${fmtDate(updated.expires_at)}`);
    } catch (e) {
      toastError(e, 'No se pudo renovar la membresía');
    }
  };

  const setStatus = async (status: MembershipStatus, done: string) => {
    try {
      await updateMembership(client.id, { status });
      setPauseOpen(false);
      onChanged();
      toast.success(done);
    } catch (e) {
      toastError(e, 'No se pudo cambiar la membresía');
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-col gap-4">
      <AccessLine access={client.access} />

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle>Membresía</CardTitle>
          <StatusBadge status={m?.status ?? 'none'} />
        </CardHeader>
        <CardContent>
          {!m ? (
            <EmptyState
              icon={CreditCard}
              title="Sin membresía"
              description={`${firstName} todavía no tiene una.`}
              className="py-6"
            >
              <div className="flex flex-wrap justify-center gap-2.5">
                <Button onClick={() => setEditing(true)}>Crear membresía</Button>
                <Button variant="secondary" onClick={() => void renew()}>
                  <RotateCw /> Activar 30 días
                </Button>
              </div>
            </EmptyState>
          ) : (
            <>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-4 text-sm">
                <Item label="Plan" value={m.plan_name || 'Sin plan'} />
                <Item label="Precio" value={money(m.price)} />
                <Item label="Inicio" value={fmtDate(m.started_at)} />
                <Item
                  label="Vence"
                  value={!m.expires_at ? 'Sin vencimiento' : exp.label}
                  className={m.expires_at ? TONE_CLASS[exp.tone] : 'text-muted-foreground'}
                />
              </dl>
              {m.notes && <p className="mt-4 rounded-lg bg-muted px-3 py-2 text-[13px] text-muted-foreground">{m.notes}</p>}
              <div className="mt-5 flex flex-wrap gap-2.5">
                <Button variant="secondary" className="flex-1 whitespace-nowrap" onClick={() => void renew()}>
                  <RotateCw /> Renovar 30 días
                </Button>
                {m.status === 'paused' ? (
                  <Button
                    variant="outline"
                    className="flex-1 whitespace-nowrap"
                    onClick={() => void setStatus('active', 'Membresía reactivada')}
                  >
                    <Play /> Reactivar
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    className="flex-1 whitespace-nowrap"
                    disabled={m.status !== 'active'}
                    onClick={() => setPauseOpen(true)}
                  >
                    <Pause /> Pausar
                  </Button>
                )}
                <Button variant="ghost" className="whitespace-nowrap" onClick={() => setEditing(true)}>
                  <Pencil /> Editar
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {client.subscription && <SubscriptionCard subscription={client.subscription} />}

      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle>Historial de pagos</CardTitle>
          <PremiumOffNote />
        </CardHeader>
        <div className="border-t border-border">
          <PaymentLog clientId={client.id} pageSize={10} />
        </div>
      </Card>

      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{m ? 'Editar membresía' : 'Crear membresía'}</DialogTitle>
            <DialogDescription>De {firstName}.</DialogDescription>
          </DialogHeader>
          <MembershipForm
            clientId={client.id}
            membership={m}
            onCancel={() => setEditing(false)}
            onSaved={() => {
              setEditing(false);
              onChanged();
            }}
          />
        </DialogContent>
      </Dialog>

      <AlertDialog open={pauseOpen} onOpenChange={setPauseOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Pausar la membresía de {firstName}?</AlertDialogTitle>
            <AlertDialogDescription>Sigue entrando a la app; la membresía queda en pausa.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => void setStatus('paused', 'Membresía pausada')}>Pausar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** Whether the client can use the coach's program and plan, and why. Only once
 *  Premium is enforced: while it is off everyone has access and there is
 *  nothing to say (accessSummary is null). */
function AccessLine({ access }: { access: ClientAccess | null }) {
  const summary = accessSummary(access);
  if (!summary) return null;
  const a = describeAccess(summary, new Date());
  const locked = a.tone === 'locked';
  const Icon = locked ? ShieldAlert : ShieldCheck;
  return (
    <div
      role="status"
      className={cn(
        'flex items-start gap-3 rounded-xl border px-4 py-3',
        locked ? 'border-warning/40 bg-warning/10' : 'border-success/30 bg-success/10',
      )}
    >
      <Icon className={cn('mt-0.5 h-4 w-4 flex-none', locked ? 'text-warning' : 'text-success')} strokeWidth={2} aria-hidden="true" />
      <div className="min-w-0">
        <p className="text-sm font-semibold">{a.title}</p>
        <p className="mt-0.5 text-[13px] text-muted-foreground">{a.detail}</p>
      </div>
    </div>
  );
}

function Item({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-faint">{label}</dt>
      <dd className={cn('mt-0.5 truncate font-semibold', className)}>{value}</dd>
    </div>
  );
}

/** Rendered inside the dialog, so it starts from the saved values each time it opens. */
function MembershipForm({
  clientId,
  membership,
  onCancel,
  onSaved,
}: {
  clientId: string;
  membership: Membership | null;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [plan, setPlan] = useState(membership?.plan_name ?? '');
  // Presets, or "Otro" when the saved plan is something else.
  const [planKind, setPlanKind] = useState(
    !membership?.plan_name ? PLANS[0] : PLANS.includes(membership.plan_name) ? membership.plan_name : CUSTOM,
  );
  const [status, setStatus] = useState<MembershipStatus>(membership?.status ?? 'active');
  const [price, setPrice] = useState(String(membership?.price ?? 0));
  const [start, setStart] = useState(toDateInput(membership?.started_at ?? new Date().toISOString()));
  const [expiresAt, setExpiresAt] = useState(toDateInput(membership?.expires_at ?? null));
  const [notes, setNotes] = useState(membership?.notes ?? '');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await updateMembership(clientId, {
        plan_name: planKind === CUSTOM ? plan.trim() : planKind,
        status,
        price: +price || 0,
        started_at: fromDateInput(start) ?? membership?.started_at ?? new Date().toISOString(),
        expires_at: fromDateInput(expiresAt),
        notes,
      });
      toast.success(membership ? 'Membresía actualizada' : 'Membresía creada');
      onSaved();
    } catch (e) {
      toastError(e, 'No se pudo guardar la membresía');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Plan" htmlFor="mem-plan">
          <Select value={planKind} onValueChange={setPlanKind}>
            <SelectTrigger id="mem-plan">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PLANS.map((p) => (
                <SelectItem key={p} value={p}>
                  {p}
                </SelectItem>
              ))}
              <SelectItem value={CUSTOM}>Otro…</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field label="Estado" htmlFor="mem-status">
          <Select value={status} onValueChange={(v) => setStatus(v as MembershipStatus)}>
            <SelectTrigger id="mem-status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {STATUS_LABELS[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {planKind === CUSTOM && (
          <Field label="Nombre del plan" htmlFor="mem-plan-name" className="sm:col-span-2">
            <Input id="mem-plan-name" value={plan} onChange={(e) => setPlan(e.target.value)} autoFocus />
          </Field>
        )}
        <Field label="Precio (DOP)" htmlFor="mem-price">
          <Input id="mem-price" type="number" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        </Field>
        <div className="hidden sm:block" />
        <Field label="Inicio" htmlFor="mem-start">
          <Input id="mem-start" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        </Field>
        <Field label="Vencimiento" htmlFor="mem-exp" optional>
          <Input id="mem-exp" type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
        </Field>
      </div>
      <Field label="Notas" htmlFor="mem-notes" optional>
        <Textarea
          id="mem-notes"
          rows={2}
          placeholder="Solo las ves tú"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </Field>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? 'Guardando…' : 'Guardar'}
        </Button>
      </DialogFooter>
    </form>
  );
}
