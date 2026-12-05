"""Build the private eight-unit Calc AB guide and practice preview."""
import argparse
from collections import Counter, defaultdict
import html
import json
import math
from pathlib import Path
import re
import subprocess
from urllib.parse import urlsplit

from flippedmath_calc_ab import install_math_input_assets, numeric_form_markup, section_blocks
from flippedmath_calc_ab_course import AB_TOPICS, Cache, sha, write_atomic

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
CONTENT = REPO / "docs/content/ap-calculus-ab"
UNIT_TITLES = [
    "Limits and Continuity",
    "Differentiation: Definition and Fundamental Properties",
    "Differentiation: Composite, Implicit, and Inverse Functions",
    "Contextual Applications of Differentiation",
    "Analytical Applications of Differentiation",
    "Integration and Accumulation of Change",
    "Differential Equations",
    "Applications of Integration",
]
VIDEO = re.compile(r"(?:youtube(?:-nocookie)?\.com/embed/|youtu\.be/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])")
TOPIC_KEY = re.compile(r"\d+\.\d+(?=\s|$)")
SECTION_KEY = re.compile(r"[a-z0-9][a-z0-9-]*")
PRACTICE_KEY = re.compile(r"calc-ab-[a-z0-9][a-z0-9._-]*")


def lesson_title(lesson):
    full = {
        "6.4": "The Fundamental Theorem of Calculus and Accumulation Functions",
        "6.10": "Integrating Functions Using Long Division and Completing the Square",
    }
    return full.get(lesson["id"], TOPIC_KEY.sub("", lesson["title"], count=1).strip(" ·:-"))


def video_id(body):
    matches = set(VIDEO.findall(body.decode("utf-8")))
    if len(matches) != 1:
        raise ValueError(f"Expected one FlippedMath embed, found {len(matches)}")
    return matches.pop()


def blocks(markdown, where):
    if not isinstance(markdown, str) or not markdown.strip():
        raise ValueError(f"Empty Markdown at {where}")
    return section_blocks(markdown, where)


def legal_point(pair):
    return isinstance(pair, list) and len(pair) == 2 and all(type(v) in (int, float) and math.isfinite(v) for v in pair)


def check_figure(figure, where):
    if "type" in figure:
        if figure["type"] not in {"derivative-sign", "candidate-values"}:
            raise ValueError(f"Unknown legacy diagram at {where}")
        return
    for key in ("x", "y"):
        limits = figure[key]
        if not legal_point(limits) or limits[0] >= limits[1]:
            raise ValueError(f"Invalid plot bounds at {where}")
    if not figure.get("description") or not figure.get("caption") or not figure.get("curves"):
        raise ValueError(f"Missing plot description or curves at {where}")
    for curve in figure["curves"]:
        if len(curve["points"]) < 2 or not all(legal_point(pair) for pair in curve["points"]):
            raise ValueError(f"Invalid curve at {where}")
    for marker in figure.get("markers", []):
        if not legal_point([marker["x"], marker["y"]]):
            raise ValueError(f"Invalid marker at {where}")


def prepare_unit(document, lessons, videos, reviewed, used_ids):
    number = document["unit"]
    ids = [lesson["id"] for lesson in lessons]
    if [topic["id"] for topic in document["topics"]] != ids:
        raise ValueError(f"Unit {number} topic coverage must match {ids}")
    refs = document["sources"]
    if not refs:
        raise ValueError(f"Unit {number} needs source references")
    for source in refs:
        url = urlsplit(source["url"])
        if not source["title"] or url.scheme != "https" or not url.hostname or url.username or url.password:
            raise ValueError(f"Invalid source in unit {number}")

    topics = []
    for lesson, topic in zip(lessons, document["topics"], strict=True):
        identity = lesson["id"]
        section_ids = set()
        sections = []
        for section in topic["sections"]:
            key = section["id"]
            if not SECTION_KEY.fullmatch(key) or key in section_ids:
                raise ValueError(f"{identity} has an invalid or repeated section: {key}")
            section_ids.add(key)
            if not section.get("title"):
                raise ValueError(f"{identity} {key} needs a title")
            if "figure" in section:
                check_figure(section["figure"], identity)
            sections.append({**section, "blocks": blocks(section["markdown"], f"{identity} {key}")})
        if len(sections) < 2:
            raise ValueError(f"{identity} needs both conceptual teaching and a worked section")

        practice = []
        for item in topic["practice"]:
            item_id = item["id"]
            if not PRACTICE_KEY.fullmatch(item_id) or item_id in used_ids:
                raise ValueError(f"Invalid or repeated practice ID: {item_id}")
            used_ids.add(item_id)
            answer = item.get("fields")
            expression = item.get("response") == "expression"
            if "response" in item and (not expression or answer or "figure" in item):
                raise ValueError(f"Invalid expression response for {item_id}")
            practice.append({
                "id": item_id,
                "prompt": blocks(item["prompt"], f"{identity} prompt"),
                "answer": blocks(item["answer"], f"{identity} answer"),
                "form": numeric_form_markup(answer) if answer else "",
                "expression": expression,
                **({"figure": item["figure"]} if "figure" in item else {}),
            })
            if "figure" in item:
                check_figure(item["figure"], item_id)
        if len(practice) < 2:
            raise ValueError(f"{identity} needs two verified practice items")
        topics.append({
            "id": identity, "title": lesson_title(lesson), "youtubeId": videos[identity],
            "lessonUrl": lesson["url"], "sections": sections, "practice": practice,
            "reviewed": reviewed.get(identity, []),
        })
    return {
        "unit": number, "title": UNIT_TITLES[number - 1],
        "overview": blocks(document["overview"], f"Unit {number} overview"),
        "synthesis": blocks(document["synthesis"], f"Unit {number} synthesis"), "sources": refs,
        "topics": topics,
    }


