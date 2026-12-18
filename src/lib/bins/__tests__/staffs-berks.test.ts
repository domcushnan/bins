import {it,expect} from 'vitest';
import {offeredStaffsAddress} from '../adapters/east-staffs-picker';
import {inferFrequency,parseDateText} from '../adapters/west-berkshire';
import {jointService} from '../shared-service';

it('accepts only exact property links from the council list',()=>{
  const url='https://www.eaststaffsbc.gov.uk/bins-rubbish-recycling/collection-dates/12345';
  const parse=(s:string)=>offeredStaffsAddress(s,' Example  Road ','ZZ1 1ZZ');
  expect(parse(url)).toEqual({display:'Example Road',postcode:'ZZ1 1ZZ',uprn:'12345'});
  for(const u of [url+'?x=1',url+'/other',url.replace('.gov.uk','.example.org')]) expect(parse(u)).toBeNull();
  expect(jointService('E07000193',{active:false,gss_code:'E07000193',notes:'disabled'})).toBe(false);
});
it('recognises the longer West Berkshire intervals before testing for weekly',()=>{
  for(const label of ['every 3rd week','three-weekly','every three weeks','3 weekly']) expect(inferFrequency(label)).toBe('three-weekly');
  expect(inferFrequency('2-weekly')).toBe('fortnightly');
  expect(inferFrequency('every week')).toBe('weekly');
});
it('uses the London date and rejects expired or invalid West Berkshire dates',()=>{
  expect(parseDateText('Today','',new Date('2026-06-30T23:30Z'))).toBe('2026-07-01');
  const now=new Date('2026-12-18T09:00Z');
  expect(parseDateText('Next','Friday 8th January',now)).toBe('2027-01-08');
  expect(parseDateText('17 December','',now)).toBeNull();
  expect(parseDateText('32 December','',now)).toBeNull();
});
