# 工位报告 — W5 登记与注记（task-69，A 类修复批次）

- 日期：2026-12-08
- 工位：w5-registry（A 类修复批次 W5，task-69）
- 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control（bash：/d/桌面/github上传/dsh-subagent-dispatch-control）
- 本工位声明档：provider=magpie / model=auto/deepseek-flash / reasoning_effort=max（任务书指定；单路派发，无回放模型档行可核，如实标注）
- 写域：package.json、scripts/test-counts.mjs、test/TEST-PLAN.md、reports/fix-a-registry.md；**外加 lead 裁决临时授权**的 test/test-gap-client.mjs（仅 9 条硬编码期望同步，见四.2）
- 任务粒度核对：验收 3 块、预计 ≤20 分钟，未超 3 块 / 20 分钟上限，按原任务书执行。

## 一、结论

1. **D7 已落地**：package.json 的 `scripts.test:all` 由 20 条命令扩为 28 条，补入 `node test/test-command-dispatch.mjs`、`node test/test-harness.mjs` 与 6 个 gap 套件（gates / tier / workflow / runtime / notice / client）；JSON 可解析，命令链无重复、无缺文件。
2. **D8 已落地**：scripts/test-counts.mjs 的 `SUITES` 由 21 条扩为 28 条（补 test-harness + 6 个 gap 套件），与 `test:all` 集合完全一致、双向差集为空；脚本头注同步为「包内 28 套件」，01 兄弟目录存在时输出行数 23 → 30。
3. **零断言套件边界（lead 口径）**：test-harness 无汇总行（0 断言，rc0 即通过）。脚本新增白名单特判，且边界收紧为「仅 rc0 **且** 输出无汇总行痕迹时记 0/0/0」；rc≠0，或出现汇总行痕迹却解析失败（pass=null）仍判异常，不掩盖真失败。该边界同时写进脚本注释与四.3。
4. **F 记录级注记已落地**（test/TEST-PLAN.md，只改指定处、不重排文档）：completion [39] 29 → 27（混合）、stuck [43] 132 → 137（混合）、tools [60] 57 → 59（混合）；4 章说明段补「（混合）」定义；并发 352 的来源清单补口径注记（352 = [19]-[30]（含 25b/26b）+[33]+[34] 之和，[X11] 10 行 / [X15] 32 行为旁证、不计入求和）。
5. **跨写域影响已消除（lead 裁决 A）**：D8 登记会使 test/test-gap-client.mjs 的 I6-22 硬编码期望转红（基线 181/0）。经 lead 授权，仅同步 9 条期望值（断言数不变），实跑 test/test-gap-client.mjs **181 通过 / 0 失败**。
6. **机检自测通过**：`node scripts/test-counts.mjs --json` 退出码 0、28 行、0 异常（含 test-harness 记 0/0/0、6 个 gap 套件全绿）；`node scripts/pre-commit.mjs` 三路径 rc 0 / rc 0 / rc 2，未受登记影响；package.json 与 scripts/test-counts.mjs 语法均合法。
7. **锚 0**：本工位为登记/注记类，未改锚表、未改 lib/ 与 client.js、未改 .gitignore。

## 二、证据

### 2.1 D7：package.json test:all 由 20 → 28 条

```
$ node -e "JSON.parse(require('fs').readFileSync('package.json','utf8')); console.log('package.json OK')"
package.json OK
```

新增 8 条命令（顺序：command-dispatch → harness → 6 个 gap 套件），登记后交叉核对：

```
test:all命令数=28 SUITES=28 唯一=28
SUITES缺文件=[]
test:all未在SUITES=[]
SUITES未在test:all=[]
```

- package.json:23（`scripts.test:all`）改动后行内容为 28 条 `node test/...` 以 ` && ` 连接；6 个 `test:*` 独立脚本条目未动。
- `files` 字段未动（仍不含 test/），故不影响发布包内容。

### 2.2 D8：scripts/test-counts.mjs SUITES 21 → 28 + 零断言特判

`git diff scripts/test-counts.mjs`（当前工作树）：

