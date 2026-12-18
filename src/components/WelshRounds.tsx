'use client';

import { useState } from 'react';
import { refuseChoices,roundCollections,roundDays } from '@/lib/bins/welsh-rounds';
import type { BinCollection } from '@/lib/bins/types';

export default function WelshRounds({code,now,show}:{
  code:string;now:Date;show:(day:string,rows:BinCollection[])=>void;
}){
  const [day,setDay]=useState(-1);
  const den=code==='W06000004';
  const powys=code==='W06000023';
  function choose(refuse:string) {
    const rows=roundCollections(code,day,refuse,now);
    if(rows.length) show(roundDays[day],rows);
  }
  return <div>
    <h2 className="k-section-title">{day<0?'What’s your usual recycling day?':'Include non-recyclable waste?'}
      <small>{powys?'Powys':den?'Denbighshire':'Bridgend'} · Kerbside collections only. We can’t verify your address. Dates use the published holiday timetable and estimated weekly rounds.</small>
    </h2>
    {day<0 ? <div className="k-card k-addresses">{roundDays.map((d,i)=>
      <button key={d} className="k-address" onClick={()=>setDay(i)}><span>{d}</span><span aria-hidden>→</span></button>)}</div>
    : <>
      <p>{roundDays[day]} recycling and food waste. If refuse follows the same weekday, choose {powys?'when your three-weekly refuse was last due':den?'your last four-weekly collection or weekly bag service':'the last date your fortnightly bags were due'}. If unsure, skip refuse.</p>
      <div className="k-card k-addresses">
        <button className="k-address" onClick={()=>choose('')}><span>Show recycling and food only</span><span aria-hidden>→</span></button>
        {refuseChoices(code,day,now).map(o=><button key={o.value} className="k-address" onClick={()=>choose(o.value)}><span>{o.label}</span><span aria-hidden>→</span></button>)}
      </div>
      <button className="k-link" onClick={()=>setDay(-1)}>Change weekday</button>
    </>}
  </div>;
}
