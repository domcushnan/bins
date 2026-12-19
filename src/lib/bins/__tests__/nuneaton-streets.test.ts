import {expect,it} from 'vitest';
import {homeSuggestions} from '../home-suggestions';
import {nuneatonStreet} from '../nuneaton-streets';
import {nuneatonOptions} from '../adapters/nuneaton';

const now=new Date('2026-12-18T11:00:00Z');
const choices=(pc:string)=>nuneatonOptions(pc,now).map(x=>x.choice);
it('maps reviewed homes to one published street calendar with no generated dates',()=>{
  let total=0;
  for(const [round,postcodes] of Object.entries({
    'Friday A':['CV12 0JP','CV12 0JR','CV12 0JW','CV12 0NG'],
    'Monday A':['CV10 0JT','CV10 0JU','CV10 0LB','CV10 0LE','CV10 9EA','CV10 9EG','CV10 9EQ'],
    'Monday B':['CV10 8BT','CV10 8DD','CV10 9AN','CV10 9GZ','CV10 9NY'],
    'Tuesday A':['CV10 7GN','CV10 7GP','CV10 7PN','CV10 7PW'],
    'Tuesday B':['CV10 0BF','CV10 0DG','CV10 0DQ','CV10 0EX','CV10 0EY','CV10 0FA','CV10 0FB','CV10 0FD','CV10 0FE','CV10 0FF','CV11 6GR'],
    'Wednesday A':['CV10 0BY','CV10 0BZ','CV10 0DB','CV11 6AF','CV11 6AG','CV11 6AL','CV11 6BD','CV11 6GS','CV11 6GT','CV11 6ZD','CV11 6ZE','CV11 6ZF','CV11 6ZG','CV11 6ZL','CV11 6ZP','CV11 6ZR','CV11 6ZS','CV11 6ZU','CV11 7AB','CV11 7AD'],
  })){
    for(const pc of postcodes){
      const homes=homeSuggestions('E07000219',pc);
      const choice=nuneatonStreet(pc,homes,choices(pc));
      expect(choice?.name).toBe(round);
      total+=choice!.homes.length;
    }
  }
  expect(total).toBe(1313);
});
it('rejects similar streets, unsupported postcodes and expired or ambiguous calendars',()=>{
  const pc='CV10 8DD',homes=['7 Somerset Drive'],options=choices(pc);
  expect(nuneatonStreet(pc,homes,options)?.name).toBe('Monday B');
  expect(nuneatonStreet(pc,[...homes,'5 Somerset Drive East'],options)).toBeNull();
  expect(nuneatonStreet('CV10 9EA',homes,options)).toBeNull();
  expect(nuneatonStreet(pc,homes,[])).toBeNull();
  expect(nuneatonStreet(pc,homes,options.concat(options))).toBeNull();
});

it('uses the current Neptune Close round and the Nuneaton record for Church Lane',()=>{
  for(const [pc,round,source] of [
    ['CV11 6ZE','Wednesday A','268933/neptune-close'],
    ['CV10 0EX','Tuesday B','269351/church-lane-nuneaton'],
    ['CV10 0EY','Tuesday B','269351/church-lane-nuneaton'],
  ]){
    const homes=homeSuggestions('E07000219',pc);
    const match=nuneatonStreet(pc,homes,choices(pc));
    expect(match?.url).toBe('https://www.nuneatonandbedworth.gov.uk/directory-record/'+source);
    expect(match?.name).toBe(round);
    expect(nuneatonStreet(pc,homes,nuneatonOptions(pc,new Date('2027-10-01')).map(o=>o.choice))).toBeNull();
  }
});
