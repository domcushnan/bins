import {it,expect} from 'vitest';
import {blackpoolGarden} from '../blackpool-garden';
import {blackpoolCycle} from '../blackpool-cycle';
import {standardContainers} from '../containers';
import {collectionLabel} from '../collection-label';
import {mapEvents} from '../uk-bin-day';
import {readCopy} from '../device-calendar';

const code='E06000009';
const now=new Date('2026-12-19T09:00Z');
const today='2026-12-19';
it('keeps subscribed green dates independent of the main Wednesday round',()=>{
  const dates=blackpoolGarden('2027-01-22',today);
  expect(dates.map(c=>c.date)).toEqual(['2027-01-22','2027-02-05','2027-02-19','2027-03-05','2027-03-19']);
  expect(dates.every(c=>c.dateSource==='estimate' && c.bin_type==='garden' &&
    standardContainers(code,c)[0].lid==='green')).toBe(true);
  expect(collectionLabel(code,dates[0])).toContain('date you entered');
  expect(collectionLabel(code,dates[1])).toContain('estimated');
  expect(blackpoolGarden('2027-01-22','2027-03-06')).toEqual(dates.slice(-1));
  expect(blackpoolGarden('2027-01-22','2027-03-20')).toEqual([]);
});
it('avoids the winter break, unsupported days and Easter',()=>{
  for(const date of ['','2027-01-17','2027-01-23','2027-01-24','2027-02-29','2027-03-26'])
    expect(blackpoolGarden(date,today)).toEqual([]);
  expect(blackpoolGarden('2027-01-18',today)[0].date).toBe('2027-01-18');
  expect(blackpoolGarden('2027-03-25',today)).toHaveLength(1);
});
it('filters paused garden visits in fresh and device results without dropping other streams',()=>{
  const uprn='12345678';
  const dates=[['2026-12-22','Paper & Card'],['2026-12-22','Food Caddy'],['2026-12-22','Green bin'],
    ['2026-12-30','Blue bin'],['2026-12-30','Food Caddy'],['2027-01-22','Green bin']]
    .map(([date,label])=>({date,type:{label}}));
  const events=mapEvents({council:code,uprn,dates},uprn,now,code);
  expect(events).toHaveLength(5);
  expect(blackpoolCycle(events,today)).toHaveLength(22);
  expect(collectionLabel(code,events[4])).toContain('subscribers');
  const copy={gss_code:code,uprn:'pm-'+uprn,postcode:'FY3 7EJ',council:'Blackpool',address:'Selected property near FY3 7EJ',
    cached_at:now.toISOString(),expires_at:'2026-12-19T10:00:00.000Z',
    collections:[...events,{...events[4],date:'2026-12-22'}]};
  const saved=readCopy(JSON.stringify(copy),now);
  expect(saved?.collections.map(c=>c.date)).toEqual(events.map(c=>c.date));
});
