# reports/audit-verify-code-2.md — A2b 代码回归审计（第二轮：F5/F6a/F6b/F6c + 收尾-2 后是否引入新 bug）

- 工位：audit-verify-code-2（三层结构审计层 A2b，task-36）
- 日期：2026-12-07
- 仓库：`D:/桌面/github上传/dsh-subagent-dispatch-control`（bash：`/d/桌面/github上传/dsh-subagent-dispatch-control`）
- 写域：仅本文件。`lib/`、`test/`、`client.js`、`docs/`、`reports/` 其余文件全部只读；未做任何修复、未改锚表、未部署。
- 纪律：只读；不采信工位自述（全部数字与行为为本工位独立复跑/独立探针实测）；中文、无 emoji；每条结论带命令或源码行号。
- 探针与临时副本全部落在系统临时目录（`C:/Users/HACKED/AppData/Local/Temp/a2b/`），跑完即弃；工作区 `git status` 的改动清单与开工时一致（本工位零新增/零修改，除本报告）。

---

## 一、结论

1. **基线对账：通过，无任何数字下降、无非预期变化。** 本工位独立复跑 **22 个套件**（超出任务下限「六大主 + 抽 5」），全部 exit 0；六大主套件与 lead 表逐位一致：test-integration **464/0**、test-plan-gate **419/0**、test-command-dispatch **85/0**、test.mjs **1752/0**、test-tier-command **93/0**、test-badge-client **505/0**。增量算术逐位对上：plan-gate 291 + 29（F5 §13）+ 27（F6b §14）+ 39（F6a §15）+ 33（F6c §16）= **419**；command-dispatch 73 + 12（F5 §9）= **85**；integration 与 test.mjs 零漂移（纯代码工位未动它们）。纯文档批（收尾-1a）未动数字，符合判据。
2. **锚校验：数字与有效性双通过。** `--check-anchors` → **113/113**；补抽收尾-2 未抽验的 **13 条**（M89/M90/M91/M93/M95/M98/M99/M100/M102/M105/M109/M110/M112）→ **抓取率 13/13、退出码 0**，每锚至少 1 个套件变红、还原后复跑全绿、插件目录污染检查零失败标记。另做**全锚落点自扫**（弥补 `--check-anchors` 不查「注释落点」的盲区）：113 条 find 串全部唯一命中且**整串含代码行**，**0 个假锚**（M79 已恢复为代码行，命中 `lib/workflow-plan.mjs:432` 的 `pendingDeps.push({ … names: declaredDeps })`；M1/M10/M30/M38 四条首行是注释、但整串含代码行，变异真实生效，非假锚）。
3. **F5/F6a/F6b/F6c diff 静态扫描：六硬约束全过；判据未被顺手改动超出任务书范围。** `git diff` 中 `lib/plan-gate.mjs`（+277/-18）与 `lib/workflow-plan.mjs`（+317/-23）的全部代码型 hunk 都带 F5/F6a/F6b/F6c 标记，`EXPLICIT_LANE_PATTERNS`、`SERIAL_PATTERNS`、`resolveDepIdOf`、`splitStageLine`、`parseBracketTierOf` 等既有判据**逐一未被改写**；既有区块断言条数不变（plan-gate §11=29、§12=30 与第一轮一致；dispatch §7=6、§8=7 与第一轮一致），新增量恰好解释套件增量。
4. **行为复验：全部通过。** N1-N5 **5/5 仍已修**（用户原文 golden 实测 `nodes=2 / edges=1 / W2.provider=magpie / W2.model=auto/glm-5.3-flashx / W2.effort=max / W2.deps=[W1]`，树逐字一致）；F4 两条用户裁决仍成立（Markdown 列表树 + 括号只写模型档）；F5 完整计划书（含写入范围/验收标准/风险三章缩进 bullet）实测 `nodes=3 / edges=2 / warnings=[]`，与「仅结构段」基线逐项相等、树逐字相同、零假节点；**授权链 7 组端到端全符合**（真实 `installPlanGate` + `readPlanApproval` + 真实并发闸，含第 2 路放行/被拦实测）。
5. **新引入 bug 判定：引入 2 项，均为 P3；P1=0、P2=0。** 二者都是新判据的边界误伤，不影响本批主链路：
   - **P3-1（F6b 引入，fail-closed 方向）**：阶段护栏把「第X阶段 + 空白 + 路数」的前缀也判成「N 紧邻阶段」，导致 `第一阶段 3 路并发`、`第二阶段 4 路并发`、`第 2 阶段 4 路并发`、`第一阶段 3 个工位并发` 的**显式路数全部丢失**（`inferLanesFromPlan` = undefined → 批准 lanes=1 → 不解锁并发）。HEAD 同文本实测解析为 3/4/4/3（见 2.4.4 对拍证据），属回归；中文数字形态（`第一阶段 三路并发`）HEAD 亦为 undefined，不构成回归但新能力被护栏抵消。方向安全（少授权、不多授权），且不是契约句推荐写法，故定 P3。
   - **P3-2（F6a 引入，fail-open 方向）**：阶段标签「含『并发』子串且未被否定前缀排除」即视为并发标注，`- 阶段1（并发问题排查）` 这种把「并发」当描述词的标签也会被当作并发意图 → 该阶段 2 个源节点 → 授权 2 路。需要特定复合词标签才触发，定 P3。
   另记录 **3 项非本批引入的残留**（F4 遗留复选框假节点、F5 已声明的「更深 bullet 章节标题」通道、F5 已声明的空行取舍），不计入本批新 bug。
