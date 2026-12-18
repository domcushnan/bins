import { describe, expect, it } from 'vitest';
import { parseLuton } from '../adapters/luton';
import { parseSouthamptonHtml } from '../adapters/southampton';
import { parseStreetReport, matchWestminster } from '../adapters/westminster';
import { parseCollectionHtml } from '../adapters/flintshire';
import { nextStep } from '../steps';

describe('recovered collection schedules', () => {
  it('reads the US dates and alt text without evaluating Southampton scripts', () => {
    const html = `<script>const events = [
      {title: '<img src="/bins" alt="Food Waste" />',start: '01/05/2027 12:00:00 AM'},
      {title: '<img alt="Glass" />',start: '02/30/2027 12:00:00 AM'}];</script>`;
    expect(parseSouthamptonHtml(html)).toMatchObject([{ date: '2027-01-05', bin_type: 'food' }]);
  });
  it('parses individual Luton services, skipping street maintenance and past dates', () => {
    const table = '<table>' + ['Glass box','Refuse bin','Unrecognised bin desc SWEEP STREET']
      .map(text => '<tr><td>Tuesday 22 Dec 2026</td><td>' + text + '</td></tr>').join('') + '</table>';
    const data = JSON.stringify({integration:{transformed:{rows_data:{example:{html:'',table}}}}});
    expect(parseLuton(data,new Date('2026-12-20')).map(x => x.bin_type).sort()).toEqual(['general','glass']);
    expect(parseLuton(data,new Date('2026-12-23'))).toEqual([]);
  });
  it('keeps both streams in Flintshire combined rows', () => {
    const cells = ['22/12/2026','Tuesday','Recycling / Food Waste']
      .map(t => '<div class="col-lg-4 col-md-4 col-sm-4">' + t + '</div>').join('');
    const html = '<div style="background-color:white;border:1px solid black;">' + cells + '</div><hr>';
    expect(parseCollectionHtml(html).map(x => x.bin_type).sort()).toEqual(['food','recycling']);
  });
  it('asks Westminster residents for a street and filters the directory', () => {
    expect(nextStep('E09000033',[{display:'Street name',uprn:'',postcode:'ZZ1 1ZZ'}]).kind).toBe('street');
    const html = '<select name="dlstreets"><option value="123">First Street</option><option value="456">Last Road</option></select>';
    expect(matchWestminster(html,'last','ZZ1 1ZZ')).toMatchObject([{uprn:'456',display:'Last Road'}]);
  });
  it('expands only stated days and excludes street cleaning', () => {
    const html = `<div id="pnlrubbishcollection"><table><tr><td>Street</td><td>Mon - Wed</td><td></td><td>Sat, Sun</td><td></td></tr></table></div>
      <div id="pnlrecyclingcollections"><table><tr><td>Street</td><td>Recycling Collection</td><td></td><td>Fri</td><td></td><td></td><td></td></tr></table></div>
      <div id="pnlstreetcleaning"><table><tr><td>Street</td><td>Thu</td><td></td><td></td><td></td></tr></table></div>`;
    const dates = parseStreetReport(html,new Date('2026-12-18'));
    expect(dates.filter(d=>d.bin_type==='general')).toHaveLength(10);
    expect(dates.filter(d=>d.bin_type==='recycling').map(d=>d.date)).toEqual(['2026-12-18','2026-12-26']);
    expect(parseStreetReport('<div id="pnlrubbishcollection">No collection</div>')).toEqual([]);
  });
});

describe('Richmond household section', () => {
  it('splits combined visits and ignores bookable or seasonal services', async () => {
    const { richmondDates } = await import('../adapters/richmond');
    const html = '<main>' + ['Rubbish and food','Paper and card recycling','Christmas tree collection','Sack collections can be booked']
      .map(label => '<h3>'+label+'</h3><ul><li>Wednesday 23 December 2026</li></ul>').join('')+'</main>';
    expect(richmondDates(html).map(x=>x.bin_type).sort()).toEqual(['food','general','recycling']);
  });
});
