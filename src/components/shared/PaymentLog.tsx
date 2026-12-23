import { Link } from 'react-router-dom';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeftRight,
  CalendarPlus,
  CalendarX2,
  CircleX,
  CreditCard,
  Hourglass,
  Info,
  Pause,
  Pencil,
  Play,
  ReceiptText,
  RotateCw,
  ShieldCheck,
  ShieldOff,
  ShoppingBag,
  ToggleLeft,
  ToggleRight,
  Trash2,
  TriangleAlert,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import type { PremiumLogEntry, PremiumLogKind } from '@/types';
import { getPremiumEnforced } from '@/services/access';
import { listPaymentLog } from '@/services/payment-log';
import {
  describeLogEntry,
  filterKinds,
  groupByDay,
  logClientName,
  logTime,
  mergeLogPages,
  type LogFilter,
  type LogTone,
} from '@/lib/payment-log';
import { qk } from '@/lib/queryClient';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/shared/EmptyState';
import { TableSkeleton } from '@/components/shared/TableSkeleton';

const TILE: Record<LogTone, string> = {
  success: 'bg-success/15 text-success',
  warning: 'bg-warning/15 text-warning',
  danger: 'bg-destructive/15 text-destructive',
  info: 'bg-secondary/15 text-secondary',
  muted: 'bg-muted text-muted-foreground',
};

const ICON: Partial<Record<PremiumLogKind, LucideIcon>> = {
  purchase: ShoppingBag,
  renewal: RotateCw,
  one_time_purchase: ShoppingBag,
  cancellation: CircleX,
  uncancellation: RotateCw,
  refund: Undo2,
  refund_reversed: ShoppingBag,
  billing_issue: TriangleAlert,
  expiration: CalendarX2,
  product_change: ArrowLeftRight,
  paused: Pause,
  extended: CalendarPlus,
  transfer: ArrowLeftRight,
  temporary_grant: Hourglass,
  membership_created: CreditCard,
  membership_renewed: RotateCw,
  membership_updated: Pencil,
  membership_paused: Pause,
  membership_resumed: Play,
  membership_cancelled: CircleX,
  membership_ended: CalendarX2,
  membership_deleted: Trash2,
  premium_on: ShieldCheck,
  premium_off: ShieldOff,
  enforcement_on: ToggleRight,
  enforcement_off: ToggleLeft,
};

/** While the switch is off, «Premium desactivado» would read as a client who
 *  was locked out. Nothing to say once it is on, or when it cannot be asked. */
export function PremiumOffNote() {
  const { data: enforced } = useQuery({ queryKey: qk.premiumEnforced, queryFn: getPremiumEnforced });
  if (enforced !== false) return null;
  return (
    <p className="text-[13px] text-muted-foreground">
      El cobro de Premium está apagado: por ahora nadie pierde acceso, aunque aquí diga «Premium desactivado».
    </p>
  );
}

/**
 * The payments history as a list by day: every client's on its own page, or
 * one client's (`clientId`) on their Membresía tab, where the name is left out.
 */
export function PaymentLog({
  clientId,
  filter = 'all',
  pageSize = 50,
  onShowAll,
}: {
  clientId?: string;
  filter?: LogFilter;
  pageSize?: number;
  /** Offered when the filter has nothing to show. */
  onShowAll?: () => void;
}) {
  const query = useInfiniteQuery({
    queryKey: qk.paymentLog(clientId ?? null, filter),
    queryFn: ({ pageParam }) => listPaymentLog({ kinds: filterKinds(filter), clientId, from: pageParam, count: pageSize }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.length < pageSize ? undefined : pages.flat().length),
    // The stores write here on their own time: ask again on every visit.
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  const entries = mergeLogPages(query.data?.pages);

  if (query.isPending) return <TableSkeleton cols={3} rows={clientId ? 3 : 6} />;

  // A failed refetch keeps showing what is already loaded.
  if (!query.data) {
    return (
      <EmptyState icon={AlertCircle} title="No se pudo cargar el historial" description="Revisa tu conexión e inténtalo otra vez.">
        <Button variant="outline" onClick={() => void query.refetch()}>
          Reintentar
        </Button>
      </EmptyState>
    );
  }

  if (entries.length === 0) {
    return filter === 'all' ? (
      <EmptyState
        icon={ReceiptText}
        title="Todavía no hay movimientos"
        description="Aquí queda cada compra, renovación, cancelación y cambio de membresía."
        className={clientId ? 'py-6' : undefined}
      />
    ) : (
      <EmptyState icon={ReceiptText} title="Nada por aquí" description="Ningún movimiento de este tipo.">
        {onShowAll && (
          <Button variant="outline" onClick={onShowAll}>
            Ver todo
          </Button>
        )}
      </EmptyState>
    );
  }

  return (
    <>
      {groupByDay(entries, new Date()).map((day) => (
        <section key={day.key} aria-label={day.label}>
          <h3 className="border-b border-border bg-muted/50 px-4 py-2 text-xs font-medium text-muted-foreground sm:px-5">{day.label}</h3>
          <ul>
            {day.entries.map((e) => (
              <LogRow key={e.id} entry={e} withClient={!clientId} />
            ))}
          </ul>
        </section>
      ))}
      {query.hasNextPage && (
        <div className="flex justify-center px-4 py-3">
          <Button variant="ghost" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
            {query.isFetchingNextPage ? 'Cargando…' : 'Cargar más'}
          </Button>
        </div>
      )}
    </>
  );
}

function LogRow({ entry, withClient }: { entry: PremiumLogEntry; withClient: boolean }) {
  const v = describeLogEntry(entry);
  const Icon = ICON[entry.kind] ?? Info;
  const name = logClientName(entry);
  return (
    <li className="flex items-start gap-3 border-b border-border px-4 py-3 sm:px-5">
      <span aria-hidden="true" className={cn('mt-0.5 flex h-9 w-9 flex-none items-center justify-center rounded-lg', TILE[v.tone])}>
        <Icon className="h-4 w-4" strokeWidth={2} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold leading-snug">
          {v.title}
          {v.test && (
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">Prueba</span>
          )}
        </p>
        {(withClient || v.detail) && (
          <p className="mt-0.5 break-words text-[13px] text-muted-foreground">
            {withClient &&
              (entry.client_id && entry.client_name ? (
                <Link
                  to={`/clients/${entry.client_id}?tab=membership`}
                  className="rounded font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {name}
                </Link>
              ) : (
                <span className="font-medium text-foreground">{name}</span>
              ))}
            {withClient && v.detail && ' · '}
            {v.detail}
          </p>
        )}
        {v.problem && <p className="mt-1 break-words text-[13px] text-destructive">{v.problem}</p>}
      </div>
      <div className="flex-none text-right">
        {v.amount && <p className="text-sm font-semibold tabular-nums leading-snug">{v.amount}</p>}
        <time dateTime={entry.at} className={cn('block text-xs tabular-nums text-faint', v.amount ? 'mt-1' : 'mt-0.5')}>
          {logTime(entry.at)}
        </time>
      </div>
    </li>
  );
}
