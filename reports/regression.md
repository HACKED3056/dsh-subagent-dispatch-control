# 工位报告：R 全量回归与实况核对

- 任务：task-56「R 全量套件回归与实况核对」
- 工位：TEST-DOC 阶段3（R）
- 写域：`test/coverage/regression.md`、`reports/regression.md`（本文件）；`lib/`、既有 `test/`、`scripts/`、`package.json` 只读
- 清洁窗口：2026-12-08 08:37:04 起；`npm run test:all` + 8 条显式补跑为一个后台 job 顺序执行，随后 `scripts/test-counts.mjs --json` 交叉复跑 21 套件

## 一、结论

1. 全量回归完成且全绿：28 次运行（`npm run test:all` 1 个 job 含 20 条命令 + 8 条显式补跑），27 个断言型套件 + 1 个共享断言器 `test-harness`（0 断言、rc 0），**全部 0 失败、命令级 rc 全 0**。
2. 数字口径：test:all 20 套件自报通过数合计 5497；加 `test-command-dispatch` 95 得 5592；加 6 个 gap 套件自报 519 得 6111。按断言口径归一（functional 204、late-service 77、gap-notice 144）后合计 **6456 断言**。gap 套件新断言 **616**（58+64+125+44+144+181），与任务书预期逐项一致。
3. 三方对账（实测 vs I1-I6 映射 vs G1-G6 登记）发现 4 项数字差异并登记：D1 `test-resume` I4 记 57 / 实测 56；D2 `test-notice-cap` I5 记 15 用例/38 断言 / 实测自报 19；D3 `test-agent-error` I5/G5 记 45 / 实测 46；D4 `test-functional` I3 记 191 断言 / 实测内部断言 204（旅程数 21 一致）。另有 2 项口径差异（D5 late-service 12 用例/77 断言点、D6 gap-notice 47 用例/144 断言）与 2 项流程缺口（D7 test:all 缺 command-dispatch/harness、D8 gap 套件未登记 test-counts SUITES/test:all），均只记录不擅改。
4. 已知纠偏五项逐条实况复核**全部成立**：resume 56（非 57）、notice-cap 19、contract 34、command-dispatch 95 全属 dispatch-command、agent-error 对通知族 0 覆盖（实际主体在 integration/functional/tier-ledger/concurrency-count）。
5. 清洁窗口与改动核对：实际整跑约 2 分钟（远低于预计 10-15 分钟）；`git status` 仅 ` M TODO.md`（lead 暂停态记录，预期、非本工位写域），`lib/` 与既有 `test/` 无 tracked 改动，本工位写入仅两份报告文件。

## 二、证据

### 2.1 命令与结果

| 命令 | 结果 |
| --- | --- |
| `npm run test:all` | rc 0；20 条命令全部 0 失败（合并日志 `test-all.log`，20 条汇总行：1752/1523/505/86/464/21/34/12/19/46/65/87/475/56/61/93/45/39/57/57） |
| `node test/test-command-dispatch.mjs` | rc 0；`=== 结果: 95 通过, 0 失败 ===` |
| `node test/test-harness.mjs` | rc 0；无结果行（0 字节日志，共享断言器不产断言） |
| `node test/test-gap-gates.mjs` | rc 0；58 通过 / 0 失败 |
| `node test/test-gap-tier.mjs` | rc 0；64 条断言 / 0 失败 |
| `node test/test-gap-workflow.mjs` | rc 0；125 通过 / 0 失败 |
| `node test/test-gap-runtime.mjs` | rc 0；44 通过 / 0 失败 |
| `node test/test-gap-notice.mjs` | rc 0；47 用例 / 144 断言 / 0 失败 |
| `node test/test-gap-client.mjs` | rc 0；181 通过 / 0 失败 |
| `node scripts/test-counts.mjs --json` | rc 0；21 套件逐一套件 spawn 复跑，数字与 test:all 链完全一致（含 command-dispatch 95） |

### 2.2 清洁窗口证据

- job 输出：`WINDOW_START 2026-12-08_08:37:04`、`WINDOW_END 2026-12-08_08:37:31`（27 秒完成 test:all + 8 条补跑）。
- 交叉复跑矩阵：`generatedAt 2026-12-08T00:38:06.111Z`（08:38:06 +08），单套件耗时合计约 11.9 秒，全部 `exitCode 0`、`fail 0`。
- 日志目录：`C:/Users/HACKED/AppData/Local/Temp/r-reg/`（系统临时目录，仓库外），含 `test-all.log` 与 8 份套件日志 + `test-counts.json`。

### 2.3 三方对账与差异

