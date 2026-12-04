"""Offline synthetic Test Lab visual comparison. Never promotes a baseline."""
import argparse
import hashlib
import json
import os
import platform
import re
import shutil
import subprocess
from pathlib import Path


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def save_json(path, value):
    path.write_text(json.dumps(value, indent=2, sort_keys=True) + "\n", encoding="utf-8")


def capture_environment(out):
    from PIL import __version__ as pillow_version
    chrome = Path(os.environ["XRH_VISUAL_CHROME"]).resolve(strict=True)
    version_text = subprocess.check_output([str(chrome), "--version"], text=True).strip()
    match = re.search(r"\b(\d+\.\d+\.\d+\.\d+)$", version_text)
    if not match:
        raise ValueError("Cannot identify exact Chrome version")
    # Hash every font file visible to fontconfig, including path identity.
    files = sorted(set(subprocess.check_output(["fc-list", "-f", "%{file}\n"], text=True).splitlines()))
    if not files or any(not p for p in files):
        raise ValueError("No font files found")
    fonts = [[p, digest(Path(p))] for p in files]
    fingerprint = hashlib.sha256(json.dumps(fonts, separators=(",", ":")).encode()).hexdigest()
    value = {"schemaVersion": 2, "chromeVersion": match.group(1), "chromeBinarySha256": digest(chrome),
             "pillowVersion": pillow_version, "osReleaseSha256": digest(Path("/etc/os-release")),
             "architecture": platform.machine(), "runnerImage": os.getenv("ImageOS", "local"),
             "runnerImageVersion": os.getenv("ImageVersion", "local"), "fontCount": len(fonts),
             "fontSha256": fingerprint, "fontconfig": subprocess.check_output(
                 ["fc-match", "-V"], stderr=subprocess.STDOUT, text=True).strip(),
             "cjkFamily": subprocess.check_output(["fc-match", "-f", "%{family}", "sans-serif:lang=zh-cn"], text=True)}
    if not value["cjkFamily"]:
        raise ValueError("Missing CJK font match")
    save_json(out / "visual-environment.json", value)
    return value


def evidence(root, sha, environment=None):
    from PIL import Image
    if not re.fullmatch(r"[0-9a-f]{40}", sha):
        raise ValueError("Exact 40-character source SHA required")
    summary = json.loads((root / "summary.json").read_text())
    if summary.get("schemaVersion") != 1 or summary.get("status") != "passed" or summary.get("sourceSha") != sha:
        raise ValueError("Invalid or unsuccessful evidence summary")
    images = {}
    for case in summary["cases"]:
        name = case["name"]
        if not re.fullmatch(r"[a-z0-9-]+", name) or case["status"] != "passed":
            raise ValueError("Invalid case")
        report = json.loads((root / name / "report.json").read_text())
        if (report.get("schemaVersion"), report.get("fixtureOnly"), report.get("name"), report.get("sourceSha"), report.get("status")) != (2, True, name, sha, "passed"):
            raise ValueError("Invalid case identity")
        runtime = tuple(report.get(k) for k in ("browser", "platform", "node"))
        if not all(isinstance(v, str) and v for v in runtime):
            raise ValueError("Missing runtime identity")
        if environment and environment.get("schemaVersion") == 2 and runtime[0] != "Chrome/" + environment["chromeVersion"]:
            raise ValueError("Reported browser does not match captured environment")
        for item in case["images"]:
            label, filename = item["label"], item["file"]
            key = (name, label)
            if key in images or not re.fullmatch(r"[a-z0-9-]+", label) or not re.fullmatch(r"\d{2,4}\.png", filename):
                raise ValueError("Invalid or duplicate checkpoint")
            steps = [s for s in report["steps"] if s["label"] == label]
            if len(steps) != 1 or steps[0].get("screenshot") != filename:
                raise ValueError("Checkpoint mismatch")
            path = root / name / filename
            step = steps[0]
            if path.is_symlink() or any(item.get(k) != step.get("image", {}).get(k) for k in ("sha256", "width", "height", "bytes")) or digest(path) != item["sha256"] or path.stat().st_size != item["bytes"]:
                raise ValueError("Image integrity mismatch")
            state = step.get("captureViewport", {})
            w, h, dpr = state.get("w"), state.get("h"), state.get("dpr")
            if not all(isinstance(v, (int, float)) and v > 0 for v in (w, h, dpr)) or not state.get("visible") or state.get("fonts") != "loaded":
                raise ValueError("Missing capture environment")
            with Image.open(path) as image:
                if image.format != "PNG" or image.size != (item["width"], item["height"]) or image.size != (round(w*dpr), round(h*dpr)):
                    raise ValueError("Decoded image dimensions mismatch")
                image.load()
            images[key] = (path, runtime + (w, h, dpr))
    if not images:
        raise ValueError("No verified checkpoints")
    return images


