import type {BinAdapter} from './base';
import {publicForm} from './_public-form';
import {postcodeChoices} from './_firmstep-picker';
import type {BinCollection} from '../types';
import {parseNextWeekday,parseUkDate} from '../parsing';
import {londonDateKey} from '../collection-time';

const wiganBins={
  black:['general','Black bin · General waste'],brown:['recycling','Brown bin · Mixed recycling'],
  blue:['recycling','Blue bin · Paper and card'],green:['garden','Green bin · Food and garden'],
} as const;
type Card={heading:string;today:boolean;date:string};
export function wiganCards(cards:Card[],now=new Date()){
  const today=londonDateKey(now);
  const visits=new Map<string,BinCollection>();
  for(const card of cards){
    const colour=card.heading.trim().toLowerCase().replace(/ bin$/,'');
    if(!Object.hasOwn(wiganBins,colour)) continue;
    const [bin_type,notes]=wiganBins[colour as keyof typeof wiganBins];
    const next=parseUkDate(card.date,now);
    for(const date of [card.today?today:null,next]){
      if(date && date>=today) visits.set(date+colour,{date,bin_type,colour,notes,
        frequency:colour==='green'?'fortnightly':'three-weekly',dateSource:'council'});
    }
  }
  return [...visits.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

const northServices={rubbish:'general',recycling:'recycling','garden waste':'garden',food:'food'} as const;
export function northSomersetRows(rows:string[][],now=new Date()){
  const visits=new Map<string,BinCollection>();
  for(const [name,...cells] of rows){
    const key=name?.trim().toLowerCase();
    if(!Object.hasOwn(northServices,key)) continue;
    const bin_type=northServices[key as keyof typeof northServices];
    for(const text of cells.slice(0,2)){
      const date=parseNextWeekday(text.trim().replace(/\s+/g,' '),now);
      if(date) visits.set(date+bin_type,{date,bin_type,colour:'unknown',frequency:'unknown',dateSource:'council'});
    }
  }
  return [...visits.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

// Submit the displayed forms in one browser. In particular, retain Wigan's
// current option value, which can include both a prefix and leading zeroes.
function picker(wigan:boolean):BinAdapter{
  const start=wigan?'https://apps.wigan.gov.uk/MyNeighbourhood/':'https://forms.n-somerset.gov.uk/Waste/CollectionSchedule';
  const input=wigan?'#ContentPlaceHolder1_txtPostcode':'#Postcode';
  const submit=wigan?'#ContentPlaceHolder1_btnPostcodeSearch':'form:has(#Postcode) [type=submit]';
  const select=wigan?'select[id$=lstAddresses]':'#SelectedUprn';
  function read(postcode:string,id?:string){
    return publicForm(start,async(page,step)=>{
      step('postcode');
      await page.waitForSelector(input,{visible:true});
      await page.type(input,postcode);
      step('search');
      await page.$eval(submit,e=>(e as HTMLElement).click());
      step('addresses');
      await page.waitForSelector(select,{visible:true});
      const options=await page.$$eval(select+' option',els=>els.map(el=>({
        value:el.getAttribute('value')??'',display:el.textContent?.trim()??'',
      })));
      const rows=options.map(r=>({...r,uprn:wigan?r.value.replace(/^UPRN/,''):r.value}));
      const offers=postcodeChoices(rows,postcode);
      if(!offers.length) throw new Error('Address list unavailable');
      const chosen=offers.find(a=>a.uprn===id);
      if(!chosen) return {offers,selection:null};
      const matches=rows.filter(o=>o.uprn===id);
      if(matches.length!==1) return {offers,selection:null};
      step('calendar');
      await page.select(select,matches[0].value);
      let collections:BinCollection[];
      if(wigan){
        await page.waitForSelector('div[id$=BinContainer] .bin-date-number');
        const cards=await page.$$eval('div[id$=BinContainer]',els=>els.map(e=>({
          heading:e.querySelector('h2')?.textContent??'',
          today:e.querySelector('.todayNotification')?.textContent?.trim()==='TODAY',
          date:['number','month','year'].map(k=>e.querySelector('.bin-date-'+k)?.textContent?.trim()).join(' '),
        })));
        collections=wiganCards(cards);
      }else{
        await page.click('form:has(#SelectedUprn) [type=submit]');
        await page.waitForSelector('table tr td');
        collections=northSomersetRows(await page.$$eval('table tr',els=>els.map(e=>
          Array.from(e.querySelectorAll('th,td'),c=>c.textContent?.trim()??''))));
      }
      return {offers,selection:{address:chosen.display,collections}};
    });
  }
  return {
    async lookupAddresses(pc){return (await read(pc)).offers;},
    async lookupSelection(pc,id){return (await read(pc,id)).selection;},
    async getCollections({postcode,uprn}){return (await read(postcode,uprn)).selection?.collections??[];},
  };
}
export const wiganPicker=picker(true);
export const northSomersetPicker=picker(false);
