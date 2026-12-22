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
tests/test_tasks.py tests/test_server.py tests/test_delivery.py tests/test_production_handoff.py tests/test_reference_flow.js tests/test_ending_notes.js tests/test_comparison.js tests/test_frame_review.js tests/test_raw_review.js tests/test_rail_actions.js'''.split())
STYLE = 'desk endings-picker endings production ref-tasks ref-bb review-focus review-moments review-pair review style task-detail'
SCRIPTS = 'boot desk frame-review raw-library ending-data endings preview production-model production prompt-templates ref-match ref-images ref-example ref-bb refs review-folders review-handoff review-moments review-pair review studio'
CODE = BASE | {'public/index.html', 'public/PROMPTS.md'}
CODE.update('public/'+name+'.css' for name in STYLE.split())
CODE.update('public/'+name+'.js' for name in SCRIPTS.split())
PLACEHOLDERS = {'examples/media/.gitkeep', 'examples/out/.gitkeep'}
STUDIO = 'examples/data/studio.json'
ENDINGS = 'examples/data/endings.json'
RECEIPTS = 'examples/public/review-receipts.json'
REFERENCES = {
    'v3-top1-enzo-bellini': 'ref-real-dominic.mp4',
    'v3-top2-dominic-slaughter': 'ref-real-candid-xmas.mp4',
    'v3-top4-reyes-brothers': 'ref-real-gallery.mp4',
    'v3-top5-enzo-moretti-maid': 'ref-real-nuannuan-dante.mp4',
    'v3-top6-ellis': 'ref-real-leonardo-homesafe.mp4',
    'v2-05-draven': 'ref-emochi-fireplace.mp4',
    'v2-08-wraith-armory': 'ref-emochi-homecoming.mp4',
    'v2-09-conrad-beg': 'ref-zeta-ex.mp4',
    'v2-11-ellis': 'ref-zeta-reality.mp4',
    'v2-12-room315': 'ref-real-room315-old.mp4',
}
ROLES = {'dominic': 'v3-top2-dominic-slaughter', 'reyes': 'v3-top4-reyes-brothers'}
STYLES = ['dev'+n for n in '002 003 004 005 006 007 008 009 010 017 019 026 056 057 063 078 087 092 094'.split()]


def approved_files():
    """Build the allowlist independently of any staged JSON or local workspace."""
    paths = PLACEHOLDERS | {'public/afterglow-logo.png', STUDIO, ENDINGS, RECEIPTS}
    for actor in ROLES:
        paths.add(f'examples/out/demo-{actor}.mp4')
        paths.update(f'examples/media/demo-{actor}{suffix}' for suffix in ('.jpg','-raw.mp4','-raw-strip.jpg'))
        paths.update(f'examples/public/{kind}-demo-{actor}.jpg' for kind in ('thumb','strip'))
    for key, video in REFERENCES.items():
        paths.update({'examples/media/'+video, f'examples/public/thumb-ref-{key}.jpg'})
    for key in STYLES:
        paths.update(f'examples/media/ending-{key}.{ext}' for ext in ('jpg','mp4'))
    return paths


ALLOW = approved_files()


def bilingual(text):
    zh, en = text.split('\n\n')
    if ('\n' in zh+en or not re.search('[一-鿿]', zh) or
            not re.search('[a-zA-Z]', en) or re.search('[一-鿿]', en)):
        raise ValueError('Expected one Chinese paragraph and one English paragraph')


def verify_samples(blobs):
    if any(blobs[name] for name in PLACEHOLDERS) or json.loads(blobs[RECEIPTS]) != {}:
        raise ValueError('Placeholders and the receipt ledger must be empty')
    seed = json.loads(blobs[STUDIO])
    if set(seed) != {'rev','roles','exports','references'} or type(seed['rev']) is not int or seed['rev'] != 0:
        raise ValueError('Unexpected review state in seed')
    refs, roles, films = seed['references'], seed['roles'], seed['exports']
    if ([r['id'] for r in refs] != list(REFERENCES) or len({r['category'] for r in refs}) != 10 or
            len({sha256(blobs['examples/media/'+r['video']]).digest() for r in refs}) != 10):
        raise ValueError('Expected ten distinct reference types and videos in curated order')
    for ref in refs:
        if (ref['video'] != REFERENCES[ref['id']] or
                set(ref) != {'id','title','category','competitor','audience','platforms','video','meta','hook','match'} or
                set(ref['match']) != {'character','direction','remakePrompt'}):
            raise ValueError('Unexpected reference fields or video '+ref['id'])
        bilingual(ref['match']['remakePrompt'])
    if [r['id'] for r in roles] != list(ROLES) or [f['role'] for f in films] != list(ROLES):
        raise ValueError('Expected the two demonstration projects')
    for role, film in zip(roles, films):
        key = role['id']
        ref = ROLES[key]
        clip, = role['clips']
        if (role['notes'] or role['history'] or role['post'] or film['decision'] or
                clip['at'] is not None or film['at'] is not None or
                film['id'] != 'demo-'+key or film['file'] != 'demo-'+key+'.mp4' or
                clip['file'] != 'demo-'+key+'-raw.mp4' or
                not (clip['id'] == film['clip'] == role['clip'] == 'shot-'+key) or
                not (clip['referenceId'] == film['settings']['referenceId'] == ref) or
                not (role['refAd'] == film['settings']['referenceFile'] == REFERENCES[ref])):
            raise ValueError('Unexpected review state or broken links for '+key)
        bilingual(clip['prompt'])
    library = json.loads(blobs[ENDINGS])
    if library['version'] != 1 or [r['id'] for r in library['items']] != STYLES:
        raise ValueError('Expected all 19 ending styles')
    for row in library['items']:
        stem = 'ending-'+row['id']
        if (set(row) != {'id','file','poster','name','category','label','spec','duration','archived','featured'} or
                row['file'] != stem+'.mp4' or row['poster'] != stem+'.jpg' or row['duration'] <= 0):
            raise ValueError('Unexpected ending fields or media '+stem)
        bilingual(row['spec'])
    for name in ALLOW:
        if name.endswith('.mp4') and blobs[name][4:8] != b'ftyp':
            raise ValueError('Expected an embedded MP4, not a pointer: '+name)
        if name.endswith('.jpg') and not blobs[name].startswith(b'\xff\xd8'):
            raise ValueError('Expected an embedded JPEG: '+name)
    for path in (STUDIO, ENDINGS):
        if re.search(r'(?i)workspace/|\.private/|[?&](?:utm_\w+|token|signature)=|ROAS|投放|签收|运营|台账', blobs[path].decode()):
            raise ValueError('Review private data in '+path)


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
    verify_samples(blobs)
    for name in CODE | {STUDIO, ENDINGS}:
        body = blobs[name].decode('utf8')
        if re.search(r'(?i)(?:/(?:users|home)/[\w.-]+/|[a-z]:\\users\\[\w.-]+\\|https?://(?!127\.0\.0\.1[:/]|localhost[:/]|www\.w3\.org/)[\w-]+\.[a-z]{2,}|(?:gh[pousr]_|sk-)[\w-]{24,}|-----BEGIN [\w ]*PRIVATE KEY-----)',body):
            raise ValueError('Review path, external URL or credential in '+name)
    print('Verified staged paths, hashes, 2 films, 10 references, 19 endings and text rules:',len(blobs),'files.')


if __name__=='__main__':
    try:
        verify()
    except (ValueError, KeyError, OSError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
