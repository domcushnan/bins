import type { BinCollection } from './types';

// Actual day -> normal day, only to identify the interval between services.
// https://www.havering.gov.uk/Christmaswaste
// The live feed has already shifted the visits. Never shift them again.
const normalDay: Record<string,string> = {
  '2026-12-29':'2026-12-25', '2026-12-30':'2026-12-28', '2026-12-31':'2026-12-29',
  '2027-01-02':'2026-12-30', '2027-01-04':'2026-12-31', '2027-01-05':'2027-01-01',
  '2027-01-06':'2027-01-04', '2027-01-07':'2027-01-05', '2027-01-08':'2027-01-06',
  '2027-01-09':'2027-01-07', '2027-01-11':'2027-01-08', '2027-01-12':'2027-01-11',
  '2027-01-13':'2027-01-12', '2027-01-14':'2027-01-13', '2027-01-15':'2027-01-14',
  '2027-01-16':'2027-01-15',
};

export function haveringRounds(rows: BinCollection[]): BinCollection[] {
  const dates = new Map<string,Set<string>>();
  for (const row of rows) {
    if (row.bin_type !== 'general' && row.bin_type !== 'recycling') continue;
    const days = dates.get(row.bin_type) ?? new Set<string>();
    days.add(normalDay[row.date] ?? row.date);
    dates.set(row.bin_type, days);
  }
  const frequency = new Map<string,BinCollection['frequency']>();
  for (const [type, days] of dates) {
    const sorted = [...days].sort();
    const gaps = new Set(sorted.slice(1).map((d,i) => (Date.parse(d)-Date.parse(sorted[i]))/86400000));
    frequency.set(type, gaps.size !== 1 ? 'unknown' :
      gaps.has(7) ? 'weekly' : gaps.has(14) ? 'fortnightly' : 'unknown');
  }
  // Correct the old blue recycling swatch on read, including cached rows.
  // https://www.havering.gov.uk/rubbish-recycling/recycling-collections-orange-sacks
  return rows.map(row => ({
    ...row,
    colour:row.bin_type==='recycling' && row.colour==='blue'?'orange':row.colour,
    frequency:frequency.get(row.bin_type) ?? row.frequency,
  }));
}
