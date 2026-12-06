"""Build and optionally refresh evidence for the link-only AP Calculus AB FRQ catalog."""

import argparse
import hashlib
import json
import re
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from flippedmath_calc_ab_course import AB_TOPICS


REPO = Path(__file__).resolve().parents[2]
DOCUMENTATION = REPO / "docs/content/ap-calculus-ab/released-frq"
DEFAULT_LEGACY = REPO / "public/data/ap-calculus-ab/frq"
OFFICIAL_ARCHIVE = "https://apcentral.collegeboard.org/courses/ap-calculus-ab/exam/past-exam-questions"
OFFICIAL_HOSTS = {"apcentral.collegeboard.org", "apstudents.collegeboard.org", "secure-media.collegeboard.org"}
LEGACY_NAME = re.compile(r"calc-ab-(\d{4})-frq-([1-6])\.json")
QUESTION_HEADING = re.compile(r"^((?:[1-6]\.\s+)+)\S")
RUBRIC_HEADING = re.compile(r"^Question\s+([1-6])\b", re.IGNORECASE)
REQUIRED = re.compile(r"\b(?:a (?:graphing )?calculator is required|graphing calculator required)\b", re.IGNORECASE)
PROHIBITED = re.compile(
    r"\b(?:no (?:graphing )?calculator (?:is )?allowed|graphing calculator not allowed|"
    r"(?:a |a graphing )?calculator is not allowed|you may not use a calculator)\b",
    re.IGNORECASE,
)
PDF_LIMIT = 32 * 1024 * 1024
PDFKIT = """
import Foundation
import PDFKit

var pagesByFile: [String: [String]] = [:]
for path in CommandLine.arguments.dropFirst() {
    let url = URL(fileURLWithPath: path)
    guard let pdf = PDFDocument(url: url), pdf.pageCount > 0 else { continue }
    pagesByFile[url.lastPathComponent] = (0..<pdf.pageCount).map { pdf.page(at: $0)?.string ?? "" }
}
let encoded = try JSONEncoder().encode(pagesByFile)
FileHandle.standardOutput.write(encoded)
"""


def official_pdf_url(url):
    parsed = urlsplit(url)
    return (parsed.scheme == "https" and parsed.netloc in OFFICIAL_HOSTS
            and parsed.path.lower().endswith(".pdf") and not parsed.fragment)


def locate_questions(pages, kind):
    pattern = QUESTION_HEADING if kind == "questions" else RUBRIC_HEADING
    starts, calculators = [], []
    active_calculator = "unknown"
    for number, page in enumerate(pages, 1):
        if REQUIRED.search(page):
            active_calculator = "required"
        elif PROHIBITED.search(page):
            active_calculator = "not-permitted"
        for raw_line in page.splitlines():
            match = pattern.match(raw_line.strip())
            if not match:
                continue
            headings = re.findall(r"([1-6])\.", match[1]) if kind == "questions" else [match[1]]
            for heading in headings:
                if int(heading) == len(starts) + 1:
                    starts.append(number)
                    calculators.append(active_calculator)
    if len(starts) != 6:
        raise ValueError(f"Question {len(starts) + 1} has no unambiguous starting page in {kind}")
    return starts, calculators


def read_legacy(directory):
    records, invalid, file_count = {}, [], 0
    for filename in sorted(directory.iterdir()):
        match = LEGACY_NAME.fullmatch(filename.name)
        if not match:
            continue
        year, number = map(int, match.groups())
        file_count += 1
        try:
            record = json.loads(filename.read_text())
            units = record["related_units"]
            if (
                record.get("year") != year or record.get("id") != filename.stem
                or record.get("subject") != "ap-calculus-ab" or record.get("source") != "released"
                or not isinstance(units, list)
                or any(type(unit) is not int or unit not in range(1, 9) for unit in units)
            ):
                raise ValueError("unexpected identity or unit mapping")
        except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
            invalid.append({"file": filename.name, "reason": str(error)})
            continue
        records[(year, number)] = {"units": sorted(set(units))}
    return records, {"fileCount": file_count, "validCount": len(records), "invalid": invalid}


