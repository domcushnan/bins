import {expect,it} from 'vitest';
import {westDunbartonChoices,westDunbartonDates} from '../adapters/west-dunbartonshire';

it('only offers properties under the requested postcode',()=>{
  const choices=westDunbartonChoices(`<select name="uprn">
    <option value="">Choose</option>
    <option value="123456789">Example Road, G82 1QU</option>
    <option value="123456788">Other Road, G82 1QQ</option>
  </select>`,'G82 1QU');
  expect(choices.map(c=>c.uprn)).toEqual(['123456789']);
});

it('applies only relevant council changes and keeps distinct bins on a shared day',()=>{
  const panel=(name:string,day:string)=>`<div class="round-info"><div class="round-name">${name}</div>
    <div class="next-date">${day}</div><div class="round-date">Monday 28 December 2026</div></div>`;
  const dates=westDunbartonDates(`<table><tr><th>Usual uplift date</th><th>New uplift date</th></tr>
    <tr><td>Friday 25 December 2026</td><td>Sunday 27 December 2026</td></tr>
    <tr><td>Monday 28 December 2026</td><td>Normal Service</td></tr></table>
    <div class="collection-rounds">${panel('Non-Recyclable','Friday 25 December 2026')}
    ${panel('Brown Bin','Tuesday 32 December 2026')}</div>`,new Date('2026-12-18'));
  expect(dates.map(c=>[c.date,c.bin_type,c.dateSource])).toEqual([
    ['2026-12-27','general','holiday'],['2026-12-28','general','council'],['2026-12-28','food','council'],
  ]);
});
