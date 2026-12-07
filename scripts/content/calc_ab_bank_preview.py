"""Render the private Calc AB bank review from deterministic catalogs."""
import argparse
import html
import json
import subprocess
from collections import Counter
from itertools import groupby
from pathlib import Path
from urllib.parse import urlsplit

from flippedmath_calc_ab import (
    cached_pdf, numeric_form_markup, pdf_page_dimensions, render_crop, section_blocks,
)

HERE = Path(__file__).resolve().parent
OFFICIAL_AP_HOSTS = {
    "apcentral.collegeboard.org",
    "secure-media.collegeboard.org",
    "www.collegeboard.com",
    "apstudents.collegeboard.org",
}
FORMS = {"standard": "Standard form", "form-b": "Form B", "set-1": "Set 1", "set-2": "Set 2"}
CALCULATOR = {"required": "Calculator required", "not-permitted": "No calculator"}


def escape(value):
    return html.escape(str(value), quote=True)


def official_pdf_link(url, page):
    parsed = urlsplit(url)
    if (
        parsed.scheme != "https" or parsed.netloc not in OFFICIAL_AP_HOSTS
        or not parsed.path.lower().endswith(".pdf") or parsed.fragment
        or type(page) is not int or page < 1
    ):
        raise ValueError(f"Invalid official PDF locator: {url!r}, page {page!r}")
    return escape(f"{url}#page={page}")


def released_questions(catalog):
    if catalog["course"] not in {"calc-ab", "ap-calculus-ab"}:
        raise ValueError("Expected an AP Calculus AB released FRQ catalog")
    items = sorted(catalog["items"], key=lambda item: (-item["year"], item["form"], item["question"]))
    sections = []
    seen = set()
    for (year, form), items_in_form in groupby(items, key=lambda item: (item["year"], item["form"])):
        questions = []
        for item in items_in_form:
            key = (year, form, item["question"])
            if key in seen:
                raise ValueError(f"Duplicate released FRQ: {key}")
            seen.add(key)
            prompt = official_pdf_link(item["questionUrl"], item["questionPage"])
            rubric = official_pdf_link(item["rubricUrl"], item["rubricPage"])
            label = CALCULATOR.get(item["calculator"], "")
            questions.append(
                f'<li class="calc-frq-item" id="{escape(item["id"])}"><p>Question {escape(item["question"])}'
                + (f' <span class="g5-caption g5-muted">· {escape(label)}</span>' if label else "")
                + f'</p><a href="{prompt}" target="_blank" rel="noopener">Open prompt</a>'
                + '<details><summary>Check your work</summary>'
                + f'<a href="{rubric}" target="_blank" rel="noopener">Official scoring guidelines</a></details></li>'
            )
        title = FORMS.get(form, form)
        sections.append(
            f'<details class="g5-card calc-question"><summary>{year} · {escape(title)}'
            f' <span class="g5-caption g5-muted">({len(questions)} questions)</span></summary>'
            f'<ul class="g5-stack">{"".join(questions)}</ul></details>'
        )
    return (
        '<section class="calc-activity" id="released-frqs"><h2 class="g5-heading">Released AP free-response questions</h2>'
        f'<p>{len(seen)} questions with official prompt and scoring links. Try the questions on paper, then check your work.</p>'
        + "".join(sections) + '</section>'
    )



def worksheet_pdf_link(url, page):
    parsed = urlsplit(url)
    if (
        parsed.scheme != "https" or parsed.netloc != "calculus.flippedmath.com"
        or not parsed.path.lower().endswith(".pdf") or parsed.fragment
        or type(page) is not int or page < 1
    ):
        raise ValueError(f"Invalid worksheet locator: {url!r}, page {page!r}")
    return escape(f"{url}#page={page}")


def worksheet_questions(catalog):
    if catalog["course"] != "ap-calculus-ab" or catalog["review_only"] is not True:
        raise ValueError("Expected the local FlippedMath worksheet review catalog")
    questions = catalog["questions"]
    if len({item["id"] for item in questions}) != len(questions):
        raise ValueError("Duplicate FlippedMath candidate IDs")
    formats = Counter(item["format"] for item in questions)
    known = sum(item["status"] == "pilot_reviewed" for item in questions)
    units = []
    for unit, unit_rows in groupby(sorted(questions, key=lambda row: (row["unit"], row["lesson_id"])), key=lambda row: row["unit"]):
        unit_rows = list(unit_rows)
        lessons = []
        for lesson, rows in groupby(unit_rows, key=lambda row: row["lesson_id"]):
            rows = list(rows)
            worksheets = []
            for url, source_rows in groupby(sorted(rows, key=lambda row: row["source_url"]), key=lambda row: row["source_url"]):
                source_rows = list(source_rows)
                name = Path(urlsplit(url).path).stem
                links = []
                for row in source_rows:
                    page = worksheet_pdf_link(url, row["page"])
                    label = "Question " + str(row["label"])
                    links.append(f'<li><a href="{page}" target="_blank" rel="noopener">{escape(label)}</a>'
                                 f' <span class="g5-caption g5-muted">· Page {row["page"]}</span></li>')
                worksheets.append(f'<details><summary>{escape(name)} · {len(source_rows)} items</summary><ul>{"".join(links)}</ul></details>')
            lessons.append(f'<details><summary>{escape(lesson)} · {len(rows)} items</summary>{"".join(worksheets)}</details>')
        units.append(f'<details class="g5-card calc-question"><summary>Unit {escape(unit)}'
                     f' <span class="g5-caption g5-muted">({len(unit_rows)} candidates)</span></summary>{"".join(lessons)}</details>')
    choices = sum(count for label, count in formats.items() if label in {"multiple_choice", "mcq", "multiple-choice", "multiple_choice_candidate"})
    return (
        '<section class="calc-activity" id="worksheets"><h2 class="g5-heading">FlippedMath worksheets</h2>'
        f'<p>{len(questions):,} extracted question candidates. {choices:,} have machine-detected choice formatting. '
        'Review the prompt, answer key, and source before using a candidate as a scored question.</p>'
        f'<p>{known} items have a reviewed pilot version. <a href="5.4.html#practice">Practice 5.4</a>'
        ' · <a href="5.5.html#practice">Practice 5.5</a></p>'
        + "".join(units) + "</section>"
    )



