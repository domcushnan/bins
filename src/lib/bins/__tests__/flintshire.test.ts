import {expect,it} from 'vitest';
import {needsIntermediateCerts} from '../tls';
import {parseCollectionHtml} from '../adapters/flintshire';

function row(date:string,service:string){
  const cells=[date,'Tuesday',service,''].map(t=>`<div class="col-lg-3 col-md-3 col-sm-3">${t}</div>`);
  return `<div style="background-color:palegreen;border:1px solid black;">${cells.join('')}</div>`;
}
it('limits intermediate handling to the exact council host',()=>{
  expect(needsIntermediateCerts('https://digital.flintshire.gov.uk/FCC_BinDay/')).toBe(true);
  expect(needsIntermediateCerts('https://digital.flintshire.gov.uk.example.org/')).toBe(false);
  expect(needsIntermediateCerts('https://www.flintshire.gov.uk/')).toBe(false);
});
it('includes the last combined Flintshire row without needing a trailing separator',()=>{
  const html='<div>'+row('09/03/2027','Black Bin')+row('09/03/2027','Recycling / Food Waste')+'</div>';
  expect(parseCollectionHtml(html)).toMatchObject([
    {date:'2027-03-09',bin_type:'general',colour:'black',dateSource:'council'},
    {date:'2027-03-09',bin_type:'recycling',colour:'unknown',dateSource:'council'},
    {date:'2027-03-09',bin_type:'food',colour:'green',dateSource:'council'},
  ]);
});
it('rejects invalid dates and keeps non-recyclable waste separate',()=>{
  expect(parseCollectionHtml(row('31/02/2027','Black Bin')+row('09/03/2027','Non-recyclable waste')))
    .toMatchObject([{date:'2027-03-09',bin_type:'general'}]);
});
