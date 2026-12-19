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
import type {Option} from './adapters/printed-options';

// Bundled calendar options only. No live household provider, account or
// property cache. Keep the identifiers used by the existing pickers.
const calendars={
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
  if(!Object.hasOwn(calendars,code))return;
  const entry=calendars[code as keyof typeof calendars];
  if(id===undefined || id.startsWith(entry.prefix))return entry.options;
}
