// Synthetic tests for the Powys address lookup. fetch is faked; nothing leaves
// the process. The postcode, UPRNs and addresses are made up.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parsePowysAddresses, powysAdapter } from '../adapters/powys';

const PC = 'ZZ1 1ZZ';

const FIXTURE =
  '__cb(' +
  JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    result: [
      { udprn: '00000001', postalAddress: '1 Example Street, Exampletown, ZZ1 1ZZ', postcode: PC },
      { udprn: '00000002', postalAddress: '2 Example Street, Exampletown, ZZ1 1ZZ', postcode: '' },
    ],
    _transport_: { statusCode: 200, message: 'OK' },
  }) +
  ')';

const CHALLENGE = '<!DOCTYPE html><html lang="en-US"><head><title>Just a moment...</title></head></html>';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('parsePowysAddresses', () => {
  it('unwraps the JSONP body into addresses', () => {
    expect(parsePowysAddresses(FIXTURE, PC)).toEqual([
      { uprn: '00000001', display: '1 Example Street, Exampletown, ZZ1 1ZZ', postcode: PC },
      { uprn: '00000002', display: '2 Example Street, Exampletown, ZZ1 1ZZ', postcode: PC },
    ]);
  });

  it('accepts a trailing semicolon and whitespace', () => {
    expect(parsePowysAddresses(`${FIXTURE};\n`, PC)).toHaveLength(2);
  });

  it('returns [] when the council lists no addresses', () => {
    expect(parsePowysAddresses('__cb({"jsonrpc":"2.0","id":1,"result":[]})', PC)).toEqual([]);
  });

  it('throws on an error result instead of returning []', () => {
    const body = '__cb({"jsonrpc":"2.0","id":1,"result":{"error":{"message":"Lookup unavailable"}}})';
    expect(() => parsePowysAddresses(body, PC)).toThrow(/Lookup unavailable/);
  });

  it('throws on a bot-challenge page', () => {
    expect(() => parsePowysAddresses(CHALLENGE, PC)).toThrow(/HTML/);
  });
});

describe('powysAdapter.lookupAddresses', () => {
  it('fetches directly when no proxy is configured', async () => {
    vi.stubEnv('BINS_PROXY_BASE_URL', '');
    vi.stubEnv('BINS_PROXY_KEY', '');
    const fetchMock = vi.fn(async () => new Response(FIXTURE, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const addresses = await powysAdapter.lookupAddresses(PC.toLowerCase());
    expect(addresses).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = String((fetchMock.mock.calls[0] as unknown[])[0]);
    expect(url).toContain('en.powys.gov.uk/apiserver/postcode');
    expect(decodeURIComponent(url)).toContain(`"postcode":"${PC}"`);
  });

  it('throws when the council answers with a 403 challenge', async () => {
    vi.stubEnv('BINS_PROXY_BASE_URL', '');
    vi.stubEnv('BINS_PROXY_KEY', '');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(CHALLENGE, { status: 403 })));

    await expect(powysAdapter.lookupAddresses(PC)).rejects.toThrow(/HTTP 403 \(bot challenge\)/);
  });

  it('goes through the council proxy when one is configured', async () => {
    vi.stubEnv('BINS_PROXY_BASE_URL', 'https://proxy.example.test/functions/v1/');
    vi.stubEnv('BINS_PROXY_KEY', 'test-key');
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === 'https://proxy.example.test/functions/v1/council-proxy') {
        const body = JSON.parse(String(init?.body)) as { url: string };
        expect(body.url).toContain('en.powys.gov.uk/apiserver/postcode');
        return new Response(FIXTURE, { status: 200 });
      }
      return new Response(CHALLENGE, { status: 403 });
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(powysAdapter.lookupAddresses(PC)).resolves.toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('falls back to a direct fetch when the proxy fails', async () => {
    vi.stubEnv('BINS_PROXY_BASE_URL', 'https://proxy.example.test/functions/v1');
    vi.stubEnv('BINS_PROXY_KEY', 'test-key');
    const fetchMock = vi.fn(async (input: string | URL) =>
      String(input).startsWith('https://proxy.example.test')
        ? new Response('upstream error', { status: 502 })
        : new Response(FIXTURE, { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(powysAdapter.lookupAddresses(PC)).resolves.toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
