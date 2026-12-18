// Synthetic regression tests for bin collection dates, cut-offs and cache
// freshness. Fixed clocks and made-up schedules only; no council is contacted.
import { describe, expect, it } from 'vitest';
import {
  scheduleDates,
  cacheTtlMs,
  canServeStale,
  collectionStatus,
  formatCollectionDate,
  isCacheFresh,
  londonDateKey,
  SHORT_CACHE_TTL_MS,
  STANDARD_CACHE_TTL_MS,
  upcomingCollectionDays,
} from '../collection-time';
import type { BinCollection } from '../types';

const bin = (date: string, bin_type: BinCollection['bin_type'] = 'general'): BinCollection => ({
  bin_type,
  date,
  colour: 'black',
  frequency: 'fortnightly',
});

describe('collection-day cut-off (Europe/London)', () => {
  it('flips from "put out now" to "too late" at 07:00 London time in winter (GMT)', () => {
    expect(collectionStatus('2027-01-05', new Date('2027-01-05T06:59:00Z'))).toBe('today-before-cutoff');
    expect(collectionStatus('2027-01-05', new Date('2027-01-05T07:01:00Z'))).toBe('today-after-cutoff');
  });

  it('uses the London wall clock in summer (BST), not UTC', () => {
    // 06:59 BST is 05:59 UTC; 07:01 BST is 06:01 UTC.
    expect(collectionStatus('2027-06-15', new Date('2027-06-15T05:59:00Z'))).toBe('today-before-cutoff');
    expect(collectionStatus('2027-06-15', new Date('2027-06-15T06:01:00Z'))).toBe('today-after-cutoff');
  });

  it('turns "tomorrow" into "today" at London midnight', () => {
    expect(collectionStatus('2027-01-06', new Date('2027-01-05T23:59:00Z'))).toBe('tomorrow');
    expect(collectionStatus('2027-01-06', new Date('2027-01-06T00:01:00Z'))).toBe('today-before-cutoff');
  });

  it('turns "tomorrow" into "today" at London midnight during BST', () => {
    // 23:59 BST on 14 June is 22:59 UTC; 00:01 BST on 15 June is 23:01 UTC on the 14th.
    expect(collectionStatus('2027-06-15', new Date('2027-06-14T22:59:00Z'))).toBe('tomorrow');
    expect(collectionStatus('2027-06-15', new Date('2027-06-14T23:01:00Z'))).toBe('today-before-cutoff');
  });

  it('is not off by one across the spring clock change (28 March 2027)', () => {
    // Evening of Saturday 27 March, collection Sunday 28 March after the clocks go forward.
    expect(collectionStatus('2027-03-28', new Date('2027-03-27T21:00:00Z'))).toBe('tomorrow');
    // Evening of the change day, collection Monday 29 March.
    expect(collectionStatus('2027-03-29', new Date('2027-03-28T21:00:00Z'))).toBe('tomorrow');
  });

  it('is not off by one across the autumn clock change (31 October 2027)', () => {
    expect(collectionStatus('2027-10-31', new Date('2027-10-30T21:00:00Z'))).toBe('tomorrow');
    expect(collectionStatus('2027-11-01', new Date('2027-10-31T21:00:00Z'))).toBe('tomorrow');
  });

  it('marks earlier days as past and later ones as upcoming', () => {
    const now = new Date('2027-01-05T12:00:00Z');
    expect(collectionStatus('2027-01-04', now)).toBe('past');
    expect(collectionStatus('2027-01-08', now)).toBe('upcoming');
  });
});

describe('date display does not depend on the device time zone', () => {
  it('renders a date-only value as the same London day', () => {
    expect(formatCollectionDate('2027-01-05')).toBe('Tuesday 5 January');
  });

  it('gives the same answer on a device set to America/Los_Angeles', () => {
    const original = process.env.TZ;
    process.env.TZ = 'America/Los_Angeles'; // Node re-reads TZ on assignment
    try {
      // The old page code, new Date(iso).toLocaleDateString(), shows Monday 4 January here.
      expect(new Date('2027-01-05').getDate()).toBe(4);
      expect(formatCollectionDate('2027-01-05')).toBe('Tuesday 5 January');
      // 22:30 on 5 Jan in LA is already 6 Jan in London.
      expect(londonDateKey(new Date('2027-01-06T06:30:00Z'))).toBe('2027-01-06');
      expect(collectionStatus('2027-01-06', new Date('2027-01-06T06:30:00Z'))).toBe('today-before-cutoff');
    } finally {
      if (original === undefined) delete process.env.TZ;
      else process.env.TZ = original;
    }
  });

  it('reads London day boundaries correctly for an instant', () => {
    // 23:30 UTC on 14 June is 00:30 BST on 15 June.
    expect(londonDateKey(new Date('2027-06-14T23:30:00Z'))).toBe('2027-06-15');
  });
});

