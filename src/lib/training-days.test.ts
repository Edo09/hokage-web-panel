import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ExerciseCompletionWithContext, ProgramExerciseContext, SetLogWithContext, WorkoutLog } from '@/types';
import { averageMinutes, trainingDays, trainingDaysPerWeek, type TrainingRecords } from '@/lib/training-days';

/* Rows as the client page's three reads bring them. */

type ProgramDay = Omit<NonNullable<ProgramExerciseContext['program_day']>, 'program'>;
const PUSH: ProgramDay = { label: 'Empuje', weekday: 'monday', day_index: 1 };
const PULL: ProgramDay = { label: 'Espalda', weekday: 'tuesday', day_index: 2 };
/** The coach took the exercise out of the program: its records stay, with its name only. */
const REMOVED = null;

const prescription = (exercise: string, day: ProgramDay): ProgramExerciseContext => ({
  id: `id-${exercise}`,
  sets: 3,
  rep_min: 8,
  rep_max: 10,
  is_unilateral: false,
  rir_min: null,
  rir_max: null,
  load_pct_1rm: null,
  custom_name: null,
  exercise: { name: exercise, body_part: { name: 'Pecho' } },
  program_day: { ...day, program: { id: 'program', name: 'Fuerza' } },
});
const recordOf = (exercise: string, day: ProgramDay | null) => ({
  user_id: 'client',
  program_exercise_id: day && `id-${exercise}`,
  exercise_name: exercise,
  week_number: 1,
  program_exercise: day && prescription(exercise, day),
});
const checkOff = (exercise: string, day: ProgramDay | null, completed_at: string): ExerciseCompletionWithContext => ({
  ...recordOf(exercise, day),
  id: `check-${exercise}-${completed_at}`,
  completed_at,
  created_at: completed_at,
});
const setLog = (exercise: string, day: ProgramDay | null, date: string, set_index = 1): SetLogWithContext => ({
  ...recordOf(exercise, day),
  id: `set-${exercise}-${date}-${set_index}`,
  is_unilateral: false,
  date,
  set_index,
  weight_kg: 40,
  reps: 10,
  rir: null,
  created_at: `${date}T22:00:00+00:00`,
});
const oldRoutine = (routine_name: string, date: string, over: Partial<WorkoutLog> = {}): WorkoutLog => ({
  id: `log-${routine_name}-${date}`,
  user_id: 'client',
  routine_id: null,
  routine_name,
  date,
  duration_minutes: null,
  notes: null,
  completed_exercises: null,
  created_at: `${date}T22:00:00+00:00`,
  ...over,
});

const days = (records: Partial<TrainingRecords>) =>
  trainingDays({ completions: [], setLogs: [], workoutLogs: [], ...records });
/** The one day that these records make. */
const day = (records: Partial<TrainingRecords>) => {
  const all = days(records);
  assert.equal(all.length, 1);
  return all[0];
};

const NOON = '2026-12-23T16:00:00+00:00';

describe('trainingDays: the days a client trained', () => {
  it('has none for a client who recorded nothing', () => {
    assert.deepEqual(days({}), []);
  });

  for (const [what, records] of [
    ['an exercise checked off', { completions: [checkOff('Remo', PULL, NOON)] }],
    ['a set', { setLogs: [setLog('Remo', PULL, '2026-12-23')] }],
    ['an old routine', { workoutLogs: [oldRoutine('Torso', '2026-12-23')] }],
  ] as [string, Partial<TrainingRecords>][]) {
    it(`${what} makes one`, () => {
      assert.deepEqual(days(records).map((d) => d.day), ['2026-12-23']);
    });
  }

  it('whatever was recorded on it, a day is one', () => {
    const records = {
      completions: [checkOff('Remo', PULL, NOON), checkOff('Press', PUSH, NOON)],
      setLogs: [setLog('Remo', PULL, '2026-12-23', 1), setLog('Remo', PULL, '2026-12-23', 2)],
      workoutLogs: [oldRoutine('Torso', '2026-12-23')],
    };
    assert.deepEqual(days(records).map((d) => d.day), ['2026-12-23']);
  });

  it('a check-off late in the evening is of that day, though it is already tomorrow in UTC', () => {
    const records = {
      completions: [checkOff('Remo', PULL, '2026-12-24T03:30:00+00:00')],
      setLogs: [setLog('Remo', PULL, '2026-12-23')],
    };
    assert.deepEqual(days(records).map((d) => d.day), ['2026-12-23']);
  });

  it('come newest first, whichever read brought them', () => {
    const records = {
      completions: [checkOff('Remo', PULL, NOON)],
      setLogs: [setLog('Remo', PULL, '2026-12-20')],
      workoutLogs: [oldRoutine('Torso', '2026-12-26'), oldRoutine('Torso', '2026-08-30')],
    };
    assert.deepEqual(days(records).map((d) => d.day), ['2026-12-26', '2026-12-23', '2026-12-20', '2026-08-30']);
  });
});

