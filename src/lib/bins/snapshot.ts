import { z } from 'zod';
import { collectionDateKey, londonDateKey, MAX_STALE_FALLBACK_MS } from './collection-time';
import type { BinCollection, BinSchedule } from './types';

// South Tyneside uses a prefixed address code. Newry uses a local label
// fingerprint. A printed calendar reference is never a property.
const id = z.string().regex(/^(?:\d{1,12}|[A-Za-z]\d{12}|nmd-[a-f0-9]{32})$/);
export function validStoredId(code:string,value:unknown){
  if (code==='N09000010')return typeof value==='string' && /^nmd-[a-f0-9]{32}$/.test(value);
  return typeof value==='string' && (/^\d{1,12}$/.test(value) ||
    (code==='E08000023' && /^[A-Za-z]\d{12}$/.test(value)));
}
const label = z.string().trim().min(1).max(300);
const event = z.object({
  date: z.string().length(10).refine(d => collectionDateKey(d) === d),
  bin_type: z.enum(['general','recycling','garden','food','glass','clinical','other']),
  colour: z.string().max(40),
  frequency: z.enum(['weekly','fortnightly','three-weekly','four-weekly','monthly','unknown']),
  dateSource: z.enum(['council','calendar','estimate','holiday']).optional(),
  notes: z.string().max(300).optional(),
});
export const property = z.object({
  uprn: id, display: label, checked: z.iso.datetime(),
  changed: z.iso.datetime(), collections: z.array(event).min(1).max(1000),
});
export type StoredProperty = z.infer<typeof property>;
export const snapshot = z.object({
  version: z.literal(1), council: label, gss_code: z.string().regex(/^[ENSW]\d{8}$/),
  postcode: z.string().regex(/^[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}$/),
  properties: z.array(property).min(1).max(1000),
}).refine(s => s.properties.every(p=>validStoredId(s.gss_code,p.uprn))).refine(s => new Set(s.properties.map(p=>p.uprn)).size === s.properties.length);
export type Snapshot = z.infer<typeof snapshot>;

export function updateProperty(old: StoredProperty | undefined, address: {uprn:string;display:string},
  events: BinCollection[], now: Date) {
  if (old && old.uprn !== address.uprn) throw new Error('Property changed');
  const today = londonDateKey(now);
  const key = (v:BinCollection) => JSON.stringify([v.date,v.bin_type,v.colour,v.frequency,v.dateSource,v.notes ?? '']);
  const upcoming = (dates: BinCollection[]) => new Map(dates.filter(v=>v.date>=today).map(v=>[key(v),v]));
  const next = upcoming(events.map(e=>event.parse(e)));
  const prev = upcoming(old?.collections ?? []);
  if (!next.size) throw new Error('No upcoming dates');
  const added = [...next.keys()].filter(k=>!prev.has(k)).length;
  const removed = [...prev.keys()].filter(k=>!next.has(k)).length;
  const changed = !old || !!added || !!removed || address.display !== old.display;
  const checked = now.toISOString();
  const row = property.parse({ ...address, checked, changed:changed ? checked : old.changed,
    collections: [...next.values()].sort((a,b)=>a.date.localeCompare(b.date) || a.bin_type.localeCompare(b.bin_type)) });
  return { row, changed, added, removed };
}

export function fromSnapshot(s: Snapshot, uprn: string, now = new Date()): BinSchedule | null {
  const p = s.properties.find(x=>x.uprn===uprn);
  if (!p) return null;
  const checked = Date.parse(p.checked);
  const age = now.getTime() - checked;
  const collections = p.collections.filter(e=>e.date>=londonDateKey(now));
  if (age < -300000 || age > MAX_STALE_FALLBACK_MS || !collections.length) return null;
  return { council:s.council, gss_code:s.gss_code, postcode:s.postcode, address:p.display,
    uprn, collections, cached_at:p.checked, expires_at:new Date(checked + 86400000).toISOString(),
    stale:age>86400000, stored:true };
}