6. **锚与测试网的有效性未退化**：13 条补抽每锚均「有套件变红 + 还原后全绿」；全量 113 锚落点扫描 0 假锚；新增测试**未发现 M54 型完全自证**（§13g 是「读锚表 + 代码行判定 + 变异后行为退化」三件套元护栏，§9.4 的生产常量前缀由 §6.5 字面量双锁兜底，均非自证循环）。
7. **交付判定：本批可以在「P3 入 TODO」的前提下 GO；无 P1/P2 阻塞项。** 若 lead 判定「第X阶段 + 空格 + 路数」属常见写法，可把 P3-1 升为 P2 并做最小修（见第四节）。

---

## 二、证据

### 2.1 全套件独立复跑与基线对账

命令：`node test/<suite>.mjs`（cwd = 仓库根，Node v24.21.0）；全部为**本工位独立复跑**，不采信任何工位自述。运行脚本：`/tmp/a2b/run-suites.mjs`（仓库外）。

| 套件 | 第一轮 A2 基线 | lead 当前态表 | 本工位复跑 | exit | 差值 | 判定 |
|---|---:|---:|---:|---|---|---|
| test-integration | 464 | 464 | **464 / 0** | 0 | 0 | 一致 |
| test-plan-gate | 291 | 419 | **419 / 0** | 0 | +128（§13+§14+§15+§16） | 一致 |
| test-command-dispatch | 73 | 85 | **85 / 0** | 0 | +12（§9） | 一致 |
| test-tier-command | 93 | 93（未列=不变） | **93 / 0** | 0 | 0 | 一致 |
| test-badge-client | 505 | 505（未列=不变） | **505 / 0** | 0 | 0 | 一致 |
| test.mjs（主自测） | 1752 | 1752 | **1752 / 0** | 0 | 0 | 一致 |
| 变异锚 | 87/87 | 113/113 | **113/113** | 0 | +26（收尾-2） | 一致 |
| test-client（抽） | — | — | **1523 / 0** | 0 | — | 全绿 |
| test-contract（抽） | — | — | **34 / 0** | 0 | — | 全绿 |
| test-functional（抽） | — | — | **21 / 0** | 0 | — | 全绿 |
| test-concurrency-count（抽） | — | — | **87 / 0** | 0 | — | 全绿 |
| test-resume（抽） | — | — | **56 / 0** | 0 | — | 全绿 |
| test-tier-card（抽） | — | — | **61 / 0** | 0 | — | 全绿 |
| test-tier-inject | — | — | **39 条断言 / 0** | 0 | — | 全绿 |
| test-agent-error | — | — | **46 / 0** | 0 | — | 全绿 |
| test-badge-integration | — | — | **86 项 / 0** | 0 | — | 全绿 |
| test-badge-sync | — | — | **65 / 0** | 0 | — | 全绿 |
| test-harness | — | — | 无汇总行（套件自身设计） | 0 | — | 全绿 |
| test-late-service | — | — | **12 / 0** | 0 | — | 全绿 |
| test-notice-cap | — | — | **19 条断言 / 0** | 0 | — | 全绿 |
| test-tier-config | — | — | **45 / 0** | 0 | — | 全绿 |
| test-tier-ledger | — | — | **57 条断言 / 0** | 0 | — | 全绿 |
| test-tier-policy | — | — | **57 条断言 / 0** | 0 | — | 全绿 |

运行耗时（本机）：全部 22 套件合计约 7 秒（test.mjs 1867ms、integration 1368ms、functional 890ms，其余均 < 620ms）。

**增量算术自洽性（append-only 强证据 + 零漂移交叉核对）**：

| 区块 | 文件 | check/ok 调用行 | 执行条数 | 对应增量 |
|---|---|---:|---:|---|
| §13（F5） | test-plan-gate.mjs | 30（含 §13g.6 受 `F5_M79_REAL=1` 门控） | 29 | 291 → 320 |
| §14（F6b） | test-plan-gate.mjs | 27 | 27 | 320 → 347 |
| §15（F6a） | test-plan-gate.mjs | 39 | 39 | 347 → 386 |
| §16（F6c） | test-plan-gate.mjs | 33 | 33 | 386 → 419 |
| §9（F5） | test-command-dispatch.mjs | 10（9 断言 + 1 前置 helper 被调用 3 次） | 12 | 73 → 85 |
| §13-§16 以外的既有区块 | test-plan-gate.mjs | §11=29、§12=30 | 与第一轮一致 | 零漂移 |
| §7/§8 等既有区块 | test-command-dispatch.mjs | §7=6、§8=7 | 与第一轮一致 | 零漂移 |

结论：F5/F6 四批均为**只追加**；既有断言条数与第一轮记录逐位相同（§11=29、§12=30、§7=6、§8=7），不存在「偷改既有断言再新增凑数」的形态。

### 2.2 锚校验与 13 条补抽（收尾-2 未抽验部分）

**全量校验**：

```
$ node test/test-mutation.mjs --check-anchors
...
✓ M113 lib/plan-gate.mjs 命中 1 次
锚点校验：113/113 通过
```

**补抽 13 条**（收尾-2 报告第五节第 2 条列出的未抽验集合：M89/M90/M91/M93/M95/M98/M99/M100/M102/M105/M109/M110/M112）：

命令：`node test/test-mutation.mjs --only=M89,M90,M91,M93,M95,M98,M99,M100,M102,M105,M109,M110,M112`

实测环境与完整性：

```
隔离自检：每子进程独立 DSH_TP_HOME = ✓（parent=(未设置)，child=…\dsh-tp-mutation-probe-InGrew）
临时工作目录：…\dsh-team-preflight-mutation-p7TVKx
基线（未变异副本）：21 套件全绿（test.mjs 1752/0、test-client 1523/0、badge-client 505/0、
  integration 464/0、plan-gate 419/0、command-dispatch 85/0、functional 21/0、late-service 12/0、
  agent-error 46/0、badge-sync 65/0、resume 56/0、tier-card 61/0、tier-command 93/0、tier-config 45/0 …）
→ 基线全绿，可以开始变异。
```

