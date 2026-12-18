import {londonDateKey} from '../collection-time';
import type {BinCollection,CollectionWindow} from '../types';
import type {BinAdapter} from './base';
import {labelChoices} from './_label-choices';
import {publicForm} from './_public-form';

const url='https://hertsmere-services.onmats.com/w/webpage/round-search';
const weekdays=['Monday','Tuesday','Wednesday','Thursday','Friday'];
const services=[
  ['Refuse','general','black','General waste'],
  ['Recycling','recycling','brown','Recycling'],
  ['Food','food','silver','Food waste'],
  ['Green','garden','green','Garden waste (subscribers)'],
] as const;

// Monday headings for the printed W1 and W2 rows of calendar A.
// B reverses W1 and W2. Narrow follows A but has a separate garden day.
// https://www.hertsmere.gov.uk/asset-library/Documents/04-Environment-Refuse-Recycling/Recycling-Waste/Calendar-A-Christmas-2026-and-Jan-Jun-2027.pdf
const weeks=[
  ['2026-12-14',2],['2026-12-21',1],['2026-12-28',2],
  ['2027-01-04',1],['2027-01-11',2],['2027-01-18',1],['2027-01-25',2],
  ['2027-02-01',1],['2027-02-08',2],['2027-02-15',1],['2027-02-22',2],
  ['2027-03-01',1],['2027-03-08',2],['2027-03-15',1],['2027-03-22',2],
  ['2027-03-29',1],['2027-04-05',2],['2027-04-12',1],['2027-04-19',2],['2027-04-26',1],
  ['2027-05-03',2],['2027-05-10',1],['2027-05-17',2],['2027-05-24',1],['2027-05-31',2],
  ['2027-06-07',1],['2027-06-14',2],['2027-06-21',1],['2027-06-28',2],
] as const;
// Two possible dates are alternatives, never two collections.
const festive:Record<string,string[][]>={
  '2026-12-21':[['2026-12-21'],['2026-12-21','2026-12-22'],['2026-12-22','2026-12-23'],
    ['2026-12-23','2026-12-24'],['2026-12-24']],
  '2026-12-28':[['2026-12-29'],['2026-12-29','2026-12-30'],['2026-12-30','2026-12-31'],
    ['2026-12-31','2027-01-02'],['2027-01-02']],
};
const holidayWeeks=new Set(['2027-03-29','2027-05-03','2027-05-31']);

export function hertsmereDates(rows:string[][],now=new Date()){
  const today=londonDateKey(now);
  const narrow=rows.some(r=>/\bnarrow\b/i.test(r[2]));
  const letters=new Set(rows.map(r=>r[2]?.trim().match(/\b([AB])$/i)?.[1].toUpperCase()).filter(Boolean));
  if(!narrow && letters.size!==1) throw new Error('Hertsmere calendar unclear');
  const events=new Map<string,BinCollection>();
  const windows=new Map<string,CollectionWindow>();
  for(const [service,bin_type,colour,label] of services){
    const matches=rows.filter(r=>r[0]?.trim().toLowerCase()===service.toLowerCase());
    if(!matches.length) continue;
    const days=new Set(matches.map(r=>weekdays.indexOf(r[1]?.trim())));
    if(days.size!==1 || days.has(-1)) throw new Error('Hertsmere day unclear');
    const day=narrow && service==='Green'?1:[...days][0];
    for(const [monday,a] of weeks){
      const week=!narrow && letters.has('B')?3-a:a;
      if(service!=='Food' && week!==(service==='Refuse'?1:2)) continue;
      if(festive[monday] && service==='Green') continue;
      const offset=day+Number(holidayWeeks.has(monday));
      const normal=new Date(Date.parse(monday)+offset*86400000).toISOString().slice(0,10);
      const [date,alternative]=festive[monday]?.[day]??[normal];
      if(alternative){
        if(alternative<today) continue;
        const window=windows.get(date)??{first:date,second:alternative,services:[] as string[]};
        window.services.push(label);
        windows.set(date,window);
        continue;
      }
      // The general Monday holiday rule doesn't settle Good Friday.
      if(date<today || date==='2027-03-26' || date>'2027-06-30') continue;
      events.set(date+bin_type,{date,bin_type,colour,frequency:'unknown',
        dateSource:festive[monday]||holidayWeeks.has(monday)?'holiday':'calendar'});
    }
  }
  return {
    collections:[...events.values()].sort((a,b)=>a.date.localeCompare(b.date)),
    collectionWindows:[...windows.values()].sort((a,b)=>a.first.localeCompare(b.first)),
  };
}

async function read(postcode:string,id?:string){
  return publicForm(url,async page=>{
    const input='input.relation_path_type_ahead_search';
    await page.waitForSelector(input,{visible:true});
    await page.type(input,postcode,{delay:105});
    const selector='ul.result_list li';
    await page.waitForFunction((sel,pc)=>Array.from(document.querySelectorAll(sel)).some(e=>
      (e as HTMLElement).offsetWidth && e.textContent?.toUpperCase().replace(/\s/g,'').endsWith(pc)
    ),{},selector,postcode.toUpperCase().replace(/\s/g,''));
    const options=await page.$$eval(selector,els=>els.map(e=>(e as HTMLElement).innerText));
    const {offers,match}=labelChoices('hsm',postcode,options);
    const choice=match(id);
    if(!choice) return {offers,selection:null};
    const option=(await page.$$(selector))[choice.index];
    if(!option || (await option.evaluate(e=>(e as HTMLElement).innerText.trim().replace(/\s+/g,' ')))!==choice.display)
      throw new Error('Hertsmere list changed');
    await option.click();
    await page.click('input[type=submit][value="View collection days"]');
    await page.waitForSelector('table tr td');
    const rows=await page.$$eval('table tr',rs=>rs.map(r=>Array.from(r.querySelectorAll('td'),c=>c.innerText.trim()))
      .filter(c=>c.length===3 && /^(Recycling|Green|Refuse|Food)$/i.test(c[0])));
    return {offers,selection:{address:choice.display,...hertsmereDates(rows)}};
  });
}

export const hertsmereAdapter:BinAdapter={
  async lookupAddresses(pc){return (await read(pc)).offers;},
  async lookupSelection(pc,id){return (await read(pc,id)).selection;},
  async getCollections({postcode,uprn}){return (await read(postcode,uprn)).selection?.collections??[];},
};
