# Browser Evidence Studio

面向人工示范、agent 开发和逐项验收的本地 Electron 浏览器工作台，Windows 桌面优先。

先独立准备登录环境 → 人工示范并创建统一保存点 → 绑定字段、说明需求并固定任务版本 → Agent 读取该版资料、提出普通 Puppeteer 代码与实现映射 → 确认后执行并检查同版数据与来源。

**当前为可运行的开发版本。** 产品基线和当前交付以 [文档入口](docs/README.md) 为准。历史录放、安全、执行与发布证据保留各自版本和范围，不能代替新产品路径。最新候选、独立复走结果与尚未完成项见 [验证记录](docs/verification.md) 和 [进度与接续](docs/progress.md)。核心交互确认前不自动展开后续全面长测与打包。

## 开发启动

在当前工作树的根目录使用 Node 24.21.0 和 pnpm 12.31.0。使用 Corepack 的终端可先执行一次 `corepack enable pnpm`，再核对版本并启动。

```sh
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm run setup:electron
pnpm run start
```

前两条命令应分别输出 `v24.21.0` 和 `12.31.0`。项目用 `package.json` 指定 pnpm 版本，用 `pnpm-lock.yaml` 锁定依赖。安装说明和平台差异见[环境与依赖](docs/environment.md#安装和启动)。

构建使用 Electron Forge + Vite + React，根包采用 `"type": "module"`。源码与配置统一使用 ESM，Forge/Vite 配置使用 TypeScript；为保留 Electron sandbox，preload 单独打包为 `preload.cjs`。类型检查独立执行，模块边界及安装问题见 [环境与依赖](docs/environment.md)。

## 第一次操作

首次体验可在开发构建后运行 `pnpm run demo:product`，它启动可见应用和本机合成订单站点，并打印全新的隔离数据目录与登录入口；不会替你创建任务、环境或资料。不要用真实账号做工具测试。

1. 新建项目，添加命名登录环境并填写入口，点击“打开环境”。确认处于未录制状态后登录。可以检查登录状态，或点击“保存登录状态”保留持久化数据。保存后仍需核对登录是否有效。
2. 选“制作新任务”，开始录制并按平时的步骤操作。可选择录制讲解。结束并封存后，实时页面和环境继续保留。
3. 核对示范时间和编号。点“交给 Agent”确认只读授权，或用“导出示范教程”预览并下载离线文件。先让 Agent 复述任务和缺口，确认后再写脚本。可以从“任务授权”撤销在线访问。
4. 审阅代码后，点“审阅并登记脚本”，填入可信目录并登记。以后打开已有脚本的项目会默认进入“运行已有任务”。核对环境、参数和入口后点击“运行脚本”，在“日常运行”里查看结果或准备一次新的重试。
5. 如需逐项核对来源，打开“更多工具”。在“保存点工作区”整理需求与字段，在“存档”保存固定版本，在“实现与结果”确认映射、选择固定资料并执行能提交数据批次的清单脚本。打开结果中心，确认数据范围后主动核验。普通脚本的返回值和日常归档不能替代批次。

详见[任务入口与交接](docs/refactor/14-interaction-spec-and-acceptance.md)、[日常结果](docs/daily-results.md)和[资料与存档](docs/design.md)。

### 从网页选取元素

**实时页：**从保存点的“添加所需字段（实时页面）”开始选取，点击目标后回到字段编辑并保存。工具不会改写业务元素原有样式；Esc 或取消退出，不删除已有绑定。浏览器下方的独立“选取元素（实时页）”用于观察当前对象；正式资料绑定由上述字段入口完成。

**历史页：**选择卡片并点击“查看来源”，在可靠历史位置点击“从历史页绑定元素”，选中节点并保存字段。普通注释使用独立的“在历史页选择元素”入口；注释不是字段绑定的必填条件。替换绑定需要重新选择，删除绑定必须点击“解除绑定”并确认；只改说明、切卡或切 tab 应保留原目标。

历史回放只使用保存的材料，来源缺失时显示缺口。候选定位器不代表已验证可复用。实时来源不会回填过去未记录的位置。

异常退出后，客户端从保存的证据重建验收记录。未提交完整终态的执行显示为中断，仍可查看已保存的 checkpoint，并准备新 run 重新验收。无法打开的存档可在恢复区域检查原因；只有确认旧 writer 已退出或 PID 已重用时才安全回收，身份未知或锁损坏时保留原件并说明原因。

合成站点的订单、账号和二维码都是假数据。订单示例包含分页、去重、详情关联和分页终止；`normal`、`duplicate` 应通过，`missing`、`wrong-image`、`empty-middle` 应产生验收失败。普通脚本也可由 Node + 独立 Chrome 执行，无需启动 Electron；环境、输入及独立测试命令见 [示例说明](examples/orders/README.md)。

## 常用命令

| 命令 | 用途 |
| --- | --- |
| `pnpm run start` | 启动开发客户端 |
| `pnpm run build` | 构建 main、preload、renderer 和 runner worker |
| `pnpm run demo:product` | 启动空隔离数据的可见合成演示（先 build） |
| `pnpm run test:journey` | 从空数据经可见 UI 完成同版任务与退出重开验证 |
| `pnpm run check` | 检查源码、工具类型、lint 和渐进格式 |
| `pnpm run typecheck` | TypeScript 类型检查 |
| `pnpm run test` | 单元、renderer 组件与合成站点测试 |
| `pnpm run test:integration` | 构建后执行真实 Electron 场景、profile 重启、五种强杀恢复与再次重开，以及退出诊断 |
| `pnpm run test:desktop` | `test:integration` 的别名 |
| `pnpm run test:soak` | 在桌面场景中加入 30 分钟固定合成负载、性能与证据重开检查；追加 `--soak=1` 可做短预检 |
| `pnpm run test:example` | 独立 Chrome 中执行普通 Puppeteer 示例；需设置 `BROWSER_EXECUTABLE_PATH`，未设置时跳过 |
| `pnpm run package` | 生成未签名的应用目录 |
| `pnpm run make` | 生成 Windows ZIP 分发包 |

桌面测试使用独立的 `output/desktop-<时间戳>/` 数据目录，保存日志、证据及 `desktop-summary.json`。默认覆盖 19 个 Electron 进程；只有主场景、profile 重启、各恢复和退出诊断断言全部成功，总结果才通过。强杀进程和无完成报告的正常关窗本身不计测试通过。打包输出在 `out/`；命令存在不代表发行验收已完成。

## 数据与协作边界

- Windows 开发数据默认保存在 `%APPDATA%\BrowserEvidenceStudio-dev`，打包应用使用 `%APPDATA%\BrowserEvidenceStudio`；开发和测试可用 `BES_DATA` 指定独立目录。项目/profile 隔离登录状态，每次录制和验证分别保存 run。
- “连接与环境”显示本机 HTTP 地址与 `connection/agent-connection.json` 路径。agent 按 [HTTP 协议](docs/api.md) 使用该连接文件；访问令牌每次启动生成，不写入仓库。
- 人工持有控制权时，受管执行连接阻断新操作；停止、超时和未回复都不会被当作人工处理成功。checkpoint 输入蒙版只阻止输入，不冻结站点脚本或网络。
- 原始证据追加保存；缺失、截断和真实空值分别记录。默认读取摘要，再按 ID 获取有界正文。页面和保存的数据均作为不可信输入。
- 普通业务脚本使用 Puppeteer，分支和循环保留在代码中，manifest 只声明契约。客户端不提供运行时 AI 自愈；修改后需要重新验收。
- 浏览器采集不覆盖独立 Node HTTP/Axios、手机端或其他进程的网络；profile 首版不承诺跨机器迁移或完整浏览器状态快照。

录制、profile、导出和测试输出均由 Git 忽略；不要提交真实 Cookie、账号或录制内容。

## 文档

- [进度与接续](docs/progress.md)：当前完成范围、主目录、验证状态与下一步。
- [产品设计](docs/design.md)、[技术架构](docs/architecture.md)、[实施计划](docs/implementation-plan.md)：范围、协议和里程碑。
- [环境与依赖](docs/environment.md)、[验证记录](docs/verification.md)：复现环境、实际结果和未完成项。
- [HTTP API](docs/api.md)、[订单示例](examples/orders/README.md)：agent 接入与普通脚本交付。
- [调研依据](docs/research.md)：技术决策和已知边界。

这是独立客户端，不依赖旧 agent-browser-evidence 仓库、daemon、录制格式或安装路径。
