import {expect,it} from 'vitest';
import {rotherhamChoices,rotherhamVisits} from '../adapters/rotherham';
import {obsoleteSchedule} from '../collection-time';
import {withStandardContainers} from '../containers';
import {collectionLabel} from '../collection-label';

const pc='ZZ1 1ZZ';
const home={LocalAuthority:'Rotherham',PremiseID:1,Address1:'Flat',Address2:'A',Street:'Test Street',Postcode:pc};
const code='E08000018';
it('keeps distinct units, drops unresolved collisions and rejects foreign postcodes',()=>{
  const two={...home,PremiseID:2,Address2:'B'};
  expect(rotherhamChoices([home,home,two,{...two,Postcode:'ZZ2 2ZZ'}],pc).map(a=>a.display))
    .toEqual(['Flat, A Test Street, ZZ1 1ZZ','Flat, B Test Street, ZZ1 1ZZ']);
  expect(rotherhamChoices([home,{...two,Address2:'A'}],pc)).toEqual([]);
});
it('keeps both recycling streams, pink lids and optional brown bins separate',()=>{
  const rows=['PINK BIN','GREEN BIN','BLACK BIN','BROWN BIN','UNKNOWN','GREEN BIN'].map(BinType=>
    ({...home,BinType,CollectionDate:'2027-01-15'}));
  const dates=rotherhamVisits(rows,'1','2027-01-15');
  expect(dates.map(d=>d.bin_type)).toEqual(['general','recycling','recycling','garden']);
  expect(dates.every(d=>d.frequency==='unknown')).toBe(true);
  expect(withStandardContainers({gss_code:code,collections:dates}).collections[0]).toMatchObject({standardContainers:[{lid:'pink',colour:null}]});
  expect(collectionLabel(code,dates[1])).toContain('Paper and card');
  expect(obsoleteSchedule(code,dates)).toBe(false);
  expect(obsoleteSchedule(code,[{...dates[0],dateSource:undefined}])).toBe(true);
  expect(()=>rotherhamVisits(rows,'2','2027-01-15')).toThrow();
  expect(rotherhamVisits(rows,'1','2027-01-16')).toEqual([]);
});
it('shows Flintshire kerbside equipment on cached combined rows without extra visits',()=>{
  const dates=rotherhamVisits(['GREEN BIN','PINK BIN'].map(BinType=>({...home,BinType,CollectionDate:'2027-01-15'})),'1','2027-01-15');
  const {collections}=withStandardContainers({gss_code:'W06000005',collections:[
    {...dates[0],colour:'blue',dateSource:undefined},{...dates[1],bin_type:'food' as const,dateSource:undefined}]});
  expect(collections).toMatchObject([
    {colour:'unknown',standardContainers:[{kind:'box',colour:'blue'},{kind:'sack',colour:'silver'},{kind:'sack',colour:'blue'}]},
    {colour:'green',standardContainers:[{kind:'caddy',colour:'green'}]}]);
});
