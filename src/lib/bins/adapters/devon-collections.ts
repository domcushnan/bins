import {publicForm} from './_public-form';
import {londonToday} from './_devon-address-finder';
import {normalisePostcode,parseUkDate,dedupeCollections} from '../parsing';
import type {BinAdapter} from './base';
import type {BinCollection} from '../types';

// Some materials generate multiple tiles for the same service. The regular
// weekday and the next date can differ at Christmas.
export function devonTiles(tiles:string[],now=new Date()){
  const rows:BinCollection[]=[];
  const today=londonToday(now);
  for(const text of tiles){
    const scheduled=/next scheduled collection is[^\d]*(\d{1,2}(?:st|nd|rd|th)? [a-z]+ \d{4})/i.exec(text);
    const date=scheduled && parseUkDate(scheduled[1],now);
    if(!date || date<today) continue;
    const label=text.slice(0,scheduled.index);
    const add=(bin_type:BinCollection['bin_type'])=>rows.push({
      date,bin_type,colour:'unknown',
      frequency:/fortnightly/i.test(label)?'fortnightly':/weekly/i.test(label)?'weekly':'unknown',
    });
    if(/refuse|rubbish|residual|general waste|non.recycl/i.test(label)) add('general');
    else if(/garden|green waste/i.test(label)) add('garden');
    else if(/recycl/i.test(label)) add('recycling');
    if(/food/i.test(label)) add('food');
  }
  return dedupeCollections(rows).sort((a,b)=>a.date.localeCompare(b.date));
}

function district(url:string,picker:string):BinAdapter{
  function lookup(raw:string,id?:string){
    const postcode=normalisePostcode(raw);
    return publicForm(url,async page=>{
      await page.waitForSelector('#postcode',{visible:true});
      await page.waitForNetworkIdle({idleTime:500,concurrency:1,timeout:5000}).catch(()=>{});
      await page.type('#postcode',postcode);
      await page.focus('#submitPostcode');
      const [lookup]=await Promise.all([
        page.waitForResponse(r=>new URL(r.url()).pathname==='/ajaxprocessor/getaddresses' && r.request().method()==='POST'),
        page.keyboard.press('Enter'),
      ]);
      if(!lookup.ok()) throw new Error('No postcode response');
      await page.waitForSelector(picker+' option:nth-child(2)');
      const options=await page.$$eval(picker+' option',es=>es.map(e=>({
        uprn:e.getAttribute('value')||'',display:e.textContent?.trim()||'',
      })));
      const rows=options.filter(o=>/^\d{5,12}$/.test(o.uprn)&&o.display).map(o=>({...o,postcode}));
      const selected=rows.find(r=>r.uprn===id);
      if(!selected) return {rows,schedule:null};
      const [response]=await Promise.all([
        page.waitForResponse(r=>new URL(r.url()).origin===new URL(url).origin &&
          new URL(r.url()).pathname.endsWith('/getcollectiondetails') && r.request().method()==='POST'),
        page.select(picker,selected.uprn),
      ]);
      if(!response.ok()) throw new Error('No collection response');
      const data=await response.json();
      if(!data?.binCollections && !data?.error) throw new Error('Unknown collection response');
      const tiles:string[]=[];
      if(data?.binCollections){
        const selector='.detWrap, .wdshDetWrap';
        await page.waitForSelector(selector,{visible:true});
        tiles.push(...await page.$$eval(selector,es=>es.map(e=>(e as HTMLElement).innerText)));
      }
      return {rows,schedule:{address:selected.display,collections:devonTiles(tiles)}};
    });
  }
  return {
    async lookupAddresses(pc){return (await lookup(pc)).rows;},
    async lookupSelection(pc,id){return (await lookup(pc,id)).schedule;},
    async getCollections(a){return (await lookup(a.postcode,a.uprn)).schedule?.collections??[];},
  };
}
export const southHamsAdapter=district('https://waste.southhams.gov.uk/','#UPRN');
export const westDevonAdapter=district('https://westdevon.fccenvironment.co.uk/mycollections','#wdshUPRN');
