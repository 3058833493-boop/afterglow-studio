"""Acknowledge only the supplied review revisions. Never modify studio.json."""
import argparse
import json
import math
import os
import re
import sys
import tempfile
import time
from collections import defaultdict
from contextlib import contextmanager, nullcontext
from pathlib import Path

from production_task import WORKSPACE as ROOT, checked, reference_entries
DATA = ROOT / 'data'
LEDGER = ROOT / 'public' / 'review-receipts.json'
TOKEN = re.compile(r'([A-Za-z0-9_-]{1,120})-[0-9a-f]{8}')


def frame_owners(db):
    """Mirror FrameReview.owners without adding virtual roles to the project."""
    for ref in reference_entries(db):
        if ref.get('frameNotes'):
            yield {'id': 'frame:' + ref['id'], 'notes': ref['frameNotes']}


def is_pending(owner, note, ledger):
    key = token_for(owner, note)
    return not note.get('done') and key not in ledger and note.get('manualReceipt') != key


def token_for(role, note):
    """Match the browser's UTF-8 FNV-1a key, including JS Math.round at half ticks."""
    t = float(note.get('time') or 0) * 1000
    ms = math.floor(t)
    if t - ms >= .5:
        ms += 1
    fields = [role.get('id'), note.get('id'), note.get('stage'), note.get('shot'),
              note.get('output'), note.get('file'), ms, note.get('text'), note.get('receiptVersion')]
    payload = '\x1f'.join('' if value is None else str(value) for value in fields)
    h = 2166136261
    for byte in payload.encode('utf-8'):
        h = ((h ^ byte) * 16777619) & 0xffffffff
    return f"{note['id']}-{h:08x}"


@contextmanager
def locked():
    # Lock a stable inode separate from the JSON file, which is atomically replaced.
    with (DATA / '.review-receipts.lock').open('a+b') as f:
        if os.name == 'nt':
            import msvcrt
            f.seek(0)
            msvcrt.locking(f.fileno(), msvcrt.LK_LOCK, 1)
        else:
            import fcntl
            fcntl.flock(f, fcntl.LOCK_EX)
        yield  # Closing the handle releases the lock, including on failure.


def write_ledger(entries):
    with tempfile.NamedTemporaryFile('w', dir=LEDGER.parent, prefix='.receipts-',
                                     encoding='utf-8', delete=False) as tmp:
        path = Path(tmp.name)
        try:
            json.dump(entries, tmp, sort_keys=True, indent=2)
            tmp.write('\n')
            tmp.flush()
            os.fsync(tmp.fileno())
        except BaseException:
            tmp.close()
            path.unlink(missing_ok=True)
            raise
    try:
        os.replace(path, LEDGER)
    finally:
        path.unlink(missing_ok=True)


def acknowledge(tokens, dry_run):
    for path in (DATA / 'studio.json', LEDGER, DATA / '.review-receipts.lock'):
        checked(path)
    if not (DATA / 'studio.json').is_file():
        raise ValueError('请先启动当前工作台以创建工作区')
    with nullcontext() if dry_run else locked():
        db = json.loads((DATA / 'studio.json').read_text(encoding='utf-8'))
        notes = defaultdict(list)
        for role in [*db['roles'], *frame_owners(db)]:
            for note in role.get('notes', []):
                notes[note.get('id')].append((role, note))
        entries = json.loads(LEDGER.read_text(encoding='utf-8')) if LEDGER.exists() else {}
        if not isinstance(entries, dict) or any(
                not TOKEN.fullmatch(k) or type(v) is not int or v <= 0 for k, v in entries.items()):
            raise ValueError('交接记录格式异常，原文件保持不变')
        accepted, rejected, existing = [], [], []
        for token in dict.fromkeys(tokens):
            match = TOKEN.fullmatch(token)
            if not match:
                rejected.append('无效的交接编号')
                continue
            key = match[1]
            matches = notes[key]
            if not matches:
                rejected.append(key + ' 未找到')
            elif len(matches) != 1:
                rejected.append(key + ' 编号重复')
            elif matches[0][1].get('done'):
                rejected.append(key + ' 已完成')
            elif token_for(*matches[0]) != token:
                rejected.append(key + ' 内容或版本已变化')
            elif token in entries or token == matches[0][1].get('manualReceipt'):
                existing.append(token)
            else:
                accepted.append(token)
        if accepted and not dry_run:
            entries.update(dict.fromkeys(accepted, time.time_ns() // 1_000_000))
            write_ledger(entries)
    for token in accepted:
        print('可交接（预检）' if dry_run else '已交接', token)
    for token in existing:
        print('此前已交接', token)
    for reason in rejected:
        print('跳过', reason, file=sys.stderr)
    return 1 if rejected else 0


def main():
    parser = argparse.ArgumentParser(description='签收审片台交给本次 Agent 的意见。')
    parser.add_argument('--dry-run', action='store_true', help='核对交接编号，不写入记录')
    parser.add_argument('tokens', nargs='+', metavar='ID-HASH')
    args = parser.parse_args()
    try:
        return acknowledge(args.tokens, args.dry_run)
    except (OSError, ValueError, TypeError, KeyError, OverflowError) as exc:
        parser.error(str(exc))


if __name__ == '__main__':
    sys.exit(main())
