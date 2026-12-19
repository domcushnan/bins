import type {Option} from './printed-options';
import type {BinCollection} from '../types';

// https://www.rutland.gov.uk/sites/default/files/2026-04/collection_calendar_2026_to_2027_v1.pdf
// https://www.rutland.gov.uk/sites/default/files/2026-04/farms_and_lodges_collection_calendar_2026_to_2027_v1.pdf
// Monday to Friday in the printed main calendar. Farms and lodges invert
// each colour. The March page ends on Wednesday. No extrapolation.
// https://www.rutland.gov.uk/bins-waste-recycling/christmas-waste
// The Christmas rows below already include all 15 changes for both routes.
const weeks=[
  'G 1214 1215 1216 1217 1218',
  'B 1219 1221 1222 1223 1224',
  'G 1229 1230 1231 0102 0104',
  'B 0105 0106 0107 0108 0109',
  'G 0111 0112 0113 0114 0115',
  'B 0118 0119 0120 0121 0122',
  'G 0125 0126 0127 0128 0129',
  'B 0201 0202 0203 0204 0205',
  'G 0208 0209 0210 0211 0212',
  'B 0215 0216 0217 0218 0219',
  'G 0222 0223 0224 0225 0226',
  'B 0301 0302 0303 0304 0305',
  'G 0308 0309 0310 0311 0312',
  'B 0315 0316 0317 0318 0319',
  'G 0322 0323 0324 0325 0326',
  'B 0329 0330 0331',
].map(row=>row.split(' '));

// scripts/rutland-exton.py and public/rutland-method.txt.
// Village evidence suggests a round, never a property assignment.
const exton=new Set('LE158AJ LE158AL LE158AP LE158AS LE158AT LE158BB LE158BQ LE158BZ LE158GA'.split(' '));

export function rutlandOptions(postcode:string,today:string){
  if(today<'2026-12-14'||today>'2027-03-31')return [];
  const result:Option[]=[];
  const pc=postcode.toUpperCase().replace(/\s/g,'');
  for(const [round,name] of ['Main round','Farms and lodges'].entries()){
    for(const [i,weekday] of ['Monday','Tuesday','Wednesday','Thursday','Friday'].entries()){
      const collections:BinCollection[]=[];
      let previous:{date:string;colour:string}|undefined;
      for(const week of weeks){
        const cell=week[i+1];
        if(!cell)continue;
        const date=(cell.startsWith('12')?'2026':'2027')+'-'+cell.slice(0,2)+'-'+cell.slice(2);
        const black=(week[0]==='B')===(round===0);
        if(date<today){
          previous={date,colour:black?'black':'grey'};
          continue;
        }
        const dateSource=date>='2026-12-19' && date<='2027-01-09'?'holiday':'calendar';
        collections.push(
          {date,dateSource,bin_type:black?'general':'recycling',colour:black?'black':'grey',frequency:'fortnightly'},
          {date,dateSource,bin_type:'food',colour:'unknown',frequency:'weekly'},
        );
      }
      if(!collections.length)continue;
      // Preserve saved selections. Main round was parity 0 (black on 7 December).
      const uprn=['E06000017',pc,i,round,'food'].join('-');
      const display=name+' · '+weekday;
      const suggestion=exton.has(pc) && round===0 && i===0 ? {suggestedWeekday:'Monday' as const} : {};
      const rutlandRound={weekday,previous,next:{date:collections[0].date,colour:collections[0].colour}};
      result.push({choice:{postcode,uprn,display,...suggestion,rutlandRound},address:display,collections});
    }
  }
  // Green lines on BOTH printed calendars exclude 1–12 February.
  // Earlier winter service is uncertain (Exton newsletter vs January PDF).
  // Only show the resident's own confirmed pairing after the winter gap.
  const extras=result.flatMap(row=>['grey','black'].flatMap(colour=>{
    const collections:BinCollection[]=[];
    for(const c of row.collections){
      collections.push(c);
      if(c.date>='2027-02-15' && c.colour===colour){
        collections.push({date:c.date,bin_type:'garden',colour:'green',frequency:'fortnightly',dateSource:'estimate'});
      }
    }
    const display=row.address+' · Green with '+colour;
    return [{choice:{postcode,uprn:row.choice.uprn+'/green-'+colour,display},address:display,collections}];
  }));
  // A resident can use the shared food dates without guessing a rotation.
  // Require agreement of the two printed calendars, including holiday moves.
  const food=result.flatMap(row=>{
    if(!row.choice.rutlandRound || !row.choice.uprn.endsWith('-0-food'))return [];
    const other=result.find(r=>r.choice.uprn===row.choice.uprn.replace('-0-food','-1-food'));
    if(!other)return [];
    const collections=row.collections.filter(c=>c.bin_type==='food');
    const second=other.collections.filter(c=>c.bin_type==='food');
    if(!collections.length || collections.length!==second.length ||
      collections.some((c,i)=>c.date!==second[i].date || c.dateSource!==second[i].dateSource))return [];
    const display='Food only · '+row.choice.rutlandRound.weekday;
    const uprn=row.choice.uprn.replace('-0-food','-food-only');
    return [{choice:{postcode,uprn,display},address:display,collections}];
  });
  return [...result,...extras,...food];
}
