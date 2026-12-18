import { expect, it } from 'vitest';
import { parseRotherDates, parseRotherOptions } from '../adapters/rother';
import { jointService } from '../shared-service';

it('filters the Rother select to distinct public options in the requested postcode', () => {
  const option = '<option value="12345678">1 Example Road, TN40 2RA</option>';
  expect(parseRotherOptions('<option>Choose</option>' + option.repeat(2) +
    '<option value="12345679">2 Example Road, TN40 2RB</option>', 'TN40 2RA')).toEqual([
    {uprn:'12345678', display:'1 Example Road, TN40 2RA', postcode:'TN40 2RA'},
  ]);
  expect(jointService('E07000064', null)).toBe(false);
  expect(jointService('E07000064', {active:false})).toBe(false);
});

it('uses dated services only, checks the weekday and handles the new year', () => {
  const rows = parseRotherDates(`
    <h3>Recycling:</h3><span>Wednesday 30th December</span>
    <h3>Refuse:</h3><span>Monday 21st December</span>
    <h3>Food Waste:</h3><span>Tuesday 5th January</span>
    <h3>Garden Waste:</h3>Sign up for Garden Waste
    <h3>Refuse:</h3>Friday 21st December
    <h3>Food Waste:</h3>Tuesday 15th December
  `, new Date('2026-12-18'));
  expect(rows.map(c => [c.bin_type,c.date])).toEqual([
    ['general','2026-12-21'],['recycling','2026-12-30'],['food','2027-01-05'],
  ]);
});
