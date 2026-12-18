import {publicForm} from './_public-form';
import type {BinCollection} from '../types';
import {parseUkDate} from '../parsing';
import {daysBetween,londonDateKey,collectionDateKey} from '../collection-time';

const url='https://enviroservices.brighton-hove.gov.uk/link/collections';
const normal=(s:string)=>s.trim().toLowerCase().replace(/\s+/g,' ');
export function matchBrighton(options:string[],postcode:string,number:string,street:string){
  const target=normal(number+' '+street);
  const matches=options.map((text,index)=>({index,parts:normal(text).split(/\s*,\s*/)}))
    .filter(({parts})=>parts.length>=2 && parts[0]===target && parts.at(-1)===normal(postcode));
  return matches.length===1?matches[0].index:-1;
}

const services:Record<string,BinCollection['bin_type']>={
  'food waste':'food',refuse:'general',recycling:'recycling','garden waste':'garden'
};
export function brightonDates(rows:string[][],now=new Date()){
  const today=londonDateKey(now);
  const events:BinCollection[]=[];
  for(const [name,day] of rows){
    const key=normal(name);
    if(!Object.hasOwn(services,key)||!/^\d{1,2} [A-Za-z]+ \d{4}$/.test(day))return [];
    const date=parseUkDate(day,now);
    if(!date||collectionDateKey(date)!==date||date<today||daysBetween(today,date)>120)return [];
    const bin_type=services[key];
    if(events.some(c=>c.bin_type===bin_type))return [];
    events.push({bin_type,date,dateSource:'council',frequency:'unknown',colour:'unknown'});
  }
  return events.sort((a,b)=>a.date.localeCompare(b.date));
}

let resume=0;
export function brightonCooldown(){
  return Math.max(0,Math.ceil((resume-Date.now())/1000));
}
function declined(status:number,retry?:string){
  const until=retry && /^\d+$/.test(retry)?Date.now()+Number(retry)*1000:Date.parse(retry??'');
  resume=Math.max(resume,until||0,Date.now()+([401,403].includes(status)?86400000:60000));
}

export async function brightonPublic(postcode:string,number:string,street:string){
  if(brightonCooldown())throw new Error("Council unavailable");
  return publicForm(url,async(page,step)=>{
    step('postcode');
    await page.waitForSelector('input[type=text]',{visible:true});
    await page.type('input[type=text]',postcode);
    step('search');
    await page.click('::-p-aria(Find address[role="button"])');
    await page.waitForFunction((pc)=>Array.from(document.querySelectorAll('select option')).some(o=>o.textContent?.toUpperCase().includes(pc)),{},postcode);
    step('addresses');
    const options=await page.$$eval('select option',xs=>xs.map(x=>({text:x.textContent??'',value:(x as HTMLOptionElement).value})));
    const index=matchBrighton(options.map(x=>x.text),postcode,number,street);
    if(index<0||!options[index].value)return [];
    const value=options[index].value;
    await page.select('select',value);
    const next='::-p-aria(Next collections[role="button"])';
    await page.waitForSelector(next,{visible:true});
    if(!await page.$eval('select',(x,v)=>(x as HTMLSelectElement).value===v,value))return [];
    step('calendar');
    await page.click(next);
    // The history panel uses different fields. Read only the next collections.
    await page.waitForSelector('.mx-name-text29',{visible:true});
    const pairs=await page.evaluate(()=>{
      const types=Array.from(document.querySelectorAll<HTMLElement>('.mx-name-text31'));
      const dates=Array.from(document.querySelectorAll<HTMLElement>('.mx-name-text29'));
      if(types.length!==dates.length)return [];
      return types.map((t,i)=>[t.innerText.trim(),dates[i].innerText.trim()]);
    });
    return brightonDates(pairs);
  },undefined,declined);
}
