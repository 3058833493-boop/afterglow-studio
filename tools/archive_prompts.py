"""Snapshot local creative templates without reading clipboard contents or publishing media."""
from datetime import datetime, timezone
import hashlib
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import studio


def block(text):
    # Indented Markdown also keeps embedded links and markup inert on preview.
    return '\n'.join('    ' + line for line in str(text).splitlines())


def archive():
    state = studio.read()
    templates = studio.safe(studio.STATIC, 'PROMPTS.md').read_text(encoding='utf8')
    references = [r for r in state.get('references', []) if (r.get('match') or {}).get('remakePrompt')]
    endings = studio.local_endings()
    digest = hashlib.sha256(templates.encode()).hexdigest()[:12]
    now = datetime.now(timezone.utc)
    text = [
        '# 本机提示词存档',
        f"工作区修订 {state.get('rev', 0)} · 模板 {digest} · {now.isoformat(timespec='seconds')}",
        f"翻拍原文 {len(references)} 条，片尾说明 {len(endings)} 款。此文件只供回查，不参与页面加载。",
        '本快照只含通用模板、已保存的参考原文和片尾说明。它不记录剪贴板或 BB 实际提交。修改默认要求请编辑 public/PROMPTS.md。',
        '## 通用模板原文', block(templates), '## 翻拍原文'
    ]
    for ref in references:
        text += [f"### {ref['id']}", block(ref.get('title', '')), block(ref['match']['remakePrompt'])]
    text.append('## 片尾说明')
    for entry in endings:
        text += [f"### {entry['id']}", block(entry['name']), block(entry['spec'])]
    folder = studio.confined(studio.WORK / 'prompt-archive')
    folder.mkdir(exist_ok=True)
    path = studio.safe(folder, now.strftime('%Y%m%d-%H%M%S-%fZ') + '-PROMPTS.md')
    with path.open('x', encoding='utf8') as stream:
        stream.write('\n\n'.join(text) + '\n')
    print(path.relative_to(ROOT), len(references), 'references,', len(endings), 'endings')


if __name__ == '__main__':
    archive()
