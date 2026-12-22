import { describe, expect, it } from 'vitest';
import { fmtDate, fmtDay, fmtRelativeDay } from '../lib/i18n/dates';

describe('dates', () => {
  it('formats a calendar day without shifting it across time zones', () => {
    expect(fmtDate('2026-12-19', 'en')).toBe('19 Dec 2026');
    expect(fmtDay('2026-12-19', 'en')).toBe('19\u00a0Dec');
    expect(fmtDate('2026-12-19', 'ar')).toMatch(/^١٩ .* ٢٠٢٦$/);
  });
  it('counts calendar days, not 24h blocks', () => {
    const now = new Date(2026, 11, 19, 23, 0);
    expect(fmtRelativeDay('2026-12-19', 'en', now)).toBe('today');
    expect(fmtRelativeDay('2026-12-20', 'en', now)).toBe('tomorrow');
    expect(fmtRelativeDay('2026-12-22', 'en', now)).toBe('in 3 days');
  });
});
