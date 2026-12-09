# 工位报告：R 全量回归与三方对账（B 类批次）

- 任务：task-82「R 全量回归与三方对账（B 批）」；工位：r-regress-b；批次：B 类批次。
- 写域：`test/coverage/regression.md`（B 批段追加，A 批段 163 行原样保留）、`reports/regression-b.md`（本文件）；`lib/`、`client.js`、`package.json`、`scripts/`、`test/` 其它文件全程只读（测试只执行、不写文件）。
- 基线：HEAD `cc3ea0d`（工作树含 B 批未提交改动）；node v24.21.0；日志落系统临时目录 `C:/Users/HACKED/AppData/Local/Temp/rb-regress/`（仓库外）。

## 一、结论

1. 全量回归全绿：`npm run test:all` 28 条命令，两轮后台 job 均 rc=0（wall 33.3 秒 / 32.7 秒），27 个套件汇总行全部「0 失败」，`test-harness` 无汇总行 rc0；`scripts/test-counts.mjs --json` 独立 spawn 复跑 `rows=28`、全部 `exitCode 0 / fail 0`；两轮汇总行逐行一致；日志失败标记行 0 条。
2. 双口径（分列不混用）：口径 a 汇总行 check 数 28 套件合计 **6163**（A 批 6136 + B 批 27），6 个 gap 套件合计 **537**（64/71/125/44/52/181）；口径 b 静态 assert 行数（字面点号，与 A 批登记同口径）28 套件合计 **1806**（A 批 1756 + 50），gap 合计 **274**；任务书字面未转义 `grep -c 'assert.'` 为 1898（gap 279），模式差异已单列注记。
3. 三方对账：实测 vs A 批 regression 基线 vs B 批登记逐项吻合——test-integration 464→**477**（B1 +5、B2 +8）、test-client 1528→**1536**（W8 +8）、test-badge-client 507→**513**（W8 +6），其余 25 个套件 check 与静态均与 A 批一致；check 合计差 +27 与登记逐项相等，静态差 +50 全部来自 B1/B2 新增 check 内部 assert 行（登记外的粒度差异，R-B3）。变异锚 127→**137**，`--check-anchors` 实测 **137/137 通过**。
4. gap 与客户端套件独立可跑：test-client、test-badge-client 与 6 个 gap 套件逐一独立进程执行，8/8 rc0、0 失败，汇总行数字与链内逐项一致（1536/513/64/71/125/44/52/181），合计 2586 check；单套件耗时以 gap-client 24.4 秒、gap-notice 4.5 秒为大头。
5. 差异清单 6 项（R-B1..R-B6）：R-B1/R-B4 为文档侧待同步（TEST-PLAN 与 coverage I/G 文档仍登记 A 批数字、AGENTS.md 仍写 113 锚、update.md 缺 B 批条目）；R-B2 为静态口径模式注记；R-B3 为静态增量登记粒度；R-B5/R-B6 为观察项（慢套件结构与任务板残留 task-15）。0 功能性红、0 与 B 批登记冲突的实测错误。
6. 清洁窗口与只读纪律：B 批六个任务（task-76/77/78/79/80/81）均 completed，`list_agents` 除本工位外全部 inactive，窗口内无其它跑测试工位；`git status --porcelain` 前后均 13 项且一致；本工位只写两份报告文件；追加后 `head -163` 与 A 批段基线 sha256 一致（`76b10a15…`），A 批内容零改动。

## 二、证据

### 2.1 命令与结果

| 命令 | 结果 |
| --- | --- |
| `npm run test:all`（首轮后台 job `bash-60cb0c6c8aab4534`，日志 `test-all.log`） | rc=0，wall 约 33.3 秒（00:43:41.96 → 00:44:15.25） |
| `node test/test-client.mjs` | rc=0，348 ms，`=== 结果: 1536 通过, 0 失败 ===`（`test-client.log:1846`） |
| `node test/test-badge-client.mjs` | rc=0，326 ms，`=== 结果: 513 通过, 0 失败 ===`（`test-badge-client.log:994`） |
| `node test/test-gap-gates.mjs` | rc=0，143 ms，`=== 结果: 64 通过, 0 失败 ===`（`test-gap-gates.log:78`） |
| `node test/test-gap-tier.mjs` | rc=0，162 ms，`test-gap-tier 通过：71 条断言，0 失败`（`test-gap-tier.log:89`） |
| `node test/test-gap-workflow.mjs` | rc=0，252 ms，`=== 结果: 125 通过, 0 失败 ===`（`test-gap-workflow.log:173`） |
| `node test/test-gap-runtime.mjs` | rc=0，401 ms，`=== 结果: 44 通过, 0 失败 ===`（`test-gap-runtime.log:62`） |
| `node test/test-gap-notice.mjs` | rc=0，4510 ms，`=== 结果: 52 通过, 0 失败 ===`（`test-gap-notice.log:76`） |
| `node test/test-gap-client.mjs` | rc=0，24379 ms，`=== G6 结果（G6a + G6b + G6c）: 181 通过, 0 失败 ===`（`test-gap-client.log:197`） |
| `node scripts/test-counts.mjs --json` | rc=0，43.1 秒，`rows=28`、`bad=0`（exitCode 全 0、fail 全 0）；`generatedAt 2026-12-08T16:46:54.692Z` |
| `npm run test:all`（第二轮，`test-all-2.log`） | rc=0，32.7 秒，7358 行、失败标记 0 条、27 条汇总行与首轮逐行一致 |
| `node test/test-mutation.mjs --check-anchors` | rc=0，`锚点校验：137/137 通过`（137 锚各命中 1 次） |
| 命令集脚本核对 | `test:all` 28/28 唯一、SUITES 28/28 唯一、文件均存在、双向差集为空 |
| `git status --porcelain`（窗口前后） | 均 13 项且内容一致（见 2.4） |

