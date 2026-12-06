#!/usr/bin/env python3
"""Build the reviewed numeric Riemann-sum questions from pinned 6.2 worksheets."""

import argparse
from fractions import Fraction
import json
from pathlib import Path

from flippedmath_calc_ab_course import Cache, sha


PDF_BASE = "https://calculus.flippedmath.com/uploads/1/1/3/0/11305589/"
SOURCES = {
    "ca1": {
        "uri": PDF_BASE + "calc_6.2_ca1.pdf",
        "sha256": "113ba407f67559bdfa9fb26d06f3817c6d4cb3e790605ee53a865b2586d1844b",
    },
    "ca2": {
        "uri": PDF_BASE + "calc_6.2_ca2.pdf",
        "sha256": "12b5f8cc83cdfc8a396fcc8a58b0b553bb687a31199fce7e4479316e584983d7",
    },
}


def trapezoids(points, heights):
    return sum((b - a) * (left + right) / 2 for a, b, left, right in
               zip(points[:-1], points[1:], heights[:-1], heights[1:], strict=True))


def sample(function, lower, upper, n, method):
    width = Fraction(upper - lower, n)
    points = [lower + i * width for i in range(n + 1)]
    if method == "Trapezoidal":
        return width, trapezoids(points, [function(point) for point in points])
    offset = {"Left": 0, "Midpoint": Fraction(1, 2), "Right": 1}[method]
    return width, width * sum(function(point + offset * width) for point in points[:-1])


def quadratic(x):
    return -x*x/5 - x + 12


def format_fraction(value):
    if value.denominator == 1:
        return str(value.numerator)
    return rf"\frac{{{value.numerator}}}{{{value.denominator}}}"


