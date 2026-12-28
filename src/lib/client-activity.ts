/**
 * What the clients list says a client has («Plan») and when they last did
 * something («Última actividad»), and how many of them were active each week
 * (the home page's «Clientes activos» line). One place for both screens, so
 * they count the same activity.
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
/** Day 0 (1970-01-01) was a Thursday. */
const mondayOf = (n: number): number => n - ((n + 3) % 7);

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

/** The Mondays of the last twelve weeks, the current one included, oldest first. */
export function trendWeeks(today: string): string[] {
  const monday = mondayOf(dayNumber(today));
  return Array.from({ length: TREND_WEEKS }, (_, i) => dayKey(monday - 7 * (TREND_WEEKS - 1 - i)));
}

/** How many of these clients were active in each of `weeks` (their Mondays). */
export function activeClientsPerWeek(activity: RosterActivity, clientIds: string[], weeks: string[]): number[] {
  const clients = new Set(clientIds);
  const active = new Map(weeks.map((monday) => [monday, new Set<string>()]));
  const add = (clientId: string, day: string) => {
    if (clients.has(clientId)) active.get(dayKey(mondayOf(dayNumber(day))))?.add(clientId);
  };
  for (const c of activity.completions) add(c.user_id, coachDay(c.completed_at));
  for (const s of activity.setLogs) add(s.user_id, s.date);
  for (const l of activity.workoutLogs) add(l.user_id, l.date);
  for (const m of activity.meals) add(m.user_id, m.date);
  for (const s of activity.supplementIntakes) add(s.user_id, s.taken_on);
  return [...active.values()].map((ids) => ids.size);
}
