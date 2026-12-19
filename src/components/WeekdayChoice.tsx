import {useId} from 'react';
import {formatCollectionDate} from '@/lib/bins/collection-time';
import type {BinAddress} from '@/lib/bins/types';

export default function WeekdayChoice({choice,label,select,brown=false}:{
  choice:BinAddress;
  label:string;
  select:(option:BinAddress)=>void;
  brown?:boolean;
}){
  const id=useId();
  const visits=choice.weekdayPreview??[];
  const lines=visits.map(c=>{
    const bin=c.colour==='blue'?'Blue recycling':c.colour==='black'?'Black waste':
      c.bin_type==='food'?'Brown food caddy':'Brown food and garden';
    const note=c.dateSource==='estimate'?' (estimated)':c.usualDate?
      ' (moved from '+formatCollectionDate(c.usualDate)+')':'';
    return bin+' · '+formatCollectionDate(c.date)+note;
  });
  if(brown && visits.length){
    if(!visits.some(c=>c.colour==='brown'))lines.push('No brown bin dates left on this timetable.');
    if(visits.every(c=>c.colour==='brown'))lines.unshift('No black or blue dates left on this timetable.');
  }
  return <button type="button" className="k-address" aria-label={label} aria-describedby={id} onClick={()=>select(choice)}>
    <span><strong>{label}</strong>
      <span id={id}>{lines.map(text=><span key={text} style={{display:'block',marginTop:3}}>{text}</span>)}</span>
    </span>
  </button>;
}
