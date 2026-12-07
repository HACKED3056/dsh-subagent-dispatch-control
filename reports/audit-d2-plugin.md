# D2 插件层审计报告：全部闸门与提示机制盘点与支撑缺口

> 工位：D2（插件层）｜任务：task-17｜方式：只读源码盘点（不运行、不改码、不部署）
> 审计快照：工作树 2026-12-06 23:29（HEAD `fd2f530`；工作树含未提交改动：AGENTS.md 新增暂停条、lib/workflow-plan.mjs 工位A 未接线构件——本报告行号以该工作树为准，后续批次可能漂移）
> 写域：仅 `reports/audit-d2-plugin.md` 一个文件；`lib/`、`test/`、`AGENTS.md`、`README.md`、`docs/`、`update.md` 全部只读。
> 审计对照基准：`AGENTS.md` 共 47 行（规则编号 AG-01～AG-24，按出现顺序编号，D1 工位若拆分不同以汇总工位统一为准）。

---

## 一、结论

### 1.1 机制盘点总量

本插件（`dsh-subagent-dispatch-control`，cordis 条目 id `subagent-route-badge`）的装配入口在 `lib/index.js`（只读面 `installReadSurfaces` + 拦截面 `installGates`，`lib/index.js:114-115`）。全量盘点得 **22 项闸门/提示/可见性机制**（均带源码证据见第二章）：

| 强度 | 数量 | 机制 |
|---|---|---|
| 硬闸拦截 | 4 | M01 并发确认闸、M03 plan-first 计划闸（流程闸，经 M01 闭环生效）、M04 进度面板闸、M05 派发硬闸（共享任务） |
| 软提示与引导 | 10 | M02 确认卡、M06 放行回执、M08 修2 注入跳过提示、M09 W6 三件套提示、M10 提醒收件箱、M11 B′/D 执行者分层提醒、M12 完成即记录提醒、M15 `/dispatch` 命令引导、M18 系统提示、M22 启动恢复检查 |
| 仅可见性呈现 | 4 | M07 check 自检报告、M13 卡死看门狗（仅宿主日志）、M16 计划结构树、M21 台账/面板投影 |
| 纯记事（无消费面） | 1 | M17 计划模型档缺失软提示（写入批准条目，当前无任何渲染方） |
| 能力型工具/注入 | 3 | M14 `send_interrupt` 三通道、M19 档位绑定注入与 `/tier`、M20 自动路由注入 |

关键机制证据锚点：并发闸 `lib/gate.mjs:542-663`、`lib/gate-state.mjs:340-373`；派发闸 `lib/dispatch-gate.mjs:856-1161`；进度闸 `lib/todo-gate.mjs:1651-1670`；计划闸 `lib/plan-gate.mjs:417-473`；提醒收件箱 `lib/notice.mjs:608-819`；B′/D `lib/notice.mjs:1181-1244`、`1582-1630`；注入提示 `lib/inject.mjs:297-397`；三件套 `lib/tools.mjs:935-954`；`/dispatch` `lib/dispatch-command.mjs:167-230`。

### 1.2 对 AGENTS.md 的覆盖率（核心结论）

AGENTS.md 24 条规则中：

- **强对应 1 条**：AG-16（多路派发先弹并发卡）——有硬闸（M01）+ 确认卡（M02）+ 系统提示（M18）+ 计划批准（M03）+ `/dispatch`（M15），是本仓库文档与插件配合最完整的一条。
- **部分对应 8 条**：AG-01/AG-02/AG-03（执行者分层）只有 B′ 软提醒 + 契约句 + 面板可见性；AG-07/AG-08/AG-09（派发工具纪律/模型档）只有 check 报告、修2 提示、回执模型档行等**软提示或可见性**，没有硬拦；AG-10（暂停叫停）有工具面但没有触发面；AG-17（写域互斥/领取纪律）只有"共享任务存在"硬闸 + 提醒，没有写域交叠校验、没有 prompt 首条校验。
- **无插件对应 15 条**：其中 **9 条属"能机检但当前没做"的候选**（AG-04 长任务前置、AG-05 后台 job 自问、AG-06 变异全量派工位、AG-11～AG-15 变更日志五条、AG-23 部署对账）；其余 6 条（AG-18/19 开发流程纪律、AG-20/21/22/24 仓库事实）不属于插件运行时职责，其中 AG-18/19 实际由仓库测试与变异闸（`test/test-mutation.mjs` 等，非插件）承担。

逐条判定表见 2.4(a)。

### 1.3 关键发现（F1～F10）

- **F1（B″ 现状已实现，不是缺口）**：Issue#6 的 B′"该派不派"检测与 D"派发断流"提醒**已落地**在 `lib/notice.mjs:1181-1775`：每回合白名单外写操作 ≥3 次且板上有未领任务 → 下一 post-execute 注入提醒（`HANDS_ON_WRITE_THRESHOLD=3`，`lib/notice.mjs:1226`），并置面板 facts 键 `teamPreflightLeadHandsOn`。属**事后软提醒**，不是派发前硬闸；写操作识别是近似口径（`ops_bash` 只有 command 也算，`lib/notice.mjs:1206-1215`、`1264-1268`）。
- **F2（暂停叫停：工具面齐、触发面零）**：`send_interrupt` 三通道（宿主硬停 + 中断标志 + 消息）与子代理侧"立即收尾"前置提示齐全（`lib/tools.mjs:3301-3350`、`lib/dispatch-gate.mjs:743-786`、`1113-1142`），台账有 interrupt 行（`lib/interrupt.mjs:204-213`）；但插件**不感知"用户暂停/中止"意图**：5 处 `session/event` 监听中 4 处只看 `turn/start`/`todo/write`（`lib/gate.mjs:510-527`、`lib/todo-gate.mjs:1373-1398`、`lib/dispatch-gate.mjs:874-879`、`lib/notice.mjs:1633-1642`），第 5 处（`lib/stuck.mjs:531`）只看子代理会话的任意事件以刷新"最后进展时间"；**没有任何一处消费 `user/message` 或 `turn/end` 的暂停语义**，系统提示也没有"用户暂停→先叫停"这一句（`lib/services.mjs:246-274`）。AG-10 完全靠模型自觉。
- **F3（变更日志纪律：零插件支撑，但机检可行）**：`lib/` 内无 `update.md`/git/子进程引用（grep 0 命中）；但插件能看到 lead 的 `ops_bash` 命令原文（`lib/notice.mjs:1264-1268` 已用 `args.command`）且有 `node:fs` 权限（`lib/notice.mjs:9-10`）。"执行了 git commit / 部署同步"是**可机检事实**，"该 commit 是否改了 update.md"需 git 事实或 `.git` 解析（代价高、误报大）。当前两者都没做。
- **F4（W3 计划模型档缺失提示是"纯记事"）**：`isModelTierMissing` / `PLAN_MODEL_TIER_NOTICE` / 批准条目 `modelTierNotice` 都实现了（`lib/plan-gate.mjs:342`、`356-365`、`451`），但全仓（含 `client.js`）没有任何消费方渲染它（`grep modelTierNotice` 仅命中 plan-gate、测试与报告）。该软提示当前**对模型不可见**，等于未生效——这是"机制存在但无可见面"的实现缺口，需 lead 裁决接线。
- **F5（双轨漂移面广）**：共 20 项机制/子机制在 AGENTS.md 没有机制声明（2.4(b)），其中 8 项连 README/docs 也没有（提醒收件箱、B′/D、卡死看门狗、修2 提示、放行回执、计划结构树、并发偏好、owner 补记）；另有 1 项（计划模型档提示）是"文档有契约句、机制无可见面"。插件与 AGENTS.md 已形成"代码先走、文档滞后"的稳定漂移。
- **F6（最完整的硬闸只有并发/进度/共享任务三道）**：所有能被**强制**的纪律都集中在"派发前"；"派发后行为纪律"（核对回执、叫停重派、暂停叫停、变更日志、终审档位）100% 是软提示或零支撑。
- **F7（模型档三件套只有提示，无强制）**：AGENTS.md L24 要求的 provider/model/reasoning_effort 三件套，插件侧只有 check 报告 problems（`lib/tools.mjs:935-954`）、工具描述与参数说明（`lib/tools.mjs:1029-1046`、`1129-1131`）；官方"路由变化清 effort"陷阱只在模型主动调 check 时才被看见。
- **F8（"写域互斥"没有机器校验）**：派发闸只要求"存在可领取任务"（`lib/dispatch-gate.mjs:1014-1023`），拦截文案要求 write_scopes 不重叠（`lib/dispatch-gate.mjs:605`），但既不校验两两交叠，也不校验 worker 实际写入是否越界；任务描述层面的"同文件被多单元共同写入"只进评分报告（`lib/concurrency.mjs:2073-2094`、`2110-2119`）。
- **F9（启动恢复检查是"按需"不是"自动"）**：`check_subagent_selection` 的"未完成子代理"段（`lib/tools.mjs:985-1016`）与系统提示的调用要求（`lib/services.mjs:262-272`）配合，但只在模型主动调工具时才可见；插件没有在会话启动/turn/start 自动注入未完成清单。
- **F10（ARTIFACT_CONTRACT 的文档引用悬空）**：`ARTIFACT_CONTRACT` 文案写"报告落盘为文件（reports/ 路径见 AGENTS.md）"（`lib/notice.mjs:39`），但 AGENTS.md 全文没有 reports/ 路径规范（只有 L25 引用了一份审计报告路径）；契约句引用的文档内容不存在。

