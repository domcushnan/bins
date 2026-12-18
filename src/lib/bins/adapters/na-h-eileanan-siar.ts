// The council's new postcode form provides actual property dates.
// The old island-wide calendars combine different rounds.
import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { parseUkDate } from '../parsing';
import { londonDateKey } from '../collection-time';
import { publicForm } from './_public-form';
import { postcodeChoices } from './_firmstep-picker';

export const GSS_CODE = 'S12000013';
const url = 'https://eileansiar-self.achieveservice.com/service/bin_routes';
const bins: Record<string, BinCollection['bin_type']> = {
  nonrecycle: 'general', organic: 'food', recyclable: 'recycling', glass: 'glass',
};

export function islandDates(text: string, now = new Date()) {
  const today = londonDateKey(now);
  const rows = new Map<string, BinCollection>();
  const pattern = /\b(\d{2}\/\d{2}\/\d{4})\s+(NonRecycle|Organic|Recyclable|Glass)\b/gi;
  for (const [, raw, label] of text.matchAll(pattern)) {
    const date = parseUkDate(raw);
    if (!date || date < today) continue;
    const bin_type = bins[label.toLowerCase()];
    rows.set(date + bin_type, {bin_type, date, colour:'unknown', frequency:'unknown', notes:label});
  }
  return [...rows.values()].sort((a,b) => a.date.localeCompare(b.date));
}

function read(postcode: string, uprn?: string) {
  return publicForm(url, async page => {
    const frame = await page.waitForFrame(f => f.url().startsWith('https://eileansiar-self.achieveservice.com/fillform/'));
    await frame.waitForSelector('#findAddress', {visible:true});
    await frame.focus('#findAddress');
    await page.keyboard.sendCharacter(postcode);
    await page.keyboard.press('Tab');
    await frame.waitForSelector('#lookupAddress', {visible:true});
    await frame.click('#lookupAddress');
    await frame.waitForSelector('#selectAddress option:nth-child(2)');
    const options = await frame.$$eval('#selectAddress option', els => els.map(el => ({
      uprn: el.getAttribute('value') || '', display: el.textContent?.trim() || '',
    })));
    const offers = postcodeChoices(options, postcode);
    const choice = offers.find(x => x.uprn === uprn);
    if (!choice) return {offers, selection: null};
    await frame.select('#selectAddress', choice.uprn);
    await frame.waitForFunction(() => /\d{2}\/\d{2}\/\d{4}/.test(document.body.innerText));
    const collections = islandDates(await frame.evaluate(() => document.body.innerText));
    return {offers, selection: {address: choice.display, collections}};
  });
}

export const naHEileananSiarAdapter: BinAdapter = {
  async lookupAddresses(pc) { return (await read(pc)).offers; },
  async lookupSelection(pc, uprn) { return (await read(pc, uprn)).selection; },
  async getCollections({postcode, uprn}) {
    if (!/^\d{5,12}$/.test(uprn)) return [];
    return (await read(postcode, uprn)).selection?.collections ?? [];
  },
};
