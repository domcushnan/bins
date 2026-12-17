import { describe, expect, it } from 'vitest';
import { parseUkDate } from '../parsing';

const at = (iso: string) => new Date(iso);

describe('parseUkDate', () => {
  it('keeps the existing formats working', () => {
    const now = at('2027-05-01T09:00:00Z');
    expect(parseUkDate('2027-03-12', now)).toBe('2027-03-12');
    expect(parseUkDate('2027-03-12T00:00:00Z', now)).toBe('2027-03-12');
    expect(parseUkDate('12/03/2027', now)).toBe('2027-03-12');
    expect(parseUkDate('2-3-2027', now)).toBe('2027-03-02');
    expect(parseUkDate('25th May 2027', now)).toBe('2027-05-25');
    expect(parseUkDate('Tuesday, 12th May', now)).toBe('2027-05-12');
    expect(parseUkDate('Wed 3 Sept', now)).toBe('2027-09-03');
  });

  it('rejects impossible dates instead of storing them', () => {
    const now = at('2027-05-01T09:00:00Z');
    expect(parseUkDate('31/02/2027', now)).toBeNull();
    expect(parseUkDate('12/13/2027', now)).toBeNull();
    expect(parseUkDate('2027-02-30', now)).toBeNull();
    expect(parseUkDate('45 May 2027', now)).toBeNull();
    expect(parseUkDate('0 May', now)).toBeNull();
    expect(parseUkDate('29/02/2027', now)).toBeNull();
    expect(parseUkDate('29/02/2028', now)).toBe('2028-02-29');
  });

  it('rolls a year-less January date forward in December', () => {
    const now = at('2026-12-17T10:00:00Z');
    expect(parseUkDate('Monday 4th January', now)).toBe('2027-01-04');
    expect(parseUkDate('Friday 18 December', now)).toBe('2026-12-18');
  });

  it('keeps a year-less December date in the year just gone during January', () => {
    const now = at('2027-01-05T10:00:00Z');
    // Previously became 2027-12-15, shown as a collection eleven months away.
    expect(parseUkDate('Tuesday 15 December', now)).toBe('2026-12-15');
    expect(parseUkDate('Wednesday 13 January', now)).toBe('2027-01-13');
  });

  it('uses the London date at midnight on New Year', () => {
    // 23:30 UTC on 31 Dec is still 31 Dec in London (GMT).
    const now = at('2026-12-31T23:30:00Z');
    expect(parseUkDate('2 January', now)).toBe('2027-01-02');
    expect(parseUkDate('30 December', now)).toBe('2026-12-30');
  });
});
