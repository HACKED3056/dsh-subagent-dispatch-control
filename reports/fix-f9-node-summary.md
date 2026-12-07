# F9 最小增量：树节点一句话职责摘要（像任务板 subject，可含 task id）

日期：2026-12-08
状态：完成（task-43；三验收块全部落地，四套件全绿，锚 113/113）

## 一、结论

1. 工位行扩展为 `工位A(provider/model·effort=xx) 一句话职责 依赖 X、Y`：摘要 = 工位项闭括号后、「依赖」子句前的剩余文本（trim 后逐字保留，可含 task id 如「功能盘点 task-43」）。解析器 node 新增**可选 `summary` 字段**：无摘要时键缺席（不是空串，与 workflow / modelTierNotice 同纪律）；无括号的工位项不猜摘要（fail-closed：没有闭括号就没有「括号后」位置）；围栏代码块内仍整块跳过（F8 状态机未动）；summary 不参与路数推断、依赖建边与警告计数。
2. 树渲染（formatPlanWorkflowTree）：有 summary → 模型档括号「）」后紧接摘要原文，再接既有行尾「  依赖 X、Y」；无 summary 的节点逐字保持旧形态（既有树 golden 零漂移，§18c / §10.7 双面钉住）。
3. 计划结构契约句 PLAN_STRUCTURE_CONTRACT 加**可选一句话职责示例**（列表骨架 `- 工位A(provider/model·effort=xx) 一句话职责 依赖 A、B` + 摘要位置定义 + 树行引导），F8 双表示旧子串、M96 句尾「依赖树」、M103 括号纪律句全部逐字保留、旧词「依赖表」零残留；码点实测 413 → **494**，固定段 574 → **655**（余量 1345，仍在 PLAN_SEED_MAX_CHARS=2000 内）。
4. 测试：test-plan-gate 追加 §18（a-g 七组共 **31 条**断言），§5g.1e2 只同步期望（同一 ok 调用内追加 4 个 includes 条件，断言数不变）+ §5g 预算注释重算；test-command-dispatch 追加 §10（**10 条**断言，回执树带摘要逐字 + 无摘要零漂移对照）。§1-§17 / §1-§9 既有断言零改动。
5. 验收实测：test-plan-gate **475/0**（基线 444 + 31）、test-command-dispatch **95/0**（基线 85 + 10）、test-integration **464/0**、test.mjs **1752/0**、node --check 四个改动文件通过、锚点校验 **113/113**（锚表未动，失配零记录）。
6. 写域纪律：git 跟踪文件变更仅 lib/workflow-plan.mjs、lib/tools.mjs 两处；test/test-plan-gate.mjs 与 test/test-command-dispatch.mjs 在 .gitignore（按任务书只追加 §18 / §10 并同步 §5g 期望）；reports/ 本报告。

## 二、证据

### 2.1 验收命令与实测结果

| 命令 | 结果 |
| --- | --- |
| `node test/test-plan-gate.mjs` | 475 通过 / 0 失败（基线 444 + §18 的 31 条） |
| `node test/test-command-dispatch.mjs` | 95 通过 / 0 失败（基线 85 + §10 的 10 条） |
| `node test/test-integration.mjs` | 464 通过 / 0 失败 |
| `node test/test.mjs` | 1752 通过 / 0 失败 |
| `node test/test-mutation.mjs --check-anchors` | 锚点校验 113/113 通过 |
| `node --check lib/workflow-plan.mjs` / `lib/tools.mjs` / `test/test-plan-gate.mjs` / `test/test-command-dispatch.mjs` | 四个文件语法检查通过 |
| 基线（改动前） | plan-gate 444/0、dispatch 85/0、integration 464/0、test.mjs 1752/0、锚 113/113，与任务书数字逐项一致 |

### 2.2 带摘要的双表示完整示例原文（实测：解析 / 渲染逐字同源）

计划正文（「计划结构：」段 = 列表机读骨架 + 紧跟 ``` 围栏代码块缩进树；围栏块内容与 formatPlanWorkflowTree 输出逐字相同）：

```markdown
按批准的计划推进。
计划结构：
- 阶段1（并发）
  - 工位A(deepseek-flash·effort=max) 功能盘点 task-43
  - 工位B(qwen4-max·effort=high) 模型档对账