def reviewed_questions(files, cache, output, kind):
    books = [(manifest, json.loads(manifest.read_text())) for manifest in files]
    fields, verified = {}, []
    files_by_source = {}
    for manifest, book in books:
        for item in book["items"]:
            if item["provenance"] != "eligible-first-party-evidence":
                continue
            key = item["id"]
            if key in fields:
                raise ValueError(f"Duplicate reviewed practice item: {key}")
            text = {field: section_blocks(item[field], key)
                    for field in ("markdown", "directions", "afterFigure", "feedback") if item.get(field)}
            if kind == "mcq":
                choices = item["choices"]
                labels = [option["label"] for option in choices]
                if len(labels) < 2 or len(set(labels)) != len(labels) or item["solution"]["choice"] not in labels:
                    raise ValueError(f"Invalid reviewed choices: {key}")
                text.update({"choice_" + option["label"]: section_blocks(option["markdown"], key)
                             for option in choices if option.get("markdown")})
            fields[key] = text
            source = book["sources"][item["source"]["sourceId"]]
            verified.append((key, book.get("topic", manifest.stem), item, source))

    if not verified:
        return ""
    result = subprocess.run(
        ["node", str(HERE / "flippedmath_calc_ab_render_guide.mjs")],
        cwd=HERE.parents[1], check=True, text=True, stdout=subprocess.PIPE,
        input=json.dumps({"guides": {}, "topics": [], "questions": fields}),
    )
    markdown = json.loads(result.stdout)["questions"]
    images = output / "images"
    images.mkdir(exist_ok=True)
    groups = {}

    for key, topic, item, source in verified:
        page = item["source"]["page"]
        title = escape(item["source"]["printedNumber"])
        html_fields = markdown[key]

        def figure(value):
            if not value:
                return ""
            uri = source["uri"]
            if uri not in files_by_source:
                source_file = cached_pdf({"url": uri, "sha256": source["sha256"]}, cache)
                files_by_source[uri] = (source_file, {})
            source_file, pages = files_by_source[uri]
            if page not in pages:
                pages[page] = pdf_page_dimensions(source_file, page)
            image = render_crop(source_file, page, value["crop"], pages[page], images)
            return f'<img class="calc-question-figure" src="{escape(image)}" alt="{escape(value["alt"])}" loading="lazy">'

        if kind == "mcq":
            solution = escape(item["solution"]["choice"])
            choices = []
            for option in item["choices"]:
                label = escape(option["label"])
                choices.append(
                    '<label class="g5-choice calc-bank-option">'
                    f'<input type="radio" name="answer" value="{label}" required>'
                    f'<span>{label}.</span><span>{html_fields.get("choice_" + option["label"], "")}'
                    f'{figure(option.get("figure"))}</span></label>'
                )
            interaction = (
                f'<form class="calc-bank-mcq" data-key="{solution}"><fieldset class="g5-learning-fieldset">'
                f'<legend>Choose one answer</legend>{"".join(choices)}</fieldset>'
                '<button class="g5-button g5-button--primary" type="submit">Check answer</button>'
                '<p class="feedback" aria-live="polite"></p></form>'
            )
        else:
            interaction = numeric_form_markup(item["fields"])
        feedback = html_fields.get("feedback")
        reveal = f'<details class="calc-feedback"><summary>Show answer</summary>{feedback}</details>' if feedback else ""
        group = groups.setdefault(topic, [])
        group.append(
            f'<article class="g5-card calc-question" id="{escape(key)}"><h3>Question {title}</h3>'
            f'<div class="calc-question-text">{html_fields.get("directions", "")}'
            f'{html_fields.get("markdown", "")}{figure(item.get("figure"))}'
            f'{html_fields.get("afterFigure", "")}</div>{interaction}{reveal}</article>'
        )

    sections = []
    for topic, items in sorted(groups.items()):
        label = "Unit" if str(topic).isdigit() else "Topic"
        sections.append(f'<details class="g5-card calc-question"><summary>{label} {escape(topic)}'
                        f' <span class="g5-caption g5-muted">({len(items)} questions)</span></summary>'
                        f'{"".join(items)}</details>')
    section_id, title, description = (
        ("reviewed-mcqs", "Multiple-choice practice", "with their original choice order and a verified answer.")
        if kind == "mcq" else
        ("reviewed-blanks", "Fill in the blank", "with numeric answers checked immediately.")
    )
    return (
        f'<section class="calc-activity" id="{section_id}"><h2 class="g5-heading">{title}</h2>'
        f'<p>{len(verified)} FlippedMath items {description}</p>'
        + "".join(sections) + "</section>"
    )


