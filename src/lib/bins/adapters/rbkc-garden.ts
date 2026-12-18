import {createHash} from 'node:crypto';
import {londonDateKey} from '../collection-time';
import type {BinCollection} from '../types';
import type {BinAdapter} from './base';
import {readGardenGuide} from './rbkc-guide';
import labels from '../rbkc-buildings.json';

// Council garden waste guide 2026–27, p2. Blue = North, orange = South.
// The map of streets on pp 4–23 applies to garden subscriptions only.
const days={
  North:['2026-12-30','2027-01-13','2027-01-27','2027-02-10','2027-02-24','2027-03-10','2027-03-24'],
  South:['2026-12-23','2027-01-06','2027-01-20','2027-02-03','2027-02-17','2027-03-03','2027-03-17','2027-03-31'],
};
type Area=keyof typeof days;
const areas=new Map<string,Area>([
  ['Peel Street','North'],['Hillgate Place','North'],['Charles II Place','South'],
  ['Kensington Place','North'],['Donne Place','South'],['Jameson Street','North'],
  ['Portobello Road','North'],['Holland Villas Road','South'],['Egerton Crescent','South'],
  ['Victoria Road','South'],['Farmer Street','North'],['Brompton Square','South'],
]);
const buildings:Record<string,string[]>=JSON.parse(labels.buildings);
export function gardenOptions(postcode:string,now=new Date(),routes=areas){
  const today=londonDateKey(now);
  const rows=[];
  for(const area of ['North','South'] as const){
    const collections:BinCollection[]=days[area].filter(d=>d>=today).map(date=>({
      date,bin_type:'garden',frequency:'fortnightly',colour:'unknown',dateSource:'calendar',
      notes:area+' · Garden waste (subscribers only)',
    }));
    if(!collections.length)continue;
    for(const name of Object.hasOwn(buildings,postcode)?buildings[postcode]:[]){
      if(routes.get(name.slice(name.indexOf(' ')+1))!==area)continue;
      const key=createHash('sha256').update(postcode+'/'+name).digest('hex').slice(0,24);
      rows.push({address:{postcode,uprn:'kc27-home-'+key,display:name+', '+postcode},collections});
    }
    rows.push({address:{postcode,uprn:'kc27-area-'+area,display:area+' garden calendar'},collections});
  }
  return rows.sort((a,b)=>Number(a.address.uprn.startsWith('kc27-area-'))-Number(b.address.uprn.startsWith('kc27-area-')));
}

async function currentOptions(postcode:string){
  const now=new Date();
  if(!Object.hasOwn(buildings,postcode))return gardenOptions(postcode,now);
  const guide=await readGardenGuide();
  // Keep the previously checked streets on temporary network failures.
  // A changed edition returns an empty map, not a network error.
  if(guide && !guide.size)return [];
  return gardenOptions(postcode,now,guide??areas);
}

export const rbkcGarden:BinAdapter={
  async lookupAddresses(pc){return (await currentOptions(pc)).map(x=>x.address);},
  async getCollections({postcode,uprn}){
    return (await currentOptions(postcode)).find(r=>r.address.uprn===uprn)?.collections??[];
  },
};
