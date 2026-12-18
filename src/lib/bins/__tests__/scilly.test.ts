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
  expect(collections.slice(0,5).map(c=>[c.date,c.dateSource])).toEqual([
    ['2026-12-29','holiday'],['2026-12-29','holiday'],
    ['2027-01-04','holiday'],['2027-01-04','holiday'],['2027-01-08','estimate'],
  ]);
  const feed=buildCalendar({collections,code,council:'Scilly',now,uidSeed:'test',siteUrl:'https://example.org'}).replace(/\r\n /g,'');
  expect(feed).toContain('Holiday timetable');
  expect(feed).toContain('(estimated)');
  expect(feed).toContain('8:30am');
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
