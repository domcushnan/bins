import { normalisePostcode, parseUkDate } from '../parsing';
import { publicForm } from './_public-form';
import { londonToday } from './_devon-address-finder';
import type { BinAddress, BinCollection } from '../types';
import type { BinAdapter } from './base';
import type { Page } from 'puppeteer-core';

const services:Record<string,BinCollection['bin_type']>={
  'Refuse Collection (General Rubbish)':'general',
  'Recycling Collection':'recycling',
  'Food Waste Collection':'food',
  'Paper And Card Collection':'recycling',
  'Garden Waste Collection':'garden',
  'Brown Bin Collection':'garden',
};

// The round column is the ordinary weekday. The date column includes changes.
// Trade collections can appear in the very same table as household waste.
export function suffolkDates(table:string[][],now=new Date()){
  const today=londonToday(now);
  const rows=new Map<string,BinCollection>();
  for(const [notes,when] of table){
    if(!Object.hasOwn(services,notes)||!when) continue;
    const date=parseUkDate(when,now);
    if(date && date>=today) rows.set(date+notes,{
      date,notes,bin_type:services[notes],colour:'unknown',frequency:'unknown',
    });
  }
  return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

const select='select[id$="_uprn"]';
async function submit(page:Page,id:string){
  await page.focus('[id$="_'+id+'"]');
  await page.keyboard.press('Enter');
}
function district(host:string):BinAdapter{
  function lookup<T>(raw:string, read:(page:Page,rows:BinAddress[])=>Promise<T>){
    const postcode=normalisePostcode(raw);
    return publicForm('https://'+host+'/check-your-collection-day',async page=>{
      await page.setViewport({width:1440,height:1080});
      const field='[id$="_postcode"]';
      await page.waitForSelector(field,{visible:true});
      await page.waitForNetworkIdle({idleTime:500,concurrency:2});
      const reject=await page.$('#ccc-reject-settings');
      if(reject && await reject.isVisible()) await reject.click();
      await page.type(field,postcode);
      await submit(page,'btnAddressLookup');
      await page.waitForSelector(select+' option:nth-child(2)');
      const options=await page.$$eval(select+' option',els=>els.map(e=>({
        uprn:e.getAttribute('value')||'',display:e.textContent?.trim()||'',
      })));
      const rows=options.filter(o=>/^\d{5,12}$/.test(o.uprn)&&o.display).map(o=>({...o,postcode}));
      return read(page,rows);
    });
  }
  async function lookupSelection(pc:string,uprn:string){
    return lookup(pc,async (page,rows)=>{
      const selected=rows.find(r=>r.uprn===uprn);
      if(!selected) return null;
      await page.select(select,uprn);
      await page.waitForNetworkIdle({idleTime:600,concurrency:0,timeout:5000}).catch(()=>{});
      await page.waitForSelector('[id$="_fcd_submit"]:enabled',{visible:true});
      // A fragment change alone does not mean a calendar was returned.
      await submit(page,'fcd_submit');
      await page.waitForSelector('table tr td',{visible:true,timeout:10000}).catch(async()=>{
        const info=await page.evaluate(()=>({
          scheme:location.protocol, form:!!document.querySelector('[id$="_fcd_submit"]'),
          tables:document.querySelectorAll('table').length,
          alert:!!document.querySelector('[role=alert]'), error:!!document.querySelector('#main-frame-error'),
          refused:/access denied|forbidden|captcha/i.test(document.body.innerText),
        }));
        console.warn('Suffolk calendar unavailable',host,JSON.stringify(info));
        throw new Error('No calendar');
      });
      const table=await page.$$eval('tr',rs=>rs.map(r=>Array.from(r.cells,c=>(c.textContent||"").trim().replace(/\s+/g," "))));
      const collections=suffolkDates(table);
      if (!collections.length) console.warn("Suffolk calendar empty",host,table.length,table.filter(r=>Object.hasOwn(services,r[0])).length);
      return {address:selected.display,collections};
    });
  }
  return {
    lookupSelection,
    lookupAddresses(pc){return lookup(pc,async (_page,rows)=>rows);},
    async getCollections(a){return (await lookupSelection(a.postcode,a.uprn))?.collections??[];},
  };
}
export const baberghAdapter=district('babergh.gov.uk');
export const midSuffolkAdapter=district('www.midsuffolk.gov.uk');
