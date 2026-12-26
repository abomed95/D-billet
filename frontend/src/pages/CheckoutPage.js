import { useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import axios from 'axios';
import { ArrowLeft } from 'lucide-react';
import Confirmation from '../components/booking/Confirmation';
import PaymentFields from '../components/booking/PaymentFields';
import PaymentUncertain from '../components/booking/PaymentUncertain';
import PriceLines from '../components/booking/PriceLines';
import Steps from '../components/booking/Steps';
import Waiting from '../components/booking/Waiting';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { API_BASE } from '../lib/api';
import { apiError, isPaymentUncertain } from '../lib/apiError';
import { formatPrice } from '../lib/format';
import { usePaymentConfig } from '../lib/usePaymentConfig';

const CheckoutPage = () => {
  const { cart, loading, fetchCart } = useCart();
  const { user, getAuthHeaders } = useAuth();
  const payment = usePaymentConfig();
  const sending = useRef(false);
  const [payerPhone, setPayerPhone] = useState(user?.phone || '');
  const [phoneError, setPhoneError] = useState('');
  const [failure, setFailure] = useState('');
  const [uncertain, setUncertain] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  if (result) {
    return (
      <div className="container-page py-10 md:py-14">
        <Confirmation tickets={result.tickets} amount={result.final_total} simulated={payment.status === 'simulated' && result.final_total > 0} reference={result.reference_id} />
      </div>
    );
  }
  if (!cart.items.length) {
    return loading ? <div className="container-page py-12"><div className="h-64 animate-pulse rounded-2xl bg-secondary" role="status" aria-label="Chargement" /></div> : <Navigate to="/cart" replace />;
  }

  const total = cart.final_total;

  const pay = async () => {
    if (sending.current) return;
    if (total > 0 && payment.status === 'live' && payment.flow === 'wallet' && payerPhone.replace(/\D/g, '').length < 8) {
      setPhoneError('Indiquez le numéro Waafi à débiter.');
      return;
    }
    sending.current = true;
    setBusy(true);
    setFailure('');
    try {
      const { data } = await axios.post(
        `${API_BASE}/checkout`,
        { payment_method: 'waafi', payer_phone: payerPhone.trim() || undefined },
        { headers: getAuthHeaders() }
      );
      if (data.requires_payment) {
        window.location.assign(data.payment_url);
        return;
      }
      setResult(data);
      window.scrollTo(0, 0);
      fetchCart();
    } catch (error) {
      if (total > 0 && payment.status === 'live' && isPaymentUncertain(error)) setUncertain({ message: error.response?.data?.detail });
      else setFailure(apiError(error, "Le paiement n'a pas abouti. Réessayez."));
    }
    sending.current = false;
    setBusy(false);
  };

  return (
    <div className="container-page max-w-4xl py-8 md:py-12">
      {busy && <Waiting paying={payment.status === 'live' && total > 0} />}
      <Steps steps={['Panier', 'Paiement', 'Billets']} current={1} />
      <h1 className="title-2 mt-8">Vérifier et payer</h1>
      <div className="mt-5 grid items-start gap-6 grid-cols-1 lg:grid-cols-[1fr_340px]">
        <div className="space-y-5 lg:order-1">
          <PaymentFields config={payment} amount={total} payerPhone={payerPhone} onPayerPhone={(value) => { setPayerPhone(value); setPhoneError(''); }} error={phoneError} />
          {failure && <p className="notice notice-danger" role="alert" data-testid="checkout-error">{failure}</p>}
          {uncertain ? <PaymentUncertain message={uncertain.message} onRetry={() => setUncertain(null)} /> : (
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
            <Link to="/cart" className="btn btn-secondary" data-testid="back-btn"><ArrowLeft size={18} aria-hidden="true" /> Panier</Link>
            <button type="button" onClick={pay} disabled={busy || (total > 0 && ['loading', 'unavailable'].includes(payment.status))} className="btn btn-primary" data-testid="pay-btn">{total > 0 ? `Payer ${formatPrice(total)}` : 'Confirmer la commande'}</button>
          </div>
          )}
          <p className="text-sm leading-6 text-muted-foreground">En payant, vous acceptez les <Link to="/legal/cgv" className="link">conditions de vente</Link> et la <Link to="/legal/refund" className="link">politique de remboursement</Link>.</p>
        </div>
        <div className="surface order-first p-5 lg:order-2">
          <h2 className="title-3 mb-4">Récapitulatif</h2>
          <PriceLines lines={cart.items.map((item) => ({ label: `${item.quantity} × ${item.event.title}, ${item.ticket_type.name}`, amount: item.subtotal }))} discount={cart.discount} total={total} />
        </div>
      </div>
    </div>
  );
};

export default CheckoutPage;
