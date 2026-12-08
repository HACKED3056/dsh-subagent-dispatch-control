# inventory-i6 —— 客户端入口脚本族盘点报告

- 工位：TEST-DOC I6（阶段 1，只读盘点）
- 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control；HEAD 6014020；日期 2026-12-08；node v24.21.0
- 覆盖口径：用户裁决 Q5=A —— client.js 只做 Node 侧模拟覆盖盘点，不做活体浏览器测试
- 交付物：test/coverage/I6.md（覆盖映射 + 缺口清单与新用例提案）

## 一、结论

1. 五个对象盘点完成。client.js 覆盖充分：两半各有行为主套件（test/test-client.mjs 1523 通过 / 0 失败，面板半 107 节；test/test-badge-client.mjs 505 通过 / 0 失败，徽标半 20 节），合计 2028 条运行断言；另有 test-agent-error [D] 15 个用例点的 errorAt 贯通、源码护栏 7 条用例、包元数据 1 条用例、变异锚 8 条。
2. lib/index.js 装配主路径覆盖较充分：apply 在 4 个套件被真实调用（test.mjs 四分片代码行 apply 调用点 59 处，运行时 1752 断言；test-command-dispatch §1.8/§1.9；test-late-service 六时序 12 通过；test-tier-card 61 通过；test-badge-integration §0/§1 导出面 6 用例），effect 计数契约由 [44] 精确钉死（6 / 5 / 差值 1 / 全服务 9）。但 Config 有效 schema、inject 声明、config 透传、badge 异步安装失败降级、两段装配顺序均无断言，且 lib/index.js 在 113 条变异锚中占 0 条。
3. scripts/pre-commit.mjs 与 scripts/test-counts.mjs 均无任何自动化测试：test/ 下 28 个 .mjs 文件无一 import、spawn 或断言这两个脚本（唯一提及是 test/test-mutation.mjs:75 的参照注释）。pre-commit 仅有 2026-12-07 报告中的手工五场景复现（reports/audit-verify-docs-2.md:22 与 2.5 节）；test-counts 仅有文档把它当数字来源。两者虽已入库，但属关键仓库工具，按 P1 处理。
4. test/support.mjs 无专属套件，但作为断言底座间接覆盖很高：test.mjs 的 1752 条断言全部经其 checker/check 计数，43 个导出名称全部被 5 个消费方引用，fakeCtx 43 个构造点、fakeAgent 43 个构造点、confirmGate 3 个调用点、deepFreeze 2 个调用点。其自有分支（Proxy 陷阱、inject 回调异常、on 移除语义、effect disposer、fakeAgent options、route 助手边界、getCurrentSection、冻结语料条数）无直接断言。
5. 缺口共 33 条：P1 9 条、P2 15 条、P3 9 条。其中 scripts 两对象 13 条（I6-11 至 I6-23）、support.mjs 10 条（I6-24 至 I6-33）是「无专属套件」的直接后果，建议 G6 阶段优先落这两块；client.js 3 条、lib/index.js 7 条由主套件增量补充。疑似问题 9 条，均 P3 级，只记录不修。
6. 读数纪律：未整跑 scripts/test-counts.mjs（21 个套件整跑预计超过本工位 15-20 分钟预算），该对象的解析逻辑本次只做源码逐行核对，未做行为验证，报告中已如实标注。

## 二、证据

1. 实跑基线（临时 DSH_TP_HOME = D:/tmp/i6-home，全部 0 失败）：

| 套件 | 结果 | 用途 |
|---|---:|---|
| test/test-client.mjs | 1523 通过 / 0 失败 | client.js 面板半主套件（107 节，节内运行断言 1518 + 节前 5） |
| test/test-badge-client.mjs | 505 通过 / 0 失败 | client.js 徽标半主套件（20 节） |
| test/test.mjs | 1752 通过 / 0 失败 | lib/index.js 装配主证据（四分片聚合） |
| test/test-badge-integration.mjs | 86 通过 / 0 失败 | lib/index.js 导出面（§0-§1）、badge 安装接线 |
| test/test-late-service.mjs | 12 通过 / 0 失败 | lib/index.js apply 晚到服务六时序 |
| test/test-tier-card.mjs | 61 通过 / 0 失败 | lib/index.js apply 经真实确认卡路径 |
| test/test-agent-error.mjs | 46 通过 / 0 失败 | client.js errorAt 贯通（[D] 节 15 个用例点） |

