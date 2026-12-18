# https://download.geofabrik.de/europe/united-kingdom/england/shropshire.html (E06000051)
# https://download.geofabrik.de/europe/united-kingdom/england/suffolk.html (E07000202)
# Open building lookup, selected districts. Python 3, osmium, Shapely 2.
# © OpenStreetMap contributors https://www.openstreetmap.org/copyright
# Contains OS data © Crown copyright and database right 2026.
# Source: Office for National Statistics licensed under the Open Government Licence v.3.0
# Database and derivation method under https://opendatacommons.org/licenses/odbl/1-0/
# Inputs used, 18 December 2026:
# https://download.geofabrik.de/europe/united-kingdom/england/derbyshire.html (E07000033)
# https://download.geofabrik.de/europe/united-kingdom/england/south-yorkshire.html (E08000039)
# https://download.geofabrik.de/europe/united-kingdom/england/staffordshire.html (E07000193)
# https://download.geofabrik.de/europe/united-kingdom/england/durham.html (E06000004)
# https://download.geofabrik.de/europe/united-kingdom/england/warwickshire.html (E07000219, E07000221)
# https://download.geofabrik.de/europe/united-kingdom/england/berkshire.html (E06000037)
# https://download.geofabrik.de/europe/united-kingdom/england/tyne-and-wear.html (E08000023)
# https://download.geofabrik.de/europe/united-kingdom/england/leicestershire.html (E07000134)
# https://download.geofabrik.de/europe/united-kingdom/england/west-midlands.html (E08000025, E08000028)
# https://download.geofabrik.de/europe/united-kingdom/england/devon.html (E07000040, E07000041, E07000047)
# https://download.geofabrik.de/europe/united-kingdom/england/lincolnshire.html (E07000139, E07000140)
# https://download.geofabrik.de/europe/united-kingdom/england/lancashire.html (E06000009)
# https://download.geofabrik.de/europe/united-kingdom/scotland.html (S12000036, S12000011, S12000028, S12000006, S12000010)
# https://download.geofabrik.de/europe/united-kingdom/england/east-yorkshire-with-hull.html (E06000010)
# https://download.geofabrik.de/europe/united-kingdom/england/west-yorkshire.html (E08000034)
# https://download.geofabrik.de/europe/united-kingdom/england/somerset.html (E06000024)
# https://download.geofabrik.de/europe/united-kingdom/england/east-sussex.html (E06000043, E07000064, E07000065)
# https://download.geofabrik.de/europe/united-kingdom/england/dorset.html (E06000059)
# https://download.geofabrik.de/europe/united-kingdom/england/gloucestershire.html (E06000025)
# https://download.geofabrik.de/europe/united-kingdom/england/northumberland.html (E06000057)
# https://download.geofabrik.de/europe/united-kingdom/england/norfolk.html (E07000143)
# https://download.geofabrik.de/europe/united-kingdom/england/leicestershire.html (E07000131, E07000135)
# https://download.geofabrik.de/europe/united-kingdom/england/hampshire.html (E07000088, E07000089)
# https://download.geofabrik.de/europe/united-kingdom/england/cheshire.html (E06000007)
# https://download.geofabrik.de/europe/united-kingdom/england/lincolnshire.html (E07000136)
# https://download.geofabrik.de/europe/united-kingdom/england/greater-london.html (E09000030, E09000033, E09000013)
# https://download.geofabrik.de/europe/united-kingdom/scotland.html (S12000008, S12000030, S12000047)
# https://download.geofabrik.de/europe/united-kingdom/england/essex.html (E07000069)
# https://download.geofabrik.de/europe/united-kingdom/wales.html (W06000018, W06000023, W06000013, W06000004, W06000024)
# https://download.geofabrik.de/europe/united-kingdom/england/lancashire.html (E06000008, E07000122, E07000121, E07000125)
# https://download.geofabrik.de/europe/united-kingdom/england/surrey.html (E07000214, E07000216, E07000217)
# https://download.geofabrik.de/europe/united-kingdom/england/west-sussex.html (E07000228)
# https://download.geofabrik.de/europe/united-kingdom/england/tyne-and-wear.html (E08000021, E08000024, E08000037)
# https://download.geofabrik.de/europe/united-kingdom/england/greater-manchester.html (E08000010)
# https://download.geofabrik.de/europe/united-kingdom/england/kent.html (E07000106, E07000107, E07000113, E07000115)
# https://download.geofabrik.de/europe/united-kingdom/england/nottinghamshire.html (E06000018, E07000171)
# https://osdatahub.os.uk/downloads/open/OpenUPRN (December 2026 CSV zip)
# https://geoportal.statistics.gov.uk/datasets/3030fda24bc34e3080d326db2942feaf
# ONS May 2026 BFC single district GeoJSON, EPSG:27700.
# Usage: python numbered-buildings.py uprn.zip boundary.geojson out.json lancashire.osm.pbf
"""Build a property map from OS Open UPRN CSV and ONS May 2026 BFC (EPSG:27700)."""
import argparse,collections,json,zipfile
from pathlib import Path
import shapely, osmium, re
from shapely.geometry import Polygon

