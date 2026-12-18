import type { BinAdapter } from './base';
import type { BinAddress, BinCollection } from '../types';
import { londonDateKey } from '../collection-time';

// https://maps.brentwood.gov.uk/mapstore/#/context/BBC1
// https://www.brentwood.gov.uk/collection-day (December 2026 – March 2027)
// Both routes for each weekday show the same core visits. The coloured sack,
// garden and glass columns vary, so do not infer their individual weeks.
const days = {
  MONDAY: '1221 1230 0106 0112 0118 0125 0201 0208 0215 0222 0301 0308 0315 0322 0329',
  TUESDAY: '1222 1231 0107 0113 0119 0126 0202 0209 0216 0223 0302 0309 0316 0323 0330',
  WEDNESDAY: '1223 0102 0108 0114 0120 0127 0203 0210 0217 0224 0303 0310 0317 0324 0331',
  THURSDAY: '1224 0104 0109 0115 0121 0128 0204 0211 0218 0225 0304 0311 0318 0325',
  FRIDAY: '1218 1229 0105 0111 0116 0122 0129 0205 0212 0219 0226 0305 0312 0319 0326',
  SATURDAY: '1219 1228 0102 0109 0116 0123 0130 0206 0213 0220 0227 0306 0313 0320 0327',
};
const routes=new Map<string,[keyof typeof days,string]>([
  ['1658',['MONDAY','1']],['1666',['MONDAY','5']],
  ['1661',['TUESDAY','6']],['1667',['TUESDAY','7']],
  ['1665',['WEDNESDAY','3']],['1657',['WEDNESDAY','11']],
  ['1663',['THURSDAY','10']],['1668',['THURSDAY','9']],
  ['1660',['FRIDAY','4']],['1662',['FRIDAY','8']],
  ['1664',['SATURDAY','2A']],['1659',['SATURDAY','2B']],
]);
type Point={address:BinAddress,x:number,y:number};
type Feature={properties:Record<string,unknown>};
async function query(path:string,params:Record<string,string>):Promise<Feature[]>{
  const url=new URL(path,'https://maps.brentwood.gov.uk/geoserver/');
  url.search=new URLSearchParams(params).toString();
  const response=await fetch(url,{signal:AbortSignal.timeout(12000),redirect:'error'});
  if(!response.ok) throw Error('Brentwood map HTTP '+response.status);
  const data=await response.json();
  if(!Array.isArray(data.features)) throw Error('Brentwood map unavailable');
  return data.features;
}

const cache=new Map<string,{points:Point[],until:number}>();
async function points(pc:string){
  const postcode=pc.trim().toUpperCase().replace(/\s+/g,' ');
  const hit=cache.get(postcode);
  if(hit && hit.until>Date.now()) return hit.points;
  if(!/^[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}$/.test(postcode)) return [];
  const features=await query('BrentwoodAddresses/wfs',{
    service:'WFS',version:'1.1.0',request:'GetFeature',outputFormat:'application/json',
    maxFeatures:'50',typeName:'LLPG',sortBy:'address',srsName:'EPSG:4326',maxZoomlevel:'15',
    cql_filter:postcode.split(' ').map(part=>"(address ILIKE '%"+part+"%')").join(' AND '),
  });
  const result:Point[]=[];
  for(const {properties:p} of features){
    if(String(p.POSTCODE).toUpperCase().replace(/\s/g,'')!==postcode.replace(' ','')) continue;
    const uprn=String(p.UPRN),display=String(p.address??'').trim();
    const x=Number(p.MAP_X),y=Number(p.MAP_Y);
    if(!/^\d{1,12}$/.test(uprn)||!display||!(x>0 && y>0)||result.some(o=>o.address.uprn===uprn)) continue;
    result.push({address:{postcode,uprn,display},x,y});
  }
  if(result.length){
    if(cache.size>=64)cache.delete(cache.keys().next().value!);
    cache.set(postcode,{points:result,until:Date.now()+3600000});
  }
  return result;
}

export function brentwoodDates(features:Feature[],uprn:string,now=new Date()):BinCollection[]{
  const matches=features.filter(f=>String(f.properties.uprn)===uprn);
  if(matches.length!==1)return [];
  const p=matches[0].properties;
  const id=String(p.calendar).match(/^https?:\/\/www\.brentwood\.gov\.uk\/media\/(\d+)\/?$/)?.[1];
  const route=id && routes.get(id);
  const today=londonDateKey(now);
  if(!route || route[0]!==p.residual_day || today<'2026-12-18')return [];
  const [day,number]=route;
  const rows:BinCollection[]=[];
  for(const key of days[day].split(' ')){
    const date=(key.startsWith('12')?'2026':'2027')+'-'+key.slice(0,2)+'-'+key.slice(2);
    if(date<today)continue;
    for(const bin_type of ['general','food','recycling'] as const)
      rows.push({date,bin_type,colour:'unknown',frequency:'weekly',dateSource:'calendar',notes:'Route '+number});
  }
  return rows;
}

export const brentwoodAdapter:BinAdapter={
  async lookupAddresses(pc){return (await points(pc)).map(p=>p.address);},
  async getCollections({postcode,uprn}){
    const point=(await points(postcode)).find(p=>p.address.uprn===uprn);
    if(!point)return [];
    const {x,y}=point,half=5.51828;
    const layer='geodata:Recycling and Waste';
    const features=await query('wms',{
      service:'WMS',version:'1.1.1',request:'GetFeatureInfo',exceptions:'application/json',
      layers:layer,query_layers:layer,x:'51',y:'51',height:'101',width:'101',srs:'EPSG:27700',
      bbox:[x-half,y-half,x+half,y+half].join(','),feature_count:'10',
      info_format:'application/json',ENV:'mapstore_language:en',
    });
    return brentwoodDates(features,uprn);
  },
};