### 1.4 机检候选结论（详见 2.5）

8 个候选点中，**推荐优先做 4 个软提示**：计划档 vs 实际档对账（C5）、worker 写域越界提醒（C4）、claim 首条校验（C3）、lead 后台 job 提示（C6）；**git commit 软提示（C2）可行但价值中等**；**暂停意图直接识别（C1）判定为不可靠机检**，建议改为"下一轮 turn/start 时仍有 running 子代理"的间接提醒；**部署 sha 对账（C7）** 可与 C2 合并做软提示。不建议把任何一项升级为硬闸（理由见第四章）。

---

## 二、证据

### 2.1 判定口径

**强度分级**（本报告统一口径）：

| 强度 | 定义 | 判定依据 |
|---|---|---|
| 硬闸拦截 | 在 `tools/execute` 瀑布或 `exit_plan_mode` 批准路径上抛错/阻止，使操作无法继续 | 监听器里 `throw new Error(...)` 或等价阻断 |
| 软提示与引导 | 向模型上下文注入文本（systemPrompt section / additionalContexts / 工具报告 problems），不阻止执行 | 注入通道 + 不改变执行 |
| 仅可见性呈现 | 只进面板 facts / 投影 / 宿主日志；模型默认看不到（除非主动调用工具或用户查看） | 无模型注入通道 |
| 纯记事 | 只写内存/磁盘状态，当前**没有任何渲染消费方** | grep 无消费方 |
| 能力型工具/注入 | 主动工具或参数改写，既不拦也不提示，但会改变执行结果 | `tools.register` / `exec.arguments` 改写 |

**触发时机**：派发前（`tools/execute` 判定）/ 派发中（放行后结果附加、子代理工具分派）/ 完成后（`subagent/end` → 下一 `tools/post-execute`）/ 用户主动查（模型调用只读工具或用户看面板）/ 计划提交时（`exit_plan_mode`）/ 会话启动时（systemPrompt 常驻）。

**文档口径**：A = `AGENTS.md`（规则文档，审计对照基准）；B = `README.md` 与 `docs/`（插件能力文档，含 `docs/PACKAGE-README.md`、`docs/TIER-ROUTING.md` 等）；C = `update.md`（变更日志，仅批次记录，不构成面向使用者的机制说明）。"有声明"= 能读到该机制存在或行为说明。

### 2.2 机制清单（22 项）

