import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {NextRequest} from 'next/server';
import {POST as addresses} from '@/app/api/bins/addresses/route';
import {POST as schedule} from '@/app/api/bins/schedule/route';
import {localCalendar} from '../local-calendars';
import {withStandardContainers} from '../containers';
import {collectionLabel} from '../collection-label';
import {nextStep} from '../steps';

const state=vi.hoisted(()=>({db:vi.fn(),stored:false,postcode:'ZZ1 1ZZ',code:'E08000030'}));
vi.mock('../db',()=>({binsDb:{from:state.db}}));
vi.mock('../stored-only',()=>({storedOnly:()=>state.stored}));
vi.mock('../stored-reader',()=>({readSnapshot:async()=>null}));
vi.mock('../postcodes',()=>({lookupPostcode:async()=>({status:'found',match:{
  postcode:state.postcode,gss_code:state.code,council_name:'Test',
}})}));
const request=(extra:object={})=>new NextRequest('https://example.org/',{method:'POST',
  body:JSON.stringify({postcode:'zz11zz',gss_code:state.code,propertyMap:true,
    uprn:'wal26-ZZ11ZZ-2026-12-19',address:'Ignore this',...extra})});
beforeEach(()=>{
  vi.useFakeTimers().setSystemTime(new Date('2026-12-19T09:00Z'));
  state.stored=false;
  state.postcode='ZZ1 1ZZ';
  state.code='E08000030';
  state.db.mockImplementation(()=>{throw new Error('directory reached');});
});
afterEach(()=>{vi.useRealTimers();vi.clearAllMocks();});

it.each([['E08000030',10],['E07000145',8],['E06000017',35],['E09000010',15]] as const)(
  'keeps all %s choices available without directory reads',async(code,count)=>{
    state.code=code;
    const {addresses:options}=await (await addresses(request())).json();
    expect(options).toHaveLength(count);
    for(const option of options){
      const response=await schedule(request({uprn:option.uprn}));
      const result=await response.json();
      expect(response.status).toBe(200);
      expect(result.address).toBe(code==='E08000030'?'Previous round · '+option.display.split(' · ')[0]:option.display);
      expect(result.collections.length).toBeGreaterThan(0);
      if(code==='E08000030'||code==='E07000145'){
        expect(option.usualWeekday).toBe(option.display.split(' ')[0]);
        expect(option.weekdayPreview.length).toBeGreaterThan(0);
        for(const visit of option.weekdayPreview)
          expect(result.collections).toContainEqual(expect.objectContaining(visit));
      }
      if(code==='E09000010')expect(result.collections.some((c:{bin_type:string})=>c.bin_type==='food')).toBe(true);
      expect(result.collections.filter((c:{bin_type:string})=>c.bin_type!=='food' || code==='E09000010')
        .every((c:{standardContainers:unknown[]})=>c.standardContainers.length===1)).toBe(true);
    }
    expect(state.db).not.toHaveBeenCalled();
  });

it('requires confirmation and only permits extra bags on the specified Walsall visit',async()=>{
  const rows=localCalendar(state.code)!('ZZ1 1ZZ',new Date());
  const labels=rows.flatMap(o=>o.collections.map(c=>[c.date,collectionLabel(state.code,c)]));
  expect(labels.filter(([,label])=>label.includes('extra'))).toEqual([
    ['2027-01-08','Grey rubbish bin · Up to 2 extra rubbish bags'],
    ['2027-01-02','Grey rubbish bin · 1 extra rubbish bag allowed'],
  ]);
  vi.setSystemTime(new Date('2027-01-15T10:00Z'));
  const choices=(await (await addresses(request())).json()).addresses;
  expect(choices).toHaveLength(1);
  expect(nextStep(state.code,choices).kind).toBe('choose');
  expect((await schedule(request())).status).toBe(400);
});
it('rejects wrong districts and cross-postcode selections and honours stored-only rules',async()=>{
  expect((await schedule(request({uprn:'wal26-ZZ12ZZ-2026-12-19'}))).status).toBe(400);
  expect((await schedule(request({gss_code:'E07000145',uprn:'gy26-ZZ11ZZ-Friday-black'}))).status).toBe(400);
  state.stored=true;
  expect((await addresses(request())).status).toBe(404);
  expect((await schedule(request())).status).toBe(404);
  expect(state.db).not.toHaveBeenCalled();
});
it('retains directory lookup for non-interactive, unrelated and expired options',async()=>{
  expect(localCalendar('constructor')).toBeUndefined();
  expect(localCalendar('E08000030','gy26-test')).toBeUndefined();
  await expect(addresses(request({propertyMap:false}))).rejects.toThrow('directory reached');
  vi.setSystemTime(new Date('2027-04-01T09:00Z'));
  await expect(addresses(request())).rejects.toThrow('directory reached');
  expect((await schedule(request())).status).toBe(400);
});

