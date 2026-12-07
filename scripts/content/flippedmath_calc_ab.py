"""Build a local review bank from explicitly mapped FlippedMath PDF regions."""

import argparse
import hashlib
import html
import json
import math
import random
import re
import shutil
import subprocess
from pathlib import Path
from urllib.parse import urldefrag, urlsplit
from urllib.request import urlopen

from v2_study_adapter import guide_blocks

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
PDF_HOST = "calculus.flippedmath.com"
PDF_LIMIT = 25 * 1024 * 1024
DPI = 144
FORMATS = {
    "multiple_choice": "Multiple choice",
    "short_answer": "Short answer",
    "sketch": "Draw in your notebook",
    "written": "Solve in your notebook",
}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def question_id(topic, source, ordinal):
    return f"fm-ab-{topic}-{source}-{ordinal:03d}"


def source_url(value, suffix):
    url = urlsplit(value)
    if url.scheme != "https" or url.netloc != PDF_HOST or not url.path.endswith(suffix) or url.fragment or url.query:
        raise ValueError(f"Unexpected FlippedMath URL: {value}")
    return value


def cached_pdf(source, cache):
    url = source_url(source["url"], ".pdf")
    path = cache / Path(urlsplit(url).path).name
    if path.exists():
        data = path.read_bytes()
    else:
        with urlopen(url, timeout=30) as response:
            source_url(response.geturl(), ".pdf")
            data = response.read(PDF_LIMIT + 1)
    if len(data) > PDF_LIMIT or not data.startswith(b"%PDF") or digest(data) != source["sha256"]:
        raise ValueError(f"PDF signature or SHA-256 mismatch: {url}")
    if not path.exists():
        path.write_bytes(data)
    return path


def pdf_page_dimensions(path, page):
    if type(page) is not int or page < 1:
        raise ValueError(f"Invalid PDF page: {page!r}")
    info = subprocess.run(
        ["pdfinfo", "-f", str(page), "-l", str(page), str(path)],
        check=True, capture_output=True, text=True,
    ).stdout
    size = re.search(r"Page\s+\d+\s+size:\s+([\d.]+) x ([\d.]+) pts", info)
    angle = re.search(r"Page\s+\d+\s+rot:\s+(\d+)", info)
    if not size or not angle or angle[1] != "0":
        raise ValueError(f"Unsupported page layout: {path.name}, page {page}")
    return [math.ceil(float(value) * DPI / 72) for value in size.groups()]


def render_crop(path, page, rect, dimensions, images):
    if len(rect) != 4 or not 0 <= rect[0] < rect[2] <= 1 or not 0 <= rect[1] < rect[3] <= 1:
        raise ValueError(f"Invalid normalized crop: {rect!r}")
    width, height = dimensions
    left, top = math.floor(rect[0] * width), math.floor(rect[1] * height)
    right, bottom = math.ceil(rect[2] * width), math.ceil(rect[3] * height)
    result = subprocess.run(
        ["pdftoppm", "-f", str(page), "-l", str(page), "-singlefile", "-png", "-r", str(DPI),
         "-x", str(left), "-y", str(top), "-W", str(right - left), "-H", str(bottom - top), str(path)],
        check=True, capture_output=True,
    ).stdout
    if not result.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError(f"Missing crop: {path.name}, page {page}")
    name = digest(result) + ".png"
    (images / name).write_bytes(result)
    return "images/" + name


def make_variant(seed):
    rng = random.Random(seed)
    r = rng.randint(-8, 4)
    s = r + rng.randint(2, 6)
    a = rng.randint(1, 5)
    choices = [r, s, r - 1, s + 1]
    rng.shuffle(choices)
    return {"a": a, "r": r, "s": s, "choices": choices, "key": choices.index(r)}


