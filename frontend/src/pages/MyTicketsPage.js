import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Ticket, WifiOff } from 'lucide-react';
import EmptyState from '../components/EmptyState';
import TicketRow from '../components/TicketRow';
import { formatDateTime } from '../lib/format';
import { isUpcoming } from '../lib/ticketStatus';
import { useTickets } from '../lib/useTickets';

const MyTicketsPage = () => {
  const { tickets, offlineSince, reload } = useTickets();
  const [tab, setTab] = useState('upcoming');

  const all = tickets || [];
  const upcoming = all.filter(isUpcoming).sort((a, b) => (a.event_date || '').localeCompare(b.event_date || ''));
  const history = all.filter((ticket) => !isUpcoming(ticket)).sort((a, b) => (b.event_date || '').localeCompare(a.event_date || ''));
  const shown = tab === 'upcoming' ? upcoming : history;

  return (
    <div className="container-page max-w-3xl py-8 md:py-12">
      <h1 className="title-2">Mes billets</h1>
      {offlineSince && (
        <p className="notice mt-5 notice-warning" role="status">
          <WifiOff size={20} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>Connexion impossible. {offlineSince === 'never' ? "Aucun billet n'est encore enregistré sur ce téléphone." : `Voici vos billets enregistrés le ${formatDateTime(offlineSince)}.`} <button type="button" onClick={reload} className="font-bold underline">Réessayer</button></span>
        </p>
      )}
      <div role="group" aria-label="Filtrer les billets" className="mt-5 grid grid-cols-2 gap-1 rounded-xl bg-secondary p-1 sm:inline-grid sm:min-w-[320px]">
        {[['upcoming', 'À venir', upcoming.length], ['history', 'Historique', history.length]].map(([id, label, count]) => (
          <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)} className={`min-h-[44px] rounded-lg px-4 text-sm font-bold ${tab === id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`} data-testid={`tab-${id}`}>{label} ({count})</button>
        ))}
      </div>
      <div className="mt-5">
        {tickets === null ? (
          <div className="space-y-3" role="status" aria-label="Chargement des billets">{[0, 1, 2].map((i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-secondary" />)}</div>
        ) : shown.length ? (
          <div className="surface divide-y divide-border overflow-hidden">{shown.map((ticket) => <TicketRow key={ticket.id} ticket={ticket} />)}</div>
        ) : (
          <EmptyState icon={Ticket} title={tab === 'upcoming' ? 'Aucun billet à venir' : 'Aucun billet passé'} action={tab === 'upcoming' && <Link to="/" className="btn btn-primary">Réserver</Link>}>
            {tab === 'upcoming' ? 'Vos prochains voyages et événements apparaîtront ici.' : 'Vos billets utilisés, expirés ou annulés apparaîtront ici.'}
          </EmptyState>
        )}
      </div>
    </div>
  );
};

export default MyTicketsPage;
