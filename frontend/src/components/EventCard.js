import { Link } from 'react-router-dom';
import { MapPin } from 'lucide-react';
import { categoryLabel } from '../lib/catalog';
import { dayParts, formatPrice, plural } from '../lib/format';
import { slugify } from '../lib/seo';

export const eventPath = (event) => `/events/${event.id}/${event.slug || slugify(event.title)}`;

export const Availability = ({ event }) => {
  const left = event.available_tickets;
  if (left == null) return null;
  if (left <= 0) return <span className="badge badge-danger">Complet</span>;
  if (event.low_stock) return <span className="badge badge-warning">Plus que {plural(left, 'place')}</span>;
  return <span className="badge badge-success">{plural(left, 'place disponible', 'places disponibles')}</span>;
};

const EventCard = ({ event }) => {
  const { weekday, day, month } = dayParts(event.date);
  return (
    <Link to={eventPath(event)} className="surface lift group flex flex-col overflow-hidden" data-testid={`event-card-${event.id}`}>
      <div className="relative aspect-[16/10] overflow-hidden bg-event">
        <img
          src={event.image_url || '/illustrations/event.svg'}
          alt=""
          loading="lazy"
          className="lift-zoom h-full w-full object-cover"
        />
        <div className="absolute left-3 top-3 min-w-[56px] rounded-xl bg-white px-2 py-1.5 text-center leading-tight text-navy">
          <span className="block text-xs font-semibold">{weekday}</span>
          <span className="block text-xl font-extrabold">{day}</span>
          <span className="block text-xs font-semibold">{month}</span>
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div>
          <p className="text-sm font-semibold text-primary">{categoryLabel(event.category)}</p>
          <h3 className="title-3 mt-0.5 line-clamp-2">{event.title}</h3>
          <p className="mt-1.5 flex items-center gap-1.5 text-sm text-muted-foreground">
            <MapPin size={15} aria-hidden="true" className="shrink-0" />
            <span className="truncate">{event.venue}{event.time ? `, ${event.time}` : ''}</span>
          </p>
        </div>
        <div className="mt-auto flex flex-wrap items-end justify-between gap-2 pt-1">
          <p className="text-sm text-muted-foreground">
            {event.min_price > 0 ? <>Dès <span className="amount text-base text-foreground">{formatPrice(event.min_price)}</span></> : <span className="amount text-base text-foreground">Gratuit</span>}
          </p>
          <Availability event={event} />
        </div>
      </div>
    </Link>
  );
};

export default EventCard;
