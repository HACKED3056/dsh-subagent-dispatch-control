# 工位报告：M 总文档汇编与数字对账（TEST-DOC 阶段5）

- 任务：task-58「M 总文档汇编与数字对账」
- 工位：TEST-DOC 批次 M（全新 worker，未复用任何已有子代理）
- 写域：`test/TEST-PLAN.md`（新建）、`reports/testdoc-merge.md`（本文件）
- 输入（只读实读）：`test/coverage/I1-I6.md`、`test/coverage/G1-G6.md`、
  `test/coverage/regression.md`、`reports/regression.md`、`reports/mutation-gate.md`、
  `reports/inventory-i1..i6.md`、`reports/gap-*.md`、`update.md`、`package.json`、`TODO.md`
- 约束执行：**未运行任何测试套件**，未运行 `scripts/test-counts.mjs`（避免与 V 的清洁窗口冲突）；
  只做了只读命令（`git rev-parse`/`git status`、`node -v`、`npm -v`、文件行数与静态锚计数）。

## 一、结论

1. `test/TEST-PLAN.md` 已汇编完成，是本批唯一总文档：先「怎么用 / 一页结论」后明细，
   覆盖测试计划（范围/方法/环境/入口命令/通过判据）、全量用例矩阵（I1-I6 的 34 个对象 +
   G1-G6 的 104 项新用例）、回归结果（R 的 28 次运行）、变异闸占位（V 待完成）、
   122 项缺口分类、遗留与建议、数字对账自检、术语附录。
2. **三方对账结论：可对比项全部一致；不一致/待补项 5 条，无一处实测数字对不上。**
   - 一致项：4 个重叠套件（test.mjs 1752、test-plan-gate 475、test-command-dispatch 95、
     test-integration 464）在矩阵、R 实测、`update.md` 最新条目三方逐项一致；
     矩阵归一断言总数 6456 = R 实测 6456；gap 套件 616（58/64/125/44/144/181）与 R 逐项一致；
     28 次运行全 rc 0、0 失败一致。
   - 不一致/待补 5 条：①锚号 117/117（V 入组后）vs `update.md` 113/113（待回填）；
     ②`update.md` 未记录 TEST-DOC 全量数字（6456/616/28 次运行，待新增条目回填）；
     ③D1-D4 旧片段漂移（resume 57→56、notice-cap 15/38→19、agent-error 45→46、
     functional 191→204，矩阵采用实测）；④D5/D6 双口径（late-service 12 用例/77 断言点、
     gap-notice 47 用例/144 断言）；⑤节级微差（test-plan-gate §13：I1 记 29、I3 记 30，
     18 节合计 475 只在 29 时成立，已采用 29）。
3. V 占位已写清：第 6 章明确「V 待完成、不记为通过」，并如实登记入组 117/117（M114-M117）、
   三次环境性终止（run7 机制未定且与 GPU RTD3 相隔 100 秒未证因果；run8 宿主重启；
   run9 合盖新型待机 Kernel-Power 506 + 计划任务电源策略，分离进程已脱离 DSH 进程树但未脱离
   OS 电源影响）、run9 的 M1-M57 全部「被抓 + 还原复跑全绿」、M1 一次重试留痕
   （test/test.mjs 子进程 0xC0000005 崩溃后重试全绿）、尚无单次全量 rc 0。
4. 可读性按用户反馈执行：先用法与结论、再明细；矩阵全部用表格；机制名在术语附录给一句话解释；
   内部术语（锚、闸、清洁窗口、归一断言）首次出现处有解释。
5. 未越界：未改 I/G 片段、reports 既有文件、`update.md`、`TODO.md`、`lib/`、既有 `test/`；
   未跑测试与变异闸。

## 二、证据

### 2.1 产物与规模

