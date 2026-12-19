import {checkThursdays} from './edinburgh-thursdays';
import type {BinCollection} from './types';
import {daysBetween} from './collection-time';

// Whole-street records only. Numbers refer to Edinburgh's recycling and waste
// directory records. Exclude entries restricted to house numbers or sections.
// https://www.edinburgh.gov.uk/directory-record/1719078/bonaly-wester
const wed2=new Set([
  'bonaly wester', // 1719078
  'stenhouse avenue west', // 1722436
  'sighthill drive', // 1722232
  'newcraighall drive', // 1721523
  'redhall road', // 1722022
  'colinton road', // 1719623
  'whitson terrace', // 1722851
  'lockharton gardens', // 1721129
  'sleigh drive', // 1722277
  'craigentinny road', // 1719715
  'inglis green gait', // 1720840
]);

// Match the published December calendar with both dated services at the
// selected address. No projected glass collections or postcode-wide defaults.
// https://www.edinburgh.gov.uk/downloads/file/30262/wednesday-2-kerbside-calendar
export function edinburghKerbside(street:string,events:BinCollection[]){
  const rows=[...checkThursdays(street,events)];
  const dates=(type:BinCollection['bin_type'])=>rows.filter(c=>c.bin_type===type).map(c=>c.date).sort();
  const recycling=dates('recycling');
  const general=dates('general');
  if(wed2.has(street.trim().toLowerCase()) && recycling[0]==='2026-12-23' &&
      general[0]==='2026-12-30' && !dates('glass').length){
    rows.push({date:'2026-12-23',bin_type:'glass',notes:'Glass box',colour:'unknown',
      frequency:'unknown',dateSource:'calendar'});
  }
  // https://www.edinburgh.gov.uk/festivedates
  // https://www.edinburgh.gov.uk/foodwaste
  // Only identify the weekly organic stream within the brown-bin pause.
  const paused=rows.filter(c=>c.bin_type==='other' && c.notes==='Organic waste (type unconfirmed)')
    .map(c=>c.date).sort().filter(d=>d>='2026-12-14' && d<='2027-01-10');
  if(paused.length<2||!paused.every((d,i)=>!i||daysBetween(paused[i-1],d)===7))return rows;
  return rows.map((row):BinCollection=>row.bin_type==='other' && row.notes==='Organic waste (type unconfirmed)' &&
    paused.includes(row.date)?{...row,bin_type:'food',notes:'Food caddy'}:row);
}
