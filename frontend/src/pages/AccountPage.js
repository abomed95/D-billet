import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { ArrowRight, CalendarDays, CreditCard, LogOut, Mail, MessageCircle, Phone, Ship, Ticket, TrainFront, UserPlus } from 'lucide-react';
import LegalLinks from '../components/LegalLinks';
import TicketRow from '../components/TicketRow';
import { useAuth } from '../context/AuthContext';
import { API_BASE } from '../lib/api';
import { apiError } from '../lib/apiError';
import { serviceOf } from '../lib/catalog';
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
const SHORTCUTS = [
  ['/train', 'Train', TrainFront, 'text-train'],
  ['/ferry', 'Ferry', Ship, 'text-ferry'],
  ['/events', 'Événements', CalendarDays, 'text-event'],
  ['/my-tickets', 'Mes billets', Ticket, 'text-primary'],
];
const PAYMENTS_SHOWN = 5;

const AccountPage = () => {
  const { user, getAuthHeaders, logout } = useAuth();
  const navigate = useNavigate();
  const { tickets } = useTickets();
  const [payments, setPayments] = useState(null);
  const [failure, setFailure] = useState('');
  const [allPayments, setAllPayments] = useState(false);
  const guest = user?.role === 'guest';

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
      <header className="flex items-center gap-4">
        <span aria-hidden="true" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-primary text-2xl font-extrabold text-primary-foreground">{user?.full_name?.charAt(0).toUpperCase() || 'D'}</span>
        <div className="min-w-0">
          <h1 className="title-2 truncate">Bonjour{user?.full_name ? `, ${user.full_name.split(' ')[0]}` : ''}</h1>
          <p className="truncate text-muted-foreground">{guest ? 'Achat sans compte' : user?.email || user?.phone}</p>
        </div>
      </header>

      <nav aria-label="Accès rapide" className="mt-6 grid grid-cols-4 gap-2 sm:gap-4">
        {SHORTCUTS.map(([to, label, Icon, color]) => (
          <Link key={to} to={to} className="surface flex min-h-[84px] flex-col items-center justify-center gap-2 px-1 py-3 text-center text-xs font-bold hover:border-primary sm:text-sm">
            <Icon size={24} aria-hidden="true" className={color} /> {label}
          </Link>
        ))}
      </nav>

      <div className="mt-8 grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="space-y-8">
          <section aria-labelledby="next">
            <div className="mb-3 flex items-center justify-between gap-3"><h2 id="next" className="title-3">Prochains billets</h2><Link to="/my-tickets" className="link inline-flex min-h-[44px] shrink-0 items-center gap-1.5">Tout voir <ArrowRight size={16} aria-hidden="true" /></Link></div>
            {tickets === null ? <div className="h-24 animate-pulse rounded-2xl bg-secondary" /> : upcoming.length ? (
              <div className="surface divide-y divide-border overflow-hidden">{upcoming.slice(0, 3).map((ticket) => <TicketRow key={ticket.id} ticket={ticket} />)}</div>
            ) : (
              <div className="surface flex items-center justify-between gap-4 p-4">
                <p className="flex items-center gap-3 text-muted-foreground"><Ticket size={20} aria-hidden="true" className="shrink-0" /> Aucun billet à venir</p>
                <Link to="/" className="btn btn-primary shrink-0">Réserver</Link>
              </div>
            )}
          </section>
          <section aria-labelledby="payments">
            <h2 id="payments" className="title-3 mb-3">Paiements</h2>
            {payments === null ? <div className="h-24 animate-pulse rounded-2xl bg-secondary" /> : payments.length ? (
              <>
              <ul className="surface divide-y divide-border">
                {(allPayments ? payments : payments.slice(0, PAYMENTS_SHOWN)).map((payment) => {
                  const [label, badge] = PAYMENT_STATUS[payment.status] || ['Inconnu', 'badge-neutral'];
                  const service = serviceOf({ type: payment.source });
                  return (
                    <li key={payment.reference_id} className="p-4">
                      <div className="flex items-center gap-3">
                        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-secondary ${service.text}`}><service.icon size={20} aria-hidden="true" /></span>
                        <div className="min-w-0 flex-1"><p className="font-semibold">{service.label}</p><p className="text-sm text-muted-foreground">{formatDateTime(payment.paid_at || payment.created_at)}</p></div>
                        <div className="flex shrink-0 flex-col items-end gap-1"><span className="amount">{formatPrice(payment.amount)}</span><span className={`badge ${badge}`}>{label}</span></div>
                      </div>
                      <p className="mt-2 break-all text-xs text-muted-foreground">Réf. {payment.reference_id}</p>
                    </li>
                  );
                })}
              </ul>
              {!allPayments && payments.length > PAYMENTS_SHOWN && <button type="button" onClick={() => setAllPayments(true)} className="btn btn-secondary mt-3 w-full">Voir les {payments.length} paiements</button>}
              </>
            ) : (
              <p className="surface flex items-center gap-3 p-5 text-muted-foreground"><CreditCard size={20} aria-hidden="true" className="shrink-0" /> {failure || 'Aucun paiement en ligne pour le moment.'}</p>
            )}
          </section>
        </div>
        <div className="space-y-6">
          <section className="surface p-5" aria-labelledby="infos">
            <h2 id="infos" className="title-3">Mes informations</h2>
            <dl className="mt-3 space-y-3 text-[15px]">
              {[['Nom', user?.full_name], ['E-mail', guest ? null : user?.email], ['Téléphone', user?.phone]].filter(([, value]) => value).map(([label, value]) => (
                <div key={label}><dt className="text-sm text-muted-foreground">{label}</dt><dd className="break-words font-semibold">{value}</dd></div>
              ))}
            </dl>
            {guest ? (
              <>
              <p className="notice mt-4 notice-info">Vous utilisez D-BILLET sans compte. Vos billets sont liés à ce téléphone : enregistrez-les en PDF avant de vous déconnecter ou de créer un compte.</p>
              <Link to="/auth" className="btn btn-primary mt-4 w-full"><UserPlus size={18} aria-hidden="true" /> Créer un compte</Link>
              </>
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
          <section className="surface p-5" aria-labelledby="legal">
            <h2 id="legal" className="title-3 mb-1">Informations utiles</h2>
            <LegalLinks before={[['/aide', "Centre d'aide"], ['/a-propos', 'À propos de D-BILLET']]} />
          </section>
        </div>
      </div>
    </div>
  );
};

export default AccountPage;
