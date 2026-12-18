import {expect,it} from 'vitest';
import {norfolkOptions,norfolkDates} from '../adapters/norfolk-joint';
import {jointService} from '../shared-service';

it('offers each real selection once, preserving flat numbers',()=>{
  const html = '<select id="UprnAddress"><option value="">Select</option>'+
    '<option value="123456;Flat 1">Flat 1</option><option value="123456;Flat 1">Flat 1</option>'+
    '<option value="123457;Flat 2">Flat 2</option></select>';
  expect(Array.from(norfolkOptions(html,'NR7 8JT').values(),o=>o.address.display)).toEqual(['Flat 1','Flat 2']);
  for(const code of ['E07000144','E07000149']){
    expect(jointService(code,null)).toBe(true);
    expect(jointService(code,{active:false})).toBe(false);
  }
});

it('reads only dated household services and excludes expired and conditional visits',()=>{
  const row=(name:string,date:string)=>'<div class="row"><div><strong>'+name+'</strong><br> '+date+'<br></div></div>';
  const html='<section><h3>Bins</h3>'+row('Garden (if applicable)','Monday 21 December 2026')+
    row('Recycling','Thursday 17 December 2026')+row('Food','Monday 21 December 2026')+
    row('Rubbish','Friday 1 January 2027')+'</section><section>'+row('Recycling','Saturday 2 January 2027')+'</section>';
  expect(norfolkDates(html,new Date('2026-12-18')).map(x=>[x.bin_type,x.date])).toEqual([
    ['food','2026-12-21'],['general','2027-01-01']]);
  expect(norfolkDates('<section><h3>Bins</h3>No data available</section>')).toEqual([]);
});
