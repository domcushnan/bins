# https://download.geofabrik.de/europe/united-kingdom/england/shropshire.html (E06000051)
# https://download.geofabrik.de/europe/united-kingdom/england/suffolk.html (E07000202)
# Open building lookup, selected districts. Python 3, osmium, Shapely 2.
# © OpenStreetMap contributors https://www.openstreetmap.org/copyright
# Contains OS data © Crown copyright and database right 2026.
# Source: Office for National Statistics licensed under the Open Government Licence v.3.0
# Database and derivation method under https://opendatacommons.org/licenses/odbl/1-0/
# Inputs used, 18 December 2026:
# Fylde E07000119 uses the Lancashire extract and --onsud (September 2026), FY8 and selected PR4 units.
# https://download.geofabrik.de/europe/united-kingdom/england/derbyshire.html (E07000033)
# https://download.geofabrik.de/europe/united-kingdom/england/south-yorkshire.html (E08000039)
# https://download.geofabrik.de/europe/united-kingdom/england/staffordshire.html (E07000193)
# https://download.geofabrik.de/europe/united-kingdom/england/durham.html (E06000004)
# https://download.geofabrik.de/europe/united-kingdom/england/warwickshire.html (E07000219, E07000221)
# https://download.geofabrik.de/europe/united-kingdom/england/berkshire.html (E06000037)
# https://download.geofabrik.de/europe/united-kingdom/england/tyne-and-wear.html (E08000023)
# https://download.geofabrik.de/europe/united-kingdom/england/leicestershire.html (E07000134)
# https://download.geofabrik.de/europe/united-kingdom/england/west-midlands.html (E08000025, E08000028)
# https://download.geofabrik.de/europe/united-kingdom/england/isle-of-wight.html (E06000046)
# https://download.geofabrik.de/europe/united-kingdom/england/devon.html (E07000045, E07000044, E07000040, E07000041, E07000047)
# https://download.geofabrik.de/europe/united-kingdom/england/lincolnshire.html (E07000139, E07000140)
# https://download.geofabrik.de/europe/united-kingdom/england/lancashire.html (E06000009)
# https://download.geofabrik.de/europe/united-kingdom/scotland.html (S12000021, S12000036, S12000011, S12000028, S12000006, S12000010)
# https://download.geofabrik.de/europe/united-kingdom/england/east-yorkshire-with-hull.html (E06000010)
# https://download.geofabrik.de/europe/united-kingdom/england/west-yorkshire.html (E08000034)
# https://download.geofabrik.de/europe/united-kingdom/england/somerset.html (E06000024)
# https://download.geofabrik.de/europe/united-kingdom/england/east-sussex.html (E06000043, E07000064, E07000065)
# https://download.geofabrik.de/europe/united-kingdom/england/dorset.html (E06000059)
# https://download.geofabrik.de/europe/united-kingdom/england/oxfordshire.html (E07000181)
# https://download.geofabrik.de/europe/united-kingdom/england/gloucestershire.html (E06000025, E07000080, E07000079)
# https://download.geofabrik.de/europe/united-kingdom/england/northumberland.html (E06000057)
# https://download.geofabrik.de/europe/united-kingdom/england/norfolk.html (E07000143)
# https://download.geofabrik.de/europe/united-kingdom/england/leicestershire.html (E07000131, E07000135)
# https://download.geofabrik.de/europe/united-kingdom/england/hampshire.html (E07000086, E07000088, E07000089)
# https://download.geofabrik.de/europe/united-kingdom/england/cheshire.html (E06000007)
# https://download.geofabrik.de/europe/united-kingdom/england/lincolnshire.html (E07000136)
# https://download.geofabrik.de/europe/united-kingdom/england/greater-london.html (E09000010, E09000020, E09000030, E09000033, E09000013)
# https://download.geofabrik.de/europe/united-kingdom/scotland.html (S12000008, S12000030, S12000047)
# https://download.geofabrik.de/europe/united-kingdom/england/essex.html (E07000069)
# https://download.geofabrik.de/europe/united-kingdom/wales.html (W06000018, W06000023, W06000013, W06000004, W06000024)
# https://download.geofabrik.de/europe/united-kingdom/england/lancashire.html (E06000008, E07000122, E07000121, E07000125)
# https://download.geofabrik.de/europe/united-kingdom/england/surrey.html (E07000214, E07000216, E07000217)
# https://download.geofabrik.de/europe/united-kingdom/england/west-sussex.html (E07000225, E07000228)
# https://download.geofabrik.de/europe/united-kingdom/england/tyne-and-wear.html (E08000021, E08000024, E08000037)
# https://download.geofabrik.de/europe/united-kingdom/england/greater-manchester.html (E08000010)
# https://download.geofabrik.de/europe/united-kingdom/england/kent.html (E07000106, E07000107, E07000113, E07000115)
# https://download.geofabrik.de/europe/united-kingdom/england/nottinghamshire.html (E06000018, E07000171)
# https://osdatahub.os.uk/downloads/open/OpenUPRN (December 2026 CSV zip)
# https://geoportal.statistics.gov.uk/datasets/3030fda24bc34e3080d326db2942feaf
# ONS May 2026 BFC single district GeoJSON, EPSG:27700.
# Usage: python numbered-buildings.py uprn.zip boundary.geojson out.json lancashire.osm.pbf
"""Build a property map from OS Open UPRN CSV and ONS May 2026 BFC (EPSG:27700)."""
import argparse,collections,json,zipfile,math
from pathlib import Path
import shapely, osmium, re
from shapely.geometry import Polygon

