import { publicForm } from './_public-form';
import type { BinAddress } from '../types';

export function postcodeChoices(options:Pick<BinAddress,'uprn'|'display'>[],postcode:string,allowOmitted=false){
  const rows=new Map<string,BinAddress>();
  const compact=postcode.replace(/\s/g,'').toUpperCase();
  for(const {uprn,display} of options){
    if(!/^\d{5,12}$/.test(uprn) || !display) continue;
    const printed=display.replace(/\s/g,'').toUpperCase();
    if(!printed.includes(compact) && (!allowOmitted || /[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/.test(printed))) continue;
    rows.set(uprn,{uprn,display,postcode});
  }
  return [...rows.values()];
}

export function firmstepPicker(url:string,raw:string,select:string,input?:string,button?:string){
  const postcode=raw.trim().toUpperCase().replace(/\s+/g,' ');
  return publicForm(url,async page=>{
    if(url.includes("mycouncil.milton-keynes.gov.uk") || url.includes("my.hounslow.gov.uk")){
      await page.waitForSelector("#btn-anon",{visible:true});
      await page.click("#btn-anon");
    }
    const origin=new URL(page.url()).origin;
    const frame=await page.waitForFrame(f=>f.url().startsWith(origin+'/') &&
      f.url().includes('/fillform/'));
    if(select==='#selectedAddress'){
      const next=await frame.waitForSelector('::-p-text(Next)',{visible:true});
      if(!next) throw new Error('Guidance unavailable');
      await next.click();
    }
    if(input) {
      await frame.waitForSelector(input,{visible:true});
      await page.waitForNetworkIdle({idleTime:650,concurrency:1,timeout:4500}).catch(()=>{});
      await frame.focus(input);
      await page.keyboard.sendCharacter(postcode);
    }else{
      await frame.waitForFunction(()=>Array.from(document.querySelectorAll('input[type=text]')).some(i=>i.getBoundingClientRect().width>0));
      for(const el of await frame.$$('input[type=text]')){
        if(await el.isVisible()){
          await el.focus();
          await page.keyboard.sendCharacter(postcode);
          break;
        }
      }
    }
    await page.keyboard.press('Tab');
    if(button){
      await frame.waitForSelector(button,{visible:true});
      await frame.click(button);
    }
    await frame.waitForSelector(select+' option:nth-child(2)');
    const options=await frame.$$eval(select+' option',els=>els.map(e=>({
      uprn:e.getAttribute('value')||'',display:e.textContent?.trim()||'',
    })));
    return postcodeChoices(options,postcode,select==='#ChooseAddress');
  });
}
