import {load} from 'cheerio';
import {normalisePostcode,parseUkDate,assertNotBlocked} from '../parsing';
import {londonDateKey} from '../collection-time';
import type {BinAdapter} from './base';
import type {BinAddress,BinCollection} from '../types';

export const WEST_DUNBARTONSHIRE_GSS_CODE='S12000039';
const checker='https://www.west-dunbarton.gov.uk/recycling-and-waste/bin-collection-day';
const compact=(s:string)=>s.toUpperCase().replace(/\s/g,'');

async function page(params:Record<string,string>){
  const response=await fetch(checker+'?'+new URLSearchParams(params),{
    signal:AbortSignal.timeout(15000),redirect:'error',
  });
  const html=await response.text();
  assertNotBlocked(response,html,'West Dunbartonshire');
  if(!response.ok) throw new Error('West Dunbartonshire collection lookup unavailable');
  return html;
}

export function westDunbartonChoices(html:string,postcode:string){
  const $=load(html);
  const choices=new Map<string,BinAddress>();
  $('select[name=uprn] option').each((_,el)=>{
    const uprn=$(el).attr('value')?.trim();
    const display=$(el).text().trim().replace(/\s+/g,' ');
    if(uprn && /^\d{5,12}$/.test(uprn) && compact(display).endsWith(compact(postcode))){
      choices.set(uprn,{uprn,display,postcode});
    }
  });
  return [...choices.values()];
}

function fullDate(raw:string){
  const text=raw.replace(/\s+/g,' ').trim();
  if(!/^\w+day \d{1,2} \w+ \d{4}$/.test(text)) return null;
  const date=parseUkDate(text);
  if(!date || new Date(date).toLocaleDateString('en-GB',{weekday:'long',timeZone:'UTC'})!==text.split(' ')[0]) return null;
  return date;
}

export function westDunbartonDates(html:string,now=new Date()){
  const $=load(html);
  const today=londonDateKey(now);
  const moves=new Map<string,string>();
  // Apply only explicit replacements in the council's holiday table. A date
  // already moved in the property panel must not be shifted a second time.
  $('table').each((_,table)=>{
    if(!/usual uplift date\s*new uplift date/i.test($(table).find('tr').first().text())) return;
    $(table).find('tr').each((_,row)=>{
      const cells=$(row).find('td');
      const from=fullDate(cells.eq(0).text()),to=fullDate(cells.eq(1).text());
      if(from && to && from!==to) moves.set(from,to);
    });
  });
  const events=new Map<string,BinCollection>();
  $('.collection-rounds .round-info').each((_,panel)=>{
    const name=$(panel).find('.round-name').text().trim();
    const [bin_type,colour]=/^non-recyclable/i.test(name)?['general','unknown'] as const:
      /^blue\b/i.test(name)?['recycling','blue'] as const:
      /^brown\b/i.test(name)?['food','brown'] as const:['other','unknown'] as const;
    if(!name || name.length>60) return;
    $(panel).find('.next-date,.round-date').each((_,item)=>{
      const original=fullDate($(item).text());
      if(!original) return;
      const date=moves.get(original)??original;
      if(date<today) return;
      events.set(date+name,{date,bin_type,colour,notes:name,frequency:'unknown',
        dateSource:date===original?'council':'holiday'});
    });
  });
  return [...events.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

async function lookupAddresses(raw:string){
  const postcode=normalisePostcode(raw);
  return westDunbartonChoices(await page({postcode}),postcode);
}

export const westDunbartonshireAdapter:BinAdapter={
  lookupAddresses,
  async getCollections({postcode,uprn}){
    if(!/^\d{5,12}$/.test(uprn)) return [];
    const choices=await lookupAddresses(postcode);
    if(!choices.some(a=>a.uprn===uprn)) return [];
    return westDunbartonDates(await page({uprn}));
  },
};
