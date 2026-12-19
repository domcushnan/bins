import {blackpoolGardenPause} from './blackpool-garden';
import {gatesheadVisits} from './gateshead-holidays';
import {stocktonCaddyDates,stocktonDate} from './stockton-holidays';
import {MapHandoff,MapPause} from './map-handoff';
import {bostonEvent,bostonVisits} from './boston-holidays';
import {midSussexGardenPause} from '@/lib/bins/festive-shifts';
import {createHash,createHmac,randomBytes} from 'node:crypto';
import {exeterGardenPause} from './exeter-garden';
// Public schedule API only. Never request an address list from UK Bin Day.
// https://ukbinday.co.uk/api-docs
import {isAddressMap,type AddressMap,requiresStreet,numberedArea,type NumberedArea} from '@/lib/bins/map-codes';
import {fulhamDate} from './fulham-holidays';
import {southHollandVisits} from './south-holland';
import {towerVisit} from './tower-christmas';
import {bolsoverVisits} from './bolsover';
import {warringtonFood} from './warrington-food';
import {castleGardenOpen} from './castle-garden';
import {matchRossendale} from './adapters/rossendale';
import {matchKirkleesCalendar} from './adapters/kirklees';
import type {MapArea} from './map-areas';
import {z} from 'zod';
import {collectionDateKey,londonDateKey,daysBetween} from './collection-time';
import type {BinCollection,BinSchedule} from './types';
import {checkRateLimit} from './rate-limit';


// Exeter's public checker, reviewed on 18 and 19 December respectively.
// Only correct a paused garden label when refuse and recycling also agree.
const exeterCaddyChecks=new Map<string,Record<string,string>>([
  ['4ec6f21682e468b2bdf5c6fdbdf7231bdda1932f6f3fb7b6827082970505b0f0',{'2026-12-23':'2027-01-02'}],
  ['6afca40f51b6472ebe9c9b9dfb58f4c0dd31f3d82114149fd38f83062aac22eb',{'2026-12-29':'2027-01-05'}],
]);

const response=z.object({
  council:z.string(),uprn:z.string(),deeplink:z.null().optional(),
  cached:z.boolean().optional(),cached_at:z.string().nullish(),
  dates:z.array(z.object({date:z.string(),type:z.object({label:z.string()})})).max(500),
});

// https://www.south-ayrshire.gov.uk/article/26037/
// Apply only to the two closed Fridays. A caddy has a presentation
// deadline on Saturday but can be collected on either weekend day.
function southAyrshireDate(date:string,service:string){
  const christmas=date==='2026-12-25';
  if(!christmas && date!=='2027-01-01')return date;
  switch(service.trim().toLowerCase()){
    case 'brown bin':return christmas?'2026-12-24':'2026-12-31';
    case 'food waste caddy':
    case 'green/green lidded bin':return christmas?'2026-12-26':'2027-01-02';
    case 'purple lidded bin':
    case 'blue/blue lidded bin':
    case 'grey bin':return christmas?'2026-12-27':'2027-01-03';
    default:return date; // Unknown services are rejected by the service parser.
  }
}

// Colours are council-specific. In particular a grey bin is paper in
// South Ayrshire but residual waste in East Renfrewshire.
type ProviderArea=import('./weekday-codes').WeekdayCode|MapArea|'E09000017'|'E08000009';
// Remind only on a published visit. No extrapolation or extra reminder
// where the calendar already has a separate food service.
// https://www.bridgend.gov.uk/residents/recycling-and-waste/recycling-collections/
// https://www.sholland.gov.uk/article/31081/New-waste-and-recycling-collections-to-begin-across-South-Holland
// https://www.stockton.gov.uk/what-can-I-recycle
// https://swale.gov.uk/bins-littering-and-the-environment/bins/guidance-on-putting-your-bins-out
const foodReminder:Partial<Record<ProviderArea,{includeRefuse:boolean,label:string}>>={
  E07000140:{includeRefuse:true,label:'Orange-lidded food caddy (reminder)'},
  E07000113:{includeRefuse:true,label:'Food waste (council guidance)'},
  E06000004:{includeRefuse:false,label:'Food caddy (reminder)'},
  W06000013:{includeRefuse:false,label:'Food caddy (kerbside reminder)'},
};

