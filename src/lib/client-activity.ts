/**
 * What the clients list says a client has («Plan») and when they last did
 * something («Última actividad»), and the home page's two weekly charts: how
 * many clients were active («Clientes activos») and how many workouts they did
 * («Entrenos por semana»). One place, so that they count the same activity, the
 * same weeks and the same clients.
 *
 * Activity is anything a client records in the app of what they follow: an
 * exercise checked off, a set, an old workout log, a meal («No la comí»
 * included) or a supplement taken. Meals and supplements count because a client
 * may have nothing else; how much they train has its own words («N días sin
 * entrenar», «Constancia»). Weight and measurements don't: they are a result.
 *
 * Days are the coach's calendar days, like the database's coach_local_date(). A
 * check-off is an instant and is turned into one; everything else is stored as
 * a day already, the client's phone's.
 */
import type { ClientSummary } from '@/types';
import type { RosterActivity } from '@/services/insights';
import { daysAgo, plural } from '@/lib/utils';

const COACH_TIME_ZONE = 'America/Santo_Domingo';
const DAY = 86_400_000;

/** The activity above, as the help texts say it. */
export const ACTIVITY_WORDS = 'un entreno, una comida o un suplemento';

const coachCalendar = new Intl.DateTimeFormat('en-US', {
  timeZone: COACH_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** The coach's calendar day (YYYY-MM-DD) at an instant. */
export function coachDay(at: string | Date): string {
  const part: Record<string, string> = {};
  for (const { type, value } of coachCalendar.formatToParts(new Date(at))) part[type] = value;
  return `${part.year}-${part.month}-${part.day}`;
}

// Days as whole numbers, to subtract them and find their week with no clock,
// and so no time zone, in between.
const dayNumber = (day: string): number => Date.parse(`${day}T00:00:00Z`) / DAY;
const dayKey = (n: number): string => new Date(n * DAY).toISOString().slice(0, 10);

/** A client's newest record of each kind; none = never. */
export interface NewestRecords {
  /** An instant (program_exercise_completions.completed_at). */
  checkedOffAt?: string | null;
  setOn?: string | null;
  workoutOn?: string | null;
  mealOn?: string | null;
  supplementOn?: string | null;
}

/** The last day the client recorded anything, or null if they never did. */
export function lastActivity(r: NewestRecords): string | null {
  const days = [r.checkedOffAt && coachDay(r.checkedOffAt), r.setOn, r.workoutOn, r.mealOn, r.supplementOn];
  return days.reduce<string | null>((newest, day) => (day && (!newest || day > newest) ? day : newest), null);
}

export const lastActivityLabel = (day: string | null, today = coachDay(new Date())): string =>
  day ? daysAgo(dayNumber(today) - dayNumber(day)) : 'Sin actividad';

/** What the client has now: the active program and nutrition plan, the
 *  supplements when they are all there is, and the old routines only for who
 *  has nothing newer. */
export function planOf(c: Pick<ClientSummary, 'activePlans' | 'coachRoutineCount' | 'selfRoutineCount'>): {
  label: string;
  /** Old routines the coach assigned, marked apart from the client's own. */
  byCoach: boolean;
} {
  const { program, nutrition, supplements } = c.activePlans;
  if (program) return { label: nutrition ? 'Programa y nutrición' : 'Programa', byCoach: false };
  if (nutrition) return { label: 'Nutrición', byCoach: false };
  if (supplements) return { label: 'Suplementos', byCoach: false };
  if (c.coachRoutineCount > 0) return { label: plural(c.coachRoutineCount, 'rutina', 'rutinas'), byCoach: true };
  return { label: c.selfRoutineCount > 0 ? 'Solo propias' : 'Sin plan', byCoach: false };
}

export const TREND_WEEKS = 12;

/** The first day of each of the last `count` weeks, oldest first. A week is seven
 *  days and the last one ends today, as «esta semana» means all over the home
 *  page: counted from Mondays, it would start near zero every Monday. */
export function lastWeeks(today: string, count: number): string[] {
  const last = dayNumber(today) - 6;
  return Array.from({ length: count }, (_, i) => dayKey(last - 7 * (count - 1 - i)));
}

/** In each of `weeks` (their first days), how many of these clients were active
 *  and how many workouts they did: a day a client trained is one, however much
 *  they did. A day ahead of today (a client whose phone is already in tomorrow)
 *  is of the last week. */
export function countPerWeek(
  activity: RosterActivity,
  clientIds: string[],
  weeks: string[],
): { active: number[]; workouts: number[] } {
  const clients = new Set(clientIds);
  const first = dayNumber(weeks[0]);
  const active = weeks.map(() => new Set<string>());
  const workouts = weeks.map(() => new Set<string>());
  const add = (clientId: string, day: string, workout: boolean) => {
    const week = Math.min(Math.floor((dayNumber(day) - first) / 7), weeks.length - 1);
    if (week < 0 || !clients.has(clientId)) return;
    active[week].add(clientId);
    if (workout) workouts[week].add(`${clientId} ${day}`);
  };
  for (const c of activity.completions) add(c.user_id, coachDay(c.completed_at), true);
  for (const s of activity.setLogs) add(s.user_id, s.date, true);
  for (const l of activity.workoutLogs) add(l.user_id, l.date, true);
  for (const m of activity.meals) add(m.user_id, m.date, false);
  for (const s of activity.supplementIntakes) add(s.user_id, s.taken_on, false);
  return { active: active.map((ids) => ids.size), workouts: workouts.map((days) => days.size) };
}
