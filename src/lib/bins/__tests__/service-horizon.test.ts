import {it,expect} from 'vitest';
import {serviceHorizon} from '../service-horizon';
import type {BinCollection} from '../types';

const today='2026-12-18';
const visit=(date:string,bin_type:BinCollection['bin_type']):BinCollection=>
  ({date,bin_type,colour:'unknown',frequency:'unknown',dateSource:'council'});
it('shows the last supplied weekly date without creating a later visit',()=>{
  const rows=[visit('2027-03-15','general'),visit('2027-01-18','food'),visit('2027-01-18','recycling'),visit('2026-12-21','food')];
  expect(serviceHorizon('W06000023',rows,today)).toContain('Food waste and recycling dates are listed through Monday 18 January.');
  expect(rows).toHaveLength(4);
  expect(serviceHorizon('E08000025',[visit('2027-01-22','food'),visit('2027-01-29','general')],today)).toContain('through Friday 22 January.');
  expect(serviceHorizon('E08000028',rows,'2027-01-19')).toBeNull();
  expect(serviceHorizon('W06000023',[visit('2027-01-18','food'),visit('2027-01-20','general')],today)).toBeNull();
  expect(serviceHorizon('W06000023',rows.map(r=>({...r,dateSource:'estimate'})),today)).toBeNull();
});
