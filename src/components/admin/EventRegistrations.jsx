import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, BellRing, CalendarDays, ChevronDown, Download, ExternalLink, Link2, Loader2, Mail,
  MailCheck, Pencil, PenLine, UserX, Users,
} from 'lucide-react';
import { supabase } from '@/api/supabaseClient';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/components/ui/use-toast';
import SendEmailDialog from '@/components/admin/SendEmailDialog';
import {
  callFunction, csvDownload, errorMessage, eventIsOver, formatEventWhen,
} from '@/lib/events';

const STATUS = {
  confirmed: { label: 'Confirmado', variant: 'default', className: 'bg-secondary text-secondary-foreground' },
  waitlisted: { label: 'En espera', variant: 'outline', className: '' },
  cancelled: { label: 'Cancelado', variant: 'outline', className: 'text-muted-foreground' },
};

const KIND_LABELS = {
  confirmation: 'Confirmación',
  waitlisted: 'Lista de espera',
  promoted: 'Cupo liberado',
  reminder_24h: 'Recordatorio 24 h',
  reminder_1h: 'Recordatorio 1 h',
  reminder: 'Recordatorio',
  join_link: 'Enlace de acceso',
  cancelled: 'Cancelación',
  custom: 'Mensaje',
  test: 'Prueba',
};

