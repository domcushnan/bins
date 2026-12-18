/** Southampton Where I Live. Use the public address picker and follow only
 * the selected property's own calendar link, including any parent reference. */
import { publicForm } from './_public-form';
import { londonDateKey } from '../collection-time';
import { parseUkDate, dedupeCollections } from '../parsing';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';

const GSS_CODE = 'E06000045';
const origin = 'https://www.southampton.gov.uk';
const start = origin+'/whereilive/';

const BIN_TYPE_MAP: Array<
  [RegExp, BinCollection['bin_type'], string, BinCollection['frequency']]
> = [
  [/food\s*waste/i,    'food',      'green',  'weekly'],
  [/garden\s*waste/i,  'garden',    'brown',  'fortnightly'],
  [/glass/i,           'glass',     'purple', 'weekly'],
  [/general\s*waste/i, 'general',   'black',  'fortnightly'],
  [/recycling/i,       'recycling', 'blue',   'weekly'],
];

function resolveServiceLabel(label: string): {
  bin_type: BinCollection['bin_type'];
  colour: string;
  frequency: BinCollection['frequency'];
} {
  for (const [re, bin_type, colour, frequency] of BIN_TYPE_MAP) {
    if (re.test(label)) return { bin_type, colour, frequency };
  }
  return { bin_type: 'other', colour: 'unknown', frequency: 'unknown' };
}

const MONTHS: Record<string, string> = {
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
  jan: '01', feb: '02', mar: '03', apr: '04',
  jun: '06', jul: '07', aug: '08',
  sep: '09', oct: '10', nov: '11', dec: '12',
};

function parseDate(raw: string): string | null {
  const trimmed = raw.trim();
  const slash = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slash) return `${slash[3]}-${slash[2].padStart(2, '0')}-${slash[1].padStart(2, '0')}`;
  const named = trimmed.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (named) {
    const mo = MONTHS[named[2].toLowerCase()];
    if (mo) return `${named[3]}-${mo}-${named[1].padStart(2, '0')}`;
  }
  return null;
}

// The embedded calendar uses US dates even on the UK site. Extract data
// from literal event pairs only. Never evaluate the council's scripts.
export function parseSouthamptonHtml(html: string): BinCollection[] {
  const rows: BinCollection[] = [];
  const event = /\{\s*title:\s*'<img[^']*?alt="([^"]+)"[^']*'\s*,\s*start:\s*'(\d{1,2})\/(\d{1,2})\/(\d{4})\s+[^']*'/gi;
  for (const [,label,month,day,year] of html.matchAll(event)) {
    const date = parseUkDate(year + '-' + month.padStart(2,'0') + '-' + day.padStart(2,'0'));
    const { bin_type, colour } = resolveServiceLabel(label);
    if (date && bin_type !== 'other') rows.push({ date, bin_type, colour, frequency: 'unknown', notes: label });
  }
  if (rows.length) return dedupeCollections(rows);
  if (html.includes('_Incapsula_Resource') || html.length < 2000) return [];
  const calMatch = html.match(/<div[^>]+id="PropWasteCalendar"[^>]*>([\s\S]*?)<\/div>/i);
  if (!calMatch) return [];
  const calHtml = calMatch[1];
  if (/could not find any residential bin events/i.test(calHtml)) return [];

  const plainText = calHtml
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:td|th|tr|li|p|div|h[1-6])\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s*\n\s*/g, '\n')
    .trim();

  const collections: BinCollection[] = [];
  const seen = new Set<string>();
  const lines = plainText.split(/\n+/).map(l => l.trim()).filter(Boolean);

  let currentType: ReturnType<typeof resolveServiceLabel> | null = null;
  for (const line of lines) {
    const serviceMatch = BIN_TYPE_MAP.find(([re]) => re.test(line) && line.length < 30);
    if (serviceMatch) {
      currentType = resolveServiceLabel(line);
      continue;
    }
    if (!currentType) continue;

    const dateTokens = line.split(/[,\s]+/);
    for (let i = 0; i < dateTokens.length; i++) {
      const iso = parseDate(dateTokens[i]);
      if (iso) {
        const key = `${iso}:${currentType.bin_type}`;
        if (!seen.has(key)) {
          seen.add(key);
          collections.push({
            bin_type: currentType.bin_type,
            date: iso,
            colour: currentType.colour,
            frequency: currentType.frequency,
          });
        }
      } else if (i + 1 < dateTokens.length) {
        const iso2 = parseDate(`${dateTokens[i]}/${dateTokens[i + 1]}`);
        if (iso2) {
          const key = `${iso2}:${currentType.bin_type}`;
          if (!seen.has(key)) {
            seen.add(key);
            collections.push({
              bin_type: currentType.bin_type,
              date: iso2,
              colour: currentType.colour,
              frequency: currentType.frequency,
            });
          }
          i++;
        }
      }
    }
  }

  // Fallback: regex scan for service+date pairs.
  if (collections.length === 0) {
    const serviceLabels = '(?:Glass|Recycling|General Waste|Garden Waste|Food Waste)';
    const datePattern = '\\d{1,2}/\\d{1,2}/\\d{4}';
    const pairRe = new RegExp(
      `(${serviceLabels})[^\\d]*(?:${datePattern}[^\\d]*)*?(${datePattern})`,
      'gi',
    );
    let m: RegExpExecArray | null;
    while ((m = pairRe.exec(plainText)) !== null) {
      const { bin_type, colour, frequency } = resolveServiceLabel(m[1]);
      const iso = parseDate(m[2]);
      if (iso) {
        const key = `${iso}:${bin_type}`;
        if (!seen.has(key)) {
          seen.add(key);
          collections.push({ bin_type, date: iso, colour, frequency });
        }
      }
    }
  }

  collections.sort((a, b) => a.date.localeCompare(b.date));
  return collections;
}

