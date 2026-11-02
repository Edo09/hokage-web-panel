import { Link } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export type StatTone = 'primary' | 'secondary' | 'warning' | 'success';

const ICON: Record<StatTone, string> = {
  primary: 'text-foreground',
  secondary: 'text-secondary',
  warning: 'text-warning',
  success: 'text-success',
};

/** One number the coach checks every morning, with a line of context. */
export function StatTile({
  label,
  value,
  sub,
  subTone = 'muted',
  icon: Icon,
  tone,
  to,
}: {
  label: string;
  value: string | number;
  sub: string;
  subTone?: 'muted' | 'success' | 'warning';
  icon: LucideIcon;
  tone: StatTone;
  /** Makes the whole tile a link to where the number comes from. */
  to?: string;
}) {
  const tile = (
    <Card
      className={cn(
        'flex h-full min-h-[104px] flex-col gap-2 p-3 sm:min-h-[116px] sm:gap-3 sm:p-4',
        to && 'transition-colors hover:border-border-strong',
      )}
    >
      <div className="flex items-center gap-2 text-[13px] font-medium text-muted-foreground">
        <Icon className={cn('h-4 w-4 flex-none', ICON[tone])} strokeWidth={2} />
        <span className="truncate">{label}</span>
      </div>
      <div className="display text-[30px] tabular-nums sm:text-[36px]">{value}</div>
      <div
        className={cn(
          'mt-auto line-clamp-2 text-xs',
          subTone === 'success' && 'text-success',
          subTone === 'warning' && 'text-warning',
          subTone === 'muted' && 'text-muted-foreground',
        )}
      >
        {sub}
      </div>
    </Card>
  );
  return to ? (
    <Link to={to} className="rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {tile}
    </Link>
  ) : (
    tile
  );
}
