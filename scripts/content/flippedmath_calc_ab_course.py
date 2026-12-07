"""Acquire and index public FlippedMath Calculus AB practice for local editorial review."""

import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory, NamedTemporaryFile
from time import sleep
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, urlopen

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
HOST = "calculus.flippedmath.com"
INDEX = f"https://{HOST}/version-1.html"
CED = "https://apcentral.collegeboard.org/media/pdf/ap-calculus-ab-and-bc-course-and-exam-description.pdf"
AB_TOPIC_COUNTS = (16, 10, 6, 7, 12, 14, 9, 13)
BC_ONLY = {"6.11", "6.12", "6.13", "7.5", "7.9", "8.13"}
AB_TOPICS = {
    f"{unit}.{topic}"
    for unit, count in enumerate(AB_TOPIC_COUNTS, 1)
    for topic in range(1, count + 1)
} - BC_ONLY
LIMIT = 30 * 1024 * 1024
HEADINGS = {"h1", "h2", "h3", "h4"}
QUESTION_ROLES = {"packet", "practice", "corrective", "review"}
FORMAT_HOLDS = ["verify_region_and_math", "verify_answer_relationship", "verify_item_provenance"]
KNOWN_THIRD_PARTY = {("calc_end-of-unit_8_corrective_assignment.pdf", 2, "7")}


def sha(body):
    return sha256(body).hexdigest()


def json_path(path, value):
    data = (json.dumps(value, indent=2, ensure_ascii=False, sort_keys=True) + "\n").encode()
    write_atomic(path, data)


