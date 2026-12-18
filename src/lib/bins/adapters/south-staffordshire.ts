import {londonDateKey} from '../collection-time';
import {parseUkDate} from '../parsing';
import type {BinCollection} from '../types';
import type {BinAdapter} from './base';
import {publicForm} from './_public-form';
import {postcodeChoices} from './_firmstep-picker';

const url='https://www.sstaffs.gov.uk/viewyourcollectioncalendar';
const services=new Map<string,BinCollection['bin_type']>([
  ['general waste','general'],['recycling','recycling'],['garden waste','garden'],['food waste','food'],
]);

// The leading card is date then services, followed by service/date table rows.
export function southStaffordshireDates(text:string,now=new Date()){
  const today=londonDateKey(now);
  const rows=new Map<string,BinCollection>();
  function add(raw:string,label:string){
    if(!/^\w+day, \d{1,2} \w+ \d{4}$/.test(raw)) return;
    const date=parseUkDate(raw);
    if(!date || date<today || new Date(date).toUTCString().slice(0,3)!==raw.slice(0,3)) return;
    for(const part of label.split('&')){
      const bin_type=services.get(part.toLowerCase().trim());
      if(bin_type) rows.set(date+bin_type,{date,bin_type,colour:'unknown',frequency:'unknown',dateSource:'council'});
    }
  }
  const lines=text.split('\n').map(l=>l.trim()).filter(Boolean);
  const i=lines.findIndex(l=>l.includes('Your next collection is on'));
  if(i>=0 && lines[i+1]){
    for(const label of lines.slice(i+2,i+4)){
      if(label.includes('\t')) break;
      add(lines[i+1],label);
    }
  }
  for(const line of lines){
    const [service,date]=line.split('\t');
    if(date) add(date.trim(),service);
  }
  return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

async function read(postcode:string,id?:string){
  return publicForm(url,async page=>{
    await page.setViewport({width:1280,height:840});
    await page.waitForSelector('#edit-postcode');
    await page.waitForNetworkIdle({idleTime:650,timeout:3500}).catch(()=>{});
    const dismiss=await page.$('#prefix-dismissButton');
    if(dismiss && await dismiss.isVisible()) await dismiss.click();
    await page.waitForSelector('#edit-postcode',{visible:true});
    await page.focus('#edit-postcode');
    await page.keyboard.type(postcode);
    await page.focus('#edit-locate-address');
    await page.keyboard.press('Enter');
    const selector='select[name=objectId]';
    await page.waitForSelector(selector,{visible:true});
    const offers=postcodeChoices(await page.$$eval(selector+' option',els=>els.map(o=>({
      uprn:(o as HTMLOptionElement).value,display:o.textContent?.trim()??'',
    }))),postcode);
    const chosen=offers.find(o=>o.uprn===id);
    if(!chosen) return {offers,selection:null};
    await page.select(selector,chosen.uprn);
    await page.focus('input[id^=edit-submit--][value=Search]');
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.body.innerText.includes('Your next collection is on'));
    const collections=southStaffordshireDates(await page.evaluate(()=>document.body.innerText));
    return {offers,selection:{address:chosen.display,collections}};
  });
}

export const southStaffordshireAdapter:BinAdapter={
  async lookupAddresses(pc){return (await read(pc)).offers;},
  async lookupSelection(pc,id){return (await read(pc,id)).selection;},
  async getCollections({postcode,uprn}){return (await read(postcode,uprn)).selection?.collections??[];},
};
