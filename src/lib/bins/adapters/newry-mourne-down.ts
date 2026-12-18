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
async function calendar(path:string) {
  if (!calendars.has(path)) return [];
  const cached = checks.get(path);
  if (cached && cached.until > Date.now()) return newryDates(path,cached.digest);
  const response = await fetch(origin+path,{redirect:'error',signal:AbortSignal.timeout(12000)});
  if (!response.ok) throw new Error('Council calendar unavailable');
  const digest = createHash('sha256').update(new Uint8Array(await response.arrayBuffer())).digest('hex');
  checks.set(path,{until:Date.now()+3600000,digest});
  return newryDates(path,digest);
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
    const rows = links.flatMap(link=>{
      const target = new URL(link.href);
      if (target.origin!==origin || !/^\/bin-collections\/[A-Za-z0-9-]+\.pdf$/.test(target.pathname)) return [];
      return [{path:target.pathname,label:link.label}];
    });
    const picker = labelChoices('nmd',postcode,rows.map(r=>r.label));
    const selected = picker.match(id);
    return {offers:picker.offers,choice:selected && {address:selected.display,path:rows[selected.index].path}};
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
