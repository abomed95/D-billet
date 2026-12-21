import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { ArrowRight, BadgeCheck, CalendarPlus, CreditCard, QrCode, ScanLine, ShieldCheck, Smartphone, WifiOff } from 'lucide-react';
import EmptyState from '../components/EmptyState';
import EventCard, { eventPath } from '../components/EventCard';
import FaqList from '../components/FaqList';
import HomeSearch from '../components/HomeSearch';
import PhoneTicket from '../components/PhoneTicket';
import Seo from '../components/Seo';
import { faqStructuredData } from '../data/faq';
import { API_BASE, isPrerender } from '../lib/api';
import { CATEGORIES, matchesCategory } from '../lib/catalog';
import { SOCIAL } from '../lib/contact';
import { formatDayShort, formatPrice, todayIso } from '../lib/format';
import { loadPrerenderHomeData } from '../lib/prerender';
import { readPrerenderState, savePrerenderState } from '../lib/prerenderState';
import { absoluteUrl } from '../lib/seo';
import { useDepartures } from '../lib/useDepartures';
import { usePaymentConfig } from '../lib/usePaymentConfig';

const SERVICES = [
  { to: '/events', art: 'event', title: 'Événements', text: 'Concerts, conférences et grands rendez-vous.', cta: 'Voir les événements' },
  { to: '/train', art: 'train', title: 'Train', text: 'Djibouti – Ali Sabieh, un départ par jour.', cta: 'Réserver un train' },
  { to: '/ferry', art: 'ferry', title: 'Ferry', text: 'Tadjoura et Obock, avec ou sans véhicule.', cta: 'Réserver une traversée' },
  { to: '/events?category=loisirs', art: 'leisure', title: 'Loisirs et expériences', text: 'Cinéma, football et sorties entre amis.', cta: 'Trouver une sortie' },
];

const REASONS = [
  { icon: QrCode, title: 'Un seul billet', text: "Événement, train ou ferry : le même QR code sur votre téléphone, sans rien imprimer." },
  { icon: WifiOff, title: 'Même sans réseau', text: "Vos billets s'affichent hors ligne, à la gare comme sur le quai." },
  { icon: Smartphone, title: 'Paiement local', text: 'Vous payez en francs djiboutiens avec Waafi, depuis votre téléphone.' },
  { icon: BadgeCheck, title: 'Prix affiché, prix payé', text: "Le total est visible avant de payer, sans supplément à la dernière étape." },
];

const STEPS = [
  ['Choisissez', 'Cherchez un événement, une date de train ou une traversée. Les places et les prix affichés sont ceux du moment.'],
  ['Payez', 'Vérifiez le récapitulatif, puis validez le paiement Waafi sur votre téléphone.'],
  ['Présentez votre QR code', "Votre billet s'affiche aussitôt. L'agent le scanne à l'entrée ou à l'embarquement."],
];

const WHEN = [
  ['', 'Toutes les dates'],
  ['7', '7 prochains jours'],
  ['30', '30 prochains jours'],
];

