"""Production handoff. list, handoff, show, brief and export never modify Studio.

start, apply and link save one task. prompt updates one bilingual reference. No command
starts a generation, changes a review decision or acknowledges review notes.
"""
import argparse
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import sys
import time
import uuid


APP = Path(__file__).resolve().parent
WORKSPACE = APP / "workspace"
STORE = WORKSPACE / "data/studio.json"
INSTANCE = WORKSPACE / "data/instance-id"
FRAME_FIELDS = ("firstFrame", "lastFrame")
FRAME_EXTENSIONS = (".png", ".jpg", ".jpeg", ".webp")
FRAME_REVIEW_NOTICE = (
    "纯复用已有原片无需审帧。多镜先询问作者是否分窗口，并给出每个窗口可独立使用的完整提示词。"
    "每次用 BB 新生成或重试，先生成各镜首尾帧，交作者确认。未确认不得生成视频。")
LOCAL_PATH = re.compile(
    r"(?i)(?:file://|(?<![a-z])[a-z]:[\\/]|\\\\|~[\\/]|/(?:Users|home|Volumes|private|tmp)/"
    r"|(?:^|[\s:：=(（'\u0022`])/(?!/)[\w.-]+/|(?:^|[\s/\\])\.\.[/\\])"
)


def clean(value):
    """Reject host-specific paths rather than silently changing task text."""
    if isinstance(value, dict):
        return {clean(k): clean(v) for k, v in value.items() if k != "gptPrompt"}
    if isinstance(value, list):
        return [clean(item) for item in value]
    if isinstance(value, str) and LOCAL_PATH.search(value):
        raise ValueError("任务含本机或越级路径，请先改为项目相对路径")
    return value


def checked(path):
    """Resolve data only inside the current workspace. Reject linked inputs."""
    path.relative_to(WORKSPACE)
    if path.resolve() != path or path.is_symlink():
        raise ValueError("工作区文件不能使用链接")
    if path.exists() and (not path.is_file() or path.stat().st_nlink != 1):
        raise ValueError("请使用工作区内独立的常规文件")
    return path


def validate_filename(name):
    if (not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.-]{0,159}", name)
            or name.endswith(".") or re.fullmatch(r"CON|PRN|AUX|NUL|(?:COM|LPT)[1-9]", name.split(".")[0], re.I)):
        raise ValueError("素材必须使用工作台支持的单个文件名")


def asset(directory, name, digest):
    if not name:
        return {"path": None, "state": "unassigned"}
    validate_filename(name)
    path = checked(WORKSPACE / directory / name)
    result = {"path": path.relative_to(WORKSPACE).as_posix(), "state": "missing"}
    if not path.is_file():
        return result
    before = path.stat()
    result["bytes"] = before.st_size
    if not before.st_size:
        result["state"] = "empty"
        return result
    if digest:
        h = hashlib.sha256()
        with path.open("rb") as stream:
            for block in iter(lambda: stream.read(1024 * 1024), b""):
                h.update(block)
        after = path.stat()
        if (after.st_size, after.st_mtime_ns, after.st_ino) != (before.st_size, before.st_mtime_ns, before.st_ino):
            raise ValueError("素材在读取时发生变化，请在写入结束后重试")
        result["sha256"] = h.hexdigest()
    result["state"] = "present"
    return result


def inventory(db, ref, task, digest=False):
    if task.get("refId", ref["id"]) != ref["id"]:
        raise ValueError("任务与所属参考 ID 不一致")
    files = []

    def add(source, name, directory="media", **links):
        row = dict(source=source, **links, **asset(directory, name, digest))
        files.append(row)
        return row["state"] == "present"

    if ref.get("video"):
        add("reference", ref["video"], refId=ref["id"])
    ids = set()
    ready = 0
    for slot in task.get("slots", []):
        sid = slot["id"]
        if not sid or sid in ids or slot["kind"] not in ("video", "audio"):
            raise ValueError("镜号重复、为空或素材类型无效")
        ids.add(sid)
        for frame in FRAME_FIELDS:
            if slot.get(frame):
                add(frame, slot[frame], slotId=sid)
        if add(slot["kind"], slot.get("file"), slotId=sid):
            ready += 1
    films = {e["id"]: e for e in db.get("exports", [])}
    for fid in dict.fromkeys(task.get("filmIds", [])):
        film = films.get(fid, {})
        add("export", film.get("file"), "out", exportId=fid, roleId=film.get("role"),
            clipId=film.get("clip"), decision=film.get("decision") or None)

    linked = [row for row in files if row["source"] == "export"]
    if linked and all(row["state"] == "present" for row in linked):
        status = "linked_exports"
    elif linked:
        status = "missing_exports"
    elif not (task.get("script") or "").strip():
        status = "needs_script"
    elif not ids or not any(s.get("kind") == "video" for s in task.get("slots", [])):
        status = "needs_shot_list"
    elif ready < len(ids):
        status = "needs_assets"
    else:
        status = "ready_to_edit"
    return clean({
        "schema": "studio-task/1", "taskId": task["id"], "refId": ref["id"],
        "status": status, "slotCount": len(ids), "slotsPresent": ready,
        "pathBase": "workspace", "check": "size+sha256" if digest else "size",
        "allFilesPresent": bool(files) and all(x["state"] == "present" for x in files),
        "files": files,
    })


