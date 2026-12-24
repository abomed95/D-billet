import { Link } from 'react-router-dom';
import { Car, CheckCircle2, ChevronRight } from 'lucide-react';
import { formatPrice, plural } from '../../lib/format';
import { useAuth } from '../../context/AuthContext';

/** Only ever rendered from an API answer saying the tickets are confirmed. */
const Confirmation = ({ tickets = [], vehicles = [], amount, simulated, reference }) => {
  const { user } = useAuth();
  return (
    <section className="mx-auto max-w-xl" aria-labelledby="confirmed-title" data-testid="booking-confirmed">
      <div className="text-center">
        <CheckCircle2 size={56} aria-hidden="true" className="mx-auto text-success" />
        <h1 id="confirmed-title" className="title-2 mt-4">
          {amount > 0 && !simulated ? 'Paiement confirmé' : 'Réservation confirmée'}
        </h1>
        <p className="mt-2 text-muted-foreground">
          {plural(tickets.length + vehicles.length, 'billet prêt', 'billets prêts')}
          {amount > 0 && <> pour <strong className="amount text-foreground">{formatPrice(amount)}</strong></>}
          {simulated && ' (paiement simulé, environnement de test)'}
        </p>
        {reference && <p className="mt-1 text-sm text-muted-foreground">Référence de paiement : {reference}</p>}
      </div>
      <ul className="surface mt-8 divide-y divide-border">
        {tickets.map((ticket) => (
          <li key={ticket.id}>
            <Link to={`/ticket/${ticket.id}`} className="flex min-h-[64px] items-center justify-between gap-4 px-5 py-3 hover:bg-muted" data-testid="confirmed-ticket">
              <span>
                <span className="block font-bold">{ticket.passenger || ticket.event_title}</span>
                <span className="block text-sm text-muted-foreground">{ticket.type || ticket.ticket_type || 'Voir le billet et son QR code'}</span>
              </span>
              <ChevronRight size={20} aria-hidden="true" className="shrink-0 text-primary" />
            </Link>
          </li>
        ))}
        {vehicles.map((vehicle) => (
          <li key={vehicle.id}>
            <Link to={`/ticket/${vehicle.id}`} className="flex min-h-[64px] items-center gap-3 px-5 py-3 hover:bg-muted" data-testid="confirmed-vehicle">
              <Car size={20} aria-hidden="true" className="shrink-0 text-primary" />
              <span className="flex-1"><span className="block font-bold">{vehicle.type}, {vehicle.plate}</span><span className="block text-sm text-muted-foreground">QR code du véhicule, à présenter au quai</span></span>
              <ChevronRight size={20} aria-hidden="true" className="shrink-0 text-primary" />
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
        {tickets[0] && <Link to={`/ticket/${tickets[0].id}`} className="btn btn-primary">Afficher mon QR code</Link>}
        <Link to="/my-tickets" className="btn btn-secondary">Tous mes billets</Link>
      </div>
      {user?.role === 'guest' && (
        <p className="notice mt-6 notice-info">
          Vous avez réservé sans compte : ces billets restent accessibles depuis ce téléphone. Partagez-les-vous sur WhatsApp ou téléchargez le PDF pour en garder une copie.
        </p>
      )}
    </section>
  );
};

export default Confirmation;
