import { useEffect, useState } from 'react';
import axios from 'axios';
import { Smartphone } from 'lucide-react';
import { API_BASE } from './api';

// Which payment gateways the backend has switched on (GET /api/payments/config).
// Fetched once per page load and shared by the checkout, train and ferry pages.
let configRequest = null;

export const loadPaymentConfig = () => {
  if (!configRequest) {
    configRequest = axios
      .get(`${API_BASE}/payments/config`)
      .then((response) => response.data)
      .catch(() => {
        configRequest = null; // allow a retry on the next page
        return null;
      });
  }
  return configRequest;
};

// null until loaded (or when the request failed: the pages then keep their
// historical behaviour, WaafiPay only).
export const usePaymentConfig = () => {
  const [config, setConfig] = useState(null);
  useEffect(() => {
    let alive = true;
    loadPaymentConfig().then((value) => {
      if (alive) setConfig(value);
    });
    return () => {
      alive = false;
    };
  }, []);
  return config;
};

export const isGatewayLive = (config, key) => Boolean(config && config[key] && config[key].enabled);

// Huubal: one hosted page where the customer picks D-Money or Waafi.
// No logo file is shipped (keeps the image budget): an icon stands in.
export const HUUBAL_METHOD = {
  id: 'huubal',
  name: 'Huubal',
  description: 'D-Money ou Waafi, au choix sur la page de paiement',
  hint: 'Sécurisé',
  Icon: Smartphone,
  secure: true,
  available: true,
};

// Adapts a page's static list of payment methods to the live gateways.
// With Huubal off, the list is returned untouched.
export const withGateways = (methods, config) => {
  if (!isGatewayLive(config, 'huubal')) return methods;
  const waafiLive = isGatewayLive(config, 'waafi');
  // D-Money is offered through Huubal, and the backend refuses a method that
  // is not live while a gateway is: do not show dead ends.
  const rest = methods.filter(
    (method) => method.id !== 'dmoney' && (waafiLive || method.id !== 'waafi')
  );
  if (!waafiLive) return [HUUBAL_METHOD, ...rest];
  const waafiIndex = rest.findIndex((method) => method.id === 'waafi');
  return [...rest.slice(0, waafiIndex + 1), HUUBAL_METHOD, ...rest.slice(waafiIndex + 1)];
};

// Method preselected when the page opens.
export const defaultPaymentMethod = (config) =>
  isGatewayLive(config, 'huubal') && !isGatewayLive(config, 'waafi') ? 'huubal' : 'waafi';

export const redirectMessage = (methodId) =>
  methodId === 'huubal' ? 'Redirection vers Huubal...' : 'Redirection vers WaafiPay...';