| 锚 | 收尾-2 报告目标 | 本工位结果 | 抓到套件 | 首条红点断言 |
|---|---|---|---|---|
| M89 | 树接线 B：卡片「计划结构：」短段装配被删 | **生效 / 1/1** | integration | §26.23b 卡片 segments 在「各路模型档：」行后追加「计划结构：」短树 |
| M90 | 树接线 C：卡片取数只读改读后即焚 | **生效 / 1/1** | integration | §26.23d 卡片取数只读不焚（批准仍在）且正文逐字相同 |
| M91 | 树接线 D：前导行常量漂移 | **生效 / 1/1** | integration | §26.23a 回执追加「计划结构（阶段-工位-模型档-依赖）：」+ 缩进树，位于末尾 |
| M93 | F2 N5b：check 三件套句被删 | **生效 / 1/1** | integration | §26.25a 两处提示同屏不矛盾（逐字三件套句） |
| M95 | F2 N3：tier 对账澄清前缀被删 | **生效 / 1/1** | integration | §26.25b 对账行含澄清前缀、旧子串与主行语义不变 |
| M98 | F3 B：括号三段式归位被关 | **生效 / 1/1** | plan-gate + command-dispatch | §11b.1-§11b.4 …等 14 条；dispatch §7.3/§7.4/§8.3/§8.4 …等 5 条 |
| M99 | F3 C：effort 单列归一被删 | **生效 / 1/1** | plan-gate + command-dispatch | §11b.4/§11c.6/§11c.10/§12a.3 …等 8 条；dispatch §7.3/§7.4/§8.3/§8.4 …等 5 条 |
| M100 | F3 D：退回「末段即 effort」旧猜法 | **生效 / 1/1** | plan-gate | §11e.1 N1 修复（裸括号不再猜 effort）；§11e.2 树不含 effort=deepseek-flash |
| M102 | F4 B：「依赖 阶段N 全部」展开被删 | **生效 / 1/1** | plan-gate + command-dispatch | §12a.5/§12a.6/§12a.8/§12a.9 …等 12 条；dispatch §8.1/§8.3/§8.4/§9.2 …等 6 条 |
| M105 | F5 B：撤销散文/旧写法行终止 | **生效 / 1/1** | plan-gate | §13c.1 散文行终止；§13d.1/§13d.2 旧写法行终止与零回归 |
| M109 | F6a G3：中文数字映射被删 | **生效 / 1/1** | plan-gate | §15e.1-§15e.4 …等 7 条 |
| M110 | F6a G1：结构推断不解锁 | **生效 / 1/1** | plan-gate | §15a.3/§15a.4/§15a.5/§15d.3 …等 10 条 |
| M112 | F6c 2：跨阶段入边被计入本阶段 | **生效 / 1/1** | plan-gate | §16e.1 跨阶段入边不影响本阶段并发度 → 2；§16e.2 解锁且上限 2 |

完整性核验：13 个变异全部「替换已生效（内容已改变）」+「还原：已写回原始内容，lib/ 指纹与初始一致；还原后复跑：全绿」（13/13 行命中）；插件目录污染检查全部通过（零失败标记）。

```
抓取率：13/13
退出码 0：全部变异被抓，测试网有效。
```

结论：收尾-2 未抽验的 13 条**全部有效**，无 0/1、无需剔除假锚。

### 2.3 全锚落点自扫（补充 `--check-anchors` 的盲区）

第一轮 P2-1 的教训是 `--check-anchors` 只校验「find 恰 1 次 + 替换后变化」，**不看落点是代码还是注释**。本工位独立写扫描器（`/tmp/a2b/scan-anchors.mjs`：用 vm 取出锚表纯数据字面量，逐条在源码定位唯一命中位置，再判定整串是否含代码行）：

```
锚表条目数：113
命中汇总：CODE-REAL=113 / ALL-COMMENT=0 / 异常=0 / 总数=113
find 首行落在注释行但整串含代码行（变异真实生效）：M1, M10, M30, M38
```

- 113 条 find 串**全部唯一命中**（无 0 命中、无多命中），且**整串都含至少一行代码**（无「整串落在注释里」的假锚）。
- 4 条首行是注释的锚逐条核对内容：M1（删 `mode='single'` + `concurrency=1`）、M10（`verdict = { block:false }`→`block:true`）、M30（`if (routes.length === 1)`→`if (false)`）、M38（整块 `mode.serial.dependentConflict` 注册删除）——替换串都改到代码，变异真实生效，非假锚。
- 新锚（M88-M113）落点抽样（行号取自本工位扫描）：M104 `workflow-plan.mjs:287`、M105 `:335`、M106 `:322`、M107 `plan-gate.mjs:354`、M108 `:564`、M109 `:315`、M110 `:714`、M111 `:521`、M112 `:503`、M113 `:524`，全部 CODE-REAL。

### 2.4 F5/F6a/F6b/F6c diff 静态扫描

#### 2.4.1 六硬约束合规

