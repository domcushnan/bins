"""Local Chrome comparison for the nine existing Rother samples. Never publishes."""
import datetime as dt
import hashlib
import json
from pathlib import Path
import re
import sys
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1] / 'src/lib/bins'
POSTCODES = ('TN33 0BD', 'TN40 1SX', 'TN40 2RA', 'TN40 2GR', 'TN31 7BH', 'TN36 4LP', 'TN5 7FE', 'TN31 6ST', 'TN35 4BN')
URL = 'https://www.rother.gov.uk/whenismybinday'
LONDON = ZoneInfo('Europe/London')
SERVICES = {'refuse': 'general', 'food waste': 'food', 'recycling': 'recycling'}


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()[:32]


def unique(rows):
    row, = rows
    return row


def normal(value):
    return ' '.join(value.lower().split())


def offered_index(options, building, postcode):
    number, street, ref = building
    address = normal(number + ' ' + street)
    index = unique(i for i, (value, _) in enumerate(options) if value == ref)
    parts = [normal(s) for s in options[index][1].split(',')]
    if parts[0] != address or parts[-1] != normal(postcode):
        raise ValueError('changed label')
    return index


def parse_events(body, today):
    # Require one unambiguous published visit per service. Validate even a
    # printed year and weekday against a short London-local date window.
    fields = re.findall(r'(?i)\b(refuse|food waste|recycling|garden waste):', body)
    if sorted(v.lower() for v in fields) != sorted(SERVICES):
        raise ValueError('changed service list')
    dates = []
    for name, kind in SERVICES.items():
        match = re.search(r'(?i)\b' + name + r':\s*([a-z]+day) (\d{1,2})(?:st|nd|rd|th)? ([a-z]+)\b(?:[ ,]+(\d{4})\b)?', body)
        if not match:
            raise ValueError('unrecognised date')
        weekday, day, month, year = match.groups()
        dates.append([unique(
            d.isoformat() for d in (today + dt.timedelta(days=i) for i in range(43))
            if d.day == int(day) and d.strftime('%B').lower() == month.lower()
            and d.strftime('%A').lower() == weekday.lower() and (not year or int(year) == d.year)
        ), kind])
    return sorted(dates)


def lookup(page, pc, building):
    def success(response):
        if not response or not response.ok:
            raise RuntimeError('form unavailable')

    success(page.goto(URL, wait_until='domcontentloaded'))
    page.wait_for_timeout(1500)
    cookie = page.locator('#cookie-popup-required')
    if cookie.is_visible():
        cookie.click()
    page.locator('#postcodeSearch').fill(pc)
    with page.expect_response('**/admin-ajax.php') as response:
        page.locator('#postcodeSearchButton').click()
    success(response.value)
    picker = page.locator('.find-my-nearest-holder select:visible')
    picker.wait_for()
    options = picker.locator('option').evaluate_all('els=>els.map(e=>[e.value,e.textContent])')
    index = offered_index(options, building, pc)
    picker.select_option(index=index)
    page.wait_for_timeout(800)
    if picker.input_value() != building[2]:
        raise ValueError('selection changed')
    with page.expect_response('**/admin-ajax.php') as result:
        page.locator('.find-my-nearest-holder button:visible').filter(has_text=re.compile('^Search$')).click()
    success(result.value)
    page.wait_for_timeout(1800)
    stamp = dt.datetime.now(dt.timezone.utc)
    events = parse_events(page.locator('body').inner_text(), stamp.astimezone(LONDON).date())
    return stamp.strftime('%Y-%m-%dT%H:%M:%S.000Z'), events


def sources():
    prior = json.loads((ROOT / 'rother-checked.json').read_text())
    buildings = json.loads(json.loads((ROOT / 'E07000064-buildings.json').read_text())['buildings'])
    extra = ROOT.parents[2] / 'public/postcode-buildings.json'
    supplemental = json.loads(json.loads(extra.read_text())['buildings'])['E07000064']
    for pc in POSTCODES:
        key = prior[pc]['key']
        homes = buildings.get(pc, []) + supplemental.get(pc, [])
        building = unique(set(tuple(row) for row in homes if digest(pc + '/' + row[2]) == key))
        number, street, ref = building
        label = digest(ref + '/' + number + ' ' + street + ', ' + pc)
        if prior[pc]['label'] != label:
            raise ValueError('review building')
        yield pc, prior[pc], building, label


def due(previous, today):
    events = previous.get('events')
    return not events or any(dt.date.fromisoformat(day) < today for day, _ in events)


def main(due_only=False, output=None):
    if output and output.exists():
        raise FileExistsError()
    targets = list(sources())
    candidate = {pc: previous for pc, previous, _, _ in targets}
    if due_only:
        today = dt.datetime.now(LONDON).date()
        targets = [row for row in targets if due(row[1], today)]
        if not targets:
            print(json.dumps(dict(checked=0, changed=0)))
            return 0
    from playwright.sync_api import sync_playwright
    changed = 0
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome')
        for pc, previous, building, label in targets:
            key = previous['key']
            page = browser.new_page()
            page.set_default_timeout(20000)
            checked, events = lookup(page, pc, building)
            candidate[pc] = dict(key=key, label=label, checked=checked, events=events)
            different = events != previous['events']
            changed += int(different)
            print(json.dumps(dict(postcode=pc, checked=checked, dates_changed=different, events=events)), flush=True)
            if pc != targets[-1][0]:
                page.wait_for_timeout(5500)
            page.close()
        browser.close()
    if output:
        with output.open('x') as f:
            json.dump(candidate, f, indent=2)
            f.write('\n')
    print(json.dumps(dict(checked=len(targets), changed=changed)))
    return 1 if changed else 0


if __name__ == '__main__':
    args = sys.argv[1:]
    due_only = args[:1] == ['--due']
    if due_only:
        args = args[1:]
    if len(args) > 1 or any(arg.startswith('-') for arg in args):
        sys.exit('Usage: rother_check.py [--due] [new-candidate.json]')
    try:
        sys.exit(main(due_only, Path(args[0]) if args else None))
    except Exception as error:
        # Browser errors may contain offered addresses. Never log them.
        print(json.dumps(dict(stopped=True, reason=type(error).__name__)), file=sys.stderr)
        sys.exit(2)
