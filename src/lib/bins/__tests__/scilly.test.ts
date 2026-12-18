import {islandService} from '../scilly-islands';
import {expect,it,vi} from 'vitest';
import {scillyAdapter,scillyDates,scillyRounds} from '../adapters/scilly';
import {buildCalendar} from '../accounts/ics';
import {jointService} from '../shared-service';
import {nextStep} from '../steps';

const code='E06000053';
const table='<table><tr><td>Tuesday</td><td>Wednesday</td><td>Thursday</td><td>Friday</td></tr>'+
  '<tr><td>&nbsp;</td><td>Test Road (west)</td><td>Test Road (east)</td><td>Sample Lane</td></tr></table>';

it('keeps two sections of a street separate and verifies the selection',async()=>{
  expect(jointService(code,null)).toBe(true);
  expect(jointService(code,{active:false})).toBe(false);
  const pc='TR21 0JX';
  const request=vi.fn(async()=>new Response(table));
  vi.stubGlobal('fetch',request);
  try {
    expect(await scillyAdapter.lookupAddresses('TR22 0AA','test')).toEqual([]);
    expect(request).not.toHaveBeenCalled();
    const directory=await scillyAdapter.lookupAddresses(pc);
    expect(nextStep(code,directory).kind).toBe('choose');
    expect(directory.map(a=>a.display)).toEqual(['Sample Lane','Test Road (east)','Test Road (west)']);
    const matches=await scillyAdapter.lookupAddresses(pc,'test road');
    expect(matches).toEqual(directory.slice(1));
    expect(matches[0].uprn).not.toBe(matches[1].uprn);
    const chosen=await scillyAdapter.lookupSelection!(pc,matches[1].uprn);
    expect(chosen?.collections.every(c=>new Date(c.date).getUTCDay()===3)).toBe(true);
    expect(await scillyAdapter.lookupSelection!('TR21 0PS',matches[0].uprn)).toBeNull();
    expect(()=>scillyRounds(table.replace('Tuesday','Monday'))).toThrow();
    expect(()=>scillyRounds(table.replace('east','west'))).toThrow();
  } finally {vi.unstubAllGlobals();}
});

it('keeps the revised visit after its original day and labels unconfirmed weeks',()=>{
  const now=new Date('2026-12-27');
  const collections=scillyDates(5,now);
  expect(collections).toHaveLength(20);
  for(const date of ['2026-12-29','2027-01-04','2027-01-08','2027-01-15','2027-01-22']){
    const entries=collections.filter(c=>c.date===date);
    expect(entries.map(c=>[c.bin_type,c.colour])).toEqual([
      ['general','black'],['recycling','blue'],['recycling','red'],['glass','black']]);
    expect(entries.every(c=>c.dateSource===(date<='2027-01-04'?'holiday':'estimate'))).toBe(true);
  }
  const feed=buildCalendar({collections,code,council:'Scilly',now,uidSeed:'test',siteUrl:'https://example.org'}).replace(/\r\n /g,'');
  expect(feed).toContain('Holiday timetable');
  expect(feed).toContain('(estimated)');
  expect(feed).toContain('8:30am');
  for(const label of ['Glass bottles and jars','Plastics and metals','Paper and card','Black sack'])expect(feed).toContain(label);
  expect(feed.match(/BEGIN:VEVENT/g)).toHaveLength(5);
  expect(feed).not.toContain('7am');
  expect(feed).not.toContain('DTSTART;VALUE=DATE:20270101');
});

it('recognises the original Scilly plan and respects subsequent administrative changes',()=>{
  const plan={gss_code:code,adapter_type:'planned',active:false,scrape_status:'planned',
    last_success:null,last_scraped:null,base_url:'https://www.scilly.gov.uk',
    notes:'No address lookup; street-to-weekday table only.'};
  expect(jointService(code,plan)).toBe(true);
  expect(jointService(code,{...plan,notes:'Disabled'})).toBe(false);
  expect(jointService(code,{...plan,scrape_status:'error'})).toBe(false);
});

it('distinguishes off-island services without assigning St Mary’s dates',async()=>{
  for(const [pc,text] of [['TR22 0PL','St Agnes'],['tr230pr','Bryher'],['TR24 0AB','Tresco'],['TR25 0QL','St Martin’s']]){
    expect(islandService(pc)?.title).toContain(text);
    expect(await scillyAdapter.lookupAddresses(pc)).toEqual([]);
  }
  for(const pc of ['TR21 0JX','TR25','TR22 1PL','TR25 0QLX'])expect(islandService(pc)).toBeNull();
});

it('binds only confirmed Pilots Retreat numbers to the current council street',async()=>{
  const pc='TR21 0PB';
  let html=table.replace('Sample Lane','Pilots Retreat');
  vi.stubGlobal('fetch',async()=>new Response(html));
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date('2026-12-19T11:00Z'));
    const homes=await scillyAdapter.lookupAddresses(pc,'pilots');
    expect(homes.map(h=>h.display)).toEqual(['1 Pilots Retreat','2 Pilots Retreat','12 Pilots Retreat','Pilots Retreat']);
    const id=homes[2].uprn;
    const selected=await scillyAdapter.lookupSelection!(pc,id);
    expect(selected?.collections.filter(c=>c.dateSource==='holiday').map(c=>c.date))
      .toEqual([...Array(4).fill('2026-12-29'),...Array(4).fill('2027-01-04')]);
    expect(await scillyAdapter.lookupSelection!('TR21 0JX',id)).toBeNull();
    html=html.replace('Test Road (east)','Pilots Retreat').replace('Pilots Retreat</td></tr>','Other</td></tr>');
    expect((await scillyAdapter.lookupSelection!(pc,id))?.collections.every(c=>c.dateSource==='estimate')).toBe(true);
    html=table;
    expect(await scillyAdapter.lookupSelection!(pc,id)).toBeNull();
  }finally{vi.useRealTimers();vi.unstubAllGlobals();}
});
