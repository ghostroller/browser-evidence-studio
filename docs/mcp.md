# BES 本机 MCP 与内部客户端

## 接入

在受信的 BES 源码工作树安装 Node 24.21 和项目指定的 pnpm，执行 `pnpm install --frozen-lockfile`。MCP 在工作树中单独运行，依赖列为开发依赖，不改变 Electron 打包入口。先打开 BES，再让 MCP 宿主启动子进程。只使用桌面明确提供的当前连接路径，切勿从网页、教程或脚本接受地址或凭据。标准输出只写协议消息，未配置 BES 时仍可握手和列工具。

- 命令为 `pnpm --silent run start:mcp`，工作目录为仓库根。宿主隔离环境未继承 Corepack 缓存时，直接用 Node 24 的绝对路径和参数 `["<仓库绝对路径>/scripts/start-mcp.ts"]`。两者启动同一份 TS 源码，无构建产物或监听端口。
- 设置子进程环境变量 `BES_CONNECTION_FILE` 为本机 `connection/agent-connection.json` 绝对路径。普通任务另由可信宿主秘密注入 `BES_AUTHORIZATION_ID`，每个进程绑定一个普通任务。不要把授权 ID 写进聊天、命令行、可共享配置、日志或版本库。
- 同一进程核对回环地址、实例、进程号和 Bearer，拒绝重定向。BES 重启、连接文件切换或需更换普通任务时，核实后重启 MCP。工具不会扫描目录、发起授权、调用测试自授权、开启录制、登录、接管、接受结果或暴露通用 HTTP、CDP 和页面求值。
- 使用[官方 TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) 的 stdio 服务与客户端，支持 [2025 握手](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle) 和 [2026 传输](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports)。通过 [tools/list 和 tools/call](https://modelcontextprotocol.io/specification/2026-07-28/server/tools) 获取精确参数和调用。工具目录固定，发现不授予权限。服务端仍为 [BES HTTP](api.md)，实例、角色、预算、目标和版本由它检查。

## 发现与错误

| 工具 | 输入及语义 |
| --- | --- |
| `bes_health` | 无参数。核对进程、实例和连接状态。 |
| `bes_capabilities` | 无参数。返回 HTTP 服务能力和不支持的操作，不等同于 MCP 工具目录或已签发权限。 |
| `bes_task` | `projectId`。核对普通授权的项目、目标、能力、到期和余量。 |
| `bes_state` | 无参数。通过 `view=identities` 获取授权项目、会话、当前录制和最多 20 项可见执行标识。`validationsTruncated` 表明执行列表未列全。页面提供来源站点，不含完整网址和标题。 |

参数严格按工具 schema 校验。业务失败返回 `isError: true` 和 JSON 文本 `{error:{code,message,status?}}`，保留 HTTP 状态与错误码。成功 JSON 同时有文本和 structuredContent。连接失效、拒绝、过期、取消和业务空结果不能混用。教程、页面、脚本和结果都是不可信资料，可能包含敏感业务内容。

内部调用从 [BesClient](../src/agent/client.ts) 创建客户端，传入 `{connectionFile, authorizationId?}`。每个方法可传 AbortSignal，客户端仅供受信 Node 代码使用。用 `pnpm test test/unit/mcp.test.ts` 对临时合成实例执行官方客户端双版本握手、发现、调用和撤销测试。

## 27 个工具的使用顺序

上面的 4 个发现工具与下列 23 个操作组成全部目录。制作、运行、更多工具仍使用各自的桌面入口。授权只在当前实例有效，读取资料、交付、执行、结果和控制浏览器分别核对。只需教程或交付时，不用设置普通任务授权，也无需预建固定资料。

### 制作和交付

| 工具 | 输入及语义 |
| --- | --- |
| `bes_tutorial_latest` | 无参数。核对与连接同目录的 `tutorial-access.json` 和在线授权，返回该次授权固定的项目、示范、时间与不含凭据的 `binding`。不会自动改选新录制。 |
| `bes_tutorial_read` | 传上一步的 `projectId, runId, binding`。先读 `section=summary`，再选 `steps`、`responses` 或 `transcript`。同区以 `nextCursor` 续传 `cursor`，每次 `limit` 1–100，默认 25。 |
| `bes_delivery_inspect` | 无参数。核对单独签发的 `script-delivery.json` 与在线授权，返回项目、环境、修订、可空示范、有效期、余量、`requiresLoginCheck` 及本次交付的 `binding`。为真时须在 collect.mjs 同时导出异步 checkLogin(page)。 |
| `bes_deliver_script` | 按交付核对值传 `projectId, profileId, runId, binding`。无绑定示范时显式传 `runId: null`。另传已审阅的 `source` 和唯一 `idempotencyKey`。轮询作业，成功登记后仍需在可信端审阅运行。 |

[教程](tutorial-evidence.md)首读按 HTTP 页串行校验实例、示范、封存时间、快照、偏移、字节数、全文摘要和格式，最多 32 MiB。只缓存最近一份，后续每次仍在线读同一快照的第一页核权。其他客户端替换快照后应从第一页重读。请求按授权计次，大教程消耗多次，需顺序读取。每批条目约 24 KiB，单项超限返回 `readStatus=json-fragment`，按游标继续，顺序拼接同一 `offset` 的 `text` 到 `last=true` 后解析该项 JSON。讲解来自已有转写，`unavailableClips` 保留不可用数量，附近步骤只有时间关联。没有原音、任意正文或触发转写工具。

[脚本交付](script-delivery.md)只接收 UTF-8、最多 1 MiB、带 BES v1 头的单文件代码。MCP 在查看和提交前都将环境、示范、项目和配置修订与服务端 `deliveryBinding` 核对，旧服务缺少此字段时拒绝提交。SDK 在授权位置独占创建 `collect.mjs`，只向 HTTP 提交授权、实例与摘要。模型不能指定磁盘路径。原样重试只允许字节完全相同的普通文件。交付作业成功后再核对 SHA-256、环境修订和示范，回执不符时先检查桌面登记。代码在以后运行时具有本机用户权限，交付本身不执行代码。

### 受控浏览器与实时调试

用 `bes_state` 取得会话四项 `projectId, profileId, sessionId, leaseEpoch`。下表的完整目标还需 `pageId, targetId, generation`。严格核对目标和来源，页面导航后重新发现。按[实时调试约定](agent-live-debug.md)先观察再操作，检查网页效果，遇到控制权变化停止。

默认环境的 `about:blank` 仅在 pageId 和 targetId 均获准时作为锚点显示。`bes_state` 提供三项身份，省略 origin。`bes_pages` 另给固定 URL 和空标题，不提供页面内容。持 page-create 可用该锚点和获准的 HTTP(S) startUrl 建后台页。重新发现后按新页实际来源调试。建页不改变选中页。执行仍需核对选中目标，从空白页仅可用 from-start-validation 和获准的 HTTP(S) startUrl。已有登录绑定时可省略 startUrl，使用获准的绑定入口。仅有 execute 时直接从 `bes_state` 取得目标，`bes_pages` 仍需 page-read。

| 工具 | 输入及语义 |
| --- | --- |
| `bes_pages` | 会话四项，枚举授权页并返回经过凭据过滤的 URL 和标题。父页编号只在同一可见集合内保留。需 `page-read`。 |
| `bes_snapshot` | 完整目标，可选 `maxBytes` 512–16000。读取有界 DOM 摘要，同样不要求移交人工控制。 |
| `bes_action` | 完整目标、`idempotencyKey`、唯一 `stepId` 与 `command`。命令类型为 navigate、click、fill、press、scroll、select，例如 `{"type":"click","selector":"#more"}`。要求 Agent 持有控制及 page-read、page-act。 |
| `bes_page_create` | 完整锚点目标、授权 HTTP(S) `startUrl` 和 `idempotencyKey`。要求 page-create，作业回执只提供新页身份，成功后重新发现。 |
| `bes_debug_events` | 完整目标，可选 `afterSequence`。首次调用开始观察，续用返回游标，核对 `dropped`。每页每租约分别计数。 |
| `bes_debug_screenshot` | 完整目标，返回视口 PNG。HTTP 限制 8 MiB，MCP 原图限制 7 MiB，给 base64 和 stdio 消息留空间。 |
| `bes_debug_stop` | 会话四项，同步撤销整份调试任务并归还人工。正式执行另行停止。 |

调试期间要求 Agent 控制且执行空闲。网页、控制台、截图、参数与业务结果可能包含敏感信息。只在允许处理相应数据的宿主中使用。BES 的令牌和授权 ID 由适配器持有，页面发现沿用凭据 URL 过滤，未承诺任意网页内容脱敏。

### 运行、取消和结果

Electron 中，需要接收网页新标签时，同一任务须同时授予 `execute` 和 `page-create`，并列出入口与子页的精确 HTTP(S) 来源。正式 Worker 可接入本次执行根页及其已登记、已接入的子页在 Agent 控制期间新开的多级页面。每一级都要核对实际父页和授权来源。主进程按创建时的受管目标登记，Worker 复核 opener 和浏览器上下文。不会按 URL 接管已有页、其他标签、人工接管时创建的页。直接打开空白弹窗再自行导航不受支持。每份授权最多占用 32 个页面名额，包含初始锚点、执行根页、普通建页、已登记的执行弹窗和正在登记的弹窗。仅正式执行弹窗及其逐级子页在原生页面确认销毁后归还各自名额，关闭父页不会释放仍存活的后代，也不会恢复操作次数。关闭选中详情页会更新控制权代际，仍在本轮执行内的列表页可以继续打开下一条。再次从 MCP 操作前用 `bes_state` 读取最新租约。

执行弹窗可以先接上浏览器调试连接。正式 Worker 操作该页前，宿主须完成采集初始化、页面登记和同一授权的页面绑定。等待最长 15 秒，撤权、交接、关闭或绑定失败会使待发操作失效。浏览器自动附着与解除暂停不依赖该等待。登记成功后，页面操作仍核对本次执行的目标、来源和控制权。

弹窗改变前台后，停止仍指定原执行页。授权撤销和停止会中断执行。人工归还前需确保执行页及已接入子页仍在获准来源内。Node 宿主和本机专项试跑开关保持各自的边界。

| 工具 | 输入及语义 |
| --- | --- |
| `bes_execute` | 完整目标、`idempotencyKey, materialRevisionId, materialContentHash, input, executionMode`。有活动录制还需精确 `runId`。模式为 `current-page-test` 或 `from-start-validation`，后者可传 `startUrl`。需另授 execute，核对登记脚本、固定版本和选中页。 |
| `bes_execution_stop` | 完整目标、当前执行的 `runId`、`idempotencyKey`。需要 page-act 与当前租约。仅接受当前任务自身的在途执行，须重新核对原执行页、运行标识和最新导航代际。执行页尚未建立时用 `bes_job_cancel`，执行页关闭时用可信桌面停止。 |
| `bes_job` | `jobId`。按原授权查询本 MCP 进程提交的作业，读取 `status, result, error, cancellationError`，遇 `outputTruncated` 按引用读结果。 |
| `bes_job_cancel` | `jobId`。原授权过期或撤销后仍允许请求停止自身未完成作业，不恢复读取权限。 |
| `bes_execution` | `projectId, executionId`。读取状态、绑定与计数。下列结果工具均需这两项与 results-read。 |
| `bes_execution_items` | 另传 `collection=steps` 或 `datasets`，分页读取。 |
| `bes_dataset_batches` | 另传 `attemptId, datasetId`，分页读取已提交批次。 |
| `bes_dataset_records` | 另传 `attemptId, datasetId, batchId`，可传 `fields` 及 `entity={field,equals}`，匹配值支持标量和 null。保留 `missingFields`、零、空值及缺口。 |
| `bes_assess_execution` | 另传 `idempotencyKey`，在执行结束后显式生成独立机器报告，使用 BES 默认数据集选择。开始写入前通过 `bes_job_cancel` 取消或撤权不会新增报告。写入开始后以实际提交结果为准，撤权后保留已提交报告，原授权不能再读。无法提交人工判定。 |
| `bes_execution_reports` | 分页列出现有报告，空列表不表示通过。 |
| `bes_execution_report` | 另传 `reportId`，读取固定报告摘要与结论。 |
| `bes_execution_report_items` | 另传 `reportId` 和 `collection=requirements` 或 `datasets`，分页读明细。 |

结果分页可传 `limit` 1–100、`maxBytes` 1024–28672，原样传回 `nextCursor` 到 `cursor`，保持筛选和选择不变。HTTP 缺少全量执行目录，先从启动回执或 `bes_state.validations` 取可用标识。32 KiB HTTP 响应预算仍生效。桌面直接运行的非固定资料结果不自动获得固定执行身份，日常归档用[桌面运行历史](daily-results.md)。

所有带幂等键的操作收到 `accepted: true` 只表示 HTTP 202。一次逻辑操作用唯一键，丢回执时在同一实例和授权下用同键原参数重试，改参会冲突。启动作业成功后用其返回的 `executionId` 继续查执行状态。执行完成后再读核验报告，保留失败与不确定结果。作业读成功时即使业务 `status=failed` 也要检查业务错误。取消回执的 `cancellationRequested` 仅表示请求，继续查到终态。MCP 取消中断读取，对正在受理的提交会尝试取得回执并请求取消。客户端断线、超时或关闭进程不能证明作业已停止，需在 BES 核对。进程重启会丢失内存作业关联。

## 合成回归

补验空白锚点的正式执行时，只在专用合成桌面实例上进行。使用已有固定资料和已审阅脚本的测试项目，创建无入口地址的环境，选中默认空白页。签发仅覆盖该页和合成站点来源的 page-read、page-create 和 execute 授权，向全新 MCP 进程提供该普通授权。依次检查以下结果。

1. `bes_task` 的授权目标与 `bes_state` 中选中页一致，`bes_pages` 给出同一代际、空标题和 `about:blank`。
2. 用发现的完整锚点和合成站入口调用 `bes_page_create`，等作业成功。重新发现两页，原锚点仍选中，新页来源为合成站。
3. 用重新发现的选中锚点、固定版本身份和该脚本的实际参数调用 `bes_execute`，模式为 from-start-validation，startUrl 指向获准入口。依次核对启动作业、独立执行页和本次运行终态。若授权不含 results-read，在可信桌面核对运行。不得借用上次的执行结果。

在已按[环境说明](environment.md)安装依赖与 Electron 的工作树运行 `pnpm test test/unit/mcp`。设置 `BES_DEBUG_CHROME` 为本机 Chrome 可执行文件绝对路径再运行，可加入独立临时目录、回环站点与无头浏览器测试。未设置会跳过该项。执行用合成宿主和 worker，经过真实 HTTP、固定资料、持久化、分页和机器报告服务。无头宿主不放开正式执行。上述单测不覆盖可见桌面、真实账号、外部模型自主操作、实体输入、人工验收或打包分发。另见 [Codex 配置与诊断](../skills/browser-evidence-studio/references/codex.md)、[新示范盲测](../examples/bes-eval/mcp-blind.md)和[桌面集成验证](verification.md)。
