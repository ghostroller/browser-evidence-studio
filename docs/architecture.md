# 技术架构与协议

更新于 2026-12-30。当前产品契约见 [13 工作区、存档和管理](refactor/13-workspace-archives-and-management.md) 与 [14 交互验收](refactor/14-interaction-spec-and-acceptance.md)。保留旧录放与 T1–T3 语义。新构建的验证范围见[当前进度](progress.md)。

### 从示范到结果

```mermaid
flowchart TB
    A["制作新任务 · 选环境并录制"] --> B["封存示范原件"]
    B -->|生成教程| C["教程与定位线索"]
    C -->|只读授权或离线文件| D["外部 Agent · BES Skill"]
    D -.工具发现与调用.-> P["stdio MCP · 官方 SDK · 27 个工具"]
    P --> Q["内部 BesClient · 本机 HTTP"]
    Q --> R["按任务核对实例、项目、版本与目标"]
    R -.交付专项授权.-> E
    R -.调试或固定版本执行.-> I
    R -.读取执行、数据与核验报告.-> N
    D -->|单独授权交付| E["静态核对 collect.mjs · 登记新目录"]
    E --> F["运行已有任务 · 审阅代码、环境、参数"]
    G["已有本地脚本"] -->|手动登记| F
    E -->|保留可核对的旧版| H["上一版入口"]
    H -->|人工确认恢复| F
    F -->|手动运行| I["主进程核对身份 · Puppeteer 执行"]
    D -.另授执行权限并指定固定资料.-> I
    I --> J["运行报告 · 完成、失败、取消"]
    I -->|返回 bes.records.v1 并归档| K["本次 SQLite 与截图"]
    K --> L["业务表格 · 轻量检查 · 全量导出"]
    B --> M["更多工具 · 资料编辑、固定版本与映射"]
    M -->|选择固定资料| I
    J --> N["结果摘要与历史"]
    L --> N
    M -.按对应执行核验.-> O["来源核验和人工判定"]
    O --> N
```

实线表示操作或数据流，虚线表示可选的执行或核验路径。交付、审阅和恢复都不会启动脚本。重试新建运行，旧记录仍属于当时的版本和环境。

| 入口 | 主要功能 | 约束及剪枝取舍 |
| --- | --- | --- |
| 任务概览 | 示范、环境、当前脚本、最近日常运行 | 复用项目身份，旧结果可看，跨脚本或环境明确提示 |
| 制作新任务 | 人工登录、录制、封存、查看教程、只读交接 | 原件只读，语音修订、定位和缺口单独记录 |
| [交付与恢复](script-delivery.md) | 一次性登记、审阅全文、恢复一版、刷新参数 | 存在可核对的上一版时显示恢复入口。已有本地脚本折叠登记 |
| 运行已有任务 | 选择环境、核对登录、填参数、运行、停止、重试 | 左栏共用滚动区域。独立审阅时隐藏原生网页，退出后还原焦点 |
| [结果与导出](daily-results.md) | 查本次记录、异常、截图、关联记录，导出五种格式 | 操作留在执行详情。轻量检查覆盖全次，业务结论另行确认 |
| [MCP 接入](mcp.md) | 发现与状态 4 项、教程和交付 4 项、浏览器与调试 7 项、执行和结果 12 项 | 源码侧 stdio 适配器。授权发现、读取教程、交付脚本、浏览器控制和人工接受各有边界 |
| 更多工具与授权 | 回放、保存点、固定版本、映射、受控调试、验收 | 当前页试跑单列，固定版本与原始证据可追查。任务授权和全局停止始终可达 |

**实现边界**。Electron 的 React 工作台经 preload 和窄 IPC 调用可信服务。外部 Agent 可直连本机 HTTP，或经 stdio MCP 和内部 TypeScript 客户端访问相同服务。两条路径共用 BES 服务的授权检查。配对网页保留受限视图。Node 可独立运行普通 Puppeteer 脚本。桌面的 `script-delivery.ts` 与 `script-recovery.ts` 管理登记与恢复，不负责运行脚本。`studio-core.ts` 复核执行身份和控制权。归档读取和导出由桌面的 `archive-access.ts` 调度独立工作线程。原件、资料版本、交付目录、执行报告与日常库分别保存。

[第二轮剪枝](refactor-handoffs/PRUNING-2-20261230.md)移除了录制历史轮询、封存后强制整页回读和普通脚本的占位需求检查。资料编辑器、回放、映射和核验按入口加载。完整清单工作流、已固定资料与历史结果保留原有校验。普通脚本的轻量检查只描述本次结果，严格来源核验仍需独立证据。

### 任务入口和结果关联

桌面工作台 `app.tsx` 按当前项目选择制作或运行入口。访问更多工具后才挂载 `MaterialWorkbench`，通过原有离开保护协调编辑。制作页 `TaskStart` 按项目和示范类型筛选，显示最近一条已封存或中断示范的离线入口。定向 `TaskAuthorizations` 固定发起时的录制编号，服务端继续核对本项目最近封存对象。教程导出和运行授权互不授予。

脚本能力沿用 `loadWorkflow` 对实际文件的识别。桌面与 Node 从参数读取结果得到 `entryKind`，脚本执行、指纹和数据提交接口保持原有合同。普通执行从原报告和判定页组成结果摘要。固定执行先检查项目、执行、录制、绑定和归档指纹，再关联对应的随跑结果。来源核验仅从选中报告的需求页读取，人工判定标明时点。配对结果页保持原只读范围。

### 资料、原件和核验边界

- 资料内容限 2 MiB。工作副本、固定版本、目录和操作回执写入前检查实际紧凑 JSON 字节，单文件限 3 MiB。旧缩进记录可在 16 MiB 内读取并复核紧凑大小，不自动改写。工作区清单由管理与资料服务共用读取。管理回执达到 512 KiB 后在下一次写入时按内容哈希归档，清单原子提交历史指针和新操作结果。
- 新发布与缺失固定清单的回执恢复均须确认来源身份和项目。正式使用要求 `sealed` 和有效 `sealedAt`。准备时可提示封存活动录制。仅开发资料可将从未封存的同项目中断录制列入 `sourceIssues`，不得据此通过验收。已封存后完整性失效的来源禁止重新发布。受限目录和正文读取仍核对来源归属，读取已有正文不授予回放原件的权限。已提交的固定版本保留原件、哈希和既有访问边界。
- 新采集的 HTML 及 rrweb 初始、增量事件屏蔽选择控件的选项文本、值及显示标签，来源模型将选择控件文本标为已脱敏。该规则不追溯改写旧录制，也不保证任意业务响应或截图均已脱敏。
- 已持久化的批次即使遇到取消也计入执行摘要，取消不补写完成声明。当前脚本匹配以运行快照的 `fingerprintBefore` 为准，保留结束时指纹用于诊断。核验使用 JSON 数字原词法检查往返精度。遇到不安全整数、精度丢失或无法确认的数字时，该来源不可用于证明字段或分页完整性，字符串形式的标识仍按原文核验。

工作区目录采用项目 materials/catalog.json sidecar：当前副本、目录 CAS 修订、生命周期标签和稳定版本号受现有 writer 锁保护。固定 revision/hash 与原件不改。复制和发布先持久化操作快照再写清单，重启重试恢复同 ID；manifest 已落盘后的草稿推进失败显式报告部分发布。实体按 ID 独立读取，不以加载列表充当关系数据库。