| 硬约束 | 结论 | 证据 |
|---|---|---|
| waterfall `next()` 恰一次 | 通过 | `lib/plan-gate.mjs` 全文 `next()` 仅两处：`:679` `return next()`（非 exit_plan_mode 直通）、`:680` `const result = await next()`（唯一出口）；`await next()` 在 try 之外，宿主异常**原样抛出**不被吞；`lib/workflow-plan.mjs` 零 `ctx`/`next`（纯函数）。F5/F6 未新增任何 waterfall 出口。 |
| 转义覆盖所有拼接点 | 通过（无新增拼接点） | F5/F6 新增代码**不产出任何 user-visible 文本**（grep `system-reminder` 在 plan-gate/workflow-plan 零命中；F5 只把树/节点喂给既有渲染，F6 只改路数判据与 source 枚举）。N4 的转义点（dispatch-gate `:219`）本轮实测仍有效（见 2.5 N4）。 |
| deepFreeze 兼容 | 通过 | F5/F6 全程只读 `exec.arguments?.plan`（`:690`），批准条目为新建普通对象；无 `exec.arguments` 写、无 `result` 原地改（全部 `return result`）。冻结语义回归网由 test.mjs `deepFreeze({...args})`（test-main-1:292）与 integration §24.21e「冻结结果也能附加（克隆而非原地改）」覆盖，均全绿。 |
| 可选服务 `ctx.get?.()` + try/catch | 通过 | 新增结构推断 `inferLanesFromWorkflowStructure` 全函数包 try/catch（`:441`/`:529`）；`parsePlanLaneIntent` 包 try/catch；批准分支整体在既有 try 内。无新增 `ctx.get` 调用点（workflow-plan 零 ctx）。 |
| PostToolDecision 只追加 | 通过 | 本批未改决策层注入；plan-gate 只写自身内存 Map（`planApprovals`/`planIntents`）。 |
| 共享任务板只读 | 通过 | 本批无任务板写入调用（F5/F6 diff 中 `agentTeams`/`listTasks` 零命中）。 |

#### 2.4.2 F5 四类终止判据：边界实测（紧贴写法 / 多层缩进 / 后续 bullet 标题）

探针：`/tmp/a2b/probe-behavior.mjs` 第 5.1 组（真实 `parsePlanWorkflow`）。

| 用例 | 实测 | 判定 |
|---|---|---|
| 紧贴写法：`- 工位A` 后紧跟 `阶段2：工位D`（无空行） | nodes = [A, D]（旧写法行自身解析，其后更深 bullet 不产节点） | 通过 |
| 缩进回退：同级非阶段 bullet `- 工位Z(强)` 后接更深 bullet | nodes = [A] | 通过 |
| 空行终止：`- 工位A` / 空行 / `  - 工位B：lib/b.mjs` | nodes = [A] | 通过 |
| 多层缩进：阶段行缩进 2、工位缩进 4 | nodes = [[A,1],[B,1]]（按缩进相对深度正确归属） | 通过 |
| 多层缩进：工位下挂孙项（缩进 4） | nodes = [A, 孙项：lib/a.mjs]（**残留通道**，F5 报告已声明；非本批新增） | P3 记录 |
| 后续章节标题写成更深 bullet（`  - 写入范围：` + `    - lib/a.mjs`，无空行） | nodes = [A, 写入范围：, lib/a.mjs]（**残留通道**，F5 报告 §5.1b 已声明；非本批新增） | P3 记录 |
| 后续章节顶格 bullet（indent 0，`- 写入范围：`） | nodes = [A]（缩进回退终止，不吞） | 通过 |
| 代码围栏内的 `- 工位B(强)` | 不被吃（围栏行非列表项） | 通过 |
| 阶段行与工位项之间插空行 | nodes = 0（F5 取舍：空行终止；结构推断随之 unparsed，方向安全） | 通过（F5 已声明取舍） |

另测两个 F4 遗留形态（**非本批引入**）：任务列表复选框 `  - [ ] 工位A(强)` → nodes = `["[", "[x]"]`（复选框被当成工位名，零警告）；引用块 `> - 阶段1` → 不识别、零节点零警告。前者是 F4 列表解析的遗留假节点通道，F5 四类终止判据不覆盖，记 P3-3（非新引入）。

#### 2.4.3 F6a 结构推断：边界实测（无并发标注 / 解析失败 / 多阶段 / 旧写法同号）

真实批准路径（`installPlanGate` + `readPlanApproval` + `isConcurrencyConfirmed`）实测：

| 形态 | lanes / source / 授权 | 判定 |
|---|---|---|
| 无并发标注（`- 阶段1（独立）` + 2 工位） | 1 / unparsed / false | 通过（不推断） |
| 疑似阶段行解析失败（`- 阶段2 并发`，G2 形态） | 1 / unparsed / false | 通过（整体 fail-closed） |
| 否定标签（`- 阶段1（无需并发）`） | 1 / serial / false | 通过（否定标签不授权） |
| `- 阶段1（不并发，串行）` | 1 / serial / false | 通过 |
| 阶段级依赖指向后续阶段（`依赖 阶段2 全部` 不可判定） | 1 / structure / false（推断 1 不授权） | 通过（方向安全） |
| 空行分隔两个阶段行（F5 交互） | nodes=3 / 2 / structure / true | 通过（F5 终止判据与结构推断不打架） |
| 阶段行与工位项之间插空行（F5 交互） | nodes=0 → 1 / unparsed / false | 通过（fail-closed） |
| 旧写法同号阶段（`- 阶段1（并发)` + `阶段1：工位C`） | 1 / unparsed / false | 通过（既有 fail-closed 保底，§16h.5 同款） |
| 两阶段均标并发（源 1 + 源 3） | 3 / structure / true / 上限 3 | 通过（取最大不累加） |

#### 2.4.4 F6b 中文数字与阶段序号护栏：边界实测（含本工位新发现）

