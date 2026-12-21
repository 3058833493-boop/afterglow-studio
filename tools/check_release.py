"""Validate the staged release snapshot. Never enumerate local projects or scan runtime state."""
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
FROZEN = 'tools/example-hashes.json'
BASE = set('''.gitignore .gitattributes README.md AGENTS.md Start.command Start.bat
studio.py deliver.py check_project.py production_task.py review_receipt.py
tools/check_release.py tools/archive_prompts.py tools/example-hashes.json
tests/test_tasks.py tests/test_server.py tests/test_delivery.py'''.split())
STYLE = 'desk endings-picker endings production ref-tasks review-focus review-moments review-pair review style task-detail'
SCRIPTS = 'boot desk ending-data endings preview production-model production prompt-templates ref-match refs review-folders review-handoff review-moments review-pair review studio'
CODE = BASE | {'public/index.html', 'public/PROMPTS.md'}
CODE.update('public/'+name+'.css' for name in STYLE.split())
CODE.update('public/'+name+'.js' for name in SCRIPTS.split())
PLACEHOLDERS = {'examples/media/.gitkeep', 'examples/out/.gitkeep'}
ALLOW = PLACEHOLDERS | {'public/afterglow-logo.png', 'examples/data/studio.json',
                        'examples/public/review-receipts.json'}


def git(*args):
    return subprocess.check_output(['git',*args],cwd=ROOT)


def verify():
    staged = {}
    for record in git('ls-files','-s','-z').split(b'\0'):
        if not record:
            continue
        info, name = record.decode('utf8').split('\t',1)
        mode, blob, stage = info.split()
        if mode not in {'100644','100755'} or stage != '0':
            raise ValueError('Nonregular or unresolved file '+name)
        staged[name] = blob
    diff = set(staged) ^ (ALLOW | CODE)
    if diff:
        raise ValueError('Review file list: '+str(sorted(diff)))
    blobs = {k:git('cat-file','blob',b) for k,b in staged.items()}
    expected = json.loads(blobs[FROZEN])
    changed = sorted(name for name in ALLOW if expected.get(name) != sha256(blobs[name]).hexdigest())
    if changed or set(expected)!=ALLOW:
        raise ValueError('Seed or logo differs from approved snapshot '+str(changed))
    if any(blobs[name] for name in PLACEHOLDERS):
        raise ValueError('Media and output placeholders must be empty')
    if json.loads(blobs['examples/public/review-receipts.json']) != {}:
        raise ValueError('Seed must have an empty receipt ledger')
    seed = json.loads(blobs['examples/data/studio.json'])
    if seed != dict(rev=0, roles=[], exports=[], references=[]) or type(seed['rev']) is not int:
        raise ValueError('Release must start with an empty workspace')
    for name in CODE | {'examples/data/studio.json'}:
        body = blobs[name].decode('utf8')
        if re.search(r'(?i)(?:/(?:users|home)/[\w.-]+/|[a-z]:\\users\\[\w.-]+\\|https?://(?!127\.0\.0\.1[:/]|localhost[:/]|www\.w3\.org/)[\w-]+\.[a-z]{2,}|(?:gh[pousr]_|sk-)[\w-]{24,}|-----BEGIN [\w ]*PRIVATE KEY-----)',body):
            raise ValueError('Review path, external URL or credential in '+name)
    print('Verified staged paths, empty seed, logo digest and text rules:',len(blobs),'files.')


if __name__=='__main__':
    try:
        verify()
    except (ValueError, KeyError, OSError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
