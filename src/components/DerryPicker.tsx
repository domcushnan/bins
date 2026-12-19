'use client';

import {useState} from 'react';
import type {BinAddress} from '@/lib/bins/types';

export default function DerryPicker({choices,select}:{
  choices:BinAddress[];
  select:(choice:BinAddress)=>void;
}){
  const [service,setService]=useState('');
  const days=choices.filter(c=>!c.uprn.includes('/'));
  return <div>
    <h2 className="k-section-title">What’s your usual bin day?</h2>
    <p>Derry and Strabane · Choose the normal weekday for your black and blue bins. We can’t check your address.</p>
    <label htmlFor="derry-extra">Food waste on the same weekday (optional)</label>
    <select id="derry-extra" value={service} onChange={e=>setService(e.target.value)}
      style={{display:'block',width:'100%',padding:10,margin:'8px 0 16px',fontSize:16}}>
      <option value="">Black and blue bins only</option>
      <option value="/caddy">Brown food caddy every week</option>
      <option value="/black">Brown wheelie bin on black weeks</option>
      <option value="/blue">Brown wheelie bin on blue weeks</option>
    </select>
    <p>If your food collection is on another day or you’re unsure, leave it out.</p>
    <div className="k-card k-addresses">
      {days.map(day=>{
        const choice=choices.find(c=>c.uprn===day.uprn+service);
        return choice && <button key={day.uprn} className="k-address" onClick={()=>select(choice)}>{day.display}</button>;
      })}
    </div>
  </div>;
}
