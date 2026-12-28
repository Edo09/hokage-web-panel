/**
 * Coach-wide reads for the dashboard's attention list, consistency grid and
 * «Clientes activos» line: every client's active program, recent program
 * activity, recent meals, supplements taken and active nutrition plans, in a
 * handful of queries (not one per client).
 * RLS: the coach reads all of these via is_coach() policies.
 */
import { supabase } from '@/lib/supabaseClient';
import { TREND_WEEKS } from '@/lib/client-activity';

const DAY = 86_400_000;
export const toKey = (d: Date): string => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
export const keyDaysAgo = (n: number): string => toKey(new Date(Date.now() - n * DAY));

export interface ActiveProgramRow {
  id: string;
  user_id: string;
  name: string;
  start_date: string;
  duration_weeks: number;
  program_days: { id: string }[];
}
export interface SetLogRow {
  user_id: string;
  date: string;
  weight_kg: number | null;
  reps: number | null;
  exercise_name: string | null;
  program_exercise: { custom_name: string | null; exercise: { name: string } | null } | null;
}
export interface RosterActivity {
  programs: ActiveProgramRow[];
  setLogs: SetLogRow[];
  completions: { user_id: string; completed_at: string }[];
  workoutLogs: { user_id: string; date: string }[];
  meals: { user_id: string; date: string }[];
  supplementIntakes: { user_id: string; taken_on: string }[];
  nutritionPlanUsers: string[];
  /** Each client's newest check-off and newest set, however long ago: the lists
   *  above start twelve weeks back. */
  newestTraining: { user_id: string; checks: { completed_at: string }[]; sets: { date: string }[] }[];
}

/** PostgREST caps a response at 1000 rows — page until a short page. The pages
 *  need an order with no ties (hence the `id` after each date): among rows of
 *  the same day the server may answer in any order, a different one per page. */
export async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const size = 1000;
  const out: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) throw error;
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < size) return out;
  }
}

/** Activity windows: the twelve weeks of the «Clientes activos» line, and 90
 *  days for set logs so a record this week can be compared with the weeks
 *  before. buildPulse looks at less of it (56 days of training, 14 of meals).
 *  «N días sin entrenar» has no window: it takes each client's newest training. */
export async function getRosterActivity(): Promise<RosterActivity> {
  const trendStart = keyDaysAgo(TREND_WEEKS * 7);
  const d90 = keyDaysAgo(90);

  const [programs, setLogs, completions, workoutLogs, meals, supplementIntakes, plans, newest] = await Promise.all([
    supabase
      .from('programs')
      .select('id, user_id, name, start_date, duration_weeks, program_days(id)')
      .eq('status', 'active')
      .eq('is_template', false)
      .not('user_id', 'is', null),
    fetchAll<SetLogRow>((from, to) =>
      supabase
        .from('workout_set_logs')
        .select('user_id, date, weight_kg, reps, exercise_name, program_exercise:program_exercises(custom_name, exercise:exercises(name))')
        .gte('date', d90)
        .order('date', { ascending: false })
        .order('id')
        .range(from, to),
    ),
    fetchAll<{ user_id: string; completed_at: string }>((from, to) =>
      supabase
        .from('program_exercise_completions')
        .select('user_id, completed_at')
        .gte('completed_at', trendStart)
        .order('completed_at', { ascending: false })
        .order('id')
        .range(from, to),
    ),
    fetchAll<{ user_id: string; date: string }>((from, to) =>
      supabase
        .from('workout_logs')
        .select('user_id, date')
        .gte('date', trendStart)
        .order('date', { ascending: false })
        .order('id')
        .range(from, to),
    ),
    fetchAll<{ user_id: string; date: string }>((from, to) =>
      // !inner: only containers holding a row (an undo leaves an empty one).
      supabase
        .from('meals')
        .select('user_id, date, meal_items!inner(id)')
        .gte('date', trendStart)
        .order('date', { ascending: false })
        .order('id')
        .range(from, to),
    ),
    fetchAll<{ user_id: string; taken_on: string }>((from, to) =>
      supabase
        .from('supplement_intake_logs')
        .select('user_id, taken_on')
        .gte('taken_on', trendStart)
        .order('taken_on', { ascending: false })
        .order('id')
        .range(from, to),
    ),
    supabase.from('nutrition_plans').select('user_id').eq('status', 'active').not('user_id', 'is', null),
    supabase
      .from('profiles')
      .select('user_id:id, checks:program_exercise_completions(completed_at), sets:workout_set_logs(date)')
      .eq('role', 'user')
      .order('completed_at', { referencedTable: 'checks', ascending: false })
      .limit(1, { referencedTable: 'checks' })
      .order('date', { referencedTable: 'sets', ascending: false })
      .limit(1, { referencedTable: 'sets' }),
  ]);
  if (programs.error) throw programs.error;
  if (plans.error) throw plans.error;
  if (newest.error) throw newest.error;

  return {
    programs: (programs.data ?? []) as unknown as ActiveProgramRow[],
    setLogs,
    completions,
    workoutLogs,
    meals,
    supplementIntakes,
    nutritionPlanUsers: [...new Set(((plans.data ?? []) as { user_id: string }[]).map((p) => p.user_id))],
    newestTraining: (newest.data ?? []) as unknown as RosterActivity['newestTraining'],
  };
}
