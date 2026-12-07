# 工位A 交付报告（task-14）：解析器单行/括号容错 + 树进批准路径

工位：fix-parse-approval（子代理；计划档 provider=magpie / model=auto/deepseek-flash，实际档按派发回执）
日期：2026-12-06　状态：**按 lead 指令暂停收尾（未完成，可续接）**

## 一、结论

1. **本工位在暂停点前完成的部分**：
   - 已完成三缺陷中缺陷 1 / 缺陷 2 的**根因定位与实测复现**（证据见第二节，含用户真实计划书原文的实际输出）；
   - 已在 `lib/workflow-plan.mjs` 落下解析容错的**底层构件**（阶段行内边界切分函数、括号三段式归位函数、相关常量与文档注释）——当前为**未接线状态**：主循环尚未切换到新函数，因此行为与暂停前一致；
   - 已确定实现方案、测试方案（§11 与 test-command-dispatch 追加清单）与变异锚候选，见第三/四/五节。
2. **未完成**：主循环接线、§11 测试、test-command-dispatch 追加、批准路径树断言、变异锚实测、四套件全量验收、报告终态。暂停时两套相关套件仍绿：test-plan-gate **232 通过 / 0 失败**、test-command-dispatch **60 通过 / 0 失败**（见证据 3）。
3. **缺陷 3（树进批准路径）的核查结论**：批准路径的树段在仓库 HEAD 已由 task-13（树接线修复）挂好——`lib/tools.mjs` 的 `enterPlanFirstMode` 批准分支（:1209 取 `planStructureTreeSectionOf(approvalEarly.workflow)`、:1214 拼进「计划已批准…」回执）与 `lib/dispatch-command.mjs` 的 `planStructureSectionOf`（/dispatch 回执）均已存在。用户看不到分层结构的直接原因是缺陷 1 的单行解析残废（解析只出 1 节点，树要么缺席要么残缺）。暂停前**未新增接线代码**，计划的落地方式是：解析修复后以 §11 批准路径断言 + test-command-dispatch 批准路径树断言固化该可见面。

## 二、证据

### 1. 用户真实计划书原文（golden）与暂停前实际输出

输入原文（单行写法，逐字）：

```text
计划结构： 阶段1：工位W1(magpie/auto/deepseek-flash·effort=max) 阶段2：工位W2(magpie/auto/glm-5.3-flashx·effort=max) 依赖 W1
```

暂停前 `parsePlanWorkflow` 实际输出（缺陷 1 复现）：

```json
{
  "nodes": [
    { "id": "W1", "stage": 1, "worker": "工位W1",
      "modelTier": "magpie/auto/deepseek-flash·effort=max", "deps": [] }
  ],
  "edges": [],
  "parseWarnings": []
}
```

即 nodes=1 / edges=0，W2 完全丢失（与任务书描述一致）。

暂停前 `formatPlanWorkflowTree(parsePlanWorkflow(原文))` 实际输出（缺陷 2 复现）：

```text
└─ 阶段1 · 1 个工位
     └─ 工位W1（magpie/auto · effort=deepseek-flash·effort=max）
```

即树把 `magpie/auto` 当模型档、把 `deepseek-flash·effort=max` 整体误当 effort（「模型档串被误当 effort」）。

### 2. 换行写法对照（证明缺陷 2 与单行缺陷独立）

同一计划改写成换行写法后，暂停前解析（nodes=2 / edges=1 正确，但模型档仍错位）：

```json
{
  "nodes": [
    { "id": "W1", "stage": 1, "worker": "工位W1",
      "modelTier": "magpie/auto/deepseek-flash·effort=max", "deps": [] },
    { "id": "W2", "stage": 2, "worker": "工位W2",
      "modelTier": "magpie/auto/glm-5.3-flashx·effort=max", "deps": ["W1"] }
  ],
  "edges": [{ "from": "W1", "to": "W2" }],
  "parseWarnings": []
}
```

树输出把 W1 显示为「magpie/auto · effort=deepseek-flash·effort=max」——与缺陷 2 描述逐字一致。

### 3. 暂停点验证（只读实跑）

