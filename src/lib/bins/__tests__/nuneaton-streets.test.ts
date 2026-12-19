import {expect,it} from 'vitest';
import {homeSuggestions} from '../home-suggestions';
import {nuneatonStreet} from '../nuneaton-streets';
import {nuneatonOptions} from '../adapters/nuneaton';

const now=new Date('2026-12-18T11:00:00Z');
const choices=(pc:string)=>nuneatonOptions(pc,now).map(x=>x.choice);
it('maps reviewed homes to one published street calendar with no generated dates',()=>{
  let total=0;
  for(const [round,postcodes] of Object.entries({
    'Monday B':['CV10 9NY','CV10 8BT','CV10 8DD'],'Tuesday B':['CV10 0FB','CV10 0DQ','CV10 0BF','CV10 0DG'],
    'Friday A':['CV12 0JP','CV12 0JR','CV12 0JW','CV12 0NG'],
    'Monday A':['CV10 9EQ','CV10 9EG','CV10 9EA','CV10 0JT','CV10 0JU'],'Wednesday A':['CV11 6ZG','CV11 6GS','CV11 6ZR','CV11 6ZP','CV11 6ZF','CV11 6ZD','CV11 6AF','CV11 6ZS'],
    'Tuesday A':['CV10 7PW','CV10 7PN'],
  })){
    for(const pc of postcodes){
      const homes=homeSuggestions('E07000219',pc);
      const choice=nuneatonStreet(pc,homes,choices(pc));
      expect(choice?.name).toBe(round);
      total+=choice!.homes.length;
    }
  }
  expect(total).toBe(904);
});
it('rejects similar streets, unsupported postcodes and expired or ambiguous calendars',()=>{
  const pc='CV10 8DD',homes=['7 Somerset Drive'],options=choices(pc);
  expect(nuneatonStreet(pc,homes,options)?.name).toBe('Monday B');
  expect(nuneatonStreet(pc,[...homes,'5 Somerset Drive East'],options)).toBeNull();
  expect(nuneatonStreet('CV10 9EA',homes,options)).toBeNull();
  expect(nuneatonStreet(pc,homes,[])).toBeNull();
  expect(nuneatonStreet(pc,homes,options.concat(options))).toBeNull();
});
