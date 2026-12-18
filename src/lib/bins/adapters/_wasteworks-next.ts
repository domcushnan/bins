import { load } from 'cheerio';
import { parseUkDate, parseNextWeekday, inferBinType, inferColour } from '../parsing';
import type { BinCollection } from '../types';

// Brent and Bromley publish adjusted dates under Next collection. The Last
// collection row and adjustment footnotes can contain plausible dates too.
export function wasteWorksNext(html: string, now = new Date()): BinCollection[] {
  const $ = load(html);
  const rows: BinCollection[] = [];
  let label = '';
  $('h3.waste-service-name, dt').each((_, el) => {
    const text = $(el).text().replace(/\s+/g,' ').trim();
    if ($(el).is('h3')) { label = text; return; }
    if (!label || !/^Next collection$/i.test(text)) return;
    const next = $(el).next('dd').text().replace(/\s+/g,' ');
    const raw = next.match(/\b\d{1,2}(?:st|nd|rd|th)? [A-Za-z]+(?: \d{4})?\b/i)?.[0];
    if (!raw) return;
    const weekday=next.trim().match(/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/i)?.[1];
    const date = weekday && !/\d{4}$/.test(raw)
      ? parseNextWeekday(weekday+' '+raw.replace(/(\d)(st|nd|rd|th)\b/i,'$1'),now)
      : parseUkDate(raw, now);
    if (!date) return;
    const bin_type = /non.recycl|residual|domestic|rubbish|refuse|black bin/i.test(label)
      ? 'general' : /paper|card|plastic|mixed|recycl/i.test(label) ? 'recycling' : inferBinType(label);
    rows.push({ bin_type, date, colour: inferColour(label), frequency: 'unknown', notes: label });
  });
  // Separate recycling services can share the same day.
  return [...new Map(rows.map(c=>[c.date+'|'+c.notes,c])).values()];
}