p=argparse.ArgumentParser()
p.add_argument('--enfield-homes',action='store_true',help='EN1 and EN2 opt-in address labels, requires --onsud')
p.add_argument('archive',type=Path)
p.add_argument('boundary',type=Path)
p.add_argument('output',type=Path)
p.add_argument('pbf',type=Path)
p.add_argument('--code',choices=['E07000119','S12000021','E09000010','E07000079','E07000181','E07000080','E06000046','E07000045','E07000044','E07000225','E07000086','E09000020','E06000051','E06000008','E07000202','E07000033','E09000030','E07000122','E08000039','S12000036','E07000219','E07000193','E06000004','E06000043','E07000221','E06000037','W06000024','E07000171','W06000004','E09000013','E08000023', 'E07000134', 'E08000025', 'E08000028', 'E07000040', 'E07000041', 'E07000047', 'E07000139', 'E07000140', 'E06000009', 'S12000011', 'S12000028', 'S12000006', 'S12000010', 'E06000010', 'E08000034', 'E06000024', 'E07000064', 'E07000065', 'E06000059', 'E06000025','W06000023','W06000013','S12000047','E06000057','E07000143','E07000135','E07000131','E07000088','E07000089','E06000007','E07000136','E09000033','S12000008','S12000030','E07000069','E08000037','W06000018','E07000121','E07000216','E07000214','E07000217','E07000228','E06000018','E08000021','E07000125','E08000010','E07000115','E07000106','E07000107','E07000113','E08000024'],default='E07000121')
p.add_argument('--onsud',type=Path,help='September 2026 ONS UPRN Directory ZIP (required for home suggestions)')
p.add_argument('--address-nodes','--east-nodes',nargs=2,type=Path,metavar=('BASE','SUPPLEMENT'),
    help='Build additional postcode-matched labels from the two existing numbered layers')
args=p.parse_args()
if args.enfield_homes and (args.code!='E09000010' or not args.onsud):
    p.error('--enfield-homes requires --code E09000010 and --onsud')
if args.code=='E07000119' and not args.onsud:
    p.error('Fylde requires --onsud')
welsh_nodes=bool(args.address_nodes) and args.code in ('W06000023','W06000013')
if args.address_nodes and (args.code not in ('W06000013','W06000023','S12000011','S12000006','S12000010','S12000028','S12000047') or not args.onsud):
    p.error('--address-nodes needs a supported district and --onsud')
regions={'E07000119':'NW','E08000037':'NE','E07000136':'EM','S12000021':'SC','E06000018':'EM','E08000021':'NE','E06000043':'SE','S12000036':'SC',
         'E07000219':'WM','E08000039':'YH','E07000086':'SE','E07000225':'SE'}
if args.code in regions and not args.onsud:
    p.error('This district needs --onsud for postcode checks')
