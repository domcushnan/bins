import {gatesheadVisits} from '../gateshead-holidays';
import {stocktonDate} from '../stockton-holidays';
import {bostonEvent,bostonVisits} from '../boston-holidays';
import {midSussexGardenPause} from '@/lib/bins/festive-shifts';
import {exeterGardenPause} from '../exeter-garden';
import {fulhamDate} from '../fulham-holidays';
import {thursdayDispute} from '../edinburgh-thursdays';
import {nottinghamDates} from '../nottingham-dates';
import {residentCode,residentDeadline} from '../resident-rounds';
import { createHash } from 'node:crypto';
import type { BinCollection } from '@/lib/bins/types';

import { somersetEvent } from '../somerset-notice';
import { southendPaused } from '../collection-time';
import { collectionLabel } from '../collection-label';
import { dateNotice, estimateRisk } from '../date-source';

export interface CalendarInput {
  council: string;
  code?: string;
  stale?: boolean;
  collections: BinCollection[];
  /** Stable per-person seed for event UIDs, so calendar apps update rather than duplicate. */
  uidSeed: string;
  siteUrl: string;
  now?: Date;
}

/**
 * An iCalendar feed with one all-day event per collection day and a reminder
 * at 7pm the evening before (5 hours before midnight). Apple Calendar and
 * Outlook honour the reminder; Google Calendar uses its own notification
 * settings for subscribed calendars.
 *
 * The feed carries the council's name but not the address.
 */
