import {it,expect} from 'vitest';
import {homeSuggestions} from '../home-suggestions';
import {payload,requestSchema} from '../binable';

it.each([['NG2 3LF',41],['NG2 2GY',40],['NG2 2HU',39],['NG3 4JR',18],['NG2 2EA',35]] as const)(
  'offers distinct Nottingham street choices at %s with explicit consent', (postcode,count)=>{
    const code='E06000018';
    const labels=homeSuggestions(code,postcode)??[];
    expect(labels).toHaveLength(count);
    expect(new Set(labels.map(s=>s.toLowerCase())).size).toBe(count);
    for(const label of labels){
      const [houseNumber,...words]=label.split(' ');
      const input={code,postcode,houseNumber,street:words.join(' ')};
      expect(requestSchema.safeParse({...input,consent:false}).success).toBe(false);
      expect(payload(requestSchema.parse({...input,consent:true}))).toMatchObject({
        city:'Nottingham',street:input.street,houseNumber,zip:postcode.replace(' ',''),
      });
    }
  });
