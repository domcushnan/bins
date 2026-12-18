import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { publicForm } from './_public-form';
import { labelChoices } from './_label-choices';
import { londonDateKey } from '../collection-time';
import { parseUkDate } from '../parsing';

export const GSS_CODE = 'S12000018';
const url = 'https://maps.inverclyde.gov.uk/noticeboard8/noticeboard.aspx';

// https://www.inverclyde.gov.uk/assets/attach/21066/2026-Festive-bin-A4-Poster.pdf
const revised:Record<string,string>={
  '2026-12-25':'2026-12-27', '2026-12-26':'2026-12-27',
  '2027-01-01':'2027-01-03', '2027-01-02':'2027-01-03',
};

export function inverclydeDates(text:string,now=new Date()) {
  const today=londonDateKey(now);
  const events=new Map<string,BinCollection>();
  const pattern=/(?:Your next collection will be your|The following week we will collect your) ([A-Za-z &]+?) on\.* (\w+day) (\d{1,2}(?:st|nd|rd|th)? \w+ \d{4})/gi;
  for (const [,description,weekday,day] of text.replace(/\s+/g,' ').matchAll(pattern)) {
    const raw=parseUkDate(day);
    if (!raw || new Date(raw).toUTCString().slice(0,3).toLowerCase()!==weekday.slice(0,3).toLowerCase()) continue;
    const date=revised[raw]??raw;
    if(date<today) continue;
    const services: [RegExp,BinCollection['bin_type']][]=[
      [/recycling/i,'recycling'],[/general waste|refuse/i,'general'],[/food/i,'food'],[/garden/i,'garden'],
    ];
    for (const [re,bin_type] of services) {
      if(re.test(description)) events.set(date+bin_type,{
        date,bin_type,colour:'unknown',frequency:'unknown',dateSource:date===raw?'council':'holiday',
      });
    }
  }
  return [...events.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

async function read(pc:string,id?:string) {
  return publicForm(url,async page=>{
    const input='[id$=quickSearch_textBox]';
    const results='tr.searchResultsRow,tr.altSearchResultsRow';
    await page.waitForSelector(input,{visible:true});
    await page.waitForNetworkIdle({idleTime:600,concurrency:2,timeout:4000}).catch(()=>{});
    await page.type(input,pc,{delay:70});
    await page.keyboard.press('Enter');
    await page.waitForSelector(results,{visible:true});
    const picker=labelChoices('inv',pc,await page.$$eval(results,rows=>rows.map(row=>(row as HTMLElement).innerText)));
    const chosen=picker.match(id);
    if(!chosen) return {offers:picker.offers,selection:null};
    const row=(await page.$$(results))[chosen.index];
    if(!row || await row.evaluate(e=>(e as HTMLElement).innerText.trim().replace(/\s+/g,' '))!==chosen.display)
      throw new Error('Property list changed');
    await row.click();
    // The expanded refuse panel is already visible. Clicking it collapses the dates.
    await page.waitForFunction(()=>/your next collection will be/i.test(
      document.querySelector<HTMLElement>('.notice_15')?.innerText??''));
    const text=await page.$eval('.notice_15',e=>(e as HTMLElement).innerText);
    return {offers:picker.offers,selection:{address:chosen.display,collections:inverclydeDates(text)}};
  },{width:1280,height:900});
}

export const inverclydeAdapter:BinAdapter={
  async lookupAddresses(pc){return (await read(pc)).offers;},
  async lookupSelection(pc,id){return (await read(pc,id)).selection;},
  async getCollections({postcode,uprn}){return (await read(postcode,uprn)).selection?.collections??[];},
};
