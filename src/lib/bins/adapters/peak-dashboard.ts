import { normalisePostcode, parseUkDate, dedupeCollections } from '../parsing';
import { publicForm } from './_public-form';
import { londonToday } from './_devon-address-finder';
import type { BinAddress, BinCollection } from '../types';
import type { BinAdapter } from './base';
import type { Page } from 'puppeteer-core';

const types:Record<string,BinCollection['bin_type']>={
  Food:'food', Rubbish:'general', Garden:'garden', Recycling:'recycling',
  FOOD:'food', RECYCLING:'recycling', REFUSE:'general', GARDEN:'garden',
};

// Read the local day in the public appointment label without converting midnight
// to UTC. Adjacent months can contain the same week.
export function peakDates(labels:string[],now=new Date()){
  const today=londonToday(now);
  const rows:BinCollection[]=[];
  for(const label of labels){
    const m=/^(\w+) Begin From \w+, (\w+) (\d{1,2}), (\d{4}) at /.exec(label);
    if(!m||!Object.hasOwn(types,m[1])) continue;
    const date=parseUkDate([m[3],m[2],m[4]].join(' '),now);
    if(date && date>=today) rows.push({
      date,bin_type:types[m[1]],notes:m[1],colour:'unknown',frequency:'unknown',
    });
  }
  return dedupeCollections(rows).sort((a,b)=>a.date.localeCompare(b.date));
}

async function submit(page:Page){
  await Promise.all([
    page.waitForNavigation({waitUntil:'domcontentloaded'}),
    page.keyboard.press('Enter'),
  ]);
}

const option='[role=option][data-value]';
export function dashboard(host:'highpeak'|'staffsmoorlands'|'portsmouth'):BinAdapter{
  function lookup<T>(raw:string,read:(page:Page,rows:BinAddress[])=>Promise<T>){
    const postcode=normalisePostcode(raw);
    const origin = host === 'portsmouth' ? 'https://recyclingandrubbish.portsmouth.gov.uk' : 'https://bins.'+host+'.gov.uk';
    return publicForm(origin+'/PublicDashboard',async page=>{
      await page.setViewport({width:1450,height:1750});
      await page.type('#SelectedPostcode',postcode);
      await submit(page);
      const picker='[role=combobox]:has(#Premises)';
      await page.waitForSelector(picker,{visible:true});
      await page.click(picker);
      await page.waitForSelector(option,{visible:true});
      const options=await page.$$eval(option,els=>els.map(e=>({
        display:e.textContent?.trim()||'',uprn:e.getAttribute('data-value')||'',
      })));
      return read(page,options.filter(o=>/^\d{5,12}$/.test(o.uprn)&&o.display).map(o=>({...o,postcode})));
    });
  }
  function lookupSelection(pc:string,uprn:string){
    return lookup(pc,async(page,rows)=>{
      const selected=rows.find(r=>r.uprn===uprn);
      if(!selected) return null;
      await new Promise(resolve=>setTimeout(resolve,350));
      await page.click('[role=option][data-value="'+selected.uprn+'"]');
      await page.waitForFunction(()=>Array.from(document.querySelectorAll("button")).some(b=>b.innerText.trim()==="Select" && !b.disabled));
      const button=(await page.$$("button.btn-primary"))[1];
      if(!button || !(await button.evaluate(el=>el.textContent?.trim()==="Select"))) throw new Error("Selection unavailable");
      await button.focus();
      await submit(page);
      const next='.e-schedule .e-next button';
      await page.waitForSelector(next,{visible:true});
      const labels:string[]=[];
      for(let month=0;month<2;month++){
        if(month){
          const old=await page.$eval('.e-date-range',el=>el.textContent);
          await page.click(next);
          await page.waitForFunction(before=>document.querySelector('.e-date-range')?.textContent!==before,{},old);
        }
        await page.waitForNetworkIdle({idleTime:500,concurrency:2});
        labels.push(...await page.$$eval('.e-appointment',es=>es.map(e=>e.getAttribute('aria-label')||'')));
      }
      return {address:selected.display,collections:peakDates(labels)};
    });
  }
  return {
    lookupSelection,
    lookupAddresses(pc){return lookup(pc,async(_page,rows)=>rows);},
    async getCollections(a){return (await lookupSelection(a.postcode,a.uprn))?.collections??[];},
  };
}

export const highPeakAdapter=dashboard('highpeak');
export const moorlandsAdapter=dashboard('staffsmoorlands');