const jointWaste:Record<string,[BinCollection['bin_type'],string,string]>={
  'food waste':['food','unknown','Food waste'],
  recycling:['recycling','unknown','Recycling'],
  rubbish:['general','unknown','Rubbish'],
  'batteries/small electricals/textiles':['other','unknown','Batteries, small electricals and textiles'],
};
const namedServices:Record<import('./weekday-codes').WeekdayCode|NumberedArea|AddressMap|'E07000033'|'E09000017'|'S12000028'|'S12000011'|'S12000047'|'E07000134'|'E08000028'|'E08000009',Record<string,[BinCollection['bin_type'],string,string]>>={
  E07000033:{
    'burgundy bin':['recycling','burgundy','Burgundy recycling bin'],
    'black bin':['general','black','Black rubbish bin'],
    'green bin':['garden','green','Green garden bin'],
    'brown bin':['food','brown','Food waste caddy'],
  },
  E09000030:{
    'general waste':['general','unknown','General waste'],
    'food/garden waste':['other','unknown','Food/garden waste'],
    'recycling':['recycling','unknown','Recycling'],
  },
  E07000122:{
    'brown collection':['recycling','brown','Brown recycling'],
    'blue collection':['recycling','blue','Paper and cardboard'],
    'grey collection':['general','grey','General waste'],
    'food waste collection':['food','unknown','Food waste'],
    'green collection':['garden','green','Garden waste'],
  },
  W06000014:{
    'food':['food','unknown','Food waste'],
    'recycling':['recycling','unknown','Recycling'],
    'trash':['general','unknown','Black bags'],
  },
  E09000023:{
    'refuse':['general','black','Refuse'],
    'garden waste':['garden','unknown','Garden waste'],
    'food waste':['food','unknown','Food waste'],
    'recycling':['recycling','unknown','Recycling'],
  },
  E09000019:{
    'non-recyclable rubbish':['general','unknown','General waste'],
    'mixed recycling':['recycling','unknown','Mixed recycling'],
  },
  E09000017:{
    'dry mixed recycling':['recycling','unknown','Recycling'],
    'food waste':['food','unknown','Food waste'],
    'garden waste':['garden','unknown','Garden waste'],
    'household waste':['general','unknown','Household waste'],
  },
  E07000171:{
    'blue recycling bin':['recycling','blue','Blue recycling bin'],
    'green household waste bin':['general','green','Green household waste bin'],
    'black glass recycling bin':['glass','black','Black glass recycling bin'],
  },
  E09000013:{
    recycling:['recycling','unknown','Recycling'],
    waste:['general','unknown','General waste'],
  },
  E07000193:{
    'grey bin':['general','grey','Grey bin'],
    'weekly food waste':['food','green','Food waste'],
    'blue bag':['recycling','blue','Blue bag'],
    'blue bin':['recycling','blue','Blue bin'],
    'brown bin':['garden','brown','Brown bin (subscribers)'],
  },
  E06000004:{
    'food waste':['food','grey','Food waste'],
    'recycling':['recycling','unknown','Recycling'],
    'waste':['general','green','General waste'],
  },
  E07000221:{
    'garden waste':['garden','green','Garden waste (permit holders)'],
    'food waste':['food','unknown','Food waste'],
    'recycling':['recycling','unknown','Recycling'],
    'refuse':['general','unknown','Refuse'],
  },
  E06000037:{
    'foodwaste':['food','unknown','Food waste'],
    'recycling':['recycling','unknown','Recycling'],
    'rubbish':['general','black','Rubbish'],
  },
  W06000024:{
    'household waste':['general','black','Household waste'],
    'recycling':['recycling','unknown','Recycling'],
    'food waste':['food','unknown','Food waste'],
    'garden waste':['garden','green','Garden waste'],
  },
  W06000004:{
    recycling:['recycling','unknown','Recycling'],
    refuse:['general','unknown','General waste'],
    food:['food','unknown','Food waste'],
    garden:['garden','unknown','Garden waste (subscribers only)'],
  },
  E06000057:{
    'general waste':['general','unknown','General waste'],
    recycling:['recycling','unknown','Recycling'],
  },
  E07000143:{
    'food waste collection service':['food','unknown','Food waste'],
    'refuse collection service':['general','unknown','Refuse'],
    'recycling collection service':['recycling','unknown','Recycling'],
    'garden waste service':['garden','unknown','Garden waste (subscribers)'],
  },
  E07000135:{
    'food waste':['food','unknown','Food waste'],
    refuse:['general','unknown','Refuse'],
    recycling:['recycling','unknown','Recycling'],
  },
  E07000131:{
    'recycling collection (blue-lidded bin)':['recycling','blue','Blue lid · Recycling'],
    'non-recyclable waste bin collection (black bin)':['general','black','Black bin · Non-recyclable waste'],
  },
  E07000088:{
    'recycling waste collection service':['recycling','unknown','Recycling'],
    'domestic waste collection service':['general','unknown','Household waste'],
  },
  E07000089:{
    'food waste collection service':['food','unknown','Food waste'],
    'refuse collection service':['general','unknown','Refuse'],
    'recycling collection service':['recycling','blue','Blue bin · Recycling'],
    'garden waste collection service':['garden','unknown','Garden waste (subscribers)'],
  },
  E07000136:{
    'green refuse bin':['general','green','Green bin · Refuse'],
    'outdoor food waste caddy':['food','unknown','Outdoor food waste caddy'],
    'purple/purple-lidded paper/card bin':['recycling','purple','Purple bin · Paper and card'],
    'blue recycling bin':['recycling','blue','Blue bin · Recycling'],
    'brown garden waste bin':['garden','brown','Brown bin · Garden subscribers'],
  },
  E09000033:{
    'residential rubbish and commercial waste':['general','unknown','Household rubbish'],
    'food recycling collection':['food','unknown','Food recycling'],
    'recycling collection':['recycling','unknown','Recycling'],
  },
  S12000008:{
    'trolley+food':['recycling','unknown','Recycling trolley'],
    'general waste+food (+food only after transition week)':['general','unknown','General waste'],
    'paper/card+food':['recycling','blue','Blue lid · Paper and card'],
    'plastic/cans+food':['recycling','red','Red lid · Plastics and cans'],
    'glass+food':['glass','purple','Purple lid · Glass'],
    'garden waste':['garden','brown','Garden waste (permit holders)'],
  },
  S12000030:{
    'plastic, cans and cartons':['recycling','blue','Blue bin · Plastic, cans and cartons'],
    'non-recyclable waste':['general','grey','Grey bin · Non-recyclable waste'],
    'food and garden':['food','brown','Brown bin · Food and permitted garden waste'],
    'paper & cardboard':['recycling','green','Green bin · Paper and cardboard'],
  },
  E07000069:{
    'recycling (food/garden/pink sack/glass)':['recycling','pink','Blue and pink sacks'],
    'organic and residual (food/garden/non-recyclable (black sack))':['general','black','Black sacks'],
  },
  E08000037:{
    'household waste':['general','unknown','Household waste'],
    recycling:['recycling','unknown','Recycling'],
  },
  W06000018:{
    'food & garden':['food','unknown','Food waste'],
    recycling:['recycling','unknown','Recycling'],
    refuse:['general','unknown','Refuse'],
  },
  E07000107:{
    food:['food','unknown','Food waste'],
    recycling:['recycling','unknown','Recycling'],
    refuse:['general','unknown','Refuse'],
  },
  E08000024:{
    'blue recycling bin':['recycling','blue','Blue bin · Recycling'],
    'household green bin':['general','green','Green bin · Household waste'],
  },
  // https://swale.gov.uk/bins-littering-and-the-environment/bins/guidance-on-putting-your-bins-out
  E07000113:{
    recycling:['recycling','blue','Blue bin · Recycling'],
    refuse:['general','green','Green bin · Refuse'],
  },
  E07000106:{
    general:['general','unknown','General waste'],
    recycling:['recycling','unknown','Recycling'],
    food:['food','unknown','Food waste'],
    garden:['garden','unknown','Garden waste (subscribers)'],
  },
  E07000115:{
    'black domestic waste':['general','black','Black bin · General waste'],
    'green recycling':['recycling','green','Green recycling'],
    'food waste':['food','unknown','Food waste'],
    'brown garden waste':['garden','brown','Brown bin · Garden waste (subscribers)'],
  },
  E08000010:{
    'black bin':['general','black','Black bin · General waste'],
    'brown bin':['recycling','brown','Brown bin · Mixed recycling'],
    'blue bin':['recycling','blue','Blue bin · Paper and card'],
    'green bin':['garden','green','Green bin · Food and garden'],
  },
  E07000125:{
    'general waste':['general','green','General waste'],
    recycling:['recycling','unknown','Recycling'],
  },
  E07000228:{
    'domestic food waste service':['food','unknown','Food waste'],
    'domestic recycling waste collection service':['recycling','unknown','Recycling'],
    'domestic refuse waste collection service':['general','unknown','General waste'],
    'domestic garden waste service':['garden','unknown','Garden waste'],
  },
  E07000214:jointWaste,
  E07000217:{...jointWaste,garden:['garden','unknown','Garden waste']},
  E07000216:{
    'domestic waste':['general','unknown','Domestic waste'],
    'food waste':['food','unknown','Food waste'],
    recycling:['recycling','unknown','Recycling'],
  },
  E07000121:{
    'domestic waste':['general','','Domestic waste'],
    'food waste':['food','','Food waste'],
    'recycling red':['recycling','red','Red recycling'],
    'recycling yellow':['recycling','yellow','Yellow recycling'],
  },
  E08000009:{
    'grey bin':['general','grey','Grey bin (general waste)'],
    'black bin':['recycling','black','Black bin (mixed recycling)'],
    'blue bin':['recycling','blue','Blue bin (paper and card)'],
  },
  E07000134:{
    'blue bag':['recycling','blue','Blue bag'],
    'red box':['recycling','red','Red box'],
    'yellow bag':['recycling','yellow','Yellow bag'],
    'purple bag':['recycling','purple','Purple bag'],
    refuse:['general','black','General waste'],
    'garden waste':['garden','brown','Garden waste'],
    'food waste':['food','unknown','Food waste'],
  },
  E08000028:{
    'food waste (brown)':['food','brown','Brown food waste caddy'],
    'household waste (grey)':['general','grey','Grey bin (household waste)'],
    'recycling (blue)':['recycling','blue','Blue recycling bin or bag'],
    'garden waste (green)':['garden','green','Garden waste (subscribers only)'],
  },
  S12000047:{
    'paper and cardboard / grey bin':['recycling','grey','Grey bin (paper and cardboard)'],
    'food and garden waste / brown bin':['food','brown','Brown bin (food and garden waste)'],
    'landfill / blue bin':['general','blue','Blue bin (landfill)'],
    'cans and plastics / green bin':['recycling','green','Green bin (cans and plastics)'],
  },
  S12000028:{
    'grey bin':['recycling','grey','Grey bin (paper and card)'],
    'green/green lidded bin':['general','green','Green bin (general waste)'],
    'blue/blue lidded bin':['recycling','blue','Blue bin (metals, plastics and cartons)'],
    'purple lidded bin':['glass','purple','Purple lid (glass)'],
    'food waste caddy':['food','unknown','Food waste caddy'],
    'brown bin':['garden','brown','Brown bin (garden waste)'],
  },
  S12000011:{
    grey:['general','grey','Grey bin (general waste)'],
    green:['recycling','green','Green bin (containers)'],
    blue:['recycling','blue','Blue bin (paper and card)'],
    brown:['food','brown','Brown bin (food and eligible garden waste)'],
  },
};

