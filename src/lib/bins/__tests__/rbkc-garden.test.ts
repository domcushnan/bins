import {it,expect,vi,afterEach} from 'vitest';
import {gardenOptions,rbkcGarden} from '../adapters/rbkc-garden';
import {residentAdapter} from '../adapters/alternating-rounds';
const now=new Date('2026-12-18T12:00Z');
const code='E09000020';
afterEach(()=>vi.useRealTimers());
it.each([
  ['SW3 4NG','South',41,['12-23','01-06','01-20','02-03','02-17','03-03','03-17','03-31']],
  ['W8 7SH','North',26,['12-30','01-13','01-27','02-10','02-24','03-10','03-24']],
] as const)('matches only the published subscriber calendar at %s',async(pc,area,count,days)=>{
  vi.useFakeTimers().setSystemTime(now);
  const rows=gardenOptions(pc,now);
  const homes=rows.filter(r=>r.address.uprn.startsWith('kc27-home-'));
  expect(homes).toHaveLength(count);
  expect(new Set(homes.map(x=>x.address.uprn)).size).toBe(count);
  const printed=rows.find(r=>r.address.uprn==='kc27-area-'+area)!;
  expect(printed.collections.map(c=>c.date.slice(5))).toEqual(days);
  expect(printed.collections.every(c=>c.dateSource==='calendar' && c.bin_type==='garden' && new Date(c.date).getUTCDay()===3)).toBe(true);
  expect(homes.every(h=>h.collections===printed.collections && h.address.display.endsWith(', '+pc))).toBe(true);
  expect(await rbkcGarden.getCollections({...homes[0].address,postcode:'W8 7LN'})).toEqual([]);
});
it('only offers manual calendar areas without street evidence and expires each separately',()=>{
  expect(gardenOptions('W8 7LN',now).map(r=>r.address.display)).toEqual(['North garden calendar','South garden calendar']);
  expect(gardenOptions('W8 7SH',new Date('2027-03-25T12:00Z')).map(r=>r.address.display)).toEqual(['South garden calendar']);
  expect(gardenOptions('SW3 4NG',new Date('2027-04-01T12:00Z'))).toEqual([]);
  expect(residentAdapter(code,{gss_code:code,active:false},'W8 7SH')).toBeNull();
});

it('requires the street and area to be paired in the same PDF column and row',async()=>{
  const {guidePairs,parseGuide}=await import('../adapters/rbkc-guide');
  const name={x:26,y:420,text:'Queen’s Gate Mews'};
  const area={x:167,y:419,text:'South'};
  expect(guidePairs([[name,area]])).toEqual([["Queen's Gate Mews",'South']]);
  expect(()=>guidePairs([[name,{...area,x:357}]])).toThrow();
  expect(()=>guidePairs([[name,{...area,y:401}]])).toThrow();
  expect(()=>guidePairs([[name,area],[name,area]])).toThrow();
  expect(await parseGuide(new Uint8Array([1,2,3]))).toEqual([]);
});

it('offers only exact streets in the postcode and revalidates the selected home',async()=>{
  vi.useFakeTimers().setSystemTime(now);
  const guide=await import('../adapters/rbkc-guide');
  const spy=vi.spyOn(guide,'readGardenGuide').mockResolvedValue(new Map([
    ['Edge Street','North' as const],["Queen's Gate Mews",'South' as const],
  ]));
  try{
    for(const [pc,count,first] of [['W8 7PN',21,'2026-12-30'],['SW7 5QN',27,'2026-12-23']] as const){
      const choices=await rbkcGarden.lookupAddresses(pc);
      expect(choices).toHaveLength(count+2);
      const [event]=await rbkcGarden.getCollections(choices[0]);
      expect(event).toMatchObject({date:first,bin_type:'garden',dateSource:'calendar'});
    }
    const [choice]=await rbkcGarden.lookupAddresses('W8 7PN');
    spy.mockResolvedValue(new Map([['Edge Street Mews','North']]));
    expect(await rbkcGarden.getCollections(choice)).toEqual([]);
    spy.mockResolvedValue(new Map());
    expect(await rbkcGarden.lookupAddresses('W8 7PN')).toEqual([]);
    spy.mockResolvedValue(null);
    expect(await rbkcGarden.lookupAddresses('W8 7PN')).toHaveLength(2);
    expect(await rbkcGarden.lookupAddresses('W8 7SH')).toHaveLength(28);
  }finally{spy.mockRestore();}
});
