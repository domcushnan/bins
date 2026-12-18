/** One selected property or an existing small saved group. No postcode loop or ID discovery. */
import { readFile, writeFile, mkdir, rename, rm, open } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { createInterface } from 'node:readline/promises';
import { wiganPicker, northSomersetPicker } from '../src/lib/bins/adapters/postcode-calendar';
import { wolvesCalendarAdapter } from '../src/lib/bins/adapters/wolverhampton-calendar';
import { eastStaffsPicker } from '../src/lib/bins/adapters/east-staffs-picker';
import { southGloucestershireAdapter } from '../src/lib/bins/adapters/south-gloucestershire';
import { shropshireAdapter } from '../src/lib/bins/adapters/shropshire';
import { newryMourneDownAdapter, GSS_CODE as NEWRY } from '../src/lib/bins/adapters/newry-mourne-down';
import { blackburnAdapter, BLACKBURN_GSS_CODE } from '../src/lib/bins/adapters/blackburn';
import { checkedHousehold, privateOnly } from './private-household';
import { blackpoolAdapter } from '../src/lib/bins/adapters/blackpool';
import { rotherAdapter } from '../src/lib/bins/adapters/rother';
import { northKestevenAdapter } from '../src/lib/bins/adapters/north-kesteven';
import { powysAdapter } from '../src/lib/bins/adapters/powys';
import { southTynesideAdapter } from '../src/lib/bins/adapters/south-tyneside';
import { southamptonAdapter } from '../src/lib/bins/adapters/southampton';
import { tonbridgeMallingAdapter } from '../src/lib/bins/adapters/tonbridge-malling';
import { lookupPostcode } from '../src/lib/bins/postcodes';
import { snapshot, updateProperty, validStoredId, type Snapshot } from '../src/lib/bins/snapshot';
import { localLookup } from '../src/lib/bins/local';
import type { BinAdapter } from '../src/lib/bins/adapters/base';

const adapters: Record<string,BinAdapter> = { [NEWRY]:newryMourneDownAdapter, [BLACKBURN_GSS_CODE]:blackburnAdapter, W06000023:powysAdapter, E06000045:southamptonAdapter,
  E06000025:southGloucestershireAdapter, E06000051:shropshireAdapter, E08000010:wiganPicker, E06000024:northSomersetPicker, E08000031:wolvesCalendarAdapter, E07000193:eastStaffsPicker,
  E06000009:blackpoolAdapter, E07000064:rotherAdapter, E07000139:northKestevenAdapter,
  E08000023:southTynesideAdapter, E07000115:tonbridgeMallingAdapter };
const root = resolve(process.env.BINS_STORE_DIR || join(homedir(),'.bins-private'));
const file = (code:string,postcode:string) => join(root,code + '-' + postcode.replace(' ','') + '.bins.json');
const profile = join(root,'selected.json');
async function save(path:string, data:unknown) {
  const tmp = path + '.' + process.pid + '.tmp';
  await writeFile(tmp, JSON.stringify(data,null,2),{mode:0o600,flag:'wx'});
  await rename(tmp,path);
}
async function read(path:string) {
  try { return JSON.parse(await readFile(path,'utf8')); }
  catch(err) {
    if ((err as NodeJS.ErrnoException).code==='ENOENT') return null;
    throw err;
  }
}
async function select(raw: string) {
  const match = await lookupPostcode(raw);
  if (match.status!=='found') throw new Error('Unknown postcode');
  const {postcode,gss_code,council_name}=match.match;
  const adapter=adapters[gss_code];
  if (!adapter) throw new Error('Unsupported worker council');
  const choices=await adapter.lookupAddresses(postcode);
  if (gss_code==='E08000023' && !choices.some(a=>a.uprn)) throw new Error('No property options');
  if (!choices.length) throw new Error('No addresses');
  const rl=createInterface({ input:process.stdin, output:process.stdout });
  try {
    choices.forEach((x,i)=>console.log(i+1,x.display));
    const index=Number(await rl.question('Which property number from this list? '));
    const item=choices[index-1];
    if (!item || item.postcode.replace(/\s/g,'')!==postcode.replace(/\s/g,'')) throw new Error('Invalid selection');
    await save(profile,{gss_code,postcode,council:council_name,uprn:item.uprn,display:item.display});
  } finally { rl.close(); }
}

