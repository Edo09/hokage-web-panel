/**
 * The requests clients make for a program or a nutrition plan («Solicitar
 * programa» in the app: content_requests, created only by request_content()).
 * The coach reads them all and can dismiss one; assigning the content closes
 * it on its own (a trigger). RLS: the coach reads and updates status,
 * resolved_at and resolved_by (migration 20261123130000 in the mobile app repo).
 */
import { supabase } from '@/lib/supabaseClient';
import type { ContentRequest } from '@/types';

const COLUMNS = 'id, user_id, kind, status, note, created_at, resolved_at';

/** Every client's pending requests, oldest first. */
export async function listPendingRequests(): Promise<ContentRequest[]> {
  const { data, error } = await supabase
    .from('content_requests')
    .select(COLUMNS)
    .eq('status', 'pending')
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []) as ContentRequest[];
}

/** One client's pending requests, oldest first. */
export async function listPendingRequestsFor(clientId: string): Promise<ContentRequest[]> {
  const { data, error } = await supabase
    .from('content_requests')
    .select(COLUMNS)
    .eq('user_id', clientId)
    .eq('status', 'pending')
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []) as ContentRequest[];
}

/** Dismisses a pending request. True when this call did it; false when it was
 *  no longer pending (the client's program was assigned, or another tab
 *  dismissed it): nothing changed, and that is not an error. */
export async function dismissRequest(id: string): Promise<boolean> {
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) throw new Error('No hay sesión activa.');
  const { data, error } = await supabase
    .from('content_requests')
    .update({ status: 'dismissed', resolved_at: new Date().toISOString(), resolved_by: auth.user.id })
    .eq('id', id)
    .eq('status', 'pending')
    .select('id');
  if (error) throw error;
  return (data ?? []).length > 0;
}
