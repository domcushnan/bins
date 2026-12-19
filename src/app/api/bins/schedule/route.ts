import {rememberDirectory,directoryDeadline,timedOut,timeoutSource,matchedSchedule} from '@/lib/bins/directory-timeout';
import {independentPicker} from '@/lib/bins/map-codes';
import {withStandardContainers,powysPolicy} from '@/lib/bins/containers';
import {MapHandoff,MapPause} from '@/lib/bins/map-handoff';
import {weekdayCalendar} from '@/lib/bins/weekday-codes';
import {withWeekdayCalendar} from '@/lib/bins/weekday-calendar';
import {requiresStreet,numberedArea} from '@/lib/bins/map-codes';
import {allowsMap,isMapArea,type MapArea} from '@/lib/bins/map-areas';
import {residentAdapter} from '@/lib/bins/adapters/alternating-rounds';
import {residentCode} from '@/lib/bins/resident-rounds';
import { norwichMap, jointService, jointSchedule } from '@/lib/bins/shared-service';
import {localCalendar} from '@/lib/bins/local-calendars';
import { storedOnly } from '@/lib/bins/stored-only';
import { readSnapshot } from '@/lib/bins/stored-reader';
import { fromSnapshot } from '@/lib/bins/snapshot';
import { NextRequest, NextResponse } from 'next/server';
import { localLookup } from '@/lib/bins/local';
import { lookupPostcode } from '@/lib/bins/postcodes';
import { getAdapter } from '@/lib/bins/registry';
import { hasDebugToken } from '@/lib/bins/debug-token';
import { binsDb } from '@/lib/bins/db';
import { recordAdapterFailure, recordAdapterSuccess } from '@/lib/bins/adapter-health';
import {bolsoverChoiceEnd} from '@/lib/bins/bolsover';
import { londonDateKey, scheduleDates, cacheTtlMs, canServeStale, isCacheFresh, obsoleteSchedule } from '@/lib/bins/collection-time';
import type {
  BinCouncil,
  BinCacheRow,
  BinSchedule,
  BinsErrorCode,
  BinsErrorResponse,
} from '@/lib/bins/types';

function scheduleResponse<T extends Pick<BinSchedule,'gss_code'|'collections'>>(schedule:T,init?:ResponseInit){
  return NextResponse.json(withStandardContainers(schedule),init);
}

function fail(error: string, code: BinsErrorCode, status: number) {
  return NextResponse.json<BinsErrorResponse>({ error, code }, { status });
}

// Rebuild the offered choices before contacting the independent provider.
// Neither a client-supplied reference nor a label proves a postcode match.
async function mapSchedule(gss_code:MapArea,postcode:string,uprn:string,address:string,zone:unknown){
  const place=await lookupPostcode(postcode);
  if(place.status==='unavailable')return fail('Postcode lookup unavailable','postcode_lookup_unavailable',502);
  if(place.status!=='found'||place.match.gss_code!==gss_code) return fail('Invalid postcode','invalid_postcode',400);
  const {mapPoints}=await import('@/lib/bins/powys-map');
  const choice=(await mapPoints(place.match)).find(o=>o.uprn===uprn);
  if(numberedArea(gss_code) && choice?.display!==address)return fail('Choose a listed address','invalid_request',400);
  if(!choice) return fail('Choose a property on the map','invalid_request',400);
  try{
    if(gss_code==='E07000064'){
      const saved=(await import('@/lib/bins/rother-checked')).rotherChecked(choice);
      if(saved)return scheduleResponse({gss_code,uprn,council:place.match.council_name,
        address:choice.display,postcode:choice.postcode,...saved},{headers:{'Cache-Control':'private, no-store'}});
    }
    const {mapLookup}=await import('@/lib/bins/uk-bin-day');
    const [number,...parts]=choice.display.split(',')[0].split(' ');
    const bolsoverCalendar=gss_code==='E07000033' && (zone==='A'||zone==='B'||zone==='shared')?zone:undefined;
    if(gss_code==='E07000033' && !bolsoverCalendar && londonDateKey(new Date())<=bolsoverChoiceEnd)
      return fail('Choose Calendar A, B or shared holiday dates','invalid_request',400);
    const entry=await mapLookup(uprn.slice(3),choice.postcode,gss_code,
      numberedArea(gss_code)?number:undefined,requiresStreet(gss_code)?parts.join(' '):undefined,
      bolsoverCalendar);
    if(!entry?.collections.length) return fail('No calendar for this point','map_no_dates',404);
    return scheduleResponse({gss_code,uprn,council:place.match.council_name,address:choice.display,
      postcode:choice.postcode,...entry,bolsoverCalendar,
      ...(entry.printed && {printed:Object.fromEntries(Object.entries(entry.printed).map(
        ([letter,collections])=>[letter,withStandardContainers({gss_code,collections}).collections]))}),
      ...(gss_code==='W06000023'?{
        containerPolicy:powysPolicy,
      }:{}),
      ...(gss_code==='E07000136'?scheduleDates(gss_code,entry.collections):{})});
  }catch(error){
    if(error instanceof MapPause){
      const seconds=Math.max(1,Math.ceil((error.until-Date.now())/1000));
      return NextResponse.json({error:'Calendar lookups paused',code:'map_unavailable'},
        {status:429,headers:{'Cache-Control':'private, no-store','Retry-After':String(seconds)}});
    }
    if(error instanceof MapHandoff)return fail('No dates supplied','map_handoff',404);
    return fail('Calendar unavailable','map_unavailable',502);
  }
}