async function run() {
  if (!localLookup()) throw new Error('Local mode required');
  const cmd=process.argv[2];
  if (!['select','refresh','refresh-saved','publish'].includes(cmd)) {
    console.error('Use select POSTCODE, refresh, refresh-saved or publish');process.exitCode=1;return;
  }
  await mkdir(root,{recursive:true,mode:0o700});
  const lock=join(root,'worker.lock');
  const fd=await open(lock,'wx',0o600);
  try {
    if (cmd==='select') {
      await select(process.argv.slice(3).join(' '));
      console.log('Selection saved. Run refresh to check the collection dates.');
      return;
    }
    const selected=await read(profile);
    if (!selected || !adapters[selected.gss_code] || !validStoredId(selected.gss_code,selected.uprn) ||
      !/^[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}$/.test(selected.postcode)) throw new Error('Invalid selection');
    const {postcode,gss_code,council,uprn,display}=selected;
    const path=file(gss_code,postcode);
    const existing=await read(path);
    const old:Snapshot|null=existing===null?null:snapshot.parse(existing);
    if (old && (old.gss_code!==gss_code || old.postcode!==postcode)) throw new Error('Mismatched file');
    if (cmd==='refresh-saved') {
      // Only revisit previously obtained council options at this one postcode.
      // Avoid repeated lookups if launchd catches up after sleep.
      if (!old || gss_code!=='W06000023' || old.properties.length>10) throw new Error('Invalid saved group');
      const due=old.properties.filter(p=>Date.now()-Date.parse(p.checked)>=20*3600000);
      console.log(JSON.stringify({gss_code,scheduled:old.properties.length,due:due.length}));
      for (const [i,item] of due.entries()) {
        if (i) await new Promise(resolve=>setTimeout(resolve,10000));
        const address={postcode,uprn:item.uprn,display:item.display};
        const events=await powysAdapter.getCollections(address);
        const {row,changed,added,removed}=updateProperty(item,address,events,new Date());
        old.properties=old.properties.map(p=>p.uprn===row.uprn?row:p);
        await save(path,snapshot.parse(old));
        console.log(JSON.stringify({gss_code,checked:row.checked,changed,added,removed,events:row.collections.length}));
      }
      return;
    }
    if (cmd==='publish') {
      if (privateOnly.has(gss_code) || !old || process.env.BINS_APPROVED_PUBLISH!==gss_code) throw new Error('Publishing disabled');
      const { binsDb }=await import('../src/lib/bins/db');
      const verified_at=old.properties.map(p=>p.checked).sort().at(-1);
      const {error}=await binsDb.from('bin_verified_snapshots').upsert({gss_code,postcode,payload:old,verified_at},
        {onConflict:'gss_code,postcode'});
      if (error) throw new Error('Publish failed');
      console.log(JSON.stringify({gss_code,published:true}));return;
    }
    const previous=old?.properties.find(p=>p.uprn===uprn);
    const choice={postcode,uprn,display};
    const dates=privateOnly.has(gss_code) && gss_code!==NEWRY
      ? await checkedHousehold(adapters[gss_code],choice)
      : await adapters[gss_code].getCollections(choice);
    const { row, changed, added, removed }=updateProperty(previous,{uprn,display},dates,new Date());
    const properties=[...(old?.properties.filter(p=>p.uprn!==uprn) ?? []),row];
    await save(path,snapshot.parse({version:1,gss_code,postcode,council,properties}));
    console.log(JSON.stringify({gss_code,checked:row.checked,changed,added,removed,events:row.collections.length}));
  } finally { await fd.close();await rm(lock,{force:true}); }
}
run().catch((err:unknown)=>{
  console.error(JSON.stringify({ok:false,error:err instanceof Error ? err.name : 'Error',
    message:'Check selection, browser availability and worker configuration. Previous snapshot retained.'}));
  process.exitCode=1;
});
