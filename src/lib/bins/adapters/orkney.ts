/**
 * Orkney Islands Council bin day adapter.
 * GSS: S12000023
 *
 * 27 collection areas (15 Mainland + 12 islands), each with a named
 * weekday. No UPRN or postcode API — schedules are at road/island level.
 *
 * Wired via staticMapAdapter: resolveLocality uses postcodes.io to pick
 * a road/locality hint, the area map narrows from there, and the
 * two-stream config emits general + recycling fortnightly entries for
 * the area's weekday.
 *
 * Area IDs sourced from orkney.gov.uk/mybins (May 2026).
 */

import { staticMapAdapter, type StaticArea } from '../factories/static-map';

export const GSS_CODE = 'S12000023';

type OrkneyStream = 'general' | 'recycling';

const AREAS: ReadonlyArray<StaticArea<OrkneyStream>> = [
  { id: '34123', name: 'Area 01 (Kirkwall North)', day: 'Monday',
    roads: ['albert street','ayre mills','ayre road','blackhill road','bridge street',
      'broad street','burgh road','burnmouth road','castle street','castleyards',
      'crowness crescent','crowness park','crowness place','crowness road','dakota road',
      'dunnets close','frasers close','garden street','garrison road','gladiator road',
      'grainbank road','grainepark','grainshore drive','grainshore road','great western road',
      'harbour street','hatston brae','hatston park','junction road','kirkwall pier',
      'main street','mill park road','mounthoolie lane','mounthoolie place',
      'quarryfield road','quoyangry road','scotts road','seafire road','shore street',
      'skua road','sommerville square','sparrowhawk road','st magnus lane','st olafs wynd',
      'sunnybank road','swordfish road','tankerness lane','victoria street','walls close',
      'west castle street','west tankerness lane','whitechapel'] },
  { id: '34122', name: 'Area 02 (Kirkwall Central)', day: 'Tuesday',
    roads: ['b9148','andersquoy','braedon court','busant drive','corse loan','crantit park',
      'eunson kloss','glaitness court','glaitness park','glaitness road','gold drive',
      'high street','holm branch road','hornersquoy','hornersquoy lane','jubilee court',
      'king harald kloss','langskaill place','liberator close','liberator court',
      'liberator drive','mcleod drive','muddisdale loan','muddisdale road','new scapa road',
      'nicolson street','old finstown road','old scapa road','orquil road',
      'peerie sea loan','phoenix terrace','pickaquoy drive','pickaquoy loan',
      'pickaquoy place','pickaquoy road','queen elizabeth way','scapa bay road',
      'scapa court','scapa crescent','soulisquoy loan','soulisquoy place',
      'st rognvalds way','sutherland court','sutherland park','sutherland place',
      'the crafty','the mound','upper crantit road','viking place','walliwall road',
      'wellington street','zetland road'] },
  { id: '34121', name: 'Area 03 (Kirkwall South)', day: 'Wednesday',
    roads: ['brandyquoy','bridge street wynd','broadsands road','buttquoy','pipersquoy',
      'quoybanks','highland park distillery','highland park houses'] },
  { id: '34120', name: 'Area 04 (Kirkwall East)', day: 'Thursday',
    roads: ['bellevue park','berstane loan','berstane lodge road','bignold park road',
      'burrian','deerness road','dundas crescent','grimsetter drive','inganess road',
      'meadow crescent','otterswick','park avenue','reid crescent','st rognvald street'] },
  { id: '34119', name: 'Area 05 (Kirkwall West)', day: 'Friday',
    roads: ['annfield crescent','annfield park','berstane road','bosquoy road',
      'papdale drive','weyland park','cromwell road'] },
  { id: '34118', name: 'Area 06 (St Ola / Holm / Deerness)', day: 'Monday',
    roads: ['a960','b9050','aikerskaill road','annfield road','biggings road',
      'grandon road','yinstay road'] },
  { id: '34117', name: 'Area 07 (Burray / South Ronaldsay North)', day: 'Tuesday',
    roads: ['a961','b9052','churchill causeway','italian chapel','lamb holm',
      'lynn crescent','watson drive'] },
  { id: '34116', name: 'Area 08 (South Ronaldsay)', day: 'Wednesday',
    roads: ['aikers road','back road','barswick road','braeburn court','brandyquoy road',
      'st margarets hope'] },
  { id: '34115', name: 'Area 09 (Stromness Town)', day: 'Monday',
    roads: ['alfred street','ashey lane','bank lane','boys lane','braehead road',
      'church road','citadel crescent','croval road','dundas street','ferry road',
      'franklin road','graham place','guardhouse','hoymansquoy','john street',
      'knockhall drive','lingmira road','manse lane','ness road','north end road',
      'outertown road','queen street','south end','springfield crescent','stank road',
      'warbeth road'] },
  { id: '34114', name: 'Area 10 (Stromness Rural)', day: 'Tuesday',
    roads: ['a965','a967','b9057','cairston drive','garson road','hillside road'] },
  { id: '34113', name: 'Area 11 (West Mainland)', day: 'Wednesday',
    roads: ['a966','b9056','b9055','linkshouse road','marwick road',
      'northside road','yesnaby road','brockan road','glower road','howe road',
      'swartland road'] },
  { id: '34112', name: 'Area 12 (Evie / Birsay)', day: 'Thursday',
    roads: ['a986','beaquoy','cloke','dale','durkadale','fidgarth','greeny',
      'hillhead','aikerness road','benlaw road','broch of gurness road'] },
  { id: '34111', name: 'Area 13 (Firth / Stenness)', day: 'Friday',
    roads: ['burness road','holland road'] },
  { id: '34110', name: 'Area 14 (Kirkwall South-West)', day: 'Thursday',
    roads: ['acre lea','buckles road','damsay view','grimond road',
      'jewadale drive','maitland place','seafield','bimbister road',
      'germiston road','knockhall road'] },
  { id: '34109', name: 'Area 15 (Stenness / Orphir)', day: 'Friday',
    roads: ['a964','aglath road','breck road','button road',
      'houton road','kirk park','linnadale road','waulkmill road'] },
  { id: '34096', name: 'Wyre',            day: 'Thursday',  roads: ['wyre'] },
  { id: '34097', name: 'Egilsay',         day: 'Thursday',  roads: ['egilsay'] },
  { id: '34098', name: 'Rousay',          day: 'Thursday',  roads: ['rousay'] },
  { id: '34099', name: 'Papa Westray',    day: 'Thursday',  roads: ['papa westray'] },
  { id: '34100', name: 'North Ronaldsay', day: 'Thursday',  roads: ['north ronaldsay'] },
  { id: '34101', name: 'Hoy',             day: 'Thursday',  roads: ['hoy'] },
  { id: '34102', name: 'Eday',            day: 'Wednesday', roads: ['eday'] },
  { id: '34103', name: 'Stronsay',        day: 'Thursday',  roads: ['stronsay'] },
  { id: '34104', name: 'Graemsay',        day: 'Tuesday',   roads: ['graemsay'] },
  { id: '34105', name: 'Flotta',          day: 'Tuesday',   roads: ['flotta'] },
  { id: '34106', name: 'Sanday',          day: 'Monday',    roads: ['sanday'] },
  { id: '34107', name: 'Westray',         day: 'Monday',    roads: ['westray'] },
  { id: '34108', name: 'Shapinsay',       day: 'Wednesday', roads: ['shapinsay'] },
];

async function resolveOrkneyLocality(postcode: string): Promise<string> {
  const res = await fetch(`https://api.postcodes.io/postcodes/${postcode}`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; BinBot/1.0)' },
  }).catch(() => null);
  if (!res?.ok) return '';
  const j = (await res.json().catch(() => null)) as {
    result?: { admin_ward?: string; parish?: string; admin_district?: string };
  } | null;
  return j?.result?.admin_ward ?? j?.result?.parish ?? j?.result?.admin_district ?? '';
}

export const orkneyAdapter = staticMapAdapter<OrkneyStream>({
  gss_code: GSS_CODE,
  areas: AREAS,
  resolveLocality: resolveOrkneyLocality,
  streams: [
    {
      key: 'general',
      bin_type: 'general',
      colour: 'grey',
      frequency: 'fortnightly',
      noteSuffix: 'Check orkney.gov.uk/mybins for specific dates.',
    },
    {
      key: 'recycling',
      bin_type: 'recycling',
      colour: 'blue',
      frequency: 'fortnightly',
      noteSuffix: 'Check orkney.gov.uk/mybins for specific dates.',
    },
  ],
});