def items_from_printed_questions():
    # Source, printed number, formula, exact function, bounds, count, rule, printed key, worked setup.
    questions = [
        ("ca1", 1, r"\frac15x^3-x+7", lambda x: x**3/5 - x + 7, -1, 2, 3, "Midpoint", "20.175",
         r"Use the midpoints $-\frac12,\frac12,\frac32$. The sum is $1[f(-\frac12)+f(\frac12)+f(\frac32)]$."),
        ("ca1", 2, "6x+5", lambda x: 6*x + 5, -2, 2, 5, "Left", "10.4",
         r"Use the left endpoints $-2,-1.2,-0.4,0.4,1.2$. The sum is $0.8(-7-2.2+2.6+7.4+12.2)$."),
        ("ca1", 3, "-0.2x^2-x+12", quadratic, -1, 3, 4, "Trapezoidal", "42",
         r"Use the points $-1,0,1,2,3$. Give the endpoints half weight: $\tfrac12f(-1)+f(0)+f(1)+f(2)+\tfrac12f(3)$."),
        ("ca2", 1, "-0.2x^2-x+12", quadratic, -1, 3, 8, "Right", "40.7",
         r"Use the right endpoints $-0.5,0,0.5,1,1.5,2,2.5,3$. Add the eight values of $f$ and multiply by $0.5$."),
        ("ca2", 2, r"\frac6x+5", lambda x: 6/x + 5, 1, 3, 3, "Trapezoidal", "16.781",
         r"Use the points $1,\frac53,\frac73,3$. The sum is $\frac23[\tfrac12 f(1)+f(\frac53)+f(\frac73)+\tfrac12 f(3)]$."),
    ]
    for source_id, number, formula, function, lo, hi, count, method, printed, setup in questions:
        width, answer = sample(function, lo, hi, count, method)
        display_answer = format_fraction(answer)
        accepted = [str(answer)]
        if answer != Fraction(printed):
            if (source_id, number) != ("ca2", 2) or round(answer, 3) != Fraction(printed):
                raise ValueError(f"Computed answer for 6.2 {source_id} #{number} disagrees with the printed key")
            accepted.append(printed)

        area = "signed area" if (source_id, number) == ("ca1", 2) else "area under the curve"
        method_name = "trapezoidal approximation" if method == "Trapezoidal" else f"{method.lower()} Riemann sum"
        precision = " Give an exact value or round to three decimal places." if len(accepted) > 1 else ""
        result = f"The result is ${display_answer}" + (rf"\approx {printed}$." if precision else "$.")
        yield source_id, 1, number, {
            "directions": f"Use the given {method_name} to approximate the {area}.",
            "markdown": f"$f(x)={formula}$. Use the interval $[{lo},{hi}]$ with $n={count}$ subintervals.{precision}",
            "feedback": f"The width is ${format_fraction(width)}$. {setup} {result}",
            "fields": [{"label": "Area approximation", "accepted": accepted}],
        }

    times = [0, 4, 6, 9, 11]
    rates = ["5.2", "6.3", "7.1", "7.9", "8.4"]
    height_change = trapezoids(times, [Fraction(rate) for rate in rates])
    answer = [height_change, 50 + height_change]
    if answer != [Fraction("75.2"), Fraction("125.2")]:
        raise ValueError("Computed balloon heights disagree with the printed key")
    yield "ca1", 2, 5, {
        "markdown": (
            "The differentiable function $v(t)$ gives the rate of change of a hot air balloon’s height. "
            "The balloon is 50 meters high at $t=0$.\n\n"
            "| Time (minutes) | " + " | ".join(map(str, times)) + " |\n"
            "| --- | --- | --- | --- | --- | --- |\n"
            "| $v(t)$ (meters per minute) | " + " | ".join(rates) + " |\n\n"
            "**(a)** Use a trapezoidal approximation with four subintervals to estimate the change in height. "
            "Show your calculations on paper.\n\n"
            "**(b)** What is the approximate height of the balloon at 11 minutes?"
        ),
        "feedback": (
            r"For (a), average the rates at the ends of each interval and multiply by its width. The total is "
            r"$4\cdot\frac{5.2+6.3}{2}+2\cdot\frac{6.3+7.1}{2}+3\cdot\frac{7.1+7.9}{2}+2\cdot\frac{7.9+8.4}{2}=75.2$ meters."
            "\n\nFor (b), add the initial height. The balloon is about $50+75.2=125.2$ meters high."
        ),
        "fields": [
            {"label": "(a) Change in height (meters)", "accepted": [str(answer[0])]},
            {"label": "(b) Height at 11 minutes (meters)", "accepted": [str(answer[1])]},
        ],
    }


def build(cache, candidates):
    for source in SOURCES.values():
        if sha(cache.get(source["uri"])) != source["sha256"]:
            raise ValueError(f"Changed source PDF: {source['uri']}")

    items = []
    for source_id, page, number, item in items_from_printed_questions():
        source = SOURCES[source_id]
        found = [row for row in candidates if row["lesson_id"] == "6.2" and row["source_url"] == source["uri"]
                 and row["source_sha256"] == source["sha256"] and row["page"] == page and row["label"] == str(number)]
        if len(found) != 1 or {"known_third_party_reuse", "third_party_test_prep_review"}.intersection(found[0]["holds"]):
            raise ValueError(f"Unverified item in 6.2 {source_id} #{number}")
        items.append({
            "id": found[0]["id"],
            "provenance": "eligible-first-party-evidence",
            "source": {"sourceId": source_id, "page": page, "printedNumber": str(number)},
            "answerSource": {"sourceId": source_id, "page": 2, "printedNumber": str(number)},
            **item,
        })
    return {
        "topic": "6.2",
        "title": "Approximating Areas with Riemann Sums",
        "sources": SOURCES,
        "provenanceEvidence": (
            "Both first-party corrective PDFs follow the lesson's matching exercise format and keyed variations. "
            "The six selected numeric questions have no third-party markings and all terms were visually verified against the originals."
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
    result = build(Cache(args.cache, offline=True), candidates)
    args.out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
