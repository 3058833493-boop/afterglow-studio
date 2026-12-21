"""Exercise a disposable copy. This suite never starts the user's workspace."""
import base64
import http.client
import io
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
import urllib.parse
import zipfile


SERVER = Path(__file__).resolve().parents[1] / "studio.py"


def free_port():
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        return listener.getsockname()[1]


class ServerTests(unittest.TestCase):
    def setUp(self):
        home = tempfile.TemporaryDirectory()
        self.addCleanup(home.cleanup)
        self.root = Path(home.name)
        self.seed = self.root / "examples"
        self.work = self.root / "workspace"
        self.port = free_port()
        self.env = {**os.environ, "STUDIO_PORT": str(self.port), "PYTHONUTF8": "1"}
        if os.environ.get("FFMPEG_BINARY"):
            self.env["FFMPEG_BINARY"] = str(Path(os.environ["FFMPEG_BINARY"]).resolve())
        shutil.copyfile(SERVER, self.root / "studio.py")
        (self.root / "public").mkdir()
        (self.root / "public/index.html").write_bytes(b"demo index")
        for folder in ("data", "media", "out", "public"):
            (self.seed / folder).mkdir(parents=True)
        self.db = {
            "rev": 0, "roles": [{"id": "star", "name": "Star", "clips": [
                {"id": "scene", "file": "demo-raw.mp4"}
            ]}], "exports": [{"id": "first", "role": "star", "name": "First",
                              "file": "first.mp4", "decision": "keep"}]
        }
        (self.seed / "data/studio.json").write_text(json.dumps(self.db), encoding="utf-8")
        (self.seed / "media/demo-raw.mp4").write_bytes(b"raw")
        (self.seed / "out/first.mp4").write_bytes(b"0123456789")
        (self.seed / "public/thumb-first.jpg").write_bytes(b"cover")
        self.process = None
        self.addCleanup(self.stop)

    def command(self, *args, **changes):
        return subprocess.run([sys.executable, "-B", "studio.py", *args],
                              cwd=self.root, env={**self.env, **changes},
                              capture_output=True, timeout=8)

    def start(self, *args):
        self.process = subprocess.Popen([sys.executable, "-B", "studio.py", *args], cwd=self.root,
                                        env=self.env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        deadline = time.monotonic() + 8
        while time.monotonic() < deadline:
            if self.process.poll() is not None:
                self.fail(self.process.stdout.read().decode(errors="replace"))
            try:
                if self.request("/api/alive")[0] == 200:
                    return
            except OSError:
                time.sleep(.03)
        self.fail("server did not start")

    def stop(self):
        if self.process:
            self.process.terminate()
            self.process.wait(timeout=3)
            self.process.stdout.close()
            self.process = None

    def request(self, path, data=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=3)
        try:
            body = None if data is None else json.dumps(data).encode()
            conn.request("POST" if data is not None else "GET", path, body, headers or {})
            res = conn.getresponse()
            return res.status, res.read()
        finally:
            conn.close()

    def api(self, path):
        status, data = self.request("/api/" + path)
        self.assertEqual(status, 200, data)
        return json.loads(data)

    def test_empty_workspace_is_initialization_only(self):
        self.start("--empty")
        self.assertEqual(self.api("state")["roles"], [])
        self.assertEqual(self.api("state")["exports"], [])
        self.assertEqual(self.api("state")["references"], [])
        self.assertEqual(list((self.work / "media").iterdir()), [])
        self.stop()
        self.assertNotEqual(self.command("--empty").returncode, 0)
        self.start()
        self.assertEqual(self.api("state")["exports"], [])

    def test_public_examples_install_once(self):
        # Use the distribution itself, never an existing operator workspace.
        self.seed.rename(self.root / "unused")
        shutil.copytree(SERVER.parent / "examples", self.seed)
        (self.root / ".private/examples").mkdir(parents=True)
        check = self.command("--check")
        self.assertEqual(check.returncode, 0, check.stderr)
        self.assertFalse(self.work.exists())
        self.start()
        state = self.api("state")
        self.assertEqual([f["role"] for f in state["exports"]], ["dominic", "reyes"])
        self.assertFalse(any(r["notes"] for r in state["roles"]))
        self.assertTrue(all(f["at"] > 0 and not f["decision"] for f in state["exports"]))
        refs = {r["id"]: r for r in state["references"]}
        self.assertEqual(len({r["video"] for r in refs.values()}), 10)
        self.assertEqual(len({r["category"] for r in refs.values()}), 10)
        self.assertEqual(len(state["localEndings"]), 19)
        for film in state["exports"]:
            settings = film["settings"]
            self.assertEqual(settings["referenceFile"], refs[settings["referenceId"]]["video"])
            self.assertEqual(self.request("/out/" + film["file"], headers={"Range": "bytes=0-7"})[0], 206)
        for entry in state["localEndings"]:
            self.assertEqual(self.request("/media/" + entry["poster"])[0], 200)
        for text in ([r["match"]["remakePrompt"] for r in refs.values()] +
                     [e["spec"] for e in state["localEndings"]]):
            zh, en = text.split("\n\n")
            self.assertRegex(zh, "[一-鿿]")
            self.assertNotRegex(en, "[一-鿿]")
            self.assertNotIn("\n", zh + en)
        self.stop()
        # Changing the bundled examples must not replace a user's installed copy.
        (self.seed / "data/endings.json").unlink()
        self.start()
        self.assertEqual(self.api("state")["localEndings"], state["localEndings"])
        self.assertEqual(self.api("state")["exports"], state["exports"])

    def test_incomplete_library_or_reference_never_installs(self):
        self.db["references"] = [{"id": "a", "video": "missing.mp4"}]
        (self.seed / "data/studio.json").write_text(json.dumps(self.db), encoding="utf-8")
        self.assertNotEqual(self.command("--check").returncode, 0)
        self.assertNotEqual(self.command().returncode, 0)
        self.assertFalse(self.work.exists())
        (self.seed / "media/missing.mp4").write_bytes(b"video")
        row = dict(id="a", file="missing.mp4", poster="absent.jpg", duration=2)
        (self.seed / "data/endings.json").write_text(json.dumps(dict(version=1, items=[row])), encoding="utf-8")
        self.assertNotEqual(self.command().returncode, 0)
        self.assertFalse(self.work.exists())
        self.start("--empty")
        self.assertEqual(self.api("state")["localEndings"], [])
        self.assertEqual(self.api("state")["references"], [])

    def test_local_endings_never_become_exports(self):
        self.start()
        self.assertEqual(self.api("state")["localEndings"], [])
        old = self.api("preview-version")
        poster = self.work / "media/ending-a.jpg"
        poster.write_bytes(b"image")
        (self.work / "media/ending-a.mp4").write_bytes(b"example")
        index = self.work / "data/endings.json"
        row = dict(id="sample-01", file="ending-a.mp4", poster=poster.name, duration=2,
                   name="Example", archived=True, privateNote="not display data")
        index.write_text(json.dumps(dict(version=1, items=[row])), encoding="utf-8")
        state = self.api("state")
        self.assertNotEqual(old["version"], self.api("preview-version")["version"])
        self.assertEqual(state["exports"], self.db["exports"])
        self.assertEqual(state["localEndings"][0]["name"], "Example")
        self.assertTrue(state["localEndings"][0]["archived"])
        self.assertNotIn("privateNote", state["localEndings"][0])
        self.assertNotIn("localEndings", (self.work / "data/studio.json").read_text())
        self.assertEqual(self.request("/data/endings.json")[0], 404)
        poster.unlink()
        self.assertIn("endingError", self.api("state"))
        self.assertEqual(self.api("state")["exports"], self.db["exports"])

    def test_reopen_only_the_running_workspace(self):
        self.start()
        identity = self.api("alive")
        def launch():
            return subprocess.run(
                [sys.executable, "-B", "-c",
                 "from unittest.mock import patch; import studio; "
                 "p=patch('webbrowser.open').start(); studio.main(); "
                 f"p.assert_called_once_with('http://127.0.0.1:{self.port}/')", "--open"],
                cwd=self.root, env=self.env, capture_output=True, timeout=8)
        opened = launch()
        self.assertEqual(opened.returncode, 0, opened.stderr)
        self.assertEqual(identity, self.api("alive"))
        (self.work / "data/instance-id").write_text("0" * 32)
        self.assertNotEqual(launch().returncode, 0)
        self.assertEqual(identity, self.api("alive"))

    def test_startup_save_restart(self):
        self.assertEqual(self.command("--check").returncode, 0)
        self.assertFalse(self.work.exists())
        self.start()
        ident = self.api("alive")
        self.assertEqual(ident["app"], "StudioPreview-v1")
        self.assertEqual((self.work / "data/instance-id").read_text().strip(), ident["instance"])
        self.assertNotEqual(self.command().returncode, 0)
        self.assertNotEqual(self.command(STUDIO_PORT=str(free_port())).returncode, 0)
        self.assertEqual(ident, self.api("alive"))
        self.assertEqual(self.request("/api/store", self.db)[0], 403)
        auth = {"X-Studio": self.api("state")["token"]}
        changes = dict(self.db, decisions={"first": "drop"})
        self.assertEqual(self.request("/api/store", changes, auth)[0], 200)
        self.assertEqual(self.request("/api/store", changes, auth)[0], 409)
        self.stop()
        self.start()
        self.assertEqual(self.api("state")["exports"][0]["decision"], "drop")
        self.assertNotEqual(ident, self.api("alive"))
        self.assertEqual(json.loads((self.seed / "data/studio.json").read_text()), self.db)

    def test_media_and_reload(self):
        self.start()
        self.assertEqual(self.request("/"), (200, b"demo index"))
        self.assertEqual(self.request("/out/first.mp4", headers={"Range": "bytes=2-6"}), (206, b"23456"))
        self.assertEqual(self.request("/out/first.mp4", headers={"Range": "bytes=-2"}), (206, b"89"))
        self.assertEqual(self.request("/public/thumb-first.jpg"), (200, b"cover"))
        self.assertEqual(json.loads(self.request("/public/review-receipts.json")[1]), {})
        self.assertEqual(self.request("/media/demo-raw.mp4"), (200, b"raw"))
        status, body = self.request("/api/bundle?scope=all")
        self.assertEqual(status, 200)
        with zipfile.ZipFile(io.BytesIO(body)) as archive:
            self.assertEqual(archive.read("first.mp4"), b"0123456789")
        version = self.api("preview-version")
        (self.root / "public/index.html").write_bytes(b"revised index")
        self.assertNotEqual(version, self.api("preview-version"))

    def test_export_selected_only_contains_requested_videos(self):
        self.db["roles"][0]["notes"] = [{"output": "first", "text": "internal"}]
        for name, status in (("other", "drop"), ("third", "")):
            self.db["exports"].append(dict(id=name, name=name, role="star",
                                           file=name + ".mp4", decision=status))
            (self.seed / "out" / (name + ".mp4")).write_bytes(name.encode())
        (self.seed / "data/studio.json").write_text(json.dumps(self.db), encoding="utf-8")
        self.start()
        auth = {"X-Studio": self.api("state")["token"]}
        route = "/api/bundle"
        self.assertEqual(self.request(route, {"ids": ["first"]})[0], 403)
        for ids in ([], "first", [None], ["first", "first"], ["first", "missing"], ["../media/demo-raw.mp4"]):
            with self.subTest(ids=ids):
                self.assertEqual(self.request(route, {"ids": ids}, auth)[0], 400)
        status, body = self.request(route, {"ids": ["third", "first"]}, auth)
        self.assertEqual(status, 200)
        with zipfile.ZipFile(io.BytesIO(body)) as archive:
            self.assertEqual(archive.namelist(), ["third.mp4", "first.mp4"])
            self.assertEqual(archive.read("third.mp4"), b"third")
            self.assertEqual(archive.read("first.mp4"), b"0123456789")
        status, body = self.request(route + "?scope=all")
        self.assertEqual(status, 200)
        with zipfile.ZipFile(io.BytesIO(body)) as archive:
            self.assertNotIn("other.mp4", archive.namelist())
            self.assertIn(b"internal", archive.read("manifest.txt"))
        (self.work / "out/third.mp4").unlink()
        self.assertEqual(self.request(route, {"ids": ["third", "first"]}, auth)[0], 400)

    def test_review_name_in_download_copy_and_bundles(self):
        self.db["exports"].append(dict(id="second", name="Second", role="star",
                                       file="second.mp4", decision="keep"))
        (self.seed / "data/studio.json").write_text(json.dumps(self.db), encoding="utf-8")
        (self.seed / "out/second.mp4").write_bytes(b"another")
        # Keep the test entirely off the system clipboard, including on macOS.
        self.env["PATH"] = str(self.root)
        self.start()
        state = self.api("state")
        self.assertTrue(state["namedExports"])
        auth = {"X-Studio": state["token"]}
        layout = {"titles": {"first": " 午夜列车 - A.MP4 ", "second": "午夜列车 - A"}}
        self.assertEqual(self.request("/api/store", dict(self.db, reviewFolders=layout), auth)[0], 200)
        name = "午夜列车 - A.mp4"
        dup = "午夜列车 - A (2).mp4"
        for url in ("/out/first.mp4?download", "/out/first.mp4?download&exportId=first"):
            con = http.client.HTTPConnection("127.0.0.1", self.port, timeout=3)
            try:
                con.request("GET", url)
                res = con.getresponse()
                self.assertEqual(res.read(), b"0123456789")
                self.assertIn("filename*=UTF-8''" + urllib.parse.quote(name), res.getheader("Content-Disposition"))
            finally:
                con.close()
        self.assertEqual(self.request("/out/first.mp4?download&exportId=second")[0], 400)
        payload = {"folder": "out", "file": "first.mp4", "exportId": "first"}
        status, body = self.request("/api/copyfile", payload, auth)
        self.assertEqual(status, 200, body)
        copy = Path(json.loads(body)["path"])
        self.assertEqual(copy.name, name)
        self.assertEqual(copy.read_bytes(), b"0123456789")
        copy.write_bytes(b"independent copy")
        self.assertEqual((self.work / "out/first.mp4").read_bytes(), b"0123456789")
        self.assertEqual(self.api("state")["exports"], self.db["exports"])
        for scope in ("keep", "archive", "all"):
            status, body = self.request("/api/bundle?scope=" + scope)
            self.assertEqual(status, 200, body)
            with zipfile.ZipFile(io.BytesIO(body)) as archive:
                self.assertEqual(archive.namelist(), [name, dup, "manifest.txt"])
                self.assertEqual(archive.read(name), b"0123456789")
                self.assertEqual(archive.read(dup), b"another")
                manifest = archive.read("manifest.txt").decode()
                self.assertIn(dup, manifest)
                self.assertIn("second.mp4", manifest)
        status, body = self.request("/api/bundle", {"ids": ["second", "first"]}, auth)
        self.assertEqual(status, 200, body)
        with zipfile.ZipFile(io.BytesIO(body)) as archive:
            self.assertEqual(archive.namelist(), [name, dup])
            self.assertEqual(archive.read(name), b"another")
            self.assertEqual(archive.read(dup), b"0123456789")

    def test_legacy_export_names_are_portable_single_components(self):
        titles = {"first": "../路径\\A:B\r\n", "con": "CON", "long": "歌" * 100,
                  "empty": "...", "other": "film.mp4.mp4"}
        self.db["roles"][0]["reviewFolders"] = {"titles": titles}
        for key in list(titles)[1:]:
            self.db["exports"].append(dict(id=key, name=key, role="star", file=key + ".mp4"))
            (self.seed / "out" / (key + ".mp4")).write_bytes(b"clip")
        (self.seed / "data/studio.json").write_text(json.dumps(self.db), encoding="utf-8")
        self.start()
        status, body = self.request("/api/bundle?scope=all")
        self.assertEqual(status, 200, body)
        with zipfile.ZipFile(io.BytesIO(body)) as archive:
            self.assertEqual(archive.namelist(), ["_路径_A_B__.mp4", "_CON.mp4", "歌" * 60 + ".mp4",
                                                   "empty.mp4", "film.mp4", "manifest.txt"])

    def test_private_files_and_links(self):
        self.start()
        for path in ("/data/studio.json", "/workspace/data/studio.json", "/examples/media/demo-raw.mp4",
                     "/public/../data/studio.json", "/out/%2e%2e%2fdata/studio.json"):
            self.assertEqual(self.request(path)[0], 404)
        self.assertEqual(self.request("/api/state", headers={"Host": "other.invalid"})[0], 403)
        self.assertEqual(self.request("/api/state", headers={"Origin": "http://localhost:1"})[0], 403)
        try:
            (self.work / "media/linked.mp4").symlink_to(self.seed / "media/demo-raw.mp4")
        except OSError:
            self.skipTest("system does not allow symlinks")
        self.assertEqual(self.request("/media/linked.mp4")[0], 404)
        (self.work / "out").rename(self.work / "old")
        (self.work / "out").symlink_to(self.seed / "out", target_is_directory=True)
        self.assertEqual(self.request("/out/first.mp4")[0], 404)

    def test_invalid_seed_and_existing_workspace(self):
        (self.seed / "out/first.mp4").unlink()
        self.assertNotEqual(self.command().returncode, 0)
        self.assertFalse(self.work.exists())
        self.work.mkdir()
        (self.work / "existing").write_bytes(b"preserve")
        self.assertNotEqual(self.command().returncode, 0)
        self.assertEqual((self.work / "existing").read_bytes(), b"preserve")
        self.assertFalse((self.work / "data").exists())

    def test_export_when_ffmpeg_available(self):
        exe = self.env.get("FFMPEG_BINARY") or shutil.which("ffmpeg")
        if not exe:
            self.skipTest("optional FFmpeg not installed")
        video = self.seed / "media/demo-raw.mp4"
        subprocess.run([exe, "-v", "error", "-y", "-f", "lavfi", "-i", "color=blue:s=96x144:r=24:d=1",
                        "-c:v", "libx264", str(video)], check=True, timeout=8)
        overlay = subprocess.check_output([exe, "-v", "error", "-i", str(video), "-frames:v", "1",
                                          "-f", "image2pipe", "-c:v", "png", "-"], timeout=8)
        self.start()
        auth = {"X-Studio": self.api("state")["token"]}
        payload = {"id": "star", "clip": "scene", "settings": {"tail": True, "endSec": 1, "music": False},
                   "layers": [{"start": 24, "end": 48, "png": "data:image/png;base64," +
                               base64.b64encode(overlay).decode()}]}
        status, data = self.request("/api/export", payload, auth)
        self.assertEqual(status, 200, data)
        film = json.loads(data)
        self.assertEqual(film["meta"]["frames"], 48)
        self.assertEqual(self.api("state")["exports"][0]["id"], film["id"])
        self.assertTrue((self.work / "out" / film["file"]).is_file())
        self.assertFalse((self.seed / "out" / film["file"]).exists())


if __name__ == "__main__":
    unittest.main()