2. client.js 结构证据（实读）：client.js:39-40 单 bundle load 与 id；徽标半 badgeSection=124；面板半 panelSection=3829；面板 __test=10347；合并 apply=10537-10550（双 section 隔离 try/catch=10548-10549）；合并 __test=10552；__badge=10556。test/test-client.mjs 节头与运行断言逐节取数见 test/coverage/I6.md 1.1.1 表（107 行），test/test-badge-client.mjs 见 1.1.2 表（20 行，[8] 节静态 72、运行 71 的分支差已在表中体现）。
3. lib/index.js 结构证据（实读）：name=53；Config=79-90（unclaimedWarnSeconds、reRemindSeconds、reRemindMax 三键默认值分别取 lib/notice.mjs:240/264/267 的 180/300/3）；inject=100；apply=106-133；两段装配 installReadSurfaces=141-214、installGates=223-348；badge 异步返回与 catch=127-132。Config 覆盖率证据只有 test/test-integration.mjs:4877-4882（字符串包含 reRemindSeconds/reRemindMax）；唯一带 config 的 apply 是 test/test-main-2.mjs:2710（仅 stuckWatcher.enabled）。
4. scripts/pre-commit.mjs 证据：321 行，13 个功能块行号见 test/coverage/I6.md 1.3 表；全仓仅 test/test-mutation.mjs:75 注释提及；手工复现记录在 reports/audit-verify-docs-2.md:22（五场景 a-e：rc 0/1/1/0/1）与 2.5 节（第 241 行起，临时 git worktree 方法）。本次实跑 CLI 三路径：--help rc0、--badarg rc2、仓库 staged 为空时跳过 rc0（pre-commit.mjs:178-181）。
5. scripts/test-counts.mjs 证据：101 行，功能块行号见 1.4 表；SUITES 21 条（31-38 行）含 test/test-command-dispatch.mjs，而 package.json 的 test:all 只有 20 条命令、不含该套件；BADGE_DIR（../01-route-badge）在本环境不存在（实测 ls 失败），故运行时输出 21 行而非 23 行。文档引用点：AGENTS.md:99、docs/PACKAGE-README.md:779、docs/FACTS-CONTRACT.md:6、docs/FLOW-COVERAGE.md:14/183、docs/TIER-ROUTING.md:110。
6. test/support.mjs 证据：365 行；checker/check=23-24；fakeCtx=97-286；fakeAgent=71-79；confirmGate=91-94；effect mock=120-124；on waterfall=216-239;Proxy=245-285；route 三助手=289-307；FROZEN_CORPUS=313-338；导出面=351-362；getCurrentSection=365。消费方 5 个：test.mjs:10 与 test-main-1..4；helper 调用点计数（已剔除注释行）：fakeCtx 43、fakeAgent 43、confirmGate 3、deepFreeze 2、routeTextOf 2、routeFromReport 1、routeFromNotice 1；FROZEN_CORPUS 引用 8 处（含 import 行）、FACT_* 各 5 处（含 import 行）。fakeCtx 选项覆盖：policy（[2] 起多节）、uiSelection（[10]/[16]/[17]/[18]/[20]/[22]/[51] 等）、team（[24]）、discovery 与 providers（[3]）、projections 三态（[27] 1696/1708/1724）、inject+systemPrompt（[44] 2711-2712）；on disposer 在 main-3:730。
7. 变异覆盖证据：test/test-mutation.mjs 锚表 113 条按文件统计，client.js 8 条（M24、M44、M73-M78），lib/index.js 0 条，test/support.mjs 与 scripts/ 0 条。
8. 非覆盖证据：test/test-resume.mjs:324 仅注释提及 client.js；test/test-concurrency-count.mjs:368/375 仅任务文本含 lib/client.js 字样；test/test-contract.mjs 与 test/test-integration.mjs 的 BADGE_DIR/client.js 指向机器安装的 01-route-badge 副本（D:/software/dsh/bundles/dsh-subagent-route-badge），与本仓 client.js 无关。

## 三、文件

只读清单（本工位未改一字）：

