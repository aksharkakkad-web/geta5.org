import unittest

from calc_ab_course_stage import lesson_title, prepare_formula_deck, prepare_unit, video_id


class CourseStageTest(unittest.TestCase):
    def test_video_id_uses_exact_embedded_reference(self):
        body = b'<iframe src="https://www.youtube.com/embed/REWoDT08SR4?feature=share"></iframe>'
        self.assertEqual(video_id(body), "REWoDT08SR4")

    def test_old_lesson_titles_are_cleaned_for_display(self):
        self.assertEqual(lesson_title({"id": "1.9", "title": "1.9 Connecting Multiple Representations of Limits"}),
                         "Connecting Multiple Representations of Limits")
        self.assertTrue(lesson_title({"id": "6.10", "title": "6.10 Integrating Functions Using Long Division and"})
                        .endswith("Completing the Square"))

    def test_missing_topic_blocks_unit_staging(self):
        with self.assertRaisesRegex(ValueError, "topic coverage"):
            prepare_unit({"unit": 1, "topics": []}, [{"id": "1.1", "unit": 1}], {}, {}, set())

    def test_card_deck_requires_a_concept_card_for_each_topic(self):
        document = {
            "course": "ap-calculus-ab",
            "sources": [{"title": "Course framework", "url": "https://example.org/course"}],
            "units": [{"unit": 1, "topics": [{"id": "1.1", "cards": [
                {"id": "calc-ab-1.1-a", "kind": "formula", "prompt": "One", "answer": "Two"},
                {"id": "calc-ab-1.1-b", "kind": "formula", "prompt": "Three", "answer": "Four"},
            ]}]}],
        }
        with self.assertRaisesRegex(ValueError, "concept card"):
            prepare_formula_deck(document, [{"id": "1.1", "unit": 1, "title": "1.1 Limits"}])



if __name__ == "__main__":
    unittest.main()
