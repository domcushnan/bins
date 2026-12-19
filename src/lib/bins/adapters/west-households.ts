import {createHash} from 'node:crypto';
import labels from '../../../../public/west-oxon-open.json';
import checks from '../west-oxon-checked.json';
import {westOxfordshireOptions} from './west-oxfordshire-rounds';
import {printedOptions} from './printed-options';
import {londonDateKey} from '../collection-time';

// Match December's observed household services to exactly one published
// round. Resolve that same round on later visits, retaining the manual picker.
export function westHomeOptions(postcode:string,now=new Date()){
  const choices=westOxfordshireOptions(postcode,now);
  if(!Object.hasOwn(checks,postcode) || londonDateKey(now)<'2026-12-19')return choices;
  const pc=postcode as keyof typeof checks;
  const check=checks[pc];
  const names=labels[pc].filter(line=>
    createHash('sha256').update(pc+'/'+line).digest('hex').slice(0,24)===check.key);
  if(names.length!==1)return choices;
  const matches=westOxfordshireOptions(pc,new Date('2026-12-19T12:00Z')).filter(({collections})=>
    collections.find(c=>c.bin_type==='general')?.date===check.day &&
    collections.find(c=>c.bin_type==='food')?.date===check.day &&
    (!check.recycling || collections.find(c=>c.bin_type==='recycling')?.date===check.recycling));
  if(matches.length!==1)return choices;
  const current=choices.find(r=>r.choice.uprn===matches[0].choice.uprn);
  if(!current)return choices;
  const display=names[0]+', '+pc;
  return [{choice:{postcode,display,uprn:'wo26-home-'+check.key},address:display,collections:current.collections},...choices];
}
export const westHouseholds=printedOptions(westHomeOptions);
