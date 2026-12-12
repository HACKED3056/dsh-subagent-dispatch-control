# 并发判断会话级开关批次汇总报告（W5 收口工位）

> 工位：w5-flow-docs（task-95，owner 领取后完成）
> 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control
> 批次：1.3.0-dev「并发判断干预层」会话级开关（默认关）；实现由 W1-W4 完成，本工位负责文档、变异锚、全量与机检收口
> 日期：2026-12-11（Asia/Shanghai）

## 一、结论

本批收口完成，验收块全部落地，判定 GO（提交与部署归 lead）：

1. **版本与文档**：package.json 1.2.0 → 1.3.0-dev；test:all 28 → 31 套件并登记三个并发判断开关套件；scripts/test-counts.mjs SUITES 28 → 31（与 test:all 集合逐条一致，机检双计数分列）；批次标记 v1.1.2 → 1.3.0-dev 在 lib/*.mjs 与 client.js 共 37 处注释行逐处替换（代码行零改动，grep 剩余 0）；AGENTS.md §三补开关边界（闸关不等于授权纪律豁免）、§七补开关一句话、§二与§九锚数 142 → 150、§二套件口径 27 → 30；docs/PACKAGE-README.md 新增「3c. 并发判断会话级开关」机制段（默认关 / 两入口 / 关态边界 / 观察面保留清单 / UI 与命令撤销差异）；update.md 顶部新增 1.3.0-dev 条目（只追加不改旧条目）；TODO.md 同批销已办并登记遗留与候选。
2. **变异锚**：M20 按 lib/gate.mjs 现状缩进重指向（语义与 expect 不变），`--only=M20` 抓取率 1/1 + 退出码 0；新增 M143-M150 共 8 锚（三闸旁路 2、suggest 关态短路 1、提示段关态分支 1、/dispatch 子命令解析 1、off 撤销摘批准 1、flowEnabledOf 脏值回退 1、菜单开关行读数 1）；变异闸 SUITES 27 → 30（纳入三个 flow 套件，否则新锚红点无套件覆盖）；`--check-anchors` 142 → 150 全绿；M143-M150 逐锚 `--only` 全部生效、抓取率各 1/1、退出码各 0。既有 M1-M142 除 M20 重指向外一字未改。
3. **全量与机检**：`npm run test:all` 31 套件链路退出码 0；`node scripts/test-counts.mjs` 31/31 全绿（汇总行合计 6404 通过 / 0 失败，静态 assert. 另计 1807，两口径分列不相加）；`node test/test-mutation.mjs --check-anchors` 150/150；`node scripts/pre-commit.mjs`（临时 stage 后跑、跑完 reset，未提交）通过：update.md + TODO.md 同批、顶部新增条目、测试数字、锚号变化 142 → 150 字段合格。
4. **未做（如实）**：全量 150 锚变异闸整跑不在本批（整跑型长任务留待发版批，已写进 TODO.md）；未 git 提交、未部署、未发版；菜单开关行无 GUI 真机点验。

## 二、证据

### 2.1 npm run test:all（31 套件）

- 命令：`npm run test:all`，日志 `/tmp/w5-testall2.log`；末行 `TESTALL_EXIT:0`。
- 套件数核对：package.json 的 test:all 命令按 `&&` 拆分恰 31 条（脚本实测）；scripts/test-counts.mjs 的 SUITES 恰 31 条；两清单差集为空（test-gap-client TC-17 守护）。
- 第一次全量跑（`/tmp/w5-testall.log`）在 test-tier-policy 之后被 Node 内部模块错误中断：`TypeError: Getter must be a function: [object Unknown]`（栈在 `node:internal/crypto/util` / `createSupportedAlgorithms`，与插件代码无关）；随后单跑 test-command-dispatch 103/0、test-harness rc0，并在同一工作区完整重跑第二次 rc=0。记录为环境性瞬时故障，不粉饰为一次通过。

### 2.2 test-counts 实测矩阵（权威数字来源）

`node scripts/test-counts.mjs`（31 套件，各独立临时 DSH_TP_HOME；末行「汇总：31 套件，31 全绿；全部退出码 0」）：

| 套件 | 通过 | 失败 | 退出码 |
|---|---:|---:|---:|
| test/test.mjs | 1756 | 0 | 0 |
| test/test-client.mjs | 1571 | 0 | 0 |
| test/test-badge-client.mjs | 567 | 0 | 0 |
| test/test-badge-integration.mjs | 86 | 0 | 0 |
| test/test-integration.mjs | 477 | 0 | 0 |
| test/test-functional.mjs | 21 | 0 | 0 |
| test/test-contract.mjs | 34 | 0 | 0 |
| test/test-late-service.mjs | 12 | 0 | 0 |
| test/test-notice-cap.mjs | 19 | 0 | 0 |
| test/test-agent-error.mjs | 46 | 0 | 0 |
| test/test-badge-sync.mjs | 65 | 0 | 0 |
| test/test-concurrency-count.mjs | 88 | 0 | 0 |
| test/test-plan-gate.mjs | 475 | 0 | 0 |
| test/test-resume.mjs | 60 | 0 | 0 |
| test/test-tier-card.mjs | 61 | 0 | 0 |
| test/test-tier-command.mjs | 93 | 0 | 0 |
| test/test-tier-config.mjs | 45 | 0 | 0 |
| test/test-tier-inject.mjs | 39 | 0 | 0 |
| test/test-tier-ledger.mjs | 59 | 0 | 0 |
| test/test-tier-policy.mjs | 57 | 0 | 0 |
| test/test-command-dispatch.mjs | 103 | 0 | 0 |
| test/test-flow-command.mjs | 61 | 0 | 0 |
| test/test-flow-gates.mjs | 33 | 0 | 0 |
| test/test-flow-tool.mjs | 36 | 0 | 0 |
| test/test-harness.mjs | 0 | 0 | 0 |
| test/test-gap-gates.mjs | 65 | 0 | 0 |
| test/test-gap-tier.mjs | 71 | 0 | 0 |
| test/test-gap-workflow.mjs | 127 | 0 | 0 |
| test/test-gap-runtime.mjs | 44 | 0 | 0 |
| test/test-gap-notice.mjs | 52 | 0 | 0 |
| test/test-gap-client.mjs | 181 | 0 | 0 |

双口径（分列、不相加）：

- 汇总行 check：**6404 通过 / 0 失败**（31 套件；test-harness 零断言按 0 计）。
- 静态 `grep -c 'assert.'`：**1807 行**（同一 31 套件集合逐文件求和；多数套件用自定义 checker，此项仅作断言规模证据）。

### 2.3 变异锚矩阵（M20 + M143-M150）

`--check-anchors`：**150/150 通过**（find 串各命中恰 1 次）。
`--only` 定点红验证（每锚独立进程；四路分区并行，日志 `/tmp/w5-mut-a..d.log`、`/tmp/w5-mut-m20.log`；每锚均「替换已生效」+ 抓取率 1/1 + 退出码 0）：

| 锚 | 文件 | 变异 | 抓到的套件与断言（实测） | 耗时 |
|---|---|---|---|---:|
| M20（修后复验） | lib/gate.mjs | key===undefined 降级分支改 if (false) | test.mjs [36] 降级分支 warn / 不进入确认判定（2 条） | 69.8 秒 |
| M143 | lib/gate.mjs | 并发确认闸 `if (flowOff)` → `if (false)` | test-flow-gates §1.1、§3.1、§4 默认关两形态（6 条） | 98.5 秒 |
| M144 | lib/dispatch-gate.mjs | 派发硬闸 `if (flowOff)` → `if (false)` | test-flow-gates §1.3、§3.5、§4 默认关两形态（6 条） | 85.7 秒 |
| M145 | lib/tools.mjs | 删除 suggest_concurrency 关态短路 | test-flow-tool §1.1-§1.3、§1.7 等（11 条） | 97.9 秒 |
| M146 | lib/services.mjs | 提示段关态分支改 if (false) | test-flow-tool §4.7-§4.9；test.mjs 关态提示段 2 条；test-resume D8-D10（共 8 条） | 89.5 秒 |
| M147 | lib/dispatch-command.mjs | off\|on 子命令分支改 if (false) | test-flow-command 22 条（§2 八例解析、幂等、usage/关态引导） | 100.2 秒 |
| M148 | lib/dispatch-command.mjs | 删除 off 撤销确认 + 摘计划批准 | test-flow-command §3.5/§3.6/§3.7（3 条） | 89.6 秒 |
| M149 | lib/flow-state.mjs | 脏值回退由默认关改为 true | test-flow-command §1.3/§1.4/§1.5；test-flow-tool §2.3 | 100.4 秒 |
| M150 | client.js | 开关行读数 `=== 'on'` → `!== 'off'` | test-client「② 开关读数只认字面量 on」；test-badge-client ② 三态（badge-client 以失败退出） | 89.7 秒 |

- 每锚还原后复跑全绿、lib/ 指纹与初始一致（脚本逐锚输出）；四路分区均「还原复跑重试留痕：无」。
- 全量 150 锚整跑未执行（见第五节）。

### 2.4 语法与静态护栏

- `node --check` 通过：lib/gate.mjs、lib/todo-gate.mjs、lib/dispatch-gate.mjs、lib/plan-gate.mjs、lib/services.mjs、lib/tools.mjs、lib/dispatch-command.mjs、lib/flow-state.mjs、client.js、scripts/test-counts.mjs、test/test-mutation.mjs、test/test-gap-client.mjs、test/test-main-4.mjs（package.json 经 JSON.parse 校验）。
- 批次标记：`grep -n 'v1\.1\.2' lib/*.mjs client.js` → 0 处（改前 37 处，全部注释行）。
- 本批未动 lib/ 与 client.js 的代码行（git diff 复核：client.js/lib/* 的差异全部来自 W1-W4 已交付实现 + 本工位注释替换）。

### 2.5 机检

- `node scripts/pre-commit.mjs`（staged 含插件改动面）：输出「变更日志机检通过：update.md + TODO.md 同批、顶部新增条目、测试数字与锚号变化字段合格。」退出码 0；跑完 `git reset` 复原索引，未提交。

## 三、文件

### 3.1 只读（先读后改的参考文件）

- reports/flow-w1.md、flow-w2.md、flow-w3.md、flow-w4.md（四工位交付报告；锚候选、测试基线、开关机制口径）
- update.md 头注（变更日志完整字段清单）、scripts/pre-commit.mjs（机检口径）、scripts/test-counts.mjs（口径注释）
- test/test-mutation.mjs 既有锚表与入组流程注释（M20、M138-M142 写法与 M79 假锚教训）
- lib/flow-state.mjs、lib/gate.mjs、lib/todo-gate.mjs、lib/dispatch-gate.mjs、lib/plan-gate.mjs、lib/services.mjs、lib/tools.mjs、lib/dispatch-command.mjs、client.js（锚串与注释落点核对）
- test/test-flow-command.mjs、test-flow-gates.mjs、test-flow-tool.mjs（定点红点断言口径）
- TODO.md、AGENTS.md、docs/PACKAGE-README.md（同批更新前现状）

### 3.2 写入清单

- package.json（version 1.3.0-dev；test:all 注册三个 flow 套件）
- scripts/test-counts.mjs（SUITES 28 → 31，头注同步）
- AGENTS.md（§二锚数与套件口径、§三开关边界、§七开关一句话、§九锚数）
- docs/PACKAGE-README.md（新增 3c 开关机制段）
- update.md（顶部新增 1.3.0-dev 条目，只追加）
- TODO.md（新增本批收口节 + 已完成归档一条）
- test/test-mutation.mjs（M20 find/replace 重指向；SUITES 27 → 30；新增 M143-M150 与注释；既有 M1-M142 除 M20 外未改）
- test/test-main-4.mjs（W7-1 版本期望 1.2.0 → 1.3.0-dev；写域外最小必要同步，见决策 4）
- test/test-gap-client.mjs（TC-13/14/16/20/21/23/28/37 期望 28 → 31、30 → 33；写域外最小必要同步，见决策 4）
- lib/dispatch-command.mjs、lib/dispatch-gate.mjs、lib/flow-state.mjs、lib/gate.mjs、lib/plan-gate.mjs、lib/services.mjs、lib/todo-gate.mjs、lib/tools.mjs、client.js（仅批次标记注释行 v1.1.2 → 1.3.0-dev，共 37 处；代码零改动）
- reports/flow-switch.md（本报告）

未触碰（非本工位写域，保持原样）：lib/index.js（W1 已交付）、reports/flow-w1..w4.md、locale/*.json、其余 lib/*.mjs 与 test/*.mjs；未 git 提交、未部署。

## 四、决策

1. **变异闸 SUITES 27 → 30**：M143/M144 红点在 test-flow-gates、M145/M146 在 test-flow-tool、M147-M149 在 test-flow-command；若不入 SUITES，锚在变异闸里恒判「未抓到」，等于假锚。代价是单锚耗时从约 73-101 秒（27 套件）升至本批实测 85.7-100.4 秒（30 套件，四路并发窗口内），AGENTS.md §二口径同步为 150 锚 / 30 套件。
2. **M20 只重指向不改语义**：W2 把会话键读取与降级分支前移导致缩进减两格，find 串按当前 lib/gate.mjs 改写（4 空格 if / 6 空格注释），replace 保持「去掉降级分支」同义；修复后定点 1/1、红点仍在 test.mjs [36] 两条降级断言。
3. **锚候选取舍**：8 条名额按任务书覆盖八类；W2 第三条（todo-gate 旁路）与 W3 第二、四条未入组，逐条处置写进 TODO.md（宁可少入组，不入假锚）；W1/W4 报告未列锚候选，M147-M150 由本工位按实现落点设计。新增锚的 expect 文本按 `--only` 实测红点回填，不写未验证的断言名。
4. **写域外的最小必要同步（如实报告）**：package.json 版本改 1.3.0-dev 会使 test-main-4 W7-1（硬编码 1.2.0）变红；test:all/SUITES 改 31 会使 test-gap-client 的 8 条计数断言（28/30）变红。为使「npm run test:all 31 套件 0 失败」成立，对上述两个测试文件只改期望值与标签文案（断言条数不变），并在报告与 TODO 记录；这是版本与套件注册的机械镜像，不改变被测行为。
5. **双计数分列**：汇总行 check 6404 与静态 assert. 1807 是两种口径（自定义 checker 与 node:assert），按仓库既有纪律分别给出、不相加；update.md 与报告口径一致。
6. **标记替换方式**：逐处用精确编辑（37 次按行替换），不做全局 sed；改完对全部涉及文件跑 node --check，并 grep 复核剩余 0 处。
7. **机检的 staged 做法**：仓库未提交，pre-commit 读暂存区；用 `git add -A` + 跑脚本 + `git reset`（不入提交、不改工作树）取得真实机检结果，避免「未暂存时跳过的假通过」。

## 五、未解决问题

1. **全量 150 锚变异闸整跑未在本批执行**：整跑型长任务（按 30 套件口径外推约 3.5-4.2 小时单跑，四路并发分区约 60-75 分钟），按任务书留给发版批；本批只做 `--check-anchors` 150/150 与 M20/M143-M150 定点红验证。已登记 TODO.md「待发版批」。
2. **提交、部署与发版待 lead/用户拍板**：update.md 的提交 hash 与部署状态为占位「待 lead 落笔」；未 git 提交、未部署、未发版。部署需按 AGENTS 纪律同步 ~/.dsh/plugins/dsh-subagent-dispatch-control 并重启宿主。
3. **无 GUI 真机点验**：子代理模型菜单「并发判断」开关行的真实外观、点击切换、回显刷新与 i18n 文案只有逻辑测试（test-badge-client 567/0、test-client 1571/0），本工位无浏览器；建议有 GUI 的工位/用户点验一次。
4. **未入组锚候选**：W2 的 todo-gate.mjs 旁路、W3 的「短路挪到 scoreTask 之后」与「关态分支写 notePlanIntent」未入组（理由见决策 3 与 TODO.md）；下一锚批次可补 todo-gate 一条（红点 test-flow-gates §1.2/§3.3）。
5. **本会话新候选未修**：计划书路数解析为全文扫描，解释文字里的路数字样会被当成显式路数；候选改进（解析限定到计划结构段，或批准回执如实显示解析路数与来源）已登记 TODO.md「新候选」，属行为变更，本批不动。
6. **test/ 与 scripts/ 在 .gitignore**（仓库既有事实）：本批对 test/scripts 的改动不出现在 git status/diff，交付以工作区文件为准；pre-commit 机检因此读不到 test/scripts（脚本只校验 update.md/TODO.md 与插件面）。
7. **首次全量跑的 Node 内部瞬时错误**：`Getter must be a function: [object Unknown]`（node:internal/crypto/util）未复现，第二次 31 套件全绿；记录为环境性故障，不排除与并发跑测试/机器负载有关，后续如复现再报宿主。
