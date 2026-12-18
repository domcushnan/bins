// A council site that refuses or challenges us must surface as a failed
// address lookup, not as an empty list (which the UI shows as "No addresses
// found"). fetch is faked; postcodes and addresses are made up.
import { describe, expect, it } from 'vitest';
import { htmlScrapeAdapter } from '../factories/html-scrape';
import { jsonApiAdapter } from '../factories/json-api';
import { sessionFlowAdapter } from '../factories/session-flow';
import { LookupBlockedError, looksLikeChallengePage } from '../parsing';
import type { BinAddress } from '../types';

const PC = 'ZZ1 1ZZ';
const ADDR: BinAddress = { uprn: '1', display: '1 Test Street' };

const CF_CHALLENGE =
  '<!DOCTYPE html><html><head><title>Just a moment...</title></head><body>' +
  '<script>window._cf_chl_opt={cvId:"3"};</script></body></html>';
const IMPERVA_CHALLENGE =
  '<html><head><META NAME="robots" CONTENT="noindex,nofollow"></head><body>' +
  '<iframe src="/_Incapsula_Resource?CWUDNSAI=1&xinfo=1" frameborder=0></iframe></body></html>';
const NORMAL_PAGE =
  '<html><head><title>Bin days</title>' +
  '<script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script>' +
  '<script src="/_Incapsula_Resource?SWJIYLWA=abc"></script></head><body>' +
  '<select id="addr"><option value="1">1 Test Street</option></select>' +
  'x'.repeat(5000) +
  '</body></html>';

const respond = (body: string, status = 200) => async () => new Response(body, { status });
const noAnswer = async () => null;

function html(fetcher: (url: string, init?: RequestInit) => Promise<Response | null>) {
  return htmlScrapeAdapter({
    gss_code: 'E99999999',
    addressUrl: (pc) => `https://council.test/lookup?pc=${pc}`,
    parseAddresses: (h) => (h.includes('1 Test Street') ? [ADDR] : []),
    collectionUrl: () => 'https://council.test/collections',
    parseCollections: () => [],
    fetcher,
  });
}

function json(fetcher: (url: string, init?: RequestInit) => Promise<Response | null>) {
  return jsonApiAdapter({
    gss_code: 'E99999999',
    addressUrl: (pc) => `https://council.test/api?pc=${pc}`,
    parseAddresses: (j) => ((j as { items: BinAddress[] }).items ?? []),
    collectionUrl: () => 'https://council.test/api/collections',
    parseCollections: () => [],
    fetcher,
  });
}

function session(
  fetcher: (url: string, init?: RequestInit) => Promise<Response | null>,
  acquire: () => Promise<{ id: string } | null> = async () => ({ id: 's' }),
) {
  return sessionFlowAdapter<{ id: string }>({
    gss_code: 'E99999999',
    acquireSession: acquire,
    addressUrl: (pc) => `https://council.test/form?pc=${pc}`,
    parseAddresses: (b) => (b.includes('1 Test Street') ? [ADDR] : []),
    collectionUrl: () => 'https://council.test/form/collections',
    parseCollections: () => [],
    fetcher,
  });
}

describe('looksLikeChallengePage', () => {
  it('flags Cloudflare, Imperva, Sucuri and Akamai interstitials', () => {
    expect(looksLikeChallengePage(CF_CHALLENGE)).toBe(true);
    expect(looksLikeChallengePage('<title>Attention Required! | Cloudflare</title>')).toBe(true);
    expect(looksLikeChallengePage(IMPERVA_CHALLENGE)).toBe(true);
    expect(looksLikeChallengePage('Request unsuccessful. Incapsula incident ID: 1-2')).toBe(true);
    expect(looksLikeChallengePage('<h2>Sucuri WebSite Firewall - Access Denied</h2>')).toBe(true);
    expect(
      looksLikeChallengePage('<html><title>Access Denied</title><body>Reference&#32;&#35;18.1</body></html>'),
    ).toBe(true);
  });

  it('does not flag a normal page that only loads a vendor script', () => {
    expect(looksLikeChallengePage(NORMAL_PAGE)).toBe(false);
    expect(looksLikeChallengePage('{"items":[]}')).toBe(false);
  });
});

describe.each([
  ['htmlScrapeAdapter', html],
  ['jsonApiAdapter', json],
  ['sessionFlowAdapter', (f: Parameters<typeof html>[0]) => session(f)],
] as const)('%s address lookup', (_name, make) => {
  it.each([403, 429])('throws on HTTP %i', async (status) => {
    await expect(make(respond('Forbidden', status)).lookupAddresses(PC)).rejects.toBeInstanceOf(
      LookupBlockedError,
    );
  });

  it('throws when the site does not answer', async () => {
    await expect(make(noAnswer).lookupAddresses(PC)).rejects.toBeInstanceOf(LookupBlockedError);
  });

  it('throws on a challenge page served with 200 or 503', async () => {
    await expect(make(respond(CF_CHALLENGE)).lookupAddresses(PC)).rejects.toBeInstanceOf(
      LookupBlockedError,
    );
    await expect(make(respond(CF_CHALLENGE, 503)).lookupAddresses(PC)).rejects.toBeInstanceOf(
      LookupBlockedError,
    );
    await expect(make(respond(IMPERVA_CHALLENGE)).lookupAddresses(PC)).rejects.toBeInstanceOf(
      LookupBlockedError,
    );
  });

  it('still returns [] for a 404 (nothing found)', async () => {
    expect(await make(respond('Not found', 404)).lookupAddresses(PC)).toEqual([]);
  });

  it('leaves collection lookups lenient', async () => {
    expect(await make(respond('Forbidden', 403)).getCollections(ADDR)).toEqual([]);
  });
});

describe('factories still parse normal answers', () => {
  it('htmlScrapeAdapter', async () => {
    expect(await html(respond(NORMAL_PAGE)).lookupAddresses(PC)).toEqual([ADDR]);
  });
  it('jsonApiAdapter', async () => {
    expect(await json(respond(JSON.stringify({ items: [ADDR] }))).lookupAddresses(PC)).toEqual([ADDR]);
  });
  it('sessionFlowAdapter', async () => {
    expect(await session(respond(NORMAL_PAGE)).lookupAddresses(PC)).toEqual([ADDR]);
  });
});

describe('sessionFlowAdapter session failures', () => {
  it('throws when no session can be opened', async () => {
    await expect(session(respond(NORMAL_PAGE), async () => null).lookupAddresses(PC)).rejects.toThrow(
      /could not open a session/,
    );
  });
});
