import areas from './bucks-areas.json';
import type {BucksArea} from './types';

// See scripts/bucks-areas.py. No weekday or rotation is inferred from a district.
const north=new Set(areas.north.split(' '));
const south=new Set(areas.south.split(' '));
export function bucksArea(postcode:string):BucksArea{
  const pc=postcode.replace(/\s/g,'').toUpperCase();
  return north.has(pc)?'north':south.has(pc)?'south':'unknown';
}
