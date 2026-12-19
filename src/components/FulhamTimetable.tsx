'use client';

import {useState} from 'react';
import {findAddresses,fetchSchedule} from '@/lib/bins/client';
import {collectionLabel} from '@/lib/bins/collection-label';
import {formatCollectionDate,upcomingCollectionDays} from '@/lib/bins/collection-time';
import {fulhamLater,isFulhamPostcode} from '@/lib/bins/fulham-timetable';
import type {BinSchedule,BinCollection} from '@/lib/bins/types';

export default function FulhamTimetable({home}:{home:BinSchedule}){
  const [result,setResult]=useState<'idle'|'checking'|'unavailable'|BinCollection[]>('idle');
  async function compare(){
    setResult('checking');
    const found=await findAddresses(home.postcode,fetch,undefined,undefined,false);
    if(found.kind==='addresses' && found.gssCode===home.gss_code && found.addresses.length===1){
      const area=found.addresses[0];
      if([area.postcode,area.uprn,area.display].every(v=>isFulhamPostcode(v,home.postcode))){
        const response=await fetchSchedule(found.gssCode,area);
        if(response.kind==='schedule'){
          setResult(fulhamLater(home,response.schedule,new Date()));
          return;
        }
      }
    }
    setResult('unavailable');
  }
  const later=Array.isArray(result)?upcomingCollectionDays(result,new Date()):[];
  return <section className="k-card k-message k-somerset" aria-label="Hammersmith and Fulham timetable">
    {result==='idle' || result==='checking' ? <>
      <button type="button" className="k-link" disabled={result==='checking'} onClick={compare}>
        {result==='checking'?'Checking the postcode timetable…':'Check later dates for my postcode'}
      </button>
      <p>Compare the next rubbish and recycling dates with the council’s postcode timetable. This check uses only your postcode.</p>
    </> : !later.length ? <p role="status">{result==='unavailable'?'The postcode timetable is unavailable.':'We could not match both services to a longer timetable.'} Your original dates are unchanged.</p> :
      <div role="status">
        <strong>Later postcode estimates</strong>
        <p>Both next dates agree. Later dates use the council’s postcode timetable. Individual homes may differ. Only the original dates are saved.</p>
        {home.collections[0]?.usualDate && <p>We also checked the original weekday before the holiday change.</p>}
        {later.map(day=><p key={day.dateKey}>
          <strong><time dateTime={day.dateKey}>{formatCollectionDate(day.dateKey)}</time></strong>
          {day.collections.map(c=><span key={c.bin_type}><br/>{collectionLabel(home.gss_code,c)}</span>)}
        </p>)}
      </div>}
  </section>;
}
