import {createHash} from 'node:crypto';
import {londonDateKey} from '../collection-time';
import type {BinCollection} from '../types';
import type {BinAdapter} from './base';
import {squareChoices} from '../rbkc-household';
import labels from '../rbkc-buildings.json';

// Council garden waste guide 2026–27, p2. Blue = North, orange = South.
// The map of streets on pp 4–23 applies to garden subscriptions only.
const days={
  North:['2026-12-30','2027-01-13','2027-01-27','2027-02-10','2027-02-24','2027-03-10','2027-03-24'],
  South:['2026-12-23','2027-01-06','2027-01-20','2027-02-03','2027-02-17','2027-03-03','2027-03-17','2027-03-31'],
};
type Area=keyof typeof days;
// Checked garden streets from the original directory and two reviewed squares.
// No network calls or postcode-wide assignment. See scripts/check-rbkc.ts.
const areas=new Map<string,Area>([
  ["Earl's Court Square",'South'],
  ["Ovington Square",'South'],
  ["Addison Road",'South'],
  ["Bedford Gardens",'North'],
  ["Billing Road",'South'],
  ["Blithfield Street",'South'],
  ["Brompton Square",'South'],
  ["Campden Hill Road",'North'],
  ["Campden Hill Square",'North'],
  ["Campden Street",'North'],
  ["Charles II Place",'South'],
  ["Cheyne Walk",'South'],
  ["Clareville Street",'South'],
  ["Denbigh Close",'North'],
  ["Donne Place",'South'],
  ["Drayson Mews",'North'],
  ["Dunworth Mews",'North'],
  ["Edge Street",'North'],
  ["Egerton Crescent",'South'],
  ["Farmer Street",'North'],
  ["Godfrey Street",'South'],
  ["Hillgate Place",'North'],
  ["Hillgate Street",'North'],
  ["Hillsleigh Road",'North'],
  ["Holland Park Avenue",'North'],
  ["Holland Villas Road",'South'],
  ["Horbury Mews",'North'],
  ["Hyde Park Gate",'South'],
  ["Jameson Street",'North'],
  ["Kensington Place",'North'],
  ["Kensington Square",'South'],
  ["Kynance Mews",'South'],
  ["Lots Road",'South'],
  ["Markham Street",'South'],
  ["Moore Street",'South'],
  ["Napier Place",'South'],
  ["Osten Mews",'South'],
  ["Peel Street",'North'],
  ["Pembroke Road",'South'],
  ["Petersham Place",'South'],
  ["Portobello Road",'North'],
  ["Princes Gate Mews",'South'],
  ["Queen's Gate Mews",'South'],
  ["South End Row",'South'],
  ["Tite Street",'South'],
  ["Victoria Road",'South'],
  ["Woodfall Street",'South'],
]);
const buildings:Record<string,string[]>=JSON.parse(labels.buildings);
export function gardenOptions(postcode:string,now=new Date()){
  const today=londonDateKey(now);
  const rows=[];
  for(const area of ['North','South'] as const){
    const collections:BinCollection[]=days[area].filter(d=>d>=today).map(date=>({
      date,bin_type:'garden',frequency:'fortnightly',colour:'unknown',dateSource:'calendar',
      notes:area+' · Garden waste (subscribers only)',
    }));
    if(!collections.length)continue;
    const existing=Object.hasOwn(buildings,postcode)?buildings[postcode]:[];
    const squares=squareChoices(postcode).map(o=>o.label.replaceAll('’',"'"));
    for(const name of new Set([...existing,...squares])){
      if(areas.get(name.slice(name.indexOf(' ')+1))!==area)continue;
      const key=createHash('sha256').update(postcode+'/'+name).digest('hex').slice(0,24);
      rows.push({address:{postcode,uprn:'kc27-home-'+key,display:name+', '+postcode},collections});
    }
    rows.push({address:{postcode,uprn:'kc27-area-'+area,display:area+' garden calendar'},collections});
  }
  return rows.sort((a,b)=>Number(a.address.uprn.startsWith('kc27-area-'))-Number(b.address.uprn.startsWith('kc27-area-')));
}

export const rbkcGarden:BinAdapter={
  async lookupAddresses(pc){return gardenOptions(pc).map(x=>x.address);},
  async getCollections({postcode,uprn}){
    return gardenOptions(postcode).find(r=>r.address.uprn===uprn)?.collections??[];
  },
};
