/** Doncaster OnCreate. Property links are valid only in the current form.
 * Store a stable display hash, then match it to a fresh offered link. */
import { createHash } from 'node:crypto';
import { normalisePostcode, dedupeCollections, parseUkDate } from '../parsing';
import { localLookup } from '../local';
import { londonToday } from './_devon-address-finder';
import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import type { Page } from 'puppeteer-core';

export const DONCASTER_GSS_CODE = 'E08000017';
export const GSS_CODE = DONCASTER_GSS_CODE;
const start = 'https://doncaster-wasterecycling.oncreate.app/w/webpage/bin-query';
const links = 'a.webpage_link[href*="address-collections"]';

export function doncasterAddress(raw:string, postcode:string): BinAddress | null {
  const display = raw.trim().replace(/\s+/g,' ');
  if (!display.toUpperCase().replace(/\s/g,'').endsWith(postcode.replace(/\s/g,''))) return null;
  const uprn = 'don-' + createHash('sha256').update(display.toUpperCase()).digest('hex').slice(0,24);
  return {uprn,display,postcode};
}

export function doncasterDates(events:{label:string,date:string}[],now=new Date()) {
  const today = londonToday(now);
  const rows: BinCollection[] = [];
  for (const {label,date} of events) {
    if (!date || date < today || parseUkDate(date)!==date) continue;
    const bin_type = /^refuse$/i.test(label) ? 'general' : /^recycling$/i.test(label) ? 'recycling'
      : /^garden( waste)?$/i.test(label) ? 'garden' : /^food( waste)?$/i.test(label) ? 'food' : null;
    if (bin_type) rows.push({bin_type,date,colour:'unknown',frequency:'unknown',notes:label});
  }
  return dedupeCollections(rows).sort((a,b)=>a.date.localeCompare(b.date));
}

async function withChoices<T>(raw:string, read:(page:Page,rows:(BinAddress|null)[])=>Promise<T>) {
  const postcode = normalisePostcode(raw);
  const puppeteer = (await import('puppeteer-core')).default;
  const chromium = (await import('@sparticuz/chromium')).default;
  const browser = localLookup() ? await puppeteer.launch({channel:'chrome',headless:true}) :
    await puppeteer.launch({args:chromium.args,executablePath:await chromium.executablePath(),headless:true});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(12000);
    const r = await page.goto(start,{waitUntil:'domcontentloaded'});
    if (!r?.ok()) throw new Error('Doncaster page unavailable');
    const field = 'input[type=text][name$="[PCF0014212GBSLB1]"]';
    await page.waitForSelector(field,{visible:true});
    await page.type(field,postcode);
    await page.click('input[type=submit][value=Search]');
    await page.waitForSelector(links,{visible:true});
    const labels = await page.$$eval(links, els=>els.map(e=>e.textContent||''));
    return await read(page,labels.map(label=>doncasterAddress(label,postcode)));
  } finally { await browser.close(); }
}

export const doncasterAdapter: BinAdapter = {
  lookupAddresses(pc) {
    return withChoices(pc,async (_,rows)=>rows.filter((a):a is BinAddress=>!!a));
  },
  getCollections(a) {
    return withChoices(a.postcode,async (page,rows)=>{
      const index = rows.findIndex(r=>r?.uprn===a.uprn);
      if (index<0 || rows.filter(r=>r?.uprn===a.uprn).length!==1) throw new Error('Choose one offered property');
      const choices = await page.$$(links);
      await choices[index].click();
      await page.waitForFunction(()=>document.querySelector('.fc-daygrid-day') ||
        document.body.innerText.includes('There is no collection information available'));
      if (!await page.$('.fc-daygrid-day')) return [];
      const read = () => page.$$eval('.fc-event', nodes=>nodes.map(e=>({
        label:(e.textContent||'').trim(),date:e.closest('[data-date]')?.getAttribute('data-date')||'',
      })));
      const events = await read();
      const next = await page.$('.fc-next-button:not(:disabled)');
      if (next) {
        const title = await page.$eval('.fc-toolbar-title',e=>e.textContent);
        await next.click();
        await page.waitForFunction(old=>document.querySelector('.fc-toolbar-title')?.textContent!==old,
          {timeout:4000},title);
        events.push(...await read());
      }
      return doncasterDates(events);
    });
  },
};
