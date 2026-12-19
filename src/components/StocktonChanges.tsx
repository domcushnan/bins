import {useState} from 'react';
import {stocktonTimetable,stocktonWeeks} from '@/lib/bins/stockton-holidays';
import {formatCollectionDate} from '@/lib/bins/collection-time';

export default function StocktonChanges({today}:{today:string}){
  const [day,setDay]=useState('');
  const [green,setGreen]=useState('');
  const days=stocktonWeeks.filter(w=>stocktonTimetable(w.day,'',today).length);
  if(!days.length)return null;
  const dates=stocktonTimetable(day,green,today);
  return (
    <section aria-label="Stockton holiday timetable">
      <h3>Stockton Christmas and New Year collections</h3>
      <p>For homes with weekly recycling and food waste. Use your usual weekday to check the festive timetable. We can’t verify your household round.</p>
      <label>Usual collection day
        <select className="k-input" style={{width:'100%',marginBlock:8,fontSize:'1rem',letterSpacing:'normal',padding:8}} value={day}
          onChange={e=>{setDay(e.target.value);setGreen('');}}>
          <option value="">Choose a day</option>
          {days.map(w=><option key={w.day}>{w.day}</option>)}
        </select>
      </label>
      {dates.length>0 && <>
        <label>Normal green bin date before holiday changes
          <select className="k-input" style={{width:'100%',marginBlock:8,fontSize:'1rem',letterSpacing:'normal',padding:8}} value={green} onChange={e=>setGreen(e.target.value)}>
            <option value="">Skip general waste</option>
            {dates.map(r=><option key={r.usual} value={r.usual}>{formatCollectionDate(r.usual).split(' ').slice(1).join(' ')}</option>)}
          </select>
        </label>
        <div aria-live="polite">
          {dates.map(r=><p key={r.usual}>
            <strong><time dateTime={r.date}>{formatCollectionDate(r.date)}</time></strong>
            {r.date!==r.usual && <> instead of {formatCollectionDate(r.usual)}</>}
            <br/>Recycling and grey food caddy{r.general && <><br/>Green bin for general waste</>}
          </p>)}
        </div>
        <p>Put out by 7am, or 5am for farms and hard-to-reach homes. Use the white recycling bag only at these homes. Elsewhere use the white and blue bags and blue box.</p>
        <p>Based on your selections and <a href="https://www.stockton.gov.uk/festive-hours">Stockton’s holiday timetable</a>.</p>
      </>}
    </section>
  );
}
