import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import axios from 'axios';
import { QRCodeSVG } from 'qrcode.react';
import { ArrowLeft, Download, MessageCircle, Share2, TicketX, WifiOff } from 'lucide-react';
import Backdrop from '../components/Backdrop';
import { toast } from 'sonner';
import EmptyState from '../components/EmptyState';
import { useAuth } from '../context/AuthContext';
import { API_BASE } from '../lib/api';
import { apiError } from '../lib/apiError';
import { serviceOf } from '../lib/catalog';
import { formatDateTime, formatDayLong, formatPrice } from '../lib/format';
import { cachedTicket } from '../lib/ticketCache';
import { TICKET_STATUS, ticketStatus } from '../lib/ticketStatus';

const Info = ({ label, children, wide }) => (children ? <div className={wide ? 'col-span-2' : ''}><dt className="text-sm text-muted-foreground">{label}</dt><dd className="font-bold">{children}</dd></div> : null);

const TicketViewPage = () => {
  const { id } = useParams();
  const { user, token, getAuthHeaders } = useAuth();
  const [ticket, setTicket] = useState(null);
  const [state, setState] = useState('loading'); // loading | ready | offline | missing | error
  const [downloading, setDownloading] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await axios.get(`${API_BASE}/tickets/${encodeURIComponent(id)}/view`);
      setTicket(data);
      setState('ready');
    } catch (error) {
      if (error.response?.status === 404) {
        setState('missing');
        return;
      }
      const saved = cachedTicket(id);
      setTicket(saved);
      setState(saved ? 'offline' : 'error');
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (state === 'loading') return <div className="container-page max-w-md py-10"><div className="h-[560px] animate-pulse rounded-3xl bg-secondary" role="status" aria-label="Chargement du billet" /></div>;
  if (!ticket) {
    return (
      <div className="container-page max-w-xl py-16">
        <EmptyState icon={state === 'missing' ? TicketX : WifiOff} title={state === 'missing' ? 'Billet introuvable' : 'Billet indisponible hors ligne'} action={state === 'missing' ? <Link to="/my-tickets" className="btn btn-primary">Mes billets</Link> : <button type="button" onClick={load} className="btn btn-primary">Réessayer</button>}>
          {state === 'missing' ? "Vérifiez le lien reçu, ou retrouvez vos billets dans votre espace." : "Ce billet n'est pas enregistré sur ce téléphone. Connectez-vous à internet pour l'afficher."}
        </EmptyState>
      </div>
    );
  }

  const status = ticketStatus(ticket);
  const { label, badge, hint } = TICKET_STATUS[status];
  const service = serviceOf(ticket);
  const isTrip = ticket.type === 'train' || ticket.type === 'ferry';
  const reference = ticket.id.slice(0, 8).toUpperCase();
  const url = `${window.location.origin}/ticket/${ticket.id}`;
  const message = `Mon billet D-BILLET : ${ticket.event_title}, ${formatDayLong(ticket.event_date)}${ticket.event_time ? ` à ${ticket.event_time}` : ''}. ${url}`;

  const download = async () => {
    setDownloading(true);
    try {
      const { data } = await axios.get(`${API_BASE}/tickets/${ticket.id}/pdf`, { headers: getAuthHeaders(), responseType: 'blob' });
      const href = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = href;
      link.download = `billet-${reference}.pdf`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch (error) {
      toast.error(error.response?.status === 403 ? "Ce billet appartient à un autre compte." : apiError(error, "Le PDF n'a pas pu être téléchargé."));
    } finally {
      setDownloading(false);
    }
  };

  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: 'Billet D-BILLET', text: message });
      else {
        await navigator.clipboard.writeText(url);
        toast.success('Lien du billet copié');
      }
    } catch (error) {
      if (error.name !== 'AbortError') toast.error("Le partage n'a pas fonctionné.");
    }
  };

  return (
    <div className="container-page max-w-md py-6 md:py-10">
      <Link to={user ? '/my-tickets' : '/'} className="link inline-flex min-h-[44px] items-center gap-2" data-testid="back-btn"><ArrowLeft size={18} aria-hidden="true" /> {user ? 'Mes billets' : 'Accueil'}</Link>
      {state === 'offline' && <p className="notice my-3 notice-warning" role="status"><WifiOff size={20} aria-hidden="true" className="mt-0.5 shrink-0" /> Billet affiché depuis votre téléphone. Son statut sera actualisé à la prochaine connexion.</p>}

      <article className="mt-2 overflow-hidden rounded-3xl bg-card shadow-[0_24px_48px_-24px_rgba(0,0,0,0.35)]" data-testid="ticket-card" data-status={status}>
        <header className="relative p-6">
          <Backdrop photo={service.id} priority />
          <span aria-hidden="true" className={`absolute inset-x-0 top-0 h-1.5 ${service.bg}`} />
          <p className={`relative flex items-center gap-2 font-semibold ${service.text}`}><service.icon size={18} aria-hidden="true" /> {service.label}</p>
          <h1 className="relative mt-2 text-2xl font-extrabold leading-tight">{ticket.event_title}</h1>
        </header>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-4 p-6 pb-4">
          <Info label="Date" wide>{formatDayLong(ticket.event_date)}</Info>
          <Info label={isTrip ? 'Départ' : 'Heure'}>{ticket.event_time}</Info>
          <Info label={ticket.trip_type ? 'Sens' : 'Billet'}>{ticket.trip_type ? (ticket.trip_type === 'aller' ? 'Aller' : 'Retour vers Djibouti') : ticket.ticket_type}</Info>
          <Info label={isTrip ? 'Embarquement' : 'Lieu'} wide>{ticket.trip_type === 'retour' ? ticket.destination : ticket.event_venue}</Info>
          <Info label="Voyageur">{ticket.passenger_name}</Info>
          <Info label="Véhicule" wide>{ticket.plate_number && ticket.ticket_type.replace('Véhicule - ', '')}</Info>
          <Info label="Immatriculation">{ticket.plate_number}</Info>
          <Info label="Prix">{ticket.price > 0 ? formatPrice(ticket.price) : 'Gratuit'}</Info>
        </dl>
        <div className="perforation"><i /><i /></div>
        <div className="flex flex-col items-center px-6 pb-7 pt-3 text-center">
          <span className={`badge !px-4 !py-1.5 !text-sm ${badge}`} data-testid="ticket-status">{label}</span>
          {status === 'valid' ? (
            // Black on white with a quiet zone: what scanners read best.
            <div className="mt-4 bg-white p-3"><QRCodeSVG value={ticket.qr_code_data} size={232} level="M" marginSize={2} title="QR code du billet" data-testid="ticket-qr" /></div>
          ) : (
            <p className="mt-4 flex min-h-[120px] items-center font-semibold text-muted-foreground">{hint}</p>
          )}
          {status === 'valid' && <p className="text-sm text-muted-foreground">{hint}</p>}
          {ticket.used_at && <p className="mt-1 text-sm text-muted-foreground">Contrôlé le {formatDateTime(ticket.used_at)}</p>}
          <p className="mt-3 text-sm">Référence <strong className="tracking-wide">{reference}</strong></p>
        </div>
      </article>

      {['valid', 'used'].includes(status) && (
        <div className="mt-6 grid gap-3">
          {token && <button type="button" onClick={download} disabled={downloading} className="btn btn-primary" data-testid="download-pdf-btn"><Download size={18} aria-hidden="true" /> {downloading ? 'Préparation du PDF…' : 'Télécharger en PDF'}</button>}
          {status === 'valid' && (
            <div className="grid grid-cols-2 gap-3">
              <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" className="btn btn-secondary" data-testid="whatsapp-btn"><MessageCircle size={18} aria-hidden="true" /> WhatsApp</a>
              <button type="button" onClick={share} className="btn btn-secondary"><Share2 size={18} aria-hidden="true" /> Partager</button>
            </div>
          )}
          {status === 'valid' && <p className="text-center text-sm leading-6 text-muted-foreground">Ne partagez ce billet qu'avec la personne qui va l'utiliser : le QR code ne passe qu'une fois.</p>}
        </div>
      )}
    </div>
  );
};

export default TicketViewPage;
