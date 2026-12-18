import type {BinAdapter} from './base';
import type {BinAddress} from '../types';
import {parseEastStaffsCollections} from './east-staffordshire';
import {publicForm} from './_public-form';

const start='https://www.eaststaffsbc.gov.uk/bins-rubbish-recycling/collection-dates';
const selector='.views-row a[href*="/collection-dates/"]';

export function offeredStaffsAddress(href:string,label:string,postcode:string):BinAddress|null{
  if(!href.startsWith(start+'/')) return null;
  const uprn=href.slice(start.length+1);
  const display=label.trim().replace(/\s+/g,' ');
  if(!/^\d{1,12}$/.test(uprn)||!display) return null;
  return {uprn,postcode,display};
}

// The Drupal property code is an opaque choice, not a resident-entered UPRN.
// Rediscover it under the requested postcode before following the offered link.
async function read(postcode:string,id?:string){
  return publicForm(start,async(page,step)=>{
    step('postcode');
    const field='input[name=postal_code]';
    await page.waitForSelector(field,{visible:true});
    await page.type(field,postcode);
    step('search');
    async function navigate(action:()=>Promise<unknown>){
      const [response]=await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),action()]);
      if(!response?.ok()) throw new Error('Council page unavailable');
    }
    await navigate(()=>page.keyboard.press('Enter'));
    step('addresses');
    const offers=new Map<string,BinAddress>();
    for(let n=0;n<10;n++){
      const url=new URL(page.url());
      if(url.origin+url.pathname!==start||url.searchParams.get('postal_code')!==postcode)
        throw new Error('Postcode mismatch');
      const choices=await page.$$eval(selector,links=>links.map(a=>({
        href:(a as HTMLAnchorElement).href,label:a.textContent??'',
      })));
      for(const {href,label} of choices){
        const row=offeredStaffsAddress(href,label,postcode);
        if(!row) continue;
        offers.set(row.uprn,row);
        if(row.uprn!==id) continue;
        step('calendar');
        const link=await page.$(selector+'[href$="/'+row.uprn+'"]');
        if(!link||await link.evaluate(e=>(e as HTMLAnchorElement).href)!==href) throw new Error('Missing option');
        await navigate(()=>link.press('Enter'));
        if(page.url()!==href) throw new Error('Wrong property');
        const collections=parseEastStaffsCollections(await page.content()).map(c=>({...c,dateSource:'council' as const}));
        return {offers:[],selection:{address:row.display,collections}};
      }
      const next=await page.$('.pager__item--next a');
      if(!next) break;
      const target=new URL(await next.evaluate(e=>(e as HTMLAnchorElement).href));
      if(target.origin+target.pathname!==start||target.searchParams.get('postal_code')!==postcode||
         target.searchParams.get('page')!==String(n+1)||n===9) throw new Error('Incomplete address list');
      await navigate(()=>next.press('Enter'));
    }
    if(!offers.size) throw new Error('No verified options');
    return {offers:[...offers.values()],selection:null};
  });
}
export const eastStaffsPicker:BinAdapter={
  async lookupAddresses(pc){return (await read(pc)).offers;},
  async lookupSelection(pc,id){return (await read(pc,id)).selection;},
  async getCollections({postcode,uprn}){return (await read(postcode,uprn)).selection?.collections??[];},
};