- 头注：`包内 21 套件（02 的 19 + 徽标 2）` → `包内 28 套件（02 的 19 + 徽标 2 + 共享断言器 1 + gap 6）`；新增「A 类 W5 D7/D8」变更段（SUITES 21 → 28、test:all 20 → 28、01 存在时输出 23 → 30 行）。
- SUITES（scripts/test-counts.mjs:43-45）：新增 `test/test-harness.mjs` 与 `test-gap-{gates,tier,workflow,runtime,notice,client}.mjs`。
- 零断言白名单与汇总行痕迹检测（scripts/test-counts.mjs:48-58）：

```js
const ZERO_ASSERT_SUITES = new Set(['test/test-harness.mjs'])

/** 汇总行痕迹：出现「通过/失败/=== 结果」即说明该套件应当有可解析的汇总行。 */
function hasSummaryHint(output) {
  return /通过|失败|===\s*结果/.test(output)
}
```

- runSuite 判定（scripts/test-counts.mjs:91-99）：

```js
const exitCode = typeof result.status === 'number' ? result.status : 1
const zeroAssert = ZERO_ASSERT_SUITES.has(suite) && exitCode === 0 && counts.pass === null && !hasSummaryHint(output)
```

### 2.3 机检自测：test-counts --json（28 行、0 异常）

```
$ node scripts/test-counts.mjs --json   # 输出重定向临时文件后解析
rc=0
rows=28 bad=0
test.mjs=1752/0/rc0 test-client.mjs=1523/0/rc0 test-badge-client.mjs=505/0/rc0
test-badge-integration.mjs=86/0/rc0 test-integration.mjs=464/0/rc0 test-functional.mjs=21/0/rc0
test-contract.mjs=34/0/rc0 test-late-service.mjs=12/0/rc0 test-notice-cap.mjs=19/0/rc0
test-agent-error.mjs=46/0/rc0 test-badge-sync.mjs=65/0/rc0 test-concurrency-count.mjs=87/0/rc0
test-plan-gate.mjs=475/0/rc0 test-resume.mjs=56/0/rc0 test-tier-card.mjs=61/0/rc0
test-tier-command.mjs=93/0/rc0 test-tier-config.mjs=45/0/rc0 test-tier-inject.mjs=39/0/rc0
test-tier-ledger.mjs=57/0/rc0 test-tier-policy.mjs=57/0/rc0 test-command-dispatch.mjs=95/0/rc0
test-harness.mjs=0/0/rc0 test-gap-gates.mjs=64/0/rc0 test-gap-tier.mjs=71/0/rc0
test-gap-workflow.mjs=125/0/rc0 test-gap-runtime.mjs=44/0/rc0 test-gap-notice.mjs=50/0/rc0
test-gap-client.mjs=181/0/rc0
```

说明：上表为本次运行的**工作树快照**。A 批其它工位在途（W2 已把 test-gap-tier 加到 71，W3 正在改 test-gap-notice），gap 套件数字与 TEST-PLAN 4.8-4.13 登记值的差异属批次收尾待同步项（见五.4），不是本工位引入。

### 2.4 跨写域 9 条期望同步（test/test-gap-client.mjs）

只改数字 / 差集 / 行数 / 文案，断言数与结构不变（仍 181 条）：

| 断言 | 改前 | 改后 |
| --- | --- | --- |
| TC-13 SUITES 条数 | 21 | 28 |
| TC-14 SUITES 唯一数 | 21 | 28 |
| TC-16 test:all 条数 | 20 | 28 |
| TC-17 SUITES 与 test:all 差集 | `['test/test-command-dispatch.mjs']` | `[]` |
| TC-20 全绿夹具表格行 | 21 | 28 |
| TC-21 汇总文案 | `汇总：21 套件，21 全绿` | `汇总：28 套件，28 全绿` |
| TC-23 独立 HOME 数 | 21 | 28 |
| TC-28 --json rows 条数 | 21 | 28 |
| TC-37 badge 夹具行数 | 23 | 30（28 + 01 两套件） |

另同步两处注释文字（不参与断言）：文件头注「不触发 21 套件整跑」→ 28；用例段注释「不跑真实 21 套件」→ 28。

实跑：

```
$ node test/test-gap-client.mjs
=== G6 结果（G6a + G6b + G6c）: 181 通过, 0 失败 ===
rc=0
```

