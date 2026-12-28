/**
 * Typed data-access layer, backed by the real Supabase project the mobile
 * app uses (same anon key model, same RLS: docs/ADMIN_WEB_DB_CONNECTION.md).
 * The UI imports ONLY from this file — never queries supabase directly.
 *
 * Requires these migrations applied (mobile app repo, Supabase SQL editor):
 *   20260717150000_profiles_email_sync.sql   — profiles.email + sync trigger
 *   20260717150100_memberships_one_per_client.sql — unique(client_id)
 * plus everything from the coaching-platform migration set.
 */
import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabaseClient';
import { bestEffort } from '@/lib/bestEffort';
import { lastActivity, type NewestRecords } from '@/lib/client-activity';
import { giveAccessNow, openEndedAccess, renewedUntil, toDateOnly } from '@/lib/memberships';
import { groupPendingByClient } from '@/lib/requests';
import { SUBSCRIPTION_COLUMNS } from '@/lib/subscription';
import { getClientAccess } from '@/services/access';
import { keyDaysAgo } from '@/services/insights';
import { listNutritionPlansForClient } from '@/services/nutritionPlans';
import { listPendingRequests, listPendingRequestsFor } from '@/services/requests';
import { listSupplementPlansForClient } from '@/services/supplementPlans';
import type {
  Client,
  ClientAccess,
  ClientSummary,
  ClientWithMeta,
  CoachProfile,
  ContentRequest,
  Membership,
  MealWithItems,
  NutritionPlanWithDetail,
  RoutineWithExercises,
  Subscription,
  SupplementPlanWithDetail,
  WorkoutLog,
} from '../types';

async function currentCoachId(): Promise<string> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new Error('No hay sesión activa.');
  return data.user.id;
}

/* ---------------- batched child-collection fetchers ----------------
 * Queried directly against the child table (not embedded from `profiles`)
 * so this never depends on unconfirmed FK metadata for profiles→routines/
 * meals/workout_logs — the mobile app itself always queries these the same
 * way. `.in('user_id', ids)` keeps it to one round trip regardless of how
 * many clients are being loaded. */

async function fetchRoutinesFor(userIds: string[]): Promise<Record<string, RoutineWithExercises[]>> {
  if (!userIds.length) return {};
  const { data, error } = await supabase
    .from('routines')
    .select('*, routine_exercises(*, exercise:exercises(*, body_part:bodyparts(name)))')
    .in('user_id', userIds)
    .order('created_at', { ascending: false })
    .order('sort_order', { referencedTable: 'routine_exercises', ascending: true });
  if (error) throw error;
  const byUser: Record<string, RoutineWithExercises[]> = {};
  for (const r of (data ?? []) as unknown as RoutineWithExercises[]) {
    (byUser[r.user_id] ??= []).push(r);
  }
  return byUser;
}

async function fetchMealsFor(userIds: string[]): Promise<Record<string, MealWithItems[]>> {
  if (!userIds.length) return {};
  const { data, error } = await supabase
    .from('meals')
    .select('*, meal_items(*)')
    .in('user_id', userIds)
    .order('date', { ascending: false });
  if (error) throw error;
  const byUser: Record<string, MealWithItems[]> = {};
  for (const m of (data ?? []) as unknown as MealWithItems[]) {
    (byUser[m.user_id] ??= []).push(m);
  }
  return byUser;
}

async function fetchLogsFor(userIds: string[]): Promise<Record<string, WorkoutLog[]>> {
  if (!userIds.length) return {};
  const { data, error } = await supabase
    .from('workout_logs')
    .select('*')
    .in('user_id', userIds)
    .order('date', { ascending: false });
  if (error) throw error;
  const byUser: Record<string, WorkoutLog[]> = {};
  for (const l of (data ?? []) as WorkoutLog[]) {
    (byUser[l.user_id] ??= []).push(l);
  }
  return byUser;
}

/** The store subscriptions (Premium), read-only: one row per client at most.
 *  A batched fetch like the ones above, not an embed from `profiles`. */