| 产物 | 行数（实测） | 说明 |
| --- | --- | --- |
| `test/TEST-PLAN.md` | 729 行（2026-12-08 V 补齐后实测；初版 682 行） | 十章：用法/头注/计划/矩阵/回归/V 结果/缺口/遗留/对账/附录；含 300+ 行表格 |
| `reports/testdoc-merge.md` | 本文件 | 五段报告 |

### 2.2 数字对账证据（不跑测试，全部取已落盘实测）

| 项目 | 数值 | 来源 |
| --- | --- | --- |
| `test:all` 20 套件自报合计 | 5497 | `reports/regression.md` §2.1、`test/coverage/regression.md` §2.1（test-all.log 行号可查） |
| 显式补跑 | 95（command-dispatch）+ 0（harness） | 同上 §2.2 |
| gap 套件 | 自报 519 / 断言 616（58+64+125+44+144+181） | 同上 §2.3 |
| 归一断言总计 | 6456（5497−21−12+204+77=5745；+95=5840；+616=6456） | 同上 §2.4，本工位复算一致 |
| 跑次 | 28（20+2+6），27 断言型 + 1 零断言 harness | 同上 §2.4 |
| 锚 | 静态检索 `test/test-mutation.mjs` 锚对象 = 117（只读，未运行闸）；`--check-anchors` 117/117 来自 `reports/mutation-gate.md` | 本工位只读计数 + V 报告 |
| HEAD / 版本 | `6014020`；node v24.21.0；npm 11.19.0（本工位只读命令实测） | `git rev-parse`、`node -v`、`npm -v` |
| `update.md` 最新条目 | 1.1.4-dev F9（2026-12-08）：plan-gate 475、command-dispatch 95、integration 464、test.mjs 1752、锚 113/113 | `update.md` 顶部条目 |

### 2.3 矩阵汇编证据

- I1-I6 34 个对象的模块行、主套件/节、断言规模、覆盖状态、缺口数逐项取自六份覆盖片段；
- G1-G6 的用例 ID、断言数、覆盖路径、状态逐项取自六份 G 登记（含 G3 三 pass 与 C01 回归、
  G5 的 A-K 段 47 用例/144 断言、G6 的 PC/TC/SP/CL 四组 181 断言）；
- 缺口合计 122 = 10+23+24+18+14+33（I1-I6），实现 104 + 只登记 18 = 122；
  G 断言合计 616 = 613（104 项已实现缺口）+ 3（I3-C01 候选转回归）。

### 2.4 对账中发现的差异（逐条锚定）

1. D1：`test-resume` I4 记 57，R 实测 56（`test-all.log:6301`）。
2. D2：`test-notice-cap` I5 记 15 用例/38 断言，R 实测自报 19（`:5511`）。
3. D3：`test-agent-error` I5/G5 记 45，R 实测 46（`:5569`）。
4. D4：`test-functional` I3 记 191 断言，R 实测内部断言 204（`:5392-5437`）。
5. 节级微差：I1 §13=29（运行期）vs I3 §13=30（静态计数）；plan-gate 18 节合计 475 只在 29 时成立。
6. D5/D6：late-service、gap-notice 的用例数/断言数双口径；非矛盾，双列处理。
7. D7/D8：test:all 缺 command-dispatch/harness；6 个 gap 套件未登记 SUITES/test:all（只记录）。

## 三、文件

### 3.1 只读清单（实读，未修改）

- 覆盖与登记：`test/coverage/I1.md`、`I2.md`、`I3.md`、`I4.md`、`I5.md`、`I6.md`、
  `test/coverage/G1.md`、`G2.md`、`G3.md`、`G4.md`、`G5.md`、`G6.md`、`test/coverage/regression.md`
- 工位报告：`reports/regression.md`、`reports/mutation-gate.md`、`reports/inventory-i1.md` -
  `reports/inventory-i6.md`、`reports/gap-gates.md`、`reports/gap-tier.md`、`reports/gap-workflow.md`、
  `reports/gap-runtime.md`、`reports/gap-notice.md`、`reports/gap-client.md`
