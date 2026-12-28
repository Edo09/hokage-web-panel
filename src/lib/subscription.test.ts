import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Subscription } from '@/types';
import { SUBSCRIPTION_COLUMNS, grantsAccess, storeLabel, subscriptionLine, subscriptionView } from '@/lib/subscription';

const NOW = new Date('2026-11-24T16:00:00Z');

/** A monthly subscription renewing on 12 Dec. Timestamps sit at midday UTC so the local date cannot slip. */
const sub = (over: Partial<Subscription> = {}): Subscription => ({
  user_id: 'u1',
  product_id: 'hokage_monthly',
  store: 'app_store',
  environment: 'production',
  status: 'active',
  is_premium: true,
  will_renew: true,
  started_at: '2026-10-12T12:00:00Z',
  current_period_started_at: '2026-11-12T12:00:00Z',
  expires_at: '2026-12-12T12:00:00Z',
  grace_expires_at: null,
  access_until: '2026-12-12T12:00:00Z',
  last_synced_at: '2026-11-24T12:00:00Z',
  ...over,
});

const everyString = (v: object) => Object.values(v).filter((x): x is string => typeof x === 'string');

describe('subscriptionView', () => {
  it('an active monthly subscription: Activa, renews on the period end', () => {
    assert.deepEqual(subscriptionView(sub(), NOW), {
      status: 'active',
      statusLabel: 'Activa',
      tone: 'success',
      grantsAccess: true,
      storeLabel: 'App Store',
      product: 'hokage_monthly',
      sandbox: false,
      dateLabel: 'Se renueva el 12 dic 2026',
      hint: null,
    });
  });

  it('a cancelled one still has access until its end', () => {
    const v = subscriptionView(sub({ status: 'cancelled', will_renew: false }), NOW);
    assert.equal(v.status, 'cancelled');
    assert.equal(v.statusLabel, 'Cancelada');
    assert.equal(v.tone, 'warning');
    assert.equal(v.grantsAccess, true);
    assert.equal(v.dateLabel, 'Termina el 12 dic 2026');
    assert.equal(v.hint, null);
  });

  it('a billing issue keeps access to the end of the grace period and says why', () => {
    const v = subscriptionView(
      sub({
        status: 'billing_issue',
        will_renew: false,
        expires_at: '2026-11-20T12:00:00Z',
        grace_expires_at: '2026-12-03T12:00:00Z',
        access_until: '2026-12-03T12:00:00Z',
      }),
      NOW,
    );
    assert.equal(v.statusLabel, 'Problema de pago');
    assert.equal(v.tone, 'warning');
    assert.equal(v.grantsAccess, true);
    assert.equal(v.dateLabel, 'Termina el 3 dic 2026');
    assert.equal(v.hint, 'La tienda no pudo cobrar.');
  });

  it('an expired one: Vencida, history, with the day it ended', () => {
    const v = subscriptionView(
      sub({ status: 'expired', is_premium: false, will_renew: false, expires_at: '2026-11-01T12:00:00Z', access_until: '2026-11-01T12:00:00Z' }),
      NOW,
    );
    assert.equal(v.status, 'expired');
    assert.equal(v.statusLabel, 'Vencida');
    assert.equal(v.tone, 'muted');
    assert.equal(v.grantsAccess, false);
    assert.equal(v.dateLabel, 'Terminó el 1 nov 2026');
    assert.equal(v.hint, null);
  });

  it('a renewal that is late still reads active, with no date that has passed, and says what is awaited', () => {
    const late = { expires_at: '2026-11-24T12:00:00Z', access_until: '2026-11-24T12:00:00Z' };
    const v = subscriptionView(sub(late), NOW);
    assert.equal(v.status, 'active');
    assert.equal(v.statusLabel, 'Activa');
    assert.equal(v.tone, 'success');
    assert.equal(v.grantsAccess, true);
    assert.equal(v.dateLabel, 'Debía renovarse el 24 nov 2026');
    assert.equal(v.hint, 'La tienda aún no confirma la renovación.');
    assert.equal(subscriptionLine(v), 'Suscripción · Activa · App Store · Debía renovarse el 24 nov 2026');
  });

  it('a row stored as active whose renewal never came reads expired', () => {
    const v = subscriptionView(sub({ access_until: '2026-11-20T12:00:00Z' }), NOW);
    assert.equal(v.status, 'expired');
    assert.equal(v.statusLabel, 'Vencida');
    assert.equal(v.grantsAccess, false);
    assert.equal(v.dateLabel, 'Terminó el 20 nov 2026');
  });

  it('a revoked subscription (a refund) reads expired and counts its end from the sync that revoked it', () => {
    const v = subscriptionView(sub({ is_premium: false }), NOW);
    assert.equal(v.status, 'expired');
    assert.equal(v.grantsAccess, false);
    assert.equal(v.dateLabel, 'Terminó el 24 nov 2026');
  });

  it('an open-ended grant (access_until infinity) never prints a date', () => {
    const v = subscriptionView(sub({ access_until: 'infinity', expires_at: null }), NOW);
    assert.equal(v.grantsAccess, true);
    assert.equal(v.status, 'active');
    assert.equal(v.dateLabel, 'Sin vencimiento');
    for (const s of everyString(v)) assert.doesNotMatch(s, /Invalid|NaN/);
  });

  it('a revoked open-ended grant ended at its last sync', () => {
    const v = subscriptionView(sub({ access_until: 'infinity', expires_at: null, is_premium: false }), NOW);
    assert.equal(v.grantsAccess, false);
    assert.equal(v.dateLabel, 'Terminó el 24 nov 2026');
  });

  it('active without a period end has no date to show', () => {
    assert.equal(subscriptionView(sub({ expires_at: null }), NOW).dateLabel, null);
  });

  it('an end it cannot read is not access and prints no date', () => {
    const v = subscriptionView(sub({ access_until: 'soon' }), NOW);
    assert.equal(v.grantsAccess, false);
    for (const s of everyString(v)) assert.doesNotMatch(s, /Invalid|NaN/);
  });

  it('a renewal date it cannot read is left out, not printed as NaN', () => {
    const v = subscriptionView(sub({ expires_at: 'soon' }), NOW);
    assert.equal(v.dateLabel, null);
    for (const s of everyString(v)) assert.doesNotMatch(s, /Invalid|NaN/);
  });

  it('the sandbox flag follows the environment', () => {
    assert.equal(subscriptionView(sub({ environment: 'sandbox' }), NOW).sandbox, true);
    assert.equal(subscriptionView(sub({ environment: 'production' }), NOW).sandbox, false);
  });
});