- 阶段2（独立复核，依赖 阶段1 全部）
  - 终审工位(glm-5.3·effort=max) 汇总验收
```
├─ 阶段1 · 2 个工位
│    ├─ 工位A（deepseek-flash · effort=max）功能盘点 task-43
│    └─ 工位B（qwen4-max · effort=high）模型档对账
└─ 阶段2 · 1 个工位
     └─ 终审工位（glm-5.3 · effort=max）汇总验收  依赖 A、B
```
```

该示例实测解析事实（逐字）：nodes = `[{"id":"A","stage":1,"worker":"工位A","modelTier":"deepseek-flash","deps":[],"effort":"max","summary":"功能盘点 task-43"},{"id":"B","stage":1,"worker":"工位B","modelTier":"qwen4-max","deps":[],"effort":"high","summary":"模型档对账"},{"id":"终审工位","stage":2,"worker":"终审工位","modelTier":"glm-5.3","deps":["A","B"],"effort":"max","summary":"汇总验收"}]`，edges = `[{from:A,to:终审工位},{from:B,to:终审工位}]`，parseWarnings = `[]`；`formatPlanWorkflowTree(parsePlanWorkflow(计划)) === 围栏块内容` 为 `true` —— 人读树与机读数据同源，摘要同样进入树（证明展示层与数据层一致）。

树段（回执同款，前导行 + 摘要在模型档括号后、依赖段前）：

```text
计划结构（阶段-工位-模型档-依赖）：
├─ 阶段1 · 2 个工位
│    ├─ 工位A（deepseek-flash · effort=max）功能盘点 task-43
│    └─ 工位B（qwen4-max · effort=high）模型档对账
└─ 阶段2 · 1 个工位
     └─ 终审工位（glm-5.3 · effort=max）汇总验收  依赖 A、B
```

### 2.3 解析器 summary 捕获（lib/workflow-plan.mjs）

- 捕获位置：子句入口先按既有 DEPS_CLAUSE 切走依赖子句（chainPart = 依赖子句前文本），再按「；」拆子句、按「→」拆工位段；每个工位段用 WORKER_ITEM 锚定匹配后，**段内剩余文本**即摘要：`const summary = itemMatch[2] === undefined ? '' : segment.slice(itemMatch[0].length).trim()`。
- 键缺席语义：`if (summary !== '') node.summary = summary` —— 无摘要的旧写法 node 键集与旧形态完全一致（§18c.1 / §18c.2 钉住：不是空串、不是 null）。
- 无括号不猜：依赖子句判据锚定「闭括号后」，没有括号的工位项尾部散文仍按旧口径忽略（fail-closed，不臆造摘要）。
- 零副作用：summary 不写入 deps / edges / parseWarnings；列表写法与旧行内写法（换行 / 单行 / 「；」多子句 / 「→」链）共用同一套判据（§18a / §18b 覆盖四形态）。
- 围栏代码块状态机、F5 列表区终止判据、括号三段式归位等既有实现一字未动。

### 2.4 树渲染 summary（lib/tools.mjs formatPlanWorkflowTree）

- `const summary = typeof node.summary === 'string' && node.summary.trim() !== '' ? node.summary.trim() : ''`；渲染为 `… + '（' + modelTier + ' · ' + effort 文本 + '）' + summary + deps`。
- 摘要紧贴闭括号（任务书设计串逐字：`工位A（deepseek-flash · effort=max）一句话职责  依赖 X、Y`）；摘要与依赖之间是依赖段自带的两个空格。
- 摘要缺席 / 空串 / 非字符串 → summary 为空串，输出与 F9 前逐字相同（§18c.3 / §18c.4 / §10.7 用旧 golden 逐字钉住）；只读 node.summary，绝不写回节点。

### 2.5 契约句（413 → 494 码点，旧子串全保留）

源码常量原文（F9 后）：

> 计划正文含多工位时，建议附「计划结构」段并用双表示：先用 Markdown 嵌套列表写机读骨架（骨架：- 阶段1（标签）／缩进两格 - 工位A(provider/model·effort=xx) 一句话职责 依赖 A、B／- 阶段2（标签，依赖 阶段1 全部）／缩进两格 - 工位B(provider/model·effort=xx) 一句话职责），再紧跟一个 ``` 围栏代码块（等宽字体原样显示，├─/└─/│ 行首前缀不跨行错位）写同构缩进树供人读（树骨架：├─ 阶段1 · 2 个工位／│    ├─ 工位A（model · effort=xx）／│    └─ 工位B（model · 模型默认）  依赖 A／└─ 阶段2 · 1 个工位／     └─ 工位C（model · effort=xx）  依赖 A、B；树行同样可在模型档括号后加一句话职责）。一句话职责 = 括号后、依赖子句前的一句话（可含 task id，如「功能盘点 task-43」），括号内只写模型档（provider/model·effort=xx），不写其它说明；批准后回执将展示阶段-工位-依赖树。

