import {southBucksTown,binableArea,brightonArea} from '@/lib/bins/binable-areas';
import {rememberDirectory,directoryDeadline,timeoutSource,offeredRows} from '@/lib/bins/directory-timeout';
import {independentPicker} from '@/lib/bins/map-codes';
import {ducklingtonDay} from '@/lib/bins/west-oxfordshire-picker';
import {derbyshireHint} from '@/lib/bins/derbyshire-hints';
import {havantArea} from '@/lib/bins/havant';
import {allowsMap,isMapArea} from '@/lib/bins/map-areas';
import {residentAdapter} from '@/lib/bins/adapters/alternating-rounds';
import { weeklyRounds } from '@/lib/bins/welsh-rounds';
import { norwichMap, jointService, jointAddresses } from '@/lib/bins/shared-service';
import {localCalendar} from '@/lib/bins/local-calendars';
import { storedOnly } from '@/lib/bins/stored-only';
import { readSnapshot } from '@/lib/bins/stored-reader';
import { fromSnapshot } from '@/lib/bins/snapshot';
import { NextRequest, NextResponse } from 'next/server';

// Puppeteer-based adapters (Wrexham, Bridgend) need up to 60s
export const maxDuration = 60;
import { nextStep } from '@/lib/bins/steps';
import { localLookup } from '@/lib/bins/local';
import { lookupPostcode } from '@/lib/bins/postcodes';
import { getAdapter } from '@/lib/bins/registry';
import { binsDb } from '@/lib/bins/db';
import { readCachedAddresses, writeCachedAddresses } from '@/lib/bins/address-cache';
import type { BinCouncil, BinsErrorCode, BinsErrorResponse } from '@/lib/bins/types';

function fail(error: string, code: BinsErrorCode, status: number) {
  return NextResponse.json<BinsErrorResponse>({ error, code }, { status });
}

// Basic UK postcode pattern (loose — postcodes.io will validate properly)
const UK_POSTCODE_RE = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i;

