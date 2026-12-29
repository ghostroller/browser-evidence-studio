# 本机 HTTP API

[本机 stdio MCP](mcp.md) 的 27 个工具通过内部客户端调用同一服务。工具发现不签发授权，`GET /v1/capabilities` 也不代表当前任务已获得这些权限。普通授权的 `GET /v1/state` 可指定 `view=identities`，在 32 KiB 响应上限前只保留项目标识与名称、录制摘要、授权会话和页面身份、按现有顺序最多 20 项可见执行标识。页面只含目标、代际、来源站点与同范围内的父页标识。执行列表未列全时 `validationsTruncated` 为真。省略该参数时保留原响应契约。

授权会话中的 `about:blank` 可作为建页或从入口执行的锚点。只对明确获准的 pageId 和 targetId 返回代际。身份视图省略 origin，完整状态和 pages 保留固定 URL 与空标题，不返回该页正文、弹窗、父页等详情。空白页没有业务来源。快照、保存点及非导航输入在执行前复核页面的 HTTP(S) 来源。针对空白页，快照返回 403，保存点与输入作业以 403 失败。普通 HTTP 导航仍须持有 page-act 并指向获准的 HTTP(S) 地址。

交付专项授权查询会返回服务端签发的 `deliveryBinding`，含环境、可选示范、环境配置修订、项目修订和该修订下的布尔值 `requiresLoginCheck`。MCP 在准备脚本前对照授权文件。旧服务缺少绑定或登录检查标志时拒绝交付，原 HTTP 提交字段不变。HTTP 和 MCP 启停执行都要核对任务、执行页、当前租约与导航代际，页面关闭后由可信端停止。

## 本机 Agent 测试版

在独立 checkout 执行 `pnpm run start:agent:test`。只使用该工作树 output/local-agent-test，忽略外部 BES_DATA。此目录会保留测试资料，首次为空。仅在这里准备合成项目、登录环境和示范。不要复制真实连接或 profile。默认启动及打包版均无此入口。

用户明确许可的一次性教程测试可在未打包的 `pnpm run start` 进程中将 BES_TUTORIAL_TEST_ROOT 和 BES_DATA 同时指定为同一个绝对数据目录，并用 BES_TUTORIAL_TEST_RUN 指定项目最新已封存人工示范 ID。不要持久化这些环境变量。仅列出该项目，工具须同时传 --project 和 --run。启动服务后十分钟内可申请该示范的只读教程授权，各授权另有十分钟有效期。此入口不能查看会话、签发通用任务授权或导出固定任务。

以该目录 connection/agent-connection.json 的 Bearer 请求 /v1/health，核对 instanceId 和 localAgentTest=true。仅受信任的本机原生客户端可用同一 Bearer POST /v1/local-agent，禁止 Origin 和 Sec-Fetch-Site。每次 JSON 带 instanceId、action，除 projects 外必须指定 projectId。成功读取响应 result。

- projects 返回未归档项目 id/name，禁止默认选首项。tutorial 返回最新已封存示范绑定和临时授权，可带 runId 防止目标变化。继续按下文 tutorialLatest 和 tutorialPage 读取。不会写入或使用人工 tutorial-access.json。
- task 按 capabilities 签发 local-test 授权，支持 materials-read、materials-edit、history-read、results-read、handoff-export、page-read、page-act、page-create、execute。8 小时或 10000 次操作，以先到为准。示范另走 tutorial，10 分钟或 2048 次。沿用每实例 128 份授权上限。复用有效授权，撤销后停止。
- 浏览器任务先用 session 获取当前项目已打开的会话与页面。核对目标后 task 附 sessionId、profileId、leaseEpoch、pageIds 和精确 origins。写操作与执行会按既有流程移交 Agent 控制权。执行仍需已登记目录和固定资料。后续普通 HTTP 请求带 authorizationId，保留幂等键、作业归属、取消和目标检查。
- handoff 带 authorizationId、revisionId、contentHash，要求同项目的测试授权包含 materials-read 与 handoff-export。只导出固定交接包。
- 不自动登录、开关录制、答复人工接管、确认实现映射、接受结果、放行浏览器系统权限或清理原件。旧单次验证启动授权不对 HTTP 开放，测试 Agent 使用 execute。浏览器工作台配对、Node 所有者和安装版流程不变。


## 2026-12-29 · 读取最近封存的人工示范

在 Electron 选择目标项目，打开“任务授权”，核对开始时间，点“授权 Agent 读取最近一次已封存示范”。不需要打开登录环境、勾选内容、预览、标字段、固定资料或生成交接包。按钮单独授予 tutorial-read，10 分钟、2048 次操作，仅限本实例、本项目、本轮。已有 history-read、materials-read 不自动获得这项权限。可在同一面板撤销，已保存的副本不会随撤销删除。

授权时按创建时间倒序选同项目已封存的 demonstrate，排除 validate、未封存、中断及不可读记录。同一时间按录制 ID 倒序。若面板显示的轮次已经变化，拒绝授权并提示重新核对。后续新录制不会替换这次授权的目标。当前用户专用的 connection/tutorial-access.json 记录最近一次教程授权的项目、实例、录制、创建与封存时间、授权 ID 和到期时间，不含 Bearer。新授权更新此入口，不自动撤销旧授权。只向与它同目录的可信 agent-connection.json 指定的当前本机实例发送请求。重启或撤销后旧入口不可用。

两个查询均为同步 POST，沿用 Bearer、JSON 请求体及每次操作的权限检查。每个响应最多 32 KiB。

1. 向 `/v1/projects/{projectId}/query/tutorialLatest` 提交 `{authorizationId}`，返回绑定的 instanceId、projectId、runId、createdAt、sealedAt。核对任务和授权入口，若不一致应停止。
2. 向 `/v1/projects/{projectId}/query/tutorialPage` 提交 `{authorizationId,instanceId,runId,sealedAt}`。首请求从零开始组装与手动默认预览一致的 bes-tutorial/1。返回身份字段、snapshotId、sha256、totalBytes、offset、nextOffset、data。逐页将 data 从 Base64 解码为最多 22528 个字节，下一请求加上同一 snapshotId 和 offset=nextOffset。仅 nextOffset 为 null 时结束。必须校验每页身份、偏移和摘要一致，拼接后核对总字节及 SHA-256，再按 UTF-8 解析 JSON。
3. 每个实例保留最近一个教程快照，最多 32 MiB，最长 10 分钟。另一次首请求会替换旧快照，避免并行发起多份读取。409 时丢弃残页并重新核对同一授权；403 时停止，不能借用其他项目或会话。超预算会失败，不能将残页当成完整教程。

