import { Link } from 'react-router-dom';
import { Car, ChevronRight } from 'lucide-react';
import { serviceOf } from '../lib/catalog';
import { formatDayShort } from '../lib/format';
import { TICKET_STATUS, ticketStatus } from '../lib/ticketStatus';

const TicketRow = ({ ticket }) => {
  const service = serviceOf(ticket);
  const status = TICKET_STATUS[ticketStatus(ticket)];
  const who = ticket.plate_number || ticket.passenger_name || ticket.ticket_type;
  const Icon = ticket.plate_number ? Car : service.icon;
  return (
    <Link to={`/ticket/${ticket.id}`} className="flex items-center gap-4 p-4 hover:bg-muted" data-testid={`ticket-${ticket.id}`}>
      <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-primary-foreground ${service.bg}`}><Icon size={22} aria-label={ticket.plate_number ? 'Véhicule' : service.label} /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-bold">{ticket.event_title}</span>
        <span className="block text-sm text-muted-foreground">{formatDayShort(ticket.event_date)}{ticket.event_time && `, ${ticket.event_time}`}{who && ` · ${who}`}</span>
        <span className={`badge mt-1.5 ${status.badge}`}>{status.label}</span>
      </span>
      <ChevronRight size={20} aria-hidden="true" className="shrink-0 text-muted-foreground" />
    </Link>
  );
};

export default TicketRow;