| 输入 | `inferLanesFromPlan` 实测 | 判定 |
|---|---|---|
| `两路并发` / `并发两路` / `建议三路推进` / `四路并行` | 2 / 2 / 3 / 4 | 通过 |
| `两个文件` / `三、证据` | undefined / undefined | 通过（中文数字不脱离路数形态） |
| `阶段两路` / `阶段 两路` / `阶段两路并发` | undefined / undefined / undefined | 通过（护栏对中文数字生效） |
| `阶段2：两路并发` | 2 | 通过（N 前是冒号） |
| `阶段2 并发` / `阶段 2 并发` / `阶段2并发` | undefined ×3 | 通过（G2 封堵，与 §14 一致） |
| `阶段2：并发 3 路` / `阶段2 并发，实际并发 4 路` | 3 / 4 | 通过（只跳过阶段号，不吞真路数） |
| `2 并发` / `阶段2 3 路并发` | 2 / 3 | 通过（收紧不扩大化） |
| `第三阶段 并发 4 路`（中文阶段序数） | 4 | 通过 |
| `第一阶段 3 路并发` | **undefined**（HEAD 同文本 = 3） | **P3-1 新发现：护栏误伤（回归）**（见下） |
| `第二阶段 4 路并发` / `第 2 阶段 4 路并发` | **undefined / undefined**（HEAD = 4 / 4） | 同上（回归） |
| `第一阶段 3 个工位并发` | **undefined**（HEAD = 3） | 同上（回归） |
| `第一阶段 三路并发` | **undefined**（HEAD = undefined；F6a 新增的中文识别在此形态被护栏抵消） | 同上（非回归，但新能力被误伤） |
| `第一阶段：3 路并发` / `第一阶段，3 路并发` / `阶段一 3 路并发` / `第一阶段内 3 路并发` / `第一阶段并发 3 路` | 3 / 3 / 3 / 3 / 3 | 通过（有标点或额外字符隔开时不受影响） |

HEAD 对拍证据（`git show HEAD:lib/*.mjs` 导出到临时目录后 import 同一函数）：`第一阶段 3 路并发 → 3`、`第二阶段 4 路并发 → 4`、`第 2 阶段 4 路并发 → 4`、`第一阶段 3 个工位并发 → 3`、`阶段2 并发 → 2`（G2 修复前形态）、`两路并发 → undefined`（中文数字修复前）。即：阿拉伯数字的「第X阶段 + 空白 + 路数」是本轮**新引入的回归**；中文数字形态在 HEAD 本就不识别，故不构成回归，但 F6a 新增能力在该形态被护栏抵消。

**P3-1 根因（源码级）**：`lib/plan-gate.mjs:336-340` 的 `isStageOrdinalLaneNumber` 用 `/阶段\s*$/` 判 N 的紧邻前缀。`第一阶段 3 路并发` 中 N=3 的前缀是 `第一阶段 `，其末尾恰是「阶段」二字 → 被判为阶段序号而跳过；而该句真正的阶段序号是「一」，3 是路数。HEAD（F6b 前）同一文本 `Number.parseInt` 得 3，故本轮为**回归**。影响：批准 lanes=1 / unparsed → 不解锁并发（fail-closed，方向安全，不产生越权授权）。F6b 报告只覆盖了「`阶段2：并发 3 路`」「`阶段2 并发，实际并发 4 路`」两个边界，未覆盖「第X阶段 + 空白 + 路数」。修法建议（不在本工位实施）：把守卫条件改为「前缀以 `阶段` 结尾 **且** 该 `阶段` 之前紧邻字符不是序数成分（`第`/阿拉伯数字/中文数字）」时才跳过；或直接要求 N 紧邻阶段时再向回看一个字符判断是否「X阶段」形态。

#### 2.4.5 F6c 源节点计数：边界实测（跨阶段入边 / 自环 / 重复边）

| 形态 | 实测 lanes / source / 授权 | 判定 |
|---|---|---|
| 跨阶段入边（阶段2 两工位都 `依赖 A`（阶段1）） | 2 / structure / true / 上限 2 | 通过（跨阶段不扣减，与 §16e 一致） |
| 同阶段入边（`工位B 依赖 A`） | 1 / structure / false | 通过（扣减） |
| 自环 `工位A 依赖 A` + 独立 B | 2 / structure / true（解析器静默忽略自依赖，A 仍为源节点） | 通过（自环不制造入边；与既有「自依赖静默忽略」同口径） |
| 同阶段「依赖 阶段1 全部、A」（重复边：A→C 两次 + B→C） | 2 / structure / true（`Set` 去重，不重复计数） | 通过 |
| 阶段级自指（`- 阶段1（并发，依赖 阶段1 全部）`） | 源 0 → 1 / unparsed / false | 通过（F6c 报告未解决问题 5 已登记；方向安全） |
| 链 A→B→C + 独立 D | 2 / structure / true（源 A、D） | 通过 |
| 汇合 A→B、A→C + 独立 D | 2 / structure / true | 通过 |

#### 2.4.6 判据是否被顺手改动超出任务书范围

`git diff --numstat`：`lib/plan-gate.mjs` +277/-18、`lib/workflow-plan.mjs` +317/-23、`lib/tools.mjs` +75/-26（tools 属 F2/F3/F4 批次，已在第一轮审计）。逐 hunk 归因：

- `lib/plan-gate.mjs`：所有代码型 hunk 均为 F6a（结构推断区 `STRUCTURE_*`、`stageLabelMarksConcurrency`、`inferLanesFromWorkflowStructure`、`parsePlanLaneIntent` 的 structure 分支、批准分支解锁条件与 workflow 传入）、F6b（`CHINESE_LANE_NUMBERS` 之外的 `isStageOrdinalLaneNumber` + `firstExplicitLane` 跳过判据）、F6c（源节点计数函数体替换）。**既有判据未改**：`EXPLICIT_LANE_PATTERNS` 7 条正则一字未动、`SERIAL_PATTERNS` 未动、`firstSerialIndex` 未动、`readLive`/`rememberBounded`/`isApprovedPlanResult`/串行下调 `downscaleConcurrencyConfirmation` 未动。
- `lib/workflow-plan.mjs`：F5 只新增三处代码（`:286-290` 空行终止、`:332-336` 非列表行终止、`:432-433` M79 恢复为代码行）+ 注释；`:322-330` 的「缩进回退终止」是 F4 既有语义（F5 只补判据注释，未改行为）。`parseDepsTextOf`/`splitStageLine`/`parseBracketTierOf`/`resolveDepIdOf` 与节点 id/worker 语义未动。
- 未发现「借修 F5/F6 之名改其它判据」的形态；新增文本只出现在注释与新增常量（`STRUCTURE_*`、`CHINESE_*`），无既有文案改写。

