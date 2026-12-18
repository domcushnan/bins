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
