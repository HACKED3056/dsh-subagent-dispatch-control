# reports/audit-verify-code.md — A2 代码回归审计（F2/F3/F4 是否引入新 bug）

- 工位：audit-verify-code（task-25，三层结构审计层 A2）
- 日期：2026-12-07
- 仓库：`D:/桌面/github上传/dsh-subagent-dispatch-control`（bash：`/d/桌面/github上传/dsh-subagent-dispatch-control`）
- 写域：仅本文件。`lib/`、`test/`、`client.js`、`docs/`、其它 `reports/` 全部只读；未做任何修复、未改锚表、未部署。
- 纪律：只读；不采信工位自述；中文、无 emoji；每条结论带实测命令或源码行号。

---

## 一、结论

1. **基线与 lead 表逐位一致，全部套件 exit 0，无任何数字下降**：integration 464/0、plan-gate 291/0、command-dispatch 73/0、tier-command 93/0、badge-client 505/0、test.mjs 1752/0；另抽 6 个其余套件（contract 34/0、functional 21/0、concurrency-count 87/0、tier-inject 39/0、resume 56/0、tier-card 61/0）全 exit 0。增量算术完全对得上（459+5、232+29+30、60+6+7），证明三批都是**只追加**、没有偷改既有断言。
2. **新引入 bug 判定：2 项**（P1 × 1、P2 × 1），全部由 **F4** 引入，F2 与 F3 **未发现新引入 bug**。
   - **P1-1（F4，用户可见）**：Markdown 列表解析**没有列表区终止判据**——空行、散文行、旧写法「阶段N：」行都不重置当前阶段，导致计划结构段**之后**任何「缩进更深的 bullet 列表」（写入范围 / 验收标准 / 风险等章节，正是种子行强制要求的章节）被吞成工位节点。实测一份符合契约句与种子行要求的完整计划书 → `nodes=8 / edges=12`，树里凭空出现「工位A：lib/workflow-plan.mjs」「两套件全绿」「锚」「宿主时序」等 5 个假工位，且它们全部继承阶段级依赖 `[A, B]`。这直接击穿文件头宣称的「绝不臆造节点」fail-closed 纪律，且假节点**会真的出现在批准回执与 /dispatch 回执的树里**（用户可见）。
   - **P2-1（F4，质量闸）**：F4 重构 `pendingDeps` 记账时，把变异锚 **M79 的 find 串 `names: declaredDeps })` 从代码行搬进了注释行**（`lib/workflow-plan.mjs:406` 注释，真实代码在 `:407`）。`--check-anchors` 仍报 87/87（它只校验「find 恰好 1 次 + 替换后内容变化」），但 `--only=M79` 实测 **0/1 未抓到**——变异打在注释上，行为零变化。即当前「87/87」里实际只有 **86 个有效锚**，M79 已退化为假锚。测试网本身没坏：我在临时副本上对**代码行**施加同一变异，plan-gate 291→275/16、dispatch 73→71/2，红点正是 §8a.8/§8a.10/§8a.11/§10a.2/§10a.3/§10b.1/§10d.4/§10e.2/§10e.3/§11a.6/§11e.3/§11e.4 与 §6.7b/§6.8。
3. **N1-N5 全部确认已修**（逐条实测原文见 2.4）：N1 不再凭空造 effort；N2 用户原文 golden 恢复 nodes=2/edges=1；N3 三行不再自相矛盾（澄清前缀在位）；N4 回执行转义生效、正常输入逐字不变；N5 两处提示同款三件套句、同屏不矛盾。
4. **F4 两条用户裁决均落地**（实测见 2.5）：用户原文 golden 树逐字一致；Markdown 列表写法 nodes=3/edges=2、「依赖 阶段1 全部」展开为 deps=[A,B]，且与语义等价旧写法 nodes/edges/warnings 深比较相等、树逐字相同；契约句含「括号内只写模型档（provider/model·effort=xx），不写其它说明」与「依赖树」。
5. **契约句影响面干净**：`依赖表` 在 `lib/`、`client.js`、`docs/`、`AGENTS.md`、`README.md`、`update.md`、`TODO.md`、`locale/`、`scripts/` **零命中**；仅 `test/test-integration.mjs` 5 处（全部是「旧词零残留」断言）与 `reports/` 历史审计报告（应保留）出现。
6. **并发授权链缺口（lead 新发现）确认成立，定级 P1（阻塞本批目标，但非本批引入）**：`inferLanesFromPlan` 只认显式「N 路」文本，不认计划结构节点数；F4 推荐写法（列表 + 「阶段1（并发）」标签、正文不写数字路数）实测 `lanes=undefined` → 批准条目 `lanes=1 / lanesSource=unparsed` → `isConcurrencyConfirmed=false` → 第二路被闸以「尚未确认并发方案」拦下。中文数字「两路/三路」同样不识别。**另发现一个反向风险（P2，非本批引入）**：`阶段2 并发` 这类「阶段序号紧邻并发」写法会被路数正则读成 **2 路**，实测批准后 `lanes=2` 且 `isConcurrencyConfirmed=true`——即可能产生**未经用户明示的并发授权**。
7. **六硬约束复核全过**：next() 恰一次（inject `:379` 唯一出口、dispatch-gate `:1073` 唯一出口、plan-gate `:422-423`）、deepFreeze 兼容（inject 替换 `exec.arguments` 而非原地改、dispatch-gate 克隆 result）、转义（N4 修复覆盖 system-reminder 内唯一路由拼接点）、可选服务 `ctx.get?.()` + try/catch、PostToolDecision 只追加、任务板只读——本批未触碰上述实现形态（F2 只改文案与展示层转义）。
8. **新增测试未发现新的 M54 型完全自证**：新断言以字面量期望为主（§7.3/§8.3 冻结整棵树、§26.25 用本地字面量常量、§12c.1 字面量子串）；仅 `§12c.5`/`§5g.1e` 属 `includes(常量)` 形态，但同区块有字面量断言兜底（常量被清空必红），记 P3 备注，不构成新洞。

