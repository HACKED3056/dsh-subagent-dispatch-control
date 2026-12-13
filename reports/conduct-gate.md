# conduct-gate — 1.3.1 W3 收尾：版本注册 + 文档 + 锚 M151-M153 + 全量机检

## 结论

1.3.1「闸门自证与纪律全局注入」收尾四个验收块全部完成，未 git 提交、未部署、未做全量 153 锚整跑（留给发版批）：

- **验收块一（版本与注册）**：`package.json` 1.3.0-dev → 1.3.1-dev；`test:all` 注册 `test/test-conduct-prompt.mjs` 与 `test/test-gate-notice.mjs`（31 → 33，与 `scripts/test-counts.mjs` SUITES 33 一致）；`scripts/effect-probe.mjs` expected 9 → 10（W1 登记的写域外过期点），复跑三口径实际 **6 / 10 / 5** 与预期一致。
- **验收块二（文档）**：`update.md` 顶部新增 1.3.1-dev 条目（日期 2026-12-13、批次三行、测试数字实测、锚号 150 → 153、effect 差异留痕 7/10/6 → 6/10/5、提交 hash 与部署占位）；`lib/index.js` 仅改注释 5 处（2 提示 → 3 提示、9 → 10，git diff 确认零代码行变更）；`docs/` 内 effect 口径两处同步（PACKAGE-README 6/5/9 → 6/5/10、TIER-ROUTING 全服务 9 → 10）。
- **验收块三（变异锚）**：M151-M153 入组（纪律段文案 / 闸降级可见化接线 / 串行检测钩子）；变异闸 SUITES 30 → 32（并入两个新套件，否则新锚红点在全量闸恒判未抓到）；`--check-anchors` **153/153** 通过；每锚 `--only` 抓取率 **1/1**（3/3 全抓到）、退出码 0、还原复跑全绿、重试 0 次；既有 M1-M150 一字未改。
- **验收块四（全量与机检）**：`node scripts/test-counts.mjs` 实测 **33 套件、汇总行 check 合计 6526 通过 / 0 失败、33/33 退出码 0**；`node scripts/pre-commit.mjs` 通过（退出码 0）；本报告落盘。
- **W1/W2 合并复核**：两份工位报告各抽 2 个关键断言点对源码核对，4/4 一致；W1 的 effect 三口径实际值 6/10/5 由独立探针复现，W2 的模块契约与接线计数由 grep 与静态护栏复现（见「证据」第四节）。

## 证据

### 1. 版本与注册

```
$ node -e "…package.json…"
package.json test:all 套件数 = 33
新套件在列 = true true

$ node --check scripts/test-counts.mjs scripts/effect-probe.mjs test/test-mutation.mjs lib/index.js
全部 check OK（package.json JSON.parse OK）

$ node scripts/effect-probe.mjs
✓ fakeCtx 基线：effect=6（预期 6）
✓ enabled:false：effect=5（预期 5）
✓ 全服务：effect=10（预期 10）
```

`scripts/test-counts.mjs` 的 SUITES 数组实测条目 33 条（数组内计数；与 `package.json` test:all 逐项同名同序，尾部为两个新套件）。

### 2. 文档

- `update.md` 新增条目位于 1.3.0-dev 条目之上（机检认「顶部小节是本提交新增」）；固定字段齐全：版本徽标档位 / 日期 / 提交 hash 占位 / 批次内容 / 测试数字 / 路由对账 / 锚号变化 / effect 差异留痕 / 部署状态。
- `lib/index.js` diff 统计：5 处注释数字（`git diff --stat` 为 10 行变更，均为 `//` 注释；无代码语句变化）：
  - effect 计数契约 6 / 9 / 5 → 6 / 10 / 5（两处）；
  - 6 / 5 / 9 → 6 / 5 / 10；
  - 全服务宿主实测 effect=9 与「2 个 systemPrompt effect」→ effect=10 与「3 个」；
  - 全服务基线 8 → **9** → 8 → 9 → **10**（1.3.1 加第三段提示 effect）。
- `docs/PACKAGE-README.md`：「effect 计数三档 6/5/9」→「6/5/10」。
- `docs/TIER-ROUTING.md`：「全服务 9」→「全服务 10（1.3.1 第三段提示 effect 后由 9 升至 10）」。
- `grep -n '6 / 9 / 5\|6 / 5 / 9\|2 条提示\|2 个 systemPrompt'` 在 lib/index.js、effect-probe、test-counts、两份 docs 中已无残留。