describe('the name of a day in the history', () => {
  for (const [what, programDay, title] of [
    ['the label the coach gave it', PUSH, 'Empuje'],
    ['its weekday, without a label', { label: null, weekday: 'wednesday', day_index: 3 }, 'Miércoles'],
    ['its number, with neither', { label: null, weekday: null, day_index: 3 }, 'Día 3'],
    ['its number too, when the label is only spaces', { label: '  ', weekday: null, day_index: 2 }, 'Día 2'],
  ] as [string, ProgramDay, string][]) {
    it(`a program day goes by ${what}`, () => {
      assert.equal(day({ completions: [checkOff('Remo', programDay, NOON)] }).title, title);
      assert.equal(day({ setLogs: [setLog('Remo', programDay, '2026-12-23')] }).title, title);
    });
  }

  it('an old routine goes by its own', () => {
    assert.equal(day({ workoutLogs: [oldRoutine('Torso', '2026-12-23')] }).title, 'Torso');
  });

  it('says each name once', () => {
    const records = {
      completions: [checkOff('Remo', PULL, NOON), checkOff('Jalón', PULL, NOON)],
      setLogs: [setLog('Remo', PULL, '2026-12-23')],
    };
    assert.equal(day(records).title, 'Espalda');
  });

  it('several program days done together go in the order of the program, and an old routine after them', () => {
    const records = {
      completions: [
        checkOff('Remo', PULL, '2026-12-23T22:30:00+00:00'),
        checkOff('Press', PUSH, '2026-12-23T22:00:00+00:00'),
      ],
      workoutLogs: [oldRoutine('Core', '2026-12-23')],
    };
    assert.equal(day(records).title, 'Empuje · Espalda · Core');
  });

  it('is «Entreno» when the coach removed all of it from the program', () => {
    assert.equal(day({ completions: [checkOff('Remo', REMOVED, NOON)] }).title, 'Entreno');
    assert.equal(day({ setLogs: [setLog('Remo', REMOVED, '2026-12-23')] }).title, 'Entreno');
  });

  it('is what is left of it when the coach removed a part', () => {
    const records = { completions: [checkOff('Remo', REMOVED, NOON), checkOff('Press', PUSH, NOON)] };
    assert.equal(day(records).title, 'Empuje');
  });
});