def frame_names(shot):
    frames = {}
    for key in FRAME_FIELDS:
        value = shot.get(key)
        try:
            validate_filename(value)
        except ValueError:
            value = ""
        frames[key] = value if value.lower().endswith(FRAME_EXTENSIONS) else ""
    return frames


def bb_draft_context(draft, slots=()):
    """Return editable text, never a submission or a substitute for a version check."""
    if not isinstance(draft, dict):
        return None
    key, shots = draft.get("key"), draft.get("shots")
    if (not isinstance(key, str) or not key.strip() or LOCAL_PATH.search(key)
            or not isinstance(shots, list) or not 1 <= len(shots) <= 60):
        return None
    frames = {s["id"]: frame_names(s) for s in slots if s.get("kind") == "video"}
    output = []
    seen = set()
    for shot in shots:
        if not isinstance(shot, dict):
            return None
        row = fields(shot, "id name seconds model en zh")
        sid = row.get("id")
        if not isinstance(sid, str) or not sid.strip() or sid in seen:
            return None
        seen.add(sid)
        for name in ("name", "model", "en", "zh"):
            value = row.get(name)
            row[name] = value if isinstance(value, str) else ""
        for name, value in frame_names(shot).items():
            row[name] = frames.get(sid, {}).get(name) or value
        en = row["en"]
        row["needsEnglish"] = bool(shot.get("needsEnglish") or not re.search(r"[A-Za-z]", en)
                                   or re.search(r"[\u3400-\u9fff\r\n]|https?://|(?:^|\s)(?:workspace/)?media/|</?BB_PROMPT>", en, re.I))
        output.append(row)
    return {"key": key, "shots": output}


def reference_context(ref, task=None):
    """Project only creative context. A candidate is never an assignment."""
    info = fields(ref, "id title competitor category video url audience hook copy structure takeaway")
    info["notes"] = "\n".join(line for line in (ref.get("notes") or "").splitlines()
                              if not LOCAL_PATH.search(line))
    match = ref.get("match") or {}
    info["match"] = fields(match, "character selectedCharacter hotTag direction persona script "
                                  "remakePrompt remakeFor remakeTaskId remakeTaskUpdatedAt")
    info["match"]["remakeRevision"] = prompt_revision(match)
    saved = match.get("bbDraft")
    slots = ()
    if (task and isinstance(saved, dict) and task.get("refId") == ref["id"] and not task.get("archived")
            and task.get("id") and task["id"] == match.get("remakeTaskId")
            and task.get("updatedAt") and task["updatedAt"] == match.get("remakeTaskUpdatedAt")):
        cast = chosen_role(match) or (match.get("character") or "").strip()
        _, key = bb_key(ref["id"], cast, prompt_revision(match), remake_body(match), task["id"], task["updatedAt"])
        if key == saved.get("key"):
            slots = task.get("slots", [])
    draft = bb_draft_context(saved, slots)
    if draft:
        info["match"]["bbDraft"] = draft
        info["match"]["bbDraftNotice"] = (
            "先核对 bbDraft.key 与当前参考、人选、脚本版本和任务时间戳。中文仅供审核。"
            "needsEnglish 为真时暂停提交。仅在版本一致、英文已核对且首尾帧获确认后，向 BB 提交该镜 en。"
            + FRAME_REVIEW_NOTICE)
    return info


def fields(obj, keys):
    return {k: obj[k] for k in keys.split() if k in obj
            and isinstance(obj[k], (str, int, float)) and not LOCAL_PATH.search(str(obj[k]))}


def reference_entries(db):
    """Yield editable records, including shared-video scripts and historical sources."""
    for ref in db.get("references", []):
        yield ref
        yield from ref.get("scriptVariants", [])
        yield from ref.get("sourceHistory", [])


def prompt_revision(match):
    if not (match.get("remakePrompt") or "").strip():
        return 0
    version = match.get("remakeRevision")
    return version if type(version) is int and version > 0 else 1


def chosen_role(match):
    # Keep a user-supplied group/cast intact, including slash-separated names.
    return clean((match.get("selectedCharacter") or "").strip())


def same_role(left, right):
    return (left or "").strip().casefold() == (right or "").strip().casefold()


def proposal_role(db, ref):
    match = ref.get("match") or {}
    selected = chosen_role(match)
    if selected:
        return selected
    # Legacy suggestions for references without an explicit casting choice.
    info = reference_context(ref)
    title = re.sub(r"^\s*\d+\s*[｜|·]\s*", "", info.get("title", "")).strip()
    names = [r["name"] for r in db.get("roles", []) if r.get("name") and
             title.casefold().startswith(r["name"].split(" (")[0].casefold() + " ")]
    if len(names) == 1:
        return names[0]
    return re.split(r"[/（(]| - ", info["match"].get("character", ""), 1)[0].strip()


