# F5 最小修复：Markdown 列表区终止判据（P1-1）+ M79 假锚恢复（P2-1）

> 工位：F5（三层结构修复层）；任务板 task-28；日期 2026-12-07。
> 写域：`lib/workflow-plan.mjs`、`test/test-plan-gate.mjs`（只追加 §13）、
> `test/test-command-dispatch.mjs`（追加 §9）、`reports/fix-f5-list-terminator.md`。
> 纪律：中文、无 emoji；fail-closed 优先（宁可少认节点，绝不臆造）；断言只增不减；
> 不改既有判据语义。

---

## 一、结论

1. **P1-1 已修（列表区终止判据，fail-closed 恢复）。** 主循环新增四类终止信号：空行、
   非列表项的散文行（含「写入范围：」「验收标准：」章节标题）、旧写法「阶段N：」行、
   列表项缩进回退到阶段行同级或更浅。列表区结束后，后续缩进更深的 bullet 一律按散文跳过
   ——**不进 nodes、不建边、不继承阶段级依赖**。
   **实测对比：同一份完整计划书（结构段 + 写入范围 / 验收标准 / 风险章节）修复前
   `nodes=8 / edges=12` → 修复后 `nodes=3 / edges=2`**，且修复后的 nodes / edges /
   parseWarnings / 树与「仅结构段、无后续 bullet 章节」的基线**逐项相等、树逐字相同**。
2. **P2-1 已修（M79 假锚恢复）。** 把 `names: declaredDeps })` 恢复为
   `pendingDeps.push({ lineNo, ids: clauseIds.slice(), names: declaredDeps })` 的**代码行**
   （先 push、再补 `stageAll` 字段），锚表**一字未改**。
   **`node test/test-mutation.mjs --only=M79` 实测抓取率 1/1（退出码 0）**，抓到
   test-integration / test-plan-gate / test-command-dispatch 三套件共 21 条断言。
   `--check-anchors` 87/87。
3. **测试网有效（新断言不是自证循环）。** 对修复施加反向变异（撤销三处终止判据，
   还原 F4 状态）：test-plan-gate 320→307 通过 / **13 条红**（§13a 系列 9 条 + §13b.1 /
   §13c.1 / §13d.1 / §13d.2 / §13e.1），test-command-dispatch 85→78 通过 / **7 条红**
   （§9.1-§9.6、§9.8）。三处判据各自的单点变异也分别红：空行→§13b.1、散文/旧写法行→
   §13c.1+§13d.1+§13d.2、缩进回退→§13e.1。
4. **零回归。** 既有断言一条未改、一条未删；test-plan-gate 291→320（+29，本工位交付时）、
   test-command-dispatch 73→85（+12），其余套件数字逐位不变（integration 464/0、
   test.mjs 1752/0、tier-command 93/0、badge-client 505/0）。
   说明：13:00 复核时另一并发工位（F6b）已在同一 test-plan-gate.mjs 追加 §14（+27），
   该文件当前实跑 **347/0**（§13 全部在内、全绿）；本工位的断言增量口径仍是 +29。
5. **未做（写域外，交 lead）：** 未改 `test/test-mutation.mjs`。建议 lead 评估在
   `--check-anchors` 增加「find 串整体落在注释行 → 报错」的护栏（本次 P2-1 就是被该盲区
   放过的）；本工位已在 test-plan-gate §13g.4 用测试侧断言补了同类护栏（成本更低，
   且不需要改锚表）。

---

## 二、证据

### 2.1 P1-1 修复前后实测对比（核心交付）

输入（完整计划书，符合种子行「明确拆分（每路任务/写入范围）与验收标准」要求）：

```
计划：F5 最小修复（三验收块）。

计划结构：
- 阶段1（并发）
  - 工位A(deepseek-flash·effort=max)
  - 工位B(qwen4-max·effort=high)
- 阶段2（独立复核，依赖 阶段1 全部）
  - 终审工位(glm-5.3·effort=max)

写入范围：
  - 工位A：lib/workflow-plan.mjs
  - 工位B：test/test-plan-gate.mjs

验收标准：
  - 两套件全绿
  - 锚 87/87

风险：
  - 宿主时序
```

