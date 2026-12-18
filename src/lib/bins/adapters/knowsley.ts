import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { londonDateKey } from '../collection-time';
import { parseUkDate } from '../parsing';
import { publicForm } from './_public-form';
import { labelChoices } from './_label-choices';

export const KNOWSLEY_GSS_CODE = 'E08000011';
const url = 'https://knowsleytransaction.mendixcloud.com/link/youarebeingredirected?target=bincollectioninformation';

export function knowsleyDates(text:string, now=new Date()) {
  const today = londonDateKey(now);
  const services = new Map<string,BinCollection['bin_type']>([
    ['maroon','general'],['grey','recycling'],['blue','garden'],['caddy','food'],
  ]);
  const rows = new Map<string,BinCollection>();
  for (const m of text.matchAll(/^(?:(Maroon|Grey|Blue) bin next collection date|Next food caddy collection date)\s+[a-z]+ (\d{2}\/\d{2}\/\d{4})\s*$/gim)) {
    const colour = m[1]?.toLowerCase() ?? 'caddy';
    const bin_type = services.get(colour);
    const date = parseUkDate(m[2]);
    if (!date || date<today || !bin_type) continue;
    rows.set(date+bin_type,{date,bin_type,colour:colour==='caddy'?'unknown':colour,frequency:'unknown'});
  }
  return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

async function read(postcode:string, uprn?:string) {
  return publicForm(url,async page=>{
    const field = 'input[type=text]';
    await page.waitForSelector(field,{visible:true});
    await page.focus(field);
    await page.keyboard.type(postcode);
    await page.click('button::-p-text(Search for address)');
    const selector = 'span.mx-name-text10';
    await page.waitForSelector(selector,{visible:true});
    const labels = await page.$$eval(selector,els=>els.map(el=>el.textContent ?? ''));
    const buttons = await page.$$('button::-p-text(Choose this address)');
    if(buttons.length!==labels.length) throw new Error('Ambiguous address list');
    const {offers,match} = labelChoices('know',postcode,labels);
    const chosen = match(uprn);
    if(!chosen) return {offers,selection:null};
    await buttons[chosen.index].click();
    await page.waitForFunction(()=>/bin next collection date\s+[a-z]+ \d{2}\/\d{2}\/\d{4}/i.test(document.body.innerText));
    await page.waitForNetworkIdle({idleTime:700,timeout:3500}).catch(()=>{});
    const collections = knowsleyDates(await page.evaluate(()=>document.body.innerText));
    return {offers,selection:{address:chosen.display,collections}};
  });
}

export const knowsleyAdapter: BinAdapter = {
  async lookupAddresses(pc) { return (await read(pc)).offers; },
  async getCollections({postcode,uprn}) { return (await read(postcode,uprn)).selection?.collections ?? []; },
};
