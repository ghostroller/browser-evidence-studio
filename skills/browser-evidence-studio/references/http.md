# 兼容已有 HTTP 接入

限未提供对应 MCP 工具的宿主、用户指定的旧接入，或已获授权且需要原字节完整导出的任务。先确认同一实例、项目、授权和目的。工具拒绝访问、身份变化、任务过期、控制权变化或写入结果未知时停止，不能换通道重试。以下命令均从 Skill 目录运行，路径只供本机受信脚本使用，不传给 MCP。不要展示凭据、授权 ID、讲解、订单或原音。普通 HTTP 协议见 [api.md](api.md)。

## 显式指定的本机测试实例

仅在用户指定的测试实例通过 Bearer 校验、/v1/health 返回相同 instanceId 且 localAgentTest 为 true 时适用。项目根运行 pnpm run start:agent:test，专用目录 output/local-agent-test。对该连接先运行 node scripts/tutorial.mjs --connection "<绝对路径>" --projects，再用 --project "<目标 ID>" 配合 --inspect 或 --output "<新文件>"。按用户目标唯一匹配，歧义先问，禁止取列表首项。已知录制再传 --run。无需桌面切项目、tutorial-access.json 或人工签发。

其他任务用同一 Bearer 向 /v1/local-agent POST JSON，每次带 instanceId 和明确 projectId。action=task 带 capabilities，浏览器任务先 action=session 核对目标，再附 sessionId、profileId、leaseEpoch、pageIds、origins。使用 result.authorizationId 调普通 API。action=handoff 带具备 materials-read 和 handoff-export 的 authorizationId、revisionId、contentHash。只申请任务所需范围，人工接管或撤销后停止。测试版不代替人工验收。下文人工签发步骤适用于普通实例。

## 自动读取已封存示范

用户要从 BES 最近一次示范生成脚本且没有提供教程时，优先使用本 Skill 目录中的 scripts/tutorial.mjs。由 Agent 自行运行，无需用户预览、勾选、下载、发布资料或重录。使用可信客户端“连接信息”或本次启动上下文给出的 agent-connection.json 绝对路径，不搜索其他用户目录、不打印连接文件、令牌、讲解或订单。只访问本次用户指定的本机实例。

```sh
node scripts/tutorial.mjs --connection "<当前连接文件绝对路径>" --inspect
node scripts/tutorial.mjs --connection "<当前连接文件绝对路径>" --output "<用户私有目录下的新文件.json>"
```

若当前命令环境已明确设置该实例的 BES_DATA，可省略 --connection。已知目标项目或录制时传 --project 和 --run 核对身份。先核对同目录 tutorial-access.json 的项目、开始时间和实例是否符合任务，跨项目或时间不符时不要继续。授权缺失或失效时，只请用户在制作页核对项目和示范时间，再授权读取最近一次已封存示范。该授权包含已保存的讲解文字和订单样值，不包含原音。10 分钟内完成读取。新示范需重新授权。多个导出串行执行，现有文件不会覆盖，目标目录必须已存在并支持硬链接。

工具通过 tutorialLatest 和 tutorialPage 核对范围、完整分页和摘要。若只需读取，可按本机 HTTP API 文档在内存组装，不必生成副本。始终检查 status、采集缺口、不可读步骤、unavailableClips 和样值截断，不能因授权失败改为读取底层录制或原音。随后返回 [Skill 的离线教程流程](../SKILL.md#离线教程优先)。

## 已获授权的脚本交付

从制作或运行页单独授权交付脚本，教程读取、调试、执行均不包含交付。旧脚本 `scripts/deliver.mjs` 的 --inspect 会返回授权标识，提交需 --authorization。不要在 Codex 终端展示该结果或把授权 ID 拼入命令行。可用受信本机程序按以下 HTTP 协议在进程内完成交付。

1. 从用户指定连接的同一目录读取 script-delivery.json。用该专项授权向 `POST /v1/projects/:projectId/query/taskAuthorizations` 查询，对照在线 deliveryBinding 核对当前实例、项目、环境、示范（如已绑定）、项目与配置修订、有效期和布尔值 requiresLoginCheck。为真时按[登录绑定](../SKILL.md#可选的脚本登录绑定)同时导出 checkLogin。缺少该标志、身份不一致或路径来源不可信时停止。
2. 按授权指定的本机投递文件独占写入一次 UTF-8 源码（最多 1 MiB），不可跟随链接。向 `POST /v1/projects/:projectId/operations/deliverScript` 只提交 instanceId、authorizationId 和原字节小写 sha256。请求头带连接 Bearer 和本次唯一 Idempotency-Key。
3. 在同一授权下查 `GET /v1/jobs/:jobId`，只在 succeeded 且摘要、环境和示范匹配后报告已登记。回执不明先核对当前版本，在授权有效期内只可用原请求和原键核实。换内容必须重新授权。登记不会自动执行。

## 固定资料交接

从可信客户端生成的 `task.md`、`manifest.json` 与 `access.json` 接续。先校验 task.md 的 SHA-256 与固定 revisionId/contentHash，再核对 access.json 的当前实例、授权范围与有效期；从其中标明的当前用户专用连接文件读取 address/token，核对 `/v1/health` 的 instanceId。授权 ID 是范围标识，不是 Bearer；只保留 token 在进程内，不放进聊天、Git 或交接文件。详见 [handoff.md](handoff.md)。没有有效交接或授权时，请人在可信客户端准备新授权，不从受保护的 state 猜授权 ID。

开发实例可以用 `pnpm run start:agent` 的 `output/dev/latest.json` 定位连接及日志；安装版以可信客户端展示或交接文件为准。再读 `/v1/capabilities`、带 `authorizationId` 的 `/v1/state` 和固定资料，按 ID 读取有界证据。不要输出 Cookie、登录 profile、完整 DOM 或 base64。

固定资料和历史证据的补查按原交接范围进行。已有 MCP 工具负责的页面操作、调试和执行继续走 MCP，避免跨通道重复写入。
