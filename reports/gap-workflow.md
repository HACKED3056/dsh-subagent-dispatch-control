# G3 工位报告：工作流命令族缺口用例（G3a + G3b1 + G3b2 全 pass）

- 批次：TEST-DOC 阶段 2（G3）；工位：i3-workflow（续接 I3 同域 worker）；任务：G3a=task-52、G3b1=task-60、G3b2=task-64。
- 上游：`test/coverage/I3.md` 缺口清单、lead 拆分与口径裁定。
- 写域：`test/test-gap-workflow.mjs`、`test/coverage/G3.md`、`reports/gap-workflow.md`；lib/ 与既有 test/ 只读。
- 状态：G3 域三 pass 全部完成，本任务收尾。

## 一、结论

1. G3 三 pass 已全部落地：G3a（workflow-plan G01-G07 + completion G23-G26，11 项，task-52）、G3b1（command G09-G12 + dispatch-command G15/G17/G18 + G14/G19 源码级护栏，9 项，task-60）、G3b2（tools G20/G21/G22 + 候选 C01 转回归用例 + C03 记录结论，task-64）。共 23 项缺口落地（C03 为记录结论，不建用例）。
2. 套件现状：`test/test-gap-workflow.mjs` 814 行、125 条断言（G3a 47 + G3b1 42 + G3b2 36），实跑全绿：`=== 结果: 125 通过, 0 失败 ===`。
3. 本域既有套件复跑零回归：`test-plan-gate.mjs` 475/0、`test-command-dispatch.mjs` 95/0、`test-tier-command.mjs` 93/0、`test.mjs` 1752/0。
4. 断言只增不减：既有套件与 lib/ 未修改（工作树核对通过）；gap 套件独立可跑、不启动 DSH、不写真实 `~/.dsh`（偏好/台账重定向到临时 HOME），全部为纯函数或本地假 ctx/假服务。
5. 候选核对结论：C01 同名工位重复且同 `→` 链的顺序边行为正确（仅一条 A→B、无自环、恰一条重复警告），属「行为正确但无断言」的覆盖缺口，已补回归用例；C03 病态 answer / 空路由卡片降级已由既有 [64]/[66]/[67] 覆盖（证据见 2.5），非缺口，记录不建用例。
6. 未发现功能 bug；记录项只有不可达/防御分支（G16/C02/C04 与 G20 防御截断、G05 空列表项分支）与 C03 既有覆盖结论，均不修 lib/。

## 二、证据

### 2.1 实跑输出

| 命令 | 结果 |
| --- | --- |
| `node test/test-gap-workflow.mjs` | === 结果: 125 通过, 0 失败 === |
| `node test/test-plan-gate.mjs` | === 结果: 475 通过, 0 失败 === |
| `node test/test-command-dispatch.mjs` | === 结果: 95 通过, 0 失败 === |
| `node test/test-tier-command.mjs` | === 结果: 93 通过, 0 失败 === |
| `node test/test.mjs` | === 结果: 1752 通过, 0 失败 === |

### 2.2 G3a 用例与断言（套件内行号）

