import {expect,it} from 'vitest';
import {doncasterAddress,doncasterDates} from '../adapters/doncaster';
import {myHouseDates,myHouseAddresses} from '../adapters/monmouthshire';

const now = new Date('2026-12-18T10:00Z');

it('matches Doncaster links using stable display labels without storing signed URLs',()=>{
  const a=doncasterAddress('Flat 1, Example, DN4 6DJ','DN4 6DJ');
  expect(a?.uprn).toMatch(/^don-[0-9a-f]{24}$/);
  expect(doncasterAddress('Flat 1,  EXAMPLE, DN4 6DJ','DN4 6DJ')?.uprn).toBe(a?.uprn);
  expect(doncasterAddress('Flat 2, Example, DN4 6DJ','DN4 6DJ')?.uprn).not.toBe(a?.uprn);
  expect(doncasterAddress('Flat 1, Example, DN4 6DJ','DN5 8HX')).toBeNull();
});

it('deduplicates overlap between visible months and excludes expired visits',()=>{
  const refuse={label:'Refuse',date:'2026-12-23'};
  const events=[{label:'Recycling',date:'2026-12-16'},refuse,refuse,
    {label:'Recycling',date:'2027-01-13'},{label:'Refuse',date:'2027-02-30'}];
  expect(doncasterDates(events,now).map(e=>[e.date,e.bin_type])).toEqual([
    ['2026-12-23','general'],['2027-01-13','recycling']]);
});

it('rejects Monmouthshire postcode-level matches and nearby properties',()=>{
  const data={columns:['DisplayName','UniqueId'],data:[['Flat A, NP25 5BU','1234567'],['Elsewhere, NP25 5XX','1234568'],['NP25 5BU','pc']]};
  expect(myHouseAddresses('__cb('+JSON.stringify(data)+');','NP25 5BU')).toEqual([
    {uprn:'1234567',display:'Flat A, NP25 5BU',postcode:'NP25 5BU'}]);
});

it('reads the My House service panels across New Year without adding unsupported subscriptions',()=>{
  const card=(label:string,date:string)=>'<div class="atPanelData waste withExtraText"><h4>'+label+
    '</h4><p>Your next collection\n date is: <strong>'+date+'</strong></p><p class="usual">Weekly</p></div>';
  const html=card('Red &amp; purple recycling bags','Tuesday 22nd December')+card('Blue food bin','Tuesday 22nd December')+
    card('Household rubbish bag','Tuesday 5th January')+card('Garden Waste Bins (pay to use service)','Monday 1st March')+
    card('Green Glass Box','Friday 22nd December');
  expect(myHouseDates(html,now).map(e=>[e.bin_type,e.date])).toEqual([
    ['recycling','2026-12-22'],['food','2026-12-22'],['general','2027-01-05']]);
});