#### 2.4.7 新增测试的 M54 型自证扫描

| 位置 | 形态 | 判定 |
|---|---|---|
| §13a.1-§13a.10（F5） | 冻结字面量节点 id 数组、字面量 edges、与「无后续章节」基线的深比较、树逐字 | 非自证 |
| §9.1-§9.8（F5，dispatch） | 字面量 `['A','B','终审工位']`、字面量边集、`expectedTree` 由「本地前缀常量 + 字面量树行」拼成；§9.8 两侧回执逐字相等 + §9.9 前置确认基线非空 | 非自证（§9.4 的 `STRUCTURE_PREFIX` 是生产常量，但同套件 §6.5 以**字面量**钉死该常量值，常量被清空必红；记 P3 备注，与第一轮 P3-8 同族） |
| §14/§15/§16 | 全部字面量期望（lanes/source/上限/授权布尔）与真实批准路径读回 | 非自证 |
| §13g（F5 元锚护栏） | ①读锚表 find 恰 1 次；②命中行是代码行；③临时副本施加同一变异后行为退化（4 目标依赖砍成 1） | **元护栏，非业务自证**；唯一 `includes(findText)` 是「在源码里找锚串」的必要手段，且第 ③ 步用行为退化兜底。记 P3 备注：该断言与锚表文本强耦合，锚串改写需同步 |
| 新增区块 `includes(` 全量扫描 | §13-§16 仅 4 处：`formatPlanWorkflowTree(...).includes(假工位字面量)`、`nodes.map(id).includes('B：lib/b.mjs')`、§13g 的 `includes('\\')` 与源码 `includes(findText)` | 无 `includes(生产常量)` 型自证 |

### 2.5 行为复验实测原文

#### 2.5.1 N1-N5（5/5 仍已修）

复验方式：本工位独立探针（`/tmp/a2b/probe-behavior.mjs`），直接 import 生产模块、构造真实 ctx/agent 走真实代码路径。

**N2（用户原文 golden）——通过**：

```
输入：计划结构： 阶段1：工位W1(magpie/auto/deepseek-flash·effort=max) 阶段2：工位W2(magpie/auto/glm-5.3-flashx·effort=max) 依赖 W1
nodes=2 / node ids=[W1,W2] / stages=[1,2] / edges=[{from:W1,to:W2}] / parseWarnings=[]
W2.provider=magpie / W2.model=auto/glm-5.3-flashx / W2.modelTier=glm-5.3-flashx / W2.effort=max / W2.deps=[W1]
树：
├─ 阶段1 · 1 个工位
│    └─ 工位W1（deepseek-flash · effort=max）
└─ 阶段2 · 1 个工位
     └─ 工位W2（glm-5.3-flashx · effort=max）  依赖 W1
```

**N1（树把 provider 含斜杠误标 effort）——通过**：

```
计划结构：\n阶段1：工位A(magpie/auto/deepseek-flash)
树 = └─ 阶段1 · 1 个工位
          └─ 工位A（magpie/auto/deepseek-flash · 模型默认）
是否残留 effort=deepseek-flash：false
旧斜杠三段 (deepseek/deepseek-chat/high) 仍归位：工位B（deepseek/deepseek-chat · effort=high）
```

**N3（check 三行自相矛盾）——通过**：

```
本次将使用：       magpie/auto/glm-5.3-flash / effort=max（继承主代理）
派发 effort：      effort=max（继承主代理）
tier 对账：        主行未计入 tier 绑定；实际派发：按 tier 绑定档执行将用 effort=high
```

**N4（回执模型档行未转义）——通过**：

```
恶意输入回执行：本次派发模型档：magpie<\/system-reminder>/auto/x<\/system-reminder> · effort=max<\/system-reminder>（手动指定）
残留原样闭合标签：false
正常输入逐字：本次派发模型档：magpie/auto/deepseek-flash · effort=max（继承主代理）
```

**N5（两件套与三件套互斥）——通过（两处同款句、各恰一次）**：

```
inject 跳过提示原文：
<system-reminder>
[team-preflight] 本路界面选择（magpie/auto/deepseek-flash）未生效：该派发工具实例不支持模型选择（schema 无 provider/model 字段），实际路由由实例配置决定。如需按界面选择派发，请用标准 subagent 工具并显式传 provider/model；请同时传 reasoning_effort（官方路由变化规则会清除 effort）。
</system-reminder>

check 固化警示行：
  • 本会话存在路由固化的派发实例：subagent_glm（参数不可覆盖，界面选择对其无效）——派发实现工位请用标准 subagent 工具并显式传 provider/model；请同时传 reasoning_effort（官方路由变化规则会清除 effort）
```

#### 2.5.2 F4 两条用户裁决仍成立——通过

裁决 a（Markdown 列表树）：列表写法 `nodes=3 / edges=[A→终审工位, B→终审工位] / 终审工位.deps=[A,B]`；树逐字：

```
├─ 阶段1 · 2 个工位
│    ├─ 工位A（deepseek-flash · effort=max）
│    └─ 工位B（qwen4-max · effort=high）
└─ 阶段2 · 1 个工位
     └─ 终审工位（glm-5.3 · effort=max）  依赖 A、B
```

