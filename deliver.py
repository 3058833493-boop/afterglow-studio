"""Register an external MP4 in this running Studio Preview instance."""
import argparse
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import secrets
import sys
import time

from production_task import (INSTANCE, WORKSPACE, checked, clean, handoff,
                             record_delivery, reference_entries)


def fingerprint(stream, destination=None):
    digest = hashlib.sha256()
    for chunk in iter(lambda: stream.read(1024 * 1024), b""):
        digest.update(chunk)
        if destination is not None:
            destination.write(chunk)
    return digest.hexdigest()


def unique(rows, key):
    found = [row for row in rows if row["id"] == key]
    if len(found) != 1:
        raise ValueError("关联编号不存在或不唯一")
    return found[0]


def records(db, kind):
    if kind == "ref":
        return ((r, r["video"]) for r in reference_entries(db) if r.get("video"))
    if kind == "raw":
        return ((c, c["file"]) for r in db["roles"] for c in r.get("clips", []))
    return ((f, f["file"]) for f in db["exports"])


def raw_owner(db, data, ticket, title, poster, task):
    """An explicit platform ID can group takes. Never infer one from a name."""
    cid = data.get("characterId")
    if cid is not None and not isinstance(cid, str):
        raise ValueError("后台角色 ID 应为文本")
    cid = (cid or "").strip()
    if cid and not re.fullmatch(r"[A-Za-z0-9_.-]{1,120}", cid):
        raise ValueError("请填写角色后台中的角色 ID，不要填写网址")
    linked = [r for r in db["roles"] if cid and str(r.get("characterId", "")).strip() == cid]
    if data.get("role"):
        owner = unique(db["roles"], data["role"])
        registered = str(owner.get("characterId") or "").strip()
        if cid and (registered and registered != cid or linked and owner not in linked):
            raise ValueError("本地角色与后台角色 ID 不一致，请核对后再交付")
    elif linked:
        if len(linked) != 1:
            raise ValueError("同一后台 ID 关联多个本地角色，请用 --role 指定")
        owner = linked[0]
    else:
        name = (task or {}).get("role") or title
        owner = dict(id="role-" + ticket, name=name, title=title, ref=poster, kind="本地导入",
                     clips=[], clip="raw-" + ticket, notes=[], history=[], post={})
        db["roles"].append(owner)
    if cid and not owner.get("characterId"):
        owner["characterId"] = cid
    return owner


