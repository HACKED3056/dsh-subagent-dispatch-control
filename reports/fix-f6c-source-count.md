# F6c 最小修复：结构推断按 DAG 源节点数（消除链式授权虚高）

- 工位：fix-f6c-source-count（三层结构修复层 F6c）
- 任务：task-32（共享任务板）；来源：F6a 报告 reports/fix-f6a-auth-structure.md 未解决问题第 6 条（lead 仲裁）
- 日期：2026-12-07
- 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control
- 修复对象：lib/plan-gate.mjs 的 inferLanesFromWorkflowStructure（结构推断计数口径）及其紧邻注释
- 边界：只改计数口径。优先级（显式 > 串行 > 结构 > unparsed）、并发标注判据、F6b 阶段护栏、
  多重 fail-closed 保底（疑似阶段行解析失败 / 同号阶段行重复 / 旧写法同号）、解锁条件全部原样不动

## 一、结论

F6a 的「按工位数计数」导致链式计划授权虚高（与 F6b 修的 G2 同族：授权通胀，方向危险）。
本工位按 lead 仲裁口径把计数改为 **本阶段内 DAG 源节点数**（本阶段内无入边的节点数），
消除虚高且不误伤真实并发形态：

- **链式 A→B→C**（实际并发度 1）：修复前 lanes=3 / structure / **解锁并发 / 上限 3**
  → 修复后 lanes=1 / structure / **不解锁 / 无上限**（真实批准路径实测，见 2.1/2.2）。
- **A→B + C 独立**（实际并发度 2）：修复前 lanes=3 / 上限 3 → 修复后 **lanes=2 / 上限 2**。
- **2 个独立工位**：2 → 2（不变，收紧不误伤）。
- **单工位**：1 / 不解锁（不变）。
- **跨阶段入边不影响本阶段并发度**：阶段2 两工位都依赖阶段1 的工位 A → 仍 2
  （跨阶段边表达阶段先后，不表达阶段内并发度；只有**同阶段内**的入边才扣减源节点数）。
- **多阶段标并发取最大值、不累加**：阶段1 链式（源 1）+ 阶段2 三个独立（源 3）→ 3（不是 4、不是 5）。
- **优先级不变**：显式路数 > 串行 > 结构 > unparsed；无并发标注 / 解析不到 → undefined（不授权）。
- **安全方向**：源节点数是最大并发度的安全下界，授权只可能等于或小于实际并发度
  （两来源取并：node.deps 与 workflow.edges 任一声称有入边即不算源节点——宁少算、不多算授权）。

验收结果：

| 检查项 | 结果 |
|---|---|
| node test/test-plan-gate.mjs | **419 通过 / 0 失败**（既有 386 + 新增 §16 共 33 条） |
| node test/test-integration.mjs | **464 通过 / 0 失败** |
| node test/test-command-dispatch.mjs | **85 通过 / 0 失败** |
| node test/test.mjs | **1752 通过 / 0 失败** |
| node --check lib/plan-gate.mjs && node --check test/test-plan-gate.mjs | 通过 |
| node test/test-mutation.mjs --check-anchors | **87/87 通过**（未改锚表） |

改动量（逐字重建对比，只计本工位改动）：lib/plan-gate.mjs **+59 / -12**
（文件头批准语义段 2 处注释 + 结构推断区注释 + `inferLanesFromWorkflowStructure` 函数体；
文件 690 → 739 行）。注：`git diff --stat lib/plan-gate.mjs` 显示 +277 / -18，其中 +218 / -6
是**上一批 F6a/F6b 未提交改动**（见 reports/fix-f6a-auth-structure.md、
reports/fix-f6b-auth-inflation.md），不是本工位产物；本工位净增仅上述 +59 / -12。
test/test-plan-gate.mjs 末尾只追加 §16（+181 行，33 条断言）；报告新建。
既有断言零漂移：386 → 419 全部来自 §16 新增，§1-§15 一条未改。

## 二、证据

### 2.1 修复前后实测对比（真实批准路径，非纯函数）

