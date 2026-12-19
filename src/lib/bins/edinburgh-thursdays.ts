import type {BinCollection} from './types';

// Whole streets in the council directory. The Thursday codes do not
// establish an individual service. Only check dates the provider sent.
// https://www.edinburgh.gov.uk/directory-record/1719163/briggers-brae
// https://www.edinburgh.gov.uk/directory-record/1721578/north-bughtlin-gate
// https://www.edinburgh.gov.uk/directory-record/1721783/pavilion-crescent
const streets=new Map<string,Code>([
  ['briggers brae','Thu_1'],['north bughtlin gate','Thu_2'],['pavilion crescent','Thu_2'],
]);
const calendars={
  Thu_1:{general:'2026-12-24',recycling:'2026-12-31',url:'https://www.edinburgh.gov.uk/downloads/file/30263/thursday-1-kerbside-calendar'},
  Thu_2:{general:'2026-12-31',recycling:'2026-12-24',url:'https://www.edinburgh.gov.uk/downloads/file/30265/thursday-2-kerbside-calendar'},
};
type Code=keyof typeof calendars;
const warning=(code:Code)=>'Bin type disputed · '+code;
// A community cross-check only. Never attribute this street mapping to the council.
const liberton=new Set(['alnwickhill crescent','blackford glen road']);
const communityWarning=warning('Thu_2')+' · Liberton';
export function checkThursdays(street:string,rows:BinCollection[]):BinCollection[]{
  const name=street.trim().toLowerCase().replace(/\s+/g,' ');
  const community=liberton.has(name);
  const code=community?'Thu_2':streets.get(name);
  if(!code)return rows;
  const guide=calendars[code];
  return rows.map(row=>{
    if(row.dateSource!=='calendar')return row;
    if((row.bin_type==='general' && row.date===guide.recycling) ||
       (row.bin_type==='recycling' && row.date===guide.general)){
      return {date:row.date,bin_type:'other',notes:community?communityWarning:warning(code),dateSource:'calendar',colour:'unknown',frequency:'unknown'};
    }
    return row;
  });
}

export function thursdayDispute(row:BinCollection){
  if(row.bin_type!=='other'||row.dateSource!=='calendar')return;
  const community=row.notes===communityWarning;
  const code=community?'Thu_2':([ 'Thu_1','Thu_2' ] as const).find(k=>row.notes===warning(k));
  if(!code)return;
  const guide=calendars[code];
  if(row.date!==guide.general && row.date!==guide.recycling)return;
  const general=row.date===guide.general;
  return {date:row.date,code,community,url:community?'https://libertonassociation.co.uk/amenities/bin-days/':guide.url,
    comparison:general?'General waste':'Recycling and glass',
    provider:general?'Recycling':'General waste'};
}
