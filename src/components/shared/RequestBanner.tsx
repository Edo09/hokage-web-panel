import { useState } from 'react';
import { toast } from 'sonner';
import { Inbox } from 'lucide-react';
import type { ContentRequest, ContentRequestKind } from '@/types';
import { dismissRequest } from '@/services/requests';
import { pendingOf, requestDetail, requestWords } from '@/lib/requests';
import { fmtShort } from '@/lib/utils';
import { Button } from '@/components/ui/button';

/**
 * A client asked the coach for a program or a nutrition plan and nobody has
 * answered: on the client page's Programas or Nutrición tab, above the tools
 * that answer it. Assigning the content closes the request on its own (a
 * database trigger), so the banner leaves when the tab reloads; «Descartar»
 * closes it without answering. Shows nothing when there is none of this kind.
 */
export function RequestBanner({
  requests,
  kind,
  onChanged,
}: {
  requests: ContentRequest[];
  kind: ContentRequestKind;
  /** Called after a dismissal attempt, so the page reads the requests again. */
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const words = requestWords(kind);
  const mine = pendingOf(requests).filter((r) => r.kind === kind);
  if (!words || mine.length === 0) return null;

  const dismiss = async (r: ContentRequest) => {
    setBusy(r.id);
    try {
      const dismissed = await dismissRequest(r.id);
      if (dismissed) toast.success('Solicitud descartada');
      else toast.info('Esa solicitud ya estaba resuelta.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo descartar la solicitud');
    } finally {
      setBusy(null);
      onChanged();
    }
  };

  return (
    <div className="flex flex-col gap-2">
      {mine.map((r) => {
        const note = r.note?.trim();
        return (
          <div
            key={r.id}
            className="flex flex-wrap items-start gap-x-3 gap-y-2 rounded-xl border border-secondary/30 bg-secondary/10 px-4 py-3"
          >
            <span
              aria-hidden="true"
              className="flex h-9 w-9 flex-none items-center justify-center rounded-lg bg-secondary/15 text-secondary"
            >
              <Inbox className="h-4 w-4" strokeWidth={2} />
            </span>
            <div className="min-w-0 flex-1 basis-[200px]">
              <p className="text-sm font-semibold">
                {words.title} <span className="font-normal text-muted-foreground">· el {fmtShort(r.created_at)}</span>
              </p>
              <p className="mt-0.5 whitespace-pre-wrap break-words text-[13px] text-muted-foreground">
                {note ? `«${note}»` : requestDetail(r.note)}
              </p>
            </div>
            <Button variant="ghost" size="sm" disabled={busy === r.id} onClick={() => void dismiss(r)}>
              {busy === r.id ? 'Descartando…' : 'Descartar'}
            </Button>
          </div>
        );
      })}
    </div>
  );
}
