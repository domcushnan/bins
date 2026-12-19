import type {BinCollection} from './types';

export const flintshireGuide='https://www.flintshire.gov.uk/en/Resident/Bins-Recycling-and-Waste/Recycling.aspx';
export const flintshireRecycling:Container[]=[
  {kind:'box',colour:'blue',contents:'Glass bottles and jars'},
  {kind:'sack',colour:'silver',contents:'Cans, tins, plastic bottles and tubs, waxed cartons'},
  {kind:'sack',colour:'blue',contents:'Paper and cardboard'},
];

// https://waste.southhams.gov.uk/containerorder
export const southHamsGuide='https://zone.recycledevon.org/wp-content/uploads/A5-South-Hams-2025.pdf';
export const southHamsRecycling:Container[]=[
  {kind:'box',colour:null,contents:'Paper, glass bottles and jars'},
  {kind:'box',colour:null,contents:'Cardboard and cartons'},
  {kind:'sack',colour:'white',contents:'Plastic packaging, tins, cans, aerosols and foil'},
];

export const swatches = {
  black:'#1a1a1a', blue:'#1d4ed8', green:'#16a34a', brown:'#92400e', red:'#dc2626',
  'light grey':'#cbd5e1', lilac:'#c8a2c8', purple:'#7c3aed', grey:'#6b7280', gray:'#6b7280', yellow:'#ca8a04', orange:'#ea580c',
  white:'#e5e7eb', silver:'#9ca3af', aqua:'#19b8c2', burgundy:'#851e42', pink:'#db4787',
};
type Colour = keyof typeof swatches;
export type Container = {
  kind:'bin'|'box'|'caddy'|'sack';
  // null means the body colour is unspecified, even when the lid is known.
  colour:Colour|null;
  transparent?:true;
  lid?:Colour;
  contents:string;
  // One of two alternatives for the same service, never two visits.
  alternative?:Pick<Container,'kind'|'colour'|'lid'|'transparent'>;
};
// https://fdean.gov.uk/media/42yin2pg/waste-and-recycling-policy-2026.pdf
export const deanRecycling:(Container & {colour:Colour})[]=[
  {kind:'box',colour:'green',contents:'Plastic bottles, pots, tubs, trays, tins and cans'},
  {kind:'box',colour:'green',contents:'Glass bottles and jars, with textiles in a separate bag'},
  {kind:'sack',colour:'blue',contents:'Paper and cardboard'},
];
export const cotswoldGuide='https://www.cotswold.gov.uk/bins-and-recycling/what-to-put-in-your-bin/recycling-black-box-white-and-blue-bag/';
export const cotswoldRecycling:(Container & {colour:Colour})[]=[
  {kind:'box',colour:'black',contents:'Glass bottles and jars'},
  {kind:'box',colour:'black',contents:'Paper'},
  {kind:'sack',colour:'white',contents:'Plastic bottles, pots, tubs, tins and cans'},
  {kind:'sack',colour:'blue',contents:'Cardboard'},
];
export const bridgendGuide='https://www.bridgend.gov.uk/residents/recycling-and-waste/recycling-collections/';
export const bridgendRecycling:(Container & {colour:Colour})[]=[
  {kind:'sack',colour:'orange',contents:'Cardboard'},
  {kind:'sack',colour:'blue',contents:'Plastic, cans, aerosols and foil'},
  {kind:'sack',colour:'white',contents:'Paper'},
  {kind:'caddy',colour:'black',contents:'Glass bottles and jars'},
];
export const powysPolicy='https://en.powys.gov.uk/article/10358/Kerbside-Collection-Policy';
export const powysBoxes:(Container & {colour:Colour})[]=[
  {kind:'box',colour:'red',contents:'Plastics, cans and cartons'},
  {kind:'box',colour:'blue',contents:'Paper and card'},
  {kind:'box',colour:'aqua',contents:'Glass bottles and jars'},
];

export function swatch(value:string){
  if(!value)return undefined;
  const key=value.trim().toLowerCase();
  return Object.hasOwn(swatches,key)?swatches[key as Colour]:undefined;
}

