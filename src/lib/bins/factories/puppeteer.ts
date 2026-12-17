/**
 * Puppeteer adapter factory.
 *
 * Wraps the shared lifecycle (launch chromium-aws → newPage → close +
 * cleanup) and exposes two automation callbacks for the per-council
 * page interactions. Each automation receives a fresh Page instance —
 * the factory owns the browser/page lifecycle so adapters don't have
 * to repeat the launch/finally cleanup boilerplate.
 *
 * Used by councils whose public bin lookup requires client-side JS
 * execution (cookie consent gating, GOSS Handlebars AJAX, Ebase Xi
 * session forms, etc.) with no server-accessible fallback.
 */

import type { Browser, Page } from 'puppeteer-core';
import type { BinAdapter } from '../adapters/base';
import type { BinAddress, BinCollection } from '../types';

export interface PuppeteerAdapterConfig {
  gss_code: string;
  /** Run the address-lookup automation against a fresh page. */
  addressAutomation: (page: Page, postcode: string) => Promise<BinAddress[]>;
  /** Run the collection-lookup automation against a fresh page. */
  collectionAutomation: (page: Page, address: BinAddress) => Promise<BinCollection[]>;
  /** Optional viewport override (default 1400x900). */
  viewport?: { width: number; height: number };
}

async function launchBrowser(viewport: { width: number; height: number }): Promise<Browser> {
  const chromium = (await import('@sparticuz/chromium')).default;
  const puppeteer = (await import('puppeteer-core')).default;
  return puppeteer.launch({
    args: chromium.args,
    defaultViewport: viewport,
    executablePath: process.env.BINS_CHROMIUM_EXECUTABLE || (await chromium.executablePath()),
    headless: true,
  });
}

async function withBrowser<T>(
  viewport: { width: number; height: number },
  fn: (page: Page) => Promise<T>,
  fallback: T,
  tag: string,
): Promise<T> {
  let browser: Browser | null = null;
  try {
    browser = await launchBrowser(viewport);
    const page = await browser.newPage();
    return await fn(page);
  } catch (err) {
    console.error(`[${tag}] error:`, String(err));
    return fallback;
  } finally {
    if (browser) await browser.close().catch(() => undefined);
  }
}

export function puppeteerAdapter(config: PuppeteerAdapterConfig): BinAdapter {
  const viewport = config.viewport ?? { width: 1400, height: 900 };
  const tag = `PuppeteerAdapter:${config.gss_code}`;

  return {
    async lookupAddresses(postcode: string): Promise<BinAddress[]> {
      return withBrowser(viewport, p => config.addressAutomation(p, postcode), [], tag);
    },
    async getCollections(address: BinAddress): Promise<BinCollection[]> {
      return withBrowser(viewport, p => config.collectionAutomation(p, address), [], tag);
    },
  };
}