| # | 机制名 | 强度 | 触发时机 | 对应 AGENTS.md 规则 | 文档有无声明 | 源码证据（文件:行） |
|---|---|---|---|---|---|---|
| M01 | 并发确认闸（concurrency gate） | 硬闸拦截 | 派发前（`tools/execute`，本轮第 2 路起；超已确认上限也拦） | AG-16 | A有·B有 | `lib/gate.mjs:542-616`、`638-663`；`lib/gate-state.mjs:340-373`；`lib/index.js:234` |
| M02 | `suggest_concurrency` 确认卡 | 软提示+用户交互（决定 M01 是否解锁） | 派发前（模型主动调用；`ask:false` 不解锁） | AG-16 | A有·B有 | `lib/tools.mjs:1120-1137`、`1307-1414`、`3176-3188`、`3238`；`lib/tools.mjs:1286-1295` |
| M03 | plan-first 计划闸（`exit_plan_mode` 批准） | 硬闸（流程闭环：无批准则并发仍被 M01 拦） | 计划提交时（用户批准计划） | AG-16·AG-07（计划模型档载体） | A无·B有 | `lib/plan-gate.mjs:417-473`、`441-457`；`lib/tools.mjs:1195-1215`；`lib/index.js:245` |
| M04 | 进度面板闸 + V-ORCH 校验 + owner 补记 | 硬闸拦截（+完成后软提醒） | 派发前（第 2 路起）；`todo_write` 时；完成后 | 无 | A无·B有 | `lib/todo-gate.mjs:1651-1670`、`1416-1511`、`905-960`、`1513-1537`、`1560-1640`、`1539-1558` |
| M05 | 派发硬闸（共享任务要求 + 占位） | 硬闸拦截 | 派发前（本轮第 2 路起） | AG-17 | A无·B有 | `lib/dispatch-gate.mjs:856-1161`、`1014-1023`、`592-623`；`lib/index.js:284` |
| M06 | 放行回执（占用任务+可领取清单+领取纪律+五段契约+模型档行+路由固化对账行） | 软提示 | 派发中（让出 reserve 的那一路工具结果） | AG-17·AG-07·AG-08（五段契约无规则） | A无·B无·C有 | `lib/dispatch-gate.mjs:644-691`、`716-726`、`1070-1090`；`lib/notice.mjs:39` |
| M07 | `check_subagent_selection` 自检报告 | 仅可见性呈现（含 problems 软提示） | 用户主动查/模型调用（开工前） | AG-07·AG-08·AG-09（启动恢复无规则） | A无·B有 | `lib/tools.mjs:814-1017`、`1023-1062`；`lib/services.mjs:262-272` |
| M08 | 修2 注入跳过提示（路由固化实例） | 软提示 | 派发中（工具结果 additionalContexts） | AG-08 | A无·B无·C有 | `lib/inject.mjs:95-108`、`131-160`、`297-397` |
| M09 | W6 三件套提示（provider/model 无 effort） | 软提示 | 派发前（模型调 check/suggest 时） | AG-07 | A有规则·B无机制·C有 | `lib/tools.mjs:935-954`、`1029-1046`、`1129-1131` |
| M10 | Issue#4 提醒收件箱（未认领老化+重投+inbox 角标） | 软提示+可见性 | 完成后/持续（post-execute，扫描节流 2s，阈值 180s） | 无 | A无·B无·C提交行 | `lib/notice.mjs:240-267`、`608-819`、`1714-1725`；`lib/index.js:82-89` |
| M11 | B′ 该派不派 + D 派发断流 | 软提示+可见性 | 完成后（post-execute，每回合一次） | AG-01·AG-02·AG-03（AG-04 弱） | A无·B无·C提交行 | `lib/notice.mjs:1181-1244`、`1335-1350`、`1582-1630`、`1737-1755` |
| M12 | 完成即记录提醒（completion） | 软提示 | 完成后（subagent/end → 下一 post-execute） | 无（弱 AG-01） | A无·B有 | `lib/completion.mjs:148-178`、`187-270` |
| M13 | 卡死看门狗（stuck） | 仅可见性（退化为宿主日志 warnOnce） | 派发中（周期检查"无进展"时长） | 无 | A无·B无 | `lib/stuck.mjs:43-45`、`514`、`531` |
| M14 | `send_interrupt` 三通道 + V-INT 前置提示 | 能力型工具+软提示 | 用户/lead 主动调用；子代理下一次工具分派 | AG-10·AG-09 | A有·B有 | `lib/tools.mjs:3301-3350`、`3389-3480`；`lib/gate.mjs:392-395`；`lib/interrupt.mjs:204-213`；`lib/dispatch-gate.mjs:743-786`、`1113-1142` |
| M15 | `/dispatch` 会话命令 | 流程引导（用户命令；进计划模式） | 派发前（用户敲命令） | AG-16 | A无·B有 | `lib/dispatch-command.mjs:127-137`、`167-230`、`245-293` |
| M16 | 计划结构树（workflow 解析 + 批准回执/卡片/命令回执） | 仅可见性呈现 | 计划提交后/并发卡/命令回执 | 无 | A无·B无·C有 | `lib/workflow-plan.mjs:156`；`lib/plan-gate.mjs:439-448`；`lib/tools.mjs:630-674`、`1206-1213`、`2888-2894`、`3201-3205`；`lib/dispatch-command.mjs:50`、`70-93` |
| M17 | 计划模型档缺失软提示（R3） | 纯记事（无消费面） | 计划提交时（写入批准条目） | AG-07（计划每路模型档） | A无·B部分·C有 | `lib/plan-gate.mjs:342`、`356-365`、`451`；消费方缺失见 F4 |
| M18 | 系统提示两段（并发/Team） | 软提示 | 会话启动（systemPrompt 常驻） | AG-16（部分） | A无·B有 | `lib/services.mjs:246-274`、`278-288` |
| M19 | 档位绑定注入 + `/tier` 命令 | 能力型（参数改写+命令） | 用户命令/派发时注入 | AG-07（三件套替代路径） | A无·B有 | `lib/command.mjs:455`、`295`、`370`；`lib/tier-state.mjs:97`；`lib/route.mjs:266`；`lib/inject.mjs:319-345` |
| M20 | 自动路由注入（界面选择） | 能力型（参数改写） | 派发中（`tools/execute`） | AG-07 | A无·B有 | `lib/inject.mjs:297-397`；`lib/services.mjs:124` |
| M21 | 台账/面板投影（ledger/projection/facts） | 仅可见性呈现 | 持续/完成后 | 无 | A无·B有 | `lib/index.js:142-155`；`lib/notice.mjs:251-433`；`lib/index.js:79-90`（facts 配置） |
| M22 | 未完成子代理启动恢复检查 | 软提示+可见性 | 会话启动/用户主动查 | 无 | A无·B有 | `lib/tools.mjs:985-1016`；`lib/services.mjs:262-272`；`lib/gate.mjs:790-820` |

### 2.3 机制明细与边界（按域分组）

#### 2.3.1 计划与并发授权侧（M01/M02/M03/M15/M16/M17）

- **M01 并发确认闸（硬）**：`lib/gate.mjs:542-616` 在 `tools/execute` 拦截全部派发工具（`isDelegationName`：`subagent` + `subagent_*` 前缀，`lib/dispatch-gate.mjs:93-101` 注释明确不含已移除的 `spawn_teammate`）。判定顺序：已确认 → 按本轮路数上限 N 放行；环境确认不可用 → 降级放行；未确认 → 本轮已有在跑/在途（含 pre-emit 窗口）即拦（`lib/gate.mjs:559-583`）。拦截文案两态：未确认（`lib/gate.mjs:652-663`）与已达上限（`lib/gate.mjs:638-651`）。授权按轮失效（`lib/gate-state.mjs:340-351`），防"一次确认永久放行"。
- **M02 确认卡（软+交互）**：`runSuggestConcurrency`（`lib/tools.mjs:1307-1414`）编排：评分 → plan-first → 确认卡 → 写闸/偏好。关键约束：`ask:false` 只返回建议**不解锁**（`lib/tools.mjs:1344-1356`）；答复语义按结构化选项表判定，自定义输入不构成并发同意（`lib/tools.mjs:3004-3064` 的 `receiptOfConcurrencyAnswer`）；只有 `confirmed && concurrencyApproved` 才 `markConcurrencyConfirmed`（`lib/tools.mjs:1286-1295`）；无 `userQuestions` 服务时置"确认不可用"让闸降级放行（`lib/tools.mjs:3218-3225`，`lib/gate-state.mjs:375-400`），避免死锁。
- **M03 plan-first 计划闸（流程硬闸）**：`installPlanGate` 监听 `exit_plan_mode` 返回（`lib/plan-gate.mjs:417-473`），只有显式 `approved === true` 且无错误才写批准（`isApprovedPlanResult`，`lib/plan-gate.mjs:378-389`）；批准路数只来自计划正文显式路数（解析不到→保守 1 路，`lib/plan-gate.mjs:437-438`）；计划显式 ≥2 路才 `markConcurrencyConfirmed`（`lib/plan-gate.mjs:455-457`），显式串行则下调既有授权（`lib/plan-gate.mjs:461-463`）。消费侧：`suggest_concurrency` 先读批准（`lib/tools.mjs:1195-1215`）并消费（读后即焚），按批准路数放行；`/dispatch` 回执照样渲染。**注意**：plan-gate 本身不拦任何工具，它的"硬"来自"不批准→并发仍被 M01 拦"的流程闭环。
- **M15 `/dispatch`（流程引导）**：`lib/dispatch-command.mjs:167-230` 评分 → `planSeedLineOf` 种子行 → `commands.execute('/plan …')`；回执含默认模型档行与计划结构树（`lib/dispatch-command.mjs:215-225`）。它**不弹 suggest_concurrency 卡**，授权仍走计划批准——与 AG-16 字面"先弹并发卡"不完全一致（用户主动入口，见五-7）。
- **M16 计划结构树（可见性）**：解析 `workflow-plan.mjs:156` 的 `parsePlanWorkflow`；批准条目可选带 `workflow`（键缺席语义，`lib/plan-gate.mjs:439-448`）；渲染为缩进树 `formatPlanWorkflowTree`（`lib/tools.mjs:568-612`）；三处可见面：放行回执（`lib/tools.mjs:1206-1213`）、并发卡短段（`lib/tools.mjs:2888-2894`，取数 `3201-3205`）、`/dispatch` 回执（`lib/dispatch-command.mjs:70-93`）。
- **M17 计划模型档缺失提示（纯记事，F4）**：`isModelTierMissing` 判据（多路且无 provider/model/模型档 痕迹，`lib/plan-gate.mjs:356-365`），批准时写 `approval.modelTierNotice`（`lib/plan-gate.mjs:451`），`readPlanApproval`/`consumePlanApproval` 原样带回（`lib/plan-gate.mjs:175-220`）。**但无任何消费方渲染**：`tools.mjs` 的批准回执（`lib/tools.mjs:1211-1214`）只拼计划结构树，`dispatch-command.mjs` 只拼树；全仓 grep `modelTierNotice` 仅 plan-gate、测试与报告。该提示当前对模型不可见。