- 新增语义片段（§18f.1 钉住）：`- 工位A(provider/model·effort=xx) 一句话职责 依赖 A、B`（列表骨架示例）、`一句话职责 = 括号后、依赖子句前的一句话`（位置定义，可含 task id）、`树行同样可在模型档括号后加一句话职责`（树行引导）。
- **全部旧子串逐字保留**（实测 includes 全绿）：`建议附「计划结构」段`、`Markdown 嵌套列表`、`- 阶段1（标签）`、`- 工位A(provider/model·effort=xx)`、`依赖 A、B`、`依赖 阶段1 全部`、`括号内只写模型档（provider/model·effort=xx），不写其它说明`、`机读骨架`、`人读`、` ``` 围栏代码块`、`等宽字体原样显示`、`├─/└─/│`、`├─ 阶段1 · 2 个工位`、`│    ├─ 工位A（model · effort=xx）`、`│    └─ 工位B（model · 模型默认）  依赖 A`、`└─ 阶段2 · 1 个工位`、`     └─ 工位C（model · effort=xx）  依赖 A、B`、`再紧跟一个`、`模型默认`、`  依赖 A`、`个工位`、句尾 `批准后回执将展示阶段-工位-依赖树`。
- 预算实测重算：契约句 494 码点（413 + 81）；执行者契约句 121；两契约句合计 615（原 534）；种子固定段 40 + 121 + 494 = 655（原 574）；余量 2000 − 655 = **1345**。lib/tools.mjs 两处预算注释与 test-plan-gate §5g 注释同步重算；§5g.7/.8/.9 边界语义未变（截点仍落在结尾句内部，契约句整体在截点之后，实测仍绿）。
- 「依赖表」旧词零残留（test-integration §26.25d 仍绿，M96 句尾 find 串逐字保留）。

### 2.6 测试覆盖（新增断言共 41 条）

- test-plan-gate §18a（5 条）：列表写法三节点 summary 逐字捕获、键存在且非空串、worker/modelTier/effort 归位不变、3 节点/2 边/零警告（摘要不参与依赖与路数）、树渲染逐字（摘要在模型档括号后、依赖段前）。
- §18b（4 条）：旧行内换行写法逐工位捕获（含「→」链两端）、顺序边与显式依赖边不受影响、零警告、单行多阶段写法同样捕获（三段式归位不变）。
- §18c（4 条）：无摘要 → summary 键缺席（非空串/null）、节点键集 = 旧形态、无摘要树逐字 = §12a.8 旧 golden、行内无摘要树逐字 = §10f.6 旧 golden。
- §18d（2 条）：摘要含 task id「功能盘点 task-43」原样保留、树行含 task id 逐字。
- §18e（4 条）：摘要与依赖共存时 summary 不吞依赖子句、依赖按顿号全部切分（B→A；终审→A、B）、边集恰 3 条无摘要噪音边、零警告。
- §18f（4 条）：契约句含可选摘要示例 / 摘要位置定义 / 树行引导、F9 只追加不改旧子串、预算实测钉死（契约句 494、固定段 655、均在 2000 内）、种子行携带摘要引导。
- §18g（8 条）：§8a / §10f.6 / §11c / §12a / §13b / §15a / §16a / §17 代表用例零漂移复跑（含真实批准路径 lanes 事实，摘要不参与路数推断）。
- test-command-dispatch §10（10 条）：批准 workflow 捕获 summary、解析事实不变（3/2/0）、回执树含摘要逐字、末行「摘要 + 两空格 + 依赖 A、B」逐字、树段位于回执末尾、只读不焚、无摘要回执树 = 旧 golden、无摘要回执零摘要文案。
- §5g 同步：§5g.1e2 同一 ok 调用内追加 4 个 includes 条件（断言数不变，444 基线不受影响）；§5g 预算注释按 494/615/655/1345 重算。

### 2.7 变异锚候选实证（未入锚表，属 test/test-mutation.mjs 写域，候选交 lead）

候选 1（解析器）：`lib/workflow-plan.mjs` find `            if (summary !== '') node.summary = summary` → replace 为 `            // [候选锚变异] 删解析器摘要捕获`。
实测（系统临时目录整仓副本 + 两套件）：find 命中恰 1 次；test-plan-gate **467 通过 / 8 失败**（§18a.1、§18a.2、§18a.5、§18b.1、§18b.4、§18d.1、§18d.2、§18e.1）；test-command-dispatch **91 通过 / 4 失败**（§10.1、§10.3、§10.4、§10.5）。语义：摘要捕获整段消失，节点字段与树/回执摘要同时缺席。

