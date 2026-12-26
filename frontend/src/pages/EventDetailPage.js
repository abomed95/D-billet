import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { ArrowLeft, CalendarDays, CalendarX2, MapPin, Minus, Plus } from 'lucide-react';
import EmptyState from '../components/EmptyState';
import { Availability, eventPath } from '../components/EventCard';
import Seo from '../components/Seo';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { API_BASE, isPrerender } from '../lib/api';
import { apiError } from '../lib/apiError';
import { categoryLabel } from '../lib/catalog';
import { formatDayLong, formatPrice, plural, todayIso } from '../lib/format';
import { loadPrerenderEventData } from '../lib/prerender';
import { readPrerenderState, savePrerenderState } from '../lib/prerenderState';
import { absoluteUrl } from '../lib/seo';

const remaining = (type) => Math.max(0, type.quantity - (type.sold || 0));
const maxOrder = (type) => Math.min(remaining(type), type.max_per_order || 10);

const EventDetailPage = () => {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { addToCart } = useCart();

  const preloaded = readPrerenderState(`event-${id}`);
  const [event, setEvent] = useState(preloaded);
  const [state, setState] = useState(preloaded ? 'ready' : 'loading'); // loading | ready | missing | error
  const [typeId, setTypeId] = useState(params.get('type'));
  const [quantity, setQuantity] = useState(Math.max(1, Number(params.get('places')) || 1));
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');

  const load = useCallback(async () => {
    try {
      const data = isPrerender ? await loadPrerenderEventData(id) : (await axios.get(`${API_BASE}/events/${id}`)).data;
      savePrerenderState(`event-${id}`, data);
      setEvent(data);
      setState('ready');
    } catch (error) {
      setState(error.response?.status === 404 ? 'missing' : 'error');
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const canonical = event ? eventPath(event) : pathname;
  useEffect(() => {
    if (event && pathname !== canonical) navigate(canonical + window.location.search, { replace: true });
  }, [event, canonical, pathname, navigate]);

  if (state === 'loading') {
    return <div className="container-page grid gap-8 py-10 grid-cols-1 lg:grid-cols-[1.4fr_1fr]" role="status" aria-label="Chargement de l'événement"><div className="aspect-[16/9] animate-pulse rounded-3xl bg-secondary" /><div className="h-72 animate-pulse rounded-2xl bg-secondary" /></div>;
  }
  if (!event) {
    return (
      <div className="container-page py-16">
        <Seo title="Événement introuvable" description="Cet événement n'est plus disponible." path={pathname} robots="noindex" />
        <EmptyState icon={CalendarX2} title={state === 'missing' ? "Cet événement n'est plus en ligne" : 'Événement indisponible'} action={state === 'missing' ? <Link to="/events" className="btn btn-primary">Voir les événements</Link> : <button type="button" onClick={load} className="btn btn-primary">Réessayer</button>}>
          {state === 'missing' ? 'Il a peut-être été retiré par son organisateur.' : 'Vérifiez votre connexion, puis réessayez.'}
        </EmptyState>
      </div>
    );
  }

  const types = event.ticket_types || [];
  const past = event.date?.slice(0, 10) < todayIso();
  const selected = types.find((type) => type.id === typeId && remaining(type) > 0) || types.find((type) => remaining(type) > 0);
  const count = selected ? Math.min(quantity, maxOrder(selected)) : 0;
  const soldOut = !selected;

  const order = async () => {
    if (!user) {
      // Come back here with the same choice once identified.
      const back = `${canonical}?type=${encodeURIComponent(selected.id)}&places=${count}`;
      navigate(`/auth?next=${encodeURIComponent(back)}`);
      return;
    }
    setBusy(true);
    setFailure('');
    try {
      await addToCart(event.id, selected.id, count);
      navigate('/cart');
    } catch (error) {
      setFailure(apiError(error, "L'ajout au panier n'a pas fonctionné. Réessayez."));
      setBusy(false);
    }
  };

  const prices = types.map((type) => type.price);
  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: event.title,
    description: event.description,
    startDate: event.time ? `${event.date.slice(0, 10)}T${event.time}:00+03:00` : event.date,
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    eventStatus: 'https://schema.org/EventScheduled',
    image: [event.image_url ? absoluteUrl(event.image_url) : absoluteUrl('/images/og-image.png')],
    location: { '@type': 'Place', name: event.venue || 'Djibouti', address: { '@type': 'PostalAddress', addressLocality: 'Djibouti', addressCountry: 'DJ' } },
    ...(prices.length ? {
      offers: {
        '@type': 'AggregateOffer', priceCurrency: 'DJF', lowPrice: Math.min(...prices), highPrice: Math.max(...prices), offerCount: types.length,
        availability: soldOut ? 'https://schema.org/SoldOut' : 'https://schema.org/InStock', url: absoluteUrl(canonical),
      },
    } : {}),
  };

  return (
    <>
      <Seo title={`${event.title} : billets`} description={(event.description || `Réservez vos billets pour ${event.title} à Djibouti.`).slice(0, 155)} path={canonical} image={event.image_url || undefined} type="article" structuredData={structuredData} />
      <div className="container-page py-6 md:py-10">
        <Link to="/events" className="link mb-5 inline-flex min-h-[44px] items-center gap-2"><ArrowLeft size={18} aria-hidden="true" /> Tous les événements</Link>
        <div className="grid items-start gap-8 grid-cols-1 lg:grid-cols-[1.4fr_1fr]">
          <div>
            <img src={event.image_url || '/photos/event-800.jpg'} alt={event.image_url ? `Affiche : ${event.title}` : ''} className="aspect-[16/9] w-full rounded-3xl bg-event object-cover" />
            <p className="mt-6 font-semibold text-primary">{categoryLabel(event.category)}</p>
            <h1 className="title-1 mt-1">{event.title}</h1>
            <dl className="mt-5 space-y-3">
              <div className="flex gap-3"><dt><CalendarDays size={21} className="mt-0.5 text-primary" aria-label="Date" /></dt><dd className="font-semibold">{formatDayLong(event.date)}{event.time && <span className="font-medium text-muted-foreground">, à {event.time}</span>}</dd></div>
              <div className="flex gap-3"><dt><MapPin size={21} className="mt-0.5 text-primary" aria-label="Lieu" /></dt><dd className="font-semibold">{event.venue}</dd></div>
            </dl>
            {event.description && <div className="mt-8 border-t border-border pt-6"><h2 className="title-3">À propos</h2><p className="mt-3 max-w-[68ch] whitespace-pre-line leading-8 text-muted-foreground">{event.description}</p></div>}
          </div>

          <aside className="surface p-5 sm:p-6 lg:sticky lg:top-24" aria-label="Réserver">
            <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="title-3">Vos places</h2><Availability event={event} /></div>
            {past || soldOut ? (
              <p className="notice mt-4 bg-muted font-semibold">{past ? 'Cet événement est passé.' : types.length ? "Il n'y a plus de place pour cet événement." : "La vente n'est pas encore ouverte."}</p>
            ) : (
              <>
                <div className="mt-4 space-y-2.5" role="radiogroup" aria-label="Type de billet">
                  {types.map((type) => {
                    const left = remaining(type);
                    const active = selected.id === type.id;
                    return (
                      <button key={type.id} type="button" role="radio" aria-checked={active} disabled={!left} onClick={() => { setTypeId(type.id); setQuantity((value) => Math.min(value, maxOrder(type))); }} data-testid={`ticket-type-${type.id}`} className={`flex w-full items-center justify-between gap-4 rounded-xl border-2 p-4 text-left ${active ? 'border-primary bg-accent' : 'border-border hover:border-input'} disabled:cursor-not-allowed disabled:opacity-60`}>
                        <span><span className="block font-bold">{type.name}</span><span className="text-sm text-muted-foreground">{left ? (left <= 20 ? `Plus que ${plural(left, 'place')}` : type.description || 'Disponible') : 'Complet'}</span></span>
                        <span className="amount">{type.price > 0 ? formatPrice(type.price) : 'Gratuit'}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="mt-5 flex items-center justify-between">
                  <span className="font-semibold" id="qty">Nombre de places</span>
                  <div className="flex items-center gap-1" role="group" aria-labelledby="qty">
                    <button type="button" className="flex h-11 w-11 items-center justify-center rounded-xl border border-input disabled:opacity-40" onClick={() => setQuantity(count - 1)} disabled={count <= 1} aria-label="Une place de moins"><Minus size={18} /></button>
                    <output className="w-10 text-center text-lg font-bold" aria-live="polite" data-testid="quantity">{count}</output>
                    <button type="button" className="flex h-11 w-11 items-center justify-center rounded-xl border border-input disabled:opacity-40" onClick={() => setQuantity(count + 1)} disabled={count >= maxOrder(selected)} aria-label="Une place de plus" data-testid="quantity-plus"><Plus size={18} /></button>
                  </div>
                </div>
                <div className="mt-5 flex items-baseline justify-between border-t border-border pt-4"><span className="font-bold">Total</span><span className="amount text-2xl font-extrabold" data-testid="event-total">{formatPrice(selected.price * count)}</span></div>
                {failure && <p className="field-error" role="alert">{failure}</p>}
                <button type="button" onClick={order} disabled={busy} className="btn btn-primary mt-4 w-full" data-testid="buy-now-btn">{busy ? 'Ajout au panier…' : 'Réserver'}</button>
                <p className="mt-3 text-center text-sm text-muted-foreground">Vous vérifiez tout avant de payer.</p>
              </>
            )}
          </aside>
        </div>
      </div>
    </>
  );
};

export default EventDetailPage;
