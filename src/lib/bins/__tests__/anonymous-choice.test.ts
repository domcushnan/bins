import {expect,it,vi} from 'vitest';
import {walthamForestAdapter} from '../adapters/waltham-forest';
import {wrexhamAdapter} from '../adapters/wrexham';

const frame=vi.hoisted(()=>({
  focus:vi.fn(),click:vi.fn(),select:vi.fn(),waitForSelector:vi.fn(),
  $$eval:vi.fn(async()=>[{uprn:'99999001',display:'1 Test Street, ZZ1 1ZZ'}]),
}));
vi.mock('../adapters/_public-form',()=>({
  publicForm:async(_url:string,read:(page:unknown)=>Promise<unknown>)=>read({
    waitForSelector:vi.fn(),click:vi.fn(),waitForFrame:async()=>frame,
    keyboard:{sendCharacter:vi.fn(),press:vi.fn()},
  }),
}));

it.each([walthamForestAdapter,wrexhamAdapter])('checks the offered label in the same form before selecting',async adapter=>{
  vi.clearAllMocks();
  const choice={postcode:'ZZ1 1ZZ',display:'Changed label',uprn:'99999001'};
  expect(await adapter.lookupOffered!(choice)).toBeNull();
  expect(frame.$$eval).toHaveBeenCalledOnce();
  expect(frame.select).not.toHaveBeenCalled();
  expect(frame.click).not.toHaveBeenCalledWith('.select2-choice');
});
