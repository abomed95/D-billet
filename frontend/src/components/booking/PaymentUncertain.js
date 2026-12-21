import { Link } from 'react-router-dom';
import { MessageCircle, Ticket } from 'lucide-react';
import { CONTACT } from '../../lib/contact';

/** Replaces the pay button when nobody knows yet whether the wallet was debited. */
const PaymentUncertain = ({ message, onRetry }) => (
  <div className="rounded-2xl border-2 border-warning bg-white p-5" role="alert" data-testid="payment-uncertain">
    <h3 className="title-3">Paiement non confirmé</h3>
    <p className="mt-2 leading-7">{message || 'La connexion a été coupée pendant le paiement.'}</p>
    <p className="mt-2 leading-7">Avant de réessayer, vérifiez votre solde Waafi et vos billets, pour ne pas payer deux fois.</p>
    <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
      <a href={CONTACT.whatsapp} target="_blank" rel="noopener noreferrer" className="btn btn-primary"><MessageCircle size={18} aria-hidden="true" /> Contacter l'assistance</a>
      <Link to="/my-tickets" className="btn btn-secondary"><Ticket size={18} aria-hidden="true" /> Voir mes billets</Link>
      <button type="button" onClick={onRetry} className="link min-h-[44px] px-2" data-testid="retry-payment">Je n'ai pas été débité, réessayer</button>
    </div>
  </div>
);

export default PaymentUncertain;
