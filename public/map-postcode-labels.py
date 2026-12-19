"""Run with Python 3 from the Bins root, passing the November 2026 ONSPD zip.
Use the point, directory and numbered building layers rebuilt per POWYS_MAP.md.
OpenStreetMap contributors, ODbL. ONS, OS, Royal Mail and GeoPlace attribution
and source editions in POWYS_MAP.md. No dates or council responses used.
"""
from pathlib import Path
import base64,collections,hashlib,json,re,struct,sys,zipfile
base=Path('src/lib/bins')
def read(p):
    return json.loads(p.read_text())
def labels(p):
    return json.loads(read(p)['buildings'])
def candidates(area,point_file,label_file):
    points=read(base/point_file)['points']
    index=read(base/'map-postcodes'/f'{area}.json')
    assert hashlib.sha256(points.encode()).hexdigest()==index['sha256']
    codes=['']+index['codes'].split(',')
    packed=base64.b64decode(index['index'])
    assert len(packed)==2*(points.count(';')+1)
    directory={row.split(',')[2]:codes[i] for row,(i,) in zip(points.split(';'),struct.iter_unpack('<H',packed))}
    records=[(pc,n,st,key,directory.get(key)) for pc,rows in labels(base/label_file).items() for n,st,key in rows]
    refs=collections.Counter(row[3] for row in records)
    numbers=collections.Counter((target,n) for pc,n,st,key,target in records)
    streets=collections.defaultdict(set)
    occupied={(pc,n) for pc,n,st,key,target in records}
    for source in extra:
        for pc,rows in source.get(area,{}).items():
            for n,st,key in rows:
                occupied.add((pc,n))
                refs[key]+=1
    for pc,n,st,key,target in records:
        if target and n.isdigit() and refs[key]==numbers[target,n]==1:
            streets[target,st].add(int(n))
    for pc,n,st,key,target in records:
        if not target or target==pc or not n.isdigit() or (target,n) in occupied:continue
        if refs[key]!=1 or numbers[target,n]!=1:continue
        others=streets[target,st]-{int(n)}
        if len(others)>=2 and min(abs(m-int(n)) for m in others)<=6:
            yield target,[n,st,key]
extra=[labels(Path('public/postcode-buildings.json')),labels(Path('public/scottish-address-nodes.json')),
       {'S12000011':labels(Path('public/east-renfrewshire-nodes.json'))}]
pairs=collections.defaultdict(list)
for code,file in re.findall(r"(\w\d{8}):\s*\(\)=>import\('\./([^/]+\.json)'\)",(base/'powys-map.ts').read_text()):
    pairs[code].append(file)
pending=collections.defaultdict(list)
for code,files in pairs.items():
    if len(files)!=2 or not (base/'map-postcodes'/f'{code}.json').exists():continue
    for pc,row in candidates(code,*files):pending[code,pc].append(row)
out=collections.defaultdict(dict)
with zipfile.ZipFile(sys.argv[1]) as archive:
    for prefix in sorted({re.match('[A-Z]+',pc)[0] for _,pc in pending}):
        for raw in archive.open(f'Data/multi_csv/ONSPD_NOV_2026_UK_{prefix}.csv'):
            row=raw.replace(b'"',b'').split(b',',14)
            area,pc=row[7].decode(),row[2].decode()
            if (area,pc) in pending and not row[4] and row[10]==b'0' and row[13]==b'1':
                out[area][pc]=pending[area,pc]
for code,data in sorted(out.items()):
    print(code,len(data),sum(map(len,data.values())),sorted(data,key=lambda pc:-len(data[pc]))[:2])
Path('public/map-postcode-labels.json').write_text(json.dumps({'buildings':json.dumps(out,sort_keys=True,separators=(',',':'))})+'\n')
