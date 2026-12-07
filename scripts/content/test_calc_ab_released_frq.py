import unittest
from pathlib import Path

from calc_ab_released_frq import apply_reviewed_tags, build_catalog, locate_questions, official_pdf_url, read_legacy


class ReleasedFrqTests(unittest.TestCase):
    def test_locates_separate_sections_and_shared_page(self):
        pages = [
            "2005 AP Calculus AB Free-Response Questions",
            "A graphing calculator is required\n1. First problem.",
            "2. 3. Both headings are on the same page.",
            "No calculator is allowed\n4. Fourth problem.",
            "5. Fifth problem.\n6. Sixth problem.",
        ]
        pages, calculator = locate_questions(pages, "questions")
        self.assertEqual(pages, [2, 3, 3, 4, 5, 5])
        self.assertEqual(calculator[:3], ["required"] * 3)
        self.assertEqual(calculator[3:], ["not-permitted"] * 3)

    def test_prompt_continuation_is_not_mistaken_for_a_new_question(self):
        pages = ["Cover", "1. First", "1. (continued)\n2. Second", "3. Third\n4. Fourth\n5. Fifth\n6. Sixth"]
        self.assertEqual(locate_questions(pages, "questions")[0], [2, 3, 4, 4, 4, 4])

    def test_does_not_accept_a_redirect_landing_page_or_mirror(self):
        self.assertFalse(official_pdf_url("https://apcentral.collegeboard.org/courses/past-exam-questions"))
        self.assertFalse(official_pdf_url("https://example.org/ap26-sg-calculus-ab.pdf"))
        self.assertTrue(official_pdf_url("https://apcentral.collegeboard.org/media/pdf/ap26-frq-calculus-ab.pdf"))

    def test_rejects_an_unresolved_page(self):
        with self.assertRaisesRegex(ValueError, "Question 6"):
            locate_questions(["Cover", "Question 1\nQuestion 2\nQuestion 3\nQuestion 4\nQuestion 5"], "rubric")

    def test_all_legacy_rows_are_valid(self):
        legacy, audit = read_legacy(Path(__file__).resolve().parents[2] / "public/data/ap-calculus-ab/frq")
        self.assertEqual(len(legacy), 120)
        self.assertEqual(audit["invalid"], [])
        self.assertEqual(legacy[(2023, 4)]["units"], [1, 5])

    def test_complete_release_exports_link_only_items(self):
        pdf_base = "https://apcentral.collegeboard.org/media/pdf/"
        sources = {"releases": [{
            "year": 2026, "form": "standard",
            "questionUrl": pdf_base + "ap26-frq-calculus-ab.pdf",
            "rubricUrl": pdf_base + "ap26-sg-calculus-ab.pdf",
            "questionPages": [3, 4, 7, 8, 9, 10], "rubricPages": [2, 6, 11, 15, 19, 23],
            "calculator": ["required"] * 2 + ["not-permitted"] * 4,
        }], "gaps": []}
        catalog = build_catalog(sources, {}, {"fileCount": 0, "validCount": 0, "invalid": []})
        self.assertEqual(len(catalog["items"]), 6)
        self.assertEqual(catalog["items"][0]["questionPage"], 3)
        self.assertEqual(catalog["items"][0]["unitMapping"], "unmapped")
        self.assertNotIn("prompt", catalog["items"][0])

    def test_bad_form_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "form"):
            build_catalog({"releases": [{"year": 2026, "form": "unknown"}], "gaps": []}, {}, {})

    def test_reviewed_topics_match_the_pinned_release_and_claimed_units(self):
        pair = {"questionUrl": "questions", "rubricUrl": "rubric"}
        item = {"id": "calc-ab-2004-form-b-frq-1", "units": [], **pair}
        review = {"id": item["id"], "units": [2, 8], "topics": ["2.3", "8.4"]}
        catalog = {"items": [item]}
        with self.assertRaisesRegex(ValueError, "Invalid reviewed FRQ mapping"):
            apply_reviewed_tags(catalog, {"releases": [{**pair, "rubricUrl": "wrong", "items": [review]}]})
        with self.assertRaisesRegex(ValueError, "Invalid reviewed FRQ mapping"):
            apply_reviewed_tags(catalog, {"releases": [{**pair, "items": [{**review, "units": [2]}]}]})
        apply_reviewed_tags(catalog, {"releases": [{**pair, "items": [review]}]})
        self.assertEqual(item["units"], [2, 8])
        self.assertEqual(item["unitMapping"], "reviewed")
