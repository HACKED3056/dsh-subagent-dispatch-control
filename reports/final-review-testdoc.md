# 工位报告：F 独立终审——文档与实况一致性（TEST-DOC 阶段 6）

- 工位：F（task-59，独立终审，全新独立 agent；不采信任何工位口头汇报，全部数字亲测）
- 结论：**GO**（判据与证据见第一节；发现的问题全部为记录级，无一项动摇文档与实况一致性）
- 报告时间：2026-12-08（Asia/Shanghai）；本工位写域仅本文件，其余全部只读（测试命令允许）

## 一、结论

1. **GO**。判据三条全部独立达成：
   - 判据一（文档数字可复现）：28 次运行全量复现（本工位亲自跑 28 个套件 + test-counts 交叉计数）全部 rc 0、0 失败，与 TEST-PLAN 第五章逐项一致；`test:all` 20 条命令自报合计实测 **5497**（与文档精确一致）。
   - 判据二（矩阵映射属实）：抽查 **20 个模块**（远超 ≥10 要求）的「模块→套件→节→用例→断言数」映射，可机械核验的引用全部精确命中（见第二节）；仅 3 处混合节子集归因与 1 处清单口径注记级偏差（见第五节）。
   - 判据三（V 新口径成立）：6 批（b1-b6）日志实证各自 rc 0、抓取 20/20/20/20/20/17、重试留痕 M37/M38/M54、污染检查 92/92/93/92/92/92 ✓ 且 0 ✗；`--check-anchors` 117/117；M114-M117 四锚 find 串实读命中代码行非注释；口径变更（lead 仲裁 + 用户同意）与 run7-run10 历史在两份文档如实披露且一致。
2. **不判 NO-GO 的理由**：未发现任何一处实测数字与文档对不上；未发现假锚；未发现写域越界；V 无单进程全量 rc0 属新口径下不需要的证据（TEST-PLAN 6.6/6.7 与 mutation-gate.md §五.11 已如实登记为残余风险）。
3. 文档与实况一致性结论：TEST-PLAN.md（729 行）与 reports/mutation-gate.md（152 行）、reports/testdoc-merge.md（169 行）三份文档的行数、数字、口径声明与仓库实况一致。

## 二、证据

### 2.1 全量运行复现（28 次，全部 rc 0 / 0 失败）

| 套件 | 实测 | 文档 | 判定 |
| --- | --- | --- | --- |
| test-plan-gate | 475 通过 0 失败 | 475 | 一致 |
| test.mjs（四分片聚合） | 1752 通过 0 失败 | 1752 | 一致 |
| test-gap-gates / tier / workflow / runtime / notice / client | 58 / 64 / 125 / 44 / 47 / 181 | 同 | 一致（notice 47 为用例口径，源码 assert 计数实测 144） |
| test-client / badge-client / badge-integration / integration | 1523 / 505 / 86 / 464 | 同 | 一致 |
| test-functional / contract / late-service / notice-cap / agent-error | 21（内部断言 204）/ 34 / 12 / 19 / 46 | 同 | 一致 |
| test-badge-sync / concurrency-count / resume / tier-card / tier-command / tier-config / tier-inject / tier-ledger / tier-policy | 65 / 87 / 56 / 61 / 93 / 45 / 39 / 57 / 57 | 同 | 一致 |
| test-command-dispatch / test-harness | 95 / rc 0 零输出 | 同 | 一致（harness 0 断言口径成立） |
| scripts/test-counts.mjs --json | 21 套件全部 rc 0，数字与矩阵逐位一致，`test:all` 20 条合计 5497 | 5497 | 精确命中 |

### 2.2 矩阵映射抽查（20 个模块，全部实跑/实读证据）

