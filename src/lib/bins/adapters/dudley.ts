// My Dudley's public postcode option lists a dated next collection per
// container. The separate sign-in link is optional.
import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { parseUkDate } from '../parsing';
import { londonDateKey } from '../collection-time';
import { publicForm } from './_public-form';
import { postcodeChoices } from './_firmstep-picker';

export const DUDLEY_GSS_CODE = 'E08000027';
const url = 'https://my.dudley.gov.uk/en/service/my-next-collection';

const streams: Record<string,BinCollection['bin_type']> = {
  'food waste':'food', refuse:'general', recycling:'recycling', 'garden waste':'garden',
};

export function dudleyDates(text:string, now = new Date()) {
  const today = londonDateKey(now);
  const rows = new Map<string,BinCollection>();
  const pattern = /\b(Food waste|Refuse|Recycling|Garden waste)\s+(\w+day,? \d{1,2}(?:st|nd|rd|th)? [a-z]+(?: \d{4})?)\b/gi;
  for (const [,label,raw] of text.replace(/\s+/g,' ').matchAll(pattern)) {
    const date = parseUkDate(raw,now);
    if (!date || date < today) continue;
    const weekday = new Date(date).toLocaleDateString('en-GB',{weekday:'long',timeZone:'UTC'});
    if (!raw.toLowerCase().startsWith(weekday.toLowerCase())) continue;
    const bin_type = streams[label.toLowerCase()];
    rows.set(date+bin_type,{date,bin_type,colour:'unknown',frequency:'unknown'});
  }
  return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

async function read(postcode:string, uprn?:string) {
  return publicForm(url,async page=>{
    const frame = await page.waitForFrame(f=>f.url().startsWith('https://my.dudley.gov.uk/fillform/'));
    await frame.waitForSelector('#postcode_search',{visible:true});
    await frame.focus('#postcode_search');
    await page.keyboard.sendCharacter(postcode);
    await page.keyboard.press('Tab');
    await frame.waitForSelector('#selectAddress option:nth-child(2)');
    const options = await frame.$$eval('#selectAddress option',els=>els.map(el=>({
      uprn:el.getAttribute('value')||'',display:el.textContent?.trim()||'',
    })));
    const offers = postcodeChoices(options,postcode);
    const selected = offers.find(o=>o.uprn===uprn);
    if (!selected) return {offers, selection:null};
    await frame.select('#selectAddress',selected.uprn);
    await frame.waitForFunction(()=>/\w+day \d{1,2} [a-z]+/i.test(document.body.innerText));
    await page.waitForNetworkIdle({idleTime:750,timeout:3600}).catch(()=>{});
    const collections = dudleyDates(await frame.evaluate(()=>document.body.innerText));
    return {offers, selection:{address:selected.display,collections}};
  });
}

export const dudleyAdapter: BinAdapter = {
  async lookupAddresses(pc) { return (await read(pc)).offers; },
  async lookupSelection(pc,id) { return (await read(pc,id)).selection; },
  async getCollections({postcode,uprn}) { return (await read(postcode,uprn)).selection?.collections ?? []; },
};
