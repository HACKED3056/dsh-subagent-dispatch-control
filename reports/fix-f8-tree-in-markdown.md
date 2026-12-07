# F8 最小修复：计划书 markdown 双表示（列表机读 + 围栏代码块缩进树人读）

日期：2026-12-07
状态：完成（task-42，F8 最小修复；三验收块全部落地，四套件全绿，锚 113/113）

## 一、结论

1. 计划结构契约句改为**双表示**：Markdown 嵌套列表（机读骨架，骨架沿用 F4 写法）+ 紧跟 ``` 围栏代码块内的 ├─ └─ 缩进树（人读，形态与 formatPlanWorkflowTree 输出同构）。契约句 213 → 413 码点，种子固定段 574 码点，仍在 PLAN_SEED_MAX_CHARS=2000 预算内（余量 1426）。
2. 解析器新增围栏代码块状态机：块内行一律跳过（不产节点、不建边、不进 warnings）；围栏开栏行按 F5 判据 b 结束列表区；未闭合围栏到文末按块内处理并记一条 parseWarnings「未闭合代码块」（fail-closed）。既有全部写法（换行 / 单行 / 列表 / 多目标 / 三段式）零回归。
3. test-plan-gate 只追加 §17（25 条断言）；§5g.1e2 仅同步期望、断言数不变（§5g 区 419 条基线不动）；§12c / §16 / §26 等既有断言零改动零漂移。
4. 验收实测：test-plan-gate 444/0（419+25）、test-command-dispatch 85/0、test-integration 464/0、test.mjs 1752/0、node --check 三个改动文件通过、锚点校验 113/113。
5. 写域外零触碰：git 跟踪文件仅 lib/tools.mjs、lib/workflow-plan.mjs 两处修改；test/test-plan-gate.mjs 在 .gitignore 但按任务书只追加 §17 并同步 §5g 期望；reports/ 本报告。

## 二、证据

### 2.1 验收命令与实测结果

| 命令 | 结果 |
| --- | --- |
| `node test/test-plan-gate.mjs` | 444 通过 / 0 失败（基线 419 + §17 的 25 条） |
| `node test/test-command-dispatch.mjs` | 85 通过 / 0 失败 |
| `node test/test-integration.mjs` | 464 通过 / 0 失败 |
| `node test/test.mjs` | 1752 通过 / 0 失败 |
| `node test/test-mutation.mjs --check-anchors` | 锚点校验 113/113 通过 |
| `node --check lib/tools.mjs` / `lib/workflow-plan.mjs` / `test/test-plan-gate.mjs` | 三个文件语法检查通过 |
| 基线（改动前） | plan-gate 419/0、dispatch 85/0、integration 464/0、test.mjs 1752/0、锚 113/113，与任务书数字逐项一致 |

### 2.2 双表示计划结构段完整示例原文（§17a 用例）

`计划结构` 段（列表机读骨架 + 紧跟围栏代码块缩进树人读）：

````markdown
按批准的计划推进。
计划结构：
- 阶段1（并发）
  - 工位A(deepseek-flash·effort=max)
  - 工位B(qwen4-max·effort=high)
- 阶段2（独立复核，依赖 阶段1 全部）
  - 终审工位(glm-5.3·effort=max)
```
├─ 阶段1 · 2 个工位
│    ├─ 工位A（deepseek-flash · effort=max）
│    └─ 工位B（qwen4-max · effort=high）
└─ 阶段2 · 1 个工位
     └─ 终审工位（glm-5.3 · effort=max）  依赖 A、B
```
````

该示例解析事实（实测）：nodes = `[A(stage1), B(stage1), 终审工位(stage2, deps=[A,B])]`，edges = `[{from:A,to:终审工位},{from:B,to:终审工位}]`，parseWarnings = `[]`；`formatPlanWorkflowTree` 输出与代码块内树逐字相同——证明「人读树」就是解析结果的同构渲染，展示层与数据层同源。

### 2.3 契约句（种子行固定尾段，413 码点，源码常量原文）

> 计划正文含多工位时，建议附「计划结构」段并用双表示：先用 Markdown 嵌套列表写机读骨架（骨架：- 阶段1（标签）／缩进两格 - 工位A(provider/model·effort=xx) 依赖 A、B／- 阶段2（标签，依赖 阶段1 全部）／缩进两格 - 工位B(provider/model·effort=xx)），再紧跟一个 ``` 围栏代码块（等宽字体原样显示，├─/└─/│ 行首前缀不跨行错位）写同构缩进树供人读（树骨架：├─ 阶段1 · 2 个工位／│    ├─ 工位A（model · effort=xx）／│    └─ 工位B（model · 模型默认）  依赖 A／└─ 阶段2 · 1 个工位／     └─ 工位C（model · effort=xx）  依赖 A、B）。括号内只写模型档（provider/model·effort=xx），不写其它说明；批准后回执将展示阶段-工位-依赖树。

