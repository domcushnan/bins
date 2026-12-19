import {expect,it} from 'vitest';
import {derbyshireHint} from '../derbyshire-hints';
import towns from '../derbyshire-towns.json';

it('requires exact postcodes within the right district and leaves nearby settlements unassigned',()=>{
  expect(derbyshireHint('E07000033','ng208aa')).toEqual({area:'South',town:'Shirebrook'});
  expect(derbyshireHint('E07000033','NG19 8SZ')).toBeUndefined();
  expect(derbyshireHint('E07000038','NG20 8AA')).toBeUndefined();
  expect(derbyshireHint('E07000038','S42')).toBeUndefined();
  const codes=Object.values(towns).flatMap(s=>s.split(' '));
  expect(new Set(codes).size).toBe(codes.length);
  for(const pc of codes){
    const hints=['E07000033','E07000038'].map(code=>derbyshireHint(code,pc)).filter(Boolean);
    expect(hints).toHaveLength(1);
  }
});
