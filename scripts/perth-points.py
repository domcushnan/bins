"""Build a property map from OS Open UPRN CSV and ONS May 2026 BFC (EPSG:27700)."""
import argparse,collections,json,zipfile
from pathlib import Path
import shapely

p=argparse.ArgumentParser()
p.add_argument('archive',type=Path)
p.add_argument('boundary',type=Path)
p.add_argument('output',type=Path)
p.add_argument('--code',choices=['E07000221','E06000037','W06000024','E09000013','W06000004','E07000033','S12000048','W06000023','E08000023','E06000025','E06000024','E06000010','S12000006','S12000010','E06000007','E07000139','E07000064','E06000009','E07000041','E07000065','E06000059','E08000034','E07000047','E07000140','S12000028','S12000011','E08000025','W06000013','S12000047','E07000040','E07000134','E08000028'],default='S12000048')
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
records=['%d,%d,%s'%(y,x,'.'.join(map(str,sorted(ids)))) for (y,x),ids in sorted(points.items()) if len(ids)==1]
print('Retained',len(records),'Points',len(points),'references',sum(map(len,points.values())),'coincident',sum(len(s)>1 for s in points.values()))
if not 30000<len(points)<500000:raise ValueError('Check point count')
args.output.write_text(json.dumps({'points':';'.join(records)})+'\n')
