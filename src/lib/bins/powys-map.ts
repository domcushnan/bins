import type {MapArea} from './map-areas';
import {isMapArea} from './map-areas';
const layers={
  E07000064:()=>import('./E07000064.json'),
  E07000139:()=>import('./E07000139.json'),
  E06000007:()=>import('./E06000007.json'),
  S12000010:()=>import('./S12000010.json'),
  S12000006:()=>import('./S12000006.json'),
  W06000023:()=>import('./powys-points.json'),
  E08000023:()=>import('./E08000023.json'),
  E06000025:()=>import('./E06000025.json'),
  E06000010:()=>import('./E06000010.json'),
  E06000024:()=>import('./E06000024.json'),
};
const indices=new Map<MapArea,Promise<number[][]>>();
async function index(code:MapArea){
  let result=indices.get(code);
  if(!result){
    result=layers[code]().then(data=>data.default.points.split(';').map(row=>row.split(',').map(Number)));
    indices.set(code,result);
    result.catch(()=>indices.delete(code));
  }
  return result;
}
import type {BinAddress} from './types';
import type {PostcodeMatch} from './postcodes';

// OS Open UPRN, Dec 2026. ONS LAD26 boundaries. See POWYS_MAP.md.
// No postcode membership is inferred from proximity.
export async function mapPoints(match:PostcodeMatch):Promise<BinAddress[]>{
  const {postcode,latitude,longitude}=match;
  if(!isMapArea(match.gss_code)||latitude==null||longitude==null)return [];
  const points=await index(match.gss_code);
  const scale=111200*Math.cos(latitude*Math.PI/180);
  const nearby=[];
  // Build files are ordered by latitude in millionths of a degree.
  const low=(latitude-3000/111200)*1e6;
  let start=0,end=points.length;
  while(start<end){
    const mid=Math.floor((start+end)/2);
    if(points[mid][0]<low)start=mid+1;
    else end=mid;
  }
  for(let i=start;i<points.length;i++){
    const [y,x,id]=points[i];
    const dy=(y/1e6-latitude)*111200;
    if(dy>3000)break;
    const distance=Math.hypot(dy,(x/1e6-longitude)*scale);
    if(distance<=3000) nearby.push({distance,y,x,id});
  }
  return nearby.sort((a,b)=>a.distance-b.distance).slice(0,250).map(({y,x,id})=>({
    postcode,uprn:'pm-'+id,display:'Selected property near '+postcode,
    point:{lat:y/1e6,lng:x/1e6,centreLat:latitude,centreLng:longitude},
  }));
}
