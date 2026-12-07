# F6a 最小修复：G1 授权缺口（结构推断 nodes 数 + 中文数字识别）

- 工位：fix-f6a-structure（三层结构修复层 F6a）
- 任务：task-31（共享任务板）；审计来源：reports/audit-verify-code.md 第五节 G1 / G3
- 日期：2026-12-07
- 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control
- 修复对象：lib/plan-gate.mjs 的计划正文路数判据（parsePlanLaneIntent 及其调用点）+ 批准分支 lanesSource 标注
- 边界：不做 G2（F6b 已封堵，本次护栏原样保留、不回退），不改其它判据语义（串行 / 单路 / 波次 / 阶段护栏全部原样）

## 一、结论

G1（缺授权）与 G3（中文数字不识别）已按用户裁决口径修复：**结构推断（nodes 数）+ 识别中文数字**。

- **G1 结构推断**：批准分支先跑 `parsePlanWorkflow`，在**无显式路数、无串行语义**时从计划结构推断：
  lanes = **标注「并发」的列表阶段行下的工位数最大值**（多阶段取最大、不累加）；无并发标注 → 不推断
  （undefined，不授权）；推断为 1 → 不授权（单路无并发）。F4 推荐的列表写法
  （`- 阶段1（并发）` + 2 个子项）由**修复前 lanes=1 / unparsed / 不解锁**变为**修复后 lanes=2 /
  structure / 解锁上限 2**，第二路在真实闸下由「被拦」变为「放行」。
- **G3 中文数字**：两/三/四/五/六/七/八/九/十 在与阿拉伯数字**逐条同形**的显式路数句式内识别；
  沿用 F6b 阶段护栏（`阶段两路` / `阶段 两路` / `阶段两路并发` 一律不认，§15f）；中文数字不用于结构推断。
- **来源标注**：lanesSource 新增 `'structure'` 枚举项，结构推断的路数如实标为 `structure`，
  绝不标成 `explicit`（用户明示）；推断为 1 时同样标 `structure`，不冒充明示。
- **显式优先**：显式路数 > 串行语义 > 结构推断 > unparsed。正文写「并发 3 路」+ 结构 2 工位 → 3 / explicit。
- **fail-closed 保底**：结构推断只可能**等于或小于**真实并发工位数（取最大值、不跨阶段累加、
  疑似阶段行解析失败 / 同号阶段行重复 / 旧写法阶段同号 → 整体不推断），授权不会超出实际并发工位数。

验收结果：

| 检查项 | 结果 |
|---|---|
| node test/test-plan-gate.mjs | 386 通过 / 0 失败（既有 347 + 新增 §15 共 39 条） |
| node test/test-integration.mjs | 464 通过 / 0 失败 |
| node test/test-command-dispatch.mjs | 85 通过 / 0 失败 |
| node test/test.mjs | 1752 通过 / 0 失败 |
| node --check lib/plan-gate.mjs && node --check test/test-plan-gate.mjs | 通过 |
| node test/test-mutation.mjs --check-anchors | 87/87 通过（未改锚表） |

改动量：lib/plan-gate.mjs **本工位 +206 / -18**（净 +188 行；文件 502 → 690 行，其中约 150 行为注释与判据说明，
代码净增约 60 行）。注：`git diff HEAD` 显示 +228 / -18，差额 +22 / -0 是**上一批 F6b 未提交改动**
（阶段护栏，见 reports/fix-f6b-auth-inflation.md），不是本工位产物。
test/test-plan-gate.mjs 末尾只追加 §15（+151 行）；报告新建。既有判据（含 F6b 阶段护栏、串行判据、
阿拉伯数字七条句式）语义未动。

## 二、证据

### 2.1 修复前后实测对比（逐字段）

探针为仓库外临时脚本（不入库）：fake `ctx.on` 捕获真实 `installPlanGate` 的 `tools/execute` listener →
构造 `exit_plan_mode` 且 `next()` 返回宿主真实形状 `{approved:true}` → 读 `readPlanApproval` 与 gate 状态
（`isConcurrencyConfirmed` / `confirmedConcurrencyLimit`）。每个用例独立 agent（状态 fresh）。
「修复前」= 当前仓库代码仅关闭 F6a 两处（结构推断分支 + 中文数字映射）后的副本，**F6b 阶段护栏保留**，
确保对比只反映本工位改动。

