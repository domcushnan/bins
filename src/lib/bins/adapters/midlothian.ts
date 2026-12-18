import { calendarPicker } from './_calendar-picker';
import { londonDateKey } from '../collection-time';
import type { BinCollection } from '../types';

export const GSS_CODE = 'S12000019';
const streams = new Map<string,[BinCollection['bin_type'],string,string]>([
  ['Gy',['general','grey','Grey bin (general waste)']],
  ['Gn',['recycling','green','Green bin (paper and card)']],
  ['Bl',['recycling','blue','Blue bin (plastics, cans and cartons)']],
  ['Rd',['glass','red','Glass box']],
  ['Fd',['food','unknown','Food caddy']],
  ['Br',['garden','brown','Brown bin (garden waste)']],
]);

// https://www.midlothian.gov.uk/info/1054/bins_and_recycling/372/festive_waste_and_recycling
function revised(day:string,code:string) {
  if (day==='2026-12-25') return ['Gy','Fd'].includes(code)?'2026-12-27':null;
  if (day==='2027-01-01') return ['Gn','Fd'].includes(code)?'2027-01-03':null;
  if (day==='2026-12-28'||day==='2027-01-04') return ['Gy','Gn'].includes(code)?day:null;
  return day;
}

export function midlothianDates(grids:string[][][],now=new Date()) {
  const today=londonDateKey(now);
  const events = new Map<string,BinCollection>();
  for (const [heading,week,...rows] of grids) {
    if (week?.join(' ')!=='Mon Tue Wed Thu Fri Sat Sun' || !/^[A-Z][a-z]+ 20\d\d$/.test(heading[0])) throw new Error('Unexpected calendar');
    const start = new Date('1 '+heading[0]+' 00:00:00 UTC');
    if (!Number.isFinite(+start)) throw new Error('Unknown month');
    let day = 1-(start.getUTCDay()+6)%7;
    for (const row of rows) {
      if(row.length!==7) throw new Error('Unexpected calendar width');
      for (const cell of row) {
        const d = new Date(+start+(day-1)*86400000);
        const current=day++;
        if(!cell) continue;
        if(d.getUTCMonth()!==start.getUTCMonth()) throw new Error('Calendar overflow');
        if(cell===String(current)) continue;
        const codes=cell.match(/[A-Z][a-z]/g);
        if(!codes || codes.join('')!==cell) throw new Error('Unknown day cell');
        for(const code of codes) {
          const stream=streams.get(code);
          if(!stream) throw new Error('Unknown container');
          const printed=d.toISOString().slice(0,10);
          const date=revised(printed,code);
          if(!date || date<today) continue;
          const [bin_type,colour,notes]=stream;
          events.set(date+code,{date,bin_type,colour,notes,frequency:'unknown',dateSource:date===printed?'calendar':'holiday'});
        }
      }
    }
  }
  return [...events.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

export const midlothianAdapter=calendarPicker(
  'https://my.midlothian.gov.uk/service/Bin_Collection_Dates','#postcode','select#listAddress',
  async frame=>{
    await frame.waitForFunction(()=>Array.from(document.querySelectorAll('table.calendar-table')).some(t=>t.getClientRects().length),{timeout:21000});
    await frame.page().waitForNetworkIdle({idleTime:650,timeout:3500}).catch(()=>{});
    return frame.$$eval('table.calendar-table',tables=>tables.filter(t=>t.offsetWidth && t.rows.length).map(t=>
      Array.from(t.rows,r=>Array.from(r.cells,c=>c.innerText.trim()))));
  },async grids=>midlothianDates(grids));
