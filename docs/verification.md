# 验证记录

## 修订 14 的子单号和悬停复核

2026-12-30，沿用 `aa0acb8` 受保护构建和原分区，保留旧标签。官方 MCP 原样登记修订 14，独立首页检查通过后执行 `bes_execute`。Worker 与归档均为 `completed`。3 页按顺序到达末页。60 条记录、24 张不同 PNG，缺失、失败和重复均为 0。已核对封存报告、原件和版本绑定、SQLite、图片指纹与 PNG 完整性，未人工逐图审阅内容。授权已撤销，控制已归还。

旧本机验收工具要求详情编号等于原行 `number`，且每行均有网页详情和图片，仍返回 `businessComplete=false`。其中 22 行关联差异恰好对应有独立子单号的行。逐行复核原始行明文与可见标题，确认子单号 22 个。保留原表头号，按有子单号时取子单号、其余取列表号的规则，55 个 `detailKey` 均唯一，引用、返回编号和截图对应。未推定父子关系。

回放中 20 次详情点击都能对应到唯一的受管详情页，详情编号与点击所在行一致，其中 4 次来自子单号。20 个详情页均已关闭。没有页面登记失败，仍有 23 处早期捕获缺口。另 35 行观察到 App 提示，未点击详情，也没有访问 App。34 行经悬停出现、移开消失确认，剩下一行因靠近邻行又复核一次。该行两次悬停的目标位置相同，提示水平移动约 10 CSS 像素，期间观察到提示消失。

## 修订 12 的行级关联

2026-12-30，运行源码 `aa0acb8`。同一实例经 MCP 原样登记并由正式 Worker 新页执行。3 页 55 行到达末页，16 行详情编号匹配且有截图，34 行依据明确的悬停提示跳过，2 行编号冲突隔离，2 行拆分关系未确认，1 行提示归属有歧义。另有 4 条独立详情和截图，不重复计入原行。封存报告、原件与脚本绑定、SQLite 和 24 张 PNG 的完整性通过。临时授权已撤销，控制已归还。业务归档仍为 `partial`。

离线对照原始行、点击时刻的录制 DOM 和详情文本，4 条独立详情编号均与点击所在行的子单号一致。列表完整响应中也有这些编号，未找到直接确认父子关系的字段。4 次点击后均只登记一个来自该列表的详情页，仍有早期捕获缺口。点击和请求间没有贯通的唯一事件编号，未按时间或位置推定订单归属。

剩余一行的回放在指针移至详情文字后记录到 App 提示更新。邻行距离可能影响提示归属判断，缺少同一时刻的完整几何测量。MCP 没有单独悬停命令，未追加网页输入，也未按回放更改归档。

## 复用原环境的真实验证

2026-12-30，在 `aa0acb8` 的同一受保护构建中保留既有标签，经官方 MCP 独立登记并原样执行修订 10。首页检查、个人中心、地址和个人资料均通过。列表从第一页连续到达末页，Worker 为 `completed`，业务归档为 `partial`。详情编号冲突后继续处理，冲突和待确认拆分行没有借用详情内容或截图。页面登记无失败，仍存在早期捕获缺口。

独立悬浮提示正文含“详情”，不含脚本要求的“订单”，同级另有链接。点击后未打开详情的行在点击前均有对应类别的提示更新。时间接近不足以认定归属。另有多行在移开指针的检查中未建立无提示基线，未观察到逐次位置和提示状态，不能统一计作仅限 App。已核对封存报告、原件与版本绑定、记录引用和 PNG 完整性，撤销临时授权并归还控制。详情业务未通过，未以回放改写归档结论。

同一实例原样登记修订 11，经 MCP 新页再次到达末页，18 次详情点击均打开并关闭受管子页，16 份详情编号匹配且有对应截图，2 处编号冲突隔离。另有 11 个拆分候选行未定，26 行首次提示和移开检查通过，二次复核返回 `not_reproduced`，归档仍为 `partial`。

受管列表顶层回放有 26 组同坐标、同正文的成对提示更新。第二次的提示祖先内联 `left` 均右移 10 CSS 像素，超过脚本比较几何差值的 8 像素阈值。录制样式不能证明采样时的实际矩形或每一行归属。未按回放补判或改写数据。已核对封存报告、原件和版本绑定、SQLite 和全部 PNG 完整性，撤销临时授权并归还控制。

## 执行弹窗登记时序

2026-12-30，旧宿主上两次真实执行均精确点击地址管理。两次点击分别早于父页登记收尾事件约 216 和 225 毫秒，均未登记下一页。重启同一分区后没有旧测试标签，点击晚于收尾事件约 355 毫秒。仅监听本次执行根页直接创建的个人中心，观察到获准地址来源的 `_blank` 开窗请求，并实际登记新目标。早先两次没有同步开窗监听，无法确定该两次的窗口名或拒绝分支。冷启动验证仍为部分完成，已核验执行报告、SQLite 记录和已有 PNG 完整性，撤销授权并封存。以上均使用修改前宿主。

合成用例 `eb59660` 在按钮已可见、页面未获得授权时延迟父页登记，独立采集连接自行解除延迟。旧宿主在 `desktop-1798631771809` 复现 `Missing nested popup`。修复后，定向测试四个文件 52 项、`pnpm run check`、双端受保护构建通过。独立树 `output/desktop-1798631987717/refactor-handoff-result.json` 的四个场景均通过，含单次点击打开孙页、连续关闭后再开、旧同地址页隔离、来源及建页权限拒绝、归档和归还。单测另覆盖重复会话、撤权、交接、关闭、超时不补发及销毁后残留连接。

修复提交 `aa0acb8` 的 `pnpm test` 通过 1325 项、跳过 7 项。主线受保护构建清单摘要前缀为 Electron `b7dac5d30581`、Node `d067c944d809`。原分区冷启动，官方 MCP 独立登记修订 9 并核对旧文件不变。独立首页检查通过，`bes_execute` 新页实测进入个人中心、地址、个人资料与订单列表。连续关闭多个详情子页后可再次打开，授权名额随销毁归还。没有页面登记失败，存在登记前早期捕获缺口。未覆盖真实累计超过 32 页的场景。

本轮结果为 `interrupted`。没有打开详情的点击均在此前一秒内出现了匹配 App 限制用语的录制文本更新，现场另见独立悬浮层。时间相近不能证明每条归属，保留原归档分类。最后一张详情页出现 `G80`，可见编号与对应候选不同，列表有拆分提示且相邻行下单时间相同。未按时间或前缀推定身份。已核对封存报告、输入和脚本指纹、原示范元数据、工作副本、固定版本、SQLite 及 PNG 完整性并归还控制。完整性核对没有替代人工审核截图内容，详情业务未通过验收。

## 连续详情与授权名额

2026-12-30，独立树的 `pnpm exec vitest run test/unit/execution-popups.test.ts test/unit/task-authorization.test.ts test/unit/managed-browser-controls.test.ts` 通过 36 项。单测覆盖待接入时租约已变、父页身份不匹配、撤权、并发占满 32 个名额、重复关闭、不同授权隔离及 51 次轮换同一可用名额。原生关闭事件才释放授权项，记录历史不删除。

`pnpm run check`、`pnpm run build` 和 `pnpm run build:node` 通过。在 `pnpm exec node scripts/toolchain.mjs desktop --mcp-popups` 的本机合成验收中，正式 Worker 从同一列表页依次新开两个详情页、读取字段、截图并关闭。两次均恢复列表页，再打开同地址子页。核对了原锚点、授权清单、存活页、SQLite 三条记录、三张 PNG、任务撤销、人工控制与封存。无建页权限、越域拒绝及先返回后完成登记的场景均通过。报告为 `output/desktop-1798628660526/refactor-handoff-result.json`。超过 32 次的轮换由单测覆盖，合成桌面使用两条详情。

主线 `4229044` 的受保护构建清单摘要前缀为 Electron `4cb717b3c7a8`、Node `8563076868be`。`pnpm test` 通过 1315 项，跳过 7 项。通过正式 stdio MCP 单独登记修订 7，保留旧版。独立首页检查通过，`bes_execute` 从新页运行，真实 Worker 返回，业务归档为 `interrupted`。列表最后三次点击仅第三次命中详情文字。归档脚本在登录复核中以 `G75` 停止。事后四次观察未见登录或验证面板，详情页可见编号与对应列表一致，标题和正文未匹配脚本要求的视图词。验证报告、运行绑定、原件及草稿摘要、SQLite 和已有 PNG 通过完整性核对。弹窗登记无失败，四次登记前存在早期捕获缺口。详情未完成，没有在真实站点验证连续关闭重开或累计超过 32 页。已归还控制、撤销授权并封存。

## 受管直接子页

2026-12-30，`2f9240d` 增加回环合成验收，`3cec1de` 接入正式 Electron 执行授权。该版 `pnpm test --maxWorkers=5` 通过 1311 项，跳过 7 项。原样复跑已登记的修订 2，首页两次确认可见账号及退出。Worker 触发脚本保护后返回，用户界面保留首页，其直接子页的登记晚于 Worker 返回并回滚。不能通过首页推断子页状态，也不能确认脚本命中的是稳定的验证提示。只读核对了封存录制、执行报告、代码和输入摘要、固定版本、SQLite 完整性及归档计数。0 条记录、0 张业务截图、3 个漏项，分页和详情未验收。原示范、工作副本和登记脚本摘要复核无变化。

随后增加登记完成等待，保持原租约和撤销条件。补修后定向回归 7 个文件 44 项及 `pnpm run check` 通过。受保护构建清单摘要以 Electron `558d7de9132b`、Node `2fb332a16293` 开头。固定 Electron 构建使用独立数据根、回环双端口夹具及本机测试授权，经官方 stdio MCP 执行。无建页权限和来源未获准均拒绝。获准时仅接入直接子页，核对子页点击、二级弹窗拒绝、PNG 字节和摘要。新增的即时返回用例核对终态授权清单仍保留新页。四例均撤销授权、归还人工和封存。补修后未重跑全量或真实网站。

复验命令为 `pnpm run build`、`pnpm exec node scripts/toolchain.mjs desktop --mcp-popups` 和 `pnpm run build:node`。验收报告位于该工作树的 `output/desktop-*/refactor-handoff-result.json`，不提交运行数据。

## 京东首页只读检查

2026-12-30，受保护桌面运行 `88fc94e`，独立诊断脚本 `b9803a2`。宿主先核对项目、环境、会话及目标页身份。对已获准的 Puppeteer 首页对象，在 Node 24 的 ES 模块中调用 [checkJdHomepage](../scripts/check-jd-homepage.ts)。

```js
import { checkJdHomepage } from './scripts/check-jd-homepage.ts';
const { status, reason } = await checkJdHomepage(page);
```

调用方提供已打开的 `https://www.jd.com/` 顶层页面。脚本不导航、不点击、不读取凭据、不返回页面文字，也不改写 BES 登录状态。约四秒采样九次，末五次须一致。系统默认打开环境时会复用原持久分区，并访问环境配置的入口。登录入口二维码、检查条件未配置或检查失败均不能证明整个分区失效。

| 返回状态 | 解释 |
| --- | --- |
| `verified` | 首页账号与退出控件同时稳定显示。后台零视口只接受两者都具有非空、未折叠的渲染区域，原因标为 `background-account-and-logout`。 |
| `expired` | 正常视口已加载完成，首页明确提示登录，且没有账号和退出标志。 |
| `verification` | 检测到可见验证提示，停止自动化。 |
| `unknown` | 登录入口、其他页面、导航变化、证据不足或不稳定。零视口下没有足够的正信号时也返回此状态。 |

业务页实际遇到登录、验证或权限问题时应停止。这个独立工具不能代替任务的 `checkLogin(page)`、账号比对或业务验收。

- 在 PowerShell 将 `$env:BES_LOGIN_TEST_BROWSER` 指向本机 Chromium 可执行文件，执行 `pnpm run test test/unit/jd-homepage.test.ts`。未设置变量时浏览器用例会跳过。本轮设置后 4 项通过，包括离线临时浏览器的隐藏、遮挡、折叠和零视口场景。`pnpm run check` 通过。
- 实机使用当前实例的本地 CDP 读取已核准的两个首页。授权面板打开时和解除遮罩、验证封存后各测一次，两个页面都返回 `verified / background-account-and-logout`，观察期没有导航。两个页面在采样时都有布局且视口为零，不能据此推断执行过程中每一帧的状态。
- 新生成的真实任务脚本首版没有 BES v1 参数头。原生成方的修订 1 只增加参数头，正文逐字节一致。MCP 首次登记和新页 `bes_execute` 成功。独立候选资料只关联原封存示范，没有虚构要求、字段或人工确认。Worker 状态为 `completed`，普通脚本的业务归档为 `interrupted`，未取得业务记录。保留中断结论，具体原因待查。原件、原工作副本及其选择核对无变化。私有录制、页面值、授权和调试现场均不入库。

## 2026-12-30 · 全新 Agent 首版登记与三组换单

代码 `b9a48cf`，工作树 `D:\Workspace\bes-integrate-2c9680b`，证据在该树 `output/mcp-blind/34ec506c-9371-4653-8ae0-cd359a10da8b/`。下表数字和摘要列前八位，完整值在对应报告。合成数据和生成源码均不入库。

- 本轮示范 3973cc8f。通过 [MCP 分段读取](../examples/bes-eval/mcp-blind.md)的原始教程含 28 步、2 次点击、6 条响应。原始教程 bc56e20b 与通用输入输出说明 f77aca92 的副本在独立非仓库目录，交给未继承评测历史的全新生成上下文。按同机共享工具记作 `shared-agent`。
- 原件 `collect.mjs` 为 12085 字节。评测方在运行前只审阅范围、核对摘要，不修改提交。仅使用传入页面、回环入口和页面自身请求。试验 6b73c9e5 的 `trial/history/1/run.mjs` 与原件的 SHA-256 均为 `4842184322d3a829683f03c50e08cb6fa9fd8dd1fdc1abc9c926cc29284321a6`。
- 专项授权经 `bes_delivery_inspect`、`bes_deliver_script`、`bes_job` 登记成功，见 receipt-d0065ae2…json。确认登记时无自动执行。独立启动 Worker 时重读登记目录，按 BES 协议 1 解析参数，核对快照与输入，使用最终 Node 构建清单 `21f86086186e3928c7c949203a111229f566f3e8e820e9ac027cc6dcaef6d978` 和真实 runner-worker.js。随后用原冻结文件运行两次独立 Node 测试。

| 执行路径 | 报告 | 运行 ID | 数据集摘要 | 结果 |
| --- | --- | --- | --- | --- |
| BES Worker | worker-396bee1a…json | 396bee1a | 696a8a15 | completed，3 页、7 条订单与 7 条详情，通过 |
| 独立 Node 首测 | trial/history/2/report.json | 24f08b1c | 65bc8526 | 3 页、7 条订单与 7 条详情，通过 |
| 独立 Node 换单 | trial/history/3/report.json | 2cc18f68 | 7b2912a7 | 3 页、7 条订单与 7 条详情，通过 |

三份报告的源码、题面、教程摘要及 Git HEAD 一致，运行 ID 与数据集摘要各自不同，失败项均为空。summary 只计两次独立测试，首测及末次均通过，开发现场 0 次、修订 0 次、人工业务介入 0 次。无需调试或反馈。三次 sourceVerification 均为 unassessed。本轮验证的是合成示范到 MCP 登记、受保护 Worker 和独立 Node 的路径，未调用 bes_execute 执行该首版。未验证外部物理隔离、真实业务来源、界面人工接受或批量成功率。

## 2026-12-30 · 4ee30ec 后的三批集成

在独立工作树 `D:\Workspace\bes-integrate-2c9680b` 按用户全局 Git 身份集成。Node 24.21.0、pnpm 12.31.0，沿用锁安装，未更换依赖。以下目录均相对于该树 `output/`，截图、原始报告与合成数据不提交。

### 分批复核

1. 21fdb14 与 00ab412。HTTP 与 MCP 核对会话、任务、页面、目标、代际及租约，队列和启动异步检查后复核。旧从入口启动允许省略 targetId 和 generation，服务端按已授权的选中页固定身份。仅凭 runId 停止、跨任务交接取消及依赖完整工作台回执的旧调用需要调整。撤权前后和取消的落盘检查补了时间边界，先复现报告序列化期间到期仍返回成功，移至打开文件前复核后不再产生报告。已开始写入时保留实际成败。初测 197 项通过、无头浏览器 1 项跳过，指定合成浏览器后 20 文件 198 项全过。
2. 0bc2ba3 经 45acc80 合入。复现并修复恢复时旧回放沿用和迟到诊断覆盖。两进程并发时 5 个控件等待失败，原样串行重跑相关两文件 29 项通过。加入两条回归后，默认串行 10 文件 110 项全过，未延长等待或屏蔽告警。
3. 9a95236 含 a3a7d44、dd1c06c。570efb8 合并时处理 dispatch 和接口说明中的执行目标与空白页可见性冲突，11 文件 92 项通过。另从独立审查树摘入 c5f473a 为 7ec3a0e，补空白页缺少业务入口、当前页执行、保存点和非导航输入的拒绝检查，11 文件 94 项通过。旧版交付文件缺少 requiresLoginCheck 时需重新授权。各阶段均通过 `pnpm run check`。

### 构建和实测

- 应用源码 7ec3a0e，新增桌面回归与质量清单 75af035。受保护 `pnpm run build` 和 `pnpm run build:node` 成功，构建清单 SHA-256 分别为 `05da20d5601171d31e904c9cb6ad4151220c72a0e5ad631b528ed07f89162f5e` 和 `1ebb9ed94900c1453cabd6e43daa37a0179bdc0ef4cd85916a06dc6a8055053f`。
- `pnpm run test` 默认串行 170 文件 1301 项全过，无跳过。启用 BES_DEBUG_CHROME、BES_LOGIN_TEST_BROWSER、BES_TUTORIAL_CHROME、BROWSER_EXECUTABLE_PATH，以 BES_MCP_BLIND=regression 指定全新负控。
- `node scripts/toolchain.mjs desktop --product-journey` 的 desktop-1798580896125 两次启动通过。真实界面取消后重新采集，完成封存、映射、原件复查、任务授权与三种判定。27 个 MCP 工具名称、自检和普通授权读取通过。另从可见工作台“新标签”创建空白页，限制页面授权和精确回环来源，经官方 stdio 客户端发现该页、创建后台页、确认未改变选中页，再用固定资料和显式入口执行。回执 ad4ed859 对应新运行 cdabd8b1，三页身份不同，按本次执行 ID 看到 completed 并撤权。见 product-journey-result.json 的 regressions.mcpBlank 与 product-journey-summary.json。此步骤使用桌面合成任务，与最终题面无关。
- 同一受保护入口，标准桌面 desktop-1798581070371 通过，含取消、交接、HTTP 授权、五个故障时点各两次重开。从另一项目检查异常录制，恢复后点击“查看已保存材料”才切换归属项目，确认原始保存点和中断记录可读。见 desktop-summary.json 与 ui-recovery-interrupted.renderer.png（工作台层）。`--product-daily` 的 desktop-1798581261429 与重启通过，窄宽屏审阅左栏均为单滚动、无横向溢出，恢复与五类导出通过，目录选择使用合成替身。`--authoring-recovery` 的 desktop-1798581316725 在意图写入后按标记中断，首次进程无完整报告符合预期，重开通过。
- `pnpm run test:dual-host` 的 dual-host-1798581358416 通过，Electron、Node 及跨端对照均通过，源码和构建清单前后一致。
- mcp-blind/588cf24e… 在无头合成登录站测试更新交付。登录绑定时真实 Worker 调用顺序为 checkLogin、collect、checkLogin，解除绑定后仅调用 collect。另有教程组装、题面和判分 11 项通过。全量中的 mcp-blind/1f77c52f… 为预写负控，交付回执 38da16df、Worker 1fbfeddf 与独立运行使用相同脚本，两端均按预期保留 synthetic-negative。

### 固定交接兼容性补验

另行执行合成 `--refactor-handoff`，未启用真实交接。desktop-1798581465033 旧夹具在示范未封存时发布被拒，1798581529020 没有选择项目，1798581590273 未关闭弹窗被拒绝输入，1798581628312 旧文字选择器未找到图标按钮。只调整测试夹具，先封存示范再打开活动录制，显式选择项目，按无障碍名称关闭弹窗并等待原生页可见。此夹具由受信测试端准备项目、资料和授权，再从 UI 导出并用公开 HTTP 交接。它与上面从 UI 新建、编辑和授权的产品路径分开记录。

29ec86b 仅改 test/desktop/refactor-handoff.ts，`pnpm run check` 再次通过。最终 Electron 清单 `2ae4efd3de82aac9979f59887f228dcfa90a201ea2d97e0f59ba1b967500834d`，Node 清单 `21f86086186e3928c7c949203a111229f566f3e8e820e9ac027cc6dcaef6d978`。desktop-1798581692116 固定交接通过，实测建页回执不含 selectedPageId，前台选择保持，后台输入生效，固定版本执行完成，撤权后拒绝读取。dual-host-1798581737430 最终两端与对照均通过，sourceBuildUnchanged 为真。 前面的全量和四组桌面验证对应 75af035 的清单，未在仅修改交接夹具后重复整套测试。

关闭时见 `Untrusted or closing UI sender` 拒绝。未触碰日常实例、真实账号、京东或私有录制，未变更 Codex 注册，未做打包、长测或外部隔离验证。此前依赖审计告警仍待处理。独立首版交付与评分见本页上方的新试验记录。

## 2026-12-30 · 第二阶段，完整 MCP 与按需加载

### 身份和边界

在 `D:\Workspace\bes-integrate-2c9680b` 从 85e54fc 合入 3d9bd33、db683f5 和 4ef2162，补入 a82326e、de08478、85b3d33。Node 24.21.0、pnpm 12.31.0，依赖和安装锁与第一阶段相同。应用和桌面源码 caa4ebf，后续 4bb4277 仅改评测题面及断言，92491a1 仅补测试夹具，8b66b69 更新接口和架构文档。未改变受保护构建的源码、配置与锁。下列路径相对该树 `output/`，合成目录和截图不入库。

- `pnpm run check` 通过。受保护的 `pnpm run build` 与 `pnpm run build:node` 通过。Electron 构建清单 SHA-256 为 `2887fdb97d7e732125c3d7ddf57e06e3beb8acdf81058862ffc0b20b3d12df94`，Node 为 `fb9fa586a168f670c1a4fd619491d6d601a039f678f81095a83645146f8d1932`。四轮 Electron 均核对同一清单。
- 定向 14 文件 139 项通过，补丁合并后 12 文件 81 项通过。自检返回类型收窄问题已修正。指定合成浏览器后，`pnpm exec node --test examples/bes-eval/mcp-tutorial.test.mts examples/bes-eval/blind.test.mts examples/bes-eval/oracle.test.mts` 的 11 项均通过。环境变量缺失时其中两项会跳过。
- 全量首次打开合成调试、登录、教程与 MCP 负控，170 文件 1270 项中 1269 项通过。product-session-boundaries 使用绕过构造器的测试对象，缺少项目等初始集合。在 92491a1 只补测试对象，7 项原断言通过。再次执行 `pnpm run test --fileParallelism --maxWorkers=3`，170 个文件 1270 项全部通过，无跳过。两轮都设置 BES_DEBUG_CHROME、BES_LOGIN_TEST_BROWSER、BES_TUTORIAL_CHROME、BROWSER_EXECUTABLE_PATH，并为 BES_MCP_BLIND=regression 负控分配新 UUID。

### 授权与可见桌面

- `node scripts/toolchain.mjs desktop --product-journey` 对应 desktop-1798576619845。真实 UI 取消一次合成采集再直接新增，保留两份收据且只关联成功一份。原始界面证据见 journey-evidence/checkpoint-cancel.renderer.png（仅渲染层）。新建任务、封存、固定版本、映射、授权、报告、重启通过，三种自动核验结论分别为 pass、fail、inconclusive。详情见 product-journey-summary.json。
- 同一实例执行 `pnpm exec node scripts/check-mcp.ts`，健康、能力和 27 个工具名称通过校验。缺少普通授权时带项目的自检在环境阶段拒绝。授权由工作台实际签发后，带项目自检、官方客户端工具发现、四个基础工具、授权页面列表、快照和过期租约拒绝均通过。见上述报告的 regressions.mcpReadOnly。其余工具使用隔离 HTTP、无头 Chromium 或合成执行宿主分层验证，未逐项在桌面调用 27 个工具。
- 授权回归覆盖未授权前台页与父页编号、普通授权与专项授权分离、交付文件与服务端签发绑定不符时拒绝落盘、停止执行时核对原任务和原执行页、撤销和旧租约。状态摘要仍有明确截断标记，页面清单另走受限读取。已受理、执行完成、来源核验和人工接受分开。
- `--product-daily` 对应 desktop-1798576754880。预写合成脚本经 Skill 交付，在窄屏和宽屏分别审阅（左栏各有一个纵向滚动区，均无横向溢出），运行、失败、重启、恢复、归档与 Excel、CSV、JSON、SQLite、截图五种导出均通过。系统目录选择用合成替身且先取消一次。证据为 product-daily-result.json、product-daily-reopen-result.json 和 journey-evidence/review-narrow.png、journey-evidence/review-wide.png。
- `--authoring-recovery` 对应 desktop-1798576813346，意图落盘后按标记终止合成子进程，重启可检查中断、保留旧操作并编辑。默认 `node scripts/toolchain.mjs desktop` 对应 desktop-1798576858870，完整标准桌面通过，含保存点进度、弹窗、超时、迟到响应、部分原件、恢复 UI、五个崩溃时点各两次重开。关闭阶段可见 UI 发送者拒绝，标准窗口截图曾回退到分别标识的渲染层与原生层。
- `pnpm run test:dual-host` 指定本机合成测试 Chrome。dual-host-1798577070458 两宿主和对照内容一致，期间补了单测夹具，导致源码清单变化，整轮判失败。在干净的 8b66b69 上重跑 dual-host-1798577237440，Electron、Node 与跨端对照均通过，sourceBuildUnchanged 为真。

### 两次新的同机盲测

使用[合成评测入口](../examples/bes-eval/mcp-blind.md)。每轮新建 UUID、合成录制和未继承评测历史的生成上下文，仅提供 instructions.md 与 tutorial.json。生成上下文仍可见基础项目约定，共享本机工具与文件系统，均记为 shared-agent。评测方只审查脚本范围，不代改生成代码。以下 ID、摘要列前八位。

| 试验 | 观察 |
| --- | --- |
| mcp-blind/b7fab5eb… | 题面 a9772109，首次登记脚本 5e0893c9，首次正式执行 37eb4f08 的分页字段检查失败。仅回传独立开发现场 27f8c761，修订 ce98276d 后 26c2da59 仍失败。题面未明确 pages 类型，生成脚本给数组，判分器要求整数。两次失败、一次调试、一次修订完整保留。 |
| mcp-blind/2a7e05ba… | 4bb4277 只澄清后续题面三个分页字段类型，未改判分器。新示范 cb9db042，题面 5da85421，首版 accacda1，MCP 登记作业 7ee35a6d 成功。脚本与教程摘要均匹配。独立 Node 运行 92f772ee、d73c8d98 对应数据集 887cb259、c84d17d9，两次均覆盖三页并通过。零调试、零修订、零人工业务介入。 |
| mcp-blind/118e7532… | 预写失败脚本的 simulation 负控。登记后按预期失败，保留 synthetic-negative，不算模型生成。 |

