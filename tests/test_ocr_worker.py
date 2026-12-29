import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "packages/ocr-worker"))
import worker


class DateRecognition(unittest.TestCase):
    def test_only_two_consistent_unambiguous_reads_can_stop(self):
        good = "2026-12-29"
        for original, enhanced, score, expected in [
            (good, good, .99, 2),
            (good, good, .97, 5),
            (good, "2026-12-28", .99, 5),
            ("2026-02-29", "2026-02-29", .99, 5),
            ("20261229", "20261229", .99, 5),
            ("EXP " + good, "EXP " + good, .99, 5),
            (good + "\nLOT", good + "\nLOT", .99, 5),
            ("", "", .99, 5),
        ]:
            with self.subTest(original=original, enhanced=enhanced, score=score):
                variants = zip(["original", "date_contrast", "date_sharpen", "date_binary",
                                "date_adaptive_invert"], [original, enhanced, "", "", "late text"])
                def infer(text):
                    return [([], row, score) for row in text.splitlines()], None
                with patch.object(worker, "date_image_variants", return_value=variants):
                    lines, meta = worker.recognize_image(infer, Path("sample"), "date")
                self.assertEqual(len(meta["variants"]), expected)
                self.assertEqual(lines[-1]["text"], good if expected == 2 else "late text")

    def test_large_date_caps_enhancements_without_changing_source(self):
        try:
            import cv2
            import numpy as np
        except ImportError:
            self.skipTest("requires OCR runtime")
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "large.png"
            cv2.imwrite(str(source), np.full((500, 5000, 3), 230, dtype=np.uint8))
            saved = source.read_bytes()
            variants = worker.date_image_variants(source)
            self.assertEqual(next(variants), ("original", str(source)))
            self.assertEqual([image.shape for _, image in variants], [(400, 4000)] * 4)
            self.assertEqual(source.read_bytes(), saved)
            self.assertEqual(list(source.parent.iterdir()), [source])

    def test_other_roles_use_original_once(self):
        for role in ["product", "label", "receipt"]:
            calls = []
            worker.recognize_image(lambda image: (calls.append(image), None), Path("source"), role)
            self.assertEqual(calls, ["source"])


if __name__ == "__main__":
    unittest.main()