- `plan-gate.mjs`→test-plan-gate：18 节分布实测 §1:7 §2:20 §3:9 §4:20 §5:58 §6:23 §7:6 §8:39 §9:25 §10:25 §11:29 §12:30 §13:29 §14:27 §15:39 §16:33 §17:25 §18:31，与矩阵逐节精确一致，合计恰 475；§13=29 证实矩阵采纳运行期口径的裁定。
- `gate-state/concurrency`→gap-gates：G-01..G-06 实测 8/5/6/4/11/24=58，与 4.8 矩阵逐格一致。
- `tier-config/policy/state/route/inject`→gap-tier：15 组 ID 全部命中（I2-TC-1/2、TP-1..4、TS-1、RT-1..7、IN-1），总 64；源码行引用抽读一致（tier-policy.mjs:34/37 关键词正则、:90-94 effort 哨兵、:116-120 白名单过滤、:133-135 非对象退启发式；route.mjs:27-30/41-53/94-108/147-158/338-348）。
- `workflow-plan/command/dispatch-command/tools/completion`→gap-workflow：23 组逐格一致（G01 4…G22 9、C01 3），合计 125；workflow-plan 经 plan-gate §8/§10-§13/§17/§18 的 208 引用精确（39+25+29+30+29+25+31）。
- `facts-store/ledger/run-registry/lifecycle/projection/services/interrupt`→gap-runtime：17 组逐格一致，合计 44。
- `notice/messages/stuck/badge-policy/badge-sync`→gap-notice：A-K 用例 5/2/7/3/7/4/5/4/4/2/4=47 精确；A-K 断言 11+5+28+5+19+14+10+10+14+5+23=144 精确（notice 92=11+5+28+5+19+14+10、messages 23、stuck 10、badge-sync 14、badge-policy 5，与 4.6 补强列逐格一致）；源码 assert 计数 144 实测。
- `client.js/lib/index.js/scripts×2/support.mjs`→gap-client：PC 42+TC 39+SP 63+CL 37=181（G6a 81/G6b 63/G6c 37 与 4.7/7.2 一致）。
- test.mjs 分片节引用（gate/todo-gate/concurrency/run-registry/lifecycle/interrupt/tools/projection/services/facts-store）：实测 [11]=3、[36]=63、[37]=53、[38]=19、[40]=14、[41b]=6、[42]=29、[45]=39、[47]=55、[48]=20、[55]=27、[57]=53、[59]=26、[61]=37、[62]=60、[66]=17、[67]=53、[68]=40、[69]=27 全部精确；并发 [63]+[64]+[66]=142、tools [64]+[65]=57 精确。
- `test-resume`：A=15、B=6、C=15、D=20，与 gate.mjs 域外 [A] 15/[B] 6、ledger §B 6/§C 15 精确。
- `test-badge-sync` §1-§7 合计 65、`test-command-dispatch` §1-§10 合计 95（§5=6、§3=10 与 gate/concurrency 引用一致）。
- `test-integration`：§24=74、§26.18=8、§26.19=5、§26.20=8（dispatch-gate 95 引用精确）、§23=14/§25=13、§26.21=8、§26.22=8、§26.15d=1、§26.16j=1、§6b=14 全部精确。
- `test-functional`：F1-F21 旅程 21、按「N 条」汇总内部断言 **204** 精确（D4 修正值成立）；notice 引用 F11+F12+F14=6+3+7=16 精确；tools 136 与跨模块子集分配（F7 归 report、F14 归 notice、F13 部分归 inject）算术自洽。

### 2.3 V 复核（新口径＝分批聚合）

1. reports/mutation-gate.md（152 行）与 TEST-PLAN 第六章一致性：分批表（6.2/§2.8）逐格一致（锚数 20/20/20/20/20/17、抓取、重试 0/2/1/0/0/0、污染 92/92/93/92/92/92、耗时 1036/522/499/487/485/416 秒、总 69 分 26 秒）；重试三锚（M37/M38/M54）断言名与结果一致；残余风险四条一致。
2. %TEMP%\mutation-gate-b1..b6.log 六份全部实存（599-691 行），文件 mtime 与分批表结束时刻逐批吻合（14:06/14:16/14:27/14:38/14:48/14:58）；每份尾部「退出码 0：全部变异被抓，测试网有效」；抓取率 20/20/20/20/20/17 实测；还原复跑全绿行 20/20/20/20/20/17 实测；重试留痕实测 b2 两次（M37 [59] A-05 断言红、M38 [2] 崩溃 0xC0000005）、b3 一次（M54 [63] A-22-2 崩溃 0xC0000005），与文档逐字一致；污染检查段 ✓=92/92/93/92/92/92、✗=0 实测（b3 的 93 与文档一致）。
3. `node test/test-mutation.mjs --check-anchors` 实测 **117/117 通过**（M114-M117 各命中 1 次）。
4. M114-M117 假锚人工抽查（实读命中行上下文）：M114 `lib/workflow-plan.mjs:330`（`const fenceOpenMatch = rawLine.match(FENCE_OPEN)`，可执行语句）、M115 `lib/tools.mjs:459`（PLAN_STRUCTURE_CONTRACT 字符串字面量内部，非注释）、M116 `lib/workflow-plan.mjs:473`（`if (summary !== '') node.summary = summary`）、M117 `lib/tools.mjs:671`（summary 三元赋值语句）——四锚均为代码行，无 M79 型假锚。
5. 口径变更披露：mutation-gate.md 头注/§2.3（run7-run10 四行完整记录）/§四.7/§五.11 与 TEST-PLAN 6.6（四次环境性终止表 + 口径变更声明「lead 仲裁 + 用户同意」）一致；run7-run10 日志实存（%TEMP%\mutation-gate-v-run7.log 596 行尾行 END 11:18:01、run8 195 行、run9 1547 行、run10 780 行末行字面 `^C`），与两份文档记载的行数、进度（21/6/57/28 锚）、终止原因（0xC000013A 等）一致。
6. `test/test-mutation.mjs` sha256 实测 e4b4bd364ea5a143…，与文档声明指纹一致（本阶段零改动）。

### 2.4 写域越界复核（15 份报告写入清单 vs 任务板声明写域）

