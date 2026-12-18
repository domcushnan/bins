import {createHash} from 'node:crypto';
import {publicForm} from './_public-form';
import {load} from 'cheerio';
import {normalisePostcode,parseUkDate} from '../parsing';
import {londonDateKey} from '../collection-time';
import type {BinAddress,BinCollection} from '../types';
import type {BinAdapter} from './base';

const page='https://your.westlancs.gov.uk/yourwestlancs.aspx';
const grid='#ctl00_MainContent_GridView1';
const clean=(s:string)=>s.trim().replace(/\s+/g,' ');

export function westLancsOptions(html:string,postcode:string){
  const $=load(html);
  const choices=new Map<string,BinAddress>();
  $(grid+' a').each((_,a)=>{
    const display=clean($(a).text());
    const match=/^javascript:__doPostBack\('(ctl00\$MainContent\$GridView1)','(SELECT\$\d+)'\)$/.exec($(a).attr('href')??'');
    if(!match || !display.toUpperCase().endsWith(postcode)) return;
    // Row numbers are local to the current form. Never accept one from a client.
    const uprn='wl-'+createHash('sha256').update(display).digest('hex').slice(0,32);
    if(choices.has(uprn)) throw new Error('Ambiguous property in West Lancashire');
    choices.set(uprn,{display,postcode,uprn});
  });
  return choices;
}

const services=new Map<string,BinCollection['bin_type']>([
  ['next refuse collection:','general'],['next recycling collection:','recycling'],
  ['next garden waste collection:','garden'],
]);
export function westLancsDates(html:string,display:string,now=new Date()){
  const $=load(html);
  if(!clean($('body').text()).includes(display)) return [];
  const today=londonDateKey(now);
  const out=new Map<string,BinCollection>();
  $('tr').each((_,r)=>{
    const cols=$(r).children('td,th');
    if(cols.length!==2) return;
    const bin_type=services.get(clean(cols.first().text()).toLowerCase());
    const when=clean(cols.last().text());
    if(!bin_type || !/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(when)) return;
    const date=parseUkDate(when);
    if(date && date>=today) out.set(date+bin_type,{date,bin_type,colour:'unknown',frequency:'unknown',dateSource:'council'});
  });
  return [...out.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

async function search(pc:string,id?:string){
  const postcode=normalisePostcode(pc);
  const url=page+'?'+new URLSearchParams({address:postcode});
  return publicForm(url,async browser=>{
    const rows=westLancsOptions(await browser.content(),postcode);
    const choices=[...rows.values()];
    const chosen=id && rows.get(id);
    if(!chosen) return {choices,result:null};
    const address=chosen.display;
    for(const link of await browser.$$(grid+' a')){
      const text=await link.evaluate(e=>e.textContent??'');
      if(clean(text)!==address) continue;
      await Promise.all([browser.waitForNavigation({waitUntil:'domcontentloaded'}),link.click()]);
      const collections=westLancsDates(await browser.content(),address);
      return {choices,result:{address,collections}};
    }
    return {choices,result:null};
  });
}

export const westLancashireAdapter:BinAdapter={
  async lookupAddresses(pc){return (await search(pc)).choices;},
  async lookupSelection(pc,id){return (await search(pc,id)).result;},
  async getCollections(a){return (await search(a.postcode,a.uprn)).result?.collections??[];},
};
