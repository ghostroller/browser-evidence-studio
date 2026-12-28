# 工具链与前端合并验证（2026-10-03）

## 合并范围

用户授权把工具链分支 `codex/toolchain-hardening` 的 `6fbab6e3f00cc28d12b23a284caf63fddde6ede1` 合入 `D:\Workspace\browser-evidence-studio` 的 `main`。合并前主分支为 `a2d54b41ea4ac61b141a0602b5581bfa24638828`，共同基线 `aead5cf8d274788f2560db2d724d02f335be9131`；最终源码提交身份见这次双父提交的 Git 历史与交付消息。

代码自动合并，无源码冲突。仅 docs/README、progress、verification 的当前摘要冲突：保留两侧历史记录并增加本轮单一接续入口。architecture 自动保留主分支的共享 workspace 比例／1px 细线／8px 鼠标及20px触屏命中层，同时增加工具链的 §1.3。产品交互规格、renderer 源码、两个已修改桌面旅程与主分支 `a2d54b4` 比较零差异；没有恢复旧独立页签比例或已删 focus 测试。

两旧未跟踪 JSON：`docs/refactor/review-evidence-f289/results.json`、`review-evidence/repro-result.json` 保留原样并未暂存。开始时只读确认没有与两个工作树关联的活动构建／测试进程；没有终止未知进程。未推送远端、未删除或归档工具链工作树。

合并回归另修正一个已定位的单元测试同步缺口（只在 `test/renderer/browser-materials.test.tsx`）：保存字段只点击一次，forwarding spy 保留真实 `client.materials.call`，在 act 中逐批等待写入及 collection/entity 回读完成，再执行原默认期限的按钮等待与全部内容／授权／无 WebStorage 断言。没有改业务源码、提高任何超时、重放点击或降低断言。磁盘合成目录 `output/workspace-components/case-PWCdWv` 的 revision=2 已保存 Amount／Displayed amount，原 findByRole 在回读／界面完成前到期；具体 OS 调度延迟未作因果断言。修前单文件10／10及修后10／10分别保存在 `browser-materials-before-sync.json`／`browser-materials-after-sync.json`，typecheck复验通过。

## 环境与构建身份

在主工作树执行 `npm.cmd ci` 与 `npm.cmd run setup:electron` 成功，终端 Node 24.21.0／npm 11.19.0 与 lock 对应。随后用受保护入口重新 build／build:node，不复用独立工作树的旧构建。

- Electron manifest SHA-256：`5a6cdbaaa6d460e35a48567015a73880e981c82081de96d602cb8332bfd38d71`，263 个源码输入／94 个产物。
- Node manifest SHA-256：`b8436b1760dbdb18d2d95dc0b9c03897ae5b0d6fbf49645552ea9cb131718fa1`，同一源码输入／8 个产物。
- 清单核对：`output/toolchain-merge-20261003/build-identity.json`。两目标都通过严格源码、配置、lock 和完整产物核验。
- 新 renderer JS/CSS 的 SHA 分别为 `4743e29dae36b0b8410da8da04cd226faaae3d73179016e1fa01f50ab0b6b4ff`、`7eb79ef0212721ad28ce94a0e32ceef267fb0b4e1d9fb279aa59c071fd77b526`，与原前端交接的最终资源逐字节相同。
- 构建日志：`output/toolchain-merge-20261003/build-electron.log`／`build-node.log`。构建时 Git HEAD 仍为合并前主分支且 index 包含合并内容；验收以清单的实际源码字节为准，提交文档不会改变构建输入。

## 本轮实际验证

