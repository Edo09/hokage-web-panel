/**
 * How the bell words a coach notice: the same titles as the Dashboard's
 * attention list (lib/insights.ts), so a notice and its «Atención» row read
 * alike, and the client page tab that acts on it.
 */
import type { CoachNotification } from '@/types';
import type { AttentionTone } from '@/lib/insights';
import { requestDetail, requestWords } from '@/lib/requests';
import { fmtShort, relTime } from '@/lib/utils';

export interface NoticeView {
  tone: AttentionTone;
  title: string;
  detail: string;
  href: string;
}

export const noticeClientName = (n: CoachNotification): string =>
  n.client?.display_name ?? n.client?.email ?? 'Cliente';

export function describeNotice(n: CoachNotification): NoticeView {
  const page = (tab?: string) => `/clients/${n.client_id}${tab ? `?tab=${tab}` : ''}`;
  const generic = (): NoticeView => ({ tone: 'info', title: 'Novedad', detail: '', href: page() });
  switch (n.kind) {
    case 'day_completed':
      return {
        tone: 'success',
        title: 'Completó un día de entreno',
        detail: `${n.data.day_label} · semana ${n.data.week} · ${n.data.program_name}`,
        href: page('tracking'),
      };
    case 'inactive':
      return {
        tone: n.data.days >= 7 ? 'danger' : 'warning',
        title: `${n.data.days} días sin entrenar`,
        detail: n.data.last_trained
          ? `Último entreno el ${fmtShort(n.data.last_trained)} · ${n.data.program_name}`
          : `Sin entrenos desde que empezó ${n.data.program_name}`,
        href: page(),
      };
    case 'block_ending':
      return {
        tone: 'info',
        title: 'Termina su bloque esta semana',
        detail: `${n.data.program_name} · termina el ${fmtShort(n.data.end_date)}`,
        href: page('programs'),
      };
    case 'block_ended':
      return {
        tone: 'warning',
        title: 'Bloque terminado',
        detail: `${n.data.program_name} · acabó el ${fmtShort(n.data.end_date)}`,
        href: page('programs'),
      };
    case 'content_requested': {
      // A request kind this panel cannot word is a plain «Novedad», like any
      // kind it does not know.
      const words = requestWords(String(n.data?.kind));
      if (!words) return generic();
      return { tone: 'info', title: words.title, detail: requestDetail(n.data.note), href: page(words.tab) };
    }
    // The database can start writing a kind before this panel words it (the
    // app repo's migrations ship first): it still gets a row, never undefined.
    default:
      return generic();
  }
}

/** «Ahora», «hace 12 min», «hace 3 h» today; then «Ayer», «hace 4 d». */
export function noticeTime(createdAt: string): string {
  const mins = Math.floor((Date.now() - new Date(createdAt).getTime()) / 60_000);
  if (mins < 1) return 'Ahora';
  if (mins < 60) return `hace ${mins} min`;
  const day = relTime(createdAt);
  return day === 'Hoy' ? `hace ${Math.floor(mins / 60)} h` : day;
}

/** Whether a Realtime change to coach_notifications is news the page lists show
 *  too, not only the bell: a new request, which is the first row of the
 *  Dashboard's attention list, or a training day completed, which is that
 *  client's «Última actividad». Anything else the bell hears (a block ending, a
 *  notice marked read) changes nothing the lists show. */
export function noticeNeedsListRefresh(change: unknown): boolean {
  const c = change as { eventType?: unknown; new?: { kind?: unknown } | null } | null | undefined;
  const kind = c?.new?.kind;
  return c?.eventType === 'INSERT' && (kind === 'content_requested' || kind === 'day_completed');
}
