import type { ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** "Go to that tab" under a card: one look for all of them. */
export function GoLink({ onClick, children, className }: { onClick: () => void; children: ReactNode; className?: string }) {
  return (
    <Button type="button" variant="ghost" size="sm" className={className ?? '-ml-2 w-fit gap-1 px-2 text-[13px]'} onClick={onClick}>
      {children}
      <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} />
    </Button>
  );
}