def start(url, db, ref_id):
    refs = [r for r in reference_entries(db) if r["id"] == ref_id]
    if len(refs) != 1:
        raise ValueError("参考 ID 不存在或不唯一")
    ref = refs[0]
    role = proposal_role(db, ref)
    films = db.get("exports", [])
    film_ids = {e["id"] for e in films}
    delivered = {x.get("taskId") for e in films for x in (e, e.get("settings") or {})}
    pending = [t for t in ref.get("productionTasks", [])
               if not t.get("archived") and t["id"] not in delivered
               and (not role or same_role(t.get("role"), role))
               and film_ids.isdisjoint(t.get("filmIds", []))]
    if pending:
        task = max(pending, key=lambda t: t.get("updatedAt", 0))
        if task.get("refId") != ref_id:
            raise ValueError("未交付任务与参考 ID 不一致")
        return save(url, db, task, {})

    info = reference_context(ref)
    match = info["match"]
    title = re.sub(r"^\s*\d+\s*[｜|·]\s*", "", info.get("title", "")).strip() or ref_id
    direction = "\n".join(filter(None, (match.get("direction"), info.get("hook"))))
    task = clean(dict(id="task-" + uuid.uuid4().hex[:12], refId=ref_id, title=title, role=role,
                      brief=direction, casting="", script="", edit="", slots=[], suggestions=[], filmIds=[]))
    return save(url, db, task, {}, create_in=ref)


def brief(db, ref, task, manifest):
    info = reference_context(ref, task)
    task = {"suggestions": [], **task}
    used = {(e.get("role"), e.get("clip")) for e in db.get("exports", [])
            if (e.get("referenceId") or (e.get("settings") or {}).get("referenceId")) == ref["id"]}
    files = {s.get("file") for s in task.get("slots", []) if s.get("file")}
    names = {task.get("role"), chosen_role(info["match"]) or info["match"].get("character")}
    candidates = []
    for role in db.get("roles", []):
        for clip in role.get("clips", []):
            same_ref = clip.get("referenceId") == ref["id"] or (role["id"], clip["id"]) in used
            if not (same_ref or clip.get("file") in files or role.get("name") in names):
                continue
            row = fields(clip, "id file label ref model approved rawReview")
            if row.get("file"):
                candidates.append(dict(row, roleId=role["id"], characterId=role.get("characterId"),
                                       role=role["name"], sameRef=same_ref,
                                       meta=fields(clip.get("meta") or {}, "w h fps frames duration"),
                                       **asset("media", row["file"], False)))
    return clean(dict(task=task, reference=info, candidates=candidates, manifest=manifest))


def plan_changes(task, plan):
    if not isinstance(plan, dict) or plan.get("id") != task["id"] or plan.get("refId") != task["refId"]:
        raise ValueError("方案中的 id、refId 必须对应同一任务和参考")
    if type(plan.get("updatedAt")) is not int or plan["updatedAt"] != task.get("updatedAt"):
        raise ValueError("任务已变更或缺少 updatedAt。重新读取 brief 后合并修改")

    def text(value, limit=20000):
        if not isinstance(value, str) or len(value) > limit:
            raise ValueError(f"方案字段必须为不超过 {limit} 字符的文本")
        return clean(value.strip())

    changes = {k: text(plan[k]) for k in ("role", "casting", "script", "edit") if k in plan}
    if not changes.get("role", task.get("role")) or not changes.get("script"):
        raise ValueError("请补全选角和分镜脚本")
    slots = plan.get("slots")
    if not isinstance(slots, list) or not 1 <= len(slots) <= 60:
        raise ValueError("需要 1–60 条镜头或音轨")
    previous = {(s["id"], s["kind"]): s for s in task.get("slots", [])}
    ids = set()
    changes["slots"] = []
    for slot in slots:
        sid, kind = text(slot["id"], 20), slot["kind"]
        if (not re.fullmatch(r"[A-Za-z0-9_-]+", sid) or sid.lower() in ids
                or kind not in ("video", "audio")):
            raise ValueError("镜号必须唯一且仅含英文、数字、下划线或短横线，类型为 video 或 audio")
        ids.add(sid.lower())
        old = previous.get((sid, kind), {})
        video = kind == "video"
        default = task["id"] + "-" + sid + (".mp4" if video else ".wav")
        file = text(slot.get("file", ""), 160) or old.get("file") or default
        frames = {key: text(slot.get(key, old.get(key, "")), 160) for key in FRAME_FIELDS}
        suffixes = (".mp4", ".mov", ".m4v", ".webm") if video else (".mp3", ".aac", ".wav", ".m4a", ".flac", ".ogg")
        if not file.lower().endswith(suffixes):
            raise ValueError(f"{sid} 的素材扩展名与类型不符")
        asset("media", file, False)
        for frame in frames.values():
            if frame and (not video or not frame.lower().endswith(FRAME_EXTENSIONS)):
                raise ValueError(f"{sid} 的首尾帧仅支持视频镜头的图片文件名")
            asset("media", frame, False)
        seconds = slot.get("seconds", old.get("seconds", ""))
        if seconds not in ("", None):
            seconds = float(seconds)
            if not 0 < seconds <= 600:
                raise ValueError(f"{sid} 时长应大于 0 且不超过 600 秒")
        row = dict(old, id=sid, kind=kind, file=file, seconds=seconds or "")
        if video:
            row.update(frames)
        for key in ("name", "model", "prompt"):
            row[key] = text(slot.get(key, old.get(key, "")), 20000 if key == "prompt" else 180)
        if video:
            keep = row["prompt"] == (old.get("prompt") or "").strip()
            zh = text(slot.get("promptZh", old.get("promptZh", "") if keep else ""))
            if zh and (not re.search(r"[一-鿿]", zh) or re.search(r"[\r\n]", zh)):
                raise ValueError(f"{sid} 的 promptZh 应为一整段中文审核稿")
            if zh and row["prompt"] and (not re.search(r"[A-Za-z]", row["prompt"])
                                         or re.search(r"[一-鿿\r\n]", row["prompt"])):
                raise ValueError(f"{sid} 的 prompt 应为一整段英文纯画面词")
            if zh or "promptZh" in old or "promptZh" in slot:
                row["promptZh"] = zh
        row["name"] = row["name"] or sid
        changes["slots"].append(row)
    if not any(s["kind"] == "video" for s in changes["slots"]):
        raise ValueError("至少需要一条视频镜头")
    return changes


