import {londonDateKey} from '../collection-time';
import {parseUkDate} from '../parsing';
import type {BinCollection} from '../types';
import type {BinAdapter} from './base';
import {publicForm} from './_public-form';
import {postcodeChoices} from './_firmstep-picker';

const url='https://service.folkestone-hythe.gov.uk/webapp/myarea/index.php';
const services=new Map<string,BinCollection['bin_type']>([
  ['Food Waste','food'],['General Waste','general'],['Recycling (mixed)','recycling'],
  ['Paper & Card','recycling'],['Garden Waste','garden'],
]);

export function folkestoneDates(text:string,now=new Date()){
  const rows=new Map<string,BinCollection>();
  const today=londonDateKey(now);
  const lines=text.split('\n').map(l=>l.trim()).filter(Boolean);
  for(const [index,notes] of lines.entries()){
    const bin_type=services.get(notes);
    if(!bin_type) continue;
    const next=lines[index+(/^\(/.test(lines[index+1]??'')?2:1)];
    const m=/^Next Scheduled Collection:\s*(\w+day), (\d{1,2} \w+ \d{4})\b/i.exec(next??'');
    if(!m) continue;
    const date=parseUkDate(m[2]);
    if(!date || date<today || new Date(date).toUTCString().slice(0,3)!==m[1].slice(0,3)) continue;
    // The checker already moves the Thursday round to Friday 1 January.
    // Only suppress garden dates in the separately published suspension.
    if(bin_type==='garden' && date>='2026-12-28' && date<='2027-01-08') continue;
    rows.set(date+notes,{date,bin_type,notes,frequency:'unknown',colour:'unknown',dateSource:'council'});
  }
  return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

async function read(postcode:string,id?:string){
  return publicForm(url,async page=>{
    await page.waitForSelector('#searchFor',{visible:true});
    await page.focus('#searchFor');
    await page.keyboard.type(postcode);
    await page.keyboard.press('Enter');
    const selector='select[name=address],select#address';
    await page.waitForSelector(selector,{visible:true});
    const options=await page.$eval(selector,el=>Array.from((el as HTMLSelectElement).options)
      .filter(o=>o.className.startsWith('R')).map(o=>({uprn:o.value,display:o.text.trim()})));
    const offers=postcodeChoices(options,postcode);
    const chosen=offers.find(o=>o.uprn===id);
    if(!chosen) return {offers,selection:null};
    await page.select(selector,chosen.uprn);
    await page.click('input[value=SELECT],button[value=SELECT]');
    await page.waitForFunction(()=>document.body.innerText.includes('Next Scheduled Collection:'));
    const collections=folkestoneDates(await page.evaluate(()=>document.body.innerText));
    return {offers,selection:{address:chosen.display,collections}};
  });
}

export const folkestoneHytheAdapter:BinAdapter={
  async lookupAddresses(pc){return (await read(pc)).offers;},
  async lookupSelection(pc,id){return (await read(pc,id)).selection;},
  async getCollections({postcode,uprn}){return (await read(postcode,uprn)).selection?.collections??[];},
};
