# 拼多多最近订单 · 只读首屏

用于账户所有者本人在本机临时登录后，查看“全部订单”列表最前面的 1 至 3 笔。复用 Studio 的独立步骤运行器和普通 Puppeteer，参考本机 `pinduoduo-plugin` 的首屏结构与金额规则。没有数据库、分页、详情采集或自动登录。

## 操作

按[环境说明](../../docs/environment.md#安装和启动)准备 Node、pnpm 和仓库依赖，并安装 Chrome。若尚无与工作树匹配的构建，在仓库根目录先运行 `pnpm run build`。

默认 Chrome 路径为 Windows 的 `C:\Program Files\Google\Chrome\Application\chrome.exe`。在其他平台或自定义安装时，先把 `BROWSER_EXECUTABLE_PATH` 设为本机浏览器的绝对路径。PowerShell 使用 `$env:BROWSER_EXECUTABLE_PATH = '本机路径'`，macOS 或 Linux 的 POSIX shell 使用 `export BROWSER_EXECUTABLE_PATH="/absolute/path/to/chrome"`。然后运行以下命令。

```sh
node --test examples/pdd-recent/orders.test.mjs
pnpm run example:pdd-recent
```

1. 在交互式终端执行上面的 pnpm 命令。脚本创建独立临时浏览器上下文，直接访问 https://mobile.pinduoduo.com/orders.html?type=0 。已可读取时直接采集。**不连接 BES，不接手示范页，也不会复用普通 Chrome 或 BES 的登录状态。** 新环境通常需要本人登录。
2. 明确遇到登录页或登录失效时，请核对专用窗口是 https://mobile.pinduoduo.com 官方站点，在原标签页由本人完成认证。回到终端只输入 `retry` 再按回车，脚本在同一个临时环境中从全部订单入口重试一次。不要求网站跳到特定首页。不要把密码、二维码或验证码输入终端或交给 Agent。
3. 其他输入、关闭专用页、Ctrl+C、等待确认超过 8 分钟或重试仍要求登录都会停止。关闭临时环境后其中的登录不会留给下次运行。需要重试时请重新启动，按提示在新窗口认证。无交互终端或显式 `pnpm run example:pdd-recent --unattended` 时使用无头浏览器，遇登录直接结束，不挂起等人。
4. 以进程成功退出、步骤状态为 `succeeded` 和回执一致为准。每次使用新的 `output/pdd-recent-*` 目录。该目录由 Git 忽略，真实订单仍属于私有信息，不要提交或公开分享。

## 账号和失败判据

- 可选环境变量 `PDD_EXPECTED_UID` 只接受 1 至 32 位不以 0 开头的数字。设置后，两次读取均须在订单页的 `rawData.userInfo.uid` 确认一致。缺失或不可靠返回 account-unknown，不符返回 account-mismatch。两种情况都停止，不导出 UID。不指定时只能验证订单可读，不能证明是特定账号。
- 首次样本和约 850 毫秒后复读必须一致。中途跳转登录或出现明确失效信号时放弃原样本，重试从头读。未知页面、错误列表、页面变更、部分字段结构异常和重复标识不能当作空列表。
- 仅全部订单首批为空、ordersStore 明确 isLogin 为真、total 为 0、hasMore 为假且可见空态文案匹配，稳定复读后才提示 empty-confirmed。其余空数组为 empty-unconfirmed。两者均非成功采集，退出码非零，不写成功回执。
- 账号、登录和空态判断只在合成页面测试，不能保证真实站点提供这些信号。页面结构变化时请先核查，不根据昵称、头像或环境存在推断账号。不会自动登录，也没有独立登录预检或通用平台层。

## 结果与限制

- `orders.json` 保存列表位置、下单时间（UTC）、首件商品名称、该单商品数量合计、状态、列表展示金额（元）和金额来源。多商品订单不展开其余商品名。缺失字段为 null，金额 0 保留。展示金额优先取 `display_amount`，缺失时回退 `order_amount`。展示金额不证明实际支付。
- 以网站首屏顺序为准，不按时间重排，也不保证未加载的订单中没有更新记录。页面内仅用订单标识或链接检查重复，导出不含订单号、链接、个人资料、地址、二维码或 Cookie。不打开详情，不记录截图或整页内容。
- `steps.jsonl` 只保存步骤身份、时间、状态。`receipt.json` 记录条数、订单文件 SHA-256、构建清单 SHA-256 和文件回读情况。两次页面读取相同只说明样本稳定，不能替代 Studio 的独立来源核验。没有固定任务资料和机器验收报告。
- 登录跳转、非全部订单、列表缺失、空列表、重复标识或无法确认的结构都不会被报告为已成功取得订单。仅在本人授权的场景运行。

## 合成回归

先设置 BROWSER_EXECUTABLE_PATH，再执行 `pnpm exec node --test examples/pdd-recent/orders.test.mjs`。无头测试禁用目标域名解析，全部页面请求由本地合成响应处理。未设浏览器路径时会跳过浏览器用例。此回归不启动 BES 或访问真实订单。
