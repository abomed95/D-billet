import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { CalendarSearch, Search, WifiOff } from 'lucide-react';
import EmptyState from '../components/EmptyState';
import EventCard, { eventPath } from '../components/EventCard';
import PageHeader from '../components/PageHeader';
import Seo from '../components/Seo';
import { API_BASE, isPrerender } from '../lib/api';
import { CATEGORIES, categoryLabel, matchesCategory } from '../lib/catalog';
import { plural, todayIso } from '../lib/format';
import { loadPrerenderHomeData } from '../lib/prerender';
import { readPrerenderState, savePrerenderState } from '../lib/prerenderState';
import { absoluteUrl } from '../lib/seo';

const fold = (text = '') => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const EventsPage = () => {
  const preloaded = readPrerenderState('home');
  const [events, setEvents] = useState(preloaded?.events || null);
  const [failed, setFailed] = useState(false);
  // Filters live in the URL: shareable, and kept when coming back.
  const [params, setParams] = useSearchParams();
  const query = params.get('q') || '';
  const category = params.get('category') || '';
  const date = params.get('date') || '';

  const setFilter = (key, value) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    }, { replace: true });

  const load = async () => {
    setFailed(false);
    try {
      if (isPrerender) {
        const data = await loadPrerenderHomeData();
        savePrerenderState('home', data);
        setEvents(data.events || []);
      } else {
        const { data } = await axios.get(`${API_BASE}/events`);
        setEvents(Array.isArray(data) ? data : []);
      }
    } catch {
      setEvents((current) => current || []);
      setFailed(true);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const upcoming = useMemo(() => (events || []).filter((event) => event.date?.slice(0, 10) >= todayIso()), [events]);
  const shown = upcoming.filter(
    (event) =>
      matchesCategory(event, category) &&
      (!date || event.date.slice(0, 10) >= date) &&
      (!query || fold(`${event.title} ${event.venue} ${event.description}`).includes(fold(query)))
  );
  const filtered = Boolean(query || category || date);
  const heading = category ? categoryLabel(category) : 'Événements';

  return (
    <>
      <Seo
        title={`${category ? heading : 'Événements'} à Djibouti : billets en ligne`}
        description="Concerts, cinéma, football et conférences à Djibouti : dates, lieux, prix et places disponibles. Réservez en ligne et recevez votre billet QR code."
        path="/events"
        structuredData={
          upcoming.length
            ? { '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: upcoming.map((event, index) => ({ '@type': 'ListItem', position: index + 1, url: absoluteUrl(eventPath(event)) })) }
            : undefined
        }
      />
      <PageHeader photo="event" title={`${heading} à Djibouti`}>Trouvez votre prochaine sortie et réservez votre place en quelques minutes.</PageHeader>

      <div className="container-page py-8 md:py-10">
        <div className="grid gap-4 md:grid-cols-[1fr_220px]">
          <label className="relative block">
            <span className="field-label">Rechercher</span>
            <Search size={19} aria-hidden="true" className="absolute bottom-3.5 left-3.5 text-muted-foreground" />
            <input type="search" value={query} onChange={(event) => setFilter('q', event.target.value)} placeholder="Titre, artiste ou lieu" className="field !pl-11" data-testid="events-search" />
          </label>
          <label className="block"><span className="field-label">À partir du</span><input type="date" min={todayIso()} value={date} onChange={(event) => setFilter('date', event.target.value)} className="field appearance-none" data-testid="events-date" /></label>
        </div>
        <div className="no-scrollbar -mx-4 mt-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Filtrer par catégorie">
          {[{ id: '', label: 'Tous' }, ...CATEGORIES].map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" className="chip" aria-pressed={category === id} onClick={() => setFilter('category', id)} data-testid={`filter-${id || 'all'}`}>
              {Icon && <Icon size={16} aria-hidden="true" />} {label}
            </button>
          ))}
        </div>

        <p className="mt-8 font-semibold text-muted-foreground" role="status">{events !== null && !failed && (shown.length ? plural(shown.length, 'événement') : '')}</p>
        <div className="mt-3">
          {events === null ? (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="h-[340px] animate-pulse rounded-2xl bg-secondary" />)}</div>
          ) : shown.length ? (
            <><h2 className="sr-only">Événements à venir</h2><div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{shown.map((event) => <EventCard key={event.id} event={event} />)}</div></>
          ) : failed ? (
            <EmptyState icon={WifiOff} title="Événements indisponibles" action={<button type="button" onClick={load} className="btn btn-primary">Réessayer</button>}>Vérifiez votre connexion, puis réessayez.</EmptyState>
          ) : filtered && upcoming.length ? (
            <EmptyState icon={CalendarSearch} title="Aucun résultat" action={<button type="button" onClick={() => setParams({}, { replace: true })} className="btn btn-secondary">Effacer les filtres</button>}>Aucun événement ne correspond à cette recherche.</EmptyState>
          ) : (
            <EmptyState icon={CalendarSearch} title="Aucun événement en vente pour le moment" action={<div className="flex flex-wrap justify-center gap-3"><Link to="/train" className="btn btn-secondary">Voir les trains</Link><Link to="/ferry" className="btn btn-secondary">Voir les ferries</Link></div>}>
              Les nouveaux événements s'affichent ici dès leur mise en vente.
            </EmptyState>
          )}
        </div>
      </div>
    </>
  );
};

export default EventsPage;