p=argparse.ArgumentParser()
p.add_argument('archive',type=Path)
p.add_argument('boundary',type=Path)
p.add_argument('output',type=Path)
p.add_argument('pbf',type=Path)
p.add_argument('--code',choices=['E06000051','E06000008','E07000202','E07000033','E09000030','E07000122','E08000039','S12000036','E07000219','E07000193','E06000004','E06000043','E07000221','E06000037','W06000024','E07000171','W06000004','E09000013','E08000023', 'E07000134', 'E08000025', 'E08000028', 'E07000040', 'E07000041', 'E07000047', 'E07000139', 'E07000140', 'E06000009', 'S12000011', 'S12000028', 'S12000006', 'S12000010', 'E06000010', 'E08000034', 'E06000024', 'E07000064', 'E07000065', 'E06000059', 'E06000025','W06000023','W06000013','S12000047','E06000057','E07000143','E07000135','E07000131','E07000088','E07000089','E06000007','E07000136','E09000033','S12000008','S12000030','E07000069','E08000037','W06000018','E07000121','E07000216','E07000214','E07000217','E07000228','E06000018','E08000021','E07000125','E08000010','E07000115','E07000106','E07000107','E07000113','E08000024'],default='E07000121')
args=p.parse_args()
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
rows=[(y,x,str(next(iter(ids)))) for (y,x),ids in sorted(points.items()) if len(ids)==1]
def join(pbf,rows):
 points=shapely.points([(int(x)/1e6,int(y)/1e6) for y,x,_ in rows])
 tree=shapely.STRtree(points)
 matches=collections.defaultdict(list)
 for way in osmium.FileProcessor(str(pbf)).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.KeyFilter('addr:housenumber')):
  if way.tags.get('building') not in ('house','detached','semidetached_house','terrace','bungalow'):continue
  pc=way.tags.get('addr:postcode','').upper()
  n=way.tags.get('addr:housenumber','')
  street=way.tags.get('addr:street','')
  if not re.fullmatch('[A-Z]{1,2}[0-9]{1,2} [0-9][A-Z]{2}',pc) or not re.fullmatch('[0-9]{1,4}',n) or not street:continue
  try:
   if not way.is_closed():continue
   poly=Polygon([(nd.lon,nd.lat) for nd in way.nodes])
  except Exception:continue
  if any(key in way.tags for key in ('addr:flats','addr:unit','shop','office','amenity','addr:housename')):continue
  if not re.fullmatch(r"[A-Za-z .’'-]{2,75}",street):continue
  if not poly.is_valid:continue
  ids=tree.query(poly,predicate='contains')
  if len(ids)==1:matches[pc].append((n,street,rows[ids[0]][2]))

 keys=collections.Counter(key for group in matches.values() for _,_,key in group)
 out={}
 for pc,group in sorted(matches.items()):
  counts=collections.Counter(n for n,_,_ in group)
  addresses=[(n,street,key) for n,street,key in group if counts[n]==1 and keys[key]==1]
  if addresses:out[pc]=sorted(addresses,key=lambda row:(row[1],int(row[0])))
 return out
result=join(args.pbf,rows)
if args.code=='E07000202':
    # Only whole streets independently checked against one council round.
    rounds={result[p][0][1]:day for p,day in [('IP1 5BT',2),('IP2 0TN',5),('IP2 9NF',5),('IP3 9UN',4),('IP3 8RQ',4)]}
    data={p:[rounds[a[0][1]],[n+' '+s for n,s,k in a]] for p,a in result.items()
          if {s for n,s,k in a}=={a[0][1]} and a[0][1] in rounds}
    args.output.write_text(json.dumps({'streets':json.dumps(data,separators=(',',':'))})+'\n')
    raise SystemExit
if args.code=='E07000219':
    result={k:v for k,v in result.items() if k.startswith(('CV10 ','CV11 ')) or k in ('CV12 0JP','CV12 0JR','CV12 0JW','CV12 0NG')}
if args.code in ('E06000051','E06000008','E08000039','S12000036','E07000219','E06000043','E06000018','E08000021'):
    result={k:[n+' '+s for n,s,_ in v] for k,v in result.items()}
args.output.write_text(json.dumps({'buildings':json.dumps(result,separators=(',',':'))})+'\n')