def link_changes(db, pairs, task, fid):
    films = [e for e in db.get("exports", []) if e["id"] == fid]
    if len(films) != 1:
        raise ValueError("成片 ID 不存在或不唯一")
    film = films[0]
    records = [film, film.get("settings") or {}]
    owners = {x["taskId"] for x in records if x.get("taskId")}
    owners.update(t["id"] for _, t in pairs if fid in t.get("filmIds", []))
    refs = {x["referenceId"] for x in records if x.get("referenceId")}
    if (not (owners or refs) or owners - {task["id"]} or refs - {task["refId"]}):
        raise ValueError("成片缺少来源或归属冲突，请核对 taskId 和 referenceId")
    ids = task.get("filmIds", [])
    return {} if fid in ids else {"filmIds": ids + [fid]}


def prompt_binding(db, ref, task_id, match=None):
    pairs = [(r, t) for r in reference_entries(db) for t in r.get("productionTasks", [])
             if t.get("id") == task_id]
    if not task_id or len(pairs) != 1 or pairs[0][0] is not ref:
        raise ValueError("任务 ID 不唯一或不属于这条翻拍稿")
    task = pairs[0][1]
    stamp = task.get("updatedAt")
    if (task.get("refId") != ref["id"] or task.get("archived")
            or not (task.get("script") or "").strip() or type(stamp) is not int or stamp <= 0):
        raise ValueError("请先确认同一参考下的有效任务、完整脚本和版本时间")
    if match is None:
        match = ref.get("match") or {}
    cast = chosen_role(match) or (match.get("character") or "").strip()
    if not cast or not (same_role(cast, task.get("role")) or
                        same_role(re.split(r"[（(]", cast, 1)[0], task.get("role"))):
        raise ValueError("任务人选与当前参考不一致，请先确认人选再绑定")
    return task_id, stamp


def remake_body(match):
    raw = (match.get("remakePrompt") or "").strip()
    return "\n\n".join(p.strip() for p in re.split(r"\r?\n[ \t]*\r?\n+", raw))


def source_key(body):
    """Mirror ref-bb.js sourceKey, including non-BMP characters."""
    stamp = 2166136261
    for c in body:
        stamp = ((stamp ^ ord(c)) * 16777619) & 0xffffffff
    return f"{stamp:x}"


def bb_key(ref_id, cast, version, body, task_id, updated_at):
    tag = source_key(body)
    return tag, json.dumps([ref_id, cast, version, tag, task_id, updated_at],
                           ensure_ascii=False, separators=(",", ":"))


def frame_source_at(match, task):
    """Only pure file deliveries preserve the current frame-review clock."""
    updated = task.get("updatedAt", 0)
    binding = match.get("frameReviewBinding")
    if (isinstance(binding, dict) and binding.get("taskId") == task["id"]
            and type(binding.get("updatedAt")) is int and binding["updatedAt"] == updated
            and type(binding.get("sourceAt")) is int and 0 < binding["sourceAt"] <= min(updated, 2**53 - 1)):
        return binding["sourceAt"]
    return updated