---

## 二、证据

### 2.1 全套件独立复跑与基线对账

命令：`node test/<suite>.mjs`（cwd = 仓库根，Node v24.21.0）。全部为**本工位独立复跑**，不采信 F2/F3/F4 报告自述。

| 套件 | 修复前基线 | lead 当前态 | 本工位复跑 | exit | 差值 | 判定 |
|---|---:|---:|---:|---:|---|---|
| test-integration | 459 | 464 | **464 / 0** | 0 | +5（§26.25） | 一致 |
| test-plan-gate | 232 | 291 | **291 / 0** | 0 | +29（§11）再 +30（§12） | 一致 |
| test-command-dispatch | 60 | 73 | **73 / 0** | 0 | +6（§7）再 +7（§8） | 一致 |
| test-tier-command | 93 | 93 | **93 / 0** | 0 | 0 | 一致 |
| test-badge-client | 505 | 505 | **505 / 0** | 0 | 0 | 一致 |
| test.mjs（主自测） | 1752 | 1752 | **1752 / 0** | 0 | 0 | 一致 |
| 变异锚 | 87/87 | 87/87 | **87/87**（见 2.2 附注） | 0 | 0 | 数字一致、有效性见 2.2 |
| test-contract（抽） | — | — | **34 / 0** | 0 | — | 全绿 |
| test-functional（抽） | — | — | **21 / 0** | 0 | — | 全绿 |
| test-concurrency-count（抽） | — | — | **87 / 0** | 0 | — | 全绿 |
| test-tier-inject（抽） | — | — | **39 条 / 0** | 0 | — | 全绿 |
| test-resume（抽） | — | — | **56 / 0** | 0 | — | 全绿 |
| test-tier-card（抽） | — | — | **61 / 0** | 0 | — | 全绿 |

**增量算术自洽性（append-only 的强证据）**：新增区块内断言条数实测（脚本统计 `check(`/`ok(` 调用）：

| 区块 | 文件 | check | ok | 合计 | 对应套件增量 |
|---|---|---:|---:|---:|---|
| §26.25（F2） | test/test-integration.mjs | 5 | 0 | 5 | 459 → 464（一致） |
| §11（F3） | test/test-plan-gate.mjs | 29 | 0 | 29 | 232 → 261（一致） |
| §12（F4） | test/test-plan-gate.mjs | 25 | 5 | 30 | 261 → 291（一致） |
| §7（F3） | test/test-command-dispatch.mjs | 4 | 2 | 6 | 60 → 66（一致） |
| §8（F4） | test/test-command-dispatch.mjs | 4 | 3 | 7 | 66 → 73（一致） |

结论：三批都是纯追加，未改动既有断言条数（若偷改既有断言，条数增量与实测增量不可能逐位相等）。

**判定口径对照**：纯文档批（F1）未动任何数字——与 lead 口径一致；F2（文案+N3/N4）使 integration +5；F3（解析器接线）使 plan-gate +29、dispatch +6；F4（列表解析）使 plan-gate +30、dispatch +7。**无任何下降、无任何非预期变化**。

### 2.2 锚校验与「87/87 的含金量」

- `node test/test-mutation.mjs --check-anchors` → `锚点校验：87/87 通过`，exit 0。
- 定点抽验 `--only=M45,M46,M80,M81,M82` → `抓取率：5/5`，exit 0。
- **M79 定点复验 → 0/1，未抓到**：
  ```
  M79   W5(A) 多目标解析砍成只认第一目标…   生效    （未抓到）    （未抓到）
  抓取率：0/1
  退出码 1：未达 1/1
  ```
- 根因（源码证据）：HEAD（F4 前）该串在代码行——
  ```
  HEAD:lib/workflow-plan.mjs:176
    pendingDeps.push({ lineNo: i + 1, ids: clauseIds.slice(), names: declaredDeps })
  ```
  F4 重构后（工作区）——
  ```
  lib/workflow-plan.mjs:406   // （M79 变异锚的 find 串 `names: declaredDeps })` 必须逐字保留在源码里）。
  lib/workflow-plan.mjs:407   const pendingEntry = { lineNo, ids: clauseIds.slice(), names: declaredDeps }
  ```
  即 `names: declaredDeps })` 只作为**注释文本**存在。变异替换后只改了一行注释，行为零变化，测试自然全绿——属「变异未生效」与「测试有洞」之外的第三种失败：**锚打空**。
- 全锚扫描（本工位自写脚本，按 JS 字符串字面量语义反转义后逐条比对 87 个锚）：**86 个 find 串唯一命中且落在代码行，1 个（M79）整体落在注释行**，0 个找不到、0 个多处命中。
- **测试网本身未坏的反证**：在临时副本（完整复制 lib/test/docs/client.js 等）上对**代码行**施加同一变异
  （`names: declaredDeps }` → `names: declaredDeps.slice(0, 1) }`）：
  - 基线：plan-gate 291/0、dispatch 73/0；
  - 变异后：plan-gate **275/16**、dispatch **71/2**；
  - 还原后：plan-gate **291/0**。
  红点：§8a.8、§8a.10、§8a.11、§10a.2、§10a.3、§10b.1、§10d.4、§10e.2、§10e.3、§11a.6、§11e.3、§11e.4、§6.7b、§6.8。
