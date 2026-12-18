/**
 * Shared helpers for iTouchVision iCollectionDay councils
 * (newport, blaenau-gwent, torfaen — and any other UK council using
 * iportal.itouchvision.com/icollectionday/).
 *
 * All API traffic is AES-256-CBC encrypted with a key + IV embedded in
 * the public React bundle. Same key/IV for every council on the platform.
 * The platform rotated its key in late 2026: requests must be encrypted
 * with the current key, and the bundle still tries the previous key when
 * decrypting, so we do the same.
 *
 * Flow:
 *   1. GET kmbd/address with P_PARAMETER header = encrypt({P_POSTCODE, P_CLIENT_ID, P_COUNCIL_ID, P_LANG_CODE})
 *      Response body is hex-encoded AES — decrypt to JSON { ADDRESS: [{UPRN, FULL_ADDRESS}] }
 *   2. GET kmbd/collectionDay with P_PARAMETER header = encrypt({P_UPRN, ...})
 *      Response → { collectionDay: [{binType, binColor, collectionDay, followingDay, description?}] }
 *
 * Each council differs only in:
 *   - P_CLIENT_ID and P_COUNCIL_ID (per-council numeric identifiers)
 *   - Optional council-specific bin-name idioms (passed via type/colour overrides)
 */

import { createCipheriv, createDecipheriv } from 'crypto';
import type { BinAddress, BinCollection } from '../types';
import { assertNotBlocked } from '../parsing';

interface AesKey { key: Buffer; iv: Buffer }

function aesKey(keyHex: string, ivHex: string): AesKey {
  return { key: Buffer.from(keyHex, 'hex'), iv: Buffer.from(ivHex, 'hex') };
}

/** Key used to encrypt requests (the bundle's current key). */
const CURRENT_KEY = aesKey(
  '4D40685668637B6E4D48472D44705223392F6F7C6D29407D4774577C435E5456',
  '2C4E287B6E2B7571223B4D385D797E44',
);
/** Previous key, still accepted by the bundle when decrypting responses. */
const PREVIOUS_KEY = aesKey(
  'F57E76482EE3DC3336495DEDEEF3962671B054FE353E815145E29C5689F72FEC',
  '2CBF4FC35C69B82362D393A4F0B9971A',
);
const DECRYPT_KEYS: readonly AesKey[] = [CURRENT_KEY, PREVIOUS_KEY];

const BASE_URL = 'https://iweb.itouchvision.com/portal/itouchvision/kmbd';

export interface ItvCouncilConfig {
  gss_code: string;
  clientId: number;
  councilId: number;
  /** Council-specific bin-type patterns prepended before the default ones. */
  extraTypePatterns?: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]>;
}

export function aesEncrypt(obj: unknown): string {
  const plaintext = JSON.stringify(obj);
  const cipher = createCipheriv('aes-256-cbc', CURRENT_KEY.key, CURRENT_KEY.iv);
  return Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]).toString('hex');
}

