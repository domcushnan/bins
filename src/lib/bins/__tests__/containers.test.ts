import {expect,it} from 'vitest';
import {standardContainers,swatch,withStandardContainers} from '../containers';
import {collectionLabel} from '../collection-label';
import {mapEvents} from '../uk-bin-day';
import {roundCollections} from '../welsh-rounds';
import type {BinCollection} from '../types';

const powys='W06000023';
const now=new Date('2026-12-19T08:00Z');
const event:BinCollection={bin_type:'recycling',date:'2026-12-21',dateSource:'calendar',frequency:'unknown',colour:'unknown'};

it('keeps three Powys boxes on one recycling date and the caddy separate',()=>{
  const dates=['General Rubbish / Wheelie bin','Recycling and Food Waste'].map(label=>({date:event.date,type:{label}}));
  const rows=mapEvents({uprn:'12345678',council:powys,dates},'12345678',now);
  expect(rows.map(c=>[c.bin_type,c.colour])).toEqual([['general','black'],['recycling','unknown'],['food','green']]);
  expect(rows.map(c=>standardContainers(powys,c).map(v=>v.colour))).toEqual([['black'],['red','blue','aqua'],['green']]);
  expect(rows.map(c=>collectionLabel(powys,c))).toEqual(['Black bin · General waste','Recycling boxes','Green food caddy']);
});
it('keeps sacks distinct and leaves the estimated refuse container open',()=>{
  expect(standardContainers(powys,{...event,bin_type:'other',colour:'purple'})[0].kind).toBe('sack');
  const dates=roundCollections(powys,0,'2026-12-14',now);
  expect(dates.find(c=>c.bin_type==='food')?.colour).toBe('green');
  expect(standardContainers(powys,dates.find(c=>c.bin_type==='general')!)).toEqual([]);
});
it('separates the recycling lid from the bin and scopes it to Nottingham',()=>{
  const row={...event,colour:'brown'};
  expect(standardContainers('E06000018',row)[0]).toMatchObject({kind:'bin',colour:'brown',lid:'grey'});
  expect(standardContainers('E07000033',row)).toEqual([]);
  expect(standardContainers('E07000033',{...row,bin_type:'food'})[0].kind).toBe('caddy');
});
it('never picks a default colour by waste stream',()=>{
  for(const value of ['','unknown','unlisted','constructor','__proto__'])expect(swatch(value)).toBeUndefined();
  expect(swatch(' Burgundy ')).toBe('#851e42');
});

it('preserves Bridgend reminders and allows both Denbighshire caddies',()=>{
  const br='W06000013',den='W06000004';
  const food=(code:string)=>roundCollections(code,0,'',now).find(c=>c.bin_type==='food')!;
  expect(food(br).colour).toBe('brown');
  expect(standardContainers(br,food(br))[0].kind).toBe('caddy');
  expect(collectionLabel(br,{...food(br),dateSource:'calendar',notes:'Food caddy (kerbside reminder)'})).toContain('reminder');
  expect(food(den).colour).toBe('unknown');
  expect(collectionLabel(den,food(den))).toContain('Orange body or lid');
});

it('distinguishes both Cotswold black boxes and both bags on one holiday visit',()=>{
  const row={...event,dateSource:'holiday' as const};
  const code='E07000079';
  const items=standardContainers(code,row);
  expect(items.map(c=>[c.colour,c.kind])).toEqual([['black','box'],['black','box'],['white','sack'],['blue','sack']]);
  expect(new Set(items.map(c=>c.contents)).size).toBe(4);
  expect(collectionLabel(code,{...row,bin_type:'food'})).toBe('Grey outdoor food caddy');
  expect(standardContainers(code,event)).toEqual([]);
  expect(standardContainers(code,{...row,bin_type:'garden'})).toEqual([]);
});

it('adds equipment on schedule responses without mutating cache rows or guessing from colour',()=>{
  const blue={...event,colour:'blue'};
  const schedule={gss_code:'N09000004',collections:[blue],stale:true};
  const result=withStandardContainers(schedule);
  expect(result.stale).toBe(true);
  expect(result.collections[0].standardContainers).toEqual([{kind:'bin',colour:'blue',contents:'Recycling'}]);
  expect(blue.standardContainers).toBeUndefined();
  expect(withStandardContainers({...schedule,gss_code:'unknown'})).toEqual({...schedule,gss_code:'unknown'});
  expect(withStandardContainers({...schedule,gss_code:powys}).collections[0].standardContainers).toHaveLength(3);
});

