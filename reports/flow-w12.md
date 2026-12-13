# reports/flow-w12.md — W12 测试面跟进（删 TODO.md 后的旧语义用例翻转）

## 一、结论

两个验收块全部完成；test/ 侧旧语义用例已翻转并通过全量回归；未 git 提交、未部署，写域内改动只有 `test/test-gap-client.mjs` 与本报告。

1. **PC-05/PC-06 断言语义更新（完成，断言只增不减）**：`test/test-gap-client.mjs` 的 PC-05/PC-06 由旧语义「staged 缺 TODO.md → rc1 拦截」翻转为新语义「staged 含 lib + update.md、无 TODO.md → rc0 通过」，PC-03/PC-04 同步改为「staged 只有 lib、缺 update.md → rc1」；另新增 PC-04b（缺 update.md 报错不含 TODO 字样）与 PC-06b（通过回执仍为 update.md 机检文案）两条对照断言。文件内夹具（`BASELINE_TODO` / `TOUCH_TODO`、基线仓库的 TODO.md、13 处 stage 注入与 1 处 writeFiles 注入）全部清零，TODO.md 字样只保留在说明性注释与两条负向断言标签中。修复前 **179 通过 / 2 失败**（PC-05/PC-06），修复后 **183 通过 / 0 失败**（退出码 0）；断言总数 181 → 183（+2），无删除。
2. **全量回归（完成）**：`node scripts/test-counts.mjs` 实跑 **31 套件全绿、31 个退出码 0、0 失败**；重点套件：test-gap-client 183/0、test-integration 477/0、test-client 1577/0、test.mjs 1756/0、test-plan-gate 475/0、test-command-dispatch 103/0。`node test/test-mutation.mjs --check-anchors` 额外核验 **150/150**（本工位未改锚表，锚表无 pre-commit 引用，W11 的 scripts 改动不影响锚）。
3. **test/ 开发态文档的 TODO.md 引用按任务书不改（完成清点）**：排除 test-gap-client.mjs 后 test/ 内 `TODO.md` 字样 **8 处 / 5 文件**：文档 7 处（TEST-PLAN.md 2、coverage/I6.md 3、coverage/G6.md 1、coverage/regression.md 1）+ test/test-mutation.mjs:2050 注释 1 处。均属历史/开发态记录，不改（理由见第四节决策 3）。
4. **报告落盘**：本文件（五段）。

任务板说明：当前共享任务板 97 条任务均已 completed，没有 W12 任务条目；本工位由 lead 直接派发，未 claim/complete 任何任务，避免误领或误结他人任务。

## 二、证据

### 2.1 PC-05/PC-06 新旧语义对照（用例编号与标题同步）

W11 实测的四场景矩阵（reports/flow-w11.md 2.4 节）：staged 含 lib + update.md（无 TODO.md）→ 通过；staged 只有 lib（无 update.md）→ 仅拦「缺少 update.md」；staged 为空 → 按文档批次放行；顶部小节非本提交新增 → 拦（既有 update.md 规则，与 TODO 无关）。本工位按该矩阵照抄期望。

| 用例 | 旧语义（W11 前） | 新语义（W12 后） |
|---|---|---|
| PC-03 | staged lib + TODO.md、缺 update.md → rc1 | staged 只有 lib、缺 update.md → rc1（标题同步改写） |
| PC-04 | 缺 update.md 错误文案 | 不变（「缺少 update.md」） |
| PC-04b（新增） | — | 缺 update.md 报错文本不含 TODO 字样 |
| PC-05 | 缺 TODO.md → rc1 | staged lib + update.md、无 TODO.md → rc0（通过） |
| PC-06 | 「缺少 TODO.md」错误文案 | 通过输出（stdout + stderr）均不含 TODO 字样 |
| PC-06b（新增） | — | 通过回执仍含「变更日志机检通过」 |

`pre-commit.mjs` 真实行为依据：`PLUGIN_SURFACE` 只含 `lib/`、`client.js`、`package.json`、`cordis.patch.yml`；`checkChangelog` 只强制 `update.md` 同批与顶部条目/测试数字/锚号字段（scripts/pre-commit.mjs:37-42、169-223），无任何 TODO.md 分支（W11 已摘除，grep `TODO` 脚本源码 0 命中）。

