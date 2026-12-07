# 收尾-2 变异锚入组报告（task-34）

工位：fix-close-2-anchors（子代理，显式 provider=magpie / model=auto/deepseek-flash / reasoning_effort=max）
批次：收尾-2 变异锚入组（27 条候选去重入表 + 定点红抽验）
日期：2026-12-07
写域：test/test-mutation.mjs、reports/fix-close-2-anchors.md（未动 lib/、client.js、其它测试、AGENTS.md、TODO.md、update.md）

## 一、结论

1. 本批 27 条候选去重后**入组 26 条**（M88-M113），锚总数 **87 → 113**；未入组 1 条（F6a「maxWorkers 累加而非取最大」，见第四节与第五节）。
2. 入组流程全部走完：find 串在目标文件 grep 恰好命中 1 次、变异落在代码行（非注释假锚）、replace 后目标文件 `node --check` 合法、编号从 M88 连续续编不撞号。
3. `node test/test-mutation.mjs --check-anchors` → **锚点校验：113/113 通过**。
4. 定点红抽验 **13 条**（覆盖 8 个来源工位各 ≥1 条）→ **抓取率 13/13，退出码 0**（基线 21 套件全绿；插件目录污染检查全部通过）。
5. 既有 M1-M87 一字未改：`diff` 对比入组前备份为**纯新增 338 行、删除 0 行**（test/ 在 .gitignore 内，git 视角无法直接 diff，故用入组前备份核对，见证据 2.4）。

## 二、证据

### 2.1 入组清单（26 条）