探针为仓库外临时脚本（不入库）：fake `ctx.on` 捕获真实 `installPlanGate` 的 `tools/execute`
listener → 构造 `exit_plan_mode` 且 `next()` 返回宿主真实形状 `{approved:true}` →
读 `readPlanApproval` 与 gate 状态（`isConcurrencyConfirmed` / `confirmedConcurrencyLimit`）。
每个用例独立 agent（状态 fresh）。「修复前」= 当前仓库代码仅把源节点扣减一行关闭（
`if (hasIntraStageInbound.has(node.id)) continue` 注释掉，即回到 F6a 的工位数口径）的副本，
确保对比只反映本工位改动。

| 计划结构（均为 `- 阶段N（并发）` 列表写法） | 修复前 lanes / source / 解锁 / 上限 | 修复后 |
|---|---|---|
| 链式 `工位A → 工位B → 工位C`（同阶段） | **3 / structure / true / 3** | **1 / structure / false / undefined** |
| `工位A → 工位B` + 工位C 独立 | **3 / structure / true / 3** | **2 / structure / true / 2** |
| 2 个独立工位 | 2 / structure / true / 2 | 2 / structure / true / 2（不变） |
| 单工位 | 1 / structure / false / undefined | 1 / structure / false / undefined（不变） |
| 阶段1（独立）1 工位；阶段2（并发）两工位都 `依赖 A` | 2 / structure / true / 2 | 2 / structure / true / 2（不变） |
| 阶段1（并发）链式 A→B；阶段2（并发）三个独立工位 | 3 / structure / true / 3 | 3 / structure / true / 3（不变） |
| F4 列表：阶段1（并发）2 独立工位 + 阶段2（复核）1 工位 | 2 / structure / true / 2 | 2 / structure / true / 2（不变） |

关键对比（修复前 → 修复后）：

```
链式 A→B→C（实际并发 1）  : lanes 3 / structure / 解锁 true  / 上限 3
                          → lanes 1 / structure / 解锁 false / 上限 undefined
A→B + C 独立（实际并发 2）: lanes 3 / structure / 解锁 true  / 上限 3
                          → lanes 2 / structure / 解锁 true  / 上限 2
```

修复前后原始输出（JSON，探针实测）：

```json
// 修复前（工位数口径）
{"链式 A→B→C":{"lanes":3,"source":"structure","confirmed":true,"limit":3},
 "A→B + C 独立":{"lanes":3,"source":"structure","confirmed":true,"limit":3},
 "2 独立工位":{"lanes":2,"source":"structure","confirmed":true,"limit":2},
 "单工位":{"lanes":1,"source":"structure","confirmed":false},
 "跨阶段入边（阶段2 两工位依赖阶段1 A）":{"lanes":2,"source":"structure","confirmed":true,"limit":2},
 "两阶段并发（链1 + 独立3）":{"lanes":3,"source":"structure","confirmed":true,"limit":3},
 "F4 列表（并发 2 独立 + 复核 1）":{"lanes":2,"source":"structure","confirmed":true,"limit":2}}

// 修复后（本阶段 DAG 源节点数口径）
{"链式 A→B→C":{"lanes":1,"source":"structure","confirmed":false},
 "A→B + C 独立":{"lanes":2,"source":"structure","confirmed":true,"limit":2},
 "2 独立工位":{"lanes":2,"source":"structure","confirmed":true,"limit":2},
 "单工位":{"lanes":1,"source":"structure","confirmed":false},
 "跨阶段入边（阶段2 两工位依赖阶段1 A）":{"lanes":2,"source":"structure","confirmed":true,"limit":2},
 "两阶段并发（链1 + 独立3）":{"lanes":3,"source":"structure","confirmed":true,"limit":3},
 "F4 列表（并发 2 独立 + 复核 1）":{"lanes":2,"source":"structure","confirmed":true,"limit":2}}
```

### 2.2 端到端：第二路是否真被拦（真实 plan-gate + 真实 installConcurrencyGate）

