import type {BinCollection} from './types';

// https://www.sholland.gov.uk/article/30463/Your-collection-schedule
// Compare the moved black bin with the first January blue bin. Only the
// Friday paper/caddy move is dated explicitly in the council's notice.
// The dates in between the anchors otherwise follow the four-week cycle.
const rounds=[
  {black:'2026-12-19',blue:'2027-01-11',paper:'2026-12-28',nextBlack:'2027-01-04'},
  {black:'2026-12-21',blue:'2027-01-12',paper:'2026-12-29',nextBlack:'2027-01-05'},
  {black:'2026-12-22',blue:'2027-01-13',paper:'2026-12-30',nextBlack:'2027-01-06'},
  {black:'2026-12-23',blue:'2027-01-14',paper:'2026-12-31',nextBlack:'2027-01-07'},
  {black:'2026-12-24',blue:'2027-01-15',paper:'2027-01-02',nextBlack:'2027-01-08'},
];

export function southHollandRound(events:BinCollection[]){
  const direct=events.filter(e=>e.dateSource==='council' && e.bin_type!=='garden');
  // A refreshed PE11 result also listed the intervening January refuse
  // date. Accept only that precise extra service on the matching weekday.
  if(direct.length!==2 && direct.length!==3)return;
  return rounds.find(r=>direct.some(e=>e.date===r.black && e.bin_type==='general') &&
    direct.some(e=>e.date===r.blue && e.bin_type==='recycling') &&
    (direct.length===2 || direct.some(e=>e.date===r.nextBlack && e.bin_type==='general')));
}

export function southHollandVisits(events:BinCollection[]){
  const round=southHollandRound(events);
  if(!round)return events;
  const labelled=events.map(e=>{
    if(e.bin_type==='general')return {...e,colour:'black',notes:'Black bin · General waste'};
    if(e.bin_type==='recycling')return {...e,colour:'blue',notes:'Blue lid · Mixed recycling'};
    return e;
  });
  if(round.paper==='2027-01-02'){
    const move={date:round.paper,dateSource:'holiday',frequency:'unknown'} as const;
    labelled.push({...move,bin_type:'recycling',colour:'purple',notes:'Purple lid · Paper and card'},
      {...move,bin_type:'food',colour:'orange',notes:'Orange-lidded food caddy'});
  }
  return labelled;
}

// Estimates stay outside saved and exported calendars.
export function southHollandGaps(events:BinCollection[],today:string){
  const round=southHollandRound(events);
  if(!round)return [];
  return [
    {date:round.paper,label:'Purple lid · Paper and card'},
    {date:round.nextBlack,label:'Black bin · General waste'},
  ].filter(gap=>gap.date>=today && gap.date!=='2027-01-02' &&
    !events.some(e=>e.date===gap.date && e.bin_type!=='garden'));
}