正式记录见相应 trial/history 下的 report.json、开发现场 scene.json 和该轮 receipt 文件。独立 Node 两次换单的 sourceVerification 均为 unassessed。这些结果不能推出外部隔离、真实业务可用性、用户接受或稳定成功率。未更改用户 Codex 注册，未在真实 Codex 对话中调用工具。未访问真实实例、账号或私有录制，未做安装包、长测、Docker 或远端 CI。生产依赖 8 项和开发依赖 57 项审计告警见下方第一阶段记录，仍未处理。

## 2026-12-30 · 第一阶段，本机只读 MCP 和保存点取消

独立树 `D:\Workspace\bes-integrate-2c9680b`，以下证据目录均位于该树 `output/`。仅用独立的合成实例，不读取用户连接和业务数据。Node 24.21.0、pnpm 12.31.0，执行 `pnpm install --frozen-lockfile`。MCP 使用官方客户端与服务端 2.6.0，独立源码入口，不随安装包交付。

- 4a48977 合入 612113f、cbb7159、af07a7b 得 3681abc。11 文件 98 项定向回归、检查、两端构建通过。desktop-1798575002221 首次走完全套标准桌面。随后增加五项失败回归，复现超过 32 KiB 时无法发现状态、保存点取消或超时后旧日志含收据号、收据缺失或错配以及直接新增仍复用旧编号。
- c3d3437、621e187 修复以上问题。7aeb49c 加入可见桌面验证。13 文件 121 项通过，覆盖官方客户端两代协议、严格参数、实例更换、任务范围、撤销、500 条执行列表截断、未授权父页和保存点恢复。desktop-1798575725933 通过，观察到正在采集时短暂显示内部状态。afc4fb8 改用中文恢复提示，在采集结束后显示，编辑、资料完整性与原件三文件 44 项复验通过。两轮均通过 `pnpm run check`。
- afc4fb8 通过 `pnpm run build` 与 `pnpm run build:node`。Electron 构建清单 SHA-256 为 `ed2aa1bc0090a7dd4628347e5b00dd88695dc8ece137729b61eda2e7d28cf81e`，Node 为 `52f12b0baf69633faef1c7b06c99be5acfcbae44ab884810fa801e08b75919c5`。下列三次受保护桌面各自新建空目录，依次运行 `node scripts/toolchain.mjs desktop` 加所列参数。
- `--authoring-recovery` 的 desktop-1798575923813 在已写意图处终止合成进程。第一次进程没有完整报告符合预期，第二进程确认中断、保留旧操作并保存其他编辑，见 authoring-recovery-summary.json。
- `--product-journey` 的 desktop-1798575966714 在保存点工作区实际点击新增、取消和再次新增，暂缓一次合成截图。断言两张原始收据、不同操作编号、只有成功收据关联唯一卡片。证据见 journey-evidence/checkpoint-cancel.renderer.png（仅工作台层）及 product-journey-summary.json 的 cancelledCapture、regressions.mcpReadOnly。桌面签发普通任务授权后，官方客户端经 stdio 对照实时 HTTP 会话、页面目标、代际和租约，核对四个工具，继续走原有脚本、核验及重启流程。
- 无额外参数的 desktop-1798576095959 通过标准桌面。旧弹窗走“连接信息”和“返回工作台”，核对原生层、输入锁、控制者与租约，保留错误操作编号、部分收据、迟到结果、超时、页面关闭和中断存档的断言。HTTP 检查含 12 项归属与身份拒绝，五个崩溃时点各重开两次。另用 `pnpm --silent run start:mcp` 连接同一合成 Electron，核实实例与进程、健康和能力，未注入任务授权时 task 与 state 均拒绝。
- 关闭阶段可见 `Untrusted or closing UI sender` 拒绝。标准桌面一次窗口截取超时，已按测试约定分别标识渲染层和原生层。构建有既存的体积和 sourcemap 警告。未运行安装包、外部终端用户验收、真实业务、长测、Docker 或远端 CI。
- npm 官方审计接口分别核对生产与开发锁依赖。本轮生产 8 项（高 4、中 2、低 2），开发 57 项（严重 1、高 35、中 20、低 1）。4a48977 对照为生产 8、开发 61。生产中 Chromium BiDi 间接依赖 Zod 3.25.76，开发工具链含 Vite 严重告警，未在本次集成中升级。审计结果会随公告变化。

## 2026-12-30 · P0 / P1 与交付代码审阅

本机独立树 `D:\Workspace\bes-integrate-2c9680b`，按锁安装。以下目录均相对于该树的 `output/`。每次从新的合成数据目录启动，未访问业务账户、私有录制或日常 BES 实例。证据不提交。

### 范围与过程

- P0 基于 2c9680b 合入 0d5a8c9 和 64fa16d，集成提交 944cdab。脚本投递工具使用 Node 内置模块。覆盖不匹配授权、同字节幂等回读和不同字节拒绝。判分和盲测模拟 7 项、调试与交付等定向测试 41 项、追加交付入口后的定向测试 21 项均通过。Electron 1b8b4c0f、Node eb81bba2 双端构建通过。desktop-1798571295621 通过预写脚本的真实桌面投递、运行、取消、重试和重启。
- 生成成绩沿用[上游共享环境实测的独立记录](../examples/bes-eval/blind.md)。原首版失败，一次修订后同一脚本通过三组未见样本。另一例因业务歧义停下。本轮因新上下文名额已满取消了 blind-p0，未产生新生成成绩。桌面脚本由夹具提供，完整交接使用示例实现器。没有外部隔离评测或 AT39 真人交接成绩。
- P1 合入 445d6d4、3bcd3c4、1958487、df82b70 及复核修正。13 个文件 168 项定向测试通过。回归集合有重叠，不叠加计数。第二次投递误选历史授权被工具拒绝（desktop-1798571703377），改为核对可用次数。更新失败原因需从实际执行报告读取（desktop-1798571773533）。修正后 desktop-1798571860966 通过。
- 审阅改动独立提交 787dbe6。受 Windows 缩放影响，desktop-1798572051933 的窗口外框精确像素断言未满足。改用实际内容区范围并记录窗口和视口，保留单滚动、无横向溢出、选中全文、返回焦点和原生网页可见性断言。复制测试初次缺少组件测试客户端，补齐后两文件 20 项通过，另有三文件 26 项通过。系统剪贴板写入用组件替身验证成功和拒绝分支。
- Electron 4a01c03b 与 Node 8f7a86eb 上，desktop-1798572128560、desktop-1798572244231、desktop-1798572285572 分别通过日常、登录、完整任务和重启，dual-host-1798572419686 双宿主结果一致。退出过程中出现“Untrusted or closing UI sender”拒绝。该组记录早于补回孤立录制入口。
- 标准集成早期记录依次为 desktop-1798572549452（空工作台未选择项目）、desktop-1798572760429（分数缩放下的无按键移动打断模拟拖动）、desktop-1798572810699（图标按钮仅有可访问名称）、desktop-1798572906716（旧测试未显式传项目及环境）。改为从可见控件选择、核对当前目录与录制编号，保留真实拖动、权限、回放、失败和恢复断言。恢复未知归属录制入口后，工作台归档单文件 17 项通过。

### 当前候选

应用与桌面测试源码对应 9d29f64（787dbe6 加上录制检查入口与桌面测试修订）。受保护构建清单 SHA-256 为 Electron `46485a1e18703957a2388dfde8785619fbbfe0f27691d35e953a1c7cc982686c`、Node `09aa40ea7159706733709bcf24aed3583e90313369d6d4615ba4b02983d6f39d`。编译时保留分块、配置及样式源映射提示。测试记录中的 Git 基线与未提交改动合看，构建以清单源文件和实际产物为准。没有打包或长测。

| 范围 | 结果和本机证据 |
| --- | --- |
| 质量与接口 | `pnpm run check` 通过。api、api-boundary、refactor-agent-api、task-authorization、script-delivery、session-page-commands、validation-start-api、agent-debug-tool 共 8 个文件 69 项通过。覆盖本机 HTTP 能力查询和边界、会话、授权执行、交付与 Skill 调试。查主线及集成树源码、依赖、锁和脚本，未见 MCP 服务、启动命令、发现或调用测试。 |
| 日常桌面 | desktop-1798573180753 的 product-daily-result.json 和 product-daily-reopen-result.json 均通过。可见 UI 建项目和环境、录制封存、分别授权与真实 Skill 投递、手动运行、取消、重试、替换为会失败的脚本。重启显式恢复原版，保留两份代码及四次历史。核对成功运行的 2025 参数、业务表、截图 SHA-256 及轻量统计。无匹配筛选下先取消，再实际读取五类全量导出及清单。仅系统目录选择使用合成路径。 |
| 单滚动和独立审阅 | 同目录 journey-evidence 下的 run-narrow.png、review-narrow.png、run-wide.png、review-wide.png 为准确窗口取帧。实测视口 1087×725、1447×905，左栏 318、426 像素宽，均只有一个纵向滚动区。375 行源码区域宽 1021、1381 像素，无横向溢出。End 到底、Ctrl+A 只选源码、Esc 与按钮返回、焦点、滚动位置和原生网页可见性通过。 |
| 标准桌面集成 | **整套未通过**。desktop-1798572976315 仍按旧环境名断言，已改为同时核对宿主标签和环境 ID。desktop-1798573072945 通过布局、回放、人工交接、取消、失败留痕、人工判定与 HTTP 启动。validation-start-result.json 记录 12 次拒绝，含原地改写后拒绝原执行授权，撤销重授后执行通过。后续 checkpoint-scenarios.ts 仍查找“连接与环境”和旧保存点操作，等待隐藏原生页超时。未执行之后的请求正文、孤立录制桌面恢复、重启及故障注入全套。保留回放已关闭时的调用拒绝；部分标准回归截图整窗采样超时，按原机制分层留证。 |
| 双宿主 | dual-host-1798573237436 等待长标题页面新标签超时，保留失败目录。同一构建重跑 dual-host-1798573335784 通过，Electron 9 步、Node 6 步，比较一致，前后源码与产物集合不变。测试覆盖合成输入、结果三态和新站点开发试跑。长标题标签偶发超时仍需跟踪。 |

## 2026-12-29 · 工作台入口精简与执行结果关联

基于 b74e60e 的本地改动，见[交互约定](refactor/14-interaction-spec-and-acceptance.md)及[五项结果](daily-results.md)。初始根包、锁和桌面宿主保持不变。测试用输出保留在本机 output 目录，未纳入版本控制。

### 过程与修正

- 首次定向检查遇到测试客户端未设置、沙箱临时目录被识别为链接。补足客户端并改用真实隔离目录后 37 项通过。修正中断摘要误挂到 JSON 视图，以及管理窗口等待切换完成后再关闭的问题。渲染层和相关单元测试共 43 个文件、295 项通过。追加共用脚本输出与固定报告读取后，5 个文件、45 项通过。各次回归范围部分重叠。
- Electron 33bfb4c3、Node 20eca0af 阶段，日常和登录通过。dual-host-1798555428188 在长标题页面尚未稳定时发出新标签命令，代际校验拒绝。改为等待选中标签、地址和加载完成后再操作，不放宽目标约束。dual-host-1798555508340 双端通过。desktop-1798555606562 的布局及键盘检查通过，部分整窗捕获超时，按原机制保留分层截图。
- desktop-1798555640723 仍按旧列表选择器寻找版本而超时。改为按可见 V 号进入详情，展开并核对完整版本 ID 及哈希。报告改为比对可见判定目标与已保存 ID。Electron 81e22429 的 desktop-1798555829717 流程和重启通过，但启动日志暴露了读取未挂载录制器的异常。新增多页面启动回归先复现失败，修正状态投影后相关 5 个文件、42 项通过，原控制权、输入锁及目标代际规则保留。

### 最终构建

`pnpm run check`、`pnpm run build`、`pnpm run build:node` 通过。构建清单 SHA-256 分别为 Electron `58e487ca749c46f1b8cd6ed2271fab226b6985848453e65a4e51487378328373` 和 Node `c52a3af4731986a1817ace0dbe173ce0eff483cd022d5263450a35d6e13f73ba`。启动前由受保护入口检查源码、配置、锁和产物。合成桌面串行运行。

| 验证 | 本机证据目录 | 核对内容 |
| --- | --- | --- |
| `--product-journey` | desktop-1798556021392 | 两版内容与原件不变、固定交接、登记映射、授权执行、三种结论及重启后历史字段绑定 |
| `--product-daily` | desktop-1798556142624 | 日常运行、取消、参数重试、重启后按录制编号回读和五项摘要 |
| `--product-login` | desktop-1798556168802 | 登录持久化、账号不符、过期、重新登录、换环境与解绑 |
| `test:dual-host` | dual-host-1798556203220 | 教程授权与撤销、离线导出、回放与来源定位、固定版三态核验、单脚本独立及受管执行均取得 2799、两端源码与产物前后一致 |
| `--workspace-layout` | desktop-1798556343515 | 展开与收起工具、桌面宽度、保存点、键盘焦点、历史回放操作 |

复验边界如下。

- 最终布局首轮 desktop-1798556305678 在“开始录制”前未取得原生 UI 焦点，保留超时记录。相同构建、相同断言、独立新目录重跑通过。部分整窗截图超时，只有分层记录。桌面关闭期间有 `Untrusted or closing UI sender` 拒绝记录，未放宽校验。
- 双端的页面错误计数为零，SSE 刷新断言通过。Electron 后续出现一次已结束请求的 `Network.streamResourceContent` 观察错误，不据此主张每条事件均已观测。构建保留 Vite 配置、分包体积及 Tailwind sourcemap 提示。
- 只测本机合成站点。没有运行全量长测、所有历史专项、真实账号、打包、Docker 或 GitHub CI。上述检查不代替交互验收。开发启动用 `pnpm run start`，验证产物演示用 `pnpm run demo:product`。

## 2026-12-28 · 拼多多首屏登录边界

基线 c6a4b21。先用合成页面复现登录页被归为普通错误页、指定账号缺失仍返回订单，两项失败，原三项通过。最终设置 BROWSER_EXECUTABLE_PATH 后执行 pnpm exec node --test examples/pdd-recent/orders.test.mjs，9 项通过，无跳过。无头 Chrome 只用临时上下文和本地拦截响应，验证订单入口跳转、模拟本人确认、同一页面重试及导出字段。另测失效、取消、无人值守、重复登录、账号、空态与变化列表。沙箱首次无法启动 Chrome，本机无头复验通过。node --check examples/pdd-recent/standalone.mjs 和 pnpm run check 通过。未运行对真实站点的启动命令，未实测终端本人输入、实际登录、真实字段适配和持久化回执，未启动可见桌面或重新构建。

## 2026-12-28 · 连续示范与单脚本开发试跑

本地候选基于 5ee0f1d 加本节同批源文件。先用 materials.test.ts 复现三个原始阻塞，3 失败、11 通过。最终 materials、studio-shutdown、tutorial、workbench-materials、node-execution-policy、validation、evidence、runner-incremental 共 8 个文件 94 项通过，pnpm run check 通过。120 个样例的字段通过分段读取还原，含单取第 120 个样例。未做经 HTTP 的超大字段端到端测试。

pnpm run build、pnpm run build:node 后运行 pnpm run test:dual-host，指定本机 Chrome。证据保留在 output/dual-host-1798471496767/result.json 和同目录源码清单中。Electron 清单 856a1daab096eff93ab1b086e08c8d96663c83ca7502cfb873209658917843d4，Node 清单 ab649808a2d929e4c218fbb9bd30eb64e52922599c23065b3995b56ab354bf83。双宿主实际 UI 通过，保留旧三态核验与当前页模式。早期失败 dual-host-1798470405180 为停止收尾时索引临时文件竞争，dual-host-1798471100920 为旧执行完成状态误读且合成响应尚未消费。改为等待界面完成、读取新页面状态和消费真实响应，旧结果不覆盖。

Electron 在任何手工字段绑定之前预览下载教程，关闭宿主后从 JSON 查到 /api/orders 的 page 参数、样值 1400 分、原件 ID 与哈希，未见合成密码和令牌标记。换为 2799 分，从新页面执行同一 collect.mjs，独立 Node、Electron 和 Node 工作台分别观察到 2799。另用 test:orders 验证 7 笔 3 页正常与重复，缺标题及中间页缺 3 笔按预期失败。

限制：教程只在 Electron 生成。最多 20000 个事件，扫描前 256 个响应，支持常见订单类路径和白名单 JSON 字段，单响应不超过 2 MiB，嵌套数组取前三项，最多 60 个字段，非通用站点提取。原音和派生资料分开，未使用真实麦克风或账号，机器缺少 Whisper CLI 与模型，仅验证转写解析和时间对齐。未验证安装包、实际外部 Agent 按教程写脚本、第二页不同筛选后关闭示范页再采全、长期稳定性或用户交互接受度。真实试跑使用测试作者编写的脚本。没有运行 Docker 或远端 CI。

## 2026-12-28 pnpm 迁移

本地目录最初缺少 Git 元数据。以远端 `main` 的 `dfc3098` 为基线，按本地文件、交接和历史会话分批提交。迁移前的项目快照为 `c392dc4`，更早的交接所列提交号属于原本地历史。独立订单测试和原 npm 配置从基线补回，发布检查入口和资源依赖检查器从工具链会话恢复。旧布局焦点测试由共享宽度测试替代。迁移后 `engineStrict` 和 `saveExact` 在 `pnpm-workspace.yaml` 中生效。

迁移前的沙箱测试因无法创建写入锁硬链接等问题，1,003 项中 301 项失败。同一录制用例在本机复测通过。下表记录切换到 pnpm 后在本机重新执行的结果。另用 `pnpm exec node --test examples/pdd-recent/orders.test.mjs` 验证首屏订单示例，3 项合成测试全部通过。

