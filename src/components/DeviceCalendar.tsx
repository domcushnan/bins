'use client';
import {numberedArea,requiresStreet} from '@/lib/bins/map-codes';
import {useEffect,useState} from 'react';
import {DEVICE_KEY,readCopy,sameHome,compareVisits,lifetime,shorterCalendar} from '@/lib/bins/device-calendar';
import type {BinSchedule} from '@/lib/bins/types';

type Props={current?:BinSchedule;refreshed?:boolean;open?:(data:BinSchedule)=>void;refresh:(data:BinSchedule)=>void};

function coverageDate(key:string){
  return new Date(key+'T00:00Z').toLocaleDateString('en-GB',{dateStyle:'medium',timeZone:'UTC'});
}

function load(){
  try{
    const raw=localStorage.getItem(DEVICE_KEY);
    const saved=readCopy(raw);
    if(raw && !saved)localStorage.removeItem(DEVICE_KEY);
    return saved;
  }catch{return null;}
}

export default function DeviceCalendar({current,open,refresh,refreshed}:Props){
  const [saved,setSaved]=useState<BinSchedule|null>(null);
  const [message,setMessage]=useState('');
  useEffect(()=>{
    const sync=()=>setSaved(load());
    sync();
    window.addEventListener('storage',sync);
    return ()=>window.removeEventListener('storage',sync);
  },[]);
  useEffect(()=>{
    if(!saved)return;
    const timer=setTimeout(()=>setSaved(load()),Math.max(1,Date.parse(saved.cached_at)+lifetime-Date.now()));
    return ()=>clearTimeout(timer);
  },[saved]);
  if(!current&&!saved&&!message)return null;
  const same=saved && current && sameHome(saved,current);
  const newer=saved && current && Date.parse(current.cached_at)>Date.parse(saved.cached_at);
  const laterLookup=same && current?.retrieved_at && saved && current.cached_at===saved.cached_at &&
    Date.parse(current.retrieved_at)>Date.parse(saved.retrieved_at??saved.cached_at);
  const changes=saved && current && (newer || laterLookup || (refreshed && !message))
    ? compareVisits(saved,current) : null;
  const shorter=changes && saved && current && shorterCalendar(saved,current);
  const eligible=current && readCopy(JSON.stringify(current));
  const canSave=eligible && (!same||newer||laterLookup);
  if(!eligible && current && !same)return null;
  function write(value:BinSchedule|null){
    try{
      if(!value)localStorage.removeItem(DEVICE_KEY);
      else{
        const copy=readCopy(JSON.stringify(value));
        if(!copy)throw new Error();
        localStorage.setItem(DEVICE_KEY,JSON.stringify(copy));
      }
      setSaved(load());
      setMessage(value?'Saved on this device.':'Removed from this device.');
    }catch{setMessage('Could not update this device. Check your browser storage settings.');}
  }
  return <section className="k-card" style={{marginBlock:16}}>
    {saved && (!current||same) && <>
      <h2 className="k-section-title">Saved on this device<small>{saved.address}{saved.bolsoverCalendar && ' · Calendar '+saved.bolsoverCalendar}{saved.uprn && ' · UPRN '+saved.uprn.slice(3)}</small></h2>
      <p className="k-hint">Checked {new Date(saved.cached_at).toLocaleString('en-GB',{timeZone:'Europe/London',dateStyle:'medium',timeStyle:'short'})} UK time. Dates may have changed.</p>
      {open && <button type="button" className="k-btn" onClick={()=>{
        const latest=load();
        if(latest && sameHome(saved,latest))open(latest);
        else setSaved(latest);
      }}>View saved dates</button>}
      {saved.uprn && <p className="k-hint">If no council dates are stored, checking for changes sends the property reference and postcode{requiresStreet(saved.gss_code)
        ? saved.gss_code==='E09000033'?', house number, street and street reference':', house number and street'
        : numberedArea(saved.gss_code)?' and house number':''} to UK Bin Day. A cached calendar may be returned.</p>}
      <p><button type="button" className="k-link" onClick={()=>refresh(saved)}>Check for changes</button></p>
      <button type="button" className="k-link" onClick={()=>write(null)}>Forget this home</button>
    </>}
    {changes && <p role="status">{!newer && 'The source hasn’t supplied a newer update. '}{changes.added===0&&changes.missing===0?'Upcoming visits are unchanged.':
      changes.added+(changes.added===1?' new visit, ':' new visits, ')+changes.missing+' no longer listed. The calendar may cover a different period.'}</p>}
    {canSave && shorter && <p role="status">The new list ends on <time dateTime={shorter.current}>{coverageDate(shorter.current)}</time>. Your saved dates run through <time dateTime={shorter.previous}>{coverageDate(shorter.previous)}</time>. Later visits may still be due. Replacing the saved copy removes those dates.</p>}
    {canSave && <>
      <p className="k-hint">Keep one {current.uprn?'address, property reference and postcode':'address'} and its dates in this browser for up to 24 hours from the source check. Anyone using this browser can see them. Expired copies are removed when you next open Bins.</p>
      <button className="k-link" type="button" onClick={()=>write(eligible)}>{saved?'Replace saved home and dates':'Save dates on this device'}</button>
    </>}
    {message && <p role="status">{message}</p>}
  </section>;
}