source=json.loads(args.boundary.read_text())
assert source['crs']['properties']['name']=='EPSG:27700' and len(source['features'])==1
feature=source['features'][0]
assert feature['properties']['LAD26CD']==args.code
border=shapely.geometry.shape(feature['geometry'])
shapely.prepare(border)
west,south,east,north=border.bounds
points=collections.defaultdict(set)
extended={'E07000119','E08000037','E07000136','S12000021','S12000036','E07000219','E07000086','E08000039','E08000021'}
expanded=bool(args.address_nodes) or args.code in extended or args.code in {'E07000225','E07000122','W06000023','W06000013','W06000004','W06000024','W06000018','E06000009','E07000064','E07000140','E06000018','E07000136','E07000171','E07000139'}
raw=[]
with zipfile.ZipFile(args.archive) as archive:
    for name in archive.namelist():
        if not name.lower().endswith('.csv'):continue
        with archive.open(name) as f:
            next(f)
            for line in f:
                key,x,y,lat,lon=line.split(b',')
                if not south-100<float(y)<north+100 or not west-100<float(x)<east+100:continue
                inside=shapely.contains_xy(border,float(x),float(y))
                # Keep even shared locations and a margin across the district
                # boundary for rejecting ambiguous additional footprints.
                if expanded:raw.append((float(lon),float(lat),key.decode(),args.code if inside else ''))
                if not inside:continue
                if not key.isdigit():raise ValueError('Invalid property reference')
                points[round(float(lat)*1000000),round(float(lon)*1000000)].add(int(key))
rows=[(y,x,str(next(iter(ids)))) for (y,x),ids in sorted(points.items()) if len(ids)==1]
if args.enfield_homes or args.code=='E07000119':
    rows=[(y,x,str(key)) for (y,x),ids in sorted(points.items()) for key in sorted(ids)]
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
types={'house','detached','semidetached_house','terrace','bungalow','residential','yes'}
excluded={'addr:unit','addr:flats','addr:housename','shop','office','amenity','tourism','industrial','brand','craft','healthcare','building:flats','building:units','building:use','disused:shop','name'}
def missing_postcodes(archive,code):
 # Fill only absent postcode tags. Retain all other geometry, residential
 # and neighbouring street checks. Never replace a conflicting OSM tag.
 postcodes={}
 with zipfile.ZipFile(archive) as directory:
  with directory.open(f'Data/ONSUD_E128_SEP_2026_{regions[code]}.csv') as rows:
   for row in rows:
    ref,_,_,pc,_,_,area,_=row.split(b',',7)
    if area!=code.encode():continue
    pc=pc.decode().strip()
    if re.fullmatch(r'(?:FY8|PR4|DH[1-9]|PE2[012]|KA[1-9][0-9]?|PA[1-9][0-9]?|NG[1-9][0-9]?|EH[1-9][0-9]?|PO18|PO19|PO20|GU28|NE[1-9][0-9]?|S[1-9][0-9]?|SO5[03]|CV1[01]) [0-9][A-Z]{2}',pc):
     postcodes[ref.decode()]=pc
 return postcodes

def label(t,missing=''):
 if any(k in t for k in excluded):return None
 num=t.get('addr:housenumber','')
 st=t.get('addr:street','').strip()
 pc=''.join(t.get('addr:postcode',missing).upper().split())
 if not re.fullmatch('[A-Z]{1,2}[0-9]{2,3}[A-Z]{2}',pc) or not re.fullmatch('[1-9][0-9]{0,3}[A-Za-z]?' if args.code in ('E06000018','E07000225') else '[1-9][0-9]{0,3}',num):return None
 if not 2<=len(st)<=72 or not all(ch.isalpha() or ch in " .’'-" for ch in st):return None
 return pc[:-3]+' '+pc[-3:],num.upper(),st
def street_links(pbf):
 # Only explicit house or address membership in a named street relation.
 # Never infer a street from a road's proximity to a building.
 links=collections.defaultdict(set)
 for rel in osmium.FileProcessor(pbf,osmium.osm.RELATION).with_filter(osmium.filter.KeyFilter('type')):
  if rel.tags.get('type') not in ('street','associatedStreet'):continue
  name=rel.tags.get('name','')
  for member in rel.members:
   if member.type=='w' and member.role in ('house','address'):
    links[member.ref].add(name)
 return {key:next(iter(names)) for key,names in links.items() if len(names)==1 and '' not in names}

