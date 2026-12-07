import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CalendarDays, CalendarPlus, CheckCircle, Clock, Loader2, MapPin, Users } from 'lucide-react';
import { supabase } from '@/api/supabaseClient';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import Turnstile, { turnstileEnabled } from '@/components/events/Turnstile';
import {
  PUBLIC_EVENT_COLUMNS, callFunction, downloadIcs, errorMessage, formatEventWhen,
  paragraphs, registrationState, useAvailability, visitorTimeZone,
} from '@/lib/events';

function Done({ event, result }) {
  const confirmed = result.status === 'confirmed';
  return (
    <div className="text-center py-4">
      <CheckCircle className="w-10 h-10 text-secondary mx-auto mb-3" aria-hidden="true" />
      <h3 className="font-heading font-semibold text-lg text-primary mb-2">
        {result.existing
          ? 'Ya estabas inscrito/a'
          : confirmed ? '¡Listo, tu cupo está confirmado!' : 'Quedaste en la lista de espera'}
      </h3>
      <p className="text-sm text-muted-foreground mb-5">
        {result.existing
          ? 'Te enviamos de nuevo el correo con los detalles de tu inscripción.'
          : confirmed
            ? 'Te enviamos un correo con los detalles. El enlace para entrar al taller llegará a ese correo.'
            : 'Si se libera un cupo, tu inscripción se confirmará automáticamente y te avisaremos por correo.'}
        {' '}Si no lo ves en unos minutos, revisa la carpeta de spam.
      </p>
      {confirmed && (
        <Button variant="outline" onClick={() => downloadIcs(event)}>
          <CalendarPlus className="w-4 h-4 mr-2" /> Agregar al calendario
        </Button>
      )}
    </div>
  );
}

function RegistrationForm({ event, state }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ name: '', email: '', institution: '', country: '', website: '' });
  const [consent, setConsent] = useState(false);
  const [captcha, setCaptcha] = useState('');
  const [captchaReset, setCaptchaReset] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);

  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));

  if (result) return <Done event={event} result={result} />;

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!consent) {
      setError(errorMessage({ code: 'consent_required' }));
      return;
    }
    if (turnstileEnabled && !captcha) {
      setError('Espera a que termine la verificación de seguridad.');
      return;
    }
    setLoading(true);
    try {
      const data = await callFunction('register', {
        event_id: event.id,
        ...form,
        consent: true,
        captcha,
      });
      setResult(data);
      queryClient.invalidateQueries({ queryKey: ['event-availability', event.id] });
    } catch (err) {
      setError(errorMessage(err));
      setCaptchaReset(n => n + 1);
      if (err.code === 'event_full' || err.code === 'registration_closed') {
        queryClient.invalidateQueries({ queryKey: ['event-availability', event.id] });
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      {state.key === 'waitlist' && (
        <p className="p-3 rounded-lg bg-muted text-sm text-foreground">
          Los cupos se agotaron. Si te inscribes, quedarás en la lista de espera y te avisaremos si se libera un cupo.
        </p>
      )}
      {error && (
        <div className="p-3 rounded-lg bg-destructive/10 text-destructive text-sm" role="alert">{error}</div>
      )}

      <div className="space-y-2">
        <Label htmlFor="reg-name">Nombre y apellido</Label>
        <Input id="reg-name" autoComplete="name" value={form.name} onChange={set('name')} maxLength={200} required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="reg-email">Email</Label>
        <Input id="reg-email" type="email" autoComplete="email" value={form.email} onChange={set('email')} maxLength={320} required />
      </div>
      {event.ask_institution && (
        <div className="space-y-2">
          <Label htmlFor="reg-inst">Institución u organización <span className="text-muted-foreground font-normal">(opcional)</span></Label>
          <Input id="reg-inst" autoComplete="organization" value={form.institution} onChange={set('institution')} maxLength={200} />
        </div>
      )}
      {event.ask_country && (
        <div className="space-y-2">
          <Label htmlFor="reg-country">País <span className="text-muted-foreground font-normal">(opcional)</span></Label>
          <Input id="reg-country" autoComplete="country-name" value={form.country} onChange={set('country')} maxLength={100} />
        </div>
      )}

      {/* Honeypot: hidden from people, filled in by bots. */}
      <div className="absolute -left-[9999px] w-px h-px overflow-hidden" aria-hidden="true">
        <label htmlFor="reg-website">Sitio web</label>
        <input id="reg-website" tabIndex={-1} autoComplete="off" value={form.website} onChange={set('website')} />
      </div>

      <div className="flex items-start gap-3">
        <Checkbox id="reg-consent" checked={consent} onCheckedChange={(v) => setConsent(v === true)} className="mt-0.5" />
        <Label htmlFor="reg-consent" className="text-sm font-normal leading-snug text-muted-foreground">
          Acepto que el Museo Bioacústico use estos datos solo para gestionar mi inscripción en este taller
          (confirmación, recordatorios, enlace de acceso y certificado, si corresponde). Puedo cancelar mi inscripción
          o pedir que se eliminen mis datos escribiendo a contacto@museobioacustico.org.
        </Label>
      </div>

      <Turnstile onToken={setCaptcha} resetKey={captchaReset} />

      <Button type="submit" className="w-full h-12 font-medium bg-secondary hover:bg-secondary/90" disabled={loading}>
        {loading
          ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Enviando…</>
          : state.key === 'waitlist' ? 'Unirme a la lista de espera' : 'Inscribirme'}
      </Button>
    </form>
  );
}