| 节 | 缺口 | 断言数 | 覆盖分支（lib 行号） |
| --- | --- | --- | --- |
| [G01] L75-83 | 自依赖静默忽略 | 4 | `workflow-plan.mjs:548-550`（`dep === id` 不落边 → 无自环、deps=[]、零警告） |
| [G02] L85-99 | 阶段序号非法（列表/旧写法） | 5 | `workflow-plan.mjs:361-363`、`:404-406`（警告并跳过，不产节点） |
| [G03] L101-110 | 阶段行依赖子句为空 | 4 | `workflow-plan.mjs:510-515`（节点照常入表、不落边、警告「阶段行依赖子句为空，已忽略」） |
| [G04] L112-125 | 制表符缩进按 4 空格宽归属 | 4 | `workflow-plan.mjs:166-170`、`:344-346`（tab 写法与 4/8 空格写法逐项等价） |
| [G05] L127-143 | 空列表项不产节点、终止列表区 | 3 | `workflow-plan.mjs:337-390`（其后阶段行重开、零警告；分支不可达说明见 2.5） |
| [G06] L145-162 | 无括号工位项不猜摘要 | 6 | `workflow-plan.mjs:455-459`（行内/列表两形态：summary 键缺席、worker 原样、modelTier undefined、零警告） |
| [G07] L164-180 | 括号三段式大小写/空白容错 | 5 | `workflow-plan.mjs:107-108`、`:250-272`（provider/model/modelTier/effort 归位且保留原大小写） |
| [G23] L240-270 | parentSessionId 缺失/非字符串 | 4 | `completion.mjs:208-214`（不记账不注入；合法值对照注入恰一条） |
| [G24] L272-284 | post-execute 内异常降级 | 4 | `completion.mjs:231-276`（返回 downstream 引用相等、next 恰一次、warn 恰一条含原因） |
| [G25] L286-303 | 下游 additionalContexts 合并顺序 | 4 | `completion.mjs:261-269`（completion 在首位 form=snapshot、下游引用相等在末位、共 2 条） |
| [G26] L305-328 | lastAssistantMessage 非数组/字符串载荷 | 4 | `completion.mjs:122-135`（不抛错、仍注入、无「最后一条回复」行） |
| 合计 | 11 缺口 | 47 | — |

### 2.3 G3b1 用例与断言（套件内行号）

| 节 | 缺口 | 断言数 | 覆盖分支（lib 行号） |
| --- | --- | --- | --- |
| [G09] L357-398 | firstSelectedOf 平铺答复 / 空 answers | 7 | `command.mjs:215-222`：旧替身 `{ selected:[...] }`（无 answers）命中白名单并写 tier-config 三键；`{ answers: [] }` → error「未获取到选择」且不写绑定；question id=`tier-model` |
| [G10] L400-415 | settings.describe 抛错回退投影白名单 | 3 | `command.mjs:166-171`：describe 抛错 → allowedRoutesOf 投影回退，无投影策略时按父路由绑定；回执含已绑定文案 |
| [G11] L417-434 | 老宿主无 ctx.inject 同步兜底 | 3 | `command.mjs:499-502`：返回 true、注册恰一条 `/tier`、handler 为 async |
| [G12] L436-494 | 降级告警恰一次 | 6 | `command.mjs:462-498`：inject 抛错 → false + warn 恰一条；register 抛错 + 回调二次触发 → false、warn 仍恰一条 |
| [G15] L496-533 | 模型档行 present 分支 | 8 | `dispatch-command.mjs:87-124`：UI 选择渠道 → 界面路由 · 界面 effort + 「（按档位/界面选择自动应用）」；继承渠道 → 父路由 · 父 effort + 「（继承主代理）」 |
| [G17] L535-554 | 单条注册抛错其它继续 | 4 | `dispatch-command.mjs:255-291`：parallel 抛错后 dispatch/team/cc 照常注册、返回 true、warn 恰一条 |
| [G18] L556-589 | getter 抛错 / 非法 signal / hostile error | 7 | `dispatch-command.mjs:142-156`：ctx.get 抛错 → commands 服务不可用 error；非法 signal → AbortController signal；hostile error.message → unknown error |
| [G14] L591-609 | 评分异常 error 分支（源码级） | 2 | `dispatch-command.mjs:180-188`：剔除注释后代码行含「并发流程启动失败：任务评分异常（」且经 errorTextOf 折入单行 |
| [G19] L591-609 | planStructure catch（源码级） | 2 | `dispatch-command.mjs:66-76`：函数存在且 catch 分支返回空串 |
| 合计 | 9 缺口 | 42 | — |

### 2.4 G3b2 用例与断言（套件内行号）