// GSS codes are one letter and eight digits (E06000001, W06000023, ...).
const GSS_CODE_RE = /^[A-Z]\d{8}$/;
// UPRNs are up to 12 digits, but some adapters use longer synthetic IDs.
const MAX_UPRN_LENGTH = 100;
const MAX_POSTCODE_LENGTH = 10;
const MAX_ADDRESS_LENGTH = 300;

// Playwright scraping can take 30-60s — bump Vercel function timeout
export const maxDuration = 60;

// POST /api/bins/schedule
// Body: { gss_code: string, uprn: string, postcode: string, address: string }
export async function POST(req: NextRequest) {
  let body: { zone?:unknown; includeCalendar?: unknown; gss_code?: unknown; uprn?: unknown; postcode?: unknown; address?: unknown };
  try {
    body = await req.json();
  } catch {
    return fail('Invalid JSON', 'invalid_request', 400);
  }

  const gss_code = typeof body.gss_code === 'string' ? body.gss_code.trim() : '';
  const uprn = typeof body.uprn === 'string' ? body.uprn.trim() : '';
  const postcode = typeof body.postcode === 'string' ? body.postcode.trim() : '';
  const address = typeof body.address === 'string' ? body.address.trim() : '';

  if (!gss_code || !uprn || !postcode || !address) {
    return fail('Missing required fields: gss_code, uprn, postcode, address', 'invalid_request', 400);
  }
  // Shape and size limits. These values become cache keys and are passed to
  // council scrapers, so oversized or malformed input is refused before either.
  if (
    !GSS_CODE_RE.test(gss_code) ||
    uprn.length > MAX_UPRN_LENGTH ||
    postcode.length > MAX_POSTCODE_LENGTH ||
    address.length > MAX_ADDRESS_LENGTH
  ) {
    return fail('Invalid gss_code, uprn, postcode or address', 'invalid_request', 400);
  }

  if (gss_code === 'N09000004' && !uprn.startsWith('week1/')) {
    return fail('Choose an area and weekday', 'invalid_request', 400);
  }
  if (gss_code === 'S12000013' && !/^\d{5,12}$/.test(uprn)) {
    return fail('Choose a property instead of an island group', 'invalid_request', 400);
  }
  if (storedOnly(gss_code, postcode)) {
    try {
      const saved = await readSnapshot(gss_code, postcode);
      const schedule = saved && fromSnapshot(saved, uprn);
      return schedule ? scheduleResponse(schedule) : fail('No current stored dates', 'not_synced', 404);
    } catch {
      return fail('Stored schedules unavailable', 'database_error', 503);
    }
  }
  const calendar=localCalendar(gss_code,uprn);
  if(calendar){
    const location=await lookupPostcode(postcode);
    if(location.status==='unavailable')return fail('Postcode lookup unavailable','postcode_lookup_unavailable',502);
    if(location.status!=='found'||location.match.gss_code!==gss_code)return fail('Invalid postcode','invalid_postcode',400);
    const now=new Date();
    const row=calendar(location.match.postcode,now).find(option=>option.choice.uprn===uprn);
    if(!row || (gss_code==='E08000035' && row.address!==address))return fail('Choose a current calendar','invalid_request',400);
    return scheduleResponse({gss_code,uprn,council:location.match.council_name,postcode:row.choice.postcode,
      address:row.address,collections:row.collections,southHamsCheck:row.southHamsCheck,
      cached_at:row.published?row.published+'T00:00:00.000Z':now.toISOString(),
      expires_at:new Date(now.getTime()+cacheTtlMs(row.collections,now)).toISOString()});
  }
  if(gss_code==='N09000004'){
    const {causewayCoastGlensAdapter,causewayDates}=await import('@/lib/bins/adapters/causeway-coast-glens');
    const choice=(await causewayCoastGlensAdapter.lookupAddresses(postcode)).find(a=>a.uprn===uprn);
    if(!choice)return fail('Choose an area and weekday','invalid_request',400);
    const location=await lookupPostcode(postcode);
    if(location.status==='unavailable')return fail('Postcode lookup unavailable','postcode_lookup_unavailable',502);
    if(location.status!=='found'||location.match.gss_code!==gss_code)return fail('Invalid postcode','invalid_postcode',400);
    const now=new Date();
    const collections=causewayDates(choice.uprn,now);
    if(!collections.length)return fail('No dates','empty_schedule',404);
    return scheduleResponse({gss_code,council:location.match.council_name,postcode:location.match.postcode,
      uprn:choice.uprn,address:choice.display,collections,cached_at:now.toISOString(),
      expires_at:new Date(now.getTime()+cacheTtlMs(collections,now)).toISOString()});
  }
  if (gss_code==='S12000021') {
    const location=await lookupPostcode(postcode);
    if(location.status!=='found'||location.match.gss_code!==gss_code) return fail('Invalid postcode','invalid_postcode',400);
    const {northOptions,asOf}=await import('@/lib/bins/north-ayrshire-open');
    const choice=northOptions(location.match).find(o=>o.address.uprn===uprn);
    if(!choice) return fail('Choose an available point','not_synced',404);
    return scheduleResponse({gss_code,council:location.match.council_name,postcode:choice.address.postcode,
      uprn,address:choice.address.display,collections:choice.collections,stored:true,
      northArea:choice.arran?'arran':'mainland-cumbrae',
      cached_at:new Date(asOf).toISOString(),expires_at:new Date(Date.parse(asOf)+7*86400000).toISOString()});
  }
  if (localLookup()) {
    const location = await lookupPostcode(postcode);
    const adapter = getAdapter(gss_code);
    if (location.status !== 'found' || location.match.gss_code !== gss_code || !adapter)
      return fail('Unsupported council', 'council_unsupported', 404);
    try {
      if (gss_code==='E07000098' && adapter.lookupSelection) {
        const result=await adapter.lookupSelection(location.match.postcode,uprn);
        if (!result?.collections.length) return fail('No dates','empty_schedule',404);
        const now=new Date().toISOString();
        return scheduleResponse({council:location.match.council_name,gss_code,uprn,postcode,
          ...result,cached_at:now,expires_at:now});
      }
      const collections = await adapter.getCollections({ uprn, postcode, display: address });
      if (!collections.length) return fail('No dates', 'empty_schedule', 404);
      const now = new Date().toISOString();
      return scheduleResponse({ council: location.match.council_name, gss_code, uprn, postcode,
        address, ...scheduleDates(gss_code,collections), cached_at: now, expires_at: now });
    } catch {
      return fail('Lookup failed', 'adapter_failed', 502);
    }
  }

  if(independentPicker(gss_code) && uprn.startsWith('pm-')){
    return mapSchedule(gss_code,postcode,uprn,address,body.zone);
  }

  if(gss_code==='N09000010' && !uprn.startsWith('nm27-'))
    return fail('Choose your council calendar reference', 'invalid_request',400);
  const sunderland = gss_code==='E08000024' && /^sun-\d{5,12}$/.test(uprn);
  const broxtowe=gss_code==='E07000172' && /^bx-\d{1,12}$/.test(uprn);
  const gedling=gss_code==='E07000173' && /^gd-[0-9a-f]{32}$/.test(uprn);
  if(!gedling && !broxtowe && !(isMapArea(gss_code)&&uprn.startsWith('pm-')) && ((residentCode(gss_code) && !uprn.startsWith(gss_code+'-')) ||
     (gss_code==='E08000023' && !uprn.startsWith('E08000023-')) ||
     (gss_code==='E07000122' && !uprn.startsWith('pd27-')) ||
     (gss_code==='E07000125' && !uprn.startsWith('rs27-')) ||
     (gss_code==='E08000034' && !uprn.startsWith('kw27-')) || (gss_code==='E07000219' && !uprn.startsWith('nb27-')))){
    return fail('Choose the day and bin on your last collection', 'invalid_request',400);
  }

  // Allow cache bypass for debugging (?force=true) — gated by BINS_DEBUG_TOKEN
  const force = req.nextUrl.searchParams.get('force') === 'true' && hasDebugToken(req.headers);

  // 1. Check cache — fetch council name in parallel so we don't fall back to GSS code.
  // The row is read whatever its expiry: freshness is decided below by the
  // shared policy, and an expired row may be needed as a marked fallback.
  const now = new Date();
  const selectedPoint=isMapArea(gss_code)&&uprn.startsWith('pm-');
  const deadline=force?undefined:directoryDeadline(gss_code,Date.now(),selectedPoint);
  const directory=binsDb.from('bin_councils').select('*').eq('gss_code',gss_code);
  const cache=force || sunderland || gedling || broxtowe || (isMapArea(gss_code)&&uprn.startsWith('pm-'))
    ? null : binsDb.from('bin_cache').select('*').eq('gss_code',gss_code).eq('uprn',uprn);
  const [cacheRes,councilRes]=await Promise.all([
    cache?(deadline?cache.abortSignal(deadline):cache).maybeSingle():Promise.resolve({data:null,error:null}),
    (deadline?directory.abortSignal(deadline):directory).maybeSingle(),
  ]);

  rememberDirectory(gss_code,councilRes);
  const { data: cached, error: cacheError } = cacheRes;
  if (cacheError && !timedOut(deadline,councilRes)) {
    console.error('[bins/schedule] Cache lookup error:', cacheError.message);
  }

  const councilName =
    (councilRes.data as Pick<BinCouncil, 'name'> | null)?.name ?? null;

  const row = cached as BinCacheRow | null;
  const cachedRow = row && !obsoleteSchedule(gss_code, row.schedule) ? row : null;
  const fromCache = (row: BinCacheRow, stale: boolean): BinSchedule => ({
    council: councilName ?? gss_code,
    gss_code,
    address: row.address ?? address,
    uprn,
    postcode: row.postcode,
    ...scheduleDates(gss_code,row.schedule),
    cached_at: row.cached_at,
    expires_at: row.expires_at,
    ...(stale ? { stale: true } : {}),
  });

  // Only enrich a council-matched selection after the resident opts in.
  // Keep the normal council cache independent of third-party results.
  async function respond(schedule:BinSchedule){
    if(weekdayCalendar(gss_code) && body.includeCalendar===true)
      return scheduleResponse(await withWeekdayCalendar(schedule,postcode));
    if(gss_code==='E09000017' && body.includeCalendar===true){
      const {withHillingdonDates}=await import('@/lib/bins/hillingdon-calendar');
      return scheduleResponse(await withHillingdonDates(schedule,postcode));
    }
    if(gss_code==='E08000009' && body.includeCalendar===true){
      const {withTraffordCalendar}=await import('@/lib/bins/trafford-calendar');
      return scheduleResponse(await withTraffordCalendar(schedule,postcode));
    }
    return scheduleResponse(schedule);
  }
  if (cachedRow && isCacheFresh(cachedRow, now)) {
    const hit=fromCache(cachedRow, false);
    // A previous weekday-only cache can predate the council round label.
    // Use the exact cached selection without making another council request.
    if(gss_code==='E08000009' && londonDateKey(now)<='2027-03-31' && !hit.collections[0]?.traffordRound &&
      hit.collections.length && hit.collections.every(c=>c.bin_type==='other')){
      const {readCachedAddresses}=await import('@/lib/bins/address-cache');
      const {cachedTraffordDates}=await import('@/lib/bins/adapters/trafford');
      const dates=cachedTraffordDates(await readCachedAddresses(postcode,gss_code,now),{uprn,display:address,postcode},now);
      if(dates?.[0]?.traffordRound)return respond({...hit,collections:dates});
    }
    return respond(hit);
  }

  // 2. Council must be active
  const { data: council, error: councilError } = councilRes;
  const fallback=timeoutSource(gss_code,deadline,councilRes);
  if(fallback==='map' && selectedPoint){
    return mapSchedule(gss_code,postcode,uprn,address,body.zone);
  }
  if(fallback==='direct'){
    const location=await lookupPostcode(postcode);
    if(location.status==='unavailable')return fail('Postcode lookup unavailable','postcode_lookup_unavailable',502);
    if(location.status!=='found'||location.match.gss_code!==gss_code)return fail('Invalid postcode','invalid_postcode',400);
    const adapter=getAdapter(gss_code);
    if(!adapter)return fail('No adapter','no_adapter',404);
    try{
      const schedule=await matchedSchedule(adapter,gss_code,location.match.council_name,
        {postcode:location.match.postcode,uprn,display:address},body.includeCalendar===true);
      if(!schedule)return fail('No matching collection dates','empty_schedule',404);
      if(gss_code!=='E08000009')return respond(schedule);
      return scheduleResponse(schedule,{headers:{'Cache-Control':'private, no-store'}});
    }catch{return fail('Lookup failed','adapter_failed',502);}
  }
  if (councilError && (!fallback || fallback==='map')) {
    console.error('[bins/schedule] Council lookup error:', councilError.message);
    return fail('Database error', 'database_error', 500);
  }

  const mapAllowed=fallback==='dashboard'||allowsMap(gss_code,council);
  if (sunderland && mapAllowed) {
    const place = await lookupPostcode(postcode);
    if (place.status!=='found' || place.match.gss_code!==gss_code) return fail('Invalid postcode','invalid_postcode',400);
    try {
      const {sunderlandSelection} = await import('@/lib/bins/adapters/sunderland');
      const result = await sunderlandSelection(place.match.postcode,uprn);
      if (!result || result.address!==address) return fail('Choose a listed address','invalid_request',400);
      if (!result.collections.length) return fail('No upcoming household dates','empty_schedule',404);
      return scheduleResponse({gss_code,uprn,council:place.match.council_name,postcode:place.match.postcode,...result},
        {headers:{'Cache-Control':'private, no-store'}});
    } catch {
      return fail('Council calendar unavailable','adapter_failed',502);
    }
  }

  if(mapAllowed && isMapArea(gss_code) && uprn.startsWith('pm-')){
    return mapSchedule(gss_code,postcode,uprn,address,body.zone);
  }
  const offline = !localLookup() && residentAdapter(gss_code,council,postcode);
  const useNorwichMap=fallback==='norwich'||norwichMap(gss_code,council);
  if (offline || useNorwichMap || fallback==='shared' || jointService(gss_code, council)) {
    const adapter = useNorwichMap
      ? (await import('@/lib/bins/adapters/norwich-map')).norwichMapAdapter
      : offline || getAdapter(gss_code);
    if (!adapter) return fail('No shared service', 'council_unsupported', 404);
    try {
      const lookup = await lookupPostcode(postcode);
      if (lookup.status !== 'found' || lookup.match.gss_code !== gss_code)
        return fail('Invalid postcode', 'invalid_postcode', 400);
      const result = gedling
        ? await (await import('@/lib/bins/adapters/gedling-picker')).gedlingSelection(lookup.match.postcode,uprn)
        : broxtowe
        ? await (await import('@/lib/bins/adapters/broxtowe')).broxtoweSelection(lookup.match.postcode,uprn)
        : await jointSchedule(adapter, gss_code, lookup.match.postcode, uprn);
      if (!result) return fail('Choose an offered property','invalid_request',400);
      if (!result.collections.length) return fail('No dates','empty_schedule',404);
      return scheduleResponse({ council:lookup.match.council_name, gss_code, uprn, postcode:lookup.match.postcode,
        ...result });
    } catch {
      return fail('Lookup failed','adapter_failed',502);
    }
  }

  if (!council || !(council as BinCouncil).active) {
    return fail('Council not supported', 'council_unsupported', 404);
  }


  const binCouncil = council as BinCouncil;

  // 3. Get adapter
  const adapter = getAdapter(gss_code);
  if (!adapter) {
    return fail('No adapter for this council', 'no_adapter', 404);
  }

  // 4. Fetch schedule from adapter
  let collections;
  try {
    const selected={uprn,display:address,postcode};
    // The postcode response already included the council weekday. Read the
    // server-side selection cache even when requests hit different instances.
    if(gss_code==='E08000009' && !force){
      const {readCachedAddresses}=await import('@/lib/bins/address-cache');
      const {cachedTraffordDates}=await import('@/lib/bins/adapters/trafford');
      collections=cachedTraffordDates(await readCachedAddresses(postcode,gss_code,now),selected,now);
    }
    collections ??= await adapter.getCollections(selected);
  } catch (err) {
    console.error('[bins/schedule] Adapter error:', err);

    await recordAdapterFailure(gss_code, {
      kind: 'schedule',
      error: String(err),
      context: { uprn, postcode },
    });

    // Defined fallback: a recent cached copy with upcoming dates, marked stale
    // so the page tells the visitor to check with the council.
    if (cachedRow && canServeStale(cachedRow, now)) {
      return scheduleResponse(fromCache(cachedRow, true));
    }
    return fail('Failed to retrieve schedule', 'adapter_failed', 502);
  }

  // 5. Write to cache only if we got actual results
  if (collections.length === 0) {
    console.warn('[bins/schedule] Adapter returned empty collections — not caching');
    // An address that had collections a few days ago and now has none is more
    // likely a council-side glitch than a cancelled service: use the same
    // marked fallback as a failure.
    if (cachedRow && canServeStale(cachedRow, now)) {
      return scheduleResponse(fromCache(cachedRow, true));
    }
    return fail('No collection data returned from adapter', 'empty_schedule', 404);
  }

  const cachedAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + cacheTtlMs(collections, now)).toISOString();

  const { error: upsertError } = await binsDb
    .from('bin_cache')
    .upsert(
      {
        gss_code,
        uprn,
        postcode,
        address,
        schedule: collections,
        cached_at: cachedAt,
        expires_at: expiresAt,
      },
      { onConflict: 'gss_code,uprn' },
    );

  if (upsertError) {
    console.error('[bins/schedule] Cache upsert error:', upsertError.message);
  }

  // 6. Update council stats (resets consecutive_failures, flips 'error' → 'live')
  await recordAdapterSuccess(gss_code);

  const schedule: BinSchedule = {
    council: binCouncil.name,
    gss_code,
    address,
    uprn,
    postcode,
    ...scheduleDates(gss_code,collections),
    cached_at: cachedAt,
    expires_at: expiresAt,
  };

  return respond(schedule);
}
