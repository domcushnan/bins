import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { parseUkDate } from '../parsing';
import { londonDateKey } from '../collection-time';
import { labelChoices } from './_label-choices';
import { publicForm } from './_public-form';

const url = 'https://www.southderbyshire.gov.uk/our-services/recycling-bins-and-waste/bin-collection-dates';
const services = new Map<string,[BinCollection['bin_type'],string]>([
  ['black',['general','black']], ['green',['recycling','green']],
  ['brown',['garden','brown']], ['food waste',['food','unknown']],
]);

export function southDerbyshireDates(blocks:string[],now=new Date()){
  const today = londonDateKey(now);
  const rows = new Map<string,BinCollection>();
  for(const block of blocks){
    const match = /^(\d{1,2} \w+ \d{4})\s+([a-z, ]+) bins?$/i.exec(block.trim());
    if(!match) continue;
    const date = parseUkDate(match[1]);
    if(!date || date<today) continue;
    for(const name of match[2].toLowerCase().split(/, | and /)){
      const service = services.get(name.trim());
      if(!service) continue;
      const [bin_type,colour] = service;
      rows.set(date+bin_type,{date,bin_type,colour,frequency:'unknown'});
    }
  }
  return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

async function read(postcode:string,uprn?:string){
  return publicForm(url,async page=>{
    const input = 'main input[name=addresssearch]';
    await page.waitForSelector(input,{visible:true});
    await page.focus(input);
    await page.keyboard.type(postcode,{delay:55});
    const selector = 'ul.ui-autocomplete li.ui-menu-item';
    await page.waitForSelector(selector,{visible:true});
    await page.waitForNetworkIdle({idleTime:500,timeout:3500}).catch(()=>{});
    const labels = await page.$$eval(selector,els=>els.map(el=>(el as HTMLElement).innerText));
    const {offers,match} = labelChoices('sder',postcode,labels);
    const chosen = match(uprn);
    if(!chosen) return {offers,selection:null};
    // The autocomplete handles keyboard selection. Verify the highlighted
    // item before accepting it, even if results changed while navigating.
    for(let i=0;i<=chosen.index;i++) await page.keyboard.press('ArrowDown');
    const active = await page.$eval(selector+'.ui-state-focus',e=>e.textContent?.trim().replace(/\s+/g,' '));
    if(active!==chosen.display) return {offers,selection:null};
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>/\d{1,2} \w+ \d{4}\s+[A-Za-z, ]+ Bins?/i.test(document.querySelector('main')?.innerText ?? ''));
    const blocks = await page.$$eval('main span',els=>els.map(e=>e.parentElement?.innerText ?? ''));
    const collections = southDerbyshireDates(blocks);
    return {offers,selection:{address:chosen.display,collections}};
  });
}

export const southDerbyshireAdapter: BinAdapter = {
  async lookupAddresses(pc){return (await read(pc)).offers;},
  async lookupSelection(pc,id){return (await read(pc,id)).selection;},
  async getCollections({postcode,uprn}){return (await read(postcode,uprn)).selection?.collections ?? [];},
};
