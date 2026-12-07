# F4 计划结构改 Markdown 嵌套列表（树进计划书本体）+ 括号只写模型档纪律

批次：F4（三层结构修复层）｜工位：fix-f4-md-tree｜任务：task-27｜日期：2026-12-07
仓库：D:/桌面/github上传/dsh-subagent-dispatch-control
路由：provider=magpie / model=auto/deepseek-flash / reasoning_effort=max（三件套显式同传）

## 一、结论

1. **两条用户裁决都已落地**：
   - 树形模型所属结构进**计划书本体**：`PLAN_STRUCTURE_CONTRACT` 改为引导 Markdown 嵌套列表，
     模型照契约句写的计划正文在计划卡里由宿主原生渲染成一棵树（批准前可见），
     `parsePlanWorkflow` 直接吃同一份文本（人读 + 机读同形，无宽度对齐问题）；
   - 括号只写模型档：契约句新增纪律句「括号内只写模型档（provider/model·effort=xx），不写其它说明」，
     并在测试里钉死（删该句 → 两条断言必红）。
2. **解析扩展零回归**：`lib/workflow-plan.mjs` 新增 Markdown 嵌套列表识别（`- 阶段N（标签）` 开阶段、
   缩进更深的 `- 工位(模型档)` 为节点），列表子项**翻译为「阶段N：…」节点块后交给既有子句 / 依赖 /
   括号三段式判据**——绝不第二套解析。旧写法（换行「阶段N：工位(档)」、单行空格分隔、顿号 /
   半角逗号多目标、括号三段式归位）全部零回归。
3. **`依赖 阶段N 全部` 展开**：阶段行标签或工位行行尾都可写；全表收齐后展开为该阶段全部节点 id
   建边；该阶段无节点（或阶段号不存在）→ 进 `parseWarnings`，绝不臆造边。
4. **同一语义两种写法等价**：§12a.10 深比较 nodes/edges/parseWarnings 逐项相等，§12a.11 渲染出的树逐字相同。
5. **fail-closed 未松动**：解析不到「计划结构：」段仍返回 null；列表阶段行无法解析 / 无工位项 /
   子项无法解析 / 未知阶段「全部」/ 未知依赖名 一律进 `parseWarnings`。
6. **验收全绿**：test-plan-gate 291/0（原 261 + §12 三十条）、test-command-dispatch 73/0（原 66 + §8 七条）、
   test-integration 464/0、test.mjs 1752/0、`node --check` 四文件通过、`--check-anchors` **87/87**。

## 二、证据

### 2.1 验收数字（本工位终态实测）

| 套件 | 命令 | 结果 |
| --- | --- | --- |
| 计划闸 | `node test/test-plan-gate.mjs` | **291 通过, 0 失败**（F4 前 261；§12 追加 30 条） |
| /dispatch 命令 | `node test/test-command-dispatch.mjs` | **73 通过, 0 失败**（F4 前 66；§8 追加 7 条） |
| 集成 | `node test/test-integration.mjs` | **464 通过, 0 失败** |
| 主自测 | `node test/test.mjs` | **1752 通过, 0 失败** |
| 语法 | `node --check` ×（lib/workflow-plan.mjs、lib/tools.mjs、test/test-plan-gate.mjs、test/test-command-dispatch.mjs） | 四文件通过 |
| 变异锚 | `node test/test-mutation.mjs --check-anchors` | **锚点校验：87/87 通过**（未改锚表） |

说明：§5g.1e2 因契约句改口径同步了断言的语义片段（断言条数不变，只改期望片段：旧
「阶段：工位（模型档）→ 工位（模型档）」→ 新「Markdown 嵌套列表」+ 骨架 + 括号纪律句），
属任务书允许的「§5g golden 同步」；其余 §1-§11 断言一字未动（§12 只追加）。

### 2.2 Markdown 列表写法的解析结果（原样贴出）

输入计划原文（§12a / §8 用例，逐字）：

