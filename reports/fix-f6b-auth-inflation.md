# F6b 最小修复：并发授权通胀（G2）

- 工位：fix-f6b-inflation（三层结构修复层 F6b）
- 任务：task-30（共享任务板）；审计来源：reports/audit-verify-code.md §2.7「并发授权链缺口」G2
- 日期：2026-12-07
- 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control
- 修复对象：lib/plan-gate.mjs 的计划正文路数判据——授权只能来自用户明示的并发路数，不能来自阶段序号
- 边界：不做 G1（nodes 结构推断 / 中文数字识别），不改其它判据语义（串行判据原样）

## 一、结论

G2 已按最小修复口径封堵：显式路数匹配中的 N 若**紧邻「阶段」字样（允许中间空白）**，一律跳过不认；认不出时保持既有保守行为（lanes undefined → 调用方取 1，不 markConcurrencyConfirmed、不授权）。修复前 `阶段2 并发` 实测批准 `lanes=2 / source=explicit / 解锁并发 true / 上限 2`（未经用户明示的并发授权）；修复后同文本为 `lanes=1 / source=unparsed / 不解锁 / 无上限`。真实 F4 列表计划书（`- 阶段1（并发）` + `- 阶段2 并发`）由 2 路解锁降为不授权。正常显式三形态（`并发 2 路` / `2 路并发` / `建议 3 路`）与既有串行语义零回归。

验收结果：

| 检查项 | 结果 |
|---|---|
| node test/test-plan-gate.mjs | 347 通过 / 0 失败（既有 320 + 新增 §14 共 27 条） |
| node test/test-integration.mjs | 464 通过 / 0 失败 |
| node test/test.mjs | 1752 通过 / 0 失败 |
| node --check lib/plan-gate.mjs && node --check test/test-plan-gate.mjs | 通过 |
| node test/test-mutation.mjs --check-anchors | 87/87 通过（未改锚表） |

改动量：lib/plan-gate.mjs **+22 行 / 0 删除**（1 行跳过判据 + 1 个纯函数 + 注释）；test/test-plan-gate.mjs 末尾只追加 §14（+98 行）；报告新建。既有判据（含串行 / 单路 / `N 路` / 波次句式）语义未动。

## 二、证据

### 2.1 修复前后实测对比

探针为仓库外临时脚本（不入库）：fake `ctx.on` 捕获真实 `installPlanGate` 的 `tools/execute` listener → 构造 `exit_plan_mode` 且 `next()` 返回宿主真实形状 `{approved:true}` → 读 `readPlanApproval` 与 gate 状态（`isConcurrencyConfirmed` / `confirmedConcurrencyLimit`）。每个用例使用独立 agent（状态 fresh），避免相互污染。

实测结果（「未变」= 修复前后逐字段相同；inferLanes 为 undefined 时 JSON 省略该字段）：

| 计划正文 | 修复前 inferLanes / 批准 lanes / source / 解锁 / 上限 | 修复后 |
|---|---|---|
| `阶段2 并发` | 2 / 2 / explicit / **true** / **2** | undefined / 1 / unparsed / false / undefined |
| `阶段 2 并发` | 2 / 2 / explicit / **true** / **2** | undefined / 1 / unparsed / false / undefined |
| `阶段2（并发）` | undefined / 1 / unparsed / false / undefined | 未变（括号阻断，本就安全） |
| `阶段1（并发）`（F4 列表标签） | undefined / 1 / unparsed / false / undefined | 未变（本就安全，§14b 钉住） |
| `并发 2 路` | 2 / 2 / explicit / true / 2 | 未变 |
| `2 路并发` | 2 / 2 / explicit / true / 2 | 未变 |
| `建议 3 路` | 3 / 3 / explicit / true / 3 | 未变 |
| `先串行做 A，再并发 3 路做 B` | 3 / 3 / explicit / true / 3 | 未变 |
| `先并发 8 路，后来改为串行` | 1 / 1 / serial / false / undefined | 未变（端到端另测 8 路上限下调为 1，见 §14h） |
| 真实计划书：`- 阶段1（并发）` + `- 阶段2 并发` | 2 / 2 / explicit / **true** / **2** | undefined / 1 / unparsed / false / undefined |

关键对比（修复前 → 修复后）：

```
阶段2 并发   : lanes 2 / explicit / 解锁 true / 上限 2  →  lanes 1 / unparsed / 解锁 false / 上限 undefined
阶段 2 并发  : lanes 2 / explicit / 解锁 true / 上限 2  →  lanes 1 / unparsed / 解锁 false / 上限 undefined
真实计划书   : lanes 2 / explicit / 解锁 true / 上限 2  →  lanes 1 / unparsed / 解锁 false / 上限 undefined
```

