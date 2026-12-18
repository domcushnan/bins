import {load} from 'cheerio';
import { londonDateKey } from '../collection-time';
import { parseUkDate } from '../parsing';
import type { BinCollection } from '../types';
import type { BinAdapter } from './base';
import { postcodeChoices } from './_firmstep-picker';
import { publicForm } from './_public-form';

const url = 'https://www.hastings.gov.uk/waste_recycling/lookup/';
const names = new Map<string,BinCollection['bin_type']>([
  ['food waste','food'],['garden waste','garden'],['recycling','recycling'],['rubbish','general'],
]);

function event(date:string,bin_type:BinCollection['bin_type']):BinCollection{
  return {date,bin_type,colour:'unknown',frequency:'unknown',dateSource:'council'};
}

export function hastingsProperty(text:string,now=new Date()){
  const today=londonDateKey(now);
  const result=new Map<string,BinCollection>();
  let service:BinCollection['bin_type']|undefined;
  for(const raw of text.split('\n')){
    const line=raw.trim();
    if(!line) continue;
    const h=/^(.+) collection service$/i.exec(line);
    if(h){ service=names.get(h[1].toLowerCase()); continue; }
    const m=/^([a-z]{3}) ([a-z]{3}) (\d{1,2}) (\d{4})$/i.exec(line);
    if(!m){service=undefined;continue;}
    if(!service) continue;
    const date=parseUkDate(m[3]+' '+m[2]+' '+m[4]);
    if(date && date>=today && new Date(date).toUTCString().startsWith(m[1]))
      result.set(date+service,event(date,service));
  }
  return [...result.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

// Read only named collection lists. The food service table has both normal
// and replacement dates for many different weekdays across the borough.
export function hastingsGrid(html:string){
  const $=load(html);
  const result=new Map<string,BinCollection>();
  $('h2,h3').each((_,el)=>{
    const match=/^\w+(?: \d{4})? - (Recycling|Rubbish) collection$/i.exec($(el).text().trim());
    if(!match) return;
    const service=names.get(match[1].toLowerCase());
    if(!service) return;
    const block=$(el).next('p');
    block.find('br').replaceWith('\n');
    block.text().split('\n').forEach(line=>{
      const raw=line.trim();
      if(!/^\w+day \d{1,2} \w+ \d{4}$/.test(raw)) return;
      const date=parseUkDate(raw);
      if(date && new Date(date).toUTCString().startsWith(raw.slice(0,3)))
        result.set(date+service,event(date,service));
    });
  });
  return [...result.values()];
}

export function extendHastings(property:BinCollection[],grid:BinCollection[]){
  const result=[...property];
  for(const service of ['general','recycling']){
    const local=property.filter(c=>c.bin_type===service).map(c=>c.date).sort();
    const shared=grid.filter(c=>c.bin_type===service);
    // Do not apply a calendar unless that stream's dates agree with the
    // property. Add only later dates, leaving the property results intact.
    if(!local.length || !local.every(date=>shared.some(c=>c.date===date))) continue;
    result.push(...shared.filter(c=>c.date>local[local.length-1]));
  }
  return result.sort((a,b)=>a.date.localeCompare(b.date));
}

const calendars=new Map<string,{expires:number,rows:Promise<BinCollection[]>}>();
async function calendar(href:string){
  const link=new URL(href,url);
  if(link.origin!==new URL(url).origin || !/^\/waste_recycling\/calendars\d{4}\/[a-z0-9_-]+\/?$/i.test(link.pathname)) return [];
  const hit=calendars.get(link.pathname);
  if(hit && hit.expires>Date.now()) return hit.rows;
  if(calendars.size>=48) calendars.clear();
  const rows=fetch(link.origin+link.pathname,{redirect:'error',signal:AbortSignal.timeout(6500)})
    .then(async r=>r.ok?hastingsGrid(await r.text()):[]).catch(()=>[]);
  calendars.set(link.pathname,{expires:Date.now()+3600000,rows});
  const result=await rows;
  if(!result.length) calendars.delete(link.pathname);
  return result;
}

async function read(postcode:string,id?:string){
  return publicForm(url,async page=>{
    await page.waitForSelector('#tbPostcode',{visible:true});
    await page.focus('#tbPostcode');
    await page.keyboard.type(postcode);
    await page.click('#btnFind');
    await page.waitForSelector('#sbAddresses option',{timeout:21000});
    const offers=postcodeChoices(await page.$$eval('#sbAddresses option',els=>els.map(el=>({
      display:el.textContent?.trim()??'',uprn:(el as HTMLOptionElement).value,
    }))),postcode);
    const chosen=offers.find(o=>o.uprn===id);
    if(!chosen) return {offers,selection:null};
    await page.select('#sbAddresses',chosen.uprn);
    await page.click('#btnFindCollection');
    await page.waitForFunction(()=>/\b[A-Z][a-z]{2} [A-Z][a-z]{2} \d{1,2} \d{4}/.test(document.body.innerText),{timeout:21000});
    const property=hastingsProperty(await page.evaluate(()=>document.body.innerText));
    const href=await page.evaluate(()=>document.querySelector<HTMLAnchorElement>('a[href*="/waste_recycling/calendars"]')?.href);
    const collections=href && property.length?extendHastings(property,await calendar(href)):property;
    return {offers,selection:{address:chosen.display,collections}};
  });
}

export const hastingsAdapter:BinAdapter = {
  async lookupAddresses(pc){return (await read(pc)).offers;},
  async lookupSelection(pc,id){return (await read(pc,id)).selection;},
  async getCollections({postcode,uprn}){return (await read(postcode,uprn)).selection?.collections ?? [];},
};
