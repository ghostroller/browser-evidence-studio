## 2026-12-28 · 可选讲解

启动 Electron 前，可将 BES_FFMPEG、BES_WHISPER_CLI、BES_WHISPER_MODEL 分别设置为受信本机 FFmpeg、whisper.cpp 的 whisper-cli 和本地多语言模型的绝对路径。使用本机文件，应用不自动安装或上传。录制格式 WebM Opus，约 60 MiB 自动停止，提交上限 64 MiB。先将原音独立写入数据根的 narration/<录制 ID>/<时间戳-随机标识>/original.webm，随后每次在独立 attempt-UUID 目录生成 16 kHz 单声道 speech.wav、speech.json，验证后读取 complete.json。兼容旧目录直接保存的 speech.json。停止讲解后请等保存完成再退出，录音期间存于内存。未配置或转写失败时保留已写入的原音，预览会列出暂不可读的片段数量。文件预检仅确认绝对路径和非空普通文件，实际解码和识别仍可能失败。在原始录制中选择示范的“原件诊断” → “示范教程” → “补转未完成的讲解”。只处理缺失或不可读的转写，保留原音、旧结果和失败目录。讲解按本机时间和转写片段毫秒偏移关联前后两秒内的操作，不表示已确认因果关系。

# 环境与依赖

开发与验收基线为 Windows x64、Node 24 LTS 和 pnpm。客户端源码、依赖、精确锁文件和构建入口已经落地；实际通过的场景与尚未完成的验收以 [验证记录](verification.md) 为准。

## 锁定的组合

| 组件 | 项目版本 | 用途 |
| --- | --- | --- |
| Node | 24.21.0 LTS | 开发工具、测试及独立脚本 |
| pnpm | 12.31.0 | 项目与独立订单示例的包管理器 |
| Electron | 44.4.3 | 桌面窗口、WebContentsView 和内置浏览器 |
| puppeteer-core | 25.11.0 | 连接 Electron／独立 Chromium 并执行普通脚本 |
| rrweb | 2.1.6 | 页面录制与回放 |
| Electron Forge / Vite 插件 | 8.0.1 | 开发启动与分发包装 |
| Vite | 8.3.0 | main、preload、renderer 和 worker 构建 |
| Vitest | 5.0.1 | 普通单元、模块及 renderer 组件测试 |
| jsdom / React Testing Library | 29.1.1 / 16.3.3 | 按文件启用的组件行为测试环境 |
| Testing Library DOM | 10.4.2 | React Testing Library 的 DOM 查询依赖 |
| TypeScript | 7.0.2 | 独立类型检查 |
| ESLint / React Hooks 插件 | 10.11.0 / 7.1.1 | 运行时导入、控制流与 Hooks 检查 |
| Prettier | 3.9.9 | 按完整文件渐进格式化 |
| Rolldown | 1.2.9 | 与现有 Vite 同版的 TS lint 转换，未引入另一编译器 |
| @jridgewell/trace-mapping | 0.3.31 | lint 诊断回映原 TS 源位置 |
| React / React DOM | 19.3.0 | 客户端界面 |
| @vitejs/plugin-react | 6.1.1 | 开发 React Fast Refresh，同源外部初始化脚本 |
| Ajv | 8.20.0 | 输入和输出 schema 校验 |
| ws | 8.21.3 | CDP WebSocket 连接 |

[package.json](../package.json) 声明直接依赖、`engines.node`（`>=24.21.0 <25`）和 `packageManager`（`pnpm@12.31.0`）。`.node-version` 固定开发用 Node 版本，[pnpm-lock.yaml](../pnpm-lock.yaml) 固定依赖解析结果。

