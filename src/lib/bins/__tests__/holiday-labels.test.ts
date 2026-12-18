import { expect, it } from 'vitest';
import { collectionLabel } from '../collection-label';
import type { BinCollection } from '../types';

const sample: BinCollection = { bin_type:'general', date:'2026-12-29', colour:'black', frequency:'unknown' };
it('explains Somerset holiday ambiguity without changing or duplicating dated events',()=>{
  const label = (changes: Partial<BinCollection>) => collectionLabel('E06000066',{...sample,...changes});
  expect(label({})).toContain('If this is your usual day, put out on Wednesday 30 December by 6am');
  expect(label({notes:'Rubbish Collection (rescheduled)'})).toBe('General waste · Rescheduled');
  expect(label({date:'2026-12-31'})).toContain('Saturday 2 January');
  expect(label({bin_type:'garden'})).toContain('paused');
  expect(label({date:'2027-01-09'})).toBe('General waste');
});
it('keeps North Norfolk bin names tied to the matching service',()=>{
  expect(collectionLabel('E07000147',{...sample,notes:'Grey bin'})).toBe('Grey bin · General waste');
  expect(collectionLabel('E07000147',{...sample,notes:'Green bin'})).toBe('General waste');
});