def approved_frames(ref, task, result):
    """Rebuild the browser's current take keys and verify both files, read-only."""
    reviews = ref.get("frameReviews")
    notes = ref.get("frameNotes", [])
    if not isinstance(reviews, dict) or not reviews or not isinstance(notes, list):
        return {}
    pending = {n["frameRequest"]["key"] for n in notes if isinstance(n, dict) and not n.get("done")
               and isinstance(n.get("frameRequest"), dict) and isinstance(n["frameRequest"].get("key"), str)}
    take = re.search(r"\bV\d+\b", task.get("title") or "", re.I | re.ASCII)
    version = take[0].upper() if take else "V" + str(result["version"])
    source_at = frame_source_at(ref.get("match") or {}, task)
    prompts = {s["id"]: s["en"].strip() for s in result["bbShots"]}
    approved = {}
    slots = task.get("slots", [])
    if len({s["id"] for s in slots}) != len(slots):
        return {}
    for slot in slots:
        sid, frames = slot["id"], frame_names(slot)
        if slot["kind"] != "video" or not all(frames.values()) or frames != result["shotFrames"].get(sid):
            continue
        # Preserve frame-review.js property order for JSON.stringify. Neither an
        # archived take nor a BB draft can supply a missing task frame.
        link = dict(refId=ref["id"], taskId=task["id"], taskUpdatedAt=source_at, shotId=sid,
                    **frames, scriptVersion=result["version"], stamp=result["stamp"], cast=result["cast"],
                    en=prompts.get(sid, ""))
        digest = source_key(json.dumps(link, ensure_ascii=False, separators=(",", ":")))
        key = f"{task['id']}-{sid}-{digest}"
        row = reviews.get(key)
        if (key in pending or not isinstance(row, dict) or row.get("key") != key
                or row.get("version") != version or type(row.get("approvedAt")) is not int
                or row["approvedAt"] <= 0 or any(type(row.get(k)) is not type(v) or row[k] != v
                                                for k, v in link.items())):
            continue
        try:
            for which in ("first", "last"):
                expected = row.get(which + "Hash")
                if (not isinstance(expected, str) or not re.fullmatch("[0-9a-f]{64}", expected)
                        or asset("media", frames[which + "Frame"], True).get("sha256") != expected):
                    break
            else:
                approved[sid] = fields(row, "key approvedAt version firstFrame lastFrame firstHash lastHash")
        except (OSError, ValueError):
            # Missing, linked or changing files require a fresh review.
            continue
    return approved


def linked_clips(db, ref_id, videos):
    """A shared source video, a character name or a similar filename is not a link."""
    used = set()
    for film in db.get("exports", []):
        refs = {x["referenceId"] for x in (film, film.get("settings") or {}) if x.get("referenceId")}
        if refs == {ref_id} and film.get("role") and film.get("clip"):
            used.add((film["role"], film["clip"]))
    files = {}
    for shot in videos:
        if shot.get("file"):
            files.setdefault(shot["file"], []).append(shot["id"])
    rows = []
    for role in db.get("roles", []):
        for clip in role.get("clips", []):
            if (clip.get("referenceId") != ref_id and (role["id"], clip["id"]) not in used
                    and clip.get("file") not in files):
                continue
            row = fields(clip, "id file label model approved rawReview")
            row.update(roleId=role["id"], characterId=role.get("characterId"), role=role.get("name", ""),
                       slotIds=files.get(clip.get("file"), []),
                       meta=fields(clip.get("meta") or {}, "w h fps frames duration"),
                       **asset("media", row.get("file"), False))
            rows.append(row)
    # A bound take can be on disk before it has been registered in the raw library.
    for filename in sorted(files.keys() - {row.get("file") for row in rows}):
        item = asset("media", filename, False)
        if item["state"] == "present":
            rows.append(dict(file=filename, slotIds=files[filename], registered=False, **item))
    return rows


