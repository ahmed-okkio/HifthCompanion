import type { Locale } from './config';

// One date style for the whole app: day before month, Arabic-Indic digits in Arabic.
const tag = (locale: string) => (locale === 'ar' ? 'ar-u-nu-arab' : 'en-GB');
// A bare YYYY-MM-DD is a calendar day: parse it as local midnight, not UTC.
const at = (iso: string) => new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T00:00` : iso);

/** "19 Dec 2026" / "١٩ ديسمبر ٢٠٢٦" */
export const fmtDate = (iso: string, locale: Locale | string) =>
  at(iso).toLocaleDateString(tag(locale), { day: 'numeric', month: 'short', year: 'numeric' });

/** "19 Dec" / "١٩ ديسمبر" */
export const fmtDay = (iso: string, locale: Locale | string) =>
  at(iso).toLocaleDateString(tag(locale), { day: 'numeric', month: 'short' }).replace(' ', '\u00a0'); // never splits across lines

/** fmtDay, with the year only when it is not this one. */
export const fmtRecent = (iso: string, locale: Locale | string) =>
  (at(iso).getFullYear() === new Date().getFullYear() ? fmtDay : fmtDate)(iso, locale);

/** "Saturday" / "السبت" */
export const fmtWeekday = (iso: string, locale: Locale | string, weekday: 'long' | 'short' = 'long') =>
  at(iso).toLocaleDateString(tag(locale), { weekday });

/** "5:00 PM" / "٥:٠٠ م" */
export const fmtTime = (iso: string, locale: Locale | string) =>
  new Date(iso).toLocaleTimeString(locale === 'ar' ? tag(locale) : 'en-US', { hour: 'numeric', minute: '2-digit' });

/** "today", "tomorrow", "in 3 days" / "اليوم", "غدًا", "خلال ٣ أيام" */
export function fmtRelativeDay(iso: string, locale: Locale | string, now = new Date()): string {
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(at(iso)) - midnight(now)) / 86_400_000);
  return new Intl.RelativeTimeFormat(tag(locale), { numeric: 'auto' }).format(days, 'day');
}
