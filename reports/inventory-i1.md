# 工位报告：I1 闸族盘点（TEST-DOC 阶段1）

- 任务：task-44「I1 闸族盘点与缺口清单」
- 工位：TEST-DOC 批次 I1（worker 实现岗）
- 写域：`test/coverage/I1.md`、`reports/inventory-i1.md`（本文件）
- 结论交付：`test/coverage/I1.md`（第一节覆盖映射 + 第二节缺口清单与新用例提案）

## 一、结论

1. 六个闸族模块全部完成覆盖映射，覆盖状态：`gate.mjs` 已覆盖、`plan-gate.mjs` 已覆盖、`dispatch-gate.mjs` 部分覆盖（主套件口径）、`todo-gate.mjs` 已覆盖、`gate-state.mjs` 部分覆盖（无直接单测、全部经 gate 间接）、`concurrency.mjs` 已覆盖。
2. 主套件实测基线（全部 0 失败）：`test-plan-gate.mjs` 475、`test-concurrency-count.mjs` 87、`test-contract.mjs` 34、`test-command-dispatch.mjs` 95、`test.mjs` 1752（四分片合计）。任务书给定的 475 与 95 与实测一致。
3. 已识别缺口 10 项（G-01..G-10），其中代码行为缺口 6 项（plan-gate 3、concurrency 1、gate-state 2）、清单归属缺口 2 项、标记/编号记录项 2 项；每项给出了文件:行、未覆盖内容、提案用例 ID（I1-PG-*、I1-CC-*、I1-GS-*、I1-DG-*）与验证方法（含变异破坏点）。
4. 任务书两处主套件口径与实测不符：`test-command-dispatch.mjs` 的 95 断言属 `dispatch-command.mjs`，对 `dispatch-gate.mjs` 仅空路由旁路；`test-contract.mjs` 对六模块 0 直接断言。`dispatch-gate` 主体覆盖实际在 `test-integration.mjs` §24/§26.18-20 与 `test-functional.mjs` F20（主套件外），`gate.unfinishedAgentsOfSnapshot` 在 `test-resume.mjs`（主套件外）。已记 O-01/O-02，请 lead 裁定主套件清单。
5. 本阶段只盘点未改任何既有测试与 `lib/`；实测未发现功能性疑似 bug（全部主套件 0 失败）。

## 二、证据

### 2.1 运行证据（本工位实测）

| 命令 | 输出 |
| --- | --- |
| `node test/test-plan-gate.mjs` | `=== 结果: 475 通过, 0 失败 ===`（18 节；§1 7、§2 20、§3 9、§4 20、§5 58、§6 23、§7 6、§8 39、§9 25、§10 25、§11 29、§12 30、§13 29、§14 27、§15 39、§16 33、§17 25、§18 31） |
| `node test/test-concurrency-count.mjs` | `=== 并发计数回归: 87 通过, 0 失败 ===` |
| `node test/test-contract.mjs` | `=== 跨插件契约: 34 通过, 0 失败 ===` |
| `node test/test-command-dispatch.mjs` | `=== 结果: 95 通过, 0 失败 ===`（§1 9、§2 4、§3 10、§4 9、§5 6、§6 22、§7 6、§8 7、§9 12、§10 10） |
| `node test/test.mjs` | `=== 结果: 1752 通过, 0 失败 ===`；四分片闸族节断言数见 `test/coverage/I1.md` 1.8 表 |
| `node test/test-resume.mjs` | `=== 结果: 56 通过, 0 失败 ===`（[A] 15、[B] 6、[C] 15、[D] 7、[E] 1、[F] 12） |
| `node test/test-integration.mjs` | `=== 464 通过, 0 失败 ===`（§24 74、§26.18 8、§26.19 5、§26.20 8） |
| `node test/test-functional.mjs` | `=== 21 通过, 0 失败 ===`（F20 5 条） |

断言数统计口径：运行期 `✓` 行按节标题分段计数；`check(` 静态调用数仅作参照（`test-plan-gate` 静态 436、运行 475，差异来自循环展开）。

### 2.2 源码证据（文件:行）

- `lib/gate.mjs`：`installConcurrencyGate` 718、`inFlightCount` 399、`pendingDispatchCount` 405、中断标志 392-396、`unfinishedAgentsOfSnapshot` 780、生命周期转发 851-860、`resetConcurrencyConfirmation` 867、`__test` 735。
- `lib/plan-gate.mjs`：TTL/CAP 常量 75/78、`notePlanIntent` 149、`readPlanIntent` 164、`readPlanApproval` 185、`consumePlanApproval` 215、`inferLanesFromPlan` 579、`isModelTierMissing` 610、`installPlanGate` 674（catch 降级 719-733）、`__resetPlanGate` 734。
- `lib/dispatch-gate.mjs`：导出面 129-212、`runningCount` 574、`pendingDispatchCount` 585、`resetDispatchGateState` 812、`dispatchGateState` 830、`installDispatchGate` 860。
- `lib/todo-gate.mjs`：`evaluateTodoRegression` 464、`taskOwnerMissing` 697、`evaluateCompleteOwnerBackfill` 715、`analyzeBoardOwnership` 739、`toNamedTaskView` 772、`todoSnapshotOf` 1251、`liveChildIds` 1262、`hasTodoThisTurn` 1280、`setTodoSeen` 1291、`installTodoGate` 1651、`SESSION_MAP_CAP` 218。
- `lib/gate-state.mjs`：`createGateState` 15、`MAX_CONFIRMATION_EPOCHS` 98、确认/撤销/下调 126/158/202、纪元 236/276/300/326、unavailable 395/407。
- `lib/concurrency.mjs`：`deepCapFor` 44、`scoreTask` 268、`maskMentions` 1045、`analyzeModality` 1170、`extractUnits` 1357、`analyzeTask` 1463、`hitQuote` 1662、`reasoningPlanOf` 1877、`planVerdictOf` 1902、`verdictForConcurrency` 1934、`buildReasoningBrief` 2362、`buildReasoningReport` 2396。