#### 2.3.2 派发与任务板侧（M05/M06）

- **M05 派发硬闸（硬）**：语义是"仿 todo-gate 的本轮并发计数"——单路（本轮 running=0）放行（官方 subagent 是自包含任务），第 2 路起要求存在可领取共享任务（`lib/dispatch-gate.mjs:16-35`、`1014-1023`）；reserve 最小 id 后放行，派发体抛错则释放（`lib/dispatch-gate.mjs:1043-1100`）；逃生阀全部 fail-open（`lib/dispatch-gate.mjs:43-50`：enabled=false、服务不可用、sanityCap、staleRunMs、释放占位、dispose 清态）。
- **M06 放行回执（软）**：`buildReserveNoticeMessage`（`lib/dispatch-gate.mjs:644-691`）依次拼：占用 task id → 剩余可领取清单 + 领取纪律（与 `TASK_CLAIM_DISCIPLINE` 逐字副本，`lib/tools.mjs:378`）→ `ARTIFACT_CONTRACT` 五段（`lib/notice.mjs:39`）→ 本路实际模型档行（`spawnRouteReceiptLine`，`lib/dispatch-gate.mjs:212-224`；本轮解析在 `1051-1060`）→ 路由固化对账行（`ROUTE_FIXED_RECEIPT_LINE`，`lib/dispatch-gate.mjs:141`；探针 `1061-1064`）。走 `additionalContexts` + `makeRawSnapshotMessage` 信封（FIX6-MSGID 纪律，`lib/notice.mjs:108-117`）。

#### 2.3.3 进度与完成侧（M04/M12/M13）

- **M04 进度面板闸（硬）**：`installTodoGate`（`lib/todo-gate.mjs:1651-1670`）共注册 8 个监听（5 类事件）：`session/event`（todo/write + turn/start）、`subagent/start`、`subagent/end`、`tools/execute` 三个（委派闸 + todo_write 校验 + owner 补记）、`tools/post-execute`（软提醒）。委派闸判据：本轮无有效 todo 且本轮已有在跑/在途 → 拦（`lib/todo-gate.mjs:1416-1511`）；"有效面板"= ≥2 条且至少 1 条 in_progress（E-02 修复，见头注释 `lib/todo-gate.mjs:51-58`）。V-ORCH 追加：`todo_write` 进度回退拦截（`lib/todo-gate.mjs:905-960` `evaluateTodoWriteCall`）与任务板一致性拦截（同段 ②）；`team_task_update` complete 无人认领时自动补记 owner（`lib/todo-gate.mjs:715`、`1539-1558`）。硬闸全部 fail-open（判定异常一律放行）。
- **M12 完成即记录（软）**：订阅 `subagent/end` 排队，在下一 `tools/post-execute` 注入"子代理已结束（含 stopReason/最后回复摘要），请更新 todo"（`lib/completion.mjs:187-270`；文案 `148-178`）。正常/异常/未知三种结束分开措辞，不替模型改 todo。
- **M13 卡死看门狗（仅日志）**：按"无进展"而非墙钟判定（`lib/stuck.mjs:1-40`），超阈值只 `warnOnce` 写宿主日志（`lib/stuck.mjs:514`），**不进模型上下文**——头注释明确唯一注入通道 `tools/post-execute` 无法定向注入指定 parent（`lib/stuck.mjs:40-46`）。

#### 2.3.4 提醒与收件箱侧（M10/M11/M22）

- **M10 Issue#4 提醒收件箱（软+可见性）**：持久化 v2 形状（`lib/notice.mjs:251-267`，文件 `<ledgerRoot>/.dsh/team-preflight/unclaimed-facts.json`，`lib/notice.mjs:523`、`563`）；投递资格 = 未领超阈值（默认 180s）且（从未投递 或 到期重投且未达上限），重投间隔默认 300s、单任务投递上限默认 3 次（首投+重投，`lib/notice.mjs:264-267`、`720-781`）；ACK = 任务离开未领集合（claim/complete/delete，`lib/notice.mjs:742-749`），无显式协议、不可伪造；注入只在 lead 会话（子代理会话只维护 facts 不注入，`lib/notice.mjs:1714-1725`）；面板角标走 `teamPreflightInbox` facts（`lib/notice.mjs:326-351`、`808-811`）。
- **M11 B′ 该派不派 + D 派发断流（软+可见性）**：每回合状态（turn/start 重置，`lib/notice.mjs:1364-1407`）；B′ 判据 = 本回合写操作 ≥3 且板上有未领任务且其中白名单外 ≥3（`lib/notice.mjs:1585-1605`），命中后每回合注入一次并置 `teamPreflightLeadHandsOn.active`（`lib/notice.mjs:1599`、`1604-1605`、`371-376`）；D 判据 = 本回合工具调用 ≥10 且有"已结束未消化"子代理（`lib/notice.mjs:1606-1628`），文案分板可读/不可读两种（`lib/notice.mjs:1342-1350`）。注入在 post-execute 末尾追加（`lib/notice.mjs:1737-1755`），子代理会话不参与。
- **M22 启动恢复检查（软+可见性）**：`check` 报告"未完成子代理"段（`lib/tools.mjs:985-1016`），判据唯一来源 `gate.unfinishedAgentsOfSnapshot`（running/error/ended+aborted|error|max-tokens|refusal，`lib/gate.mjs:790-820`）；系统提示要求"新会话/重启后先调用 check"（`lib/services.mjs:262-272`）。**按需**而非自动（F9）。

#### 2.3.5 模型档与路由侧（M07/M08/M09/M19/M20）

