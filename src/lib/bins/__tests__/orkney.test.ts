import {expect,it} from 'vitest';
import {orkneyChoices,orkneyDates} from '../adapters/orkney';

it('rejects adjacent postcodes and collapses duplicate council identifiers',()=>{
  const row={postcode:'KW15 1HF',addressId:'123456789',address:'Example'};
  expect(orkneyChoices([row,row,{...row,postcode:'KW15 1AA',addressId:'22'},null],row.postcode))
    .toEqual([{uprn:'ork-123456789',display:'Example',postcode:row.postcode}]);
});

it('keeps separate recycling streams and published holiday dates',()=>{
  const next={date:'2027-01-06'};
  const dates=orkneyDates({
    general_waste:[{date:'2026-12-29'},{date:'2026-12-17'},{date:'2027-02-30'}],
    glass_and_plastic:[next,next],paper_and_metal:[next],
  },new Date('2026-12-18T00:00:00Z'));
  expect(dates.map(d=>[d.date,d.notes,d.dateSource])).toEqual([
    ['2026-12-29','General waste','council'],
    ['2027-01-06','Glass & Plastic','council'],
    ['2027-01-06','Paper & Metal','council'],
  ]);
});
