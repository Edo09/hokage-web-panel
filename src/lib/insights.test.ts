import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ClientAccess, ClientSummary, ContentRequest, Membership, MembershipStatus } from '@/types';
import { buildAttention, buildPulse, type AttentionItem, type ClientPulse } from '@/lib/insights';
import { keyDaysAgo, type RosterActivity } from '@/services/insights';

const membership = (clientId: string, status: MembershipStatus, expires_at: string | null = null): Membership => ({
  id: `m-${clientId}`,
  client_id: clientId,
  coach_id: null,
  plan_name: 'Mensual',
  status,
  price: 0,
  currency: null,
  started_at: '2026-10-01',
  expires_at,
  notes: null,
  created_at: '2026-10-01T00:00:00Z',
  updated_at: '2026-10-01T00:00:00Z',
});

function client(id: string, over: Partial<ClientSummary> = {}): ClientSummary {
  return {
    id,
    email: `${id}@example.com`,
    display_name: id,
    avatar_url: null,
    age: null,
    sex: null,
    height_cm: null,
    weight_kg: null,
    activity_level: null,
    profession_type: null,
    days_per_week: null,
    session_duration: null,
    available_days: null,
    calorie_goal: null,
    goal: null,
    account_type: 'coached',
    role: 'user',
    whatsapp: null,
    onboarding_completed: true,
    created_at: '2026-10-01T00:00:00Z',
    updated_at: '2026-10-01T00:00:00Z',
    membership: null,
    activePlans: { program: false, nutrition: false, supplements: false },
    coachRoutineCount: 0,
    selfRoutineCount: 0,
    lastActivity: null,
    logs: [],
    subscription: null,
    pendingRequests: [],
    access: null,
    ...over,
  };
}

const access = (over: Partial<ClientAccess> = {}): ClientAccess => ({
  enforced: false,
  hasAccess: true,
  source: null,
  beingCoached: true,
  endsAt: null,
  ...over,
});

const req = (over: Partial<ContentRequest> = {}): ContentRequest => ({
  id: 'r1',
  user_id: 'a',
  kind: 'program',
  status: 'pending',
  note: null,
  created_at: '2026-11-20T10:00:00Z',
  resolved_at: null,
  ...over,
});

/** A block that started 20 days ago, last trained 10 days ago. */
const idleBlock = (idleDays = 10): ClientPulse => ({
  activeDays: new Set(),
  lastActive: keyDaysAgo(idleDays),
  program: { id: 'p1', name: 'Fuerza', startDate: keyDaysAgo(20), durationWeeks: 8, daysPerWeek: 3, week: 3, daysToEnd: 36 },
  hasNutritionPlan: false,
  lastMeal: null,
  record: null,
});
const pulseFor = (...ids: string[]) => new Map(ids.map((id) => [id, idleBlock()]));

/** The items without the client object, which carries the access under test. */
const view = (items: AttentionItem[]) => items.map(({ client: c, ...rest }) => ({ client: c.id, ...rest }));
const titles = (items: AttentionItem[]) => items.map((i) => i.title);

const CHASE = '10 días sin entrenar';

describe('buildPulse: the roster goes further back (for the twelve-week line) than the pulse looks', () => {
  const pulse = (over: Partial<RosterActivity>) =>
    buildPulse({
      programs: [],
      setLogs: [],
      completions: [],
      workoutLogs: [],
      meals: [],
      supplementIntakes: [],
      nutritionPlanUsers: ['a'],
      ...over,
    }).get('a')!;
  const daysAgoAt = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

  it('training counts for 56 days, a check-off and an old workout alike', () => {
    for (const [days, last] of [[50, keyDaysAgo(50)], [60, null]] as const) {
      assert.equal(pulse({ completions: [{ user_id: 'a', completed_at: daysAgoAt(days) }] }).lastActive, last, `check-off, ${days} days`);
      assert.equal(pulse({ workoutLogs: [{ user_id: 'a', date: keyDaysAgo(days) }] }).lastActive, last, `old workout, ${days} days`);
    }
  });

  it('a meal counts for 14 days', () => {
    assert.equal(pulse({ meals: [{ user_id: 'a', date: keyDaysAgo(10) }] }).lastMeal, keyDaysAgo(10));
    assert.equal(pulse({ meals: [{ user_id: 'a', date: keyDaysAgo(20) }] }).lastMeal, null);
  });
});