### 3. 锚 M151-M153

入组前逐条验证 find 串在目标文件中恰好命中 1 次（非注释行），replace 后目标文件通过 `node --check`；锚记录随 `test/test-mutation.mjs` 落盘。

| 锚 | 文件 | 变异（find → replace 摘要） | 抓到的套件 | 抓到的断言 | 抓取 | 还原复跑 | 耗时 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| M151 | `lib/services.mjs` | `不得擅自把并发降级为串行` → `可自行把并发降级为串行`（第一条纪律失效） | test-conduct-prompt | B2 第一条：不得擅自降级为串行（1 条） | 1/1 | 全绿 | 77.0 秒 |
| M152 | `lib/gate.mjs` | 删环境不可用分支 `noteGateDegraded(...)` 调用行（改为注释） | test-gate-notice | §2.3b / §2.3c / §4.3（3 条） | 1/1 | 全绿 | 75.1 秒 |
| M153 | `lib/gate.mjs` | 删 guard 入口 `maybeNoteSerialSuspect(key)` 调用行（改为注释） | test-gate-notice | §3.1b / §3.1c / §4.4（3 条） | 1/1 | 全绿 | 75.8 秒 |

```
$ node test/test-mutation.mjs --check-anchors
锚点校验：153/153 通过   (rc=0)

$ node test/test-mutation.mjs --only=M151,M152,M153
基线（32 套件口径）全绿 → 可以开始变异
抓取率：3/3
还原复跑重试留痕：无（全部锚一次全绿）
退出码 0：全部变异被抓，测试网有效。   (rc=0)
插件目录污染检查：lib/ test/ docs/ package.json 等运行前后 sha256 一致（零污染）
```

变异闸 SUITES 同步：30 → 32（新增 `test/test-conduct-prompt.mjs`、`test/test-gate-notice.mjs`），头注「全部 30 个常规套件」与数组注释同步为 32；不并入时三条新锚的红点套件不在全量闸运行集合内，全量跑会恒判未抓到（与 W5 教训同源）。

**未入组候选与理由**（来源：`reports/conduct-w2.md` 决策第 8 条候选表 C-J 共 8 条；本批按任务书只取 3 锚）：

| 候选 | 位置/内容 | 预期红点 | 不入组理由 |
| --- | --- | --- | --- |
| C | gate.mjs 删 10 分钟阈值判定 | §3.5 | 阈值参数类变异，与 M153 同属串行检测链路；链路存在性已由 M153 覆盖，阈值边界留待发版批避免单批锚过多 |
| D | gate.mjs 删「在跑+在途归零」判据首行 | §3.4 | 判据类，与 §3.2/§3.3 反例断言重叠；主链路已由 M153 覆盖 |
| E | gate.mjs `record.gen !== currentGen(key)` 改 `if (false)` | §3.6 | 跨轮防御分支；M153 覆盖主链路，防御分支留待下批 |
| F | gate-notice.mjs 删 drain 读后清首行 | §1.3 | 与 M152/M153 的可达性覆盖同维度（读后清已由 §1.3 直测）；重复覆盖 |
| G | gate-notice.mjs `GATE_NOTICE_TTL_MS = 0` | §1.2 / §1.6 | 纯内存边界参数，§1 已直测；无新增覆盖维度 |
| H | gate-notice.mjs gen 去重条件改假 | §1.12 | 去重逻辑，§1.12/§1.13 已直测；主链路覆盖由 M153 承担 |
| I | notice.mjs 删 gate-degraded push 行 | §2.3b | 与 M152 同一行为的两端（注入端 vs gate 端），二选一取 gate 端 M152 即覆盖端到端；注入端补充锚留待下批 |
| J | notice.mjs 删 serial-suspect push 行 | §3.1b | 同 I 的理由，取 M153 覆盖端到端 |

### 4. 全量测试矩阵（`node scripts/test-counts.mjs` 实测，33 套件）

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
| `test/test-conduct-prompt.mjs` | 41 | 0 | 0 |
| `test/test-gate-notice.mjs` | 50 | 0 | 0 |

汇总：33 套件，33 全绿，全部退出码 0；汇总行 check 合计 **6526 通过 / 0 失败**（与静态断言计数分列、不相加）。

