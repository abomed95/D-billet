import { Plus, X } from 'lucide-react';
import { Input } from '../ui/input';

const DESTINATIONS = ['Tadjoura', 'Obock'];

const crossingsOf = (day) =>
  day.routes?.length
    ? day.routes
    : [{ destination: day.destination || DESTINATIONS[0], departure_time: day.departure_time || '08:00', return_time: day.return_time || '12:00' }];

/** Crossings of one weekday: at most one per destination. */
const FerryCrossings = ({ day, onChange }) => {
  const crossings = crossingsOf(day);
  const free = DESTINATIONS.filter((name) => !crossings.some((crossing) => crossing.destination === name));
  const edit = (index, field, value) =>
    onChange(crossings.map((crossing, position) => (position === index ? { ...crossing, [field]: value } : crossing)));

  return (
    <div className="flex-1 space-y-3">
      {crossings.map((crossing, index) => (
        <div key={crossing.destination} className="flex flex-wrap items-end gap-3">
          <label className="text-sm text-muted-foreground">
            Destination
            <select value={crossing.destination} onChange={(event) => edit(index, 'destination', event.target.value)} className="field mt-1 !w-36" data-testid={`ferry-destination-${day.day}-${index}`}>
              {[crossing.destination, ...free].map((name) => <option key={name}>{name}</option>)}
            </select>
          </label>
          <label className="text-sm text-muted-foreground">
            Départ
            <Input type="time" value={crossing.departure_time} onChange={(event) => edit(index, 'departure_time', event.target.value)} className="mt-1 w-32" />
          </label>
          <label className="text-sm text-muted-foreground">
            Retour
            <Input type="time" value={crossing.return_time} onChange={(event) => edit(index, 'return_time', event.target.value)} className="mt-1 w-32" />
          </label>
          {crossings.length > 1 && (
            <button type="button" onClick={() => onChange(crossings.filter((_, position) => position !== index))} className="flex h-11 w-11 items-center justify-center rounded-lg text-destructive hover:bg-destructive/10" aria-label={`Retirer ${crossing.destination}`}>
              <X size={18} />
            </button>
          )}
        </div>
      ))}
      {free.length > 0 && (
        <button type="button" onClick={() => onChange([...crossings, { ...crossings[0], destination: free[0] }])} className="link inline-flex min-h-[44px] items-center gap-1.5 text-sm" data-testid={`ferry-add-${day.day}`}>
          <Plus size={16} aria-hidden="true" /> Ajouter {free[0]}
        </button>
      )}
    </div>
  );
};

export default FerryCrossings;
