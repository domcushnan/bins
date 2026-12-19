import {it,expect} from 'vitest';
import {havantArea} from '../havant';
import {remainingHavantChanges} from '../havant-moves';
import units from '../../../../public/havant-areas.json';

it('uses only corroborated postcode centres and ignores stale locations',()=>{
  expect(Object.keys(units)).toHaveLength(128);
  for(const [pc,[area,y,x]] of Object.entries(units)){
    expect(havantArea(pc.toLowerCase().replace(' ',''),Number(y),Number(x))).toBe(area);
    expect(havantArea(pc)).toBeNull();
    expect(havantArea(pc,Number(y)+.001,Number(x))).toBeNull();
  }
  expect(havantArea('PO9 3JP',50.850322,-1.013832)).toBeNull();
  expect(havantArea('PO9 3FF',50.846959,-1.021389)).toBe('North');
  expect(havantArea('PO9 3PY',50.861072,-1.006857)).toBe('South');
});

it('shows changes through their revised date, including across New Year',()=>{
  expect(remainingHavantChanges('2026-12-19')).toHaveLength(11);
  expect(remainingHavantChanges('2026-12-28')[0]).toEqual(['2026-12-25','2026-12-28']);
  expect(remainingHavantChanges('2027-01-02')[0]).toEqual(['2026-12-31','2027-01-02']);
  expect(remainingHavantChanges('2027-01-09')).toEqual([['2027-01-08','2027-01-09']]);
  expect(remainingHavantChanges('2027-01-10')).toEqual([]);
});