### 2.3 覆盖归属的判定证据

- 逐节符号/标签归属：按各套件节标题（`sectionMark`、`console.log('§…')`、`console.log('[N]…')`）切段，统计节内断言数与六模块导出符号命中的脚本化结果；再用 `ops_grep` 对候选缺口逐条复核（见 `test/coverage/I1.md` 1.2-1.8 的表）。
- 零引用的判定：`createGateState`、`extractUnits` 在全仓 `test/` 下 `ops_grep` 无命中；`unfinishedAgentsOfSnapshot` 在 `test-resume.mjs:59` 命中（补充套件已覆盖）。
- dispatch-gate 主套件内断言数：`test-main-3.mjs` [58] `check('[58] A-08` 9 条（1445-1560）、[61] `check('[61] B2-1-1[2-7]` 6 条（2429-2482），合计 15；`test-command-dispatch.mjs` 无 `installDispatchGate` 命中。
- 四分片顺序：`test/test.mjs:16-20` 物理顺序 `await runMain1..4`；四分片节标题行号与运行断言数见 `test/coverage/I1.md` 1.8。

## 三、文件

### 只读清单（本工位未修改）

- `lib/gate.mjs`、`lib/plan-gate.mjs`、`lib/dispatch-gate.mjs`、`lib/todo-gate.mjs`、`lib/gate-state.mjs`、`lib/concurrency.mjs`
- `test/test-plan-gate.mjs`、`test/test-concurrency-count.mjs`、`test/test-contract.mjs`、`test/test-command-dispatch.mjs`、`test/test.mjs`、`test/test-main-1.mjs`、`test/test-main-2.mjs`、`test/test-main-3.mjs`、`test/test-main-4.mjs`
- 复核参考（只读）：`test/support.mjs`、`test/test-harness.mjs`、`test/test-resume.mjs`、`test/test-integration.mjs`、`test/test-functional.mjs`、`lib/dispatch-command.mjs`

### 写入清单

- `test/coverage/I1.md`（新建；覆盖映射 + 缺口清单/新用例提案）
- `reports/inventory-i1.md`（新建；本五段报告）

## 四、决策

1. **断言数口径**：以运行期实际断言数为准（按节标题分段计数），静态 `check(` 数只作参照；差异处（`test-plan-gate` 436→475、`test-concurrency-count` 69 静态→87 运行）在文档中显式标注。
2. **模块归属口径**：节内主题单一则整节计入该模块；联合节（如 [40][41][42][58][59][60][63][64][66]）标记「部分/混合」，并给出可核对的代表用例；模块级另给「涉及断言（下界）」= 直接引用该模块导出符号的 `check` 数。
3. **主套件清单**：不自行改动任务书口径；以实测差异记 O-01/O-02，并提出 G-07 由 lead 裁定。若裁定「按实际覆盖来源统计」，建议把 `test-integration.mjs` §24/§26.18-20 与 `test-resume.mjs` [A] 纳入闸族主证据清单。
4. **dispatch-gate 缺口处理**：主体行为已有 integration/functional 覆盖，不重复造断言（避免双份维护）；只在主套件要求自足时才追加 I1-DG-1..4，且需 lead 批准。
5. **只记录不修**：本阶段未修改任何 `lib/` 与既有测试；G-01..G-06 留给 G 阶段（待 lead send_message 通知后开工），G-09/G-10 为质量改进/记录项。
6. **疑似 bug**：无功能性疑似 bug；O-01/O-02/O-03 为文档口径与标记层面的偏差，不影响代码行为。

## 五、未解决问题

1. **主套件清单归属（G-07）**：`test-contract.mjs` 与 `test-command-dispatch.mjs` 对闸族六模块的实际断言为 0（前者）与 0 直接（后者），`dispatch-gate` 主体在 `test-integration.mjs`，`gate.unfinishedAgentsOfSnapshot` 在 `test-resume.mjs`。请 lead 裁定：口径按「任务书列名」还是按「实际覆盖来源」；该裁定影响 G 阶段补缺口时的落点与断言只增不减的对账基线。
2. **`[35]` 段号空档（G-10）**：四分片标题序号 [34]→[36] 缺 [35]，无源码段落对应。是否属历史移除需查版本记录（本工位未查 git 历史，避免越界）；若后续补段先核锚表。
3. **段落标记统一（G-09）**：5 节用 `console.log` 而非 `sectionMark`，影响 `getCurrentSection` 异常定位。统一需改 `test-main-*.mjs`（test.mjs 体系文件，非本工位写域），待 lead 指派。
4. **plan-gate 批准 TTL 与 intent 容量上限**：G-02/G-03 的补测需确认 `PLAN_GATE_CAP=256` 是否属对外承诺语义（当前仅内部防无界增长）；若只是防御性实现，提案用例可标为「防御回归」而非行为契约。
