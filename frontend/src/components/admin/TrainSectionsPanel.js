import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { API_BASE } from '../../lib/api';
import { apiError } from '../../lib/apiError';

const URL = `${API_BASE}/transport-organizer/train/sections`;

const SectionRow = ({ section, saving, onSave }) => {
  const [form, setForm] = useState(section);
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const price = Number(form.price);
  const valid = Number.isInteger(price) && price > 0 && form.departure_time && form.arrival_time;
  const changed = ['price', 'departure_time', 'arrival_time', 'active'].some((key) => String(form[key]) !== String(section[key]));
  const name = `${section.departure} vers ${section.arrival}`;

  return (
    <li>
      <form
        className="flex flex-wrap items-end gap-3 py-4"
        data-testid={`section-${section.id}`}
        onSubmit={(event) => {
          event.preventDefault();
          onSave(section.id, { price, departure_time: form.departure_time, arrival_time: form.arrival_time, active: form.active }, name);
        }}
      >
        <label className="flex min-h-[44px] min-w-[15rem] flex-1 items-center gap-3 font-semibold">
          <input type="checkbox" checked={form.active} onChange={(event) => set('active', event.target.checked)} className="h-5 w-5 shrink-0 accent-primary" />
          <span>{section.departure} → {section.arrival}{!section.active && <span className="block text-sm font-normal text-muted-foreground">Pas en vente</span>}</span>
        </label>
        <label className="text-sm text-muted-foreground">Départ<input type="time" value={form.departure_time} onChange={(event) => set('departure_time', event.target.value)} className="field mt-1 !w-36" /></label>
        <label className="text-sm text-muted-foreground">Arrivée<input type="time" value={form.arrival_time} onChange={(event) => set('arrival_time', event.target.value)} className="field mt-1 !w-36" /></label>
        <label className="text-sm text-muted-foreground">Prix en DJF<input type="number" inputMode="numeric" min="1" step="1" value={form.price} onChange={(event) => set('price', event.target.value)} className="field mt-1 !w-28" /></label>
        <button type="submit" disabled={saving || !valid || !changed} aria-label={`Enregistrer ${name}`} className="btn btn-primary">Enregistrer</button>
      </form>
    </li>
  );
};

/** Hours and fare of each stretch of the line; unticked ones are not sold. */
const TrainSectionsPanel = () => {
  const { getAuthHeaders } = useAuth();
  const [sections, setSections] = useState(null);
  const [failure, setFailure] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await axios.get(URL, { headers: getAuthHeaders() });
      setSections(data.sections);
      setFailure('');
    } catch (error) {
      setFailure(apiError(error, 'Les trajets ne sont pas disponibles.'));
    }
  }, [getAuthHeaders]);

  useEffect(() => { load(); }, [load]);

  const save = async (id, update, name) => {
    setSaving(true);
    try {
      const { data } = await axios.put(`${URL}/${id}`, update, { headers: getAuthHeaders() });
      setSections(data.sections);
      toast.success(`${name} : enregistré`);
    } catch (error) {
      toast.error(apiError(error, "Le trajet n'a pas été enregistré."));
    }
    setSaving(false);
  };

  return (
    <section className="panel rounded-xl p-6" data-testid="train-sections">
      <h3 className="title-3">Trajets, horaires et tarifs</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        Relevés sur le site de l'exploitant (passenger.edrsc.com) le 26 décembre 2026, tarif djiboutien arrondi au franc supérieur. Vérifiez-les régulièrement : ils changent avec le cours du birr. Décochez un trajet pour le retirer de la vente.
      </p>
      {failure && (
        <p className="notice notice-warning mt-4" role="alert">
          <span>{failure}</span>
          <button type="button" onClick={load} className="btn btn-secondary">Réessayer</button>
        </p>
      )}
      {sections && [['Jours pairs, vers Dire Dawa', true], ['Jours impairs, vers Djibouti', false]].map(([title, outbound]) => (
        <div key={title} className="mt-5">
          <h4 className="font-bold text-primary">{title}</h4>
          <ul className="divide-y divide-border">
            {sections.filter((section) => section.outbound === outbound).map((section) => <SectionRow key={`${section.id}-${JSON.stringify(section)}`} section={section} saving={saving} onSave={save} />)}
          </ul>
        </div>
      ))}
      <p className="mt-4 text-sm text-muted-foreground">Le 1er du mois n'est pas en vente : après un 31, le sens du train doit être confirmé par l'exploitant.</p>
    </section>
  );
};

export default TrainSectionsPanel;
