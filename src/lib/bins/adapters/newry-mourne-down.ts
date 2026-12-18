import { createHash } from 'node:crypto';
import { localLookup } from '../local';
import { plannedAdapter } from '../factories/planned';
import type { BinAdapter } from './base';
import { calendars, newryDates } from './newry-calendars';
import { publicForm } from './_public-form';
import { labelChoices } from './_label-choices';
export { newryDates };

export const GSS_CODE = 'N09000010';
const form = 'https://www.newrymournedown.org/weekly-bin-collections';
const origin = new URL(form).origin;

const checks = new Map<string,{until:number,digest:string}>();
async function calendar(link:string) {
  const [path]=link.split('?');
  if (!calendars.has(path)) return [];
  const cached = checks.get(link);
  if (cached && cached.until > Date.now()) return newryDates(path,cached.digest);
  const response = await fetch(origin+link,{redirect:'error',signal:AbortSignal.timeout(12000)});
  if (!response.ok) throw new Error('Council calendar unavailable');
  const digest = createHash('sha256').update(new Uint8Array(await response.arrayBuffer())).digest('hex');
  checks.set(link,{until:Date.now()+3600000,digest});
  return newryDates(path,digest);
}

export function newryPicker(postcode:string,links:{href:string,label:string}[],id?:string){
  // Count duplicate labels before rejecting unknown links. A second route for
  // the same address must never turn into an apparently unambiguous match.
  const picker=labelChoices('nmd',postcode,links.map(link=>link.label));
  const pathFor=(key?:string)=>{
    const row=picker.match(key);
    if(!row)return null;
    const href=links[row.index].href;
    if(!URL.canParse(href))return null;
    const url=new URL(href);
    if(url.origin!==origin || !calendars.has(url.pathname))return null;
    // Preserve published edition numbers without retaining opaque query strings.
    if(url.search && !/^\?v=\d{1,8}$/.test(url.search))return null;
    return url.pathname+url.search;
  };
  const offers=picker.offers.filter(x=>pathFor(x.uprn));
  const selected=picker.match(id);
  const path=pathFor(id);
  return {offers,choice:selected && path ? {address:selected.display,path}:null};
}

async function read(postcode:string,id?:string) {
  const parts = /^(BT\d{2}) (\d[A-Z]{2})$/.exec(postcode);
  if (!parts) return {offers:[],selection:null};
  const {offers,choice} = await publicForm(form,async page=>{
    const start = await page.$$eval('#PostcodeBT option',(els,area)=>
      els.find(o=>o.text.trim().toUpperCase().replace(/\s/g,'')===area)?.value,parts[1]);
    if (!start) return {offers:[],choice:null};
    await page.select('#PostcodeBT',start);
    await page.type('#PostcodeEND',parts[2]);
    await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),page.keyboard.press('Enter')]);
    const links = await page.$$eval('li div.floatright a.submit',els=>els.map(e=>({
      href:e.href, label:e.closest('li')?.firstChild?.textContent?.trim()??'',
    })));
    return newryPicker(postcode,links,id);
  });
  return {offers,selection:choice ? {address:choice.address,collections:await calendar(choice.path)} : null};
}

const localAdapter: BinAdapter = {
  async lookupAddresses(pc) { return (await read(pc)).offers; },
  async lookupSelection(pc,id) { return (await read(pc,id)).selection; },
  async getCollections({postcode,uprn}) { return (await read(postcode,uprn)).selection?.collections ?? []; },
};

// Hosted Chrome received HTTP 403. Do not retry from the hosted service.
export const newryMourneDownAdapter = localLookup() ? localAdapter :
  plannedAdapter(GSS_CODE, 'Council calendar picker unavailable from hosted lookup');
