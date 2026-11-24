/**
 * What a client's request for a program or a nutrition plan is called, and how
 * the coach finds it: one set of words for the bell, the Dashboard's attention
 * list and the client page, so they read alike.
 */
import type { ContentRequest } from '@/types';

export interface RequestWords {
  /** «Solicitó un programa»: what the client did. */
  title: string;
  /** «Crear programa»: the one action that answers it. */
  action: string;
  /** The client page tab where the coach answers it (`?tab=`). */
  tab: 'programs' | 'nutrition';
}

/** Null for a kind this panel does not know, so a newer one is never mislabeled. */
export function requestWords(kind: string): RequestWords | null {
  switch (kind) {
    case 'program':
      return { title: 'Solicitó un programa', action: 'Crear programa', tab: 'programs' };
    case 'nutrition_plan':
      return { title: 'Solicitó un plan de nutrición', action: 'Crear plan', tab: 'nutrition' };
    default:
      return null;
  }
}

/** The note the client left, or «Sin nota». */
export function requestDetail(note: string | null | undefined): string {
  const text = note?.trim();
  return text ? text : 'Sin nota';
}

const age = (r: ContentRequest): number => Date.parse(r.created_at) || 0;

/** The requests still waiting for the coach, oldest first. Leaves its input alone. */
export function pendingOf(requests: readonly ContentRequest[]): ContentRequest[] {
  return requests.filter((r) => r.status === 'pending').sort((a, b) => age(a) - age(b));
}

/** Pending requests by client, oldest first within each. */
export function groupPendingByClient(rows: readonly ContentRequest[]): Map<string, ContentRequest[]> {
  const out = new Map<string, ContentRequest[]>();
  for (const r of pendingOf(rows)) {
    const list = out.get(r.user_id);
    if (list) list.push(r);
    else out.set(r.user_id, [r]);
  }
  return out;
}

export type RequestFilter = 'all' | 'requests';

/** The clients with a request still pending (the «Solicitud» filter of the
 *  clients list), or everyone. */
export function requestFilter<T extends { pendingRequests: readonly ContentRequest[] }>(
  clients: readonly T[],
  filter: RequestFilter,
): T[] {
  return filter === 'requests' ? clients.filter((c) => pendingOf(c.pendingRequests).length > 0) : [...clients];
}

/** Whether the clients list shows its filter chips. With nobody waiting there
 *  is nothing to filter, so the list looks as it always did; the way back
 *  stays while the filter is open, even after the last request is answered. */
export function showRequestChip(pendingClients: number, filter: RequestFilter): boolean {
  return pendingClients > 0 || filter === 'requests';
}

/** What a client's pending requests ask for, as one phrase («Solicitó un
 *  programa y un plan de nutrición»); empty when none is pending. */
export function requestsSummary(requests: readonly ContentRequest[]): string {
  const kinds = new Set(pendingOf(requests).map((r) => r.kind));
  const parts: string[] = [];
  if (kinds.has('program')) parts.push('un programa');
  if (kinds.has('nutrition_plan')) parts.push('un plan de nutrición');
  return parts.length > 0 ? `Solicitó ${parts.join(' y ')}` : '';
}