def supplement(pbf,rows,fill=None):
 links=street_links(pbf) if args.code=='E06000018' else {}
 fill_types={'house','detached','semidetached_house','terrace','bungalow'}
 if args.code=='E06000018':fill_types.update(('residential','yes'))
 tree=shapely.STRtree(shapely.points([(x,y) for x,y,_,_ in rows]))
 nodes=[]
 for n in osmium.FileProcessor(pbf,osmium.osm.NODE).with_filter(osmium.filter.KeyFilter('addr:housenumber','addr:housename','addr:unit','amenity','office','shop','tourism')):
  # Keep a postcode-less residential address node only when
  # it can be linked to a single building and one official property point.
  partial=None
  if (welsh_nodes or args.code in ('E07000119','S12000021','E06000018','E08000037','S12000011')) and 'addr:postcode' not in n.tags:
   partial={k:v for k,v in n.tags} if not any(k in n.tags for k in excluded) else None
  nodes.append((n.location.lon,n.location.lat,label(n.tags),partial))
 lookup=shapely.STRtree(shapely.points([(x,y) for x,y,_,_ in nodes]))
 for way in osmium.FileProcessor(pbf).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.KeyFilter('building')):
  t=way.tags
  kind=t['building']
  if kind not in types or not way.is_closed() or any(k in t for k in excluded):continue
  try:poly=shapely.geometry.Polygon([(nd.lon,nd.lat) for nd in way.nodes])
  except Exception:continue
  if not poly.is_valid:continue
  ids=tree.query(poly,predicate='intersects')
  if len(ids)!=1:continue
  x,y,key,code=rows[ids[0]]
  if not code or not poly.contains(shapely.Point(x,y)):continue
  near=lookup.query(poly,predicate='intersects')
  if len(near)>1:continue
  if way.id in links and 'addr:street' not in t and not len(near) and kind in fill_types and kind!='yes':
   t=dict(t)
   t['addr:street']=links[way.id]
  tagged=label(t)
  supplied=False
  if (welsh_nodes or args.code in ('E06000018','E08000037')) and fill and kind in fill_types and 'addr:postcode' not in t:
   tagged=label(t,fill.get(key,''))
   supplied=bool(tagged)
  if len(near):
   candidate=nodes[near[0]][2]
   partial=nodes[near[0]][3]
   if partial and not candidate and fill and kind in fill_types:
    candidate=label(partial,fill.get(key,''))
    supplied=True
   if not candidate or (tagged and tagged!=candidate):continue
   if not tagged and any(k in t for k in ('addr:housenumber','addr:postcode','addr:street')):continue
   tagged=candidate
  if not tagged and fill and not len(near) and 'addr:postcode' not in t and kind in fill_types:
   tagged=label(t,fill.get(key,''))
   supplied=bool(tagged)
  if not tagged:continue
  # A generic building carries no independent evidence of residential use.
  # If its postcode comes from the directory, insist on two other nearby
  # explicitly residential buildings on this same street and postcode.
  if kind=='yes' and supplied:
   # Keep this extension to postcode units with a dated provider sample.
   # No calendar or property reference is included in the public file.
   if tagged[0] not in ('NG2 4DL', 'NG6 0AW', 'NG6 8JG', 'NG6 9JB'):continue
   kind='unclassified'
  yield code,*tagged,key,kind,len(near),x,y