async function fetchSubscriptions(userIds: string[]): Promise<Record<string, Subscription>> {
  if (!userIds.length) return {};
  const { data, error } = await supabase.from('subscriptions').select(SUBSCRIPTION_COLUMNS).in('user_id', userIds);
  if (error) throw error;
  const by: Record<string, Subscription> = {};
  for (const s of (data ?? []) as unknown as Subscription[]) by[s.user_id] = s;
  return by;
}

async function fetchMembership(clientId: string): Promise<Membership | null> {
  const { data, error } = await supabase
    .from('memberships')
    .select('*')
    .eq('client_id', clientId)
    .maybeSingle();
  if (error) throw error;
  return (data as Membership | null) ?? null;
}

function assemble(
  profile: Record<string, unknown>,
  routinesByUser: Record<string, RoutineWithExercises[]>,
  mealsByUser: Record<string, MealWithItems[]>,
  logsByUser: Record<string, WorkoutLog[]>,
  nutritionPlans: NutritionPlanWithDetail[],
  supplementPlans: SupplementPlanWithDetail[],
  premium: { subscription: Subscription | null; pendingRequests: ContentRequest[]; access: ClientAccess | null },
): ClientWithMeta {
  const id = profile.id as string;
  const membershipEmbed = profile.membership as Membership | Membership[] | null;
  return {
    ...(profile as unknown as Client),
    membership: Array.isArray(membershipEmbed) ? (membershipEmbed[0] ?? null) : (membershipEmbed ?? null),
    ...premium,
    routines: routinesByUser[id] ?? [],
    meals: mealsByUser[id] ?? [],
    logs: logsByUser[id] ?? [],
    nutritionPlans,
    supplementPlans,
  };
}

/* ---------------- reads ---------------- */

/* --- lightweight list fetchers (counts + recent activity, no nested graph) --- */

async function fetchRoutineFlags(
  userIds: string[],
): Promise<Record<string, { coach: number; self: number }>> {
  if (!userIds.length) return {};
  // Two columns, no exercise/catalog embed — the lists only need the split.
  const { data, error } = await supabase.from('routines').select('user_id, assigned_by').in('user_id', userIds);
  if (error) throw error;
  const by: Record<string, { coach: number; self: number }> = {};
  for (const r of (data ?? []) as { user_id: string; assigned_by: string | null }[]) {
    const f = (by[r.user_id] ??= { coach: 0, self: 0 });
    if (r.assigned_by) f.coach += 1;
    else f.self += 1;
  }
  return by;
}

async function fetchRecentLogs(
  userIds: string[],
): Promise<Record<string, { date: string; routine_name: string }[]>> {
  if (!userIds.length) return {};
  // Three columns instead of full rows; still date-DESC so [0] is the newest.
  const { data, error } = await supabase
    .from('workout_logs')
    .select('user_id, date, routine_name')
    .in('user_id', userIds)
    .order('date', { ascending: false });
  if (error) throw error;
  const by: Record<string, { date: string; routine_name: string }[]> = {};
  for (const l of (data ?? []) as { user_id: string; date: string; routine_name: string }[]) {
    (by[l.user_id] ??= []).push({ date: l.date, routine_name: l.routine_name });
  }
  return by;
}

/** The day of each client's newest meal, from a day on. Read newest first, and
 *  again only for the clients not seen yet: an answer holds 1000 rows at most,
 *  and a few who register every meal can fill it. */
async function fetchNewestMealDays(userIds: string[], since: string): Promise<Record<string, string>> {
  const PAGE = 500;
  const newest: Record<string, string> = {};
  let missing = userIds;
  while (missing.length) {
    const { data, error } = await supabase
      .from('meals')
      // !inner: only containers holding a row (an undo leaves an empty one).
      .select('user_id, date, meal_items!inner(id)')
      .in('user_id', missing)
      .gte('date', since)
      .order('date', { ascending: false })
      .limit(PAGE);
    if (error) throw error;
    const rows = (data ?? []) as unknown as { user_id: string; date: string }[];
    for (const m of rows) newest[m.user_id] ??= m.date;
    if (rows.length < PAGE) break;
    missing = missing.filter((id) => !newest[id]);
  }
  return newest;
}

/** The newest record of each kind of each client, from a day on. What they
 *  record of their plans references `profiles` and rides along with it, one row
 *  of each however many there are; `meals` references auth.users and cannot. */
