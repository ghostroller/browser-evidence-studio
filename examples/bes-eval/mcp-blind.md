# ORDER-001 通过 MCP 读取示范与交付

本页只给评测方。需要合并了教程和交付工具的 [BES MCP 源码](../../docs/mcp.md)、锁定依赖与本机 Chrome。接入实际客户端时另见 [Codex 配置和连接自检](../../skills/browser-evidence-studio/references/codex.md)。这组测试无需注册 Codex，不读取用户连接，使用当前工作树的 pnpm 入口和一次性回环实例。只运行已审核的合成源码，不在真实项目执行，不把本机目录隔离当作安全沙箱。

## 从零开始一轮

以下为 PowerShell 示例。用独立终端，按实际情况描述生成方。每轮使用新的 UUID。评测方创建专用 ChromiumStudio 与合成订单站，在无头 Chromium 中实际点击翻页和详情，封存录制并通过受信测试端签发只读授权。工具通过 stdio 调用，按同一快照串行读取 summary、steps、responses、transcript，复核分片、条数、完整字节数和 SHA-256，再生成题面。

```powershell
$env:BROWSER_EXECUTABLE_PATH = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
$env:BES_BLIND_ID = [guid]::NewGuid().ToString()
$env:BES_BLIND_MODE = 'shared-agent'
$env:BES_BLIND_AGENT = '填写模型、会话隔离、工具权限和人工参与情况'
$env:BES_MCP_BLIND = 'prepare'
$root = Join-Path 'output/mcp-blind' $env:BES_BLIND_ID
$trial = Join-Path $root 'trial'
$tool = 'examples/bes-eval/blind.mts'
pnpm test test/unit/mcp-blind.test.ts
```

