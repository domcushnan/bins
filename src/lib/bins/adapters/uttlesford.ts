import type { BinCollection } from '../types';
import type { BinAdapter } from './base';
import { londonDateKey } from '../collection-time';
import { parseUkDate } from '../parsing';
import { labelChoices } from './_label-choices';
import { publicForm } from './_public-form';

const url='https://bins.uttlesford.gov.uk/';
// The table repeats the same alt text every week. Use the actual icons
// mapped by the visible key beneath the calendar.
const key=new Map<string,[BinCollection['bin_type'],string]>([
  ['key-green.png',['recycling','green']],
  ['key-black.png',['general','grey']],
  ['key-brown.png',['food','brown']],
]);

export function uttlesfordDates(rows:{text:string,icons:string[]}[],now=new Date()){
  const today=londonDateKey(now);
  const end=Date.parse(today)+60*86400000;
  const events=new Map<string,BinCollection>();
  for(const row of rows){
    const m=/^([a-z]+day) (\d{1,2}(?:st|nd|rd|th)? [a-z]+)$/i.exec(row.text.trim());
    if(!m) continue;
    for(const year of [Number(today.slice(0,4)),Number(today.slice(0,4))+1]){
      const date=parseUkDate(m[2]+' '+year);
      if(!date || date<today || Date.parse(date)>end ||
        new Date(date).toLocaleDateString('en-GB',{weekday:'long',timeZone:'UTC'})!==m[1]) continue;
      for(const icon of row.icons){
        const service=key.get(icon);
        if(!service) continue;
        const [bin_type,colour]=service;
        events.set(date+bin_type,{bin_type,colour,frequency:'unknown',date,dateSource:'council'});
      }
    }
  }
  return [...events.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

async function read(postcode:string,id?:string){
  return publicForm(url,async page=>{
    await page.waitForSelector('#postcode',{visible:true});
    await page.focus('#postcode');
    await page.keyboard.type(postcode);
    await page.keyboard.press('Enter');
    const selector='select[name=housenn],select#housenn';
    await page.waitForFunction(sel=>((document.querySelector(sel) as HTMLSelectElement)?.options.length??0)>1,{},selector);
    const options=await page.$eval(selector,el=>Array.from((el as HTMLSelectElement).options)
      .filter(o=>o.value && o.text.trim()).map(o=>({value:o.value,label:o.text.trim()})));
    const {offers,match}=labelChoices('utt',postcode,options.map(o=>o.label+', '+postcode));
    const selected=match(id);
    if(!selected) return {offers,selection:null};
    await page.select(selector,options[selected.index].value);
    const view='form[action*="collections"] input[type=image][alt="View your waste collection days"]';
    await page.waitForSelector(view,{visible:true});
    await page.click(view);
    await page.waitForSelector('tr img[src*="key-"]');
    const rows=await page.$$eval('tr',els=>els.map(e=>({
      text:e.innerText.trim(),icons:Array.from(e.querySelectorAll('img'),img=>new URL(img.src).pathname.split('/').pop()??''),
    })));
    const collections=uttlesfordDates(rows);
    return {offers,selection:{address:selected.display,collections}};
  });
}

export const uttlesfordAdapter:BinAdapter={
  async lookupAddresses(pc){return (await read(pc)).offers;},
  async lookupSelection(pc,id){return (await read(pc,id)).selection;},
  async getCollections({postcode,uprn}){return (await read(postcode,uprn)).selection?.collections??[];},
};