候选 2（树渲染）：`lib/tools.mjs` find `        const summary = typeof node.summary === 'string' && node.summary.trim() !== '' ? node.summary.trim() : ''` → replace 为 `        const summary = '' // [候选锚变异] 删树渲染摘要段`。
实测：find 命中恰 1 次；test-plan-gate **473 通过 / 2 失败**（§18a.5、§18d.2）；test-command-dispatch **92 通过 / 3 失败**（§10.3、§10.4、§10.5）。语义：解析面 summary 仍在（§18a.1 保持绿），仅呈现层丢摘要 —— 与候选 1 的红点差集证明「捕获」与「渲染」是两条独立断言。

两候选均未写入 test/test-mutation.mjs（不在本工位写域）；锚总数保持 113，`--check-anchors` 113/113。

## 三、文件

### 3.1 写入清单（本工位改动）

- `lib/workflow-plan.mjs`：文件头约定 JSDoc 追加 F9 段（工位行摘要形态、切分位置、键缺席、无括号不猜、围栏跳过、不参与路数/依赖/警告）；主解析循环内新增 summary 提取（依赖子句切走之后、WORKER_ITEM 锚定匹配后取段内剩余文本 trim；无括号 → 空串）；节点创建处 `if (summary !== '') node.summary = summary`；parsePlanWorkflow 返回 JSDoc 补 summary 可选字段与键缺席口径。既有解析函数、F5 判据、F8 围栏状态机、警告文案一字未动。
- `lib/tools.mjs`：PLAN_STRUCTURE_CONTRACT 常量加可选摘要示例（列表骨架 + 摘要位置定义 + 树行引导，旧子串全保留）；常量 JSDoc 追加 F9 段并重算预算（413 → 494 / 534 → 615 / 574 → 655 / 余量 1345）；planSeedLineOf JSDoc 预算注释同步（加 F9 行，固定段 655，历史口径顺延）；formatPlanWorkflowTree 新增 summary 读取与渲染（模型档括号后 + 依赖段前），JSDoc 形态示例与消费形状同步。planSeedLineOf 拼接区与 M41/M53 锚 find 串所在行未动。
- `test/test-plan-gate.mjs`：§5g.1e2 期望同步（同一 ok 调用追加 4 个 includes，断言数不变）+ §5g 预算注释重算；文件尾追加 §18（a-g 共 31 条，只追加）。§1-§17 既有断言零改动。
- `test/test-command-dispatch.mjs`：文件尾追加 §10（10 条，只追加）。§1-§9 既有断言零改动。
- `reports/fix-f9-node-summary.md`：本报告。

### 3.2 只读清单（未改动）

- lib/tools.mjs 的 planTreeTierOf / planStructureTreeSectionOf / planStructureCardSegmentOf（树形态与降级口径参照）
- lib/workflow-plan.mjs 的 parseBracketTierOf / splitStageLine / parseDepsTextOf / resolveDepIdOf / F5 列表区终止判据 / F8 围栏状态机（语义参照）
- test/test-plan-gate.mjs 的 §8 / §10-§13 / §15-§17（零漂移复跑对象）
- test/test-integration.mjs（§26.16 / §26.25d 契约句与种子行断言核对）、test/test.mjs
- test/test-mutation.mjs（锚表 find 串兼容性核对；未写入）
- AGENTS.md（工作区纪律）；update.md / TODO.md（提交批次变更日志，写域外）

