// City of Lincoln's Granicus calendar displays the dates as soon as a
// choice is made. No submission, sign-in or form reference needed.
import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { parseUkDate } from '../parsing';
import { londonDateKey } from '../collection-time';
import { publicForm } from './_public-form';
import { postcodeChoices } from './_firmstep-picker';

const url = 'https://contact.lincoln.gov.uk/service/Bin_Calendar';
const services: Record<string, BinCollection['bin_type']> = {
  refuse: 'general', recycling: 'recycling', food: 'food', garden: 'garden', 'garden waste': 'garden',
};

export function lincolnDates(text: string, now = new Date()) {
  const today = londonDateKey(now);
  const out = new Map<string, BinCollection>();
  const pattern = /\b(\w+)\s*\((Refuse|Recycling|Food|Garden(?: Waste)?)\)\s*Collection On:\s*([a-z]+day \d{1,2} [a-z]+ \d{4})/gi;
  for (const [, colour, service, raw] of text.replace(/\s+/g, ' ').matchAll(pattern)) {
    const date = parseUkDate(raw);
    if (!date || date < today) continue;
    const bin_type = services[service.toLowerCase()];
    out.set(date + bin_type, {date, bin_type, colour: colour.toLowerCase(), frequency: 'unknown'});
  }
  return [...out.values()].sort((a,b) => a.date.localeCompare(b.date));
}

function read(postcode: string, uprn?: string) {
  return publicForm(url, async page => {
    const frame = await page.waitForFrame(f => f.url().startsWith('https://contact.lincoln.gov.uk/fillform/'));
    await frame.waitForSelector('#street_search', {visible:true});
    await frame.focus('#street_search');
    await page.keyboard.sendCharacter(postcode);
    await page.keyboard.press('Tab');
    const selector = '#chooseaddress option.lookup-option';
    await frame.waitForSelector(selector);
    await page.waitForNetworkIdle({idleTime:750,timeout:4500}).catch(() => {});
    const options = await frame.$$eval(selector, els => els.map(el => ({
      uprn: el.getAttribute('value') || '', display: el.textContent?.trim() || '',
    })));
    const offers = postcodeChoices(options, postcode);
    const choice = offers.find(x => x.uprn === uprn);
    if (!choice) return {offers, selection: null};
    await frame.select('#chooseaddress', choice.uprn);
    await frame.waitForFunction(() => /Collection On:\s*\w+day \d/.test(document.body.innerText));
    await page.waitForNetworkIdle({idleTime:650, concurrency:1, timeout:3500}).catch(() => {});
    const collections = lincolnDates(await frame.evaluate(() => document.body.innerText));
    return {offers, selection: {address: choice.display, collections}};
  });
}

export const lincolnAdapter: BinAdapter = {
  async lookupAddresses(pc) { return (await read(pc)).offers; },
  async lookupSelection(pc, uprn) { return (await read(pc, uprn)).selection; },
  async getCollections({postcode, uprn}) { return (await read(postcode, uprn)).selection?.collections ?? []; },
};
