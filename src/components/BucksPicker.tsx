'use client';

import {useState} from 'react';
import type {BinAddress} from '@/lib/bins/types';

export default function BucksPicker({choices,select,reset}:{
  choices:BinAddress[]; select:(address:BinAddress)=>void; reset:()=>void;
}){
  const [group,setGroup]=useState('');
  const groups=[...new Set(choices.map(a=>a.display.split(' | ')[0]))];
  const hasHome=groups.some(text=>text.includes(' · '));
  const buttons=group?choices.filter(a=>a.display.startsWith(group+' | ')):[];
  return <div>
    <h2 className="k-section-title">
      {group?'Which bin was due?':hasHome?'Your address or usual weekday?':'What is your usual collection day?'}
      <small>{group?group+' · Use the December date below, before the holiday changes. If unsure, choose food waste only.'
        : 'Buckinghamshire · For households with weekly food waste and alternating rubbish and recycling on the same day. Shared bins may differ.'}</small>
    </h2>
    {!group && hasHome && <p className="k-hint">One address has a suggested weekday from September. If it is missing or incorrect, choose your usual day below. <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a> · <a href="/bucks-open.json" download>Open address data</a></p>}
    <div className="k-card k-addresses">
      {group?buttons.map(a=><button key={a.uprn} className="k-address" onClick={()=>select(a)}>
        <span>{a.display.split(' | ')[1]}</span><span aria-hidden>→</span>
      </button>):groups.map(name=><button key={name} className="k-address" onClick={()=>setGroup(name)}>
        <span>{name}</span><span aria-hidden>→</span>
      </button>)}
    </div>
    <p className="k-hint">The festive timetable ends on 16 January. Bin rotations are estimates based on your choice.</p>
    <button className="k-link" onClick={group?()=>setGroup(''):reset}>{group?'← Change selection':'← Try another postcode'}</button>
  </div>;
}
