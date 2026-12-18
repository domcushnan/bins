// The current Hackney checker supplies the public address suggestions and
// dated collections in two JSON responses. Let its own page run both requests.
import type {BinAdapter} from './base';
import type {BinAddress,BinCollection} from '../types';
import {normalisePostcode} from '../parsing';
import {collectionDateKey,londonDateKey} from '../collection-time';
import {publicForm} from './_public-form';

export const HACKNEY_GSS_CODE='E09000012';
const checker='https://hackney-waste-pages-ws-hdc8dea0a2b4bsf2.uksouth-01.azurewebsites.net/';
const api='https://hackney-waste-api-live.azurewebsites.net/';
type Offer={uprn?:string|number;summary?:string;postcode?:string};
type Result={
  property?:{uprn?:string|number;postCode?:string};
  collections?:Array<{serviceName?:string;collectionDate?:string}>;
};
const compact=(s?:string)=>s?.replace(/\s/g,'').toUpperCase();
const clean=(s:string)=>s.replace(/\s+/g,' ').trim();

export function hackneyOptions(rows:Offer[],postcode:string){
  const offers=new Map<string,BinAddress>();
  for(const r of rows){
    const uprn=String(r.uprn??'').trim();
    if(!/^\d{5,12}$/.test(uprn) || compact(r.postcode)!==compact(postcode) || !r.summary?.trim()) continue;
    const display=clean(r.summary);
    if(offers.has(uprn) && offers.get(uprn)?.display!==display) throw new Error('Ambiguous property');
    offers.set(uprn,{uprn,display,postcode});
  }
  return [...offers.values()];
}

export function hackneyDates(result:Result,address:BinAddress,now=new Date()){
  if(String(result.property?.uprn)!==address.uprn ||
    compact(result.property?.postCode)!==compact(address.postcode)) return [];
  const today=londonDateKey(now);
  const events=new Map<string,BinCollection>();
  for(const row of result.collections??[]){
    const date=collectionDateKey(row.collectionDate??'');
    const service=row.serviceName??'';
    if(!date || date<today || /commercial|trade/i.test(service)) continue;
    const bin_type=/food/i.test(service)?'food':/recycling/i.test(service)?'recycling':
      /garden/i.test(service)?'garden':/residual|refuse|rubbish/i.test(service)?'general':null;
    if(bin_type) events.set(date+bin_type,{date,bin_type,colour:'unknown',frequency:'unknown',dateSource:'council'});
  }
  return [...events.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

function read(raw:string,id?:string){
  const postcode=normalisePostcode(raw);
  return publicForm(checker,async page=>{
    page.on('response',r=>{
      if(r.url().startsWith(api) && [401,403,429].includes(r.status())) void page.close().catch(()=>{});
    });
    const response=(op:string)=>page.waitForResponse(r=>r.url().startsWith(api) &&
      r.url().includes('/property/'+op+'/') && r.request().method()==='GET');
    await page.waitForSelector('#postcode-search',{visible:true});
    await page.type('#postcode-search',postcode);
    const [list]=await Promise.all([response('postcode-lookup'),page.click('::-p-aria([name="Search for your address"][role="button"])')]);
    if(!list.ok()) throw new Error('Address search failed');
    const choices=hackneyOptions(await list.json(),postcode);
    const selected=choices.find(a=>a.uprn===id);
    if(!selected) return {choices,result:null};
    await page.waitForSelector('#address-result option:nth-child(2)');
    const options=await page.$$eval('#address-result option',els=>els.map(e=>({label:e.textContent??'',value:(e as HTMLOptionElement).value})));
    const matched=options.filter(o=>clean(o.label)===selected.display && o.value);
    if(matched.length!==1) return {choices,result:null};
    await page.select('#address-result',matched[0].value);
    const [data]=await Promise.all([response('collections'),page.click('::-p-aria([name="Go"][role="button"])')]);
    if(!data.ok()) throw new Error('Collection lookup failed');
    return {choices,result:{address:selected.display,collections:hackneyDates(await data.json(),selected)}};
  });
}
export const hackneyAdapter:BinAdapter={
  async lookupAddresses(pc){return (await read(pc)).choices;},
  async lookupSelection(pc,id){return (await read(pc,id)).result;},
  async getCollections(a){return (await read(a.postcode,a.uprn)).result?.collections??[];},
};