- **M07 自检报告（可见性）**：报告主行"本次将使用"（`lib/tools.mjs:856`）+ effort 三态行（`858-862`，`dispatchEffortStateOf` 判据 `772-781`）+ tier 对账行（`863-871`，判据 `797-811`）+ 白名单/成对/空串/成对 reasoning_effort 校验（`896-934`）+ W6 三件套 problems（`935-954`）+ 路由固化实例 problems（`957-976`）+ 未完成子代理段（`985-1016`）。报告是"预测"，对实例 `agentOptions` 天然失真，已用路由固化警示兜住（事故见 `reports/route-deviation-audit.md`）。
- **M08 修2 注入跳过提示（软）**：`routeInstanceProbe` 三态 selectable/fixed/unknown（`lib/inject.mjs:131-160`），fixed + 本会话有界面选择 → 每会话一次提示（`lib/inject.mjs:162-260`、`297-397`），走 additionalContexts + `makeRawSnapshotMessage`。
- **M09 W6 三件套（软）**：判据 `resolved.effortCleared === true && hasEffortToPreserve`（`lib/tools.mjs:945-949`），problems 文案明确"官方路由变化规则会清除 effort"（`950-953`）；工具描述与参数说明补"与 reasoning_effort 同给可避免 effort 被官方清除"（`1038`、`1043`、`1131`）。
- **M19 档位注入 + `/tier`（能力型）**：`/tier` 绑定三档（`lib/command.mjs:455`，回执 `295`、`370`）；派发时 `readConfirmedTier`（`lib/tier-state.mjs:97`）→ `route.mjs` 的 `confirmed-tier` 来源（`lib/route.mjs:266`）→ 注入（`lib/inject.mjs:319-345`）。
- **M20 自动注入（能力型）**：`tools/execute` 里按界面选择/确认档位改写 `exec.arguments`（`lib/inject.mjs:297-397`）；`readUiSelection` 从 settings 读（`lib/services.mjs:124`）。注入本身会改变参数——若下游实例 schema 无 provider/model，会引发修2 的静默缺口（M08 已堵）。

#### 2.3.6 暂停与中断侧（M14，F2）

- **M14 `send_interrupt`（能力+软）**：优先宿主 `subagents.interrupt` 硬停（`lib/tools.mjs:3389-3425`），同时写中断标志（`lib/gate.mjs:392-395`）并发消息；子代理侧在**每次工具分派前**由 dispatch-gate 外层查点命中，把"lead 已请求停止：立即收尾"前置到工具结果（`lib/dispatch-gate.mjs:743-786`、`1113-1142`）；中断记账落 `ledger.jsonl`（`lib/interrupt.mjs:204-213`），面板显示"已暂停·用户叫停"（README:166-170）。工具描述明确三通道与降级口径（`lib/tools.mjs:3325-3350`）。
- **触发面为零**：用户暂停/中止发生在宿主 UI/传输层，插件可见事件只有 `session/event`（5 处监听：`lib/gate.mjs:510-527`、`lib/todo-gate.mjs:1373-1398`、`lib/dispatch-gate.mjs:874-879`、`lib/notice.mjs:1633-1642`、`lib/stuck.mjs:531`）；其中 4 处只消费 `turn/start`/`todo/write`，`stuck` 那处只看子代理会话任意事件刷新进度——**没有任何一处解析 `user/message` 或 `turn/end` 的暂停语义**。系统提示（`lib/services.mjs:246-274`）也没有"用户暂停→先叫停"这一句。AG-10 是一个**有工具、无提醒、无感知**的纯行为规则。

### 2.4 两张缺口清单

#### (a) 文档有 / 插件无（AGENTS.md 24 条逐条判定）

图例：✔ 强对应；△ 部分对应（软提示/可见性/能力工具，无强制）；✘ 无对应。判据列给源码证据。

| 规则 | 原文要点（AGENTS.md 行） | 插件对应物 | 判定 | 判据/说明 |
|---|---|---|---|---|
| AG-01 | 主模型=决策+审查，实现与长执行=子代理（L8） | B′/D（M11）+ 契约句（`lib/tools.mjs:408`）+ 面板 facts | △ | 仅事后软提醒+可见性；无派发前拦截 |
| AG-02 | 主模型亲做白名单四类（L10-14） | 契约句写明四类（`lib/tools.mjs:408`）+ B′ 按 writeScopes 判"已下放"（`lib/notice.mjs:1585-1605`） | △ | 白名单判定是近似（`lib/notice.mjs:1211-1215`） |
| AG-03 | 白名单外一切派工位（L16） | B′（写操作 ≥3 + 未领任务） | △ | 事后提醒；`ops_bash` 只给 command 也计写（`lib/notice.mjs:1268`） |
| AG-04 | 长任务判断前置到计划书（每路预计耗时；>3min 命令型写成工位，L19） | 无 | ✘ | 计划解析只到路数/结构/模型档（`lib/workflow-plan.mjs:156`），无耗时字段；无命令时长检测 |
| AG-05 | 起后台 job 前自问能否下放（L20） | 无（B′ 把任何 ops_bash 计写操作，不区分后台） | ✘ | `lib/` 内无 `run_in_background` 引用（grep 0） |
| AG-06 | 变异全量一律派工位（L21） | 无 | ✘ | 无命令串匹配；变异闸是仓库脚本（`test/test-mutation.mjs`），不是插件 |
| AG-07 | 派发用标准 subagent + 显式三件套（L24） | check 报告（M07）+ W6（M09）+ 自动注入（M20）+ `/tier`（M19）+ spawn 回执模型档（M06） | △ | 全部是软提示/能力，无"未传三件套就拒绝"的硬拦 |
| AG-08 | 禁用 subagent_glm 派发实现工位（L25） | 修2 三处（注入提示 `lib/inject.mjs:297-397`、check problems `lib/tools.mjs:957-976`、回执对账 `lib/dispatch-gate.mjs:682-685`） | △ | 只警示，不禁止调用；实现类 vs 审查类无法从参数区分 |
| AG-09 | 派发后核对回执模型档，错则叫停重派（L26） | 回执模型档行（`lib/dispatch-gate.mjs:212-224`）+ check 预测（`lib/tools.mjs:856`） | △ | 只提供"可核对的事实"，核对行为与不一致联动无机制 |
| AG-10 | 用户暂停/中止 → 第一动作叫停所有（L27） | `send_interrupt`（M14）+ V-INT 提示 + 中断台账 | △ | 工具面齐全，触发面为零（F2）：无暂停感知、无系统提示句 |
| AG-11 | 每批次 update.md 顶部追加（L30） | 无 | ✘ | `lib/` 无 `update.md`/git/子进程引用（grep 0） |
| AG-12 | 固定字段七项（L31） | 无 | ✘ | 同上 |
| AG-13 | 只追加不改旧/勘误下节（L32） | 无 | ✘ | 同上 |
| AG-14 | 变异锚增减写明锚号（L33） | 无 | ✘ | 锚是仓库测试资产（`test/test-mutation.mjs`），插件不感知 |
| AG-15 | update.md 与 TODO.md 同批提交（L34） | 无 | ✘ | 同上 |
| AG-16 | 多路派发先弹并发卡（L37） | M01+M02+M03+M15+M18 | ✔ | 唯一强对应；硬闸+交互+系统提示+计划闭环 |
| AG-17 | 每路写域互斥；worker prompt 首条 claim/complete（L38） | 派发闸要求共享任务存在（`lib/dispatch-gate.mjs:1014-1023`）+ claim 纪律句（`lib/tools.mjs:378`、`lib/dispatch-gate.mjs:670-672`） | △ | 无 writeScopes 交叠校验、无 prompt 内容校验、无 worker 越界检测（F8） |
| AG-18 | 终审独立复核（glm 档）/断言只增/每修配锚（L39） | 无 | ✘ | 仓库测试与变异闸承担（非插件）；运行时无机制 |
| AG-19 | 六条硬约束（L40） | 无 | ✘ | 由仓库测试/代码评审承担；插件运行时无机制（合理边界） |
| AG-20 | 仓库路径事实（L43） | 无 | ✘ | 非插件职责（合理） |
| AG-21 | test/scripts 在 .gitignore（L44） | 无 | ✘ | 非插件职责（合理） |
| AG-22 | 变异闸入口（L45） | 无 | ✘ | 非插件职责（合理） |
| AG-23 | 部署目录与重启生效（L46） | 无 | ✘ | 可机检候选 C7；当前零支撑 |
| AG-24 | MSYS /tmp 等环境事实（L47） | 无 | ✘ | 非插件职责（合理） |

