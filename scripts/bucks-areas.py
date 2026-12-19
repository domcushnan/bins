"""Build optional standard kerbside area guidance, not household schedules.
Inputs from ONS Open Geography Portal: November 2026 ONSPD UK, September
2026 ONSUD GB, December 2019 LAD UK BFC layer 0 (EPSG:27700), four
districts E07000004, E07000005, E07000006, E07000007.
https://www.arcgis.com/home/item.html?id=9cb3c710143649499ff6acaca927d205
Usage: python build.py ONSPD.zip ONSUD.zip districts.json output.json
Requires shapely 2.0+. No council requests or identifier export.
"""
import collections,json,sys,zipfile,shapely
from shapely.geometry import shape
_,onspd,onsud,geo,output=sys.argv
areas={f['properties']['lad19cd']:shape(f['geometry']) for f in json.load(open(geo))['features']}
assert set(areas)=={'E07000004','E07000005','E07000006','E07000007'}
north=areas.pop('E07000004').buffer(-100)
south=shapely.union_all(list(areas.values())).buffer(-100)
assert not north.intersects(south)
shapely.prepare(north)
shapely.prepare(south)
def region(x,y):
 try:x,y=float(x),float(y)
 except ValueError:return None
 if shapely.contains_xy(north,x,y):return 'north'
 if shapely.contains_xy(south,x,y):return 'south'
 return None
district=b'E06000060'
active={}
with zipfile.ZipFile(onspd) as z:
 for name in z.namelist():
  if not name.startswith('Data/multi_csv/') or not name.endswith('.csv'):continue
  for line in z.open(name):
   if district not in line:continue
   _,_,pc,_,end,_,_,code,_,_,kind,x,y,quality,_=line.replace(b'"',b'').split(b',',14)
   if code==district and not end and kind==b'0':
    active[pc]=region(x,y) if quality==b'1' else None
print('postcode centres',collections.Counter(active.values()),flush=True)
seen=set()
with zipfile.ZipFile(onsud) as z:
 for name in z.namelist():
  if not name.startswith('Data/ONSUD_') or not name.endswith('.csv'):continue
  for line in z.open(name):
   _,x,y,pc,_,_,code,_=line.split(b',',7)
   if active.get(pc):
    seen.add(pc)
    if code!=district or region(x,y)!=active[pc]:active[pc]=None
out={'north':[],'south':[]}
for pc in sorted(seen):
 if active[pc]:out[active[pc]].append(pc.decode().replace(' ',''))
print('included',[(k,len(v)) for k,v in out.items()],'omitted',len(active)-sum(map(len,out.values())))
print([(p,active.get(p.encode()),p.encode() in seen) for p in ['HP19 9RU','HP22 5PQ','MK18 2GP','HP11 2SR','HP13 7LF']])
print('border examples',[p.decode() for p in sorted(active) if not active[p]][:5])
assert all(len(v)>1000 for v in out.values())
json.dump({k:' '.join(v) for k,v in out.items()},open(output,'w'))