**修复前（F4 状态；用系统临时目录副本 + 反向变异还原三处终止判据后实测）：**

```
nodes=8 / edges=12 / parseWarnings=0
ids   = ["A","B","终审工位","A：lib/workflow-plan.mjs","B：test/test-plan-gate.mjs","两套件全绿","锚","宿主时序"]
stages= [1,1,2,2,2,2,2,2]
deps  = [["A",[]],["B",[]],["终审工位",["A","B"]],["A：lib/workflow-plan.mjs",["A","B"]],
         ["B：test/test-plan-gate.mjs",["A","B"]],["两套件全绿",["A","B"]],["锚",["A","B"]],["宿主时序",["A","B"]]]
edges = [{"from":"A","to":"终审工位"},{"from":"B","to":"终审工位"},
         {"from":"A","to":"A：lib/workflow-plan.mjs"},{"from":"B","to":"A：lib/workflow-plan.mjs"},
         {"from":"A","to":"B：test/test-plan-gate.mjs"},{"from":"B","to":"B：test/test-plan-gate.mjs"},
         {"from":"A","to":"两套件全绿"},{"from":"B","to":"两套件全绿"},
         {"from":"A","to":"锚"},{"from":"B","to":"锚"},
         {"from":"A","to":"宿主时序"},{"from":"B","to":"宿主时序"}]
warns = []
tree:
├─ 阶段1 · 2 个工位
│    ├─ 工位A（deepseek-flash · effort=max）
│    └─ 工位B（qwen4-max · effort=high）
└─ 阶段2 · 6 个工位
     ├─ 终审工位（glm-5.3 · effort=max）  依赖 A、B
     ├─ 工位A：lib/workflow-plan.mjs（未指定 · 模型默认）  依赖 A、B
     ├─ 工位B：test/test-plan-gate.mjs（未指定 · 模型默认）  依赖 A、B
     ├─ 两套件全绿（未指定 · 模型默认）  依赖 A、B
     ├─ 锚（未指定 · 模型默认）  依赖 A、B
     └─ 宿主时序（未指定 · 模型默认）  依赖 A、B
```

（与 A2 审计报告的 `nodes=8 / edges=12` 及「凭空 5 个假工位、全部继承 deps=[A,B]」逐项吻合。）

**修复后（真实解析器）：**

```
nodes=3 / edges=2 / parseWarnings=0
ids   = ["A","B","终审工位"]
stages= [1,1,2]
deps  = [["A",[]],["B",[]],["终审工位",["A","B"]]]
edges = [{"from":"A","to":"终审工位"},{"from":"B","to":"终审工位"}]
warns = []
tree:
├─ 阶段1 · 2 个工位
│    ├─ 工位A（deepseek-flash · effort=max）
│    └─ 工位B（qwen4-max · effort=high）
└─ 阶段2 · 1 个工位
     └─ 终审工位（glm-5.3 · effort=max）  依赖 A、B
```

**逐项相等判定（修复后 vs 「仅结构段」基线）：**

```
nodes 相等 = true
edges 相等 = true
warns 相等 = true
tree  相等 = true
```

### 2.2 四类终止判据逐条实测（每类都带「撤销即红」对照）

| 判据 | 用例 | 修复后 | 撤销该判据后 |
|---|---|---|---|
| a) 空行 | `- 阶段1` / `  - 工位A` / 空行 / `  - 工位B：lib/b.mjs` | nodes=[A] | nodes=[A, B：lib/b.mjs]（§13b.1 红） |
| b) 散文行 | 同上，空行换成「写入范围：」 | nodes=[A] | nodes=[A, B：lib/b.mjs]（§13c.1 红） |
| c) 旧写法行 | `阶段2：工位D(强)` 插在列表中间 | nodes=[A, D]（旧写法行本身仍解析） | 多出 `B：lib/b.mjs`（§13d.1/§13d.2 红） |
| d) 缩进回退 | `- 工位Z(强)`（与阶段行同级）后接 `  - 工位B：lib/b.mjs` | nodes=[A] | nodes=[A, B：lib/b.mjs]（§13e.1 红） |
| 对照（合法） | 同级**阶段行** `- 阶段2（复核）` | nodes=[A, B]（开启新阶段，不终止） | 仍绿（§13e.2 零回归） |

