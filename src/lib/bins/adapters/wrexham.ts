// Public "Start now" target on wrexham.gov.uk/service/when-are-my-bins-collected.
// The form definition is public. Use only the anonymous calendar, without
// submitting the form or reading any account or subscription records.
import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { parseUkDate } from '../parsing';
import { londonDateKey } from '../collection-time';
import { publicForm } from './_public-form';
import { postcodeChoices } from './_firmstep-picker';

export const WREXHAM_GSS_CODE = 'W06000006';
const url = 'https://myaccount.wrexham.gov.uk/en/AchieveForms/?cancelRedirectLink=%2Fen&consentMessage=yes&form_uri=sandbox-publish%3A%2F%2FAF-Process-ceb55423-9f5d-4124-b713-805ac7a73e3e%2FAF-Stage-854336b9-1221-4e6a-88d7-785fb2f8e340%2Fdefinition.json&redirectlink=%2Fen';

export function wrexhamDates(calendar: string, now = new Date()) {
  const today = londonDateKey(now);
  const rows = new Map<string, BinCollection>();
  const pattern = /(\d{2}\/\d{2}\/\d{4})([\s\S]*?)(?=\d{2}\/\d{2}\/\d{4}|$)/g;
  for (const [,raw,services] of calendar.matchAll(pattern)) {
    const date = parseUkDate(raw);
    if (!date || date < today) continue;
    const add = (bin_type: BinCollection['bin_type']) =>
      rows.set(date+bin_type,{date, bin_type, frequency:'unknown', colour:'unknown'});
    if (/general waste/i.test(services)) add('general');
    if (/general waste only/i.test(services)) continue;
    if (/recycling/i.test(services)) add('recycling');
    if (/\bfood\b/i.test(services)) add('food');
    if (/garden waste/i.test(services)) add('garden');
  }
  return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

async function read(postcode:string, uprn?:string, expected?:string) {
  return publicForm(url,async page=>{
    await page.waitForSelector('#btn-anon',{visible:true});
    await page.click('#btn-anon');
    const frame = await page.waitForFrame(f=>f.url().startsWith('https://myaccount.wrexham.gov.uk/fillform/'));
    await frame.waitForSelector('#LocationSearch',{visible:true});
    await frame.focus('#LocationSearch');
    await page.keyboard.sendCharacter(postcode);
    await page.keyboard.press('Tab');
    await frame.waitForSelector('#ChooseAddress option:nth-child(2)');
    const options = await frame.$$eval('#ChooseAddress option',els=>els.map(el=>({
      uprn:el.getAttribute('value')||'',display:el.textContent?.trim()||'',
    })));
    const offers = postcodeChoices(options,postcode,true);
    const selected = offers.find(o=>o.uprn===uprn);
    if (!selected || (expected!==undefined && selected.display!==expected))return {offers,selection:null};
    await frame.select('#ChooseAddress',selected.uprn);
    await frame.waitForFunction(()=>Array.from(document.querySelectorAll('table')).some(t =>
      /^Date\s+Collection/i.test(t.innerText.trim()) && /\d{2}\/\d{2}\/\d{4}/.test(t.innerText)));
    const text = await frame.evaluate(()=>Array.from(document.querySelectorAll('table')).find(t=>
      /^Date\s+Collection/i.test(t.innerText.trim()) && t.getBoundingClientRect().width)?.innerText ?? '');
    return {offers, selection:{address:selected.display, collections:wrexhamDates(text)}};
  });
}

export const wrexhamAdapter: BinAdapter = {
  async lookupAddresses(pc) { return (await read(pc)).offers; },
  async lookupOffered({postcode,uprn,display}) {
    return (await read(postcode,uprn,display)).selection?.collections ?? null;
  },
  async lookupSelection(pc,id) { return (await read(pc,id)).selection; },
  async getCollections({postcode,uprn}) { return (await read(postcode,uprn)).selection?.collections ?? []; },
};
