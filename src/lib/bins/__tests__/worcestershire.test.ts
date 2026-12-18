import {it,expect} from 'vitest';
import {holidayDate,parseWychavonCollections} from '../adapters/wychavon';

it('uses district-specific replacement dates for explicitly listed collections',()=>{
  expect(holidayDate('MHDC','general','2027-01-01')).toBe('2027-01-03');
  expect(holidayDate('WCC','general','2027-01-01')).toBe('2027-01-04');
  expect(holidayDate('WDC','general','2027-01-01')).toBe('2027-01-01');
  expect(holidayDate('MHDC','food','2026-12-25')).toBe('2026-12-28');
  expect(holidayDate('MHDC','general','2026-12-28')).toBe('2026-12-27');
  expect(holidayDate('MHDC','recycling','2026-12-28')).toBe('2026-12-28');
  expect(holidayDate('MHDC','garden','2026-12-25')).toBe('2026-12-25');
});

it('uses dated rows, skips unavailable services and ignores misleading image alt text',()=>{
  const html = '<h2>Next collections</h2><table><tr><td><img alt="Black wheelie bin"></td>'+
    '<td>Recycling collection</td><td>Friday 25/12/2026</td></tr>'+
    '<tr><td></td><td>Garden waste collection</td><td>Not applicable</td></tr></table>';
  expect(parseWychavonCollections(html,new Date('2026-12-26'),'MHDC')).toMatchObject([
    {bin_type:'recycling',colour:'green',date:'2026-12-28'}]);
  expect(parseWychavonCollections(html,new Date('2026-12-29'),'WCC')).toEqual([]);
});

import {districtOptions,districtDates} from '../adapters/bromsgrove-redditch';

it('keeps the first offered household, drops duplicates, and accepts an empty options form',()=>{
  const form='<form action="/BinCollections/Details">';
  const html=form+'<select name="UPRN"><option value="123456">Flat A</option>'+
    '<option value="123456">Flat A</option><option value="">None</option></select></form>';
  expect(districtOptions(html,'B61 8NP')).toEqual([{uprn:'123456',display:'Flat A',postcode:'B61 8NP'}]);
  expect(districtOptions(form+'</form>','B61 8NP')).toEqual([]);
});

it('combines dated captions and later list items with both Friday replacements',()=>{
  const html='<div class="heading-container"><div class="heading">Grey Bin</div></div>'+
    '<div class="collection-details-container"><p class="caption">Next collection Friday, 25 December 2026</p>'+
    '<ul><li>Friday, 01 January 2027</li><li>Friday, 08 January 2027</li></ul></div>';
  expect(districtDates(html,new Date('2026-12-27')).map(x=>x.date)).toEqual(['2026-12-28','2027-01-04','2027-01-08']);
});
