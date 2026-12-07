import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { CalendarDays, MapPin, ArrowRight } from 'lucide-react';
import { supabase } from '@/api/supabaseClient';
import { Badge } from '@/components/ui/badge';
import {
  PUBLIC_EVENT_COLUMNS, eventIsOver, formatEventWhen, registrationState, useAvailability,
} from '@/lib/events';

function EventCard({ event, past }) {
  const { data: availability } = useAvailability(event.id);
  const state = registrationState(event, availability);

  return (
    <Link
      to={`/talleres/${event.slug}`}
      className="group flex flex-col sm:flex-row rounded-xl overflow-hidden bg-card border border-border shadow-sm hover:shadow-md transition-shadow"
    >
      {event.cover_image_url && (
        <img
          src={event.cover_image_url}
          alt=""
          className={`w-full sm:w-56 h-44 sm:h-auto object-cover ${past ? 'grayscale-[40%]' : ''}`}
        />
      )}
      <div className="flex-1 p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <Badge
            variant={state.key === 'open' ? 'default' : 'outline'}
            className={state.key === 'open' ? 'bg-secondary text-secondary-foreground' : ''}
          >
            {state.label}
          </Badge>
          {!past && availability?.spots_left != null && availability.spots_left > 0 && availability.spots_left <= 10 && (
            <span className="text-xs text-muted-foreground">
              {availability.spots_left === 1 ? 'Queda 1 cupo' : `Quedan ${availability.spots_left} cupos`}
            </span>
          )}
        </div>
        <h2 className="font-heading font-semibold text-xl text-primary leading-tight group-hover:underline">
          {event.title}
        </h2>
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground mt-2">
          <CalendarDays className="w-4 h-4 shrink-0" aria-hidden="true" />
          {formatEventWhen(event)}
        </p>
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground mt-1">
          <MapPin className="w-4 h-4 shrink-0" aria-hidden="true" />
          {event.location_label}
        </p>
        {event.summary && <p className="text-sm text-foreground/80 mt-3">{event.summary}</p>}
        {!past && (
          <span className="inline-flex items-center gap-1 text-sm font-medium text-secondary mt-4">
            Ver e inscribirse <ArrowRight className="w-4 h-4" />
          </span>
        )}
      </div>
    </Link>
  );
}

export default function Events() {
  const { data: events = [], isLoading } = useQuery({
    queryKey: ['events'],
    queryFn: async () => {
      const { data } = await supabase
        .from('events')
        .select(PUBLIC_EVENT_COLUMNS)
        .eq('published', true)
        .order('starts_at', { ascending: true });
      return data || [];
    },
  });

  const upcoming = events.filter(e => !eventIsOver(e));
  const past = events.filter(e => eventIsOver(e)).reverse();

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <div className="mb-10">
        <h1 className="font-display font-bold text-3xl text-primary mb-2">Talleres</h1>
        <p className="text-muted-foreground">
          Talleres y cursos gratuitos del museo sobre bioacústica y patrimonio sonoro.
        </p>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-12">
          <div className="w-6 h-6 border-2 border-secondary/30 border-t-secondary rounded-full animate-spin" />
        </div>
      ) : (
        <>
          {upcoming.length === 0 ? (
            <p className="text-muted-foreground">
              No hay talleres programados por ahora. Vuelve pronto o escríbenos a contacto@museobioacustico.org.
            </p>
          ) : (
            <div className="space-y-6">
              {upcoming.map((e, i) => (
                <motion.div key={e.id} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay: i * 0.05 }}>
                  <EventCard event={e} />
                </motion.div>
              ))}
            </div>
          )}

          {past.length > 0 && (
            <section className="mt-16">
              <h2 className="font-heading font-semibold text-lg text-primary mb-4">Talleres anteriores</h2>
              <div className="space-y-4">
                {past.map(e => <EventCard key={e.id} event={e} past />)}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
