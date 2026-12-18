'use client';
import {useEffect,useState} from 'react';
import {DEVICE_KEY,readCopy,sameHome,compareVisits,lifetime} from '@/lib/bins/device-calendar';
import type {BinSchedule} from '@/lib/bins/types';

type Props={current?:BinSchedule;open?:(data:BinSchedule)=>void;refresh:(data:BinSchedule)=>void};

function load(){
  try{
    const raw=localStorage.getItem(DEVICE_KEY);
    const saved=readCopy(raw);
    if(raw && !saved)localStorage.removeItem(DEVICE_KEY);
    return saved;
  }catch{return null;}
}

export default function DeviceCalendar({current,open,refresh}:Props){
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
  const changes=saved && current && Date.parse(current.cached_at)>Date.parse(saved.cached_at)
    ?compareVisits(saved,current):null;
  const canSave=current && (!same||changes);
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
      <h2 className="k-section-title">Saved on this device<small>{saved.address}</small></h2>
      <p className="k-hint">Checked {new Date(saved.cached_at).toLocaleString('en-GB',{timeZone:'Europe/London',dateStyle:'medium',timeStyle:'short'})} UK time. Dates may have changed.</p>
      {open && <button type="button" className="k-btn" onClick={()=>{
        const latest=load();
        if(latest && sameHome(saved,latest))open(latest);
        else setSaved(latest);
      }}>View saved dates</button>}
      <p><button type="button" className="k-link" onClick={()=>refresh(saved)}>Check for changes</button></p>
      <button type="button" className="k-link" onClick={()=>write(null)}>Forget this home</button>
    </>}
    {changes && <p role="status">{changes.added===0&&changes.missing===0?'Upcoming visits are unchanged.':
      changes.added+' new visits, '+changes.missing+' no longer listed. The calendar may cover a different period.'}</p>}
    {canSave && <>
      <p className="k-hint">Keep one address and its dates in this browser for 24 hours from lookup. Anyone using this browser can see them. Expired copies are removed when you next open Bins.</p>
      <button className="k-link" type="button" onClick={()=>write(current)}>{saved?'Replace saved home and dates':'Save dates on this device'}</button>
    </>}
    {message && <p role="status">{message}</p>}
  </section>;
}
