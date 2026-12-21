# Afterglow Studio 一键复制模板

版本 1.1 · 正式版 · 2026-12-21

这些是工作台发给 Agent 的制作要求和给 BB 的镜头写作骨架。这里不保存账户凭据、私人素材、模型内部指令或历史剪贴板。每条参考的翻拍原文、每款片尾的动效说明和实际镜头记录另存于本机，路径见下文。

只改一条时，复制后直接改文字再发给 Agent。要更改以后每次的默认要求，让 Agent 修改对应小节的文本块、更新版本号，刷新工作台再试复制。保留小节编号、英文键名和代码围栏。页面只读取下列八个文本块，不执行其中的代码。文件、版本、时间码、意见编号与签收命令由工作台生成，修改模板不会改动历史版本。

## reference · 模仿参考 → 复制提示词

按参考 ID 读取 `workspace/data/studio.json` 里 `references[].match.remakePrompt`。每条中文一整段、英文一整段，空行相隔。复制时给两段各附上对应语言的要求、参考 ID、片源及 `notes` 原文。新参考默认使用 `script`，定稿后由用户单独复制 `approve` 发给 Agent。

```text
先看原片，再按这份提示词起草脚本。核对选角与现有素材，写清每镜动作、时长和后期处理，并给出中英对照的纯画面镜头词。等我确认脚本后再打开 BB。

Watch the reference first and draft a script from this brief. Check casting and available footage. Specify action, timing and post-production for each shot and provide visual-only prompts in Chinese and English. Wait for script approval before opening BB.
```

## script · 新参考 → 复制写脚本提示词

```text
看完这条参考，拆解开场、镜头运动、剪辑节奏、转场、声音和片尾。结合站内数据看板的高热与潜力角色，到角色后台核对人设、关系、开场白和可用角色图。推荐最适合的角色并说明理由，数据不可用时说明缺口。先检查现有人物原片，写一版带时间码的完整脚本和中英对照文案。给出翻拍提示词，中文一整段、英文一整段。缺少的画面逐镜准备给 Bramble（BB）的中英纯画面提示词，明确首帧、动作、镜头与时长。文字、气泡、Logo、声音和片尾留给后期。把草稿放回这条参考，发我审核，确认前不生成。

Watch the entire reference and break down the hook, camera movement, editing rhythm, transitions, sound and ending. Check popular and rising characters in site analytics. Verify their profiles, relationships, opening lines and available portraits in the character dashboard. Recommend the best fit and explain why. Flag any missing data. Review existing footage, then write a timecoded script and bilingual copy. Provide the remake brief as one Chinese paragraph and one matching English paragraph. For each missing shot, prepare a bilingual visual-only prompt for Bramble (BB), specifying the first frame, action, camera and duration. Reserve text, bubbles, logo, audio and the ending for post. Save the draft to this reference for my review and wait for approval before generating.
```

## approve · 脚本定稿 → 复制 BB 提交指令

此指令交给同一对话的 Agent。用户发送后才可按已确认的脚本和授权操作，复制本身不触发提交。

```text
我确认这条参考在本次对话中最后定稿的脚本。请核对定稿版本、首帧和已有原片，按本次授权范围直接打开 Bramble（BB），只提交缺少镜头的最终英文纯画面提示词和对应首帧，检查任务记录避免重复生成。不要提交整段脚本或后期要求。生成后下载原片、验收并剪辑配乐，放回工作台给我审。若无法确认版本、登录或额度，请先告诉我。

I approve the final script for this reference in this conversation. Verify the approved version, first frames and existing footage. Within the agreed scope, open Bramble (BB) directly and submit only the final English visual prompts and matching first frames for missing shots. Check existing jobs to avoid duplicates. Keep the full script and post-production notes out of BB. Download and check the footage, edit and score the video, then return it to the workbench for review. Flag an unclear version, login or budget before submitting.
```

## bb · Agent 为 BB 准备单个镜头

