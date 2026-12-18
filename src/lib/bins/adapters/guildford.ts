import {createHash} from 'node:crypto';
import {normalisePostcode,parseUkDate} from '../parsing';
import {londonDateKey} from '../collection-time';
import type {BinAddress,BinCollection} from '../types';
import type {BinAdapter} from './base';
import {publicForm} from './_public-form';

const types=new Map<string,BinCollection['bin_type']>([
  ['Food Containers','food'],['Refuse Containers','general'],
  ['Recycling Containers','recycling'],['Garden Waste Containers','garden'],
]);

export function guildfordDates(rows:string[][],now=new Date()){
  const today=londonDateKey(now);
  const result=new Map<string,BinCollection>();
  if(rows[0]?.join('|')!=='Bin Type|Previous Collection|Next Collection') return [];
  for(const [label,,next] of rows.slice(1)){
    const bin_type=types.get(label?.split('\n')[0].trim());
    if(!bin_type || !/^\w+day, \d{1,2} \w+(?: \d{4})?$/.test(next)) continue;
    const date=parseUkDate(next,now);
    if(!date || date<today || Date.parse(date)-Date.parse(today)>60*86400000 ||
      new Date(date).toUTCString().slice(0,3)!==next.slice(0,3)) continue;
    result.set(date+bin_type,{date,bin_type,frequency:'unknown',colour:'unknown',dateSource:'council'});
  }
  return [...result.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

function read(raw:string,id?:string){
  const postcode=normalisePostcode(raw);
  return publicForm('https://my.guildford.gov.uk/customers/s/view-bin-collections',async page=>{
    async function control(role:string,name?:string){
      const el=await page.waitForSelector('::-p-aria('+(name?'[name="'+name+'"]':'')+'[role="'+role+'"])',{visible:true});
      if(!el) throw new Error('Missing Guildford form control');
      return el;
    }
    await (await control('textbox')).type(postcode);
    await (await control('button','Find address')).click();
    await control('radio');
    const choices:BinAddress[]=[];
    let selected;
    for(const row of await page.$$('pierce/tr')){
      const radio=await row.$('pierce/input[type=radio]');
      if(!radio) continue;
      const display=await row.evaluate(e=>(e as HTMLTableRowElement).cells[1]?.innerText.trim().replace(/\s+/g,' '));
      if(!display?.toUpperCase().endsWith(postcode)) continue;
      // Salesforce exposes row positions. Re-match the full label on each visit.
      const uprn='guild-'+createHash('sha256').update(display).digest('hex').slice(0,32);
      if(choices.some(c=>c.uprn===uprn)) throw new Error('Ambiguous Guildford property');
      choices.push({display,postcode,uprn});
      if(uprn===id) selected={radio,display};
    }
    if(!selected) return {choices,result:null};
    await selected.radio.press('Space');
    await (await control('button','Continue')).click();
    await page.waitForFunction(()=>document.body.innerText.includes('Next Collection') &&
      /day, \d{1,2} \w+/.test(document.body.innerText));
    await page.waitForNetworkIdle({idleTime:550,timeout:3000}).catch(()=>{});
    const rows=await page.$$eval('pierce/tr',els=>els.map(e=>Array.from((e as HTMLTableRowElement).cells,c=>c.innerText.trim())));
    return {choices,result:{address:selected.display,collections:guildfordDates(rows)}};
  });
}

export const guildfordAdapter:BinAdapter={
  async lookupAddresses(pc){return (await read(pc)).choices;},
  async lookupSelection(pc,id){return (await read(pc,id)).result;},
  async getCollections(a){return (await read(a.postcode,a.uprn)).result?.collections??[];},
};
