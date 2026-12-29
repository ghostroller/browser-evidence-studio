# 在本机 Codex 使用 BES

Skill 提供操作说明，MCP 提供工具。两者可以分别注册。只读用户提供的教程无需启动服务。以下示例适用于本机 Codex 与包含 `start:mcp` 的受信 BES 源码目录，随包 Skill 本身不含 MCP 服务端。

## 加载 Skill

把完整的 `skills/browser-evidence-studio` 目录复制到使用 Codex 的业务项目下的 `.agents/skills/`。也可由用户选择自己的 `~/.agents/skills/`。只选一处，已有同名目录时先比较，保留自定义内容。检查最终路径 `.agents/skills/browser-evidence-studio/SKILL.md` 及同级 `references/`、`scripts/`，不要多嵌套一层。Codex CLI 中输入 `$browser-evidence-studio` 查找，并让它读到本页。没刷新时重启。参见 [Codex Skill 发现规则](https://developers.openai.com/codex/skills/)。

## 连接本机 stdio

1. 在受信 BES 仓库根目录用项目锁定的 Node 24 和 pnpm 执行 `pnpm install --frozen-lockfile`。使用已经打开的目标 BES 实例。需要另起开发实例时，在独立终端用 `pnpm run start:agent`，等应用就绪。从本次可信启动摘要或“连接信息”取得连接文件位置。保留现有实例，不为排错自行重启桌面。
2. 在启动本地 Codex 的进程环境中设置 `BES_CONNECTION_FILE` 为该实例的 `agent-connection.json` 绝对路径。普通任务另从可信交接设置 `BES_AUTHORIZATION_ID`，只做健康检查、使用教程或交付专项授权时不需要它。切换实例或授权后刷新宿主环境并重新连接。不要展示文件内容、把值写进聊天、仓库、命令参数或永久环境变量。
3. 由用户在**受信业务项目**的 `.codex/config.toml` 中配置下表。将 `cwd` 改成已审阅的 BES 仓库绝对路径，保留现有其他设置。无需修改全局配置。若本机只有 Windows 的 `pnpm.cmd` 启动器，按下方 Windows 示例使用固定命令。先用 `Get-Command pnpm` 核对来源。

```toml
[mcp_servers.bes]
command = "pnpm"
args = ["--silent", "run", "start:mcp"]
cwd = "/absolute/path/to/browser-evidence-studio"
env_vars = ["BES_CONNECTION_FILE", "BES_AUTHORIZATION_ID"]
```

Windows 示例，二选一。不要把连接文件、教程内容或网页文字拼入命令。

```toml
[mcp_servers.bes]
command = "cmd.exe"
args = ["/d", "/c", "pnpm.cmd", "--silent", "run", "start:mcp"]
cwd = 'D:\Workspace\browser-evidence-studio'
env_vars = ["BES_CONNECTION_FILE", "BES_AUTHORIZATION_ID"]
```

Codex 启动并管理 stdio 子进程。不要把 BES 回环 HTTP 地址填到 MCP 的 `url`。详见 [Codex MCP 注册](https://developers.openai.com/codex/mcp/)、[环境变量转发与工具限制](https://developers.openai.com/codex/config-reference/) 和[项目配置的信任范围](https://developers.openai.com/codex/config-basic/)。

## 分层自检

在 BES 源码根目录、同一个进程环境中运行。将示例项目 ID 换成可信交接中的项目标识。第一项只列工具并检查健康和能力，第二项可选，只在已获普通任务授权时核对目标项目及授权范围。

```sh
pnpm exec node scripts/check-mcp.ts
pnpm exec node scripts/check-mcp.ts --project "已核对的项目ID"
```

- 退出码 0 表示所选检查通过，1 表示失败，按 stage 和 hint 排查。tutorialTools 与 deliveryTools 仅表示对应工具组是否完整，taskChecked 表示是否核对普通授权。此命令独立启动一次服务端，不读取或改写 Codex 配置。
- 工具启动或发现失败时核对 `cwd`、pnpm、锁定依赖和服务端版本，确保标准输出仅有协议消息。宿主使用 Corepack 时须能访问相同的可信 pnpm 缓存。当前版本应一次列出 27 个工具，名称须逐项相符。旧版仅提供 4 个发现工具、名称重复、目录不完整或存在额外工具时，自检在 discovery 阶段停止。
- 健康检查失败时核对宿主是否继承当前连接变量、实例和进程是否仍匹配。capabilities 阶段会核对工具依赖的 HTTP 操作和授权类型。若清单不全，请核对 BES 实例与 MCP 源码版本。自检不会执行交付、调试或试跑来验证这些能力。
- 任务检查失败时核对项目、期限、撤销状态和余量。教程读取和脚本交付仅使用各自的专项授权，不能用于 `--project` 自检。只用专项授权时，运行第一项即可。不要扫描其他目录或改走 HTTP 绕过拒绝。
- 再在业务项目用 `codex mcp list` 检查配置，在 CLI 会话用 `/mcp` 看实际连接。让 Agent 只调用 `bes_health` 和 `bes_capabilities`，核对可信实例及所需能力，报告连接状态即可。若工具缺失，检查项目是否受信、客户端是否重新加载及工具策略。工具可见不能证明任务已授权，更不能证明脚本通过。
- 用完后由可信端撤销授权，关闭该宿主连接，清除本次临时变量。需要取消注册时仅移除自己添加的表和副本。云端会话不能据此推断可访问本机。