第 1 路 `subagent/start` 已在跑，随后派第 2 路（`tools/execute` 走真实并发闸）：

修复前：

```json
{
  "链式 A→B→C": { "approvalLanes": 3, "lanesSource": "structure",
                  "isConcurrencyConfirmed": true, "limit": 3,
                  "secondLaneBlocked": false, "messageHead": null },
  "A→B + C 独立": { "approvalLanes": 3, "lanesSource": "structure",
                   "isConcurrencyConfirmed": true, "limit": 3,
                   "secondLaneBlocked": false, "messageHead": null }
}
```

修复后：

```json
{
  "链式 A→B→C": { "approvalLanes": 1, "lanesSource": "structure",
                  "isConcurrencyConfirmed": false,
                  "secondLaneBlocked": true,
                  "messageHead": "并发派发被拦下：本会话本轮尚未确认并发方案。检测到本会话本轮已有 1 路派发在进行中" },
  "A→B + C 独立": { "approvalLanes": 2, "lanesSource": "structure",
                   "isConcurrencyConfirmed": true, "limit": 2,
                   "secondLaneBlocked": false, "messageHead": null }
}
```

即：链式计划端到端**真的不再解锁第二路**（不只是批准条目数字变化），而 A→B + C 独立
仍解锁且上限恰为 2（第 3 路仍会被拦）。这正是「授权不得超出实际并发度」的落点。

### 2.3 计数口径实现细节（fail-closed 方向）

- 源节点 = 本阶段内**无入边**的节点；入边来源取并：`node.deps`（解析器回填的依赖反查表）
  与 `workflow.edges`（边表）。任一来源声称有入边即不算源节点（宁少算、不多算授权）。
- **跨阶段入边跳过**：`from` 与 `to` 的 `node.stage` 不同（或 `from` 不在节点表内）→ 不计入
  本阶段入边。理由：阶段的先后由阶段划分本身表达；若把跨阶段边也算作本阶段入边，
  阶段2 会因依赖阶段1 而源节点数变 0 → 推断不出 → 把「真实并发 2 路」误判成不授权（收紧过度）。
- 同一阶段号出现多行 / 疑似阶段行解析失败 / 旧写法阶段行同号 → 仍整体不推断（F6a 保底原样保留）。
- 无并发标注 / 并发阶段无源节点 / 非字符串 / workflow 为 null / nodes 空 / 函数内异常 → undefined。

### 2.4 测试：§16 只追加，§15 零回归

- 只改代码、未加 §16 时跑 `node test/test-plan-gate.mjs` → **386 通过 / 0 失败**
  （§1-§15 既有断言零漂移的直接证据；F6a 的 §15 全量断言在源节点口径下全绿——
  这些用例全无阶段内入边，源节点数 = 工位数，故语义未变）。
- 追加 §16 后 → **419 通过 / 0 失败**（+33 条；既有断言一字未改，只增不减）。
- §16 覆盖（a-h 对应任务验收块）：
  - a) 链式 A→B→C → 1 / structure / 不解锁 / 无上限 + 解析事实对照（nodes/deps）共 5 条。
  - b) A→B + C 独立 → 2 / structure / 解锁上限 2，共 3 条。
  - c) 2 个独立工位 → 2 / 解锁上限 2，共 2 条。
  - d) 单工位 → 1 / 不解锁 / 无上限，共 3 条。
  - e) 跨阶段入边不影响本阶段并发度 → 2 / 解锁上限 2 + 解析事实对照；对照用例
    （阶段内链 C 依赖同阶段 B → 源节点仅 B → 1 不授权）共 4 条。
  - f) 两阶段都标并发（源 1 + 源 3）→ 3；显式断言「不是累加 4」「不是累加 5」共 4 条。
  - g) §15 零回归复跑 7 条：§15a（F4 列表 2 独立）→ 2/structure/解锁/上限 2、§15b → 1/structure/
    不授权、§15c → 1/unparsed/不授权、§15d → 3/解锁/上限 3、§15g 显式 3 路优先 → 3/explicit/上限 3、
    §15e「两路并发」→ 2、§15f「阶段两路」→ undefined。
  - h) 既有断言零漂移 5 条：§2 两例、§14「阶段2 并发」→ undefined、§6 无路数计划、
    F6a fail-closed 保底（旧写法同号阶段 → 1/unparsed/不授权）。