- 另核 M49/M55 型锚串失配：**未发生**。M49 的 find（`readPlanApproval` 键缺席段）仍唯一命中代码；M55 的 find（`formatPlanWorkflowTable` 表头）仍唯一命中代码（该函数虽已无生产消费，但锚仍有效）。`--check-anchors` 87/87 与实测一致。
- **`--check-anchors` 的盲区（建议）**：其判定为「find 恰好 1 次 + `replace` 后内容变化」，**不检查 find 落点是代码还是注释**，因此对「锚搬进注释」这一形态完全无感。本批 M79 就是被它放过的。

### 2.3 F2/F3/F4 diff 静态扫描

#### 2.3.1 六硬约束合规

| 硬约束 | 结论 | 证据 |
|---|---|---|
| waterfall `next()` 恰一次 | 通过（本批未触碰） | inject `:299-311` 注释 + `:379` 唯一 `next()`；dispatch-gate `:1073` `registry.runInContext(call, () => next())` 唯一出口、catch 重抛；plan-gate `:422-423` 早退 + 唯一出口。F2 对 inject 的改动是**纯文本**（`:232` 一句追加），未动控制流。 |
| 转义覆盖所有拼接点 | 通过（N4 已修） | `spawnRouteReceiptLine` 整行过 `escapeSystemReminder`（dispatch-gate `:219`），该函数唯一消费点是 `buildReserveNoticeMessage` 的 system-reminder 文本（`:684-685`）；同函数 task id 与剩余 id 已转义（`:656`、`:663`）。树文本与契约句进的是**工具结果/命令回执**通道，不进 system-reminder，无需转义（本批新增文本均为固定中文常量，唯一插值来自计划正文，与模型同信任级）。 |
| deepFreeze 兼容 | 通过（本批未触碰） | inject `:348` 注释 + `exec.arguments = {...args, …}` 替换；dispatch-gate `appendReserveNotice` 克隆 result（`:720-729`）。F2/F3/F4 未改这两处形态。 |
| 可选服务 `ctx.get?.()` + try/catch | 通过 | F3/F4 的解析器为纯函数零 I/O；F2 的 N3 段包在既有 try 内（tools `:922-926`）。 |
| PostToolDecision 只追加 | 通过 | 本批无新增决策层注入点；N4 只是把既有行文本转义，追加语义不变。 |
| 共享任务板只读 | 通过 | 本批未新增任务板写入调用。 |

#### 2.3.2 边界条件实测（F2/F3/F4 新增函数）

| 用例 | 实测结果 | 判定 |
|---|---|---|
| `formatPlanWorkflowTree(null)` / `({nodes:[]})` | `''` | 通过（fail-closed） |
| `formatPlanWorkflowTree({nodes:[null,{id:'X'}]})` | `''`（非法行全过滤） | 通过 |
| `parsePlanWorkflow(undefined)` / `('')` / 无「计划结构：」段 | `null` | 通过 |
| `parseBracketTierOf('快速')` | `modelTier='快速'`，无 provider/model/effort 键 | 通过（零回归） |
| `parseBracketTierOf('deepseek/deepseek-chat/high')` | `modelTier` 原串，无 effort 键；树侧按词表归位为 `deepseek/deepseek-chat · effort=high` | 通过（零回归） |
| 三段式残缺 `(/·effort=max)` | 原文保留 + parseWarnings | 通过 |
| 三段式残缺 `(magpie/auto/x·effort=)`（effort 空） | 原文保留 `magpie/auto/x·effort=`，**无警告** | **P3 备注**：JSDoc 写「route / effort 为空 → warning」，实现只在正则命中（要求 effort 非空）后判 route 空；effort 空时正则不命中、静默。注释与实现漂移，无功能影响 |
| `splitStageLine` 对无「阶段N：」的行 | 主循环先以 `STAGE_LINE_PREFIX` 过滤，不会调用；直接调用返回 `[]` | 通过 |
| 紧贴写法 `…(快速)阶段2：…`（括号后无空白） | 不切分（`STAGE_BOUNDARY_BEFORE` 不含 `)`），旧行为一致 | 通过（fail-closed，F3 报告已声明） |
| 制表符缩进列表 | 正确归属（tab 按 4 宽） | 通过 |
| 列表阶段行无工位项 | 空 nodes + 警告「列表阶段行无工位项，已跳过」 | 通过 |
| 阶段行「依赖 阶段9 全部」不可判定 | 不臆造边 + 警告「依赖 阶段9 全部 无法判定」 | 通过 |
| 阶段行标签含「依赖注入检查」 | 产生一条无害警告「依赖 注入检查 不在节点表中」 | P3（F4 报告已声明为有意取舍） |
| 列表阶段行「阶段二」（中文数字） | **静默结束列表区、子项全部丢弃、零警告** | P3（契约句只教阿拉伯数字，但静默丢弃与「不静默丢结构」口径有张力） |
| 列表阶段行括号未闭合「- 阶段2（复核」 | 记警告，但**未重置当前阶段**，其子项被归到上一阶段 | P3（有警告，但归属错） |
| 混合写法「- 阶段1：工位A(强)」 | 整行被当作阶段标签，节点丢失 + 警告「无工位项」 | P3（有警告） |
| 三级缩进（工位下再挂孙项） | 孙项被当作同阶段工位节点 | P3（F4 报告 §5.1 已声明只支持一层） |
| 列表阶段行自指「依赖 阶段1 全部」 | 产生同阶段互指边（A↔B），无环检测、无警告 | P3（用户错误输入；无拓扑校验属既有缺口） |
| 「依赖 阶段1 全部、A」 | A→C 重复边（edges 不去重，N6 既有问题被 F4 放大） | P3（既有 N6，非新引入） |
| 有序列表 `1.` / `2.` 写法 | 完全不识别（`MD_LIST_ITEM` 只认 `-*+`），零节点零警告 | P3（契约句只教 `-`，可接受） |
| 代码围栏内的 `- 工位B(强)` | 不被吃（围栏行不以列表符号开头，且不匹配阶段前缀） | 通过 |

