import {it,expect} from 'vitest';
import {hastingsProperty,hastingsGrid,extendHastings} from '../adapters/hastings';

it('extends only the matching household stream and ignores the borough holiday table',()=>{
  const rows=hastingsProperty('Rubbish collection service\nSat Jan 02 2027\nRecycling collection service\nWed Dec 23 2026\nFood waste collection service\nThu Jan 14 2027',new Date('2026-12-18'));
  const grid=hastingsGrid(
    '<h3>January 2027 - Rubbish collection</h3><p><strong>Saturday 02 January 2027</strong><br>Thursday 14 January 2027</p>'+
    '<h3>January 2027 - Recycling collection</h3><p>Friday 08 January 2027</p>'+
    '<h3>Food waste collection</h3><table><tr><td>Monday 04 January 2027</td></tr></table>');
  expect(grid).toHaveLength(3);
  expect(extendHastings(rows,grid).map(c=>[c.date,c.bin_type])).toEqual([
    ['2026-12-23','recycling'],['2027-01-02','general'],['2027-01-14','food'],['2027-01-14','general'],
  ]);
});
