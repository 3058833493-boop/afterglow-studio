# Afterglow Studio 一键复制模板

版本 1.0 · 正式版 · 2026-12-21

这些是工作台发给 Agent 的制作要求和给 BB 的镜头写作骨架。这里不保存账户凭据、私人素材、模型内部指令或历史剪贴板。每条参考的翻拍原文、每款片尾的动效说明和实际镜头记录另存于本机，路径见下文。

只改一条时，复制后直接改文字再发给 Agent。要更改以后每次的默认要求，让 Agent 修改对应小节的文本块、更新版本号，刷新工作台再试复制。保留小节编号、英文键名和代码围栏。页面只读取下列六个文本块，不执行其中的代码。文件、版本、时间码、意见编号与签收命令由工作台生成，修改模板不会改动历史版本。

## reference · 模仿参考 → 复制提示词

按参考 ID 读取 `workspace/data/studio.json` 里 `references[].match.remakePrompt`。没有原文时，按开场、角色、结构等字段生成基础简报。以下要求在每条简报后出现。「写建议」保存在该条参考的 `notes`，追加在最末尾，清空后停止附带。

```text
先看参考视频，拆出开场钩子、人物动作和转场节奏。按目标角色改写，给出分镜、每镜纯画面英文提示词和中英对照文案。优先复用现有原片。只把缺少的画面交给 BB，字幕、气泡、Logo、声音和片尾由后期完成。
```

## bb · Agent 为 BB 准备单个镜头

只在确需生成且已获授权时，由 Agent 按分镜填写方括号，删去不适用的要求，逐镜提交。此段供 Agent 读取，不会原样附加到一键复制的文案。动作写到具体秒数，优先使用任务已定规格。实际提交原文与版本记录见 AGENTS.md。

```text
Use [approved first frame] as the exact first frame. Keep [character, facial features, wardrobe, hands and props] consistent throughout. [Location, lighting and composition]. One continuous [duration]-second shot, [aspect ratio and resolution], real-time speed. Camera: [framing and motion]. Performance: [time range and precise action]; [next beat]; [end pose for the transition]. Preserve natural breathing, eye focus and anatomical continuity. No identity drift, unmotivated cuts, artificial rain overlay, text, captions, chat bubbles, interface, logos, end card, music or audio.
```

## raw · 人物原片 → 复制改稿

```text
只核对本镜的表演、人物一致性、镜头运动与光影。先判断能否用现有素材解决，确需重生时按意见改写一条纯画面英文提示词。交付干净原片，字幕、气泡、Logo、配乐与片尾留给后期。
```

## final · 成片审阅 → 复制改稿

```text
逐条判断意见属于人物原片、剪辑转场还是后期图层与声音，复用未涉及的部分。保持主体、画风和光影连续，核对动作与声音的衔接。文案简短自然，保持原定受众和品牌语气。
```

## ending · 片尾库 → 一键复制提示词

样式细节来自 `workspace/data/endings.json` 的 `items[].spec`。改某款时按样片 ID 修改该字段，改全库通用要求时改下面这段。片尾单独复制，不自动写入意见汇总。

```text
只借用参考的排版和动效，按目标片尾时长调整节奏。沿用本片人物、品牌和文案，不把样片画面直接接入成片。保留其余镜头、原声、配乐和帧率。
```

## batch · 意见汇总 → 复制待发意见

```text
按作品和时间码整理反馈，逐条定位到原片、转场、字幕、声音或片尾。合并同一处的重复改动，保留未涉及的部分，分别说明每条意见改了什么、对应哪个新版。
```

## 修改范围与归档

- 改这一次可说「这条只改片尾按钮，人物和配乐都保留」。若不希望下次再带出，直接改粘贴内容，不写入参考建议。
- 改某条参考可说「以后这条参考都保留擦肩回头，其他参考不变」。按参考 ID 保存专属建议或修订翻拍原文。
- 改通用要求可说「以后所有片尾都在最后 1.5 秒保留可读的角色名」。仅修改 ending，另存旧版，检查新复制结果。不要把片尾要求传给 BB。
- 每次正式交接后，由 Agent 将实际需求和提交给 BB 的最终镜头词记入本机任务目录。缺少原始提交记录时标明“仅摘要”，不从成片推断原文。复制动作本身不留剪贴板快照，也不会启动生成、扣费或签收。