def notebook_sketch_markup():
    def chart_point(x):
        y = x ** 3 / 3 - 4 * x
        return f"{210 + 46 * x:.1f},{140 - 15 * y:.1f}"

    points = " ".join(chart_point(step / 16) for step in range(-64, 65))
    minimum, maximum = chart_point(2).split(","), chart_point(-2).split(",")
    return f"""
    <section id="notebook-sketch" class="calc-practice calc-activity"><h2 class="g5-heading">Notebook sketch</h2>
      <article class="g5-card calc-question"><p>Suppose f′(x) = (x + 2)(x − 2). Sketch one possible graph of f on paper.</p>
        <details><summary>Show sketch</summary>
          <svg viewBox="0 0 420 280" width="420" role="img" aria-labelledby="sketch-title sketch-description">
            <title id="sketch-title">One possible graph of f</title>
            <desc id="sketch-description">The curve increases to x equals negative two, decreases until x equals two, then increases again.</desc>
            <path d="M22 140H398M210 18V262" stroke="#849887" fill="none"/>
            <text x="400" y="143">x</text>
            <text x="215" y="22">f(x)</text>
            <polyline points="{points}" fill="none" stroke="#205f35" stroke-width="3"/>
            <circle cx="{maximum[0]}" cy="{maximum[1]}" r="4" fill="#205f35"/>
            <circle cx="{minimum[0]}" cy="{minimum[1]}" r="4" fill="#205f35"/>
            <text x="99" y="49">x = −2</text><text x="287" y="248">x = 2</text>
          </svg>
          <ul><li>Local maximum at x = −2 and local minimum at x = 2.</li>
              <li>Increasing to the left of −2 and to the right of 2, decreasing between them.</li>
              <li>The vertical position can differ because the problem gives only the derivative.</li></ul>
        </details>
      </article>
    </section>"""


def as_string(value):
    return html.escape(str(value), quote=True)


def section_blocks(markdown, identifier):
    return guide_blocks(markdown, identifier) or [{"type": "markdown", "markdown": markdown}]



def numeric_form_markup(fields):
    if not fields:
        raise ValueError("Numeric practice needs at least one checked field")
    controls = []
    for i, field in enumerate(fields, 1):
        keys, label = field["accepted"], field["label"]
        if not isinstance(label, str) or not label.strip() or not isinstance(keys, list) or not keys:
            raise ValueError("Invalid numeric answer field")
        for key in keys:
            if not isinstance(key, str) or len(key) > 60:
                raise ValueError("Invalid numeric answer key")
            if not re.fullmatch(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)", key):
                fraction = re.fullmatch(r"[+-]?[0-9]+/[+-]?[0-9]+", key)
                if not fraction or int(key.split("/")[1]) == 0:
                    raise ValueError(f"Unsupported numeric answer key: {key!r}")
        encoded = as_string(json.dumps(keys))
        controls.append(
            f'<div class="calc-answer-field"><label class="g5-label">{as_string(label)}'
            f'<input class="g5-input" name="value-{i}" data-accepted="{encoded}"'
            ' inputmode="decimal" required autocomplete="off" spellcheck="false"></label>'
            f'<div class="calc-answer-keys" role="group" aria-label="Number keys for {as_string(label)}">'
            '<button type="button" class="g5-button g5-button--secondary" data-insert="-" aria-label="Insert minus sign">−</button>'
            '<button type="button" class="g5-button g5-button--secondary" data-insert="." aria-label="Insert decimal point">.</button>'
            '<button type="button" class="g5-button g5-button--secondary" data-insert="/" aria-label="Insert fraction">⁄</button>'
            '<button type="button" class="g5-button g5-button--secondary" data-math-move="moveToPreviousChar" aria-label="Move cursor left" hidden>←</button>'
            '<button type="button" class="g5-button g5-button--secondary" data-math-move="moveToNextChar" aria-label="Move cursor right" hidden>→</button>'
            '</div></div>'
        )
    return (
        '<form class="numeric"><div class="g5-cluster calc-answer-row">'
        + "".join(controls)
        + '<button type="submit" class="g5-button g5-button--primary">Check answer</button></div>'
        '<p class="feedback" aria-live="polite"></p></form>'
    )


