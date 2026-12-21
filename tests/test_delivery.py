"""Verify the actual upload service in a temporary installation."""
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import unittest

ROOT = Path(__file__).resolve().parents[1]


class DeliveryTests(unittest.TestCase):
    def test_import(self):
        ff = os.environ.get("FFMPEG_BINARY") or shutil.which("ffmpeg") or (
            ROOT / ".private/bin" / ("ffmpeg.exe" if os.name == "nt" else "ffmpeg"))
        if not Path(ff).is_file():
            self.skipTest("Set FFMPEG_BINARY for delivery integration tests")
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for name in ("studio.py", "deliver.py", "production_task.py", "review_receipt.py", "check_project.py"):
                shutil.copyfile(ROOT / name, root / name)
            for folder in ("public", "examples/data", "examples/media", "examples/public", "examples/out"):
                (root / folder).mkdir(parents=True)
            (root / "examples/data/studio.json").write_text(json.dumps(
                dict(rev=0, roles=[], references=[], exports=[])), encoding="utf-8")
            # Temporary inputs stay outside both the release seed and the installed workspace.
            for name, color, seconds in (("ref", "gray", 1), ("raw", "white", 2), ("final", "black", 4)):
                subprocess.run([str(Path(ff).resolve()), "-v", "error", "-nostdin", "-f", "lavfi",
                                "-i", f"color={color}:s=180x320:r=24:d={seconds}",
                                "-c:v", "libx264", "-preset", "ultrafast", str(root / (name + ".mp4"))],
                               check=True, timeout=15)
            with socket.socket() as sock:
                sock.bind(("127.0.0.1", 0))
                port = sock.getsockname()[1]
            env = dict(os.environ, STUDIO_PORT=str(port), PYTHONUTF8="1", FFMPEG_BINARY=str(Path(ff).resolve()))
            prefix = [sys.executable, "-B"]
            def run(*args, script="deliver.py", fails=False):
                p = subprocess.run(prefix + [script, *args], cwd=root, env=env, encoding="utf-8",
                                   timeout=60, capture_output=True)
                self.assertEqual(p.returncode != 0, fails, p.stdout + p.stderr)
                if not fails and script != "check_project.py":
                    return json.loads(p.stdout)
            work = root / "workspace"
            proc = subprocess.Popen(prefix + ["studio.py"], cwd=root, env=env, stdout=subprocess.DEVNULL)
            try:
                for _ in range(100):
                    if (work / "data/instance-id").exists():
                        break
                    time.sleep(.05)
                ref = run("ref", root / "ref.mp4", "--title", "Example")
                self.assertGreater((work / "public" / ("thumb-ref-" + ref["id"] + ".jpg")).stat().st_size, 0)
                task = run("start", ref["id"], script="production_task.py")
                task_cli = "production_task.py"
                plan = run("brief", task["taskId"], script=task_cli)["task"]
                plan.update(role="Subject", script="Opening shot", slots=[dict(id="S01", kind="video", seconds=2)])
                (root / "plan.json").write_text(json.dumps(plan), encoding="utf-8")
                run("apply", task["taskId"], "plan.json", script=task_cli)
                raw = run("raw", root / "raw.mp4", "--title", "Scene", "--task", task["taskId"], "--slot", "S01",
                          "--character-id", "subject-07")
                updated = run("brief", task["taskId"], script=task_cli)
                self.assertEqual(updated["manifest"]["status"], "ready_to_edit")
                self.assertEqual(updated["candidates"][0]["characterId"], "subject-07")
                self.assertEqual(updated["task"]["slots"][0]["file"], Path(raw["file"]).name)
                final = ["final", root / "final.mp4", "--title", "Scene · V1",
                         "--task", task["taskId"], "--clip", raw["id"], "--end-sec", "2"]
                datafile = work / "data/studio.json"
                pending = json.loads(datafile.read_text())
                self.assertEqual(pending["roles"][0]["characterId"], "subject-07")
                self.assertEqual(pending["roles"][0]["name"], "Subject")
                clip = pending["roles"][0]["clips"][0]
                self.assertEqual(clip["rawReview"], "pending")
                clip["rawReview"] = "retake"
                datafile.write_text(json.dumps(pending))
                run(*final, fails=True)
                clip.update(rawReview="usable", approved=True)
                datafile.write_text(json.dumps(pending))
                result = run(*final)
                self.assertTrue((work / "public" / ("thumb-" + result["id"] + ".jpg")).is_file())
                state = (work / "data/studio.json").read_bytes()
                self.assertNotIn(str(root).encode(), state)
                db = json.loads(state)
                self.assertEqual(db["references"][0]["productionTasks"][0]["filmIds"], [result["id"]])
                self.assertEqual(db["exports"][0]["settings"]["endRange"], [2, 4])
                self.assertEqual(db["exports"][0]["tail"], 48)
                run(*final, fails=True)
                self.assertFalse(list((work / "inbox").iterdir()))
                self.assertEqual(state, (work / "data/studio.json").read_bytes())
                run("--video", script="check_project.py")
            finally:
                proc.terminate()
                proc.wait(timeout=5)


class RawGroupingTests(unittest.TestCase):
    def test_matches_only_verified_ids(self):
        sys.path.insert(0, str(ROOT))
        try:
            from deliver import raw_owner
        finally:
            sys.path.pop(0)
        state = {"roles": [{"id": "local", "name": "Same name"}]}
        args = {"characterId": "42"}
        owner = raw_owner(state, args, "a", "Same name", "a.jpg", None)
        self.assertEqual(len(state["roles"]), 2)
        self.assertIs(owner, raw_owner(state, args, "b", "Other shot", "b.jpg", None))
        for role, cid in (("local", "42"), (owner["id"], "72"), ("local", "invalid/id")):
            with self.assertRaises(ValueError):
                raw_owner(state, {"role": role, "characterId": cid}, "c", "Same name", "c.jpg", None)


if __name__ == "__main__":
    unittest.main()
