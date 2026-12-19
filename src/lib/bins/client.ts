/**
 * Browser-side calls for the /bins page, kept out of the component so the
 * flow (addresses → schedule) and its error wording can be tested without a DOM.
 */

import {weekdayCalendar} from './weekday-codes';
import type { BinAddress, BinSchedule, BinsErrorCode } from './types';

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface FriendlyError {
  paused?: boolean;
  connectionFailed?: true;
  linkOnly?: true;
  noSharedDates?:true;
  missingDates?: boolean;
  providerUnavailable?: boolean;
  title: string;
  detail: string;
}

export type AddressLookup =
  | { kind: 'unsupported'; councilName: string }
  | { kind: 'addresses'; suggestions?:string[]; gssCode: string; councilName: string; addresses: BinAddress[]; stored?:boolean }
  | { kind: 'no-addresses'; suggestions?:string[]; councilName: string }
  | { kind: 'error'; error: FriendlyError };

export type ScheduleLookup =
  | { kind: 'schedule'; schedule: BinSchedule; printed?:import('./bolsover').PrintedCalendars }
  | { kind: 'error'; error: FriendlyError };

const MESSAGES: Record<BinsErrorCode, FriendlyError> = {
  invalid_request: {
    title: 'Something went wrong.',
    detail: 'The request was incomplete. Please start a new search.',
  },
  invalid_postcode: {
    title: 'That doesn’t look like a UK postcode.',
    detail: 'Check it and try again, for example SW1A 1AA.',
  },
  postcode_not_found: {
    title: 'We couldn’t find that postcode.',
    detail: 'It may be new or mistyped. Check it and try again.',
  },
  postcode_lookup_unavailable: {
    title: 'We couldn’t check that postcode just now.',
    detail: 'The postcode service didn’t answer. Please try again in a few minutes.',
  },
  database_error: {
    title: 'Our side is having a moment.',
    detail: 'Please try again in a few minutes.',
  },
  address_lookup_failed: {
    title: 'The council’s address service didn’t answer.',
    detail: 'This is usually temporary. Please try again shortly.',
  },
  council_unsupported: {
    title: 'This council isn’t supported yet.',
    detail: 'We’re adding more councils soon.',
  },
  no_adapter: {
    title: 'This council isn’t supported yet.',
    detail: 'We’re adding more councils soon.',
  },
  adapter_failed: {
    title: 'The council’s collection service didn’t answer.',
    detail:
      'We have no recent copy of your schedule to fall back on. Please try again shortly, or check your council’s website.',
  },
  not_synced: {
    title: 'No current stored dates for this property.',
    detail: 'This area uses scheduled updates. Try again after the next refresh.',
  },
  map_handoff: {
    linkOnly: true,
    title: 'No dates supplied for this home.',
    detail: 'UK Bin Day returned a link without a collection schedule. We can’t confirm your dates from that response.',
    missingDates: true,
  },
  map_no_dates: {
    missingDates: true,
    title: 'No dates confirmed for this home.',
    detail: 'Check your postcode and selection. If your home is missing, don’t choose a neighbour.',
  },
  map_unavailable: {
    providerUnavailable: true,
    title: 'We couldn’t check this calendar.',
    detail: 'UK Bin Day is temporarily unavailable or the calendar is out of date. Please try again later.',
  },
  empty_schedule: {
    title: 'No upcoming collections found for this address.',
    detail:
      'The council returned no dates. That can mean no collections are booked, or a problem at the council’s end. Check your council’s website to be sure.',
  },
};

const FALLBACK: FriendlyError = {
  title: 'Something went wrong.',
  detail: 'Please try again in a few minutes.',
};

export function friendlyError(code: unknown): FriendlyError {
  return typeof code === 'string' && code in MESSAGES ? MESSAGES[code as BinsErrorCode] : FALLBACK;
}

export async function findAddresses(postcode: string, fetchImpl: FetchLike = fetch, detail?: string, onCouncil?: (code: string) => void, propertyMap?:boolean, preferSuggestions?:boolean): Promise<AddressLookup> {
  let res: Response;
  try {
    res = await fetchImpl('/api/bins/addresses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ postcode, detail, propertyMap, preferSuggestions }),
    });
  } catch {
    return { kind: 'error', error: { title: 'We couldn’t connect.', detail: 'Check your connection and try again.' } };
  }
  const data = (await res.json().catch(() => null)) as {
    code?: unknown;
    supported?: boolean;
    stored?: boolean;
    council_name?: string;
    gss_code?: string;
    addresses?: BinAddress[];
    suggestions?: string[];
  };
  if (data?.gss_code) onCouncil?.(data.gss_code);
  if (!res.ok || !data) return { kind: 'error', error: friendlyError(data?.code) };
  const councilName = data.council_name ?? 'This council';
  if (!data.supported) return { kind: 'unsupported', councilName };
  const addresses = data.addresses ?? [];
  if (addresses.length === 0) return { kind: 'no-addresses', ...(data.suggestions?.length?{suggestions:data.suggestions}:{}), councilName };
  return { kind: 'addresses', ...(data.suggestions?.length?{suggestions:data.suggestions}:{}), ...(data.stored===true?{stored:true}:{}), gssCode: data.gss_code ?? '', councilName, addresses };
}