describe('what was done on a day', () => {
  it('an exercise checked off and with its sets is one exercise', () => {
    const { exercises, sets } = day({
      completions: [checkOff('Press', PUSH, NOON), checkOff('Fondos', PUSH, NOON)],
      setLogs: [1, 2, 3].map((n) => setLog('Press', PUSH, '2026-12-23', n)),
    });
    assert.deepEqual({ exercises, sets }, { exercises: 2, sets: 3 });
  });

  it('the exercises the coach removed from the program still count, by their name', () => {
    const { exercises, sets } = day({
      completions: [checkOff('Press', REMOVED, NOON), checkOff('Fondos', REMOVED, NOON)],
      setLogs: [setLog('Press', REMOVED, '2026-12-23', 1), setLog('Press', REMOVED, '2026-12-23', 2)],
    });
    assert.deepEqual({ exercises, sets }, { exercises: 2, sets: 2 });
  });

  it('an old routine counts the exercises done, and has no sets', () => {
    const { exercises, sets } = day({
      workoutLogs: [oldRoutine('Torso', '2026-12-23', { completed_exercises: ['Press de banca', 'Remo con barra'] })],
    });
    assert.deepEqual({ exercises, sets }, { exercises: 2, sets: 0 });
  });

  it('counts only what is of that day', () => {
    const records = {
      completions: [checkOff('Press', PUSH, NOON), checkOff('Remo', PULL, '2026-12-26T16:00:00+00:00')],
      setLogs: [setLog('Remo', PULL, '2026-12-26', 1), setLog('Remo', PULL, '2026-12-26', 2)],
    };
    assert.deepEqual(
      days(records).map(({ day, title, exercises, sets }) => ({ day, title, exercises, sets })),
      [
        { day: '2026-12-26', title: 'Espalda', exercises: 1, sets: 2 },
        { day: '2026-12-23', title: 'Empuje', exercises: 1, sets: 0 },
      ],
    );
  });

  it('the minutes are those of the old routines: a program records none', () => {
    assert.equal(day({ workoutLogs: [oldRoutine('Torso', '2026-12-23', { duration_minutes: 45 })] }).minutes, 45);
    assert.equal(day({ completions: [checkOff('Remo', PULL, NOON)] }).minutes, null);
  });

  it('the minutes of two routines add up', () => {
    const workoutLogs = [
      oldRoutine('Torso', '2026-12-23', { duration_minutes: 45 }),
      oldRoutine('Core', '2026-12-23', { duration_minutes: 15 }),
    ];
    assert.equal(day({ workoutLogs }).minutes, 60);
  });

  it('a routine that recorded none, or zero, has unknown minutes', () => {
    assert.equal(day({ workoutLogs: [oldRoutine('Torso', '2026-12-23', { duration_minutes: null })] }).minutes, null);
    assert.equal(day({ workoutLogs: [oldRoutine('Torso', '2026-12-23', { duration_minutes: 0 })] }).minutes, null);
  });

  it('brings the notes that the client wrote', () => {
    const workoutLogs = [
      oldRoutine('Torso', '2026-12-23', { notes: 'Subí el peso en el press' }),
      oldRoutine('Core', '2026-12-23', { notes: '' }),
      oldRoutine('Pierna', '2026-12-23', { notes: 'Me molestó la rodilla' }),
    ];
    assert.deepEqual(day({ workoutLogs }).notes, ['Subí el peso en el press', 'Me molestó la rodilla']);
  });
});

describe('trainingDaysPerWeek: weeks of seven days, the last one ending today', () => {
  const TODAY = '2026-12-28';

  for (const [what, date, bars] of [
    ['today is of the last week', '2026-12-28', [0, 0, 0, 0, 0, 1]],
    ['six days ago still is', '2026-12-22', [0, 0, 0, 0, 0, 1]],
    ['seven days ago is of the week before', '2026-12-21', [0, 0, 0, 0, 1, 0]],
    ['so is thirteen days ago', '2026-12-15', [0, 0, 0, 0, 1, 0]],
    ['the first week begins 41 days ago', '2026-11-17', [1, 0, 0, 0, 0, 0]],
    ['the day before it is of none', '2026-11-16', [0, 0, 0, 0, 0, 0]],
    ['tomorrow, on a phone that is already there, is of the last week', '2026-12-29', [0, 0, 0, 0, 0, 1]],
  ] as [string, string, number[]][]) {
    it(what, () => {
      assert.deepEqual(trainingDaysPerWeek([{ day: date }], TODAY, 6), bars);
    });
  }

  it('counts every day of each week', () => {
    const trained = ['2026-12-28', '2026-12-26', '2026-12-23', '2026-12-18', '2026-12-03'].map((day) => ({ day }));
    assert.deepEqual(trainingDaysPerWeek(trained, TODAY, 6), [0, 0, 1, 0, 1, 3]);
  });
});

describe('averageMinutes: how long the workouts take', () => {
  it('is the mean of those with a known duration: the others do not pull it down', () => {
    assert.equal(averageMinutes([{ minutes: 60 }, { minutes: null }, { minutes: 30 }, { minutes: null }]), 45);
  });

  it('is a whole number of minutes', () => {
    assert.equal(averageMinutes([{ minutes: 45 }, { minutes: 50 }]), 48);
  });

  it('is unknown, not zero, when none has one', () => {
    assert.equal(averageMinutes([{ minutes: null }]), null);
    assert.equal(averageMinutes([]), null);
  });
});