export function mapEvents(body:unknown,id:string,now=new Date(),area:ProviderArea='W06000023',zone?:unknown):BinCollection[]{
  const result=response.safeParse(body);
  if(!result.success || result.data.council!==area || result.data.uprn!==id) return [];
  const today=londonDateKey(now);
  const events:BinCollection[]=[];
  const transitions=area==='S12000008'
    ? result.data.dates.filter(e=>e.type.label.trim().toLowerCase()==='transition week')
    : [];
  const change=transitions[0]?.date;
  if(transitions.length>1 || (change && (collectionDateKey(change)!==change || new Date(change).getUTCDay()!==1)))return [];
  for(const {date:reported,type} of result.data.dates){
    if(collectionDateKey(reported)!==reported)continue;
    // Some upstream records use sentinel dates centuries in the future.
    if(daysBetween(today,reported)>1096)return [];
    // https://www.stratford.gov.uk/waste-recycling/christmas-recycling-and-rubbish-collections.cfm
    if(area==='E07000221' && type.label.trim().toLowerCase()==='garden waste' &&
      reported>='2026-12-28' && reported<'2027-01-09')continue;
    if(area==='E07000228' && type.label.trim().toLowerCase()==='domestic garden waste service' &&
      midSussexGardenPause(reported))continue;
    if(area==='W06000024' && type.label.trim().toLowerCase()==='garden waste' &&
      reported>'2026-11-27' && reported<'2027-03-29')continue;
    // These authorities explicitly move these two Fridays to Sundays.
    // Apply the move before filtering so Saturday still shows Sunday's visit.
    const festive=area==='W06000024'||area==='S12000008'||area==='E08000028'||area==='W06000013'||area==='S12000047';
    // East Renfrewshire publishes presentation days, not guaranteed pickup dates.
    const eastRen=area==='S12000011';
    if(eastRen && type.label.trim().toLowerCase()==='brown' &&
      reported>='2026-12-25' && reported<'2027-01-08')continue;
    const date=area==='E06000004'?stocktonDate(reported):
      area==='E09000013'?fulhamDate(reported):
      area==='S12000028'?southAyrshireDate(reported,type.label):
      area==='E09000030'?towerVisit(reported,type.label,result.data.dates):
      eastRen && reported==='2026-12-25'?'2026-12-26':
      eastRen && reported==='2027-01-01'?'2027-01-02':
      festive && reported==='2026-12-25'?'2026-12-27':
      festive && reported==='2027-01-01'?'2027-01-03':reported;
    if(!date)continue;
    const dateSource=date===reported?'council':'holiday';
    // Retain a round's earlier refuse evidence only while the
    // replacement paper visit is pending. Never return a past visit.
    const hollandAnchor=area==='E07000140' && today<='2027-01-02' &&
      ['2026-12-19','2026-12-21','2026-12-22','2026-12-23','2026-12-24'].includes(date) &&
      type.label.trim().toLowerCase()==='refuse';
    const gatesheadFriday=area==='E08000037' && (date==='2026-12-25'||date==='2027-01-01');
    if(date<today && !gatesheadFriday && !hollandAnchor && !(area==='E07000136' && (date==='2026-12-25'||date==='2026-12-28')) && !(area==='E08000009' && (date==='2026-12-25'||date==='2027-01-01')))continue;
    const label=type.label.trim();
    const add=(bin_type:BinCollection['bin_type'])=>events.push({
      date,bin_type,frequency:'unknown',colour:area==='W06000013' && bin_type==='food'?'brown':'unknown',dateSource,
    });
    if(area==='S12000006'){
      const service=({
        'Red lidded bins for Cans and plastics':['red','Cans and plastics'],
        'Grey lidded bins for Non-recyclable waste':['grey','Non-recyclable waste'],
        'Blue lidded bins for Paper and cardboard':['blue','Paper and cardboard'],
      } as Record<string,string[]>)[label];
      if(!Array.isArray(service))return [];
      const [colour,notes]=service;
      events.push({date,colour,notes,bin_type:colour==='grey'?'general':'recycling',frequency:'unknown',dateSource:'council'});
    }
    else if(area==='E07000033'||area==='W06000014'||area==='E09000023'||area==='E09000019'||area==='E09000017'||area==='S12000028'||area==='S12000011'||area==='S12000047'||area==='E07000134'||area==='E08000028'||area==='E08000009'||isAddressMap(area)||numberedArea(area)){
      if(area==='S12000008' && label.toLowerCase()==='transition week')continue;
      if(area==='E07000089' && label.toLowerCase()==='christmas collection dates')continue;
      // Specialist hygiene rounds are outside the public household calendar.
      if(area==='W06000004' && label.toLowerCase()==='ahp')continue;
      const labels=namedServices[area];
      if(!Object.hasOwn(labels,label.toLowerCase()))return [];
      const [bin_type,colour,notes]=labels[label.toLowerCase()];
      if(area==='E07000136'){
        const event=bostonEvent({date,bin_type,colour,notes,frequency:'unknown',dateSource});
        if((event.windowEnd??event.date)>=today)events.push(event);
        continue;
      }
      if(area==='S12000028' && bin_type==='food' && (date==='2026-12-26'||date==='2027-01-02')){
        events.push({date,bin_type,colour,notes:'Food caddy · Put out by 5:45am for weekend collection',frequency:'unknown',dateSource:'holiday'});
        continue;
      }
      if(area==='S12000011' && (date==='2026-12-26'||date==='2027-01-02')){
        events.push({date,bin_type,colour,notes:'Put out from 7am · '+notes,frequency:'unknown',dateSource:'holiday'});
        continue;
      }
      if(area==='S12000030'){
        // The council suspends brown collections. No universal replacement day.
        if(colour==='brown' && date>='2026-12-21' && date<='2027-01-03')continue;
        if(date==='2026-12-25'||date==='2027-01-01')return [];
      }
      events.push({date,bin_type,colour,notes,frequency:'unknown',dateSource,
        ...(area==='E09000013' && date!==reported?{usualDate:reported}:{})});
      if(area==='S12000008'){
        // The marker starts a full transition week. Only the new service
        // pairs food with general waste. Never turn the marker into a visit.
        const withFood=bin_type==='general'
          ? change && daysBetween(change,reported)>=7
          : label.toLowerCase().endsWith('+food');
        if(withFood)events.push({date,bin_type:'food',colour:'green',notes:'Food waste caddy',frequency:'unknown',dateSource});
      }
      if(area==='E07000069'){
        // The provider uses a combined label even during the garden closure.
        events.push({date,bin_type:'food',colour:'green',frequency:'unknown',dateSource});
        if(bin_type==='recycling')events.push({date,bin_type:'glass',colour:'green',frequency:'unknown',dateSource});
        if(castleGardenOpen(date))events.push({date,bin_type:'garden',colour:'brown',frequency:'unknown',dateSource});
      }
    }
    else if(area==='E07000047'){
      if(/^Recycling and Food Collection Service$/i.test(label)){add('recycling');add('food');}
      else if(/^Refuse Collection Service$/i.test(label))add('general');
      else if(/^Garden Waste Collection Service$/i.test(label))add('garden');
      else return [];
    }
    else if(area!=='W06000023'){
      const services:Record<Exclude<MapArea,NumberedArea|AddressMap|'E07000033'|'W06000023'|'S12000006'|'S12000028'|'S12000011'|'E07000047'|'S12000047'|'E07000134'|'E08000028'>,Record<string,BinCollection['bin_type']>>={
        S12000010:{'food waste':'food',recycling:'recycling','non recyclable waste':'general'},
        E06000007:{'black bin':'general','blue bin':'recycling','green bin':'garden','food waste':'food'},
        E07000139:{'orange lidded caddy':'food','black':'general','green lidded':'recycling','purple lidded':'recycling','brown':'garden'},
        E07000064:{refuse:'general',recycling:'recycling','food waste':'food','garden waste':'garden',garden:'garden'},
        E06000009:{'grey bin or red sack':'general','grey bin':'general','blue bin':'recycling','paper & card':'recycling','food caddy':'food','green bin':'garden'},
        E07000041:{refuse:'general',recycling:'recycling','food waste':'food','garden waste':'garden'},
        E07000065:{rubbish:'general',recycling:'recycling',food:'food','garden waste':'garden',garden:'garden'},
        E06000059:{rubbish:'general',recycling:'recycling','food waste':'food','garden waste':'garden'},
        E08000034:{'green wheelie bin':'recycling','grey wheelie bin':'general','brown wheelie bin':'garden'},
        E07000040:{'food caddies':'food','recycling box and sack':'recycling',refuse:'general','garden waste':'garden','green waste':'garden'},
        W06000013:{recycling:'recycling',refuse:'general','garden waste':'garden','food waste':'food'},
        E07000140:{refuse:'general',recycling:'recycling',garden:'garden','food waste':'food'},
        E08000025:{rubbish:'general',recycling:'recycling','garden waste':'garden','food waste':'food',food:'food','mixed recycling':'recycling'},
        E08000023:{household:'general',recycling:'recycling'},
        E06000010:{'black bin':'general','brown bin':'garden','blue bin':'recycling'},
        E06000024:{rubbish:'general',food:'food',recycling:'recycling','garden waste':'garden'},
        E06000025:{'black bin':'general','food bin':'food',recycling:'recycling','garden waste':'garden'},
      };
      // Keep specialist service information out of public household schedules.
      if(area==='W06000013' && label.toLowerCase()==='absorbent')continue;
      const labels=services[area];
      if(!Object.hasOwn(labels,label.toLowerCase())) return [];
      const bin_type=labels[label.toLowerCase()];
      if(area==='E07000041' && bin_type==='garden' && exeterGardenPause(date)){
        // The council finder labels the same visit as food for two
        // checked homes. Any different service list invalidates the match.
        const key=createHash('sha256').update(area+'/'+id).digest('hex');
        const recycling=exeterCaddyChecks.get(key)?.[date];
        if(recycling && result.data.dates.length===3 &&
           result.data.dates.some(v=>v.date===date && v.type.label.trim().toLowerCase()==='refuse') &&
           result.data.dates.some(v=>v.date===recycling && v.type.label.trim().toLowerCase()==='recycling')){
          events.push({date,bin_type:'food',frequency:'unknown',colour:'unknown',dateSource:'calendar'});
        }
        continue;
      }
      if(area==='E08000034'||area==='E06000010'){
        events.push({date,colour:label.toLowerCase().split(' ')[0],bin_type,frequency:'unknown',dateSource:'council'});
      }else if(area==='E06000009'){
        if(bin_type==='garden' && blackpoolGardenPause(date))continue;
        const either=label.toLowerCase()==='grey bin or red sack';
        const colour=either?'unknown':label.toLowerCase()==='paper & card'?'brown':
          bin_type==='food'?'unknown':label.toLowerCase().split(' ')[0];
        events.push({date,colour,bin_type,frequency:'unknown',dateSource:'council',
          ...(either?{notes:'Grey bin or red sack'}:{})});
      }else if(area==='E07000139'){
        const colour=label.toLowerCase().split(' ')[0];
        events.push({date,colour,bin_type,frequency:'unknown',dateSource:'council',notes:bin_type==='food'?'Food waste caddy':label+' bin'});
      }else add(bin_type);
    }
    else if(/^General Rubbish \/ Wheelie bin$/i.test(label))
      events.push({date,bin_type:'general',frequency:'unknown',colour:'black',dateSource});
    else if(/^Recycling and Food Waste$/i.test(label)){
      add('recycling');
      events.push({date,bin_type:'food',frequency:'unknown',colour:'green',dateSource});
    }
    else if(/^Garden Waste$/i.test(label)) add('garden');
    else if(/^Purple Bags?$/i.test(label)) events.push({date,bin_type:'other',frequency:'unknown',
      colour:'purple',dateSource:'council',notes:'Purple bags'});
    else return []; // Never silently omit an unfamiliar service.
  }
  if(area==='E06000007')events.push(...warringtonFood(events));
  const rule=foodReminder[area];
  if(rule && !events.some(e=>e.bin_type==='food')){
    const festive=area==='E06000004'?stocktonCaddyDates(events):undefined;
    const paired=events.filter(e=>e.bin_type==='recycling'||(e.bin_type==='general' &&
      (rule.includeRefuse||festive?.has(e.date))));
    for(const date of new Set(paired.map(e=>e.date))){
      events.push({date,colour:area==='W06000013'?'brown':area==='E06000004'?'grey':'unknown',bin_type:'food',frequency:'weekly',
        notes:rule.label,dateSource:'calendar'});
    }
  }
  // Do not treat a partial response as the four next visits.
  if(area==='E08000010' && new Set(events.map(e=>e.colour)).size!==4)return [];
  // Two recycling containers can be due on the same day.
  if(area==='E08000037')return gatesheadVisits(events).filter(e=>e.date>=today);
  const retained=area==='E07000136'?bostonVisits(events):events;
  const unique=new Map(retained.map(e=>[[e.date,e.bin_type,e.colour,e.notes].join('|'),e]));
  if(area==='E09000013'){
    for(const event of unique.values()){
      if(event.usualDate && retained.some(c=>c.date===event.date && c.bin_type===event.bin_type && c.usualDate!==event.usualDate))
        delete event.usualDate;
    }
  }
  const sorted=[...unique.values()].sort((a,b)=>a.date.localeCompare(b.date));
  if(area==='E07000140'){
    const checkedMonday=today<='2027-01-04' &&
      createHash('sha256').update(area+'/'+id).digest('hex')==='a5c4be112f12368c3b20636f7255790deb63a72df5d355b44fc06ae66bda2fe3';
    return southHollandVisits(sorted,checkedMonday).filter(c=>c.date>=today).sort((a,b)=>a.date.localeCompare(b.date));
  }
  return area==='E07000033'?bolsoverVisits(sorted,today,zone):sorted;
}

