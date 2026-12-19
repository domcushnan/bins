import {thursdayDispute} from './edinburgh-thursdays';
import {daysBetween,formatCollectionDate} from './collection-time';
import type {BinCollection} from './types';

// The feed can end a weekly service before the rest of the household's
// calendar. Do not interpret absence on later dates as a cancellation.
export function serviceHorizon(code:string,visits:BinCollection[],today:string){
  if(code==='S12000006'){
    const last=visits.filter(v=>v.date>=today && v.dateSource==='council').map(v=>v.date).sort().at(-1);
    return last?'UK Bin Day lists collections through '+formatCollectionDate(last)+'. Check again for later dates.':null;
  }
  const powys=code==='W06000023';
  if(!powys && code!=='E08000025' && code!=='E08000028')return null;
  const last=new Map<string,string>();
  for(const v of visits){
    if(v.date<today || v.dateSource!=='council')continue;
    if(v.date>(last.get(v.bin_type)??''))last.set(v.bin_type,v.date);
  }
  const food=last.get('food');
  const end=[...last.values()].sort().at(-1);
  if(!food || !end || daysBetween(food,end)<7)return null;
  const both=powys && last.get('recycling')===food;
  return (both?'Food waste and recycling dates':'Food waste dates')+' are listed through '+
    formatCollectionDate(food)+'. Check again for later collections.';
}

// A long list of organic or garden visits can conceal that the main bins
// have only one date each. Compare reported dates, without extending them.
export function binableHorizon(visits:BinCollection[],today:string,code?:string){
  const rows=visits.filter(v=>v.dateSource==='calendar' && v.date>=today);
  const end=rows.map(v=>v.date).sort().at(-1);
  if(!end)return null;
  const limits=[];
  const disputed=code==='S12000036' && rows.some(thursdayDispute);
  for(const type of ['general','recycling'] as const){
    const last=rows.filter(v=>v.bin_type===type).map(v=>v.date).sort().at(-1);
    const name=type==='general'?'General waste':'Recycling';
    if(!last)limits.push(name+(disputed?' dates are unconfirmed.':' dates are missing.'));
    else if(daysBetween(last,end)>=7)limits.push(name+' dates end on '+formatCollectionDate(last)+'.');
  }
  // Chichester can list just one weekly food visit and an additional
  // week of other services. Do not manufacture the next caddy date.
  if(code==='E07000086'||code==='E07000225'||(code==='E06000060' && today<='2027-01-22')){
    const food=rows.filter(v=>v.bin_type==='food').map(v=>v.date).sort().at(-1);
    if(!food)limits.push('Food waste dates are missing.');
    else if(daysBetween(food,end)>=7)limits.push('Food waste dates are listed through '+formatCollectionDate(food)+'.');
  }
  return limits.length?limits.join(' ')+' Check again for more dates.':null;
}
