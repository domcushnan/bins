// Server-only open building labels. No property IDs or stored schedules.
import brighton from './brighton-suggestions.json';
import newcastle from './newcastle-suggestions.json';
import nottingham from './nottingham-suggestions.json';

const sources={E06000043:brighton,E08000021:newcastle,E06000018:nottingham};
type Area=keyof typeof sources;
const lists:Partial<Record<Area,Record<string,string[]>>>={};

export function homeSuggestions(code:Area,postcode:string):string[]|undefined{
  const rows:Record<string,string[]>=lists[code]??=JSON.parse(sources[code].buildings);
  return Object.hasOwn(rows,postcode)?rows[postcode]:undefined;
}
