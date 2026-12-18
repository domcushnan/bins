import {expect,it,vi} from 'vitest';
import {shropshireChecked,shropshireStored} from '../adapters/shropshire-checked';
import {residentAdapter} from '../adapters/alternating-rounds';

const now=new Date('2026-12-18T12:00:00Z');
it('preserves both streams where Shropshire collects them together',()=>{
  const [home]=shropshireChecked('SY11 2RZ',now);
  expect(home.collections).toHaveLength(14);
  expect(home.collections.filter(x=>x.date==='2026-12-22').map(x=>x.bin_type)).toEqual(['general','recycling']);
  expect(shropshireChecked('SY11 2RZ',new Date('2027-03-18'))).toEqual([]);
});
it('distinguishes opposite streams and requires an exact offered home',async()=>{
  vi.useFakeTimers({now});
  try{
    const pc='SY2 5DN',code='E06000051',row={gss_code:code,active:true};
    expect(residentAdapter(code,row,pc)).toBe(shropshireStored);
    expect(residentAdapter(code,{...row,active:false},pc)).toBeNull();
    expect(residentAdapter(code,row,'SY1 3RB')).toBeNull();
    const [a]=shropshireChecked(pc),[b]=shropshireChecked('TF9 3FU');
    expect(a.collections[0]).toMatchObject({date:'2026-12-23',bin_type:'recycling'});
    expect(b.collections[0]).toMatchObject({date:'2026-12-23',bin_type:'general'});
    expect(await shropshireStored.lookupSelection!(pc,b.address.uprn)).toBeNull();
    expect((await shropshireStored.lookupSelection!(pc,a.address.uprn))?.collections).toEqual(a.collections);
  }finally{vi.useRealTimers();}
});
