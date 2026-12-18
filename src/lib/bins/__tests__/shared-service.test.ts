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

it('coalesces verified form sessions and never caches missing selections or empty dates',async()=>{
  const lookupSelection=vi.fn()
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({address:'Example',collections:[]})
    .mockResolvedValue({address:'Example',collections:[{date:'2027-01-01'}]});
  const adapter={lookupSelection,lookupAddresses:vi.fn(),getCollections:vi.fn()};
  const read=()=>jointSchedule(adapter,'E07000200','IP7 6LN','123');
  expect(await read()).toBeNull();
  expect((await read())?.collections).toEqual([]);
  const [a,b]=await Promise.all([read(),read()]);
  expect(a?.collections).toHaveLength(1);
  expect(a).toEqual(b);
  expect(await read()).toEqual(a);
  expect(lookupSelection).toHaveBeenCalledTimes(3);
  expect(adapter.lookupAddresses).not.toHaveBeenCalled();
});

it('excludes the Salesforce flow flagged as potentially creating records',()=>{
  const gss_code='E07000181';
  const seed={gss_code,active:false,adapter_type:'planned',scrape_status:'planned',
    last_success:null,base_url:'https://community.westoxon.gov.uk',
    notes:'Lookup is a Salesforce Experience Cloud enquiry form that needs a browser; no adapter yet.'};
  expect(jointService(gss_code,seed)).toBe(false);
  for(const code of ['E07000079','E07000080','E07000181']) expect(jointService(code,null)).toBe(false);
  for(const change of [{active:true},{adapter_type:'custom'},{notes:'Disabled'},{last_success:'2026-12-18'}]){
    expect(jointService(gss_code,{...seed,...change})).toBe(false);
  }
});

it('does not send rollout traffic to the two Devon forms that refused production',()=>{
  expect(jointService('E07000044',null)).toBe(false);
  expect(jointService('E07000047',null)).toBe(false);
});
