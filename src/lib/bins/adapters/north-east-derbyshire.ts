import type {BinCollection} from '../types';
import {londonDateKey} from '../collection-time';
import {printedOptions,type Option} from './printed-options';

// https://www.scrapmarket.uk/christmas-bin-collections/north-east-derbyshire
// https://whenisbins.com/councils/north-east-derbyshire-district-council
// South has separate service lists for each January week. The North
// summary covers both weeks together, so stop at Christmas for North.
const rounds=[
  ['Monday','2026-12-21','2027-01-04','2027-01-11'],
  ['Tuesday','2026-12-22','2027-01-05','2027-01-12'],
  ['Wednesday','2026-12-23','2027-01-06','2027-01-13'],
  ['Thursday','2026-12-24','2027-01-07','2027-01-14'],
  ['Friday','2026-12-29','2027-01-08','2027-01-15'],
] as const;
export const derbyshireEnd='2027-01-15';
export function derbyshireOptions(postcode:string,now=new Date()):Option[]{
  const today=londonDateKey(now);
  const rows:Option[]=[];
  for(const [weekday,christmas,black,burgundy] of rounds){
    for(const area of ['A','B']){
      const collections:BinCollection[]=[];
      function add(date:string,refuse:boolean,recycling:boolean){
        if(date<today)return;
        const common={date,frequency:'unknown',dateSource:'estimate'} as const;
        if(refuse)collections.push({...common,bin_type:'general',colour:'black',notes:'Black bin'});
        collections.push({...common,bin_type:'food',colour:'brown',notes:'Food caddy'});
        if(recycling)collections.push({...common,bin_type:'recycling',colour:'burgundy',notes:'Burgundy recycling bin'});
      }
      add(christmas,true,area==='B');
      if(area==='B'){
        add(black,true,false);
        add(burgundy,false,true);
      }
      if(!collections.length)continue;
      const display=weekday+' · Calendar '+area+(area==='A'?' (north)':' (south)');
      rows.push({choice:{display,postcode,uprn:'ned26-'+area+'-'+weekday},address:display,collections});
    }
  }
  return rows;
}
export const derbyshireChristmas=printedOptions(derbyshireOptions);
