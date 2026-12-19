import {useState} from 'react';
import {stocktonServices,stocktonWeeks,stocktonTimetable,type StocktonService} from '@/lib/bins/stockton-holidays';
import {formatCollectionDate} from '@/lib/bins/collection-time';

function Service({value,choose,allowFarm=true}:{
  value:StocktonService|'';choose:(service:StocktonService|'')=>void;allowFarm?:boolean;
}){
  return <label>Which service do you use?
    <select className="k-input" style={{width:'100%',marginBlock:8,fontSize:'1rem',letterSpacing:'normal',padding:8}}
      value={value} onChange={e=>choose(e.target.value as StocktonService|'')}>
      <option value="">Choose a service</option>
      <option value="standard">Weekly recycling, fortnightly rubbish</option>
      {allowFarm && <option value="farm">Farm or hard-to-reach · alternating</option>}
      <option value="alley">Back alley · weekly rubbish and recycling</option>
    </select>
  </label>;
}

function Kit({service}:{service:StocktonService}){
  return <p>{service==='farm'
    ? 'Put out by 5am. Use only the white bag for recycling on blue weeks. Red weeks are for general waste.'
    : 'Put out by 7am. Use the white and blue bags and blue box for recycling.'} <a href="https://www.stockton.gov.uk/article/1390/Bin-collection-days-and-garden-waste">Stockton collection guide</a></p>;
}

export function StocktonReminder({date,usual,firstGeneral,listedFood}:{date:string;usual:string;firstGeneral:boolean;listedFood:boolean}){
  const [service,setService]=useState<StocktonService|''>('');
  return <section className="k-card k-message" aria-label="Stockton weekly reminder">
    <h3>{listedFood?'Is recycling due with your green bin?':'Next week’s food collection'}</h3>
    <p>On the weekly food service, put out the grey caddy on <strong><time dateTime={date}>{formatCollectionDate(date)}</time></strong>{date!==usual && <> instead of {formatCollectionDate(usual)}</>}.</p>
    <Service value={service} choose={setService} allowFarm={!firstGeneral}/>
    <div aria-live="polite">
      {service && <>
        <p>{service==='farm'?'Your listed recycling week is followed by a green bin week. Put out general waste instead of recycling.':
          service==='alley'?'Put out recycling and general waste too.':'Put out recycling too. Follow the listed green bin date for general waste.'}</p>
        <Kit service={service}/>
      </>}
    </div>
    <p>These details use <a href="https://www.stockton.gov.uk/festive-hours">Stockton’s holiday timetable</a> and your service. Your service choice won’t be saved. {listedFood?'The caddy shown in your dates is a weekly reminder. Recycling was not listed for this date.':'The household lookup didn’t list recycling or food for this date.'}</p>
  </section>;
}

export default function StocktonChanges({today}:{today:string}){
  const [day,setDay]=useState('');
  const [green,setGreen]=useState('');
  const [service,setService]=useState<StocktonService|''>('');
  const days=stocktonWeeks.filter(w=>stocktonTimetable(w.day,'',today).length);
  if(!days.length)return null;
  const dates=service?stocktonServices(day,green,today,service):[];
  return (
    <section aria-label="Stockton holiday timetable">
      <h3>Stockton Christmas and New Year collections</h3>
      <p>Use your usual weekday to check the festive timetable. We can’t verify your household round.</p>
      <label>Usual collection day
        <select className="k-input" style={{width:'100%',marginBlock:8,fontSize:'1rem',letterSpacing:'normal',padding:8}} value={day}
          onChange={e=>{setDay(e.target.value);setGreen('');setService('');}}>
          <option value="">Choose a day</option>
          {days.map(w=><option key={w.day}>{w.day}</option>)}
        </select>
      </label>
      {day && <Service value={service} choose={s=>{setService(s);setGreen('');}}/>}
      {dates.length>0 && service && <>
        {service!=='alley' && <label>Normal green bin date before holiday changes
          <select className="k-input" style={{width:'100%',marginBlock:8,fontSize:'1rem',letterSpacing:'normal',padding:8}} value={green} onChange={e=>setGreen(e.target.value)}>
            <option value="">{service==='farm'?'Unsure · show only food':'Skip general waste'}</option>
            {stocktonWeeks.find(w=>w.day===day)?.usual.map(d=><option key={d} value={d}>{formatCollectionDate(d)}</option>)}
          </select>
        </label>}
        <div aria-live="polite">
          {dates.map(r=><p key={r.usual}>
            <strong><time dateTime={r.date}>{formatCollectionDate(r.date)}</time></strong>
            {r.date!==r.usual && <> instead of {formatCollectionDate(r.usual)}</>}
            <br/>Grey food caddy{r.recycling && <><br/>Recycling</>}{r.general && <><br/>{service==='alley'?'General waste':'Green bin for general waste'}</>}
          </p>)}
        </div>
        <Kit service={service}/>
        <p>Based on your selections and <a href="https://www.stockton.gov.uk/festive-hours">Stockton’s holiday timetable</a>.</p>
      </>}
    </section>
  );
}
