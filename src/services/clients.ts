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
import { giveAccessNow, openEndedAccess, renewedUntil, toDateOnly } from '@/lib/memberships';
import { groupPendingByClient } from '@/lib/requests';
import { SUBSCRIPTION_COLUMNS } from '@/lib/subscription';
import { getClientAccess } from '@/services/access';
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

/** List-screen read: every client with membership, routine counts, and recent
 *  logs — but NONE of the routine exercises, meals, or meal items the old
 *  listClients pulled for every row. The detail screen (getClient) still loads
 *  the full graph on demand. */
export async function listClientSummaries(): Promise<ClientSummary[]> {
  const { data: profiles, error } = await supabase
    .from('profiles')
    .select('*, membership:memberships!client_id(*)')
    .eq('role', 'user')
    // Only coach-managed clients (see 20260722120000_solo_account_type). The
    // project is Hokage-only since the Zyron split, so this is a guard, not a
    // separator — there is no app column to scope on any more.
    .eq('account_type', 'coached')
    .order('display_name', { ascending: true, nullsFirst: false });
  if (error) throw error;

  const ids = (profiles ?? []).map((p) => p.id as string);
  // Premium (requests, subscriptions, access) rides in the same round trip. A
  // failed requests or subscriptions read fails the list, like the others; the
  // access answer never does (see getClientAccess).
  const [routineFlags, recentLogs, subscriptions, requests, access] = await Promise.all([
    fetchRoutineFlags(ids),
    fetchRecentLogs(ids),
    fetchSubscriptions(ids),
    listPendingRequests(),
    getClientAccess(),
  ]);
  const pending = groupPendingByClient(requests);

  return (profiles ?? []).map((p) => {
    const id = p.id as string;
    const membershipEmbed = (p as Record<string, unknown>).membership as Membership | Membership[] | null;
    const flags = routineFlags[id] ?? { coach: 0, self: 0 };
    return {
      ...(p as unknown as Client),
      membership: Array.isArray(membershipEmbed) ? (membershipEmbed[0] ?? null) : (membershipEmbed ?? null),
      subscription: subscriptions[id] ?? null,
      pendingRequests: pending.get(id) ?? [],
      access: access?.get(id) ?? null,
      coachRoutineCount: flags.coach,
      selfRoutineCount: flags.self,
      logs: recentLogs[id] ?? [],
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

/** "Active clients" trend, last 12 weeks. No historical membership-status
 *  snapshot table exists, so this uses the real signal that does exist:
 *  distinct clients with ≥1 workout log per week. */
export async function getClientTrend(): Promise<number[]> {
  const since = new Date(Date.now() - 12 * 7 * 86_400_000).toISOString().slice(0, 10);
  const { data, error } = await supabase.from('workout_logs').select('user_id, date').gte('date', since);
  if (error) throw error;

  const mondayOf = (d: Date) => {
    const day = (d.getDay() + 6) % 7; // Monday-based
    const m = new Date(d);
    m.setHours(0, 0, 0, 0);
    m.setDate(m.getDate() - day);
    return m.getTime();
  };
  const thisWeekStart = mondayOf(new Date());
  const WEEK = 7 * 86_400_000;

  return Array.from({ length: 12 }, (_, i) => {
    const start = thisWeekStart - (11 - i) * WEEK;
    const end = start + WEEK;
    const ids = new Set(
      (data ?? [])
        .filter((l) => {
          const t = new Date(l.date).getTime();
          return t >= start && t < end;
        })
        .map((l) => l.user_id),
    );
    return ids.size;
  });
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
