import { londonDateKey } from '../collection-time';
import { parseUkDate } from '../parsing';
import type { BinCollection } from '../types';
import type { BinAdapter } from './base';
import { labelChoices } from './_label-choices';
import { publicForm } from './_public-form';

const url = 'https://myproperty.molevalley.gov.uk/molevalley/';
const services = new Map<string,[BinCollection['bin_type'],string]>([
  ['refuse (black bin)',['general','black']],
  ['recycling (green bin)',['recycling','green']],
  ['garden waste (brown lid)',['garden','brown']],
  ['food waste',['food','unknown']],
]);

export function moleValleyDates(text:string,now=new Date()){
  const lines = text.split('\n').map(s=>s.trim()).filter(Boolean);
  const events = new Map<string,BinCollection>();
  const today = londonDateKey(now);
  for(const [i,line] of lines.entries()){
    const service = services.get(line.toLowerCase());
    if(!service) continue;
    const m = /^Next collection - \(([a-z]{3})\) (\d{2}\/\d{2}\/\d{4})$/i.exec(lines[i+1]??'');
    if(!m) continue;
    const date = parseUkDate(m[2]);
    if(!date || date<today || new Date(date).toUTCString().slice(0,3)!==m[1]) continue;
    const [bin_type,colour]=service;
    events.set(date+bin_type,{bin_type,colour,date,frequency:'unknown'});
  }
  return [...events.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

async function read(postcode:string,id?:string){
  return publicForm(url,async page=>{
    await page.waitForSelector('#searchInput',{visible:true});
    await page.focus('#searchInput');
    await page.keyboard.sendCharacter(postcode);
    const list = '.search-results li';
    await page.waitForSelector(list,{visible:true});
    await page.waitForNetworkIdle({idleTime:600,timeout:3500}).catch(()=>{});
    const labels=new Set<string>();
    const ambiguous=new Set<string>();
    const pages = new Set<string>();
    // This picker can repeat a row on adjacent pages and reorder a page.
    // Click handlers contain page-local indexes, so deduplicate overlapping
    // pages by label. Refuse duplicates within a single offered page.
    for(let i=0;i<10;i++){
      const current=await page.$$eval(list,els=>els.map(el=>({
        text:(el as HTMLElement).innerText.trim().replace(/\s+/g,' '),
        target:el.getAttribute('onclick'),
      })));
      if(!current.length) break;
      const key=current.map(c=>c.text).join('\n');
      if(pages.has(key)) break;
      pages.add(key);
      for(const {text,target} of current){
        if(!target || current.filter(c=>c.text===text).length!==1) ambiguous.add(text);
        else labels.add(text);
      }
      const {match}=labelChoices('mv',postcode,current.map(c=>c.text));
      const chosen=match(id);
      if(chosen && !ambiguous.has(chosen.display)){
        const option=(await page.$$(list))[chosen.index];
        if(!option || !await option.evaluate((el,item)=>el.getAttribute('onclick')===item.target &&
          (el as HTMLElement).innerText.trim().replace(/\s+/g,' ')===item.text,current[chosen.index])) break;
        await option.click();
        await page.waitForFunction(()=>/Next collection - \(\w+\) \d{2}\/\d{2}\/\d{4}/.test(document.body.innerText),{timeout:20000});
        await page.waitForNetworkIdle({idleTime:600,timeout:3000}).catch(()=>{});
        const collections=moleValleyDates(await page.evaluate(()=>document.body.innerText));
        return {offers:[],selection:{address:chosen.display,collections}};
      }
      if(current.length<10 || !await page.$('#nextBtn:not(:disabled):not(.disabled)')) break;
      await page.click('#nextBtn');
      await page.waitForFunction((sel,old)=>Array.from(document.querySelectorAll(sel))
        .map(el=>(el as HTMLElement).innerText.trim().replace(/\s+/g,' ')).join('\n')!==old,
        {timeout:3500},list,key).catch(()=>{});
    }
    const {offers}=labelChoices('mv',postcode,[...labels.keys()].filter(label=>!ambiguous.has(label)));
    offers.sort((a,b)=>a.display.localeCompare(b.display,'en-GB',{numeric:true}));
    return {offers,selection:null};
  });
}

export const moleValleyAdapter:BinAdapter = {
  async lookupAddresses(pc){return (await read(pc)).offers;},
  async lookupSelection(pc,id){return (await read(pc,id)).selection;},
  async getCollections({postcode,uprn}){return (await read(postcode,uprn)).selection?.collections ?? [];},
};
