"""Exercise the release CLI and real server in a disposable, initially empty workspace."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import unittest

if __package__:
    from . import test_server
else:
    import test_server


ROOT = Path(__file__).resolve().parents[1]


class HandoffTests(unittest.TestCase):
    def setUp(self):
        self.app = test_server.ServerTests()
        self.addCleanup(self.app.doCleanups)
        self.app.setUp()
        for script in ("production_task.py", "deliver.py"):
            shutil.copyfile(ROOT / script, self.app.root / script)
        binary = os.environ.get("FFMPEG_BINARY") or shutil.which("ffmpeg") or (
            ROOT / ".private/bin" / ("ffmpeg.exe" if os.name == "nt" else "ffmpeg"))
        if Path(binary).is_file():
            self.app.env["FFMPEG_BINARY"] = str(Path(binary).resolve())
        self.app.start("--empty")
        (self.app.root / "brief.txt").write_text("抬头看镜头。\n\nLook into the lens.", encoding="utf-8")
        state = self.app.api("state")
        state["references"] = [dict(id="main", title="Opening", match=dict(character="Demo"),
                                    scriptVariants=[dict(id="alt", title="Second", match={})],
                                    sourceHistory=[dict(id="past", title="Archived", match={})])]
        self.save(state)

    def save(self, state):
        code, data = self.app.request("/api/store", {
            k: state[k] for k in ("rev", "roles", "references")
        }, {"X-Studio": state["token"]})
        self.assertEqual(code, 200, data)

    def cli(self, *args, script="production_task.py", fails=False):
        p = subprocess.run([sys.executable, "-B", script, *args], cwd=self.app.root,
                           env=self.app.env, capture_output=True, encoding="utf-8", timeout=45)
        self.assertEqual(p.returncode != 0, fails, p.stdout + p.stderr)
        if not fails:
            self.assertNotIn(str(self.app.root), p.stdout)
            return json.loads(p.stdout)

    def plan(self, task, **updates):
        payload = self.cli("brief", task)["task"]
        payload.update(updates)
        (self.app.root / "plan.json").write_text(json.dumps(payload), encoding="utf-8")
        self.cli("apply", task, "plan.json")

    def bound_task(self):
        task = self.cli("start", "alt")["taskId"]
        self.plan(task, role="Actor", script="Single take", slots=[
            dict(kind="video", id="S01", name="Look", seconds=1, prompt="Look up.", promptZh="抬眼。",
                 firstFrame="from.png", lastFrame="to.png"),
            dict(kind="audio", id="VO", seconds=1, prompt="Separate dialogue"),
        ])
        self.cli("prompt", "alt", "--file", "brief.txt", "--task", task)
        return task

    def edit(self, needs_english):
        old = self.cli("handoff", "alt")
        state = self.app.api("state")
        match = state["references"][0]["scriptVariants"][0]["match"]
        key = json.dumps(["alt", old["cast"], old["version"], old["stamp"], old["taskId"],
                          old["taskBoundAt"]], separators=(",", ":"))
        match["bbDraft"] = dict(key=key, shots=[dict(id="S01", zh="停一下。", en="Pause a moment.", lastFrame="old.png",
                                                    needsEnglish=needs_english)])
        self.save(state)

    def test_scope_and_manual_cast(self):
        original = self.app.api("state")
        handoff = self.cli("handoff", "alt")
        self.assertEqual((handoff["bbStatus"], handoff["approvedFrames"]), ("needs_script", {}))
        self.assertEqual(original, self.app.api("state"))
        self.cli("prompt", "past", "--file", "brief.txt", "--cast", "Actor A / Actor B")
        first = self.cli("start", "past")["taskId"]
        self.assertEqual(self.cli("brief", first)["task"]["role"], "Actor A / Actor B")
        self.assertEqual(self.cli("handoff", "past")["bbStatus"], "derive_if_missing")
        self.cli("prompt", "past", "--file", "brief.txt", "--cast", "Actor C")
        self.assertNotEqual(first, self.cli("start", "past")["taskId"])
        for sibling in ("main", "alt"):
            self.assertEqual(self.cli("handoff", sibling)["bbStatus"], "needs_script")

    def frame_fixture(self):
        state = self.app.api("state")
        ref = state["references"][0]["scriptVariants"][0]
        task = dict(id="task-one", refId="alt", title="镜头v3复拍", updatedAt=99, role="Actor",
                    script="Two shots", slots=[])
        ref.update(productionTasks=[task], frameReviews={}, match=dict(
            character="Actor", remakePrompt="看我。🎬\n\nLook at me.", remakeRevision=2,
            remakeTaskId="task-one", remakeTaskUpdatedAt=99))
        # Known answers from the browser's FrameReview.pairs, including a shot without English.
        for sid, en, digest in (("S01", "Look up.", "75f30a77"), ("S02", "", "b0b028d8")):
            key = "task-one-" + sid + "-" + digest
            pair = dict(firstFrame=sid + "a.png", lastFrame=sid + "b.png")
            task["slots"].append(dict(id=sid, kind="video", prompt=en, **pair))
            for name in pair.values():
                (self.app.work / "media" / name).write_bytes(name.encode())
            ref["frameReviews"][key] = dict(
                key=key, refId="alt", taskId="task-one", taskUpdatedAt=99, shotId=sid, **pair,
                scriptVersion=2, version="V3", stamp="fe853761", cast="Actor", en=en, approvedAt=130,
                firstHash=hashlib.sha256(pair["firstFrame"].encode()).hexdigest(),
                lastHash=hashlib.sha256(pair["lastFrame"].encode()).hexdigest())
        self.save(state)
        return "task-one-S01-75f30a77"

    def test_frame_approval_is_per_take_and_read_only(self):
        key = self.frame_fixture()
        state = self.app.api("state")
        result = self.cli("handoff", "alt")
        self.assertEqual(result["bbStatus"], "derive_if_missing")
        self.assertEqual(set(result["approvedFrames"]), {"S01", "S02"})
        self.assertEqual(result["approvedFrames"]["S01"]["key"], key)
        self.assertEqual(result["approvedFrames"]["S02"]["approvedAt"], 130)
        self.assertEqual(state, self.app.api("state"))
        ref = state["references"][0]["scriptVariants"][0]
        ref["frameNotes"] = [dict(frameRequest=dict(key=key), done=False, sent=True)]
        self.save(state)
        self.assertEqual(set(self.cli("handoff", "alt")["approvedFrames"]), {"S02"})
        state = self.app.api("state")
        state["references"][0]["scriptVariants"][0]["frameNotes"][0]["done"] = True
        self.save(state)
        self.assertIn("S01", self.cli("handoff", "alt")["approvedFrames"])
        (self.app.work / "media/S01b.png").write_bytes(b"replaced")
        self.assertEqual(set(self.cli("handoff", "alt")["approvedFrames"]), {"S02"})
        (self.app.work / "media/S02a.png").unlink()
        self.assertEqual(self.cli("handoff", "alt")["approvedFrames"], {})

    def test_stale_or_inconsistent_review_cannot_authorize_generation(self):
        key = self.frame_fixture()
        original = self.app.api("state")["references"][0]["scriptVariants"][0]["frameReviews"][key]
        for name, value in dict(key="wrong", version="V2", approvedAt=True, taskUpdatedAt=98, cast="Other",
                                scriptVersion=1, stamp="old", taskId="other", refId="main", shotId="S02",
                                firstFrame="old.png", lastHash="0" * 64, en="Changed.").items():
            with self.subTest(field=name):
                state = self.app.api("state")
                ref = state["references"][0]["scriptVariants"][0]
                ref["frameReviews"][key] = {**original, name: value}
                self.save(state)
                self.assertEqual(set(self.cli("handoff", "alt")["approvedFrames"]), {"S02"})
        state = self.app.api("state")
        ref = state["references"][0]["scriptVariants"][0]
        ref["frameReviews"][key] = original
        ref["match"]["remakePrompt"] += " Hold."
        self.save(state)
        self.assertEqual(self.cli("handoff", "alt")["approvedFrames"], {})

    def test_review_and_version_guards(self):
        task = self.bound_task()
        info = self.cli("handoff", "alt")
        self.assertEqual(info["bbStatus"], "ready")
        self.assertTrue(info["frameReviewRequired"])
        self.assertEqual(info["shotFrames"]["S01"]["lastFrame"], "to.png")
        self.assertEqual([s["id"] for s in info["bbShots"]], ["S01"])
        files = self.cli("show", task)["manifest"]["files"]
        self.assertEqual({f["path"] for f in files if f["source"].endswith("Frame")},
                         {"media/from.png", "media/to.png"})
        self.cli("prompt", "main", "--file", "brief.txt", "--task", task, fails=True)
        self.edit(True)
        blocked = self.cli("handoff", "alt")
        self.assertEqual((blocked["bbStatus"], blocked["bbShots"]), ("needs_review", []))
        self.edit(False)
        updated = self.cli("handoff", "alt")
        self.assertEqual(updated["bbShots"][0]["en"], "Pause a moment.")
        self.assertEqual(updated["bbShots"][0]["lastFrame"], "to.png")
        self.plan(task, script="Changed shot")
        self.assertEqual(self.cli("handoff", "alt")["bbStatus"], "needs_review")
        state = self.app.api("state")
        state["references"][0]["scriptVariants"][0]["match"]["selectedCharacter"] = "New cast"
        self.save(state)
        self.assertEqual(self.cli("handoff", "alt")["bbStatus"], "needs_script")

    def make_delivery_pair(self):
        ff = self.app.env.get("FFMPEG_BINARY")
        if not ff:
            self.skipTest("Set FFMPEG_BINARY for delivery integration tests")
        for label, color in (("raw", "gray"), ("final", "white")):
            subprocess.run([ff, "-v", "error", "-nostdin", "-f", "lavfi", "-i",
                            f"color={color}:s=180x320:r=24:d=1", "-c:v", "libx264",
                            "-preset", "ultrafast", label + ".mp4"], cwd=self.app.root, check=True, timeout=20)

    def test_delivery_preserves_other_shots_and_note_keys(self):
        self.frame_fixture()
        self.make_delivery_pair()
        before = self.cli("handoff", "alt")["approvedFrames"]
        raw = self.cli("raw", "raw.mp4", "--title", "Actor", "--task", "task-one", "--slot", "S01",
                       script="deliver.py")
        current = self.cli("handoff", "alt")
        self.assertGreater(current["taskUpdatedAt"], 99)
        self.assertEqual(current["approvedFrames"]["S02"], before["S02"])
        state = self.app.api("state")
        ref = state["references"][0]["scriptVariants"][0]
        note = dict(frameRequest=dict(key=before["S02"]["key"]), done=False)
        ref["frameNotes"] = [note]
        self.save(state)
        self.cli("final", "final.mp4", "--title", "Final", "--task", "task-one", "--clip", raw["id"],
                 "--end-sec", "0.25", script="deliver.py")
        final = self.cli("handoff", "alt")
        self.assertGreater(final["taskUpdatedAt"], current["taskUpdatedAt"])
        self.assertNotIn("S02", final["approvedFrames"])
        state = self.app.api("state")
        ref = state["references"][0]["scriptVariants"][0]
        self.assertEqual(ref["frameNotes"], [note])
        binding = dict(taskId="task-one", updatedAt=final["taskUpdatedAt"], sourceAt=99)
        self.assertEqual(ref["match"]["frameReviewBinding"], binding)
        ref["frameNotes"][0]["done"] = True
        self.save(state)
        self.assertEqual(self.cli("handoff", "alt")["approvedFrames"]["S02"], before["S02"])
        for change in (dict(taskId="other"), dict(updatedAt=current["taskUpdatedAt"]), dict(sourceAt=0)):
            state = self.app.api("state")
            ref = state["references"][0]["scriptVariants"][0]
            ref["match"]["frameReviewBinding"] = {**binding, **change}
            self.save(state)
            self.assertEqual(self.cli("handoff", "alt")["approvedFrames"], {})

    def test_delivery_preserves_bound_edit(self):
        task = self.bound_task()
        self.edit(False)
        self.make_delivery_pair()
        raw = self.cli("raw", "raw.mp4", "--title", "Actor", "--task", task, "--slot", "S01",
                       script="deliver.py")
        state = self.app.api("state")
        clip = state["roles"][0]["clips"][0]
        self.assertEqual(clip["prompt"], "Pause a moment.")
        clip.update(rawReview="retake", approved=False)
        self.save(state)
        self.assertEqual(self.cli("brief", task)["candidates"][0]["rawReview"], "retake")
        current = self.cli("handoff", "alt")
        self.assertEqual(current["bbStatus"], "ready")
        self.assertEqual(current["clips"][0]["rawReview"], "retake")
        final = ("final", "final.mp4", "--title", "Test", "--task", task, "--clip", raw["id"],
                 "--end-sec", "0.25")
        state = self.app.api("state")
        self.cli(*final, script="deliver.py", fails=True)
        self.assertEqual(state, self.app.api("state"))
        state["roles"][0]["clips"][0].update(rawReview="usable", approved=True)
        self.save(state)
        self.cli(*final, script="deliver.py")
        current = self.cli("handoff", "alt")
        self.assertEqual(current["taskUpdatedAt"], current["taskBoundAt"])
        self.assertEqual(current["bbShots"][0]["en"], "Pause a moment.")
        self.assertEqual(current["clips"][0]["id"], raw["id"])
        self.assertFalse(self.cli("handoff", "main")["clips"])


if __name__ == "__main__":
    unittest.main()
