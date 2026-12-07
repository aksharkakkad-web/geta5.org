#!/usr/bin/env python3
"""Offline dry-run adapter: editorial topic files -> V2 runtime study package.

Reads the canonical editorial manifest (CURRENT-CONTENT.json), resolves each topic's
recorded pin chain (Unit 1 topic packages, core-20 catalogs, rolling final catalogs),
verifies every hash, and converts the guide, core MCQs and vocabulary into the runtime
contract in lib/v2/study-types.ts. It never drafts teaching material, never sets
publicationApproved, and refuses to write into the app's active content folders.
Items the runtime cannot represent faithfully are held one by one and reported instead
of being approximated; a broken pin chain fails the whole topic.
"""
import argparse
import hashlib
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_MANIFEST = 'docs/content/ap-world-history/production/CURRENT-CONTENT.json'
COURSE_KEYS = {'ap-world-history': 'world'}
ITEM_KEY = re.compile(r'^[a-z0-9][a-z0-9._:-]{0,119}$', re.I)
ANCHOR = re.compile(r'^<a id="([^"]+)"></a>$')
HEADING = re.compile(r'^## (.+)$')
TUTOR = re.compile(r'^\*\*Talk to a tutor about this (?:concept|topic):\*\*\s*(.+)$')
RAW_HTML = re.compile(r'</?[A-Za-z][^>]*>')
URL = re.compile(r'https://[^\s;]+')
# Guide tables: only the canonical pipe form the editorial guides use. Anything else fails closed.
TABLE_LINE = re.compile(r'^\|.*\|$')
BLOCK_CELL = re.compile(r'^(?:#{1,6}\s|>|[-+*]\s|\d+[.)]\s|```|~~~)')
# MCQ table stimuli render as literal text plus **bold**, so a numbered cell ("1. First city") stays literal there.
STIMULUS_BLOCK_CELL = re.compile(r'^(?:#{1,6}\s|>|[-+*]\s|```|~~~)')
BOLD = re.compile(r'\*\*[^*\n]+\*\*')
OTHER_INLINE = re.compile(r'`|\]\(|\*[^*\s][^*\n]*\*|\*\*|(?<!\w)_[^_\n]+_(?!\w)|(?m:^#)|<[A-Za-z/!]')
HTML_TEXT = r'[^<>&|\n]+'
HTML_TABLE = re.compile(rf'<table><caption>({HTML_TEXT})</caption><thead><tr>((?:<th>{HTML_TEXT}</th>)+)</tr></thead>'
                        rf'<tbody>((?:<tr>(?:<td>{HTML_TEXT}</td>)+</tr>)+)</tbody></table>((?:<p>{HTML_TEXT}</p>)*)')
MAX_TABLE_COLUMNS = 6
# Keys a link-only practice reference may carry. Task text, sources and rubrics are never copied.
OFFICIAL_REFERENCE_HOSTS = ('apcentral.collegeboard.org',)  # mirrors lib/v2/study-types.ts
REFERENCE_KEYS = {'id', 'activity', 'label', 'questionUrl', 'rubricUrl', 'questionPage', 'rubricPage', 'maxPoints'}
# Vocab modes whose card is a prompt with one typed canonical answer (the runtime vocab contract).
TYPED_RECALL_MODES = {'definition_to_term', 'significance_to_person', 'significance_to_event', 'significance_to_case', 'name_to_formula'}
WRITTEN_ACTIVITIES = ('saq', 'dbq', 'leq')
TABLE_STIMULUS_REASON = ('Markdown table inside a stimulus not typed as a table: the runtime would show it as raw pipes')


class AdapterError(ValueError):
    pass


def require(condition, message):
    if not condition:
        raise AdapterError(message)


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def pinned(root, rel, expected, label):
    require(isinstance(rel, str) and rel and isinstance(expected, str) and len(expected) == 64,
            f'{label}: no recorded path/sha256 pin for {rel!r}')
    path = Path(root) / rel
    require(path.is_file(), f'{label}: missing {rel}')
    actual = sha256(path)
    require(actual == expected, f'{label}: sha256 mismatch for {rel} ({actual} != {expected})')
    return path


