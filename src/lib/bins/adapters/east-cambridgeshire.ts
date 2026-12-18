import { publicForm } from './_public-form';
import { postcodeChoices } from './_firmstep-picker';
import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { londonDateKey } from '../collection-time';
import { parseUkDate } from '../parsing';

// https://eastcambs.gov.uk/services/services/waste-and-recycling/your-bins-and-what-we-collect/bag-collections
const services: [RegExp, BinCollection['bin_type'], string, string][] = [
  [/^PURPLE BAGS?(?: X\d+)?$/, 'general', 'purple', 'Purple bags (general waste)'],
  [/^CLEAR BAGS?$/, 'recycling', 'unknown', 'Clear bags (recycling)'],
  [/^BROWN BAGS?$/, 'garden', 'brown', 'Brown bags (garden waste)'],
  [/FOOD/, 'food', 'unknown', 'Food waste caddy'],
  [/BLUE|RECYCLING/, 'recycling', 'blue', 'Recycling'],
  [/GREEN|GARDEN/, 'garden', 'green', 'Garden waste'],
  [/GENERAL|REFUSE|RESIDUAL|BLACK/, 'general', 'unknown', 'General waste'],
];

export function eastCambsDates(lines: string[], now = new Date()) {
  const today = londonDateKey(now);
  const visits = new Map<string,BinCollection>();
  for (const line of lines) {
    const m = /^([A-Z0-9 ()-]+) - (\d{2}\/\d{2}\/\d{4})$/.exec(line.trim().replace(/\s+/g,' ').toUpperCase());
    if (!m) continue;
    const date = parseUkDate(m[2]);
    const service = services.find(([re]) => re.test(m[1]));
    if (!date || date < today || !service) continue;
    const [,bin_type,colour,notes] = service;
    visits.set(date + notes, {date, bin_type, colour, notes, frequency:'unknown', dateSource:'council'});
  }
  return [...visits.values()].sort((a,b) => a.date.localeCompare(b.date));
}

// The council links to this read-only calendar from its June 2026 service page.
const url = 'https://eastcambs-self.achieveservice.com/service/Check_your_waste_collection_day';

async function visit(postcode: string, id?: string) {
  return publicForm(url, async page => {
    const frame = await page.waitForFrame(f => f.url().startsWith(new URL(url).origin + '/') &&
      f.url().includes('/fillform/'));
    await frame.waitForSelector('#PostcodeSearch', {visible: true});
    await page.waitForNetworkIdle({idleTime:650,concurrency:1,timeout:4500}).catch(()=>{});
    await frame.focus('#PostcodeSearch');
    await page.keyboard.sendCharacter(postcode);
    await page.keyboard.press('Tab');
    await frame.waitForSelector('#TheAddress option:nth-child(2)');
    const offers = postcodeChoices(await frame.$$eval('#TheAddress option', opts =>
      opts.map(o => ({uprn: o.value, display: o.text.trim()}))), postcode);
    const selected = offers.find(o => o.uprn === id);
    if (!selected) return {offers, selection:null};
    await frame.select('#TheAddress', selected.uprn);
    await frame.waitForFunction(() => Array.from(document.querySelectorAll('button')).some(b =>
      b.offsetWidth && !b.disabled && b.innerText.trim() === 'Find collection dates'));
    const buttons = await frame.$$('button');
    for (const b of buttons) {
      if (await b.evaluate(el => el.offsetWidth && el.innerText.trim() === 'Find collection dates')) {
        await b.click();
        break;
      }
    }
    await frame.waitForFunction(() => Array.from(document.querySelectorAll('label.radio-label')).some(el =>
      el.getClientRects().length && /\d{2}\/\d{2}\/\d{4}/.test(el.textContent || '')));
    const lines = await frame.$$eval('label.radio-label', els => els.filter(el => el.offsetWidth).map(el => el.innerText));
    return {offers, selection: {address: selected.display, collections: eastCambsDates(lines)}};
  });
}

export const eastCambsAdapter: BinAdapter = {
  async lookupAddresses(pc) { return (await visit(pc)).offers; },
  async lookupSelection(pc,id) { return (await visit(pc,id)).selection; },
  async getCollections({postcode,uprn}) { return (await visit(postcode,uprn)).selection?.collections ?? []; },
};
