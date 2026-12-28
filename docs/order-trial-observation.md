# Puppeteer 试跑时，外部 Agent 如何观察本轮证据

对应[会话 6](order-analysis.md)。保留 Puppeteer 和本机 HTTP。业务脚本可先注册 waitForResponse 再点按钮，按路径、方法、分页参数和业务状态验证返回，避免漏掉快速响应。外部观察者则从 BES 已持久化的事件追查本次运行。两者各有用途，业务脚本自己的断言不能替代独立核验。

## 先确认观察的是哪次运行

[启动逻辑](../src/main/services/studio-core.ts)为试跑创建 validate 录制。正式路径使用 from-start-validation，从授权新页恢复约定条件。current-page-test 仍可调试。启动请求被受理、HTTP 作业完成、脚本运行、结果保存和报告已提交是不同状态。记录返回的新 runId、验证 ID 及适用时的 executionId，不能沿用教程 runId。无固定资料的开发试跑可能没有固定执行记录。

[Electron 入口](../src/main/app.ts)启动 [Agent API](../src/main/api/server.ts)。[独立 Chromium 宿主](../src/node/chromium-studio.ts)也接入共享采集，但 [Node 所有者服务](../src/node/owner-server.ts)不代表提供相同的外部 API。工作线程并非安全沙箱，不能为调试向网页或远程客户端暴露任意求值或公共 CDP。

| 需要回答的问题 | 现有读取路径和能力 |
| --- | --- |
| 页面是否仍是授权目标 | GET /v1/state 按能力裁剪。会话 pages、snapshot 需要 page-read |
| 任务是否启动 | POST /v1/validations 需要 execute。按作业结果定位新录制，执行权限不包含历史读取 |
| 哪个请求和响应支持此结果 | GET /v1/runs/{runId}/events、gaps、checkpoints、artifacts 和 artifacts/{artifactId} 需要 history-read |
| 固定任务和输出是否对应 | 项目 query 下的 materialRevision、materialCollection 用 materials-read，execution、executionItems、datasetBatches、datasetRecords 用 results-read |

连接认证和[任务授权](../src/main/services/task-authorization.ts)都要有效。按需授予，观察不需要额外写权限。脚本拥有页面时，禁止另一通道并发误操作。授权撤销、目标变更和用户取消须终止相应访问。

## 证据何时可读

[采集协调器](../src/capture/coordinator.ts)将请求、重定向、响应头、正文、失败分别记为 network-request、network-redirect、network-response、network-body、network-failed。请求体可能另有 network-request-body。收到响应头不保证拿到正文，按 requestKey、原页面和导航代际等候匹配事件，再查 artifactRefs、captureStatus 和原件身份。请求开始与正文落盘可能跨导航。记录缓存、Service Worker、重定向和请求出现次数，不能按相同 URL 或相邻时间直接归因。

- [请求体](../src/capture/request-body.ts)和[响应体](../src/capture/response-body.ts)有各自的 8 MiB 上限，CDP 单资源缓冲 10 MiB、总缓冲 64 MiB。二进制、SSE、WebSocket 载荷有完整性限制。HTTP 200、业务成功、空数组、缺失、排除、截断和读取失败分别判断。
- 实时 [snapshotElements](../src/capture/privacy.ts)只选部分控件和标题，首选最多 80 项，还受字节预算限制，普通订单行可能遗漏。可按权限结合历史 DOM 和[保存点](../src/capture/checkpoint.ts)。[分派层](../src/main/services/dispatch.ts)限制未脱敏截图像素。不能推断外部调用方能任意截屏。
- 网页 console 和 page-error 不等于 Node 的 stdout、stderr 或局部变量。[运行器](../src/runner/manager.ts)可记录已声明步骤、进度、批次和失败。普通脚本没有上报时不能自动推断业务步骤。暂停录制、脚本主动等待人工和失败时冻结调试现场是三种不同能力，最后一种尚无完整实现。

## 现有轮询办法与后续提案

[读取器](../src/evidence/reader.ts)按当前文件范围有界读取，默认 30 条、8192 字节，上限 200 条、32768 字节。落盘受采集队列、正文读取和轮询间隔影响，尚无延迟承诺。

1. 按 runId 和过滤条件保存已处理位置。每轮从已处理最大序号加一开始，fromSequence、toSequence 均含边界。固定本轮条件，按 nextCursor 翻页。不能假设序号连续。
2. 按事件 ID 去重。超预算引用另行补读，保留未完成项，不能越过未解决缺口直接宣布完整。游标绑定索引代际，失效时从可靠位置恢复。到达当前末尾后主动再查，不能把末页游标当订阅。
3. 运行终态后再排查末批和迟到正文，注明录制是否也结束。将实例、项目、环境、会话、录制、执行、尝试、步骤、页面、目标、导航代际、请求和序号关联。现有记录并非每条都带齐这些字段。
4. [工作台 SSE](../src/main/workbench/http.ts)的 scope-invalidated 只通知刷新。taskChanges 是最多 512 条的内存通知，过期可报 CURSOR_EXPIRED。两者均不提供连续网络正文流。

优先用现有接口验证。若证据表明需要，再讨论有排他序号、水位、断线续读、超时、背压、撤销和取消的事件尾随，按请求聚合正文引用，以及清理前尽力保存失败步骤、首错、近期请求、页面异常和已提交批次。诊断失败不可覆盖原始错误。历史建议中的专用客户端、公开 SDK、CLI、切换浏览器框架、增设调试接口均非本期前提。MCP 待讨论，轻量运行时另见[双端架构](dual-runtime-architecture.md)。

**下一轮合成验收**　故意写错选择器并延迟订单响应，在脚本结束前由独立观察者读到分页参数、正文和网页异常。覆盖 200 业务失败、真空、末页后追加、游标重建、并发标签、跨导航及观察中撤权。保存第一次失败，修改脚本后新建执行并核对来源，再独立运行同一代码。现有双宿主测试不能证明这条实时观察链已经通过。