async function fetchNewestRecords(userIds: string[], since: string): Promise<Record<string, NewestRecords>> {
  if (!userIds.length) return {};
  const [{ data, error }, mealDays] = await Promise.all([
    supabase
      .from('profiles')
      .select(
        'id, checks:program_exercise_completions(completed_at), sets:workout_set_logs(date), supplements:supplement_intake_logs(taken_on)',
      )
      .in('id', userIds)
      .gte('checks.completed_at', since)
      .order('completed_at', { referencedTable: 'checks', ascending: false })
      .limit(1, { referencedTable: 'checks' })
      .gte('sets.date', since)
      .order('date', { referencedTable: 'sets', ascending: false })
      .limit(1, { referencedTable: 'sets' })
      .gte('supplements.taken_on', since)
      .order('taken_on', { referencedTable: 'supplements', ascending: false })
      .limit(1, { referencedTable: 'supplements' }),
    fetchNewestMealDays(userIds, since),
  ]);
  if (error) throw error;
  const by: Record<string, NewestRecords> = {};
  for (const p of (data ?? []) as unknown as {
    id: string;
    checks: { completed_at: string }[];
    sets: { date: string }[];
    supplements: { taken_on: string }[];
  }[]) {
    by[p.id] = {
      checkedOffAt: p.checks[0]?.completed_at,
      setOn: p.sets[0]?.date,
      supplementOn: p.supplements[0]?.taken_on,
      mealOn: mealDays[p.id],
    };
  }
  return by;
}

/** The same, however long ago: the last two weeks of everyone, then the whole
 *  history of only those who recorded nothing in them. RLS runs is_coach() once
 *  per row, so sorting out a year of everyone's takes the server seconds. */
async function fetchLastRecords(userIds: string[]): Promise<Record<string, NewestRecords>> {
  const recent = await fetchNewestRecords(userIds, keyDaysAgo(14));
  const quiet = userIds.filter((id) => !lastActivity(recent[id] ?? {}));
  return { ...recent, ...(await fetchNewestRecords(quiet, '0001-01-01')) };
}

type SummaryRow = Client & {
  membership: Membership | Membership[] | null;
  active_program: { id: string }[];
  active_nutrition: { id: string }[];
  active_supplements: { id: string }[];
};

/** List-screen read: every client with membership, what plans they are on and
 *  when they were last active — but NONE of the plans' contents, meals, or meal
 *  items the old listClients pulled for every row. The detail screen
 *  (getClient) still loads the full graph on demand. */
export async function listClientSummaries(): Promise<ClientSummary[]> {
  const { data, error } = await supabase
    .from('profiles')
    // !user_id: a plan also references the coach who assigned it.
    .select(
      '*, membership:memberships!client_id(*), active_program:programs!user_id(id), active_nutrition:nutrition_plans!user_id(id), active_supplements:supplement_plans!user_id(id)',
    )
    .eq('role', 'user')
    // Only coach-managed clients (see 20260722120000_solo_account_type). The
    // project is Hokage-only since the Zyron split, so this is a guard, not a
    // separator — there is no app column to scope on any more.
    .eq('account_type', 'coached')
    .eq('active_program.status', 'active')
    .eq('active_nutrition.status', 'active')
    .eq('active_supplements.status', 'active')
    .order('display_name', { ascending: true, nullsFirst: false });
  if (error) throw error;

  const rows = (data ?? []) as unknown as SummaryRow[];
  const ids = rows.map((r) => r.id);
  // Premium (requests, subscriptions, access) rides in the same round trip. A
  // failed requests or subscriptions read fails the list, like the others; the
  // access answer never does (see getClientAccess).
  const [routineFlags, recentLogs, lastRecords, subscriptions, requests, access] = await Promise.all([
    fetchRoutineFlags(ids),
    fetchRecentLogs(ids),
    fetchLastRecords(ids),
    fetchSubscriptions(ids),
    listPendingRequests(),
    getClientAccess(),
  ]);
  const pending = groupPendingByClient(requests);

  return rows.map((r) => {
    const { membership, active_program, active_nutrition, active_supplements, ...profile } = r;
    const { id } = profile;
    const flags = routineFlags[id] ?? { coach: 0, self: 0 };
    const logs = recentLogs[id] ?? [];
    return {
      ...profile,
      membership: Array.isArray(membership) ? (membership[0] ?? null) : (membership ?? null),
      subscription: subscriptions[id] ?? null,
      pendingRequests: pending.get(id) ?? [],
      access: access?.get(id) ?? null,
      activePlans: {
        program: active_program.length > 0,
        nutrition: active_nutrition.length > 0,
        supplements: active_supplements.length > 0,
      },
      coachRoutineCount: flags.coach,
      selfRoutineCount: flags.self,
      lastActivity: lastActivity({ ...lastRecords[id], workoutOn: logs[0]?.date }),
      logs,
    };
  });
}