describe('grantsAccess', () => {
  it('needs is_premium and an end after now', () => {
    assert.equal(grantsAccess(sub(), NOW), true);
    assert.equal(grantsAccess(sub({ is_premium: false }), NOW), false);
    assert.equal(grantsAccess(sub({ will_renew: false, access_until: NOW.toISOString() }), NOW), false, 'ending this very moment is over');
    assert.equal(grantsAccess(sub({ access_until: '2026-11-24T16:00:01Z' }), NOW), true);
    assert.equal(grantsAccess(sub({ access_until: 'infinity' }), NOW), true);
  });

  it('counts one that is set to renew for 72 hours past its end, as the server does', () => {
    const ended = (hours: number, over: Partial<Subscription> = {}) =>
      grantsAccess(sub({ access_until: new Date(NOW.getTime() - hours * 3_600_000).toISOString(), ...over }), NOW);
    assert.equal(ended(0), true);
    assert.equal(ended(71.9), true);
    assert.equal(ended(72), false);
    assert.equal(ended(1, { status: 'cancelled', will_renew: false }), false, 'cancelled');
    assert.equal(ended(1, { status: 'billing_issue', will_renew: false }), false, 'a failed charge');
    assert.equal(ended(1, { status: 'cancelled' }), false, 'the status alone is enough');
    assert.equal(ended(1, { will_renew: false }), false, 'and so is not renewing');
    assert.equal(ended(1, { is_premium: false }), false, 'revoked');
  });
});

describe('storeLabel', () => {
  it('names the stores the way the coach knows them', () => {
    const cases: [string, string][] = [
      ['app_store', 'App Store'],
      ['APP_STORE', 'App Store'],
      ['mac_app_store', 'App Store'],
      ['play_store', 'Google Play'],
      ['PLAY_STORE', 'Google Play'],
      ['test_store', 'Tienda de pruebas'],
      ['promotional', 'Promoción'],
      ['stripe', 'Web'],
      ['rc_billing', 'Web'],
      ['amazon', 'Amazon'],
      ['unknown', 'Tienda'],
      ['', 'Tienda'],
      ['some_new_store', 'some_new_store'],
    ];
    for (const [store, label] of cases) assert.equal(storeLabel(store), label, store || '(empty)');
  });
});

describe('SUBSCRIPTION_COLUMNS', () => {
  it('lists every column the view reads and none that carry ids from the store', () => {
    const cols = SUBSCRIPTION_COLUMNS.split(',').map((c) => c.trim());
    for (const c of ['user_id', 'product_id', 'store', 'environment', 'status', 'is_premium', 'will_renew', 'expires_at', 'grace_expires_at', 'access_until', 'last_synced_at']) {
      assert.ok(cols.includes(c), c);
    }
    assert.ok(!cols.includes('rc_app_user_id') && !cols.includes('last_event_id'));
  });
});

describe('subscriptionLine', () => {
  it('is one quiet line: the store, the state and the date', () => {
    assert.equal(subscriptionLine(subscriptionView(sub(), NOW)), 'Suscripción · Activa · App Store · Se renueva el 12 dic 2026');
  });

  it('marks a test purchase', () => {
    assert.equal(
      subscriptionLine(subscriptionView(sub({ environment: 'sandbox', store: 'play_store' }), NOW)),
      'Suscripción · Activa · Google Play · Se renueva el 12 dic 2026 · prueba',
    );
  });

  it('leaves out a date it does not have, with no dangling separator', () => {
    assert.equal(subscriptionLine(subscriptionView(sub({ expires_at: null }), NOW)), 'Suscripción · Activa · App Store');
  });

  it('says when it ended', () => {
    const v = subscriptionView(sub({ access_until: '2026-11-20T12:00:00Z' }), NOW);
    assert.equal(subscriptionLine(v), 'Suscripción · Vencida · App Store · Terminó el 20 nov 2026');
  });
});
