# ORDER-001 本地功能基准

新 Agent 评测使用[隔离盲测与自主调试](blind.md)。下方命令仅校准既有脚本。旧 tutorial.md 含问答，prompt.md 含业务规则，均不得作为新盲测输入。

在根目录用 Node 24.21.0、pnpm 12.31.0 和已安装的 Chrome。首次执行 `pnpm install --frozen-lockfile`。PowerShell 示例

```powershell
$env:BROWSER_EXECUTABLE_PATH = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
pnpm exec node --test examples/bes-eval/oracle.test.mts
pnpm exec node examples/bes-eval/run.mts
pnpm exec node examples/bes-eval/run.mts D:\synthetic\run.mjs examples/bes-eval/prompt.md examples/bes-eval/tutorial.md normal
```

无参数即一键运行仓库 examples/orders/run.mjs，默认 duplicate 会在第二页重复上一页一笔。可选位置参数依次为单文件脚本、提示词文件、教程文件、变体。normal 和 duplicate 应通过。用 missing 或 empty-middle 做负控时应失败。固定 7 笔 3 页，当前不覆盖可变页数。原站 wrong-image 依赖固定订单号，暂用单测覆盖图片错配。

## 一次示范与复测

仅向生成方提供 prompt.md、tutorial.md 和授权的公开开发站。文字教程与问答可直接复用，未采集真人操作。生成方应在无仓库、无评测目录访问权的独立环境中开发。保留每次实际使用的两份文件，改版另存。审核后由测试方提交单文件 run.mjs，接口见提示词。默认示例用于校准，文件哈希只标识本次选用的材料，无法证明脚本生成时实际读取过它们。未运行模型或测量成本。

运行器把脚本复制到新的系统临时目录，再生成新订单，只有当前进程里的合成站数组被换成业务投影。页面仍由原站提供。父进程持有答案，子进程使用空白浏览器的首个 Page，60 秒内返回可 JSON 序列化的数据。不要自行关闭浏览器或另开页面代替传入的 Page。仅运行已审查、无外部依赖的可信合成脚本。进程分离不提供恶意代码沙箱，子进程具有本机用户权限。不要向生成方开放评测机。

## 判读

退出码 0 表示本轮脚本正常结束、观察到对应变体三页列表成功响应且两组数据逐笔匹配。其他情况非零。终端 dir 指向本轮 candidate.mjs 和 report.json，后者含独立 runId、executionId、数据指纹、脚本与材料 SHA-256、锁文件、Git HEAD、浏览器、耗时、实际返回值和 failures。保留临时目录供测试方核查，勿提交或回传给生成方。没有读取历史报告的入口。识别码仅用于本工具。

environment、execution、oracle、cleanup 分别表示环境、脚本进程、验收器异常和关闭失败。分页声明错误为 pagination，缺少实测响应为 missing-page-evidence。orders 或 details 后跟 missing、duplicate、unexpected 或字段名表示业务差异。未发货的 trackingId 必须显式为 null。先结合结果与终端异常归因，不能仅凭漏单断定模型误解。

这里直接运行源码，无 Electron 构建。通过只覆盖一次无头浏览器功能执行。BES 受管来源证明、隔离安装交付、外部 Agent 独立性与真人接受度仍需分别验证。
