import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect,it} from 'vitest';

it('checks a private Blackburn selection before reading dates and retains the previous file if it disappears',()=>{
  const dir=mkdtempSync(join(tmpdir(),'bins-test-'));
  const saved=()=>readFileSync(join(dir,'E06000008-BB18NW.bins.json'),'utf8');
  function run(args:string[],flags:Record<string,string>={}){
    return spawnSync(process.execPath,['--import','./test/household-source.mjs','--import','tsx',
      'scripts/sync-household.ts',...args],{
      env:{PATH:process.env.PATH,NODE_ENV:'development',BINS_LOCAL_LOOKUP:'1',BINS_STORE_DIR:dir,...flags},
      timeout:5000,input:'1\n',encoding:'utf8',
    });
  }
  try {
    expect(run(['select','BB18NW']).status).toBe(0);
    expect(run(['refresh']).stdout).toContain('"changed":true');
    expect(run(['refresh']).stdout).toContain('"changed":false');
    expect(run(['refresh'],{MOVE:'1'}).stdout).toContain('"added":1,"removed":1');
    const previous=saved();
    const missing=run(['refresh'],{GONE:'1'});
    expect(missing.status).toBe(1);
    expect(missing.stdout).not.toContain('view requested');
    expect(saved()).toEqual(previous);
  } finally {
    rmSync(dir,{recursive:true,force:true});
  }
},20000);
