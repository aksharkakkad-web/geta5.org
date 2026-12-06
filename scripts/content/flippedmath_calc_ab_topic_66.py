#!/usr/bin/env python3
"""Build the reviewed numeric family from the two pinned 6.6 correctives."""

import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path


PDF_BASE = "https://calculus.flippedmath.com/uploads/1/1/3/0/11305589/"
SOURCES = {
    "ca1": {
        "uri": PDF_BASE + "calc_6.6_ca1.pdf",
        "sha256": "784bd8556f17b076f4fbe70732d43d192b6ac6d96ce26f1796e30ba6a2d3bb68",
    },
    "ca2": {
        "uri": PDF_BASE + "calc_6.6_ca2.pdf",
        "sha256": "b11a1b564502a8772127ac89fb21fdf99d513502166893bc3e71f0fe62bd4ce3",
    },
}

# Transcribed from the visually checked source. A given is (lower, upper, value).
# Each question is (lower, upper, integrand multiplier, weights for the givens, printed key).
WORKSHEETS = {
    "ca1": [
        ([(-4, 6, 2), (6, 8, -5)], [
            (-4, 6, 5, [5, 0], 10),
            (-4, 8, 1, [1, 1], -3),
            (8, 6, 1, [0, -1], 5),
        ]),
        ([(0, 3, -4), (3, 7, 2)], [
            (3, 0, 1, [-1, 0], 4),
            (3, 3, 1, [0, 0], 0),
            (3, 7, 6, [0, 6], 12),
        ]),
    ],
    "ca2": [
        ([(-2, 1, 5), (-2, 5, 8)], [
            (1, -2, 1, [-1, 0], -5),
            (-2, 1, -1, [-1, 0], -5),
            (1, 5, 1, [-1, 1], 3),
        ]),
        ([(-6, -2, -3), (-6, 4, 2)], [
            (-2, 4, 1, [-1, 1], 5),
            (-2, -6, 1, [-1, 0], 3),
            (-6, 4, 5, [0, 5], 10),
        ]),
    ],
}


def integral(lower, upper, multiplier=1):
    integrand = {1: "f(x)", -1: "[-f(x)]"}.get(multiplier, f"{multiplier}f(x)")
    return rf"\int_{{{lower}}}^{{{upper}}}{integrand}\,dx"


def expression(terms):
    output = ""
    for weight, term in terms:
        sign = "-" if weight < 0 else "+"
        coefficient = "" if abs(weight) == 1 else str(abs(weight))
        output += (sign if output or weight < 0 else "") + coefficient + term
    return output


def solve(givens, question):
    lower, upper, multiplier, weights, printed_key = question
    # An integral on [a,b] has coefficients -1 and +1 at its endpoints.
    # Verify the proposed combination has the same coefficients as the prompt.
    coefficients = Counter()
    terms = []
    for (start, end, value), weight in zip(givens, weights, strict=True):
        if weight:
            coefficients[start] -= weight
            coefficients[end] += weight
            terms.append((weight, start, end, value))
    coefficients[lower] += multiplier
    coefficients[upper] -= multiplier
    answer = sum(weight * value for weight, _, _, value in terms)
    if any(coefficients.values()) or answer != printed_key:
        raise ValueError(f"Interval combination disagrees with the printed key for {question!r}")

    target = integral(lower, upper, multiplier)
    if lower == upper:
        return answer, f"The lower and upper limits are both ${lower}$, so the definite integral is $0$."

    if multiplier != 1:
        rule = "Move the constant multiplier outside the integral."
    elif len(terms) == 1:
        rule = "Reversing the limits changes the sign of a definite integral."
    elif all(weight > 0 for weight, _, _, _ in terms):
        rule = "Add the integrals over the two adjacent intervals."
    else:
        rule = "Subtract the integral over the shared starting interval from the integral over the full interval."
        terms.sort(key=lambda term: term[0], reverse=True)
    equivalent = expression((weight, integral(start, end)) for weight, start, end, _ in terms)
    substituted = expression((weight, f"({value})") for weight, _, _, value in terms)
    return answer, f"{rule} ${target}={equivalent}={substituted}={answer}$."


def build(cache, candidates):
    question_numbers = {str(number) for number in range(5, 11)}
    items = []
    for source_id, groups in WORKSHEETS.items():
        source = SOURCES[source_id]
        cache_key = sha256(source["uri"].encode()).hexdigest()
        pdf = (cache / (cache_key + ".pdf")).read_bytes()
        if not pdf.startswith(b"%PDF") or sha256(pdf).hexdigest() != source["sha256"]:
            raise ValueError(f"Invalid or changed source PDF for 6.6 {source_id}")

        candidates_by_number = {}
        for candidate in candidates:
            if (candidate["source_url"] != source["uri"] or candidate["source_sha256"] != source["sha256"]
                    or candidate["lesson_id"] != "6.6" or candidate["page"] != 1
                    or candidate["label"] not in question_numbers):
                continue
            number = candidate["label"]
            if {"known_third_party_reuse", "third_party_test_prep_review"}.intersection(candidate["holds"]):
                raise ValueError(f"Question {number} of 6.6 {source_id} has a third-party hold")
            if number in candidates_by_number:
                raise ValueError(f"Repeated question {number} in 6.6 {source_id}")
            candidates_by_number[number] = candidate

        if candidates_by_number.keys() != question_numbers:
            missing = sorted(question_numbers - candidates_by_number.keys())
            raise ValueError(f"Missing questions in 6.6 {source_id}: {', '.join(missing)}")

        for first_number, (givens, questions) in zip((5, 8), groups, strict=True):
            shared = " and ".join(f"${integral(start, end)}={value}$" for start, end, value in givens)
            for number, question in enumerate(questions, first_number):
                lower, upper, multiplier, _, _ = question
                candidate = candidates_by_number[str(number)]
                answer, feedback = solve(givens, question)
                items.append({
                    "id": candidate["id"],
                    "provenance": "eligible-first-party-evidence",
                    "directions": f"Let $f$ be a continuous function with {shared}.",
                    "markdown": f"Find ${integral(lower, upper, multiplier)}$.",
                    "source": {"sourceId": source_id, "page": 1, "printedNumber": str(number)},
                    "answerSource": {"sourceId": source_id, "page": 2, "printedNumber": str(number)},
                    "fields": [{"label": "Definite integral", "accepted": [str(answer)]}],
                    "feedback": feedback,
                })

    return {
        "topic": "6.6",
        "title": "Properties of Definite Integrals",
        "sources": SOURCES,
        "provenanceEvidence": (
            "Both FlippedMath lesson correctives have the same worksheet layout, directions, "
            "and definite-integral exercise pattern with different bounds or values. "
            "The original PDFs have matching printed key pages and no third-party source marks in this exercise set."
        ),
        "items": items,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, required=True)
    parser.add_argument("--bank", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    candidates = json.loads(args.bank.read_text(encoding="utf-8"))["questions"]
    args.out.write_text(json.dumps(build(args.cache, candidates), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
