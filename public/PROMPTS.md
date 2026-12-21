# Afterglow Studio 一键复制模板

版本 1.7 · 正式版 · 2026-12-22

这些是工作台发给 Agent 的制作要求和给 BB 的镜头写作骨架。这里不保存账户凭据、私人素材、模型内部指令或历史剪贴板。翻拍稿和本机镜头修改保存在 `workspace/data/studio.json`。片尾说明在 `workspace/data/endings.json`。使用 `python3 -B tools/archive_prompts.py` 可在本机保存可回查的副本。

只改一条时，复制后直接改文字再发给 Agent。要更改以后每次的默认要求，让 Agent 修改对应小节的文本块、更新版本号，刷新工作台再试复制。保留小节编号、英文键名和代码围栏。页面只读取下列十三个文本块，不执行其中的代码。文件、版本、时间码、意见编号与签收命令由工作台生成，修改模板不会改动历史版本。

## castScript · 模仿参考 → 复制发给 Agent 选角写脚本

无可用脚本、未指定角色时默认用此模板。以当前选中的参考和稿件为准。一次完成选角与写稿，待作者审稿。

```text
请看完这条参考，拆解前三秒、人物关系、关键动作、镜头衔接和声音节奏。查获授权的 Afterglow 数据看板，结合近 7 天热度和近 3 天增幅，到角色后台核对角色 ID、人设、关系和角色图，再查本机可复用的原片。直接选最合适的角色并写稿，一次交回选角理由、数据日期和人数、带时间码的脚本及中英对照文案。查不到的数据标明未核实，不编造。用已核实的人选，按 AGENTS.md 把角色和翻拍脚本写回当前参考，中文和英文各一整段。写清动作、时长、转场与复用镜头，字幕、气泡、Logo、声音和片尾留给后期。给我审核链接后停下，不生成图片或视频。如果没有能核实的人选，先说明缺什么。

Watch this reference and break down its opening, relationship, key actions, transitions and sound cues. Use authorized Afterglow analytics to compare seven-day popularity and three-day growth. Verify the character ID, profile, relationships and portrait in the catalog, then check local footage for reuse. Choose the best verified match and draft the script in one pass. Return the rationale, data period, audience counts, a timed script and bilingual copy. Mark unavailable metrics as unverified. Follow AGENTS.md to save the chosen cast and the remake brief to this reference as one Chinese paragraph and one matching English paragraph. Cover action, timing, cuts and reused shots. Reserve text, chat, branding, sound and the ending for post. Send the review link and stop before generating images or video. If no cast can be verified, report what is missing.
```

## reference · 仅选角（兼容旧指令）

仅在作者明确要求只推荐、不写稿时使用。页面默认使用 castScript，指定角色后使用 script。「复制纯脚本」只取当前中英文正文。

```text
请看完参考片，找出开场、人物关系和关键动作最适合哪类角色。按本工作区获授权的数据源查 Afterglow 数据看板的「内容维度」，结合近 7 天热度和近 3 天增长筛选人选。到角色后台核对角色 ID、人设、关系和角色图，再查可复用的人物原片。给我首选和合适的备选，简述匹配理由、数据时段和人数，查不到的标明未核实。等我选人，先不写稿、不生成。

Watch the reference and identify who fits the hook, relationship and key actions. Check the Content tab in Afterglow analytics for popular characters over the past seven days and rising ones over the past three. Verify character IDs, profiles, relationships and portraits in the character dashboard, then check for reusable footage. Give me your top pick and any strong alternatives, with reasons, dates and user counts. Flag unverified data. Wait for my choice before writing or generating anything.
```

## script · 模仿参考 → 复制发给 Agent 写脚本

已有人选时可以直接使用。审核稿写回所选参考的 `match.remakePrompt`，中文和英文各一段，空行相隔。带时间码的脚本与逐镜提示词另存到对应制作任务。

```text
请用我指定的人选，核对人设、关系和已有原片。看完参考片，借鉴开场、运镜、切点和转场，写一版带时间码的完整脚本和中英对照文案。把翻拍提示词写成中文一整段、英文一整段，保存回这条参考。写清每镜人物、动作、衔接、时长和可复用素材，把字幕、气泡、Logo、声音和片尾单列为后期要求。按 AGENTS.md 保存当前翻拍稿给我审核。这一步无需给每条参考编写 BB 镜头词，不提交生成。

Use my chosen cast. Verify their profiles, relationships and available footage. Watch the reference, then adapt its hook, camera movement, cuts and transitions into a timecoded script with Chinese and English copy. Save the remake brief to this reference as one Chinese paragraph and one matching English paragraph. Specify the cast, action, transitions, timing and reusable footage for each shot. Keep titles, bubbles, branding, audio and the ending in the edit plan. Save this brief for review per AGENTS.md. No need to draft every BB take. Do not generate yet.
```

