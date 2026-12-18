import type {BinAdapter} from './base';
import type {BinAddress,BinCollection} from '../types';
import {publicForm} from './_public-form';
import {parseNextWeekday} from '../parsing';

export const SOUTH_GLOUCESTERSHIRE_GSS_CODE='E06000025';
const url='https://apps.southglos.gov.uk/forms/waste-and-recycling-collection-dates';

// Read only the displayed next visits. The network response also contains
// service records for other purposes, including the previous collection.
export function southGlosDates(rows:string[][],now=new Date()){
  const items=new Map<string,BinCollection>();
  for(const [label,raw] of rows){
    if(!label||!raw) continue;
    const date=parseNextWeekday(raw.replace(/\s+/g,' '),now);
    if(!date) continue;
    const bin_type=/^black bin$/i.test(label)?'general':/^food bin$/i.test(label)?'food':
      /^recycling$/i.test(label)?'recycling':/^garden waste(?: bin)?$/i.test(label)?'garden':null;
    if(!bin_type) continue;
    items.set(date+bin_type,{date,bin_type,frequency:'unknown',colour:bin_type==='general'?'black':'unknown',dateSource:'council'});
  }
  return [...items.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

// Bind the visible cards to the property requested by the public form.
// Never use the service's internal records as dates or log the query.
export function matchesSouthGlosSelection(responseUrl:string,id:string){
  const url=new URL(responseUrl);
  return url.origin+url.pathname==='https://api.southglos.gov.uk/wastecomp/GetCollectionDetails' &&
    url.searchParams.getAll('uprn').length===1 && url.searchParams.get('uprn')===id;
}

async function read(postcode:string,id?:string){
  const pc=postcode.trim().toUpperCase().replace(/\s/g,'').replace(/(.{3})$/,' $1');
  return publicForm(url,async (page,step)=>{
    step('postcode');
    page.on('requestfailed',req=>{
      const host=new URL(req.url()).hostname;
      if(host.endsWith('.southglos.gov.uk') && ['script','xhr','fetch'].includes(req.resourceType())){
        console.warn('South Gloucestershire request failed',host,req.resourceType(),req.failure()?.errorText.match(/^net::(ERR_[A-Z_]+)$/)?.[1]);
      }
    });
    page.on('response',r=>{
      const host=new URL(r.url()).hostname;
      if(['webapps.southglos.gov.uk','api.southglos.gov.uk'].includes(host) && [401,403,429].includes(r.status())){
        console.warn('South Gloucestershire lookup declined',host,r.status());
        void page.close().catch(()=>{});
      }
    });
    const field='input[name=postcode]';
    await page.waitForSelector(field,{visible:true,timeout:18000}).catch(()=>{
      console.warn('South Gloucestershire missing postcode form');
      throw new Error('Missing postcode field');
    });
    await page.focus(field);
    await page.keyboard.sendCharacter(pc);
    step('search');
    async function proceed(){
      for(const b of await page.$$('button')){
        if(await b.evaluate(el=>el.offsetWidth>0 && el.innerText.trim()==='Continue')){
          await b.click();
          return;
        }
      }
      throw new Error('Missing Continue');
    }
    const request=page.waitForResponse(r=>r.url().startsWith('https://webapps.southglos.gov.uk/Webservices/SGC.RefuseCollectionService/RefuseCollectionService.svc/getAddresses/'),{timeout:21000}).catch(()=>{
      console.warn('South Gloucestershire address service timeout');
      throw new Error('No address response');
    });
    const [response]=await Promise.all([request,proceed()]);
    if(!response.ok()) throw new Error('Address lookup unavailable');
    step('addresses');
    const rows=await response.json();
    if(!Array.isArray(rows)) throw new Error('Address format changed');
    const valid=new Set(rows.filter(r=>r.Postcode?.toUpperCase().replace(/\s/g,'')===pc.replace(' ','')).map(r=>String(r.Uprn)));
    const offers:BinAddress[]=[];
    if(valid.size){
      await page.waitForSelector('select option:nth-child(2)');
      const choices=await page.$$eval('select option',options=>options.map(o=>({uprn:o.value,display:o.text.trim()})));
      for(const choice of choices){
        if(!choice.display || !/^\d+$/.test(choice.uprn) || !valid.delete(choice.uprn)) continue;
        offers.push({...choice,postcode:pc});
      }
      if(!offers.length) throw new Error('No matching options');
    }
    const offer=offers.find(o=>o.uprn===id);
    if(!offer) return {offers,dates:[]};
    step('calendar');
    const selected=await page.select('select',offer.uprn);
    if(selected.length!==1||selected[0]!==offer.uprn) throw new Error('Wrong selection');
    const [details]=await Promise.all([
      page.waitForResponse(r=>r.request().method()==='GET' && matchesSouthGlosSelection(r.url(),offer.uprn)),
      proceed(),
    ]);
    if(!details.ok()) throw new Error('Unavailable selection');
    await page.waitForSelector('.date-container .next-date__date',{visible:true});
    const dates=await page.$$eval('.date-container .next-date',cards=>cards.map(c=>[
      c.querySelector('p')?.innerText.trim()??'',c.querySelector<HTMLElement>('.next-date__date')?.innerText.trim()??'',
    ]));
    return {offers,dates:southGlosDates(dates)};
  },{width:1280,height:960});
}
export const southGloucestershireAdapter:BinAdapter={
  async lookupAddresses(pc){return (await read(pc)).offers;},
  async lookupSelection(pc,id){
    const {offers,dates}=await read(pc,id);
    const offer=offers.find(o=>o.uprn===id);
    return offer ? {address:offer.display,collections:dates} : null;
  },
  async getCollections({postcode,uprn,display}){
    const {offers,dates}=await read(postcode,uprn);
    if(!offers.some(o=>o.uprn===uprn && o.display===display)) throw new Error('Selection changed');
    return dates;
  },
};
