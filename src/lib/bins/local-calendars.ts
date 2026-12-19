import {nuneatonOptions} from './adapters/nuneaton';
import {derbyshireOptions} from './adapters/north-east-derbyshire';
import {prestonChoices} from './adapters/preston';
import {derryOptions} from './adapters/derry-strabane';
import {fyldeChoices} from './adapters/fylde';
import {bucksOptions} from './adapters/bucks-festive';
import {gardenOptions} from './adapters/rbkc-garden';
import {roundOptions} from './adapters/alternating-rounds';
import {londonDateKey} from './collection-time';
import {cityOptions} from './adapters/city-of-london';
import {standardWeeks} from './adapters/standard-weeks';
import {deanOptions} from './adapters/dean-holidays';
import {westHomeOptions} from './adapters/west-households';
import {southHamsChoices} from './adapters/south-hams-holidays';
import {enfieldHomes} from './adapters/enfield-holidays';
import {rutlandOptions} from './adapters/rutland';
import {walsallOptions} from './adapters/walsall-holidays';
import {yarmouthOptions} from './adapters/yarmouth-holidays';
import {teignbridgeChoices} from './adapters/teignbridge-rounds';
import {antrimChecked} from './adapters/antrim-checked';
import {newryOptions} from './adapters/newry-calendars';
import {blackburnChoices} from './adapters/blackburn-rounds';
import {ipswichOptions} from './adapters/ipswich-festive';
import {leedsOptions} from './leeds-open';
import {uplandsOptions} from './adapters/uplands';
import {cotswoldChoices} from './adapters/cotswold-holidays';
import type {Option} from './adapters/printed-options';

// Bundled calendar options only. No live household provider, account or
// property cache. Keep the identifiers used by the existing pickers.
function displayed(options:Pick<Option,'choice'|'collections'>[]):Option[]{
  return options.map(row=>({...row,address:row.choice.display}));
}
function addressed(rows:{address:Option['choice'];collections:Option['collections']}[]):Option[]{
  return displayed(rows.map(({address,collections})=>({choice:address,collections})));
}
const calendars={
  E08000035:{prefix:'lds-open-',options:leedsOptions},
  E07000045:{prefix:'tdc26-',options:teignbridgeChoices},
  N09000008:{prefix:'mea-home-',options:(pc:string,now:Date)=>addressed(antrimChecked(pc,now))},
  N09000010:{prefix:'nm27-',options:(pc:string,now:Date)=>displayed(newryOptions(pc,now))},
  E07000202:{prefix:'ip27-',options:(pc:string,now:Date)=>addressed(ipswichOptions(pc,now))},
  W06000011:{prefix:'sw26-',options:uplandsOptions},
  E07000079:{prefix:'cd26-',options:(pc:string,now:Date)=>displayed(cotswoldChoices(pc,now))},
  E06000008:{prefix:'bwd-',options:(pc:string,now:Date)=>addressed(blackburnChoices(pc,now)).map(o=>
    o.choice.uprn.startsWith('bwd-home-')?o:{...o,address:'Selected collection calendar, '+pc})},
  E07000038:{prefix:'ned26-',options:derbyshireOptions},
  E07000123:{prefix:'pr26-',options:prestonChoices},
  E07000119:{prefix:'fy26-',options:(pc:string,now:Date)=>displayed(fyldeChoices(pc,now))},
  E07000090:{prefix:'E07000090-',options:(pc:string,now:Date)=>roundOptions('E07000090',pc,now)},
  E06000060:{prefix:'bucks-',options:(pc:string,now:Date)=>displayed(bucksOptions(pc,now)
    .map(({address,collections})=>({choice:address,collections})))},
  E09000020:{prefix:'kc27-',options:(pc:string,now:Date)=>displayed(gardenOptions(pc,now)
    .map(({address,collections})=>({choice:address,collections})))},
  N09000005:{prefix:'ds26-',options:(pc:string,now:Date)=>derryOptions(pc,now).map(row=>({
    ...row,address:row.choice.display+(row.choice.uprn.includes('/')?'':' round · Black and blue bins'),
  }))},
  E09000001:{prefix:'city-',options:cityOptions},
  E07000137:{prefix:'reg26-E07000137-',options:standardWeeks.bind(null,'E07000137')},
  E06000006:{prefix:'reg26-E06000006-',options:standardWeeks.bind(null,'E06000006')},
  E07000117:{prefix:'reg26-E07000117-',options:standardWeeks.bind(null,'E07000117')},
  E07000080:{prefix:'fd26-',options:deanOptions},
  E07000181:{prefix:'wo26-',options:westHomeOptions},
  E07000044:{prefix:'sh26-',options:southHamsChoices},
  E09000010:{prefix:'en26-',options:enfieldHomes},
  E06000017:{prefix:'E06000017-',options:(pc:string,now:Date)=>rutlandOptions(pc,londonDateKey(now))},
  E08000030:{prefix:'wal26-',options:walsallOptions},
  E07000145:{prefix:'gy26-',options:yarmouthOptions},
};

export function localCalendar(code:string,id?:string):((postcode:string,now:Date)=>Option[])|undefined{
  // Schedule only. The address route pairs these calendars with street labels.
  if(code==='E07000219' && id?.startsWith('nb27-'))return nuneatonOptions;
  if(code==='E07000079' && id?.startsWith('nl26-'))return calendars.E07000079.options;
  if(!Object.hasOwn(calendars,code))return;
  const entry=calendars[code as keyof typeof calendars];
  if(id===undefined || id.startsWith(entry.prefix))return entry.options;
}