def additions(regular,entries,directory=None):
 refs={r[2] for group in regular.values() for r in group}
 occupied={(pc,n) for pc,group in regular.items() for n,_,_ in group}
 counts=collections.Counter(e[4] for e in entries)
 names=collections.Counter((e[1],e[2]) for e in entries)
 unique=[r for r in entries if counts[r[4]]==names[r[1],r[2]]==1]
 streets=collections.defaultdict(list)
 for row in unique:streets[row[1],row[3]].append(row)
 adjacent=collections.defaultdict(list)
 if welsh_nodes or args.code in ('E06000018','S12000011','E07000119','E08000037'):
  # A new pair must not displace another home with the same label.
  existing={(n,street.casefold()) for group in regular.values() for n,street,_ in group}
  occurrences=collections.Counter((r[2],r[3].casefold()) for r in entries)
  for row in unique:
   if row[2].isdigit() and row[5] in ('house','detached','semidetached_house','terrace','bungalow'):
    adjacent[row[3],int(row[2])].append(row)
 added=collections.defaultdict(list)
 for code,pc,num,st,key,kind,node,x,y in unique:
  if key in refs or (pc,num) in occupied:continue
  # Avoid relying on a lone address tag or on proximity to a postcode centroid.
  peers=[r for r in streets[pc,st] if r[4]!=key and math.hypot((x-r[7])*70000,(y-r[8])*111200)<130]
  if kind=='unclassified' and sum(r[5] in ('house','detached','semidetached_house','terrace','bungalow','residential') for r in peers)<2:continue
  if len(peers)<2:
   # Only Nottingham accepts two nearby same-street
   # residential labels across postcode boundaries only when an explicit
   # numbered home is between them. ONSUD checks the postcode separately.
   fylde_pair=args.code=='E07000119' and pc in ('PR4 1DP','PR4 1HJ','PR4 1RS','PR4 1ZA')
   if not (welsh_nodes or fylde_pair or args.code in ('E06000018','S12000011','E08000037')) or not num.isdigit() or kind not in ('house','detached','semidetached_house','terrace','bungalow'):continue
   def has_neighbour(offset):
    homes=adjacent[st,int(num)+offset]
    return sum(math.hypot((x-r[7])*70000,(y-r[8])*111200)<70 for r in homes)==1
   if args.code!='E06000018' or not any(has_neighbour(-step) and has_neighbour(step) for step in (2,1)):
    # A pair of separately mapped houses at the same postcode can also
    # corroborate a short street or the last two numbers of a longer one.
    # Both must have explicit numbers and matching directory postcodes.
    if not directory or (num,st.casefold()) in existing or occurrences[num,st.casefold()]!=1:continue
    if directory.get(key)!=pc or not any(
     r[2].isdigit() and abs(int(r[2])-int(num)) in (1,2)
     and r[5] in ('house','detached','semidetached_house','terrace','bungalow')
     and directory.get(r[4])==pc and math.hypot((x-r[7])*70000,(y-r[8])*111200)<35
     for r in peers):continue
  added[pc].append([num,st,key])
 return added

if args.address_nodes:
    # Require exact September ONSUD agreement. In East Renfrewshire, Powys and Bridgend,
    # a unique point within a house can supply an absent postcode. Never
    # replace a postcode tag or guess the building from a nearby point.
    code=args.code
    postcodes={}
    with zipfile.ZipFile(args.onsud) as z:
        region='WA' if welsh_nodes else 'SC'
        with z.open(f'Data/ONSUD_E128_SEP_2026_{region}.csv') as directory:
            for line in directory:
                ref,_,_,pc,_,_,district,_=line.split(b',',7)
                if district==code.encode():
                    postcodes[ref.decode()]=' '.join(pc.decode().split())
    def unpack(path):
        return json.loads(json.loads(path.read_text())['buildings'])
    base,extra=args.address_nodes
    prior=unpack(base)
    layers=[extra]
    if welsh_nodes:
        layers.append(extra.with_name('map-postcode-labels.json'))
    for layer in layers:
        for pc,group in unpack(layer).get(code,{}).items():
            prior.setdefault(pc,[]).extend(group)
    unique={ref for _,_,ref in rows}
    entries=[row for row in supplement(str(args.pbf),raw,postcodes if welsh_nodes or code=="S12000011" else None)
             if row[4] in unique and row[1]==postcodes.get(row[4])]
    labels=additions(prior,entries,postcodes)
    if welsh_nodes:
        # Publish only reviewed postcode units. Address labels are never
        # used to infer the collection round or a neighbouring schedule.
        units={'W06000023':('LD3 9BU','SY22 5DN'),
               'W06000013':('CF32 0AH','CF32 0AF','CF32 0AE')}
        labels={pc:labels[pc] for pc in units[code]}
        if any(len(group)!=2 for group in labels.values()):
            raise ValueError('Welsh postcode candidates changed, review before publication')
    # Only retain the two reviewed units in these districts. The council
    # pickers disagreed with three map labels at the same property references.
    reviewed={'S12000006':'DG9 8SW','S12000010':'EH39 5HT'}
    if code in reviewed:
        import hashlib
        pc=reviewed[code]
        excluded_refs={'dcae025412fb9acc31d3233b9e68cdb1',
                       'b79f16665069eb9a31308f01e802f60c',
                       '70207f6dc9184cad8d97a6b71882f3bc'}
        labels={pc:[r for r in labels[pc] if hashlib.sha256((pc+'/'+r[2]).encode()).hexdigest()[:32] not in excluded_refs]}
    for group in labels.values():
        group.sort(key=lambda row:(row[1],int(row[0])))
    packed=json.dumps(labels,separators=(',',':'),sort_keys=True)
    args.output.write_text(json.dumps({'buildings':packed})+'\n')
    raise SystemExit