#### 2.3.3 F2 是否顺手改了判据（要求只改呈现与转义）

`git diff lib/tools.mjs lib/inject.mjs lib/dispatch-gate.mjs` 逐行核对：
- `PLAN_STRUCTURE_CONTRACT`：常量正文 + JSDoc，纯文案；
- `TIER_RECONCILE_CAVEAT`：只拼在 `tierReconcileLineOf` 两个「命中白名单」分支的**输出字符串**前，分支判据、取数、返回结构未动；
- check problems 文案：`:1022` 一句追加；
- inject `:232`：一句追加；
- dispatch-gate `:219`：返回值包 `escapeSystemReminder`（展示层转义，正常输入逐字不变）。

**结论：F2 未改判据逻辑。** 实测三行报告与既有断言共存（见 2.4 N3），且 §26.25b 明确钉死「主行不得被 tier 绑定改写」。

#### 2.3.4 旧写法零回归差分测试（HEAD 版解析器 vs 工作区版，同输入对拍）

方法：`git show HEAD:lib/workflow-plan.mjs` 导出到临时目录，与工作区版本分别对同一批 16 个旧写法用例解析，逐项深比较 nodes/edges/parseWarnings。

```
[SAME] §8a 顺序链 + fan-in            [SAME] §10c 前向引用        [SAME] 无阶段前缀散文
[SAME] §10a 四目标依赖                [SAME] §10d 未知依赖        [SAME] 空节点表
[SAME] §10b 半角逗号                  [SAME] §10e 引用名形态      [SAME] 括号批注
[SAME] 重复工位                       [SAME] 自依赖               [SAME] 括号三段旧约定
[DIFF] 依赖括号包裹（见下）           [SAME] 依赖顿号+空白        [SAME] 工位名含阶段字样
[SAME] 多行子句分号
差分例数：1 / 16
```

唯一差异是**改进**而非回归：输入 `阶段1：工位A(强) 依赖 （B、C）`，
- HEAD：`edges=[]` + 两条警告「依赖 （B 不在节点表中」「依赖 C） 不在节点表中」；
- 工作区：`edges=[{B→A},{C→A}]`、`warnings=[]`（`parseDepsTextOf` 剥掉外层括号）。

判定：F4 对旧写法**零回归**（15/16 逐字相同，1 例为解析能力增强）。

#### 2.3.5 新增测试的 M54 型自证扫描

| 位置 | 形态 | 判定 |
|---|---|---|
| §7.3 / §8.3（dispatch） | 冻结**整棵树字面量**（含前导行字面量；§8.3 首行用 `DISPATCH_PLAN_STRUCTURE_PREFIX` 常量，但同块 §6.5/§6.5b 有字面量双锁） | 非自证 |
| §26.25a（integration） | `THREE_PIECE_25` 是**本地字面量常量**（非生产导出），断言两处文本都含它 | 非自证 |
| §26.25c | 恶意输入 → 断言不含原样闭合标签、含转义形态；信封层恰剩 1 个闭合标签 | 非自证（行为断言） |
| §26.25d / §12c.1-4 | 字面量子串断言 + 旧词零残留 | 非自证 |
| §12c.5 / §5g.1e | `planSeedLineOf(...).includes(PLAN_STRUCTURE_CONTRACT)`——`includes(常量)` 形态 | **P3 备注**：若常量被清空，`includes('')` 恒真；但同区块 §12c.1 断言常量含字面量纪律句，清空必红，故网仍有效。建议后续改为「种子行含字面量子串」 |
| §12c.6 | 把契约句骨架当计划正文 → 断言 2 节点/1 边/零警告（行为断言） | 非自证 |

### 2.4 N1-N5 逐条复验（实测输出原文）

复验方式：直接 import 生产模块（`lib/tools.mjs`、`lib/plan-gate.mjs`、`lib/inject.mjs`、`lib/dispatch-gate.mjs`、`lib/workflow-plan.mjs`）构造真实 ctx/agent，跑真实代码路径；探针脚本落在系统临时目录，不写仓库。

**N1（树把 provider 含斜杠误标 effort）——已修**

```
### N1 裸括号 provider 含斜杠的树输出
└─ 阶段1 · 1 个工位
     └─ 工位A（magpie/auto/deepseek-flash · 模型默认）
### N1 是否残留 effort=deepseek-flash
false
### N1 旧斜杠三段仍归位（零回归）
└─ 阶段1 · 1 个工位
     └─ 工位B（deepseek/deepseek-chat · effort=high）
```

**N2（单行计划书丢节点）——已修（用户原文 golden）**

输入（逐字）：`计划结构： 阶段1：工位W1(magpie/auto/deepseek-flash·effort=max) 阶段2：工位W2(magpie/auto/glm-5.3-flashx·effort=max) 依赖 W1`

```
nodes=2 / edges=1 / parseWarnings=[]
W2 = { id:"W2", stage:2, worker:"工位W2", modelTier:"glm-5.3-flashx",
       deps:["W1"], provider:"magpie", model:"auto/glm-5.3-flashx", effort:"max" }
树：
├─ 阶段1 · 1 个工位
│    └─ 工位W1（deepseek-flash · effort=max）
└─ 阶段2 · 1 个工位
     └─ 工位W2（glm-5.3-flashx · effort=max）  依赖 W1
```

**N3（check 报告「派发 effort」假事实 + 自相矛盾）——已修（方案 b：主行不变 + 对账行澄清）**

