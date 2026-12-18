import { describe, expect, it } from 'vitest';
import { shropshireOffers, shropshireCalendar, shropshireServicesToCollections } from '../adapters/shropshire';
import {jointService} from '../shared-service';

const PC='ZZ1 1ZZ';
const NOW=new Date('2026-12-17T09:00:00Z');

const SH_SERVICES = [
  {
    serviceName: 'General Waste Collection',
    scheduleDescription: 'Every Monday fortnightly',
    serviceSchedules: [
      { currentScheduledDate: '2026-12-07T07:00:00+00:00' },
      { originalScheduledDate: '2026-12-21T00:00:00+00:00', currentScheduledDate: '2026-12-19T07:00:00+00:00' },
    ],
  },
  {
    serviceName: 'Recycling Collection',
    scheduleDescription: 'Every Monday fortnightly',
    serviceSchedules: [{ currentScheduledDate: '2026-12-28T00:00:00+00:00' }],
  },
  {
    serviceName: 'Garden Waste Collection',
    scheduleDescription: 'Every Monday fortnightly',
    serviceSchedules: [{ currentScheduledDate: '2027-06-06T23:00:00+00:00' }],
  },
];

describe('Shropshire', () => {
  it('uses the current scheduled date, as a London day', () => {
    const out = shropshireServicesToCollections(SH_SERVICES, NOW);
    expect(out.map(c => [c.date, c.bin_type, c.colour, c.frequency])).toEqual([
      ['2026-12-19', 'general', 'grey', 'fortnightly'],
      ['2026-12-28', 'recycling', 'purple', 'fortnightly'],
      ['2027-06-07', 'garden', 'green', 'fortnightly'],
    ]);
  });

  it('matches the visible address and postcode, independently of result order',()=>{
    const row={id:71,uprn:'9001',name:'A Road',postcode:PC};
    const labels=['B Road','A Road, ZZ1 1ZZ'];
    expect(shropshireOffers([row],PC,labels)).toEqual([
      {choice:{uprn:'71',display:'A Road',postcode:PC},index:1,property:'9001'}]);
    expect(shropshireOffers([row],PC,['Another Road'])).toEqual([]);
    expect(shropshireOffers([row],PC,['A Road','A Road'])).toEqual([]);
    expect(shropshireOffers([row], 'ZZ1 2ZZ',labels)).toEqual([]);
    expect(shropshireOffers([row,row],PC,labels)).toEqual([]);
  });
  it('only extends a matching service with scheduled days for the selected UPRN',()=>{
    const cards=shropshireServicesToCollections(SH_SERVICES,NOW);
    const row={service:'General Waste Collection',uprn:'9001',actual_scheduled_date:'2026-12-19T07:00:00Z',
      actual_scheduled_day:'saturday',previously_expected_date:'2026-12-21T00:00:00Z'};
    const later={...row,actual_scheduled_date:'2027-01-04T00:00:00Z',actual_scheduled_day:'monday'};
    const full=shropshireCalendar(cards,'9001',[row,later,later],NOW);
    expect(full.map(c=>c.date)).toEqual(['2026-12-19','2026-12-28','2027-01-04','2027-06-07']);
    expect(full[2].dateSource).toBe('calendar');
    expect(shropshireCalendar(cards,'9001',[later],NOW)).toEqual(cards);
    expect(shropshireCalendar(cards,'9002',[row,later],NOW)).toEqual(cards);
    expect(shropshireCalendar(cards,'9001',[row,{...later,actual_scheduled_day:'friday'}],NOW)).toEqual(cards);
  });
  it('does not attempt hosted form lookup even with the original active row',()=>{
    const row={gss_code:'E06000051',active:true,adapter_type:'custom'};
    expect(jointService(row.gss_code,row)).toBe(false);
    expect(jointService(row.gss_code,{...row,active:false})).toBe(false);
  });
});
