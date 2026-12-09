# 内容供应运行手册

## 仅指定YouTube视频的元数据发现（YOUTUBE-EXACT-001）

已配置YouTube来源可在`rightsPolicy`中增加`allowedVideoIds`，仅支持1–2个互异的11字符视频ID，`externalSourceId`仍为官方频道ID。无此字段沿用最新feed；有此字段直接调用官方videos.list，绝不先抓整频道再过滤，非法值不会回退feed。每次请求最多当前页limit与剩余配置ID中的较小数量，异常/重复返回ID拒整页，频道不符或不满足原门禁的指定条目不生成候选，也不替换成其他视频。

当前runner一次提交一页。limit=1时下一次运行从持久游标继续第二ID，末页重置为null，后续可重新核验。源配置/有序ID列表或发现模式更换后，旧游标会在网络前报错；在明确核验并保存新配置时显式重置该来源cursor，不删除历史候选来绕过冲突，不手工改生产库。通过既有所有者配置流程处理；本任务未提供自动配置脚本或执行真实重置。

缺失/下架/非公开的指定元数据可返回空页并推进进度，下一轮仍可重试，不表示已核实删除原因。实际API请求需服务端Data API key并消耗平台配额；`estimatedCostMicros=0`仅沿用本适配器的现金成本字段，不表示无API配额消耗。测试全部fake，未使用真实key或配额。

精确ID不是处理/发布授权。只验证元数据时使用现有dry-run或discover-only入口并保留其他门禁，不切换自动处理/发布模式。将真实来源设为enabled/verified之前仍须落实具体取得渠道、署名、操作与受众范围；不得把本实现当作VideoEle两条已获准接入。不同CEFR需单项审核；历史稳定key为小写，单份列表拒大小写碰撞，跨来源既有身份需在实际导入前另查。

## 待确认系列建议（MEDIA-SERIES-006）

既有白名单 RSS/LR 播客发现结果可在候选详情的结构化 `metadata.mediaSeriesSuggestions` 保存最多一条 `unconfirmed` 提示；缺少可靠结构 ID/title 时为 `[]`。RSS 使用真实 feed/channel 元数据，LR 必须有合法 itunesId+feedTitle，混合目录仅作来源证据。视频 channel 或相似标题不会自动形成系列，当前不新增 playlist 抓取。建议生成不新增网络请求、抓取范围或费用，也不写 draft/contentHash、媒体目录、字幕或学习证据。

检查 `sourceStableKey`、`mediaStableKey`、外部身份、public HTTPS证据、季集和 warnings；`feed_may_be_mixed`、`playlist_may_be_curated` 或 `metadata_conflict` 均需人工核实。未知季集为 null，0 是有效值，不推断全季/完结。确认后才使用现有所有者 media 系列写入流程：核对证据，先审阅/dry-run，再按 expectedRevision/幂等键受控写入；跨系列移动同时提供双方 revision。不能把候选 status 直接改成 confirmed 来绕过应用用例。

重复发现仍按原候选身份去重，不为旧候选自动回填/替换建议；历史回填需要独立受控任务。取消、source cursor/revision 冲突或旧 candidate generation 不得提交迟到结果。新建议不授予审核/发布资格，原权利、内容/教学/结构审核、hash/revision 与资产门禁仍独立执行。本轮验证只用fake和本地PGlite；无真实采集或生产目录写入。工程记录见[006交接](../reviews/MEDIA-SERIES-006.md)。

## 范围

每日发现从已启用且权利状态为 `verified` 的白名单来源创建候选。[ADR-0010](../adr/0010-reviewed-article-auto-publication.md) 在个人 Alpha 授权范围内允许符合来源策略的文章通过独立双维度审核、结构校验和受保护配置后自动发布。

当前媒体工作流也有依赖受保护开关的 `auto-publish` 路径，校验来源权利、西语内容审核、中文教学审核、结构、revision/hash 和可播放性。[ADR-0008](../adr/0008-content-led-learning-and-automated-ingestion.md) 与 [AGENTS.md](../../AGENTS.md) 对每日媒体发布仍要求所有者显式发布。媒体自动发布的实现与规则存在差异。下文的开关及参数记录代码路径，实际启用情况以受保护环境的配置为准。

