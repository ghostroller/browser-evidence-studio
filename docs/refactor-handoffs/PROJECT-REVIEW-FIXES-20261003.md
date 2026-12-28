# 项目审查后的非脱敏问题修复

## 范围与基线

用户先要求审查整个项目，随后明确“脱敏先不管，修复其他问题”。本轮仅修复审查中的其余五项及其直接相邻的异步／恢复边界；select/option 原值脱敏缺口保留为未修复，不改隐私策略、原件、固定版本或真实 profile。

开始核对主目录 `D:/Workspace/browser-evidence-studio`、main HEAD `f3aeb9e7bff85287a336ef8372947debdca1d014`、tracked clean 与活动实例。原有两个未跟踪 JSON `docs/refactor/review-evidence-f289/results.json`、`review-evidence/repro-result.json` 原样保留，未混入提交。三个职责在独立 managed worktree 安装原锁定依赖和实施，主目录逐项 cherry-pick 后重新验证。没有推送、reset、clean或删除工作树。

依赖保持 Node24.21.0／npm11.19.0 和原 package/lock。UI 工作树首次安装因现有淘宝镜像 tarball 404 失败，改用单次官方 registry 参数后安装成功，未修改全局配置或依赖版本；原日志保留。本轮生成的 npm cache 不提交。

## 修复与反例

- App 状态刷新按最新已完成的响应推进；尚未完成的新轮询不阻断较早完成的进展，较旧成功／失败不能覆盖新结果。刷新与调用同时核对 client、挂载状态和发起生命周期，防止旧操作晚完成后再发旧 client 读取。
- 需求读取绑定工作副本和选择轮次，迟到的自动选择不能抢回显式归属；编辑对象切换使旧读取失效。未确认或失败的需求读取阻止保存，失败可重试；恢复缓存先重新读取对应需求，不能把运行时确认状态的丢失当作确认成功。
- HTTP action job 使用独立 AbortController。队列等待中的取消不再调用全局 stopRunner；执行中等待所属连接静默才终结。成功回执、独立执行／收尾失败和超时保持准确状态。
- 资料目录隔离 INVALID_MATERIAL／INVALID_AUTHOR／INVALID_HASH 等单份实体损坏，旧目录迁移使用同一分类；保留坏原文及正常资料可读。实际读取权限／I/O、路径和来源范围拒绝继续上报，不能冒充 unavailable。
- EvidenceStore.close 所有调用等待同一关闭屏障；flush 失败后仍尝试 writerLock 释放，双失败以 AggregateError 保留 flush 首错及释放错误，单失败保留错误身份。

存储修前反例 24 项中19失败／5通过，修后新增26项与相关回归8文件89／89通过。API 修前7项中2失败／5通过，修后9项及相关6文件45／45通过。前端最初13项组件反例中8失败／5通过，另补交叉复核发现的旧 mutation 晚刷新、失败重试及缓存恢复边界。

前端最终新增28项组件回归，连同相关9文件88／88通过。相邻恢复反例3项失败、旧操作反馈5项失败、未确认归属切换2项失败的修前报告分别保留；各自修后通过。这些补充反例在中间修复候选上执行，不宣称全部相邻缺口都来自原基线。API 和前端另由独立职责只读复核最终提交，未冒称复核者重复执行了测试，也未把限定修复范围扩大为所有历史异步 handler 已检查。

新增测试按完整文件格式化，登记 `scripts/quality-files.mjs`。生产代码仅定向修改，不关闭既有类型、lint、Promise、格式或 React 同步告警门禁。API 回归使用真实 HTTP、dispatch、授权、Studio 队列和 action，Page／native 输入适配器是合成替身；存储使用真实合成磁盘文件与 writer lock，在指定 fs 边界注入失败；前端为真实组件和合成 client，不冒称物理桌面故障注入。

修前失败与修后报告分别保留在 ignored `output/project-review-fixes-20261003/`，包含从职责工作树复制的报告及主目录重新执行的结果；复制报告内的实际执行路径保持原样。测试资料、日志、截图、profile 与构建产物不提交。

## 主目录源码与验证

存储 `b1c1d8ce87f1e6fe91d15e87c265fde9660d96a0`、API `ba673720b4533bcd90269185d34e81cefe1b590a`、前端 `3deff9d38b9c4c7357a13378ee47298369b9e42b` 分别合为 main 的 `c1ad939`、`f8248e3`、`27c3786`。现行契约和质量清单提交后冻结源码 `4d031a03ee34ed8499c5e74f91b319dd140f08d4`；之后交接结果只改文档，不改变构建输入。

