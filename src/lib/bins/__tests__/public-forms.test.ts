import {collectionLabel} from '../collection-label';
import {standardContainers} from '../containers';
import {it,expect} from 'vitest';
import {aberdeenDates} from '../adapters/aberdeen';
import {suffolkDates} from '../adapters/suffolk-joint';

const now=new Date('2026-12-18T10:00:00Z');
it('reads only the published dates under known Aberdeen service headings',()=>{
  const rows=aberdeenDates(`Monday 28 December 2026
Mixed Recycling Bin
Monday 14 December 2026
Monday 21 December 2026
Food and Garden Bin
Monday 21 December 2026
General Waste Bin
Monday 04 January 2027
Last update
Tuesday 05 January 2027`,now);
  expect(rows.map(r=>[r.date,r.bin_type])).toEqual([
    ['2026-12-21','recycling'],['2026-12-21','food'],['2027-01-04','general'],
  ]);
  expect(rows.every(row=>row.dateSource==='council')).toBe(true);
  const standard=rows.flatMap(row=>standardContainers('S12000033',row));
  expect(rows.flatMap(row=>standardContainers('S12000033',{...row,dateSource:undefined}))).toEqual(standard);
  for(const dateSource of ['council',undefined] as const){
    expect(rows.map(row=>collectionLabel('S12000033',{...row,dateSource}))).toEqual([
      'Mixed recycling · Blue lid','Food and permitted garden waste · Brown lid','General waste · Grey bin',
    ]);
  }
  expect(standard).toEqual([
    {kind:'bin',colour:null,lid:'blue',contents:'Mixed recycling'},
    {kind:'bin',colour:null,lid:'brown',contents:'Food and permitted garden waste'},
    {kind:'bin',colour:'grey',contents:'General waste'},
  ]);
  expect(standardContainers('S12000033',{...rows[1],dateSource:'council',notes:'Food Bin'})).toEqual([]);
  expect(standardContainers('S12000033',{...rows[0],dateSource:'estimate'})).toEqual([]);
});
it('uses holiday dates, retains paper and card, excludes trade and duplicates',()=>{
  const rows=suffolkDates([
    ['Trade Refuse Collection','Monday 04 Jan 2027','Thursday - Fortnightly'],
    ['Food Waste Collection','Monday 04 Jan 2027','Every Thursday'],
    ['Food Waste Collection','Monday 04 Jan 2027','Every Thursday'],
    ['Paper And Card Collection','Friday 08 Jan 2027','Wednesday - Week 1'],
    ['Refuse Collection (General Rubbish)','Saturday 02 Jan 2027','Wednesday - Week 3'],
    ['Food Waste Collection','Monday 14 Dec 2026','Every Monday'],
  ],now);
  expect(rows.map(r=>[r.date,r.bin_type])).toEqual([
    ['2027-01-02','general'],['2027-01-04','food'],['2027-01-08','recycling'],
  ]);
});

it('reads local dashboard dates once across overlapping months and ignores unrelated events',async()=>{
  const {peakDates}=await import('../adapters/peak-dashboard');
  const label=' Begin From Wednesday, December 30, 2026 at 12:00:00 AM GMT';
  const rows=peakDates(['Rubbish'+label,'Food'+label,'Food'+label,'Unknown'+label,
    'Garden Begin From Wednesday, December 2, 2026 at 12:00:00 AM GMT',
    'Recycling Begin From Wednesday, January 6, 2027 at 12:00:00 AM GMT'],now);
  expect(rows.map(r=>[r.date,r.bin_type])).toEqual([
    ['2026-12-30','general'],['2026-12-30','food'],['2027-01-06','recycling'],
  ]);
});

it('keeps the named recycling containers and checks the inferred year against weekday and horizon',async()=>{
  const {enquiryDates}=await import('../adapters/gloucestershire-enquiry');
  const rows=enquiryDates(`Blue Bag
Mon, 21 December
White Bag
Mon, 21 December
Outdoor Food Caddy
Mon, 4 January
180 Litre Refuse
Tue, 4 January
Green Recycling Box
Mon, 5 April`,now);
  expect(rows.map(r=>[r.notes,r.date])).toEqual([
    ['Blue Bag','2026-12-21'],['White Bag','2026-12-21'],['Outdoor Food Caddy','2027-01-04'],
  ]);
});

it('does not add Stroud food dates if the same-day instruction is missing',async()=>{
  const {parseStroudCollections}=await import('../adapters/stroud');
  const rows=parseStroudCollections('<strong id="nextRubbishDateContainer">Wednesday 30 December 2026</strong>',now);
  expect(rows.map(r=>r.bin_type)).toEqual(['general']);
});