- 因本修复语义改变的既有条目：**0 条**（§15 全部 39 条断言原样跑绿，无需改任何期望值）。

### 2.5 全量套件与锚校验（逐条实测）

```
$ node --check lib/plan-gate.mjs && node --check test/test-plan-gate.mjs
（无输出，通过）

$ node test/test-plan-gate.mjs
=== 结果: 419 通过, 0 失败 ===

$ node test/test-integration.mjs
=== 结果: 464 通过, 0 失败 ===

$ node test/test-command-dispatch.mjs
=== 结果: 85 通过, 0 失败 ===

$ node test/test.mjs
=== 结果: 1752 通过, 0 失败 ===

$ node test/test-mutation.mjs --check-anchors
锚点校验：87/87 通过
```

（test/ 在 .gitignore 中，故 `git diff --stat` 不显示 test/test-plan-gate.mjs。）

### 2.6 变异锚候选（三个均已实测「find 串恰好命中 1 次 + 施加后套件变红 + 恢复后 419/0」）

```js
{
  id: '候选一（核心：改回工位数口径）',
  title: 'F6c 源节点扣减被删：结构推断退回按工位数计数（链式授权虚高复发）',
  invariant: '并发阶段的路数必须按本阶段内 DAG 源节点数计数（本阶段内有入边的节点不算并发路数）；删掉扣减后链式 A→B→C 被算成 3 路、A→B + C 被算成 3 路 → 授权虚高',
  expect: 'test-plan-gate.mjs「§16a.1」「§16a.3」「§16a.4」「§16b.1」「§16b.3」「§16e.4」应红（共 6 条）',
  file: 'lib/plan-gate.mjs',
  find: [
    '      if (hasIntraStageInbound.has(node.id)) continue',
    '      sourceNodesPerStage.set(node.stage, (sourceNodesPerStage.get(node.stage) ?? 0) + 1)',
  ].join('\n'),
  replace: [
    '      // [变异] 不扣减本阶段内有入边的节点（改回按工位数计数）',
    '      sourceNodesPerStage.set(node.stage, (sourceNodesPerStage.get(node.stage) ?? 0) + 1)',
  ].join('\n'),
},
{
  id: '候选二（跨阶段入边口径）',
  title: 'F6c 跨阶段入边被当作本阶段入边：阶段2 依赖阶段1 时源节点数被清空（真实并发被误判不授权）',
  invariant: '跨阶段入边不影响本阶段并发度；把跨阶段边也算作本阶段入边后，阶段2 两工位都依赖阶段1 → 源节点 0 → 推断不出 → 真实 2 路并发被拒（收紧过度，方向虽安全但误伤）',
  expect: 'test-plan-gate.mjs「§16e.1」「§16e.2」应红（共 2 条）',
  file: 'lib/plan-gate.mjs',
  find: '      if (fromStage === undefined || fromStage !== toStage) return',
  replace: '      // [变异] 跨阶段入边也计入本阶段入边（按全局源节点数）',
},
{
  id: '候选三（取最大不累加，与 M91 同族）',
  title: 'F6c 并发阶段源节点数取累加而非最大值：两阶段标并发被算成 4 路（授权虚高）',
  invariant: '多阶段标并发取各阶段源节点数的最大值（不累加）；累加会把顺序执行的阶段算成同时在跑',
  expect: 'test-plan-gate.mjs「§15d.1」「§15d.2」「§15d.3」「§16f.1」「§16f.2」「§16f.4」「§16g.4」应红（共 7 条）',
  file: 'lib/plan-gate.mjs',
  find: [
    '    let maxSources = 0',
    '    for (const count of sourceNodesPerStage.values()) {',
    '      if (count > maxSources) maxSources = count',
    '    }',
  ].join('\n'),
  replace: [
    '    let maxSources = 0',
    '    for (const count of sourceNodesPerStage.values()) {',
    '      maxSources += count // [变异] 累加而非取最大',
    '    }',
  ].join('\n'),
}
```

