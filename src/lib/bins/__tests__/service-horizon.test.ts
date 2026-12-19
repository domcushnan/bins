import {it,expect} from 'vitest';
import {binableHorizon,serviceHorizon} from '../service-horizon';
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

it('shows where each Edinburgh household stream ends even when organic dates continue',()=>{
  const rows=[visit('2027-03-10','other'),visit('2026-12-30','general'),visit('2026-12-23','recycling')]
    .map(v=>({...v,dateSource:'calendar' as const}));
  expect(binableHorizon(rows,today)).toBe('General waste dates end on Wednesday 30 December. Recycling dates end on Wednesday 23 December. Check again for more dates.');
  expect(binableHorizon(rows,'2026-12-24')).toContain('Recycling dates are missing.');
  expect(binableHorizon(rows,'2027-03-11')).toBeNull();
  expect(rows).toHaveLength(3);
});

it('ignores estimated visits and short gaps in the household calendar',()=>{
  const rows=[visit('2026-12-28','general'),visit('2026-12-22','recycling')]
    .map(v=>({...v,dateSource:'calendar' as const}));
  expect(binableHorizon([...rows,{...visit('2027-01-20','food'),dateSource:'estimate'}],today)).toBeNull();
});

it.each(['E07000225','E07000086'])('discloses a short weekly food feed for %s without adding dates',code=>{
  const rows=[visit('2026-12-21','food'),visit('2026-12-21','general'),visit('2026-12-29','recycling')]
    .map(v=>({...v,dateSource:'calendar' as const}));
  expect(binableHorizon(rows,today,code)).toContain('Food waste dates are listed through Monday 21 December.');
  expect(binableHorizon(rows,'2026-12-22',code)).toContain('Food waste dates are missing.');
  expect(binableHorizon([...rows,{...rows[0],date:'2026-12-28'}],today,code)).not.toContain('Food waste');
  expect(rows).toHaveLength(3);
});