it('separates Bridgend recycling sacks and glass caddy from food and household refuse',()=>{
  const code='W06000013';
  expect(standardContainers(code,event).map(c=>[c.kind,c.colour])).toEqual([
    ['sack','orange'],['sack','blue'],['sack','white'],['caddy','black'],
  ]);
  expect(standardContainers(code,{...event,bin_type:'food'})[0].colour).toBe('brown');
  expect(standardContainers(code,{...event,bin_type:'general'})).toEqual([]);
});

it('keeps lid colours off the body and preserves the Blackpool sack alternative',()=>{
  const code='E06000009';
  const blue={...event,dateSource:'council' as const,colour:'blue'};
  expect(collectionLabel(code,blue)).toContain('Blue lid');
  for(const area of [code,'E09000010'])
    expect(standardContainers(area,blue)[0]).toMatchObject({kind:'bin',lid:'blue',colour:null});
  expect(standardContainers(code,{...blue,colour:'brown',dateSource:'estimate'})[0].contents).toBe('Paper and card');
  expect(standardContainers(code,{...blue,bin_type:'general',colour:'unknown',notes:'Grey bin or red sack'})).toEqual([]);
  expect(standardContainers(code,{...blue,bin_type:'food',colour:'unknown'})[0]).toMatchObject({kind:'caddy',colour:null});
});

it('distinguishes Southend lid descriptions from bags on the same date',()=>{
  const code='E06000033';
  const row={...event,dateSource:'council' as const,colour:'pink',notes:'Pink Lid Recycling Bin (Holiday)'};
  expect(standardContainers(code,row)[0]).toMatchObject({kind:'bin',colour:null,lid:'pink'});
  expect(standardContainers(code,{...row,notes:'Pink sack'})).toEqual([]);
  expect(standardContainers(code,{...row,colour:'blue'})).toEqual([]);
});

it('reads explicit colour words before waste terms without assigning national defaults',async()=>{
  const {inferColour,inferColourWith}=await import('../parsing');
  for(const text of ['Food caddy','General refuse','Paper recycling','Garden waste','Green waste','Glass','Shared recycling','Grey bin or red sack','Black bin with a blue lid'])
    expect(inferColour(text)).toBe('unknown');
  expect(inferColour('Grey recycling bin')).toBe('grey');
  expect(inferColour('Pink recycling sack')).toBe('pink');
  expect(inferColour('Burgundy paper bin')).toBe('burgundy');
  expect(inferColour('Green bin for green waste')).toBe('green');
  expect(inferColourWith([[/^Food caddy$/,'orange']],'Food caddy')).toBe('orange');
});

it('identifies the East Lindsey outdoor caddy separately from recycling alternatives',()=>{
  const code='E07000137';
  const visit={...event,dateSource:'estimate' as const,colour:'purple'};
  const food={...visit,bin_type:'food' as const,colour:'orange'};
  expect(standardContainers(code,food)).toEqual([{kind:'caddy',colour:'black',lid:'orange',contents:'Food waste'}]);
  expect(collectionLabel(code,food)).toContain('orange lid (estimated)');
  expect(standardContainers(code,visit)[0]).toMatchObject({lid:'purple',alternative:{colour:'purple'}});
  expect(standardContainers(code,{...food,dateSource:'council'})).toEqual([]);
});

it('separates container alternatives from simultaneous services',()=>{
  const row={...event,dateSource:'estimate' as const,colour:'grey'};
  const paper=standardContainers('E07000117',row);
  expect(paper).toHaveLength(1);
  expect(paper[0]).toMatchObject({colour:'grey',alternative:{kind:'sack',colour:'white'}});
  expect(standardContainers('E07000117',{...row,colour:'blue'})[0].alternative?.kind).toBe('box');
  expect(standardContainers('E06000006',{...row,bin_type:'general',colour:'unknown',notes:'Black or grey bin'})[0].alternative?.colour).toBe('grey');
  for(const lid of ['red','yellow']){
    const [bin]=standardContainers('E07000123',{...row,colour:lid});
    expect(bin.lid).toBe(lid);
    expect(bin.alternative).toBeUndefined();
  }
});