| 锚号 | 来源工位 | 文件 | 变异对象 | 定点红结果 |
| --- | --- | --- | --- | --- |
| M88 | 树接线 | lib/tools.mjs | 回执树段装配删除（planStructureSection 置空） | 抽验 1/1，退出码 0；test-integration 红 §26.23a |
| M89 | 树接线 | lib/tools.mjs | 卡片「计划结构：」短段装配删除 | 未抽验；来源工位实测 test-integration 458/1 红 §26.23b |
| M90 | 树接线 | lib/tools.mjs | 卡片取数 readPlanApproval → consumePlanApproval（只读改读后即焚） | 未抽验；来源工位实测 458/1 红 §26.23d |
| M91 | 树接线 | lib/tools.mjs | 前导行常量 PLAN_STRUCTURE_TREE_PREFIX 漂移 | 未抽验；来源工位实测 458/1 红 §26.23a（字面量 + 常量双锁） |
| M92 | F2 | lib/inject.mjs | inject 跳过提示三件套句删除 | 抽验 1/1，退出码 0；test-integration 红 §26.25a |
| M93 | F2 | lib/tools.mjs | check 参数说明三件套句删除 | 未抽验；来源工位实测 test-integration 463/1 红 §26.25a |
| M94 | F2 | lib/dispatch-gate.mjs | 回执行 escapeSystemReminder 转义删除 | 抽验 1/1，退出码 0；test-integration 红 §26.25c |
| M95 | F2 | lib/tools.mjs | tier 对账澄清前缀 TIER_RECONCILE_CAVEAT 置空 | 未抽验；来源工位实测 463/1 红 §26.25b |
| M96 | F2 | lib/tools.mjs | 契约句「依赖树」回退「依赖表」 | 抽验 1/1，退出码 0；test-integration 红 §26.25d、test-plan-gate 红 §5g.1e2 |
| M97 | F3 | lib/workflow-plan.mjs | 单行多阶段切分 splitStageLine 调用删除 | 抽验 1/1，退出码 0；test-plan-gate 红 §11a.1/§11a.2/§11a.3/§11a.5，test-command-dispatch 红 §7.1/§7.3/§7.4 |
| M98 | F3 | lib/workflow-plan.mjs | 括号三段式归位关闭（explicit 置 null） | 未抽验；来源工位实测 plan-gate 252/8、dispatch 64/2（§7.3、§7.4） |
| M99 | F3 | lib/workflow-plan.mjs | effort 单列归一删除（tier.effort 不再赋值） | 未抽验；来源工位实测 plan-gate 257/3（§11b.4、§11c.6、§11c.10）、dispatch 64/2 |
| M100 | F3 | lib/tools.mjs | 退回「末段即 effort」旧猜法（去掉词表判据） | 未抽验；来源工位实测 plan-gate 258/2 红 §11e.1、§11e.2 |
| M101 | F4 | lib/workflow-plan.mjs | Markdown 列表解析分支删除（itemMatch 置 null） | 抽验 1/1，退出码 0；test-plan-gate 红 §12a.1-§12a.4 等 7 条，test-command-dispatch 红 §8.1/§8.3/§8.4、§9.1 等 |
| M102 | F4 | lib/workflow-plan.mjs | 「依赖 阶段N 全部」展开删除（expandedNames.push） | 未抽验；来源工位实测 plan-gate 284/7（§12a.5、§12a.6、§12a.8-§12a.11、§12c.6）、dispatch 70/3 |
| M103 | F4 | lib/tools.mjs | 契约句纪律句「括号内只写模型档…；」删除 | 抽验 1/1，退出码 0；test-plan-gate 红 §12c.1、§5g.1e2，test.mjs 同步红 |
| M104 | F5 | lib/workflow-plan.mjs | 撤销空行终止（空行不再清 listStage） | 抽验 1/1，退出码 0；test-plan-gate 红 §13b.1 |
| M105 | F5 | lib/workflow-plan.mjs | 撤销散文行/旧写法行终止（listStage 不置空） | 未抽验；来源工位实测 plan-gate 317/3 红 §13c.1、§13d.1、§13d.2 |
| M106 | F5 | lib/workflow-plan.mjs | 撤销缩进回退终止（同级回退不再清 listStage） | 抽验 1/1，退出码 0；test-plan-gate 红 §13e.1 |
| M107 | F6b | lib/plan-gate.mjs | 「N 不得紧邻阶段」护栏删除（阶段序号不跳过） | 抽验 1/1，退出码 0；test-plan-gate 红 §14a.1-§14a.4 等（日志列 22 条断言） |
| M108 | F6a | lib/plan-gate.mjs | 结构推断分支删除（inferred 不再 return structure） | 抽验 1/1，退出码 0；test-plan-gate 红 §15a.1-§15a.4 等（含 §15b.2/§15d.1/§15d.3） |
| M109 | F6a | lib/plan-gate.mjs | 中文数字映射删除（两路/三路回落 NaN） | 未抽验；来源工位实测 6 条红 §15e.1-§15e.5、§15f.4 |
| M110 | F6a | lib/plan-gate.mjs | 结构推断不解锁（解锁条件去掉 structure） | 未抽验；来源工位实测 4 条红 §15a.3、§15a.4、§15a.5、§15d.3 |
| M111 | F6c | lib/plan-gate.mjs | 源节点扣减删除（改回按工位数计数） | 抽验 1/1，退出码 0；test-plan-gate 红 §16a.1/§16a.3/§16a.4/§16b.1 等 6 条 |
| M112 | F6c | lib/plan-gate.mjs | 跨阶段入边计入本阶段（fromStage 判据删除） | 未抽验；来源工位实测 2 条红 §16e.1、§16e.2 |
| M113 | F6c | lib/plan-gate.mjs | 并发阶段源节点数取最大改累加（maxSources） | 抽验 1/1，退出码 0；test-plan-gate 红 §15d.1-§15d.3 等 7 条（§16f.1/§16f.2/§16f.4/§16g.4） |

### 2.2 锚点校验（全量）

```
node test/test-mutation.mjs --check-anchors
...
✓ M113 lib/plan-gate.mjs 命中 1 次
锚点校验：113/113 通过
```

`node --check test/test-mutation.mjs` 亦通过（锚表本身语法合法）。

### 2.3 定点红抽验（13 条，覆盖 8 个来源工位）

命令：`node test/test-mutation.mjs --only=M88,M92,M94,M96,M97,M101,M103,M104,M106,M107,M108,M111,M113`

