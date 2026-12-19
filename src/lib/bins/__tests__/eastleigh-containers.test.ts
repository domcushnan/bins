import {expect,it} from 'vitest';
import {standardContainers} from '../containers';
import {collectionLabel} from '../collection-label';
import {binableHorizon} from '../service-horizon';
import {buildCalendar} from '../accounts/ics';
import {readCopy} from '../device-calendar';
import type {BinCollection} from '../types';

const code='E07000086';
const now=new Date('2026-12-19T12:00:00Z');
const recycling:BinCollection={date:'2026-12-28',bin_type:'recycling',colour:'green',
  notes:'Green recycling bin and black glass box',frequency:'unknown',dateSource:'calendar'};
const garden:BinCollection={...recycling,bin_type:'garden',colour:'unknown',notes:'Garden waste (subscribers only)'};
const collections=[recycling,garden];
it('distinguishes two green bins, keeps the glass box with recycling and does not assume food',()=>{
  expect(standardContainers(code,recycling).map(c=>[c.kind,c.colour])).toEqual([['bin','green'],['box','black']]);
  expect(standardContainers(code,garden)[0]).toMatchObject({colour:'green',lid:'brown'});
  expect(standardContainers(code,{...garden,dateSource:'estimate'})).toEqual([]);
  const food={...recycling,bin_type:'food' as const,colour:'brown'};
  expect(standardContainers(code,food)[0]).toMatchObject({colour:'brown',kind:'caddy'});
  expect(collectionLabel(code,food)).toContain('Brown outdoor caddy');
  expect(binableHorizon(collections,'2026-12-19',code)).toContain('Food waste dates are missing.');
  expect(binableHorizon([...collections,food],'2026-12-19',code)).not.toContain('Food waste');
  expect(binableHorizon(collections,'2026-12-19','E06000018')).not.toContain('Food waste');
});
it('retains the reported holiday pair and lid on older device copies and one all-day ICS event',()=>{
  const saved=readCopy(JSON.stringify({provider:'binable',gss_code:code,council:'Eastleigh',postcode:'SO53 5AY',
    address:'1 Example Road, SO53 5AY',uprn:'',cached_at:now.toISOString(),expires_at:'2026-12-19T13:00:00Z',collections}),now);
  expect(saved?.collections).toHaveLength(2);
  const ics=buildCalendar({collections:saved!.collections,code,council:'Eastleigh',now,uidSeed:'test',siteUrl:'https://example.org'}).replace(/\r?\n /g,'');
  expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
  expect(ics).toContain('20261228');
  expect(ics).toContain('Green bin with brown lid');
  expect(ics).toContain('subscribers only');
  expect(ics).toContain('black glass box');
  expect(ics).not.toContain('Food waste');
});
