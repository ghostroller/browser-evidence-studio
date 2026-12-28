# 下一轮修改需求

本页持续收集需求。只有“已确认需求”进入开发范围，交互建议和技术选型可分别讨论。当前实现基线为 `ab44e5d`。

| 状态 | 事项 |
| --- | --- |
| 已实现 Electron 连接信息指引，安装版待测 | 01 · 在应用内提供 BES Skill 注册指引弹窗 |
| 已确认，待实现 | 02 · BES 初期完全移除脱敏 |
| 已确认，待实现（低优先级，后置） | 03 · 登录环境与账号授权管理工作台 |
| 已确认长期方向，未排期 | [04 · 完善 BES 内置浏览器与人机协作](desktop-browser-benchmark.md) |
| 待评估 | 在现有本机 HTTP API 上增加 MCP 工具适配 |
| 待评估 | 提取可复用的 BES 客户端 SDK，是否对外发布另议 |
| 暂不考虑 | BES CLI 工具 |
| 已登记，待实现 | [PARAM-01 · 从固定脚本头部生成 BES 参数表单与 Node 帮助](script-inputs.md) |

## 实施优先顺序

**当前重点是生成可独立运行的固定任务脚本。** 先按以下顺序打通从人工示范到试跑核验的流程。

1. 用户通过人工网页示范制作教程，可选录制语音讲解。若录制了语音，录制结束后离线转写。
2. 外部 Agent 通过 BES Skill 理解教程和相关资料，必要时向用户澄清影响脚本实现或核验的业务歧义。
3. 外部 Agent 生成可独立运行的 Puppeteer 固定任务脚本，试跑脚本并核验结果。

上述流程打通后，再实施需求 03，支持脚本重复运行时复用登录状态。登录管理工作台不阻塞上述任何步骤。

## 已确认需求

### PARAM-01 · 固定采集脚本的双端参数

承接实施顺序第 3 步。由 Agent 在普通 Puppeteer 文件头声明业务参数，两端复用同一校验和采集函数。按[设计与验收清单](script-inputs.md)分阶段实施。先用京东订单单年筛选验证两端等价、列表完整和详情缺口可追溯。默认年份策略待定，多年按需扩展。

### 01 · 在应用内说明如何注册 BES Skill

用户希望在 Browser Evidence Studio（BES）中打开一个弹窗，了解如何把随应用提供的 `browser-evidence-studio` Skill 注册到自己使用的 Agent 运行环境（Harness）中。

本项只确认提供操作指引。自动安装、改写外部配置和自动签发任务授权均未列入需求。首批覆盖哪些 Harness 和版本仍待确定。

#### 建议的操作流程