- `node --check lib/workflow-plan.mjs` → SYNTAX_OK
- `node test/test-plan-gate.mjs` → **232 通过 / 0 失败**
- `node test/test-command-dispatch.mjs` → **60 通过 / 0 失败**
- `git status --short` → 仅 `M lib/workflow-plan.mjs`（本次暂停前已落的构件；test/、其它 lib 均未改动）
- 判断：当前为**未接线的惰性构件**（新增常量/函数尚未被主循环调用），故行为保持不变、既有断言零回归。

### 4. 缺陷 3 现状核查（只读）

- `lib/tools.mjs:1209`：`const planStructureSection = planStructureTreeSectionOf(approvalEarly.workflow)`
- `lib/tools.mjs:1213`：回执 `'计划已批准：…' + planStructureSection`
- `lib/dispatch-command.mjs:66/:224`：`planStructureSectionOf(agent)` 挂在 /dispatch 成功回执
- 两者前导行同为 `'计划结构（阶段-工位-模型档-依赖）：'`（tools.mjs 侧常量 `PLAN_STRUCTURE_TREE_PREFIX`、dispatch-command 侧 `DISPATCH_PLAN_STRUCTURE_PREFIX`，双副本 + 双锁）。
- 结论：批准路径的树通道已在 HEAD 存在（task-13 交付），本次无需新增通道；用户案例的树缺席源于解析失败。

## 三、文件

### 已改（暂停前）

- `lib/workflow-plan.mjs`（**部分改动，未接线**）：
  - 文件头注释：补充「单行写法容错」「括号三段式归位」两条约定（缺陷 1/2 的目标语义）；
  - 新增常量：`STAGE_MARKER`（行内阶段标记）、`STAGE_BOUNDARY_BEFORE`（合法边界前导字符）、`EXPLICIT_EFFORT_TIER`（provider/model·effort=xx）；
  - 新增纯函数 `splitStageLine(line)`：同一行按「阶段N：」边界切阶段块（每行恒有第一个块；换行写法每行恰一块 → 与旧实现逐项等价）；
  - 新增纯函数 `parseBracketTierOf(raw)`：三段式归位（modelTier=最后一个 / 之后的模型名、provider=前缀、effort 单列）；非三段式原样返回 modelTier（兼容 W5）；
  - `parsePlanWorkflow` 的 `@returns` JSDoc 补充可选 `effort` / `provider` 字段。
  - **未改**：`parsePlanWorkflow` 主循环（仍走旧的逐行/单前缀逻辑，新函数未被调用）。

### 未改（暂停时点）

- `lib/tools.mjs`、`lib/dispatch-command.mjs`、`test/test-plan-gate.mjs`、`test/test-command-dispatch.mjs`、`test/test-integration.mjs`、`test/test.mjs`：零改动。

## 四、决策（已定，供续接直接执行）

1. **单行切分实现（缺陷 1）**：只对「行首是阶段前缀」的行做切分；同一行内从第二个「阶段N：」起，若其前一字符是空白或句读（`\s；;，,。、`）则视为新阶段块起点。换行写法每行恰一个块，与原实现逐项一致，保「换行写法零回归」。非阶段行仍整行跳过（散文不惩罚，旧口径不变）；警告行号沿用物理行号 `i+1`。
2. **括号三段式归位（缺陷 2）**：`(…·effort=xx)` 形态下按「最后一个 / 」切 provider 前缀与模型名——用户原文 `magpie/auto/glm-5.3-flashx` → `provider="magpie/auto"`、`modelTier="glm-5.3-flashx"`、`effort="max"`，与任务书 golden「W2.modelTier=glm-5.3-flashx」逐字一致。非三段式 `(快速)` / `(强)` / `(provider/model/effort)` 保持原语义（modelTier 原样，W5 §10f.1、§6.15b 零回归）。新增 `provider` / `effort` 为**可选键**，旧形态节点键集合不变。
3. **与任务书「modelTier=provider/model」的取舍**：任务书该句与 golden「W2.modelTier=glm-5.3-flashx」字面冲突；按「细节以 task-14 描述为准」，以 golden 为准：`modelTier` 存模型名（树渲染即「模型名 · effort=xx」，不再误切）；provider 前缀单列 `provider` 键，信息不丢。此取舍需 lead 复核（见第五节）。
4. **缺陷 3 实现取舍**：批准路径树通道已在 HEAD（tools.mjs:1209/:1214 与 dispatch-command `planStructureSectionOf`），不新增第二通道、不复制树实现；本次计划以断言固化——§11 增加「批准后 suggest_concurrency 回执含树」断言，test-command-dispatch 增加「/dispatch 批准路径树」断言（用用户 golden 计划写批准后取回执）。**不修改** `lib/plan-gate.mjs`（写域外）、不在工具层新增 `ctx.on`（effect 计数契约）。
5. **不动客户端/通知层**：client.js、inject.mjs、notice.mjs、plan-gate.mjs 均未触碰（写域纪律）。

