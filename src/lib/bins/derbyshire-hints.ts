import towns from './derbyshire-towns.json';
import type {BinAddress} from './types';

// Named settlements only, never a sector or an inferred route.
// See public/derbyshire-method.txt for the area reports and ONS checks.
const areas={
  E07000038:{
    North:['Dronfield','Eckington','Killamarsh'],
    South:['Clay Cross','Wingerworth','North Wingfield'],
  },
  E07000033:{
    North:['Bolsover','Clowne','Barlborough','Whitwell','Creswell'],
    South:['Shirebrook','South Normanton','Pinxton','Tibshelf','Glapwell'],
  },
} as const;
const hints=new Map<string,NonNullable<BinAddress['derbyshireHint']>>();
for(const [code,groups] of Object.entries(areas)){
  for(const area of ['North','South'] as const){
    for(const town of groups[area]){
      for(const pc of towns[town].split(' '))hints.set(code+'/'+pc,{town,area});
    }
  }
}

export function derbyshireHint(code:string,postcode:string){
  return hints.get(code+'/'+postcode.toUpperCase().replace(/\s/g,''));
}
