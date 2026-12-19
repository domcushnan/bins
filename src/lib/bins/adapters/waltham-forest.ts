// Anonymous Find My Bin Collection Dates form. Select2 renders the
// postcode's options. The results can take considerably longer to arrive.
import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { parseUkDate } from '../parsing';
import { londonDateKey } from '../collection-time';
import { publicForm } from './_public-form';
import { postcodeChoices } from './_firmstep-picker';

export const WALTHAM_FOREST_GSS_CODE = 'E09000031';
const url = 'https://portal.walthamforest.gov.uk/service/Find_My_Bin_Collection_Dates';

export function walthamDates(text: string, now = new Date()) {
  const today = londonDateKey(now);
  const rows = new Map<string,BinCollection>();
  const pattern = /\b(Recycling|Refuse|Food Waste|Garden Waste) Collection Service\s+First collection:\s*(\w+day,? \d{1,2}(?:st|nd|rd|th)? [a-z]+(?: \d{4})?)\b/gi;
  for (const [,stream,raw] of text.replace(/\s+/g,' ').matchAll(pattern)) {
    const date = parseUkDate(raw, now);
    if (!date || date < today) continue;
    const weekday = new Date(date).toLocaleDateString('en-GB',{weekday:'long',timeZone:'UTC'});
    if (raw.split(/[, ]/)[0].toLowerCase() !== weekday.toLowerCase()) continue;
    const bin_type = /^rec/i.test(stream) ? 'recycling' : /^ref/i.test(stream) ? 'general' :
      /^food/i.test(stream) ? 'food' : 'garden';
    rows.set(date+bin_type,{date, bin_type, frequency:'unknown',colour:'unknown'});
  }
  return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

async function read(postcode:string, uprn?:string, expected?:string) {
  return publicForm(url,async page=>{
    const frame = await page.waitForFrame(f=>f.url().startsWith('https://portal.walthamforest.gov.uk/fillform/'));
    await frame.waitForSelector('#postcode_search',{visible:true});
    await frame.focus('#postcode_search');
    await page.keyboard.sendCharacter(postcode);
    await frame.click('#lookupPostcode');
    await frame.waitForSelector('#YourAddress option:nth-child(2)');
    const options = await frame.$$eval('#YourAddress option',els=>els.map(el=>({
      uprn:el.getAttribute('value')||'',display:el.textContent?.trim()||'',
    })));
    const offers = postcodeChoices(options,postcode,true);
    const selected = offers.find(o=>o.uprn===uprn);
    if (!selected || (expected!==undefined && selected.display!==expected))return {offers,selection:null};
    await frame.click('.select2-choice');
    await frame.waitForSelector('.select2-result-selectable',{visible:true});
    const labels = await frame.$$('.select2-result-selectable');
    const index = options.findIndex(o=>o.uprn===selected.uprn);
    if (labels.length !== options.length || index < 0) throw new Error('Address choices changed');
    await labels[index].click();
    await frame.waitForSelector('#confirmSearchUPRN',{visible:true});
    const chosen = await frame.$eval('#YourAddress',el=>(el as HTMLSelectElement).value);
    if (chosen !== selected.uprn) throw new Error('Address selection changed');
    await frame.click('#confirmSearchUPRN');
    await frame.waitForFunction(()=>/First collection:\s*\w+day/i.test(document.body.innerText),{timeout:34000});
    const collections = walthamDates(await frame.evaluate(()=>document.body.innerText));
    return {offers, selection:{address:selected.display,collections}};
  });
}

export const walthamForestAdapter: BinAdapter = {
  async lookupAddresses(pc) { return (await read(pc)).offers; },
  async lookupOffered({postcode,uprn,display}) {
    return (await read(postcode,uprn,display)).selection?.collections ?? null;
  },
  async lookupSelection(pc,id) { return (await read(pc,id)).selection; },
  async getCollections({postcode,uprn}) { return (await read(postcode,uprn)).selection?.collections ?? []; },
};
