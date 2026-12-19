import type {BinAddress} from './types';

// Whole-street records reviewed 18–19 December 2026. The directory record
// number identifies the source, never a property. Recheck with the next
// calendars. Do not infer routes for neighbouring streets or postcodes.
const streets=[
  ['Somerset Drive','CV108DD','Monday','B',268795],
  ['Watitune Avenue','CV100BF CV100DG','Tuesday','B',269477],
  ['Smorrall Lane','CV120JP CV120JR CV120JW','Friday','A',269832],
  ['Camp Hill Road','CV100JT CV100JU','Monday','A',269982],
  ['Roman Avenue','CV116AF CV116ZS','Wednesday','A',268675],
  ['The Lawns','CV120NG','Friday','A',269843],
  ['Green Lane','CV109EA CV109EG CV109EQ','Monday','A',270014],
  ['Westmorland Avenue','CV108BT','Monday','B',268826],
  ['Caesar Drive','CV116ZD CV116ZF','Wednesday','A',269503],
  ['Romulus Way','CV116ZP','Wednesday','A',268674],
  ['Julius Way','CV116ZR','Wednesday','A',269564],
  ['Bermuda Village','CV107PN CV107PW','Tuesday','A',269191],
  ['Hadrian Way','CV116GS','Wednesday','A',269553],
  ['Adderley Avenue','CV100DQ CV100FB','Tuesday','B',269327],
  ['Plough Hill Road','CV109NY','Monday','B',268775],
  ['Valens Crescent','CV116ZG','Wednesday','A',268631],
  ['Neptune Close','CV116ZE','Wednesday','A',268933],
  ['Hayloft Way','CV117AD','Wednesday','A',269556],
  ['Feather Lane','CV107GN','Tuesday','A',269223],
  ['Kingsbridge Road','CV100BY CV100BZ CV100DB','Wednesday','A',269568],
  ['Maize Way','CV109AN','Monday','B',268756],
  ['Mark Anthony Close','CV116ZU','Wednesday','A',268705],
  ['Galba Avenue','CV116ZL','Wednesday','A',269547],
  ['Shearing Crescent','CV100FF','Tuesday','B',269449],
  ['Berrington Road','CV100LB CV100LE','Monday','A',269973],
  ['Adelie Road','CV109GZ','Monday','B',270090],
  ['Reapers Close','CV100FE','Tuesday','B',269436],
  ['Lower Farm Way','CV100FD','Tuesday','B',269407],
  ['Church Lane','CV100EX CV100EY','Tuesday','B',269351,'church-lane-nuneaton'],
  ['Windrower Close','CV117AB','Wednesday','A',268622],
  ['Crossing Gates','CV116GR','Tuesday','B',269364],
  ['Cygnet Avenue','CV107GP','Tuesday','A',269213],
  ['Hereward Way','CV100FA','Tuesday','B',269393],
  ['Higham Lane','CV116AG CV116AL CV116BD','Wednesday','A',269559],
  ['Augustus Close','CV116GT','Wednesday','A',269491],
] as const;

export function nuneatonStreet(postcode:string,homes:string[]|undefined,options:BinAddress[]){
  const pc=postcode.toUpperCase().replace(/\s/g,'');
  const route=streets.find(([,codes])=>codes.split(' ').includes(pc));
  if(!route || !homes?.length || new Set(homes).size!==homes.length)return null;
  const [street,,day,week,record,slug]=route;
  if(!homes.every(h=>/^\d+ /.test(h) && h.slice(h.indexOf(' ')+1)===street))return null;
  const choices=options.filter(o=>o.uprn==='nb27-'+pc+'-'+day+'-'+week &&
    o.postcode.replace(/\s/g,'').toUpperCase()===pc && o.display.startsWith(day+' '+week+' · '));
  if(choices.length!==1)return null;
  const url='https://www.nuneatonandbedworth.gov.uk/directory-record/'+record+'/'+(slug??street.toLowerCase().replaceAll(' ','-'));
  return {homes,choice:choices[0],name:day+' '+week,url};
}
