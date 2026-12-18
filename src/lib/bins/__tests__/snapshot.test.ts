import {describe, it, expect, vi, afterEach} from 'vitest';
import { snapshot, updateProperty, fromSnapshot } from '../snapshot';
import { storedOnly } from '../stored-only';

const now = new Date('2026-12-18T10:00:00Z');
const address = { uprn:'123456',display:'Example property' };
const first = { date:'2027-01-15', bin_type:'general', colour:'', frequency:'unknown' } as const;
const second = { ...first, bin_type:'recycling' } as const;
const saved = updateProperty(undefined,address,[first,second], now).row;
const record = snapshot.parse({version:1,postcode:'ZZ1 1ZZ',gss_code:'W06000023',council:'Powys',properties:[saved]});

describe('private council snapshots',()=>{
  afterEach(()=>vi.unstubAllEnvs());
  it('compares dates independent of ordering or duplicates',()=>{
    const again = updateProperty(saved,address,[second,first,first],new Date('2026-12-19'));
    expect(again).toMatchObject({added:0,removed:0,changed:false});
    expect(again.row.changed).toBe(saved.changed);
    expect(again.row.checked).not.toBe(saved.checked);
    expect(again.row.collections).toHaveLength(2);
  });
  it('recognises a moved date and refuses a broken replacement',()=>{
    expect(updateProperty(saved,address,[{...first,date:'2027-01-16'},second],now))
      .toMatchObject({added:1,removed:1,changed:true});
    for (const data of [[],[{...first,date:'2026-02-30'}],[{...first,date:'2020-01-01'}]]) {
      expect(()=>updateProperty(saved,address,data,now)).toThrow();
    }
    expect(saved.collections).toHaveLength(2);
  });
  it('does not count a collection passing as a cancellation',()=>{
    const old=updateProperty(undefined,address,[first,{...second,date:'2026-12-18'}],now);
    expect(updateProperty(old.row,address,[first],new Date('2026-12-19'))).toMatchObject({changed:false,removed:0});
  });
  it('binds the property and expires old or future snapshots',()=>{
    expect(fromSnapshot(record,address.uprn,now)).toMatchObject({stored:true,stale:false});
    expect(fromSnapshot(record,address.uprn,new Date('2026-12-20'))?.stale).toBe(true);
    expect(fromSnapshot(record,address.uprn,new Date('2027-01-03'))).toBeNull();
    expect(fromSnapshot(record,address.uprn,new Date('2025-01-03'))).toBeNull();
    expect(fromSnapshot(record,'999',now)).toBeNull();
    expect(()=>snapshot.parse({...record,properties:[saved,saved]})).toThrow();
  });
  it('uses exact authority codes',()=>{
    vi.stubEnv('BINS_STORED_ONLY','W06000023, E06000045');
    expect(storedOnly('E06000045')).toBe(true);
    expect(storedOnly('W0600002')).toBe(false);
    vi.stubEnv('BINS_STORED_POSTCODES','E07000115/zz1 1zz');
    expect(storedOnly('E07000115','ZZ11ZZ')).toBe(true);
    expect(storedOnly('E07000115','ZZ1 1ZY')).toBe(false);
    expect(storedOnly('E07000115')).toBe(false);
  });
});

it('preserves a South Tyneside address code only for its issuing authority',()=>{
  const properties=[{...saved,uprn:'X000000000001'}];
  expect(snapshot.safeParse({...record,properties}).success).toBe(false);
  const parsed=snapshot.parse({...record,gss_code:'E08000023',properties});
  expect(fromSnapshot(parsed,properties[0].uprn,now)?.uprn).toBe(properties[0].uprn);
});

it('only accepts Newry label fingerprints for the Newry household worker',()=>{
  const code='N09000010';
  const check=(gss_code:string,uprn:string)=>snapshot.safeParse({...record,gss_code,properties:[{...saved,uprn}]}).success;
  const id='nmd-'+'a'.repeat(32);
  expect(check(code,id)).toBe(true);
  for(const invalid of ['nm27-BT358LA-MON-Z1','123',id+'1','nmd-'+'z'.repeat(32)])
    expect(check(code,invalid)).toBe(false);
  expect(check('W06000023',id)).toBe(false);
});