| 节 | 缺口 | 断言数 | 覆盖分支（lib 行号） |
| --- | --- | --- | --- |
| [G20] L628-665 | 树段 / 卡片段两纯装配函数 | 17 | `tools.mjs:640-744`：树段 = 换行 + 前导行 + 缩进树（冻结字面量逐字）；卡片段 = 「计划结构：」+ 树；复用 formatPlanWorkflowTree；null/undefined/非对象/空 nodes/非法 nodes 六形态 → ''；正常 workflow 不出现「共 N 节点 M 边」防御句 |
| [G21] L669-736 | interrupt 降级两分支 | 7 | `tools.mjs:3401-3564`：subagents=undefined → 「本环境没有 subagents 服务…消息通道未投递（标志通道已生效）」；有 resolveName 无 sendMessage → 「没有 sendMessage…标志通道已生效」；两形态目标会话标志均已写入 |
| [G22] L739-794 | check 报告多问题叠加 | 9 | `tools.mjs:892-1096`：白名单问题 + effort 三件套 + 路由固化三类并列恰 3 条、各恰一条、顺序为源码判据序；同报告共存 tier 对账行（effort=max）；两次生成逐字相同 |
| [C01] L797-811 | 同名重复同 → 链 | 3 | `workflow-plan.mjs:464-466`（clauseIds 去重）：节点保留首见 [A, B]、顺序边仅 A→B 一条、恰一条「重复出现」警告；非功能缺口，补回归断言 |
| 合计 | 3 缺口 + 1 候选回归 | 36 | — |

### 2.5 候选核对结论与构造说明

- **C01**：实测 `阶段1：工位A → 工位A → 工位B` → nodes `[A, B]`、edges `[{A→B}]`、warnings 一条「工位 工位A 重复出现，保留首见节点」；`clauseIds.includes` 去重使顺序边不重复也不自环。行为正确（非功能缺口），既有套件无该组合断言 → 转回归用例。
- **C03**：病态 answer / 空路由卡片降级已由既有套件覆盖：`test-main-4` [64] F1-F3（L1007/L1009/L1011，选项描述/段/理由标号串有界）、[66] N8/N9（L1162/L1165，病态多单元有界）、[67] B3a（L1358，白名单为空仍不产生 provider/model）、[67] E4（L1421，answers 为空走旧文案）、[67] F5（L1446，answers 缺失/非法 → splitAnswerBatch 不抛错）。非缺口，记录不建用例。
- **G20 防御截断分支**：`tools.mjs:739-740` 的「共 N 节点 M 边」分支在 `lines.length ≤ nodes*2` 恒成立下不可达（源码自述防御性上限），只登记不建行为用例。
- **G21 反查表构造**：先 `installConcurrencyGate` 假 ctx 并向 `subagent/start`（生产同款挂点）喂启动事件登记「名→会话」，使「本环境没有 subagents 服务」时目标会话仍可解析，覆盖该降级分支。
- **G22 三套 mock**：settings badge 旧三键提供 UI 选择、`tools.definitions` 提供无 provider/model 的 `subagent_glm`（probe 判 fixed）、agent 父路由 header 提供 effort=max；tier 对账行用 `recordConfirmedTier` 写入与白名单精确命中的档位路由。
- **G05 不可达分支**：`workflow-plan.mjs:344-348` 的 `content === ''` 分支在 `rawLine.replace(/[ \t]+$/, '')` 右修剪后不可达（空 bullet 退化为散文行），G05 只钉可观察行为，不冒充覆盖不可达分支。

## 三、文件

### 3.1 只读清单

- `lib/workflow-plan.mjs`、`lib/completion.mjs`、`lib/command.mjs`、`lib/dispatch-command.mjs`、`lib/tools.mjs`（被测模块）
- `lib/route.mjs`、`lib/services.mjs`、`lib/projection.mjs`、`lib/facts-store.mjs`、`lib/badge-sync.mjs`、`lib/tier-config.mjs`、`lib/tier-state.mjs`、`lib/plan-gate.mjs`、`lib/notice.mjs`、`lib/gate.mjs`、`lib/inject.mjs`（行为核对、假 ctx 与反查表构造依据，只读）
- `test/support.mjs`、`test/test-harness.mjs`（断言器与共享 harness，只 import）
- `test/test-plan-gate.mjs`、`test/test-command-dispatch.mjs`、`test/test-tier-command.mjs`、`test.mjs` 及 `test/test-main-1..4.mjs`（回归复跑、C03 覆盖证据）
- `test/coverage/I3.md`、`reports/inventory-i3.md`（上游缺口与裁定）
- `AGENTS.md`、task-52 / task-60 / task-64 任务书（纪律与验收口径）