def load(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def item_id(value, label):
    require(isinstance(value, str) and ITEM_KEY.match(value), f'{label}: invalid stable ID {value!r}')
    return value


def nonempty(value):
    return isinstance(value, str) and bool(value.strip())


def slug(title):
    return re.sub(r'[^a-z0-9]+', '-', title.lower()).strip('-')


def plain(text):
    return text.replace('**', '').strip()


def topic_sort_key(topic):
    return tuple(int(part) for part in topic.split('.'))


class Pins:
    """Records every input file with its hash and the record that pinned it."""

    def __init__(self, root):
        self.root = Path(root)
        self.inputs = {}

    def rel(self, path):
        return str(Path(path).resolve().relative_to(self.root.resolve()))

    def track(self, label, path, by=None):
        record = {'path': self.rel(path), 'sha256': sha256(path), **({'pinned_by': by} if by else {})}
        previous = self.inputs.get(label)
        require(previous is None or previous['path'] == record['path'], f'input label {label!r} names two files')
        self.inputs[label] = record
        return path

    def pin(self, label, rel, expected, by):
        return self.track(label, pinned(self.root, rel, expected, by), by)

    # convert_saq and the written-adapter seam receive this callable: track(label, path)
    def tracker(self, by):
        return lambda label, path: self.track(label, path, by)


# ---------------------------------------------------------------------------- guide

def table_cells(line, label, block_cell=BLOCK_CELL):
    require(TABLE_LINE.match(line) and '\\|' not in line, f'{label}: table row is not a plain "| cell | cell |" line')
    cells = [cell.strip() for cell in line[1:-1].split('|')]
    require(all(cells) and line == '| ' + ' | '.join(cells) + ' |', f'{label}: table row is not in canonical "| cell | cell |" form')
    require(not any(block_cell.match(cell) for cell in cells), f'{label}: table cell starts with block Markdown')
    return cells


def delimiter_forms(count):
    """The two unaligned GFM delimiter spellings the editorial guides use: |---|---| and | --- | --- |."""
    return ('|' + '---|' * count, '| ' + ' | '.join(['---'] * count) + ' |')


def compact_delimiters(text):
    return '\n'.join('|' + '---|' * line.count('---') if line in delimiter_forms(line.count('---')) else line
                     for line in text.split('\n'))


def serialize_blocks(blocks):
    parts = []
    for block in blocks:
        if block['type'] == 'markdown':
            parts.append(block['markdown'])
            continue
        lines = ['| ' + ' | '.join(block['columns']) + ' |', delimiter_forms(len(block['columns']))[0]]
        lines += ['| ' + ' | '.join(row) + ' |' for row in block['rows']]
        parts.append('\n'.join(lines))
    return '\n\n'.join(parts)


def guide_blocks(body, key, block_cell=BLOCK_CELL):
    """Return structured blocks when the section has a table, else None. The split must round-trip exactly."""
    label = f'guide section {key!r}'
    lines = body.split('\n')
    if not any(line.startswith('|') for line in lines):
        return None
    blocks, prose, index = [], [], 0

    def flush():
        text = '\n'.join(prose).strip()
        if text:
            blocks.append({'type': 'markdown', 'markdown': text})
        prose.clear()

    while index < len(lines):
        line = lines[index]
        if not line.startswith('|'):
            prose.append(line)
            index += 1
            continue
        require(not prose or not prose[-1].strip(), f'{label}: a table must follow a blank line')
        columns = table_cells(line, label, block_cell)
        require(2 <= len(columns) <= MAX_TABLE_COLUMNS, f'{label}: table needs 2 to {MAX_TABLE_COLUMNS} columns')
        require(index + 1 < len(lines) and lines[index + 1] in delimiter_forms(len(columns)),
                f'{label}: table delimiter row must be exactly |---| or | --- | per column (no alignment)')
        index += 2
        rows = []
        while index < len(lines) and lines[index].startswith('|'):
            row = table_cells(lines[index], label, block_cell)
            require(len(row) == len(columns), f'{label}: table row has {len(row)} cells, header has {len(columns)}')
            rows.append(row)
            index += 1
        require(rows, f'{label}: table has no body rows')
        require(index == len(lines) or not lines[index].strip(), f'{label}: a table must be followed by a blank line')
        flush()
        blocks.append({'type': 'table', 'columns': columns, 'rows': rows})
    flush()
    # Only runs of blank lines (left where a tutor line was moved out) may differ; Markdown treats them alike.
    # The two unaligned delimiter spellings render identically; compare in the compact form.
    same = lambda text: re.sub(r'\n{3,}', '\n\n', compact_delimiters(text))
    require(same(serialize_blocks(blocks)) == same(body), f'{label}: table split does not reproduce the section text exactly')
    return blocks


def title_matches(title, topic, markdown=''):
    """Bind a guide's H1 to its topic without prefix confusion (1.1 never matches 1.10 or 1.1.2).

    Accepts "1.2 ...", "1.2 · ...", "Topic 1.2: ..." and "Topic 2.4 Study Guide: ...". An H1 with no leading
    topic number is accepted only when the guide has anchors and every one carries this topic's wh<NN>- prefix.
    """
    if re.match(r'^(?:Topic\s+)?' + re.escape(topic) + r'(?=$|[\s:·—–])', title):
        return True
    if re.match(r'^(?:Topic\s+)?\d', title):
        return False
    anchors = [m.group(1) for m in (ANCHOR.match(line.strip()) for line in markdown.splitlines()) if m]
    prefix = 'wh' + topic.replace('.', '') + '-'
    return bool(anchors) and all(anchor.startswith(prefix) for anchor in anchors)


def convert_guide(markdown, inline_anchors=None):
    """Split the approved guide into runtime sections without rewriting prose.

    A section containing a canonical pipe table becomes `blocks`: its Markdown prose and a
    structured table, in the original order, with every cell copied verbatim.
    A standalone anchor inside a section (blank lines around it, no `##` heading after it) cannot name a
    runtime section without inventing a title: the line is dropped, the prose stays where it is, and the
    anchor ID is appended to `inline_anchors`.
    """
    lines = markdown.splitlines()
    require(lines and lines[0].startswith('# '), 'guide: first line must be the H1 topic title')
    title = lines[0][2:].strip()
    sections, prompts = [], []
    current = {'id': None, 'title': 'Overview', 'lines': [], 'anchored': False}
    pending, standalone = None, False

    def close():
        body = '\n'.join(current['lines']).strip()
        if current['id'] is None and not body:
            return
        key = current['id'] or 'overview'
        require(body, f'guide: section {key!r} is empty')
        require(not RAW_HTML.search(body), f'guide: raw HTML remains in section {key!r}')
        blocks = guide_blocks(body, key)
        content = {'blocks': blocks} if blocks else {'markdown': body}
        sections.append({'id': item_id(key, 'guide section'), 'title': current['title'], **content})

    for number, line in enumerate(lines[1:], 1):
        anchor = ANCHOR.match(line.strip())
        heading = HEADING.match(line)
        tutor = TUTOR.match(line.strip())
        if anchor:
            require(pending is None, f'guide: consecutive anchors near {anchor.group(1)!r}')
            if current.get('heading') and not current['anchored'] and not any(l.strip() for l in current['lines']):
                # anchor directly under a heading (only blank lines between) names that heading's section
                current['id'], current['anchored'] = anchor.group(1), True
                continue
            pending = anchor.group(1)
            standalone = not lines[number - 1].strip() and number + 1 < len(lines) and not lines[number + 1].strip()
            continue
        if heading:
            close()
            current = {'id': pending or slug(heading.group(1)), 'title': heading.group(1).strip(), 'lines': [],
                       'anchored': pending is not None, 'heading': True}
            pending = None
            continue
        if pending is not None and not line.strip():
            continue
        if pending is not None and not sections and current['id'] is None and not any(l.strip() for l in current['lines']):
            current['id'], pending = pending, None  # anchor followed by text names the untitled opening block
        if pending is not None and standalone and current.get('heading') and any(l.strip() for l in current['lines']):
            if inline_anchors is not None:
                inline_anchors.append(pending)
            pending = None
        require(pending is None, f'guide: anchor {pending!r} is not followed by a section heading')
        if tutor:
            key = current['id'] or 'overview'
            require(all(p['id'] != key for p in prompts), f'guide: two tutor prompts in section {key!r}')
            prompts.append({'id': key, 'title': current['title'], 'prompt': plain(tutor.group(1))})
            continue
        current['lines'].append(line)
    close()
    keys = [s['id'] for s in sections]
    require(len(set(keys)) == len(keys), 'guide: duplicate section IDs')
    return title, {'sections': sections, 'prompts': prompts}


# ------------------------------------------------------------------------------ mcq

def source_urls(stimulus):
    source = stimulus.get('source') or {}
    urls = set(URL.findall(source.get('url', '') or ''))
    for ref in source.get('references', []) or []:
        urls.update(URL.findall(ref.get('url', '') or ''))
    return urls


CREDIT = re.compile(r'Credit:\s*(.+?(?<![\s.][A-Z])\.)(?=\s+[A-Z][a-z]|\s*$)')


def https(value):
    if not isinstance(value, str) or len(value) > 2000:
        return False
    parsed = urlparse(value)
    return parsed.scheme == 'https' and bool(parsed.hostname) and parsed.username is None and parsed.password is None


def runtime_image(src, alt, credit=None, source_url=None):
    """The runtime image shape: required URL and alt; credit and source record only when recorded."""
    return {'src': src, 'alt': alt, **({'credit': credit} if credit and len(credit) <= 1000 else {}),
            **({'sourceUrl': source_url} if https(source_url) else {})}


def bank_image(stimulus):
    """Return (image, reasons) for a topic with no covering rights manifest.

    Only the hash-pinned MCQ bank's own image record can clear it: a direct HTTPS runtime URL, a rights
    statement that opens "Public domain:", and the stimulus alt text. Nothing is fetched or inferred.
    """
    source = stimulus.get('source') or {}
    notes = source.get('internal_source_notes') or {}
    notes = notes if isinstance(notes, dict) else {}
    alt, rights = stimulus.get('alt'), notes.get('rights')
    missing = []
    if not https(notes.get('image_url')):
        missing.append('direct HTTPS runtime image URL')
    if not (isinstance(rights, str) and rights.startswith('Public domain:')):
        missing.append('public-domain clearance record')
    if not (nonempty(alt) and len(alt) <= 1000):
        missing.append('alt text')
    if missing:
        return None, ["image stimulus: no pinned rights manifest covers this topic's images, and the bank record has no "
                      + ', no '.join(missing)]
    credit = re.search(r'\bImage credit:\s*(.+?)\s*$', rights)
    title = source.get('title')
    return runtime_image(notes['image_url'], alt, f'{title}. {credit.group(1)}' if credit and nonempty(title) else None,
                         source.get('url')), []


def cleared_image(stimulus, group_sources, by_id, rights):
    """Return (image, reasons). Uses only provenance fields; nothing is fetched or described anew.

    A credit line is optional: it is emitted only when the rights record states one.
    """
    owners = [by_id[s] for s in sorted(group_sources)
              if by_id[s].get('url') == stimulus.get('source', {}).get('url') and by_id[s].get('asset_path')]
    if len(owners) != 1:
        return None, ['image stimulus: no single image source in the provenance manifest matches this stimulus']
    source = owners[0]
    reasons = []
    if source['id'] in rights.get('research_only_image', []):
        reasons.append(f'source rights hold (research/review-only asset): {source["id"]}')
    if source['id'] not in rights.get('public_domain_image', []):
        reasons.append(f'image not listed as cleared in the manifest rights summary: {source["id"]}')
    if not https(source.get('image_url')):
        reasons.append('provenance supplies no direct HTTPS runtime image URL')
    alt = source.get('alt')
    if not (isinstance(alt, str) and alt.strip() and len(alt) <= 1000):
        reasons.append('provenance supplies no alt text')
    elif stimulus.get('alt') not in (None, alt):
        reasons.append('stimulus alt text differs from the provenance alt text')
    if reasons:
        return None, reasons
    record = source.get('rights')  # only a prose rights record can supply the verbatim Credit sentence
    credit = CREDIT.search(record) if isinstance(record, str) else None
    named = ', '.join(v for v in (source.get('title'), source.get('creator')) if nonempty(v))
    line = ' '.join(filter(None, (f'{named}.' if named else '', credit.group(1)))) if credit else None
    return runtime_image(source['image_url'], alt, line, source.get('url')), []


def attribution_gaps(stimulus):
    """Without a pinned source manifest the stimulus attribution itself must name a source and an HTTPS URL.

    An original GetA5 synthesis has no URL of its own; it qualifies when its attribution lists one or more
    references and every reference names a title and an HTTPS URL.
    """
    source = stimulus.get('source') or {}
    gaps = []
    if not nonempty(source.get('title')):
        gaps.append('stimulus attribution has no source title')
    if not URL.search(source.get('url', '') or ''):
        refs = source.get('references') or []
        if not refs:
            gaps.append('stimulus attribution has no HTTPS source URL and lists no references')
        elif not all(isinstance(r, dict) and nonempty(r.get('title')) and URL.search(r.get('url', '') or '') for r in refs):
            gaps.append('stimulus attribution has no HTTPS source URL and a listed reference lacks a title or HTTPS URL')
    return gaps


def html_table_blocks(content, label):
    """The one bare-tag HTML table shape (caption, thead, tbody, trailing notes). Text is copied, never rewritten."""
    match = HTML_TABLE.fullmatch(content)
    require(match, f'{label}: HTML table is not the plain caption/thead/tbody form')
    caption, head, body, notes = match.groups()
    columns = re.findall(r'<th>(.*?)</th>', head)
    rows = [re.findall(r'<td>(.*?)</td>', row) for row in re.findall(r'<tr>(.*?)</tr>', body)]
    require(2 <= len(columns) <= MAX_TABLE_COLUMNS and all(len(row) == len(columns) for row in rows),
            f'{label}: HTML table needs 2 to {MAX_TABLE_COLUMNS} columns and one cell per column')
    return [{'type': 'markdown', 'markdown': caption}, {'type': 'table', 'columns': columns, 'rows': rows},
            *({'type': 'markdown', 'markdown': note} for note in re.findall(r'<p>(.*?)</p>', notes))]


def stimulus_references(source, label):
    """Student-facing provenance only: the primary source, then every listed reference. Editorial notes stay out."""
    found = []

    def add(record):
        require(isinstance(record, dict) and nonempty(record.get('title')), f'{label}: a source reference has no title')
        reference = {}
        for key, limit in (('title', 400), ('creator', 400), ('publisher', 400), ('date', 400), ('locator', 1000)):
            value = record.get(key)
            if value in (None, ''):
                continue
            require(nonempty(value) and len(value) <= limit, f'{label}: source {key} is not text of at most {limit} characters')
            reference[key] = value
        url = record.get('url')
        if https(url) and not re.search(r'\s', url):
            reference['url'] = url
        if reference not in found:
            found.append(reference)
        for key in ('additional_sources', 'references'):
            for nested in record.get(key) or []:
                add(nested)

    add(source)
    require(len(found) <= 40, f'{label}: more than 40 source references')
    return found


def stimulus_table(stimulus, label):
    """Structured form of a `type: table` stimulus: its prose and tables in order, plus provenance."""
    content = stimulus.get('content') or ''
    require(nonempty(content) and len(content) <= 40000, f'{label}: table stimulus content is missing or too long')
    if content.startswith('<table>'):
        blocks = html_table_blocks(content, label)
    else:
        blocks = guide_blocks(content, label, STIMULUS_BLOCK_CELL)
    require(blocks and any(b['type'] == 'table' for b in blocks), f'{label}: no table found in a table stimulus')
    require(len(blocks) <= 12, f'{label}: more than 12 stimulus blocks')
    for block in blocks:
        if block['type'] == 'markdown':
            texts = [block['markdown']]
        else:
            texts = [c for row in [block['columns'], *block['rows']] for c in row]
            require(len(block['rows']) <= 60 and all(len(c) <= 2000 for c in texts),
                    f'{label}: table exceeds 60 rows or 2000 characters in a cell')
        require(not any(OTHER_INLINE.search(BOLD.sub('', t)) for t in texts),
                f'{label}: uses markup other than bold, which the stimulus renderer would not show faithfully')
    references = stimulus_references(stimulus.get('source') or {}, label)
    return {'title': references[0]['title'], 'blocks': blocks, 'references': references}


def convert_mcq(bank, selection=None, sources=None, entry=None, recorded_holds=None):
    """Copy every representable core MCQ verbatim.

    `selection['keep_ids']` fixes the expected question order and `entry['core_count']` the count; either may be
    None when the topic's layout records none. `sources` is the pinned source manifest, or None.
    """
    expected_ids = (selection or {}).get('keep_ids')
    core_count = (entry or {}).get('core_count')
    by_id = {s['id']: s for s in sources['sources']} if sources else None
    rights = (sources or {}).get('rights_summary') or {}
    research_only = set(rights.get('research_only_image', []))
    recorded_holds = recorded_holds or {}
    order = [q['id'] for g in bank['groups'] for q in g['questions']]
    require(len(set(order)) == len(order), 'mcq: duplicate question IDs in the core bank')
    if expected_ids is not None:
        require(order == list(expected_ids), 'mcq: core bank question IDs differ from the pinned selection keep_ids')
    if core_count is not None:
        require(len(order) == core_count, f'mcq: core count {len(order)} differs from the manifest ({core_count})')
    unknown_holds = sorted(set(recorded_holds) - set(order))
    require(not unknown_holds, f'mcq: recorded holds name questions outside the core bank: {unknown_holds}')
    questions, excluded, provenance, explanations, images = [], [], {}, 0, []
    for group in bank['groups']:
        stimulus = group['stimulus']
        group_sources = {sid for q in group['questions'] for sid in q.get('source_ids') or []}
        reasons, image, table = [], None, None
        if by_id is not None:
            missing = sorted(group_sources - by_id.keys())
            require(not missing, f'mcq: {group["id"]} cites source IDs absent from the source manifest: {missing}')
            manifest_urls = {by_id[sid]['url'] for sid in group_sources}
            stray = sorted(source_urls(stimulus) - manifest_urls)
            require(not stray, f'mcq: {group["id"]} stimulus URLs not backed by its cited manifest sources: {stray}')
        else:
            reasons += attribution_gaps(stimulus)
        kind = stimulus.get('type')
        if kind == 'image':
            image, image_reasons = (bank_image(stimulus) if by_id is None
                                    else cleared_image(stimulus, group_sources, by_id, rights))
            reasons += image_reasons
        elif kind == 'table':
            try:
                table = stimulus_table(stimulus, f'stimulus {group["id"]}')
            except AdapterError as error:
                reasons.append(f'table stimulus cannot be represented faithfully: {error}')
        elif kind != 'text':
            reasons.append(f'{kind} stimulus: the runtime renders text, table and cleared image stimuli only')
        elif any(line.startswith('|') for line in (stimulus.get('content') or '').split('\n')):
            reasons.append(TABLE_STIMULUS_REASON)
        require(nonempty(stimulus.get('content')), f'mcq: {group["id"]} stimulus has no content')
        held = sorted(group_sources & research_only)
        if held and not any('research/review-only' in r for r in reasons):
            reasons.append(f'source rights hold (research/review-only asset): {held}')
        if reasons:
            image = None  # a held group never reports an image as emitted
        if image:
            images.append({'group': group['id'], **image})
        for q in group['questions']:
            choices = q['choices']
            ids = [c['id'] for c in choices]
            require(2 <= len(choices) <= 8 and len(set(ids)) == len(ids), f'mcq: {q["id"]} choice IDs invalid')
            require(q['answer'] in ids, f'mcq: {q["id"]} answer is not a choice')
            require(q.get('source_ids'), f'mcq: {q["id"]} cites no source IDs')
            require(nonempty(q.get('stem')), f'mcq: {q["id"]} has no stem')
            for c in choices:
                item_id(c['id'], f'mcq {q["id"]} choice')
                require(nonempty(c.get('text')), f'mcq: {q["id"]}/{c["id"]} has no text')
                require(nonempty(c.get('explanation')), f'mcq: {q["id"]}/{c["id"]} lacks an explanation')
            provenance[q['id']] = {'group': group['id'], 'source_ids': q['source_ids']}
            item_reasons = list(reasons)
            if q['id'] in recorded_holds:
                item_reasons.append(f'recorded editorial hold: {recorded_holds[q["id"]]}')
            if item_reasons:
                excluded.append({'id': q['id'], 'group': group['id'], 'reasons': item_reasons})
                continue
            explanations += len(choices)
            questions.append({
                'id': item_id(q['id'], 'mcq'),
                'question': q['stem'],
                'stimulus': {'content': stimulus['content'], **({'image': dict(image)} if image else {}),
                             **({'table': table} if table else {})},
                'choices': [{'id': c['id'], 'text': c['text'], 'is_correct': c['id'] == q['answer'],
                             'explanation': c['explanation']} for c in choices],
            })
    return {'questions': questions}, excluded, provenance, explanations, images


# ---------------------------------------------------------------------------- vocab

def convert_vocab(selection, practice_ids=None, staging_default=False):
    """Return (vocab activity or None, emitted cards, excluded cards, practice-selection record).

    A practice set is never inferred unless the caller asks for the STAGING default: the cards the editorial
    file flags `is_key_term`, in file order, or every eligible card when none is flagged. Without an explicit
    selection or that default, no vocab activity is returned.
    """
    cards, excluded, flagged = [], [], []
    for card in selection['cards']:
        key = item_id(card.get('id'), 'vocab')
        reasons = []
        if card.get('mode') not in TYPED_RECALL_MODES:
            reasons.append(f'mode {card.get("mode")!r} is not a typed-recall card')
        if not (nonempty(card.get('prompt')) and len(card['prompt']) <= 4000):
            reasons.append('prompt missing or over 4000 characters')
        if not (nonempty(card.get('answer')) and len(card['answer']) <= 240):
            reasons.append('answer missing or over the 240-character runtime limit')
        if reasons:
            excluded.append({'id': key, 'reasons': reasons})
            continue
        cards.append({'id': key, 'prompt': card['prompt'], 'answer': card['answer']})
        if card.get('is_key_term') is True:
            flagged.append(key)
    keys = [c['id'] for c in cards]
    require(len(set(keys)) == len(keys), 'vocab: duplicate card IDs')
    if not cards:
        return None, cards, excluded, {'method': 'none', 'reason': 'no eligible typed-recall cards'}
    if practice_ids is not None:
        practice = list(practice_ids)
        require(practice and len(set(practice)) == len(practice), 'vocab: practice IDs must be nonempty and distinct')
        unknown = [k for k in practice if k not in keys]
        require(not unknown, f'vocab: practice IDs not in the selected cards: {unknown}')
        record = {'method': 'explicit', 'staging_default': False}
    elif not staging_default:
        return None, cards, excluded, {'method': 'none', 'reason': 'no explicit practice selection', 'staging_default': False}
    elif flagged:
        practice = flagged
        record = {'method': 'recorded_editorial_priority', 'field': 'is_key_term', 'staging_default': True}
    else:
        practice = keys
        record = {'method': 'all_eligible_cards', 'staging_default': True}
    return {'cards': cards, 'practiceIds': practice}, cards, excluded, {**record, 'practice_ids': len(practice)}


# ------------------------------------------------------------------- released tasks

def first_page(pages):
    """A reference names one starting page: a single page, or the first of a contiguous ascending run."""
    if (isinstance(pages, list) and pages and all(isinstance(p, int) and 0 < p < 1000 for p in pages)
            and pages == list(range(pages[0], pages[0] + len(pages)))):
        return pages[0]
    return None


def link_reference(canonical_id, year, number, question_url, rubric_url, set_number=None,
                   question_pages=None, rubric_pages=None, max_points=None, activity='saq'):
    """Link-only, unscored pointer to a released task: canonical URLs and locator metadata only."""
    require(activity in WRITTEN_ACTIVITIES, f'reference activity {activity!r} is not a written activity')
    for field, value in (('question URL', question_url), ('rubric URL', rubric_url)):
        require(https(value) and urlparse(value).hostname in OFFICIAL_REFERENCE_HOSTS,
                f'{activity}: reference {field} is not an official HTTPS URL ({", ".join(OFFICIAL_REFERENCE_HOSTS)})')
    require(all(isinstance(n, int) and n > 0 for n in (year, number)), f'{activity}: reference year or question number is missing')
    require(set_number is None or (isinstance(set_number, int) and set_number > 0), f'{activity}: reference set is invalid')
    where = f'Set {set_number}, Question {number}' if set_number else f'Question {number}'
    reference = {'id': item_id(canonical_id, f'{activity} reference'), 'activity': activity,
                 'label': f'{year} released {activity.upper()} · {where}',
                 'questionUrl': question_url, 'rubricUrl': rubric_url}
    for key, pages in (('questionPage', question_pages), ('rubricPage', rubric_pages)):
        page = first_page(pages)
        if page:
            reference[key] = page
    if isinstance(max_points, int) and 0 < max_points <= 20:
        reference['maxPoints'] = max_points
    require(set(reference) <= REFERENCE_KEYS, f'{activity}: reference carries a field outside the link-only contract')
    return reference


def released_reference(record, review, topic, guide_path):
    """Unit 1 layout: an accepted reference record bound to this topic's guide by its SAQ review package."""
    require(review.get('origin') == 'released_reference' and review.get('topic') == topic, 'saq: review package is not a released reference for this topic')
    require(review.get('id') == record.get('canonical_id'), 'saq: review package and reference record name different tasks')
    require(record.get('type') == 'saq', f'saq: reference type {record.get("type")!r} is not saq')
    require(str(record.get('status', '')).startswith('accepted_reference'), 'saq: reference record is not an accepted reference')
    require(record.get('guide_path') == guide_path, 'saq: reference is bound to a different guide than this topic')
    require(record.get('part_fit') and all(part.get('fit') is True for part in record['part_fit']), 'saq: reference has a part that does not fit the topic')
    require(isinstance(record.get('set'), int), 'saq: reference year, set or question number is missing')
    return link_reference(record.get('canonical_id'), record.get('year'), record.get('official_question_number'),
                          record.get('question_url'), record.get('rubric_url'), set_number=record.get('set'),
                          question_pages=record.get('question_pdf_pages'), rubric_pages=record.get('rubric_pdf_pages'),
                          max_points=record.get('maximum_points'))


def catalog_released_reference(record, coverage, topic, guide_sha, record_sha):
    """Core-20 catalog layout (2.2): a released-reference record whose guide fit the catalog records as passed."""
    require(record.get('kind') == 'released_reference' and record.get('topic') == topic, 'saq: record is not a released reference for this topic')
    require(coverage.get('status') == 'pass' and coverage.get('released_id') == record.get('id'), 'saq: catalog guide/SAQ coverage does not pass for this task')
    bound = coverage.get('input_sha256') or {}
    require(guide_sha in bound.values(), 'saq: catalog coverage was not checked against this guide')
    require(record_sha in bound.values(), 'saq: catalog coverage was not checked against this reference record')
    parts = [p.get('part') for p in record.get('parts_editorial') or []]
    covered = coverage.get('parts') or {}
    require(parts and all(str(covered.get(p, '')).startswith('covered') for p in parts), 'saq: a part is not recorded as covered by the guide')
    question, rubric = record.get('question') or {}, record.get('rubric') or {}
    return link_reference(record.get('id'), record.get('year'), record.get('official_question_number'),
                          question.get('canonical_url'), rubric.get('canonical_url'), set_number=record.get('official_set'),
                          question_pages=question.get('pdf_pages_one_based'), rubric_pages=rubric.get('pdf_pages_one_based'),
                          max_points=rubric.get('maximum_points'))


def rolling_released_reference(evidence, closure, topic):
    """Rolling final layout (2.3): saq-evidence names a released canonical task with a recorded fit pass."""
    release, coverage = evidence.get('release') or {}, evidence.get('coverage') or {}
    require(evidence.get('topic') == topic and evidence.get('status') == 'released_canonical_reference', 'saq: evidence is not a released reference for this topic')
    require(release.get('type') == 'saq', f'saq: released type {release.get("type")!r} is not saq')
    require(str(coverage.get('status', '')).endswith('fit_pass'), 'saq: released task has no recorded topic-fit pass')
    require(closure.get('status') == 'editorial_pass' and closure.get('topic') == topic, 'saq: topic review closure has not passed')
    question, rubric = release.get('question') or {}, release.get('rubric') or {}
    return link_reference(release.get('id'), release.get('year'), release.get('official_question_number'),
                          question.get('canonical_url'), rubric.get('canonical_url'), set_number=release.get('official_set'),
                          question_pages=question.get('pdf_pages'), rubric_pages=rubric.get('pdf_pages'),
                          max_points=rubric.get('maximum_points') or release.get('points'))


def original_saq_gaps(saq, review, topic):
    """Verify an original SAQ's topic binding; return the scoring-guide content WrittenContent cannot carry."""
    require(review.get('origin') == 'original_geta5' and review.get('topic') == topic, 'saq: review package is not an original SAQ for this topic')
    require(saq.get('topic') == topic and saq.get('id') == review.get('id'), 'saq: task is bound to a different topic or ID than its review package')
    item_id(saq['id'], 'saq')
    rubric = saq.get('rubric')
    # Unit 1 SAQ files use per-topic schemas. Only the rubric.parts shape is inspected field by field.
    if not (isinstance(rubric, dict) and isinstance(rubric.get('parts'), list)):
        return None
    gaps = []
    if rubric.get('general_notes'):
        gaps.append('rubric.general_notes')
    for field in ('supported_examples', 'acceptable_alternatives', 'boundaries'):
        if any(part.get(field) for part in rubric.get('parts', [])):
            gaps.append(f'rubric.parts[].{field}')
    if saq.get('stimulus', {}).get('source', {}).get('references'):
        gaps.append('stimulus.source.references (the attribution points to them)')
    return gaps


RELEASED_HOLD = ('Released College Board task. Emitted only as an unscored link-only guide reference; '
                 'its text is not reproduced and no writing activity is emitted for it.')
ORIGINAL_HOLD = ('Original GetA5 task bound to this topic. Not emitted by the study adapter: writing conversion '
                 'belongs to scripts/content/v2_written_adapter.py (see the written-adapter seam).')


def convert_saq(root, package, topic, guide_path, track):
    """Unit 1 layout. Return (practice references, hold, written context)."""
    if not package.get('counts', {}).get('focused_saq'):
        return [], None, None
    files, hashes, origin = package['files'], package['sha256'], package.get('saq_origin')
    task_path = track('saq', pinned(root, files['saq'], hashes['saq'], 'topic package'))
    review_path = track('saq_review_package', pinned(root, files['saq_review_package'], hashes['saq_review_package'], 'topic package'))
    task, review = load(task_path), load(review_path)
    require(review.get('sha256', {}).get(Path(files['saq']).name) == hashes['saq'], 'saq: review package does not pin this task file')
    review_files = {}
    for rel, digest in review['sha256'].items():
        review_files[rel] = track(f'saq_review:{rel}', pinned(root, str(Path(files['saq_review_package']).parent / rel), digest, 'saq review package'))
    if origin == 'released_reference':
        reference = released_reference(task, review, topic, guide_path)
        return [reference], {'activity': 'saq', 'item': reference['id'], 'origin': origin, 'emitted_as': 'guide.practiceReferences',
                             'context': task.get('historical_practice_label'), 'reason': RELEASED_HOLD}, None
    require(origin == 'original_geta5', f'saq: unsupported origin {origin!r}')
    gaps = original_saq_gaps(task, review, topic)
    hold = {'activity': 'saq', 'item': task['id'], 'origin': origin, 'binding': 'verified', 'reason': ORIGINAL_HOLD}
    hold.update({'unmapped_schema': sorted(task)} if gaps is None else {'unrepresented': gaps})
    context = {'origin': origin, 'item': task['id'],
               'files': {'saq': task_path, 'saq_review_package': review_path, **{f'review:{k}': v for k, v in review_files.items()}}}
    return [], hold, context


# ---------------------------------------------------------------- layout resolvers

def check_selection(selection, entry, topic):
    """Core-20 selection: ready, drawn from the archived full bank; returns (keep_ids, recorded holds on kept items)."""
    require(selection.get('topic') == topic, 'mcq selection names a different topic')
    require(selection.get('status') == 'ready', 'mcq: selection is not ready')
    require(selection.get('source_sha256') == entry['archived_full_mcq_sha256'], 'mcq: selection was not drawn from the archived full bank')
    keep = list(selection['keep_ids'])
    holds = {}
    for hold in selection.get('holds') or []:
        require(isinstance(hold, dict) and hold.get('id'), f'mcq: selection hold has no item ID: {hold!r}')
        if hold['id'] in keep:  # a hold on a retired item only documents why it was retired
            holds[hold['id']] = hold.get('reason') or hold.get('status') or 'selection hold'
    return keep, holds


def core20_common(root, entry, pins, topic):
    pins.pin('mcq', entry['mcq'], entry['mcq_sha256'], 'manifest')
    sel_path = pins.pin('mcq_selection', entry['selection'], entry['selection_sha256'], 'manifest')
    pins.pin('mcq_review', entry['review'], entry['review_sha256'], 'manifest')
    selection = load(sel_path)
    keep, holds = check_selection(selection, entry, topic)
    inputs = selection.get('input_sha256') or {}
    require(inputs.get('mcq') in (None, entry['archived_full_mcq_sha256']), 'mcq selection input hash is not the archived full bank')
    return selection, keep, holds, inputs


def resolve_unit1_package(root, manifest, entry, pins, topic):
    selection, keep, holds, inputs = core20_common(root, entry, pins, topic)
    package_rel = entry['unchanged_other_activities_source_package']
    package = load(pins.pin('topic_package', package_rel, inputs.get('package'), 'mcq selection'))
    require(package['topic'] == topic and package['course'] == manifest['course'], 'topic package does not match the manifest topic')
    files, hashes = package['files'], package['sha256']
    require(files['guide'] == entry['guide'], 'guide path differs between manifest and topic package')
    require(hashes['guide'] == inputs.get('guide'), 'guide hash differs between selection and topic package')
    guide_path = pins.pin('guide', entry['guide'], hashes['guide'], 'topic package')
    vocab_path = pins.pin('vocab', files['vocab'], hashes['vocab'], 'topic package')
    archived = entry['archived_full_mcq_sha256']
    notes = []
    if 'prior_review_package' in files:
        prior_rel = files['prior_review_package']
        prior = load(pins.pin('prior_review_package', prior_rel, hashes['prior_review_package'], 'topic package'))
        revision = prior.get('active_revision') or prior.get('active_mcq_revision')
        require(revision, 'prior review package names no active MCQ revision')
        require(prior['sha256'].get(f'{revision}/mcq.json') == archived, 'prior review package does not pin the archived full MCQ bank')
        review_dir, review_hashes, review_label = Path(prior_rel).parent, prior['sha256'], 'prior review package'
    else:
        require('mcq_review_package' in files and 'guide_review_package' in files, 'topic package names no MCQ/guide review package')
        mcq_rel = files['mcq_review_package']
        mcq_pkg = load(pins.pin('mcq_review_package', mcq_rel, hashes['mcq_review_package'], 'topic package'))
        require(inputs.get('review_package') in (None, hashes['mcq_review_package']), 'selection and topic package pin different MCQ review packages')
        revision = mcq_pkg.get('active_revision')
        require(revision and mcq_pkg['sha256'].get(f'{revision}/mcq.json') == archived, 'MCQ review package does not pin the archived full MCQ bank')
        guide_pkg = load(pins.pin('guide_review_package', files['guide_review_package'], hashes['guide_review_package'], 'topic package'))
        guide_rev = guide_pkg.get('active_revision')
        require(guide_rev and guide_pkg['sha256'].get(f'{guide_rev}/guide.md') == hashes['guide'], 'guide review package does not pin this guide')
        review_dir, review_hashes, review_label = Path(mcq_rel).parent, mcq_pkg['sha256'], 'MCQ review package'
    # Source manifest: pinned by the review package, else by the unit run's protected-input registry, else none.
    sources, source_pin = None, None
    src_rel = str(review_dir / 'selected-sources.json')
    if 'selected-sources.json' in review_hashes:
        sources = load(pins.pin('source_manifest', src_rel, review_hashes['selected-sources.json'], review_label))
        source_pin = review_label
    else:
        registry_path = Path(root) / Path(package_rel).parents[2] / 'protected-inputs.json'
        registry = load(pins.track('protected_inputs_registry', registry_path)) if registry_path.is_file() else {}
        if src_rel in registry:
            sources = load(pins.pin('source_manifest', src_rel, registry[src_rel], 'protected-inputs registry'))
            source_pin = 'protected-inputs registry (unit run registry; not itself pinned upstream)'
            notes.append(f'Source manifest pinned by {Path(package_rel).parents[2] / "protected-inputs.json"}.')
        else:
            require(not (Path(root) / src_rel).exists(), f'source manifest {src_rel} exists but no record pins it')
    if sources is not None:
        require(sources.get('topic') == topic, 'source manifest names a different topic')
    if sources is not None and str(sources.get('status', '')).endswith('peer_stimulus_sources_separate'):
        # The register itself says it does not cover MCQ stimulus sources, so it cannot clear or reject them.
        notes.append('The pinned selected-sources.json records that peer stimulus sources are kept separately, so MCQ '
                     'stimuli are checked by their own attribution only and image stimuli stay held.')
        sources, source_pin = None, None

    def saq():
        return convert_saq(root, package, topic, entry['guide'], pins.tracker('topic package'))

    return {'layout': 'unit1-topic-package', 'guide': guide_path, 'vocab': vocab_path, 'expected_ids': keep, 'holds': holds,
            'sources': sources, 'source_pin': source_pin, 'saq': saq, 'notes': notes,
            'versions': {'topic_package_status': package.get('status'), 'active_mcq_revision': revision}}


def resolve_core20_catalog(root, manifest, entry, pins, topic):
    selection, keep, holds, inputs = core20_common(root, entry, pins, topic)
    catalog_rel = entry['unchanged_other_activities_source_package']
    catalog_path = pins.pin('topic_catalog', catalog_rel, inputs.get('package'), 'mcq selection')
    catalog = load(catalog_path)
    require(catalog.get('topic') == topic and catalog.get('subject') == manifest['course'], 'topic catalog does not match the manifest topic')
    base = Path(catalog_rel).parent
    archived = entry['archived_full_mcq_sha256']
    notes = []
    if 'artifacts' in catalog:  # catalog lists {name: {path, sha256}} for every shipped file
        files = {name: (spec['path'], spec['sha256']) for name, spec in catalog['artifacts'].items()}
        registry_label = 'topic catalog artifacts'
        guide_name = 'guide.md'
    else:  # sibling registry pins every final file, including this catalog
        registry = load(pins.track('package_registry', Path(root) / base / 'package-sha256.json'))
        outputs = registry.get('outputs') or {}
        require(outputs.get('catalog.json') == sha256(catalog_path), 'package registry does not pin the selection-pinned catalog')
        files = {name: (str(base / name), digest) for name, digest in outputs.items()}
        registry_label = 'package registry (bound to the selection-pinned catalog)'
        guide_name = 'study-guide.md'
    require(guide_name in files and files[guide_name][0] == entry['guide'], 'guide path differs between manifest and catalog')
    require(files[guide_name][1] == inputs.get('guide'), 'guide hash differs between selection and catalog')
    require(files.get('mcq.json', (None, None))[1] == archived, 'catalog does not pin the archived full MCQ bank')
    guide_path = pins.pin('guide', *files[guide_name], registry_label)
    vocab_path = pins.pin('vocab', *files['vocab.json'], registry_label)
    for item in catalog.get('held') or []:
        if item.get('id') in keep:
            holds[item['id']] = item.get('reason') or item.get('status')

    def saq():
        if 'saq.json' in files:  # original task, reviewed in the catalog's saq review list
            task_path = pins.pin('saq', *files['saq.json'], registry_label)
            task = load(task_path)
            item_id(task.get('id'), 'saq')
            require(str(task.get('topic', '')).split(' ')[0] == topic, 'saq: task is bound to a different topic')
            reviews = {}
            for spec in (catalog.get('reviews') or {}).get('saq') or []:
                reviews[spec['path']] = pins.pin(f'saq_review:{spec["path"]}', spec['path'], spec['sha256'], 'topic catalog reviews')
            require(reviews, 'saq: the catalog records no SAQ review')
            hold = {'activity': 'saq', 'item': task['id'], 'origin': 'original_geta5', 'binding': 'verified', 'reason': ORIGINAL_HOLD}
            return [], hold, {'origin': 'original_geta5', 'item': task['id'], 'files': {'saq': task_path, **reviews}}
        require('released-reference.json' in files, 'catalog names neither an original SAQ nor a released reference')
        record_path = pins.pin('saq_reference', *files['released-reference.json'], registry_label)
        record = load(record_path)
        reference = catalog_released_reference(record, catalog.get('guide_saq_coverage') or {}, topic,
                                               files[guide_name][1], sha256(record_path))
        context = (record.get('assessment_format') or {}).get('historical_practice_label')
        return [reference], {'activity': 'saq', 'item': reference['id'], 'origin': 'released_reference',
                             'emitted_as': 'guide.practiceReferences', 'context': context, 'reason': RELEASED_HOLD}, None

    return {'layout': 'core20-topic-catalog', 'guide': guide_path, 'vocab': vocab_path, 'expected_ids': keep, 'holds': holds,
            'sources': None, 'source_pin': None, 'saq': saq, 'notes': notes, 'versions': {'catalog_versions': catalog.get('versions')}}


def resolve_rolling_final(root, manifest, entry, pins, topic):
    catalog_rel = entry['source_package']
    catalog = load(pins.pin('topic_catalog', catalog_rel, entry['source_package_sha256'], 'manifest'))
    require(catalog.get('topic') == topic and catalog.get('subject') == manifest['course'], 'topic catalog does not match the manifest topic')
    base = Path(catalog_rel).parent
    files = catalog.get('package_sha256') or {}
    require(files, 'topic catalog pins no package files')
    verified = {name: pinned(root, str(base / name), digest, 'topic catalog') for name, digest in files.items()}

    def use(label, rel, name):
        require(rel == str(base / name) and name in verified, f'{label}: {rel} is not a file pinned by the topic catalog')
        return pins.track(label, verified[name], 'topic catalog')

    require(files.get('mcq.json') == entry['mcq_sha256'], 'topic catalog and manifest pin different MCQ banks')
    use('mcq', entry['mcq'], 'mcq.json')
    require(files.get('review-closure.json') == entry['review_sha256'], 'topic catalog and manifest pin different review closures')
    closure = load(use('review_closure', entry['review'], 'review-closure.json'))
    require(closure.get('status') == 'editorial_pass' and closure.get('topic') == topic, 'topic review closure has not passed')
    guide_path = use('guide', entry['guide'], Path(entry['guide']).name)
    vocab_path = use('vocab', entry['vocab'], Path(entry['vocab']).name)
    holds = {}
    for field in ('holds', 'required_findings'):
        for record in closure.get(field) or []:
            ids = record.get('item_ids') or ([record['id']] if record.get('id') else []) if isinstance(record, dict) else []
            require(ids, f'review closure {field} entry names no item: {record!r}')
            for key in ids:
                holds[key] = f'review closure {field}: {record.get("reason") or record.get("finding") or "open"}'

    def saq():
        evidence_path = use('saq_evidence', str(base / 'saq-evidence.json'), 'saq-evidence.json')
        evidence = load(evidence_path)
        if evidence.get('status') == 'released_canonical_reference':
            reference = rolling_released_reference(evidence, closure, topic)
            caveat = evidence.get('format_caveat') or {}
            return [reference], {'activity': 'saq', 'item': reference['id'], 'origin': 'released_reference',
                                 'emitted_as': 'guide.practiceReferences', 'context': caveat.get('practice_use'), 'reason': RELEASED_HOLD}, None
        task_files = {'saq_evidence': evidence_path}
        for name in ('saq-task.json', 'saq-practice.md', 'saq-scoring.md'):
            if name in verified:
                task_files[name] = use(f'saq:{name}', str(base / name), name)
        task = load(task_files['saq-task.json']) if 'saq-task.json' in task_files else evidence
        require(task.get('topic') == topic and evidence.get('topic') == topic, 'saq: task is bound to a different topic')
        key = task.get('task_id') or evidence.get('task_id') or evidence.get('activity_id') or evidence.get('job_id')
        hold = {'activity': 'saq', 'item': key, 'origin': 'original_geta5', 'binding': 'verified', 'reason': ORIGINAL_HOLD,
                'author_status_recorded': evidence.get('author_status') if isinstance(evidence.get('author_status'), str) else None}
        return [], hold, {'origin': 'original_geta5', 'item': key, 'files': task_files}

    return {'layout': 'rolling-final-catalog', 'guide': guide_path, 'vocab': vocab_path, 'expected_ids': None, 'holds': holds,
            'sources': None, 'source_pin': None, 'saq': saq, 'notes': [], 'versions': {'catalog_version': catalog.get('version')},
            'per_item_review': closure.get('per_item_latest_review')}


def resolve(root, manifest, entry, pins, topic):
    """Pick the resolver from the record's own shape; an unrecognized layout fails closed."""
    if 'source_package' in entry:
        return resolve_rolling_final(root, manifest, entry, pins, topic)
    rel = entry.get('unchanged_other_activities_source_package')
    require(rel, f'topic {topic}: manifest entry names no topic package or catalog')
    record = load(Path(root) / rel)
    if 'files' in record and 'sha256' in record:
        return resolve_unit1_package(root, manifest, entry, pins, topic)
    if 'artifacts' in record or (Path(root) / Path(rel).parent / 'package-sha256.json').is_file():
        return resolve_core20_catalog(root, manifest, entry, pins, topic)
    raise AdapterError(f'topic {topic}: unrecognized topic package layout at {rel}')


# -------------------------------------------------------------------------- build

def merge_written(activities, result, label='written adapter'):
    """Stable extension seam: a written adapter may add saq/dbq/leq activities only, never replace content."""
    require(isinstance(result, dict), f'{label}: result must be an object')
    added = result.get('activities') or {}
    require(set(added) <= set(WRITTEN_ACTIVITIES), f'{label}: may only add {", ".join(WRITTEN_ACTIVITIES)} activities')
    require(not set(added) & set(activities), f'{label}: would replace an activity the study adapter already emitted')
    activities.update(added)
    return list(result.get('holds') or []), sorted(added)


def build(manifest_path, topic, practice_ids=None, root=ROOT, written=None):
    root = Path(root)
    manifest = load(manifest_path)
    course = COURSE_KEYS.get(manifest.get('course'))
    require(course, f'unsupported course {manifest.get("course")!r}')
    entries = [t for t in manifest['topics'] if t['topic'] == topic]
    require(len(entries) == 1, f'topic {topic} must appear exactly once in the manifest')
    entry = entries[0]
    require(entry.get('publication_approved') is False or entry.get('publication_approved') is None or entry.get('publication_approved') is True,
            'manifest publication flag is malformed')
    pins = Pins(root)
    src = resolve(root, manifest, entry, pins, topic)

    bank = load(root / entry['mcq'])
    require(bank['topic'] == topic, 'mcq bank names a different topic')
    guide_text, inline_anchors = Path(src['guide']).read_text(encoding='utf-8'), []
    title, guide = convert_guide(guide_text, inline_anchors)
    require(title_matches(title, topic, guide_text), f'guide title {title!r} is not bound to topic {topic}')
    selection = None if src['expected_ids'] is None else {'keep_ids': src['expected_ids']}
    require(isinstance(entry.get('core_count'), int), 'manifest entry records no core MCQ count')
    mcq, excluded, provenance, explanations, images = convert_mcq(bank, selection, src['sources'], entry, src['holds'])
    if src.get('per_item_review') is not None:
        unreviewed = [k for k in provenance if k not in src['per_item_review']]
        require(not unreviewed, f'mcq: review closure records no item review for {unreviewed}')
    vocab_source = load(src['vocab'])
    require(vocab_source.get('topic') in (None, topic), 'vocab file names a different topic')
    vocab, cards, excluded_vocab, practice = convert_vocab(vocab_source, practice_ids, staging_default=True)

    holds = []
    try:
        references, saq_hold, written_context = src['saq']()
    except (AdapterError, KeyError, OSError, json.JSONDecodeError) as error:
        references, written_context = [], None
        saq_hold = {'activity': 'saq', 'reason': f'SAQ record failed a provenance check; nothing emitted: {error}', 'check_failed': True}
    if references:
        guide['practiceReferences'] = references

    activities = {'guide': guide}
    if mcq['questions']:
        activities['mcq'] = mcq
    if vocab:
        activities['vocab'] = vocab
    written_added = []
    if written is not None and written_context is not None:
        context = {'course': course, 'topic': topic, 'layout': src['layout'], 'root': str(root),
                   'guide': pins.rel(src['guide']), **written_context,
                   'files': {k: pins.rel(v) for k, v in written_context['files'].items()}}
        extra_holds, written_added = merge_written(activities, written(context))
        holds += extra_holds
        if written_added:
            saq_hold = None
    if excluded:
        holds.append({'activity': 'mcq', 'items': [e['id'] for e in excluded],
                      'reason': 'Excluded from the emitted MCQ set; see excluded_mcq for the reason per item.'})
    if excluded_vocab:
        holds.append({'activity': 'vocab', 'items': [e['id'] for e in excluded_vocab],
                      'reason': 'Cards the runtime vocab contract cannot carry; see excluded_vocab.'})
    if vocab is None:
        holds.append({'activity': 'vocab', 'reason': 'No eligible typed-recall cards.'})
    if saq_hold:
        holds.append(saq_hold)
    holds.append({'activity': 'dbq/leq', 'reason': 'No topic-level DBQ or LEQ in the editorial manifest for this topic.'})

    digest = hashlib.sha256(json.dumps([course, topic, title, activities], sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    packet = {'schemaVersion': 1, 'course': course, 'topic': topic, 'title': title,
              'version': f'{course}-{topic}-{digest[:12]}', 'publicationApproved': False, 'activities': activities}
    report = {
        'dry_run': True,
        'publicationApproved': False,
        'editorial_status': entry['status'],
        'layout': src['layout'],
        'manifest': {'path': str(Path(manifest_path).resolve().relative_to(root.resolve())), 'sha256': sha256(manifest_path)},
        'inputs': pins.inputs,
        'source_check': ('source manifest pinned by ' + src['source_pin']) if src['sources'] is not None else
                        'stimulus attribution only: no source manifest is pinned in this topic\'s chain',
        'editorial_versions': {'mcq_bank': bank.get('version'), **{k: v for k, v in src['versions'].items() if v is not None}},
        'qualifications': entry.get('qualifications') or [],
        'package_version': packet['version'],
        'complete': not excluded and not excluded_vocab and vocab is not None,
        'counts': {'guide_sections': len(guide['sections']), 'guide_prompts': len(guide['prompts']),
                   'guide_tables': sum(b['type'] == 'table' for s in guide['sections'] for b in s.get('blocks', [])),
                   'practice_references': len(references),
                   'core_mcq': len(provenance), 'emitted_mcq': len(mcq['questions']),
                   'emitted_table_mcq': sum('table' in q['stimulus'] for q in mcq['questions']),
                   'emitted_option_explanations': explanations, 'vocab_cards': len(cards),
                   'practice_ids': len(vocab['practiceIds']) if vocab else 0,
                   'written_activities': written_added},
        'practice_selection': practice,
        'excluded_mcq': excluded,
        'excluded_vocab': excluded_vocab,
        'inline_guide_anchors': inline_anchors,
        'stimulus_images': images,
        'holds': holds,
        'mcq_provenance': provenance,
        'notes': src['notes'] + [
            'Guide prose is copied verbatim; only <a id> anchors and tutor-prompt lines are moved into section IDs and prompts.',
            'A section with a canonical pipe table becomes ordered blocks; table cells are copied verbatim and the blocks re-serialize to the section text.',
            'A released SAQ appears only as an unscored guide practiceReference: canonical question and rubric URLs plus year/set/number metadata.',
            'Each shared stimulus is copied unchanged onto every question in its group.',
            'A table stimulus also carries `table`: prose and cells split in order, plus title/creator/date/locator/URL provenance.',
            'Image URL, alt text and optional credit come only from a pinned provenance manifest, or, where no manifest covers the topic, '
            'from a public-domain image record inside the pinned MCQ bank; the runtime URL is not fetched or hash-checked offline.',
            *(['Vocab practiceIds are a STAGING default, not an editorial practice selection.'] if practice.get('staging_default') else []),
        ],
    }
    return packet, report


def guarded_out(out, root=ROOT):
    out = Path(out).resolve()
    active = (Path(root) / 'content').resolve()
    require(out != active and active not in out.parents, f'refusing to write under the active content folder {active}')
    return out


def dump(path, data):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text(json.dumps(data, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--manifest', default=str(ROOT / DEFAULT_MANIFEST))
    parser.add_argument('--topic', required=True)
    parser.add_argument('--out', required=True, help='scratch directory; receives <course>/<topic>.json and reports/')
    parser.add_argument('--practice-ids', help='explicit comma-separated vocab practice IDs, in order (else the staging default)')
    parser.add_argument('--allow-partial', action='store_true', help='write the package even when items are held')
    args = parser.parse_args(argv)
    try:
        out = guarded_out(args.out)
        practice = [k.strip() for k in args.practice_ids.split(',')] if args.practice_ids is not None else None
        packet, report = build(args.manifest, args.topic, practice)
    except (AdapterError, KeyError, OSError, json.JSONDecodeError) as error:
        print(f'FAILED: {error}', file=sys.stderr)
        return 1
    report_path = out / 'reports' / f'{packet["course"]}-{packet["topic"]}.json'
    write = report['complete'] or args.allow_partial
    report['package_written'] = write
    dump(report_path, report)
    if write:
        package_path = out / packet['course'] / f'{packet["topic"]}.json'
        dump(package_path, packet)
        print(f'{"COMPLETE" if report["complete"] else "PARTIAL"}: {package_path} ({packet["version"]})')
    else:
        print(f'HELD: package not written; see {report_path}', file=sys.stderr)
        return 2
    print(f'report: {report_path}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
