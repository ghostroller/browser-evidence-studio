# 工具链修复与验证（2026-10-03）

## 范围与源码身份

用户授权在独立工作树修复热更新及工具链／规范审查问题。工作树为 `$HOME\.codex\worktrees\toolchain-hardening\browser-evidence-studio`，分支为 `codex/toolchain-hardening`，基线 `aead5cf8d274788f2560db2d724d02f335be9131`。本轮代码和现行文档作为同一验收包本地提交；具体提交身份见交付消息或该分支 Git 历史。

原 `D:\Workspace\browser-evidence-studio` 正在修改前端（只读复查时已推进到 `a2d54b41ea4ac61b141a0602b5581bfa24638828`），其未提交内容未复制到本分支；本轮未写该工作树源码、依赖或产物，未终止其进程。交付未合并、未推送，保留新工作树供检查。验证期间源码未提交，launch 清单中的 HEAD／dirty 按实际记录；不能用该旧 HEAD 代替本轮源码 hash 清单。

## 审查问题与修复

| 问题 | 当前实现 |
| --- | --- |
| CSS HMR 可用，React 缺 Fast Refresh | renderer／browser 配置接入固定 `@vitejs/plugin-react@6.1.1`，组件更新可保留符合边界的状态；混合导出等变化仍可整页刷新 |
| 官方插件内联 preamble 与严格 CSP 冲突 | 保留官方 transform/runtime，将开发初始化改为同源外部模块；三个 HTML 的 CSP 不变，生产不注入 |
| Forge 会清理共享 .vite，数据／cache 隔离不能保护运行产物 | 工作区真实路径对应共享读／独占写租约；运行实例保护产物，Forge/Vite 构建在清输出前检查，冲突明确拒绝 |
| HEAD 与旧 bundle 可以混合记录 | 目标 manifest 绑定源码、scripts、配置、lock、嵌入桌面测试／夹具及完整产物；构建前后源不同拒签，固定启动／正式验收拒绝陈旧构建 |
| 双宿主扫描 output 可能选择其他实例 | 本次启动显式路径、随机 launchId、实际 launcher PID、宿主 PID 和预飞构建清单 SHA 联合核对 |
| 发布检查仅有四个后端文件存在性 | 从 HTML 和 main／worker／preload／portable 五入口递归检查 JS、CSS、动态分包和资源；缺失、空文件、语法错误及路径逃逸失败 |
| 开发缓存会随 node_modules 进入发布包 | Forge 排除 .vite／.vite-temp 开发依赖缓存与根 Vitest 缓存；发布检查对整个 archive 拒绝这些缓存，保留生产包模板中的同名目录 |
| Forge 7 的开发／打包传递依赖安全问题 | CLI、ZIP maker、Vite 插件统一到官方 Forge 8.0.1，不使用强制 overrides；当前官方 npm audit 0 项 |
| 进度入口与管理验收文档漂移 | docs/README、progress、verification 顶部指向本轮；旧节点改为历史／已完成，保留旧失败证据并明确构建范围 |

原安全边界保留：sandbox、contextIsolation、HTML CSP、身份／控制权／取消、profile 的 storageRef／partition、原件／固定版／失败记录均未迁移或弱化。没有引入第二个包管理器、工作流 DSL、Docker 或 GitHub CI。

租约使用独立、隐藏运行的 Node loopback 协调进程，按实际 TCP 连接保活；多个固定 runtime 可共享读者组，writer 独占。父进程退出不回收仍有子进程连接的组；guard socket 不单独阻碍正常进程退出。未知端口服务、失效继承身份和跨工作树继承均拒绝，不杀未知进程或猜测陈旧 PID。开发构建豁免 manifest 还须持有实际 writer 角色，环境标签本身不能豁免。

Forge 的 generateAssets hook 在清理 .vite 前保护，Vite configResolved 在清输出前保护。普通 build 只清理 Electron 目标，build:node 只清理 Node 目标；Forge start/make 仍按上游清整个 .vite，因此之后须重建被清除的 Node 目标。独立 baseline 的 output 构建保留既有隔离能力。

普通 workbench／Node 开发可允许仅 renderer 源变化，仍核对宿主、配置、lock 与全部固定产物；正式双宿主 preflight 严格核对所有源码。main/preload 的开发 watcher 不等于运行进程已更新，当前保留手动 `rs` 重启。

