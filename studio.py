"""Local, single-workspace preview and review server. Python 3.9+."""
import argparse
import base64
import contextlib
import errno
import hashlib
import http.client
import json
import mimetypes
import os
import re
import secrets
import shutil
import subprocess as sp
import sys
import tempfile
import threading
import time
import unicodedata
import urllib.parse
import uuid
import webbrowser
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


ROOT = Path(__file__).resolve().parent
STATIC = ROOT / 'public'
SEED = ROOT / 'examples'
WORK = ROOT / 'workspace'
STORE = WORK / 'data' / 'studio.json'
MEDIA, OUT, THUMBS = WORK / 'media', WORK / 'out', WORK / 'public'
APP = 'StudioPreview-v1'
TOKEN = secrets.token_urlsafe(24)
INSTANCE = secrets.token_hex(16)
LOCK = threading.RLock()
ENGINE = threading.Lock()
FOLDERS = ('data', 'media', 'out', 'public')
IMAGE_TYPES = {'.png', '.webp', '.jpg', '.jpeg'}
MEDIA_TYPES = IMAGE_TYPES | {'.mp4', '.mov', '.m4v', '.webm', '.wav', '.mp3', '.m4a', '.aac', '.flac', '.ogg'}
VIDEO_TYPES = {'.mp4', '.mov', '.m4v', '.webm'}


def find_ffmpeg():
    candidates = [os.environ.get('FFMPEG_BINARY'), shutil.which('ffmpeg'),
                  ROOT / '.private' / 'bin' / ('ffmpeg.exe' if os.name == 'nt' else 'ffmpeg')]
    if not any(item and Path(item).is_file() for item in candidates):
        # Optional, installed locally by the operator. Never bootstrap a network download.
        try:
            from imageio_ffmpeg import get_ffmpeg_exe
            candidates.append(get_ffmpeg_exe())
        except (ImportError, RuntimeError, OSError):
            pass
    for candidate in candidates:
        if candidate and Path(candidate).is_file() and os.access(candidate, os.X_OK):
            return str(Path(candidate).resolve())
    return None


FF = find_ffmpeg()


def confined(path):
    """Fail closed for linked files, including dangling links and symlink parents."""
    path.relative_to(ROOT)
    if path.is_symlink() or path.resolve() != path:
        raise ValueError(f'拒绝读取链接路径 {path.name}')
    if path.exists() and not path.is_dir() and (not path.is_file() or path.stat().st_nlink != 1):
        raise ValueError(f'拒绝读取特殊文件 {path.name}')
    return path


def safe(folder, name):
    if not isinstance(name, str) or not re.fullmatch(r'[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,159}', name):
        raise ValueError('无效文件名')
    if name.endswith('.') or (os.name == 'nt' and Path(name).is_reserved()):
        raise ValueError('无效文件名')
    return confined(folder / name)


def atomic_write(path, text):
    confined(path)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix='.writing-')
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as output:
            output.write(text)
            output.flush()
            os.fsync(output.fileno())
        os.replace(tmp, confined(path))
    finally:
        Path(tmp).unlink(missing_ok=True)


def read(path=None):
    state = json.loads(confined(path or STORE).read_text(encoding='utf-8'))
    if not isinstance(state, dict) or any(not isinstance(state.get(k), list) for k in ('roles', 'exports')):
        raise ValueError('工作区数据格式无效，保留原文件。')
    return state


def write(state):
    atomic_write(STORE, json.dumps(state, ensure_ascii=False, indent=1, allow_nan=False) + '\n')