GitHub Actions 使用 UTC `03:17` 运行，对应 Asia/Shanghai 每日 `11:17`。同一 ref 使用 concurrency 互斥，前一次运行结束前不会启动第二个运行；主分支中每日内容任务的超时配置为 180 分钟，覆盖文章与媒体的处理、审核、托管和报告。

## 命令

```powershell
pnpm content:pipeline -- discover --source <stable-key> --limit 1 --dry-run
pnpm content:pipeline -- process --source <stable-key> --limit 10
pnpm content:pipeline -- cleanup --limit 100
pnpm content:pipeline -- report --limit 100
```

`discover` 兼容 `pnpm content:acquire` 的显式 `--source` 用法。生产运行应使用受保护的 `DATABASE_URL`、供应商密钥和 GitHub Environment；本地与 CI 测试只使用 fake source/provider。

文章日流水线使用 `CONTENT_ARTICLE_AUTO_PUBLISH_KILL_SWITCH=true` 作为受保护 Environment 的显式发布门闩。缺失或非 `true` 时，`auto-publish` 在 CLI 入口直接 fail closed；`disabled`、`discover-only` 和 `review-only` 不受此门闩影响。该变量表示发布开关已由维护者明确置于可运行状态，不代表绕过来源权利、双审核、结构校验或 CAS 门禁。

媒体每日运行使用 `pnpm content:media-daily -- --mode <disabled|discover-only|review-only|auto-publish>`。自动发布目标按类型独立计算：`CONTENT_MEDIA_VIDEO_DAILY_LIMIT=10` 和 `CONTENT_MEDIA_PODCAST_DAILY_LIMIT=10`，合计目标为每天 10 条视频和 10 条播客；未显式设置环境变量时 CLI 也默认使用总计 20、视频 10、播客 10。将受保护 Environment 的 `CONTENT_MEDIA_VIDEO_DAILY_LIMIT` 设为 `0` 可暂停每日视频发现、处理、托管和发布，同时让播客按独立额度继续运行；workflow 会跳过 yt-dlp/PO Token 与视频托管步骤。恢复时将额度设为正数。`CONTENT_MEDIA_SOURCE_LIMIT` 仍限制单来源，最大 50。`auto-publish` 还要求受保护 Environment 的 `CONTENT_MEDIA_AUTO_PUBLISH_KILL_SWITCH=true`，缺失或非 `true` 时 CLI fail closed。

当 `CONTENT_MEDIA_REQUIRE_BILINGUAL_SUBTITLES=true`（生产默认值）时，流水线会先为无字幕或单语字幕的授权媒体创建临时音频，使用配置的 ASR 生成时间轴，再用 MiniMax 逐句翻译为简体中文；临时音频在成功、失败、取消和超时后删除。当前 revision 的双语门禁要求至少一个合法时间轴，且每句同时有西语原文和中文翻译。新发布的视频和播客还须通过已审核片段和完整词级时间轴门禁；缺少字幕、只有单语字幕或翻译不完整的候选会记录 `MEDIA_BILINGUAL_SUBTITLES_REQUIRED`，不计入视频/播客完成数。该门禁不会把无字幕候选伪装成已完成，也不会绕过 ASR、翻译或审核流程。报告返回 `publishedByType` 和 `targetDeficitByType`，用于区分两类缺口；数据库配额计数同样只统计已发布正式媒体版本中完整双语时间轴的条目，不统计历史无字幕版本。

