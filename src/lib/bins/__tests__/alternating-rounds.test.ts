import {expect,it} from 'vitest';
import {roundOptions,alternatingRounds,residentAdapter} from '../adapters/alternating-rounds';
import {jointService} from '../shared-service';
import {buildCalendar} from '../accounts/ics';

const today=new Date('2026-12-18T09:00:00Z');
const havant='E07000090',rutland='E06000017';
it('keeps the Havant Friday round across the bank holiday and avoids inventing a food subscription',()=>{
  const rows=roundOptions(havant,'PO9 3JP',today);
  expect(rows).toHaveLength(20);
  const north=rows.find(r=>r.address.startsWith('North calendar · Friday') && r.choice.uprn.endsWith('-bins'))!;
  expect(north.collections.map(c=>[c.date,c.bin_type,c.dateSource]).slice(0,5)).toEqual([
    ['2026-12-18','recycling','estimate'],['2026-12-28','general','holiday'],
    ['2027-01-04','recycling','holiday'],['2027-01-09','general','holiday'],['2027-01-15','recycling','estimate'],
  ]);
  const next=roundOptions(havant,'PO9 3JP',new Date('2026-12-27')).find(r=>r.choice.uprn===north.choice.uprn)!;
  expect(next.collections[0]).toEqual(north.collections[1]);
  expect(next.choice.display).toContain('Recycling on 18 December');
  expect(rows.find(r=>r.address.startsWith('South calendar · Friday') && r.choice.uprn.endsWith('-food'))!.collections
    .filter(c=>c.date==='2026-12-28').map(c=>c.bin_type)).toEqual(['recycling','food']);
});
it('moves Rutland Monday earlier and distinguishes normal weeks in the calendar export',()=>{
  const row=roundOptions(rutland,'LE15 6QT',today)[0];
  expect(row.choice.display).toBe('Main round · Monday');
  expect(row.collections.slice(0,2).map(c=>[c.date,c.bin_type])).toEqual([['2026-12-19','general'],['2026-12-19','food']]);
  const result=buildCalendar({code:rutland,council:'Rutland',collections:row.collections,
    siteUrl:'https://example.org',uidSeed:'test',now:today}).replace(/\r\n /g,'');
  expect(result).toContain('6:30am');
  expect(result).not.toContain('7am');
  expect(result).toContain('Holiday timetable');
  expect(result).not.toContain('(estimated)');
  expect(result).toContain('DTSTART;VALUE=DATE:20270329');
  expect(result).not.toContain('DTSTART;VALUE=DATE:20261221');
});
it('rejects unrelated choices and respects administrative disablement',async()=>{
  const adapter=alternatingRounds(havant);
  expect(await adapter.lookupSelection!('PO9 3JP','unrelated')).toBeNull();
  expect(roundOptions(havant,'PO9 3JP',new Date('2027-12-24'))).toEqual([]);
  for(const code of [rutland,havant]) expect(jointService(code,{active:false,notes:'Disabled'})).toBe(false);
});
it('retains the South Tyneside fortnightly phase across both moved Fridays',()=>{
  const code='E08000023';
  const rows=roundOptions(code,'NE33 4JU',today);
  expect(rows).toHaveLength(8);
  const selected=rows.find(r=>r.choice.display==='Friday · Blue recycling bin on 11 December')!;
  expect(selected.collections.map(c=>[c.date,c.colour,c.dateSource])).toEqual([
    ['2026-12-18','grey','estimate'],['2026-12-28','blue','holiday'],['2027-01-04','grey','holiday'],
    ['2027-01-08','blue','estimate'],['2027-01-15','grey','estimate'],['2027-01-22','blue','estimate'],
  ]);
  const after=roundOptions(code,'NE33 4JU',new Date('2026-12-29')).find(r=>r.choice.uprn===selected.choice.uprn)!;
  expect(after.choice.display).toContain('Blue recycling bin on 28 December');
  expect(after.collections[0].date).toBe('2027-01-04');
  expect(jointService(code,{gss_code:code,active:false,adapter_type:'custom'})).toBe(false);
});

it.each([
  ['E08000021',8,['12-27','01-02']],
  ['E07000171',10,['12-29','12-30','12-31','01-02','01-04','01-05','01-06','01-07','01-08','01-09','01-11','01-12','01-13','01-14','01-15','01-16']],
  ['E07000172',10,['12-19','12-21','12-22','12-23','12-24','01-02']],
  ['E07000173',10,['12-19','12-21','12-22','12-23','12-24','01-02']],
] as const)('checks all published holiday moves and alternating rounds in %s',(code,count,moves)=>{
  const rows=roundOptions(code,'TEST',today);
  expect(rows).toHaveLength(count);
  const dates=rows.flatMap(r=>r.collections.filter(c=>c.dateSource==='holiday').map(c=>c.date));
  expect([...new Set(dates)].sort().map(d=>d.slice(5))).toEqual(moves);
  for(const row of rows){
    expect(row.collections).toHaveLength(6);
    row.collections.forEach((c,i)=>{
      if(i) expect(c.bin_type).not.toEqual(row.collections[i-1].bin_type);
      expect(c.dateSource).toBe(moves.some(m=>c.date.endsWith(m))?'holiday':'estimate');
    });
  }
  expect(roundOptions(code,'TEST',new Date('2027-03-26'))).toEqual([]);
  expect(residentAdapter(code,{gss_code:code,active:false,adapter_type:'custom'})).toBeNull();
});
it('matches the early Saturday to the next Monday and rejects stale property choices',async()=>{
  const code='E07000172';
  const adapter=residentAdapter(code,{gss_code:code,active:true,adapter_type:'custom'})!;
  expect(await adapter.lookupSelection!('NG9 7HD','123')).toBeNull();
  const row=roundOptions(code,'NG9 7HD',new Date('2026-12-20'))[0];
  expect(row.choice.display).toContain('Black lid (waste) on 19 December');
  expect(row.collections[0].date).toBe('2026-12-28');
});