def install_math_input_assets(output):
    shutil.copyfile(HERE / "calc_ab_notation.js", output / "calc-notation.js")
    mathlive = REPO / "node_modules" / "mathlive"
    editor_dir = output / "mathlive"
    editor_dir.mkdir(exist_ok=True)
    shutil.copyfile(mathlive / "mathlive.min.mjs", editor_dir / "mathlive.min.mjs")
    shutil.copyfile(mathlive / "LICENSE.txt", editor_dir / "LICENSE.txt")
    shutil.copytree(mathlive / "fonts", editor_dir / "fonts", dirs_exist_ok=True)


def question_markup(q, native):
    label, title = as_string(q["label"]), FORMATS[q["format"]]
    figure = ""
    if q.get("figure"):
        figure = f'<img class="calc-question-figure" src="{as_string(q["figure"])}" alt="{as_string(q["figureAlt"])}" loading="lazy">'
    answer = q.get("answer", {})
    interaction = ""
    if q["format"] == "multiple_choice" and answer.get("choice"):
        key = as_string(answer["choice"])
        buttons = "".join(
            f'<button class="g5-button" type="button" data-choice="{letter}">{letter}</button>'
            for letter in q.get("choiceLabels", ["A", "B", "C", "D"])
        )
        interaction = f'<div class="g5-cluster choices" data-key="{key}">{buttons}</div><p class="feedback" aria-live="polite"></p>'
    elif q["format"] == "short_answer":
        fields = answer.get("fields")
        if fields is None and answer.get("accepted"):
            fields = [{"label": "Answer", "accepted": answer["accepted"]}]
        if fields:
            interaction = numeric_form_markup(fields)
    after_figure = "" if answer.get("replaceAfterFigure") else native.get("afterFigure", "")
    feedback = native.get("feedback")
    if feedback is None and answer.get("accepted"):
        feedback = f'<p>{as_string(answer["accepted"][0])}</p>'
    reveal = f'<details class="calc-feedback"><summary>Show answer</summary>{feedback}</details>' if feedback else ""
    return (
        f'<article class="g5-card calc-question" id="{as_string(q["id"])}">'
        f'<header><h3>Question {label}</h3><p class="g5-caption g5-muted">{title}</p></header>'
        f'<div class="calc-question-text">{native.get("directions", "")}{native["markdown"]}'
        f'{figure}{after_figure}</div>{interaction}{reveal}</article>'
    )


def variant_markup():
    questions = []
    for seed in range(6):
        item = make_variant(seed)
        terms = "".join(f"(x − {root})" if root >= 0 else f"(x + {-root})" for root in (item["r"], item["s"]))
        choices = "".join(
            f'<button class="g5-button" type="button" data-choice="{index}">{choice}</button>'
            for index, choice in enumerate(item["choices"])
        )
        explanation = (
            f'The derivative is positive to the left of {item["r"]} and negative between '
            f'{item["r"]} and {item["s"]}. That change gives a local maximum at x = {item["r"]}.'
        )
        hidden = "" if seed == 0 else " hidden"
        questions.append(
            f'<div class="variant"{hidden}><p>If f′(x) = {item["a"]}{terms}, at which x-value does f have a local maximum?</p>'
            f'<div class="g5-cluster choices" data-key="{item["key"]}" data-explanation="{as_string(explanation)}">{choices}</div>'
            '<p class="feedback" aria-live="polite"></p></div>'
        )
    return (
        '<section id="variants" class="calc-practice calc-activity"><h2 class="g5-heading">Try another like this</h2><article class="g5-card calc-question">'
        + "".join(questions) + '<button id="next-variant" class="g5-button g5-button--quiet" type="button">New version</button></article></section>'
    )


