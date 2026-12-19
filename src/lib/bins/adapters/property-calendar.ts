// Both councils offer an anonymous Granicus lookup. Never submit the
// missed-collection section or request an email, account or case.
import type { Frame } from 'puppeteer-core';
import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { parseUkDate } from '../parsing';
import { londonDateKey } from '../collection-time';
import { publicForm } from './_public-form';
import { postcodeChoices } from './_firmstep-picker';

type Service = [BinCollection['bin_type'],string];

function events(now: Date) {
  const today = londonDateKey(now);
  const rows = new Map<string, BinCollection>();
  return {
    add(raw: string, [bin_type,colour]: Service) {
      const date = parseUkDate(raw);
      if (date && date >= today) rows.set(date+bin_type,{bin_type,colour,date,frequency:'unknown'});
    },
    sorted: () => [...rows.values()].sort((a,b) => a.date.localeCompare(b.date)),
  };
}

export function watfordDates(text: string, now = new Date()) {
  const types: Record<string,Service> = {
    'non-recyclable waste':['general','black'], recycling:['recycling','blue'],
    'food waste':['food','brown'], 'garden waste':['garden','green'],
  };
  const output = events(now);
  const pattern = /\((non-recyclable waste|recycling|food waste|garden waste)\)\s*Your next collection is\s*(\d{2}\/\d{2}\/\d{4})/gi;
  for (const [,label,raw] of text.matchAll(pattern)) output.add(raw,types[label.toLowerCase()]);
  return output.sorted();
}

export function northDevonDates(table: string[][], now = new Date()) {
  const [months,...rows] = table;
  const output = events(now);
  if (months?.[0] !== 'Service') return [];
  for (const [label,...cells] of rows) {
    const service: Service | null = /black bin/i.test(label) ? ['general','black'] :
      /recycling/i.test(label) ? ['recycling','unknown'] :
      /garden/i.test(label) ? ['garden','unknown'] : /food/i.test(label) ? ['food','unknown'] : null;
    if (!service) continue;
    cells.forEach((cell,i) => {
      const month = months[i+1];
      if (!/^[a-z]+ \d{4}$/i.test(month ?? '')) return;
      for (const [,day] of cell.matchAll(/\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (\d{1,2})\b/gi)) {
        output.add(day+' '+month,service);
      }
    });
  }
  return output.sorted();
}

async function northDevonCalendar(frame: Frame) {
  for (const destination of ['Calendar','Print version']) {
    // The Calendar section renders Next disabled while fetching the dates.
    // Network idle can occur between those requests. Wait for an actionable
    // button in the current section before advancing to the print table.
    if(destination==='Print version'){
      // The calendar fills asynchronously, including between page changes.
      await frame.page().waitForNetworkIdle({idleTime:1500,timeout:6000}).catch(()=>{});
    }
    const next=await frame.waitForFunction(()=>Array.from(document.querySelectorAll('button')).find(
      b=>b.innerText.trim()==='Next' && b.getBoundingClientRect().width && b.matches(':enabled')
    )!,{timeout:20_000});
    await next.click();
    await frame.waitForFunction((name:string) =>
      Array.from(document.querySelectorAll('li.sectionNameWrapper.active')).some(x=>x.textContent?.trim() === name), {}, destination);
  }
  await frame.waitForFunction(() => Array.from(document.querySelectorAll('table')).some(t =>
    t.getBoundingClientRect().width && t.rows[0]?.cells[0]?.innerText.trim() === 'Service' &&
    /(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d/.test(t.innerText)), {timeout:20_000});
  const table = await frame.evaluate(() => {
    const visible = Array.from(document.querySelectorAll('table')).find(t =>
      t.getBoundingClientRect().width && t.rows[0]?.cells[0]?.innerText.trim() === 'Service');
    return visible ? Array.from(visible.rows, r => Array.from(r.cells, c=>c.innerText.trim())) : [];
  });
  return northDevonDates(table);
}

function calendar(watford: boolean): BinAdapter {
  const url = watford ? 'https://watfordbc-self.achieveservice.com/en/service/Bin_collections' :
    'https://my.northdevon.gov.uk/service/WasteRecyclingCollectionCalendar';
  const select = watford ? '#address' : '#chooseAddress';
  function read(postcode:string, uprn?:string) {
    return publicForm(url,async page=>{
      if (watford) {
        await page.waitForSelector('#btn-anon',{visible:true});
        await page.click('#btn-anon');
        const proceed = await page.waitForSelector('button::-p-text(Continue)',{visible:true});
        if (!proceed) throw new Error('Public lookup unavailable');
        await proceed.click();
      }
      const origin = new URL(url).origin;
      const frame = await page.waitForFrame(f => f.url().startsWith(origin+'/fillform/'));
      await frame.waitForSelector('#postcode_search',{visible:true});
      await frame.focus('#postcode_search');
      await page.keyboard.sendCharacter(postcode);
      await page.keyboard.press('Tab');
      await frame.waitForSelector(select+' option:nth-child(2)');
      const options = await frame.$$eval(select+' option',els=>els.map(el=>({
        uprn:el.getAttribute('value')||'', display:el.textContent?.trim()||'',
      })));
      const offers = postcodeChoices(options,postcode,true);
      const selected = offers.find(o=>o.uprn===uprn);
      if (!selected) return {offers,selection:null};
      await frame.select(select,selected.uprn);
      let collections: BinCollection[];
      if (watford) {
        await frame.waitForFunction(()=>document.body.innerText.includes('Your next collection is'));
        collections = watfordDates(await frame.evaluate(()=>document.body.innerText));
      } else {
        await page.waitForNetworkIdle({idleTime:1000,timeout:4600}).catch(()=>{});
        collections = await northDevonCalendar(frame);
      }
      return {offers,selection:{address:selected.display,collections}};
    });
  }
  return {
    async lookupAddresses(pc) { return (await read(pc)).offers; },
    async lookupSelection(pc, id) { return (await read(pc,id)).selection; },
    async getCollections({postcode,uprn}) { return (await read(postcode,uprn)).selection?.collections ?? []; },
  };
}

export const watfordAdapter = calendar(true);
export const northDevonAdapter = calendar(false);
