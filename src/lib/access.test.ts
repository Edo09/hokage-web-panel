import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ClientAccess, MembershipStatus } from '@/types';
import {
  accessSummary,
  describeAccess,
  isActiveClient,
  isCoached,
  isLocked,
  parseClientAccess,
  parseEnforced,
} from '@/lib/access';

/** What the server answers while the switch is off for a client with nothing. */
const access = (over: Partial<ClientAccess> = {}): ClientAccess => ({
  enforced: false,
  hasAccess: true,
  source: null,
  beingCoached: true,
  endsAt: null,
  ...over,
});

const STATUSES: (MembershipStatus | null)[] = [null, 'active', 'paused', 'expired', 'cancelled'];
const membership = (status: MembershipStatus | null) => (status ? { status } : null);
/** The expression the panel used before Premium (lib/insights.ts). */
const oldCoached = (status: MembershipStatus | null) => status === 'active' || status == null;

describe('parseClientAccess', () => {
  it('keeps the live shape while the switch is off: a client with nothing and one with a membership', () => {
    const map = parseClientAccess(
      [
        { client_id: 'b', has_access: true, source: null, being_coached: true, access_ends_at: null },
        { client_id: 'c', has_access: true, source: 'membership', being_coached: true, access_ends_at: null },
      ],
      false,
    );
    assert.equal(map.size, 2);
    assert.deepEqual(map.get('b'), { enforced: false, hasAccess: true, source: null, beingCoached: true, endsAt: null });
    assert.equal(map.get('c')?.source, 'membership');
  });

  it('puts the switch it was given on every row, and keeps the end of access', () => {
    const map = parseClientAccess(
      [{ client_id: 'a', has_access: true, source: 'subscription', being_coached: true, access_ends_at: '2026-12-12T15:00:00+00:00' }],
      true,
    );
    assert.equal(map.get('a')?.enforced, true);
    assert.equal(map.get('a')?.endsAt, '2026-12-12T15:00:00+00:00');
  });

  it('skips a row with no client id or with flags that are not booleans', () => {
    const map = parseClientAccess(
      [
        { has_access: true, source: null, being_coached: true },
        { client_id: 'x', has_access: 'yes', being_coached: true },
        { client_id: 'y', has_access: true, being_coached: 1 },
        null,
        'row',
        { client_id: 'ok', has_access: false, source: null, being_coached: false },
      ],
      true,
    );
    assert.deepEqual([...map.keys()], ['ok']);
  });

  it('turns a source it does not know into null, and an end that is not text into null', () => {
    const map = parseClientAccess(
      [{ client_id: 'a', has_access: true, source: 'stripe', being_coached: true, access_ends_at: 5 }],
      true,
    );
    assert.equal(map.get('a')?.source, null);
    assert.equal(map.get('a')?.endsAt, null);
  });

  it('answers an empty map for anything that is not a list', () => {
    for (const rows of [null, undefined, {}, 'rows', 7]) {
      assert.equal(parseClientAccess(rows, true).size, 0);
    }
  });
});

describe('parseEnforced', () => {
  it('is true only for an answer that says enforced: true', () => {
    assert.equal(parseEnforced({ enforced: true }), true);
    for (const answer of [{ enforced: false }, null, undefined, {}, 'true', { enforced: 'true' }, { enforced: 1 }]) {
      assert.equal(parseEnforced(answer), false);
    }
  });
});

describe('isLocked', () => {
  it('is locked only when the switch is on and the client has no access', () => {
    for (const enforced of [true, false]) {
      for (const hasAccess of [true, false]) {
        assert.equal(isLocked(access({ enforced, hasAccess })), enforced && !hasAccess, `enforced ${enforced}, access ${hasAccess}`);
      }
    }
  });

  it('is never locked without an answer', () => {
    assert.equal(isLocked(null), false);
    assert.equal(isLocked(undefined), false);
  });

  it('a client with no source while the switch is off is not locked (the live shape of two of the three clients)', () => {
    assert.equal(isLocked(access({ enforced: false, hasAccess: true, source: null, beingCoached: true })), false);
    assert.equal(isLocked(access({ enforced: false, hasAccess: false })), false);
  });
});

describe('isCoached', () => {
  it('without an access answer it is the rule the panel always had', () => {
    assert.deepEqual(
      STATUSES.map((s) => isCoached(membership(s), null)),
      [true, true, false, false, false],
    );
    for (const s of STATUSES) {
      assert.equal(isCoached(membership(s), null), oldCoached(s), `membership ${s}`);
      assert.equal(isCoached(membership(s), undefined), oldCoached(s), `membership ${s}`);
    }
  });

  it('with the answer from a switch that is off it is the same rule (the server sends the old one)', () => {
    for (const s of STATUSES) {
      assert.equal(isCoached(membership(s), access({ beingCoached: oldCoached(s) })), oldCoached(s), `membership ${s}`);
    }
  });

  it('with an answer it follows being_coached, in both directions', () => {
    assert.equal(isCoached(null, access({ beingCoached: false })), false);
    assert.equal(isCoached(membership('paused'), access({ beingCoached: true })), true);
  });

  it('an active membership past its date is not being coached once the switch is on', () => {
    assert.equal(isCoached(membership('active'), access({ enforced: true, hasAccess: false, beingCoached: false })), false);
  });
});

