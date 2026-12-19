# From repository root with osmium and shapely 2 installed, run python public/postcode-buildings.py uprn.zip regional-pbf-directory
import json,sys,osmium,collections,math,shapely,re,base64,struct,zipfile,hashlib
from pathlib import Path
base=Path('src/lib/bins').resolve()
groups={
  "wales": [
    "W06000023",
    "W06000004",
    "W06000024",
    "W06000013"
  ],
  "lincolnshire": [
    "E07000139",
    "E07000140"
  ],
  "lancashire": [
    "E06000009"
  ],
  "scotland": [
    "S12000011",
    "S12000028",
    "S12000006",
    "S12000010",
    "S12000047"
  ],
  "east-sussex": [
    "E07000064",
    "E07000065"
  ],
  "derbyshire": [
    "E07000033"
  ],
  "devon": [
    "E07000040",
    "E07000041",
    "E07000047"
  ],
  "somerset": [
    "E06000024"
  ],
  "west-yorkshire": [
    "E08000034"
  ],
  "tyne-and-wear": [
    "E08000023"
  ],
  "leicestershire": [
    "E07000134"
  ],
  "east-yorkshire-with-hull": [
    "E06000010"
  ],
  "dorset": [
    "E06000059"
  ],
  "gloucestershire": [
    "E06000025"
  ],
  "west-midlands": [
    "E08000025",
    "E08000028"
  ],
  "berkshire": [
    "E06000037"
  ],
  "warwickshire": [
    "E07000221"
  ],
  "cheshire": [
    "E06000007"
  ],
  "greater-london": [
    "E09000013"
  ]
}
def sources(key):return dict(re.findall(r"(\w{9}):\(\)=>import\('\./([^']+\.json)'",(base/'powys-map.ts').read_text().split('const '+key+'={')[1].split('};')[0]))
def load(g):
 data=json.load(open(base/'map-postcodes'/(g+'.json')))
 raw=json.load(open(base/sources('layers')[g]))['points']
 assert hashlib.sha256(raw.encode()).hexdigest()==data['sha256']
 codes=['']+data['codes'].split(',')
 for row,(code,) in zip(raw.split(';'),struct.iter_unpack('<H',base64.b64decode(data['index']))):
  y,x,i=row.split(',')
  yield i,int(x)/1e6,int(y)/1e6,codes[code]
def cell(x,y):return (math.floor(x*200),math.floor(y*200))
def clip():
 cells=collections.defaultdict(set)
 for area,gs in groups.items():
  for g in gs:
   for _,x,y,_ in load(g):
    a,b=cell(x,y)
    cells[a,b].add(area)
 expanded=collections.defaultdict(set)
 for (a,b),v in cells.items():
  for dx in [-1,0,1]:
   for dy in [-1,0,1]:expanded[a+dx,b+dy].update(v)
 out={k:open(k+'.csv','wb') for k in groups}
 with zipfile.ZipFile(archive) as z:
  with z.open(next(n for n in z.namelist() if n.endswith('.csv'))) as f:
   next(f)
   for row in f:
    k,_,_,y,x=row.split(b',')
    for region in expanded.get(cell(float(x),float(y)),()):out[region].write(row)
 for f in out.values():f.close()

def collect(area):
 file=str(folder/(area+'.osm.pbf'))
 print(area,'start',flush=True)
 boxes=set()
 for g in groups[area]:
  for _,x,y,_ in load(g):boxes.add(cell(x,y))
 avoid={'addr:flats','addr:unit','addr:housename','shop','amenity','tourism','office','building:flats','building:units','industrial','healthcare','craft','brand','disused:shop'}
 kinds={'house','detached','semidetached_house','terrace','bungalow','residential','yes'}
 def label(t):
  if any(k in t for k in avoid) or t.get('addr:postcode'):return
  n,street=t.get('addr:housenumber',''),t.get('addr:street','').strip()
  if not re.fullmatch('[1-9][0-9]{0,3}',n) or not 2<=len(street)<=72 or not all(c.isalpha() or c in " .’'-" for c in street):return
  return n,street
 nodes=[]
 for node in osmium.FileProcessor(file,osmium.osm.NODE).with_filter(osmium.filter.KeyFilter('addr:housenumber','addr:street','addr:postcode',*avoid)):
  x,y=node.location.lon,node.location.lat
  if cell(x,y) in boxes:nodes.append((x,y,label(node.tags)))
 tree=shapely.STRtree(shapely.points([(x,y) for x,y,_ in nodes]))
 print(area,'nodes',len(nodes),flush=True)
 with open(area+'.geo','w') as out:
  for way in osmium.FileProcessor(file).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.KeyFilter('building')):
   if not way.is_closed() or way.tags['building'] not in kinds or way.tags.get('addr:postcode'):continue
   if cell(way.nodes[0].lon,way.nodes[0].lat) not in boxes:continue
   t=way.tags
   if any(k in t for k in avoid):continue
   poly=shapely.geometry.Polygon([(v.lon,v.lat) for v in way.nodes])
   if not poly.is_valid:continue
   near=tree.query(poly,predicate='intersects')
   desc=label(t)
   if len(near)>1:continue
   if len(near):
    candidate=nodes[near[0]][2]
    if not candidate or (desc and desc!=candidate) or (not desc and ('addr:housenumber' in t or 'addr:street' in t)):continue
    desc=candidate
   if not desc:continue
   print(json.dumps([*desc,poly.wkb_hex]),file=out)
 print(area,'done',flush=True)

