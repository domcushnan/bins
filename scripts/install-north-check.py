"""Prepare a per-user launch agent using a reviewed North Ayrshire build."""
import os, plistlib, shutil, sys
from north_check import P, STORE, atomic, downloaded, validate, dt, json

os.umask(0o077)
source=P(sys.argv[1]).resolve()
scripts=P(__file__).resolve().parent
published=scripts.parent/'src/lib/bins/north-ayrshire-data.json'
release=dt.date.fromisoformat(json.loads(published.read_text())['asOf'])
state=dict(downloaded(source,release),built=str(release),points=validate(published,release))
label='com.domcushnan.bins.north-ayrshire'
plist=P.home()/'Library/LaunchAgents'/(label+'.plist')
if plist.exists() or STORE.exists():raise SystemExit('Existing job or state found. No changes made.')
STORE.mkdir(parents=True,mode=0o700)
for f in ['north_check.py','north-ayrshire.py']:
    shutil.copy2(scripts/f,STORE/f)
shutil.copyfile(source/'uprn.zip',STORE/'uprn.zip')
atomic(STORE/'state.json',state)
job=dict(Label=label,WorkingDirectory=str(STORE),ProcessType='Background',
         ProgramArguments=['/usr/bin/python3',str(STORE/'north_check.py')],
         StartCalendarInterval=dict(Hour=6,Minute=10),
         StandardOutPath=str(STORE/'check.log'),StandardErrorPath=str(STORE/'error.log'))
plist.parent.mkdir(parents=True,exist_ok=True)
with plist.open('xb') as stream:plistlib.dump(job,stream)
print(plist)
