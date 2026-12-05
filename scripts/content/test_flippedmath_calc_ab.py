import hashlib
import tempfile
import unittest
from pathlib import Path

from flippedmath_calc_ab import cached_pdf, make_variant, question_id, question_markup, section_blocks, numeric_form_markup


class FlippedMathImportTest(unittest.TestCase):
    def test_duplicate_source_labels_have_distinct_ids(self):
        self.assertEqual(question_id("5.5", "packet", 10), "fm-ab-5.5-packet-010")
        self.assertNotEqual(question_id("5.5", "packet", 10), question_id("5.5", "packet", 11))

    def test_source_hash_mismatch_stops_import_without_using_cached_bytes(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            cached = root / "calc_5.4_ca1.pdf"
            cached.write_bytes(b"%PDF changed")
            source = {
                "url": "https://calculus.flippedmath.com/uploads/calc_5.4_ca1.pdf",
                "sha256": hashlib.sha256(b"%PDF expected").hexdigest(),
            }
            with self.assertRaisesRegex(ValueError, "SHA-256"):
                cached_pdf(source, root)
            self.assertEqual(cached.read_bytes(), b"%PDF changed")

    def test_native_practice_hides_per_question_source_links(self):
        question = {"id": "fm-ab-5.4-packet-001", "label": "1", "format": "written"}
        markup = question_markup(question, {"markdown": "<p>Native question</p>", "feedback": "<p>Check the sign.</p>"})
        self.assertIn("<p>Native question</p>", markup)
        self.assertIn("Show answer", markup)
        self.assertNotIn("Original worksheet", markup)
        self.assertNotIn("Open solution", markup)

    def test_tables_reuse_the_study_guide_block_contract(self):
        markdown = "Read the sign.\n\n| Region | Sign |\n|---|---|\n| Left | Positive |"
        blocks = section_blocks(markdown, "sign")
        self.assertEqual(blocks[1]["type"], "table")
        self.assertEqual(blocks[1]["rows"], [["Left", "Positive"]])

    def test_multiblank_form_has_independent_keys_and_labels(self):
        form = numeric_form_markup([
            {"label": "Absolute max at x =", "accepted": ["0"]},
            {"label": "Absolute min at x =", "accepted": ["3"]},
        ])
        self.assertIn('name="value-1"', form)
        self.assertIn('name="value-2"', form)
        self.assertIn('Absolute max at x =', form)
        self.assertIn('Absolute min at x =', form)
        for label in ('Absolute max at x =', 'Absolute min at x ='):
            self.assertIn(f'aria-label="Number keys for {label}"', form)
        self.assertEqual(form.count('inputmode="decimal"'), 2)
        for symbol in ('-', '.', '/'):
            self.assertEqual(form.count(f'data-insert="{symbol}"'), 2)

    def test_seeded_variants_have_correct_sign_change_and_distinct_options(self):
        for seed in range(50):
            item = make_variant(seed)
            self.assertEqual(item, make_variant(seed))
            self.assertLess(item["r"], item["s"])
            self.assertGreater(item["a"], 0)
            self.assertEqual(item["choices"][item["key"]], item["r"])
            self.assertEqual(len(set(item["choices"])), 4)


if __name__ == "__main__":
    unittest.main()
