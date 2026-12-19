'use client';

import {useState} from 'react';
import {formatCollectionDate} from '@/lib/bins/collection-time';
import type {BinAddress} from '@/lib/bins/types';

export default function RutlandPicker({choices,select}:{
  choices:BinAddress[];
  select:(option:BinAddress)=>void;
}){
  const [weekday,setWeekday]=useState('');
  const [green,setGreen]=useState('');
  const standard=choices.filter(c=>c.uprn.endsWith('-food'));
  const weekdays=[...new Set(standard.flatMap(c=>c.rutlandRound?[c.rutlandRound.weekday]:[]))];
  const visible=standard.filter(c=>!weekday || c.rutlandRound?.weekday===weekday);
  const food=choices.find(c=>c.uprn.endsWith('-food-only') && c.display==='Food only · '+weekday);
  const suggested=visible.find(c=>c.suggestedWeekday==='Monday');
  const garden=choices.some(c=>c.uprn.includes('/green-'));
  return <div>
    <h2 className="k-section-title">Which round and weekday do you use?</h2>
    <p>Rutland · Choose your normal weekday, even if a holiday changes it. Use Farms and lodges only if the council assigned you that round. Your address has not been checked.</p>
    <label htmlFor="rutland-day">Usual weekday</label>
    <select id="rutland-day" className="k-input" value={weekday} onChange={e=>setWeekday(e.target.value)}
      style={{display:'block',width:'100%',padding:10,margin:'8px 0 16px',fontSize:16}}>
      <option value="">Show all rounds</option>
      {weekdays.map(day=><option key={day}>{day}</option>)}
    </select>
    {weekday && <p>Match the bin due on the previous collection date. The dates below include holiday changes.</p>}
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
      {visible.map(c=>{
        const info=weekday?c.rutlandRound:undefined;
        const choice=choices.find(row=>row.uprn===c.uprn+green);
        return choice && <button key={c.uprn} className="k-address" onClick={()=>select(choice)}>
          <span>{c===suggested?'Confirm Exton · ':''}{c.display}
            {info && <small style={{display:'block',marginTop:6}}>
              {info.previous && <>Previous · {info.previous.colour} bin on {formatCollectionDate(info.previous.date)}<br/></>}
              Next · {info.next.colour} bin on {formatCollectionDate(info.next.date)}
            </small>}
          </span>
        </button>;
      })}
    </div>
    {food && <section className="k-card k-message" aria-label="Shared food dates">
      <h3>Unsure which bin is due?</h3>
      <p>Both {weekday} rounds have the same food caddy dates. This choice leaves out all wheeled bins, including garden waste.</p>
      <button type="button" className="k-btn" onClick={()=>select(food)}>Show food dates only</button>
    </section>}
  </div>;
}