### 2.3 测试网有效性（反向变异实测）

撤销全部三处终止判据（= F4 状态）后：

```
test-plan-gate：=== 结果: 307 通过, 13 失败 ===
  ✗ §13a.1 §13a.2 §13a.3 §13a.4 §13a.5 §13a.7 §13a.8 §13a.9
  ✗ §13b.1 §13c.1 §13d.1 §13d.2 §13e.1

test-command-dispatch：=== 结果: 78 通过, 7 失败 ===
  ✗ §9.1 §9.2 §9.3 §9.4 §9.5 §9.6 §9.8
```

单点变异分别验证（每处判据单独撤销）：

| 撤销的判据 | test-plan-gate 结果 | 红点 |
|---|---|---|
| 空行终止 | 319 通过 / 1 失败 | §13b.1 |
| 散文行 + 旧写法行终止 | 317 通过 / 3 失败 | §13c.1、§13d.1、§13d.2 |
| 缩进回退终止 | 319 通过 / 1 失败 | §13e.1 |

### 2.4 P2-1 M79 假锚恢复

修复前（A2 实测基线）：

```
lib/workflow-plan.mjs:406   // （M79 变异锚的 find 串 `names: declaredDeps })` 必须逐字保留在源码里）。
lib/workflow-plan.mjs:407   const pendingEntry = { lineNo, ids: clauseIds.slice(), names: declaredDeps }
→ --check-anchors 87/87（只校验 find 恰 1 次 + 替换后内容变化，不看落点）
→ --only=M79 抓取率 0/1（变异打在注释上，行为零变化）
```

修复后：

```
lib/workflow-plan.mjs:432   pendingDeps.push({ lineNo, ids: clauseIds.slice(), names: declaredDeps })
→ find 串在代码行恰命中 1 次（全文件唯一）
→ node test/test-mutation.mjs --only=M79 → 抓取率 1/1，退出码 0
→ 抓到 test/test-integration.mjs / test/test-plan-gate.mjs / test/test-command-dispatch.mjs，
   共 21 条断言（§26.23a、§8a.8、§8a.10、§8a.11、§10a.2、§10a.3、§10b.1、§10d.4、
   §10e.2、§10e.3、§11a.6、§11e.3、§11e.4、§6.7b、§6.8 …）
```

改动形态（先 push、再补字段，保持锚串落在代码行且全文件仅一处）：

```js
pendingDeps.push({ lineNo, ids: clauseIds.slice(), names: declaredDeps })
pendingDeps[pendingDeps.length - 1].stageAll = declaredStageAll
```

行为等价性：修复前后 `pendingDeps` 条目形状相同（同一次循环内 push 后立刻补 `stageAll`，
无中间观察点），第二遍落边逻辑零改动。

### 2.5 验收数字（本工位实跑）

| 套件 / 检查 | 基线 | 本工位实跑 | 结论 |
|---|---|---|---|
| `node test/test-plan-gate.mjs` | 291 / 0 | **320 通过 / 0 失败**（本工位交付时）；合并并发工位 §14 后 13:00 复核 **347 / 0** | +29（§13 共 29 条） |
| `node test/test-command-dispatch.mjs` | 73 / 0 | **85 通过 / 0 失败** | +12（§9 共 12 条） |
| `node test/test-integration.mjs` | 464 / 0 | **464 通过 / 0 失败** | 零漂移 |
| `node test/test.mjs` | 1752 / 0 | **1752 通过 / 0 失败** | 零漂移 |
| `node test/test-tier-command.mjs` | 93 / 0 | 93 通过 / 0 失败 | 零漂移（抽检） |
| `node test/test-badge-client.mjs` | 505 / 0 | 505 通过 / 0 失败 | 零漂移（抽检） |
| `node test/test-contract.mjs` | 34 / 0 | 34 通过 / 0 失败 | 零漂移（抽检） |
| `node test/test-functional.mjs` | 21 / 0 | 21 通过 / 0 失败 | 零漂移（抽检） |
| `node test/test-tier-config.mjs` | 45 / 0 | 45 通过 / 0 失败 | 零漂移（抽检） |
| `node --check`（3 个改动文件） | — | 全部通过 | — |
| `node test/test-mutation.mjs --check-anchors` | 87/87 | **87/87** | 锚表未动 |
| `node test/test-mutation.mjs --only=M79` | **0/1** | **1/1（退出码 0）** | P2-1 修复 |
| 全量变异闸 `node test/test-mutation.mjs` | 87/87（名义，含 1 假锚） | **87/87 实际抓到**（两轮；退出码 2 系并发工位改动触发污染自检） | 见 2.6 |

