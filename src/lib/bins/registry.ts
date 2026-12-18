import {wiganPicker,northSomersetPicker} from './adapters/postcode-calendar';
import {residentCode} from './resident-rounds';
import {harboroughAdapter} from './adapters/harborough';
import {castlePointAdapter} from './adapters/castle-point';
import {hertsmereAdapter} from './adapters/hertsmere';
import {westLancashireAdapter} from './adapters/west-lancashire';
import {guildfordAdapter} from './adapters/guildford';
import { northKestevenAdapter } from './adapters/north-kesteven';
import { southDerbyshireAdapter } from './adapters/south-derbyshire';
import { ribbleValleyAdapter } from './adapters/ribble-valley';
import { moleValleyAdapter } from './adapters/mole-valley';
import { hastingsAdapter } from './adapters/hastings';
import { folkestoneHytheAdapter } from './adapters/folkestone-hythe';
import { uttlesfordAdapter } from './adapters/uttlesford';
import { southStaffordshireAdapter } from './adapters/south-staffordshire';
import { northDevonAdapter, watfordAdapter } from './adapters/property-calendar';
import { torridgeAdapter } from './adapters/torridge';
import { southValeAdapter } from './adapters/south-vale';
import { localLookup } from './local';
import { lincolnAdapter } from './adapters/lincoln';
import { rotherAdapter } from './adapters/rother';
import { storedOnly } from './stored-only';
// ── Welsh councils ─────────────────────────────────────────────────────────
import { powysAdapter }                from './adapters/powys';
import { cardiffAdapter }              from './adapters/cardiff';
import { swanseaAdapter }              from './adapters/swansea';
import { rhonddaCynonTafAdapter }      from './adapters/rhondda-cynon-taf';
import { caerphillyAdapter }           from './adapters/caerphilly';
import { carmarthenshireAdapter }      from './adapters/carmarthenshire';
import { flintshireAdapter }           from './adapters/flintshire';
import { newportAdapter }              from './adapters/newport';
import { bridgendAdapter }             from './adapters/bridgend';
import { neathPortTalbotAdapter }      from './adapters/neath-port-talbot';
import { wrexhamAdapter }              from './adapters/wrexham';
import { conwyAdapter }                from './adapters/conwy';
import { pembrokeshireAdapter }        from './adapters/pembrokeshire';
import { gwyneddAdapter }              from './adapters/gwynedd';
import { valeOfGlamorganAdapter }      from './adapters/vale-of-glamorgan';
import { denbighshireAdapter }         from './adapters/denbighshire';
import { torfaenAdapter }              from './adapters/torfaen';
import { monmouthshireAdapter }        from './adapters/monmouthshire';
import { ceredigionAdapter }           from './adapters/ceredigion';
import { blaenauGwentAdapter }         from './adapters/blaenau-gwent';
import { isleOfAngleseyAdapter }       from './adapters/isle-of-anglesey';
import { merthyrTydfilAdapter }        from './adapters/merthyr-tydfil';

// ── Scottish councils ─────────────────────────────────────────────────────
import { doverAdapter } from './adapters/dover';
import { southHamsAdapter, westDevonAdapter } from './adapters/devon-collections';
import { cotswoldAdapter, deanAdapter, westOxonAdapter } from './adapters/gloucestershire-enquiry';
import { highPeakAdapter, moorlandsAdapter } from './adapters/peak-dashboard';
import { baberghAdapter, midSuffolkAdapter } from './adapters/suffolk-joint';
import { aberdeenAdapter }             from './adapters/aberdeen';
import { aberdeenshireAdapter }        from './adapters/aberdeenshire';
import { angusAdapter }                from './adapters/angus';
import { argyllButeAdapter }           from './adapters/argyll-bute';
import { clackmannanshireAdapter }     from './adapters/clackmannanshire';
import { dumfriesGallowayAdapter }     from './adapters/dumfries-galloway';
import { dundeeAdapter }               from './adapters/dundee';
import { eastAyrshireAdapter }         from './adapters/east-ayrshire';
import { eastDunbartonshireAdapter }   from './adapters/east-dunbartonshire';
import { eastLothianAdapter }          from './adapters/east-lothian';
import { eastRenfrewshireAdapter }     from './adapters/east-renfrewshire';
import { edinburghAdapter }            from './adapters/edinburgh';
import { falkirkAdapter }              from './adapters/falkirk';
import { fifeAdapter }                 from './adapters/fife';
import { glasgowAdapter }              from './adapters/glasgow';
import { highlandAdapter }             from './adapters/highland';
import { inverclydeAdapter }           from './adapters/inverclyde';
import { midlothianAdapter }           from './adapters/midlothian';
import { morayAdapter }                from './adapters/moray';
import { naHEileananSiarAdapter }      from './adapters/na-h-eileanan-siar';
import { northAyrshireAdapter }        from './adapters/north-ayrshire';
import { northLanarkshireAdapter }     from './adapters/north-lanarkshire';
import { orkneyAdapter }               from './adapters/orkney';
import { perthKinrossAdapter }         from './adapters/perth-kinross';
import { renfrewshireAdapter }         from './adapters/renfrewshire';
import { scottishBordersAdapter }      from './adapters/scottish-borders';
import { shetlandAdapter }             from './adapters/shetland';
import { southAyrshireAdapter }        from './adapters/south-ayrshire';
import { southLanarkshireAdapter }     from './adapters/south-lanarkshire';
import { stirlingAdapter }             from './adapters/stirling';
import { westDunbartonshireAdapter }   from './adapters/west-dunbartonshire';
import { westLothianAdapter }          from './adapters/west-lothian';

