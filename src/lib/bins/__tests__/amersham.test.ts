import {it,expect} from 'vitest';
import {binableEvents,payload,requestSchema} from '../binable';
import {collectionLabel} from '../collection-label';
import {standardContainers} from '../containers';
import homes from '../../../../public/bucks-south.json';
import units from '../bucks-south-units.json';
import areas from '../bucks-areas.json';
import {readCopy} from '../device-calendar';
const code='E06000060',postcode='HP6 5DD',now=new Date('2026-12-19T10:00Z');
const input={code,postcode,street:'Example Street',houseNumber:'14',consent:true} as const;
const address=payload(input);
const visit={dates:['2026-12-29']},recycling={dates:['2027-01-05']};
const collections={paper:recycling,bio:visit,residualWaste:visit,reusableMaterials:recycling,toxic:recycling};
const reply={provider:{name:'Buckinghamshire Council'},address,collections};
it('only offers the open South labels and posts a numbered address with the correct postal town',()=>{
  expect(units).toEqual(Object.keys(homes).map(pc=>pc.replace(' ','')));
  const south=new Set(areas.south.split(' '));
  let n=0;
  for(const [pc,labels] of Object.entries(homes)){
    const zip=pc.replace(' ','');
    expect(south.has(zip)).toBe(true);
    expect(pc).toMatch(/^(HP[67]|HP12|SL7) /);
    expect(new Set(labels).size).toBe(labels.length);
    for(const label of labels){
      const [houseNumber,...parts]=label.split(' ');
      const street=parts.join(' ');
      const data=requestSchema.parse({...input,postcode:pc,houseNumber,street});
      expect(payload(data)).toEqual({city:pc.startsWith('HP12 ')?'High Wycombe':pc.startsWith('SL7 ')?'Marlow':'Amersham',country:'GB',street,houseNumber,zip});
      n++;
    }
  }
  expect(n).toBe(2472);
  expect(requestSchema.safeParse({...input,consent:false}).success).toBe(false);
  const mismatch={...address,city:'High Wycombe'};
  expect(binableEvents({...reply,address:mismatch},mismatch,now)).toEqual([]);
  const wrong={...address,city:'Aylesbury'};
  expect(binableEvents({...reply,address:wrong},wrong,now)).toEqual([]);
});
it('keeps direct South dates, combines paper and mixed containers on shared dates and excludes the unknown stream',()=>{
  const events=binableEvents(reply,address,now);
  expect(events.map(c=>[c.date,collectionLabel(code,c)])).toEqual([
    ['2026-12-29','Brown food caddy'],['2026-12-29','Black rubbish bin'],
    ['2027-01-05','Recycling · Blue bin and black paper box']]);
  expect(events.flatMap(c=>standardContainers(code,c).map(x=>[x.kind,x.colour]))).toEqual([
    ['caddy','brown'],['bin','black'],['bin','blue'],['box','black']]);
  const raw=JSON.stringify({council:'Buckinghamshire',gss_code:code,postcode,provider:'binable',uprn:'',
    address:'14 Example Street, '+postcode,cached_at:now.toISOString(),expires_at:'2026-12-19T11:00:00.000Z',collections:events});
  expect(readCopy(raw,now)?.collections).toEqual(events);
  expect(binableEvents({...reply,collections:{toxic:recycling}},address,now)).toEqual([]);
});
it('never invents a second container on dates where only one South recycling service is listed',()=>{
  const rows=binableEvents({...reply,collections:{paper:visit,reusableMaterials:recycling}},address,now);
  expect(rows.map(c=>collectionLabel(code,c))).toEqual(['Paper and card · Black box','Mixed recycling · Blue bin']);
  expect(rows.map(c=>standardContainers(code,c).map(x=>x.kind))).toEqual([['box'],['bin']]);
  expect(binableEvents({...reply,collections:{...collections,paper:{dates:['bad']}}},address,now)).toEqual([]);
});