describe('isActiveClient', () => {
  const live = [
    { membership: null, access: access() },
    { membership: null, access: access() },
    { membership: membership('active'), access: access({ source: 'membership' }) },
  ];

  it('while the switch is off it counts the active memberships: the live roster is 1, not 3', () => {
    assert.equal(live.filter(isActiveClient).length, 1);
  });

  it('while the switch is off a paused membership is not counted', () => {
    assert.equal(isActiveClient({ membership: membership('paused'), access: access({ beingCoached: false }) }), false);
  });

  it('once the switch is on it follows access: a subscription counts, a lapsed membership does not', () => {
    const on = (over: Partial<ClientAccess>) => access({ enforced: true, ...over });
    assert.equal(isActiveClient({ membership: null, access: on({ hasAccess: true, source: 'subscription' }) }), true);
    assert.equal(isActiveClient({ membership: membership('active'), access: on({ hasAccess: false, beingCoached: false }) }), false);
    assert.equal(isActiveClient({ membership: membership('paused'), access: on({ hasAccess: true, source: 'subscription' }) }), true);
  });

  it('without an access answer it is the membership rule', () => {
    assert.equal(isActiveClient({ membership: membership('active') }), true);
    assert.equal(isActiveClient({ membership: membership('active'), access: null }), true);
    assert.equal(isActiveClient({ membership: null, access: null }), false);
  });
});

describe('accessSummary', () => {
  it('says nothing while the switch is off or the answer is missing', () => {
    assert.equal(accessSummary(null), null);
    assert.equal(accessSummary(undefined), null);
    assert.equal(accessSummary(access({ source: 'membership' })), null);
    assert.equal(accessSummary(access({ hasAccess: false })), null);
  });

  it('says where the access comes from and when it ends, once the switch is on', () => {
    assert.deepEqual(accessSummary(access({ enforced: true, source: 'subscription', endsAt: '2026-12-12T15:00:00+00:00' })), {
      kind: 'granted',
      source: 'subscription',
      endsAt: '2026-12-12T15:00:00+00:00',
    });
    assert.deepEqual(accessSummary(access({ enforced: true, source: 'membership' })), {
      kind: 'granted',
      source: 'membership',
      endsAt: null,
    });
  });

  it('says locked for a client without access once the switch is on', () => {
    assert.deepEqual(accessSummary(access({ enforced: true, hasAccess: false, beingCoached: false })), { kind: 'locked' });
  });

  it('has nothing to say about the coach role', () => {
    assert.equal(accessSummary(access({ enforced: true, source: 'coach' })), null);
  });
});

describe('describeAccess', () => {
  const NOW = new Date('2026-11-24T16:00:00Z');

  it('a locked client: says why (the header already says what they miss), and that history is still there', () => {
    assert.deepEqual(describeAccess({ kind: 'locked' }, NOW), {
      title: 'Sin acceso',
      detail: 'Sin membresía vigente ni suscripción activa. Su historial sigue ahí.',
      tone: 'locked',
    });
  });

  it('access from a subscription says until when', () => {
    assert.deepEqual(describeAccess({ kind: 'granted', source: 'subscription', endsAt: '2026-12-12T12:00:00+00:00' }, NOW), {
      title: 'Con acceso',
      detail: 'Por su suscripción · hasta el 12 dic 2026',
      tone: 'ok',
    });
  });

  it('a subscription whose renewal is late: access, and no «hasta el» with a date that has passed', () => {
    const now = new Date('2026-12-12T15:00:00Z');
    const late = { kind: 'granted', source: 'subscription', endsAt: '2026-12-12T12:00:00+00:00' } as const;
    assert.deepEqual(describeAccess(late, now), {
      title: 'Con acceso',
      detail: 'Por su suscripción · la tienda aún no confirma la renovación',
      tone: 'ok',
    });
    assert.equal(describeAccess(late, new Date('2026-12-12T11:59:59Z')).detail, 'Por su suscripción · hasta el 12 dic 2026');
  });

  it('access from a membership with no end date says so', () => {
    assert.deepEqual(describeAccess({ kind: 'granted', source: 'membership', endsAt: null }, NOW), {
      title: 'Con acceso',
      detail: 'Por su membresía · sin fecha de fin',
      tone: 'ok',
    });
  });

  it("a membership's end is the start of the next day (the server's coach_day_end), so the line names the day before", () => {
    // A membership expiring on 10 Dec ends at 00:00 on 11 Dec in the coach's
    // calendar (Santo Domingo, which is the coach's browser): the membership
    // card says 10 dic, so this line must too.
    const endsAt = new Date(2026, 11, 11, 0, 0, 0).toISOString();
    assert.equal(describeAccess({ kind: 'granted', source: 'membership', endsAt }, NOW).detail, 'Por su membresía · hasta el 10 dic 2026');
  });

  it('an end it cannot read is left out, never printed as NaN', () => {
    const d = describeAccess({ kind: 'granted', source: 'subscription', endsAt: 'soon' }, NOW);
    assert.equal(d.detail, 'Por su suscripción · sin fecha de fin');
  });
});