// ── Northern Irish councils ───────────────────────────────────────────────
import { antrimNewtownabbeyAdapter }        from './adapters/antrim-newtownabbey';
import { ardsNorthDownAdapter }             from './adapters/ards-north-down';
import { armaghBanbridgeCraigavonAdapter }  from './adapters/armagh-banbridge-craigavon';
import { belfastAdapter }                   from './adapters/belfast';
import { causewayCoastGlensAdapter }        from './adapters/causeway-coast-glens';
import { derryStrabaneAdapter }             from './adapters/derry-strabane';
import { fermanaghOmaghAdapter }            from './adapters/fermanagh-omagh';
import { lisburnCastlereaughAdapter }       from './adapters/lisburn-castlereagh';
import { midEastAntrimAdapter }             from './adapters/mid-east-antrim';
import { midUlsterAdapter }                 from './adapters/mid-ulster';
import { newryMourneDownAdapter }           from './adapters/newry-mourne-down';

import { southCambridgeshireAdapter }  from './adapters/south-cambridgeshire';
import { huntingdonshireAdapter }      from './adapters/huntingdonshire';
import { eastHertfordshireAdapter }    from './adapters/east-hertfordshire';
import { dacorumAdapter }              from './adapters/dacorum';

import { ipswichAdapter }              from './adapters/ipswich';
import { tendringAdapter }             from './adapters/tendring';
import { braintreeAdapter }            from './adapters/braintree';
import { eppingForestAdapter }         from './adapters/epping-forest';

import { eastSuffolkAdapter }          from './adapters/east-suffolk';
import { westSuffolkAdapter }          from './adapters/west-suffolk';
import { brecklandAdapter }            from './adapters/breckland';
import { thanetAdapter }               from './adapters/thanet';

import { ashfordAdapter }              from './adapters/ashford';
import { sevenoaksAdapter }            from './adapters/sevenoaks';
import { tunbridgeWellsAdapter }       from './adapters/tunbridge-wells';

import { kingsLynnWestNorfolkAdapter } from './adapters/kings-lynn-west-norfolk';
import { welwynHatfieldAdapter }       from './adapters/welwyn-hatfield';
import { dartfordAdapter }             from './adapters/dartford';
import { stevenageAdapter }            from './adapters/stevenage';

import { graveshamAdapter }            from './adapters/gravesham';
import { rushmoorAdapter }             from './adapters/rushmoor';
import { hartAdapter }                 from './adapters/hart';

import { eastbourneAdapter }           from './adapters/eastbourne-lewes';
import { lewesAdapter }                from './adapters/eastbourne-lewes';
import { harlowAdapter }               from './adapters/harlow';

import { maldonAdapter }               from './adapters/maldon';
import { rochfordAdapter }             from './adapters/rochford';
import { northNorfolkAdapter }         from './adapters/north-norfolk';
import { broxbourneAdapter }           from './adapters/broxbourne';

import { southendOnSeaAdapter }        from './adapters/southend-on-sea';
import { northWarwickshireAdapter }    from './adapters/north-warwickshire';

// ── English councils — London ──────────────────────────────────────────────
import { barkingDagenhamAdapter }      from './adapters/barking-dagenham';
import { barnetAdapter }               from './adapters/barnet';
import { bexleyAdapter }               from './adapters/bexley';
import { brentAdapter }                from './adapters/brent';
import { bromleyAdapter }              from './adapters/bromley';
import { camdenAdapter }               from './adapters/camden';
import { croydonAdapter }              from './adapters/croydon';
import { ealingAdapter }               from './adapters/ealing';
import { enfieldAdapter }              from './adapters/enfield';
import { greenwichAdapter }            from './adapters/greenwich';
import { hackneyAdapter }              from './adapters/hackney';
import { hammersmithFulhamAdapter }    from './adapters/hammersmith-fulham';
import { haringeyAdapter }             from './adapters/haringey';
import { harrowAdapter }               from './adapters/harrow';
import { haveringAdapter }             from './adapters/havering';
import { hillingdonAdapter }           from './adapters/hillingdon';
import { hounslowAdapter }             from './adapters/hounslow';
import { islingtonAdapter }            from './adapters/islington';
import { kensingtonChelseaAdapter }    from './adapters/kensington-chelsea';
import { kingstonAdapter }             from './adapters/kingston';
import { lambethAdapter }              from './adapters/lambeth';
import { lewishamAdapter }             from './adapters/lewisham';
import { mertonAdapter }               from './adapters/merton';
import { newhamAdapter }               from './adapters/newham';
import { redbridgeAdapter }            from './adapters/redbridge';
import { richmondAdapter }             from './adapters/richmond';
import { southwarkAdapter }            from './adapters/southwark';
import { suttonAdapter }               from './adapters/sutton';
import { towerHamletsAdapter }         from './adapters/tower-hamlets';
import { walthamForestAdapter }        from './adapters/waltham-forest';
import { wandsworthAdapter }           from './adapters/wandsworth';
import { westminsterAdapter }          from './adapters/westminster';

import { charnwoodAdapter }            from './adapters/charnwood';
import { eastCambsAdapter } from './adapters/east-cambridgeshire';
import { warringtonAdapter } from './adapters/warrington';
import { plymouthAdapter } from './adapters/plymouth';
import { waverleyAdapter } from './adapters/waverley';
import { lancasterAdapter }            from './adapters/lancaster';
import { gloucesterAdapter }           from './adapters/gloucester';
import { wealdenAdapter }              from './adapters/wealden';

import { horshamAdapter }              from './adapters/horsham';
import { reigateBansteadAdapter }      from './adapters/reigate-banstead';
import { elmbridgeAdapter }            from './adapters/elmbridge';
import { tonbridgeMallingAdapter }     from './adapters/tonbridge-malling';

import { newForestAdapter }            from './adapters/new-forest';
import { cherwellAdapter }             from './adapters/cherwell';
import { eastDevonAdapter }            from './adapters/east-devon';
import { teignbridgeAdapter }          from './adapters/teignbridge';