包含按原时间排列的步骤、采集缺口、讲解文字与前后两秒的候选动作、订单响应投影和可追溯引用。沿用界面上限，最多 20000 步、检查前 256 个响应、每组最多三行样值。保留截断、不可用和真空值的差异。只读已保存的转写，不访问原音或补转，不暴露完整请求、原始输入、登录环境或页面控制。业务文字和样值仍可能敏感，须按用户范围保管。Skill 附带 scripts/tutorial.mjs，可在本机直接完成上述读取与防覆盖保存。

## 2026-12-28 · 固定资料按需读取

已授权的 materials-read 客户端读取固定版本 materialCollection 时，单项超出请求预算会收到 id 和 readStatus=use-materialEntity，字段另有 exampleCount。继续按 nextCursor 读其余条目。POST /v1/projects/{projectId}/query/materialEntity 使用相同授权和 kind=revision、revisionId、contentHash、collection、entityId，支持 requirements、fields、checkpoints 和 annotations。字段可另传从零开始的 exampleIndex 单独取一条样例。每次 maxBytes 范围 1024 至 28672。按 offset 顺序分别解码 data 的 base64 字节，跟随 nextCursor 作为下次 cursor，在累计达到 totalBytes 后按 UTF-8 解析一次 JSON。游标绑定版本、集合、实体和样例，授权仍须有效。在线读取不需要传入音频。

## 开发试跑与停止

只有本机所有者试跑可在启动进程显式设 BES_TRIAL_DIRECT_POPUPS=1。Puppeteer 核对起始 targetId 后才允许同一浏览器上下文中由该目标直接打开的新页面，不接纳既有页面、其他来源或孙页面。默认关闭，HTTP 和普通工作台参数无法开启。受信脚本仍需逐页核对站点、身份及停止条件。

未打包 Electron 可由本机所有者通过 `pnpm run start` 单次发起开发试跑。仅在该进程指定 BES_TRIAL_ROOT（等于绝对 BES_DATA）、BES_TRIAL_RUN（已封存示范，沿用其项目和环境）、BES_TRIAL_DIR（新建的受信绝对脚本目录）、BES_TRIAL_URL（不含用户名、密码、查询和片段的 HTTPS 起点）和 BES_TRIAL_HASH（按 fingerprintWorkflow 文件顺序对 [相对路径, SHA256] 二元组数组的紧凑 JSON 取 SHA256）。使用空输入，创建 .claimed 后不可重放。启动前和快照执行前分别核对指纹。只在空闲实例从新页执行，结束后尝试封存独立录制；失败查看运行与录制各自状态。禁止将这些变量持久化或从网页、HTTP 请求构造。该入口运行已审查的受信 Node 脚本，本身不保证脚本只读。

受信项目目录没有 workflow.json 时，使用唯一 collect.mjs 或 collect.js 的 collect(page,input)，也接受订单评测约定 run.mjs 的 run({page,input})。仅复制单个文件，依赖和结果不进入快照，独立启动使用 import.meta.main 分支动态导入 Puppeteer。原清单优先。所有者可同时省略版本及哈希，在线 Agent 权限不变。开发返回值不证明来源。停止时附件缺失或校验不符会记录 gap 并返回 interrupted，调用方检查 status。其他写入、停止失败仍然阻断。

## 开发资料固定（2026-12-28 修订）

固定资料正文沿用原哈希。发布和读取摘要可含 sourceIssues，按 recording、checkpoint、annotation、field、example 和标识定位未核实来源，unavailable 表示读取异常。此元数据仅供提示，不作为来源证明。新绑定、具体历史读取仍查权限和来源。浏览器按项目读取已有资料正文，原件查询仍要求同项目已封存。目录跳过无法确认归属或损坏的录制，列表仅代表可用项。封存中或正在录制不能发布。原有严格发布回执恢复仍需原条件。


## 2026-12-13 历史选取的文本预览

获得项目回放授权后，`webReplaySelection` 在原有身份核对与结构完整性检查后可附带 `preview`。它来自所选时刻的 SourceModel，限允许的纯文本元素，最多 120 个 UTF-16 代码单元。`status=present` 同时给出 `text` 和 `truncated`，空字符串保留。脱敏值返回 `redacted`，其余不可预览的节点返回 `missing`。旧响应没有该字段时保留历史引用。该短文本不参与证据判定，不读取表单值、定位属性或回放框架传入的文字，不增加新授权或写入入口。

## Node 本地 owner 控制（B3 开发模式）

Node 入口另提供同源 `POST /owner/session` 和 `POST /owner/rpc`，不是业务 Agent `/v1` 的替代别名。前者接收当前实例与本地终端一次性票据，后者使用内存 Bearer、精确实例头和 `{instanceId, method, body}`。精确 Host／Origin／Fetch Metadata、请求体预算、方法白名单和字段检查全部适用；请求不能自报可信主体，也不能把普通工作台 token 升级为 owner。

完整输入／输出契约为 [node-owner.ts](../src/contracts/node-owner.ts)。能力包括项目／专用环境创建、录制／封存／中断恢复、明确启动和停止固定版本执行、读取真实数据集尝试并生成报告、签发或撤销项目回放授权及退出。页面操作须绑定实际 page／target／generation；会话关闭／中断恢复使用 project／profile／session／lease，避免伪造已消失的页面。

`executionMode=cooperative-dev-test` 仅由显式本地启动启用。`inputIsolation=none`、`physicalInputExclusive=false`、`interferenceDetection=partial`、`humanHandoff=unsupported` 同时显示并保存到对应环境元数据；逻辑控制权不意味着物理鼠标键盘隔离。没有标志时启动拒绝；直接内部构造的默认执行能力也保持禁用。旧 Electron 工作台及其 Agent 权限不随此模式改变。

