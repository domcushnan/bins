// Public My Norwich: Bin Collections (Calendar), Experience Builder item
// 24bfbfe255e740c79e2cb3431afe3d2a. Only request address and waste fields.
import {createHash} from 'node:crypto';
import {load} from 'cheerio';
import {z} from 'zod';
import type {BinAdapter} from './base';
import type {BinCollection} from '../types';
import {collectionDateKey,londonDateKey} from '../collection-time';
import {normalisePostcode} from '../parsing';

const endPoint='https://geo.norwich.gov.uk/server/rest/services/MyNorwich_Property_Details/MapServer/2/query';
const excluded=['street record','garage','communal areas at','electricity sub station','quay wall','open space rear of','advertising right'];
const filter=excluded.map(prefix=>"LOWER(LlpgAddress) NOT LIKE '"+prefix+"%'").join(' AND ');
const reply=z.object({
  exceededTransferLimit:z.literal(false).optional(),
  features:z.array(z.object({attributes:z.object({
    LlpgAddress:z.string().min(1).max(250),
    WasteCollectionHtml:z.string().nullish(),
    WasteCalendar:z.string().nullish(),
  })})).max(1000),
});
let resume=0;
async function request(url:string){
  if(Date.now()<resume)throw new Error('Calendar service cooling down');
  const r=await fetch(url,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!r.ok){
    const hint=r.headers.get('Retry-After');
    if(hint||[401,403,429,503].includes(r.status)){
      const until=hint&&/^\d+$/.test(hint)?Date.now()+1000*Number(hint):Date.parse(hint||'');
      resume=Math.max(resume,Date.now()+60000,until||0);
    }
    throw new Error('Norwich calendar unavailable');
  }
  return r;
}
async function query(clause:string,details=false){
  const params=new URLSearchParams({f:'json',where:filter+' AND LOWER(LlpgAddress) '+clause,
    returnGeometry:'false',outFields:details?'LlpgAddress,WasteCollectionHtml,WasteCalendar':'LlpgAddress'});
  if(!details)params.set('returnDistinctValues','true');
  const r=await request(endPoint+'?'+params);
  const parsed=reply.safeParse(await r.json());
  if(!parsed.success)throw new Error('Incomplete council data');
  return parsed.data.features.map(f=>f.attributes);
}
function id(label:string){return 'nor-'+createHash('sha256').update(label).digest('hex').slice(0,24);}
const days=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const months='JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');
type Cell={text:string;x:number;y:number};