且与语义等价旧写法 `nodes/edges/warnings` 深比较相等、树逐字相同。裁决 b（括号只写模型档）：契约句含「括号内只写模型档（provider/model·effort=xx），不写其它说明」；含「批准后回执将展示阶段-工位-依赖树」且不含旧词「依赖表」；种子行携带契约句。

#### 2.5.3 F5 完整计划书（含后续 bullet 章节）无假节点——通过

```
输入：计划结构段（阶段1（并发）2 工位 + 阶段2（复核，依赖 阶段1 全部）1 工位）
      + 空行 + 「写入范围：」两个缩进 bullet + 「验收标准：」两个缩进 bullet + 「风险：」一个缩进 bullet
nodes=3（[A,B,终审工位]） / stages=[1,1,2] / edges=2 / parseWarnings=[]
与「仅结构段」基线 nodes/edges/warnings 深比较相等：true
树与基线逐字相同：true
树：
├─ 阶段1 · 2 个工位
│    ├─ 工位A（deepseek-flash · effort=max）
│    └─ 工位B（qwen4-max · effort=high）
└─ 阶段2 · 1 个工位
     └─ 终审工位（glm-5.3 · effort=max）  依赖 A、B
```

#### 2.5.4 授权链端到端 7 组（真实 installPlanGate + readPlanApproval + 真实并发闸）

| # | 计划正文（列表写法） | 批准 lanes / source | isConcurrencyConfirmed / limit | 真实闸第 2 路 | 判定 |
|---|---|---|---|---|---|
| 1 | `- 阶段1（并发）` + 工位A、B 独立 + `- 阶段2（复核）` + 工位C | **2 / structure** | **true / 2** | **放行**（无拦下） | 符合 |
| 2 | `- 阶段1（并发）` 链式 `工位A → 工位B → 工位C` | **1 / structure** | **false / undefined** | **被拦** | 符合 |
| 3 | `- 阶段1（并发）`：`工位A → 工位B` + `工位C` 独立 | **2 / structure** | **true / 2** | — | 符合 |
| 4 | `计划：阶段2 并发推进` | **1 / unparsed** | **false / undefined** | — | 符合（不认阶段序号） |
| 5 | `计划：两路并发推进` | **2 / explicit** | **true / 2** | — | 符合（中文数字） |
| 6 | `计划：阶段两路推进` | **1 / unparsed** | **false / undefined** | — | 符合（阶段护栏对中文数字生效） |
| 7 | `计划：并发 3 路执行` + 结构 2 工位 | **3 / explicit** | **true / 3** | — | 符合（显式优先于结构） |

第 2 组真实闸拦截文案原文（证明端到端确实被拦而非仅数字变化）：

```
并发派发被拦下：本会话本轮尚未确认并发方案。检测到本会话本轮已有 1 路派发在进行中（已启动的子代理 + 正在启动的派发），本次派发会让本轮并发数增加。
请先调用 suggest_concurrency 把并发方案（几路 / 分几批 / 模型档）交给用户确认。
注意：subagent 启动后立即返回，但子代理仍在后台运行——本轮内逐条重发同样会被本闸拦下；串行派发（等前一个结束再派下一个）不受影响。
本闸只统计本轮（同一轮 turn 内 start 或正在启动）的并发：上一轮的遗留子代理不计入本轮，所以新一轮的单路派发不会被拦；单个 run 超时（end 丢失）后会被自动回收，无需重启。
```

第 1 组真实闸第 2 路放行（`blocked=false, message=null`），与 F6a 报告 §2.2 一致。

探针总计：行为主探针 **93 通过 / 0 失败**（`/tmp/a2b/probe-behavior.mjs`）；补充边界探针 **16 通过 / 0 失败**（`/tmp/a2b/probe-extra.mjs`）。

---

## 三、文件

### 3.1 只读清单（本工位已读/已核对，未改一字）

`reports/audit-verify-code.md`、`reports/fix-close-2-anchors.md`、`reports/fix-f5-list-terminator.md`、`reports/fix-f6a-auth-structure.md`、`reports/fix-f6b-auth-inflation.md`、`reports/fix-f6c-source-count.md`、`reports/fix-f4-md-tree.md`（复核口径）；`lib/plan-gate.mjs`、`lib/workflow-plan.mjs`、`lib/tools.mjs`、`lib/inject.mjs`、`lib/dispatch-gate.mjs`、`lib/gate.mjs`、`lib/gate-state.mjs`、`lib/concurrency.mjs`、`lib/completion.mjs`；`test/test-mutation.mjs`、`test/test-plan-gate.mjs`、`test/test-command-dispatch.mjs`、`test/test-integration.mjs`、`test/test-main-1.mjs`、`test/support.mjs`、其余 17 个套件（仅运行，不改）；`AGENTS.md`、`.gitignore`。

### 3.2 写入清单

| 文件 | 改动 |
|---|---|
| `reports/audit-verify-code-2.md` | 本报告（新建） |

仓库内未执行任何写操作。探针脚本与扫描器全部在系统临时目录：`/tmp/a2b/run-suites.mjs`（套件复跑）、`/tmp/a2b/only13.log`（13 锚复跑日志）、`/tmp/a2b/scan-anchors.mjs`（113 锚落点扫描）、`/tmp/a2b/probe-behavior.mjs`、`/tmp/a2b/probe-extra.mjs`（行为复验）。工作区 `git status` 中 `lib/`、`docs/` 等改动清单与开工时逐项一致（无本工位新增/修改）。

---

## 四、决策