生产媒体转写配置使用受保护的 GitHub Environment 变量/secret：`CONTENT_MEDIA_PROVIDER_MODE=live`、`CONTENT_MEDIA_STT_PROVIDER=minimax|openai`、`CONTENT_MEDIA_TRANSLATION_PROVIDER=minimax`，默认使用 MiniMax ASR；只有显式设置 `CONTENT_MEDIA_STT_PROVIDER=openai` 时才切换到 OpenAI。默认 provider 需要 `MINIMAX_API_KEY`，显式切换 OpenAI 时需要 `OPENAI_API_KEY`。OpenAI 使用 `OPENAI_TRANSCRIPTION_ENDPOINT` 与 `OPENAI_TRANSCRIPTION_MODEL`；MiniMax ASR 使用 `MINIMAX_TRANSCRIPTION_API_ENDPOINT`（默认 `https://api.minimax.cn/v1/speech_to_text`）和 `MINIMAX_TRANSCRIPTION_MODEL=asr-1.0`。`CONTENT_MEDIA_ASR_MAX_DURATION_MS`、`CONTENT_MEDIA_ASR_MAX_ASSET_BYTES`、`CONTENT_MEDIA_ASR_MAX_COST_MICROS` 和 `CONTENT_MEDIA_ASR_MIN_CONFIDENCE` 控制单条媒体的时长、临时文件大小、预算和最低置信度，默认时长上限为 60 分钟。默认临时媒体上限为 50 MB；超过转写 provider 输入限制的音频会在临时目录内转换为 48 kbps 单声道 MP3，转换后的文件仍必须不超过 25 MB。默认测试使用 `CONTENT_MEDIA_PROVIDER_MODE=fake`，不会请求收费 Provider。缺少 live provider 凭据时 `auto-publish` fail closed，不会把候选或审核通过计为正式发布。

已托管的 Bunny 视频在字幕回填时使用带 ETag 校验的分块 Range 下载，避免长视频单次下载中断；每个分片仍需通过响应范围、大小和媒体类型校验后才会合并，失败时不会生成或发布不完整音频。

播客迁移到 Bunny 时，`scripts/migrate-podcasts-to-bunny.ts` 会先按节目名称从固定的官方公开 RSS 解析并匹配当前集数，再使用新 enclosure；Charlas Hispanas 与 Hoy Hablamos 的 Blubrry enclosure 通过各自官网公开下载代理，LearnCraft Spanish 使用官方 Libsyn feed，A hombros de gigantes 使用 RTVE feed，No Hay Tos 与 El Dollop 使用各自 Simplecast feed。候选必须通过 source host allowlist、HTTPS、MIME、大小、解码时长、Bunny 内容哈希和浏览器播放/seek 校验；无法从标题或文件名证明是同一集时会回退到现有 Language Reactor URL，仍失败则保留失败状态。该迁移仍要求 `MEDIA_AUDIO_HOSTING_CONFIRM=I_HAVE_AUTHORIZATION`，并支持 `MEDIA_AUDIO_STABLE_KEY` 单条 canary，不会因 feed fallback 绕过来源权利或直接发布。

该命令只选择 `youtube`、`podcast-rss` 或已登记的 `language-reactor` 的 `enabled=true`、`rights_status=verified` 来源，并在报告中显式列出因权利未验证而跳过的媒体来源。媒体来源的配额顺序固定为 Language Reactor YouTube mix（`t_yt_mix_es`）→其他视频→Language Reactor podcast mix（`t_pd_mix_es`）→其他播客；`t_pd_mix_es` 的 API 返回类型是 `AUDIO_FILE`，因此只能生成播客候选，不能伪装为视频。`language-reactor` 只允许已验证的西语视频/播客目录和其来源策略中指定的 API、媒体主机；适配器不会从页面或 API 响应扩大 allowlist。音频资源会逐跳校验 HTTPS、重定向目标 host、MIME 和大小；失败会记录稳定的脱敏原因码（例如 `RESOURCE_HOST_NOT_ALLOWLISTED`、`RESOURCE_CONTENT_TYPE_UNSUPPORTED`、`RESOURCE_REQUEST_FAILED`），不会记录完整媒体 URL。若授权目录使用 CDN/跟踪重定向，必须先在来源策略中明确登记所有预期跳转 host，并重新运行来源策略校验。

