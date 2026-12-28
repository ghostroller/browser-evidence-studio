# 代码实现规范修复与验证

## 源码身份

基线 main `b5299f3dbaa8cf00fd10ab76e52ab16cc10ee64e`，在独立工作树 `$HOME/.codex/worktrees/code-standards-fixes/browser-evidence-studio`／`codex/code-standards-fixes` 整合；三个职责各有独立工作树。最终源码冻结 `71dfe1dba9ab8ac5057e0a4ea34de26f91fc9b44`，136文件全量通过后 fast-forward 合回 `D:/Workspace/browser-evidence-studio` 的 main。最终交接提交只改文档，构建输入保持该冻结版本。

开始与合并前核对主目录 HEAD／tracked clean／活动实例；未覆盖并行前端工作。两个旧未跟踪 JSON 原样保留且未暂存，不改真实 profile、原件、固定版本或失败证据。依赖沿用 Node24.21.0／npm11.19.0及原Electron/React/Vite/TS版本，仅添加锁定的规范检查开发依赖；合入后主目录重新 npm ci／setup:electron／check／双构建。没有推送、reset、clean或删除工作树。

## 修改与修前反例

修复缓存损坏覆盖／不合法字段恢复、轮询响应乱序、关闭中断与首错覆盖；补独立工作台 state DTO、关键 JS 类型、lint／格式／异步告警门禁，并提取快照和编辑指令纯逻辑。权限／CAS／取消／原件与固定版边界继续有效。

两个编辑缓存反例已在合成组件测试复现：坏 JSON 原文被覆盖，cardRequirementIds:null 进入 React state 崩溃（修前2项失败）。慢A快B的旧成功／旧失败轮询写回也由两项测试复现。各工作树修前／修后报告保留，旧887项结果不能代替本轮。独立复核另复现旧缓存 CAS=-1 与隔离失败提示缺口；精确迁移该旧标记为 null／需核对，current 负数仍拒绝。存档恢复立即保存后使用回执对应的完整快照，发出请求前新实体 ID／dirty／CAS 已一致，不依赖 React 后续 effect 补正。

HMR 初始化及浏览器 close 失败后的 server 关闭已补反例。Core 使用真实合成 EvidenceStore 验证 writerLock 释放；Node 双失败保留首错；interrupted recovery 拒绝后仍进入共享关闭，真实 writer lock 可重新取得。终止未确认仍保留安全边界、检查 forced termination，不能据此确认 profile flush。

## 规范检查范围

主 typecheck 按 tsconfig.json 既有 include 执行，state DTO／App 禁 explicit any；strict checkJs 范围在 tsconfig.tooling.json。所有 renderer runtime 宿主导入／Hooks 调用检查（包含动态导入），ResultCenter 依赖严格检查；Promise／any／完整格式渐进范围在 scripts/quality-files.mjs：DTO／App 与新增快照／纯编辑逻辑禁止 explicit any，Promise 检查在登记文件的表达式语句中覆盖裸表达式、可选 Promise、逻辑／逗号／条件分支及 Promise 数组，显式 void 代表调用者接受异步所有权；尚未覆盖所有历史文件及 forEach(async)／setTimeout(async) 等 void 回调误用。非预期 React act 同步告警视为失败且保留 console；UI 同步等待真实操作／回读／最终可观察状态，无重放点击、睡眠或增大查询超时。

## 最终验证与构建身份

全量／定向／HMR 在上述独立整合工作树执行；主目录合回后重新执行 check、构建和实际桌面路径。工作树换行字节以各自实际清单为准，不跨目录复用依赖或产物。为便于发现，原报告另复制到主目录 `output/code-standards-20261003/`，报告内仍保留真实执行路径；原失败与成功报告继续保留。

