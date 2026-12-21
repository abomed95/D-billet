import { todayIso } from './format';

export const TICKET_STATUS = {
  valid: { label: 'Valide', badge: 'badge-success', hint: "Présentez ce QR code au contrôle." },
  used: { label: 'Utilisé', badge: 'badge-neutral', hint: 'Ce billet a déjà été contrôlé.' },
  pending: { label: 'Paiement en attente', badge: 'badge-warning', hint: "Ce billet n'est pas encore payé : il ne permet pas d'entrer ni d'embarquer." },
  cancelled: { label: 'Annulé', badge: 'badge-danger', hint: "Ce billet est annulé et n'est plus accepté au contrôle." },
  expired: { label: 'Expiré', badge: 'badge-neutral', hint: 'La date de ce billet est passée.' },
};

/**
 * The status a customer should read. The API never stores "expired": it is
 * derived here, one day after the date so a night event keeps its ticket.
 */
export const ticketStatus = (ticket) => {
  const status = ticket?.status;
  if (status === 'valid') {
    return ticket.event_date && ticket.event_date.slice(0, 10) < todayIso(-1) ? 'expired' : 'valid';
  }
  return TICKET_STATUS[status] ? status : 'cancelled';
};

export const isUpcoming = (ticket) =>
  ['valid', 'pending'].includes(ticketStatus(ticket)) &&
  (!ticket.event_date || ticket.event_date.slice(0, 10) >= todayIso(-1));
