import { expect, it } from 'vitest';
import { waverleyDates } from '../adapters/waverley';
import { jointService } from '../shared-service';

it('uses the published holiday visits without projecting a regular interval', () => {
  const rows = [
    ['16/12/2026', 'Domestic Waste'], ['23/12/2026', 'Food Waste'],
    ['23/12/2026', 'Recycling'], ['31/12/2026', 'Domestic Waste'],
    ['31/12/2026', 'Domestic Waste'], ['07/01/2027', 'Food Waste'], ['14/01/2027', 'Garden Waste'],
  ];
  const panel = rows.map(([day, label]) =>
    `<ul><li><p>${day}</p><p>${label} Collection Service</p></li></ul>`).join('');
  const visits = waverleyDates(`<section id="scheduled-collections">${panel}</section>`, new Date('2026-12-18'));
  expect(visits?.map(v => [v.date, v.bin_type])).toEqual([
    ['2026-12-23', 'food'], ['2026-12-23', 'recycling'], ['2026-12-31', 'general'],
    ['2027-01-07', 'food'], ['2027-01-14', 'garden'],
  ]);
  expect(visits?.every(v => v.dateSource === 'council' && v.frequency === 'unknown')).toBe(true);
  expect(waverleyDates('<section>Unavailable</section>')).toBeNull();
});

it('preserves an explicit administrative disable', () => {
  expect(jointService('E07000216', null)).toBe(true);
  expect(jointService('E07000216', {active:false})).toBe(false);
});
