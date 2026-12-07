# F3 解析器接线（单行写法 + 三段式归位）+ 树 effort 误标修复

日期：2026-12-07
工位：fix-parser-wire（task-23，接续挂起的 task-14 范围）
仓库：D:/桌面/github上传/dsh-subagent-dispatch-control

## 一、结论

1. **N2（单行写法解析残废）已修**：`splitStageLine` 接线进 `parsePlanWorkflow` 主循环（物理行 → 阶段块两遍展开：先按「阶段N：」边界切块，再逐块走既有子句/箭头/依赖逻辑）。用户 2026-12-06 原文（逐字）解析结果由 **nodes=1 / edges=0** 变为 **nodes=2 / edges=1（W1→W2）/ parseWarnings=[]**。换行写法与单行写法逐项等价（§11a.5 深比较），零回归。
2. **N15（provider 切分冲突）按 lead 裁决归一**：`parseBracketTierOf` 对「provider/model·effort=xx」形态返回 `provider=首段`（magpie）、`model=其余`（auto/deepseek-flash）、`modelTier=末段模型名`（glm-5.3-flashx）、`effort 单列`（max）。非三段式形态（(快速) / (强) / (provider/model/effort) 旧斜杠约定）保持原语义（modelTier 原文），W5 既有 §10 断言零漂移。
3. **N1（树 effort 误标）已修**：`formatPlanWorkflowTree` 不再按「≥3 段」猜 effort。新增判据 `planTreeTierOf`：显式 `node.effort` 优先；否则仅当 `modelTier` 末段命中已知思考强度词表时才按旧斜杠三段拆分；其余整串原样作为模型档并显示「模型默认」。裸括号 `(magpie/auto/deepseek-flash)` 现显示「magpie/auto/deepseek-flash · 模型默认」，不再出现凭空产生的 `effort=deepseek-flash`。
4. **套件实跑全绿**：test-plan-gate **261 通过 / 0 失败**（232 + §11 共 29 条）、test-command-dispatch **66 通过 / 0 失败**（60 + §7 共 6 条）、test-integration **464 通过 / 0 失败**、test.mjs **1752 通过 / 0 失败**、`node test/test-mutation.mjs --check-anchors` **87/87**、四个改动文件 `node --check` 全过。断言只增不减，未改锚表。
5. **写域纪律**：只动 `lib/workflow-plan.mjs`、`lib/tools.mjs`（`formatPlanWorkflowTree` 及其紧邻辅助）、`test/test-plan-gate.mjs`（只追加 §11）、`test/test-command-dispatch.mjs`（只追加 §7）、本报告。F2 区域（check 段、PLAN_STRUCTURE_CONTRACT、inject.mjs、dispatch-gate.mjs、test-integration §26.25）与 client.js / plan-gate.mjs / notice.mjs / dispatch-command.mjs 一字未动。

## 二、证据

### 2.1 用户原文 golden（逐字输入 → 解析结果 → 树输出）

输入（用户 2026-12-06 实证原文，节点表全部写在同一行；未添加任何换行）：

```text
计划结构： 阶段1：工位W1(magpie/auto/deepseek-flash·effort=max) 阶段2：工位W2(magpie/auto/glm-5.3-flashx·effort=max) 依赖 W1
```

解析结果（`parsePlanWorkflow` 原样输出）：

```json
{
  "nodes": [
    {
      "id": "W1",
      "stage": 1,
      "worker": "工位W1",
      "modelTier": "deepseek-flash",
      "deps": [],
      "provider": "magpie",
      "model": "auto/deepseek-flash",
      "effort": "max"
    },
    {
      "id": "W2",
      "stage": 2,
      "worker": "工位W2",
      "modelTier": "glm-5.3-flashx",
      "deps": [
        "W1"
      ],
      "provider": "magpie",
      "model": "auto/glm-5.3-flashx",
      "effort": "max"
    }
  ],
  "edges": [
    {
      "from": "W1",
      "to": "W2"
    }
  ],
  "parseWarnings": []
}
```

树输出（`formatPlanWorkflowTree` 原样输出）：

```text
├─ 阶段1 · 1 个工位
│    └─ 工位W1（deepseek-flash · effort=max）
└─ 阶段2 · 1 个工位
     └─ 工位W2（glm-5.3-flashx · effort=max）  依赖 W1
```