| 计划正文 | 修复前 lanes / source / 解锁 / 上限 | 修复后 |
|---|---|---|
| F4 列表：`- 阶段1（并发）` + 工位A/B + `- 阶段2（复核）` + 工位C | 1 / unparsed / false / undefined | **2 / structure / true / 2** |
| F4 列表：`- 阶段1（并发）` + 仅 1 个工位 | 1 / unparsed / false / undefined | 1 / structure / false / undefined |
| F4 列表：`- 阶段1（独立）` + 2 工位（无并发标注） | 1 / unparsed / false / undefined | 未变（不推断） |
| F4 列表：两个阶段都标并发（2 + 3 工位） | 1 / unparsed / false / undefined | **3 / structure / true / 3**（取最大，不是 5） |
| `两路并发` | 1 / unparsed / false / undefined | **2 / explicit / true / 2** |
| `建议三路推进` | 1 / unparsed / false / undefined | **3 / explicit / true / 3** |
| `阶段两路` | 1 / unparsed / false / undefined | 未变（F6b 护栏对中文数字同样生效） |
| `并发 3 路` + 结构 2 工位 | 3 / explicit / true / 3 | 未变（显式优先，结构不回退） |
| 真实计划书 `- 阶段1（并发）` + `- 阶段2 并发` | 1 / unparsed / false / undefined | 未变（疑似阶段行解析失败 → 结构推断整体 fail-closed） |

关键对比（修复前 → 修复后）：

```
F4 列表（并发阶段 2 工位）: lanes 1 / unparsed / 解锁 false / 上限 undefined
                          → lanes 2 / structure / 解锁 true / 上限 2
中文「两路并发」          : lanes 1 / unparsed / 解锁 false
                          → lanes 2 / explicit / 解锁 true
多并发阶段（2+3 工位）     : lanes 1 / unparsed / 解锁 false
                          → lanes 3 / structure / 解锁 true（取最大，不累加）
```

### 2.2 端到端：第二路是否真解锁（真实 plan-gate + 真实 installConcurrencyGate）

第 1 路 `subagent/start` 已在跑，随后派第 2 路（`tools/execute` 走真实并发闸）：

修复前（F6a 关闭 / F6b 保留）：

```json
{
  "approvalLanes": 1,
  "lanesSource": "unparsed",
  "isConcurrencyConfirmed": false,
  "secondLaneBlocked": true,
  "messageHead": "并发派发被拦下：本会话本轮尚未确认并发方案。检测到本会话本轮已有 1 路派发在进行中"
}
```

修复后（当前仓库）：

```json
{
  "approvalLanes": 2,
  "lanesSource": "structure",
  "isConcurrencyConfirmed": true,
  "limit": 2,
  "secondLaneBlocked": false,
  "messageHead": null
}
```

即：F4 列表写法端到端**真的解锁了第二路**（不只是批准条目数字变化），且上限恰为 2（第 3 路仍会被拦）。

### 2.3 边界与 fail-closed 实测（修复后）

| 形态 | 结果 | 说明 |
|---|---|---|
| `- 阶段1（不并发，串行）` + 2 工位 | 1 / serial / 不解锁 | 否定标签不算并发意图（串行句式同时命中） |
| 列表并发阶段 + 旧写法 `阶段1：…`（同号） | 1 / unparsed / 不解锁 | 节点按 stage 归并无法区分来源 → 整体不推断 |
| 列表并发阶段 + 旧写法 `阶段2：…`（异号） | 2 / structure / 解锁 | 旧写法异号阶段不影响并发阶段计数 |
| 同一阶段号出现两个列表阶段行 | 1 / unparsed / 不解锁 | 归属不可判 → 整体不推断 |
| 无「计划结构：」段 / 空结构段 | 1 / unparsed / 不解锁 | workflow 为 null 或 nodes 空 → 不推断 |
| `改为串行执行` + 结构并发阶段 | 1 / serial / 不解锁 | 串行语义优先于结构推断 |
| 并发阶段带 `依赖 A` / 阶段级 `依赖 阶段1 全部` | 2 / structure / 解锁 | 依赖关系不影响工位数统计 |
| 并发标签 + 阶段内顺序链（`A → B → C`） | 3 / structure / 解锁上限 3 | 按裁决口径数工位；实际并发度 1，见未解决问题 6 |

