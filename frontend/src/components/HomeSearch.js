import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarDays, Search, Ship, TrainFront } from 'lucide-react';
import { CATEGORIES } from '../lib/catalog';
import { todayIso } from '../lib/format';

const MODES = [
  { id: 'events', label: 'Événements', icon: CalendarDays },
  { id: 'train', label: 'Train', icon: TrainFront },
  { id: 'ferry', label: 'Ferry', icon: Ship },
];

/** One search bar for the three services; each keeps only its useful fields. */
const HomeSearch = () => {
  const navigate = useNavigate();
  const [mode, setMode] = useState('events');

  const submit = (event) => {
    event.preventDefault();
    const query = new URLSearchParams();
    new FormData(event.currentTarget).forEach((value, key) => {
      if (value && !(key === 'passagers' && value === '1')) query.set(key, value);
    });
    const text = query.toString();
    navigate(`/${mode}${text ? `?${text}` : ''}`);
  };

  return (
    <form onSubmit={submit} role="search" className="rounded-2xl bg-card p-3 text-foreground shadow-[0_30px_60px_-24px_rgba(0,0,0,0.65)] sm:p-4" data-testid="home-search">
      <div role="group" aria-label="Que voulez-vous réserver ?" className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1 sm:inline-grid">
        {MODES.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" aria-pressed={mode === id} onClick={() => setMode(id)} data-testid={`search-${id}`} className={`flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-2 text-sm font-bold transition-colors sm:px-5 ${mode === id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
            <Icon size={18} aria-hidden="true" className="hidden min-[400px]:block" /> {label}
          </button>
        ))}
      </div>
      <div className="mt-3 grid gap-3 sm:mt-4 md:grid-cols-[1.4fr_1fr_1fr_auto] md:items-end" key={mode}>
        {mode === 'events' && (
          <>
            <label className="block"><span className="field-label">Événement ou lieu</span><input name="q" type="search" className="field" placeholder="Concert, match, salle…" autoComplete="off" data-testid="search-input" /></label>
            <label className="block"><span className="field-label">Catégorie</span>
              <select name="category" className="field"><option value="">Toutes</option>{CATEGORIES.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}</select>
            </label>
          </>
        )}
        {mode === 'train' && (
          <label className="block"><span className="field-label">Destination</span>
            <select name="destination" className="field"><option value="">Toutes</option><option>Ali Sabieh</option><option>Dire Dawa</option><option value="Djibouti (Nagad)">Djibouti (Nagad)</option><option>Holl-Holl</option></select>
          </label>
        )}
        {mode === 'ferry' && (
          <label className="block"><span className="field-label">Destination</span>
            <select name="destination" className="field"><option value="">Tadjoura ou Obock</option><option>Tadjoura</option><option>Obock</option></select>
          </label>
        )}
        <label className="block"><span className="field-label">Date</span><input name="date" type="date" min={todayIso()} className="field appearance-none" /></label>
        {mode !== 'events' && <label className="block"><span className="field-label">Voyageurs</span><input name="passagers" type="number" inputMode="numeric" min="1" max="10" defaultValue="1" className="field" /></label>}
        <button type="submit" className="btn btn-primary w-full" data-testid="search-submit"><Search size={18} aria-hidden="true" /> Explorer</button>
      </div>
    </form>
  );
};

export default HomeSearch;