## prepare · 仅补写 BB 人物原片词

翻拍稿已经确定，缺少可审核的镜头词。不要改变定稿，更不能直接提交生成。

```text
请保留已定翻拍稿，按当前角色和现有原片核对缺镜。只给缺镜写 BB 的中英对照纯画面词，每镜各一段，写明首尾帧设想、时长、动作、景别与运镜。按 AGENTS.md 写回对应任务和参考，返回原片词审核链接。这一步只写稿，不生成图片或视频。

Keep the approved brief unchanged. Check the cast and available footage, then write one visual-only Chinese paragraph and one matching English paragraph per missing take. Specify opening and closing poses, duration, action, framing and camera movement. Save the shot prompts to the matching task and bind them to this reference per AGENTS.md. Return a review link. Do not generate footage.
```

## produce · 定稿 · 复制发给 Agent 开拍

只为收到制作指令的作品工作。BB 画面词允许留空。下方的首尾帧和分窗规则由页面自动附上。

```text
按下方定稿完成这一条广告。读 AGENTS.md，运行 production_task.py handoff 核对本版人选、脚本、片源和可复用镜头。够用就直接剪。只给缺镜准备 BB 纯画面词，优先用同版手改英文，其次用绑定任务里的词，缺的按稿补写并归档。需要生成时，先按下方规则完成首尾帧审核。确认后跟进 BB 任务至完成，下载原件、验收、登记人物原片。按稿剪辑并加上字幕、气泡、Logo、声音与片尾，质检后作为新版放回成片审阅，发我直达链接。遇到版本、登录或额度问题及时告诉我。

Produce this ad from the approved brief. Read AGENTS.md and use production_task.py handoff to check the cast, source, revision and reusable takes. Edit directly if covered. Only fill missing takes, prioritizing edited English prompts, matching task prompts, then new visual prompts derived from the brief. Archive the prompts. Follow the frame approval rules below before video generation. After approval, track BB jobs to completion, download and verify originals, register the footage, edit and add captions, chat, branding, audio and ending in post. Check the result and return a new review link. Flag any version, login or budget issue.
```

## approve · 人物原片 → 只生成原片

只覆盖已选镜头。不会自动启动 BB。「复制英文」永远只取本镜英文原文。

```text
请打开 Bramble（BB），只处理下列人物原片。先按下方规则生成首尾帧送我确认。获准生成视频后，逐镜使用 BB_PROMPT 标签之间的英文原文，不要提交标签、路径或说明。等待完成，下载并检查原片，登记到「人物原片」并发我链接。先不剪辑。

Open Bramble (BB) for the listed raw takes only. Generate the frame pairs for my review first. Once approved for video, submit only the exact English between each pair of BB_PROMPT tags, without tags, file paths or instructions. Wait for completion, download, verify and register the clean footage, then return the review links. Stop before editing.
```

## frameReview · 每次新拍、补拍和重跑

完整规则附加到整片制作、原片制作、成片改稿和批量交接。单镜改稿只带 raw 小节的简短提醒。请勿把这段直接粘给视频模型。

```text
需要生成多条视频或多个独立镜头时，先列出分工，问作者「单窗口依次做，还是分窗口并行？」同时给出每个窗口可独立复制的完整提示词，写清片名、版本、镜号、人物、场景、首尾动作、规格、依赖和独立输出位置。等答复后再分窗。同一镜头只分配一次，相接镜头先锁定共享帧。
每次在 BB 新拍、补拍或重跑前，先为每镜生成首帧和尾帧两张静图，使用新的文件名，把两张图回填到本版任务镜头的 firstFrame 和 lastFrame，在「模仿参考 → 首尾帧审核」按镜号与版本并排展示，等作者明确确认这对图后才能生成对应视频。用 production_task.py handoff 核对 approvedFrames 中该镜头、图片与版本，待修改或撤回时停止。改图或重跑要重新确认。确认脚本、允许用积分或同意分窗都不能代替确认图片。仅复用已有视频时跳过。模型不支持双帧时先说明并等决定。核对已有任务、授权和参数，不重复提交，不充值。

For multiple videos or independent takes, first ask the author to choose sequential or parallel windows. Include one standalone prompt per window with title, version, shot ID, cast, scene, opening and ending poses, specs, dependencies and unique output. Await the choice. Assign each take once and lock shared transition frames first. Before every new take or retry, generate two stills per shot in BB and show the first and last frames side by side with their shot ID and version. Save each new pair under fresh filenames as firstFrame and lastFrame on the bound take. Use the reference’s frame review panel. Wait for explicit approval of that pair before rendering the corresponding video. Verify this take and image pair in approvedFrames from production_task.py handoff. Stop on a change request or withdrawal. Repeat after changes or retries. Script, budget and window approvals do not count as frame approval. Skip this for reused clips. If dual-frame input is unsupported, ask before changing approach. Check jobs and authorization. No duplicates or top-ups.
```