it('keeps the checked Enfield property distinct from resident-selected calendars',()=>{
  const calendar=localCalendar('E09000010')!;
  const rows=calendar('EN1 3RA',new Date());
  expect(rows).toHaveLength(16);
  const id=rows[0].choice.uprn;
  expect(id.startsWith('en26-home-')).toBe(true);
  expect(rows[0].collections.find(c=>c.bin_type==='general')).toMatchObject({date:'2026-12-31',usualDate:'2026-12-30',dateSource:'holiday'});
  expect(calendar('N14 6QH',new Date()).some(o=>o.choice.uprn===id)).toBe(false);
  expect(calendar('EN1 3RA',new Date('2027-01-10T10:00Z'))).toHaveLength(0);
});

it.each([
  ['E07000080','GL14 2PX','GL14 1BP','2027-01-03',15],
  ['E07000181','OX28 5NG','OX7 3ST','2027-04-01',10],
  ['E07000044','PL8 1HY','PL21 0PN','2027-01-17',10],
] as const)('resolves %s checked homes and manual rounds independently',async(code,pc,other,end,count)=>{
  state.code=code;
  const calendar=localCalendar(code)!;
  const [home,...manual]=calendar(pc,new Date());
  expect(home.choice.uprn).toContain('-home-');
  expect(manual).toHaveLength(count);
  expect(calendar(other,new Date()).some(o=>o.choice.uprn===home.choice.uprn)).toBe(false);
  expect(calendar(pc,new Date(end+'T12:00Z'))).toEqual([]);
  expect((await schedule(request({uprn:home.choice.uprn}))).status).toBe(400);
  const options=(await (await addresses(request())).json()).addresses;
  expect(options).toHaveLength(count);
  for(const {uprn} of options){
    const response=await schedule(request({uprn}));
    expect(response.status).toBe(200);
    const result=await response.json();
    expect(result.collections.length).toBeGreaterThan(0);
    expect(result.address).not.toBe('Ignore this');
    if(code==='E07000044'){
      const items=result.collections.find((c:{bin_type:string})=>c.bin_type==='recycling').standardContainers;
      expect(items).toMatchObject([{kind:'box',colour:null},{kind:'box',colour:null},{kind:'sack',colour:'white'}]);
    }
  }
  expect(state.db).not.toHaveBeenCalled();
});

it('retains the same South Hams equipment on the checked visit and later holiday dates',()=>{
  const code='E07000044';
  const [home]=localCalendar(code)!('PL21 0PN',new Date());
  const {collections}=withStandardContainers({gss_code:code,collections:home.collections});
  const recycling=collections.filter(c=>c.bin_type==='recycling');
  expect(recycling.map(c=>c.dateSource)).toEqual(['council','holiday','holiday','holiday']);
  for(const visit of recycling)expect(visit.standardContainers).toMatchObject([
    {kind:'box',colour:null},{kind:'box',colour:null},{kind:'sack',colour:'white'},
  ]);
});

it.each([
  ['E09000001',6,'2028-01-01'],['E07000137',20,'2027-03-26'],
  ['E06000006',10,'2027-03-26'],['E07000117',10,'2027-03-26'],
] as const)('validates %s resident choices locally and preserves estimate labels',async(code,count,expiry)=>{
  state.code=code;
  const {addresses:choices}=await (await addresses(request())).json();
  expect(choices).toHaveLength(count);
  for(const choice of choices){
    const result=await (await schedule(request({uprn:choice.uprn}))).json();
    expect(result.collections.length).toBeGreaterThan(0);
    expect(result.collections.every((c:{dateSource:string})=>c.dateSource==='estimate')).toBe(true);
  }
  const id=choices[0].uprn.replace('ZZ11ZZ','XX11XX');
  expect((await schedule(request({uprn:id}))).status).toBe(400);
  expect(localCalendar(code)!('ZZ1 1ZZ',new Date(expiry+'T12:00Z'))).toEqual([]);
  expect(state.db).not.toHaveBeenCalled();
});

