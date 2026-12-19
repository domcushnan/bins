'use client';
import {useEffect,useRef,useState} from 'react';
import type {BinAddress} from '@/lib/bins/types';
import 'leaflet/dist/leaflet.css';

import {offeredPoint} from '@/lib/bins/offered-point';

type Props = {highlight?:string;fallbackLabel?:string;providerArea?:string;fallback?:()=>void;manual?:()=>void;choices:BinAddress[];select:(a:BinAddress)=>void};

function ProviderNotice() {
  return <p className="k-hint">When you choose Show bin days, we check for saved council dates first. If none are available, we send the selected property reference and postcode to <a href="https://ukbinday.co.uk/about" target="_blank" rel="noreferrer">UK Bin Day</a> for the schedule.</p>;
}

export default function NorthMap(props:Props) {
  const [byNumber,setByNumber] = useState(false);
  const [value,setValue] = useState('');
  const [review,setReview]=useState<string>();
  const [mapOnly,setMapOnly]=useState(false);
  const homes=props.choices.filter(a=>a.uprn.startsWith('pm-') && a.display.endsWith(', '+a.postcode))
    .sort((a,b)=>Number(!!a.postcodeConflict)-Number(!!b.postcodeConflict) || a.display.localeCompare(b.display,'en-GB',{numeric:true}));
  const match = offeredPoint(props.choices,value);
  if (!props.providerArea && props.choices[0]?.uprn.startsWith('na-'))return <NorthHomes {...props}/>;
  if (!props.providerArea) return <PointMap {...props}/>;
  if(homes.length && !mapOnly)return <section>
    <h2 className="k-section-title">Which address?<small>Open map labels may be missing or wrong. Choose only an exact match. You can also choose your home on the map.</small></h2>
    <button className="k-link" type="button" onClick={()=>{setReview(undefined);setMapOnly(true);}}>Use the map or a property reference instead</button>
    <p className="k-hint">If Bins has no saved council dates, choosing an address sends the property reference and postcode to UK Bin Day.
      {' '}<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a> · <a download href="/numbered-buildings.py">Download the database build method</a> · <a download href="/postcode-buildings.json">Additional building data</a> · <a download href="/postcode-buildings.py">Build method for additional data</a> · <a download href="/map-postcode-labels.json">Postcode matches</a> · <a download href="/map-postcode-labels.py">Match method</a>.
      {/(Dumfries|East Lothian|South Ayrshire|Fife)/.test(props.providerArea) && <> <a download href="/scottish-address-nodes.json">Additional Scottish address data</a>. </>}
      {props.providerArea.includes('East Renfrewshire') && <> <a download href="/east-renfrewshire-nodes.json">East Renfrewshire address data</a>. </>}
      Contains Royal Mail data © Royal Mail copyright and Database right 2026. Contains GeoPlace data © Local Government Information House Limited copyright and database right 2026. Contains OS data © Crown copyright and database right 2026. Source: Office for National Statistics licensed under the Open Government Licence v.3.0.</p>
    <div className="k-card k-addresses">{homes.map(a=>
      <button type="button" key={a.uprn} className="k-address" onClick={()=>{
        if(!a.postcodeConflict)return props.select(a);
        setByNumber(false);
        setReview(a.uprn);
        setMapOnly(true);
      }}><span>{a.display}{a.postcodeConflict && <small style={{display:'block'}}>Postcode differs in the directory · Check on map</small>}</span></button>
    )}</div>
  </section>;
  return <section>
    {homes.length>0 && <button type="button" className="k-link" onClick={()=>setMapOnly(false)}>Choose a listed address</button>}
    <button className="k-link" type="button" onClick={()=>{
      setValue('');
      setByNumber(!byNumber);
    }}>{byNumber?'Choose on the map instead':'I know my property reference (UPRN)'}</button>
    {byNumber ? <div className="k-card">
      <h2 className="k-section-title"><label htmlFor="nearby-uprn">Unique Property Reference Number</label></h2>
      <p className="k-hint" id="nearby-help">Use your own UPRN, not a house number. We check {props.choices.length} points near {props.choices[0]?.postcode}, including neighbouring postcodes. Some flats and shared locations are missing.</p>
      <input className="k-input" id="nearby-uprn" inputMode="numeric" autoComplete="off"
        aria-describedby="nearby-help nearby-result" value={value} onChange={e=>setValue(e.target.value)}/>
      <p role="status" className="k-hint" id="nearby-result">{!value.trim()?'':match?.postcodeConflict?
        'The postcode directory lists this point under another postcode. Check your postcode and UPRN before continuing.':
        match?.point?.postcodeMatch?
        'The property reference matches this postcode. Check it belongs to your home.':match?
        'Found a nearby point. Check the number belongs to your home.':
        'No exact match among these points. Check your UPRN or postcode.'}</p>
      <ProviderNotice />
      <button type="button" className="k-btn" disabled={!match}
        onClick={()=>match && props.select(match)}>Show bin days for this UPRN</button>
    </div> : <PointMap {...props} highlight={review}/>}
  </section>;
}