### 2.4 测试：§15 只追加，既有断言零漂移

- 只改代码、未加 §15 时跑 `node test/test-plan-gate.mjs` → **347 通过 / 0 失败**（既有 §1-§14 零漂移的直接证据；
  中途曾出现 §14g 两条红，原因已定位并修正：真实计划书里 `- 阶段2 并发` 是**疑似阶段行但解析失败**，
  workflow-plan 会保留上一个 listStage，节点归属不可信 → 结构推断对这类形态整体 fail-closed）。
- 追加 §15 后 → **386 通过 / 0 失败**（+39 条；既有断言一字未改，只增不减）。
- §15 覆盖（a-i 对应任务验收块）：
  - a) F4 列表写法（并发阶段 2 工位）→ lanes=2 / structure / 解锁 / 上限 2；**真实闸第 2 路放行**（5 条）。
  - b) 并发阶段仅 1 工位 → lanes=1 / structure / 不解锁 / 无上限（4 条）。
  - c) 无并发标注的列表 → lanes=1 / unparsed / 不解锁；否定标签（「无需并发」）同样不推断（4 条）。
  - d) 两阶段均标并发（2+3）→ lanes=3 / 解锁上限 3；显式断言「不是累加 5」（3 条）。
  - e) 中文数字：「两路并发」→2、「并发两路」→2、「建议三路推进」→3、「四路并发」→4、「并发十路」→10；
    对照「两个文件」→undefined（6 条）。
  - f) F6b 护栏对中文数字生效：「阶段两路」「阶段 两路」「阶段两路并发」→ undefined；
    边界「阶段2：两路并发」→ 2（4 条）。
  - g) 显式优先：「并发 3 路」+ 结构 2 工位 → 3 / explicit / 上限 3（3 条）。
  - h) §14 零回归复跑（G2 形态 / 括号标签 / 边界 3 路 / 真实计划书）+ §14g 形态不因结构推断放大授权（6 条）。
  - i) 既有 §2 / §6 代表用例复跑：`并发 2 路`→2、`先并发 8 路，后来改为串行`→1、`处理 3 个文件`→undefined、
    无路数计划 → 1 / unparsed / 不解锁（4 条）。

### 2.5 全量套件与锚校验（逐条实测）

```
$ node --check lib/plan-gate.mjs && node --check test/test-plan-gate.mjs
（无输出，通过）

$ node test/test-plan-gate.mjs
=== 结果: 386 通过, 0 失败 ===

$ node test/test-integration.mjs
=== 结果: 464 通过, 0 失败 ===

$ node test/test-command-dispatch.mjs
=== 结果: 85 通过, 0 失败 ===

$ node test/test.mjs
=== 结果: 1752 通过, 0 失败 ===

$ node test/test-mutation.mjs --check-anchors
锚点校验：87/87 通过
```

（test/ 在 .gitignore 中，故 `git diff --stat` 不显示 test/test-plan-gate.mjs；lib/plan-gate.mjs 的
`git diff HEAD` 为 +228 / -18，其中 +22 / -0 属上一批 F6b 未提交改动，本工位净增 +206 / -18。）

### 2.6 变异锚候选（已验证有效，未写入锚表）

四个候选均实测「find 串在 lib/plan-gate.mjs 恰好命中 1 次 + 施加后 test-plan-gate 变红 + 恢复后 386/0」：

