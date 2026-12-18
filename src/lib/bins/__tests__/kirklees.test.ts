import {expect,it} from 'vitest';
import {kirkleesChoices,kirkleesSelection} from '../adapters/kirklees';
import {jointService} from '../shared-service';

const pc='HD1 3BY';
const today=new Date('2026-12-18T12:00:00Z');
it('matches both colour choices for each published weekday across the Christmas pause',()=>{
  const choices=kirkleesChoices(pc,today);
  expect(choices).toHaveLength(8);
  expect(new Set(choices.map(c=>c.uprn)).size).toBe(8);
  for(const [i,c] of choices.entries()){
    const weekday=Math.floor(i/2);
    const lastGrey=c.display.includes('Grey waste');
    const dates=kirkleesSelection(pc,c.uprn,today)!.collections;
    expect(dates).toHaveLength(52);
    expect(dates[0].date).toBe('2026-12-'+(21+weekday));
    expect(dates[0].colour).toBe(lastGrey?'green':'grey');
    expect(dates[1].date).toBe('2027-01-0'+(4+weekday));
    expect(dates[1].colour).toBe(lastGrey?'grey':'green');
    expect(dates.every(d=>new Date(d.date).getUTCDay()===weekday+1 && d.dateSource==='calendar')).toBe(true);
    const after=kirkleesSelection(pc,c.uprn,new Date('2026-12-31'))!;
    expect(after.collections[0]).toEqual(dates[1]);
    expect(after.address).not.toContain(c.display);
    expect(kirkleesSelection('HD3 3XA',c.uprn,today)).toBeNull();
  }
});
it('does not infer a property, serve unoffered rounds or continue past the printed dates',()=>{
  expect(kirkleesSelection(pc,'12345678',today)).toBeNull();
  expect(kirkleesChoices(pc,new Date('2027-12-24'))).toEqual([]);
  const row={gss_code:'E08000034',active:true,adapter_type:'custom'};
  expect(jointService(row.gss_code,row)).toBe(true);
  expect(jointService(row.gss_code,{...row,active:false})).toBe(false);
});
