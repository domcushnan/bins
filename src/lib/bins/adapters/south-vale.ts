// Shared South Oxfordshire and Vale of White Horse Ebase form. Both week
// panels belong to the selected option. No recurrence is inferred.
import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { parseUkDate } from '../parsing';
import { londonDateKey } from '../collection-time';
import { publicForm } from './_public-form';
import { postcodeChoices } from './_firmstep-picker';

const url = 'https://forms.southandvale.gov.uk/binday.eb';

export function southValeDates(panels: string[], now = new Date()) {
  const rows = new Map<string, BinCollection>();
  const today = londonDateKey(now);
  for (const panel of panels) {
    const text = panel.replace(/\s+/g, ' ');
    const heading = /(?:This|Next) week\s*[–—-]\s*(Refuse|Recycling)\b/i.exec(text);
    const raw = /\b\w+day,? \d{1,2}(?:st|nd|rd|th)? [a-z]+ \d{4}\b/i.exec(text)?.[0];
    const date = raw && parseUkDate(raw);
    if (!date || !heading || date < today) continue;
    const add = (bin_type: BinCollection['bin_type'], colour: string) =>
      rows.set(date+bin_type, {date, bin_type, colour, frequency:'unknown'});
    if (/refuse/i.test(heading[1])) add('general','black');
    else add('recycling','green');
    if (/\bFood waste\b/i.test(text)) add('food','green');
    // Both councils publish a garden service break in their 2026 festive timetable.
    if (/Garden Waste subscribers/i.test(text) && (date < '2026-12-25' || date > '2027-01-10')) {
      add('garden','brown');
    }
  }
  return [...rows.values()].sort((a,b) => a.date.localeCompare(b.date));
}

function read(postcode: string, uprn?: string) {
  return publicForm(url, async page => {
    await page.setViewport({width:1280,height:800});
    const input = 'input[type=text]';
    await page.waitForSelector(input, {visible:true});
    await page.focus(input);
    await page.keyboard.sendCharacter(postcode);
    const buttons = await page.$$('input[type=button]');
    for (const button of buttons) {
      if (await button.isVisible()) {
        await button.click();
        break;
      }
    }
    await page.waitForSelector('select option:nth-child(2)');
    const options = await page.$$eval('select option', els => els.map(el => ({
      uprn: el.getAttribute('value') || '', display: el.textContent?.trim() || '',
    })));
    // The options in this postcode-only form omit the postcode.
    const offers = postcodeChoices(options, postcode, true);
    const selected = offers.find(x => x.uprn === uprn);
    if (!selected) return {offers, selection:null};
    await page.select('select', selected.uprn);
    await page.waitForNetworkIdle({idleTime:600,timeout:3000}).catch(()=>{});
    const submit = 'input[type=submit][value="See my collections"]';
    await page.waitForSelector(submit, {visible:true});
    await page.click(submit);
    await page.waitForNetworkIdle({idleTime:800,timeout:4500}).catch(()=>{});
    await page.waitForFunction(() => /This week\s*[—–-]/i.test(document.body.innerText));
    const panels = [await page.evaluate(() => document.body.innerText)];
    const next = await page.waitForSelector('button::-p-text(Next week)', {visible:true});
    if (!next) throw new Error('Next week unavailable');
    await next.click();
    await page.waitForFunction(() => /Next week\s*[—–-]/i.test(document.body.innerText));
    await page.waitForFunction(() => !/This week\s*[—–-]/i.test(document.body.innerText));
    panels.push(await page.evaluate(() => document.body.innerText));
    return {offers, selection:{address:selected.display, collections:southValeDates(panels)}};
  });
}

export const southValeAdapter: BinAdapter = {
  async lookupAddresses(pc) { return (await read(pc)).offers; },
  async lookupSelection(pc, uprn) { return (await read(pc, uprn)).selection; },
  async getCollections({postcode, uprn}) { return (await read(postcode, uprn)).selection?.collections ?? []; },
};