import {havantArea,havantChoice} from '../havant';
it.each(['PO9 3JP','PO9 4AA','PO7 8AD','PO9 9SB','PO6 1BJ','PO10 8AA','PO11','PO11 9AAA'])('keeps both calendars for %s',pc=>{
  expect(havantArea(pc)).toBeNull();
});
it.each([
  ['PO7 3EP','North'],['PO7 5AA','North'],['PO7 6AA','North'],['PO7 7AA','North'],
  ['PO8 8AA','North'],['PO8 9AA','North'],['PO9 2AA','South'],['PO9 5AA','South'],
  ['PO10 7AA','South'],['po110en','South'],['PO11 9AA','South'],
])('suggests one Havant calendar for %s with a choice of five weekdays', (pc,area)=>{
  const match=havantArea(pc);
  expect(match).toBe(area);
  for(const food of [true,false]){
    const choices=roundOptions(havant,pc,today).filter(r=>havantChoice(r.choice.uprn,match!) && r.choice.uprn.endsWith('-food')===food);
    expect(choices).toHaveLength(5);
    expect(choices.every(c=>c.address.startsWith(area+' calendar'))).toBe(true);
    expect(choices[4].collections.find(c=>c.date==='2026-12-28')?.bin_type).toBe(area==='North'?'general':'recycling');
  }
});

it('uses the two Rutland calendars with opposite colours and identical food dates',()=>{
  const rows=roundOptions(rutland,'LE15 8LD',new Date('2026-12-19'));
  expect(rows).toHaveLength(35);
  const moves=[
    ['2026-12-19','2026-12-29','2027-01-05'],
    ['2026-12-21','2026-12-30','2027-01-06'],
    ['2026-12-22','2026-12-31','2027-01-07'],
    ['2026-12-23','2027-01-02','2027-01-08'],
    ['2026-12-24','2027-01-04','2027-01-09'],
  ];
  for(const [i,dates] of moves.entries()){
    const main=rows[i],farm=rows[5+i];
    expect(main.choice.uprn).toBe('E06000017-LE158LD-'+i+'-0-food');
    expect(farm.choice.display).toContain('Farms and lodges');
    expect(farm.choice.uprn).toBe('E06000017-LE158LD-'+i+'-1-food');
    expect(main.collections.filter(c=>c.dateSource==='holiday').map(c=>c.date)).toEqual(dates.flatMap(d=>[d,d]));
    expect(main.collections.length).toBe(i<3?30:28);
    expect(farm.collections.map(c=>c.date)).toEqual(main.collections.map(c=>c.date));
    main.collections.forEach((c,j)=>{
      const other=farm.collections[j];
      if(j%2)expect(other).toEqual({...c,bin_type:'food',date:main.collections[j-1].date});
      else expect([c.colour,other.colour]).toEqual(j%4===0?['black','grey']:['grey','black']);
      expect(c.dateSource).toBe(j<6?'holiday':'calendar');
    });
  }
});
it('ends Rutland on the final printed dates, including the short week at BST change',()=>{
  const last=roundOptions(rutland,'LE15 6QT',new Date('2027-03-30T23:10Z'));
  expect(last.filter(r=>r.choice.uprn.endsWith("-food")).map(r=>r.address)).toEqual(['Main round · Wednesday','Farms and lodges · Wednesday']);
  expect(roundOptions(rutland,'LE15 6QT',new Date('2027-03-31T23:10Z'))).toEqual([]);
});

it.each([
  ['PO7 8BB',50.856719,-1.030349,'North'],
  ['PO9 3LX',50.849915,-1.023189,'North'],
  ['PO9 3RR',50.865132,-0.98635,'South'],
  ['PO9 1QT',50.850481,-0.976923,'South'],
  ['PO9 4QJ',50.867924,-0.988961,'South'],
  ['PO9 3JP',50.850322,-1.013832,null],
  ['PO7 8NT',50.887806,-1.01405,null],
  ['PO9 9SB',50.850481,-0.976923,null],
  ['PO9 1QT',NaN,-0.976923,null],
  ['PO9 3LX',50.849915,0,null],
] as const)('only suggests a Havant calendar well away from the boundary at %s', (pc,y,x,expected)=>{
  expect(havantArea(pc.toLowerCase().replace(' ',''),y,x)).toBe(expected);
});

