# 日常操作审查

基线 ab44e5d。按用户影响排列，以下问题均可在合成环境复现。

1. 运行中的结果中心展开后续步骤或数据集，两秒刷新后只剩首页。result-center.tsx 现按各自已读深度从新游标重读，切换执行时清空。展开越多，每轮读取页数越多。
2. 同一界面短暂读取失败后恢复，旧红字一直保留。单独管理刷新错误，成功轮次不清除用户操作错误。
3. Electron 打开查询 media 权限的页面，即使没有请求也提示拒绝并覆盖原提示。studio.ts 仅在实际请求时提示，查询和请求都仍拒绝。

回归见 result-polling.test.tsx 与 managed-browser-controls.test.ts。新增用例修复前失败，修复后两套 18 项通过。后续集成验证另记。

## 集成后复查

本地 main 从 b837fff 快进到 e107f91。ab44e5d 已含订单评测及登录管理设计。git cherry 确认 4f550ee、f7e252b、aaac333、7da7ca0 均已有等价改动。合入 617ebaf 时包含 45b3a85，另合入 43df98e，两侧进度均保留。主目录两份未跟踪 JSON 未纳入版本。

优先级最高的补修是实际环境错位。项目内打开 A 并开始录制，再在下拉框选择 B。app.tsx 原先展示 B 的检查状态，但 studio-core.ts 的 checkEnvironment 和 studio.ts 的 saveProfile 取当前会话 A，试跑也优先用活动录制的环境。现在明确展示已打开的环境和状态，错选时禁用检查、两处保存、开始录制和试跑。选回 A 或关闭会话后再切换。锁定或自动化控制期间也禁用要求人工控制的登录检查。回归见 app-archive.test.tsx。

次要补修是暂停录制后实时页仍写“录制中”。现在跟随 capture 显示，恢复后切回，页面输入锁仍独立。组件回归和双宿主脚本的 Electron 分支均检查两次切换。

## 覆盖与限制

| 日常路径 | 检查方式 |
| --- | --- |
| 项目创建、切换、环境保留、跨项目浏览 | 工作台、管理与存档组件回归，双宿主合成创建，实际持久化不代表登录仍有效 |
| 地址栏、标签目标、控制权、权限 | Electron 合成重定向、同文档跳转、后退前进，组件及服务测试覆盖草稿、切页、过期目标和权限回调 |
| 示范、暂停、恢复、封存、教程 | Electron 实际界面与合成站点，补转提示与导出，教程单测覆盖原音和离线转写 |
| 历史选择、资料、脚本试跑 | 存档组件、双宿主历史来源回读、固定版本和同脚本新站点试跑 |
| 启动取消、停止、核验结果 | 取消及会话测试，结果轮询回归，双宿主通过、失败、无法判定与只读预览 |

推测待验：深分页增加每轮请求数，未做大目录长测。没有用真实账号、实体麦克风、真人录音或真实资料，没有实机逐项点击多标签与自动化取消，没有执行完整桌面长测、Docker 或 CI。双宿主各自入口不同，Electron 专属断言不外推至 Node。功能验证不代表交互认可。

## 验证记录

首轮 e107f91 的沙箱测试因 writer-lock.ts 的 fs.link 受限等出现 52 项失败和 React 告警，正常权限重跑 267 项通过，无告警。双宿主 output/dual-host-1798474361454/result.json 通过。

最终在 e107f91 加本次 app.tsx、app-archive.test.tsx、dual-host/host.mjs 差异上运行 pnpm run check、全部渲染器及浏览器控制和教程测试 268 项、会话和取消等 58 项，均通过。独立工作树 59cb 的 output/dual-host-1798474712920/result.json 两端通过，sourceBuildUnchanged 为真。Electron 清单 4d793ab31d83…，Node 清单 379054fe8a23…。本地证据和产物不入库。

启动时在对应目录用 pnpm run build 后 pnpm run start:workbench。独立 Node 使用 pnpm run build:node 后 pnpm run start:node --dev-cooperative-input。双端验收用 pnpm run test:dual-host "--chromium=C:/Program Files/Google/Chrome/Application/chrome.exe"。