def reviewed_links(lessons):
    asset_topics = {}
    for lesson in lessons:
        for asset in lesson["assets"]:
            asset_topics.setdefault(asset["url"], lesson["id"])
    links = defaultdict(list)
    for kind, anchor, label in (
        ("mcq", "reviewed-mcqs", "Multiple choice"),
        ("blank", "reviewed-blanks", "Fill in the blank"),
    ):
        for file in sorted(CONTENT.glob(f"flippedmath-{kind}-*.json")):
            manifest = json.loads(file.read_text())
            for item in manifest["items"]:
                if item["provenance"] != "eligible-first-party-evidence":
                    continue
                url = manifest["sources"][item["source"]["sourceId"]]["uri"]
                topic = asset_topics.get(url)
                if topic:
                    links[topic].append({"label": label, "href": f"bank.html#{item['id']}", "kind": anchor})
    for topic in ("5.4", "5.5"):
        links[topic].append({"label": "Worksheet practice", "href": f"{topic}.html#practice", "kind": "pilot"})
    return links




def prepare_formula_deck(document, lessons):
    if document["course"] != "ap-calculus-ab":
        raise ValueError("Formula deck belongs to another course")
    sources = document["sources"]
    if not sources:
        raise ValueError("Missing formula deck sources")
    for source in sources:
        url = urlsplit(source["url"])
        if not source["title"] or url.scheme != "https" or not url.hostname or url.username or url.password:
            raise ValueError("Invalid formula deck source")
    expected = {}
    for lesson in lessons:
        expected.setdefault(lesson["unit"], []).append(lesson)
    if [unit["unit"] for unit in document["units"]] != list(expected):
        raise ValueError("Formula deck unit order or coverage mismatch")

    units, seen = [], set()
    for unit in document["units"]:
        number = unit["unit"]
        if [topic["id"] for topic in unit["topics"]] != [lesson["id"] for lesson in expected[number]]:
            raise ValueError(f"Formula deck topic coverage mismatch in unit {number}")
        topics = []
        for topic, lesson in zip(unit["topics"], expected[number], strict=True):
            tag = topic["id"]
            if len(topic["cards"]) < 2 or not any(card["kind"] == "concept" for card in topic["cards"]):
                raise ValueError(f"Topic {tag} needs at least two items including a concept card")
            cards = []
            for card in topic["cards"]:
                key = card["id"]
                if key in seen or not PRACTICE_KEY.fullmatch(key) or not key.startswith(f"calc-ab-{tag}-"):
                    raise ValueError(f"Invalid or repeated formula deck ID: {key}")
                if card["kind"] not in {"formula", "concept"}:
                    raise ValueError(f"Invalid card kind for {key}")
                if not card["prompt"].strip() or "\n" in card["prompt"]:
                    raise ValueError(f"Expected a short formula deck prompt for {key}")
                seen.add(key)
                cards.append({**card, "answer": blocks(card["answer"], key)})
            topics.append({"id": tag, "title": lesson_title(lesson), "cards": cards})
        units.append({"unit": number, "title": UNIT_TITLES[number - 1], "topics": topics})
    return {"units": units, "sources": sources, "total": len(seen)}


def released_practice():
    directory = CONTENT / "released-frq"
    release = json.loads((directory / "catalog.json").read_text())["items"]
    reviews = json.loads((directory / "reviewed-unit-tags.json").read_text())
    items = {row["id"]: row for row in release}
    for review in reviews["items"]:
        item = items[review["id"]]
        if (item["questionUrl"] != reviews["sourceQuestionUrl"] or item["rubricUrl"] != reviews["sourceRubricUrl"]
                or not set(review["topics"]) <= AB_TOPICS
                or review["units"] != sorted({int(topic.split(".")[0]) for topic in review["topics"]})):
            raise ValueError(f'Invalid reviewed FRQ mapping for {review["id"]}')
        item["units"] = review["units"]
        item["unitMapping"] = "reviewed"
    return release