describe('buildAttention: nothing changes while the switch is off', () => {
  const states = [null, 'active', 'paused', 'expired', 'cancelled'] as const;

  for (const status of states) {
    it(`${status ?? 'no membership'}: an idle block is chased exactly when the old rule says coached, with no answer and with the legacy one`, () => {
      const coached = status === 'active' || status == null; // the expression the panel always had
      const m = status ? membership('a', status) : null;
      const without = buildAttention([client('a', { membership: m, access: null })], pulseFor('a'));
      const legacy = buildAttention([client('a', { membership: m, access: access({ beingCoached: coached }) })], pulseFor('a'));
      assert.deepEqual(titles(without), coached ? [CHASE] : []);
      assert.deepEqual(view(legacy), view(without));
    });
  }

  it('the chase item itself is unchanged: tone, rank, detail and the action', () => {
    const [item] = buildAttention([client('a')], pulseFor('a'));
    assert.deepEqual(view([item]), [
      {
        client: 'a',
        tone: 'danger',
        rank: 1,
        title: CHASE,
        detail: 'Fuerza · semana 3 de 8',
        action: { label: 'Ver ficha', href: '/clients/a' },
      },
    ]);
  });

  it('an expired membership is flagged whatever the access answer says', () => {
    const m = membership('a', 'expired', keyDaysAgo(3));
    for (const a of [null, access({ beingCoached: false }), access({ enforced: true, hasAccess: false, beingCoached: false })]) {
      const items = buildAttention([client('a', { membership: m, access: a })], pulseFor('a'));
      assert.deepEqual(titles(items), ['Membresía vencida']);
      assert.equal(items[0].rank, 0);
      assert.equal(items[0].detail, 'Mensual · venció hace 3 d');
    }
  });

  it('an active membership with no block still asks for one, as before', () => {
    const items = buildAttention([client('a', { membership: membership('a', 'active') })], new Map());
    assert.deepEqual(titles(items), ['Sin programa asignado']);
  });
});

describe('buildAttention: requests', () => {
  it('a program request is an item with the note and the action that answers it', () => {
    const c = client('a', { pendingRequests: [req({ note: 'Quiero ganar masa' })] });
    assert.deepEqual(view(buildAttention([c], new Map())), [
      {
        client: 'a',
        tone: 'info',
        rank: -1,
        title: 'Solicitó un programa',
        detail: 'Quiero ganar masa',
        action: { label: 'Crear programa', href: '/clients/a?tab=programs' },
      },
    ]);
  });

  it('a nutrition plan request goes to the nutrition tab, and a request with no note says so', () => {
    const c = client('a', { pendingRequests: [req({ kind: 'nutrition_plan' })] });
    assert.deepEqual(view(buildAttention([c], new Map())), [
      {
        client: 'a',
        tone: 'info',
        rank: -1,
        title: 'Solicitó un plan de nutrición',
        detail: 'Sin nota',
        action: { label: 'Crear plan', href: '/clients/a?tab=nutrition' },
      },
    ]);
  });

  it('comes before everything else, a danger item included', () => {
    const lapsed = client('b', { membership: membership('b', 'expired', keyDaysAgo(3)) });
    const asked = client('c', { pendingRequests: [req({ user_id: 'c' })] });
    const items = buildAttention([lapsed, asked], pulseFor('b'));
    assert.deepEqual(titles(items), ['Solicitó un programa', 'Membresía vencida']);
  });

  it('two clients are listed oldest request first, whatever the order of the roster', () => {
    const x = client('x', { pendingRequests: [req({ id: 'rx', user_id: 'x', created_at: '2026-11-22T10:00:00Z' })] });
    const y = client('y', { pendingRequests: [req({ id: 'ry', user_id: 'y', created_at: '2026-11-20T10:00:00Z' })] });
    assert.deepEqual(buildAttention([x, y], new Map()).map((i) => i.client.id), ['y', 'x']);
  });

  it('one client with both kinds gives two rows, oldest first', () => {
    const c = client('a', {
      pendingRequests: [
        req({ id: 'n', kind: 'nutrition_plan', created_at: '2026-11-21T10:00:00Z' }),
        req({ id: 'p', kind: 'program', created_at: '2026-11-20T10:00:00Z' }),
      ],
    });
    assert.deepEqual(titles(buildAttention([c], new Map())), ['Solicitó un programa', 'Solicitó un plan de nutrición']);
  });

  it('is listed for a paused client and for one the coach is not chasing', () => {
    const paused = client('a', { membership: membership('a', 'paused'), pendingRequests: [req()] });
    const locked = client('b', {
      pendingRequests: [req({ user_id: 'b' })],
      access: access({ enforced: true, hasAccess: false, beingCoached: false }),
    });
    assert.deepEqual(titles(buildAttention([paused, locked], new Map())), ['Solicitó un programa', 'Solicitó un programa']);
  });

  it('only a pending request is an item, and a kind it cannot word is skipped', () => {
    const c = client('a', {
      pendingRequests: [req({ status: 'fulfilled' }), req({ id: 'odd', kind: 'supplement_plan' as ContentRequest['kind'] })],
    });
    assert.deepEqual(buildAttention([c], new Map()), []);
  });
});

describe('buildAttention: once the switch is on', () => {
  it('a client who is not being coached is not chased, but their lapsed membership still is flagged', () => {
    const lapsed = client('a', {
      membership: membership('a', 'active', keyDaysAgo(2)),
      access: access({ enforced: true, hasAccess: false, beingCoached: false }),
    });
    assert.deepEqual(titles(buildAttention([lapsed], pulseFor('a'))), ['Membresía vencida']);
  });

  it('a subscriber with no membership is chased when their block sits idle', () => {
    const subscriber = client('s', { access: access({ enforced: true, hasAccess: true, source: 'subscription', beingCoached: true }) });
    assert.deepEqual(titles(buildAttention([subscriber], pulseFor('s'))), [CHASE]);
  });
});
