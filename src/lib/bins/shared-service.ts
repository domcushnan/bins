import type { BinAdapter } from './adapters/base';
import type { BinAddress, BinCollection } from './types';

// New members of existing joint services without their own DB row. Never
// override a council's explicit inactive status. No persistent writes.
export function jointService(code: string, row: unknown) {
  return row === null && ['E07000199', 'E07000144', 'E07000149', 'E07000234', 'E07000235', 'E07000236', 'E07000237'].includes(code);
}

// Coalesce concurrent callers on one warm instance. Evict failures immediately.
function memo<T>(ttl: number) {
  const cache = new Map<string, {until:number, result:Promise<T[]>}>();
  return async (key:string, read:()=>Promise<T[]>) => {
    const hit = cache.get(key);
    if (hit && hit.until > Date.now()) return {rows:await hit.result, until:hit.until};
    cache.delete(key);
    if (cache.size >= 128) cache.delete(cache.keys().next().value!);
    const result = read();
    const until = Date.now()+ttl;
    cache.set(key, {until, result});
    let rows:T[] = [];
    try {
      rows = await result;
      return {rows,until};
    } finally {
      if (!rows.length && cache.get(key)?.result === result) cache.delete(key);
    }
  };
}

const addresses = memo<BinAddress>(3600000);
const dates = memo<BinCollection>(3600000);
export async function jointAddresses(adapter:BinAdapter, code:string, postcode:string) {
  return (await addresses(code+'/'+postcode,()=>adapter.lookupAddresses(postcode))).rows;
}

export async function jointSchedule(adapter:BinAdapter, code:string, postcode:string, uprn:string) {
  const options = await jointAddresses(adapter,code,postcode);
  const selected = options.find(a=>a.uprn===uprn && a.postcode===postcode);
  if (!selected) return null;
  const {rows:collections,until} = await dates(code+'/'+postcode+'/'+uprn,()=>adapter.getCollections(selected));
  return {address:selected.display,collections,cached_at:new Date(until-3600000).toISOString(),
    expires_at:new Date(until).toISOString()};
}