- 逐套件对账表见 `test/coverage/regression.md` 第三节；数字差异 D1-D4 的证据行：`test-all.log:6301`（resume 56）、`:5511`（notice-cap 19）、`:5569`（agent-error 46）、`:5392-5437`（functional 21 旅程，`（N 条断言）`合计 204）。
- 已知纠偏复核证据：`test-all.log:5491`（contract 34）、`:6477`（command-dispatch 在 test:all 中不存在，补跑日志 `test-command-dispatch.log:107` 为 95）；`test-agent-error.mjs` 全文 `notice|inbox|unclaimed` 命中 0。
- 流程缺口证据：`package.json` 的 `test:all` 命令数 20，缺 `test-command-dispatch.mjs` 与 `test-harness.mjs`；`scripts/test-counts.mjs` 的 `SUITES` 21 条，含 command-dispatch、不含 harness 与 6 个 gap 套件。

### 2.4 gap 独立可跑与合计

- 6 个 gap 套件逐一独立进程执行：rc 全 0、0 失败；断言 58+64+125+44+144+181 = 616，与任务书预期一致。
- 自报通过数合计：5497（test:all）+95（command-dispatch）+519（gap 自报）=6111；归一断言口径 6456。
- 失败面核查：`test-all.log` 中 `✗` 行 0 条；所有汇总行均「0 失败」；命令级 rc 全 0。

### 2.5 改动核对

- `git status --porcelain`：仅 ` M TODO.md`（+2 行，lead 暂停态记录，任务书明确属预期、不在本工位写域、未改动）。
- `lib/`、既有 `test/`、`scripts/`、`package.json` 无 tracked 改动；本工位运行期间对这些路径零写入。
- 本工位写入两份文件：`test/coverage/regression.md`（新建/更新）、`reports/regression.md`（本文件）。

## 三、文件

### 只读清单

- `package.json`、`scripts/test-counts.mjs`（只读核对 test:all/SUITES 组成）
- `test/coverage/I1.md`-`I6.md`、`test/coverage/G1.md`-`G6.md`（三方对账数据源）
- `test/test-*.mjs` 全部套件（仅执行，未修改）
- `test/test-notice-cap.mjs`、`test/test-agent-error.mjs`、`test/test-functional.mjs`、`test/test-late-service.mjs`、`test/test-resume.mjs`、`test/test-contract.mjs`、`test/test-command-dispatch.mjs`（计数口径复核）

### 写入清单

- `test/coverage/regression.md`（每套件数字表 / 三方对账表 / 差异清单 / gap 独立可跑验证 / 清洁窗口声明）
- `reports/regression.md`（本五段报告）

## 四、决策

1. **数字基线以实跑为准**：三方对账中 I 片段与实测不一致时以本回归实测为基线，差异逐条入 D 清单，不在本批修改 I/G 文档（写域外；M 汇编时统一采纳）。
2. **双口径并列**：对自报为旅程数/用例数的套件（functional、late-service、gap-notice）在表格中同时给出「自报通过数」与「断言数」，避免口径混用再次造成漂移。
3. **交叉校验**：除 `npm run test:all` 链外，另用 `scripts/test-counts.mjs --json` 独立临时 HOME 复跑 21 套件，链式与逐套件两种方式数字逐位一致，降低单次运行偶然性。
4. **gap 套件计数口径**：任务书「616 新断言」按断言口径成立；`test-gap-notice` 自报 47 为用例数、断言 144，表格中用双列呈现，不改套件输出。
5. **流程缺口只记录**：D7/D8 属 `package.json`/`scripts` 变更，明确不在本批写域，只作建议提交 lead/后续批次裁决。
6. **不改任何代码与测试**：本批为回归与文档核对，`lib/`、既有 `test/`、`scripts/`、`package.json` 零写入；疑似问题只记录。

## 五、未解决问题

1. **D1-D4 文档数字漂移待 M 汇编修正**：I4 resume 57→56、I5 notice-cap 15/38→19、I5/G5 agent-error 45→46、I3 functional 191→204；本批写域不含 I/G 文档，待 M 总文档汇编时统一采纳本回归基线。
2. **D5/D6 口径差异待统一**：late-service（12 用例/77 断言点）、gap-notice（47 用例/144 断言）建议在 M 总文档中长期双列，避免被误读为数字不一致。
3. **D7 流程缺口**：`npm run test:all` 缺 `test-command-dispatch.mjs` 与 `test-harness.mjs`；建议后续批次评估补入（本批不改 `package.json`）。
4. **D8 流程缺口**：6 个 gap 套件未登记进 `scripts/test-counts.mjs` 的 `SUITES` 与 `package.json` 的 `test:all`；建议另批登记，否则新套件不会进入文档生成与全量链。
5. **疑似缺陷仍待裁决（沿用既有登记，未新增）**：O-G1-01（`createGateState` 缺 ledger 探针 TypeError）、B-I2-01（512 FIFO P3）等由前序工位登记，R 批未发现新的功能性疑似 bug。
6. **TODO.md 的 lead 暂停态条目**：内容含「R 暂停于准备阶段」的旧状态，与本批 R 已完成不一致；该文件不在本工位写域，建议 lead 收尾时同步更新。
