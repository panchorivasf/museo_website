import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, CalendarPlus, ExternalLink, Loader2, MapPin, Ticket } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { callFunction, downloadIcs, errorMessage, eventIsOver, formatEventWhen } from '@/lib/events';

const STATUS = {
  confirmed: { label: 'Cupo confirmado', className: 'bg-secondary text-secondary-foreground' },
  waitlisted: { label: 'En lista de espera', className: '' },
  cancelled: { label: 'Cancelada', className: '' },
};

/**
 * The registrant's own page, reached only from the link in their emails. The
 * token in the URL is the only key to it, so the page is kept out of search
 * engines and never links to other registrations.
 */
export default function MyRegistration() {
  const { token } = useParams();
  const queryClient = useQueryClient();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState('');

  // Private page: keep it out of search engines.
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);

  const { data, isLoading, error } = useQuery({
    queryKey: ['my-registration', token],
    queryFn: () => callFunction('registration', { token }),
    retry: false,
  });

  const cancel = async () => {
    setCancelling(true);
    setCancelError('');
    try {
      const next = await callFunction('registration', { token, action: 'cancel' });
      queryClient.setQueryData(['my-registration', token], next);
      setConfirmOpen(false);
    } catch (err) {
      setCancelError(errorMessage(err));
    } finally {
      setCancelling(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex justify-center py-24">
        <div className="w-6 h-6 border-2 border-secondary/30 border-t-secondary rounded-full animate-spin" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="max-w-xl mx-auto px-4 py-24 text-center">
        <h1 className="font-display font-bold text-2xl text-primary mb-3">Inscripción no encontrada</h1>
        <p className="text-muted-foreground mb-6">{errorMessage(error)}</p>
        <Link to="/talleres" className="text-secondary hover:underline">Ver los talleres</Link>
      </div>
    );
  }

  const { event, registration: reg, join } = data;
  const status = STATUS[reg.status] || STATUS.cancelled;
  const over = eventIsOver(event);
  const pageUrl = window.location.href;

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-12">
      <div className="flex items-center gap-3 mb-6">
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-primary">
          <Ticket className="w-6 h-6 text-primary-foreground" aria-hidden="true" />
        </div>
        <div>
          <p className="text-sm text-muted-foreground">Tu inscripción · {reg.name}</p>
          <Badge className={status.className} variant={reg.status === 'confirmed' ? 'default' : 'outline'}>{status.label}</Badge>
        </div>
      </div>

      <div className="bg-card rounded-2xl border border-border p-6 mb-6">
        <h1 className="font-display font-bold text-2xl text-primary leading-tight mb-3">{event.title}</h1>
        <p className="flex items-start gap-2 text-sm text-foreground mb-1.5">
          <CalendarDays className="w-4 h-4 mt-0.5 shrink-0 text-secondary" aria-hidden="true" />
          {formatEventWhen(event)}
        </p>
        <p className="flex items-center gap-2 text-sm text-foreground">
          <MapPin className="w-4 h-4 shrink-0 text-secondary" aria-hidden="true" />
          {event.location_label}
        </p>

        {reg.status === 'confirmed' && !over && (
          <div className="mt-6 pt-6 border-t border-border">
            {join?.url ? (
              <>
                <Button asChild className="bg-secondary hover:bg-secondary/90">
                  <a href={join.url} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="w-4 h-4 mr-2" /> Entrar al taller
                  </a>
                </Button>
                <p className="text-xs text-muted-foreground mt-2 break-all">{join.url}</p>
                {join.details && <p className="text-sm text-foreground mt-3 whitespace-pre-line">{join.details}</p>}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                El enlace de acceso aparecerá aquí y te llegará por correo antes del taller.
              </p>
            )}
            <Button variant="outline" className="mt-4" onClick={() => downloadIcs(event, { joinUrl: join?.url || undefined, pageUrl })}>
              <CalendarPlus className="w-4 h-4 mr-2" /> Agregar al calendario
            </Button>
          </div>
        )}

        {reg.status === 'waitlisted' && !over && (
          <p className="mt-6 pt-6 border-t border-border text-sm text-foreground">
            El taller está completo. Si se libera un cupo, tu inscripción se confirmará automáticamente y te avisaremos por correo.
          </p>
        )}

        {reg.status === 'cancelled' && !over && (
          <p className="mt-6 pt-6 border-t border-border text-sm text-foreground">
            Cancelaste esta inscripción. Si quieres volver a participar,{' '}
            <Link to={`/talleres/${event.slug}`} className="text-secondary hover:underline">inscríbete de nuevo</Link>{' '}
            mientras queden cupos.
          </p>
        )}

        {over && (
          <p className="mt-6 pt-6 border-t border-border text-sm text-muted-foreground">Este taller ya se realizó. ¡Gracias por tu interés!</p>
        )}
      </div>

      {reg.status !== 'cancelled' && !over && (
        <div className="text-sm text-muted-foreground">
          ¿No puedes participar?{' '}
          <button type="button" className="text-destructive hover:underline" onClick={() => setConfirmOpen(true)}>
            Cancelar mi inscripción
          </button>
        </div>
      )}

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Cancelar tu inscripción?</AlertDialogTitle>
            <AlertDialogDescription>
              {reg.status === 'confirmed'
                ? 'Tu cupo pasará a la siguiente persona en la lista de espera.'
                : 'Saldrás de la lista de espera.'}
              {' '}Podrás volver a inscribirte mientras queden cupos.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {cancelError && <p className="text-sm text-destructive">{cancelError}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={cancelling}>Volver</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={cancelling}
              onClick={(e) => { e.preventDefault(); cancel(); }}
            >
              {cancelling ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Sí, cancelar'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
