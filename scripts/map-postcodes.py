"""Join existing OS Open UPRN layers to ONSUD E128 (GB, September 2026).

Run from bins with python3 scripts/map-postcodes.py path/to/ONSUD.zip.
Source: Office for National Statistics licensed under the Open Government Licence v.3.0
Contains OS data © Crown copyright and database right 2026
Contains Royal Mail data © Royal Mail copyright and Database right 2026
Contains GeoPlace data © Local Government Information House Limited copyright and database right 2026
"""
import array, base64, collections, hashlib, json, pathlib, re, sys, zipfile

base=pathlib.Path('src/lib/bins')
source=(base/'powys-map.ts').read_text().split('const layers={',1)[1].split('};',1)[0]
layers=dict(re.findall(r"(\w{9}):\(\)=>import\('\./([^']+\.json)'\)",source))
assert layers.get('W06000023')=='powys-points.json'
wanted={code.encode():{} for code in layers}
with zipfile.ZipFile(sys.argv[1]) as archive:
    names=sorted(n for n in archive.namelist() if re.fullmatch('Data/ONSUD_E128_SEP_2026_[A-Z]{2}[.]csv',n))
    assert len(names)==11
    for name in names:
        with archive.open(name) as src:
            fields=src.readline().decode('utf-8-sig').split(',')
            assert [fields[i] for i in (0,3,6)]==['UPRN','PCDS','LAD26CD']
            for line in src:
                key,_,_,pc,_,_,lad,_=line.split(b',',7)
                if lad not in wanted:continue
                pc=pc.strip().upper()
                if not re.fullmatch(rb'[A-Z]{1,2}[0-9][0-9A-Z]? [0-9][A-Z]{2}',pc):continue
                group=wanted[lad]
                if group.setdefault(key,pc)!=pc: group[key]=b''
        print(name,flush=True)

dest=base/'map-postcodes'
dest.mkdir(exist_ok=True)
for code,file in layers.items():
    raw=json.loads((base/file).read_text())['points']
    group=wanted.pop(code.encode())
    matches=[group.get(row.rsplit(',',1)[1].encode(),b'') for row in raw.split(';')]
    counts=collections.Counter(matches)
    count=len(matches)-counts[b'']
    assert count>0 and len(counts)<65536
    codes=sorted(set(counts)-{b''})
    keys={v:i for i,v in enumerate(codes,1)}
    ids=array.array('H',(keys.get(v,0) for v in matches))
    if sys.byteorder!='little':ids.byteswap()
    payload=dict(sha256=hashlib.sha256(raw.encode()).hexdigest(),codes=b','.join(codes).decode(),index=base64.b64encode(ids.tobytes()).decode())
    (dest/(code+'.json')).write_text(json.dumps(payload,separators=(',',':'))+'\n')
    print(code,len(matches),count,len(codes),flush=True)
