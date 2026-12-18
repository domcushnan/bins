import {expect,it,vi} from 'vitest';
import {antrimChecked,antrimStored} from '../adapters/antrim-checked';
import {residentAdapter} from '../adapters/alternating-rounds';

const now=new Date('2026-12-18T14:00:00Z');
it('preserves Carrickfergus festive moves separately from Ballymena',()=>{
  const [a]=antrimChecked('BT38 8XB',now),[b]=antrimChecked('BT42 2QQ',now);
  expect(a.collections.slice(1,3).map(x=>[x.date,x.colour])).toEqual([
    ['2026-12-21','brown'],['2027-01-04','black']]);
  expect(b.collections.map(x=>x.date)).toEqual(['2026-12-22','2026-12-29','2027-01-05','2027-01-12']);
  expect([...a.collections,...b.collections].every(x=>x.bin_type!=='recycling' && x.dateSource==='council')).toBe(true);
  expect(antrimChecked('BT42 2QQ',new Date('2027-01-13'))).toEqual([]);
  expect(antrimChecked('BT38 8XB',new Date('2027-01-16'))).toEqual([]);
});
it('requires a matched postcode, active plan and its own offered identifier',async()=>{
  vi.useFakeTimers({now});
  try{
    const code='N09000008',row={gss_code:code,active:true,adapter_type:'custom',scrape_status:'planned'};
    expect(residentAdapter(code,row,'BT42 2QQ')).toBe(antrimStored);
    expect(residentAdapter(code,row,'BT38 8SS')).toBeNull();
    expect(residentAdapter(code,{...row,active:false},'BT38 8XB')).toBeNull();
    const [a]=await antrimStored.lookupAddresses('BT38 8XB');
    expect(await antrimStored.lookupSelection!('BT42 2QQ',a.uprn)).toBeNull();
    expect((await antrimStored.lookupSelection!('BT38 8XB',a.uprn))?.collections).toHaveLength(5);
  }finally{vi.useRealTimers();}
});

it.each([
  ['BT40 1PS','2026-12-23','2026-12-30','2027-01-06','2027-01-13'],
  ['BT40 2RX','2026-12-22','2026-12-29','2027-01-05','2027-01-12'],
])('keeps both council containers on the same day for %s', (pc,a,b,c,d)=>{
  const [row]=antrimChecked(pc,now);
  expect(row.collections.map(x=>[x.date,x.colour,x.bin_type])).toEqual([
    [a,'blue','recycling'],[a,'brown','garden'],[b,'black','general'],
    [c,'blue','recycling'],[c,'brown','garden'],[d,'black','general'],
  ]);
  expect(row.collections.every(x=>x.dateSource==='council' && x.frequency==='unknown')).toBe(true);
  expect(antrimChecked(pc,new Date('2027-01-07'))[0].collections).toEqual(row.collections.slice(-1));
  expect(antrimChecked(pc,new Date('2027-01-14'))).toEqual([]);
  expect(antrimChecked('BT40 1TB',now)).toEqual([]);
});