复核时点说明：上表「本工位实跑」为 12:00-13:05 之间的实测；13:00 后的复跑已包含另一个并发工位
（F6b）对 `lib/plan-gate.mjs` / `test/test-plan-gate.mjs` 的改动（其 §14 区块），四套件仍全绿、
锚 87/87、M79 1/1——说明本工位改动与并发工位改动兼容。

### 2.6 全量变异闸（87 锚）

本工位先后跑了两轮全量 `node test/test-mutation.mjs`（各约 45 分钟，后台 job）：

```
第一轮（12:07 起）：抓取率：87/87；退出码 2（插件目录被污染：test/test-plan-gate.mjs 在运行中变化）
第二轮（12:20 起）：抓取率：87/87；退出码 2（插件目录被污染：lib/plan-gate.mjs, test/test-plan-gate.mjs 在运行中变化）
```

两轮的**抓取率都是 87/87、0 个「未抓到」、0 个「未生效」**；退出码 2 全部来自污染自检，
原因是**另一个并发工位（F6b，授权通胀 G2 修复）在同一时段改动了 `lib/plan-gate.mjs` 与
`test/test-plan-gate.mjs`**（文件 mtime 12:49-12:50，期间新增了 `reports/fix-f6b-auth-inflation.md`
与 test-plan-gate 的 §14 区块），不是被测实现的缺陷，也不是本工位改动引起
（本工位在闸启动前即停止改文件；第一轮污染确系第二轮开始前追加 §13b.3 所致，属自因，
已在报告中如实记录）。

**结论：87 个锚全部有效（含修复后的 M79），0 假锚、0 漏抓。** 若要取「退出码 0」的干净证据，
需在**仓库无并发写入的时间窗**或仓库快照副本上复跑（约 45 分钟），建议由 lead 在收尾提交前
统一跑一次（见第五节第 4 条）。

---

## 三、文件

### 3.1 只读清单（本工位已读，未改一字）

`reports/audit-verify-code.md`（A2 审计，P1-1 / P2-1 定义与实测基线）、
`reports/fix-f4-md-tree.md`（F4 报告体例）、
`test/test-mutation.mjs`（M79 锚定义与 `--check-anchors` / `--only` 语义，只读）、
`lib/tools.mjs`（`formatPlanWorkflowTree` / `PLAN_STRUCTURE_CONTRACT`，只读）、
`lib/dispatch-command.mjs`（回执树装配点，只读）、`lib/plan-gate.mjs`（批准 workflow 字段，只读）。

### 3.2 写入清单

| 文件 | 改动 |
|---|---|
| `lib/workflow-plan.mjs` | ① 文件头 JSDoc 追加 F5 列表区终止判据说明；② 主循环新增四类终止信号（空行 / 散文行 / 旧写法行 / 缩进回退），列表区外 bullet 不产节点；③ M79 锚串恢复为代码行形态（`pendingDeps.push({ … names: declaredDeps })` + 补 `stageAll`） |
| `test/test-plan-gate.mjs` | **只追加 §13**（29 条断言：a 10 条 / b 3 条 / c 2 条 / d 2 条 / e 2 条 / f 5 条 / g 5 条）；§1-§12 一字未动 |
| `test/test-command-dispatch.mjs` | **追加 §9**（12 条断言：完整计划书批准 workflow 3/2、回执树逐字、假工位文案零出现、与「仅结构段」回执逐字相同、只读不焚）；§1-§8 一字未动 |
| `reports/fix-f5-list-terminator.md` | 本报告（新建） |

未改：`lib/tools.mjs`、`lib/plan-gate.mjs`、`lib/dispatch-command.mjs`、`lib/inject.mjs`、
`lib/notice.mjs`、`client.js`、`test/test-mutation.mjs`（锚表未动）、其余 test 文件。

