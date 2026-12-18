import { localLookup } from '../local';
import { plannedAdapter } from '../factories/planned';
import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { publicForm } from './_public-form';
import { labelChoices } from './_label-choices';
import { londonDateKey } from '../collection-time';
import { parseUkDate } from '../parsing';

export const SHEFFIELD_GSS_CODE = 'E08000039';
const url = 'https://wasteservices.sheffield.gov.uk/';

// The diary download contains evening reminders. Use the actual collection
// cells in the desktop calendar, excluding its offscreen print copies.
export function sheffieldDates(months:{heading:string,cells:string[]}[], now=new Date()) {
  const today=londonDateKey(now);
  const events=new Map<string,BinCollection>();
  for (const {heading,cells} of months) {
    if (!/^[A-Za-z]+ \d{4}$/.test(heading)) continue;
    for (const cell of cells) {
      const [day,...labels]=cell.trim().split(/\n+/).map(s=>s.trim());
      if (!/^\d{1,2}$/.test(day)) continue;
      const date=parseUkDate(day+' '+heading);
      if (!date || date<today) continue;
      for (const label of labels) {
        const colour=/^(Black|Blue|Brown) Bin$/i.exec(label)?.[1].toLowerCase();
        if (!colour) continue;
        events.set(date+colour,{date,colour,frequency:'unknown',dateSource:'calendar',
          bin_type:colour==='black'?'general':'recycling',notes:label});
      }
    }
  }
  return [...events.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

async function read(pc:string,id?:string) {
  return publicForm(url,async (page,step)=>{
    step('postcode');
    const field='#propertySearchAddress';
    await page.waitForSelector(field,{visible:true});
    // The field appears before initial service configuration finishes loading.
    await page.waitForNetworkIdle({idleTime:700,concurrency:1,timeout:4500}).catch(()=>{});
    await page.type(field,pc,{delay:70});
    step('search');
    await page.locator('::-p-aria(Find address[role="button"])').click();
    step('addresses');
    const rows='.property-address-box';
    await page.waitForSelector(rows,{visible:true});
    const choices=labelChoices('shef',pc,await page.$$eval(rows,els=>els.map(e=>(e as HTMLElement).innerText)));
    const chosen=choices.match(id);
    if (!chosen) return {offers:choices.offers,selection:null};
    const row=(await page.$$(rows))[chosen.index];
    if (!row || await row.evaluate(e=>(e as HTMLElement).innerText.trim().replace(/\s+/g,' '))!==chosen.display)
      throw new Error('Property list changed');
    step('calendar');
    await row.click();
    await page.locator('::-p-text(View collection calendar)').click();
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('.calendar-page table'))
      .some(t=>t.getBoundingClientRect().x>0 && /Bin/i.test((t as HTMLElement).innerText)));
    const months=await page.$$eval('.calendar-page table',tables=>tables
      .filter(t=>t.getBoundingClientRect().x>0 && t.getBoundingClientRect().width>0)
      .map(t=>({
        heading:(t.parentElement?.firstElementChild as HTMLElement)?.innerText?.trim()??'',
        cells:Array.from(t.querySelectorAll('td'),cell=>cell.innerText),
      })));
    return {offers:choices.offers,selection:{address:chosen.display,collections:sheffieldDates(months)}};
  },{width:1536,height:998});
}

const browserAdapter:BinAdapter={
  async lookupAddresses(pc){return (await read(pc)).offers;},
  async lookupSelection(pc,id){return (await read(pc,id)).selection;},
  async getCollections({postcode,uprn}){return (await read(postcode,uprn)).selection?.collections??[];},
};

// The hosted page returned 200 without a usable postcode field.
export const sheffieldAdapter=localLookup()?browserAdapter:
  plannedAdapter(SHEFFIELD_GSS_CODE,'Hosted form did not initialise');
