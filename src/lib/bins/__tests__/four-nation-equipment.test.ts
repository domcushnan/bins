import {expect,it} from 'vitest';
import type {BinCollection} from '../types';
import {standardContainers} from '../containers';
import {collectionLabel} from '../collection-label';
import {WRITES_ON_LOOKUP} from '../health/write-on-lookup';
import {isMapArea} from '../map-codes';
import {directoryDeadline} from '../directory-timeout';
import seed from '../directory-seed.json';

const food:BinCollection={bin_type:'food',date:'2026-12-21',frequency:'unknown',colour:'brown',dateSource:'council'};

it('distinguishes a brown food caddy from the garden bin and alternative food equipment',()=>{
  expect(standardContainers('S12000041',food)[0]).toMatchObject({kind:'caddy',colour:'brown'});
  expect(collectionLabel('S12000041',food)).toBe('Brown food caddy');
  expect(standardContainers('E07000178',{...food,colour:'unknown'})).toMatchObject([
    {kind:'caddy',colour:'green',alternative:{kind:'bin',colour:'red'}}]);
  expect(standardContainers('W06000008',{...food,colour:'unknown'})[0]).toMatchObject({kind:'bin',colour:null});
});
it('keeps the Ceredigion clear sack and glass box distinct and avoids unconfirmed Belfast equipment',()=>{
  expect(standardContainers('W06000008',{...food,bin_type:'recycling',colour:'clear'})[0])
    .toMatchObject({kind:'sack',transparent:true,colour:null});
  expect(standardContainers('W06000008',{...food,bin_type:'glass',colour:'unknown'})[0])
    .toMatchObject({kind:'box',colour:null});
  const general={...food,bin_type:'general' as const,colour:'black'};
  expect(standardContainers('N09000003',general)).toEqual([]);
  expect(standardContainers('N09000003',{...general,notes:'General waste bin (Wednesday)'})[0])
    .toMatchObject({kind:'bin',colour:'black'});
});
it('limits the bootstrap to distinct read-only direct pickers and expires each check',()=>{
  expect(new Set(seed.active).size).toBe(seed.active.length);
  for(const c of seed.active){
    expect(c).toMatch(/^[ENSW]\d{8}$/);
    expect(Object.hasOwn(WRITES_ON_LOOKUP,c)).toBe(false);
    expect(isMapArea(c)).toBe(false);
    expect(directoryDeadline(c,Date.parse(seed.checkedAt)+7*86400000)).toBeUndefined();
  }
});