修复前同一输入（本工位接线前实跑）：nodes=1 / edges=0 / parseWarnings=[]，W2 丢失；W1 的 modelTier 为整串 `magpie/auto/deepseek-flash·effort=max`，树按「≥3 段」误标为「magpie/auto · effort=deepseek-flash·effort=max」。

### 2.2 单行切分实现与零回归

- 物理行展开（两遍）：第一遍只把「行首是『阶段N：』」的物理行交给 `splitStageLine`，得到 `{stage, rest}` 阶段块；第二遍逐块执行既有子句解析。换行写法每行恰一块 → 与旧实现逐项等价。
- 边界守卫（WIP 既有）：同一行内从第二个「阶段N：」起，仅当其前一字符是空白或句读（`\s；;，,。、`）才切块；工位名内含「阶段」不会被误切。行首不是「阶段N：」的行仍整行跳过（散文不惩罚）。
- 警告行号沿用物理行号（`lineNo = 原 i + 1`），切块不改变任何警告口径。
- §11a.1-§11a.6 断言：单行 nodes=2 / 阶段号 [1,2] / edges=[{W1→W2}] / 零警告；单行与换行 nodes、edges、parseWarnings 深比较相等；单行 + 分号子句混写同样正确。

### 2.3 N15 归一口径（parseBracketTierOf）

| 括号写法 | provider | model | modelTier | effort |
|---|---|---|---|---|
| `(magpie/auto/deepseek-flash·effort=max)` | `magpie`（首段） | `auto/deepseek-flash`（其余） | `deepseek-flash`（末段） | `max` |
| `(magpie/auto/glm-5.3-flashx·effort=max)` | `magpie` | `auto/glm-5.3-flashx` | `glm-5.3-flashx` | `max` |
| `(快速)` / `(强)` | 键缺席 | 键缺席 | 原文 | 键缺席 |
| `(deepseek/deepseek-chat/high)`（旧斜杠三段，无 `·effort=`） | 键缺席 | 键缺席 | 原文整串 | 键缺席 |

- 三段式残缺（route 全空，如 `(/·effort=max)`）→ 原文保留 `modelTier` + `parseWarnings`（不臆造 effort），见 §11d.4。
- 既有 §8/§10 断言（换行/顿号/逗号/多目标依赖/引用名形态）零漂移（§11e.3/§11e.4 复跑）。

### 2.4 N1 修复前后对照（树）

| 输入节点的 modelTier | 修复前树输出 | 修复后树输出 |
|---|---|---|
| `magpie/auto/deepseek-flash`（裸括号，无 effort 标记） | `magpie/auto · effort=deepseek-flash`（凭空 effort） | `magpie/auto/deepseek-flash · 模型默认` |
| `deepseek/deepseek-chat/high`（旧斜杠三段） | `deepseek/deepseek-chat · effort=high` | 同左（零回归） |
| `magpie/auto/deepseek-flash·effort=max`（损坏旧解析） | `magpie/auto · effort=deepseek-flash·effort=max` | 解析器接线后该串不再进入树；对应节点 modelTier=`deepseek-flash` + effort=`max` → `deepseek-flash · effort=max` |

判据（`planTreeTierOf`，lib/tools.mjs:547-599）：
1. `node.effort` 显式存在 → 直接用（解析器三段式归位的可信结果，绝不再猜）；
2. 否则仅当 `modelTier` 按 `/` 切 ≥3 段且末段命中已知强度词表（`minimal/low/medium/mid/high/max/xhigh/none`）→ 末段为 effort、其余为模型档（旧斜杠三段约定的向后兼容）；
3. 否则 `modelTier` 整串为模型档、effort 缺席 → 渲染「模型默认」（诚实口径不变）。

### 2.5 套件实跑（本工位终态）

| 命令 | 结果 |
|---|---|
| `node test/test-plan-gate.mjs` | **261 通过 / 0 失败**（232 既有 + §11 共 29 条） |
| `node test/test-command-dispatch.mjs` | **66 通过 / 0 失败**（60 既有 + §7 共 6 条） |
| `node test/test-integration.mjs` | **464 通过 / 0 失败** |
| `node test/test.mjs` | **1752 通过 / 0 失败** |
| `node test/test-mutation.mjs --check-anchors` | **87/87 通过** |
| `node --check`（4 个改动文件） | 全过（SYNTAX_OK） |

### 2.6 变异锚候选（find 串均实测唯一 + 定点红烟雾验证）