```
计划：并发 2 路执行。
计划结构：
- 阶段1（并发）
  - 工位A(deepseek-flash·effort=max)
  - 工位B(qwen4-max·effort=high)
- 阶段2（独立复核，依赖 阶段1 全部）
  - 终审工位(glm-5.3·effort=max)
```

`parsePlanWorkflow` 输出（`JSON.stringify(..., null, 2)` 原样）：

```json
{
  "nodes": [
    {
      "id": "A",
      "stage": 1,
      "worker": "工位A",
      "modelTier": "deepseek-flash",
      "deps": [],
      "effort": "max"
    },
    {
      "id": "B",
      "stage": 1,
      "worker": "工位B",
      "modelTier": "qwen4-max",
      "deps": [],
      "effort": "high"
    },
    {
      "id": "终审工位",
      "stage": 2,
      "worker": "终审工位",
      "modelTier": "glm-5.3",
      "deps": [
        "A",
        "B"
      ],
      "effort": "max"
    }
  ],
  "edges": [
    {
      "from": "A",
      "to": "终审工位"
    },
    {
      "from": "B",
      "to": "终审工位"
    }
  ],
  "parseWarnings": []
}
```

要点：阶段行「依赖 阶段1 全部」展开为阶段1 全部节点 `[A, B]`，两条边落到「终审工位」；
`deepseek-flash·effort=max` 按 N15 裁决归位（modelTier=deepseek-flash、effort=max，裸写无
provider 段时不臆造 provider）；零警告。

### 2.3 树输出（`formatPlanWorkflowTree` 原样，回执同款）

```
├─ 阶段1 · 2 个工位
│    ├─ 工位A（deepseek-flash · effort=max）
│    └─ 工位B（qwen4-max · effort=high）
└─ 阶段2 · 1 个工位
     └─ 终审工位（glm-5.3 · effort=max）  依赖 A、B
```

同一语义的旧行内写法（`阶段1：工位A(...)；工位B(...)` / `阶段2：终审工位(...) 依赖 A、B`）
解析出的 workflow 与上表**逐项深比较相等**，树输出**逐字相同**（§12a.10 / §12a.11）。

### 2.4 契约句（`PLAN_STRUCTURE_CONTRACT` 终稿，213 码点）

```
计划正文含多工位时，建议附「计划结构」段并用 Markdown 嵌套列表写（骨架：- 阶段1（标签）／缩进两格 - 工位A(provider/model·effort=xx) 依赖 A、B／- 阶段2（标签，依赖 阶段1 全部）／缩进两格 - 工位B(provider/model·effort=xx)）。括号内只写模型档（provider/model·effort=xx），不写其它说明；批准后回执将展示阶段-工位-依赖树。
```

预算核对（码点实测，已写进常量 JSDoc 与 `planSeedLineOf` 注释）：
`PLAN_EXECUTOR_CONTRACT` 121 + 本句 213 = **334**；种子固定段基线（rec=8、无依据、不开
claimDiscipline）40 + 334 = **374 码点**，远低于 `PLAN_SEED_MAX_CHARS=2000`（余量 1626）。
真实任务长度 < 1626 码点时两契约句完整在场（实测 budget 任务 1626 码点 → 种子行 2006 码点且两句都在）；
§5g.7/.8 的 2000 码点边界重算后仍绿（截点仍落在结尾句内部，契约句整体在截点之后被截）。

### 2.5 解析器实现要点（`lib/workflow-plan.mjs`）

- 列表识别用**保留行首缩进**的原文匹配 `MD_LIST_ITEM`（旧「阶段N：」判据仍用 trim 后的行，零回归）；
  制表符按 4 空格宽比较（`indentWidthOf`）。
- 阶段行：`MD_STAGE_ITEM` 支持 `- 阶段N` / `- 阶段N（标签）` / `- 阶段N：标签`；标签里的「依赖 …」
  由 `stageLabelDepsOf` 取出，作为**阶段级依赖**对阶段内每个工位生效。
