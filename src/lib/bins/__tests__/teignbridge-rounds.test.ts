import {afterEach,expect,it,vi} from 'vitest';
import {teignbridgeOptions,teignbridgeRounds} from '../adapters/teignbridge-rounds';
import {residentAdapter} from '../adapters/alternating-rounds';

const pc='TQ12 5JG';
const now=new Date('2026-12-18T18:00Z');
const options=teignbridgeOptions(pc,now);
afterEach(()=>vi.useRealTimers());
it('preserves paired Teignbridge calendar dates, pause days and last scheduled refuse dates',()=>{
  expect(options).toHaveLength(10);
  expect(new Set(options.map(o=>o.choice.uprn)).size).toBe(10);
  const pauses=['2027-01-06','2026-12-30','2027-01-07','2026-12-31','2027-01-08',
    '2027-01-02','2027-01-09','2027-01-04','2026-12-29','2027-01-05'];
  for(const [i,r] of options.entries()){
    const on=(date:string)=>r.collections.filter(c=>c.date===date).map(c=>c.bin_type);
    expect(r.collections.every(c=>c.dateSource==='calendar'&&c.date>='2026-12-18')).toBe(true);
    const dates=r.collections.filter(c=>c.bin_type==='recycling').map(c=>c.date);
    expect(dates).toEqual(options[i^1].collections.filter(c=>c.bin_type==='recycling').map(c=>c.date));
    expect(dates.filter(d=>on(d).length===2)).toEqual([pauses[i]]);
    expect(on(pauses[i])).toEqual(['recycling','food']);
    for(const d of dates){
      expect(on(d)).toContain('food');
      expect(on(d).includes('general')).toBe(!options[i^1].collections.some(c=>c.date===d&&c.bin_type==='general'));
    }
  }
  expect(options[0].choice.display).toBe('Monday · Week 1 · Black bin due 14 Dec');
  expect(options[0].collections.find(c=>c.bin_type==='general')?.date).toBe('2026-12-30');
  expect(options[9].collections.find(c=>c.bin_type==='general')?.date).toBe('2026-12-29');
});
it('removes expired options and rejects an unrelated postcode or provider',async()=>{
  vi.useFakeTimers().setSystemTime(new Date('2027-03-31T12:00Z'));
  const rows=await teignbridgeRounds.lookupAddresses(pc);
  expect(rows).toHaveLength(2);
  expect(rows.every(c=>c.display.startsWith('Monday'))).toBe(true);
  expect(await teignbridgeRounds.lookupSelection!('EX6 8UA',rows[0].uprn)).toBeNull();
  expect(await teignbridgeRounds.lookupSelection!(pc,options[2].choice.uprn)).toBeNull();
  expect(residentAdapter('E07000045',{gss_code:'E07000045',active:true})).toBeNull();
  vi.setSystemTime(new Date('2027-03-31T23:00Z'));
  expect(await teignbridgeRounds.lookupAddresses(pc)).toEqual([]);
});

it.each([
  ['EX6 8UA','Wednesday2','2026-12-23','2027-01-02','2027-03-24'],
  ['TQ12 5JG','Tuesday1','2026-12-31','2027-01-07','2027-03-23'],
])('binds one checked home in %s to the matching calendar',async(postcode,round,refuse,pause,last)=>{
  vi.useFakeTimers({now});
  const [home,...manual]=await teignbridgeRounds.lookupAddresses(postcode);
  expect(home.uprn).toMatch(/^tdc26-home-[0-9a-f]{24}$/);
  expect(manual).toHaveLength(10);
  const result=await teignbridgeRounds.lookupSelection!(postcode,home.uprn);
  const match=manual.find(m=>m.uprn.endsWith('-'+round))!;
  expect(result?.address).toBe(home.display);
  expect(result?.collections).toEqual(await teignbridgeRounds.getCollections(match));
  expect(result?.collections.find(e=>e.bin_type==='general')?.date).toBe(refuse);
  expect(result?.collections.filter(e=>e.date===pause).map(e=>e.bin_type)).toEqual(['recycling','food']);
  expect(result?.collections.at(-1)?.date).toBe(last);
  expect(await teignbridgeRounds.lookupSelection!(postcode===pc?'EX6 8UA':pc,home.uprn)).toBeNull();
  vi.setSystemTime(new Date('2027-03-25T12:00Z'));
  expect(await teignbridgeRounds.lookupSelection!(postcode,home.uprn)).toBeNull();
});
