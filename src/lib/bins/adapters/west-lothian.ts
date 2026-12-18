import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { londonDateKey } from '../collection-time';
import { parseUkDate } from '../parsing';
import { publicForm } from './_public-form';
import { labelChoices } from './_label-choices';

export const WEST_LOTHIAN_GSS_CODE = 'S12000040';
const url = 'https://www.westlothian.gov.uk/bin-collections';

export function westLothianDates(blocks:string[], now=new Date()) {
  const today = londonDateKey(now);
  const services = new Map<string,Pick<BinCollection,'bin_type'|'notes'>>([
    ['grey',{bin_type:'general'}],
    ['blue',{bin_type:'recycling',notes:'Paper and card'}],
    ['green',{bin_type:'recycling',notes:'Plastics and cans'}],
    ['brown',{bin_type:'food',notes:'Food and permitted garden waste'}],
  ]);
  const rows = new Map<string,BinCollection>();
  for(const block of blocks) {
    const colour = /Your (\w+) Bin collection day/i.exec(block)?.[1].toLowerCase();
    const service = colour && services.get(colour);
    const m = /Your next collection is on:\s*([a-z]+), (\w+) (\d{1,2})(?:st|nd|rd|th)? (\d{4})/i.exec(block);
    if(!colour || !service || !m) continue;
    const date = parseUkDate(m[3]+' '+m[2]+' '+m[4]);
    if(!date || date<today || new Date(date).toUTCString().slice(0,3)!==m[1].slice(0,3)) continue;
    rows.set(date+colour,{date,colour,...service,frequency:'unknown'});
  }
  return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

async function read(postcode:string, uprn?:string) {
  return publicForm(url,async page=>{
    await page.setViewport({width:1280,height:840});
    await page.waitForNetworkIdle({idleTime:800,timeout:4200}).catch(()=>{});
    for (const el of await page.$$('button,input[type=button]')) {
      if (await el.isVisible() && await el.evaluate(e=>/^(reject all|reject optional|only necessary|reject additional|decline all|no thanks)/i.test(e.textContent?.trim() || (e as HTMLInputElement).value))) { await el.focus(); await page.keyboard.press('Enter'); break; }
    }
    const input = 'input[id$=ADDRESSLOOKUPPOSTCODE]';
    await page.waitForSelector(input,{visible:true});
    await page.focus(input);
    await page.keyboard.type(postcode);
    await page.locator('input[id$=ADDRESSLOOKUPSEARCH]').click();
    const selector = 'select[id$=ADDRESSLOOKUPADDRESS]';
    await page.waitForSelector(selector+' option:nth-child(2)');
    const options = await page.$$eval(selector+' option',els=>els.map(el=>({
      value:(el as HTMLOptionElement).value,label:el.textContent ?? '',
    })));
    const {offers,match} = labelChoices('wl',postcode,options.map(o=>o.label));
    const chosen = match(uprn);
    if(!chosen) return {offers,selection:null};
    await Promise.all([
      page.waitForNavigation({waitUntil:'domcontentloaded',timeout:26000}),
      page.select(selector,options[chosen.index].value),
    ]);
    await page.waitForSelector('.bin-collect__date');
    const collections = westLothianDates(await page.$$eval('.bin-collect__info',els=>els.map(el=>(el as HTMLElement).innerText)));
    return {offers,selection:{address:chosen.display,collections}};
  });
}

export const westLothianAdapter: BinAdapter = {
  async lookupAddresses(pc) { return (await read(pc)).offers; },
  async getCollections({postcode,uprn}) { return (await read(postcode,uprn)).selection?.collections ?? []; },
};
