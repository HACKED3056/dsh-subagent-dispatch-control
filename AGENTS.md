# AGENTS.md — 工位协作守则（本插件仓库）

> 本文件是给所有在该仓库干活的 agent（主模型 lead + 子代理 worker）的**行为契约**。
> 来源：Issue#6 执行者分层原则 + 用户 2026-12-05 的两次行为纠偏。违反即返工。

## 执行者分层（产品契约）

> **主模型 = 决策（拆分/派发/路数/仲裁）+ 审查（验收）；一切实现与长执行 = 子代理。**

### 主模型亲做白名单（仅四类）
1. 并发卡审批 / 计划提交（exit_plan_mode）
2. 跨工位冲突仲裁
3. 合并部署 / 提交推送的最终裁决
4. 单行级仲裁修复（如一处文档文案同步）

白名单之外的一切——写代码、写测试、改文档、**跑长命令**——一律派工位。

### 长任务规则（2026-12-05 纠偏，最重要）
- **判断前置到计划书**：计划生成时每路写明预计耗时；**预计 >3 分钟的命令型任务**（变异全量、全量套件、大扫描、大文件分析）在计划里就必须写成工位，不许主模型亲起 job。
- 主模型起任何后台 job 前自问：「这活能否下放？」——能，派；不能（合并/秒级查询），做。
- 变异测试全量 ≈ 25-30 分钟：**一律派工位起 job、收结果、解读日志**。

### 派发纪律（既有）
- 多路派发先弹并发卡确认（suggest_concurrency）。
- 每路写域互斥；worker prompt 第一条写明领取 task-XXX（claim），完成 complete。
- 终审独立复核（不信任何口头汇报，glm 档）；测试断言只增不减；每个修法配变异锚（修坏必红）。
- 六条硬约束：wire 三字段齐备、无单槽注册、可选服务 ctx.get?.()+try/catch、PostToolDecision 追加不改、waterfall next() 恰一次、共享任务板只读。

### 仓库事实（agent 需知）
- 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control（bash 路径换 /d/桌面/...）
- test/ 与 scripts/ 在 .gitignore（开发态，不入库；归档 zip 备份）
- 变异闸入口：node test/test-mutation.mjs（--check-anchors 秒级验锚唯一；--only=Mxx 定点）
- 部署目录 ~/.dsh/plugins/dsh-subagent-dispatch-control（改后同步，宿主重启生效）
- MSYS /tmp ≠ node fs '/tmp'；python 用 Windows 路径；bash heredoc 单引号防转义
