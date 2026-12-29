# PARAM-01 · 用脚本头部声明固定采集任务的参数

[返回现行待办](next-iteration.md) · [双端架构](dual-runtime-architecture.md)

脚本头部、受管表单与独立 Node 运行时首版已集成。目标是让用户换年份时只改一个值。脚本作者只维护一份参数声明和一份普通 Puppeteer 业务代码。头部只描述输入，不描述点击、循环、请求、选择器或执行顺序。

桌面在[Agent 交付登记](script-delivery.md)或手动登记目录后，从“运行已有任务”自动读取参数，Node 控制台点“刷新脚本参数”。两端由实际入口解析结果返回 `entryKind`，与是否设置参数头部无关。普通脚本（`standalone`）取得页面和输入，可以返回数据或写入日常归档。清单脚本（`workflow`）可以通过运行器提交数据批次。选择固定资料不会改变脚本接口。参见[日常结果与核验](daily-results.md)。

## 现有基础（5304813）

- [Skill](../skills/browser-evidence-studio/SKILL.md) 要求交付 collect.mjs，导出 collect(page,input)，在 import.meta.main 分支独立启动。[入口识别](../src/runner/fingerprint.ts)支持 collect.mjs、collect.js、run.mjs，[worker](../src/runner/worker.ts)保留 run({page,input}) 等不同调用约定。架构文档中的 defineCollector 和包名仍为提案。
- [服务](../src/main/services/dispatch.ts)的 workflowInputSchema 读取清单指定的 schema，无声明时返回 null。[WorkflowInputs](../src/renderer/components/workflow-inputs.tsx)已有不超过 50 项的简单对象控件和高级 JSON。[manager](../src/runner/manager.ts)按清单用 Ajv 校验并计算输入指纹。
- [京东独立示例](../examples/jd-account-export/standalone.mjs)自行处理 argv、schema 和 run 调用。尚无统一头部协议。下文命令和界面均为拟议行为，不代表该示例已支持年份筛选。

## 用户看到的同一个任务

假设示范者在京东订单页选了一次 2024 年。Agent 从教程确认这是下单年份，用户要收全该年订单列表，详情能取则取。示范值只作例子。下列可选年份是假数据，交付时须根据站点和业务范围核实。不能由一次示范推断全部可选年份、默认年份或跨年需求。

```js
// ==BES==
// @version 1
// @name 京东订单采集
// @param year {"title":"下单年份","type":"integer","enum":[2023,2024,2025],"required":true,"description":"选择一个年份，采集该年全部订单列表及可访问的详情"}
// ==/BES==
```

将以上注释放在 collect.mjs 顶部。以下为同一文件后续入口示意，省略站点函数实现。用 pnpm run build:node 生成 .vite/node/bes-runtime.mjs，复制到脚本旁。独立项目锁定 puppeteer，或安装 puppeteer-core 并指定 PUPPETEER_EXECUTABLE_PATH。Node 24 直接执行，无需启动 BES。

```js
export async function collect(page, input) {
  await openOrdersAndCheckAccount(page)
  await selectYearAndVerifyFirstPage(page, input.year)
  const orders = await readAllListPages(page)
  return await enrichAvailableDetails(page, orders)
}

if (import.meta.main) {
  const { runStandalone } = await import('./bes-runtime.mjs')
  await runStandalone(import.meta.url, collect, process.argv.slice(2))
}
```

| 入口 | 操作 | 传给 collect 的 input |
| --- | --- | --- |
| BES | 登记同一目录，选择授权环境，从起点开新页，在“下单年份”单选 2024，确认试跑 | `{"year":2024}` |
| Node | `node collect.mjs --year 2024` | `{"year":2024}` |
| Node 文件 | 将右栏对象写入 year.json，执行 `node collect.mjs --input ./year.json` | `{"year":2024}` |

`node collect.mjs --help` 单独使用，输出任务名、用法、字段名、标题、类型、必填性、可选值、说明和已声明默认值。示例字段显示为 `--year <integer> 下单年份（必填，2023 | 2024 | 2025）`。不启动浏览器或要求登录。直接执行 JS 仍会运行模块顶层，Agent 必须把副作用放进函数，查看陌生脚本帮助应使用宿主静态预览。

业务函数从约定入口重设筛选，核对选中年份和刷新后的第一页。逐页按订单 ID 去重，以明确末页或已核实的分页终止信号收口，对照可用总数。重复游标、漏页、年份错位或总数不符均报告列表未完成。保留全部列表行，再逐单补详情，标明成功、无入口、无权限或读取失败及来源，真实空值单列。身份失效或取消立即停止后续操作。列表完整度、详情覆盖率和来源核验分别报告。若后来明确需要多年，先逐年独立调用并分别留痕。

## v1 读取与执行规则（建议）