```js
{
  id: 'M88',
  title: 'F6a(G1) 删除结构推断分支：F4 列表写法（阶段1（并发）+ 2 工位）不再解锁并发',
  invariant: '批准分支无显式/串行路数时必须从计划结构推断（并发阶段工位数最大值）；删掉后 F4 列表计划回落 unparsed → lanes=1 不授权，第二路被闸拦',
  expect: 'test-plan-gate.mjs「§15a.1」「§15a.2」「§15a.3」「§15a.4」「§15a.5」「§15b.2」「§15d.1」「§15d.3」应红（共 8 条）',
  file: 'lib/plan-gate.mjs',
  find: "      if (inferred !== undefined) return { lanes: inferred, source: 'structure' }",
  replace: '      // [M88 变异] 删结构推断分支',
},
{
  id: 'M89',
  title: 'F6a(G3) 删除中文数字映射：两路/三路 回落 unparsed（用户写了却不解锁）',
  invariant: '中文数字在显式路数句式内必须等价于阿拉伯数字；删掉映射后「两路并发」等全部回落 unparsed',
  expect: 'test-plan-gate.mjs「§15e.1」「§15e.2」「§15e.3」「§15e.4」「§15e.5」「§15f.4」应红（共 6 条）',
  file: 'lib/plan-gate.mjs',
  find: '  return CHINESE_LANE_NUMBERS[text] ?? Number.NaN',
  replace: '  return Number.NaN // [M89 变异] 删中文数字映射',
},
{
  id: 'M90',
  title: 'F6a(G1) 结构推断不解锁：批准条目 lanes=2 但不 markConcurrencyConfirmed',
  invariant: '结构推断 ≥2 路必须与显式 ≥2 路同等解锁并发；只改解锁条件（不改推断）后第二路仍被拦',
  expect: 'test-plan-gate.mjs「§15a.3」「§15a.4」「§15a.5」「§15d.3」应红（共 4 条）',
  file: 'lib/plan-gate.mjs',
  find: "        if ((laneIntent.source === 'explicit' || laneIntent.source === 'structure') && lanes >= 2) {",
  replace: "        if (laneIntent.source === 'explicit' && lanes >= 2) { // [M90 变异] 结构推断不解锁",
},
{
  id: 'M91',
  title: 'F6a(G1) 并发阶段取累加而非最大值：两并发阶段 2+3 被算成 5 路（授权虚高）',
  invariant: '多阶段标并发取最大值（不累加）；累加会把顺序执行的阶段算成同时在跑，授权超出实际并发工位数',
  expect: 'test-plan-gate.mjs「§15d.1」「§15d.2」「§15d.3」应红（共 3 条）',
  file: 'lib/plan-gate.mjs',
  find: [
    '    let maxWorkers = 0',
    '    for (const count of workersPerStage.values()) {',
    '      if (count > maxWorkers) maxWorkers = count',
    '    }',
  ].join('\n'),
  replace: [
    '    let maxWorkers = 0',
    '    for (const count of workersPerStage.values()) {',
    '      maxWorkers += count // [M91 变异] 累加而非取最大',
    '    }',
  ].join('\n'),
}
```

- 四个 find 串都在**代码行**（不是注释），满足 `--check-anchors` 与 §13g「假锚搬进注释」同款判据。
- 实测红点（临时替换后跑套件，跑完即恢复，仓库无残留）：
  - M88 → 退出码 1，8 条红：§15a.1-§15a.5、§15b.2、§15d.1、§15d.3。
  - M89 → 退出码 1，6 条红：§15e.1-§15e.5、§15f.4。
  - M90 → 退出码 1，4 条红：§15a.3、§15a.4、§15a.5、§15d.3。
  - M91 → 退出码 1，3 条红：§15d.1、§15d.2、§15d.3。
  - 每次恢复后回到 386 通过 / 0 失败。
- 各变异下「不误伤 / 不回归」断言（§15c、§15e.6、§15f.1-§15f.3、§15g、§15h、§15i）保持绿，符合预期。
- 候选**未写入 test/test-mutation.mjs**（任务写域明确禁止改锚表，锚表是单一事实源）；
  是否采纳、锚号是否用 M88-M91 由 lead 决定。采纳后锚总数 87 → 91。

## 三、文件

### 3.1 只读清单

- reports/audit-verify-code.md（第五节 G1 / G3 定级与实测表）
- reports/fix-f6b-auth-inflation.md（F6b 阶段护栏口径与 §14 断言基线，本次不得回退）
- lib/workflow-plan.mjs（parsePlanWorkflow 输出形状：nodes 带 id/stage/worker/deps；**阶段标签不进输出**，
  故结构推断需按同形判据从原文读标签，节点事实仍只来自 workflow.nodes）
- lib/gate.mjs / lib/gate-state.mjs（markConcurrencyConfirmed / isConcurrencyConfirmed /
  confirmedConcurrencyLimit 语义核对）
- lib/tools.mjs（approvalLanesOf 只读 lanesSource，结构来源不会被误标成 unparsed；
  客户端/投影层不消费 lanesSource，无需改文案）
- test/test-plan-gate.mjs（§2 / §4 / §6 / §14 既有口径，改动前）
- test/test-mutation.mjs（锚表格式与 M1-M87 编号核对，只读）