每个媒体来源的 discovery 请求有 180 秒硬超时（包含授权音频的大小/MIME 探测和播客 artwork 查询）；超时会在报告中记录 `MEDIA_SOURCE_TIMEOUT` 并继续后续已授权来源，保留该来源游标，不会把未完成 discovery 当作成功或发布。候选下载、ASR、翻译和审核不共用 discovery 超时；每个候选默认有 15 分钟处理超时，可由受保护变量 `CONTENT_MEDIA_CANDIDATE_TIMEOUT_MS` 调整。媒体候选审核默认以 2 个候选并发运行，可由受保护变量 `CONTENT_MEDIA_REVIEW_CONCURRENCY` 调整（限制为 1-10）；每个候选仍独立完成内容、教学、结构审核和 CAS。分类 `daily-limit` 是本次运行的处理上限，不是保证可发现或可发布的数量；视频还必须先完成 Bunny MP4 托管门禁和双语字幕门禁。

文章候选审核默认以 2 个候选并发运行，可由受保护变量 `CONTENT_ARTICLE_REVIEW_CONCURRENCY` 调整（限制为 1-10）。发现、准备、双维度 MiniMax 审核、最多一次修订和发布仍按候选保持 revision/hash CAS；单个候选失败会记录脱敏错误并继续同批其他候选。并发只解决吞吐，不减少任一审核维度，也不把 `discovered`、`prepared` 或 `reviewed` 计为 `published`。

新视频发布时，YouTube URL 仅保存为来源与 provenance；公开播放资产必须先经 yt-dlp/ffmpeg 处理、上传 Bunny Storage + Pull Zone，并通过 MP4、SHA-256、字节数、CDN HEAD 与浏览器播放/seek 校验。没有 `bunnyVideoAsset` 的视频候选只能停留在审核或托管准备阶段，不能通过媒体 publisher；已存在的旧 official embed 不因迁移脚本成功而自动宣称已转为 Bunny。

媒体自动发布的托管步骤会先按 Asia/Shanghai 自然日统计正式 `published` 视频，再从所有当前 revision 已通过三维审核、仍为 draft 且没有 `bunnyVideoAsset` 的视频候选中按 `last_activity_at` 只取当天剩余缺口。审核前已存在的候选仍可在本次运行中托管；不能用运行开始时间排除它们。仅在人工单次回填需要限制时间窗口时，才显式设置 `MEDIA_VIDEO_HOSTING_SINCE`。

词级选框回填使用 MiniMax 的 `timestamp_level=word`，只接受 provider 返回的真实词级时间片，并要求词面与字幕偏移逐词匹配；匹配失败时保持无自动选框，不使用均分时间估算。

`MEDIA-WORD-003`（2026-10-18）：每日 live 媒体管线现在对 MiniMax ASR 显式请求 `timestamp_level=word`，由 media 纯领域分组函数把 provider 词时间戳转成句子级字幕和精确词级 offsets，随候选草稿进入审核/发布门禁；非词级/多词元/重叠/越界响应会让该候选 fail closed（`MEDIA_TRANSCRIPTION_FAILED`/`provider-response-invalid`），不再发布平均分配的估算时间轴。纯文本 provider（如 OpenAI）仍走原文本回退但不会产生词级时间轴。评审/修订模型输入投影掉 words，发布草稿与 contentHash 仍覆盖完整词级时间轴。另注意：当前每日管线发布的播客播放资产仍可能引用外部 signed/动态广告 URL（与库内历史播客已托管 Bunny 不一致），签名过期、网络不可达或 rendition 变化会导致播放失败或与词级时间轴漂移；修复流程是先用 `scripts/backfill-media-word-timings.ts` 生成词级回填草稿（`media_transcript_backfills`）、独立复核后 `scripts/publish-media-subtitle-backfill.ts --stable-key` 版本化发布；若元数据时长与实际音频不符，再用 `scripts/correct-media-duration.ts --duration-ms` 发布时长修正版本；最后把同一份精确音频上传自有 Bunny CDN 并 CAS 更新当前版本 audio asset（参照 `scripts/migrate-podcasts-to-bunny.ts` 的托管门禁）。2026-10-18 已按此流程修复 5 条播客（详见 [`MEDIA-WORD-003` 交接](../reviews/MEDIA-WORD-003.md)）。

