/**
 * The coach's manual membership: the dates the renewal and «Dar acceso ahora»
 * write. Pure, so the confirmation dialog can say the date the save will use.
 */
const DAY = 86_400_000;

/** The local calendar date as `YYYY-MM-DD`, what the date columns store. */
export const toDateOnly = (d: Date): string => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/** Where a renewal lands: `days` after the later of now and the current end.
 *  The rule renewMembership has always applied (it reads `expires_at` with
 *  `new Date`, so a bare date counts from UTC midnight). */
export function renewedUntil(m: { expires_at: string | null } | null, now: Date, days = 30): Date {
  const end = m?.expires_at ? new Date(m.expires_at) : null;
  const base = end != null && end > now ? end : now;
  return new Date(base.getTime() + days * DAY);
}

/** «Dar acceso ahora»: an active membership that starts today and never ends. */
export function openEndedAccess(now: Date): { status: 'active'; started_at: string; expires_at: null } {
  return { status: 'active', started_at: toDateOnly(now), expires_at: null };
}

/** «Dar acceso ahora» once the account exists: runs `write` when it was asked
 *  for and says whether it worked. A failure is `false`, never a throw: the
 *  account is already created and its one-time password still has to be shown. */
export async function giveAccessNow(wanted: boolean, write: () => Promise<unknown>): Promise<boolean> {
  if (!wanted) return false;
  try {
    await write();
    return true;
  } catch {
    return false;
  }
}