Windows x64、Node 24.21.0、Corepack 0.36.0、pnpm 12.31.0、Electron 44.4.3。原工作树含多轮未提交变更，构建与测试依据本机实际文件。最终生产构建在 `530655a` 加本轮迁移的工作树生成，两端各绑定 275 个输入，按清单原顺序序列化 `sources` 数组的 SHA-256 为 `b8b13c8411ab58602d08c96f8e79faba63cd94fa4a172458a914ce4a872bf517`。启动命令见[环境与依赖](environment.md#安装和启动)。

| 实际检查 | 结果与本机证据 |
| --- | --- |
| 安装 | Corepack 入口在仓库内外均报告 12.31.0。两份原锁分别用 `pnpm import` 导入，再按新锁冻结安装。剔除包管理器自身后，根项目 535 组、订单示例 29 组唯一的包名与版本均与原锁一致。四个代码直接引用的开发依赖按原锁显式声明。 |
| 工程检查 | `pnpm run check` 的源码类型、关键 JS、lint 和格式检查通过。构建、工作流锁、发布和启动器等 11 个文件 99 项定向测试通过。 |
| 普通测试 | `pnpm run test` 首轮 1072 项通过，3 项创建目录符号链接报 `EPERM`。Windows 测试改用目录联接，其他平台用目录符号链接，保留拒绝链接的断言。定向复测 50 项通过，全量复测 146 个文件、1075 项全部通过。首轮及复验见 `output/pnpm-full.log`、`output/pnpm-links.log`、`output/pnpm-full-final.log`。 |
| 开发启动 | `pnpm run test:startup` 首轮冷启动成功，热启动收到 `ERR_ABORTED`，见 `output/desktop-1798463713746`。开启 Vite 依赖诊断后在新目录 `output/desktop-1798463773718` 复测，冷启动、热启动、模块失败后刷新、持续失败负例均符合预期。未定位偶发中断的根因。 |
| 生产启动 | `pnpm run test:integration --startup-only` 通过上述四项检查，见 `output/desktop-1798463887175/startup-summary.json`。Electron 清单 SHA-256 为 `61fd822fdfa96f4dc7bc6ed18c66d1d1ceb172e75a448698fbee879869097a88`，`pnpm run build:node` 清单为 `790fd38d9c3353da6e5feaa6a4daf7eae74f3ae8b562abe1c768828fca266451`。两端已回读源码、配置、锁与产物。 |
| 本地打包 | 官方下载停滞后使用镜像 ZIP，对照锁定 Electron 包中的 SHA-256 核验通过，再由 `pnpm run setup:electron` 安装。首次发布检查错误地要求 Packager 保留已清理的 `packageManager`。修正后比较 ASAR 生产依赖与锁原文，另核对可安装的外部示例。最终 `pnpm run package` 和 `pnpm run test:release-assets` 通过，覆盖 50 个关联文件和 14 个外部文件。ASAR SHA-256 为 `01a41f55248e4d276540eaaff5c7ad6723010615ba2ecd6b36f2ea411e7de2f3`。 |
| 独立运行 | `pnpm run test:example` 分别从源码和打包后的 `resources/orders` 复制到仓库外并冻结安装。两轮均验证已有输出保护、Chrome 合成订单两种成功和三种预期失败，均为 2 项通过、0 跳过。 |
| 双宿主 | `pnpm run test:dual-host` 首轮在 Electron 保存字段后切换存档超时，见 `output/dual-host-1798463976456/result.json`。测试补充等待编辑器关闭、存档按钮可用和回放再次呈现对应节点的 13.00，未加长超时。新实例复验见 `output/dual-host-1798464122119/result.json`。Electron 和 Node 均用真实工作台完成封存、选点、固定版及结果回读，正确、错误、缺来源分别得到 pass、fail、inconclusive。语义比较通过，原件、固定版和构建输入输出未变，两个宿主均已关闭。 |

依赖审计使用 npm 官方服务。根项目全量报告 65 项（严重 2、高 38、中 22、低 3），开发依赖 61 项（严重 2、高 38、中 20、低 1），生产依赖 8 项（高 4、中 2、低 2），独立订单示例生产依赖 6 项（高 2、中 2、低 2）。四次审计退出码均为 1，结果有重叠。严重项涉及 cross-spawn 和 Vite。保留原依赖版本，未自动升级或忽略告警。命令见[审计说明](environment.md#依赖安全核验)，本机日志为 `output/pnpm-audit.log`、`output/pnpm-audit-dev.log`。

未执行 macOS、Linux、19 进程完整桌面矩阵、长测、发行 ZIP 或真实账号操作。命令可以跨平台书写，不能据此推定各平台桌面行为均已验证。

## 2026-12-13 拼多多首屏订单独立采集

- 在 `3876433` 基线上新增[独立订单示例](../examples/pdd-recent/README.md)，参考 `pinduoduo-plugin` 的 `91271ac` 首屏结构，未运行其全量采集流程。使用本机 Node 24.22.1 / npm 11.19.1，与项目推荐的 24.21.0 / 11.19.0 有补丁版本差异。
- `node --test examples/pdd-recent/orders.test.mjs` 通过 3 项，`npm.cmd run check` 通过。受保护的 `npm.cmd run build` 通过，存在构建体积和 sourcemap 警告。Electron 构建清单 SHA-256 为 `95998263c2d7cc40a9e32eb8ede91d403abe7a008a659b40a8dd4bfccaa6c833`。另运行 `npm.cmd run build:node` 更新匹配的 Node 构建，清单 SHA-256 为 `506d7656168e008fd9261f44eb6c0b727861f9003caea671cb56f1e426e5c4d3`。
- 账户所有者明确选择只读最近几单并自行登录后，`npm.cmd run example:pdd-recent` 使用经核验的 portable runner 和独立 Chrome，无痕上下文关闭，退出码 0。3 条记录的下单时间按降序排列，首件商品、数量、状态及展示金额均有值。两次页面投影一致，步骤身份、条数和文件 SHA-256 回读一致。私有结果仅在本机忽略目录内保留。
- 无跨页完整性、详情或实付金额结论。未进行桌面工作台的录制、固定版来源核验、全量测试或双宿主回归。

## 2026-12-13 示范与核验交互改版

`33a3806` 的 `npm run check`、定向测试和隔离桌面 9 步操作通过。Electron 与 Node 分别生成并经配对工作台读取通过、失败、证据不足三份报告。两端语义比较一致，测试前后源码和构建匹配。首次配对失效的失败记录、复验目录、构建清单与未测范围见[交接](refactor-handoffs/WORKFLOW-UX-20261213.md)。

## 2026-12-13 项目审查修复与 Windows 双宿主验收

源码 `7651b2c` 修复编辑归属与例证恢复、长备注和大资料回读、封存校验、交接及执行取消、数值与版本核验、选择控件脱敏。`npm run check` 通过。首次全量 1,051/1,054，三个失败项在 4 文件 41 项复验中全部通过，未再跑第二轮全量。最终 Electron 与 Node 实际界面验收及跨端比较通过，两个启动器均正常退出。构建身份、修前失败、未测范围和启动方法见[本轮交接](refactor-handoffs/PROJECT-REVIEW-20261213.md)。

## 2026-10-03 项目审查后的非脱敏问题修复

按用户指定范围修复慢状态刷新、需求归属／恢复、action取消、损坏资料隔离与证据关闭首错。main冻结源码 `4d031a0` 的 check、141文件1023／1023全量、Electron／Node双构建和新Electron workspace-layout／结果恢复真实UI通过，两个实例exit0／shutdown-complete。Node合成路径在创建业务资料前被Windows缺少Unix ps的验收脚本阻断，失败与清理记录保留，不计业务通过；脱敏、完整兼容矩阵、长测和发行包未覆盖。实际身份、修前反例、证据和启动方法见[本轮交接](refactor-handoffs/PROJECT-REVIEW-FIXES-20261003.md)。

## 2026-10-03 代码实现规范修复

独立工作树冻结源码 `71dfe1d` 后136文件960／960通过，已合回main。缓存版本化校验／原文保留／旧CAS迁移及发送前完整快照、轮询完成顺序、逐项资源关闭与首错、独立state DTO、关键checkJs和lint／Promise／渐进格式／React同步门禁已完成。主目录npm ci／check／双构建及新实例workspace-layout、结果恢复真实UI路径通过，两个实例exit0／shutdown-complete，官方audit为0。保留修前失败、历史DPI问题与未测Forge四阶段／完整B4／Node真实窗口／长测／发行包范围；源码、实际构建与完整证据见[本轮交接](refactor-handoffs/CODE-STANDARDS-20261003.md)。

## 2026-10-03 工具链与前端合并验证

用户授权将工具链修复 `6fbab6e` 合入主分支前端 `a2d54b4`，保留共享宽度与分割线实现。代码无冲突，三个文档摘要冲突已按两侧历史事实解决；合并回归另修正字段保存测试的真实写入／回读同步，未改业务或增加超时。最终 typecheck、124 文件／887 项全量测试、三入口真实 HMR、Forge 四阶段启动、Electron／Node 双构建、原生 workspace-layout 与结果恢复真实旅程通过，官方 npm audit 为0；新 renderer JS/CSS 与原前端候选逐字节相同。首次全量886／887及管理精确尺寸历史失败保留。完整管理／B4、Node真实窗口、长测与合并后发行包未重跑，实际构建身份及证据见[本轮交接](refactor-handoffs/TOOLCHAIN-MERGE-20261003.md)。

## 2026-10-03 工具链保护与开发热更新

本轮在从 `aead5cf` 创建的独立工作树实施，范围为 React Fast Refresh／CSP、构建租约、源码／产物对应、启动实例归属、发布资源依赖闭包与 Forge 开发依赖安全修复。最终 typecheck、124 文件／887 项全量测试、三入口真实 HMR、Forge 与打包 EXE 四阶段启动、两个宿主身份／构建保护／正常 UI 退出、make／实际 ASAR 闭包均通过；官方 npm audit 为 0 项。完整 B4 业务旅程、长测和并行前端改动未在本轮验收。实际验证与未测范围统一见[本轮交接](refactor-handoffs/TOOLCHAIN-HARDENING-20261003.md)；最新进度入口为[docs/README](README.md)。以下记录保留各自候选身份，不外推为本构建通过。

## 2026-10-03 分割线与页签共享宽度补修

typecheck、build、28文件184项renderer通过；原生workspace-layout和最终结果恢复旅程通过。专项实测分割条1px、透明命中区8px，hover无框；1100／1450模拟视口下材料结构横线左右误差不足1px，三页签同宽且重载保留，无横向溢出。保留首次原生焦点超时、专项探针误等按钮及既有录制启动竞态；完整管理旅程仍因Windows窗口内容1087≠1100失败，未降低断言。构建身份、真实窗口与模拟视口的区别、截图范围和未测矩阵见[本轮交接](refactor-handoffs/UI-DIVIDERS-SHARED-LAYOUT-20261003.md)。

## 2026-10-03 UI 间距与文字选择补修

typecheck、build、28文件184项renderer、新构建workspace-layout、结果恢复旅程以及正常UI创建版本后的间距／拖选检查通过。1100／1450视口按钮组实测约8px；正文、连接代码和输入全选保留。完整管理旅程仍因Windows外窗／内容尺寸及175%缩放断言失败，原脚本和全部失败记录保留。源码／构建身份、真实窗口与模拟视口的区别、截图范围及未测矩阵见[本轮交接](refactor-handoffs/UI-SPACING-SELECTION-20261003.md)。

## 2026-10-01 前端贯通与交互复查

完成报告／人工判定归属隔离、回放失败重试和退出、实现工作区阅读布局及五处元数据同步回填时机修复。最终51文件415项、typecheck、双构建、新结果恢复旅程、管理存档、workspace-layout及完整双宿主均通过；500项源码／测试／构建清单重核零差异。真实前端写入和磁盘回读覆盖报告、人工判定、三次立即改名以及双端浏览器项目元数据。失败过程、独立视觉操作、截图范围和未测边界见[本轮交接](refactor-handoffs/FRONTEND-INTEGRATION-UX-20261001.md)。

## 2026-09-30 管理与存档重设计

管理与存档重设计已完成：管理采用目录／单详情、统一快捷创建与未保存离开保护；存档分版本／原件／副本目录详情并显式保存取消，布局放大／还原和滚动上下文明确；字符按钮复用已有Lucide SVG。最终48文件396项、typecheck、双构建、新15阶段桌面旅程、workspace-layout及Electron／Node三态纵向通过，原件／固定版hash不变。见[本轮交接](refactor-handoffs/MANAGEMENT-ARCHIVE-UX-20260930.md)；截图范围、失败历史和未测矩阵单列，旧native modal保持原约定。

## 已完成：2026-09-30 浏览器优先重构

B4 双宿主兼容收口已完成：共享能力提示、Node资料SSE和跨adapter提交事件已统一；42文件326项定向测试、typecheck及双构建通过。最终真实Electron／Node同输入主链两端均得到pass／fail／inconclusive；旧B2/B3存档只读且全量hash不变，新造旧格式custom-partition通过合成登录隔离与跨进程持久化，两次原生窗口关闭正常排空。见[B4完整验收](refactor-handoffs/BROWSER-FIRST-B4-20260930.md)。Node仍是非独占协作开发模式，旧Electron对话框及未测的平台／账号迁移／长测范围保留，不宣布M1最终产品门通过。

## 历史：工作区布局与历史图标补修（2026-09-30）

本輪规范与唯一接续入口为 [docs/README](README.md)。实施、失败记录、新构建和 IA01–IA30 实际层级集中维护在 [本轮交接](refactor-handoffs/WORKSPACE-UX-20260929.md)。T1–T3 保留已成立行为，旧桌面或长测不外推到新构建。以下均为带日期的历史记录，其暂停点、模型和范围限制不再是本轮执行指令。

## 历史记录


## 历史：T1–T3 冻结候选与分层验收 — 2026-09-28

最新代码/构建 `42ccf5486e0193b1b904b9e35aa1cf2935b7376d`。最终实施者空根 `output/desktop-1790563602107` 的数值 U01–U06 与正常重启通过，同一固定版的真实值 pass、错值 fail、缺来源 inconclusive；原生采样主段 79 帧/最大间隔 1445 ms，重启 13 帧/1435 ms，均无缺帧、编码成功。`c601ffa` 上 `output/desktop-1790560857356` 的真实 acquiring 进程强杀及恢复通过。13 文件/132 项定向回归、类型检查与构建通过。

独立新名数值任务“青禾数值巡检”已完成普通 UI 创建、自己的实现映射、同一 V7/代码的 pass/fail/inconclusive、漏条/重复规则失败、双来源入口和最终退出重开。修前需求选择循环、复制后选中误判、两次截图采集超时均保留。根诊断确认本轮窗口曾最小化，恢复后重跑通过；第二段录像保留530次缺帧，恢复五组执行179帧的最大采样间隔14249ms，不能宣称独立全程无中断视频。第一段和最终重开段分别1498/96帧、0缺帧，均编码成功。

详见 [C01–C24/U01–U06 分层表、执行 ID、运行命令与边界](refactor-handoffs/PRODUCT-T1-T3-20260928.md) 和 [独立报告](refactor-handoffs/PRODUCT-T1-T3-INDEPENDENT-20260928.md)。C16 receipt 已保存时的进程边界、C17 磁盘读错及 C18 迟到回执本轮只计实际服务/组件/存储验证，不泛化为桌面物理故障通过。独立4个原件blob的当前字节hash与首次公开索引一致；上轮 `output/product-demo-1790525097044` 当前本机不存在，旧8原件校验仅保留历史报告，本轮不能重验。现暂停核心交互确认，不宣布 M1 最终完成。

## 历史阶段：独立复走完成，U06 失败，M1 产品门未通过 — 2026-09-28

实施者指定站点旅程通过；独立普通用户选择数值字段后，正确值、错值、缺来源均被现有精确字符串来源规则判为 fail。独立 U06 未达到预期三态，不能宣布 M1 验收通过。本轮已正常关闭两个独立测试实例，保留现场并暂停供用户确认核心交互与下一步范围。完整独立经过见 [独立报告](refactor-handoffs/PRODUCT-M1-INDEPENDENT-20260927.md)。

用户现已明确恢复 U01–U06 和独立普通用户复走；起点为 `c1b533334a62517439c2fbeaaed63df08ae3c01b`。分包提交 `ec813b9` 增加仅本实例精确窗口的 opt-in 证据入口，`e30dbc4` 扩展指定可见组合，`dc78b3d` 修正测试在历史视图时先正常返回实时页并断言可见。本次不改 E01–E04 产品逻辑，不预置或修补被测任务。

候选 `dc78b3d3dad2c12426cf43f86bba492d022bec06` 的 `npm run typecheck`、`npm run build` 与 `node test/desktop/launch.js --product-journey` 通过。日志为 `output/M1-visible-popup-guard-typecheck.log`、`output/M1-visible-dc78b3d-build.log`、`output/M1-visible-dc78b3d.log`。报告 `output/desktop-1790524925652/product-journey-summary.json` 两个真实 PID 为 33524、29504，均 exit 0。根核对两份 timeline 的源码 hash 与当前文件一致，并抽看实际原生窗口像素。

| 当前实施者可见范围 | 结果与边界 |
| --- | --- |
| U01–U06 | 新空 BES_DATA 经正常 UI 创建环境、任务、保存点与字段；停录后历史编辑、固定 V1/V2、UI 导出与确认演示实现器映射、同份固定资料执行；新进程恢复绑定/历史节点/版本通过。明确演示实现器仅证明该合成站点，不代替独立复走。 |
| E01 组合 | 同时修改卡片类型/关联、普通注释、需求与已绑定字段说明后直接发布；固定图和旧绑定保留。新增字段与需求同时直接发布仍由真实 renderer/service 回归覆盖。 |
| session 与 E04 | 未录制及封存后 popup 切页/关闭回父页通过；封存后正常 UI 授权的公开 session snapshot、实际 click、后台建页/read、前台不变、零新增示范、撤销后 403 通过。审计写失败仍撤销由模块回归覆盖。 |
| E02 / E03 组合 | 可见 UI 的取消实时选择后重选通过。采集前失败、partial 后只关联、响应未知恢复、双项目迟到响应使用真实 renderer/service 故障注入回归，不冒称可见桌面故障注入通过。 |
| 原件与结果 | 6 个原始文件 hash 不变；同一固定版 `634130dd-19ba-45f1-9898-b3b584b015fe` 的正确、错误、缺来源输出依次 pass/fail/inconclusive，未借另一 fixture 的执行结果。 |

连续原生窗口证据入口：`output/desktop-1790524925652/journey-evidence/index.html`（64 帧，最大间隔 1461 ms）及 `journey-reopen-evidence/index.html`（13 帧，1393 ms），两者精确 sourceId、0 缺帧、编码 exit 0，目录保留 MP4、原始 PNG、时间线和源码身份。首轮默认权限 GPU 子进程启动失败保留在 `output/desktop-1790524312124`；同一授权命令提升权限后正常启动，没有自动审批拒绝。`e30dbc4` 首轮在历史视图对隐藏实时页进行 popup 操作的 driver 错误保留于 `output/desktop-1790524774399`，不计完整通过；修正后从新空根重跑。

独立普通用户复走由全新实际 Astra/high 上下文完成。普通可运行入口 `npm run demo:product -- --record-visible` 自动新空根，正常关闭新实例后完成本窗口证据编码；不调用演示实现器、不接管旧用户窗口。下节“桌面暂停”是此前代码修复阶段的历史边界；旧桌面结果仍只对应各自冻结源码。

独立现场为 `output/product-demo-1790525097044`，窗口 855554，连续记录在 `visible-evidence-1790525097799`，动作时间线在 `independent/actions.jsonl`。检查者自行创建“秋季订单实付复核”和“秋季复核专用环境”，观察到合成登录在关闭/重开环境后保留，未开始任何录制；未填可选 CSS，自动登录判定如实为 unknown，不能计为 verified。独立 E04 从 UI 授权/连接面板发现实例后，公开 `/health`、`/state` 核对 `runs=[]`、`active=null`，snapshot 发现可见按钮并实际 click 使计数 0→1，UI 撤销后 snapshot 返回 403 / AUTHORIZATION_REVOKED。根已核对 `independent/e04-action-result.json` 和 `e04-revoked.json`。连接文件 ACL 未修改；首次沙箱启动 GPU 失败根 `output/product-demo-1790525083265` 保留。Computer Use 间歇截图/tree 错配经只读重新选窗恢复，未传播错配聊天截图，不能据此声称发现人工输入。

独立 U06 导出后发现公开 skill 缺完整 sourceProof/历史查询请求、steps 回调和批次参数形状。`be0dd1f133dee94f6288d2d09fe4572188c911b1` 单独修订现有 API/skill 文档，提供通用协议示例与真实能力边界，不提供测试站点 selector、任务实现或隐藏写入。实际 `parseWorkflowManifest/parseFieldSourceProof` 接受三个 JSON 示例，异步 step 片段语法检查、`quick_validate.py`、`git diff --check` 通过；运行时代码/构建仍为 dc78b3d。独立检查从原 `access.skillFile` 入口重读后继续。只读/导出 UI 授权一度因审批器认为可能含页面动作/执行而被拒；以当前勾选和本机接收者证据复核后获准，读取完成已通过 UI 撤销，没有绕过或扩大权限。

### 独立 U06 实际失败：数值字段与页面来源证明冲突

检查者选择的普通字段是 `records.实付元`，`valueType=number`、`sourcePolicy=page-displayed`，示例为第二行显示金额；技术映射经正常 UI 可读确认后固定 V3 `e9bfc171-07e6-4b87-856f-ff6db68b3130`，hash `c68bf6861ae02160cfde34cef689b069193a1605312d13b86ec334b66fe4977a`。独立代码从本次 UI 资料的公开 DOM artifact 推导选择器，输出数字 amount 和原始 displayAmount，不用示例金额作为采集常量，也未改任务类型/来源政策。三次执行使用相同代码指纹 `b68550318abd2477deb25a57540a1d5e73dd028ba60c13160a946de4de886763`，均实际提交两条记录。

| 独立输入 | executionId / reportId | 实际机器结果 |
| --- | --- | --- |
| observed：真实 12 / 45 | `4ff26135-0222-4c10-b6f8-ed352ff10c88` / `fe803692-ada9-40d1-b015-91525e1b079d` | fail / complete；格式 pass、来源 fail。真实值未获通过。 |
| wrong-value：第二行改为 46 | `69f2df55-885a-4c6d-b60f-f16aa3002142` / `2f026470-d428-4171-8f7d-03b93b68f230` | fail / complete，但仍为精确字符串限制，不能计为已识别金额错配。 |
| missing-source：不提供批次来源引用 | `4514b7ab-edb1-4a6a-ae8b-48d0b490f6f2` / `2b9ce476-7867-4364-a81f-71cdb9c0057c` | fail / complete；没有得到预期 inconclusive。 |

三份报告均命中现有 `dom-text` 的“输出及实体属性必须为精确字符串，不隐式转换数值/掩码”限制；这不是三态成功，也不是 Agent 自报失败。根核对固定报告及真实结果页截图 `independent/u06-observed-failure.png`。本轮保留用户 number 语义，不改成 string 或换成网络来源凑 pass。**独立 U06 未通过，M1 产品门未通过；实施者指定站点路径的成功不能覆盖这个普通用户失败。** 此问题尚未修复，也不因 E05/E06 留待后续而改记为通过。

### 独立重启、原件核对与证据边界

独立 U02–U05 的普通 UI 主线和最终重启回读成立。初始 PID 32532 正常退出后，以同一绝对 BES_DATA 启动 PID 10336；UI 恢复同字段的完整说明、number/page-displayed、无附加注释、node 33/event 20/源文本45.00、V1–V3及四卡，最后正常退出 exit 0。保留 `independent/restart-{initial,history-event20,field,binding-node33,v3}.png`，根目视核对字段绑定与 V3 页面。U06 报告与数据可查看，但结果页直接定位同一保存点没有点通，列为未测；不把显示内部 ID 当作已验证导航。

根最终只读审计入口 `node output/product-demo-1790525097044/independent/root-final-audit.mjs`，结果 `independent/root-final-audit.json`：封存示范的8个原件文件大小/SHA256及文件集合不变；V1/V2完整文件和contentHash不变；V2→V3除技术 outputPath/sourceProof 外任务语义不变；三个执行的4个代码快照文件分别与独立源码相同、宿主snapshotVerified=true；两个视频记录的7个关键源码hash与当前文件一致。真实/错值/缺来源批次分别是12/45带2引用、12/46带2引用、12/45带空引用，输入指纹互异。

| 独立原生证据（位于该独立数据根） | 帧数 / 最大采样间隔 | 实际边界 |
| --- | --- | --- |
| `visible-evidence-1790525097799/index.html` | 687 / 6654 ms | 主旅程约57分钟；精确窗口855554，编码exit0。 |
| `visible-evidence-1790528580052/index.html` | 54 / 6473 ms | 同根新进程回读约5分钟；精确窗口527418，编码exit0。 |

两段均保留MP4、原始PNG、timeline和操作记录；采样器missingFrames=0/errors=[]。但两实例进程输出存在WGC首帧超时/GetFrame失败警告，采样有重复静止图，无法单凭这些指标区分页面静止和底层返回旧图。**这是按原时间戳记录的原生窗口采样，不能宣称无间隙或30fps录像；未验证采样之间每个短暂状态。** 重启段记录的仓库HEAD为文档提交 `fee53cd5358334e23889f41b4c83b5cede134845`，实际运行构建仍是dc78b3d；中间没有rebuild。公开文档修订和后续验证文档不能冒称为另一个已构建运行版本。

仍未测：U01真实登录失败/过期（仅合成登录及unknown如实显示）、结果→保存点直接跳转、E02/E03桌面故障注入、审计磁盘失败的桌面演练，以及真实账号、M2/M3、全面长测和当前候选打包。所有原件、固定版、profile、失败日志、旧工作树及原先未提交审查资料保留；没有推送。

## 历史阶段：E01–E04 代码修复完成，桌面暂停 — 2026-09-27

用户在暂停并核对范围后明确要求“先修 E01–E04”。本轮只完成代码修复、真实 renderer/service/HTTP 定向回归与开发构建，没有启动 Electron 或操作用户窗口。开始时 HEAD 为 `f2894456e2a9364044067ddbdbd813300e5a8dde`；最终代码/测试冻结及构建 SHA 为 `0271bf2f5b09ccb9994579e9fab37ad150ec9cc1`。Node/npm 实测 `24.21.0 / 11.19.0`，依赖未升级。原实际配置 Astra/high 的单一实施流负责代码，根审查、同步文档及分包提交。

| 修复包 | 提交 | 已验证行为 |
| --- | --- | --- |
| E01 / E03 | `a22db1c` | 一次编辑快照保存后按回执修订发布；卡片/注释/字段关系完整；旧回执先核对归属；旧缓存明确冲突 |
| E02 | `5b271dd` | 区分采集阶段，未知响应先查询；已有原件只关联；恢复原字段意图，失效来源重选；失败重试不串字段 |
| E04 | `f8d2a80` | 无录制 session 页读取/动作/创建；严格旧 run 身份、实际来源、lease/取消/撤销与会话审计 |
| 回归等待修正 | `0271bf2` | 等待需求集合加载后再选择，保留全部业务断言，不改产品源码 |

最终定向并集 **13 文件 / 107 项通过**，`npm run typecheck` 与 `npm run build` 通过。日志：`output/E01-E04-combined-recheck.log`、`E01-E04-typecheck-recheck.log`、`E01-E04-build-0271bf2.log`；构建 exit 文件为 0。前次并集 106 通过 / 1 失败是测试选项未加载即选择，保留 `E01-E04-combined-f8d2a80.log`；初始夹具错误与真正修前失败分开记录。构建保留依赖的模块指令和 Tailwind sourcemap 警告，没有借此升级依赖。具体命令、分包回归与测试替身边界见 [E01–E04 交接](refactor-handoffs/PRODUCT-M1-E01-E04-20260927.md)。项目 skill 格式校验通过。

**未验证：** 当前构建的实际 Electron 页面读写、同一 UI 资料 U01–U06、指定组合的连续窗口证据及独立普通用户复走。服务测试使用真实组件/服务/HTTP，底层 Electron、Puppeteer 与采集使用受控替身；附件控制流模型不计为项目测试。M1 最终产品门仍未通过。可运行入口为 `npm run demo:product`，本轮未启动；桌面继续暂停，等待用户明确恢复。

暂停前的历史状态：主目录产品纠偏从 `97d6623` 开始，进度后来分包保存至 `f289445`。实施者两进程 U01–U06 在 `output/desktop-1790510374062` 通过，只对应当时冻结构建；之后新增无录制/停录切页、popup 父视图恢复、审计失败仍撤销三项修复，当时只有 7 文件 / 44 项与 typecheck 通过，尚未重建或可见复核。本轮已将这些代码纳入上述定向回归和开发构建，但没有补做可见复核。独立普通用户检查此前只到空应用，因外来键盘输入停止，U01–U06 未完成。旧原件、profile、版本、运行证据及预先存在的未跟踪审查资料均保留。

当前修复范围：E01 发布同一编辑快照与准确修订，E02 采集阶段及原意图恢复，E03 异步归属先于状态副作用，E04 无录制授权后的 session 页面读写。桌面明确恢复后，对当前源码复跑三个暂停前 session 修复、同一 UI 资料的 U01–U06，以及并行编辑直接发布、失败重选、partial 关联和双项目迟到响应组合；再用全新空 demo 根独立普通用户复走，不预建业务数据、不提供内部目标/成功执行 ID。E05/E06 保留后续范围，不展开旧 A–G、M2/M3、全面长测或打包，不 push 或清理原件、版本、profile、工作树。


## 2026-09-27 产品 M0/M1 候选（等待独立复走）

本节记录暂停前候选，非当前源码的桌面通过证明。三项 session 修复当时仅有窄回归；本轮 E01–E04 的源码验证和构建见上节。1790510374062 的可见旅程证据仍对应早先冻结构建，独立复走尚未完成；当前桌面继续暂停。

主目录单实施流按 08/09 完成首条产品纵向：空应用先独立准备登录环境，正常 UI 示范/统一保存点/实时字段绑定，停录后历史补点/编辑，V1/V2固定，导出同版给明确标记的实现器，正常UI确认技术映射，再用相同资料执行与验收。两进程自动可见旅程 U01–U06 通过，尚不等于独立普通用户复走完成或 M2/M3 完成。

证据 `output/desktop-1790510374062/product-journey-summary.json`；连续原生窗口播放器 `journey-evidence/index.html` 与 `journey-reopen-evidence/index.html`（各目录有MP4/PNG/操作时间线，56/13帧）。真正退出重启后绑定/历史节点/固定hash恢复；原件6文件hash未变。停录后的公共GET状态/授权POST执行已跑通，旧/错误runId拒绝，正确/错误/缺来源数据分别pass/fail/inconclusive。

实际命令：`npm run typecheck`、`npm run build`、`node test/desktop/launch.js --product-journey`；受影响窄回归6文件/39项通过（product-authoring、materials、material-source-contracts、refactor-materials、refactor-agent-api、task-authorization）。根以UTF-8运行项目skill quick_validate通过。仅开发构建；没有全面长测、打包、真实账号或push。候选为97d6623上冻结工作区，SHA256清单在证据根candidate-source-files.json；根集成提交后补SHA。

空根保活入口 `npm run demo:product`，公共交接实现命令及同根重开说明见 [PRODUCT-M1交接](refactor-handoffs/PRODUCT-M1-20260927.md)。默认沙箱Electron GPU失败经同一授权命令require_escalated执行成功，无未解决的自动审批拒绝。所有中间失败保留，不与最终候选结果混用。


## 2026-09-27 回放白屏与实时元素选取修复

以 `main@4122c4c` 为修复基线，补入缺失的 rrweb `style.css`。修复前的白屏排查发现回放 iframe 被布局推到视口下方（`y≈730`）；修复后真实 Electron 的 `native-input` 报告记录 iframe `y=0`、视口高 734、回放正文可见，且 rrweb 鼠标层为绝对定位。这里的可见性结论来自合成页面的 DOM 位置断言和实际像素截图，不代表任意真实录制都能完整回放。

| 命令 / 证据 | 实际结果 |
| --- | --- |
| `npm test`、`npm run typecheck`、`npm run make`、`npm run test:release-assets -- out/Browser Evidence Studio-win32-x64/resources/app.asar` | **通过**；63 文件/377 项、类型检查、Windows ZIP 构建和 4 个内部构建文件及 13 个外置资源检查。日志分别为 `output/replay-selection-candidate-unit.log`、`output/replay-selection-candidate-typecheck.log`、`output/replay-selection-candidate-make.log`、`output/replay-selection-candidate-assets.log`。 |
| `node test/desktop/launch.js --executable=...` | **通过**；`output/replay-selection-candidate-full-desktop.log`、`output/desktop-1790493068043/desktop-summary.json`。打包程序完整串行桌面矩阵主阶段、新进程 profile 读取、5 个恢复阶段通过。首轮在新增历史入口的无录制可用性断言失败；补齐禁用条件后重打包通过，原失败日志 `output/replay-selection-packaged-full-desktop.log` 保留。 |
| `node test/desktop/launch.js --native-input --executable=...` | **通过**；`output/replay-selection-candidate-native.log`、`output/desktop-1790493273142/native-input-report.json`。同一打包程序完成 3 次直接打开/关闭回放，以及 5 次 React 历史回放→实时页面切换；核对回放 iframe 在可见区域、源正文存在、原生实时视图恢复，并保存 `native-replay.png`、`native-react-replay.png`、`native-react-live-restored-1.png`、`native-react-live-restored-5.png` 等实际像素截图。实时页“选取元素”拦截原生点击及 `pointerdown`，未触发站点计数；结束选取后普通点击恢复。 |
| `node test/desktop/launch.js --refactor-system --executable=...` | **通过**；`output/replay-selection-candidate-system.log`、`output/desktop-1790493301258/refactor-system-report.json`。打包程序的生产 ReplayHost/React 工作台在合成数据上完成 241 条事件的回放、暂停与定位，并核对移动节点来源、字段/注释选择、需求编辑、固定版本及授权/撤销等原有断言。 |

候选 ZIP 为 `output/replay-selection-F010665CEE5F4A4FEA9539C91ADACF2E9ABD4AE97F33BE80977049E1E05A28D6.zip`，SHA-256 `F010665CEE5F4A4FEA9539C91ADACF2E9ABD4AE97F33BE80977049E1E05A28D6`。旧发行 ZIP 仍保留在 `output/release-ee904cd-D4A031A3232CD0CBCC5B6836E2F303A8A2BF698ACDF4202F94BBC448C0247FC1.zip`。先前白屏排查及失败日志保留，不能改记为通过；本节未验证用户真实录制、真实账号或此候选的 30 分钟长测。

## 2026-09-27 D07 同候选发布门

本轮以 `main@ee904cd` 冻结实现/测试/发行内容。D01 首次 staging 失败保留 legacy 可读、D02 坏资源版本保留且不回退、D03 原始封存完整性独立验证、D04 长测经生产 ReplayHost 检查 ready/位置/资源/DOM/节点、D05 AT39 将 harness/Agent 交付/独立业务报告拆开；负例与修复日志见 [G4 交接](refactor-handoffs/G4-20260926.md)。未重置历史成果或修改原件。

| 命令 / 证据 | 同候选实际结果 |
| --- | --- |
| `npm.cmd run typecheck`、`npm.cmd test`、`npm.cmd run build` | 均通过；61 文件/373 项；`output/d07-final-typecheck-ee904cd.log`、`output/d07-final-unit-ee904cd.log`、`output/d07-final-build-ee904cd.log`。 |
| `node test/desktop/launch.js --refactor-soak --soak=1` | 完整短预检通过，60/60、零跳槽、生产 ReplayHost 15 次定位与 DOM/节点/资源断言、索引恢复、封存与新 PID 读回；`output/d07-final-soak-precheck-ee904cd.log` 和 `output/desktop-1790452150633/refactor-soak-summary.json`。 |
| `node test/desktop/launch.js --refactor-soak --soak=30` | 正式安静负载通过，实测 1,800,013.73 ms、1800/1800、1830 请求、零跳槽；checkpoint/summary/HTTP P95 为 219.98/13.76/3.87 ms。档案增加 32,770 文件、232,789,304 字节；源 27,129 事件，重建 27,131 replay record、1 资源；15 次真实 ReplayHost 检查及录制 PID 60144→新进程 PID 41252 读回通过。`output/d07-final-soak30-ee904cd.log`、`output/desktop-1790452299829/refactor-soak-summary.json`。先前 18–19 分钟写入失败、Meta 回放边界错误、短测 0.57 ms 早醒失败日志保留，未计通过。 |
| `npm.cmd run make`、`npm.cmd run test:release-assets -- output/release-extract-ee904cd-D4A031A3232C/resources/app.asar` | 均通过；4 个 asar 构建文件、13 个外置资源。六项解压 EXE smoke 均通过：handoff、system、recording、runner、recovery、replay；日志 `output/d07-final-make-ee904cd.log`、`output/d07-final-release-assets-ee904cd.log`、`output/d07-final-packaged-*-ee904cd.log`。 |
| Studio 关闭后的仓库外独立脚本 | 从该 ZIP 解压并复制 `resources/orders` 至系统临时目录，独立 `npm ci`，Chrome 合成 normal/duplicate 2/2 通过，错误图片/缺项/空中间页按预期失败，非空输出拒绝；`output/d07-final-standalone-ee904cd-host.log`。首次受限 Chrome 启动超时日志保留，不计通过。 |
| 全新 Agent AT39 | 第五位真正全新 Agent 仅凭该解压包的固定交接、skill 和临时授权独立编写普通 Puppeteer 工作流。首轮来源引用不足的报告为 `inconclusive`，修复后宿主执行 `611a32f9-85ac-4bc2-b017-2eebed52072b`、独立报告 `b552e535-5e4f-4185-bf79-f3c67ae34e8e` 为 `pass/complete`，3 页/7 条、7 个详情图像身份、两个需求来源判定通过；主控先核对原件/固定版本/代码指纹再发完成信号。现场 `harnessCompleted`、`agentDelivered`、`businessVerified` 均 true，授权撤销；`output/d07-final-at39-live-ee904cd.log`、`output/desktop-1790455200565/at39-live-result.json`、`output/at39-pass-ee904cd`。早期 `9bea873` 结果不代替当前包。 |

ZIP 原件 `output/release-ee904cd-D4A031A3232CD0CBCC5B6836E2F303A8A2BF698ACDF4202F94BBC448C0247FC1.zip`：174,573,928 字节，SHA-256 `D4A031A3232CD0CBCC5B6836E2F303A8A2BF698ACDF4202F94BBC448C0247FC1`。完整桌面矩阵与录制/离线专项在生产代码 `1d71a10` 通过，`ee904cd` 随后只改长测计时夹具；其日志为 `output/d07-final-ordered-desktop-1d71a10.log`、`output/d07-final-refactor-recording-1d71a10.log`。真实账号、扫码、不同物理 DPI/多屏、真实磁盘耗尽、跨源/OOPIF DOM、closed shadow、Canvas 内部语义和包签名仍未测或超出声明能力。

## 2026-09-26 Q3 固定交接与公开接口

Node `v24.21.0` / npm `11.19.0`。`npm test` **54 文件 / 326 项通过**，`output/q3-unit-commit.log`；`npm run typecheck`、`npm run build` 通过，`output/q3-typecheck-commit.log`、`output/q3-build-commit.log`。

真实 Electron `node test/desktop/launch.js --refactor-handoff` 通过，`output/desktop-1790419527902/refactor-handoff-report.json`、`output/q3-handoff-commit.log`。合成项目由可信 React UI 固定 V1 并导出当前授权交接，空白客户端只读导出文件和公开 API：核对实例、分页资料和历史、候选 V2/diff、越域建页拒绝、后台页真实点击计数及前台页不切换、固定 V1 试跑、撤销后拒读。`node test/desktop/launch.js --refactor-system` 也通过，`output/desktop-1790419148739/refactor-system-report.json`、`output/q3-system-final.log`。失败复现和具体边界见 [Q3 交接](refactor-handoffs/Q3-20260926.md)。

当前 Q3 代码的完整旧桌面矩阵 **未通过**：`output/q3-desktop-full.log`、`output/q3-desktop-full2.log`、`output/q3-desktop-full3.log` 分别在人工原生视图可见性、回放关闭恢复可见性、API 点击 job 限时处停止，后续 profile/恢复阶段未运行。Q2 通过记录属于 Q2 当时源码，不能迁移成 Q3 当前完整矩阵通过。Q4 需定位这些 UI/ReplayHost 生命周期与点击状态，再执行完整矩阵和新架构长测。不同物理 DPI/zoom、安装包、全新模型接续、真人账号未测。

## 2026-09-26 Q2 播放意图与资源时序

Node `v24.21.0` / npm `11.19.0`。`npm test` **54 文件 / 326 项通过**（其中 Q3 独立导出模块 3 项尚未接线），日志 `output/q2-full-unit-final.log`；`npm run typecheck`、`npm run build` 通过，日志 `output/q2-typecheck-final.log`、`output/q2-build-cursor2.log`。本批 `git diff --check` 无空白错误。

真实 Electron 的完整未跳 UI 桌面矩阵 `node test/desktop/launch.js` 通过：`output/desktop-1790415946521/desktop-summary.json`、`output/q2-desktop-full-cursor2.log`；包含 UI/原生 ReplayHost、任务授权/结果、profile 新进程、checkpoint 和强杀恢复。首次 UI 拖拽两次受 OS 指针位置产生的额外无按键 hover 干扰，原日志 `output/q2-desktop-full-final.log` 与 `output/q2-desktop-full-final2.log` 保留；测试夹具随后按 Windows 逻辑坐标对齐真实指针和合成按键，原拖拽断言通过，没有放宽产品权限或 UI 断言。

`node test/desktop/launch.js --refactor-recording` 录制/离线 2/2 通过：`output/desktop-1790416165371/refactor-recording-summary.json`、`output/q2-recording-final.log`。真实 producer→consumer 覆盖延迟与重复 URL 资源、跨源重定向/CSS/图片/字体、cache、Service Worker、`data:`/blob；跨源 iframe 的 DOM/source 明确不支持。`node test/desktop/launch.js --refactor-system` 通过：`output/desktop-1790416192731/refactor-system-report.json`、`output/q2-system-final.log`，保留 Q1 JSON/DOM 来源和固定资料判定闭环。资源准备与播放意图的单元回归另见全量日志；完整边界见 [Q2 交接](refactor-handoffs/Q2-20260926.md)。不同物理 DPI/zoom、新格式 30 分钟负载、安装版和真人账号尚未由上述结果证明。

## 2026-09-26 Q1 生产 JSON 来源与隐私闭环

Node `v24.21.0`、npm `11.19.0`。`npx vitest run test/unit/production-json-source.test.ts test/unit/capture.test.ts test/unit/capture-navigation.test.ts test/unit/project-executions.test.ts test/unit/privacy-channels.test.ts test/unit/checkpoint.test.ts test/unit/refactor-recording.test.ts`：**7 文件 / 39 项通过**，日志 `output/q1-regression-final.log`。`npm run typecheck`、`npm run build` 通过，日志 `output/q1-typecheck2.log`、`output/q1-build2.log`。

`node test/desktop/launch.js --refactor-system` 在真实 Electron/Puppeteer 与生产 ReplayHost/React UI 下通过，报告 `output/desktop-1790407386424/refactor-system-report.json`，完整日志 `output/q1-refactor-system-launch2.log`。真实页面在 worker step 中请求 JSON，CaptureCoordinator 写出响应正文，宿主从当前 run 索引取实际 artifact ID；固定执行判定正确值 `pass`、错误值 `fail`，只在读取时移除时间身份则 `inconclusive`，没有改写原件。既有 DOM 显示值链三种变体及 241 事件 UI 工作台仍通过。真实 checkpoint PNG 保持完整，Agent HTTP `/content` 返回 403，可信 UI 可读 21,235 字节；列表/普通 artifact 查询只给元数据。

新增隐私哨兵用例覆盖 `.rr-mask`、`.rr-block`、表单、`srcdoc`、内联脚本和实时 snapshot；截图像素未做脱敏，按受限原件处理。未据此宣称任意页面的个人信息识别、子 frame/open shadow 完整快照或可安全导出原始截图。源站/worker 测试使用纯合成数据，未访问真实账号。首次 N01 单测的缺失 `pageId` 失败日志 `output/q1-json-baseline.log` 保留。

## 2026-09-26 R1–R8 限界修复与真实 UI 闭环

本批在主目录 `main` 集成 A/D/E 的必要提交后执行，Node `v24.21.0`、npm `11.19.0`；锁定依赖未改。只使用合成站点和独立 `output/desktop-*` 数据，不使用真实账号。原始录制、失败日志及工作树均保留。逐项范围见 [本批交接](refactor-handoffs/G-R1-R8-20260926.md)。

| 实际命令 | 当前整合代码结果 / 证据 |
| --- | --- |
| `npm test` | **50 文件 / 298 项通过**；`output/full-unit-refactor-20260926-final.log`。含真实 rrweb 移动节点、导航 URL 与资产区分、连续播放及跨 full snapshot、选择回执、授权范围、坏目录隔离。 |
| `npm run typecheck`、`npm run build` | 均通过；`output/typecheck-refactor-20260926-final.log`、`output/build-refactor-20260926-final.log`。构建仍有现有依赖的 `use client`/sourcemap 提示。 |
| `node test/desktop/launch.js --refactor-recording` | record/offline **2/2 通过**；`output/desktop-1790384001917/refactor-recording-summary.json`、`output/refactor-recording-run-20260926-production-2.log`。源站关闭后新进程的生产 ReplayHost 实测主文档 CSSOM/adopted style、同源 frame CSS/图片及脚本阻断，资源状态 `ready`、拦截请求 0、缺失诊断 0；历史 CSS/字体/图片版本和源定位器也通过。 |
| `node test/desktop/launch.js --refactor-system` | **通过**；`output/desktop-1790384521194/refactor-system-report.json`、`output/refactor-system-run-20260926-mixed-catalog-4.log`。关闭源站后真实 React UI 使用生产 ReplayHost 播放/暂停/前后精确定位 241 条事件，核对移动节点源属性；从卡片增改注释、就地关联需求、字段选择及固定版本派生；真实 worker 的正确值通过、错误值失败、辅助证据 partial 仍保留 2 条提交记录；任务授权撤销后读取拒绝。人为放入合成损坏目录后，UI 显示 `INDEX_RECOVERY_REQUIRED` 与非法目录诊断，好数据仍可打开，额外目录不能成为已完成执行的可选数据集。 |

第一次受限桌面启动的 GPU 失败、生产回放将普通链接误判为缺失资源、坏目录断言与 UI fixture 定位失败均有原日志保留；最终通过不覆盖失败现场。已完成执行的目录新增/损坏项只读诊断，不改原件。此轮未运行完整旧桌面矩阵、跨源/其余资源边界、安装包、30 分钟新架构长测、新 Agent 独立交付或真人业务验收，不能由以上专项外推。

## 2026-09-26 S0 重构验收

真实 Node 24.21.0 / npm 11.19.0，Electron 44.4.3 / Puppeteer 25.11.0 / rrweb 2.1.6；依赖锁未改。最终工作包命令、提交、产物、初次失败及未测项见 [S0 交接](refactor-handoffs/S0.md) 与 [基线](refactor-baseline.md)。本轮 28 文件/161 项 Vitest 通过，类型检查通过；真实 S0 专项 `npm.cmd run test:integration -- --refactor-s0` 通过，产物 `output/desktop-1790364663793`。

S0 专项覆盖实际 WebContentsView 输入/现场保留、下一段 full snapshot、封存原件 hash 不变、停止失败保留及重试、beforeunload 明确拒绝和实际销毁、导航代际、当前页/从起点/默认模式、空 session、脚本普通 worker，以及真实 rrweb 源信息与独立 CSS/XPath 对照。原型是短时合成页面；并未将生产源信息、跨 frame、离线资源、资料版本/模块执行、30 分钟新格式、安装包和真人站点写成已验收。

最终完整 19 进程桌面矩阵通过，产物 `output/desktop-1790364974479/desktop-summary.json`；本轮也有失败记录，具体对照见 S0 交接；不得用下面历史发行包或长测的通过替代本次源码验证。旧 UI 的深色存档恢复和 popup 首次点击出现过间歇失败，原始日志保留。没有取消断言、跳过 UI 或修改旧原件来求通过。


更新日期：2026-09-27，Windows x64。本页记录实际执行结果；设计文档中的其余目标不自动视为完成。自动化回归仅面向本机合成数据。未修改旧仓库，未把任何运行材料、Cookie 或 profile 放入 Git。

## G2–G4 新架构交付候选（2026-09-27）

精确提交、完整日志、失败记录、AT01–AT40 与限制见 [G2–G4 交接](refactor-handoffs/G4-20260926.md)。`main@9bea873` 类型检查、`npm.cmd test` 56 文件/350 项、`npm.cmd run make` 和解压资源检查通过，日志分别为 `output/at39-source-contract-typecheck.log`、`output/at39-source-proof-unit-9bea873.log`、`output/at39-source-proof-make-9bea873.log`、`output/at39-source-proof-assets-9bea873.log`。运行时代码在 `81da1db` 的完整保序桌面矩阵通过；正式 30 分钟新架构负载是更早冻结 `58c5dea`，不能写成在 `9bea873` 重跑。`9bea873` 只改变合成 AT39 固定任务的真实来源约束及随包文档，不修改运行时代码。该包的全新 Agent 固定版独立评估 `pass`（7 条、3 页，两个来源判定通过），宿主原件与报告已核对，证据 `output/at39-pass-9bea873`；D01–D05 的后续修订仍需同一最终候选重新验收。

## 整体审查修复（2026-09-24）

本批修复了人工交还/人工评审的 HTTP 写入权限、action 对页面和导航代际的校验、封存档案原件被改动或缺失后的显式恢复缺口、摘要 checkpoint 游标、长历史验收对照、检查模式连续点击与页面状态、同一 run 保存点材料乱序、时间线范围乱序、独立示例覆盖旧输出，以及测试模式误写正式数据根。未修改 CDP 响应头的脱敏策略。旧档案无法补造原本未保存的字节；封存完整性失败时保留可读损坏原件并标为 `interrupted`，不继续宣称 sealed。验收对照仍按 32 KiB 有界分页；保存点过大或读取失败时显示无法确认。

| 实际命令 / 检查 | 结果 |
| --- | --- |
| Node `v24.21.0`、npm `11.19.0`；`npm.cmd run typecheck`、`npm.cmd run build` | 均通过；构建仍有原有的 `use client`、大 chunk 与 sourcemap 提示 |
| `npm.cmd test` | **26 文件 / 155 项通过，0 失败**；包含权限、原件完整性、游标及 renderer 竞态专项。首次全量为 154/155：旧长测审计断言仍期待损坏档案保持 sealed；现改为检查 interrupted 和缺口后全量通过 |
| `node --import tsx --test examples/jd-account-export/run.test.mjs` | **7/7** 纯合成通过；列表派生摘要、分阶段失败和三次声明的登录点均覆盖，不验证真实京东页面解析 |
| `node --import tsx --test examples/orders/standalone.test.mjs` | 非空输出目录拒绝并保留旧文件的专项通过；首次未设置 `BROWSER_EXECUTABLE_PATH` 时浏览器场景跳过。随后设置本机 Chrome 路径，在正常桌面进程环境重跑 **2/2** 通过；受限沙箱内的 Chrome GPU 启动失败不计通过 |
| `node test/desktop/launch.js` | 源码构建的 19 进程矩阵通过，报告 `output/desktop-1790256142001/desktop-summary.json`；包括检查模式第二次点击、人工交接、五处强杀恢复及 profile 新进程重开 |
| 使用仓库内 Electron ZIP 缓存设置 `ELECTRON_ZIP_DIR` 后运行 `npm.cmd run package`、`npm.cmd run make` | 均通过；首次未指定离线缓存时，package 因沙箱不能创建用户 `%LOCALAPPDATA%/electron` 而失败，未把该失败计入通过。后续源码已重新 make；最新 ZIP 大小见下文 |
| 当时的包 `node test/desktop/launch.js '--executable=out/Browser Evidence Studio-win32-x64/BrowserEvidenceStudio.exe'` | 19 进程矩阵通过，报告 `output/desktop-1790256568129/desktop-summary.json`。该版 `app.asar` SHA-256 `6e1d3f58e4bc7458666364c1793eef6e2a1a63fff62f451e82ed034762107789` |
| 设置 `BES_TEST=1`、不传 `BES_DATA`、隔离 APPDATA 启动 | 以退出码 2 直接拒绝，没有创建正式数据目录。首次包虽正确拒绝，却由 Electron 弹出未捕获异常窗口；捕获并直接退出后复验无弹窗。最新 `atomicJson` 包又单独复验：10 秒内退出码 2，没有创建正式数据目录 |

一分钟计时预检 `output/desktop-1790256825450/soak-result.json` 的主阶段为 **60/60 次点击、零漏槽、61 个响应、1 个 checkpoint**，新进程复核 69 个文件及 1 个 checkpoint 通过；click P95 **28.99 ms**、最大 **48.28 ms**，页面私有内存最大 **60.23 MiB**。整轮启动器随后在不相关的 `report-before-terminal` 恢复用例首次建档时遇到 Windows `EPERM` 重命名，故退出码 1；独立重新执行 `node test/desktop/launch.js --recovery-only` 的五处强杀恢复矩阵通过，报告 `output/desktop-1790257067092/desktop-summary.json`。一分钟只能验证计时机制，不能证明 30 分钟节奏或内存稳定。

本轮对长测器增加单调时钟调度、负载结束时间、点击/页面回执/请求/checkpoint 等阶段耗时、最慢周期和漏槽前周期记录，未调宽 1,800 次与零漏槽阈值。随后用当时的发行包执行 `BES_SKIP_UI=1 node test/desktop/launch.js '--executable=out/Browser Evidence Studio-win32-x64/BrowserEvidenceStudio.exe' --soak=30`，启动器退出码 **0**，`output/desktop-1790257133769/desktop-summary.json` 与同目录 `soak-result.json` 均为 **passed=true**。固定负载完成 **1,800/1,800 次动作、零漏槽、1,831 个响应、31 个 checkpoint**；受核对动作、响应正文和原件完整性通过。checkpoint 持久完成 P95 **236.21 ms**、运行期间摘要 P95 **18.64 ms**、HTTP 提交 P95 **5.28 ms**，均在预设阈值内。新 Electron 进程独立重建并核验 **1,920 个文件、179,046,581 字节、31 个 checkpoint**；同轮五处强杀恢复和两种退出场景通过。

该轮页面私有内存最高 **484.3 MiB**，低于 **512 MiB** 的进程保护上限，但去除前五分钟后的斜率仍约 **13.34 MiB/分钟**；页面 JS heap 约 **4 MiB**，不能由本次阈值通过推断内存稳定。约第 20 分钟起部分点击阶段升至约 **940 ms**，同时页面 layout 速率下降，成因尚未确认。该发行包生成于下文的 observer 连接配置调整、`EMPTY_ITEMS` 稳定引用和新增诊断之前；它的结果只代表当时版本。后续版本的重新打包与 30 分钟复验见下文。`BES_SKIP_UI` 不覆盖 Windows 物理鼠标体验，真实账号验收仍需用户另行参与。此前 **1,799/1,800** 的失败保留为旧包的历史结果，不能与本轮通过混同。

随后仅为 Puppeteer observer 连接设置 `networkEnabled: false`，作为页面私有内存增长的待检验缓解假设；还补充电源/窗口诊断并稳定 renderer 的 `EMPTY_ITEMS` 引用。首次用这些改动打包在受限沙箱启动时遇到 GPU 子进程失败，报告 `output/desktop-1790259453510`；在正常桌面进程环境重试时，合成场景的 `workspace.json.tmp` 重命名遇到 Windows `EPERM`，报告 `output/desktop-1790259482176`。`Studio.save` 随后改用已有的 `atomicJson` 写入方式并重新打包，这些失败不计为通过。

该最新包先以 `BES_SKIP_UI=1 node test/desktop/launch.js '--executable=out/Browser Evidence Studio-win32-x64/BrowserEvidenceStudio.exe' --soak=5` 做短预检：`output/desktop-1790259609513/desktop-summary.json` 与同目录 `soak-result.json` 均通过，启动器退出码 **0**。完成 **300/300 次动作、零漏槽、305 个响应、5 个 checkpoint**；新 Electron 进程重开核验 **324 个文件、5 个 checkpoint**，五处强杀恢复和两种退出场景通过。页面私有内存最高 **102.9 MiB**，旧包同长度窗口为 **127.4 MiB**；但本次浏览器窗口约第 **2.34 分钟**后隐藏，条件不同。此五分钟结果只验证短负载机制。

随后在正常桌面进程环境执行同一发行包的 `BES_SKIP_UI=1 node test/desktop/launch.js '--executable=out/Browser Evidence Studio-win32-x64/BrowserEvidenceStudio.exe' --soak=30`：`output/desktop-1790260171927/desktop-summary.json` 与同目录 `soak-result.json` 均为 **passed=true**，启动器退出码 **0**。固定负载完成 **1,800/1,800 次动作、零漏槽、1,830 个响应、30 个 checkpoint**；checkpoint 持久完成 P95 **278.03 ms**、运行期间摘要 P95 **20.26 ms**、HTTP 提交 P95 **5.39 ms**，均在预设阈值内。新 Electron 进程重建并核验 **1,917 个文件、177,919,183 字节、30 个 checkpoint**，五处强杀恢复和两种退出场景通过。该版 `app.asar` SHA-256 `24926a70414d4c8d016c89c44607c61d91e5208493e0e2bef31bd6c3d050f2e0`；最新 Windows ZIP 为 **173,954,444 字节**。

最新包的页面私有内存最高 **302.73 MiB**，去除前五分钟后的斜率约 **7.54 MiB/分钟**；早一版 30 分钟结果分别是 **484.3 MiB** 和 **13.34 MiB/分钟**。新轮窗口首次隐藏在约第 **10.33 分钟**，有 **119 个**隐藏状态样本，未观察到 powerMonitor 锁屏或睡眠事件；窗口条件与旧轮不同，因此数值下降只是观察，不能独立归因于 observer 的 `networkEnabled: false`，正斜率也不能证明无泄漏。`BES_SKIP_UI` 不覆盖 Windows 物理鼠标体验，真实账号验收仍需用户另行参与。此前旧包 **1,799/1,800** 的失败仍保留为历史结果。

## 前端行为测试与存档切换竞态（2026-09-24）

在 Vitest 迁移基础上新增 3 个 jsdom/React Testing Library 文件、8 项行为测试：存档 A/B 乱序返回、关闭后旧材料迟到；验收对照拒绝跨项目或错误 run 的历史，以及 A/B 乱序示范；材料视图区分明确的 JSON `null` 与字段缺失、标示输出预算截断，并核对定向 JSON 路径与游标请求。测试只使用合成的 IPC 响应，没有读取真实录制。

存档乱序测试先在原实现上复现：打开 A 后立刻打开 B，B 先返回、A 后返回时，B 弹窗会被 A 的历史覆盖。现按所选 run 和请求代际接收历史、材料及事件响应；关闭存档使旧请求失效，工作区背景刷新也不会覆盖已选存档。旧材料响应迟到不能写入新存档。验收对照与材料视图的新增测试在原实现上已通过，没有为它们另改产品代码。

实际环境为 Windows x64、Node **24.21.0** / npm **11.19.0**。`npm.cmd run typecheck`、`npm.cmd run build` 均通过；`npm.cmd test` 最终 **25 个文件 / 142 项通过，0 失败**，包括迁移后的原有测试和本次 8 项。首次全量运行是 141/142：新增存档用例在异步材料更新完成前检查 DOM，随后将断言改为等待该更新，专项 2/2 与全量 142/142 均通过。

同一构建在正常桌面进程环境执行 `node test/desktop/launch.js`，**19 进程矩阵整体通过**，报告 `output/desktop-1790252717308/desktop-summary.json`。实际覆盖 React/preload/IPC、存档材料与回放、profile 跨进程、主流程、五处强杀与恢复及退出生命周期。自窗口合成截图仍超时；UI 专项分别记录 renderer 与原生视图，不能据此声称取得了完整合成窗口截图。本批未运行 30 分钟长测、发行包或真实账号流程。

## Vitest 测试框架迁移（2026-09-24）

按[选型评估](test-runner-assessment.md)将现有 20 个 unit 文件与 1 个合成站点测试文件从 `node:test` 注册迁至 Vitest；原断言保留 `node:assert/strict`。`TestContext` 的完成清理、fs/Worker mock 恢复、超时与 Windows 条件跳过已逐项转换。原 `soak-evidence` 的两个子场景现在分别由 `test.each` 收集，真实文件、HTTP、worker、强杀与显式 `--import tsx` 子进程仍实际执行。新增一个 jsdom/React Testing Library 组件测试，验证布局偏好写入和重置按持久化顺序更新界面。独立 `vitest.config.ts` 使用根 TS paths，仅收集上述普通测试、默认 Node 环境，组件文件单独声明 jsdom；文件串行并保持隔离，以免已有 OS 资源测试在并行时相互影响。`npm test` 为一次性运行，`test:watch` 为持续反馈入口；桌面矩阵与独立示例保持原生入口。

实际组合：Windows x64，Node **24.21.0**、npm **11.19.0**、Vite **8.3.0**、Vitest **5.0.1**、jsdom **29.1.1**、React Testing Library **16.3.3**、tsx **4.23.15**；安装与传递依赖已写入 `package-lock.json`。迁移前同一工作区的 `npm.cmd test` 为 **134/134** 通过，Node 测试器报告 15.33 秒。旧计数包括一个父测试及其两个子项；迁移后的 134 项包括新增组件测试，两个故障子场景仍各自执行，不能只看总数推断逐项对应。

| 命令或证据 | 实际结果 |
| --- | --- |
| `npm.cmd run typecheck`、`npm.cmd run build` | 均通过；`tsconfig.json` 已纳入 Vitest 配置与 TSX 测试。构建保留原有 module directive、chunk 和 sourcemap 提示 |
| `npm.cmd test` | **22 个文件 / 134 项通过，0 失败、0 跳过**；Vitest 报告 34.69 秒。包括真实子进程、文件和 worker 测试，不能从耗时比较单独推断 watch 反馈更快 |
| `npm.cmd run test:watch -- --run test/renderer/theme-provider.test.tsx` | 组件专项 **1/1** 通过，单次 1.31 秒；这是以 `--run` 验证入口，未测文件修改后的自动重跑延迟 |
| `node test/desktop/launch.js` | 在正常桌面进程环境中 **19 进程矩阵整体通过**，报告 `output/desktop-1790251429178/desktop-summary.json`；含真实 Electron、preload、原生视图、profile 跨进程及五处强杀/恢复 |
| 设置 `BROWSER_EXECUTABLE_PATH` 为本机 Chrome 路径后执行 `npm.cmd run test:example` | 正常桌面进程环境下独立脚本合成回归 **1/1** 通过；继续使用原生 `node --import tsx --test`，不依赖 Vitest 加载业务脚本 |

先在受限执行沙箱中运行 `npm.cmd run test:integration`，构建通过，但 Electron GPU/renderer 子进程以 `-1073741515` 退出并触发文件页 `ERR_FAILED`；该次报告 `output/desktop-1790251405737/desktop-summary.json` 为失败，不计桌面通过。随后使用同一构建在正常桌面进程环境运行上述 `node test/desktop/launch.js`，完整矩阵通过。独立示例在未设置浏览器路径时按设计跳过；沙箱内设置本机 Chrome 后等待页面 30 秒超时，正常桌面进程环境重跑 1/1 通过。上述差异只说明本次受限环境不能代替桌面进程验收，未修改浏览器安全配置或放宽测试期限。

本轮未运行 30 分钟长测、发行包或真实账号流程；这些历史结果与未验收项不因更换普通测试器而改变。没有对 Vitest 与原测试器做同负载性能基准，也没有宣称 watch 性能提升。

## 一次性授权 Agent 启动验收（2026-09-24）

已实现可信 UI 的“允许 Agent 启动一次”与“撤销启动授权”。grant 在内存中保留 120 秒，绑定当前 run/project/profile/workflow/lease、目录、代码与锁文件指纹、规范化输入及页面/target/导航代际。HTTP 仅认证读取 grant，并在原 `/v1/runs/:runId/validations` 中通过 `startGrantId` 一次消费；不能从 HTTP 签发授权、传任意脚本目录，或借 grant 绕过普通 actions/control 的 human guard。具体请求及当前实例发现步骤见 [API 契约](api.md#人工控制下授权-agent-启动验收)。

同时修复启动取消的范围：每个 HTTP 启动 job 独立 abort，排队取消不调用全局 stopRunner；整个 seal/startRun/control/worker 准备过程有启动身份。消费后输入锁定，再次检查来源身份；worker 创建前核对版本、输入和固定 target。UI 撤销绕开长任务队列，尚未消费时立即失效；消费后失败或取消不恢复授权。发行/重启不会从历史事件复活 grant。

实际环境为 Node 24.21.0 / npm 11.19.0，依赖版本未调整。

| 命令或证据 | 实际结果 |
| --- | --- |
| `npm.cmd run typecheck`、`npm.cmd run build` | 通过，保留现有依赖指令、sourcemap/chunk 构建提示；后续索引刷新修复再经类型检查与 main/worker 构建 |
| `node --import tsx --test --test-concurrency=1 test/unit/*.test.ts test/fixtures/site/site.test.ts` | **134/134** 通过，日志 `output/validation-start-unit.log`；新增 grant 的时钟/TTL、每字段绑定、一次消费、撤销、替换及返回值隔离，以及真实 HTTP 的任务专属取消和权限边界测试 |
| `$env:BES_SKIP_UI='1'; node test/desktop/launch.js` | 最终 **19 进程矩阵整体通过**，报告 `output/desktop-1790235629049/desktop-summary.json`；main、跨进程 profile、五阶段崩溃/重开及退出生命周期检查通过 |
| `output/desktop-1790235629049/validation-start-result.json` | 授权专项 **20 项检查通过**：可信 renderer 按钮经 preload 签发/撤销；绑定/代码/输入/lease/页面变化拒绝；普通动作仍拒绝；同 key 幂等、不同 key 并发仅启动一次；输入对象换键序仍通过；成功后交还人工；失败证据可立即查询；消费中目标变化、指纹检查中撤销、队列取消和 seal 后无 active 取消均阻止后续 worker |

首轮 `output/desktop-1790235091006` 因测试误要求 HTTP 的 500 响应包含完整 schema 错误而失败，已改为保持 API 脱敏、从有界证据核对原因。第二轮 `output/desktop-1790235472292` 暴露实际可读性缺陷：`validation-start-failed` 已在 journal 原件中，但 index/state 的一秒批量发布尚未发生，job 返回后立即查询看不到失败。已在签发、撤销和失败结果发布前 flush 索引；第三轮保留原断言并通过。未以等待或放宽断言掩盖该问题。

`BES_SKIP_UI` 跳过既有窗口拖动/布局专项；新增授权按钮、输入 JSON 与撤销按钮仍通过真实 React/preload 测试，不代表 Windows 物理鼠标体验验收。TTL 使用单测受控时钟验证，没有让真实账号等待两分钟。最后仅补充“无活跃 run 时先开始录制”的提示文案，再经类型检查和 renderer 构建，不重复整个桌面矩阵。技能按 skill-creator 指导只更新验收引用；`quick_validate.py` 在当前 Python 缺少 PyYAML（`ModuleNotFoundError: yaml`），未通过该工具校验，frontmatter 未改、引用已人工核对。本轮未启动用户的真实客户端、执行京东流程、改业务示例或生成发行包。

## 操作连接关闭与原始错误保留（2026-09-24）

收到新诊断后，只读核对默认开发数据根的 run `eb862014-114b-41d8-8d79-fb3d3b2a10f7` / validation `1bb7d4ed-a052-4ae8-85d2-d14f3b7acbcc`，没有读取订单正文、导航、点击或封存。快照 lastSequence=5523：人工交还事件 `evt-000000002832` 于 03:41:15.235Z 保存，四个 consistent checkpoint 为 login-confirmed、profile-complete、identity-complete、addresses-complete；03:41:23.223Z 的 validation-complete 为 failed。报告 `art-000000005069` 定向字段为 `Operation transport disconnected`、30270ms、versionVerdict=pass。新启动日志入口为 `output/dev/2026-09-24T03-38-18-353Z-36688-e1c43fff`，检查时有29个控制台块，没有匹配的 WebSocket/异常错误行；日志没有记录事件不等于证明远端没有断线。

源码和确定性负例确认：workflow 抛错 → worker finally 执行 browser.disconnect → `cdp.close` 先到主进程 → Gate.close 同步触发 onclose → manager 报通用断线并终止 worker → 稍后的原始 failed 消息被忽略。`connectManagedPage` 的失败清理也可能走同一路径。修复前 `worker cleanup before its failure message...` 用 `cdp.close → failed('synthetic original failure')` 实际得到通用断线，测试失败。该复现证明错误掩盖缺陷；旧真实报告没有原始错误或关闭来源，无法倒推其中必定是选择器超时或真正网络中断，约30秒耗时本身也不能定因。

修复后的行为：

- 本地 worker 关闭立即关闸，但最多等待1秒接收原始失败或退出；没有终态明确失败，不能恢复执行或产生通过。成功完成清理、取消、真正远端关闭分别处理。迟到 worker error 不覆盖已确定的取消或首次传输故障。
- SocketTransport 区分 local / remote / error，记录时间、可取得的关闭码/原因及错误标识；error 后的 close 不重复通知或覆盖首个错误，握手和 abort 的迟到 error 也被消费。原因/消息有界并处理常见 URL、地址和凭据字符串，不记录 endpoint、页面正文或 CDP 参数。
- Gate 保存关闭前状态、在途数及至多16个方法名；追加 `operation-transport-closed` 事件，报告增加 `errorSource`、有界 `errorStack` 和 `operationTransportClose`。异常关闭摘要也写到控制台，`start:agent` 可直接回读。
- 京东示例的 profile、identity、addresses、orders、details、deletedOrders 各阶段完成后立即 await emitData，并在对应阶段发断言。同名仍只发一次，字段/来源/分页规则未改。后续错误保留此前完成材料，未完成阶段不补空占位；已有部分数据不代表整个执行通过。

验证环境仍为 Node 24.21.0 / npm 11.19.0、Electron 44.4.3 / Chromium 152.0.7977.130。

| 命令 | 实际结果 |
| --- | --- |
| `npm.cmd run typecheck`、`npm.cmd run build` | 通过；最后的迟到 error 保护后再通过类型检查并重建 main/worker |
| `node --import tsx --test test/unit/gate.test.ts test/unit/validation.test.ts test/unit/connection.test.ts examples/jd-account-export/run.test.mjs` | 32/32 通过；包含7项真实 loopback WebSocket 测试和6项纯合成示例故障场景 |
| `npm.cmd test` | 首轮 **121/123**：evidence、request-body 各一项因 `WRITER_IDENTITY_UNAVAILABLE` 失败，其他项通过；日志 `output/transport-unit.log`。未修改 writer 锁或放宽身份检查 |
| `node --import tsx --test --test-concurrency=1 test/unit/*.test.ts test/fixtures/site/site.test.ts` | 加入迟到 worker error 回归后 **124/124** 通过；日志 `output/transport-unit-serial.log`。该串行通过不抹去首轮默认并发失败，也不证明其环境原因 |
| `$env:BES_SKIP_UI='1'; node test/desktop/launch.js` | 19进程矩阵整体通过，`output/desktop-1790222346829/desktop-summary.json`；真实 worker 短时 waitForSelector 超时保留原始异常和 worker 关闭来源，主动 disconnect 不返回仍失败；两者均保留先前的数据/checkpoint、页面及人工控制，正常完成/取消/崩溃恢复继续通过 |

桌面矩阵之后补的迟到 error 优先级保护由真实 Worker 注入终止期 error 的单测覆盖，未重复跑完整矩阵。示例测试直接运行入口，在 Puppeteer 边界使用合成值，覆盖订单阶段、第二笔详情、回收站和最终 checkpoint 的故障，以及成功和分页上限语义，不代表京东页面解析或真实账号通过。只读旧 run 期间没有读取数据集/订单 DOM 或截图正文。本轮未主动重启当前用户客户端、重跑真实流程或生成发行包；原始真实异常仍需在新实现生效后的授权复验中获取。

随后 run `c149aa9b-38ef-4bb3-ab7f-abd9f824ea7d` 使用新错误保留逻辑，人工登录无须触发；执行错误被准确记录为 `The visible order-year filter was not found`，栈定位到示例 `selectYear`。该运行含登录、个人信息、身份和地址 checkpoint；profile/identity/address 数据已按阶段提交，但字段断言失败且地址列表返回 0 条；订单阶段没有开始。此前页面材料中订单范围触发器显示“近3个月订单”，示例定位器只识别“今年内订单”或具体年份标签，现加入“近 N 个月/年订单”触发器匹配。尚未在真实页面验证菜单选项能否选择目标年份，也未重跑验证；个人资料字段缺失和地址列表为空是独立的解析问题，不能因订单筛选修复而判为通过。

随后 run `19c62128-4e78-491f-9819-43b89b5df45a` / validation `722fca4f-4e18-4888-8b6a-fcc16e5b0893` 的结构化报告将原始错误保留为 worker 异常 `The requested order-year option was not visible`；`operationTransportClose.trigger=worker`、source=`local`、`inFlight=0`、`rejectedCommands=0`，不是人工交接或操作传输断线。当前版本匹配。4 个 consistent checkpoint（login-confirmed、profile-complete、identity-complete、addresses-complete）保留；订单列表尚未形成 checkpoint，覆盖未运行。机器断言另显示 profile、identity、addresses 不通过，为独立字段/列表解析缺口。基于此前已见的“近3个月订单”触发器和当年默认日期范围，推断菜单打开后当年选项可能标成“今年内订单”；修正 `selectYear` 让当年也能匹配该标签，并在选择后接受该标签作为页面确认。此修正尚未在真实页面复验；其他字段缺失仍未修复，不能视为端到端通过。

## Agent 开发入口与人工交接修复（2026-09-24）

新增 `npm run start:agent`，直接包装现有 Forge CLI，保留终端输出和 stdin。每次启动在 `output/dev/<launchId>` 保存原始 stdout/stderr、带接收时间与流名称的 console.jsonl 和 launch.json；固定 `output/dev/latest.json` 只在新启动时发布，旧启动退出不会覆盖新入口。摘要记录 Forge 与 launcher 的 PID、数据根、连接文件和应用生命周期路径，不读取 token/profile、不把 Forge 存活或退出 0 当作 Electron 就绪。项目技能和环境文档补充入口、旧实例识别及 health 核对；普通 `npm start` 的历史控制台无法补录。

交接诊断只读核对 run `1285decd-3446-4834-a3d2-cf0ed3b50298` / validation `82409605-02e4-4a9e-b1da-acc3fee40e54`：`jd-login` 人工等待从 03:11:44.346Z 开始，03:11:47.205Z 失败；报告错误为 `Workflow attempted a browser operation while control was revoked`。固定快照内没有 handoff-completed，也没有具体拒绝方法。源码确认 runner gate 当时未设置 onConflict，因此缺少冲突事件不能证明没有协议冲突。运行前后业务代码指纹还发生变化，这是独立的版本验收失败因素。本轮未修改业务脚本或操作真实页面，不能把该失败归因为用户扫码未完成。

合成复现 `output/desktop-1790220316661/desktop-summary.json` 明确记录 **Runtime.runIfWaitingForDebugger / quiesced** 被误拒。`await requestHuman` 的正常恢复顺序原本正确；Puppeteer 在收到 target 事件后会自行发送维护命令，原 gate 拒绝全部新命令，manager 又将所有拒绝归为业务越权。修复只允许当前连接已观察 session 上的有限维护，参数及父子关系受约束；输入、导航、任意 Runtime 执行和未知命令仍拒绝，failed/closed 不放行。runner 冲突新增 method/state/validationId 持久记录，错误文本也含方法名，不记录协议参数。合成发现证明这条框架路径有缺陷，但真实旧报告未记录方法，无法追溯证明每次均为同因。

`releaseHuman` 按 run/handoffId 合并并发检查，成功响应在本 run 内可重放，旧 ID 不释放下一人工窗口；UI 携带 ID 并在检查锁定时禁用按钮。选择器缺失仍失败，明确的导航上下文错误最多重试三次，其余检查错误保留原因。声明 `selector: body` 只证明 body 存在，不等于登录验收通过。

实际运行环境：Node 24.21.0、npm 11.19.0、Electron 44.4.3、Chromium 152.0.7977.130。

| 命令/入口 | 实际结果 |
| --- | --- |
| `npm.cmd run typecheck` | 通过 |
| `npm.cmd test` | **112/112** 通过，包含新启动入口的四项合成子进程测试及 gate 维护边界测试 |
| `node --import tsx --test test/unit/gate.test.ts test/unit/validation.test.ts test/unit/agent-dev-launch.test.ts` | 最后收紧 failed/closed 与参数边界后 **19/19** 通过；原有人工期间定时器写入仍导致失败 |
| `npm.cmd run build` | 通过，保留原有 bundle/source map 提示；末次 gate 收紧后另重建 main/worker |
| 独立 `BES_DATA=output/agent-start-verify-1790220610815`、`BES_TEST=1`、`BES_TEST_PHASE=startup-cold` 下 `npm.cmd run start:agent` | 真实 Forge 冷启动和正常退出通过；`startup-cold-result.json` passed=true、应用 PID 37180，生命周期 shutdown-complete/0；控制台中的 Forge 构建输出、警告、Electron DevTools 行在本次日志中可回读 |
| `$env:BES_SKIP_UI='1'; node test/desktop/launch.js` | **19 进程矩阵整体通过**，报告 `output/desktop-1790220748183/desktop-summary.json`；人工窗口内原生点击触发 dedicated worker 后跨文档导航、同 ID 并发/迟到重放、旧 ID 隔离、两处人工协作、取消及五个崩溃恢复位置通过 |

启动日志样本：`output/dev/2026-09-24T03-30-11-946Z-42884-170649c9/launch.json`、stdout.log、stderr.log、console.jsonl。合成子进程另覆盖 UTF-8 拆块、非零退出、启动失败、自定义 BES_DATA 和旧启动退出不覆盖新入口。真实终端 Ctrl+C 与 `rs` 人工交互本轮未单独验收；实现保留 stdin 并限定终止本次 Forge 子进程树。

保留中间失败：沙箱内 Electron GPU/文件页加载失败为 `output/desktop-1790220298289`，正常桌面执行后复现上述 gate 错误；修复后 `output/desktop-1790220537476` 的人工流程已完成，但测试错误假定一次过滤查询能读完所有事件而失败，随后改为固定 sequence 上界并按 nextCursor 有界续读，最终矩阵通过。技能 quick_validate.py 因两套 Python 均缺少 PyYAML 未能运行；仅正文发现规则有改动，frontmatter 保持原样并人工核对本地引用。

本轮未重跑 UI 拖动专项、30 分钟长测、真实京东流程或发行包装；没有停止/重启当前用户客户端，需下次正常启动后使用新实现。日志属于本地诊断材料，不能当作脱敏公开材料。

## 开发启动布局超时修复（2026-09-24）

用户报告 `npm run start` 偶发 `Trusted UI did not report a usable browser layout within 20 seconds`。仅只读核对原数据根的生命周期：PID 15948 于北京时间 09:23:56 启动，工作区读取在 09:24:51 完成，09:25:12 以 startup-failed / 1 退出，没有 ui-ready。工作区读取约 55 秒与随后约 20 秒的布局等待是两个阶段，不能合并解释为布局定时器过短。该次日志没有 renderer 模块错误，原事件的具体首次失败原因仍不能确定。

代码及合成复现发现：可信窗口的 `will-navigate` 一律 `preventDefault()`，也拦截 `location.reload()`；锁定的 Forge Vite 插件在 preload 构建完成时发送 full-reload，Vite 将无客户端时的消息留至首次 HMR 连接。首次 renderer 模块加载失败时，这个恢复刷新被拒绝，React 不会挂载，最终报同样的 20 秒超时。修复前的确定性注入（取消首次 `index.tsx` 请求并发起刷新）日志为 `output/startup-reload-before-1790213931528/forge.log`，记录 `STARTUP RELOAD: prevented=true` 和原始同文超时。修复后的最终开发回归取消首次模块请求后直接使用真实 Vite full-reload，没有手工补刷新，观察 **1 次刷新请求、2 次文档提交**，有效布局恢复。

修复仅放行与 `uiUrl` 完全相同的目标。新文档提交后仍隐藏原生 view，等新边界再恢复；同源不同路径、额外查询参数与外部导航继续拒绝且保留旧文档/布局。没有调整依赖、超时期限、sandbox 或 contextIsolation。加载失败新增有界 `ui-startup-failed` 生命周期状态，便于区分文档已提交但无边界、preload 失败、renderer 退出；不保存 URL、页面内容或凭据。

实际环境为 Node **24.21.0** / npm **11.19.0**；Electron **44.4.3** / Chromium **152.0.7977.130**。全部新测试使用独立合成数据根，Vite 缓存也隔离在测试数据根。

| 命令 | 实际结果 |
| --- | --- |
| `npm.cmd run typecheck` | 通过，包含新启动回归 TS 与 Vite 配置 |
| `npm.cmd test` | **107/107** 通过 |
| `npm.cmd run test:startup` | Forge 冷启动、热启动、首次模块失败恢复三项通过；持续模块失败负例按原 20 秒期限退出 1、没有 ui-ready 且诊断正确。报告 `output/desktop-1790214359798/startup-summary.json` |
| `npm.cmd run build` | main、worker、sandbox preload 和 renderer 构建通过 |
| `node test/desktop/launch.js --startup-only` | 构建文件入口同样三项通过及一个正确失败负例，报告 `output/desktop-1790214426083/startup-summary.json` |

成功场景还检查 preload 桥接、非零浏览器布局、三类拒绝导航不替换文档、可信刷新提交时原生 view 隐藏及新边界恢复。开发负例的诊断为 commits=2、domReady=2、boundsReports=0、documentReady=true、needsBounds=true，且 shutdown exitCode=1；Forge 外层返回 0 不作为成功依据。新入口复用 `test/desktop/launch.js`，持续故障的 `passed:false` 与 `expectedFailureVerified:true` 是预期结果，不能将其称为 UI 启动成功。

排查时另有两项非产品通过记录：沙箱内首轮 Electron renderer/GPU launch-failed（`output/startup-before-1790213711009`），随后在正常桌面环境验证；中间测试 `output/desktop-1790214302601` 的热启动文档身份断言失败，原因是测试尚未等待 Forge 首次 HMR 真实提交，后改为观察提交及有效边界后才开始拒绝导航断言，最终矩阵通过。没有通过固定睡眠跳过断言。

范围：修复并验证的是上述导航拦截路径，不能用合成注入证明用户原始模块为何失败。`inlineDynamicImports` 警告在成功和失败场景均存在，没有证据将其作为这次超时原因；构建原有指令/source map/chunk 提示仍在。未重跑完整 19 进程业务矩阵、长测、真实账号流程或生成新发行 ZIP；本轮构建文件专项不代替发行验收。

## Luna 首次任务交接的连接观察（2026-09-23）

用户要求以最少提示检验人工录制后直接交接 agent 的使用场景。新任务“京东示范交接：可重复逻辑编写与复现验证”（`01a0cd4d-f04d-7af2-97e1-18bf011d8478`）使用 **gpt-6-luna / max**，初始提示只给项目技能入口、目标 run、业务编写/复现目标及用户认可推断和脱敏值的范围，没有给具体业务接口或定位规则，也没有提供连接文件绝对路径。

用户反馈似乎不会连接后，只读检查该任务消息和工具调用：它已明确理解本机 HTTP、连接文件、token 和有界读取，但转去用桌面工具寻找客户端展示的路径；`cua.listWindows()`、`cua.listApps()` 两次调用失败，`Get-CimInstance` 拒绝访问，随后向用户询问连接文件完整路径。截至本次检查，尚未尝试读取连接文件或调用 `/v1/health`，因此不能据此判断其 HTTP 协议理解、证据还原或业务编写能力失败，也没有证据说明 token ACL 已阻断它。

当前 SKILL、API 引用和主 API 文档均要求“从客户端显示的位置读取”，没有提供 UI 不可用时的连接发现方式；仅应用源码定义了默认数据根与 `BES_DATA` 规则。这是首次交接入口信息缺口，窗口工具选用错误和进程权限失败又增加了绕行。原任务使用已知路径独立调用 health，实际 **HTTP 200 / ready / PID 35448**，应用服务仍可连接。

此外，新任务执行了读取 `docs/progress.md`、`docs/verification.md` 的命令，两份文档包含此前人工存档审查摘要。输出有截断，无法断言模型实际接收了其中所有内容，但本轮已不能作为严格隔离既有分析的盲测。项目开发约定使其同时阅读大量客户端工程文档，后续应区分业务技能使用者与客户端开发任务的入口。

建议的最小改进为交接连接文件绝对路径（不传 token）或在技能中提供确定的发现规则，再核验实例与目标 run；连接基础信息不等于业务解题提示。本轮只检查、记录，没有向新任务发送纠正提示、修改技能、重启应用或接管其业务实现。

## 京东主流程封存录制检查（2026-09-23）

按用户要求只读检查 `efc0c4e5-e9b0-470a-8f0b-0ec5636f1c4f`，未开始业务 agent 编写。全局 17,848 条保存记录编号连续，44 份源 JSONL、索引、引用及封存清单 743 个文件的 hash 核验通过；14 个 checkpoint 的截图/DOM 均 complete、consistent。但 68 个 gap 中明确包含共 **5,939 个采集任务丢弃**，因此保存完整不等于无缺口采集。

登录、个人信息、实名认证、地址、普通订单筛选/翻页、空回收站和单笔详情具备线索，足以开始主流程初版编写；末页/历史年份、非空回收站、详情变体和身份字段语义仍待补充。新 profile 在同一 Forge 实例完成本次主线；已记录响应未见 403，但不外推为无遗漏网络成功。范围、证据 ID、字段空值/遮罩和后续最小补录见 [存档评估](recording-review-efc0c4e5.md)。

## 再次异常后的启动方式核对（2026-09-23）

用户再次反馈异常，要求核对当前启动方式。本轮仅查询进程父链、客户端 health/state 及已知 run 的 manifest 元数据，没有导航、刷新、点击或读取 Cookie；本次页面异常为用户观察，未重新核验截图或 HTTP 403。

当前客户端主进程为 **PID 35448**，北京时间 **15:16:57** 启动。Windows 进程父链明确为 `npm-cli.js run start` → `electron-forge.js start` → `electron-forge-start.js` → 项目 `node_modules/electron/dist/electron.exe .`，因此当前是 **`npm run start` 的 Forge 开发模式**。HTTP health 的 processId 与此一致，连接文件和当前 run 位于 `%APPDATA%/BrowserEvidenceStudio-dev`。

当前 run `0c8002d1-2f3e-450b-a68c-f0cc104bec18` 于北京时间 **15:18:02** 创建，沿用项目 `0b86d029-b4e0-4e8e-8951-3c3314dedfce`、profile `1a88eaa6-2ebf-452e-95b1-bea37c287413`。该项目/profile 与此前异常的 `dcab5b41-dae4-4cb0-a126-f84f49c4816b`、`c3307a02-6522-4eca-9d45-05fcc7139602`、`4a5799a0-d01f-4811-bbed-37d03acb6a15` 一致。新建 run 会复用同项目/profile 的持久 session，不会自动生成全新登录环境。当前 manifest 已记录 **chrome-compatible-v1 / Chrome 152 缩减 UA / AutomationControlled disabled-at-startup**，兼容策略已启用。

此前成功的普通录制对照由 `npm run browser:baseline -- --recording` 启动，使用 `output/browser-recording-1790146574793-28576/data` 和另一个全新 profile `aad09e61-f05b-4a47-bad6-9744d07deb17`。代码对照确认两种方式运行同一 app/Studio、业务 WebContentsView、持久分区及 CDP/Puppeteer/rrweb；独立入口主要改变数据根、进程环境和宿主 UI 加载方式（构建文件而非 Vite 开发服务）。因此当前观察是回到原开发环境并复用旧 profile 后再次报告异常，尚不能证明 Forge 或旧 profile 是唯一原因。下一步有效对照仍是在同一个开发客户端使用新命名 profile，再与旧 profile 比较。

当前 capture=degraded，磁盘 manifest 原因为 `Capture queue reached its bounded budget`；与此前成功对照同样存在的采集问题分开记录。本轮没有修改代码、重跑测试、重启客户端或变更控制权。

## 全新 profile 的普通录制：京东访问确认（2026-09-23）

用户在上一节对照客户端中完成登录，反馈可查看订单并交出控制。通过该独立实例的 HTTP API 核对 PID **17540**、run `c797689d-8a86-4f46-b812-75ee472ebd94`、初始 controller=agent / leaseEpoch=2 / execution=ready。首页 page `b0758e17-6ad7-4c08-b2c1-71c2e37d3206` generation=2，当前订单 page `4b21d35c-d8ec-48a4-ab2c-a6503d729d11` generation=0；版本和 `chrome-compatible-v1` 与本轮兼容配置一致。全程未导航、刷新或点击订单操作。

两页 HTTP snapshot 的前 80 个语义元素不足以覆盖订单正文，不能因返回 outputTruncated=false 就推断完整页面已检查。随后对当前订单页保存 checkpoint **`cp-000000007518`**，采集时间 **2026-09-23T07:03:57.985Z–07:03:58.058Z**，结果为 **complete / consistent**：截图 `art-000000007515`（198,427 字节）和 DOM `art-000000007517`（154,204 字节）均完整。实际查看已保存截图，确认订单中心、列表、金额和订单详情入口正常呈现，当前视口未出现先前异常浮层。未在文档中复制订单号、收件信息或账号内容；原件仍在 Git 忽略的运行目录。

网络检查固定 **sequence 0–7518**，只投影 pageId、navigationGeneration 和状态码，有界续读完成。共 **841 条已记录的 network-response：828 个 HTTP 200、13 个 304、没有观察到 403**。首页 generation=2 为 261 个 200 和 6 个 304，订单页为 98 个 200。两页各有 capture-ready，且均有 rrweb-full-snapshot，说明普通采集确实运行；不是仅把 UI 标成录制。统计只覆盖已采到的响应，不承诺丢弃或接入前请求也完整。诊断摘要保存在 `output/browser-recording-1790146574793-28576/inspection.json` 和 `network-inspection.json`。

采集健康仍为 **degraded**，与业务页面可用分开判定：

- 固定区间有 5 条 gap：2 条 request-body-read-failed，以及弹窗的 response/completion-without-observed-request 和 popup-before-capture-ready。这些 gap 并不直接设置 degraded；请求正文副本读取失败也不等于请求发送失败。
- 公开 GET run 返回的 captureHealthReason 缺失。只读代码确认该路由取 `studio.runs` 初始缓存，而 `EvidenceStore.updateManifest()` 替换了 store.manifest 对象，缓存未同步；summary/active state 也未暴露原因。这是独立的 API 元数据可见性缺口，本轮未修改代码。
- 在已知 run 的磁盘 manifest 中仅读取健康元数据，确认 `captureHealthReason` 为 **`Capture queue reached its bounded budget`**。该标记由队列的条数或估算字节上限触发，首次置位后不会自动恢复；现有字段不足以分辨是哪项预算先触发或给出累计丢弃数。不能宣称本段录制完整，也不能把队列触顶当成旧京东 403 的已证实原因。

结论：**当前 Electron + 正常 CDP/Puppeteer/rrweb 采集，在新工作区和新 profile 的这次会话中可正常登录、展示首页和订单。** 与旧环境失败、无采集新环境成功对照后，旧 profile/会话及当时运行状态更值得优先排查；不能断言旧 profile 已损坏或具体哪项站点存储导致拒绝，也没有依据据此停用 rrweb 或立即迁移浏览器。新旧实验还改变了进程、登录会话与时间，下一步在默认客户端使用新命名 profile 复验，不删除或复制旧 profile；采集预算和健康字段另行修复。

检查收尾时控制代际已被更新，最初按 leaseEpoch=2 的交回操作在本地核验阶段停止，未发写请求。重新核对同一 run、订单页、agent / ready / leaseEpoch=5 后，仅交回 human，确认 **leaseEpoch=6**。保留页面、登录状态和正在录制的 run，未封存或关闭。本轮为实时核验与文档维护，没有执行代码回归或修改运行实现。

## 独立无采集 Electron 对照（2026-09-23）

用户授权执行前述最小对照。新增 `npm.cmd run browser:baseline`，在单独的构建输出和全新 userData/sessionData 中启动 WebContentsView；共享 `chrome-compatible-v1`、原生安全和权限策略，但不初始化 Studio、调试端口、Puppeteer、rrweb、业务 preload 或 agent API。未覆盖 Forge 主产物，也未接管原客户端或旧原型的页面。

本批 Node **24.21.0** / npm **11.19.0**，Electron **44.4.3** / Chromium **152.0.7977.130**，依赖和锁文件未变。`node --check scripts/browser-baseline.mjs`、`npm.cmd run typecheck` 及 `git diff --check` 通过；首次类型检查发现 WebContents 没有公开 `close` 事件，已去掉该监听，使用 `destroyed` 清理宿主并覆盖 guest 主动关闭场景。

`npm.cmd run browser:baseline -- --verify` 首次在执行沙箱中失败：GPU 子进程多次以 **-1073741515** 退出，合成主页面 `ERR_FAILED (-2)`；失败报告保留在 `output/browser-baseline-1790145914347-46808/verification.json`。未更改 GPU/安全参数，在正常桌面环境用相同命令重跑通过，报告为 `output/browser-baseline-1790145960606-21540/verification.json`，Electron PID **34456**，进程正常退出码 **0**。

通过范围：

- 页面自身通过 loopback HTTP 上报首次主文档、同源 iframe、原生弹窗、主文档刷新和 iframe 刷新共 **5 个上下文**；测试不使用 CDP、evaluate 或 executeJavaScript。合成服务器限制来源、随机路径、请求数、正文预算和等待期限。
- 初始导航/早期脚本/fetch 的 UA 一致、webdriver=false、getter 保持原生、页面无 Node 能力；弹窗保留 opener，共享该独立 session 内的合成 cookie/localStorage。首次导航仍没有 UA-CH，fetch 携带 Chromium 152 原生提示，与前次有采集基线观察一致。
- 两个业务视图保持 sandbox/contextIsolation/webSecurity，nodeIntegration=false，无 preload，debugger 未 attached。启动没有 remote-debugging-port/pipe，也未生成 DevToolsActivePort。构建模块清单只有 baseline、environment 和合成验证模块，无 Studio/采集/自动化库；主世界 recorder 属性检查仅是补充，不能单凭它证明不存在隔离世界代码。
- 从 popup WebContents 发起关闭后，其宿主销毁且 opener 保留；随后关闭主宿主，两个业务 WebContents 均销毁。新 profile/sessionData 位于本次独立目录。

随后第一次用 `npm.cmd run browser:baseline` 启动真实对照，输出 `output/browser-baseline-1790145989190-43940`，Electron PID **10224**。`ready.json` 确认无采集、human 控制和独立目录；`initial-load.json` 于 **2026-09-23T06:46:38.018Z** 记录初始 loadURL 完成。只读进程检查确认没有调试开关，NetworkService PID **35536** 当时有 **42 条 Established** 连接到 `127.0.0.1:7897`；这仍不证明每个京东请求的最终出口。

用户反馈看不到窗口。该进程与桌面同属 Session 1，但 MainWindowHandle=0，Computer Use 也未列出该窗口，故不能将前述 ready/loaded 当作可操作交付。定位到启动器错误使用 `windowsHide: true`；改为交互浏览器的 `windowsHide: false`，核验进程路径与本次输出参数后只关闭 PID 10224，再次启动。新输出为 `output/browser-baseline-1790146250134-40572`，Electron PID **38996**，初始页面于 **2026-09-23T06:50:53.428Z** 加载完成。Computer Use 随后唯一定位到标题“Electron 无采集对照 · 京东…”的原生窗口并成功置前，未点击网页或操作登录。此修复后重新进行了独立构建及实际窗口显示检查，未在用户登录期间再打开合成窗口干扰操作。

窗口可见后，用户明确反馈 **“首页和订单均正常”**。这是本次全新 profile、无调试/采集入口的人工验收观察；没有读取真实页面正文或自行判定接口全部通过。它证明该 Electron 组合在此条件下可以完成用户检查的登录后访问，不能笼统认定 Electron 必然不兼容京东。

后续新增 `npm.cmd run browser:baseline -- --recording`，复用现有三份 Vite 配置独立构建普通客户端，不覆盖 `.vite`，创建全新数据目录。实际输出 `output/browser-recording-1790146574793-28576`，Electron PID **17540**；main/preload/renderer 构建完成，生命周期已到 ui-ready，版本为相同 Electron/Chromium、Puppeteer **25.11.0**、rrweb **2.1.6**。构建有既有 use-client、chunk 大小和 sourcemap 警告，未阻止启动；`node --check` 和 `git diff --check` 通过。

依据项目技能，通过该新实例的 HTTP health/capabilities/state 确认空工作区后，创建项目 `ac3f112c-5bf4-4295-ac73-fcca02f51ca8`（JD fresh-profile recording comparison）、全新 profile `aad09e61-f05b-4a47-bad6-9744d07deb17`、run `c797689d-8a86-4f46-b812-75ee472ebd94` 并打开京东。返回 human / ready / leaseEpoch=1，未取得 agent 控制。初始 summary 已有采集事件和原件，但 active capture 标记 **degraded**，有界 gaps 当时为空，具体采集缺口尚未定位；不得宣称录制完整。

定位正常录制窗口时，Computer Use 报告用户按物理 Escape 停止操作，已立即停止后续桌面输入。该普通录制对照的人工登录/首页/订单结果仍未知；无采集成功窗口保持用户控制。接续只读此新 run 的摘要/健康，真实页面写操作仍须遵守 human 控制边界。

本批只新增诊断入口，没有重跑完整 19 进程回归、长测或生成新发行包。新 profile 与移除调试/采集同时变化；即使人工复测正常，也必须与新 profile 的普通录制模式再比较，不能直接将 rrweb/CDP 判为根因。真实 profile 只保存在 Git 忽略的本地输出中。

## 京东兼容调整后的受控实测（2026-09-23）

用户反馈新版仍异常，在客户端点击“交由 agent 控制”并授权测试。依据项目内 `skills/browser-evidence-studio/SKILL.md` 和 HTTP 协议，从原开发客户端连接文件读取凭据，仅在进程内使用；没有访问内部 CDP、注入任意脚本、复制 profile 或调整系统网络。实际客户端 PID **37360**，run `4a5799a0-d01f-4811-bbed-37d03acb6a15`，页面 `27b7c086-8454-4ee8-a3c2-ead5cd1c238f`。初始 controller=agent、leaseEpoch=2、generation=5、execution=ready；manifest 已记录 `chrome-compatible-v1`，实际请求 UA 也已是缩减 Chrome 格式，排除“仍在运行旧策略”这一解释。

先读取 summary/gaps 和有限 snapshot。snapshot 中保留登录用户区域，但其前 80 个语义元素的范围没有覆盖异常浮层；不能据此判断页面正常。保存 checkpoint `cp-000000006205`，截图 `art-000000006203` 明确为“当前页面异常 / 请刷新或切换账户试试”。截至 sequence **6264** 的有界索引读取包含 **70 次 HTTP 403**；首页核心 GET 与 OPTIONS 200 分开统计，不能将预检成功算作业务成功。初始 capture=degraded，已见请求正文读取失败 gap；本轮不宣称整个录制无缺失。

北京时间 **14:11:42.879** 经受控 action 对同一 `https://www.jd.com/` 执行一次 navigate，成功后的 generation=6；没有清缓存、切换账号或循环刷新。等待约 6 秒后保存 checkpoint `cp-000000007484`，截图 `art-000000007482` 与前一截图 SHA-256 相同，两份 checkpoint 都是 complete/consistent。读取固定区间 **6318–8363**：响应 **197 次 200、45 次 304、25 次 403**；核心 `qryCompositeMaterials`、`pchome_horizontalnav`、`pc_home_background`、`pchome_firstScreenSoa`、`pctradesoa_getStation`、`pc_home_feed` 的 GET 仍失败。该范围包含页面自身重试，只有一次 agent 导航。

代表响应 `evt-000000006518` 与请求 `evt-000000006908` 按 requestKey 对齐：实际 UA 为 `Chrome/152.0.0.0` 格式，无 Electron/应用标记；请求携带原生 Chromium 152 低熵 UA-CH。响应为 **HTTP/2 403、TLS 1.3、securityState=secure、content-length=0**。另一个 `pc_home_feed` 响应 `evt-000000007023` 的正文事件 `evt-000000007139` 引用 `art-000000007026`，有界回读确认 **captureStatus=empty、0 字节、完整空串 SHA-256**，不是读取失败。部分其他请求后续为 ERR_ABORTED，其正文状态不能据该样本外推。

与用户控制台日志分开核对：全 run 截至本轮网络失败读取，共 **39 条**（36 ERR_ABORTED、1 ERR_CONNECTION_CLOSED、2 ERR_BLOCKED_BY_ORB）。唯一连接关闭 `evt-000000005075`，北京时间 **14:06:09.268**，关联请求 `evt-000000004755` 的 `GET https://sso.jingbantong.com/sign`；无法把控制台所有握手日志都映射为这一个事件。首页已收到 HTTPS 403 的请求不是同一次握手失败。Chromium [错误枚举](https://chromium.googlesource.com/chromium/src/+/main/net/base/net_error_list.h) 中 -105 为 NAME_NOT_RESOLVED，-100 为 CONNECTION_CLOSED；STUN 域名解析失败不等于京东 API 域名解析失败。Forge/Vite 的 `inlineDynamicImports` 警告来自插件默认内联参数和 preload 的 `codeSplitting:false` 重复，构建和应用启动已成功，不是京东 HTTP 403 的证据。

实际响应连接地址为 **127.0.0.1:7897**；在与客户端同一实际用户上下文只读核对，系统 ProxyEnable=1、ProxyServer=127.0.0.1:7897，监听程序为 **verge-mihomo**。沙箱进程的 HKCU 曾显示不同设置，未将其当作宿主配置。没有修改代理；普通 Chrome/参考内置浏览器的实际出口和代理规则尚未对照，不能直接认定代理导致拒绝。

结论：第一轮 UA/AutomationControlled 调整确已应用，但未解决真实京东首页兼容性；用户区域存在与核心接口被拒同时发生，不能判断账号被封禁。后续有效对照应优先明确各浏览器实际网络路径，并区分录制器存在与否；仅暂停采集仍保留连接/注入，不能作为完全无录制器对照。本轮只测试和记录，没有修改运行中的产品源码、系统代理或证书策略。结束时通过 HTTP control 成功交还 human，leaseEpoch=3；保留正在录制的 run 和两份诊断 checkpoint，没有封存或退出用户客户端。

## 浏览器兼容策略与原生环境对照（2026-09-23）

用户要求先让客户端环境尽量靠近 Chrome，并补充 ChatGPT 内置浏览器可正常登录、访问京东的截图。该截图支持“内嵌浏览器不必然异常”，不能提供其底层完整配置；参考浏览器的只读接口未暴露 navigator，未取得可用于逐字段复制的环境数据。本轮未自动操作京东登录或复制账号/profile。

新增 `src/main/browser/environment.ts`，在创建 session/WebContents 前使用 Electron 原生 `app.userAgentFallback` 配置实际 Chromium 主版本的缩减桌面 UA，并在启动时禁用 Blink `AutomationControlled`。实测 UA 为 `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36`。保持动态 loopback CDP、普通 Puppeteer、原生 getter、语言/UAData、profile 分区和安全隔离；不增加请求头改写或页面属性补丁。新 run 的 `browserEnvironment` 保存配置快照，包含 `clientHintsPolicy`，该字段描述策略，不表示 HTTP 各类 Client Hints 均受支持。

实际环境为 Node **24.21.0** / npm **11.19.0** / Electron **44.4.3** / Chromium **152.0.7977.130** / Puppeteer **25.11.0**。日志目录 `output/chrome-compat-20260923`；`npm.cmd run typecheck`、`npm.cmd test` **107/107** 和 `npm.cmd run build` 通过；最终类型检查与构建日志为 `typecheck-final.log`、`build-final.log`。

首轮合成桌面回归 `output/desktop-1790139265908`（PID **35056**）在“导航请求应带低熵 Client Hints”断言失败。页面 UA、原生 getter、webdriver=false、DOM 低/高熵 UAData 和安全隔离已符合预期，fetch 请求也有原生低熵提示；只有导航头缺失。该失败报告保留，未将其覆盖为通过。

随后以同一 Electron、`remote-debugging-port=0`、相同安全参数、独立合成 profile 启动两个原生 WebContentsView 进程，对比未设置 UA 的基线（PID **2224**）与兼容配置（PID **2764**）。仅访问 loopback，两次连续导航均不携带低熵 UA-CH；fetch 低熵头和 JS 高熵信息完全一致，fetch 未随 `Accept-CH` 增加高熵头；`navigator.webdriver` 由 true 变为 false。报告为 `native-environment-baseline.json`、`native-environment-compatible.json`，可丢弃诊断脚本为同目录 `native-environment-probe.mjs`，两个进程均正常退出。由此确认导航提示缺失是该 Electron 基线行为，不是本次 UA 覆盖造成的退化。

源码佐证：[Electron 44.4.3 BrowserContext](https://github.com/electron/electron/blob/v44.4.3/shell/browser/electron_browser_context.cc#L634-L637) 的 `GetClientHintsControllerDelegate()` 返回 nullptr；[WebContents UA 设置](https://github.com/electron/electron/blob/v44.4.3/shell/browser/api/electron_api_web_contents.cc#L3136-L3142) 已提供原生 metadata。依据独立对照结果，回归断言改为强校验导航/请求/DOM UA 一致、fetch 低熵及 JS 高熵提示保留，并显式登记导航头缺失限制。未通过全局补造请求头来声称已等同 Chrome；升级 Electron 时须重新核验此边界。

兼容专项在 `output/desktop-1790139655977/browser-environment-result.json` 中通过，主进程 PID **42872**。分别核验首个主文档、同源 iframe、普通 Puppeteer 刷新和原生 `window.open` 弹窗的首个请求，HTTP/DOM UA 一致，页面首段脚本读到 webdriver=false；getter 无实例补丁，Node 全局不可见，sandbox/contextIsolation/webSecurity 均为 true，nodeIntegration=false；原生 fetch 低熵和 JS 高熵提示保留，采集仍处于 recording。独立读回该 run 的 `manifest.json`，环境配置与报告一致。尚未单独验证 worker、跨域 iframe、HTTPS 提示协商或第三方网站的全部环境特征。

最终临时设置现有 `BES_SKIP_UI=1` 执行 `node test/desktop/launch.js`，退出码 **0**，`output/desktop-1790139655977/desktop-summary.json` 的 **19 进程矩阵通过**，日志 `desktop-final.log`。主阶段 PID **42872**、profile 重启 PID **3608**；普通 Puppeteer 操作/脚本、控制交接、采集/checkpoint、HTTP、五种强杀边界的两次重开和两个退出场景通过。该命令跳过 UI 专项且没有运行长测；导航 Client Hints 限制仍明确保留在兼容专项报告中。

本轮仅重新构建开发客户端，没有重新打包 EXE/ZIP；先前产物不包含该策略。完全退出旧开发客户端后运行 `npm.cmd start`，继续选择原项目/profile 即可进行人工京东对照。真实京东接口是否恢复仍未验证，30 分钟长测和 UI 拖动的历史失败也没有被本次兼容专项覆盖。

## 京东人工录制的只读诊断（2026-09-23）

用户提供两段已封存的本地录制 `dcab5b41-dae4-4cb0-a126-f84f49c4816b`、`c3307a02-6522-4eca-9d45-05fcc7139602`，并反馈同机、同网络的常用 Chrome 正常，只有客户端异常。这是用户已有对照观察，未由 agent 重新登录验证。本批仅用 EvidenceReader 摘要/索引定位后读取有界证据及 checkpoint，未操作网站、重试登录、修改浏览器配置或运行测试。原件保留在本机开发数据目录，本节只登记脱敏诊断和引用，不复制真实录制、账号标识或登录数据到仓库。

- 两段 run 均记录 Electron **44.4.3**、Chromium **152.0.7977.130**、Puppeteer **25.11.0**，来自 `BrowserEvidenceStudio-dev`。第一段的实际请求 User-Agent 包含 `BrowserEvidenceStudio/0.1.0` 与 `Electron/44.4.3`，UA-CH 含 `Chromium/152`；这是已观察到的环境差异，不单独证明拒绝原因。
- 第一段扫码检查正文 `art-000000005916` 在北京时间 **11:53:12.950** 返回业务 `code=200`；`cp-000000010293` 的截图显示京东首页已出现登录用户区域。说明登录流程至少曾进入已登录界面，不能将后续异常直接等同于扫码始终未成功。
- 第二段 `cp-000000006951`（北京时间 **11:59:30**；截图 `art-000000006949`、DOM `art-000000006950`）明确显示“当前页面异常 / 请刷新或切换账户试试”。对应 DOM 使用 `jd-main-risk-fallback` / `jd-main-risk-title` 类名；页面并未明确宣布账号被封禁。
- 第二段首页接口实际返回 HTTP **403**，包括 `qryCompositeMaterials`、`pchome_horizontalnav`、`pc_home_background`、`pc_home_feed`、`pchome_firstScreenSoa` 等。首个已定位 403 为 `evt-000000000284`，北京时间 **11:57:59.896**，早于本次跳转登录页（11:58:05.489）；登录后及刷新后也再次出现。因此问题不应限定为登录完成瞬间。
- 第二段已记录响应中共有 **64 次 403**（另有 715 次 200、78 次 304）；部分同名接口的 200 来自 OPTIONS 预检，不能算 GET 业务成功。`pchome_horizontalnav` 的代表响应 `evt-000000001215` / `evt-000000003621` / `evt-000000005628`，关联正文 `art-000000001232` / `art-000000003641` / `art-000000005632`：均有 `content-length: 0`，按 ID 核验为 `empty`、0 字节及正确空内容 hash，而非采集读取失败。正文没有业务错误码或具体拒绝原因。事件为 host-received 时间，异步请求正文落盘可能改变事件序号先后，不能用序号推导精确网络时序。
- 首页脚本 `jd_home/0.0.190/static/js/index.chunk.js` 在 `evt-000000001225`、`evt-000000003623`、`evt-000000005627` 报 `AxiosError: Request failed with status code 403`；随后还有 `Timeout and no data return`。403 与风险兜底页面支持“客户端环境下首页请求被限制”的判断，但仅凭时间相关和 DOM 类名尚不能确定具体风控规则或唯一触发因素。

采集限制单独记录：第二段有 9 条 gap，其中 `evt-000000006954` 于北京时间 **11:59:32.581** 记录背压丢弃计数 **1,485**，另有 1 条请求正文读取失败及 7 条停止时在途。上述具体 GET 403 的正文已单独核验，但不能将全部录制宣称完整；也没有证据证明采集背压导致京东拒绝请求。

录制时的源码存在独立持久 profile（`studio.ts` 的 `session.fromPartition`）、始终建立的观察 CDP/Puppeteer 连接、`remote-debugging-port=0` 以及全部拒绝的站点权限处理；没有 UA 覆盖、请求改写或代理设置。UA、自动化相关特征、profile/站点存储和录制行为都属于待拆分的环境差异，不能把所有因素归为 UA。尚未实测这两段页面的 `navigator.webdriver`，也未证明站点曾请求被拒绝的权限。暂停录制保留观察连接/注入，不能充当无录制器对照。

诊断判断：结合用户的普通 Chrome 正常对照，客户端环境或其独立会话更值得优先排查；账号本身被封禁没有证据。该只读诊断阶段未实施修复；用户随后授权的浏览器兼容调整另行记录，不能将真实京东兼容性标为通过。

## 本地重新打包与长测推进（2026-09-23）

用户说明本地尚未重新编译打包，并要求先打包再推进长测。本批使用 Node **24.21.0** / npm **11.19.0**，没有升级依赖；锁文件 SHA-256 为 `aaeca20cd2ca57f8d6bbac8c9e67a03c35bbfacc8d49b5acfe6d39de445b2c9c`。日志汇总目录为 `output/package-soak-20260923`。

- 初始源码 `npm.cmd run typecheck` 与 `npm.cmd test` 通过，**102/102，0 失败、0 跳过**；日志 `typecheck-initial.log`、`unit-initial.log`。
- 首次 `npm.cmd run make` 完成 Vite 编译，但写入 `%LOCALAPPDATA%/electron/Cache` 被沙箱以 EPERM 拒绝；`make-initial.log` 保留失败。经批准在沙箱外重跑同一命令成功，生成 Windows 应用目录和 ZIP，日志 `make-elevated.log`。没有更改系统防火墙或依赖版本。
- 对新包执行 `node test/desktop/launch.js '--executable=out/Browser Evidence Studio-win32-x64/BrowserEvidenceStudio.exe'`，**19 进程矩阵通过**。报告 `output/desktop-1790127375834/desktop-summary.json`，主阶段 PID **24536**、profile 重启 PID **28176**，五种强杀边界的两次重开和两个退出场景均通过。
- 初始包 `app.asar` SHA-256 为 `7d13f64dd6907581e9e2d8f80c6bfd9b1d51ed518ebe1508ab04395731113de1`；ZIP 为 **173,852,328 字节**，SHA-256 `f1a0c2276bd340916685aa4e9a784d1a361b343aed230ce35fe0ebe2c5432ec0`，元数据保存于 `package-initial.json`。这是长测增强前的产物，后续测试代码变化需要重新构建。

本批长测负载与阈值已在 implementation-plan.md 预先登记。增强内容包括唯一动作/请求序列、浏览器确认正文与落盘 hash 比较、HTTP checkpoint 持久完成计时、固定预算查询、进程内存采样、独立原件 hash 与索引重建，以及第二进程对同一长 run 的显式核验。采集与产品协议没有变更；main 的调整仅位于桌面测试分支。`npm.cmd run typecheck`、`npm.cmd test` **107/107** 通过，包含新增分页/篡改/缺失原件测试，日志 `typecheck-final.log`、`unit-enhanced.log`。

`npm.cmd run test:soak -- --soak=1` 完成 **60 次点击、61 个响应、1 个 checkpoint**，无跳过调度槽；checkpoint 完成 **110.33 ms**、摘要 P95 **34.34 ms**、HTTP 提交 **7.47 ms**。这里 checkpoint 与提交各只有一个样本，仅用于机制预检。报告 `output/desktop-1790127902654/desktop-summary.json` 的 19 进程矩阵通过；主进程 **26656**，新进程 **29048** 复核 **69 个文件 / 5,910,471 字节**和索引，重建 **532.73 ms**。预检构建之后补强了 response/body 事件 URL 与同 requestKey 请求 URL 的一致性断言，最终包包含该断言，类型检查通过。

最终 `npm.cmd run make` 成功，日志 `make-final.log`。`app.asar` 为 **107,377,915 字节**，SHA-256 `24730d51417ad8dab335b2a30f397b608d20a75146f353abc26e3bbba6d1093d`；ZIP 为 **173,873,306 字节**，SHA-256 `fcb89b0c10b1108f447311cf87fd592db3874e73e138a20cd3473667dd36302d`。`package-final.json` 和 `source-final.json` 记录包与源码摘要；已从 ASAR 核对响应身份断言、耐久计时及内存检查确实存在。全部诊断结束后复核 **98 个源码/配置文件摘要，0 差异**，ASAR/ZIP 摘要也仍一致；后续只更新了文档。

对最终包执行 `node test/desktop/launch.js '--executable=out/Browser Evidence Studio-win32-x64/BrowserEvidenceStudio.exe' --soak=30` 的前两次尝试均在 UI 拖动断言失败，长测尚未开始：`output/desktop-1790128231817`（PID **3792**）、`output/desktop-1790128259261`（PID **19932**）。两次 pointerdown 后都插入了 `buttons=0` 的额外 pointermove，分栏未移动；与此前记录的现象相同，来源未确认。本轮没有修改或放宽拖动断言，两次保留为失败。

随后以同一最终包、同一命令，临时设置现有 `BES_SKIP_UI=1` 执行长测专项，跳过主阶段 UI 专项。报告目录为 `output/desktop-1790128308349`，日志 `soak-30min-focused.log`；主进程 PID **28776**，runId `f8782c11-11d2-4ba4-8e0a-42472ec9f8a2`。本轮达到 30 分钟且没有提前退出，但因固定负载节奏不达标，**整体失败、退出码 1**。启动器按现有断言停止，因此自动 profile/长 run 重开、强杀矩阵和退出专项均未运行；不能把前述短矩阵的通过外推到本轮。

| 核验项 | 本轮实测与判定 |
| --- | --- |
| 持续负载 | 最后负载内存样本为 **1,801,115 ms**；完成 **1,799 / 1,800** 轮，漏 **1** 个调度槽，**363** 轮处理超过 1 秒，单轮最大 **1,564.57 ms**。严格节奏判定失败。最终 `elapsedMs=1,834,113` 包含尾部核验，不能作为纯负载时长。 |
| 点击与网络 | **1,799** 次已确认点击、**1,830** 个唯一请求/响应正文全部匹配身份、次数、字节数和 SHA-256；正文合计 **150,405,120 字节**。其中有 31 次 1 MiB 请求：首轮保存一次，末轮跨过 30 分钟边界又触发一次。gap **0**；仅对这些受核对集合成立，不证明每个 DOM tick 都被 rrweb 收录。 |
| checkpoint 完成 | **31** 个，HTTP 提交到 succeeded job 的 P95 **260.36 ms**，小于 2 s；包含耐久完成与最多 50 ms 查询轮询等待。100 ms 界面可见反馈没有测量。 |
| HTTP 与摘要 | job 提交 **31** 个样本，P95 **9.73 ms**；运行期间摘要 **182** 个样本，P95 **26.72 ms**。分别低于本次 300/500 ms 阈值；摘要是不同历史规模的混合样本，不证明“已积累完整 30 分钟历史”的重复查询 P95。 |
| 有界字段回读 | 初期/末期读取同一正文 `tailMarker`，预算均为 **1,024 字节**，实际均 **336 字节**，耗时 **12.66 / 17.80 ms**，值一致、无截断。 |
| 原件与索引 | **1,919** 个封存文件，**178,146,522 字节**；事件 **10,991**、artifact **3,724**、checkpoint **31**、raw **28,968**，lastSequence **43,714**。本进程独立 hash 与索引重建通过，尾部核验共 **32,947.48 ms**。 |
| 内存 | **182** 个样本；主进程 RSS 峰值 **246.23 MiB**，页面私有内存 **52.65 → 488.61 MiB**，未触及 1 GiB / 512 MiB 保护上限。去掉前 5 分钟后，主进程 RSS 斜率 **2.30 MiB/min**，页面私有内存 **13.30 MiB/min**；尚未证明增长受控或无泄漏。 |

内存窗口（中位数，MiB）为：0–5 / 5–10 / 10–20 / 20–30 分钟，页面私有内存 **92.56 / 180.54 / 301.02 / 418.17**；主进程 RSS **170.18 / 184.15 / 199.25 / 227.37**。页面 JS heap 在约 3.7–7.2 MiB 间波动，没有同量级增长；主进程含夹具服务和测试逻辑，不能把其数值直接当纯产品开销。最后 30–60 分钟统计桶只有边界附近 2 个样本，不代表又运行了 30 分钟。

只读分析将漏槽定位到第 1,080 轮（约 18 分钟）：command 到 rrweb 原始 click timestamp 等待约 **944 ms**，click 后约 **30 ms** 已保存 action；该轮的大正文/checkpoint 使下一轮跨过计划槽位。各 5 分钟窗口前 1,280 轮 command→action P95 约 **949–968 ms**。Puppeteer 点击前的可见性检查/页面调度是待验证候选，当前缺少各阶段计时及焦点、visibility、遮挡记录，不能确认因果或归因用户操作。采集 backlog、页面私有内存增长的根因也没有确认；多个 CDP Network 会话的缓冲值得单独对照验证，尚未修改其行为。

原 `soak-result.json` 与 `desktop-summary.json` 保留失败。随后独立诊断启动同一 EXE，设置 `BES_TEST=1`、`BES_TEST_PHASE=profile-restart`、`BES_DATA` 为上述目录，且不传 `BES_EXPECT_SOAK`：新 Electron PID **6904** 的 profile 持久化/隔离检查通过并正常退出。再由新 Node PID **4140**（`node --import tsx --input-type=module`）执行 `verifySoakEvidenceSnapshot`，将长 run 与第一进程保存的 snapshot 比较；**1,919 个文件 / 178,146,522 字节 / 31 个 checkpoint** 全部通过，核验 **15,556.35 ms**，其中重建 **11,885.55 ms**。结果保存在同目录 `soak-diagnostic-reopen.json`，日志 `output/package-soak-20260923/soak-diagnostic-reopen.log`。这是“Electron 重启后由新 Node 进程独立复核长档案”的诊断，不是原自动第二阶段通过；原自动阶段仍为 `not-run`。

本次明确遗留：严格每秒负载未达标；页面私有内存持续上升；最终包 UI 拖动两次失败；完整 30 分钟存量摘要 P95、100 ms 可见反馈和所有 rrweb 变更完整性尚未证明。下一轮先补点击分段计时、独立的负载结束时间，以及失败后仍可开展证据重开诊断的报告结构，再按实证定位瓶颈，不能降低原有阈值。启动器精简诊断仍读取旧 `saved.cycles` 字段，当前轮数以 schema 2 的 `load.completedCycles` 为准；本轮产物冻结后没有改写代码。

## 进度核查与本地材料状态（2026-09-23）

按进度总结请求，在 `main` / `7d011c8` 上读取设计、架构、实施计划、进度记录及现有源码；开始核查时工作树干净。`node --version` / `npm --version` 实际为 **24.21.0 / 11.19.0**。本轮没有运行类型检查、测试、构建或桌面应用，没有重新验收历史通过结果。

- `Get-ChildItem output` 当前只列出 `desktop-1790079502939`、`desktop-1790079600870`。已读取这两份 `desktop-summary.json`，均为 `passed: true`，仅对应下方主目录迁移后的历史两进程回归。
- 下节引用的 `output/desktop-1790105788982/desktop-summary.json` 及 `output/alias-validation-1790104668534` 不在当前目录，前端批报告目录也不在。最新 **102/102**、**19 进程**和打包主阶段通过保留为当时的文档记录，本轮无法从这些原始报告独立复核；未推断文件缺失原因，也不据此推翻历史记录。
- `Get-FileHash -Algorithm SHA256` 核对现存 `out/Browser Evidence Studio-win32-x64/resources/app.asar` 为 `48c874871706afb770bec0beb9b0dd0320def477bcda3d14bcc423847e5a7daf`，不同于下节最新包的 `7a6b1381dd3cf6c1f0ccd0175961f9e041b771b1ccc529995de5d086ee637639`。
- 现存 `out/make/zip/win32/x64/Browser Evidence Studio-win32-x64-0.1.0.zip` 为 **167,341,123 字节**，SHA-256 `ccde7da6f66467e4dd44820c69178be079f24a685f43830246b24b94542fb3fa`，与下方 `f8e6eb8` 历史 ZIP 完全一致。现存包不能作为当前源码交付物，发行前需重新建立源码、产物与报告的对应。
- 静态核对长历史边界：`Studio.state()` 返回全部 run，前 100 条限制实际位于 dispatch 的 `runs` 列表接口；已修正 progress 的旧表述。checkpoint/gap 的 UI 续页、回放定位与示范基线持久关联仍未实现。

本轮仅同步说明文档，没有修改功能或生成新的通过结论。

## 统一源码别名（2026-09-23）

收到前端完成交接后，将根 paths 统一为 `@/* -> ./src/*`，三份 Vite 配置启用原生 `resolve.tsconfigPaths: true`，shadcn 五个 aliases 使用 `@/renderer/...`。源码/测试共 55 文件、125 处导入字面量改变，另外调整 5 份配置；独立复核确认每处仍指向原文件，其余源码逻辑、运行时路径及前端改动保持原样。package.json 和锁文件字节未变，后者 SHA-256 仍为 `aaeca20cd2ca57f8d6bbac8c9e67a03c35bbfacc8d49b5acfe6d39de445b2c9c`。未迁移 Vitest。

实际环境为 Node **24.21.0** / npm **11.19.0** / Vite **8.3.0** / TypeScript **7.0.2** / Electron **44.4.3**。统一实验目录为 `output/alias-validation-1790104668534`，以下日志均位于该目录，除非另列完整相对路径。

| 命令 / 场景 | 实际结果与材料 |
| --- | --- |
| 隔离目录内固定 shadcn CLI 4.21.0：`info --json`、`add button dialog sidebar --dry-run`、`add button dialog sidebar --yes` | 配置解析、预览、实际生成通过；9 个组件/Hook 文件和 8 处 `@/renderer/...` 导入符合预期。`fixture-paths.json` 与 `*-result.json` 记录结果；CLI 直接联网未通过，成功依赖下述受控 registry 转发。 |
| fixture 中 `npm.cmd run typecheck`、`npm.cmd run build` | 实际导入生成组件后类型检查与 Vite 构建通过；`fixture-typecheck.log`、`fixture-build.log`。只在 fixture 安装依赖，没有把这些新增依赖加入产品。 |
| 根项目 `npm.cmd run typecheck`、`npm.cmd test` | 类型检查通过，**102/102 测试通过，0 失败、0 跳过**；`typecheck.log`、`unit.log`。 |
| `npm.cmd run test:integration` | 三个 Vite 产物构建成功；首轮主进程 PID **20424** 在布局拖动断言失败，`output/desktop-1790105742693/desktop-summary.json` 为 passed=false，后续进程未运行。 |
| 同一构建执行 `node test/desktop/launch.js` | **19 个 Electron 进程完整矩阵通过**，`output/desktop-1790105788982/desktop-summary.json` 为 passed=true；主阶段 PID **30696**，profile 重启 PID **27828**，五种强杀边界的重开/重复重开及两个退出场景均通过。日志 `integration-recheck.log`。 |
| `npm.cmd run start`，独立 `BES_DATA` / `BES_TEST=1`，清除 `ELECTRON_RUN_AS_NODE` | Forge 开发模式完整主阶段通过，Electron PID **22716**，退出 0；`forge-1790105985597/test-result.json` 与 `runtime-check.json`。实际 URL `http://localhost:8246`，HTML、`/@vite/client` 均为 200，同端口 HMR WebSocket 收到 connected；只验证连接，没有通过改源码触发一次热更新。 |
| `npm.cmd run package` | 成功生成当前源码的应用目录，日志 `package.log`。使用既有 Electron ZIP，已重新核对 SHA-256 为 `790a355b684d5c7cc8dc3cdd8c4cca7c4b2d054685427c7554a956879a82e70b`；该值与此前核验的官方清单一致。未运行 make 生成分发 ZIP。 |
| 新包 `out/Browser Evidence Studio-win32-x64/BrowserEvidenceStudio.exe`，独立 `BES_DATA` / `BES_TEST=1` | **打包主阶段通过**，实际 PID **28016**、退出 0、shutdown-complete；`packaged-1790106170900/test-result.json` 与 `runtime-check.json`。覆盖真实 renderer/preload、runner 五变体、人工交接、HTTP、checkpoint 与恢复界面；此轮包未单独复跑 profile-restart 或强杀矩阵。app.asar SHA-256 为 `7a6b1381dd3cf6c1f0ccd0175961f9e041b771b1ccc529995de5d086ee637639`。 |

首轮拖动失败保留为失败：事件记录在 pointerdown 与后续按住移动之间插入一个 `(601.714, 302.286)`、`buttons=0` 的 pointermove；这不属于测试主动发送的横向序列。react-resizable-panels 4.13.2 收到无按键移动会将拖动状态设为 inactive，解释了布局未改变。同一构建、未改源码或断言的重跑及后续 Forge 主阶段通过。额外事件来源未确认，不能宣称该偶发问题已修复，也不能归因为别名解析。

shadcn 的成功实验使用其支持的 REGISTRY_URL 指向本机转发服务，逐字节转发官方 `ui.shadcn.com/r/...` 响应并记录 SHA-256；只临时调整 CLI 子进程的 loopback 代理环境，没有改写响应、全局代理或 TLS 校验。CLI 直接访问 registry 的等待问题仍未解决。tooltip 终端帮助中的 `@/components/ui/tooltip` 没有跟随配置改写，生成文件则正确；详见 [路径方案与实验](import-alias-plan.md)。

preload 当前没有本地别名导入，其构建与真实桥接通过不等于额外验证了该导入场景。CSS 内也没有使用 `@/`。本轮未重跑 20 分钟长测、独立 Edge 示例或真实账号流程；Windows 物理鼠标跨原生视图的命中路由仍未验收。构建存在既有上游指令、source map、chunk 大小及 Forge 旧选项提示，未借本次路径迁移调整依赖或优化包体。

## 前端重构与窗口 IPC 修复（2026-09-23）

先完成 [frontend-refactor.md](frontend-refactor.md)，再实施紧凑左右布局、默认亮色/可切暗色、可拖动主分界与保存点/元素/执行/证据分界。项目/profile 创建、存档恢复与完整证据阅读使用 Dialog；移除首字装饰图标和多层卡片。主题与布局保存在独立 `userData/ui-preferences.json`，不写入 run 证据。录制、控制权、部分采集、回放、验收、人工评审和恢复继续使用既有业务接口。

实际执行环境为 **Node 24.21.0 / npm 11.19.0 / Electron 44.4.3**，不限 Node 版本管理工具。shadcn CLI 4.21.0 `add` 未完成且原因未确认，停止后改从官方 `new-york-v4` registry 手动引入 13 个组件源码，并保留 MIT 许可与来源说明。没有把 CLI 尝试计为安装成功。实际新增组合为 Tailwind / Vite 插件 **4.3.3**、Radix UI **1.6.7**、react-resizable-panels **4.13.2**、Lucide **1.47.0**、class-variance-authority **0.7.1**、clsx **2.1.1**、tailwind-merge **3.7.0**、tw-animate-css **1.4.0**；原 Electron/React/Vite 版本未升级。本次锁文件实际字节 SHA-256 为 `aaeca20cd2ca57f8d6bbac8c9e67a03c35bbfacc8d49b5acfe6d39de445b2c9c`。

| 命令 / 场景 | 实际结果与材料 |
| --- | --- |
| `npm.cmd run typecheck` | 通过，日志 `output/frontend-typecheck-final.log` |
| `npm.cmd test` | **102/102 通过，0 失败、0 跳过**；日志 `output/frontend-unit-final.log`。新增可信 IPC 销毁/身份边界、偏好校验/写失败恢复及 UI 专用接口隔离检查 |
| `npm.cmd run test:integration` | Vite 构建及 **19 个 Electron 进程**矩阵通过，`output/desktop-1790104067949/desktop-summary.json` 为 passed=true；主阶段 PID **6540**、profile 重启 PID **31992** |
| `npm.cmd run start`，独立 `BES_DATA` / `BES_TEST=1` | Forge 开发模式完整主阶段通过，PID **42952**，报告 `output/frontend-forge-verified-1790103892599/test-result.json`；包括此前失败的首次截图/普通点击、被拒 UI 导航、布局、业务与恢复场景。随后尺寸观察器重绑修复另由最终生产矩阵覆盖 |
| `npm.cmd run start`，另设 `BES_TEST_PHASE=exit-app-quit` | 最终源码的开发启动、首次完整 checkpoint 和连续退出专项通过；`output/frontend-forge-exit-final-1790104259777`，PID **37036**，`exit-reentry-verified` 确认两份材料与一次清理，`shutdown-complete` / exitCode 0 |
| `npm.cmd run build` | 开发模式专项结束后重新生成生产产物成功，日志 `output/frontend-build-final.log`；无后续源代码修改 |

19 进程保留原主阶段/profile 重启、五种强杀边界各三进程、连续关窗与 app.quit 两项。布局场景增加默认亮色、亮暗切换与偏好重载、真实 Electron `sendInputEvent` 的指针/键盘调整、已确认发生的原生失焦、1100 × 760/最大化、恢复默认布局后内容自身改变尺寸，以及被拒导航保留原文档。原生视图与蒙版对 DOM 边界误差不超过 2 CSS px；布局/主题不改变页面身份、controller 或 lease。弹层/拖动遮挡分开合成，采集中仍能取消；普通 Puppeteer 点击在设置弹层打开时继续执行，关闭弹层不会解除 agent/checkpoint 输入锁。新项目/profile 由真实 React 表单创建，新项目不再显示旧项目的保存点或启用旧证据入口。

本轮定位与修复：

- 用户报告的 `Object has been destroyed` 来自 `studio:bounds` 对已失效 window/frame 的访问。可信 IPC 检查先核对存活，再读取精确 sender/mainFrame/URL，并捕获销毁访问异常；退出期间忽略迟到 bounds。最终矩阵包括窗口重载、业务 renderer 崩溃、页面销毁及连续退出，未再出现该主进程异常。
- 开发尝试曾出现首次截图 `UnknownVizError`（DOM 已保存）及普通点击超时，不能因 Forge 外层返回 0 而算通过。`output/frontend-forge-navigation-1790103744543/exit-capture-diagnostics.json` 记录 `did-start-navigation → will-navigate → did-stop-loading`、无提交，旧 UI 仍在，但提前清空的就绪状态令浏览器持续隐藏。现仅在 `did-navigate` 实际提交后重置，拒绝导航保留旧布局；完整开发主阶段及最终退出专项均通过。诊断中重试截图成功不抵消首轮失败，临时重试代码已删除。
- 恢复布局会重建 DOM 占位，现同时重绑 ResizeObserver；布局恢复后工具栏内容改变高度的回归通过。清除重复原生 bounds/visibility 设置，避免逐帧不必要的原生更新；拖动失焦后不会通过迟到消息抢回焦点。

最终截图目录为 `output/desktop-1790104067949`，已视检亮/暗录制、最小窗口、空项目、材料阅读与恢复界面。`ui-light.png`、`ui-dark.png`、`ui-minimum-dark.png`、`ui-evidence.png` 是限定当前测试窗口的真实媒体帧，包含原生视图；该方式后续取帧超时时，保存明确标注的 `*.renderer.png` 与可用的 `*.browser.png`，`*.capture.json` 记录 `separate-surfaces` / `compositeAvailable:false`，不将分层图片拼接冒充整窗截图。空项目、暗色材料和亮/暗恢复截图可按这些文件名查看。

**范围限制：** `sendInputEvent` 直接投递到 Electron renderer，不等同于 Windows 物理鼠标从分隔条跨入原生视图的命中路由，后者仍待人工体验检查。未重跑 20 分钟长测、独立 Edge 五变体、重新打包/生成 ZIP 或真实账号流程。构建仍有上游 `use client`、source map、chunk >500 kB 与 Forge `inlineDynamicImports` 提示，未据此声明体积优化完成。历史 ESM 专项和历史包的验证结果不替代本节的新界面验收。

## ESM 模块迁移（2026-09-23）

根包改为 `"type": "module"`，Forge 与 Vite 配置迁至 `.ts` 并纳入类型检查；main、runner worker 和 renderer 输出 ESM。Electron sandboxed preload 仍从 TS ESM 源码打包为单文件 `preload.cjs`。运行时资源/worker 位置使用 `import.meta.dirname`，登记脚本使用原生动态 `import()`；桌面启动器和故障测试子进程也改用 ESM。未降低 sandbox/contextIsolation。

迁移实际运行环境仍为 **Node 24.21.0 / npm 11.19.0 / Electron 44.4.3**。本次模块变更本身没有调整依赖版本。开发启动记录是在同时应用动态端口修复的工作树上取得，模块格式迁移与端口修复为独立变更。

- `npm.cmd run typecheck` 通过，含四个根配置；`npm.cmd test` **94/94 通过，0 失败、0 跳过**。
- `npm.cmd run test:integration` 的 Vite 构建及 **19 个 Electron 进程**完整矩阵通过，报告 `output/desktop-1790101014732/desktop-summary.json`。主场景 PID **37720**、profile 重启 PID **28576**，均退出 0；五种强杀边界的两次重开/新 run 复跑和两个退出清理场景均通过。
- 该次构建的 SHA-256：`index.js` 为 `ea7778b2016d5ecefe4c441bfb1fc7662674b08fcb88c78ec220b7aba06a4a11`，`runner-worker.js` 为 `1af5acfb48e309d35ef063dfa584f17bb1a8392f1fc4df8a6ed8ca2bf88a0dc4`，`preload.cjs` 为 `313be288f1dae26ecd0bef48c0bae9e1e8c2e1069099b98c29cc478598ba3418`。

随后完成模块专项开发/打包验证：

- 设置独立 `BES_DATA=output/forge-esm-1790101319212`、`BES_TEST=1`、`BES_TEST_PHASE=exit-app-quit`，清除 `ELECTRON_RUN_AS_NODE` 后执行 `npm.cmd run start`。Forge 加载 TS 配置并完成开发构建；Electron PID **30308** 保存 `ui-ready`、`exit-reentry-verified`（两份 checkpoint 材料）和 `shutdown-complete` / exitCode 0。这是开发启动与退出场景通过，不标为完整主阶段测试报告。
- 核验本机 Electron ZIP 的 SHA-256 仍与安装包官方清单一致（`790a355b684d5c7cc8dc3cdd8c4cca7c4b2d054685427c7554a956879a82e70b`），将 `ELECTRON_ZIP_DIR` 指向 `output/electron-cache/97c4824d52fa18e59ceb86513ea4d84a0cb0a407b42cff72f0fdb998616bb008`，执行 `npm.cmd run package` 成功。
- `node test/desktop/launch.js '--executable=out/Browser Evidence Studio-win32-x64/BrowserEvidenceStudio.exe' --recovery-only` **17 进程专项矩阵通过**，报告 `output/desktop-1790101407643/desktop-summary.json`。覆盖五种强杀位置的重开、新 ESM worker 实跑、重复重开，以及两种完整退出清理；此命令明确没有运行 packaged main/profile-restart 阶段。
- ASAR 内核对 `package.json` 的 `type=module`、主入口、ESM main/worker 和 `preload.cjs`；摘要保存于 `output/forge-esm-1790101319212/package-modules.json`。该次 `app.asar` SHA-256 为 `c5f969366ec052661a8cd3fef59fc94352afcb2efbe346a8f6cebc0f63d82d0a`。未生成新分发 ZIP。

验证期间同目录另一项前端重构开始加入依赖、界面和测试改动。94 项及 19 进程结果对应前一实际 ESM 构建；随后共享树类型检查曾因尚未生成的 UI 组件及未就绪依赖失败，不能把当前前端中间状态算作全量通过。开发/打包专项只验收当次产物的模块加载与恢复，未验收新界面；后续前端任务负责最终源码/依赖/产物一致性及全量复验。未复跑长测与真实业务。Forge 上游 `inlineDynamicImports` 与 `codeSplitting:false` 同时存在时有忽略旧选项的提示，产物仍为单文件 preload；未修改 node_modules。

## 开发启动端口修复（2026-09-23）

用户执行 `npm run start` 在 Vite renderer 启动时报 `listen EACCES: permission denied 127.0.0.1:5173`。本机 `netsh interface ipv4 show excludedportrange protocol=tcp` 输出包含 **5141–5240**；Node `net.createServer().listen(5173, '127.0.0.1')` 实测同样返回 EACCES，改用端口 0 成功取得系统分配端口。未确认是哪项系统服务创建了排除范围。

当时的 `vite.renderer.config.mjs`（ESM 迁移后为 `vite.renderer.config.ts`）保留 loopback 监听，并设置 `server.port: 0`。本地锁定版本的 Vite 保留 0，Forge 在监听成功后使用实际端口生成 renderer URL；无需修改系统排除范围或防火墙，该次修复未改变依赖及锁文件。

- 实际 Node/npm 为 **24.21.0 / 11.19.0**；`npm.cmd run typecheck` 与 `git diff --check` 通过。
- `BES_DATA` 设置为独立合成目录 `output/forge-start-1790099842887`、`BES_TEST=1`，清除 `ELECTRON_RUN_AS_NODE` 后执行 **`npm.cmd run start`**。Forge 完成 main/preload 构建，真实 Electron PID **32420** 完成主阶段场景，`test-result.json` 为 `passed: true`；进程退出 0，`diagnostics/latest.json` 为 `shutdown-complete` / `test-completed`。
- Forge 注入的实际地址为 `http://localhost:11529`；HTML 和 `/@vite/client` 均返回 200，使用该客户端令牌连接同端口 WebSocket 收到 HMR `connected`。结果保存于同目录 `dev-server-check.json`，日志为 `forge-start.log`；没有将令牌写入报告。
- 主阶段包括真实 React/IPC、回放、受控 runner、人工交接、HTTP、checkpoint、请求正文与恢复界面。此次只验证开发启动主阶段，未运行第二进程 profile 重启、19 进程强杀矩阵、长测或重新打包。

此前沙箱尝试 `output/forge-start-1790099803196` 已越过端口错误并完成构建，但 Electron GPU 子进程以 `-1073741515` 崩溃，缺少完成报告；即使 Forge 外层返回 0，也不计为通过。随后在正常桌面执行环境完成上述成功复验，未修改 GPU 或 Chromium 安全配置。

## 退出诊断与最终强杀重开矩阵（2026-09-23）

在 `7a6ef3f` / `9946a4b` 上完成退出诊断、连续退出保护、验收目录保存与控制交还的时序修复，以及统一桌面强杀回归。最终 `npm.cmd run typecheck`、`npm.cmd test` **94/94**、`npm.cmd run test:integration` 均通过；后者包含 Vite 构建和 **19 个真实 Electron 进程**，报告 `output/desktop-1790095701394/desktop-summary.json`。`git diff --check` 通过。Node 24.21.0 / npm 11.19.0、Electron 44.4.3 及锁文件 SHA-256 未变。

主场景 PID **36472**、profile 重启 PID **40276** 均退出 0，覆盖原有 UI、HTTP、控制权、五个脚本变体、checkpoint 取消/失败、请求正文及新的恢复界面。每个恢复案例使用独立合成数据根：收到耐久边界标记后由父启动器 SIGKILL 自己的子进程，再启动两个新 Electron 进程；下表各项均通过。

| 强杀边界 | 强杀 / 首次重开 / 再次重开 PID | 核验结果 |
| --- | --- | --- |
| worker 创建前已登记 | 41816 / 17044 / 42432 | 恢复为 interrupted，无结果；checkpoint 原 ID/hash 保留 |
| worker 已运行 | 32688 / 4840 / 30596 | 不恢复旧 worker 或控制权；恢复为 interrupted |
| 等待人工 | 35484 / 14608 / 42432 | 不把未回复当成功，不恢复人工等待；恢复为 interrupted |
| 报告保存后、终态前 | 41020 / 39064 / 34256 | 孤立报告仍按原 hash/字节可读，但不成为执行结果或 pass |
| 终态后、目录保存前 | 27724 / 17480 / 42416 | 故意破坏目录后仍由终态与报告重建 completed/pass |

五种案例均成功创建新 run 复跑，再次重开时验收记录不重复、原 run 原件字节不变、成功复跑结果仍可验证。新 run 的目录写入 barrier 验证：保存期间对外保持 finalizing/locked，无提前暴露的 result/artifact，重复验收返回 409；释放写入后结果与人工控制同时可用。

连续关窗 PID **38712**、连续 app.quit PID **39460** 均在已有 run 和已保存 checkpoint 下执行。测试阻塞 Studio 关闭，再次请求退出，确认窗口仍在、同一次清理只执行一次；释放后核验两份材料的 hash/字节、writer lock 消失及 active 清空。诊断记录 `exit-reentry-verified` 和对应 `shutdown-complete`，实际退出 0。由于没有完整普通测试报告，这两个进程的普通 `passed` 仍为 false；父启动器按专门的退出诊断断言判定场景通过，五个被强杀进程也不冒充普通测试通过。

生命周期诊断保存在各数据根的 `diagnostics/lifecycle-<实例 ID>.jsonl` 与 `latest.json`，记录 PID、启动时间、renderer/child 退出原因和清理阶段。强杀没有结束记录时只保留最后已确认阶段，不推断具体外部退出原因。首轮恢复界面截图已视检，最终同类截图位于上述报告目录。

本批未重跑 20 分钟长测、独立 Edge 示例或发行 ZIP；此前长测在 18.19 分钟后退出的具体原因仍未知。退出诊断和短合成恢复通过不能外推为长负载、30 分钟全负载、性能阈值或真实账号业务通过。

## 验收记录持久化与恢复界面（2026-09-23）

writer 修复已提交为 `7a6ef3f`。随后实现 worker 前登记、报告/终态提交与启动重建，增加可信 UI 存档检查、安全重开和中断验收查看。`npm.cmd run typecheck` 与 `npm.cmd test` **94/94 通过，0 失败、0 跳过**；其中验收恢复 12 项、存档恢复 4 项、Windows 原子替换故障注入 3 项。

恢复单测覆盖孤立报告、目录丢失/损坏、报告 hash/身份/输入/版本不一致、checkpoint 材料不完整及正文缺失/修改、旧报告核验、目录写入失败、坏字段容错和启动期间取消。只有完整终态及对应材料通过检查才恢复原结论，目录中的 pass 不具备独立效力。

真实 React/IPC 场景已通过：损坏锁保持原字节且无强制按钮；已退出 writer 可安全恢复；中断记录无 `result` 时仍显示原因与 checkpoint，并可准备新 run。截图 `output/desktop-1790095126782/ui-recovery-refused.png` 与 `ui-recovery-interrupted.png` 已视检，文本与操作入口可读。该目录的 `desktop-summary.json` 是首轮完整 19 进程通过报告；最终补强复验见上方记录。

首轮桌面尝试 `output/desktop-1790094903971/desktop-summary.json` 因替换 `manifest.json` 返回 `EPERM` 而失败，随后正常清理写入同一文件成功；没有证据确认具体占用来源。`atomicFile` 现仅对 Windows 的 EPERM/EACCES/EBUSY 有界重试：最多 7 次、总等待 1175 ms，重复 rename 同一已 sync 临时文件，不删除旧目标。永久失败保留旧目标并抛错；故障注入及后续桌面运行通过。

补强复验 `output/desktop-1790095351901/desktop-summary.json` 在新 run 结束时发现完成状态早于人工控制交还，判为失败。原因是目录写入前已发布终态；现保存 terminal 候选快照，对外保持 finalizing，最终同步交还控制并发布结果。新增目录写入 barrier 稳定检查此窗口，包含保存期间拒绝下一次验收；最终运行结果见本页最新记录。

## writer 所有权与异常恢复（2026-09-23）

在 `10f8f5d` 之后补齐 writer 锁。`npm.cmd run typecheck` 通过；`node --import tsx --test test/unit/writer-lock.test.ts test/unit/evidence.test.ts` **21/21 通过，0 失败、0 跳过**。运行组合仍为 Node 24.21.0 / npm 11.19.0，Node 内置 libuv 1.52.1；未修改依赖和锁文件。

- 真实进程并发回收同一已强杀 writer，仅一个能持有 guard；旧锁原样保存在 `recovery/`，另一进程被拒绝。目录别名共用同一内核 guard。Windows 系统启动 FILETIME 区分同 PID 的不同进程；无法查询、存活的旧格式近似身份或损坏锁均不授权回收。PID 重用分类用可控 OS 查询结果测试，未声称实际促使 Windows 重用了某个 PID。
- `writer.lock` 以完整、已 sync 的临时文件经不覆盖的硬链接发布。真实子进程分别在发布前/后被强杀，重开只看到无标记或完整标记；发布时外来标记冲突保留外来内容。迟到 release 只认自己的 owner token，不能删除新 writer 的锁。
- 已确认保存的 checkpoint 经强杀后仍可按原 ID/hash 读取。普通中断和已报告损坏尾部重复重开不重复追加恢复 gap，不改变原件字节；坏尾后不再追加新记录。原件尾部有新损坏时仍重新保留并报告。

Windows 进程身份通过系统自带 Windows PowerShell 的 `Process.StartTime` 查询，与 Node 的安装/版本管理工具无关。权限不足或系统组件不可用时明确拒绝写入或恢复，不推断死亡；本批没有验证其他桌面平台。

## 审查后的首批实现与复验（2026-09-22）

文档审查已提交为 `14f64fb`，随后按用户要求继续实现。本轮终端直接核对 `node --version` / `npm.cmd --version` 为 **24.21.0 / 11.19.0**；项目继续仅限制这两个运行时版本，不限制安装或版本管理工具。锁文件 SHA-256 仍为 `7b7b1100985eae2ad4952fd0987db386a840efc2cec3ab1e26e0e05c6261a93e`。

- `npm.cmd ci --no-audit --no-fund --cache output/npm-cache` 安装 521 包。Electron 官方下载尝试超时后，使用 `@electron/get` 从镜像获取 44.4.3，按已安装包中的 `checksums.json` 核验，再解压至本地依赖目录；没有改依赖版本或锁文件。
- 修改前基线：`npm.cmd run typecheck`、`npm.cmd test`（42/42）和 `npm.cmd run build` 均通过。
- 最终源码：`npm.cmd run typecheck` 通过，`npm.cmd test` **65/65 通过，0 失败、0 跳过**；`npm.cmd run test:integration` 的 Vite 构建和两个真实 Electron 进程均通过，报告 `output/desktop-1790092245546/desktop-summary.json`，PID **19088 / 1056**，均退出 0。覆盖原有五个脚本变体、UI/IPC、控制权、HTTP、页面生命周期及跨进程 profile，并增加下述场景。`git diff --check` 通过。
- `ui.png`、`ui-evidence.png`、新增 `ui-reviews.png` 保存在同一目录；已视检 checkpoint 状态及重开的完整人工判定。首轮实现报告为 `output/desktop-1790091857958/desktop-summary.json`（PID 3464 / 38680），最终报告还包括独立审查后补充的页面关闭恢复与不完整 checkpoint 验收拒绝。

| 本轮补齐项 | 验证范围与限制 |
| --- | --- |
| 请求正文 | 独立 artifact 与 requestKey/source 关联；真实 UTF-8 JSON/null、1 MiB 完整、9 MiB 经 `getRequestPostData` 补采并在 8 MiB 截断，分页读取遵守预算；凭据关键词命中、二进制、multipart 被明确排除，无正文为 not-applicable；扫描合成 CDP/事件原件确认不内嵌正文或凭据哨兵。补采超时、晚到值、redirect/ID 重用/暂停/淘汰等另有单测。 |
| checkpoint 限时与取消 | 真实服务中分别挂起 DOM 或原生截图，通过 React 按钮取消或 10 秒采集期限后保存已有材料与缺失原因、释放安全输入锁；晚到 DOM 不改原 checkpoint，新采集正常。人工/agent 页面关闭后等待旧采集和 disconnect 才恢复替代页面，延迟 disconnect 不提前解锁。HTTP 队列中的取消绑定自身 job，不影响前一任务；保存期间的取消等待实际落盘成功或失败。真实 worker 挂起时可取消，报告队列收敛且不恢复已撤销闸门；另以 partial/failed/timed-out 三种实际采集故障确认材料保留、覆盖不计入、验收 fail。 |
| 人工评审 | 保持追加式文件，单测验证新 Node 进程读取、固定分页边界、UTF-8 整体响应预算、坏尾部错误及完整理由/范围。真实 React/IPC 验证保存后可见、下一页、关闭重开，并确认人工例外不改变机器失败。 |
| 示范隔离 | 真实 UI 中为两个项目创建同 key 示范，候选和实际对照只包含验收所属项目。基线选择仍未持久关联到验收记录。 |

所有新材料均在被 Git 忽略的合成 `output/` 下。本轮未复跑 20 分钟长测、独立 Edge 示例或重新生成发行 ZIP；这些不继承为新源码通过记录。10 秒仅限制采集阶段，不保证磁盘写入期限；操作静默失败时保持关闭，需要显式停止。请求正文排除规则不等同于完整个人信息识别或上传文件捕获。

## 后续工作区审查（2026-09-22，非测试复跑）

在 `main` / `1c3c3b1` 上读取设计、实施计划、源码与测试代码；审查开始时工作树干净，实现仍为 `f8e6eb8`。`Get-FileHash package-lock.json -Algorithm SHA256` 输出 `7b7b1100985eae2ad4952fd0987db386a840efc2cec3ab1e26e0e05c6261a93e`，与下方历史记录一致。

审查时开发机通过 Node 版本管理工具维护多个运行时。直接调用已安装目标版本的 Node 和 npm CLI 核对，输出 **24.21.0 / 11.19.0**；当时终端默认 `node --version` / `npm --version` 为 **14.21.3 / 6.14.18**。审查未改变默认运行时。项目仅约束 Node/npm 版本，开发者可自行选择安装方式或版本管理工具；本文统一记录实际版本与通用命令，不绑定工具名称、专用环境变量或安装路径。

`Test-Path` 检查确认此检出没有 `node_modules/`、`.vite/`、`output/`、`out/` 或历史 ZIP。因而本轮没有重跑 typecheck、42 项测试、Electron、打包或长测，也未重新核验历史产物；这不否定历史记录，但不能将其作为本次环境的通过结果。版本管理工具的版本列表查询未及时返回，可用版本通过安装目录和直接执行核对。

当时静态检查列出长历史续读/回放定位、checkpoint 限时取消、请求正文状态、采集/索引进程分工、人工评审回读、示范基线身份和异常恢复等未完成项。其中本轮已收尾的项目以上方新记录为准；剩余边界见 [progress.md 的本次核查](progress.md#本次代码与工作区核查)。下方“已执行命令”和“合成验收覆盖”保留历史口径。

## 环境与构建

| 项目 | 实际组合 |
| --- | --- |
| 开发 Node / npm | 24.21.0 LTS / 11.19.0，执行命令时显式选择目标运行时 |
| Electron 内置 Node / Chromium | Electron 44.4.3 / Node 24.21.0 / Chromium 152.0.7977.130 |
| 执行与录制 | puppeteer-core 25.11.0 / rrweb 2.1.6 |
| 构建与界面 | Forge 7.11.2、Vite 8.3.0、TypeScript 7.0.2、React 19.3.0 |
| 独立示例浏览器 | 本机 Edge 153.0.4234.48，新临时 profile；不读取已有账号环境 |
| package-lock SHA-256（D: 实际文件） | `7b7b1100985eae2ad4952fd0987db386a840efc2cec3ab1e26e0e05c6261a93e` |

D: Git 检出使用 CRLF，锁文件标准化为 LF 后的 SHA-256 仍为迁移前的 `c47ffd6ab57b3fc1b93629b28a01f52da48fd3041389c95e227534dcffb185e9`；依赖内容未变。

`npm ls webpack @electron-forge/plugin-webpack vite --depth=1` 仅列出 Vite。main/worker 与 preload 输出 CommonJS，renderer 输出浏览器 ESM，类型检查独立于 Vite 转译。

Electron ZIP 158,247,567 字节，SHA-256 为 `790a355b684d5c7cc8dc3cdd8c4cca7c4b2d054685427c7554a956879a82e70b`，与安装包内官方校验清单一致。镜像和随后完成的官方下载均核验了同一摘要。

## 已执行命令

以下命令在仓库根目录、Node 24.21.0 / npm 11.19.0 环境中执行。表中统一列出通用命令，省略版本管理工具的专用启动前缀；复现时用自行选择的方式准备相同版本，并先核对 `node --version` 与 `npm --version`。

| 命令 | 实际结果 |
| --- | --- |
| `npm.cmd run typecheck` | 通过 |
| `npm.cmd test` | `f8e6eb8` 在迁移前后均为 42 项通过，0 失败、0 跳过，含合成站点、真实 worker 和新增并发分页预算回归 |
| `npm.cmd run build` | Vite main/preload/renderer 构建通过 |
| `node test/desktop/launch.cjs` | 两个真实 Electron 进程的桌面和 profile 重启场景通过 |
| `npm.cmd start`，设置独立 `BES_DATA` 与 `BES_TEST=1` | Forge/Vite 开发模式主阶段全部通过，客户端正常退出 |
| `npm.cmd run test:example`，显式设置 `BROWSER_EXECUTABLE_PATH` | 5 个独立浏览器变体实际执行，1 个组合测试通过，0 跳过 |
| `npm.cmd run test:soak` | 未通过：第二次最后保存到 18.19 分钟后进程提前退出，缺少完成报告；详见下文 |
| `npm.cmd run make`，使用已校验的 `ELECTRON_ZIP_DIR` | D: 主目录重新生成 `f8e6eb8` 的 Windows 应用目录与 ZIP，包含最后的 reader 预算修复 |
| `node test/desktop/launch.cjs '--executable=out/Browser Evidence Studio-win32-x64/BrowserEvidenceStudio.exe'` | D: 新包的两个真实进程完整通过；输出 `output/desktop-1790079600870` |

普通 Vite 构建提示 rrweb/React renderer chunk 大于 500 kB；Forge/Vite 组合提示上游 `inlineDynamicImports` 配置弃用。两者未导致上述构建失败，不代表已经完成体积优化。

首次完整桌面通过证据：`output/desktop-1790077424921/desktop-summary.json`，主进程 PID 40644，重启进程 PID 14700，二者退出码 0。Forge 开发模式证据：`output/forge-start-1790077723581/test-result.json`。截图保存为各目录下的 `ui.png` 与 `ui-evidence.png`。这些运行目录被 Git 忽略，复跑会生成新目录。上述迁移前证据位于旧根目录 `C:/Users/Administrator/.codex/worktrees/c22c/browser-evidence-studio/`，Git 合并不会搬运这些本地材料。

最近迁移前源码桌面结果：`output/desktop-1790078296913/desktop-summary.json`，PID 50604/50452；打包 EXE 结果：`output/desktop-1790078710305/desktop-summary.json`，PID 49080/44476。两者都包含空闲时直接验收、封存后重跑及 popup 自关闭；打包场景还验证实际 rrweb 播放/暂停和 iframe 桥接隔离。迁移前 ZIP 为 168,163,792 字节，SHA-256 `3a93de36bf1f5a2949ea7bee2abbd4904c37d892a8c438d7e0a64900a7959180`。此包不包含最后的 reader 并发预算修复，不应标为当前源码重新生成的发行包。

独立示例最近一次结果位置：`C:/Users/ADMINI~1/AppData/Local/Temp/bes-independent-Otoa9s`，包含每个变体的报告、截图和来源附件。

## 主目录迁移后的复验

2026-09-22，`f8e6eb8` 已快进合并至 `D:/workspace/browser-evidence-studio` 的 `main`，后续开发使用该目录。以下路径相对此主目录。

- 独立依赖安装：Node 24.21.0 / npm 11.19.0，`npm ci --offline --ignore-scripts --no-audit --no-fund` 从缓存安装 521 包；Electron 从已核对包内官方校验值的 ZIP 解压到本目录，并执行本地 esbuild 安装检查。未共享旧 `node_modules` 链接，未复制 profile/录制。
- `npm run typecheck`、`npm test`（42/42）、`npm run build` 与 `npm ls --depth=0` 均通过，锁文件未改变依赖内容。
- 最新源码两进程报告：`output/desktop-1790079502939/desktop-summary.json`，PID 9964/37584，两个退出码均为 0。
- 最新打包 EXE 两进程报告：`output/desktop-1790079600870/desktop-summary.json`，PID 32472/45096，两个退出码均为 0。包含 UI/回放、五个脚本变体、空闲验收、人工交接、取消、popup 自关闭、正文边界、HTTP 和 profile 重启。
- 当前 EXE：`out/Browser Evidence Studio-win32-x64/BrowserEvidenceStudio.exe`；ZIP：`out/make/zip/win32/x64/Browser Evidence Studio-win32-x64-0.1.0.zip`，167,341,123 字节，SHA-256 `ccde7da6f66467e4dd44820c69178be079f24a685f43830246b24b94542fb3fa`。包含 reader 修复，未签名。

## 合成验收覆盖

| 需求 | 实际证据与边界 |
| --- | --- |
| R01 桌面与目标身份 | WebContentsView、普通 Puppeteer 点击和导航、独立捕获连接、弹窗/opener、切页后操作目标、刷新与 DevTools 打开关闭均通过。按 CDP targetId 匹配，未按 URL 猜测。 |
| R02 存储与恢复 | OS writer 身份、内核独占、并发回收、原子标记发布两侧强杀、owner token、损坏尾部保留、hash 校验、重复重开与稳定 ID 单测通过。真实 Electron 强杀后确认过的 checkpoint 仍可读；renderer 强制崩溃记录 gap 后仍可封存。unknown/corrupt 不强制回收。 |
| R03 连续证据 | CDP 请求/响应、两跳重定向、1 MiB 完整 JSON、9 MiB 在 8 MiB 明确截断、rrweb 顶层与 iframe 场景通过。跨域 iframe/Canvas/媒体及 WebSocket/SSE 完整正文不作保证。 |
| R04 checkpoint 与检查 | 原生视图蒙版、截图/DOM 落盘、有界回读、实际 UI 显示保存截图通过。检查点击只选元素，不执行站点按钮；采集期间页面定时器继续。 |
| R05 控制与人工交接 | 并发 Promise/定时器命令在闸门关闭后拒绝；连接建立中停止不能晚到点击；两处人工窗口经真实原生输入和状态检查后恢复；未满足检查、超时和取消不通过。 |
| R06 登录环境 | 同一 profile 新 run 及新 Electron 进程中的合成 Cookie/localStorage/IndexedDB 均保留，另一个 profile 保持为空。保存仍标记登录状态 unknown，不承诺 sessionStorage、内存态或跨机器迁移。 |
| R07 HTTP | loopback、token ACL、Host/Origin、幂等 job、取消确认、身份与预算相关单测通过；真实 HTTP 场景完成 8 个 job、6 个控制权/身份拒绝，幂等点击只发生一次，键盘 fill 实际值正确，截图和 HTML 下载响应安全头通过。 |
| R08 普通脚本 | 同一 `examples/orders/run.mjs` 在受管 worker 和独立 Edge 中运行；普通分页、去重和详情分支，无运行时 LLM 或 Electron 必需依赖。 |
| R09 验收 | normal/duplicate 输出 7 条订单及关联详情并通过；wrong-image、missing、empty-middle 确实判失败。新增启动登记与终态证据重建；报告 hash/身份/输入/版本及 checkpoint 材料校验，未提交完整终态不恢复 pass。保留来源、实体 ID、覆盖和字段验收。 |
| R10 项目技能 | 入口技能与按需引用的 HTTP/探索/验收说明已建立，skill-creator 的 quick_validate 已通过；未全局安装。独立接续检查只完成 capabilities/health/state 读取；进一步读取被自动审批拒绝，因此来源级接续未通过，未执行修改/复跑。 |
| R11 长流程 | 两次 20 分钟尝试均未完成，最后一次仅有 18.19 分钟的阶段快照；无完整长测、最终封存/重建或该次重启通过结论。reader 的字节预算单测通过，但不能替代长负载验收。 |
| R12 分发与真实验收 | 历史 `f8e6eb8` 的 Windows ZIP、打包 EXE 两进程桌面与 profile 重启通过。最新别名批文档记录了 package 与新包主阶段通过，但本次核查的本地包仍较旧，最新报告不在当前目录；未生成新分发 ZIP、未签名。真实拼多多演示、扫码及业务需求验收未执行。 |

## 本轮发现并修复的问题

- 原生输入蒙版与 Windows 窗口遮挡会影响 Chromium 的 IntersectionObserver，普通 Puppeteer 点击可能等待超时。业务视图关闭后台节流，蒙版保持透明合成，并添加 `disable-backgrounding-occluded-windows`；五个普通脚本变体及人工交接已复跑通过。此设置保持绘制，不关闭浏览器安全隔离。
- Electron `window.open()` 的 createWindow 回调已给出 guest WebContents。旧代码重建另一份会抛 `Invalid webContents` 主进程异常；改为 `new WebContentsView(options)` 接管原对象，安全偏好在 overrideBrowserWindowOptions 中设定。真实 popup/opener/切页和退出已通过。
- Puppeteer 25 在 Chromium 152 下需要发现结构性 tab target 才能找到其 page。适配器允许结构 tab，最终 Page 仍绑定并通过 CDP 复核明确登记的 targetId。
- 对每个 iframe 注入独立 rrweb 会递归记录 rrweb 自己的辅助 iframe。现在只在顶层注入，暂停恢复只调用已就绪的主文档 recorder；跨 iframe 能力明确为部分支持。
- Forge 的 preload 构建使用入口名 `ui.js`，与普通 Vite 构建原来的 `preload.js` 不同。输出文件名现已统一；开发启动和生产构建使用同一路径。
- 操作连接建立/停止、人工完成检查/取消、封存/晚到 popup 的竞态已加失效检查和清理。不能在等待结束后恢复已经撤销的控制权。
- 证据列表在索引并发追加时，原先会在装满页面后补入 cursor，触发 `BUDGET_TOO_SMALL`。现按读取开始时索引边界查询，并按完整 cursor/元数据的实际序列化大小预留预算；追加竞态和长元数据分页回归通过，指定纯合成目录 56 项历史查询均在预算内。
- 保存的 HTML 等原件不内联执行。截图协议限定完整 PNG、大小预算与安全响应头，IPC 仅信任准确 UI 文档 URL；HTTP 二进制附件使用下载响应及禁脚本 CSP。

## 网络与防火墙排查

只观察到已有的 Public 配置 Node 入站阻止规则，未修改防火墙。本机 HTTP、CDP 和夹具互通已实测；`Get-NetTCPConnection` 核对实际 CDP 监听为 `127.0.0.1`。本次 npm 出站失败与代理 TLS reset/执行沙箱限制有关，给 registry 设置进程级 NO_PROXY 后可安装；无法据此把失败归因于入站规则。

本工具不需要对局域网或公网监听。无需禁用防火墙或给 Node 广泛开放入站。图形测试在允许的进程执行环境中运行；没有关闭 Chromium sandbox、contextIsolation 或 webSecurity。

长录制第一次尝试 `output/desktop-1790077578498` 在约 11 分钟时被导航到非合成站点，夹具检查中断，该次不算通过。材料保留在本地且被 Git 忽略，未据此推断真实站点登录或业务成功。长测随后改为保持自动化控制、明确测试窗口标题，每轮先校验控制权及合成 origin；人工显式接管会停止测试，不继续操作真实页面。

第二次 `output/desktop-1790078604560`（旧 worktree）最后阶段快照为 1,091,475 ms（18.19 分钟）、18 个 checkpoint、cycles=102。主 Electron PID 13156 在完成报告生成前以退出码 0 退出；没有 `test-result.json` 或 `soak-result.json`，启动器最终返回 1，`desktop-summary.json` 为 passed=false，profileRestart 为 not-run。日志没有足够信息确认退出原因，不能推定由用户关窗、崩溃或防火墙导致。`soak-progress.json` 的 running 是陈旧快照，进程已经退出；该次不计通过，也不发布最终 P95/零丢失结论。后续在 D: 主目录排查并复验。

## 尚未验收的范围

真实账号与拼多多业务闭环需要用户完成演示和扫码，不能以合成测试代替。自动更新、代码签名、多机 profile 迁移、外部浏览器接管、完整跨域 iframe/Canvas/媒体回放不在本次通过声明中。

性能目标中的 100 ms 界面反馈、30 分钟全负载、HTTP P95 300 ms 等需各自实测；不能从一次短路径或命令成功外推。长期内存和数据损失结论以指定合成负载与保存边界为限。

## 京东参考插件提交前检查（2026-09-24）

环境为 Node 24.21.0 / npm 11.19.0。执行 `node --import tsx --test examples/jd-account-export/run.test.mjs`，结果 **4/6 通过、2 项失败**，退出码 1。当前实现从列表行派生订单摘要；旧测试的 `details` 故障依赖第二笔详情导航，而实现已不再访问详情页，因此没有触发预期失败；成功路径测试仍要求 `screenshotCheckpointId` 和 `telephone`，也与当前摘要字段不一致。此前逐笔详情版本的六项通过记录不适用于当前版本。提交保留该已知测试缺口，未改业务或放宽断言。

`node --check examples/jd-account-export/run.mjs` 与 `node --check examples/jd-account-export/standalone.mjs` 均通过，`git diff --check` 通过。测试只使用合成 Puppeteer 边界，没有启动浏览器或访问真实账号；没有重跑客户端整套回归或确认真实主流程通过。

提交前静态核对另发现：入口第 2、3 次登录交接使用 `jd-login-retry-2` / `jd-login-retry-3`，workflow 仅声明 `jd-login`；受管 runner 的声明检查会拒绝这两次重试。该确定的契约不匹配已记入示例 README，尚未修改或实跑验证。文件内容核对未发现真实录制正文、Cookie、凭据或真实账号个人信息；存档 UUID、证据 ID、统计及公开页面结构仅用作诊断引用。

## 一次性授权启动后的京东地址导航失败（2026-09-24）

受管 run `0435ff23-307f-4ec7-8c6f-c77a1abebf27` 经 UI 一次性授权成功启动，validation `f247f25a-9c5d-45a9-863b-9ff2978d6c8d` 返回 worker 失败。run 导航事件显示页面从个人信息页到达 `https://www.jd.com/`；脚本随后等待 `[id^="addresssDiv-"]` 20 秒超时，地址及后续数据集没有发出。此前 run `19c62128-4e78-491f-9819-43b89b5df45a` 也出现主页导航和空地址数据。该证据将本次失败定位在京东地址路由/页面解析阶段；授权获取、校验、消费和 validation 启动本身成功。

脚本现从个人信息页解析可见的“收货地址 / 地址管理”链接，并在识别到首页落点时立即报错，避免再空等 20 秒或把首页保存为地址 checkpoint。Node `v24.21.0` 的入口语法检查通过；没有使用已消费的一次性授权重跑，因此动态链接修正及真实地址字段解析仍未验收。复跑需要用户在可信界面重新点击一次性授权。
