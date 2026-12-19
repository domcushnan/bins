# North Ayrshire. Run numbered-buildings.py for S12000021, then pass
# that output, November 2026 ONSPD zip, council snapshot and output path.
# ODbL v1. See numbered-buildings.py for source credits.
import csv,sys,json,hashlib,zipfile
from pathlib import Path
inputs,archive,council,destination=map(Path,sys.argv[1:])
points=json.loads(inputs.read_text())
coords={tuple(map(int,row.split(',')[:2])) for row in json.loads(council.read_text())['points'].split(';')}
with zipfile.ZipFile(archive) as z:
    areas={r['pcds'] for f in z.namelist() if f.startswith('Data/multi_csv/') and f.endswith(('_KA.csv','_PA.csv'))
        for r in csv.DictReader(line.decode() for line in z.open(f))
        if r['lad26cd']=='S12000021' and r['usrtypind']=='0' and not r['doterm'] and r['gridind']=='1'}
# Number and street did not match the same council offer on 19 December.
# Keep these locations unlabelled, never substitute a different building.
skip=['04329ac4bcac376e96d60c17c2ac9cb0c25e3cbabaa3c26832d40a23486dfaee', '1b132d88cae827f14918a55ee83f15e076b32a99631358f4a7ac2d620edac90f', '3107f6475ed99c9414da0f0d3717f3178f76e5439de87a15ce70e82ffd8e8b8d', '81bff392d6205e1c3def3a6a994d6ff167e4813b0884837902a9e0c85bf09964', '8e38ef428c27f893f1ebfec00f9aaa1b79306219d899bb906b766d5acb0c73ed', 'a4c99063546688a31526364506f7b70dd5d8886c0657b7b88e316208855b2a08', 'edd804b6b50b303d89751a48eb4f245b51a527f2f1264a759dbd4e9782462efc']
result={}
for pc,rows in points.items():
    if pc not in areas:
        continue
    clean=[]
    for y,x,name in rows:
        if (y,x) not in coords:
            continue
        if hashlib.sha256(f'na-{y}-{x}'.encode()).hexdigest() in skip:
            name=''
        clean.append((y,x,name))
    names=[s.casefold() for _,_,s in clean if s]
    if len(names)!=len(set(names)):
        raise ValueError('Ambiguous address label')
    if clean:
        result[pc]=clean
print('postcodes',len(result),'points',sum(map(len,result.values())),'labels',sum(bool(s) for rows in result.values() for _,_,s in rows))
destination.write_text(json.dumps({'points':json.dumps(result,separators=(',',':'))})+'\n')