> 写域纪律：锚表（test/test-mutation.mjs）属终审工位，本工位只给候选、未入组、未改锚表。
> 烟雾验证方式：备份目标文件 → 应用 replace → 跑对应套件 → 还原（已确认还原后两套件仍 261/0、66/0）。

**锚A（删单行切分）**

- file: `lib/workflow-plan.mjs`
- find: `const chunks = splitStageLine(line)`
- replace: `const chunks = [{ stage: Number.parseInt(line.match(STAGE_LINE_PREFIX)?.[1] ?? '', 10), rest: line.slice((line.match(STAGE_LINE_PREFIX)?.[0] ?? '').length).trim() }] // [变异] 退回逐行单阶段`
- 实测红点：test-plan-gate §11a.1、§11a.2、§11a.3、§11a.5 红；§11c.5 因 W2 节点缺失取值抛错（进程崩溃，等价红，与既有 M78 型「崩溃即红」同类）。换行写法不受影响（其每行恰一块）。

**锚B（删括号三段式归位）**

- file: `lib/workflow-plan.mjs`
- find: `  const explicit = text.match(EXPLICIT_EFFORT_TIER)`
- replace: `  const explicit = null // [变异] 关闭括号三段式归位`
- 实测红点：test-plan-gate **252 通过 / 8 失败**（§11b.1-§11b.4、§11c.5-§11c.7、§11c.10）；test-command-dispatch **64/2**（§7.3、§7.4）。

**锚C（删 effort 单列归一）**

- file: `lib/workflow-plan.mjs`
- find: `      tier.effort = effort`
- replace: `      // [变异] effort 不再单列`
- 实测红点：test-plan-gate **257 通过 / 3 失败**（§11b.4、§11c.6、§11c.10）；test-command-dispatch **64/2**（§7.3、§7.4）。

**锚D（选配：退回「末段即 effort」的 N1 旧猜法）**

- file: `lib/tools.mjs`
- find: `  if (tail !== '' && PLAN_TREE_EFFORT_TOKENS.has(tail.toLowerCase())) {`
- replace: `  if (tail !== '') { // [变异] 退回「末段即 effort」`
- 实测红点：test-plan-gate **258 通过 / 2 失败**（§11e.1、§11e.2）；test-command-dispatch 66/0（该链路无裸括号输入，预期不红）。

### 2.7 既有锚零漂移说明

主循环实现采用「两遍展开」而非在原 body 外再包一层循环：body 缩进保持不变，因此 M45（顺序链）/ M46（显式依赖边）/ M79（多目标依赖）的 find 串逐字仍在，`--check-anchors` 87/87，无需同步锚表。

## 三、文件

### 3.1 只读清单（本工位已读）

- `reports/diff-audit-1.1.1-to-head.md`（N1/N2/N15 定义与实测）
- `reports/fix-parse-approval.md`（task-14 续接清单与设计草稿）
- `reports/fix-f2-copy-n3n4.md`（F2 写域与改动范围）
- `lib/workflow-plan.mjs`（接线前 WIP 全文）
- `lib/tools.mjs`（formatPlanWorkflowTree 与树接线段）
- `test/test-plan-gate.mjs`（§5g、§8、§10 既有断言与工具函数）
- `test/test-command-dispatch.mjs`（§1-§6 既有断言与 helper）
- `test/test-mutation.mjs`（M45/M46/M47/M79/M80/M81 等锚表约束）
- `test/test-integration.mjs`（§26.23 树接线断言、§26.25 F2 新增）
- `lib/plan-gate.mjs`（批准写入 workflow 的键语义）
- `docs/CONFORMANCE.md`、`AGENTS.md`（写域/纪律约束）

### 3.2 写入清单

