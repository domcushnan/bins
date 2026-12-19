import {useState} from 'react';
import {gatesheadDates,gatesheadWeeks} from '@/lib/bins/gateshead-holidays';
import {formatCollectionDate} from '@/lib/bins/collection-time';

export default function GatesheadChanges({today}:{today:string}){
  const [day,setDay]=useState('');
  const [first,setFirst]=useState('');
  const days=gatesheadWeeks.filter(w=>w.actual.some(d=>d && d>=today) || (w.day==='Monday' && today<=w.ordinary[1]));
  if(!days.length)return null;
  const week=days.find(w=>w.day===day);
  const dates=gatesheadDates(day,first,today);
  const style={width:'100%',marginBlock:8,fontSize:'1rem',letterSpacing:'normal',padding:8};
  return (
    <section aria-label="Gateshead holiday timetable">
      <h3>Check the Gateshead holiday timetable</h3>
      <p>Only for homes alternating household waste and recycling each week. These estimates depend on your choices. We can’t confirm your round.</p>
      <label>Usual collection day
        <select className="k-input" style={style} value={day} onChange={e=>{setDay(e.target.value);setFirst('');}}>
          <option value="">Choose a day</option>
          {days.map(w=><option key={w.day}>{w.day}</option>)}
        </select>
      </label>
      {week && week.actual.some(d=>d && d>=today) && <label>
        Which bin was scheduled for {formatCollectionDate(week.ordinary[0])} before holiday changes?
        <select className="k-input" style={style} value={first} onChange={e=>setFirst(e.target.value)}>
          <option value="">Choose a bin</option>
          <option value="general">Household waste</option>
          <option value="recycling">Blue recycling bin</option>
        </select>
      </label>}
      <div aria-live="polite">
        {dates.map(r=><p key={r.date}>
          <strong><time dateTime={r.date}>{formatCollectionDate(r.date)}</time></strong>
          {r.date!==r.usual && <> instead of {formatCollectionDate(r.usual)}</>}
          <br/>{r.recycling?'Blue recycling bin':'Household waste'} (estimated)
        </p>)}
        {week?.day==='Monday' && <p>No collection on Monday 28 December. We don’t have a replacement date.</p>}
      </div>
      <p>Based on the <a href="https://britbrief.co.uk/environment/recycling/north-east-bin-collection-changes-for-christmas-and-new-year.html">reported Gateshead changes</a> through 2 January. Garden waste is excluded.</p>
    </section>
  );
}