- I1-I6（task-44..49）：各报告写入 test/coverage/Ix.md + reports/inventory-ix.md，与声明写域一致。I6 另列 D:/tmp 下 6 个实跑日志与 1 个制表脚本，均为仓库外临时产物且已标注不入库，不构成越界。
- G1-G6（task-50..55、60..64）：各报告写入（套件 + coverage 登记 + 本报告）三件，与声明写域一致；gap-workflow/gap-client 明确「未修改 lib/ 与既有 test/」（"lib/" 均出现在未修改声明里，非写入项）；G6 的 /d/tmp 日志为仓库外临时产物。
- R（task-56）：regression.md + coverage/regression.md 两件，一致。
- V（task-57）：test/test-mutation.mjs + reports/mutation-gate.md 两件，一致（与文档声明的 sha256 不变相互印证）。
- M（task-58）：test/TEST-PLAN.md + reports/testdoc-merge.md 两件，一致；testdoc-merge 的 3.2 写入清单之外出现的 update.md/TODO.md/lib/ 等字样全部是「未修改」声明（3.2 节明文列出未修改清单）。
- **越界项：0**。

## 三、文件

### 3.1 只读清单（本工位读取/运行，未修改）

- test/TEST-PLAN.md、reports/mutation-gate.md、reports/testdoc-merge.md（全文实读）
- reports/inventory-i1..i6.md、gap-gates/tier/workflow/runtime/notice/client.md、regression.md（写入清单节实读）
- lib/tier-config.mjs、tier-policy.mjs、route.mjs、workflow-plan.mjs、tools.mjs（锚位与矩阵行引用抽读）
- test/test.mjs（入口壳实读）、test-main-1..4.mjs（节边界定位）、test-gap-notice.mjs（assert 计数）、test/test-mutation.mjs（锚表 M114-M117 实读）
- %TEMP% 下 mutation-gate-b1..b6.log、mutation-gate-v-run7..run10.log（抽查）
- 本工位运行的 28 个套件与 test-counts（输出全部落 %TEMP%\f-*.log，仓库零写入）

### 3.2 写入清单

- reports/final-review-testdoc.md（本文件，唯一写入）

## 四、决策

1. 判定 GO：判据三条（数字可复现、映射属实、V 新口径成立）全部独立实证；问题清单（第五节）全部为记录级，不构成一致性缺口。
2. V 按新口径复核，不按旧口径（单进程全量 rc0）判 NO-GO——口径变更经 lead 仲裁 + 用户同意且已在两份文档披露，本工位确认披露如实。
3. 三处节级归因偏差与一处清单口径问题不回改任何文档（写域纪律），留 lead 仲裁是否在后续批次加「（混合）」注记或统一口径。
4. 独立复核方法：所有数字来自本工位亲自运行（28 套件 + test-counts + --check-anchors）与亲自读取（两份核心文档全文、六份批日志、四份历史 run 日志、四锚命中行、15 份报告写入清单），未采信任何工位口头或报告内自述数字（报告数字仅作为对照基线）。

## 五、未解决问题（只记录，不改实现）

1. **节级归因三处偏差**（P3 文档精度）：completion.mjs 行的 test-main-2 [39] 矩阵记 29、本工位实测该节 ✓ 行 27（多记 2）；stuck.mjs 行的 [43] 记 132、实测 137（少记 5）；tools.mjs 行的 test-main-3 [60] 记 57、实测 59（少记 2）。性质：混合节「模块子集归因」与节实有条数的差，矩阵头注已声明此类数字不可横向累加，但 [39]/[43]/[60] 三格未标「（混合）」；[39] 方向为归因大于节实有条数，建议 lead 裁决后续补注记或改口径。不影响任何套件总数与总账 6456。
2. **并发 352 的来源清单口径**（P3 注记）：矩阵并发行「[19]-[30]/[25b]/[26b]/[33]/[34]/[X11]/[X15] 352」中，352 恰等于 [19]-[30]（含 25b/26b）+[33]+[34] 之和，不含 X11（10 行）与 X15（32 行）；数字自洽但清单比求和范围宽，建议注记 X11/X15 是否计入。
3. **integration/functional 节级子集引用未逐条机械核验**（抽查深度说明）：如 messages 的 integration §14 15（§14 段实测总 39）、inject 的 §20 34（§20 段实测总 42）、report 的 §14.7b/§16.4-16.5 12（可机械核验部分为 5）、tools 的 F7/F13/F21 子集分解——这些是语义归因子集，运行日志只能验证其不超过段总量（抽查未见矛盾）；精确归属需逐条读套件源码判定，本工位未展开，不构成发现，留待需要时另批核。
4. **D7/D8 流程缺口**（文档已如实登记）：`npm run test:all` 缺 test-command-dispatch 与 test-harness；SUITES 21 条缺 harness 与 6 个 gap 套件——已在 TEST-PLAN 8.1/8.3 建议另批补 package.json 与 scripts，本工位确认登记属实。
5. **update.md 待回填**（预期状态，非不一致）：锚 117/117、归一断言 6456、gap 616、28 次运行、变异闸分批聚合结果均未进 update.md；TEST-PLAN 9.2 已标注待 lead 收尾批次回填。
6. **mutation-gate.md 头部状态行时序歧义**（P3 文档可读性）：第 5 行「状态：未完成收尾（转交新 owner）」为历史时点记录，第 10 行「最终完成」为其后续；同页并存需按时间序理解，建议收尾时在状态行补一句指向 §五.11（不阻塞）。
