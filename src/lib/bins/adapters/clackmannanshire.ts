import type { BinCollection } from '../types';
import type { BinAdapter } from './base';
import { publicForm } from './_public-form';
import { postcodeChoices } from './_firmstep-picker';
import { londonDateKey } from '../collection-time';
import { parseUkDate } from '../parsing';

export const GSS_CODE = 'S12000005';
const url = 'https://www.clacks.gov.uk/environment/wastecollection/';

// https://www.clacks.gov.uk/environment/greenbin/ describes each stream.
const streams = new Map<string,[BinCollection['bin_type'],string,string]>([
  ['Food caddy',['food','unknown','Food caddy']],
  ['Green bin',['general','green','Green bin (general waste)']],
  ['Grey bin',['recycling','grey','Grey bin (paper and card)']],
  ['Blue bin',['recycling','blue','Blue bin (cans and plastics)']],
  ['Brown bin',['garden','brown','Brown bin (garden waste)']],
]);

export function clacksDates(lines: string[], now = new Date()) {
  const today = londonDateKey(now);
  const visits = new Map<string,BinCollection>();
  for (const line of lines) {
    const m = /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday) (\d{1,2} \w+ \d{4}): (.+)$/.exec(line.trim().replace(/\s+/g,' '));
    if (!m) continue;
    const date = parseUkDate(m[2]);
    if (!date || date < today || new Date(date).toUTCString().slice(0,3) !== m[1].slice(0,3)) continue;
    for (const label of m[3].split(/,\s*/)) {
      const stream = streams.get(label);
      if (!stream) continue;
      const [bin_type,colour,notes] = stream;
      visits.set(date + label,{date,bin_type,colour,notes,dateSource:'calendar',frequency:'unknown'});
    }
  }
  return [...visits.values()].sort((a,b) => a.date.localeCompare(b.date));
}

async function read(pc: string, id?: string) {
  return publicForm(url, async page => {
    await page.waitForSelector('input[name=pc]',{visible:true});
    await page.focus('input[name=pc]');
    await page.keyboard.sendCharacter(pc);
    await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}), page.keyboard.press('Enter')]);
    const links = await page.$$eval('.ds_layout__content li a', els =>
      els.map(e => ({href:e.href,display:e.innerText.trim()})));
    const options = links.flatMap(({href,display}) => {
      const link = new URL(href);
      const m = /^\/environment\/wastecollection\/id\/(\d+)\/$/.exec(link.pathname);
      return m && link.origin === new URL(url).origin ? [{uprn:m[1],display,href}] : [];
    });
    const offers = postcodeChoices(options,pc);
    const chosen = offers.find(o=>o.uprn===id);
    const link = chosen && options.find(o=>o.uprn===id && o.display===chosen.display);
    if (!link) return {offers,selection:null};
    const response = await page.goto(link.href,{waitUntil:'domcontentloaded'});
    if (!response?.ok() || page.url() !== link.href) throw new Error('Calendar unavailable');
    await page.waitForSelector('.wc-collection-table');
    const lines = await page.$$eval('.ds_layout__content li', els => els.map(e=>e.innerText));
    return {offers,selection:{address:link.display, collections:clacksDates(lines)}};
  });
}

export const clackmannanshireAdapter: BinAdapter = {
  async lookupAddresses(pc) { return (await read(pc)).offers; },
  async lookupSelection(pc,id) { return (await read(pc,id)).selection; },
  async getCollections({postcode,uprn}) { return (await read(postcode,uprn)).selection?.collections ?? []; },
};