### 3.2 写入清单

- lib/plan-gate.mjs（本工位 +206 / -18；`git diff HEAD` 的 +228 / -18 含上一批 F6b 的 +22 / -0）：
  - 文件头批准语义段（:13-32）：补「显式 / 串行 / 结构推断」优先级与解锁条件；
  - planApprovals JSDoc（:84-90）：lanesSource 增加 `'structure'` 项并注明「不是用户明示」；
  - 路数解析注释段（:251-260）：新增 F6a 口径说明；
  - 中文数字映射 `CHINESE_LANE_NUMBERS` + `EXPLICIT_CHINESE_LANE_PATTERNS` + `ALL_EXPLICIT_LANE_PATTERNS`
    + `laneNumberOf`（:280-312）；
  - `firstExplicitLane` 改用 `laneNumberOf` + 全集正则（:344-355，F6b 阶段护栏调用原样保留）；
  - 结构推断区（:372-490）：`STRUCTURE_HEADER` / `STRUCTURE_LIST_ITEM` / `STRUCTURE_STAGE_ITEM` /
    `STRUCTURE_STAGE_LIKE` / `STRUCTURE_OLD_STAGE_LINE` / `stageLabelMarksConcurrency` /
    `inferLanesFromWorkflowStructure`；
  - `parsePlanLaneIntent` 增加 `options.workflow` 与结构推断补位（:499-520）；
  - 批准分支（:644-670）：先解析 workflow 再解析路数、解锁条件扩到 `structure`。
- test/test-plan-gate.mjs（末尾追加 §15，:1835 起，39 条断言；既有 §1-§14 一字未动）
- reports/fix-f6a-auth-structure.md（本报告，新建）

### 3.3 明确未写入

tools.mjs / workflow-plan.mjs / client.js / inject.mjs / test-mutation.mjs / 其它测试均未动；
部署目录未同步（按纪律已提交批次才部署）。

## 四、决策

1. **结构推断只在批准分支启用，不进 inferLanesFromPlan**：`inferLanesFromPlan` 保持既有纯文本口径，
   §14b.3「F4 列表计划 → undefined」零回归；结构推断需要 `parsePlanWorkflow` 结果，由批准分支
   （已解析 workflow 的位置）显式传入 `options.workflow`。这样「纯文本函数」与「带结构上下文的批准」
   两个口径清晰分离，既有调用方零影响。
2. **取最大值、不累加**：跨阶段累加会把顺序执行的阶段算成同时在跑（授权虚高，方向危险）；
   取最大保证 lanes ≤ 任一时刻真实并发工位数。
3. **标签自己读、节点只来自 workflow**：parsePlanWorkflow 输出不含阶段标签（标签只用于解析阶段级依赖），
   写域又禁止改 workflow-plan.mjs；因此按**与解析器逐字同形**的列表阶段行判据读标签，再按 `node.stage`
   归并计数。节点事实（个数、阶段归属）**只来自 workflow.nodes**，不臆造节点、不第二套节点解析。
4. **中文数字不用于结构推断**：任务口径明确；结构推断只数 nodes。中文数字仅扩展显式路数句式，
   与阿拉伯数字共用同一套阶段护栏（`isStageOrdinalLaneNumber` 对两张正则表一致生效）。
5. **中文数字只认 两/三/四/五/六/七/八/九/十**：「一」不列（单路不是并发意图，且「只派 1 个」等
   单路语义已由串行句式接管）；「二十」等多字数字不扩展（不在裁决范围，且当前形态极罕见）。
6. **结构推断的多重 fail-closed 保底**：疑似阶段行解析失败（如 `阶段2 并发`）、同一阶段号重复出现、
   旧写法阶段行与并发列表阶段同号 → 节点归属不可信 → **整体不推断**。理由：workflow-plan 对解析
   失败的列表阶段行会保留上一个 listStage，后续工位可能被归到前一阶段，此时按 stage 计数会放大授权。
7. **否定标签不参与授权**：`- 阶段1（不并发）`、`- 阶段1（无需并发，按序）` 的标签含「并发」但不表
   并发意图，按否定前缀（不 / 非 / 勿 / 无 / 无需 / 不必 / 不要 / 不再）排除；否定标签场景下串行句式
   通常同时命中 → lanesSource='serial'（§15c.4 钉住）。