### 3.3 变异锚候选（交 lead 并入锚表；本工位写域外，未入组）

三处终止判据各一个候选，find 串均已核验「全文件恰命中 1 次」：

| 候选 | 变异语义 | find（逐字，含缩进） | replace | 预期红点 |
|---|---|---|---|---|
| F5-A | 撤销空行终止（还原 F4 的「空行不重置阶段」） | `      // 【F5 列表区终止判据 a】空行：结束列表区（其后缩进更深的 bullet 一律按散文跳过）。\n      if (line === '') {\n        listStage = null\n        continue\n      }` | `      if (line === '') continue` | §13b.1（实测 319/1） |
| F5-B | 撤销散文行 / 旧写法行终止 | `      listStage = null\n      if (line.match(STAGE_LINE_PREFIX) === null) continue // 非「阶段N：」行：不是节点行，跳过不计警告` | `      if (line.match(STAGE_LINE_PREFIX) === null) continue // 非「阶段N：」行：不是节点行，跳过不计警告` | §13c.1、§13d.1、§13d.2（实测 317/3） |
| F5-C | 撤销缩进回退终止 | `        // 【F5 列表区终止判据 d】缩进回退到阶段行同级或更浅：列表节点区结束，\n        // 该列表项及其后（未重新开启阶段前的）列表项都按散文静默跳过。\n        listStage = null\n        continue` | `        continue` | §13e.1（实测 319/1） |

说明：F5-A / F5-B / F5-C 三者同时施加（= 完整还原 F4 状态）→ plan-gate 307/13、
dispatch 78/7，见 2.3。

---

## 四、决策

1. **终止判据取「保守终止」而非「工位项形态白名单」。** A2 给了两个候选（空行终止 vs 形态
   白名单「必须以工位开头或含括号模型档」）。选前者的理由：
   - fail-closed 方向一致且更强——终止判据只减少节点来源，白名单则是「按形态猜哪些是真工位」，
     两者并用还会引入「章节里的 bullet 恰好长得像工位」这一残留假节点通道；
   - 白名单会误伤合法工位名（用户可写任意工位名，「终审工位」「宿主时序」都可能合法）；
   - 终止判据不改变任何既有判据语义（A2 明确要求「不改既有判据语义」）。
   代价（已知且接受）：**列表区「到空行或非列表行为止」**——若模型在结构段内插入空行再继续写
   工位项，后续工位项会被当成散文丢弃。这是「宁可少认节点，绝不臆造」的直接体现；契约句骨架
   （§12c.6 / §13f.4 钉死）本身不带空行，正常写法零影响。
2. **旧写法「阶段N：」行终止列表区，但该行本身仍按旧写法解析。** 理由：列表区与旧写法段落
   是两种写法，跨写法续接没有语义依据（旧写法行之后的缩进 bullet 更可能是散文）；
   而该行自身是明确的节点声明，丢弃它才是「少认真节点」。§13d.1 同时钉住这两面。
3. **M79 用「先 push 再补字段」恢复锚串，不改锚表。** 理由：任务书写域明确排除
   `test/test-mutation.mjs`；且改锚串会改变锚的语义覆盖面（`ids: clauseIds.slice(), names: … }`
   更长、更脆）。行为等价性见 2.4。
4. **§13g 不真跑 `--only=M79` 子进程（默认），改为读锚表 + 落点断言 + 临时副本行为退化断言。**
   理由：真跑一次约 37 秒，而本套件在 test-mutation 的临时副本里会被跑 170+ 次，会让全量变异闸
   从约 40 分钟膨胀到 2 小时以上（长任务纪律与套件预算都不允许）。替代方案的三条断言严格强于
   「退出码 0」：① find 恰 1 次；② 命中行是**代码行**（正是 `--check-anchors` 的盲区，也是
   P2-1 的直接护栏）；③ 在临时副本施加同一变异后行为真的退化（锚是活的）。真跑入口保留为
   `F5_M79_REAL=1`（交付证据里的真实 1/1 结果见 2.4）。