实测（`recordConfirmedTier(session,'deep',{provider:'magpie',model:'auto/glm-5.3-flash',effort:'high'})` 后跑 check）：

```
本次将使用：       magpie/auto/glm-5.3-flash / effort=max（继承主代理）
派发 effort：      effort=max（继承主代理）
tier 对账：        主行未计入 tier 绑定；实际派发：按 tier 绑定档执行将用 effort=high
```

判定：三行不再互相拆台（第三行显式声明前两行未计入 tier 绑定）。主行语义按 F2 决策保持不变（`§26.25b` 钉死「主行不得被 tier 绑定改写」）。**遗留口径**：主行仍不是「实际将用值」，属方案 b 的已知取舍，非新 bug。

**N4（回执模型档行未转义）——已修**

```
### N4 恶意输入回执行
本次派发模型档：magpie<\/system-reminder>/auto/x<\/system-reminder> · effort=max<\/system-reminder>（手动指定）
### N4 残留原样闭合标签
false
### N4 正常输入逐字
本次派发模型档：magpie/auto/deepseek-flash · effort=max（继承主代理）
```

**N5（两件套与三件套互斥）——已修（两处同款句）**

```
### N5 inject 跳过提示原文
<system-reminder>
[team-preflight] 本路界面选择（magpie/auto/deepseek-flash）未生效：该派发工具实例不支持模型选择（schema 无 provider/model 字段），实际路由由实例配置决定。如需按界面选择派发，请用标准 subagent 工具并显式传 provider/model；请同时传 reasoning_effort（官方路由变化规则会清除 effort）。
</system-reminder>

### N5 check 固化警示原文
  • 本会话存在路由固化的派发实例：subagent_glm（参数不可覆盖，界面选择对其无效）——派发实现工位请用标准 subagent 工具并显式传 provider/model；请同时传 reasoning_effort（官方路由变化规则会清除 effort）
```

判定：两条提示都同时给出「传 provider/model」与「同时传 reasoning_effort」，照做不再触发 effort 清除；§26.20a/b 旧子串保留（追加式改法）。

### 2.5 F4 两条用户裁决复验

**裁决 a：用户原文 golden（单行写法）仍 nodes=2/edges=1/W2.provider=magpie/W2.model=auto/glm-5.3-flashx/effort=max/deps=[W1]** —— 实测与 2.4 N2 完全一致，树逐字一致（含「依赖 W1」行尾）。通过。

**裁决 b：Markdown 列表写法 nodes=3/edges=2、「依赖 阶段1 全部」展开为 deps=[A,B]，且与语义等价旧写法树逐字相同**

输入（列表写法，逐字）：

```
计划：并发 2 路执行。
计划结构：
- 阶段1（并发）
  - 工位A(deepseek-flash·effort=max)
  - 工位B(qwen4-max·effort=high)
- 阶段2（独立复核，依赖 阶段1 全部）
  - 终审工位(glm-5.3·effort=max)
```

实测：

```
nodes=3 / edges=2 / parseWarnings=[] / 终审工位.deps=["A","B"]
两种写法 nodes/edges/warnings 深比较：true
两种写法树逐字相同：true
树：
├─ 阶段1 · 2 个工位
│    ├─ 工位A（deepseek-flash · effort=max）
│    └─ 工位B（qwen4-max · effort=high）
└─ 阶段2 · 1 个工位
     └─ 终审工位（glm-5.3 · effort=max）  依赖 A、B
```

通过（与 §12a.5/§12a.6/§12a.10/§12a.11 独立对拍一致）。

**裁决 c：契约句含「括号内只写模型档…不写其它说明」纪律句**

```
PLAN_STRUCTURE_CONTRACT 含纪律句：true
PLAN_STRUCTURE_CONTRACT 含「批准后回执将展示阶段-工位-依赖树」：true
PLAN_STRUCTURE_CONTRACT 含旧词「依赖表」：false
种子行含纪律句 / 含依赖树：{ discipline: true, tree: true }
契约句码点实测：213（执行者契约句 121，合计 334；固定段 374 < 2000）
```

通过。

### 2.6 契约句改动影响面（「依赖表」全仓 grep）

```
$ grep -rn "依赖表" . | grep -v "^./reports/" | grep -v "^./test/"
（无输出）
```

| 范围 | 命中 | 判定 |
|---|---|---|
| `lib/`、`client.js` | 0 | 干净 |
| `docs/`、`AGENTS.md`、`README.md`、`update.md`、`TODO.md`、`locale/`、`scripts/` | 0 | 干净 |
| `test/test-integration.mjs` | 5 处（:6493/:6741/:6745/:6748/:6750） | 全部是「旧词零残留」断言与区块注释，**有意保留** |
| `reports/`（audit-d3-conflict、audit-verify-docs、diff-audit、final-review-m1、fix-f2-copy-n3n4、m1-w2） | 28 处 | 历史审计/方案报告，记录当时口径，**不应改** |

附带发现（P3，非本批引入）：`docs/PACKAGE-README.md:329` 的「种子行五段」仍只列执行者契约句、未列计划结构契约句；F4 把契约句改成 Markdown 列表口径后该文档仍无新口径描述（F4 报告 §5.4 已自述为「既有漂移、非本工位写域」）。契约句单一事实源在 `lib/tools.mjs` 常量，文档漂移不影响运行，记 P3。

### 2.7 并发授权链缺口（lead 新发现，定级）

源码：`lib/plan-gate.mjs:301 parsePlanLaneIntent`（调用点 `:437`）——只扫 `EXPLICIT_LANE_PATTERNS` 的「数字 + 路/并发/并行」句式，**完全不读 `parsePlanWorkflow` 的 nodes**；`:455-457` 仅当 `laneIntent.source === 'explicit' && lanes >= 2` 才 `markConcurrencyConfirmed`。

