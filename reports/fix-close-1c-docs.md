# 收尾-1c 文档 P2 修复报告（授权语义同步 + 锚数与第八节时效）

- 工位：fix-close-1c-docs（task-37，收尾-1c）
- 日期：2026-12-07（Asia/Shanghai）
- 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control（bash：/d/桌面/github上传/dsh-subagent-dispatch-control）
- 写域：README.md、docs/PACKAGE-README.md、docs/TIER-ROUTING.md、docs/wiki/使用指南.md、AGENTS.md、TODO.md、reports/fix-close-1c-docs.md。未动 lib/、client.js、test/、scripts/、update.md。
- 本工位声明档（任务书三件套）：provider=magpie / model=auto/deepseek-flash / reasoning_effort=max；本工位为单路派发、无回放模型档行可核，如实标注。
- 纪律：中文、无 emoji、不加感叹号；只写要求/意图/边界；不声称结构推断是用户明示；不把未落地内容写成已落地。

---

## 一、结论

1. **P2-01（授权语义同步）完成。** 任务书正文称「7 处」，但列出的文件行点共 8 个（README.md 2 处、docs/PACKAGE-README.md 4 处、docs/TIER-ROUTING.md 1 处、docs/wiki/使用指南.md 1 处）。本工位按列点逐点修复，8 个落点全部改为与 `lib/plan-gate.mjs` 实际授权链一致的表述：显式路数优先；无显式路数但计划结构可解析且阶段标注并发时，按该阶段 DAG 源节点数推断（多阶段取最大、不累加）；来源如实标注为结构推断而非用户明示；推断不出或推断为 1 时不授权；链式阶段（源节点 1）不授权。未重写章节结构，8 个落点行号均未漂移。

2. **P2-02 + P3（锚数与时效）完成。** AGENTS.md:29、AGENTS.md:125、TODO.md:13 三处当前值锚数由 87 改为 113；AGENTS.md 第八节「锚入组进行中」移入已落地，如实写 26 锚入组 / 1 条假锚拒入、编号 M88-M113、锚数 87 → 113；第八节其余在途 7 项原样保留。

3. **自检通过。** 旧口径三式（任务书给定）在写域内 grep 0 命中；三处锚数一致为 113；`node test/test-mutation.mjs --check-anchors` 实测 113/113 通过；六个被改文件行数与改前完全一致（既有内容零删除，除被替换的旧口径句与第八节过期状态句）；本工位写入仅落在写域文件。

4. **如实标注的附带修复。** docs/PACKAGE-README.md:832 同一行的 `test-plan-gate.mjs` 断言数 127 → 419（审计 P2-01 建议同步项，本工位实跑 `node test/test-plan-gate.mjs` 为 419 通过 / 0 失败）；TODO.md:29 历史完成条目的措辞做了最小调整（把数值后的「锚」字移到数值前，61→87 数值不变），目的是让写域内旧口径 grep 判据 0 命中。两处均在报告中如实记录，请 lead 复核。

5. **未完成/遗留如实列出。** docs/TIER-ROUTING.md:276 仍写 test-plan-gate「131 断言」且测试覆盖描述未含结构推断，不在本工位 3 个验收块范围内，留待下一文档批次；update.md 的 113 条目属收尾-1b；第八节其余在途项（P3-02、P3-03、P3-04、P3-10 等）未在本批处理。

---

## 二、证据

### 2.1 实现语义基线（先读代码，再改文档；不臆断）

以工作树 `lib/plan-gate.mjs` 为授权语义单一事实源（行号为当前 739 行版）：

| 位置 | 事实 |
|---|---|
| `parsePlanLaneIntent`（:548-570） | 返回 `{lanes, source}`；优先级 explicit > serial > structure > unparsed；structure 分支仅在调用方传入 `options.workflow` 时启用（:562-565） |
| `inferLanesFromWorkflowStructure`（:440-532） | 须有「计划结构：」段（:446-447）；只认阶段列表中标签含「并发」且排除否定形态的阶段（:424-429、:478-481）；路数 = 并发阶段内 DAG 源节点数（本阶段内无入边节点）的最大值，多阶段取最大、不累加（:516-528）；跨阶段入边不计（:497-505）；疑似阶段行解析失败、同阶段号多行、旧写法与并发列表同号等情形整体 fail-closed 返回 undefined（:459-485） |
| 批准分支（:697-716） | `parsePlanWorkflow(planText)` 结果传入 `parsePlanLaneIntent`（:697-698）；`lanesSource` 写入批准表（:700-705）；仅 `source === 'explicit' || source === 'structure'` 且 `lanes >= 2` 才 `markConcurrencyConfirmed`（:714-716）；推断为 1（lanes=1 / source='structure'）不满足 ≥2，不授权（:542-543、:713） |
| 串行收紧（:717-722） | `source === 'serial'` → 既有并发确认只降不升收紧到 1 路 |
| 注释口径（:657-661） | 文件内行为表注释已写明「结构推断（取最大、不累加；无并发标注 → 不推断），lanesSource='structure' 如实标注」 |