def handoff(db, ref_id):
    """Read a single current brief. Never look up or create a task by recency."""
    refs = [r for r in reference_entries(db) if r["id"] == ref_id]
    if len(refs) != 1:
        raise ValueError("参考 ID 不存在或不唯一")
    ref = refs[0]
    m = ref.get("match") or {}
    original = (m.get("character") or "").strip()
    cast = chosen_role(m) or original
    author = original if m.get("remakeFor") is None else m["remakeFor"].strip()
    body = remake_body(m)
    version = prompt_revision(m)
    task_id, bound_at = m.get("remakeTaskId") or "", m.get("remakeTaskUpdatedAt") or 0
    stamp, key = bb_key(ref_id, cast, version, body, task_id, bound_at)
    # Do not copy archive text, old scripts or unverified bbDraft into the response.
    info = reference_context(dict(ref, match={}))
    info["match"] = fields(m, "character selectedCharacter")
    info["match"]["remakeRevision"] = version
    result = dict(refId=ref_id, cast=cast, version=version, stamp=stamp, reference=info,
                  taskId=task_id, taskBoundAt=bound_at, taskUpdatedAt=0,
                  bbShots=[], missingShotIds=[], shotFrames={}, approvedFrames={}, frameReviewRequired=True,
                  frameReviewScope="bb_new_or_retry_only", frameReviewNotice=FRAME_REVIEW_NOTICE)
    videos = []

    def finish(status, reason):
        return clean(dict(result, clips=linked_clips(db, ref_id, videos), bbStatus=status, reason=reason))

    if not body or cast != author:
        return finish("needs_script", "尚无当前人选的翻拍稿，请先写稿。")
    if task_id:
        try:
            _, actual = prompt_binding(db, ref, task_id)
        except ValueError:
            return finish("needs_review", "绑定任务不存在、已归档或与当前参考和人选不一致。")
        result["taskUpdatedAt"] = actual
        if type(bound_at) is not int or bound_at != actual:
            return finish("needs_review", "任务已更新，请先同步本版翻拍稿。")
        task = next(t for t in ref["productionTasks"] if t["id"] == task_id)
        videos = [s for s in task.get("slots", []) if s.get("kind") == "video"]
        # Preserve registered frame filenames even when a take still needs its prompt.
        result["shotFrames"] = {s["id"]: frame_names(s) for s in videos
                                if any(s.get(name) for name in FRAME_FIELDS)}
    elif bound_at:
        return finish("needs_review", "缺少对应的任务 ID，请先核对绑定。")
    info["match"].update(remakePrompt=body, remakeFor=cast)
    saved = m.get("bbDraft")
    shots = []
    if isinstance(saved, dict) and saved.get("key") == key:
        draft = bb_draft_context(saved, videos)
        if not draft:
            return finish("needs_review", "本稿的 BB 原片词结构异常，请核对。")
        shots = draft["shots"]
        if task_id and not {s["id"] for s in shots}.issubset({s["id"] for s in videos}):
            return finish("needs_review", "本稿的镜号与绑定任务不一致，请核对。")
    # A saved edit wins for its exact shot. Never fall back to an earlier English
    # take when the Chinese edit is still awaiting confirmation.
    edited = {s["id"] for s in shots}
    missing = []
    for slot in videos:
        if slot["id"] in edited:
            continue
        if not (slot.get("prompt") or slot.get("promptZh") or slot.get("needsEnglish")):
            missing.append(slot["id"])
            continue
        row = fields(slot, "id name seconds firstFrame lastFrame model needsEnglish")
        row.update(en=slot.get("prompt"), zh=slot.get("promptZh"))
        draft = bb_draft_context(dict(key=key, shots=[row]))
        if not draft:
            return finish("needs_review", "请核对任务镜号和原片词。")
        shots.extend(draft["shots"])
    if any(s["needsEnglish"] for s in shots):
        return finish("needs_review", "英文原片词缺失、未同步或含不适合发送的内容，请先核对。")
    if saved and not shots:
        try:
            previous = json.loads(saved["key"])
        except (KeyError, TypeError, ValueError):
            previous = None
        if not isinstance(previous, list) or len(previous) != 6 or previous[:2] == [ref_id, cast]:
            return finish("needs_review", "此前修改的 BB 原片词与本版不一致，请先核对。")
    if videos:
        order = {s["id"]: i for i, s in enumerate(videos)}
        shots.sort(key=lambda s: order[s["id"]])
    result.update(bbShots=shots, missingShotIds=missing)
    result["shotFrames"].update({s["id"]: frame_names(s) for s in shots
                                 if any(s.get(name) for name in FRAME_FIELDS)})
    if task_id and not any(ref is past for r in db.get("references", []) for past in r.get("sourceHistory", [])):
        result["approvedFrames"] = approved_frames(ref, task, result)
    if not shots or missing:
        return finish("derive_if_missing", "先核对现有原片，仅为确实缺少的镜头按当前翻拍稿补词。")
    return finish("ready", "先核对已有原片与本次制作范围。需生成视频时，作者确认首尾帧后才可提交该镜 en。")