实测（真实 `installPlanGate` + `tools/execute` 瀑布）：

| 计划正文 | inferLanes | 批准 lanes / source | workflow 节点 | isConcurrencyConfirmed |
|---|---|---:|---:|---|
| F4 推荐写法（列表 + 阶段1（并发），正文无数字路数） | undefined | 1 / unparsed | 3 | **false** |
| 同上 + 显式「并发 2 路」 | 2 | 2 / explicit | 3 | true |
| 中文数字「两路并发执行」 | undefined | 1 / unparsed | — | false |
| 中文数字「三路并发执行」 | undefined | 1 / unparsed | — | false |
| 「阶段2 并发」 | **2** | 2 / explicit | — | **true（授权通胀）** |
| 「阶段3 并发」 | **3** | — | — | — |
| 「阶段1（并发）」 | undefined | 1 / unparsed | — | false |
| 「阶段1 串行」 | 1 / serial | 1 / serial | — | false（并下调既有确认） |

用户可见后果（真实回执原文，F4 推荐写法 + 计划批准后调用 `suggest_concurrency`）：

```
计划已批准：按计划串行执行（计划正文未解析到并发路数，按 1 路保守执行）。
计划结构（阶段-工位-模型档-依赖）：
├─ 阶段1 · 2 个工位
│    ├─ 工位A（快速 · 模型默认）
│    └─ 工位B（强 · 模型默认）
└─ 阶段2 · 1 个工位
     └─ 工位C（快速 · 模型默认）
```

随后第二路派发会走 `lib/gate.mjs:592-628` 的「尚未确认并发方案」分支被拦。**端到端实测**（真实 `installConcurrencyGate` + 第一路挂起不返回 + 第二路进入）：

```
{
  "isConcurrencyConfirmed": false,
  "secondLaneBlocked": true,
  "messageHead": "并发派发被拦下：本会话本轮尚未确认并发方案。检测到本会话本轮已有 2 路派发在进行中（已启动的子代理 + 正在启动的派发），本次派发会让本轮并发数增加。"
}
```

**定级**：
- **G1（缺授权）P1**：计划批准是本插件唯一的并发授权路径之一（另一条是并发确认卡）。F4 把契约句改成「Markdown 列表 + 阶段标签」后，模型照写的计划正文**天然不含「N 路」字样**，于是「批准计划 → 解锁并发」这条链路对最推荐的写法整体失效。用户批准了一份明确写着「阶段1（并发）」的计划，第二路却被闸拦，属用户可见的功能断裂。**非本批引入**（正则与 `parsePlanLaneIntent` 在 v1.1.1 已同形），但 F4 显著放大了命中概率，建议与本批一并处置（改法：授权路数在 `source==='unparsed'` 时允许从 `workflow` 的阶段/节点结构推断下限，或明确要求计划正文写路数并在契约句中补一句「正文须写明并发 N 路」）。
- **G2（授权通胀）P2**：`阶段2 并发`/`阶段3 并发` 被读成 2 路/3 路并**真的解锁并发**。这是把「阶段序号」当「路数」，方向与 G1 相反（不是少授权，是多授权）。触发形态（阶段序号紧邻「并发」、无括号）在 F4 的标签风格下并非不可能。**非本批引入**（正则既有），但属同一链路的正确性缺口，建议一并加护栏（要求「N 路」的 N 前不得是「阶段」）。
- **G3（中文数字）P2**：`两路/三路` 不识别 → 保守 1 路（fail-closed，方向安全，但用户写了却不解锁）。非本批引入。

### 2.8 新引入 bug 清单（本批）

#### P1（阻塞本批提交）

**P1-1（F4）列表解析无列表区终止判据 → 后续章节缩进列表被吞成假工位（用户可见）**

- 位置：`lib/workflow-plan.mjs:269-319`（主循环）。`listStage` 只在两种情况下重置：① 遇到同级或更浅的**列表项**（`:311`）；② 列表阶段行序号非法（`:295`）。**空行（`:273` 直接 continue）、散文行（`:314` 直接 continue）、旧写法「阶段N：」行（`:315-318` 走 `stageBlocks`，不碰 `listStage`）都不会重置**。
- 复现（符合种子行要求「明确拆分（每路任务/写入范围）与验收标准」的真实计划书）：

  ```
  计划：
  计划结构：
  - 阶段1（并发）
    - 工位A(快速)
  - 阶段2（复核）
    - 工位B(强)

  写入范围：
    - 工位A：lib/a.mjs
    - 工位B：lib/b.mjs

  验收标准：
    - 两套件全绿
    - 锚 87/87
  ```

  实测：`nodes=6 / edges=0 / parseWarnings=[]`（**完全静默，零警告**），节点为 `[A, B, A：lib/a.mjs, B：lib/b.mjs, 两套件全绿, 锚]`，树：

  ```
  ├─ 阶段1 · 1 个工位
  │    └─ 工位A（快速 · 模型默认）
  └─ 阶段2 · 5 个工位
       ├─ 工位B（强 · 模型默认）
       ├─ 工位A：lib/a.mjs（未指定 · 模型默认）
       ├─ 工位B：lib/b.mjs（未指定 · 模型默认）
       ├─ 两套件全绿（未指定 · 模型默认）
       └─ 锚（未指定 · 模型默认）
  ```

  更完整的版本（阶段2 用「依赖 阶段1 全部」）会让 5 个假节点**全部继承 deps=[A,B]**：`nodes=8 / edges=12`，树里出现「工位A：lib/workflow-plan.mjs」「两套件全绿」「锚」「宿主时序」等，且每行都带「依赖 A、B」。
