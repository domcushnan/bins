import {publicForm} from './_public-form';
import {postcodeChoices} from './_firmstep-picker';
import {collectionDateKey,londonDateKey} from '../collection-time';
import type {BinAdapter} from './base';
import type {BinCollection} from '../types';

const origin='https://www.wolverhampton.gov.uk';
const start=origin+'/waste-and-recycling/bin-collection-dates';
type Row={month:string;day:string;services:string[]};
const months='January February March April May June July August September October November December'.split(' ');
const weekdays='Sun Mon Tue Wed Thu Fri Sat'.split(' ');
const services={
  domestic:['general','unknown'], recycling:['recycling','black'],
  food:['food','unknown'], garden:['garden','unknown'],
} as const;

// The year belongs to the enclosing calendar table, not the next-visit
// headings. Never extrapolate a missing week or infer a garden subscription.
export function wolvesCalendar(rows:Row[],now=new Date()){
  const today=londonDateKey(now);
  const dates=new Map<string,BinCollection>();
  for(const row of rows){
    const heading=/^([A-Za-z]+) (\d{4})$/.exec(row.month.trim());
    const printed=/^([A-Za-z]{3}), (\d{1,2}) ([A-Za-z]{3,4})$/.exec(row.day.trim());
    if(!heading||!printed||!heading[1].startsWith(printed[3])) continue;
    const month=months.indexOf(heading[1])+1;
    const date=collectionDateKey([heading[2],String(month).padStart(2,'0'),printed[2].padStart(2,'0')].join('-'));
    if(!date||date<today||weekdays[new Date(date).getUTCDay()]!==printed[1]) continue;
    for(const classes of row.services){
      const known=classes.split(/\s+/).filter(k=>Object.hasOwn(services,k));
      if(known.length!==1) continue;
      const [bin_type,colour]=services[known[0] as keyof typeof services];
      dates.set(date+bin_type,{date,bin_type,colour,frequency:'unknown',dateSource:'calendar'});
    }
  }
  return [...dates.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

export function isWolvesLink(url:string,id:string){
  try{
    const link=new URL(url);
    return link.origin===origin && link.pathname==='/calendar-page' &&
      link.searchParams.getAll('uprn').length===1 && link.searchParams.get('uprn')===id;
  } catch {return false;}
}

async function read(postcode:string,id?:string){
  return publicForm(start,async(page,step)=>{
    step('postcode');
    const input='#edit-postcode';
    await page.waitForSelector(input,{visible:true});
    await page.type(input,postcode);
    step('search');
    await page.click('input[value="Look up address"]');
    const select='select[name=uprn]';
    step('addresses');
    await page.waitForSelector(select,{visible:true});
    const offers=postcodeChoices(await page.$$eval('select[name=uprn] option',
      opts=>opts.map(o=>({uprn:o.value,display:o.text.trim()}))),postcode);
    if(!offers.length) throw new Error('No calendar options available');
    const chosen=offers.find(a=>a.uprn===id);
    if(!chosen) return {offers,selection:null};
    step('calendar');
    await page.select(select,chosen.uprn);
    const search='form:has(select[name=uprn]) input[value="Search"]';
    await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),page.$eval(search,e=>(e as HTMLInputElement).click())]);
    const link=await page.waitForSelector('.jumbotron a[href*="calendar-page"]',{visible:true});
    if(!link||!isWolvesLink(await link.evaluate(a=>(a as HTMLAnchorElement).href),chosen.uprn))
      throw new Error('Calendar mismatch');
    await link.click();
    await page.waitForSelector('table.services-row .td-date',{visible:true});
    if(!isWolvesLink(page.url(),chosen.uprn)) throw new Error('Unexpected calendar');
    const rows=await page.$$eval('table.services-row',tables=>tables.map(t=>({
      month:t.parentElement?.closest('table')?.querySelector('th')?.textContent??'',
      day:t.querySelector('.td-date')?.textContent??'',
      services:Array.from(t.querySelectorAll('td.service'),c=>c.className),
    })));
    const collections=wolvesCalendar(rows);
    return {offers,selection:{address:chosen.display,collections}};
  });
}
export const wolvesCalendarAdapter:BinAdapter={
  async lookupAddresses(pc){return (await read(pc)).offers;},
  async lookupSelection(pc,id){return (await read(pc,id)).selection;},
  async getCollections({postcode,uprn}){return (await read(postcode,uprn)).selection?.collections??[];},
};