it.each([
  ['E07000038',10],['E07000123',10],['E07000119',40],['E07000090',20],
  ['E06000060',15],['E09000020',2],['N09000005',60],
] as const)('rebuilds every available %s option without using the directory',async(code,count)=>{
  state.code=code;
  const result=await (await addresses(request())).json();
  const rows=localCalendar(code)!('ZZ1 1ZZ',new Date());
  expect(result.next_step).toBe('choose');
  expect(result.addresses).toHaveLength(count);
  expect(new Set(rows.map(r=>r.choice.uprn)).size).toBe(count);
  for(const {choice,collections,address} of rows){
    const res=await schedule(request({uprn:choice.uprn}));
    expect(res.status).toBe(200);
    const data=await res.json();
    expect(data.address).toEqual(address);
    expect(data.collections).toEqual(withStandardContainers({gss_code:code,collections}).collections);
    expect(collections.length).toBeGreaterThan(0);
    expect(collections.every(c=>c.date>='2026-12-19' && c.dateSource)).toBe(true);
  }
  expect((await schedule(request({uprn:rows[0].choice.uprn+'-invalid'}))).status).toBe(400);
  expect(state.db).not.toHaveBeenCalled();
});

it('keeps the last southern North East Derbyshire choice explicit and excludes expired options',async()=>{
  state.code='E07000038';
  vi.setSystemTime(new Date('2027-01-15T12:00Z'));
  const data=await (await addresses(request())).json();
  expect(data.next_step).toBe('choose');
  expect(data.addresses).toHaveLength(1);
  expect(data.addresses[0].uprn).toBe('ned26-B-Friday');
  expect((await schedule(request({uprn:'ned26-A-Friday'}))).status).toBe(400);
  vi.setSystemTime(new Date('2027-01-16T12:00Z'));
  expect((await schedule(request({uprn:'ned26-B-Friday'}))).status).toBe(400);
  expect(state.db).not.toHaveBeenCalled();
});

it.each([
  ['E07000202','IP2 9NF','ip27-home-'],['E06000008','BB1 8NW','bwd-home-'],
  ['E07000045','TQ12 5JG','tdc26-home-'],['N09000008','BT40 1PS','mea-home-'],
  ['N09000010','BT35 8XB','nm27-home-'],['W06000011','SA2 0RQ','sw26-'],
  ['E07000079','GL7 6JB','cd26-home-'],['E07000079','GL54 3HJ','nl26-'],
])('rebuilds %s choices in %s and rejects substitutions without the directory',async(code,postcode,prefix)=>{
  state.postcode=postcode;
  state.code=code;
  const options=(await (await addresses(request({postcode}))).json()).addresses;
  const {uprn,display}=options[0];
  expect(uprn.startsWith(prefix)).toBe(true);
  const response=await schedule(request({postcode,uprn}));
  const data=await response.json();
  expect(data.address).toBe(display);
  expect(data.collections.length).toBeGreaterThan(0);
  if(!['W06000011','E07000079'].includes(code)){
    expect(data.collections.every((c:{standardContainers:unknown[]})=>c.standardContainers.length)).toBe(true);
  }
  expect((await schedule(request({postcode,uprn:uprn+'-wrong'}))).status).toBe(400);
  state.postcode='ZZ1 1ZZ';
  expect((await schedule(request({uprn}))).status).toBe(400);
  state.postcode=postcode;
  state.stored=true;
  expect((await addresses(request({postcode}))).status).toBe(404);
  expect((await schedule(request({postcode,uprn}))).status).toBe(404);
  expect(state.db).not.toHaveBeenCalled();
});

it('keeps food and garden in one brown bin and distinguishes a green lid from the body',()=>{
  const now=new Date();
  const organic=localCalendar('N09000010')!('BT35 8XB',now)[0].collections.find(c=>c.bin_type==='garden')!;
  const ip=localCalendar('E07000202')!('IP2 9NF',now)[0].collections.find(c=>c.colour==='green')!;
  expect(withStandardContainers({gss_code:'N09000010',collections:[organic]}).collections[0].standardContainers)
    .toEqual([{kind:'bin',colour:'brown',contents:'Food and garden waste'}]);
  expect(withStandardContainers({gss_code:'E07000202',collections:[ip]}).collections[0].standardContainers)
    .toEqual([{kind:'bin',lid:'green',colour:null,contents:'Paper and cardboard'}]);
});

it.each([
  ['S42 5LF','North Wingfield','South'],
  ['S18 1AA','Dronfield','North'],
  ['S44 6XH',null,null],
] as const)('keeps both North East Derbyshire calendars for %s',async(pc,town,area)=>{
  state.code='E07000038';
  state.postcode=pc;
  const data=await (await addresses(request({postcode:pc}))).json();
  expect(data.addresses).toHaveLength(10);
  for(const r of data.addresses)expect(r.derbyshireHint).toEqual(town?{town,area}:undefined);
  for(const letter of ['A','B']){
    const result=await schedule(request({postcode:pc,uprn:'ned26-'+letter+'-Friday'}));
    expect(result.status).toBe(200);
    for(const c of (await result.json()).collections)expect(c.dateSource).toBe('estimate');
  }
  expect(state.db).not.toHaveBeenCalled();
});