import { testValleyAdapter }           from './adapters/test-valley';
import { winchesterAdapter }           from './adapters/winchester';
import { eastHampshireAdapter }        from './adapters/east-hampshire';
import { crawleyAdapter }              from './adapters/crawley';

import { cheltenhamAdapter }           from './adapters/cheltenham';
import { stroudAdapter }               from './adapters/stroud';
import { tewkesburyAdapter }           from './adapters/tewkesbury';
import { wyreForestAdapter }           from './adapters/wyre-forest';

import { farehamAdapter }              from './adapters/fareham';

import { chorleyAdapter }              from './adapters/chorley-south-ribble';
import { southRibbleAdapter }          from './adapters/chorley-south-ribble';
import { wyreAdapter }                 from './adapters/wyre';
import { blabyAdapter }                from './adapters/blaby';

import { runnymedeAdapter }            from './adapters/runnymede';
import { spelthorneAdapter }           from './adapters/spelthorne';
import { tandridgeAdapter }            from './adapters/tandridge';

import { midDevonAdapter }             from './adapters/mid-devon';
import { threeRiversAdapter }          from './adapters/three-rivers';
import { epsomAndEwellAdapter }        from './adapters/epsom-and-ewell';
import { surreyHeathAdapter }          from './adapters/surrey-heath';

import { gosportAdapter }              from './adapters/gosport';
import { torbayAdapter }               from './adapters/torbay';
import { somersetAdapter }             from './adapters/somerset';

// ── English councils — Greater Manchester ──────────────────────────────────
import { boltonAdapter }               from './adapters/bolton';
import { buryAdapter }                 from './adapters/bury';
import { manchesterAdapter }           from './adapters/manchester';
import { oldhamAdapter }               from './adapters/oldham';
import { rochdaleAdapter }             from './adapters/rochdale';
import { salfordAdapter }              from './adapters/salford';
import { stockportAdapter }            from './adapters/stockport';
import { tamesideAdapter }             from './adapters/tameside';
import { traffordAdapter }             from './adapters/trafford';

import { cheshireEastAdapter }         from './adapters/cheshire-east';
import { cheshireWestAdapter }         from './adapters/cheshire-west';
import { telfordWrekinAdapter }        from './adapters/telford-wrekin';
import { herefordshireAdapter }        from './adapters/herefordshire';

// ── English councils — West Midlands ──────────────────────────────────────
import { birminghamAdapter }           from './adapters/birmingham';
import { coventryAdapter }             from './adapters/coventry';
import { dudleyAdapter }               from './adapters/dudley';
import { sandwellAdapter }             from './adapters/sandwell';
import { solihullAdapter }             from './adapters/solihull';
import { walsallAdapter }              from './adapters/walsall';
import { wolvesCalendarAdapter }        from './adapters/wolverhampton-calendar';

import { cambridgeAdapter }            from './adapters/cambridge';
import { norwichAdapter }              from './adapters/norwich';
import { oxfordAdapter }               from './adapters/oxford';
import { stAlbansAdapter }             from './adapters/st-albans';

// ── English councils — Merseyside ─────────────────────────────────────────
import { knowsleyAdapter }             from './adapters/knowsley';
import { liverpoolAdapter }            from './adapters/liverpool';
import { seftonAdapter }               from './adapters/sefton';
import { stHelensAdapter }             from './adapters/st-helens';
import { wirralAdapter }               from './adapters/wirral';

import { northYorkshireAdapter }       from './adapters/north-yorkshire';
import { cumberlandAdapter }           from './adapters/cumberland';
import { westmorlandFurnessAdapter }   from './adapters/westmorland-furness';
import { blackburnAdapter }            from './adapters/blackburn';
import { blackpoolAdapter }            from './adapters/blackpool';

// ── English councils — Tyne & Wear ────────────────────────────────────────
import { gatesheadAdapter }            from './adapters/gateshead';
import { newcastleAdapter }            from './adapters/newcastle';
import { northTynesideAdapter }        from './adapters/north-tyneside';
import { southTynesideAdapter }        from './adapters/south-tyneside';
import { sunderlandAdapter }           from './adapters/sunderland';

// ── English councils — West Yorkshire ─────────────────────────────────────
import { bradfordAdapter }             from './adapters/bradford';
import { calderdaleAdapter }           from './adapters/calderdale';
import { brentwoodAdapter } from './adapters/brentwood';
import { pendleAdapter } from './adapters/pendle';
import { rossendaleAdapter } from './adapters/rossendale';
import { nuneatonAdapter } from './adapters/nuneaton';
import { kirkleesAdapter }             from './adapters/kirklees';
import { leedsAdapter }                from './adapters/leeds';
import { wakefieldAdapter }            from './adapters/wakefield';

import { arunAdapter }                 from './adapters/arun';
import { midSussexAdapter }            from './adapters/mid-sussex';
import { maidstoneAdapter }            from './adapters/maidstone';

import { warwickAdapter }              from './adapters/warwick';
import { newarkSherwoodAdapter }       from './adapters/newark-sherwood';
import { bromsgroveAdapter, redditchAdapter } from './adapters/bromsgrove-redditch';
import { norfolkJointAdapter } from './adapters/norfolk-joint';
import { lichfieldAdapter }            from './adapters/lichfield';

import { southKestevenAdapter }        from './adapters/south-kesteven';
import { staffordAdapter }             from './adapters/stafford';
import { northHertfordshireAdapter }   from './adapters/north-hertfordshire';
import { wychavonAdapter, malvernHillsAdapter, worcesterAdapter }             from './adapters/wychavon';

