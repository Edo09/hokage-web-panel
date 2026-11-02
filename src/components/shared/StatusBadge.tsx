import type { MembershipStatus } from '@/types';
import { cn, STATUS_LABELS } from '@/lib/utils';

/** A membership's state, or 'none' while the client has no membership. */
export type BadgeStatus = MembershipStatus | 'none';

const STYLES: Record<BadgeStatus, string> = {
  active: 'bg-success/15 text-success',
  expired: 'bg-destructive/15 text-destructive',
  paused: 'bg-warning/15 text-warning',
  cancelled: 'bg-muted text-muted-foreground',
  // Outlined and dashed: nothing there yet (not a state like paused).
  none: 'border border-dashed border-border-strong py-[3px] text-muted-foreground',
};

export function StatusBadge({ status, className }: { status: BadgeStatus; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold',
        STYLES[status],
        className,
      )}
    >
      {status === 'none' ? 'Sin membresía' : STATUS_LABELS[status]}
    </span>
  );
}

/** Coach (ink) vs Propia (blue) — who owns a routine or meal. */
export function OwnerBadge({ assignedBy, className }: { assignedBy: string | null; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex flex-none rounded-full px-2 py-0.5 text-xs font-semibold',
        assignedBy ? 'bg-muted text-foreground' : 'bg-secondary/15 text-secondary',
        className,
      )}
    >
      {assignedBy ? 'Coach' : 'Propia'}
    </span>
  );
}
