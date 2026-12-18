import {newryOptions,newryPrintedAdapter} from '../adapters/newry-calendars';
import {residentAdapter} from '../adapters/alternating-rounds';
import { expect, it } from 'vitest';
import { newryDates, newryPicker } from '../adapters/newry-mourne-down';
import { jointService } from '../shared-service';
import { collectionLabel } from '../collection-label';

const code = 'N09000010';
const path = '/bin-collections/THU-Z1.pdf';
const digest = '28e82b15cd420b66171ca3ee9851f630550a904c9949666afaec34823a79758a';
const now = new Date('2026-12-18');
it('does not transfer a route to a different calendar, edition or year', () => {
  expect(newryDates('/different.pdf',digest,now)).toEqual([]);
  expect(newryDates(path,'changed',now)).toEqual([]);
  expect(newryDates(path,digest,new Date('2027-04-23'))).toEqual([]);
});
it('preserves the normal Christmas Eve service and combined food and garden bin', () => {
  const dates = newryDates(path,digest,now);
  expect(dates).toHaveLength(27);
  expect(dates.slice(0,3).map(c=>[c.date,collectionLabel(code,c)])).toEqual([
    ['2026-12-24','General waste'],['2026-12-24','Brown bin (food and garden waste)'],['2026-12-31','Recycling'],
  ]);
  expect(dates.every(c=>c.dateSource==='calendar' && new Date(c.date).getUTCDay()===4)).toBe(true);
});
it('keeps the hosted form disabled after a refusal', () => {
  const row={gss_code:code,active:false,adapter_type:'custom',scrape_status:'planned',
    last_success:null,last_scraped:'2026-05-24T19:39:54.64+00:00',
    notes:'BLOCKED: JS-rendered postcode form only, no PDF or API — requires reverse-engineering form endpoint'};
  expect(jointService(code,row)).toBe(false);
  expect(residentAdapter(code,row)).toBe(newryPrintedAdapter);
  expect(residentAdapter(code,{...row,notes:'paused'})).toBeNull();
  expect(jointService(code,{...row,notes:'paused'})).toBe(false);
  expect(jointService(code,{...row,last_scraped:'2026-12-17'})).toBe(false);
});
it('keeps holiday variants and brown bin pairings distinct even on the same street',()=>{
  const options=newryOptions('BT35 8LA',now);
  expect(options).toHaveLength(7);
  const dates=(ref:string)=>options.find(o=>o.choice.uprn.endsWith(ref))!.collections;
  expect(dates('FRI-V1').slice(0,4).map(v=>v.date)).toEqual(['2026-12-18','2026-12-19','2026-12-19','2027-01-02']);
  expect(dates('FRI-Z1').slice(0,4).map(v=>v.date)).toEqual(['2026-12-18','2026-12-28','2026-12-28','2027-01-04']);
  expect(dates('FRI-Z2')[1]).toMatchObject({date:'2026-12-18',colour:'brown'});
  expect(dates('WED-Z1')[1]).toMatchObject({date:'2026-12-23',colour:'brown'});
  expect(dates('WED-Z2')[2]).toMatchObject({date:'2026-12-30',colour:'brown'});
  expect(dates('MON-Z1').at(-1)?.date).toBe('2027-04-19');
  expect(newryOptions('BT35 8LA',new Date('2027-04-24'))).toEqual([]);
});
it('rejects codes from another postcode and unreviewed editions',async()=>{
  for (const id of ['nm27-BT330HB-FRI-Z2','nm27-BT358LA-FRI-V2'])
    expect(await newryPrintedAdapter.lookupSelection!('BT35 8LA',id)).toBeNull();
});

it('tracks the exact edition and rejects an ambiguous household or unknown link',()=>{
  const postcode='BT35 8LA';
  const link={label:'1 Example Road, '+postcode,href:'https://www.newrymournedown.org'+path+'?v=5'};
  const {offers}=newryPicker(postcode,[link]);
  expect(offers).toHaveLength(1);
  const id=offers[0].uprn;
  expect(newryPicker(postcode,[link],id).choice?.path).toEqual(path+'?v=5');
  for(const href of [link.href+'&x=1','https://example.org'+path,'https://www.newrymournedown.org/unverified.pdf']){
    expect(newryPicker(postcode,[{...link,href}],id).choice).toBeNull();
    expect(newryPicker(postcode,[link,{...link,href}],id).offers).toEqual([]);
  }
});

it('offers only checked Newry labels before the printed choices and expires them with THU-Z1',()=>{
  const homes=(pc:string,at=now)=>newryOptions(pc,at).filter(x=>x.choice.uprn.startsWith('nm27-home-'));
  const matched=homes('BT35 8XB');
  expect(matched).toHaveLength(59);
  expect(new Set(matched.map(x=>x.choice.uprn)).size).toBe(59);
  expect(matched.every(x=>x.collections===matched[0].collections)).toBe(true);
  expect(matched[0].collections).toEqual(newryDates(path,digest,now));
  expect(homes('BT35 8LA')).toEqual([]);
  expect(homes('BT35 8XB',new Date('2027-04-23'))).toEqual([]);
  expect(newryOptions('BT35 8XB',now).slice(59)).toHaveLength(7);
});
