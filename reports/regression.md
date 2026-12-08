# 工位报告：R 全量回归与三方对账（A 类修复批次）

- 任务：task-71「R 全量回归与三方对账（A 批）」；工位：r-regress。
- 写域：`test/coverage/regression.md`、`reports/regression.md`（本文件）；`lib/`、`client.js`、`package.json`、`scripts/`、既有 `test/` 全程只读。
- 基线：HEAD `cde7407`；node v24.21.0；日志落系统临时目录 `C:/Users/HACKED/AppData/Local/Temp/r-regress/`（仓库外）。

## 一、结论

1. **全量回归全绿**：`npm run test:all` 现为 28 条命令（W5 登记生效），rc=0、wall 34 秒；27 个套件有汇总行且全部「0 失败」、`test-harness` 无汇总行 rc0；`scripts/test-counts.mjs --json` 以独立临时 `DSH_TP_HOME` 复跑 28 套件，`rows=28`、`bad=0`（rc 全 0、fail 全 0），数字与链式运行逐项一致。日志内 `✗` 行 0 条、`失败 [1-9]` 行 0 条。首轮与复跑两轮 `test:all` 均 rc=0。
2. **双口径数字（按任务书要求分列，不混用）**：
   - 口径 a（汇总行 check 数，`test-counts.mjs` 可读取值）：28 套件合计 **6136**（27 个有汇总行套件之和，`test-harness` 计 0）；6 个 gap 套件合计 **537**（64/71/125/44/52/181）。
   - 口径 b（静态断言行数，`grep -c 'assert.'` 字面值）：28 个套件文件合计 **1756** 行；6 个 gap 套件合计 **274** 行（0/1/0/99/173/1）。
   - 两组合计分属不同口径，未相加、未互相替代；上一批 R 报的「gap 616」属跨口径拼接，本批起废弃该合计口径（详见 `test/coverage/regression.md` §三）。
3. **三方对账**：实测 vs I 片段（I1-I6）vs G 登记（G1-G6）vs W1-W7 登记共列出 14 项差异（R-A1..R-A14）。其中 W1-W7 新增断言导致的预期上升逐项吻合：gap-gates 58→**64**（W1 +6）、gap-tier 64→**71**（W2 +7）、gap-notice 47→**52** 用例、静态 144→**173**（W3/W7）、test-client 1523→**1528**（W4 +5）、test-badge-client 505→**507**（W4 +2）。旧批 D1-D4（resume 57/56、notice-cap 15+38/19、agent-error 45/46、functional 191/204）实测全部复现，属文档侧待同步而非实测错误。
4. **gap 独立可跑验证**：6 个 gap 套件逐一独立进程执行，rc 全 0、0 失败，独立日志结果行与 test:all 链内同名结果逐项一致（64/71/125/44/52/181），合计 537 check、0 失败；其中 gap-notice 5 秒、gap-client 19 秒，其余四个均小于 1 秒。
5. **清洁窗口与只读纪律**：W1-W7 七个任务均 completed，`list_agents` 显示除 lead（inactive）与本工位（running）外无其它活动代理；窗口内本工位串行独占测试（两轮 test:all + 6 个 gap 独立跑 + 计数矩阵 + 锚校验）。`git status` 复核窗口内仅有 W1-W7 既有改动与 W 报告未跟踪文件，本工位未改任何只读路径，写入仅两份报告文件。锚校验 `--check-anchors` 117/117 通过。

## 二、证据

### 2.1 命令与结果

| 命令 | 结果 |
| --- | --- |
| `npm run test:all`（后台 job `bash-5369bcacfa3c4cfe`） | rc=0（job 输出 `TEST_ALL_EXIT=0`，完成通知 exit code 0） |
| `npm run test:all`（取证 job `bash-5d69338eca104ba8`，落盘 `test-all.log`） | rc=0，wall 34s；28 条命令，汇总行全「0 失败」 |
| `node test/test-gap-gates.mjs` | rc=0，`=== 结果: 64 通过, 0 失败 ===`（`test-gap-gates.log:78`） |
| `node test/test-gap-tier.mjs` | rc=0，`test-gap-tier 通过：71 条断言，0 失败`（`test-gap-tier.log:89`） |
| `node test/test-gap-workflow.mjs` | rc=0，`=== 结果: 125 通过, 0 失败 ===`（`test-gap-workflow.log:173`） |
| `node test/test-gap-runtime.mjs` | rc=0，`=== 结果: 44 通过, 0 失败 ===`（`test-gap-runtime.log:62`） |
| `node test/test-gap-notice.mjs` | rc=0，`=== 结果: 52 通过, 0 失败 ===`（`test-gap-notice.log:76`） |
| `node test/test-gap-client.mjs` | rc=0，`=== G6 结果（G6a + G6b + G6c）: 181 通过, 0 失败 ===`（`test-gap-client.log:197`） |
| `node scripts/test-counts.mjs --json` | rc=0，37s，`rows=28`、`bad=0`；`generatedAt 2026-12-08T10:47:13.174Z` |
| `node test/test-mutation.mjs --check-anchors` | rc=0，`锚点校验：117/117 通过` |
| 命令集核对（脚本解析） | test:all 28/28 唯一、SUITES 28/28 唯一、双向差集为空、文件均存在 |