### 2.2 夹具清理（TODO.md 已删除，机检不再要求）

| 位置 | 旧内容 | 新内容 |
|---|---|---|
| 常量区 | `BASELINE_TODO`、`TOUCH_TODO` 两个夹具常量 | 删除，改为两行说明注释（TODO.md 已删除、夹具不再创建） |
| `makePreCommitRepo` 基线仓库 | `'TODO.md': BASELINE_TODO` | 删除（基线仓库只含 lib/a.mjs + update.md） |
| stage 调用 | 13 处 `{ ...TOUCH_LIB, ...TOUCH_TODO, ... }` | 13 处去掉 `...TOUCH_TODO` |
| `writeFiles` 调用（PC-41 删除 update.md 场景） | `{ ...TOUCH_LIB, ...TOUCH_TODO }` | `{ ...TOUCH_LIB }`；该场景语义不变（staged 为 D update.md → 读取暂存区失败文案） |

清理后文件内 `TOUCH_TODO` / `BASELINE_TODO` 命中 **0**；保留 `TODO` 字样的 10 行全部为注释（108、110-111、116-117、165、172 行）与断言标签（170、175-176 行），无任何夹具再创建 TODO.md（`grep -c TODO.md` 12 处字样 / 10 行）。

### 2.3 复跑证据

**test-gap-client.mjs（本工位主验收）**

```
$ node test/test-gap-client.mjs
  ok  PC-01 正常批次 rc0（I6-11）
  ok  PC-02 正常批次输出通过文案
  ok  PC-03 staged 只有 lib、缺 update.md rc1（I6-12）
  ok  PC-04 缺 update.md 错误文案
  ok  PC-04b 缺 update.md 报错不含 TODO 字样（TODO 同批强制已摘除）
  ok  PC-05 无 TODO.md 文件也通过：lib + update.md 同批 rc0（新语义）
  ok  PC-06 通过输出不含 TODO 字样（旧「缺少 TODO.md」拦截已摘除）
  ok  PC-06b 通过回执仍为 update.md 机检文案
  ...
=== G6 结果（G6a + G6b + G6c）: 183 通过, 0 失败 ===
exit=0
```

修复前实测（本工位启动态）：`179 通过, 2 失败`，失败恰为 PC-05（actual 0 / expect 1）与 PC-06（actual false / expect true），与 W11 报告一致。

**全量 31 套件（node scripts/test-counts.mjs，日志 %TEMP%\w12-test-counts.log）**

| 套件 | 通过 | 失败 | 退出码 |
|---|---:|---:|---:|
| `test/test.mjs` | 1756 | 0 | 0 |
| `test/test-client.mjs` | 1577 | 0 | 0 |
| `test/test-badge-client.mjs` | 590 | 0 | 0 |
| `test/test-badge-integration.mjs` | 86 | 0 | 0 |
| `test/test-integration.mjs` | 477 | 0 | 0 |
| `test/test-functional.mjs` | 21 | 0 | 0 |
| `test/test-contract.mjs` | 34 | 0 | 0 |
| `test/test-late-service.mjs` | 12 | 0 | 0 |
| `test/test-notice-cap.mjs` | 19 | 0 | 0 |
| `test/test-agent-error.mjs` | 46 | 0 | 0 |
| `test/test-badge-sync.mjs` | 65 | 0 | 0 |
| `test/test-concurrency-count.mjs` | 88 | 0 | 0 |
| `test/test-plan-gate.mjs` | 475 | 0 | 0 |
| `test/test-resume.mjs` | 60 | 0 | 0 |
| `test/test-tier-card.mjs` | 61 | 0 | 0 |
| `test/test-tier-command.mjs` | 93 | 0 | 0 |
| `test/test-tier-config.mjs` | 45 | 0 | 0 |
| `test/test-tier-inject.mjs` | 39 | 0 | 0 |
| `test/test-tier-ledger.mjs` | 59 | 0 | 0 |
| `test/test-tier-policy.mjs` | 57 | 0 | 0 |
| `test/test-command-dispatch.mjs` | 103 | 0 | 0 |
| `test/test-flow-command.mjs` | 61 | 0 | 0 |
| `test/test-flow-gates.mjs` | 33 | 0 | 0 |
| `test/test-flow-tool.mjs` | 36 | 0 | 0 |
| `test/test-harness.mjs` | 0 | 0 | 0 |
| `test/test-gap-gates.mjs` | 65 | 0 | 0 |
| `test/test-gap-tier.mjs` | 71 | 0 | 0 |
| `test/test-gap-workflow.mjs` | 127 | 0 | 0 |
| `test/test-gap-runtime.mjs` | 44 | 0 | 0 |
| `test/test-gap-notice.mjs` | 52 | 0 | 0 |
| `test/test-gap-client.mjs` | 183 | 0 | 0 |