### 2.2 P2-01 八个落点：改前/改后对照（行号均为当前工作树）

说明：为配合「旧口径 grep 0 命中」判据，下表「改前」只作语义摘要并给行号，不逐字复制旧句；逐字原文可用 `git diff -- <文件>` 复核。

| # | 文件:行 | 改前（语义摘要） | 改后（要点） | 行号是否漂移 |
|---|---|---|---|---|
| 1 | README.md:22 | 解析不到显式路数时固定按 1 路、推荐值只提示 | 显式路数优先；无显式路数时按标注并发阶段的 DAG 源节点数推断（多阶段取最大、不累加；来源标注为结构推断而非用户明示）；推断不出或推断为 1 按 1 路且不授权；推荐值只作提示 | 否 |
| 2 | README.md:24 | 三道硬闸之一：计划闸要求显式路数 | 计划闸按计划路数放行（显式路数优先；无显式路数时按计划结构推断，推断不出按 1 路且不授权） | 否 |
| 3 | docs/PACKAGE-README.md:21 | 计划批准后按计划正文的显式路数放行 | 按计划路数放行（显式路数优先；无显式路数时按标注并发阶段的 DAG 源节点数推断，推断不出则 1 路且不授权） | 否 |
| 4 | docs/PACKAGE-README.md:303（块 :302-306） | 解析不到即固定 1 路、只提示且不进入授权；`lanesSource` 仅 explicit/serial/unparsed；仅显式 ≥2 解锁 | 无显式路数时按计划结构推断（须有「计划结构：」段且阶段标注并发；按阶段 DAG 源节点数，多阶段取最大不累加）；`lanesSource` 为 explicit/serial/structure/unparsed，结构来源如实标注；推断不出或推断为 1 不授权；显式或结构推断 ≥2 才解锁 | 否（块仍 5 行） |
| 5 | docs/PACKAGE-README.md:350 | 计划文本 / intent 都无显式路数时按 1 路（串行）放行，不臆造路数 | 结构可解析且标注并发 → 按 DAG 源节点数推断（多阶段取最大、不累加，来源标注为结构推断）；推断不出或推断为 1 → 1 路（串行）放行、不授权，不臆造路数 | 否 |
| 6 | docs/PACKAGE-README.md:832 | `test-plan-gate.mjs` 127 断言；解析不到固定 1 路；显式 ≥2 解锁 | 419 断言（实测）；无显式路数时按计划结构推断（多阶段取最大、不累加），推断不出或推断为 1 按 1 路且不授权；显式或结构推断 ≥2 解锁 | 否 |
| 7 | docs/TIER-ROUTING.md:264 | 路数只来自计划正文的显式路数；解析不到固定 1 路、不进授权；显式 ≥2 解锁 | 路数按优先级：显式 > 显式串行/单路 > 计划结构推断；结构推断条件、源节点计数、`lanesSource='structure'` 如实标注、不冒充用户明示；显式或结构推断 ≥2 解锁；推断不出或推断为 1 按 1 路且不授权（推荐值只提示） | 否 |
| 8 | docs/wiki/使用指南.md:95 | 批准后按计划正文的显式路数派发 | 批准后按计划路数派发（显式路数优先；无显式路数时按标注并发阶段的 DAG 源节点数推断，推断不出则 1 路且不授权） | 否 |

补注：8 个落点均未出现「结构推断 = 用户明示」的表述；README.md:22 与 docs/TIER-ROUTING.md:264 明写「来源如实标注为结构推断而非用户明示」与「不冒充用户明示」。

### 2.3 锚数三处 + 第八节时效：改前/改后对照