function NorthHomes(props:Props){
  const [pin,setPin]=useState<string>();
  const homes=props.choices.filter(a=>a.point?.postcodeMatch && a.display.endsWith(', '+a.postcode))
    .sort((a,b)=>a.display.localeCompare(b.display,'en-GB',{numeric:true}));
  if(!homes.length)return <PointMap {...props}/>;
  if(pin!==undefined)return <>
    <button className="k-link" type="button" onClick={()=>setPin(undefined)}>Choose a listed address</button>
    <PointMap {...props} highlight={pin}/>
  </>;
  return <section>
    <h2 className="k-section-title">Which address?<small>North Ayrshire · These open map labels can be incomplete or incorrect. Confirm the building on the map before viewing its council dates.</small></h2>
    <button className="k-link" type="button" onClick={()=>setPin('')}>Choose on the map instead</button>
    <p className="k-hint">© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a> · <a download href="/numbered-buildings.py">Building method</a> · <a download href="/north-postcodes.py">Postcode checks</a>. Contains OS data © Crown copyright and database right 2026. Contains Royal Mail data © Royal Mail copyright and Database right 2026. Contains GeoPlace data © Local Government Information House Limited copyright and database right 2026. Source: Office for National Statistics licensed under the Open Government Licence v.3.0.</p>
    <div className="k-card k-addresses">{homes.map(a=>
      <button type="button" key={a.uprn} className="k-address" onClick={()=>setPin(a.uprn)}>{a.display}</button>
    )}</div>
  </section>;
}

