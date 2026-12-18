import type { BinCollection } from '../types';
import { calendarPicker } from './_calendar-picker';
import { londonDateKey } from '../collection-time';

export const DUNDEE_GSS_CODE = 'S12000042';
const streams = new Map<string,[BinCollection['bin_type'],string,string]>([
  ['R',['general','grey','Grey bin (general waste)']],
  ['M',['recycling','burgundy','Burgundy bin (metals, plastics and cartons)']],
  ['P',['recycling','blue','Blue bin (paper and card)']],
  ['F',['food','unknown','Food caddy']],
  ['C',['garden','brown','Brown bin (garden waste)']],
]);

// https://www.dundeecity.gov.uk/service-area/neighbourhood-services/environment/festive-bin-collections-2026-27
export function dundeeVisits(printed:string,symbols:string) {
  const visits:BinCollection[]=[];
  for(const code of symbols) {
    const stream=streams.get(code);
    if(!stream) throw new Error('Unknown calendar symbol');
    const [bin_type,colour,notes]=stream;
    let date=printed;
    if(printed==='2026-12-25'||printed==='2027-01-01'){
      const delay:Record<string,number>={R:4,P:5,M:6};
      if(!delay[code]) continue;
      date=new Date(Date.parse(printed)+delay[code]*86400000).toISOString().slice(0,10);
    }
    visits.push({date,bin_type,colour,notes,frequency:'unknown',dateSource:date===printed?'calendar':'holiday'});
  }
  return visits;
}

type Item={s:string,x:number,y:number};
export function dundeeGrid(items:Item[],year:number,number:string) {
  if (!items.some(i=>i.s==='Ref: '+year+' - Number '+number)) throw new Error('Calendar mismatch');
  const order=(a:Item,b:Item)=>Math.abs(b.y-a.y)>3?b.y-a.y:a.x-b.x;
  const months=items.filter(i=>i.s.endsWith(' '+year)).sort(order);
  const anchors=items.filter(i=>i.s==='M').sort(order);
  if(anchors.length!==12 || months.length!==12) throw new Error('Missing calendar headers');
  months.forEach((item,index)=>{
    const name=new Date(Date.UTC(year,index,1)).toLocaleString('en-GB',{month:'long',timeZone:'UTC'});
    if(item.s!==name+' '+year) throw new Error('Unexpected month order');
  });
  const dates=new Set<string>();
  const events:BinCollection[]=[];
  for(const {s,x,y} of items) {
    const match=/^([A-Z]+)-(\d{1,2})$/.exec(s);
    if(!match) continue;
    // The PDF's text layer identifies the symbols in each printed cell.
    // Locate the month from its Monday heading and verify the weekday column.
    const month=anchors.findIndex(a=>x-a.x>=-4&&x-a.x<110&&a.y-y>0&&a.y-y<84);
    const d=new Date(Date.UTC(year,month,Number(match[2])));
    const weekday=(d.getUTCDay()+6)%7;
    if(month<0 || d.getUTCMonth()!==month || Math.abs(x-anchors[month].x-16*weekday)>5)
      throw new Error('Inconsistent calendar position');
    const date=d.toISOString().slice(0,10);
    if(dates.has(date)) throw new Error('Repeated date');
    dates.add(date);
    events.push(...dundeeVisits(date,match[1]));
  }
  if(dates.size<45) throw new Error('Incomplete calendar');
  return events;
}

async function download(url:string, year:number, number:string) {
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(12500)});
  if(!response.ok) throw new Error('Calendar unavailable');
  const data=new Uint8Array(await response.arrayBuffer());
  if(data.length>3000000) throw new Error('Unexpected calendar size');
  const pdf=await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc=await pdf.getDocument({data,isEvalSupported:false}).promise;
  try {
    if(doc.numPages!==1) throw new Error('Unknown calendar format');
    const page=await doc.getPage(1);
    const items=(await page.getTextContent()).items.flatMap(t=>'str' in t ?
      [{s:t.str.trim(),x:t.transform[4],y:t.transform[5]}]:[]);
    return dundeeGrid(items,year,number);
  } finally {await doc.destroy();}
}

const cache=new Map<string,{until:number,events:Promise<BinCollection[]>}>();
export async function dundeeCalendars(links:string[]) {
  const today=londonDateKey(new Date());
  const output=new Map<string,BinCollection>();
  for (const href of new Set(links)) {
    const m=/^https:\/\/www\.dundeecity\.gov\.uk\/forms\/AdobeDocs\/(202[67])%20-%20Number%20(\d{1,4})\.PDF$/i.exec(href);
    if(!m || m[1]<today.slice(0,4)) continue;
    let hit=cache.get(href);
    if(!hit || hit.until<Date.now()) {
      if(cache.size>=128) cache.delete(cache.keys().next().value!);
      hit={until:Date.now()+3600000,events:download(href,Number(m[1]),m[2])};
      cache.set(href,hit);
    }
    try {
      for(const event of await hit.events) if(event.date>=today) output.set(event.date+event.notes,event);
    } catch(error) {
      if(cache.get(href)===hit) cache.delete(href);
      throw error;
    }
  }
  return [...output.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

export const dundeeAdapter=calendarPicker(
  'https://my.dundeecity.gov.uk/en/service/Bin_Collection_Calendar','#postcode_search','select#uprn',
  async frame=>{
    await frame.waitForFunction(()=>Array.from(document.links).some(a=>a.getClientRects().length &&
      /calendar/i.test(a.textContent??'') && /\.pdf$/i.test(a.pathname)),{timeout:18000});
    await frame.page().waitForNetworkIdle({idleTime:650,timeout:3500}).catch(()=>{});
    return frame.$$eval('a[href]',links=>links.filter(a=>a.getClientRects().length && /calendar/i.test(a.innerText))
      .map(a=>(a as HTMLAnchorElement).href));
  },dundeeCalendars);