import { amberValleyAdapter }          from './adapters/amber-valley';
import { rushcliffeAdapter }           from './adapters/rushcliffe';
import { newcastleUnderLymeAdapter }   from './adapters/newcastle-under-lyme';
import { eastStaffsPicker }    from './adapters/east-staffs-picker';

import { ashfieldAdapter }             from './adapters/ashfield';
import { mansfieldAdapter }            from './adapters/mansfield';
import { gedlingAdapter }              from './adapters/gedling';
import { erewashAdapter }              from './adapters/erewash';

import { hinckleyBosworthAdapter }     from './adapters/hinckley-bosworth';
import { northWestLeicestershireAdapter }from './adapters/north-west-leicestershire';
import { chesterfieldAdapter }         from './adapters/chesterfield';
import { rugbyAdapter }                from './adapters/rugby';

import { westLindseyAdapter }          from './adapters/west-lindsey';
import { meltonAdapter }               from './adapters/melton';

import { oadbyAndWigstonAdapter }      from './adapters/oadby-and-wigston';
import { cannockChaseAdapter }         from './adapters/cannock-chase';

import { derbyshireDalesAdapter }      from './adapters/derbyshire-dales';
import { broxtoweAdapter }             from './adapters/broxtowe';
import { hyndburnAdapter }             from './adapters/hyndburn';

// ── English councils — South Yorkshire ────────────────────────────────────
import { barnsleyAdapter }             from './adapters/barnsley';
import { doncasterAdapter }            from './adapters/doncaster';
import { rotherhamAdapter }            from './adapters/rotherham';
import { sheffieldAdapter }            from './adapters/sheffield';

import { shropshireAdapter }           from './adapters/shropshire';

// ── English councils — South West ─────────────────────────────────────────
import { bathAndNesAdapter }           from './adapters/bath-and-nes';
import { bristolAdapter }              from './adapters/bristol';
import { alternatingRounds } from './adapters/alternating-rounds';
import { cityOfLondonAdapter } from './adapters/city-of-london';
import { fenlandAdapter } from './adapters/fenland';
import { scillyAdapter } from './adapters/scilly';
import { cornwallAdapter }             from './adapters/cornwall';
import { southGloucestershireAdapter } from './adapters/south-gloucestershire';
import { swindonAdapter }              from './adapters/swindon';

import { dorsetAdapter }               from './adapters/dorset';
import { bournemouthChristchurchPooleAdapter }from './adapters/bournemouth-christchurch-poole';
import { wiltshireAdapter }            from './adapters/wiltshire';

import { basingstokeDeaneAdapter }     from './adapters/basingstoke-deane';
import { adurAdapter, worthingAdapter } from './adapters/adur-worthing';
import { exeterAdapter }               from './adapters/exeter';

// ── English councils — South East ─────────────────────────────────────────
import { bracknellForestAdapter }      from './adapters/bracknell-forest';
import { brightonHoveAdapter }         from './adapters/brighton-hove';
import { isleOfWightAdapter }          from './adapters/isle-of-wight';
import { medwayAdapter }               from './adapters/medway';
import { portsmouthAdapter }           from './adapters/portsmouth';
import { readingAdapter }              from './adapters/reading';
import { sloughAdapter }               from './adapters/slough';
import { southamptonAdapter }          from './adapters/southampton';
import { westBerkshireAdapter }        from './adapters/west-berkshire';
import { windsorMaidenheadAdapter }    from './adapters/windsor-maidenhead';
import { wokinghamAdapter }            from './adapters/wokingham';

import { basildonAdapter }             from './adapters/basildon';
import { chelmsfordAdapter }           from './adapters/chelmsford';
import { colchesterAdapter }           from './adapters/colchester';

// ── English councils — Midlands & East ────────────────────────────────────
import { bedfordAdapter }              from './adapters/bedford';
import { centralBedfordshireAdapter }  from './adapters/central-bedfordshire';
import { derbyAdapter }                from './adapters/derby';
import { leicesterAdapter }            from './adapters/leicester';
import { lutonAdapter }                from './adapters/luton';
import { miltonKeynesAdapter }         from './adapters/milton-keynes';
import { nottinghamAdapter }           from './adapters/nottingham';
import { peterboroughAdapter }         from './adapters/peterborough';
import { stokeAdapter }                from './adapters/stoke';

// ── English councils — North ───────────────────────────────────────────────
import { countyDurhamAdapter }         from './adapters/county-durham';
import { darlingtonAdapter }           from './adapters/darlington';
import { eastRidingAdapter }           from './adapters/east-riding';
import { hartlepoolAdapter }           from './adapters/hartlepool';
import { hullAdapter }                 from './adapters/hull';
import { middlesbroughAdapter }        from './adapters/middlesbrough';
import { northumberlandAdapter }       from './adapters/northumberland';
import { redcarClevelandAdapter }      from './adapters/redcar-cleveland';
import { stocktonAdapter }             from './adapters/stockton';
import { yorkAdapter }                 from './adapters/york';

import { northNorthamptonshireAdapter }from './adapters/north-northamptonshire';
import { westNorthamptonshireAdapter } from './adapters/west-northamptonshire';
import { northEastLincolnshireAdapter }from './adapters/north-east-lincolnshire';
import { northLincolnshireAdapter }    from './adapters/north-lincolnshire';
import { thurrockAdapter }             from './adapters/thurrock';

import type { BinAdapter }             from './adapters/base';