仅把 `$trial/packet/instructions.md` 与 `$trial/packet/tutorial.json` 给未继承上下文的生成方。允许的通用工具仅用于读取这两份指定输入和写出本轮源码。不要提供父目录、完整 Skill、MCP 连接、判分、参考实现、历史报告或提示。无共享目录、记忆或其他访问能力的独立环境才能填 external-agent。同机共享工具的会话填 shared-agent。业务歧义、污染或人工介入按[停止与记录约定](blind.md#冻结测试反馈)单列。

## 冻结并交付同一份源码

评测方先审核独立提交的 UTF-8 collect.mjs。确认任务范围、无站外访问、文件、进程或隐藏接口操作。以下第一条的路径为本轮提交。每步单独检查结果，失败就保留并排查。

```powershell
pnpm exec node $tool freeze $trial (Join-Path $root 'first.mjs')
$env:BES_MCP_BLIND = 'deliver'
pnpm test test/unit/mcp-blind.test.ts
pnpm exec node $tool test $trial
pnpm exec node $tool test $trial
pnpm exec node $tool summary $trial
Remove-Item Env:BES_MCP_BLIND
```

- 交付阶段重开本轮专用合成工作区，核对项目、环境、示范、原始教程及冻结源码，单独签发一次交付授权。只通过 `bes_delivery_inspect`、`bes_deliver_script` 和同进程 `bes_job` 登记。成功回执在 `$root/receipt-<jobId>.json`，核对其中 trial、tutorial 和 script 与本轮 summary 一致。登记不会执行脚本。
- 每次 test 都由独立 Node 进程在新页调用同一冻结文件的 collect(page,input)，使用本轮随机订单和既有判分器。保留各次报告，核对运行 ID、脚本摘要、数据集摘要和三页响应。此路径覆盖独立 Node 调用和合成登记。没有调用 `bes_execute`，不涉及真实用户 UI、受管来源核验或人工接受。
- 首次失败后可用 `pnpm exec node $tool debug $trial`，只向生成方回传审核过的开发现场 scene.json。修订版换文件名，再按 freeze、deliver、test 顺序进行。保留所有失败、调试次数、修订与人工介入。不要重复交付同一冻结版本。旧的 run.mjs 题面仍用原 prepare 命令，两种入口不互相回退。
- 需要离线准备相同接口的题面时可用 `prepare-collect NEW_DIR TUTORIAL MODE AGENT`，沿用原有冻结、调试、测试命令。仅凭离线执行不能声称测过 MCP。

## 预写负控

另开一轮。以下回归在完整录制、读取和登记后执行一份故意抛错的合成脚本，断言首次独立执行确实失败且保存正确原因。缺失浏览器变量或协议工具必须排查。未设置 BES_MCP_BLIND 时 Vitest 跳过这项可选测试。回归通过不计模型生成成绩。

```powershell
$env:BES_BLIND_ID = [guid]::NewGuid().ToString()
$env:BES_MCP_BLIND = 'regression'
pnpm test test/unit/mcp-blind.test.ts
Remove-Item Env:BES_MCP_BLIND
pnpm test test/unit/mcp-check.test.ts test/unit/mcp.test.ts test/unit/mcp-handoff.test.ts
pnpm exec node --test examples/bes-eval/mcp-tutorial.test.mts examples/bes-eval/blind.test.mts examples/bes-eval/oracle.test.mts
pnpm run check
```

## 2026-12-30 合成验证

Windows 本机，Node 24.21.0、pnpm 12.31.0、无头 Chrome 159.0.8154.113。基线为 4a48977，依次采用 612113f、3d9bd33 的 MCP 源码。下列 ID 和 SHA-256 仅列前八位，原件保存在本工作树忽略的 output 目录。未构建或运行可见 Electron。

| 类型 | 证据与结论 |
| --- | --- |
| 新录制与分段读取 | 3d9bd33 加本次改动，入口 mcp-blind.test.ts 为 8a2f6cfa，教程组装器 e3a91997。目录 2816998c，示范 1581658c，28 步含两次点击、6 条响应样本，教程 194fa52f，通用说明 f1da1d52。 |
| 同机新上下文 | 生成方只读两份题面并写出首版，未继承会话。shared-agent 试验 71fa5db9，冻结源码 b989816a，MCP 登记作业 e84440c4 成功，回执摘要一致。 |
| 独立换单 | 运行 b6fdd67a、142f09f7 对应数据集 d4fd9a86、164f0930，同一首版两次通过，均覆盖三页。零调试、零修订、零人工介入。运行器 c7d6175a、候选入口 1aaa9524、盲测入口 50f6ae51、判分器 25da7ca5。sourceVerification 为 unassessed。 |
| 预写负控 | 独立目录 930bed4a，simulation。脚本 07b2fd61 登记成功，执行按预期失败并保留 synthetic-negative。 |
| 原离线入口 | 另一次 shared-agent 在 output/M09-shared。4a48977 上首版 c4473e93 先遇沙箱内 Chrome 启动失败，原样复跑在详情等待超时。只反馈开发现场 effbaa30，生成方一次修订。在 612113f 上同一修订 fa553b04 连续通过 c2ff6523、d5bdf544。该轮没有走 MCP。 |

两次生成均是同机独立上下文，未证明外部隔离、真实账号适用性、受管执行、人工交互接受或多轮成功率。未统计模型成本。首次新录制验证等待导航超时，改为等待列表变化及详情实际路径和图片后封存成功。612113f 缺少教程工具，3d9bd33 重做合成验证。首次沙箱联合回归无法发布写锁，在允许临时目录硬链接的环境重跑通过。

最终定向 Node 测试 11 项、Vitest 10 文件 35 项（MCP 自检、协议、交付、浏览器、执行和已有 HTTP 调试、教程、登记）、单独的合成回归与 pnpm run check 均通过。Codex CLI 0.179.0 仅在一次性 CODEX_HOME 中检查 Windows 注册示例，mcp list 识别 stdio 与两个环境变量。实际握手、27 个工具名核对和连接自检使用官方 SDK。未改用户全局配置，未验证真实 Codex 会话中的工具调用。
