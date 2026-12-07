"""Add verified legacy tasks to a private AP World written-practice manifest."""

import argparse
import json
import re
from collections import Counter
from pathlib import Path
from urllib.parse import urlparse

REVIEWED = Path(__file__).resolve().parents[2] / 'docs/content/ap-world-history/released-questions.json'
RELEASED_ID = re.compile(r'world-(20\d{2})(?:-set([12]))?-(saq|dbq|leq)-([1-4])')
UNITS = set(map(str, range(1, 10)))


def read_json(filename):
    return json.loads(filename.read_text(encoding='utf-8'))


def release_key(entry):
    return entry['year'], entry.get('set'), entry['activity'], entry['number']


def official_pdf(value, archived):
    if value in archived:
        return True
    url = urlparse(value)
    return (
        url.scheme == 'https' and url.netloc == 'apcentral.collegeboard.org' and
        url.path.startswith('/media/pdf/') and url.path.endswith('.pdf') and
        not (url.query or url.fragment)
    )


def reviewed_entry(item_id, question, archived):
    match = RELEASED_ID.fullmatch(item_id)
    if not match:
        raise ValueError(f'Invalid release ID: {item_id}')
    year, form, activity, number = match.groups()
    unit = str(question['unit'])
    if unit not in UNITS:
        raise ValueError(f'Invalid unit for {item_id}: {unit}')
    for url_key, page_key in (('questionUrl', 'questionPage'), ('rubricUrl', 'rubricPage')):
        page = question[page_key]
        if not official_pdf(question[url_key], archived) or type(page) is not int or not 1 <= page <= 999:
            raise ValueError(f'Invalid source for {item_id}: {url_key}')
    parts = [part['label'] for part in question['parts']]
    if parts != (['A', 'B', 'C'] if activity == 'saq' else ['Essay']):
        raise ValueError(f'Invalid question parts for {item_id}')
    return unit, {
        'id': item_id,
        'activity': activity,
        'origin': 'college_board_released',
        'label': question['title'],
        'year': int(year),
        **({'set': int(form)} if form else {}),
        'number': int(number),
        **{key: question[key] for key in ('questionUrl', 'questionPage', 'rubricUrl', 'rubricPage')},
    }


def expand(manifest, reviewed, archived):
    if manifest.get('schemaVersion') != 1 or manifest.get('course') != 'world' or set(manifest['units']) != UNITS:
        raise ValueError('Expected a version 1 AP World manifest with all nine units')

    ids = {}
    keys = set()
    for unit_number, unit in manifest['units'].items():
        if 'essay' in unit:
            if 'essays' in unit:
                raise ValueError(f'Unit {unit_number} has both essay formats')
            unit['essays'] = [unit.pop('essay')]
        for entry in [*unit['saqs'], *unit['essays']]:
            item_id = entry['id']
            if item_id in ids:
                raise ValueError(f'Duplicate existing ID: {item_id}')
            ids[item_id] = (unit_number, entry)
            if entry['origin'] == 'college_board_released':
                key = release_key(entry)
                if key in keys:
                    raise ValueError(f'Duplicate existing release question: {key}')
                keys.add(key)

    added = Counter()
    for item_id, question in reviewed.items():
        if 'unit' not in question:
            continue
        unit, entry = reviewed_entry(item_id, question, archived)
        if item_id in ids:
            if ids[item_id] != (unit, entry):
                raise ValueError(f'Reviewed data disagrees with existing ID: {item_id}')
            continue
        key = release_key(entry)
        if key in keys:
            raise ValueError(f'Question already exists under another ID: {key}')
        bucket = 'saqs' if entry['activity'] == 'saq' else 'essays'
        manifest['units'][unit][bucket].append(entry)
        keys.add(key)
        ids[item_id] = (unit, entry)
        added[entry['activity']] += 1
    return added


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('manifest', type=Path, help='path to the existing private unit-written-links.json')
    parser.add_argument('output', type=Path, help='path for a separate expanded manifest')
    args = parser.parse_args()
    manifest = read_json(args.manifest)
    archived = frozenset(read_json(REVIEWED.with_name('archived-pdf-links.json')))
    added = expand(manifest, read_json(REVIEWED), archived)
    with args.output.open('x', encoding='utf-8') as output:
        json.dump(manifest, output, ensure_ascii=False, indent=2)
        output.write('\n')
    print(f'Added {added.total()} tasks: {dict(added)}')


if __name__ == '__main__':
    main()
