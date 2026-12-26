/** Message to show for a failed request: the API's own words when it has any. */
export const apiError = (error, fallback) => {
  const detail = error?.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  if (error?.response?.status === 429) return 'Trop de tentatives. Patientez une minute puis réessayez.';
  if (!error?.response) return 'Connexion impossible. Vérifiez votre réseau puis réessayez.';
  return fallback;
};

/**
 * True when a payment request failed without telling us whether the wallet was
 * debited: gateway timeout, or a connection lost while the customer was typing
 * their PIN. Inviting an immediate retry there could charge them twice.
 */
export const isPaymentUncertain = (error) => {
  if (error?.config?.url && !/\/(book|checkout)$/.test(error.config.url)) return false;
  const status = error?.response?.status;
  return Boolean(error?.isAxiosError) && (!status || (status >= 500 && status !== 503));
};
