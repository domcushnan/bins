import {residentPortal} from '../adapters/lancaster';
import {afterEach,expect,it,vi} from 'vitest';
import {antrimDates} from '../adapters/mid-east-antrim';
import {collectionLabel} from '../collection-label';

afterEach(()=>vi.unstubAllGlobals());

it('uses explicit years and retains organic labels without adding a recycling date',()=>{
  const events=antrimDates(`<section id="scheduled-collections">
    <ul><li><p>16/12/2026</p><p>Organic Brown Bin</p></li></ul>
    <ul><li><p>23/12/2026</p><p>Organic Brown Bin</p></li></ul>
    <ul><li><p>06/01/2027</p><p>Refuse Black Bin</p></li></ul></section>
    <ul><li><p>01/01/2027</p><p>Another service</p></li></ul>`,new Date('2026-12-18'));
  expect(events?.map(c=>[c.date,c.bin_type,collectionLabel('N09000008',c),c.dateSource])).toEqual([
    ['2026-12-23','garden','Organic Brown Bin','council'],
    ['2027-01-06','general','Refuse Black Bin','council'],
  ]);
});

it('keeps each portal session confined to the original host',async()=>{
  const mocked=vi.fn(async()=>new Response('<a href="https://other.invalid/?serviceID=A">View my collections</a>'));
  vi.stubGlobal('fetch',mocked);
  await expect(residentPortal('https://nimea-wrp.whitespacews.com/',antrimDates).lookupAddresses('BT38 7LB')).rejects.toThrow(/origin/);
  expect(mocked).toHaveBeenCalledTimes(1);
});
