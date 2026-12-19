/**
 * Rotherham Metropolitan Borough Council bin day adapter.
 * GSS: E08000018
 *
 * Imactivate shared bins API at bins.azurewebsites.net:
 *   1. /api/getaddress?postcode={pc}&localauthority=Rotherham
 *      → [{ PremiseID, Address1, Street, ... }]   (PremiseID stored as uprn)
 *   2. /api/getcollections?premisesid={id}&localauthority=Rotherham
 *      → [{ PremiseID, BinType, CollectionDate }] (already YYYY-MM-DD)
 */

import type { BinAddress, BinCollection } from '../types';
import { jsonApiAdapter } from '../factories/json-api';
import { collectionDateKey, londonDateKey } from '../collection-time';
import { z } from 'zod';

export const GSS_CODE = 'E08000018';

const BINS_API = 'https://bins.azurewebsites.net/api';

// https://www.rotherham.gov.uk/rubbish-recycling/goes-bin/2 (pages 2–5)
const key = {
  LocalAuthority: z.literal('Rotherham'),
  PremiseID: z.union([z.number().int(), z.string()]).transform(String).pipe(z.string().regex(/^[1-9]\d{0,11}$/)),
};
const line = z.string().trim().max(120).nullish();
const homes = z.array(z.object({...key, Address1: line, Address2: line, Street: line,
  Locality: line, Town: line, Postcode: z.string()}));
const visits = z.array(z.object({...key, CollectionDate: z.string(), BinType: z.string()}));

export function rotherhamChoices(json: unknown, postcode: string): BinAddress[] {
  const compact = (s: string) => s.replace(/\s/g,'').toUpperCase();
  const choices = homes.parse(json).flatMap(a => {
    if (compact(a.Postcode) !== compact(postcode)) return [];
    const building = [a.Address1,a.Address2].filter(Boolean).join(', ');
    if (!building || !a.Street) return [];
    const display = [building+' '+a.Street,a.Locality,a.Town,postcode].filter(Boolean).join(', ');
    return [{uprn:a.PremiseID,display,postcode}];
  });
  const unique = new Map(choices.map(a => [a.uprn+'|'+a.display,a]));
  const ids = new Set<string>(), labels = new Set<string>(), ambiguous = new Set<string>();
  for (const a of unique.values()) {
    const label = compact(a.display);
    if (ids.has(a.uprn)) ambiguous.add(a.uprn);
    if (labels.has(label)) ambiguous.add(label);
    ids.add(a.uprn);
    labels.add(label);
  }
  return [...unique.values()].filter(a => !ambiguous.has(a.uprn) && !ambiguous.has(compact(a.display)));
}

const services = new Map<string,[BinCollection['bin_type'],string,string]>([
  ['PINK BIN',['general','unknown','Pink lid · General waste']],
  ['GREEN BIN',['recycling','green','Green bin · Paper and card']],
  ['BLACK BIN',['recycling','black','Black bin · Glass, cans, plastics and cartons']],
  ['BROWN BIN',['garden','brown','Brown bin · Garden waste (subscribers)']],
]);

export function rotherhamVisits(json: unknown, id: string, today = londonDateKey(new Date())) {
  const out = new Map<string,BinCollection>();
  for (const row of visits.parse(json)) {
    const date = row.CollectionDate;
    if (row.PremiseID !== id || collectionDateKey(date) !== date) throw new Error('Unexpected Rotherham calendar');
    const service = services.get(row.BinType.trim().toUpperCase());
    if (!service || date < today) continue;
    const [bin_type,colour,notes] = service;
    out.set(date+notes,{date,bin_type,colour,notes,dateSource:'council',frequency:'unknown'});
  }
  return [...out.values()].sort((a,b) => a.date.localeCompare(b.date));
}

export const rotherhamAdapter = jsonApiAdapter({
  gss_code: GSS_CODE,
  addressUrl: postcode => `${BINS_API}/getaddress?postcode=${encodeURIComponent(postcode)}&localauthority=Rotherham`,
  parseAddresses: rotherhamChoices,
  collectionUrl: address => `${BINS_API}/getcollections?premisesid=${encodeURIComponent(address.uprn)}&localauthority=Rotherham`,
  parseCollections: (json,address) => rotherhamVisits(json,address.uprn),
  requestInit: { headers: { 'Accept': 'application/json' } },
});

export { GSS_CODE as ROTHERHAM_GSS_CODE };