- 影响面：批准回执（`suggest_concurrency` 放行分支 `lib/tools.mjs:1258`）与 `/dispatch` 回执（`lib/dispatch-command.mjs:70`）都会渲染这棵树 → 用户直接看到假工位；与文件头 `:45-50` 宣称的「绝不臆造节点」正面冲突。
- 为何是新引入：HEAD（F4 前）该输入 `nodes=[]`（列表写法整体不识别，不产生假节点）；F4 引入列表解析后才有「假节点」这一失败形态。
- 触发条件：计划结构段之后存在**缩进比阶段行更深**的 bullet 列表（Markdown 下极常见；种子行强制要求写「写入范围 / 验收标准」两节）。若后续章节用顶格 bullet（indent 0），则不会被吃（`:311` 重置）；因此这是「常见但不必然」触发。
- 建议修法（不本工位实施）：① 空行 / 非列表行 / 旧写法阶段行一律 `listStage = null`（最小改动，语义「列表区到空行或非列表行为止」）；② 或对工位项加形态白名单（必须以「工位」开头或含括号模型档），宁可漏收也不吃散文；③ 无论哪种，补一条「结构段后接『写入范围』缩进列表」的回归断言与一个变异锚。

#### P2（建议修）

**P2-1（F4）M79 变异锚被打进注释，`--check-anchors` 报假绿**

- 位置：`lib/workflow-plan.mjs:406`（注释）/ `:407`（代码）。
- 实测：`--check-anchors` 87/87 通过；`--only=M79` **0/1 未抓到**；代码侧同一变异在临时副本上被抓（plan-gate 275/16、dispatch 71/2）。
- 影响：M79 覆盖「依赖 A、B、C、D 多目标全建边」这一真实行为（F3 的解析器改动正好落在同一函数），该行为的回归护栏**当前失效**；且「87/87」这一交付数字在语义上已不成立（有效 86）。
- 建议修法：把 `stageAll` 改为「在 `pendingDeps.push({...})` 之后再赋值」（保持 `names: declaredDeps })` 形态在代码里），或把 M79 的 find 改为 `ids: clauseIds.slice(), names: declaredDeps }`（代码行唯一），并在 `--check-anchors` 增加「find 整体落在注释行 → 报错」的护栏。
- 附带：F4 报告「四、决策」第 6 条自述「M79 锚不改…使锚串 `names: declaredDeps })` 逐字保留在源码中（87/87 无需动锚表）」——自述与事实不符（保留在注释里），属「自证式交付」。

#### P3（记录）

| 编号 | 问题 | 证据 |
|---|---|---|
| P3-1 | `parseBracketTierOf` 对「effort 为空」的三段式不记 warning，与 JSDoc「route / effort 为空 → warning」漂移 | `lib/workflow-plan.mjs:210-232`；实测 `(magpie/auto/x·effort=)` → `warnings=[]` |
| P3-2 | 列表阶段行括号未闭合时记警告但不重置当前阶段，子项归到上一阶段 | 实测：`- 阶段2（复核` 的子项 B 归 stage 1 |
| P3-3 | 中文数字阶段行（`- 阶段二（复核）`）静默结束列表区、子项全丢且零警告 | 实测 nodes=1、warnings=[] |
| P3-4 | 混合写法 `- 阶段1：工位A(强)` 被当作阶段标签，节点丢失（有警告） | 实测 nodes=[]、warnings=['列表阶段行无工位项'] |
| P3-5 | `依赖 阶段N 全部` 自指产生同阶段互指边（A↔B），无环检测 | 实测 edges=[{B→A},{A→B}] |
| P3-6 | `阶段N 全部` + 显式名混写产生重复边（N6 既有 edges 不去重被 F4 放大） | 实测 edges 含两条 A→C |
| P3-7 | 阶段行标签「依赖注入检查」触发阶段级依赖警告（F4 有意取舍） | 实测 warnings=['依赖 注入检查 不在节点表中'] |
| P3-8 | `§12c.5`/`§5g.1e` 为 `includes(常量)` 形态（同区块有字面量兜底，网仍有效） | test-plan-gate §12c.1 / §5g.1e2 |
| P3-9 | `docs/PACKAGE-README.md:329` 种子行五段未列计划结构契约句；F4 改列表口径后文档无新描述 | 文档漂移，非本批写域 |
| P3-10 | `§12c.6` 断言标题写「阶段级依赖展开 2 边」，实际断言 `edges.length === 1`（标题与断言不一致；断言本身正确，因骨架只有 A→B 一条边） | `test/test-plan-gate.mjs:1476-1485` |

### 2.9 未采信与未覆盖

- **未采信**：F2/F3/F4 报告的全部自述数字与「零漂移」结论，一律以本工位复跑与源码核对为准。其中 F4 报告「四、决策」第 6 条（M79 锚）经实测**不成立**（见 P2-1）。
- **`test/` 不在 git 索引**（`.gitignore`），无法用 `git diff` 逐字核对三批对测试文件的改动；本报告用「断言条数增量 = 套件数字增量」与「既有区块断言逐条抽读」替代，属**间接**证据（强，但非逐字 diff）。
- **宿主行为未覆盖**：计划卡把 Markdown 列表渲染成树是宿主行为，本工位只能证明「文本能被解析、回执树同形」；真实 GUI 渲染效果需真机提交一次计划确认。

---

## 三、文件

### 3.1 只读清单（本工位已读/已核对，未改一字）

