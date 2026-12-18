import {expect,it,vi} from 'vitest';
import {midUlsterAdapter,midUlsterAddresses,midUlsterDates} from '../adapters/mid-ulster';
import {collectionLabel} from '../collection-label';

const now=new Date('2026-12-18T05:00:00Z');
const mark=(name:string)=>name+' date based on Round Name';
function grid(month:string,offset:number,cells:Record<number,string>){
  const tr=(values:string[])=>'<tr><td></td>'+values.map(v=>'<td>'+v+'</td>').join('')+'</tr>';
  return '<table class="newCalendarTable"><tr><td></td><th>'+month+'</th></tr>'+
    tr('Mo Tu We Th Fr Sa Su'.split(' '))+
    Array.from({length:6},(_,w)=>tr(Array.from({length:7},(_,c)=>{
      const d=w*7+c+1-offset;
      return d<1||d>31?'':cells[d]??String(d);
    }))).join('')+'</table>';
}
it('keeps distinct marked services through New Year and uses the announced holiday dates once',()=>{
  const rows=midUlsterDates(grid('December 2026',1,{19:mark('Ref'),25:mark('Ref'),29:mark('Rec')+'\n'+mark('Grn')})+
    grid('January 2027',4,{1:mark('Rec')}),now);
  expect(rows.map(c=>[c.date,c.bin_type,c.dateSource])).toEqual([
    ['2026-12-19','general','holiday'],['2026-12-29','recycling','calendar'],
    ['2026-12-29','garden','calendar'],['2027-01-02','recycling','holiday'],
  ]);
  expect(collectionLabel('N09000009',rows[2])).toContain('food waste');
});
it('never extrapolates from blank calendars or misaligned or unfamiliar cells',()=>{
  expect(midUlsterDates(grid('December 2026',1,{}),now)).toEqual([]);
  expect(()=>midUlsterDates(grid('December 2026',0,{12:mark('Ref')}),now)).toThrow();
  expect(()=>midUlsterDates(grid('December 2026',1,{22:mark('Other')}),now)).toThrow();
  expect(()=>midUlsterDates('',now)).toThrow();
});
it('uses exact postcode matches and refuses selections absent from public choices',async()=>{
  const row={uprn:'123',addressText:'Example Road, BT80 8DR'};
  const data={addresses:[row,row,{...row,uprn:'456',addressText:'Other Road, BT80 8DT'}]};
  const offers=midUlsterAddresses(data,'bt808dr');
  expect(offers.map(o=>o.uprn)).toEqual(['123']);
  const caller=vi.fn(async()=>Response.json(data));
  vi.stubGlobal('fetch',caller);
  try {
    expect(await midUlsterAdapter.getCollections({...offers[0],uprn:'456'})).toEqual([]);
    expect(caller).toHaveBeenCalledTimes(1);
  }finally{vi.unstubAllGlobals();}
});
