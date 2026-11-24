import type { Subscription } from '@/types';
import { subscriptionLine, subscriptionView, type SubscriptionTone } from '@/lib/subscription';
import { cn } from '@/lib/utils';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

const PILL_TONE: Record<SubscriptionTone, string> = {
  success: 'bg-success/15 text-success',
  warning: 'bg-warning/15 text-warning',
  danger: 'bg-destructive/15 text-destructive',
  muted: 'bg-muted text-muted-foreground',
};

/**
 * The client's store subscription (Apple or Google, through RevenueCat), read
 * only: the coach cannot edit it, the store manages it. Sits beside the manual
 * membership on the Membresía tab, which is untouched.
 */
export function SubscriptionCard({ subscription }: { subscription: Subscription }) {
  const v = subscriptionView(subscription, new Date());
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle>Suscripción de la tienda</CardTitle>
        <span
          className={cn('inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold', PILL_TONE[v.tone])}
        >
          {v.statusLabel}
        </span>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-4 text-sm">
          <div className="min-w-0">
            <dt className="text-xs text-faint">Tienda</dt>
            <dd className="mt-0.5 truncate font-semibold">{v.storeLabel}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-faint">Producto</dt>
            <dd className="mt-0.5 truncate font-semibold" title={v.product}>
              {v.product}
            </dd>
          </div>
        </dl>
        {v.dateLabel && <p className="mt-4 text-sm font-semibold">{v.dateLabel}</p>}
        {v.hint && <p className="mt-1 text-[13px] text-warning">{v.hint}</p>}
        {v.sandbox && (
          <p className="mt-3">
            <span className="inline-flex rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
              Compra de prueba (sandbox)
            </span>
          </p>
        )}
        <p className="mt-4 text-xs text-faint">Solo lectura: la gestiona la tienda.</p>
      </CardContent>
    </Card>
  );
}

/** The subscription as one quiet line under a client's name in the Membresías list. */
export function SubscriptionLine({ subscription, className }: { subscription: Subscription; className?: string }) {
  const line = subscriptionLine(subscriptionView(subscription, new Date()));
  return (
    <span title={line} className={cn('line-clamp-2 break-words text-xs text-faint', className)}>
      {line}
    </span>
  );
}
