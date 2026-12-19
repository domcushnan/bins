import {it,expect} from 'vitest';
import {cwacJobsToCollections} from '../adapters/cheshire-west';
import {parseCalendarHtml} from '../adapters/moray';
import {standardContainers} from '../containers';
import {obsoleteSchedule} from '../collection-time';

it('reads Moray glass on both combined days including the last cell and today',()=>{
  const html="<div class='month-header'><h2>February</h2></div><div class='day-header'></div><div class='days-container'>"+
    "<div class='B'>1</div><div class='GPOC'>5</div><div class='GBPOC'>26</div></div>";
  const rows=parseCalendarHtml(html,2027,new Date('2027-02-05T12:00:00Z'));
  expect(rows.filter(c=>c.date==='2027-02-05').map(c=>c.bin_type)).toEqual(['general','recycling','recycling','glass']);
  expect(rows.filter(c=>c.date==='2027-02-26').map(c=>c.bin_type)).toEqual(['general','garden','recycling','recycling','glass']);
  for(const c of rows){
    expect(c.frequency).toBe(c.bin_type==='garden'?'fortnightly':'three-weekly');
    expect(standardContainers('S12000020',c)).toHaveLength(1);
  }
  expect(obsoleteSchedule('S12000020',rows)).toBe(false);
  expect(obsoleteSchedule('S12000020',[{...rows[0],dateSource:undefined}])).toBe(true);
});

it('keeps Cheshire West black sacks distinct from caddies on the same day',()=>{
  const rows=cwacJobsToCollections(['Empty 23L Caddy','Empty Black Sacks','Empty Black Sacks'].map(serviceType=>({
    serviceType,collectionDateTime:'2027-01-08T07:00:00'})),new Date('2027-01-01T12:00Z'));
  expect(rows.map(c=>standardContainers('E06000050',c)[0].kind)).toEqual(['caddy','sack']);
  expect(rows[1]).toMatchObject({bin_type:'general',colour:'black',frequency:'unknown'});
});