def publish_prompt(url, db, ref_id, file, task_id=None, cast=None):
    refs = [item for item in reference_entries(db) if item["id"] == ref_id]
    if len(refs) != 1:
        raise ValueError("参考 ID 不存在或不唯一")
    if file.is_symlink() or not file.is_file() or file.stat().st_size > 160000:
        raise ValueError("请选择常规的双语纯文本文件")
    value = clean(file.read_text(encoding="utf-8-sig").strip())
    parts = re.split(r"\n[ \t]*\n+", value)
    if (len(parts) != 2 or not re.search(r"[一-鿿]", parts[0])
            or not re.search(r"[a-zA-Z]", parts[1]) or re.search(r"[一-鿿]", parts[1])
            or any("\n" in p or len(p) > 20000 for p in parts)):
        raise ValueError("请写中文一整段，空一行，再写英文一整段")
    prompt = "\n\n".join(part.strip() for part in parts)
    ref = refs[0]
    current = ref.get("match") or {}
    # A chat-only selection can be bound atomically with the approved text.
    if cast is None and task_id and not (chosen_role(current) or current.get("character")):
        task = next((t for t in ref.get("productionTasks", []) if t.get("id") == task_id), {})
        cast = task.get("role")
    pending = current
    if cast is not None:
        cast = clean(cast.strip())
        if not cast or len(cast) > 180 or "\n" in cast or "\r" in cast:
            raise ValueError("请提供 1 到 180 字的单行角色名称")
        pending = dict(current, selectedCharacter=cast)
    character = chosen_role(pending) or (current.get("character") or "").strip()
    # In older records, a brief belongs to the original character, even after recasting.
    previous = current.get("remakeFor", current.get("character") or "")
    revised = current.get("remakePrompt") != prompt or previous != character
    old_binding = current.get("remakeTaskId"), current.get("remakeTaskUpdatedAt")
    if task_id is not None:
        binding = prompt_binding(db, ref, task_id, pending)
    else:
        # A changed brief needs a new explicit binding. Replays are idempotent.
        binding = (None, None) if revised else old_binding
    version = prompt_revision(current) + int(revised or binding != old_binding)
    updated = dict(pending, remakePrompt=prompt)
    # An unbound first brief belongs to match.character and implicitly has revision 1.
    if version != 1 or binding[0] or chosen_role(pending) or "remakeFor" in current:
        updated.update(remakeFor=character, remakeRevision=version)
    if binding[0]:
        updated.update(remakeTaskId=binding[0], remakeTaskUpdatedAt=binding[1])
    else:
        updated.pop("remakeTaskId", None)
        updated.pop("remakeTaskUpdatedAt", None)
    changes = {} if current == updated else {"match": updated}
    result = save(url, db, ref, changes, reference=True)
    return dict(result, remakeRevision=version, remakeTaskId=binding[0], remakeTaskUpdatedAt=binding[1])


def record_delivery(ref, task, now):
    """Register delivered files without invalidating a current creative binding."""
    previous = task.get("updatedAt", 0)
    m = ref.get("match") or {}
    source_at = frame_source_at(m, task)
    task["updatedAt"] = max(now, previous + 1)
    if (task["id"] != m.get("remakeTaskId") or previous != m.get("remakeTaskUpdatedAt")
            or task.get("refId") != ref["id"] or task.get("archived")):
        return
    m["remakeTaskUpdatedAt"] = task["updatedAt"]
    if type(source_at) is int and source_at > 0:
        m["frameReviewBinding"] = dict(taskId=task["id"], updatedAt=task["updatedAt"], sourceAt=source_at)
    draft = m.get("bbDraft")
    if isinstance(draft, dict):
        cast = chosen_role(m) or (m.get("character") or "").strip()
        args = ref["id"], cast, prompt_revision(m), remake_body(m), task["id"]
        if bb_key(*args, previous)[1] == draft.get("key"):
            draft["key"] = bb_key(*args, task["updatedAt"])[1]


