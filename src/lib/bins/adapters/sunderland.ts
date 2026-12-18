// The city's standalone waste dashboard offers anonymous premises selection.
// The general council website uses a different checker.
import { DashboardSession, embeddedArray, tokenOf } from './peak-dashboard';
import { dedupeCollections, normalisePostcode } from '../parsing';
import { londonDateKey } from '../collection-time';
import { checkRateLimit } from '../rate-limit';
import type { BinAddress, BinCollection } from '../types';
import type { BinAdapter } from './base';

export const SUNDERLAND_GSS_CODE = 'E08000024';
const origin = 'https://wasteandrecycling.sunderland.gov.uk';
const prefix = 'sun-';

export function sunderlandChoices(html:string, postcode:string):BinAddress[] {
  const rows = embeddedArray(html, 'ejs.dropdowns.DropDownList', 'debounceDelay');
  if (!rows) throw new Error('No premises list');
  const choices = new Map<string,BinAddress>();
  for (const raw of rows) {
    const row = raw as Record<string,unknown>;
    if (!row || typeof row.PostCode!=='string' || normalisePostcode(row.PostCode)!==postcode ||
        typeof row.Premises!=='string' || !/^\d{5,12}$/.test(String(row.UPRN))) continue;
    const uprn = prefix+row.UPRN;
    const display = row.Premises.trim().replace(/\s+/g,' ');
    if (display && display.length<=300) choices.set(uprn,{uprn,display,postcode});
  }
  return [...choices.values()];
}

export function sunderlandDates(html:string, id:string, now=new Date()):BinCollection[] {
  const jobs = embeddedArray(html, 'ejs.schedule.Schedule', 'minimumEventDuration');
  if (!jobs) throw new Error('Missing calendar');
  const today = londonDateKey(now);
  const rows:BinCollection[] = [];
  for (const raw of jobs) {
    const job = raw as Record<string,unknown>;
    if (!job || job.AppointmentType!=='Job' || job.Status!=='Not Started' ||
        String(job.UPRN)!==id || typeof job.StartTime!=='string') continue;
    const date = /^(\d{4}-\d\d-\d\d)T/.exec(job.StartTime)?.[1];
    if (!date || date<today || !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0,10)!==date) continue;
    const visit = {date, dateSource:'council', frequency:'unknown'} as const;
    if (job.Subject==='Mixed Recycling') rows.push({...visit,bin_type:'recycling',colour:'blue',notes:'Blue bin · Recycling'});
    if (job.Subject==='General Waste') rows.push({...visit,bin_type:'general',colour:'green',notes:'Green bin · Household waste'});
  }
  return dedupeCollections(rows).sort((a,b)=>a.date.localeCompare(b.date));
}

async function search(postcode:string) {
  if (!checkRateLimit('sunderland-dashboard',15,60000).allowed) throw new Error('Busy');
  const session = new DashboardSession(origin,'Sunderland');
  const first = tokenOf(await session.get('/PublicDashboard'));
  if (!first) throw new Error('Missing form');
  const page = await session.post('SearchPostcode',{SelectedPostcode:postcode,__RequestVerificationToken:first});
  const token = tokenOf(page);
  if (!token) throw new Error('Missing selection form');
  return {session, token, choices:sunderlandChoices(page,postcode)};
}

// A postcode session can serve one selection only. A cold instance revalidates
// against a new list. Never share a session between two property submissions.
type Search = Awaited<ReturnType<typeof search>>;
const pending = new Map<string,{expires:number, value:Promise<Search>}>();
async function premises(postcode:string, consume:boolean) {
  const cached = pending.get(postcode);
  if (consume) pending.delete(postcode);
  if (cached && cached.expires>Date.now()) return cached.value;
  const value = search(postcode);
  if (!consume) {
    if (pending.size>=32) pending.delete(pending.keys().next().value!);
    pending.set(postcode,{expires:Date.now()+120000,value});
    setTimeout(()=>{
      if (pending.get(postcode)?.value===value) pending.delete(postcode);
    },120000).unref();
  }
  try {return await value;}
  catch(error) {
    if(pending.get(postcode)?.value===value) pending.delete(postcode);
    throw error;
  }
}

async function select(postcode:string,uprn:string) {
  const {choices,session,token} = await premises(postcode,true);
  const choice = choices.find(row=>row.uprn===uprn);
  if (!choice) return null;
  const id = uprn.slice(prefix.length);
  const page = await session.post('SelectPrem',{
    SelectedPostcode:postcode,SelectedPremises:id,__RequestVerificationToken:token,
  });
  const collections = sunderlandDates(page,id);
  const now = Date.now();
  return {address:choice.display, collections, cached_at:new Date(now).toISOString(),
    expires_at:new Date(now+3600000).toISOString()};
}

const calendars = new Map<string,{expires:number,value:ReturnType<typeof select>}>();
export async function sunderlandSelection(pc:string,uprn:string) {
  if (!/^sun-\d{5,12}$/.test(uprn)) return null;
  const postcode = normalisePostcode(pc);
  const key = [postcode,uprn,londonDateKey(new Date())].join('/');
  const hit = calendars.get(key);
  if (hit && hit.expires>Date.now()) return hit.value;
  const value = select(postcode,uprn);
  if (calendars.size>=128) calendars.delete(calendars.keys().next().value!);
  calendars.set(key,{expires:Date.now()+3600000,value});
  try {
    const result = await value;
    if (!result?.collections.length) calendars.delete(key);
    return result;
  } catch(error) {
    calendars.delete(key);
    throw error;
  }
}

export const sunderlandAdapter:BinAdapter = {
  async lookupAddresses(pc) {return (await premises(normalisePostcode(pc),false)).choices;},
  lookupSelection:sunderlandSelection,
  async getCollections(row) {return (await sunderlandSelection(row.postcode,row.uprn))?.collections ?? [];},
};
