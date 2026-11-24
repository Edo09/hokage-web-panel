import { useState } from 'react';
import { toast } from 'sonner';
import type { ClientWithMeta } from '@/types';
import { renewMembership } from '@/services/clients';
import { renewedUntil } from '@/lib/memberships';
import { fmtDate } from '@/lib/utils';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

/**
 * «Dar acceso» for a client who has none (the server says so once Premium is
 * enforced): the same 30-day renewal the Membresías page offers, asked first
 * because it changes what the client sees in the app.
 */
export function GrantAccessDialog({
  open,
  onOpenChange,
  client,
  onGranted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  client: ClientWithMeta;
  onGranted: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const firstName = (client.display_name ?? client.email).split(' ')[0];

  const grant = async () => {
    setBusy(true);
    try {
      const m = await renewMembership(client.id);
      onOpenChange(false);
      onGranted();
      toast.success(`${firstName} ya tiene acceso hasta ${fmtDate(m.expires_at)}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo dar acceso');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>¿Dar acceso a {firstName}?</AlertDialogTitle>
          <AlertDialogDescription>
            Su membresía queda activa hasta el {fmtDate(renewedUntil(client.membership, new Date()))}. Podrá ver su programa y
            su plan.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy}
            onClick={(e) => {
              // Stay open while it runs; grant() closes it on success.
              e.preventDefault();
              void grant();
            }}
          >
            {busy ? 'Dando acceso…' : 'Dar acceso'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
