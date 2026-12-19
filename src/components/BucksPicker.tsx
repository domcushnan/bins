'use client';

import {formatCollectionDate} from '@/lib/bins/collection-time';
import {checkNorth} from '@/lib/bins/bucks-weekday';
import {useState} from 'react';
import type {BinAddress} from '@/lib/bins/types';

export default function BucksPicker({choices,select,reset,today}:{
  today:string;
  choices:BinAddress[]; select:(address:BinAddress,home?:string)=>void; reset:()=>void;
}){
  const [group,setGroup]=useState('');
  const groups=[...new Set(choices.map(a=>a.display.split(' | ')[0]))];
  const hasHome=groups.some(text=>text.includes(' · '));
  const homes=(choices[0]?.bucksHomes??[]).filter(([label])=>
    !groups.some(g=>g.startsWith(label+', '+choices[0].postcode+' · ')));
  const [selected,setSelected]=useState('');
  const [checking,setChecking]=useState(false);
  const [missing,setMissing]=useState(false);
  const [matched,setMatched]=useState('');
  const home=homes.find(([,ref])=>ref===selected);
  const buttons=group?choices.filter(a=>a.display.startsWith(group+' | ')):[];
  const visits=buttons.find(a=>a.bucksVisits)?.bucksVisits?.filter(v=>v.date>=today)??[];
  return <div>
    <h2 className="k-section-title">
      {group?'Which bin was due?':(hasHome||homes.length)?'Your address or usual weekday?':'What is your usual collection day?'}
      <small>{group?(matched?matched+' · ':'')+group+' · Use the December date below, before the holiday changes. If unsure, choose food waste only.'
        : 'Buckinghamshire · For households with weekly food waste and alternating rubbish and recycling on the same day. Shared bins may differ.'}</small>
    </h2>
    {!group && homes.length>0 && <section className="k-card k-message" aria-label="Check an address">
      <label htmlFor="bucks-home">Find my usual weekday</label>
      <select id="bucks-home" disabled={checking} value={selected} onChange={e=>{setSelected(e.target.value);setMissing(false);}}
        style={{display:'block',width:'100%',padding:10,margin:'8px 0',fontSize:16}}>
        <option value="">Choose your exact address</option>
        {homes.map(([label,ref])=><option key={ref} value={ref}>{label}</option>)}
      </select>
      <p>Checking sends the property reference from your browser to <a href="https://www.arcgis.com/home/item.html?id=bfaeaf6609df45e79aa1bc5ed597c8f0">ArcGIS</a> for the September 2026 North timetable. Your day may have changed. You can choose a weekday below instead.</p>
      <button type="button" className="k-btn" disabled={!home || checking} onClick={async()=>{
        if(!home || checking)return;
        setChecking(true);
        const day=await checkNorth(home[1]);
        setChecking(false);
        if(!day || !groups.includes(day)){setMissing(true);return;}
        setMatched(home[0]+', '+choices[0].postcode);
        setGroup(day);
      }}>{checking?'Checking…':'Check weekday'}</button>
      {missing && <p role="alert">We couldn’t confirm one weekday for this home. Choose your usual day below if you know it.</p>}
      <p><small><a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a href="/bucks-method.txt">Sources</a> · <a href="/bucks-north.json" download>Open labels</a></small></p>
    </section>}
    {!group && hasHome && <p className="k-hint">One address below already has a suggested weekday from September. If it is missing or incorrect, choose your usual day below. <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a> · <a href="/bucks-open.json" download>Open address data</a></p>}
    {matched && <p>Suggested weekday from September 2026. If it has changed, choose your usual weekday instead.</p>}
    {visits.length>0 && <section className="k-card k-message" aria-label="Upcoming collection days">
      <strong>Upcoming collections · {group.split(' · ').at(-1)} round</strong>
      <p>Put out your food caddy with the main bin by 6:30am. Choose the bin below to see which one is due each week.</p>
      <ul>{visits.map(({normal,date})=><li key={date}>
        <time dateTime={date}>{formatCollectionDate(date)}</time>
        {normal===date?' (estimated)':<> · moved from {formatCollectionDate(normal)}</>}
      </li>)}</ul>
      <small>Based on the usual weekday and the council’s <a href="https://www.buckinghamshire.gov.uk/waste/christmas-collections/">holiday timetable</a>. Check any changes for your home.</small>
    </section>}
    <div className="k-card k-addresses">
      {group?buttons.map(a=><button key={a.uprn} className="k-address" onClick={()=>select(a,matched||undefined)}>
        <span>{a.display.split(' | ')[1]}</span><span aria-hidden>→</span>
      </button>):groups.map(name=><button key={name} className="k-address" disabled={checking} onClick={()=>setGroup(name)}>
        <span>{name}</span><span aria-hidden>→</span>
      </button>)}
    </div>
    <p className="k-hint">The festive timetable ends on 16 January. Bin rotations are estimates based on your choice.</p>
    <button className="k-link" onClick={group?()=>{setGroup('');setMatched('');setMissing(false);}:reset}>{group?'← Change selection':'← Try another postcode'}</button>
  </div>;
}