- 子项：缩进比阶段行更深 → 原文（去掉项目符号后）作为「阶段N：…」块交给既有子句判据
  （`；` 子句、「→」链、「依赖 X、Y」、括号三段式全部复用）。
- 依赖正文统一走 `parseDepsTextOf`：先把「阶段N 全部」抽出为 `stageAll` 占位，其余按顿号 /
  半角逗号 / 分号 / 空白分隔；第二遍在全表收齐后按 `stage` 分组展开（`stageIdsOf`）。
- 列表区域结束（同级或更浅的非阶段项）→ 静默跳过（散文不惩罚）；`阶段0` / 残行 / 空阶段
  → `parseWarnings`。
- 保留源码里的 `names: declaredDeps })` 记账形态（M79 锚的 find 串），`stageAll` 用追加字段挂载。

## 三、文件

只读清单（核对/参照，未改）：`lib/plan-gate.mjs`、`lib/dispatch-command.mjs`、`lib/notice.mjs`、
`lib/inject.mjs`、`client.js`、`test/test-integration.mjs`、`test/test-mutation.mjs`、`docs/PACKAGE-README.md`、
`reports/fix-f3-parser-wire.md`、`test/test-plan-gate.mjs` §5g/§8/§10/§11（仅同步 §5g.1e2 一处期望片段）。

写入清单：

| 文件 | 改动 | 位置 |
| --- | --- | --- |
| `lib/workflow-plan.mjs` | 头注释补 F4 列表写法约定；新增 `MD_LIST_ITEM` / `MD_STAGE_ITEM` / `MD_STAGE_LIKE` 常量与 `indentWidthOf` / `stageLabelDepsOf` / `parseDepsTextOf` 三个纯函数；解析主循环接入列表阶段行/子项（子项翻译为「阶段N：」块）；列表阶段行阶段级依赖记账；第二遍依赖落边支持 `阶段N 全部` 展开（不可判定 → parseWarnings） | 常量区、`parsePlanWorkflow` 内 |
| `lib/tools.mjs` | 仅 `PLAN_STRUCTURE_CONTRACT` 常量及其 JSDoc（新文案 + 213 码点预算核对 + 两条用户裁决说明），以及 `planSeedLineOf` JSDoc 里的预算数字（231 → 374、70 → 213 的说明）；check 段 / 树函数 / 其它常量一字未动 | `:411-439`、`:451-470` |
| `test/test-plan-gate.mjs` | §5g.1e2 期望片段同步（列表口径 + 括号纪律句）；§5g 预算注释重算；**只追加 §12**（12a 列表解析 11 条 / 12b 旧写法零回归 4 条 / 12c 契约句 6 条 / 12d 非三段式括号诚实 4 条 / 12e warnings 5 条） | `:474-484`、`:503-513`、文件尾 §12 |
| `test/test-command-dispatch.mjs` | **只追加 §8**（列表写法的批准回执树 7 条） | 文件尾 §8 |
| `reports/fix-f4-md-tree.md` | 本报告 | — |

未动：`client.js` / `plan-gate.mjs` / `inject.mjs` / `notice.mjs` / `dispatch-command.mjs` /
`command.mjs` / `test-mutation.mjs`（锚表零改动，`--check-anchors` 87/87）。

## 四、决策

1. **列表子项翻译复用旧判据，而不是写第二套解析**：子项原文（去项目符号）直接拼成
   「阶段N：…」块，进入既有的子句切分 / `→` 链 / 依赖 / 括号三段式流水线。代价是列表子项里
   若写 `；` 或 `→` 仍按旧语义（同一行多工位），收益是「同一语义两种写法等价」可被测试直接钉住
   （§12a.10/§12a.11），且旧写法零回归有结构性保证而非仅靠测试。