### 3.2 写入清单

- `test/test-gap-workflow.mjs`（三 pass 顺序追加，现 814 行 / 125 断言）
- `test/coverage/G3.md`（用例登记 + 归属裁定 + 拆分记录 + 自验 + G3b1/G3b2 备注 + 全 pass 汇总）
- `reports/gap-workflow.md`（本文件，五段，覆盖完整 G3）

未修改 `lib/` 与任何既有 test/ 文件；未改锚表、未跑变异闸（不属 G3 验收块）。

## 四、决策

1. **独立 gap 套件**：按 lead 裁定，I3.md 提案的自然归属（test-plan-gate §19、test-tier-command §10、test-command-dispatch §11、test-main-2 [39]、test-main-3 [61]、test-integration §26.26 等）统一改为 `test/test-gap-workflow.mjs` 内独立实现；import 生产函数 + `test/support.mjs` 断言器，避免碰既有套件、保证写域互斥与零回归。
2. **三 pass 拆分（lead 批准）**：G3 原 24 条缺口按模块拆为 G3a（workflow-plan+completion）、G3b1（command+dispatch）、G3b2（tools+候选核对+汇总）；每 pass 均 ≤3 块 ≤20 分钟。
3. **断言口径**：以 `createChecker` 实跑 `✓` 行按节计数，与静态 `check(`/`ok(` 调用点一致（无循环展开）；断言只增不减（47 → 89 → 125）。
4. **G05 处理**：源码分支不可达，但可观察行为（不产节点、终止列表区、可重开）是关键回归面；以行为断言落地并如实登记，不冒充覆盖不可达分支。
5. **G14/G19 处理**：可测性受限不硬造行为用例，改源码级护栏（fs 读取 + 剔除注释行），与 test-command-dispatch §5.4 同款纪律。
6. **G21/G22 构造取舍**：G21 用生产同款 `subagent/start` 挂点登记反查表以覆盖「无 subagents 服务」降级；G22 用三套 mock 同时触发三类 problems，并用「两次生成逐字相同」钉顺序稳定；均为测试构造，不改 lib/。
7. **归属登记**：主套件 = 实际覆盖来源；test-command-dispatch 95 属 dispatch-command 本族、test-plan-gate §8-§18 是 workflow-plan 主证据、四分片无 workflow-plan 直接断言不是缺口；按 lead 裁定写入 G3.md 第二节。
8. **只读纪律**：三 pass 均未改 lib/ 与既有 test/；不可达/防御分支与既有覆盖项只记录不修。

## 五、未解决问题

1. **记录不建用例项（lead 裁定）**：G16（dispatch-command explicit 映射不可达）、C02（command.mjs 两处防御分支）、C04（planStructureCardSegmentOf 截断分支不可达）、G20 防御截断分支、C03（既有覆盖，非缺口）——只保留记录，不进用例。
2. **G05 不可达分支**：`workflow-plan.mjs:344-348` 的 `content === ''` 分支在右修剪后不可达；是否清理或加注释由 lead 裁决，三 pass 均未改 lib/（记录项）。
3. **可测性受限项**：G14（评分异常）、G19（planStructure catch）当前为源码级护栏断言；若后续引入注入接缝可升级为行为用例。
4. **疑似 bug**：三 pass 未发现功能缺陷；上述分支问题均为防御/死代码形态，不是功能 bug。
5. **自验口径**：三 pass 未跑全量变异闸与 test-integration（不属 G3 验收块）；既有套件数字与台账一致（test-plan-gate 475、test-command-dispatch 95、test-tier-command 93、test.mjs 1752）。
6. **G3 域状态**：三 pass 全部完成，本任务为 G3 收尾；后续若把这些用例并入主套件或纳入变异锚，需 lead 另行派发（本批未改锚表）。
