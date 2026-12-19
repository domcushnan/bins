import {it,expect,vi} from 'vitest';
import {bucksOptions,bucksFestive,revised} from '../adapters/bucks-festive';
import {residentAdapter} from '../adapters/alternating-rounds';
import {collectionLabel} from '../collection-label';
const pc='HP19 9RU',code='E06000060',now=new Date('2026-12-18T12:00:00Z');
it('keeps all 16 Bucks changes distinct and in the right week',()=>{
  const choices=bucksOptions('HP13 7LF',now);
  expect(choices).toHaveLength(15);
  const food=choices.filter(c=>c.address.display.endsWith('Food waste only')).flatMap(c=>c.collections);
  expect(food.every(c=>c.bin_type==='food')).toBe(true);
  expect(food.filter(x=>x.dateSource==='holiday').map(x=>x.date).sort()).toEqual([
    '2026-12-29','2026-12-30','2026-12-31','2027-01-02','2027-01-04','2027-01-05',
    '2027-01-06','2027-01-07','2027-01-08','2027-01-09','2027-01-11','2027-01-12',
    '2027-01-13','2027-01-14','2027-01-15','2027-01-16']);
  expect(Object.keys(revised)).toHaveLength(16);
  expect(food.filter(x=>x.dateSource==='estimate')).toHaveLength(5);
  expect(choices.flatMap(x=>x.collections).every(c=>c.bin_type!=='garden')).toBe(true);
});
it('resolves a suggested Thursday without guessing the first bin',()=>{
  const [a,b]=bucksOptions(pc,now);
  expect(a.address.display).toContain('Thursday | General waste on 17 December');
  expect(a.collections.filter(c=>c.bin_type!=='food').map(x=>[x.date,x.bin_type])).toEqual([
    ['2026-12-24','recycling'],['2027-01-04','general'],['2027-01-09','recycling'],['2027-01-15','general']]);
  expect(b.collections[0].bin_type).toBe('general');
  for(const c of a.collections.filter(c=>c.bin_type!=='food')){
    expect(c.dateSource).toBe('estimate');
    expect(collectionLabel(code,c)).toContain('estimated');
  }
  expect(collectionLabel(code,b.collections[3])).toContain('Holiday timetable');
});
it('preserves delayed collections after the original day and expires cleanly',()=>{
  const late=bucksOptions(pc,new Date('2027-01-16'));
  expect(late).toHaveLength(3);
  expect(late.every(x=>x.address.display.startsWith('Friday') && x.collections[0].date==='2027-01-16')).toBe(true);
  expect(bucksOptions(pc,new Date('2027-01-17'))).toEqual([]);
});
it('uses only offline offered choices for the same postcode',async()=>{
  vi.useFakeTimers({now});
  try{
    const plan={gss_code:code,active:false,adapter_type:'planned',scrape_status:'error',
      last_success:null,last_scraped:null,notes:'Bin days only available after a reCAPTCHA guest sign-in; no workaround.'};
    expect(residentAdapter(code,plan,pc)).toBe(bucksFestive);
    expect(residentAdapter(code,{...plan,active:true},pc)).toBeNull();
    const [home]=await bucksFestive.lookupAddresses(pc);
    expect(await bucksFestive.lookupSelection!('HP22 5PQ',home.uprn)).toBeNull();
    expect((await bucksFestive.lookupSelection!(pc,home.uprn))?.collections).toHaveLength(8);
  }finally{vi.useRealTimers();}
});

it('distinguishes the former district equipment without assigning a rotation',()=>{
  const north=bucksOptions('HP19 9RU',now)[0].collections;
  const south=bucksOptions('HP11 2SR',now).find(o=>o.address.display.startsWith('Thursday | General'))!.collections;
  const times=(rows:typeof north)=>rows.map(c=>[c.date,c.bin_type,c.dateSource]);
  expect(times(north)).toEqual(times(south));
  expect(collectionLabel(code,north[0])).toBe('Recycling · Green bin with blue lid (estimated)');
  expect(collectionLabel(code,south[0])).toBe('Recycling · Blue bin and black paper box (estimated)');
  expect(collectionLabel(code,north[3])).toBe('Green food caddy · Holiday timetable');
  expect(collectionLabel(code,south[3])).toBe('Brown food caddy · Holiday timetable');
});