统计：✔ 1 条（AG-16）；△ 8 条（AG-01/02/03/07/08/09/10/17）；✘ 15 条（其中可机检候选 9 条：AG-04/05/06/11/12/13/14/15/23；开发流程 2 条：AG-18/19；仓库事实 4 条：AG-20/21/22/24）。

#### (b) 插件有 / 文档没写（AGENTS.md 未声明）

| # | 机制 | AGENTS.md | README/docs | update.md | 备注 |
|---|---|---|---|---|---|
| W1 | Issue#4 提醒收件箱（未认领老化+重投+inbox 角标，M10） | 无 | 无 | 仅提交行 `update.md:81` | 三个面向使用者的文档全部未写；重投协议（300s 间隔 / 上限 3 次）只在代码注释 |
| W2 | B′ 该派不派 + D 派发断流（M11） | 无 | 无 | 仅提交行 `update.md:82` | 面板 facts 键 `teamPreflightLeadHandsOn` 无契约文档 |
| W3 | 完成即记录提醒（M12） | 无 | 有（`docs/PACKAGE-README.md:154`） | 无 | AGENTS.md 未写；能力文档有 |
| W4 | 卡死看门狗（M13） | 无 | 无 | 无 | 只写宿主日志、不进模型上下文；三处文档均无 |
| W5 | 进度面板闸 + V-ORCH 回退/一致性 + owner 补记（M04） | 无 | 有（README:24"进度闸"；`docs/PACKAGE-README.md:831`） | 无 | AGENTS.md 完全未提 todo/进度纪律；V-ORCH 细节无文档 |
| W6 | `check_subagent_selection` 报告（含新三段：effort 三态/tier 对账/路由固化，M07） | 无 | 有（`docs/PACKAGE-README.md:166`、`632-649`；新增段未同步） | 无 | AGENTS.md 未要求开工前自检 |
| W7 | 未完成子代理启动恢复检查（M22） | 无 | 有（`docs/PACKAGE-README.md:632-649`） | 无 | AGENTS.md 无"新会话先 check"规则 |
| W8 | `/tier` 档位命令 + 档位绑定注入（M19） | 无 | 有（README:23；`docs/TIER-ROUTING.md`） | 无 | AGENTS.md 不提档位；与"显式三件套"并行存在，归属未定义 |
| W9 | 自动路由注入（界面选择，M20） | 无 | 有（README:28；`docs/PACKAGE-README.md:146`） | 无 | AGENTS.md 未写"界面选择会自动注入"这一事实 |
| W10 | 修2 注入跳过提示 / 路由固化实例警示（M08） | 无 | 无 | 有（`update.md:62`、`52` 批次头） | README/PACKAGE-README 均未写；只在变更日志与工位报告 |
| W11 | 放行回执（占用任务/可领取清单/领取纪律/五段契约/模型档行/路由固化对账行，M06 主体） | 无（仅 AG-17 有 claim 规则） | 无 | 有（`update.md:58` 五段、`update.md:62` 对账行、`update.md:82` B0+） | 回执行格式（`本次派发模型档：`、`ARTIFACT_CONTRACT`）无使用者契约文档；五段契约引用的 `reports/` 路径在 AGENTS.md 中不存在（F10） |
| W12 | 计划结构树/workflow（M16） | 无 | 无 | 有（`update.md:5-17` 树接线条目） | "计划结构："段格式、缩进树形态均无使用者文档 |
| W13 | 计划模型档缺失软提示（M17，R3） | 无 | 部分（`docs/PACKAGE-README.md:336-338` 有契约句，无该提示） | 有（`update.md:32` W3 条目） | 且该机制无消费面（F4），文档即使写也名不副实 |
| W14 | 并发偏好持久化（`readConcurrencyPreference`/`saveConcurrencyPreference`，`lib/tools.mjs:235`、`265`） | 无 | 无 | 无 | `.dsh/subroute.json` 两层读序无文档 |
| W15 | 共享任务 owner 补记（`lib/todo-gate.mjs:715`、`1539-1558`） | 无 | 无 | 无 | 对 `team_task_update` complete 的隐式改写，使用者不可知 |
| W16 | plan-first 计划闸（M03） | 无（只写并发卡） | 有（README:22/24；`docs/PACKAGE-README.md:286`） | 无 | AGENTS.md 的 L37 字面只提并发卡，未提"计划批准是另一条授权路径" |
| W17 | 系统提示两段（M18） | 无 | 有（`docs/PACKAGE-README.md:645` 启动检查句） | 无 | AGENTS.md 不描述插件向 systemPrompt 写什么 |
| W18 | 派发硬闸（第 2 路起要求共享任务，M05） | 无 | 有（README:24"派发闸要求多路任务建立共享任务"） | 无 | AGENTS.md 只在 L38 要求写域/claim，没有"共享任务存在性"这道硬闸的规则 |
| W19 | `/dispatch` 会话命令（M15） | 无 | 有（README:21/137；`docs/PACKAGE-README.md:286` 相关流程） | 无 | AGENTS.md 不提 `/dispatch` 入口与"计划批准替代并发卡"的语义 |
| W20 | 台账/面板投影与 facts 键（M21：`teamPreflightInbox`/`teamPreflightLeadHandsOn`/`teamPreflightSpawnRoutes`） | 无 | 有（README:30/33） | 无 | wire 契约只在代码注释；`docs/FACTS-CONTRACT.md` 是 2026-11-19 历史冻结快照，未同步新键 |

汇总：AGENTS.md 未声明 20 项机制/子机制（W1～W20）；其中 **8 项连 README/docs 也没有**（W1、W2、W4、W10、W11、W12、W14、W15）；W13 是"文档有契约句但机制无可见面"的特例，W16/W18/W19/W20 在 README/docs 有、但 AGENTS.md 规则层完全空白。

### 2.5 "能机检但当前没做"候选盘点