it('keeps the stated West Devon holiday date and splits combined services only when explicit',async()=>{
  const {devonTiles}=await import('../adapters/devon-collections');
  const tile='Your recycling and food collection is Weekly on a Friday. Your next scheduled collection is today, Friday, 18 December 2026.';
  const refuse='Your refuse collection is Fortnightly on a Friday. Your next scheduled collection is Tuesday, 29 December 2026.';
  const rows=devonTiles([tile,tile,refuse,'Previous collection was 24 December 2026'],now);
  expect(rows.map(r=>[r.bin_type,r.date])).toEqual([
    ['recycling','2026-12-18'],['food','2026-12-18'],['general','2026-12-29'],
  ]);
});

it('retains different West Oxfordshire recycling containers and collapses repeated garden dates',async()=>{
  const {enquiryDates}=await import('../adapters/gloucestershire-enquiry');
  const rows=enquiryDates('Garden Bin\nWed, 13 January\nGarden Bin\nWed, 13 January\n240 Litre Recycling\nThu, 31 December\nBlack Recycling Box\nThu, 31 December',now);
  expect(rows.map(r=>r.notes)).toEqual(['240 Litre Recycling','Black Recycling Box','Garden Bin']);
});

it('uses revised dates for Dover and retains separate paper collections',async()=>{
  const {doverDates}=await import('../adapters/dover');
  const date={currentScheduledDate:'2026-12-29T07:00:00+00:00',originalScheduledDate:'2026-12-28T00:00:00+00:00'};
  const rows=doverDates(['Recycling Collection','Paper/Card Collection'].map(serviceName=>({
    serviceName,serviceSchedules:[date,date,{currentScheduledDate:'2026-12-18',coreStateName:'Complete'},
      {currentScheduledDate:'2026-12-20',state:'Cancelled'}],
  })),now);
  expect(rows.map(r=>[r.date,r.notes])).toEqual([
    ['2026-12-29','Recycling Collection'],['2026-12-29','Paper/Card Collection'],
  ]);
});

it('offers Luton properties once each without requiring the user to enter a UPRN',async()=>{
  const {postcodeChoices}=await import('../adapters/_firmstep-picker');
  const {nextStep}=await import('../steps');
  const rows=postcodeChoices([
    {uprn:'',display:'Choose your address'},
    {uprn:'123456789',display:'Example A, LU1 1TF'},
    {uprn:'123456789',display:'Example A, LU1 1TF'},
    {uprn:'123456780',display:'Example B, lu11tf'},
    {uprn:'123456781',display:'Example C, LU1 1AA'},
  ],'LU1 1TF');
  expect(rows).toHaveLength(2);
  expect(nextStep('E06000032',rows).kind).toBe('choose');
});

it('accepts an omitted postcode only for the picker that leaves it off labels',async()=>{
  const {postcodeChoices}=await import('../adapters/_firmstep-picker');
  const rows=[{uprn:'12345678',display:'Example Street'},{uprn:'12345679',display:'Example Street MK14 5AA'}];
  expect(postcodeChoices(rows,'MK14 5DB')).toEqual([]);
  expect(postcodeChoices(rows,'MK14 5DB',true).map(r=>r.uprn)).toEqual(['12345678']);
});
it('rejects old cached Highland dates superseded by collection windows',async()=>{
  const {obsoleteSchedule,highlandRescheduled}=await import('../collection-time');
  for(const date of ['2026-12-25','2027-01-01']){
    expect(highlandRescheduled(date)).toBe(true);
    expect(obsoleteSchedule('S12000017',[{date,bin_type:'food',colour:'green',frequency:'weekly'}])).toBe(true);
  }
  expect(highlandRescheduled('2026-12-24')).toBe(false);
});

it('distinguishes both Hounslow recycling boxes and excludes unclassified jobs',async()=>{
  const {hounslowServices}=await import('../adapters/hounslow');
  const rows=hounslowServices(['RecyclingGreen','RecyclingRed','Unknown'].map(notes=>({
    notes,bin_type:'other',colour:'unknown',frequency:'unknown',date:'2026-12-21',
  })));
  expect(rows.map(r=>[r.bin_type,r.colour])).toEqual([['glass','green'],['recycling','red']]);
});

it('keeps the existing Perth manual input and makes no hosted picker request',async()=>{
  const {perthKinrossAdapter,GSS_CODE}=await import('../adapters/perth-kinross');
  const {nextStep}=await import('../steps');
  expect(GSS_CODE).toBe('S12000048');
  expect(nextStep(GSS_CODE,await perthKinrossAdapter.lookupAddresses('PH1 1JX')).kind).toBe('uprn');
});

it('maps all three Portsmouth appointment labels on a revised festive date',async()=>{
  const {peakDates}=await import('../adapters/peak-dashboard');
  const label=' Begin From Wednesday, December 30, 2026 at 12:00:00 AM GMT';
  const rows=peakDates(['FOOD','RECYCLING','REFUSE','FOOD'].map(name=>name+label),now);
  expect(rows.map(c=>c.bin_type).sort()).toEqual(['food','general','recycling']);
  expect(rows.every(c=>c.date==='2026-12-30')).toBe(true);
});
