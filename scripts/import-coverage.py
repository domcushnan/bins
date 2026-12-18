"""Import only names, GSS codes and result categories from the browser audit."""
import csv
import datetime
import json
from pathlib import Path
import sys

statuses = {
    'Partial services': 'partial',
    'Live browser and dated source checked': 'verified',
    'Estimate or mixed dates': 'estimates',
    'Live browser, source provenance pending': 'pending',
    'Calendar choice without property mapping': 'calendar',
    'Unresolved': 'unresolved',
}
root = Path(__file__).resolve().parents[1] / 'src/lib/bins'
with open(sys.argv[1], encoding='utf-8-sig') as f:
    rows = list(csv.DictReader(f))
results = {r['gss']:dict(name=r['council'], result=statuses[r['route_state']]) for r in rows}
if len(results)!=len(rows) or set(results)!=set(json.loads((root/'council-pages.json').read_text())):
    raise ValueError('Review new, missing or duplicate collection authorities before importing')
date = datetime.date.fromisoformat(sys.argv[2])
(root/'coverage.json').write_text(json.dumps(dict(asOf=str(date),areas=results),ensure_ascii=False,indent=2)+'\n')
