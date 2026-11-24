import type { ContentRequest } from '@/types';
import { requestsSummary } from '@/lib/requests';
import { cn } from '@/lib/utils';

const PILL = 'inline-flex flex-none items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold';

/** «Solicitud»: this client asked for a program or a nutrition plan and is waiting. */
export function RequestPill({ requests, className }: { requests: readonly ContentRequest[]; className?: string }) {
  const what = requestsSummary(requests);
  return (
    <span title={what} className={cn(PILL, 'bg-secondary/15 text-secondary', className)}>
      Solicitud
      {what && <span className="sr-only">: {what}</span>}
    </span>
  );
}

/** «Sin acceso»: Premium is enforced and this client has none. */
export function NoAccessPill({ className }: { className?: string }) {
  return <span className={cn(PILL, 'bg-warning/15 text-warning', className)}>Sin acceso</span>;
}

/** «Suscripción»: no membership, but a store subscription that grants access. */
export function SubscriptionPill({ className }: { className?: string }) {
  return <span className={cn(PILL, 'bg-success/15 text-success', className)}>Suscripción</span>;
}