探针核心路径（复现口径）：

```js
const ctx = captureCtx()                 // fake ctx.on 捕获 listener
installPlanGate(ctx)
await listener({ name: 'exit_plan_mode', agent, arguments: { plan } }, async () => ({ approved: true }))
readPlanApproval(agent)                  // { lanes, lanesSource }
isConcurrencyConfirmed(agent)            // 是否真的解锁
confirmedConcurrencyLimit(agent)         // 解锁上限
```

### 2.2 测试：§14 只追加，既有断言零漂移

- 只改代码、未加 §14 时跑 `node test/test-plan-gate.mjs` → **320 通过 / 0 失败**：既有 §1-§13 断言零漂移的直接证据。
- 追加 §14 后 → **347 通过 / 0 失败**（+27 条；既有断言一字未改，只增不减）。
- §14 覆盖（a-f 对应任务验收块）：
  - a) `阶段2 并发`、`阶段 2 并发`、`阶段2并发`、`阶段3 并发` → undefined；并行分支 `阶段2 并行`、带量词分支 `阶段2 个工位并发` → undefined（护栏对全部显式句式一致生效）；对照 `2 并发`（无阶段前缀）→ 2（收紧不扩大化）；边界 `阶段2：并发 3 路` → 3、`阶段2 并发，实际并发 4 路` → 4（只跳过阶段号，不吞后面的真路数）。
  - b) `阶段1（并发）`、`阶段2（并发）`、F4 列表计划书（正文无数字路数）→ undefined。
  - c) `并发 2 路` → 2、`2 路并发` → 2、`建议 3 路` → 3。
  - d) `先串行做 A，再并发 3 路做 B` → 3（NEW-2 语义不回归）。
  - e) `先并发 8 路，后来改为串行` → 1；端到端：先按计划确认 8 路，再批准串行计划 → 上限下调为 1（只降不升）。
  - f) 端到端：G2 形态与真实计划书批准后 `lanes=1 / unparsed / 不解锁 / 无上限`。

### 2.3 全量套件与锚校验（逐条实测）

```
$ node --check lib/plan-gate.mjs && node --check test/test-plan-gate.mjs
（无输出，通过）

$ node test/test-plan-gate.mjs
=== 结果: 347 通过, 0 失败 ===

$ node test/test-integration.mjs
=== 结果: 464 通过, 0 失败 ===

$ node test/test.mjs
=== 结果: 1752 通过, 0 失败 ===

$ node test/test-mutation.mjs --check-anchors
锚点校验：87/87 通过
```

（test/ 在 .gitignore 中，故 `git diff --stat` 不显示 test/test-plan-gate.mjs；lib/plan-gate.mjs 的 diff 为 +22 / -0。）

### 2.4 变异锚候选（已验证有效，未写入锚表）

```js
{
  id: 'M88',
  title: 'F6b(G2) 删除「阶段序号紧邻并发」护栏：阶段2 并发 被读成 2 路并解锁授权',
  invariant: '授权只能来自用户明示的并发路数；N 紧邻「阶段」是阶段序号，必须不认（fail-closed）。删判据后 inferLanesFromPlan("阶段2 并发")=2，批准 lanes=2 且 markConcurrencyConfirmed(2) 生效，§14a/§14f/§14g 变红',
  expect: 'test-plan-gate.mjs「§14a.1」「§14a.2」「§14a.3」「§14a.4」「§14a.7」「§14a.8」「§14a.9」「§14f.2」「§14f.3」「§14f.4」「§14f.5」「§14g.1」「§14g.2」应红（共 13 条）',
  file: 'lib/plan-gate.mjs',
  find: 'if (isStageOrdinalLaneNumber(planText, match)) continue',
  replace: 'if (false) continue // [M88 变异] 删除阶段序号护栏',
}
```

- find 串在 lib/plan-gate.mjs **恰好命中 1 次**（第 293 行），位于**代码行**而非注释；满足 `--check-anchors` 与 §13g「假锚搬进注释」同款判据。
- 实测（临时 sed 把判据行替换为 `if (false) continue`，跑完即恢复，仓库无残留）：`node test/test-plan-gate.mjs` 退出码 **1**，13 条断言红：§14a.1-§14a.4、§14a.7-§14a.9、§14f.2-§14f.5、§14g.1-§14g.2；恢复原文件后回到 **347 通过 / 0 失败**。
- 变异下 §14b/§14c/§14d/§14e/§14f.1 仍绿（它们钉的是「不误伤/不回归」，符合预期）。
- 该候选**未写入 test/test-mutation.mjs**（任务写域明确禁止改锚表，锚表是单一事实源）；是否采纳、锚号是否用 M88 由 lead 决定。采纳后锚总数 87 → 88。
- 备选等价候选（未实测，仅供选择）：把 `isStageOrdinalLaneNumber` 函数体 `return /阶段\s*$/.test(planText.slice(0, numberAt))` 改为 `return false`，同样使 §14a 系列红。

