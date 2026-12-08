# 工位报告：D 文档同步与口径统一（A 类修复批次）

- 任务：task-75「D 文档同步与口径统一」；工位：d-docsync；批次：A 类修复（W1-W7 + R + V 之后）。
- 写域：`test/TEST-PLAN.md`、`test/coverage/*.md`（相关片段）、`lib/notice.mjs`（仅 JSDoc 注释）、
  `reports/fix-a-doc-sync.md`（本文件）。
- 数据基线：`reports/regression.md`（R，task-71）、`reports/mutation-gate.md`（V 第二阶段，四路并发）、
  W1-W7 工位报告；全部直接引用实测值，未重跑任何测试套件（仅按硬验收要求复跑只读套件
  `node test/test-gap-notice.mjs`）。
- 耗时：约 11 分钟（20:53 起至收尾；在 20 分钟预算内，lead 批准的 30 分钟上浮未用满；
  三块验收结构未变、未新增工作）。

## 一、结论

1. **验收①口径统一已落地**：`test/TEST-PLAN.md` 新增第十一章「最终数字同步与口径勘误」，
   11.1 定义两套口径（a 汇总行 check 数 / b 静态 `grep -c 'assert.'` 行数）并写明严禁相加；
   11.2 给出 6 个 gap 套件双口径对照表（check 64/71/125/44/52/181 = **537**；
   静态 0/1/0/99/173/1 = **274**），并写入「gap 套件 616」勘误——上一批 616 为口径混用
   （`gap-notice` 的 144 是静态断言，其余五个是 check 数），**本批起废弃该合计口径**，
   涉及结论（各 gap 套件全绿、断言只增不减）不受影响。G1-G6 相关片段与 G5.md §四/§五/§七
   均补了口径标注；G5.md 口径提示同时写明「两种口径不得相加，616 已废弃」。
2. **验收②最终数字同步已完成**：TEST-PLAN.md 第一、二、三、四、五、六、七、九、十章按 R/V
   实测回填，新增 11.4 的 R 28 套件逐套件双口径表（check 6136 / 静态 1756）与 11.3 的 V 最终结果
   （锚 117 → 127、SUITES 27、四路并发 p1-p4 各自 rc 0、127/127 被抓、0 未生效/环境失败/未抓到、
   127/127 还原复跑全绿、四路污染 92 ✓ / 0 ✗、重试 3 次 M65/M106/M127、墙钟 51 分 56 秒、
   加速 2.98-3.18 倍）。10 个新锚 M118-M127 的来源与红点套件表已入 11.3；
   M121-M124、M127 已同步到 `test/coverage/G5.md` §六（W3 原 C8-C11 与 W7-1 均标为已入组），
   M125/M126（W4 面板，client.js）与 M127（lib/index.js B1 接线）已同步到
   `test/coverage/I6.md` §1.1.3 与 I6-10（client 锚 8 → 10、lib/index.js 锚 0 → 1）。
3. **两处过时文档已修**：
   - `lib/notice.mjs` L2183-2186 JSDoc：删「生产接线在 lib/index.js，属本工位写域外」，
     改为「生产接线已由 W7 完成（lib/index.js apply 内接住 disposer 并并入既有 ctx.effect 清理闭包，
     锚 M127 钉住），W3 遗留的『写域外待并入』已闭环」；**只改注释文字，代码与行为零改动**。
   - `test/coverage/G5.md` B1 条目：改为「已接线（task-74，锚 M127）」并写明 N04-6/N04-7 钉住，
     不再出现「待 lead 并入」。
4. **硬验收（lib/notice.mjs 写域）**：`node --check lib/notice.mjs` 通过
   （输出 `NODE_CHECK_OK`）；`node test/test-gap-notice.mjs` 仍 **52 通过 / 0 失败 / rc 0**；
   该套件未改（只读执行）。`git diff lib/notice.mjs` 中本次新增内容仅为注释行（B1 JSDoc 两句），
   其余 diff 为 W3/W7 已落盘的既有改动。
5. **验收③本报告**：五段齐备，含 616 口径勘误说明，供 lead 在 `update.md` 增补勘误条目时直接引用。

## 二、证据

