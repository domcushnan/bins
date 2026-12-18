// Shetland's directory identifies roads, not properties. Use the exact
// record's linked colour calendar and separate rubbish/recycling weekdays.
import {londonDateKey} from '../collection-time';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';

const BASE = 'https://www.shetland.gov.uk';
const DIR_ID = '12';


const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; BinBot/1.0)',
  'Accept': 'text/html,application/xhtml+xml',
  'Accept-Language': 'en-GB,en;q=0.9',
};

export const GSS_CODE = 'S12000027';

const WEEKDAYS: Record<string, number> = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3,
  thursday: 4, friday: 5, saturday: 6,
};

function decode(s: string): string {
  return s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatPostcode(raw: string): string {
  const c = raw.replace(/\s+/g, '').toUpperCase();
  return c.length > 3 ? `${c.slice(0, -3)} ${c.slice(-3)}` : c;
}

/** Parse the directory search results list. Exported for tests. */
export function parseShetlandSearch(html: string, postcode: string): BinAddress[] {
  const list = html.match(/<ul[^>]*class="[^"]*list--record[^"]*"[^>]*>([\s\S]*?)<\/ul>/i);
  if (!list) return [];
  const out: BinAddress[] = [];
  const seen = new Set<string>();
  const re = /<a[^>]+href="(?:https?:\/\/[^"/]+)?\/directory-record\/(\d+)\/([a-z0-9-]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(list[1])) !== null) {
    const [, id, slug, text] = m;
    if (seen.has(id)) continue;
    seen.add(id);
    // The record URL 404s without its slug, so keep both: "{id}/{slug}".
    out.push({ uprn: `${id}/${slug}`, display: decode(text) || `Record ${id}`, postcode });
  }
  return out;
}


// One letter per published Mon-Fri row, starting 14 Dec 2026. R = rubbish,
// G = grey lid, B = blue lid. Stop before next Christmas's unconfirmed shifts.
// https://www.shetland.gov.uk/downloads/download/265/recycling-and-rubbish-collection-calendars
const grids = [
  {files:[13129,14004], weeks:'RGRBRGRBRGRBRGRBRGRBRGRBRGRBRGRBRGRBRGRBRGRBRGRBRGRBR'},
  {files:[13130,14005], weeks:'BRGRBRGRBRGRBRGRBRGRBRGRBRGRBRGRBRGRBRGRBRGRBRGRBRGRB'},
  {files:[13679,14006], weeks:'GRBRGRBRGRBRGRBRGRBRGRBRGRBRGRBRGRBRGRBRGRBRGRBRGRBRG'},
];

// https://www.shetland.gov.uk/recycling-rubbish/christmas-schedule
function festiveDate(date:string, area:number, vehicle:string){
  if(date<'2026-12-21'||date>'2027-01-01') return date;
  if(area===2) return date<'2026-12-28'?'2026-12-23':'2026-12-30';
  if(date<='2026-12-25') return '2026-12-'+(Number(date.slice(-2))-1);
  if(date==='2027-01-01') return '2027-01-03';
  if(date!=='2026-12-28') return date;
  if(area===1 || /lerwick|scalloway|east mainland|bressay/i.test(vehicle)) return '2026-12-29';
  return null; // Do not guess which Monday exception applies.
}

export function parseShetlandRecord(html:string,postcode:string,now=new Date()):BinCollection[]{
  const fields=new Map<string,string>();
  for(const [,label,content] of html.matchAll(/<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gi)){
    fields.set(decode(label).toLowerCase(),decode(content));
  }
  const codes=fields.get('post codes')?.toUpperCase().match(/ZE\d\s*\d[A-Z]{2}/g);
  if(!codes?.some(p=>formatPostcode(p)===formatPostcode(postcode))) return [];
  const files=new Set([...html.matchAll(/\/downloads\/file\/(\d+)\//g)].map(m=>Number(m[1])));
  const matches=grids.filter(g=>g.files.some(id=>files.has(id)));
  if(matches.length!==1) return [];
  const grid=matches[0];
  const today=londonDateKey(now);
  const out=new Map<string,BinCollection>();
  for(const [week,stream] of [...grid.weeks].entries()){
    const general=stream==='R';
    const text=fields.get(general?'rubbish collection day':'recycling collection day')??'';
    if(!/^(monday|tuesday|wednesday|thursday|friday)$/i.test(text)) continue;
    const day=WEEKDAYS[text.toLowerCase()];
    const normal=new Date(Date.UTC(2026,11,14+week*7+day-1)).toISOString().slice(0,10);
    if(!files.has(grid.files[normal.startsWith('2026')?0:1])) continue;
    const date=festiveDate(normal,grids.indexOf(grid),fields.get('vehicle')??'');
    if(!date||date<today) continue;
    out.set(date+stream,{
      date,bin_type:general?'general':'recycling',frequency:'unknown',
      colour:general?'unknown':stream==='G'?'grey':'blue',
      notes:general?'General waste':stream==='G'?'Plastic bottles, cans, tins and cartons':'Paper, card and cardboard',
      dateSource:date===normal?'calendar':'holiday',
    });
  }
  return [...out.values()].sort((a,b)=>a.date.localeCompare(b.date)).slice(0,12);
}

async function fetchText(url: string, accept = HEADERS.Accept): Promise<string | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20_000);
  try {
    const res = await fetch(url, { headers: { ...HEADERS, Accept: accept }, signal: ctrl.signal });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Record URL from the stored "{id}/{slug}" uprn. Bare numeric ids (saved by
 * the previous adapter, whose display was the de-slugged title) rebuild the
 * slug from the display text.
 */
export function recordUrl(address: BinAddress): string | null {
  const full = address.uprn.match(/^(\d+)\/([a-z0-9-]+)$/);
  if (full) return `${BASE}/directory-record/${full[1]}/${full[2]}`;
  if (/^\d+$/.test(address.uprn)) {
    const slug = address.display.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    if (slug) return `${BASE}/directory-record/${address.uprn}/${slug}`;
  }
  return null;
}

async function searchDirectory(keywords: string, postcode: string): Promise<BinAddress[]> {
  const qs = new URLSearchParams({ directoryID: DIR_ID, keywords });
  const html = await fetchText(`${BASE}/directory/search?${qs.toString()}`);
  return html ? parseShetlandSearch(html, postcode) : [];
}

export const shetlandAdapter: BinAdapter = {
  async lookupAddresses(postcode: string): Promise<BinAddress[]> {
    const pc = formatPostcode(postcode);
    if (!/^ZE\d/.test(pc)) return [];

    const choices=await searchDirectory(pc,pc);
    return choices.map(a=>({...a,uprn:'sic-'+a.uprn}));
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const choices=await searchDirectory(formatPostcode(address.postcode),address.postcode);
    const offered=choices.find(a=>'sic-'+a.uprn===address.uprn);
    const url=offered && recordUrl(offered);
    if(!url) return [];
    const html=await fetchText(url);
    return html ? parseShetlandRecord(html,address.postcode) : [];
  },
};
