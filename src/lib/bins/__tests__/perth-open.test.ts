import {it,expect} from 'vitest';
import {perthPoints} from '../perth-open';
import data from '../perth-open-data.json';
import {nextStep} from '../steps';

it('only offers nearby single-reference points and requires a selection',()=>{
  const [y,x,id]=data.points.split(';',1)[0].split(',').map(Number);
  const match={latitude:y/1e6,longitude:x/1e6,gss_code:'S12000048',postcode:'ZZ1 1ZZ',council_name:'Test'};
  const choices=perthPoints(match);
  expect(choices[0].uprn).toBe(String(id));
  expect(nextStep(match.gss_code,choices).kind).toBe('choose');
  expect(choices.length).toBeLessThanOrEqual(250);
  expect(choices.every(o=>/^\d{1,12}$/.test(o.uprn))).toBe(true);
  expect(perthPoints({...match,gss_code:'S12000021'})).toEqual([]);
  expect(perthPoints({...match,latitude:52})).toEqual([]);
  expect(perthPoints({...match,longitude:undefined})).toEqual([]);
});