def build_catalog(sources, legacy, legacy_audit):
    releases, items = [], []
    seen = set()
    linked_legacy = set()
    for release in sorted(sources["releases"], key=lambda entry: (-entry["year"], entry["form"])):
        year, form = release["year"], release["form"]
        if form not in {"standard", "form-b"} or (year, form) in seen:
            raise ValueError(f"Unsupported or duplicate release form: {year} {form}")
        seen.add((year, form))
        for key in ("questionUrl", "rubricUrl"):
            if not official_pdf_url(release[key]):
                raise ValueError(f"Invalid official PDF URL in {year} {form}: {key}")
        for field in ("questionPages", "rubricPages", "calculator"):
            if len(release[field]) != 6:
                raise ValueError(f"Expected six entries in {year} {form} {field}")
        for field in ("questionPages", "rubricPages"):
            numbers = release[field]
            if any(type(value) is not int or value < 1 for value in numbers) or numbers != sorted(numbers):
                raise ValueError(f"Invalid PDF page identifiers in {year} {form} {field}")
        calculators = release["calculator"]
        if any(value not in {"required", "not-permitted", "unknown"} for value in calculators):
            raise ValueError(f"Invalid calculator status in {year} {form}")

        suffix = "" if form == "standard" else f"-{form}"
        releases.append({"year": year, "form": form, "questionCount": 6,
                         "questionUrl": release["questionUrl"], "rubricUrl": release["rubricUrl"]})
        for index, (prompt_page, rubric_page, calculator) in enumerate(
            zip(release["questionPages"], release["rubricPages"], calculators, strict=True), 1
        ):
            entry = legacy.get((year, index)) if form == "standard" else None
            if entry:
                linked_legacy.add((year, index))
            items.append({
                "id": f"calc-ab-{year}{suffix}-frq-{index}",
                "year": year, "form": form, "question": index, "calculator": calculator,
                "units": entry["units"] if entry else [],
                "unitMapping": "legacy" if entry else "unmapped",
                "questionUrl": release["questionUrl"], "rubricUrl": release["rubricUrl"],
                "questionPage": prompt_page, "rubricPage": rubric_page,
            })
    missing = sorted({year for year, number in legacy.keys() - linked_legacy})
    return {
        "schemaVersion": 1, "course": "calc-ab", "officialArchive": OFFICIAL_ARCHIVE,
        "releases": releases, "items": items,
        "audit": {
            "legacy": {**legacy_audit, "linkedCount": len(linked_legacy), "unlinkedYears": missing},
            "gaps": sources["gaps"],
        },
    }


def apply_reviewed_tags(catalog, reviewed):
    entries = {item["id"]: item for item in catalog["items"]}
    seen = set()
    for release in reviewed["releases"]:
        for review in release["items"]:
            item_id = review["id"]
            item = entries.get(item_id)
            topics = review["topics"]
            if (item is None or item_id in seen or not topics or len(set(topics)) != len(topics)
                    or not set(topics) <= AB_TOPICS
                    or (item["questionUrl"], item["rubricUrl"]) != (release["questionUrl"], release["rubricUrl"])
                    or review["units"] != sorted({int(topic.split(".")[0]) for topic in topics})):
                raise ValueError(f"Invalid reviewed FRQ mapping for {item_id}")
            seen.add(item_id)
            item.update(units=review["units"], topics=topics, unitMapping="reviewed")


