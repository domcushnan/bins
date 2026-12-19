import {beforeEach,expect,it,vi} from 'vitest';
import {NextRequest} from 'next/server';
import {POST as addresses} from '@/app/api/bins/addresses/route';
import {POST as schedule} from '@/app/api/bins/schedule/route';

const state=vi.hoisted(()=>({
  directory:vi.fn(),provider:vi.fn(),stored:false,code:'W06000023',
  place:{uprn:'pm-12345678',postcode:'ZZ1 1ZZ',display:'Test point'},
}));
vi.mock('../db',()=>({binsDb:{from:state.directory}}));
vi.mock('../stored-only',()=>({storedOnly:()=>state.stored}));
vi.mock('../stored-reader',()=>({readSnapshot:async()=>null}));
vi.mock('../postcodes',()=>({lookupPostcode:async()=>({status:'found',match:{
  postcode:state.place.postcode,gss_code:state.code,council_name:'Powys',
}})}));
vi.mock('../powys-map',()=>({mapPoints:async()=>[state.place]}));
vi.mock('../uk-bin-day',()=>({mapLookup:state.provider}));
const request=(extra:object={})=>new NextRequest('https://example.org/',{method:'POST',
  body:JSON.stringify({postcode:state.place.postcode,gss_code:'W06000023',propertyMap:true,
    uprn:state.place.uprn,address:'Ignore this',...extra})});

beforeEach(()=>{
  vi.clearAllMocks();
  state.stored=false;
  state.code='W06000023';
  state.directory.mockImplementation(()=>{throw new Error('directory requested');});
  state.provider.mockResolvedValue({collections:[{date:'2026-12-24',bin_type:'recycling',dateSource:'council'}]});
});
it('uses the Powys open map without a directory query and resolves only a selected point',async()=>{
  const data=await (await addresses(request())).json();
  expect(data.addresses).toEqual([state.place]);
  expect(state.provider).not.toHaveBeenCalled();
  const res=await (await schedule(request())).json();
  expect(state.provider).toHaveBeenCalledWith('12345678','ZZ1 1ZZ','W06000023',undefined,undefined,undefined);
  expect(res.address).toBe('Test point');
  expect(res.collections[0].standardContainers).toHaveLength(3);
  expect(state.directory).not.toHaveBeenCalled();
});
it('refuses a non-offered identifier and a postcode outside Powys before provider access',async()=>{
  expect((await schedule(request({uprn:'pm-00000000'}))).status).toBe(400);
  state.code='W06000013';
  expect((await schedule(request())).status).toBe(400);
  expect(state.provider).not.toHaveBeenCalled();
});
it('respects stored-only settings on both steps',async()=>{
  state.stored=true;
  expect((await addresses(request())).status).toBe(404);
  expect((await schedule(request())).status).toBe(404);
  expect(state.provider).not.toHaveBeenCalled();
});
it('leaves manual account lookups and other councils on their existing directory rules',async()=>{
  await expect(addresses(request({propertyMap:false}))).rejects.toThrow('directory requested');
  state.code='W06000013';
  await expect(addresses(request())).rejects.toThrow('directory requested');
  await expect(schedule(request({gss_code:state.code}))).rejects.toThrow('directory requested');
  expect(state.provider).not.toHaveBeenCalled();
});