owner 票据 60 秒、会话最多 15 分钟；撤销／到期取消受其控制的启动或执行并撤销派生工作台访问。不可保存票据／Bearer 到 URL、构建或日志。owner 状态返回的是本地控制投影，当前整列表无分页，客户端上限 2 MiB；不能把它描述成已有 B1 预算保证的资料读取接口。

宿主能力事实见 `src/contracts/host-capabilities.ts`，Node owner 的 capabilities 与 browser client 的 backend 使用同一来源；不是新的权限授予接口。未知／缺失 backend 启动失败，不自动猜为 Electron。Electron companion 的 nativeEmbedding 指后端能力，当前 browser surface 仍无原生嵌入。

## 浏览器工作台连接（B1，2026-09-30）

此入口与下文的业务 Agent `/v1` API 是不同权限主体。`pnpm run start:workbench` 使用隔离 Electron companion；B3 的 `pnpm run start:node --dev-cooperative-input` 使用独立 Node／Chromium 开发实例。普通 Electron 客户端不额外开放工作台监听。Vite 使用受控同源代理，不开放通用跨域 CORS 或任意可信 UI dispatch。

工作台使用 `POST /workbench/session` 交换一次配对票据、`POST /workbench/rpc` 调用显式方法、`POST /workbench/events` 读取认证后的 SSE。可信 Electron 主窗口正常 UI 明确选择项目与权限，票据／会话绑定实例和项目；短期凭据仅在内存中使用，不放 URL、构建产物或日志。关闭、隐藏、最小化或重载配对窗口会撤销关联授权。新的正常配对先撤销该签发器的旧授权，不能以两次正常配对冒充同时有效的多用户会话。精确 Host／Origin、过期和主体校验同时适用于事件流。

- `project-metadata`：项目摘要读取与名称／简介修改
- `project-materials`：增加真实资料编辑／发布、目录和同项目 sealed 来源读取；初始化工作副本／目录修补仍是写语义
- `project-workbench`：显式增加同项目只读执行结果；旧 metadata／materials 会话不静默升级
- `project-replay`：再显式增加同项目sealed历史窗口与历史节点核验；旧三种grant均不静默增加回放能力

可信桌面与已授权的浏览器资料编辑器可为 `materialCollection` 单页指定至多 128 KiB，按 UTF-8 实际字节和游标读取工作副本、固定版本中的长备注。浏览器资料请求仍限 64 KiB，响应仍限 256 KiB。其他分页方法及业务 Agent 的集合预算上限仍为 28 KiB。

资料方法、输入和预算见 `src/contracts/browser-materials.ts`；结果的八方法白名单见 `src/contracts/browser-results.ts`：`projectExecutions`、`execution`、`executionItems`、`datasetBatches`、`datasetRecords`、`executionReports`、`executionReport`、`executionReportItems`。结果页本身不提供执行启动、生成报告或人工判定。历史 DOM 回放由 B2 的独立授权模块提供；执行／报告生成由对应宿主的可信控制入口提供，不能由旧工作台 grant 越权调用。

结果列表及读取复用真实 `ProjectExecutions`，核对项目／执行、固定绑定、报告 hash 和条目身份。损坏、缺失和预算不足返回错误，不折叠为空结果。投影去除宿主环境路径、批次文件路径和原始异常；业务 JSON 值、缺失字段语义及来源引用保持，不承诺对任意业务值做通用敏感信息识别。原始异常详情保留在对应宿主的本地证据中；Node 用户不被指引到不存在的 Electron 页面。结果请求上限16 KiB；有界集合1–28 KiB／1–100项，详情响应另限64 KiB。组合权限不提高旧 metadata 请求上限；资料请求仍有独立64 KiB限制。

B4 将编辑／发布的提交后 taskChanges 统一到共享领域服务，并补齐 Node 资料变更的 SSE 失效通知。SSE 是重新读取提示，不是业务结果或 exactly-once 提交收据；订阅者应在原授权范围内权威回读。重试同一发布 operationId 保留同一固定版，事件可重复，CAS 冲突不发成功事件。

B2新增 `webReplayBundle` 与 `webReplaySelection` 两个只读方法，输入绑定project／replayId／generation／精确ReplayPosition，选取另带nodeId；后端从原始SourceModel重建frame与mirror scope，并拒绝不完整元数据／结构缺口。回放包只含有界离线事件与已验证归档资源，16 MiB总输出／8 MiB事件窗／8 MiB资源／128唯一资源；这不扩大旧方法预算。撤销／取消在返回前重新核验，已开始的部分归档IO不能保证抢占停止。

回放壳由额外独立loopback origin只提供固定 `/replay.html`，没有业务API、代理、资源id路由或凭据。管理端通过精确origin／window及实例／回放／代际消息向壳传包；iframe不取得HTTP token。不同port隔离DOM/storage而不隔离按host匹配的Cookie；当前认证是内存Bearer，未来改Cookie需重审。正常Electron路径仍保留自己的隔离partition；两端复用播放器控制核心。具体证据见 [B2记录](refactor-handoffs/BROWSER-FIRST-B2-20260930.md)。

启动、实际验收和未支持范围以 [重构计划](browser-first-refactor-plan.md)及当前交接为准；接口已存在不等于所有真实用户路径均已通过。

## 工作区与管理服务（2026-09-29）

以下是可信 UI 编排，不自动成为公开 HTTP 写路由。create/update/manageProject、create/update/manageProfile 和 settleManagementDependencies 使用 revision/operationId 与完整依赖；归档、停用、恢复保留身份与历史。空对象移除先核验无依赖。materialCatalog/manageMaterialCatalog、setWorkingMaterialDraft 和 copyMaterialDraft 管理 sidecar；workingMaterialDraft 在服务锁中返回稳定当前副本。materialEntity 返回精确对象及字段所属需求 ID，materialDraftDiff 比较副本与来源，materialDiff 包含 taskBrief。

publishMaterialDraft 接受 operationId；materialPublicationStatus 返回 not-started/prepared/manifest-saved。重试只恢复该操作清单，不能把 manifest 已保存的失败当作一次全新发布。prepareMaterialArchive 读取真实录制状态，UI 显式结束所列录制后才固定。字段 examples 为可选附加例证，原 target 保持首例证语义；无元素注释为 bindingStatus=none，不编造引用。