### 2.1 硬验收命令与输出（lib/notice.mjs）

| 命令 | 输出 | 判定 |
| --- | --- | --- |
| `node --check lib/notice.mjs` | `NODE_CHECK_OK`（无语法错误） | 通过 |
| `node test/test-gap-notice.mjs` | `=== 结果: 52 通过, 0 失败 ===`；`RC=0` | 与 R 基线一致（52/0），零回归 |
| `git diff lib/notice.mjs`（B1 JSDoc 段） | `+ * 生产接线已由 W7 完成（lib/index.js apply 内接住 disposer 并并入既有` / `+ * ctx.effect 清理闭包，锚 M127 钉住），W3 遗留的「写域外待并入」已闭环。` | 仅注释行，无代码改动 |

### 2.2 文档同步核验（静态检索）

| 文档 | 核验点 | 结果 |
| --- | --- | --- |
| `test/TEST-PLAN.md` | 顶部指针 + 第十一章 11.1-11.7；11.2 双口径表与 616 勘误；11.3 V 127/四路并发；11.4 R 28 套件表 | 已写入；旧「616」出现处均指向勘误或标为历史快照 |
| `test/coverage/G1.md` | 58 → 64（G-06 24 → 30）、[F] 30、O-G1-01 标为 W1 已修、口径标注 | 已同步 |
| `test/coverage/G2.md` | 64 → 71（17 组，新增 I2-TC-3/I2-TC-3T 7 条）、G-03/B-I2-01 标为 W2 已修、口径标注 | 已同步 |
| `test/coverage/G3.md` | 125 条 check + 静态 0 行口径标注 | 已同步 |
| `test/coverage/G4.md` | 44 条 check + 静态 99 行口径标注 | 已同步 |
| `test/coverage/G5.md` | 50/163 → 52/173（含 W7 2/10）；锚 117 → 127（M121-M124、M127）；B1 已接线；口径提示与 616 废弃 | 已同步 |
| `test/coverage/G6.md` | 181 条 check + 静态 1 行口径；客户端 1528/507 标注；I6-10 由 W7 闭环 | 已同步 |
| `test/coverage/I6.md` | client 1523 → 1528、badge-client 505 → 507；client 锚 8 → 10（M125/M126）；lib/index.js 锚 0 → 1（M127） | 已同步 |
| `lib/notice.mjs` | 「属本工位写域外」已消失，改为 W7 已接线 + 锚 M127 | 已修 |
| `test/TEST-PLAN.md` 内 616 残留 | 仅出现在历史快照句与其后的勘误/废弃声明中，无任何合计仍按 616 使用 | 符合① |

### 2.3 「616」勘误说明（供 lead 写 `update.md` 引用）

> 上一批总文档引用的「gap 套件 616」为**口径混用**：`gap-notice` 的 144 是静态断言基线，
> 其余五个（58/64/125/44/181）是汇总行 check 数；两种口径被拼进同一个合计。
> 本批起**废弃「616」合计口径**，改为双口径分列——A 批 W1/W2/W7 上升后 check 数合计 **537**
> （64/71/125/44/52/181）、静态断言行数合计 **274**（0/1/0/99/173/1），两口径不可相加。
> 涉及结论（各 gap 套件全绿、0 失败、断言只增不减）**不受影响**；这不是实测错误，是文档口径勘误。

## 三、文件

### 只读清单（读取/执行，未修改）

- `reports/regression.md`、`reports/mutation-gate.md`、`reports/fix-a-o-g1-01.md`、
  `reports/fix-a-tier-lru.md`、`reports/fix-a-notice-badge.md`、`reports/fix-a-panel.md`、
  `reports/fix-a-b1-wiring.md`（数字与锚候选来源）。
- `lib/index.js`、`test/test-mutation.mjs`、`test/test-gap-*.mjs`（锚点/套件只读核对）。
- `test/coverage/regression.md`（R 已落盘的双口径表与 616 勘误，本工位复核一致）。
- `test/test-gap-notice.mjs`：仅执行复跑（52/0），未修改。

### 写入清单

