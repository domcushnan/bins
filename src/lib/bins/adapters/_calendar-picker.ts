import type { Frame } from 'puppeteer-core';
import type { BinAdapter } from './base';
import type { BinCollection } from '../types';
import { publicForm } from './_public-form';
import { postcodeChoices } from './_firmstep-picker';

// Both calendars display dates on selection without submitting a service request.
export function calendarPicker<T>(url:string, field:string, select:string,
  extract:(frame:Frame)=>Promise<T>, parse:(data:T)=>Promise<BinCollection[]>):BinAdapter {
  async function read(pc:string, id?:string) {
    const {offers,selection} = await publicForm(url, async page => {
      const frame = await page.waitForFrame(f=>f.url().startsWith(new URL(url).origin+'/') && f.url().includes('/fillform/'));
      await frame.waitForSelector(field,{visible:true});
      await page.waitForNetworkIdle({idleTime:650,concurrency:1,timeout:4500}).catch(()=>{});
      await frame.focus(field);
      await page.keyboard.sendCharacter(pc);
      await page.keyboard.press('Tab');
      await frame.waitForSelector(select+' option:nth-child(2)',{timeout:18000});
      const offers = postcodeChoices(await frame.$$eval(select+' option',opts=>opts.map(o=>({
        uprn:o.getAttribute('value')??'',display:o.textContent?.trim()??'',
      }))),pc);
      const selected=offers.find(o=>o.uprn===id);
      if (!selected) return {offers,selection:null};
      await page.waitForNetworkIdle({idleTime:550,concurrency:1,timeout:3000}).catch(()=>{});
      await frame.select(select,selected.uprn);
      return {offers,selection:{address:selected.display,data:await extract(frame)}};
    },{width:1280,height:900});
    return {offers,selection:selection ? {address:selection.address,collections:await parse(selection.data)} : null};
  }
  return {
    async lookupAddresses(pc){return (await read(pc)).offers;},
    async lookupSelection(pc,id){return (await read(pc,id)).selection;},
    async getCollections({postcode,uprn}){return (await read(postcode,uprn)).selection?.collections??[];},
  };
}
