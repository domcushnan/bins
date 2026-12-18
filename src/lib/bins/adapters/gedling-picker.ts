import type { BinAdapter } from './base';
import { labelChoices } from './_label-choices';
import { publicForm } from './_public-form';
import { parseGedlingCollections } from './gedling';
import { jointAddresses, jointSchedule } from '../shared-service';

const url='https://waste.digital.gedling.gov.uk/w/webpage/bin-collections';
const pickerKey='E07000173/property';

// The ordinary dropdown resets on selection. Use the council's alternative
// search. Resolve a unique fresh label before clicking View collection days.
// The initial HTML is a shell. Only the subsequent rendered table has dates.
async function read(postcode:string,id?:string) {
  return publicForm(url,async (page,step)=>{
    step('postcode');
    const toggle=await page.waitForSelector('main input[type=checkbox]',{visible:true});
    if(!toggle) throw new Error('Address search unavailable');
    await toggle.focus();
    await page.keyboard.press('Space');
    const field='main input.relation_path_type_ahead_search';
    await page.waitForSelector(field,{visible:true});
    step('search');
    await page.type(field,postcode,{delay:75});
    const choices='main li[data-id]';
    await page.waitForFunction((selector,pc)=>Array.from(document.querySelectorAll<HTMLElement>(selector))
      .some(e=>e.offsetWidth>0 && e.innerText.toUpperCase().replace(/\s/g,'').endsWith(pc)),
      {},choices,postcode.replace(/\s/g,'').toUpperCase());
    step('addresses');
    const labels=await page.$$eval(choices,els=>els.map(el=>el.offsetWidth?el.innerText:''));
    const picker=labelChoices('gd',postcode,labels);
    const chosen=picker.match(id);
    if(!chosen)return {offers:picker.offers,selection:null};
    const item=(await page.$$(choices))[chosen.index];
    if(!item || await item.evaluate(el=>el.innerText.trim().replace(/\s+/g,' '))!==chosen.display)
      return {offers:picker.offers,selection:null};
    await item.click();
    await page.waitForFunction(selector=>!document.querySelector<HTMLElement>(selector)?.offsetWidth,{},choices);
    step('calendar');
    await page.click('main input[type=submit][value="View collection days"]');
    await page.waitForFunction(()=>location.pathname.endsWith('/bin-collections-4-weeks') &&
      (document.querySelector('main tr.page_fragment_collection td') ||
       /unable to retrieve data for the selected property/i.test(document.querySelector('main')?.innerText??'')),
      {timeout:20000});
    const html=await page.$eval('main',(el,label)=>{
      if(!el.innerText.replace(/\s+/g,' ').includes(label)) throw new Error('Property mismatch');
      return el.innerHTML;
    },chosen.display);
    const collections=/unable to retrieve data for the selected property/i.test(html)?[]:parseGedlingCollections(html);
    return {offers:picker.offers,selection:{address:chosen.display,collections}};
  });
}

// No health sweep. Do not submit an address during postcode search.
const picker:BinAdapter={
  async lookupAddresses(pc){return (await read(pc)).offers;},
  async lookupSelection(pc,id){return (await read(pc,id)).selection;},
  async getCollections(){return [];},
};
export function gedlingAddresses(postcode:string){
  return jointAddresses(picker,pickerKey,postcode);
}
export function gedlingSelection(postcode:string,id:string){
  return jointSchedule(picker,pickerKey,postcode,id);
}
