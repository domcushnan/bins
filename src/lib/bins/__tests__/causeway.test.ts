import {expect,it} from 'vitest';
import {causewayDates, causewayCoastGlensAdapter} from '../adapters/causeway-coast-glens';
import {estimateRisk} from '../date-source';

it('requires area and weekday, including for split postcode districts', async () => {
  const choices = await causewayCoastGlensAdapter.lookupAddresses('BT53 6AB');
  expect(new Set(choices.map(c => c.uprn)).size).toBe(20);
  expect(causewayDates('Moyle')).toEqual([]);
  expect(estimateRisk('N09000004')).toBe('estimated');
});

it('checks both calendar cycles and keeps unconfirmed Christmas changes out', () => {
  const now = new Date('2026-12-18');
  const coleraine = causewayDates('week1/Coleraine/Friday',now);
  expect(coleraine.slice(0,3).map(c=>[c.date,c.colour])).toEqual([
    ['2026-12-18','black'],['2027-01-02','black'],['2027-01-08','blue'],
  ]);
  expect(causewayDates('week1/Limavady/Friday',now)[0].colour).toBe('blue');
  expect(causewayDates('week1/Limavady/Friday',now)[1].date).toBe('2027-01-01');
});

it('applies the former district’s July changes and stops at the end of the calendar', () => {
  const now = new Date('2027-07-09');
  expect(causewayDates('week1/Limavady/Monday',now)[0].date).toBe('2027-07-09');
  expect(causewayDates('week1/Moyle/Monday',now)[0].date).toBe('2027-07-10');
  expect(causewayDates('week1/Ballymoney/Tuesday',now)[0].date).toBe('2027-07-11');
  expect(causewayDates('week1/Coleraine/Friday',new Date('2028-01-01'))).toEqual([]);
});
