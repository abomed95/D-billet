import { useEffect, useState } from 'react';
import axios from 'axios';
import PageHeader from '../components/PageHeader';
import Seo from '../components/Seo';
import TransportBooking from '../components/booking/TransportBooking';
import { API_BASE, isPrerender } from '../lib/api';
import { formatPrice } from '../lib/format';
import { loadPrerenderFerrySchedule } from '../lib/prerender';
import { readPrerenderState, savePrerenderState } from '../lib/prerenderState';
import { absoluteUrl } from '../lib/seo';

/** One line per crossing: days either list routes or carry a single one. */
const crossings = (day) =>
  !day.active ? [] : day.routes?.length ? day.routes : day.destination ? [day] : [];

const WeeklySchedule = () => {
  const [data, setData] = useState(readPrerenderState('ferry'));

  useEffect(() => {
    const load = async () => {
      const schedule = isPrerender
        ? await loadPrerenderFerrySchedule()
        : (await axios.get(`${API_BASE}/ferry/schedule`)).data;
      savePrerenderState('ferry', schedule);
      setData(schedule);
    };
    load().catch(() => undefined); // informative block: the booking above has its own error
  }, []);

  if (!data?.schedule?.length) return null;
  return (
    <section className="mt-14 border-t border-border pt-10" aria-labelledby="weekly">
      <h2 id="weekly" className="title-2">Horaires habituels de la semaine</h2>
      <p className="mt-2 max-w-2xl leading-7 text-muted-foreground">
        {formatPrice(data.passenger_price)} par adulte et par traversée
        {data.child_free_age > 0 && `, gratuit avant ${data.child_free_age} ans`}. Les annonces et annulations du jour s'affichent dans la réservation.
      </p>
      <div className="surface mt-6 overflow-x-auto" tabIndex={0} role="region" aria-label="Horaires habituels du ferry">
        <table className="w-full min-w-[480px] text-left">
          <thead>
            <tr className="border-b border-border text-sm text-muted-foreground">
              <th scope="col" className="px-5 py-3 font-semibold">Jour</th>
              <th scope="col" className="px-5 py-3 font-semibold">Traversée</th>
              <th scope="col" className="px-5 py-3 font-semibold">Départ de Djibouti</th>
              <th scope="col" className="px-5 py-3 font-semibold">Retour</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {data.schedule.flatMap((day) => {
              const list = crossings(day);
              if (!list.length) {
                return [
                  <tr key={day.day} className="text-muted-foreground">
                    <th scope="row" className="px-5 py-3 font-semibold">{day.day_label}</th>
                    <td className="px-5 py-3" colSpan={3}>Pas de traversée</td>
                  </tr>,
                ];
              }
              return list.map((route, index) => (
                <tr key={`${day.day}-${route.destination}`}>
                  <th scope="row" className="px-5 py-3 font-bold">{index === 0 ? day.day_label : <span className="sr-only">{day.day_label}</span>}</th>
                  <td className="px-5 py-3">{route.destination}</td>
                  <td className="px-5 py-3 tabular-nums">{route.departure_time}</td>
                  <td className="px-5 py-3 tabular-nums">{route.return_time}</td>
                </tr>
              ));
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
};

const FerryBookingPage = () => (
  <>
    <Seo
      title="Réservation ferry Djibouti - Tadjoura - Obock"
      description="Réservez votre ferry entre Djibouti, Tadjoura et Obock : jours de traversée, horaires, prix adulte et véhicule, paiement Waafi et billet QR code."
      path="/ferry"
      structuredData={{
        '@context': 'https://schema.org',
        '@type': 'Service',
        name: 'Réservation de ferry Djibouti - Tadjoura - Obock',
        serviceType: 'Billetterie maritime',
        provider: { '@type': 'Organization', name: 'D-BILLET', url: absoluteUrl('/') },
        areaServed: { '@type': 'Country', name: 'Djibouti' },
        url: absoluteUrl('/ferry'),
      }}
    />
    <PageHeader title="Ferry vers Tadjoura et Obock" illustration="ferry">
      Traversez le golfe de Tadjoura avec vos passagers et votre véhicule. Vos billets arrivent sur votre téléphone.
    </PageHeader>
    <TransportBooking service="ferry">
      <WeeklySchedule />
    </TransportBooking>
  </>
);

export default FerryBookingPage;
