'use client';
import {southBucksTown,cities,binableArea,type BinableArea} from '@/lib/bins/binable-areas';
import {calendarOutage,fetchBinable,pauseNotice} from '@/lib/bins/client';
import {recentDeviceSelection,savedAfterLookupFailure} from '@/lib/bins/device-calendar';
import {useEffect,useState} from 'react';
import type {BinSchedule} from '@/lib/bins/types';

type Props={weekdayOptions?:boolean;suggestions?:string[];saved?:BinSchedule;code:BinableArea;postcode:string;onResult:(data:BinSchedule,fromDevice?:boolean,paused?:string)=>void;fallback:()=>void;reset:()=>void};
export default function BinableLookup({weekdayOptions,suggestions:openHomes,saved,code,postcode,onResult,fallback,reset}:Props){
  const [error,setError]=useState('');
  const [pending,setPending]=useState(false);
  const [selection,setSelection]=useState('');
  const [consent,setConsent]=useState(false);
  function clearApproval(){
    setConsent(false);
    setError('');
  }
  const [manual,setManual]=useState(false);
  const [alternative,setAlternative]=useState(false);
  const brighton=code==='E06000043' && !saved;
  const savedCouncil=code==='E06000043' && saved && !saved.provider;
  const direct=savedCouncil || (brighton && !alternative);
  const pc=postcode.toUpperCase().replace(/\s/g,'').replace(/(.{3})$/,' $1');
  const [directory,setDirectory]=useState<string[]|null>(null);
  const lookup=brighton && !openHomes?.length;
  useEffect(()=>{
    if(!lookup)return;
    const controller=new AbortController();
    const signal=controller.signal;
    // Avoid a second search when a development mount is immediately cleaned up.
    const timer=setTimeout(async()=>{
      try{
        const result=await fetch('/api/bins/brighton',{method:'POST',signal,
          headers:{'Content-Type':'application/json'},body:JSON.stringify({code,postcode:pc,findHomes:true})});
        if(!signal.aborted && result.status===429){
          const seconds=Number(result.headers.get('Retry-After'));
          setError(seconds>0?'Council lookups paused. Try again in '+Math.ceil(seconds/60)+' min or later.':'Council lookups paused. Try again later.');
        }
        const data=result.ok?await result.json():null;
        if(!signal.aborted)setDirectory(data?.homes??[]);
      }catch{if(!signal.aborted)setDirectory([]);}
    },50);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[lookup,pc,code]);
  const suggestions=lookup && direct?directory:openHomes;
  const hasList=!saved && !!suggestions?.length;
  const choosing=hasList && !manual;
  // Manual entry supports numbered houses only. Never turn a flat into its parent building.
  const editable=selection && suggestions?.includes(selection) && /^\d+[a-z]? /i.test(selection)?selection:'';
  const initial=saved?.address.split(',')[0]??editable;
  const number=initial.split(' ')[0];
  const streetName=initial.slice(number.length+1);
  const city=direct?'Brighton & Hove':cities[code];
  if(lookup && directory===null)return <section className="k-card">
    <p role="status">Finding addresses in {pc} with Brighton &amp; Hove City Council…</p>
    <button type="button" className="k-link" onClick={reset}>← Try another postcode</button>
  </section>;
  return <section className="k-card">
    <h2 className="k-section-title">Find your collection dates<small>{code==='E07000225'?'Chichester District':city} · {pc}</small></h2>
    <form onSubmit={async e=>{
      e.preventDefault();
      if(pending)return;
      const form=new FormData(e.currentTarget);
      const home=savedCouncil?saved.address.slice(0,-pc.length-2):String(form.get('home')??'');
      if(choosing && !suggestions.includes(home))return;
      const listed=choosing || savedCouncil;
      const flat=direct && listed && /^flat /i.test(home);
      const street=flat?home.split(', ').slice(1).join(', '):listed?home.slice(home.indexOf(' ')+1):String(form.get('street')).trim();
      const houseNumber=flat?home.split(', ')[0]:listed?home.split(' ')[0]:String(form.get('houseNumber')).trim();
      if(!direct && (!consent || !form.has('consent')))return;
      const address=(flat?home:houseNumber+' '+street)+', '+pc;
      const selection={provider:direct?undefined:'binable' as const,gss_code:code,postcode:pc,uprn:'',address};
      function unavailable(message:string){
        const copy=savedAfterLookupFailure(selection);
        if(copy)onResult(copy,true,message);
        else setError(message);
      }
      if(!saved){
        const copy=recentDeviceSelection(selection);
        if(copy){onResult(copy,true);return;}
      }
      setError('');
      setPending(true);
      try{
        const fields={code,postcode:pc,street,houseNumber};
        const res=direct?await fetch('/api/bins/brighton',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify(fields)}):await fetchBinable({...fields,consent:form.has('consent')});
        if(!res.ok){
          if(res.status===429)return unavailable(pauseNotice(res));
          if(calendarOutage(res.status))return unavailable('The calendar service is unavailable. Please try again later.');
          setError([400,404].includes(res.status)?'No matching calendar. Check your street, number and postcode.':
            'The calendar service is unavailable. Please try again later.');
          return;
        }
        const data=await res.json();
        onResult({...data,provider:direct?undefined:'binable',council:direct?'Brighton & Hove':city,gss_code:code,postcode:pc,uprn:'',
          address});
      }catch{unavailable('Couldn’t load your calendar. Please try again later.');}
      finally{setPending(false);}
    }}>
      <fieldset key={String(direct)} disabled={pending} style={{padding:0,border:0,minWidth:0}}>
        {saved && <p className="k-hint">Confirm to check this address again. Bins may reuse dates checked within the past hour.</p>}
        {savedCouncil?<p>{saved.address}</p>:choosing ? <>
          <label>Choose your address
            <select required name="home" defaultValue="" onChange={e=>{setSelection(e.target.value);clearApproval();}} className="k-input" style={{width:'100%',marginBlock:8}}>
              <option value="" disabled>Select your home</option>
              {suggestions.map(home=><option value={home} key={home}>{home}</option>)}
            </select>
          </label>
          {lookup?<p className="k-hint">Addresses from Brighton &amp; Hove City Council. Some flats and shared buildings may be missing. Manual entry is for houses.</p>:
          <p className="k-hint">Only some numbered homes are listed. If yours is missing, enter it manually.
            <br/><a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a> · <a download href={code==='E06000060'?'/bucks-north.py':'/numbered-buildings.py'}>Download the database build method</a>. {code==='E06000060' && <><a href={southBucksTown(pc)?'/bucks-south.json':'/bucks-north.json'}>Address data</a> · <a href="/bucks-method.txt">Sources</a> </>}
            Contains OS data © Crown copyright and database right 2026. Source: Office for National Statistics licensed under the Open Government Licence v.3.0.
            Contains Royal Mail data © Royal Mail copyright and Database right 2026. Contains GeoPlace data © Local Government Information House Limited copyright and database right 2026.</p>}
        </> : <>
        {lookup && direct && !hasList && <p className="k-hint">We couldn’t list a unique numbered home here. Enter your details to check for an exact council match.</p>}
        <label>Street<input name="street" onChange={clearApproval} defaultValue={streetName} readOnly={!!saved} className="k-input" style={{width:'100%',marginBlock:8}} required maxLength={90} autoComplete="off"/></label>
        <label>House number<input name="houseNumber" onChange={clearApproval} defaultValue={number} readOnly={!!saved} className="k-input" style={{width:'100%',marginBlock:8}} required maxLength={15} pattern="[0-9]+[a-zA-Z]?" title="A number with an optional letter, such as 12B" autoComplete="off"/></label>
        </>}
        {hasList && <button type="button" className="k-link" onClick={()=>{if(manual)setSelection('');setManual(!manual);clearApproval();}}>
          {manual?'Choose from the address list':'Enter my address manually'}
        </button>}
        {direct?<p className="k-hint">Check this address with Brighton &amp; Hove City Council. Only exact matches are shown. Dates may be reused for up to an hour.</p>:<>
        {code==='E06000060' && <p className="k-hint">{southBucksTown(pc)?'South':'North'} Buckinghamshire · Only some homes have dates. {weekdayOptions?'If yours is missing, use the weekday options below.':'Only dates returned for your selected address are available.'}</p>}
        {code==='E07000119' && <p className="k-hint">For standard wheeled bins in {pc.startsWith('PR4')?'selected PR4 postcodes':'FY8'}. Food dates are missing. {weekdayOptions && 'For weekly sacks or food estimates, use the weekday options below.'}</p>}
        {code==='E09000010' && <p className="k-hint">Coverage is limited. Only rubbish and recycling dates outside the 25 December 2026 to 9 January 2027 holiday changes are shown.</p>}
        {code==='E07000225' && <p className="k-hint">{hasList?'An address on the list may have no calendar.':'Enter the number and street of your home. Some addresses have no calendar.'} We only show dates if the provider returns a matching address for Chichester District.</p>}
        <p className="k-hint">For numbered homes. Flats and shared bins may have a different schedule. <a href="https://binable.app/en/privacy" target="_blank" rel="noreferrer">Binable privacy</a></p>
        <label><input type="checkbox" name="consent" required checked={consent} onChange={e=>setConsent(e.target.checked)}/> Share this address with Binable and its collection provider to get dates.</label></>}
        <button className="k-btn" style={{marginTop:16}}>{pending?'Checking calendar…':'Show bin days'}</button>
      </fieldset>
    </form>
    {error && <p role="alert">{error}</p>}
    {brighton && binableArea(code,pc) && <p><button type="button" className="k-link" disabled={pending}
      onClick={()=>{setSelection('');setAlternative(!alternative);clearApproval();}}>
      {direct?'Use Binable instead':'Check with the council instead'}
    </button></p>}
    <p><button type="button" className="k-link" disabled={pending} onClick={fallback}>{saved?'Back to saved dates':weekdayOptions?'Use weekday options instead':code==='E09000010'?'Other Enfield options':code==='S12000036'?'Use the street timetable instead':code==='E08000021'?'Use weekday estimates instead':code==='E06000018'?'Use the council reference instead':code==='E07000219'?'Choose my calendar instead':'Other options'}</button></p>
    <button type="button" className="k-link" disabled={pending} onClick={reset}>← Try another postcode</button>
  </section>;
}
