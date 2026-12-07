#!/usr/bin/env python3
"""Build Topic 2.5 Power Rule practice from two pinned corrective worksheets."""

import argparse
from dataclasses import dataclass
from fractions import Fraction
import json
from pathlib import Path

from flippedmath_calc_ab_course import Cache, sha, write_atomic


BASE = "https://calculus.flippedmath.com/uploads/1/1/3/0/11305589"
CHECKSUMS = {
    "ca1": "b7bdc0df18e729e36815a8a0a2a0aef4e3889e8d06e50fede656d596286edb56",
    "ca2": "9d62537e773f565d90d365460d05c67d12f2332538950e1bc0c9eb9b88b167c5",
}


@dataclass(frozen=True)
class Question:
    printed_function: str
    exponent: str
    at: int | str | None
    printed_key: tuple[str, ...]


# Source notation retains the original roots and fractions. Numeric key entries
# are reduced fractions. Other keys store coefficient/exponent or height/slope.
QUESTIONS = {
    "ca1": (
        Question(r"y=x^{17}", "17", None, ("17", "16")),
        Question(r"y=\sqrt[5]{x^3}", "3/5", None, ("3/5", "-2/5")),
        Question(r"y=\frac{1}{x^{10}}", "-10", None, ("-10", "-11")),
        Question(r"y=\frac{1}{\sqrt[4]{x^3}}", "-3/4", None, ("-3/4", "-7/4")),
        Question(r"f(x)=\sqrt[4]{x}", "1/4", 16, ("1/32",)),
        Question(r"f(x)=\frac{1}{x^6}", "-6", r"\pi", ("-6", "-7")),
        Question(r"f(x)=x^6", "6", -2, ("-192",)),
        Question(r"y=x^3", "3", 6, ("216", "108")),
        Question(r"f(x)=\frac{1}{x^4}", "-4", 2, ("1/16", "-1/8")),
    ),
    "ca2": (
        Question(r"y=x^{41}", "41", None, ("41", "40")),
        Question(r"y=\sqrt[7]{x}", "1/7", None, ("1/7", "-6/7")),
        Question(r"y=\frac{1}{x^3}", "-3", None, ("-3", "-4")),
        Question(r"y=\frac{1}{\sqrt[6]{x}}", "-1/6", None, ("-1/6", "-7/6")),
        Question(r"f(x)=\sqrt{x}", "1/2", 49, ("1/14",)),
        Question(r"f(x)=\frac{1}{x}", "-1", -8, ("-1/64",)),
        Question(r"f(x)=\frac{1}{\sqrt[6]{x}}", "-1/6", 1, ("-1/6",)),
        Question(r"y=x^4", "4", -2, ("16", "-32")),
        Question(r"y=\sqrt[3]{x}", "1/3", 8, ("2", "1/12")),
    ),
}


def fraction_tex(value):
    if value.denominator == 1:
        return str(value.numerator)
    sign = "-" if value < 0 else ""
    return rf"{sign}\frac{{{abs(value.numerator)}}}{{{value.denominator}}}"


def monomial(base, exponent):
    return base if exponent == 1 else f"{base}^{{{fraction_tex(exponent)}}}"


def exact_power(x, power):
    degree = power.denominator
    if degree == 1:
        return Fraction(x) ** power.numerator
    if x < 0 and degree % 2 == 0:
        raise ValueError(f"No real root of degree {degree} at {x}")
    root = next((i for i in range(abs(x) + 1) if i ** degree == abs(x)), None)
    if root is None:
        raise ValueError(f"Expected an exact rational root of degree {degree} at {x}")
    return Fraction(-root if x < 0 else root) ** power.numerator


def offset(variable, value):
    sign = "+" if value < 0 else "-"
    return variable + sign + fraction_tex(abs(value))


def make_item(uri, source_id, number, question):
    x = question.at
    p = Fraction(question.exponent)
    derivative_power = p - 1
    derivative = fraction_tex(p) + monomial("x", derivative_power)
    explanation = rf"Write the function as ${monomial('x', p)}$. The power rule gives ${derivative}$."
    prompt = f"${question.printed_function}$"
    if number <= 4:
        directions = r"Find $\frac{dy}{dx}$."
        result = (p, derivative_power)
        label = None
    elif number <= 7:
        directions = "Find $f'(a)$ for each function at the given value of $a$."
        prompt += f" Find $f'({x})$."
        if isinstance(x, int):
            result = (p * exact_power(x, derivative_power),)
            label = "Derivative value"
            evaluated = fraction_tex(result[0])
        else:
            result = (p, derivative_power)
            label = None
            evaluated = fraction_tex(p) + monomial(x, derivative_power)
        explanation += f" Substitute $x={x}$ to get $f'({x})={evaluated}$."
    else:
        directions = "Find the equation of the tangent line of each function at the given value of $x$."
        prompt += f" at $x={x}$"
        height, slope = exact_power(x, p), p * exact_power(x, derivative_power)
        result = (height, slope)
        label = None
        equation = f"{offset('y', height)}={fraction_tex(slope)}({offset('x', Fraction(x))})"
        explanation += (
            f" The point is $({x},{fraction_tex(height)})$ and the slope is ${fraction_tex(slope)}$. "
            f"The point-slope equation is ${equation}$."
        )
    if result != tuple(Fraction(value) for value in question.printed_key):
        raise ValueError(f"Computed answer disagrees with the reviewed key for {source_id} item {number}")

    loc = {"sourceId": source_id, "page": 1, "printedNumber": str(number)}
    return {
        "id": f"fm-ab-2.5-{sha(uri.encode())[:12]}-p1-{number:02d}",
        "provenance": "eligible-first-party-evidence",
        "source": loc,
        "answerSource": loc,
        "directions": directions,
        "markdown": prompt,
        "feedback": explanation,
        **({"fields": [{"label": label, "accepted": [str(result[0])]}]} if label else {"response": "expression"}),
    }


def build(cache_path):
    cache = Cache(cache_path, offline=True)
    sources = {key: {"uri": f"{BASE}/calc_2.5_{key}.pdf", "sha256": checksum} for key, checksum in CHECKSUMS.items()}
    items = []
    for key, source in sources.items():
        url = source["uri"]
        if sha(cache.get(url)) != source["sha256"]:
            raise ValueError(f"PDF content changed for {url}")
        items.extend(make_item(url, key, number, question) for number, question in enumerate(QUESTIONS[key], 1))
    return sources, items


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, required=True, help="Pinned course cache with URL-hashed PDF filenames")
    parser.add_argument("--out", type=Path, required=True, help="Directory for the generated review manifests")
    args = parser.parse_args()
    sources, items = build(args.cache)
    for kind in ("blank", "self-check"):
        rows = [item for item in items if ("fields" in item) == (kind == "blank")]
        manifest = {"course": "ap-calculus-ab", "topic": "2.5", "title": "The Power Rule", "sources": sources, "items": rows}
        data = json.dumps(manifest, ensure_ascii=False, indent=2) + "\n"
        write_atomic(args.out / f"flippedmath-{kind}-2.5.json", data.encode())
        print(f"{len(rows)} {kind} practice questions")


if __name__ == "__main__":
    main()
