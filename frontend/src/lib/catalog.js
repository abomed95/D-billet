import { Clapperboard, Mic2, Music, Ship, Ticket, TrainFront, Trophy } from 'lucide-react';

/** Event categories, as stored by the API. */
export const CATEGORIES = [
  { id: 'concerts', label: 'Concerts', icon: Music },
  { id: 'cinema', label: 'Cinéma', icon: Clapperboard },
  { id: 'football', label: 'Football', icon: Trophy },
  { id: 'conferences', label: 'Conférences', icon: Mic2 },
];

/** "Loisirs" groups two stored categories; it is not a category of its own. */
const GROUPS = { loisirs: ['cinema', 'football'] };

export const matchesCategory = (event, filter) =>
  !filter || (GROUPS[filter] ? GROUPS[filter].includes(event.category) : event.category === filter);

export const categoryLabel = (id) =>
  id === 'loisirs' ? 'Loisirs' : CATEGORIES.find((c) => c.id === id)?.label || 'Événement';

/** Look and words for each ticket type. */
export const serviceOf = (ticket) => {
  if (ticket?.type === 'train') return { id: 'train', label: 'Train', icon: TrainFront, bg: 'bg-train', text: 'text-train' };
  if (ticket?.type === 'ferry') return { id: 'ferry', label: 'Ferry', icon: Ship, bg: 'bg-ferry', text: 'text-ferry' };
  return { id: 'event', label: 'Événement', icon: Ticket, bg: 'bg-event', text: 'text-event' };
};
