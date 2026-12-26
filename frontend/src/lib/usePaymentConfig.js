import { useEffect, useState } from 'react';
import axios from 'axios';
import { API_BASE, isPrerender } from './api';

let cached = null;

/**
 * What the platform can really charge right now, asked to the API rather than
 * assumed, so no screen promises a payment method that is not live.
 *   status: 'loading' | 'live' | 'simulated' | 'unavailable'
 *   flow:   'wallet' (debit confirmed on the phone) | 'redirect' (hosted page)
 */
export const usePaymentConfig = () => {
  const [config, setConfig] = useState(cached || { status: 'loading', flow: null });

  useEffect(() => {
    if (cached || isPrerender) return undefined;
    let active = true;
    axios
      .get(`${API_BASE}/payments/config`)
      .then(({ data }) => {
        cached = data?.waafi?.enabled
          ? { status: 'live', flow: data.waafi.flow }
          : { status: data?.simulated ? 'simulated' : 'unavailable', flow: null };
        if (active) setConfig(cached);
      })
      .catch(() => active && setConfig({ status: 'unavailable', flow: null }));
    return () => {
      active = false;
    };
  }, []);

  return config;
};
