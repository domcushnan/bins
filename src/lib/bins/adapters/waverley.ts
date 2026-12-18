import { parseLancasterCollections, residentPortal } from './lancaster';

// Waverley's Whitespace portal lists individual visits, including holiday
// changes. No recurring interval or bin colour is given in this panel.
export function waverleyDates(html: string, now = new Date()) {
  const dates = parseLancasterCollections(html, now);
  if (!dates) return null;
  return dates.map(event => ({
    ...event, dateSource: 'council' as const, frequency: 'unknown' as const, colour: 'unknown',
  }));
}

export const waverleyAdapter = residentPortal('https://wav-wrp.whitespacews.com/', waverleyDates);
