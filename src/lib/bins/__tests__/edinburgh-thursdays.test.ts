import {binableHorizon} from '../service-horizon';
import {it,expect} from 'vitest';
import {binableEvents} from '../binable';
import {thursdayDispute} from '../edinburgh-thursdays';
import {buildCalendar} from '../accounts/ics';
import {readCopy} from '../device-calendar';
import {withStandardContainers} from '../containers';

const now=new Date('2026-12-19T08:00Z');
const code='S12000036';
const a='2026-12-24',b='2026-12-31';
function lookup(street:string,first:string,second:string,date=now){
  const address={city:'Edinburgh',country:'GB',zip:'EH11ZZ',street,houseNumber:'55'};
  return binableEvents({address,provider:{name:'The City of Edinburgh Council'},
    collections:{residualWaste:{dates:[first]},reusableMaterials:{dates:[second]},
      bio:{dates:['2026-12-23','2026-12-30','2027-01-06']}}},address,date);
}
it.each(['Briggers Brae','North Bughtlin Gate','Pavilion Crescent','Alnwickhill Crescent','Blackford Glen Road'])('compares exact Thursday dates at %s and keeps food independent',street=>{
  const one=street==='Briggers Brae';
  const visits=lookup(street,one?b:a,one?a:b);
  const disputes=visits.map(thursdayDispute).filter(Boolean);
  expect(binableHorizon(visits,'2026-12-19',code)).toContain('Recycling dates are unconfirmed.');
  expect(disputes).toMatchObject([
    {date:a,code:one?'Thu_1':'Thu_2',comparison:one?'General waste':'Recycling and glass',provider:one?'Recycling':'General waste'},
    {date:b,comparison:one?'Recycling and glass':'General waste',provider:one?'General waste':'Recycling'},
  ]);
  const schedule=withStandardContainers({gss_code:code,collections:visits});
  expect(schedule.collections.filter(thursdayDispute).every(c=>!c.standardContainers)).toBe(true);
  expect(visits.filter(v=>v.bin_type==='food')).toHaveLength(3);
  expect(lookup(street,one?a:b,one?b:a).some(thursdayDispute)).toBe(false);
  expect(lookup(street+' North',one?b:a,one?a:b).some(thursdayDispute)).toBe(false);
  expect(lookup(street,one?b:a,one?a:b,new Date('2026-12-25')).filter(thursdayDispute)).toHaveLength(1);
  const ics=buildCalendar({code,council:'Edinburgh',collections:visits,uidSeed:'test',siteUrl:'https://example.org'});
  expect(ics).not.toContain('DTSTART;VALUE=DATE:20261224');
  expect(ics).not.toContain('DTSTART;VALUE=DATE:20261231');
  expect(ics).toContain('DTSTART;VALUE=DATE:20261230');
});
it('upgrades older saved copies and leaves dates outside December alone',()=>{
  const old={gss_code:code,address:'55 BRIGGERS BRAE, EH1 1ZZ',postcode:'EH1 1ZZ',uprn:'',provider:'binable',
    council:'Edinburgh',cached_at:now.toISOString(),expires_at:'2026-12-19T09:00:00Z',collections:lookup('Elsewhere',b,a)};
  const updated=readCopy(JSON.stringify(old),now);
  expect(updated?.collections.filter(thursdayDispute)).toHaveLength(2);
  expect(readCopy(JSON.stringify(updated),now)).toEqual(updated);
  expect(lookup('Briggers Brae','2027-01-07','2027-01-14').some(thursdayDispute)).toBe(false);
});
it('distinguishes the community source and exports only food on the two disputed days',()=>{
  const rows=lookup('Blackford Glen Road',a,b).filter(c=>c.bin_type!=='food');
  expect(rows.map(thursdayDispute)).toMatchObject([a,b].map(date=>({
    date,community:true,url:'https://libertonassociation.co.uk/amenities/bin-days/',
  })));
  const collections=[...rows,...[a,b].map(date=>({date,bin_type:'food' as const,dateSource:'calendar' as const,colour:'grey' as const,frequency:'weekly' as const}))];
  const ics=buildCalendar({code,council:'Edinburgh',collections,uidSeed:'test',siteUrl:'https://example.org'});
  expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
  expect(ics.match(/SUMMARY:.*food/gi)).toHaveLength(2);
  expect(lookup('Alnwickhill Crescent','2027-01-07','2027-01-14').some(thursdayDispute)).toBe(false);
});
