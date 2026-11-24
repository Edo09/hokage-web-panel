import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertCircle, CreditCard, MoreHorizontal, Pause, Play, RotateCw, Users } from 'lucide-react';
import type { ClientSummary } from '@/types';
import { listClientSummaries, renewMembership, updateMembership } from '@/services/clients';
import { isLocked } from '@/lib/access';
import { renewedUntil } from '@/lib/memberships';
import { qk } from '@/lib/queryClient';
import { avatarColor, cn, daysDiff, expiryInfo, fmtDate, money } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { FilterChips } from '@/components/ui/filter-chips';
import { Tip } from '@/components/ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { StatusBadge, type BadgeStatus } from '@/components/shared/StatusBadge';
import { NoAccessPill } from '@/components/shared/AccessBadges';
import { SubscriptionLine } from '@/components/shared/SubscriptionDetails';
import { Avatar } from '@/components/shared/Avatar';
import { EmptyState } from '@/components/shared/EmptyState';
import { TableSkeleton } from '@/components/shared/TableSkeleton';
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

type FilterId = 'all' | 'active' | 'expiring' | 'expired' | 'paused' | 'none';

const FILTERS: { id: FilterId; label: string }[] = [
  { id: 'all', label: 'Todas' },
  { id: 'active', label: 'Activas' },
  { id: 'expiring', label: 'Por vencer' },
  { id: 'expired', label: 'Vencidas' },
  { id: 'paused', label: 'Pausadas' },
  { id: 'none', label: 'Sin membresía' },
];

const isFilter = (v: string | null): v is FilterId => FILTERS.some((f) => f.id === v);

// A table from lg up (its columns shrink, so it never scrolls sideways);
// below that a row is the client, their status and a menu.
const GRID =
  'lg:grid lg:gap-3 lg:[grid-template-columns:minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,0.9fr)_auto_minmax(0,1.1fr)_auto]';

const TONE_CLASS = {
  normal: 'text-muted-foreground',
  warning: 'text-warning',
  danger: 'text-destructive',
  muted: 'text-faint',
} as const;

interface RowMeta {
  c: ClientSummary;
  status: BadgeStatus;
  d: number;
  isExpiring: boolean;
}

// Most urgent first: expired, about to expire, paused, without one, active.
const WEIGHT: Record<BadgeStatus, number> = { expired: 0, paused: 2, none: 3, active: 4, cancelled: 5 };

const firstName = (c: ClientSummary) => (c.display_name ?? c.email).split(' ')[0];