## 实际验证

| 验证 | 结果与证据 |
| --- | --- |
| 最终 typecheck | `npm.cmd run typecheck` exit 0；新增 scripts 下 TS 工具纳入覆盖 |
| 定向反例 | React/CSP 2 项；租约／manifest／agent logger 13 项；launch 身份 8 项；发布资源 26 项通过（含缓存反例与真实合成 ASAR CLI），随后由全量覆盖 |
| 全量 Vitest | 124 文件、887 项全部通过，241.97 秒；`output/toolchain-full-unit-accepted-20261003.json` |
| 真实 headless HMR | `output/hmr-check-vYuSQL/hmr-report.json`：index、browser、node-owner 三入口 TSX 更新后 count=1、未保存输入保留、boots=1；CSS 更新后仍 boots=1，CSP／运行错误 0 |
| Forge 开发启动 | `output/desktop-1790964056093/startup-summary.json`：cold、warm、首次模块失败后的真实刷新恢复通过；持续失败负例在原 20 秒界限退出并被单独核验 |
| Electron／Node 构建 | 受保护 build 与 build:node 成功；make 后单独重建 Node 目标成功，Electron 产物不变 |
| 最终 Windows make | exit 0，实际应用目录和 ZIP 生成；Forge package/make 自然退出，无 guard socket 挂起 |
| 实际 ASAR 闭包 | 5 必须入口、50 闭包文件、13 外部资源、9254 archive entries，开发缓存全部排除；94 个 manifest artifacts 与 ASAR bytes／长度逐项一致；外部 portable-runner 与 archive 版本一致 |
| 打包 EXE 启动 | `output/desktop-1790965139331/startup-summary.json`：同样四阶段全部满足预期，包括持续失败负例 |
| 实际两个宿主启动／关闭 | `output/toolchain-runtime-k6LRpI/result.json`：明确本次身份、浏览器页面 instance、运行时 build 拒绝且产物未变、已有 owner UI／可信窗口正常关闭，两个 launcher exit 0／清单 closed，pageErrors 0 |
| 依赖核验 | `npm.cmd ls --all --json` exit 0，无 invalid peer；`npm.cmd run audit:dependencies -- --json` 官方服务报告 total 0（prod 131、dev 318、总计 448） |

HMR 测试使用全新合成 counter／input 及实际入口 CSP，未在业务 App 中插入测试按钮。两个宿主冒烟只启动与关闭、核对身份和保护，不通过隐藏接口补造业务资料。Node bootstrap 票据仅在内存与现有 UI 中使用，launcher 日志已脱敏；用户数据、profile、日志、产物与测试报告均留在 Git 忽略的 output／out／.vite 中。

最终构建身份：

- Electron manifest SHA-256：`fb33e2afea960c161855fa7c330c65ff4e5a35bbf34913ddd1c7923d199e49af`；263 个源码输入／94 个产物。
- Node manifest SHA-256：`f2488815e7fd82f68de07011186ac25366bf1958ce38b9a1fa97a9898efe6a68`；同一源码输入／8 个产物。
- app.asar SHA-256：`1002b637fd7380ae808b7dd94ddae99ee7c016ef43ab98d28c3a7c513d813c61`。
- 逐文件核对记录：`output/toolchain-final-build-identity.json`。最后一次 make 只收窄缓存目录匹配边界，实际 ASAR 全文件 SHA 与上述 EXE 启动验收产物相同；最终新清单又经过两个宿主启动／保护／UI 退出验证。
- 应用目录：`out/Browser Evidence Studio-win32-x64/`。
- ZIP：`out/make/zip/win32/x64/Browser Evidence Studio-win32-x64-0.1.0.zip`。

## 失败、修复与未测边界

首次 HMR 合成夹具把 Chromium profile 放进 Vite watcher 范围，Windows Cookie 文件锁触发 EBUSY；源码和 profile／cache 改为并列隔离后实际复验通过，首次失败目录 `output/hmr-check-RKggSp` 保留。

