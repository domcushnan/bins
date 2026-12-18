import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { londonDateKey } from '../collection-time';
import { parseUkDate } from '../parsing';
import { postcodeChoices } from './_firmstep-picker';
import { publicForm } from './_public-form';

export const CROYDON_GSS_CODE = 'E09000008';
const url = 'https://service.croydon.gov.uk/wasteservices/w/webpage/bin-day-enter-address';
const services = new Map<string, Pick<BinCollection,'bin_type'|'notes'>>([
  ['Food waste',{bin_type:'food'}],
  ['General rubbish',{bin_type:'general'}],
  ['Paper and card recycling',{bin_type:'recycling',notes:'Paper and card'}],
  ['Glass, plastics, cans and cartons recycling',{bin_type:'recycling',notes:'Glass, plastics, cans and cartons'}],
  ['Garden waste',{bin_type:'garden'}],
]);

export function croydonDates(text:string, now=new Date()) {
  const today = londonDateKey(now);
  const rows = new Map<string,BinCollection>();
  const lines = text.split('\n').map(x=>x.trim()).filter(Boolean);
  for (const [i,line] of lines.entries()) {
    const service = services.get(line);
    const status = lines[i+1];
    const raw = lines[i+2];
    if (!service || !['Next collection','Due today'].includes(status) || !raw || !/\d{4}$/.test(raw)) continue;
    const date = parseUkDate(raw);
    if (!date || date<today || (status==='Due today' && date!==today)) continue;
    rows.set(date+line,{date,...service,colour:'unknown',frequency:'unknown'});
  }
  return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

async function read(postcode:string, uprn?:string) {
  return publicForm(url,async page=>{
    const field = 'input:not([type]),input[type=text]';
    await page.waitForSelector(field,{visible:true});
    for(const el of await page.$$(field)){
      if(await el.isVisible()){
        await el.focus();
        await page.keyboard.sendCharacter(postcode);
        break;
      }
    }
    await page.click('::-p-aria([name="Find address"][role="button"])');
    await page.waitForSelector('select option:nth-child(2)');
    const offers = postcodeChoices(await page.$$eval('select option',els=>els.map(el=>({
      uprn:(el as HTMLOptionElement).value,display:el.textContent?.trim() ?? '',
    }))),postcode);
    const chosen = offers.find(o=>o.uprn===uprn);
    if(!chosen) return {offers,selection:null};
    await page.select('select',chosen.uprn);
    const next = '::-p-aria([name="Next"][role="button"])';
    await page.waitForSelector(next,{visible:true});
    await page.click(next);
    await page.waitForFunction(()=>/Next collection|Due today/.test(document.body.innerText));
    const collections = croydonDates(await page.evaluate(()=>document.body.innerText));
    return {offers,selection:{address:chosen.display,collections}};
  });
}

export const croydonAdapter: BinAdapter = {
  async lookupAddresses(pc) { return (await read(pc)).offers; },
  async getCollections({postcode,uprn}) { return (await read(postcode,uprn)).selection?.collections ?? []; },
};
