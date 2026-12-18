import type { Page } from 'puppeteer-core';
import { localLookup } from '../local';

// A fresh anonymous browser per lookup. Never store cookies, form tokens or
// signed links. Stop on refusal from the service hosting the form.
export async function publicForm<T>(url:string, readForm:(page:Page,step:(name:"postcode"|"search"|"addresses"|"calendar")=>void)=>Promise<T>, viewport?:{width:number,height:number},onRefusal?:(status:number,retry?:string)=>void): Promise<T> {
  const puppeteer = (await import('puppeteer-core')).default;
  const chromium = (await import('@sparticuz/chromium')).default;
  const browser = localLookup() ? await puppeteer.launch({channel:'chrome',headless:true}) :
    await puppeteer.launch({args:chromium.args,executablePath:await chromium.executablePath(),headless:true});
  let stage='browser';
  const statuses=new Set<number>();
  const failures=new Set<string>();
  try {
    const page = await browser.newPage();
    if (viewport) await page.setViewport(viewport);
    page.setDefaultTimeout(13000);
    const origins = [new URL(url).origin];
    // The official Perth link redirects to its public AchieveForms site.
    if(url==='https://www.pkc.gov.uk/bindates') origins.push('https://pkc-self.achieveservice.com');
    stage='navigation';
    page.on('requestfailed',r=>{
      if (!origins.some(origin=>r.url().startsWith(origin+'/'))) return;
      const code=r.failure()?.errorText.match(/^net::(ERR_[A-Z_]+)$/)?.[1];
      if(code) failures.add(code);
    });
    page.on('response', r=>{
      if (origins.some(origin=>r.url().startsWith(origin+'/')) &&
        ['xhr','fetch','document'].includes(r.request().resourceType())) statuses.add(r.status());
      if (origins.some(origin=>r.url().startsWith(origin+'/')) && ([401,403,429].includes(r.status())||(onRefusal && r.status()===503)) &&
        ['xhr','fetch','document'].includes(r.request().resourceType())) {
        onRefusal?.(r.status(),r.headers()['retry-after']);
        console.warn("Council form declined",new URL(url).hostname,r.status());
        void page.close().catch(()=>{});
      }
    });
    const res = await page.goto(url,{waitUntil:'domcontentloaded',timeout:17000});
    if (!res?.ok() || !origins.includes(new URL(res.url()).origin)) throw new Error('Form unavailable');
    stage='form';
    return await readForm(page,name=>{stage=name;});
  } catch (error) {
    console.warn("Council form unavailable",new URL(url).hostname,stage,[...statuses].join(","),[...failures].join(","),error instanceof Error ? error.name : "Unknown");
    throw new Error('Public bin form unavailable on '+new URL(url).hostname);
  } finally { await browser.close(); }
}