WorkspaceManagement 在 workspace.json 内执行 clone→校验完整依赖→原子持久化→发布内存，保留操作回执及既有 partition。浏览器由现有 session lifecycle 管理，native view 初始化失败只回滚本次资源并追加失败/前台恢复事件。可信 preload 仅新增无载荷变更通知；UI 据此重新读取状态，避免导航代际滞后，旧轮询保留作补偿。网页不获得该桥。

## 浏览器优先工作台的当前拆分边界

B1采用同一React入口及共享项目表单／MaterialWorkbench／ResultCenter，宿主差异集中在类型化client和显式能力。Electron继续通过唯一bridge adapter走可信IPC；浏览器通过独立、按instance/project/grant约束的HTTP/SSE端口读取真实服务，不伪造完整Studio.state，不复用业务Agent token成为可信UI。

后端可由Electron companion承载，或由B3显式启用的Node／独立Chromium开发入口承载。浏览器已扩展的资料编辑与只读结果各有窄方法契约和有界投影，现有Studio、采集和原生回放保持原路径。新结果读取去除宿主路径及原始异常，固定报告继续检查完整执行绑定和内容hash；业务值不是任意文本脱敏器的输出。Browser权限不包含执行启动、报告生成、人工评判或旧原生历史节点调用；B2另建明确回放授权与SourceModel选取端口。

