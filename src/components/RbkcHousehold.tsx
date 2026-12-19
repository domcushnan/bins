import {useState} from 'react';
import {rbkcHousehold,rbkcWeekdays} from '@/lib/bins/rbkc-household';
import {formatCollectionDate} from '@/lib/bins/collection-time';

export default function RbkcHousehold({today}:{today:string}){
  const [days,setDays]=useState<string[]>([]);
  const rows=rbkcHousehold(days,today);
  if(today<'2026-12-19'||today>'2027-03-31')return null;
  return (
    <section className="k-card k-message" aria-label="Kensington and Chelsea household collections">
      <h2 className="k-section-title">Rubbish and recycling</h2>
      <p>For twice-weekly doorstep or kerbside collections in Kensington and Chelsea. Check your street signs first. Shared bins and estates may have different arrangements.</p>
      <fieldset style={{border:0,padding:0,margin:0,minWidth:0}}>
        <legend><strong>Choose your two usual collection days</strong></legend>
        <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%, 9rem), 1fr))'}}>
          {[...rbkcWeekdays.slice(1),rbkcWeekdays[0]].map(day=>
            <label key={day} style={{display:'flex',alignItems:'center',gap:8,minHeight:44}}>
              <input type="checkbox" checked={days.includes(day)} disabled={days.length===2 && !days.includes(day)}
                onChange={e=>setDays(e.target.checked?[...days,day]:days.filter(v=>v!==day))}/>{day}
            </label>)}
        </div>
      </fieldset>
      {days.length>0 && <button className="k-link" type="button" onClick={()=>setDays([])}>Clear days</button>}
      <div aria-live="polite">
        {days.length===1 && <p>Select one more day.</p>}
        {days.length===2 && <>
          <h3>Estimated household dates</h3>
          <p>Based on your days and the <a href="https://www.rbkc.gov.uk/waste-and-recycling/bin-collections/household-rubbish-and-recycling">council’s holiday rules</a>. Your address has not been checked. These estimates won’t be saved.</p>
          {!rows.some(r=>!r.closed) && <p>No remaining visits in this guide through 31 March.</p>}
          {rows.map(({date,closed})=><p key={date}>
            <strong><time dateTime={date}>{formatCollectionDate(date)}</time></strong><br/>
            {closed?'No collection · '+closed:'Rubbish and mixed recycling · Estimated'}
          </p>)}
          <p>For the <a href="https://www.rbkc.gov.uk/waste-and-recycling/recycling/clear-bag-recycling">bag service</a>, put black rubbish bags and clear recycling bags out before 7am on collection day. Keep them inside overnight.</p>
        </>}
      </div>
    </section>
  );
}
