import React, { useEffect, useState } from 'react';
import { Loader2, Send, FlaskConical } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';
import { callFunction, errorMessage } from '@/lib/events';

export const EMAIL_KINDS = {
  confirmation: {
    title: 'Reenviar confirmación',
    description: 'Cada persona recibe de nuevo su confirmación (con invitación de calendario) o su aviso de lista de espera, según su estado.',
    audiences: ['active', 'confirmed', 'waitlisted', 'selected'],
    defaultAudience: 'active',
  },
  reminder: {
    title: 'Enviar recordatorio ahora',
    description: 'Recordatorio con la fecha y el enlace de acceso. Solo a personas con cupo confirmado.',
    audiences: ['confirmed', 'selected'],
    defaultAudience: 'confirmed',
  },
  join_link: {
    title: 'Enviar enlace de acceso',
    description: 'El enlace de la reunión y sus instrucciones. Solo a personas con cupo confirmado.',
    audiences: ['confirmed', 'selected'],
    defaultAudience: 'confirmed',
  },
  custom: {
    title: 'Escribir a las personas inscritas',
    description: 'Un mensaje tuyo, con los datos del taller y el enlace a la inscripción de cada persona al final.',
    audiences: ['confirmed', 'waitlisted', 'active', 'attended', 'selected'],
    defaultAudience: 'confirmed',
  },
};

const AUDIENCE_LABELS = {
  confirmed: 'Cupo confirmado',
  waitlisted: 'Lista de espera',
  active: 'Confirmados y lista de espera',
  attended: 'Asistieron',
  selected: 'Seleccionados en la tabla',
};

const PLACEHOLDERS = '{nombre}, {nombre_completo}, {taller}, {fecha}, {enlace_acceso}, {mi_inscripcion}';

/**
 * One dialog for every manual email. `counts` maps an audience to how many people
 * it reaches, so the admin sees the number before sending.
 */
export default function SendEmailDialog({ kind, event, counts, selectedIds, onClose, onSent }) {
  const { toast } = useToast();
  const cfg = EMAIL_KINDS[kind];
  const [audience, setAudience] = useState(cfg?.defaultAudience);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!cfg) return;
    setAudience(selectedIds.length ? 'selected' : cfg.defaultAudience);
    setError('');
  }, [kind, cfg, selectedIds.length]);

  if (!cfg) return null;

  const audiences = cfg.audiences.filter(a => a !== 'selected' || selectedIds.length);
  const n = audience === 'selected' ? selectedIds.length : (counts[audience] ?? 0);
  const needsMessage = kind === 'custom';
  const valid = !needsMessage || (subject.trim() && body.trim());

  const run = async (test) => {
    setError('');
    setBusy(test ? 'test' : 'send');
    try {
      const res = await callFunction('events-admin', {
        action: 'send',
        event_id: event.id,
        kind,
        audience,
        registration_ids: audience === 'selected' ? selectedIds : undefined,
        subject: needsMessage ? subject : undefined,
        body: needsMessage ? body : undefined,
        test,
      });
      if (res.failed) {
        setError(`Enviados: ${res.sent}. Fallaron: ${res.failed}. ${res.errors?.join(' · ') || ''}`);
        onSent?.();
        return;
      }
      toast({
        title: test ? `Prueba enviada a ${res.to}` : `Enviados: ${res.sent}`,
        description: res.skipped ? `${res.skipped} omitidos (sin cupo confirmado).` : undefined,
      });
      onSent?.();
      if (!test) onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{cfg.title}</DialogTitle>
          <DialogDescription>{cfg.description}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Destinatarios</Label>
            <Select value={audience} onValueChange={setAudience}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {audiences.map(a => (
                  <SelectItem key={a} value={a}>
                    {AUDIENCE_LABELS[a]} ({a === 'selected' ? selectedIds.length : (counts[a] ?? 0)})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {kind === 'join_link' && !event.has_join_url && (
            <p className="text-sm p-3 rounded-lg bg-destructive/10 text-destructive">
              Este taller aún no tiene enlace de reunión: el correo dirá que se enviará más adelante. Agrégalo en «Editar».
            </p>
          )}

          {needsMessage && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="mail-subject">Asunto</Label>
                <Input id="mail-subject" value={subject} onChange={e => setSubject(e.target.value)} maxLength={200} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mail-body">Mensaje</Label>
                <Textarea id="mail-body" rows={8} value={body} onChange={e => setBody(e.target.value)} />
                <p className="text-xs text-muted-foreground">
                  Texto simple; una línea en blanco separa párrafos. Puedes usar {PLACEHOLDERS}.
                </p>
              </div>
            </>
          )}

          {error && <p className="text-sm p-3 rounded-lg bg-destructive/10 text-destructive">{error}</p>}
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button type="button" variant="outline" disabled={!!busy || !valid} onClick={() => run(true)}>
            {busy === 'test' ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <FlaskConical className="w-4 h-4 mr-2" />}
            Enviarme una prueba
          </Button>
          <Button
            type="button"
            className="bg-secondary hover:bg-secondary/90"
            disabled={!!busy || !valid || n === 0}
            onClick={() => run(false)}
          >
            {busy === 'send' ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Send className="w-4 h-4 mr-2" />}
            Enviar a {n} {n === 1 ? 'persona' : 'personas'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