def pixel_diff(expected, actual):
    from PIL import Image, ImageChops
    with Image.open(expected) as a, Image.open(actual) as b:
        a, b = a.convert("RGBA"), b.convert("RGBA")
        if a.size != b.size:
            raise ValueError("Different decoded dimensions")
        delta = ImageChops.difference(a, b)
        channels = delta.split()
        mask = channels[0]
        for channel in channels[1:]:
            mask = ImageChops.lighter(mask, channel)
        mask = mask.point(lambda p: 255 if p else 0)
        count = mask.histogram()[255]
        overlay = Image.blend(a.convert("RGB"), Image.new("RGB", a.size, "white"), 0.65)
        overlay.paste((255, 0, 0), (0, 0, *a.size), mask)
        return count, a.width*a.height, overlay


def compare(baseline, current, out, baseline_sha, current_sha, diagnostic=False):
    baseline, current, out = (p.resolve() for p in (baseline, current, out))
    if not diagnostic and (baseline == current or baseline in current.parents or current in baseline.parents):
        raise ValueError("Strict comparison requires distinct evidence directories")
    if any(out == p or out in p.parents or p in out.parents for p in (baseline, current)):
        raise ValueError("Output must be outside evidence directories")
    out.mkdir(parents=True, exist_ok=False)
    result = {"schemaVersion": 1, "status": "failed", "baselineSha": baseline_sha,
              "currentSha": current_sha, "mode": "diagnostic" if diagnostic else "strict", "checkpoints": []}
    try:
        env = []
        for root in (baseline, current):
            path = root / "visual-environment.json"
            value = json.loads(path.read_text()) if path.is_file() else None
            if value is not None and (value.get("schemaVersion") not in (1, 2) or not re.fullmatch(r"[0-9a-f]{64}", value.get("fontSha256", "")) or not re.fullmatch(r"[0-9a-f]{64}", value.get("osReleaseSha256", "")) or not isinstance(value.get("fontCount"), int) or value["fontCount"] <= 0 or not all(value.get(k) for k in ("architecture", "runnerImage", "runnerImageVersion", "fontconfig", "cjkFamily"))):
                raise ValueError("Malformed visual environment")
            if value is not None and value.get("schemaVersion") == 2 and (not re.fullmatch(r"\d+\.\d+\.\d+\.\d+", value.get("chromeVersion", "")) or not re.fullmatch(r"[0-9a-f]{64}", value.get("chromeBinarySha256", "")) or not isinstance(value.get("pillowVersion"), str) or not value["pillowVersion"]):
                raise ValueError("Missing exact browser/decoder fingerprint")
            if not diagnostic and (value is None or value.get("schemaVersion") != 2):
                raise ValueError("Strict comparison requires schema 2 visual environment")
            env.append(value)
        if (None in env and not diagnostic) or (None not in env and env[0] != env[1]):
            raise ValueError("Visual environment missing or different; recapture instead of loosening thresholds")
        left, right = evidence(baseline, baseline_sha, env[0]), evidence(current, current_sha, env[1])
        if left.keys() != right.keys():
            raise ValueError("Checkpoint set changed; explicit baseline review required")
        for key in sorted(left):
            a, ra = left[key]
            b, rb = right[key]
            if ra != rb:
                raise ValueError("Runtime or viewport mismatch: " + "/".join(key))
            changed, total, image = pixel_diff(a, b)
            entry = {"case": key[0], "label": key[1], "changedPixels": changed, "totalPixels": total, "ratio": changed/total}
            if changed:
                target = out / key[0] / key[1]
                target.mkdir(parents=True)
                shutil.copyfile(a, target / "expected.png")
                shutil.copyfile(b, target / "actual.png")
                image.save(target / "diff.png")
            result["checkpoints"].append(entry)
        result["status"] = "different" if any(c["changedPixels"] for c in result["checkpoints"]) else ("diagnostic" if diagnostic else "passed")
    except (OSError, ValueError, KeyError, TypeError) as exc:
        result["error"] = str(exc)
    save_json(out / "visual-comparison.json", result)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    cap = sub.add_parser("environment")
    cap.add_argument("out", type=Path)
    cmp = sub.add_parser("compare")
    for name in ("baseline", "current", "out"):
        cmp.add_argument(name, type=Path)
    cmp.add_argument("--baseline-sha", required=True)
    cmp.add_argument("--current-sha", required=True)
    cmp.add_argument("--diagnostic", action="store_true", help="Missing legacy environment allowed; never returns a gate pass")
    args = parser.parse_args()
    if args.command == "environment":
        capture_environment(args.out)
        return 0
    result = compare(args.baseline, args.current, args.out, args.baseline_sha, args.current_sha, args.diagnostic)
    print(json.dumps(result, indent=2))
    return 0 if result["status"] == "passed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
