import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { PremiumLogEntry, PremiumLogKind } from '@/types';
import {
  describeLogEntry,
  filterKinds,
  groupByDay,
  isLogFilter,
  LOG_FILTERS,
  logClientName,
  LOG_KINDS,
  mergeLogPages,
} from '@/lib/payment-log';

const entry = (kind: string, data: Record<string, unknown> = {}, over: Partial<PremiumLogEntry> = {}): PremiumLogEntry => ({
  id: 1,
  at: '2026-12-23T16:00:00+00:00',
  client_id: 'a',
  client_name: 'Ana',
  kind: kind as PremiumLogKind,
  data,
  ...over,
});
const view = (kind: string, data?: Record<string, unknown>, over?: Partial<PremiumLogEntry>) =>
  describeLogEntry(entry(kind, data, over));

const APPLE = { store: 'app_store', environment: 'production', product_id: 'hokage_monthly', outcome: 'synced' };
const NEXT_MONTH = '2027-01-23T16:00:00+00:00';

describe('a payment', () => {
  it('says what was bought, where, until when it is paid, and how much', () => {
    const v = view('purchase', { ...APPLE, amount: 9.99, currency: 'USD', ends_at: NEXT_MONTH });
    assert.equal(v.title, 'Compró una suscripción');
    assert.equal(v.detail, 'hokage_monthly · App Store · Pagado hasta el 23 ene 2027');
    assert.equal(v.amount, 'US$9.99');
    assert.equal(v.tone, 'success');
    assert.equal(v.problem, null);
    assert.equal(v.test, false);
  });

  it('is a renewal the next time', () => {
    assert.equal(view('renewal', { ...APPLE, amount: 599.5, currency: 'DOP' }).title, 'Se renovó la suscripción');
    assert.equal(view('renewal', { ...APPLE, amount: 599.5, currency: 'DOP' }).amount, 'RD$599.50');
  });

  it('marks a test purchase', () => {
    assert.equal(view('purchase', { ...APPLE, environment: 'sandbox' }).test, true);
  });

  it('calls a free trial a free trial', () => {
    const v = view('purchase', { ...APPLE, period_type: 'trial', amount: 0, currency: 'USD', ends_at: NEXT_MONTH });
    assert.equal(v.title, 'Empezó una prueba gratis');
    assert.equal(v.detail, 'hokage_monthly · App Store · Gratis hasta el 23 ene 2027');
    assert.equal(v.amount, 'Gratis');
  });

  it('does not call a gift from RevenueCat’s dashboard a purchase', () => {
    const v = view('one_time_purchase', { store: 'promotional', environment: 'production', amount: 0, currency: 'USD' });
    assert.equal(v.title, 'Recibió Premium de regalo');
    assert.equal(v.detail, 'Desde el panel de RevenueCat');
    assert.equal(v.amount, null);
    assert.equal(view('one_time_purchase', { ...APPLE, amount: 5, currency: 'USD' }).title, 'Hizo una compra única');
  });

  it('shows a refund as money going back, in red', () => {
    const v = view('refund', { ...APPLE, amount: -9.99, currency: 'USD', reason: 'CUSTOMER_SUPPORT' });
    assert.equal(v.title, 'Reembolso');
    assert.equal(v.amount, '−US$9.99');
    assert.equal(v.tone, 'danger');
    assert.match(v.detail, /^La tienda le devolvió el dinero · /);
  });

  it('shows no amount where no money moved, though RevenueCat sends a zero', () => {
    for (const kind of ['cancellation', 'expiration', 'billing_issue', 'product_change', 'paused']) {
      assert.equal(view(kind, { ...APPLE, amount: 0, currency: 'USD' }).amount, null, kind);
    }
  });

  it('survives an amount it cannot format', () => {
    assert.equal(view('purchase', { amount: 5, currency: 'pesos' }).amount, 'pesos 5');
    assert.equal(view('purchase', { amount: 5 }).amount, null);
    assert.equal(view('purchase', { amount: 'mucho', currency: 'USD' }).amount, null);
  });
});