8. **lanesSource 新增枚举而非复用**：复用 `explicit` 会让回执/面板显示成「用户明示」，与事实不符；
   新增 `'structure'` 并在 JSDoc 明写「不是用户明示，消费方不得显示成用户明示」。
   既有消费方（tools.mjs 的 approvalLanesOf）只判 `unparsed`，结构来源自然落到「有效路数」分支，
   回执文案为「按计划并发 N 路执行」，不涉及来源措辞，无需改 tools.mjs（也不在本工位写域）。
9. **不写锚表**：四个候选锚只落报告；写域禁止改 test/test-mutation.mjs。

## 五、未解决问题

1. **旧写法（`阶段N：…`）无法标注「并发」**：结构推断只认列表阶段行的标签。旧写法行
   （`阶段1：工位A；工位B`）没有标签位；正文写 `阶段1 并发：…` 时该数字紧邻「阶段」→ 被 F6b
   护栏跳过（实测 undefined），`阶段1（并发）：…` 同样不认。即旧写法计划若不写显式「N 路」
   仍不解锁并发（fail-closed 安全，但用户写了「并发」却不生效）。注意 `阶段1：并发 2 个工位`
   仍照旧识别为 2 路（N 前是「并发」，既有行为，不受本次影响）。是否为旧写法补「阶段级并发标注」
   判据，属产品决策，需 lead 裁决。
2. **`- 阶段2 并发`（无括号标签）这类形态**：F6b 后不被当路数（安全），但也无法作为结构推断的
   并发标注（解析器判定为疑似阶段行解析失败）→ 该类计划不推断。是否在契约句里引导用户写成
   `- 阶段2（并发）`，属文档/契约句改动（不在本工位写域）。
3. **`lanesSource='structure'` 的下游呈现**：当前 tools.mjs 的 `approvalLanesOf` 不区分
   explicit/structure，回执与面板都不展示来源。若后续要在回执里披露「路数来自计划结构推断」
   （更诚实的呈现），需改 tools.mjs（本工位写域禁改）→ 登记给 lead。
4. **中文数字的多字形态未覆盖**：「二十路」「十几路」等不识别（当前回落 unparsed）。
   按裁决范围只做 两..十，若用户真实使用多字数字需另派。
5. **结构推断的「阶段级依赖」不影响计数**：`依赖 阶段1 全部` 只影响 edges，不影响工位数——
   已验证不影响，但若未来 workflow-plan 改变节点归属规则（例如把阶段级依赖展开成新节点），
   结构推断需同步复核。
6. **并发标签 + 阶段内顺序链 → 计数可能高于实际并发度（需 lead 裁决）**：任务口径是「标注『并发』
   的阶段中工位数的最大值」，按此口径，`- 阶段1（并发）` 下写 `工位A → 工位B → 工位C`（或
   `B 依赖 A`、`C 依赖 B`）会推断 lanes=3，而箭头/依赖表示顺序执行、实际并发度为 1。实测：
   `- 阶段1（并发）` + `- 工位A(快速) → 工位B(强) → 工位C(快速)` → lanes=3 / structure / 解锁上限 3。
   这与纪律「授权不得超出实际并发工位数」存在张力，但**改判据会偏离用户已裁决的口径**（工位数），
   故本工位按裁决口径实现并在此登记。若 lead 认为需收紧，建议修法：并发阶段内只计
   **不依赖同阶段其它节点的工位数**（DAG 源节点数，是最大并发度的安全下界；链式 3 节点 → 1，
   A/B 并发 + C 依赖 A、B → 2，全无依赖 → 3）。是否采纳由 lead 决定。
7. **「第N路」序数形态仍被读成路数（既有语义，非本任务新增）**：`第三路` → 3、`第 3 路` → 3
   （中文数字与既有阿拉伯数字句式逐条同形，故行为一致）。「第三路」语义上是序数而非并发意图，
   属既有 `/(\d+)\s*路/` 判据的宽松性，本任务未改；若要收紧需同时改中英文两套句式，另派任务。
8. **候选锚 M88-M91 未加入锚表**：写域禁止；采纳后需同步锚总数 87 → 91 及预检脚本/更新日志里的锚数字。
9. **部署目录未同步**：按纪律已提交批次才部署；本批改动尚未提交，由 lead 在提交后处理。
