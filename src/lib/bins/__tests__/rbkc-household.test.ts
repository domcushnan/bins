import {expect,it} from 'vitest';
import {householdVisits,rbkcHousehold,rbkcWeekdays} from '../rbkc-household';

it('shows closures separately with no substitute on Boxing Day or either Monday',()=>{
  const rows=rbkcHousehold(['Tuesday','Friday'],'2026-12-19');
  expect(rows.filter(r=>!r.closed).map(r=>r.date)).toEqual(['2026-12-22','2026-12-29','2027-01-05','2027-01-08']);
  expect(rows.filter(r=>r.closed).map(r=>r.date)).toEqual(['2026-12-25','2027-01-01']);
  expect(rbkcHousehold(['Monday','Saturday'],'2026-12-26').slice(0,2)).toEqual([
    {date:'2026-12-26',closed:undefined},{date:'2026-12-28',closed:undefined}]);
});
it('requires two distinct known days and a valid date in the published window',()=>{
  for(const days of [[],['Monday'],['Tuesday','Tuesday'],['Friday','North'],['Monday','Friday','Sunday']])
    expect(rbkcHousehold(days,'2026-12-22')).toEqual([]);
  for(const today of ['2026-12-18','2027-02-29','2027-04-01',''])
    expect(rbkcHousehold(['Wednesday','Friday'],today)).toEqual([]);
});
it('includes today, skips Good Friday and stops at the March cut-off across the clock change',()=>{
  expect(rbkcHousehold(['Friday','Wednesday'],'2027-03-26')).toEqual([
    {date:'2027-03-26',closed:'Good Friday'},{date:'2027-03-31',closed:undefined}]);
  for(const [idx,day] of rbkcWeekdays.entries())for(const other of rbkcWeekdays.slice(idx+1)){
    const rows=rbkcHousehold([day,other],'2027-01-10');
    expect(rows).toHaveLength(6);
    expect(new Set(rows.map(r=>r.date)).size).toBe(6);
    expect(rbkcHousehold([other,day],'2027-01-10')).toEqual(rows);
  }
});

it('confines square timetables to matching buildings and keeps garden membership separate',async()=>{
  const {squareChoices}=await import('../rbkc-household');
  const {gardenOptions}=await import('../adapters/rbkc-garden');
  for(const [pc,n] of [['SW3 1LJ',3],['SW3 1LR',5],['SW5 9BA',2],['SW5 9BQ',2],['SW5 9BY',2]] as const){
    const choices=squareChoices(pc);
    expect(choices).toHaveLength(n);
    expect(new Set(choices.map(c=>c.label)).size).toBe(n);
    const garden=gardenOptions(pc,new Date('2026-12-19T12:00Z')).filter(o=>o.address.uprn.startsWith('kc27-home-'));
    expect(garden).toHaveLength(n);
    for(const choice of choices){
      const west=pc.startsWith('SW5');
      expect(choice.days).toEqual(west?['Monday','Thursday']:['Tuesday','Friday']);
      expect(choice.url).toContain(west?'ecsra.co.uk':'ovingtongarden.com');
      const rows=rbkcHousehold(choice.days,'2026-12-19');
      expect(rows.filter(r=>r.closed)).toHaveLength(west?0:2);
      const guide=garden.find(o=>o.address.display===choice.label.replaceAll('’',"'")+', '+pc);
      expect(guide?.collections).toHaveLength(8);
      expect(guide?.collections.every(v=>v.bin_type==='garden' && v.dateSource==='calendar' && v.notes?.startsWith('South'))).toBe(true);
    }
  }
  for(const pc of ['SW3 1LN','W8 7SH','W8 7LN','__proto__'])expect(squareChoices(pc)).toEqual([]);
});

it.each([['W8 6TD',1],['W8 6TG',13],['W8 6TH',4],['W8 6TP',1]] as const)(
  'uses only the residents’ rubbish guide for Cheniston Gardens in %s',async(pc,count)=>{
    const {squareChoices}=await import('../rbkc-household');
    const {gardenOptions}=await import('../adapters/rbkc-garden');
    const homes=squareChoices(pc);
    expect(homes).toHaveLength(count);
    expect(new Set(homes.map(h=>h.label)).size).toEqual(count);
    for(const home of homes){
      expect(home.days).toEqual(['Tuesday','Friday']);
      expect(home.url).toBe('https://www.chenistongardens.org.uk/noticeboard/');
      expect(home.street).toBe('Cheniston Gardens');
    }
    expect(gardenOptions(pc,new Date('2026-12-19T12:00Z')).every(o=>o.address.uprn.startsWith('kc27-area-'))).toBe(true);
  });

it('shows rubbish alone until both recycling days are known, merges overlaps and leaves closures empty',()=>{
  const days=['Tuesday','Friday'];
  const show=(mixed:string[])=>householdVisits(days,mixed,'2026-12-19');
  expect(show(['Monday'])).toEqual(show([]));
  expect(show([]).every(r=>!r.recycling)).toBe(true);
  expect(show(days)).toHaveLength(6);
  expect(show(days).filter(r=>r.closed).every(r=>!r.recycling && !r.rubbish)).toBe(true);
  const overlap=show(['Monday','Tuesday']);
  expect(overlap).toHaveLength(9);
  expect(overlap.slice(0,3)).toMatchObject([
    {date:'2026-12-21',rubbish:false,recycling:true},
    {date:'2026-12-22',rubbish:true,recycling:true},
    {date:'2026-12-25',rubbish:false,recycling:false},
  ]);
  expect(show(['Wednesday','Thursday'])).toHaveLength(12);
});