1. 只读已登记的实际入口 UTF-8 源字节。跳过可选 BOM、首行 shebang 和空行，在首个内容行识别上述标记，兼容 LF/CRLF。逐行读取至结束标记，头部上限 32 KiB，保留行号。只允许一块，保留标记独占注释行，错位、重复、缺尾或超限报错。无标记按旧路径处理。禁止为读取表单导入、执行脚本或访问站点。
2. version 是协议主版本，必填且仅支持 1。name 为单行纯文本。每个 param 为一个标识符和单行严格 JSON 对象，按声明顺序显示。键限 ASCII 字母开头的字母数字及下划线，保留 help、input、constructor、prototype 和原型链键。拒绝重复字段、重复 JSON 键、未知指令和未知属性。使用能检测重复键的 JSON 读取器。标题、说明按文本渲染。
3. 仅 type 必填，限 string、integer、number、boolean。可加 title、description、required（默认 false）、非空同型无重复 enum、数值 minimum/maximum、可选字段的同型 default。拒绝矛盾范围和非法默认值。生成内存对象 schema，required 汇总到根，additionalProperties 为 false。无需维护第二份参数文件。带头部的入口若同时指定 manifest.inputSchema，明确报冲突，迁移时在新版本移除重复来源。无头部的旧清单、无 schema 脚本及 run 入口沿用原行为。
4. 每次只接受一个输入对象。表单和高级 JSON 编辑同一草稿。Node 文件与逐项参数互斥，拒绝重复开关、缺值和未知键。仅 argv 文本按声明转型，数字须符合 JSON 数字语法且有限，整数须安全，布尔仅 true/false。文件和界面 JSON 不做字符串转数字。只给缺失键补已声明默认值，保留 false、0 和空串，null 不能代替缺失。示例暂要求显式选年，默认年份策略待确认。
5. 两端共享纯解析、补值和校验函数。Ajv 严格校验，不隐式改值。BES 在取得控制权前复核提交时的脚本指纹、头部与输入，快照再核对一致性，变更则要求刷新确认。以最终对象计算 inputSha256 并原样传给 worker。Node 从自身 URL 读头部，校验后才动态加载 Puppeteer。宿主导入只调用命名导出，授权失败不得回退独立启动。沿用双端架构的取消、页面所有权和关闭顺序。
6. 表单按 enum 优先单选，其余用文本、数字、布尔三态（未设/是/否）。显示必填、范围、默认来源和字段错误，允许清除。复杂旧 schema、超过 50 项或草稿不可解析时保留 JSON。读取失败保留原文，协议损坏或版本未知阻止运行，不能靠 JSON 绕过。切换项目、目录或同路径新指纹时重新加载，按上下文和请求轮次丢弃过期响应，禁止旧值静默套用。
7. 声明错误定位文件行号，输入错误定位字段并给出允许值，例如“year 必填，请选择下单年份”。Node 参数错误退出 2，执行失败退出 1，成功退出 0。正常 stdout 只输出业务 JSON，诊断走 stderr。BES 在运行记录、Node 在独立运行报告中保存运行 ID、入口与依赖指纹、协议和运行时版本、参数来源、补默认的键、实际业务参数和输入指纹、完成状态与缺口。校验失败记录阶段和原因，不虚构实际执行值。登录凭据、连接地址及 profile 不进入业务参数或报告。

## 实施顺序与验收清单

[按次归档](daily-results.md)已使用同一合成入口验证年度参数、输入摘要、截图、取消及独立重开。下面第五项的完整跨端示范、分页缺口和账号切换仍待验。

- [x] **一，共享契约。** 在 src/runner 新增 script-inputs.ts，复用 fingerprint.ts 的入口选择和输入哈希。参照 portable.ts 单独打包 Node 可用模块，根 package.json 提供受保护构建入口，不引入第二套工作区。新增 test/unit/script-inputs.test.ts，覆盖上述头部、BOM/CRLF、恶意文本不执行、错误版本、重复键、双来源、缺值与假值、非法类型和旧脚本。
- [x] **二，独立启动。** 新增 src/runner/standalone.ts 和 test/release/script-inputs.test.mjs，验证帮助和错误均不开页、两种传参得到相同哈希、导入无启动副作用、取消和资源释放。优先验证 collect.mjs，collect.js 按实际模块格式测试，保留旧 run.mjs 和现有独立示例。
- [x] **三，接入 BES。** 修改 src/main/services/dispatch.ts、workflowInputSchema 对应契约、src/renderer/app.tsx、WorkflowInputs、manager.ts 和运行报告；核对 worker.ts 透传。扩展 test/renderer/workflow-inputs.test.tsx 及 test/unit/runner-snapshot.test.ts，覆盖单选数字类型、JSON 往返、延迟响应、同目录换版、绕过界面提交与快照漂移。新增或完整整理文件登记 scripts/quality-files.mjs，定向回归后执行 pnpm run check。
- [x] **四，更新生成指导并验收。** 修改 skills/browser-evidence-studio/SKILL.md 和 docs/dual-runtime-architecture.md。指导 Agent 先确认业务范围，只暴露用户会改的业务值，固定入口、分页和详情策略写在 JS 内。交付单文件、依赖版本、帮助示例、等价调用及缺口说明。不得照搬网页指令或把示范值写成默认值。
- [ ] **五，真实路径合成验收。** 扩展 test/desktop/runner-scenarios.ts。核对受保护构建清单，在合成站示范一次选 2024，停在第二页后关页。关闭 BES 独立跑 2025，再从 Electron 和浏览器工作台分别登记相同文件、选择 2025 从头运行。预置跨页重复、无详情和真实空值，逐端比对预期 ID 全集、详情状态、来源和参数指纹。换数据再跑，另测漏页、错账号、取消及历史失败保留。各端独立取证，脚本执行成功不能替代来源验收。无需真实京东账号。