export default function Memberships() {
  const { data: clients, isPending, isError, refetch } = useQuery({
    queryKey: qk.clientSummaries,
    queryFn: listClientSummaries,
  });
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const raw = params.get('filter');
  const filter: FilterId = isFilter(raw) ? raw : 'all';
  const setFilter = (id: FilterId) => setParams(id === 'all' ? {} : { filter: id }, { replace: true });
  const [pauseTarget, setPauseTarget] = useState<ClientSummary | null>(null);
  const [renewTarget, setRenewTarget] = useState<ClientSummary | null>(null);
  const navigate = useNavigate();

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: qk.clientSummaries });

  const all: RowMeta[] = useMemo(() => {
    if (!clients) return [];
    return clients
      .map((c) => {
        const status: BadgeStatus = c.membership?.status ?? 'none';
        const expiresAt = c.membership?.expires_at ?? null;
        const d = expiresAt ? daysDiff(expiresAt) : 9999;
        const isExpiring = status === 'active' && !!expiresAt && d >= 0 && d <= 7;
        return { c, status, d, isExpiring };
      })
      .sort((a, b) => (a.isExpiring ? 1 : WEIGHT[a.status]) - (b.isExpiring ? 1 : WEIGHT[b.status]) || a.d - b.d);
  }, [clients]);

  const matches = (x: RowMeta, id: FilterId) => (id === 'all' ? true : id === 'expiring' ? x.isExpiring : x.status === id);
  const rows = all.filter((x) => matches(x, filter));
  const chips = FILTERS.map((f) => ({ ...f, count: all.filter((x) => matches(x, f.id)).length })).filter(
    // "Sin membresía" only while someone has none (or it's the open filter).
    (f) => f.id !== 'none' || f.count > 0 || filter === 'none',
  );

  const doRenew = async (c: ClientSummary) => {
    try {
      const m = await renewMembership(c.id);
      setRenewTarget(null);
      invalidate();
      toast.success(`Membresía de ${firstName(c)} activa hasta ${fmtDate(m.expires_at)}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo renovar la membresía');
    }
  };

  const doPause = async (c: ClientSummary) => {
    try {
      await updateMembership(c.id, { status: 'paused' });
      setPauseTarget(null);
      invalidate();
      toast.success('Membresía pausada');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo pausar la membresía');
    }
  };

  const doResume = async (c: ClientSummary) => {
    try {
      await updateMembership(c.id, { status: 'active' });
      invalidate();
      toast.success(`Membresía de ${firstName(c)} reactivada`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo reactivar la membresía');
    }
  };

  const renewLabel = (status: BadgeStatus) => (status === 'none' ? 'Activar 30 días' : 'Renovar 30 días');

  return (
    <div className="flex animate-fade-up flex-col gap-4">
      {clients && clients.length > 0 && (
        <FilterChips aria-label="Filtrar por estado" options={chips} value={filter} onChange={setFilter} />
      )}

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className={cn(GRID, 'hidden border-b border-border px-5 py-3 text-xs font-medium text-faint lg:grid')}>
          <span>Cliente</span>
          <span>Plan</span>
          <span>Precio</span>
          <span>Estado</span>
          <span>Vence</span>
          <span className="w-[112px] text-right">Acciones</span>
        </div>

        {isError ? null : isPending ? (
          <TableSkeleton cols={6} rows={5} />
        ) : (
          rows.map(({ c, status, isExpiring }) => {
            const m = c.membership;
            const exp = expiryInfo(m);
            const expiryText = !m ? null : !m.expires_at ? 'Sin vencimiento' : exp.label;
            return (
              <div
                key={c.id}
                className={cn(
                  GRID,
                  'flex items-center gap-3 border-b border-border px-4 py-3 text-[13px] last:border-b-0 lg:px-5 lg:py-[11px]',
                  status === 'expired' && 'bg-destructive/[0.06]',
                  isExpiring && 'bg-warning/[0.07]',
                )}
              >
                <button
                  onClick={() => navigate(`/clients/${c.id}?tab=membership`)}
                  aria-label={`${c.display_name ?? c.email}: ver su membresía`}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left transition-opacity hover:opacity-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Avatar name={c.display_name ?? c.email} color={avatarColor(c.id)} />
                  <span className="min-w-0">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-sm font-semibold">{c.display_name ?? c.email}</span>
                      {/* Beside the name, not in the status cell: its width would shift the columns. On a phone it is in the status line below. */}
                      {isLocked(c.access) && <NoAccessPill className="hidden lg:inline-flex" />}
                    </span>
                    <span className="hidden truncate text-xs text-faint lg:block">{c.email}</span>
                    <span className="mt-1 flex min-w-0 items-center gap-2 lg:hidden">
                      <StatusBadge status={status} className="px-2 py-0.5" />
                      {isLocked(c.access) && <NoAccessPill />}
                      {expiryText && <span className={cn('truncate text-xs', TONE_CLASS[exp.tone])}>{expiryText}</span>}
                    </span>
                    {m && (
                      <span className="mt-0.5 block truncate text-xs text-faint lg:hidden">
                        {m.plan_name || 'Sin plan'} · {money(m.price)}
                      </span>
                    )}
                    {/* The store subscription, read-only, beside the manual membership. */}
                    {c.subscription && <SubscriptionLine subscription={c.subscription} className="mt-0.5" />}
                  </span>
                </button>
                <span className="hidden truncate text-muted-foreground lg:block">{m ? m.plan_name || 'Sin plan' : '—'}</span>
                <span className="hidden truncate font-semibold lg:block">{m ? money(m.price) : '—'}</span>
                <span className="hidden flex-none lg:block">
                  <StatusBadge status={status} />
                </span>
                <span className={cn('hidden truncate lg:block', TONE_CLASS[exp.tone])}>{expiryText ?? '—'}</span>

                {/* Desktop: the actions themselves, labelled on hover and focus. */}
                <span className="hidden w-[112px] justify-end gap-1.5 lg:flex">
                  <Tip label={renewLabel(status)}>
                    <Button variant="outline" size="icon-sm" aria-label={renewLabel(status)} onClick={() => setRenewTarget(c)}>
                      <RotateCw />
                    </Button>
                  </Tip>
                  {status === 'active' && (
                    <Tip label="Pausar">
                      <Button variant="outline" size="icon-sm" aria-label="Pausar membresía" onClick={() => setPauseTarget(c)}>
                        <Pause />
                      </Button>
                    </Tip>
                  )}
                  {status === 'paused' && (
                    <Tip label="Reactivar">
                      <Button variant="outline" size="icon-sm" aria-label="Reactivar membresía" onClick={() => void doResume(c)}>
                        <Play />
                      </Button>
                    </Tip>
                  )}
                </span>

                {/* Phones and tablets: one menu with words, not three bare icons. */}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="flex-none lg:hidden" aria-label={`Acciones de ${firstName(c)}`}>
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                    <DropdownMenuItem onSelect={() => setRenewTarget(c)}>
                      <RotateCw />
                      {renewLabel(status)}
                    </DropdownMenuItem>
                    {status === 'active' && (
                      <DropdownMenuItem onSelect={() => setPauseTarget(c)}>
                        <Pause />
                        Pausar
                      </DropdownMenuItem>
                    )}
                    {status === 'paused' && (
                      <DropdownMenuItem onSelect={() => void doResume(c)}>
                        <Play />
                        Reactivar
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => navigate(`/clients/${c.id}?tab=membership`)}>
                      <CreditCard />
                      Ver membresía
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            );
          })
        )}

        {isError && (
          <EmptyState
            icon={AlertCircle}
            title="No se pudieron cargar las membresías"
            description="Revisa tu conexión e inténtalo otra vez."
          >
            <Button variant="outline" onClick={() => void refetch()}>
              Reintentar
            </Button>
          </EmptyState>
        )}

        {!isError && clients && clients.length === 0 && (
          <EmptyState icon={Users} title="Aún no tienes clientes" description="Cada cliente trae su membresía.">
            <Button variant="outline" onClick={() => navigate('/clients')}>
              Ir a Clientes
            </Button>
          </EmptyState>
        )}

        {!isError && clients && clients.length > 0 && rows.length === 0 && (
          <EmptyState icon={CreditCard} title="Nada por aquí" description="Ninguna membresía con este estado.">
            <Button variant="outline" onClick={() => setFilter('all')}>
              Ver todas
            </Button>
          </EmptyState>
        )}
      </div>

      <AlertDialog open={!!renewTarget} onOpenChange={(o) => !o && setRenewTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {renewTarget && (renewTarget.membership ? '¿Renovar' : '¿Activar')} la membresía de{' '}
              {renewTarget && firstName(renewTarget)}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Queda activa hasta el {renewTarget && fmtDate(renewedUntil(renewTarget.membership, new Date()))}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => renewTarget && void doRenew(renewTarget)}>
              {renewTarget?.membership ? 'Renovar' : 'Activar'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!pauseTarget} onOpenChange={(o) => !o && setPauseTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Pausar la membresía de {pauseTarget && firstName(pauseTarget)}?</AlertDialogTitle>
            <AlertDialogDescription>Sigue entrando a la app; la membresía queda en pausa.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => pauseTarget && void doPause(pauseTarget)}>Pausar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
