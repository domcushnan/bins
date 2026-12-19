import {formatCollectionDate} from '@/lib/bins/collection-time';
import {remainingHavantChanges} from '@/lib/bins/havant-moves';

export default function HavantChanges({today}:{today:string}){
  const changes=remainingHavantChanges(today);
  return <>
    {changes.length>0 && <details className="k-somerset">
      <summary>Christmas and New Year date changes</summary>
      <p>Both calendars use these changes for rubbish, recycling and food waste. Find your usual date below. Put bins out by 7am on the revised day.</p>
      <ul>{changes.map(([usual,revised])=><li key={usual}>
        {formatCollectionDate(usual)} → <strong>{formatCollectionDate(revised)}</strong>
      </li>)}</ul>
      <p>Normal days resume on Monday 11 January 2027. Choose your usual weekday below to see which bin is due.</p>
    </details>}
    <details className="k-somerset">
      <summary>How to check your calendar area</summary>
      <p>Havant’s <a href="https://www.havant.gov.uk/media/12146/download?inline">area map</a> uses the A3(M) as the dividing line. Check your last bin against the choices below, especially near the motorway.</p>
      <p className="k-hint">© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a> · <a download href="/havant-areas.json">Postcode suggestions</a> · <a download href="/havant-areas.py">Method and credits</a></p>
    </details>
  </>;
}