## 三、文件

### 3.1 只读清单

- reports/audit-verify-code.md（§2.7 G2 定级、实测表与修复建议）
- lib/plan-gate.mjs（parsePlanLaneIntent :301、firstExplicitLane、EXPLICIT_LANE_PATTERNS、调用点 :437，改动前）
- lib/gate.mjs、lib/gate-state.mjs（markConcurrencyConfirmed / isConcurrencyConfirmed / confirmedConcurrencyLimit / downscaleConcurrencyConfirmation 语义核对）
- test/test-plan-gate.mjs（§2 / §4 / §6 / §13g 既有口径，改动前）
- test/test-mutation.mjs（锚表格式、现有 id 编号 M1-M87 核对，只读）

### 3.2 写入清单

- lib/plan-gate.mjs（**+22 行 / 0 删除**，仅 parsePlanLaneIntent 链路）：
  - 注释 :240-243（G2 护栏口径与边界说明）
  - 新增纯函数 `isStageOrdinalLaneNumber` :267-280（N 紧邻「阶段」判定；无法定位 N 按阶段号处理，fail-closed）
  - `firstExplicitLane` 跳过判据 :293（1 行）
- test/test-plan-gate.mjs（末尾追加 §14，:1737 起，27 条断言；既有 §1-§13 一字未动）
- reports/fix-f6b-auth-inflation.md（本报告，新建）

### 3.3 明确未写入

tools.mjs / workflow-plan.mjs / client.js / inject.mjs / test-mutation.mjs / 其它测试均未动；部署目录未同步。

## 四、决策

1. **最小收紧口径**：只对「N 的紧邻前缀（允许空白）以『阶段』结尾」的匹配跳过，不全局禁用「N + 并发」句式、不改串行判据——影响面最小，保证 NEW-2 既有 320 条断言零漂移。
2. **N 的定位方式**：用 `match[0].lastIndexOf(match[1])` 定位捕获组，而不是 `match.index`（阶段序号可能不在匹配起点，如「第一波 7 个并发」）；无法定位 N 时返回 true（按阶段号跳过），方向 fail-closed。
3. **括号形态不改代码**：`阶段2（并发）`、`阶段1（并发）` 修复前已被括号阻断而不认，本次只加 §14b 钉住现状防止回退（不改既有判据语义）。
4. **不做 G1、不做中文数字**：按任务边界属产品决策（F6a 单独处置）；本工位不做 nodes 结构推断、不加中文数字识别。
5. **不做未列出的模糊形态扩展**：`阶段（2 并发）` 等登记为未解决问题等待裁决，避免最小修复越界。
6. **不写锚表**：候选锚 M88 只落报告；写域禁止改 test/test-mutation.mjs，锚表单一事实源由 lead 维护。
7. **方向核对**：本修复只可能减少授权、不可能增加授权；unparsed 路径维持既有「取 1、不 mark」；serial 路径维持既有下调（只降不升）。

## 五、未解决问题

1. **G1 仍未处置**（计划结构 nodes 推断路数 / 中文数字「两路、三路」）：F4 推荐写法 `阶段1（并发）` 仍不解锁并发（缺授权方向，fail-closed 安全）；按任务边界单独派 F6a，不在本工位范围。
2. **G2 真机触发率未知**（audit-verify-code.md 已记）：本工位只证明代码路径已封堵（修复前实测解锁、修复后不授权），未做真机计划正文抽样观察。
3. **未列入任务清单的模糊形态未扩展**：实测当前 `阶段（2 并发）` 仍读成 2 路、`阶段：2 并发` 读成 2 路；前者语义介于「阶段标签」与「显式路数」之间，是否纳入阶段护栏需 lead/产品裁决。对照 `第三阶段 并发 4 路` → 4、`第一阶段：并发 3 路` → 3（N 前是「并发」，属正常显式路数，不应误伤，当前行为正确）。
4. **候选锚 M88 未加入锚表**：写域禁止；采纳后需同步锚总数 87 → 88，以及预检脚本/更新日志里的锚数字。
5. **部署目录未同步**：按纪律已提交批次才部署；本批改动尚未提交，由 lead 在提交后处理。
