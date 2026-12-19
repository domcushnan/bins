"""Build a district-only postcode list for manual Chichester lookups.

Usage: python3 public/chichester-units.py onspd.zip onsud.zip src/lib/bins/chichester-suggestions.json src/lib/bins/chichester-manual.json
November 2026 ONSPD and September 2026 ONSUD. OGL v3, attribution in POWYS_MAP.md.
"""
import collections,csv,io,json,sys,zipfile
from pathlib import Path
_,postcodes,directory,homes,output=sys.argv
# Sampled postal districts and built-up areas. No assignments by prefix alone.
areas={'RH14':'E63020467','GU28':'E63020583','PO20':'E63021038'}
district='E07000225'
listed=json.loads(json.loads(Path(homes).read_text())['buildings'])
candidates=set()
with zipfile.ZipFile(postcodes) as z:
    for prefix,area in areas.items():
        file=z.open('Data/multi_csv/ONSPD_NOV_2026_UK_'+prefix[:2]+'.csv')
        for r in csv.DictReader(io.TextIOWrapper(file,encoding='latin1')):
            pc=r['pcds']
            if (pc.startswith(prefix+' ') and r['bua26cd']==area and r['lad26cd']==district
                and not r['doterm'] and r['gridind']=='1' and r['usrtypind']=='0'
                and pc not in listed and pc!='GU28 0BB'):
                candidates.add(pc)
counts=collections.Counter()
conflicts=set()
with zipfile.ZipFile(directory) as z:
    for row in z.open('Data/ONSUD_E128_SEP_2026_SE.csv'):
        _,_,_,unit,_,_,authority,_=row.split(b',',7)
        pc=unit.decode()
        if pc not in candidates:continue
        if authority.decode()!=district:conflicts.add(pc)
        counts[pc]+=1
units=sorted(pc.replace(' ','') for pc,n in counts.items() if n>=5 and pc not in conflicts)
print(len(units),collections.Counter(pc[:-3] for pc in units))
assert units
Path(output).write_text(json.dumps(units,separators=(',',':'))+'\n')