def register(data, server):
    """The HTTP handler authenticates the caller. No path is accepted over HTTP."""
    kind, ticket = data["kind"], data["ticket"]
    if kind not in ("ref", "raw", "final") or not re.fullmatch("[0-9a-f]{32}", ticket):
        raise ValueError("交付类型或暂存编号无效")
    title = clean(data["title"].strip())
    if not 1 <= len(title) <= 160:
        raise ValueError("请提供 1 到 160 字的标题")
    source = server.safe(server.WORK / "inbox", ticket + ".mp4")
    with server.LOCK:
        db = server.read()
        if db["rev"] != data["rev"] or data["instance"] != server.INSTANCE:
            raise ValueError("项目或实例已变化，请刷新后再交付")
    with source.open("rb") as stream:
        sha = fingerprint(stream)
    if sha != data["sha256"]:
        raise ValueError("暂存文件内容变化")
    folder = server.OUT if kind == "final" else server.MEDIA
    for item, filename in records(db, kind):
        file = server.safe(folder, filename)
        if file.is_file() and file.stat().st_size == source.stat().st_size:
            with file.open("rb") as stream:
                if fingerprint(stream) == sha:
                    raise ValueError("已有相同文件，未重复入库，ID " + item["id"])
    refs = list(reference_entries(db))
    ref, task = None, None
    if data.get("task"):
        task = unique([t for r in refs for t in r.get("productionTasks", [])], data["task"])
        if task.get("archived"):
            raise ValueError("任务已归档")
        ref = unique(refs, task["refId"])
        if task not in ref.get("productionTasks", []):
            raise ValueError("任务所属参考不一致")
    if data.get("ref"):
        if ref and data["ref"] != ref["id"]:
            raise ValueError("任务与参考不一致")
        ref = unique(refs, data["ref"])
    if kind == "ref" and ref:
        raise ValueError("新参考不能关联旧参考或任务")
    slot = None
    if data.get("slot"):
        if not task or kind != "raw":
            raise ValueError("仅任务中的原片可以指定镜号")
        slot = unique(task.get("slots", []), data["slot"])
        if slot.get("kind") != "video":
            raise ValueError("指定的镜号不属于视频")
        if slot.get("file") and server.safe(server.MEDIA, slot["file"]).exists():
            raise ValueError("该镜头已有素材。请使用新镜号或复用原片 ID")
    uid = kind + "-" + ticket
    name = uid + ".mp4"
    now = time.time_ns() // 1_000_000
    meta = server.probe(source)
    if meta.get("codec") != "h264" or meta.get("gaps"):
        raise ValueError("请交付恒定帧率的 H.264 MP4")
    common = dict(id=uid, at=now, sha256=sha, meta=meta)
    links = dict(referenceId=ref["id"]) if ref else {}
    if task:
        links["taskId"] = task["id"]
    images = []
    if kind == "ref":
        new_ref = dict(**common, title=title, video=name, competitor="本地导入", category="未分类",
                       audience="通用", match={}, notes="", productionTasks=[])
        db.setdefault("references", []).insert(0, new_ref)
        images = [(server.THUMBS, "thumb-ref-" + uid + ".jpg", False)]
        query = "ref=" + uid
    elif kind == "raw":
        poster = uid + ".jpg"
        meta["strip"] = uid + "-strip.jpg"
        prompt = (slot or {}).get("prompt", "")
        if slot:
            # Only a current, explicitly bound prompt can override the original slot.
            if (ref.get("match") or {}).get("remakeTaskId") == task["id"]:
                current = handoff(db, ref["id"])
                if current["bbStatus"] in {"needs_review", "needs_script"}:
                    raise ValueError("请先核对本稿、所选角色与镜头版本再交付原片")
                take = next((s for s in current["bbShots"] if s["id"] == slot["id"]), None)
                if take:
                    prompt = take["en"]
            slot["file"] = name
            record_delivery(ref, task, now)
        owner = raw_owner(db, data, ticket, title, poster, task)
        owner["clips"].insert(0, dict(**common, **links, file=name, ref=poster, label=title,
                                      approved=False, rawReview="pending", model=(slot or {}).get("model") or "本地导入",
                                      prompt=prompt))
        images = [(folder, poster, False), (folder, meta["strip"], True)]
        query = "raw=" + owner["id"] + "&clip=" + uid
    else:
        pairs = [(r, c) for r in db["roles"] for c in r.get("clips", [])
                 if c["id"] == data.get("clip") and (not data.get("role") or data["role"] == r["id"])]
        if len(pairs) != 1:
            raise ValueError("必须指定唯一的原片 ID，必要时同时指定项目 ID")
        owner, clip = pairs[0]
        if clip.get("rawReview") == "retake":
            raise ValueError("该镜头已退回重拍，请交付新原片或先在人物原片中复核")
        raw = clip["meta"]
        if (raw["w"], raw["h"]) != (meta["w"], meta["h"]) or abs(raw["fps"] - meta["fps"]) > .001:
            raise ValueError("成片与原片的画幅、帧率需一致")
        start = int(data.get("startFrame", 0))
        end = min(start + meta["frames"], raw["frames"])
        extra = meta["frames"] - (end - start)
        sec = float(data.get("endSec", 0))
        if not (0 <= start < end and 0 <= sec <= meta["duration"] and extra <= round(sec * meta["fps"])):
            raise ValueError("核对原片截取起始帧与片尾时长，额外帧需由 --end-sec 覆盖")
        settings = dict(**links, sourceRangeFrames=[start, end], tail=bool(sec))
        if sec:
            settings.update(endSec=sec, endRange=[meta["duration"] - sec, meta["duration"]])
        db["exports"].insert(0, dict(**common, name=title, file=name, role=owner["id"], clip=clip["id"],
                                     settings=settings, decision="", tail=extra, batch="本地导入"))
        if task:
            task.setdefault("filmIds", []).append(uid)
            record_delivery(ref, task, now)
        images = [(server.THUMBS, "thumb-" + uid + ".jpg", False),
                  (server.THUMBS, "strip-" + uid + ".jpg", True)]
        query = "final=" + uid

    created = []
    try:
        for directory, label, strip in images:
            image = server.safe(directory, label)
            with image.open("xb") as out:
                created.append(image)
                vf = ("fps=" + str(12 / meta["duration"]) + ",scale=120:160:force_original_aspect_ratio=increase,"
                      "crop=120:160,tile=12x1") if strip else "scale=360:-2"
                result = server.run(["-v", "error", "-i", source, "-an", "-vf", vf, "-frames:v", "1",
                                     "-c:v", "mjpeg", "-q:v", "3", "-f", "image2pipe", "pipe:1"])
                if not result.stdout:
                    raise ValueError("未生成预览图")
                out.write(result.stdout)
        dest = server.safe(folder, name)
        with server.confined(source).open("rb") as inp, dest.open("xb") as out:
            created.append(dest)
            if fingerprint(inp, out) != sha:
                raise ValueError("交付文件在处理中发生变化")
        with server.LOCK:
            if server.read()["rev"] != data["rev"]:
                raise ValueError("交付期间项目有更新，已取消写入，请核实后重试")
            db["rev"] += 1
            server.write(db)
            created.clear()
    finally:
        for path in created:
            path.unlink(missing_ok=True)
    return dict(id=uid, file=dest.relative_to(server.WORK).as_posix(), rev=db["rev"], page="/?" + query)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kind", choices=("ref", "raw", "final"))
    parser.add_argument("source", type=Path)
    parser.add_argument("--title", required=True)
    parser.add_argument("--role")
    parser.add_argument("--character-id", help="人物原片对应的后台角色 ID，核实后填写")
    parser.add_argument("--ref")
    parser.add_argument("--task")
    parser.add_argument("--slot", help="将本次原片绑定到任务内尚未交付的视频镜号")
    parser.add_argument("--clip")
    parser.add_argument("--start-frame", type=int, default=0)
    parser.add_argument("--end-sec", type=float, default=0)
    args = parser.parse_args()
    if not args.source.is_file() or args.source.suffix.lower() != ".mp4":
        parser.error("请选择本机 MP4 文件")
    if args.character_id and args.kind != "raw":
        parser.error("--character-id 只用于登记人物原片")
    if args.kind == "final" and not args.clip:
        parser.error("成片必须提供 --clip")
    port = int(os.environ.get("STUDIO_PORT", "18474"))

    def api(path, data=None, token=""):
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=900)
        try:
            if data is None:
                conn.request("GET", path)
            else:
                conn.request("POST", path, json.dumps(data, allow_nan=False).encode(),
                             {"X-Studio": token, "Content-Type": "application/json"})
            response = conn.getresponse()
            result = json.loads(response.read())
            if response.status != 200:
                raise ValueError(result.get("error", "服务请求失败"))
            return result
        finally:
            conn.close()

    instance = checked(INSTANCE).read_text().strip()
    live = api("/api/alive")
    if live.get("app") != "StudioPreview-v1" or live.get("instance") != instance:
        raise ValueError("当前工作台实例不匹配")
    state = api("/api/state")
    ticket = secrets.token_hex(16)
    inbox = WORKSPACE / "inbox"
    target = checked(inbox / (ticket + ".mp4"))
    inbox.mkdir(exist_ok=True)
    with target.open("xb") as out:
        try:
            with args.source.open("rb") as stream:
                sha = fingerprint(stream, out)
            out.close()
            return api("/api/deliver", dict(kind=args.kind, ticket=ticket, title=args.title, sha256=sha,
                       rev=state["rev"], instance=instance, role=args.role, ref=args.ref, task=args.task,
                       characterId=args.character_id,
                       clip=args.clip, slot=args.slot, startFrame=args.start_frame, endSec=args.end_sec), state["token"])
        finally:
            out.close()
            target.unlink(missing_ok=True)


if __name__ == "__main__":
    try:
        print(json.dumps(main(), ensure_ascii=False, indent=2))
    except (OSError, ValueError, KeyError, http.client.HTTPException) as exc:
        sys.exit(f"交付失败 · {exc}")
