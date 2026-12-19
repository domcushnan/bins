import {enfieldHomeCount} from '@/lib/bins/adapters/enfield-holidays';
import {coverageResult,checkedThrough} from '@/lib/bins/coverage-window';
import coverage from '@/lib/bins/coverage.json';
import {surreyAreas,surreyStart} from '@/lib/bins/surrey';
import {londonDateKey} from '@/lib/bins/collection-time';
import Link from 'next/link';
import WheelieBin from '@/components/WheelieBin';
import BinLorry from '@/components/BinLorry';
import TipLink from '@/components/TipLink';
import type { BinCouncil } from '@/lib/bins/types';
import { getStatusForPage, type PublicCouncil } from '@/lib/bins/status';

// Read on request: the old hourly static page fetched its own public API,
// which fails at build time and behind the bot checkpoint, then cached an
// empty table for an hour.
export const dynamic = 'force-dynamic';

// ─── Helpers ──────────────────────────────────────────────────────────────────

const COUNTRY_FLAG: Record<string, string> = {
  wales:            '🏴󠁧󠁢󠁷󠁬󠁳󠁿',
  england:          '🏴󠁧󠁢󠁥󠁮󠁧󠁿',
  scotland:         '🏴󠁧󠁢󠁳󠁣󠁴󠁿',
  northern_ireland: '🇬🇧',
};

const RESULTS = {
  verified: {label:'Dates checked',tone:'live'},
  estimates: {label:'Estimates',tone:'stale'},
  partial: {label:'Some bins',tone:'planned'},
  pending: {label:'Unconfirmed',tone:'planned'},
  calendar: {label:'Calendar only',tone:'planned'},
  unresolved: {label:'No dates',tone:'error'},
};
const checks:Record<string,string>={live:'Passed',stale:'Out of date',error:'Failed',planned:'Pending'};
const countryOf=(code:string):BinCouncil['country']=>code.startsWith('W')?'wales':
  code.startsWith('S')?'scotland':code.startsWith('N')?'northern_ireland':'england';

const COUNTRY_ORDER: BinCouncil['country'][] = ['wales', 'england', 'scotland', 'northern_ireland'];

