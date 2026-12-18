import {createHash} from 'node:crypto';
import openHomes from '../../../../public/newry-open.json';
import { londonDateKey } from '../collection-time';
import type { BinCollection } from '../types';
import type { BinAdapter } from './base';

// Printed dates, 18 Dec 2026 onward, from https://www.newrymournedown.org
// plus each path below. MMDD strings include the holiday moves in each PDF.
type Grid = {label:string,day:string,brown:'black'|'blue',digest:string,black:string,blue:string};
export const calendars:ReadonlyMap<string,Grid> = new Map([
  ['/bin-collections/MON-Z1.pdf', {
    label:'MON Z1',day:'Monday',brown:'black',
    digest:'8c1e31eab529faa4b4816480a494b2f0e6b91c5f98ba2b42fd00937c0fe6cf48',
    black:'1221 0104 0118 0201 0215 0301 0315 0329 0412',blue:'1228 0111 0125 0208 0222 0308 0322 0405 0419',
  }],
  ['/bin-collections/WED-Z1.pdf', {
    label:'WED Z1',day:'Wednesday',brown:'black',
    digest:'1d6b43d2d50332e7e0fd03bdf84d782b080f2c2d9d61458436bb3774d15987eb',
    black:'1223 0106 0120 0203 0217 0303 0317 0331 0414',blue:'1230 0113 0127 0210 0224 0310 0324 0407 0421',
  }],
  ['/bin-collections/WED-Z2.pdf', {
    label:'WED Z2',day:'Wednesday',brown:'blue',
    digest:'1b06e1e5c29f0a279e29e0c4307ad0f9eadbbe2e51128d50ea41779140b47c23',
    black:'1223 0106 0120 0203 0217 0303 0317 0331 0414',blue:'1230 0113 0127 0210 0224 0310 0324 0407 0421',
  }],
  ['/bin-collections/THU-Z1.pdf', {
    label:'THURS Z1',day:'Thursday',brown:'black',
    digest:'28e82b15cd420b66171ca3ee9851f630550a904c9949666afaec34823a79758a',
    black:'1224 0107 0121 0204 0218 0304 0318 0401 0415',blue:'1231 0114 0128 0211 0225 0311 0325 0408 0422',
  }],
  ['/bin-collections/FRI-V1.pdf', {
    label:'FRI V1',day:'Friday',brown:'black',
    digest:'1dfd75fac0acc1dec2c205e2176b4d3f2086498c5d507021b7ea5927bf884a69',
    black:'1219 0108 0122 0205 0219 0305 0319 0402 0416',blue:'1218 0102 0115 0129 0212 0226 0312 0326 0409 0423',
  }],
  ['/bin-collections/FRI-Z1.pdf', {
    label:'FRI Z1',day:'Friday',brown:'black',
    digest:'72fb66d963671e994fcbbc8994cef52fbb24c00ec10ae074aec5809018ff82ce',
    black:'1228 0108 0122 0205 0219 0305 0319 0402 0416',blue:'1218 0104 0115 0129 0212 0226 0312 0326 0409 0423',
  }],
  ['/bin-collections/FRI-Z2.pdf', {
    label:'FRI Z2',day:'Friday',brown:'blue',
    digest:'b1b656f647dec502874ec3cdca1a19f24f97adb15f8b45da1177b8b2eb3fd3e5',
    black:'1228 0108 0122 0205 0219 0305 0319 0402 0416',blue:'1218 0104 0115 0129 0212 0226 0312 0326 0409 0423',
  }],
]);

export function newryDates(path:string,digest:string,now=new Date()) {
  const grid=calendars.get(path);
  if (!grid || grid.digest!==digest) return [];
  const today=londonDateKey(now);
  const visits:BinCollection[]=[];
  for (const colour of ['black','blue'] as const) {
    for (const key of grid[colour].split(' ')) {
      const date=(key.startsWith('12')?'2026':'2027')+'-'+key.slice(0,2)+'-'+key.slice(2);
      if (date<today) continue;
      const common={date,frequency:'unknown',dateSource:'calendar'} as const;
      visits.push({...common,colour,bin_type:colour==='black'?'general':'recycling'});
      if (grid.brown===colour) visits.push({...common,bin_type:'garden',colour:'brown',
        notes:'Brown bin (food and garden waste)'});
    }
  }
  return visits.sort((a,b)=>a.date.localeCompare(b.date));
}

export function newryOptions(postcode:string,now=new Date()){
  const pc=postcode.toUpperCase().replace(/\s/g,'');
  if(!/^BT\d{3}[A-Z]{2}$/.test(pc)) return [];
  const printed=Array.from(calendars).flatMap(([path,grid])=>{
    const collections=newryDates(path,grid.digest,now);
    if(!collections.length) return [];
    const display=grid.label+' · '+grid.day+' · Brown with '+grid.brown;
    const uprn='nm27-'+pc+'-'+path.split('/').pop()!.slice(0,-4);
    return [{choice:{display,postcode,uprn},collections}];
  });
  // Each of these 59 numbered OSM labels matched one distinct council option
  // linking THU-Z1 on 18 Dec. No rule for other homes or the entire postcode.
  if(pc!=='BT358XB')return printed;
  const path='/bin-collections/THU-Z1.pdf';
  const collections=newryDates(path,'28e82b15cd420b66171ca3ee9851f630550a904c9949666afaec34823a79758a',now);
  if(!collections.length)return printed;
  const homes=openHomes['BT35 8XB'].map(name=>{
    const key=createHash('sha256').update(pc+'/'+name).digest('hex').slice(0,24);
    return {choice:{postcode,display:name+', BT35 8XB',uprn:'nm27-home-'+key},collections};
  }).sort((a,b)=>a.choice.display.localeCompare(b.choice.display,'en-GB',{numeric:true}));
  return [...homes,...printed];
}

export const newryPrintedAdapter:BinAdapter={
  async lookupAddresses(pc){return newryOptions(pc).map(row=>row.choice);},
  async lookupSelection(pc,id){
    const match=newryOptions(pc).find(row=>row.choice.uprn===id);
    return match?{address:match.choice.display,collections:match.collections}:null;
  },
  async getCollections({postcode,uprn}){
    return newryOptions(postcode).find(row=>row.choice.uprn===uprn)?.collections??[];
  },
};
