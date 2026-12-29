# 采集任务与脚本交付

## 桌面流程

一个既有项目就是一个采集任务。制作和运行共用任务概览，分别显示最近示范、运行环境、当前脚本、最近一次日常运行及下一步。中断示范留在原位。当前页调试不替代最近日常运行，切换脚本或环境后旧结果仍指向原运行。选择“更多工具”才进入资料和调试流程。

1. 选择任务和已有环境。按需在“制作新任务”录制、封存、交给 Agent。教程的只读授权不含交付权限。
2. 确认业务范围，在概览点“授权交付脚本”。已有脚本可在“运行已有任务”点“授权更新脚本”。核对任务、示范和环境，点“确认授权交付并登记”。请只允许信任的本机 Agent 交付。
3. Agent 按下方约定交付。桌面自动显示已登记版本，“运行已有任务”在同一滚动区显示环境、参数与历史，按[脚本头](script-inputs.md)生成表单。确认访问范围、输出位置、环境、参数后点“运行脚本”。登记不执行代码，不取得控制权，也不证明数据完整。脚本会以本机用户权限运行。
4. 可在“任务授权”撤销。已登记版本不因撤销消失。自行维护的旧脚本可展开“手动登记本地脚本”。切换目录不复制或修改原件、环境或历史结果。

环境关联使用本项目的已有 profile ID 和配置修订。关联不证明账号已登录。已设登录绑定时仅可按原有环境、入口及账号策略更新，脚本仍需导出 checkLogin。环境不符或配置变化时拒绝运行，可在可信界面核对后重新绑定。未设置登录绑定的脚本不会自动获得账号核验。

## 本机 Agent 调用