首跑曾出现 2 个异常并已在本工位内闭环（留痕，防「带失败数字入日志」）：
- `test.mjs` 1 红：`[63] W7-1` 版本期望仍为 1.3.0-dev（版本注册的必然连带）；
- `test-gap-client` 8 红：TC-13/14/16/20/21/23/28/37 套件计数断言仍按 31（BADGE_DIR 按 33）。
两处均为写域外最小必要同步，见「文件」与「决策」第 3 条；修正后全量复跑 0 失败。

**变更日志机检**：

```
$ git add package.json lib/index.js docs/PACKAGE-README.md docs/TIER-ROUTING.md update.md
$ node scripts/pre-commit.mjs
变更日志机检通过：update.md 同批、顶部新增条目、测试数字与锚号变化字段合格。   (rc=0)
```

机检通过后已撤销临时暂存（`git restore --staged` 上述 5 个文件，工作树内容不变、未 git 提交），保证索引状态与进入本工位时一致（仅保留既有的 TODO.md 删除暂存）。

### 5. W1/W2 合并复核（各抽 2 个关键断言点对源码）

| # | 工位报告的关键断言 | 复核方法 | 复核结果 |
| --- | --- | --- | --- |
| W1-a | `CONDUCT_PROMPT_TEXT` 为导出静态字符串、283 码点，含四条纪律关键短语与 AGENTS.md 指引 | 独立进程 import 常量：`typeof`、码点计数、短语 includes | `type=string`、`codePoints=283`、五短语全 true；与报告一致 |
| W1-b | effect 三口径实际值 6/10/5（非计划 7/10/6），test.mjs [44] 已同步「3 提示 / 10」 | `node scripts/effect-probe.mjs` 复跑 + grep [44] 断言文案 | 探针输出 6 / 5 / 10（顺序为基线/disabled/全服务，数值与报告一致）；[44] 文案「投影 + 3 提示 + 3 闸 + 看门狗 + 委派提示 = 10 个 effect」在位 |
| W2-a | 新模块 gate-notice.mjs 231 行、零依赖叶子（不 import 任何 lib 模块）；TTL 20 分钟、容量 512、读后清 | `wc -l` + grep `from '` + 新套件 §1 共 21 条断言实跑 | 231 行；零 import；§1.1-§1.21 在本批全量中 50/0 全绿；与报告一致 |
| W2-b | gate.mjs / notice.mjs 各恰 1 处 import gate-notice；gate.mjs 4 处 noteGateDegraded；串行检测两段齐全；notice 注入段两个 section push | grep 计数 + 静态护栏 §4.3/§4.4/§4.5 实跑 | import 1/1；noteGateDegraded 4 处；markSerialEnd / maybeNoteSerialSuspect 两段；notice.mjs:1814 gate-degraded、:1817 serial-suspect 各 1 处 push；与报告一致 |

合并复核结论：W1/W2 落盘报告的关键断言点与当前源码/实测一致，本批全量 33 套件复跑覆盖两工位新套件（41/0、50/0）与相邻套件，未发现合并引入的回归或口径漂移。

## 文件

只读（未改，仅阅读/核对）：

- `lib/services.mjs`（CONDUCT_PROMPT_TEXT 与第三段注册，W1 产物）
- `lib/gate.mjs`、`lib/notice.mjs`、`lib/gate-notice.mjs`（W2 产物）
- `test/test-conduct-prompt.mjs`、`test/test-gate-notice.mjs`（W1/W2 新套件）
- `test/test-main-2.mjs`（[44] 已由 W1 同步）、`test/test-functional.mjs`
- `scripts/pre-commit.mjs`（机检逻辑）、`AGENTS.md`、`docs/CONFORMANCE.md`、`docs/MUTATION-PARALLEL.md`
- `test/test-mutation.mjs` 既有 M1-M150 段（只读，未改动）

写入（本工位写域）：

- `package.json`：version 1.3.0-dev → 1.3.1-dev；test:all 追加两个新套件（31 → 33）。
- `scripts/test-counts.mjs`：SUITES 追加两个新套件（31 → 33）+ 头注变更记录同步。
- `scripts/effect-probe.mjs`：全服务 expected 9 → 10、头注 → 10、注释「2 条提示 effect」→「3 条」。
- `update.md`：顶部新增 1.3.1-dev 条目（29 行，未改旧条目）。
- `lib/index.js`：仅注释 5 处数字同步（2 提示/9 → 3 提示/10；6/9/5 与 6/5/9 → 6/10/5 与 6/5/10）；`git diff` 确认零代码行变更。
- `docs/PACKAGE-README.md`、`docs/TIER-ROUTING.md`：effect 口径各 1 行（6/5/9 → 6/5/10；全服务 9 → 10）。
- `test/test-mutation.mjs`：SUITES 30 → 32（+ 头注与数组注释同步）；M151-M153 入组（含批次注释块）；既有 M1-M150 一字未改。
- `reports/conduct-gate.md`：本报告。