### 2.2 逐套件证据（关键数字）

- test:all 链内汇总行（`test-all.log` 行号）：test.mjs 1752（1907）、test-client 1528（3746）、test-badge-client 507（4734）、badge-integration 86（4843）、integration 464（5394）、functional 21（5444）、contract 34（5498）、late-service 12（5517）、notice-cap 19（5518）、agent-error 46（5576）、badge-sync 65（5650）、concurrency 87（5743）、plan-gate 475（6238）、resume 56（6308）、tier-card 61（6379）、tier-command 93（6484）、tier-config 45（6539）、tier-inject 39（6541）、tier-ledger 57（6542）、tier-policy 57（6543）、command-dispatch 95（6650）、gap-gates 64（6728）、gap-tier 71（6817）、gap-workflow 125（6990）、gap-runtime 44（7052）、gap-notice 52（7129）、gap-client 181（7327）；`test-harness` 无输出（0 断言、rc0，位置在 command-dispatch 与 gap-gates 之间）。
- 双口径完整表见 `test/coverage/regression.md` §二（每套件 check 数/静态行数/rc/耗时/日志行号）。
- 静态口径实况：`test-gap-notice` 173 行（W3 基线 163 + W7 新增 10 行）、`test-gap-runtime` 99 行、`test-integration` 944 行、`test-tier-inject` 105 行；而用共享 `createChecker().report` 的 `test.mjs`/`test-plan-gate`/`test-gap-gates`/`test-gap-workflow` 等为 0 行。该口径只表示「文件中直接使用 node:assert 的行规模」，不是断言总数。
- test-functional 21 旅程内部断言逐条标注合计 204（`test-all.log` 5394–5444 段 21 条 `（N 条断言）` 之和）；test-late-service 12 用例/77 断言点；test-notice-cap 19 check/45 静态行；gap-notice 52 用例/173 静态行。
- 数学核对：check 合计 6136 = 28 套件 27 个汇总行之和；gap check 合计 537 = 64+71+125+44+52+181；静态合计 1756（含 test.mjs 入口 0 与分片不重复计算）；gap 静态合计 274 = 0+1+0+99+173+1。以上均由脚本复算，非手算。

### 2.3 清洁窗口证据

- 前置：W1-W7 任务（task-65/66/67/68/69/70/74）均为 completed；`list_agents` 中除 lead（inactive）与本工位 r-regress（running）外全部 inactive，无其它跑测试工位。
- 窗口：`WINDOW_START 2026-12-08 18:45:37`、`WINDOW_END 2026-12-08 18:47:14`（test:all 34s + 6 gap 独立跑约 24s + 计数矩阵 37s + 锚校验 + git 状态采集）；首轮后台 job 整跑与复跑均 rc=0。
- 日志全落 `C:/Users/HACKED/AppData/Local/Temp/r-regress/`（仓库外），仓库内无运行日志残留。

### 2.4 工作树与只读纪律证据

- 窗口内 `git status --porcelain`：仅 W1-W7 既有实现改动（`client.js`、`lib/badge-sync.mjs`、`lib/gate-state.mjs`、`lib/index.js`、`lib/notice.mjs`、`lib/tier-config.mjs`、`lib/tier-state.mjs`、`package.json`、`scripts/test-counts.mjs`）与 7 份 W 报告未跟踪文件；`test/` 为 .gitignore 开发态，`test/coverage/*.md` 不入 git 跟踪。
- 本工位全程未写 `lib/`、`client.js`、`package.json`、`scripts/`、既有 `test/`；测试为只执行。测试候选问题只记录不修。
- 锚表现状：117 条（max=M117），`--check-anchors` 117/117；W1-W7 报告登记的候选 M118-M127 未入组（R-A14）。

### 2.5 差异清单摘要（完整见 `test/coverage/regression.md` §五）

- 预期上升（W 新增断言）：R-A1 test-client 1523→1528；R-A2 test-badge-client 505→507；R-A3 gap-gates 58→64；R-A4 gap-tier 64→71；R-A5 gap-notice 50/163→52/173。
- 口径修正：R-A6 上一批 gap「616」为跨口径拼接，本批双口径 537 check / 274 静态行，不再使用 616。
- 旧差异复现（文档侧待同步）：R-A7 resume（I4 57/实测 56）；R-A8 notice-cap（I5 15+38/实测 19）；R-A9 agent-error（45/实测 46）；R-A10 functional（191/实测内部 204，旅程 21 一致）。
- 文档滞后：R-A11 TEST-PLAN.md 仍为批次早期数字；R-A12 上一批流程缺口 D7/D8 已由 W5 消解（复核成立）；R-A13 update.md 顶部为上一批历史条目，A 批需新增；R-A14 锚候选 M118-M127 未入组。

