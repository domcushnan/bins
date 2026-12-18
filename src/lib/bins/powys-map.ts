import data from './powys-points.json';
import type {BinAddress} from './types';
import type {PostcodeMatch} from './postcodes';

// OS Open UPRN, Dec 2026. ONS LAD26 boundaries. See POWYS_MAP.md.
// No postcode membership is inferred from proximity.
const points=data.points.split(';').map(row=>row.split(',').map(Number));
export function powysPoints(match:PostcodeMatch):BinAddress[]{
  const {postcode,latitude,longitude}=match;
  if(match.gss_code!=='W06000023'||latitude==null||longitude==null)return [];
  const scale=111200*Math.cos(latitude*Math.PI/180);
  const nearby=[];
  for(const [y,x,id] of points){
    const dy=(y/1e6-latitude)*111200;
    if(Math.abs(dy)>3000) continue;
    const distance=Math.hypot(dy,(x/1e6-longitude)*scale);
    if(distance<=3000) nearby.push({distance,y,x,id});
  }
  return nearby.sort((a,b)=>a.distance-b.distance).slice(0,250).map(({y,x,id})=>({
    postcode,uprn:'pm-'+id,display:'Selected property near '+postcode,
    point:{lat:y/1e6,lng:x/1e6,centreLat:latitude,centreLng:longitude},
  }));
}
