"""Select postcode suggestions with ONSPD November 2026 and ONSUD September 2026.
Usage: python exton.py ons.zip ud.zip
No point, reference or household exported.
"""
import sys,zipfile,collections
district=b'E06000017'
village=b'E63009598'
parish=b'E04012470'
active=set()
with zipfile.ZipFile(sys.argv[1]) as z:
 for name in z.namelist():
  if not name.startswith('Data/multi_csv/') or not name.endswith('LE.csv'):continue
  for row in z.open(name):
   if district not in row:continue
   _,_,pc,_,end,_,_,code,_,_,kind,_,_,quality,_=row.replace(b'"',b'').split(b',',14)
   if code==district and not end and kind==b'0' and quality==b'1':active.add(pc)
groups=collections.defaultdict(list)
with zipfile.ZipFile(sys.argv[2]) as z:
 for name in z.namelist():
  if not name.startswith('Data/ONSUD_') or not name.endswith('.csv'):continue
  for row in z.open(name):
   if b',LE15 ' not in row:continue
   fields=row.split(b',')
   pc=fields[3]
   if pc in active:groups[pc].append(fields[6]==district and fields[8]==parish and fields[22]==village)
selected=sorted(pc.decode().replace(' ','') for pc,flags in groups.items() if len(flags)>=5 and all(flags))
print(len(active),len(selected),sum(len(groups[p]) for p in groups if p.decode().replace(' ','') in selected))
print(' '.join(selected))