保留的既有语义片段（零失配）：`建议附「计划结构」段`、`Markdown 嵌套列表`、`- 阶段1（标签）`、`- 工位A(provider/model·effort=xx)`、`依赖 A、B`、`依赖 阶段1 全部`、括号纪律句逐字、句尾「批准后回执将展示阶段-工位-依赖树。」逐字（M96 / §12c / test-integration §26.25d 的 find 串全部保留）。

### 2.4 解析器围栏状态机（lib/workflow-plan.mjs）

- 开栏：`/^ {0,3}(`{3,})/`（行首最多 3 空格 + 至少 3 个反引号，可带信息串）。
- 闭栏：`/^ {0,3}(`{3,})[ \t]*$/` 且反引号数不少于开栏（Markdown 配对口径；只认反引号，不扩展 `~~~`）。
- 状态机插在主循环最前（优先于 F5 的空行 / 列表 / 缩进回退判据）：块内行一律 `continue`；开栏行先 `listStage = null`（围栏行是散文行，F5 判据 b）再进入块内态。
- 未闭合兜底：循环结束后若仍在块内 → `parseWarnings.push('第 N 行：未闭合代码块（至文末视为块内），已跳过')`；N 沿用本文件既有 parseWarnings 口径（以「计划结构：」引导行为第 1 行的相对行号，与 §10d/§13 既有警告同款，未改既有口径）。

### 2.5 测试覆盖（§17 五小项，共 25 条断言）

- §17a（7 条）：双表示与纯列表 nodes/edges/parseWarnings 逐项深比较相等；不产假节点 / 假边 / 噪音；树逐字相同；树位于列表之前同样只解析列表；块内混入旧写法 / 列表字面量一律跳过（`["X","Y"]` 类假节点为零）。
- §17b（4 条）：契约句含 ``` 围栏代码块引导与等宽字体口径；含人读 ├─ 树骨架（阶段行 / │    ├─ 子行 / 括号模型档 / 行尾依赖）；机读列表骨架并存；种子行携带该句。
- §17c（3 条）：只有围栏块、无「计划结构：」引导词 → null；有引导词仅围栏块 → 维持现行「空 nodes / 空边 / 空 warnings」语义（lead 裁定：只钉现状不改实现）；块内列表不因形似数据被采信。
- §17d（4 条）：未闭合围栏恰一条「未闭合代码块」警告（含开栏相对行号 7）；不臆造节点 / 边；引导词 + 未闭合围栏 → 空 nodes + 一条警告（段存在不回 null）；闭栏之后列表照常解析。
- §17e（7 条）：§8a / §10f.6 / §11c / §12a / §13b 代表用例解析与树逐项复跑不变；§15a 批准 lanes=2/structure/解锁、§16a 链式 lanes=1/structure/不授权通过真实批准路径复跑（授权推断实现零改动，只观察）。

### 2.6 变异锚候选实证（未入锚表，属 test/test-mutation.mjs 写域，候选交 lead）

- 候选 1：`lib/workflow-plan.mjs` find `      const fenceOpenMatch = rawLine.match(FENCE_OPEN)` → replace 为 `      const fenceOpenMatch = null // [候选锚变异] 删围栏跳过分支`。实测（临时副本 import）：§17a.7 输入解析出节点 `["X","Y","A"]`（原实现 `["A"]`），§17a.7 必红；语义：展示层被误当数据层。
- 候选 2：`lib/tools.mjs` 删契约句中的 ``` 围栏代码块引导与 ├─ 树骨架（find 可取 `再紧跟一个 ``` 围栏代码块（等宽字体原样显示，├─/└─/│ 行首前缀不跨行错位）` 子串，replace 为空）。§17b.1 / §17b.2 必红，§5g.1e2 同步红。
- 两候选均未写入 test/test-mutation.mjs（不在本工位写域）；锚总数保持 113，`--check-anchors` 113/113。

## 三、文件

### 3.1 写入清单（本工位改动）

- `lib/tools.mjs`：仅 PLAN_STRUCTURE_CONTRACT 常量 + 其 JSDoc（F8 段、预算核对 413/534/574/1426）+ planSeedLineOf JSDoc 预算注释（413 / 574 码点与历史口径）。planSeedLineOf 拼接区与 M41 锚 find 串所在 5 行未动；`    + PLAN_STRUCTURE_CONTRACT` 仍全文件唯一命中（M53）。
- `lib/workflow-plan.mjs`：文件头约定 JSDoc 追加 F8 段；新增 FENCE_OPEN / FENCE_CLOSE 常量；主循环前插围栏状态机；循环后插未闭合围栏 fail-closed 警告。F5 四类终止判据、既有解析函数与警告文案一字未动。
- `test/test-plan-gate.mjs`：§5g.1e2 期望同步（同一 ok 调用内追加双表示子串断言，断言数不变）+ §5g 预算注释重算；文件尾追加 §17（a-e 共 25 条，只追加）。§1-§16 既有断言零改动。
- `reports/fix-f8-tree-in-markdown.md`：本报告。

### 3.2 只读清单（未改动）

- lib/tools.mjs 的 formatPlanWorkflowTree / planStructureTreeSectionOf / planStructureCardSegmentOf（树形态参照与「同构」验证基准）
- lib/workflow-plan.mjs 的 parseBracketTierOf / splitStageLine / parseDepsTextOf / resolveDepIdOf（语义参照）
- test/test-plan-gate.mjs 的 §8 / §10 / §11 / §12 / §13 / §15 / §16（零漂移复跑对象）
- test/test-mutation.mjs（锚表与 find 串兼容性核对）
- test/test-integration.mjs（§26.25d 契约句断言核对）
- AGENTS.md（工作区纪律）

### 3.3 写域外零触碰

git 跟踪文件变更仅上述两个 lib 文件；client.js / plan-gate.mjs / inject.mjs / dispatch-gate.mjs / dispatch-command.mjs / test-mutation.mjs / 其它测试均未改动。

## 四、决策

1. **双表示只改呈现引导、不改解析数据面**：列表仍是唯一机读来源；围栏树是展示层，解析器跳过块内行。这样人读树与机读数据同源（§17a.5 树逐字相同），不会出现「树好看但数据不一致」。
2. **围栏状态机插在主循环最前**：优先于 F5 空行 / 列表 / 缩进终止判据，保证块内的 `- 阶段N`、`阶段N：`、缩进 bullet 等字面量完全不进入数据面与 warnings（§17a.7）；开栏行按 F5 判据 b 结束列表区，不引入新的续接语义。
3. **闭栏严格配对**：闭栏反引号数须不少于开栏且行尾仅空白，防止 4 反引号围栏里出现 3 反引号行被提前闭合；只认反引号围栏（与契约句引导逐字一致），不扩展 `~~~`。
4. **未闭合围栏 fail-closed**：到文末视为块内（不产节点 / 边），并记一条 parseWarnings；行号沿用既有相对口径，避免为「修正行号」改既有断言（断言只增不减纪律优先，且既有 §10d/§13 已把该口径钉死）。
5. **§17c 按 lead 裁定执行**：无「计划结构：」引导词 → 天然 null（无数据段，fail-closed）；有引导词仅围栏块 → 维持现行「空 nodes / 空边 / 空 warnings」语义，只加断言钉住现状，不改实现。
6. **§5g 只同步期望、不动断言数**：§5g.1e2 由 8 个包含项扩到 17 个包含项（同一 ok 调用）；预算注释由 374 更新为 574；§5g.1/.1b/.1e3/.1f/.7/.8/.9 全部原样通过。
7. **锚表不动**：变异锚候选只写进本报告，由 lead 决定是否入组；本批锚数维持 113，避免越写域改 test-mutation.mjs。

## 五、未解决问题

1. 两个变异锚候选（删围栏跳过分支 / 删契约句双表示引导）未写入 test/test-mutation.mjs（写域外）。建议入组编号顺延 114/115，入组前按流程实测 find 恰好命中 1 次且落在代码行。
2. 全量变异闸（113 锚整跑，历史基线约 40 分钟）未由本工位执行：按 AGENTS.md 长任务纪律属整跑型长任务，本轮只做了 `--check-anchors`（113/113）与候选锚的临时副本行为实证；全量整跑建议由 lead 起后台 job。
3. parseWarnings 行号存在既有口径问题：以「计划结构：」引导行为第 1 行的相对行号在引导行不处于文首时与物理行号相差 1。F8 新警告沿用该口径（避免改既有断言造成漂移），如需改为物理行号属独立小修，需同步 §10d/§13 既有断言，不在本批范围。
4. 契约句树骨架用 `model` 作示例模型档（对应列表 `provider/model·effort=xx` 解析后的 modelTier=model），未在句内展开「三段式归位」细节；这是预算与可读性的权衡，解析器行为由 §11 既有断言钉死。
5. 围栏只认反引号，不认 `~~~`：若模型写 `~~~` 围栏，树行会被当散文跳过（通常无害），但块内若含「阶段N：」等字面量会被解析成数据。契约句已明确引导 ```，如需兜底 `~~~` 可后续小修（需扩围栏正则并补测试）。
6. 部署未执行：本批属开发态改动（test/ 不入库），部署目录同步与 update.md/TODO.md 变更日志由 lead 在提交批次统一处理（不在本工位写域）。
