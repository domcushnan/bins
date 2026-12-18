import { createHash } from 'node:crypto';

// Form positions can change between requests. Return a label fingerprint
// and only use the position of a unique match in the fresh form.
export function labelChoices(prefix:string, postcode:string, labels:string[]) {
  const compact = postcode.replace(/\s/g,'').toUpperCase();
  const options = labels.map((s,index)=>{
    const display = s.trim().replace(/\s+/g,' ');
    const uprn = prefix+'-'+createHash('sha256').update(display.toUpperCase()).digest('hex').slice(0,32);
    return {display,index,postcode,uprn};
  }).filter(x=>x.display.toUpperCase().replace(/\s/g,'').endsWith(compact));
  const unique = options.filter(o=>options.filter(x=>x.uprn===o.uprn).length===1);
  return {
    offers:unique.map(({display,postcode,uprn})=>({display,postcode,uprn})),
    match:(id?:string)=>unique.find(o=>o.uprn===id),
  };
}
