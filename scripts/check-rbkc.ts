// Run offline with Node 24: node --import tsx scripts/check-rbkc.ts /path/to/guide.pdf
// The PDF and open building directory stay local. Only print aggregate checks.
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {parseGuide} from '../src/lib/bins/adapters/rbkc-guide';
import {gardenOptions} from '../src/lib/bins/adapters/rbkc-garden';
import squares from '../public/rbkc-squares.json';
import source from '../src/lib/bins/rbkc-buildings.json';

async function check(){
  const routes=new Map(await parseGuide(new Uint8Array(await readFile(process.argv[2]))));
  assert.equal(routes.size,998,'Unreviewed calendar edition');
  const roads=new Set<string>();
  let homes=0,postcodes=0;
  const today=new Date('2026-12-18T12:00Z');
  for(const pc of Object.keys({...JSON.parse(source.buildings),...squares})){
    const options=gardenOptions(pc,today);
    const rows=options.filter(o=>o.address.uprn.startsWith('kc27-home-'));
    if(rows.length)postcodes++;
    assert.equal(new Set(rows.map(o=>o.address.display)).size,rows.length);
    for(const row of rows){
      const label=row.address.display.split(',')[0];
      const street=label.slice(label.indexOf(' ')+1);
      const area=routes.get(street);
      assert(area,'Missing street');
      assert(row.collections.every(c=>c.bin_type==='garden' && c.notes?.startsWith(area+' · ')));
      assert.equal(row.collections.length,area==='North'?7:8);
      roads.add(street);
      homes++;
    }
  }
  const counts={roads:roads.size,homes,postcodes};
  assert.deepEqual(counts,{roads:47,homes:937,postcodes:118});
  console.log(counts);
}
check().catch(()=>{console.error('Garden guide check failed. Review the edition, streets and dates.');process.exitCode=1;});