汇总：**31 套件，31 全绿；全部退出码 0**（`node scripts/test-counts.mjs` 退出码 0）。

**变异锚核验（额外，非本工位改动面）**

```
$ node test/test-mutation.mjs --check-anchors
锚点校验：150/150 通过
```

锚表引用面核验：`grep -n 'pre-commit\|TODO_FILE\|PC-0' test/test-mutation.mjs` 0 命中——W11 对 scripts/pre-commit.mjs 的删 TODO 改动不涉及任何锚串，本工位对 test-gap-client.mjs 的改动同样不入锚。

### 2.4 test/ 内 TODO.md 引用清单（按任务书不改）

计数口径：`grep -rno 'TODO\.md' test/`（排除 test-gap-client.mjs）。实测 **8 处 / 5 文件**：

| 文件:行 | 内容摘要 | 性质 | 处置 |
|---|---|---|---|
| test/TEST-PLAN.md:129 | 「工作树 HEAD 6014020（`git status` 仅 `M TODO.md`，属 lead 暂停态记录）」 | 历史时间基线记录 | 不改 |
| test/TEST-PLAN.md:782 | 头注字段来源「遗留/建议：`TODO.md`」 | 文档编制说明 | 不改 |
| test/coverage/I6.md:232 | 「e 缺 TODO.md exit=1」旧五场景手工证据 | I6 盘点期历史证据 | 不改 |
| test/coverage/I6.md:310 | I6-11 提案「+ TODO.md 同批」 | 历史缺口提案 | 不改 |
| test/coverage/I6.md:311 | I6-12 提案「缺 update.md、缺 TODO.md」 | 历史缺口提案 | 不改 |
| test/coverage/G6.md:23 | G6 登记「缺 update.md / 缺 TODO.md 拦截」 | 历史登记 | 不改 |
| test/coverage/regression.md:326 | B 批回归记录「工作树 13 项含 TODO.md」 | 历史回归记录 | 不改 |
| test/test-mutation.mjs:2050 | 注释「未入组候选与处置见 TODO.md」 | 测试脚本注释（悬空指针） | 不改（锚表工位写域） |

说明：任务书提到的「约 13 处」与实测 8 处存在口径差异（可能按 TODO 前缀或含 test-gap-client.mjs 清理前 20 行计数）。本工位如实报实测：本文件内已清理到只剩说明性注释与断言标签（12 处字样 / 10 行），其余 8 处全部在 test/ 开发态文档与锚表注释中。

### 2.5 写域与 git 状态

- 进场 git 状态：`M AGENTS.md`、`D  TODO.md`、`M scripts/pre-commit.mjs`、`M update.md`、`?? reports/flow-w11.md`、`?? reports/rel-gate-130.md`（W11 产物，非本工位改动）。
- 离场 git 状态：同上（本工位新增仅 `reports/flow-w12.md` 未跟踪；test/ 在 .gitignore，git 不可见）。
- 未触碰：lib/、client.js、AGENTS.md、update.md、scripts/、docs/、package.json、部署目录；未执行 git add/commit、未部署。

## 三、文件

### 3.1 只读清单