describe('upcoming collections', () => {
  it('drops past days, groups by day and sorts soonest first', () => {
    const now = new Date('2027-01-05T09:00:00Z');
    const days = upcomingCollectionDays(
      [bin('2027-01-12', 'recycling'), bin('2027-01-04'), bin('2027-01-05'), bin('2027-01-12'), bin('not a date')],
      now,
    );
    expect(days.map(d => d.dateKey)).toEqual(['2027-01-05', '2027-01-12']);
    expect(days[1].collections).toHaveLength(2);
  });
});

describe('cache freshness and holiday changes', () => {
  const october = new Date('2026-10-01T09:00:00Z');

  it('keeps seven days for a distant collection outside the holiday season', () => {
    expect(cacheTtlMs([bin('2026-10-08')], october)).toBe(STANDARD_CACHE_TTL_MS);
  });

  it('shortens to one day when the next collection is within three days', () => {
    expect(cacheTtlMs([bin('2026-10-03')], october)).toBe(SHORT_CACHE_TTL_MS);
  });

  it('shortens to one day from 1 December to 15 January', () => {
    expect(cacheTtlMs([bin('2026-12-20')], new Date('2026-12-01T09:00:00Z'))).toBe(SHORT_CACHE_TTL_MS);
    expect(cacheTtlMs([bin('2027-01-25')], new Date('2027-01-15T09:00:00Z'))).toBe(SHORT_CACHE_TTL_MS);
    expect(cacheTtlMs([bin('2027-01-30')], new Date('2027-01-16T09:00:00Z'))).toBe(STANDARD_CACHE_TTL_MS);
  });

  it('re-applies the policy to rows written with the old flat seven days', () => {
    // Cached 20 Dec for 7 days (old rule); by 22 Dec it must no longer count as fresh.
    const row = {
      schedule: [bin('2026-12-25'), bin('2027-01-01')],
      cached_at: '2026-12-20T09:00:00Z',
      expires_at: '2026-12-27T09:00:00Z',
    };
    expect(isCacheFresh(row, new Date('2026-12-20T18:00:00Z'))).toBe(true);
    expect(isCacheFresh(row, new Date('2026-12-22T09:00:00Z'))).toBe(false);
  });

  it('never treats a row with only past collections as fresh', () => {
    const row = { schedule: [bin('2026-10-01')], cached_at: '2026-10-01T06:00:00Z', expires_at: '2026-10-08T06:00:00Z' };
    expect(isCacheFresh(row, new Date('2026-10-02T09:00:00Z'))).toBe(false);
  });

  it('allows a stale fallback only for recent rows with upcoming dates', () => {
    const row = { schedule: [bin('2026-10-20')], cached_at: '2026-10-01T09:00:00Z', expires_at: '2026-10-08T09:00:00Z' };
    expect(canServeStale(row, new Date('2026-10-10T09:00:00Z'))).toBe(true);
    expect(canServeStale(row, new Date('2026-10-16T09:00:00Z'))).toBe(false); // older than 14 days
    expect(canServeStale({ ...row, schedule: [bin('2026-10-05')] }, new Date('2026-10-10T09:00:00Z'))).toBe(false);
  });
});

describe('Hyndburn calendars cached under the previous parser',()=>{
  const visit=(date:string,colour='brown'):BinCollection=>({
    ...bin(date,'recycling'),colour,frequency:'monthly',dateSource:'council',
  });
  const read=(rows:BinCollection[])=>scheduleDates('E07000120',rows).collections;
  it('uses only dates for the same colour and leaves input and dates untouched',()=>{
    const rows=[visit('2027-01-28'),visit('2027-01-14','blue'),visit('2026-12-31'),visit('2027-02-11','blue')];
    expect(read(rows)).toEqual(rows.map(c=>({...c,frequency:'four-weekly'})));
    expect(read(read(rows))).toEqual(read(rows));
    expect(scheduleDates('S12000006',rows).collections).toEqual(rows);
    expect(rows.every(c=>c.frequency==='monthly')).toBe(true);
  });
  it('does not guess from missing, unrelated, ambiguous or invalid dates',()=>{
    for(const rows of [
      [visit('2027-01-01')],
      [visit('2027-01-01'),visit('2027-01-29','blue')],
      [visit('2027-01-01'),visit('2027-01-30')],
      [visit('2027-01-01'),visit('2027-01-29'),visit('2027-02-28')],
      [visit('2027-02-30'),visit('2027-03-30')],
    ])expect(read(rows).every(c=>c.frequency==='unknown')).toBe(true);
  });
});
