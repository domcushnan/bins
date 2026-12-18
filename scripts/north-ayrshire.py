"""Build a postcode-centred map from two OGL downloads, never the address gazetteer.
Run with a private working directory. See NORTH_AYRSHIRE.md.
"""
import argparse, collections, datetime as dt, hashlib, json, pathlib, time, urllib.parse, urllib.request, zipfile
P=pathlib.Path
parser=argparse.ArgumentParser()
parser.add_argument('work',type=P)
parser.add_argument('--output',type=P,default=P('src/lib/bins/north-ayrshire-data.json'))
args=parser.parse_args()
work=args.work
out=work/'data'
out.mkdir(parents=True,exist_ok=True)
layer='https://www.maps.north-ayrshire.gov.uk/arcgis/rest/services/AGOL/Open_Data_Portal2/FeatureServer/16'
def request(**params):
    url=layer+'/query?'+urllib.parse.urlencode(dict(f='json',where='1=1',**params))
    with urllib.request.urlopen(url,timeout=30) as r:
        return json.load(r)

fields='OBJECTID,UPRN,CALENDAR,COLLECTION_DAY,BROWN_DAY,BROWN_DATE,BLUE_DATE,GREY_DATE,PURPLE_DATE,ELEC_CALENDAR'
count=request(returnCountOnly='true')['count']
if not 65000<=count<=85000: raise ValueError('Check dataset size')
rows=[]
for offset in range(0,count,1000):
    f=out/('%06d.json'%offset)
    if not f.exists():
        time.sleep(1.5)
        result=request(outFields=fields,orderByFields='OBJECTID ASC',resultOffset=offset,resultRecordCount=1000,returnGeometry='false')
        batch=[v['attributes'] for v in result['features']]
        if len(batch)!=min(1000,count-offset): raise ValueError('Incomplete source')
        f.write_text(json.dumps(batch))
    rows.extend(json.loads(f.read_text()))
if len(rows)!=count or len({r['OBJECTID'] for r in rows})!=count: raise ValueError('Rerun in fresh directory')
stamp=dt.datetime.fromtimestamp((out/'000000.json').stat().st_mtime,dt.timezone.utc)
def date(ms):
    return dt.datetime.fromtimestamp(ms/1000,dt.timezone.utc).date().isoformat() if ms else None
by=collections.defaultdict(set)
for r in rows:
    dates=tuple(date(r[k+'_DATE']) for k in ['GREY','BLUE','PURPLE','BROWN'])
    by[int(r['UPRN'])].add((r['CALENDAR'],*dates))
points=collections.defaultdict(set)
matched=set()
def add(key,lat,lon):
    if key in by:
        matched.add(key)
        points[round(float(lat)*1000000),round(float(lon)*1000000)].update(by[key])
with zipfile.ZipFile(work/'uprn.zip') as z:
    for name in z.namelist():
        if not name.lower().endswith('.csv'):continue
        with z.open(name) as f:
            next(f)
            for line in f:
                key,x,y,lat,lon=line.split(b',')
                if key.isdigit():add(int(key),lat,lon)
schedules=[]
locations=[]
for (lat,lon),values in sorted(points.items()):
    if len(values)!=1:continue
    record=next(iter(values))
    if record not in schedules:schedules.append(record)
    locations.append('%d,%d,%d'%(lat,lon,schedules.index(record)))
print('rows',count,'UPRNs',len(by),'matched',len(matched),'locations',len(points),'ambiguous',len(points)-len(locations),'retained',len(locations),'schedules',len(schedules))
if len(locations)<50000 or len(schedules)>300: raise ValueError('Review output before using')
dataset=dict(asOf=stamp.date().isoformat(),schedules=schedules,points=';'.join(locations))
args.output.write_text(json.dumps(dataset,separators=(',',':'))+'\n')
print('content digest excluding timestamp',hashlib.sha256(dataset['points'].encode()+json.dumps(schedules).encode()).hexdigest())
