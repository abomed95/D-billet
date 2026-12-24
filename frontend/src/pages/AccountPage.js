import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { ArrowRight, CreditCard, LogOut, Mail, MessageCircle, Phone, Ticket } from 'lucide-react';
import EmptyState from '../components/EmptyState';
import TicketRow from '../components/TicketRow';
import { useAuth } from '../context/AuthContext';
import { API_BASE } from '../lib/api';
import { apiError } from '../lib/apiError';
import { CONTACT } from '../lib/contact';
import { formatDateTime, formatPrice } from '../lib/format';
import { isUpcoming } from '../lib/ticketStatus';
import { useTickets } from '../lib/useTickets';

const PAYMENT_STATUS = {
  paid: ['Payé', 'badge-success'],
  pending: ['En attente', 'badge-warning'],
  to_reconcile: ['En vérification', 'badge-warning'],
  cancelled: ['Annulé', 'badge-neutral'],
  failed: ['Refusé', 'badge-danger'],
  refunded: ['Remboursé', 'badge-neutral'],
};
const SOURCES = { event: 'Événement', train: 'Train', ferry: 'Ferry' };

const AccountPage = () => {
  const { user, getAuthHeaders, logout } = useAuth();
  const navigate = useNavigate();
  const { tickets } = useTickets();
  const [payments, setPayments] = useState(null);
  const [failure, setFailure] = useState('');

  useEffect(() => {
    let active = true;
    axios
      .get(`${API_BASE}/payments`, { headers: getAuthHeaders() })
      .then(({ data }) => active && setPayments(data))
      .catch((error) => {
        if (!active) return;
        setPayments([]);
        setFailure(apiError(error, 'Vos paiements ne sont pas disponibles pour le moment.'));
      });
    return () => {
      active = false;
    };
  }, [getAuthHeaders]);

  const upcoming = (tickets || []).filter(isUpcoming).sort((a, b) => (a.event_date || '').localeCompare(b.event_date || ''));

  return (
    <div className="container-page max-w-5xl py-8 md:py-12">
      <h1 className="title-2">Bonjour{user?.full_name ? `, ${user.full_name.split(' ')[0]}` : ''}</h1>
      <div className="mt-7 grid items-start gap-6 lg:grid-cols-[1.5fr_1fr]">
        <div className="space-y-8">
          <section aria-labelledby="next">
            <div className="mb-3 flex items-center justify-between"><h2 id="next" className="title-3">Prochains billets</h2><Link to="/my-tickets" className="link inline-flex min-h-[44px] items-center gap-1.5">Tous mes billets <ArrowRight size={16} aria-hidden="true" /></Link></div>
            {tickets === null ? <div className="h-24 animate-pulse rounded-2xl bg-secondary" /> : upcoming.length ? (
              <div className="surface divide-y divide-border overflow-hidden">{upcoming.slice(0, 3).map((ticket) => <TicketRow key={ticket.id} ticket={ticket} />)}</div>
            ) : (
              <EmptyState icon={Ticket} title="Aucun billet à venir" action={<Link to="/" className="btn btn-primary">Réserver</Link>} />
            )}
          </section>
          <section aria-labelledby="payments">
            <h2 id="payments" className="title-3 mb-3">Paiements</h2>
            {payments === null ? <div className="h-24 animate-pulse rounded-2xl bg-secondary" /> : payments.length ? (
              <ul className="surface divide-y divide-border">
                {payments.map((payment) => {
                  const [label, badge] = PAYMENT_STATUS[payment.status] || ['Inconnu', 'badge-neutral'];
                  return (
                    <li key={payment.reference_id} className="flex items-center justify-between gap-4 p-4">
                      <div className="min-w-0"><p className="font-semibold">{SOURCES[payment.source] || 'Paiement'}</p><p className="truncate text-sm text-muted-foreground">{formatDateTime(payment.paid_at || payment.created_at)}, réf. {payment.reference_id}</p></div>
                      <div className="flex flex-col items-end gap-1"><span className="amount">{formatPrice(payment.amount)}</span><span className={`badge ${badge}`}>{label}</span></div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="surface flex items-center gap-3 p-5 text-muted-foreground"><CreditCard size={20} aria-hidden="true" className="shrink-0" /> {failure || 'Aucun paiement en ligne pour le moment.'}</p>
            )}
          </section>
        </div>
        <div className="space-y-6">
          <section className="surface p-5" aria-labelledby="infos">
            <h2 id="infos" className="title-3">Mes informations</h2>
            <dl className="mt-3 space-y-3 text-[15px]">
              {[['Nom', user?.full_name], ['E-mail', user?.role === 'guest' ? null : user?.email], ['Téléphone', user?.phone]].filter(([, value]) => value).map(([label, value]) => (
                <div key={label}><dt className="text-sm text-muted-foreground">{label}</dt><dd className="break-words font-semibold">{value}</dd></div>
              ))}
            </dl>
            {user?.role === 'guest' ? (
              <p className="notice mt-4 notice-info">Vous utilisez D-BILLET sans compte. Vos billets sont liés à ce téléphone.</p>
            ) : (
              <p className="mt-4 text-sm leading-6 text-muted-foreground">Pour corriger ou supprimer vos données, écrivez à {CONTACT.email}.</p>
            )}
            <button type="button" onClick={async () => { await logout(); navigate('/'); }} className="btn btn-secondary mt-4 w-full !text-destructive"><LogOut size={18} aria-hidden="true" /> Déconnexion</button>
          </section>
          <section className="surface p-5" aria-labelledby="help">
            <h2 id="help" className="title-3">Besoin d'aide ?</h2>
            <div className="mt-2">
              <a href={CONTACT.whatsapp} target="_blank" rel="noopener noreferrer" className="flex min-h-[48px] items-center gap-3 font-semibold hover:text-primary"><MessageCircle size={20} aria-hidden="true" className="text-primary" /> WhatsApp</a>
              <a href={CONTACT.phoneHref} className="flex min-h-[48px] items-center gap-3 font-semibold hover:text-primary"><Phone size={20} aria-hidden="true" className="text-primary" /> {CONTACT.phone}</a>
              <a href={CONTACT.emailHref} className="flex min-h-[48px] items-center gap-3 font-semibold hover:text-primary"><Mail size={20} aria-hidden="true" className="text-primary" /> {CONTACT.email}</a>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

export default AccountPage;