def cached_pdf(url, digest, path):
    if not official_pdf_url(url):
        raise ValueError(f"Rejected unofficial or non-PDF source: {url}")
    if path.exists():
        data = path.read_bytes()
    else:
        request = Request(url, headers={"User-Agent": "GetA5 Calc AB source verification/1.0"})
        with urlopen(request, timeout=25) as response:
            if not official_pdf_url(response.geturl()):
                raise ValueError(f"Official URL redirected away from a PDF: {url}")
            data = response.read(PDF_LIMIT + 1)
    if len(data) > PDF_LIMIT or not data.startswith(b"%PDF-"):
        raise ValueError(f"Source is not a PDF within the expected size: {url}")
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"Source PDF changed: {url}")
    if not path.exists():
        path.write_bytes(data)
    return path


def verify_sources(releases, cache):
    cache.mkdir(parents=True, exist_ok=True)
    pdf_paths = {}
    for release in releases:
        prefix = f"{release['year']}-{release['form']}"
        pdf_paths[prefix] = [
            cached_pdf(release["questionUrl"], release["questionSha256"], cache / f"{prefix}-frq.pdf"),
            cached_pdf(release["rubricUrl"], release["rubricSha256"], cache / f"{prefix}-sg.pdf"),
        ]
    with tempfile.TemporaryDirectory() as directory:
        swift = Path(directory) / "pdf-pages.swift"
        swift.write_text(PDFKIT)
        result = subprocess.run(["swift", str(swift), *(str(p) for pair in pdf_paths.values() for p in pair)],
                                check=True, capture_output=True, text=True)
        text_by_name = json.loads(result.stdout)
    for release in releases:
        prefix = f"{release['year']}-{release['form']}"
        question_path, rubric_path = pdf_paths[prefix]
        questions, rubric = text_by_name[question_path.name], text_by_name[rubric_path.name]
        for pages, label in ((questions, "free-response questions"), (rubric, "scoring guidelines")):
            cover = " ".join(pages[0].lower().split())
            if ("calculus ab" not in cover or str(release["year"]) not in cover or label not in cover
                    or ("form b" in cover) != (release["form"] == "form-b")):
                raise ValueError(f"Unexpected {label} PDF cover for {prefix}")
        question_pages, question_calculators = locate_questions(questions, "questions")
        rubric_pages, rubric_calculators = locate_questions(rubric, "rubric")
        if question_pages != release["questionPages"] or rubric_pages != release["rubricPages"]:
            raise ValueError(f"PDF page locations changed for {prefix}")
        for expected, question, score in zip(release["calculator"], question_calculators, rubric_calculators, strict=True):
            evidence = {question, score} - {"unknown"}
            if (evidence and evidence != {expected}) or (not evidence and expected != "unknown"):
                raise ValueError(f"Conflicting calculator evidence for {prefix}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sources", type=Path, default=DOCUMENTATION / "sources.json")
    parser.add_argument("--legacy", type=Path, default=DEFAULT_LEGACY)
    parser.add_argument("--out", type=Path, default=DOCUMENTATION / "catalog.json")
    parser.add_argument("--reviewed-tags", type=Path, help="Reviewed topic mappings (defaults to the file beside sources.json)")
    parser.add_argument("--verify", action="store_true", help="Validate PDF hashes, covers, and page locations using macOS PDFKit")
    parser.add_argument("--cache", type=Path, help="Local PDF cache used only with --verify")
    args = parser.parse_args()
    if args.verify and not args.cache:
        parser.error("--verify requires --cache")
    sources = json.loads(args.sources.read_text())
    legacy, legacy_audit = read_legacy(args.legacy)
    catalog = build_catalog(sources, legacy, legacy_audit)
    tags = args.reviewed_tags or args.sources.with_name("reviewed-unit-tags.json")
    if args.reviewed_tags or tags.exists():
        apply_reviewed_tags(catalog, json.loads(tags.read_text()))
    if args.verify:
        verify_sources(sources["releases"], args.cache)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + "\n")
    print(f"{len(catalog['items'])} paired FRQs across {len(catalog['releases'])} releases; "
          f"{legacy_audit['validCount']}/{legacy_audit['fileCount']} legacy records parsed")


if __name__ == "__main__":
    main()
