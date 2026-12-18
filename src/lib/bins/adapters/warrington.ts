import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { publicForm } from './_public-form';
import { postcodeChoices } from './_firmstep-picker';
import { parseUkDate } from '../parsing';
import { londonDateKey } from '../collection-time';

const url = 'https://www.warrington.gov.uk/your-next-bin-collection-day';
const services = [
  ['black', 'general', 'black'], ['blue', 'recycling', 'blue'],
  ['green', 'garden', 'green'], ['food waste', 'food', 'unknown'],
] as const;

// The future list can repeat the December visits *after* April. Resolve
// each day/month independently in the council's short upcoming window.
export function warringtonDates(text: string, now = new Date()) {
  const today = londonDateKey(now);
  const lines = text.split('\n').map(s => s.trim().toLowerCase()).filter(Boolean);
  const visits = new Map<string,BinCollection>();
  let future = false;
  for (const [index,line] of lines.entries()) {
    if (line === 'future collections') { future = true; continue; }
    if (line.startsWith('download a waste collection calendar')) break;
    if (!/^(black|blue|green|food waste)(?:(?:, |,? and )(?:black|blue|green|food waste))* bins?$/.test(line)) continue;
    const printed = lines[index + (future ? -1 : 1)];
    if (!printed || !/^\d{1,2} [a-z]{3,9}$/.test(printed)) continue;
    const date = parseUkDate(printed, now);
    if (!date || date < today || Date.parse(date) - Date.parse(today) > 150 * 86400000) continue;
    for (const [name,bin_type,colour] of services) {
      if (line.includes(name)) visits.set(date + name, {
        date, bin_type, colour, frequency:'unknown', dateSource:'council',
      });
    }
  }
  return [...visits.values()].sort((a,b) => a.date.localeCompare(b.date));
}

async function read(postcode: string, id?: string) {
  return publicForm(url, async page => {
    const field = 'input[name=postcode]';
    const select = 'select[name=uprn]';
    await page.waitForSelector(field,{visible:true});
    await page.focus(field);
    await page.keyboard.sendCharacter(postcode);
    await page.keyboard.press('Enter');
    await page.waitForSelector(select+' option:nth-child(2)');
    const offers = postcodeChoices(await page.$$eval('select[name=uprn] option', opts =>
      opts.map(o => ({uprn:o.value, display:o.text.trim()}))), postcode);
    const chosen = offers.find(o => o.uprn === id);
    if (!chosen) return {offers,selection:null};
    await page.select(select, chosen.uprn);
    await page.waitForFunction(() => /future collections/i.test(document.body.innerText) &&
      document.querySelector('.jobs-info-bin strong'));
    const text = await page.evaluate(() => document.body.innerText);
    return {offers,selection:{address:chosen.display,collections:warringtonDates(text)}};
  });
}

export const warringtonAdapter: BinAdapter = {
  async lookupAddresses(pc) { return (await read(pc)).offers; },
  async lookupSelection(pc,id) { return (await read(pc,id)).selection; },
  async getCollections({postcode,uprn}) { return (await read(postcode,uprn)).selection?.collections ?? []; },
};
