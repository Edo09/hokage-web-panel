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

const roster = (over: Partial<RosterActivity>): RosterActivity => ({
  programs: [],
  setLogs: [],
  completions: [],
  workoutLogs: [],
  meals: [],
  supplementIntakes: [],
  nutritionPlanUsers: [],
  newestTraining: [],
  ...over,
});
const daysAgoAt = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const checkOff = (days: number) => ({ user_id: 'a', completed_at: daysAgoAt(days) });
const oldWorkout = (days: number) => ({ user_id: 'a', date: keyDaysAgo(days) });
const aSet = (days: number) => ({
  user_id: 'a',
  date: keyDaysAgo(days),
  weight_kg: 40,
  reps: 10,
  exercise_name: 'Remo',
  program_exercise: null,
});

describe('buildPulse: the roster goes further back (for the twelve-week line) than the pulse looks', () => {
  const pulse = (over: Partial<RosterActivity>) => buildPulse(roster({ nutritionPlanUsers: ['a'], ...over })).get('a')!;

  it('the days trained go back 56 days: a check-off, a set and an old workout alike', () => {
    for (const [days, seen] of [[50, true], [60, false]] as const) {
      const day = keyDaysAgo(days);
      assert.equal(pulse({ completions: [checkOff(days)] }).activeDays.has(day), seen, `check-off, ${days} days`);
      assert.equal(pulse({ setLogs: [aSet(days)] }).activeDays.has(day), seen, `set, ${days} days`);
      assert.equal(pulse({ workoutLogs: [oldWorkout(days)] }).activeDays.has(day), seen, `old workout, ${days} days`);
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

describe('buildAttention: «N días sin entrenar» counts from the last training, however long ago', () => {
  /** What the home page says of a client whose block began so many days ago. */
  const chased = (began: number, activity: Partial<RosterActivity>, over: Partial<ClientSummary> = {}) => {
    const block = { id: 'p1', user_id: 'a', name: 'Fuerza', start_date: keyDaysAgo(began), duration_weeks: 52, program_days: [{ id: 'd1' }] };
    return buildAttention([client('a', over)], buildPulse(roster({ programs: [block], ...activity })));
  };
  const logs = (...days: number[]) => days.map((d) => ({ date: keyDaysAgo(d), routine_name: 'Torso' }));
  const ever = (checks: number[], sets: number[]) => ({
    newestTraining: [
      { user_id: 'a', checks: checks.map((d) => ({ completed_at: daysAgoAt(d) })), sets: sets.map((d) => ({ date: keyDaysAgo(d) })) },
    ],
  });

  const cases: [string, number, Partial<RosterActivity>, Partial<ClientSummary>, string[]][] = [
    ['trained ten days ago', 155, { completions: [checkOff(10)], ...ever([10], []) }, {}, ['10 días sin entrenar']],
    ['trained more than eight weeks ago', 155, { completions: [checkOff(60)], ...ever([60], []) }, {}, ['60 días sin entrenar']],
    ['trained before the weeks that the page reads', 155, ever([91], []), {}, ['91 días sin entrenar']],
    ['logged sets and never checked the exercise off', 155, ever([], [100]), {}, ['100 días sin entrenar']],
    ['did an old workout', 155, {}, { logs: logs(120, 140) }, ['120 días sin entrenar']],
    ['did the three: the check-off is the newest', 155, ever([91], [100]), { logs: logs(120) }, ['91 días sin entrenar']],
    ['did the three: the set is the newest', 155, ever([100], [95]), { logs: logs(120) }, ['95 días sin entrenar']],
    ['did the three: the old workout is the newest', 155, ever([100], [120]), { logs: logs(93) }, ['93 días sin entrenar']],
    ['trained before this block began', 20, ever([95], []), {}, ['95 días sin entrenar']],
    ['never trained: from the start of the block', 20, {}, {}, ['20 días sin entrenar']],
    ['trained yesterday, and long before', 155, { completions: [checkOff(1)], ...ever([1], [100]) }, { logs: logs(120) }, []],
  ];
  for (const [who, began, activity, over, expected] of cases) {
    it(`who ${who}`, () => assert.deepEqual(titles(chased(began, activity, over)), expected));
  }

  it('the message to send says the same number', () => {
    const [item] = chased(155, ever([91], []), { whatsapp: '18095551234' });
    assert.match(decodeURIComponent(item.action.href), /Hace 91 días que no registras entreno/);
  });

  it('who is back after more than eight weeks is not chased in the first days of the block, as before', () => {
    assert.deepEqual(titles(chased(3, ever([95], []))), []);
    assert.deepEqual(titles(chased(4, ever([95], []))), ['95 días sin entrenar']);
    assert.deepEqual(titles(chased(3, { completions: [checkOff(30)], ...ever([30], []) })), ['30 días sin entrenar']);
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
