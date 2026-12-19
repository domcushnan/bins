import type {BucksArea} from '@/lib/bins/types';

export default function BucksContainers({area,suggested,change}:{
  area:BucksArea; suggested:BucksArea; change:(value:BucksArea)=>void;
}){
  const north=area==='north';
  return <section className="k-card k-somerset" aria-label="Buckinghamshire containers">
    <h3>Which bins should I use?</h3>
    <p>{suggested==='unknown'?'We couldn’t confirm the area from your postcode.':
      'Your postcode suggests '+(suggested==='north'?'Aylesbury Vale.':'southern Buckinghamshire.')} Standard wheeled bins only. Shared bins and sacks may differ.</p>
    <label>Collection area
      <select className="k-input" style={{width:'100%',marginBlock:8,fontSize:'1rem',letterSpacing:'normal',padding:8}}
        value={area} onChange={e=>change(e.target.value as BucksArea)}>
        <option value="unknown">Hide colours</option>
        <option value="north">Aylesbury Vale</option>
        <option value="south">Chiltern, Wycombe or South Bucks</option>
      </select>
    </label>
    <div aria-live="polite">
      {area!=='unknown' && <ul>
        <li><strong>Recycling</strong> · {north?'Green bin with a blue lid, including paper and cardboard.':'Blue bin for mixed recycling. Use the separate black box for paper and cardboard.'}</li>
        <li><strong>Food</strong> · {north?'Green':'Brown'} outdoor caddy. Keep the silver caddy indoors.</li>
        <li><strong>Rubbish</strong> · {north?'Green':'Black'} bin.</li>
      </ul>}
    </div>
    <p>This choice changes the labels for this view only. Dates stay the same.</p>
    <p><a href="https://www.buckinghamshire.gov.uk/waste/bin-collections/waste-collection-policy-2026/your-bins-and-containers/">Council container guide</a> · <a href="/bucks-method.txt">Area data credits</a></p>
  </section>;
}
