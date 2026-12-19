import {useState} from 'react';
import {rbkcHousehold,rbkcWeekdays,squareChoices} from '@/lib/bins/rbkc-household';
import {formatCollectionDate} from '@/lib/bins/collection-time';

export default function RbkcHousehold({today,postcode}:{today:string;postcode:string}){
  const choices=squareChoices(postcode);
  const [building,setBuilding]=useState('');
  const selected=choices.find(c=>c.label===building);
  const [manual,setManual]=useState<string[]>([]);
  const [mixed,setMixed]=useState(false);
  const days=selected?.days??manual;
  const rows=rbkcHousehold(days,today);
  if(today<'2026-12-19'||today>'2027-03-31')return null;
  return (
    <section className="k-card k-message" aria-label="Kensington and Chelsea household collections">
      <h2 className="k-section-title">Rubbish and recycling</h2>
      <p>For twice-weekly doorstep or kerbside collections in Kensington and Chelsea. Check your street signs first. Shared bins and estates may have different arrangements.</p>
      {choices.length>0 && <>
        <label><strong>Choose your building for rubbish estimates</strong>
          <select className="k-input" style={{width:'100%',fontSize:'1rem',marginBlock:8}} value={building}
            onChange={e=>{setBuilding(e.target.value);setManual([]);setMixed(false);}}>
            <option value="">Enter my usual days instead</option>
            {choices.map(c=><option key={c.label}>{c.label}</option>)}
          </select>
        </label>
        <p className="k-hint">© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a> · <a download href="/rbkc-squares.json">Building list</a> · <a download href="/rbkc-squares.py">Sources and method</a></p>
      </>}
      {selected ? <>
        <p>The <a href={selected.url}>{selected.street} residents’ guide</a> lists rubbish on {days.join(' and ')}. If your building follows a different schedule, enter your usual days instead.</p>
        <label><input type="checkbox" checked={mixed} onChange={e=>setMixed(e.target.checked)}/> My mixed recycling is collected on the same days</label>
      </> : <fieldset style={{border:0,padding:0,margin:0,minWidth:0}}>
        <legend><strong>Choose your two usual collection days</strong></legend>
        <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%, 9rem), 1fr))'}}>
          {[...rbkcWeekdays.slice(1),rbkcWeekdays[0]].map(day=>
            <label key={day} style={{display:'flex',alignItems:'center',gap:8,minHeight:44}}>
              <input type="checkbox" checked={days.includes(day)} disabled={days.length===2 && !days.includes(day)}
                onChange={e=>setManual(e.target.checked?[...days,day]:days.filter(v=>v!==day))}/>{day}
            </label>)}
        </div>
      </fieldset>}
      {!selected && days.length>0 && <button className="k-link" type="button" onClick={()=>setManual([])}>Clear days</button>}
      <div aria-live="polite">
        {days.length===1 && <p>Select one more day.</p>}
        {days.length===2 && <>
          <h3>Estimated household dates</h3>
          <p>Based on {selected?'the residents’ guide':'your days'} and the <a href="https://www.rbkc.gov.uk/waste-and-recycling/bin-collections/household-rubbish-and-recycling">council’s holiday rules</a>. Your address has not been checked. These estimates won’t be saved.</p>
          {!rows.some(r=>!r.closed) && <p>No remaining visits in this guide through 31 March.</p>}
          {rows.map(({date,closed})=><p key={date}>
            <strong><time dateTime={date}>{formatCollectionDate(date)}</time></strong><br/>
            {closed?'No collection · '+closed:selected && !mixed?'Rubbish · Estimated':'Rubbish and mixed recycling · Estimated'}
          </p>)}
          <p>For the <a href="https://www.rbkc.gov.uk/waste-and-recycling/recycling/clear-bag-recycling">bag service</a>, put black rubbish bags and clear recycling bags out before 7am on collection day. Keep them inside overnight.</p>
        </>}
      </div>
    </section>
  );
}
