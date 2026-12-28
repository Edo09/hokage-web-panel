import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { RosterActivity } from '@/services/insights';
import {
  coachDay,
  countPerWeek,
  lastActivity,
  lastActivityLabel,
  lastWeeks,
  planOf,
  type NewestRecords,
} from '@/lib/client-activity';

const roster = (over: Partial<RosterActivity> = {}): RosterActivity => ({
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
const setLog = (user_id: string, date: string) => ({
  user_id,
  date,
  weight_kg: 40,
  reps: 10,
  exercise_name: 'Remo',
  program_exercise: null,
});

/** Everything that counts, on Wednesday 2026-12-23, as each read brings it:
 *  the list its newest row, the home page all of them. */
const RECORDS: { what: string; newest: NewestRecords; rows: Partial<RosterActivity> }[] = [
  {
    what: 'an exercise checked off',
    newest: { checkedOffAt: '2026-12-23T15:00:00+00:00' },
    rows: { completions: [{ user_id: 'a', completed_at: '2026-12-23T15:00:00+00:00' }] },
  },
  { what: 'a set', newest: { setOn: '2026-12-23' }, rows: { setLogs: [setLog('a', '2026-12-23')] } },
  {
    what: 'an old workout log',
    newest: { workoutOn: '2026-12-23' },
    rows: { workoutLogs: [{ user_id: 'a', date: '2026-12-23' }] },
  },
  { what: 'a meal', newest: { mealOn: '2026-12-23' }, rows: { meals: [{ user_id: 'a', date: '2026-12-23' }] } },
  {
    what: 'a supplement taken',
    newest: { supplementOn: '2026-12-23' },
    rows: { supplementIntakes: [{ user_id: 'a', taken_on: '2026-12-23' }] },
  },
];

describe('coachDay: the calendar day in Santo Domingo', () => {
  it('an evening there is still that day, though it is already tomorrow in UTC', () => {
    assert.equal(coachDay('2026-12-28T03:30:00+00:00'), '2026-12-27');
  });

  it('the day changes at midnight there', () => {
    assert.equal(coachDay('2026-12-28T03:59:59+00:00'), '2026-12-27');
    assert.equal(coachDay('2026-12-28T04:00:00+00:00'), '2026-12-28');
  });

  it('takes a Date too: «now»', () => {
    assert.equal(coachDay(new Date('2027-01-01T02:00:00Z')), '2026-12-31');
  });
});

describe('lastActivity: the newest day a client recorded anything', () => {
  it('is null for someone who never did', () => {
    assert.equal(lastActivity({}), null);
    assert.equal(lastActivity({ checkedOffAt: null, setOn: null, workoutOn: null, mealOn: null, supplementOn: null }), null);
  });

  for (const { what, newest } of RECORDS) {
    it(`${what} is activity`, () => {
      assert.equal(lastActivity(newest), '2026-12-23');
    });

    it(`${what} wins over older records of every other kind`, () => {
      const older: NewestRecords = {
        checkedOffAt: '2026-12-01T15:00:00+00:00',
        setOn: '2026-12-02',
        workoutOn: '2026-08-06',
        mealOn: '2026-12-03',
        supplementOn: '2026-12-04',
      };
      assert.equal(lastActivity({ ...older, ...newest }), '2026-12-23');
    });
  }

  it('a check-off counts for its day in Santo Domingo, so a meal of the UTC day after it is newer', () => {
    const late = '2026-12-28T03:30:00+00:00'; // Sunday 27, 11:30 p.m. there
    assert.equal(lastActivity({ checkedOffAt: late }), '2026-12-27');
    assert.equal(lastActivity({ checkedOffAt: late, mealOn: '2026-12-28' }), '2026-12-28');
  });
});

describe('lastActivityLabel', () => {
  const cases: [string | null, string, string][] = [
    [null, '2026-12-28', 'Sin actividad'],
    ['2026-12-28', '2026-12-28', 'Hoy'],
    ['2026-12-27', '2026-12-28', 'Ayer'],
    ['2026-12-25', '2026-12-28', 'hace 3 d'],
    ['2026-11-30', '2026-12-28', 'hace 28 d'],
    ['2026-12-31', '2027-01-01', 'Ayer'],
  ];
  for (const [day, today, label] of cases) {
    it(`${day ?? 'never'}, read on ${today}: ${label}`, () => {
      assert.equal(lastActivityLabel(day, today), label);
    });
  }

  it('a day ahead (a client whose phone is already in tomorrow) is today', () => {
    assert.equal(lastActivityLabel('2026-12-29', '2026-12-28'), 'Hoy');
  });
});

describe('planOf: what the client has now', () => {
  const none = { program: false, nutrition: false, supplements: false };
  const plan = (active: Partial<typeof none>, coachRoutineCount = 0, selfRoutineCount = 0) =>
    planOf({ activePlans: { ...none, ...active }, coachRoutineCount, selfRoutineCount });

  it('names the active program and nutrition plan', () => {
    assert.deepEqual(plan({ program: true, nutrition: true }), { label: 'Programa y nutrición', byCoach: false });
    assert.deepEqual(plan({ program: true }), { label: 'Programa', byCoach: false });
    assert.deepEqual(plan({ nutrition: true }), { label: 'Nutrición', byCoach: false });
  });

  it('names the supplements only when there is nothing else', () => {
    assert.equal(plan({ supplements: true }).label, 'Suplementos');
    assert.equal(plan({ program: true, supplements: true }).label, 'Programa');
    assert.equal(plan({ nutrition: true, supplements: true }).label, 'Nutrición');
  });

  it('the old routines are for a client with nothing newer: the coach’s first, then their own', () => {
    assert.deepEqual(plan({}, 2, 1), { label: '2 rutinas', byCoach: true });
    assert.deepEqual(plan({}, 1, 0), { label: '1 rutina', byCoach: true });
    assert.deepEqual(plan({}, 0, 8), { label: 'Solo propias', byCoach: false });
  });

  for (const newer of ['program', 'nutrition', 'supplements'] as const) {
    it(`old routines are not named beside an active one: ${newer}`, () => {
      assert.deepEqual(plan({ [newer]: true }, 2, 8), plan({ [newer]: true }));
    });
  }

  it('says so when there is nothing at all', () => {
    assert.deepEqual(plan({}), { label: 'Sin plan', byCoach: false });
  });
});

describe('lastWeeks: seven days each, the last one ending today', () => {
  it('gives the first day of each, oldest first', () => {
    assert.deepEqual(lastWeeks('2026-12-30', 12), [
      '2026-10-08',
      '2026-10-15',
      '2026-10-22',
      '2026-10-29',
      '2026-11-05',
      '2026-11-12',
      '2026-11-19',
      '2026-11-26',
      '2026-12-03',
      '2026-12-10',
      '2026-12-17',
      '2026-12-24',
    ]);
  });

  it('does not start over on Mondays', () => {
    assert.deepEqual(lastWeeks('2026-12-27', 2), ['2026-12-14', '2026-12-21']); // a Sunday
    assert.deepEqual(lastWeeks('2026-12-28', 2), ['2026-12-15', '2026-12-22']); // the Monday after it
  });
});

// For both charts: the last week is 24 to 30 December, the one before it 17 to 23.
const WEEKS = lastWeeks('2026-12-30', 12);
const CLIENTS = ['a', 'b', 'c'];
/** Twelve zeros, but for the weeks given (0 = the last one, 1 = the one before…). */
const only = (weeks: Record<number, number>) => Array.from({ length: 12 }, (_, i) => weeks[11 - i] ?? 0);

describe('countPerWeek: the active clients («Clientes activos»)', () => {
  const count = (rows: Partial<RosterActivity>) => countPerWeek(roster(rows), CLIENTS, WEEKS).active;

  it('is flat when nobody recorded anything', () => {
    assert.deepEqual(count({}), only({}));
  });

  for (const { what, rows } of RECORDS) {
    it(`counts ${what}, like the list`, () => {
      assert.deepEqual(count(rows), only({ 1: 1 }));
    });
  }

  it('counts a client once a week, however much they recorded', () => {
    const rows = {
      completions: [
        { user_id: 'a', completed_at: '2026-12-21T15:00:00+00:00' },
        { user_id: 'a', completed_at: '2026-12-23T15:00:00+00:00' },
      ],
      meals: [
        { user_id: 'a', date: '2026-12-22' },
        { user_id: 'b', date: '2026-12-22' },
      ],
    };
    assert.deepEqual(count(rows), only({ 1: 2 }));
  });

  it('the last week is today and the six days before it', () => {
    const on = (date: string) => count({ workoutLogs: [{ user_id: 'a', date }] });
    assert.deepEqual(on('2026-12-30'), only({ 0: 1 }));
    assert.deepEqual(on('2026-12-24'), only({ 0: 1 }));
    assert.deepEqual(on('2026-12-23'), only({ 1: 1 }));
    assert.deepEqual(on('2026-12-17'), only({ 1: 1 }));
    assert.deepEqual(on('2026-12-16'), only({ 2: 1 }));
  });

  it('a check-off in the evening counts for that day in Santo Domingo, though it is already tomorrow in UTC', () => {
    const late = { user_id: 'a', completed_at: '2026-12-24T03:30:00+00:00' };
    assert.deepEqual(count({ completions: [late] }), only({ 1: 1 }));
  });

  it('a day ahead (a client whose phone is already in tomorrow) is of the last week', () => {
    assert.deepEqual(count({ meals: [{ user_id: 'a', date: '2026-12-31' }] }), only({ 0: 1 }));
  });

  it('leaves out what is before the first week', () => {
    assert.deepEqual(count({ meals: [{ user_id: 'a', date: '2026-10-07' }] }), only({}));
    assert.deepEqual(count({ meals: [{ user_id: 'a', date: '2026-10-08' }] }), only({ 11: 1 }));
  });

  it('counts only the clients of the list: not the coach trying the app', () => {
    const rows = { setLogs: [setLog('coach', '2026-12-23'), setLog('a', '2026-12-23')] };
    assert.deepEqual(count(rows), only({ 1: 1 }));
  });
});

describe('countPerWeek: the workouts («Entrenos por semana»)', () => {
  const count = (rows: Partial<RosterActivity>) => countPerWeek(roster(rows), CLIENTS, WEEKS).workouts;

  for (const { what, rows } of RECORDS) {
    const workout = !/meal|supplement/.test(what);
    it(`${what} is ${workout ? 'a workout' : 'not a workout'}`, () => {
      assert.deepEqual(count(rows), only(workout ? { 1: 1 } : {}));
    });
  }

  it('a day a client trained is one workout, however much they did', () => {
    const rows = {
      completions: [
        { user_id: 'a', completed_at: '2026-12-22T15:00:00+00:00' },
        { user_id: 'a', completed_at: '2026-12-22T15:10:00+00:00' },
        { user_id: 'a', completed_at: '2026-12-23T15:00:00+00:00' },
      ],
      setLogs: [setLog('a', '2026-12-22'), setLog('b', '2026-12-22')],
    };
    assert.deepEqual(count(rows), only({ 1: 3 }));
  });

  it('are of the same weeks and the same clients as the active clients', () => {
    for (let i = 0; i < 90; i++) {
      const date = new Date(Date.UTC(2026, 9, 4 + i)).toISOString().slice(0, 10); // 4 October to 1 January
      const rows = roster({ workoutLogs: [{ user_id: 'a', date }, { user_id: 'coach', date }] });
      const { active, workouts } = countPerWeek(rows, CLIENTS, WEEKS);
      assert.deepEqual(workouts, active, date);
    }
  });
});
