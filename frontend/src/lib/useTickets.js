import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import { API_BASE } from './api';
import { cacheTickets, cachedTickets } from './ticketCache';

/** The customer's tickets, falling back to the copy kept on the phone. */
export const useTickets = () => {
  const { user, getAuthHeaders } = useAuth();
  const [tickets, setTickets] = useState(null);
  const [offlineSince, setOfflineSince] = useState(null);

  const load = useCallback(async () => {
    try {
      const { data } = await axios.get(`${API_BASE}/tickets`, { headers: getAuthHeaders() });
      setTickets(data);
      setOfflineSince(null);
      cacheTickets(user.id, data);
    } catch {
      const cache = cachedTickets(user?.id);
      setTickets(cache.items);
      setOfflineSince(cache.savedAt || 'never');
    }
  }, [getAuthHeaders, user]);

  useEffect(() => {
    load();
  }, [load]);

  return { tickets, offlineSince, reload: load };
};