### YouTube PO Token provider（每日 workflow 默认）

每日 workflow 在 auto-publish 或 `media_canary_only` 模式安装 `bgutil-ytdlp-pot-provider==2.0.0`，并启动 `brainicism/bgutil-ytdlp-pot-provider:2.0.0` 容器。容器端口只绑定 runner loopback `127.0.0.1:4416`，yt-dlp 显式选择 `youtubepot-bgutilhttp` 并指向 `http://127.0.0.1:4416`，避免误选需要本机源码 checkout 的 script provider；视频下载使用 yt-dlp 官方当前推荐的 `mweb` player client，不需要账号或 cookies。服务启动失败时 job fail closed，job 收尾时删除 provider 容器。若改用专用 self-hosted runner，必须安装 Docker 并允许 runner 用户访问 Docker daemon。

PO Token 只用于 YouTube 客户端请求验证，不等于来源许可或下载授权；候选仍必须满足既有权利状态、审核、Bunny 资产和发布门禁。YouTube 可能继续对特定 IP、视频或格式返回拒绝，因此 token provider 不保证所有下载成功。插件在 yt-dlp PO Token Guide 中列为 featured provider，但并非 yt-dlp 官方项目的一部分。版本升级需同时核对插件和容器兼容性，并先执行单个已授权候选 canary。

单视频 canary：手动运行 `Daily content acquisition` workflow，勾选 `media_canary_only`。该模式按审核资格顺序最多尝试 10 个当前 revision 三维审核通过、仍为 draft 且尚无 Bunny 视频资产的候选，遇到年龄限制、区域或格式拒绝时记录脱敏错误并继续；只在第一条成功通过托管流程后停止，因此最多托管 1 条。它跳过文章阶段、媒体发现/审核/自动发布、候选 cleanup 和 report。结果写入 workflow summary，包含成功候选 ID、检查数量、上传来源、托管成功/失败数，并明确标记 `publication=skipped`。没有候选成功时 job 失败；canary 成功后仍需核对 Bunny HEAD 与浏览器播放/seek，之后再用普通 workflow 恢复日常发布。年龄/登录门槛代表 YouTube 访问限制，PO Token 不会绕过这些门槛。

本地 Windows 验证需使用同一 Python 环境安装 yt-dlp 与插件，并运行 Docker Desktop provider：

```powershell
python -m pip install --upgrade yt-dlp bgutil-ytdlp-pot-provider==2.0.0
docker run --rm --detach --name bgutil-ytdlp-pot-provider --publish 127.0.0.1:4416:4416 brainicism/bgutil-ytdlp-pot-provider:2.0.0
```

本地候选处理完成后停止该容器：

```powershell
docker rm --force bgutil-ytdlp-pot-provider
```

只有在授权来源明确要求账户身份时，才考虑临时 cookies。不得通过 cookies 访问未授权内容。cookies 只作为临时 yt-dlp 输入，脚本会复制到临时目录、任务结束删除，不写入数据库、候选 metadata、日志或仓库。

本地 Windows 运行：

```powershell
$env:MEDIA_VIDEO_COOKIES_FILE = 'C:\secure\youtube-cookies.txt'
$env:MEDIA_VIDEO_HOSTING_CONFIRM = 'I_HAVE_AUTHORIZATION'
pnpm exec tsx scripts/host-video-candidate-to-bunny.ts <candidate-uuid>
Remove-Item -LiteralPath $env:MEDIA_VIDEO_COOKIES_FILE
```

若授权方直接提供原始 MP4，可在本机对单条已审核候选使用 `MEDIA_VIDEO_LOCAL_FILE`；脚本只复制该文件到临时目录进行 ffmpeg、哈希、Bunny HEAD 和 Chrome 播放/seek 校验，绝不删除原始文件：