2. **「依赖 阶段N 全部」的展开点放在第二遍**：与既有前向引用同一时机（全表收齐后），
   因此阶段行写在前、被依赖阶段在后也能命中；不可判定只记警告不落边（fail-closed）。
   节点行与阶段行两个位置都支持（§12a.9 钉节点行位置）。
3. **阶段行标签的「依赖」按节点行同款判据**（`/依赖\s*(.+)$/`）：标签里出现「依赖」字样即当依赖子句；
   像「依赖注入检查」这种标签会多出一条「依赖 注入检查 不在节点表中」警告——**故意保留**：
   宁可多一条可读警告，也不静默丢弃可能真实的依赖（诚实优先于零噪音）。
4. **契约句长度从 70 → 213 码点**：给可照抄骨架 + 括号纪律句必然变长；374 码点固定段仍远低于 2000，
   极端超长任务下契约句先被截去的旧语义不变（§5g.7/.8 重算后仍绿）。
5. **§5g.1e2 只同步期望片段、不加断言**：任务书允许「§5g golden 若断言契约句需同步一个词」；
   实际同步的是「格式引导片段」（旧行内表写法 → 列表骨架 + 括号纪律句），断言条数不变。
6. **M79 锚不改**：把 `stageAll` 作为追加字段挂到记账对象上，使锚串 `names: declaredDeps })`
   逐字保留在源码中（87/87 无需动锚表）。

### 4.1 变异锚候选（本工位实测红点，已入组建议）

| 候选 | 变异（find → replace 语义） | 实测红点 |
| --- | --- | --- |
| **F4-A 删列表解析分支** | `const itemMatch = rawLine.replace(/[ \t]+$/, '').match(MD_LIST_ITEM)` → `const itemMatch = null` | plan-gate 284/7：**§12a.1、§12a.2、§12a.3、§12a.4、§12a.5、§12a.6、§12a.8**；dispatch 70/3：**§8.1、§8.3、§8.4** |
| **F4-B 删「依赖 阶段N 全部」展开** | `expandedNames.push(...stageIds)` → 注释行 | plan-gate 284/7：**§12a.5、§12a.6、§12a.8、§12a.9、§12a.10、§12a.11、§12c.6**；dispatch 70/3：**§8.1、§8.3、§8.4** |
| **F4-C 删契约句纪律句** | `括号内只写模型档（provider/model·effort=xx），不写其它说明；` → 空串（`lib/tools.mjs`） | plan-gate 289/2：**§5g.1e2、§12c.1** |

（三个候选均按「find 串命中恰 1 次」验证后临时变异、跑完立即还原；还原后 291/0、73/0、87/87 复验通过。
本工位不写 `test-mutation.mjs`，入组由 lead 决定。）

## 五、未解决问题

1. **列表嵌套只支持一层**（阶段行 + 其下工位项）：更深层级（工位下再挂子任务）不在本次范围，
   会按「缩进更深即工位项」处理成工位行——若后续要三层树，需在契约句与解析器同时扩展。
2. **阶段行标签里的「依赖」判据偏宽**（见决策 3）：「依赖注入检查」这类标签会产生一条无害警告；
   如后续噪声不可接受，可加「依赖」后必须紧跟工位名形态的白名单，但会牺牲诚实性，建议先观察。
3. **计划卡渲染未在本机实测**：宿主把计划正文渲染成 Markdown 列表树是宿主行为，本工位只保证
   「模型按契约句写出的列表文本能被解析器吃下、且回执树同形」（§12c.6 钉骨架可解析）；
   计划卡里的实际渲染效果需在真实 GUI 提交一次计划确认。
4. **文档侧未同步**：`docs/PACKAGE-README.md` 的「种子行五段」小节只列了执行者契约句、未列计划结构
   契约句（既有漂移，非本工位写域）；F4 改列表口径后该处仍缺一句，建议文档批次补齐。
5. **`update.md` / `TODO.md` 未追加本批次条目**：属变更日志批次动作（scripts/pre-commit.mjs 机检），
   由 lead 合并时统一补。
