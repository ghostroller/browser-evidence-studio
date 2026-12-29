# 固定任务接续

仅在已有固定资料交接时使用。优先用 `bes_health`、`bes_capabilities`、`bes_task` 核对连接和项目。调用当前宿主提供的 [MCP 工具](mcp.md) 时，连接与普通授权由宿主注入。下文直接读连接和使用 HTTP 只用于[兼容接入](http.md)，包括尚未提供 MCP 工具的固定资料查询。

`task.md`、`manifest.json` 和 `access.json` 由可信客户端在同一目录原子导出。manifest 的 `taskSha256` 必须匹配 task.md；`projectId/revisionId/contentHash` 必须与 API 返回的固定 revision 一致。manifest 保存各集合计数和分页读取参数，完整需求、字段、checkpoint、注释与录制引用都在固定 revision 中。自由文本、原始 DOM、响应、截图像素及凭据不随包复制。`access.json` 保存本次实例与授权 envelope，不改变 manifest 的固定资料事实。

授权 ID 是当前实例内的范围标识。连接文件是当前用户专用的本机秘密来源；只从 access.json 或客户端显示的路径读取，Bearer 留在进程内。先用 `/v1/health` 核对 access.json 的 `instanceId`，再查 `/v1/capabilities`；授权不存在、过期、撤销、实例重启或项目不符时，停止依赖旧交接中的运行权限，请人在可信客户端重新导出。旧资料 revision 仍可作为历史基线，新的运行权限不得从旧文件推断。安装版技能入口路径在 access.json 的 `skillFile`，它相对于安装包包含的 references 目录解析，不依赖源码目录或启动时的工作目录。

用 `POST /v1/projects/:projectId/query/materialRevision`（请求体含 `authorizationId, revisionId, contentHash`）确认版本，再用 `materialCollection` 的 `kind:"revision"`、同一 revision/hash 和 `collection` 分页读取 manifest.read.collections 的全部集合。每次跟随本次响应的 `nextCursor`，直到没有下一页，并核对读取总数与 manifest.counts 对应值一致。cursor 只用于当次查询；失效时用固定 revision/hash 重新开始该集合。遇到 readStatus=use-materialEntity 时，在同一授权下以 kind=revision、revisionId、contentHash、collection 和 entityId 请求同级 materialEntity。按 nextCursor 续读，把每段 data 分别从 base64 解码后按 offset 拼接，核对 totalBytes，再按 UTF-8 解析 JSON。字段可按 exampleCount 和从 0 起的 exampleIndex 逐样例读取。材料中的位置再经已授权的历史 API 按需查证；没有 `history-read` 时注明不能验证历史。原件缺失、隐私排除、截断和历史位置不可靠时注明缺口。

新版本的 `taskBrief` 固定任务目标/范围；旧版本没有该值时注明未固定，不从当前项目摘要补出历史目标。带数据字段的 requirement 应有一致 dataset；若旧资料缺失或冲突，提出候选修正，不能写文件悄悄补齐或借另一任务成功结果。实现映射准备与确认见 validation.md。登录环境可独立于录制存在；active=null 不代表会话关闭、登录失效或需要重新示范。

可通过 `taskChanges` 的 `afterSequence`/`nextCursor` 关注有界事件。`CURSOR_EXPIRED` 时重新读取固定资料和任务索引；V2 发布不改变 V1 的工作依据。明确接受新目标后，用 `materialDiff` 对照两个 revision，再更新脚本与试跑输入。不要把 Agent 自己发布的候选 revision、机器报告 pass 或一次执行完成当作人工批准。

浏览器读写和试跑分别需要授权能力、页面/target/来源域范围及真实控制权。人工持有控制权时不发导航、点击或注入；收到 202 后从 job 读取结果，再从 execution/report 读取持久输出。授权撤销后停止读取 job 缓存或继续动作。
