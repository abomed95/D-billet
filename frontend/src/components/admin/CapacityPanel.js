import { useState } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import { TriangleAlert } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { API_BASE } from '../../lib/api';
import { apiError } from '../../lib/apiError';

const text = (value) => (value == null ? '' : String(value));

/** How many travellers, and vehicles on the ferry, one departure can sell. */
const CapacityPanel = ({ service, seats, vehicles, onSaved }) => {
  const { getAuthHeaders } = useAuth();
  const isFerry = service === 'ferry';
  const [seatLimit, setSeatLimit] = useState(text(seats));
  const [vehicleLimit, setVehicleLimit] = useState(text(vehicles));
  const [saving, setSaving] = useState(false);

  const whole = (value, min) => value !== '' && Number.isInteger(Number(value)) && Number(value) >= min;
  const valid = whole(seatLimit, 1) && (!isFerry || whole(vehicleLimit, 0));
  const changed = seatLimit !== text(seats) || (isFerry && vehicleLimit !== text(vehicles));

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      await axios.put(
        `${API_BASE}/transport-organizer/${service}/settings`,
        { max_passengers_per_trip: Number(seatLimit), ...(isFerry ? { max_vehicles_per_trip: Number(vehicleLimit) } : {}) },
        { headers: getAuthHeaders() }
      );
      toast.success('Capacité enregistrée');
      onSaved();
    } catch (error) {
      toast.error(apiError(error, "La capacité n'a pas été enregistrée."));
    }
    setSaving(false);
  };

  return (
    <form onSubmit={save} className="panel rounded-xl p-6">
      <h3 className="title-3">Capacité par départ</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        {isFerry ? "Pour chaque traversée : l'aller et le retour sont comptés séparément." : 'Nombre de places vendues au maximum pour chaque train.'} Les billets déjà vendus restent valables.
      </p>
      {seats == null && (
        <p className="notice notice-warning mt-4" data-testid={`no-capacity-${service}`}>
          <TriangleAlert size={20} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>Aucune limite n'est réglée : les ventes ne s'arrêtent jamais. Indiquez le nombre réel de places.</span>
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="w-full text-sm font-semibold sm:w-44">
          Voyageurs
          <input type="number" inputMode="numeric" min="1" step="1" value={seatLimit} onChange={(event) => setSeatLimit(event.target.value)} className="field mt-1.5" data-testid={`capacity-${service}`} />
        </label>
        {isFerry && (
          <label className="w-full text-sm font-semibold sm:w-44">
            Véhicules
            <input type="number" inputMode="numeric" min="0" step="1" value={vehicleLimit} onChange={(event) => setVehicleLimit(event.target.value)} className="field mt-1.5" data-testid="capacity-vehicles" />
          </label>
        )}
        <button type="submit" disabled={saving || !valid || !changed} className="btn btn-primary" data-testid={`save-capacity-${service}`}>Enregistrer</button>
      </div>
    </form>
  );
};

export default CapacityPanel;
