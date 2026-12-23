/**
 * Premium access for the coach's lists: who has it and whether the switch is
 * on, from the server's own rule (coach_client_access() and get_my_access(),
 * supabase/migrations/20261123120000_premium_access.sql in the mobile app
 * repo). The coach may call both; a client may call neither list.
 */
import { supabase } from '@/lib/supabaseClient';
import { parseClientAccess, parseEnforced } from '@/lib/access';
import type { ClientAccess } from '@/types';

/** One answer per client, keyed by client id; `enforced` rides on every row.
 *
 *  Never throws: an answer the panel cannot get is `null`, and `null` means the
 *  old membership rules (nothing locked, the old «coached» rule), which is what
 *  the panel showed before Premium and what it shows while the switch is off.
 *  A failure here must not take the coach's lists down with it. */
export async function getClientAccess(): Promise<Map<string, ClientAccess> | null> {
  try {
    // get_my_access answers for the caller (the coach) and carries the switch:
    // coach_client_access() alone cannot say whether has_access = true means
    // «everyone, the switch is off» or «this client, the switch is on».
    const [rows, mine] = await Promise.all([supabase.rpc('coach_client_access'), supabase.rpc('get_my_access')]);
    if (rows.error) throw rows.error;
    if (mine.error) throw mine.error;
    return parseClientAccess(rows.data, parseEnforced(mine.data));
  } catch (e) {
    console.warn("The coach's access answer is unavailable; the old membership rules apply.", e);
    return null;
  }
}

/** Whether Premium is enforced (the switch); null when the server cannot be asked. */
export async function getPremiumEnforced(): Promise<boolean | null> {
  const { data, error } = await supabase.rpc('get_my_access');
  return error ? null : parseEnforced(data);
}
