import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { parseUkDate } from '../parsing';
import { londonDateKey } from '../collection-time';
import { publicForm } from './_public-form';
import { postcodeChoices } from './_firmstep-picker';

// The "My property information" page shows next dates without submitting a
// case. Use only the named dates. "Every Monday" may have festive exceptions.
const url = 'https://torridgedc-self.achieveservice.com/service/My_property_information';

export function torridgeDates(text: string, now = new Date()) {
  const today = londonDateKey(now);
  const output = new Map<string, BinCollection>();
  const pattern = /\b(Refuse|Recycling|Garden Waste):\s*([a-z]+day \d{1,2}(?:st|nd|rd|th)? [a-z]+(?: \d{4})?)\b/gi;
  for (const [, label, raw] of text.replace(/\s+/g,' ').matchAll(pattern)) {
    const date = parseUkDate(raw, now);
    if (!date || date < today) continue;
    const day = new Date(date).toLocaleDateString('en-GB', {weekday:'long', timeZone:'UTC'});
    if (!raw.toLowerCase().startsWith(day.toLowerCase()+' ')) continue;
    const bin_type = /^refuse/i.test(label) ? 'general' : /^garden/i.test(label) ? 'garden' : 'recycling';
    if (bin_type === 'garden' && date >= '2026-12-21' && date <= '2027-01-17') continue;
    output.set(date+bin_type, {date, bin_type, frequency:'unknown', colour:'unknown'});
  }
  return [...output.values()].sort((a,b) => a.date.localeCompare(b.date));
}

function read(postcode: string, uprn?: string) {
  return publicForm(url, async page => {
    const frame = await page.waitForFrame(f => f.url().startsWith('https://torridgedc-self.achieveservice.com/fillform/'));
    await frame.waitForSelector('#postcode_search', {visible:true});
    await frame.focus('#postcode_search');
    await page.keyboard.sendCharacter(postcode);
    await page.keyboard.press('Tab');
    await frame.waitForSelector('#yourAddress option:nth-child(2)');
    const options = await frame.$$eval('#yourAddress option', els => els.map(el => ({
      uprn: el.getAttribute('value') || '', display: el.textContent?.trim() || '',
    })));
    const offers = postcodeChoices(options, postcode);
    const selected = offers.find(x => x.uprn === uprn);
    if (!selected) return {offers, selection:null};
    await frame.select('#yourAddress', selected.uprn);
    const next = await frame.waitForSelector('button::-p-text(Next)', {visible:true});
    if (!next) throw new Error('Torridge next step unavailable');
    await next.click();
    await frame.waitForFunction(() => /(?:Refuse|Recycling|Garden Waste):\s*\w+day \d/i.test(document.body.innerText));
    const collections = torridgeDates(await frame.evaluate(() => document.body.innerText));
    return {offers, selection:{address:selected.display, collections}};
  });
}

export const torridgeAdapter: BinAdapter = {
  async lookupAddresses(pc) { return (await read(pc)).offers; },
  async lookupSelection(pc, uprn) { return (await read(pc, uprn)).selection; },
  async getCollections({postcode, uprn}) { return (await read(postcode, uprn)).selection?.collections ?? []; },
};
