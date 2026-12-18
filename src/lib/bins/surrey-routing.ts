// Server only. November 2026 ONSPD, attribution and refresh notes in SURREY.md.
import dataset from './surrey-postcodes.json';
import {surreyAreas,surreyStart} from './surrey';

const districts=new Map<string,keyof typeof surreyAreas>();
for(const code of Object.keys(dataset) as (keyof typeof surreyAreas)[]){
  for(const pc of dataset[code].split(' ')) districts.set(pc,code);
}

export function legacySurreyArea(postcode:string,name:string,today:string){
  if(today<surreyStart) return null;
  const successor=name.trim().replace(/ Council$/i,'').toLowerCase();
  const code=districts.get(postcode.toUpperCase().replace(/\s/g,''));
  return code && surreyAreas[code][0].toLowerCase()===successor ? code : null;
}