def local_endings(root=WORK):
    """Optional, read-only samples. Kept outside the review database and all bundles."""
    path = safe(root / 'data', 'endings.json')
    if not path.exists():
        return []
    manifest = json.loads(path.read_text(encoding='utf-8'))
    if not isinstance(manifest, dict) or manifest.get('version') != 1 or not isinstance(manifest.get('items'), list):
        raise ValueError('片尾索引格式不匹配')
    seen, rows = set(), []
    for entry in manifest['items']:
        key = entry['id']
        if not re.fullmatch(r'[a-zA-Z0-9_-]{1,80}', key) or key in seen:
            raise ValueError('片尾编号异常或重复')
        seen.add(key)
        length = float(entry['duration'])
        if not 0 < length <= 600:
            raise ValueError('片尾时长无效')
        for field, extensions in [('file', VIDEO_TYPES), ('poster', IMAGE_TYPES)]:
            asset = safe(root / 'media', entry[field])
            if asset.suffix.lower() not in extensions or not asset.is_file():
                raise ValueError('片尾媒体缺失或格式不匹配 · ' + key)
        row = {f: str(entry.get(f, '')) for f in ('name','file','poster','category','label','spec')}
        rows.append(dict(row, id=key, duration=length, featured=entry.get('featured') is True,
                         archived=entry.get('archived') is True))
    return rows


def preview_asset(name):
    return name == 'review-receipts.json' or (
        name.startswith(('thumb-', 'strip-')) and Path(name).suffix.lower() in IMAGE_TYPES
    )


def select_asset(folder, name):
    if folder == 'public':
        return safe(THUMBS if preview_asset(name) else STATIC, name)
    if folder == 'media' and Path(name).suffix.lower() in MEDIA_TYPES:
        return safe(MEDIA, name)
    if folder == 'out' and Path(name).suffix.lower() in VIDEO_TYPES:
        return safe(OUT, name)
    raise ValueError('文件未公开')


def seed_files():
    for folder in FOLDERS:
        source = confined(SEED / folder)
        for item in source.iterdir():
            if item.name.startswith('.'):
                continue
            if folder == 'data':
                if item.name not in {'studio.json', 'endings.json'}:
                    continue
            elif folder == 'public':
                if not preview_asset(item.name):
                    continue
            elif item.suffix.lower() not in (MEDIA_TYPES if folder == 'media' else VIDEO_TYPES):
                continue
            if not safe(source, item.name).is_file():
                raise ValueError(f'找不到演示文件 {item.name}')
            yield folder, item


def check_tree(root):
    for folder in FOLDERS:
        if not confined(root / folder).is_dir():
            raise ValueError(f'缺少目录 {root.name}/{folder}，不会覆盖已有工作区。')
    state = read(root / 'data' / 'studio.json')
    for role in state['roles']:
        for clip in role.get('clips', []):
            if not safe(root / 'media', clip['file']).is_file():
                raise ValueError(f"缺少原片 {clip['file']}")
    for film in state['exports']:
        if not safe(root / 'out', film['file']).is_file():
            raise ValueError(f"缺少成片 {film['file']}")
    for ref in state.get('references', []):
        if ref.get('video') and not safe(root / 'media', ref['video']).is_file():
            raise ValueError(f"缺少参考视频 {ref['video']}")
    return state, local_endings(root)


def prepare(empty=False):
    """Install the complete workspace in one rename. Never merge into an existing tree."""
    if empty and confined(WORK).exists():
        raise ValueError('--empty 只在首次启动时可用。已有工作区保持原样。')
    if not confined(WORK).exists():
        with tempfile.TemporaryDirectory(prefix='.seed-', dir=ROOT) as staging:
            target = Path(staging) / 'workspace'
            for folder in FOLDERS:
                (target / folder).mkdir(parents=True)
            if empty:
                initial = dict(rev=0, roles=[], exports=[], references=[])
                (target / 'data' / 'studio.json').write_text(json.dumps(initial), encoding='utf-8')
            else:
                for folder, src in seed_files():
                    shutil.copyfile(src, target / folder / src.name)
            state, _ = check_tree(target)
            # A null timestamp marks a demo to date on import, never on restart.
            imported = int(time.time() * 1000)
            clips = [clip for role in state['roles'] for clip in role.get('clips', [])]
            undated = [obj for obj in state['exports'] + clips if 'at' in obj and obj['at'] is None]
            if undated:
                for obj in undated:
                    obj['at'] = imported
                atomic_write(target / 'data' / 'studio.json',
                             json.dumps(state, ensure_ascii=False, indent=1, allow_nan=False) + '\n')
            if confined(WORK).exists():
                raise ValueError('发现另一个正在初始化的工作区。')
            target.rename(WORK)
    for folder in FOLDERS:
        if not confined(WORK / folder).is_dir():
            raise ValueError(f'已有工作区缺少 {folder}，请核实后重试。')
    read()
    receipt = safe(THUMBS, 'review-receipts.json')
    if not receipt.exists():
        atomic_write(receipt, '{}\n')