```powershell
$env:MEDIA_VIDEO_LOCAL_FILE = 'C:\secure\authorized-video.mp4'
$env:MEDIA_VIDEO_HOSTING_CONFIRM = 'I_HAVE_AUTHORIZATION'
pnpm exec tsx scripts/host-video-candidate-to-bunny.ts <candidate-uuid>
Remove-Item Env:MEDIA_VIDEO_LOCAL_FILE
```

每日 workflow 也可从专用 Linux self-hosted runner 读取授权 MP4。先将每个文件明确对应到数据库中的候选 UUID，并放入 runner 专用目录，文件名必须为 `<candidate-uuid>.mp4`。在 GitHub repository variables 中设置 `CONTENT_MEDIA_RUNNER_LABELS=["self-hosted","linux","x64","content-media"]`（标签必须匹配已注册的专用 runner），并在 `content-production` Environment variables 中设置 `CONTENT_MEDIA_AUTHORIZED_ASSET_DIR` 为该 runner 上的素材目录。workflow 只把文件传给当前 revision 三维审核通过、仍为 draft 的对应候选；缺失文件才回退到既有 yt-dlp 路径。批处理拒绝单文件变量，避免同一个 MP4 被错误复用于多条候选。上传仍经过完整 FFmpeg、SHA-256、Bunny HEAD 和浏览器播放/seek 校验；源文件不删除。self-hosted runner 未配置时继续使用 GitHub-hosted runner 与原有 yt-dlp 处理。

GitHub Actions 使用受保护的 `content-production` Environment secret。不要把 cookies 文件提交到仓库或粘贴到 issue/聊天；先在本地生成一次 base64 文件，再通过标准输入写入 secret：

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes('C:\secure\youtube-cookies.txt')) | Set-Content -NoNewline 'C:\secure\youtube-cookies.b64'
Get-Content -Raw 'C:\secure\youtube-cookies.b64' | gh secret set YOUTUBE_COOKIES_B64 --repo laurenzhong/Spanish --env content-production
Remove-Item -LiteralPath 'C:\secure\youtube-cookies.b64'
```

配置后先用 `limit=1` 的 `review-only` 或单候选托管 canary，确认候选带有 `bunnyVideoAsset`、Bunny HEAD 与浏览器播放/seek 校验通过。媒体 `auto-publish` 的授权边界见上文「范围」。若 cookies 未配置、过期或格式不正确，流程会稳定失败关闭；不会把审核通过、托管失败或候选数量计为正式发布。

Readlang 页面来源使用 `adapter_type=readlang-links`、`source_kind=article-site`，`external_source_id` 必须精确为 `https://readlang.com/es/links`，`rights_status=verified`，并在 `rights_policy` 保存 `readlang-links-v6.json` 的 `policyVersion`、164 个精确 URL 快照和授权证据。v6 将已授权的 100 个 `https://readlang.com/library/<id>` URL 放在快照队列首位；其余精确 URL 仍完整保留。文章全局配额会先分配给该 Readlang 来源，再分配给其他文章 RSS 来源；这不会把 `https://readlang.com/es/library` 页面本身扩展为新的授权范围。该适配器只读取快照 URL；页面新增 URL 或主机前不得自动采集。v6 的 `automatedPublication.enabled=true` 只表示这些精确 URL 已获所有者授权进入分阶段自动发布；仍必须通过 MiniMax 内容/教学审核、结构校验、revision/hash CAS 和显式 publisher，不能按 host 扩大抓取范围。

Readlang 入口目前由客户端渲染，适配器在先读取入口 HTML 后，只允许请求同站固定的 `https://readlang.com/api/popularDomains?language=es&limit=50`，再把返回的域名/路径逐条套用既有快照 allowlist；不会把 API 返回内容当作新的授权来源。每个外部页面有 15 秒超时和正文大小限制。候选仍须通过正文提取和结构校验。来源目录请求失败时保留已存游标。

