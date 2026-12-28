# UI 间距与文字选择补修

日期：2026-10-03（Asia/Hong_Kong）。起点 `dfc3098869a50917f5ae3b8bade490f209d8160b`，即 10 月 1 日前端恢复与阅读布局交付；当前架构和产品行为继续沿用既有规范。

## 实现范围

- 注释编辑／移除、任务目标入口、撤销／解除绑定确认、实时选择与采集恢复、只读版本返回、字段例证采用明确的动作布局。按钮组复用 8px gap 并允许换行，正文与操作保留纵向空间。
- 补齐浏览器上下文条、结果来源返回区、验收摘要、结果批次／报告按钮组、字段与来源入口，以及存档只读提示、保存点来源和工作副本差异按钮的间距。
- 按钮、页签、折叠开关、状态徽标、固定工具标题和普通表单标题不可选中。移除 Label 原有的整体 `select-none`，避免禁选业务需求复选框文字；输入、文本域、代码／JSON、连接地址／文件、参数说明和资料正文保留选择能力。
- 未修改动作回调、disabled／inert、目标身份、权限、取消边界、原件、固定内容或 profile 存储语义。无依赖升级。

## 源码与构建身份

交付源码为本交接所在提交中的六个 renderer 文件；运行证据由下列文件 SHA256 绑定。本地清单见 `output/ui-spacing-20261003/build-identity-delivery.json`，共 13 项源码／package／构建文件。

| 文件 | SHA256 |
| --- | --- |
| `src/renderer/style.css` | `d20b08cdc4cddda7edd3e01dfd3353cbdcc0f9482f3ab956b1a79aaabbe90dae` |
| `.vite/renderer/main_window/assets/index-CI3b7dZi.css` | `858c6b6aefd85fb17c6217696be157d88602f07472ee8abfbb95e3d5f4a7fb2c` |
| `.vite/renderer/main_window/assets/index-CnTEfltJ.js` | `96933846bef733b8d144db5c1239ef8c864d3ac60ff1c4547b6eb44620c65c65` |
| `.vite/build/index.js` | `062735fc1c7d38a28247d2a20d3c2bb799754a6e84e6b1a6ffacb386ab274c16` |

Electron 主入口与上一轮相同，因为交付只修改共享 renderer；renderer 产物已重新构建，不能沿用旧界面验收。

## 实际验证

Node／npm 为 `24.21.0 / 11.19.0`，与 package／lock 一致。定向回归在实际界面验证前执行；桌面测试串行，全部使用新建的独立合成数据，不接管已有开发窗口。

| 检查 | 结果与证据 |
| --- | --- |
| typecheck、build | exit0；`output/ui-spacing-20261003/typecheck-final.log`、`build-delivery.log` |
| 全 renderer | 28 文件、184 项通过；`output/ui-spacing-20261003/renderer-results.json`。之后仅补充静态标题禁选及结果动作组纵向 margin，最终界面检查覆盖同一 JSX 和最新 CSS |
| 真实窗口 workspace-layout | `output/desktop-1790960520417`；PID43360，passed=true，shutdown-complete、exit0。1450×935、1100×760、2100×1100 外窗下编辑、回放、焦点、Tab、滚动与溢出检查通过；实际内容尺寸单列，未将外窗尺寸写成视口尺寸 |
| 真实结果恢复旅程 | `output/desktop-1790960913319`；PID23176，passed=true，shutdown-complete、exit0。正常 UI 产生固定资料／报告并覆盖报告切换、人工判定、来源往返、阅读布局及原件／旧固定版／报告不变 |
| 间距、选择与存档 UI 探针 | `output/ui-spacing-probe-1790960975684/result.json`；实例 `48301cae-74b2-4372-b0bf-1f90319a6ecb`，PID41492，passed=true、exit0。正常 UI 创建项目、环境、保存点、注释和固定版本；正文与连接代码实际拖选、输入 Ctrl+A、注释／任务／撤销／版本只读／来源／副本按钮组实测约 8px，亮暗主题均检查。1100／1450×900 为 renderer 视口模拟，真实外窗尺寸另由上项覆盖 |

根已目视检查新构建的窄视口注释、撤销确认、存档与暗色截图，并完成两份独立只读源码审查。截图均为实际 renderer；原生网页 surface 不包含在 Puppeteer renderer 截图中。workspace-layout 的整窗媒体截图超时，按现有脚本保留标明来源的分离 surface，未声称完整整窗截图。

## 保留的失败与限制

- 初始拖选探针使用 Electron 未实现的 `Browser.getWindowForTarget`，随后一轮把同行但高度不同的文字／按钮误算为纵向相交；修正探针后重跑通过。失败根为 `output/ui-spacing-probe-1790960207906`、`1790960291359`，保留原记录。
- 完整 management-archive-journey **本轮未通过**：原脚本在 Windows 设置外窗 1100 后要求内容视口也是 1100，实际为1087。临时尝试内容尺寸、舍入容差与有界校准仍遇到175%缩放下的高度结果，最终撤回全部测试脚本修改，保留原断言。失败根为 `output/desktop-1790960552932`、`1790960632483`、`1790960754480`、`1790960840187`。不把正常存档专项探针当成完整管理旅程通过。
- 较早合成探针 `output/ui-spacing-probe-1790960331444` 的录制启动曾显示 `Studio.state` 读取尚未初始化的 `capture.inspecting` 报错；该服务源码未改，最终两次探针没有该提示。本轮只记录，不宣称修复或完整录制竞态验收。workspace-layout 退出期间另记录 closing UI sender 的403，正常关闭结果仍为exit0。
- 未跑完整仓库单元、双宿主、独立 Node 真实路径、长测、跨平台、真实账号、打包、Docker或GitHub CI。功能和视觉检查通过不替代用户对间距体验的认可。

## 启动与复验

日常启动：`npm start`。构建／定向复验：

```sh
npm run typecheck
npm test -- test/renderer
npm run build
node test/desktop/launch.js --workspace-layout
node test/desktop/launch.js --result-recovery-journey
```

本轮进度入口为 `docs/README.md`。开始时两个未跟踪的历史结果 JSON 原样保留，不混入本轮提交；普通任务规范、交接与进度文档随源码提交，日志、合成 profile、录制、截图和构建只保留在本地 output／.vite。
