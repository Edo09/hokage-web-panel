import { lazy, Suspense } from 'react';
import type { ClientWithMeta } from '@/types';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

// Lazy: the body artwork behind it is ~100 KB, only needed where it shows.
const MuscleMapCard = lazy(() => import('@/components/muscles/MuscleMapCard'));

/** The client's muscle map (Resumen and Seguimiento), loaded on demand. */
export function MuscleMap({ client }: { client: ClientWithMeta }) {
  return (
    <Suspense
      fallback={
        <Card className="p-5" aria-busy="true">
          <Skeleton className="h-5 w-28" />
          <Skeleton className="mt-4 h-[260px] rounded-xl" />
        </Card>
      }
    >
      <MuscleMapCard client={client} />
    </Suspense>
  );
}
