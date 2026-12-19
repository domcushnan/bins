import {afterEach,expect,it,vi} from 'vitest';
import {northleach} from '../adapters/northleach';
import {roundOptions} from '../adapters/alternating-rounds';

afterEach(()=>vi.useRealTimers());
it('limits the Northleach notice to mapped buildings or explicit town selections and published dates',async()=>{
  vi.useFakeTimers().setSystemTime(new Date('2026-12-18T12:00Z'));
  const homes=await northleach.lookupAddresses('GL54 3HJ');
  expect(homes).toHaveLength(9);
  expect(new Set(homes.map(h=>h.uprn)).size).toBe(9);
  const [choice]=await northleach.lookupAddresses('gl543hl');
  expect(choice.uprn).toBe('nl26-town-GL543HL');
  expect(await northleach.getCollections(choice)).toEqual(await northleach.getCollections(homes[0]));
  expect(await northleach.getCollections({...choice,postcode:'GL54 3AL'})).toEqual([]);
  expect(await northleach.lookupAddresses('GL53 3HL')).toEqual([]);
  expect(await northleach.lookupAddresses('GL54 3HLA')).toEqual([]);
  expect(await northleach.getCollections({...homes[0],postcode:'GL54 3HL'})).toEqual([]);
  expect(await northleach.getCollections({...homes[0],uprn:'missing'})).toEqual([]);
  expect((await northleach.getCollections(homes[0])).map(c=>[c.date,c.bin_type])).toEqual([
    ['2026-12-23','food'],['2026-12-31','general'],['2026-12-31','recycling'],
    ['2026-12-31','food'],['2027-01-14','garden'],
  ]);
  vi.setSystemTime(new Date('2027-01-01T00:00Z'));
  expect(await northleach.getCollections(homes[8])).toHaveLength(1);
  vi.setSystemTime(new Date('2027-01-15T00:00Z'));
  expect(await northleach.lookupAddresses('GL54 3HJ')).toEqual([]);
});
it('shifts both Island Fridays, maintains rotation and leaves Monday unchanged',()=>{
  const rows=roundOptions('E06000046','PO30 3DN',new Date('2026-12-19T10:00Z'));
  expect(rows).toHaveLength(10);
  for(const r of rows){
    expect(r.collections.every(c=>c.dateSource==='estimate')).toBe(true);
    expect(r.collections.filter(c=>c.bin_type==='food')).toHaveLength(6);
    if(r.choice.display.startsWith('Friday')){
      expect(r.collections.slice(0,4).map(c=>c.date)).toEqual(['2026-12-27','2026-12-27','2027-01-02','2027-01-02']);
      expect(r.collections[0].bin_type).not.toEqual(r.collections[2].bin_type);
    }
  }
  expect(rows[0].collections[2].date).toBe('2026-12-28');
  expect(roundOptions('E06000046','PO30 3DN',new Date('2027-03-26T10:00Z'))).toEqual([]);
});