主目录 `npm.cmd run check` exit0，实际覆盖 source typecheck、关键 JS/config checkJs、lint／Promise／any 及登记完整文件格式；证据 `check-main.log`。合入存储定向4文件51／51、API定向4文件32／32均通过，证据 `storage-main.json`、`api-main.json`。

| 检查 | 本轮主目录实际结果与证据 |
| --- | --- |
| 最终全量 | 141文件1023／1023，283.71秒，exit0；`full-main.json`／`.log`。保留 React 同步告警门禁，没有跳过断言 |
| 双构建 | `npm.cmd run build`／`build:node` exit0，受工具链租约保护；`build-electron.log`、`build-node.log`、`build-identity.json` |
| Electron workspace-layout | `output/desktop-1790976699803/workspace-layout-summary.json` passed；PID44012／instance `58ecf291-0495-4da9-9e3e-d79e8b63ca9e`，exit0／shutdown-complete；工作区编辑、回放、键盘、窗口与滚动路径 |
| Electron 结果恢复 | `output/desktop-1790976818631/result-recovery-journey-summary.json` passed；PID56312／instance `c49ca941-d73d-4a68-ae6f-d30a8c1686c7`，exit0／shutdown-complete；正常UI创建来源、需求和固定版，两真实报告、迟到错误隔离、重试、重载及原件／固定版／旧报告不变 |
| Node 合成实际路径 | **未通过**。`npm.cmd run test:dual-host -- --host=node --chromium=...` 在启动后的进程归属检查报 `spawnSync ps ENOENT`，`test/dual-host/process-evidence.mjs` 依赖 Unix ps；尚未创建业务资料。`node-ui/result.json`／`node-ui.log` 保留，sourceBuildUnchanged=true |

两个 Electron 路径通过各自全新 BES_DATA 的生产 UI 创建业务资料，串行执行。`test:integration` 按既有受保护入口各自重建并严格核对源码／配置／lock／完整产物；workspace-layout manifest SHA-256 `792f70ca1d5868785b6e6df13d61b7c0e95c18e5ad8336d3c44882dd5ae90f83`，结果恢复及当前交付 Electron manifest `73493214628239a97f75704643bb1c1d08c787bff347e2206f0f535179ca7f2e`。当前 Node manifest `82418e5b0178737846417beae43437d72b9d969b7d6d217aef622dbdaee4eac7`；两者均272源码输入，Electron94／Node8产物，在共享读租约下再次严格核验通过，前端源码摘要相同。

Node 失败实例是新的合成数据根 `output/node-workbench-1790976901908-2b7c0012`，launcher PID48532／instance `f8cc130e-821a-4d0f-b9fe-b7ceb9268fac`。观察浏览器已关闭，launcher 以 SIGTERM 结束；本机进程核对未留下对应项目进程。不计为正常UI退出或业务路径通过，不降低进程归属断言，也没有临时绕过该检查。

全量测试使用提升权限创建合成 Windows symlink，避免原只读审查的沙箱 EPERM；仍执行原测试。两个 Electron 退出的 closing UI sender 403、既有 Vite／chunk／sourcemap 诊断及首次安装提示保留；未隐藏 console、增加等待超时或降低断言。

## 启动与未测范围

主目录执行 `npm.cmd start` 使用受保护 Forge 开发入口；检查用 `npm.cmd run check`，真实工作区／结果恢复使用 `npm.cmd run test:integration -- --workspace-layout`／`--result-recovery-journey`。构建用 `npm.cmd run build`／`build:node`。主目录依赖沿用原锁定版本，无需升级。

脱敏缺口按用户指令未修复。Node Windows实际业务UI被上述测试工具兼容问题阻断；本轮没有运行其业务、正常退出或真实浏览器action取消故障注入，也没有重跑完整管理／B4兼容及旧profile迁移矩阵、Forge四阶段、长测、真实账号／站点、跨平台或发行包。管理精确DPI历史失败仍为历史结果。组件／服务／存储故障注入与实际正常桌面路径分层记录，不泛化为物理ACL／断电覆盖；功能路径通过不代表交互已获用户认可。
