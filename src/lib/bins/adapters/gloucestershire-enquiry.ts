import {createHash} from 'node:crypto';
import type {Page} from 'puppeteer-core';
import {normalisePostcode,parseUkDate} from '../parsing';
import {londonToday} from './_devon-address-finder';
import {publicForm} from './_public-form';
import type {BinAddress,BinCollection} from '../types';
import type {BinAdapter} from './base';

export function enquiryDates(text:string,now=new Date()){
  const today=londonToday(now);
  const lines=text.split('\n').map(l=>l.trim()).filter(Boolean);
  const results=new Map<string,BinCollection>();
  for(const [i,line] of lines.entries()){
    const notes=lines[i-1];
    if(!notes || !/^[A-Za-z]{3}, \d{1,2} [A-Za-z]+$/.test(line)) continue;
    const date=parseUkDate(line,now);
    if(!date || date<today || Date.parse(date)-Date.parse(today)>60*86400000 ||
        new Date(date).toUTCString().slice(0,3)!==line.slice(0,3)) continue;
    const bin_type=/^\d+ Litre Refuse$/i.test(notes)?'general':
      /^Outdoor Food Caddy$/i.test(notes)?'food':
      /^(Black|Green) Recycling Box$|^\d+ Litre Recycling$|^(White|Blue) Bag$/i.test(notes)?'recycling':
      /^(?:\d+ Litre )?Garden(?: Waste)?(?: Bin)?$/i.test(notes)?'garden':null;
    if(!bin_type) continue;
    const colour=notes.match(/^(Black|Green|White|Blue) /)?.[1].toLowerCase()??'unknown';
    results.set(notes+date,{notes,date,bin_type,colour,frequency:'unknown'});
  }
  return [...results.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

async function press(page:Page,name:string){
  const button=await page.waitForSelector('::-p-aria([name="'+name+'"][role="button"])',{visible:true});
  if(!button) throw new Error('Button unavailable');
  await button.click();
}

function enquiry(host:string):BinAdapter{
  async function lookup(raw:string,id?:string){
    const postcode=normalisePostcode(raw);
    return publicForm('https://community.'+host+'.gov.uk/s/waste-collection-enquiry',async page=>{
      const box=await page.waitForSelector('pierce/input[placeholder*=Properties]',{visible:true});
      if(!box) throw new Error('Search unavailable');
      await box.focus();
      await page.keyboard.sendCharacter(postcode.slice(0,-1));
      await page.keyboard.type(postcode.slice(-1));
      await page.waitForSelector('pierce/[role=option]',{visible:true});
      const search=await page.$('pierce/[role=option]');
      if(!search || !await search.evaluate((e,pc)=>(e as HTMLElement).innerText.includes(pc) && /show more results/i.test((e as HTMLElement).innerText),postcode)) throw new Error('No property search');
      await search.click();
      await page.waitForSelector('pierce/input[type=radio]',{visible:true});
      const choices:BinAddress[]=[];
      const rows=await page.$$('pierce/tr');
      for(const row of rows){
        const display=await row.evaluate(el=>(el as HTMLTableRowElement).cells[1]?.innerText.trim().replace(/\s+/g,' '));
        if(!display?.toUpperCase().includes(postcode)) continue;
        const radio=await row.$('pierce/input[type=radio]');
        if(!radio) continue;
        const uprn='glos-'+createHash('sha256').update(host+':'+display).digest('hex').slice(0,32);
        if(choices.some(c=>c.uprn===uprn)) throw new Error('Ambiguous selection');
        choices.push({display,postcode,uprn});
      }
      const selected=choices.find(c=>c.uprn===id);
      if(!selected) return {choices,result:null};
      for(const row of rows){
        const display=await row.evaluate(el=>(el as HTMLTableRowElement).cells[1]?.innerText.trim().replace(/\s+/g,' '));
        if(display!==selected.display) continue;
        const radio=await row.$('pierce/input[type=radio]');
        if(!radio) break;
        await radio.press('Space');
        await press(page,'Select');
        await page.waitForSelector('pierce/input[type=radio]',{hidden:true});
        await new Promise(resolve=>setTimeout(resolve,900));
        await Promise.all([page.waitForNavigation({waitUntil:"domcontentloaded"}),press(page,"Next")]);
        await page.waitForFunction(()=>/\b[A-Za-z]{3}, \d{1,2} [A-Za-z]+/.test(document.body.innerText),{timeout:21000});
        const collections=enquiryDates(await page.evaluate(()=>document.body.innerText));
        return {choices,result:{address:display,collections}};
      }
      return {choices,result:null};
    });
  }
  return {
    async lookupAddresses(pc){return (await lookup(pc)).choices;},
    async lookupSelection(pc,id){return (await lookup(pc,id)).result;},
    async getCollections(a){return (await lookup(a.postcode,a.uprn)).result?.collections??[];},
  };
}
// The page runs the council's "Web Form Alloy Waste Collection Enquiry" screen
// flow. Each lookup commits the flow's pending work on the council's Salesforce
// org (NEEDS_COMMIT / CONTINUE_AFTER_COMMIT) before it calls out for the dates,
// so treat a lookup as writing there.
export const WRITES_ON_LOOKUP = true;
export const cotswoldAdapter=enquiry('cotswold');
export const deanAdapter=enquiry('fdean');
export const westOxonAdapter=enquiry('westoxon');