策略快照中已经明确列出的非首页 URL 会优先于 API 返回的域名首页尝试，其中 Readlang library URL 优先于其他精确快照 URL；这只改变已授权 URL 的处理顺序，不增加 host、路径或自动发现范围。仍需通过正文结构、语言、哈希和审核门禁后才能进入发布流程。

Readlang 游标到达或超出本次链接列表尾部时从头开始。扫描到尾部且本轮没有候选时，下一轮也从头开始。跳过的链接因此能在后续轮次重试。达到候选限额时只推进到第一条未访问的链接，取消的运行不会提交游标。候选去重和审核发布门禁继续由现有链路执行。

## 首次受控运行

1. 对一个 YouTube、播客 RSS 和文章 RSS 来源分别执行 `discover --dry-run`，核对数量、重复、权利和估算成本。
2. 去掉 `--dry-run`，每类 `--limit 1`，确认候选进入审核库且没有自动发布。
3. 在候选页面完成内容与教学审核，再显式发布一个版本。
4. 重复相同范围，确认游标、候选和版本幂等，没有新增重复费用。
5. 执行 `cleanup`，确认过期草稿和临时资产被删除；删除失败必须保留为可重试状态。

## 故障处理

- Language Reactor 存在单条格式无效的记录时，发现仍按原页长度推进，符合来源门禁的其他节目可正常入候选库。目录响应结构错误和非空页全部无效分别记录 `LANGUAGE_REACTOR_DIRECTORY_INVALID`、`LANGUAGE_REACTOR_DIRECTORY_ITEMS_INVALID` 并保留游标。
- 来源缺少共享媒体处理授权记录时，候选可保留元数据。需要新转写或翻译的候选在写处理记录前按 `MEDIA_PROCESSING_NOT_AUTHORIZED` 跳过；Actions 摘要中的 `processingNotAuthorized` 是本轮跳过数。已有共享记录仍须经过处理用例的实时校验。发布产出以正式目录为准。
- `content-production` 的 `LANGUAGE_REACTOR_PODCAST_MEDIA_PROCESSING` 保存已确认的结构化处理许可。每日任务仅将有效的共享许可登记到现有启用、已核验的 Language Reactor 播客来源，并核对转写和翻译供应商均为 MiniMax。没有配置此变量时，音频主机登记保留已有许可。撤销处理许可时，应先清除环境变量，再撤销来源或清除其处理许可。
- 手动运行可用 `podcast_daily_limit` 限制北京时间当日的播客发布总量。小范围生产验证可将其设为当天已发布数加一，并关闭文章阶段。只有新增正式版本且播放数据通过双语与词级校验，才算验证通过。
- 已删除且存储引用已清空的产物不再进清理队列。并行清理已完成另一份相同删除请求时，当前请求不增加成功或延后数。

- 429、5xx、网络超时：保留游标，修复来源或限流后重试；不要手工推进游标。
- 权利、鉴权或 Schema 错误：停止该来源并修复配置，不盲目重试。
- 预算耗尽：停止媒体处理，只保留元数据候选和脱敏报告。
- 清理失败：保留 artifact 为 `failed`/`delete-pending`，下一次 `cleanup` 重试；不要把“请求删除”报告为已删除。
- 大面积来源失败、连续失败或数据库不可用：暂停生产 Environment，保存 `runId` 和错误码交给维护者。

## 日志与隐私

### 2026-10-15：Bunny 上传 401 的区域配置纠正（OPS-CI-001）

run `38704586687`（北京时间 16:17）在播客自动发布阶段两次报告
`bunny-storage-upload-401`，发布 0。它来自 Daily content acquisition，
并非 Lucía 主动消息 workflow。

GitHub `content-production` 的 `BUNNY_STORAGE_REGION` 当时为 `storage`，
而项目本机配置为新加坡 `sg`。用相同本机 zone/password 对官方端点做只读
GET 对照：`storage.bunnycdn.com` 返回 401，`sg.storage.bunnycdn.com`
返回 200；没有读取或输出目录内容。北京时间 **16:54** 已将该 GitHub
Environment 变量更新为 `sg`，并回读确认。没有更换 secrets、上传文件或
手动重跑收费媒体流程；没有修改产品代码或数据库。