### 2.5 pre-commit 不受影响

```
$ node scripts/pre-commit.mjs --help   # rc=0
$ node scripts/pre-commit.mjs          # staged 未涉及插件改动面 → 按文档/报告批次放行，rc=0
$ node scripts/pre-commit.mjs --badarg # rc=2（用法错误路径不变）
```

源码核对：scripts/pre-commit.mjs 不读 SUITES、不解析 test:all 命令链、不读 test/（其头注 3/4 条自述如此，grep 仅出现于说明文字与 package.json 插件面判定），本次登记未触碰其输入面。

### 2.6 语法与 JSON 校验

```
$ node --check scripts/test-counts.mjs && echo "test-counts syntax OK"   # rc=0
$ node --check test/test-gap-client.mjs && echo "gap-client syntax OK"   # rc=0
$ node -e "JSON.parse(require('fs').readFileSync('package.json','utf8'))" # rc=0
```

### 2.7 F：TEST-PLAN.md 落点（当前行号）

- 4 章说明段（test/TEST-PLAN.md:156-158）：新增「数字后标「（混合）」者为混合节中的模块子集归因……核对时按子集口径而非节总数」。
- `concurrency.mjs` 行（test/TEST-PLAN.md:181）：`[X11]/[X15] 352（口径：352 = [19]-[30]（含 25b/26b）+[33]+[34] 之和，[X11] 10 行与 [X15] 32 行仅作旁证、不计入求和）`。
- `tools.mjs` 行（test/TEST-PLAN.md:200）：`[60] 59（混合）`（原 57）。
- `completion.mjs` 行（test/TEST-PLAN.md:201）：`[39] 27（混合）`（原 29）。
- `stuck.mjs` 行（test/TEST-PLAN.md:222）：`§43 137（混合）`（原 132）。
- 依据：reports/final-review-testdoc.md 五.1（实测 27/137/59）与五.2（352 求和范围不含 X11/X15，X11 10 行 / X15 32 行）。
- 全文件行数 729 → 731（仅说明段补 2 行），未重排、未删除既有内容。

## 三、文件

### 3.1 写入清单

- package.json：`scripts.test:all` 增补 8 条命令（20 → 28）。
- scripts/test-counts.mjs：头注口径、SUITES 增补 7 条（21 → 28）、零断言白名单与汇总行痕迹检测、runSuite 判定。
- test/TEST-PLAN.md：3 处数字修正 +（混合）标记、说明段（混合）定义、并发 352 口径注记。
- test/test-gap-client.mjs：I6-22 的 9 条硬编码期望 + 2 处注释文字（lead 临时授权跨写域，见四.2）。
- reports/fix-a-registry.md：本报告。

### 3.2 只读清单（读取/运行，未修改）

- reports/final-review-testdoc.md（五.1 三处偏差、五.2 并发 352 口径的裁决依据）。
- reports/fix-a-tier-lru.md、reports/fix-a-o-g1-01.md（在途工位状态参照，仅读头部）。
- test/test.mjs、test/test-main-2.mjs、test/test-main-3.mjs、test/support.mjs、test/test-harness.mjs（节边界与汇总格式核对）。
- scripts/pre-commit.mjs（输入面核对：不读 SUITES/test:all/test）。
- test/TEST-PLAN.md（改前全文相关节读取）。
- .gitignore（只读确认 test/ 忽略状态，未改）。

### 3.3 未触碰

- lib/ 全部、client.js、docs/、README、update.md、TODO.md、AGENTS.md、test/test-mutation.mjs、test/test-gap-*.mjs（除 gap-client 9 条期望）、锚表。工作树中 lib/badge-sync.mjs、lib/gate-state.mjs、lib/notice.mjs、lib/tier-config.mjs、lib/tier-state.mjs 的改动属 A 批其它在途工位，非本工位。

## 四、决策

