import {it,expect} from 'vitest';
import {fyldeFoodReminders} from '../fylde-calendar';
import {binableEvents,payload,requestSchema} from '../binable';
import {collectionLabel} from '../collection-label';
import {standardContainers} from '../containers';
import {homeSuggestions} from '../home-suggestions';
import {readCopy} from '../device-calendar';
import homes from '../fylde-suggestions.json';

const code='E07000119',postcode='FY8 2HA',now=new Date('2026-12-19T12:00Z');
const input={code,postcode,houseNumber:'1',street:'Example Road',consent:true} as const;
const address=payload(input);
const collections={
  residualWaste:{dates:['2026-12-18','2027-01-02','2027-01-02','2027-01-15']},
  paper:{dates:['2026-12-24','2027-01-08']},reusableMaterials:{dates:['2026-12-24','2027-01-08','2027-03-12']},
  hedgeTreeTrimming:{dates:['2027-01-08']},bio:{dates:['2027-03-12']},
};
const reply={address,collections,provider:{name:'Bartec Collective (Example, Fylde)'}};
it('requires consent and the correct postcode, provider and numbered home',()=>{
  for(const bad of [{consent:false},{code:'E06000018'},{postcode:'FY4 5FW'},{postcode:'FY18 2HA'}])
    expect(requestSchema.safeParse({...input,...bad}).success).toBe(false);
  for(const bad of [{provider:{name:'ReCollect'}},{provider:{name:'Bartec Collective (Other Fylde)'}},{address:{...address,zip:'FY82BN'}},{address:{...address,houseNumber:'11'}}])
    expect(binableEvents({...reply,...bad},address,now)).toEqual([]);
});
it('can submit all open Fylde labels without property identifiers',()=>{
  const rows:Record<string,string[]>=JSON.parse(homes.buildings);
  expect(Object.keys(rows)).toHaveLength(110);
  let n=0;
  for(const [pc,labels] of Object.entries(rows)){
    const city=pc.startsWith('FY8 ')?'Lytham St Annes':
      ['PR4 1AE','PR4 1AH','PR4 1AY','PR4 1EP','PR4 1EQ','PR4 1XD','PR4 1XE','PR4 1YA','PR4 1ZA'].includes(pc)?'Warton':'Freckleton';
    expect(homeSuggestions(code,pc)).toEqual(labels);
    expect(new Set(labels).size).toBe(labels.length);
    for(const label of labels){
      const [houseNumber,...rest]=label.split(' '),street=rest.join(' ');
      const parsed=requestSchema.parse({...input,postcode:pc,street,houseNumber});
      expect(payload(parsed)).toEqual({houseNumber,street,zip:pc.replace(' ',''),country:'GB',city});
      n++;
    }
  }
  expect(n).toBe(1094);
});
it('keeps reported festive dates once and omits the unpaired stream and ambiguous organics',()=>{
  const events=binableEvents(reply,address,now);
  expect(events.map(c=>[c.date,collectionLabel(code,c)])).toEqual([
    ['2026-12-24','Recycling · Blue bin and brown paper bin'],['2027-01-02','Grey rubbish bin'],
    ['2027-01-08','Recycling · Blue bin and brown paper bin'],['2027-01-08','Green garden bin (subscribers only)'],
    ['2027-01-15','Grey rubbish bin']]);
  expect(events.map(c=>standardContainers(code,c).map(x=>x.colour))).toEqual([['blue','brown'],['grey'],['blue','brown'],['green'],['grey']]);
  const raw=JSON.stringify({council:'Fylde',gss_code:code,postcode,provider:'binable',uprn:'',
    address:'1 Example Road, '+postcode,cached_at:now.toISOString(),expires_at:'2026-12-19T13:00:00.000Z',collections:events});
  expect(readCopy(raw,now)?.collections).toEqual(events);
});
it('rejects malformed or unknown active streams and never gives garden dates alone',()=>{
  for(const extra of [{paper:{dates:['invalid']}},{newService:{dates:['2027-01-05']}}])
    expect(binableEvents({...reply,collections:{...collections,...extra}},address,now)).toEqual([]);
  const invalid={residualWaste:{dates:['2026-12-25','2027-01-01']},hedgeTreeTrimming:{dates:['2027-01-08']}};
  expect(binableEvents({...reply,collections:invalid},address,now)).toEqual([]);
  const events=binableEvents({...reply,collections:{...collections,hedgeTreeTrimming:{dates:['2026-12-24','2027-01-02']}}},address,now);
  expect(events.some(c=>c.bin_type==='garden')).toBe(false);
});

