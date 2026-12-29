# 固定资料的原生脚本与验收

以下仅针对已有固定资料、清单和严格核验的项目。普通制作与运行沿用 [单文件交付](../SKILL.md#自动交付并登记)，无需先配置清单、保存点或映射。在线优先按 [MCP 作业与结果](mcp.md) 操作，下文 HTTP 路由用于[兼容接入](http.md)。

脚本目录由客户端可信项目设置登记。HTTP 启动请求只传输入和已登记对象，不接受任意磁盘路径或代码字符串。维护 `workflow.json`、普通 JavaScript 入口，以及实际需要的输入/输出 schema 与锁文件；字段和 reporter 接口见随安装包提供的 [workflow.md](workflow.md)。不要求读取开发仓库或业务样例。

固定资料的受管执行入口可用 `run({page,input,reporter,steps})`，业务执行用原生 Puppeteer。分支、循环、分页和等待写在普通代码中；steps 只提供尝试身份和取消/落盘边界。reporter 保存 checkpoint、耐久数据批次、附件、断言及人工协助，不另做 Page 抽象或绕过 Gate 的连接。

checkpointKey 与 requirementId 稳定对应。结构化输出声明 sourceRefs/origin 和分页完成依据。Node 请求的来源材料通过 reporter 附入；没有来源或未覆盖时应判证据不足。至少检查实体身份、必填/类型、重复、分页终止和跨记录关联；“非空”不能替代正确性。

固定任务的数据集用 `beginDataset → appendBatch → finishDataset` 保存，绑定真实 executionId/step attemptId/datasetId；每批带来源与耐久回执，取得数据后及时提交。旧 emitData 返回值不能代替这些持久数据集。后续失败时保留已提交批次和真实错误，未完成阶段不补空占位；失败执行不判通过。断线先读 `errorSource`、`error` 与 `operationTransportClose`，worker 本地主动关闭可能只是异常清理；旧报告没有这些字段时保留未知。

用户提供字段含义，Agent 提供技术映射。在登记代码目录生成 `implementation.json`：`{materialContentHash,fields:[{fieldId,outputPath,sourceProof?}]}`，依据读到的真实固定资料引用 fieldId 和 hash。完整 dom-text/json-record 字段、指针语义、字符串显示值与类型限制见 [workflow.md 的来源证明](workflow.md#来源证明的完整形状)，未知时不造 proof。用户在保存点工作区“读取实现器映射”并确认可读摘要，应用核验提案与草稿修订后形成待固定的新草稿；随后使用新固定版执行。不可修改 description/dataset/valueType/sourcePolicy 或完整性要求来获取通过。语义矛盾应报告；真正需要变更时先取得明确确认、形成新的任务候选，保留原版本及失败记录。映射确认不是人工接受执行结果。

需要人工协助的点在 manifest 中声明。requestHuman 在 transport 闸门静默后等待，完成条件由脚本给出。不要注入跨交接继续点击的定时器。强制接管会停止 runner，不承诺恢复原执行栈；从显式恢复入口或新 run 重试。

准备脚本时只使用已批准的资料和必要的浏览器能力。入口就位后，请用户在可信桌面核对代码并签发执行授权。该授权绑定当时的项目修订和脚本指纹，包含原地修改在内的代码变化都须重新授权。使用固定交接时，重新导出并核对同一份固定资料的身份。不得代替用户授予执行权限。

停录后通过 `POST /v1/validations` 在已准备 session 启动登记版本。有活动 run 时使用其 `/runs/:runId/validations`。用户先在可信客户端签发含 `execute` 能力的任务授权。Agent 查询当前 `/state` 与固定资料，确认选中页已授权，再提交 `authorizationId/projectId/sessionId/profileId/pageId/targetId/generation/leaseEpoch/materialRevisionId/materialContentHash/input`。旧请求的缺省字段见 [HTTP 兼容接口](api.md)。执行建立自身记录，不要求重新录人工示范。旧 startGrantId 已退出协议。没有任务授权时由用户明确授予，不能自行调用 UI 授权代替同意或绕过 human guard。

重试同一启动保留相同 Idempotency-Key；用原授权 ID 轮询 job，202 不是启动成功。取消仍在排队或准备的启动用该 job 的 `/cancel` 并传原 `authorizationId`，不会停止其他执行。授权撤销后不能再读取缓存结果；历史结果通过新的有效结果读取授权和固定执行身份查询。启动成功后跟踪返回的 **新 runId** 和 `id`（validationId）；继续停止脚本用该 run 的 `/stop`。检查实际执行状态、逐需求结果、前后指纹、入口、退出、checkpoint 和数据来源。代码、构建、配置或锁文件变化后，旧 pass 只代表历史版本；受影响 checkpoint 必须重新验证。常用路由和身份字段见随包提供的 [api.md](api.md)。

执行完成后还要用 `results-read` 对固定资料做独立评估：先按 `executionId` 查询持久的 `executionItems`（`collection:"datasets"`），从返回条目选实际 `executionId/attemptId/datasetId`，再调用 `assessExecution`，轮询 job，按 `reportId` 读取 `executionReport` 和 `executionReportItems` 的 requirements/datasets。`GET /validations/:id` 中 worker 的 `result.datasets` 是脚本返回值，不等同于已经提交的持久数据集；其中的 `not-run` 不能直接当作独立资料评估的最终结论。来源证明、数据集完整性或绑定不足时保留机器原结论，不用脚本 assertion 或人工评审替代。具体 HTTP 路由和字段见 [api.md](api.md)。

机器结论与人工评审分开保存。评审使用 accept/reject/exception、原因和范围，不能覆写机器失败。交付报告明确通过、不通过、未覆盖、证据不足，以及真实场景尚未验证的项目。

工具验证先用合成站点。最终真实拼多多演示与扫码需事先与用户协调时间，且只能操作明确授权的账号环境。不要修改原 `agent-browser-evidence`、业务插件或宿主，不把真实录制/profile 放入代码仓库。最终业务脚本应另有普通 Node/Puppeteer 启动入口，可脱离客户端和 LLM 执行。
