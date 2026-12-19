import {expect,it} from 'vitest';
import {CITY_CODE,cityOfLondonAdapter as adapter,cityDates,cityService} from '../adapters/city-of-london';
import {jointService} from '../shared-service';
import {buildCalendar} from '../accounts/ics';

const now=new Date('2026-12-18T12:00:00Z');
const pc='EC2Y 8AD';

it('excludes holidays and Sundays for all six services, with no guessed catch-up runs',async()=>{
  const options=await adapter.lookupAddresses(pc);
  expect(options).toHaveLength(6);
  for(const option of options){
    expect(cityService('EC1Y 0SN',option.uprn)).toBeUndefined();
    const events=cityDates(pc,option.uprn,now);
    expect(events.length).toBeGreaterThan(0);
    expect(events.every(e=>e.dateSource==='estimate' && new Date(e.date).getUTCDay()!==0 &&
      !['2026-12-25','2026-12-28','2027-01-01'].includes(e.date))).toBe(true);
  }
  expect(cityDates(pc,options[0].uprn,new Date('2028-01-01'))).toEqual([]);
  expect(await adapter.lookupSelection!(pc,'unknown')).toBeNull();
});

it('keeps the four estates distinct',async()=>{
  const options=await adapter.lookupAddresses(pc);
  expect(options.slice(0,4).map(o=>cityService(pc,o.uprn)?.cutoff)).toEqual([480,540,750,540]);
  expect(cityDates(pc,options[0].uprn,now).filter(e=>e.date==='2026-12-18').map(e=>e.bin_type)).toEqual(['general','recycling','food']);
  expect(cityDates(pc,options[1].uprn,now).filter(e=>e.bin_type==='food').map(e=>e.date)).toEqual([
    '2026-12-21','2026-12-24','2026-12-31','2027-01-04','2027-01-07',
  ]);
  for(const o of options.slice(2,4)){
    const events=cityDates(pc,o.uprn,now);
    expect(events.some(e=>e.bin_type==='general')).toBe(false);
    expect(events.every(e=>[2,5].includes(new Date(e.date).getUTCDay()))).toBe(true);
  }
});
it('keeps private block food separate and uses evening bag times in exports',async()=>{
  const [store,bags]=(await adapter.lookupAddresses(pc)).slice(4);
  expect(cityDates(pc,store.uprn,now).some(e=>e.bin_type==='food')).toBe(false);
  const collections=cityDates(pc,bags.uprn,now);
  expect(collections.filter(e=>e.bin_type==='food').every(e=>[1,3,5].includes(new Date(e.date).getUTCDay()))).toBe(true);
  const feed=buildCalendar({code:CITY_CODE,council:'City',uidSeed:'test',siteUrl:'https://example.org',collections,now}).replace(/\r\n /g,'');
  expect(feed).toContain('6pm and 8pm');
  expect(feed).toContain('Estimated');
  expect(feed).not.toContain('7am');
  expect(feed).not.toContain('20261225T');
});
it('recognises only the untouched council plan',()=>{
  const row={gss_code:CITY_CODE,active:false,adapter_type:'planned',scrape_status:'planned',last_success:null,
    last_scraped:null,base_url:'https://www.cityoflondon.gov.uk',notes:'No address lookup; fixed schedules by property type.'};
  expect(jointService(CITY_CODE,row)).toBe(true);
  expect(jointService(CITY_CODE,{...row,notes:'Disabled'})).toBe(false);
});

it.each([
  ['ec2y8nj','Shakespeare Tower','barbican'],
  ['EC2Y 8BE','Brandon Mews','barbican'],
  ['EC2Y 8BH','Wallside','barbican'],
  ['EC2Y 8HD','Frobisher Crescent','barbican'],
  ['EC2Y 8NA','Lauderdale Tower','barbican'],
  ['EC2Y 8NQ','Ben Jonson House','barbican'],
  ['EC2Y 8AX','Andrewes House','barbican'],
  ['EC2Y 8NE','John Trundle Court','barbican'],
  ['ec2y8dd','Cromwell Tower','barbican'],
  ['EC1Y 0SN','Crescent House','golden'],
  ['E1 7EF','Petticoat Tower','middlesex'],
  ['E1 7AD','Petticoat Square','middlesex'],
  ['E1 7EA','Petticoat Square','middlesex'],
  ['e17eb','Petticoat Square','middlesex'],
  ['E1 7ED','Petticoat Square','middlesex'],
  ['E1 8AB','Guinness Court','mansell'],
  ['e18ae','Guinness Court','mansell'],
  ['E1 8AQ','Guinness Court','mansell'],
])('offers the right block and preserves all six alternatives at %s',async(postcode,block,key)=>{
  const [home,...alternatives]=await adapter.lookupAddresses(postcode);
  expect(home.display.startsWith(block+', ')).toBe(true);
  expect(alternatives).toHaveLength(6);
  const estate=alternatives.find(a=>a.uprn.endsWith('-'+key))!;
  expect(cityService(postcode,home.uprn)?.key).toBe(key);
  expect(cityDates(postcode,home.uprn,now)).toEqual(cityDates(postcode,estate.uprn,now));
  expect(cityDates(postcode,home.uprn,now).every(e=>e.dateSource==='estimate')).toBe(true);
  expect((await adapter.lookupSelection!(postcode,home.uprn))?.address).toBe(home.display);
  expect(await adapter.lookupSelection!('EC2Y 8DR',home.uprn)).toBeNull();
  expect(cityService(postcode,home.uprn+'x')).toBeUndefined();
});

it.each(['EC2Y 8AF','EC2Y 8DA','EC2Y 8AD','EC2Y 5EJ','EC1Y 8AA','E1 7AW','E1 8RB'])('does not suggest an unreviewed building for %s',async postcode=>{
  const options=await adapter.lookupAddresses(postcode);
  expect(options).toHaveLength(6);
  expect(options.some(o=>o.uprn.startsWith('city-block-'))).toBe(false);
});

it('separates City doorstep caddies from street bags and shared bins',async()=>{
  const {standardContainers}=await import('../containers');
  const {collectionLabel}=await import('../collection-label');
  const [estate,,,,store,bags]=await adapter.lookupAddresses(pc);
  const get=(id:string)=>cityDates(pc,id,now).filter(e=>e.date==='2026-12-18');
  expect(get(store.uprn).flatMap(e=>standardContainers(CITY_CODE,e))).toEqual([]);
  expect(get(bags.uprn).map(e=>collectionLabel(CITY_CODE,e))).toEqual(['White rubbish bag','Clear recycling sack','Food waste bag']);
  expect(get(estate.uprn).flatMap(e=>standardContainers(CITY_CODE,e))).toMatchObject([
    {kind:'sack',transparent:true,colour:null},{kind:'caddy',colour:null},
  ]);
  expect(get(bags.uprn).flatMap(e=>standardContainers(CITY_CODE,e))).toMatchObject([
    {kind:'sack',colour:'white'},{kind:'sack',transparent:true},{kind:'sack',colour:null},
  ]);
});