### 2.2 逐套件关键数字与双口径

- 完整 28 套件双口径表见 `test/coverage/regression.md` B 批段 §二；check 合计 6163、静态合计 1806（字面点号）；未转义字面口径 1898 见 §二.3。
- 变化套件：test-integration 477 / 994（A 批 464 / 944）、test-client 1536 / 1（A 批 1528 / 1）、test-badge-client 513 / 1（A 批 507 / 1）；其余 25 个套件与本文件 A 批段所记数字逐项相同。
- gap 六套件：64/0、71/1、125/0、44/99、52/173、181/1（check / 静态），合计 537 / 274，与 A 批完全一致；未转义 gap 静态合计 279。
- test.mjs 1752（四分片合计）；test-functional 21 旅程，内部断言逐条合计 204；test-late-service 12 用例 / 77 断言点；test-notice-cap 19 check / 45 静态行；test-harness 0 / rc0。
- 数学核对：6163 = 6136 + 27（B1 +5、B2 +8、W8 +8 +6）；1806 = 1756 + 50（test-integration 944→994）；gap check 537 = 64+71+125+44+52+181；gap 静态 274 = 0+1+0+99+173+1。以上由 `counts.json` 与静态采集复算。

### 2.3 三方对账摘要

- B 批登记与实测逐项：test-integration 464 + 5（B1 §26.27）+ 8（B2 §26.28）= 477，实测 477；test-client 1528 + 8（W8）= 1536，实测 1536；test-badge-client 507 + 6（W8）= 513，实测 513。三项 check 增量合计 27，与总差 6163 - 6136 = 27 相等。
- 静态侧：仅 test-integration +50 行（B1/B2 的 13 条 check 内部 assert 调用），另 27 个套件静态值不变；check 增量与静态行增量非同比例，属两口径正常差异（R-B3）。
- 锚：A 批 R 段 117/117 → A 批 V 收尾 127/127 → B5 重写 M44/M125 并入组 M128-M137（127→137）；本批实测 137/137。
- 完整 28 行对账表与 A 批差异承接见 `test/coverage/regression.md` B 批段 §四。

### 2.4 清洁窗口与工作树证据

- 前置：`team_task_list` 实测 task-76..task-81 均 completed，`in_progress` 仅 task-82；`list_agents` 除本工位（running）外全部 inactive（含 lead），无其它跑测试工位。
- 窗口：首轮 test:all 00:43:41.96-00:44:15.25；取证 job 00:45:40-00:47:29（8 独立套件约 30.5 秒 + counts 43.1 秒 + 第二轮 test:all 32.7 秒 + 验锚 + 静态采集）。
- 工作树：`git status --porcelain` 窗口前后均 13 项且一致：`M AGENTS.md`、`M TODO.md`、`M client.js`、`M lib/notice.mjs`、`M lib/stuck.mjs`、`M lib/tools.mjs` 与 7 份 B 报告未跟踪文件；本工位未改任何只读路径，`test/` 只执行不写。
- A 批段保留：追加后 `head -163 test/coverage/regression.md` 的 sha256 = `76b10a15fe734f150f4598b88de216ca53cddd944505517dde5a4c170e54eac6`，与追加前基线文件逐字节一致。
- 日志全落 `C:/Users/HACKED/AppData/Local/Temp/rb-regress/`（仓库外），仓库内无运行日志。

### 2.5 差异清单摘要（完整见 regression.md B 批段 §五）

- R-B1 文档数字未随 B 批上移：`test/TEST-PLAN.md` §1.1/§5.2/第十一章与 `test/coverage/` I4/I5/I6/G4/G5/G6 仍登记 A 批数字（6136/1756、1528/507/464、gap 537/274）；写域外，待文档收口。
- R-B2 静态口径模式歧义：任务书字面 `grep -c 'assert.'` 未转义多计 92 行（1898 vs 1806）；A 批登记值为字面点号口径（1756），本批主表沿用字面点号并单列未转义值。
- R-B3 静态增量未登记：B1/B2 只登记 check 增量（+5/+8），未登记 +50 静态行；建议收口补记。
- R-B4 文档/变更日志/锚数漂移：AGENTS.md 三处仍写 113 锚（实测 137）；docs/PACKAGE-README.md「36 个变异锚点」、docs/FLOW-COVERAGE.md「36/36」为历史快照；update.md 缺 B 批条目。
- R-B5 观察项：test:all 单轮 32.7-33.3 秒，gap-client 单套件 21.1-24.4 秒、gap-notice 4.3-4.5 秒为大头，其余套件小于 1.3 秒；与 A 批同量级，非缺陷。
- R-B6 任务板残留：task-15 仍 pending（owner 空、blocked_by 已 completed 的 task-14），属 A 批前旧任务，窗口内未运行，不影响清洁窗口。

