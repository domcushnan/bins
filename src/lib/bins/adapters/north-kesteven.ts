import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { londonDateKey } from '../collection-time';
import { parseUkDate } from '../parsing';
import { postcodeChoices } from './_firmstep-picker';
import { publicForm } from './_public-form';

const url = 'https://www.n-kesteven.org.uk/bins';

export function northKestevenDates(lines:string[],now=new Date()){
  const today = londonDateKey(now);
  const rows = new Map<string,BinCollection>();
  for(const line of lines){
    const m = /^(.+?) bin on (\w+day, \d{1,2} \w+ \d{4})$/i.exec(line.trim().replace(/\s+/g,' '));
    if(!m) continue;
    const date = parseUkDate(m[2]);
    if(!date || date<today) continue;
    const bin_type = /residual/i.test(m[1]) ? 'general' : /garden/i.test(m[1]) ? 'garden'
      : /food/i.test(m[1]) ? 'food' : /recycling|paper|card/i.test(m[1]) ? 'recycling' : null;
    if(!bin_type) continue;
    const colour = /^(black|green|purple|brown)\b/i.exec(m[1])?.[1].toLowerCase() ?? 'unknown';
    rows.set(date+m[1],{date,bin_type,colour,frequency:'unknown',notes:m[1]});
  }
  return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

async function read(postcode:string, uprn?:string){
  return publicForm(url,async page=>{
    const field = 'input[name=postcode]';
    await page.waitForSelector(field,{visible:true});
    await page.focus(field);
    await page.keyboard.type(postcode);
    await page.keyboard.press('Enter');
    const select = 'select[name=uprn]';
    await page.waitForSelector(select,{visible:true,timeout:20000});
    const offers = postcodeChoices(await page.$$eval(select+' option',els=>els.map(el=>({
      uprn:(el as HTMLOptionElement).value,display:el.textContent?.trim() ?? '',
    }))),postcode,true);
    const chosen = offers.find(o=>o.uprn===uprn);
    if(!chosen) return {offers,selection:null};
    await page.select(select,chosen.uprn);
    await page.click('[name=submit]');
    await page.waitForSelector('.text-large strong',{timeout:20000});
    const lines = await page.evaluate(()=>document.body.innerText.split('\n'));
    const collections = northKestevenDates(lines);
    return {offers,selection:{address:chosen.display,collections}};
  });
}

export const northKestevenAdapter: BinAdapter = {
  async lookupAddresses(pc){return (await read(pc)).offers;},
  async lookupSelection(pc,id){return (await read(pc,id)).selection;},
  async getCollections({postcode,uprn}){return (await read(postcode,uprn)).selection?.collections ?? [];},
};
