#!/usr/bin/env python3
"""Package the reviewed Calc AB material for the native study catalog."""
import argparse
import base64
from collections import defaultdict
import html
import json
from pathlib import Path
import subprocess
from urllib.parse import urlsplit

from calc_ab_course_stage import CONTENT, HERE, REPO, UNIT_TITLES, blocks, prepare_formula_deck, prepare_unit, video_id
from flippedmath_calc_ab import cached_pdf, pdf_page_dimensions, question_id, render_crop, source_url
from flippedmath_calc_ab_course import AB_TOPICS, Cache, sha, write_atomic

COURSE = "calc-ab"
ELIGIBLE = "eligible-first-party-evidence"
# These review worksheets span a unit. The reviewed solutions identify their skill.
REVIEW_TOPIC = {
    "fm-ab-u1-review1-b30481c0f71c-p3-02": ("u1-review1", "1.9"),
    "fm-ab-u1-review1-b30481c0f71c-p3-03": ("u1-review1", "1.9"),
    "fm-ab-u6-review1-7f9f8c125ad1-p2-03": ("u6-review1", "6.3"),
}


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path, data):
    write_atomic(path, (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode())


def joined_markdown(*parts):
    return "\n\n".join(part for part in parts if part and part.strip())


def worksheet_figures(source, page, images, pdf_cache, pages):
    def image(entry):
        if not entry:
            return None
        uri = source_url(source["uri"], ".pdf")
        if (uri, page) not in pages:
            filename = Path(urlsplit(uri).path).name
            if (pdf_cache / filename).is_file():
                path = cached_pdf({"url": uri, "sha256": source["sha256"]}, pdf_cache)
            else:
                cache = Cache(pdf_cache, offline=True)
                if sha(cache.get(uri)) != source["sha256"]:
                    raise ValueError(f"PDF SHA-256 mismatch: {uri}")
                path = cache.path(uri)
            pages[uri, page] = path, pdf_page_dimensions(path, page)
        path, dimensions = pages[uri, page]
        basename = Path(render_crop(path, page, entry["crop"], dimensions, images)).name
        return {"src": f"/study-media/{basename}", "alt": entry["alt"], "credit": "FlippedMath", "sourceUrl": uri}
    return image


def reviewed_pilot_practice(lessons, pdf_cache, images, seen_locations):
    lessons_by_id = {lesson["id"]: lesson for lesson in lessons}
    practice = defaultdict(list)
    pages = {}
    for topic in read_json(HERE / "flippedmath_calc_ab_pilot.json")["topics"]:
        topic_id = topic["id"]
        assets = {asset["url"]: asset for asset in lessons_by_id[topic_id]["assets"]}
        reviewed = read_json(HERE / f"flippedmath_calc_ab_pilot_native_{topic_id.replace('.', '')}.json")
        for source in topic["sources"]:
            uri = source["url"]
            asset = assets[uri]
            if asset["sha256"] != source["sha256"]:
                raise ValueError(f"Reviewed pilot worksheet does not match the pinned inventory: {uri}")
            for ordinal, raw in enumerate(source["questions"], 1):
                item_id = question_id(topic_id, source["id"], ordinal)
                item = reviewed.pop(item_id)
                seen_locations.add((uri, raw["page"], str(raw["label"]).strip()))
                answer = raw.get("answer", {})
                if raw["format"] not in {"short_answer", "written"}:
                    raise ValueError(f"Unsupported reviewed pilot practice format: {item_id}")
                fields = answer.get("fields")
                if fields is None and answer.get("accepted"):
                    fields = [{"label": "Answer", "accepted": answer["accepted"]}]
                after_figure = None if answer.get("replaceAfterFigure") else item.get("afterFigure")
                packaged = {
                    "id": item_id,
                    "prompt": joined_markdown(item.get("directions"), item["markdown"], after_figure),
                    "answer": item["feedback"],
                }
                if fields:
                    packaged["fields"] = fields
                if "figureCrop" in item:
                    figure = worksheet_figures({"uri": uri, "sha256": asset["sha256"]}, raw["page"], images, pdf_cache, pages)
                    packaged["figure"] = figure({"crop": item["figureCrop"], "alt": item["figureAlt"]})
                practice[topic_id].append(packaged)
        if reviewed:
            raise ValueError(f"Reviewed pilot transcriptions missing from the question manifest: {sorted(reviewed)}")
    return practice


def reviewed_worksheets(lessons, pdf_cache, images, practice, seen_locations):
    topic_by_url = defaultdict(set)
    hashes_by_url = defaultdict(set)
    for lesson in lessons:
        for asset in lesson["assets"]:
            topic_by_url[asset["url"]].add(lesson["id"])
            hashes_by_url[asset["url"]].add(asset.get("sha256"))
    choices = defaultdict(list)
    pages = {}
    seen = {item["id"] for items in practice.values() for item in items}

    for kind in ("mcq", "blank", "self-check"):
        for path in sorted(CONTENT.glob(f"flippedmath-{kind}-*.json")):
            manifest = read_json(path)
            if manifest.get("course", "ap-calculus-ab").lower().replace(" ", "-") != "ap-calculus-ab":
                raise ValueError(f"Unexpected course in {path.name}")
            for item in manifest["items"]:
                if item["provenance"] != ELIGIBLE:
                    continue
                item_id = item["id"]
                if item_id in seen:
                    raise ValueError(f"Duplicate reviewed question {item_id}")
                seen.add(item_id)
                locator = item["source"]
                source = manifest["sources"][locator["sourceId"]]
                if hashes_by_url[source["uri"]] != {source["sha256"]}:
                    raise ValueError(f"Reviewed worksheet does not match the pinned inventory: {item_id}")
                location = (source["uri"], locator["page"], str(locator["printedNumber"]).strip())
                if type(location[1]) is not int or location[1] < 1 or not location[2]:
                    raise ValueError(f"Invalid reviewed worksheet locator: {item_id}")
                if location in seen_locations:
                    raise ValueError(f"Repeated worksheet question at {location}: {item_id}")
                seen_locations.add(location)
                if (answer_location := item.get("answerSource", item.get("solution"))) is not None:
                    answer_source = manifest["sources"][answer_location["sourceId"]]
                    answer_page = answer_location["page"]
                    if (hashes_by_url[answer_source["uri"]] != {answer_source["sha256"]} or
                            type(answer_page) is not int or answer_page < 1):
                        raise ValueError(f"Invalid reviewed answer source: {item_id}")
                targets = topic_by_url[source["uri"]]
                if item_id in REVIEW_TOPIC:
                    review, topic = REVIEW_TOPIC[item_id]
                    if review not in targets:
                        raise ValueError(f"Wrong source for review question {item_id}")
                elif len(targets & AB_TOPICS) == 1:
                    topic, = targets & AB_TOPICS
                else:
                    raise ValueError(f"No unique AB topic for reviewed question {item_id}")

                figure = worksheet_figures(source, locator["page"], images, pdf_cache, pages)
                prompt = joined_markdown(item.get("directions"), item["markdown"], item.get("afterFigure"))
                if kind != "mcq":
                    response = item.get("response", "self-check")
                    if kind == "self-check" and (response not in {"self-check", "expression"} or "fields" in item):
                        raise ValueError(f"Invalid reviewed self-check response: {item_id}")
                    if kind == "blank" and not item.get("fields"):
                        raise ValueError(f"Missing reviewed numeric answer fields: {item_id}")
                    practice[topic].append({
                        "id": item_id, "prompt": prompt, "answer": item["feedback"],
                        **({"fields": item["fields"]} if kind == "blank" else {"response": response}),
                        **({"figure": figure(item["figure"])} if item.get("figure") else {}),
                    })
                    continue

                explanation = item["solution"]["independentCheck"]
                graph = figure(item.get("figure"))
                options = [
                    {
                        "id": option["label"], "text": option.get("markdown", ""),
                        "is_correct": option["label"] == item["solution"]["choice"], "explanation": explanation,
                        **({"image": figure(option["figure"])} if option.get("figure") else {}),
                    }
                    for option in item["choices"]
                ]
                if sum(choice["is_correct"] for choice in options) != 1:
                    raise ValueError(f"Missing or ambiguous correct choice for {item_id}")
                question = {"id": item_id, "question": prompt, "choices": options, "reviewedExplanation": explanation}
                if graph:
                    question.update(stimulus={"content": "", "image": graph}, stimulusAfterPrompt=True)
                choices[topic].append(question)

    return choices


def guide_figures(documents, images):
    requests = []
    for doc in documents:
        for topic in doc["topics"]:
            for section in topic["sections"]:
                if section.get("figure") or section.get("visuals"):
                    requests.append({"key": f"{topic['id']}-{section['id']}", "section": section})
            for question in topic["practice"]:
                if question.get("figure"):
                    requests.append({"key": question["id"], "figure": question["figure"]})
    result = subprocess.run(
        ["node", str(HERE / "flippedmath_calc_ab_render_guide.mjs")], cwd=REPO,
        input=json.dumps({"guides": {}, "topics": [], "questions": {}, "packageFigures": requests}),
        text=True, check=True, stdout=subprocess.PIPE,
    )
    rendered = json.loads(result.stdout)["packageFigures"]
    figures = {}
    for key, entries in rendered.items():
        converted = []
        for entry in entries:
            png = base64.b64decode(entry["png"], validate=True)
            name = sha(png) + ".png"
            write_atomic(images / name, png)
            converted.append({"src": f"/study-media/{name}", "alt": html.unescape(entry["description"])})
        figures[key] = converted
    return figures


def package_section(topic_id, section, images):
    section_id = section["id"]
    packaged = {
        "id": section_id, "title": section["title"],
        "blocks": blocks(section["markdown"], f"{topic_id} {section_id}"),
    }
    figures = images.get(f"{topic_id}-{section_id}", [])
    if section.get("figure", {}).get("caption"):
        figures[-1]["caption"] = section["figure"]["caption"]
    if figures:
        packaged["figures"] = figures
    return packaged


def package_practice(questions, images):
    practice, keys = [], {}
    for question in questions:
        item_id = question["id"]
        fields = question.get("fields")
        item = {
            "id": item_id, "prompt": question["prompt"], "answer": question["answer"],
            "response": "numeric" if fields else question.get("response", "self-check"),
        }
        if fields:
            item["fields"] = [{"label": field["label"]} for field in fields]
            keys[item_id] = [field["accepted"] for field in fields]
        if "figure" in question:
            if item_id in images:
                figure, = images[item_id]
                item["figure"] = {**figure, "caption": question["figure"]["caption"]}
            else:
                item["figure"] = question["figure"]
        rendered = blocks(item["prompt"], item_id)
        if any(block["type"] == "table" for block in rendered):
            item["promptBlocks"] = rendered
        practice.append(item)
    return practice, keys


def verify_rendering(catalog, native_units, deck):
    questions = {}
    for packet in catalog:
        for question in packet["activities"]["numeric"]["questions"]:
            item_id = question["id"]
            questions[item_id] = {
                "prompt": question.get("promptBlocks") or blocks(question["prompt"], item_id),
                "solution": blocks(question["answer"], item_id),
            }
        for question in packet["activities"].get("mcq", {}).get("questions", []):
            item_id = question["id"]
            questions[item_id] = {
                "prompt": blocks(question["question"], item_id),
                "solution": blocks(question["reviewedExplanation"], item_id),
                **{f"choice-{choice['id']}": blocks(choice["text"], item_id)
                   for choice in question["choices"] if choice["text"].strip()},
            }
    units = [{**unit, "frqs": []} for unit in native_units]
    subprocess.run(["node", str(HERE / "flippedmath_calc_ab_render_guide.mjs")], cwd=REPO,
                   input=json.dumps({"guides": {}, "topics": [], "questions": questions,
                                     "courseUnits": units, "formulaDeck": deck}),
                   text=True, check=True, stdout=subprocess.DEVNULL)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inventory", type=Path, required=True, help="Pinned FlippedMath lesson inventory")
    parser.add_argument("--lesson-cache", type=Path, required=True, help="Read-only pinned lesson HTML cache")
    parser.add_argument("--pdf-cache", type=Path, required=True, help="Read-only reviewed worksheet cache")
    parser.add_argument("--out", type=Path, default=REPO / "content/v2-study")
    parser.add_argument("--images", type=Path, default=REPO / "public/study-media")
    parser.add_argument("--minimum-practice", type=int, default=0, help="Fail when any topic has fewer playable questions")
    parser.add_argument("--verify-rendering", action="store_true", help="Check rendering of guides, cards and questions before writing")
    args = parser.parse_args()
    if args.minimum_practice < 0:
        parser.error("--minimum-practice cannot be negative")
    lessons_and_reviews = read_json(args.inventory)["lessons"]
    lessons = [lesson for lesson in lessons_and_reviews if lesson["kind"] == "lesson"]
    if set(lesson["id"] for lesson in lessons) != AB_TOPICS or len(lessons) != len(AB_TOPICS):
        raise ValueError("Expected all 81 Calc AB topics")
    cache = Cache(args.lesson_cache, offline=True)
    videos = {}
    for lesson in lessons:
        page = cache.get(lesson["url"])
        if sha(page) != lesson["sha256"]:
            raise ValueError(f"FlippedMath lesson hash mismatch for {lesson['id']}")
        videos[lesson["id"]] = video_id(page)

    documents = [read_json(CONTENT / f"unit-guides/unit-{number}.json") for number in range(1, 9)]
    deck = prepare_formula_deck(read_json(CONTENT / "formulas-concepts.json"), lessons)
    cards = {topic["id"]: topic["cards"] for unit in deck["units"] for topic in unit["topics"]}
    used_ids, native_units = set(), []
    for number, document in enumerate(documents, 1):
        if document["unit"] != number:
            raise ValueError(f"Unexpected unit number {document['unit']}")
        native_units.append(prepare_unit(document, [lesson for lesson in lessons if lesson["unit"] == number],
                                         videos, {}, used_ids))
    args.images.mkdir(parents=True, exist_ok=True)
    diagrams = guide_figures(documents, args.images)
    worksheet_locations = set()
    worksheet_practice = reviewed_pilot_practice(lessons, args.pdf_cache, args.images, worksheet_locations)
    choices = reviewed_worksheets(lessons_and_reviews, args.pdf_cache, args.images, worksheet_practice, worksheet_locations)
    catalog = []
    for document, unit in zip(documents, native_units, strict=True):
        for topic, vetted in zip(document["topics"], unit["topics"], strict=True):
            topic_id = topic["id"]
            questions, keys = package_practice([*topic["practice"], *worksheet_practice.get(topic_id, [])], diagrams)
            activities = {
                "guide": {
                    "sections": [package_section(topic_id, section, diagrams) for section in topic["sections"]],
                    "prompts": [], "youtubeId": vetted["youtubeId"],
                },
                "vocab": {
                    "practiceIds": [],
                    "cards": [{
                        **card, "id": "calc-ab-card-" + card["id"].removeprefix("calc-ab-"),
                        "answer": "\n\n".join(part["markdown"] for part in card["answer"]),
                    } for card in cards[topic_id]],
                },
                "numeric": {"questions": questions},
            }
            if choices.get(topic_id):
                activities["mcq"] = {"questions": choices[topic_id]}
            package = {
                "schemaVersion": 1, "publicationApproved": True, "course": COURSE, "topic": topic_id,
                "title": vetted["title"], "activities": activities, "numericAnswers": keys,
            }
            revision = sha(json.dumps(package, sort_keys=True, ensure_ascii=False).encode())[:12]
            package["version"] = f"{COURSE}-{topic_id}-{revision}"
            catalog.append(package)

    coverage = {packet["topic"]: sum(len(packet["activities"].get(activity, {}).get("questions", []))
                                     for activity in ("numeric", "mcq")) for packet in catalog}
    deficits = [f"{topic} ({count})" for topic, count in coverage.items() if count < args.minimum_practice]
    if deficits:
        raise ValueError(f"{len(deficits)} topics below {args.minimum_practice} questions: {', '.join(deficits)}")
    if args.verify_rendering:
        verify_rendering(catalog, native_units, deck)

    auto_graded = sum(len(packet["numericAnswers"]) for packet in catalog)
    mcq_count = sum(len(items) for items in choices.values())
    blank_count = sum(bool(item.get("fields")) for items in worksheet_practice.values() for item in items)
    self_check_count = sum(not item.get("fields") for items in worksheet_practice.values() for item in items)
    print(f"{len(catalog)} topics, {deck['total']} cards, {len(used_ids)} original prompts, "
          f"{mcq_count} reviewed MCQs, {blank_count} reviewed worksheet blanks, "
          f"{self_check_count} reviewed worksheet self-checks, {auto_graded} graded numeric questions.")
    target = args.out / COURSE
    target.mkdir(parents=True, exist_ok=True)
    for packet in catalog:
        write_json(target / f'{packet["topic"]}.json', packet)
    write_json(args.out / "calc-ab-units.json", [{
        "unit": doc["unit"], "title": UNIT_TITLES[doc["unit"] - 1],
        "intro": doc["overview"], "synthesis": doc["synthesis"], "sources": doc["sources"],
    } for doc in documents])


if __name__ == "__main__":
    main()
