// Colchester's calendar API supplies cycle anchors, not the dated visits.
// Read the public address options and open only an offered property using
// the same calendar link as Continue. Dates come from the displayed rows.
import {publicForm} from './_public-form';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { londonDateKey } from '../collection-time';
import { dedupeCollections, parseUkDate, normalisePostcode, redactUrl, safeFetch } from '../parsing';

const GSS_CODE = 'E07000071';
const ADDRESS_URL = 'https://www.colchester.gov.uk/_api/new_llpgs';
const CALENDAR_URL = 'https://www.colchester.gov.uk/your-recycling-calendar/?start=true';
const TAG = 'colchester';

const POSTCODE_RE = /^[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}$/;
const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ColchesterLlpg {
  new_llpgid?: string;
  new_name?: string | null;
  new_saon?: string | null;
  new_paon?: string | null;
  new_street?: string | null;
  new_postcoide?: string | null;
}

/** `logUrl` is what errors name: the endpoint without the address id. */
async function getJson<T>(url: string, logUrl: string): Promise<T> {
  const res = await safeFetch(url, { headers: { Accept: 'application/json' }, tag: TAG });
  const where = redactUrl(logUrl);
  if (!res) throw new Error(`Colchester service unreachable (${where})`);
  if (!res.ok) throw new Error(`Colchester service HTTP ${res.status} (${where})`);
  try {
    return (await res.json()) as T;
  } catch {
    throw new Error(`Colchester service returned non-JSON (${where})`);
  }
}

export function llpgsToAddresses(rows: ColchesterLlpg[], postcode: string): BinAddress[] {
  const numberOf = (r: ColchesterLlpg) => parseInt(String(r.new_paon ?? '').replace(/\D+/g, ''), 10) || 0;
  return rows
    .filter(r => typeof r.new_llpgid === 'string' && GUID_RE.test(r.new_llpgid))
    .slice()
    .sort((a, b) => numberOf(a) - numberOf(b))
    .map(r => {
      const name = (r.new_name || [r.new_paon, r.new_street].filter(Boolean).join(' ')).trim();
      const saon = (r.new_saon ?? '').trim();
      const display = saon && !name.toUpperCase().includes(saon.toUpperCase()) ? `${saon}, ${name}` : name;
      return {
        uprn: r.new_llpgid!.toLowerCase(),
        display: display.replace(/\s+/g, ' '),
        postcode: (r.new_postcoide ?? '').trim().toUpperCase() || postcode,
      };
    })
    .filter(a => a.display && a.postcode.replace(/\s/g,'')===postcode.replace(/\s/g,''));
}

const labels: [RegExp,BinCollection['bin_type']][] = [
  [/^non[ -]?recyclable rubbish\b/i,'general'],
  [/^mixed recycling\b/i,'recycling'],
  [/^glass\b/i,'glass'],
  [/^food waste\b/i,'food'],
  [/^garden waste\b/i,'garden'],
];

export function colchesterCards(cards:string[],now=new Date()):BinCollection[]{
  const today=londonDateKey(now);
  const dates:BinCollection[]=[];
  for(const card of cards){
    const [printed,weekday,...services]=card.split(/\n/).map(v=>v.trim()).filter(Boolean);
    if(!/^\d{1,2} [a-z]+ \d{4}$/i.test(printed)) continue;
    const date=parseUkDate(printed);
    if(!date || date<today || new Date(date).toLocaleDateString('en-GB',{weekday:'long',timeZone:'UTC'})!==weekday) continue;
    for(const service of services){
      const bin_type=labels.find(([match])=>match.test(service))?.[1];
      if(!bin_type) continue;
      dates.push({date,bin_type,frequency:'unknown',colour:'unknown',dateSource:'calendar'});
    }
  }
  return dedupeCollections(dates).sort((a,b)=>a.date.localeCompare(b.date)||a.bin_type.localeCompare(b.bin_type));
}