export default function EventDetail() {
  const { slug } = useParams();

  const { data: event, isLoading } = useQuery({
    queryKey: ['event', slug],
    queryFn: async () => {
      const { data } = await supabase
        .from('events')
        .select(PUBLIC_EVENT_COLUMNS)
        .eq('slug', slug)
        .eq('published', true)
        .maybeSingle();
      return data;
    },
  });
  const { data: availability } = useAvailability(event?.id);

  if (isLoading) {
    return (
      <div className="flex justify-center py-24">
        <div className="w-6 h-6 border-2 border-secondary/30 border-t-secondary rounded-full animate-spin" />
      </div>
    );
  }

  if (!event) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-24 text-center">
        <h1 className="font-display font-bold text-2xl text-primary mb-3">Taller no encontrado</h1>
        <Link to="/talleres" className="text-secondary hover:underline">Ver todos los talleres</Link>
      </div>
    );
  }

  const state = registrationState(event, availability);
  const tz = visitorTimeZone();
  const localWhen = tz && tz !== event.timezone ? formatEventWhen(event, { timeZone: tz }) : null;
  const canRegister = state.key === 'open' || state.key === 'waitlist';

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <Link to="/talleres" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-primary mb-6">
        <ArrowLeft className="w-4 h-4" /> Talleres
      </Link>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-10">
        <article className="lg:col-span-3">
          {event.cover_image_url && (
            <img src={event.cover_image_url} alt="" className="w-full max-h-80 object-cover rounded-xl mb-6" />
          )}
          <h1 className="font-display font-bold text-3xl text-primary leading-tight mb-4">{event.title}</h1>

          <div className="space-y-2 mb-6 text-sm">
            <p className="flex items-start gap-2 text-foreground">
              <CalendarDays className="w-4 h-4 mt-0.5 shrink-0 text-secondary" aria-hidden="true" />
              <span>
                {formatEventWhen(event)}
                {localWhen && <span className="block text-muted-foreground">En tu zona horaria: {localWhen}</span>}
              </span>
            </p>
            <p className="flex items-center gap-2 text-foreground">
              <MapPin className="w-4 h-4 shrink-0 text-secondary" aria-hidden="true" />
              {event.location_label}
            </p>
            {availability?.capacity != null && state.key !== 'over' && (
              <p className="flex items-center gap-2 text-foreground">
                <Users className="w-4 h-4 shrink-0 text-secondary" aria-hidden="true" />
                {availability.spots_left > 0
                  ? `${availability.spots_left} de ${availability.capacity} cupos disponibles`
                  : `Cupos agotados (${availability.capacity})`}
              </p>
            )}
            {event.registration_closes_at && state.key === 'open' && (
              <p className="flex items-center gap-2 text-muted-foreground">
                <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
                Inscripciones hasta: {formatEventWhen({ ...event, starts_at: event.registration_closes_at, ends_at: null })}
              </p>
            )}
          </div>

          {event.summary && <p className="text-lg text-foreground/90 mb-4">{event.summary}</p>}
          <div className="space-y-4 text-foreground/80 leading-relaxed">
            {paragraphs(event.description).map((p, i) => (
              <p key={i} className="whitespace-pre-line">{p}</p>
            ))}
          </div>
        </article>

        <aside className="lg:col-span-2">
          <div className="bg-card rounded-2xl border border-border p-6 lg:sticky lg:top-24">
            <h2 className="font-heading font-semibold text-lg text-primary mb-1">Inscripción</h2>
            <p className="text-sm text-muted-foreground mb-5">Gratuita. {state.label}.</p>
            {canRegister ? (
              <RegistrationForm event={event} state={state} />
            ) : (
              <p className="text-sm text-foreground">
                {state.key === 'over' && 'Este taller ya se realizó.'}
                {state.key === 'closed' && 'Las inscripciones para este taller están cerradas.'}
                {state.key === 'full' && 'Los cupos de este taller se agotaron.'}
                {' '}Si tienes preguntas, escríbenos a contacto@museobioacustico.org.
              </p>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
