import { createHash } from 'node:crypto';
import type { BinCollection } from '@/lib/bins/types';

const LABEL: Record<string, string> = {
  general: 'General waste',
  recycling: 'Recycling',
  garden: 'Garden waste',
  food: 'Food waste',
  glass: 'Glass',
  clinical: 'Clinical waste',
  other: 'Other',
};

export interface CalendarInput {
  council: string;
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
export function buildCalendar({ council, collections, uidSeed, siteUrl, now = new Date() }: CalendarInput): string {
  const byDay = new Map<string, string[]>();
  for (const c of collections) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c.date)) continue;
    const list = byDay.get(c.date) ?? [];
    const label = LABEL[c.bin_type] ?? c.bin_type;
    if (!list.includes(label)) list.push(label);
    byDay.set(c.date, list);
  }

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
    const summary = `Bins: ${bins.join(', ')}`;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${start}-${seed}@bins`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${start}`,
      `DTEND;VALUE=DATE:${end}`,
      `SUMMARY:${escapeText(summary)}`,
      `DESCRIPTION:${escapeText(`${bins.join(', ')}. Most councils ask for bins out by 7am. Dates from ${council}, checked by ${siteUrl}`)}`,
      `URL:${siteUrl}`,
      'TRANSP:TRANSPARENT',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'TRIGGER:-PT5H',
      `DESCRIPTION:${escapeText(`Bins out tonight: ${bins.join(', ')}`)}`,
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