- 源码与配置：client.js、package.json、lib/index.js、lib/notice.mjs（只读默认值常量）、lib/badge-policy.mjs（只读 installBadgePolicy 形状）
- 套件：test/test-client.mjs、test/test-badge-client.mjs、test/test.mjs、test/test-main-1.mjs、test/test-main-2.mjs、test/test-main-3.mjs、test/test-main-4.mjs、test/test-badge-integration.mjs、test/test-late-service.mjs、test/test-tier-card.mjs、test/test-agent-error.mjs、test/test-command-dispatch.mjs、test/test-mutation.mjs、test/test-contract.mjs、test/test-integration.mjs、test/test-resume.mjs、test/test-concurrency-count.mjs、test/support.mjs、test/test-harness.mjs
- 脚本：scripts/pre-commit.mjs、scripts/test-counts.mjs
- 文档与报告：AGENTS.md、update.md（数字引用）、reports/audit-verify-docs-2.md、docs/PACKAGE-README.md、docs/FACTS-CONTRACT.md、docs/FLOW-COVERAGE.md、docs/TIER-ROUTING.md、docs/CONFORMANCE.md（机制引用核对）

写入清单：

- test/coverage/I6.md（新建，覆盖映射 + 缺口清单与新用例提案）
- reports/inventory-i6.md（本文件，新建）

仓库外临时产物（不入库、不影响仓库）：D:/tmp/i6-client.log、D:/tmp/i6-badge.log、D:/tmp/i6-test-main.log、D:/tmp/i6-badge-int.log、D:/tmp/i6-late.log、D:/tmp/i6-tiercard.log、D:/tmp/i6-gen.mjs（制表脚本）、D:/tmp/i6-home（实跑用 DSH_TP_HOME）。

## 四、决策

1. 断言口径采用「静态用例点 + 运行断言」双数字：静态点反映用例设计量，运行数反映实际执行量（循环会放大），并以运行数作为覆盖强度判据。该口径使 test-badge-client [8] 节静态 72 与运行 71 的分支差可见，避免把未执行分支算成已覆盖。
2. client.js 按 Q5=A 只盘点 Node 模拟覆盖：活体浏览器（真实 react-dom portal、CSS Anchor Positioning、动画时序、真实事件循环）不登记为缺口、不提案实现，只在覆盖状态里写明口径限制。
3. scripts 两对象按 P1 缺口处理，并采用「临时 git 仓库 / 临时插件树夹具」的验证方法提案：不把 fixture 数据落进仓库 test/，避免污染开发态测试资产；pre-commit 的 --install 场景也只写临时仓库 .git/hooks。
4. test/support.mjs 不因「间接支撑 1752 条断言」判定为已覆盖：只按 support 自身导出的分支逐条列缺口，间接覆盖事实单独写在覆盖状态里。
5. lib/index.js 的变异锚 0 条只登记为缺口 I6-10，并注明候选锚由后续 V 阶段入组；G6 阶段只写断言、不写锚，避免跨阶段职责混用。
6. 疑似问题只记录不修（只读纪律），共 9 条且均 P3；不因这些 P3 判定现有套件红灯，也不在报告中把它们写成已修复。
7. 未整跑 test-counts 与全量套件：时长超本工位预算，且全量套件回归属 R 阶段职责；本报告把未跑项写成未跑，不把静态核对冒充为行为验证。

## 五、未解决问题

1. test:all 20 条命令与 test-counts SUITES 21 条不一致（缺 test/test-command-dispatch.mjs）：是否补 package.json、是否把该差集纳入 test-counts 的自动对账，需 lead 裁决；本工位未改 package.json。
2. scripts 两对象无专属套件的归属：G6 已计划 test/test-gap-client.mjs 承载，但 pre-commit 夹具测试放 test/ 还是 scripts/ 旁仍待定；本报告按 test/ 提案。
3. lib/index.js 的 Config 基底 fallback 分支（index.js:75-78）依赖模块级 BadgeConfig.dict，无法在不改实现的前提下注入异常；是否接受源码护栏替代行为测试，待 lead 裁决。
4. test/support.mjs 两处观察待定性：support.mjs:25-26 的 pass/fail 死变量（W7-006 拆分残留）；on 移除最后一个 handler 后 listeners[event] 仍保留组合函数、不置 undefined（可能掩盖监听器泄漏）。属代码卫生还是功能缺陷，需后续确认；本阶段只记录。
5. pre-commit 的 4 条 P3 疑似问题（I6 缺口清单 2.3 末段）：数字正则假阳性边界、锚号变化动词表偏窄、linked worktree 下 --install 路径、失败输出信息量。是否进 TODO，待 lead 汇总。
6. test-counts 的 3 条 P3 疑似问题（2.4 末段）：spawnSync error 静默、注释「18 → 20」历史口径漂移、300s 超时路径不可快测。处置同第 5 条。
7. G6 阶段是否直接复用 I6-01 至 I6-33 作为用例 ID 并在 test/coverage/G6.md 回填断言数：建议复用，编号已按对象分组且互不冲突。
