/**
 * How the payments history reads: what each row of premium_log says, which
 * ones each filter shows, and the days they are grouped by. The database holds
 * the facts (kind + data); the words are here, so changing one needs no
 * migration. A kind this panel does not know yet still gets a row: the app
 * repo's migrations ship first.
 */
import type { MembershipStatus, PremiumLogEntry, PremiumLogKind } from '@/types';
import { fmtDate, money, STATUS_LABELS } from '@/lib/utils';
import { storeLabel } from '@/lib/subscription';

/** Every kind the database writes, in the order of its own list. */
export const LOG_KINDS: readonly PremiumLogKind[] = [
  'purchase',
  'renewal',
  'one_time_purchase',
  'cancellation',
  'uncancellation',
  'refund',
  'refund_reversed',
  'billing_issue',
  'expiration',
  'product_change',
  'paused',
  'extended',
  'transfer',
  'temporary_grant',
  'store_other',
  'membership_created',
  'membership_renewed',
  'membership_updated',
  'membership_paused',
  'membership_resumed',
  'membership_cancelled',
  'membership_ended',
  'membership_deleted',
  'premium_on',
  'premium_off',
  'enforcement_on',
  'enforcement_off',
];

/* ---------- the filters ---------- */

export type LogFilter = 'all' | 'payments' | 'renewals' | 'cancellations' | 'premium' | 'memberships';

export const LOG_FILTERS: { id: LogFilter; label: string }[] = [
  { id: 'all', label: 'Todo' },
  { id: 'payments', label: 'Pagos' },
  { id: 'renewals', label: 'Renovaciones' },
  { id: 'cancellations', label: 'Cancelaciones' },
  { id: 'premium', label: 'Premium' },
  { id: 'memberships', label: 'Membresías' },
];

const FILTER_KINDS: Record<LogFilter, PremiumLogKind[] | null> = {
  all: null,
  payments: [
    'purchase',
    'renewal',
    'one_time_purchase',
    'refund',
    'refund_reversed',
    'billing_issue',
    'product_change',
    'extended',
    'transfer',
    'store_other',
  ],
  renewals: ['renewal', 'membership_renewed', 'uncancellation'],
  cancellations: ['cancellation', 'uncancellation', 'expiration', 'paused', 'membership_cancelled', 'membership_ended'],
  premium: ['premium_on', 'premium_off', 'temporary_grant', 'enforcement_on', 'enforcement_off'],
  memberships: LOG_KINDS.filter((k) => k.startsWith('membership_')),
};

export const isLogFilter = (v: string | null): v is LogFilter => LOG_FILTERS.some((f) => f.id === v);

/** The kinds a filter shows; null = all of them. */
export const filterKinds = (id: LogFilter): PremiumLogKind[] | null => FILTER_KINDS[id];

/* ---------- the words ---------- */

export type LogTone = 'success' | 'warning' | 'danger' | 'info' | 'muted';

export interface LogView {
  title: string;
  /** What else there is to say, in short pieces; '' when nothing. */
  detail: string;
  /** Only where money moved: «US$9.99», «−US$9.99», «Gratis». */
  amount: string | null;
  tone: LogTone;
  /** Why it did not reach the client, when it did not. */
  problem: string | null;
  /** A purchase from a store's test environment. */
  test: boolean;
}

type Data = Record<string, unknown>;

const text = (d: Data, key: string): string | null => {
  const v = d[key];
  return typeof v === 'string' && v !== '' ? v : null;
};
const join = (...parts: (string | null | false)[]): string => parts.filter(Boolean).join(' · ');
const date = (d: Data, key: string, words: string): string | null => {
  const v = text(d, key);
  return v && !Number.isNaN(Date.parse(v)) ? `${words} ${fmtDate(v)}` : null;
};

/** RevenueCat's amount in the currency the client paid in. */
function amountLabel(d: Data): string | null {
  const { amount, currency } = d;
  if (typeof amount !== 'number' || typeof currency !== 'string') return null;
  if (amount === 0) return 'Gratis';
  const abs = Math.abs(amount);
  let label: string;
  try {
    label = new Intl.NumberFormat('es-DO', { style: 'currency', currency }).format(abs);
  } catch {
    label = `${currency} ${abs}`; // not a currency code
  }
  return amount < 0 ? `−${label}` : label;
}

/** Why a subscription was cancelled or ended, in RevenueCat's codes. What the
 *  client did themselves is said differently in each case, so it is not here. */
const REASONS = new Map<string, string>([
  ['BILLING_ERROR', 'No se pudo cobrar'],
  ['PRICE_INCREASE', 'No aceptó el aumento de precio'],
  ['DEVELOPER_INITIATED', 'Cancelada desde RevenueCat o la tienda'],
  ['CUSTOMER_SUPPORT', 'Por un reembolso'],
  ['SUBSCRIPTION_PAUSED', 'Quedó en pausa'],
]);
const byTheClient = (reason: string | null) => reason === 'UNSUBSCRIBE' || reason === 'COMMITMENT_UNSUBSCRIBE';

