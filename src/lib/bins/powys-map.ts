import {createHash} from 'node:crypto';
import {isAddressMap,hasMapLabels,numberedArea,type LabelledMap} from '@/lib/bins/map-codes';
import type {MapArea} from './map-areas';
import {isMapArea} from './map-areas';
const layers={
  E06000037:()=>import('./E06000037.json'),
  E07000221:()=>import('./E07000221.json'),
  W06000004:()=>import('./W06000004.json'),
  E09000013:()=>import('./E09000013.json'),
  W06000024:()=>import('./W06000024.json'),
  E07000033:()=>import('./E07000033.json'),
  E08000028:()=>import('./E08000028.json'),
  E07000134:()=>import('./E07000134.json'),
  E07000040:()=>import('./E07000040.json'),
  S12000047:()=>import('./S12000047.json'),
  W06000013:()=>import('./W06000013.json'),
  E08000025:()=>import('./E08000025.json'),
  S12000011:()=>import('./S12000011.json'),
  S12000028:()=>import('./S12000028.json'),
  E07000140:()=>import('./E07000140.json'),
  E07000047:()=>import('./E07000047.json'),
  E08000034:()=>import('./E08000034.json'),
  E06000059:()=>import('./E06000059.json'),
  E07000065:()=>import('./E07000065.json'),
  E07000041:()=>import('./E07000041.json'),
  E06000009:()=>import('./E06000009.json'),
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
// Each sidecar indexes this exact point sequence. A changed point layer
// without a matching directory must revert to the original nearby map.
const postcodeLayers={
  E06000037:()=>import('./map-postcodes/E06000037.json'),
  E07000221:()=>import('./map-postcodes/E07000221.json'),
  W06000004:()=>import('./map-postcodes/W06000004.json'),
  E09000013:()=>import('./map-postcodes/E09000013.json'),
  W06000024:()=>import('./map-postcodes/W06000024.json'),
  E07000033:()=>import('./map-postcodes/E07000033.json'),
  E08000028:()=>import('./map-postcodes/E08000028.json'),
  E07000134:()=>import('./map-postcodes/E07000134.json'),
  E07000040:()=>import('./map-postcodes/E07000040.json'),
  S12000047:()=>import('./map-postcodes/S12000047.json'),
  W06000013:()=>import('./map-postcodes/W06000013.json'),
  E08000025:()=>import('./map-postcodes/E08000025.json'),
  S12000011:()=>import('./map-postcodes/S12000011.json'),
  S12000028:()=>import('./map-postcodes/S12000028.json'),
  E07000140:()=>import('./map-postcodes/E07000140.json'),
  E07000047:()=>import('./map-postcodes/E07000047.json'),
  E08000034:()=>import('./map-postcodes/E08000034.json'),
  E06000059:()=>import('./map-postcodes/E06000059.json'),
  E07000065:()=>import('./map-postcodes/E07000065.json'),
  E07000041:()=>import('./map-postcodes/E07000041.json'),
  E06000009:()=>import('./map-postcodes/E06000009.json'),
  E07000064:()=>import('./map-postcodes/E07000064.json'),
  E07000139:()=>import('./map-postcodes/E07000139.json'),
  E06000007:()=>import('./map-postcodes/E06000007.json'),
  S12000010:()=>import('./map-postcodes/S12000010.json'),
  S12000006:()=>import('./map-postcodes/S12000006.json'),
  W06000023:()=>import('./map-postcodes/W06000023.json'),
  E08000023:()=>import('./map-postcodes/E08000023.json'),
  E06000025:()=>import('./map-postcodes/E06000025.json'),
  E06000010:()=>import('./map-postcodes/E06000010.json'),
  E06000024:()=>import('./map-postcodes/E06000024.json'),
};
type Directory={codes:Map<string,number>;ids:Buffer;first:Uint32Array;next:Uint32Array};
export function pointDirectory(points:string,count:number,data:{sha256:string;codes:string;index:string}):Directory|null{
  if(createHash('sha256').update(points).digest('hex')!==data.sha256)return null;
  const ids=Buffer.from(data.index,'base64');
  if(ids.length!==count*2)return null;
  const codes=new Map(data.codes.split(',').map((pc,i)=>[pc,i+1]));
  // Link exact directory matches once per layer. One-based row indices
  // reserve zero for the end of a list. No full scan on a postcode lookup.
  const first=new Uint32Array(codes.size+1);
  const next=new Uint32Array(count);
  for(let i=count-1;i>=0;i--){
    const code=ids.readUInt16LE(i*2);
    if(!code)continue;
    if(code>codes.size)return null;
    next[i]=first[code];
    first[code]=i+1;
  }
  return {codes,ids,first,next};
}
type Layer={points:Float64Array;directory:Directory|null};
// Packed triples avoid retaining hundreds of thousands of nested arrays.
// Use doubles throughout as property references can exceed 32 bits.
const indices=new Map<MapArea,Promise<Layer>>();
async function index(code:Exclude<MapArea,NumberedArea>){
  let result=indices.get(code);
  if(!result){
    result=Promise.all([layers[code](),postcodeLayers[code]()]).then(([data,postcodes])=>{
      const rows=data.default.points.split(';');
      const points=new Float64Array(rows.length*3);
      for(let i=0;i<rows.length;i++){
        const [y,x,id]=rows[i].split(',');
        points[i*3]=Number(y);
        points[i*3+1]=Number(x);
        points[i*3+2]=Number(id);
      }
      return {points,directory:pointDirectory(data.default.points,rows.length,postcodes.default)};
    });
    indices.set(code,result);
    result.catch(()=>indices.delete(code));
  }
  return result;
}
import type {BinAddress} from './types';
import type {PostcodeMatch} from './postcodes';

import type {NumberedArea} from './map-codes';
const buildingSources={
  E09000030:()=>import('./tower-hamlets-buildings.json'),
  E07000122:()=>import('./pendle-buildings.json'),
  E06000004:()=>import('./stockton-buildings.json'),
  E07000193:()=>import('./east-staffs-buildings.json'),
  E07000171:()=>import('./bassetlaw-buildings.json'),
  E06000057:()=>import('./northumberland-buildings.json'),
  E07000143:()=>import('./breckland-buildings.json'),
  E07000135:()=>import('./oadby-buildings.json'),
  E07000131:()=>import('./harborough-buildings.json'),
  E07000088:()=>import('./gosport-buildings.json'),
  E07000089:()=>import('./hart-buildings.json'),
  E07000136:()=>import('./boston-buildings.json'),
  E09000033:()=>import('./westminster-buildings.json'),
  S12000008:()=>import('./east-ayrshire-buildings.json'),
  S12000030:()=>import('./stirling-buildings.json'),
  E07000069:()=>import('./castle-point-buildings.json'),
  E08000037:()=>import('./gateshead-buildings.json'),
  W06000018:()=>import('./caerphilly-buildings.json'),
  E07000107:()=>import('./dartford-buildings.json'),
  E08000024:()=>import('./sunderland-buildings.json'),
  E07000113:()=>import('./swale-buildings.json'),
  E07000106:()=>import('./canterbury-buildings.json'),
  E07000115:()=>import('./tonbridge-malling-buildings.json'),
  E08000010:()=>import('./wigan-buildings.json'),
  E07000125:()=>import('./rossendale-buildings.json'),
  E07000228:()=>import('./mid-sussex-buildings.json'),
  E07000214:()=>import('./surrey-heath-buildings.json'),
  E07000217:()=>import('./woking-buildings.json'),
  E07000216:()=>import('./waverley-buildings.json'),
  E07000121:()=>import('./lancaster-buildings.json'),
};
const labelledSources={
  E06000037:()=>import('./west-berkshire-buildings.json'),
  E07000221:()=>import('./stratford-buildings.json'),
  W06000004:()=>import('./denbighshire-buildings.json'),
  E09000013:()=>import('./fulham-buildings.json'),
  W06000024:()=>import('./merthyr-buildings.json'),
  E07000033:()=>import('./E07000033-buildings.json'),
  E08000023:()=>import('./E08000023-buildings.json'),
  E07000134:()=>import('./E07000134-buildings.json'),
  E08000025:()=>import('./E08000025-buildings.json'),
  E08000028:()=>import('./E08000028-buildings.json'),
  E07000040:()=>import('./E07000040-buildings.json'),
  E07000041:()=>import('./E07000041-buildings.json'),
  E07000047:()=>import('./E07000047-buildings.json'),
  E07000139:()=>import('./E07000139-buildings.json'),
  E07000140:()=>import('./E07000140-buildings.json'),
  E06000009:()=>import('./E06000009-buildings.json'),
  S12000011:()=>import('./S12000011-buildings.json'),
  S12000028:()=>import('./S12000028-buildings.json'),
  S12000006:()=>import('./S12000006-buildings.json'),
  S12000010:()=>import('./S12000010-buildings.json'),
  E06000010:()=>import('./E06000010-buildings.json'),
  E08000034:()=>import('./E08000034-buildings.json'),
  E06000024:()=>import('./E06000024-buildings.json'),
  E07000064:()=>import('./E07000064-buildings.json'),
  E07000065:()=>import('./E07000065-buildings.json'),
  E06000059:()=>import('./E06000059-buildings.json'),
  E06000025:()=>import('./E06000025-buildings.json'),

  E06000007:()=>import('./warrington-buildings.json'),
  W06000023:()=>import('./powys-buildings.json'),
  W06000013:()=>import('./bridgend-buildings.json'),
  S12000047:()=>import('./fife-buildings.json'),
};
const mapBuildings:Partial<Record<LabelledMap,Record<string,[string,string,string][]>>>={};
let supplemental:typeof mapBuildings|undefined;
let directoryLabels:typeof mapBuildings|undefined;
let scottishNodes:typeof mapBuildings|undefined;
const welshNodes:typeof mapBuildings={};
let eastNodes:Record<string,[string,string,string][]>|undefined;
async function postcodeLabels(area:LabelledMap,postcode:string){
  if(!supplemental){
    const layer=await import('../../../public/postcode-buildings.json');
    supplemental=JSON.parse(layer.default.buildings);
  }
  const homes=supplemental?.[area]?.[postcode]??[];
  const labels=new Map(homes.map(([n,street,id])=>[id,n+' '+street+', '+postcode]));
  let additions: [string,string,string][]|undefined;
  if(area==='W06000023'||area==='W06000013'){
    welshNodes[area]??=JSON.parse((area==='W06000023'
      ? await import('../../../public/powys-nodes.json')
      : await import('../../../public/bridgend-nodes.json')).default.buildings);
    additions=welshNodes[area]?.[postcode];
  }else if(area==='S12000011'){
    eastNodes??=JSON.parse((await import('../../../public/east-renfrewshire-nodes.json')).default.buildings);
    additions=eastNodes?.[postcode];
  }else if(['S12000006','S12000010','S12000028','S12000047'].includes(area)){
    scottishNodes??=JSON.parse((await import('../../../public/scottish-address-nodes.json')).default.buildings);
    additions=scottishNodes?.[area]?.[postcode];
  }
  for(const [n,street,id] of additions??[]){
    if(!labels.has(id))labels.set(id,n+' '+street+', '+postcode);
  }
  directoryLabels??=JSON.parse((await import('../../../public/map-postcode-labels.json')).default.buildings);
  for(const [n,street,id] of directoryLabels?.[area]?.[postcode]??[]){
    if(!labels.has(id))labels.set(id,n+' '+street+', '+postcode);
  }
  return labels;
}
async function mapLabels(area:LabelledMap,postcode:string){
  if(!mapBuildings[area]){
    const layer=await labelledSources[area]();
    mapBuildings[area]=JSON.parse(layer.default.buildings);
  }
  const homes=mapBuildings[area]?.[postcode]??[];
  return new Map(homes.map(([n,street,id])=>[id,n+' '+street+', '+postcode]));
}
let postcodeConflicts:Set<string>|undefined;
const byArea:Partial<Record<NumberedArea,Record<string,[string,string,string][]>>>={};
async function numberedHomes(code:NumberedArea,postcode:string):Promise<BinAddress[]>{
  if(!byArea[code]){
    const source=await buildingSources[code]();
    const data:Record<string,[string,string,string][]>=JSON.parse(source.default.buildings);
    // ONSUD corroborated by neighbours on the same street. Only update the
    // existing label, never transfer a calendar to another property.
    const changes:Record<string,string[][]>=(await import('../../../public/numbered-postcodes.json')).default;
    for (const [from,to,id] of changes[code]??[]) {
      const original=data[from]?.find(row=>row[2]===id);
      if (!original || !data[to] || data[to].some(([n,,ref])=>n===original[0] || ref===id)) continue;
      data[from]=data[from].filter(row=>row!==original);
      data[to].push(original);
      data[to].sort((a,b)=>Number(a[0])-Number(b[0]));
    }
    postcodeConflicts ??= new Set((await import('../../../public/numbered-review.json')).default);
    byArea[code]=data;
  }
  const buildings=byArea[code];
  if(!buildings||!Object.hasOwn(buildings,postcode))return [];
  return buildings[postcode].map(([number,street,id])=>({
    ...(postcodeConflicts?.has(id) ? {postcodeConflict:true} : {}),
    display:number+' '+street+', '+postcode,postcode,uprn:'pm-'+id,
  }));
}

// OS Open UPRN, Dec 2026. ONS LAD26 boundaries. See POWYS_MAP.md.
// No postcode membership is inferred from proximity.
export async function mapPoints(match:PostcodeMatch):Promise<BinAddress[]>{
  const {postcode,latitude,longitude}=match;
  if(!isMapArea(match.gss_code)||latitude==null||longitude==null)return [];
  if(numberedArea(match.gss_code))return numberedHomes(match.gss_code,postcode);
  const {points,directory}=await index(match.gss_code);
  const target=directory?.codes.get(postcode);
  const scale=111200*Math.cos(latitude*Math.PI/180);
  const nearby=[];
  // Build files are ordered by latitude in millionths of a degree.
  const low=(latitude-3000/111200)*1e6;
  let start=0,end=points.length/3;
  while(start<end){
    const mid=Math.floor((start+end)/2);
    if(points[mid*3]<low)start=mid+1;
    else end=mid;
  }
  for(let i=start*3;i<points.length;i+=3){
    const y=points[i],x=points[i+1],id=points[i+2];
    const dy=(y/1e6-latitude)*111200;
    if(dy>3000)break;
    const distance=Math.hypot(dy,(x/1e6-longitude)*scale);
    if(distance>3000)continue;
    const directoryCode=directory?.ids.readUInt16LE(i/3*2);
    nearby.push({distance,y,x,id,
      differentPostcode:!!directoryCode && directoryCode!==target,
      postcodeMatch:target!==undefined && directoryCode===target});
  }
  const extra=target && hasMapLabels(match.gss_code)?await postcodeLabels(match.gss_code,postcode):null;
  const labels=hasMapLabels(match.gss_code)?await mapLabels(match.gss_code,postcode):null;
  // Preserve the nearest pins even when no building has an address.
  // An isolated postcode tag beyond that set can be wrong (Welshpool).
  // Extend only a listed street, with two other same-postcode labels
  // within 100m. This is a consistency check, not proof of membership.
  const ordered=nearby.sort((a,b)=>a.distance-b.distance);
  const included=ordered.slice(0,250);
  if(labels?.size && ordered.length>250){
    const named=ordered.flatMap((point,rank)=>{
      const label=labels.get(String(point.id));
      return label?[{point,rank,street:label.slice(label.indexOf(' ')+1)}]:[];
    });
    const streets=new Set(named.filter(h=>h.rank<250).map(h=>h.street));
    for(const {point,rank,street} of named){
      if(rank<250)continue;
      // Retain the existing postcode directory alongside the nearest pins.
      if(isAddressMap(match.gss_code)){included.push(point);continue;}
      if(!streets.has(street))continue;
      const neighbours=named.filter(h=>h.point!==point && h.street===street &&
        Math.hypot((h.point.y-point.y)*111200,(h.point.x-point.x)*scale)<=100*1e6);
      if(neighbours.length>=2)included.push(point);
    }
  }
  // Preserve the established offer order, including manual reference
  // selection. A postcode can span more than the nearest 250 points.
  if(target && ordered.length>250){
    const existing=new Set(included.map(p=>p.id));
    for(const p of ordered.slice(250)){
      if(p.postcodeMatch && !existing.has(p.id) && !labels?.has(String(p.id)))included.push(p);
    }
  }
  const offers:BinAddress[]=included
    .map(({y,x,id,postcodeMatch,differentPostcode})=>({
      ...(differentPostcode?{postcodeConflict:true}:{}),
      postcode,uprn:'pm-'+id,display:labels?.get(String(id))??(postcodeMatch?extra?.get(String(id)):undefined)??'Selected property near '+postcode,
      point:{...(postcodeMatch?{postcodeMatch:true}:{}),lat:y/1e6,lng:x/1e6,centreLat:latitude,centreLng:longitude},
    }));
  // A rural postcode can extend well beyond its centre. Keep the old offer
  // order and the radius for neighbours. A directory match alone can add
  // a selectable point, never an uncorroborated street label or a schedule.
  if(target && directory){
    const existing=new Set(included.map(p=>p.id));
    for(let row=directory.first[target];row;row=directory.next[row-1]){
      const i=(row-1)*3;
      const id=points[i+2];
      if(existing.has(id))continue;
      const lat=points[i]/1e6,lng=points[i+1]/1e6;
      const distant=Math.hypot((lat-latitude)*111200,(lng-longitude)*scale)>3000;
      offers.push({postcode,uprn:'pm-'+id,display:'Selected property near '+postcode,
        point:{postcodeMatch:true,...(distant?{distant:true}:{}),lat,lng,centreLat:latitude,centreLng:longitude}});
      existing.add(id);
    }
  }
  return offers;
}