- 头注与配置：`update.md`、`package.json`、`TODO.md`
- 只读核对（未改）：`test/test-mutation.mjs`（仅静态计数锚对象 117）、
  `lib/*.mjs` 文件清单（29 个）、`test/*.mjs` 文件清单（34 个）

### 3.2 写入清单

- `test/TEST-PLAN.md`（新建，本批唯一总文档）
- `reports/testdoc-merge.md`（本文件，五段自检报告）

本工位未修改 `lib/`、`client.js`、`scripts/`、`package.json`、`update.md`、`TODO.md`、
既有 `test/` 文件与 I/G 片段；未运行任何测试套件。

## 四、决策

1. **总文档结构按用户可读性反馈设计**：第一章先「怎么用 / 一页结论」，再第二章头注、
   第三章计划、第四章矩阵；把最容易误读的数字口径放在 1.3 提前声明；机制名在 10.1 给一句话解释。
2. **矩阵不横向累加**：同一套件节可被多个模块引用（如 `test-main-3 [61]` 同时是 gate 与 tools 证据），
   因此矩阵只作覆盖地图，总账统一放第五、七章（6456/616），避免重复计数造成第三次漂移。
3. **以回归实测为数字基线**：D1-D4 一律采用 R 实测值并在矩阵/差异表标注；
   不回改已完成的 I/G 片段（写域纪律），也不在 TEST-PLAN 中保留旧数字作为主值。
4. **V 章节只写占位、不写结论**：明确「无单次全量 rc 0」，把入组完成、三次环境性终止、
   run9 的正向证据与 M1 重试留痕如实登记，并给出补齐条件与替代口径（待 lead/用户裁决）；
   不用「全量闸通过」等表述。
5. **三方对账结论按「可对比项一致 + 不一致逐条标注」呈现**：不掩盖 update.md 未回填锚号与
   全量数字的事实，也不把「未记录」误判为「数字矛盾」。
6. **不改配置与流程文件**：D7/D8 属 package.json/scripts 变更，只登记建议，不擅改。
7. **未跑测试**：全部数字取已落盘实测；只用只读命令核对 HEAD/版本/文件清单/锚对象静态计数，
   避免与 V 的清洁窗口冲突。

## 五、未解决问题

1. **V 全量结果未取得**（已于 2026-12-08 结清：V 按分批聚合完成，见本报告第六节）：
   `test/TEST-PLAN.md` 第 6 章曾为占位，V 完成后需补齐 rc、抓取率、耗时、
   重试触发次数与锚号、分离方式与残留核对结论；在此之前不得声称变异闸通过。
2. **`update.md` 回填待办**：新增 TEST-DOC 条目并登记归一断言 6456、gap 616、28 次运行 rc 0、
   锚 117/117、V 待完成；同时把锚号 113 更新为 117。属本工位写域外，建议 lead 收尾批次处理。
3. **D1-D4 的 I/G 原文漂移未回改**：本文件按实测基线采纳，但 I4/I5/I3 原文仍是旧数字；
   是否另批修正 I/G 文档（而非只在总文档纠偏）待 lead 裁决，避免重开已完成工位。
4. **D5/D6 双口径长期化**：late-service（12 用例/77 断言点）与 gap-notice（47 用例/144 断言）
   是否在后续文档统一成双列格式，需 lead 统一口径；否则易被误读为数字不一致。
5. **节级微差**：`test-plan-gate` §13 的 29/30 差异已记录并采用 29；若后续需要逐节硬对账，
   建议由文档批次以运行期口径统一复核。
6. **D7/D8 流程缺口**：`test:all` 缺 command-dispatch/harness；6 个 gap 套件未登记
   `scripts/test-counts.mjs` SUITES 与 `package.json` test:all。建议另批派工补齐，否则
   本文件数字与 `scripts/test-counts.mjs` 输出会长期脱节。