def join(area):
 raw=[line.split(',') for line in open(area+'.csv')]
 coords=[(float(a[4]),float(a[3])) for a in raw]
 tree=shapely.STRtree(shapely.points(coords))
 found=collections.defaultdict(list)
 for row in open(area+'.geo'):
  n,st,hexstr=json.loads(row)
  poly=shapely.from_wkb(bytes.fromhex(hexstr))
  ix=tree.query(poly,predicate='intersects')
  if len(ix)!=1:continue
  i=ix[0]
  if not poly.contains(shapely.geometry.Point(coords[i])):continue
  found[raw[i][0]].append((n,st))
 for g in groups[area]:
  old=json.loads(json.load(open(base/sources('labelledSources')[g]))['buildings'])
  ids={ref for group in old.values() for _,_,ref in group}
  used={(pc,n) for pc,group in old.items() for n,_,_ in group}
  rows=[]
  anchors={(pc,k):(n,st) for pc,group in old.items() for n,st,k in group}
  peers={}
  locations=collections.defaultdict(list)
  for k,x,y,pc in load(g):
   if (pc,k) in anchors:
    num,street=anchors[pc,k]
    if g in ('E07000033','W06000013','W06000023'):locations[pc,street].append((x,y))
    if num.isdigit() and int(num)>0:peers[pc,street,int(num)]=(x,y)
   if not pc or k not in found or len(found[k])!=1 or k in ids:continue
   n,st=found[k][0]
   rows.append((pc,n,st,k,x,y))
  counts=collections.Counter((pc,n) for pc,n,*_ in rows)
  bystreet=collections.defaultdict(list)
  for pc,n,st,k,x,y in rows:
   if counts[pc,n]==1 and (pc,n) not in used:
    bystreet[pc,st].append((n,k,x,y))
  more=collections.defaultdict(list)
  for (pc,st),group in bystreet.items():
   for n,k,x,y in group:
    if sum(1 for _,_,xx,yy in group if math.hypot((x-xx)*70000,(y-yy)*111200)<130)<3:
     # Fill a gap only between two existing postcoded labels whose
     # street and ONS postcode match this single-point footprint.
     def bracketed(step):
      a=peers.get((pc,st,int(n)-step))
      b=peers.get((pc,st,int(n)+step))
      if not a or not b:return False
      scale=111200*math.cos(math.radians(y))
      span=math.hypot((a[0]-b[0])*scale,(a[1]-b[1])*111200)
      offset=math.hypot((x-(a[0]+b[0])/2)*scale,(y-(a[1]+b[1])/2)*111200)
      return 6<=span<=50 and offset<=min(4,span/5)
     # Retain a single-point candidate when existing mapped
     # homes and new footprints together give two other nearby labels
     # on the same street and postcode. Count distinct locations only.
     if not any(bracketed(d) for d in (1,2)):
      if g not in ('E07000033','W06000013','W06000023'):continue
      neighbours=set(locations[pc,st])|{(a,b) for _,_,a,b in group}
      neighbours.discard((x,y))
      if sum(math.hypot((x-a)*70000,(y-b)*111200)<130 for a,b in neighbours)<2:continue
     supported.add(k)
    more[pc].append([n,st,k])
  for l in more.values():l.sort(key=lambda r:(r[1],int(r[0])))
  print(g,sum(map(len,old.values())),len(rows),len(more),sum(map(len,more.values())),sorted([(len(v),k) for k,v in more.items() if k not in old],reverse=True)[:2],flush=True)
  candidates[g]=more