it('shows the Chichester outdoor food bin and keeps it separate from the garden service',()=>{
  const code='E07000225';
  const food={...event,bin_type:'food' as const,colour:'grey',notes:'Food waste'};
  expect(standardContainers(code,food)).toEqual([{kind:'bin',colour:'grey',lid:'orange',contents:'Food waste'}]);
  expect(collectionLabel(code,food)).toContain('orange lid');
  expect(standardContainers(code,{...food,dateSource:'estimate'})).toEqual([]);
  expect(standardContainers(code,{...event,colour:'burgundy'})[0].contents).toBe('Mixed recycling');
  expect(standardContainers(code,{...event,bin_type:'garden',colour:'green'})[0].contents).toContain('subscribers only');
});

it('shows one Enfield rubbish visit with alternative lids only when indicated',()=>{
  const rubbish={...event,bin_type:'general' as const};
  expect(standardContainers('E09000010',rubbish)).toEqual([]);
  expect(standardContainers('E09000010',{...rubbish,notes:'Black or grey lid · Rubbish'})).toEqual([
    {kind:'bin',colour:null,lid:'black',alternative:{kind:'bin',colour:null,lid:'grey'},contents:'General waste'},
  ]);
});

it('keeps East Renfrewshire presentation warnings and distinguishes the two recycling bins',()=>{
  const council='S12000011';
  const dates=['Green','Blue','Grey','Brown'].map((label,i)=>({
    type:{label},date:['2026-12-25','2027-01-08','2027-01-15','2027-01-22'][i],
  }));
  const visits=mapEvents({council,uprn:'12345678',dates},'12345678',now,council);
  expect(visits.map(c=>standardContainers(council,c)[0]?.contents)).toEqual([
    'Cans, plastics and glass','Paper and card','General waste','Food and eligible garden waste',
  ]);
  expect(collectionLabel(council,visits[0])).toBe('Put out from 7am · Green bin (cans, plastics and glass)');
  expect(standardContainers(council,{...visits[0],bin_type:'general'})).toEqual([]);
});

it('shows Sunderland paper in the blue bin without the retired paper caddy',()=>{
  const recycling={...event,dateSource:'council' as const,colour:'blue'};
  expect(standardContainers('E08000024',recycling)).toEqual([{kind:'bin',colour:'blue',contents:'Dry recycling including paper'}]);
  expect(standardContainers('E08000024',{...recycling,bin_type:'general',colour:'green'})).toEqual([{kind:'bin',colour:'green',contents:'Household waste'}]);
  expect(standardContainers('E08000024',{...recycling,colour:'unknown'})).toEqual([]);
});

it.each(['E07000200','E07000203'])('separates two recycling services in %s without guessing body colour',code=>{
  const paper={...event,notes:'Paper And Card Collection'};
  const mixed={...event,notes:'Recycling Collection'};
  expect(standardContainers(code,paper)[0]).toMatchObject({colour:null,lid:'green'});
  expect(standardContainers(code,mixed)[0]).toMatchObject({colour:null,lid:'blue',alternative:{colour:'blue'}});
  expect(collectionLabel(code,paper)).toContain('Green lid');
  expect(collectionLabel(code,mixed)).toContain('Blue bin or blue lid');
  expect(standardContainers(code,event)).toEqual([]);
  expect(standardContainers(code,{...event,notes:'Food Waste Collection',bin_type:'food'})[0]).toMatchObject({kind:'bin',colour:'grey'});
});

it('keeps North Devon box alternatives and paper bags on one recycling date',()=>{
  const schedule=withStandardContainers({gss_code:'E07000043',collections:[event]});
  expect(schedule.collections).toHaveLength(1);
  const items=schedule.collections[0].standardContainers!;
  expect(items.map(x=>[x.kind,x.colour])).toEqual([['box','blue'],['box','green'],['sack','green'],['sack','brown']]);
  expect(items[1].alternative).toEqual({kind:'box',colour:'black'});
  expect(collectionLabel('E07000043',event)).toContain('green or black');
});

it('shows both Tonbridge recycling containers and the outdoor food lid on two visits',()=>{
  const code='E07000115';
  const recycling={...event,dateSource:'council' as const,colour:'green'};
  const food={...recycling,bin_type:'food' as const,colour:'unknown'};
  const rows=withStandardContainers({gss_code:code,collections:[recycling,food]}).collections;
  expect(rows).toHaveLength(2);
  expect(rows[0].standardContainers).toMatchObject([{kind:'bin',colour:null,lid:'green'},{kind:'box',colour:'green'}]);
  expect(rows[1].standardContainers).toMatchObject([{kind:'bin',colour:'black',lid:'orange'}]);
  expect(collectionLabel(code,food)).toContain('orange lid');
  expect(collectionLabel(code,recycling)).toContain('Green box');
});