## 五、未解决问题（续接清单）

1. **主循环接线未做**（阻塞全部验收）：把 `parsePlanWorkflow` 主循环改为「行首阶段前缀校验 → `splitStageLine` → 逐阶段块走既有 clause 逻辑」，节点创建改用 `parseBracketTierOf` 并携带可选 effort/provider。
2. **§11 测试未写**（test-plan-gate 追加，含用户原文 golden）：
   - §11a 单行切分：`计划结构： 阶段1：工位W1(强) 阶段2：工位W2(强) 依赖 W1` → nodes=2 / edges=[{W1→W2}] / 零警告；
   - §11b 括号三段式：`(magpie/auto/deepseek-flash·effort=max)` → modelTier=deepseek-flash、provider=magpie/auto、effort=max；`(强)` 旧形态零漂移；
   - §11c 用户原文 golden（逐字）：nodes=2 / edges 1 条 W1→W2 / W1、W2 的 modelTier 与 effort 各归其位 / 树输出两阶段两工位 + 「依赖 W1」；
   - §11d 批准路径树：plan-gate 批准 golden 计划后调 suggest_concurrency → 回执含「计划已批准」+ 前导行 + 缩进树；
   - §11e 零漂移：§8a/§10 同输入复跑逐项一致；换行写法与单行写法解析结果逐项相等。
3. **test-command-dispatch 追加未写**：写批准（golden 计划）→ /dispatch 回执含树（W1 / W2 / glm-5.3-flashx / effort=max / 依赖 W1）与两阶段行；无批准回执仍与旧版逐字一致。
4. **缺陷 3 语义待 lead 确认**：任务书「计划批准通知（exit_plan_mode 后的可见面）注入树段」若指**官方 Plan review 卡本身**，插件写域内（tools.mjs / dispatch-command.mjs）无法注入，需要 plan-gate（写域外）或放弃；本工位按「批准后插件回执可见面」实现。请 lead 裁决后再续接。
5. **变异锚候选（待实现后校准 find 串）**：
   - 锚A 单行切分：find = `const chunks = splitStageLine(line)`（主循环接线后），replace 为 `const chunks = [{ stage: Number.parseInt(line.match(STAGE_LINE_PREFIX)[1], 10), rest: line.slice(line.match(STAGE_LINE_PREFIX)[0].length).trim() }] // [变异] 退回单阶段`，期望 §11a/§11c 红；
   - 锚B 括号归位：find = `const explicit = text.match(EXPLICIT_EFFORT_TIER)`，replace 为 `const explicit = null // [变异] 关闭三段式归位`，期望 §11b/§11c 红（modelTier/effort 错位）；
   - 锚C 批准路径树：find = `const planStructureSection = planStructureTreeSectionOf(approvalEarly.workflow)`（tools.mjs:1209），replace 为 `const planStructureSection = '' // [变异] 删批准回执树段`，期望 §11d 红（与既有 M88 同锚，入组时去重）。
6. **四套件全量验收未跑**：完成接线与测试后需实跑 test-plan-gate（232+新增，0 失败）、test-command-dispatch（60+新增，0 失败）、test-integration（459/0）、test.mjs（1752/0），并做变异锚定点红验证。
7. **未部署**：仅改仓库工作区，未同步 `~/.dsh/plugins/dsh-subagent-dispatch-control`（部署与 sha 对账属 lead 合并职责）。
8. **暂停点工作区状态**：`lib/workflow-plan.mjs` 里新增的常量/函数当前未被调用（惰性），test-plan-gate 232/0、test-command-dispatch 60/0 保持全绿；可直接在此基础上续接，无需回滚。