def coverage(units, lessons, raw_questions, frqs, reviewed):
    by_topic = Counter(item["lesson_id"] for item in raw_questions)
    ready = {topic["id"]: topic for unit in units for topic in unit["topics"]}
    topics = []
    for lesson in lessons:
        topic_id = lesson["id"]
        prepared = ready.get(topic_id)
        source_links = reviewed.get(topic_id, [])
        topics.append({
            "id": topic_id, "title": lesson_title(lesson),
            "worksheetCandidates": by_topic[topic_id],
            "reviewedMcqs": sum(link["kind"] == "reviewed-mcqs" for link in source_links),
            "reviewedBlanks": sum(link["kind"] == "reviewed-blanks" for link in source_links),
            "guideReady": bool(prepared),
            "originalPractice": len(prepared["practice"]) if prepared else 0,
            "originalNumeric": sum(bool(item["form"]) for item in prepared["practice"]) if prepared else 0,
        })
    return {
        "course": "ap-calculus-ab", "previewOnly": True,
        "topics": topics, "guideTopics": len(ready), "releasedFrqs": len(frqs),
        "releasedByUnit": {unit: sum(unit in question["units"] for question in frqs) for unit in range(1, 9)},
    }


def shell(template, main, title, page):
    head, mark, body = template.partition("<!-- calc-main-start -->")
    _, end, tail = body.partition("<!-- calc-main-end -->")
    if not mark or not end:
        raise ValueError("Practice preview shell markers were not found")
    return (head + main + tail).replace("{{TITLE}}", html.escape(title)).replace("{{TOPIC}}", page)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inventory", type=Path, required=True)
    parser.add_argument("--worksheets", type=Path, required=True)
    parser.add_argument("--cache", type=Path, required=True, help="Offline FlippedMath course source cache")
    parser.add_argument("--out", type=Path, required=True, help="Existing local Calc AB preview root")
    parser.add_argument("--allow-partial", action="store_true", help="Stage only complete units currently on disk")
    args = parser.parse_args()
    out = args.out.resolve()
    if any(out.is_relative_to(REPO / name) for name in (".git", "app", "content", "public")):
        parser.error("Use a local staging directory outside the serving tree")

    inventory = json.loads(args.inventory.read_text())
    all_lessons = inventory["lessons"]
    lessons = [lesson for lesson in all_lessons if lesson["kind"] == "lesson"]
    if len(lessons) != len(AB_TOPICS) or {lesson["id"] for lesson in lessons} != AB_TOPICS:
        raise ValueError("FlippedMath lesson inventory must match the 81 Calc AB topics")
    cache = Cache(args.cache, offline=True)
    videos = {}
    for lesson in lessons:
        page = cache.get(lesson["url"])
        if sha(page) != lesson["sha256"]:
            raise ValueError(f"FlippedMath lesson hash mismatch for {lesson['id']}")
        videos[lesson["id"]] = video_id(page)

    released = released_practice()
    worksheets = json.loads(args.worksheets.read_text())["questions"]
    reviewed = reviewed_links(all_lessons)
    deck_file = CONTENT / "formulas-concepts.json"
    formula_deck = prepare_formula_deck(json.loads(deck_file.read_text()), lessons) if deck_file.exists() else None
    units, used_ids = [], set()
    for number in range(1, 9):
        file = CONTENT / f"unit-guides/unit-{number}.json"
        if args.allow_partial and not file.exists():
            continue
        document = json.loads(file.read_text())
        if document["unit"] != number:
            raise ValueError(f"Wrong unit in {file.name}")
        unit = prepare_unit(document, [lesson for lesson in lessons if lesson["unit"] == number], videos, reviewed, used_ids)
        unit["hasFormulaDeck"] = formula_deck is not None
        unit["frqs"] = [question for question in released if number in question["units"]]
        units.append(unit)

    stats = coverage(units, lessons, worksheets, released, reviewed)
    stats["formulaCards"] = formula_deck["total"] if formula_deck else 0
    result = subprocess.run(
        ["node", str(HERE / "flippedmath_calc_ab_render_guide.mjs")],
        check=True, cwd=REPO, text=True, stdout=subprocess.PIPE,
        input=json.dumps({"guides": {}, "topics": [], "questions": {},
                          "courseUnits": units, "courseCoverage": stats, "unitTitles": UNIT_TITLES, "formulaDeck": formula_deck}),
    )
    rendered = json.loads(result.stdout)
    template = (HERE / "flippedmath_calc_ab_preview.html").read_text()
    out.mkdir(exist_ok=True, parents=True)
    install_math_input_assets(out)
    for unit in units:
        key = f"unit-{unit['unit']}"
        write_atomic(out / f"{key}.html", shell(template, rendered["courseUnits"][key], unit["title"], key).encode())
    write_atomic(out / "course.html", shell(template, rendered["courseIndex"], "AP Calculus AB study guides", "course").encode())
    if formula_deck:
        write_atomic(out / "formulas.html", shell(template, rendered["formulaDeck"], "Formulas & Concepts", "formulas").encode())
    write_atomic(out / "course-coverage.json", (json.dumps(stats, ensure_ascii=False, indent=2) + "\n").encode())
    print(f"Staged {len(units)} units, {stats['guideTopics']} topics, {sum(r['originalPractice'] for r in stats['topics'])} original practice items, {len(released)} released FRQs, {stats['formulaCards']} formula and concept cards.")


if __name__ == "__main__":
    main()