def build_topic(topic, notes, rendered, native, output, cache, template):
    topic_id = topic["id"]
    if not re.fullmatch(r"5\.[45]", topic_id) or not re.fullmatch(r"[\w-]{11}", topic["youtubeId"], re.ASCII):
        raise ValueError("Unexpected pilot topic or video ID")
    lesson = source_url(topic["lessonUrl"], ".html")
    images = output / "images"
    questions = []
    blocks = []
    seen_sources = set()
    for source in topic["sources"]:
        source_id = source["id"]
        if source_id not in {"packet", "ca1", "ca2"} or source_id in seen_sources:
            raise ValueError(f"Invalid or repeated source ID: {source_id!r}")
        seen_sources.add(source_id)
        path = cached_pdf(source, cache)
        solution = source["solutionUrl"]
        base, fragment = urldefrag(solution)
        source_url(base, ".pdf")
        if fragment and not re.fullmatch(r"page=[1-9]\d{0,2}", fragment):
            raise ValueError(f"Invalid worksheet solution page: {solution}")
        dimensions = {}
        cards = []
        for ordinal, raw in enumerate(source["questions"], 1):
            page = raw["page"]
            if page not in dimensions:
                dimensions[page] = pdf_page_dimensions(path, page)
            q = {
                "id": question_id(topic_id, source_id, ordinal),
                "label": raw["label"],
                "format": raw["format"],
                "page": page,
                "sourceUrl": source["url"],
                "sourceSha256": source["sha256"],
                "solutionUrl": solution,
                "originalCrop": raw["crop"],
            }
            if "directionsCrop" in raw:
                q["originalDirectionsCrop"] = raw["directionsCrop"]
            if "answer" in raw:
                q["answer"] = raw["answer"]
            if "choiceLabels" in raw:
                q["choiceLabels"] = raw["choiceLabels"]
            content = native[q["id"]]
            if "figureCrop" in content:
                if not content.get("figureAlt"):
                    raise ValueError(f'Question figure lacks alt text: {q["id"]}')
                q["figure"] = render_crop(path, page, content["figureCrop"], dimensions[page], images)
                q["figureAlt"] = content["figureAlt"]
            q.update({key: content[key] for key in ("markdown", "directions", "afterFigure", "feedback") if key in content})
            cards.append(question_markup(q, rendered["questions"][q["id"]]))
            questions.append(q)
        group = {"packet": "Lesson practice", "ca1": "Corrective assignment 1", "ca2": "Corrective assignment 2"}[source_id]
        blocks.append(f'<section class="calc-practice-group"><h3 class="g5-heading">{group}</h3>{"".join(cards)}</section>')
    release = {
        "topic": topic_id,
        "questions": questions,
        "reviewOnly": True,
        "variants": [make_variant(seed) for seed in range(6)] if topic_id == "5.4" else [],
    }
    (output / f"{topic_id}.json").write_text(json.dumps(release, indent=2, ensure_ascii=False) + "\n")
    render = template.replace("{{TITLE}}", as_string(topic["title"])).replace("{{TOPIC}}", topic_id)
    render = render.replace("{{VIDEO}}", topic["youtubeId"]).replace("{{LESSON}}", as_string(lesson))
    render = render.replace("{{QUESTIONS}}", "".join(blocks))
    render = render.replace("{{GUIDE}}", rendered["guides"][topic_id])
    render = render.replace("{{SKETCH}}", notebook_sketch_markup() if topic_id == "5.4" else "")
    render = render.replace("{{VARIANTS}}", variant_markup() if topic_id == "5.4" else "")
    (output / f"{topic_id}.html").write_text(render)
    if notes:
        sections = []
        for section in notes["sections"]:
            rendered_section = {key: section[key] for key in ("id", "title")}
            body = section_blocks(section["markdown"], section["id"])
            if len(body) == 1 and body[0]["type"] == "markdown":
                rendered_section["markdown"] = body[0]["markdown"]
            else:
                rendered_section["blocks"] = body
            sections.append(rendered_section)
        cards = [{key: card[key] for key in ("id", "prompt", "answer")} for card in notes["cards"]]
        activities = {
            "guide": {"sections": sections, "prompts": [], "youtubeId": topic["youtubeId"]},
            "vocab": {"cards": cards, "practiceIds": [card["id"] for card in cards]},
        }
        version = digest(json.dumps(activities, ensure_ascii=False, sort_keys=True).encode())[:12]
        package = {
            "schemaVersion": 1, "course": "calc-ab", "topic": topic_id, "title": topic["title"],
            "version": "calc-ab-" + topic_id + "-" + version,
            "publicationApproved": False, "activities": activities,
        }
        (output / "calc-ab" / f"{topic_id}.json").write_text(json.dumps(package, indent=2, ensure_ascii=False) + "\n")
    return len(questions)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--cache", type=Path, required=True)
    args = parser.parse_args()
    output, cache = args.out.resolve(), args.cache.resolve()
    protected = [REPO / name for name in (".git", "app", "content", "public")]
    if any(output.is_relative_to(root) or cache.is_relative_to(root) for root in protected):
        parser.error("Use a scratch output and cache directory outside the serving tree")
    if output.is_relative_to(cache) or cache.is_relative_to(output):
        parser.error("Use separate output and cache directories")
    for folder in (output / "images", output / "calc-ab", cache):
        folder.mkdir(parents=True, exist_ok=True)
    manifest = json.loads((HERE / "flippedmath_calc_ab_pilot.json").read_text())
    guide_path = HERE / "flippedmath_calc_ab_pilot_guides.json"
    guides = json.loads(guide_path.read_text())
    native = {}
    for topic in manifest["topics"]:
        key = topic["id"].replace(".", "")
        topics = json.loads((HERE / f"flippedmath_calc_ab_pilot_native_{key}.json").read_text())
        if native.keys() & topics.keys():
            raise ValueError("Repeated question IDs across transcription maps")
        native.update(topics)
    question_ids = {question_id(topic["id"], source["id"], position)
                    for topic in manifest["topics"] for source in topic["sources"]
                    for position, _ in enumerate(source["questions"], 1)}
    if native.keys() != question_ids:
        raise ValueError(f"Question transcription coverage mismatch: {sorted(native.keys() ^ question_ids)}")
    guide_data = {topic: {**notes, "sections": [
        {**section, "blocks": section_blocks(section["markdown"], section["id"])} for section in notes["sections"]
    ]} for topic, notes in guides.items()}
    question_data = {item: {key: section_blocks(content[key], item)
                            for key in ("markdown", "directions", "afterFigure", "feedback") if content.get(key)}
                     for item, content in native.items()}
    rendered = subprocess.run(
        ["node", str(HERE / "flippedmath_calc_ab_render_guide.mjs")],
        cwd=REPO, check=True, input=json.dumps({"guides": guide_data, "questions": question_data, "topics": manifest["topics"]}),
        stdout=subprocess.PIPE, text=True,
    )
    output_markup = json.loads(rendered.stdout)
    katex = REPO / "node_modules" / "katex" / "dist"
    (output / "katex").mkdir(exist_ok=True)
    shutil.copyfile(katex / "katex.min.css", output / "katex" / "katex.min.css")
    shutil.copytree(katex / "fonts", output / "katex" / "fonts", dirs_exist_ok=True)
    install_math_input_assets(output)
    template = (HERE / "flippedmath_calc_ab_preview.html").read_text()
    before, _, body = template.partition("<!-- calc-main-start -->")
    _, _, after = body.partition("<!-- calc-main-end -->")
    unit = (before + output_markup["unit"] + after).replace("{{TOPIC}}", "unit-5")
    unit = unit.replace("{{TITLE}}", "Unit 5 · Analytical Applications of Differentiation")
    (output / "unit-5.html").write_text(unit)
    for topic in manifest["topics"]:
        count = build_topic(topic, guides[topic["id"]], output_markup, native, output, cache, template)
        print(f'{topic["id"]}: {count} imported questions')


if __name__ == "__main__":
    main()
