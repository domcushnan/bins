import {it,expect,vi,afterEach} from 'vitest';
import {householdCalendar,norwichGrid,norwichMapAdapter} from '../adapters/norwich-map';
import {jointSchedule} from '../shared-service';

const url='https://www.norwich.gov.uk/sites/default/files/2026-09/W1_Wed.pdf';
const html='Your waste and recycling are collected on alternate weeks.</br>Your food waste is collected every week.</br>Your normal collection day: <strong>Wednesday</strong></br>Your next collection: 14/01/2026';
afterEach(()=>vi.unstubAllGlobals());
it('requires matching normal weekday and household services despite a stale next date',()=>{
  expect(householdCalendar(html,url)).toEqual({day:'Wed',week:'1'});
  expect(householdCalendar(html+' communal bins',url)).toBeNull();
  expect(householdCalendar(html,url.replace('Wed','Tue'))).toBeNull();
  expect(householdCalendar(html,url.replace('www.norwich.gov.uk','example.org'))).toBeNull();
  expect(householdCalendar(html,url+'?x')).toBeNull();
});
it('extracts both streams by position across year end and fails closed on missing dates',()=>{
  const cells=['2026-27','General waste','and food waste','Week one','Wednesday'].map(text=>({text,x:10,y:500}));
  cells.push({text:'Recycling and food waste',x:10,y:261});
  const months=new Set<string>();
  for(let i=0;i<52;i++){
    const date=new Date(Date.UTC(2026,9,7+i*7));
    if(i===12)date.setTime(Date.UTC(2027,0,2));
    const m=date.getUTCMonth();
    const slot=(m+3)%12;
    const text=date.toLocaleDateString('en-GB',{month:'short',timeZone:'UTC'}).slice(0,3).toUpperCase()+'’'+String(date.getUTCFullYear()).slice(2);
    const x=30+60*(slot%4),y=(i%2?240:430)-39*Math.floor(slot/4);
    if(!months.has(text+y))cells.push({text,x,y});
    months.add(text+y);
    cells.push({text:String(date.getUTCDate()).padStart(2,'0'),x:x+15,y:y-18});
  }
  const parsed=norwichGrid(cells.reverse(),'Wed','1');
  expect(parsed.length).toBe(104);
  expect(parsed.filter(c=>c.date==='2027-01-02').map(c=>c.bin_type)).toEqual(['general','food']);
  expect(norwichGrid(cells.slice(5),'Wed','1')).toEqual([]);
});
it('only offers exact postcode matches, and never fetches details for made-up keys',async()=>{
  const fetcher=vi.fn(async()=>Response.json({features:['10 Test Road, Norwich, NR1 1ZZ','20 Test Road, Norwich, NR1 1ZA'].map(LlpgAddress=>({attributes:{LlpgAddress}}))}));
  vi.stubGlobal('fetch',fetcher);
  expect(await jointSchedule(norwichMapAdapter,'E07000148','NR1 1ZZ','nor-fake')).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(await norwichMapAdapter.lookupAddresses('not a postcode')).toEqual([]);
  expect(fetcher).toHaveBeenCalledTimes(1);
  const offers=await norwichMapAdapter.lookupAddresses('nr11zz');
  expect(offers.map(o=>o.display)).toEqual(['10 Test Road, Norwich, NR1 1ZZ']);
  expect(offers[0].uprn).toMatch(/^nor-[0-9a-f]{24}$/);
});