@contextlib.contextmanager
def workspace_lock():
    lock = confined(WORK / 'data' / '.studio.lock')
    with lock.open('a+b') as stream:
        try:
            if os.name == 'nt':
                import msvcrt
                stream.seek(0)
                msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(stream.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as exc:
            raise ValueError('当前工作区已有运行中的服务，请先关闭旧窗口。') from exc
        yield


def preview_version():
    version = hashlib.sha256()
    try:
        library = safe(WORK / 'data', 'endings.json').stat()
        version.update(f'endings:{library.st_mtime_ns}:{library.st_size}'.encode())
    except (OSError, ValueError):
        pass
    for item in sorted(confined(STATIC).iterdir()):
        if item.name.startswith('.') or item.suffix not in ('.html', '.js', '.css', '.svg', '.md'):
            continue
        try:
            stat = confined(item).stat()
        except FileNotFoundError:
            continue
        version.update(f'{item.name}:{stat.st_mtime_ns}:{stat.st_size};'.encode())
    return version.hexdigest()[:16]


def run(args):
    if not FF:
        raise ValueError('缺少 FFmpeg。请检查 PATH 或 FFMPEG_BINARY。')
    command = [FF, '-nostdin', '-hide_banner']
    formats = 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,ogg,flac,mp3,wav,aac,png_pipe,jpeg_pipe,webp_pipe'
    for value in args:
        if value == '-i':
            # Only ordinary local media, no playlists or remote streams.
            command += ['-protocol_whitelist', 'file', '-format_whitelist', formats]
        command.append(str(value))
    proc = sp.run(command, capture_output=True, timeout=240)
    if proc.returncode:
        raise ValueError('视频处理失败 ' + proc.stderr.decode(errors='replace')[-360:])
    return proc


def uid():
    return uuid.uuid4().hex[:12]


def probe(file):
    p = run(['-v', 'info', '-xerror', '-threads', '3', '-i', file, '-map', '0:v:0', '-an', '-vf', 'showinfo', '-fps_mode', 'passthrough', '-f', 'null', '-'])
    log = p.stderr.decode(errors='replace')
    v = re.search('Video: [^\\n]+', log)
    rate = re.search('config in time_base: (\\d+)/(\\d+), frame_rate: (\\d+)/(\\d+)', log)
    row = re.search('\\bs:(\\d+)x(\\d+)\\s', log)
    pts = list(map(int, re.findall('n:\\s*\\d+\\s+pts:\\s*(-?\\d+)\\s+pts_time:', log)))
    if not (rate and v and row and (len(pts) > 1)):
        raise ValueError('请使用浏览器可播放的 H.264 短片')
    (a, b, c, d) = map(int, rate.groups())
    fps = c / d if c > 0 and d > 0 else 0
    if not 1 < fps <= 120 or len(pts) > 12000:
        raise ValueError('请输入正常帧率的短片')
    (w, h) = map(int, row.groups())
    delta = sum((abs((j - i) * a / b * fps - 1) > 0.06 for (i, j) in zip(pts, pts[1:])))
    return dict(w=w, h=h, fps=round(fps, 4), rate=f'{c}/{d}', frames=len(pts), duration=round((pts[-1] - pts[0]) * a / b + 1 / fps, 5), gaps=delta, bytes=file.stat().st_size, codec=v.group(0).split()[1])


def metadata(f):
    path = safe(MEDIA, f)
    meta = probe(path)
    strip = path.stem + '-strip.jpg'
    run(['-loglevel', 'error', '-y', '-i', path, '-an', '-vf', f"fps={12 / meta['duration']:.8f},scale=120:160:force_original_aspect_ratio=increase,crop=120:160:0:0,tile=12x1", '-frames:v', '1', '-q:v', '3', safe(MEDIA, strip)])
    meta['strip'] = strip
    return meta


def media_url(name):
    p = select_asset('media', name)
    if not p.is_file():
        raise ValueError('找不到素材')
    return p


def image_layer(tmp, i, data):
    if not data.startswith('data:image/png;base64,'):
        raise ValueError('无效的图层')
    raw = base64.b64decode(data.split(',', 1)[1], validate=True)
    f = tmp / ('layer%d.png' % i)
    f.write_bytes(raw)
    return f


def render(req):
    with LOCK:
        r = next((v for v in read()['roles'] if v['id'] == req['id']))
        clip = next((x for x in r['clips'] if x['id'] == req['clip']))
    source = media_url(clip['file'])
    m = probe(source)
    if m['gaps'] > 0:
        raise ValueError('检测到不等间隔帧，请先检查原片。原片可以直接下载。')
    layers = req['layers']
    if len(layers) > 27:
        raise ValueError('请精简图层变化次数后再导出')
    post = req['settings']
    more = round(float(post['endSec']) * m['fps']) if post['tail'] else 0
    if not 0 <= more <= m['fps'] * 6:
        raise ValueError('片尾长度超出范围')
    total = m['frames'] + more
    name = 'Studio-' + re.sub('[^A-Za-z0-9_-]', '', r['id'])[:32] + '-' + time.strftime('%m%d-%H%M%S') + '-' + uid()[:4] + '.mp4'
    dest = safe(OUT, name)
    if dest.exists():
        raise ValueError('目标成片已存在。')
    with tempfile.TemporaryDirectory(dir=OUT) as td:
        tmp = Path(td)
        final = tmp / 'result.mp4'
        args = ['-v', 'error', '-xerror', '-i', source]
        chain = []
        prev = '0:v'
        if more:
            chain.append(f'[0:v]tpad=stop_mode=add:stop={more}:color=black[pad]')
            prev = 'pad'
        for (i, l) in enumerate(layers, 1):
            f = image_layer(tmp, i, l['png'])
            args += ['-framerate', m['rate'], '-i', f]
            (start, end) = (int(l['start']), int(l['end']))
            if not 0 <= start < end <= total:
                raise ValueError('图层时间无效')
            y = '0'
            if l.get('rain'):
                y = f"'-mod(floor(t*{m['h']}*0.13),{m['h']})'"
            chain.append(f"[{prev}][{i}:v]overlay=x=0:y={y}:eof_action=repeat:eval=frame:enable='between(n,{start},{end - 1})'[v{i}]")
            prev = 'v' + str(i)
        if post['music']:
            track = media_url(post['track'])
            args += ['-stream_loop', '-1', '-i', track]
            audio = len(layers) + 1
            gain = max(0, min(float(post['gain']) / 100, 1.5))
            dur = total / m['fps']
            chain.append(f'[{audio}:a]atrim=duration={dur:.8f},asetpts=PTS-STARTPTS,volume={gain:.4f},afade=t=out:st={max(0, dur - 0.35):.5f}:d=0.35[audio]')
        if chain:
            args += ['-filter_complex', ';'.join(chain)]
        if prev == '0:v':
            args += ['-map', '0:v:0', '-c:v', 'copy']
        else:
            args += ['-map', '[' + prev + ']', '-fps_mode', 'passthrough', '-c:v', 'libx264', '-preset', 'fast', '-crf', '15', '-threads', '4', '-pix_fmt', 'yuv420p']
        if post['music']:
            args += ['-map', '[audio]', '-c:a', 'aac', '-b:a', '224k']
        else:
            args += ['-an']
        args += ['-map_metadata', '-1', '-movflags', '+faststart', final]
        run(args)
        chk = probe(final)
        if (chk['w'], chk['h'], chk['frames']) != (m['w'], m['h'], total) or abs(chk['fps'] - m['fps']) > 0.001 or chk['gaps']:
            raise ValueError('帧数、尺寸或时间戳不符合，已拦截导出。请检查原片。')
        final.replace(dest)
    out = {'id': uid(), 'at': int(time.time() * 1000), 'role': r['id'], 'name': r['name'], 'clip': clip['id'], 'settings': post, 'file': name, 'meta': chk, 'tail': more}
    with LOCK:
        db = read()
        db['exports'].insert(0, out)
        db['rev'] = db.get('rev', 0) + 1
        write(db)
    return out


def store_upload(kind, suffix, inp, n):
    types = {'clip': ('mp4', 'mov', 'm4v'), 'logo': ('png', 'webp', 'jpg', 'jpeg'), 'music': ('mp3', 'aac', 'wav', 'm4a'), 'ref': ('png', 'jpg', 'jpeg', 'webp'), 'refAd': ('mp4', 'mov', 'm4v')}
    if suffix not in types.get(kind, ()):
        raise ValueError('文件格式不匹配')
    f = kind + '-' + uid() + '.' + suffix
    path = safe(MEDIA, f)
    if path.exists():
        raise ValueError('素材文件已存在。')
    try:
        with path.open('xb') as out:
            while n:
                block = inp.read(min(1024 * 1024, n))
                if not block:
                    raise ValueError('上传中断')
                out.write(block)
                n -= len(block)
        result = {'file': f}
        if kind == 'clip':
            result['meta'] = metadata(f)
        elif kind == 'refAd':
            probe(path)
        elif kind == 'music':
            run(['-v', 'error', '-i', path, '-map', '0:a:0', '-t', '1', '-f', 'null', '-'])
        else:
            run(['-v', 'error', '-i', path, '-map', '0:v:0', '-frames:v', '1', '-f', 'null', '-'])
        return result
    except Exception:
        path.unlink(missing_ok=True)
        raise


def update_state(data):
    with LOCK:
        db = read()
        if data.get('rev') != db.get('rev', 0):
            return {'error': '其他窗口已修改，请先刷新再编辑。'}, 409
        if not isinstance(data.get('roles'), list) or (db['roles'] and not data['roles']):
            raise ValueError('缺少角色')
        for key, kind in [('roles', list), ('references', list), ('reviewFolders', dict)]:
            if key in data:
                if not isinstance(data[key], kind):
                    raise ValueError('项目数据格式无效')
                db[key] = data[key]
        decisions = data.get('decisions', {})
        for film in db['exports']:
            new = decisions.get(film['id'])
            if new in ('', 'keep', 'drop'):
                film['decision'] = new
        db['rev'] = db.get('rev', 0) + 1
        write(db)
        return {'rev': db['rev']}, 200


def export_titles(state):
    # Older servers stored the review layout with the first role.
    layout = state.get('reviewFolders')
    if not isinstance(layout, dict):
        layout = next((r['reviewFolders'] for r in state['roles']
                       if isinstance(r.get('reviewFolders'), dict)), {})
    titles = layout.get('titles')
    return titles if isinstance(titles, dict) else {}


def export_filename(file, title):
    """Sanitize the name of a delivered copy. Source paths always use select_asset."""
    if not isinstance(title, str) or not title.strip():
        return file
    ext = Path(file).suffix
    stem = unicodedata.normalize('NFC', title)
    stem = re.sub(r'[<>:"/\\|?*\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]', '_', stem)
    stem = re.sub(r'^[\s.]+|[\s.]+$', '', stem)
    if ext:
        stem = re.sub(r'(?:' + re.escape(ext) + r'[\s.]*)+$', '', stem, flags=re.I)
        stem = re.sub(r'[\s.]+$', '', stem)
    if re.fullmatch(r'CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[1-9¹²³]', stem.split('.')[0].rstrip(), re.I):
        stem = '_' + stem
    stem = stem.encode('utf-8')[:180].decode('utf-8', 'ignore')
    stem = re.sub(r'[\s.]+$', '', stem)
    return stem + ext if stem else file


def download_filename(file, export_id=None):
    with LOCK:
        state = read()
    for item in state['exports']:
        if item['file'] == file and (export_id is None or export_id == item['id']):
            return export_filename(file, export_titles(state).get(item['id']))
    if export_id is not None:
        raise ValueError('成片与文件不匹配，请刷新后重试')
    return file


def named_copy(source, name):
    """Stage a separate, private file for Finder without renaming or linking the master."""
    if source.name == name:
        return source
    # Distinct sources with the same title must never clobber each other's copies.
    key = hashlib.sha256(source.name.encode()).hexdigest()[:24]
    folder = confined(ROOT / '.private' / 'copies' / key)
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    target = confined(folder / name)
    fd, temp = tempfile.mkstemp(dir=folder)
    try:
        with os.fdopen(fd, 'wb') as dest, source.open('rb') as src:
            shutil.copyfileobj(src, dest, 1024 * 1024)
        os.replace(temp, confined(target))
    finally:
        Path(temp).unlink(missing_ok=True)
    return target


def copy_file(data):
    folder = data.get('folder')
    if folder not in ('media', 'out'):
        raise ValueError('无效目录')
    target = select_asset(folder, data.get('file', ''))
    if not target.is_file():
        raise ValueError('找不到文件')
    if folder == 'out':
        target = named_copy(target, download_filename(target.name, data.get('exportId')))
    if sys.platform == 'darwin' and shutil.which('osascript'):
        script = 'on run argv\nset the clipboard to (POSIX file (item 1 of argv))\nend run'
        with contextlib.suppress(OSError, sp.TimeoutExpired):
            proc = sp.run(['osascript', '-e', script, str(target)], capture_output=True, timeout=5)
            if proc.returncode == 0:
                return {'mode': 'file', 'path': str(target)}
    # On other platforms the browser copies the path via the Clipboard API.
    return {'mode': 'path', 'path': str(target)}


def write_bundle(stream, db, items, *, include_manifest=True):
    roles = {r['id']: r for r in db['roles']}
    titles = export_titles(db)
    used = set()
    manifest = ['Studio Preview 成片打包清单', '']
    with zipfile.ZipFile(stream, 'w', compression=zipfile.ZIP_STORED) as archive:
        for item in items:
            path = select_asset('out', item['file'])
            if not path.is_file():
                raise ValueError('成片未找到，请检查工作区')
            base = export_filename(path.name, titles.get(item['id']))
            name, number = base, 1
            while name.casefold() in used:
                number += 1
                name = f'{Path(base).stem} ({number}){path.suffix}'
            used.add(name.casefold())
            archive.write(path, arcname=name)
            if not include_manifest:
                continue
            notes = [n for n in roles.get(item['role'], {}).get('notes', [])
                     if n.get('output') == item['id'] and not n.get('done')]
            origin = f" | 原文件 {path.name}" if name != path.name else ''
            manifest.append(f"- {name} | {item['name']} | {item.get('decision') or '待审'} | 待改意见 {len(notes)}{origin}")
            for note in notes:
                manifest.append(f"    [{note.get('time', 0)}s] {note.get('text', '')}")
        if include_manifest:
            archive.writestr('manifest.txt', '\n'.join(manifest).encode('utf-8'))


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def valid(self):
        port = self.server.server_port
        host = self.headers.get('Host', '')
        return (host in (f'127.0.0.1:{port}', f'localhost:{port}')
                and self.headers.get('Origin', 'http://' + host) == 'http://' + host)

    def end_headers(self):
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        self.send_header('Content-Security-Policy',
                         "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
                         "media-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def js(self, data, status=200):
        buf = json.dumps(data, ensure_ascii=False, allow_nan=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(buf)))
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(buf)

    def bundle(self, query):
        scopes = urllib.parse.parse_qs(query, keep_blank_values=True).get('scope', ['keep'])
        if len(scopes) != 1 or scopes[0] not in ('keep', 'all', 'archive'):
            raise ValueError('无效的打包范围')
        scope = scopes[0]
        with LOCK:
            state = read()
        items = state['exports']
        if scope == 'keep':
            items = [e for e in items if e.get('decision') == 'keep']
        elif scope == 'all':
            items = [e for e in items if e.get('decision') != 'drop']
        return self.send_bundle(scope, state, items)

    def selected_bundle(self, ids):
        # Resolve only known export IDs. A partial download could silently omit an ad.
        if not isinstance(ids, list) or not ids or not all(isinstance(k, str) and k for k in ids):
            raise ValueError('请选择要导出的成片')
        if len(set(ids)) != len(ids):
            raise ValueError('请勿重复选择同一条成片')
        with LOCK:
            state = read()
        catalog = {item['id']: item for item in state['exports']}
        if any(k not in catalog for k in ids):
            raise ValueError('部分成片已不存在，请刷新后重新选择')
        items = [catalog[k] for k in ids]
        if len({item['file'] for item in items}) != len(items):
            raise ValueError('多条成片指向同一文件，请检查所选版本')
        return self.send_bundle('selected', state, items)

    def send_bundle(self, scope, state, items):
        if not items:
            raise ValueError('当前筛选下没有可打包的成片')
        label = f'selected-{len(items)}' if scope == 'selected' else scope
        name = f'Studio-{label}-{time.strftime("%m%d-%H%M")}.zip'
        with tempfile.TemporaryFile(dir=confined(OUT)) as stream:
            write_bundle(stream, state, items, include_manifest=scope != 'selected')
            size = stream.tell()
            stream.seek(0)
            self.send_response(200)
            self.send_header('Content-Type', 'application/zip')
            self.send_header('Content-Disposition', f'attachment; filename="{name}"')
            self.send_header('Content-Length', str(size))
            self.end_headers()
            if self.command != 'HEAD':
                shutil.copyfileobj(stream, self.wfile, 256 * 1024)

    def asset(self, url):
        try:
            components = url.path.strip('/').split('/')
            folder, name = components if components != [''] else ['public', 'index.html']
            path = select_asset(folder, name)
            if not path.is_file():
                return self.send_error(404)
        except (OSError, ValueError):
            return self.send_error(404)
        query = urllib.parse.parse_qs(url.query, keep_blank_values=True)
        download = name
        if 'download' in query and folder == 'out':
            download = download_filename(name, query.get('exportId', [None])[0])
        size = path.stat().st_size
        match = re.fullmatch(r'bytes=(\d*)-(\d*)', self.headers.get('Range', ''))
        start, end = 0, size - 1
        if match:
            if match[1]:
                start = int(match[1])
                if match[2]:
                    end = min(end, int(match[2]))
            elif match[2]:
                start = max(0, size - int(match[2]))
            if start > end:
                self.send_response(416)
                self.send_header('Content-Range', f'bytes */{size}')
                self.end_headers()
                return
        self.send_response(206 if match else 200)
        mime = mimetypes.guess_type(name)[0] or 'application/octet-stream'
        if path.suffix == '.js':
            mime = 'text/javascript; charset=utf-8'
        self.send_header('Content-Type', mime)
        self.send_header('Accept-Ranges', 'bytes')
        if match:
            self.send_header('Content-Range', f'bytes {start}-{end}/{size}')
        if 'download' in query:
            encoded = urllib.parse.quote(download, safe='')
            self.send_header('Content-Disposition', f'attachment; filename="{name}"; filename*=UTF-8\'\'{encoded}')
        n = end - start + 1
        self.send_header('Content-Length', str(n))
        self.end_headers()
        if self.command != 'HEAD':
            with path.open('rb') as stream:
                stream.seek(start)
                while n > 0:
                    block = stream.read(min(256 * 1024, n))
                    if not block:
                        break
                    self.wfile.write(block)
                    n -= len(block)

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        if not self.valid():
            return self.send_error(403)
        try:
            url = urllib.parse.urlsplit(self.path)
            if url.path == '/api/alive':
                return self.js({'app': APP, 'instance': INSTANCE})
            if url.path == '/api/state':
                with LOCK:
                    state = read()
                try:
                    samples = local_endings()
                except (OSError, ValueError, KeyError, TypeError):
                    samples = []
                    state['endingError'] = '本机片尾库未加载，请检查索引和样片'
                return self.js(dict(state, localEndings=samples, token=TOKEN, engine=bool(FF),
                                    activeBundle=True, selectedBundle=True, namedExports=True))
            if url.path == '/api/preview-version':
                with LOCK:
                    rev = read().get('rev', 0)
                return self.js({'version': preview_version(), 'instance': INSTANCE, 'rev': rev})
            if url.path == '/api/bundle':
                return self.bundle(url.query)
            self.asset(url)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except (ValueError, KeyError, OSError) as exc:
            self.js({'error': str(exc)}, 400)

    def do_POST(self):
        if not self.valid() or self.headers.get('X-Studio') != TOKEN:
            return self.send_error(403)
        try:
            url = urllib.parse.urlsplit(self.path)
            length = int(self.headers.get('Content-Length', 0))
            if not 0 < length <= 512 * 1024**2:
                raise ValueError('文件太大或为空，单次上限 512 MB')
            if url.path == '/api/upload':
                params = urllib.parse.parse_qs(url.query)
                result = store_upload(params['type'][0], params['suffix'][0], self.rfile, length)
                return self.js(result)
            if length > 48 * 1024**2:
                raise ValueError('数据超过上限')
            data = json.loads(self.rfile.read(length))
            if url.path == '/api/deliver':
                from deliver import register
                return self.js(register(data, sys.modules[__name__]))
            if url.path == '/api/store':
                return self.js(*update_state(data))
            if url.path == '/api/copyfile':
                return self.js(copy_file(data))
            if url.path == '/api/bundle':
                return self.selected_bundle(data.get('ids'))
            if url.path == '/api/export':
                if not ENGINE.acquire(blocking=False):
                    return self.js({'error': '正在导出另一个版本，请稍后重试。'}, 409)
                try:
                    return self.js(render(data))
                finally:
                    ENGINE.release()
            self.send_error(404)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except (ValueError, KeyError, TypeError, AttributeError, StopIteration, OSError, sp.SubprocessError) as exc:
            self.js({'error': str(exc) or '操作未完成'}, 400)


def self_check():
    if not safe(STATIC, 'index.html').is_file():
        raise ValueError('缺少网页入口 public/index.html')
    list(seed_files())
    demo, endings = check_tree(SEED)
    print(f"示例项目检查通过，含 {len(demo['exports'])} 条成片、"
          f"{len(demo.get('references', []))} 条模仿参考、{len(endings)} 款片尾。")
    if confined(WORK).exists():
        state, _ = check_tree(WORK)
        print(f"当前工作区含 {len(state['exports'])} 条成片。")
    print('FFmpeg 已找到。' if FF else '尚未找到 FFmpeg。审片与批注可用，导入和合成需要 FFmpeg。')


def serving_this_workspace(port):
    """Only reuse a server that belongs to this exact working directory."""
    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=1.5)
    try:
        expected = safe(WORK / 'data', 'instance-id').read_text(encoding='utf-8').strip()
        if not re.fullmatch(r'[0-9a-f]{32}', expected):
            return False
        conn.request('GET', '/api/alive')
        response = conn.getresponse()
        if response.status != 200:
            return False
        info = json.loads(response.read(4096))
        return isinstance(info, dict) and info.get('app') == APP and info.get('instance') == expected
    except (OSError, ValueError, http.client.HTTPException):
        return False
    finally:
        conn.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='检查启动环境与示例，不创建工作区')
    parser.add_argument('--open', action='store_true', help='启动后用浏览器打开')
    parser.add_argument('--empty', action='store_true', help='仅首次使用，建立不含示例的空工作区')
    args = parser.parse_args()
    if sys.version_info < (3, 9):
        raise ValueError('请安装 Python 3.9 或更新版本。')
    if args.check:
        self_check()
        return
    port = int(os.environ.get('STUDIO_PORT', '18474'))
    if not 1 <= port <= 65535:
        raise ValueError('请用 STUDIO_PORT 指定有效端口。')
    url = f'http://127.0.0.1:{port}/'
    try:
        server = ThreadingHTTPServer(('127.0.0.1', port), Handler)
    except OSError as exc:
        if (exc.errno == errno.EADDRINUSE and args.open and not args.empty
                and serving_this_workspace(port)):
            print('本工作区已启动，重新打开', url, flush=True)
            webbrowser.open(url)
            return
        raise ValueError(f'无法绑定本机端口 {port}，请确认端口是否被占用。未切换到其他实例。') from exc
    with server, contextlib.ExitStack() as stack:
        prepare(empty=args.empty)
        stack.enter_context(workspace_lock())
        atomic_write(WORK / 'data' / 'instance-id', INSTANCE + '\n')
        if not FF:
            print('尚未找到 FFmpeg。可审片和批注，导入及合成需要 FFmpeg。')
        print(url, flush=True)
        if args.open:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError) as exc:
        sys.exit(str(exc))
