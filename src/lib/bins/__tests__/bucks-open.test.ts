import {expect,it} from 'vitest';
import {bucksArea,bucksOptions} from '../adapters/bucks-festive';
import homes from '../../../../public/bucks-north.json';

it('keeps North postcode checks unique and separates homes with built-in suggestions',()=>{
  const refs=new Set<string>(),labels=new Set<string>();
  let builtIn=0;
  for(const [pc,group] of Object.entries(homes)){
    expect(bucksArea(pc)).toBe('north');
    const choices=bucksOptions(pc,new Date('2026-12-19T10:00Z'));
    for(const [label,ref] of group){
      expect(ref).toMatch(/^\d{5,12}$/);
      expect(label).toMatch(/^[1-9]\d{0,3} [A-Za-z .’'-]{2,75}$/);
      expect(refs.has(ref)||labels.has(label.toLowerCase())).toBe(false);
      refs.add(ref);
      labels.add(label.toLowerCase());
      if(choices.some(({address})=>address.display.startsWith(label+', '+pc+' · ')))builtIn++;
    }
  }
  expect(Object.keys(homes)).toHaveLength(223);
  expect(refs.size-builtIn).toBe(3325);
  expect(builtIn).toBe(5);
});