## 三、文件

### 只读清单（执行或核对，未修改）

- `package.json`、`scripts/test-counts.mjs`（命令集/SUITES/计数矩阵口径核对）。
- `test/test-*.mjs` 全部套件（含 4 个 test-main 分片、test-harness、6 个 gap 套件与 test-mutation）——仅执行或验锚。
- `test/coverage/I1-I6.md`、`G1-G6.md`、`test/TEST-PLAN.md`（三方对账与文档侧核对数据源）。
- `reports/fix-b1-agents.md`、`fix-b2-watchdog.md`、`fix-b3-org.md`、`fix-b4-parallel.md`、`fix-b5-collect.md`、`fix-b8-panel2.md`（B 批工位登记核对）。
- `reports/regression.md`（A 批回归基线数据源）。
- `AGENTS.md`、`update.md`、`docs/PACKAGE-README.md`、`docs/FLOW-COVERAGE.md`（漂移核对，只读）。
- `lib/`、`client.js`（测试执行期加载，未写入）。
- 系统临时目录 `C:/Users/HACKED/AppData/Local/Temp/rb-regress/` 下日志（仓库外）。

### 写入清单

- `test/coverage/regression.md`（B 批段追加：清洁窗口声明、28 套件双口径表、未转义口径注记、gap 双口径对照、三方对账表、A 批差异承接、差异清单、独立验证、失败面/命令集/工作树核对、判定；A 批段 163 行零改动）。
- `reports/regression-b.md`（本五段报告）。

## 四、决策

1. 双口径强制分离：每套件同时记录汇总行 check 数（口径 a）与静态 assert 行数（口径 b）；两组合计各自求和、不相加。口径 b 主表采用字面点号 `grep -c 'assert\.'`，因 A 批登记值（1756）经复核即该口径；任务书字面未转义写法单列（1898），避免把模式差异误报为回归（R-B2）。
2. 以实跑为基线：三方对账中 A 基线、B 登记与实测不一致时以本批实测为准；文档侧差异只记录编号（R-B1..R-B6），不擅改文档。
3. 登记粒度区分：B1/B2 登记的是 check 增量，静态 assert 行增量未登记；报告按两列分别对账并记 R-B3，避免把「登记外但可解释」的 944→994 当作冲突。
4. 三路交叉校验：链式两轮 test:all + `test-counts --json` 独立 spawn 28 套件 + 8 个套件逐一独立进程；数字一致后落盘，排除单次偶然与链内污染。
5. 范围界定：全量变异闸不在本工位任务范围（A 批全量约 52 分钟，B5 已对入组锚做定点红验），本批只做 `--check-anchors` 137/137；若发版闸要求全量，需另开清洁窗口。
6. 只读纪律：本批为回归与对账，不修任何代码、测试、登记文件；测试全过程只执行、不写文件，候选文档问题交 lead 收口。

## 五、未解决问题

1. 文档数字待同步（写域外，R-B1/R-B4）：`test/TEST-PLAN.md` §1.1/§5.2/第十一章与 `test/coverage/` 的 I4/I5/I6/G4/G5/G6 需从 A 批数字回填至 B 批实测（check 合计 6163、静态 1806、integration 477、client 1536、badge-client 513；gap 537/274 不变）；`AGENTS.md` 三处「当前 113 锚」应同步为 137；`docs/PACKAGE-README.md` 的 36 锚、`docs/FLOW-COVERAGE.md` 的 36/36 为历史快照需标注或更新。
2. update.md 缺 B 批条目：顶部仍为 1.1.4-dev 的 A 批条目，B 批（B1/B2/B3/B4/B5/W8）改动与测试数字（6163 / 1806 / 137 锚）待 lead 收尾按「只追加不改旧条目」新增一节。
3. 静态口径写法需统一：建议后续任务书与文档统一写 `grep -c 'assert\.'`（字面点号）；当前任务书字面未转义写法会多计 import/注释行（92 行），长期会反复产生口径歧义。
4. 静态增量补记（R-B3）：B1/B2 报告可补记 test-integration 静态 944→994 的 +50 行，避免后续对账把登记外增量误判为漂移。
5. 全量变异闸未在本批重跑：本批只验锚 137/137；若发版前需要全量抓取率证据，按 A 批四路分区方式另开 52 分钟清洁窗口，本批不将其列为回归缺陷。
6. 任务板残留（R-B6）：task-15 仍为 pending（A 批前旧任务，owner 空、blocked_by task-14 已 completed），窗口内未运行、不影响本批结论；建议 lead 清理或重新排期。
7. W8 活体复验仍待部署与宿主重启（`reports/fix-b8-panel2.md` 自述，非本批回归项）：面板横条消除、名称恢复、高度与滚动条样式需在部署后由用户活体验证。