result=join(args.pbf,rows)
if args.code in extended or args.code=='E06000018':
    original={ref for rows in result.values() for _,_,ref in rows}
if expanded:
    # The original numbered directory is kept. Additional labels can also be
    # inside the footprint on a unique tagged node. Never join by nearest pin.
    fill=missing_postcodes(args.onsud,args.code) if args.code in extended or args.code in ('E06000018','E07000225') else None
    additional=additions(result,list(supplement(str(args.pbf),raw,fill)),fill)
    # All 35 proposed labels in this postcode disagreed with the
    # Rother picker for the same references on 18 December 2026.
    if args.code=='E07000064':additional.pop('TN35 4NP',None)
    for pc,extra in additional.items():
        group=result.setdefault(pc,[])
        group.extend(extra)
        # Preserve the order of already offered numbered homes in Fylde.
        if args.code=='E07000119':
            group.sort(key=lambda row:(row[2] not in original,row[1],int(row[0])))
            continue
        group.sort(key=lambda row:(row[1],int(re.match(r'\d+',row[0])[0]),row[0][-1].isalpha(),row[0]))
    # Three open labels disagreed with Find My Nearest for the same
    # property references on 18 December. Keep the map points unlabelled.
    if args.code=='E07000064' and 'TN40 2RA' in result:
        import hashlib
        pc='TN40 2RA'
        conflicts={
            '78a39234d56c39548de9a82f9e2f8517',
            'cc8302960a965415f2a91c6f4968bb79',
            'fb06f978860c05e130e9bed920ee99ae',
        }
        result[pc]=[row for row in result[pc]
                    if hashlib.sha256((pc+'/'+row[2]).encode()).hexdigest()[:32] not in conflicts]
    result=dict(sorted(result.items()))
if args.code=='E07000202':
    # Only whole streets independently checked against one council round.
    rounds={result[p][0][1]:day for p,day in [('IP1 5BT',2),('IP2 0TN',5),('IP2 9NF',5),('IP3 9UN',4),('IP3 8RQ',4)]}
    data={p:[rounds[a[0][1]],[n+' '+s for n,s,k in a]] for p,a in result.items()
          if {s for n,s,k in a}=={a[0][1]} and a[0][1] in rounds}
    args.output.write_text(json.dumps({'streets':json.dumps(data,separators=(',',':'))})+'\n')
    raise SystemExit
if args.code=='E07000181':
    result={pc:[n+' '+st for n,st,_ in group] for pc,group in result.items()
            if pc in ('OX28 5NG', 'OX7 3ST')}
    args.output.write_text(json.dumps(result,indent=2)+'\n')
    raise SystemExit
if args.code=='E07000079':
    result={pc:[n+' '+st for n,st,_ in group] for pc,group in result.items()
            if pc in ('GL8 8PQ', 'GL7 6JB')}
    args.output.write_text(json.dumps(result,indent=2)+'\n')
    raise SystemExit
