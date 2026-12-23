/**
 * The payments history (premium_log), newest first. The database writes it
 * from triggers and nobody can edit it: see
 * supabase/migrations/20261223120000_premium_log.sql in the mobile app repo.
 * RLS: only the coach (is_coach()) reads it.
 */
import { supabase } from '@/lib/supabaseClient';
import type { PremiumLogEntry, PremiumLogKind } from '@/types';

export async function listPaymentLog(opts: {
  /** null = every kind. */
  kinds: PremiumLogKind[] | null;
  /** Only this client's rows. */
  clientId?: string;
  from: number;
  count: number;
}): Promise<PremiumLogEntry[]> {
  let query = supabase.from('premium_log').select('id, at, client_id, client_name, kind, data');
  if (opts.kinds) query = query.in('kind', opts.kinds);
  if (opts.clientId) query = query.eq('client_id', opts.clientId);
  const { data, error } = await query
    .order('at', { ascending: false })
    .order('id', { ascending: false })
    .range(opts.from, opts.from + opts.count - 1);
  if (error) throw error;
  return (data ?? []) as PremiumLogEntry[];
}