def publish(groups,filename):
 result={}
 blocked=[
   # TN31 6ST council label disagreements, 19 December 2026.
   "8109b65c5e27947b7b1470c92f96e8f7",
   "f4153e8cffa9b208b3d24c526324b883",
   "b961bcc3148f51bf5753c289a2674b68",
   "deb5822612fed5b6ba4476058a0a0adf",
   # TN35 4BN council label disagreements, 19 December 2026.
   "19aacc0a3487c5885a986add425ef13b",
   "83a610df1956c9cf45de73a5e250b074",
   "efc856a86662e6bd3cccdee6c5d889f4",
   "fff86d737b7a4a189641fcc713b8fbc1",
   "97554820e94b68beec977ef73f3af8ed",
   "947b36b289536648968fe5e9a218ff48",
   "ad459ce4bcd079f85dfb7a7cfe407ddb",
   "687f401b71257b68428e946a5d776879",
   "8a03c478d27f5c4240dd6d562931cf59",
   "6662027dcf2e67e0ab893c17561da2bc",
   "d3ff79139ba6db21e95544574bb3617f",
   "176c7043d42b70248e1f06a7f1cb6934",
   "a3afc0eac040b2bc201bbe346c02a93a",
   "418c9e172096208bb30abbd243398db9",
   "f4619947605e208bcd4d23fa039fef69",
   "1c1223d76455198ee4e2f6a07e09d600",
   "487843027601ac68d6d7b3ba184275fe",
   "5945e72fcaef37d44d5289310be8ebe0",
   "6f115ca190df9dd05c7a0697250ff93b",
   "486a559179d9bf265255dd4bdab5ba48",
   "16b24452091bf529816f43fc9d4a297e",
   "2ff905d7de827069f5edb46f39ed9082",
   "613526dffbc25e343f9e8e5445c3df34",
   "b8e096a34644537bc375b888fdf8076e",
   "e0caac37696e0ed0a2083a83c871993e",
   "9e6fe7a58e13cf8aa096b88295e6c76b",
   "03243dd58886f2f5b8f7826064bb0e17",
   "76a60fe54e4a3b166bf700f8d8964bdf",
   # TN31 7BH council label disagreements, 19 December 2026.
   "39d153e4b74263c3514dff30086e8d53",
   "e05a1239a99338b7aee4bb6173c729b0",
   "1811791b7a483d06a1a8cb5da33d7528",
   "8ce499c2704674f452f100bf3d5f275a",
   "ba524a33d642df1dee43ee0b776e0482",
   "3df1e1102c2feeb7c0735c230a11f421",
   "173ff1a966bbf0f9237d7f28f99d378d",
   "2e8af661cf0092bbc8207af97d044d5a",
   "55d73ace30f506802dc0956677a3dec9",
   "5f3b717f79027599757bd2d9e0790f5c",
   "6580829735d6abed08acceac04110490",
   "65cb5543d4a30d4443577a08f14b9ef5",
   "66875658126808a33d15b4f4c1e33ad6",
   "67078fd085374dd45b243cacedc19df5",
   "68151918ae993c3973c7c19cad2928dd",
   "6a40e153a7942ff9991bc88952d8e155",
   "7137e923e1f61f9f51835f4f7525bf1d",
   "756d9e98d374337b5281d8acd317801a",
   "7d890f6104ad009b4ee7635ea4d78236",
   "8037c8145b55699fcd1b5f3ce6920c76",
   "94abcfaff44f341cc56858e499a88b3e",
   "c0aacdba9224d041bbc7c8f1d4fe952a",
   "c7a38ce8c11a27a25b2a51f6380cb346",
   "c7be01cdebcbe6fda85d985391cefb39",
   "ca4b65f0698f8c32a563a0bb6468578c",
   "d9c36aeeb5492b6419f3316f191596fe",
   "ddb74d9d612d91ed132f5e4636b55b55",
   "eb6eec1ca9720c005454dc313ae38fc5",
   "f10ec797fcb9b9e42d40d78772d4cf99"
 ]
 ids=set()
 keys=set()
 for g,pcs in sorted(groups.items()):
  for pc,rows in pcs.items():
   if pc in ('TN35 4NP','TN40 2RA','SY21 7TG'):continue
   keep=[r for r in rows if hashlib.sha256((pc+'/'+r[2]).encode()).hexdigest()[:32] not in blocked]
   peers=collections.Counter(r[1] for r in keep if r[2] not in supported)
   for n,st,ref in keep:
    if peers[st]<3 and ref not in supported:continue
    assert ref not in ids and (pc,n) not in keys
    ids.add(ref);keys.add((pc,n))
    result.setdefault(g,{}).setdefault(pc,[]).append([n,st,ref])
 print(len(ids),sum(map(len,result.values())),len(result))
 filename.write_text(json.dumps({'buildings':json.dumps(result,separators=(',',':'),sort_keys=True)})+'\n')
 return result

supported=set()
if __name__=='__main__':
 import tempfile,os
 archive=Path(sys.argv[1]).resolve()
 folder=Path(sys.argv[2]).resolve()
 dest=Path('public/postcode-buildings.json').resolve()
 candidates={}
 with tempfile.TemporaryDirectory() as scratch:
  os.chdir(scratch)
  clip()
  for area in groups:
   collect(area)
   join(area)
  os.chdir(dest.parent.parent)
 publish(candidates,dest)