if args.enfield_homes or args.code=='E07000119':
    # Keep only exact postcode and authority matches. All property points,
    # including references with shared coordinates, count inside each house.
    region,prefixes=('NW',('FY8 ','PR4 ')) if args.code=='E07000119' else ('LN',('EN1 ','EN2 '))
    # PR4 spans multiple councils. Keep only active Fylde units in the
    # sampled built-up areas (November 2026 ONSPD, grid quality 1).
    sampled=('PR4 1AB', 'PR4 1AE', 'PR4 1AH', 'PR4 1AY', 'PR4 1EP', 'PR4 1EQ', 'PR4 1HH', 'PR4 1PE', 'PR4 1PJ', 'PR4 1PL', 'PR4 1PN', 'PR4 1TF', 'PR4 1XA', 'PR4 1XB', 'PR4 1XD', 'PR4 1XE', 'PR4 1YA', 'PR4 1DP', 'PR4 1HJ', 'PR4 1RS', 'PR4 1ZA')
    expected={ref:pc for pc,group in result.items() if pc.startswith(prefixes) and (not pc.startswith('PR4 ') or pc in sampled) for _,_,ref in group}
    if args.code=='E07000119':
        # New labels must be unique even across different postcode units.
        names=collections.Counter((n,street.casefold()) for group in result.values() for n,street,ref in group)
        result={pc:[r for r in group if r[2] in original or names[r[0],r[1].casefold()]==1] for pc,group in result.items()}
    checked=set()
    with zipfile.ZipFile(args.onsud) as directory:
        for line in directory.open(f'Data/ONSUD_E128_SEP_2026_{region}.csv'):
            key,_,_,unit,_,_,district,_=line.split(b',',7)
            if district==args.code.encode() and expected.get(key.decode())==unit.decode():
                checked.add(key.decode())
    labels={pc:[n+' '+street for n,street,ref in group if ref in checked and not n.startswith('0')]
            for pc,group in result.items()}
    labels={pc:group for pc,group in labels.items() if group}
    if not labels:raise ValueError('Missing numbered homes')
    args.output.write_text(json.dumps({'buildings':json.dumps(labels,separators=(',',':'))})+'\n')
    raise SystemExit
if args.code=='E09000010':
    result={pc:[n+' '+st for n,st,_ in group] for pc,group in result.items()
            if pc in ('EN1 3RA', 'N14 6QH', 'EN1 1HT', 'N13 4BN', 'N14 7EP', 'EN1 1HS', 'N13 4LR', 'N14 7EX', 'EN2 0AE', 'EN3 6XZ', 'N21 1AT', 'EN3 6FZ', 'EN3 5AB', 'EN3 7UG')}
    args.output.write_text(json.dumps(result,indent=2)+'\n')
    raise SystemExit
if args.code=='E07000080':
    result={pc:[n+' '+st for n,st,_ in group] for pc,group in result.items()
            if pc in ('GL14 1BP','GL14 2PX')}
    args.output.write_text(json.dumps(result,indent=2)+'\n')
    raise SystemExit
if args.code=='E06000046':
    result={pc:[n+' '+st for n,st,_ in group] for pc,group in result.items()
            if pc in ('PO36 9BX','PO30 2GN')}
    args.output.write_text(json.dumps(result,indent=2)+'\n')
    raise SystemExit
if args.code=='E07000045':
    result={pc:[n+' '+st for n,st,_ in group] for pc,group in result.items()
            if pc in ('EX6 8UA','TQ12 5JG')}
    args.output.write_text(json.dumps(result,indent=2)+'\n')
    raise SystemExit
if args.code=='E07000044':
    result={pc:[n+' '+st for n,st,_ in group] for pc,group in result.items()
            if pc in ('PL21 0PN','PL8 1HY','TQ7 1TP','PL7 5JQ','TQ10 9FE','PL9 8FU','TQ6 9GB','TQ6 9PL','TQ10 9NR')}
    args.output.write_text(json.dumps(result,indent=2)+'\n')
    raise SystemExit
if args.code=='E07000219':
    result={k:v for k,v in result.items() if k.startswith(('CV10 ','CV11 ')) or k in ('CV12 0JP','CV12 0JR','CV12 0JW','CV12 0NG')}
if args.code=='E07000086':
    result={k:v for k,v in result.items() if k.startswith(('SO50 ','SO53 '))}