describe('a cancellation', () => {
  it('says the client did it, and that it is paid until the end', () => {
    const v = view('cancellation', { ...APPLE, reason: 'UNSUBSCRIBE', ends_at: NEXT_MONTH });
    assert.equal(v.title, 'Canceló la renovación');
    assert.equal(v.detail, 'App Store · Pagado hasta el 23 ene 2027');
    assert.equal(v.tone, 'warning');
  });

  it('does not blame the client when the charge failed', () => {
    const v = view('cancellation', { ...APPLE, reason: 'BILLING_ERROR' });
    assert.equal(v.title, 'La renovación se canceló');
    assert.equal(v.detail, 'No se pudo cobrar · App Store');
  });

  it('says why a subscription ended', () => {
    const why = (reason?: string) => view('expiration', { store: 'app_store', reason }).detail;
    assert.equal(view('expiration').title, 'Terminó la suscripción');
    assert.equal(why('UNSUBSCRIBE'), 'La había cancelado · App Store');
    assert.equal(why('BILLING_ERROR'), 'No se pudo cobrar · App Store');
    assert.equal(why('CUSTOMER_SUPPORT'), 'Por un reembolso · App Store');
    assert.equal(why('SUBSCRIPTION_PAUSED'), 'Quedó en pausa · App Store');
    assert.equal(why('UNKNOWN'), 'App Store');
    assert.equal(why(), 'App Store');
  });

  it('words the rest of what a store reports', () => {
    assert.equal(view('uncancellation', APPLE).title, 'Volvió a activar la renovación');
    assert.equal(view('billing_issue', { store: 'play_store', grace_ends_at: NEXT_MONTH }).detail,
      'Google Play · La tienda reintenta hasta el 23 ene 2027');
    assert.equal(view('billing_issue').tone, 'danger');
    assert.equal(view('product_change', { product_id: 'mensual', new_product_id: 'anual' }).detail, 'mensual → anual');
    assert.equal(view('paused', { resumes_at: NEXT_MONTH }).detail, 'Vuelve el 23 ene 2027');
    assert.equal(view('store_other', { type: 'SOMETHING_NEW', store: 'app_store' }).detail, 'SOMETHING_NEW · App Store');
  });
});

describe('Premium on and off', () => {
  it('says because of what', () => {
    assert.deepEqual(
      [view('premium_on', { source: 'subscription' }).title, view('premium_on', { source: 'subscription' }).detail],
      ['Premium activado', 'Por su suscripción'],
    );
    assert.equal(view('premium_on', { source: 'membership' }).detail, 'Por su membresía');
    assert.equal(view('premium_off', { source: 'subscription' }).title, 'Premium desactivado');
    assert.equal(view('premium_off', { source: 'subscription' }).detail, 'Su suscripción ya no está activa');
    assert.equal(view('premium_off', { source: 'membership' }).detail, 'Su membresía ya no está activa');
  });

  it('marks the Premium of a test purchase as a test', () => {
    assert.equal(view('premium_on', { source: 'subscription', environment: 'sandbox' }).test, true);
    assert.equal(view('premium_on', { source: 'membership' }).test, false);
  });

  it('does not pretend it started the day the history did', () => {
    assert.equal(view('premium_on', { source: 'membership', initial: true }).detail, 'Ya lo tenía cuando empezó este historial');
  });

  it('says when the account was deleted, not that a payment ended', () => {
    assert.equal(view('premium_off', { source: 'subscription', account_deleted: true }).detail, 'Se borró la cuenta');
  });

  it('says what the switch does', () => {
    const on = entry('enforcement_on', {}, { client_id: null, client_name: null });
    assert.equal(describeLogEntry(on).title, 'Cobro de Premium encendido');
    assert.equal(logClientName(on), 'Todos los clientes');
    assert.equal(view('enforcement_off').detail, 'Todos tienen acceso');
  });
});

describe('a membership', () => {
  const m = { plan: 'Mensual', price: 2000, status: 'active', started_at: '2026-12-23', expires_at: '2027-01-22', by: 'coach' };

  it('says its terms when it is created', () => {
    assert.equal(view('membership_created', m).title, 'Membresía creada');
    assert.equal(view('membership_created', m).detail, 'Mensual · RD$ 2,000 · Hasta el 22 ene 2027');
    assert.equal(view('membership_created', { status: 'active', by: 'coach' }).detail, 'Sin vencimiento');
    assert.equal(view('membership_created', { ...m, status: 'paused' }).detail, 'Mensual · RD$ 2,000 · Hasta el 22 ene 2027 · Pausada');
  });

  it('says until when it was renewed, and what else changed with it', () => {
    assert.equal(view('membership_renewed', { ...m, before: { expires_at: '2026-12-23' } }).detail, 'Hasta el 22 ene 2027');
    assert.equal(
      view('membership_renewed', { ...m, before: { expires_at: '2026-12-23', status: 'expired', price: 1500 } }).detail,
      'Hasta el 22 ene 2027 · Precio: RD$ 1,500 → RD$ 2,000',
    );
  });

  it('says what was edited, before and after', () => {
    const detail = (before: Record<string, unknown>, after = {}) => view('membership_updated', { ...m, ...after, before }).detail;
    assert.equal(detail({ plan: 'Trimestral' }), 'Plan: Trimestral → Mensual');
    assert.equal(detail({ plan: null, price: null }), 'Plan: sin plan → Mensual · Precio: RD$ 0 → RD$ 2,000');
    assert.equal(detail({ expires_at: null }), 'Vence: sin vencimiento → 22 ene 2027');
    assert.equal(detail({ expires_at: '2027-02-10' }), 'Vence: 10 feb 2027 → 22 ene 2027');
    assert.equal(detail({ started_at: '2026-12-01' }), 'Inicio: 1 dic 2026 → 23 dic 2026');
  });

  it('tells a membership that ran out from one the coach ended', () => {
    assert.equal(view('membership_ended', { ...m, by: 'clock' }).title, 'Se venció la membresía');
    assert.equal(view('membership_ended', { ...m, by: 'clock' }).detail, 'Mensual · Venció el 22 ene 2027');
    assert.equal(view('membership_ended', { ...m, status: 'expired' }).title, 'Membresía marcada como vencida');
  });

  it('says when it was not done in the panel, or went with the account', () => {
    assert.equal(view('membership_paused', { ...m, by: 'server' }).detail, 'Hecho fuera del panel');
    assert.equal(view('membership_deleted', { ...m, by: 'server', account_deleted: true }).detail, 'Se borró la cuenta');
  });
});

