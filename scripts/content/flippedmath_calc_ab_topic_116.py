#!/usr/bin/env python3
"""Generate reviewed IVT blanks from pinned 1.16 corrective worksheets."""

import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess


WORKSHEET_BASE = "https://calculus.flippedmath.com/uploads/1/1/3/0/11305589/"
PINS = {
    "ca1": "c39acd41df36ceb54c369c631b0d4cfff15dcc300cc670c4631549318d78e5f3",
    "ca2": "825e2151860c1b0360bc609f65a3e79e0d40a02d70714a1335f6463c89b4a5a3",
}

# Visual transcription preserves signs and inequality symbols that PDFKit drops.
# Each question records its printed label, endpoints, and optional target.
# CA #1 questions 7 and 8 say f(x) but use a g(x) table. Keep both out.
TABLES = {
    "ca1": [
        ("f", [(0, -100), (2, -1), (4, -3), (7, 2), (10, -5)],
         [(2, 0, 10, None), (3, 2, 7, 1), (4, 0, 7, -2)]),
        ("g", [(-5, 2), (10, 6), (17, -5), (20, 9), (30, 1)], [(6, -5, 30, None)]),
    ],
    "ca2": [
        ("g", [(0, -4), (5, 8), (13, 20), (28, 11), (50, -15)],
         [(2, 0, 50, None), (3, 5, 28, 10), (4, 0, 28, 5)]),
        ("f", [(-12, 6), (-6, 30), (-1, -40), (30, -10), (40, 10)],
         [(6, -12, 40, None), (7, -1, 40, 15), (8, -12, -1, 3)]),
    ],
}


def read_answer_keys(paths):
    extractor = Path(__file__).with_name("flippedmath_calc_ab_course_pdf.swift")
    documents = json.loads(subprocess.check_output(["swift", str(extractor), *map(str, paths)], text=True))
    keys = []
    for ordinal, document in enumerate(documents, 1):
        if document.get("error") or len(document["pages"]) != 2:
            raise ValueError(f"Expected a two-page corrective worksheet for CA #{ordinal}")
        lines = [line["text"] for line in document["pages"][1]["lines"]]
        if f"Answers to 1.16 CA #{ordinal}" not in lines:
            raise ValueError(f"Unexpected answer key heading for CA #{ordinal}")
        answers = {}
        for line in lines:
            # PDFKit can put a pair of key cells on the same line.
            if not re.fullmatch(r"[234678]\.\s+\d+(?:\s+[234678]\.\s+\d+)*", line):
                continue
            for label, answer in re.findall(r"([234678])\.\s+(\d+)", line):
                question = int(label)
                if question in answers:
                    raise ValueError(f"Repeated answer for CA #{ordinal} question {label}")
                answers[question] = int(answer)
        keys.append(answers)
    return keys


def table_markdown(function, points):
    def row(values):
        return "| " + " | ".join(values) + " |"

    return "\n".join([
        row(["$x$", *(f"${x}$" for x, _ in points)]),
        row(["---"] * (len(points) + 1)),
        row([f"${function}(x)$", *(f"${y}$" for _, y in points)]),
    ])


def solution(function, points, left, right, target):
    values = [(x, y) for x, y in points if left <= x <= right]
    if not values or values[0][0] != left or values[-1][0] != right:
        raise ValueError(f"Question interval endpoints must both appear in the table: {left}, {right}")
    crossings = [(a, b) for (a, fa), (b, fb) in zip(values, values[1:]) if (fa - target) * (fb - target) < 0]
    hits = [x for x, y in values if y == target]
    if hits:
        raise ValueError("This question family requires the target to differ from every sampled output")
    if not crossings:
        return 0, (
            f"The table does not force ${function}(x)={target}$ on $[{left},{right}]$. "
            f"Connecting consecutive table points with line segments gives a continuous function that never reaches ${target}$. "
            "The minimum is **0**."
        )
    intervals = ", ".join(f"$({a},{b})$" for a, b in crossings)
    positions = "this interval" if len(crossings) == 1 else "each of these intervals"
    return len(crossings), (
        f"The sampled outputs lie on opposite sides of ${target}$ across {intervals}. "
        f"By the Intermediate Value Theorem, ${function}$ reaches ${target}$ at least once in {positions}. "
        f"Connecting consecutive table points with line segments reaches ${target}$ exactly that many times, "
        f"so the minimum is **{len(crossings)}**."
    )


def build(cache):
    sources = {}
    paths = []
    for source, digest in PINS.items():
        url = f"{WORKSHEET_BASE}calc_1.16_{source}.pdf"
        path = cache / f"{sha256(url.encode()).hexdigest()}.pdf"
        if sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError(f"Worksheet hash mismatch for {source}")
        paths.append(path)
        sources[source] = {"uri": url, "sha256": digest}

    items = []
    for (source, tables), key in zip(TABLES.items(), read_answer_keys(paths), strict=True):
        for function, points, questions in tables:
            table = table_markdown(function, points)
            for number, left, right, target in questions:
                interval = f"${left} \\le x \\le {right}$"
                if target is None:
                    prompt = f"On the interval {interval} what is the minimum number of zeros?"
                else:
                    prompt = f"For {interval}, what is the fewest possible times ${function}(x)={target}$?"
                minimum, feedback = solution(function, points, left, right, target if target is not None else 0)
                if key.get(number) != minimum:
                    raise ValueError(f"Derived answer disagrees with the key for {source} question {number}")
                items.append({
                    "id": f"fm-ab-1.16-{source}-blank-{number:03d}",
                    "provenance": "eligible-first-party-evidence",
                    "directions": f"Below is a table of values for a continuous function ${function}$.",
                    "markdown": f"{prompt}\n\n{table}",
                    "source": {"sourceId": source, "page": 1, "printedNumber": str(number)},
                    "answerSource": {"sourceId": source, "page": 2, "printedNumber": str(number)},
                    "fields": [{"label": "Minimum number", "accepted": [str(minimum)]}],
                    "feedback": feedback,
                })
    return {"course": "ap-calculus-ab", "topic": "1.16", "sources": sources, "items": items}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, required=True, help="FlippedMath course PDF cache")
    args = parser.parse_args()
    print(json.dumps(build(args.cache), indent=2))
