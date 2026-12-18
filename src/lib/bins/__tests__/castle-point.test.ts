import {expect,it} from 'vitest';
import {castlePointAdapter,streets,streetCalendar} from '../adapters/castle-point';
import {nextStep} from '../steps';
import {jointService} from '../shared-service';

const now=new Date('2026-12-18T09:00:00Z');
const html=`<div id="wasteCalendarContainer"><h1>About my Street - December 2026</h1>
<div class="streetName">Street: TEST ROAD</div>
<table class="calendar"><tr><th>December</th></tr><tr>
<td class="pink textiles DOY_357">23</td><td class="holiday textiles DOY_364"></td></tr></table>
<table class="calendar"><tr><th>January</th></tr><tr>
<td class="normal DOY_2">2</td><td class="pink DOY_20">20</td></tr></table>
<div class="normal-key">Food waste, Garden waste, Black sacks</div>
<div class="pink-key">Blue sacks, Pink sacks, Food waste, Garden waste, Glass</div></div>`;

it('requests street detail and only offers linked matches',async()=>{
  expect(nextStep('E07000069',await castlePointAdapter.lookupAddresses('SS7 1DB')).kind).toBe('street');
  expect(streets(`<ol aria-label="Street list TOWN">
    <li><a href="index.cfm?fa=myStreet.displayDetails&roadID=123"> Test Road - Town </a></li>
    <li><a href="index.cfm?fa=myStreet.displayDetails&roadID=124"> The Lane </a></li>
    <li><a href="https://example.org/"> Test </a></li></ol>`,'SS7 1DB','te')).toEqual([
    {postcode:'SS7 1DB',uprn:'cp-T-123',display:'TEST ROAD - TOWN'}]);
  expect(await castlePointAdapter.lookupSelection!('SS7 1DB','123')).toBeNull();
});
it('reads the actual coloured cells across New Year and respects the garden suspension',()=>{
  const rows=streetCalendar(html,'TEST ROAD - TOWN',now);
  expect(rows.map(c=>c.date+' '+c.bin_type)).toEqual([
    '2026-12-23 recycling','2026-12-23 glass','2026-12-23 food',
    '2027-01-02 general','2027-01-02 food',
    '2027-01-20 recycling','2027-01-20 glass','2027-01-20 food','2027-01-20 garden']);
  expect(streetCalendar(html,'TEST ROAD',new Date('2027-02-02'))).toEqual([]);
});
it('rejects mismatched streets and corrupt day numbers',()=>{
  expect(()=>streetCalendar(html,'TEST ROAD NORTH',now)).toThrow();
  expect(()=>streetCalendar(html.replace('DOY_2','DOY_3'),'TEST ROAD',now)).toThrow();
});
it('keeps Castle Point local while the live transport times out',()=>{
  const code='E07000069';
  const plan={gss_code:code,active:false,adapter_type:'planned',scrape_status:'planned',last_success:null,last_scraped:null,
    base_url:'https://apps.castlepoint.gov.uk',notes:'Lookup is by street name only (no postcode or property search); would need the street-search flow. No adapter.'};
  expect(jointService(code,plan)).toBe(false);
  expect(jointService(code,{...plan,notes:'Disabled'})).toBe(false);
  expect(jointService(code,{...plan,last_success:'2026-01-01'})).toBe(false);
});
