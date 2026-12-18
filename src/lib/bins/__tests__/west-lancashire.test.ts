import {expect,it} from 'vitest';
import {westLancsDates,westLancsOptions} from '../adapters/west-lancashire';

const label='Example House, ZZ1 1ZZ';
const row=(index:number,display=label)=>`<tr><td><a href="javascript:__doPostBack('ctl00$MainContent$GridView1','SELECT$${index}')">${display}</a></td></tr>`;
const picker=(rows:string)=>westLancsOptions(`<table id="ctl00_MainContent_GridView1">${rows}</table>`,'ZZ1 1ZZ');

it('matches full property labels across reordered results and rejects ambiguity',()=>{
  const choices=picker(row(0)+row(1,'Another Road, ZZ1 2ZZ'));
  expect(choices.size).toBe(1);
  expect([...choices.keys()]).toEqual([...picker(row(5)).keys()]);
  expect(()=>picker(row(1)+row(2))).toThrow('Ambiguous');
});

it('uses the property result and drops undated services, earlier dates and impossible dates',()=>{
  const html=`<h2>${label}</h2><table>
    <tr><td>Next refuse collection:</td><td>23/12/2026</td></tr>
    <tr><th>Next recycling collection:</th><td>31/12/2026</td></tr>
    <tr><td>Next garden waste collection:</td><td>Not subscribed</td></tr>
    <tr><td>Next refuse collection:</td><td>31/02/2027</td></tr>
    <tr><td>Bulky items collection day:</td><td>05/01/2027</td></tr>
  </table>`;
  const dates=(name:string,day='2026-12-18')=>westLancsDates(html,name,new Date(day)).map(c=>[c.date,c.bin_type]);
  expect(dates(label)).toEqual([['2026-12-23','general'],['2026-12-31','recycling']]);
  expect(dates(label,'2026-12-30')).toEqual([['2026-12-31','recycling']]);
  expect(dates('Another house')).toEqual([]);
});
