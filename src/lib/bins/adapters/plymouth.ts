import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { publicForm } from './_public-form';
import { postcodeChoices } from './_firmstep-picker';
import { parseUkDate } from '../parsing';
import { londonDateKey } from '../collection-time';

// Public Check my collection day link on https://www.plymouth.gov.uk/check-your-bin-day
const url = 'https://plymouth-self.achieveservice.com/AchieveForms/?consentMessage=yes&form_uri=sandbox-publish%3A%2F%2FAF-Process-084d6742-3572-41ba-ac1a-430750451f9d%2FAF-Stage-67ba684d-0a5b-48f8-9c50-1c01cc43c396%2Fdefinition.json&mode=fill&process=1&process_id=AF-Process-084d6742-3572-41ba-ac1a-430750451f9d&process_uri=sandbox-processes%3A%2F%2FAF-Process-084d6742-3572-41ba-ac1a-430750451f9d';

export function plymouthDates(rows: string[], now = new Date()) {
  const visits = new Map<string,BinCollection>();
  const today = londonDateKey(now);
  let service: Pick<BinCollection, 'bin_type'|'colour'> | null = null;
  for (const row of rows) {
    const text = row.trim();
    const m = /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), (\d{2}\/\d{2}\/\d{4})$/.exec(text);
    if (!m) {
      service = /^Brown domestic bin$/i.test(text) ? {bin_type:'general',colour:'brown'}
        : /^Green recycling bin$/i.test(text) ? {bin_type:'recycling',colour:'green'}
        : /^Food waste bin$/i.test(text) ? {bin_type:'food',colour:'unknown'}
        : /^(?:\w+ )?garden waste bin$/i.test(text) ? {bin_type:'garden',colour:'unknown'} : null;
      continue;
    }
    const date = parseUkDate(m[2]);
    if (!service || !date || date < today || new Date(date).toUTCString().slice(0,3) !== m[1].slice(0,3)) continue;
    visits.set(date+service.bin_type, {...service, date, frequency:'unknown',dateSource:'council'});
  }
  return [...visits.values()].sort((a,b) => a.date.localeCompare(b.date));
}

async function read(pc: string, id?: string) {
  return publicForm(url, async page => {
    const frame = await page.waitForFrame(f => f.url().startsWith(new URL(url).origin + '/') &&
      f.url().includes('/fillform/'));
    await frame.waitForSelector('#postcode_search',{visible:true});
    await page.waitForNetworkIdle({idleTime:650,concurrency:1,timeout:4500}).catch(()=>{});
    await frame.focus('#postcode_search');
    await page.keyboard.sendCharacter(pc);
    await page.keyboard.press('Tab');
    await frame.waitForSelector('#chooseAddress option:nth-child(2)');
    const offers = postcodeChoices(await frame.$$eval('#chooseAddress option', opts =>
      opts.map(o => ({uprn:o.value,display:o.text.trim()}))),pc,true);
    const selected = offers.find(o=>o.uprn===id);
    if (!selected) return {offers,selection:null};
    await frame.select('#chooseAddress',selected.uprn);
    await frame.waitForFunction(() => Array.from(document.querySelectorAll('li')).some(el =>
      el.offsetWidth && /day, \d{2}\/\d{2}\/\d{4}/.test(el.innerText)));
    await page.waitForNetworkIdle({idleTime:650,timeout:4000}).catch(()=>{});
    const rows = await frame.$$eval('h2,h3,li', els => els.filter(e => e.getClientRects().length)
      .map(e => (e as HTMLElement).innerText));
    return {offers,selection:{address:selected.display,collections:plymouthDates(rows)}};
  });
}

export const plymouthAdapter: BinAdapter = {
  async lookupAddresses(pc) { return (await read(pc)).offers; },
  async lookupSelection(pc,id) { return (await read(pc,id)).selection; },
  async getCollections({postcode,uprn}) { return (await read(postcode,uprn)).selection?.collections ?? []; },
};