| 检查 | 本轮实际结果与主目录证据 |
| --- | --- |
| 规范检查 | 整合树及主目录 `npm.cmd run check` 均 exit0：主typecheck、8项关键JS/config checkJs include、运行时ESM/Hooks lint、登记Promise/any及完整文件format；`check-main.log`、`standards-check-final.log` |
| 整合定向 | 16文件113／113；旧缓存和关闭补充5文件50／50；同步投影编辑存档6文件63／63；门禁反例1文件5／5；对应 `standards-directed.json`、`standards-compatibility-accepted.json`、`standards-save-projection-accepted.json`、`quality-gate-accepted.json` |
| 最终全量 | 136文件960／960，274.97秒，React同步告警门禁通过；`standards-full-final.json`／`.log`；只对应冻结71dfe1d |
| 官方审计 | npm audit 官方 registry total=0；`standards-dependency-audit.json` |
| 真实 HMR | 三入口 React state／未保存输入保留，CSS不整页重载，CSP／运行错误为0；`hmr-report.json`，原 `output/hmr-check-H8B1Id/hmr-report.json` 位于独立树 |
| 双构建 | 主目录受租约保护 build／build:node exit0，严格源码／配置／lock／全产物清单验证通过；`build-electron.log`、`build-node.log`、`build-identity.json` |
| 实际 workspace-layout | `output/desktop-1790972832819/workspace-layout-summary.json` 通过；PID25680／instance 1a980365-6b47-493e-aa7d-3b07b8eb003f，exit0／shutdown-complete；正常UI编辑、回放、键盘、窗口和滚动／溢出检查 |
| 实际结果恢复 | `output/desktop-1790972865316/result-recovery-journey-summary.json` 通过；PID50952／instance c6faf080-038d-4d8c-9642-ba775dce87fd，exit0／shutdown-complete；正常UI创建来源、需求、固定版与两真实报告，迟到故障隔离、失败输入保留／重试、重载、共享宽度与原件／固定版／旧报告不变 |

主目录 Electron manifest SHA-256 `468b8926f414110d2b357e0434479e001d9b90310057d104063ae9ffd5acf375`（272源码输入／94产物）；Node `d2b11e2524046aeea4bf9d84f16ccf646b7fe6f64f222b403c87f6845fa58d7e`（272／8）。renderer JS `c8303328b0d317aa35e2c2fde2cd06f83d501fd2583e97a4248d5c60f5ee552b`，CSS `7eb79ef0212721ad28ce94a0e32ceef267fb0b4e1d9fb279aa59c071fd77b526`，CSS与前端基线相同。

两个桌面路径按上述顺序串行，从各自全新合成 BES_DATA 通过真实生产控件创建业务资料；没有隐藏业务接口补造资料、导入真实账号或借用其他执行结果。新实体身份反例在未补同步投影候选上0／2，修后通过；它证明恢复存档路径发送前ID／dirty／CAS一致，旧基线对照未跑到断言，不称所有旧版本发生新增回归。原反例 `editor-snapshot-before-fix.json`、`editor-publication-snapshot-before-fix.json`、`legacy-sentinel-before-fix.json`、`legacy-isolation-before-fix.json` 保留在证据目录。Node恢复首错／writer lock反例及轮询修前日志保留在各职责工作树。日志、截图、profile、原件与构建产物不提交。

## 启动与未测

主目录依赖与新构建已同步，执行 `npm.cmd start` 使用 Forge开发入口；React Fast Refresh／CSS HMR继续有效，main/preload仍按开发入口用手动rs重启。不需要额外Electron热更新插件。检查规范用 `npm.cmd run check`，渐进格式修复用 `npm.cmd run format`；范围由 scripts/quality-files.mjs 登记。

本轮没有重跑Forge四阶段开发启动、完整管理／B4双宿主旅程、Node真实窗口、19进程恢复矩阵、30分钟长测、真实账号／站点、跨平台或 make／实际ASAR发行包。管理精确DPI内容宽1087／预期1100的历史失败继续保留，不冒称本轮修复；旧启动／发行／长测结果只覆盖旧源码。

workspace-layout own-window媒体捕获不可用，renderer与native surface证据分开标记，不能当整窗录像。两次退出均出现closing UI sender的403诊断，但实际exit0／shutdown-complete；结果旅程的合成读取／判定失败是保留故障断言。既有Vite loader、chunk大小、Tailwind sourcemap及npm esbuild install-script未批准提示保留；没有压制诊断、提高超时或降低断言。功能路径通过不代表交互已获用户认可。