### 3.3 写域外零触碰

git 跟踪文件变更仅 lib/workflow-plan.mjs、lib/tools.mjs 两处；client.js / plan-gate.mjs / inject.mjs / dispatch-gate.mjs / dispatch-command.mjs / test-mutation.mjs / test-integration.mjs / test.mjs / update.md / TODO.md 均未改动；无临时文件残留。

## 四、决策

1. **summary 键缺席而非空串**：与 workflow / modelTierNotice 的既有键缺席纪律一致；消费方据 Object.hasOwn 区分「旧写法无摘要」与「摘要为空」，避免空串冒充摘要造成树行多出空格（§18c.1/§18c.2 钉死）。
2. **摘要只在有闭括号时捕获**：任务书定义摘要 =「闭括号后、依赖子句前」；没有括号就没有该位置，旧写法括号后的尾部散文仍按旧口径忽略（fail-closed，不臆造）。契约句骨架均带括号，引导面不会漏。
3. **摘要紧贴模型档闭括号、不额外加空格**：逐字落实任务书设计串 `工位A（deepseek-flash · effort=max）一句话职责  依赖 X、Y`；摘要与依赖之间的两个空格由既有依赖段自带，渲染实现只做 `+ summary + deps`。
4. **契约句摘要示例放列表骨架 + 独立定义句，不改 F8 树骨架行**：树骨架四行中的 `│    └─ 工位B（model · 模型默认）  依赖 A` 等是 §17b.2 / §5g.1e2 的既有 find 串，插摘要会破坏这些逐字断言；F9 树侧改为在树骨架后追加「树行同样可在模型档括号后加一句话职责」，既保留全部旧子串又给出树行摘要引导。
5. **树渲染只读 node.summary，不改解析数据面**：摘要只是呈现层字段，不参与 deps / edges / parseWarnings / 路数推断；§18g.6/§18g.7 走真实批准路径复跑 lanes 事实，证明授权推断零改动。
6. **§18f.3 钉死实测码点（494 / 655）**：把「预算注释所写的数」变成可执行断言，后续任何契约句文案变更都会显式变红、必须重算并同步三处注释，防止预算注释静默漂移；§5g.7/.8/.9 的行为边界断言不变。
7. **锚表不动**：两个变异锚候选只写进本报告（含实测红点清单），由 lead 决定是否入组编号顺延；本批锚数维持 113，避免越写域改 test-mutation.mjs。

## 五、未解决问题

1. 两个变异锚候选（删解析器摘要捕获 / 删树渲染摘要段）未写入 test/test-mutation.mjs（写域外）。建议入组编号顺延 114/115；入组前按流程再验 find 恰好命中 1 次且落在代码行，并同步 update.md 锚数口径（113 → 115）。
2. 全量变异闸（113 锚整跑，历史基线约 40 分钟）未由本工位执行：按 AGENTS.md 长任务纪律属整跑型长任务，本轮只做 `--check-anchors`（113/113）与两个候选锚的临时副本行为实证；全量整跑建议由 lead 起后台 job。
3. update.md / TODO.md 变更日志未改（写域外）：本批新增测试数字（plan-gate 444 → 475、dispatch 85 → 95）、契约句码点 413 → 494、锚候选 2 条，均需 lead 在提交批次统一登记。
4. 部署未执行：本批属开发态改动（test/ 不入库），部署目录同步与宿主重启生效由 lead 在提交批次统一处理。
5. 摘要文本若含「依赖」字样会被既有 DEPS_CLAUSE 判据当作依赖子句起头（任务书已声明沿用既有判据，本批不引入第二套切分）；含「；」或「→」同样按既有子句 / 链判据切分。契约句引导只要求「一句话」，未额外约束标点；如需强约束属独立设计（会改既有判据，需同步 §18e 与旧断言）。
6. 无括号工位项不捕获摘要（fail-closed 取舍，见决策 2）：若后续需要「`- 工位A 一句话职责`（无模型档括号）」写法，需扩展判据并同步契约句骨架，属独立小修。
7. `§18f.3` 精确钉契约句 494 / 固定段 655：后续任何契约句文案变更都会让该断言显式红（设计内，防预算注释漂移），需在同步期望时一并重算三处注释（lib 两处 + §5g）。
