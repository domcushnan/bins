import {paperChange,refuseChange} from '@/lib/bins/boston-holidays';
import {formatCollectionDate} from '@/lib/bins/collection-time';

// The household feed had no dates. Keep resident-selected exceptions out
// of device copies and dated exports, even if the resident opens both.
export default function BostonChanges({today}:{today:string}){
  if(today>paperChange.last)return null;
  return (
    <section aria-label="Boston holiday changes">
      <h3>Boston Christmas collections</h3>
      <p>Choose only a bin and date on your usual timetable. These changes apply across the borough.</p>
      {today<=refuseChange.revised && (
        <details className="k-somerset">
          <summary>Green bin or black sacks due {formatCollectionDate(refuseChange.usual)}</summary>
          <p>Revised collection <strong>{formatCollectionDate(refuseChange.revised)}</strong>. Put out by 5:30am.</p>
        </details>
      )}
      <details className="k-somerset">
        <summary>Purple bin or purple lid due {formatCollectionDate(paperChange.usual)}</summary>
        <p>Paper and card will be collected between <strong>{formatCollectionDate(paperChange.first)}</strong> and <strong>{formatCollectionDate(paperChange.last)}</strong>. The council hasn’t given an exact day.</p>
      </details>
    </section>
  );
}
