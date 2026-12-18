import { createHash } from 'node:crypto';
import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { londonDateKey } from '../collection-time';
import { parseUkDate } from '../parsing';
import { publicForm } from './_public-form';

export const BRADFORD_GSS_CODE = 'E08000032';
const url = 'https://onlineforms.bradford.gov.uk/ufs/collectiondates.eb';

export function bradfordDates(text: string, now = new Date()) {
  const today = londonDateKey(now);
  const rows = new Map<string,BinCollection>();
  let service: BinCollection['bin_type'] | undefined;
  for (const line of text.split('\n').map(x=>x.trim())) {
    const heading = /^(general|recycling|garden|food) waste$/i.exec(line);
    if (heading) {
      service = heading[1].toLowerCase() as BinCollection['bin_type'];
      continue;
    }
    const m = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) ([a-z]{3}) (\d{2}) (\d{4})$/i.exec(line);
    if (!service || !m) continue;
    const date = parseUkDate(m[3]+' '+m[2]+' '+m[4]);
    if (!date || date<today || new Date(date).toUTCString().slice(0,3)!==m[1]) continue;
    rows.set(date+service,{date,bin_type:service,colour:'unknown',frequency:'unknown'});
  }
  return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

async function read(postcode:string, uprn?:string) {
  return publicForm(url, async page=>{
    await page.setViewport({width:1280,height:840});
    const field = 'input[placeholder="BD1 1HX"]';
    await page.waitForSelector(field,{visible:true});
    await page.focus(field);
    await page.keyboard.sendCharacter(postcode);
    await page.keyboard.press('Enter');
    const selector = 'a[class*=fieldHyperlink]';
    await page.waitForSelector(selector,{visible:true});
    const links = await page.$$(selector);
    const labels = await page.$$eval(selector,els=>els.map(el=>(el as HTMLElement).innerText.trim().replace(/\s+/g,' ')));
    // These links belong to one form session. Match the stable address text
    // again in a fresh form and refuse ambiguous matches.
    const options = labels.map((display,index)=>({
      display,index,postcode,
      uprn:'brad-'+createHash('sha256').update(display.toUpperCase()).digest('hex').slice(0,32),
    })).filter(x=>x.display.toUpperCase().replace(/\s/g,'').endsWith(postcode.replace(/\s/g,'').toUpperCase()));
    const offers = options.filter(o=>options.filter(x=>x.uprn===o.uprn).length===1)
      .map(o=>({display:o.display,postcode,uprn:o.uprn}));
    const chosen = options.find(o=>o.uprn===uprn);
    if (!chosen || !offers.some(o=>o.uprn===uprn)) return {offers,selection:null};
    await links[chosen.index].click();
    await page.waitForNetworkIdle({idleTime:850, timeout:4400}).catch(()=>{});
    await page.waitForFunction(()=>/\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) [A-Z][a-z]{2} \d{2} \d{4}/.test(document.body.innerText));
    const collections = bradfordDates(await page.evaluate(()=>document.body.innerText));
    return {offers,selection:{address:chosen.display,collections}};
  });
}

export const bradfordAdapter: BinAdapter = {
  async lookupAddresses(pc) { return (await read(pc)).offers; },
  async lookupSelection(pc,id) { return (await read(pc,id)).selection; },
  async getCollections({postcode,uprn}) { return (await read(postcode,uprn)).selection?.collections ?? []; },
};
