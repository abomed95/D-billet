import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { AlertTriangle, Clock, Loader2, XCircle } from 'lucide-react';
import Confirmation from '../components/booking/Confirmation';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { API_BASE } from '../lib/api';
import { CONTACT } from '../lib/contact';

const VIEWS = {
  pending: { icon: Clock, color: 'text-warning', title: 'Paiement en attente', text: "Waafi n'a pas encore confirmé ce paiement. Vos billets seront valides dès sa confirmation. Ne payez pas une deuxième fois." },
  cancelled: { icon: XCircle, color: 'text-destructive', title: 'Paiement annulé', text: "Le paiement n'a pas été confirmé et les places ont été libérées." },
  failed: { icon: XCircle, color: 'text-destructive', title: 'Paiement refusé', text: "Waafi n'a pas accepté ce paiement et les places ont été libérées." },
  unknown: { icon: AlertTriangle, color: 'text-warning', title: 'Nous ne pouvons pas confirmer ce paiement', text: "Si votre compte Waafi a été débité, ne payez pas une deuxième fois : contactez l'assistance avec la référence ci-dessous." },
};

/**
 * The status in the URL comes from a redirect anyone can type, so it is never
 * believed: only what the API answers for this account decides what is shown.
 */
const PaymentResultPage = () => {
  const [params] = useSearchParams();
  const { token, loading: authLoading, getAuthHeaders } = useAuth();
  const { fetchCart } = useCart();
  const reference = params.get('ref');
  const [status, setStatus] = useState('loading');
  const [payment, setPayment] = useState(null);

  const check = useCallback(async () => {
    if (!reference || !token) {
      setStatus('unknown');
      return;
    }
    setStatus('loading');
    const headers = getAuthHeaders();
    const url = `${API_BASE}/payments/${encodeURIComponent(reference)}`;
    try {
      let { data } = await axios.get(url, { headers });
      if (data.status === 'pending') {
        await axios.post(`${API_BASE}/payments/waafi/verify?reference_id=${encodeURIComponent(reference)}`, {}, { headers }).catch(() => undefined);
        ({ data } = await axios.get(url, { headers }));
      }
      setPayment(data);
      setStatus(data.status === 'paid' ? 'paid' : VIEWS[data.status] ? data.status : 'unknown');
      if (data.status === 'paid') fetchCart();
    } catch {
      setStatus('unknown');
    }
  }, [reference, token, getAuthHeaders, fetchCart]);

  useEffect(() => {
    if (!authLoading) check();
    // Once per visit: re-checking is the customer's choice, below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading]);

  if (status === 'loading') {
    return (
      <div className="container-page flex min-h-[50vh] flex-col items-center justify-center text-center" role="status">
        <Loader2 size={40} aria-hidden="true" className="animate-spin text-primary" />
        <h1 className="title-3 mt-5">Vérification du paiement auprès de Waafi…</h1>
      </div>
    );
  }
  if (status === 'paid') {
    return (
      <div className="container-page py-10 md:py-14">
        <Confirmation tickets={(payment.tickets || []).filter((ticket) => ticket.status !== 'cancelled')} amount={payment.amount} reference={payment.reference_id} />
      </div>
    );
  }

  const { icon: Icon, color, title, text } = VIEWS[status];
  return (
    <div className="container-page py-12 md:py-16">
      <section className="surface mx-auto max-w-xl p-7 text-center sm:p-10" data-testid={`payment-${status}`}>
        <Icon size={52} aria-hidden="true" className={`mx-auto ${color}`} />
        <h1 className="title-2 mt-5">{title}</h1>
        <p className="mt-3 leading-7 text-muted-foreground">{text}</p>
        {reference && <p className="mt-4 break-all text-sm">Référence : <strong>{reference}</strong></p>}
        <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:justify-center">
          {['pending', 'unknown'].includes(status) && <button type="button" onClick={check} className="btn btn-primary">Vérifier à nouveau</button>}
          {['cancelled', 'failed'].includes(status) && <Link to="/" className="btn btn-primary">Recommencer une réservation</Link>}
          <a href={CONTACT.whatsapp} target="_blank" rel="noopener noreferrer" className="btn btn-secondary">Contacter l'assistance</a>
        </div>
      </section>
    </div>
  );
};

export default PaymentResultPage;
