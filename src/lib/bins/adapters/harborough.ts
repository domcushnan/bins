import {publicForm} from './_public-form';
import {normalisePostcode,parseUkDate} from '../parsing';
import {londonDateKey,daysBetween} from '../collection-time';
import type {BinAdapter} from './base';
import type {BinCollection} from '../types';

const url='https://harborough.fccenvironment.co.uk/';

export function harboroughVisits(lines:string[],now=new Date()){
  const today=londonDateKey(now);
  const visits:BinCollection[]=[];
  for(const line of lines){
    const printed=line.match(/\b\d{1,2}(?:st|nd|rd|th)?\s+[a-z]+(?:\s+\d{4})?\b/i)?.[0];
    if(!printed)continue;
    const date=parseUkDate(printed,now);
    if(!date || date<today || daysBetween(today,date)>60)continue;
    const type=/blue.lidded|recycling collection/i.test(line)?'recycling':
      /black bin|non.recyclable/i.test(line)?'general':/green bin|garden waste/i.test(line)?'garden':null;
    if(!type)return [];
    visits.push({date,bin_type:type,frequency:'unknown',dateSource:'council',
      colour:type==='recycling'?'blue':type==='general'?'black':'green'});
  }
  return visits.sort((a,b)=>a.date.localeCompare(b.date));
}

// Public postcode form only. Stop before any missed-bin or garden order form.
async function lookup(raw:string,id?:string){
  const postcode=normalisePostcode(raw);
  return publicForm(url,async(page,step)=>{
    step('postcode');
    await page.waitForSelector('input[name=post_code]',{visible:true});
    await page.type('input[name=post_code]',postcode);
    await page.keyboard.press('Enter');
    step('addresses');
    const picker='select[name=Uprn]';
    await page.waitForSelector(picker+' option:nth-child(2)');
    const options=await page.$$eval(picker+' option',rows=>rows.map(r=>({
      uprn:r.getAttribute('value')??'',display:r.textContent?.trim()??'',
    })));
    const rows=options.filter(x=>/^\d{5,12}$/.test(x.uprn) &&
      x.display.replace(/\s/g,'').toUpperCase().endsWith(postcode.replace(/\s/g,''))).map(x=>({...x,postcode}));
    const match=rows.find(r=>r.uprn===id);
    if(!match)return {rows,selection:null};
    step('calendar');
    await page.select(picker,match.uprn);
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('button')).some(b=>b.innerText.trim()==='Continue' && !b.disabled));
    await page.evaluate(()=>Array.from(document.querySelectorAll('button')).find(b=>b.innerText.trim()==='Continue')?.click());
    await page.waitForSelector('li span.pull-right');
    const lines=await page.$$eval('li span.pull-right',els=>els.map(e=>e.parentElement?.innerText??''));
    return {rows,selection:{address:match.display,collections:harboroughVisits(lines)}};
  });
}
export const harboroughAdapter:BinAdapter={
  async lookupAddresses(pc){return (await lookup(pc)).rows;},
  async lookupSelection(pc,id){return (await lookup(pc,id)).selection;},
  async getCollections(a){return (await lookup(a.postcode,a.uprn)).selection?.collections??[];},
};