- reports/flow-w11.md（四场景矩阵、旧语义红点、引用扫描基线）
- scripts/pre-commit.mjs（全文 316 行，确认 TODO 逻辑已摘除、update.md 机检语义保留）
- test/test-gap-client.mjs 既有 [PC] 段与 result 输出结构（只读基线，随后按写域修改）
- test/TEST-PLAN.md、test/coverage/I6.md、test/coverage/G6.md、test/coverage/regression.md、test/test-mutation.mjs（TODO.md 引用清点与锚核验，只读）
- node scripts/test-counts.mjs 输出（%TEMP%\w12-test-counts.log）

### 3.2 写入清单

- test/test-gap-client.mjs：夹具去 TODO.md（删 2 常量、1 基线文件、14 处注入）+ PC-03/PC-04 标题与场景同步 + PC-05/PC-06 断言语义翻转 + 新增 PC-04b、PC-06b；断言 181 → 183
- reports/flow-w12.md：本报告（新建）

### 3.3 未触碰（写域外）

lib/、client.js、AGENTS.md、update.md、scripts/（W11 收口域）、docs/、package.json、test/ 其余文件、锚表、部署目录。

## 四、决策

1. **按 W11 实测矩阵翻转期望，不删用例、断言只增不减**：PC-05/PC-06 保留编号，标题改写为如实反映新语义；另加 PC-04b/PC-06b 两条负向对照断言（无 TODO 字样、写入面文案不变），断言总数 181 → 183，满足「只增不减」。
2. **夹具彻底移除 TODO.md，而不是保留 TODO.md 再断言被忽略**：夹具应映射当前仓库事实（TODO.md 已删、机检不再要求）；保留会向后续读者暗示该文件仍是仓库组成部分。用 PC-04b/PC-06 两处负向断言承担「机检不再有 TODO 要求」的守护职责。
3. **test/ 开发态文档的 8 处 TODO.md 引用不改**：test/ 在 .gitignore 属开发态资产；这 8 处是历史时间线/盘点证据/回归记录，改写会制造与历史报告的不一致且无测试收益；任务书亦明确列为不改项。其中 test-mutation.mjs:2050 属锚表文件（本工位无写域），且不影响 `--check-anchors`。
4. **不跑全量变异闸**：本工位改的是测试断言，不进锚表；`--check-anchors` 150/150 已核、锚表无 pre-commit/test-gap-client 引用，跑全量闸无新增判定价值且会占用清洁窗口（v-gate-150 已收工）。若 lead 需要「闸基线含本改动」的重跑，另行派清洁窗口工位。
5. **任务板无 W12 条目**：按 lead 直接派发执行，未 claim/complete 任何任务（避免误动他人 in_progress/pending 任务）。

## 五、未解决问题

1. **文档与测试现态不一致（P3，本任务按指示不改）**：test/TEST-PLAN.md:358 与 test/coverage/I6.md:310-311、G6.md:23 仍记录旧口径「缺 TODO.md 拦截」「PC-03..08 六用例」；测试现为 PC-03..08 中 PC-05/06 语义翻转且多两条断言。若下批整理 TEST-PLAN/coverage 文档需同步，属于文档登记工位范围。
2. **test/test-mutation.mjs:2050 悬空指针（P3，写域外）**：注释「见 reports/flow-switch.md 与 TODO.md」中 TODO.md 已删除；文件属锚表工位写域，本工位未动，建议锚表整理批顺手改为「见 reports/flow-switch.md（TODO.md 已于 2026-12-12 删除）」。
3. **历史报告基线数字漂移（P3，非本工位引入）**：本次全量为 test.mjs 1756、test-client 1577、test-badge-client 590、test-command-dispatch 103，高于 W11/早期报告中的 1752/1536/513/95 等数字（源自 1.3.0-dev 并发判断开关批 W1-W4 与后续批次追加断言）。update.md 若引用测试数字，建议以本次 `node scripts/test-counts.mjs` 输出为准；本工位不改 update.md（写域冲突）。
4. **W11 遗留的 update.md 机检时序（不属本工位）**：reports/flow-w11.md 未解决问题 3 记录「顶部小节不是本提交新增」的拦截风险，与本工位无关，仍待 lead 在提交时处置。
