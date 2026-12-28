/**
 * Hokage Coaching — Admin Panel domain types.
 * Mirrors the REAL Supabase schema 1:1 (see docs/ADMIN_WEB_DB_CONNECTION.md
 * and the mobile app's src/types/database.ts, the source of truth). The
 * mock-era shape (sex: 'M'|'F', 5-level activity, fixed DOP currency, free-
 * text exercises) has been replaced — those never matched the DB.
 */

export type UserRole = 'user' | 'coach';
export type MembershipStatus = 'active' | 'expired' | 'paused' | 'cancelled';
export type Sex = 'male' | 'female' | 'other';
export type ActivityLevel = 'sedentary' | 'active' | 'very_active';
export type ProfessionType = 'desk' | 'physical';
export type ProfileGoal = 'lose_weight' | 'gain_muscle' | 'maintain';
export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';
/** null = client made it themselves; 'ai' = in-app generator; 'coach' = assigned here. */
export type RoutineSource = 'user' | 'ai' | 'coach';

/** `profiles` row. `email` is denormalized from `auth.users` by a sync
 *  trigger (supabase/migrations/20260717150000_profiles_email_sync.sql in
 *  the mobile app repo — apply it before using this panel) and is always
 *  populated for every account created through the create-client function. */
export interface Profile {
  id: string;
  email: string;
  display_name: string | null;
  avatar_url: string | null;
  age: number | null;
  sex: Sex | null;
  height_cm: number | null;
  weight_kg: number | null;
  activity_level: ActivityLevel | null;
  profession_type: ProfessionType | null;
  days_per_week: number | null;
  session_duration: number | null;
  available_days: string[] | null;
  calorie_goal: number | null;
  goal: ProfileGoal | null;
  account_type: 'coached' | 'solo';
  role: UserRole;
  whatsapp: string | null;
  onboarding_completed: boolean;
  created_at: string;
  updated_at: string;
}

/** A client is just a `profiles` row with role='user'. */
export type Client = Profile;

export interface BodyPart {
  id: string;
  name: string;
}

/** Shared, coach-managed exercise library (`exercises`). Editing a row
 *  propagates live to every routine that references it. */
export interface Exercise {
  id: string;
  name: string;
  video_url: string | null;
  body_part_id: string | null;
  /** Main muscle trained, in ExerciseDB naming ('biceps', 'glutes', 'lats'…);
   *  finer than body_part. See lib/exerciseCategories. */
  target_muscle: string | null;
  // Step-by-step "how to" (jsonb arrays of strings), en + es.
  instructions_en: string[] | null;
  instructions_es: string[] | null;
  created_at: string;
  updated_at: string;
  body_part?: BodyPart | null;
}

export interface Routine {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  day_of_week: string | null; // 'monday'..'sunday'
  assigned_by: string | null;
  source: RoutineSource;
  created_at: string;
  updated_at: string;
}

export interface RoutineExercise {
  id: string;
  routine_id: string;
  user_id: string;
  exercise_id: string;
  sets: number;
  reps: number;
  weight_kg: number | null;
  rest_seconds: number;
  sort_order: number;
  notes: string | null;
  created_at: string;
  exercise?: Exercise;
}

export type RoutineWithExercises = Routine & { routine_exercises: RoutineExercise[] };

