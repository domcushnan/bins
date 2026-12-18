import {expect,it} from 'vitest';
import {nextWeeklyOccurrences,parseCalendarHtml} from '../adapters/vale-of-glamorgan';
import {collectionLabel} from '../collection-label';
import {obsoleteSchedule} from '../collection-time';
import {updateProperty} from '../snapshot';
import type {BinCollection} from '../types';

it('uses the Vale Christmas changes even when checking on the deferred weekend',()=>{
  expect(nextWeeklyOccurrences('Friday',3,new Date('2026-12-26'))).toEqual(['2026-12-27','2027-01-02','2027-01-08']);
  expect(nextWeeklyOccurrences('Friday',1,new Date('2027-01-02'))).toEqual(['2027-01-02']);
  expect(nextWeeklyOccurrences('Monday',1,new Date('2027-06-06T23:15Z'))).toEqual(['2027-06-07']);
  expect(nextWeeklyOccurrences('unknown',2)).toEqual([]);
});

it('reads explicit dates only and excludes book-on-request months',()=>{
  const html='<tr><td>December 2026</td><td>Book and request</td></tr>'+
    '<tr><td>January 2027</td><td>6 and 27</td></tr>'+
    '<tr><td>February 2027</td><td>31</td></tr>';
  expect(parseCalendarHtml(html,new Date('2026-12-18'))).toEqual(['2027-01-06','2027-01-27']);
});

it('retains provenance in private snapshots and invalidates legacy dates',()=>{
  const c:BinCollection={date:'2027-01-06',bin_type:'general',colour:'black',frequency:'three-weekly',dateSource:'council'};
  const now=new Date('2026-12-18');
  const a={uprn:'123',display:'Example'};
  const {row}=updateProperty(undefined,a,[c],now);
  expect(row.collections[0]).toEqual(c);
  expect(updateProperty(row,a,[{...c,dateSource:'estimate'}],now).changed).toBe(true);
  expect(collectionLabel('W06000014',{...c,bin_type:'food',dateSource:'estimate'})).toBe('Food waste (estimated)');
  expect(collectionLabel('E08000035',{...c,bin_type:'garden',notes:'BrownFoodGardenCombined'})).toBe('Food and garden waste');
  for(const code of ['W06000014','E08000035']){
    expect(obsoleteSchedule(code,[c])).toBe(false);
    expect(obsoleteSchedule(code,[{...c,dateSource:undefined}])).toBe(true);
  }
});
