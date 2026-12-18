import {expect,it,vi} from 'vitest';
import {sunderlandChoices,sunderlandDates,sunderlandSelection,sunderlandAdapter} from '../adapters/sunderland';

const pc='SR3 2DD';
const dropdown=(rows:unknown[])=>'ejs.dropdowns.DropDownList isJson('+JSON.stringify(rows)+'), "debounceDelay"';
const calendar=(rows:unknown[])=>'ejs.schedule.Schedule isJson('+JSON.stringify(rows)+'), "minimumEventDuration"';
const row={PostCode:pc,UPRN:123456,Premises:'Example street'};
const job={UPRN:123456,Subject:'Mixed Recycling',AppointmentType:'Job',Status:'Not Started',StartTime:'2026-12-28T00:00:00'};

it('keeps only selected postcode premises and no account metadata',()=>{
  expect(sunderlandChoices(dropdown([row,{...row,GardenSubscriptions:[1]}, {...row,UPRN:123457,PostCode:'SR3 3EN'}]),pc))
    .toEqual([{postcode:pc,uprn:'sun-123456',display:'Example street'}]);
});

it('excludes other properties, old, closed, cancelled, unrecognised and impossible jobs',()=>{
  const jobs=[job,job,{...job,UPRN:123457,StartTime:'2026-12-29T00:00:00'},
    {...job,StartTime:'2026-12-18T00:00:00',Status:'Closed-Complete'},
    {...job,StartTime:'2026-12-17T00:00:00'}, {...job,StartTime:'2027-02-29T00:00:00'},
    {...job,StartTime:'2027-01-02T00:00:00',Status:'Cancelled'},
    {...job,StartTime:'2027-01-01T00:00:00',Subject:'Other'},
    {...job,StartTime:'2027-01-04T00:00:00',Subject:'General Waste'}];
  expect(sunderlandDates(calendar(jobs),'123456',new Date('2026-12-18')).map(x=>[x.date,x.bin_type,x.colour,x.dateSource]))
    .toEqual([['2026-12-28','recycling','blue','council'],['2027-01-04','general','green','council']]);
});

it('uses the offered selection once, coalesces repeats, and never posts an unlisted ID',async()=>{
  const form='<input name="__RequestVerificationToken" type="hidden" value="example">';
  const mock=vi.fn().mockImplementation(async (url:string)=>{
    const page=url.endsWith('SelectPrem')?calendar([{...job,StartTime:'2090-01-01T00:00:00'}]):
      url.endsWith('SearchPostcode')?dropdown([row]):'';
    return new Response(form+page);
  });
  vi.stubGlobal('fetch',mock);
  try {
    const choices=await sunderlandAdapter.lookupAddresses(pc);
    const [a,b]=await Promise.all(choices.concat(choices).map(c=>sunderlandAdapter.getCollections(c)));
    expect(a).toEqual(b);
    expect(a).toHaveLength(1);
    expect(mock).toHaveBeenCalledTimes(3);
    expect(await sunderlandSelection(pc,'sun-999999')).toBeNull();
    expect(mock.mock.calls.filter(([url])=>url.endsWith('SelectPrem'))).toHaveLength(1);
  } finally {vi.unstubAllGlobals();}
});