it('suggests only the Exton main Monday and uses official revised dates',()=>{
  const now=new Date('2026-12-19T05:00Z');
  const options=roundOptions(rutland,'le15 8ap',now);
  const suggested=options.filter(o=>'suggestedWeekday' in o.choice);
  expect(suggested.map(o=>o.choice.display)).toEqual(['Main round · Monday']);
  expect(suggested[0].collections[0].date).toBe('2026-12-19');
  expect(roundOptions(rutland,'LE15 8LD',now).some(o=>'suggestedWeekday' in o.choice)).toBe(false);
  expect(options.filter(o=>o.choice.uprn.endsWith('-food'))).toHaveLength(10);
});

it('pairs optional green bins only with the selected colour after the winter gap',()=>{
  const options=roundOptions(rutland,'LE15 8AP',new Date('2026-12-19'));
  for(const base of options.slice(0,10)){
    expect(base.collections.some(c=>c.bin_type==='garden')).toBe(false);
    for(const colour of ['black','grey']){
      const row=options.find(o=>o.choice.uprn===base.choice.uprn+'/green-'+colour)!;
      expect(row.collections.filter(c=>c.bin_type!=='garden')).toEqual(base.collections);
      const green=row.collections.filter(c=>c.bin_type==='garden');
      expect(green.map(c=>c.date)).toEqual(base.collections.filter(c=>c.colour===colour && c.date>='2027-02-15').map(c=>c.date));
      expect(green.every(c=>c.dateSource==='estimate' && c.colour==='green')).toBe(true);
    }
  }
});

it('retains saved green selections when only the other colour remains in March',()=>{
  const last=roundOptions(rutland,'LE15 8AP',new Date('2027-03-31'));
  expect(last).toHaveLength(7);
  expect(last.flatMap(o=>o.collections).filter(c=>c.bin_type==='garden')).toHaveLength(2);
});

it('keeps the Havant printed week when a Friday moves into another service week',()=>{
  const options=roundOptions(havant,'PO9 3JP',new Date('2026-12-28T09:00Z'));
  const friday=options.find(r=>r.choice.uprn.endsWith('-4-0-food'))!;
  expect(friday.collections).toHaveLength(24);
  expect(friday.collections.slice(0,6).map(c=>[c.date,c.usualDate,c.bin_type])).toEqual([
    ['2026-12-28','2026-12-25','general'],['2026-12-28','2026-12-25','food'],
    ['2027-01-04','2027-01-01','recycling'],['2027-01-04','2027-01-01','food'],
    ['2027-01-09','2027-01-08','general'],['2027-01-09','2027-01-08','food'],
  ]);
  expect(friday.collections.slice(6).every(c=>c.dateSource==='estimate'&&!c.usualDate)).toBe(true);
  const monday=options.find(r=>r.choice.uprn.endsWith('-0-0-bins'))!;
  expect(monday.collections[0]).toMatchObject({date:'2026-12-29',usualDate:'2026-12-28',bin_type:'recycling'});
  expect(roundOptions(havant,'PO9 3JP',new Date('2027-12-17')).map(o=>o.collections.length)).toEqual([1,2,1,2]);
  expect(roundOptions(havant,'PO9 3JP',new Date('2027-12-18'))).toEqual([]);
});

it('offers only food dates common to both Rutland rounds through the last printed week',()=>{
  for(const date of ['2026-12-19','2026-12-29','2027-01-04','2027-03-27','2027-03-31']){
    const rows=roundOptions(rutland,'LE15 8LD',new Date(date+'T09:00Z'));
    const food=rows.filter(r=>r.choice.uprn.endsWith('-food-only'));
    expect(food).toHaveLength(date==='2027-03-31'?1:date==='2027-03-27'?3:5);
    for(const row of food){
      const weekday=row.address.split(' · ')[1];
      for(const round of ['Main round','Farms and lodges']){
        const match=rows.find(r=>r.address===round+' · '+weekday)!;
        expect(row.collections).toEqual(match.collections.filter(c=>c.bin_type==='food'));
      }
      expect(row.collections.every(c=>c.date>=date && c.dateSource!=='estimate')).toBe(true);
    }
  }
});

it('shows the previous actual holiday date and matching colours across a year boundary',()=>{
  const choices=roundOptions(rutland,'LE15 8AP',new Date('2027-01-03T09:00Z'));
  const preview=(label:string)=>choices.find(r=>r.address===label)?.choice as {rutlandRound?:unknown};
  expect(preview('Main round · Thursday').rutlandRound).toEqual({
    weekday:'Thursday',previous:{date:'2027-01-02',colour:'grey'},next:{date:'2027-01-08',colour:'black'},
  });
  expect(preview('Farms and lodges · Thursday').rutlandRound).toEqual({
    weekday:'Thursday',previous:{date:'2027-01-02',colour:'black'},next:{date:'2027-01-08',colour:'grey'},
  });
  expect(preview('Main round · Friday').rutlandRound).toMatchObject({
    previous:{date:'2026-12-24',colour:'black'},next:{date:'2027-01-04',colour:'grey'},
  });
});
