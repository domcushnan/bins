"""PR4 village lookup for Fylde only. See POWYS_MAP.md for attribution.
python3 public/fylde-villages.py ons.zip ud.zip src/lib/bins/fylde-villages.json
"""
import collections,csv,io,json,sys,zipfile
from pathlib import Path

areas={'E63015116':('E04005164','Freckleton'),'E63015125':('E04013477','Warton')}
candidates={}
with zipfile.ZipFile(sys.argv[1]) as z:
    with z.open('Data/multi_csv/ONSPD_NOV_2026_UK_PR.csv') as stream:
        for r in csv.DictReader(io.TextIOWrapper(stream,encoding='latin1')):
            pc=r['pcds']
            if not pc.startswith('PR4 ') or r['doterm'] or r['gridind']!='1' or r['usrtypind']!='0':continue
            area=areas.get(r['bua26cd'])
            if area and r['lad26cd']=='E07000119' and r['parncp26cd']==area[0]:
                candidates[pc.encode()]=area
counts=collections.Counter()
conflict=set()
with zipfile.ZipFile(sys.argv[2]) as z:
    for row in z.open('Data/ONSUD_E128_SEP_2026_NW.csv'):
        _,_,_,pc,_,_,authority,_,parish,_=row.split(b',',9)
        if pc not in candidates:continue
        if authority!=b'E07000119' or parish.decode()!=candidates[pc][0]:conflict.add(pc)
        counts[pc]+=1
out={v:[] for _,v in areas.values()}
for pc in sorted(candidates):
    if counts[pc]>=5 and pc not in conflict:
        out[candidates[pc][1]].append(pc.decode().replace(' ',''))
assert all(out.values())
print({town:len(units) for town,units in out.items()})
Path(sys.argv[3]).write_text(json.dumps(out,separators=(',',':'))+'\n')
