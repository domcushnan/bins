"""Build the pre-merger Surrey service areas from the November 2026 ONSPD."""
import csv
import hashlib
import io
import json
from pathlib import Path
import sys
import zipfile

SHA256 = 'a67733d8fc3b9b88426ae7b6b0c65ef1388e81a811638619ac481f2e0c1a42e8'
OUT = Path(__file__).resolve().parents[1] / 'src/lib/bins/surrey-postcodes.json'


def build(path):
    digest = hashlib.sha256()
    with open(path, 'rb') as data:
        for piece in iter(lambda: data.read(1024 * 1024), b''):
            digest.update(piece)
    if digest.hexdigest() != SHA256:
        raise ValueError('Use the November 2026 ONSPD archive specified in SURREY.md')
    groups = {f'E07000{i}': [] for i in range(207, 218)}
    seen = set()
    with zipfile.ZipFile(path) as archive:
        for name in archive.namelist():
            if not name.startswith('Data/multi_csv/') or not name.endswith('.csv') or name.endswith('_BT.csv'):
                continue
            with archive.open(name) as data:
                reader = csv.reader(io.TextIOWrapper(data, encoding='latin1'))
                headers = next(reader)
                district, ended, postcode = map(headers.index, ['lad26cd', 'doterm', 'pcds'])
                for row in reader:
                    code = row[district]
                    if code not in groups or row[ended].strip():
                        continue
                    pc = row[postcode].replace(' ', '')
                    if pc in seen:
                        raise ValueError('Duplicate postcode')
                    seen.add(pc)
                    groups[code].append(pc)
    if not all(groups.values()):
        raise ValueError('Missing district')
    for code, pcs in groups.items():
        print(code, len(pcs))
    print('Total', len(seen))
    result = {code: ' '.join(sorted(pcs)) for code, pcs in groups.items()}
    OUT.write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    build(sys.argv[1])