`lib/workflow-plan.mjs`、`lib/tools.mjs`、`lib/inject.mjs`、`lib/dispatch-gate.mjs`、`lib/plan-gate.mjs`、`lib/dispatch-command.mjs`、`lib/gate.mjs`、`lib/gate-state.mjs`、`lib/completion.mjs`、`lib/route.mjs`、`lib/notice.mjs`、`lib/tier-state.mjs`、`client.js`、`package.json`、`AGENTS.md`、`README.md`、`update.md`、`TODO.md`、`docs/CONFORMANCE.md`、`docs/PACKAGE-README.md`、`docs/FLOW-COVERAGE.md`、`docs/STAGE3-CONTRACT.md`、`docs/TIER-ROUTING.md`、`test/test-integration.mjs`、`test/test-plan-gate.mjs`、`test/test-command-dispatch.mjs`、`test/test-mutation.mjs`、`test/test-functional.mjs`、`reports/diff-audit-1.1.1-to-head.md`、`reports/fix-f2-copy-n3n4.md`、`reports/fix-f3-parser-wire.md`、`reports/fix-f4-md-tree.md`、`reports/fix-f1-docs-hook.md`、`reports/audit-verify-docs.md`、`reports/audit-d3-conflict.md`、`reports/final-review-m1.md`。

### 3.2 写入清单

| 文件 | 改动 |
|---|---|
| `reports/audit-verify-code.md` | 本报告（新建） |

未执行任何仓库内写操作：所有探针脚本与变异副本都落在系统临时目录（`C:/Users/HACKED/AppData/Local/Temp/a2*`），跑完即删；工作区 `git status` 中 `lib/`、`test/`、`client.js`、`docs/` 的改动清单与开工时一致（无本工位新增/修改）。开工后 11:30 出现的仓库根 `.tmp-f5-probe.mjs` 非本工位产物（另一工位 F5 的探针），本工位未读取内容、未删除、未改动。

---

## 四、决策

1. **「F2/F3/F4 是否引入新 bug」判定：引入 2 项（P1 × 1、P2 × 1），全部来自 F4；F2 与 F3 未发现新引入 bug。** 依据：F2 的 diff 逐行核对为纯文案 + 展示层转义，六硬约束与判据逻辑未动，既有断言零漂移；F3 的解析器接线经 N1/N2/N15 复验与边界实测（含空值/残缺/非三段式/紧贴写法）无新失败形态，唯一发现是 JSDoc 与实现的小漂移（P3-1）；F4 的列表解析引入 P1-1（列表区终止缺失 → 假工位）与 P2-1（M79 假锚）。
2. **基线对账判定：通过。** 六大主套件与 lead 表逐位一致、全部 exit 0；增量算术逐位对上（+5/+29+30/+6+7），证明「只追加、未偷改」。
3. **锚校验判定：数字通过（87/87）、有效性不通过（86/87）。** M79 已退化为注释变异，`--check-anchors` 无法识别；建议修 P2-1 并把「注释落点」纳入锚校验。
4. **N1-N5 判定：5/5 已修。** 逐条实测原文见 2.4，无一项复现原缺陷。
5. **F4 两条用户裁决判定：均落地。** 用户原文 golden 树逐字一致；列表写法与旧写法等价且树逐字相同；契约句纪律句在位且被断言钉死。
6. **契约句影响面判定：干净。** 生产面（lib/client/docs/AGENTS/README）零残留，测试面只剩「旧词零残留」断言，报告面保留历史口径属正确。
7. **并发授权链缺口定级：G1 = P1（阻塞本批目标、非本批引入）、G2 = P2、G3 = P2。** 建议 lead 在本批提交前定夺：要么修 `parsePlanLaneIntent`（从 workflow 结构推断或要求正文写路数），要么在契约句里补一句强制写「并发 N 路」并同步测试；G2 至少加「阶段序号不得被当路数」的护栏。
8. **本批提交建议**：**有条件 GO**——P1-1 必须在提交前修（否则本批卖点「计划结构树」在真实计划书里会显示假工位，用户当场可证伪）；P2-1 应同批修（一行代码形态调整 + 锚校验护栏）；P3 项可入 TODO。G1/G2 建议同批或紧随一批处置，避免「计划批准不解锁并发」在 F4 推广后成为常态。

---

## 五、未解决问题

1. **P1-1 的修法取舍未定**：空行终止（最小改动，但「列表区到空行结束」会让紧贴空行后的工位项丢失）vs 形态白名单（更稳，但可能漏收用户合法工位名）vs 两者并用。需 lead 定夺后再落代码与断言。
2. **G1 的授权口径是产品决策**：是「计划结构节点数 ≥2 即视为并发意图」，还是「正文必须写 N 路」？前者会改变「授权只来自显式路数」的既有纪律（NEW-1），后者需改契约句与既有测试。本工位只给证据与定级，不替 lead 裁决。
3. **G2 的现实触发率未知**：`阶段2 并发` 这类写法是否会被模型实际产出，取决于模型习惯；本工位只能证明代码路径存在（实测解锁 2 路）。建议在真机上抽一次计划正文观察。
4. **宿主计划卡渲染未实测**（同 F4 报告 §5.3）：本工位只覆盖「文本可解析、回执树同形」，计划卡里 Markdown 是否真的渲染成树需 GUI 实测。
5. **M88-M91 仍未入组**（既有 A6）：`test/test-mutation.mjs` grep `M88` = 0，87 锚之外仍有 4 个已实测候选未入组；与本批无关，但会拉长「锚全抓」的交付口径。
6. **test/ 与 scripts/ 在 `.gitignore`**（既有 J5）：本报告对三批测试改动的核对只能靠条数增量与抽读，无法给出逐字 diff；若要求逐字证据，需先解决测试资产入库策略。
7. **P3-1 的 JSDoc/实现漂移**：`parseBracketTierOf` 对「effort 为空」不告警，是否要补 warning 取决于「宁多一条警告还是宁少噪音」的口径（与 F4 决策 3 的取向一致即可）。