// Council guidance describes the standard kerbside service. It cannot
// establish a household's round or the equipment at a communal bin store.
export function standardContainers(code:string,c:BinCollection):Container[]{
  // Aberdeen City standard kerbside bins. Communal facilities differ.
  // https://committees.aberdeencity.gov.uk/documents/s116856/Waste%20and%20recycling%20policy%20add.pdf
  // https://committees.aberdeencity.gov.uk/documents/s150012/APGWasteManagementRequirementsforNewDevelopments.pdf
  // Older Aberdeen cache entries omit dateSource. Require the exact service heading.
  if(code==='S12000033' && (c.dateSource===undefined||c.dateSource==='council')){
    const service=c.notes?.toLowerCase();
    if(c.bin_type==='recycling' && service==='mixed recycling bin')
      return [{kind:'bin',colour:null,lid:'blue',contents:'Mixed recycling'}];
    if(c.bin_type==='food' && service==='food and garden bin')
      return [{kind:'bin',colour:null,lid:'brown',contents:'Food and permitted garden waste'}];
    if(c.bin_type==='general' && (service==='general bin'||service==='general waste bin'))
      return [{kind:'bin',colour:'grey',contents:'General waste'}];
  }
  // Dumfries and Galloway names lid colours in the collection titles.
  if(code==='S12000006' && c.dateSource==='council'){
    if((c.bin_type==='general' && c.colour==='grey' && c.notes==='Non-recyclable waste') ||
       (c.bin_type==='recycling' && c.colour==='red' && c.notes==='Cans and plastics') ||
       (c.bin_type==='recycling' && c.colour==='blue' && c.notes==='Paper and cardboard'))
      return [{kind:'bin',colour:null,lid:c.colour,contents:c.notes}];
  }
  if(code==='W06000005'){
    if(c.bin_type==='recycling')return flintshireRecycling;
    if(c.bin_type==='food')return [{kind:'caddy',colour:'green',contents:'Food waste'}];
    if(c.bin_type==='general')return [{kind:'bin',colour:'black',contents:'General waste'}];
  }
  if(code==='E08000018' && c.dateSource==='council'){
    if(c.bin_type==='general')return [{kind:'bin',colour:null,lid:'pink',contents:'General waste'}];
    if(c.bin_type==='recycling' && c.colour==='green')return [{kind:'bin',colour:'green',contents:'Paper and card'}];
    if(c.bin_type==='recycling' && c.colour==='black')return [{kind:'bin',colour:'black',contents:'Glass, cans, plastics and cartons'}];
    if(c.bin_type==='garden')return [{kind:'bin',colour:'brown',contents:'Garden waste'}];
  }
  // https://www.sholland.gov.uk/article/30463/Your-collection-schedule
  // https://www.sholland.gov.uk/article/31081/New-waste-and-recycling-collections-to-begin-across-South-Holland
  if(code==='E07000140'){
    if(c.bin_type==='food' && ['calendar','holiday','council'].includes(c.dateSource??''))
      return [{kind:'caddy',colour:null,lid:'orange',contents:'Food waste'}];
    if(c.bin_type==='general' && c.dateSource==='council')
      return [{kind:'bin',colour:'black',contents:'General waste'}];
    if(c.bin_type==='recycling' && c.dateSource==='council' && c.colour==='blue')
      return [{kind:'bin',colour:null,lid:'blue',contents:'Mixed recycling'}];
    if(c.bin_type==='recycling' && (c.dateSource==='holiday'||c.dateSource==='calendar') && c.colour==='purple')
      return [{kind:'bin',colour:null,lid:'purple',contents:'Paper and card'}];
    return [];
  }
  // https://www.leeds.gov.uk/bins-and-recycling/your-bins/green-recycling-bin
  // https://www.leeds.gov.uk/bins-and-recycling/your-bins/black-bin
  if(code==='E08000035' && c.dateSource==='council'){
    if(c.bin_type==='general' && c.colour==='black')return [{kind:'bin',colour:'black',contents:'General waste'}];
    if(c.bin_type==='recycling' && c.colour==='green')return [{kind:'bin',colour:'green',contents:'Mixed recycling'}];
  }
  // https://www.north-ayrshire.gov.uk/news/festive-period-bin-collection-information-all-areas-2
  if(code==='S12000021' && (c.dateSource==='council'||c.dateSource==='holiday')){
    if(c.colour==='grey' && c.bin_type==='general')return [{kind:'bin',colour:'grey',contents:'General waste'}];
    if(c.colour==='blue' && c.bin_type==='recycling'){
      if(c.notes==='Blue · Mixed recycling')return [{kind:'bin',colour:'blue',contents:'Paper, card, glass bottles and jars, cans, plastics and cartons'}];
      if(c.notes==='Blue · Paper and cardboard')return [{kind:'bin',colour:'blue',contents:'Paper and cardboard'}];
    }
    if(c.colour==='purple' && c.bin_type==='recycling')return [{kind:'bin',colour:'purple',contents:'Glass bottles and jars, cans, plastics and cartons'}];
    if(c.colour==='brown' && c.bin_type==='garden')return [{kind:'bin',colour:'brown',contents:'Food and garden waste'}];
  }
  // https://www.adur-worthing.gov.uk/bin-day/ supplies lid details per service.
  if((code==='E07000223'||code==='E07000229') && c.dateSource==='council')return c.standardContainers??[];
  // https://www.edinburgh.gov.uk/recycling-3/individual-kerbside-collections
  if(code==='S12000036' && c.dateSource==='calendar' && c.colour==='unknown'){
    if(c.bin_type==='general' && !c.notes)return [{kind:'bin',colour:'grey',contents:'General waste'}];
    if(c.bin_type==='recycling' && !c.notes)return [{kind:'bin',colour:'green',contents:'Mixed recycling'}];
    if(c.bin_type==='food' && c.notes==='Food caddy')return [{kind:'bin',colour:'grey',contents:'Food waste'}];
    if(c.bin_type==='glass' && c.notes==='Glass box')return [{kind:'box',colour:'blue',contents:'Glass bottles and jars'}];
  }
  // https://www.sheffield.gov.uk/bins-waste-recycling/about-your-bins/houses
  // https://www.sheffield.gov.uk/bins-waste-recycling/other-services/garden-waste-and-green-bins
  if(code==='E08000039' && c.dateSource==='calendar'){
    if(c.bin_type==='general' && c.colour==='black')return [{kind:'bin',colour:'black',contents:'General waste'}];
    if(c.bin_type==='recycling' && c.colour==='blue')return [{kind:'bin',colour:'blue',contents:'Paper and card'}];
    if(c.bin_type==='recycling' && c.colour==='brown')return [{kind:'bin',colour:'brown',contents:'Mixed recycling'}];
    if(c.bin_type==='garden' && c.colour==='green')return [{kind:'bin',colour:'green',contents:'Garden waste (subscribers only)'}];
  }
  // https://www.rother.gov.uk/rubbish-and-recycling/what-can-i-put-in-my-bins/
  // https://www.rother.gov.uk/rubbish-and-recycling/household-food-waste-collections/food-waste-how-to-get-the-best-out-of-the-new-service/
  if(code==='E07000064' && c.dateSource==='council' && c.colour==='unknown' && !c.notes){
    if(c.bin_type==='recycling')return [{kind:'bin',colour:'green',alternative:{kind:'sack',colour:'pink'},contents:'Recycling'}];
    if(c.bin_type==='general')return [{kind:'bin',colour:'black',alternative:{kind:'sack',colour:null},contents:'General waste'}];
    if(c.bin_type==='food')return [{kind:'caddy',colour:null,lid:'orange',alternative:{kind:'bin',colour:null},contents:'Food waste'}];
  }
  // https://www.harborough.gov.uk/info/20058/domestic_waste/410/ordering_household_bins_in_harborough_district
  if(code==='E07000131' && c.dateSource==='council'){
    if(c.bin_type==='recycling' && c.colour==='blue')return [{kind:'bin',colour:null,lid:'blue',contents:'Recycling'}];
    if(c.bin_type==='general' && c.colour==='black')return [{kind:'bin',colour:null,lid:'black',contents:'Non-recyclable waste'}];
  }
  // https://www.norwich.gov.uk/bins-and-recycling/check-what-goes-your-bins
  if(code==='E07000148' && c.dateSource==='calendar'){
    if(c.bin_type==='general' && c.colour==='black')return [
      {kind:'bin',colour:'black',alternative:{kind:'sack',colour:'black'},contents:'General waste'}];
    if(c.bin_type==='recycling' && c.colour==='blue')return [
      {kind:'bin',colour:'blue',alternative:{kind:'sack',colour:null},contents:'Recycling'}];
    if(c.bin_type==='food')return [{kind:'bin',colour:null,contents:'Food waste'}];
  }
  // https://www.tmbc.gov.uk/recycleforall
  // https://www.tmbc.gov.uk/bins-waste/household-waste-rubbish-collections/4
  if(code==='E07000115' && c.dateSource==='council'){
    if(c.bin_type==='general' && c.colour==='black')return [{kind:'bin',colour:'black',contents:'General waste'}];
    if(c.bin_type==='food')return [{kind:'bin',colour:'black',lid:'orange',contents:'Food waste'}];
    if(c.bin_type==='garden' && c.colour==='brown')return [{kind:'bin',colour:'brown',contents:'Garden waste'}];
    if(c.bin_type==='recycling' && c.colour==='green')return [
      {kind:'bin',colour:null,lid:'green',contents:'Plastics, glass and cans'},
      {kind:'box',colour:'green',contents:'Paper and cardboard'},
    ];
  }
  // https://www.hull.gov.uk/household-collections/brown-bins
  if(code==='E06000010' && c.dateSource==='council'){
    if(c.bin_type==='general')return [{kind:'bin',colour:'black',contents:'General waste'}];
    if(c.bin_type==='recycling')return [{kind:'bin',colour:'blue',contents:'Mixed recycling'}];
    if(c.bin_type==='garden')return [{kind:'bin',colour:'brown',contents:'Food and garden waste'}];
  }
  // https://www.stirling.gov.uk/bins-and-recycling/what-goes-into-your-kerbside-bins-and-what-happens-to-it/
  if(code==='S12000030' && c.dateSource==='council'){
    if(c.bin_type==='general' && c.colour==='grey')return [{kind:'bin',colour:'grey',contents:'Non-recyclable waste'}];
    if(c.bin_type==='food' && c.colour==='brown')return [{kind:'bin',colour:'brown',contents:'Food and permitted garden waste'}];
    if(c.bin_type==='recycling' && c.colour==='blue')return [{kind:'bin',colour:'blue',contents:'Plastics, cans and cartons'}];
    if(c.bin_type==='recycling' && c.colour==='green')return [{kind:'bin',colour:'green',contents:'Paper and cardboard'}];
  }
  // https://www.east-ayrshire.gov.uk/Housing/RubbishAndRecycling/your-bins-and-containers/bins.aspx
  if(code==='S12000008' && (c.dateSource==='council'||c.dateSource==='holiday')){
    if(c.bin_type==='food' && c.colour==='green')return [{kind:'caddy',colour:'green',contents:'Food waste'}];
    if(c.bin_type==='garden' && c.colour==='brown')return [{kind:'bin',colour:'brown',contents:'Garden waste'}];
    if(c.bin_type==='glass' && c.colour==='purple')return [{kind:'bin',colour:null,lid:'purple',contents:'Glass'}];
    if(c.bin_type==='recycling' && c.colour==='red')return [{kind:'bin',colour:null,lid:'red',contents:'Plastics and cans'}];
    if(c.bin_type==='recycling' && c.colour==='blue')return [{kind:'bin',colour:null,lid:'blue',contents:'Paper and card'}];
  }
  // https://www.kirklees.gov.uk/beta/your-property-bins-recycling/recycling-items.aspx
  if(code==='E08000034' && (c.dateSource==='council'||c.dateSource==='calendar')){
    if(c.bin_type==='general' && c.colour==='grey')return [{kind:'bin',colour:'grey',contents:'General waste'}];
    if(c.bin_type==='garden' && c.colour==='brown')return [{kind:'bin',colour:'brown',contents:'Garden waste'}];
    if(c.bin_type==='recycling' && c.colour==='green')return [{kind:'bin',colour:'green',contents:'Recycling'}];
  }
  // https://caerphilly.gov.uk/CaerphillyDocs/News/WhatToRecycleE.aspx
  if(code==='W06000018' && c.dateSource==='council'){
    if(c.bin_type==='food')return [{kind:'caddy',colour:null,contents:'Food waste'}];
    if(c.bin_type==='recycling')return [{kind:'bin',colour:'brown',contents:'Recycling'}];
  }
  // https://www.northdevon.gov.uk/bins-and-recycling/waste-and-recycling-procedures-guide/domestic-recycling-collection-procedures
  if(code==='E07000043'){
    if(c.bin_type==='general' && c.colour==='black')return [{kind:'bin',colour:'black',contents:'General waste'}];
    if(c.bin_type==='recycling' && c.colour==='unknown')return [
      {kind:'box',colour:'blue',contents:'Glass bottles and jars'},
      {kind:'box',colour:'green',alternative:{kind:'box',colour:'black'},contents:'Plastics and cans'},
      {kind:'sack',colour:'green',contents:'Paper'},
      {kind:'sack',colour:'brown',contents:'Cardboard and brown paper'},
    ];
  }
  // https://babergh.gov.uk/w/moving-address and https://www.midsuffolk.gov.uk/w/moving-address
  // Both recycling services have the same bin_type. Match the council's exact service.
  if(code==='E07000200'||code==='E07000203'){
    if(c.bin_type==='general' && c.notes==='Refuse Collection (General Rubbish)')return [{kind:'bin',colour:'black',contents:'General rubbish'}];
    if(c.bin_type==='recycling' && c.notes==='Paper And Card Collection')return [{kind:'bin',colour:null,lid:'green',contents:'Paper and card'}];
    if(c.bin_type==='recycling' && c.notes==='Recycling Collection')return [{kind:'bin',colour:null,lid:'blue',contents:'Mixed recycling',alternative:{kind:'bin',colour:'blue'}}];
    if(c.bin_type==='food' && c.notes==='Food Waste Collection')return [{kind:'bin',colour:'grey',contents:'Food waste'}];
    if(c.bin_type==='garden' && ['Garden Waste Collection','Garden Waste Collection (Brown Bin)','Brown Bin Collection'].includes(c.notes??''))return [{kind:'bin',colour:'brown',contents:'Garden waste'}];
  }
  // https://icm.sunderland.gov.uk/article/41311/Bin-caddies-changes-to-recycling?ccp=true
  if(code==='E08000024' && c.dateSource==='council'){
    if(c.bin_type==='general' && c.colour==='green')return [{kind:'bin',colour:'green',contents:'Household waste'}];
    if(c.bin_type==='recycling' && c.colour==='blue')return [{kind:'bin',colour:'blue',contents:'Dry recycling including paper'}];
  }
  // https://www.ipswich.gov.uk/waste-and-recycling/recycling/better-recycling
  if(code==='E07000202' && c.dateSource==='calendar'){
    if(c.bin_type==='general' && c.colour==='black')return [{kind:'bin',colour:'black',contents:'General waste'}];
    if(c.bin_type==='food')return [{kind:'caddy',colour:null,contents:'Food waste'}];
    if(c.bin_type==='recycling' && c.colour==='green')return [{kind:'bin',colour:null,lid:'green',contents:'Paper and cardboard'}];
    if(c.bin_type==='recycling' && c.colour==='blue')return [{kind:'bin',colour:'blue',contents:'Glass, plastics, metals and cartons'}];
    if(c.bin_type==='garden' && c.colour==='brown')return [{kind:'bin',colour:'brown',contents:'Garden waste (subscribers only)'}];
  }
  // https://www.newrymournedown.org/bin-collections/THU-Z1.pdf
  // https://midandeastantrim.gov.uk/article/1137/Order-a-bin
  if((code==='N09000010' && c.dateSource==='calendar') || (code==='N09000008' && c.dateSource==='council')){
    if(c.bin_type==='general' && c.colour==='black')return [{kind:'bin',colour:'black',contents:'General waste'}];
    if(c.bin_type==='recycling' && c.colour==='blue')return [{kind:'bin',colour:'blue',contents:'Dry recycling'}];
    if(c.bin_type==='garden' && c.colour==='brown')return [{kind:'bin',colour:'brown',contents:'Food and garden waste'}];
  }
  // https://mybins.blackburn.gov.uk/Calendars/Thursday%20B4.pdf
  if(code==='E06000008'){
    if(c.bin_type==='food' && c.dateSource==='calendar')return [{kind:'caddy',colour:null,contents:'Food waste'}];
    if(c.dateSource==='council' && c.bin_type==='general' && c.colour==='burgundy')
      return [{kind:'bin',colour:'burgundy',contents:'General waste'}];
    if(c.dateSource==='council' && c.bin_type==='recycling'){
      if(c.colour==='blue')return [{kind:'bin',colour:'blue',contents:'Paper and cardboard'}];
      if(c.colour==='grey')return [{kind:'bin',colour:'grey',contents:'Glass, metals and plastics'}];
    }
  }
  // Teignbridge residential bin storage guidance, planning committee 23 September 2024.
  if(code==='E07000045' && c.dateSource==='calendar'){
    if(c.bin_type==='general')return [{kind:'bin',colour:'black',contents:'General waste'}];
    if(c.bin_type==='garden')return [{kind:'bin',colour:'green',contents:'Garden waste (subscribers only)'}];
    if(c.bin_type==='food')return [{kind:'caddy',colour:null,contents:'Food waste'}];
    if(c.bin_type==='recycling')return [
      {kind:'box',colour:null,contents:'Recycling box 1'},
      {kind:'box',colour:null,contents:'Recycling box 2'},
      {kind:'sack',colour:null,contents:'Paper'},
    ];
  }
  // https://www.gwynedd.llyw.cymru/en-gb/bins-recycling/when-is-my-waste-collected
  if(code==='W06000002' && c.dateSource==='council'){
    if(c.bin_type==='food')return [{kind:'caddy',colour:'brown',contents:'Food waste'}];
    if(c.bin_type==='general')return [{kind:'bin',colour:'green',contents:'General waste',alternative:{kind:'sack',colour:'black'}}];
    if(c.bin_type==='garden')return [{kind:'bin',colour:'brown',contents:'Garden waste (subscribers only)'}];
    if(c.bin_type==='recycling')return [{kind:'box',colour:'blue',contents:'Recycling'}];
  }
  if(code==='E06000022' && c.dateSource==='council')return c.standardContainers??[];
  // https://www.nuneatonandbedworth.gov.uk/household-bins/additional-bins/2
  if(code==='E07000219'){
    if(c.bin_type==='recycling')return [{kind:'bin',colour:null,lid:'brown',contents:'Recycling'}];
    if(c.bin_type==='general')return [{kind:'bin',colour:'black',contents:'General waste'}];
    if(c.bin_type==='garden')return [{kind:'bin',colour:'green',contents:'Garden waste (subscribers only)'}];
  }
  // https://www.angus.gov.uk/sites/default/files/2024-05/Your%20NEW%20recycling%20service%20leaflet.pdf
  if(code==='S12000041' && c.dateSource==='council'){
    if(c.bin_type==='food' && c.colour==='brown')return [{kind:'caddy',colour:'brown',contents:'Food waste'}];
    if(c.bin_type==='general' && c.colour==='purple')return [{kind:'bin',colour:'purple',contents:'General waste'}];
    if(c.bin_type==='recycling' && c.colour==='grey')return [{kind:'bin',colour:'grey',contents:'Plastics, cans and cartons'}];
    if(c.bin_type==='recycling' && c.colour==='blue')return [{kind:'bin',colour:'blue',contents:'Paper and card'}];
    if(c.bin_type==='garden' && c.colour==='green')return [{kind:'bin',colour:'green',contents:'Garden waste for subscribers'}];
  }
  // https://www.oxford.gov.uk/goes-bin
  if(code==='E07000178'){
    if(c.bin_type==='food')return [{kind:'caddy',colour:'green',alternative:{kind:'bin',colour:'red'},contents:'Food waste'}];
    if(c.bin_type==='general' && c.colour==='green')return [{kind:'bin',colour:'green',alternative:{kind:'sack',colour:'lilac'},contents:'General waste'}];
    if(c.bin_type==='recycling' && c.colour==='blue')return [{kind:'bin',colour:'blue',alternative:{kind:'sack',colour:null,transparent:true},contents:'Mixed recycling'}];
    if(c.bin_type==='garden' && c.colour==='brown')return [{kind:'bin',colour:'brown',alternative:{kind:'sack',colour:null},contents:'Garden waste for subscribers'}];
  }
  // https://www.ceredigion.gov.uk/resident/bins-recycling/ceredigion-household-recycling-pack/
  if(code==='W06000008'){
    if(c.bin_type==='general' && c.colour==='black')return [{kind:'sack',colour:'black',contents:'General waste'}];
    if(c.bin_type==='recycling' && c.colour==='clear')return [{kind:'sack',colour:null,transparent:true,contents:'Mixed recycling'}];
    if(c.bin_type==='food')return [{kind:'bin',colour:null,contents:'Food waste'}];
    if(c.bin_type==='glass')return [{kind:'box',colour:null,contents:'Glass bottles and jars'}];
  }
  // https://www.belfastcity.gov.uk/bins-recycling-environment/bins-boxes-collections/report-request-order-bin-box/order-a-bin
  if(code==='N09000003' && c.bin_type==='general' && c.colour==='black' && /^General waste bin\b/i.test(c.notes??''))
    return [{kind:'bin',colour:'black',contents:'General waste'}];
  // https://www.moray.gov.uk/environment-and-waste/recycling-and-waste/domestic-collection/
  if(code==='S12000020' && c.dateSource==='council'){
    if(c.bin_type==='general')return [{kind:'bin',colour:'green',contents:'General waste'}];
    if(c.bin_type==='garden')return [{kind:'bin',colour:'brown',contents:'Food and garden waste'}];
    if(c.bin_type==='recycling' && c.colour==='blue')return [{kind:'bin',colour:'blue',contents:'Paper and card'}];
    if(c.bin_type==='recycling' && c.colour==='purple')return [{kind:'bin',colour:'purple',contents:'Cans and plastics'}];
    if(c.bin_type==='glass')return [{kind:'box',colour:'orange',alternative:{kind:'sack',colour:null},contents:'Glass bottles and jars'}];
  }
  if(code==='E06000050' && c.dateSource==='council'){
    if(c.bin_type==='food' && c.notes==='Food caddy')return [{kind:'caddy',colour:'brown',contents:'Food waste'}];
    if(c.bin_type==='general' && c.notes==='Black sacks · General waste')return [{kind:'sack',colour:'black',contents:'General waste'}];
    if(c.bin_type==='recycling' && (c.colour==='blue'||c.colour==='red') && c.notes)
      return [{kind:'bin',colour:null,lid:c.colour,contents:c.notes}];
  }
  // https://www.aberdeenshire.gov.uk/waste/household-rubbish/rubbish-collection
  if(code==='S12000034' && c.dateSource==='council'){
    if(c.bin_type==='food')return [{kind:'caddy',colour:null,contents:'Food waste'}];
    if(c.bin_type==='general')return [{kind:'bin',colour:null,lid:'black',contents:'General waste'}];
    if(c.bin_type==='recycling' && c.notes?.startsWith('Blue lid'))return [{kind:'bin',colour:null,lid:'blue',contents:'Paper and card'}];
    if(c.bin_type==='recycling' && c.notes?.startsWith('Orange lid'))return [{kind:'bin',colour:null,lid:'orange',contents:'Plastics, cans, foil and cartons'}];
  }
  // https://www.cityoflondon.gov.uk/services/waste-and-recycling/household-waste-and-recycling/your-waste-collection-services
  if(code==='E09000001' && c.dateSource==='estimate' && c.citySetting){
    // Communal equipment varies by building. No universal lid colour.
    if(c.citySetting==='store')return [];
    if(c.bin_type==='recycling')return [{kind:'sack',colour:null,transparent:true,contents:'Mixed recycling'}];
    if(c.bin_type==='food')return [{kind:c.citySetting==='street'?'sack':'caddy',colour:null,contents:'Food waste'}];
    if(c.bin_type==='general' && c.citySetting==='street')return [{kind:'sack',colour:'white',contents:'General waste'}];
  }
  // https://www.eastrenfrewshire.gov.uk/media/1496/Local-Review-Body-papers-15-May-2019/pdf/Local_Review_Body_Papers_-_15_May_20191.pdf?m=1599578020567#page=76
  if(code==='S12000011' && (c.dateSource==='council'||c.dateSource==='holiday')){
    if(c.bin_type==='general' && c.colour==='grey')return [{kind:'bin',colour:'grey',contents:'General waste'}];
    if(c.bin_type==='recycling' && c.colour==='blue')return [{kind:'bin',colour:'blue',contents:'Paper and card'}];
    if(c.bin_type==='recycling' && c.colour==='green')return [{kind:'bin',colour:'green',contents:'Cans, plastics and glass'}];
    if(c.bin_type==='food' && c.colour==='brown')return [{kind:'bin',colour:'brown',contents:'Food and eligible garden waste'}];
  }
  // https://www.boston.gov.uk/article/30308/Report-a-missed-collection
  if(code==='E07000136' && (c.dateSource==='council'||c.dateSource==='holiday')){
    if(c.bin_type==='general' && c.colour==='green')
      return [{kind:'bin',colour:'green',alternative:{kind:'sack',colour:'black'},contents:'General waste'}];
    if(c.bin_type==='food' && c.notes==='Outdoor food waste caddy')
      return [{kind:'caddy',colour:null,lid:'orange',contents:'Food waste'}];
    if(c.bin_type==='recycling' && c.colour==='blue')return [{kind:'bin',colour:'blue',contents:'Mixed dry recycling'}];
    if(c.bin_type==='recycling' && c.colour==='purple')
      return [{kind:'bin',colour:null,lid:'purple',alternative:{kind:'bin',colour:'purple'},contents:'Paper and card'}];
    if(c.bin_type==='garden' && c.colour==='brown')return [{kind:'bin',colour:'brown',contents:'Garden waste'}];
  }
  if(code==='E07000044'){
    if(c.bin_type==='recycling' && (c.notes==='Recycling boxes and sack' || c.notes==='Recycling · holiday timetable'))return southHamsRecycling;
    if(c.bin_type==='food' && c.notes?.startsWith('Food caddy'))return [{kind:'caddy',colour:null,contents:'Food waste'}];
    if(c.bin_type==='general' && c.notes?.startsWith('Black rubbish bin'))
      return [{kind:'bin',colour:'black',contents:'General waste',alternative:{kind:'sack',colour:null}}];
  }
  // https://www.eastleigh.gov.uk/media/13722/800785-domestic-waste-and-recycling-policy-update-2023.pdf
  // https://www.eastleigh.gov.uk/media/15626/gw-tcs-updated-june25.pdf
  if(code==='E07000086' && c.dateSource==='calendar'){
    if(c.bin_type==='general')return [{kind:'bin',colour:'black',contents:'General waste'}];
    if(c.bin_type==='food')return [{kind:'caddy',colour:'brown',contents:'Food waste'}];
    if(c.bin_type==='recycling')return [
      {kind:'bin',colour:'green',contents:'Mixed recycling'},
      {kind:'box',colour:'black',contents:'Glass bottles and jars'},
    ];
    if(c.bin_type==='garden')return [{kind:'bin',colour:'green',lid:'brown',contents:'Garden waste (subscribers only)'}];
  }
  // https://www.chichester.gov.uk/buyorreplaceabin
  // https://www.chichester.gov.uk/how-to-use-the-food-waste-collection-service
  if(code==='E07000225' && c.dateSource==='calendar'){
    if(c.bin_type==='food' && c.colour==='grey')return [{kind:'bin',colour:'grey',lid:'orange',contents:'Food waste'}];
    if(c.bin_type==='general' && c.colour==='black')return [{kind:'bin',colour:'black',contents:'General waste'}];
    if(c.bin_type==='recycling' && c.colour==='burgundy')return [{kind:'bin',colour:'burgundy',contents:'Mixed recycling'}];
    if(c.bin_type==='garden' && c.colour==='green')return [{kind:'bin',colour:'green',contents:'Garden waste (subscribers only)'}];
  }
  // https://www.havant.gov.uk/bin-collections/need-new-bin
  // https://www.havant.gov.uk/bin-collections/recycling/recycling-overview
  if(code==='E07000090' && (c.dateSource==='estimate'||c.dateSource==='holiday')){
    if(c.bin_type==='general')return [{kind:'bin',colour:'black',lid:'black',contents:'General waste'}];
    if(c.bin_type==='recycling')return [{kind:'bin',colour:'black',lid:'green',contents:'Recycling'}];
    if(c.bin_type==='food')return [{kind:'bin',colour:null,contents:'Food waste'}];
  }
  if(code==='E09000020' && c.bin_type==='garden' && c.dateSource==='calendar')
    return [{kind:'sack',colour:null,contents:'Garden waste for subscribers'}];
  // https://new.fylde.gov.uk/resident/bins-recycling-and-rubbish/which-bin-do-i-use/
  // https://new.fylde.gov.uk/resident/bins-recycling-and-rubbish/food-waste-collections/
  if(code==='E07000119' && c.dateSource==='calendar'){
    if(c.bin_type==='general')return [{kind:'bin',colour:'grey',contents:'General waste'}];
    if(c.bin_type==='garden')return [{kind:'bin',colour:'green',contents:'Garden waste (subscribers only)'}];
    if(c.bin_type==='recycling')return [{kind:'bin',colour:'blue',contents:'Mixed recycling'},
      {kind:'bin',colour:'brown',contents:'Paper and card'}];
  }
  if(code==='E07000119' && c.dateSource==='estimate'){
    if(c.bin_type==='general' && c.colour==='green')return [{kind:'sack',colour:'green',contents:'General waste'}];
    if(c.bin_type==='general' && c.colour==='grey')return [{kind:'bin',colour:'grey',contents:'General waste'}];
    if(c.bin_type==='food')return [{kind:'caddy',colour:'light grey',contents:'Food waste'}];
    if(c.bin_type==='recycling' && c.colour==='blue')return [{kind:'bin',colour:'blue',contents:'Mixed recycling'}];
    if(c.bin_type==='recycling' && c.colour==='brown')return [{kind:'bin',colour:'brown',contents:'Paper and card'}];
    if(c.bin_type==='recycling' && c.notes==='Recycling containers')return [
      {kind:'bin',colour:'blue',alternative:{kind:'box',colour:'green'},contents:'Mixed recycling'},
      {kind:'bin',colour:'brown',alternative:{kind:'sack',colour:'blue'},contents:'Paper and card'},
    ];
  }
  // https://whenisbins.com/councils/north-east-derbyshire-district-council
  if(code==='E07000038' && c.dateSource==='estimate'){
    if(c.bin_type==='general')return [{kind:'bin',colour:'black',contents:'General waste'}];
    if(c.bin_type==='food')return [{kind:'caddy',colour:'brown',contents:'Food waste'}];
    if(c.bin_type==='recycling')return [{kind:'bin',colour:'burgundy',contents:'Recycling'}];
  }
  // Only for the standard rounds explicitly selected by the resident.
  if(c.dateSource==='estimate'){
    // https://www.e-lindsey.gov.uk/article/27164/Standard-Bins
    if(code==='E07000137'){
      if(c.bin_type==='food' && c.colour==='orange')return [{kind:'caddy',colour:'black',lid:'orange',contents:'Food waste'}];
      if(c.bin_type==='general' && c.colour==='black')return [{kind:'bin',colour:'black',contents:'General waste'}];
      if(c.bin_type==='recycling' && c.colour==='grey')return [{kind:'bin',colour:'grey',contents:'Mixed recycling'}];
      if(c.bin_type==='recycling' && c.colour==='purple')return [{kind:'bin',colour:null,lid:'purple',alternative:{kind:'bin',colour:'purple'},contents:'Paper and card'}];
    }
    // https://www.preston.gov.uk/article/12134/What-can-I-put-in-my-silver-food-waste-caddy
    // https://www.preston.gov.uk/article/8985/Join-Us-Recycle-in-Preston
    // https://www.preston.gov.uk/article/4856/What-can-I-put-in-my-grey-bin
    if(code==='E07000123'){
      if(c.bin_type==='food' && c.colour==='silver')return [{kind:'caddy',colour:'silver',contents:'Food waste'}];
      if(c.bin_type==='general')return [{kind:'bin',colour:'grey',contents:'General waste'}];
      if(c.bin_type==='recycling' && c.colour==='red')return [{kind:'bin',colour:null,lid:'red',contents:'Paper and card'}];
      if(c.bin_type==='recycling' && c.colour==='yellow')return [{kind:'bin',colour:null,lid:'yellow',contents:'Plastic, cans and glass'}];
    }
    // https://burnley.gov.uk/waste-recycling/recycling/
    if(code==='E07000117' && c.bin_type==='recycling'){
      if(c.colour==='blue')return [{kind:'bin',colour:'blue',alternative:{kind:'box',colour:'blue'},contents:'Plastics, cans and glass'}];
      if(c.colour==='grey')return [{kind:'bin',colour:'grey',alternative:{kind:'sack',colour:'white'},contents:'Paper and card'}];
    }
    // https://www.halton.gov.uk/bins-and-recycling/which-bin/weekly-food-waste-collections
    if(code==='E06000006'){
      if(c.bin_type==='food')return [{kind:'caddy',colour:null,contents:'Food waste'}];
      if(c.bin_type==='recycling' && c.colour==='blue')return [{kind:'bin',colour:'blue',contents:'Recycling'}];
      if(c.bin_type==='general' && c.notes==='Black or grey bin')return [{kind:'bin',colour:'black',alternative:{kind:'bin',colour:'grey'},contents:'General waste'}];
    }
  }
  // https://www.blackpool.gov.uk/residents/waste-and-recycling/bin-collections/waste-changes
  if(code==='E06000009' && (c.dateSource==='council'||c.dateSource==='estimate')){
    if(c.bin_type==='garden' && c.colour==='green')return [{kind:'bin',colour:null,lid:'green',contents:'Garden waste'}];
    if(c.bin_type==='recycling' && c.colour==='blue')return [{kind:'bin',colour:null,lid:'blue',contents:'Glass, cans and plastics'}];
    if(c.bin_type==='recycling' && c.colour==='brown')return [{kind:'bin',colour:null,lid:'brown',contents:'Paper and card'}];
    if(c.bin_type==='general' && c.colour==='grey' && c.notes!=='Grey bin or red sack')
      return [{kind:'bin',colour:null,lid:'grey',contents:'General waste'}];
    if(c.bin_type==='food')return [{kind:'caddy',colour:null,contents:'Food waste'}];
  }
  if(code==='E09000010' && c.bin_type==='general' && (c.notes==='Black or grey lid · Rubbish'||c.notes==='Black or grey lid · Rubbish · Binable'))
    return [{kind:'bin',colour:null,lid:'black',alternative:{kind:'bin',colour:null,lid:'grey'},contents:'General waste'}];
  if(code==='E09000010' && c.bin_type==='recycling' && c.colour==='blue')
    return [{kind:'bin',colour:null,lid:'blue',contents:'Recycling'}];
  // Southend supplies a containerDescription, sometimes with a change reason.
  if(code==='E06000033' && c.dateSource==='council'){
    const name=c.notes?.split(' (')[0].toLowerCase();
    if(c.bin_type==='recycling' && (c.colour==='blue'||c.colour==='pink') && name===c.colour+' lid recycling bin')
      return [{kind:'bin',colour:null,lid:c.colour,contents:'Recycling'}];
    if(c.bin_type==='food' && name==='food caddy')return [{kind:'caddy',colour:null,contents:'Food waste'}];
  }
  // https://docs.planning.org.uk/20250827/100/T18V3ZQLLZ400/67zdotcjovjjo65a.pdf
  // https://customerportal.trafford.gov.uk/feedback/make-a-complaint/
  // Only local reminders carry the resident's choice of food container.
  if(code==='E08000009' && c.bin_type==='food' && c.colour==='green'){
    const kind=c.standardContainers?.[0]?.kind;
    if((kind==='bin' && (c.dateSource==='holiday'||c.dateSource==='estimate')) ||
      (kind==='caddy' && c.dateSource==='estimate'))return [{kind,colour:'green',contents:'Food waste'}];
  }
  if(code==='E08000009' && (c.dateSource==='calendar'||c.dateSource==='holiday')){
    if(c.bin_type==='general' && c.colour==='grey')return [{kind:'bin',colour:'grey',contents:'General waste'}];
    if(c.bin_type==='recycling' && c.colour==='black')return [{kind:'bin',colour:'black',contents:'Mixed recycling'}];
    if(c.bin_type==='recycling' && c.colour==='blue')return [{kind:'bin',colour:'blue',contents:'Paper and card'}];
  }
  // https://go.walsall.gov.uk/bins/christmas-waste-collections
  if(code==='E08000030' && (c.dateSource==='calendar'||c.dateSource==='holiday'||c.dateSource==='estimate')){
    if(c.bin_type==='general' && c.colour==='grey')return [{kind:'bin',colour:'grey',contents:'General waste'}];
    if(c.bin_type==='recycling' && c.colour==='green')return [{kind:'bin',colour:'green',contents:'Recycling'}];
  }
  // Great Yarmouth's reported timetable covers alternating wheeled bins only.
  if(code==='E07000145' && c.dateSource==='holiday'){
    if(c.bin_type==='general' && c.colour==='black')return [{kind:'bin',colour:'black',contents:'General waste'}];
    if(c.bin_type==='recycling' && c.colour==='green')return [{kind:'bin',colour:'green',contents:'Recycling'}];
  }
  // https://www.rutland.gov.uk/bins-waste-recycling/find-your-bin-collection-day
  if(code==='E06000017'){
    if(c.bin_type==='general' && c.colour==='black')return [{kind:'bin',colour:'black',contents:'General waste'}];
    if(c.bin_type==='recycling' && c.colour==='grey')return [{kind:'bin',colour:'grey',contents:'Recycling'}];
    if(c.bin_type==='garden' && c.colour==='green')return [{kind:'bin',colour:'green',contents:'Garden waste'}];
  }
  // https://recycling.derrystrabane.com/services/bin-collections/
  if(code==='N09000005'){
    if(c.bin_type==='food' && c.colour==='brown')return [{kind:'caddy',colour:'brown',contents:'Food waste'}];
    if(c.bin_type==='garden' && c.colour==='brown')return [{kind:'bin',colour:'brown',contents:'Food and garden waste'}];
    if(c.bin_type==='general' && c.colour==='black')return [{kind:'bin',colour:'black',contents:'General waste'}];
    if(c.bin_type==='recycling' && c.colour==='blue')return [{kind:'bin',colour:'blue',contents:'Mixed dry recycling'}];
  }
  // https://causewaycoastandglens.gov.uk/live/bins-and-recycling/bin-collections/collection-calendars
  if(code==='N09000004' && (c.dateSource==='calendar'||c.dateSource==='holiday')){
    if(c.bin_type==='recycling' && c.colour==='blue')return [{kind:'bin',colour:'blue',contents:'Recycling'}];
    if(c.bin_type==='general' && c.colour==='black')return [{kind:'bin',colour:'black',contents:'General waste'}];
  }
  // https://www.buckinghamshire.gov.uk/waste/bin-collections/waste-collection-policy-2026/your-bins-and-containers/
  if(code==='E06000060' && (c.bucksArea==='north'||c.bucksArea==='south')){
    const north=c.bucksArea==='north';
    if(!north && c.bin_type==='recycling' && c.dateSource==='calendar'){
      if(c.notes==='Paper and card')return [{kind:'box',colour:'black',contents:'Paper and cardboard'}];
      if(c.notes==='Mixed recycling')return [{kind:'bin',colour:'blue',contents:'Mixed recycling excluding paper and card'}];
    }
    if(c.bin_type==='general')return [{kind:'bin',colour:north?'green':'black',contents:'General waste'}];
    if(c.bin_type==='food')return [{kind:'caddy',colour:north?'green':'brown',contents:'Food waste'}];
    if(c.bin_type==='recycling')return north?
      [{kind:'bin',colour:'green',lid:'blue',contents:'Mixed recycling including paper and card'}]:
      [{kind:'bin',colour:'blue',contents:'Mixed recycling excluding paper and card'},
       {kind:'box',colour:'black',contents:'Paper and cardboard'}];
  }
  // https://www.stockton.gov.uk/what-can-I-recycle
  // https://westoxon.gov.uk/media/e15fvbzv/wednesday-2.pdf p2
  // https://www.enfield.gov.uk/services/rubbish-and-recycling/find-my-collection-day
  if(code==='E09000010' && c.bin_type==='food' && c.notes==='Brown food bin')
    return [{kind:'caddy',colour:'brown',contents:'Food waste'}];
  if(code==='E07000181' && (c.dateSource==='holiday' || c.dateSource==='calendar')){
    if(c.bin_type==='food')return [{kind:'caddy',colour:'grey',contents:'Food waste'}];
    if(c.bin_type==='general')return [{kind:'bin',colour:'grey',contents:'General waste'}];
    if(c.bin_type==='recycling')return [
      {kind:'bin',colour:'black',lid:'blue',contents:'Paper, card, tins and plastics'},
      {kind:'box',colour:'black',contents:'Glass bottles and jars'},
    ];
  }
  if(code==='E07000080' && (c.dateSource==='holiday' || c.dateSource==='calendar')){
    if(c.bin_type==='recycling')return deanRecycling;
    if(c.bin_type==='food')return [{kind:'caddy',colour:'black',contents:'Food waste'}];
    if(c.bin_type==='general')return [{kind:'bin',colour:'black',contents:'General waste'}];
  }
  if(code==='E07000079' && c.dateSource==='holiday'){
    // https://www.cotswold.gov.uk/media/uezlndql/new-recyling-and-waste-service-faqs.pdf
    if(c.bin_type==='food')return [{kind:'caddy',colour:'grey',contents:'Food waste'}];
    if(c.bin_type==='recycling')return cotswoldRecycling;
  }
  // Gateshead Council fees and charges 2025/26, replacement recycling bins.
  if(code==='E08000037' && c.bin_type==='recycling' && (c.dateSource==='council'||c.dateSource==='holiday'))
    return [{kind:'bin',colour:'blue',contents:'Recycling'}];
  if(code==='E06000004'){
    if(c.bin_type==='food')return [{kind:'caddy',colour:'grey',contents:'Food waste'}];
    if(c.bin_type==='general')return [{kind:'bin',colour:'green',contents:'General waste'}];
  }
  if(code==='W06000023'){
    if(c.bin_type==='recycling')return powysBoxes;
    if(c.bin_type==='food')return [{kind:'caddy',colour:'green',contents:'Food waste'}];
    if(c.bin_type==='other' && c.colour==='purple')return [{kind:'sack',colour:'purple',contents:'General waste'}];
    if(c.bin_type==='general' && c.dateSource==='council' && c.colour==='black')
      return [{kind:'bin',colour:'black',contents:'General waste'}];
  }
  if(code==='W06000011' && c.notes && /^(Pink bag|Black bags|Green bag) · /.test(c.notes)){
    const colour=c.notes.startsWith('Pink')?'pink':c.notes.startsWith('Black')?'black':'green';
    if(c.colour===colour)return [{kind:'sack',colour,contents:c.notes.split(' · ')[1]}];
  }
  // https://www.nottinghamcity.gov.uk/media/t5hcpi3q/s46-final-240919.pdf
  if(code==='E06000018' && c.dateSource==='calendar'){
    if(c.bin_type==='general')return [{kind:'bin',colour:'green',contents:'General waste'}];
    if(c.bin_type==='recycling')return [{kind:'bin',colour:'brown',lid:'grey',contents:'Recycling'}];
  }
  // https://www.bridgend.gov.uk/residents/recycling-and-waste/recycling-collections
  if(code==='W06000013' && c.bin_type==='recycling')return bridgendRecycling;
  if(c.bin_type==='food' && (code==='W06000013'||(code==='E07000033' && c.colour==='brown')))
    return [{kind:'caddy',colour:'brown',contents:'Food waste'}];
  return [];
}

// Apply current guidance after resolving a schedule, including cache hits.
// Keep equipment separate from the household event and its date source.
export function withStandardContainers<T extends {gss_code:string;collections:BinCollection[]}>(schedule:T){
  const code=schedule.gss_code;
  return {...schedule,collections:schedule.collections.map(event=>{
    const items=standardContainers(code,event);
    if(!items.length && code!=='W06000023' && !event.standardContainers)return event;
    if(code==='W06000005' && items.length)
      return {...event,colour:items.length===1?items[0].colour:'unknown',standardContainers:items};
    return {...event,standardContainers:items};
  })};
}
