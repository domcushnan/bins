"""Offline household labels for Buckinghamshire. No collection data.
© OpenStreetMap contributors, ODbL. See bucks-method.txt for terms and sources.
Python with osmium and shapely 2. Use the November ONSPD areas from scripts/bucks-areas.py.
"""
import argparse,collections,json,zipfile
from pathlib import Path
import shapely, osmium, re
from shapely.geometry import Polygon

p=argparse.ArgumentParser()
p.add_argument('archive',type=Path)
p.add_argument('boundary',type=Path)
p.add_argument('output',type=Path)
p.add_argument('pbf',type=Path)
p.add_argument('onsud',type=Path)
p.add_argument('areas',type=Path)
p.add_argument('--amersham',action='store_true',help='Only South HP6 and HP7 labels, without property references')
p.add_argument('--south',action='store_true',help='Selected South postal towns, without property references')
args=p.parse_args()
args.code='E06000060'
source=json.loads(args.boundary.read_text())
assert source['crs']['properties']['name']=='EPSG:27700' and len(source['features'])==1
feature=source['features'][0]
assert feature['properties']['LAD26CD']==args.code
border=shapely.geometry.shape(feature['geometry'])
shapely.prepare(border)
west,south,east,north=border.bounds
points=collections.defaultdict(set)
with zipfile.ZipFile(args.archive) as archive:
    for name in archive.namelist():
        if not name.lower().endswith('.csv'):continue
        with archive.open(name) as f:
            next(f)
            for line in f:
                key,x,y,lat,lon=line.split(b',')
                if not south<float(y)<north or not west<float(x)<east:continue
                if not shapely.contains_xy(border,float(x),float(y)):continue
                if not key.isdigit():raise ValueError('Invalid property reference')
                points[round(float(lat)*1000000),round(float(lon)*1000000)].add(int(key))
# Include shared coordinates as blockers when testing a footprint.
rows=[(y,x,str(ref)) for (y,x),ids in sorted(points.items()) for ref in sorted(ids)]
units=set(json.loads(args.areas.read_text())['south' if args.amersham or args.south else 'north'].split())
directory={}
pair_points={}
pair_units={'MK18 1FR','HP6 6HH','HP6 6SX'}
with zipfile.ZipFile(args.onsud) as archive:
 for row in archive.open('Data/ONSUD_E128_SEP_2026_SE.csv'):
  ref,x,y,pc,_,_,district,_=row.split(b',',7)
  if district==b'E06000060':
   postcode=' '.join(pc.decode().split())
   if postcode in pair_units and x.isdigit() and y.isdigit():
    pair_points[ref.decode()]=shapely.Point(int(x),int(y))
   if postcode.replace(' ','') in units:directory[ref.decode()]=postcode
def join(pbf,rows):
 points=shapely.points([(int(x)/1e6,int(y)/1e6) for y,x,_ in rows])
 tree=shapely.STRtree(points)
 matches=collections.defaultdict(list)
 for way in osmium.FileProcessor(str(pbf)).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.KeyFilter('addr:housenumber')):
  if way.tags.get('building') not in ('house','detached','semidetached_house','terrace','bungalow'):continue
  pc=way.tags.get('addr:postcode','').upper()
  n=way.tags.get('addr:housenumber','')
  street=way.tags.get('addr:street','')
  if (pc and not re.fullmatch('[A-Z]{1,2}[0-9]{1,2} [0-9][A-Z]{2}',pc)) or not re.fullmatch('[1-9][0-9]{0,3}',n) or not street:continue
  try:
   if not way.is_closed():continue
   poly=Polygon([(nd.lon,nd.lat) for nd in way.nodes])
  except Exception:continue
  if any(key in way.tags for key in ('addr:flats','addr:unit','shop','office','amenity','addr:housename')):continue
  if not re.fullmatch(r"[A-Za-z .’'-]{2,75}",street):continue
  if not poly.is_valid:continue
  ids=tree.query(poly,predicate='contains')
  if len(ids)!=1:continue
  ref=rows[ids[0]][2]
  # Never override a conflicting postcode. Fill an absent one only for
  # a district and area checked property reference.
  unit=pc or directory.get(ref)
  if unit:matches[unit].append((n,street,ref,bool(pc)))

 # Prefer explicit, uniquely labelled and located homes. A second,
 # postcode-less candidate with a similar label cannot displace one.
 explicit_labels={(n,s.casefold()) for group in matches.values() for n,s,_,present in group if present}
 explicit_numbers={(pc,n) for pc,group in matches.items() for n,_,_,present in group if present}
 for pc,group in matches.items():
  matches[pc]=[r for r in group if r[3] or
               ((r[0],r[1].casefold()) not in explicit_labels and (pc,r[0]) not in explicit_numbers)]
 keys=collections.Counter(key for group in matches.values() for _,_,key,_ in group)
 labels=collections.Counter((n,s.casefold()) for group in matches.values() for n,s,_,_ in group)
 out={}
 for pc,group in sorted(matches.items()):
  counts=collections.Counter(n for n,_,_,_ in group)
  eligible=[(n,s,key,explicit) for n,s,key,explicit in group if directory.get(key)==pc and
            counts[n]==1 and keys[key]==1 and labels[n,s.casefold()]==1]
  streets=collections.Counter(s.casefold() for _,s,_,_ in eligible)
  # Only the three separately reviewed pairs can use the shorter test.
  pair=False
  if pc in pair_units and not args.amersham and len(eligible)==2:
   (a,street,k,_),(b,other,j,_)=eligible
   pair=(street==other and abs(int(a)-int(b)) in (1,2) and k in pair_points and j in pair_points
         and pair_points[k].distance(pair_points[j])<=35)
  homes=[[n+' '+s,key] for n,s,key,explicit in sorted(eligible,key=lambda r:(r[1],int(r[0])))
         if explicit or pair or streets[s.casefold()]>=3]
  if homes:out[pc]=homes
 return out
out=join(args.pbf,rows)
assert len({ref for group in out.values() for _,ref in group})==sum(map(len,out.values()))
if args.amersham or args.south:
 districts=('HP6 ','HP7 ') if args.amersham else ('HP6 ', 'HP7 ', 'HP11 ', 'HP12 ', 'HP13 ', 'HP14 ', 'SL7 ')
 out={pc:[label for label,_ in rows] for pc,rows in out.items() if pc.startswith(districts)}
args.output.write_text(json.dumps(out,separators=(',',':')))
