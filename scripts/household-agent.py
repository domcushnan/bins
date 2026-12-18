"""Generate a per-user macOS launchd job. No credentials or publication."""
import os
import sys
import plistlib
import shutil
from pathlib import Path

root = Path(__file__).resolve().parents[1]
store = Path(os.environ.get('BINS_STORE_DIR') or Path.home() / '.bins-private').resolve()
node = shutil.which('node')
if not node or not (store / 'selected.json').is_file():
    raise SystemExit('Select a household first and make Node available on PATH.')
target = store / 'com.domcushnan.bins.household.plist'
mode = 'refresh-saved' if '--saved' in sys.argv else 'refresh'
job = {
    'Label': target.stem,
    'ProgramArguments': [node, '--import', 'tsx', 'scripts/sync-household.ts', mode],
    'WorkingDirectory': str(root),
    'EnvironmentVariables': {'BINS_STORE_DIR': str(store), 'NODE_ENV': 'development',
                             'BINS_LOCAL_LOOKUP': '1', 'BINS_BACKGROUND': '1', 'PATH': str(Path(node).parent) + ':/usr/bin:/bin'},
    'StartCalendarInterval': {'Hour': 7, 'Minute': 15},
    'StandardOutPath': str(store / 'refresh.log'),
    'StandardErrorPath': str(store / 'refresh-errors.log'),
    'ProcessType': 'Background',
}
with target.open('wb') as output:
    plistlib.dump(job, output)
target.chmod(0o600)
print(target)
