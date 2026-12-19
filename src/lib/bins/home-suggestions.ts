// Server-only open building labels. No property IDs or stored schedules.
import sheffield from './sheffield-suggestions.json';
import edinburgh from './edinburgh-suggestions.json';
import nuneaton from './nuneaton-suggestions.json';
import brighton from './brighton-suggestions.json';
import eastleigh from './eastleigh-suggestions.json';
import chichester from './chichester-suggestions.json';
import newcastle from './newcastle-suggestions.json';
import nottingham from './nottingham-suggestions.json';

import enfield from './enfield-suggestions.json';
import fylde from './fylde-suggestions.json';
const sources={E07000119:fylde,E09000010:enfield,E07000225:chichester,E07000086:eastleigh,E07000219:nuneaton,S12000036:edinburgh,E08000039:sheffield,E06000043:brighton,E08000021:newcastle,E06000018:nottingham};
type Area=keyof typeof sources;
const lists:Partial<Record<Area,Record<string,string[]>>>={};

export function homeSuggestions(code:Area,postcode:string):string[]|undefined{
  const rows:Record<string,string[]>=lists[code]??=JSON.parse(sources[code].buildings);
  return Object.hasOwn(rows,postcode)?rows[postcode]:undefined;
}
