import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Mail, Phone } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../context/AuthContext';
import { API_BASE } from '../../lib/api';
import { apiError } from '../../lib/apiError';
import { formatDateTime } from '../../lib/format';

const STATUS = { new: 'Nouvelle', contacted: 'Contactée', accepted: 'Acceptée', declined: 'Refusée' };
const ACTIVITY = { concerts: 'Concerts', cinema: 'Cinéma', football: 'Football et sport', conferences: 'Conférences', transport: 'Transport', autre: 'Autre' };

const AdminPartners = () => {
  const { getAuthHeaders } = useAuth();
  const [requests, setRequests] = useState(null);
  const [filter, setFilter] = useState('');
  const [failure, setFailure] = useState('');

  const load = useCallback(async () => {
    setFailure('');
    try {
      const { data } = await axios.get(`${API_BASE}/admin/partner-requests`, { headers: getAuthHeaders() });
      setRequests(data);
    } catch (error) {
      setRequests([]);
      setFailure(apiError(error, 'Les demandes ne sont pas disponibles.'));
    }
  }, [getAuthHeaders]);

  useEffect(() => {
    load();
  }, [load]);

  const update = async (request, status) => {
    try {
      await axios.put(`${API_BASE}/admin/partner-requests/${request.id}`, { status }, { headers: getAuthHeaders() });
      setRequests((list) => list.map((item) => (item.id === request.id ? { ...item, status } : item)));
      toast.success(`${request.organization} : ${STATUS[status].toLowerCase()}`);
    } catch (error) {
      toast.error(apiError(error, "Le statut n'a pas été enregistré."));
    }
  };

  const shown = (requests || []).filter((request) => !filter || request.status === filter);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="title-2">Demandes de partenariat</h1>
        <p className="mt-1 max-w-2xl leading-7 text-muted-foreground">Accepter une demande ne crée pas le compte : ouvrez l'espace organisateur depuis « Utilisateurs ».</p>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrer par statut">
        {[['', 'Toutes'], ...Object.entries(STATUS)].map(([key, label]) => <button key={key} type="button" className="chip" aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}
      </div>
      {requests === null ? <div className="h-48 animate-pulse rounded-2xl bg-secondary" role="status" aria-label="Chargement" /> : shown.length ? (
        <ul className="grid gap-4 lg:grid-cols-2">
          {shown.map((request) => (
            <li key={request.id} className="surface flex flex-col p-5" data-testid="partner-request">
              <div className="flex items-start justify-between gap-3"><div><h2 className="title-3">{request.organization}</h2><p className="text-sm text-muted-foreground">{request.full_name}, {ACTIVITY[request.activity] || request.activity}</p></div><span className="text-right text-sm text-muted-foreground">{formatDateTime(request.created_at)}</span></div>
              {request.message && <p className="mt-3 whitespace-pre-line leading-7">{request.message}</p>}
              <div className="mt-3 flex flex-wrap gap-x-5"><a href={`tel:${request.phone.replace(/\s/g, '')}`} className="link inline-flex min-h-[44px] items-center gap-2"><Phone size={17} aria-hidden="true" /> {request.phone}</a>{request.email && <a href={`mailto:${request.email}`} className="link inline-flex min-h-[44px] items-center gap-2 break-all"><Mail size={17} aria-hidden="true" /> {request.email}</a>}</div>
              <label className="mt-auto flex items-center gap-3 border-t border-border pt-4"><span className="text-sm font-semibold">Statut</span><select className="field" value={request.status} onChange={(event) => update(request, event.target.value)}>{Object.entries(STATUS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            </li>
          ))}
        </ul>
      ) : (
        <p className="surface p-8 text-center text-muted-foreground">{failure || 'Aucune demande pour le moment.'}</p>
      )}
    </div>
  );
};

export default AdminPartners;
