"""Snapshot local creative templates without reading clipboard contents or publishing media."""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import studio
from production_task import reference_entries


def block(text):
    # Indented Markdown also keeps embedded links and markup inert on preview.
    return '\n'.join('    ' + line for line in str(text).splitlines())


def archive():
    state = studio.read()
    templates = studio.safe(studio.STATIC, 'PROMPTS.md').read_text(encoding='utf8')
    entries = list(reference_entries(state))
    references = [r for r in entries if (r.get('match') or {}).get('remakePrompt')]
    draft_rows = []
    for ref in entries:
        match = ref.get('match') or {}
        draft = match.get('bbDraft')
        if draft:
            draft_rows.append(('手改词记录', ref['id'], draft))
        for task in ref.get('productionTasks', []):
            shots = [{key: shot.get(key) for key in ('id', 'name', 'firstFrame', 'lastFrame',
                      'seconds', 'model', 'promptZh', 'prompt')} for shot in task.get('slots', [])
                     if shot.get('kind') == 'video' and (shot.get('prompt') or shot.get('promptZh'))]
            if shots:
                draft_rows.append(('任务镜头', ref['id'], {
                    'taskId': task['id'], 'updatedAt': task.get('updatedAt'),
                    'archived': bool(task.get('archived')), 'shots': shots}))
    endings = studio.local_endings()
    digest = hashlib.sha256(templates.encode()).hexdigest()[:12]
    now = datetime.now(timezone.utc)
    text = [
        '# 本机提示词存档',
        f"工作区修订 {state.get('rev', 0)} · 模板 {digest} · {now.isoformat(timespec='seconds')}",
        f"翻拍原文 {len(references)} 条，片尾说明 {len(endings)} 款。此文件只供回查，不参与页面加载。",
        '本机快照含通用模板、参考原文、已保存的镜头词和片尾说明。历史和待核对稿仅供回查，不代表已审核或已提交。快照不读取剪贴板。修改默认要求请编辑 public/PROMPTS.md。',
        '## 通用模板原文', block(templates), '## 翻拍原文'
    ]
    for ref in references:
        match = ref['match']
        text += ['### 翻拍稿', block(ref['id']), block(ref.get('title', '')),
                 block('V' + str(match.get('remakeRevision', 1)) + ' · ' +
                       str(match.get('remakeFor') or match.get('character') or '')),
                 block(match['remakePrompt'])]
    text.append('## BB 镜头词存档')
    for kind, ref_id, info in draft_rows:
        text += ['### ' + kind, block(ref_id), block(json.dumps(info, ensure_ascii=False, indent=2))]
    text.append('## 片尾说明')
    for entry in endings:
        text += ['### 片尾', block(entry['id']), block(entry['name']), block(entry['spec'])]
    folder = studio.confined(studio.WORK / 'prompt-archive')
    folder.mkdir(exist_ok=True)
    path = studio.safe(folder, now.strftime('%Y%m%d-%H%M%S-%fZ') + '-PROMPTS.md')
    with path.open('x', encoding='utf8') as stream:
        stream.write('\n\n'.join(text) + '\n')
    print(path.relative_to(ROOT), len(references), 'references,', len(endings), 'endings')


if __name__ == '__main__':
    archive()
