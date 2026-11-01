import { cn } from '@/lib/utils';

/**
 * The mobile app's screentone: a band of faint red halftone dots off the
 * bottom-left of the page (`.screentone` in index.css). Without a `left` it
 * stays where it's rendered, so put it first in the column it should hug.
 */
export function Screentone({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn('screentone', className)} />;
}
