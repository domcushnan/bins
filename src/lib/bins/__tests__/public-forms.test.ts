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
