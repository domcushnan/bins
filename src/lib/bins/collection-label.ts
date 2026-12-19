import {standardContainers} from './containers';
import {isAddressMap,numberedArea} from '@/lib/bins/map-codes';
import {bostonPaperLabel} from './boston-holidays';
import {residentInfo} from './resident-rounds';
import { somersetLabel } from './somerset-notice';
import type { BinCollection } from './types';

export const BIN_LABEL: Record<string, string> = {
  general:   'General waste',
  recycling: 'Recycling',
  garden:    'Garden waste',
  food:      'Food waste',
  glass:     'Glass',
  clinical:  'Clinical waste',
  other:     'Other',
};

export function collectionLabel(code: string, c: BinCollection): string {
  if(code==='E08000018' && c.dateSource==='council' && c.notes)return c.notes;
  if(code==='W06000005'){
    if(c.bin_type==='recycling')return 'Recycling · Blue box, blue bag and silver bag';
    if(c.bin_type==='food')return 'Food waste · Green caddy';
    if(c.bin_type==='general')return 'General waste · Black bin';
  }
  if(code==='E07000223'||code==='E07000229'||(code==='S12000006' && c.notes)){
    const item=standardContainers(code,c)[0];
    const service=c.notes||BIN_LABEL[c.bin_type];
    return item?.lid ? service+' · '+item.lid[0].toUpperCase()+item.lid.slice(1)+' '+item.kind+' lid' : service;
  }
  if(code==='E07000064' && c.dateSource==='council' && c.colour==='unknown' && !c.notes){
    if(c.bin_type==='recycling')return 'Recycling · Green bin or pink sacks';
    if(c.bin_type==='general')return 'General waste · Black bin or sacks';
    if(c.bin_type==='food')return 'Food waste · Orange-lid caddy or communal bin';
  }
  if(code==='E07000148' && c.dateSource==='calendar'){
    if(c.bin_type==='general' && c.colour==='black')return 'General waste · Black bin or black sack';
    if(c.bin_type==='recycling' && c.colour==='blue')return 'Recycling · Blue bin or recycling bag';
    if(c.bin_type==='food')return 'Food waste · Outdoor food bin';
  }
  if(code==='E07000115' && c.dateSource==='council'){
    if(c.bin_type==='food')return 'Food waste · Black bin with orange lid';
    if(c.bin_type==='recycling' && c.colour==='green')return 'Recycling · Green lid for plastics, glass and cans · Green box for paper and card';
  }
  if(code==='W06000018' && c.dateSource==='council'){
    if(c.bin_type==='food')return 'Food waste · Outdoor caddy';
    if(c.bin_type==='recycling')return 'Recycling · Brown bin';
  }
  if(code==='E07000043'){
    if(c.bin_type==='general' && c.colour==='black')return 'Black bin · General waste';
    if(c.bin_type==='recycling' && c.colour==='unknown')return 'Recycling · Blue and green or black boxes · Green and brown bags';
  }
  if(code==='E07000200'||code==='E07000203'){
    if(c.notes==='Paper And Card Collection')return 'Paper and card · Green lid';
    if(c.notes==='Recycling Collection')return 'Mixed recycling · Blue bin or blue lid';
    if(c.notes==='Refuse Collection (General Rubbish)')return 'General rubbish · Black bin';
    if(c.notes==='Food Waste Collection')return 'Food waste · Grey bin';
    if(c.bin_type==='garden' && c.standardContainers?.[0]?.colour==='brown')return 'Garden waste · Brown bin (subscribers)';
  }
  if(code==='W06000002' && c.dateSource==='council'){
    if(c.bin_type==='food')return 'Brown food waste bin';
    if(c.bin_type==='recycling')return 'Blue recycling box or cartgylchu';
    if(c.bin_type==='general')return 'Green rubbish bin or black sacks';
    if(c.bin_type==='garden')return 'Brown garden bin · subscribers only';
  }
  if(code==='E06000022' && c.dateSource==='council'){
    const bins=c.standardContainers??[];
    if(c.bin_type==='recycling' && bins.length)return 'Recycling · '+bins.map(b=>b.contents).join(' · ');
    if(c.bin_type==='general' && c.colour==='black')return 'Black rubbish bin';
    return c.bin_type==='other' && c.notes?c.notes:BIN_LABEL[c.bin_type];
  }
  if(code==='E07000178'){
    if(c.bin_type==='general' && c.colour==='green')return 'Rubbish · Green bin or lilac sacks';
    if(c.bin_type==='recycling' && c.colour==='blue')return 'Recycling · Blue bin or clear sacks';
    if(c.bin_type==='food')return 'Food waste · Green caddy or red bin';
    if(c.bin_type==='garden' && c.colour==='brown')return 'Garden subscription · Brown bin or eco sacks';
  }
  if(code==='W06000008'){
    if(c.bin_type==='general' && c.colour==='black')return 'Black bags · General waste';
    if(c.bin_type==='recycling' && c.colour==='clear')return 'Clear bags · Mixed recycling';
    if(c.bin_type==='food')return 'Kerbside food waste bin';
    if(c.bin_type==='glass')return 'Glass box · Bottles and jars';
  }
  if(code==='N09000003' && c.bin_type==='general' && c.colour==='black' && /^General waste bin\b/i.test(c.notes??''))
    return 'Black bin · General waste';
  if(code==='E06000050' && c.dateSource==='council' && c.notes){
    if(c.bin_type==='food')return 'Brown food caddy';
    if(c.bin_type==='recycling' && (c.colour==='blue'||c.colour==='red'))return (c.colour==='blue'?'Blue':'Red')+' lid · '+c.notes;
    return c.notes;
  }
  if((code==='S12000020'||code==='S12000034') && c.dateSource==='council' && c.notes)return c.notes;
  // https://www.denbighshire.gov.uk/en/bins-and-recycling/service-changes/guides-and-information/whats-changing.aspx
  if(code==='W06000004' && c.bin_type==='food')return 'Food caddy · Orange body or lid';
  if(code==='W06000013' && c.bin_type==='recycling')
    return c.dateSource==='calendar' && c.notes==='Recycling · Holiday reminder'?c.notes:'Recycling · Three bags and glass caddy';
  if(code==='W06000013' && c.bin_type==='food' && c.dateSource!=='calendar')return 'Brown food caddy';
  if(code==='E07000181' && (c.dateSource==='holiday'||c.dateSource==='calendar')){
    if(c.bin_type==='recycling')return 'Recycling · Blue-lidded bin and black glass box';
    if(c.bin_type==='food')return 'Grey food caddy';
  }
  if(code==='E07000079' && c.dateSource==='holiday'){
    if(c.bin_type==='food')return 'Grey outdoor food caddy';
    if(c.bin_type==='recycling')return 'Recycling · Two boxes and two bags';
  }
  if(code==='E08000037' && c.dateSource==='holiday' && (c.bin_type==='general'||c.bin_type==='recycling'))
    return (c.bin_type==='general'?'Household waste':'Blue recycling bin')+' · Holiday timetable';
  if(code==='E08000037' && c.bin_type==='recycling' && c.dateSource==='council')return 'Blue recycling bin';
  if(code==='E06000004'){
    if(c.bin_type==='food')return c.dateSource==='calendar'?'Grey food caddy (reminder)':'Grey food caddy';
    if(c.bin_type==='general')return 'Green bin · General waste';
    if(c.bin_type==='recycling')return 'Recycling';
  }
  if(code==='W06000024'){
    if(c.bin_type==='recycling')return 'Recycling · Box and blue sack';
    if(c.bin_type==='food' && c.dateSource==='estimate' && c.notes==='Food caddy (reminder)')return c.notes;
  }
  if((code==='W06000011'||code==='S12000045') && c.notes)return c.notes;
  if (code==='N09000004' && (c.colour==='blue' || c.colour==='black')) {
    const bin = c.colour==='blue' ? 'Blue bin' : 'Black bin';
    const moved=c.dateSource==='holiday' && c.usualDate
      ? ' · moved from '+new Date(c.usualDate).toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'}) : '';
    return bin+' · '+BIN_LABEL[c.bin_type]+(c.dateSource==='holiday' ? ' · Holiday timetable' : '')+moved;
  }
  // https://www.nottinghamcity.gov.uk/householdwaste
  if(code==='E06000018' && c.dateSource==='calendar'){
    if(c.bin_type==='general')return 'Green bin · General waste';
    if(c.bin_type==='recycling')return 'Brown bin with grey lid · Recycling';
  }
  if(code==='E09000020' && c.bin_type==='garden')return c.notes??'Garden waste (subscribers only)';
  if(c.dateSource==='estimate'){
    if(code==='E07000123' && c.bin_type==='general')return 'Grey bin · General waste (estimated)';
    if(code==='E07000137' && c.bin_type==='food')return 'Black food caddy with orange lid (estimated)';
    if(code==='E07000137' && c.bin_type==='recycling' && c.colour==='purple')return 'Purple bin or purple lid · Paper and card (estimated)';
    if(code==='E07000117' && c.bin_type==='food')return 'Outdoor food waste bin (estimated)';
    if(code==='E07000117' && c.bin_type==='recycling'){
      if(c.colour==='blue')return 'Blue bin or box · Plastics, cans and glass (estimated)';
      if(c.colour==='grey')return 'Grey bin or white sack · Paper and card (estimated)';
    }
  }
  if(code==='E07000119' && c.dateSource==='calendar'){
    if(c.bin_type==='garden')return 'Green garden bin (subscribers only)';
    if(c.bin_type==='general')return 'Grey rubbish bin';
    if(c.bin_type==='recycling')return 'Recycling · Blue bin and brown paper bin';
  }
  if(code==='E07000119' && c.bin_type==='food')return 'Light grey food caddy (estimated)';
  if(code==='E07000119' && c.notes==='Recycling containers')return 'Recycling · Blue and brown bins or green box and blue bag (estimated)';
  if(code==='E07000117'||code==='E07000137'||code==='E06000006'||code==='E07000123'||code==='E07000038'||code==='E07000119')return (c.notes??BIN_LABEL[c.bin_type])+' (estimated)';
  if(code==='E06000060'){
    if(c.dateSource==='calendar' && c.bin_type==='other')return 'Organic waste (type unconfirmed)';
    const north=c.bucksArea==='north';
    if(c.bucksArea==='south' && c.bin_type==='recycling' && c.dateSource==='calendar'){
      if(c.notes==='Paper and card')return 'Paper and card · Black box';
      if(c.notes==='Mixed recycling')return 'Mixed recycling · Blue bin';
    }
    const label=!north && c.bucksArea!=='south' ? BIN_LABEL[c.bin_type]
      : c.bin_type==='food' ? (north?'Green food caddy':'Brown food caddy')
      : c.bin_type==='recycling' ? (north?'Recycling · Green bin with blue lid':'Recycling · Blue bin and black paper box')
      : c.bin_type==='general' ? (north?'Green rubbish bin':'Black rubbish bin') : BIN_LABEL[c.bin_type];
    if(c.dateSource==='calendar')return label;
    return label+(c.dateSource==='holiday'?' · Holiday timetable':' (estimated)');
  }
  if(code==='E07000086' && c.dateSource==='calendar'){
    if(c.bin_type==='garden')return 'Garden waste (subscribers only) · Green bin with brown lid';
    if(c.bin_type==='food')return 'Food waste · Brown outdoor caddy';
  }
  if(code==='E07000225' && c.bin_type==='food' && c.dateSource==='calendar')return 'Food waste · Grey bin with orange lid';
  if(code==='E09000010' && c.dateSource==='estimate' && c.notes)return c.notes+' (estimated)';
  if((code==='E07000145'||code==='E07000044'||code==='E09000010'||code==='E08000030'||code==='E07000225'||code==='E07000045'||code==='E07000086'||code==='E06000043') && c.notes)return c.notes;
  // https://www.canterbury.gov.uk/bins-and-waste/buy-new-bin-or-box/what-goes-your-bins-or-boxes
  // The combined recycling date does not identify a single container.
  if(code==='E07000106'){
    if(c.bin_type==='general')return 'General waste · Black bin or purple sacks';
    if(c.bin_type==='recycling')return 'Recycling · Red and blue bins or boxes';
    if(c.bin_type==='garden')return 'Green bin · Garden waste (subscribers)';
  }
  // Torbay collects the food caddy with the recycling boxes.
  // https://www.torbay.gov.uk/recycling/what-goes-in-my-bin/food-bins/
  if(code==='E06000027' && c.bin_type==='recycling') return 'Recycling and food waste';
  if(code==='E07000131')return ({general:'Black lid (non-recyclable)',recycling:'Blue lid (recycling)',garden:'Green bin (subscribers)'} as Record<string,string>)[c.bin_type]??BIN_LABEL[c.bin_type];
  if(code==='E07000035' && c.bin_type==='recycling' && c.notes?.includes(' + ')) return c.notes;
  if(code==='E07000035' && c.bin_type==='garden') return 'Garden waste (subscribers)';
  if(code==='E08000039' && c.bin_type==='garden' && c.colour==='green')return 'Green bin · Garden waste (subscribers only)';
  if(code==='E08000039' && c.colour==='blue')return 'Blue bin (paper and card)';
  if(code==='E08000039' && c.colour==='brown')return 'Brown bin (mixed recycling)';
  if(code==='E08000039' && c.colour==='black')return 'Black bin (general waste)';
  if(code==='E08000009' && c.bin_type==='other')return 'Bin type unknown (estimated)';
  if(code==='E09000001' && c.dateSource==='estimate' && (c.citySetting==='street'||c.citySetting==='estate')){
    if(c.bin_type==='recycling')return 'Clear recycling sack';
    if(c.bin_type==='food')return c.citySetting==='street'?'Food waste bag':'Food caddy';
    if(c.bin_type==='general' && c.citySetting==='street')return 'White rubbish bag';
  }
  if(code==='S12000011' && c.bin_type==='recycling' && c.colour==='green' && c.notes)
    return c.notes.replace('Green bin (containers)','Green bin (cans, plastics and glass)');
  if((code==='E07000033'||code==='E08000009'||code==='E07000134'||code==='E08000028'||code==='S12000011'||code==='S12000028'||code==='S12000047') && c.notes)return c.notes;
  if(code==='E08000021' && c.bin_type==='garden')return 'Garden waste (subscribers only)';
  if(['E07000140','E07000047','E07000040','E07000064','E07000065'].includes(code) && c.bin_type==='garden')return 'Garden waste (subscribers only)';
  if(code==='E06000008' && c.notes)return c.notes;
  if(code==='E07000202' && c.dateSource==='calendar'){
    if(c.bin_type==='recycling' && c.colour==='green')return 'Green lid · Paper and cardboard';
    if(c.bin_type==='recycling' && c.colour==='blue')return 'Blue bin · Glass, plastics, metals and cartons';
    if(c.notes)return c.notes;
  }
  if(code==='E07000010' && c.notes)return c.notes;
  if(code==='E07000140' && c.notes)return c.notes;
  if((code==='W06000013') && c.bin_type==='food' && c.dateSource==='calendar' && c.notes)return c.notes;
  if(code==='E07000139' && c.bin_type==='food') return 'Food waste caddy';
  if(code==='E07000139' && c.bin_type==='general' && c.colour==='black') return 'Black bin (general waste)';
  if(code==='E06000007' && c.bin_type==='food' && c.dateSource==='calendar')return 'Food waste (council timetable)';
  if(code==='E06000007') return ({general:'Black bin (general waste)',recycling:'Blue bin (recycling)',garden:'Green bin (subscribers)'} as Record<string,string>)[c.bin_type]??BIN_LABEL[c.bin_type];
  if(code==='E06000009' && c.bin_type==='garden' && c.colour==='green'){
    if(c.dateSource==='estimate')return 'Green lid · Garden waste ('+(c.notes==='Date you entered'?'date you entered':'estimated')+')';
    return 'Green lid (garden waste · subscribers)';
  }
  if(code==='E06000009' && c.dateSource==='estimate'){
    const label=c.bin_type==='food'?'Food caddy':c.colour==='grey'?'Grey lid (general waste)':
      c.colour==='brown'?'Brown lid (paper and card)':'Blue lid (glass, cans and plastics)';
    return label+' (estimated)';
  }
  if(code==='E06000009' && c.bin_type==='food')return 'Food caddy';
  if(code==='E06000009' && c.bin_type==='general' && c.colour==='grey' && c.notes!=='Grey bin or red sack')return 'Grey lid (general waste)';
  if(code==='E06000009' && c.bin_type==='general' && c.notes==='Grey bin or red sack')return 'General waste (grey bin or red sack)';
  if(code==='E06000009' && c.bin_type==='recycling'){
    if(c.colour==='brown')return 'Brown lid (paper and card)';
    if(c.colour==='blue')return 'Blue lid (glass, cans and plastics)';
  }
  if(code==='E07000040' && c.bin_type==='recycling')return 'Recycling box and sack';
  if((code==='E07000040'||code==='E07000041') && c.bin_type==='garden')return 'Garden waste (subscribers only)';
  if(code==='E06000010') return ({garden:'Brown bin (food and garden)',general:'Black bin (general waste)',recycling:'Blue bin (recycling)'} as Record<string,string>)[c.bin_type]??BIN_LABEL[c.bin_type];
  if(code==='W06000023'){
    if(c.bin_type==='recycling')return 'Recycling boxes';
    if(c.bin_type==='food')return 'Green food caddy';
    if(c.bin_type==='general' && c.dateSource==='council' && c.colour==='black')return 'Black bin · General waste';
  }
  if(code==='W06000023' && c.bin_type==='other' && c.colour==='purple') return 'Purple bags';
  if((code==='E07000193'||code==='E08000010') && c.notes) return c.notes;
  if(code==='E06000024' && c.bin_type==='garden') return 'Garden waste (subscribers only)';
  if(code==='E06000051' && c.bin_type==='garden') return 'Garden waste (subscribers only)';
  if(code==='E08000031'){
    if(c.bin_type==='garden') return 'Garden waste (subscribers only)';
    if(c.bin_type==='recycling') return 'Black recycling bin';
    if(c.bin_type==='general') return 'General waste (green or brown)';
  }
  if(code==='S12000010' && c.notes) return c.notes;
  if (code==='S12000021' && c.notes) return c.notes+(c.dateSource==='holiday'?' · Holiday change':'');
  if (code==='E09000033' && c.dateSource==='holiday') return BIN_LABEL[c.bin_type]+' · Special collection, time unconfirmed';
  if (code==='E06000066') return somersetLabel(c, BIN_LABEL[c.bin_type]);
  if (code==='E07000147') {
    if (c.bin_type==='general' && c.notes==='Grey bin') return 'Grey bin · General waste';
    if (c.bin_type==='recycling' && c.notes==='Green bin') return 'Green bin · Recycling';
  }
  if (code==='S12000036' && c.dateSource==='calendar'){
    const item=standardContainers(code,c)[0];
    if(item?.colour==='grey' && c.bin_type==='food')return 'Food waste · Grey outdoor food bin';
    if(item?.colour==='grey' && c.bin_type==='general')return 'General waste · Grey wheelie bin';
    if(item?.colour==='green' && c.bin_type==='recycling')return 'Mixed recycling · Green bin';
    if(item?.colour==='blue' && c.bin_type==='glass')return 'Glass · Blue box';
    return c.notes || BIN_LABEL[c.bin_type];
  }
  if (code==='S12000036') return (c.notes || BIN_LABEL[c.bin_type])+
    (c.dateSource==='holiday'?' · Holiday timetable':' (estimated)');
  if (code==='E07000122') {
    if(c.bin_type==='garden')return 'Green garden bin · subscribers only';
    if(c.bin_type==='general')return 'Grey refuse bin';
    if(c.colour==='blue')return 'Blue bin · Paper and cardboard';
    if(c.colour==='brown')return 'Brown bin · Glass, plastic, cans and foil';
  }
  if (code==='E07000125') {
    if(c.bin_type==='general') return 'Green bin · General waste';
    if(c.bin_type==='food') return 'Food caddy';
    if(c.colour==='blue') return 'Blue bin · Glass, cans and plastics';
    if(c.colour==='grey') return 'Grey bin · Paper and cardboard';
    return 'Recycling';
  }
  if (code==='E07000219') return c.bin_type==='general'?'Black waste bin':c.bin_type==='garden'?'Green garden bin · subscribers only':c.bin_type==='recycling'?'Brown lid · Recycling':BIN_LABEL[c.bin_type];
  if (code==='E08000034') return c.bin_type==='garden'?'Brown garden bin':c.bin_type==='general'?'Grey waste bin':'Green recycling bin';
  if ((code === 'S12000019' || code === 'S12000042') && c.notes) return c.notes;
  if (code === 'N09000010' && c.notes) return c.notes;
  if (code === 'S12000005' && c.notes) return c.notes;
  if (code === 'E07000009' && c.notes) return c.notes;
  if (code==='E09000030' && (c.dateSource==='council'||c.dateSource==='holiday'))return c.notes || BIN_LABEL[c.bin_type];
  if (code==='E09000030') return c.bin_type==='recycling' ? 'Clear recycling sacks' : 'Black rubbish sacks';
  if(code==='E07000136' && (c.dateSource==='council'||c.dateSource==='holiday')){
    if(c.bin_type==='recycling' && c.colour==='purple')return bostonPaperLabel;
    if(c.bin_type==='general' && c.colour==='green')return 'Green bin or black sacks · Refuse';
    if(c.bin_type==='food' && c.notes==='Outdoor food waste caddy')return 'Orange-lidded food caddy';
    if(c.bin_type==='recycling' && c.colour==='blue')return 'Blue bin · Mixed dry recycling';
  }
  if ((numberedArea(code)||isAddressMap(code)) && c.notes) return c.notes;
  if (code==='E07000173' && c.dateSource==='council' && c.notes) return c.notes;
  if (code==='E07000172' && c.dateSource==='council' && c.notes) return c.notes;
  const round=residentInfo(code);
  if (round || ['N09000005','E09000011','E09000013','E09000017','E09000019','E09000023','E06000053','E06000046','E06000017','E07000090','E08000023'].includes(code)) {
    const label=code==='E09000013' && c.bin_type==='garden' ? 'Garden waste (subscribers only)' : round && (c.bin_type==='general'||c.bin_type==='recycling') ? round[c.bin_type] : code==='E08000023'
      ? ({general:'Grey household bin',recycling:'Blue recycling bin'} as Record<string,string>)[c.bin_type]??BIN_LABEL[c.bin_type]
      : code==='E06000053' && c.bin_type==='general' ? 'Black sack · General waste'
      : code==='E06000053' && c.bin_type==='glass' ? 'Black box · Glass bottles and jars'
      : code==='E06000053' && c.bin_type==='recycling' && c.colour==='blue' ? 'Blue sack · Paper and card'
      : code==='E06000053' && c.bin_type==='recycling' && c.colour==='red' ? 'Red sack · Plastics and metals'
      : code==='N09000005'
      ? ({general:'Black waste bin',recycling:'Blue recycling bin',food:'Brown food caddy',garden:'Brown bin · Food and garden waste'} as Record<string,string>)[c.bin_type]??BIN_LABEL[c.bin_type]
      : code==='E07000090'
      ? ({general:'Black lid · General waste',recycling:'Green lid · Recycling',food:'Outdoor food bin'} as Record<string,string>)[c.bin_type]??BIN_LABEL[c.bin_type]
      : code==='E06000017'
      ? ({general:'Black waste bin',recycling:'Grey recycling bin',food:'Food caddy',garden:'Green garden bin (subscribers)'} as Record<string,string>)[c.bin_type]??BIN_LABEL[c.bin_type]
      : code==='E09000011'
      ? ({food:'Green top (food and garden)',general:'Black top (general waste)',recycling:'Blue top (recycling)'} as Record<string,string>)[c.bin_type]??BIN_LABEL[c.bin_type]
      : BIN_LABEL[c.bin_type];
    if (!c.dateSource || c.dateSource==='estimate') return label+' (estimated)';
    if((code==='E07000090'||code==='N09000005') && c.dateSource==='holiday' && c.usualDate){
      const original=new Date(c.usualDate).toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
      return label+' · Holiday timetable (moved from '+original+')';
    }
    if (c.dateSource==='holiday') return label+' · Holiday timetable';
    return label;
  }
  if (code==='S12000041') {
    if (c.colour==='grey') return 'Grey bin (plastics, cans and cartons)';
    if (c.colour==='blue') return 'Blue bin (paper and card)';
    if (c.colour==='green') return 'Green bin (garden subscribers)';
    if (c.colour==='purple') return 'Purple bin (general waste)';
    if (c.colour==='brown') return 'Brown food caddy';
  }
  if (code==='E06000033' && c.bin_type==='recycling') {
    if (c.colour==='pink') return 'Pink lid recycling';
    if (c.colour==='blue') return 'Blue lid recycling';
  }
  if ((code==='E09000004'||code==='E09000006') && c.bin_type==='recycling') {
    if (/paper|cardboard/i.test(c.notes??'')) return 'Paper and card';
    if (/plastics|cans|glass/i.test(c.notes??'')) return 'Plastics, cans and glass';
  }
  if (code==='E07000069') {
    if (c.bin_type==='recycling') return 'Blue and pink sacks';
    if (c.bin_type==='general') return 'Black sacks';
  }
  if (code==='E07000208') {
    if (c.bin_type==='recycling' && /recycling and food|dmrfood/i.test(c.notes??'')) return 'Recycling and food';
    if (c.bin_type==='general' && /refuse and glass|refuseglass/i.test(c.notes??'')) return 'Refuse and glass';
  }
  if (code==='E07000120' && c.bin_type==='general' && c.colour==='grey') return 'Grey bin · General waste';
  if (code==='E07000120' && c.bin_type==='recycling') {
    if (c.colour==='brown') return 'Brown bin · Paper and cardboard';
    if (c.colour==='blue') return 'Blue bin · Plastics, cans and glass';
    if (/paper and cardboard/i.test(c.notes??'')) return 'Paper and cardboard';
    if (/plastics\/cans and glass/i.test(c.notes??'')) return 'Plastics, cans and glass';
  }
  if (code==='E07000075' && c.notes && c.bin_type!=='garden') return c.notes;
  if (code==='S12000039' && c.colour==='brown') return 'Brown bin (food waste)';
  if (code==='S12000039' && c.bin_type==='other' && c.notes) return c.notes;
  if (code==='N09000009' && c.bin_type==='garden') return 'Garden and food waste (brown bin)';
  if (code==='N09000008' && c.notes) return c.notes;
  if (code==='E06000011' && c.bin_type==='garden') return 'Food and garden waste';
  if (code==='E08000035' && c.notes==='BrownFoodGardenCombined') return 'Food and garden waste';
  if (code==='W06000014') {
    if(c.dateSource==='estimate') return BIN_LABEL[c.bin_type]+' (estimated)';
    if(c.bin_type==='garden') return 'Garden waste (subscribers)';
    if(c.bin_type==='general') return 'Black bags';
  }
  if (code==='E07000215' && c.bin_type==='other' && c.notes) return c.notes;
  if ((code==='E07000061'||code==='E07000063') && c.dateSource==='calendar') {
    return (c.bin_type==='garden'?'Garden waste (subscribers)':BIN_LABEL[c.bin_type])+' · Calendar';
  }
  if (code==='E07000118' && c.bin_type==='recycling' && c.colour==='brown') return 'Paper and card';
  if (['E07000112','E07000124','E07000142','E07000139','E09000008','E06000063','E07000211'].includes(code) && c.bin_type === 'recycling' && c.notes) return c.notes;
  if (['E07000098','E07000132','E07000208','E07000074','E07000042','E07000127','E07000061','E07000063','E07000200','E07000203','E07000209','E07000196','E07000118','E07000126','E07000092','E08000032','E08000027','E09000031','W06000006','E07000043','E07000103','E07000046','E07000179','E07000180'].includes(code) && c.bin_type === 'garden') return 'Garden waste (subscribers)';
  if ((code === 'S12000023' || code === 'S12000027') && c.notes) return c.notes;
  if (code === 'S12000013' && c.bin_type === 'food') return 'Organic waste';
  if (['S12000048','S12000040'].includes(code) && c.notes) return c.notes;
  if (code === 'E09000018' && c.notes && ['glass','recycling'].includes(c.bin_type)) return c.notes;
  if (code === 'E07000108' && c.notes?.startsWith('Paper/Card')) return 'Paper and card';
  if (['E07000079','E07000080','E07000181'].includes(code) && c.notes) return c.notes;
  if(code==='S12000033'){
    const item=standardContainers(code,c)[0];
    if(item?.lid==='brown')return 'Food and permitted garden waste · Brown lid';
    if(item?.lid==='blue')return 'Mixed recycling · Blue lid';
    if(item?.colour==='grey')return 'General waste · Grey bin';
  }
  if (code === 'S12000017' && c.bin_type==='recycling' && c.notes) return c.notes;
  if (code === 'S12000038') {
    if (c.colour === 'blue') return 'Paper and cardboard';
    if (c.colour === 'green' && c.bin_type === 'recycling') return 'Plastics, cans and glass';
    if (c.colour === 'brown') return 'Food and permitted garden waste';
  }
  if (code === 'N09000001') {
    if (/^brown bins?$/i.test(c.notes ?? '')) return 'Garden and food waste';
    if (/^wheelie boxes$/i.test(c.notes ?? '')) return 'Recycling boxes';
  }
  if (code === 'N09000011' && /garden and food waste/i.test(c.notes ?? '')) {
    return 'Garden and food waste';
  }
  return BIN_LABEL[c.bin_type] ?? c.bin_type;
}
