import {load} from 'cheerio';
import {labelChoices} from './_label-choices';
import {londonDateKey} from '../collection-time';
import type {BinAdapter} from './base';
import type {BinCollection} from '../types';

const origin = 'https://www.ribblevalley.gov.uk';
const months = 'JANUARY FEBRUARY MARCH APRIL MAY JUNE JULY AUGUST SEPTEMBER OCTOBER NOVEMBER DECEMBER'.split(' ');

// The later notice at /Christmas supersedes the provisional printed grid.
const moved:Record<string,string> = {
  '2026-12-21':'2026-12-19','2026-12-22':'2026-12-21','2026-12-23':'2026-12-22',
  '2026-12-24':'2026-12-23','2026-12-25':'2026-12-24','2027-01-01':'2027-01-02',
};

export function ribbleDay(printed:string,blue:boolean,paper:boolean):BinCollection[]{
  const date = moved[printed] ?? printed;
  const festive = printed>='2026-12-21' && printed<='2027-01-01';
  const events:BinCollection[] = [{date,bin_type:'general',colour:'burgundy',frequency:'unknown'}];
  if(blue || festive) events.push({date,bin_type:'recycling',colour:'blue',notes:'Blue bin recycling',frequency:'unknown'});
  else events.push({date,bin_type:'garden',colour:'green',frequency:'unknown'});
  // The notice gives only a week for displaced paper. Never assign an
  // exact day to those sacks. Keep the grid's explicit second-week marks.
  if(paper && (!festive || printed>='2026-12-28')) events.push({
    date,bin_type:'recycling',colour:'white',frequency:'unknown',notes:'Paper and card (white sack)',
  });
  return events;
}

// The colour of the rectangle below the printed day determines the service.
// P is a separate printed paper marker. Do not extrapolate alternating weeks.
export async function ribbleGrid(data:ArrayBuffer){
  const pdf = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdf.getDocument({data:new Uint8Array(data),isEvalSupported:false}).promise;
  try {
    if(doc.numPages!==1) throw new Error('Unexpected calendar length');
    const page = await doc.getPage(1);
    const viewport = page.getViewport({scale:2});
    if(viewport.width>1200 || viewport.height>1000) throw new Error('Unknown grid size');
    const items = (await page.getTextContent()).items.flatMap(t=>'str' in t ?
      [{text:t.str.trim(),x:t.transform[4]+t.width/2,y:t.transform[5]}] : []);
    const header = items.find(i=>/^(MON|TUES|WEDNES|THURS|FRI)DAY COLLECTION$/.test(i.text));
    const title = items.map(i=>i.text).join(' ').replace(/\s+/g,' ');
    if(!header || !title.includes('April 2026 - March 2027') || !title.includes('Burgundy Bin - weekly collection'))
      throw new Error('Unknown calendar edition');
    const factory = doc.canvasFactory as {create:(w:number,h:number)=>{canvas:HTMLCanvasElement}};
    const {canvas} = factory.create(Math.ceil(viewport.width),Math.ceil(viewport.height));
    await page.render({canvas,viewport}).promise;
    const context = canvas.getContext('2d');
    if(!context) throw new Error('No calendar canvas');
    const events:BinCollection[] = [];
    const seen = new Set<string>();
    let month = 0;
    for(const item of items){
      const label = months.indexOf(item.text.replace(/ 202[67]$/,''))+1;
      if(label) month=label;
      if(!month || !/^\d{1,2}$/.test(item.text)) continue;
      const dt = new Date(Date.UTC(month<4 ? 2027 : 2026,month-1,Number(item.text)));
      const day = dt.toLocaleDateString('en-GB',{weekday:'long',timeZone:'UTC'}).toUpperCase();
      const date = dt.toISOString().slice(0,10);
      if(!header.text.startsWith(day) || dt.getUTCMonth()!==month-1 || seen.has(date))
        throw new Error('Inconsistent calendar date');
      seen.add(date);
      const [x,y] = viewport.convertToViewportPoint(item.x-6,item.y-8);
      const [r,g,b] = context.getImageData(Math.round(x),Math.round(y),1,1).data;
      const blue = b>g+45 && b>r+55;
      if(!blue && !(g>r+40 && g>b+40)) throw new Error('Unknown collection colour');
      const paper = items.some(i=>i.text==='P' && Math.abs(i.x-item.x)<5 && Math.abs(item.y-i.y-19)<5);
      events.push(...ribbleDay(date,blue,paper));
    }
    if(seen.size<51 || seen.size>53 || !events.some(e=>e.colour==='white')) throw new Error('Incomplete calendar');
    return events.sort((a,b)=>a.date.localeCompare(b.date));
  } finally {await doc.destroy();}
}

async function get(path:string){
  const url = new URL(path,origin);
  if(url.origin!==origin) throw new Error('Unexpected directory link');
  const response = await fetch(url,{redirect:'error',signal:AbortSignal.timeout(12000)});
  if(!response.ok) throw new Error('Directory unavailable');
  return response;
}

const cache = new Map<string,{until:number,events:Promise<BinCollection[]>}>();
async function calendar(path:string){
  const hit = cache.get(path);
  if(hit && hit.until>Date.now()) return hit.events;
  if(cache.size>=16) cache.clear();
  const events = get(path).then(async res=>{
    if(!res.headers.get('content-type')?.includes('application/pdf') || Number(res.headers.get('content-length'))>3000000)
      throw new Error('Unexpected calendar response');
    const data = await res.arrayBuffer();
    if(data.byteLength>3000000) throw new Error('Calendar too large');
    return ribbleGrid(data);
  });
  cache.set(path,{until:Date.now()+3600000,events});
  try {return await events;} catch(error){cache.delete(path);throw error;}
}

async function read(postcode:string,uprn?:string){
  const query = new URLSearchParams({directoryID:'1',showInMap:'',keywords:postcode,search:'Search directory'});
  const $ = load(await (await get('/directory/search?'+query)).text());
  const links = $('a[href^="/directory-record/"]').toArray();
  const {offers,match} = labelChoices('rv',postcode,links.map(a=>$(a).text()));
  const selected = match(uprn);
  if(!selected) return {offers,selection:null};
  const record = load(await (await get(links[selected.index].attribs.href)).text());
  const paths = record('a[href]').toArray().map(a=>a.attribs.href.replace(origin,''))
    .filter(path=>/^\/downloads\/file\/\d+\/\w+day-collection-(blue|green)$/.test(path));
  if(new Set(paths).size!==1) return {offers,selection:null};
  const today = londonDateKey(new Date());
  const collections = (await calendar(paths[0])).filter(e=>e.date>=today);
  return {offers,selection:{address:selected.display,collections}};
}

export const ribbleValleyAdapter:BinAdapter = {
  async lookupAddresses(pc){return (await read(pc)).offers;},
  async lookupSelection(pc,id){return (await read(pc,id)).selection;},
  async getCollections({postcode,uprn}){return (await read(postcode,uprn)).selection?.collections ?? [];},
};
