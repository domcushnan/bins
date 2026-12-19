"""Build Havant postcode suggestions with Python 3 and osmium.
From the Bins root run python3 public/havant-areas.py onspd.zip onsud.zip uprn.zip hampshire.osm.pbf
Inputs: November 2026 ONSPD, September 2026 ONSUD, December 2026 OS Open UPRN,
Geofabrik Hampshire 18 December 2026 https://download.geofabrik.de/europe/united-kingdom/england/hampshire.html
© OpenStreetMap contributors, https://www.openstreetmap.org/copyright
Database and derivation under https://opendatacommons.org/licenses/odbl/1-0/
Contains OS and National Statistics data © Crown copyright and database right 2026.
Source: Office for National Statistics licensed under the Open Government Licence v.3.0
Contains Royal Mail data © Royal Mail copyright and Database right 2026.
Contains GeoPlace data © Local Government Information House Limited copyright and database right 2026.
See https://www.havant.gov.uk/media/12146/download?inline for area map.
A suggestion only. No household rounds, food service or collection dates are inferred.
"""
import collections,csv,io,json,math,osmium,sys,zipfile
from pathlib import Path

_,onspd,onsud,uprn,hampshire=sys.argv
with zipfile.ZipFile(onspd) as archive:
    stream=archive.open('Data/multi_csv/ONSPD_NOV_2026_UK_PO.csv')
    pc={r['pcds']:[float(r['lat']),float(r['long'])]
        for r in csv.DictReader(io.TextIOWrapper(stream,encoding='utf-8-sig'))
        if not r['doterm'] and r['lad26cd']=='E07000090' and r['usrtypind']=='0'
        and r['gridind']=='1' and r['pcds'][:-2] in ['PO7 8','PO9 1','PO9 3','PO9 4']}

# Discard whole units with conflicting authorities or absent references.
refs={}
invalid=set()
with zipfile.ZipFile(onsud) as z:
 for raw in z.open('Data/ONSUD_E128_SEP_2026_SE.csv'):
  if b',PO' not in raw:continue
  key,_,_,postcode,_,_,lad,_=raw.split(b',',7)
  name=postcode.decode().strip()
  if name not in pc:continue
  if lad!=b'E07000090':invalid.add(name)
  refs[key]=name
print(len(refs),len(invalid),flush=True)
pts=collections.defaultdict(list)
with zipfile.ZipFile(uprn) as z:
 for f in z.namelist():
  if not f.lower().endswith('.csv'):continue
  for row in z.open(f):
   key=row.split(b',',1)[0]
   if key in refs:
    *_,y,x=row.split(b',')
    pts[refs.pop(key)].append([float(y),float(x)])
invalid.update(refs.values())
ok={k:[v,*pts[k]] for k,v in pc.items() if k not in invalid and len(pts[k])>=5}
print('eligible',len(ok),'missing',len(refs),'excluded',len(invalid),flush=True)

lines=[]
class Main(osmium.SimpleHandler):
 def way(self,w):
  if w.tags.get('ref')=='A3(M)' and w.tags.get('highway')=='motorway':
   lines.append([(n.lon,n.lat) for n in w.nodes])
Main().apply_file(hampshire,locations=True)

segments=[(a,b,c,d) for line in lines for (a,b),(c,d) in zip(line,line[1:])]
def side(y,x):
    if not 50.846<=y<=50.89 or not -1.04<=x<=-0.97:return None
    cut=[a+(c-a)*(y-b)/(d-b) for a,b,c,d in segments if min(b,d)<=y<max(b,d)]
    if not cut:return None
    return 'North' if x<min(cut) else 'South' if x>max(cut) else None

def distance(y,x):
    closest=math.inf
    for a,b,c,d in segments:
        if min(b,d)>y+.006 or max(b,d)<y-.006:continue
        u,v=(c-a)*70000,(d-b)*111200
        dx,dy=(x-a)*70000,(y-b)*111200
        t=max(0,min(1,(dx*u+dy*v)/(u*u+v*v or 1)))
        closest=min(closest,math.hypot(dx-u*t,dy-v*t))
    return closest

def additions(ok):
    result={}
    for pc,points in sorted(ok.items()):
        y,x=points[0]
        if x < -1.023 or x > (-1.005 if y<50.875 else -.994):continue
        area=side(y,x)
        if area and distance(y,x)>=450 and all(side(*p)==area and distance(*p)>=350 for p in points[1:]):
            result[pc]=[area,y,x]
    return result

result=additions(ok)
if not result:
    raise ValueError('Check directory editions and the motorway extract')
Path('public/havant-areas.json').write_text(json.dumps(result,separators=(',',':'))+'\n')
