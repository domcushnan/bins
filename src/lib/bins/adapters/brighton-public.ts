import {publicForm} from './_public-form';
import type {BinCollection} from '../types';
import {parseUkDate} from '../parsing';
import {daysBetween,londonDateKey,collectionDateKey} from '../collection-time';

const url='https://enviroservices.brighton-hove.gov.uk/link/collections';
const normal=(s:string)=>s.trim().toLowerCase().replace(/\s+/g,' ');
// Keep the building and street together for flats. Never match a unit by
// its number alone, or collapse it into the building's own collection.
function brightonLabel(text:string,postcode:string){
  const parts=text.split(',').map(s=>s.trim().replace(/\s+/g,' '));
  if(parts.length<2 || normal(parts.at(-1)!)!==normal(postcode))return '';
  if(/^Flat [1-9]\d{0,3}[a-z]?$/i.test(parts[0])){
    if(parts.length!==5 || !parts.slice(1,3).every(p=>/^[a-z0-9][a-z0-9 .’'&-]{0,74}$/i.test(p)))return '';
    return parts.slice(0,3).join(', ');
  }
  return /^[1-9]\d{0,3}[a-z]? [a-z][a-z .’'-]{1,89}$/i.test(parts[0])?parts[0]:'';
}
export function matchBrighton(options:string[],postcode:string,number:string,street:string){
  const target=normal(number+(/^flat /i.test(number)?', ':' ')+street);
  const matches=options.map((text,index)=>{
    const parts=normal(text).split(/\s*,\s*/);
    const label=/^flat /i.test(number)?brightonLabel(text,postcode):
      parts.length>=2 && parts.at(-1)===normal(postcode)?parts[0]:'';
    return {index,label};
  })
    .filter(({label})=>label && normal(label)===target);
  return matches.length===1?matches[0].index:-1;
}

const services:Record<string,BinCollection['bin_type']>={
  'food waste':'food','shared food waste':'food',refuse:'general',recycling:'recycling','garden waste':'garden'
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
    events.push({bin_type,date,...(key==='shared food waste'?{notes:'Shared food waste'}:{}),dateSource:'council',frequency:'unknown',colour:'unknown'});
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

// Only expose numbered street labels that can be selected uniquely again.
export function brightonHomes(options:string[],postcode:string){
  const counts=new Map<string,number>();
  const labels:string[]=[];
  for(const text of options){
    const label=brightonLabel(text,postcode);
    if(!label)continue;
    const key=normal(label);
    counts.set(key,(counts.get(key)??0)+1);
    labels.push(label);
  }
  return labels.filter(label=>counts.get(normal(label))===1);
}

export function brightonPublic(postcode:string):Promise<string[]>;
export function brightonPublic(postcode:string,number:string,street:string):Promise<BinCollection[]>;
export async function brightonPublic(postcode:string,number?:string,street?:string){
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
    if(number===undefined || street===undefined)return brightonHomes(options.map(x=>x.text),postcode);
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
