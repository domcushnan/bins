"""Local change check for the OGL Domestic Waste Collections layer. No publishing."""
import collections, datetime as dt, fcntl, hashlib, json, os, pathlib, subprocess, sys
import urllib.error, urllib.parse, urllib.request
from zoneinfo import ZoneInfo

P=pathlib.Path
BASE='https://www.maps.north-ayrshire.gov.uk/arcgis/rest/services/AGOL/Open_Data_Portal2/FeatureServer/16/query'
FIELDS='CALENDAR,COLLECTION_DAY,BROWN_DAY,GREY_DATE,BLUE_DATE,PURPLE_DATE,BROWN_DATE'.split(',')
STORE=P.home()/'.bins-private'/'north-ayrshire'
OS_HASH='3289e7fdc073c99eaf8681d63e17e8c7'

def atomic(path,obj):
    tmp=path.with_suffix('.tmp')
    tmp.write_text(json.dumps(obj,sort_keys=True,separators=(',',':'))+'\n')
    tmp.replace(path)

def key(row):
    return tuple(row[k] for k in FIELDS)

def summary(groups,today):
    count=sum(groups.values())
    if not 65000<=count<=85000 or not 20<=len(groups)<=300:
        raise ValueError('unexpected source size')
    for route,n in groups.items():
        if not isinstance(n,int) or n<1 or route[0] not in {'1A','1B','2A','2B','3A','3B','Arran'}:
            raise ValueError('unrecognised group')
        for i,ms in enumerate(route[3:]):
            if ms is None and route[0]=='Arran' and i>=2:continue
            if not isinstance(ms,int):raise ValueError('missing date')
            days=(dt.datetime.fromtimestamp(ms/1000,dt.timezone.utc).date()-today).days
            if days < -2 or days > 63:raise ValueError('check data dates')
    rows=sorted(json.dumps([*route,n],separators=(',',':')) for route,n in groups.items())
    digest=hashlib.sha256('\n'.join(rows).encode()).hexdigest()
    return dict(records=count,groups=len(rows),digest=digest)

def aggregate(today):
    stats=[dict(statisticType='count',onStatisticField='OBJECTID',outStatisticFieldName='TOTAL')]
    query=dict(f='json',where='1=1',groupByFieldsForStatistics=','.join(FIELDS),
               returnGeometry='false',outStatistics=json.dumps(stats,separators=(',',':')))
    with urllib.request.urlopen(BASE+'?'+urllib.parse.urlencode(query),timeout=35) as res:
        data=json.load(res)
    if data.get('exceededTransferLimit') or data.get('error'):raise ValueError('incomplete aggregate')
    groups={}
    for f in data['features']:
        row=f['attributes']
        if key(row) in groups:raise ValueError('duplicate group')
        groups[key(row)]=row['TOTAL']
    return summary(groups,today)

def downloaded(work,today):
    return summary(collections.Counter(key(r) for f in (work/'data').glob('*.json')
                                       for r in json.loads(f.read_text())),today)

def action(state,source,today):
    if state.get('digest')!=source['digest']:return 'changed'
    if (today-dt.date.fromisoformat(state['built'])).days>=5:return 'recheck membership'
    return 'unchanged'

def validate(candidate,today):
    data=json.loads(candidate.read_text())
    if data['asOf']!=str(today):raise ValueError('stale build')
    seen=set()
    for row in data['points'].split(';'):
        lat,lon,i=map(int,row.split(','))
        if not (55300000<lat<56000000 and -5600000<lon<-4350000 and
                0<=i<len(data['schedules'])) or (lat,lon) in seen:
            raise ValueError('check map points')
        seen.add((lat,lon))
    if not 55000<=len(seen)<=80000:raise ValueError('check map size')
    return len(seen)

def run(store,today):
    statefile=store/'state.json'
    state=json.loads(statefile.read_text())
    source=aggregate(today)
    reason=action(state,source,today)
    status=dict(source,checked=str(today),result=reason)
    if reason!='unchanged':
        work=store/('work-'+str(today))
        work.mkdir(exist_ok=True)
        archive=store/'uprn.zip'
        digest=hashlib.md5()
        with archive.open('rb') as f:
            for chunk in iter(lambda:f.read(1048576),b''):digest.update(chunk)
        if digest.hexdigest()!=OS_HASH:raise ValueError('verify OS edition')
        target=work/'uprn.zip'
        if not target.exists():os.link(archive,target)
        candidate=work/'candidate.json'
        subprocess.run([sys.executable,str(store/'north-ayrshire.py'),str(work),'--output',str(candidate)],
                       check=True,timeout=1200)
        if downloaded(work,today)!=source:raise ValueError('source changed during download')
        points=validate(candidate,today)
        candidate.replace(store/'candidate.json')
        atomic(statefile,dict(source,built=str(today),points=points))
        # Discard only the temporary public pages of this successful run.
        for page in (work/'data').glob('[0-9]'*6+'.json'):page.unlink()
        target.unlink()
        status['points']=points
    status['review_pending']=(store/'candidate.json').exists()
    return status

def main():
    os.umask(0o077)
    now=dt.datetime.now(ZoneInfo('Europe/London'))
    with (STORE/'check.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        try:
            status=run(STORE,now.date())
        except Exception as exc:
            atomic(STORE/'status.json',dict(checked=str(now.date()),result='failed',error=type(exc).__name__))
            raise
        atomic(STORE/'status.json',status)
        print(json.dumps(status))

if __name__=='__main__':main()
