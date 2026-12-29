# 文档入口

[工作台与交接](refactor/14-interaction-spec-and-acceptance.md) · [MCP 目录](mcp.md) · [Codex 接入自检](../skills/browser-evidence-studio/references/codex.md) · [新示范盲测](../examples/bes-eval/mcp-blind.md) · [Agent 交付](script-delivery.md) · [合成盲测](../examples/bes-eval/blind.md) · [参数与双端入口](script-inputs.md) · [日常执行与归档](daily-results.md) · [教程证据](tutorial-evidence.md) · [受控调试](agent-live-debug.md)

本文件是当前规范与进度的索引，不复制全部实现历史。每次接续只读取当前任务需要的文档。

## 订单采集分析索引

[八份分析与 A01–A10、B01–B08 依赖图](order-analysis.md)保留 5927738 验收快照、旧审查对照、后续实验和设计取舍。最新状态见[项目进度](progress.md)。

## 双端运行架构

[从示范到结果的架构图和功能清单](architecture.md#从示范到结果)标出制作、运行、交付、恢复、归档和验收的入口与边界。

[同一份 Puppeteer 脚本在 Node 与 BES 中运行](dual-runtime-architecture.md) 说明现状、推荐运行时、独立起点和验收边界。

## 下一轮需求收集

[需求 04 · ChatGPT 桌面内置浏览器能力对标](desktop-browser-benchmark.md)列出官方依据、BES 现状、用户反馈和分阶段验收建议。长期规划，尚未排期。

[下一轮修改需求](next-iteration.md) 记录实施顺序、Skill 注册指引、初期移除脱敏、登录管理需求及 HTTP、MCP 与内部客户端的实现进度。当前重点是从人工示范生成独立 Puppeteer 固定任务脚本并试跑核验。

[登录环境与账号授权管理工作台设计](login-environment-design.md) 对应需求 03，低优先级，后置，尚未实施。文中区分现有能力、已确认目标、候选方案和拟议验收。

## 当前进度

[连续示范、可选讲解与教程导出](refactor/14-interaction-spec-and-acceptance.md) · [离线转写配置](environment.md)

[开发资料分层与订单复验](progress.md) · [ORDER-001 方法和限制](../examples/bes-eval/README.md)

## 已完成 · 2026-12-28 pnpm 迁移

根项目与独立订单示例使用 pnpm 12.31.0。新工作树按[环境与依赖](environment.md#安装和启动)安装，迁移前的命令记录仅用于追溯历史。实际验证与未测范围见[验证记录](verification.md#2026-12-28-pnpm-迁移)。

## 已完成 · 2026-12-13 拼多多首屏订单独立采集

- [只读示例与运行方法](../examples/pdd-recent/README.md) 用于账户所有者手动登录后的限量导出。范围与[验证记录](verification.md#2026-12-13-拼多多首屏订单独立采集)单列，未覆盖桌面资料绑定及来源核验。

## 已完成 · 2026-12-13 示范与核验交互改版

- [四步操作与 Windows 双宿主验证](refactor-handoffs/WORKFLOW-UX-20261213.md) 记录实时标记、样值、试跑、结果对照、返回原文和合成验收。操作约定见[四步操作](refactor/14-interaction-spec-and-acceptance.md#2026-12-13-四步操作)。

## 已完成 · 2026-12-13 项目审查修复

- [项目审查修复与 Windows 双宿主验证](refactor-handoffs/PROJECT-REVIEW-20261213.md) 记录编辑与存储、取消边界、核验、选择控件脱敏及 Electron 和 Node 实际路径。

## 已完成 · 2026-10-03 项目审查后的问题修复

- [非脱敏问题修复与验证](refactor-handoffs/PROJECT-REVIEW-FIXES-20261003.md)：状态刷新、需求归属、action 取消、损坏资料隔离及证据关闭首错；脱敏问题按用户指令暂不修复。

## 已完成：代码实现规范修复

- [实现修复与验证](refactor-handoffs/CODE-STANDARDS-20261003.md)：缓存恢复、响应顺序、资源关闭、类型及代码／测试门禁。

## 已完成：工具链与前端合并验证

- [合并验证与接续](refactor-handoffs/TOOLCHAIN-MERGE-20261003.md)：主分支前端与工具链修复的实际合并、构建身份和验证范围。

## 已完成：工具链保护与开发热更新

- [工具链修复与验证](refactor-handoffs/TOOLCHAIN-HARDENING-20261003.md)：独立工作树中的 Fast Refresh／CSP、构建租约与身份、实例归属、发布资源检查及依赖安全修复；其原独立候选证据保留，合并候选另行验证。

## 已完成：分割线与页签共享宽度补修

- [分割线与共享布局交接](refactor-handoffs/UI-DIVIDERS-SHARED-LAYOUT-20261003.md)：细线悬停、材料结构横线贴边、三个页签共用宽度，实际构建验证与保留失败

## 已完成：UI 间距与文字选择补修

- [间距与文字选择交接](refactor-handoffs/UI-SPACING-SELECTION-20261003.md)：按钮组、文字与操作的空间补充，控件禁选与资料复制边界，当前构建的界面验证和未测范围

## 已完成：前端贯通测试与交互复查

- [前端集成与交互交接](refactor-handoffs/FRONTEND-INTEGRATION-UX-20261001.md)：回放失败恢复、报告／人工判定归属、实现工作区阅读布局和实际桌面验证；实际通过范围以交接为准

## 已完成：项目管理与存档交互重设计

- [管理与存档交接](refactor-handoffs/MANAGEMENT-ARCHIVE-UX-20260930.md)：本轮问题实证、目录／详情重设计、显式保存取消、统一图标及真实桌面回归。B4通过不自动覆盖这轮界面变更；最终测试状态见交接
- [交互规格](refactor/14-interaction-spec-and-acceptance.md#2026-09-30管理与存档重设计约定)：新的管理离开保护、目录metadata保存及布局要求

## 已完成的架构基线：浏览器优先工作台与双宿主渐进重构

- [共享设计页面正文](sources/browser-first-shared-design-body.md)与[来源说明](sources/browser-first-shared-design-source-notes.md)：保留共享页正文及获取记录；三份现有 Library 源材料已按原字节导入，含完整 F01–F14。
- [dot 环境工具链验证补充](dot-environment-toolchain-validation.md)：当前 Electron 集成路径、临时 HTTP/SSE 拆分探针、真实公开 SPA、版本身份、安全边界和可复用测试入口。工具链可行不等于浏览器版已实现或产品验收通过。
- [浏览器优先重构计划](browser-first-refactor-plan.md)：当前阶段与下一步的规划入口，细化 B0–B4 的依赖、交付、验收与迁移边界；B1.1–B1.4、B2及B3指定开发纵向已交付；B4指定兼容收口已完成，实际范围与限制见下方交接。
- [B1.1 实现与实际验收](refactor-handoffs/BROWSER-FIRST-B11-20260930.md)：类型化 client／Electron adapter 的源码、构建与通过范围；同时保留原生 focus 失败及未测部分。
- [B1.2a 传输核心与验证](refactor-handoffs/BROWSER-FIRST-B12A-20260930.md)：隔离 session／dispatch／HTTP／SSE 的纯内存测试及安全反例复验；记录该历史切片尚未接应用的范围。
- [B1.2b 真实合成浏览器纵向](refactor-handoffs/BROWSER-FIRST-B12B-20260930.md)：已实现浏览器工作台入口、真实 UI 配对、共享项目元数据表单与磁盘／SSE／Electron 回读；含构建、实际通过与保留失败。记录该历史节点的受限 metadata 页面；后续资料纵向见 B1.3。

- [B1.3 真实资料编辑与发布](refactor-handoffs/BROWSER-FIRST-B13-20260930.md)：同一编辑组件、显式资料范围、已封存来源、保存点／字段／注释／复制／唯一固定版／派生新当前副本及两端回读；含丢回执与冲突证据。后续只读结果与并发实例等证据见B1.4。

- [B1.4 只读结果与验收](refactor-handoffs/BROWSER-FIRST-B14-20260930.md)：同一结果组件、真实执行／批次／报告、错误恢复、双实例及最终Native冒烟；区分业务报告inconclusive、读取功能通过和仍未覆盖范围。

- [B2设计与实施记录](refactor-handoffs/BROWSER-FIRST-B2-20260930.md)：共享离线DOM回放、精确节点绑定／固定版／两端回读及真实三态验收；保留opaque失败、离屏缺陷修复和未测边界。

- [B3协作开发模式与验收](refactor-handoffs/BROWSER-FIRST-B3-20260930.md)：纯Node／独立有头Chromium、显式开发启用与准确输入提示；实际当前页／从入口交互、离线回放、固定版、三态核验、取消／干扰／崩溃恢复及Electron回归。保留强锁失败历史与非独占输入等限制。

- [B4双宿主一致性与兼容](refactor-handoffs/BROWSER-FIRST-B4-20260930.md)：共享能力／通知修复、可重复双端回归、真实旧存档只读和新造旧格式profile持久化的分层证据；限定实际验收通过，原有问题及未测矩阵保留。

本轮先让共享工作台具备低成本的真实 UI 反馈，再按阶段证据扩展受保护的浏览器连接、共享回放与独立 Node/Chromium provider。保留现有 Electron 路径，不因架构重构擅自更改下列产品语义或旧 profile 数据。

## 既有产品基线：工作区、存档与管理交互

- [13：源码审查、对象归属与实施计划](refactor/13-workspace-archives-and-management.md)：工作区与管理的产品目标、代码问题、数据/服务修改、兼容及实施边界。
- [14：交互规格与验收](refactor/14-interaction-spec-and-acceptance.md)：界面归属、动作结果、工作区状态、管理/浏览器行为及验收清单。
- [工作区实施与分层验收](refactor-handoffs/WORKSPACE-UX-20260929.md)：该轮历史进度入口；顶部是9月30日截图反馈后的布局/CSS与字体补修，含实际源码/构建、IA01–IA30、失败记录和启动方法，不是新重构已通过的证据。

13/14 继续作为产品行为基线：替代旧方案中将草稿/版本直接混在保存点编辑器里的呈现，以及旧轮次“只收口旧 M1、不得做管理”的范围限制。原件、隐私、权限、来源核验和固定版本约束继续有效。

## 已有成果与技术约定

- [T1–T3 交接](refactor-handoffs/PRODUCT-T1-T3-20260928.md)及[独立报告](refactor-handoffs/PRODUCT-T1-T3-INDEPENDENT-20260928.md)：旧候选的实际功能验证，不等于新交互已验收。
- [产品设计](design.md)、[架构](architecture.md)、[接口](api.md)、[环境](environment.md)：实施受影响行为时同步修订相应章节，不能长期保留互相冲突的现行描述。
- [进度](progress.md)、[验证](verification.md)：顶部仅保持当前候选/测试摘要，详细证据链接到对应交接，不反复抄写历史。
- [08 产品纠偏](refactor/08-product-realignment.md)、[09 用户旅程](refactor/09-user-journey-acceptance.md)：保留仍适用的任务、来源与交付原则；展示和管理细节以13/14为准。

## 文档完整性

本地存在且由用户提供的 `refactor/11-m1-semantics-and-editing-closeout.md`、`refactor/12-new-session-handoff.md` 等任务输入，检查后按原文纳入提交；不要仅因开始时未跟踪而排除。远端缺少的旧文件不从记忆伪造，也不强制补齐编号空缺。确实不在本机则记录缺失；13/14仍是对应历史产品任务的基线，新重构另按上方来源与计划复核。

新的主规范不要无限叠加编号。本次架构与开发反馈使用上方固定名称的计划及工具链补充；涉及产品行为的修订仍应核对13/14，不能借搬层静默改变。历史审查保留原意，进度和证据另写。每个通过结论必须能追到实际源码/构建与测试范围。
