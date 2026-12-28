/**
 * Premium access, as the panel reads it. The server holds the rule
 * (coach_client_access(), supabase/migrations/20261123120000_premium_access.sql
 * and 20261228150000_premium_late_renewals.sql in the mobile app repo); this
 * only reads the answer, and keeps one promise:
 * while the switch is off (premium_settings.enforced = false) nothing looks or
 * counts differently. In that state the server says has_access = true for every
 * client, `source` is still the real one (null when a client has neither a
 * membership nor a subscription) and being_coached is the old membership rule,
 * so «locked» can only ever mean `enforced && !hasAccess`, never `source == null`.
 */
import type { AccessSource, ClientAccess, MembershipStatus } from '@/types';
import { fmtDate } from '@/lib/utils';

const SOURCES: readonly string[] = ['coach', 'subscription', 'membership'];

/** The rows of rpc('coach_client_access'), keyed by client id. A row the panel
 *  cannot read is skipped, so that client falls back to the old rules. */
export function parseClientAccess(rows: unknown, enforced: boolean): Map<string, ClientAccess> {
  const out = new Map<string, ClientAccess>();
  if (!Array.isArray(rows)) return out;
  for (const row of rows) {
    if (row == null || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    if (typeof r.client_id !== 'string') continue;
    if (typeof r.has_access !== 'boolean' || typeof r.being_coached !== 'boolean') continue;
    out.set(r.client_id, {
      enforced,
      hasAccess: r.has_access,
      source: typeof r.source === 'string' && SOURCES.includes(r.source) ? (r.source as AccessSource) : null,
      beingCoached: r.being_coached,
      endsAt: typeof r.access_ends_at === 'string' ? r.access_ends_at : null,
    });
  }
  return out;
}

/** rpc('get_my_access') answers for the caller, the coach included, and says
 *  whether the switch is on. Anything that is not exactly `enforced: true` is off. */
export function parseEnforced(answer: unknown): boolean {
  return answer != null && typeof answer === 'object' && (answer as { enforced?: unknown }).enforced === true;
}

type Access = ClientAccess | null | undefined;

/** «Sin acceso»: the switch is on and the client has none. Never true while it is off. */
export function isLocked(a: Access): boolean {
  return a != null && a.enforced && !a.hasAccess;
}

/** Whether the coach should chase this client's training. With an answer it is
 *  the server's being_coached; without one it is the rule the panel always had
 *  (the server's own, while the switch is off). */
export function isCoached(membership: { status: MembershipStatus } | null, a: Access): boolean {
  return a ? a.beingCoached : membership == null || membership.status === 'active';
}

/** The «Clientes activos» count: the active memberships while the switch is off
 *  (clients with no membership are not counted, as before), access once it is on. */
export function isActiveClient(c: { membership: { status: MembershipStatus } | null; access?: ClientAccess | null }): boolean {
  return c.access?.enforced ? c.access.hasAccess : c.membership?.status === 'active';
}

export type AccessSummary =
  | { kind: 'locked' }
  | { kind: 'granted'; source: 'subscription' | 'membership'; endsAt: string | null };

/** What the Membresía tab says about access. Null = nothing to say: the switch
 *  is off (everyone has access, which is no news), or there is no answer. */
export function accessSummary(a: Access): AccessSummary | null {
  if (a == null || !a.enforced) return null;
  if (!a.hasAccess) return { kind: 'locked' };
  if (a.source === 'subscription' || a.source === 'membership') {
    return { kind: 'granted', source: a.source, endsAt: a.endsAt };
  }
  return null;
}

/** The words for the Membresía tab's access line. */
export function describeAccess(s: AccessSummary, now: Date): { title: string; detail: string; tone: 'ok' | 'locked' } {
  if (s.kind === 'locked') {
    // The client page's header already says what they miss; this says why.
    return { title: 'Sin acceso', detail: 'Sin membresía vigente ni suscripción activa. Su historial sigue ahí.', tone: 'locked' };
  }
  const source = s.source === 'subscription' ? 'Por su suscripción' : 'Por su membresía';
  // `endsAt` is the first moment without access, which for a membership is the
  // start of the day after its last day (the server's coach_day_end): name the
  // day of the last moment WITH access, so the line agrees with the membership
  // card. An end that cannot be read is left out. One that has passed, with
  // access still there, is a renewal the store has not confirmed yet.
  const end = s.endsAt ? Date.parse(s.endsAt) : NaN;
  const until = Number.isNaN(end)
    ? 'sin fecha de fin'
    : s.source === 'subscription' && end <= now.getTime()
      ? 'la tienda aún no confirma la renovación'
      : `hasta el ${fmtDate(new Date(end - 1))}`;
  return { title: 'Con acceso', detail: `${source} · ${until}`, tone: 'ok' };
}