async function readCards(pc:string,id:string){
  return publicForm(CALENDAR_URL,async (page,step)=>{
    step('postcode');
    await page.waitForSelector('#ccc-notify-reject',{visible:true,timeout:2200}).catch(()=>{});
    const reject=await page.$('#ccc-notify-reject');
    if(reject && await reject.isVisible()) await page.locator('#ccc-notify-reject').click();
    const field='input[autocomplete=postal-code]';
    await page.waitForSelector(field,{visible:true});
    await page.type(field,pc);
    step('search');
    const [result]=await Promise.all([
      page.waitForResponse(r=>r.url().startsWith(ADDRESS_URL+'?')),
      page.locator('::-p-text(Find address)').click(),
    ]);
    if(!result.ok()) throw new Error('Addresses unavailable');
    const rows:ColchesterLlpg[]=(await result.json()).value;
    const chosen=llpgsToAddresses(rows,pc).find(a=>a.uprn===id);
    if(!chosen) return [];
    step('addresses');
    await page.waitForSelector('select option:nth-child(2)');
    const options=await page.$$eval('select option',els=>els.map(o=>({label:o.text.trim(),value:o.value})));
    const key=(title:string)=>title.toUpperCase().replace(/[^A-Z0-9]/g,'');
    const matches=options.filter(o=>o.value && key(o.label)===key(chosen.display));
    if(matches.length!==1){
      console.warn('Colchester option mismatch',matches.length,options.length);
      return [];
    }
    const selected=await page.select('select',matches[0].value);
    if(selected.length!==1 || selected[0]!==matches[0].value) return [];
    step('calendar');
    const [calendar]=await Promise.all([
      page.waitForResponse(r=>r.url().startsWith('https://new-llpg-app.azurewebsites.net/api/calendar/')),
      page.locator('::-p-text(Continue)').click(),
    ]);
    if(!calendar.ok()||new URL(calendar.url()).pathname.toLowerCase()!=='/api/calendar/'+id) return [];
    const {PostCode}=await calendar.json();
    if(!PostCode || key(PostCode)!==key(pc)) return [];
    // Read only the visible dated rows. Show more expands the page locally.
    const selector='.recycling-calendar-column strong';
    await page.waitForSelector(selector,{visible:true});
    for(let i=0;i<4;i++){
      const more=await page.$$('button');
      let clicked=false;
      const count=(await page.$$(selector)).length;
      for(const button of more){
        if(!await button.evaluate(e=>e.offsetWidth>0 && e.innerText.trim()==='Show more collection dates')) continue;
        await button.click();
        clicked=true;
        break;
      }
      if(!clicked) break;
      await page.waitForFunction((s,n)=>document.querySelectorAll(s).length>n,{timeout:3000},selector,count);
    }
    const url=new URL(page.url());
    if(url.searchParams.get('llpgid')?.toLowerCase()!==id) throw new Error('Wrong calendar');
    const cards=await page.$$eval('.recycling-calendar-column',els=>els
      .filter(e=>e.querySelector('strong') && /^\d/.test((e as HTMLElement).innerText))
      .map(e=>e.parentElement?.innerText??''));
    return colchesterCards(cards);
  },{width:1280,height:960});
}

export const colchesterAdapter: BinAdapter = {
  async lookupAddresses(rawPostcode: string): Promise<BinAddress[]> {
    const postcode = normalisePostcode(rawPostcode);
    if (!POSTCODE_RE.test(postcode)) return [];
    const query =
      '$select=new_llpgid,new_saon,new_paon,new_street,new_postcoide,new_name' +
      `&$filter=${encodeURIComponent(`(new_postcoide eq '${postcode}')`)}`;
    const data = await getJson<{ value?: ColchesterLlpg[] }>(`${ADDRESS_URL}?${query}`, ADDRESS_URL);
    if (!data || !Array.isArray(data.value)) throw new Error('Colchester address lookup: unexpected response');
    return llpgsToAddresses(data.value, postcode);
  },

  async getCollections(address: BinAddress): Promise<BinCollection[]> {
    const id = String(address.uprn).trim();
    if (!GUID_RE.test(id)) throw new Error('Colchester: invalid address id');
    const pc=normalisePostcode(address.postcode);
    if(!POSTCODE_RE.test(pc)) return [];
    return readCards(pc,id.toLowerCase());
  },
};

export { GSS_CODE as COLCHESTER_GSS_CODE };
