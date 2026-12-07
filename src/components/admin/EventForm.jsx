import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, Lock, Upload, X } from 'lucide-react';
import { supabase } from '@/api/supabaseClient';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { DEFAULT_TZ, TIMEZONES, isoToZonedInput, slugify, zonedInputToIso } from '@/lib/events';

async function uploadCover(file) {
  const ext = file.name.split('.').pop();
  const fileName = `talleres/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
  const { error } = await supabase.storage.from('media').upload(fileName, file, { cacheControl: '31536000' });
  if (error) throw error;
  return supabase.storage.from('media').getPublicUrl(fileName).data.publicUrl;
}

function initialState(item, priv) {
  const tz = item?.timezone || DEFAULT_TZ;
  return {
    title: item?.title || '',
    slug: item?.slug || '',
    summary: item?.summary || '',
    description: item?.description || '',
    cover_image_url: item?.cover_image_url || '',
    timezone: tz,
    starts_at: isoToZonedInput(item?.starts_at, tz),
    ends_at: isoToZonedInput(item?.ends_at, tz),
    location_label: item?.location_label || 'En línea',
    capacity: item?.capacity ?? '',
    waitlist_enabled: item?.waitlist_enabled ?? true,
    registration_open: item?.registration_open ?? true,
    registration_closes_at: isoToZonedInput(item?.registration_closes_at, tz),
    published: item?.published ?? false,
    reminder_24h: item?.reminder_24h ?? true,
    reminder_1h: item?.reminder_1h ?? true,
    ask_institution: item?.ask_institution ?? true,
    ask_country: item?.ask_country ?? true,
    join_url: priv?.join_url || '',
    join_details: priv?.join_details || '',
  };
}

function Field({ label, hint, children, htmlFor }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Toggle({ id, label, hint, checked, onChange }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <div>
        <Label htmlFor={id} className="font-normal">{label}</Label>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

/** Create or edit a taller. `item` is the events row, `priv` its event_private row. */
export default function EventForm({ item, priv, onClose, onSaved }) {
  const queryClient = useQueryClient();
  const [f, setF] = useState(() => initialState(item, priv));
  const [slugTouched, setSlugTouched] = useState(!!item);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const set = (k) => (v) => setF(s => ({ ...s, [k]: v && v.target ? v.target.value : v }));

  const setTitle = (e) => {
    const title = e.target.value;
    setF(s => ({ ...s, title, slug: slugTouched ? s.slug : slugify(title) }));
  };

  const onCover = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadCover(file);
      setF(s => ({ ...s, cover_image_url: url }));
    } catch (err) {
      setError('No se pudo subir la imagen: ' + err.message);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const save = useMutation({
    mutationFn: async () => {
      const tz = f.timezone;
      const row = {
        title: f.title.trim(),
        slug: f.slug.trim(),
        summary: f.summary.trim() || null,
        description: f.description.trim() || null,
        cover_image_url: f.cover_image_url || null,
        timezone: tz,
        starts_at: zonedInputToIso(f.starts_at, tz),
        ends_at: zonedInputToIso(f.ends_at, tz),
        location_label: f.location_label.trim() || 'En línea',
        capacity: f.capacity === '' ? null : Number(f.capacity),
        waitlist_enabled: f.waitlist_enabled,
        registration_open: f.registration_open,
        registration_closes_at: zonedInputToIso(f.registration_closes_at, tz),
        published: f.published,
        reminder_24h: f.reminder_24h,
        reminder_1h: f.reminder_1h,
        ask_institution: f.ask_institution,
        ask_country: f.ask_country,
      };
      if (!row.title) throw new Error('Falta el título.');
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(row.slug)) throw new Error('La dirección (slug) solo puede tener minúsculas, números y guiones.');
      if (!row.starts_at) throw new Error('Falta la fecha y hora de inicio.');
      if (row.ends_at && row.ends_at <= row.starts_at) throw new Error('El término debe ser después del inicio.');
      if (row.capacity !== null && (!Number.isInteger(row.capacity) || row.capacity < 1)) throw new Error('Los cupos deben ser un número entero mayor que 0, o quedar vacíos.');

      let id = item?.id;
      if (id) {
        const { error: e1 } = await supabase.from('events').update(row).eq('id', id);
        if (e1) throw e1;
      } else {
        const { data, error: e1 } = await supabase.from('events').insert(row).select('id').single();
        if (e1) throw e1;
        id = data.id;
      }
      const { error: e2 } = await supabase.from('event_private').upsert({
        event_id: id,
        join_url: f.join_url.trim() || null,
        join_details: f.join_details.trim() || null,
      });
      if (e2) throw e2;
      return id;
    },
    onSuccess: (id) => {
      queryClient.invalidateQueries({ queryKey: ['admin-events'] });
      queryClient.invalidateQueries({ queryKey: ['admin-event', id] });
      queryClient.invalidateQueries({ queryKey: ['events'] });
      onSaved?.(id);
      onClose();
    },
    onError: (err) => {
      const msg = err?.code === '23505' ? 'Ya existe un taller con esa dirección (slug).' : err?.message;
      setError(msg || 'No se pudo guardar.');
    },
  });

  const submit = (e) => {
    e.preventDefault();
    setError('');
    save.mutate();
  };

  return (
    <form onSubmit={submit} className="bg-card rounded-xl border border-border p-6 mb-8 space-y-6">
      <div className="flex items-center justify-between">
        <h3 className="font-heading font-semibold text-lg text-primary">{item ? 'Editar taller' : 'Nuevo taller'}</h3>
        <Button type="button" variant="ghost" size="icon" onClick={onClose}><X className="w-4 h-4" /></Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Field label="Título" htmlFor="ev-title">
          <Input id="ev-title" value={f.title} onChange={setTitle} required />
        </Field>
        <Field label="Dirección" htmlFor="ev-slug" hint={`museobioacustico.org/talleres/${f.slug || '…'}`}>
          <Input id="ev-slug" value={f.slug} onChange={(e) => { setSlugTouched(true); set('slug')(e.target.value.toLowerCase()); }} required />
        </Field>
        <div className="md:col-span-2">
          <Field label="Resumen" htmlFor="ev-summary" hint="Una o dos líneas, para la lista de talleres.">
            <Input id="ev-summary" value={f.summary} onChange={set('summary')} maxLength={300} />
          </Field>
        </div>
        <div className="md:col-span-2">
          <Field label="Descripción" htmlFor="ev-desc" hint="Texto simple. Deja una línea en blanco entre párrafos.">
            <Textarea id="ev-desc" rows={8} value={f.description} onChange={set('description')} />
          </Field>
        </div>
        <div className="md:col-span-2">
          <Field label="Imagen de portada">
            <div className="flex items-center gap-3">
              {f.cover_image_url && <img src={f.cover_image_url} alt="" className="w-24 h-16 object-cover rounded-lg" />}
              <Button type="button" variant="outline" size="sm" asChild disabled={uploading}>
                <label className="cursor-pointer">
                  {uploading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Upload className="w-4 h-4 mr-2" />}
                  Subir imagen
                  <input type="file" accept="image/*" className="hidden" onChange={onCover} />
                </label>
              </Button>
              {f.cover_image_url && (
                <Button type="button" variant="ghost" size="sm" onClick={() => set('cover_image_url')('')}>Quitar</Button>
              )}
            </div>
          </Field>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <Field label="Zona horaria">
          <Select value={f.timezone} onValueChange={set('timezone')}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {TIMEZONES.map(z => <SelectItem key={z.value} value={z.value}>{z.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Inicio" htmlFor="ev-start" hint="Hora de la zona elegida.">
          <Input id="ev-start" type="datetime-local" value={f.starts_at} onChange={set('starts_at')} required />
        </Field>
        <Field label="Término" htmlFor="ev-end" hint="Opcional. Sin término se asumen 2 horas.">
          <Input id="ev-end" type="datetime-local" value={f.ends_at} onChange={set('ends_at')} />
        </Field>
        <Field label="Lugar" htmlFor="ev-loc" hint='Lo que ven los visitantes, p. ej. "En línea (Zoom)".'>
          <Input id="ev-loc" value={f.location_label} onChange={set('location_label')} />
        </Field>
        <Field label="Cupos" htmlFor="ev-cap" hint="Vacío = sin límite.">
          <Input id="ev-cap" type="number" min={1} step={1} value={f.capacity} onChange={set('capacity')} />
        </Field>
        <Field label="Cierre de inscripciones" htmlFor="ev-close" hint="Opcional. Sin fecha, se cierran al terminar el taller.">
          <Input id="ev-close" type="datetime-local" value={f.registration_closes_at} onChange={set('registration_closes_at')} />
        </Field>
      </div>

      <div className="rounded-lg border border-border p-4 bg-muted/30 space-y-4">
        <p className="flex items-center gap-2 text-sm font-medium text-primary">
          <Lock className="w-4 h-4" /> Acceso (privado: solo lo reciben las personas con cupo confirmado)
        </p>
        <Field label="Enlace de la reunión" htmlFor="ev-join" hint="Zoom, Meet, Jitsi… Puedes agregarlo después y enviarlo con el botón «Enviar enlace de acceso».">
          <Input id="ev-join" type="url" value={f.join_url} onChange={set('join_url')} placeholder="https://" />
        </Field>
        <Field label="Instrucciones de acceso" htmlFor="ev-joind" hint="ID de reunión, código, etc.">
          <Textarea id="ev-joind" rows={2} value={f.join_details} onChange={set('join_details')} />
        </Field>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10">
        <div className="divide-y divide-border">
          <Toggle id="ev-pub" label="Publicado" hint="Visible en /talleres." checked={f.published} onChange={set('published')} />
          <Toggle id="ev-open" label="Inscripciones abiertas" checked={f.registration_open} onChange={set('registration_open')} />
          <Toggle id="ev-wait" label="Lista de espera" hint="Al llenarse los cupos, se sigue recibiendo inscripciones en espera." checked={f.waitlist_enabled} onChange={set('waitlist_enabled')} />
          <Toggle id="ev-inst" label="Preguntar institución" checked={f.ask_institution} onChange={set('ask_institution')} />
          <Toggle id="ev-country" label="Preguntar país" checked={f.ask_country} onChange={set('ask_country')} />
        </div>
        <div className="divide-y divide-border">
          <p className="py-2 text-sm text-muted-foreground">Correos automáticos</p>
          <Toggle id="ev-r24" label="Recordatorio 24 horas antes" checked={f.reminder_24h} onChange={set('reminder_24h')} />
          <Toggle id="ev-r1" label="Recordatorio 1 hora antes" hint="Incluyen el enlace de acceso." checked={f.reminder_1h} onChange={set('reminder_1h')} />
          <p className="py-2 text-xs text-muted-foreground">
            La confirmación (o el aviso de lista de espera) se envía siempre al inscribirse, y el aviso de cupo liberado al pasar de la lista de espera.
          </p>
        </div>
      </div>

      {error && <div className="p-3 rounded-lg bg-destructive/10 text-destructive text-sm">{error}</div>}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
        <Button type="submit" className="bg-secondary hover:bg-secondary/90" disabled={save.isPending || uploading}>
          {save.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
          Guardar
        </Button>
      </div>
    </form>
  );
}
