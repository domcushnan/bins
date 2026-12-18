import {expect,it} from 'vitest';
import {offeredPoint} from '../offered-point';

const home = {uprn:'pm-123456789012',display:'Point',postcode:'SY22 6FG',
  point:{lat:52,lng:-3,centreLat:52,centreLng:-3}};
it('uses the original offered map choice without losing precision',()=>{
  expect(offeredPoint([home],' 123456789012 ')).toBe(home);
});
it('rejects arbitrary, malformed, ambiguous and non-map references',()=>{
  for (const value of ['','12345678901','1234567890120','pm-123456789012','12345678901x','0123456789012'])
    expect(offeredPoint([home],value)).toBeUndefined();
  for (const options of [[],[home,home],[{...home,point:undefined}],[{...home,uprn:'123456789012'}]])
    expect(offeredPoint(options,'123456789012')).toBeUndefined();
});