## parallel · 单独窗口的任务

一窗一份，只能分配本窗口的镜号。任务之间不互写素材、记录或成片。

```text
仅在作者选择分窗后执行。只处理本窗口镜头。先对照角色图和衔接要求，在 BB 生成首帧和尾帧静图，带版本和镜号并排交回主窗口。等作者明确确认本镜这对图，才用两图和下方英文原文生成无字无声原片。重跑或改图需重新确认。依赖其他镜头时先等共用帧，双帧不受支持时报告主窗口。核对授权和任务号，不重复提交、不充值。仅写入本窗口独立目录，交回两帧、原片、任务号和实耗。主窗口统一登记、剪辑。

Run only after the author chooses parallel windows. Handle this take alone. Match the cast and continuity. Generate first and last stills in BB, label the pair by version and shot ID and show it side by side to the lead. Wait for the author's explicit approval of this pair, then use both images and only the English visual prompt to make a silent clean take. Get fresh approval for any change or retry. Wait for a shared frame if dependent. Report unsupported dual-frame input. Check budget and job IDs, never duplicate or recharge. Return both frames, original footage, job ID and cost in this window's own folder. The lead handles registration and editing.
```

## bb · Agent 为 BB 准备单个镜头

只在确需生成且已获授权时，由 Agent 按分镜填写方括号，删去不适用的要求，逐镜只提交英文纯画面段，中文供审核。此段供 Agent 读取，不会原样附加到一键复制的文案。动作写到具体秒数，优先使用任务已定规格。实际提交原文与版本记录见 AGENTS.md。

```text
从[已确认首帧]连续过渡到[已确认尾帧]，保持[人物、面部特征、服装、手和道具]一致。在[场地、光线与构图]中，用[景别与运镜]原速连续拍摄[时长]秒，画幅与分辨率为[规格]。[时间段与具体动作]接[下一拍]，最后停在[衔接姿势]。保留自然呼吸、眼神和肢体连续性，避免换脸、无动机硬切和假雨滴。画面不含文字、字幕、气泡、界面、标志或尾卡，全程无声。

Move continuously from [approved first frame] to [approved last frame] and keep [character, features, wardrobe, hands and props] consistent. In [setting, light and composition], film a continuous [duration]-second take at real-time speed in [aspect ratio and resolution] using [framing and camera movement]. Follow [time range and action] with [next beat], ending in [transition pose]. Preserve natural breathing, eye focus and anatomical continuity. Avoid identity drift, unmotivated cuts and artificial rain. No text, captions, bubbles, interface, logos, end card or audio.
```

## raw · 人物原片 → 复制改稿

只带当前原片的角色、版本、文件、待发意见和输入框中的草稿，按时间排序。单镜复制不签收，批量交接用「意见汇总」。上方「复制原词」只取镜头提示词正文。

```text
只改以上内容，保留原版。每次重拍先给我看本轮首帧和尾帧，等我确认后再生成视频。

Keep the original and change only what I listed. For every retake, show both new stills and wait for my approval before generating video.
```

## final · 成片审阅 → 复制改稿

```text
逐条判断意见属于人物原片、剪辑转场还是后期图层与声音，复用未涉及的部分。保持主体、画风和光影连续，核对动作与声音的衔接。文案简短自然，保持原定受众和品牌语气。

Identify whether each comment concerns source footage, editing and transitions, or post-production layers and sound. Reuse unaffected material. Preserve the subject, visual style and lighting, check motion and sound continuity, and keep the copy short, conversational and appropriate to the audience and brand.
```

## ending · 片尾库 → 选用片尾

样式细节来自 `workspace/data/endings.json` 的 `items[].spec`。改某款时按样片 ID 修改该字段，改全库通用要求时改下面这段。选用后写入当前成片的本版意见，附带片尾 ID、样片与起止时间。复制改稿或汇总待发意见时一并交接。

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

- 改这一次可说「这条只改片尾按钮，人物和配乐都保留」。若不希望下次再带出，直接改粘贴内容，无需在「提意见」里保存。
- 改某条参考可说「以后这条参考都保留擦肩回头，其他参考不变」。在「提意见」里保存这条参考的要求，或让 Agent 修订翻拍原文。
- 改通用要求可说「以后所有片尾都在最后 1.5 秒保留可读的角色名」。仅修改 ending，另存旧版，检查新复制结果。不要把片尾要求传给 BB。
- 每次正式交接后，由 Agent 将实际需求和提交给 BB 的最终镜头词记入本机任务目录。缺少原始提交记录时标明“仅摘要”，不从成片推断原文。复制动作本身不留剪贴板快照，也不会启动生成、扣费或签收。
