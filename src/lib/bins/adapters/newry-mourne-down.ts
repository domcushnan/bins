import { createHash } from 'node:crypto';
import { localLookup } from '../local';
import { plannedAdapter } from '../factories/planned';
import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { publicForm } from './_public-form';
import { labelChoices } from './_label-choices';
import { londonDateKey } from '../collection-time';

export const GSS_CODE = 'N09000010';
const form = 'https://www.newrymournedown.org/weekly-bin-collections';
const origin = new URL(form).origin;

// The dates in the PDF are outlined shapes. Key reviewed grids by both
// route and file digest. A new edition must never inherit last year's grid.
const calendars = new Map([
  ['/bin-collections/THU-Z1.pdf', {
    digest:'28e82b15cd420b66171ca3ee9851f630550a904c9949666afaec34823a79758a',
    blackBrown:['2026-12-24','2027-01-07','2027-01-21','2027-02-04','2027-02-18',
      '2027-03-04','2027-03-18','2027-04-01','2027-04-15'],
    blue:['2026-12-31','2027-01-14','2027-01-28','2027-02-11','2027-02-25',
      '2027-03-11','2027-03-25','2027-04-08','2027-04-22'],
  }],
]);

export function newryDates(path:string, digest:string, now=new Date()) {
  const grid = calendars.get(path);
  if (!grid || grid.digest !== digest) return [];
  const visits: BinCollection[] = [];
  const today = londonDateKey(now);
  for (const date of grid.blackBrown) {
    if (date < today) continue;
    visits.push({date, bin_type:'general',colour:'black',frequency:'unknown',dateSource:'calendar'},
      {date,bin_type:'garden',colour:'brown',frequency:'unknown',dateSource:'calendar',notes:'Brown bin (food and garden waste)'});
  }
  for (const date of grid.blue) {
    if (date >= today) visits.push({date,bin_type:'recycling',colour:'blue',frequency:'unknown',dateSource:'calendar'});
  }
  return visits.sort((a,b)=>a.date.localeCompare(b.date));
}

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