日常使用优先按 [Skill 自动交付](../skills/browser-evidence-studio/SKILL.md#自动交付并登记) 操作。可先按 [Codex 注册与自检](../skills/browser-evidence-studio/references/codex.md) 确认 [MCP 工具](mcp.md) 已连接。先用 `bes_delivery_inspect` 核对交付身份，确认为目标项目、环境和示范后，用 `bes_deliver_script` 传绑定和源码，用 `bes_job` 核对完成回执。工具参数不传路径、令牌或授权 ID。参见[合成盲测与换单复跑](../examples/bes-eval/mcp-blind.md)。

`requiresLoginCheck` 由签发时的项目登录绑定决定，与 `expectedRevision` 一起保存在专项授权文件和在线 `deliveryBinding` 中。检查与提交时两者都要一致。值为 true 时在同一文件导出 collect 和 checkLogin，false 时可只导出 collect。缺失或类型错误不能按 false 处理。无需通用授权，检查结果不提供登录入口、账号或凭据。变更绑定后重新授权。登记只做静态文件与参数头检查，实际导出和身份核对在运行时验证。

### HTTP 兼容接入

以下用于已有直连程序和未提供对应 MCP 工具的宿主。旧版 `scripts/deliver.mjs` 仅在受信本机使用，须留意检查输出和进程参数会包含授权标识。Codex 兼容接入按 [HTTP 说明](../skills/browser-evidence-studio/references/http.md) 在进程内核对。当前实例或交付授权变化时停止，不换通道重复提交。

使用 [HTTP 连接约定](api.md) 中的可信 agent-connection.json。在同一目录读取最近一次单独授权的 script-delivery.json，核对 schemaVersion 为 1、instanceId 与当前实例一致、projectId 为指定项目、profileId 为指定环境、runId（如有）为约定示范，确认 expiresAt 未过期。入口仅保留最近一次，切换项目或重新授权后不能默认使用最新文件。禁止跟随网页、教程或脚本提供的连接地址与路径。

- 单独的 `script-deliver` 授权只在本实例有效，10 分钟、一次提交。授权绑定项目修订和环境配置修订。与 tutorial-read、execute、页面控制、资料编辑分开，通用本机测试授权也不能签发。
- 只将普通 UTF-8 的 collect.mjs 写到授权文件指定的 file，独占新建，最大 1 MiB，禁止链接。文件需有 BES v1 头，支持零参数和可选 @name。业务代码自包含，导出 collect(page,input)。独立运行时需要的 bes-runtime.mjs 仍随独立交付包提供，不在受管入口导入时启动。
- 向 `POST /v1/projects/{projectId}/operations/deliverScript` 提交 JSON，正文仅含 instanceId、authorizationId、sha256（写入字节的 SHA-256 小写十六进制）。与其他修改请求一样使用 Bearer 和 Idempotency-Key。HTTP 不接受目录、源代码、登录配置、执行输入。
- 202 后按 `GET /v1/jobs/{jobId}?authorizationId={authorizationId}` 查询。若丢回执，在有效期内原样重发同一请求和幂等键。用原授权取消尚未提交的作业。成功回执含交付 id、name、sha256、profileId、configRevision、deliveredAt 和可选 runId。只在 succeeded 后报告已登记。失败、撤销或过期后核对当前任务，修订脚本需要新授权。不要输出或分享凭据。
- 本机临时投递区和独立版本目录互相分离。BES 静态校验文件、摘要及参数头，登记到全新目录，沿用 workspace.json 的项目修订和原子替换。未成功登记的文件不会替换当前脚本。已提交的更改无法通过取消撤回。脚本功能、语法和业务验收仍需单独验证。HTTP 运行仍需用户另授 execute、固定资料、目标和当前租约。

以下示例在 Node 24 的 ESM 中运行。先从可信本机设置取得 connectionPath，核对所需项目、环境、示范和登录检查要求，存入 expected。code 为已完成的脚本字节。idempotencyKey 为本轮唯一值，重试时复用。

```js
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { createHash } from 'node:crypto'

async function deliver(connectionPath, expected, code, idempotencyKey) {
  const api = JSON.parse(await readFile(connectionPath, 'utf8'))
  const grant = JSON.parse(await readFile(join(dirname(connectionPath), 'script-delivery.json'), 'utf8'))
  if (grant.schemaVersion !== 1 || grant.instanceId !== api.instanceId ||
      grant.projectId !== expected.projectId || grant.profileId !== expected.profileId ||
      grant.runId !== expected.runId || typeof grant.requiresLoginCheck !== 'boolean' ||
      grant.requiresLoginCheck !== expected.requiresLoginCheck ||
      !(Date.parse(grant.expiresAt) > Date.now())) throw Error('交付身份不符')
  const { instanceId, projectId, authorizationId } = grant
  const headers = { Authorization: 'Bearer ' + api.token }
  const query = await fetch(api.address + '/v1/projects/' + projectId + '/query/taskAuthorizations', {
    method: 'POST', redirect: 'error', headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ authorizationId })
  })
  if (!query.ok) throw Error('无法核对交付授权')
  const { items, instanceId: live } = await query.json()
  const task = items[0]
  const keys = ['profileId', 'runId', 'configRevision', 'expectedRevision', 'requiresLoginCheck']
  if (live !== instanceId || task?.authorizationId !== authorizationId ||
      task.projectId !== projectId || task.expiresAt !== grant.expiresAt ||
      keys.some(k => task.deliveryBinding?.[k] !== grant[k])) throw Error('交付授权已变化')
  const sha256 = createHash('sha256').update(code).digest('hex')
  await writeFile(grant.file, code, { flag: 'wx', mode: 0o600 })
  const submit = () => fetch(api.address + '/v1/projects/' + projectId + '/operations/deliverScript', {
    method: 'POST', redirect: 'error',
    headers: { ...headers, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ instanceId, authorizationId, sha256 })
  })
  const response = await submit() // 只重试 submit，勿覆盖投递文件
  if (response.status !== 202) throw Error('未接收交付请求')
  const { jobId } = await response.json()
  return async () => {
    const poll = await fetch(api.address + '/v1/jobs/' + jobId + '?authorizationId=' + authorizationId,
      { headers, redirect: 'error' })
    if (!poll.ok) throw Error('无法读取交付作业')
    return poll.json()
  }
}
```

## 审阅交付代码

在“运行已有任务”点击“审阅交付代码 · collect.mjs”。独立只读视图显示脚本名、行数、SHA-256 和完整源码，审阅期间隐藏原生网页。可滚动或用 Home、End 定位，选中部分文本复制，也可点“复制全部”。代码获得焦点时 Ctrl+A 只选源码。按 Esc 或“返回工作台”回到原位置。若脚本已切换，返回后重新核对。打开、复制或关闭审阅均不运行脚本，也不授予 Agent 权限。

执行授权需要脚本已经就位。执行前重新核对项目修订、登记目录和文件指纹。原地编辑脚本或更换版本后须重新审阅并授权，不能沿用旧的执行许可。一次性交付不授予执行权限。

## 保留与恢复上一版

脚本更新时保留一个恢复入口，按项目、目录和代码文件指纹查找本版已完成的日常运行。仅采用可复核的同版报告，排除当前页调试、随跑检查失败、脚本运行中变化及未完整归档的记录。完成记录只说明执行状况，业务验收独立判断。若没有已成功运行的保留版，也可以保留静态可读、尚未试跑的上一版，界面明确标注。执行失败、内容损坏和未试跑的新版本不会挤掉已有成功版本。

在“运行已有任务”展开“恢复上一版脚本”，核对版本、摘要、环境或目录与运行提示，点“确认恢复此版本”。先结束并封存未关闭的录制或运行，撤销浏览器任务授权。仅可信桌面可恢复，不能从 Agent、配对工作台或历史详情发起。恢复时重新核对项目修订、所选恢复版本、文件指纹、关联环境及现有登录绑定。失败保留当前登记。成功后恢复入口已使用，当前登录核对要求和历史记录保留，重新加载参数，仍须另行点击运行。曾勾选的执行权限在项目修订变更时要求重新确认。

Agent 交付的版本保存在各自的本机目录。手动登记的外部项目只保留原目录和源文件指纹，不复制整棵目录、依赖或浏览器数据。外部目录被移走、原地覆盖或依赖改变时，BES 无法保证恢复原始运行环境。缺失或指纹不符时拒绝恢复，需找回原文件或重新交付。管理删除、物理清除与恢复登记各自独立。
