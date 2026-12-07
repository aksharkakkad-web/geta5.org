#!/usr/bin/env python3
"""Package the two pinned Topic 1.2 corrective worksheets from the offline PDF cache."""

import argparse
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory
import unicodedata

from flippedmath_calc_ab_course import Cache, read_layout, sha, write_atomic

BASE = "https://calculus.flippedmath.com/uploads/1/1/3/0/11305589"
DIRECTIONS = "Use the following graph to evaluate each problem."
SOURCES = {
    "ca1": "514551d881319f7a64cc9bbafc252322898108aac0ef74ee8ee539d92b728c52",
    "ca2": "6a7dcb4fb5afa5d3948b4bf222d4ed06a200a69047422dffff0d243cb95ec7ff",
}
CROPS = ([.095, .114, .461, .359], [.095, .412, .461, .654])

# Read from the plots independently of the answer grids. Each x belongs to the
# graph next to its numbered question. PDFKit extracts the limit arrow but drops
# its approach input, so those inputs are retained here as reviewed data.
PLOTS = {
    "ca1": (
        {
            "questions": "L-2 F4 F-2 L-1 L4 L0 L1 F1".split(),
            "limit": {-2: "3", -1: "2", 4: "0", 0: "-1", 1: "-1"},
            "point": {4: "-2", -2: "undefined", 1: "2"},
            "description": (
                "The curve reaches an open peak at (-2, 3), then descends through (-1, 2) to (0, -1). "
                "It stays at y = -1 to x = 3 with a hole at x = 1 and a filled dot at (1, 2). "
                "It then rises through an open circle at (4, 0), with a filled dot at (4, -2)."
            ),
        },
        {
            "questions": "L2 F-2 L-4 F3 L-2 L0 F2 L3".split(),
            "limit": {2: "1", -4: "3", -2: "2", 0: "0", 3: "1.5"},
            "point": {-2: "-1", 3: "-2", 2: "undefined"},
            "description": (
                "The graph slopes down through (-4, 3) to an open circle at (-2, 2) and curves down "
                "to (0, 0). It rises through open circles at (2, 1) and (3, 1.5), then descends. "
                "Separate filled dots are at (-2, -1) and (3, -2)."
            ),
        },
    ),
    "ca2": (
        {
            "questions": "L-3 F-1 L-1 L0 L1 L-2 F-3 F1".split(),
            "limit": {-3: "-1", -1: "-2", 0: "-3", 1: "-2", -2: "1"},
            "point": {-1: "undefined", -3: "2", 1: "-4"},
            "description": (
                "The graph runs flat at y = -3, rises through an open circle at (-3, -1) to (-2, 1), "
                "then falls through an open circle at (-1, -2) to (0, -3). It rises again through "
                "an open circle at (1, -2). Separate filled dots are at (-3, 2) and (1, -4)."
            ),
        },
        {
            "questions": "L-3 L-2 L2 F-3 F-2 L1 L-4 F2".split(),
            "limit": {-3: "2", -2: "2", 2: "2", 1: "-1", -4: "3"},
            "point": {-3: "1", -2: "undefined", 2: "-2"},
            "description": (
                "The curve peaks at (-4, 3) and falls to an open circle at (-3, 2). A horizontal "
                "segment ends at an open circle at (-2, 2). The graph drops to (0, -2), rises "
                "through (1, -1) to an open circle at (2, 2), then descends. Separate filled dots "
                "are at (-3, 1) and (2, -2)."
            ),
        },
    ),
}


def numbered_rows(lines, low, high):
    rows = {}
    for line in lines:
        if not low < line["box"][1] < high:
            continue
        value = unicodedata.normalize("NFKC", line["text"]).replace("−", "-")
        match = re.fullmatch(r"(\d+)\.\s+(.+)", value)
        if match is None:
            continue
        label, contents = int(match[1]), match[2]
        if label in rows:
            raise ValueError(f"Repeated item {label} between y={low} and y={high}")
        rows[label] = contents
    return rows


