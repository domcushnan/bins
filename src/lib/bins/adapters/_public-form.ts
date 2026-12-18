import type { Page } from 'puppeteer-core';
import { localLookup } from '../local';

// A fresh anonymous browser per lookup. Never store cookies, form tokens or
// signed links. Stop on refusal from the service hosting the form.
export async function publicForm<T>(url:string, readForm:(page:Page)=>Promise<T>): Promise<T> {
  const puppeteer = (await import('puppeteer-core')).default;
  const chromium = (await import('@sparticuz/chromium')).default;
  const browser = localLookup() ? await puppeteer.launch({channel:'chrome',headless:true}) :
    await puppeteer.launch({args:chromium.args,executablePath:await chromium.executablePath(),headless:true});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(13000);
    const origin = new URL(url).origin;
    page.on('response', r=>{
      if (r.url().startsWith(origin+'/') && [401,403,429].includes(r.status()) &&
        ['xhr','fetch','document'].includes(r.request().resourceType())) {
        console.warn("Council form declined",new URL(url).hostname,r.status());
        void page.close().catch(()=>{});
      }
    });
    const res = await page.goto(url,{waitUntil:'domcontentloaded',timeout:17000});
    if (!res?.ok()) throw new Error('Form unavailable');
    return await readForm(page);
  } catch (error) {
    console.warn("Council form unavailable",new URL(url).hostname,error instanceof Error ? error.name : "Unknown");
    throw new Error('Public bin form unavailable on '+new URL(url).hostname);
  } finally { await browser.close(); }
}
