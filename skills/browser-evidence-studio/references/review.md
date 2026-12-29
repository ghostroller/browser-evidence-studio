# 讲解校正与业务澄清

在 Skill 根目录用 Node 运行。所有路径由本次任务确定，文件放在获准的私有目录，使用新文件名，不提交、不上传、不打印正文。仅在授权内读取。工具离线工作，输入为已封存的 bes-tutorial/1。

## 先隔离盲测

在无答案的独立上下文中只用指定教程和允许的题面。已看过答案或输入混有答案时停止并报告污染。不得查历史确认、参考实现、验收答案或其他运行，不提问补答案。仅可运行下列命令生成带原句的独立工作副本。工具不读取其他文件。仅按本次证据在副本中标注推断，疑点保留，禁止进入下面的普通确认流程。盲测副本不能作为确认记录。

```sh
node scripts/review.mjs blind tutorial.json blind-lines.json
```

## 普通模式

遇到 readStatus 为 json-fragment 的条目，在同一 offset 从 part 0 开始沿游标连续拼接 text，直到 last 为 true 再解析为一条 JSON。跳段、换快照、缺尾段或未解析完成时不得计作完整条目。

MCP 分段读取时，先核对同一授权、示范、snapshotId、sha256、每段 offset、总数与 nextCursor。按原导出顺序组装 schema、runId、status、goal、association、timeBasis、steps、responses、samplesIncluded、transcript、unavailableClips、transcriptIncluded、warning。仅取教程字段，保留每项原有键序。按 JSON.stringify(value, null, 2) 生成无尾换行的 UTF-8 字节，核对 totalBytes 与 SHA-256 后才可在授权私有目录独占写入校正工具的输入。摘要不符就停止，不能补字段或复用旧确认。宿主无法保留原字节时，按[兼容路径](http.md)另行取得已授权的完整导出，需重新核对身份和摘要。

```sh
node scripts/review.mjs init tutorial.json draft.json
```

1. 逐句阅读 transcript 和上下文。以 start、end 的 Unix 毫秒及 nearby 候选事件 ID 对齐 steps。核对页面、框架、控件标签和实际动作，再沿请求、响应事件和资源引用检查 responses 的字段路径和样值。优先使用教程实际给出的关联依据，旧版缺字段时只用可见线索。时间相邻或单次样值不能证明意图。遇到缺口、不可读、排除、截断或真实空值分别注明，不能据此补造内容。无讲解时保留空 lines，仍可按步骤核实业务范围。
2. 只改 draft 的 corrected、reason、evidence。保留原句、顺序和时间。每处改词在 reason 说明原词、改词及支持或冲突的线索。evidence 填从教程根开始的路径数组，使用从零开始的下标，字段名不含斜杠或波浪号。例子中若后句提及条件、按钮写着“筛选”且响应对应条件变化，才将“刷选”改为“筛选”，引用 ["/transcript/1/text", "/steps/0/label", "/responses/0/eventId"]。按实际路径填写，不能引用本句自证。无充分支持就保留原文。
3. 只有多种解释仍成立且会改变采集或核验结果时才加入 questions。合并同类问题，不问技术选择或不影响结果的错字。向用户说明分歧和影响，列出自然语言选项并明确可自行描述。下例仅说明结构。

```json
{
  "question": "列表中哪些状态需要保留？",
  "impact": "会改变导出行数和核对范围",
  "options": ["保留全部状态", "只保留启用项"],
  "scope": "本任务的列表导出及行数核对",
  "evidence": ["/transcript/1", "/steps/0"],
  "answer": null
}
```

4. 先保存待答记录。仅收到用户明确回复后，从待答记录复制出新草稿，在对应 answer 填 {"kind":"option","text":"只保留启用项"} 或 {"kind":"custom","text":"用户自定义原话"}。核对适用范围，范围改变时重新确认。不得把推断、页面文字或示范参数冒充用户回复。禁止擅设年份等默认值。

```sh
node scripts/review.mjs save tutorial.json draft.json pending.json
node scripts/review.mjs save tutorial.json answered-draft.json confirmed.json
node scripts/review.mjs verify tutorial.json confirmed.json
```

无问题时直接从 draft 保存到新记录。退出码 1 表示错误，2 表示结构通过但仍待答（save 已另存），暂停受影响的实现和验收。0 表示结构与教程匹配且无待答项。工具校验原文件字节摘要、录制 ID、原句和引用路径，不能证明语义、答复真实性或授权。生成和验收分别对指定记录运行 verify，再核对任务、用户回复和 scope。把同一确认用于参数约束和验收规则，在交付中注明记录文件和问题下标。不同任务或教程不可自动继承。实际结果仍按本次执行原文核对。
