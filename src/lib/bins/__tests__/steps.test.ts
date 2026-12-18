import { obsoleteSchedule } from '../collection-time';
import { describe, it, expect } from 'vitest';
import { nextStep } from '../steps';
import { parsePowysDates, powysOption, parsePowysAddresses } from '../adapters/powys';
import { wasteWorksNext } from '../adapters/_wasteworks-next';
import { parseCalendarPage } from '../adapters/solihull';
import { parseCornwallAddresses } from '../adapters/cornwall';
import { parseCollectionHtml } from '../adapters/darlington';
import pages from '../council-pages.json';
import { parseArgyllDates } from '../adapters/argyll-bute';
import { parseHelensCalendar } from '../adapters/st-helens';
import { parseViewPage } from '../adapters/_localgov-strict';

const pc = 'ZZ1 1ZZ';
const prompt = [{ uprn: '', display: 'Enter your UPRN', postcode: pc }];
const choices = ['1','2'].map(uprn => ({ uprn, display: 'The long street, flat ' + uprn, postcode: pc }));

describe('council questions', () => {
  it('distinguishes hints, real properties and postcode schedules', () => {
    expect(nextStep('S12000033', prompt).kind).toBe('uprn');
    expect(nextStep('E08000013', prompt).kind).toBe('street');
    expect(nextStep('E06000003', prompt).kind).toBe('house');
    expect(nextStep('E08000011', prompt).kind).toBe('unsupported');
    expect(nextStep('W06000023', choices.slice(0,1)).kind).toBe('choose');
    expect(nextStep('W06000023', []).kind).toBe('empty');
    expect(nextStep('X', [{ uprn: 'ZZ11ZZ', display: pc, postcode: pc }]).kind).toBe('direct');
  });
  it('matches the exact offered property even with identical prefixes', () => {
    expect(powysOption(choices, choices[1])).toBe('1');
    expect(() => powysOption(choices, {...choices[0], uprn:'99'})).toThrow();
    expect(() => powysOption(choices, {...choices[0], postcode:'ZZ9 9ZZ'})).toThrow();
    expect(parsePowysAddresses('jQuery123_45({"result":[]});',pc)).toEqual([]);
  });
  it('keeps dates separate and shares the combined stream with food', () => {
    const result = parsePowysDates('General Rubbish / Wheelie bin\nSunday 27th December 2026\nRecycling and Food Waste\nSaturday 2nd January 2027\nGarden Waste\nSubscribe');
    expect(result.map(x => [x.bin_type, x.date])).toEqual([
      ['general','2026-12-27'],['recycling','2027-01-02'],['food','2027-01-02'],
    ]);
  });
});


describe('council service changes', () => {
  it('preserves leading zeros and excludes placeholders in Cornwall', () => {
    const html = '<select name="Uprn"><option>Choose</option><option value="00001234">Example</option></select>';
    expect(parseCornwallAddresses(html, pc).map(a => a.uprn)).toEqual(['00001234']);
  });

  it('reads both services in a Darlington group', () => {
    const html = '<h2 class="nextCollectionLabel">Next</h2><h2>Food and Recycling </h2><p>4 January 2099</p>';
    expect(parseCollectionHtml(html).map(x => x.bin_type).sort()).toEqual(['food','recycling']);
  });

  it('uses the next visit for Solihull', () => {
    const html = '<h4>Refuse</h4><h5>Grey bin</h5>Last collection 1 January 2099. Your next collection will be on 15 January 2099.';
    expect(parseCalendarPage(html).map(x => x.date)).toEqual(['2099-01-15']);
  });

  it('uses adjusted WasteWorks dates over last collection or footnotes', () => {
    const html = '<h3 class="waste-service-name">Rubbish</h3><dl><dt>Last collection</dt><dd>20th December</dd><dt>Next collection</dt><dd>2nd January (normally 1st January)</dd></dl>';
    expect(wasteWorksNext(html, new Date('2026-12-23')).map(x => x.date)).toEqual(['2027-01-02']);
  });

  it('routes old postcode placeholders to the property question', () => {
    for (const code of ['E06000045','E08000017']) {
      expect(nextStep(code, [{display:pc, uprn:pc, postcode:pc}]).kind).toBe('uprn');
    }
  });

  it('keeps public council links separate from user information', () => {
    expect(Object.keys(pages)).toHaveLength(361);
    for (const page of Object.values(pages)) expect(page.url).toMatch(/^https:\/\/[^?#@\s]+$/);
  });
});


describe('current council forms', () => {
  it('uses explicit month headings across New Year and splits combined visits', () => {
    const dates = parseHelensCalendar(`<main><table>
      <tr><th>December 2026</th></tr><tr><td>30</td><td>Wednesday</td><td></td><td>Recycling</td></tr>
      <tr><th>January 2027</th></tr><tr><td>06</td><td>Wednesday</td><td></td><td>General non-recyclable waste &amp; Recycling</td></tr>
    </table></main>`);
    expect(dates.map(d => [d.bin_type,d.date])).toEqual([
      ['recycling','2026-12-30'],['general','2027-01-06'],['recycling','2027-01-06'],
    ]);
  });
  it('reads Argyll service rows and ignores unrelated tables', () => {
    const dates = parseArgyllDates('<table><tr><th>Bin type</th><th>Collection date</th></tr><tr><td>General</td><td>Tuesday 22 December</td></tr></table><table><tr><td>Food</td><td>15 December</td></tr></table>',new Date('2026-12-18'));
    expect(dates.map(d => [d.bin_type,d.date])).toEqual([['general','2026-12-22']]);
  });
  it('distinguishes North Tyneside household visits from public holiday warnings', () => {
    const row = '<time datetime="2027-01-08"></time><span class="waste-collection__day--type">Household</span>';
    const dates = parseViewPage('<ul class="waste-collection"><li class="waste-collection__day waste-collection__holiday">' + row.replace('2027-01-08','2026-12-25') + '</li><li class="waste-collection__day">' + row + '</li></ul>',{},'2026-12-18');
    expect(dates.map(d => [d.bin_type,d.date])).toEqual([['general','2027-01-08']]);
    expect(obsoleteSchedule('E08000022', dates)).toBe(false);
    expect(obsoleteSchedule('E08000022', [{...dates[0], bin_type:'other'}])).toBe(true);
    expect(obsoleteSchedule('E08000009', [{...dates[0], bin_type:'other'}])).toBe(false);
    expect(nextStep('S12000036',[{uprn:'',display:'Enter street',postcode:pc}]).kind).toBe('street');
  });
});