此验证不能证明不可读取的 GitHub secrets 与本机相同，也不能代替远端 PUT
上传验证。下一次自然调度应核对 401 是否消失与实际发布结果；若仍报 401，
需再核对同一 Environment 的 `BUNNY_STORAGE_ZONE_NAME` 和
`BUNNY_STORAGE_PASSWORD`，不能把账户 API key 与 Storage zone password
混用。不要在日志或聊天里输出密钥。

该 run 同时记录 ASR 不符合资格、审核响应无效和音频获取失败；本次只修
区域配置，其他错误仍需分别定位，不可将配置修正报告为完整流程恢复。

报告只允许包含 `runId`、来源 stable key、步骤、状态、数量、耗时、稳定错误码和估算成本。禁止输出数据库 URL、API key、完整媒体 URL、正文、字幕、音频或长期签名播放地址。诊断记录使用内部 ID 和脱敏 metadata。

### 2026-10-19：每日流水线退出码约定（OPS-CI-002）

用户收到 main `68e2b0f` 的失败邮件，对应 **Daily content acquisition**
run `39225780831`（北京时间 16:51 开始，约 30 分钟）；同日 Lucía 定时任务
6 次调度全部成功，并不是 Lucía 故障。该 run 的媒体 auto-publish 阶段实际
发布 2 条播客，但 `changesRequested=4`、`rejected=1`；旧逻辑把审核结果也
算作运维失败（`mediaOperationalFailure`），自 10-12 起每天以同样方式失败。

新约定：`media-daily` 的 auto-publish 只在两类运维信号下退出 1：出现
`scope="source"` 的失败（来源不可读、已发布数量无法统计等），或本次运行
确实审核了候选但当天一条都没有发布（审核/provider/发布链路整体失效）。
目标缺口、`changes_requested`、`rejected` 和候选级可重试错误只保留为
`status="partial"`，并写入步骤 summary（现在同时输出
`reviewed / approved / changesRequested / rejected / … / sourceFailures`），
由下一次运行重试或补充来源。判定理集中在纯函数 `dailyMediaRunFails`
（`run-daily-media-pipeline.ts`）并由单测锁定。

不得把该约定理解为“内容已达标”：缺口仍然存在（当前播客约 2/10）。
若连续多天 `published` 为 0，或 `sourceFailures > 0`，仍需人工排查来源、
权利、provider 或存储配置。本次只改退出码与可观测性，未改每日配额、
来源白名单、审核维度或发布门禁，也未手动 dispatch 媒体流水线。

合并与回放复核：实现 Commit `d42ff1e`，PR
[#79](https://github.com/laurenzhong/Spanish/pull/79) 于北京时间 **22:19**
合入 main（merge `7d4fc7b`）。用失败 run `39225780831` 的真实 auto-publish
JSON 负载回放合并后的 `dailyMediaRunFails`：7 reviewed / 2 published /
4 changesRequested / 1 rejected / 6 candidate failures / 0 source failures
→ `false`，即同一运行在新约定下不再以失败退出。下一次自然调度仍需核对
退出码 0 与 summary 中的 `podcastDeficit`。

## 发布门禁

生产候选发布器与媒体 repository 都要求有效片段和完整的 provider 词级时间轴。双语译文齐全但缺词级时间戳的历史播客草稿仍须通过来源处理授权后重新转写，再按新 revision 审核。MiniMax live 路径收到纯文本时记录无效供应商响应，停止该次转写。历史正式播客若实际音频长度短于末段字幕，必须先在同一授权音频上生成合法时间轴，再在正式新版本中修正该时长。

发布前必须重新校验 candidate revision/hash、来源权利、审核维度、内容版本和播放/阅读资产有效期。任何自动化成功都不等于发布成功；撤下必须移除公开投影和语料索引，保留必要审计记录。