const registry: Record<string, BinAdapter> = {
  // ── Scotland ─────────────────────────────────────────────────────────────
  'E07000108': doverAdapter,
  'E07000044': southHamsAdapter,
  'E07000047': westDevonAdapter,
  'E07000079': cotswoldAdapter,
  'E07000080': deanAdapter,
  'E07000181': westOxonAdapter,
  'E07000209': guildfordAdapter,
  'E07000127': westLancashireAdapter,
  'E07000037': highPeakAdapter,
  'E07000198': moorlandsAdapter,
  'E07000200': baberghAdapter,
  'E07000203': midSuffolkAdapter,
  'S12000033': aberdeenAdapter,           // Aberdeen City
  'S12000034': aberdeenshireAdapter,      // Aberdeenshire
  'S12000041': angusAdapter,              // Angus
  'S12000035': argyllButeAdapter,         // Argyll and Bute
  'S12000005': clackmannanshireAdapter,   // Clackmannanshire
  'S12000006': dumfriesGallowayAdapter,   // Dumfries and Galloway
  'S12000042': dundeeAdapter,             // Dundee City
  'S12000008': eastAyrshireAdapter,       // East Ayrshire
  'S12000045': eastDunbartonshireAdapter, // East Dunbartonshire
  'S12000010': eastLothianAdapter,        // East Lothian
  'S12000011': eastRenfrewshireAdapter,   // East Renfrewshire
  'S12000036': edinburghAdapter,          // City of Edinburgh
  'S12000014': falkirkAdapter,            // Falkirk
  'S12000047': fifeAdapter,               // Fife (new GSS post-2019 boundary review)
  'S12000049': glasgowAdapter,            // Glasgow City (new GSS post-2019)
  'S12000017': highlandAdapter,           // Highland
  'S12000018': inverclydeAdapter,         // Inverclyde
  'S12000019': midlothianAdapter,         // Midlothian
  'S12000020': morayAdapter,              // Moray
  'S12000013': naHEileananSiarAdapter,    // Na h-Eileanan Siar
  'S12000021': northAyrshireAdapter,      // North Ayrshire
  'S12000050': northLanarkshireAdapter,   // North Lanarkshire (new GSS post-2019)
  'S12000023': orkneyAdapter,             // Orkney Islands
  'S12000048': perthKinrossAdapter,       // Perth and Kinross (new GSS post-2019)
  'S12000038': renfrewshireAdapter,       // Renfrewshire
  'S12000026': scottishBordersAdapter,    // Scottish Borders
  'S12000027': shetlandAdapter,           // Shetland Islands
  'S12000028': southAyrshireAdapter,      // South Ayrshire
  'S12000029': southLanarkshireAdapter,   // South Lanarkshire
  'S12000030': stirlingAdapter,           // Stirling
  'S12000039': westDunbartonshireAdapter, // West Dunbartonshire
  'S12000040': westLothianAdapter,        // West Lothian

  // ── Northern Ireland ──────────────────────────────────────────────────────
  'N09000001': antrimNewtownabbeyAdapter,       // Antrim and Newtownabbey
  'N09000011': ardsNorthDownAdapter,            // Ards and North Down
  'N09000002': armaghBanbridgeCraigavonAdapter, // Armagh City, Banbridge and Craigavon
  'N09000003': belfastAdapter,                  // Belfast
  'N09000004': causewayCoastGlensAdapter,       // Causeway Coast and Glens
  'N09000005': derryStrabaneAdapter,            // Derry City and Strabane
  'N09000006': fermanaghOmaghAdapter,           // Fermanagh and Omagh
  'N09000007': lisburnCastlereaughAdapter,      // Lisburn and Castlereagh
  'N09000008': midEastAntrimAdapter,            // Mid and East Antrim
  'N09000009': midUlsterAdapter,                // Mid Ulster
  'N09000010': newryMourneDownAdapter,          // Newry, Mourne and Down

  // ── Wales ────────────────────────────────────────────────────────────────
  'W06000023': powysAdapter,              // Powys
  'W06000015': cardiffAdapter,            // Cardiff
  'W06000011': swanseaAdapter,            // Swansea
  'W06000016': rhonddaCynonTafAdapter,    // Rhondda Cynon Taf
  'W06000018': caerphillyAdapter,         // Caerphilly
  'W06000010': carmarthenshireAdapter,    // Carmarthenshire
  'W06000005': flintshireAdapter,         // Flintshire
  'W06000022': newportAdapter,            // Newport
  'W06000013': bridgendAdapter,           // Bridgend
  'W06000012': neathPortTalbotAdapter,    // Neath Port Talbot
  'W06000006': wrexhamAdapter,            // Wrexham
  'W06000003': conwyAdapter,              // Conwy
  'W06000009': pembrokeshireAdapter,      // Pembrokeshire
  'W06000002': gwyneddAdapter,            // Gwynedd
  'W06000014': valeOfGlamorganAdapter,    // Vale of Glamorgan
  'W06000004': denbighshireAdapter,       // Denbighshire
  'W06000020': torfaenAdapter,            // Torfaen
  'W06000021': monmouthshireAdapter,      // Monmouthshire
  'W06000008': ceredigionAdapter,         // Ceredigion
  'W06000019': blaenauGwentAdapter,       // Blaenau Gwent
  'W06000001': isleOfAngleseyAdapter,     // Isle of Anglesey
  'W06000024': merthyrTydfilAdapter,      // Merthyr Tydfil

  'E07000012': southCambridgeshireAdapter,// South Cambridgeshire
  'E07000011': huntingdonshireAdapter,    // Huntingdonshire
  'E07000242': eastHertfordshireAdapter,  // East Hertfordshire
  'E07000096': dacorumAdapter,            // Dacorum

  'E07000202': ipswichAdapter,            // Ipswich
  'E07000076': tendringAdapter,           // Tendring
  'E07000067': braintreeAdapter,          // Braintree
  'E07000072': eppingForestAdapter,       // Epping Forest

  'E07000244': eastSuffolkAdapter,        // East Suffolk
  'E07000245': westSuffolkAdapter,        // West Suffolk
  'E07000143': brecklandAdapter,          // Breckland
  'E07000114': thanetAdapter,             // Thanet

  'E07000105': ashfordAdapter,            // Ashford
  'E07000111': sevenoaksAdapter,          // Sevenoaks
  'E07000116': tunbridgeWellsAdapter,     // Tunbridge Wells

  'E07000146': kingsLynnWestNorfolkAdapter,// King's Lynn and West Norfolk
  'E07000241': welwynHatfieldAdapter,     // Welwyn Hatfield
  'E07000107': dartfordAdapter,           // Dartford
  'E07000243': stevenageAdapter,          // Stevenage

  'E07000109': graveshamAdapter,          // Gravesham
  'E07000092': rushmoorAdapter,           // Rushmoor
  'E07000089': hartAdapter,               // Hart

  'E07000061': eastbourneAdapter,         // Eastbourne
  'E07000063': lewesAdapter,              // Lewes
  'E07000073': harlowAdapter,             // Harlow

  'E07000074': maldonAdapter,             // Maldon
  'E07000075': rochfordAdapter,           // Rochford
  'E07000147': northNorfolkAdapter,       // North Norfolk
  'E07000095': broxbourneAdapter,         // Broxbourne

  'E06000033': southendOnSeaAdapter,      // Southend-on-Sea
  'E07000218': northWarwickshireAdapter,  // North Warwickshire

  // ── London ───────────────────────────────────────────────────────────────
  'E09000002': barkingDagenhamAdapter,    // Barking and Dagenham
  'E09000003': barnetAdapter,             // Barnet
  'E09000004': bexleyAdapter,             // Bexley
  'E09000005': brentAdapter,              // Brent
  'E09000006': bromleyAdapter,            // Bromley
  'E09000007': camdenAdapter,             // Camden
  'E09000008': croydonAdapter,            // Croydon
  'E09000009': ealingAdapter,             // Ealing
  'E09000010': enfieldAdapter,            // Enfield
  'E09000011': greenwichAdapter,          // Greenwich
  'E09000012': hackneyAdapter,            // Hackney
  'E09000013': hammersmithFulhamAdapter,  // Hammersmith and Fulham
  'E09000014': haringeyAdapter,           // Haringey
  'E09000015': harrowAdapter,             // Harrow
  'E09000016': haveringAdapter,           // Havering
  'E09000017': hillingdonAdapter,         // Hillingdon
  'E09000018': hounslowAdapter,           // Hounslow
  'E09000019': islingtonAdapter,          // Islington
  'E09000020': kensingtonChelseaAdapter,  // Kensington and Chelsea
  'E09000021': kingstonAdapter,           // Kingston upon Thames
  'E09000022': lambethAdapter,            // Lambeth
  'E09000023': lewishamAdapter,           // Lewisham
  'E09000024': mertonAdapter,             // Merton
  'E09000025': newhamAdapter,             // Newham
  'E09000026': redbridgeAdapter,          // Redbridge
  'E09000027': richmondAdapter,           // Richmond upon Thames
  'E09000028': southwarkAdapter,          // Southwark
  'E09000029': suttonAdapter,             // Sutton
  'E09000030': towerHamletsAdapter,       // Tower Hamlets
  'E09000031': walthamForestAdapter,      // Waltham Forest
  'E09000032': wandsworthAdapter,         // Wandsworth
  'E09000033': westminsterAdapter,        // Westminster

  'E07000130': charnwoodAdapter,          // Charnwood
  'E07000009': eastCambsAdapter,
  'E06000007': warringtonAdapter,
  'E06000026': plymouthAdapter,
  'E07000216': waverleyAdapter,
  'E07000121': lancasterAdapter,          // Lancaster
  'E07000081': gloucesterAdapter,         // Gloucester
  'E07000065': wealdenAdapter,            // Wealden

  'E07000227': horshamAdapter,            // Horsham
  'E07000211': reigateBansteadAdapter,    // Reigate and Banstead
  'E07000207': elmbridgeAdapter,          // Elmbridge
  'E07000115': tonbridgeMallingAdapter,   // Tonbridge and Malling

  'E07000091': newForestAdapter,          // New Forest
  'E07000177': cherwellAdapter,           // Cherwell
  'E07000040': eastDevonAdapter,          // East Devon
  'E07000045': teignbridgeAdapter,        // Teignbridge

  'E07000093': testValleyAdapter,         // Test Valley
  'E07000094': winchesterAdapter,         // Winchester
  'E07000085': eastHampshireAdapter,      // East Hampshire
  'E07000226': crawleyAdapter,            // Crawley

  'E07000078': cheltenhamAdapter,         // Cheltenham
  'E07000082': stroudAdapter,             // Stroud
  'E07000083': tewkesburyAdapter,         // Tewkesbury
  'E07000239': wyreForestAdapter,         // Wyre Forest

  'E07000043': northDevonAdapter,         // North Devon
  'E07000103': watfordAdapter,            // Watford
  'E07000139': northKestevenAdapter,
  'E07000039': southDerbyshireAdapter,
  'E07000124': ribbleValleyAdapter,
  'E07000210': moleValleyAdapter,
  'E07000062': hastingsAdapter,
  'E07000112': folkestoneHytheAdapter,
  'E07000131': harboroughAdapter,
  'E07000069': castlePointAdapter,
  'E07000098': hertsmereAdapter,
  'E07000077': uttlesfordAdapter,
  'E07000196': southStaffordshireAdapter,
  'E07000046': torridgeAdapter,           // Torridge
  'E07000179': southValeAdapter,          // South Oxfordshire
  'E07000180': southValeAdapter,          // Vale of White Horse
  'E07000138': lincolnAdapter,            // Lincoln
  'E07000064': rotherAdapter,             // Rother
  'E07000087': farehamAdapter,            // Fareham

  'E07000118': chorleyAdapter,            // Chorley
  'E07000126': southRibbleAdapter,        // South Ribble
  'E07000128': wyreAdapter,               // Wyre
  'E07000129': blabyAdapter,              // Blaby

  'E07000212': runnymedeAdapter,          // Runnymede
  'E07000213': spelthorneAdapter,         // Spelthorne
  'E07000215': tandridgeAdapter,          // Tandridge

  'E07000042': midDevonAdapter,           // Mid Devon
  'E07000102': threeRiversAdapter,        // Three Rivers
  'E07000208': epsomAndEwellAdapter,      // Epsom and Ewell
  'E07000214': surreyHeathAdapter,        // Surrey Heath

  'E07000088': gosportAdapter,            // Gosport
  'E06000027': torbayAdapter,             // Torbay
  'E06000066': somersetAdapter,           // Somerset

  // ── Greater Manchester ────────────────────────────────────────────────────
  'E08000001': boltonAdapter,             // Bolton
  'E08000002': buryAdapter,               // Bury
  'E08000003': manchesterAdapter,         // Manchester
  'E08000004': oldhamAdapter,             // Oldham
  'E08000005': rochdaleAdapter,           // Rochdale
  'E08000006': salfordAdapter,            // Salford
  'E08000007': stockportAdapter,          // Stockport
  'E08000008': tamesideAdapter,           // Tameside
  'E08000009': traffordAdapter,           // Trafford
  'E08000010': wiganPicker,              // Wigan

  'E06000049': cheshireEastAdapter,       // Cheshire East
  'E06000050': cheshireWestAdapter,       // Cheshire West and Chester
  'E06000020': telfordWrekinAdapter,      // Telford and Wrekin
  'E06000019': herefordshireAdapter,      // Herefordshire

  // ── West Midlands ─────────────────────────────────────────────────────────
  'E08000025': birminghamAdapter,         // Birmingham
  'E08000026': coventryAdapter,           // Coventry
  'E08000027': dudleyAdapter,             // Dudley
  'E08000028': sandwellAdapter,           // Sandwell
  'E08000029': solihullAdapter,           // Solihull
  'E08000030': walsallAdapter,            // Walsall
  'E08000031': wolvesCalendarAdapter,      // Wolverhampton

  'E07000008': cambridgeAdapter,          // Cambridge
  'E07000148': norwichAdapter,            // Norwich
  'E07000178': oxfordAdapter,             // Oxford
  'E07000240': stAlbansAdapter,           // St Albans

  // ── Merseyside ────────────────────────────────────────────────────────────
  'E08000011': knowsleyAdapter,           // Knowsley
  'E08000012': liverpoolAdapter,          // Liverpool
  'E08000014': seftonAdapter,             // Sefton
  'E08000013': stHelensAdapter,           // St Helens
  'E08000015': wirralAdapter,             // Wirral

  'E06000065': northYorkshireAdapter,     // North Yorkshire
  'E06000063': cumberlandAdapter,         // Cumberland
  'E06000064': westmorlandFurnessAdapter, // Westmorland and Furness
  'E06000008': blackburnAdapter,          // Blackburn with Darwen
  'E06000009': blackpoolAdapter,          // Blackpool

  // ── Tyne & Wear ───────────────────────────────────────────────────────────
  'E08000037': gatesheadAdapter,          // Gateshead (new GSS post-2019 boundary review)
  'E08000021': newcastleAdapter,          // Newcastle upon Tyne
  'E08000022': northTynesideAdapter,      // North Tyneside
  'E08000023': southTynesideAdapter,      // South Tyneside
  'E08000024': sunderlandAdapter,         // Sunderland

  // ── West Yorkshire ────────────────────────────────────────────────────────
  'E08000032': bradfordAdapter,           // Bradford
  'E08000033': calderdaleAdapter,         // Calderdale
  'E07000068': brentwoodAdapter,
  'E07000122': pendleAdapter,
  'E07000125': rossendaleAdapter,
  'E07000219': nuneatonAdapter,
  'E08000034': kirkleesAdapter,           // Kirklees
  'E08000035': leedsAdapter,              // Leeds
  'E08000036': wakefieldAdapter,          // Wakefield

  'E07000224': arunAdapter,               // Arun
  'E07000228': midSussexAdapter,          // Mid Sussex
  'E07000110': maidstoneAdapter,          // Maidstone

  'E07000222': warwickAdapter,            // Warwick
  'E07000175': newarkSherwoodAdapter,     // Newark and Sherwood
  'E07000144': norfolkJointAdapter,       // Broadland
  'E07000149': norfolkJointAdapter,       // South Norfolk
  'E07000199': lichfieldAdapter,          // Tamworth shares Lichfield's Bartec service
  'E07000194': lichfieldAdapter,          // Lichfield

  'E07000141': southKestevenAdapter,      // South Kesteven
  'E07000197': staffordAdapter,           // Stafford
  'E07000099': northHertfordshireAdapter, // North Hertfordshire
  'E07000234': bromsgroveAdapter,         // Bromsgrove
  'E07000236': redditchAdapter,           // Redditch
  'E07000235': malvernHillsAdapter,       // Malvern Hills
  'E07000237': worcesterAdapter,          // Worcester
  'E07000238': wychavonAdapter,           // Wychavon

  'E07000032': amberValleyAdapter,        // Amber Valley
  'E07000176': rushcliffeAdapter,         // Rushcliffe
  'E07000195': newcastleUnderLymeAdapter, // Newcastle-under-Lyme
  'E07000193': eastStaffsPicker,  // East Staffordshire

  'E07000170': ashfieldAdapter,           // Ashfield
  'E07000174': mansfieldAdapter,          // Mansfield
  'E07000173': gedlingAdapter,            // Gedling
  'E07000036': erewashAdapter,            // Erewash

  'E07000132': hinckleyBosworthAdapter,   // Hinckley and Bosworth
  'E07000134': northWestLeicestershireAdapter,// North West Leicestershire
  'E07000034': chesterfieldAdapter,       // Chesterfield
  'E07000220': rugbyAdapter,              // Rugby

  'E07000142': westLindseyAdapter,        // West Lindsey
  'E07000133': meltonAdapter,             // Melton

  'E07000135': oadbyAndWigstonAdapter,    // Oadby and Wigston
  'E07000192': cannockChaseAdapter,       // Cannock Chase

  'E07000035': derbyshireDalesAdapter,    // Derbyshire Dales
  'E07000172': broxtoweAdapter,           // Broxtowe
  'E07000120': hyndburnAdapter,           // Hyndburn

  // ── South Yorkshire ───────────────────────────────────────────────────────
  'E08000038': barnsleyAdapter,           // Barnsley (new GSS post-2019 boundary review)
  'E08000017': doncasterAdapter,          // Doncaster
  'E08000018': rotherhamAdapter,          // Rotherham
  'E08000039': sheffieldAdapter,          // Sheffield (new GSS post-2019 boundary review)

  'E06000051': shropshireAdapter,         // Shropshire

  // ── South West ────────────────────────────────────────────────────────────
  'E06000022': bathAndNesAdapter,         // Bath and North East Somerset
  'E06000023': bristolAdapter,            // Bristol
  'E07000090': alternatingRounds('E07000090'),
  'E06000017': alternatingRounds('E06000017'),
  'E09000001': cityOfLondonAdapter,
  'E07000010': fenlandAdapter,
  'E06000053': scillyAdapter,
  'E06000052': cornwallAdapter,           // Cornwall
  'E06000024': northSomersetPicker,      // North Somerset
  'E06000025': southGloucestershireAdapter, // South Gloucestershire
  'E06000030': swindonAdapter,            // Swindon

  'E06000059': dorsetAdapter,             // Dorset
  'E06000058': bournemouthChristchurchPooleAdapter,// Bournemouth, Christchurch and Poole
  'E06000054': wiltshireAdapter,          // Wiltshire

  'E07000084': basingstokeDeaneAdapter,   // Basingstoke and Deane
  'E07000223': adurAdapter,               // Adur
  'E07000229': worthingAdapter,           // Worthing
  'E07000041': exeterAdapter,             // Exeter

  // ── South East ────────────────────────────────────────────────────────────
  'E06000036': bracknellForestAdapter,    // Bracknell Forest
  'E06000043': brightonHoveAdapter,       // Brighton and Hove
  'E06000046': isleOfWightAdapter,        // Isle of Wight
  'E06000035': medwayAdapter,             // Medway
  'E06000044': portsmouthAdapter,         // Portsmouth
  'E06000038': readingAdapter,            // Reading
  'E06000039': sloughAdapter,             // Slough
  'E06000045': southamptonAdapter,        // Southampton
  'E06000037': westBerkshireAdapter,      // West Berkshire
  'E06000040': windsorMaidenheadAdapter,  // Windsor and Maidenhead
  'E06000041': wokinghamAdapter,          // Wokingham

  'E07000066': basildonAdapter,           // Basildon
  'E07000070': chelmsfordAdapter,         // Chelmsford
  'E07000071': colchesterAdapter,         // Colchester

  // ── Midlands & East ───────────────────────────────────────────────────────
  'E06000055': bedfordAdapter,            // Bedford
  'E06000056': centralBedfordshireAdapter, // Central Bedfordshire
  'E06000015': derbyAdapter,              // Derby
  'E06000016': leicesterAdapter,          // Leicester
  'E06000032': lutonAdapter,              // Luton
  'E06000042': miltonKeynesAdapter,       // Milton Keynes
  'E06000018': nottinghamAdapter,         // Nottingham
  'E06000031': peterboroughAdapter,       // Peterborough
  'E06000021': stokeAdapter,              // Stoke-on-Trent

  // ── North ─────────────────────────────────────────────────────────────────
  'E06000047': countyDurhamAdapter,       // County Durham
  'E06000005': darlingtonAdapter,         // Darlington
  'E06000011': eastRidingAdapter,         // East Riding of Yorkshire
  'E06000001': hartlepoolAdapter,         // Hartlepool
  'E06000010': hullAdapter,               // Kingston upon Hull
  'E06000002': middlesbroughAdapter,      // Middlesbrough
  'E06000057': northumberlandAdapter,     // Northumberland
  'E06000003': redcarClevelandAdapter,    // Redcar and Cleveland
  'E06000004': stocktonAdapter,           // Stockton-on-Tees
  'E06000014': yorkAdapter,               // York
  'E06000061': northNorthamptonshireAdapter,// North Northamptonshire
  'E06000062': westNorthamptonshireAdapter,// West Northamptonshire
  'E06000012': northEastLincolnshireAdapter,// North East Lincolnshire
  'E06000013': northLincolnshireAdapter,  // North Lincolnshire
  'E06000034': thurrockAdapter,           // Thurrock
};

export function getAdapter(gss_code: string): BinAdapter | null {
  // Hosted browser failures. Leave the private worker and stored path available.
  if (['E07000064','E08000010','E06000024','E07000193','E06000051','E06000025'].includes(gss_code) && !localLookup()) return null;
  // FCC rejected hosted navigation. Use only the independent open picker there.
  if(gss_code==='E07000131' && !localLookup())return null;
  if (storedOnly(gss_code)) return null;
  // The hosted RPC cannot supply property choices. Keep direct local and
  // stored lookups separate from the resident-selected estimate.
  if (residentCode(gss_code) && !localLookup()) return null; // Only residentAdapter may serve these hosted requests.
  if (gss_code==='E08000023' && !localLookup()) return alternatingRounds(gss_code);
  return registry[gss_code] ?? null;
}
