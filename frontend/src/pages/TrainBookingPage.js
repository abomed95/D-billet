import PageHeader from '../components/PageHeader';
import Seo from '../components/Seo';
import TransportBooking from '../components/booking/TransportBooking';
import { absoluteUrl } from '../lib/seo';

const INFO = [
  ['Un sens par jour', "Le train circule dans un seul sens chaque jour. Le sens s'affiche dès que vous choisissez la date."],
  ["Pièce d'identité", 'Voyagez avec la CNI ou le passeport indiqué à la réservation : il peut être demandé au contrôle.'],
  ['Un billet par personne', "Chaque voyageur reçoit son propre QR code. Vous pouvez réserver jusqu'à 10 places à la fois."],
];

const TrainBookingPage = () => (
  <>
    <Seo
      title="Réservation train Djibouti - Ali Sabieh"
      description="Réservez votre billet de train entre Djibouti et Ali Sabieh : dates de départ, horaires et prix, paiement Waafi et billet QR code sur votre téléphone."
      path="/train"
      structuredData={{
        '@context': 'https://schema.org',
        '@type': 'Service',
        name: 'Réservation de billets de train Djibouti - Ali Sabieh',
        serviceType: 'Billetterie ferroviaire',
        provider: { '@type': 'Organization', name: 'D-BILLET', url: absoluteUrl('/') },
        areaServed: { '@type': 'Country', name: 'Djibouti' },
        url: absoluteUrl('/train'),
      }}
    />
    <PageHeader title="Train Djibouti – Ali Sabieh" illustration="train">
      Choisissez votre date, ajoutez les voyageurs et recevez vos billets sur votre téléphone.
    </PageHeader>
    <TransportBooking service="train">
      <section className="mt-14 grid gap-6 border-t border-border pt-10 md:grid-cols-3" aria-label="Bon à savoir">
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
