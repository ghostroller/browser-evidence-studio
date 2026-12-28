# 分割线与页签共享宽度补修 — 2026-10-03

本轮按用户三项布局反馈及补充截图实施；基础提交为`aead5cf8d274788f2560db2d724d02f335be9131`。截图中的真实项目仅用于识别缩进位置，没有操作其账号／应用或纳入仓库。唯一当前入口为[README](../README.md)，本轮替代旧独立存档／实现比例的现行约定，旧交接保留为历史。

## 实现

- `SplitPane`只保存自身布局键；主工作区的三个页签统一读写`workspace`。取消自动扩展和来源往返时恢复其他比例，保持同一资料编辑器挂载。证据弹窗仍有自己的布局键。旧`workspace-archive`、`workspace-implementation`偏好保留兼容，不删旧数据，不再参与界面布局。
- 分割条本体宽度1px，零margin／padding，hover、焦点及拖动只改变线色，没有矩形背景／阴影／ring。绝对定位透明命中层为鼠标8px、触屏20px，布局不为其预留空间；事件仍归separator，保留原生浏览器拖动隐藏与最终bounds恢复链。
- 材料根fieldset不再统一加内边距。标题栏、保存操作、任务目标／共享需求与存档分类横线铺满内容边缘；保存点正文、任务编辑器和存档正文自行保留12px内边距，有意分组的卡片保留边框。实现映射的结构横线同样贴边。
- 原fieldset disabled、unknownEdit及pending／liveIntent的inert边界保持。没有改服务、原件、固定版本、profile、录制或权限语义。
- 替换旧SplitPane自动扩展测试，覆盖共享比例、旧独立偏好不参与、编辑输入／节点不重挂、自动bounds不写偏好及证据窗独立键。两项桌面旅程改为检查共享宽度，原不可变hash、结果身份、故障恢复、溢出与安全停止断言保留。管理布局检查在每次resize后的同一视口切三页签比较，不强推缩放前的磁盘比例；Windows精确视口断言保留。

## 源码与构建身份

最终源码／package／测试和构建17项SHA-256清单位于`output/ui-dividers-20261003/build-identity.json`，交付前重核。Node24.21.0、npm11.19.0沿用现有package／lock；未升级依赖。

| 对象 | SHA-256 |
| --- | --- |
| `src/renderer/style.css` | `70a4720c7029d80f12a4e28948785dbdc5b03a89610aa716cc8a6fa7bd15d280` |
| `.vite/renderer/main_window/assets/index-WbRRRkmN.css` | `7eb79ef0212721ad28ce94a0e32ceef267fb0b4e1d9fb279aa59c071fd77b526` |
| `.vite/renderer/main_window/assets/index-PJbpL--5.js` | `4743e29dae36b0b8410da8da04cd226faaae3d73179016e1fa01f50ab0b6b4ff` |
| `.vite/build/index.js` | `cd3ac14589c805d1ee3c6eb3ff7d319bd41eb81d5689a25478e832b5f5efe5c8` |

## 实际验证

- `npm run typecheck`、`npm run build`通过；最终构建日志`output/ui-dividers-20261003/build-final.log`。既有Vite use-client／sourcemap警告保留。
- `npm test -- test/renderer --reporter=json --outputFile=output/ui-dividers-20261003/renderer-results.json`：28文件184项通过。此运行在最终两处CSS padding／section排除修正之前；最终CSS另由下列界面检查覆盖，未冒称重复跑完整renderer。
- `node test/desktop/launch.js --workspace-layout`：`output/desktop-1790962717789`通过，PID41872，实例`4cf6bdcd-4186-48e4-8139-a0509bf09455`，exit0／shutdown-complete。真实外窗1450×935、1100×760、2100×1100；内容视口按实际窗口装饰与DPI记录。实际资料、编辑／回放、键盘／Tab、滚动及无溢出检查通过。该轮使用最终界面源码／CSS／JS；末次build仅随后更新管理旅程测试helper，workspace测试逻辑与renderer资源未变。
- 最终`node test/desktop/launch.js --result-recovery-journey`：`output/desktop-1790962883927`通过，实际UI创建来源、需求、固定版本、执行及多份报告，来源往返共用宽度、重载、未保存判定隔离、迟到故障／重试和原件／固定版／旧报告hash检查通过。详情与关闭身份在该目录的`result-recovery-detail.json`、`diagnostics/latest.json`。此前`output/desktop-1790962636341`也通过；最终轮覆盖最后CSS修正。
- 正常UI专项：`output/ui-dividers-probe-1790962829851/result.json`通过，PID25764，实例`6dd029e4-2e55-4c7a-8bd6-eb7d53f129f6`，exit0／shutdown-complete。只通过可见控件新建合成项目、环境及打开本地合成站；没有隐藏接口补造资料。鼠标从线旁3px透明区域拖动，左宽434.786→594.696px，三页签各次宽度一致，仅`workspace`偏好写入。重载仍保留。hover线色从light `oklch(.89 0 0)`变为`.48`，本体仍1px、box-shadow为none。1100／1450×900**renderer模拟视口**下五处结构横线边缘误差小于1px，fieldset padding为0、无横向溢出；明／暗截图检查通过。

所有桌面输入串行、各实例使用独立BES_DATA并核对PID／生命周期。现有用户开发实例未操作。原生窗口媒体捕获不可用，workspace证据分别标注renderer与native browser surface，不合成为整窗截图；专项`.renderer.png`只表示渲染器，空白原生区域不代表业务页内容。临时探针、日志、合成资料、截图及构建产物留在ignored output／.vite，不提交。

## 保留失败与未测范围

- 首次workspace检查`output/desktop-1790962390936`在“开始录制”前原生UI焦点超时。未改低检查，随后同测试通过；不能因此称焦点波动已修复。
- 专项`output/ui-dividers-probe-1790962506463`误等不存在的“完成保存点编辑”按钮，探针已纠正；`1790962564904`再次观察到已有`capture`未准备时读取`inspecting`的录制启动竞态，未在布局任务中修改服务或清除失败。最终专项专注布局；真实录制、资料、结果另由完整结果旅程覆盖。
- 最终完整管理旅程`output/desktop-1790962945109`仍失败：外窗设置1100时实际内容宽1087，原精确断言要求1100。未降低该断言或计为通过；停在管理长目录布局，尚未运行其存档阶段。其共享宽度断言已按新约定更新，但完整旅程通过仍未成立。
- 未跑全仓测试、完整双宿主／Node真实窗口、触屏输入、跨平台、真实账号、profile迁移、打包发布、长测、Docker或GitHub CI。界面路径通过不等于用户已接受新交互。

## 接续与启动

从仓库运行`npm start`查看开发界面；重建为`npm run build`。后续先复核本轮源码／构建身份与Git状态，不要沿用旧独立比例规范或把历史长测覆盖到此构建。开始时已有的两个未跟踪JSON结果文件不属于本轮，保持原样；本轮普通规范与交接随源码本地提交，不推送远端。
