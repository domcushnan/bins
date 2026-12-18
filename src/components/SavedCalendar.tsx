'use client';
import {useEffect,useRef,useState} from 'react';
import {formatCollectionDate} from '@/lib/bins/collection-time';
import type {Answer} from '@/lib/bins/saved-calendar';

type Fields={ticket?:string;street?:string;property?:string};

export default function SavedCalendar({code,postcode}:{code:string;postcode:string}){
  const [result,setResult]=useState<Answer>();
  const [busy,setBusy]=useState(false);
  const [label,setLabel]=useState('');
  const [retry,setRetry]=useState<Fields>();
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>active.current?.abort(),[]);

  async function run(initial:Fields){
    if(active.current)return;
    const controller=new AbortController();
    active.current=controller;
    const signal=controller.signal;
    setBusy(true);
    setRetry(undefined);
    const start=Date.now();
    let fields=initial;
    try{
      while(!signal.aborted){
        const response=await fetch('/api/bins/saved-calendar',{
          method:'POST',headers:{'Content-Type':'application/json'},signal,
          body:JSON.stringify({code,postcode:postcode.toUpperCase().replace(/\s/g,''),consent:true,...fields}),
        });
        const data:Answer=await response.json();
        if(signal.aborted)return;
        setResult(data);
        if(data.kind!=='wait'){
          if(response.status===502)setRetry(fields);
          return;
        }
        fields={ticket:data.ticket};
        if(Date.now()+data.seconds*1000-start>120000)return;
        await new Promise<void>(resolve=>{
          const timer=setTimeout(resolve,data.seconds*1000);
          signal.addEventListener('abort',()=>{clearTimeout(timer);resolve();},{once:true});
        });
      }
    }catch{
      if(!signal.aborted){
        setResult({kind:'error',message:'Connection interrupted.'});
        setRetry(fields);
      }
    }finally{
      active.current=null;
      setBusy(false);
    }
  }

  return <section className="k-card k-message" aria-live="polite">
    <h2>Check a saved calendar</h2>
    {!result && !busy && <>
      <p>WhenIsBins can check your council’s dates. It receives your postcode first, then the address you choose or enter. It may contact the council and save the result.</p>
      <p>Only check your own home or one you have permission to check. <a href="https://whenisbins.com/termsandconditions">Provider terms</a></p>
      <button className="k-link" onClick={()=>run({})}>Share {postcode} with WhenIsBins</button>
    </>}
    {busy && <p>Checking {label||postcode}…</p>}
    {!busy && result?.kind==='choice' && <>
      {result.notice && <p>{result.notice}</p>}
      {result.unavailable.map((name,i)=><p key={i}>{name} · No collection record</p>)}
      {result.options.length>0 && <p>Choose your exact address to request dates.</p>}
      {result.options.map((o,i)=><button type="button" className="k-address" key={i}
        onClick={()=>{setLabel(o.label);void run({ticket:o.ticket});}}>{o.label}</button>)}
      {result.streetTicket ? <form onSubmit={e=>{
        e.preventDefault();
        const input=new FormData(e.currentTarget);
        const street=String(input.get('street')).trim(),property=String(input.get('property')).trim();
        setLabel(property+' '+street);
        void run({street,property,ticket:result.streetTicket});
      }}>
        <label>Street<input className="k-input" name="street" maxLength={120} required /></label>
        <label>House number or property name<input className="k-input" name="property" maxLength={120} required /></label>
        <button className="k-link">Share address and check dates</button>
      </form>: !result.options.length && <p>No supported address choices for this postcode.</p>}
    </>}
    {!busy && result?.kind==='wait' && <><p>Still waiting for the council. Check again after {result.seconds} seconds.</p>
      <button className="k-link" onClick={()=>run({ticket:result.ticket})}>Check progress</button></>}
    {!busy && result?.kind==='error' && <p>{result.message} {result.seconds? 'Wait at least '+result.seconds+' seconds.':''}</p>}
    {!busy && retry && <button className="k-link" onClick={()=>run(retry)}>Retry this request</button>}
    {!busy && result?.kind==='calendar' && <>
      <p>{label}</p>
      <p>{result.confidence==='council_projection'?'Estimated dates. Holiday changes may be missing.':
        result.confidence==='next_collection_only'?'Next collection only.':'Published calendar.'}
        {' '}Based on {result.level} information. {result.scope!=='full_horizon' && 'Later dates may be missing.'}
        {result.checked && ' Checked '+result.checked+'.'}</p>
      {result.notes.map((note,i)=><p key={i}>{note}</p>)}
      {result.visits.map((v,i)=><p key={i}><strong>{formatCollectionDate(v.date)}</strong><br/>{v.label}
        {v.subscription && ' · Subscription required'}{v.partial && ' · Partial dates'}</p>)}
      <p><a href={result.source} rel="noreferrer">Council source</a> via WhenIsBins</p>
    </>}
  </section>;
}
