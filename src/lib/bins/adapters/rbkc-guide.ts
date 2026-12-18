import {createHash} from 'node:crypto';
import {unstable_cache} from 'next/cache';

export type GardenArea='North'|'South';
type Cell={text:string;x:number;y:number};
const guide='https://www.rbkc.gov.uk/sites/default/files/media/documents/Waste%20Garden%20Calendar%202026%20to%202027.pdf';
const digest='aba07f33f6979f2b5979a44d1aedcb1b9e4d89404d8df62abbce8efaa8b884ce';

// Pages 4–23 have two independent Street / Area columns. Never match by
// prefix, postcode, or nearest street. Reject changed or duplicate rows.
export function guidePairs(pages:Cell[][]){
  const areas=new Map<string,GardenArea>();
  for(const page of pages){
    for(const [i,cell] of page.entries()){
      if(cell.text!=='North' && cell.text!=='South')continue;
      const street=page[i-1];
      if(!street||Math.abs(street.y-cell.y)>1||cell.x-street.x<140||cell.x-street.x>143 ||
        ![26,31,215,221].includes(street.x))throw Error('Garden guide layout changed');
      const key=street.text.replaceAll('’',"'");
      if(!key||areas.has(key))throw Error('Ambiguous street in garden guide');
      areas.set(key,cell.text);
    }
  }
  return [...areas.entries()];
}

export async function parseGuide(bytes:Uint8Array){
  // Dates on page two are tied to this edition. A changed guide requires
  // review before serving the old dates against new street assignments.
  if(createHash('sha256').update(bytes).digest('hex')!==digest)return [];
  const pdf=await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc=await pdf.getDocument({data:bytes,isEvalSupported:false}).promise;
  try{
    if(doc.numPages!==24)throw Error('Unexpected garden guide length');
    const pages:Cell[][]=[];
    for(let i=4;i<=23;i++){
      const page=await doc.getPage(i);
      const content=await page.getTextContent();
      pages.push(content.items.flatMap(c=>'str' in c && c.str.trim()?
        [{text:c.str.trim(),x:Math.round(c.transform[4]),y:Math.round(c.transform[5])}]:[]));
    }
    const pairs=guidePairs(pages);
    if(pairs.length!==998)throw Error('Incomplete garden guide');
    return pairs;
  }finally{await doc.destroy();}
}

// Cache the parsed public timetable once for the borough. No address,
// postcode or user selection is sent to the publisher or used as a cache key.
const read=unstable_cache(async()=>{
  const response=await fetch(guide,{cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(!response.ok)return null;
  const bytes=new Uint8Array(await response.arrayBuffer());
  if(bytes.length>3000000)return null;
  return parseGuide(bytes);
},['rbkc-garden-guide',digest],{revalidate:86400});

let pending:Promise<Map<string,GardenArea>|null>|undefined;
export function readGardenGuide(){
  if(!pending)pending=read().then(pairs=>pairs?new Map(pairs):null).catch(()=>null)
    .finally(()=>{pending=undefined;});
  return pending;
}