createMaterialDraft 的可选 operationId 同样使用预先持久化的创建回执；新建/派生的 UI 在创建、设置当前、打开成功前保留该 ID，重试不能生成第二个副本。回执按项目、作者和 baseRevisionId 匹配。快捷项目/环境创建失败时保留同输入的 operationId。

copyMaterialDraft 在同一资料writer内保存内容快照、初始目录名称与回执。目录保存失败时不回报完整成功，重试恢复同一副本；已有副本后来的内容/改名/移除状态保留。可信编辑器按顺序处理名称失焦保存与随后复制/切换/发布，失败的前序保存阻止该次排队动作；未修改的目录输入不产生写入。

可信 UI 的 stopRunner 发送当前 sessionId，并在有录制或启动验收时同时发送 runId/validationId。过期身份拒绝；没有录制时仍撤销浏览器操作 gate、待连接和页面创建任务，等待静默后才交还 human。同会话并发停止共用等待，替代会话不共用旧任务；停止期间不能关闭该会话。

browserCommand 仅由可信 UI 发起，带 sessionId/leaseEpoch 及页面 pageId/targetId/generation。导航停止独立于录制/执行停止。标签、find/zoom、dialog 和 download 命令仍核对当前持有者；普通人工快捷键不绕过检查/Agent 锁。state.session 提供导航能力、加载错误、查找结果、缩放、待处理对话框和下载状态；studio:changed 只通知可信 UI 重读。workflowInputSchema 只从已登记脚本根安全读取有界 schema，支持的标量表单与高级 JSON 使用同一个 input。

## 环境、保存点与 session（2026-09-27 产品主线）

HTTP 仍为 /v1。`state.session` 描述 sessionId/project/profile、可选 recordingId、页面与控制/导航代际；`active` 仅表示当前录制。可信 UI 可在无 Recording/EvidenceStore 时打开环境、人工准备并保留持久状态，再开始业务示范。seal 后 active=null，session 和实时页保留；续录建立新 full snapshot，不因请求 url 改掉现场。换项目/profile 前显式关闭 session。旧 profile.storageRef 保持原 `persist:bes-${projectId}-${profileId}`，不复制活动数据库。

以下是共享服务中的可信 UI 编排命令，不是新增 HTTP 公共路由：

| 命令 | 行为与持久边界 |
| --- | --- |
| `createProfile` / `openEnvironment` / `checkEnvironment` / `saveProfile` / `closeSession` | 创建环境配置、独立打开、只读检查、保留持久状态与关闭。检查时间/来源与 savedAt 分开，保存不推断登录成功 |
| `workingMaterialDraft` | 取得或建立任务工作草稿，不要求用户输入 UUID；新草稿可固定 TaskBrief，旧版本不回填 |
| `captureAndAuthor` | operationId 固定项目、草稿、用途、来源身份和请求指纹；核对来源后采集并关联唯一卡片。可关联的原件只重试关联，关联成功恢复原来的字段取样目的。取消或超时保留部分收据，标记为 interrupted，不能重试关联。保存原件期间不允许取消 |
| `authoringOperation` | 查询指定项目/草稿内原操作的采集与关联状态；响应未知时先查询，不能直接新建采集。旧日志即使已写收据号，重试关联前也核对原件身份和采集结果。明确中断后再次新增使用新编号，显式查询仍使用原编号 |
| `inspect` | 实时 SelectionIntent 含 selectionId；选中源节点先耐久保存，回执绑定页面、导航代际与本次意图。取消/迟到结果不能换掉既有绑定 |
| `previewImplementation` / `confirmImplementation` | 读取登记目录内 implementation.json，以资料 hash/草稿修订/提案 hash 约束确认；只提交技术映射，不改字段含义或来源政策 |

保存点/字段使用同一编辑工作区。发布前冻结当前 dirty 编辑，一次 `editMaterialDraft` 提交卡片、需求、字段和普通注释，关系在同一批内容中合并；`publishMaterialDraft` 使用该保存回执的准确修订，不能在新修订号下重新提交旧 render 的关系。保存失败或冲突时不发布。项目/草稿回执在任何编辑状态副作用前核对归属；旧修订及旧格式本机缓存保留输入并要求先核对，不代表服务端已保存。

历史绑定使用已保存 HistoricalElementRef，实时选择固化当下作为新的现场例证，不把当下节点回填旧 anchor。资料写命令在服务端补齐单一 requirement.dataset 并拒绝矛盾；旧固定版本读取/hash 不做默认补齐。普通说明修改与新绑定来源校验分开，保留、替换和解除绑定有显式语义。

startValidation 的 executionMode 为 current-page-test 或默认 from-start-validation。当前页必须携带匹配的 projectId/profileId/pageId/generation，使用新执行记录保留原 target；从起点总是新建页面，startUrl 可为 HTTP(S)/about:blank，省略则取当前 URL、空 session 为 about:blank。模式和起点写入 run/validation；共享 profile 不等于完整隔离。停止仍绕过业务队列，UI 目标绑定支持 validation 启动转运行的同一身份，旧执行不能停止新执行。旧一次启动 grant 只保留历史审计，当前 HTTP 使用任务授权。


本文描述 `src/main/api/server.ts` 的实现契约。浏览器和工作流效果还需以 `docs/verification.md` 中对应验证为准。API 仅监听动态 `127.0.0.1` 端口，不提供公共 CDP/WebSocket/eval 接口。

## 连接与认证

客户端启动后，在其数据根目录的 `connection/agent-connection.json` 写入 `address`、`token`、`instanceId`、`processId`。开发与发行使用各自数据目录；从客户端显示的位置读取，不猜端口、不搜索真实账号目录。进程退出后删除连接文件；重启生成新 token。

