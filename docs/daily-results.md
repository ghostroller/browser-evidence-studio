# 08 日常运行与本机归档

## 使用

打开“运行已有任务”，选择项目及可用登录环境，登记信任的脚本目录，核对入口和参数。默认从新页面开始。登录有效性仍需本人确认。可“停止并接管”。“更多工具 → 实现与结果”提供当前页面试跑和固定版本选择。收起工具切回新页面，若已选固定版本，版本选择器保持可见。

“日常运行”按项目列出历史。相邻两轮目录和环境一致时显示记录数差值，输入和代码摘要另列。“当前页调试”单独折叠，不参与对照。旧记录缺少模式时仍列入日常运行。

| 结果项 | 读取依据 | 如何理解 |
| --- | --- | --- |
| 脚本执行 | 本次执行状态 | 完成、失败、取消、中断分别保留 |
| 数据归档 | 与执行对应的归档摘要 | 没有摘要不能推断有零条记录 |
| 随跑检查 | 本次运行报告的 validation.overall | 未覆盖、无检查摘要和检查失败分别显示 |
| 来源核验 | 已选固定报告逐项的 sourceVerdict | 分页未读全不得推出全部通过，机器总评不代替来源结论 |
| 人工判定 | 普通执行的判定记录，或固定报告生成时的快照与后续保存回执 | 追加意见保留既有机器报告 |

固定版结果中心按项目、录制、执行和绑定信息核对归档与随跑检查。点“查看脚本返回与实际输入”可按需读取同次脚本报告。当前脚本目录、最近一次运行和相邻报告都不能补齐缺失身份。只读配对网页不增加桌面脚本报告权限。

启动期间取消可只留下取消记录，未形成报告时不能推断实际执行值。工作线程已运行并保存了带头部参数的报告时，在“查看本次结果”中核对实际输入和默认字段。结束活动运行后用“核对参数后重试”选回原环境和新页面模式。请核对当前参数、版本和入口，再主动启动新的运行。不会恢复旧输入、控制权或执行栈。原目录已换或环境不可用时需重新选择。查看本次结果沿用现有报告入口，固定资料进入固定执行核验。报告与当前项目、执行 ID 和录制 ID 对应且有日常归档摘要时，先列出归档状态、记录数、截图关联、重复、漏项、异常和最多三条可能截断的样例，脚本返回值可展开。未核对的漏项与零漏项分开，样例不可用与空字符串分开。其他脚本仍直接显示返回值。归档计数取自运行时摘要，不代表当前磁盘完整性或业务通过。

## 脚本契约

普通 collect.mjs 或 run.mjs 可选择返回以下 JSON 结构。其他返回值和 workflow.json 沿用原契约。每个项目对应一个任务，脚本版本取执行前指纹。

```js
export async function collect(page, input) {
  return {
    kind: 'bes.records.v1',
    expectedIds: ['first'],
    records: [{
      id: 'first',
      data: { title: await page.title(), year: input.year },
      pngBase64: await page.screenshot({ type: 'png', encoding: 'base64' }),
    }],
  };
}
```

data 必须为 JSON 值。显式 null 存为 JSON null，缺字段记异常。可选的记录 error、顶层 issues 字符串数组及 interrupted 布尔值用于保留部分失败。预期编号须唯一，未提供 expectedIds 时漏项未知。重复按多出的记录计数，保留所有行。截图可选，校验 PNG 签名、块边界与 CRC，未做像素解码。坏图记异常，未保存坏图字节。返回前抛错或被终止时 BES 沿用失败或中断报告，不能恢复脚本尚未返回的内存数据。

## 普通 Node 24

首选[脚本头部和 runStandalone](script-inputs.md)。交付 collect.mjs 及相邻的 bes-runtime.mjs。在独立工作目录执行时，返回 bes.records.v1 自动写入当前工作目录的 daily-results，按入口绝对路径摘要分任务，按入口字节摘要记版本。报告与数据库共用运行编号，报告和标准输出含归档摘要及少量预览，按私有数据处理。普通返回值继续输出 JSON。脚本返回前取消不产生已完成归档。BES 用项目和受管代码指纹标识任务和版本，两端按规范化输入摘要及业务记录比对。

## 自主管理浏览器的调用方式

运行 pnpm run build 后将 .vite/build/portable-runner.mjs 复制到独立项目。由调用者管理 Page、输入和版本指纹，示例中的 root 指向专用本机目录。

```js
import { runArchived, archiveHistory } from './portable-runner.mjs';
const scope = { root, task, version, inputHash, environment };
const summary = await runArchived(scope, () => collect(page, input), signal);
console.log(summary, archiveHistory(root, task));
```

runArchived 为每次调用生成 UUID，保留抛错后再向调用方抛出。取消信号在调用前后检查，采集中需要调用方协作停止。已有返回值可直接调用 archiveResult(scope, result)。archiveHistory 只读列出摘要及无法读取的文件，不能替代内容核验。

BES 使用数据目录下 daily-results，文件相对路径为任务 SHA-256 目录下的运行编号.sqlite。每次独占新建，旧库不迁移。run 保存任务、版本、输入摘要、环境和时间，records 按 ordinal 保存数据和错误，issues 保存异常及漏项，images 按 SHA-256 在本轮去重。可用 SQLite 只读查询对应截图。

```sql
SELECT r.ordinal,r.id,r.content,r.error,r.image,i.png
FROM records r LEFT JOIN images i ON i.sha256=r.image ORDER BY r.ordinal;
```

受管线程在回传前落库，报告只附前三条内容预览（各最多 1024 字符）、图片摘要和最多五条异常示例。仍保留 64 KiB 工作线程返回上限。较大结果需预留内存与磁盘，当前一次事务写入，强制终止可能留下未完成库。脚本与库均只适用于受信任的本机目录，数据库和报告可能含私有信息，请勿提交。