1. **找到入口。** 在“连接信息”中提供“如何注册 BES Skill”，让尚未创建项目的用户也能查看。可在“任务授权”中提供同一指引的快捷入口。
2. **找到源目录。** 显示当前安装对应的完整目录路径，支持复制。开发版取 `<appPath>/skills/browser-evidence-studio/`，安装版取 `<resourcesPath>/browser-evidence-studio/`。提示用户保留整个目录，包括 `SKILL.md` 和 `references/`。来源见[交接路径](../src/main/services/project-dispatch.ts#L46)和[随包资源](../forge.config.ts#L32)。
3. **选择注册位置。** 根据 Harness 给出项目级和用户级路径、复制步骤和生效方式。说明项目级路径属于 Agent 实际打开的业务项目。遇到已有同名目录时提示先核对，避免覆盖自定义内容。
4. **确认已加载。** 引导用户在 Harness 中找到该 Skill，并验证能读到 `references/handoff.md`。若缺文件、目录多嵌套一层或未被识别，给出检查方法。复制路径后只提示“路径已复制”。
5. **接续具体任务。** 注册让 Agent 找到工作说明。离线教程可直接提供已审阅的 JSON。要在线访问固定任务，仍需在 BES 中固定资料版本，签发至少含 `materials-read` 和 `handoff-export` 的授权，再点“准备交给 Agent”。历史证据、页面操作和执行分别按需授权。注册步骤不涉及令牌、Cookie 或临时交接文件。详见[任务交接说明](../skills/browser-evidence-studio/references/handoff.md)。

#### 弹窗内容示例，待实机验证

下表按本地运行环境举例。用户将完整的 `browser-evidence-studio` 文件夹复制到所选父目录，最终应能在其下直接找到 `browser-evidence-studio/SKILL.md`。用户级和项目级选其一即可。

| Harness | 项目级父目录 | 用户级父目录 | 如何检查 |
| --- | --- | --- | --- |
| [Codex 使用说明](https://developers.openai.com/codex/skills/) | `<项目>/.agents/skills/` | `<用户主目录>/.agents/skills/` | 在 Codex CLI 或 IDE 扩展中用 `/skills` 或输入 `$` 查找，未刷新时重启 |
| [Claude Code 使用说明](https://code.claude.com/docs/en/skills) | `<项目>/.claude/skills/` | `<用户主目录>/.claude/skills/` | 在本地终端会话的 `/skills` 中查找，或输入 `/browser-evidence-studio` 查看匹配项 |

其他 Harness 可提供完整源目录和[通用 Skill 格式说明](https://agentskills.io/specification)。如果环境仅支持手动读取说明，可让 Agent 在允许访问的范围内阅读 `SKILL.md`。本地复制无法保证云端会话能看到该目录或连接本机 BES。

#### 建议验收

- 从未创建项目的应用开始，用户仅凭弹窗就能找到源目录、完成所选 Harness 的注册并验证引用文件可读。分别核对开发版和安装版。
- 缺失资源、复制失败、同名冲突或未发现 Skill 时，用户能知道下一步查什么。BES 不在缺乏验证时宣称注册成功。
- 注册过程不要求提交凭据，不改变浏览器控制权。用户能区分“已加载 Skill”和“已获准访问这个任务”。

### 02 · BES 初期完全移除脱敏

**BES 初期完全移除脱敏功能，所有资料均不脱敏。** 到产品后期再评估是否重新引入脱敏。

目前无法可靠识别凭据。过度遮挡会让外部 Agent 难以理解网页操作、筛选条件和分页方式，也会妨碍它分析网络请求与响应、核验采集结果。

**风险提示** 原始资料可能包含凭据等敏感信息。

### 03 · 登录环境与账号授权管理工作台

**已确认，待实现。优先级低，后置。**

- 首次由用户本人登录并授权。任务绑定指定平台及账号，后续运行复用仍然有效的登录状态。
- 运行前核对平台和账号，防止串号。管理登录环境的占用，避免多个任务同时占用同一环境。
- 登录状态失效时暂停任务，由用户本人重新登录后再继续。
- 关闭 BES 后，独立脚本仍可使用已获授权的登录环境。

详见[登录环境与账号授权管理工作台设计](login-environment-design.md)，包括现有能力、教程共享与账号授权的边界、独立运行方案、异常处理、待定问题和拟议验收。Chromium 持久化浏览器环境是候选方案，具体技术实现待定。

### 04 · 完善 BES 内置浏览器与人机协作

以 ChatGPT 桌面端内置浏览器的公开能力为长期参照，让用户在示范、交接和试跑时能确认当前页面、登录环境、数据可见范围和控制者，能处理权限、文件、弹窗及异常并安全接回任务。保留 BES 的证据归属和独立脚本要求。

本项不阻塞示范到脚本主线，不改变需求 03 的顺序。账号绑定与复用归 03，浏览器负责呈现环境和人工接管。详见[逐项对标、三项反馈与分阶段验收](desktop-browser-benchmark.md)。具体功能、优先级和技术方案待分项确认。

## 技术选型讨论

### 现有 HTTP 服务与 MCP 有什么区别

BES 已经有自己的本机 HTTP/JSON 接口和 `/v1/capabilities`。MCP（Model Context Protocol）统一了 AI 应用发现和调用工具的方式。MCP 消息使用 JSON-RPC，可走标准输入输出（stdio）或 Streamable HTTP。现有 BES 地址不能直接作为 MCP 端点使用。见 [BES 接口](api.md)、[MCP 传输规范](https://modelcontextprotocol.io/specification/latest/basic/transports)和[工具规范](https://modelcontextprotocol.io/specification/latest/server/tools)。

| 比较项 | 直连 BES HTTP API | 增加 MCP 适配后 |
| --- | --- | --- |
| 如何发现能力 | 调用方读取 BES 能力清单和接口文档 | 兼容的 Harness 配置服务后，用 `tools/list` 读取工具名、说明和参数结构 |
| 如何读取固定版字段 | 调用方请求 `materialRevision`，再用 `materialCollection` 按游标读取字段 | 可设计“读取固定版字段”工具，Harness 用 `tools/call` 调用，适配器核对版本并返回有界结果和续读方式 |
| 适用场景 | 自研程序、已有脚本、集成测试 | 希望多个支持 MCP 的 Harness 直接调用同一组 BES 工具 |
| 维护成本 | 每个调用方需理解 BES 协议和错误处理 | BES 需维护服务配置、工具定义、权限映射和兼容性测试 |

**建议保留 HTTP，视跨 Harness 接入需求增加 MCP。** 如果当前痛点是找不到 Skill，先完成弹窗即可。若后续希望 Agent 无须临时编写 HTTP 请求，优先试做只读工具，例如读取固定任务、查询历史节点、查看核验报告。写操作另行评估。

MCP 适配器应复用 BES 的任务授权、版本校验、页面控制权和取消机制。工具只暴露任务允许的操作，不能代替用户签发授权。一次调用被受理、脚本执行结束和业务核验通过要分别返回。

### MCP 需要配套 Skill 吗

**协议上不需要，BES 建议保留。** MCP 工具说明让 Agent 知道有哪些操作、参数如何填写。[Skill](../skills/browser-evidence-studio/SKILL.md) 则说明什么时候使用这些操作、如何交接任务、怎样解释结果。两者可以独立使用，也可以配合使用。参见 [MCP 架构](https://modelcontextprotocol.io/docs/learn/architecture)与 [Agent Skills 概述](https://agentskills.io/what-are-skills)。

例如，工具能返回示范时的金额和本次运行采集的金额。Skill 提醒 Agent 用本次原文核对输出，不能把上次示范金额当作常量。真正的核验仍由 BES 根据当次证据和固定规则执行。即便未安装 Skill，服务端也须执行相同的权限和核验检查。

### “通用 Agent SDK”指什么

这里建议称为 **BES 客户端 SDK**。它是一套给开发者调用 BES 的代码库，可供自研 Agent、MCP 适配器和集成程序复用。它与用于构建 MCP 服务端或客户端的[官方 MCP SDK](https://modelcontextprotocol.io/docs/sdk)分工不同，也无需承担模型调用、推理循环或多 Agent 调度。

以“读取固定版全部字段”为例，当前调用方需要核对实例、携带授权、验证版本哈希、逐页读取并核对总数。SDK 可以将这些步骤封装为一个按页返回数据的函数，保留缺失、截断和授权失效等状态。执行类函数还可统一处理幂等提交、任务轮询、取消及报告读取。

**建议先按复用需求提取内部 TypeScript 客户端。** 只有多个调用方确实重复实现同一套逻辑时，再考虑独立发布和承担版本兼容维护。弹窗和现有 HTTP 接入都无需等待 SDK。