export function aesDecrypt(hexStr: string): unknown {
  const ciphertext = Buffer.from(hexStr, 'hex');
  let lastErr: unknown = null;
  for (const { key, iv } of DECRYPT_KEYS) {
    try {
      const decipher = createDecipheriv('aes-256-cbc', key, iv);
      return JSON.parse(
        Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8'),
      );
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('iTouchVision: could not decrypt response');
}

async function itvFetch(path: string, payload: unknown, strict = false): Promise<unknown | null> {
  const encrypted = aesEncrypt(payload);
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}/${path}`, {
      method: 'GET',
      headers: {
        'P_PARAMETER': encrypted,
        'Accept': 'application/json',
      },
    });
  } catch {
    if (strict) assertNotBlocked(null, null, 'iTouchVision');
    return null;
  }
  const text = await res.text().catch(() => '');
  if (strict) assertNotBlocked(res, text, 'iTouchVision');
  if (!res.ok) return null;
  if (!text || !/^[A-Fa-f0-9]+$/.test(text.trim())) return null;
  try {
    return aesDecrypt(text.trim());
  } catch {
    return null;
  }
}

// ── Bin type / colour helpers ────────────────────────────────────────────────

const DEFAULT_TYPE_PATTERNS: ReadonlyArray<readonly [RegExp, BinCollection['bin_type']]> = [
  [/recycl.*food|food.*recycl|recycling\s*[&and]+\s*food/i, 'recycling'],
  [/recycl/i, 'recycling'],
  [/food/i, 'food'],
  [/garden|green\s+waste|^green$/i, 'garden'],
  [/glass/i, 'glass'],
  [/clinical|medical/i, 'clinical'],
  [/general|residual|black|grey|wheelie|non.recycl|rubbish|refuse|purple/i, 'general'],
];

const HEX_COLOUR_MAP: Record<string, string> = {
  '#135700': 'green', '#05A100': 'green',
  '#387BF0': 'blue', '#054FB9': 'blue',
  '#703C00': 'brown', '#000000': 'black',
  '#808080': 'grey', '#FF0000': 'red',
  '#FFFF00': 'yellow', '#800080': 'purple', '#B307B3': 'purple',
  '#FFA500': 'orange', '#1A8C60': 'green', '#DEB740': 'brown',
  '#EB0E0E': 'red', '#0000FF': 'blue',
};

function inferBinType(text: string, extras: ItvCouncilConfig['extraTypePatterns'] = []): BinCollection['bin_type'] {
  for (const [re, t] of extras) if (re.test(text)) return t;
  for (const [re, t] of DEFAULT_TYPE_PATTERNS) if (re.test(text)) return t;
  return 'other';
}

function hexToColour(hex: string | undefined, fallbackText: string): string {
  if (hex) {
    const h = hex.trim().toUpperCase();
    if (HEX_COLOUR_MAP[h]) return HEX_COLOUR_MAP[h];
  }
  const t = fallbackText.toLowerCase();
  for (const colour of ['black', 'blue', 'green', 'brown', 'purple', 'red', 'yellow', 'grey', 'gray', 'orange']) {
    if (t.includes(colour)) return colour === 'gray' ? 'grey' : colour;
  }
  return 'unknown';
}

/** Parse "DD-MM-YYYY" → "YYYY-MM-DD" */
function parseItvDate(raw: string): string | null {
  const m = raw.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

// ── Public API ──────────────────────────────────────────────────────────────

interface ItvAddress { UPRN: number | string; FULL_ADDRESS: string }
interface ItvAddressResponse { ADDRESS?: ItvAddress[] }

interface ItvCollectionDay {
  binType: string;
  binColor?: string;
  collectionDay: string;
  followingDay?: string;
  description?: string | null;
}
interface ItvCollectionResponse { collectionDay?: ItvCollectionDay[] }

/**
 * Build the iTouchVision adapter implementation for one council.
 *
 * Returns a BinAdapter directly (the factory itself; no further wiring needed).
 */
export function itouchVisionAdapter(config: ItvCouncilConfig): {
  lookupAddresses: (postcode: string) => Promise<BinAddress[]>;
  getCollections: (address: BinAddress) => Promise<BinCollection[]>;
} {
  return {
    async lookupAddresses(postcode: string): Promise<BinAddress[]> {
      const canonical = postcode.trim().toUpperCase().replace(/\s+/g, ' ');
      const data = (await itvFetch('address', {
        P_POSTCODE: canonical,
        P_LANG_CODE: 'EN',
        P_CLIENT_ID: config.clientId,
        P_COUNCIL_ID: config.councilId,
      }, true)) as ItvAddressResponse | null;

      if (!data || !Array.isArray(data.ADDRESS)) return [];
      return data.ADDRESS.map(a => ({
        uprn: String(a.UPRN),
        display: a.FULL_ADDRESS,
        postcode: canonical,
      }));
    },

    async getCollections(address: BinAddress): Promise<BinCollection[]> {
      const data = (await itvFetch('collectionDay', {
        P_UPRN: Number(address.uprn),
        P_CLIENT_ID: config.clientId,
        P_COUNCIL_ID: config.councilId,
        P_LANG_CODE: 'EN',
      })) as ItvCollectionResponse | null;

      if (!data || !Array.isArray(data.collectionDay)) return [];

      const out: BinCollection[] = [];
      const seen = new Set<string>();

      for (const item of data.collectionDay) {
        const rawType = (item.binType ?? '').split(' (')[0].split(':')[0].trim();
        const bin_type = inferBinType(rawType, config.extraTypePatterns);
        const colour = hexToColour(item.binColor, rawType);

        const dates: string[] = [];
        const d1 = parseItvDate(item.collectionDay);
        if (d1) dates.push(d1);
        if (item.followingDay) {
          const d2 = parseItvDate(item.followingDay);
          if (d2) dates.push(d2);
        }

        let frequency: BinCollection['frequency'] = 'unknown';
        if (dates.length === 2) {
          const days = (new Date(dates[1]).getTime() - new Date(dates[0]).getTime()) / 86400000;
          if (days <= 8) frequency = 'weekly';
          else if (days <= 16) frequency = 'fortnightly';
          else if (days <= 35) frequency = 'monthly';
        }

        for (const date of dates) {
          const key = `${date}:${bin_type}`;
          if (seen.has(key)) continue;
          seen.add(key);
          out.push({
            bin_type,
            date,
            colour,
            frequency,
            notes: item.description ?? rawType,
          });
        }
      }
      return out;
    },
  };
}