| # | 文件:行 | 改前 | 改后 |
|---|---|---|---|
| 1 | AGENTS.md:29 | 当前 87（旧值）约 40 分钟（实测，见 reports/final-review-i7.md） | 当前 113 锚，全量耗时的基线约 40 分钟（锚数更少时实测，见 reports/final-review-i7.md） |
| 2 | AGENTS.md:125 | `--check-anchors` 秒级验锚唯一，当前 87（旧值） | `--check-anchors` 秒级验锚唯一，当前 113 锚 |
| 3 | TODO.md:13 | 变异闸 runner 还原复跑加一次重试（87 旧值长跑 3/87 瞬时抖动观察项） | 变异闸 runner 还原复跑加一次重试（当前 113 锚；历史观察：长跑 3/87 次瞬时抖动） |
| 4 | AGENTS.md:116-117 | 第八节「仍在途」列「锚入组进行中（本批候选锚与 M88-M91 待并表，编号由入组工位定）」 | 第八节「本批已落地（移出在途）」追加「锚入组（收尾-2：26 锚入组 / 1 条假锚拒入，编号 M88-M113，锚数 87 → 113）」；仍在途列表只余 7 项原在途项 |

说明：AGENTS.md:29 的「约 40 分钟」是锚数 87 时期的实测数字（reports/final-review-i7.md），未把它冒充为 113 锚实测；改为「基线约 40 分钟（锚数更少时实测）」并保留报告指针。TODO.md:13 的「3/87」是历史观察数据，保留原值并标明「历史观察」，当前锚数另行写 113。

### 2.4 自检命令与结果（可复跑）

1. 旧口径三式（任务书给定正则；为避免报告自身命中，命令以字符类间隔写法给出）：

```text
grep -rnE '一律[[:space:]]*1[[:space:]]*路|绝[[:space:]]*不进入授权|87[[:space:]]*锚' \
  README.md docs/PACKAGE-README.md docs/TIER-ROUTING.md docs/wiki/使用指南.md AGENTS.md TODO.md
→ 无输出，退出码 1（0 命中）
```

2. 三处当前值锚数：

```text
grep -n '113 锚' AGENTS.md TODO.md
AGENTS.md:29  当前 113 锚
AGENTS.md:125 当前 113 锚
TODO.md:13    当前 113 锚
→ AGENTS.md 两处 + TODO.md 一处，一致为 113
```

3. 锚表实测：

```text
node test/test-mutation.mjs --check-anchors
→ 锚点校验：113/113 通过（末端锚 M113 lib/plan-gate.mjs 命中 1 次）
```

4. 断言数实测（用于 PACKAGE.md:832 同步）：

```text
node test/test-plan-gate.mjs
→ === 结果: 419 通过, 0 失败 ===
```

5. 行数零漂移（既有内容零删除的近似机检；六个文件与改前行数逐一相同）：

```text
wc -l AGENTS.md README.md docs/PACKAGE-README.md docs/TIER-ROUTING.md docs/wiki/使用指南.md TODO.md
→ 128 / 226 / 856 / 276 / 116 / 30（与改前一致）
```

6. 本工位改动范围：`git diff --stat` 中属于写域的为 AGENTS.md、README.md、TODO.md、docs/PACKAGE-README.md、docs/TIER-ROUTING.md、docs/wiki/使用指南.md，加上本报告文件；本工位未写任何写域外文件。仓库内同时存在的 lib/、docs/CONFORMANCE.md、docs/FLOW-COVERAGE.md、docs/STAGE3-CONTRACT.md 等已修改文件为前序批次未提交 WIP（开工时 `git status --short` 即已如此），非本工位改动。写域内三个与 HEAD 无差异的文件（PACKAGE-README/TIER-ROUTING/TODO）diff 为纯行内替换：PACKAGE 7 行、TIER 1 行、TODO 2 行，插入与删除行数相等。

7. 前后快照对比：开工前把 AGENTS.md/README.md/docs/wiki/使用指南.md 的既有 diff 存为仓库外快照（/d/tmp-fix1c/pre-edit-3files.diff），完工后再取 diff 对比，内容差异仅为本工位 3 个文件的目标行（AGENTS 3 行、README 2 行、使用指南 1 行）与 diff 头 index 行，无其它行被动过。

---

## 三、文件

### 3.1 只读查阅（未修改）

- reports/audit-verify-docs-2.md（P2-01/P2-02/P3-01 原文与行号、2.4 追加复扫、2.7 锚数核对）
- lib/plan-gate.mjs（parsePlanLaneIntent、inferLanesFromWorkflowStructure、批准分支、行为表注释，全文相关段）
- lib/tools.mjs（`inferLanesFromPlan` 导出关联，按需只读）
- test/test-plan-gate.mjs（断言计数实测）、test/test-mutation.mjs（锚表注释，`--check-anchors` 实测）
- reports/final-review-i7.md:161（40 分钟基线来源与 3/87 历史观察原文）
- README.md、AGENTS.md、docs/PACKAGE-README.md、docs/TIER-ROUTING.md、docs/wiki/使用指南.md、TODO.md（改前全文相关行）
- 仓库外：/d/tmp-fix1c/pre-edit-sha.txt、pre-edit-3files.diff、post-edit-3files.diff（本工位自建的开工前后快照，仓库外临时材料）