这一步不迁移旧profile的partition/storageRef，不改变Electron对话框交互。B2将可信controller／呈现／选取核心抽为双宿主共用，Web壳使用不同loopback origin及无脚本的录制子iframe，Native保留既有独立partition／bes-resource。控制消息的source/origin/replay/generation/command与编辑器selection所有权共同限制迟到选取；原始数据仍由同一SourceModel核验。B3首节点已把领域编排提取为StudioCore，Electron子类保留原生呈现，PageIdentity明确区分Electron与Chromium身份。旧profile缺省provider仍为Electron，不迁移partition/storageRef。Node开发模式按17:32用户决定采用非独占的有头输入：明确提示避让，保留逻辑lease／generation／取消和证据检查，不承诺检测全部人工干扰。启动须显式opt-in，可视人工交接暂不支持；B2实际通过与未测范围单列，不能从接口数推定完成。当前源码、实际验收和后续依赖以 [重构计划](browser-first-refactor-plan.md)为准，运行入口见 [环境](environment.md#浏览器工作台的隔离合成入口)。

### B4 双宿主一致性

`contracts/host-capabilities.ts` 统一 backend/provider 与宿主能力事实，client 的 `nativePresentation` 另表示当前 UI 是否能嵌入原生视图。Electron companion 后端有原生能力，不代表连接它的浏览器页面也有；能力报告不授予权限。`nativeDialogs` 仅说明宿主设施，不代表所有网页对话框均支持，更不代表既有 alert/confirm 生命周期问题已修复。旧 profile 缺省 provider 仍按 Electron 读取，未知 provider 不猜测，不兼容或已停用的环境保留显示但不能启动。

两端组装复用 `connectMaterialChanges`：真实资料提交／修补触发工作台失效通知，客户端仍须权威回读。资料编辑与发布的 taskChanges 通知移入共享 `ProjectMaterials` 提交后钩子，避免 IPC 有通知而 HTTP 缺失。普通读取和 CAS 冲突不发提交事件，观察者异常不能把已持久化成功反转成写入失败。同一 operationId 发布返回原固定版，但通知沿用可重复语义，不承诺 exactly-once。Node 现有全项目状态刷新可能带来冗余失效通知；每条流仍只收到其授权项目的通知，后续读取重新校验作用域。

### 管理与存档的UI状态边界

管理面板统一常规目录和快捷创建表单，quick intent只在初始创建上下文有效，导航到别的对象后回到普通管理语义。目录选中、工作台当前浏览及真实session分别标识；外层关闭与内部导航共同处理dirty/pending，不改变域服务或profile存储归属。

`MaterialArchivePanel`负责共享版本／副本目录及详情呈现；`RecordingArchive`负责原件目录侧栏信息，均明确保存／取消。目录名称备注还是现有sidecar，不写固定内容或原件。异步响应按项目编辑会话／generation限制，项目切换不继承旧catalog或发布确认。来源目录和工作副本bootstrap完成前不提供短暂可点窗口。

保存点工作区、存档、实现与结果共用同一SplitPane与`workspace`比例，切页签及查看／关闭来源保持用户调整的宽度和编辑器挂载。旧`workspace-archive`、`workspace-implementation`偏好仍可读取兼容，但界面不再使用或改写它们；未知key仍拒绝，其他原件／资料／profile schema未迁移。分割条本体仅1px，透明命中区保留8px（触屏20px），悬停／焦点只改变线色；结构横线位于无外层内边距的容器，正文自行保留内边距。原生bounds沿现有通知链更新。图标复用已有lucide-react，不新增依赖或UI平台。

2026-10-01前端恢复补充（布局由2026-10-03共享比例约定替代）：ResultCenter将报告读取token与在途写入归属分开，执行初始化代次隔离旧响应；人工判定输入／反馈属于当前报告。ReplayWorkspace初始读取失败可重读或退出，退出继续使迟到host失效并关闭。管理表单项目／环境回填在paint前完成，保留原有对象身份、dirty与CAS检查，避免可输入后旧effect覆盖新值。详见[本轮交接](refactor-handoffs/FRONTEND-INTEGRATION-UX-20261001.md)。

## 1. 技术决策

- 开发及独立交付脚本：Node 24.21.0 和 pnpm 12.31.0。根包与可复制的订单示例各自冻结安装，两者的依赖配置和锁文件独立。
- 受管执行以应用根目录的 `pnpm-lock.yaml` 原始字节计算运行时依赖指纹。工作流自带的锁也进入代码指纹。单独计算工作流指纹时识别根目录的 `pnpm-lock.yaml` 或旧 `package-lock.json`，遇到双锁拒绝执行。缺少指定的应用锁不能回退到工作流锁，旧存档及固定版不改写。
- 桌面：Electron stable、TypeScript、React、Electron Forge + Vite。用户已明确将原 TypeScript/Webpack 选型改为 Vite；构建不再使用 Webpack。
- 嵌入网页：WebContentsView；宿主 UI 与业务网页分离，不使用已弃用的 BrowserView。
- 业务执行：puppeteer-core stable 连接客户端受管理的 Chromium target；独立交付脚本可用 puppeteer 管理受支持浏览器。
- 录制：CDP 网络/导航/错误 + rrweb 稳定版 DOM 过程 + 显式 checkpoint 截图/DOM。rrweb 不是执行器或网络正文记录器。
- 本机 HTTP/JSON 保持现有长任务 jobId 和增量轮询 cursor。源码侧 `pnpm --silent run start:mcp` 使用标准输入输出，不新增监听端口。
- 本地存储：原始分块文件 + JSONL 规范事件 + 可重建的轻量增量索引。P0 不引入数据库服务或 ORM；性能实测有必要时再采用 SQLite。
- 自动化测试：合成站点 + 核心契约测试。普通单元与模块测试使用独立 `vitest.config.ts` 的 Node 环境，renderer 组件测试按文件启用 jsdom；真实 Electron 启动、preload、WebContentsView、强杀恢复、打包和长测仍由桌面入口验收。Playwright stable 可测 UI，但 Electron/CDP 支持边界先验证，不成为产品录制依赖。

现代 Electron/Puppeteer 的 Chromium 不一定完全同版。M0 验证当前稳定组合，仅调整当代稳定依赖；不实现旧版本兼容矩阵。

### 1.1 模块格式定调（2026-09-23）

根 `package.json` 设置 `"type": "module"`。项目源码、构建配置和 Node 启动脚本统一使用 `import` / `export`；不同时维护 CommonJS 与 ESM 两套入口。模块格式由实际加载位置决定：

| 层 | 源码/配置 | 构建与运行格式 |
| --- | --- | --- |
| Forge / Vite 配置 | `forge.config.ts`、`vite.*.config.ts`，默认导出；Vite 使用 `defineConfig` | 由 Forge / Vite 加载 TS 配置，纳入 `tsc --noEmit` |
| Electron main / runner worker | TypeScript ESM | `.vite/build/index.js`、`runner-worker.js`，ESM |
| 可信 renderer | TypeScript / React ESM | Vite 浏览器 ESM |
| 可信 UI preload | TypeScript ESM | `.vite/build/preload.cjs`，单文件 CommonJS |
| Node 桌面测试入口 / 独立示例 | ESM | `test/desktop/launch.js` 按根包 ESM 运行；独立示例保留显式 ESM 的 `.mjs` |

preload 是明确的运行时例外：Electron 的 sandboxed preload 没有 ESM 上下文，包级 `"type": "module"` 也不会改变其加载方式。因此保留 `sandbox: true`、`contextIsolation: true`，构建时将 ESM 源码及本地依赖打包为单文件 CJS，仅使用 Electron 提供的有限 `require` 能力；不能为了统一产物格式削弱隔离。[Electron 官方 ESM 边界](https://www.electronjs.org/docs/latest/tutorial/esm)

TypeScript 保持 `module: "preserve"` / `moduleResolution: "bundler"`，与 Vite/Vitest 的 TS 加载及仍由 tsx 执行的独立 Node 子进程对应，不承诺全部 `.ts` 可由 Node 原生直接执行。Node 直接执行的 JS 入口使用完整相对路径扩展名；Node 内置模块带 `node:` 前缀。main / worker 的相邻资源基于 `import.meta.url` 或 `import.meta.dirname` 定位，不使用 `__dirname`、`require.resolve` 或工作目录猜测运行时位置。ESM 主进程中必须在 Electron `ready` 前完成的初始化应显式等待，不能依赖未等待的动态导入时序。

这次调整固定模块规范，不升级 Node/npm 或依赖版本。配置加载、开发启动、worker、preload 桥接及打包的实际通过范围仍以 [verification.md](verification.md) 为准，历史 CommonJS 构建的通过记录不能替代 ESM 版本验收。

### 1.2 源码导入路径定调（2026-09-23）

根 `tsconfig.json` 只维护 `@/* -> ./src/*`。跨职责导入写明目录，例如 `@/main/...`、`@/renderer/...`、`@/runner/...`、`@/contracts/...`；同一职责目录内的紧邻模块可继续相对导入。测试导入客户端源码也使用这一映射，不为每层另设一组前缀。

main、preload、renderer 三份 Vite 配置均启用 Vite 8 原生 `resolve.tsconfigPaths: true`，不再另写一份 renderer alias。shadcn 的 `components.json` 五个 aliases 全部位于 `@/renderer/...`，包括 components、ui、lib、hooks 和 utils；新增组件时也要同时核对落盘位置与实际生成的导入。具体配置、CLI 实验与开源参考见 [import-alias-plan.md](import-alias-plan.md)。

别名只负责源码解析，不提供进程或权限隔离。renderer 不得因此直接引入 main、capture、evidence 或 runner 的宿主能力；共享契约使用 type-only 导入，运行时 shared 模块须适用于浏览器。preload 的 sandbox 边界不变。worker/preload 产物、测试子进程入口、外部业务脚本仍使用真实文件路径或 URL，不能把 `@/` 放进 `new URL()` 或原生 Node 的运行时入口。

Vitest 的源码解析只作用于其测试进程。显式启动的原生 Node 子进程、桌面入口和独立示例仍按各自运行方式加载；`vitest.config.ts` 纳入独立类型检查，测试通过不能代替构建或真实 Electron 回归。迁移的实际验证范围见 [verification.md](verification.md)。

### 1.3 开发与构建身份（2026-10-03）

可信 renderer 的 React Fast Refresh 使用官方插件及同源外部初始化，保留 CSP、sandbox 和 contextIsolation。构建与固定 runtime 通过工作区级共享读／独占写租约保护同一 `.vite`；并行变更使用独立工作树。目标清单将源码／配置／锁文件与完整产物树关联，运行与验收分别按实际模式核对，不能用当前 HEAD 给陈旧 bundle 补造身份。双宿主发现绑定本次 launchId、launcher PID 与宿主 PID；发布验收递归检查实际打包入口依赖。入口、重建要求和限制见 [环境约定](environment.md#热更新与构建保护2026-10-03)。

### 1.4 代码实现规范（2026-10-03）

工作台 state 使用独立 WorkbenchState DTO，服务显式实现契约，renderer 不从 Studio 推导状态。旧 manifest／selection 扩展仍为 unknown，展示边界校验所需字段；其他历史 RPC 的 ResultOf 继续渐进迁移，不宣称全部 DTO 已独立。

编辑快照使用带版本的 codec，先校验完整结构再进入 React state。缺失使用默认值，合法旧格式迁移，损坏或未知格式保留原文；隔离失败不能假装成功，自动保存不得覆盖损坏 active key。服务写入仍走草稿 CAS，快照恢复不是服务写入成功的证据，固定版和原件不变。快照与编辑指令编制为纯逻辑，IO、权限、上下文和 CAS 保留在协调层。

轮询分别检查上下文和响应轮次，只拒绝早于最新完成轮次的结果；不能让持续慢响应被每次新请求饿死。错误响应同样有归属。关闭逐项尝试、汇总并保留原错；存储更新失败不阻止 close 释放 writerLock，worker／capture／store／provider 的安全顺序继续有效。

资料目录逐实体隔离合法 JSON 内的结构、作者和 hash 损坏，保留原文并显示 unavailable，正常副本和固定版仍可读取。旧目录迁移遵守同一分类；权限、路径和实际读取 I/O 失败不能冒充单份资料损坏。EvidenceStore 关闭在 flush 与 writerLock 释放同时失败时保留 flush 首错并汇总释放错误。

执行 `pnpm run check` 与行为测试。lint 检查所有 renderer 运行时宿主导入和 Hooks 调用，包含字面量动态导入，计算型动态导入须改为可审查的明确浏览器依赖；ResultCenter 另严格检查 Hooks 依赖。关键 JS checkJs 范围在 tsconfig.tooling.json，Promise／any／完整格式的渐进清单在 scripts/quality-files.mjs。新增或完整整理文件须登记，不能全仓机械重排或关闭规则求通过。

UI 测试等待真实操作 promise、后续回读及最终 DOM／磁盘，不能以调用已发起代替完成。首 commit 事件继续在原 layoutEffect 内触发，await 外层更新；不得后台补造业务资料。非预期 React act 同步告警由窄检查失败并保留原 console，其余诊断不全局屏蔽。

## 2. 模块与进程

~~~text
src/
  main/
    app.ts                       Electron 生命周期、单实例、工作区恢复
    window.ts                    UI/业务视图布局与窗口管理
    browser/                     页面登记、profile、视图输入锁
    services/                    project/run/checkpoint/handoff/validation 服务
    api/                         HTTP 路由、认证、job 与错误映射
    ipc/                         只面向可信 UI 的窄 IPC
  preload/
    ui.ts                        可信 UI 的最小桥接
    observer.ts                  业务页单向观察/检查模式（不暴露宿主 API）
  renderer/
    app/                         项目与运行导航
    components/                  浏览器框架、状态条等共享视图
    features/                    checkpoint、timeline、evidence、validation
  capture/
    coordinator.ts               ready、连接、flush、健康、故障范围
    cdp.ts                       请求/响应、frame/导航、控制台
    rrweb.ts                     注入、分块、时间映射与回放资源
    checkpoint.ts                截图/DOM 采集与一致性
  evidence/
    contracts.ts                 run/event/artifact/checkpoint
    store.ts                     单写者、文件原子提交、封存
    index.ts                     偏移索引与重建
    reader.ts                    预算、字段投影、游标、片段读取
  runner/
    worker.ts                    运行指定入口、退出/取消/错误
    context.ts                   reporter、checkpoint、人工协助
    puppeteer.ts                 只适配当前支持的 Puppeteer
  contracts/
    workflow.ts                  薄流程契约
    api.ts                       公共请求/响应校验
    runtime.ts                   运行上下文和结果事件
  shared/                        ID、时间、哈希、错误等小型纯逻辑
test/
  fixtures/site/                 一个可组合的合成网站
  unit/
  integration/
  desktop/
~~~

以上是职责规划，不是当前目录清单。首版将部分服务集中在 `src/main/services/studio.ts`、`src/main/services/dispatch.ts`，界面集中在 `src/renderer/app.tsx`；实际模块与进度见 [progress.md](progress.md)。

2026-09-23 界面改用 renderer 内的 shadcn/ui 源码组件与 Tailwind 4。证据/回放/评审阅读拆至 `components/evidence-view.tsx`；主题和分栏使用 `components/theme-provider.tsx`、`components/split-pane.tsx`。可信 UI 的 `uiPreferences` / `presentation` 请求绕开业务串行队列且不向 HTTP 开放：偏好单独保存到 `userData/ui-preferences.json`，弹层和拖动遮挡按原因合成，不改变业务输入锁或 lease。`browser-presentation.tsx` 将 DOM 边界同步到原生视图及输入蒙版，布局重置后重新绑定尺寸观察；文档真正提交或 renderer 崩溃时清理旧显示状态，等待新文档的有效边界。被拒绝的导航保留旧文档状态；失效 frame 的迟到 IPC 被忽略。详情见 [前端重构方案](frontend-refactor.md)。

2026-09-24 修正可信窗口导航策略：允许与 `uiUrl` 完全一致的文档刷新，使 Forge/Vite 的首次 HMR 与模块失效恢复能够提交；同源其他路径、查询参数变化和外部地址继续拒绝。刷新真正提交后仍清理旧显示状态，并等待新文档上报有效浏览器边界；被拒导航不清理旧状态。启动加载失败时在生命周期日志追加 `ui-startup-failed`，只保存文档/DOM/边界计数、就绪状态、preload 失败标记及 renderer 退出码，不记录 URL、DOM、业务正文或凭据。

Electron main 管生命周期、页面和控制权；可信 renderer 只管界面。捕获/索引重活和脚本执行放到独立 worker/utility process，防止堵塞主线程。写文件仅由 evidence store 负责，避免 CLI 多进程抢锁模型。

脚本 worker 与捕获职责隔离：脚本崩溃时仍应保留最后页面与已落盘证据。固定少量进程即可，不发展成本地微服务。

## 3. 浏览器与 CDP

BrowserSession 是页面与控制权的主体：环境配置 → 无需 store/capture 的 SessionRuntime → 可选录制或执行。`ManagedPage.capture` 是录制附件，首次打开环境不创建 EvidenceStore 或伪录制。M1 沿用项目 profile 标识保存环境的非敏感入口、检查与 storageRef；更完整的环境管理按产品 M2 单列，不能将这些配置理解为 Cookie 快照。

`state.session` 独立于 `state.active`。封存停止注入/监听、排空采集和 writer，保留 WebContentsView、profile、输入和 JS 现场；下一段使用新 Run/store 和 full snapshot，不导航、不续写封存原件。关闭页/会话是可信 UI 的显式操作，等待销毁确认，beforeunload 拒绝或超时保留现场。导航代际在未录制时继续维护。授权绑定项目/session/profile/page/能力，普通页面读写与后台页创建以当前 SessionRuntime 为主体，历史 run 路由仍要求精确的活动 run。操作连接、取消和来源核验共用原 Gate；无录制的命令与控制冲突进入 session audit，不能调用封存 writer。执行按需建立自己的验证记录，人工输入互斥不变。

旧 profile 的 partition 映射固定为 `persist:bes-${projectId}-${profileId}`，新 storageRef 保留原 key。迁移仅追加非敏感元数据并保留备份，不复制或移动活动 profile 数据库、不改旧录制/资料 hash。历史 S0 的停录不关页证据见 [交接](refactor-handoffs/S0.md)，它不证明首次独立环境或本轮产品门已通过。

执行明确使用 `current-page-test` 或默认 `from-start-validation`；前者校验 pageId/导航代际，在新验证记录中保留原页，后者在同 profile 新建页面并使用明确 startUrl（默认当前 URL，空会话为 about:blank）。两者均写入 manifest/validation 记录，不能声称不同页等于完整环境隔离。旧单次启动授权只允许从起点模式，不能借它扩大为原位试跑；任务级授权仍待 E。旧档没有模式值时保留未知，不回填历史。

### 3.1 页面身份

BrowserRegistry 保存 appInstanceId、browserSessionId、webContentsId、CDP targetId、pageId、frameId、navigationGeneration、openerPageId。导航不更换逻辑 pageId；新窗口建立新 pageId；frame 销毁后不能复用旧映射。

禁止通过“当前活动页”或 URL 相同来猜 target。业务 view、宿主 UI、回放 view 和 DevTools 各有角色；runner 只得到明确登记的业务页面。新业务弹窗在策略允许时纳入管理和录制，接入前存在盲区要记 gap。

### 3.2 连接方式和范围

优先标准 CDP 连接：捕获器用独立 CDP session 订阅，Puppeteer runner 用受管理连接操作。M0 检查并发订阅、导航、弹窗、DevTools 及 detach；不得假定多个客户端完全无冲突。

如采用 webContents.debugger，需要专门处理 DevTools 打开造成 detach。最终选定一种主要连接路径，避免同一功能重复维持两套记录器。

调试端口属于客户端内部设施，绑定 loopback、动态分配并实测监听范围；不在公共 HTTP 响应或技能里返回 browserWSEndpoint。若平台不能满足边界，M0 必须调整设计。

原生 Puppeteer 脚本是用户授权的本地代码，不是安全沙箱。targetFilter 是目标选择，不能宣传为抵御恶意脚本的权限隔离。公共 agent 接口不接受任意 CDP 命令或 Electron 主进程 eval。

### 3.3 受控输入

UI 操作、HTTP browser action、managed runner 共用控制权状态。HTTP 动作经过 leaseEpoch 校验；原生 Puppeteer 命令不会自动经过该校验，因此 managed runner 必须使用工具注入的可撤销操作连接/transport 闸门，采集连接独立。进入人工窗口前关闭操作闸门、清理或等待在途命令结束，确认后才开放输入。人工期间拒绝操作连接的写命令，未知方法默认拒绝，不能仅靠发现竞争后终止。M0 必须用并发 Promise/定时器验证这个边界；这是传输控制，不是重做 Puppeteer Page API。

人工持有控制权时，可信 UI 可通过“允许 Agent 启动一次”签发 120 秒的内存授权，仅用于已登记 workflow 的验收。授权绑定 run/project/profile/workflow/lease、登记目录、代码与依赖锁指纹、规范化输入指纹及 page/target/导航代际。HTTP 只提供认证后的授权查询和原验收启动路由的 `startGrantId` 消费，不提供签发或任意目录执行。消费在串行队列中核验后同步完成，普通导航/点击/control guard 不变；撤销不排队，在消费前可立即生效。重启、撤销和替换不能从审计记录恢复授权。

验收启动在首次异步工作前登记独立的转换身份与取消信号，覆盖授权核验、封存旧 run、创建新 run、转交控制及 worker 准备；内部转场只能使用本次启动身份。每个 HTTP 启动 job 有专属取消信号，排队取消不会调用全局停止或在稍后继续执行。消费后锁住输入并记录目标 validation/run ID，再次核验来源页面；worker 创建前再次核对代码、输入与目标身份。取消或失败不退回已消费授权；旧 run 已封存而新 run 尚未建立时也可以取消。状态转换和持久事件、失败及重试规则见 [API 契约](api.md#人工控制下授权-agent-启动验收)。

requestHuman 在闸门确认关闭后进入 await，正常交还经真实状态检查再恢复连接并继续。强制接管无法安全暂停时，断开/终止 runner 并确认静默后才开放人工；此路径不承诺恢复原执行栈，应从显式恢复入口或新 run 重试。脚本不得另建绕过管理的连接，也不得向页面注入跨交接持续点击的定时器；客户端不能撤回已经启动的站点异步工作。被闸门拒绝的越权操作记录为冲突并使任务失败。对本地任意恶意脚本不提供沙箱级保证。

闸门关闭期间继续转发浏览器事件。Puppeteer 会据此维护自动附加的 target：当前仅对本连接实际观测过的 session 放行无参数 `Runtime.runIfWaitingForDebugger`、单 objectId 的 `Runtime.releaseObject`、父子 session 匹配的 `Target.detachFromTarget` 及固定自动附加参数的 `Target.setAutoAttach`。这些维护不恢复页面操作权限；`Runtime.evaluate` / `callFunctionOn`、导航、输入、注入及未知命令仍拒绝，failed/closed 状态一律不放行。不能简单缓存全部事件，否则 auto-attach 暂停的新 worker 可能阻塞人工导航。runner 冲突事件保存具体 method/state/validationId，不保存协议参数。

完成检查按 run/handoffId 合并并发请求；成功结果在当前 run 内可重读，旧 ID 不能释放下一次交接。UI 显式发送 handoffId。导航上下文销毁只作最多三次短暂重试，选择器或字段不匹配仍保留人工控制，其他检查错误保留原因；完成选择器存在只证明声明条件满足，不自动等于真实登录成功。

宿主视图必须真正覆盖或移开业务原生视图。锁定键盘/鼠标/滚轮/快捷导航，明确处理新窗口、拖放与系统对话框，不依赖网页自己实现的遮罩。

### 3.4 内嵌浏览器兼容策略

`src/main/browser/environment.ts` 在 app ready、session 和 WebContents 创建前设置 `chrome-compatible-v1`：通过 Electron 原生 `app.userAgentFallback` 使用实际 Chromium 主版本的桌面缩减 UA，保留原生操作系统信息，移除应用名与 Electron 产品标记。策略覆盖首次导航和原生弹窗，不等待 Puppeteer 接管后再修改 UA。启动时禁用 Blink `AutomationControlled`，避免内部动态调试端口使人工浏览页面的原生 `navigator.webdriver` 为 true；普通 Puppeteer/CDP 连接及其控制闸门继续工作。

保留原生 Chromium Client Hints、语言、时区和硬件属性，不注入 navigator 属性补丁，不声明 Google Chrome 品牌，也不拦截请求补造 Client Hints。Electron 与 Chrome 的网络提示支持仍有差异，实际验证及限制见 [验证记录](verification.md)。此策略不是完整 Chrome 环境，也不能证明真实站点已接受请求。

每个新 run 的 manifest 保存 `browserEnvironment`（策略名、session UA、实际 Chromium 版本、原生 Client Hints 策略、启动特性状态），用于前后对照；旧 run 不回填当前配置。profile 分区、权限处理和 `sandbox/contextIsolation/webSecurity` 边界保持原有策略。

兼容诊断另有独立 `src/main/browser/baseline.ts` 入口，通过 `pnpm run browser:baseline` 单独构建启动。仅共享上述原生环境策略，保持 WebContentsView 的安全和权限设置，使用全新 userData/sessionData；在首次导航前完全不初始化 Studio、调试端口、Puppeteer 或 rrweb。它不是普通 run 的“暂停采集”，也不提供第二套 agent 控制协议；实际用法及对照边界见 [运行环境](environment.md#无采集浏览器对照)。

## 4. 录制流水线

### 4.1 开始与连续性

环境可以先打开页面并供人工准备，此时没有业务录制。点击开始录制后：在已有 session 建立新 run/store → 为页面附着 CDP 与 rrweb → 建立完整基线、写入能力与此前未录制边界 → ready → 开放操作。执行也可以从已准备 session 自行建立验证 run。注入不到的时间和 frame 明确记录，不能补造登录前史。

rrweb 使用固定稳定版本，跨导航重新注入，保存完整快照和增量事件。定期产生可独立回放的块；checkpoint 引用所在块和偏移，不重新启动录制。回放器离线、不执行原站脚本，不任意请求原站资源。

样式资源的回放表示使用 `CSS.getStyleSheetText` 读取渲染器已经解码的文本，按 frame、loader、stylesheet ID 和变更计数绑定；随后保存为 UTF-8，并显式返回 `text/css; charset=utf-8`。资源来源记为 `byteRepresentation: renderer-stylesheet-utf8`，保留 `styleSheetId/textSource/textEncoding`；它是当时观察到的渲染器样式表示，不冒充 HTTP 原始字节。网络正文的独立原始观察记录照常保留。样式不存在、同 URL 版本不唯一、读取期间导航或样式变化时记录不可用，不猜测反解乱码。

初始 frame/loader 和 CSS domain 必须先于 Network 采集及 recorder 安装完成，避免安装命令尚未返回时的首个快照读到未初始化服务。网络 CSS 完成后，渲染器发布 stylesheet header 最多等待五秒；导航、断连或结束录制提前终止等待。超过边界仍明确记不可用，不换用未经证明的文本解码或补发请求。

初始缓存探测记录 `cacheProbeId/cacheProbeLoaderId/cdpFrameId`。只有同一批次、frame、loader 和录制位置的 CSS 与依赖才可建立缓存资源关联；探测期间新资源请求或样式变更中止该批次的后续读取。普通网络响应继续按观察到的请求时间区间和完成时间绑定，不用“URL 最新版本”替代。旧原件没有这些来源字段时不推断批次，也不改写旧 blob/hash。

CDP 标为 `Font` 的响应即使 MIME 为 `application/octet-stream`，也在有界读取后检查 TTF/OTF/WOFF/WOFF2/字体集签名；验证通过才规范化字体 MIME，并记录 `observedMediaType`。仅凭文件扩展名不接纳二进制。预加载字体可能已被 Chromium 释放原始缓存字节：即使资源树仍列出该字体，`Page.getResourceContent` 也可能空值或报不可用；此时保留明确的 missing/failed 资源记录，不联网补抓。旧 CSS 已乱码且字体原字节未归档的录制不能由此恢复；后来的资源不能替换过去的固定版本。

对应服务回归为 `test/unit/stylesheet-resources.test.ts`。独立 Windows 合成验证用 `node test/desktop/run-resource-encoding-probe.mjs`：只创建隐藏 Electron 窗口和独立临时 userData，以只读系统字体验证真实 `CSS.getPlatformFontsForNode` 与离线零联网；须先取得同机测试排他。结果和失败日志留在该工作树 `output/resource-encoding-electron-*`，不提交。此测试分别报告两个 CDP 文本接口的字符，不能把合成站点中未复现的乱码称为已复现。

P0 回看覆盖主文档 DOM、滚动、鼠标、输入、导航边界和关键帧；跨域 iframe、Canvas、视频、Shadow DOM 和资源缺失按实测能力展示。基础 DOM 回放不得因单个不支持区域导致整段不可读；增强保真度可延后。rrweb 回放不能替代真实截图或证明原程序执行。

### 4.2 网络和正文

保存请求、响应、各跳重定向、失败、来源 target/frame/loader、可获得的请求正文和响应正文。requestKey 使用 session/target/requestId/redirectHop 组合，不能仅用可重用的 CDP requestId。

正文尽早获取，避免导航后缓存淘汰。文本/JSON/HTML 默认保存；二进制网络资源默认记录元数据，下载另存为 artifact。政策排除用 excluded，不伪装成 empty 或 not-applicable。

当前请求正文以独立 `request-body` artifact 保存，网络事件只引用 artifact。CDP 事件缺失文本时在 5 秒内补采；请求 ID 重用、重定向、暂停或停止会使旧补采来源失效，晚到正文不得归给新请求。凭据关键词、二进制、multipart 和不支持字符集明确排除；空正文与无正文分开。这里的字节数是 CDP 文本转为 UTF-8 后的观察值，不等同于完整线上编码或文件上传内容。

初始可调预算：单个文本正文 8 MiB、单 run 提示阈值 2 GiB；到限不静默丢弃，记录 capturedBytes、limitBytes、reason 和缺口。HTML 内嵌 JSON 与 API JSON 都保留，不硬编码站点优先级。流式/SSE/WebSocket 不默认宣称已保存完整；P0 至少记录连接和 unsupported/partial 范围。

已覆盖浏览器流量不代表覆盖独立脚本的 Node fetch/Axios。脚本使用这类请求时必须通过 reporter 附入对应来源证据，或者将该字段验收标为证据不足。程序侧自动拦截另属 P1。

### 4.3 动作和定位

录制动作保存类型、输入摘要、DOM/选择器候选、frame、位置、时间和来源。密码输入默认掩蔽，不把 rrweb 原始输入当作凭据存储。

actor、controller、source 分开：当前处于人工控制不证明每个 DOM 事件都是人直接触发；isTrusted 也不能证明人工。工具发出的动作有 commandId，其余记录实际观察渠道和可知范围，未知标 unknown。

候选定位器优先语义/稳定属性，保存 role/name/text 与 DOM 依据、frame/shadow 路径。只保存 ref 或 x/y 不足以构成可迁移执行逻辑。

### 4.4 原始 checkpoint 与用户保存点

用户入口是 `captureAndAuthor` 编排：核对 session/page/generation 与选择意图 → 持久源位置与原始采集收据 → 幂等关联指定草稿的 CheckpointCard → 返回原编辑意图的定位。operation 固定项目、草稿、用途与来源身份；采集前失败、采集中、原件已保存、关联完成和来源失效分别处理。响应未知先查询 operation；有收据的重试只关联，没有收据时重新核对原页面与文档代际，不以当前页替换旧来源。原始 checkpoint API 继续用于 runner 证据和诊断，不能再与卡片组成两套正式创作流程。收据与资料是两个存储边界，关联失败或取消均不删除已确认材料。

实时选择先把源节点固化成耐久 HistoricalElementRef，再提交字段绑定。实时源时间与旧卡片 anchor 不同时新建例证，不能回填旧位置；历史选择在卡片 anchor 上进行。SelectionIntent 绑定选择 ID、目的、草稿修订、页面/导航或历史位置与交互代际；取消/切页/导航后的迟到回执失效。工具高亮不改业务节点 inline style，也不作为业务来源入录。

持有短暂输入锁 → 记录页面代际/时间并等待操作静默 → 并行采截图与 DOM → 在完成、10 秒总采集期限或显式取消时冻结材料 → 核对页面代际并安全释放输入 → 写入 artifact 和 checkpoint，确认耐久后返回保存结果。当前索引写入仍在主进程，进程分工属于后续工作。

取消仅作用于指定采集任务。截图或 DOM 无法真正中断时，消费其晚到结果但不再写入；保存阶段不取消已经排队的原件写入。10 秒限制是采集预算，不承诺磁盘持久化也在此期限内完成。操作静默失败时保持闸门关闭，由显式停止流程恢复控制。

只重试有限次数，默认一次；部分成功不丢弃。返回 captureConsistency=consistent/mixed/unknown，以及各 artifact 状态。页面动态更新可能仍导致同一导航下图像和 DOM 不完全同步，不能将 consistent 描述为原子快照。

人工保存允许保留不完整材料用于诊断；managed runner 只将已完成、材料完整且 consistent 的 checkpoint 计入需求覆盖。否则先保存实际证据，再让 reporter 调用失败，避免空材料仅凭 ID 满足验收。

## 5. 数据模型与落盘

~~~text
appData/
  workspace.json
  projects/<projectId>/materials/        工作草稿与不可变 revisions
  projects/<projectId>/handoffs/         固定资料身份与临时授权 envelope
  Partitions/                           Electron 管理的持久 profile；不随资料迁移
  authoring/                            原件→卡片关联操作及恢复身份
  session-audit/                        未录制 session 的授权/撤销记录
  runs/<runId>/
    manifest.json
    journal/events-000001.jsonl          分块追加
    checkpoints.jsonl
    artifacts.jsonl
    raw/cdp/
    raw/rrweb/
    raw/checkpoints/
    blobs/<sha256>                      本 run 内按内容引用
    index/                              可重建的偏移/字段索引
    reports/
    integrity.json                      封存时生成
  connection/agent-connection.json       仅当前用户可读，禁止提交
~~~

实际默认根使用 Electron userData；开发与正式发行分开。源码仓库不存用户证据。来源路径均为 run 内相对路径，导入/读取校验路径越界和符号链接逃逸。

核心对象：

| 对象 | 必需语义 |
| --- | --- |
| Run | schemaVersion、ID、kind/mode、objective、状态、实际工具/浏览器/依赖版本、能力、源运行引用 |
| Event | 稳定 ID/sequence、发生/接收时间及 timeBasis、source、页面/frame/导航、关联标识、artifactRefs |
| Artifact | kind、mediaType、path、sha256、capturedBytes、captureStatus、reason、limit、来源 |
| 原始 Checkpoint | key/ID、采集时间范围、页面代际、图/DOM/事件区间引用、一致性；确认后不改写 |
| CheckpointCard | 用户说明、精确 anchor、sourceReceiptRef/operationId、需求/注释关联、复制 derivedFrom；同一工作草稿编辑 |
| MaterialRequirement / Field | 自然语言含义、dataset、fieldIds、来源语义与历史例证；含数据字段的需求须有唯一一致数据集 |
| TaskMaterialRevision / TaskBrief | 固定目标/范围、卡片/字段/需求集合与 contentHash；旧版不补当前目标或默认 dataset |
| 实现映射 | 引用资料 hash 的字段→输出路径/来源检查技术提案；用户可读确认，不能改任务语义；dom-text 可显式选择有限的 plain-decimal v1，宿主独立核验；未声明仍按旧精确文本规则 |
| Validation | 代码/构建/配置/依赖指纹、实际入口、执行事件、模式、断言、覆盖和人工评审 |
| Handoff | 对象/任务/完成检查/超时策略、控制权代际、恢复位置、attempt、等待状态 |

captureStatus：complete / empty / missing / truncated / read-failed / not-applicable / excluded / unknown。
query outputTruncated 与原件 captureStatus 独立；字段不存在与真实 null 分开。时间邻近的关联标 temporal，不声称是点击导致的请求。

资料编辑按任务保持工作草稿与未完成表单，不能因 tab 卸载、刷新或冲突静默 reset。绑定使用 keep/set/clear 语义；浏览卡片不等于解除。复制卡片后改说明保留出处。关联数据集及注释反向关系在服务端全图维护，不能依赖 renderer 当前页。普通说明编辑保留旧不可用来源并报告状态；新增/更换绑定必须校验新来源，执行时仍重新核验。发布、人工任务确认、执行授权与结果人工评审是不同动作。

存储规则：
- 单写者串行提交；确认持久化后才报告保存。更新小元数据用临时文件加替换。
- 大材料和 rrweb 流按块落盘；可查询已提交块，索引后台增量更新。
- 崩溃检测尾部未完成记录，保留损坏证据并报告 gap，不吞异常。
- 重建索引保持 ID；删除索引不影响原件和身份。
- seal 先 flush、校验引用/哈希，再提交 sealed；中断封存标 interrupted。重开 sealed run 时按 `integrity.json` 核对原件路径、大小和 SHA-256；已封存文件损坏、缺失或存在未列入完整性清单的证据源时，保留可读取的原件并追加恢复缺口，状态改为 interrupted，不把重建索引后的可读性误当作封存完整。
- 封存后原件不变。补录新建 run，以 supplements/continuationOf 关联；评审作为独立追加修订。
- 应用重启提供恢复界面，核对实例/PID 启动身份/真实采集状态；不让用户手工移动锁文件。
- 已显示“已保存”的 checkpoint 是耐久边界；尚未提交的数据窗口必须可测量并公开。

当前 writer 实现把操作系统独占句柄与磁盘身份标记分开：以 run 目录的设备/文件身份确定 guard，Windows 使用独占 named pipe，进程退出由内核释放；`writer.lock` 保存 PID、操作系统启动身份与随机 owner token。新标记先写入并 sync 临时文件，再以不覆盖目标的硬链接原子发布。Windows 通过系统自带 Windows PowerShell 查询 `Process.StartTime` 的 FILETIME，不依赖开发者使用哪种 Node 版本管理器；查询失败是 unknown，不推断进程已死。当前 Windows 是实际验证平台。

回收锁必须先取得 guard，再复核标记指纹和进程身份；只处理已退出进程或可证实的 PID 重用。旧格式仅有近似启动时间且 PID 仍活着、损坏标记、权限或查询错误均保留并显示原因。被回收的原锁和诊断保存到 run 内 `recovery/`，release 只删除匹配自身 token 的标记。界面的“检查恢复条件”提供检查和安全重开；此入口只供可信 UI 使用，没有强制清锁 HTTP 接口。界面检查是快照，实际重开仍须再次取得独占所有权。

## 6. 工作流描述与脚本契约

使用薄 manifest，不开发通用 DSL：

~~~json
{
  "schemaVersion": 1,
  "workflowId": "example-orders",
  "entry": "./dist/collect.js",
  "exportName": "run",
  "driver": "puppeteer",
  "inputSchema": "./schemas/input.json",
  "outputSchema": "./schemas/output.json",
  "requirements": [
    {
      "id": "orders-complete",
      "checkpointKey": "orders",
      "description": "获取约定范围内的订单并证明分页完成",
      "referenceEvidence": ["run-example/checkpoint-orders"]
    }
  ]
}
~~~

这只是建议格式和合成 ID，不是已有 API。分支、分页、循环、等待和计算写在 entry 代码里；manifest 不保存另一套 next/router。需求描述和证据原件分离，修改需求不改写原始 checkpoint。

managed entry 概念签名：run({page, input, reporter})。
reporter 只提供 checkpoint、emitData/attachArtifact、requestHuman、progress 和取消信号等窄能力，不包办 Page API。普通脚本可通过独立入口启动自己的 Puppeteer，并注入控制台/文件 reporter；生产执行无需启动客户端。

runner 接受已登记目录内的入口、锁定依赖和内容指纹；不提供 HTTP 任意字符串 eval/全机任意文件执行入口。源码、构建、配置和锁文件的 hash 一起保存；运行前后变化标记失配。工具实际启动 worker、接收退出和 checkpoint，避免仅凭外部一份“pass.json”证明执行。

二维码/CAPTCHA 由 requestHuman 进入显式协作，不内置通用破解或自动判定登录算法。具体成功条件由脚本定义；human reply 是交还请求，仍需检查真实页面。

## 7. 状态与取消

- execution：ready / running / waiting-human / paused / completed / failed / cancelled / interrupted。
- capture：starting / recording / paused / degraded / stopped / sealed。
- controller：human / agent / none；含递增 leaseEpoch 和 holder。
- job：queued / running / waiting-human / succeeded / failed / cancelled。

状态持久化不等于进程仍活着。恢复时重新检查页面、profile、采集和任务。不能因为倒计时结束从 waiting-human 自动变为 succeeded。

当前验收在创建 worker 前追加 `validation-started`，登记 validation/run/project/profile、输入摘要、执行版本和时间。结束时先保存带身份封套的完整 `validation-report` artifact，再追加引用其 ID/hash 的 `validation-complete` 终态；`validations.json` 仅为可重建目录。启动从各 run 原件重建记录，核对身份、顺序、报告 hash、输入和版本，并核验新协议所引用 checkpoint 的完整性与材料。仅完整且相符的终态可以恢复原结论；只有开始记录或孤立报告时标为 interrupted，不产生 pass。旧终态沿用原报告契约核验，明确标为 legacy-verified；旧目录里的 pass 本身不是证据。

操作连接终止区分 host、worker 主动关闭与底层 transport 通知。Puppeteer 在异常清理中先 disconnect，再上报原始异常；主进程立即关闸，但给 worker 最多 1 秒返回错误或退出，不能用笼统断线覆盖它。无终态时明确失败；真实远端断线立即失败，取消或已经确定的首个错误不被迟到 worker error 覆盖。报告保存 `errorSource`、有界 `errorStack`、`operationTransportClose`，同时追加 `operation-transport-closed` 事件。底层提供 local/remote/error、时间、可取得的关闭码、原因和错误标识；未收到关闭帧或只有 error 时不猜 peer 原因。关闭前只记录最多 16 个协议方法名（每项 128 字符），不保存参数；原因/错误消息限 512 字符并处理常见凭据/地址。关闭通知只发一次。

业务脚本每个数据集采集完成并具备来源后应立即 await emitData；后续异常不会撤销已落盘材料。部分数据保留不代表完整执行或需求通过，未完成的阶段不能以空列表补交。当前京东示例按六个阶段提交，每个数据集仍仅提交一次。

保存目录投影期间，对外状态保持 `finalizing` 和输入锁；控制清理完成后同步发布终态并交还人工，避免界面已显示完成却仍不能复跑。目录写入失败单独报告，不抹除已经完整提交的 run 终态。重复关窗或 app.quit 复用同一次退出清理，所有普通退出请求在清理完成前保持拦截，最后由 app.exit 退出。

恢复不会恢复页面操作连接、旧 lease、worker 栈或人工等待；保留已保存的 checkpoint，复跑建立新 run。重复启动重建索引和目录，不重复登记同一次验收或追加相同恢复缺口。当前扫描仍在主进程，长历史成本和进程拆分另行评估。

应用生命周期写入 `diagnostics/lifecycle-<实例 ID>.jsonl`，`diagnostics/latest.json` 保存最近阶段，含 PID、启动时间、关窗/app.quit/测试完成或失败原因及清理阶段。主进程强杀可能来不及写结束记录，因此缺失终态只能视为未知；测试启动器结合实际退出码、完整测试报告、生命周期末态与旧 soak 快照判定结果，不能把退出 0 或陈旧 running 状态当作通过。

HTTP 写操作携带 leaseEpoch，旧控制权请求返回冲突；原生 Puppeteer 由第 3.3 节操作传输闸门实施同一控制权，不要求其协议凭空新增字段。幂等请求带 idempotencyKey，超时重试不重复创建 run/checkpoint。创建 job 后快速返回 202，查询和界面显示可取消状态。取消 worker 不强制关闭录制页面，便于排查；最终关闭由 run 生命周期统一处理。

请求重试只限安全动作；点击提交、下载触发等不盲目自动重复。崩溃后不直接重放最后一步，先显示页面状态和执行断点。

## 8. 本机 HTTP API

路径均以 /v1 开始；下表为公共入口边界，完整字段与错误语义见 [API](api.md)。可信 UI 命令不因共享服务方法而成为 HTTP 权限。

| 能力 | 主要路由 |
| --- | --- |
| 状态/能力 | GET /health，GET /capabilities；GET /state 需任务授权 |
| 项目 | GET /projects，GET /projects/:id；创建与设置由可信 UI 完成 |
| 登录环境 | GET /projects/:id/profiles；创建、打开、检查、保存由可信 UI 完成 |
| 录制 | GET /runs，GET /runs/:id；开始、暂停、继续、封存由可信 UI 完成 |
| 页面/操作 | GET /sessions/:id/pages、snapshot，POST /sessions/:id/actions、pages；无录制可用。对应 run 路由只接受精确的当前活动 run |
| checkpoint | POST /runs/:id/checkpoints，GET /runs/:id/checkpoints |
| 证据 | GET /runs/:id/summary、gaps、events，GET /artifacts/:id/content |
| 协作 | POST /runs/:id/handoffs，POST /handoffs/:id/cancel；人工交还由可信 UI 完成 |
| 执行/验收 | POST /validations，GET /validations/:id，GET /validations/:id/reviews；人工评审由可信 UI 完成 |
| 异步任务 | GET /jobs/:id，POST /jobs/:id/cancel |

actions 首版有限集合：navigate、click、fill、press、scroll、select；必须指定 run/page、定位依据和控制权。snapshot 返回 bounded DOM/可访问性摘要及带 generation 的短期元素 ref；ref 必须直接出现在响应里，过期拒绝执行，不要求人开 DevTools 找 ref。

如需读取页面变量，提供限定在业务 renderer 的只读提取入口，不能混入 Node/Electron 能力；无法保证用户表达式无副作用时按写操作授权和审计。P0 不开放任意主进程代码执行。

响应包含 requestId、items/result、sourceRefs、returnedBytes、outputTruncated、nextCursor、warnings 和结构化 error。错误用 HTTP 状态码，不能 200 内夹一个不可见错误字符串。409 表示控制权/状态冲突，422 表示参数/能力不满足。

读取默认 list 20 条、摘要输出目标 8 KiB、总预算上限 32 KiB；正文默认 4 KiB、单片上限 16 KiB。字段投影和 JSON path 先过滤再裁剪。游标绑定过滤条件和索引代际；图片用独立 artifact endpoint，不内嵌 base64 到 JSON。可配置提高预算，但 agent 需显式选择。

鉴权：loopback 动态端口 + 每次启动 token；连接文件仅当前用户可读，暴露地址和 token，不含业务凭据。拒绝非预期 Host/Origin，不开放通配 CORS；网页内容无法因位于同机而管理客户端。可信 UI 使用窄 IPC，校验 sender。

## 9. 验收、成本和恢复

断言采用 pass/fail/inconclusive/not-run，并分别给出 coverageVerdict、assertionVerdict。未覆盖需求阻止总评通过。failed 控制流和 failed 业务验收分别显示。

允许人工扫码不等于允许 agent 临时修脚本：验收运行禁用未声明的 AI fallback；修复产生新版本/新 run。报告记录每次人工协助和尝试，避免靠多次干预掩盖可复现性。

记录执行、等待、采集、索引和查询耗时、交接次数、正文/DOM/截图字节、读取结果大小、实际模型调用来源。无模型计量时 token=null；若提供字符估算必须标 estimated、算法和区间，不能称真实费用。客户端本身不强依赖模型供应商。

性能目标与测量方法见实施计划，作为目标而非当前成绩。长录制通过分块、增量索引、关键帧和按需查询处理，不把全部录制喂给 agent。

## 10. 信任边界

远程网页关闭 nodeIntegration、启用 contextIsolation/sandbox/webSecurity；不向远程页暴露宿主 IPC。记录器注入只有观察/选取需要的最小能力。权限请求、外部协议、下载路径和弹窗统一处理。

本地 raw 可能含业务敏感信息；凭据字段默认掩蔽读取，登录 profile 与证据分开，导出不带凭据。通用掩蔽不保证识别所有个人信息。用户手动附入的本地脚本与浏览器页面是两种信任级别，不混为一谈。

研究依据及官方 API 边界见 research.md；具体模块落地顺序见 implementation-plan.md。