/** Why an event of the store did not change anything, when it did not. */
function problemOf(e: PremiumLogEntry, d: Data): string | null {
  switch (d.outcome) {
    case 'failed': {
      const error = text(d, 'error');
      return `No se pudo actualizar su acceso. RevenueCat lo vuelve a intentar.${error ? ` (${error})` : ''}`;
    }
    case 'unknown_user':
      if (!e.client_id) return 'No corresponde a ninguna cuenta de la app.';
      // Deleting the account does not cancel the store's subscription.
      return e.kind === 'purchase' || e.kind === 'renewal'
        ? 'La cuenta ya no existe y la tienda le sigue cobrando.'
        : 'La cuenta ya no existe.';
    case 'received':
      return 'Todavía sin procesar.';
    default:
      return null;
  }
}

/** A membership's terms before and after an edit, only what changed. */
function changes(d: Data, keys: string[]): string[] {
  const before = d.before;
  if (before == null || typeof before !== 'object') return [];
  const was = before as Data;
  const day = (v: unknown, none: string) => (typeof v === 'string' ? fmtDate(v) : none);
  const words: Record<string, (v: unknown) => string> = {
    plan: (v) => (typeof v === 'string' ? v : 'sin plan'),
    price: (v) => money(typeof v === 'number' ? v : 0),
    started_at: (v) => day(v, 'sin fecha'),
    expires_at: (v) => day(v, 'sin vencimiento'),
  };
  const labels: Record<string, string> = { plan: 'Plan', price: 'Precio', started_at: 'Inicio', expires_at: 'Vence' };
  return keys.filter((k) => k in was).map((k) => `${labels[k]}: ${words[k](was[k])} → ${words[k](d[k])}`);
}

type Words = Pick<LogView, 'title' | 'detail' | 'tone'> & { amount?: string | null };

function words(kind: PremiumLogKind, d: Data): Words {
  const store = text(d, 'store') && storeLabel(text(d, 'store')!);
  const product = text(d, 'product_id');
  const reason = text(d, 'reason');
  const why = reason ? (REASONS.get(reason) ?? null) : null;
  const paidUntil = date(d, 'ends_at', 'Pagado hasta el');
  const plan = text(d, 'plan');
  const until = date(d, 'expires_at', 'Hasta el') ?? 'Sin vencimiento';
  const source = d.source;
  // The coach's own changes are the norm; only the others say who.
  const outside = d.account_deleted ? 'Se borró la cuenta' : d.by === 'server' ? 'Hecho fuera del panel' : null;

  switch (kind) {
    case 'purchase':
      return d.period_type === 'trial'
        ? {
            title: 'Empezó una prueba gratis',
            detail: join(product, store, date(d, 'ends_at', 'Gratis hasta el')),
            amount: amountLabel(d),
            tone: 'success',
          }
        : { title: 'Compró una suscripción', detail: join(product, store, paidUntil), amount: amountLabel(d), tone: 'success' };
    case 'renewal':
      return { title: 'Se renovó la suscripción', detail: join(product, store, paidUntil), amount: amountLabel(d), tone: 'success' };
    case 'one_time_purchase':
      // An entitlement granted by hand in RevenueCat arrives as a purchase.
      if (d.store === 'promotional') {
        return { title: 'Recibió Premium de regalo', detail: 'Desde el panel de RevenueCat', tone: 'success' };
      }
      return { title: 'Hizo una compra única', detail: join(product, store), amount: amountLabel(d), tone: 'success' };
    case 'cancellation':
      return {
        title: byTheClient(reason) ? 'Canceló la renovación' : 'La renovación se canceló',
        detail: join(why, store, paidUntil),
        tone: 'warning',
      };
    case 'uncancellation':
      return { title: 'Volvió a activar la renovación', detail: join(store, paidUntil), tone: 'success' };
    case 'refund':
      return {
        title: 'Reembolso',
        detail: join('La tienda le devolvió el dinero', product, store),
        amount: amountLabel(d),
        tone: 'danger',
      };
    case 'refund_reversed':
      return { title: 'Se anuló el reembolso', detail: join(product, store), amount: amountLabel(d), tone: 'success' };
    case 'billing_issue':
      return {
        title: 'La tienda no pudo cobrar',
        detail: join(store, date(d, 'grace_ends_at', 'La tienda reintenta hasta el')),
        tone: 'danger',
      };
    case 'expiration':
      return { title: 'Terminó la suscripción', detail: join(byTheClient(reason) ? 'La había cancelado' : why, store), tone: 'muted' };
    case 'product_change': {
      const next = text(d, 'new_product_id');
      return { title: 'Cambió de plan', detail: join(product && next ? `${product} → ${next}` : (next ?? product), store), tone: 'info' };
    }
    case 'paused':
      return { title: 'Pausó la suscripción', detail: join(store, date(d, 'resumes_at', 'Vuelve el')), tone: 'warning' };
    case 'extended':
      return { title: 'La tienda alargó la suscripción', detail: join(store, date(d, 'ends_at', 'Hasta el')), tone: 'info' };
    case 'transfer':
      return { title: 'La suscripción pasó a esta cuenta', detail: join(store), tone: 'info' };
    case 'temporary_grant':
      return { title: 'Acceso temporal', detail: join('La tienda todavía no confirma el pago', store), tone: 'info' };
    case 'store_other':
      return { title: 'Aviso de la tienda', detail: join(text(d, 'type'), store), tone: 'info' };

    case 'membership_created': {
      const status = d.status as MembershipStatus;
      const price = typeof d.price === 'number' && d.price > 0 && money(d.price);
      return {
        title: 'Membresía creada',
        detail: join(plan, price, until, status !== 'active' && (STATUS_LABELS[status] ?? null), outside),
        tone: 'success',
      };
    }
    case 'membership_renewed':
      return { title: 'Membresía renovada', detail: join(until, ...changes(d, ['plan', 'price']), outside), tone: 'success' };
    case 'membership_updated':
      return {
        title: 'Membresía editada',
        detail: join(...changes(d, ['plan', 'price', 'started_at', 'expires_at']), outside),
        tone: 'info',
      };
    case 'membership_paused':
      return { title: 'Membresía pausada', detail: join(...changes(d, ['plan', 'price', 'expires_at']), outside), tone: 'warning' };
    case 'membership_resumed':
      return { title: 'Membresía reactivada', detail: join(until, ...changes(d, ['plan', 'price']), outside), tone: 'success' };
    case 'membership_cancelled':
      return { title: 'Membresía cancelada', detail: join(...changes(d, ['plan', 'price', 'expires_at']), outside), tone: 'muted' };
    case 'membership_ended':
      return d.by === 'clock'
        ? { title: 'Se venció la membresía', detail: join(plan, date(d, 'expires_at', 'Venció el')), tone: 'muted' }
        : { title: 'Membresía marcada como vencida', detail: join(plan, outside), tone: 'muted' };
    case 'membership_deleted':
      return { title: 'Membresía eliminada', detail: join(outside), tone: 'muted' };

    case 'premium_on':
      return {
        title: 'Premium activado',
        detail: d.initial
          ? 'Ya lo tenía cuando empezó este historial'
          : join(source === 'subscription' && 'Por su suscripción', source === 'membership' && 'Por su membresía'),
        tone: 'success',
      };
    case 'premium_off':
      return {
        title: 'Premium desactivado',
        detail: d.account_deleted
          ? 'Se borró la cuenta'
          : join(
              source === 'subscription' && 'Su suscripción ya no está activa',
              source === 'membership' && 'Su membresía ya no está activa',
            ),
        tone: 'muted',
      };

    case 'enforcement_on':
      return { title: 'Cobro de Premium encendido', detail: 'Sin Premium ya no se ve el contenido del coach', tone: 'info' };
    case 'enforcement_off':
      return { title: 'Cobro de Premium apagado', detail: 'Todos tienen acceso', tone: 'info' };

    default:
      return { title: 'Movimiento', detail: String(kind), tone: 'info' };
  }
}

