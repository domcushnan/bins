"""Compare Leeds OGL publications locally. Never write to the deployed data file."""
import argparse
import datetime as dt
import json
from email.utils import parsedate_to_datetime
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory
from urllib.request import Request, urlopen
from leeds_open import compile_data

ROOT=Path(__file__).resolve().parents[1]
FILES={k:f'https://opendata.leeds.gov.uk/downloads/bins/dm_{k}.csv' for k in ('premises','jobs')}


def publication(response):
    return parsedate_to_datetime(response.headers['Last-Modified']).date()


def calendars(data):
    schedules=json.loads(data['schedules'])
    return {(pc,street,n):schedules[i] for pc,(street,homes) in json.loads(data['streets']).items()
            for n,i in homes.items()}


def compare(old,new):
    a,b=map(calendars,(old,new))
    def shared(rows):
        return [v for v in rows if new['published']<=v[0]<=old['end']]
    return dict(added=len(b.keys()-a),removed=len(a.keys()-b),
                changed=sum(shared(a[k])!=shared(b[k]) for k in a.keys() & b.keys()))


def check(candidate):
    current=ROOT/'src/lib/bins/leeds-open.json'
    if candidate.exists() or candidate.resolve()==current.resolve():
        raise ValueError('Choose an unused candidate path outside the deployed data')
    old=json.loads(current.read_text())
    stamps=set()
    for url in FILES.values():
        with urlopen(Request(url, method='HEAD'),timeout=30) as response:
            stamps.add(publication(response))
    if len(stamps)!=1:
        raise ValueError('Inconsistent publication dates')
    stamp=stamps.pop()
    if stamp.isoformat()==old['published']:
        return dict(status='unchanged',published=stamp.isoformat())
    if stamp.isoformat()<old['published'] or stamp>dt.datetime.now(dt.timezone.utc).date():
        raise ValueError('Unexpected publication date')
    with TemporaryDirectory() as folder:
        for name,url in FILES.items():
            with urlopen(url,timeout=120) as response, (Path(folder)/(name+'.csv')).open('wb') as output:
                if publication(response)!=stamp or response.status!=200:
                    raise ValueError('Publication changed during download')
                shutil.copyfileobj(response,output)
                if output.tell()!=int(response.headers['Content-Length']):
                    raise ValueError('Truncated export')
        new=compile_data(Path(folder),stamp)
    changes=compare(old,new)
    with candidate.open('x') as out:
        out.write(json.dumps(new,separators=(',',':'))+'\n')
    return dict(status='review',published=new['published'],**changes)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('candidate',type=Path)
    print(json.dumps(check(parser.parse_args().candidate)))
