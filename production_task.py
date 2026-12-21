"""Production handoff. list, show, brief and export never modify Studio.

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
        if slot.get("firstFrame"):
            add("firstFrame", slot["firstFrame"], slotId=sid)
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


def reference_context(ref):
    """Project only creative context. A candidate is never an assignment."""
    info = fields(ref, "id title competitor category video url audience hook copy structure takeaway")
    info["notes"] = "\n".join(line for line in (ref.get("notes") or "").splitlines()
                              if not LOCAL_PATH.search(line))
    info["match"] = fields(ref.get("match") or {}, "character hotTag direction persona script remakePrompt")
    return info


def fields(obj, keys):
    return {k: obj[k] for k in keys.split() if k in obj
            and isinstance(obj[k], (str, int, float)) and not LOCAL_PATH.search(str(obj[k]))}


def start(url, db, ref_id):
    refs = [r for r in db.get("references", []) if r["id"] == ref_id]
    if len(refs) != 1:
        raise ValueError("参考 ID 不存在或不唯一")
    ref = refs[0]
    films = db.get("exports", [])
    film_ids = {e["id"] for e in films}
    delivered = {x.get("taskId") for e in films for x in (e, e.get("settings") or {})}
    pending = [t for t in ref.get("productionTasks", [])
               if not t.get("archived") and t["id"] not in delivered
               and film_ids.isdisjoint(t.get("filmIds", []))]
    if pending:
        task = max(pending, key=lambda t: t.get("updatedAt", 0))
        if task.get("refId") != ref_id:
            raise ValueError("未交付任务与参考 ID 不一致")
        return save(url, db, task, {})

    info = reference_context(ref)
    match = info["match"]
    title = re.sub(r"^\s*\d+\s*[｜|·]\s*", "", info.get("title", "")).strip() or ref_id
    role = re.split(r"[/（(]| - ", match.get("character", ""), 1)[0].strip()
    names = [r["name"] for r in db.get("roles", []) if r.get("name") and
             title.casefold().startswith(r["name"].split(" (")[0].casefold() + " ")]
    if len(names) == 1:
        role = names[0]
    direction = "\n".join(filter(None, (match.get("direction"), info.get("hook"))))
    task = clean(dict(id="task-" + uuid.uuid4().hex[:12], refId=ref_id, title=title, role=role,
                      brief=direction, casting="", script="", edit="", slots=[], suggestions=[], filmIds=[]))
    return save(url, db, task, {}, create_in=ref)


def brief(db, ref, task, manifest):
    info = reference_context(ref)
    task = {"suggestions": [], **task}
    used = {(e.get("role"), e.get("clip")) for e in db.get("exports", [])
            if (e.get("referenceId") or (e.get("settings") or {}).get("referenceId")) == ref["id"]}
    files = {s.get("file") for s in task.get("slots", []) if s.get("file")}
    names = {task.get("role"), info["match"].get("character")}
    candidates = []
    for role in db.get("roles", []):
        for clip in role.get("clips", []):
            same_ref = clip.get("referenceId") == ref["id"] or (role["id"], clip["id"]) in used
            if not (same_ref or clip.get("file") in files or role.get("name") in names):
                continue
            row = fields(clip, "id file label ref model approved")
            if row.get("file"):
                candidates.append(dict(row, roleId=role["id"], role=role["name"], sameRef=same_ref,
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
        frame = text(slot.get("firstFrame", old.get("firstFrame", "")), 160)
        suffixes = (".mp4", ".mov", ".m4v", ".webm") if video else (".mp3", ".aac", ".wav", ".m4a", ".flac", ".ogg")
        if not file.lower().endswith(suffixes) or (frame and (not video or not frame.lower().endswith((".png", ".jpg", ".jpeg", ".webp")))):
            raise ValueError(f"{sid} 的素材或首帧扩展名与类型不符")
        asset("media", file, False)
        asset("media", frame, False)
        seconds = slot.get("seconds", old.get("seconds", ""))
        if seconds not in ("", None):
            seconds = float(seconds)
            if not 0 < seconds <= 600:
                raise ValueError(f"{sid} 时长应大于 0 且不超过 600 秒")
        row = dict(old, id=sid, kind=kind, file=file, firstFrame=frame, seconds=seconds or "")
        for key in ("name", "model", "prompt"):
            row[key] = text(slot.get(key, old.get(key, "")), 20000 if key == "prompt" else 180)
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


def publish_prompt(url, db, ref_id, file):
    refs = [item for item in db.get("references", []) if item["id"] == ref_id]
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
    changes = {} if current.get("remakePrompt") == prompt else {"match": dict(current, remakePrompt=prompt)}
    return save(url, db, ref, changes, reference=True)


def save(url, db, task, changes, *, create_in=None, reference=False):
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
    sub.add_parser("show").add_argument("id")
    sub.add_parser("brief").add_argument("id")
    for command in ("start", "apply", "link", "prompt"):
        write = sub.add_parser(command)
        write.add_argument("id", metavar="refId" if command in ("start", "prompt") else "taskId")
        if command == "prompt":
            write.add_argument("--file", type=Path, required=True, help="UTF-8 中文段落、空行、英文段落")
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
    if args.command == "prompt":
        return publish_prompt(args.url, db, args.id, args.file)
    if args.command == "start":
        return start(args.url, db, args.id)
    pairs = [(ref, task) for ref in db.get("references", [])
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
        else:
            changes = link_changes(db, pairs, task, args.export_id)
        return save(args.url, db, task, changes)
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