type Option = {value:string;label:string};
export function offeredAddresses(options:Option[], postcode:string) {
  const pc=postcode.toUpperCase().replace(/\s/g,'');
  const rows=new Map<string,BinAddress & {value:string}>();
  const ambiguous=new Set<string>();
  for(const {value,label} of options){
    const match=/^(\d{6,12}),(?:\d{6,12})?$/.exec(value);
    const display=label.trim().replace(/\s+/g,' ');
    if(!match || !display.toUpperCase().replace(/\s/g,'').endsWith(pc)) continue;
    const uprn=match[1];
    const prior=rows.get(uprn);
    if(prior && (prior.value!==value || prior.display!==display)) ambiguous.add(uprn);
    rows.set(uprn,{uprn,display,postcode,value});
  }
  return [...rows.values()].filter(row=>!ambiguous.has(row.uprn));
}

export function matchingCalendar(href:string,uprn:string) {
  try {
    const url=new URL(href,origin);
    return url.origin===origin && url.pathname.toLowerCase()==='/whereilive/waste-calendar' &&
      url.searchParams.getAll('UPRN').length===1 && url.searchParams.get('UPRN')===uprn;
  } catch {return false;}
}

async function search(postcode:string,uprn?:string){
  return publicForm(start,async(page,step)=>{
    step('postcode');
    await page.waitForSelector('#SearchString',{visible:true});
    if(new URL(page.url()).origin!==origin) throw new Error('Unexpected search page');
    // Reject optional cookies if the site's consent banner is present.
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('button')).some(
      b=>b.innerText.trim().toUpperCase()==='DISAGREE'),{timeout:2200}).catch(()=>{});
    await page.evaluate(()=>Array.from(document.querySelectorAll('button')).find(
      b=>b.innerText.trim().toUpperCase()==='DISAGREE')?.click());
    await page.type('#SearchString',postcode);
    step('search');
    const submit=await page.evaluateHandle(()=>Array.from(
      document.querySelectorAll<HTMLInputElement|HTMLButtonElement>('button,input[type=submit]'))
      .find(b=>b.form===document.querySelector<HTMLInputElement>('#SearchString')?.form &&
        (b.innerText||b.value).trim().toLowerCase()==='search'));
    const button=submit.asElement();
    if(!button) throw new Error('Search unavailable');
    await button.evaluate(node=>(node as HTMLElement).click());
    step('addresses');
    await page.waitForSelector('#ddlAddress',{visible:true});
    const options=await page.$$eval('#ddlAddress option',els=>els.map(e=>({
      label:e.textContent??'',value:e.getAttribute('value')??'',
    })));
    const rows=offeredAddresses(options,postcode);
    const addresses=rows.map(({postcode,display,uprn})=>({postcode,display,uprn}));
    const selected=rows.find(r=>r.uprn===uprn);
    if(!selected) return {addresses,selection:null};
    step('calendar');
    await page.select('#ddlAddress',selected.value);
    const link=await page.waitForSelector('a[href*="waste-calendar" i]',{visible:true});
    if(!link || !matchingCalendar(await link.evaluate(e=>(e as HTMLAnchorElement).href),selected.uprn))
      throw new Error('Calendar does not match selected property');
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),link.click()]);
    if(!response?.ok() || !matchingCalendar(page.url(),selected.uprn)) throw new Error('Wrong calendar');
    const today=londonDateKey(new Date());
    const collections=parseSouthamptonHtml(await page.content()).filter(c=>c.date>=today)
      .map(c=>({...c,dateSource:'council' as const})).sort((a,b)=>a.date.localeCompare(b.date));
    return {addresses,selection:{address:selected.display,collections}};
  });
}

async function lookupSelection(postcode:string,uprn:string){
  if(!/^\d{6,12}$/.test(uprn)) return null;
  return (await search(postcode,uprn)).selection;
}
export const southamptonAdapter: BinAdapter = {
  async lookupAddresses(postcode){return (await search(postcode)).addresses;},
  lookupSelection,
  async getCollections({postcode,uprn}){return (await lookupSelection(postcode,uprn))?.collections??[];},
};
export { GSS_CODE as SOUTHAMPTON_GSS_CODE };