1. **「F5/F6a/F6b/F6c 是否引入新 bug」判定：引入 2 项，均 P3；P1=0、P2=0。**
   - **P3-1（F6b，fail-closed）**：阶段护栏在 N 的紧邻前缀以「阶段」结尾时跳过，误伤「第X阶段 + 空白 + 路数」写法（`第一阶段 3 路并发` 等 6 个变体实测全部 undefined；HEAD 同文本为 3/4）。方向安全（只少授权、不多授权），契约句推荐写法（`并发 N 路`）不受影响；定 P3。若 lead 认为该写法常见，可升 P2 并做最小修（修法见 2.4.4）。
   - **P3-2（F6a，fail-open）**：阶段标签「含『并发』子串且否定前缀未命中」即视为并发标注，`- 阶段1（并发问题排查）` 这类复合词标签会被当作并发意图并授权 2 路（实测 `2 / structure / true`）。需要特定标签措辞 + 该阶段 ≥2 源节点才触发；定 P3，建议后续把判据收紧为「标签里的『并发』须是独立词（前后为标点/括号/空白或整段）」。
   两项都不阻塞本批主链路、都不改变「显式路数优先」与「不越权授权」的总方向（P3-1 少授权、P3-2 已有阶段「并发」字样作为弱信号）。
2. **基线对账判定：通过。** 六大主套件与 lead 表逐位一致，22 个套件全部 exit 0；增量算术逐位自洽（+29/+27/+39/+33、+12），既有区块断言条数与第一轮记录相同（§11=29、§12=30、§7=6、§8=7），证明 F5/F6 四批只追加、未偷改既有断言。
3. **锚判定：数字与有效性双通过。** 113/113；收尾-2 未抽验的 13 条补抽 **13/13**、退出码 0；全锚落点自扫 **113 条全部唯一命中且为代码行**（0 假锚），M79 假锚已恢复（`workflow-plan.mjs:432` 代码行）。
4. **静态扫描判定：通过。** 六硬约束全过；F5 四类终止判据在其声明的支持面内正确（紧贴/多层缩进/后续顶格章节均通过，残留通道是 F4 遗留且 F5 已声明）；F6a 结构推断对无并发标注/解析失败/旧写法同号全部 fail-closed；F6b 阶段护栏对阿拉伯与中文数字一致生效；F6c 源节点计数对跨阶段入边（不扣减）、自环（解析器忽略自依赖，不制造入边）、重复边（Set 去重）方向均安全；判据未被顺手改动出任务书范围；新增测试无 M54 型完全自证。
5. **行为复验判定：通过。** N1-N5 5/5 已修（含用户原文 golden 逐字）；F4 两裁决仍成立；F5 完整计划书零假节点且与基线逐项相等；授权链 7 组端到端（含真实并发闸第 2 路放行/拦截）全部与任务书要求一致。
6. **提交建议：GO（无阻塞项）。** P3-1/P3-2 建议入 TODO（或由 lead 指定同批最小修）；P3-3（F4 复选框假节点）等残留项属既有缺口，不构成本批拒绝理由。上一轮 P1-1（列表区终止缺失）与 P2-1（M79 假锚）均已在 F5 修复并由本工位独立验证（含 13 锚与行为探针）。

---

## 五、未解决问题

1. **P3-1 的修法取舍需 lead 定夺**：`isStageOrdinalLaneNumber` 目前只看「前缀以阶段结尾」。修法候选：① 追加序数成分判断（前缀中「阶段」前紧邻 `第`/数字/中文数字 → 不跳过）；② 仅当 N 与「阶段」之间无其它汉字时才算阶段序号（当前已是「允许空白」，但「第一阶段」的「阶段」仍紧邻 N 前的空白）。两种都会改变 §14 既有断言面，需先定口径再动测试。
2. **P3-2 的判据收紧口径未定**：标签里「并发」是独立词还是子串，取决于契约句如何引导用户写标签（当前契约句只示 `（标签）`）。若要收紧，建议同步在契约句里写明「阶段标签写『并发』表示并发执行」，避免用户把「并发问题排查」这类描述写进标签。
3. **F6c 的「源节点数」是最大并发度下界而非精确值**：链长更复杂的 DAG（分支汇合后再分叉）会被低估（F6c 报告未解决问题 1 已声明）；低估方向安全，但若 lead 要求「尽量贴近真实并发度」，需改为更精细的层级分析（会扩大改动面，不建议本批做）。
4. **F5 残留假节点通道 2 类**（本工位实测补充，非本批引入）：① 后续章节标题写成比阶段行更深的 bullet（F5 报告 §5.1b 已声明）；② 任务列表复选框 `- [ ] 工位A` 被解析成工位名 `[`（A2 与 F5 均未覆盖，属 F4 列表解析遗留）。两者都需要「工位项形态白名单」才能根治，而白名单会误伤合法工位名（F5 决策 1 已论证），建议入 TODO 与契约句口径一起议。
5. **`--check-anchors` 的「注释落点」盲区仍在机制层**（P2-1 根因）：本工位用自写扫描器补了全锚核验（113/113 代码行），但脚本本身仍不查落点；F5 只以 §13g 护栏覆盖 M79 一个锚。建议后续把「整串落在注释 → 报错」提升到 `--check-anchors` 本身（一次性覆盖全部 113 锚）。
6. **锚数 113 的派生文档未同步**（本批收尾事项，非本工位写域）：AGENTS.md 第九节、update.md 变更日志、TODO.md 及 `scripts/pre-commit.mjs` 相关数字是否已从 87 更新到 113，需 lead 在合并批次统一核对；本报告只确认实测数字为 113。
7. **`test/` 与 `scripts/` 在 `.gitignore`**（既有 J5）：本报告对 F5/F6 测试改动的「只追加」结论依赖「断言条数逐区块统计 + 既有区块条数与第一轮记录一致 + 行为复验」三重间接证据，无法给出测试文件逐字 diff；若要求逐字证据，需先解决测试资产入库策略。