| 文件 | 改动 | 位置 |
|---|---|---|
| `lib/workflow-plan.mjs` | 头注释按 N15 改写三段式约定；`parseBracketTierOf` 归一重写（provider=首段 / model=其余 / modelTier=末段 / effort 单列，残缺时原文保留 + warning）；`parsePlanWorkflow` 主循环接线 `splitStageLine`（物理行 → 阶段块两遍展开，警告沿用物理行号）；节点创建接线 `parseBracketTierOf`（可选 provider/model/effort 键，残缺 warning 记入 parseWarnings）；相关 JSDoc | `:18-26`、`:119-166`、`:181-200`、`:241-260` |
| `lib/tools.mjs` | 新增紧邻辅助 `PLAN_TREE_EFFORT_TOKENS`（已知强度词表）与 `planTreeTierOf`（N1 判据）；`formatPlanWorkflowTree` 节点行改用 `planTreeTierOf`（不再按「≥3 段」猜 effort）；树 JSDoc 同步口径 | `:540-599`、`:631-634` |
| `test/test-plan-gate.mjs` | 只追加 §11（29 条：单行切分 / N15 归位 / 用户原文 golden + 树 / 非三段式兼容 + 残缺警告 / N1 修复 + §10 零漂移复跑） | `:1249-1357` |
| `test/test-command-dispatch.mjs` | 只追加 §7（6 条：用户原文 golden 批准 → /dispatch 回执缩进树逐字、树在末尾、无 N1 误标、只读不焚） | `:378-435` |
| `reports/fix-f3-parser-wire.md` | 本报告 | 新增 |

未改：`client.js`、`lib/plan-gate.mjs`、`lib/inject.mjs`、`lib/notice.mjs`、`lib/dispatch-gate.mjs`、`lib/dispatch-command.mjs`、`lib/command.mjs`、`test/test-mutation.mjs`、`test/test-integration.mjs`、F2 的 tools.mjs check 段与 PLAN_* 契约句常量的其余部分。

## 四、决策

1. **N15 字段布局**：`provider` / `model` / `modelTier` / `effort` 四键并存且语义分离——`modelTier` 保持「末段模型名」以满足 golden `W2.modelTier=glm-5.3-flashx` 与树渲染口径；`provider`+`model` 满足插件约定（provider=magpie、model=auto/deepseek-flash）与 §11b 断言。可选键只在 `·effort=` 三段式形态出现，旧形态节点键集合不变（零回归）。
2. **主循环实现选「两遍展开」而非整体缩进重排**：物理行先展开为 `stageBlocks`，再逐块走原 body——body 缩进逐字不变，既有变异锚（M45/M46/M79）find 串零漂移，避免为接线改动锚表（写域外）。
3. **N1 判据用「已知强度词表」而非「≥3 段」**：既保住 §10f.1 / §6.15b 的旧斜杠三段兼容（deepseek/deepseek-chat/high → effort=high），又不把 provider 含斜杠的真实写法误标；末段不在词表内一律不猜（fail-closed，宁显示「模型默认」也不臆造 effort）。
4. **三段式残缺走 fail-closed**：route/effort 为空时原文保留 `modelTier` + `parseWarnings`（不抛错、不臆造），由调用方记警告（§11d.4 钉死）。
5. **树通道只此一份实现**：§7 直接断言 `/dispatch` 回执消费 `formatPlanWorkflowTree` 的输出，不新增第二渲染实现、不改 dispatch-command.mjs。

## 五、未解决问题

1. **强度词表是启发式**：`PLAN_TREE_EFFORT_TOKENS` 覆盖本仓与 DSH 目录常见 id（minimal/low/medium/mid/high/max/xhigh/none）；若未来目录引入新 effort id，旧斜杠三段写法 `provider/model/<新词>` 会被整体当作模型档显示（不臆造 effort，但也不拆）。建议后续以显式 `·effort=` 语法为唯一推荐写法，弱化旧斜杠约定。
2. **变异锚 A/B/C/D 未入组**：锚表属终审工位写域；find 串已实测各命中 1 次、定点红烟雾验证通过（红点见 2.6），入组需走既有流程（grep 唯一 + 语法合法 + `--check-anchors` + `--only` 抽验）。
3. **单行切分的边界口径**：只认「前一字符为空白/句读」的「阶段N：」；若用户写成 `…effort=max）阶段2：…`（括号后紧贴、无空白/句读），不会切分（fail-closed 不臆断，与旧行为一致）。如需支持紧贴写法需另裁。
4. **括号内容嵌套全角括号等非常规形态**：`WORKER_ITEM` 只取首个平衡括号、其后原文忽略（既有行为，本工位未改，未新增覆盖）。
5. **未部署**：本次仅改仓库工作区，未同步 `~/.dsh/plugins/dsh-subagent-dispatch-control`（部署与 sha 对账属 lead 合并职责）。
6. **tools.mjs 工作树含 F2 未提交改动**：本工位改动仅限 `formatPlanWorkflowTree` 段（helper `:540-599` + body `:631-634`）；hunk 核对确认未触碰 F2 的契约句常量区（`:416-442`）与 check 报告段（`:812-846`、`:1010`）。
