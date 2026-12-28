/**
 * The days a client trained, from everything the app records of it: exercises
 * checked off, sets, and the old routines (`workout_logs`). One place for the
 * client's page, so that Resumen and Progreso count the same days, by the rule
 * that the app, the home page and the coach's notices follow too. Meals and
 * supplements are not training.
 */
import type { ExerciseCompletionWithContext, ProgramExerciseContext, SetLogWithContext, WorkoutLog } from '@/types';
import { weekdayLabel } from '@/components/program/builderModel';
import { coachDay, lastWeeks } from '@/lib/client-activity';

export interface TrainingRecords {
  completions: ExerciseCompletionWithContext[];
  setLogs: SetLogWithContext[];
  workoutLogs: WorkoutLog[];
}

export interface TrainingDay {
  /** YYYY-MM-DD: the coach's for a check-off, the client's own for the rest. */
  day: string;
  /** What was trained: the days of the program, or the old routine. */
  title: string;
  /** How many different ones; 0 = not recorded (an old routine may lack them). */
  exercises: number;
  /** 0 = none recorded: an exercise can be checked off without its sets. */
  sets: number;
  /** null = not recorded: only the old routines have a duration. */
  minutes: number | null;
  notes: string[];
}

/** By the same rule as in the app and in the notice of a day completed. */
const programDayName = (d: NonNullable<ProgramExerciseContext['program_day']>): string =>
  d.label?.trim() || (d.weekday && weekdayLabel(d.weekday)) || `Día ${d.day_index}`;

/** What has been found of a day while the records are gone through. */
interface Found {
  /** Name → its place in the program. */
  programDays: Map<string, number>;
  routines: string[];
  exercises: Set<string>;
  sets: number;
  minutes: number | null;
  notes: string[];
}
const nothing = (): Found => ({
  programDays: new Map(),
  routines: [],
  exercises: new Set(),
  sets: 0,
  minutes: null,
  notes: [],
});

/** One per day, however much was done on it, newest first. */
export function trainingDays({ completions, setLogs, workoutLogs }: TrainingRecords): TrainingDay[] {
  const found = new Map<string, Found>();
  const on = (day: string): Found => {
    const d = found.get(day) ?? nothing();
    found.set(day, d);
    return d;
  };
  const ofProgram = (day: string, r: ExerciseCompletionWithContext | SetLogWithContext) => {
    const d = on(day);
    // An exercise the coach removed from the program has left only its name.
    d.exercises.add(r.program_exercise_id ?? `removed:${r.exercise_name}`);
    const programDay = r.program_exercise?.program_day;
    if (programDay) d.programDays.set(programDayName(programDay), programDay.day_index);
    return d;
  };

  for (const c of completions) ofProgram(coachDay(c.completed_at), c);
  for (const s of setLogs) ofProgram(s.date, s).sets += 1;
  for (const l of workoutLogs) {
    const d = on(l.date);
    d.routines.push(l.routine_name);
    for (const name of l.completed_exercises ?? []) d.exercises.add(name);
    if (l.duration_minutes) d.minutes = (d.minutes ?? 0) + l.duration_minutes;
    if (l.notes) d.notes.push(l.notes);
  }

  return [...found]
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([day, d]) => {
      const programDays = [...d.programDays].sort(([, a], [, b]) => a - b).map(([name]) => name);
      const names = new Set([...programDays, ...d.routines]);
      return {
        day,
        title: [...names].join(' · ') || 'Entreno',
        exercises: d.exercises.size,
        sets: d.sets,
        minutes: d.minutes,
        notes: d.notes,
      };
    });
}

/** How many of these days there are in each of the last `weeks` weeks, oldest
 *  first: the weeks of the home page's charts. A day ahead of today (a client
 *  whose phone is already in tomorrow) is of the last one. */
export function trainingDaysPerWeek(days: Pick<TrainingDay, 'day'>[], today: string, weeks: number): number[] {
  const starts = lastWeeks(today, weeks);
  return starts.map((start, i) => {
    const next = starts[i + 1] ?? '9999';
    return days.filter(({ day }) => day >= start && day < next).length;
  });
}

/** The mean of the days whose duration is known; null when there are none. */
export function averageMinutes(days: Pick<TrainingDay, 'minutes'>[]): number | null {
  const known = days.flatMap((d) => d.minutes ?? []);
  return known.length > 0 ? Math.round(known.reduce((sum, m) => sum + m, 0) / known.length) : null;
}
