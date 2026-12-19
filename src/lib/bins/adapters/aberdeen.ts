/** Aberdeen's public Granicus collection calendar accepts a postcode in the
 * embedded form. Wait for its own property list and read only visible dates. */
import { normalisePostcode, parseUkDate, dedupeCollections } from '../parsing';
import { publicForm } from './_public-form';
import { londonToday } from './_devon-address-finder';
import type { BinAddress, BinCollection } from '../types';
import type { BinAdapter } from './base';
import type { Frame } from 'puppeteer-core';

export const ABERDEEN_GSS_CODE = 'S12000033';
export { ABERDEEN_GSS_CODE as GSS_CODE };
const url = 'https://integration.aberdeencity.gov.uk/service/bin_collection_calendar___view';

export function aberdeenDates(text:string, now=new Date()) {
  const today = londonToday(now);
  const rows: BinCollection[] = [];
  let service: Pick<BinCollection,'bin_type'|'colour'|'notes'> | undefined;
  for (const line of text.split(/\n/).map(s=>s.trim().replace(/\s+/g,' '))) {
    if (!line) continue;
    if (/^Mixed Recycling Bin$/i.test(line)) service={bin_type:'recycling',colour:'blue',notes:line};
    else if (/^Food and Garden Bin$/i.test(line)) service={bin_type:'food',colour:'brown',notes:line};
    else if (/^General (Waste )?Bin$/i.test(line)) service={bin_type:'general',colour:'grey',notes:line};
    else if (/^Food (Bin|Caddy)$/i.test(line)) service={bin_type:'food',colour:'unknown',notes:line};
    else if (service && /^[a-z]+ \d{1,2} [a-z]+ \d{4}$/i.test(line)) {
      const date=parseUkDate(line,now);
      if (date && date>=today) rows.push({...service,date,frequency:'unknown',dateSource:'council'});
    } else service=undefined;
  }
  return dedupeCollections(rows).sort((a,b)=>a.date.localeCompare(b.date));
}

async function withChoices<T>(raw:string, read:(frame:Frame,select:string,rows:BinAddress[])=>Promise<T>) {
  const postcode=normalisePostcode(raw);
  return publicForm(url, async page=>{
    const frame=await page.waitForFrame(f=>f.url().startsWith('https://integration.aberdeencity.gov.uk/fillform/'));
    const input='input[type=text]:not([hidden])';
    const select='select';
    await frame.waitForFunction(()=>Array.from(document.querySelectorAll('input[type=text]')).some(i=>i.getBoundingClientRect().width>0));
    for (const el of await frame.$$(input)) {
      if (await el.isVisible()) {
        await el.type(postcode);
        break;
      }
    }
    await page.keyboard.press('Tab');
    await frame.waitForFunction(()=>Array.from(document.querySelectorAll('select option')).some(o=>/^\d{5,12}$/.test(o.getAttribute('value')||'')));
    const choices=await frame.$$eval('select option',opts=>opts.map(o=>({uprn:o.getAttribute('value')||'',display:o.textContent?.trim()||''})));
    const rows=choices.filter(o=>/^\d{5,12}$/.test(o.uprn)&&o.display).map(o=>({...o,postcode}));
    return read(frame, select, rows);
  });
}

export const aberdeenAdapter:BinAdapter={
  lookupAddresses(pc){return withChoices(pc,async (_f,_s,rows)=>rows);},
  getCollections(a){
    return withChoices(a.postcode,async (frame,select,rows)=>{
      if (!rows.some(r=>r.uprn===a.uprn)) throw new Error('Property not offered');
      await frame.select(select,a.uprn);
      await frame.waitForFunction(()=>/\b\d{1,2} [A-Za-z]+ 20\d\d\b/.test(document.body.innerText));
      return aberdeenDates(await frame.evaluate(()=>document.body.innerText));
    });
  },
};