export async function getClient(id: string): Promise<ClientWithMeta | null> {
  const { data: profile, error } = await supabase
    .from('profiles')
    .select('*, membership:memberships!client_id(*)')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  if (!profile) return null;

  const [routinesByUser, mealsByUser, logsByUser, nutritionPlans, supplementPlans, subscriptions, pendingRequests, access] =
    await Promise.all([
      fetchRoutinesFor([id]),
      fetchMealsFor([id]),
      fetchLogsFor([id]),
      listNutritionPlansForClient(id),
      listSupplementPlansForClient(id),
      fetchSubscriptions([id]),
      listPendingRequestsFor(id),
      getClientAccess(),
    ]);

  return assemble(profile, routinesByUser, mealsByUser, logsByUser, nutritionPlans, supplementPlans, {
    subscription: subscriptions[id] ?? null,
    pendingRequests,
    access: access?.get(id) ?? null,
  });
}

export async function getCoachProfile(): Promise<CoachProfile> {
  const userId = await currentCoachId();
  const { data, error } = await supabase
    .from('profiles')
    .select('display_name, avatar_url, whatsapp')
    .eq('id', userId)
    .single();
  if (error) throw error;
  return {
    display_name: data.display_name ?? 'Coach',
    avatar_url: data.avatar_url,
    whatsapp: data.whatsapp ?? '',
  };
}

/* ---------------- writes ---------------- */

/** Creates the auth account via the create-client Edge Function (needs the
 *  service-role key, which never touches the browser — see
 *  supabase/functions/create-client). Requires that function deployed.
 *
 *  Returns the one-time temporary password the coach must hand to the client
 *  (WhatsApp); it is NOT retrievable again. The client signs in with it and
 *  changes it from the app's Configuración screen.
 *
 *  `giveAccess` («Dar acceso ahora»): the coach, who adds someone by hand, is
 *  vouching for them, so the account also gets an active membership with no end
 *  date (written here with the coach's own rights; the function writes none). If
 *  that write fails the account still exists and so does its password:
 *  `accessGiven` says whether it worked. The same goes for reading the client
 *  back: `client` is null if that fails, and the password is returned anyway. */
