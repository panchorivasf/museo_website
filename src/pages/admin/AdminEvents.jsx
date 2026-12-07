import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Users, ChevronRight } from 'lucide-react';
import { supabase } from '@/api/supabaseClient';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import EventForm from '@/components/admin/EventForm';
import EventRegistrations from '@/components/admin/EventRegistrations';
import { eventIsOver, formatEventShort } from '@/lib/events';
import { scrollToTop } from '@/lib/utils';

export default function AdminEvents() {
  const [openId, setOpenId] = useState(null);
  const [form, setForm] = useState(null); // null | { item, priv }

  const { data: events = [], isLoading } = useQuery({
    queryKey: ['admin-events'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('events')
        .select('id, slug, title, starts_at, ends_at, timezone, capacity, published, registration_open, event_registrations(status)')
        .order('starts_at', { ascending: false });
      if (error) throw error;
      return (data || []).map(e => ({
        ...e,
        confirmed: e.event_registrations.filter(r => r.status === 'confirmed').length,
        waitlisted: e.event_registrations.filter(r => r.status === 'waitlisted').length,
      }));
    },
  });

  const openForm = async (id) => {
    if (!id) {
      setForm({ item: null, priv: null });
    } else {
      const { data } = await supabase.from('events').select('*, event_private(join_url, join_details)').eq('id', id).single();
      const priv = Array.isArray(data.event_private) ? data.event_private[0] : data.event_private;
      setForm({ item: data, priv });
    }
    scrollToTop();
  };

  const formEl = form && (
    <EventForm
      key={form.item?.id || 'new'}
      item={form.item}
      priv={form.priv}
      onClose={() => setForm(null)}
      onSaved={(id) => setOpenId(id)}
    />
  );

  if (openId) {
    return (
      <div>
        {formEl}
        <EventRegistrations eventId={openId} onBack={() => setOpenId(null)} onEdit={() => openForm(openId)} />
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-display font-bold text-primary">Talleres</h2>
          <p className="text-sm text-muted-foreground">{events.length} taller(es)</p>
        </div>
        <Button onClick={() => openForm(null)} className="bg-secondary hover:bg-secondary/90">
          <Plus className="w-4 h-4 mr-2" /> Nuevo taller
        </Button>
      </div>

      {formEl}

      {isLoading ? (
        <div className="flex justify-center py-12">
          <div className="w-6 h-6 border-2 border-secondary/30 border-t-secondary rounded-full animate-spin" />
        </div>
      ) : events.length === 0 ? (
        <p className="text-sm text-muted-foreground bg-card rounded-xl border border-border p-6">
          Aún no hay talleres. Crea uno con «Nuevo taller»: queda como borrador hasta que lo publiques.
        </p>
      ) : (
        <div className="bg-card rounded-xl border border-border overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/50 text-left">
                <th className="p-3 font-heading text-xs uppercase tracking-wider text-muted-foreground">Taller</th>
                <th className="p-3 font-heading text-xs uppercase tracking-wider text-muted-foreground">Inscritos</th>
                <th className="p-3 font-heading text-xs uppercase tracking-wider text-muted-foreground w-32">Estado</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {events.map(e => (
                <tr key={e.id} className="border-b border-border/50 hover:bg-muted/30 cursor-pointer" onClick={() => setOpenId(e.id)}>
                  <td className="p-3">
                    <p className="font-medium text-primary">{e.title}</p>
                    <p className="text-xs text-muted-foreground">{formatEventShort(e)}</p>
                  </td>
                  <td className="p-3 text-muted-foreground whitespace-nowrap">
                    <span className="inline-flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5" />
                      {e.confirmed}{e.capacity ? ` / ${e.capacity}` : ''}
                      {e.waitlisted > 0 && <span className="text-xs">(+{e.waitlisted} en espera)</span>}
                    </span>
                  </td>
                  <td className="p-3">
                    {eventIsOver(e)
                      ? <Badge variant="outline" className="text-xs">Realizado</Badge>
                      : e.published
                        ? <Badge className="bg-secondary text-secondary-foreground text-xs">Publicado</Badge>
                        : <Badge variant="outline" className="text-xs">Borrador</Badge>}
                  </td>
                  <td className="p-3 text-muted-foreground"><ChevronRight className="w-4 h-4" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