describe('a store event that did not reach the client', () => {
  it('shows a failure, its reason, and that it is retried', () => {
    const v = view('renewal', { ...APPLE, outcome: 'failed', error: 'RevenueCat 500' });
    assert.equal(v.problem, 'No se pudo actualizar su acceso. RevenueCat lo vuelve a intentar. (RevenueCat 500)');
  });

  it('shows a payment that belongs to nobody', () => {
    const e = entry('purchase', { ...APPLE, outcome: 'unknown_user' }, { client_id: null, client_name: null });
    assert.equal(logClientName(e), 'Cuenta desconocida');
    // The name goes with the account; the row stays.
    assert.equal(logClientName({ ...e, client_id: 'c1' }), 'Cuenta eliminada');
    assert.equal(describeLogEntry(e).problem, 'No corresponde a ninguna cuenta de la app.');
  });

  it('shows that a deleted account is still being charged', () => {
    assert.equal(view('renewal', { ...APPLE, outcome: 'unknown_user' }).problem, 'La cuenta ya no existe y la tienda le sigue cobrando.');
    assert.equal(view('expiration', { ...APPLE, outcome: 'unknown_user' }).problem, 'La cuenta ya no existe.');
  });

  it('shows one that is still waiting', () => {
    assert.equal(view('purchase', { ...APPLE, outcome: 'received' }).problem, 'Todavía sin procesar.');
  });
});

describe('any entry', () => {
  it('has a title in words for every kind the database writes', () => {
    for (const kind of LOG_KINDS) {
      const v = view(kind);
      assert.ok(v.title && v.title !== 'Movimiento', kind);
      assert.ok(!/undefined|null|NaN|—/.test(`${v.title} ${v.detail} ${v.amount ?? ''}`), `${kind}: ${v.title} · ${v.detail}`);
    }
  });

  it('is still a row when the panel does not know its kind, or its data is empty', () => {
    for (const kind of ['gift', '', 'constructor', '__proto__']) {
      assert.equal(view(kind).title, 'Movimiento', kind || '(empty)');
    }
    assert.equal(view('gift').detail, 'gift');
    for (const kind of LOG_KINDS) assert.ok(describeLogEntry({ ...entry(kind), data: null as never }).title, kind);
  });
});

describe('the filters', () => {
  it('start with everything', () => {
    assert.equal(LOG_FILTERS[0].id, 'all');
    assert.equal(filterKinds('all'), null);
  });

  it('leave no kind that only shows under «Todo»', () => {
    const reachable = new Set(LOG_FILTERS.flatMap((f) => filterKinds(f.id) ?? []));
    assert.deepEqual(LOG_KINDS.filter((k) => !reachable.has(k)), []);
    assert.deepEqual([...reachable].filter((k) => !LOG_KINDS.includes(k)), []);
  });

  it('answer the questions they are named after', () => {
    assert.ok(filterKinds('payments')!.includes('refund') && filterKinds('payments')!.includes('renewal'));
    assert.deepEqual(filterKinds('renewals'), ['renewal', 'membership_renewed', 'uncancellation']);
    assert.ok(filterKinds('cancellations')!.includes('membership_cancelled') && filterKinds('cancellations')!.includes('expiration'));
    assert.deepEqual(filterKinds('premium'), ['premium_on', 'premium_off', 'temporary_grant', 'enforcement_on', 'enforcement_off']);
  });

  it('know their own names only', () => {
    assert.ok(isLogFilter('payments'));
    for (const v of [null, '', 'pagos', 'constructor']) assert.equal(isLogFilter(v), false);
  });
});

describe('the list', () => {
  const at = (id: number, d: Date) => entry('renewal', {}, { id, at: d.toISOString() });
  const now = new Date(2026, 11, 23, 15, 0);

  it('goes by day, newest first, in the reader’s own calendar', () => {
    const days = groupByDay(
      [
        at(4, new Date(2026, 11, 23, 14, 0)),
        at(3, new Date(2026, 11, 23, 0, 5)),
        at(2, new Date(2026, 11, 22, 23, 55)),
        at(1, new Date(2026, 10, 30, 12, 0)),
      ],
      now,
    );
    assert.deepEqual(days.map((d) => [d.label, d.entries.map((e) => e.id)]), [
      ['Hoy', [4, 3]],
      ['Ayer', [2]],
      ['30 nov 2026', [1]],
    ]);
    assert.equal(new Set(days.map((d) => d.key)).size, 3);
  });

  it('does not repeat a row that slid into the next page', () => {
    const a = at(1, now);
    const b = at(2, now);
    const c = at(3, now);
    assert.deepEqual(mergeLogPages([[c, b], [b, a]]).map((e) => e.id), [3, 2, 1]);
    assert.deepEqual(mergeLogPages(undefined), []);
  });
});