- 本次变异数：13 / 全量 113（--only 过滤）；基线 21 套件全绿（test.mjs 1752/0、test-client 1523/0、test-badge-client 505/0、test-integration 464/0、test-plan-gate 419/0、test-command-dispatch 85/0 等）。
- 逐条：M88、M92、M94、M96、M97、M101、M103、M104、M106、M107、M108、M111、M113 全部「生效 + 被抓」，**抓取率 13/13**。
- 结论行：`抓取率：13/13` / `退出码 0：全部变异被抓，测试网有效。`
- 插件目录污染检查：lib/、test/、client.js、docs/ 等全部通过（运行前后 sha256 一致），脚本退出码 0 亦证明还原与隔离正常。
- 抽验日志为临时产物（不入库），逐条断言行见日志「抓取率明细」表；报告上表已摘录各锚红点。

采样覆盖：树接线（M88）、F2（M92/M94/M96）、F3（M97）、F4（M101/M103）、F5（M104/M106）、F6b（M107）、F6a（M108）、F6c（M111/M113），8 个来源工位全覆盖；其余 13 条未抽验（来源工位已各自实测红点）。

### 2.4 既有 M1-M87 一字未改

test/ 与 scripts/ 在 .gitignore 内，`git diff` 对 test/test-mutation.mjs 不可见，故入组前先备份原件再对比：

```
diff -u /tmp/test-mutation.before.mjs test/test-mutation.mjs > /tmp/table.diff
新增行：339（含 diff 头 1 行；净新增内容 338 行，与文件行数 1793 → 2131 一致）
删除行：0（仅 diff 头 ---）
```

即：既有锚表（M1-M87）逐字未动，只有 M87 之后追加了批次注释与 M88-M113。

### 2.5 去重与撞号处理

1. **去重（27 → 26）**：F6a 报告候选四「maxWorkers 累加而非取最大」的 find 串（`let maxWorkers = 0` / `workersPerStage.values()` 循环）在当前 lib/plan-gate.mjs 中**命中 0 次** —— F6c 重构已把 `workersPerStage` 改为 `sourceNodesPerStage`、把 `maxWorkers` 改为 `maxSources`。该候选**不入组**（入组即假锚）；同族语义（取最大改累加）由 F6c 候选三入组为 **M113** 覆盖（其 find 串命中 1 次、定点红 7 条断言）。
2. **撞号**：树接线报告建议 M88-M91，F6b 报告建议 M88，F6a 报告建议 M88-M91，F6c 报告建议 M88 起 —— 四处均从 M88 起，互相撞号。统一处理：从既有最大号 M87 之后**连续续编、单次分配**，分配顺序与批次来源顺序一致：
   - 树接线 → M88-M91（与报告建议编号一一对应，未改映射）
   - F2 → M92-M96
   - F3 → M97-M100
   - F4 → M101-M103
   - F5 → M104-M106
   - F6b → M107（报告原建议 M88）
   - F6a → M108-M110（报告原建议 M88-M91，去掉失效的 maxWorkers 后顺延为 3 条）
   - F6c → M111-M113（报告原建议 M88 起）
   实测无重复 id、编号 M88-M113 连续（见 2.2 全绿与表结构自检）。