只在确需生成且已获授权时，由 Agent 按分镜填写方括号，删去不适用的要求，逐镜只提交英文纯画面段，中文供审核。此段供 Agent 读取，不会原样附加到一键复制的文案。动作写到具体秒数，优先使用任务已定规格。实际提交原文与版本记录见 AGENTS.md。

```text
以[已确认首帧]为精确第一帧，保持[人物、面部特征、服装、手和道具]一致。在[场地、光线与构图]中，用[景别与运镜]原速连续拍摄[时长]秒，画幅与分辨率为[规格]。[时间段与具体动作]接[下一拍]，最后停在[衔接姿势]。保留自然呼吸、眼神和肢体连续性，避免换脸、无动机硬切和假雨滴。画面不含文字、字幕、气泡、界面、标志或尾卡，全程无声。

Use [approved first frame] as the exact first frame and keep [character, features, wardrobe, hands and props] consistent. In [setting, light and composition], film a continuous [duration]-second take at real-time speed in [aspect ratio and resolution] using [framing and camera movement]. Follow [time range and action] with [next beat], ending in [transition pose]. Preserve natural breathing, eye focus and anatomical continuity. Avoid identity drift, unmotivated cuts and artificial rain. No text, captions, bubbles, interface, logos, end card or audio.
```

## raw · 人物原片 → 复制改稿

```text
只核对本镜的表演、人物一致性、镜头运动与光影。先看能否复用现有素材，确需重生时按意见改写中英对照的纯画面提示词。交付干净原片，字幕、气泡、Logo、配乐与片尾留给后期。

Review only performance, character continuity, camera movement and lighting in this shot. Reuse available footage where possible. If regeneration is necessary, revise the visual-only prompt in Chinese and English. Deliver clean footage and leave captions, bubbles, logos, music and the ending for post.
```

## final · 成片审阅 → 复制改稿

```text
逐条判断意见属于人物原片、剪辑转场还是后期图层与声音，复用未涉及的部分。保持主体、画风和光影连续，核对动作与声音的衔接。文案简短自然，保持原定受众和品牌语气。

Identify whether each comment concerns source footage, editing and transitions, or post-production layers and sound. Reuse unaffected material. Preserve the subject, visual style and lighting, check motion and sound continuity, and keep the copy short, conversational and appropriate to the audience and brand.
```

## ending · 片尾库 → 一键复制提示词

样式细节来自 `workspace/data/endings.json` 的 `items[].spec`。改某款时按样片 ID 修改该字段，改全库通用要求时改下面这段。片尾单独复制，不自动写入意见汇总。

```text
只借用参考的排版和动效，按目标片尾时长调整节奏。沿用本片人物、品牌和文案，不把样片画面直接接入成片。保留其余镜头、原声、配乐和帧率。

Borrow only the layout and motion of the sample, adapting the timing to this ending. Use the current characters, branding and copy. Keep the sample itself out of the final cut. Preserve all other shots, original sound, music and frame rate.
```

## batch · 意见汇总 → 复制待发意见

```text
按作品和时间码整理反馈，逐条定位到原片、转场、字幕、声音或片尾。合并同一处的重复改动，保留未涉及的部分，分别说明每条意见改了什么、对应哪个新版。

Group feedback by video and timecode. Locate the relevant footage, cut, captions, audio or ending. Combine duplicate requests, preserve unaffected parts and report what changed for each note and which version contains the fix.
```

## 修改范围与归档

- 改这一次可说「这条只改片尾按钮，人物和配乐都保留」。若不希望下次再带出，直接改粘贴内容，不写入参考建议。
- 改某条参考可说「以后这条参考都保留擦肩回头，其他参考不变」。按参考 ID 保存专属建议或修订翻拍原文。
- 改通用要求可说「以后所有片尾都在最后 1.5 秒保留可读的角色名」。仅修改 ending，另存旧版，检查新复制结果。不要把片尾要求传给 BB。
- 每次正式交接后，由 Agent 将实际需求和提交给 BB 的最终镜头词记入本机任务目录。缺少原始提交记录时标明“仅摘要”，不从成片推断原文。复制动作本身不留剪贴板快照，也不会启动生成、扣费或签收。