- `test/TEST-PLAN.md`：顶部更新指针；第一、二、三、四、五、六、七、八、九、十章按 R/V 数值回填；
  新增第十一章（双口径定义、双口径对照表、616 勘误、V 127/四路并发、R 逐套件表、
  已知旧差异同步落点、文档同步清单、update.md 回填建议）。
- `test/coverage/G1.md`：58 → 64、G-06 24 → 30、O-G1-01 已修、口径标注。
- `test/coverage/G2.md`：64 → 71、新增 I2-TC-3/I2-TC-3T、G-03/B-I2-01 已修、口径标注。
- `test/coverage/G3.md`：125 条 check 口径标注。
- `test/coverage/G4.md`：44 条 check / 静态 99 行口径标注。
- `test/coverage/G5.md`：52/173、W7 N04-6/N04-7、锚 127（M121-M124/M127）、B1 已接线、616 废弃指向。
- `test/coverage/G6.md`：181 条 check 口径、客户端 1528/507 标注、I6-10 闭环。
- `test/coverage/I6.md`：1528/507、client 锚 10、lib/index.js 锚 1（M127）。
- `lib/notice.mjs`：JSDoc 注释 2 行（B1 生产接线已由 W7 完成、锚 M127），零代码改动。
- `reports/fix-a-doc-sync.md`：本报告。

## 四、决策

1. **旧章保留历史快照、新章统一覆盖**：TEST-PLAN.md 前三至十章为 TEST-DOC 批次快照，若逐处重写
   易引入新漂移；采用「顶部指针 + 第十一章最终数字」覆盖式同步，并明确「冲突以第十一章为准」。
   这与 R 报告「TEST-PLAN 滞后待回填」的处置建议一致。
2. **数值按归属分别更新**：G1（64）、G2（71）、G5（52/173）为 W1/W2/W3+W7 实测上升，直接改数并附
   W 工位来源；G3/G4/G6 数值不变，只补口径标注，不制造无来源的数字变动。
3. **锚编号按模块归属登记**：M121-M124 与 M127 的红点在 `test-gap-notice`，登记于 G5.md §六；
   M125/M126 的红点在 test-client/test-badge-client（client 族），登记于 I6.md §1.1.3 与 I6-10，
   不在 G5.md 重复登记，避免同一锚两份登记漂移。
4. **616 勘误措辞**：按 lead 指示「勘误但不否定结论」——明确为口径混用而非实测错误，
   废弃合计口径、改双口径分列，结论不变。
5. **lib/notice.mjs 修改边界**：只动 JSDoc 注释文字；改后立即 `node --check` + `test-gap-notice`
   复跑双证，不触碰任何代码行、不改该套件。
6. **旧差异不回改已完成片段**：I4（resume 57/56）、I5（notice-cap 15+38/19）、I5+G5（agent-error
   45/46）、I3（functional 191/204）在 TEST-PLAN 按 R 实测采纳并在 11.5 登记；I4/I5/I3 原文保留
   历史快照（属已完成工位写域），未越界回改。

## 五、未解决问题

1. **`update.md` / `TODO.md` 回填未做（lead 收尾，写域外）**：需新增 A 批条目，登记锚 117 → 127、
   双口径 6136/1756、gap 537/274、616 口径勘误、`test:all` 28 条两轮 rc 0、V 四路并发验收口径
   （4/4 rc 0、127/127、重试 3 次、墙钟 51 分 56 秒）；本报告 2.3 与 TEST-PLAN 11.7 已备好引用文本。
2. **I4/I5/I3 片段原文旧数字未改（写域外）**：I4 resume 57、I5 notice-cap 15+38、I5/G5 agent-error 45、
   I3 functional 191 仍为旧值，仅在 TEST-PLAN 11.5 与 R 报告中按实测登记；如需彻底统一，
   建议另批文档工位或 lead 收尾时处理。
3. **历史快照列未清洗**：G5.md §八「套件自跑」列仍为 G5a/G5b/G5c 历史数字（合计行已补 W7 2/10 与
   52/173）；TEST-PLAN 6.1-6.8 为 117 锚阶段历史记录（章节头已标注）。按「历史快照保留」决策处理，
   如 lead 要求全文无旧数，可另派一轮清洗。
4. **疑似新问题**：未发现。本轮只做文档与注释同步，未修改任何代码行为、未新增测试断言。
