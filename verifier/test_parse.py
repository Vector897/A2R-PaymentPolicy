import unittest

from pineacam_verifier import parse_verdict


class ParseVerdictTest(unittest.TestCase):
    def test_plain_json(self):
        v = parse_verdict('{"done": true, "confidence": 0.9, "reason": "ball is in the box"}')
        self.assertEqual(v, {"done": True, "confidence": 0.9, "reason": "ball is in the box"})

    def test_code_fence_and_prose(self):
        v = parse_verdict('Sure.\n```json\n{"done": false, "confidence": 0.8, "reason": "ball on table"}\n```')
        self.assertFalse(v["done"])
        self.assertEqual(v["confidence"], 0.8)

    def test_string_booleans_and_clamping(self):
        v = parse_verdict('{"done": "yes", "confidence": 3, "reason": "x"}')
        self.assertTrue(v["done"])
        self.assertEqual(v["confidence"], 1.0)

    def test_missing_json_raises(self):
        with self.assertRaises(ValueError):
            parse_verdict("I think it is done.")


if __name__ == "__main__":
    unittest.main()
