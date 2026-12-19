'use client';

import {swatches as COLOUR_SWATCH, flintshireGuide, flintshireRecycling, bridgendGuide, bridgendRecycling, powysBoxes, powysPolicy, southHamsRecycling, southHamsGuide, deanRecycling, cotswoldRecycling, cotswoldGuide} from '@/lib/bins/containers';
import type {BucksArea} from '@/lib/bins/types';
import {thursdayDispute} from '@/lib/bins/edinburgh-thursdays';
import BucksContainers from '@/components/BucksContainers';
import CollectionIcon from '@/components/CollectionIcon';

import {westPicker} from '@/lib/bins/west-oxfordshire-picker';
import WestOxfordshirePicker from '@/components/WestOxfordshirePicker';
import GatesheadChanges from '@/components/GatesheadChanges';
import RbkcHousehold from '@/components/RbkcHousehold';
import {enfieldFoodReminder} from '@/lib/bins/enfield-food';
import {stocktonNextWeek} from '@/lib/bins/stockton-holidays';
import StocktonChanges,{StocktonReminder} from '@/components/StocktonChanges';
import {bolsoverChoiceEnd,bolsoverSharedEnd,selectBolsoverCalendar,type BolsoverSelection} from '@/lib/bins/bolsover';
import HavantChanges from '@/components/HavantChanges';
import BostonChanges from '@/components/BostonChanges';
import FulhamTimetable from '@/components/FulhamTimetable';
import {southHollandGaps} from '@/lib/bins/south-holland';
import {blackpoolGarden,gardenRestart,lastGardenEstimate} from '@/lib/bins/blackpool-garden';
import {blackpoolCycle} from '@/lib/bins/blackpool-cycle';
import {havantArea,havantChoice} from '@/lib/bins/havant';
import {somersetChanges,somersetOptions,somersetDisplay} from '@/lib/bins/somerset-notice';
import BucksPicker from '@/components/BucksPicker';
import {nuneatonStreet} from '@/lib/bins/nuneaton-streets';
import {uplandsBags,type UplandsWeek} from '@/lib/bins/uplands-bags';
import {merthyrFood,merthyrSplit} from '@/lib/bins/merthyr-food';
import {traffordFood} from '@/lib/bins/trafford-food';
import {islandService} from '@/lib/bins/scilly-islands';
import {binableHorizon,serviceHorizon} from '@/lib/bins/service-horizon';
import {weekdayCalendar} from '@/lib/bins/weekday-codes';
import {requiresStreet,numberedArea} from '@/lib/bins/map-codes';
import {surreyLabel} from '@/lib/bins/surrey';
import {residentCode,residentDeadline,residentInfo} from '@/lib/bins/resident-rounds';
import { CITY_CODE, cityService } from '@/lib/bins/adapters/city-of-london';
import { BIN_LABEL, collectionLabel } from '@/lib/bins/collection-label';
import { dateNotice, merthyrChanges } from '@/lib/bins/date-source';
import NorthMap from '@/components/NorthMap';
import WelshRounds from '@/components/WelshRounds';
import { bridgendNextWeek, weeklyRounds } from '@/lib/bins/welsh-rounds';
import RutlandPicker from '@/components/RutlandPicker';
import DerryPicker from '@/components/DerryPicker';
import CausewayPicker from '@/components/CausewayPicker';
import {binableArea,brightonArea} from '@/lib/bins/binable-areas';
import {olderProviderCalendar,recentDeviceSelection,savedAfterLookupFailure} from '@/lib/bins/device-calendar';
import DeviceCalendar from '@/components/DeviceCalendar';
import BinableLookup from '@/components/BinableLookup';
import SavedCalendar from '@/components/SavedCalendar';
import MidSussexHolidays from '@/components/MidSussexHolidays';
import SnapshotPicker from '@/components/SnapshotPicker';
import { fromSnapshot, type Snapshot } from '@/lib/bins/snapshot';
import CouncilDetail from '@/components/CouncilDetail';
import CouncilLink from '@/components/CouncilLink';
import { nextStep, type Detail } from '@/lib/bins/steps';

import Link from 'next/link';
import WheelieBin from '@/components/WheelieBin';
import BinLorry from '@/components/BinLorry';
import TipLink from '@/components/TipLink';
import {fyldeFoodReminders} from '@/lib/bins/fylde-calendar';
import {fyldePublishedDates,fyldeWeekdays} from '@/lib/bins/fylde-holidays';
import { useEffect, useRef, useState } from 'react';
import type { BinAddress, BinSchedule, BinCollection } from '@/lib/bins/types';
import { fetchSchedule, findAddresses, type FriendlyError } from '@/lib/bins/client';
import {
  collectionStatus,
  daysBetween,
  formatCollectionDate,
  londonDateKey,
  upcomingCollectionDays,
  type CollectionStatus,
} from '@/lib/bins/collection-time';
import { AccountPill, SaveAddress, useAccount } from '@/components/AccountBits';

// ─── Helpers ──────────────────────────────────────────────────────────────────

// Stable pick so the line doesn't change every time the clock re-renders.
function pick(lines: string[], seed: string): string {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return lines[Math.abs(h) % lines.length];
}

// Cheeky British one-liners surfaced when collection is imminent. Dates are
// London calendar days; 7am is a general guide, not the council's own rule.
function punchlineFor(status: CollectionStatus, binTypes: string[], seed: string): string | null {
  const types = binTypes.map(t => BIN_LABEL[t] ?? t).join(' & ').toLowerCase();
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  if (status === 'today-before-cutoff') {
    return pick([
      `Wheelies out — ${types} day, and you very nearly forgot.`,
      `Right then. ${cap(types)}. Out by 7, please and thank you.`,
      `Today's the day. Drag the ${types} kerbside before the lorry comes.`,
    ], seed);
  }
  if (status === 'today-after-cutoff') {
    return `It's ${types} day and gone 7am, so you may have left it too late. Put it out now and hope the lorry's running behind, or check your council's missed-collection advice.`;
  }
  if (status === 'tomorrow') {
    return pick([
      `Tomorrow. Set the ${types} out tonight if you've a memory like mine.`,
      `Bin eve. ${cap(types)} go out before bed — you'll thank yourself at 6am.`,
      `One sleep till ${types}. You know what to do.`,
    ], seed);
  }
  return null;
}

const CUTOFF_NOTE = 'Most councils ask for bins out by 7am on collection day. Check your council’s own time.';

// Re-render every minute so today/tomorrow and the 7am cut-off stay true
// while the page is left open.
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

// Rotating loading copy — dry, observational, faintly weary.
const LOADING_QUIPS = [
  'Rummaging through the council’s filing cabinet…',
  'Asking the binmen nicely…',
  'Wheeling the data over…',
  'Sorting recyclables from rubbish…',
  'Consulting the rota stuck to the fridge…',
  'Checking which week it is. Bank holidays muddle things…',
];

function useRotatingQuip(active: boolean): string {
  const [idx, setIdx] = useState(() => Math.floor(Math.random() * LOADING_QUIPS.length));
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setIdx(i => (i + 1) % LOADING_QUIPS.length), 1800);
    return () => clearInterval(id);
  }, [active]);
  return LOADING_QUIPS[idx];
}

function relativeTime(iso: string, now: Date): string {
  const diffMs = now.getTime() - new Date(iso).getTime();
  const hours = Math.floor(diffMs / 3_600_000);
  if (hours < 1) return 'just now';
  if (hours === 1) return '1 hour ago';
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? '1 day ago' : `${days} days ago`;
}

// ─── Bits of drawing ──────────────────────────────────────────────────────────

function PinIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" />
      <circle cx="12" cy="9.5" r="2.5" />
    </svg>
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dateParts(key: string): { day: number; month: string; weekday: string } {
  const [, m, d] = key.split('-').map(Number);
  return { day: d, month: MONTHS[m - 1], weekday: formatCollectionDate(key).split(' ')[0] };
}

function inDays(n: number): string {
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n < 14) return `in ${n} days`;
  const weeks = Math.round(n / 7);
  return `in ${weeks} weeks`;
}

// ─── Loading ──────────────────────────────────────────────────────────────────

function Loading({ sublabel }: { sublabel?: string }) {
  const quip = useRotatingQuip(true);
  return (
    <div className="k-card k-loading" role="status" aria-live="polite">
      <WheelieBin colour="#2C4A3E" size={44} />
      <p key={quip}>{quip}</p>
      {sublabel && <small>{sublabel}</small>}
    </div>
  );
}

// ─── Stage types ──────────────────────────────────────────────────────────────

type Stage =
  | {name:'refresh-copy'; data:BinSchedule}
  | { name: 'detail'; suggestions?:string[]; kind: Detail; gssCode: string; council: string; postcode: string }
  | { name: 'input' }
  | { name: 'loading' }
  | { name: 'unsupported'; councilName: string }
  | { name: 'no-addresses'; suggestions?:string[]; councilName: string; postcode: string }
  | { name: 'addresses'; westDay?:string; suggestions?:string[]; gssCode: string; councilName: string; addresses: BinAddress[]; postcode: string }
  | { name:'bolsover'; address:BinAddress; refresh:boolean; noShared?:boolean; bolsover?:BolsoverSelection }
  | { name: 'schedule-loading'; address: string }
  | { name: 'schedule'; data: BinSchedule; bolsover?:BolsoverSelection; bucksArea?:BucksArea; somersetDays?:Record<string,string>; bridgendReminder?:boolean; blackpoolBins?:boolean; blackpoolGarden?:string; greenReminder?:'bin'|'caddy'; fyldeFood?:boolean; merthyrCaddy?:boolean; uplandsWeek?:UplandsWeek; weekdayOnly?: boolean; fromDevice?:boolean; paused?:string; refreshed?:boolean; street?:{name:string;url:string} }
  | { name: 'error'; error: FriendlyError };

// ─── Component ────────────────────────────────────────────────────────────────

function RoundPreview({choice,today}:{choice:BinAddress;today:string}){
  const visit=choice.weekdayPreview?.find(v=>v.date>=today);
  const bins=choice.uprn.startsWith('wal26-')?'Grey and green':visit?.colour==='black'?'Black':'Green';
  return <>
    {choice.otherBinDate && <strong style={{display:'block',marginBottom:4}}>{choice.otherBinDate}</strong>}
    <b style={{fontWeight:'inherit'}}>{choice.display}</b>
    {visit && <small style={{display:'block',marginTop:4}}>
      {visit.dateSource==='estimate'?'Estimated':'Next'} · {bins} · {formatCollectionDate(visit.date)}
    </small>}
  </>;
}