[pnpm-workspace.yaml](../pnpm-workspace.yaml) 只管理根包，启用 `engineStrict` 和 `saveExact`，并以 `nodeLinker: hoisted` 为 Electron Forge 提供扁平的依赖目录。`allowBuilds` 只允许 esbuild 和 fsevents 执行依赖安装脚本。`verifyDepsBeforeRun: error` 让依赖不匹配的脚本在启动前报错，避免脚本在取得构建租约前自动安装。[独立订单示例](../examples/orders/README.md#独立交付入口) 随附自己的清单、`pnpm-workspace.yaml` 和锁文件，复制到仓库外后单独安装。

开发终端的 Node 与 Electron 内置 Node 是两个运行时。Electron 的 Node/Chromium 版本由应用实际报告并写入验证证据，不能从终端 `node --version` 推断。Puppeteer 与 Electron Chromium 的版本对应也不能代替实际能力验证；M0 关键路径已经运行，完整场景仍需逐项验收。

Windows writer 所有权检查调用系统自带 Windows PowerShell 查询进程启动 FILETIME，后台运行且不加载用户 profile；该系统组件与开发终端或 Node 版本管理器无关。查询无法确认身份时拒绝写入/回收并说明原因。writer 标记原子发布需要文件系统支持硬链接，当前已在本机 NTFS 验证；不支持时明确报错，不降级为覆盖已有锁。

## 安装和启动

进入当前工作树的根目录，准备 Node 24.21.0 和 pnpm 12.31.0。使用 Corepack 时，已有 `pnpm` 入口可直接核对版本。缺少入口时执行一次 `corepack enable pnpm`，由 Corepack 根据当前项目的 `packageManager` 选择版本。切换 Node 安装目录后重新检查入口。

如果全局安装提示 `EEXIST`，先用 PowerShell 的 `Get-Command pnpm -All` 或 POSIX shell 的 `command -v pnpm` 确认入口。已有 Corepack 入口时无需强制覆盖。只有希望同时更改未指定版本的项目所用的默认版本时，才执行 `corepack install --global pnpm@12.31.0`。

```sh
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm run setup:electron
pnpm run start
```

版本检查应分别输出 `v24.21.0` 和 `12.31.0`。进入目录或存在 `.node-version` 本身不保证当前终端已切换 Node。安装完成后可运行以下检查。

```sh
pnpm run check
pnpm run test
pnpm run build
pnpm run test:startup
```

Windows、macOS 和 Linux 的终端使用相同的 pnpm 命令。脚本参数直接跟在脚本名后，例如 `pnpm run browser:baseline --verify`。下文单独标明特定平台的路径和 PowerShell 操作。桌面、浏览器与发行包的实测范围仍以[验证记录](verification.md)为准。

每个工作树独立执行 `pnpm install --frozen-lockfile`。从旧 npm 工作树切换时，先停止该工作树的开发服务、构建和测试，把旧 `node_modules` 移到项目外备份，再执行上述安装。不要跨目录复用依赖和产物或混用其他包管理器的锁文件。依赖升级应单独更新锁文件并重跑相关验证。无需全局安装 Electron、Puppeteer 或测试 CLI。`puppeteer-core` 不自带独立 Chrome，独立示例通过可执行文件路径选择浏览器。

`test:startup` 使用现有桌面启动器，连续运行 Forge 冷启动、热启动、首次 UI 模块失败后的真实 Vite 刷新恢复，以及持续模块失败的负例。测试数据与 Vite 缓存放在同一个新建 `output/desktop-*` 目录，不复用开发账号环境；检查 Electron 报告和生命周期，不仅检查 Forge 外层退出码。报告为 `startup-summary.json`。生产构建入口的对应专项可用 `pnpm run test:integration --startup-only` 完成构建和验证。

出现 UI 启动失败时，查看当前 `BES_DATA`（Windows 默认 `%APPDATA%/BrowserEvidenceStudio-dev`）下 `diagnostics/lifecycle-*.jsonl` 的 `ui-startup-failed` 记录。`documentReady: true`、`needsBounds: true`、`boundsReports: 0` 表示可信文档已提交但没有有效布局上报；`preloadFailed` 和 `rendererExitCode` 可区分 preload/进程故障。该记录本身不能证明具体模块为何失败。20 秒布局期限保留，不以扩大超时或无限刷新代替排查。

### 供 agent 诊断的开发启动入口

需要保存开发控制台时，使用 `pnpm run start:agent`。`pnpm run start` 和本入口均先取得工作区独占构建保护，再执行同一 Forge/Vite 开发命令、使用同一数据根和 profile，不创建新的浏览器环境。`BES_DATA` 可照常指定数据根，相对路径以仓库目录解析为绝对路径后传给应用。不要同时运行两个客户端来切换此入口：先按正常方式关闭旧应用，再重新启动。

每次启动创建 `output/dev/<时间-PID-随机标识>/`，保存 `stdout.log`、`stderr.log`、按接收顺序带时间和流名称的 `console.jsonl`，同时将原始输出显示在终端；stdin 直接继承，交互终端中 Forge 的 `rs` 仍可使用。`launch.json` 保存启动命令、时间、launcher/Forge 进程身份、退出码/信号、数据根和日志路径。记录的是 Forge 子进程生命周期，不把它的 `running` 状态当作应用已就绪。应用进程的实际身份、启动及退出阶段应继续检查摘要指向的 `diagnostics/latest.json` 和 `lifecycle-*.jsonl`。

agent 的固定发现入口是仓库下的 **`output/dev/latest.json`**。先读取其中 `summary` 指向的本次 `launch.json`，再按需读取日志末尾，或读取 `connection` 指向的 `agent-connection.json` 以使用现有 HTTP 协议。连接文件中含令牌，不能直接输出全文；启动摘要只保存路径，不读取或复制连接内容、环境变量全集或 profile。`latest.json` 只在新启动时发布，旧进程退出仅更新自己的 `launch.json`，不会覆盖较新启动的入口。通过 `pnpm run start` 启动的普通控制台无法事后补录。

连接文件可能仍属于旧实例：核对其 `createdAt` 与应用生命周期 `startedAt` 均不早于 `launch.startedAt`，连接与 `/v1/health` 的 `instanceId` / `processId` 相同、生命周期 `processId` 匹配。不满足时报告旧实例或未确认关联，不能把新 Forge 的启动/退出当作新客户端已就绪。项目技能已包含固定发现入口及这项核对。

正常关闭应用会记录退出结果并刷出日志。终端 `Ctrl+C` 会记录取消信号并终止该次 Forge 进程；Windows 同时终止该次启动的子进程树，因此应优先在应用中正常关闭以完成录制保存。强制杀死 launcher、系统断电或文件系统失败可能留下最后的 `running` 状态，不能仅凭该文件断定进程仍存活。控制台包含进程实际输出，可能含本地路径或站点错误信息；这些日志均位于 Git 已忽略的 `output/`，不要当作可公开分享的脱敏材料。

合成入口回归位于 `test/unit/agent-dev-launch.test.ts`，由普通测试入口 `pnpm run test` 收集；覆盖日志/终端输出、UTF-8 分块、非零退出、启动失败、数据路径和并发入口归属，不会启动真实客户端或读取账号数据。迁移前使用 `node --import tsx --test` 的结果保留在[历史验证记录](verification.md)。

### 浏览器工作台的隔离合成入口

使用同一 Node/pnpm 和依赖，先 `pnpm run build`，再 `pnpm run start:workbench`。此入口需要可运行 Electron 的图形会话；它启动真实 Electron companion 与 Vite 浏览器页面，并非无 Electron 的纯 Node 后端。浏览器使用终端输出的当次 `/browser.html` URL，不能固定为5173或沿用旧实例地址。

每次启动都在 `output/workbench-<时间-随机标识>/companion` 建立新的合成数据根，不接受任意旧 `BES_DATA` 导入。先在该 Electron 窗口正常创建合成项目、录制／封存所需来源，再从配对面板明确选择项目和权限，将短时票据填入浏览器。不要使用真实登录 profile 做此阶段验收；关闭配对面板会撤销授权，浏览器刷新后需重新配对。

同目录的 `launch.json` 记录实际浏览器／后端地址、实例、两个子进程、源码HEAD／dirty及主进程bundle hash；不含票据。源码dirty须结合测试源码清单解释，不能只凭HEAD把未提交构建当作干净版本。`status: ready` 表示当次启动检查完成，不是永久存活证明；独立核对进程与生命周期。终端输出未由此launcher自动保存，需要日志时由测试运行器显式捕获且避免泄露凭据。

浏览器页面与 Electron 共享项目表单、资料编辑器及结果中心。CSS 原位热更新；React 组件通过 Fast Refresh 保留可保持的交互状态，混合导出／入口变化仍可能回退整页刷新。该入口的 companion 是固定生产构建，main/preload 修改须重建并重启。Browser grant 与能力范围见 [API](api.md#浏览器工作台连接b12026-09-30)。B2在同一synthetic launcher中另外启动不同origin的固定回放文档服务，discovery／launch.json增加无凭据replayOrigin；选择显式project-replay后可读取sealed来源回放。必须用新main/preload构建重启，旧launcher没有该端口。独立Node／Chromium provider尚不由此入口提供。实际通过、失败和未验部分见 [当前重构计划](browser-first-refactor-plan.md)。


### 热更新与构建保护（2026-10-03）

`pnpm run start` 使用 Forge/Vite 开发服务器：CSS 原位更新，React 组件由 `@vitejs/plugin-react` 提供 Fast Refresh；组件边界或混合导出等变化仍可能整页刷新。三个可信 HTML 入口继续使用原 CSP。官方插件的开发初始化被转换成同源外部模块，不开放内联脚本；生产构建不注入开发初始化。main/preload 的开发构建由 Forge watcher 更新，当前保留默认手动 `rs` 重启应用，刷新前端不等于更新宿主进程。

Forge 会清除工作区共享的 `.vite`，因此独立数据根与 Vite 缓存不能单独保证构建隔离。所有固定 pnpm 构建、开发启动和验收入口先取得当前真实工作区的租约：开发 watcher／build／package／make 持有独占写租约；固定产物 runtime 持有可共享的读租约。不同合成 runtime 可以并存，同一工作区有运行中的读租约时构建会在删除产物前拒绝。并行开发和验收使用独立工作树；不要直接调用 Forge/Vite 绕过受保护入口。已有 `browser:baseline` 的另目录构建保留自己的隔离输出边界。

`pnpm run build` 与 `pnpm run build:node` 分别只清理自己的目标目录，完成后写入 `.vite/build-manifest-electron.json`／`build-manifest-node.json`。清单记录源码、参与构建的脚本／配置／锁文件／桌面夹具，以及目标产物树的 SHA-256；构建期间发生源码变化则不签发清单。固定 runtime 与验收入口拒绝源码或产物陈旧的构建。普通 workbench 允许仅 renderer 源码变化以供 HMR，宿主／配置／锁文件仍必须与产物匹配；正式双宿主验收严格要求全部源码匹配。Node 产物被 Forge 清理后，Node 启动会明确要求重建。

`test:dual-host` 使用本次 launcher 显式指定的清单路径，校验随机 launchId、launcher PID、宿主 PID 和预飞构建身份。其他并行实例的 output 目录不能代替本次启动。发布资源检查从可信 HTML、main／worker／preload 入口递归检查 JS／CSS／动态分包，缺失、空文件、非法脚本或路径逃逸均失败。 Forge 排除 node_modules/.vite、.vite-temp 和根 .vite/vitest 开发缓存；发布检查同时扫描整个 archive，未被入口引用的缓存也会失败。普通生产包模板中的同名目录仍保留。

`pnpm run test:hmr "--chromium=/absolute/path/to/chromium"` 中的路径应换成本机的 Chromium 可执行文件绝对路径。该检查使用指定 Chromium、新建合成 profile 和纯 headless 模式，验证三个入口的组件状态／未保存输入与 CSS 更新。它验证实际 CSP 下的开发链路，不代替业务 UI 旅程或用户交互认可。

### 依赖安全核验

2026-10-03 的 npm 审计只对应当时的依赖与公告。pnpm 迁移后的审计结果和未解决项见[本轮验证记录](verification.md#2026-12-28-pnpm-迁移)。

执行 `pnpm run audit:dependencies` 检查全部依赖，分别追加 `--dev` 和 `--prod` 检查开发依赖与生产依赖。独立订单示例另执行 `pnpm -C examples/orders audit --prod --registry=https://registry.npmjs.org`。四次结果分别记录。脚本使用 npm 官方审计服务，若审计接口不可用，保留错误并说明未能核验，不能把 404 视为零漏洞。

### 打包与锁文件核对

运行 `pnpm run package` 后，执行 `pnpm run test:release-assets "/absolute/path/to/resources/app.asar"`，替换为实际文件路径。Packager 会清理应用清单的开发字段。校验器比较生产依赖与 ASAR 中的 `pnpm-lock.yaml` 原始字节，排除 pnpm 本机元数据和开发缓存，并核对外置订单示例的包管理器版本、清单、配置与独立锁。发布目录只携带示例白名单内的文件。

`pnpm install --frozen-lockfile` 安装依赖后，还需用 `pnpm run setup:electron` 显式安装 Electron 44 对应的二进制文件。

## ESM 与 Vite 构建边界

按用户的实施要求，项目已从最初的 Webpack 方案改为 Electron Forge + Vite；旧 Webpack 配置和依赖已移除。

2026-09-23 将根包定为 `"type": "module"`，项目源码、配置和直接执行的 Node 脚本统一使用 ESM 写法。`forge.config.ts` 使用带类型的默认导出，各 Vite 配置使用 `defineConfig`。Forge 从 7.8.1 起内置通过 jiti 加载 TS 配置；Vite 8 支持 TS 配置并默认先用 Rolldown 打包加载，无需另加 `ts-node`，本项目不要求切换 `--configLoader native`。配置依据见 [Forge TypeScript 配置](https://www.electronforge.io/config/typescript-configuration) 和 [Vite 8 配置](https://v8.vite.dev/config/)。

开发服务器只监听 `127.0.0.1`，使用 `server.port: 0` 让系统分配可用端口；Forge 将实际地址注入 Electron，无需固定为 `5173`。Windows 的 TCP 排除范围可能覆盖默认端口，此时即使没有进程占用也会报 `listen EACCES`。可用 `netsh interface ipv4 show excludedportrange protocol=tcp` 检查；使用本配置后直接重新执行 `pnpm run start`，无需修改系统端口排除项。

- `vite.main.config.ts` 构建 ESM 的 `.vite/build/index.js` 和 `runner-worker.js`。
- `vite.preload.config.ts` 将 TS ESM 源码打包为单文件 `.vite/build/preload.cjs`。
- `vite.renderer.config.ts` 构建浏览器 ESM 到 `.vite/renderer/main_window/`。
- `test/desktop/launch.js` 按根包 ESM 执行；普通独立示例保留 `.mjs`，仍是 ESM，无需为了统一扩展名改名。
- Vite 负责客户端转译，Vitest 负责普通测试转译；`pnpm run typecheck` 单独运行 `tsc --noEmit`，覆盖源码、TS 测试、scripts 下 TS 工具以及根目录 Forge/Vite/Vitest 配置。构建或测试成功不等于类型检查通过。

preload 的 CJS 产物是 Electron sandbox 的运行边界。sandboxed preload 不支持 ESM imports，并且忽略包级 `"type": "module"`；本项目保留 `sandbox` 和 `contextIsolation`，不为了统一扩展名关闭它们。preload 源码照常使用 `import` / `export`，本地依赖由 Vite 打包；运行时不要求加载额外 ESM 文件。[Electron 官方说明](https://www.electronjs.org/docs/latest/tutorial/esm)

`tsconfig.json` 使用 `module: "preserve"` / `moduleResolution: "bundler"`：客户端由 Vite 构建，普通 TS 测试由 Vitest 加载；显式启动的原生 Node 子进程仍按其入口使用 tsx，不把所有 TS 文件都当作 Node 原生可执行入口。Node 内置模块使用 `node:`；运行时相邻文件通过 `import.meta.url` / `import.meta.dirname` 解析。模块迁移时的依赖版本和结果属于历史记录；当前测试框架迁移后的组合与验证范围见 [验证记录](verification.md)。

Forge Vite 插件为锁定的非预发布版本；其官方集成说明的成熟度提示仍需结合本项目开发启动、生产构建、桌面测试和包装结果判断。初期 TS7 与 ts-loader 的编译接口不兼容已通过改用 Vite 的构建方案消除，不保留双构建链。配置依据见 [Forge Vite 插件文档](https://www.electronforge.io/config/plugins/vite)。

## 实现规范检查

Prettier 保留当前工作树的 LF／CRLF 风格并统一单文件换行，兼容仓库现有 Windows Git autocrlf；不修改本机或全局 Git 配置。

执行 `pnpm run check` 依次运行主 typecheck、typecheck:tooling、lint、format:check；行为测试另执行 `pnpm run test`。`pnpm run format` 只格式化 scripts/quality-files.mjs 登记的完整文件，不默认改写全部历史源码。

TypeScript 固定7.0.2；typescript-eslint 8.71.0 的 peer 为 `<6.1.0`，因此未引入或降级编译器。lint 用现有 Vite 的同版 Rolldown 擦除类型／保留 JSX，source map 映射原源码；真实 tsc 保证类型。Promise／any 检查用固定 TS7 原生 API，成功或失败都关闭所属分析器；升级须重验 API／源位置／门禁反例。

关键 `.mjs` 通过独立 tsconfig.tooling.json strict/checkJs/noEmit。JSDoc 参数、返回值及 JSON unknown 校验对照公开声明，检查实现而非只约束调用者；范围含租约状态／broker／工具链入口及本轮新检查器。其他历史 JS 入口修改时继续登记，不宣称全部 JavaScript 已覆盖。

## 源码导入别名与 shadcn

根 `tsconfig.json` 的 `@/*` 统一指向 `./src/*`；跨职责导入使用 `@/main/...`、`@/renderer/...` 等完整目录前缀。三份 Vite 配置启用原生 `resolve.tsconfigPaths: true`，Vitest 使用独立配置读取同一根映射；显式启动的 tsx 子进程仍读取根配置。shadcn 的五个 aliases 均配置为 `@/renderer/...`；CSS 路径仍相对项目根。不要恢复旧的 `@/* -> ./src/renderer/*` 映射，也不要只改编辑器 paths 而遗漏构建配置。

Windows 隔离实验已验证固定 shadcn CLI 4.21.0 的路径解析、实际生成组件及 Vite 构建。CLI 直接访问 registry 在本机代理环境下未通过；实验通过本机转发取得未经改写的官方响应，具体方法和限制见 [路径方案](import-alias-plan.md)。该版本 tooltip 的终端提示示例仍写 `@/components/ui/tooltip`，生成文件则遵循配置；使用提示示例时需调整为本项目的 `@/renderer/components/ui/tooltip`。这些观察不代表已经确认用户以前的报错原因。

## 安装网络与防火墙观察

本机安装时，npm registry 经现有代理访问出现 TLS reset；让 `registry.npmjs.org` 走 `NO_PROXY` 后安装恢复。该结论仅适用于此次观察：如果已有代理配置遇到同类错误，可在当前 PowerShell 终端保留原值并临时追加该域名后重试；无需关闭 TLS 校验或改写全局代理。

```powershell
$previousNoProxy = $env:NO_PROXY
try {
  $env:NO_PROXY = (@($previousNoProxy, 'registry.npmjs.org') | Where-Object { $_ }) -join ','
  pnpm install --frozen-lockfile
} finally {
  $env:NO_PROXY = $previousNoProxy
}
```

Electron 二进制下载与依赖包下载是独立步骤。本次使用镜像取得对应 Electron ZIP，并已对照官方 SHA-256 校验；镜像下载成功本身不作为完整性证明。常规安装优先沿用 Electron 官方安装流程，若环境需要镜像，应核对版本、平台、架构和官方校验值，具体下载验收记录见 [验证记录](verification.md)。

防火墙检查只发现既有的 **Public 配置文件下 Node 入站阻止规则**。本机 loopback HTTP/CDP 实测正常，未更改任何防火墙规则；没有证据把这些规则归因于 npm 的 TLS reset，也无需为本机工作台广泛开放入站端口。

## 运行数据和验证入口

Windows 开发客户端默认使用 `%APPDATA%\BrowserEvidenceStudio-dev`；打包应用使用 `%APPDATA%\BrowserEvidenceStudio`。环境变量 `BES_DATA` 可指定独立数据根目录。设置 `BES_TEST=1` 运行内置桌面回归时，必须同时提供位于应用数据目录之外的绝对 `BES_DATA`；缺失或无效时进程在建立数据根之前以退出码 2 拒绝启动。profile、run 和 HTTP 连接文件在数据根目录下管理，运行数据不随源码或发行包提交。

客户端启动时应用 `chrome-compatible-v1` 浏览器策略，详情见 [架构说明](architecture.md#34-内嵌浏览器兼容策略)。升级源码后需完全退出旧客户端，再用 `pnpm run start` 启动；仅刷新页面无法更新启动配置。继续选择原项目/profile 即可保留客户端自己的登录环境。开发与打包应用的数据根不同，不能用旧 ZIP 验证新源码，也不要复制普通 Chrome 的 Cookie 或 profile。每次新录制的 manifest 会保存实际策略和 UA。

HTTP 服务只供本机访问，地址和连接文件路径可在客户端“连接与环境”查看。连接文件位于 `connection/agent-connection.json`，包含本次启动的访问令牌；协议见 [HTTP API](api.md)。

| 命令 | 检查范围 |
| --- | --- |
| `pnpm run check` | 主TS检查、登记JS的checkJs、lint／Promise／any与渐进格式检查 |
| `pnpm run typecheck` | tsconfig.json所列TS／TSX及其依赖检查 |
| `pnpm run format` | 格式化scripts/quality-files.mjs登记的完整文件 |
| `pnpm run browser:baseline` | 独立无采集 Electron 对照窗口，默认打开京东；每次使用全新 profile |
| `pnpm run browser:baseline --verify` | 仅访问本机合成站点，验证无调试端口的首次导航/刷新/iframe/弹窗、隔离和关闭 |
| `pnpm run browser:baseline --recording` | 独立构建普通客户端并使用全新数据目录，作为开启采集的对照；项目/profile/run 仍通过原 UI/HTTP 创建 |
| `pnpm run test` | 单元测试和合成站点测试 |
| `pnpm run test:integration` | 构建后执行桌面/profile 重启、五种强杀与两次重开，以及重复退出诊断，共 19 个 Electron 进程 |
| `pnpm run test:desktop` | 与 `test:integration` 相同 |
| `pnpm run test:soak` | 同一桌面入口，增加 30 分钟固定合成负载、性能与证据重开检查；`--soak=1` 为短预检 |
| `pnpm run test:example` | 独立 Chrome 中执行示例；需设置 `BROWSER_EXECUTABLE_PATH`，缺少时跳过 |
| `pnpm run package` | Forge 生成应用目录 |
| `pnpm run make` | Forge 生成 Windows ZIP |

桌面测试自动使用 `output/desktop-<时间戳>/` 保存日志、run 和报告。`desktop-summary.json` 汇总各进程结果；首阶段失败时不会把未执行的重启检查算作通过。强杀/缺少完整报告的进程不会被标为普通测试通过，恢复案例由重开后的独立断言判定。诊断记录位于数据根目录 `diagnostics/`，含实例/PID、最后阶段和退出原因；20 分钟旧快照不证明进程仍在运行。Windows ZIP 与打包 EXE 两进程验证是历史记录，当前源码的最新通过范围与产物对应关系见 [验证记录](verification.md)。

### 无采集浏览器对照

`browser:baseline` 用相同 Electron、`chrome-compatible-v1`、WebContentsView、安全设置和权限拒绝策略，独立启动人工浏览窗口；不初始化 Studio、Puppeteer、CDP 调试端口、rrweb、业务 preload 或 HTTP 控制服务。菜单提供起始页、后退/前进、刷新和关闭；HTTP(S) 弹窗保留 opener 和同一 session。该入口用于诊断，不提供录制或 agent 接管。

默认访问 `https://www.jd.com/`，其他站点可用 `pnpm run browser:baseline --url=https://example.com/`。`--verify` 不接受外站 URL。构建入口为 `src/main/browser/baseline.ts`，启动器直接调用锁定的 Vite，输出到本次 `output/browser-baseline-<时间戳>-<PID>/build/`，不覆盖 Forge 的 `.vite/build`。当前客户端不需要退出。

`--recording` 与 `--verify`、`--url` 互斥，使用现有三份 Vite 配置另行构建正常客户端到 `output/browser-recording-<时间戳>-<PID>/`，全新数据根为其 `data/`。该模式包含正常调试/采集与原 HTTP 协议，需在 UI 或 HTTP 中创建项目、profile 和 run，不自动复制登录态，也不提供新的控制协议。

每次启动在上述独立目录创建新的 `profile/` 和 `session-data`，不继承 `BES_DATA` 或现有登录环境；真实登录需人工完成。目录已被 Git 忽略，可能包含本地登录态，不应提交或分享。`build-modules.json` 保存依赖图，普通运行仅保存启动元数据 `ready.json` 和首次加载结果 `initial-load.json`，不保存网页正文、网络内容或账号信息。首次加载完成不等于登录或业务验收成功。合成模式另写 `verification.json`。

这个对照同时去掉调试/采集初始化，并使用新 profile。若京东正常，还需与新 profile 的正常录制模式比较，不能直接宣布 rrweb 是根因；若仍异常，再评估 Electron 原生能力/session 和标准 Chrome/Edge 模式。详见 [对照记录](browser-compatibility-reference.md)。

## Node + Chromium 协作式开发入口（B3）

此入口是明确启用的有界面开发／测试工具，复用同一资料、回放和执行服务。它不会阻止人工点击或键盘输入；自动化运行时请勿操作受控浏览器，需要操作时先停止执行。只能发现部分目标／导航异常，核验通过不证明运行期间无人干扰。当前不支持执行中的可视人工接管，runner 的此类请求会明确失败。

在项目根目录，使用锁定的 Node/pnpm 和已经安装的 Chromium：

```sh
pnpm run build:node
pnpm run start:node --dev-cooperative-input
```

可选参数为 `--chromium /absolute/path/to/chromium` 和 `--data-root /absolute/private/directory`。未传数据根时，每次生成新的隔离目录；重开须显式传回启动器显示的同一数据根。根必须属于当前用户且不可由其他用户读写，旧 Electron 数据根不会被自动接管或迁移。当前同根租约使用确定性 loopback 端口，碰到占用会保守拒绝；不要通过改算法或另找端口绕过同根排他性。

`--dev-cooperative-input` 缺失、重复选项、相对路径或与 `--headless` 组合会在创建根／监听器／浏览器之前拒绝。模式由本地启动确定，HTTP 请求不能自行启用。此入口仅在 Linux dot 桌面完成本轮真实验证；其他平台的可执行文件解析、焦点和生命周期仍须分别验证，不据 Node API 可跨平台就宣称产品已通过。

启动器显示 owner 页面、共享工作台和非秘密实例清单位置。一次性 owner 票据只显示在本地启动终端，有效期 60 秒；在 owner 页面手动输入，交换为最多 15 分钟的内存会话。终端输入 `pair` 可撤销旧授权并重新签发，不把票据写入脚本、日志、URL 或仓库。关闭页面或丢失回执并不证明后端任务停止；需要时使用明确的停止／撤销／退出入口。

正常使用顺序：

1. owner 页面创建项目及专用 Chromium 环境，开始录制并在独立窗口示范，保存点后停止并封存
2. owner 明确签发本项目回放票据，打开共享工作台编辑字段、选择真实历史节点及固定版本
3. owner 登记本地工作流目录，填写固定版本身份，选择当前页面或从入口执行；不要同时操作业务浏览器
4. 明确选择实际数据集尝试再生成核验报告，在共享工作台读取结果
5. 正常退出并等待排空；若 provider 崩溃，使用只对后端确认断开或页面崩溃的会话开放的“结束中断会话”，保留中断／缺口而非伪造封存，再重开环境

专用 profile 的持久化以正常关闭 Chromium 为边界，不冒称存在与 Electron 等价的即时 flush API。若不得不强制结束，显示并记录持久化未经确认；进程终止未经确认时不释放根租约。保留 `provider` 和 `storageRef`；不复制真实 Cookie，不将旧 Electron partition 交给 Chromium。下载和非受管弹窗在此开发切片被拒绝。当前 owner 状态没有分页，大目录可能超过客户端 2 MiB 响应限制；资料／结果／回放端口仍保留各自预算。

精确构建、通过范围、历史失败及资源保真缺口见 [B3 验收记录](refactor-handoffs/BROWSER-FIRST-B3-20260930.md)。合成证据、profile、日志和临时图片不提交版本控制。

## 升级要求（共同约束）

Node/Electron/Puppeteer/rrweb 升级至少复跑目标身份、导航/弹窗、网络正文、rrweb 录制回放、checkpoint 控制边界、profile 持久化、人工交接能力、取消和关闭清理。Electron 保留输入隔离回归；Node 协作模式验证非独占提示、逻辑边界及不支持交接的明确失败，不冒称物理锁通过。记录实际运行时版本及 lockfile hash，按失败范围调整当前受支持组合，不引入旧 Node/Puppeteer 兼容层。

依赖选择参考 [Node 发布政策](https://nodejs.org/en/about/previous-releases)、[Electron 稳定发布](https://releases.electronjs.org/release?channel=stable)、[Puppeteer 环境要求](https://pptr.dev/guides/system-requirements) 和 [浏览器映射](https://pptr.dev/supported-browsers)。不凭 `latest` 标签自动升级，也不采用 alpha/beta 作为基础依赖。Windows ZIP 是当前分发形式，签名、自动更新和真实账号场景验收仍须分别安排。


## 双宿主兼容回归入口（B4）

在原生桌面上准备匹配的 Node/pnpm 和已安装的 Chromium。Linux 使用以下命令。Windows 可按[双宿主说明](../test/dual-host/README.md)给出带引号的绝对路径，授权读取本次启动的进程树。独立的旧 profile 测试保留原验证范围。

```sh
pnpm run typecheck
pnpm run build
pnpm run build:node
pnpm run test:dual-host --chromium=/absolute/path/to/chromium
node test/dual-host/legacy-profile.mjs --output=/absolute/new/proof-directory
```

主回归在同一源码／构建下串行启动 Electron companion 与显式协作式 Node 入口，同一合成 HTTP origin 与业务输入验证录制、离线精确选取、字段／固定版以及 pass／fail／inconclusive；运行期间不要修改源码、测试或构建。`--host=electron|node|both`、输出目录和证据范围见 [回归说明](../test/dual-host/README.md)。结果目录不得覆盖已有失败记录。

独立 legacy-profile 入口仅新造旧格式 metadata 和自定义 partition，以合成站点正常登录表单建立测试 Cookie；不读取／复制真实账号 profile，也不执行迁移。在 `AWAITING_NATIVE_CLOSE` 时按输出 PID 核对当前合成 Electron 窗口，通过原生窗口控件关闭。保持站点 origin，分别验证同进程重开、独立环境隔离和不同进程重开。它不意味着已验证任意旧 Electron 二进制或真实账号升级。

命令工具与原生桌面可能处于不同执行上下文；若命令上下文无法取得 OS writer guard，保留失败并在获授权桌面上下文执行相同测试，不跳过锁或改数据保护。不要仅为展示进度用 GUI 输入所有命令。当前实际通过／失败和源码身份见 [B4 交接](refactor-handoffs/BROWSER-FIRST-B4-20260930.md)。


## 管理与存档界面回归

```sh
pnpm run typecheck
pnpm run test:integration --management-archive-journey
pnpm run test:integration --result-recovery-journey
```

此入口在既有BES_TEST隔离数据根运行真实生产界面，项目／环境／录制／副本都通过正常UI建立。内部可访问实际BrowserWindow以设置1100×760和1450×935，不新增生产RPC。一次性提交前拒绝／延迟属于明确测试故障注入，都会恢复原方法，不冒称自然故障。

输出记录每个阶段、布局、身份和原件／固定版hash。需可用的原生桌面与匹配Node/pnpm；命令上下文无法获取OS writer guard时在获授权桌面上下文运行，不绕锁。截图明确区分renderer与独立native surface，整窗捕获失败不能包装成整窗通过。相关共享浏览器兼容另用 `pnpm run test:dual-host --chromium=/absolute/path/to/chromium`；具体结果以[当前验证](verification.md)及[唯一进度入口](README.md)为准。10-03 前端候选的完整管理旅程曾因 Windows 外窗／内容尺寸和 175% DPI 断言未通过，旧 09-30 通过记录仅对应其历史构建。