export interface Meal {
  id: string;
  user_id: string;
  name: string;
  meal_type: MealType;
  date: string; // ISO date
  assigned_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface MealItem {
  id: string;
  meal_id: string;
  user_id: string;
  name: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  portion: string | null;
  photo_path: string | null;
  /** The plan option a registration (or an old diary row) came from — the
   *  adherence link. Null for «otra cosa», «No la comí», free-form diary rows,
   *  and once the coach removes the option. */
  plan_option_id: string | null;
  created_at: string;
  /* Meal registrations (app repo, supabase/migrations/20261105120000). An old
     diary row has no kind; the columns are missing before the migration, hence
     optional. Count rows with lib/mealRegistrations.ts, never by
     estimate_status alone. */
  /** The plan meal this row registers. */
  plan_meal_id?: string | null;
  /** «plan» option, «other» (otra cosa) or «skipped» (No la comí). */
  kind?: 'plan' | 'other' | 'skipped' | null;
  /** What the client typed for «otra cosa»; `name` holds the corrected text. */
  original_text?: string | null;
  /** The server's estimate: numbers count only once it is done. */
  estimate_status?: 'pending' | 'done' | 'failed' | null;
  estimate_version?: number | null;
  estimate_attempts?: number | null;
  estimate_next_at?: string | null;
}

export type MealWithItems = Meal & { meal_items: MealItem[] };

export interface WorkoutLog {
  id: string;
  user_id: string;
  routine_id: string | null;
  routine_name: string;
  date: string; // ISO date
  duration_minutes: number | null;
  notes: string | null;
  completed_exercises: string[] | null;
  created_at: string;
}

export interface Membership {
  id: string;
  client_id: string;
  coach_id: string | null;
  plan_name: string | null;
  status: MembershipStatus;
  price: number | null;
  currency: string | null;
  started_at: string; // ISO date
  expires_at: string | null; // ISO date
  notes: string | null;
  created_at: string;
  updated_at: string;
}

/* ---------------- Premium access ----------------
 * What coach_client_access() and get_my_access() say (migration
 * 20261123120000_premium_access.sql in the mobile app repo), read by
 * lib/access.ts. While premium_settings.enforced is false the server answers
 * has_access = true for everyone, `source` is still the real one (null for a
 * client with no membership and no subscription) and being_coached is the old
 * membership rule: `hasAccess === false` is the only sign of a locked client. */

/** Who grants a client access: the coach role, a store subscription, a coach-set membership. */
export type AccessSource = 'coach' | 'subscription' | 'membership';

export interface ClientAccess {
  /** premium_settings.enforced: false = nobody is locked. The same for every client. */
  enforced: boolean;
  hasAccess: boolean;
  source: AccessSource | null;
  /** The old membership rule while the switch is off, real access once it is on. */
  beingCoached: boolean;
  /** When the access that exists now ends (ISO); null = it never ends, or there is none. */
  endsAt: string | null;
}

export type SubscriptionStatus = 'active' | 'cancelled' | 'billing_issue' | 'expired';

/** `subscriptions` row: a client's current store subscription (RevenueCat),
 *  written only by the revenuecat-webhook and sync-subscription functions; the
 *  panel only reads it. `access_until` is the end of the paid period or of the
 *  grace period, and the string 'infinity' for an open-ended grant. */
export interface Subscription {
  user_id: string;
  product_id: string;
  store: string;
  environment: 'production' | 'sandbox';
  status: SubscriptionStatus;
  is_premium: boolean;
  will_renew: boolean;
  started_at: string | null;
  current_period_started_at: string | null;
  expires_at: string | null;
  grace_expires_at: string | null;
  access_until: string;
  last_synced_at: string;
}

export type ContentRequestKind = 'program' | 'nutrition_plan';
export type ContentRequestStatus = 'pending' | 'fulfilled' | 'dismissed';

/** `content_requests` row: a client asked the coach for a program or a nutrition
 *  plan (the app's «Solicitar programa» / «Solicitar Plan de nutrición»). Created
 *  only by the request_content() function; assigning the content closes it
 *  (a trigger), and the coach can dismiss it. */
export interface ContentRequest {
  id: string;
  user_id: string;
  kind: ContentRequestKind;
  status: ContentRequestStatus;
  /** What the client wrote, up to 500 characters. */
  note: string | null;
  created_at: string;
  resolved_at: string | null;
}

/* ---------------- Coach Programs (multi-week periodized training) ----------------
 * Mirrors supabase/migrations/20260717120000_coach_programs.sql. A program is a
 * block: header → days (the split) → exercises (base prescription) + a GLOBAL
 * weekly periodization table that modulates RIR/%load across weeks. */

export type ProgramStatus = 'active' | 'completed' | 'archived';
export type LoadQualitative = 'light' | 'moderate' | 'heavy';

export interface Program {
  id: string;
  /** null on a TEMPLATE (library blueprint with no client). */
  user_id: string | null;
  assigned_by: string | null;
  source: 'coach';
  /** true = reusable library template, never visible to any client. */
  is_template: boolean;
  /** On an assigned copy: the template it was created from. */
  template_id: string | null;
  name: string;
  description: string | null;
  focus: string | null;
  duration_weeks: number;
  start_date: string; // ISO date
  status: ProgramStatus;
  /** "Solo semana actual": the client's app only lets them complete the
   *  current week and past weeks. Templates pass it on when assigned. */
  lock_future_weeks: boolean;
  progression_rule: string | null;
  tempo_default: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

/** One client currently carrying a copy of a template (Programs page). */
export interface TemplateAssignment {
  program_id: string;
  template_id: string;
  client_id: string;
  client_name: string;
  status: ProgramStatus;
  start_date: string;
}

export interface ProgramExercise {
  id: string;
  program_day_id: string;
  exercise_id: string | null;
  custom_name: string | null;
  sets: number;
  rep_min: number | null;
  rep_max: number | null;
  is_unilateral: boolean;
  rir_min: number | null;
  rir_max: number | null;
  load_pct_1rm: number | null;
  load_qualitative: LoadQualitative | null;
  tempo: string | null;
  rest_seconds: number | null;
  notes: string | null;
  sort_order: number;
  created_at: string;
  /** Letter (A..Z) shared by the rows of one superset in a day; null = straight set. */
  superset_group?: string | null;
  /** This exercise's own prescription for specific weeks, keyed by week number. */
  week_overrides?: Record<string, WeekOverride> | null;
  exercise?: Exercise | null;
}

/** Per-week values an exercise can override (migration 20260926130000). */
export type WeekOverride = Partial<{
  sets: number;
  rep_min: number;
  rep_max: number;
  rir_min: number;
  rir_max: number;
  load_pct_1rm: number;
}>;

export interface ProgramDay {
  id: string;
  program_id: string;
  day_index: number;
  label: string | null;
  weekday: string | null; // 'monday'..'sunday'
  sort_order: number;
  created_at: string;
  program_exercises: ProgramExercise[];
}

export interface ProgramWeek {
  id: string;
  program_id: string;
  week_number: number;
  label: string | null;
  rir_min: number | null;
  rir_max: number | null;
  load_pct_min: number | null;
  load_pct_max: number | null;
  is_deload: boolean;
  sets_override: number | null;
  notes: string | null;
  created_at: string;
}

export interface ProgramWithDetail extends Program {
  program_days: ProgramDay[];
  program_weeks: ProgramWeek[];
}

/** A client's actual logged set (their execution of a prescribed set). */
export interface WorkoutSetLog {
  id: string;
  user_id: string;
  /** null once the coach removed the prescription — the log survives,
   *  detached, and is labelled by the snapshot below. */
  program_exercise_id: string | null;
  /** Snapshot stamped when the set was logged (20260925120000). */
  exercise_name: string | null;
  is_unilateral: boolean | null;
  week_number: number;
  date: string; // ISO date
  set_index: number;
  weight_kg: number | null;
  reps: number | null;
  rir: number | null;
  created_at: string;
}

/** Shared join shape: a prescription with enough context to label it in the
 *  coach tracking view (exercise name, program, weekly targets). */
export interface ProgramExerciseContext {
  id: string;
  sets: number;
  rep_min: number | null;
  rep_max: number | null;
  is_unilateral: boolean;
  rir_min: number | null;
  rir_max: number | null;
  load_pct_1rm: number | null;
  custom_name: string | null;
  /** body_part places the exercise on the muscle map (lib/muscleMap.ts). */
  exercise: { name: string; body_part?: { name: string } | null } | null;
  program_day: {
    label: string | null;
    weekday: string | null;
    day_index: number;
    program: { id: string; name: string } | null;
  } | null;
}

/** `body_measurements` row — one per client per day, logged from the app
 *  (weight also mirrors profiles.weight_kg). Coach read access:
 *  20260717140000_body_measurements_coach_read.sql. */
export interface BodyMeasurement {
  id: string;
  user_id: string;
  measured_on: string;
  weight_kg: number | null;
  body_fat_pct: number | null;
  waist_cm: number | null;
  chest_cm: number | null;
  arm_cm: number | null;
  thigh_cm: number | null;
}

/** A set log joined to the prescription it was logged against (for the coach
 *  tracking view: actuals vs plan). */
export interface SetLogWithContext extends WorkoutSetLog {
  program_exercise: ProgramExerciseContext | null;
}

/** "Client marked this exercise done for this week" — independent of set
 *  logging (a client can check a day done without entering weight/reps). */
export interface ExerciseCompletion {
  id: string;
  user_id: string;
  /** null once the coach removed the prescription (see WorkoutSetLog). */
  program_exercise_id: string | null;
  /** Snapshot stamped when the check-off was made (20260925120000). */
  exercise_name: string | null;
  week_number: number;
  completed_at: string;
  created_at: string;
}

export interface ExerciseCompletionWithContext extends ExerciseCompletion {
  program_exercise: ProgramExerciseContext | null;
}

/** One line of cross-client PROGRAM activity for the dashboard feed — a client
 *  checked an exercise done, or logged sets for one. Built by
 *  services/tracking.ts#getRecentActivity from program_exercise_completions +
 *  workout_set_logs (set logs deduped per client/exercise/day), so Dashboard
 *  can merge it with the existing legacy workout_logs feed without knowing the
 *  underlying tables. Dashboard formats the display text from kind + name. */
export interface ActivityItem {
  clientId: string;
  clientName: string;
  kind: 'completion' | 'set_log';
  exerciseName: string;
  /** ISO instant (or bare date for set logs) for sorting. */
  at: string;
}

/* ---------------- Coach Nutrition & Supplementation ----------------
 * Mirrors supabase/migrations/20260807120000_nutrition_plans.sql and
 * 20260807120100_supplement_plans.sql. Two INDEPENDENTLY assignable plans, each
 * with its own template library — a coach swaps diets far more often than
 * supplement stacks.
 *
 * A nutrition plan is: header → meal slots → rotation options → foods, plus a
 * macro target table per day type. day_type sits on the FOOD, not the option:
 * "Almuerzo Día 1-2" is one option holding rice (training only) and chicken
 * (both), which is how carb cycling is expressed.
 *
 * Foods carry a name and nothing else — no quantity, no macros. The coach
 * prescribes WHAT to eat; when the client registers a meal, the AI estimates
 * its numbers from the food names, plus the photo when there is one. The only
 * figures a coach types are the plan-level targets. */

/** Nutrition and supplement plans share the programs status vocabulary, so the
 *  STATUS_LABEL / STATUS_BADGE maps in lib/programStatus.ts apply unchanged. */
export type PlanStatus = ProgramStatus;

/** Which kind of day a food, slot, or supplement survives on. */
export type DayType = 'both' | 'training' | 'rest';

/** Six slots, but meals.meal_type only allows four — pre_workout/post_workout
 *  collapse to 'snack' in the container a registration goes into. */
export type PlanMealType = MealType | 'pre_workout' | 'post_workout';

export type SupplementTier = 'base' | 'conditional' | 'optional';

/** The schedule table at the end of a supplement plan is a group-by over this. */
export type SupplementTiming =
  | 'wake'
  | 'breakfast'
  | 'pre_workout'
  | 'intra_workout'
  | 'post_workout'
  | 'lunch'
  | 'dinner'
  | 'bedtime'
  | 'any';

export interface NutritionPlan {
  id: string;
  /** null on a TEMPLATE (library blueprint with no client). */
  user_id: string | null;
  assigned_by: string | null;
  source: 'coach';
  is_template: boolean;
  template_id: string | null;
  name: string;
  description: string | null;
  focus: string | null;
  /** null = open-ended phase; the client sees no week counter. */
  duration_weeks: number | null;
  start_date: string; // ISO date
  status: PlanStatus;
  /** false collapses the UI to a single day type and one 'both' target row. */
  day_cycling: boolean;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface NutritionPlanTarget {
  id: string;
  plan_id: string;
  day_type: DayType;
  kcal_min: number | null;
  kcal_max: number | null;
  protein_min_g: number | null;
  protein_max_g: number | null;
  carbs_min_g: number | null;
  carbs_max_g: number | null;
  fat_min_g: number | null;
  fat_max_g: number | null;
  notes: string | null;
  created_at: string;
}

/** A single food. Name is free text, so a coach who wants a portion stated just
 *  types it ("Arroz 110 g") — there is no structured quantity. */
export interface NutritionPlanOptionItem {
  id: string;
  option_id: string;
  name: string;
  day_type: DayType;
  sort_order: number;
  created_at: string;
}

/** One rotation choice within a slot — "Opción 1", "Día 1-2". */
export interface NutritionPlanOption {
  id: string;
  plan_meal_id: string;
  label: string | null;
  notes: string | null;
  sort_order: number;
  created_at: string;
  nutrition_plan_option_items: NutritionPlanOptionItem[];
}

export interface NutritionPlanMeal {
  id: string;
  plan_id: string;
  slot_index: number;
  label: string | null;
  meal_type: PlanMealType;
  time_hint: string | null;
  /** Gates the whole slot: post-workout is 'training', so it disappears on a
   *  rest day — but its `notes` still carry the substitution to read. */
  applies_to: DayType;
  is_optional: boolean;
  notes: string | null;
  sort_order: number;
  created_at: string;
  nutrition_plan_options: NutritionPlanOption[];
}

export type NutritionPlanWithDetail = NutritionPlan & {
  nutrition_plan_meals: NutritionPlanMeal[];
  nutrition_plan_targets: NutritionPlanTarget[];
};

export interface SupplementPlan {
  id: string;
  user_id: string | null;
  assigned_by: string | null;
  source: 'coach';
  is_template: boolean;
  template_id: string | null;
  name: string;
  description: string | null;
  start_date: string; // ISO date
  status: PlanStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface SupplementPlanItem {
  id: string;
  plan_id: string;
  name: string;
  tier: SupplementTier;
  dose: string | null;
  timing_slot: SupplementTiming;
  timing_note: string | null;
  purpose: string | null;
  notes: string | null;
  applies_to: DayType;
  sort_order: number;
  created_at: string;
}

export type SupplementPlanWithDetail = SupplementPlan & {
  supplement_plan_items: SupplementPlanItem[];
};

/** One client currently carrying a copy of a nutrition or supplement template.
 *  The plan-side twin of TemplateAssignment. */
export interface PlanAssignment {
  plan_id: string;
  template_id: string;
  client_id: string;
  client_name: string;
  status: PlanStatus;
  start_date: string;
}

export interface CoachProfile {
  display_name: string;
  avatar_url: string | null;
  /** International digits, shown to clients inside the mobile app */
  whatsapp: string;
}

/** Full aggregate used by the client DETAIL screen (all tabs read it). */
export interface ClientWithMeta extends Client {
  membership: Membership | null;
  /** The store subscription, read-only (Premium). */
  subscription: Subscription | null;
  /** Requests for a program or a nutrition plan the coach has not answered. */
  pendingRequests: ContentRequest[];
  /** null = unknown (the server could not be asked): the old membership rules apply. */
  access: ClientAccess | null;
  routines: RoutineWithExercises[];
  meals: MealWithItems[];
  logs: WorkoutLog[];
  /** Assigned nutrition/supplement plans, newest first. Independently
   *  assignable, so a client may have one, both, or neither. */
  nutritionPlans: NutritionPlanWithDetail[];
  supplementPlans: SupplementPlanWithDetail[];
}

/** Lightweight aggregate for the LIST screens (Clients, Dashboard, Memberships).
 *  Deliberately omits the plans' contents, meals, and full log rows — the lists
 *  only need what each client is on and when they were last active, so pulling
 *  the full nested graph for every client was pure waste. */
export interface ClientSummary extends Client {
  membership: Membership | null;
  /** The store subscription, read-only (Premium). */
  subscription: Subscription | null;
  /** Requests for a program or a nutrition plan the coach has not answered, oldest first. */
  pendingRequests: ContentRequest[];
  /** null = unknown (the server could not be asked): the old membership rules apply. */
  access: ClientAccess | null;
  /** Which kinds of plan they have active now. */
  activePlans: { program: boolean; nutrition: boolean; supplements: boolean };
  /** The old routines, from before programs. */
  coachRoutineCount: number;
  selfRoutineCount: number;
  /** The last day (YYYY-MM-DD) they recorded anything in the app, null = never:
   *  what counts is in lib/client-activity.ts. */
  lastActivity: string | null;
  /** The old workout logs, date-DESC, for the Dashboard's feed. */
  logs: { date: string; routine_name: string }[];
}

/* ---------------- The payments history ----------------
 * Mirrors supabase/migrations/20261223120000_premium_log.sql in the mobile app
 * repo. The database writes it and nobody edits it; the panel reads it and
 * words it (lib/payment-log.ts) from `kind` + `data`. */
export type PremiumLogKind =
  // the store (RevenueCat)
  | 'purchase'
  | 'renewal'
  | 'one_time_purchase'
  | 'cancellation'
  | 'uncancellation'
  | 'refund'
  | 'refund_reversed'
  | 'billing_issue'
  | 'expiration'
  | 'product_change'
  | 'paused'
  | 'extended'
  | 'transfer'
  | 'temporary_grant'
  | 'store_other'
  // the coach's memberships
  | 'membership_created'
  | 'membership_renewed'
  | 'membership_updated'
  | 'membership_paused'
  | 'membership_resumed'
  | 'membership_cancelled'
  | 'membership_ended'
  | 'membership_deleted'
  // the client's access
  | 'premium_on'
  | 'premium_off'
  // the switch
  | 'enforcement_on'
  | 'enforcement_off';

export interface PremiumLogEntry {
  id: number;
  /** When it happened (the store's own time for its events). */
  at: string;
  /** null = the switch (everyone), or a purchase that belongs to no account.
   *  Not a foreign key: the client may be gone. */
  client_id: string | null;
  /** The name as it was then; erased with the account. */
  client_name: string | null;
  kind: PremiumLogKind;
  /** What is in it depends on the kind; the wording reads it with care. */
  data: Record<string, unknown>;
}

/* ---------------- Coach notices (the bell) ----------------
 * Mirrors supabase/migrations/20261024130000_coach_notifications.sql in the
 * mobile app repo. The database writes them; the panel reads them, marks them
 * read and words them (lib/notices.ts) from `kind` + `data`. */
export type CoachNotificationKind = 'day_completed' | 'inactive' | 'block_ending' | 'block_ended' | 'content_requested';

interface CoachNotificationBase {
  id: string;
  client_id: string;
  /** null = unread. */
  read_at: string | null;
  created_at: string;
  /** Embedded `profiles` row. */
  client: { display_name: string | null; email: string } | null;
}

export type CoachNotification = CoachNotificationBase &
  (
    | {
        kind: 'day_completed';
        data: { program_id: string; program_name: string; program_day_id: string; day_label: string; week: number; exercises: number };
      }
    | {
        kind: 'inactive';
        /** last_trained null = nothing logged since the block started. */
        data: { days: number; last_trained: string | null; program_id: string; program_name: string };
      }
    | { kind: 'block_ending'; data: { program_id: string; program_name: string; duration_weeks: number; end_date: string } }
    | { kind: 'block_ended'; data: { program_id: string; program_name: string; end_date: string } }
    | {
        kind: 'content_requested';
        /** `kind` = what was asked for; `note` = what the client wrote, if anything. */
        data: { kind: ContentRequestKind; request_id: string; note: string | null };
      }
  );