- 三个 find 串都在**代码行**（不是注释），满足 `--check-anchors` 与 §13g「假锚搬进注释」同款判据。
- 实测红点（临时替换后跑套件，跑完即恢复，仓库无残留）：
  - 候选一 → 退出码 1，6 条红：§16a.1、§16a.3、§16a.4、§16b.1、§16b.3、§16e.4。
  - 候选二 → 退出码 1，2 条红：§16e.1、§16e.2。
  - 候选三 → 退出码 1，7 条红：§15d.1、§15d.2、§15d.3、§16f.1、§16f.2、§16f.4、§16g.4。
  - 每次恢复后回到 419 通过 / 0 失败。
- 各变异下「不误伤 / 不回归」断言（§16c、§16d、§16g 其余条目、§16h）保持绿，符合预期。
- 候选**未写入 test/test-mutation.mjs**（任务写域明确禁止改锚表，锚表是单一事实源）；
  是否采纳、锚号是否用 M88 起由 lead 决定。采纳后锚总数 87 → 90。
  注：候选三与 F6a 报告里的 M91 候选同族（都是「取最大变累加」），若 M91 已入组则本候选不重复入组。

## 三、文件

### 3.1 只读清单

- reports/fix-f6a-auth-structure.md（F6a 口径与未解决问题第 6 条——本任务的来源；§15 断言基线）
- reports/fix-f6b-auth-inflation.md（F6b 阶段护栏口径，本次不得回退）
- reports/audit-verify-code.md（第五节 G2 定级与实测口径）
- lib/workflow-plan.mjs（parsePlanWorkflow 输出形状：nodes 带 id/stage/worker/deps，edges 带 from/to；
  跨阶段依赖边与阶段内顺序边的语义核对；**阶段标签不进输出**，故结构推断仍按同形判据从原文读标签）
- lib/gate.mjs / lib/gate-state.mjs（markConcurrencyConfirmed / isConcurrencyConfirmed /
  confirmedConcurrencyLimit 语义核对）
- lib/tools.mjs（approvalLanesOf 只读 lanesSource，不区分 explicit/structure，本修复不涉及文案）
- test/test-plan-gate.mjs（§1-§15 既有口径，改动前）
- test/test-mutation.mjs（锚表格式与 M1-M87 编号核对，只读）

### 3.2 写入清单

- lib/plan-gate.mjs（本工位 +59 / -12；`git diff --stat` 的 +277 / -18 含上一批 F6a/F6b 未提交改动）：
  - 文件头批准语义段（:23-25、:32-35）：结构推断口径从「工位数」改「源节点数」，补 F6c 段；
  - 结构推断区注释（:376-401）：补 F6c 计数口径、四类形态与跨阶段入边说明；
  - `inferLanesFromWorkflowStructure`（:431-534，函数体 :440 起）：JSDoc 口径更新 + 函数体新增
    `stageByNodeId` / `hasIntraStageInbound` / `markInbound` / `sourceNodesPerStage` / `maxSources`，
    删 `workersPerStage` / `maxWorkers`。
- test/test-plan-gate.mjs（末尾追加 §16，:1992 起，181 行 / 33 条断言；既有 §1-§15 一字未动）
- reports/fix-f6c-source-count.md（本报告，新建）

### 3.3 明确未写入

tools.mjs / workflow-plan.mjs / client.js / inject.mjs / test-mutation.mjs / 其它测试均未动；
部署目录未同步（按纪律已提交批次才部署）。

## 四、决策

