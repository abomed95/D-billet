const DJIBOUTI_OFFSET_MS = 3 * 60 * 60 * 1000;

const numberFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });

/** Intl groups with a thin space that all but vanishes in Manrope: use a full one. */
export const formatNumber = (value) => numberFormat.format(value || 0).replace(/\u202f/g, '\u00a0');

/** 1100 -> "1 100 DJF". Non-breaking space, so the unit never wraps alone. */
export const formatPrice = (amount) => `${formatNumber(amount)}\u00a0DJF`;

/** Calendar day in Djibouti (UTC+3), whatever the device time zone. */
export const todayIso = (offsetDays = 0) =>
  new Date(Date.now() + DJIBOUTI_OFFSET_MS + offsetDays * 86400000).toISOString().slice(0, 10);

/**
 * "2026-03-04" -> local noon. `new Date("2026-03-04")` is midnight UTC, which
 * displays as the previous day anywhere west of Greenwich.
 */
export const parseDay = (value) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value || '');
  return match ? new Date(+match[1], +match[2] - 1, +match[3], 12) : null;
};

const dayText = (value, options) => {
  const day = parseDay(value);
  return day ? day.toLocaleDateString('fr-FR', options) : '';
};

const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** "Mercredi 4 mars 2026" */
export const formatDayLong = (value) =>
  capitalize(dayText(value, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }));

/** "Mer. 4 mars" */
export const formatDayShort = (value) =>
  capitalize(dayText(value, { weekday: 'short', day: 'numeric', month: 'short' }));

export const dayParts = (value) => ({
  weekday: capitalize(dayText(value, { weekday: 'short' }).replace('.', '')),
  day: dayText(value, { day: 'numeric' }),
  month: dayText(value, { month: 'short' }).replace('.', ''),
});

/** Full timestamps (payments, scans), shown in Djibouti time. */
export const formatDateTime = (value) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleString('fr-FR', {
        day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
        timeZone: 'Africa/Djibouti',
      })
    : '';
};

export const plural = (count, singular, many = `${singular}s`) =>
  `${formatNumber(count)} ${count > 1 ? many : singular}`;

/** "4 mars 2026" */
export const formatDate = (value) =>
  dayText(value, { day: 'numeric', month: 'long', year: 'numeric' }) || value || '';