const dateTime = (iso) => new Date(iso).toLocaleString('es-CL', {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function ReminderSwitch({ event, field, label, offsetMs }) {
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  const when = new Date(Date.parse(event.starts_at) - offsetMs);
  const past = when <= new Date();

  const toggle = async (v) => {
    setSaving(true);
    const { error } = await supabase.from('events').update({ [field]: v }).eq('id', event.id);
    setSaving(false);
    if (error) alert('No se pudo guardar: ' + error.message);
    queryClient.invalidateQueries({ queryKey: ['admin-event', event.id] });
    queryClient.invalidateQueries({ queryKey: ['admin-events'] });
  };

  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <div>
        <Label htmlFor={`sw-${field}`} className="font-normal">{label}</Label>
        <p className="text-xs text-muted-foreground">
          {past ? 'Momento ya pasado' : `${event[field] ? 'Se enviará' : 'Se enviaría'} ~${dateTime(when.toISOString())}`}
        </p>
      </div>
      <Switch id={`sw-${field}`} checked={event[field]} disabled={saving} onCheckedChange={toggle} />
    </div>
  );
}

export default function EventRegistrations({ eventId, onBack, onEdit }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [selected, setSelected] = useState(new Set());
  const [dialog, setDialog] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [notifyCancel, setNotifyCancel] = useState(true);
  const [busy, setBusy] = useState(null);
  const [showLog, setShowLog] = useState(false);

  const { data: event } = useQuery({
    queryKey: ['admin-event', eventId],
    queryFn: async () => {
      const { data, error } = await supabase.from('events').select('*, event_private(join_url, join_details)').eq('id', eventId).single();
      if (error) throw error;
      const priv = Array.isArray(data.event_private) ? data.event_private[0] : data.event_private;
      return { ...data, priv, has_join_url: !!priv?.join_url };
    },
  });

  const { data: regs = [], isLoading } = useQuery({
    queryKey: ['admin-registrations', eventId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('event_registrations')
        .select('id, name, email, institution, country, status, attended, created_at, confirmation_sent_at')
        .eq('event_id', eventId)
        .order('created_at');
      if (error) throw error;
      return data || [];
    },
  });

  const { data: log = [] } = useQuery({
    queryKey: ['admin-event-emails', eventId],
    queryFn: async () => {
      const { data } = await supabase
        .from('event_emails')
        .select('id, kind, recipient, subject, status, error, created_at')
        .eq('event_id', eventId)
        .order('created_at', { ascending: false })
        .limit(200);
      return data || [];
    },
  });

  const counts = useMemo(() => {
    const c = { confirmed: 0, waitlisted: 0, cancelled: 0, attended: 0 };
    for (const r of regs) {
      c[r.status]++;
      if (r.attended && r.status !== 'cancelled') c.attended++;
    }
    c.active = c.confirmed + c.waitlisted;
    return c;
  }, [regs]);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['admin-registrations', eventId] });
    queryClient.invalidateQueries({ queryKey: ['admin-event-emails', eventId] });
    queryClient.invalidateQueries({ queryKey: ['admin-events'] });
    queryClient.invalidateQueries({ queryKey: ['event-availability', eventId] });
  };

  if (!event) {
    return (
      <div className="flex justify-center py-12">
        <div className="w-6 h-6 border-2 border-secondary/30 border-t-secondary rounded-full animate-spin" />
      </div>
    );
  }

  const spotsLeft = event.capacity == null ? Infinity : event.capacity - counts.confirmed;
  const canPromote = counts.waitlisted > 0 && spotsLeft > 0;
  const over = eventIsOver(event);
  const selectedIds = [...selected].filter(id => regs.some(r => r.id === id && r.status !== 'cancelled'));
  const failedCount = log.filter(l => l.status === 'failed').length;

  const toggleSel = (id, on) => setSelected(s => {
    const n = new Set(s);
    if (on) n.add(id); else n.delete(id);
    return n;
  });
  const visible = regs.filter(r => r.status !== 'cancelled');
  const allSelected = visible.length > 0 && visible.every(r => selected.has(r.id));

  const setAttended = async (reg, v) => {
    queryClient.setQueryData(['admin-registrations', eventId], (old) => old?.map(r => r.id === reg.id ? { ...r, attended: v } : r));
    const { error } = await supabase.from('event_registrations').update({ attended: v }).eq('id', reg.id);
    if (error) {
      toast({ title: 'No se pudo guardar la asistencia', description: error.message, variant: 'destructive' });
      refresh();
    }
  };

  const resendOne = async (reg) => {
    setBusy(reg.id);
    try {
      const res = await callFunction('events-admin', {
        action: 'send', event_id: eventId, kind: 'confirmation', audience: 'selected', registration_ids: [reg.id],
      });
      toast(res.failed
        ? { title: 'No se pudo enviar', description: res.errors?.join(' · '), variant: 'destructive' }
        : { title: `Confirmación reenviada a ${reg.email}` });
      refresh();
    } catch (err) {
      toast({ title: 'No se pudo enviar', description: errorMessage(err), variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  };

  const promote = async () => {
    setBusy('promote');
    try {
      const res = await callFunction('events-admin', { action: 'promote', event_id: eventId });
      toast({ title: res.promoted ? `${res.promoted} persona(s) pasaron de la lista de espera` : 'No había cupos libres' });
      refresh();
    } catch (err) {
      toast({ title: 'Error', description: errorMessage(err), variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  };

  const doCancel = async () => {
    const reg = cancelTarget;
    setBusy('cancel');
    try {
      const res = await callFunction('events-admin', { action: 'cancel', registration_id: reg.id, notify: notifyCancel });
      toast({
        title: `Inscripción de ${reg.name} cancelada`,
        description: res.promoted ? `${res.promoted} persona(s) pasaron de la lista de espera.` : undefined,
      });
      setCancelTarget(null);
      refresh();
    } catch (err) {
      toast({ title: 'Error', description: errorMessage(err), variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  };

  const exportCsv = () => {
    csvDownload(`${event.slug}-inscripciones.csv`, [
      ['nombre', 'email', 'institucion', 'pais', 'estado', 'asistio', 'inscrito'],
      ...regs.map(r => [r.name, r.email, r.institution, r.country, r.status, r.attended ? 'si' : 'no', r.created_at]),
    ]);
  };

  return (
    <div>
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-primary mb-4">
        <ArrowLeft className="w-4 h-4" /> Todos los talleres
      </button>

      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h2 className="text-2xl font-display font-bold text-primary">{event.title}</h2>
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground mt-1">
            <CalendarDays className="w-4 h-4" /> {formatEventWhen(event)}
          </p>
          <div className="flex flex-wrap gap-2 mt-2">
            {event.published
              ? <Badge className="bg-secondary text-secondary-foreground">Publicado</Badge>
              : <Badge variant="outline">Borrador</Badge>}
            {!event.registration_open && <Badge variant="outline">Inscripciones cerradas</Badge>}
            {!event.has_join_url && <Badge variant="outline" className="text-destructive border-destructive/40">Sin enlace de reunión</Badge>}
          </div>
        </div>
        <div className="flex gap-2">
          {event.published && (
            <Button variant="outline" size="sm" asChild>
              <a href={`/talleres/${event.slug}`} target="_blank" rel="noopener noreferrer"><ExternalLink className="w-4 h-4 mr-2" />Ver página</a>
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={onEdit}><Pencil className="w-4 h-4 mr-2" />Editar</Button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        {[
          ['Confirmados', `${counts.confirmed}${event.capacity ? ` / ${event.capacity}` : ''}`],
          ['Lista de espera', counts.waitlisted],
          ['Cancelados', counts.cancelled],
          ['Asistieron', counts.attended],
        ].map(([k, v]) => (
          <div key={k} className="bg-card rounded-xl border border-border p-4">
            <p className="text-xs uppercase tracking-wider text-muted-foreground">{k}</p>
            <p className="text-2xl font-display font-bold text-primary">{v}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-6">
        <div className="bg-card rounded-xl border border-border p-4">
          <p className="text-sm font-medium text-primary mb-3">Enviar correos</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => setDialog('confirmation')}><MailCheck className="w-4 h-4 mr-2" />Reenviar confirmación</Button>
            <Button size="sm" variant="outline" disabled={over} onClick={() => setDialog('reminder')}><BellRing className="w-4 h-4 mr-2" />Enviar recordatorio</Button>
            <Button size="sm" variant="outline" disabled={over} onClick={() => setDialog('join_link')}><Link2 className="w-4 h-4 mr-2" />Enviar enlace de acceso</Button>
            <Button size="sm" variant="outline" onClick={() => setDialog('custom')}><PenLine className="w-4 h-4 mr-2" />Escribir mensaje</Button>
          </div>
          <p className="text-xs text-muted-foreground mt-3">
            Cada botón deja enviarte una prueba antes. {selectedIds.length > 0 && `${selectedIds.length} seleccionado(s) en la tabla.`}
          </p>
        </div>

        <div className="bg-card rounded-xl border border-border p-4">
          <p className="text-sm font-medium text-primary mb-1">Correos automáticos</p>
          <p className="text-xs text-muted-foreground mb-2">
            Siempre: confirmación o aviso de lista de espera al inscribirse, aviso al liberarse un cupo, y aviso al cancelar.
          </p>
          <ReminderSwitch event={event} field="reminder_24h" label="Recordatorio 24 horas antes" offsetMs={24 * 3600e3} />
          <ReminderSwitch event={event} field="reminder_1h" label="Recordatorio 1 hora antes" offsetMs={3600e3} />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <h3 className="flex items-center gap-2 font-heading font-semibold text-primary">
          <Users className="w-4 h-4" /> Inscripciones ({regs.length})
        </h3>
        <div className="flex flex-wrap gap-2">
          {canPromote && (
            <Button size="sm" onClick={promote} disabled={busy === 'promote'} className="bg-secondary hover:bg-secondary/90">
              {busy === 'promote' && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Pasar {Math.min(counts.waitlisted, spotsLeft)} de la lista de espera
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={exportCsv} disabled={!regs.length}><Download className="w-4 h-4 mr-2" />CSV</Button>
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-12">
          <div className="w-6 h-6 border-2 border-secondary/30 border-t-secondary rounded-full animate-spin" />
        </div>
      ) : regs.length === 0 ? (
        <p className="text-sm text-muted-foreground bg-card rounded-xl border border-border p-6">Aún no hay inscripciones.</p>
      ) : (
        <div className="bg-card rounded-xl border border-border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/50 text-left">
                  <th className="p-3 w-10">
                    <Checkbox
                      checked={allSelected}
                      onCheckedChange={(v) => setSelected(v ? new Set(visible.map(r => r.id)) : new Set())}
                      aria-label="Seleccionar todos"
                    />
                  </th>
                  <th className="p-3 font-heading text-xs uppercase tracking-wider text-muted-foreground">Persona</th>
                  <th className="p-3 font-heading text-xs uppercase tracking-wider text-muted-foreground hidden md:table-cell">Institución · País</th>
                  <th className="p-3 font-heading text-xs uppercase tracking-wider text-muted-foreground">Estado</th>
                  <th className="p-3 font-heading text-xs uppercase tracking-wider text-muted-foreground hidden sm:table-cell">Inscrito</th>
                  <th className="p-3 font-heading text-xs uppercase tracking-wider text-muted-foreground text-center">Asistió</th>
                  <th className="p-3 w-24" />
                </tr>
              </thead>
              <tbody>
                {regs.map(r => {
                  const st = STATUS[r.status];
                  const cancelled = r.status === 'cancelled';
                  return (
                    <tr key={r.id} className={`border-b border-border/50 ${cancelled ? 'opacity-60' : 'hover:bg-muted/30'}`}>
                      <td className="p-3">
                        {!cancelled && (
                          <Checkbox checked={selected.has(r.id)} onCheckedChange={(v) => toggleSel(r.id, !!v)} aria-label={`Seleccionar a ${r.name}`} />
                        )}
                      </td>
                      <td className="p-3">
                        <p className="font-medium text-primary">{r.name}</p>
                        <p className="text-xs text-muted-foreground">{r.email}</p>
                      </td>
                      <td className="p-3 hidden md:table-cell text-muted-foreground">
                        {[r.institution, r.country].filter(Boolean).join(' · ') || '—'}
                      </td>
                      <td className="p-3">
                        <Badge variant={st.variant} className={`text-xs ${st.className}`}>{st.label}</Badge>
                        {!cancelled && !r.confirmation_sent_at && (
                          <p className="text-[11px] text-destructive mt-1">Correo no enviado</p>
                        )}
                      </td>
                      <td className="p-3 hidden sm:table-cell text-muted-foreground whitespace-nowrap">{dateTime(r.created_at)}</td>
                      <td className="p-3 text-center">
                        <Checkbox checked={r.attended} disabled={cancelled} onCheckedChange={(v) => setAttended(r, !!v)} aria-label="Asistió" />
                      </td>
                      <td className="p-3 text-right whitespace-nowrap">
                        {!cancelled && (
                          <>
                            <Button variant="ghost" size="icon" className="h-8 w-8" title="Reenviar confirmación" disabled={busy === r.id} onClick={() => resendOne(r)}>
                              {busy === r.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />}
                            </Button>
                            <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" title="Cancelar inscripción" onClick={() => { setNotifyCancel(true); setCancelTarget(r); }}>
                              <UserX className="w-3.5 h-3.5" />
                            </Button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="mt-8">
        <button type="button" onClick={() => setShowLog(v => !v)} className="flex items-center gap-2 font-heading font-semibold text-primary">
          <ChevronDown className={`w-4 h-4 transition-transform ${showLog ? '' : '-rotate-90'}`} />
          Correos enviados ({log.length})
          {failedCount > 0 && <Badge variant="outline" className="text-destructive border-destructive/40">{failedCount} fallido(s)</Badge>}
        </button>
        {showLog && (
          <div className="bg-card rounded-xl border border-border overflow-hidden mt-3">
            {log.length === 0 ? (
              <p className="text-sm text-muted-foreground p-4">Aún no se ha enviado nada.</p>
            ) : (
              <div className="overflow-x-auto max-h-96">
                <table className="w-full text-sm">
                  <tbody>
                    {log.map(l => (
                      <tr key={l.id} className="border-b border-border/50">
                        <td className="p-2.5 text-muted-foreground whitespace-nowrap">{dateTime(l.created_at)}</td>
                        <td className="p-2.5 whitespace-nowrap">{KIND_LABELS[l.kind] || l.kind}</td>
                        <td className="p-2.5">{l.recipient}</td>
                        <td className="p-2.5">
                          {l.status === 'sent'
                            ? <span className="text-secondary">Enviado</span>
                            : <span className="text-destructive" title={l.error || ''}>Falló{l.error ? `: ${l.error}` : ''}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {dialog && (
        <SendEmailDialog
          kind={dialog}
          event={event}
          counts={counts}
          selectedIds={selectedIds}
          onClose={() => setDialog(null)}
          onSent={refresh}
        />
      )}

      <AlertDialog open={!!cancelTarget} onOpenChange={(o) => { if (!o) setCancelTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Cancelar la inscripción de {cancelTarget?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {cancelTarget?.status === 'confirmed'
                ? 'Su cupo pasará automáticamente a la siguiente persona en la lista de espera, si hay alguna.'
                : 'Saldrá de la lista de espera.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex items-center gap-2">
            <Checkbox id="notify-cancel" checked={notifyCancel} onCheckedChange={(v) => setNotifyCancel(!!v)} />
            <Label htmlFor="notify-cancel" className="font-normal">Avisarle por correo</Label>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy === 'cancel'}>Volver</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={busy === 'cancel'}
              onClick={(e) => { e.preventDefault(); doCancel(); }}
            >
              {busy === 'cancel' ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Cancelar inscripción'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