export function describeLogEntry(e: PremiumLogEntry): LogView {
  const d: Data = e.data ?? {};
  const w = words(e.kind, d);
  return { ...w, amount: w.amount ?? null, problem: problemOf(e, d), test: d.environment === 'sandbox' };
}

/** Whose row it is. A deleted account keeps its rows and loses its name. */
export function logClientName(e: PremiumLogEntry): string {
  if (e.client_name) return e.client_name;
  if (e.kind === 'enforcement_on' || e.kind === 'enforcement_off') return 'Todos los clientes';
  return e.client_id ? 'Cuenta eliminada' : 'Cuenta desconocida';
}

/* ---------- the list ---------- */

/** «11:12 a. m.»; the day is the group's heading. */
export const logTime = (at: string): string =>
  new Intl.DateTimeFormat('es-DO', { hour: 'numeric', minute: '2-digit' }).format(new Date(at));

/** The pages in one list. A row written while the coach scrolls pushes the
 *  others down, so the next page can start with one already shown. */
export function mergeLogPages(pages: PremiumLogEntry[][] | undefined): PremiumLogEntry[] {
  const seen = new Set<number>();
  return (pages ?? []).flat().filter((e) => !seen.has(e.id) && seen.add(e.id));
}

export interface LogDay {
  key: string;
  label: string;
  entries: PremiumLogEntry[];
}

/** Consecutive rows of the same calendar day (the browser's) under one heading. */
export function groupByDay(entries: PremiumLogEntry[], now: Date): LogDay[] {
  const today = fmtDate(now);
  const yesterday = fmtDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const days: LogDay[] = [];
  for (const e of entries) {
    const key = fmtDate(new Date(e.at));
    if (days.at(-1)?.key !== key) {
      days.push({ key, label: key === today ? 'Hoy' : key === yesterday ? 'Ayer' : key, entries: [] });
    }
    days.at(-1)!.entries.push(e);
  }
  return days;
}
