/**
 * The store subscription as the coach reads it (read-only): what to call its
 * state, its store, and when it renews or ends. The rule for access itself is
 * the server's (premium_source_for: is_premium and access_until in the future,
 * or up to 72 hours past for one that is set to renew); this only words it, and
 * never trusts the stored status over the clock: a row that still says
 * «active» once those hours are over reads «Vencida».
 */
import type { Subscription, SubscriptionStatus } from '@/types';
import { fmtDate } from '@/lib/utils';

/** What the services select: no store ids, nothing the coach cannot use. */
export const SUBSCRIPTION_COLUMNS =
  'user_id, product_id, store, environment, status, is_premium, will_renew, started_at, current_period_started_at, expires_at, grace_expires_at, access_until, last_synced_at';

/** `access_until` for an open-ended grant (a promotional entitlement). */
const OPEN_ENDED = 'infinity';

const time = (iso: string | null): number | null => {
  if (iso == null) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
};

/** The store can confirm a renewal minutes or hours after its date: the server
 *  goes on counting a subscription that is set to renew for this long. */
const RENEWAL_WAIT_MS = 72 * 3_600_000;

/** The server's rule: premium, and the end of access still ahead, or a renewal that is only late. */
export function grantsAccess(s: Subscription, now: Date): boolean {
  if (!s.is_premium) return false;
  if (s.access_until === OPEN_ENDED) return true;
  const end = time(s.access_until);
  const renews = s.status === 'active' && s.will_renew;
  return end != null && now.getTime() < end + (renews ? RENEWAL_WAIT_MS : 0);
}

/** When a subscription that no longer grants access ended. A revoked one
 *  (is_premium false: a refund) counts from the sync that revoked it, as the
 *  server does for its own grace. Null when no date can be read. */
function endedAt(s: Subscription): number | null {
  const end = s.access_until === OPEN_ENDED ? Infinity : time(s.access_until);
  if (s.is_premium) return end != null && Number.isFinite(end) ? end : null;
  const synced = time(s.last_synced_at);
  if (end == null) return synced;
  if (synced == null) return Number.isFinite(end) ? end : null;
  return Math.min(end, synced);
}

const STORES = new Map<string, string>([
  ['app_store', 'App Store'],
  ['mac_app_store', 'App Store'],
  ['play_store', 'Google Play'],
  ['test_store', 'Tienda de pruebas'],
  ['promotional', 'Promoción'],
  ['stripe', 'Web'],
  ['rc_billing', 'Web'],
  ['amazon', 'Amazon'],
  ['unknown', 'Tienda'],
]);

/** RevenueCat's store ids (any case) in the coach's words; a new one shows as it is. */
export function storeLabel(store: string): string {
  const key = store.trim().toLowerCase();
  if (key === '') return 'Tienda';
  return STORES.get(key) ?? store;
}

export type SubscriptionTone = 'success' | 'warning' | 'danger' | 'muted';

export interface SubscriptionView {
  /** The effective state: a row that no longer grants access is expired. */
  status: SubscriptionStatus;
  statusLabel: string;
  tone: SubscriptionTone;
  grantsAccess: boolean;
  storeLabel: string;
  /** The product id as stored (the store's own, never mapped to a plan name). */
  product: string;
  sandbox: boolean;
  /** «Se renueva el …», «Debía renovarse el …», «Termina el …», «Terminó el …», «Sin vencimiento»; null when there is no date. */
  dateLabel: string | null;
  hint: string | null;
}

const LABEL: Record<SubscriptionStatus, string> = {
  active: 'Activa',
  cancelled: 'Cancelada',
  billing_issue: 'Problema de pago',
  expired: 'Vencida',
};

// A lapsed subscription is history (and may sit beside a membership that
// still grants access), so it is quiet, not red.
const TONE: Record<SubscriptionStatus, SubscriptionTone> = {
  active: 'success',
  cancelled: 'warning',
  billing_issue: 'warning',
  expired: 'muted',
};

function dateLabel(s: Subscription, status: SubscriptionStatus, now: Date): string | null {
  if (status === 'expired') {
    const t = endedAt(s);
    return t == null ? null : `Terminó el ${fmtDate(new Date(t))}`;
  }
  if (s.access_until === OPEN_ENDED) return 'Sin vencimiento';
  if (status === 'active') {
    const renews = time(s.expires_at);
    if (renews == null) return null;
    return `${renews > now.getTime() ? 'Se renueva' : 'Debía renovarse'} el ${fmtDate(s.expires_at)}`;
  }
  return `Termina el ${fmtDate(s.access_until)}`;
}

export function subscriptionView(s: Subscription, now: Date): SubscriptionView {
  const grants = grantsAccess(s, now);
  const status: SubscriptionStatus = grants ? s.status : 'expired';
  const end = time(s.access_until);
  const late = status === 'active' && end != null && end <= now.getTime();
  return {
    status,
    statusLabel: LABEL[status],
    tone: TONE[status],
    grantsAccess: grants,
    storeLabel: storeLabel(s.store),
    product: s.product_id,
    sandbox: s.environment === 'sandbox',
    dateLabel: dateLabel(s, status, now),
    hint:
      status === 'billing_issue' ? 'La tienda no pudo cobrar.' : late ? 'La tienda aún no confirma la renovación.' : null,
  };
}

/** One quiet line for a list row: «Suscripción · Activa · App Store · Se renueva el 12 dic 2026». */
export function subscriptionLine(v: SubscriptionView): string {
  return ['Suscripción', v.statusLabel, v.storeLabel, v.dateLabel, v.sandbox ? 'prueba' : null].filter(Boolean).join(' · ');
}
