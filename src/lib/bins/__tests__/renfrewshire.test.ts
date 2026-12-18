import {afterEach,expect,it,vi} from 'vitest';
import {renfrewshireAdapter} from '../adapters/renfrewshire';
import {obsoleteSchedule} from '../collection-time';

afterEach(()=>vi.unstubAllGlobals());

it('keeps different recycling containers on a shared date and recognises the food bin',async()=>{
  const services=Object.fromEntries(['Blue','Green','Brown','Grey'].map(ShortName=>{
    const Name = 'EMPTY 240L '+ShortName+' Bin';
    return [Name,{Name,ShortName}];
  }));
  const html='<script id="collections-data" type="application/json">'+
    JSON.stringify({'2031-01-01':services})+'</script>';
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(html)));
  const rows=await renfrewshireAdapter.getCollections({uprn:'101010',postcode:'PA2 8PL',display:'Example'});
  expect(rows.map(r=>r.colour+'/'+r.bin_type).sort()).toEqual([
    'blue/recycling','brown/food','green/recycling','grey/general',
  ]);
  expect(obsoleteSchedule('S12000038',rows)).toBe(false);
  expect(obsoleteSchedule('S12000038',[{...rows[0],bin_type:'other',notes:'Green'}])).toBe(true);
});