1. **harness 进 SUITES（21 → 28）**：依 TEST-PLAN 8.1 D8「SUITES 21 条……缺 harness 与 6 个 gap 套件」，并让 SUITES 与 test:all 集合完全一致（双向差集为空），避免 TC-17 型「清单与全量链不一致」的再出现。已获 lead 回复确认。
2. **零断言特判边界收紧**：lead 要求「仅当 rc0 且无汇总行时记 0/0/0；rc≠0，或有汇总行却解析失败（pass=null），仍必须判异常」。实现上以 `hasSummaryHint(output)`（出现「通过 / 失败 / === 结果」即视为应有汇总行）区分「无汇总行」与「有汇总行但解析失败」，条件为 `rc0 && pass===null && !hasSummaryHint`；`bad` 判定仍保留 rc≠0 / fail≠0 / pass===null 三条，未放宽既有异常判据。
3. **跨写域授权（lead 裁决 + 逐条清单）**：D8 落地必然使 test-gap-client 的 I6-22 固定期望转红，本工位任务书写域不含 test/，故先报 lead；lead 选 A 并授权仅改 9 条期望值/差集/行数/文案、断言数不得减少。实际改动逐条见二.4，实跑 181/0，断言数不变。其它 test/ 文件仍只读。
4. **不更新 TEST-PLAN 的 D7/D8 记录节**：任务书限「只改这些处，不重排文档」，故概览、命令链、4.7/6.1 表、5.4 差异清单、8.1/8.3 中「test:all 20 条、SUITES 21 条、D7/D8 待另批」等历史登记保持原样，漂移清单登记到五.1；是否回改由 lead 在文档收尾批次裁决。
5. **不改 .gitignore、不改 test:all 的本地开发定位**：test/ 仍 gitignored、package.json 的 files 不含 test/，干净克隆上 test:all 本就不可跑——属既有事实，本次未改变该事实，也未用「删 test:all」等改法掩盖。
6. **test-mutation.mjs 的 SUITES 口径以 W6 为准**：该清单是另一份（W6 只加 6 个 gap 套件 21 → 27、不加 test-harness），本工位未触碰 test/test-mutation.mjs，未在此口径上产生改动。

## 五、未解决问题（只记录，不擅自扩写域）

1. **TEST-PLAN 历史登记与现状漂移（P3，待文档收尾批次）**：本次登记后，以下位置仍按旧态记载 D7/D8 未修或旧计数，建议后续批次统一同步——
   - 概览/全量回归数字：line 18 与 line 34「20 条命令」、line 51/135「21 个套件」；
   - 命令链段：line 124-136「`test:all` 实际命令链（20 条）」及「`test:all` 之外必须补的（D7/D8）」段（line 130）；
   - 4.7 表：line 233「SUITES 21、test:all 20」；6.1 表：line 351「SUITES 21/test:all 20、BADGE_DIR 23 行」；
   - 6 章回归记录：line 406「20 条命令」、line 408「21 个套件」；
   - 5.4 差异清单：line 474-475 D7/D8 行；8.1：line 625-626；8.3：line 647「补 D7/D8」建议。
2. **gap 套件断言数与 TEST-PLAN 登记值漂移**：本次快照 gates 64 / tier 71 / workflow 125 / runtime 44 / notice 50 / client 181（TEST-PLAN 4.8-4.13、5.5、7 章记 58/64/125/44/144/181），差异源自 A 批在途工位（W2 已加 tier 7 条、W3 在改 notice），建议批次收尾统一复跑并同步数字（不在本工位写域）。
3. **test-counts 输出行数说明**：本机无 `../01-route-badge` 兄弟目录，本次实跑 28 行；01 目录存在时为 30 行（脚本与 test-gap-client TC-37 均已按 30 断言）。无冲突，仅提示复跑环境差异。
4. **干净克隆行为**：test/ 仍 gitignored，`npm run test:all` 在干净克隆上不可跑、发布包不含 test/——属既有事实，本批登记仅服务本地开发态；是否把 test/scripts 脱敏入库另属策略项（AGENTS.md 已登记待定），本工位未动 .gitignore。
5. **harness 零断言特判的覆盖深度**：现有 gap-client fixture 覆盖「有汇总行」「无汇总行」「rc≠0」三类路径；「有汇总行但三种格式均解析失败」的 harness 专用反例未单独建用例（源码护栏层面以条件表达式固定），如需更强护栏建议下一批补 1 条 fixture 断言（属 test/ 写域，需 lead 另行授权）。
