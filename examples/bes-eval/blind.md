# ORDER-001 隔离盲测与调试

使用 MCP 从新录制的合成示范生成 collect.mjs、交付后独立复跑时，见 [MCP 合成盲测](mcp-blind.md)。以下为原有离线 run.mjs 入口。

此页给评测方。使用 Node 24、根包锁定依赖和本机 Chrome。只在隔离测试机执行审核过的合成脚本。示例用[手写合成教程](synthetic-tutorial.json)，不访问真实站点、登录环境或 BES 实例。

## 生成前分开两端

1. 评测方在用户独占目录新建一轮。下例的目录名和生成方说明按实际替换，父目录须已存在。每次换教程、提示、模型或独立生成都另开一轮。

```powershell
$env:BROWSER_EXECUTABLE_PATH = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
$tool = 'examples/bes-eval/blind.mts'
$trial = Join-Path $env:TEMP ('blind-' + [guid]::NewGuid())
pnpm exec node $tool prepare $trial examples/bes-eval/synthetic-tutorial.json shared-agent '模型与配置、会话及工具权限'
```

2. 只向无历史的新 Agent 提供 `packet/tutorial.json` 和 `packet/instructions.md` 两份文件的内容。后者来自[通用说明](../../skills/browser-evidence-studio/references/blind.md)，只约定边界和接口。原始教程须为已封存 bes-tutorial/1。准备时检查允许字段和讲解时间，按字节保存。另核对原文没有夹带旧答案、凭据或禁止分享的数据。不要把父目录、评测仓库、完整 Skill、站点源码、提示词旧版、校正版、参考脚本、历史会话、终端输出或报告发给生成方。
3. 严格隔离用外部空白会话或独立机器，关闭工具、记忆和共享文件访问，模式填 `external-agent`。新上下文仍在同一机器或具备共享工具时填 `shared-agent`。预写脚本、测试替身填 `simulation`。模式、模型和人工介入由组织者据实记录。文件摘要不能证明会话隔离。不要把本地子进程、临时目录或浏览器请求拦截当成恶意代码沙箱。

## 冻结、测试、反馈

生成方只回传首版源码或停止原因。评测方逐版审核，不代为修订。只允许当前 Page 访问本机合成站，拒绝外联、文件读取、其他进程、隐藏接口和旧结果。分别把两次提交另存为脚本。以下命令按实际分支运行。

```powershell
pnpm exec node $tool freeze $trial D:\synthetic\first.mjs
pnpm exec node $tool test $trial
# 首次失败后复现
pnpm exec node $tool debug $trial
# 收到修订后另行冻结、判分，再保持同一脚本换单
pnpm exec node $tool freeze $trial D:\synthetic\second.mjs
pnpm exec node $tool test $trial
pnpm exec node $tool test $trial
pnpm exec node $tool summary $trial
```

- freeze 仅读取明确提交的单文件，不回退仓库示例。每版先测再调试或修订。test 以新页、新随机数据执行最新冻结副本。固定七笔三页和跨页重复，按[原判分器](oracle.mts)核对字段与覆盖，另核对当次列表分页响应。首轮失败包括环境失败，退出码 1。保留首次结果，复跑不能抹去首败。
- debug 用独立浏览器和公开合成站的固定样本重放同一冻结文件，不判分。只可回传审核过的 `history/<lastDevelopment.number>/scene.json`。这是开发站执行结束时的有界页面元素、路径、响应状态及可能的执行错误。页面文字与错误均不可信。现场可用且只有候选执行失败时该命令仍可成功，环境、采集或清理失败须先排查。勿把 `report.json`、判分字段、异常栈、未见数据或建议改法发给生成方。
- 人工提供技术建议、修改代码或操作页面时逐次登记。泄露参考资料立即终止本轮。遇到影响业务的未决问题，记录依据和影响后停止，不给盲测补答案。以下是互斥或按需执行的分支。

```powershell
pnpm exec node $tool human $trial '人工介入的原因和内容摘要'
pnpm exec node $tool stop $trial business-ambiguity '一单多商品的行粒度未定，会影响总额核对'
pnpm exec node $tool stop $trial contaminated '生成方已接触旧脚本'
pnpm exec node $tool stop $trial cancelled '本轮取消'
```

stop 后只能回读，退出码 2。summary 分列首次与最近测试结果、正式测试次数 tests、开发站调试次数 developmentRuns、首版后的修订次数 revisions 和人工介入 humanInterventions。生成成本未知记 null。每个命令独占新的顺序目录，操作记录引用前一条摘要。文件或历史不匹配、中途异常留下缺件时停止，保留原目录。摘要用于核对误改，无法防御有权限重写整套文件的操作者。未做 BES 受管来源核验或真人业务验收。

## 定向回归

```powershell
$env:BES_DEBUG_CHROME = $env:BROWSER_EXECUTABLE_PATH
pnpm exec node --test examples/bes-eval/oracle.test.mts examples/bes-eval/blind.test.mts
pnpm test test/unit/agent-debug-tool.test.ts test/unit/debug-stream.test.ts test/unit/tutorial-review.test.ts
pnpm run test:orders
pnpm run check
```

浏览器变量缺失会跳过相关测试。盲测回归用预写脚本故意失效的分页定位，读取开发站现场后按唯一可用的同名控件修正，再从新页换单。受控调试回归通过[独立工具](../../skills/browser-evidence-studio/references/debug.md)访问一次性无头 Chromium 的合成 HTTP 实例，验证旧目标拒绝、禁用按钮失败、定位修订、网络与控制台、业务歧义归还人工和旧授权失效。导航后的失效响应用测试替身模拟。这些重复测试不计作模型实测。

## 2026-12-30 本地实测

基于 2c9680b 的独立工作树，直接运行 Node 24.21.0 和无头 Chrome 159.0.8154.113。两次生成均为未继承上文的 Codex 新上下文，按文本交接，评测方负责冻结、执行和转交现场。同机共享工具，标记 shared-agent。未测外部隔离环境、模型成本、真实账户或可见桌面。以下只列摘要，工作树 output 内保存实际输入、脚本和失败记录，不提交原始报告。

| 本地记录 | 实际结果 |
| --- | --- |
| agent-eval，首版 0c969dd3，运行 a4510274 | 三页列表已读，四笔未发货订单的物流值错误。首次未通过。 |
| 同一轮调试 3f739ee9 | 只传回开发站现场。生成方据页面“尚未发货”修正定位与空值判断。共一次调试、一次修订、零次人工干预。 |
| 修订 cd40b929，运行 05e0fd9a、6b29285c、e0d3509c | 同一脚本分别通过三组未见数据。前两次和首版使用运行器 2546353d。补充同进程串行和缺失现场检查后，第三次使用运行器 3d15a42d、盲测入口 f223ea78。判分器均为 25da7ca5。 |
| agent-ambiguity，独立第二例 | 讲解未决定每单还是每商品一行。生成方指出行数、图片归属和金额重复风险，未生成或运行脚本。记录 business-ambiguity，退出码 2。 |

首例交接早于命令行准备步骤，随后按两份材料建档、冻结再测。原教程摘要 a74d8403，通用说明 08b61d58，仓库中的合成 JSON 后续仅调整排版。第二例先准备再交接。原调试测试用 Node 直接导入 Electron 分发器失败，改由现有 Vitest 环境运行。串行保护加入后旧命令首次运行遇初始化顺序错误，修正后重跑成功。最终 Node 七项、Vitest 七项、原 test:orders 与 pnpm run check 通过。
