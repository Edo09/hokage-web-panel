import { cn } from '@/lib/utils';

export interface FilterChip<T extends string> {
  id: T;
  label: string;
  /** How many items the chip would show; quieter than the label. */
  count?: number;
}

/**
 * A one-of-many filter as a row of chips: the one that's on is ink, the rest
 * are outlined. Wraps on phones; 36px tall, so they're easy to tap.
 */
export function FilterChips<T extends string>({
  options,
  value,
  onChange,
  className,
  'aria-label': ariaLabel,
}: {
  options: FilterChip<T>[];
  value: T;
  onChange: (id: T) => void;
  className?: string;
  'aria-label': string;
}) {
  return (
    <div role="group" aria-label={ariaLabel} className={cn('flex flex-wrap gap-1.5', className)}>
      {options.map((o) => {
        const on = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.id)}
            className={cn(
              'inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              on
                ? 'border-foreground bg-foreground text-background'
                : 'border-border text-muted-foreground hover:border-border-strong hover:text-foreground',
            )}
          >
            {o.label}
            {o.count != null && (
              <span className={cn('text-xs font-medium tabular-nums', on ? 'text-background/70' : 'text-faint')}>
                {o.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
