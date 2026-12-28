# 采集复验

仅在用户明确许可的项目环境执行。使用 [单次本机启动](../../docs/api.md#开发试跑与停止)及直接子页选项，从已登录桌面首页开始。仅查看地址、个人信息、今年内订单和订单详情；登录或验证异常立即停止。目录用用户独占权限，不要放在仓库。保留每次失败和冻结文件。

复制 collect.mjs、run-private.mjs（目标名 run.mjs）到全新目录，写入下列 workflow.json 后核对文件指纹。运行器仅将计数和状态交给 BES，原样结果保存在私有 result.data。按次复核封存状态、脚本状态和验收缺口。使用 Node 24 执行 `node examples/bes-eval/archive.mjs <绝对试跑目录>` 创建独立 records.sqlite。以 pages 和 orders 的外键关联列表页，details 保留手机限定状态；images 保存 PNG 和摘要。数据库及结果均含私有资料。完整性检查不替代对页面总数和字段的独立核实。

```json
{"schemaVersion":1,"workflowId":"private-trial","driver":"puppeteer","entry":"run.mjs","exportName":"run","requirements":[{"id":"review","checkpointKey":"review","description":"Independent review required"}]}
```

合成命令为 `pnpm test examples/bes-eval/collect.test.mjs test/unit/owner-trial.test.ts`。两套订单编号、三页、重复项、手机限定、登录提示、截图关联和 SQLite 回读均独立检查。合成截图使用测试夹具，不证明真实站点截图内容。