export default function BinsPage() {
  const [streetQuery,setStreetQuery]=useState('');
  const [regularDay,setRegularDay]=useState('');
  const [fyldeDay,setFyldeDay]=useState('');
  const [fyldeSacks,setFyldeSacks]=useState(false);
  const [showBothAreas,setShowBothAreas]=useState(false);
  const [includeFood,setIncludeFood]=useState(false);
  const [privateFile, setPrivateFile] = useState<Snapshot | null>(null);
  const [code, setCode] = useState('');
  const [enfieldLookup,setEnfieldLookup]=useState(false);
  const [previous, setPrevious] = useState<Stage | null>(null);
  const [stage, setStage] = useState<Stage>({ name: 'input' });
  const [weekdayOnly,setWeekdayOnly]=useState(false);
  const [edinburghHome,setEdinburghHome]=useState(false);
  const [skipStreet,setSkipStreet]=useState(false);
  const [skipBinable,setSkipBinable]=useState(false);
  const [useSaved, setUseSaved] = useState(false);
  const [postcode, setPostcode] = useState('');
  const now = useNow();
  const fyldeDates=fyldePublishedDates(fyldeDay,londonDateKey(now));
  const [account, setAccount] = useAccount();
  const autoLoaded = useRef(false);

  // Signed in with a saved address: go straight to its schedule, once.
  useEffect(() => {
    const saved = account?.address;
    if (!saved || saved.source !== 'council' || autoLoaded.current) return;
    autoLoaded.current = true;
    if (stage.name !== 'input') return;
    void handleAddressSelect({ uprn: saved.uprn!, display: saved.address, postcode: saved.postcode }, saved.gss_code!);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account]);

  async function handlePostcodeSubmit(e: React.FormEvent) {
    e.preventDefault();
    await search();
  }

  async function search(detail?: string,propertyMap=true,searchPostcode=postcode) {
    setWeekdayOnly(false);
    setStreetQuery('');
    setRegularDay('');
    setFyldeDay('');
    setFyldeSacks(false);
    setIncludeFood(false);
    setShowBothAreas(false);
    const cleaned = searchPostcode.toUpperCase().replace(/\s+/g, '');
    if (!cleaned) return;

    setStage({ name: 'loading' });

    const result = await findAddresses(cleaned, fetch, detail, setCode,propertyMap,propertyMap && !detail && !skipBinable);
    if (result.kind === 'error') setStage({ name: 'error', error: result.error });
    else if (result.kind === 'unsupported') setStage({ name: 'unsupported', councilName: result.councilName });
    else if (result.kind === 'no-addresses') setStage({ name: 'no-addresses', suggestions:result.suggestions, councilName: result.councilName, postcode: cleaned });
    else {
      const { gssCode, councilName: council, addresses } = result;
      if(result.stored)setSkipBinable(true);
      const step = nextStep(gssCode, addresses);
      const pc = addresses[0]?.postcode || postcode;
      if (step.kind === 'choose') setStage({ name: 'addresses', gssCode, councilName: surreyLabel(gssCode,council,londonDateKey(now)), addresses: step.choices, suggestions:result.suggestions, postcode: pc });
      else if (step.kind === 'direct') await handleAddressSelect(step.address, gssCode);
      else if (step.kind === 'unsupported' || step.kind === 'empty') setStage({ name: 'unsupported', councilName: council });
      else setStage({ name: 'detail', kind: step.kind, council, gssCode, suggestions:result.suggestions, postcode: pc });
    }
  }

  function openFile(data:Snapshot) {
    autoLoaded.current = true;
    setPrevious(null);
    setCode('');
    setPrivateFile(data);
    const addresses = data.properties.map(p => ({ uprn:p.uprn, display:p.display, postcode:data.postcode }));
    setStage({name:'addresses', addresses, councilName:data.council, gssCode:data.gss_code, postcode:data.postcode});
  }

  async function handleAddressSelect(address: BinAddress, gssCode: string, zone?:BinSchedule['bolsoverCalendar'], home?:string, refresh=false) {
    if (stage.name === 'addresses' || stage.name === 'detail') setPrevious(stage);
    if (privateFile) {
      const data = fromSnapshot(privateFile,address.uprn);
      if (!data) setStage({name:'error',error:{title:'Refresh your saved dates',detail:'No upcoming collections checked within the last 14 days.'}});
      else setStage({ name:'schedule', data });
      return;
    }
    const autoShared=gssCode==='E07000033' && !zone && !refresh && londonDateKey(now)<=bolsoverSharedEnd;
    if(autoShared)zone='shared';
    if(gssCode==='E07000033' && !zone && londonDateKey(now)<=bolsoverChoiceEnd){
      setStage({name:'bolsover',address,refresh});
      return;
    }
    if(!refresh && gssCode==='E07000033' && zone && stage.name==='bolsover' && stage.bolsover){
      const selected=selectBolsoverCalendar(stage.bolsover,address,zone);
      if(selected){
        setStage({name:'schedule',data:selected,bolsover:stage.bolsover});
        return;
      }
    }
    if(!refresh && address.uprn.startsWith('pm-')){
      const copy=recentDeviceSelection({provider:'uk-bin-day',gss_code:gssCode,uprn:address.uprn,
        address:address.display,postcode:address.postcode,bolsoverCalendar:zone});
      if(copy){setStage({name:'schedule',data:copy,fromDevice:true});return;}
    }
    setStage({ name: 'schedule-loading', address: address.display });

    const result = await fetchSchedule(gssCode, address, fetch,
      stage.name==='addresses' && (weekdayCalendar(gssCode)||gssCode==='E08000009'||gssCode==='E09000017') && !weekdayOnly,zone);
    if (result.kind === 'error'){
      if(autoShared && result.error.noSharedDates){
        setStage({name:'bolsover',address,refresh,noShared:true});
        return;
      }
      const copy=(result.error.paused || result.error.linkOnly || result.error.connectionFailed) && address.uprn.startsWith('pm-') && savedAfterLookupFailure({
        provider:'uk-bin-day',gss_code:gssCode,uprn:address.uprn,address:address.display,
        postcode:address.postcode,bolsoverCalendar:zone,
      });
      if(copy)setStage({name:'schedule',data:copy,fromDevice:true,paused:result.error.connectionFailed?'Couldn’t reach the calendar service.':result.error.detail});
      else setStage({name:'error',error:result.error});
    }else if(home && gssCode==='E06000060' && stage.name==='addresses' &&
      stage.addresses[0]?.bucksHomes?.some(([label])=>home===label+', '+address.postcode)){
      setStage({name:'schedule',data:{...result.schedule,address:home+' · '+result.schedule.address}});
    }else if(home && street && street.choice.uprn===result.schedule.uprn && street.homes.includes(home)){
      setStage({name:'schedule',street:{name:street.name,url:street.url},
        data:{...result.schedule,address:home+', '+address.postcode}});
    }else setStage({ name: 'schedule', data: result.schedule, refreshed:refresh,
      bolsover:result.printed?{shared:result.schedule,printed:result.printed}:undefined });
  }

  function reset() {
    setEnfieldLookup(false);
    setSkipStreet(false);
    setSkipBinable(false);
    setEdinburghHome(false);
    setUseSaved(false);
    setPrivateFile(null);
    setCode('');
    setPrevious(null);
    setStage({ name: 'input' });
    setPostcode('');
  }

  function refreshCopy(data:BinSchedule){
    setCode(data.gss_code);
    setPostcode(data.postcode);
    if(data.uprn.startsWith('pm-')){
      void handleAddressSelect({uprn:data.uprn,postcode:data.postcode,display:data.address},data.gss_code,undefined,undefined,true);
      return;
    }
    setStage({name:'refresh-copy',data});
  }
  const street=stage.name==='addresses' && stage.gssCode==='E07000219' && !skipStreet && !privateFile
    ? nuneatonStreet(stage.postcode,stage.suggestions,stage.addresses):null;
  const streetKey=(v:string)=>v.toLowerCase().replace(/[^a-z0-9]/g,'');
  const island=stage.name==='no-addresses' && code==='E06000053' && !privateFile ? islandService(stage.postcode) : null;
  const islandStreets=stage.name==='addresses' && stage.gssCode==='E06000053' && !privateFile
    ? stage.addresses.filter(a=>streetKey(a.display).includes(streetKey(streetQuery))) : null;
  const islandHomes=islandStreets && stage.name==='addresses' && stage.addresses.some(a=>/^\d+ /.test(a.display));
  const filterRounds=stage.name==='addresses' && !privateFile &&
    (stage.addresses[0]?.uprn.startsWith('reg26-') || !!stage.addresses[0]?.usualWeekday);
  const enfieldHome=stage.name==='addresses' && !privateFile && stage.addresses[0]?.uprn.startsWith('en26-home-');
  const cotswoldHome=stage.name==='addresses' && !privateFile && stage.addresses[0]?.uprn.startsWith('cd26-home-');
  const westHome=stage.name==='addresses' && !privateFile && stage.addresses[0]?.uprn.startsWith('wo26-home-');
  const west=!westHome && stage.name==='addresses' && !privateFile && stage.gssCode==='E07000181' &&
    stage.addresses[0]?.uprn.startsWith('wo26-') ? westPicker(stage.postcode,stage.addresses,stage.westDay,now):null;
  const nedHint=stage.name==='addresses' && !privateFile && stage.gssCode==='E07000038' &&
    stage.addresses[0]?.uprn.startsWith('ned26-') ? stage.addresses[0].derbyshireHint : undefined;
  const nedPrefix=nedHint?.area==='North'?'ned26-A-':'ned26-B-';
  const nedAvailable=nedHint && stage.name==='addresses' && stage.addresses.some(a=>a.uprn.startsWith(nedPrefix));
  const nedFilter=nedAvailable && !showBothAreas;
  const suggestedArea=stage.name==='addresses' && stage.gssCode==='E07000090' && !privateFile && !showBothAreas
    ? stage.addresses[0]?.suggestedCalendar ?? havantArea(stage.postcode):null;
  const havant=suggestedArea && stage.name==='addresses' &&
    stage.addresses.some(a=>havantChoice(a.uprn,suggestedArea) && a.uprn.endsWith('-food')===includeFood)
    ? suggestedArea:null;
  const deanHome=stage.name==='addresses' && !privateFile && stage.addresses[0]?.uprn.startsWith('fd26-home-');
  const wightHome=stage.name==='addresses' && !privateFile && stage.addresses[0]?.uprn.startsWith('iow26-home-');
  const teignHome=stage.name==='addresses' && !privateFile && stage.addresses[0]?.uprn.startsWith('tdc26-home-');
  const southHamsHome=stage.name==='addresses' && !privateFile && stage.addresses[0]?.uprn.startsWith('sh26-home-');
  const cityBlock=stage.name==='addresses' && !privateFile && stage.gssCode===CITY_CODE &&
    stage.addresses[0]?.uprn.startsWith('city-block-');
  const showSteps = stage.name === 'input';

  return (
    <div className="k-page">

      {/* Hero */}
      <header className={`k-hero${stage.name === 'input' ? '' : ' k-hero--compact'}`}>
        <div className="k-hero-inner">
          <AccountPill account={account} />
          <p className="k-eyebrow"><span className="k-eyebrow-dot" aria-hidden /> UK bin collection days</p>
          <h1 className="k-title">Which bin goes out <em>this week?</em></h1>
          <p className="k-lede">
            Pop your postcode in. We&rsquo;ll tell you which wheelie goes out, and whether you&rsquo;ve left it too late.
          </p>
        </div>
        <div className="k-kerb" aria-hidden>
          <BinLorry />
          <WheelieBin colour={COLOUR_SWATCH.black} size={56} />
          <WheelieBin colour={COLOUR_SWATCH.blue} size={64} />
          <WheelieBin colour={COLOUR_SWATCH.brown} size={58} />
          <WheelieBin colour={COLOUR_SWATCH.green} size={36} />
        </div>
      </header>

      <main className="k-main">

        {street ? <div>
          <h2 className="k-section-title">Which address?
            <small>Nuneaton and Bedworth · {street.choice.postcode}</small>
          </h2>
          <p className="k-hint">Choose your home to see the council’s street calendar. Flats and shared bins may have different dates. Only some homes are listed.</p>
          <button className="k-link" onClick={()=>{setSkipStreet(true);setSkipBinable(true);}}>Choose my calendar instead</button>
          {binableArea(code,postcode) && <p><button className="k-link" onClick={()=>setSkipStreet(true)}>Check another address with Binable</button></p>}
          <div className="k-card k-addresses">
            {street.homes.map(home=><button key={home} className="k-address"
              onClick={()=>handleAddressSelect(street.choice,'E07000219',undefined,home)}>
              <span>{home}</span><span aria-hidden>→</span>
            </button>)}
          </div>
          <p className="k-hint"><a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a> · <a download href="/numbered-buildings.py">Download the database build method</a>.
            Contains OS data © Crown copyright and database right 2026. Source: Office for National Statistics licensed under the Open Government Licence v.3.0.
            Contains Royal Mail data © Royal Mail copyright and Database right 2026. Contains GeoPlace data © Local Government Information House Limited copyright and database right 2026.</p>
          <button className="k-link" onClick={reset}>← Try another postcode</button>
        </div> : stage.name==='refresh-copy' && (brightonArea(code,postcode)||binableArea(code,postcode)) ?
          <BinableLookup code={code} postcode={postcode} reset={reset} saved={stage.data}
            fallback={()=>setStage({name:'schedule',data:stage.data,fromDevice:true})}
            onResult={(data,fromDevice,paused)=>setStage({name:'schedule',data,fromDevice,paused,refreshed:!paused})}/>
          : !privateFile && !skipBinable && (brightonArea(code,postcode)||binableArea(code,postcode)) &&
          (code!=='E09000010'||stage.name!=='addresses'||enfieldLookup) &&
          (code!=='S12000036'||edinburghHome||(stage.name==='no-addresses' && !!stage.suggestions?.length)) &&
          ((code==='E07000148' && stage.name==='error' && !previous) ||
            (['detail','addresses','unsupported','no-addresses'].includes(stage.name) &&
              !(code==='E07000148' && stage.name==='addresses'))) ?
          <BinableLookup weekdayOptions={stage.name==='addresses' && /^(bucks-|fy26-)/.test(stage.addresses[0]?.uprn??'')}
            suggestions={stage.name==='detail'||stage.name==='addresses'||stage.name==='no-addresses'?stage.suggestions:undefined}
            key={code+postcode} code={code} postcode={postcode} reset={reset}
            fallback={()=>{
              if(enfieldLookup){setEnfieldLookup(false);return;}
              if(edinburghHome){setEdinburghHome(false);return;}
              setSkipBinable(true);
              if(code==='S12000036' || stage.name==='no-addresses')void search(undefined,false);
            }} onResult={(data,fromDevice,paused)=>setStage({name:'schedule',data,fromDevice,paused})}/>
          : useSaved ? <>
          <SavedCalendar key={code+postcode} code={code} postcode={postcode} />
          <button className="k-link" onClick={()=>setUseSaved(false)}>← Back to Bins</button>
        </> : <>
        {!privateFile && postcode && code && process.env.NEXT_PUBLIC_BINS_SCHEDULE_COUNCILS?.split(',').includes(code) &&
          ['unsupported','no-addresses','detail','addresses','error'].includes(stage.name) &&
          <p><button type="button" className="k-link" onClick={()=>setUseSaved(true)}>Check a saved calendar with WhenIsBins</button></p>}

        {!privateFile && !skipBinable && code==='S12000036' && binableArea(code,postcode) &&
          ['addresses','detail','no-addresses'].includes(stage.name) &&
          <button type="button" className="k-link" onClick={()=>setEdinburghHome(true)}>Check dates using a house number instead</button>}
        {/* Stage: input */}
        {stage.name === 'input' && (
          <form onSubmit={handlePostcodeSubmit} className="k-card k-search">
            <label className="k-label" htmlFor="postcode">Your postcode</label>
            <div className="k-search-row">
              <input
                id="postcode"
                className="k-input"
                type="text"
                value={postcode}
                onChange={e => setPostcode(e.target.value.toUpperCase())}
                placeholder="e.g. SW1A 1AA"
                required
                autoComplete="postal-code"
                autoCapitalize="characters"
                spellCheck={false}
              />
              <button type="submit" className="k-btn">
                Find my bins <span className="k-btn-arrow" aria-hidden>→</span>
              </button>
            </div>
            <p className="k-hint">Use the full postcode, space or no space. We&rsquo;ll ask your council for the rest.</p>
          </form>
        )}

        {!privateFile && (stage.name==='addresses' ? stage.gssCode : code)==='E07000228' &&
          ['addresses','unsupported','no-addresses','error'].includes(stage.name) &&
          <MidSussexHolidays key={postcode} today={londonDateKey(now)} />}

        {showSteps && <DeviceCalendar refresh={refreshCopy} open={data=>{
          setCode(data.gss_code);
          setPostcode(data.postcode);
          setStage({name:'schedule',data,fromDevice:true});
        }}/>}
        {(showSteps || stage.name === 'unsupported' || stage.name === 'no-addresses' || stage.name === 'error') &&
          <SnapshotPicker onOpen={openFile} />}

        {showSteps && (
          <ol className="k-steps">
            <li><b>1</b>Type your postcode and we&rsquo;ll find your council.</li>
            <li><b>2</b>Give any extra details your council needs.</li>
            <li><b>3</b>See what&rsquo;s due, and when to drag it out.</li>
          </ol>
        )}

        {showSteps && (
          <Link href="/mcp" className="k-agent">
            <span className="k-agent-icon" aria-hidden>✦</span>
            <span className="k-agent-text">
              <b>Add to my agent</b>
              <small>Ask Claude, ChatGPT or your own assistant when the bins go out.</small>
            </span>
            <span className="k-agent-arrow" aria-hidden>→</span>
          </Link>
        )}

        {/* Stage: loading */}
        {stage.name === 'loading' && <Loading />}

        {/* Stage: unsupported */}
        {stage.name === 'unsupported' && (weeklyRounds(code,0,now).length ? <div>
          <WelshRounds code={code} now={now} show={(day,collections)=>{
            const stamp=now.toISOString();
            setStage({name:'schedule',weekdayOnly:true,data:{
              council:stage.councilName,gss_code:code,address:day+' kerbside round',uprn:'',postcode,
              collections,cached_at:stamp,expires_at:stamp,
            }});
          }}/>
          <button onClick={reset} className="k-link">← Try another postcode</button>
        </div> :
          <div className="k-card k-message">
            <h2>Continue with {surreyLabel(code,stage.councilName,londonDateKey(now))}</h2>
            <CouncilLink code={code} />
            <button onClick={reset} className="k-link">← Try another postcode</button>
          </div>
        )}

        {/* Stage: postcode found, but the council lists no addresses */}
        {stage.name === 'no-addresses' && (
          <div className="k-card k-message">
            {island ? <>
              <h2>{island.title}</h2>
              <p>{island.detail}</p>
              <a href="https://www.scilly.gov.uk/environment-transport/waste-recycling/island-waste-recycling-sites">Council island services and site hours</a>
            </> : <>
            <h2>{(code==='E07000069' || (code==='E06000053' && /^TR21/i.test(stage.postcode))) ? 'No matching streets' : 'No addresses found'}</h2>
            {(code==='E07000069' || (code==='E06000053' && /^TR21/i.test(stage.postcode))) ? <button className="k-link" onClick={() => setStage({name:'detail',kind:'street',council:stage.councilName,postcode:stage.postcode,gssCode:code})}>Try the first few letters of your street</button> : (
            code==='E06000053' ? <p>Only St Mary’s household rounds are available. Other islands have separate arrangements.</p> :
            <p><strong>{stage.councilName}</strong> returned no matches for {stage.postcode}.</p>)}
            <CouncilLink code={code} />
            </>}
            <button onClick={reset} className="k-link">← Try another postcode</button>
          </div>
        )}

        {stage.name === 'detail' && stage.gssCode==='E06000053' && <p className="k-hint">St Mary’s household rounds only. Enter at least two letters of your street or area.</p>}
        {stage.name === 'detail' && <CouncilDetail {...stage} onBack={reset} onSubmit={value =>
          stage.kind === 'uprn'
            ? handleAddressSelect({ uprn: value, postcode: stage.postcode, display: stage.postcode }, stage.gssCode)
            : search(value)} />}

        {stage.name === 'detail' && <div className="k-card k-message"><CouncilLink code={code} /></div>}
        {/* Stage: address list */}
        {stage.name==='addresses' && stage.gssCode==='E09000020' && !privateFile && stage.addresses[0]?.uprn.startsWith('kc27-') &&
          <RbkcHousehold key={stage.postcode} postcode={stage.postcode} today={londonDateKey(now)} />}
        {stage.name==='addresses' && stage.gssCode==='E06000017' && !privateFile &&
          <RutlandPicker key={stage.postcode} choices={stage.addresses} select={a=>handleAddressSelect(a,stage.gssCode)}/>}
        {stage.name==='addresses' && stage.gssCode==='N09000005' && !privateFile &&
          <DerryPicker key={stage.postcode} choices={stage.addresses} select={a=>handleAddressSelect(a,stage.gssCode)}/>}
        {stage.name === 'addresses' && stage.gssCode === 'N09000004' && !privateFile &&
          <CausewayPicker key={stage.postcode} choices={stage.addresses} select={a => handleAddressSelect(a, stage.gssCode)} />}
        {stage.name === 'addresses' && stage.addresses[0]?.point && !privateFile &&
          <NorthMap key={stage.gssCode+stage.postcode} providerArea={stage.addresses[0]?.uprn.startsWith('pm-')?stage.councilName:undefined} fallbackLabel={stage.gssCode==='E08000034'?'choose your day and bin instead':undefined} fallback={['W06000024','E09000013','W06000004','E08000023','E08000034'].includes(stage.gssCode)?()=>search(undefined,false):['W06000023','W06000013'].includes(stage.gssCode) && weeklyRounds(stage.gssCode,0,now).length ? ()=>setStage({name:'unsupported',councilName:stage.councilName}):undefined} choices={stage.addresses} manual={stage.gssCode==='S12000048' ? ()=>setStage({name:'detail',kind:'uprn',gssCode:stage.gssCode,council:stage.councilName,postcode:stage.postcode}):undefined} select={a=>handleAddressSelect(a,stage.gssCode)}/>}
        {stage.name==='addresses' && !privateFile && stage.addresses[0]?.uprn.startsWith('bucks-') &&
          <>{skipBinable && binableArea(stage.gssCode,postcode) && <button type="button" className="k-link" onClick={()=>setSkipBinable(false)}>Check my address with Binable</button>}
          <BucksPicker today={londonDateKey(now)} key={stage.postcode} choices={stage.addresses} select={(a,home)=>handleAddressSelect(a,stage.gssCode,undefined,home)} reset={reset}/></>}
        {!privateFile && stage.name==='addresses' && stage.gssCode==='E07000119' && skipBinable &&
          stage.addresses[0]?.uprn.startsWith('fy26-') && binableArea(stage.gssCode,postcode) &&
          <p><button type="button" className="k-link" onClick={()=>setSkipBinable(false)}>Check my address with Binable</button></p>}
        {!privateFile && stage.name==='addresses' && stage.gssCode==='E09000010' &&
          binableArea(stage.gssCode,postcode) && stage.addresses[0]?.uprn.startsWith('en26-') &&
          <p><button type="button" className="k-link" onClick={()=>setEnfieldLookup(true)}>Check my address with Binable</button></p>}
        {stage.name === 'addresses' && !stage.addresses[0]?.uprn.startsWith('bucks-') && ((!stage.addresses[0]?.point && stage.gssCode !== 'N09000004' && stage.gssCode !== 'N09000005' && stage.gssCode !== 'E06000017') || privateFile) && (
          <div>
            <h2 className="k-section-title">
              {stage.addresses[0]?.uprn.startsWith('kc27-') && !privateFile ? 'Garden waste subscribers only' :
               stage.addresses[0]?.uprn.startsWith('reg26-') && !privateFile ? 'Which round matches a date you know?' :
               stage.addresses[0]?.uprn.startsWith('pr26-') && !privateFile ? 'Which collection matches your home?' :
               stage.addresses[0]?.uprn.startsWith('fy26-') && !privateFile ? 'When is your usual collection?' :
               stage.addresses[0]?.uprn.startsWith('ned26-') && !privateFile ? (nedFilter?'What’s your usual bin day?':'Which calendar and usual bin day?') :
               (residentCode(stage.gssCode)||stage.gssCode==='E08000023') && stage.addresses[0]?.uprn.startsWith(stage.gssCode+'-') ? 'Which bin was due last?' :
               stage.addresses[0]?.uprn.startsWith('gy26-') ? 'Which bin was due in mid-December?' :
               havant ? 'What’s your usual bin day?' :
               (southHamsHome || teignHome || wightHome || westHome || enfieldHome || cotswoldHome || deanHome) ? 'Is this your address?' :
               stage.addresses[0]?.uprn.startsWith('sh26-') ? 'When is your black bin normally due?' :
               stage.addresses[0]?.uprn.startsWith('en26-') ? 'Which order matches your bins?' :
               stage.addresses[0]?.uprn.startsWith('wal26-') ? 'When were both bins due before Christmas?' :
               stage.addresses[0]?.uprn.startsWith('nl26-town-') ? 'Do you use the Northleach round?' :
               stage.addresses[0]?.uprn.startsWith('cd26-') ? 'Which dates normally match your bins?' :
               stage.addresses[0]?.uprn.startsWith('fd26-') ? 'Which day are your bins normally collected?' :
               stage.addresses[0]?.uprn.startsWith('wo26-') ? 'Which West Oxfordshire calendar?' :
               stage.addresses[0]?.uprn.startsWith('tdc26-') ? 'Which Teignbridge calendar?' :
               stage.addresses[0]?.uprn.startsWith('bwd-') ? 'Which collection calendar?' :
               stage.addresses[0]?.uprn.startsWith('ip27-day-') ? 'What’s your usual bin day?' :
               cityBlock ? 'Is this your address?' :
               stage.gssCode===CITY_CODE && !privateFile ? 'Which estate or type of flat?' :
               stage.addresses[0]?.uprn.startsWith('nm27-home-') ? 'Which address?' :
               stage.addresses[0]?.uprn.startsWith('pm-') ? 'Which address?' :
               (['E07000122','E07000125','E07000219'].includes(stage.gssCode) || stage.addresses[0]?.uprn.startsWith('nm27-')) && !privateFile ? 'Which collection calendar?' :
               ['E08000034','E06000046','E07000090'].includes(stage.gssCode) && !privateFile ? 'Which bin was due last?' :
               islandHomes ? 'Which address or street?' :
               ['E06000053','S12000036','E09000033','E09000030','E07000069'].includes(stage.gssCode) ? 'Which street?' : 'Which address?'}
              <small>{stage.addresses[0]?.uprn.startsWith('lds-open-') && !privateFile
                ? <>Black and green bins only. Choose your exact address. Some homes may be missing. <a href="https://datamillnorth.org/dataset/household-waste-collections-ep6lz">Household waste collections</a> © Leeds City Council 2026, <a href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/">Open Government Licence v3</a>.</>
                : stage.addresses[0]?.uprn.startsWith('sw26-') && !privateFile
                ? <>Uplands · We’ll ask for your bag colour if your round is unconfirmed. Select your exact address if you normally put bags out for Wednesday. Some homes are missing. <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a download href="/uplands-open.json">Open address data (ODbL)</a>. Contains OS data © Crown copyright and database right 2026.</>
                : stage.addresses[0]?.uprn.startsWith('nl26-town-') && !privateFile
                ? <>Choose this only if your home is in Northleach and your rubbish and recycling are due together on Thursday 31 December. We can’t confirm your round from your postcode.</>
                : stage.addresses[0]?.uprn.startsWith('nl26-') && !privateFile
                ? <>Northleach · Choose your exact address only if you use the Thursday household round. Some homes are missing. <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a download href="/northleach-open.json">Open address data (ODbL)</a></>
                : stage.addresses[0]?.uprn.startsWith('kc27-') && !privateFile
                ? <>Kensington and Chelsea · Choose your exact address or the area in your <a href="https://www.rbkc.gov.uk/sites/default/files/media/documents/Waste%20Garden%20Calendar%202026%20to%202027.pdf">printed garden guide</a>. We can’t check your subscription.</>
                : stage.addresses[0]?.uprn.startsWith('reg26-') && !privateFile
                ? <>{stage.councilName} · {stage.gssCode==='E07000137'
                  ? 'Match either the grey recycling date or the purple paper date. A black bin date alone can’t identify your four-week cycle.'
                  : stage.gssCode==='E07000117'
                  ? 'Match a date for both recycling containers or one for general waste. Only for homes alternating these services.'
                  : 'Match a blue recycling date or a rubbish date. Only for homes alternating these services.'} Estimates for regular rounds with weekly food only. No dates from 19 December to 10 January. If unsure, don’t guess.</>
                : stage.addresses[0]?.uprn.startsWith('pr26-') && !privateFile
                ? 'Preston · Choose your current weekday and what was due on the date shown. Estimates only for homes with a weekly food caddy and a grey bin alternating with both recycling bins. Excludes pink bags and shared bins. If unsure, don’t guess.'
                : stage.addresses[0]?.uprn.startsWith('fy26-') && !privateFile
                ? 'Fylde · These estimates use your previous collection. Choose a rotation only if you know which bin was due on the date shown.'
                : stage.addresses[0]?.uprn.startsWith('ned26-') && !privateFile
                ? nedHint && !showBothAreas
                  ? <>{nedHint.town} · Your postcode suggests the {nedHint.area} area.
                    {' '}{nedAvailable?'Choose a weekday only if the calendar matches yours.':'No remaining estimates for this area. Choose South only if it matches your printed calendar.'}
                    {' '}North covers Christmas week only. South runs through 15 January. Your home’s round is unconfirmed. <a href="/derbyshire-method.txt">Sources</a></>
                  : 'North East Derbyshire · North covers Christmas week only. South includes 4 to 15 January. Choose the area on your printed calendar and your usual weekday. Only upcoming rounds are listed. We can’t check your address. If unsure, don’t guess.'
                : cityBlock && stage.addresses[0]?.uprn.endsWith('-barbican')
                ? 'Is this your building? Choose it for estimated dates only if you use the standard weekday refuse cupboard service. Some blocks have different arrangements.'
                : cityBlock
                ? 'Choose this address only if you use the estate’s doorstep recycling and food collections. Dates are estimated. You don’t need your flat number.'
                : stage.gssCode===CITY_CODE && !privateFile
                ? 'The City of London publishes timetables by service. Choose your estate, or tell us whether your private block has a bin store.'
                : stage.gssCode==='E09000033' && !privateFile && !stage.addresses[0]?.uprn.startsWith('pm-')
                ? 'Westminster kerbside rounds. Choose your street from the citywide list. These times may not apply to communal bins.'
                : stage.gssCode==='S12000036' && !privateFile
                ? 'Edinburgh lists collections by street. Check your street section and house number range before choosing.'
                : (residentCode(stage.gssCode)||stage.gssCode==='E08000023') && stage.addresses[0]?.uprn.startsWith(stage.gssCode+'-')
                ? <>{stage.councilName} · For alternating household and recycling bins only. Choose your usual weekday and the bin due on the date shown. Your address has not been checked. If unsure, don’t guess.</>
                : havant
                ? <>Havant · Your postcode suggests the {havant} calendar. Choose your usual weekday for an estimate. Check the previous bin shown if you can. Your address has not been checked.</>
                : enfieldHome
                ? 'Enfield · Only this address has a household result here. For another home, choose your normal dates below.'
                : cotswoldHome
                ? 'Cotswold · Select only this exact address. For another home, choose your regular dates below.'
                : westHome
                ? 'West Oxfordshire · Only this home matched a calendar here. Choose your usual day below for other addresses.'
                : deanHome
                ? 'Forest of Dean · Only this address has a checked collection here. Other homes can use the calendar below.'
                : wightHome
                ? 'Isle of Wight · Select only your exact address. Other homes may follow a different round.'
                : ['E06000046','E07000090'].includes(stage.gssCode) && !privateFile
                ? <>{stage.councilName} · Choose your usual weekday and the bin due on the date shown. Dates are based on your choice. No address has been checked. If you’re unsure, don’t guess.</>
                : stage.gssCode==='E07000122' && !stage.addresses[0]?.uprn.startsWith('pm-') && !privateFile
                ? 'Pendle · Choose your zone, or match your usual weekday and the bin due on the date shown. Your address has not been checked. If unsure, don’t guess.'
                : stage.addresses[0]?.uprn.startsWith('mea-home-')
                ? 'Mid and East Antrim · Only one checked home is listed here. Select only your exact address.'
                : stage.addresses[0]?.uprn.startsWith('nm27-home-')
                ? 'Choose your exact address. Some homes are missing. If yours is missing, use the reference printed on your council calendar.'
                : stage.gssCode==='N09000010' && stage.addresses[0]?.uprn.startsWith('nm27-')
                ? 'Match the REF at the top left of your 2026–27 council calendar. These are district options. Your address has not been checked. If your code is missing or unknown, don’t guess.'
                : stage.gssCode==='E07000125' && stage.addresses[0]?.uprn.startsWith('rs27-') && !privateFile
                ? 'Rossendale · Match your council calendar heading. Zone means fortnightly general waste. Weekly means weekly general waste. Choose separate weeks only if your paper and containers alternate. Your address has not been checked. If unsure, don’t guess.'
                : stage.gssCode==='E07000148' && stage.addresses[0]?.uprn.startsWith('nor-')
                ? 'Norwich · Choose your home for kerbside waste, recycling and food collections. Communal bins and garden subscriptions have separate arrangements.'
                : stage.addresses[0]?.uprn.startsWith('shr-home-')
                ? 'Shropshire · Only one checked home is listed here. Choose it only if it is your exact address.'
                : stage.addresses[0]?.uprn.startsWith('gy26-')
                ? 'Great Yarmouth · Tuesday to Friday rounds only. For alternating black and green bins, match the bin due on 15–18 December or check the usual dates before holiday changes. Your address has not been checked. Skip if unsure or using sacks or shared bins.'
                : southHamsHome
                ? 'South Hams · One home here has checked dates. Choose it only if it is your exact address.'
                : stage.addresses[0]?.uprn.startsWith('sh26-')
                ? 'South Hams · Match your usual black bin dates before the holiday changes. Only for households with weekly food and recycling on the same weekday. Your address has not been checked. If unsure, don’t guess.'
                : stage.addresses[0]?.uprn.startsWith('en26-')
                ? 'Enfield · Match the normal dates and bins in order before holiday changes. Only for homes with weekly food on the same day. Your address has not been checked. Choose food only below if you’re unsure about the order. Excludes shared bins.'
                : stage.addresses[0]?.uprn.startsWith('wal26-')
                ? 'Walsall · Choose the date your grey and green bins were due between 7 and 18 December 2026. Friday changes follow the council timetable. Other weekdays are estimated. Your address has not been checked. If unsure, don’t guess.'
                : stage.addresses[0]?.uprn.startsWith('cd26-')
                ? 'Cotswold · Choose your usual weekday and the dates before holiday changes. Only for weekly food collections. Choose rubbish and recycling only if both are due together on the dates shown. Otherwise choose food only. Your address has not been checked.'
                : stage.addresses[0]?.uprn.startsWith('fd26-')
                ? 'Forest of Dean · Choose your usual weekday and black bin date before holiday changes. If you don’t know your black bin week, choose the option without rubbish at the end of the list. Friday food dates are unknown. Your address has not been checked.'
                : stage.addresses[0]?.uprn.startsWith('wo26-')
                ? 'Match the weekday and reference number on your council calendar, or your usual weekday and last scheduled grey bin date before today. Your address has not been checked. If unsure, don’t guess.'
                : teignHome
                ? 'Teignbridge · Select only your exact address. One home here matched a published calendar.'
                : stage.addresses[0]?.uprn.startsWith('tdc26-')
                ? 'Match the usual weekday and wk1 or wk2 printed at the bottom of your calendar. You can also match your last scheduled black bin day before today. Your address has not been checked. If unsure, don’t guess.'
                : stage.addresses[0]?.uprn.startsWith('bwd-')
                ? 'Blackburn with Darwen · Only a few calendars are available. Choose your exact address if listed. Otherwise use a calendar only if every date and colour matches your council schedule.'
                : stage.addresses[0]?.uprn.startsWith('ip27-home-')
                ? 'Ipswich · Choose your home for the street calendar. Shared bins may differ. If your home is missing, weekday options are below the list.'
                : stage.addresses[0]?.uprn.startsWith('ip27-day-')
                ? 'Ipswich · Choose your normal collection day for the festive timetable. Your address has not been checked.'
                : stage.gssCode==='E07000219' && !privateFile
                ? 'Nuneaton and Bedworth · Choose your usual weekday and letter, or match the bin due on the date shown. Your address has not been checked. If unsure, don’t guess.'
                : stage.gssCode==='E08000034' && !privateFile
                ? 'Kirklees · Choose your usual collection day and the bin due on the date shown. Bins uses your choice to match a council calendar. No address has been checked. If you’re unsure, don’t guess.'
                : stage.gssCode === 'E06000053'
                ? islandHomes ? 'St Mary’s · Some homes in this postcode are listed first. If yours is missing, choose your exact street from the island list. Household rounds only.'
                : 'St Mary’s household rounds cover the whole island. Choose your exact street or road section.'
                : stage.gssCode === 'E09000030' && !stage.addresses[0]?.uprn.startsWith('pm-')
                ? 'Nearby timed streets only. Choose your exact road section and property range. If yours is missing, do not choose a neighbouring street.'
                : stage.gssCode === 'E07000069' && !stage.addresses[0]?.uprn.startsWith('pm-')
                ? 'Council-wide results. Check your street and area.'
                : <>{stage.councilName} · {stage.addresses.length} address{stage.addresses.length !== 1 ? 'es' : ''} in {stage.postcode}</>}</small>
            </h2>
            {(weekdayCalendar(stage.gssCode)||stage.gssCode==='E09000017') && !privateFile && <div className="k-hint">
              <p>Choosing an address shares its property reference and postcode with UK Bin Day to check dates against the council timetable.</p>
              <label><input type="checkbox" checked={weekdayOnly} onChange={e=>setWeekdayOnly(e.target.checked)} /> Use only the council timetable</label>
            </div>}
            {stage.gssCode==='E08000009' && !privateFile && <div className="k-hint">
              <p>Choose an address to share its property reference and postcode with <a href="https://ukbinday.co.uk/about">UK Bin Day</a> for bin colours and dates.</p>
              <label><input type="checkbox" checked={weekdayOnly} onChange={e=>setWeekdayOnly(e.target.checked)} /> Use only the council’s weekday estimates instead</label>
            </div>}
            {filterRounds &&
              <div className="k-hint k-west">
                <label>Usual weekday
                  <select value={regularDay} onChange={e=>setRegularDay(e.target.value)}>
                    <option value="">All weekdays</option>
                    {[...new Set(stage.addresses.map(a=>a.usualWeekday??a.display.split(' · ')[0]))].map(day=>
                      <option key={day}>{day}</option>)}
                  </select>
                </label>
              </div>}
            {stage.addresses[0]?.uprn.startsWith('fy26-') && !privateFile &&
              <div className="k-hint k-west">
                <label>Usual weekday
                  <select value={fyldeDay} onChange={e=>setFyldeDay(e.target.value)}>
                    <option value="">All weekdays</option>
                    {fyldeWeekdays.map(day=><option key={day}>{day}</option>)}
                  </select>
                </label>
                <div aria-live="polite">
                  {londonDateKey(now)<='2027-01-02' && (!fyldeDay
                    ? <p>Select a weekday to see published festive dates without choosing a bin.</p>
                    : fyldeDates.length ? <section aria-label="Fylde festive dates">
                      <p><a href="https://new.fylde.gov.uk/fylde-residents-reminded-of-christmas-and-new-year-bin-collection-changes/">Fylde Council’s festive dates</a> for the {fyldeDay} round</p>
                      <ul>{fyldeDates.map(({normal,date})=><li key={normal}>
                        <strong>{formatCollectionDate(date)}</strong>{normal===date?' (unchanged)':' instead of '+formatCollectionDate(normal)}
                      </li>)}</ul>
                      <p>Garden waste is paused until 4 January. Your household’s bin types are unconfirmed.</p>
                    </section> : <p>No remaining published festive dates for this weekday.</p>)}
                </div>
                <p>For estimated bin types and later dates, choose what was due last time.</p>
                <label><input type="checkbox" checked={fyldeSacks} onChange={e=>setFyldeSacks(e.target.checked)} /> I use weekly green refuse sacks instead of a grey bin</label>
              </div>}
            {stage.gssCode==='E07000090' && !privateFile && stage.addresses[0]?.uprn.startsWith('E07000090-') &&
              <HavantChanges today={londonDateKey(now)} />}
            {(stage.gssCode==='E07000090' || stage.addresses[0]?.uprn.startsWith('fy26-')) && !privateFile && (
              <label className="k-hint">
                <input type="checkbox" checked={includeFood} onChange={e=>setIncludeFood(e.target.checked)} /> Include weekly food waste if your household already gets it on this day
              </label>
            )}
            {stage.gssCode === 'N09000010' && stage.addresses[0]?.uprn.startsWith('nmd-') && <p className="k-hint">Some calendars are unavailable. Choose your address to check its calendar.</p>}
            {numberedArea(stage.gssCode) && stage.addresses[0]?.uprn.startsWith('pm-') && !privateFile &&
              <p className="k-hint">Only numbered homes with a unique open-map match appear here. If yours is missing, don’t select a neighbour.
                Choosing a home shares its number, {requiresStreet(stage.gssCode)?'street, ':''}postcode and property reference with UK Bin Day. <br/>
                <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a> · <a download href="/numbered-buildings.py">Download the database build method</a>.
                <a download href="/numbered-postcodes.py">Postcode checks</a> · <a download href="/numbered-postcodes.json">Corrections</a>.
                Contains Royal Mail data © Royal Mail copyright and Database right 2026. Contains GeoPlace data © Local Government Information House Limited copyright and database right 2026.
                Contains OS data © Crown copyright and database right 2026. Source: Office for National Statistics licensed under the Open Government Licence v.3.0.</p>}
            {stage.addresses[0]?.uprn.startsWith('lds-open-') && !privateFile &&
              <button className="k-link" onClick={()=>search(undefined,false,stage.postcode)}>Search all Leeds addresses and services</button>}
            {stage.gssCode==='E07000171' && stage.addresses[0]?.uprn.startsWith('pm-') && !privateFile &&
              <button className="k-link" onClick={()=>search(undefined,false)}>Use the estimated timetable instead</button>}
            {stage.gssCode==='E09000030' && stage.addresses[0]?.uprn.startsWith('pm-') && !privateFile &&
              <button className="k-link" onClick={()=>search(undefined,false)}>Use signed street time bands instead</button>}
            {['E07000122','E07000125'].includes(stage.gssCode) && stage.addresses[0]?.uprn.startsWith('pm-') && !privateFile &&
              <button className="k-link" onClick={()=>search(undefined,false)}>Choose my council calendar instead</button>}
            {stage.gssCode==='E07000173' && stage.addresses[0]?.uprn.startsWith('gd-') && !privateFile &&
              <p className="k-hint">Choose your home to request a four-week calendar. Gedling records this lookup. Trade collections are excluded.</p>}
            {((stage.gssCode==='E07000172' && stage.addresses[0]?.uprn.startsWith('bx-')) || (stage.gssCode==='E07000173' && stage.addresses[0]?.uprn.startsWith('gd-'))) && !privateFile &&
              <button className="k-link" onClick={()=>search(undefined,false)}>Address missing? Estimate from your usual bin day</button>}
            {islandStreets && <>
              <label htmlFor="street-filter">{islandHomes?'Filter homes, streets and areas':'Filter streets and areas'} (optional)</label>
              <input className="k-input" id="street-filter" type="search" value={streetQuery}
                onChange={e=>setStreetQuery(e.target.value)} />
              <p className="k-hint" role="status">{islandStreets.length
                ? islandStreets.length+' of '+stage.addresses.length+(islandHomes?' options':' streets and areas')
                : 'No matches. Try another spelling or clear the filter.'}</p>
            </>}
            {!privateFile && stage.addresses[0]?.uprn.startsWith('kc27-home-') && <>
              <p className="k-hint">© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a> · <a download href="/numbered-buildings.py">Building method</a> · <a download href="/rbkc-squares.py">Street method</a></p>
              <button className="k-link" onClick={()=>setStage({...stage,addresses:stage.addresses.filter(a=>a.uprn.startsWith('kc27-area-'))})}>Choose my printed area instead</button>
            </>}
            {!privateFile && stage.addresses[0]?.uprn.startsWith('mea-home-') &&
              <p className="k-hint"><a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a> · <a download href="/antrim-open.json">Open address data</a></p>}
            {!privateFile && stage.addresses[0]?.uprn.startsWith('nm27-home-') && <>
              <p className="k-hint"><a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a> · <a download href="/newry-open.json">Open address data</a></p>
              <button className="k-link" onClick={()=>setStage({...stage,addresses:stage.addresses.filter(a=>!a.uprn.startsWith('nm27-home-'))})}>Use my printed calendar instead</button>
            </>}
            {west && <WestOxfordshirePicker picker={west} change={westDay=>setStage({...stage,westDay})}/>}
            <div className="k-card k-addresses">
              {(islandStreets??stage.addresses).filter(a=>privateFile || (!cityBlock || a.uprn.startsWith('city-block-')) &&
                (!west?.ids || west.ids.has(a.uprn)) &&
                (!nedFilter || a.uprn.startsWith(nedPrefix)) &&
                (!havant || havantChoice(a.uprn,havant)) &&
                (!stage.addresses[0]?.uprn.startsWith('nl26-') || !a.uprn.startsWith('cd26-')) &&
                (!enfieldHome || a.uprn.startsWith('en26-home-')) &&
                (!cotswoldHome || a.uprn.startsWith('cd26-home-')) &&
                (!westHome || a.uprn.startsWith('wo26-home-')) &&
                (!deanHome || a.uprn.startsWith('fd26-home-')) &&
                (!wightHome || a.uprn.startsWith('iow26-home-')) &&
                (!teignHome || a.uprn.startsWith('tdc26-home-')) &&
                (!southHamsHome || a.uprn.startsWith('sh26-home-')) && (!a.uprn.startsWith('ip27-day-') || !stage.addresses[0]?.uprn.startsWith('ip27-home-')) &&
                (!stage.addresses[0]?.uprn.startsWith('nm27-home-') || a.uprn.startsWith('nm27-home-')) &&
                (!a.uprn.startsWith('kc27-area-') || !stage.addresses[0]?.uprn.startsWith('kc27-home-')) &&
                (!filterRounds || !regularDay || (a.usualWeekday??a.display.split(' · ')[0])===regularDay) &&
                (!a.uprn.startsWith('fy26-') || ((!fyldeDay || a.display.startsWith(fyldeDay+' · ')) && a.uprn.includes('-sacks-')===fyldeSacks && a.uprn.endsWith('-food')===includeFood)) &&
                (stage.gssCode!=='E07000090' || a.uprn.endsWith('-food')===includeFood)).map((addr, i) => (
                <button
                  key={addr.uprn}
                  style={{ animationDelay: `${Math.min(i, 12) * 40}ms` }}
                  className="k-address"
                  onClick={() => handleAddressSelect(addr, stage.gssCode)}
                >
                  <span>{stage.gssCode==='E07000090' && !privateFile && !havant &&
                    (havantChoice(addr.uprn,'North')?'North · ':'South · ')}
                    {!privateFile && addr.usualWeekday
                      ? <RoundPreview choice={addr} today={londonDateKey(now)}/>
                      : addr.display}
                    {!privateFile && addr.uprn.startsWith('reg26-') && addr.otherBinDate &&
                      <small style={{display:'block',marginTop:4}}>or {addr.otherBinDate}</small>}
                    {addr.postcodeConflict && <small style={{display:'block'}}>
                    Check carefully. The ONS directory lists a different postcode for this property.
                  </small>}</span>
                  <span aria-hidden>→</span>
                </button>
              ))}
            </div>
            {!privateFile && stage.addresses[0]?.uprn.startsWith('nl26-') && stage.addresses.some(a=>a.uprn.startsWith('cd26-')) &&
              <button className="k-link" onClick={()=>setStage({...stage,addresses:stage.addresses.filter(a=>a.uprn.startsWith('cd26-'))})}>Use my usual collection dates instead</button>}
            {nedFilter && stage.addresses.some(a=>!a.uprn.startsWith(nedPrefix)) &&
              <button className="k-link" onClick={()=>setShowBothAreas(true)}>Show both A and B calendars</button>}
            {havant && <button className="k-link" onClick={()=>setShowBothAreas(true)}>Show both North and South calendars</button>}
            {enfieldHome && <>
              <button className="k-link" onClick={()=>setStage({...stage,addresses:stage.addresses.filter(a=>!a.uprn.startsWith('en26-home-'))})}>Choose my normal Enfield dates instead</button>
              <p className="k-hint"><a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a> · <a download href="/enfield-open.json">Open building labels</a> · <a download href="/numbered-buildings.py">Method</a>. Contains OS data © Crown copyright and database right 2026. Source: Office for National Statistics licensed under the Open Government Licence v.3.0.</p>
            </>}
            {cotswoldHome && <>
              <button className="k-link" onClick={()=>setStage({...stage,addresses:stage.addresses.filter(a=>!a.uprn.startsWith('cd26-home-'))})}>Choose my regular dates instead</button>
              <p className="k-hint"><a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a> · <a download href="/cotswold-open.json">Open building labels</a> · <a download href="/numbered-buildings.py">Method</a>. Contains OS data © Crown copyright and database right 2026. Source: Office for National Statistics licensed under the Open Government Licence v.3.0.</p>
            </>}
            {westHome && <>
              <button className="k-link" onClick={()=>setStage({...stage,addresses:stage.addresses.filter(a=>!a.uprn.startsWith('wo26-home-'))})}>Choose my West Oxfordshire calendar instead</button>
              <p className="k-hint"><a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a> · <a download href="/west-oxon-open.json">Open building labels</a> · <a download href="/numbered-buildings.py">Method</a>. Contains OS data © Crown copyright and database right 2026. Source: Office for National Statistics licensed under the Open Government Licence v.3.0.</p>
            </>}
            {deanHome && <>
              <button className="k-link" onClick={()=>setStage({...stage,addresses:stage.addresses.filter(a=>!a.uprn.startsWith('fd26-home-'))})}>Choose my usual collection day instead</button>
              <p className="k-hint"><a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a> · <a download href="/dean-open.json">Open building labels</a> · <a download href="/numbered-buildings.py">Method</a>. Contains OS data © Crown copyright and database right 2026. Source: Office for National Statistics licensed under the Open Government Licence v.3.0.</p>
            </>}
            {wightHome && <>
              <button className="k-link" onClick={()=>setStage({...stage,addresses:stage.addresses.filter(a=>!a.uprn.startsWith('iow26-home-'))})}>Choose my usual bin day instead</button>
              <p className="k-hint"><a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a> · <a download href="/wight-open.json">Building data</a> · <a download href="/numbered-buildings.py">Method</a>. Contains OS data © Crown copyright and database right 2026. Source: Office for National Statistics licensed under the Open Government Licence v.3.0.</p>
            </>}
            {teignHome && <>
              <button className="k-link" onClick={()=>setStage({...stage,addresses:stage.addresses.filter(a=>!a.uprn.startsWith('tdc26-home-'))})}>Choose my Teignbridge calendar instead</button>
              <p className="k-hint"><a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a> · <a download href="/teignbridge-open.json">Building data</a> · <a download href="/numbered-buildings.py">Method</a>. Contains OS data © Crown copyright and database right 2026. Source: Office for National Statistics licensed under the Open Government Licence v.3.0.</p>
            </>}
            {southHamsHome && <>
              <button className="k-link" onClick={()=>setStage({...stage,addresses:stage.addresses.filter(a=>!a.uprn.startsWith('sh26-home-'))})}>Use my usual black bin dates instead</button>
              <p className="k-hint">© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a> · <a download href="/south-hams-open.json">Building data</a> · Contains OS data © Crown copyright and database right 2026 and National Statistics data © Crown copyright and database right 2026 · <a download href="/numbered-buildings.py">Method</a></p>
            </>}
            {cityBlock && <>
              <button className="k-link" onClick={()=>setStage({...stage,addresses:stage.addresses.slice(1)})}>Choose a different estate or service</button>
              <p className="k-hint">© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a> · <a download href="/city-blocks.json">Building data</a> · <a download href="/city-blocks.py">Method</a>. Contains OS data and National Statistics data © Crown copyright and database right 2026.</p>
            </>}
            {!privateFile && (stage.addresses[0]?.uprn.startsWith('ip27-home-') || stage.addresses[0]?.uprn.startsWith('shr-home-') || stage.addresses[0]?.uprn.startsWith('bwd-home-')) && <>
              <p className="k-hint"><a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a> · <a download href="/numbered-buildings.py">Database build method</a>. Contains OS data © Crown copyright and database right 2026. Source: Office for National Statistics licensed under the Open Government Licence v.3.0.</p>
              {stage.addresses.some(a=>a.uprn.startsWith('ip27-day-')) && <button className="k-link"
                onClick={()=>setStage({...stage,addresses:stage.addresses.filter(a=>a.uprn.startsWith('ip27-day-'))})}>Use my usual weekday instead</button>}
            </>}
            {stage.gssCode==='E09000033' && !privateFile && stage.addresses[0]?.uprn.startsWith('pm-') &&
              <button className="k-link" onClick={()=>search(undefined,false)}>Search by street name instead</button>}
            {['S12000036','E07000069'].includes(stage.gssCode) && !stage.addresses[0]?.uprn.startsWith('pm-') && (
              <button className="k-link" onClick={() => setStage({name:'detail', kind:'street', council:stage.councilName, postcode:stage.postcode, gssCode:stage.gssCode})}>Search by street name</button>
            )}
            <button onClick={reset} className="k-link">← Try another postcode</button>
          </div>
        )}

        {/* Stage: schedule loading */}
        {stage.name==='bolsover' && <div>
          <h2 className="k-section-title">Which Bolsover calendar do you use?
            <small>{stage.address.display} · The Christmas changes differ by area. Check your printed calendar if unsure.</small>
          </h2>
          {stage.noShared && <p className="k-hint">We couldn’t match shared holiday dates for this home. Choose your printed calendar to check its dates.</p>}
          {stage.address.derbyshireHint && stage.address.point?.postcodeMatch &&
            <p className="k-hint">{stage.address.derbyshireHint.town} · Your postcode suggests Calendar {stage.address.derbyshireHint.area==='North'?'A':'B'} ({stage.address.derbyshireHint.area}). Check your own round before choosing. <a href="/derbyshire-method.txt">Sources</a></p>}
          <button className="k-address" onClick={()=>handleAddressSelect(stage.address,'E07000033','A',undefined,stage.refresh)}>Calendar A · North, including Bolsover and Clowne</button>
          <button className="k-address" onClick={()=>handleAddressSelect(stage.address,'E07000033','B',undefined,stage.refresh)}>Calendar B · South, including South Normanton and Shirebrook</button>
          {!stage.noShared && londonDateKey(now)<=bolsoverSharedEnd && <button className="k-address" onClick={()=>handleAddressSelect(stage.address,'E07000033','shared',undefined,stage.refresh)}>I’m unsure · Show shared holiday dates only</button>}
          <button className="k-link" onClick={()=>previous ? setStage(previous) : reset()}>Choose another address</button>
        </div>}
        {stage.name === 'schedule-loading' && <Loading sublabel={stage.address} />}

        {/* Stage: schedule */}
        {stage.name === 'schedule' && (() => {
          const { data } = stage;
          // Only today-and-later London days: a cached schedule must never
          // lead with a collection that has already happened.
          const splitRound=data.gss_code==='W06000024' && data.uprn.startsWith('pm-') && !privateFile && !data.stale
            ? merthyrSplit(data.collections,londonDateKey(now)):null;
          const caddyDates=data.gss_code==='W06000024' && !privateFile && !data.stale
            ? merthyrFood(data.collections,londonDateKey(now)):[];
          const trafford=data.gss_code==='E08000009' && !privateFile && !data.stale;
          const green=trafford?traffordFood(data.collections,londonDateKey(now),stage.greenReminder??'bin'):[];
          const uplands=data.gss_code==='W06000011' && data.uprn.startsWith('sw26-') && !privateFile;
          const enfieldFood=data.gss_code==='E09000010' && data.uprn.startsWith('en26-home-') && !privateFile && !data.stale
            ? enfieldFoodReminder(data.collections,londonDateKey(now)):null;
          const stocktonWeek=data.gss_code==='E06000004' && data.uprn.startsWith('pm-') && !privateFile && !data.stale
            ? stocktonNextWeek(data.collections,londonDateKey(now)):null;
          const blackpool=data.gss_code==='E06000009' && data.uprn.startsWith('pm-') && !privateFile && !data.stale;
          const cycle=blackpool?blackpoolCycle(data.collections,londonDateKey(now)):[];
          const gardenOption=blackpool && londonDateKey(now)<=lastGardenEstimate &&
            !data.collections.some(v=>v.bin_type==='garden' && v.date>=londonDateKey(now));
          const gardenDates=gardenOption?blackpoolGarden(stage.blackpoolGarden??'',londonDateKey(now)):[];
          const matchedBags=uplands && data.collections.some(c=>c.bin_type==='recycling');
          const bridgend=data.gss_code==='W06000013' && !privateFile;
          const bridgeWeek=bridgend && !data.stale && data.uprn.startsWith('pm-')
            ? bridgendNextWeek(data.collections,londonDateKey(now)):[];
          const fyldeCaddies=data.gss_code==='E07000119' && data.provider==='binable' && !privateFile && !data.stale
            ? fyldeFoodReminders(data.collections,londonDateKey(now)):[];
          const extra=stage.fyldeFood?fyldeCaddies:stage.bridgendReminder?bridgeWeek:stage.blackpoolBins?cycle:uplands && !matchedBags?uplandsBags(data.collections,stage.uplandsWeek):stage.greenReminder?green:stage.merthyrCaddy?caddyDates:[];
          const somerset=data.gss_code==='E06000066' && !data.stale && !privateFile;
          const answered=stage.somersetDays??{};
          const questions=somerset?data.collections.flatMap(c=>{
            const q=somersetOptions(c);
            return q && q.listed>=londonDateKey(now)?[{...q,service:BIN_LABEL[c.bin_type]}]:[];
          }):[];
          const showBucks=data.gss_code==='E06000060' && data.uprn.startsWith('bucks-') && !privateFile;
          const suggestedBucks=data.collections[0]?.bucksArea??'unknown';
          const selectedBucks=stage.bucksArea??suggestedBucks;
          const visits=somerset?somersetDisplay(data.collections,answered)
            : showBucks?data.collections.map(c=>({...c,bucksArea:selectedBucks})):data.collections;
          const days = upcomingCollectionDays([...visits,...extra,...gardenDates], now);
          const later=data.gss_code==='E09000017' && data.provider==='uk-bin-day'
            ? upcomingCollectionDays(data.laterTimetable??[],now) : [];
          const first = days[0];
          const rest = days.slice(1);
          const months = rest.length>=12 ? rest.filter(({dateKey},i)=>
            !i || rest[i-1].dateKey.slice(0,7)!==dateKey.slice(0,7)) : [];
          const today = londonDateKey(now);
          const disputed=data.gss_code==='E06000018' && today<='2027-01-02' && data.newYearConflict?.length
            ? data.newYearConflict.map(type=>type==='general'?'General waste':'Recycling').join(' and ') : null;
          const windows = data.collectionWindows?.filter(w => w.second >= londonDateKey(now)) ?? [];
          const denbighshire=stage.weekdayOnly && data.gss_code==='W06000004';
          const northMap=data.gss_code==='S12000021' && data.uprn.startsWith('na-');
          const round=data.uprn.startsWith(data.gss_code+'-') ? residentInfo(data.gss_code) : null;
          const southTyne=data.gss_code==='E08000023';
          const wolves=data.gss_code==='E08000031';
          const gedling=data.gss_code==='E07000173' && data.uprn.startsWith('gd-');
          const broxtowe=data.gss_code==='E07000172' && data.uprn.startsWith('bx-');
          const regionalPicker=broxtowe||data.gss_code==='E07000193'||data.gss_code==='E06000024'||data.gss_code==='E08000010';
          const wolvesHoliday=wolves && today<='2026-12-31' && data.collections.some(c=>
            c.bin_type!=='garden' && new Date(c.date).getUTCDay()===5);
          const providerPoint=data.uprn.startsWith('pm-');
          const olderCalendar=!privateFile && olderProviderCalendar(data,now);
          const hollandGaps=providerPoint && data.gss_code==='E07000140' && !data.stale && !privateFile
            ? southHollandGaps(data.collections,today) : [];
          const horizon=data.provider==='binable' ? binableHorizon(data.collections,today,data.gss_code)
            : providerPoint && serviceHorizon(data.gss_code,data.collections,today);
          const matchedCalendar=providerPoint && data.gss_code==='E08000034' && data.collections.some(c=>c.dateSource==='calendar');
          const leedsOpen=data.gss_code==='E08000035' && data.uprn.startsWith('lds-open-') && !privateFile;
          const notice = leedsOpen
            ? <>Black and green bins only. <a href="https://datamillnorth.org/dataset/household-waste-collections-ep6lz">Household waste collections</a> © Leeds City Council {data.cached_at.slice(0,4)}, published {formatCollectionDate(data.cached_at.slice(0,10))}. Licensed under the <a href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/">Open Government Licence v3</a>.</>
            : data.gss_code==='E08000024' && data.uprn.startsWith('sun-') && !privateFile
            ? 'Upcoming household waste and recycling from Sunderland City Council for this address. Garden waste and other services are separate.'
            : data.gss_code==='E06000043' && !data.provider && !privateFile
            ? 'Next collections from Brighton & Hove City Council. Garden waste is for subscribers only.'
            : stage.street ? <>Council calendar {stage.street.name} for <a href={stage.street.url}>your street</a>. Put bins out by 7am. Green bins are for subscribers only. Shared bins may differ.</>
            : matchedBags
            ? <>Uplands · This home matched green week on 23 December. MY BIN.DAY listed bag colours through 10 February for this postcode and house number. The <a href="https://swanseabaynews.com/bin-day-christmas-changes-in-swansea-npt-and-carmarthenshire/">holiday timetable</a> moves pink week from 30 to 31 December. Food dates from January are weekly estimates. Keep paper separate from metal, glass and foil.</>
            : data.uprn.startsWith('iow26-home-')
            ? <>Isle of Wight · Rubbish and recycling dates matched a MY BIN.DAY postcode and house number check on 18 December. Weekly food waste dates are estimated. Put bins out by 7am.</>
            : data.uprn.startsWith('tdc26-home-')
            ? <>Teignbridge · The next food, paper and refuse dates checked on 18 December matched one council calendar. Dates through March follow that calendar. Garden waste is for subscribers only. Put bins out by 6am.</>
            : data.uprn.startsWith('en26-home-')
            ? <>Enfield · Partial dates from MY BIN.DAY, checked by postcode and house number on 19 December. {data.collections.some(c=>c.usualDate)
              ? data.collections.filter(c=>c.usualDate).map(c=><span key={c.bin_type}>The lookup listed {c.bin_type==='general'?'rubbish':'recycling'} on {formatCollectionDate(c.usualDate!)}. The <a href="https://www.enfield.gov.uk/services/rubbish-and-recycling/christmas-and-new-year-rubbish-and-recycling-collections">council timetable</a> moves that date to {formatCollectionDate(c.date)}.</span>)
              : data.collections.some(c=>c.bin_type==='recycling')
              ? 'Rubbish is omitted because the reported day could not be confirmed.'
              : 'Recycling is omitted because the reported day conflicts with the holiday timetable.'} The household dates exclude later food visits and garden waste.</>
            : data.uprn.startsWith('en26-') && data.uprn.endsWith('-food')
            ? 'Enfield · Food only, based on your usual weekday. Your address has not been checked. Dates for 21–23 December are estimates. The holiday timetable covers 24 December to 9 January.'
            : data.uprn.startsWith('wo26-home-')
            ? <>West Oxfordshire · MY BIN.DAY matched rubbish and food on {data.postcode.replace(/\s/g,'')==='OX73ST'?'22 December and recycling on 30 December':'24 December'} by postcode and house number. Checked 19 December. Other dates follow the matching council calendar, including holiday changes. Garden waste is for subscribers only. Put bins out by 6am.</>
            : data.uprn.startsWith('fd26-home-')
            ? <>Forest of Dean · MY BIN.DAY matched rubbish, recycling and food for {data.collections.find(c=>c.dateSource==='calendar')?.date==='2026-12-28'?'28 December':'23 December'} by postcode and house number on 19 December. Other dates follow the <a href="https://fdean.gov.uk/binday">weekly holiday timetable</a>. No garden dates. Put bins out by 7am.</>
            : data.uprn.startsWith('fd26-')
            ? <>Forest of Dean · <a href="https://fdean.gov.uk/binday">Holiday timetable</a> through 2 January. Your address has not been checked. {data.uprn.includes('-weekly-') && 'Black bin dates excluded. '}
              {data.uprn.endsWith('2026-12-25') || data.uprn.endsWith('2027-01-01')
                ? 'Both Friday recycling visits move to Saturday 2 January. Friday food dates are unknown.'
                : 'Weekly food follows your unchanged collection day.'} No garden dates. Put bins out by 7am.</>
            : data.uprn.startsWith('cd26-home-')
            ? <>Cotswold · Only dates matched by postcode and house number on MY BIN.DAY and the <a href="https://news.cotswold.gov.uk/news/check-your-festive-waste-and-recycling-collections">district timetable</a> are shown. Checked 19 December. Weekly food visits may be missing. Garden waste is excluded.</>
            : data.uprn.startsWith('cd26-')
            ? <>Cotswold · <a href="https://moretoninmarshtowncouncil.gov.uk/news/reminder-cotswold-district-council-christmas-waste-collection-dates">Holiday dates through 8 January</a> follow your selection. Your address has not been checked. Garden waste is excluded. {data.uprn.endsWith('-2') && 'Only food dates are shown.'}</>
            : data.uprn.startsWith('bucks-')
            ? <>Buckinghamshire · The <a href="https://www.buckinghamshire.gov.uk/waste/christmas-collections/">festive timetable</a> gives revised dates through 16 January. Bin types follow your selection. Household dates are unverified. Garden collections are paused until 25 January.</>
            : data.uprn.startsWith('mea-home-')
            ? <>Checked 18 December 2026, through {formatCollectionDate(data.collections[data.collections.length-1].date)}.{' '}
              {['BT40 1PS','BT40 2RX'].includes(data.postcode)
                ? <>Larne area · The council lists black, brown and <a href="https://midandeastantrim.gov.uk/article/1601/Blue-bin-Larne-only">blue bins</a>. Only remaining dates are shown.</>
                : 'Black and brown bins only. Bryson recycling boxes are on a separate timetable and are missing here.'}</>
            : data.uprn.startsWith('nm27-home-')
            ? 'Matched to a checked home. THURS Z1 council calendar checked 18 December 2026, through 22 April 2027. Brown bins take food and garden waste.'
            : data.uprn.startsWith('shr-home-')
            ? <>Shropshire household calendar checked 18 December 2026. General waste and recycling only, through {formatCollectionDate(data.collections[data.collections.length-1].date)}. Put bins out by 7am. Check garden waste separately.</>
            : data.uprn.startsWith('bwd-')
            ? <>{data.uprn.startsWith('bwd-home-')?'Matched to a checked home.':'You chose this calendar. Your home has not been checked.'} Blackburn with Darwen dates checked 18 December 2026, shown through {formatCollectionDate(data.collections[data.collections.length-1].date)}. Put the food caddy out with your bin by 7am. Check garden waste separately.</>
            : data.uprn.startsWith('ip27-')
            ? <>{data.uprn.startsWith('ip27-home-')?'Ipswich street calendar. Shared bins may differ. Brown bins are for subscribers only.':'Ipswich festive dates for your chosen weekday. Check garden collections separately.'} Dates shown through {formatCollectionDate(data.collections[data.collections.length-1].date)}. Put bins out by 6am. <a href="https://www.ipswich.gov.uk/waste-and-recycling/household-waste-and-recycling-collections-christmas-and-new-year-202627">Council timetable</a></>
            : data.gss_code==='E07000010'
            ? 'Dates from the Fenland Bins app service. The calendar covers a limited period. Brown bins need a subscription.'
            : gedling ? 'Gedling’s four-week collection list for your selected address.'
            : broxtowe ? 'Next collection for each bin listed by Broxtowe. The council includes bank holiday changes.'
            : data.gss_code==='E07000148' && data.uprn.startsWith('nor-')
            ? 'Norwich household calendar. Food waste is collected on both weeks. The dates include bank holiday changes. Garden subscriptions are separate.'
            : data.provider==='binable'
            ? (data.gss_code==='S12000036'?<>Dates via Binable. Colours follow Edinburgh’s <a href="https://www.edinburgh.gov.uk/recycling-3/individual-kerbside-collections">individual kerbside guide</a>. Shared bins may differ. {data.collections.some(c=>c.bin_type==='glass')?
                <>Glass on 23 December matches the <a href="https://www.edinburgh.gov.uk/downloads/file/30262/wednesday-2-kerbside-calendar">council’s Wed_2 calendar</a> and the recycling date for this address.</>:
                'Glass may be missing.'}
                {today<='2027-01-04' && <> No collections on 25 December or 1 January. For affected Friday rounds, put wheelie bins and glass boxes out on {today<='2026-12-28'?'27 December or 3 January':'3 January'} for Sunday or Monday collection. Friday food moves to {today<='2026-12-28'?'28 December or 4 January':'4 January'}. City-centre red and blue boxes and recycling gull-proof sacks move to Saturday. </>}
                {data.collections.some(c=>c.bin_type==='food') && 'Weekly organic visits during the garden pause are shown as food.'} {data.collections.some(c=>c.notes==='Organic waste (type unconfirmed)') && 'Other organic visits are unconfirmed.'} {today<='2027-01-12' && <> Brown garden bins are <a href="https://www.edinburgh.gov.uk/festivedates">paused from 14 December to 12 January</a>.</>}</>:
              data.gss_code==='E07000119'?'Partial dates via Binable for Fylde. Food dates are unconfirmed. Recycling is shown only where paper and mixed dates agree. Garden dates apply to subscribers only. Sack and shared services may differ.':
              data.gss_code==='E06000060'?'Next dates via Binable for your selected address. '+
                (data.collections[0]?.bucksArea==='south'?'South Buckinghamshire colours are standard guidance. Only rubbish, recycling and organic dates are shown. ':'North Buckinghamshire colours are standard guidance. ')+
                'Organic collections during the garden pause are shown as food. Check garden waste separately.':
              data.gss_code==='E09000010'?'Partial dates via Binable. Only reported rubbish and recycling visits are shown. Food and garden waste are excluded.'+
                (today<='2027-01-09'?' Use the festive timetable for 25 December to 9 January.':''):
              data.gss_code==='E07000225'?'Next dates via Binable. Check the orange-lidded food bin separately as its day may differ. Garden waste is for subscribers only. The council has not independently confirmed this address match.':
              data.gss_code==='E07000086'?'Next dates via Binable. Food is collected weekly. Only reported dates are shown. Garden waste requires a subscription and pauses for two weeks over Christmas and New Year. Shared bins may differ.':
              data.gss_code==='E06000043'?'Dates via Binable. Garden collections may be missing.'+
                (today<='2027-01-03'?' Garden waste pauses from 19 December to 3 January.':'')+
                (data.collections.some(c=>c.bin_type==='other')?' Organic waste may mean food or garden waste. Confirm the service before putting it out.':''):
              data.gss_code==='E08000039'?'Next date for each bin via Binable. More dates may be available from Sheffield.':
              (['E06000018','E08000021'].includes(data.gss_code)?'Dates from ReCollect via Binable.':'Dates via Binable.')+
              ' Check the address carefully. The council has not independently confirmed the match. Extra services may be missing.')
            : data.provider==='uk-bin-day' && weekdayCalendar(data.gss_code)
            ? 'Matched dates agree with UK Bin Day and the council timetable. Council holiday changes take priority.'+
              (data.gss_code==='E09000023' && data.collections.some(c=>c.bin_type==='garden')?' Garden waste is for subscribers only.':'')
            : data.provider==='uk-bin-day' && data.gss_code==='E09000017'
            ? 'The next dates match UK Bin Day and the council timetable. Later weekly dates are estimates. Flats and businesses may have different arrangements.'
            : data.provider==='uk-bin-day'
            ? 'Partial calendar via UK Bin Day. Green bin and food caddy dates are missing from the feed. Bin colours have not been independently checked for this property.'+
              (data.traffordBlueConflict && today<='2026-12-28'?' A blue bin entry for 28 December conflicts with Trafford’s Friday holiday timetable and has been left out. Check your council calendar.':'')
            : data.rotherCopy && data.gss_code==='E07000064'
            ? <>Next dates from <a href="https://www.rother.gov.uk/whenismybinday">Find My Nearest</a> © Rother District Council. Checked {formatCollectionDate(data.cached_at.slice(0,10))} {data.cached_at.slice(0,4)}. {(['general','recycling','food'] as const).map(type=>data.collections.some(c=>c.bin_type===type && c.date>=today)?null:
              <strong key={type}>{BIN_LABEL[type]} · next date unknown. </strong>)}No garden date was listed. Later visits are unknown. Use the <a href="https://www.rother.gov.uk/rubbish-and-recycling/what-can-i-put-in-my-bins/">container</a> issued to your home. Shared bins can differ. Check for changes before putting bins out.</>
            : matchedCalendar
            ? 'The next grey and green dates from UK Bin Day match one Kirklees timetable. Later visits marked “Calendar” come from that printed timetable and may change.'
            : providerPoint
            ? data.gss_code==='E07000193'
              ? 'Dates via UK Bin Day. Blue bags and bins are listed separately. Later dates may be missing.'
              : data.gss_code==='E06000004'
              ? 'Partial dates via UK Bin Day. Grey caddy reminders follow listed recycling days and matching festive rubbish days. They use Stockton’s weekly food timetable.'
              : data.gss_code==='E07000221'
              ? 'Dates via UK Bin Day. Garden waste needs a permit and may be missing from this calendar.'
              : data.gss_code==='E06000037'
              ? 'Dates via UK Bin Day. Only the next visit per service may be shown. Later visits may be missing.'
              : data.gss_code==='W06000024'
              ? 'Dates via UK Bin Day. The council timetable covers a postcode. Rubbish and recycling can fall on different weekdays. '+merthyrChanges+
                (today<'2027-03-29'?' Garden waste resumes from 29 March 2027.':'')
              : data.gss_code==='E07000171'
              ? 'Dates via UK Bin Day. Glass can have a different collection day. Check your selected address carefully.'
              : data.gss_code==='W06000004'
              ? 'Next dates via UK Bin Day, not independently confirmed. Later visits may be missing. Garden waste needs a subscription.'
              : data.gss_code==='E09000013'
              ? 'Next dates via UK Bin Day. Communal services may differ.'+(data.collections.some(c=>c.dateSource==='holiday')?' Dates moved for Christmas or New Year follow the borough timetable.':'')
              : data.gss_code==='E06000057'
              ? 'General waste and recycling via UK Bin Day. Other services may be missing.'
              : data.gss_code==='E07000143'
              ? 'Dates via UK Bin Day. Garden waste is for subscribers and may have a different collection day.'
              : data.gss_code==='E07000135'
              ? 'Next collections via UK Bin Day. The council calendar may include later dates.'
              : data.gss_code==='E07000131'
              ? 'Next black and blue-lidded bin dates via UK Bin Day. Garden waste is separate.'
              : data.gss_code==='E07000088'
              ? 'Household waste and recycling dates via UK Bin Day. Other collections may be missing.'
              : data.gss_code==='E07000089'
              ? 'Dates via UK Bin Day. Later dates may change and some services may end earlier than others. Garden collections need a subscription.'
              : data.gss_code==='E07000136'
              ? 'Next date for each bin via UK Bin Day, unconfirmed for this home. Further visits may fall between these dates. Brown bins need a valid garden subscription.'
              : data.gss_code==='E09000033'
              ? 'UK Bin Day dates match Westminster’s estimated kerbside timetable for this street over the next two weeks. Communal bins may differ. Put bags out up to 30 minutes before the collection period.'
              : data.gss_code==='S12000008'
              ? 'Dates via UK Bin Day, unconfirmed for this home. Put food out with general waste only after your changeover week. Garden waste requires a permit.'
              : data.gss_code==='S12000030'
              ? 'Dates via UK Bin Day, unconfirmed for this home. Brown bins pause from 21 December to 3 January. Garden waste requires a permit. Glass dates may be missing.'
              : data.gss_code==='E07000069'
              ? 'Castle Point street dates via UK Bin Day. Garden waste needs council sacks or a subscribed bin. Garden collections pause over Christmas.'
              : data.gss_code==='E08000037'
              ? 'Household and recycling dates via UK Bin Day. These visits are unconfirmed for this home. Other services may be missing.' +
                (today<='2026-12-28'?' No collection on Monday 28 December. No replacement date has been confirmed.':'') +
                (today<='2027-01-02'?' Friday rounds move from 25 December to 27 December and from 1 January to 2 January.':'')
              : data.gss_code==='W06000018'
              ? 'Dates via UK Bin Day, unconfirmed for this home. The provider groups food and garden waste together. Check winter garden collections separately.'
              : data.gss_code==='E07000107'
              ? 'Dates via UK Bin Day. Dartford includes holiday changes in its timetable. Today’s collections may be missing.'
              : data.gss_code==='E08000024'
              ? 'Next household and recycling visits via UK Bin Day. These dates have not been independently checked for your home. Other services may be missing.'
              : data.gss_code==='E07000113'
              ? 'Next refuse and recycling dates via UK Bin Day, unconfirmed for this home. Swale asks households to put food out alongside those bins. Garden waste is separate.'
              : data.gss_code==='E07000106'
              ? 'Dates via UK Bin Day. We could not confirm this calendar with Canterbury City Council. Today’s collections may be missing.'
              : data.gss_code==='E08000010'
              ? 'Next visit for each bin via UK Bin Day. Today’s collections may be missing. Check your address carefully.'
              : data.gss_code==='E09000030'
              ? 'Household dates via UK Bin Day. Follow street signs for timed collections.' +
                (today<='2027-01-04'?' Some dates conflict. Christmas changes use the borough timetable where later visits confirm the weekday. Unresolved visits are omitted.':'')
              : data.gss_code==='E07000122'
              ? 'UK Bin Day’s bin sequence matches the Pendle '+(data.collections.find(c=>c.bin_type==='general')?.notes ?? 'calendar')+'. Check your zone. Food follows the main bins. Green bins are for subscribers only.'+(today<='2027-01-02'?' Dates include the council’s Christmas changes.':'')
              : data.gss_code==='E07000125'
              ? 'Refuse and recycling via UK Bin Day match the council timetable. Food caddy dates follow the council calendar. Check your own calendar for separate paper and container weeks. Garden waste is separate.'
              : data.gss_code==='E07000228'
              ? 'Dates via UK Bin Day for the selected property. Garden waste is for subscribers only.'+
                (today<'2027-01-08'?' Garden collections pause from 24 December and resume on 8 January.':'')
              : numberedArea(data.gss_code)
              ? 'Dates via UK Bin Day for a home matched using open mapping. Check your address carefully. Later dates may be missing.'
              : data.gss_code==='E07000134'
              ? 'Next visits via UK Bin Day. '+(data.collections.some(c=>c.bin_type==='recycling')
                ? 'Several recycling containers can be due together. Later collections may be missing.'
                : 'Recycling dates are missing. Your recycling may be collected on a different day.')
              : data.bolsoverCalendar==='shared'
              ? 'Only holiday visits listed on both Bolsover calendars. Recycling dates differ. Check your printed calendar for recycling and January collections. Weekday based on UK Bin Day. This home’s round is unconfirmed.'
              : data.gss_code==='E07000033'
              ? (data.bolsoverCalendar?'Calendar '+data.bolsoverCalendar+' selected. ':'') +
                'Dates via UK Bin Day. Check your printed calendar. This home’s round is unconfirmed. ' +
                (data.collections.some(c=>c.dateSource==='holiday')?'Holiday dates follow your chosen calendar. Later dates may be missing. ':'') +
                'Food and garden dates may be missing.'
              : data.gss_code==='E08000028'
              ? 'Dates via UK Bin Day. These dates have not been independently confirmed for this property.'
              : data.gss_code==='E07000041'
              ? 'Next visits via UK Bin Day. '+(data.collections.some(c=>c.bin_type==='food' && c.dateSource==='calendar')
                ? 'The council checker confirmed the food waste date shown. '
                : 'Food waste may be missing or collected separately. ')+
                (today<'2027-01-25'?'Garden waste pauses until 25 January. ':'')+'Garden collections require a subscription or paid sacks.'
              : data.gss_code==='E07000040'
              ? 'Next collections via UK Bin Day. Each service shows its own next date. Later recycling and food collections may fall before the refuse date.'
              : data.gss_code==='W06000013'
              ? 'Next dates via UK Bin Day, not independently confirmed. Food waste is part of kerbside recycling. Specialist collections are excluded. Communal collections can differ.'
              : data.gss_code==='E08000025'
              ? 'Dates via UK Bin Day. Some services may be missing. Check for disruption before putting your bins out.'
              : data.gss_code==='E07000140'
              ? <>Dates via UK Bin Day. Put the orange food caddy beside your main bin each week. Reminders follow <a href="https://www.sholland.gov.uk/article/30463/Your-collection-schedule">South Holland’s timetable</a>. {data.collections.some(c=>c.colour==='purple' && c.dateSource==='calendar')
                  ?'Paper and food on 28 December match a separate MY BIN.DAY check for this home.'
                  :data.collections.some(c=>c.colour==='purple')?'The Friday paper and food collection moves to Saturday 2 January.':'Paper and card dates may be missing.'} Garden waste requires a subscription.</>
              : data.gss_code==='S12000011' && today<'2027-01-08'
              ? 'UK Bin Day dates are unconfirmed. Brown bins pause from 25 December through 7 January. For the two holiday Fridays, put bins out from 7am on the following Saturday. Pickup may be later.'
              : data.gss_code==='S12000028' && today<='2027-01-03'
              ? 'Dates via UK Bin Day. Follow any council letter for your home. On the two holiday weekends, Saturday food caddy dates are reminders. Pickup may be on Sunday.'
              : ['S12000028','S12000011','S12000047'].includes(data.gss_code)
              ? 'Dates via UK Bin Day for your selected location. These dates have not been independently confirmed.'
              : data.gss_code==='E06000009'
              ? 'Short calendar via UK Bin Day. The first two visits may not cover every bin. Garden collections may be missing.'
              : data.gss_code==='E06000007' && data.collections.some(c=>c.bin_type==='food' && c.dateSource==='calendar')
              ? 'Bin dates via UK Bin Day. Food reminders follow the council’s weekly timetable and holiday changes on listed bin days. Garden waste needs a subscription.'
              : ['E06000007','E07000064'].includes(data.gss_code)
              ? 'Partial dates via UK Bin Day. Food waste and subscription collections may be missing. Check your council calendar for these services.'
              : data.council+' dates via UK Bin Day for the selected map point. Each service can have a different last date. No later visits have been calculated.'
            : wolvesHoliday
            ? 'Friday changes missing from the calendar below. General waste and food due 25 December move to 23 December, recycling and food to 24 December. For 1 January, use 30 December for general waste and food or 31 December for recycling and food. Check which bin is due.'
            : (residentCode(data.gss_code) && !round) || southTyne && !data.uprn.startsWith('E08000023-') ? null : northMap
            ? 'North Ayrshire Council open data from '+formatCollectionDate(data.cached_at.slice(0,10))+'. Next published dates for your selected location only.'+
              (data.northArea==='arran'?' Arran uses a single blue bin for mixed recycling.'+
                 (data.collections.some(c=>c.dateSource==='holiday')?' The council’s festive timetable moves your usual collection one day later.':''):
                today<='2027-01-10'?' Brown bins pause from 25 December 2026 through 10 January 2027.':'')
            : stage.weekdayOnly
            ? 'Your address has not been checked. Holiday dates use the published timetable for your usual weekday. Other dates are estimated. '+
              (data.gss_code==='W06000023' && data.address.startsWith('Friday') && today<='2027-01-03'
                ? 'The 1 January round moves to 2 or 3 January. That weekend is omitted. Check your address with Powys from 28 December. ':'')+
              (data.collections.some(c=>c.bin_type==='general')?'Refuse dates depend on the cycle you chose.':'Refuse dates are not included.')
            : data.gss_code === 'S12000017' && londonDateKey(now)<='2027-01-01'
            ? 'Highland Christmas changes for 2026. Collections due on 25 December move to 21–24 December. Those due on 1 January move to 29–31 December. The council gives no exact day for these collections.'
            : data.gss_code==='E09000016'
            ? 'For kerbside collections, use orange sacks for recycling and black sacks for rubbish. Communal bins may differ.'
            : data.gss_code==='E07000208' && today<='2027-01-03'
            ? 'Holiday dates follow the Epsom and Ewell timetable. Garden waste collections pause from 21 December to 3 January.'
            : data.uprn.startsWith('wal26-') && data.collections[0]?.dateSource==='estimate'
            ? <>Estimated every two weeks from your December date. Walsall says only Friday rounds move. Your address has not been checked. No extra bags on this round.</>
            : data.uprn.startsWith('sh26-home-')
            ? <>South Hams District Council · <a href="https://waste.southhams.gov.uk/">Find your Recycling and Waste collection day</a>. {data.southHamsCheck && <>Checked {new Date(data.southHamsCheck.verified).toLocaleDateString('en-GB',{dateStyle:'long',timeZone:'Europe/London'})}. {data.southHamsCheck.hasRefuse===false?'The council listed recycling only. Black bin date unknown. Later recycling dates follow the holiday timetable.':'The council listed one recycling date and one black bin date. Later visits use the holiday timetable and fortnightly black bin pattern.'}</>} Food dates are weekly reminders. Garden collections are paused.</>
            : data.gss_code===CITY_CODE && data.uprn.startsWith('city-block-')
            ? <>Estimated dates for your address from the <a href="https://www.cityoflondon.gov.uk/services/waste-and-recycling/household-waste-and-recycling/your-waste-collection-services">City estate timetable</a>. No collections on Sundays or bank holidays. Check local notices for changes.</>
            : dateNotice(data.gss_code);
          const brentwood=data.gss_code==='E07000068';
          const towerGap=providerPoint && data.gss_code==='E09000030' && today<='2027-01-04';
          const pendle=data.gss_code==='E07000122';
          const rossendale=data.gss_code==='E07000125';
          const dundee = data.gss_code === 'S12000042';
          const midlothian = data.gss_code === 'S12000019';
          const perth=data.gss_code==='S12000048';
          const powys = data.gss_code === 'W06000023';
          const edinburgh = data.gss_code==='S12000036';
          const thursdays=edinburgh && data.provider==='binable'
            ? data.collections.filter(c=>c.date>=today).map(thursdayDispute).filter(c=>c!==undefined) : [];
          const bucks = data.gss_code==='E06000060' && (data.provider==='binable'||data.uprn.startsWith('bucks-'));
          const rutland = data.gss_code==='E06000017';
          const city=data.gss_code===CITY_CODE?cityService(data.postcode,data.uprn):undefined;
          const scilly = data.gss_code==='E06000053';
          const derry = data.gss_code === 'N09000005';
          const fulham = data.gss_code === 'E09000013';
          const sandwell = data.gss_code==='E08000028';
          const halfSixRound=data.uprn.startsWith('gy26-') || data.uprn.startsWith('wal26-');
          const printedRound=leedsOpen || ['cd26-','gy26-','sh26-','en26-','wal26-','fd26-','wo26-'].some(prefix=>data.uprn.startsWith(prefix));
          const earlyKerbside = data.gss_code==='E07000225' || data.uprn.startsWith('wo26-') || data.uprn.startsWith('tdc26-') || data.uprn.startsWith('sw26-') || gedling || data.uprn.startsWith('ip27-') || ['E07000033','E07000221','E06000037','E07000171','E07000089','E07000107','E07000106','E06000027','E06000066','E07000040','E07000134'].includes(data.gss_code);
          const newry = data.gss_code === 'N09000010';
          const eastCambsBags = data.gss_code === 'E07000009' && data.collections.some(c => c.notes?.includes('bags ('));
          const southAyr=data.gss_code==='S12000028';
          const caddyReminder=southAyr && first?.collections.some(c=>c.bin_type==='food' && c.dateSource==='holiday');
          const putOutOnly=data.gss_code==='S12000011' && first?.collections.some(c=>c.dateSource==='holiday');
          const reminderOnly=(trafford && first?.collections.length===1 && first.collections[0].bin_type==='food') || putOutOnly || (caddyReminder && first?.collections.length===1);
          const derbyshireEstimate=data.uprn.startsWith('ned26-');
          const brighton=data.gss_code==='E06000043' && !privateFile;
          const brightonShared=brighton && data.collections.some(c=>c.notes==='Shared food waste');
          const brightonCaddy=brighton && !brightonShared && first?.collections.some(c=>c.bin_type==='food'||c.bin_type==='other');
          const firstStatus = first ? collectionStatus(first.dateKey, now, putOutOnly || derbyshireEstimate ? 1440 : brighton ? (brightonShared ? 1440 : brightonCaddy ? 300 : 360) : southAyr ? 345 : sandwell || data.gss_code==='E07000137' || data.gss_code==='E09000010' || data.gss_code==='E07000136' || data.gss_code==='W06000018' || data.gss_code==='E07000113' || data.gss_code==='E07000140' ? 330 : round ? round.cutoff : city ? (city.cutoff ?? 1440) : rossendale ? 405 : scilly ? 510 : (data.gss_code==='E08000037' || data.gss_code==='E08000024' || southTyne || perth || powys || dundee || brentwood) ? 450 : (newry || edinburgh || earlyKerbside || fulham) ? 360 : (denbighshire || eastCambsBags || data.gss_code==='W06000004' || halfSixRound || data.gss_code==='E07000086' || data.gss_code==='E06000007' || data.gss_code==='E07000143' || data.gss_code==='E07000135' || data.gss_code==='S12000008' || midlothian || bucks || rutland || wolves || regionalPicker) ? 390 : undefined) : null;
          const labelFor = (c: BinCollection) => collectionLabel(data.gss_code, c) +(weekdayCalendar(data.gss_code) && data.provider==='uk-bin-day'
            ? (c.dateSource==='calendar'?' · Matched date':'')
            : data.gss_code==='E09000017' && data.provider==='uk-bin-day'
            ? (c.dateSource==='calendar'?' · Matched date':'')
            : ((providerPoint && !fulham) || data.provider==='uk-bin-day' || data.gss_code==='E07000208') && c.dateSource==='holiday'?' · Holiday timetable':matchedCalendar && c.dateSource==='calendar'?' · Calendar':stage.weekdayOnly
            ? (c.dateSource==='holiday'?' · Holiday timetable':' (estimated)'):'');
          const firstBinTypes = first ? first.collections.map(labelFor) : [];
          const westminster=data.gss_code==='E09000033';
          const timedStreet=westminster || data.gss_code==='E09000030';
          const punchline = data.gss_code!=='E07000140' && !brighton && !trafford && !southAyr && data.gss_code!=='E07000086' && !printedRound && !data.uprn.startsWith('nl26-') && data.gss_code!=='E06000046' && !data.uprn.startsWith('kc27-') && !data.uprn.startsWith('reg26-') && !data.uprn.startsWith('pr26-') && !data.uprn.startsWith('fy26-') && !derbyshireEstimate && !putOutOnly && !regionalPicker && !wolves && !round && !southTyne && !pendle && !brentwood && !rossendale && !perth && !northMap && !stage.weekdayOnly && !timedStreet && !city && !edinburgh && !rutland && !bucks && !scilly && !powys && !dundee && !midlothian && !newry && !sandwell && !earlyKerbside && data.gss_code!=='E07000143' && data.gss_code!=='E07000135' && !fulham && !derry && !eastCambsBags && !windows.length && first && firstStatus ? punchlineFor(firstStatus, firstBinTypes, first.dateKey) : null;
          const isToday = firstStatus === 'today-before-cutoff' || firstStatus === 'today-after-cutoff';
          const firstDiff = first ? daysBetween(today, first.dateKey) : 0;
          const tone =
            firstStatus === 'today-after-cutoff' ? 'late'
              : firstStatus === 'today-before-cutoff' ? 'today'
                : firstStatus === 'tomorrow' ? 'tomorrow'
                  : 'upcoming';
          const firstParts = first ? dateParts(first.dateKey) : null;
          const bigWhen = !first ? '' : isToday ? 'Today' : firstStatus === 'tomorrow' ? 'Tomorrow'
            : firstDiff < 7 ? firstParts!.weekday : `${firstParts!.day} ${firstParts!.month}`;

          return (
            <div>
              {/* Where */}
              <div className="k-where">
                <span className="k-where-pin"><PinIcon /></span>
                <div>
                  <p className="k-council">{surreyLabel(data.gss_code,data.council,today)}</p>
                  <p className="k-address-line">{data.address}</p>
                </div>
              </div>

              {data.gss_code==='E07000033' && (data.bolsoverCalendar==='shared' || stage.bolsover) && today<=bolsoverSharedEnd && !stage.paused &&
                <div className="k-card k-message">
                  {data.bolsoverCalendar==='shared' && <p>Both calendars list the dates below. Recycling depends on your printed calendar.</p>}
                  <button className="k-link" onClick={()=>setStage({name:'bolsover',refresh:false,bolsover:stage.bolsover,
                    address:(previous?.name==='addresses' && previous.gssCode===data.gss_code &&
                      previous.addresses.find(a=>a.uprn===data.uprn && a.postcode===data.postcode)) ||
                      {uprn:data.uprn,display:data.address,postcode:data.postcode}})}>{data.bolsoverCalendar==='shared'?'Choose Calendar A or B for recycling':'Change Bolsover calendar'}</button>
                </div>}
              {!printedRound && !data.uprn.startsWith('nl26-') && ['E07000079','E07000080','E07000181'].includes(data.gss_code) && <p className="k-hint">The council lists the weekday, day and month. We match those to the next matching date within 60 days.</p>}
              {thursdays.length>0 && <section className="k-card k-message" aria-label="Conflicting bin types">
                <h2>Check which bin is due</h2>
                <p>Binable and the <a href={thursdays[0].url}>{thursdays[0].community?'Liberton Association’s unofficial':'council’s'} {thursdays[0].code} street calendar</a> disagree. Check your household calendar before putting a bin out.</p>
                {thursdays.map(row=><p key={row.date}>
                  <strong>{formatCollectionDate(row.date)}</strong><br/>
                  {row.community?'Liberton Association':'Council'} · {row.comparison}<br/>Binable · {row.provider}
                </p>)}
              </section>}
              {disputed && <section className="k-card k-message" aria-label="Conflicting collection dates">
                <h2>Check your New Year collection</h2>
                <p>The calendar lists {disputed.toLowerCase()} on both Friday 1 January and Saturday 2 January. We can’t confirm which date applies, so both are excluded from the schedule below.</p>
              </section>}
              {windows.length > 0 && (
                <section className="k-card k-message" aria-label="Holiday collection dates">
                  <h2>Holiday collections</h2>
                  {data.gss_code==='E07000136'
                    ? <p>The council gives a range for paper and card normally due on 28 December. No exact day is confirmed.</p>
                    : <p>Put bins out on the first day and leave them out until collected.</p>}
                  {windows.map(w => (
                    <p key={w.first}>
                      <strong>{formatCollectionDate(w.first)} {data.gss_code==='E07000136'?'to':'or'} {formatCollectionDate(w.second)}</strong>
                      <br />{w.services.join(' · ')}
                    </p>
                  ))}
                </section>
              )}
              {notice && (
                <div className="k-card k-message">
                  <p>{notice}</p>
                  {leedsOpen && <button className="k-link" onClick={()=>search(undefined,false,data.postcode)}>Check for changes, brown bins and later dates</button>}
                  {horizon && <p>{horizon}</p>}
                </div>
              )}
              {hollandGaps.length>0 && <section className="k-card k-message" aria-label="South Holland estimates">
                <strong>Estimated visits between listed dates</strong>
                <p>These follow the four-week cycle. Include your food caddy. Check your printed calendar before putting bins out.</p>
                {hollandGaps.map(g=><p key={g.date}>{formatCollectionDate(g.date)} · {g.label} (estimated)</p>)}
              </section>}
              {bridgeWeek.length>0 && <section className="k-card k-message" aria-label="Bridgend holiday reminders">
                <label><input type="checkbox" checked={!!stage.bridgendReminder}
                  onChange={e=>setStage({...stage,bridgendReminder:e.target.checked})} /> I have weekly kerbside recycling. Show next week’s reminder.</label>
                <p>The <a href="https://www.bridgend.gov.uk/residents/recycling-and-waste/bank-holiday-collections/">holiday timetable</a> gives {formatCollectionDate(bridgeWeek[0].date)} for this round. This extra reminder is not a household lookup and won’t be saved.</p>
              </section>}
              {enfieldFood && <details key={data.uprn} className="k-card k-message">
                <summary>Weekly food collection on the same day? Show an estimated reminder</summary>
                <p>Brown food bin · <time dateTime={enfieldFood.date}>{formatCollectionDate(enfieldFood.date)}</time> (estimated) instead of {formatCollectionDate(enfieldFood.usual)}.</p>
                <p>This reminder uses Enfield’s <a href="https://www.enfield.gov.uk/services/rubbish-and-recycling/find-my-collection-day">weekly service</a> and <a href="https://www.enfield.gov.uk/services/rubbish-and-recycling/christmas-and-new-year-rubbish-and-recycling-collections">holiday timetable</a>. The household lookup didn’t list this food visit. It won’t be saved.</p>
              </details>}
              {stocktonWeek && <StocktonReminder key={data.uprn+stocktonWeek.date} {...stocktonWeek}
                listedFood={data.collections.some(c=>c.bin_type==='food' && c.date===stocktonWeek.date)}
                firstGeneral={data.collections.some(c=>c.bin_type==='general' && c.date!==stocktonWeek.date)} />}
              {gardenOption && <details className="k-somerset k-card k-message">
                <summary>Green and Go · Garden waste subscribers</summary>
                <p>Green lids have a separate fortnightly round. Use a scheduled date from your own <a href="https://www.blackpool.gov.uk/residents/waste-and-recycling/bin-collections/green-and-go-garden-waste-service">Green and Go</a> calendar after the winter break. Leave blank if unsure.</p>
                <label>Known green-lid collection date
                  <input type="date" className="k-input" min={gardenRestart} max={lastGardenEstimate}
                    value={stage.blackpoolGarden??''} onChange={e=>setStage({...stage,blackpoolGarden:e.target.value})}/>
                </label>
                <p className="k-hint">Choose a weekday from 18 January to 25 March 2027. Reminders stay on this screen and stop before Easter.</p>
                {stage.blackpoolGarden && <>
                  <p role="status">{gardenDates.length?'Garden reminders added. Later dates are estimates. Put the bin out by 7am.':'No upcoming reminders. Check the date and choose a weekday in range.'}</p>
                  <button className="k-link" onClick={()=>setStage({...stage,blackpoolGarden:undefined})}>Remove garden reminders</button>
                </>}
              </details>}
              {cycle.length>0 && <section className="k-card k-message" aria-label="Blackpool regular collections">
                <label><input type="checkbox" checked={!!stage.blackpoolBins}
                  onChange={e=>setStage({...stage,blackpoolBins:e.target.checked})} /> I use grey, brown and blue bins. Show later estimates.</label>
                <p>For three-weekly wheeled bins and a weekly food caddy only. Excludes red sacks and communal bins.</p>
                {stage.blackpoolBins && <p role="status">Estimates through {formatCollectionDate(cycle[cycle.length-1].date)} follow your first two visits and the <a href="https://www.blackpool.gov.uk/campaigns/christmas-opening-times-and-bin-collections">holiday timetable</a>. Only the original dates are saved.</p>}
              </section>}
              {uplands && !matchedBags && days.length>0 && <section className="k-card k-message">
                <label>Which week is 23 December on your calendar?
                  <select className="k-input" style={{width:'100%',marginBlock:8}} value={stage.uplandsWeek??''}
                    onChange={e=>{
                      const week=e.target.value;
                      setStage({...stage,uplandsWeek:week==='green'||week==='pink'?week:undefined});
                    }}>
                    <option value="">Unsure · Show food only</option>
                    <option value="green">Green week with black bags</option>
                    <option value="pink">Pink week for plastics</option>
                  </select>
                </label>
                {stage.uplandsWeek && <p role="status">Bag dates use your choice and alternate each week. Keep paper separate from metal, glass and foil. Up to three black bags on green week.</p>}
              </section>}
              {splitRound && <p className="k-hint" aria-label="Separate collection days">
                Next recycling on <strong>{formatCollectionDate(splitRound.recycling)}</strong>. Next rubbish on <strong>{formatCollectionDate(splitRound.general)}</strong>.
              </p>}
              {caddyDates.length>0 && (
                <section className="k-card k-message" aria-label="Merthyr food waste">
                  <label><input type="checkbox" checked={!!stage.merthyrCaddy}
                    onChange={e=>setStage({...stage,merthyrCaddy:e.target.checked})} /> My food caddy goes out with my weekly recycling</label>
                  {stage.merthyrCaddy && <p role="status">Estimated caddy reminders follow the recycling dates shown. They’re only shown here and won’t be saved.</p>}
                </section>
              )}
              {fyldeCaddies.length>0 && <section className="k-card k-message" aria-label="Fylde food caddy">
                <p>Fylde is <a href="https://new.fylde.gov.uk/resident/bins-recycling-and-rubbish/food-waste-collections/">introducing food collections in stages</a>. The address calendar doesn’t confirm your food dates.</p>
                <label><input type="checkbox" checked={!!stage.fyldeFood}
                  onChange={e=>setStage({...stage,fyldeFood:e.target.checked})} /> I already put my food caddy out weekly with my rubbish or recycling</label>
                {stage.fyldeFood && <p role="status">Estimated food reminders follow the listed rubbish and recycling dates. They won’t be saved.</p>}
              </section>}
              {trafford && data.collections[0]?.traffordRound && today<='2027-03-31' && (
                <section className="k-card k-message" aria-label="Trafford collection round">
                  <strong>Council calendar · {data.collections[0].traffordRound}</strong>
                  <p>{data.traffordRoundConflict
                    ? 'The supplied bin colours match a different Friday round. Only estimated weekdays are shown. Check your printed calendar.'
                    : 'Trafford lists this round for your address. Check the code against your printed calendar.'}</p>
                </section>
              )}
              {trafford && (green.length>0 || today<'2027-01-04') && (
                <section className="k-card k-message" aria-label="Trafford green bin">
                  {green.length>0 && <label>
                    Which food container goes out weekly on this round?
                    <select className="k-input" style={{width:'100%',marginBlock:8}} value={stage.greenReminder??''}
                      onChange={e=>{
                        const kind=e.target.value;
                        setStage({...stage,greenReminder:kind==='bin'||kind==='caddy'?kind:undefined});
                      }}>
                      <option value="">Unsure or no reminders</option>
                      <option value="bin">Green bin</option>
                      <option value="caddy">Green food caddy</option>
                    </select>
                  </label>}
                  {today<'2027-01-04' && <p>{stage.greenReminder==='caddy'
                    ? 'Christmas and New Year caddy dates are unconfirmed. Check your council calendar for 25 December to 3 January.'
                    : 'Regular green collections pause from 28 December to 3 January. Only green bins due on Christmas Day move to Monday 28 December.'}</p>}
                  {stage.greenReminder && <p role="status">Reminders use your answer and listed bin days.{stage.greenReminder==='bin' && ' Garden waste requires a permit.'}</p>}
                </section>
              )}
              {olderCalendar && <p role="status" className="k-hint">
                UK Bin Day supplied a cached calendar from <time dateTime={data.cached_at}>{new Date(data.cached_at).toLocaleString('en-GB',{timeZone:'Europe/London',dateStyle:'medium',timeStyle:'short'})}</time> UK time.
                {' '}Dates may have changed. Saving is unavailable because the calendar is at least 24 hours old.
              </p>}
              {stage.fromDevice && <p role="status" className="k-hint">{stage.paused && <strong>{stage.paused} No new dates were checked. </strong>}Saved copy from {relativeTime(data.cached_at,now)}. Dates may have changed.</p>}
              {/* Stale fallback: council failed, showing an older copy */}
              {data.stored && <p className="k-hint" role="status">
                {privateFile ? 'From your private file' : 'From the scheduled refresh'} · Checked {relativeTime(data.cached_at, now)}.
                {data.stale && ' This copy is over a day old. Check for changes before putting bins out.'}
              </p>}
              {data.stale && !data.stored && (
                <div role="alert" className="k-stale">
                  <span aria-hidden>⚠️</span>
                  <p>
                    We couldn&rsquo;t reach {data.council} just now, so these dates are from {relativeTime(data.cached_at, now)}. They may have changed, especially around bank holidays. Check the council&rsquo;s website before you put bins out.
                  </p>
                </div>
              )}

              {!first ? (
                <div className="k-card k-message">
                  <h2>{disputed || windows.length?'No other dates listed':'Nothing on the rota'}</h2>
                  <CouncilLink code={data.gss_code} />
                </div>
              ) : (
                <section className="k-next" data-tone={timedStreet && isToday ? 'today' : tone} aria-label={towerGap?'Next listed date':reminderOnly?'Put-out reminder':'Next collection'}>
                  <div className="k-next-top">
                    <div>
                      <span className="k-next-label">
                        {blackpool && first.collections.every(c=>c.dateSource==='estimate') ? 'Collection reminder' :
                        data.bolsoverCalendar==='shared' ? 'Shared holiday dates · Recycling excluded' : ((data.uprn.startsWith('wal26-') || data.uprn.startsWith('en26-')) && first.collections[0]?.dateSource==='estimate') || data.uprn.startsWith('reg26-') || data.uprn.startsWith('pr26-') ? 'Next estimated regular date' : (data.uprn.startsWith('sh26-home-') || data.uprn.startsWith('en26-home-')) ? 'Next listed collection' : (data.uprn.startsWith('sh26-') || data.uprn.startsWith('en26-')) ? 'Next listed holiday date' : towerGap ? 'Next listed date · Some visits may be missing' : reminderOnly ? 'Put-out reminder' : wolvesHoliday && first.dateKey>'2026-12-31' ? 'Next date listed in the calendar' : windows.length && first.dateKey > windows[0].first ? (edinburgh || data.gss_code==='E07000136' ? 'Next single date' : 'Next confirmed date') : isToday ? 'Collection day' : firstDiff <= 1 ? 'Next collection' : `Next collection · ${inDays(firstDiff)}`}
                      </span>
                      <p className="k-next-when">{bigWhen}</p>
                      <p className="k-next-date">{formatCollectionDate(first.dateKey)}</p>
                    </div>
                    <div className="k-next-bins">
                      {first.collections.map((c, idx) => (
                        <div className="k-next-bin" key={idx} style={{ animationDelay: `${200 + idx * 120}ms` }}>
                          <CollectionIcon code={data.gss_code} event={c} size={first.collections.length > 2 ? 40 : 52} />
                          <span>{labelFor(c)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  {punchline && <p className="k-next-line">{punchline}</p>}
                  {derbyshireEstimate ? <p className="k-next-note">Check your printed calendar before putting bins out.</p>
                    : brightonShared ? <p className="k-next-note">Shared food waste is collected from the communal bin. Follow the instructions at your building.</p>
                    : brighton ? <p className="k-next-note">Put food caddies out by 5am and other bins by 6am. {firstStatus==='today-after-cutoff' && 'The crew may already have visited.'}</p>
                    : caddyReminder ? <p className="k-next-note">Put the food caddy out by 5:45am on Saturday. Leave it out for weekend collection.</p>
                    : southAyr ? <p className="k-next-note">Put containers out before 5:45am, ideally the night before.</p>
                    : putOutOnly ? <p className="k-next-note">Leave bins out until collected. The pickup date is unconfirmed.</p>
                    : data.uprn.startsWith('kc27-') ? <p className="k-next-note">Leave garden bags at your property boundary by 7am.</p>
                    : data.gss_code==='E06000009' ? <p className="k-next-note">Put bins out by 7am.</p>
                    : data.uprn.startsWith('reg26-') ? <p className="k-next-note">{data.gss_code==='E07000137'?'Put bins out by 5:30am.':data.gss_code==='E06000006'?'Put bins out before 7am.':'Check your collection time locally.'}</p>
                    : (data.uprn.startsWith('pr26-') || data.uprn.startsWith('sh26-') || data.uprn.startsWith('fy26-') || (data.gss_code==='E07000119' && data.provider==='binable')) ? <p className="k-next-note">Put containers out by 7am.</p>
                    : data.gss_code==='E06000018' && data.provider==='binable'
                    ? <p className="k-next-note">Put bins out by 7am. Communal bins may differ.</p>
                    : city ? <p className="k-next-note">{city.instructions}</p>
                    : brentwood ? <p className="k-next-note">{data.collections[0]?.notes} · Put bins out by 7:30am.</p>
                    : round ? <p className="k-next-note">{residentDeadline(data.gss_code)}</p>
                    : data.gss_code==='W06000018' ? <p className="k-next-note">Aim to put bins out by 5:30am.</p>
                    : ['E07000136','E07000113','E07000140'].includes(data.gss_code) ? <p className="k-next-note">Put bins out by 5:30am.</p>
                    : data.gss_code==='E08000037' ? <p className="k-next-note">Aim to put bins out by 7:30am.</p>
                    : (southTyne || data.gss_code==='E08000024') ? <p className="k-next-note">Put bins out by 7:30am.</p>
                    : pendle ? <p className="k-next-note">Put bins out the night before collection.</p>
                    : rossendale ? <p className="k-next-note">Put bins out by 6:45am.</p>
                    : data.gss_code==='E09000016' ? <p className="k-next-note">Put sacks just inside your property boundary by 7am.</p>
                    : (northMap || (providerPoint && ['W06000024','E06000057','E07000131','E07000088','S12000030','E07000069','W06000013','S12000047','E07000115'].includes(data.gss_code))) ? <p className="k-next-note">Put bins out by 7am.</p>
                    : providerPoint && data.gss_code==='E07000193' ? <p className="k-next-note">Put bins and your food caddy out by 6:30am.</p>
                    : providerPoint && data.gss_code==='E06000004' ? <p className="k-next-note">Put bins out by 7am, or 5am for farms and hard-to-reach homes.</p>
                    : providerPoint && data.gss_code==='W06000004' ? <p className="k-next-note">Put containers out by 6:30am and leave them until 5pm.</p>
                    : stage.weekdayOnly && !powys ? <p className="k-next-note">{denbighshire?'Put containers out by 6:30am and leave them until 5pm.':'Put bags out from 7pm the night before and before 7am on collection day.'}</p>
                    : westminster ? <div className="k-next-note">{first.collections.map(c=>c.collectionTimes?.length
                      ? <div key={c.bin_type}>{labelFor(c)} · {c.collectionTimes.join(', ')}</div> : null)}</div>
                    : derry ? <p className="k-next-note">Put bins at the kerbside by 7am.</p>
                    : powys ? <p className="k-next-note">Powys asks for containers out by 7:30am. <a href="https://en.powys.gov.uk/binday">Powys council checker</a></p>
                    : scilly ? <p className="k-next-note">Put household waste and recycling out by 8:30am.
                      {days.some(day=>day.collections.some(c=>c.dateSource==='holiday')) && <> The <a href="https://scilly.gov.uk/node/6085">council’s holiday timetable</a> covers all four containers on this Friday round. Other weeks are estimates.</>}</p>
                    : (perth || dundee) ? <p className="k-next-note">Put bins at the kerbside by 7:30am on collection day.</p>
                    : (halfSixRound || data.gss_code==='E07000086') && firstStatus==='today-after-cutoff'
                    ? <p className="k-next-note">Today’s 6:30am deadline has passed. The crew may already have visited.</p>
                    : (halfSixRound || data.gss_code==='E07000086' || data.gss_code==='E06000007' || data.gss_code==='E07000143' || data.gss_code==='E07000135' || data.gss_code==='S12000008' || midlothian || bucks || rutland || wolves || regionalPicker) ? <p className="k-next-note">Put containers out by 6:30am on collection day.</p>
                    : fulham ? <p className="k-next-note">Put waste out after 9pm the night before and before 6am on collection day.</p>
                    : sandwell || data.gss_code==='E09000010' ? <p className="k-next-note">Put bins out by 5:30am on collection day.</p>
                    : data.gss_code==='E07000225' && firstStatus==='today-after-cutoff'
                    ? <p className="k-next-note">Today’s 6am deadline has passed. The crew may already have visited.</p>
                    : (newry || edinburgh || earlyKerbside) ? <p className="k-next-note">Put bins at the kerbside by 6am on collection day.</p>
                    : eastCambsBags ? <p className="k-next-note">Put bags and caddies out between 6pm the evening before and 6:30am on collection day.</p>
                    : !timedStreet && (isToday || firstStatus === 'tomorrow') && <p className="k-next-note">{CUTOFF_NOTE}</p>}
                  {!providerPoint && data.gss_code === 'W06000024' && <p className="k-next-note">Dates calculated from the council’s weekly pattern. Check holiday changes with the council.</p>}
                </section>
              )}

              {showBucks && <BucksContainers area={selectedBucks} suggested={suggestedBucks}
                change={bucksArea=>setStage({...stage,bucksArea})}/>}
              {data.gss_code==='E06000004' && providerPoint && (
                <details className="k-card k-somerset">
                  <summary>Which Stockton containers should I put out?</summary>
                  <p>Use the blue bag for plastics, tins and cartons, the white bag for paper and card, and the blue box for glass and separately bagged batteries.</p>
                  <p>Farms and hard-to-reach homes use only the white bag for recycling. Put food in the grey outdoor caddy and general waste in the green bin.</p>
                  {today<='2027-01-04' && <p>Friday catch-ups{today<='2026-12-28' && ' on Monday 28 December for Christmas Day and'} on Monday 4 January for New Year’s Day. Tuesday to Thursday collections stay on their usual days.</p>}
                  <a href="https://www.stockton.gov.uk/what-can-I-recycle">Stockton recycling guide</a>
                </details>
              )}
              {data.uprn.startsWith('wo26-') && data.collections.some(c=>c.bin_type==='recycling') && (
                <details className="k-card k-somerset">
                  <summary>Which West Oxfordshire containers should I use?</summary>
                  <p>Put paper, card, tins and plastics in the blue-lidded bin. Use the black box for glass bottles and jars. Put food in the outdoor caddy.</p>
                  <a href="https://westoxon.gov.uk/bins-and-recycling/what-to-put-in-your-bin/recycling-blue-lidded-bin-and-black-box/">Council recycling guide</a>
                </details>
              )}
              {city && city.key!=='barbican' && (
                <details className="k-card k-somerset">
                  <summary>What happens on bank holidays?</summary>
                  {city.key==='bags'
                    ? <p>Keep bags indoors on bank holidays. Use the next scheduled evening for each service.</p>
                    : city.key==='store'
                      ? <p>The City collects from the bin store on the next working day.</p>
                      : <p>Leave nothing at your door on bank holidays. Use the communal recycling and food bins or wait for your next doorstep collection.</p>}
                </details>
              )}
              {data.gss_code==='E07000136' && data.uprn.startsWith('pm-') && (
                <details className="k-card k-somerset">
                  <summary>Which Boston containers should I use?</summary>
                  <p>Put paper and card in the purple bin or the bin with a purple lid. Use the blue bin for mixed dry recycling and the green bin or black sacks for rubbish.</p>
                  <p>Food goes in the outdoor caddy or shared bin with an orange lid. Brown garden bins need a subscription.</p>
                  <a href="https://www.boston.gov.uk/article/30308/Report-a-missed-collection">Council container list</a>
                </details>
              )}
              {data.gss_code==='W06000005' && data.collections.some(c=>c.bin_type==='recycling') && (
                <details className="k-card k-somerset">
                  <summary>Which Flintshire containers should I use?</summary>
                  <ul>{flintshireRecycling.map(item=><li key={item.contents}>
                    <strong>{item.kind==='box'?'Blue box':item.colour==='silver'?'Silver bag':'Blue bag'}</strong> · {item.contents}
                  </li>)}</ul>
                  <p>Use the green outdoor caddy for food waste and the black bin for general waste. <a href={flintshireGuide}>Sorting guide</a></p>
                </details>
              )}
              {data.uprn.startsWith('sh26-') && data.collections.some(c=>c.bin_type==='recycling') && (
                <details className="k-card k-somerset">
                  <summary>Which South Hams containers should I use?</summary>
                  <ul>{southHamsRecycling.map(item=><li key={item.contents}>
                    <strong>{item.kind==='box'?'Recycling box':'White sack'}</strong> · {item.contents}
                  </li>)}</ul>
                  <p>Put food in the outdoor caddy. For rubbish, use your black bin or the seagull sack if issued. <a href={southHamsGuide}>Sorting guide</a></p>
                </details>
              )}
              {data.uprn.startsWith('fd26-') && data.collections.some(c=>c.bin_type==='recycling') && (
                <details className="k-card k-somerset">
                  <summary>Which Forest of Dean containers should I use?</summary>
                  <ul>{deanRecycling.map(item=><li key={item.contents}>
                    <strong>{item.kind==='box'?'Green box':'Blue bag'}</strong> · {item.contents}
                  </li>)}</ul>
                  <p>Use the black outdoor caddy for food collections. The grey caddy stays indoors. <a href="https://www.fdean.gov.uk/media/t1sjejfu/leaflet-8p-fod-instructional-leaflet-april-2026.pdf">Council sorting guide</a></p>
                </details>
              )}
              {data.gss_code==='E07000079' && data.collections.some(c=>c.dateSource==='holiday' && c.bin_type==='recycling') && (
                <details className="k-card k-somerset">
                  <summary>Which Cotswold recycling boxes and bags should I put out?</summary>
                  <ul>{cotswoldRecycling.map(item=><li key={item.contents}>
                    <strong>{item.colour[0].toUpperCase()+item.colour.slice(1)} {item.kind==='sack'?'bag':'box'}</strong> · {item.contents}
                  </li>)}</ul>
                  <p>Shared bins may differ. <a href={cotswoldGuide}>Cotswold recycling guide</a></p>
                </details>
              )}
              {bridgend && data.collections.some(c=>c.bin_type==='recycling') && (
                <details className="k-card k-somerset">
                  <summary>Which Bridgend recycling bags and caddies should I put out?</summary>
                  <ul>{bridgendRecycling.map(item=><li key={item.contents}>
                    <strong>{item.colour[0].toUpperCase()+item.colour.slice(1)} {item.kind==='sack'?'bag':'caddy'}</strong> · {item.contents}
                  </li>)}</ul>
                  <p>Put food waste in the larger brown caddy. Use your own bags up to 60 litres for general waste.</p>
                  <p>Shared bins may differ. <a href={bridgendGuide}>Recycling guide</a> · <a href="https://www.bridgend.gov.uk/residents/recycling-and-waste/refuse-collections/">Refuse bags</a></p>
                </details>
              )}
              {powys && data.collections.some(c=>c.bin_type==='recycling') && (
                <details className="k-card k-somerset">
                  <summary>Which Powys recycling boxes should I put out?</summary>
                  <p>For standard kerbside collections, sort recycling into these boxes.</p>
                  <ul>{powysBoxes.map(box=><li key={box.colour}>
                    <strong>{box.colour[0].toUpperCase()+box.colour.slice(1)} box</strong> · {box.contents}
                  </li>)}</ul>
                  <p>Use the net on the red box and the lid on the blue box. Food goes in the separate green caddy.</p>
                  <p>Shared bins may differ. <a href={powysPolicy}>Powys collection policy</a></p>
                </details>
              )}
              {isToday && !rest.length && !windows.length && !stage.weekdayOnly && (
                <p className="k-hint">No dates after today are listed. Check again for later collections.</p>
              )}
              {fulham && providerPoint && !privateFile && !data.stale && first &&
                <FulhamTimetable key={data.uprn+data.cached_at+today} home={data}/>}
              {questions.length>0 && (
                <section className="k-card k-message k-somerset" aria-label="Somerset holiday check">
                  <h2>Has your collection moved?</h2>
                  <p>Choose your usual weekday to check a date against Somerset’s holiday timetable. If unsure, leave the listed date in place.</p>
                  {questions.map(q=><div key={q.key} style={{marginBlock:12}}>
                    <label>{q.service} · Listed for {formatCollectionDate(q.listed)}<br/>
                      <select value={answered[q.key]??''} aria-label={q.service+' usual weekday for '+formatCollectionDate(q.listed)}
                        onChange={e=>setStage({...stage,somersetDays:{...answered,[q.key]:e.target.value}})}>
                        <option value="">Keep listed date</option>
                        {[q.previous,q.listed].map(d=><option key={d} value={d}>Usually {formatCollectionDate(d).split(' ')[0]}</option>)}
                      </select>
                    </label>
                    <div role="status">{answered[q.key] &&
                      <strong>Put out by 6am on {formatCollectionDate(answered[q.key]===q.previous?q.listed:q.revised)}</strong>}
                    </div>
                  </div>)}
                  <p>These choices update this view only.</p>
                </section>
              )}
              {data.gss_code==='E06000066' && today<='2027-01-09' && (
                <details className="k-card k-message k-somerset">
                  <summary>Check Somerset holiday changes</summary>
                  <p>Use the usual date for your rubbish, recycling or food waste. If your date has already changed, keep the revised date.</p>
                  <table>
                    <thead><tr><th scope="col">Usual date</th><th scope="col">Put out by 6am</th></tr></thead>
                    <tbody>{somersetChanges(today).map(([usual,revised])=>(
                      <tr key={usual}>
                        <td><time dateTime={usual}>{formatCollectionDate(usual)}</time></td>
                        <td><time dateTime={revised}>{formatCollectionDate(revised)}</time></td>
                      </tr>
                    ))}</tbody>
                  </table>
                  <p>Garden waste collections pause from 25 December to 8 January inclusive.</p>
                </details>
              )}
              {!privateFile && (providerPoint||data.provider==='binable'||brighton) && <DeviceCalendar current={data} refreshed={stage.refreshed} refresh={refreshCopy}/>}
              {rest.length > 0 && (
                <>
                  <h2 className="k-section-title">Coming up</h2>
                  {months.length>1 && <label>Jump to month
                    <select className="k-input" style={{width:'100%',marginBlock:8}} defaultValue="" onChange={e=>{
                      const target=document.getElementById('visit-'+e.currentTarget.value);
                      if(!target)return;
                      target.focus({preventScroll:true});
                      target.scrollIntoView({block:'center'});
                      e.currentTarget.value='';
                    }}>
                      <option value="">Choose a month</option>
                      {months.map(({dateKey})=><option key={dateKey} value={dateKey}>
                        {new Date(dateKey).toLocaleDateString('en-GB',{month:'long',year:'numeric',timeZone:'UTC'})}
                      </option>)}
                    </select>
                  </label>}
                  <ul className="k-upcoming">
                    {rest.map(({ dateKey, collections: bins }, i) => {
                      const parts = dateParts(dateKey);
                      return (
                        <li key={dateKey} id={'visit-'+dateKey} tabIndex={-1} className="k-card k-day" style={{ animationDelay: `${Math.min(i + 1, 6) * 60}ms` }}>
                          <div className="k-cal" aria-hidden>
                            <span>{parts.month}</span>
                            <b>{parts.day}</b>
                          </div>
                          <div className="k-day-body">
                            <p className="k-day-name">
                              {formatCollectionDate(dateKey)}{dateKey.slice(0,4)!==today.slice(0,4) && ' '+dateKey.slice(0,4)}
                              <small>{inDays(daysBetween(today, dateKey))}</small>
                            </p>
                            <div className="k-chips">
                              {bins.map((c, idx) => (
                                <span className="k-chip" key={idx}>
                                  <CollectionIcon code={data.gss_code} event={c} size={14} />
                                  {labelFor(c)}
                                  {westminster && c.collectionTimes?.length ? <em>{c.collectionTimes.join(', ')}</em> : null}
                                  {!westminster && c.frequency !== 'unknown' && !(data.gss_code==='E07000120' && c.frequency==='monthly') && <em>{c.frequency==='four-weekly' || (['S12000041','S12000006'].includes(data.gss_code) && c.frequency==='monthly') ? 'every four weeks' : c.frequency}</em>}
                                </span>
                              ))}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}

              {later.length>0 && <details className="k-card k-message k-somerset">
                <summary>Later holiday dates and weekly estimates</summary>
                <p>These dates use your usual collection day and the council’s holiday timetable. UK Bin Day only confirmed the next visit for each bin. Check again nearer the time.</p>
                {later.map(day=><p key={day.dateKey}>
                  <strong><time dateTime={day.dateKey}>{formatCollectionDate(day.dateKey)}</time></strong>
                  {day.collections.map(c=><span key={c.bin_type}><br/>{collectionLabel(data.gss_code,c)}</span>)}
                </p>)}
              </details>}

              {!privateFile && !brighton && !stage.street && !printedRound && !data.uprn.startsWith('tdc26-') && !data.uprn.startsWith('shr-home-') && !data.uprn.startsWith('bwd-') && !data.uprn.startsWith('ip27-') && !data.uprn.startsWith('fen-') && !bucks && !data.uprn.startsWith('mea-home-') && !data.uprn.startsWith('nm27-') && !data.uprn.startsWith('nor-') && !data.provider && !providerPoint && !gedling && !regionalPicker && !wolves && !round && !southTyne && !pendle && !rossendale && !northMap && !stage.weekdayOnly && <SaveAddress account={account} setAccount={setAccount} schedule={data} />}

              <div className="k-result-foot">
                {stage.weekdayOnly ? <button className="k-link" onClick={()=>setStage({name:'unsupported',councilName:data.council})}>Change collection details</button>
                  : !data.stored && !leedsOpen && <span>{olderCalendar?'Calendar retrieved ':'Schedule loaded '}{relativeTime(olderCalendar?data.retrieved_at!:data.cached_at, now)}</span>}
                <button onClick={reset} className="k-link">← New search</button>
              </div>
            </div>
          );
        })()}

        {/* Stage: error */}
        {stage.name === 'error' && (
          <div className="k-card k-message">
            <h2>{stage.error.title}</h2>
            {previous?.name==='addresses' && previous.gssCode==='E07000148' &&
              <p>The council’s standard calendar may not apply to communal bins. No dates have been inferred.</p>}
            <p>{stage.error.detail}</p>
            {stage.error.missingDates && previous?.name==='addresses' && previous.gssCode==='E06000004' && !privateFile &&
              <StocktonChanges today={londonDateKey(now)} />}
            {(stage.error.missingDates || stage.error.providerUnavailable) && previous?.name==='addresses' && previous.gssCode==='E08000037' && !privateFile &&
              <GatesheadChanges today={londonDateKey(now)} />}
            {stage.error.missingDates && previous?.name==='addresses' && previous.gssCode==='E07000136' &&
              <BostonChanges today={londonDateKey(now)} />}
            {previous?.name==='addresses' && previous.gssCode==='E09000033' && previous.addresses[0]?.uprn.startsWith('pm-') &&
              <p><button className="k-link" onClick={()=>search(undefined,false)}>Search by street name instead</button></p>}
            {previous?.name==='addresses' && ((previous.gssCode==='E07000172' && previous.addresses[0]?.uprn.startsWith('bx-')) || (previous.gssCode==='E07000173' && previous.addresses[0]?.uprn.startsWith('gd-'))) && !privateFile &&
              <p><button className="k-link" onClick={()=>search(undefined,false)}>Estimate from your usual bin day instead</button></p>}
            {previous?.name==='addresses' && ['W06000024','E07000171','W06000004','E09000013'].includes(previous.gssCode) && previous.addresses[0]?.uprn.startsWith('pm-') &&
              <p><button className="k-link" onClick={()=>search(undefined,false)}>Use the estimated timetable instead</button></p>}
            {previous?.name==='addresses' && previous.gssCode==='E09000030' && previous.addresses[0]?.uprn.startsWith('pm-') &&
              <p><button className="k-link" onClick={()=>search(undefined,false)}>Use signed street time bands instead</button></p>}
            {previous?.name==='addresses' && ['E07000122','E07000125'].includes(previous.gssCode) && previous.addresses[0]?.uprn.startsWith('pm-') &&
              <p><button className="k-link" onClick={()=>search(undefined,false)}>Choose my council calendar instead</button></p>}
            {previous?.name==='addresses' && previous.gssCode==='E08000034' && previous.addresses[0]?.uprn.startsWith('pm-') &&
              <p><button className="k-link" onClick={()=>search(undefined,false)}>Choose your day and bin instead</button></p>}
            {previous?.name==='addresses' && ['W06000023','W06000013'].includes(previous.gssCode) && weeklyRounds(previous.gssCode,0,now).length>0 && previous.addresses[0]?.uprn.startsWith('pm-') &&
              <p><button className="k-link" onClick={()=>setStage({name:'unsupported',councilName:previous.councilName})}>Use weekday estimates instead</button></p>}
            {code && <CouncilLink code={code} />}
            {previous && <p><button className="k-link" onClick={() => setStage(previous)}>Change selection</button></p>}
            <button onClick={reset} className="k-link">← Try again</button>
          </div>
        )}

        </>}
      </main>

      <footer className="k-footer">
        <span>Some dates are estimated from collection patterns. Bank holidays can shuffle them.</span>
        <span className="k-footer-links">
          <TipLink className="k-link k-tip" />
          <Link href="/mcp" className="k-link">Add to my agent</Link>
          <Link href="/status" className="k-link">Which councils work? →</Link>
        </span>
      </footer>
    </div>
  );
}