5. **`--check-anchors` 的「注释落点」盲区不在本工位修。** 写域外（`test/test-mutation.mjs`）。
   本工位用测试侧断言（§13g.4）补了同类护栏，成本更低；建议 lead 评估是否把该护栏提升到
   `--check-anchors` 本身（一次改动，覆盖全部 87 锚）。
6. **不改契约句、不改树渲染、不改回执装配。** P1-1 的修法限定在解析器；契约句骨架本来就
   不带后续章节（§12c.6 骨架解析 2 节点 2 边零警告），无需调整。

---

## 五、未解决问题

1. **列表区「到空行止」的已知取舍**：若模型在「计划结构」段内插入空行后继续写工位项，
   空行之后的工位项会被当成散文丢弃（fail-closed 方向：少认节点，不臆造）。
   是否需要「结构段内允许空行、直到出现非 bullet 章节标题才终止」的更细判据，属产品口径
   决策（会更宽松，但引入「空行后的散文 bullet 又被吞」的回归风险），交 lead 定夺。
   实测边界（供裁决）：空行分隔的**阶段行**仍各自开启阶段（`§13b.3` 钉死，
   `- 阶段1…\n  - 工位A\n\n- 阶段2…\n  - 工位B` → nodes=[A, B] 零回归）；只有
   「阶段行之后、被空行隔开的工位项」会丢。
1b. **残留假节点通道（任务书四类判据之外）**：若后续章节标题本身写成**比阶段行更深的 bullet**
   （如 `  - 写入范围：` 后接 `    - lib/a.mjs`），仍会被当作工位项吞下（实测 nodes=3：
   `["A","写入范围：","lib/a.mjs"]`）。任务书的四类终止判据覆盖不到这一形态；修法是加
   「工位项形态白名单」（必须以「工位」开头或含括号模型档），但会误伤合法工位名
   （「终审工位」「宿主时序」这类名字）且属「按形态猜」，本工位按最小修复范围未做，
   记录为残留通道交 lead 裁决（A2 报告建议 ② 即此方案，本次未采纳，理由见第四节决策 1）。
2. **P3 项未处理**（A2 报告 2.8 节的 P3-1 ~ P3-9，如中文数字阶段行「- 阶段二」静默丢弃子项、
   `依赖 阶段N 全部` 自指产生互指边、重复边不去重等）。本工位按「最小修复」范围只做 P1-1 / P2-1，
   这些仍在，建议入 TODO。
3. **G1/G2 并发授权链缺口未处理**（A2 报告 2.7 节，非本批引入）：F4 契约句改成 Markdown 列表后
   计划正文天然不含「N 路」字样，导致「批准计划 → 解锁并发」链路对最推荐写法整体失效（G1，P1）；
   `阶段2 并发` 被读成 2 路并真的解锁（G2，P2）。均在本工位写域外（`lib/plan-gate.mjs` 的
   `inferLanesFromPlan` / `lib/tools.mjs` 的契约句），需 lead 另开工位。
4. **全量变异闸拿到 87/87 抓取率，但未拿到「退出码 0」**：两轮全量跑都是抓取率 87/87、
   退出码 2（污染自检），污染源是并发工位 F6b 在同一时段改 `lib/plan-gate.mjs` 与
   `test/test-plan-gate.mjs`（详见 2.6）。建议 lead 在仓库无并发写入的时间窗或快照副本上
   复跑一次，取「抓取率 87/87 + 退出码 0」的干净证据。
5. **`--check-anchors` 的注释落点盲区**（P2-1 的根因）未在机制层修复，仅由本工位测试侧断言
   （§13g.4）兜住 M79 这一个锚。其余 86 个锚是否存在同类「注释落点」问题，本工位未逐个复扫
   （A2 已用自写脚本扫过：86 个有效、仅 M79 落在注释）。若未来新增锚，该盲区仍可能复现。
6. **宿主计划卡渲染未实测**：本工位只证明「文本能被解析、回执树同形、假工位零出现」；
   Markdown 嵌套列表在宿主计划卡里是否真的渲染成树，需 GUI 实测（同 F4 报告 5.3）。
7. **`test/` 与 `scripts/` 在 `.gitignore`**：本工位的测试改动无法用 `git diff` 逐字复核，
   交付证据为「套件数字增量（+29 / +12）+ §13/§9 源码全文 + 反向变异实测」。