export function buildCalendar({ council, code = '', stale = false, collections, uidSeed, siteUrl, now = new Date() }: CalendarInput): string {
  if(code==='E08000037')collections=gatesheadVisits(collections);
  if(code==='E07000136')collections=bostonVisits(collections.map(bostonEvent));
  if(code==='E06000018')collections=nottinghamDates(collections,'').collections;
  if(code==='E09000013'||code==='E06000004')collections=collections.map(c=>{
    const date=code==='E06000004'?stocktonDate(c.date):fulhamDate(c.date);
    return date===c.date?c:{...c,date,dateSource:'holiday'};
  });
  const byDay = new Map<string, string[]>();
  for (const raw of collections) {
    const c = code==='E06000066' ? somersetEvent(raw) : raw;
    if (!c) continue;
    if(code==='S12000036' && thursdayDispute(c))continue;
    if(code==='N09000004' && c.dateSource==='estimate') continue;
    if(c.windowEnd || ((code==='S12000036' || code==='N09000004') && (!c.dateSource || c.date==='2026-12-25' || c.date==='2027-01-01'))) continue;
    if(code==='E07000228' && c.bin_type==='garden' && midSussexGardenPause(c.date))continue;
    if(code==='E07000041' && c.bin_type==='garden' && exeterGardenPause(c.date))continue;
    if(code==='E06000033' && southendPaused(c)) continue;
    if(code==='E08000009' && c.bin_type==='other' && (c.date==='2026-12-25'||c.date==='2027-01-01'))continue;
    if(code==='E09000030' && c.dateSource!=='estimate') continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c.date)) continue;
    const parsed = new Date(c.date + 'T00:00:00Z');
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== c.date) continue;
    const list = byDay.get(c.date) ?? [];
    if (code==='E09000033' && (!c.dateSource || !Array.isArray(c.collectionTimes))) continue;
    const label = collectionLabel(code, c)+(code==='E09000033' && c.collectionTimes?.length?' · '+c.collectionTimes.join(', '):'');
    if (!list.includes(label)) list.push(label);
    byDay.set(c.date, list);
  }

  const labelled=residentCode(code)||['E09000010','E08000030','N09000005','E09000011','E09000013','E09000017','E09000019','E09000023','E06000053','E06000046','E06000017','E07000090','E08000023'].includes(code);
  const wightMatch=code==='E06000046' && collections.some(c=>c.dateSource==='calendar');
  const risk = wightMatch && collections.some(c=>c.dateSource==='estimate') ? 'mixed' : labelled && collections.every(c=>c.dateSource && c.dateSource!=='estimate') ? null : estimateRisk(code);
  const warning = [
    stale && 'Older copy',
    risk === 'estimated' && 'Estimated',
    risk === 'mixed' && 'May include estimates',
  ].filter(Boolean).join(' · ');
  const prefix = warning ? warning + ' — ' : '';
  const source = [
    council,
    code==='E09000010' && collections.some(c=>c.notes?.endsWith(' · Binable'))
      ? 'Partial Enfield dates via Binable. Food, garden and festive dates excluded.' :
    code==='E09000010' && collections.some(c=>c.dateSource==='calendar' || c.usualDate)
      ? 'Partial MY BIN.DAY postcode and house number check. Holiday moves follow the Enfield timetable. Later food visits and garden waste are excluded.' :
    code==='W06000011' && collections.some(c=>c.dateSource==='calendar')
      ? 'Bag weeks matched a MY BIN.DAY postcode and house number check. Food dates from January are weekly estimates.' :
    wightMatch ? 'Rubbish and recycling matched a MY BIN.DAY address check. Weekly food dates are estimated.' : dateNotice(code),
    code==='E09000030' && collections[0]?.notes?.match(/^\d\d:\d\d–\d\d:\d\d and \d\d:\d\d–\d\d:\d\d$/)?.[0],
    stale && 'The latest council check failed. Dates may have changed.',
    siteUrl,
  ].filter(Boolean).join(' ');

  const seed = createHash('sha256').update(uidSeed).digest('hex').slice(0, 16);
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Bin days//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Bin days',
    'X-WR-TIMEZONE:Europe/London',
    'REFRESH-INTERVAL;VALUE=DURATION:PT12H',
    'X-PUBLISHED-TTL:PT12H',
  ];

  for (const [day, bins] of [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const start = day.replace(/-/g, '');
    const end = nextDay(day).replace(/-/g, '');
    const summary = `${prefix}Bins: ${bins.join(', ')}`;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${start}-${seed}@bins`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${start}`,
      `DTEND;VALUE=DATE:${end}`,
      `SUMMARY:${escapeText(summary)}`,
      `DESCRIPTION:${escapeText(`${bins.join(', ')}. ${residentCode(code)?residentDeadline(code):(code==='S12000048'||code==='E08000023')?'Put bins out by 7:30am.':code==='E09000033'?'':code==='N09000005'?'Put bins out by 7am.':code==='E09000001'?(collections[0]?.notes??''):code==='E09000013'?'Put waste out after 9pm the night before and before 6am.':(code==='E09000010'||code==='E08000028')?'Put bins out by 5:30am.':['E07000225','E07000181','E07000045','W06000011','S12000036','E06000066','E07000040','E07000134'].includes(code)?'Put bins out by 6am.':['E07000145','E08000030','E07000086','E06000017','E08000031','E07000193','E06000024','E08000010'].includes(code)?'Put bins out by 6:30am.':code==='E06000053'?'Put waste and recycling out by 8:30am.':'Most councils ask for bins out by 7am.'} ${source}`)}`,
      `URL:${siteUrl}`,
      'TRANSP:TRANSPARENT',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'TRIGGER:-PT5H',
      `DESCRIPTION:${escapeText(`${prefix}${code==='E09000033'?'Check tomorrow’s collection times':'Bins out tonight'}: ${bins.join(', ')}`)}`,
      'END:VALARM',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

function nextDay(key: string): string {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export function escapeText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** Folds a content line at 75 octets, as RFC 5545 asks. */
export function fold(line: string): string {
  const bytes = Buffer.from(line, 'utf8');
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let size = 0;
  const limit = () => (parts.length === 0 ? 75 : 74);
  for (const ch of line) {
    const n = Buffer.byteLength(ch, 'utf8');
    if (size + n > limit()) {
      parts.push(current);
      current = '';
      size = 0;
    }
    current += ch;
    size += n;
  }
  parts.push(current);
  return parts.join('\r\n ');
}
