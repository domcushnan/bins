import { binsDb } from './db';
import { snapshot } from './snapshot';
import { localLookup } from './local';
import { normalisePostcode } from './parsing';

export async function readSnapshot(code:string, raw:string) {
  const compact = normalisePostcode(raw).replace(/\s/g,'');
  const postcode = compact.slice(0,-3) + ' ' + compact.slice(-3);
  if (!/^[ENSW]\d{8}$/.test(code) || !/^[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}$/.test(postcode)) return null;
  let body: unknown;
  if (localLookup() && process.env.BINS_STORE_DIR) {
    const { readFile } = await import('node:fs/promises');
    const { join } = await import('node:path');
    try {
      body = JSON.parse(await readFile(join(process.env.BINS_STORE_DIR, code + '-' + postcode.replace(' ','') + '.bins.json'),'utf8'));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code==='ENOENT') return null;
      throw err;
    }
  } else {
    const { data, error } = await binsDb.from('bin_verified_snapshots').select('payload')
      .eq('gss_code',code).eq('postcode',postcode).maybeSingle();
    if (error) throw new Error('Stored schedule read failed');
    if (!data) return null;
    body = data.payload;
  }
  const s = snapshot.parse(body);
  if (s.postcode !== postcode || s.gss_code !== code) throw new Error('Invalid snapshot mapping');
  return s;
}