function PointMap({choices,select,manual,fallback,providerArea,fallbackLabel,highlight}:Props){
  const overview=useRef<(()=>void)|null>(null);
  const host=useRef<HTMLDivElement>(null);
  const initial=useRef(highlight);
  const [expanded,setExpanded]=useState(()=>!!highlight && choices.some(c=>c.uprn===highlight && c.postcodeConflict));
  const matched=choices.filter(c=>c.point?.postcodeMatch).length;
  const narrow=!expanded && matched>0 && matched<choices.length;
  const wide=choices.some(c=>c.point?.distant);
  const fitPostcode=narrow || (wide && matched===choices.length);
  const [chosen,setChosen]=useState<number>();
  const confirmPoint=useRef<HTMLButtonElement>(null);
  const keyboardChoice=useRef(false);
  useEffect(()=>{
    if(keyboardChoice.current)confirmPoint.current?.focus();
    keyboardChoice.current=false;
  },[chosen]);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    const node=host.current;
    const centre=choices[0]?.point;
    if(!node||!centre)return;
    let disposed=false;
    let map:import('leaflet').Map|undefined;
    import('leaflet').then(L=>{
      if(disposed)return;
      const view=L.map(node,{minZoom:wide?7:12,maxZoom:21}).setView([centre.centreLat,centre.centreLng],18);
      map=view;
      const bounds=L.latLngBounds(choices.flatMap(a=>a.point && (!narrow || a.point.postcodeMatch)?[L.latLng(a.point.lat,a.point.lng)]:[]));
      overview.current=()=>view.fitBounds(bounds,{padding:[24,24],maxZoom:18});
      if(fitPostcode) view.fitBounds(bounds,{padding:[24,24],maxZoom:19});
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
        attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        maxNativeZoom:19,maxZoom:21
      }).on('tileerror',()=>setFailed(true)).addTo(view);
      let current:import('leaflet').Marker|undefined;
      const icon=(active:boolean)=>L.divIcon({className:'k-map-point',iconSize:active?[22,22]:[14,14],
        html:'<div style="border:2px solid white;border-radius:50%;width:100%;height:100%;background:'+(active?'#b8360b':'#104c42')+';box-shadow:0 0 3px #222"></div>'});
      choices.forEach(({point},i)=>{
        if(!point || (narrow && !point.postcodeMatch))return;
        const marker=L.marker([point.lat,point.lng],{icon:icon(false),title:'Property point '+(i+1)}).addTo(view);
        const choose=()=>{
          current?.setIcon(icon(false)).setZIndexOffset(0);
          current?.getElement()?.setAttribute('aria-pressed','false');
          current=marker.setIcon(icon(true)).setZIndexOffset(1000);
          current.getElement()?.setAttribute('aria-pressed','true');
          view.setView(marker.getLatLng(),Math.max(view.getZoom(),19));
          setChosen(i);
        };
        marker.on('click',choose);
        const pin=marker.getElement();
        pin?.setAttribute('aria-pressed','false');
        if(initial.current===choices[i].uprn)choose();
        // Leaflet's div markers receive focus but don't activate like buttons.
        // Keep the schedule request behind the separate confirmation button.
        pin?.addEventListener('keydown',event=>{
          if(event.key!=='Enter' && event.key!==' ')return;
          event.preventDefault();
          event.stopPropagation();
        });
        // Move focus only after release so a held Enter cannot also confirm.
        pin?.addEventListener('keyup',event=>{
          if(event.key!=='Enter' && event.key!==' ')return;
          event.preventDefault();
          event.stopPropagation();
          if(current===marker){confirmPoint.current?.focus();return;}
          keyboardChoice.current=true;
          choose();
        });
      });
    }).catch(()=>setFailed(true));
    return ()=>{disposed=true;overview.current=null;map?.remove();};
  },[choices,narrow,wide,fitPostcode]);
  return <section>
    <h2 className="k-section-title">Select your home on the map
      <small>{providerArea?providerArea:manual?'Perth and Kinross':'North Ayrshire'} · Zoom in and choose the dot on your building. {fitPostcode?`Showing ${matched} locations listed under ${choices[0].postcode} in the ONS directory. Some may have no household service.`:'Nearby postcodes are included.'} If your home is missing or unclear, don’t choose a neighbour.</small>
    </h2>
    {wide && <p className="k-hint">Some postcode matches are more than 3 km from the centre. Zoom in to check your building before selecting it.</p>}
    {fallback && <p className="k-hint">Shared locations and some flats are omitted. If you can’t identify your home, <button type="button" className="k-link" onClick={fallback}>{fallbackLabel??'use weekday estimates instead'}</button>.</p>}
    {manual && <p className="k-hint">Some points are businesses or other sites without household collections. Shared points are omitted. <button type="button" className="k-link" onClick={manual}>Use my property number instead</button></p>}
    {matched>0 && matched<choices.length && <button className="k-link" type="button" onClick={()=>{
      initial.current=undefined;
      setChosen(undefined);
      setFailed(false);
      setExpanded(!expanded);
    }}>{narrow?'Include nearby postcodes':'Show only '+choices[0].postcode}</button>}
    <div ref={host} aria-label="Nearby property locations" style={{height:355,borderRadius:16,isolation:'isolate'}} />
    <button type="button" className="k-link" onClick={()=>overview.current?.()}>{fitPostcode?'Fit postcode points on map':'Show all nearby points'}</button>
    {failed && <p role="alert">Some map details could not load. Only continue if you can identify your building.</p>}
    {chosen!==undefined && choices[chosen].uprn.startsWith('na-') && choices[chosen].display.endsWith(', '+choices[chosen].postcode) &&
      <p className="k-hint" role="status">Check the orange point for {choices[chosen].display}. If the point is wrong, select your building instead.</p>}
    {chosen!==undefined && choices[chosen].postcodeConflict &&
      <p role="status">The postcode directory lists this point under another postcode. Check the orange point{choices[chosen].display.endsWith(', '+choices[chosen].postcode) && <> for {choices[chosen].display}</>} and your postcode before continuing.</p>}
    {providerArea && chosen!==undefined && choices[chosen].point?.postcodeMatch &&
      <p role="status" className="k-hint">The orange point matches {choices[chosen].postcode}. Check it marks your home before continuing.</p>}
    {providerArea && <ProviderNotice />}
    {chosen!==undefined && <button ref={confirmPoint} type="button" className="k-btn" style={{marginTop:14}} onClick={()=>select(choices[chosen])}>Show bin days for the orange point</button>}
    <p className="k-hint">{narrow?matched:choices.length} locations shown. {matched>0 && <>Contains Royal Mail data © Royal Mail copyright and Database right 2026. Contains GeoPlace data © Local Government Information House Limited copyright and database right 2026. </>}Contains OS data © Crown copyright and database right 2026. {manual||providerArea?'Source: Office for National Statistics licensed under the Open Government Licence v.3.0.':'North Ayrshire Council. Source: Office for National Statistics licensed under the Open Government Licence v.3.0.'} <a href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/">Open Government Licence v3.0</a>.</p>
  </section>;
}
