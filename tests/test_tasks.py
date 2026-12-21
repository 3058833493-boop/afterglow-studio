"""Integration checks with a disposable project. No operator data is opened."""
import json
import os
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class FakeStudio(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def reply(self, data, status=200):
        body = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/api/alive":
            return self.reply(self.server.identity)
        if self.path == "/api/state":
            return self.reply(dict(self.server.case.read(), token=self.server.token, engine=False,
                                   activeBundle=True, selectedBundle=True, namedExports=True,
                                   localEndings=[], endingError="Gallery unavailable"))
        self.reply({}, 404)

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        db = self.server.case.read()
        if self.path != "/api/store" or self.headers.get("X-Studio") != self.server.token:
            return self.reply({}, 403)
        if body["rev"] != db["rev"] or self.server.conflict:
            return self.reply({}, 409)
        db.update(roles=body["roles"], references=body["references"], rev=db["rev"] + 1)
        self.server.case.write(db)
        self.reply({"rev": db["rev"]})


class CLITests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.app = Path(temp.name).resolve()
        for script in ("production_task.py", "review_receipt.py", "check_project.py"):
            shutil.copyfile(ROOT / script, self.app / script)
        self.workspace = self.app / "workspace"
        for folder in ("public", "data", "media", "out"):
            (self.workspace / folder).mkdir(parents=True)
        for file in ("media/first.jpg", "media/raw.mp4", "media/ref.mp4", "out/final.mp4"):
            (self.workspace / file).write_bytes(b"fixture")
        self.store = self.workspace / "data/studio.json"
        self.ledger = self.workspace / "public/review-receipts.json"
        meta = dict(w=720, h=1280, frames=216, fps=24, duration=9, gaps=0)
        note = dict(id="edit_2", time=1.25, text="Light", stage="final", file="final.mp4",
                    shot="raw", output="final")
        self.write(dict(
            rev=1,
            roles=[dict(id="one", name="Demo", clips=[dict(id="raw", file="raw.mp4", meta=meta)],
                        notes=[note])],
            references=[dict(id="ref", title="Demo One", video="ref.mp4", match=dict(character="Demo"))],
            exports=[dict(id="final", role="one", clip="raw", file="final.mp4", decision="keep",
                          settings=dict(referenceId="ref", endRange=[7, 9]), tail=0, meta=meta)],
        ))
        self.instance = secrets.token_hex(16)
        (self.workspace / "data/instance-id").write_text(self.instance, encoding="utf-8")
        self.server = HTTPServer(("127.0.0.1", 0), FakeStudio)
        self.server.case = self
        self.server.identity = dict(app="StudioPreview-v1", instance=self.instance)
        self.server.token = secrets.token_urlsafe(24)
        self.server.conflict = False
        thread = threading.Thread(target=self.server.serve_forever, args=(.05,), daemon=True)
        thread.start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def read(self):
        return json.loads(self.store.read_text(encoding="utf-8"))

    def write(self, db):
        self.store.write_text(json.dumps(db), encoding="utf-8")

    def execute(self, *args, script="production_task.py", fails=False):
        env = dict(os.environ, STUDIO_PORT=str(self.server.server_port), PYTHONUTF8="1")
        result = subprocess.run([sys.executable, "-B", script, *args], cwd=self.app,
                                env=env, encoding="utf-8", capture_output=True, timeout=15)
        self.assertNotIn(self.server.token, result.stdout + result.stderr)
        self.assertEqual(bool(result.returncode), fails, result.stdout + result.stderr)
        if not fails and script == "production_task.py":
            return json.loads(result.stdout)
        return result.stdout

    def test_bilingual_review(self):
        source = self.app / "brief.txt"
        args = ("prompt", "ref", "--file", "brief.txt")
        original = self.read()
        for invalid in ["中文", "中文\n\n中文", "第一段\n第二段\n\nLook up.", "抬眼\n\nLook up.\n\nMore"]:
            source.write_text(invalid, encoding="utf-8")
            self.execute(*args, fails=True)
        text = "抬眼，镜头不动。\n\nLook up. Keep the camera still."
        source.write_text(text, encoding="utf-8")
        self.assertTrue(self.execute(*args)["changed"])
        self.assertFalse(self.execute(*args)["changed"])
        original["references"][0]["match"]["remakePrompt"] = text
        original["rev"] += 1
        self.assertEqual(original, self.read())
        tid = self.execute("start", "ref")["taskId"]
        self.assertEqual(self.execute("brief", tid)["reference"]["match"]["remakePrompt"], text)

    def test_task_lifecycle(self):
        first = self.execute("start", "ref")
        tid = first["taskId"]
        self.assertFalse(self.execute("start", "ref")["changed"])
        self.assertEqual(self.execute("list")[0]["id"], tid)
        brief = self.execute("brief", tid)
        self.assertEqual(brief["candidates"][0]["path"], "media/raw.mp4")
        self.assertNotIn(str(self.app), json.dumps(brief))
        plan = dict(brief["task"], script="One continuous shot", slots=[
            dict(kind="video", id="S01", file="raw.mp4", firstFrame="first.jpg", seconds=9)])
        (self.app / "plan.json").write_text(json.dumps(plan), encoding="utf-8")
        self.execute("apply", tid, "plan.json")
        self.execute("apply", tid, "plan.json", fails=True)
        self.assertEqual(self.execute("show", tid)["manifest"]["status"], "ready_to_edit")
        self.execute("link", tid, "final")
        self.assertFalse(self.execute("link", tid, "final")["changed"])
        self.assertEqual(self.read()["exports"][0]["decision"], "keep")
        self.assertEqual(len(self.read()["roles"][0]["notes"]), 1)
        self.assertEqual(self.execute("export", tid, "bundle")["status"], "linked_exports")
        manifest = self.workspace / "handoffs/bundle/manifest.json"
        self.assertTrue(json.loads(manifest.read_text(encoding="utf-8"))["allFilesPresent"])
        self.execute("export", tid, "bundle", fails=True)
        self.execute("export", tid, "../other", fails=True)
        (self.workspace / "out/final.mp4").unlink()
        self.assertEqual(self.execute("show", tid)["manifest"]["status"], "missing_exports")

    def test_instance_guard(self):
        before = self.read()
        self.execute("start", "ref", "--url", "http://127.0.0.1:0/", fails=True)
        self.server.identity["app"] = "other"
        self.execute("start", "ref", fails=True)
        self.server.identity = dict(app="StudioPreview-v1", instance="0" * 32)
        self.execute("start", "ref", fails=True)
        self.server.identity["instance"] = self.instance
        self.server.conflict = True
        self.execute("start", "ref", fails=True)
        self.assertEqual(self.read(), before)

    def test_receipts(self):
        args = dict(script="review_receipt.py")
        token = subprocess.check_output([sys.executable, "-B", "-c",
            "import json,review_receipt as r;"
            "o=json.loads((r.DATA/'studio.json').read_text(encoding='utf-8'))['roles'][0];"
            "print(r.token_for(o,o['notes'][0]))"], cwd=self.app, text=True).strip()
        before = self.read()
        self.execute("--dry-run", token, **args)
        self.assertFalse(self.ledger.exists())
        self.execute(token, **args)
        stamped = self.ledger.read_bytes()
        self.execute(token, **args)
        self.assertEqual(self.ledger.read_bytes(), stamped)
        self.assertEqual(self.read(), before)
        before["roles"][0]["notes"][0]["text"] = "Revised"
        self.write(before)
        self.execute(token, fails=True, **args)
        self.assertEqual(self.ledger.read_bytes(), stamped)

    def test_frame_receipts(self):
        db = self.read()
        ref = db["references"][0]
        ref["scriptVariants"] = [dict(id="variant", video="ref.mp4")]
        ref["sourceHistory"] = [dict(id="history", video="ref.mp4")]
        for row in (ref, *ref["scriptVariants"], *ref["sourceHistory"]):
            row["frameNotes"] = [dict(id="note_" + row["id"], stage="frame", shot="A",
                                      file="first.jpg", time=0, text="抬头")]
        self.write(db)
        # Tokens generated by the browser's ReviewHandoff.token for these fixture notes.
        tokens = ["note_ref-98cda203", "note_variant-e51f86a7", "note_history-8ee1e379"]
        args = dict(script="review_receipt.py")
        self.assertIn("'frame': 3", self.execute(script="check_project.py"))
        self.execute("--dry-run", *tokens, **args)
        self.assertFalse(self.ledger.exists())
        ref["frameNotes"][0]["manualReceipt"] = tokens[0]
        self.write(db)
        self.assertIn("'frame': 2", self.execute(script="check_project.py"))
        self.execute(*tokens, **args)
        self.assertEqual(set(json.loads(self.ledger.read_text())), set(tokens[1:]))
        self.assertIn("待发意见 {'final': 1}", self.execute(script="check_project.py"))
        self.assertEqual(self.read(), db)
        ref["sourceHistory"][0]["frameNotes"][0]["text"] = "抬眼"
        self.write(db)
        self.execute(tokens[2], fails=True, **args)
        self.assertIn("'frame': 1", self.execute(script="check_project.py"))

    def test_project_validation(self):
        self.execute(script="check_project.py")
        db = self.read()
        db["exports"][0]["tail"] = 40
        self.write(db)
        self.execute(script="check_project.py", fails=True)

    def test_reject_linked_files(self):
        raw = self.workspace / "media/raw.mp4"
        raw.unlink()
        try:
            raw.symlink_to(self.store)
        except OSError:
            self.skipTest("Symlink creation unavailable")
        self.execute(script="check_project.py", fails=True)
        self.ledger.symlink_to(self.store)
        before = self.store.read_bytes()
        self.execute("edit_2-12345678", script="review_receipt.py", fails=True)
        self.assertEqual(before, self.store.read_bytes())


if __name__ == "__main__":
    unittest.main()
