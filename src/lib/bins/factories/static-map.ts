/**
 * Static-map factory.
 *
 * For councils with no per-address API and no PDFs, where collections are
 * publicly stated as "Area X collects on Day Y". We hold a static area
 * table and synthesise the next occurrence of the named weekday for each
 * bin stream the council collects.
 *
 * Used by Orkney (27 named areas across mainland + islands).
 */

import type { BinAdapter } from '../adapters/base';
import type { BinAddress, BinCollection } from '../types';

export interface StaticArea<TStream extends string = string> {
  /** Stable per-area key (e.g. council's web ID). */
  id: string;
  /** Human-readable name shown in lookupAddresses. */
  name: string;
  /** Day-of-week (Monday-Sunday) when collections happen. */
  day: string;
  /** Optional matcher: substrings of postcodes.io locality/ward fields. */
  roads?: readonly string[];
  /** Per-stream override of day, if some streams diverge. Defaults to `day`. */
  streamDays?: Partial<Record<TStream, string>>;
}

export interface StaticMapStream<TStream extends string> {
  key: TStream;
  bin_type: BinCollection['bin_type'];
  colour: string;
  frequency: BinCollection['frequency'];
  /** Note suffix appended to the synthesised collection entry. */
  noteSuffix?: string;
}

export interface StaticMapAdapterConfig<TStream extends string = string> {
  gss_code: string;
  /** All known areas — order matters for the "return all if unmatched" fallback. */
  areas: ReadonlyArray<StaticArea<TStream>>;
  /** Streams collected on the area's day (or its per-stream override day). */
  streams: ReadonlyArray<StaticMapStream<TStream>>;

  /**
   * Optional postcode → locality hint resolver. If omitted, returns all
   * areas so the user can pick. Typically uses postcodes.io.
   */
  resolveLocality?: (postcode: string) => Promise<string>;

  /** Display formatter. Defaults to "{name} — collection day: {day}". */
  formatDisplay?: (area: StaticArea<TStream>) => string;

  /** Note formatter per stream. Defaults to area name + day + suffix. */
  formatNotes?: (area: StaticArea<TStream>, stream: StaticMapStream<TStream>) => string;
}

const DAY_INDEX: Record<string, number> = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3,
  thursday: 4, friday: 5, saturday: 6,
};

function nextWeekday(name: string): string {
  const target = DAY_INDEX[name.toLowerCase()];
  if (target === undefined) return new Date().toISOString().slice(0, 10);
  const now = new Date();
  const diff = (target - now.getDay() + 7) % 7 || 7;
  const next = new Date(now);
  next.setDate(now.getDate() + diff);
  return next.toISOString().slice(0, 10);
}

export function staticMapAdapter<TStream extends string>(
  config: StaticMapAdapterConfig<TStream>,
): BinAdapter {
  const formatDisplay =
    config.formatDisplay ??
    ((area: StaticArea<TStream>) => `${area.name} — collection day: ${area.day}`);

  const formatNotes =
    config.formatNotes ??
    ((area: StaticArea<TStream>, stream: StaticMapStream<TStream>) =>
      `${area.name} — ${area.day} collection${stream.noteSuffix ? `. ${stream.noteSuffix}` : ''}`);

  function findArea(locality: string): StaticArea<TStream> | undefined {
    const norm = locality.toLowerCase().trim();
    for (const area of config.areas) {
      for (const road of area.roads ?? []) {
        if (norm === road || norm.includes(road) || road.includes(norm)) return area;
      }
    }
    return undefined;
  }

  return {
    async lookupAddresses(postcode: string): Promise<BinAddress[]> {
      const clean = postcode.replace(/\s+/g, '').toUpperCase();

      const locality = config.resolveLocality
        ? await config.resolveLocality(clean).catch(() => '')
        : '';

      if (locality) {
        const area = findArea(locality);
        if (area) {
          return [{ uprn: area.id, display: formatDisplay(area), postcode: clean }];
        }
      }

      return config.areas.map(area => ({
        uprn: area.id,
        display: formatDisplay(area),
        postcode: clean,
      }));
    },

    async getCollections(address: BinAddress): Promise<BinCollection[]> {
      const area = config.areas.find(a => a.id === address.uprn);
      if (!area) return [];

      const out: BinCollection[] = [];
      for (const stream of config.streams) {
        const day = area.streamDays?.[stream.key] ?? area.day;
        out.push({
          bin_type: stream.bin_type,
          date: nextWeekday(day),
          colour: stream.colour,
          frequency: stream.frequency,
          notes: formatNotes(area, stream),
        });
      }
      return out;
    },
  };
}
