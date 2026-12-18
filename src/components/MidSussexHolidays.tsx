'use client';

import {useState} from 'react';
import {festiveChanges} from '@/lib/bins/festive-shifts';
import {formatCollectionDate} from '@/lib/bins/collection-time';

const services = ['Food', 'General waste', 'Recycling'];
const weekday = (date:string) => formatCollectionDate(date).split(' ')[0];

export default function MidSussexHolidays({today}:{today:string}) {
  const [day,setDay] = useState('');
  const [bins,setBins] = useState<Record<string,string[]>>({});
  const upcoming = festiveChanges(today);
  if (!upcoming.length) return null;
  const days = [...new Set(upcoming.map(([usual])=>weekday(usual)))];
  const rows = upcoming.filter(([usual])=>weekday(usual)===day);
  const selected = rows.filter(([usual])=>bins[usual]?.length);

  return <details className="k-card k-message k-somerset">
    <summary>Check Mid Sussex holiday changes</summary>
    <p>Choose your usual day and tick the bins normally due on each date. Put bins out by 7am. Skip dates already moved. This checks the holiday timetable only. Your home hasn’t been verified.</p>
    <label>Usual weekday{' '}
      <select value={day} onChange={e=>{setDay(e.target.value); setBins({});}}>
        <option value="">Choose a day</option>
        {days.map(d=><option key={d}>{d}</option>)}
      </select>
    </label>
    {rows.map(([usual,revised])=><fieldset key={usual} style={{marginTop:12,minWidth:0}}>
      <legend><time dateTime={usual}>{formatCollectionDate(usual)}</time></legend>
      {services.map(service=><label key={service} style={{display:'block',paddingBlock:6}}>
        <input type="checkbox" checked={bins[usual]?.includes(service)??false}
          onChange={e=>{
            const current=bins[usual]??[];
            setBins({...bins,[usual]:e.target.checked ? [...current,service] : current.filter(s=>s!==service)});
          }}/> {service}
      </label>)}
      Moves to <time dateTime={revised}>{formatCollectionDate(revised)}</time>
    </fieldset>)}
    <div aria-live="polite">
      {!!selected.length && <><h3>Your holiday collections</h3>
        {selected.map(([usual,revised])=><p key={usual}>
          <strong><time dateTime={revised}>{formatCollectionDate(revised)}</time></strong><br/>
          {bins[usual].join(' · ')}
        </p>)}
      </>}
    </div>
    <p>Garden waste pauses from 24 December and resumes on 8 January. <a href="https://www.midsussex.gov.uk/bins-recycling-and-waste/about-your-waste-and-recycling-collections/collections-over-christmas-and-new-year">Council timetable</a></p>
  </details>;
}