1. **计数口径按 lead 仲裁执行（源节点数），不按用户原裁决的「工位数」**：F6a 的工位数口径会
   让链式计划解锁 3 路（实际并发 1），违反「授权不得超出实际并发工位数」，且与 F6b 修的 G2
   同族（授权通胀）。本修复只收紧，不放松；用户可否决（记录在 task-32 描述里）。
2. **跨阶段入边不计入本阶段入边**：阶段先后由阶段划分表达；若把跨阶段边算成本阶段入边，
   阶段2 依赖阶段1 时源节点数会变 0 → 推断不出 → 真实 2 路并发被误判成不授权（收紧过度）。
   任务口径明确要求「跨阶段入边不影响本阶段并发度」，实现按此。
3. **入边来源取并（node.deps + edges）而非单一来源**：两个来源在正常解析下等价，但取并能在
   任一来源缺字段时仍保守（宁少算、不多算授权）；只用 edges 会在 workflow 只有 deps 无 edges
   的非常规输入下放大授权，方向不安全。
4. **保持「取最大值、不累加」**：F6a 口径保留（§15d 零回归）；跨阶段累加会把顺序执行的阶段
   算成同时在跑，授权虚高。
5. **保持全部 fail-closed 保底与优先级**：疑似阶段行解析失败、同号阶段行重复、旧写法同号
   → 整体不推断；显式 > 串行 > 结构 > unparsed。本修复不改这些判据（§16g/§16h 钉住）。
6. **不写锚表**：三个候选锚只落报告；写域禁止改 test/test-mutation.mjs。候选三与 F6a 的 M91
   同族，入组前需去重。
7. **未改 workflow-plan.mjs**：源节点判定所需的节点集合、阶段归属、deps/edges 全部来自
   parsePlanWorkflow 的既有输出，无需改解析器（写域也禁止）。

## 五、未解决问题

1. **「源节点数」是最大并发度的下界，不是精确值**：例如阶段内 A、B 两个源节点都汇入 C
   （A→C、B→C）→ 源节点 2，实际最大并发度确为 2（正确）；但阶段内存在「A→B，同时 C、D 独立」
   → 源节点 3（A、C、D），实际同一时刻最多 3 路（正确）。真正会低估的形态是阶段内带「分支汇合
   后继续分叉」的长链（如 A→B，C 依赖 B，D 依赖 C 且 E 独立 → 源 2，但若 B、C 之间有并行段则
   可能更高）——本实现按阶段内 DAG 源节点数计，属任务口径明确规定的安全下界，接受低估
   （授权不得超出实际并发度，低估安全）。
2. **旧写法（`阶段N：…`）仍无法标注「并发」**：F6a 的未解决问题 1 原样存在（结构推断只认列表
   阶段行标签）；本修复未涉及。
3. **lanesSource='structure' 的下游呈现**：F6a 的未解决问题 3 原样存在（tools.mjs 不区分
   explicit/structure，回执不披露来源）；本修复未涉及，写域也禁止改 tools.mjs。
4. **结构推断结果不落盘留痕**：批准条目只有 lanes/lanesSource，没有「源节点明细」（哪个阶段
   几个源节点）。若后续要审计「为什么推断成 N」，需在批准条目加字段并改 tools.mjs 呈现面
   （写域外）→ 登记给 lead。
5. **阶段内「依赖 阶段N 全部」指向本阶段**：`- 阶段2（并发，依赖 阶段2 全部）` 会把阶段2 内
   每个节点都连上同阶段全部其它节点 → 源节点数 0 → 推断不出（不授权，方向安全）。该形态本身
   语义可疑（自依赖），当前 fail-closed 行为可接受，未额外加警告。
6. **候选锚未加入锚表**：写域禁止；采纳后需同步锚总数 87 → 90 及预检脚本/更新日志里的锚数字，
   并与 F6a 报告的 M91 去重（候选三同族）。
7. **部署目录未同步**：按纪律已提交批次才部署；本批改动尚未提交，由 lead 在提交后处理。
8. **update.md / TODO.md 未改**：按 F1 落地的机检口径，变更日志字段由 lead 收尾提交时补齐
   （本工位写域不含这两份文件）。
