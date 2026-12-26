import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ShoppingCart, Trash2 } from 'lucide-react';
import EmptyState from '../components/EmptyState';
import { eventPath } from '../components/EventCard';
import PriceLines from '../components/booking/PriceLines';
import PromoField from '../components/booking/PromoField';
import Steps from '../components/booking/Steps';
import { useCart } from '../context/CartContext';
import { apiError } from '../lib/apiError';
import { formatDayLong, formatPrice, plural } from '../lib/format';

const CartPage = () => {
  const { cart, loading, removeFromCart, applyPromoCode } = useCart();
  const [failure, setFailure] = useState('');
  const [removing, setRemoving] = useState('');

  const remove = async (item) => {
    setRemoving(item.ticket_type_id);
    setFailure('');
    try {
      await removeFromCart(item.event_id, item.ticket_type_id);
    } catch (error) {
      setFailure(apiError(error, "Ce billet n'a pas pu être retiré. Réessayez."));
    } finally {
      setRemoving('');
    }
  };

  if (!cart.items.length) {
    return (
      <div className="container-page py-12">
        {loading ? (
          <div className="h-64 animate-pulse rounded-2xl bg-secondary" role="status" aria-label="Chargement du panier" />
        ) : (
          <EmptyState icon={ShoppingCart} title="Votre panier est vide" action={<Link to="/events" className="btn btn-primary" data-testid="browse-events-btn">Voir les événements</Link>}>
            Choisissez un événement pour réserver vos places.
          </EmptyState>
        )}
      </div>
    );
  }

  return (
    <div className="container-page max-w-4xl py-8 md:py-12">
      <Steps steps={['Panier', 'Paiement', 'Billets']} current={0} />
      <h1 className="title-2 mt-8">Votre panier</h1>
      <div className="mt-5 grid items-start gap-6 grid-cols-1 lg:grid-cols-[1fr_320px]">
        <ul className="surface divide-y divide-border">
          {cart.items.map((item) => (
            <li key={`${item.event_id}-${item.ticket_type_id}`} className="flex items-start justify-between gap-4 p-5" data-testid={`cart-item-${item.ticket_type_id}`}>
              <div>
                <Link to={eventPath(item.event)} className="font-bold hover:text-primary">{item.event.title}</Link>
                <p className="mt-0.5 text-sm text-muted-foreground">{formatDayLong(item.event.date)}{item.event.time && `, ${item.event.time}`}</p>
                <p className="mt-2 text-sm font-semibold">{plural(item.quantity, 'place')} {item.ticket_type.name} à {formatPrice(item.ticket_type.price)}</p>
              </div>
              <div className="flex flex-col items-end gap-1">
                <span className="amount">{formatPrice(item.subtotal)}</span>
                <button type="button" onClick={() => remove(item)} disabled={removing === item.ticket_type_id} className="-mr-2 flex h-11 w-11 items-center justify-center rounded-xl text-destructive hover:bg-destructive/10 disabled:opacity-40" aria-label={`Retirer ${item.event.title}, ${item.ticket_type.name}`} data-testid={`remove-${item.ticket_type_id}`}><Trash2 size={18} /></button>
              </div>
            </li>
          ))}
        </ul>
        <div className="space-y-5">
          <PromoField
            applied={cart.discount > 0 ? cart.promo_code : null}
            onApply={async (code) => {
              try {
                await applyPromoCode(code);
              } catch (error) {
                throw new Error(apiError(error, "Ce code promo n'est pas valable."));
              }
            }}
          />
          <div className="surface p-5">
            <PriceLines lines={[{ label: 'Sous-total', amount: cart.total }]} discount={cart.discount} total={cart.final_total} />
            {failure && <p className="field-error" role="alert">{failure}</p>}
            <Link to="/checkout" className="btn btn-primary mt-5 w-full" data-testid="checkout-btn">Passer au paiement <ArrowRight size={18} aria-hidden="true" /></Link>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CartPage;