let resume=0;
type Entry={printed?:import('./bolsover').PrintedCalendars,collections:BinCollection[],cached_at:string,retrieved_at:string,expires_at:string};
const salt=randomBytes(32);
const memo=new Map<string,{expires:number,task:Promise<Entry|null>|null}>();
export async function mapLookup(id:string,postcode:string,area:ProviderArea='W06000023',houseNumber?:string,street?:string,zone?:BinSchedule['bolsoverCalendar']){
  if(!/^\d{5,12}$/.test(id)) return null;
  if(numberedArea(area)?!/^[1-9]\d{0,3}$/.test(houseNumber??''):houseNumber!==undefined)return null;
  if(requiresStreet(area)?!/^[A-Za-z .’'-]{2,75}$/.test(street??''):street!==undefined)return null;
  const day=londonDateKey(new Date());
  const keyFor=(calendar:typeof zone)=>createHmac('sha256',salt)
    .update(JSON.stringify([area,calendar,id,street,houseNumber,postcode,day])).digest('hex');
  const key=keyFor(zone);
  const now=Date.now();
  const saved=memo.get(key);
  if(saved && saved.expires>now){
    if(saved.task===null)throw new MapHandoff();
    return saved.task;
  }
  if(now<resume)throw new MapPause(resume);
  const budget=checkRateLimit('uk-bin-day',20,60000);
  if(!budget.allowed)throw new MapPause(now+budget.retryAfterSeconds*1000);
  const task=(async()=>{
    const url=new URL('https://ukbinday.co.uk/api/v2/'+area+'/view/'+id);
    url.searchParams.set('postcode',postcode);
    const west=area==='E09000033' && street
      ? await (await import('./westminster-check')).streetSchedule(postcode,street) : null;
    if(area==='E09000033' && !west)return null;
    if(west)url.searchParams.set('usrn',west.usrn);
    if(houseNumber)url.searchParams.set('house_number',houseNumber);
    if(street){
      url.searchParams.set('street',street);
      url.searchParams.set('address',houseNumber+' '+street);
    }
    const r=await fetch(url,{signal:AbortSignal.timeout(area==='E07000217'||area==='E07000228'?45000:24000),cache:'no-store',redirect:'error'});
    if(!r.ok){
      const hint=r.headers.get('retry-after');
      const until=hint && /^\d+$/.test(hint)?Date.now()+Number(hint)*1000:Date.parse(hint??'');
      if(hint||[401,403,429,503].includes(r.status))
        resume=Math.max(resume,until||0,Date.now()+60000);
      if(r.status===429 || r.status===503)throw new MapPause(resume);
      if(r.status===404||r.status===422)return null;
      throw new Error('Schedule unavailable');
    }
    // A provider handoff or wrong-property response is not evidence that
    // this home has no dates. Do not store either as a negative match.
    const body:unknown=await r.json();
    const parsed=response.safeParse(body);
    if(!parsed.success){
      const handoff=z.object({
        council:z.literal(area),uprn:z.literal(id),dates:z.array(z.unknown()).length(0).nullish(),
        deeplink:z.union([z.object({}),z.string().trim().min(1)]),
      });
      if(handoff.safeParse(body).success)throw new MapHandoff();
    }
    if(!parsed.success || parsed.data.council!==area || parsed.data.uprn!==id)
      throw new Error('Unverified calendar');
    const data=parsed.data;
    const asOf=data.cached ? Date.parse(data.cached_at??'') : now;
    const validUntil=asOf+7*86400000;
    if(!Number.isFinite(asOf) || Date.now()>=validUntil || asOf>now+60000)
      throw new Error('Stale calendar');
    const asAt=new Date();
    const visits=mapEvents(data,id,asAt,area,zone);
    const collections=west?(await import('./westminster-check')).matchServices(west.rows,visits,asAt):
      area==='E07000122'?(await import('./adapters/pendle')).matchPendle(postcode,visits,asAt):
      area==='E07000125'?matchRossendale(postcode,visits,asAt):
      area==='E08000034'?matchKirkleesCalendar(postcode,visits,asAt):visits;
    const expires=Math.min(now+3600000,validUntil);
    const timestamps={cached_at:new Date(asOf).toISOString(),retrieved_at:new Date(now).toISOString(),
      expires_at:new Date(expires).toISOString()};
    // One provider response supports multiple separately validated views. Only
    // retain derived entries, never the raw address response or a guessed zone.
    const printed:import('./bolsover').PrintedCalendars={};
    if(area==='E07000033' && zone==='shared' && day===londonDateKey(asAt)){
      for(const letter of ['A','B'] as const){
        const other=keyFor(letter);
        const rows=mapEvents(data,id,asAt,area,letter);
        if(!rows.length)continue;
        printed[letter]=rows;
        if((memo.get(other)?.expires??0)>now)continue;
        if(memo.size>=128)memo.delete(memo.keys().next().value!);
        memo.set(other,{expires,task:Promise.resolve({collections:rows,...timestamps})});
      }
    }
    if(!collections.length)return null;
    // Keep the original retrieval time on memo hits. Receiving a cached
    // calendar does not advance its source timestamp or storage deadline.
    return {collections,...timestamps,...(printed.A||printed.B?{printed}:{})};
  })();
  if(memo.size>=128) memo.delete(memo.keys().next().value!);
  memo.set(key,{expires:now+3600000,task});
  try {
    const rows=await task;
    // Briefly remember a point with no usable dates. Never substitute a
    // nearby calendar or keep a rejected network promise in the cache.
    if(memo.get(key)?.task===task)
      memo.set(key,{task,expires:rows?Date.parse(rows.expires_at):Date.now()+300000});
    return rows;
  }catch(error){
    if(memo.get(key)?.task===task){
      // Suppress immediate repeats of an exact, link-only reply. Retain
      // neither the link nor a rejected promise. Other failures can retry.
      if(error instanceof MapHandoff)memo.set(key,{expires:Date.now()+60000,task:null});
      else memo.delete(key);
    }
    throw error;
  }
}