function relativeTime(iso: string | null): string {
  if (!iso) return 'Never';
  const diffMs = Date.now() - new Date(iso).getTime();
  const hours = Math.floor(diffMs / 3_600_000);
  if (hours < 1) return 'less than an hour ago';
  if (hours === 1) return '1 hour ago';
  if (hours < 24) return `${hours} hours ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? '1 day ago' : `${days} days ago`;
}

function countryLabel(country: BinCouncil['country']): string {
  const labels: Record<BinCouncil['country'], string> = {
    wales:            'Wales',
    england:          'England',
    scotland:         'Scotland',
    northern_ireland: 'Northern Ireland',
  };
  return labels[country];
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default async function BinsStatusPage() {
  let councils: PublicCouncil[] = [];
  let loadFailed = false;

  try {
    councils = (await getStatusForPage()).councils;
  } catch (err) {
    console.error('[status page]', err instanceof Error ? err.message : err);
    loadFailed = true;
  }

  const health = new Map(councils.map(c=>[c.gss_code,c]));
  const now=new Date();
  const today=londonDateKey(now);
  const enfieldCount=enfieldHomeCount(now);
  const auditDate=new Date(coverage.asOf).toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
  const areas=Object.entries(coverage.areas).map(([code,area])=>({
    code, name:area.name,
    result:coverageResult(code,area.result,today) as keyof typeof RESULTS,
    country:countryOf(code), check:health.get(code),
  })).sort((a,b)=>a.name.localeCompare(b.name,'en-GB'));
  const total=areas.length;
  const count=(key:string)=>areas.filter(a=>a.result===key).length;
  const summary=[
    {value:count('verified'),label:'dates checked',tone:'live'},
    {value:count('estimates'),label:'with estimates',tone:'stale'},
    {value:count('pending')+count('calendar')+count('partial'),label:'partial checks',tone:'planned'},
    {value:count('unresolved'),label:'no dates',tone:'error'},
  ];

  return (
    <div className="k-page">
      <header className="k-hero">
        <div className="k-hero-inner k-hero-inner--wide">
          <p className="k-eyebrow"><span className="k-eyebrow-dot" aria-hidden /> Coverage</p>
          <h1 className="k-title">Where can I see <em>bin dates?</em></h1>
          <p className="k-lede">Browser checks through {auditDate}. A checked address shows that the service worked for that sample. Other properties may differ.</p>
          <div className="s-summary">
            <div className="s-stats">
              {summary.map(st=>(
                <div className="s-stat" key={st.label}>
                  <b>{st.value}</b>
                  <span><i className={`s-dot s-dot--${st.tone}`} aria-hidden />{st.label}</span>
                </div>
              ))}
            </div>
            <div className="s-bar" aria-hidden>
              {summary.map(st=><span key={st.label} className={`s-bar-seg s-dot--${st.tone}`} style={{width:st.value/total*100+'%'}} />)}
            </div>
            <p className="s-bar-caption">{count('verified')} of {total} collection areas had at least one example checked against a source. Coverage varies within each area. Estimates may require your usual bin day or a previous collection date. They do not confirm your household’s schedule.</p>
          </div>
        </div>
        <div className="k-kerb k-kerb--wide" aria-hidden>
          <BinLorry />
          <WheelieBin colour="#1a1a1a" size={52} />
          <WheelieBin colour="#1d4ed8" size={60} />
          <WheelieBin colour="#92400e" size={54} />
          <WheelieBin colour="#16a34a" size={34} />
        </div>
      </header>

      <main className="k-main k-main--wide">
        <div className="s-guide">
          <p><b>Estimates</b> include dates calculated from collection patterns. <b>Unconfirmed</b> means the app displayed dates that still need a source check. <b>Some bins</b> means a known service is missing. <b>Calendar only</b> means you choose a round without an address match.</p>
          {today<=checkedThrough.E07000219 && <p>Nuneaton and Bedworth · {today<='2027-09-24'?'1,313 listed homes on 35 streets use the':'Some street calendars have ended. Check the remaining dates in the'} <a href="https://www.nuneatonandbedworth.gov.uk/bin-calendars">council calendars</a> through September 2027. Only the round and postcode are needed to load those dates. Shared bins may differ.</p>}
          <p>Chichester (PO19 and selected PO18, PO20, GU28 and RH14 postcodes), Eastleigh (SO50 and SO53), Brighton (BN1 and BN2), parts of Edinburgh, Norwich, Nottingham, Newcastle upon Tyne, Sheffield and parts of Nuneaton offer a street and house number lookup via <a href="https://binable.app/en/integration/api">Binable</a>. Sheffield’s next dates matched the selected home’s council calendar. Brighton &amp; Hove checks the council first in BN1, BN2, BN3 and BN41. The four next dates matched for each tested house in BN2 8RB, BN3 5DE and BN41 2FE. A flat in BN1 6AQ matched all three services including shared food waste. Some flats may be missing. The optional Binable lookup missed garden waste at BN2 8RB. Nottingham still needs independent confirmation. At three NG2 homes, the calendar listed recycling on both 1 and 2 January 2027. Bins withholds both dates when they conflict. Norwich uses the council’s address list and collection calendar for kerbside homes.</p>
          {today<=checkedThrough.E09000013 ?
            <p>Hammersmith and Fulham · Two homes matched the next rubbish and recycling dates on the council’s postcode timetable. The Friday home moves to Sunday 27 December under the <a href="https://nextdoor.co.uk/agency-post/england/london/hammersmith-council/check-your-christmas-rubbish-recycling-collection-days-17592252668587/">council holiday notice</a>. Later postcode dates are estimates.</p>
            : <p>Hammersmith and Fulham · Later household dates need a new comparison.</p>}
          {today<=checkedThrough.W06000024 ?
            <p>Merthyr Tydfil · At two postcodes with one mapped property each, all twelve rubbish and recycling dates matched <a href="https://mybin.day/bin-collection-days/merthyr-tydfil">MY BIN.DAY</a> and followed the <a href="https://www.merthyr.gov.uk/resident/bins-and-recycling/check-your-collection-day/">council timetable</a>. Food reminders are estimates. Follow any recent letter about round changes.</p>
            : <p>Merthyr Tydfil · Later household dates need a new comparison.</p>}
          {today<=checkedThrough.S12000036 ?
            <p>Edinburgh · The selected Bonaly Wester home matched the <a href="https://www.edinburgh.gov.uk/directory-record/1719078/bonaly-wester">council’s Wed_2 route</a> for recycling and glass on 23 December and general waste on 30 December. The weekly organic dates during the garden pause are labelled food. Later organic visits remain unconfirmed.</p>
            : <p>Edinburgh · The checked glass date has passed. Later household calendars need a new comparison.</p>}
          {today<=checkedThrough.E07000064 && <p>Rother · One selected home in each of TN5 7FE, TN31 6ST, TN31 7BH, TN33 0BD, TN35 4BN, TN36 4LP, TN40 1SX, TN40 2GR and TN40 2RA matched refuse, food and recycling in <a href="https://www.rother.gov.uk/whenismybinday">Find My Nearest</a> © Rother District Council. Only the next visit for each service was listed. The last complete example runs through {new Date(checkedThrough.E07000064).toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'Europe/London'})}.</p>}
          {today<=checkedThrough.E06000053 && <p>Isles of Scilly · A Pilots Retreat home matched the <a href="https://scilly.gov.uk/node/3766">Friday round</a> for all four containers on <a href="https://scilly.gov.uk/node/6085">29 December and 4 January</a>. Only three numbered homes are listed. Other St Mary’s households can choose their street. Regular weeks are estimates.</p>}
          <p>Hillingdon · The selected HA4 0BZ home matched for food, recycling, garden and general waste on 22 December. Later estimates and holiday changes are separate. The council-only option includes estimates.</p>
          {today<=checkedThrough.E07000140 && <p>South Holland · A PE11 3HX home matched paper and food on 28 December, rubbish on 4 January and mixed recycling on 11 January. One Friday home in PE12 6PT matched all five next services, including the <a href="https://www.sholland.gov.uk/article/30463/Your-collection-schedule">paper and food move to 2 January</a>. Other rounds can lack paper dates. Intervening estimates are shown separately.</p>}
          <p>Some areas use a property map and <a href="https://ukbinday.co.uk/api-docs">UK Bin Day</a>. The map includes neighbouring postcodes and omits shared points. Hull’s overlapping dates were checked against <a href="https://whenbin.co.uk/hull/hu51hu/">WhenBin</a>. The Warrington, Rother and South Holland feeds omitted food collections. Caddy reminders in Warrington, Stockton and South Holland follow council guidance. Blackpool’s two-week feed can miss a bin. Homes on the <a href="https://www.blackpool.gov.uk/residents/waste-and-recycling/bin-collections/waste-changes">three-week cycle</a> can see later estimates when two consecutive visits identify the round. Green and Go subscribers can add screen-only garden estimates from a known collection date.</p>
          <p>Bassetlaw · UK Bin Day and Binable agreed on 15 collection dates for one Worksop home through 17 March 2027. Binable groups glass and mixed recycling together. UK Bin Day identifies the separate black glass bin.</p>
          <p>Stratford-on-Avon · UK Bin Day and Binable agreed on all 51 dates and services for one Henley-in-Arden address through 31 May 2027. The dates include the <a href="https://www.stratford.gov.uk/waste-recycling/christmas-recycling-and-rubbish-collections.cfm">Christmas changes</a>. A garden waste date does not confirm a permit.</p>
          <p>Mid Sussex · One home in RH11 9AL matched all 11 entries in the <a href="https://waste.services.midsussex.gov.uk/">council calendar</a>. Our address list had 13 choices there. The council listed 22. Garden waste is for subscribers.</p>
          {today<=checkedThrough.E07000181 && <p>West Oxfordshire · {today<='2027-03-30' && 'Two homes matched a council calendar in December. The last matched round ends on 30 March. '}Choose your weekday and calendar number or last scheduled grey bin date for other homes. The ten calendars include Christmas changes and run through March 2027.</p>}
          {today<=checkedThrough.E07000080 && <p>Forest of Dean · {today<='2026-12-28' && (today<='2026-12-23'?'Two selected homes have checked visits on 23 or 28 December. ':'One selected home has a checked visit on 28 December. ')}Choose the normal black bin date for the Christmas and New Year weeks. Rubbish and recycling through 2 January. Weekly food included on unchanged Mondays to Thursdays. Friday food dates are unknown.</p>}
          {today<=checkedThrough.E08000030 && <p>Walsall · Confirm when both bins were due from 7 to 18 December. Friday dates are published. Monday to Thursday dates are fortnightly estimates. No address match.</p>}
          {today<=checkedThrough.E09000010 && <p>Enfield · {enfieldCount>0 && <>Partial dates available for {enfieldCount} {enfieldCount===1?'home':'homes'}. </>}EN1 and EN2 also offer an optional address check via Binable for rubbish and recycling outside the festive changes. Coverage varies by home. Choose your usual dates and order of bins or show food only. The holiday timetable covers 24 December to 9 January. Excludes communal bins and garden waste.</p>}
          {today<=checkedThrough.E07000044 && <p>South Hams · Six homes had December recycling and black bin dates checked. One home each in TQ10 9FE, TQ10 9NR and TQ6 9GB had recycling only. Food dates are reminders. Other homes can match their usual black bin dates for changes from 25 December to 16 January. Garden waste is paused.</p>}
          {today<=checkedThrough.E07000145 && <p>Great Yarmouth · Match normal dates for black and green bins. Reported holiday timetable from 21 December to 2 January only. Excludes communal bins and sacks. No address match.</p>}
          {today<=checkedThrough.E07000045 && <p>Teignbridge · Ten council calendars run through March 2027. Match the weekday and week number on your guide or use your last scheduled black bin day. {today<='2027-03-24' && <>One home in each of EX6 8UA and TQ12 5JG matched a calendar on 18 December. Their calendars end on 24 and 23 March respectively.</>}</p>}
          {today<=checkedThrough.W06000011 && <p>Swansea · One checked home in SA2 0RQ and one in SA2 0AH matched bag dates through 10 February. Black bags end on 3 February in these calendars. Food dates from January are estimates. {today<='2026-12-31' && 'The other 82 mapped homes can confirm their December bag colours. '} The <a href="https://www.swansea.gov.uk/media/528/Refuse-and-recycling-guide-for-people-living-in-Castle-and-Uplands-wards/pdf/bmRefuse_and_recycling_guide_for_people_living_in_Castle_and_Uplands_wards.pdf">Wednesday round</a> follows the <a href="https://swanseabaynews.com/bin-day-christmas-changes-in-swansea-npt-and-carmarthenshire/">festive timetable</a>.</p>}
          {today<=checkedThrough.E07000079 && <p>Cotswold · {today<='2027-01-02' && 'Two homes had individual checks on 19 December. The last matched visit is on 2 January. '}{today<='2027-01-08' && <>Match your usual weekday and bins against the <a href="https://moretoninmarshtowncouncil.gov.uk/news/reminder-cotswold-district-council-christmas-waste-collection-dates">district holiday timetable</a> through 8 January. </>}At 69 postcodes, including nine mapped addresses in GL54 3HJ, residents can confirm they use the <a href="https://www.northleach.gov.uk/2026/12/changes-to-bin-collections-christmas-2026/">Northleach Thursday timetable</a>. The town notice covers Christmas collections and the return of subscriber garden waste on 14 January. The town timetable needs resident confirmation.</p>}
          {today<=checkedThrough.E06000046 && <p>Isle of Wight · {today<='2027-02-10' && 'Two homes have checked rubbish and recycling rounds through 10 February. Food dates are estimates. '}Manual estimates use your usual weekday and previous bin, including the <a href="https://www.iow.gov.uk/article/4954/Christmas-2026-waste-and-recycling-wrapped-up">two Friday changes</a>.</p>}
          {today<=checkedThrough.E09000020 && <p>Kensington and Chelsea · <a href="https://www.rbkc.gov.uk/sites/default/files/media/documents/Waste%20Garden%20Calendar%202026%20to%202027.pdf">Garden subscribers only</a>. The app matches 937 garden address labels on 47 streets across 118 postcodes. You can also choose your printed area. For rubbish estimates, choose from 33 buildings on three streets or enter two usual days. Confirm recycling separately. Household rounds are unverified.</p>}
          {today<=checkedThrough.E07000137 && <p>Burnley, Halton and East Lindsey · Regular kerbside estimates require a known recycling date and weekly food collection. No holiday dates from 19 December through 10 January. No address match.</p>}
          {today<=checkedThrough.E07000123 && <p>Preston · Estimates for <a href="https://www.preston.gov.uk/binday">alternating kerbside bins</a> with weekly food. Confirm your round. Check stickers for holiday changes. No address match.</p>}
          {today<=checkedThrough.E07000119 && <p>Fylde · FY8 and selected PR4 postcodes in Freckleton and Warton offer partial household dates via Binable with consent. Food dates are missing. Weekday estimates use the usual weekday and previous collection, including <a href="https://new.fylde.gov.uk/fylde-council-christmas-2026-arrangements/">Christmas changes</a>. Green refuse sacks are weekly. Select food only if your household receives it.</p>}
          {today<=checkedThrough.E07000038 && <p>North East Derbyshire offers a <a href="https://www.scrapmarket.uk/christmas-bin-collections/north-east-derbyshire">festive timetable</a> through 29 December in the north and 15 January in the south. It uses your printed calendar area and weekday. Your address has not been checked.</p>}
          {today<=checkedThrough.E06000060 && <p>Buckinghamshire · Selected Aylesbury, Buckingham, Amersham, High Wycombe and Marlow postcodes offer Binable dates with consent. The fortnightly rotation still needs independent confirmation. The weekday option uses the <a href="https://www.buckinghamshire.gov.uk/waste/christmas-collections/">festive timetable</a> through 16 January. The alternating bins are estimated from your selection. Six homes have built-in weekday suggestions. Another 3,325 addresses can request a weekday check against the September 2026 North timetable. Current household rotations are unverified.</p>}
          {today<=checkedThrough.N09000008 && <p>Mid and East Antrim · Two Larne area homes have <a href="https://www.midandeastantrim.gov.uk/bincollections">council dates</a> for black, blue and brown bins. The last blue and brown visits are on 5 and 6 January 2027. Two other homes have black and brown bins only. Bryson recycling box dates are missing.</p>}
          {today<=checkedThrough.N09000010 && <p>Newry, Mourne and Down has 59 matched addresses in BT35 8XB on the THURS Z1 calendar through 22 April 2027. Other homes need a printed calendar reference.</p>}
          {today<=checkedThrough.E06000051 && <p>Shropshire covers only four checked homes. General waste and recycling dates end between 11 and 17 March 2027. Garden waste is separate.</p>}
          {today<=checkedThrough.E06000008 && <p>Blackburn with Darwen has only four checked homes sharing three calendars through May 2027. Other households need to match the dates and colours on their printed calendar. Garden waste is separate.</p>}
          {today<=checkedThrough.E07000202 && <p>Ipswich has five checked streets with dates ending between 8 and 14 January 2027. The <a href="https://www.ipswich.gov.uk/waste-and-recycling/household-waste-and-recycling-collections-christmas-and-new-year-202627">weekday timetable</a> ends on 2 January.</p>}
          <p>Two Fenland homes matched the Fenland Bins app service. Seven holiday changes agreed with the <a href="https://www.fenland.gov.uk/article/19025/Accessing-Council-services-over-Christmas-and-New-Year">council timetable</a>.</p>
          <p>Epsom and Ewell · We checked both regular Thursday services by property reference. The <a href="https://www.epsom-ewell.gov.uk/christmas-and-new-year-collections-1">council timetable</a> moves 24 December to Wednesday 23 December. Collections on 31 December stay on Thursday.</p>
          <p>Hyndburn, South Ayrshire and Canterbury · We checked a sample home in each area by property reference with <a href="https://mybin.day/">MY BIN.DAY</a>. Another home in CT1 3YE returned no dates. In South Ayrshire, follow any letter for your home ahead of the <a href="https://www.south-ayrshire.gov.uk/article/26037/">holiday timetable</a>.</p>
          <p>Havering · The <a href="https://portal.havering.gov.uk/Process-Waste-Address-CD/?type=CD">council portal</a> confirmed all eight rubbish and recycling entries for one home in RM2 5QB. Another address returned no dates in either service.</p>
          {today<=checkedThrough.E06000017 && <p>Rutland · Choose your normal weekday and <a href="https://www.rutland.gov.uk/bins-waste-recycling/find-your-bin-collection-day">council calendar</a>. Match the previous bin colour or choose food only. Both rounds share food dates for each weekday. Some Exton postcodes have a Monday suggestion. Green bins require a subscription and are estimated from 15 February. Individual homes are unconfirmed.</p>}
          <p>Pendle · One home each in BB12 9DA and BB9 8AZ matched Zones 9 and 10. <a href="https://pendlebins.co.uk/">Pendle Bins</a> assigned each whole postcode to the same zone as the selected home. The <a href="https://www.pendle.gov.uk/downloads/download/3061/recycling_calendars">council calendars</a> confirm the Christmas changes. Check your zone if your street has different rounds.</p>
          <p>Somerset · Food, recycling and rubbish matched <a href="https://mybin.day/bin-collection-days/somerset">MY BIN.DAY</a> at one TA6 4EW home. The Taunton sample differed. Check your usual weekday for <a href="https://www.somerset.gov.uk/news/christmas-2026-check-your-recycling-and-rubbish-collection-ahead-of-the-break/">holiday changes</a>.</p>
          <p>Sunderland · Six homes across SR3 2DD, SR3 3EN, NE38 9JB and NE38 9HW matched the <a href="https://wasteandrecycling.sunderland.gov.uk/">council calendar</a>. We checked household waste and mixed recycling. Other services are separate.</p>
          <p>Caerphilly, Fife, West Berkshire, Swale, Stirling and East Ayrshire · We compared sample homes with <a href="https://mybin.day/">MY BIN.DAY</a>. Swale food dates are reminders. East Ayrshire’s <a href="https://www.east-ayrshire.gov.uk/Housing/RubbishAndRecycling/Collection-days/bin-collections-christmas-new-year.aspx">holiday timetable</a> moves Christmas Day collections to Sunday 27 December.</p>
          <p>Tower Hamlets · Three household checks. Christmas changes use the <a href="https://www.towerhamlets.gov.uk/News_events/2026/December/Service-updates-between-Christmas-and-the-new-year.aspx">borough timetable</a> when the printed day and date disagree and later visits confirm the usual weekday. Some New Year dates conflict and are omitted. Signed street times are separate.</p>
          <p>Lewisham · At SE6 4EZ, refuse, food, recycling and garden waste matched the Tuesday round after the 22 December visit moved to Monday 21 December. At SE12 9TA only food and recycling were listed.</p>
          <p>Kirklees showed two property dates and 50 later visits from the matching printed timetable. Two Powys properties matched the council calendar. For Blaby and North Norfolk we compared upcoming collections with UK Bin Day for one property each.</p>
          <p>Automated checks run separately. They test individual services and can miss problems with specific addresses.</p>
          {loadFailed && <p role="alert">Automated check results are unavailable. The browser checks are still shown.</p>}
          <p><a href="https://www.surreylgrhub.gov.uk/frequently-asked-questions">Surrey changes</a> from 1 April 2027. Each of the 11 collection areas shows its successor council.</p>
        </div>
        <nav className="s-jump" aria-label="Jump to country">
          {COUNTRY_ORDER.map(country=>(
            <a key={country} href={`#${country}`} className="s-jump-link">
              {COUNTRY_FLAG[country]} {countryLabel(country)}
              <small>{areas.filter(a=>a.country===country).length}</small>
            </a>
          ))}
        </nav>
        {COUNTRY_ORDER.map(country=>{
          const rows=areas.filter(a=>a.country===country);
          return (
            <section key={country} id={country} className="s-country">
              <h2 className="k-section-title">
                <span>{COUNTRY_FLAG[country]} {countryLabel(country)}</span>
                <small>{rows.filter(a=>a.result==='verified').length} of {rows.length} checked</small>
              </h2>
              <div className="k-card s-list">
                <div className="s-row s-row--head" aria-hidden>
                  <span>Collection area</span><span>Automated test</span><span>Last run</span><span>Browser check</span>
                </div>
                <ul>
                  {rows.map(({code,name,result,check})=>{
                    const sc=RESULTS[result];
                    const area=surreyAreas[code as keyof typeof surreyAreas];
                    const ran=check?.active && check.last_scraped;
                    const status=loadFailed?'Unavailable':!check?'No test record':!check.active?'Inactive':ran?checks[check.scrape_status]:'No test yet';
                    return (
                      <li key={code} className="s-row" id={code}>
                        <span className="s-name">{name}
                          {area && <small>{area[0]} Council{today<surreyStart?' from April 2027':''}</small>}
                        </span>
                        <span className="s-method">Test · {status}</span>
                        <span className="s-when">{ran?relativeTime(ran):'—'}</span>
                        <span><span className={`s-pill s-pill--${sc.tone}`}>
                          <i className={`s-dot s-dot--${sc.tone}`} aria-hidden />{sc.label}
                        </span></span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </section>
          );
        })}
      </main>

      <footer className="k-footer k-footer--wide">
        <span>Browser checks through {auditDate}.</span>
        <span className="k-footer-links">
          <TipLink className="k-link k-tip" />
          <Link href="/" className="k-link">← Look up a postcode</Link>
        </span>
      </footer>
    </div>
  );
}
