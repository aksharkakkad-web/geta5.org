import unittest

from flippedmath_calc_ab_course import discover_lessons, extract_asset, lesson_assets, page_candidates


class DiscoveryTests(unittest.TestCase):
    def test_version_one_ab_topics_and_review_only(self):
        payload = """
            <a href="/old.html">1.2 legacy menu duplicate</a>
            <div id="wsite-content">
                <a href="/one.html">1.2 Defining limits</a>
                <a href="/review.html">Review - Unit 1</a>
                <a href="/bc.html">6.11 BC only</a>
                <a href="/teacher.html">Teacher assessments</a>
            </div>
        """
        self.assertEqual([r["id"] for r in discover_lessons(payload, strict=False)], ["1.2", "u1-review1"])

    def test_asset_role_and_download_deduplication(self):
        payload = """
            <div id="wsite-content">
            <h2>Packet</h2><a href="/uploads/p.pdf">Download</a><a href="/uploads/p.pdf">Duplicate</a>
            <h2>Practice Solutions</h2><a href="/uploads/s.pdf">Download</a>
            <h2>Corrective Assignments</h2><a href="/uploads/c.pdf">Download</a>
            <h2>Other</h2><a href="https://elsewhere.test/q.pdf">Outside</a>
            </div>
        """
        self.assertEqual([a["role"] for a in lesson_assets(payload, False)], ["packet", "solution", "corrective"])

    def test_combined_review_keeps_bc_documents_marked_for_exclusion(self):
        payload = """
            <div id="wsite-content">
            <h2>AB Review</h2><a href="/uploads/ab.pdf">Download</a>
            <h2>BC Review</h2><a href="/uploads/bc.pdf">Download</a>
            </div>
        """
        self.assertEqual([a["role"] for a in lesson_assets(payload, True)], ["review", "excluded_bc_only"])


class BoundaryTests(unittest.TestCase):
    def test_packet_practice_and_provenance_hold(self):
        page = {
            "lines": [
                {"text": "Notes", "box": [.1, .02, .2, .04]},
                {"text": "1. Example", "box": [.1, .1, .2, .13]},
                {"text": "Practice", "box": [.1, .25, .2, .28]},
                {"text": "2. Question", "box": [.1, .35, .2, .38]},
                {"text": "Test Prep", "box": [.1, .6, .2, .63]},
                {"text": "3. Question", "box": [.1, .7, .2, .73]},
                {"text": "(A) (B) (C) (D)", "box": [.1, .8, .3, .85]},
            ],
            "anchors": [
                {"label": "1", "box": [.1, .1, .11, .13]},
                {"label": "2", "box": [.1, .35, .11, .38]},
                {"label": "3", "box": [.1, .7, .11, .73]},
            ],
        }
        items, zone, _ = page_candidates(page, "packet", None)
        self.assertEqual([i["label"] for i in items], ["2", "3"])
        self.assertEqual(zone, "test_prep")
        self.assertEqual(items[1]["format"], "multiple_choice")
        self.assertIn("third_party_test_prep_review", items[1]["holds"])
        self.assertTrue(all(i["holds"] for i in items))

    def test_following_multipart_page_stays_with_the_preceding_held_question(self):
        topic = {"id": "5.8", "unit": 5, "kind": "lesson"}
        asset = {"url": "https://calculus.flippedmath.com/uploads/p.pdf", "sha256": "hash", "role": "packet"}
        document = {"pages": [
            {
                "anchors": [{"label": "1", "box": [.1, .35, .15, .38]}],
                "lines": [{"text": "Test Prep", "box": [.1, .25, .2, .28]}],
            },
            {
                "anchors": [],
                "lines": [{"text": "b. Find the value.", "box": [.1, .25, .2, .28]}],
            },
        ]}
        items, issues = extract_asset(topic, asset, document, {}, [])
        self.assertEqual(issues, [])
        self.assertEqual(items[0]["continuation_candidate_pages"], [2])
        self.assertIn("verify_multipart_continuation", items[0]["holds"])
        self.assertIn("third_party_test_prep_review", items[0]["holds"])


if __name__ == "__main__":
    unittest.main()