export async function createClient(input: {
  display_name: string;
  email: string;
  giveAccess?: boolean;
}): Promise<{ client: ClientWithMeta | null; tempPassword: string; accessGiven: boolean }> {
  const { data, error } = await supabase.functions.invoke<{
    user_id?: string;
    temp_password?: string;
    error?: string;
  }>('create-client', {
    body: { email: input.email, display_name: input.display_name },
  });
  if (error) throw await accountFunctionError(error, 'No se pudo crear el cliente.');
  if (!data?.user_id || !data.temp_password) {
    throw new Error(data?.error ?? 'No se pudo crear el cliente.');
  }

  const userId = data.user_id;
  // Before reading the client back, so the membership is part of what returns.
  const accessGiven = await giveAccessNow(input.giveAccess === true, () =>
    updateMembership(userId, openEndedAccess(new Date())),
  );

  // handle_new_user + the email-sync trigger run in the same transaction as
  // the Edge Function's admin.createUser call, so the profile should already
  // exist — but allow one short retry in case of read-replica lag. The account
  // and its one-time password exist now, so nothing that goes wrong reading the
  // client back (it only fills `client`, which the dialog does not use) may
  // hide the password.
  const client = await bestEffort(async () => (await getClient(userId)) ?? (await wait(500).then(() => getClient(userId))));
  return { client, tempPassword: data.temp_password, accessGiven };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Gives a client who forgot their password a new one-time temporary
 *  password, via the reset-client-password Edge Function (service role, like
 *  createClient). The old password stops working immediately. Needs the
 *  mobile repo's migration 20261107120000_profiles_service_role_read.sql. */
export async function resetClientPassword(clientId: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke<{
    temp_password?: string;
    error?: string;
  }>('reset-client-password', {
    body: { user_id: clientId },
  });
  if (error) throw await accountFunctionError(error, 'No se pudo restablecer la contraseña.');
  if (!data?.temp_password) throw new Error(data?.error ?? 'No se pudo restablecer la contraseña.');
  return data.temp_password;
}

/** What create-client / reset-client-password answer when they refuse, in
 *  the coach's words. Anything else (Supabase Auth's own text) is shown as is. */
const ACCOUNT_FUNCTION_MESSAGES: Record<string, string> = {
  unauthenticated: 'Tu sesión expiró. Vuelve a iniciar sesión.',
  forbidden: 'Solo el coach puede hacer esto.',
  'client not found': 'Ese cliente ya no existe.',
  'only client passwords can be reset': 'Solo se puede restablecer la contraseña de un cliente.',
};

/** supabase-js only says "Edge Function returned a non-2xx status code"; the
 *  function's reason is the { error } in the response body. */
async function accountFunctionError(error: unknown, fallback: string): Promise<Error> {
  if (error instanceof FunctionsHttpError) {
    const body = (await (error.context as Response).json().catch(() => null)) as { error?: string } | null;
    return new Error(body?.error ? (ACCOUNT_FUNCTION_MESSAGES[body.error] ?? body.error) : fallback);
  }
  // No response at all: offline, not deployed, or this origin isn't in ALLOWED_ORIGINS.
  return new Error('No se pudo conectar con el servidor. Revisa tu conexión e intenta de nuevo.');
}

/** The coach's private note on a client (client_notes — coach-only RLS, the
 *  client never sees it). `null` = the table doesn't exist yet (migration
 *  20260926130000 not applied); '' = no note written. */
export async function getClientNote(clientId: string): Promise<string | null> {
  const { data, error } = await supabase.from('client_notes').select('body').eq('client_id', clientId).maybeSingle();
  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205') return null;
    throw error;
  }
  return (data?.body as string | undefined) ?? '';
}

export async function saveClientNote(clientId: string, body: string): Promise<void> {
  const coachId = await currentCoachId();
  const { error } = await supabase
    .from('client_notes')
    .upsert({ client_id: clientId, body, updated_at: new Date().toISOString(), updated_by: coachId }, { onConflict: 'client_id' });
  if (error) throw error;
}

export async function updateClient(id: string, patch: Partial<Client>): Promise<void> {
  const { error } = await supabase.from('profiles').update(patch).eq('id', id);
  if (error) throw error;
}

export async function updateMembership(clientId: string, patch: Partial<Membership>): Promise<void> {
  const coachId = await currentCoachId();
  const { error } = await supabase
    .from('memberships')
    // onConflict targets the unique(client_id) constraint — updates the
    // client's one canonical membership row instead of inserting a new one.
    .upsert({ client_id: clientId, coach_id: coachId, ...patch }, { onConflict: 'client_id' });
  if (error) throw error;
}

export async function renewMembership(clientId: string, days = 30): Promise<Membership> {
  const current = await fetchMembership(clientId);
  const expires_at = toDateOnly(renewedUntil(current, new Date(), days));

  const coachId = await currentCoachId();
  const { data, error } = await supabase
    .from('memberships')
    .upsert(
      { client_id: clientId, coach_id: coachId, status: 'active', expires_at },
      { onConflict: 'client_id' },
    )
    .select()
    .single();
  if (error) throw error;
  return data as Membership;
}

export async function updateCoachProfile(patch: Partial<CoachProfile>): Promise<CoachProfile> {
  const userId = await currentCoachId();
  const { data, error } = await supabase
    .from('profiles')
    .update(patch)
    .eq('id', userId)
    .select('display_name, avatar_url, whatsapp')
    .single();
  if (error) throw error;
  return {
    display_name: data.display_name ?? 'Coach',
    avatar_url: data.avatar_url,
    whatsapp: data.whatsapp ?? '',
  };
}