it('keeps Hull food and garden together and preserves the reported bin colours',()=>{
  const council='E06000010';
  const dates=['Black Bin','Blue Bin','Brown Bin'].map(label=>({date:event.date,type:{label}}));
  const visits=mapEvents({uprn:'12345678',council,dates},'12345678',now,council);
  expect(visits.map(c=>c.colour).sort()).toEqual(['black','blue','brown']);
  expect(standardContainers(council,visits.find(c=>c.bin_type==='garden')!)).toEqual([{kind:'bin',colour:'brown',contents:'Food and garden waste'}]);
});

it('distinguishes brown recycling, combined food, garden and a separate caddy by council',()=>{
  const visit={...event,dateSource:'council' as const,colour:'brown'};
  expect(standardContainers('W06000018',visit)[0].contents).toBe('Recycling');
  expect(standardContainers('S12000030',{...visit,bin_type:'food'})[0].contents).toContain('permitted garden');
  expect(standardContainers('E08000034',{...visit,bin_type:'garden'})[0].contents).toBe('Garden waste');
  expect(standardContainers('S12000008',{...visit,bin_type:'food',colour:'green'})[0].kind).toBe('caddy');
  expect(standardContainers('S12000008',{...visit,colour:'blue'})[0]).toMatchObject({lid:'blue',colour:null});
  expect(standardContainers('S12000008',event)).toEqual([]);
});

it('marks only the Harborough lids and keeps the bin bodies unspecified',()=>{
  for(const [bin_type,colour] of [['recycling','blue'],['general','black']] as const){
    const row={...event,bin_type,colour,dateSource:'council' as const};
    expect(standardContainers('E07000131',row)).toMatchObject([{kind:'bin',colour:null,lid:colour}]);
    expect(collectionLabel('E07000131',row).toLowerCase()).toContain(colour+' lid');
    expect(standardContainers('E07000131',{...row,dateSource:'estimate'})).toEqual([]);
  }
});

it('keeps Norwich sack alternatives on the same visit and leaves outdoor food bin colour open',()=>{
  const {collections}=withStandardContainers({gss_code:'E07000148',collections:[
    {...event,colour:'blue'},{...event,bin_type:'food'},{...event,bin_type:'general',colour:'black'},
  ] as BinCollection[]});
  expect(collections.map(c=>c.standardContainers)).toMatchObject([
    [{kind:'bin',colour:'blue',alternative:{kind:'sack',colour:null}}],
    [{kind:'bin',colour:null}],
    [{kind:'bin',colour:'black',alternative:{kind:'sack',colour:'black'}}],
  ]);
  expect(collections.map(c=>collectionLabel('E07000148',c))).toEqual([
    'Recycling · Blue bin or recycling bag','Food waste · Outdoor food bin','General waste · Black bin or black sack',
  ]);
  expect(standardContainers('E07000148',{...event,colour:'blue',dateSource:'estimate'})).toEqual([]);
});

it('keeps Rother equipment alternatives separate from the checked household dates',()=>{
  const code='E07000064';
  const recycling={...event,dateSource:'council' as const};
  const food={...recycling,bin_type:'food' as const};
  const general={...recycling,bin_type:'general' as const};
  const {collections}=withStandardContainers({gss_code:code,collections:[recycling,food,general]});
  expect(collections.map(c=>c.colour)).toEqual(['unknown','unknown','unknown']);
  expect(collections.map(c=>c.standardContainers)).toMatchObject([
    [{kind:'bin',colour:'green',alternative:{kind:'sack',colour:'pink'}}],
    [{kind:'caddy',colour:null,lid:'orange',alternative:{kind:'bin',colour:null}}],
    [{kind:'bin',colour:'black',alternative:{kind:'sack',colour:null}}],
  ]);
  expect(collections.map(c=>collectionLabel(code,c))).toEqual([
    'Recycling · Green bin or pink sacks','Food waste · Orange-lid caddy or communal bin','General waste · Black bin or sacks',
  ]);
  for(const other of [event,{...recycling,colour:'pink'},{...food,notes:'Shared bin'}]){
    expect(standardContainers(code,other)).toEqual([]);
    expect(collectionLabel(code,other)).not.toContain(' or ');
  }
});
