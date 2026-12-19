import {afterEach,expect,it,vi} from 'vitest';
import {residentAdapter} from '../adapters/alternating-rounds';
import {cotswoldHolidays as adapter,cotswoldOptions} from '../adapters/cotswold-holidays';

const now=new Date('2026-12-18T22:00Z');
const postcode='GL8 8PQ';
afterEach(()=>vi.useRealTimers());

it('applies all fifteen Cotswold shifts to confirmed dates without projecting garden rounds',()=>{
  const options=cotswoldOptions(postcode,now);
  expect(options).toHaveLength(15);
  expect(new Set(options.map(x=>x.choice.uprn)).size).toBe(15);
  const days=['1219 1228 0104','1221 1229 0105','1222 1230 0106','1223 1231 0107','1224 0102 0108'];
  options.forEach(({collections},i)=>{
    const row=days[Math.floor(i/3)].split(' ').map(d=>(d[0]==='1'?'2026-12-':'2027-01-')+d.slice(2));
    const dates=(type:string)=>collections.filter(e=>e.bin_type===type).map(e=>e.date);
    expect(dates('food')).toEqual(row);
    for(const type of ['general','recycling'])expect(dates(type)).toEqual(row.filter((_,j)=>j%2===i%3));
    expect(dates('garden')).toEqual([]);
    expect(collections.every(e=>e.dateSource==='holiday' && e.frequency==='unknown')).toBe(true);
  });
});

it('keeps mapped homes first and rejects a neighbouring postcode or expired option',async()=>{
  vi.useFakeTimers({now});
  const homes=await adapter.lookupAddresses('GL54 3HJ');
  expect(homes.slice(0,9).every(x=>x.uprn.startsWith('nl26-'))).toBe(true);
  expect(await adapter.getCollections(homes[0])).toHaveLength(5);
  const choices=await adapter.lookupAddresses(postcode);
  expect(await adapter.getCollections({...choices[0],postcode:'GL7 6JB'})).toEqual([]);
  vi.setSystemTime(new Date('2027-01-08T12:00Z'));
  expect(await adapter.lookupAddresses(postcode)).toEqual([choices[12],choices[14]]);
  vi.setSystemTime(new Date('2027-01-09T00:00Z'));
  expect(await adapter.getCollections(choices[12])).toEqual([]);
  expect(await adapter.lookupAddresses('GL54 3HJ')).toHaveLength(9);
  const plan={gss_code:'E07000079',active:false,adapter_type:'playwright',scrape_status:'planned',last_success:null,last_scraped:null,
    notes:'Browser-driven enquiry flow that very likely saves a record at the council; untested from Vercel. Left off.'};
  expect(residentAdapter('E07000079',plan,postcode)).toBeNull();
  expect(residentAdapter('E07000079',plan,'GL54 3HJ')).toBe(adapter);
  vi.setSystemTime(now);
  expect(residentAdapter('E07000079',plan,postcode)).toBe(adapter);
  expect(residentAdapter('E07000079',{...plan,active:true},postcode)).toBeNull();
});

it.each([['GL8 8PQ','2026-12-24','2027-01-02'],['GL7 6JB','2026-12-30','2026-12-30']])('restricts %s to individually matched visits alongside the district options',async(pc,food,both)=>{
  vi.useFakeTimers({now:new Date('2026-12-19T12:00Z')});
  const [home,...manual]=await adapter.lookupAddresses(pc);
  expect(home.uprn.startsWith('cd26-home-')).toBe(true);
  expect(manual).toHaveLength(15);
  expect((await adapter.getCollections(home)).map(c=>[c.date,c.bin_type]).sort()).toEqual(
    [[food,'food'],[both,'general'],[both,'recycling']].sort());
  expect(await adapter.getCollections({...home,postcode:pc==='GL8 8PQ'?'GL7 6JB':'GL8 8PQ'})).toEqual([]);
  vi.setSystemTime(new Date(Date.parse(both)+86400000));
  expect(await adapter.getCollections(home)).toEqual([]);
  expect((await adapter.lookupAddresses(pc)).some(a=>a.uprn===home.uprn)).toBe(false);
});