const Departures = ({ service, empty }) => {
  const list = useDepartures(service);
  if (list === null) return <div className="h-[168px] animate-pulse rounded-xl bg-muted" aria-hidden="true" />;
  if (!list.length) return <p className="flex min-h-[168px] items-center text-muted-foreground">{empty}</p>;
  return (
    <ul className="min-h-[168px] divide-y divide-border">
      {list.map((trip) => (
        <li key={`${trip.date}-${trip.arrival}-${trip.departure_time}`}>
          <Link
            to={`/${service}?date=${trip.date}${trip.destination ? `&destination=${trip.destination}` : ''}`}
            className="group flex min-h-[56px] items-center justify-between gap-3 py-2"
          >
            <span>
              <span className="flex items-center gap-1.5 font-bold group-hover:text-primary">{trip.departure} <ArrowRight size={15} aria-label="vers" /> {trip.arrival}</span>
              <span className="text-sm text-muted-foreground">{formatDayShort(trip.date)} à {trip.departure_time}</span>
            </span>
            <span className="amount">{formatPrice(trip.price)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
};

const TransportPanel = ({ service, art, title, text, empty, cta }) => (
  <article className="surface reveal overflow-hidden">
    <img src={`/illustrations/${art}.svg`} alt="" loading="lazy" width="480" height="300" className="aspect-[16/7] w-full object-cover" />
    <div className="p-5 sm:p-7">
      <h3 className="title-2 !text-2xl">{title}</h3>
      <p className="mt-2 leading-7 text-muted-foreground">{text}</p>
      <h4 className="mb-1 mt-5 text-sm font-bold">Prochains départs</h4>
      <Departures service={service} empty={empty} />
      <Link to={`/${service}`} className="btn btn-primary mt-5 w-full sm:w-auto">{cta}</Link>
    </div>
  </article>
);

const HomePage = () => {
  // Seeded from the snapshot react-snap inlined, so the first paint already
  // holds the real content instead of a loading screen.
  const preloaded = readPrerenderState('home');
  const [events, setEvents] = useState(preloaded?.events || null);
  const [testimonials, setTestimonials] = useState(preloaded?.testimonials || []);
  const [failed, setFailed] = useState(false);
  const [category, setCategory] = useState('');
  const [when, setWhen] = useState('');
  const payment = usePaymentConfig();

  const load = async () => {
    setFailed(false);
    try {
      if (isPrerender) {
        const data = await loadPrerenderHomeData();
        savePrerenderState('home', data);
        setEvents(data.events || []);
        setTestimonials(data.testimonials || []);
        return;
      }
      const [eventsResponse, testimonialsResponse] = await Promise.all([
        axios.get(`${API_BASE}/events`),
        axios.get(`${API_BASE}/testimonials`).catch(() => ({ data: [] })),
      ]);
      setEvents(Array.isArray(eventsResponse.data) ? eventsResponse.data : []);
      setTestimonials(Array.isArray(testimonialsResponse.data) ? testimonialsResponse.data : []);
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
    (event) => matchesCategory(event, category) && (!when || event.date.slice(0, 10) <= todayIso(Number(when)))
  );

  const structuredData = useMemo(
    () => ({
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'Organization',
          '@id': absoluteUrl('/#organization'),
          name: 'D-BILLET',
          url: absoluteUrl('/'),
          logo: absoluteUrl('/images/icon-512.png'),
          areaServed: { '@type': 'Country', name: 'Djibouti' },
          parentOrganization: { '@type': 'Organization', name: 'AMD Digital' },
          contactPoint: { '@type': 'ContactPoint', contactType: 'customer support', telephone: '+25377694812', email: 'contact@d-billet.com', availableLanguage: 'fr' },
          sameAs: SOCIAL.map(({ url }) => url),
        },
        {
          '@type': 'WebSite',
          '@id': absoluteUrl('/#website'),
          name: 'D-BILLET',
          url: absoluteUrl('/'),
          inLanguage: 'fr-DJ',
          publisher: { '@id': absoluteUrl('/#organization') },
        },
        faqStructuredData(),
        ...(upcoming.length
          ? [{ '@type': 'ItemList', itemListElement: upcoming.slice(0, 6).map((event, index) => ({ '@type': 'ListItem', position: index + 1, url: absoluteUrl(eventPath(event)) })) }]
          : []),
      ],
    }),
    [upcoming]
  );

  return (
    <>
      <Seo
        title="Billetterie à Djibouti : événements, train et ferry"
        description="Réservez vos billets d'événements, de train Djibouti - Ali Sabieh et de ferry vers Tadjoura et Obock. Paiement Waafi, billet QR code immédiat sur votre téléphone."
        path="/"
        structuredData={structuredData}
      />

      <section className="on-navy relative bg-navy text-white">
        <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
          <img src="/illustrations/hero.svg" alt="" fetchpriority="high" className="absolute bottom-0 left-0 hidden h-[400px] w-full object-cover object-[54%_100%] sm:block lg:h-[88%]" />
        </div>
        <div className="container-page relative pb-10 pt-12 sm:pt-16 lg:pb-12 lg:pt-20">
          <p lang="en" className="text-[15px] font-semibold text-gold max-[380px]:text-sm sm:text-base">Every Journey. Every Experience. One Ticket.</p>
          <h1 className="mt-3 text-[clamp(1.85rem,9.2vw,2.5rem)] font-extrabold leading-[1.05] sm:text-6xl">
            <span className="block">Chaque trajet.</span>{' '}
            <span className="block">Chaque expérience.</span>{' '}
            <span className="block">Un seul billet.</span>
          </h1>
          <p className="mt-5 max-w-xl text-base leading-7 text-white/85 sm:text-lg sm:leading-8">
            Découvrez, réservez et vivez vos expériences avec D-BILLET, la billetterie pensée pour connecter Djibouti et le monde.
          </p>
          <div className="relative h-[190px] sm:h-[250px]">
            {/* On phones the art sits between the text and the form, whatever the form's height. */}
            <img src="/illustrations/hero.svg" alt="" className="absolute -bottom-20 -left-4 h-[262px] w-[calc(100%+2rem)] max-w-none object-cover object-[52%_100%] sm:hidden" />
          </div>
          <div className="relative"><HomeSearch /></div>
        </div>
      </section>

      <section className="section container-page" aria-labelledby="services">
        <h2 id="services" className="title-2">Que réservez‑vous aujourd'hui ?</h2>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {SERVICES.map(({ to, art, title, text, cta }) => (
            <Link key={to} to={to} className="surface lift reveal flex overflow-hidden sm:flex-col">
              <div className="w-[124px] shrink-0 overflow-hidden sm:w-auto">
                <img src={`/illustrations/${art}.svg`} alt="" loading="lazy" width="480" height="300" className="lift-zoom h-full w-full object-cover sm:aspect-[16/10]" />
              </div>
              <div className="flex flex-1 flex-col p-4 sm:p-5">
                <h3 className="title-3">{title}</h3>
                <p className="mt-1 text-[15px] leading-6 text-muted-foreground">{text}</p>
                <span className="mt-auto inline-flex items-center gap-1.5 pt-3 text-[15px] font-bold text-primary">{cta} <ArrowRight size={16} aria-hidden="true" /></span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      <section className="section border-y border-border bg-white" aria-labelledby="events">
        <div className="container-page">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2 id="events" className="title-2">Événements à venir</h2>
            {upcoming.length > 0 && <Link to="/events" className="link flex min-h-[44px] items-center gap-1.5">Tout voir <ArrowRight size={16} aria-hidden="true" /></Link>}
          </div>

          {upcoming.length > 0 && (
            <div className="mt-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Filtrer par catégorie">
                {[{ id: '', label: 'Tous' }, ...CATEGORIES].map(({ id, label }) => (
                  <button key={id} type="button" className="chip" aria-pressed={category === id} onClick={() => setCategory(id)} data-testid={`category-${id || 'all'}`}>{label}</button>
                ))}
              </div>
              <label className="flex items-center gap-3"><span className="sr-only">Filtrer par date</span>
                <select className="field lg:w-56" value={when} onChange={(event) => setWhen(event.target.value)}>
                  {WHEN.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
            </div>
          )}

          <div className="mt-6">
            {events === null ? (
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3" role="status" aria-label="Chargement des événements">
                {[0, 1, 2].map((i) => <div key={i} className="h-[340px] animate-pulse rounded-2xl bg-secondary" />)}
              </div>
            ) : shown.length > 0 ? (
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{shown.slice(0, 6).map((event) => <EventCard key={event.id} event={event} />)}</div>
            ) : failed ? (
              <EmptyState icon={WifiOff} title="Événements indisponibles" action={<button type="button" onClick={load} className="btn btn-primary">Réessayer</button>}>Nous n'arrivons pas à charger les événements. Vérifiez votre connexion.</EmptyState>
            ) : upcoming.length > 0 ? (
              <EmptyState icon={CalendarPlus} title="Aucun événement avec ces filtres" action={<button type="button" onClick={() => { setCategory(''); setWhen(''); }} className="btn btn-secondary">Tout afficher</button>}>Élargissez les dates ou choisissez une autre catégorie.</EmptyState>
            ) : (
              <div className="surface-inset flex flex-col items-start gap-6 p-6 sm:p-8 md:flex-row md:items-center md:justify-between">
                <div>
                  <h3 className="title-3">Les prochains événements arrivent bientôt</h3>
                  <p className="mt-1.5 max-w-xl leading-7 text-muted-foreground">Aucun événement n'est en vente en ce moment. Le train et le ferry restent ouverts à la réservation. Vous organisez quelque chose ? Vendez vos billets ici.</p>
                </div>
                <Link to="/organisateurs" className="btn btn-secondary shrink-0">Publier un événement</Link>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="section container-page" aria-labelledby="transport">
        <h2 id="transport" className="title-2">Voyager à Djibouti</h2>
        <div className="mt-8 grid gap-5 lg:grid-cols-2">
          <TransportPanel service="train" art="train" title="Djibouti – Ali Sabieh en train" text="Le sens change chaque jour : choisissez la date, nous affichons le bon trajet." empty="Aucun départ annoncé dans les prochains jours." cta="Choisir ma date" />
          <TransportPanel service="ferry" art="ferry" title="Tadjoura et Obock en ferry" text="Traversez le golfe avec votre famille et votre véhicule." empty="Aucune traversée annoncée dans les prochains jours." cta="Choisir ma traversée" />
        </div>
      </section>

      <section className="section border-y border-border bg-white" aria-labelledby="how">
        <div className="container-page grid items-center gap-12 lg:grid-cols-[1.25fr_0.75fr]">
          <div>
            <h2 id="how" className="title-2">Votre billet en trois étapes</h2>
            <ol className="mt-8 space-y-7">
              {STEPS.map(([title, text], index) => (
                <li key={title} className="flex gap-5">
                  <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-navy text-lg font-extrabold text-gold">{index + 1}</span>
                  <div><h3 className="title-3">{title}</h3><p className="mt-1 max-w-lg leading-7 text-muted-foreground">{text}</p></div>
                </li>
              ))}
            </ol>
          </div>
          <PhoneTicket />
        </div>
      </section>

      <section className="section container-page" aria-labelledby="why">
        <h2 id="why" className="title-2">Pourquoi choisir D-BILLET</h2>
        <div className="mt-8 grid gap-x-10 gap-y-8 sm:grid-cols-2">
          {REASONS.map(({ icon: Icon, title, text }) => (
            <div key={title} className="flex gap-4">
              <Icon size={26} aria-hidden="true" className="mt-0.5 shrink-0 text-primary" />
              <div><h3 className="title-3">{title}</h3><p className="mt-1 leading-7 text-muted-foreground">{text}</p></div>
            </div>
          ))}
        </div>
      </section>

      <section className="on-navy bg-navy text-white" aria-labelledby="trust">
        <div className="container-page section grid gap-10 lg:grid-cols-[0.9fr_1.1fr]">
          <div>
            <h2 id="trust" className="title-2">Un billet, une seule entrée</h2>
            <p className="mt-4 max-w-md leading-7 text-white/80">Chaque QR code est unique et ne passe qu'une fois au contrôle. Une copie ou une capture d'écran ne fait pas entrer une deuxième personne.</p>
            {payment.status === 'live' && (
              <div className="mt-7 flex items-center gap-4">
                <img src="/images/waafi-logo.png" alt="Waafi" width="52" height="52" loading="lazy" className="h-[52px] w-[52px] rounded-xl bg-white object-contain" />
                <p className="font-semibold">Paiement Waafi actif</p>
              </div>
            )}
          </div>
          <ul className="divide-y divide-white/15 border-y border-white/15">
            {[
              [ShieldCheck, 'Billets signés', "Une signature numérique permet à l'agent de repérer un faux billet, même sans réseau."],
              [CreditCard, 'Paiement confirmé avant émission', "Un billet ne devient valide qu'après la confirmation du paiement par le prestataire."],
              [ScanLine, 'Contrôle en temps réel', 'Un billet déjà scanné est refusé au deuxième passage.'],
            ].map(([Icon, title, text]) => (
              <li key={title} className="flex gap-4 py-5">
                <Icon size={24} aria-hidden="true" className="mt-0.5 shrink-0 text-gold" />
                <div><h3 className="font-bold">{title}</h3><p className="mt-1 leading-7 text-white/80">{text}</p></div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {testimonials.length > 0 && (
        <section className="section container-page" aria-labelledby="reviews">
          <h2 id="reviews" className="title-2">Ce que disent nos clients</h2>
          <div className="mt-8 grid gap-5 md:grid-cols-3">
            {testimonials.slice(0, 3).map((item) => (
              <figure key={item.id || item.author} className="surface p-6">
                <blockquote className="leading-7">{item.content}</blockquote>
                <figcaption className="mt-4 font-bold">{item.author}{item.role && <span className="block text-sm font-medium text-muted-foreground">{item.role}</span>}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}

      <section className="section container-page" aria-labelledby="organisers">
        <div className="reveal grid overflow-hidden rounded-3xl bg-primary text-white md:grid-cols-[1.2fr_0.8fr]">
          <div className="on-navy p-7 sm:p-12">
            <h2 id="organisers" className="title-2">Faites grandir vos événements avec D-BILLET.</h2>
            <p className="mt-4 max-w-lg leading-7 text-white/85">Publiez votre événement, suivez les ventes en direct, créez des codes promo et contrôlez les entrées avec un simple téléphone.</p>
            <Link to="/organisateurs" className="btn btn-gold mt-7">Devenir organisateur</Link>
          </div>
          <img src="/illustrations/event.svg" alt="" loading="lazy" className="hidden h-full w-full object-cover md:block" />
        </div>
      </section>

      <section className="section border-t border-border bg-white" aria-labelledby="faq">
        <div className="container-page grid gap-8 lg:grid-cols-[0.7fr_1.3fr]">
          <div>
            <h2 id="faq" className="title-2">Questions fréquentes</h2>
            <p className="mt-3 leading-7 text-muted-foreground">Votre réponse n'y est pas ?</p>
            <Link to="/aide#contact" className="link inline-flex min-h-[44px] items-center">Contacter l'assistance</Link>
          </div>
          <FaqList />
        </div>
      </section>
    </>
  );
};

export default HomePage;
