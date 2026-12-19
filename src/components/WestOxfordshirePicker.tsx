import type {westPicker} from '@/lib/bins/west-oxfordshire-picker';
import {formatCollectionDate} from '@/lib/bins/collection-time';

type Props={picker:ReturnType<typeof westPicker>; change:(day:string)=>void};

export default function WestOxfordshirePicker({picker,change}:Props){
  const {day,days,suggested,food}=picker;
  return <section className="k-card k-message k-west" aria-label="West Oxfordshire collection day">
    {day && day===suggested && <p><a href="https://www.ducklingtonparishcouncil.gov.uk/bins---recycling">Ducklington Parish Council</a> lists Thursdays. Change this if you use another round.</p>}
    <label>Usual weekday
      <select value={day} onChange={e=>change(e.target.value)}>
        <option value="">Show all calendars</option>
        {days.map(d=><option key={d}>{d}</option>)}
      </select>
    </label>
    {food.length>0 && <>
      <p role="status">Next food waste collection for the {day} round<br/><strong>{formatCollectionDate(food[0])}</strong></p>
      {food.length>1 && <details>
        <summary>All food waste dates</summary>
        <ul>{food.map(date=><li key={date}>{formatCollectionDate(date)}</li>)}</ul>
      </details>}
      <p>Both {day} calendars agree on food waste. Put your caddy out by 6am. Choose your calendar below for other bins.</p>
    </>}
  </section>;
}
