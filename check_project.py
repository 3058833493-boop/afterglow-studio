"""Read-only validation of this installation's project and media links."""
import argparse
import json
import math
import sys
from collections import Counter
from pathlib import Path

from production_task import STORE, WORKSPACE, checked, validate_filename, reference_entries
from review_receipt import LEDGER, frame_owners, is_pending


def check(decode=False):
    if not checked(STORE).is_file():
        raise ValueError("未找到独立工作区，请先启动当前工作台")
    checked(LEDGER)
    state = json.loads(STORE.read_text(encoding="utf-8"))
    ledger = json.loads(LEDGER.read_text(encoding="utf-8")) if LEDGER.exists() else {}
    if not isinstance(ledger, dict):
        raise ValueError("签收文件格式异常")
    issues, files, videos = [], set(), {}
    pending = Counter()

    def index(rows, label):
        result = {}
        for row in rows:
            key = row.get("id")
            if not key or key in result:
                issues.append(f"{label} ID 缺失或重复 {key}")
                continue
            result[key] = row
        return result

    def asset(name, folder="media", meta=None):
        if not name:
            if meta is not None:
                issues.append("视频文件名为空")
            return
        try:
            validate_filename(name)
        except ValueError:
            issues.append("无效文件名 " + str(name))
            return
        path = WORKSPACE / folder / name
        if not checked(path).is_file() or not path.stat().st_size:
            issues.append(f"缺少文件或文件不安全 {folder}/{name}")
            return
        files.add(path)
        if meta is not None:
            if not all(isinstance(meta.get(key), (int, float)) and math.isfinite(meta[key])
                       and meta[key] > 0 for key in ("w", "h", "fps", "frames", "duration")):
                raise ValueError("视频规格缺失或无效 " + name)
            if meta.get("gaps"):
                issues.append("存在帧间隔异常 " + name)
            if abs(meta["frames"] / meta["fps"] - meta["duration"]) > 1 / meta["fps"]:
                issues.append("时长与帧数不符 " + name)
            videos[path] = meta

    def layers(settings):
        for key in ("track", "logoFile", "endIcon", "referenceFile"):
            asset(settings.get(key))
        for portrait in settings.get("portraits", []):
            asset(portrait)

    roles = index(state["roles"], "项目")
    exports = index(state["exports"], "成片")
    references = index(list(reference_entries(state)), "参考")
    clips = {}
    for role_id, role in roles.items():
        asset(role.get("ref") or role.get("portrait"))
        asset(role.get("refAd"))
        layers(role.get("post") or {})
        for history in role.get("history", []):
            layers(history.get("post") or {})
        for clip_id, clip in index(role.get("clips", []), "原片").items():
            clips[role_id, clip_id] = clip
            asset(clip["file"], meta=clip["meta"])
            asset(clip.get("ref"))
            asset(clip["meta"].get("strip"))
        if role.get("clip") and (role_id, role["clip"]) not in clips:
            issues.append("当前原片不存在 " + role_id)
        for note in role.get("notes", []):
            layers(note.get("settings") or {})
            if is_pending(role, note, ledger):
                pending[note.get("stage", "raw" if note.get("dept") == "visual" else "post")] += 1
            if note.get("shot") and (role_id, note["shot"]) not in clips:
                issues.append("意见指向未知原片 " + note["id"])
            if note.get("stage") == "final":
                film = exports.get(note.get("output"), {})
                actual = (film.get("role"), film.get("file"), film.get("clip"))
                if actual != (role_id, note.get("file"), note.get("shot")):
                    issues.append("成片意见与导出不匹配 " + note["id"])
        for fid, reference in role.get("referenceByExport", {}).items():
            if exports.get(fid, {}).get("role") != role_id:
                issues.append("参考片所绑定的成片无效 " + fid)
            asset(reference)

    for owner in frame_owners(state):
        for note in owner["notes"]:
            if is_pending(owner, note, ledger):
                pending["frame"] += 1

    for film in exports.values():
        name, meta = film["file"], film["meta"]
        settings = film.get("settings") or {}
        asset(name, "out", meta=meta)
        layers(settings)
        clip = clips.get((film.get("role"), film.get("clip")))
        if not clip:
            issues.append("导出缺少对应原片 " + name)
            continue
        source = clip["meta"]
        # Frame ranges are half-open. An overlaid ending adds zero frames.
        segment = settings.get("sourceRangeFrames", [0, source["frames"]])
        if not (isinstance(segment, list) and len(segment) == 2 and
                all(type(n) is int for n in segment) and 0 <= segment[0] < segment[1] <= source["frames"]):
            issues.append("原片截取范围无效 " + name)
            continue
        runs = 2 if settings.get("secondCrop") else 1
        expected = (segment[1] - segment[0]) * runs + film.get("tail", 0)
        width = source["w"] + settings.get("edgePadRight", 0)
        height = source["h"] + settings.get("edgePadBottom", 0)
        if (meta["w"], meta["h"], meta["frames"]) != (width, height, expected) or abs(meta["fps"] - source["fps"]) > .001:
            issues.append("导出规格不匹配 " + name)
        if settings.get("copy"):
            last = -1
            for page in settings.get("copyPages", []):
                frame = page.get("frame")
                if frame is None and isinstance(page.get("at"), (int, float)):
                    frame = round(page["at"] * meta["fps"])
                if type(frame) is not int or not last < frame < meta["frames"] or not (page.get("lines") or "").strip():
                    issues.append("字幕内容或时间无效 " + name)
                    break
                last = frame
        end = settings.get("endRange")
        if end is not None and not (isinstance(end, list) and len(end) == 2 and
                                    0 <= end[0] < end[1] <= meta["duration"] + .001):
            issues.append("片尾时间范围无效 " + name)
    for ref in references.values():
        meta = ref.get("meta") or {}
        # Locally imported references start with browser metadata, without an FPS/frames probe.
        asset(ref.get("video"), meta=meta if {"w", "h", "fps", "duration", "frames"} <= meta.keys() else None)
        for image in (ref.get("match") or {}).get("referenceImages", []):
            asset(image.get("file"))
        for task in ref.get("productionTasks", []):
            for slot in task.get("slots", []):
                if slot.get("kind") == "video":
                    asset(slot.get("firstFrame"))
                    asset(slot.get("lastFrame"))
            if task.get("refId") != ref["id"] or any(fid not in exports for fid in task.get("filmIds", [])):
                issues.append("任务关联异常 " + task["id"])

    print(f"rev {state.get('rev', 0)} · 项目 {len(roles)} · 原片 {len(clips)} · 成片 {len(exports)} · 参考 {len(references)} · 文件 {len(files)}")
    print("待发意见", dict(pending))
    if decode:
        import studio
        if not studio.FF:
            raise ValueError("缺少 FFmpeg，无法进行解码复检")
        for path, meta in videos.items():
            actual = studio.probe(path)
            print(path.name, actual["w"], actual["h"], actual["fps"], actual["frames"], "gaps", actual["gaps"])
            if (any(actual[k] != meta[k] for k in ("w", "h", "frames")) or
                    abs(actual["fps"] - meta["fps"]) > .001 or actual["gaps"]):
                issues.append("帧或时间戳异常 " + path.name)
    if issues:
        raise ValueError("\n".join(issues))
    print("核验通过" + ("，已解码视频" if decode else "，未解码视频"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--video", action="store_true", help="使用 FFmpeg 复检帧和时间戳")
    try:
        check(parser.parse_args().video)
    except (OSError, ValueError, TypeError, KeyError, AttributeError, OverflowError) as error:
        sys.exit(f"核验失败 · {error}")
