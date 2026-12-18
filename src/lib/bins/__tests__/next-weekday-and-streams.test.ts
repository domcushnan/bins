import {expect,it} from 'vitest';
import {parseNextWeekday} from '../parsing';
import {parseHinckleyIcs} from '../adapters/hinckley-bosworth';
import {collectionLabel} from '../collection-label';
import type {BinCollection} from '../types';

const now=new Date('2026-12-18T12:00:00Z');

it('validates the day of week and bounds missing-year lookups across New Year',()=>{
  expect(parseNextWeekday('Sat 2 Jan',now)).toBe('2027-01-02');
  expect(parseNextWeekday('Saturday 02 January',now)).toBe('2027-01-02');
  expect(parseNextWeekday('Tue 29 Dec',now)).toBe('2026-12-29');
  expect(parseNextWeekday('Sun 2 Jan',now)).toBeNull();
  expect(parseNextWeekday('Mon 1 Mar',now)).toBeNull();
  expect(parseNextWeekday('Thu 17 Dec',now)).toBeNull();
  expect(parseNextWeekday('Sat 30 Feb',now)).toBeNull();
});

it('ignores cancelled and impossible collection events',()=>{
  const ics=['BEGIN:VCALENDAR','BEGIN:VEVENT','DTSTART:20261223','SUMMARY:Food waste bin collection',
    'STATUS:CANCELLED','END:VEVENT','BEGIN:VEVENT','DTSTART:20270230','SUMMARY:Black bin collection',
    'END:VEVENT','END:VCALENDAR'].join('\r\n');
  expect(parseHinckleyIcs(ics,now)).toEqual([]);
});

it('names both services and distinguishes separate recycling collections',()=>{
  const c:BinCollection={bin_type:'recycling',colour:'unknown',frequency:'unknown',date:'2026-12-24'};
  expect(collectionLabel('E07000208',{...c,notes:'Recycling and Food'})).toBe('Recycling and food');
  expect(collectionLabel('E07000208',{...c,notes:'Communal DMRFood'})).toBe('Recycling and food');
  expect(collectionLabel('E07000208',{...c,bin_type:'general',notes:'RefuseGlass'})).toBe('Refuse and glass');
  expect(collectionLabel('E07000120',{...c,notes:'Mixed Plastics/cans and glass collection.'})).toBe('Plastics, cans and glass');
  expect(collectionLabel('E07000120',{...c,notes:'Paper and cardboard collection.'})).toBe('Paper and cardboard');
});
