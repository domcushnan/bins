import {expect,it} from 'vitest';
import {parseAntrimPanel} from '../adapters/antrim-newtownabbey';

it('associates the comma-formatted date with icons in the following section',()=>{
  const html = '|updatePanel|x|<div id="x_pnlBinDetails"><div><strong>Your next bin collection:</strong>'+
    '<span id="x_lblDate">Mon 21 December, 2026</span></div><div><ul>'+
    '<li><span class="bin-icon brown"></span><p><strong>Brown bins</strong></p></li>'+
    '<li><span class="bin-icon bin-icon--stack blue"></span><p><strong>Wheelie boxes</strong></p></li>'+
    '</ul></div></div>|';
  expect(parseAntrimPanel(html)).toEqual(expect.arrayContaining([
    expect.objectContaining({date:'2026-12-21',bin_type:'garden',colour:'brown'}),
    expect.objectContaining({date:'2026-12-21',bin_type:'recycling',colour:'blue'}),
  ]));
  expect(parseAntrimPanel(html.replace('Mon 21 December, 2026','Unavailable'))).toEqual([]);
  expect(parseAntrimPanel('<div>Next collection 21 December 2026</div>')).toEqual([]);
});
