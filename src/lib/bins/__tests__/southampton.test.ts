import { expect, it } from 'vitest';
import { matchingCalendar, offeredAddresses, southamptonAdapter } from '../adapters/southampton';
import { nextStep } from '../steps';
import { jointService } from '../shared-service';

it('only offers addresses in this postcode, preserving the parent reference for selection',()=>{
  const pc='SO15 5HT';
  const rows=offeredAddresses([
    {value:'',label:'Select'},
    {value:'123456,',label:'One, SO15 5HT'},
    {value:'123457,123458',label:'Two, so155ht'},
    {value:'123459,',label:'Three, SO15 5HU'},
    {value:'123460,',label:'Four, SO15 5HT'},
    {value:'123460,',label:'Five, SO15 5HT'},
    {value:'123461,invalid',label:'Six, SO15 5HT'},
  ],pc);
  expect(rows.map(r=>r.uprn)).toEqual(['123456','123457']);
  expect(nextStep('E06000045',rows).kind).toBe('choose');
});
it('rejects the wrong property, foreign origins and conflicting references',async()=>{
  const path='/whereilive/waste-calendar?UPRN=123456&PUPRN=123457';
  expect(matchingCalendar(path,'123456')).toBe(true);
  expect(matchingCalendar(path,'123457')).toBe(false);
  expect(matchingCalendar('https://example.org'+path,'123456')).toBe(false);
  expect(matchingCalendar(path+'&UPRN=123457','123456')).toBe(false);
  expect(await southamptonAdapter.lookupSelection!('SO15 5HT','SO155HT')).toBeNull();
});
it('only enables the hosted picker with the active council record',()=>{
  const row={gss_code:'E06000045',active:true,adapter_type:'custom'};
  expect(jointService(row.gss_code,row)).toBe(true);
  expect(jointService(row.gss_code,{...row,active:false})).toBe(false);
});