def save(url, db, task, changes, *, create_in=None, reference=False, delivery_ref=None):
    port = int(os.environ.get("STUDIO_PORT", "18474"))
    address = f"http://127.0.0.1:{port}"
    if not 1 <= port <= 65535 or url not in (None, address, address + "/"):
        raise ValueError(f"工作台地址须为 {address}，自定义端口需设置 STUDIO_PORT")
    if not checked(INSTANCE).is_file():
        raise ValueError("请先启动当前项目的本地工作台")
    expected = INSTANCE.read_text(encoding="utf-8").strip()
    if not re.fullmatch(r"[a-f0-9]{32}", expected):
        raise ValueError("本地实例标识异常，请重启工作台")

    def api(path, body=None, headers=None):
        # Direct loopback only. Never follow redirects or include response text in errors.
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=15)
        try:
            conn.request("GET" if body is None else "POST", path, body, headers or {})
            response = conn.getresponse()
            if response.status == 409:
                raise ValueError("工作台有其他修改，请重新读取 brief 后合并")
            if response.status != 200:
                raise ValueError(f"工作台请求失败，HTTP {response.status}")
            return json.loads(response.read())
        except (http.client.HTTPException, OSError, json.JSONDecodeError, UnicodeError):
            raise ValueError("工作台连接或响应异常，请重新读取任务确认状态") from None
        finally:
            conn.close()

    live = api("/api/alive")
    if live.get("app") != "StudioPreview-v1" or live.get("instance") != expected:
        raise ValueError("工作台实例与当前项目不匹配，已停止写入")
    state = api("/api/state")
    token = state.pop("token", "")
    state.pop("engine", None)
    state.pop("activeBundle", None)
    state.pop("selectedBundle", None)
    state.pop("namedExports", None)
    # The optional local gallery is read independently of the project revision.
    state.pop("localEndings", None)
    state.pop("endingError", None)
    if state != db or not isinstance(token, str) or not re.fullmatch(r"[!-~]+", token):
        raise ValueError("服务与当前工程数据不一致或会话无效，请检查工作台地址并刷新")
    rev = db.get("rev", 0)
    if create_in is not None:
        create_in.setdefault("productionTasks", []).append(task)
    changed = bool(changes) or create_in is not None
    if changed:
        if reference:
            task.update(changes)
        elif delivery_ref is not None:
            task.update(changes)
            record_delivery(delivery_ref, task, int(time.time() * 1000))
        else:
            task.update(changes, updatedAt=max(int(time.time() * 1000), task.get("updatedAt", 0) + 1))
        payload = dict(rev=rev, references=db["references"], roles=db["roles"])
        result = api("/api/store", json.dumps(payload, ensure_ascii=False, allow_nan=False).encode(),
                     {"X-Studio": token, "Content-Type": "application/json"})
        rev += 1
        saved = json.loads(checked(STORE).read_text(encoding="utf-8"))
        if result.get("rev") != rev or saved.get("rev") != rev or saved.get("references") != db["references"]:
            raise ValueError("无法确认写入结果，先重新读取 brief 核实，不要重复提交")
    if reference:
        return dict(refId=task["id"], rev=rev, changed=changed)
    return dict(taskId=task["id"], refId=task["refId"], updatedAt=task["updatedAt"],
                filmIds=task.get("filmIds", []), rev=rev, changed=changed)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("list")
    sub.add_parser("handoff", help="只读本条参考、关联原片与当前版本的视频镜头词").add_argument("id", metavar="REF_ID")
    sub.add_parser("show").add_argument("id")
    sub.add_parser("brief").add_argument("id")
    for command in ("start", "apply", "link", "prompt"):
        write = sub.add_parser(command)
        write.add_argument("id", metavar="refId" if command in ("start", "prompt") else "taskId")
        if command == "prompt":
            write.add_argument("--file", type=Path, required=True, help="UTF-8 中文段落、空行、英文段落")
            write.add_argument("--task", metavar="TASK_ID", help="绑定此参考下已确认角色的任务")
            write.add_argument("--cast", help="明确指定本稿角色，可省略以沿用工作台人选")
        elif command == "apply":
            write.add_argument("plan", type=Path)
        elif command == "link":
            write.add_argument("export_id")
        write.add_argument("--url", help="可选，仅限当前工作台的回环地址")
    export = sub.add_parser("export")
    export.add_argument("id")
    export.add_argument("directory", metavar="NAME", help="在 workspace/handoffs 中新建该文件夹")
    args = parser.parse_args()
    if not checked(STORE).is_file():
        raise ValueError("工作区缺失或含链接，请先启动当前项目的工作台")
    db = json.loads(STORE.read_text(encoding="utf-8"))
    if args.command == "handoff":
        return handoff(db, args.id)
    if args.command == "prompt":
        return publish_prompt(args.url, db, args.id, args.file, args.task, args.cast)
    if args.command == "start":
        return start(args.url, db, args.id)
    pairs = [(ref, task) for ref in reference_entries(db)
             for task in ref.get("productionTasks", [])]
    if args.command == "list":
        return clean([dict({k: t.get(k) for k in ("id", "title", "role", "updatedAt")},
                           refId=r["id"]) for r, t in pairs])
    matches = [(r, t) for r, t in pairs if t["id"] == args.id]
    if len(matches) != 1:
        raise ValueError("任务 ID 不存在或不唯一，请用 list 核对已保存任务")
    ref, task = matches[0]
    if args.command in ("apply", "link"):
        if task.get("refId") != ref["id"] or task.get("archived"):
            raise ValueError("参考 ID 不符或任务已归档")
        if args.command == "apply":
            changes = plan_changes(task, json.loads(args.plan.read_text(encoding="utf-8")))
            selected = chosen_role(ref.get("match") or {})
            if selected and any(name and not same_role(name, selected)
                                for name in (task.get("role"), changes.get("role"))):
                raise ValueError("人选已变化，请重新 start 当前参考，保留旧人选的任务")
        else:
            changes = link_changes(db, pairs, task, args.export_id)
        return save(args.url, db, task, changes, delivery_ref=ref if args.command == "link" else None)
    task = clean(task)
    manifest = inventory(db, ref, task, args.command == "export")
    if args.command == "brief":
        return brief(db, ref, task, manifest)
    if args.command == "show":
        return {"task": task, "manifest": manifest}
    validate_filename(args.directory)
    dest = WORKSPACE / "handoffs" / args.directory
    if dest.resolve() != dest:
        raise ValueError("交接目录不能使用链接")
    dest.mkdir(parents=True, exist_ok=False)
    for name, data in (("task.json", task), ("manifest.json", manifest)):
        with (dest / name).open("x", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2, allow_nan=False)
            f.write("\n")
    return {"taskId": args.id, "status": manifest["status"],
            "allFilesPresent": manifest["allFilesPresent"], "written": ["task.json", "manifest.json"]}


if __name__ == "__main__":
    try:
        print(json.dumps(main(), ensure_ascii=False, indent=2))
    except (OSError, ValueError, TypeError, KeyError, AttributeError) as error:
        sys.exit(f"任务操作失败 · {error}")
