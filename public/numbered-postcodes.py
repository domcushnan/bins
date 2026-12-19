"""Audit the postcode of numbered offers against ONSUD September 2026 E128.
Run from the bins repository with python3 public/numbered-postcodes.py path/to/ONSUD.zip.
"""
import re,json,zipfile,collections,pathlib,sys
base=pathlib.Path('src/lib/bins')
layers=dict(re.findall(r"(\w{9}):\(\)=>import\('\./([^']+\.json)'",(base/'powys-map.ts').read_text().split("const buildingSources={")[1].split("};")[0]))
wanted={}
old={}
for g,f in layers.items():
 old[g]=json.loads(json.load(open(base/f))['buildings'])
 for pc,rows in old[g].items():
  for _,_,i in rows:wanted[i.encode()]=None
with zipfile.ZipFile(sys.argv[1]) as z:
 names=[name for name in z.namelist() if re.fullmatch('Data/ONSUD_E128_SEP_2026_[A-Z]{2}[.]csv',name)]
 assert len(names)==11
 for filename in names:
  with z.open(filename) as f:
   fields=f.readline().decode('utf-8-sig').split(',')
   assert [fields[i] for i in (0,3,6)]==['UPRN','PCDS','LAD26CD']
   for line in f:
    key=line.split(b',',1)[0]
    if key in wanted:
     _,_,_,pc,_,_,lad,_=line.split(b',',7)
     v=pc.decode().strip(),lad.decode()
     wanted[key]=v if wanted[key] in (v,None) else ('','')
directory={k.decode():list(v) if v else None for k,v in wanted.items()}
updates={}
for g,f in layers.items():
    data=old[g]
    incoming=collections.Counter((directory[i][0],n) for rows in data.values() for n,_,i in rows if directory[i])
    moves=[]
    for pc,rows in data.items():
        for n,s,i in rows:
            target=directory[i]
            if not target or target[1]!=g or not target[0] or target[0]==pc:continue
            dest=target[0]
            alt=data.get(dest,[])
            if any(num==n for num,_,_ in alt) or incoming[dest,n]!=1:continue
            peers=[int(num) for num,st,j in alt if st==s and directory[j]==target]
            if len(peers)<2 or min(abs(int(n)-x) for x in peers)>6:continue
            moves.append([pc,dest,i])
    if moves:updates[g]=moves
out=pathlib.Path('public/numbered-postcodes.json')
out.write_text(json.dumps(updates,separators=(',',':'))+'\n')
print(len(updates),sum(map(len,updates.values())))
moved={i for moves in updates.values() for _,_,i in moves}
review=sorted(i for g,d in old.items() for pc,rows in d.items() for _,_,i in rows
              if i not in moved and directory[i] and directory[i][0] and directory[i]!=[pc,g])
pathlib.Path('public/numbered-review.json').write_text(json.dumps(review,separators=(',',':'))+'\n')
print(len(review))