it('adds opt-in food reminders only on distinct, still upcoming main bin days and keeps source rows intact',()=>{
  const events=binableEvents(reply,address,now);
  const rows=[...events,events[1],{...events[3],date:'2027-01-22'}];
  const food=fyldeFoodReminders(rows,'2027-01-02');
  expect(food.map(c=>c.date)).toEqual(['2027-01-02','2027-01-08','2027-01-15']);
  expect(food.every(c=>c.dateSource==='estimate' && collectionLabel(code,c)==='Light grey food caddy (estimated)')).toBe(true);
  expect(standardContainers(code,food[0])).toEqual([{kind:'caddy',colour:'light grey',contents:'Food waste'}]);
  expect(rows.some(c=>c.bin_type==='food')).toBe(false);
  expect(fyldeFoodReminders([...rows,{...food[0],dateSource:'calendar'}],'2027-01-02')).toEqual([]);
  expect(fyldeFoodReminders([events[3]],'2027-01-02')).toEqual([]);
});

it('validates a Freckleton address and preserves the moved Tuesday visit',()=>{
  const fields={...input,postcode:'pr41ab'};
  const home=payload(requestSchema.parse(fields));
  expect(home.city).toBe('Freckleton');
  expect(homeSuggestions(code,'PR4 1AB')).toHaveLength(41);
  const record={...reply,address:home,collections:{
    residualWaste:{dates:['2026-12-21','2027-01-05']},
    reusableMaterials:{dates:['2026-12-29']},paper:{dates:['2026-12-29']},
  }};
  expect(binableEvents(record,home,now).map(c=>[c.date,c.bin_type])).toEqual([
    ['2026-12-21','general'],['2026-12-29','recycling'],['2027-01-05','general'],
  ]);
  for(const city of ['Preston','Lytham St Annes','Warton']){
    const wrong={...home,city};
    expect(binableEvents({...record,address:wrong},wrong,now)).toEqual([]);
  }
  for(const bad of [{consent:false},{postcode:'PR4 3SY'},{postcode:'PR4 9ZZ'},{code:'E06000018'}])
    expect(requestSchema.safeParse({...fields,...bad}).success).toBe(false);
});

it('routes manual PR4 homes by village without borrowing a nearby calendar',async()=>{
  const {default:villages}=await import('../fylde-villages.json');
  const all=Object.values(villages).flat();
  expect(new Set(all).size).toBe(208);
  let manual=0;
  for(const [city,units] of Object.entries(villages)){
    for(const zip of units){
      const pc=zip.slice(0,3)+' '+zip.slice(3);
      const fields={...input,postcode:pc};
      const selected=payload(requestSchema.parse(fields));
      expect(selected.city).toBe(city);
      expect(requestSchema.safeParse({...fields,consent:false}).success).toBe(false);
      expect(requestSchema.safeParse({...fields,code:'E06000018'}).success).toBe(false);
      expect(binableEvents({...reply,address:selected},selected,now).length).toBeGreaterThan(0);
      const wrong={...selected,city:city==='Warton'?'Freckleton':'Warton'};
      expect(binableEvents({...reply,address:wrong},wrong,now)).toEqual([]);
      if(!homeSuggestions(code,pc))manual++;
    }
  }
  expect(manual).toBe(191);
});
