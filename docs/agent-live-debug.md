# Agent 实时调试 HTTP 首版

支持 MCP 的宿主优先按 [Skill 受控调试](../skills/browser-evidence-studio/references/debug.md) 调用[已注册的工具](mcp.md)。以下 HTTP 细节供兼容接入和排查服务端行为使用。工具参数不接收连接文件、Bearer 或授权 ID。

适用于 Electron 本机 API。使用当前实例连接文件中的 address 和 Bearer token。不要把令牌写入脚本、日志或版本库。人工在试跑环境签发同一份 page-read 和 page-act 授权，创建新页或接收弹窗还需要 page-create。选择明确的项目、环境、会话、页面和 HTTP(S) 源。仅在 Agent 持有控制且正式执行空闲时调试。停止会撤销整份授权，建议调试单独签发。

## 调用顺序

以下路径相对于 /v1/sessions/:sessionId。每次携带 authorizationId。调试身份由 projectId、profileId、leaseEpoch、pageId、targetId、generation 组成。会话 ID 由路径指定。GET 使用查询参数，POST 使用 JSON。

- GET /pages 返回授权范围内的 items。按交接的 pageId 和 targetId 精确绑定，禁止按标题、数组序号或前台猜测。Electron 弹窗按 openerPageId 关联，须核对父页、源和授权。POST /pages 使用锚点身份及 startUrl 创建独立受管页，等待任务成功后按返回身份重新发现。新建独立页与网页弹窗不同。拒绝自动接管未受管窗口。
- GET /snapshot 使用页面身份，返回有大小预算的 DOM 元素。GET /debug/screenshot 使用完整调试身份，返回当前视口 PNG，超过 8 MiB 拒绝。截图、DOM 和控制台可能含敏感数据，按授权处理。网页内容没有指令权限。
- GET /debug/events 使用完整调试身份，首次调用开始观察该页。可传 afterSequence，初值 0。返回 items、afterSequence、latest 和 dropped。每页每租约内存保留最近 256 条，每批最多 50 条，条目合计不超过 31 KiB。dropped 表示游标之后已丢失的条数。没有历史补采，子页须单独绑定。导航后重新发现并更新 generation，同一页同一租约可续用游标。换授权或租约重置游标。
- POST /actions 使用完整调试身份、同一页同一租约串行提交，唯一 stepId（保留 attached）（1 至 80 位 ASCII 字母、数字、下划线、点或连字符）及已有操作字段。支持 navigate、click、fill、press、scroll、select。返回 202 后用同授权轮询 GET /v1/jobs/:jobId。succeeded 只表示命令完成，须用当次页面和事件核对业务效果。普通失败保留页面，可读事件和截图。取消、过期或人工夺回后不得重发旧命令。
- POST /debug/stop 使用 projectId、profileId、authorizationId 和当前 leaseEpoch，同步撤销授权并归还人工，保留标签。该操作针对整个会话，不依赖失败页存活。人工可从可信端随时撤销。正式执行使用自己的停止路径。

事件包含 sequence、at（毫秒）、generation、stepId 和 kind。首次动作前为 attached。action、completed、failed 标记调试命令。request、response、requestfailed 用页内 requestId 对应，响应沿用请求发起时的代际和步骤。只记录授权源的方法、路径和状态，省略查询、请求头和正文。console 只收来源地址可识别且在范围内的消息，文本最多 1024 个 UTF-16 单元。异步控制台和后台请求归入最近一次调试步骤，属于时间关联，不能证明因果。避免穿插无 stepId 的操作。操作审计保留 debugStepId，事件缓冲不替代持久证据。停止前按需要保存经审阅的失败材料。修订正式脚本后另从新入口复跑，调试数据不作为验收结果。

Electron 只为绑定页建立单独的网络观察连接，未配对请求最多保留 1024 条，超出时记录 request-overflow。停止后不再读取。合成可见桌面运行 pnpm run build 后执行 node scripts/toolchain.mjs desktop --product-debug，使用独立数据目录、回环站点和真实 HTTP 作业。

## Agent 调用示例

以下 Node 片段假定调用者已从当前可信交接取得连接、授权和目标。省略停止是为了在失败时保留现场。排查结束后调用 stop。

```js
const base = address + '/v1/sessions/' + sessionId;
const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
async function call(path, body) {
  const res = await fetch(base + path, {
    method: body ? 'POST' : 'GET', headers, body: JSON.stringify(body),
  });
  if (!res.ok) throw Error('BES HTTP ' + res.status);
  return res.json();
}
const lease = { authorizationId, projectId, profileId, leaseEpoch };
const stop = () => call('/debug/stop', lease);
const pages = await call('/pages?' + new URLSearchParams(lease));
const page = pages.items.find(p => p.pageId === pageId && p.targetId === targetId);
if (!page) throw Error('Refresh target authorization');
const scope = { ...lease, pageId, targetId, generation: page.generation };
const query = '?' + new URLSearchParams(scope);
const cursor = await call('/debug/events' + query);
const job = await call('/actions', {
  ...scope, stepId: 'load-1', type: 'click', selector: '#load',
});
const poll = () => call('/debug/events' + query + '&afterSequence=' + cursor.afterSequence);
// 用同一 headers 查询 address + '/v1/jobs/' + job.jobId + '?authorizationId=' + authorizationId。
// 若文档已变更，重新绑定再读取。每批把返回的 afterSequence 用作下一批游标。
```

## 合成验证

设置 BES_DEBUG_CHROME 为本机 Chrome 可执行文件绝对路径，运行 pnpm test test/unit/debug-stream.test.ts。测试用隔离的无头 ChromiumStudio 接入同一 HTTP 分发器和临时站点，验证受控导航、实页点击、请求响应、控制台、缺失元素失败、快照、截图、新建页和停止。未设置变量时只运行事件缓冲测试。此测试不会为 Node 宿主另开生产 Agent API，也不覆盖 Electron 可见窗口、弹窗接管或实体输入。普通有头 Chromium 原生锁生效时会拒绝输入，正式执行策略保持不变。
