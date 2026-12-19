import {afterEach,expect,it,vi} from 'vitest';
import {derbyshireChristmas,derbyshireOptions} from '../adapters/north-east-derbyshire';
import {residentAdapter} from '../adapters/alternating-rounds';
import {collectionLabel} from '../collection-label';
import {estimateRisk,dateNotice} from '../date-source';
const code='E07000038';
const pc='S42 5LF';
afterEach(()=>vi.useRealTimers());

it('keeps the temporary timetable confined to the recorded North East Derbyshire plan',()=>{
  vi.useFakeTimers().setSystemTime(new Date('2026-12-18T14:00Z'));
  const plan={gss_code:code,active:false,adapter_type:'planned',scrape_status:'error',last_success:null,
    last_scraped:null,notes:'Council site is behind a Cloudflare challenge; no adapter.'};
  expect(residentAdapter(code,plan,pc)).toBe(derbyshireChristmas);
  expect(residentAdapter(code,{...plan,notes:'Paused'},pc)).toBeNull();
  expect(residentAdapter(code,{...plan,active:true},pc)).toBeNull();
  expect(residentAdapter(code,null,pc)).toBeNull();
  expect(residentAdapter(code,{gss_code:code,active:false},pc)).toBeNull();
  expect(residentAdapter('E07000033',null,pc)).toBeNull();
  expect(estimateRisk(code)).toBe('estimated');
  expect(dateNotice(code)).toContain('address has not been checked');
  vi.setSystemTime(new Date('2027-01-16T00:00Z'));
  expect(residentAdapter(code,null,pc)).toBeNull();
  expect(residentAdapter(code,plan,pc)).toBeNull();
  expect(derbyshireOptions(pc)).toEqual([]);
});

it('keeps both calendar options and moves only Friday to Tuesday',async()=>{
  vi.useFakeTimers().setSystemTime(new Date('2026-12-18T14:00Z'));
  const choices=await derbyshireChristmas.lookupAddresses(pc);
  expect(choices).toHaveLength(10);
  for(const [i,option] of choices.entries()){
    const bins=await derbyshireChristmas.getCollections(option);
    expect(bins.filter(b=>b.date.startsWith('2026')).map(b=>b.bin_type)).toEqual(i%2===0?['general','food']:['general','food','recycling']);
    const day=[21,22,23,24,29][Math.floor(i/2)];
    expect(bins.filter(b=>b.date.startsWith('2026')).every(b=>b.date==='2026-12-'+day && b.dateSource==='estimate' && collectionLabel(code,b).includes('estimated'))).toBe(true);
  }
  expect(await derbyshireChristmas.getCollections({...choices[0],uprn:'ned26-X-Friday'})).toEqual([]);
  vi.setSystemTime(new Date('2026-12-25T00:00Z'));
  expect(await derbyshireChristmas.lookupAddresses(pc)).toHaveLength(6);
  expect(await derbyshireChristmas.getCollections(choices[0])).toEqual([]);
});

it('adds January estimates only for South, with no duplicate services or assumed North weeks',()=>{
  for(const [i,row] of derbyshireOptions(pc,new Date('2026-12-30T10:00Z')).entries()){
    expect(row.choice.uprn).toContain('ned26-B-');
    expect(row.collections.map(c=>[c.date,c.bin_type,c.dateSource])).toEqual([
      ['2027-01-0'+(4+i),'general','estimate'],['2027-01-0'+(4+i),'food','estimate'],
      ['2027-01-'+(11+i),'food','estimate'],['2027-01-'+(11+i),'recycling','estimate']]);
  }
  const last=derbyshireOptions(pc,new Date('2027-01-15T10:00Z'));
  expect(last).toHaveLength(1);
  expect(last[0].collections.map(c=>c.bin_type)).toEqual(['food','recycling']);
});
