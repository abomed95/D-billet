import { useState } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { API_BASE } from '../../lib/api';
import { apiError } from '../../lib/apiError';
import { formatPrice } from '../../lib/format';

const FARES = {
  train: { url: '/transport-organizer/train/settings', key: 'price', hint: 'Par personne, dans les deux sens.' },
  ferry: { url: '/transport-organizer/ferry/settings', key: 'passenger_price', hint: 'Par adulte et par traversée, vers Tadjoura comme vers Obock.' },
};

/** The one fare customers are actually charged for a service. */
const FarePanel = ({ service, price, onSaved }) => {
  const { getAuthHeaders } = useAuth();
  const [value, setValue] = useState(String(price ?? ''));
  const [saving, setSaving] = useState(false);
  const fare = FARES[service];
  const amount = Number(value);
  const valid = Number.isInteger(amount) && amount > 0;

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      await axios.put(`${API_BASE}${fare.url}`, { [fare.key]: amount }, { headers: getAuthHeaders() });
      toast.success(`Nouveau tarif : ${formatPrice(amount)}`);
      onSaved();
    } catch (error) {
      toast.error(apiError(error, "Le tarif n'a pas été enregistré."));
    }
    setSaving(false);
  };

  return (
    <form onSubmit={save} className="panel rounded-xl p-6">
      <h3 className="title-3">Tarif</h3>
      <p className="mt-1 text-sm text-muted-foreground">{fare.hint} Appliqué aux prochaines réservations.</p>
      <div className="mt-4 flex items-end gap-3">
        <label className="flex-1 text-sm font-semibold sm:max-w-[220px]">
          Prix en DJF
          <input type="number" inputMode="numeric" min="1" step="1" value={value} onChange={(event) => setValue(event.target.value)} className="field mt-1.5" data-testid={`fare-${service}`} />
        </label>
        <button type="submit" disabled={saving || !valid || amount === price} className="btn btn-primary" data-testid={`save-fare-${service}`}>Enregistrer</button>
      </div>
    </form>
  );
};

export default FarePanel;
