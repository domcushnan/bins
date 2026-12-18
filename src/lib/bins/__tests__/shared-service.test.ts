import {expect,it,vi} from 'vitest';
import {jointService,jointSchedule} from '../shared-service';

it('uses the joint service only when there is no council record',()=>{
  expect(jointService('E07000199',null)).toBe(true);
  expect(jointService('E07000199',{active:false})).toBe(false);
  expect(jointService('E07000194',null)).toBe(false);
});

it('requires an offered address and coalesces simultaneous checks', async()=>{
  const postcode='B79 7HT';
  const a={lookupAddresses:vi.fn(async()=>[{uprn:'123',display:'Example',postcode}]),
    getCollections:vi.fn(async()=>[{date:'2027-01-01',bin_type:'general' as const,colour:'black',frequency:'unknown' as const}])};
  const check=(id:string)=>jointSchedule(a,'E07000199',postcode,id);
  expect(await check('999')).toBeNull();
  expect(a.getCollections).not.toHaveBeenCalled();
  const [x,y]=await Promise.all([check('123'),check('123')]);
  expect(x?.address).toBe('Example');
  expect(y).toEqual(x);
  expect(a.lookupAddresses).toHaveBeenCalledTimes(1);
  expect(a.getCollections).toHaveBeenCalledTimes(1);
});

it('leaves managed, disabled and write-on-lookup authorities on the managed path',()=>{
  expect(jointService('E07000105',null)).toBe(true);
  expect(jointService('E07000105',{active:true})).toBe(false);
  expect(jointService('E07000105',{active:false})).toBe(false);
  expect(jointService('E07000193',null)).toBe(false);
  expect(jointService('E07000176',null)).toBe(false);
});
