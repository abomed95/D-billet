/**
 * Keeps the customer's paid tickets on the phone, so the QR code still shows
 * with no network. Only what the ticket screen displays is kept: no identity
 * document, no phone number. Cleared on logout.
 */
const KEY = 'dbillet_tickets';
const FIELDS = [
  'id', 'type', 'event_title', 'event_date', 'event_time', 'event_venue', 'destination',
  'trip_type', 'ticket_type', 'passenger_name', 'plate_number', 'status', 'price', 'qr_code_data',
  'used_at', 'created_at',
];

const read = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
};

export const cacheTickets = (userId, tickets) => {
  const items = tickets
    .filter((ticket) => ['valid', 'used'].includes(ticket.status))
    .map((ticket) => Object.fromEntries(FIELDS.filter((f) => ticket[f] != null).map((f) => [f, ticket[f]])));
  try {
    localStorage.setItem(KEY, JSON.stringify({ userId, savedAt: new Date().toISOString(), items }));
  } catch {
    /* storage full or blocked: the online screens still work */
  }
};

export const cachedTickets = (userId) => {
  const cache = read();
  return cache.userId && cache.userId === userId ? cache : { items: [] };
};

/** Lookup by id: the ids are unguessable, and only this phone's owner put them here. */
export const cachedTicket = (id) => read().items?.find((ticket) => ticket.id === id) || null;

export const clearTicketCache = () => {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
};
