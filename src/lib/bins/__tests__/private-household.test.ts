import {expect,it,vi} from 'vitest';
import {checkedHousehold,privateOnly} from '../../../../scripts/private-household';

const selected={uprn:'10123456',postcode:'FY4 5DY',display:'1 Example Street'};
const visits=[{date:'2026-12-23',colour:'grey',frequency:'unknown',bin_type:'general'}] as const;

it('requires one unchanged council option for a private household check',async()=>{
  const getCollections=vi.fn(async()=>[...visits]);
  for(const choices of [[],[selected,selected],[{...selected,display:'Another home'}],
    [{...selected,uprn:'10123457'}],[{...selected,postcode:'XX1 1XX'}]]){
    await expect(checkedHousehold({lookupAddresses:async()=>choices,getCollections},selected)).rejects.toThrow('Selection changed');
  }
  expect(getCollections).not.toHaveBeenCalled();
  const adapter={lookupAddresses:async()=>[selected],getCollections};
  expect(await checkedHousehold(adapter,selected)).toEqual(visits);
  expect(getCollections).toHaveBeenCalledOnce();
});

it('uses a single browser session when the adapter returns a matched label and dates',async()=>{
  const unused=vi.fn();
  const adapter={lookupAddresses:unused,getCollections:unused,
    lookupSelection:async()=>({address:selected.display,collections:[...visits]})};
  expect(await checkedHousehold(adapter,selected)).toEqual(visits);
  await expect(checkedHousehold(adapter,{...selected,display:'Changed'})).rejects.toThrow('Selection changed');
  expect(unused).not.toHaveBeenCalled();
});

it('keeps council-only household checks out of the publisher',()=>{
  for(const code of ['E06000009','E07000064','E07000139','N09000010','E06000008'])expect(privateOnly.has(code)).toBe(true);
});