首次全量回归为 876／880 通过，四失败定位为两个基线测试夹具问题：publication 的 fs.link 故障注入用 Linux 分隔符，Windows 不触发；session window mock 缺少基线已有的 awaitInput。只修测试路径比较与空 async mock，不改业务逻辑。分别定向 17／17、15／15 通过后，全量复跑为 880／880。

随后加上缓存拒绝检查的全量为 886／887，通过之外的一个管理测试只等待 RPC 被调用，就用默认 1 秒 waitFor 轮询磁盘。修复为等待该真实 workingDraft Promise 完成，经“返回工作台”退出管理弹层并等待可见编辑就绪，再核对磁盘恰好一个草稿和 canDelete=false；没有延长应用超时或降低业务断言。定向 13／13 通过，原失败报告 `output/toolchain-full-unit-final-20261003.json` 保留；最终全量结果见上表。

第一次实际 ASAR 字节复查发现 node_modules/.vite 的预构建与测试缓存可使 archive 内容随开发活动变化。Forge 改为排除明确开发缓存路径，检查器拒绝未被入口引用的缓存；26 项定向覆盖普通生产目录、嵌套缓存与实际 ASAR CLI 负例。最终实际 archive 的 94 个产物逐项匹配清单且整个 archive 无开发缓存，失败候选与日志保留，不沿用其旧 SHA。

第一次 make 因复审期间 main 源码位置变化被 `Source/config/lock changed while building` 拒签，exit 1；代码冻结后重新 make 成功。该失败不是可验收候选。Electron ESM 的已 await 顶层初始化位置最终保留，官方文档支持 before-ready 的 await 用法。

未重跑完整 B4 同输入业务旅程、19 进程全桌面恢复套件、30 分钟长测、真实账号／站点或原工作树正在修改的前端交互。本轮两个宿主结果仅是启动／身份／构建保护／正常 UI 退出冒烟。既有 dual-host runner 的 ps 进程观察和 SIGTERM 关闭存在跨平台限制；Windows 完整 B4 旅程需另行收口，不能用这次 UI 正常关闭冒烟宣称该 runner 全通过。

原 10-03 前端候选管理旅程的 175% DPI 外窗／内容尺寸失败仍属历史失败，不在本分支改业务布局；现行入口不再用 09-30 的通过遮盖它。功能／工具链通过也不等于用户已认可交互。

保留可见上游提示：renderer chunk 大于 500 kB、Tailwind sourcemap 以及未来 Vite native configLoader 对无扩展名 TS 导入的提示；当前锁定配置构建和类型检查通过，未压制提示或无关重构。

## 启动与复现

在新工作树根目录，准备 Node 24.21.0／npm 11.19.0：

```powershell
Set-Location "$HOME\.codex\worktrees\toolchain-hardening\browser-evidence-studio"
npm.cmd ci
npm.cmd run setup:electron
npm.cmd start
```

当前已安装依赖，可直接 `npm.cmd start`。此入口默认数据根仍为原开发账号目录；如需完全独立的人工测试，先显式指定一个自己管理的合成 `BES_DATA`，不要把普通启动冒充合成测试。热更新支持范围和配套守卫见 [环境](../environment.md#热更新与构建保护2026-10-03)。

固定 Electron companion：`npm.cmd run build` 后 `npm.cmd run start:workbench`；main/preload／配置／依赖改变须重建并重启。Node：`npm.cmd run build:node` 后 `npm.cmd run start:node -- --dev-cooperative-input --chromium="C:\Program Files\Google\Chrome\Application\chrome.exe"`。Forge start／make 会清理 Node 产物，须在它们结束后重新 build:node。

复验命令为 `typecheck`、`test`、`test:hmr -- --chromium="..."`、`test:startup`、`make`、`test:release-assets -- "out\Browser Evidence Studio-win32-x64\resources\app.asar"`。运行中的固定实例会阻止本工作区构建；正常关闭，或另建工作树继续。

上游依据：[Forge 8.0.1](https://github.com/electron/forge/releases/tag/v8.0.1)、[React 插件](https://github.com/vitejs/vite-plugin-react/tree/plugin-react%406.1.1/packages/plugin-react)、[Electron ESM](https://www.electronjs.org/docs/latest/tutorial/esm)、[Windows 子进程信号行为](https://nodejs.org/api/child_process.html#subprocesskillsignal)。
