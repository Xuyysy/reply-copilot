import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from PIL import Image

spec = importlib.util.spec_from_file_location("visual", Path(__file__).resolve().parents[1] / "scripts/compare-extension-visual.py")
visual = importlib.util.module_from_spec(spec)
spec.loader.exec_module(visual)
SHA = "a" * 40
ENV = dict(schemaVersion=2, chromeVersion="158.0.8127.107", chromeBinarySha256="d"*64, pillowVersion="test", osReleaseSha256="a"*64, architecture="x86_64", runnerImage="test", runnerImageVersion="1", fontCount=1, fontSha256="b"*64, fontconfig="test", cjkFamily="Noto")


class VisualTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.a, self.b = self.root/"a", self.root/"b"
        self.fixture(self.a)
        self.fixture(self.b)

    def fixture(self, root, color=(10,20,30,255), browser="Chrome/158.0.8127.107"):
        case = root/"fixture"
        case.mkdir(parents=True, exist_ok=True)
        png = case/"01.png"
        Image.new("RGBA", (3,2), color).save(png)
        meta = dict(sha256=visual.digest(png), width=3, height=2, bytes=png.stat().st_size)
        item = dict(label="checkpoint", file="01.png", **meta)
        step = dict(label="checkpoint", screenshot="01.png", image=meta, captureViewport=dict(w=3,h=2,dpr=1,visible=True,fonts="loaded"))
        visual.save_json(case/"report.json", dict(schemaVersion=2, fixtureOnly=True, name="fixture", sourceSha=SHA, status="passed", browser=browser, platform="linux", node="v24", steps=[step]))
        visual.save_json(root/"summary.json", dict(schemaVersion=1, sourceSha=SHA, status="passed", cases=[dict(name="fixture", status="passed", images=[item])]))
        visual.save_json(root/"visual-environment.json", ENV)

    def compare(self, **kwargs):
        return visual.compare(self.a, self.b, self.root/"out", SHA, SHA, **kwargs)

    def test_identical_pixels_pass(self):
        self.assertEqual(self.compare()["status"], "passed")

    def test_changed_pixels_and_artifacts(self):
        self.fixture(self.b, (10,20,30,254))
        result = self.compare()
        self.assertEqual(result["status"], "different")
        self.assertEqual(result["checkpoints"][0]["changedPixels"], 6)
        self.assertTrue((self.root/"out/fixture/checkpoint/diff.png").is_file())

    def test_missing_environment_fails(self):
        (self.b/"visual-environment.json").unlink()
        self.assertEqual(self.compare()["status"], "failed")

    def test_legacy_diagnostic_not_pass(self):
        (self.b/"visual-environment.json").unlink()
        self.assertEqual(self.compare(diagnostic=True)["status"], "diagnostic")

    def test_runtime_mismatch_fails(self):
        self.fixture(self.b, browser="Chrome/other")
        self.assertEqual(self.compare()["status"], "failed")

    def test_tampered_image_fails(self):
        (self.b/"fixture/01.png").write_bytes(b"corrupt")
        self.assertEqual(self.compare()["status"], "failed")

    def test_environment_mismatch_fails(self):
        visual.save_json(self.b/"visual-environment.json", dict(ENV, fontSha256="c"*64))
        self.assertEqual(self.compare()["status"], "failed")

    def test_browser_fingerprint_must_match_report(self):
        env = dict(ENV, chromeVersion="159.0.0.1")
        visual.save_json(self.a/"visual-environment.json", env)
        visual.save_json(self.b/"visual-environment.json", env)
        self.assertEqual(self.compare()["status"], "failed")

    def test_legacy_environment_not_strict(self):
        for root in (self.a, self.b):
            visual.save_json(root/"visual-environment.json", dict(ENV, schemaVersion=1))
        self.assertEqual(self.compare()["status"], "failed")

    def test_strict_self_comparison_rejected(self):
        with self.assertRaises(ValueError):
            visual.compare(self.a, self.a, self.root/"out", SHA, SHA)

    def test_cannot_write_inside_evidence(self):
        with self.assertRaises(ValueError):
            visual.compare(self.a, self.b, self.a/"out", SHA, SHA)


if __name__ == "__main__":
    unittest.main()