// Preserve a provider pause across page reloads and server instances.
// Only a deadline is stored. Never persist the submitted address here.
const pauseKey='bins:binable:retry-at';
let pausedUntil=0;
export async function fetchBinable(body:object,fetchImpl:FetchLike=fetch){
  try{
    const saved=Number(sessionStorage.getItem(pauseKey));
    if(Number.isSafeInteger(saved))pausedUntil=Math.max(pausedUntil,saved);
  }catch{ /* Use the in-memory deadline when storage is unavailable. */ }
  const cacheOnly=pausedUntil>Date.now();
  const headers=new Headers({'Content-Type':'application/json'});
  if(cacheOnly)headers.set('X-Bins-Cache-Only','1');
  const response=await fetchImpl('/api/bins/binable',{method:'POST',headers,body:JSON.stringify(body)});
  if(response.status===429){
    const seconds=Number(response.headers.get('Retry-After'));
    const deadline=Date.now()+seconds*1000;
    if(seconds>0 && Number.isSafeInteger(deadline) && deadline>pausedUntil){
      pausedUntil=deadline;
      try{sessionStorage.setItem(pauseKey,String(deadline));}catch{ /* In-memory only. */ }
    }
  }
  if(cacheOnly && response.status===504){
    const remaining=Math.max(1,Math.ceil((pausedUntil-Date.now())/1000));
    return new Response(null,{status:429,headers:{'Retry-After':String(remaining)}});
  }
  return response;
}

export function pauseNotice(res:Response){
  const seconds=Number(res.headers.get('Retry-After'));
  return Number.isFinite(seconds)&&seconds>0
    ? 'Lookups paused. Try again in '+Math.ceil(seconds/60)+' min or later.'
    : 'Lookups paused. Please try again later.';
}

// Gateway failures do not tell us whether the selected home still has dates.
// Never treat an explicit no-match response as an outage.
export function calendarOutage(status:number){
  return status===502 || status===503 || status===504;
}

export async function fetchSchedule(
  gssCode: string,
  address: BinAddress,
  fetchImpl: FetchLike = fetch,
  includeCalendar = false,
  zone?:BinSchedule['bolsoverCalendar'],
): Promise<ScheduleLookup> {
  let res: Response;
  try {
    res = await fetchImpl('/api/bins/schedule', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gss_code: gssCode,
        uprn: address.uprn,
        postcode: address.postcode,
        address: address.display,
        ...(gssCode==='E07000033' && zone?{zone}:{}),
        ...(includeCalendar && (weekdayCalendar(gssCode)||gssCode==='E08000009'||gssCode==='E09000017')?{includeCalendar:true}:{}),
      }),
    });
  } catch {
    return { kind: 'error', error: { connectionFailed:true,title: 'We couldn’t connect.', detail: 'Check your connection and try again.' } };
  }
  if (!res.ok) {
    const body=(await res.json().catch(()=>null)) as {code?:unknown}|null;
    const error=friendlyError(body?.code);
    if(calendarOutage(res.status) && address.uprn.startsWith('pm-') &&
      (!body?.code || body.code==='postcode_lookup_unavailable' || body.code==='map_unavailable')){
      return {kind:'error',error:{...error,connectionFailed:true}};
    }
    if(res.status===429 && body?.code==='map_unavailable'){
      return {kind:'error',error:{...error,paused:true,detail:pauseNotice(res)}};
    }
    if(gssCode==='E07000033' && zone==='shared' && body?.code==='map_no_dates'){
      return {kind:'error',error:{noSharedDates:true,title:'No shared holiday dates available',
        detail:'We couldn’t match any remaining shared dates for this home. If you have your printed calendar, choose A or B.'}};
    }
    if(gssCode==='E09000016' && body?.code==='empty_schedule'){
      return {kind:'error',error:{...error,
        detail:'Havering returned no dates for this selection. If your flat or house is listed separately, select that exact address. Another home may have different collections.'}};
    }
    return {kind:'error',error};
  }
  const reply = await res.json().catch(() => null);
  // Keep alternative calendars outside the selected schedule, including
  // when saving, sharing or exporting the common holiday visits.
  const {printed,...schedule}=reply??{};
  if (!Array.isArray(schedule?.collections)) return { kind: 'error', error: FALLBACK };
  if(gssCode==='E07000033' && zone==='shared' && printed)
    return {kind:'schedule',schedule,printed};
  return { kind: 'schedule', schedule };
}
