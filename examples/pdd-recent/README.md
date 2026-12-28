# 拼多多最近订单 · 只读首屏

用于账户所有者本人在本机临时登录后，查看“全部订单”列表最前面的 1 至 3 笔。复用 Studio 的独立步骤运行器和普通 Puppeteer，参考本机 `pinduoduo-plugin` 的首屏结构与金额规则。没有数据库、分页、详情采集或自动登录。

## 操作

按[环境说明](../../docs/environment.md#安装和启动)准备 Node、pnpm 和仓库依赖，并安装 Chrome。若尚无与工作树匹配的构建，在仓库根目录先运行 `pnpm run build`。

默认 Chrome 路径为 Windows 的 `C:\Program Files\Google\Chrome\Application\chrome.exe`。在其他平台或自定义安装时，先把 `BROWSER_EXECUTABLE_PATH` 设为本机浏览器的绝对路径。PowerShell 使用 `$env:BROWSER_EXECUTABLE_PATH = '本机路径'`，macOS 或 Linux 的 POSIX shell 使用 `export BROWSER_EXECUTABLE_PATH="/absolute/path/to/chrome"`。然后运行以下命令。

```sh
node --test examples/pdd-recent/orders.test.mjs
pnpm run example:pdd-recent
```

1. 在新开的无痕窗口确认是拼多多官网 `https://mobile.pinduoduo.com/login.html`。自行选择登录方式并完成验证。不要把二维码、验证码或凭据交给脚本或发到聊天里。
2. 正常进入首页后，脚本会在当前标签页打开全部订单。若网站导航有变化，可在原标签页进入“个人中心 → 我的订单 → 查看全部”。关掉专用窗口可以取消，等待上限约 10 分钟。
3. 以进程成功退出、步骤状态为 `succeeded` 和回执一致为准。每次使用新的 `output/pdd-recent-*` 目录。该目录由 Git 忽略，真实订单仍属于私有信息，不要提交或公开分享。

## 结果与限制

- `orders.json` 保存列表位置、下单时间（UTC）、首件商品名称、该单商品数量合计、状态、列表展示金额（元）和金额来源。多商品订单不展开其余商品名。缺失字段为 null，金额 0 保留。展示金额优先取 `display_amount`，缺失时回退 `order_amount`。展示金额不证明实际支付。
- 以网站首屏顺序为准，不按时间重排，也不保证未加载的订单中没有更新记录。页面内仅用订单标识或链接检查重复，导出不含订单号、链接、个人资料、地址、二维码或 Cookie。不打开详情，不记录截图或整页内容。
- `steps.jsonl` 只保存步骤身份、时间、状态。`receipt.json` 记录条数、订单文件 SHA-256、构建清单 SHA-256 和文件回读情况。两次页面读取相同只说明样本稳定，不能替代 Studio 的独立来源核验。没有固定任务资料和机器验收报告。
- 登录跳转、非全部订单、列表缺失、空列表、重复标识或无法确认的结构都不会被报告为已成功取得订单。仅在本人授权的场景运行。
