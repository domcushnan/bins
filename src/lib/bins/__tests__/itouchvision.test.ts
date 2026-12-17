import { createCipheriv, createDecipheriv } from 'crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { aesDecrypt, aesEncrypt, itouchVisionAdapter } from '../adapters/_itouchvision';

const CURRENT = {
  key: Buffer.from('4D40685668637B6E4D48472D44705223392F6F7C6D29407D4774577C435E5456', 'hex'),
  iv: Buffer.from('2C4E287B6E2B7571223B4D385D797E44', 'hex'),
};
const PREVIOUS = {
  key: Buffer.from('F57E76482EE3DC3336495DEDEEF3962671B054FE353E815145E29C5689F72FEC', 'hex'),
  iv: Buffer.from('2CBF4FC35C69B82362D393A4F0B9971A', 'hex'),
};

function encryptWith(k: { key: Buffer; iv: Buffer }, obj: unknown): string {
  const c = createCipheriv('aes-256-cbc', k.key, k.iv);
  return Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]).toString('hex').toUpperCase();
}

function decryptWith(k: { key: Buffer; iv: Buffer }, hex: string): unknown {
  const d = createDecipheriv('aes-256-cbc', k.key, k.iv);
  return JSON.parse(Buffer.concat([d.update(Buffer.from(hex, 'hex')), d.final()]).toString('utf8'));
}

afterEach(() => vi.unstubAllGlobals());

describe('iTouchVision crypto', () => {
  it('encrypts requests with the current platform key', () => {
    const hex = aesEncrypt({ P_POSTCODE: 'ZZ1 1ZZ' });
    expect(decryptWith(CURRENT, hex)).toEqual({ P_POSTCODE: 'ZZ1 1ZZ' });
  });

  it('decrypts responses under the current or the previous key', () => {
    expect(aesDecrypt(encryptWith(CURRENT, { a: 1 }))).toEqual({ a: 1 });
    expect(aesDecrypt(encryptWith(PREVIOUS, { b: 2 }))).toEqual({ b: 2 });
  });
});

describe('itouchVisionAdapter', () => {
  const adapter = itouchVisionAdapter({ gss_code: 'W00000000', clientId: 1, councilId: 2 });

  it('looks up addresses and collections end to end', async () => {
    const seen: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      const param = (init.headers as Record<string, string>)['P_PARAMETER'];
      seen.push(decryptWith(CURRENT, param));
      if (url.endsWith('/address')) {
        return new Response(encryptWith(CURRENT, {
          ADDRESS: [{ UPRN: 100000000001, FULL_ADDRESS: '1 Example Street, Testtown' }],
        }));
      }
      return new Response(encryptWith(CURRENT, {
        collectionDay: [
          { binType: 'RECYCLING', binColor: '#054FB9', collectionDay: '05-01-2027', followingDay: '12-01-2027', description: null },
          { binType: 'GENERAL WASTE', binColor: '#000000', collectionDay: '08-01-2027', followingDay: '22-01-2027', description: null },
        ],
      }));
    }));

    const addresses = await adapter.lookupAddresses('zz1  1zz');
    expect(addresses).toEqual([{ uprn: '100000000001', display: '1 Example Street, Testtown', postcode: 'ZZ1 1ZZ' }]);

    const collections = await adapter.getCollections(addresses[0]);
    expect(collections.map(c => [c.bin_type, c.date, c.frequency, c.colour])).toEqual([
      ['recycling', '2027-01-05', 'weekly', 'blue'],
      ['recycling', '2027-01-12', 'weekly', 'blue'],
      ['general', '2027-01-08', 'fortnightly', 'black'],
      ['general', '2027-01-22', 'fortnightly', 'black'],
    ]);
    expect(seen[0]).toMatchObject({ P_POSTCODE: 'ZZ1 1ZZ', P_CLIENT_ID: 1, P_COUNCIL_ID: 2 });
    expect(seen[1]).toMatchObject({ P_UPRN: 100000000001, P_CLIENT_ID: 1, P_COUNCIL_ID: 2 });
  });

  it('returns no collections when the platform has none for the property', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(encryptWith(CURRENT, { collectionDay: null }))));
    const out = await adapter.getCollections({ uprn: '100000000002', display: '2 Example Street', postcode: 'ZZ1 1ZZ' });
    expect(out).toEqual([]);
  });
});
