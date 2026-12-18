import type {BinAdapter} from '../src/lib/bins/adapters/base';
import type {BinAddress} from '../src/lib/bins/types';

export const privateOnly=new Set(['N09000010','E06000008','E06000009','E07000064','E07000139']);

export async function checkedHousehold(adapter:BinAdapter,selected:BinAddress){
  const {uprn,postcode,display}=selected;
  if(adapter.lookupSelection){
    const result=await adapter.lookupSelection(postcode,uprn);
    if(!result || result.address!==display)throw new Error('Selection changed');
    return result.collections;
  }
  const choices=await adapter.lookupAddresses(postcode);
  const exact=choices.filter(item=>item.uprn===uprn);
  if(exact.length!==1 || exact[0].display!==display || exact[0].postcode!==postcode)
    throw new Error('Selection changed');
  return adapter.getCollections(exact[0]);
}
