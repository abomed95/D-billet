import PageHeader from '../components/PageHeader';
import Seo from '../components/Seo';
import TransportBooking from '../components/booking/TransportBooking';
import { absoluteUrl } from '../lib/seo';

const INFO = [
  ['Un sens par jour', 'Jours pairs, le train part de Nagad vers Ali Sabieh et Dire Dawa. Jours impairs, il revient vers Nagad. Les billets vers Dire Dawa sont des allers simples.'],
  ["Pièce d'identité", 'Voyagez avec la CNI ou le passeport indiqué à la réservation. Pour Dire Dawa, le passeport est nécessaire, et un visa si votre situation l’exige.'],
  ['Arrivez en avance', "L'exploitant demande d'être en gare deux heures avant le départ."],
  ['Tarif affiché', "Tarif des voyageurs djiboutiens. Si vous avez une autre nationalité, contactez l'assistance avant d'acheter."],
];

const TrainBookingPage = () => (
  <>
    <Seo
      title="Réservation train Djibouti - Ali Sabieh - Dire Dawa"
      description="Réservez votre billet de train entre Djibouti (Nagad), Holl-Holl et Ali Sabieh, et l'aller vers Dire Dawa : dates de départ, horaires et prix, paiement Waafi et billet QR code sur votre téléphone."
      path="/train"
      structuredData={{
        '@context': 'https://schema.org',
        '@type': 'Service',
        name: 'Réservation de billets de train Djibouti - Ali Sabieh - Dire Dawa',
        serviceType: 'Billetterie ferroviaire',
        provider: { '@type': 'Organization', name: 'D-BILLET', url: absoluteUrl('/') },
        areaServed: { '@type': 'Country', name: 'Djibouti' },
        url: absoluteUrl('/train'),
      }}
    />
    <PageHeader title="Train Djibouti – Ali Sabieh – Dire Dawa" photo="train">
      Choisissez votre date, ajoutez les voyageurs et recevez vos billets sur votre téléphone.
    </PageHeader>
    <TransportBooking service="train">
      <section className="mt-14 grid gap-6 border-t border-border pt-10 sm:grid-cols-2" aria-label="Bon à savoir">
        {INFO.map(([title, text]) => (
          <div key={title}>
            <h2 className="title-3">{title}</h2>
            <p className="mt-2 leading-7 text-muted-foreground">{text}</p>
          </div>
        ))}
      </section>
    </TransportBooking>
  </>
);

export default TrainBookingPage;