7. **疑似缺陷仍待裁决（只记录，未修）**：O-G1-01（createGateState 缺 ledger 抛 TypeError）、
   B-I2-01（512 FIFO 更新序 P3）、通知 B1/B6、badge B2/B3、P3-10（client.js:34 注释 160 键
   vs 实测 173/174）以及 I3/I4/I6 的死分支与质量项；处置需 lead/用户裁决，本批未动代码。
8. **test/ 归档策略未定**：`test/` 与 `scripts/` 在 `.gitignore`，本批 gap 套件与覆盖文档
   目前是开发态资产；入库/归档策略仍待另批决策。

## 六、V 结果补齐记录（2026-12-08 追记）

- 触发：lead 通知 V 已完成（task-57 completed，rev6），要求把 `test/TEST-PLAN.md` 第 6 章由
  「V 待完成」占位补成最终结果；只改该章与必要的头注/对账数字，其它章内容不动。
- 依据（只读实读）：`reports/mutation-gate.md`（152 行，§2.8 逐批表 + 汇总、§五第 11 条）。
- V 最终结果：6 批 b1-b6 各自 rc 0（锚数 20/20/20/20/20/17）；汇总 **117/117 被抓、
  0 未生效 / 0 环境失败 / 0 未抓到、117/117 锚「lib 指纹与初始一致 + 还原复跑全绿」**、
  每批污染检查全通过（92/92/93/92/92/92 通过，0 失败）；重试留痕 3 次
  （M37 断言 [59] A-05；M38 断言 [2] 路由解析、0xC0000005；M54 断言 [63] A-22-2、0xC0000005；
  均重试一次全绿）；批次阶段 13:49:24→14:58:50 约 69 分 26 秒。
- 验收口径变更：原「单进程全量 rc 0」因四次环境性终止（run7 机制未定；run8 宿主重启回收；
  run9 合盖新型待机 + 任务计划程序默认电源策略；run10 可见 cmd 控制台 Ctrl+C，0xC000013A）
  经 lead 仲裁 + 用户同意废止，改为「6 批各自 rc 0 + 汇总」；执行用 Hidden=True、电源安全设置的
  Windows 计划任务（trigger 2099 占位 + 手动 Start），进程树 cmd.exe←svchost.exe→node 脱离 DSH；
  本阶段 0 次 kill、无计划任务/测试进程残留、`--check-anchors` 最终 117/117、
  `test/test-mutation.mjs` 本阶段未改代码。
- 本次改动位置（`test/TEST-PLAN.md`，最终 729 行）：
  1. 第六章整体重写：6.1 结论 / 6.2 分批结果表 / 6.3 重试留痕 / 6.4 执行方式与清洁证据 /
     6.5 入组 / 6.6 四次环境性终止与口径变更 / 6.7 残余风险 / 6.8 update.md 衔接。
  2. 头注：测试数字行补 V 最终结果；「本批性质」行改为「V 变异闸（分批聚合完成）」。
  3. 一页结论第 5 条：由「V 未完成」改为「V 已完成（分批聚合口径）」并说明口径变更。
  4. 用法（方式三）与 3.4 入口命令末条：由单进程全量改为按批 `--only` 跑法。
  5. 通过判据 3.5 第 4 条：改为分批聚合验收判据。
  6. 遗留与建议 8.3 第 1 条（V 收尾）与第 6 条（时长基线约 69 分钟）；
     9.1 对账表新增「全量变异闸」行；9.2 第 2 条补 V 回填数字；10.1 术语表「变异闸」条目。
- 数字口径：锚数保持 117/117（`--check-anchors`）；`update.md` 仍为 113/113，回填留给 lead
  （见 TEST-PLAN 6.8 与 9.2；本工位未改 `update.md`、`TODO.md`）。
- 纪律：本次补齐未运行任何测试套件；只读 `reports/mutation-gate.md` 与既有产物，写域仍为
  `test/TEST-PLAN.md` 与本报告。
- 结清记录：本报告「五、未解决问题」第 1 条（V 全量结果未取得）由本节结清；
  第 2 条（`update.md` 回填）仍待 lead 收尾。