| # | 候选点 | 现状证据 | 可机检性判定 | 建议强度/优先级 |
|---|---|---|---|---|
| C1 | 用户暂停/中止意图 → 自动提醒叫停子代理（AG-10） | 5 处 `session/event` 监听中 4 处只消费 `turn/start`/`todo/write`，第 5 处只看子代理进度（2.3.6）；无 `user/message`、`turn/end` 订阅；系统提示无此句（`lib/services.mjs:246-274`） | **直接意图不可靠机检**：暂停是宿主 UI/AbortSignal 动作，现有事件面无 userPause 事件（FIX16 已证唯一注入通道为 `tools/post-execute`，`lib/stuck.mjs:40-46`）。**间接可机检**：① 订阅 `user/message` 匹配"暂停/中止/停止"（语言相关、误报）；② 下一轮 `turn/start` 时台账仍有 running 子代理（数据已在 `readLedgerSnapshotByKey`，`lib/tools.mjs:993-1016`）→ 自动注入"上一轮异常收场"提醒 | 软提示；优先级中（②先做，①可选） |
| C2 | 变更日志纪律（AG-11～15） | `lib/` 无 `update.md`/git/`child_process` 引用（grep 0） | **可机检"动作"**：lead 的 `ops_bash` 命令原文在 `exec.arguments.command` 可见（`lib/notice.mjs:1264-1268` 已用），`node:fs` 可用（`lib/notice.mjs:9-10`）。检测到 `git commit` → 软提示"确认 update.md/TODO.md 已按纪律更新"；**硬校验"该 commit 是否改了 update.md"** 需 git 事实（子进程或 `.git` 解析），代价高、误报大 | 软提示；优先级中 |
| C3 | worker prompt 首条 claim 校验（AG-17） | 插件从不读 `subagent` 的 `prompt` 参数（grep 0）；dispatch-gate 只发提醒（`lib/dispatch-gate.mjs:670-672`） | **可机检**：`exec.arguments.prompt` 在 `tools/execute` 可见（同处已读 `exec.arguments` 做路由 fact，`lib/dispatch-gate.mjs:1056-1059`）；校验"含 task id/claim/team_task_update"可行，但 prompt 写法多样（可写"领取 task-3"变体）→ 误报风险中 | 软提示；优先级中高 |
| C4 | worker 写域越界提醒（AG-17 前半） | 派发闸只要求共享任务存在（`lib/dispatch-gate.mjs:1014-1023`），不校验 writeScopes 交叠；子代理的 `tools/post-execute` 事件插件也能收到（notice.mjs 显式用 `childSessions` 过滤提醒，`lib/notice.mjs:1740`） | **可机检**：任务板 `listTasks` 带 `writeScopes`（`declaredWriteScopesOf` 已读，`lib/notice.mjs:1321-1332`）；可做两两前缀交叠检测 + 子代理实际 `edit/write` 目标比对（`isWriteLikeCall`/`writeTargetOf` 已有，`lib/notice.mjs:1264-1280`） | 软提示；优先级高（本仓库核心纪律之一） |
| C5 | 计划档 vs 实际档对账（AG-07/AG-09） | workflow 节点带 `modelTier`/`effort`（`lib/workflow-plan.mjs:156`），spawn route fact 有实际 `provider/model/effort`（`lib/dispatch-gate.mjs:156-183`），但两表从未比对；check 只对 tier 绑定对账（`lib/tools.mjs:797-811`），不对计划声明对账 | **可机检（弱）**：lane 与 workflow 节点 id 无可靠映射，只能"批次级"比对（实际路由不在计划声明档位集合中 → 提示）；结构化程度足够做软提示 | 软提示；优先级高 |
| C6 | lead 后台 job / 长命令提示（AG-04/05/06） | `lib/` 无 `run_in_background` 引用（grep 0）；B′ 把所有 `ops_bash` 计为写操作（`lib/notice.mjs:1268`），不区分后台/长任务 | **可机检**：`ops_bash` 参数可见（plugin 已在 `tools/post-execute` 读 `exec.arguments`）；`run_in_background === true` 或命令串命中 `test-mutation.mjs`（非 `--check-anchors`）→ 软提示"预计 >3 分钟，按纪律应派工位" | 软提示；优先级中（判据易漂移，建议只做后台 job 标志） |
| C7 | 部署状态对账（AG-23） | 无任何部署检测 | **可机检**：命令串含部署路径（`~/.dsh/plugins/...`/robocopy/cp）→ 读源/目标文件算 sha256（fs 可用）；但插件不知道仓库根（需命令串提取或配置） | 软提示；优先级中低（可与 C2 合并） |
| C8 | 任务板"该派不派"现状（B″） | **已实现**：B′ 阈值/判定/注入/facts（`lib/notice.mjs:1226`、`1582-1630`、`1599`、`1604-1605`）；D 断流（`1606-1628`） | 不是"没做"；局限是：事后提醒、近似口径、无"时间/后台 job"维度（见 C6）、每回合一次 | 维持软提示；建议补 C6 维度 |

补充说明（逐条回答任务书第三点）：

- **暂停叫停能机检吗**：用户暂停的"意图"不能可靠机检（无事件面证据）；"暂停后的状态"可以间接机检（running 子代理 + 台账），但只能在下一个 turn 才发现——最优近似是"下一轮开始时提醒 + 系统提示补一句 AG-10"。
- **变更日志能在部署动作检测吗**：能检测到"部署/提交动作发生了"（命令串可见），但"是否按纪律写了 update.md"需要 git/文件事实；建议做成软提示，不做硬闸。
- **B″ 现状**：Issue#6 的 B′/D 已实现，是软提醒+面板事实，不是缺失；B″ 的问题在覆盖维度（时间/后台 job/写域越界），不在"有没有"。

---

## 三、文件

### 3.1 本次审计读取（全部只读）

| 文件 | 行数 | 关键区段（用于证据） |
|---|---|---|
| `lib/index.js` | 348 | 装配顺序 114-115；并发闸 234；计划闸 245；进度闸 265；派发闸 284；完成提醒 298；生命周期 305；卡死看门狗 337；Config 79-90 |
| `lib/gate.mjs` | 891 | 并发闸 542-663、718-733；turn/start 510-527；中断标志 392-395；未完成判定 754-820 |
| `lib/gate-state.mjs` | 465 | 确认/撤销/不可用 126-200、340-410 |
| `lib/dispatch-gate.mjs` | 1161 | 派发闸 856-1161；回执 644-726；中断提示 743-805；路由 fact 129-240；readUnclaimed 357-369 |
| `lib/plan-gate.mjs` | 480 | 批准写入 417-473；模型档提示 342-365；read/consume 175-220；路数解析 325-327 |
| `lib/todo-gate.mjs` | 1672 | 安装 1651-1670；委派闸 1416-1511；todo_write 校验 905-960、1513-1537；owner 补记 1539-1558；软提醒 1560-1640 |
| `lib/notice.mjs` | 2200 | 五段契约 39；信封 108-117；收件箱 240-267、523-819、1714-1725；B′/D 1181-1775；facts 键 251-433；安装 2129 |
| `lib/inject.mjs` | 397 | 修2 提示 95-260；注入 297-397；probe 131-160 |
| `lib/tools.mjs` | 3507 | 契约句 408/429；种子行 469-494；树 568-612、630-674；自检报告 814-1017；三件套 935-954；路由固化 957-976；批准回执 1189-1215；建议流 1307-1414；卡/选项 2772-3064；send_interrupt 3301-3497；注册 3500-3507 |
| `lib/completion.mjs` | 288 | 完成提醒 148-270 |
| `lib/stuck.mjs` | 567 | 头注释 1-70；warn 514；session/event 531 |
| `lib/dispatch-command.mjs` | 293 | 树段 50、70-93；handler 167-230；注册 245-293 |
| `lib/command.mjs` | 503 | 档位命令 295、370、455 |
| `lib/route.mjs` | 348 | 解析链 91-130、184-318；reason 文案 190-209、266、309-318 |
| `lib/services.mjs` | 293 | 系统提示 222-290；会话/界面选择 61、124 |
| `lib/workflow-plan.mjs` | 286 | parsePlanWorkflow 156（工作树含工位A 未接线构件，行号可能变动） |
| `lib/interrupt.mjs` | 460 | 中断记账 200-216 |
| `lib/concurrency.mjs` | 2595 | 写冲突/依据 2035-2094、2110-2119 |
| `lib/facts-store.mjs` / `lib/projection.mjs` / `lib/ledger.mjs` / `client.js` | — | 仅按引用读取相关注释/契约（未改动） |

