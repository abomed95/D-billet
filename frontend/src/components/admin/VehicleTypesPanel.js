import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import { Car } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { API_BASE } from '../../lib/api';
import { apiError } from '../../lib/apiError';
import { formatPrice } from '../../lib/format';

const URL = `${API_BASE}/transport-organizer/ferry/vehicle-prices`;
const isPrice = (value, min) => value !== '' && Number.isInteger(Number(value)) && Number(value) >= min;
const slug = (name) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const VehicleRow = ({ vehicle, saving, onSave }) => {
  const saved = String(vehicle.price ?? '');
  const [price, setPrice] = useState(saved);
  return (
    <li>
      <form
        className="flex flex-wrap items-center gap-3 py-3"
        onSubmit={(event) => {
          event.preventDefault();
          onSave({ vehicle_type: vehicle.type, price: Number(price) }, `${vehicle.name} : ${Number(price) ? formatPrice(Number(price)) : 'retiré de la vente'}`);
        }}
      >
        <span className="flex min-w-[9rem] flex-1 items-center gap-3 font-semibold">
          <Car size={20} aria-hidden="true" className="shrink-0 text-ferry" />
          <span>
            {vehicle.name}
            {!vehicle.price && <span className="block text-sm font-normal text-muted-foreground">Pas en vente</span>}
          </span>
        </span>
        <input type="number" inputMode="numeric" min="0" step="1" value={price} onChange={(event) => setPrice(event.target.value)} aria-label={`Prix ${vehicle.name} en DJF`} className="field w-28 text-right" />
        <button type="submit" disabled={saving || !isPrice(price, 0) || price === saved} aria-label={`Enregistrer le prix ${vehicle.name}`} className="btn btn-primary">Enregistrer</button>
      </form>
    </li>
  );
};

/** Vehicle categories the ferry carries, each with its fare. */
const VehicleTypesPanel = () => {
  const { getAuthHeaders } = useAuth();
  const [vehicles, setVehicles] = useState(null);
  const [failure, setFailure] = useState('');
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await axios.get(URL, { headers: getAuthHeaders() });
      setVehicles(data.vehicle_types);
      setFailure('');
    } catch (error) {
      setFailure(apiError(error, 'Les catégories de véhicules ne sont pas disponibles.'));
    }
  }, [getAuthHeaders]);

  useEffect(() => { load(); }, [load]);

  // One category at a time, so that a stale screen never overwrites the others.
  const save = async (update, message) => {
    setSaving(true);
    let done = false;
    try {
      const { data } = await axios.put(URL, [update], { headers: getAuthHeaders() });
      setVehicles(data.vehicle_types);
      toast.success(message);
      done = true;
    } catch (error) {
      toast.error(apiError(error, "Le prix n'a pas été enregistré."));
    }
    setSaving(false);
    return done;
  };

  const add = async (event) => {
    event.preventDefault();
    const label = name.trim();
    const type = slug(label);
    if (!type) return toast.error('Indiquez le nom de la catégorie.');
    if (vehicles.some((vehicle) => vehicle.type === type)) return toast.error('Cette catégorie existe déjà : modifiez son prix dans la liste.');
    if (await save({ vehicle_type: type, name: label, price: Number(price) }, `${label} ajouté : ${formatPrice(Number(price))}`)) {
      setName('');
      setPrice('');
    }
    return undefined;
  };

  return (
    <section className="panel rounded-xl p-6" data-testid="vehicle-types">
      <h3 className="title-3">Véhicules</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        Prix par véhicule et par traversée, appliqué aux prochaines réservations. Mettez 0 pour retirer une catégorie de la vente.
      </p>
      {failure && (
        <p className="notice notice-warning mt-4" role="alert">
          <span>{failure}</span>
          <button type="button" onClick={load} className="btn btn-secondary">Réessayer</button>
        </p>
      )}
      {vehicles && (
        <>
          {vehicles.length > 0
            ? <ul className="mt-3 divide-y divide-border">{vehicles.map((vehicle) => <VehicleRow key={`${vehicle.type}-${vehicle.price}`} vehicle={vehicle} saving={saving} onSave={save} />)}</ul>
            : <p className="mt-4 text-sm">Aucune catégorie : les clients ne peuvent pas encore réserver de véhicule.</p>}
          <form onSubmit={add} className="mt-4 flex flex-wrap items-end gap-3 border-t border-border pt-4">
            <label className="min-w-[10rem] flex-1 text-sm font-semibold">
              Nouvelle catégorie
              <input value={name} onChange={(event) => setName(event.target.value)} maxLength={60} placeholder="Ex. : Camionnette" className="field mt-1.5" data-testid="new-vehicle-name" />
            </label>
            <label className="w-28 text-sm font-semibold">
              Prix en DJF
              <input type="number" inputMode="numeric" min="1" step="1" value={price} onChange={(event) => setPrice(event.target.value)} className="field mt-1.5" data-testid="new-vehicle-price" />
            </label>
            <button type="submit" disabled={saving || !name.trim() || !isPrice(price, 1)} className="btn btn-primary" data-testid="add-vehicle-type">Ajouter</button>
          </form>
        </>
      )}
    </section>
  );
};

export default VehicleTypesPanel;