it('uses only the selected Leeds black and green schedule and honours stored-only mode',async()=>{
  state.code='E08000035';
  state.postcode='LS17 5AB';
  const homes=(await (await addresses(request())).json()).addresses;
  expect(homes).toHaveLength(29);
  const home=homes[0];
  const selection={postcode:home.postcode,uprn:home.uprn,address:home.display};
  expect(home.uprn.startsWith('lds-open-')).toBe(true);
  const response=await schedule(request(selection));
  const data=await response.json();
  expect(data.collections).toHaveLength(13);
  expect(data.collections[0]).toMatchObject({date:'2026-12-19',colour:'green',dateSource:'council',
    standardContainers:[{kind:'bin',colour:'green'}]});
  expect(data.collections[1]).toMatchObject({date:'2026-12-28',colour:'black',frequency:'unknown'});
  expect(data.cached_at.slice(0,10)).toBe('2026-12-15');
  expect((await schedule(request({...selection,address:homes[1].display}))).status).toBe(400);
  state.postcode='LS10 1DH';
  expect((await schedule(request(selection))).status).toBe(400);
  state.stored=true;
  expect((await addresses(request())).status).toBe(404);
  expect(state.db).not.toHaveBeenCalled();
});

it('keeps distinct Leeds rotations, excludes complex rounds and retires older open data',()=>{
  const options=localCalendar('E08000035')!;
  const now=new Date();
  const homes=options('LS10 3LA',now);
  expect(homes).toHaveLength(26);
  expect(new Set(homes.map(h=>JSON.stringify(h.collections))).size).toBe(2);
  expect(options('LS10 2NA',now)).toEqual([]);
  expect(options('LS17 5PG',now)).toEqual([]);
  expect(options('LS10 1DH',new Date('2026-12-22T23:59Z'))).toHaveLength(42);
  expect(options('LS10 1DH',new Date('2026-12-23T00:00Z'))).toEqual([]);
  expect(localCalendar('E08000035','123456')).toBeUndefined();
});

it('bounds the Leeds full picker directory wait without reviving disabled adapters',async()=>{
  state.code='E08000035';
  state.postcode='LS17 5AB';
  const abortSignal=vi.fn().mockReturnValue({maybeSingle:async()=>({status:403,data:null,error:{message:'Unavailable'}})});
  state.db.mockReturnValueOnce({select:()=>({eq:()=>({abortSignal})})});
  const response=await addresses(request({propertyMap:false}));
  expect(abortSignal).toHaveBeenCalledWith(expect.any(AbortSignal));
  expect(response.status).toBe(500);
});

it.each([['HP19 9RG',39],['HP11 2SR',0]] as const)('scopes north labels to %s',async(postcode,n)=>{
  state.code='E06000060';
  state.postcode=postcode;
  const data=await (await addresses(request({postcode}))).json();
  expect(data.addresses).toHaveLength(15);
  expect(data.addresses.flatMap((a:{bucksHomes?:string[][]})=>a.bucksHomes??[])).toHaveLength(n);
});

it('offers Amersham labels without North property references and keeps the seasonal picker separate',async()=>{
  state.code='E06000060';
  state.postcode='HP6 5DD';
  const read=async()=>await (await addresses(request({postcode:state.postcode,preferSuggestions:true}))).json();
  const data=await read();
  expect(data.suggestions).toHaveLength(27);
  expect(data.addresses).toHaveLength(15);
  expect(data.addresses.some((a:{bucksHomes?:unknown})=>a.bucksHomes)).toBe(false);
  vi.setSystemTime(new Date('2027-01-17T10:00Z'));
  expect(await read()).toMatchObject({addresses:[],suggestions:data.suggestions});
});

it('offers Fylde homes alongside weekday options and preserves the latter outside FY8',async()=>{
  state.code='E07000119';
  for(const postcode of ['FY8 2HA','FY4 5FW']){
    state.postcode=postcode;
    const result=await (await addresses(request({postcode,preferSuggestions:true}))).json();
    expect(result.addresses.length).toBeGreaterThanOrEqual(10);
    expect(result.suggestions?.length??0).toBe(postcode==='FY8 2HA'?23:0);
  }
});
