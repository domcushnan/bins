// OS Open UPRN and ONS May 2026 boundaries. See PERTH_MAP.md.
// This index only identifies a selected point. It says nothing about eligibility.
import data from './perth-open-data.json';
import type { BinAddress } from './types';
import type { PostcodeMatch } from './postcodes';

const points=data.points.split(';').map(line=>line.split(',').map(Number));
export function perthPoints(match:PostcodeMatch):BinAddress[] {
  const {latitude,longitude,postcode}=match;
  if(match.gss_code!=='S12000048'||latitude==null||longitude==null)return [];
  const nearby=[];
  for(const [y,x,id] of points){
    const dy=(y/1e6-latitude)*111200;
    if(Math.abs(dy)>1200)continue;
    const distance=Math.hypot(dy,(x/1e6-longitude)*61500);
    if(distance<=1200)nearby.push({distance,y,x,id});
  }
  return nearby.sort((a,b)=>a.distance-b.distance).slice(0,250).map(({y,x,id})=>({
    postcode, uprn:String(id),display:'Selected property near '+postcode,
    point:{lat:y/1e6,lng:x/1e6,centreLat:latitude,centreLng:longitude},
  }));
}
