'use client';

import WeekdayChoice from './WeekdayChoice';

import {useState} from 'react';
import type {BinAddress} from '@/lib/bins/types';

export default function DerryPicker({choices,select}:{
  choices:BinAddress[];
  select:(choice:BinAddress)=>void;
}){
  const [service,setService]=useState('');
  const [brownDay,setBrownDay]=useState('');
  const wheelie=service==='/blue'||service==='/black';
  const days=['Monday','Tuesday','Wednesday','Thursday','Friday'];
  return <div>
    <h2 className="k-section-title">What’s your usual bin day?</h2>
    <p>Derry and Strabane · Choose the normal weekday for your black and blue bins. We can’t check your address.</p>
    <label htmlFor="derry-extra">Food waste service (optional)</label>
    <select id="derry-extra" value={service} onChange={e=>{setService(e.target.value);setBrownDay('');}}
      style={{display:'block',width:'100%',padding:10,margin:'8px 0 16px',fontSize:16}}>
      <option value="">Black and blue bins only</option>
      <option value="/caddy">Weekly brown caddy on my usual day</option>
      <option value="/black">Brown wheelie bin on black weeks</option>
      <option value="/blue">Brown wheelie bin on blue weeks</option>
    </select>
    {wheelie && <>
      <label htmlFor="derry-brown-day">Usual brown bin day</label>
      <select id="derry-brown-day" value={brownDay} onChange={e=>setBrownDay(e.target.value)}
        style={{display:'block',width:'100%',padding:10,margin:'8px 0 16px',fontSize:16}}>
        <option value="">Same day as black and blue bins</option>
        {days.map(d=><option key={d}>{d}</option>)}
      </select>
    </>}
    <p>If you’re unsure, choose black and blue bins only.</p>
    <strong>Choose your black and blue bin day</strong>
    {choices.filter(c=>!c.uprn.includes('/')).length<5 && <p>This timetable ends on 12 February 2027. If your weekday is missing, there are no more dates listed for it.</p>}
    <div className="k-card k-addresses">
      {days.map(day=>{
        const extra=wheelie && brownDay && brownDay!==day?'/'+brownDay:'';
        const choice=choices.find(c=>c.uprn.endsWith('-'+day+service+extra));
        return choice && <WeekdayChoice key={day} choice={choice} label={day} select={select} brown={wheelie}/>;
      })}
    </div>
  </div>;
}