if args.code=='E07000225':
    # The two mapped PO19 6FX references disagree with September 2026 ONSUD.
    # Do not transfer those numbers to a different postcode.
    extra={'PO18 9BL','PO18 0PR','PO18 0GE','PO20 8FG','PO20 0RB','PO20 8EJ','PO20 8PR','PO20 2ER','GU28 0FB','GU28 0EH','GU28 0AZ','GU28 0AS','GU28 0BD'}
    # Sampled Chichester District units in the Billingshurst postal area.
    extra.update({'RH14 0LZ','RH14 0NA','RH14 0NE','RH14 0NP','RH14 0PP'})
    # GU28 9LS was separately checked against a Petworth calendar response.
    extra.update({'GU28 9LS','PO20 8HH','PO20 8EF','PO20 8EU','PO20 8BZ'})
    # Active small-user units within the Petworth and East Wittering built-up
    # areas, Chichester district (November 2026 ONSPD, grid quality 1).
    # Address suggestions only. Omit earlier failed provider samples.
    extra.update({
    'GU28 0AW','GU28 0BX','GU28 0EG','GU28 0EQ','GU28 0FH','GU28 0SG','GU28 9LR',
    'PO20 8BQ','PO20 8BY','PO20 8DP','PO20 8DR','PO20 8EE','PO20 8EG',
    'PO20 8EH','PO20 8EL','PO20 8EN','PO20 8EP','PO20 8EQ','PO20 8ER','PO20 8ES',
    'PO20 8ET','PO20 8EW','PO20 8EX','PO20 8EY','PO20 8EZ','PO20 8FJ','PO20 8HA',
    'PO20 8HB','PO20 8HD','PO20 8HE','PO20 8HG','PO20 8HJ','PO20 8HN','PO20 8HQ',
    'PO20 8HW','PO20 8NE','PO20 8NF','PO20 8NR','PO20 8PE','PO20 8PS','PO20 8SR'
    })
    result={k:v for k,v in result.items() if (k.startswith('PO19 ') and k!='PO19 6FX') or k in extra}
def checked_labels(result,code,archive,region):
    # September ONSUD, OGL v3. Contains Royal Mail data © Royal Mail copyright
    # and Database right 2026. Contains GeoPlace data © Local Government
    # Information House Limited copyright and database right 2026.
    # Suppress conflicting mappings, never move them to a different postcode.
    candidates={ref for group in result.values() for _,_,ref in group}
    verified=set()
    with zipfile.ZipFile(archive) as directory:
        with directory.open(f'Data/ONSUD_E128_SEP_2026_{region}.csv') as rows:
            for row in rows:
                ref,_,_,pc,_,_,authority,_=row.split(b',',7)
                if authority==code.encode() and ref.decode() in candidates:
                    verified.add((ref.decode(),pc.decode()))
    if not verified:
        raise ValueError('No district matches in ONSUD')
    # Gateshead's original layer includes two postcode corrections and one
    # flagged conflict handled by numberedHomes. Keep these entries available
    # for that review step. Every new label must match the directory exactly.
    retained=original if code=='E08000037' else set()
    result={pc:[r for r in group if r[2] in retained or (r[2],pc) in verified] for pc,group in result.items()}
    return {pc:group for pc,group in result.items() if group}

if args.code in regions:
    result=checked_labels(result,args.code,args.onsud,regions[args.code])
if args.code in extended or args.code=='E06000018':
    # Do not introduce an ambiguous number and street across postcodes.
    counts=collections.Counter((n,st.casefold()) for group in result.values() for n,st,_ in group)
    result={pc:[r for r in group if r[2] in original or counts[r[0],r[1].casefold()]==1]
            for pc,group in result.items()}
    result={pc:group for pc,group in result.items() if group}
# The Sheffield picker offered two options for the same number,
# street and postcode on 19 December. No unique household selection.
if args.code=='S12000021':
    # Only a unique OS point inside the district may supply a postcode.
    # A calendar at the same coordinates is required independently at lookup.
    labels={r[2]:r[0]+' '+r[1] for group in result.values() for r in group}
    index=collections.defaultdict(list)
    for y,x,key in rows:
        if key in fill:
            index[fill[key]].append([y,x,labels.get(key,'')])
    print('units',len(index),'points',sum(map(len,index.values())),'labels',len(labels))
    args.output.write_text(json.dumps(index,separators=(',',':'))+'\n')
    raise SystemExit
if args.code=='E08000039' and 'S10 4DA' in result:
    import hashlib
    pc='S10 4DA'
    result[pc]=[(n,st,ref) for n,st,ref in result[pc]
        if hashlib.sha256((pc+'/'+n+' '+st).encode()).hexdigest()[:24]!='3ede3e09325747fd0fde48ef']
    if not result[pc]:del result[pc]
if args.code in ('E07000225','E07000086','E09000020','E06000051','E06000008','E08000039','S12000036','E07000219','E06000043','E06000018','E08000021'):
    result={k:[n+' '+s for n,s,_ in v] for k,v in result.items()}
args.output.write_text(json.dumps({'buildings':json.dumps(result,separators=(',',':'))})+'\n')