def reviewed_choice_questions(files, cache, output):
    return reviewed_questions(files, cache, output, "mcq")



def course_practice_links(coverage):
    ready_topics = [row for row in coverage["topics"] if row["guideReady"]]
    units = []
    for unit, topics in groupby(ready_topics, key=lambda row: row["id"].split(".")[0]):
        items = []
        for row in topics:
            target = row["id"].replace(".", "-")
            items.append(
                f'<li><a href="unit-{escape(unit)}.html#topic-{escape(target)}-practice">'
                f'{escape(row["id"])} {escape(row["title"])}</a></li>'
            )
        units.append(f'<details class="g5-card calc-question"><summary>Unit {escape(unit)}</summary><ul>{"".join(items)}</ul></details>')
    return (
        '<section class="calc-activity" id="practice-by-topic"><h2 class="g5-heading">Practice by topic</h2>'
        f'<p>{sum(row["originalPractice"] for row in ready_topics)} GetA5 practice questions with worked answers.</p>'
        + "".join(units) + "</section>"
    )


def bank_preview(released=None, worksheets=None, reviewed_choices="", reviewed_blanks="", coverage=None):
    template = (HERE / "flippedmath_calc_ab_preview.html").read_text()
    head, _, remainder = template.partition("<!-- calc-main-start -->")
    _, _, tail = remainder.partition("<!-- calc-main-end -->")
    main = (
        '<main class="g5-page g5-learning calc-pilot"><nav class="g5-cluster calc-topic-nav" aria-label="Calculus AB">'
        + ('<a href="course.html">All Calc AB units</a>' if coverage else '<a href="unit-5.html">Unit 5 guide</a>')
        + ('<a href="formulas.html">Formulas &amp; Concepts</a>' if coverage and coverage.get("formulaCards") else '')
        + '<a href="5.4.html#practice">Topic 5.4 practice</a>'
        '<a href="5.5.html#practice">Topic 5.5 practice</a></nav>'
        '<h1 class="g5-heading calc-pilot-title">Calculus AB question bank</h1>'
        '<nav class="g5-cluster calc-activity-nav" aria-label="Bank sections">'
        + ('<a href="#practice-by-topic">Practice by topic</a>' if coverage else '')
        + ('<a href="#reviewed-mcqs">Multiple-choice practice</a>' if reviewed_choices else '')
        + ('<a href="#reviewed-blanks">Fill in the blank</a>' if reviewed_blanks else '')
        + ('<a href="#worksheets">FlippedMath worksheets</a>' if worksheets else '')
        + ('<a href="#released-frqs">Released AP FRQs</a>' if released else '') + '</nav>'
        + (course_practice_links(coverage) if coverage else "") + reviewed_choices + reviewed_blanks + (worksheet_questions(worksheets) if worksheets else '')
        + (released_questions(released) if released else '') + '</main>'
    )
    return (head + main + tail).replace("{{TITLE}}", "Calculus AB question bank").replace("{{TOPIC}}", "bank")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--released", required=True, type=Path)
    parser.add_argument("--worksheets", type=Path)
    parser.add_argument("--course-coverage", type=Path)
    parser.add_argument("--reviewed-mcq", type=Path, nargs="*", default=[])
    parser.add_argument("--reviewed-blank", type=Path, nargs="*", default=[])
    parser.add_argument("--cache", type=Path)
    parser.add_argument("--out", required=True, type=Path, help="Path to bank.html in a local staging root")
    args = parser.parse_args()
    if args.out.name != "bank.html":
        parser.error("The preview file must be called bank.html")
    source = json.loads(args.released.read_text())
    worksheets = json.loads(args.worksheets.read_text()) if args.worksheets else None
    if (args.reviewed_mcq or args.reviewed_blank) and args.cache is None:
        parser.error("Reviewed practice requires --cache")
    if args.cache:
        args.cache.mkdir(parents=True, exist_ok=True)
    choices = reviewed_choice_questions(args.reviewed_mcq, args.cache, args.out.parent)
    blanks = reviewed_questions(args.reviewed_blank, args.cache, args.out.parent, "blank")
    current_coverage = json.loads(args.course_coverage.read_text()) if args.course_coverage else None
    args.out.write_text(bank_preview(released=source, worksheets=worksheets,
                                     reviewed_choices=choices, reviewed_blanks=blanks, coverage=current_coverage))


if __name__ == "__main__":
    main()