## 三、文件

### 只读清单（执行或核对，未修改）

- `package.json`、`scripts/test-counts.mjs`、`scripts/pre-commit.mjs`（命令集/SUITES/机检口径核对）。
- `test/test-*.mjs` 全部套件（包括 4 个 test-main 分片、test-harness、6 个 gap 套件）—— 仅执行。
- `test/coverage/I1-I6.md`、`test/coverage/G1-G6.md`、`test/TEST-PLAN.md`（三方对账数据源）。
- `reports/fix-a-o-g1-01.md`、`fix-a-tier-lru.md`、`fix-a-notice-badge.md`、`fix-a-panel.md`、`fix-a-registry.md`、`fix-a-gate-resume.md`、`fix-a-b1-wiring.md`（W1-W7 登记核对）。
- `lib/`、`client.js` 全部只读（测试执行期加载，未写入）。
- 系统临时目录 `C:/Users/HACKED/AppData/Local/Temp/r-regress/` 下日志（仓库外）。

### 写入清单

- `test/coverage/regression.md`（每套件双口径数字表 / 筛出的口径说明 / 双口径对照表 / 三方对账表 / 差异清单 / gap 独立验证 / 清洁窗口声明 / 工作树核对）。
- `reports/regression.md`（本五段报告）。

## 四、决策

1. **双口径强制分离**：每套件同时记录汇总行 check 数（口径 a）与静态 assert 行数（口径 b）；两份合计各自求和、不做加总。上一批 616 合计口径判定为混用，本批起废弃，改表内双列。
2. **静态口径的边界如实标注**：口径 b 是「文件内直接 node:assert 的行规模」，共享 checker 的套件为 0/1 行并不代表无断言；报告不把口径 b 当断言总账，也不据此推导覆盖率。
3. **以实跑为基线**：三方对账中 I 片段、G 登记与实测不一致时以本回归实测为基线，差异逐条编号（R-A1..R-A14），本批只记录不擅改文档；I/G/W 的预期上升项与文档待同步项分开列示，避免把「W 新增断言」误读为回归。
4. **交叉校验**：链式（test:all）与逐套件独立 spawn（test-counts --json）两路对照，6 个 gap 套件再加一次逐一套件独立进程；三种跑法数字一致，排除单次偶然性。
5. **流程缺口复核**：上一批 D7/D8 已由 W5 消解，本批复核 test:all 28 条、SUITES 28 条、差集为空、counts rows=28，均成立；不再列为未解决。
6. **只读纪律**：本批为回归与对账，不修任何代码/测试/登记文件；发现的文档漂移与锚候选待办交 lead 收尾（写域外）。

## 五、未解决问题

1. **I/G 覆盖文档数字待同步（写域外）**：I4 test-resume 57→56；I5 test-notice-cap 15/38→19 check（静态 45）；I5/G5 test-agent-error 45→46；I3 test-functional 191→204；I6/G6 test-client 1523→1528、test-badge-client 505→507；G1 gap-gates 58→64；G2 gap-tier 64→71；G5 gap-notice 50/163→52/173。建议 A 批收尾或 M 汇编统一回填。
2. **TEST-PLAN.md 滞后**：`test/TEST-PLAN.md` §4.8-4.13、§七、§八 仍为批次早期快照（gap 58/64/125/44/47+144/181；client 1523/505 等），W5 报告已登记为待同步；需文档收口回填。
3. **update.md 变更日志缺 A 批条目**：顶部 TEST-DOC 条目为上一批历史记录（28 次运行/6456/616/锚 117）；A 批修复后当前树双口径为 6136 check / 1756 静态行、gap 537/274，需按 AGENTS.md「只追加不改旧条目」新增一节登记（写域外）。
4. **变异锚候选未入组**：`--check-anchors` 117/117、锚表 max=M117；W1-W7 报告登记的候选 M118-M127 尚未入组，需 lead 收尾按入组流程处理并同步 update.md 锚数。
5. **口径 b 的方法论局限**：`grep -c 'assert.'` 对共享 checker 套件几乎为 0，只能作 node:assert 直用规模的旁证；若后续需要跨套件断言总账，应另定口径（如按 check 注册数或套件自报断言数），本批按要求只记录字面值并标注边界。
6. **观察项（非本批红线）**：`test-gap-notice`（4.4s）与 `test-gap-client`（19s）为 spawn 型慢套件，占全链 34 秒的大头；后续若 test:all 再扩容需关注时长，不改长任务判据。
