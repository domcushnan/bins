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
] as const;

export function nuneatonStreet(postcode:string,homes:string[]|undefined,options:BinAddress[]){
  const pc=postcode.toUpperCase().replace(/\s/g,'');
  const route=streets.find(([,codes])=>codes.split(' ').includes(pc));
  if(!route || !homes?.length || new Set(homes).size!==homes.length)return null;
  const [street,,day,week,record]=route;
  if(!homes.every(h=>/^\d+ /.test(h) && h.slice(h.indexOf(' ')+1)===street))return null;
  const choices=options.filter(o=>o.uprn==='nb27-'+pc+'-'+day+'-'+week &&
    o.postcode.replace(/\s/g,'').toUpperCase()===pc && o.display.startsWith(day+' '+week+' · '));
  if(choices.length!==1)return null;
  const url='https://www.nuneatonandbedworth.gov.uk/directory-record/'+record+'/'+street.toLowerCase().replaceAll(' ','-');
  return {homes,choice:choices[0],name:day+' '+week,url};
}