3. **报告 find 串勘误 1 条**：F2「契约句回退」候选的报告 find 串把「括号内只写模型档…；」与尾句「批准后回执将展示阶段-工位-依赖树。'」连写，源码中两子句并不连续 → 实测命中 0 次。入组按源码逐字改为尾句 `批准后回执将展示阶段-工位-依赖树。'`（唯一命中、代码行内的字符串字面量），变异语义不变（§26.25d 定点红已验证）。
4. **F5 两条 find 串代码行化**（守「find 不得落注释行」纪律）：
   - M104：去掉报告原串的定位注释前缀，取纯代码块（`if (line === '') { listStage = null; continue }`），仍唯一命中，变异语义不变。
   - M106：`listStage = null / continue` 代码对在文件内出现两次，唯一命中必须带定位注释；已把 find 首行前移到 `if (listStage !== null && indent > listStage.indent) {` 代码行（中段两行注释为唯一性所需），替换删除的是可执行语句 `listStage = null` 与 `continue`，变异落在代码上，不是注释假锚；表内注释已写明。

### 2.6 锚总数变化

| 项 | 数值 |
| --- | --- |
| 入组前锚总数 | 87（M1-M87） |
| 本批入组 | +26（M88-M113） |
| 入组后锚总数 | **113** |
| 未入组候选 | 1（F6a maxWorkers 累加，find 命中 0） |

## 三、文件

### 3.1 只读清单

- 8 份来源报告：reports/fix-tree-wiring.md、reports/fix-f2-copy-n3n4.md（R4 节）、reports/fix-f3-parser-wire.md（2.6 节）、reports/fix-f4-md-tree.md（4.1 节）、reports/fix-f5-list-terminator.md（3.3 节）、reports/fix-f6b-auth-inflation.md（2.4 节）、reports/fix-f6a-auth-structure.md（2.6 节）、reports/fix-f6c-source-count.md（2.6 节）
- test/test-mutation.mjs（入组前锚表结构：M1-M87 字段与注释体例）
- 目标源码（只读，未改）：lib/tools.mjs、lib/inject.mjs、lib/dispatch-gate.mjs、lib/workflow-plan.mjs、lib/plan-gate.mjs
- reports/final-review-i7.md（历史锚数与全量跑时长参考）

### 3.2 写入清单

- test/test-mutation.mjs：仅追加（净 +338 行）——批次注释块 + M88-M113 共 26 条锚；既有 M1-M87 及脚本其它部分零改动。
- reports/fix-close-2-anchors.md：本报告。
- 未写入：lib/、client.js、其它测试、AGENTS.md、TODO.md、update.md、部署目录。

## 四、决策

1. **报告串逐字优先，但与「唯一命中 / 代码行」纪律冲突时以纪律为准并留痕**：F2 契约句候选按源码勘误后入组；F5-A/F5-C 做代码行化处理（详见 2.5 第 3、4 条）。不因报告写错而放弃真锚，也不因迁就报告而入假锚。
2. **同族候选以「现存在库实现」为准去重**：F6a maxWorkers 候选的锚点已被 F6c 重构移除，保留 F6c 的 maxSources 版本为 M113；不把已不存在的代码写成锚。
3. **抽验采样策略**：按「每个来源工位 ≥1 条 + 高风险类型优先」选 13 条（首行注释化风险 F5、find 串勘误 F2 契约句、空串替换 F4-C、多行替换等），满足任务下限 8 条并多抽 5 条；其余 13 条沿用来源工位实测红点，不重复烧全量时间。
4. **未改锚数派生文档**：AGENTS.md / TODO.md / update.md 中的锚数描述（87 → 113）属写域外，留给 lead 合并批次统一同步；本报告已写明新数字 113。
5. **既有锚零改动的核对方式**：因 test/ 在 .gitignore，采用「入组前备份 + diff 纯新增」核对，替代 git diff；该方式可证明无删除、无改写，但不能证明「同一行被改写后又改回」——本工位只做追加编辑，无此类操作。

## 五、未解决问题

1. **未入组候选 1 条**：F6a「maxWorkers 累加而非取最大」——find 串在当前 lib/plan-gate.mjs 命中 0 次（F6c 重构后 `workersPerStage`/`maxWorkers` 已不存在），按纪律不入组；同族由 M113 覆盖。若后续需要「工位数字段」维度的独立锚，需先恢复对应代码结构。
2. **其余 13 条新锚本轮未定点抽验**（M89/M90/M91/M93/M95/M98/M99/M100/M102/M105/M109/M110/M112）：来源工位报告各有实测红点，且 --check-anchors 全绿；建议 lead 在合并前跑一次全量变异闸（`node test/test-mutation.mjs`，113 锚，按锚数增长预计约 50 分钟）或补抽这 13 条，作为合并闸证据。
3. **F5-C find 串中段仍含两行注释**（唯一命中所需）；替换删除的是代码语句，已在表内注释与 2.5 第 4 条说明。若要绝对纯代码 find，需要改解析器结构（写域外，不建议）。
4. **F2 契约句候选的报告原文未回改**：勘误只体现在锚表与报告，来源报告 reports/fix-f2-copy-n3n4.md 的 find 串仍是错误连写版本（报告非本工位写域），后续引用该报告者需以本报告与锚表为准。
5. **锚数变化 87 → 113 需同步**：AGENTS.md 第九节、update.md 变更日志、TODO.md 中的锚数（若有）由 lead 合并批次统一更新，本工位未动。
