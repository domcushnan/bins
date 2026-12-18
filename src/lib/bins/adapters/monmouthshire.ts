/** Astun iShare My House. The older LocalInfo JSON feed returns no dates. */
import { load } from 'cheerio';
import { normalisePostcode, parseUkDate, dedupeCollections } from '../parsing';
import { londonToday } from './_devon-address-finder';
import type { BinAddress, BinCollection } from '../types';
import type { BinAdapter } from './base';

export const MONMOUTHSHIRE_GSS_CODE = 'W06000021';
const origin = 'https://maps.monmouthshire.gov.uk';

export function myHouseAddresses(text: string, postcode: string) {
  const data = JSON.parse(text.replace(/^\s*__cb\(/,'').replace(/\)\s*;?\s*$/,'')) as {
    columns: string[], data: string[][]
  };
  const uid = data.columns.indexOf('UniqueId');
  const label = data.columns.indexOf('DisplayName');
  const rows = new Map<string,BinAddress>();
  for (const row of data.data) {
    const uprn = String(row[uid] ?? '');
    const display = load(row[label] ?? '').text().trim().replace(/\s+/g,' ');
    if (!/^\d{4,12}$/.test(uprn) || !display.toUpperCase().replace(/\s/g,'').endsWith(postcode.replace(/\s/g,''))) continue;
    rows.set(uprn,{postcode,uprn,display});
  }
  return [...rows.values()];
}

export function myHouseDates(html:string, now = new Date()) {
  const $ = load(html);
  const rows:BinCollection[] = [];
  const today = londonToday(now);
  const weekday = new Intl.DateTimeFormat('en-GB',{weekday:'long',timeZone:'UTC'});
  $('.atPanelData.waste').each((_,el)=>{
    const label = $(el).find('h4').text().replace(/\s+/g,' ').trim();
    // Optional hygiene and pay-to-use garden rounds are shown to everyone.
    const bin_type = /rubbish|refuse/i.test(label) ? 'general' : /recycling/i.test(label) ? 'recycling'
      : /food/i.test(label) ? 'food' : /glass/i.test(label) ? 'glass' : null;
    const raw = $(el).find('p').filter((_,p)=>/next\s+collection\s+date/i.test($(p).text()))
      .find('strong').first().text().trim().replace(/\s+/g,' ');
    const date = parseUkDate(raw,now);
    if (!bin_type || !date || date < today || !raw.startsWith(weekday.format(new Date(date)))) return;
    const rule = $(el).find('p.usual').text();
    const frequency = /fortnight/i.test(rule) ? 'fortnightly' : /weekly/i.test(rule) ? 'weekly' : 'unknown';
    const colour = /^(blue|green|red|black)\b/i.exec(label)?.[1].toLowerCase() ?? 'unknown';
    rows.push({date,bin_type,frequency,colour,notes:label});
  });
  return dedupeCollections(rows).sort((a,b)=>a.date.localeCompare(b.date));
}

async function search(raw:string) {
  const postcode = normalisePostcode(raw);
  const signal = AbortSignal.timeout(42000);
  const jar = new Map<string,string>();
  async function visit(path:string) {
    const cookie = Array.from(jar,([k,v])=>k+'='+v).join('; ');
    const res = await fetch(origin+path,{redirect:'manual',headers:cookie?{cookie}:{},cache:'no-store',signal});
    for(const c of res.headers.getSetCookie()){
      const [k,...v]=c.split(';')[0].split('=');
      jar.set(k,v.join('='));
    }
    if (!res.ok && res.status!==302) throw new Error('My House unavailable');
    return res;
  }
  await (await visit('/')).text();
  const query = new URLSearchParams({RequestType:'LocationSearch',type:'jsonp',service:'LocationSearch',
    location:postcode,pagesize:'100',startnum:'1',gettotals:'false',mapsource:'Monmouthshire/MyHouse',callback:'__cb'});
  const rows = myHouseAddresses(await (await visit('/getdata.aspx?'+query)).text(), postcode);
  return { rows, async select(uprn:string) {
    if (!rows.some(r=>r.uprn===uprn)) throw new Error('Address not offered');
    const response = await visit('/?action=SetAddress&UniqueId='+uprn);
    if (response.status!==302 || new URL(response.headers.get('location')||'/',origin).href!==origin+'/localinfo.aspx')
      throw new Error('Unexpected property selection');
    await response.body?.cancel();
    return myHouseDates(await (await visit('/localinfo.aspx')).text());
  }};
}

export const monmouthshireAdapter:BinAdapter = {
  async lookupAddresses(pc) { return (await search(pc)).rows; },
  async getCollections(a) { return (await search(a.postcode)).select(a.uprn); },
};
