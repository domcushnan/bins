'use client';

import {useState} from 'react';
import type {BinAddress} from '@/lib/bins/types';

export default function RutlandPicker({choices,select}:{
  choices:BinAddress[];
  select:(option:BinAddress)=>void;
}){
  const [green,setGreen]=useState('');
  const standard=choices.filter(c=>c.uprn.endsWith('-food'));
  const suggested=standard.find(c=>c.suggestedWeekday==='Monday');
  const garden=choices.some(c=>c.uprn.includes('/green-'));
  return <div>
    <h2 className="k-section-title">Which round and weekday do you use?</h2>
    <p>Rutland · Choose your normal weekday, even if a holiday changes it. Use Farms and lodges only if the council assigned you that round. Your address has not been checked.</p>
    {garden && <>
      <label htmlFor="rutland-green">Green bin subscription (optional)</label>
      <select id="rutland-green" value={green} onChange={e=>setGreen(e.target.value)}
        style={{display:'block',width:'100%',padding:10,margin:'8px 0 16px',fontSize:16}}>
        <option value="">Leave out garden waste</option>
        <option value="/green-grey">Collected with my grey bin</option>
        <option value="/green-black">Collected with my black bin</option>
      </select>
      {green && <p>Garden dates are estimates from 15 February only. Check your winter timetable for earlier visits.</p>}
    </>}
    {suggested && <p><strong>Exton · Main round on Monday?</strong> The <a href="https://www.exton.org/uploads/exton-news-december-2026-no-247.pdf?v=1795701150#page=20">village newsletter</a> lists this round. Confirm below or choose another. <a href="/rutland-method.txt">Postcode sources</a></p>}
    <div className="k-card k-addresses">
      {standard.map(c=>{
        const choice=choices.find(row=>row.uprn===c.uprn+green);
        return choice && <button key={c.uprn} className="k-address" onClick={()=>select(choice)}>
          {c===suggested?'Confirm Exton · ':''}{c.display}
        </button>;
      })}
    </div>
  </div>;
}