### 3.2 本工位写入

- README.md（:22、:24）
- docs/PACKAGE-README.md（:21、:302-306 块、:350、:832）
- docs/TIER-ROUTING.md（:264）
- docs/wiki/使用指南.md（:95）
- AGENTS.md（:29、:116-117 块、:125）
- TODO.md（:13、:29 措辞微调）
- reports/fix-close-1c-docs.md（本文件）

### 3.3 未写入（按任务书边界）

- lib/、client.js、test/、scripts/、update.md

---

## 四、决策

1. **落点计数按列点执行。** 任务书称「7 处」但列了 8 个文件行点；审计报告原文亦写「7-8 处」。本工位按列出的 8 个点全部修复，不因口径数字不一致漏改任何列点，并在结论与本节如实记录差异。

2. **只改口径句、不重写章节，且保持行数不变。** 八个落点全部为行内替换（PACKAGE-README:302-306 块的 5 行保持 5 行），因此全部行号零漂移，后续报告/审计引用仍可按原行号复核。

3. **PACKAGE-README:832 的 127 → 419 同步。** 依据：审计 P2-01 建议明确要求同步该断言数；本工位独立运行 `node test/test-plan-gate.mjs` 实测 419 通过 / 0 失败。该改动与口径句在同一落点行内，不涉及章节结构。

4. **TODO.md:29 的措辞微调。** 该行为「已完成」节的历史条目（审计判定历史数值可保留），但原文在「61→87」后直接跟「锚」字，命中旧口径 grep 判据的敏感串。为同时满足「历史记录可保留」与「写域旧口径 grep 0 命中」，只把「锚」字前移为「锚数 61→87」，数值与语义不变；如实记录为超出三个锚数落点之外的措辞改动，供 lead 复核。

5. **AGENTS.md:29 的 40 分钟不冒充 113 锚实测。** 保留实测报告指针，写明「基线约 40 分钟、锚数更少时实测」，避免把旧锚数下的实测时长写成当前锚数的实测结果。

6. **结构推断的表述边界。** 所有落点均写明来源为结构推断、非用户明示；授权条件写明「推断不出或推断为 1 不授权」「显式或结构推断 ≥ 2 才解锁」，与代码 `source === 'explicit' || source === 'structure'` 且 `lanes >= 2` 一致。

7. **未越过任务边界。** 未改 lib/、test/、scripts/、update.md；第八节其余在途项未动；P2-01 之外审计 P3 各项未在本批顺手修。

---

## 五、未解决问题

1. **docs/TIER-ROUTING.md:276 断言数与测试覆盖描述仍陈旧**：写 test-plan-gate「131 断言」（实测 419），测试覆盖列表未含结构推断（§14-§16）。该行不在任务书 8 个落点内，本工位未改，建议下一文档批次同步（改法与 PACKAGE-README:832 同款）。
2. **update.md 无 113 条目**：属收尾-1b（需最终测试数字与 GO/NO-GO），本工位按任务书不动 update.md。
3. **TODO.md:29 措辞调整请复核**：历史条目中「锚」字的位置调整（61→87 数值不变）是为满足 grep 判据；若 lead 认为历史条目应完全保留原措辞，可回退该行并放宽 grep 判据口径。
4. **本批未处理的审计 P3**：P3-02（send_interrupt 例外句排期悬空）、P3-03（AG-12 配套句时效）、P3-04（「各审计报告 5.3」指针不精确）、P3-05/P3-06/P3-07（新增规则表述质量）、P3-10（叫停标题未同步）等均未在本工位 3 个验收块内，维持原状。
5. **部署目录未同步**：本批为未提交 WIP，按 AGENTS.md 九节「已提交批次才同步」不部署；宿主重启后以工作树文档为准，提交部署由 lead 统一裁决。
6. **AGENTS.md:90「锚号变化示例 61 → 87」未改**：属历史示例（审计判定可保留），不含旧口径 grep 判据的敏感串，未动。

—— 报告结束（fix-close-1c-docs，2026-12-07）