def write_atomic(path, data):
    path.parent.mkdir(exist_ok=True, parents=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as candidate:
        candidate.write(data)
    Path(candidate.name).replace(path)


def public_url(base, ref, suffix):
    parsed = urlsplit(urljoin(base, ref))
    if (
        parsed.scheme == "https" and parsed.netloc == HOST and parsed.path.lower().endswith(suffix)
        and not parsed.query and not parsed.fragment
    ):
        if suffix == ".pdf" and not parsed.path.startswith("/uploads/"):
            return None
        return parsed.geturl()
    return None


class SiteLinks(HTMLParser):
    """Read only the lesson content, excluding repeated menus and external embeds."""

    def __init__(self, source):
        super().__init__(convert_charrefs=True)
        root = re.search(r"""<div\b[^>]*\bid=["']wsite-content["'][^>]*>""", source, flags=re.I)
        if not root:
            raise ValueError("Weebly lesson content container missing")
        content = source[root.end():]
        footer = re.search(r"""<(?:div|footer)\b[^>]*\b(?:id|class)=["'][^"']*\bfooter-wrap\b""", content, flags=re.I)
        self.heading = ""
        self.pending_heading = None
        self.pending_anchor = None
        self.links = []
        self.feed(content[:footer.start()] if footer else content)
        self.close()

    def handle_starttag(self, tag, attrs):
        if tag in HEADINGS:
            self.pending_heading = []
        if tag == "a":
            self.pending_anchor = (dict(attrs).get("href"), [])

    def handle_data(self, data):
        if self.pending_heading is not None:
            self.pending_heading.append(data)
        if self.pending_anchor is not None:
            self.pending_anchor[1].append(data)

    def handle_endtag(self, tag):
        if tag in HEADINGS and self.pending_heading is not None:
            self.heading = clean("".join(self.pending_heading))
            self.pending_heading = None
        if tag == "a" and self.pending_anchor is not None:
            href, label = self.pending_anchor
            if href:
                self.links.append((href, clean("".join(label)), self.heading))
            self.pending_anchor = None


def clean(value):
    return " ".join(value.replace("\u200b", "").split())


def discover_lessons(source, strict=True):
    records = []
    visited = set()
    review_count = Counter()
    for href, label, _ in SiteLinks(source).links:
        url = public_url(INDEX, href, ".html")
        if not url or url in visited:
            continue
        topic = re.match(r"^(\d{1,2}\.\d{1,2})\s", label)
        review = re.search(r"\breview\s*[-–:]?\s*unit\s+([1-8])\b", label, re.I)
        if topic and topic[1] in AB_TOPICS:
            identifier, kind = topic[1], "lesson"
            unit = int(identifier.split(".")[0])
        elif review:
            unit = int(review[1])
            review_count[unit] += 1
            identifier, kind = f"u{unit}-review{review_count[unit]}", "review"
        else:
            continue
        records.append({"id": identifier, "unit": unit, "kind": kind, "title": label, "url": url})
        visited.add(url)

    lesson_ids = {item["id"] for item in records if item["kind"] == "lesson"}
    if strict and lesson_ids != AB_TOPICS:
        raise ValueError(f"AB lesson discovery mismatch, missing {sorted(AB_TOPICS - lesson_ids)}")
    if len({record["id"] for record in records}) != len(records):
        raise ValueError("Duplicate FlippedMath topic IDs")
    return records


def asset_role(heading, url, is_review):
    name = Path(urlsplit(url).path).stem.lower()
    h = heading.lower()
    if "solution" in name or re.search(r"\b(solution|solutions|answers?|keys?)\b", h):
        return "solution"
    if "corrective" in h or re.search(r"(?:^|[_-])ca[_-]?\d+(?:[_-]|$)", name):
        return "corrective"
    if "assessment" in h or "exam" in h or "quiz" in h:
        return "assessment_reference"
    if is_review and ("review" in h or "review" in name or "packet" in h or "practice" in h):
        return "review"
    if "packet" in h or "packet" in name:
        return "packet"
    if "practice" in h or "practice" in name:
        return "practice"
    return "unclassified"


def lesson_assets(source, is_review):
    resources = {}
    for href, label, heading in SiteLinks(source).links:
        url = public_url(INDEX, href, ".pdf")
        if not url or url in resources:
            continue
        if re.match(r"^BC\b", heading, re.I):
            resources[url] = {"url": url, "section": heading, "role": "excluded_bc_only"}
            continue
        resources[url] = {"url": url, "section": heading, "role": asset_role(heading, url, is_review)}
    return list(resources.values())


class Cache:
    def __init__(self, root, offline):
        self.root = root
        self.offline = offline

    def path(self, url):
        return self.root / (sha(url.encode()) + Path(urlsplit(url).path).suffix)

    def get(self, url):
        path = self.path(url)
        if path.is_file():
            body = path.read_bytes()
            self.validate(url, body)
            return body
        if self.offline:
            raise ValueError(f"Offline cache entry unavailable for {url}")
        for attempt in range(3):
            try:
                request = Request(url, headers={"User-Agent": "GetA5-CourseResearch/1.0"})
                with urlopen(request, timeout=20) as response:
                    if response.geturl() != url:
                        raise ValueError(f"Unexpected redirect from {url}")
                    body = response.read(LIMIT + 1)
                self.validate(url, body)
                write_atomic(path, body)
                return body
            except OSError:
                if attempt == 2:
                    raise
                sleep(.3 * 2 ** attempt)

    @staticmethod
    def validate(url, body):
        if not body or len(body) > LIMIT or url.lower().endswith(".pdf") and not body.startswith(b"%PDF-"):
            raise ValueError(f"Invalid or oversized public document {url}")


def bind_html(cache, lesson):
    try:
        body = cache.get(lesson["url"])
        return {
            **lesson,
            "sha256": sha(body),
            "assets": lesson_assets(body.decode("utf-8", errors="replace"), lesson["kind"] == "review"),
        }
    except (OSError, ValueError) as error:
        return {**lesson, "assets": [], "error": str(error)}


def bind_pdf(cache, url):
    try:
        data = cache.get(url)
        return {"sha256": sha(data), "bytes": len(data)}
    except (OSError, ValueError) as error:
        return {"error": str(error)}


def read_layout(paths, scratch):
    if not paths:
        return {}
    binary = scratch / "flippedmath-layout"
    subprocess.run(
        ["swiftc", str(HERE / "flippedmath_calc_ab_course_pdf.swift"), "-o", str(binary)],
        check=True,
    )
    documents = {}
    for start in range(0, len(paths), 20):
        result = subprocess.run([binary, *paths[start:start + 20]], check=True, capture_output=True, text=True)
        for document in json.loads(result.stdout):
            documents[document["path"]] = document
    return documents


def page_heading(text):
    label = clean(text).lower()
    if re.fullmatch(r"(?:calculus\s+)?notes(?:\s+and\s+examples)?", label):
        return "notes"
    if re.fullmatch(r"(?:calculus\s+)?practice(?:\s+problems)?", label):
        return "practice"
    if re.fullmatch(r"(?:calculus\s+)?(?:ap\s+(?:exam\s+)?)?(?:test\s*prep(?:aration)?|ap exam practice)(?:\s*[-—:]\s*.*)?", label):
        return "test_prep"
    if re.match(r"^(?:answer key|answers(?:\s+to|\s+for|\s*$)|solutions(?:\s+to|\s+for|\s*$))", label):
        return "answers"
    return None


def probable_format(lines):
    text = " ".join(line["text"] for line in lines)
    choices = set(re.findall(r"(?<![\w(])(?:\(([A-E])\)|([A-E])[.)](?!\w))", text))
    if len(choices) >= 3:
        return "multiple_choice"
    parts = set(re.findall(r"(?:^|\s)\(([a-f])\)(?=\s|$)", text))
    if len(parts) >= 2:
        return "multipart_written"
    if re.search(r"(?:^|\b)(?:sketch|draw|graph)\s+(?:a|the)\b", text, re.I):
        return "sketch"
    return "unclassified"


def row_groups(anchors):
    rows = []
    for anchor in sorted(anchors, key=lambda item: (item["box"][1], item["box"][0])):
        if not rows or anchor["box"][1] - rows[-1][0]["box"][1] > .013:
            rows.append([])
        rows[-1].append(anchor)
    return [sorted(row, key=lambda item: item["box"][0]) for row in rows]


def page_candidates(page, role, prior_zone):
    lines = page["lines"]
    anchors = page["anchors"]
    headings = sorted(
        (line["box"][1], page_heading(line["text"]))
        for line in lines if page_heading(line["text"])
    )
    page_provenance_flag = any(
        re.search(r"\b(?:college\s*board|ap\s+(?:calculus\s+)?exam|secure\s+assessment)\b", line["text"], re.I)
        for line in lines
    )
    zone = prior_zone or ("practice" if role in {"corrective", "practice", "review"} else "unknown")
    headings.append((2.0, zone))
    cursor = 0
    items = []
    tally = Counter()
    rows = row_groups(anchors)
    for row_index, row in enumerate(rows):
        top = row[0]["box"][1]
        while headings[cursor][0] <= top + .009:
            zone = headings[cursor][1]
            cursor += 1
        if zone in {"notes", "answers"}:
            tally[zone] += len(row)
            continue
        next_y = rows[row_index + 1][0]["box"][1] if row_index + 1 < len(rows) else .96
        bottom = max(top + .014, min(next_y - .003, headings[cursor][0] - .003, .995))
        for column, anchor in enumerate(row):
            left = max(.018, anchor["box"][0] - .009)
            right = min(.99, row[column + 1]["box"][0] - .005) if column + 1 < len(row) else .985
            if right <= left or bottom <= top:
                tally["unbounded"] += 1
                continue
            region = [left, max(.003, top - .006), right, bottom]
            inside = [
                line for line in lines
                if region[1] <= line["box"][1] < region[3]
                and region[0] - .008 <= line["box"][0] < region[2]
            ]
            holds = [*FORMAT_HOLDS]
            if zone == "test_prep" or page_provenance_flag:
                holds.append("third_party_test_prep_review")
            if zone == "unknown":
                holds.append("verify_practice_section")
            if role == "review":
                holds.append("verify_review_coverage_and_provenance")
            items.append({
                "label": anchor["label"],
                "anchor": anchor["box"],
                "region": [round(value, 6) for value in region],
                "region_basis": "pdfkit_numbered_anchor",
                "format": probable_format(inside),
                "section": zone,
                "holds": holds,
            })
    while headings[cursor][0] < 2.0:
        zone = headings[cursor][1]
        cursor += 1
    return items, zone, tally


def verified_pilot():
    saved = json.loads((HERE / "flippedmath_calc_ab_pilot.json").read_text())
    return {
        source["url"]: (topic["id"], source)
        for topic in saved["topics"]
        for source in topic["sources"]
    }


def report_item(topic, asset, item, identifier, solutions):
    return {
        **item,
        "id": identifier,
        "lesson_id": topic["id"],
        "unit": topic["unit"],
        "source_url": asset["url"],
        "source_sha256": asset["sha256"],
        "solution_sources": solutions,
        "status": "held" if item["holds"] else "pilot_reviewed",
    }


def extract_asset(topic, asset, document, pilot, solution_urls):
    questions, page_issues = [], []
    if document is None or document.get("error"):
        return [], [{"issue": "pdf_layout_unavailable", "error": (document or {}).get("error")}]
    if any(
        "contains no problems to work through" in clean(line["text"]).lower()
        for page in document["pages"][:1] for line in page["lines"]
    ):
        asset["layout_disposition"] = "publisher_labeled_reference_only"
        return [], []
    matched = pilot.get(asset["url"])
    known = None
    if matched:
        if matched[1]["sha256"] != asset["sha256"] or matched[0] != topic["id"]:
            page_issues.append({"issue": "pilot_pin_or_topic_mismatch"})
        else:
            known = matched[1]
    pilot_keys = set()
    if known:
        for index, record in enumerate(known["questions"], 1):
            pilot_keys.add((record["page"], record["label"]))
            identifier = f'fm-ab-{topic["id"]}-{known["id"]}-{index:03d}'
            item = {
                "label": record["label"], "page": record["page"], "region": record["crop"],
                "region_basis": "manually_verified_pilot", "format": record["format"], "holds": [],
            }
            if record.get("directionsCrop"):
                item["directions_region"] = record["directionsCrop"]
            questions.append(report_item(topic, asset, item, identifier, [known["solutionUrl"]]))
    if asset["role"] == "corrective":
        embedded_keys = [
            f'{asset["url"]}#page={index}'
            for index, page in enumerate(document["pages"], 1)
            if any(page_heading(line["text"]) == "answers" for line in page["lines"])
        ]
        if embedded_keys:
            solution_urls = embedded_keys
    zone = None
    source = sha(asset["url"].encode())[:12]
    previous_candidate = None
    for page_number, page in enumerate(document["pages"], 1):
        candidates, zone, tally = page_candidates(page, asset["role"], zone)
        if not page["lines"]:
            page_issues.append({"page": page_number, "issue": "no_text_layer"})
        elif not candidates and zone not in {"notes", "answers"}:
            first_line = clean(page["lines"][0]["text"])
            if previous_candidate and re.match(r"^\(?[b-f][.)]\s", first_line, re.I):
                previous_candidate.setdefault("continuation_candidate_pages", []).append(page_number)
                previous_candidate["holds"].append("verify_multipart_continuation")
            else:
                page_issues.append({"page": page_number, "issue": "no_question_anchor"})
        if tally["unbounded"]:
            page_issues.append({"page": page_number, "issue": "unbounded_anchor", "count": tally["unbounded"]})
        for ordinal, item in enumerate(candidates, 1):
            if (page_number, item["label"]) in pilot_keys and item["section"] != "test_prep":
                continue
            item["page"] = page_number
            raw_name = Path(urlsplit(asset["url"]).path).name
            if (raw_name, page_number, item["label"]) in KNOWN_THIRD_PARTY:
                item["holds"].append("known_third_party_reuse")
            if topic["kind"] == "review" and "verify_review_coverage_and_provenance" not in item["holds"]:
                item["holds"].append("verify_review_coverage_and_provenance")
            identifier = f'fm-ab-{topic["id"]}-{source}-p{page_number}-{ordinal:02d}'
            previous_candidate = report_item(topic, asset, item, identifier, solution_urls)
            questions.append(previous_candidate)
    return questions, page_issues


def run(cache, output):
    index = cache.get(INDEX)
    lessons = discover_lessons(index.decode("utf-8", errors="replace"))
    with ThreadPoolExecutor(max_workers=6) as jobs:
        lessons = list(jobs.map(lambda lesson: bind_html(cache, lesson), lessons))
        urls = sorted({
            asset["url"] for lesson in lessons for asset in lesson["assets"]
            if asset["role"] != "excluded_bc_only"
        })
        downloads = dict(zip(urls, jobs.map(lambda url: bind_pdf(cache, url), urls), strict=True))
    print(f"Discovered {len(lessons)} lesson and review pages with {len(urls)} distinct PDF links", flush=True)

    for lesson in lessons:
        for asset in lesson["assets"]:
            if asset["role"] != "excluded_bc_only":
                asset.update(downloads[asset["url"]])
    candidate_urls = sorted({
        asset["url"] for lesson in lessons for asset in lesson["assets"]
        if asset["role"] in QUESTION_ROLES and "sha256" in asset
    })
    layout_paths = [str(cache.path(url)) for url in candidate_urls]
    with TemporaryDirectory(prefix="flippedmath-layout-") as scratch:
        documents = read_layout(layout_paths, Path(scratch))
    pilot = verified_pilot()
    bank = []
    seen = set()
    by_unit = defaultdict(Counter)
    for lesson in lessons:
        counts = by_unit[lesson["unit"]]
        counts[lesson["kind"] + "_pages"] += 1
        if lesson.get("error"):
            counts["lesson_errors"] += 1
        all_assets = lesson["assets"]
        solutions = [asset["url"] for asset in all_assets if asset["role"] == "solution" and "sha256" in asset]
        for asset in all_assets:
            if asset["role"] == "excluded_bc_only":
                counts["bc_document_links_excluded"] += 1
                continue
            counts["document_links"] += 1
            if "error" in asset:
                counts["asset_errors"] += 1
                continue
            if asset["role"] not in QUESTION_ROLES:
                continue
            key = (lesson["unit"], asset["sha256"])
            if key in seen:
                asset["deduplicated_within_unit"] = True
                continue
            seen.add(key)
            document = documents.get(str(cache.path(asset["url"])))
            asset["page_count"] = len(document["pages"]) if document else 0
            counts["source_documents"] += 1
            counts["source_pages"] += asset["page_count"]
            items, issues = extract_asset(lesson, asset, document, pilot, solutions)
            asset["question_candidates"] = len(items)
            if asset.get("layout_disposition") == "publisher_labeled_reference_only":
                counts["reference_only_documents"] += 1
            if issues:
                asset["layout_issues"] = issues
                counts["layout_issues"] += len(issues)
            for item in items:
                counts["candidate_items"] += 1
                counts["format_" + item["format"]] += 1
                counts[item["status"]] += 1
                if {"third_party_test_prep_review", "known_third_party_reuse"} & set(item["holds"]):
                    counts["provenance_hold"] += 1
            bank.extend(items)
    identities = {item["id"] for item in bank}
    if len(identities) != len(bank):
        raise ValueError("Question IDs are not unique")

    inventory = {
        "schema_version": 1, "course": "ap-calculus-ab", "review_only": True,
        "course_description": CED, "index_url": INDEX, "index_sha256": sha(index), "lessons": lessons,
        "excluded_bc_topics": sorted(BC_ONLY, key=lambda token: tuple(map(int, token.split(".")))),
    }
    summary = {
        "distinct_pdf_urls": len(urls),
        "distinct_pdf_bytes": len({doc["sha256"] for doc in downloads.values() if "sha256" in doc}),
        "successful_pdf_urls": sum("sha256" in doc for doc in downloads.values()),
        "pdf_download_errors": [{"url": url, **doc} for url, doc in downloads.items() if "error" in doc],
        "course": "ap-calculus-ab", "review_only": True,
        "units": by_unit, "totals": dict(sum(by_unit.values(), Counter())),
    }
    json_path(output / "inventory.json", inventory)
    json_path(output / "bank.json", {
        "schema_version": 1, "course": "ap-calculus-ab", "review_only": True, "questions": bank,
    })
    json_path(output / "summary.json", summary)
    print(json.dumps(summary, sort_keys=True), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--offline", action="store_true")
    args = parser.parse_args()
    protected = (REPO / "public", REPO / "content", REPO / "app", REPO / ".git")
    output, cache = args.out.resolve(), args.cache.resolve()
    if any(location.is_relative_to(path) for path in protected for location in (output, cache)):
        parser.error("Use private scratch folders outside serving, application, and Git paths")
    if cache.is_relative_to(output) or output.is_relative_to(cache):
        parser.error("Use separate output and cache folders")
    run(Cache(cache, args.offline), output)


if __name__ == "__main__":
    main()
