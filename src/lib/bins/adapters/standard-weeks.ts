import {londonDateKey} from '../collection-time';
import type {BinCollection} from '../types';
import {printedOptions} from './printed-options';

// The resident supplies a known regular collection date. Never assign a phase by
// street, postcode or the date of a black bin on a four-week round.
// https://www.e-lindsey.gov.uk/article/20911/Changes-to-Recycling-Collections-FAQs
// https://www.e-lindsey.gov.uk/article/30723/Food-waste-caddy-deliveries-have-started
// https://councillors.halton.gov.uk/documents/s35975/Household%20Waste%20-%20App%201.doc.pdf
// https://www.halton.gov.uk/bins-and-recycling/which-bin/weekly-food-waste-collections
// https://burnley.gov.uk/waste-recycling/recycling/food-waste/
// https://burnley.gov.uk/waste-recycling/recycling/
type Code='E07000137'|'E06000006'|'E07000117';
const anchor=Date.parse('2026-11-16');
const dayMs=86400000;
export const lastStandardDay='2027-03-25';

export function standardWeeks(code:Code,postcode:string,now=new Date()){
  const today=londonDateKey(now);
  if(today<'2026-12-18'||today>lastStandardDay)return [];
  const east=code==='E07000137',halton=code==='E06000006';
  const cycle=east?4:2;
  const start=Math.floor((Date.parse(today)-anchor)/(7*dayMs));
  const rows=[];
  for(const [i,day] of ['Monday','Tuesday','Wednesday','Thursday','Friday'].entries()){
    const rounds=[];
    for(let week=start-9;week<=start+10;week++){
      const date=new Date(anchor+(week*7+i)*dayMs).toISOString().slice(0,10);
      // No household holiday notices. Do not shift regular dates into
      // the festive gap or count weeks from the last service shown.
      if(date>lastStandardDay || (date>='2026-12-19' && date<'2027-01-11'))continue;
      rounds.push({date,week});
    }
    const upcoming=rounds.filter(r=>r.date>=today).slice(0,6);
    if(!upcoming.length)continue;
    const recent=new Map<number,(typeof rounds)[number]>();
    for(const r of rounds)if(r.week>=0 && r.date<today)recent.set(r.week%cycle,r);
    for(const prior of [...recent.values()].sort((a,b)=>b.week-a.week)){
      // The opposite recycling phase is two weeks away in East Lindsey.
      // Use a real selectable week from outside the holiday gap, even
      // when the previous fortnight fell inside it.
      const opposite=recent.get((prior.week+cycle/2)%cycle);
      const bin=east?'Purple paper bin or lid':halton?'Black or grey rubbish bin':'General waste';
      const otherBinDate=opposite && bin+' on '+new Date(opposite.date).toLocaleDateString('en-GB',
        {day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
      const when=new Date(prior.date).toLocaleDateString('en-GB',{day:'numeric',month:'long',timeZone:'UTC'});
      const display=day+' · '+(east?'Grey recycling':halton?'Blue recycling':'Recycling')+' on '+when;
      const uprn=['reg26',code,postcode.replace(/\s/g,''),i,prior.week%cycle].join('-');
      const collections:BinCollection[]=[];
      for(const {date,week} of upcoming){
        const phase=(week-prior.week)%cycle;
        const add=(bin_type:BinCollection['bin_type'],colour:string,notes:string)=>{
          const frequency=bin_type==='food'?'weekly':east && bin_type==='recycling'?'four-weekly':'fortnightly';
          collections.push({date,bin_type,colour,notes,frequency,dateSource:'estimate'});
        };
        if(phase%2)add('general',east?'black':'unknown',east?'Black bin':halton?'Black or grey bin':'General waste');
        else if(east){
          if(phase===0)add('recycling','grey','Grey bin · Mixed recycling');
          else add('recycling','purple','Purple lid · Paper and card');
        }else if(halton)add('recycling','blue','Blue recycling bin');
        else{
          add('recycling','blue','Blue bin or box');
          add('recycling','grey','Grey bin or white sack');
        }
        add('food',east?'orange':'unknown',east?'Orange-lidded food caddy':'Food caddy');
      }
      rows.push({choice:{postcode,uprn,display,otherBinDate},address:display+(otherBinDate?' / '+otherBinDate:'')+' · Estimated round',collections});
    }
  }
  return rows;
}

export function standardAdapter(code:Code){
  return printedOptions(pc=>standardWeeks(code,pc));
}
