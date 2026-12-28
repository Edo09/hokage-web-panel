/**
 * Coach tracking reads: a client's actual logged sets (workout_set_logs) and
 * exercise completions (program_exercise_completions) — a client can check an
 * exercise done without logging weight/reps, so completions are tracked and
 * shown separately from set logs, not inferred from them. Both join back to
 * the prescription for context. RLS: "coach reads all set logs" / "coach
 * reads all completions" (is_coach()) already grant this — see
 * supabase/migrations/20260717120000_coach_programs.sql and
 * 20260717130000_program_exercise_completions.sql.
 */
import { supabase } from '@/lib/supabaseClient';
import { fetchAll } from '@/services/insights';
import type {
  ActivityItem,
  BodyMeasurement,
  ExerciseCompletionWithContext,
  ProgramExerciseContext,
  SetLogWithContext,
} from '@/types';

const PROGRAM_EXERCISE_CONTEXT =
  'program_exercise:program_exercises(id, sets, rep_min, rep_max, is_unilateral, rir_min, rir_max, load_pct_1rm, custom_name, exercise:exercises(name, body_part:bodyparts(name)), program_day:program_days(label, weekday, day_index, program:programs(id, name)))';

/** Live prescription name first; a log detached from a removed prescription
 *  falls back to the name it was stamped with when logged. */
const exerciseNameOf = (pe: ProgramExerciseContext | null, snapshot: string | null): string =>
  pe?.exercise?.name ?? pe?.custom_name ?? snapshot ?? 'un ejercicio';

/** All of a client's logged sets, newest day first, with prescription context.
 *  The sets of one day that share a number (the first of each exercise) come in
 *  the order they were done, so the exercises do too. */
export const getClientSetLogs = (clientId: string): Promise<SetLogWithContext[]> =>
  fetchAll<SetLogWithContext>((from, to) =>
    supabase
      .from('workout_set_logs')
      .select(`*, ${PROGRAM_EXERCISE_CONTEXT}`)
      .eq('user_id', clientId)
      .order('date', { ascending: false })
      .order('set_index', { ascending: true })
      .order('created_at', { ascending: true })
      .order('id')
      .range(from, to),
  );

/** All of a client's exercise-done checks, newest first, with prescription
 *  context. Independent of set logs — a client can mark a day done without
 *  entering any weight/reps. */
export const getClientCompletions = (clientId: string): Promise<ExerciseCompletionWithContext[]> =>
  fetchAll<ExerciseCompletionWithContext>((from, to) =>
    supabase
      .from('program_exercise_completions')
      .select(`*, ${PROGRAM_EXERCISE_CONTEXT}`)
      .eq('user_id', clientId)
      .order('completed_at', { ascending: false })
      .order('id')
      .range(from, to),
  );

/** A client's body measurements, oldest first (chart order). RLS: "coach
 *  reads all measurements" (20260717140000_body_measurements_coach_read.sql). */
export async function getClientMeasurements(clientId: string): Promise<BodyMeasurement[]> {
  const { data, error } = await supabase
    .from('body_measurements')
    .select('*')
    .eq('user_id', clientId)
    .order('measured_on', { ascending: true });
  if (error) throw error;
  return (data ?? []) as BodyMeasurement[];
}

/** Days (YYYY-MM-DD) on which the client ticked at least one supplement in the
 *  app, since `sinceKey`. Empty on a database without supplement_intake_logs
 *  (hokage-coaching-app migration 20260926120000) rather than an error. */
export async function getClientSupplementDays(clientId: string, sinceKey: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('supplement_intake_logs')
    .select('taken_on')
    .eq('user_id', clientId)
    .gte('taken_on', sinceKey);
  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205') return [];
    throw error;
  }
  return [...new Set(((data ?? []) as { taken_on: string }[]).map((r) => r.taken_on))];
}

interface ActivityRow {
  user_id: string;
  exercise_name: string | null;
  profile: { display_name: string | null; email: string } | null;
  program_exercise: ProgramExerciseContext | null;
}

/** Recent program activity across EVERY client (not scoped to one), for the
 *  dashboard feed. The dashboard previously only showed legacy routine
 *  completions (workout_logs) — coaches assigning programs saw no activity
 *  there even while clients were checking off exercises and logging sets, since
 *  those live in separate tables this never queried. Merges two sources:
 *   - program_exercise_completions: one feed line per check-off.
 *   - workout_set_logs: grouped by (client, exercise, date) so a 4-set session
 *     doesn't produce 4 duplicate lines.
 *  Same coach-wide RLS as the per-client reads above (is_coach()), just
 *  without the .eq('user_id', ...) scope. */
export async function getRecentActivity(limit = 15): Promise<ActivityItem[]> {
  const [completionsRes, setLogsRes] = await Promise.all([
    supabase
      .from('program_exercise_completions')
      .select(
        `user_id, completed_at, exercise_name, profile:profiles!user_id(display_name, email), ${PROGRAM_EXERCISE_CONTEXT}`,
      )
      .order('completed_at', { ascending: false })
      .limit(limit),
    supabase
      .from('workout_set_logs')
      .select(
        `user_id, program_exercise_id, exercise_name, date, created_at, profile:profiles!user_id(display_name, email), ${PROGRAM_EXERCISE_CONTEXT}`,
      )
      .order('date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(limit * 4), // several rows per logged session — deduped below
  ]);
  if (completionsRes.error) throw completionsRes.error;
  if (setLogsRes.error) throw setLogsRes.error;

  const completions = (completionsRes.data ?? []) as unknown as (ActivityRow & { completed_at: string })[];
  const setLogs = (setLogsRes.data ?? []) as unknown as (ActivityRow & {
    program_exercise_id: string | null;
    date: string;
    created_at: string;
  })[];

  const items: ActivityItem[] = completions.map((c) => ({
    clientId: c.user_id,
    clientName: c.profile?.display_name ?? c.profile?.email ?? 'Cliente',
    kind: 'completion',
    exerciseName: exerciseNameOf(c.program_exercise, c.exercise_name),
    at: c.completed_at,
  }));

  // One feed line per (client, exercise, date) session — rows arrive
  // date-DESC then created_at-DESC, so the first row per key is the latest.
  // Detached logs have no prescription id; their snapshot name keys them
  // instead, so two removed exercises logged the same day stay two lines.
  const seen = new Set<string>();
  for (const s of setLogs) {
    const key = `${s.user_id}|${s.program_exercise_id ?? `name:${s.exercise_name ?? ''}`}|${s.date}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({
      clientId: s.user_id,
      clientName: s.profile?.display_name ?? s.profile?.email ?? 'Cliente',
      kind: 'set_log',
      exerciseName: exerciseNameOf(s.program_exercise, s.exercise_name),
      at: s.date,
    });
  }

  return items.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()).slice(0, limit);
}