| 检查 | 结果与证据 |
| --- | --- |
| 类型检查 | `npm.cmd run typecheck` exit 0 |
| 定向回归 | 6 文件／60 项通过：共享布局、app-archive 实际同步、租约、React/CSP、发布资源、launch 归属；`output/toolchain-merge-20261003/directed.json` |
| 首次全量回归 | 124 文件／887 项，886 通过、1 失败，257.92 秒；browser-materials 保存字段后默认1秒等“编辑保存点”到期，磁盘已保存 Amount 字段但界面写入／回读链未在该等待内完成；`output/toolchain-merge-20261003/full-unit.json` 保留 |
| 最终全量回归 | 124 文件／887 项全部通过，262.02秒；`output/toolchain-merge-20261003/full-unit-accepted.json`；首次886／887报告保留 |
| 真实热更新 | 三入口 HMR 通过，组件 count／未保存输入保留，CSS 更新无整页重载，CSP 与运行错误为0；`output/hmr-check-9puixZ/hmr-report.json` |
| Forge 开发启动 | `output/desktop-1790966281006/startup-summary.json` 聚合通过：cold、warm、首次模块失败刷新恢复，以及持续失败在原20秒边界退出的负例已核验 |
| 双构建 | build／build:node exit 0；各自清理目标、清单签发和严格验证成功 |
| 原生 workspace-layout | `output/desktop-1790966380247/workspace-layout-summary.json` 通过；PID 36628、实例 `17255759-3b86-4092-8475-2929a70e58b8`，exit 0／shutdown-complete；实际编辑、回放、窗口尺寸、键盘、滚动与溢出检查 |
| 结果恢复真实旅程 | `output/desktop-1790966445463/result-recovery-journey-summary.json` 通过；PID 34020、实例 `73bfb7da-58bb-4bd5-bf81-4f3331afc28f`，exit 0／shutdown-complete；正常 UI 创建资料／固定版／两真实报告，迟到故障隔离、失败输入保留与重试、重载、共享宽度以及原件／固定版／旧报告不变 |
| 官方依赖审计 | total 0；`output/toolchain-merge-20261003/dependency-audit.json`；未把镜像404当作通过 |

桌面路径按上述顺序串行，每个 launcher 新建独立合成 BES_DATA。正常创建资料使用可见 UI，故障由原有合成旅程注入；没有通过隐藏业务接口补造资料或导入真实账号。报告、profile、日志、截图与产物保留在忽略的 output／.vite 中，未提交。

## 保留限制和未测范围

workspace-layout 的 own-window 媒体捕获不可用，证据按 renderer 与 native surface 分别标注，不拼成整窗截图。两个真实旅程退出时出现已关闭 UI sender 的403诊断，均正常 exit 0／shutdown-complete；结果旅程的合成读取／判定失败是既有故障断言，已验证可见恢复。保留现有 Vite native-loader 导入扩展、chunk 大小、Tailwind sourcemap 提示，以及 npm 的 esbuild install-script 未批准提示；另有两项既有组件测试的未 await act 提示保留。本轮没有压制提示或改全局配置。

没有重跑完整管理／存档旅程；主分支最新管理旅程仍在 Windows 内容宽1087与预期1100的精确断言处失败、未到存档阶段（`output/desktop-1790962945109`），不能因本轮 workspace／结果路径通过而宣称已修复。完整 B4 同输入双宿主业务旅程、Node 真实窗口、19进程恢复矩阵、30分钟长测、真实账号／站点、跨平台、触屏及合并后 make／ASAR 发行包未重跑。旧工具链候选的 EXE／ASAR 结果仅覆盖其原源码；当前 out 中旧发行产物不属于本轮合并构建验收。

两份原交接按当时状态保留为历史：[原前端候选](UI-DIVIDERS-SHARED-LAYOUT-20261003.md)、[独立工具链候选](TOOLCHAIN-HARDENING-20261003.md)。功能路径通过不等于用户已认可交互。

## 启动与接续

从 `D:\Workspace\browser-evidence-studio` 执行 `npm.cmd start` 即为合并后的 Forge 开发入口。依赖已同步；React Fast Refresh／CSS HMR 保留适用的前端状态，main/preload watcher 更新后仍用手动 `rs` 重启。默认数据根仍为原开发数据目录，profile 的 storageRef／partition 没有迁移；本轮实际测试使用独立合成根。

固定 companion 用 `npm.cmd run build` 后 `npm.cmd run start:workbench`；Node 用 `npm.cmd run build:node` 后 `npm.cmd run start:node -- --dev-cooperative-input --chromium="C:\Program Files\Google\Chrome\Application\chrome.exe"`。Forge start／make 会清理 Node 目标，结束后须重新 build:node；运行中的固定实例会阻止本工作树覆盖产物。

唯一当前规范和接续入口为 [docs/README](../README.md)，后续新增验证须对应新清单与实际源码，保留已有失败。