// POST /api/bins/addresses
// Body: { postcode: string }
export async function POST(req: NextRequest) {
  let body: { postcode?: unknown; detail?: unknown; propertyMap?: unknown; preferSuggestions?: unknown };
  try {
    body = await req.json();
  } catch {
    return fail('Invalid JSON', 'invalid_request', 400);
  }

  // Collapse internal whitespace and trim — postcodes.io accepts both spaced and
  // unspaced, but the regex is strict about a single optional space.
  const rawPostcode =
    typeof body.postcode === 'string'
      ? body.postcode.trim().replace(/\s+/g, ' ')
      : '';
  if (!rawPostcode || !UK_POSTCODE_RE.test(rawPostcode)) {
    return fail('Invalid or missing postcode', 'invalid_postcode', 400);
  }

  // 1. Resolve GSS code + council name
  const lookup = await lookupPostcode(rawPostcode);
  if (lookup.status === 'unavailable') {
    return fail('Postcode lookup unavailable', 'postcode_lookup_unavailable', 502);
  }
  if (lookup.status === 'not_found') {
    return fail('Postcode not found', 'postcode_not_found', 404);
  }
  const { gss_code, council_name, postcode } = lookup.match;

  const detail = typeof body.detail === 'string' ? body.detail.trim() : '';
  if (body.detail !== undefined && (!detail || detail.length > 70 ||
      !['E06000053','S12000036','E06000003','E09000033','E07000069'].includes(gss_code))) {
    return fail('Invalid search detail', 'invalid_request', 400);
  }
  if (storedOnly(gss_code, postcode)) {
    try {
      const saved = await readSnapshot(gss_code, postcode);
      const addresses = saved?.properties.filter(p => fromSnapshot(saved, p.uprn))
        .map(p => ({ uprn:p.uprn, display:p.display, postcode })) ?? [];
      if (!addresses.length) return NextResponse.json({ gss_code, code:'not_synced' }, { status:404 });
      return NextResponse.json({ supported:true, gss_code, council_name, addresses, next_step:'choose', stored:true });
    } catch {
      return fail('Stored schedules unavailable', 'database_error', 503);
    }
  }
  // Load locally published options for the interactive page only. When
  // a timetable ends, allow a replacement council lookup to take over.
  const bucks=body.propertyMap===true && !detail && gss_code==='E06000060' && binableArea(gss_code,postcode);
  const calendar=body.propertyMap===true && !detail ? localCalendar(gss_code) : undefined;
  // South Buckinghamshire suggestions have no North GIS references. Keep the
  // ordinary weekday picker as the fallback while it is available.
  if(bucks && southBucksTown(postcode) && (calendar||body.preferSuggestions===true)){
    const homes:Record<string,string[]>=(await import('../../../../../public/bucks-south.json')).default;
    const addresses=calendar?.(postcode,new Date()).map(({choice})=>choice)??[];
    if(Object.hasOwn(homes,postcode) && (addresses.length||body.preferSuggestions===true))
      return NextResponse.json({supported:true,gss_code,council_name,addresses,suggestions:homes[postcode],next_step:'choose'});
  }
  if(calendar){
    const area=gss_code==='E07000090' ? havantArea(postcode,lookup.match.latitude,lookup.match.longitude) : null;
    const hint=gss_code==='E07000038'?derbyshireHint(gss_code,postcode):undefined;
    const addresses=calendar(postcode,new Date()).map(({choice})=>
      hint?{...choice,derbyshireHint:hint}:area?{...choice,suggestedCalendar:area}:choice);
    if((gss_code==='E09000010'||gss_code==='E07000119') && addresses.length && binableArea(gss_code,postcode)){
      const suggestions=(await import('@/lib/bins/home-suggestions')).homeSuggestions(gss_code,postcode);
      return NextResponse.json({supported:true,gss_code,council_name,addresses,suggestions,next_step:'choose'});
    }
    if(gss_code==='E06000060' && addresses.length){
      const homes:Record<string,string[][]>=(await import('../../../../../public/bucks-north.json')).default;
      if(Object.hasOwn(homes,postcode)){
        Object.assign(addresses[0],{bucksHomes:homes[postcode]});
        if(bucks)return NextResponse.json({supported:true,gss_code,council_name,addresses,
          suggestions:homes[postcode].map(([label])=>label),next_step:'choose'});
      }
    }
    if(addresses.length)return NextResponse.json({supported:true,gss_code,council_name,addresses,next_step:'choose'});
  }
  if(bucks && body.preferSuggestions===true){
    const homes:Record<string,string[][]>=(await import('../../../../../public/bucks-north.json')).default;
    if(Object.hasOwn(homes,postcode))return NextResponse.json({supported:true,gss_code,council_name,addresses:[],
      suggestions:homes[postcode].map(([label])=>label),next_step:'choose'});
  }
  // The published calendar and all choices ship together. No property
  // record is involved and a synthetic weekday must not enter the cache.
  if(gss_code==='N09000004'){
    const {causewayCoastGlensAdapter,causewayDates}=await import('@/lib/bins/adapters/causeway-coast-glens');
    const district=body.propertyMap===true ? lookup.match.causewayDistrict : undefined;
    const choices=await causewayCoastGlensAdapter.lookupAddresses(postcode);
    const now=new Date();
    const addresses=choices.flatMap(a=>{
      const first=causewayDates(a.uprn,now)[0];
      if(!first)return [];
      const suggestedDistrict=district && a.uprn.startsWith('week1/'+district+'/');
      return [{...a,...(suggestedDistrict?{suggestedDistrict:true}:{}),weekdayPreview:[first]}];
    });
    return NextResponse.json({supported:!!addresses.length,gss_code,council_name,addresses,
      next_step:addresses.length?'choose':'council'});
  }
  if (gss_code==='S12000021') {
    const {northOptions}=await import('@/lib/bins/north-ayrshire-open');
    const addresses=northOptions(lookup.match).map(o=>o.address);
    return NextResponse.json({supported:addresses.length>0,gss_code,council_name,addresses,
      next_step:addresses.length?'choose':'council',stored:true});
  }
  const local = localLookup();
  // These interactive pickers use local open points and a separate
  // calendar provider. Manual and account searches keep the council path.
  if(!local && !detail && independentPicker(gss_code) && body.propertyMap===true){
    const {mapPoints}=await import('@/lib/bins/powys-map');
    const addresses=await mapPoints(lookup.match);
    if(gss_code==='E07000033'){
      const hint=derbyshireHint(gss_code,postcode);
      if(hint)for(const row of addresses){
        if(row.point?.postcodeMatch && !row.point.distant && !row.postcodeConflict)row.derbyshireHint=hint;
      }
    }
    if(addresses.length)return NextResponse.json({supported:true,gss_code,council_name,addresses,next_step:'choose'});
  }
  // Supply optional open address labels alongside the existing fallback steps.
  // No household reference, schedule request or change to the legacy address cache.
  const suggestions=!local && body.propertyMap===true && (gss_code==='S12000036'||gss_code==='E08000039'||
    gss_code==='E07000119'||gss_code==='E09000010'||gss_code==='E07000219'||gss_code==='E07000225'||gss_code==='E07000086'||gss_code==='E06000043'||gss_code==='E08000021'||gss_code==='E06000018')
    ? (await import('@/lib/bins/home-suggestions')).homeSuggestions(gss_code,postcode)
    : undefined;
  // Only the interactive picker asks for this first step. These bundled
  // labels need no council, cache or provider query. Explicit alternatives
  // repeat the lookup without this preference to load the normal options.
  // In areas that start with an optional manual lookup, missing labels
  // shouldn't force a directory query before the resident can even opt in.
  const manual=!local && body.propertyMap===true && gss_code!=='S12000036' &&
    gss_code!=='E07000148' && (binableArea(gss_code,postcode)||brightonArea(gss_code,postcode));
  if (body.preferSuggestions===true && !detail && (suggestions?.length || manual)) {
    // Reviewed Nuneaton streets need the published calendars to resolve
    // the round locally before offering any third-party lookup.
    const addresses=gss_code==='E07000219'
      ? (await import('@/lib/bins/adapters/nuneaton')).nuneatonOptions(postcode).map(o=>o.choice)
      : [];
    return NextResponse.json({supported:true,gss_code,council_name,addresses,suggestions,
      next_step:addresses.length || suggestions?.length?'choose':'house'});
  }
  // 2. Check bin_councils table
  // Keep the full directory lookup when there are no open options, so a
  // street or existing council picker still gets a chance to answer.
  const interactive=!local && !detail && body.propertyMap===true;
  const offers=interactive && isMapArea(gss_code) && !independentPicker(gss_code) && gss_code!=='E08000024'
    ? await (await import('@/lib/bins/powys-map')).mapPoints(lookup.match):undefined;
  // The full Leeds search deliberately skips the short printed window.
  // Keep its directory timeout even when propertyMap is false.
  const fullLeeds=!local && gss_code==='E08000035' && body.propertyMap===false;
  const deadline=interactive || fullLeeds ? directoryDeadline(gss_code,Date.now(),!!offers?.length) : undefined;
  const directory=local?null:binsDb.from('bin_councils').select('*').eq('gss_code',gss_code);
  const result=directory ? await (deadline?directory.abortSignal(deadline):directory).maybeSingle()
    : {data:{name:council_name,active:true},error:null,status:200};
  if(!local)rememberDirectory(gss_code,result);
  const fallback=timeoutSource(gss_code,deadline,result);
  if(fallback==='map' && offers?.length){
    return NextResponse.json({supported:true,gss_code,council_name,addresses:offers,next_step:'choose'});
  }
  if(fallback==='direct'){
    const adapter=getAdapter(gss_code);
    if(!adapter||adapter.externalOnly)return fail('No adapter','no_adapter',404);
    try{
      const addresses=await offeredRows(adapter,gss_code,postcode);
      return NextResponse.json({supported:true,gss_code,council_name,addresses,next_step:nextStep(gss_code,addresses).kind},
        {headers:{'Cache-Control':'private, no-store'}});
    }catch{return fail('Address lookup failed','address_lookup_failed',502);}
  }
  const {data:council,error:councilError}=result;
  if (councilError && (!fallback || fallback==='map')) {
    console.error('[bins/addresses] DB error:', councilError.message);
    return fail('Database error', 'database_error', 500);
  }

  const mapAllowed=fallback==='dashboard'||allowsMap(gss_code,council);
  if (!local && gss_code==='E08000024' && mapAllowed) {
    try {
      const {sunderlandAdapter} = await import('@/lib/bins/adapters/sunderland');
      const addresses = await sunderlandAdapter.lookupAddresses(lookup.match.postcode);
      if (addresses.length) return NextResponse.json({supported:true,gss_code,council_name,addresses,next_step:'choose'},
        {headers:{'Cache-Control':'private, no-store'}});
    } catch {
      // Preserve the separately labelled open map if the city dashboard is unavailable.
    }
  }
  if(!local && !independentPicker(gss_code) && (gss_code!=='E09000033'||!body.detail) && mapAllowed && isMapArea(gss_code) && body.propertyMap===true){
    const {mapPoints}=await import('@/lib/bins/powys-map');
    const addresses=offers??await mapPoints(lookup.match);
    if(addresses.length) return NextResponse.json({supported:true,gss_code,council_name,addresses,next_step:'choose'});
  }
  if(suggestions?.length && (gss_code==='E07000086'||gss_code==='E07000225') && council?.active===false &&
    council.adapter_type==='planned' && council.scrape_status==='error')
    return NextResponse.json({supported:true,gss_code,council_name,addresses:[],suggestions,next_step:'choose'});
  // Defer Edinburgh's street directory until the resident asks for estimates.
  if(suggestions?.length && !detail && council?.active &&
    ((gss_code==='S12000036' && council.scrape_status==='live') ||
     ((gss_code==='E06000043'||gss_code==='E08000039') && council.scrape_status==='planned')))
    return NextResponse.json({supported:true,gss_code,council_name,addresses:[],suggestions,next_step:'choose'});
  const offline = !localLookup() && residentAdapter(gss_code,council,postcode);
  if (offline && (gss_code==='E07000172'||gss_code==='E07000173') && body.propertyMap!==false) {
    try {
      const addresses=gss_code==='E07000173'
        ? await (await import('@/lib/bins/adapters/gedling-picker')).gedlingAddresses(postcode)
        : await (await import('@/lib/bins/adapters/broxtowe')).broxtoweAddresses(postcode);
      if(addresses.length) return NextResponse.json({supported:true,gss_code,council_name,addresses,next_step:'choose'});
    } catch {
      // Preserve the explicitly labelled weekday estimates if the picker fails.
    }
  }
  const useNorwichMap=fallback==='norwich'||norwichMap(gss_code,council);
  if (offline || useNorwichMap || fallback==='shared' || jointService(gss_code, council)) {
    const adapter = useNorwichMap
      ? (await import('@/lib/bins/adapters/norwich-map')).norwichMapAdapter
      : offline || getAdapter(gss_code);
    if (!adapter) return fail('No shared service', 'council_unsupported', 404);
    try {
      let addresses = detail && gss_code==='E06000053'
        ? await adapter.lookupAddresses(postcode,detail)
        : await jointAddresses(adapter, gss_code, postcode);
      const suggestedWeekday=ducklingtonDay(gss_code,postcode,lookup.match.parishCode);
      if(suggestedWeekday)addresses=addresses.map(row=>({...row,suggestedWeekday}));
      if(gss_code==='E07000090'){
        const area=havantArea(postcode,lookup.match.latitude,lookup.match.longitude);
        if(area)addresses=addresses.map(row=>({...row,suggestedCalendar:area}));
      }
      return NextResponse.json({ supported:true, gss_code, council_name, addresses, suggestions,
        next_step:nextStep(gss_code,addresses).kind });
    } catch {
      return fail('Address lookup failed','address_lookup_failed',502);
    }
  }

  if (!council || !(council as BinCouncil).active) {
    return NextResponse.json({
      supported: false, gss_code, next_step: 'council',
      council_name: council ? (council as BinCouncil).name : council_name,
    });
  }

  // 3. Get adapter
  const adapter = getAdapter(gss_code);
  if (!adapter || adapter.externalOnly) {
    return NextResponse.json({ supported: false, gss_code, next_step: 'council', council_name: (council as BinCouncil).name });
  }

  // This offline map supplies the existing manual property reference field.
  // Never submit candidates automatically or call the inactive council picker.
  if (!local && gss_code==='S12000048') {
    const {perthPoints}=await import('@/lib/bins/perth-open');
    const addresses=perthPoints(lookup.match);
    if(addresses.length) return NextResponse.json({supported:true,gss_code,council_name,addresses,next_step:'choose'});
  }
  // 4. Look up addresses, using the week-long cache when we have it
  // Do not reuse unverified address lists from the legacy Recollect parser.
  const freshLookup = ['E09000030','E09000033','W06000018','S12000008','S12000030'].includes(gss_code);
  const cached = detail || local || freshLookup ? null : await readCachedAddresses(postcode, gss_code);
  // Ignore cached instructions from a replaced postcode form.
  const oldForm = (gss_code === 'E08000013' || gss_code === 'E08000022') &&
    cached?.some(a => !/^\d+$/.test(a.uprn));
  const oldOrkney = gss_code === 'S12000023' && cached?.some(a => !a.uprn.startsWith('ork-'));
  const oldLynn = gss_code === 'E07000146' && cached?.some(a => !a.uprn.startsWith('kl-'));
  const oldNumericPicker = ['E09000012', 'S12000013', 'S12000033', 'E06000032', 'E06000001', 'S12000017', 'E08000005', 'E09000018', 'E06000042', 'S12000048'].includes(gss_code) && cached?.some(a => !/^\d{5,12}$/.test(a.uprn));
  const oldDoncaster = gss_code === 'E08000017' && cached?.some(a => !a.uprn.startsWith('don-'));
  const oldShetland = gss_code === 'S12000027' && cached?.some(a => !a.uprn.startsWith('sic-'));
  // Earlier pickers discarded four Tuesday–Thursday calendar codes.
  // Refresh affected nulls once. Keep genuine missing rounds cacheable.
  const oldTrafford = gss_code==='E08000009' && cached?.some(a=>
    a.traffordWeekday===undefined || a.traffordRound===undefined ||
    (a.traffordRound===null && a.traffordRoundVersion!==2 &&
      ['tuesday','wednesday','thursday'].includes(a.traffordWeekday??'')));
  if (cached?.length && !oldTrafford && !oldShetland && !oldForm && !oldDoncaster && !oldNumericPicker && !oldLynn && !oldOrkney) {
    return NextResponse.json({
      supported: true,
      gss_code,
      council_name: (council as BinCouncil).name,
      suggestions, addresses: cached, next_step: nextStep(gss_code, cached).kind,
    });
  }

  // The interactive page can offer a map. Never return unlabelled points
  // to a list-only client or auto-submit a nearby property.

  // Hosted Powys form is unavailable. Prefer saved properties above, then
  // use the published holiday table while current. Keep local lookups intact.
  if (!local && gss_code==='W06000023' && weeklyRounds(gss_code,0,new Date()).length) {
    return NextResponse.json({supported:false,gss_code,council_name,next_step:'council'});
  }

  try {
    const addresses = detail ? await adapter.lookupAddresses(postcode, detail) : await adapter.lookupAddresses(postcode);
    if (!local && !detail && !freshLookup && addresses.length && addresses.every(a => a.uprn)) await writeCachedAddresses(postcode, gss_code, addresses);
    return NextResponse.json({
      supported: true,
      gss_code,
      council_name: (council as BinCouncil).name,
      suggestions, addresses, next_step: nextStep(gss_code, addresses).kind,
    });
  } catch (err) {
    console.error('[bins/addresses] Adapter error:', err);
    return NextResponse.json({ gss_code, code: 'address_lookup_failed', error: 'Address lookup failed' }, { status: 502 });
  }
}