export function norwichGrid(cells:Cell[],day:string,week:string):BinCollection[]{
  const labels=cells.map(c=>c.text.toLowerCase());
  if(!['2026-27','general waste','and food waste','recycling and food waste','week '+(week==='1'?'one':'two')].every(t=>labels.includes(t))||
      !labels.some(t=>t.startsWith(day.toLowerCase())&&t.endsWith('day')))return [];
  const monthsOnPage=cells.flatMap(c=>{
    const m=/^([A-Z]{3})[’'](26|27)$/.exec(c.text);
    if(!m||!months.includes(m[1]))return [];
    return [{...c,month:months.indexOf(m[1])+1,year:'20'+m[2]}];
  });
  const recycling=cells.find(c=>c.text.toLowerCase()==='recycling and food waste')!;
  const rows:BinCollection[]=[];
  const seen=new Set<string>();
  // Text order is unrelated to cell order. Each month title is centred
  // over three date slots spaced about 20 PDF points apart.
  for(const cell of cells){
    if(!/^\d{2}$/.test(cell.text))continue;
    const headers=monthsOnPage.filter(h=>Math.abs(h.y-cell.y-18)<3 && cell.x-h.x>=-13 && cell.x-h.x<=40);
    if(headers.length!==1)return [];
    const h=headers[0];
    const date=h.year+'-'+String(h.month).padStart(2,'0')+'-'+cell.text;
    if(collectionDateKey(date)!==date||seen.has(date))return [];
    seen.add(date);
    const common={date,dateSource:'calendar' as const};
    const general=h.y>recycling.y;
    rows.push({...common,bin_type:general?'general':'recycling',colour:general?'black':'blue',frequency:'fortnightly'},
      {...common,bin_type:'food',colour:'unknown',frequency:'weekly'});
  }
  const visits=rows.filter(c=>c.bin_type!=='food').sort((a,b)=>a.date.localeCompare(b.date));
  if(visits.length<51||visits.length>54||!visits[0].date.startsWith('2026-10')||
    visits.at(-1)!.date<'2027-09-20'||visits.filter(v=>days[new Date(v.date).getUTCDay()]===day).length<38)return [];
  if(visits.some((v,i)=>i>0 && (visits[i-1].bin_type===v.bin_type||Date.parse(v.date)-Date.parse(visits[i-1].date)>12*86400000)))return [];
  return rows.sort((a,b)=>a.date.localeCompare(b.date));
}

const cache=new Map<string,{until:number;task:Promise<BinCollection[]>}>();
async function download(url:string,day:string,week:string){
  const r=await request(url);
  const bytes=new Uint8Array(await r.arrayBuffer());
  if(bytes.length>3000000)throw new Error('Calendar too large');
  const pdf=await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc=await pdf.getDocument({data:bytes,isEvalSupported:false}).promise;
  try{
    if(doc.numPages!==1)throw new Error('Calendar format changed');
    const page=await doc.getPage(1);
    const cells=(await page.getTextContent()).items.flatMap(c=>'str' in c?
      [{text:c.str.trim(),x:c.transform[4],y:c.transform[5]}]:[]);
    const events=norwichGrid(cells,day,week);
    if(!events.length)throw new Error('Unrecognised collection calendar');
    return events;
  }finally{await doc.destroy();}
}

export function householdCalendar(html:string,url:string){
  const $=load(html);
  $('br').replaceWith(' ');
  const text=$.text().replace(/\s+/g,' ');
  const match=/^https:\/\/www\.norwich\.gov\.uk\/sites\/default\/files\/2026-09\/W([12])_(Mon|Tue|Wed|Thu|Fri)\.pdf$/.exec(url);
  if(!match||/communal/i.test(text)||!text.includes('alternate weeks')||!text.includes('food waste is collected every week'))return null;
  const day=/normal collection day:\s*([a-z]+day)\b/i.exec(text)?.[1];
  if(day?.slice(0,3)!==match[2])return null;
  return {day:match[2],week:match[1]};
}

export const norwichMapAdapter:BinAdapter={
  async lookupAddresses(raw){
    const postcode=normalisePostcode(raw).replace(/^(NR\d{1,2})(\d[A-Z]{2})$/,'$1 $2');
    if(!/^NR\d{1,2} \d[A-Z]{2}$/.test(postcode))return [];
    const rows=await query("LIKE '%"+postcode.toLowerCase()+"%'");
    return [...new Set(rows.map(r=>r.LlpgAddress))].filter(a=>a.toUpperCase().endsWith(', '+postcode))
      .map(display=>({display,postcode,uprn:id(display)}))
      .sort((a,b)=>a.display.localeCompare(b.display,'en',{numeric:true}));
  },
  async getCollections({display,postcode,uprn}){
    if(id(display)!==uprn||!display.toUpperCase().endsWith(', '+postcode))return [];
    const rows=await query("= '"+display.toLowerCase().replaceAll("'","''")+"'",true);
    if(rows.length!==1||rows[0].LlpgAddress!==display)return [];
    const url=rows[0].WasteCalendar||'';
    const match=householdCalendar(rows[0].WasteCollectionHtml||'',url);
    if(!match)return [];
    let entry=cache.get(url);
    if(!entry||entry.until<Date.now()){
      entry={until:Date.now()+3600000,task:download(url,match.day,match.week)};
      cache.set(url,entry);
      entry.task.catch(()=>{if(cache.get(url)===entry)cache.delete(url);});
    }
    const today=londonDateKey(new Date());
    return (await entry.task).filter(e=>e.date>=today);
  },
};
