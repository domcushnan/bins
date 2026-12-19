import {it,expect} from 'vitest';
import {binableEvents,payload,requestSchema} from '../binable';
import {collectionLabel} from '../collection-label';
import units from '../bucks-binable.json';
import homes from '../../../../public/bucks-north.json';
import {readCopy} from '../device-calendar';
const code='E06000060',postcode='HP21 7AG',now=new Date('2026-12-19T10:00Z');
const input={code,postcode,houseNumber:'12',street:'Example Street',consent:true} as const;
const address=payload(input);
const reply={address:{...address,created:1},provider:{name:'Buckinghamshire Council'},collections:{
  bio:{dates:['2026-12-29']},residualWaste:{dates:['2026-12-29','2026-12-29']},
  reusableMaterials:{dates:['2027-01-05']}}};
it('accepts every numbered home in the selected North units without sending council references',()=>{
  let n=0;
  for(const pc of units){
    const rows: string[][]=(homes as Record<string,string[][]>)[pc.slice(0,-3)+' '+pc.slice(-3)];
    expect(new Set(rows.map(([label])=>label)).size).toBe(rows.length);
    for(const [label] of rows){
      const [houseNumber,...street]=label.split(' ');
      const data=requestSchema.parse({...input,postcode:pc,houseNumber,street:street.join(' ')});
      expect(payload(data)).toEqual({country:'GB',city:pc.startsWith('MK')?'Buckingham':'Aylesbury',zip:pc,houseNumber,street:street.join(' ')});
      n++;
    }
  }
  expect(n).toBe(3305);
  for(const bad of [{consent:false},{code:'E06000018'},{postcode:'HP11 2TT'}])
    expect(requestSchema.safeParse({...input,...bad}).success).toBe(false);
});
it('keeps the exact holiday dates, North containers and saved labels',()=>{
  const collections=binableEvents(reply,address,now);
  expect(collections.map(c=>[c.date,collectionLabel(code,c)])).toEqual([
    ['2026-12-29','Green food caddy'],['2026-12-29','Green rubbish bin'],['2027-01-05','Recycling · Green bin with blue lid']]);
  const saved=JSON.stringify({collections,council:'Buckinghamshire',gss_code:code,postcode,provider:'binable',uprn:'',
    address:'12 Example Street, '+postcode,cached_at:now.toISOString(),expires_at:'2026-12-20T10:00:00.000Z'});
  expect(readCopy(saved,now)?.collections.map(c=>c.bucksArea)).toEqual(['north','north','north']);
});
it('rejects mismatches and closed dates and leaves ambiguous organics unclassified',()=>{
  for(const bad of [{address:{...address,houseNumber:'2'}},{provider:{name:'Buckinghamshire Council West'}},
    ...['2026-12-25','2027-01-01','2027-02-30'].map(d=>({collections:{bio:{dates:[d]}}}))])
    expect(binableEvents({...reply,...bad},address,now)).toEqual([]);
  expect(binableEvents({...reply,collections:{bio:{dates:['2027-01-25']}}},address,now)[0].bin_type).toBe('other');
});

it('uses the district and service area for manual entry, with an exact match required',async()=>{
  const {default:areas}=await import('../bucks-areas.json');
  const {default:south}=await import('../bucks-south-units.json');
  const listed=new Set([...units,...south]);
  let manual=0;
  for(const side of ['north','south'] as const){
    for(const zip of areas[side].split(' ')){
      const district=zip.slice(0,-3);
      const town=side==='north'
        ? district==='MK18'?'Buckingham':/^HP(1[789]|2[012])$/.test(district)?'Aylesbury':null
        : district==='SL7'?'Marlow':/^HP[67]$/.test(district)?'Amersham':/^HP1[1-4]$/.test(district)?'High Wycombe':null;
      const fields={...input,postcode:zip};
      const result=requestSchema.safeParse(fields);
      if(!town){expect(result.success).toBe(false);continue;}
      if(!result.success || payload(result.data).city!==town)throw Error('Unexpected postal town at '+zip);
      if(!listed.has(zip))manual++;
    }
  }
  expect(manual).toBe(7870);
  for(const postcode of ['HP14 4BA','HP13 7LF','HP21 8FZ','MK18 1QJ']){
    const data={...input,postcode};
    expect(requestSchema.safeParse({...data,consent:false}).success).toBe(false);
    const home=payload(requestSchema.parse(data));
    const mismatch={...home,city:home.city==='Buckingham'?'Aylesbury':'Buckingham'};
    expect(binableEvents({...reply,address:mismatch},mismatch,now)).toEqual([]);
    expect(binableEvents({...reply,address:{...home,houseNumber:'3'}},home,now)).toEqual([]);
  }
});