文档：`AGENTS.md`（47 行全文）、`README.md`（226 行全文）、`update.md`（头部约 90 行）、`docs/PACKAGE-README.md`（标题结构 + 关键词检索）、`docs/TIER-ROUTING.md`、`docs/FACTS-CONTRACT.md`（头部）、`docs/CONFORMANCE.md`（头部）、`TODO.md`（30 行全文）、`reports/route-deviation-audit.md`（引用）。

### 3.2 写域与改动状况

- 本工位唯一写入：`reports/audit-d2-plugin.md`（本文件）。
- `git status --porcelain` 在本工位开工时的既有未提交项（非本工位产生）：`AGENTS.md`（新增暂停条）、`lib/workflow-plan.mjs`（工位A 未接线构件）、`reports/audit-d1-docs.md`（D1 在写）、`reports/fix-parse-approval.md`。本工位未新增/修改其它文件。

---

## 四、决策

### 4.1 判定口径决策

1. **"硬闸"只认执行路径上的阻断**：M03 虽然是计划闸，但 `plan-gate` 自身不拦工具；它通过"批准→解锁→M01 放行"的流程闭环产生强制效果，故标"硬闸（流程闭环）"而非直接硬闸。这一区分会影响 D3 对"硬闸数量"的表述（README 称三道硬闸：计划/进度/派发，与代码一致；并发闸与计划闸在 README 口径里算同一道"计划闸"）。
2. **"文档有无声明"以机制的行为说明为准**：只在 `update.md` 提交清单里出现一行，不算"文档声明"（记为 C 列，并与 A/B 分开）。
3. **行号基准**：HEAD `fd2f530` + 工作树未提交改动；`lib/workflow-plan.mjs` 正被工位A 修改，其行号最可能漂移，引用时已加注。

### 4.2 规则归属初判（供 D3/汇总使用）

- **保留文档（无需插件化）**：AG-18、AG-19（开发流程/代码纪律，由仓库测试与变异闸承担）、AG-20、AG-21、AG-22、AG-24（仓库环境事实）。
- **文档为主 + 插件软提示兜底（建议做，候选见 2.5）**：AG-04/05/06（长任务/后台 job/变异全量）、AG-11～AG-15（变更日志）、AG-23（部署对账）、AG-17（写域/claim 校验）、AG-09（回执核对）。
- **插件硬闸唯一强对应**：AG-16（保持现状；`/dispatch` 路径与"先弹并发卡"字面存在张力，见五-7）。
- **工具有但规则缺触发提示**：AG-10 建议在系统提示补一句，并把 C1-② 做成 turn/start 软提醒。
- **能力型机制不升级为硬闸**：M19/M20（档位/界面自动注入）本质是参数改写，不是纪律；不要把它们写成"强制"。

### 4.3 "能机检但没做"的优先级决策

1. C4（worker 写域越界）与 C5（计划档 vs 实际档）最贴合本仓库既有纪律（AG-17/AG-07），且数据已齐（任务板 writeScopes、workflow、spawn route fact），建议下一批优先做软提示。
2. C3（claim 首条）与 C6（后台 job）依赖参数文本，误报风险中等，可做但需"仅提示不拦"。
3. C2（git commit）与 C7（部署）做"动作检测 + 人工确认"的软提示即可，不进硬闸（git 事实在插件外，硬校验会制造新的静默失败点）。
4. C1（暂停）只做间接提醒，不做意图识别（语言相关、误报、且宿主事件面证据不足）。

### 4.4 对 D3 的输入（矛盾/重叠点）

- 文档称"三道硬闸"（README:24），代码里有 4 个硬闸判定（并发/计划流程/进度/派发），口径需在 D3 统一（计划闸与并发闸是否算一道）。
- `ARTIFACT_CONTRACT` 引用 AGENTS.md 的 `reports/` 路径规范，但 AGENTS.md 无此内容（F10）。
- `/dispatch` 与 `suggest_concurrency` 是两条并发授权入口：AGENTS.md 只写后者，前者走计划批准；文案与纪律（claim/模型档）两处同款但入口不同。
- Issue#4/#6/#7 的新机制大量只在 update.md/代码里，AGENTS.md 与 README 滞后（F5）：双轨文案漂移的风险已经实际存在（例如"计划结构"在文档空白的形态、面板 facts 键无契约）。

---

## 五、未解决问题

1. **M17 消费面**（F4）：计划模型档缺失提示写进批准条目但无人渲染。接线属 `lib/tools.mjs`/`lib/dispatch-command.mjs`（本工位只读，且涉及他人写域），建议 lead 裁决后单开工位；在接线前该机制应视为"未生效"。
2. **暂停意图的宿主事件面事实未完全取证**：本工位未解包宿主 `app.asar`（209MB 归档，非本工位工具面）；结论基于插件现有订阅面与 FIX16 头注释（`lib/stuck.mjs:40-46`）。若 D3 需要硬结论，建议用宿主文档/后续工位确认 `session/event` 是否含 abort/暂停语义。
3. **规则编号与 D1 对齐**：本报告按 AGENTS.md 出现顺序编 AG-01～AG-24；D1 若按小节拆分（如把 L19/L20/L21 拆成三条或合并），汇总工位需统一。
4. **lane↔worker 映射不严格**（C5）：计划结构树里的节点 id 与 spawn 的 agent 名没有可靠关联，计划档 vs 实际档只能做批次级提示，无法逐路精确对账。
5. **近似口径的误报率未量化**：B′ 写操作识别（`lib/notice.mjs:1206-1215`）与"已消化"判据（同段 1220-1222）没有实跑数据；若后续做 C4，建议先采集一周误报样本。
6. **check 主行 tier-blind 遗留**（`TODO.md:14`）：主行"本次将使用"不感知 tier 绑定，与 W2 新增的 tier 对账行存在张力（已记为遗留技术项），本审计未展开。
7. **`/dispatch` 与 AG-16 字面口径**：AGENTS.md L37 说"先弹并发卡"，`/dispatch` 实际走计划批准不弹卡（用户主动入口）。是否在文档补一条"用户主动 /dispatch 时以计划批准替代确认卡"由汇总工位裁决。
8. **本审计为静态只读盘点**：未运行插件、未跑测试；机制的实际触发以测试套件与宿主运行为准。`test/` 在 .gitignore（AG-21），本报告未把测试断言作为证据来源。

---

（完）
