"""Offline Leeds council export compiler. No API key, database or network."""
import csv
import datetime as dt
import json
import re
from collections import defaultdict
from pathlib import Path


def records(path, fields):
    with open(path, encoding='cp1252', newline='') as stream:
        for row in csv.reader(line.replace('\x00','') for line in stream):
            if len(row) != fields or not row[0].isdigit():
                raise ValueError('Unexpected export format')
            yield [s.strip() for s in row]


def compile_data(folder, publication):
    groups = defaultdict(list)
    ids = set()
    for key, unit, number, street, _, _, pc in records(folder/'premises.csv', 7):
        if key in ids:
            raise ValueError('Duplicate premises key')
        ids.add(key)
        groups[pc].append((key, unit, number, street))
    candidates = {}
    for pc, rows in groups.items():
        if not re.fullmatch(r'LS\d{1,2} \d[A-Z]{2}', pc) or pc.startswith(('LS22 ', 'LS23 ')):
            continue
        if len({row[3] for row in rows}) != 1 or len({row[2] for row in rows}) != len(rows):
            continue
        if not re.fullmatch("[A-Z][A-Z '-]{2,64}", rows[0][3]):
            continue
        if all(not unit and re.fullmatch('[1-9][0-9]{0,3}', n) for _,unit,n,_ in rows):
            candidates[pc] = rows
    jobs = {key:set() for rows in candidates.values() for key,_,_,_ in rows}
    days = {}
    excluded = set()
    for key, colour, day in records(folder/'jobs.csv', 3):
        if day not in days:
            days[day] = dt.datetime.strptime(day, '%d/%m/%y').date()
        if key not in jobs:
            continue
        # Brown does not distinguish a combined food trial from garden waste.
        if colour not in ('GREEN','BLACK'):
            excluded.add(key)
        else:
            jobs[key].add((days[day].isoformat(), colour[0]))
    start, end = min(days.values()), max(days.values())
    if start != publication or not 75 <= (end-start).days <= 100:
        raise ValueError('Check export age and date window')
    # Complex rounds can have additional services missing from the export.
    # Only use the fast path for complete alternating household postcode groups.
    def ordinary(key):
        dates=sorted(jobs[key])
        return 12 <= len(dates) <= 14 and all(
            a != b and 5 <= (dt.date.fromisoformat(y)-dt.date.fromisoformat(x)).days <= 10
            for (x,a),(y,b) in zip(dates,dates[1:]))

    schedules = {}
    index = {}
    for pc, rows in sorted(candidates.items()):
        if any(key in excluded or not ordinary(key) or
               min(d for d,_ in jobs[key]) > (start+dt.timedelta(days=15)).isoformat() or
               max(d for d,_ in jobs[key]) < (end-dt.timedelta(days=15)).isoformat()
               for key,_,_,_ in rows):
            continue
        numbers = {}
        for key, _, number, street in sorted(rows,key=lambda r:int(r[2])):
            visits = tuple(sorted(jobs[key]))
            numbers[number] = schedules.setdefault(visits,len(schedules))
        index[pc] = [street,numbers]
    if not index:
        raise ValueError('Empty export')
    return dict(published=start.isoformat(), end=end.isoformat(), schedules=json.dumps(list(schedules),separators=(',',':')),
                streets=json.dumps(index,separators=(',',':')))


if __name__=='__main__':
    import argparse
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('folder',type=Path)
    cli.add_argument('published',type=dt.date.fromisoformat)
    cli.add_argument('output',type=Path)
    args=cli.parse_args()
    result=compile_data(args.folder,args.published)
    index=json.loads(result['streets'])
    print('Postcodes',len(index),'numbered homes',sum(len(r[1]) for r in index.values()),
          'schedules',len(json.loads(result['schedules'])),'last date',result['end'])
    args.output.write_text(json.dumps(result,separators=(',',':'))+'\n')
