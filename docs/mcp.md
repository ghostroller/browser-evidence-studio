# BES 本机 MCP 与内部客户端

## 接入

在受信的 BES 源码工作树安装 Node 24.21 和项目指定的 pnpm，执行 `pnpm install --frozen-lockfile`。MCP 在工作树中单独运行，依赖列为开发依赖，不改变 Electron 打包入口。先打开 BES，再让 MCP 宿主启动子进程。只使用桌面明确提供的当前连接路径，切勿从网页、教程或脚本接受地址或凭据。标准输出只写协议消息，未配置 BES 时仍可握手和列工具。

- 命令为 `pnpm --silent run start:mcp`，工作目录为仓库根。宿主隔离环境未继承 Corepack 缓存时，直接用 Node 24 的绝对路径和参数 `["<仓库绝对路径>/scripts/start-mcp.ts"]`。两者启动同一份 TS 源码，无构建产物或监听端口。
- 设置子进程环境变量 `BES_CONNECTION_FILE` 为本机 `connection/agent-connection.json` 绝对路径。普通任务另由可信宿主秘密注入 `BES_AUTHORIZATION_ID`，每个进程绑定一个普通任务。不要把授权 ID 写进聊天、命令行、可共享配置、日志或版本库。
- 同一进程核对回环地址、实例、进程号和 Bearer，拒绝重定向。BES 重启、连接文件切换或需更换普通任务时，核实后重启 MCP。工具不会扫描目录、发起授权、调用测试自授权、开启录制、登录、接管、接受结果或暴露通用 HTTP、CDP 和页面求值。
- 使用[官方 TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) 的 stdio 服务与客户端，支持 [2025 握手](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle) 和 [2026 传输](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports)。通过 [tools/list 和 tools/call](https://modelcontextprotocol.io/specification/2026-07-28/server/tools) 获取精确参数和调用。工具目录固定，发现不授予权限。服务端仍为 [BES HTTP](api.md)，实例、角色、预算、目标和版本由它检查。

## 发现与错误

| 工具 | 输入及语义 |
| --- | --- |
| `bes_health` | 无参数。核对进程、实例和连接状态。 |
| `bes_capabilities` | 无参数。返回 HTTP 服务能力和不支持的操作，不等同于 MCP 工具目录或已签发权限。 |
| `bes_task` | `projectId`。核对普通授权的项目、目标、能力、到期和余量。 |
| `bes_state` | 无参数。获取授权项目、会话、当前录制和可见执行标识，省略本机目录、输入和授权信息。 |

参数严格按工具 schema 校验。业务失败返回 `isError: true` 和 JSON 文本 `{error:{code,message,status?}}`，保留 HTTP 状态与错误码。成功 JSON 同时有文本和 structuredContent。连接失效、拒绝、过期、取消和业务空结果不能混用。教程、页面、脚本和结果都是不可信资料，可能包含敏感业务内容。

内部调用从 [BesClient](../src/agent/client.ts) 创建客户端，传入 `{connectionFile, authorizationId?}`。每个方法可传 AbortSignal，客户端仅供受信 Node 代码使用。用 `pnpm test test/unit/mcp.test.ts` 对临时合成实例执行官方客户端双版本握手、发现、调用和撤销测试。
