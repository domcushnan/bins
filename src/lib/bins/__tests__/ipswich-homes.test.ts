import {afterEach,it,expect,vi} from 'vitest';
import {nextStep} from '../steps';
import {ipswichHomes,ipswichChoices,ipswichDates,homePlan} from '../adapters/ipswich-homes';

vi.mock('../ipswich-suggestions.json',()=>({default:{buildings:JSON.stringify({
  'IP2 9NF':['1 Test Road','3 Test Road','6 Split Street','4 Bad Way'],
})}}));
const pc='IP2 9NF';
const [one,three,six,four]=ipswichHomes(pc);
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});
it('shares calendars, sends just a street and revalidates each selected label',async()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-18T10:00:00Z'));
  const mock=vi.fn().mockResolvedValueOnce(new Response(
    '<input id="street-name" data-autocomplete="[&quot;Test Road&quot;,&quot;Split Street&quot;,&quot;Bad Way&quot;]">'))
    .mockResolvedValueOnce(new Response(null,{status:302,headers:{location:'/bin-collection/weeks/7'}}))
    .mockResolvedValueOnce(new Response(`<dt class="ibc-calendar-entry"><div class="ibc-calendar-entry__date">28</div>
      <div class="ibc-calendar-entry__month">December 2026</div></dt><dd>To be collected:<ul><li>Black refuse bin</li></ul>
      Will not be collected:<ul><li>Brown garden waste bin</li></ul></dd>`));
  vi.stubGlobal('fetch',mock);
  expect(await ipswichChoices('IP2 1AA',one.uprn)).toEqual([]);
  expect(await ipswichChoices(pc,'weeks/7')).toEqual([]);
  expect(mock).not.toHaveBeenCalled();
  const [[a],[b]]=await Promise.all([one,three].map(h=>ipswichChoices(pc,h.uprn)));
  expect(nextStep('E07000202',[a]).kind).toBe('direct');
  expect([...mock.mock.calls[1][1].body]).toEqual([['street-name','Test Road'],['submit-button','']]);
  expect(await ipswichDates(pc,a.uprn,b.display)).toBeNull();
  const visits=await Promise.all([a,b].map(h=>ipswichDates(pc,h.uprn,h.display)));
  expect(visits[0]?.collections).toMatchObject([{date:'2026-12-28',bin_type:'general',dateSource:'council'}]);
  expect(visits[1]).toEqual(visits[0]);
  expect(mock).toHaveBeenCalledTimes(3);
  mock.mockResolvedValueOnce(new Response('<a href="/bin-collection/weeks/2">Split Street: evens</a>'))
    .mockResolvedValueOnce(new Response(null,{status:302,headers:{location:'https://example.org/bin-collection/weeks/7'}}));
  expect(nextStep('E07000202',await ipswichChoices(pc,six.uprn)).kind).toBe('choose');
  expect(await ipswichChoices(pc,four.uprn)).toEqual([]);
  expect(homePlan({active:false,gss_code:'E07000202',adapter_type:'custom',scrape_status:'error',notes:'Paused'})).toBe(false);
});