def package_questions(source_id, document):
    if document.get("error") or len(document["pages"]) != 1:
        raise ValueError(f"Expected a readable single-page Topic 1.2 worksheet for {source_id}")
    lines = document["pages"][0]["lines"]
    header = {line["text"] for line in lines if line["box"][1] < .09}
    if "1.2 Defining Limits" not in header or f"CA #{source_id[-1]}" not in header:
        raise ValueError(f"Worksheet heading changed for {source_id}")
    if sum(line["text"] == DIRECTIONS for line in lines) != 2:
        raise ValueError(f"Expected two sets of graph directions for {source_id}")

    # The printed CA #2 key heading incorrectly says #1. Match grid rows to
    # this file's own numbered questions and validate every value against its plot.
    keys = numbered_rows(lines, .83, .94)
    if set(keys) != set(range(1, 17)):
        raise ValueError(f"Expected 16 distinct answer-grid entries for {source_id}")

    for index, plot in enumerate(PLOTS[source_id]):
        low, high = ((.12, .37), (.42, .66))[index]
        prompts = numbered_rows(lines, low, high)
        first = index * 8 + 1
        if set(prompts) != set(range(first, first + 8)):
            raise ValueError(f"Expected eight numbered prompts for {source_id} graph {index + 1}")
        for number, spec in enumerate(plot["questions"], first):
            kind, x = spec[0], int(spec[1:])
            is_limit = kind == "L"
            prompt = "lim" if is_limit else f"f({x}) ="
            answer = plot["limit" if is_limit else "point"][x]
            if prompts[number] != prompt or keys[number] != answer:
                raise ValueError(f"Graph and extracted question or key disagree for {source_id} item {number}")
            yield make_item(source_id, index, number, x, is_limit, answer, plot)


def make_item(source_id, graph, number, x, is_limit, answer, plot):
    math = rf"\lim_{{x\to {x}}} f(x)" if is_limit else f"f({x})"
    graded = answer != "undefined"
    if is_limit:
        feedback = f"As $x$ approaches ${x}$ from either side, the graph approaches $y={answer}$, so ${math}={answer}$."
    elif graded:
        feedback = f"At $x={x}$, the graph includes the point $({x},{answer})$, so ${math}={answer}$."
    else:
        feedback = f"There is an open circle at $x={x}$ and no filled point there, so ${math}$ is undefined."
    loc = {"sourceId": source_id, "page": 1, "printedNumber": str(number)}
    item = {
        "id": f"fm-ab-1.2-{source_id}-{number:03}",
        "provenance": "eligible-first-party-evidence",
        "source": loc,
        "answerSource": loc,
        "directions": DIRECTIONS,
        "markdown": f"${math}=$",
        "figure": {"crop": CROPS[graph], "alt": f"Graph of f. {plot['description']}"},
        "feedback": feedback,
    }
    if graded:
        item["fields"] = [{"label": "Limit" if is_limit else "Function value", "accepted": [answer]}]
    return item


def build(cache_path):
    cache = Cache(cache_path, offline=True)
    sources = {key: {"uri": f"{BASE}/calc_1.2_{key}.pdf", "sha256": checksum} for key, checksum in SOURCES.items()}
    paths = {}
    for key, source in sources.items():
        url = source["uri"]
        if sha(cache.get(url)) != source["sha256"]:
            raise ValueError(f"PDF content changed for {url}")
        paths[key] = cache.path(url)

    with TemporaryDirectory() as temp:
        documents = read_layout(list(paths.values()), Path(temp))
    items = [item for key, path in paths.items() for item in package_questions(key, documents[str(path)])]
    if sum("fields" in item for item in items) != 28:
        raise ValueError("Expected 28 numeric and four undefined responses across the two worksheets")
    return sources, items


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, required=True, help="Pinned course cache with URL-hashed filenames")
    parser.add_argument("--out", type=Path, required=True, help="Directory for the generated review manifests")
    args = parser.parse_args()
    sources, items = build(args.cache)
    for kind in ("blank", "self-check"):
        rows = [item for item in items if ("fields" in item) == (kind == "blank")]
        manifest = {"course": "ap-calculus-ab", "topic": "1.2", "title": "Defining Limits", "sources": sources, "items": rows}
        data = json.dumps(manifest, ensure_ascii=False, indent=2) + "\n"
        write_atomic(args.out / f"flippedmath-{kind}-1.2.json", data.encode())
        print(f"{len(rows)} {kind} practice questions")


if __name__ == "__main__":
    main()
