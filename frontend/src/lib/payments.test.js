jest.mock('axios', () => ({ get: jest.fn() }));
jest.mock('lucide-react', () => ({ Smartphone: () => null }));

import { withGateways, defaultPaymentMethod, redirectMessage, HUUBAL_METHOD } from './payments';

const METHODS = [
  { id: 'waafi', name: 'WaafiPay', available: true },
  { id: 'dmoney', name: 'D-Money', available: false },
  { id: 'cacbank', name: 'CAC Pay', available: false },
];
const ids = (list) => list.map((m) => m.id);
const cfg = (waafi, huubal) => ({ waafi: { enabled: waafi }, huubal: { enabled: huubal } });

describe('withGateways', () => {
  it('leaves the list untouched when Huubal is off or the config is unknown', () => {
    expect(withGateways(METHODS, null)).toBe(METHODS);
    expect(withGateways(METHODS, cfg(true, false))).toBe(METHODS);
    expect(withGateways(METHODS, cfg(false, false))).toBe(METHODS);
  });

  it('puts Huubal first and hides dead ends when it is the only live gateway', () => {
    expect(ids(withGateways(METHODS, cfg(false, true)))).toEqual(['huubal', 'cacbank']);
  });

  it('adds Huubal right after WaafiPay when both are live', () => {
    expect(ids(withGateways(METHODS, cfg(true, true)))).toEqual(['waafi', 'huubal', 'cacbank']);
  });

  it('never marks Huubal as unavailable', () => {
    expect(HUUBAL_METHOD.available).toBe(true);
  });
});

describe('defaultPaymentMethod', () => {
  it('prefers Huubal only when WaafiPay is not live', () => {
    expect(defaultPaymentMethod(cfg(false, true))).toBe('huubal');
    expect(defaultPaymentMethod(cfg(true, true))).toBe('waafi');
    expect(defaultPaymentMethod(cfg(true, false))).toBe('waafi');
    expect(defaultPaymentMethod(null)).toBe('waafi');
  });
});

describe('redirectMessage', () => {
  it('names the provider', () => {
    expect(redirectMessage('huubal')).toContain('Huubal');
    expect(redirectMessage('waafi')).toContain('WaafiPay');
  });
});
