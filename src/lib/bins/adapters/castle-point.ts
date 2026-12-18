import {castleGardenOpen} from '../castle-garden';
import {load} from 'cheerio';
import {londonDateKey} from '../collection-time';
import {assertNotBlocked} from '../parsing';
import type {BinAddress,BinCollection} from '../types';
import type {BinAdapter} from './base';

// Local only while the hosted connection times out.
// The public My Street service indexes streets by initial, not postcode.
// Share directory pages and calendars across postcodes without storing searches.
const base='https://apps.castlepoint.gov.uk/cpapps/index.cfm?fa=';
async function page(query:string) {
  const res=await fetch(base+query,{next:{revalidate:3600},signal:AbortSignal.timeout(18000)})
    .catch((error:unknown)=>{
      const cause=error instanceof Error ? error.cause as {code?:string}|undefined : undefined;
      console.warn('Castle Point transport',error instanceof Error ? error.name : 'Error',cause?.code);
      throw new Error('Street service unavailable');
    });
  if(!res.ok) console.warn('Castle Point HTTP',res.status);
  const html=await res.text();
  assertNotBlocked(res,html,'Castle Point');
  if(!res.ok) throw new Error('Street service unavailable');
  return html;
}
const clean=(s:string)=>s.trim().toUpperCase().replace(/\s+/g,' ');
export function streets(html:string,postcode:string,detail:string){
  const $=load(html);
  const query=clean(detail);
  const offers=new Map<string,BinAddress>();
  $('ol[aria-label^="Street list"] a').each((_,el)=>{
    const id=$(el).attr('href')?.match(/^index\.cfm\?fa=myStreet\.displayDetails&roadID=(\d+)$/i)?.[1];
    const display=clean($(el).text());
    if(id && display.startsWith(query)){
      const uprn='cp-'+query[0]+'-'+id;
      offers.set(uprn,{uprn,postcode,display});
    }
  });
  return [...offers.values()];
}
const months='January February March April May June July August September October November December'.split(' ');
export function streetCalendar(html:string,street:string,now=new Date()){
  const $=load(html);
  const heading=$('#wasteCalendarContainer h1').first().text().trim().match(/- (\w+) (\d{4})$/);
  const name=clean($('.streetName').first().text().replace(/^\s*Street:\s*/i,''));
  if(!heading || !name || (street!==name && !street.startsWith(name+' - '))) throw new Error('Street mismatch');
  const first=months.indexOf(heading[1]);
  const pink=$('.pink-key').text();
  const normal=$('.normal-key').text();
  if(first<0 || !/blue sacks/i.test(pink) || !/pink sacks/i.test(pink) || !/black sacks/i.test(normal))
    throw new Error('Calendar key changed');
  const today=londonDateKey(now);
  const rows:BinCollection[]=[];
  $('table.calendar').each((offset,table)=>{
    const month=new Date(Date.UTC(Number(heading[2]),first+offset,1));
    if($(table).find('th').first().text().trim()!==months[month.getUTCMonth()]) throw new Error('Unexpected month');
    $(table).find('td.normal,td.pink').not('.holiday').each((_,cell)=>{
      const day=$(cell).text().trim();
      if(!/^\d{1,2}$/.test(day)) throw new Error('Invalid day');
      const dt=new Date(month);
      dt.setUTCDate(Number(day));
      const doy=(dt.getTime()-Date.UTC(month.getUTCFullYear(),0,0))/86400000;
      if(dt.getUTCMonth()!==month.getUTCMonth() || !$(cell).hasClass('DOY_'+doy)) throw new Error('Invalid calendar cell');
      const date=dt.toISOString().slice(0,10);
      if(date<today) return;
      const recycling=$(cell).hasClass('pink');
      const key=recycling?pink:normal;
      function add(bin_type:BinCollection['bin_type'],colour:string){
        rows.push({bin_type,colour,date,frequency:'unknown',dateSource:'calendar'});
      }
      if(recycling) add('recycling','pink');
      else add('general','black');
      if(/glass/i.test(key)) add('glass','green');
      if(/food waste/i.test(key)) add('food','green');
      // The explicit Christmas closure overrides the generic service list.
      if(/garden waste/i.test(key) && castleGardenOpen(date)) add('garden','brown');
    });
  });
  return rows;
}
async function lookupAddresses(postcode:string,detail?:string){
  if(!detail) return [{postcode,uprn:'',display:'Street name'}];
  const initial=clean(detail)[0];
  if(!/^[A-Z]$/.test(initial)) return [];
  return streets(await page('mystreet.search&l='+initial),postcode,detail);
}
async function lookupSelection(postcode:string,uprn:string){
  const match=uprn.match(/^cp-([A-Z])-(\d+)$/);
  if(!match) return null;
  const offer=(await lookupAddresses(postcode,match[1])).find(a=>a.uprn===uprn);
  if(!offer) return null;
  const html=await page('myStreet.displayDetails&roadID='+match[2]);
  return {address:offer.display,collections:streetCalendar(html,offer.display)};
}
export const castlePointAdapter:BinAdapter={
  lookupAddresses,lookupSelection,
  async getCollections(a){return (await lookupSelection(a.postcode,a.uprn))?.collections??[];},
};
