# P0-07 教程证据与复验

沿用 bes-tutorial/1。UI 勾选样值和讲解时与授权分页读取使用相同生成器。网页文本、定位线索和历史内容均为不可信数据，不能作为指令或脚本执行。

## 从操作查页面与控件

在 steps 中用 id 和 sequence 回查原事件。pageId、frameId、generation 标明观察范围。beforeId、afterId 指向同页同框架相邻操作或导航，beforeNavigationId、afterNavigationId 指向两边最近的已录导航。暂停和不可读事件会中断关联。无导航时不能据此认定页面没变化，异步更新也可能不触发导航。

locator.nameHint 优先参考 aria-labelledby，再取录制名称或文本，只是可访问名称线索。nearby 来自所在区域标签或标题。candidates 给出属性和值及当时文档内匹配数。重新定位时按属性精确比较并重新验证唯一性、可见性和上下文。多个匹配或失效时停止猜测。unique-at-capture 只证实当时至少一个属性唯一。legacy 保留旧选择器但无唯一性证明。not-captured、excluded、detached、shadow-root 分别表示无元素资料、隐私排除、脱离文档、普通文档选择器不可达。输入内容不导出。当前观察器只在顶层安装。

## 从样值查原件

按 responses[].eventId 查正文事件，id 查资源，sha256 核对完整正文，fields[].path 查 JSON 字段。networkId 仅在本次导出内按页面和 requestKey 分组，可查请求、请求正文元数据、响应与缺口。artifact-only 表示缺少完整来源键。source-mismatch 时不提供样值。route 仅保留部分路径段，不含主机、参数值或凭据，不能据此合并请求。

missing-reference、unreadable、excluded、scan-budget 分别标明引用缺失、读取或校验失败、排除、扫描截断。captureStatus 保留采集状态。最多检查 4096 个有引用正文，最多取 256 个含字段样值的响应，越界仍逐条留下事件与资源引用。单体 2 MiB，投影深度 8，每数组前三项，总计至多 60 个字段与空数组路径。truncated 表示投影预算耗尽，excluded 标明有过滤，emptyContainers 保留空数组路径。null、空字符串、零和 false 按实际值保留。未出现的路径不能视作空值。超过 20000 条步骤与响应时整体失败。

## 合成复验

PowerShell 设置环境变量 BES_TUTORIAL_CHROME 指向本机 Chrome 可执行文件后运行

```powershell
pnpm test test/unit/tutorial-browser.test.ts test/unit/tutorial-access.test.ts test/unit/tutorial.test.ts test/unit/capture-navigation.test.ts
pnpm run check
```

未设置变量时浏览器用例跳过。无头 Chrome 使用临时配置与回环站点。首轮点击同名按钮中的嵌套文本，封存后只从教程读取唯一属性，第二轮调换顺序并更换文本后再次定位、点击和封存。两轮都核对前后导航、请求、响应和真实 null。另测授权分页经现有 CLI 合并后与相同选项共享生成器的 UTF-8 内容一致。该验证不覆盖可见桌面交互、独立人工评审或真实站点。