使用 `pnpm run start:agent` 时，可从仓库 `output/dev/latest.json` 找启动摘要、控制台日志、连接文件与生命周期文件路径；关联当前实例的核对方式见 [环境说明](environment.md#供-agent-诊断的开发启动入口)。启动摘要不包含 token，Forge 状态不能代替 `/v1/health`。

所有 `/v1` 请求携带 `Authorization: Bearer <token>`。不要输出、提交或复制 token 到技能或业务代码。Windows 在写入 token 前用新临时文件、移除继承 ACL 并仅授予当前用户访问，再原子替换连接文件；其他系统使用 `0600`。Host 只接受当前回环地址或对应端口的 localhost；Origin 只接受该 API 自身来源。普通本机程序不需要 Origin。无认证返回 401，非授权 Host/Origin 返回 403。

可在已授权的 Node 脚本中这样读取连接，令 `connectionPath` 指向客户端展示的文件：

```js
const { readFile } = await import('node:fs/promises');
const connection = JSON.parse(await readFile(connectionPath, 'utf8'));
const response = await fetch(`${connection.address}/v1/health`, {
  headers: { Authorization: `Bearer ${connection.token}` },
});
console.log(await response.json()); // 不打印 connection 或 headers。
```

## 固定任务交接与实现映射

用户先在可信客户端发布资料版本并签发包含 `materials-read`、`handoff-export` 的项目任务授权，再在“任务授权与撤销”中选定版本和有效授权，点击“准备交给 Agent”。此动作只走可信 UI，不提供 HTTP 导出路由。客户端在数据根的 `projects/<projectId>/handoffs/<id>/` 原子保存 `task.md`、`manifest.json` 和 `access.json`，UI 显示实际路径。固定 `manifest.json` schemaVersion 2 保留项目、`revisionId/contentHash`、各资料集合计数、分页读取契约及 `taskSha256`，不随资料数量展开所有 ID，也不固定容易过期的 cursor。当前实例 ID、授权、连接文件路径及可读取的项目 skill 路径位于运行期 `access.json`；实例或授权变化须重新取得 envelope，不改写旧固定任务事实。文件不含 Bearer、Cookie、profile、截图像素或原始 DOM；自由文本和源正文继续通过授权的有界 API 读取。`taskSha256` 应与 task.md 一致。

新任务从 `access.json` 取得授权 ID 与连接文件路径，读取当前用户专用连接文件，仅在进程内使用 token；先核对 `/health.instanceId`，再以 `{authorizationId,revisionId,contentHash}` 查询 `POST /v1/projects/:projectId/query/materialRevision`。按 `manifest.read.collections` 逐集合调用 `POST /v1/projects/:projectId/query/materialCollection`，请求包含相同固定身份、`kind:"revision"`、`collection`、`limit/maxBytes` 和本次返回的 `cursor`，逐页核对计数；cursor 失效时从固定 revision/hash 重新读取该集合。`history-read` 是独立能力，只有资料权限不能推断可读历史。`/state` 在授权范围内提供当前 session/profile/page/target/generation/lease 身份；不从文件路径或网页内容猜测这些身份。V2 发布不改变 V1 固定任务，候选版本由 `materialDiff` 和 `taskChanges` 明确对照。授权过期、撤销或实例重启后，旧 envelope 不再提供运行权限。

目标从固定资料 `taskBrief` 读取，Project.objective 只是可变摘要；缺失 brief 的旧版本标为未固定。用户说明字段语义，Agent 在登记脚本目录生成普通代码和 `implementation.json`。提案形状为 `{materialContentHash, fields:[{fieldId, outputPath, sourceProof?}]}`，ID 必须来自实际资料。完整来源证明请求结构维护在随包 [workflow.md](../skills/browser-evidence-studio/references/workflow.md#来源证明的完整形状)：dom-text 固定 URL、源字段属性、最近实体属性和输出实体指针，只接受精确字符串显示值；json-record 固定 URL、集合/实体/值指针，不能单独证明页面显示。两者只有显式 pageParameter 可变化，不接受 selector 或转换代码；未知组合不能靠猜类型补齐。应用展示字段、输出路径与来源检查摘要供确认；当前 M1 将技术映射写入新草稿并固定新版本，尚不是独立映射存储。确认时核验原资料内容、提案 hash 与草稿修订。缺映射保持未核验；不得改 dataset/description/valueType/sourcePolicy 来获得通过，也不要求用户手填 proof JSON。

固定资料中的历史引用可通过 `POST /v1/projects/:projectId/query/historicalState`（`authorizationId/position/maxBytes/limit`）、`historicalNode` 和 `historicalLocators`（`authorizationId/target/maxBytes/limit`，定位器可另带 cursor）只读检查。position/target 原样来自固定卡片 anchor 或字段/注释 target；需 history-read，不需 active run 或写 lease，同步返回状态/源节点/有界定位器列表。完整对象及缺失值语义见随包 [API 历史查询](../skills/browser-evidence-studio/references/api.md#固定示范节点与历史定位)，不能把 capabilities 中的操作名称当作完整 schema。

## 请求、任务和控制权

JSON 请求体上限 64 KiB、嵌套上限 32 层，普通 JSON 响应上限 32 KiB。任务结果超过 24 KiB 时保留显式截断提示，转向 run/附件读取。查询参数不接受重复键。成功查询直接返回其对象，证据 `items`/`nextCursor` 不另包一层 `data`。错误使用正确 HTTP 状态及 `{error:{code,message,status}}`。

业务写操作返回 `202 {jobId,status,idempotencyKey}`，表示请求已受理。通过 `GET /v1/jobs/:jobId?authorizationId=<当前任务授权>` 获取 `queued/running/succeeded/failed/cancelled`、结果或错误。任务 job 绑定提交时的授权 ID；读取结果、幂等重试和取消均核对同一授权，撤销或过期后不再回读缓存结果。给重试请求固定 `Idempotency-Key`；同 key 的 HTTP 方法、路径和规范化 JSON 内容必须相同，否则 409。省略时服务器生成并返回 key。每个应用实例最多保留 1000 个任务；任务索引不跨重启保留，持久结果从 run 证据与验收报告恢复。

`POST /v1/jobs/:jobId/cancel` 携带 `{"authorizationId":"<该 job 的任务授权>"}`，快速返回取消请求状态。原任务可在授权撤销或过期后请求安全停止自己的 job；这不授予读取其结果或取消其他任务的权限。`cancellationRequested:true` 不是已经停止；执行器确认后才变为 `cancelled`，停止失败保留实际任务状态和 `cancellationError`。不能据任务超时推断登录或业务执行成功。

checkpoint 的取消绑定该 job，包括仍在服务队列中等待的请求；不会取消另一个正在采集的 checkpoint。已开始采集的任务保留取消前完成的材料，落盘后返回 `cancelled` 及 checkpoint 引用。进入保存阶段后不再中止写入，过晚的取消请求仍可能得到 `succeeded`；写入失败仍为 `failed`，不能当作取消成功。

action 的取消也绑定该 job 的独立信号。HTTP 的 `running` 可能仍在等待服务队列，此时只撤销该请求，不能停止另一条正在执行的操作；实际输入已开始时，须等待所属操作连接静默后才确认取消。真实执行或审计失败仍保留失败状态，不因同时收到取消请求而冒称取消成功。

人工交接启动请求 `requestHuman` 同样按 job 取消。排队或等待操作静默期间取消，不会调用全局停止。进入人工控制后，若授权仍有效，迟到的启动取消保留已接受的 `handoffId` 回执。要结束已成立的交接，使用对应的交接操作。撤销和过期继续阻止结果读取。

验收启动 job 也有独立的取消信号，覆盖服务队列等待、旧 run 封存、新 run 创建、控制权转换和 worker 准备。取消排队中的启动不会停止其他执行，也不会在队列恢复后继续启动。启动 job 成功仅表示获得验收记录；之后停止正在运行的脚本使用当前 run 的 `/stop`，而不是取消已经成功的启动 job。

启动请求携带 `authorizationId/projectId/sessionId/profileId/pageId/targetId/generation/leaseEpoch`、固定资料身份和输入。有活动 run 时须匹配其 runId。两种执行模式都须指向获授权且当前选中的页面。兼容旧 HTTP 请求省略 targetId，从起点执行的旧请求还可同时省略 generation。服务在异步授权前按 pageId 固定缺省身份，进入队列后和封存前后再次核对。已有登录绑定时按绑定入口启动。未绑定时省略 startUrl 会从当前业务页取起点。空白锚点只允许从起点新开页面，须有获准的 HTTP(S) startUrl 或登录绑定入口。不得用后台页授权启动前台页。停止使用当前执行 runId 和原执行页的最新身份，允许执行页在后台或等待人工交接。旧 HTTP 停止请求可省略 targetId，仍须提供 generation。

`assessExecution` 支持按 job 取消。服务在读取批次、来源和提交不可变报告前检查取消或撤权，已发出的读取可能先完成。开始写入前取消不新增报告，作业为 `cancelled`。开始写入后等待实际结果，成功保留报告和回执，写入失败仍为 `failed`。撤权或过期后旧授权不能读取作业或报告。已提交的报告保留，可用有效的同项目结果读取授权查询。

页面写操作要求当前 `leaseEpoch`、相应任务能力与 agent 控制权；只读页面查询不要求交出人工控制权。人工交还控制只能在可信客户端确认，HTTP Bearer token 不能替代人工确认。`/state`、项目、profile、workflow 和 run 发现需要任务授权，并按项目和能力裁剪；`/health`、`/capabilities` 只需实例 Bearer。从 state 读取实际 `sessionId/profileId/pageId/generation/leaseEpoch`；只有当前存在录制或执行时才有可用于实时 run 路由的 runId，不按 URL 或活动窗口猜目标。

普通 pages/snapshot/action/createPage 使用 session 路由，无需 active run；capabilities 的 `pageCommands.session` 明确 `requiresRecording:false` 和路由，`pageCommands.run` 明确 `requiresCurrentRecording:true`。旧 run 实时路由仍严格核对当前活动 run，封存 runId 不能代指 session。HTTP snapshot、checkpoint 和 action 必须携带 `pageId/generation`；checkpoint 仍要求录制。未知页面、过期代际、撤销授权和错误来源被拒绝；授权创建的后台页可以读取和操作，不改变前台选择。切换前台页递增 leaseEpoch，排队写操作在实际执行时重新核验。路径 ID 优先于请求体或查询中的同名 ID。服务继续使用 managed Puppeteer 操作闸门及取消边界；无录制时命令审计进入 session audit，不能写封存 store。

## 路由

[采集任务的脚本交付](script-delivery.md)使用独立授权的 `POST /v1/projects/{projectId}/operations/deliverScript`。Agent 只能向本机授权位置交付单文件，HTTP 仅接收身份和摘要。登记和执行分别授权。

以下路径均在 `/v1` 下；`POST` 为异步业务任务，job 查询与 cancel 由 API 层处理。项目、profile 和工作流目录由可信客户端设置；HTTP 不接受任意全机脚本路径或代码字符串。

| 方法和路径 | 用途 / 请求要点 |
| --- | --- |
| `GET /health`、`GET /capabilities`、`GET /state` | 前两者为实例级最小发现；state 需 `authorizationId` 并按当前任务裁剪 |
| `GET /projects`、`GET /projects/:projectId` | 需任务授权，仅显示授权项目；项目创建/设置由可信客户端完成 |
| `GET /projects/:projectId/profiles` | 需授权，按项目查看命名登录环境；创建由可信客户端完成 |
| `GET /runs`、`GET /runs/:runId` | 需 `history-read`，按授权项目读取；创建由可信客户端完成 |
| `GET /sessions/:sessionId/pages`、`GET /sessions/:sessionId/snapshot` | 无录制也可读取页面登记和有界实时摘要。需 `authorizationId`；snapshot 另带 `pageId/generation`。可省略只读请求的 project/profile，若提供则必须匹配；校验授权 page/target/origin。只读不要求写 lease。对应 `/runs/:runId/pages`、`snapshot` 仅在该 run 当前活动时可用 |
| `POST /sessions/:sessionId/pages` | 需 `page-create`、当前 project/profile/page/generation/lease 及授权来源域；创建后台页并返回新 page/target/generation，不切换前台，不自动开启示范。取消中的创建不会遗留可操作页面；对应 `/runs/:runId/pages` 另要求精确活动 run |
| `POST /runs/:runId/control` | 旧路由保留为拒绝；控制权只由可信客户端管理 |
| `POST /sessions/:sessionId/actions` | `authorizationId/projectId/profileId/pageId/leaseEpoch/generation/type`；需 `page-act`，支持 navigate、click、fill、press、scroll、select。无录制可用；对应 `/runs/:runId/actions` 另要求精确活动 run |
| `POST /runs/:runId/select-page` | 选择已登记页面，回执只含 pageId 和更新后的 leaseEpoch。人工元素检查和暂停/继续人工输入仅在可信客户端界面提供 |
| `POST /runs/:runId/pause-capture`、`resume-capture` | 暂停/继续采集，会形成显式证据缺口 |
| `POST /runs/:runId/checkpoints`、`GET /runs/:runId/checkpoints` | runner/诊断的原始采集收据；保存/读取 `key/title/description/requirementIds` 和材料引用。普通用户创作使用可信 UI captureAndAuthor，不能要求再手工建卡片 |
| `POST /runs/:runId/seal` | flush、核验引用/哈希后封存；封存后原件不可追加 |
| `GET /runs/:runId/summary`、`gaps`、`events`、`artifacts` | 摘要、缺口、时间线、附件元数据索引 |
| `GET /runs/:runId/artifacts/:artifactId` | 有界文本/JSON path 读取 |
| `GET /runs/:runId/artifacts/:artifactId/content` | 显式二进制读取；哈希及 run 内路径校验。原始 checkpoint 截图只允许可信 UI 查看，普通任务授权返回 403；旧未标记截图同样受限 |
| `GET /artifacts/:artifactId?runId=...`、`GET /artifacts/:artifactId/content?runId=...` | 附件读取的同等入口 |
| `POST/GET /runs/:runId/handoffs` | 发起/读取人工交接；请求含 `pageId/instructions/completionCheck/timeoutMs` |
| `POST /handoffs/:handoffId/cancel` | 仅限当前待处理的交接，核对交接页。停止执行中的交接还须提供最新 generation 并匹配执行任务，回执范围同执行停止。人工交还与完成检查由可信客户端界面执行 |
| `GET /projects/:projectId/workflows` | 需 `execute` 授权查询登记流程；登记由可信客户端完成 |
| `POST /validations` | 按项目/session/profile/页面/lease 与 execute 授权启动固定资料的登记脚本；停录后使用此入口，不为启动另录人工示范。执行建立新的 validation run |
| `POST/GET /runs/:runId/validations` | 已有活动 run 的启动/查询入口，启动请求含 `input`；仍需核验路由 run 身份，结果引用实际新 validation run |
| `GET /validations/:validationId` | 执行、指纹、逐需求结果及当前版本是否仍匹配 |
| `POST /projects/:projectId/query/executionItems` | 需 `results-read`；传 `authorizationId/executionId/collection:"datasets"/limit/maxBytes`，读取持久数据集的实际执行与 attempt 身份 |
| `POST /projects/:projectId/operations/assessExecution` | 需 `results-read`；执行结束后传 `authorizationId/executionId/datasetIdentities:[{executionId,attemptId,datasetId}]`；返回异步 job，终态结果含 `reportId/overall` |
| `POST /projects/:projectId/query/executionReport`、`executionReportItems` | 需 `results-read`；传 `authorizationId/executionId/reportId`，条目查询另传 `collection:"requirements"` 或 `"datasets"`、`limit/maxBytes`，读取持久机器报告及逐项来源判定 |
| `GET /validations/:validationId/reviews` | 有界回读人工判定；新增判定须在可信客户端界面提交 |
| `POST /runs/:runId/stop` | 需 page-act，只能停止本任务的在途执行。确认静默后交还人工，作业只保存 execution、controller、leaseEpoch，不返回页面列表 |

## 证据读取预算

从 `summary → gaps → events/checkpoints → artifact` 逐步缩小范围。列表默认 8 KiB、上限 32 KiB；附件正文默认 4 KiB、上限 16 KiB；显式最小预算为 512 字节，元数据及游标无法容纳时返回 `BUDGET_TOO_SMALL`。列表可用 `limit`（1–200）、`fields`（逗号分隔投影）、`types`、`fromSequence/toSequence` 与 `cursor`。方向错误和越界参数会返回明确错误。

`summary.checkpointCursor` 可直接用于未投影的 `GET /runs/:runId/checkpoints`。如果摘要预算放不下 checkpoint 预览，游标从第一个 checkpoint 开始，避免跳过未展示的记录。

`maxBytes` 限制序列化 JSON 响应字节，包含元数据、转义和游标。`responseBytes/elapsedMs` 报告实际响应大小与读取耗时，不捏造模型 token 消耗。大记录可返回 `record-exceeds-query-budget`，按 `fields` 缩小字段或提高允许范围内的预算。索引重建不改变证据 ID，但使旧游标返回 `STALE_CURSOR`，应从原查询重新开始。

正文按 UTF-8 字符边界分页；`jsonPath` 支持 JSON Pointer `/orders/0/id` 和简单 `$.orders[0].id`。选中真实 null 为 `pathStatus:present,value:null`，字段不存在为 `pathStatus:missing`，解析失败为 `bodyStatus:json-parse-failed`。JSON path 内存解析限 16 MiB；大对象按 `json-fragment` 片段加 cursor 返回。二进制不进入 JSON/base64；允许的材料通过 `/content` 显式读取，单次内容上限 16 MiB。原始截图像素未保证遮罩，历史查询只暴露其状态和引用；普通 Agent 不能下载原始 PNG。

原件 `captureStatus`：complete、empty、missing、truncated、read-failed、not-applicable、excluded、unknown。它与查询的 `outputTruncated` 相互独立。读取空字段或空数组不能补造采集缺口；时间相近的事件只能说明时序关联。

请求正文单独保存为 `kind:request-body` artifact，由 `network-request` 的 `requestBodyArtifactId` 和 `artifactRefs` 关联；正文不内嵌在网络事件或 CDP 原件的元数据中。缺失的 CDP 文本尝试补采，最多等 5 秒；文本最多保存 8 MiB，记录观察字节数及来源。无正文为 `not-applicable`；凭据关键词命中、二进制、multipart 和不支持的字符集为 `excluded`。这不是通用个人信息识别，也不承诺文件上传完整捕获。截断、补采失败或来源失效均有明确状态与原因。

checkpoint 从取得输入锁起使用 10 秒采集预算（含操作连接静默等待），超时或取消时冻结现有材料，并为未完成材料保存失败状态。结果 `metadata.captureOutcome` 为 `completed/timed-out/cancelled`，`metadata.captureStatus` 为 `complete/partial/failed`；job 的 `succeeded` 表示证据保存成功，不能据此认定材料完整。输入锁在安全结束采集后释放，磁盘写入仍需确认完成，不包含在 10 秒采集保证内；操作连接未能静默时保持关闭，需显式停止。晚到采集结果不修改已保存 checkpoint。

managed runner 只有在采集完成、材料完整且 `captureConsistency=consistent` 时才将 checkpoint 计入覆盖。部分失败、全部失败、超时、取消或页面代际不一致均保留诊断材料，但 reporter 调用失败，不能据 checkpoint ID 的存在判验收通过。采集中页面关闭会终止相关任务；替代页面的输入恢复必须等待旧采集和操作连接撤销完成。

人工评审查询支持 `limit`（默认 20，1–100）、`maxBytes`（默认 8192，512–32768）及 `cursor`，返回 `validationId/items/nextCursor/outputTruncated/maxBytes/responseBytes`。游标绑定验收记录与读取开始时的追加边界，后续追加从新查询读取；可跨客户端重启续读。理由与范围不会为凑预算截断，单条新评审最多 16 KiB；预算容不下一条完整判定时返回 `REVIEW_BUDGET_TOO_SMALL`。损坏或不完整历史返回明确错误，不能当作空历史。机器验收结果不会因人工 accept/exception 被改写。

验收生命周期在 worker 创建前持久登记，结束时依次保存报告 artifact 与引用该报告 hash 的终态事件；`validations.json` 是可重建目录。重启后没有完整、校验相符终态的记录返回 `status=interrupted` 和原因，可能没有 `result` 或 `artifactId`。客户端应保留中断状态和 checkpoint 入口，不能将缺少报告解释为通过，也不能恢复旧 HTTP job、lease 或人工等待。复跑仍调用 `POST /validations` 建立新 run。

新 `validation-report` 正文为 `{schemaVersion:1,kind:"managed-validation-report",validationId,runId,projectId,profileId,startEventId,result}`；按 artifact ID 读取 JSON path 时，执行结果字段位于 `/result/...`。旧报告仍是直接的执行结果对象，需按 `kind` 区分。`GET /validations/:id` 的 `result` 仍是执行结果，未额外套封套；恢复诊断随记录返回，旧报告核验成功标记为 `legacy-verified`。锁检查与安全重开仅提供可信 UI 入口，HTTP 不提供强制清锁操作。

## 任务授权下启动验收

用户在可信客户端为指定项目、session、profile、页面、来源域、登记目录和能力签发任务授权。执行需要 `execute` 能力。签发时脚本须已就位，授权绑定项目修订与当时脚本指纹。启动时重新核对，原地改写脚本或切换登记版本须重新审阅并授权。使用 `POST /v1/validations` 或活动录制下的 `POST /v1/runs/:runId/validations` 均遵循该约束。旧 `startGrantId` 请求返回迁移提示，`/runs/:runId/validation-start-grant` 不再提供。历史一次启动授权事件仅作审计读取，不能恢复可用授权。

agent 用授权 ID 查询 `/v1/state?authorizationId=...`，读取当前 run、页面、导航代际和 lease；使用固定资料 revision/hash 与当前输入启动：

```http
POST /v1/runs/<runId>/validations
Authorization: Bearer <current-instance-token>
Idempotency-Key: <one-key-for-this-start>
Content-Type: application/json

{
  "authorizationId": "<current-task-authorization>",
  "projectId": "<authorized-project>",
  "sessionId": "<authorized-session>",
  "profileId": "<authorized-profile>",
  "pageId": "<authorized-page>",
  "leaseEpoch": 3,
  "materialRevisionId": "<fixed-revision>",
  "materialContentHash": "<fixed-hash>",
  "input": {}
}
```

以上身份和版本值从当前授权与资料读取，示例数字不能沿用。所有写操作先返回 202；授权、租约或固定版本错误在 job 中返回 failed。使用同一幂等键重试完全相同的请求得到原 job；读取 job 仍需提交时的有效授权。启动成功后使用返回的 **新 `runId` 与 `id`（validationId）** 查询执行结果，不继续向旧 run 发操作。受管执行仍核对真实页面、目录和当前控制权，人工控制下不能借任务 ID 自行点击或导航。

## 验证与限制

`test/unit/api.test.ts` 覆盖鉴权、Host/Origin、202、幂等冲突、请求体/lease、路径目标、二进制与取消状态；`test/unit/evidence.test.ts` 覆盖预算、UTF-8、null/missing、损坏尾部、哈希/引用、背压及强制结束后的 checkpoint 恢复。完整验证命令和实际运行结果记录在 `docs/verification.md`。

对本机用户授权代码不提供恶意脚本沙箱保证。页面内容、网络正文与保存材料都属于不可信数据，不是 agent 指令。人工控制时不得发出导航/点击/注入；checkpoint 输入锁不冻结页面脚本。profile 复用不保证 sessionStorage、内存状态或跨机器迁移。

项目内技能依据 `C:/Users/Administrator/.codex/skills/.system/skill-creator/SKILL.md` 创建，未全局安装。2026-09-22 使用捆绑 Python 3.12.14 与 PyYAML 6.0.3 执行官方 `quick_validate.py`，结果 `Skill is valid!`。PyYAML 只安装在忽略的 `output/skill-validation-deps`，不属于客户端依赖。验证命令：

```powershell
& 'C:/Users/Administrator/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe' -X utf8 -c 'import sys,runpy; sys.path.insert(0,"output/skill-validation-deps"); sys.argv=["quick_validate.py","skills/browser-evidence-studio"]; runpy.run_path("C:/Users/Administrator/.codex/skills/.system/skill-creator/scripts/quick_validate.py",run_name="__main__")'
```
