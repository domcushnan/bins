import type {BinAdapter} from './base';
import type {BinCollection} from '../types';
import {londonDateKey} from '../collection-time';

// https://www.scrapmarket.uk/christmas-bin-collections/north-east-derbyshire
// https://whenisbins.com/councils/north-east-derbyshire-district-council
// Only the Christmas week is represented. No address-to-round mapping.
// January's north area summary doesn't distinguish the two weeks by bin.
const christmas=[
  ['Monday','2026-12-21'],['Tuesday','2026-12-22'],['Wednesday','2026-12-23'],
  ['Thursday','2026-12-24'],['Friday','2026-12-29'],
] as const;
export const derbyshireEnd='2026-12-29';
export function derbyshireChoices(postcode:string,now=new Date()){
  const today=londonDateKey(now);
  return christmas.flatMap(([weekday,date])=>date<today?[]:
    (['A','B'] as const).map(area=>({
      display:weekday+' · Calendar '+area+(area==='A'?' (north)':' (south)'),
      postcode,uprn:'ned26-'+area+'-'+weekday,date,area,
    })));
}

export const derbyshireChristmas:BinAdapter={
  async lookupAddresses(postcode){
    return derbyshireChoices(postcode).map(({display,postcode,uprn})=>({display,postcode,uprn}));
  },
  async getCollections({postcode,uprn}){
    const match=derbyshireChoices(postcode).find(row=>row.uprn===uprn);
    if(!match)return [];
    // All dates depend on the user's weekday and calendar choice.
    const common={date:match.date,frequency:'unknown',dateSource:'estimate'} as const;
    const bins:BinCollection[]=[
      {...common,bin_type:'general',colour:'black',notes:'Black bin'},
      {...common,bin_type:'food',colour:'brown',notes:'Food caddy'},
    ];
    if(match.area==='B')bins.push({...common,bin_type:'recycling',colour:'burgundy',notes:'Burgundy recycling bin'});
    return bins;
  },
};