写域外最小必要改动（已在 update.md 与本节明示）：

- `test/test-gap-client.mjs`：8 处套件计数断言（TC-13/14/16/20/21/23/28：31 → 33；TC-37 BADGE_DIR 33 → 35），只改期望值/标题与变更注记。
- `test/test-main-4.mjs`：`[63] W7-1` 版本期望 1.3.0-dev → 1.3.1-dev（标题同步）。
- 原因：不改则版本与套件注册验收必然红 9 条断言（首跑实测），全量 33 套件 0 失败的验收不可达；改动仅数字与标题，无其它断言语义变化。

未改：`lib/services.mjs` / `lib/gate.mjs` / `lib/notice.mjs` / `lib/gate-notice.mjs` / 两个新测试文件（W1/W2 产物），未 git 提交、未部署。

## 决策

1. **effect 口径按实际行为收口（6/10/5），不凑计划口径 7/10/6**：采纳 W1 报告决策第 3 条的理由——fakeCtx 基线两档不提供 systemPrompt 服务、整段注册静默跳过，不登记 no-op effect 符合 FIX17 纪律；强凑 7/10/6 需违背「服务缺失静默跳过」并让 gap-notice 的两条 6 断言变红。计划值 7/10/6 作为口径差异在 update.md 留痕。
2. **套件注册三处联动**：package.json test:all、test-counts SUITES、test-mutation SUITES 同批同步（31 → 33、30 → 32）。第三步是锚红点可被抓到的前提——新锚的预期红点套件不入变异闸运行集合时，全量跑会恒判「未抓到」（W5 已实证的教训）。
3. **写域外最小必要同步两文件**：版本注册与套件注册的必然连带（`[63]` 版本断言、gap-client 的 8 处套件计数），只改数字与标题、不改语义；已在 update.md 批次内容第 4 行与报告「文件」节明示，供 lead 终审确认归属。
4. **候选锚宁少勿假**：本批只取任务书要求的 3 条（1 条文案类 + 2 条接线类），W2 候选表其余 8 条按「同链路/同维度重复覆盖、留待发版批」逐条登记理由；既有 M1-M150 一字未改。
5. **文档只同步 effect 口径两处**：按任务书写域执行；`docs/PACKAGE-README.md` 的「常规套件 21 个 / 36 个变异锚点」等属 1.1.0 历史文档口径，不在本批写域，未改（记入「未解决问题」）。
6. **机检用临时暂存、验后撤销**：pre-commit 只读暂存区，为让「顶部小节是本提交新增」判定有效，临时 `git add` 本批 5 个写域文件跑机检，通过后立即 `git restore --staged` 还原，工作树不改、不提交；报告留痕命令与结果。

## 未解决问题

1. **历史文档口径未随本批同步**（写域外）：`docs/PACKAGE-README.md` 仍写「常规套件 21 个」「36 个变异锚点」，`docs/MUTATION-PARALLEL.md` 与 `AGENTS.md` 仍写「150 锚 / 30 套件口径」；本批写域只含 effect 口径两处，建议发版批统一更新为 33 套件 / 153 锚。
2. **AGENTS.md 锚数与套件口径**：§二「当前 150 锚」与 §六「150 锚」未同步 153（不在本工位写域）；建议 lead 在提交前或发版批同步。
3. **client.js 的 CLIENT_REV 仍为 'v1.3.0-dev'**：未在本批写域，部署核对锚待发版批 bump 为 1.3.1 档。
4. **效果面未做全量 153 锚整跑**：按任务书只做三新锚 `--only` 定点验证（1/1 × 3）与 `--check-anchors` 153/153；全量整跑留给 1.3.1 发版批（单锚 75-77 秒量级，153 锚需分区并行，属长任务）。
5. **未部署**：随 lead 的 git 提交后同步 `~/.dsh/plugins/dsh-subagent-dispatch-control` 并重启宿主生效；W1 第三段提示与 W2 提醒文案的宿主实机观感未验证。
6. **W2 候选 C-J 共 8 条未入组**（见第三节表格），建议发版批评估补入；另 W2 报告遗留的「no-session-key 降级仍无模型可见通道」「串行检测仅在下一次委派时触发」两项设计边界本批未处理。
