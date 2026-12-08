# reports/inventory-i4.md — I4 运行时台账族盘点报告

> 工位：TEST-DOC 批次 / I4（运行时台账族盘点，worker 实现岗）
> 任务：task-47（已领取并完成）
> 写域：`test/coverage/I4.md`、`reports/inventory-i4.md`（本次仅写这两处）
> 时间：2026-12-08；仓库 `D:/桌面/github上传/dsh-subagent-dispatch-control`
> 阶段：仅盘点，未改任何实现；G4 及后续由 lead 另行通知，本工位未提前开工。

## 一、结论

1. 7 个运行时台账族模块（facts-store / ledger / run-registry / lifecycle / projection / services / interrupt，合计 3537 行）的主套件覆盖已完成映射：覆盖状态为 **充分 5（run-registry 经三闸间接、lifecycle、projection、services、interrupt）+ 较充分 1（ledger）+ 部分 1（facts-store）**；不存在零覆盖模块。
2. 行为断言总量（节级调用点口径）：test-integration 464 运行断言中约 130 条与本族直接相关；test-late-service 77 条全部为本族（projection）；test-resume 28 条；test-main-1..4 分片中本族节覆盖约 400 条调用点（§36 63、§37 49、§38 19、§40 12、§42 29、§45 39、§46 4、§51 19、§55 27、§56 23、§58 23、§59 26、§61 37、§69 27、[27] 12 等）。
3. 共登记 **18 条缺口**：高 3（G1 askWithDeadline 正常答复分支、G6 reset 墓碑、G8 agent/error 台账链路）、中 10（G2/G3/G5/G7/G9/G11/G12/G13/G17/G18）、低 5（G4/G10/G14/G15/G16），对应 18 条提案用例与约 51 条预计新增断言。
4. 关键发现：本域重点路径之一的 `ASK_TIMEOUT_MS` / `askWithDeadline`（90 秒提问超时、双保险）在主套件只有 **1 条**用例（test-main-2 §40.3 超时分支），正常答复、answerer 抛错、signal 透传/超时后 reject 的 unhandledRejection 抑制、常量值均无断言——这是本批最高优先级补测点。
5. `send_interrupt` 三通道回执的实现位于 `lib/tools.mjs`（interrupt.mjs 只持标志表），§61 的 B2-1-31~36 已充分覆盖；盘点按「标志表 + 回执编排同节」口径登记，供后续盘点的模块归属对齐。
6. 未发现需要立即修的正确性 bug；4 条疑似问题/设计注记已记录（见第五节），按要求只记录不修。

## 二、证据

### 2.1 覆盖映射（详见 `test/coverage/I4.md` 第一节）

| 模块 | 状态 | 代表性证据（节/行号） |
| --- | --- | --- |
| facts-store.mjs（183 行） | 部分 | §59 读路径间接 8 条（test-main-3.mjs:1730/1785-1798/1815-1826/1872-1891）；§40.3 超时 1 条（test-main-2.mjs:1368-1374）；`?query` 实例经 test-harness.mjs:154-160 |
| ledger.mjs（948 行） | 较充分 | §59 26 条（test-main-3.mjs:1640-1901）；§55 ledgerSnapshot 3 条 + settleFacts 2 条（817-847）；resume §B 6 + §C 15（test-resume.mjs:151-290）；§61 记账 3 条（2493-2510） |
| run-registry.mjs（402 行） | 充分（间接，经三闸） | §36 63 / §37 49 / §38 19 / §40 12 / §42 29 / §45 39（test-main-2.mjs）；integration §23 14 + §24 74（test-integration.mjs:3517-4374） |
| lifecycle.mjs（274 行） | 充分 | §69 27 条（test-main-4.mjs:1870-2041，A1-A10/B1-B7/C1-C4/D1-D4/E1-E2） |
| projection.mjs（977 行） | 充分 | late-service 12 用例 77 断言（test-late-service.mjs:265-578）；§55 27、§58 A-06 7（test-main-3.mjs:737-855/1397-1438）；[27] 12（test-main-1.mjs:1664-1737）；integration §6b 14、§3 5、§15.1/15.2 2、§20.10-12 3 |
| services.mjs（293 行） | 充分 | §46 4（test-main-2.mjs:2990-3040）；§51 19（test-main-3.mjs:341-463）；integration §20 子集 19（2433/2544-2579/2702-2832）；resume §D 7（test-resume.mjs:291-318） |
| interrupt.mjs（460 行） | 充分 | §61 37 条 B2-1-1~36（test-main-3.mjs:2301-2745）；resume §B 6（记账读取） |

### 2.2 test.mjs 四分片本族段归属（详见 I4.md §1.3）

- main-1：part01-12，本族 [27]（1664-1737）+ services 分叉 [23]/[26b]/[3]/[24]。
- main-2：part13-25，本族 [36]/[37]/[38]/[40]/[42]/[45]/[46]。
- main-3：part26-36，本族最密集：[51]/[55]/[56]/[58]/[59]/[61]。
- main-4：part37-43，本族 §62 静态护栏（382）+ 节末 [69]（1870-2041）。
- 归属唯一、无跨分片重复；核对发现 [1]/[56]/[67]/[68] 四节用 `console.log` 而非 `sectionMark`（用 grep `sectionMark` 盘点会漏），已在 I4.md 记录；[56] 是 ledger 磁盘 append 的间接入口。

### 2.3 缺口证据（详见 I4.md §2.1）

- G1：`askWithDeadline` 全仓 grep 命中 2 处（`lib/tools.mjs:3316` 调用 + `test/test-main-2.mjs:1368` 超时用例），正常答复/error 分支 0 命中。
- G6：主套件 grep `墓碑`/`appendEpochResetTombstone`/`kind: 'reset'` = 0；全仓仅 `test/test-tier-ledger.mjs:580`（非本批主套件）。
- G8：主套件 grep `childRunOf`/`rememberChildRun`/`ledgerRecordError` = 0；全仓仅 `test/test-agent-error.mjs`。
- G7：`foldLedgerEvent` 全仓 grep = 0。
- G11-G13：`ttlRequiresPositive`/`invalidStartedAtExpired`/`turnCap`/`bucketCap`/`turnTouch` 在 test/ = 0 命中。
- G17：`interruptFlagState().targets`/`.parents` 在 test/ = 0 命中。
- G18：敌对 getter（`get session() { throw }`）在 test/ = 0 命中。

## 三、文件

### 3.1 只读清单（实读，未改）

- lib/facts-store.mjs（183 行，sha256 前缀 c45fc31e）
- lib/ledger.mjs（948，ecd125ee）
- lib/run-registry.mjs（402，1faf9b93）
- lib/lifecycle.mjs（274，3146a7f8）
- lib/projection.mjs（977，36fc0f51）
- lib/services.mjs（293，fd6071c9）
- lib/interrupt.mjs（460，9753236d）
- 装配/调用链实读：lib/gate.mjs（292/295/296-311/343-367/429/463/492-493/696-712）、lib/tools.mjs（38-42/93/3315-3340）、lib/command.mjs（43-45/334-340）、lib/notice.mjs（236/254）、lib/todo-gate.mjs（144/243-253）、lib/dispatch-gate.mjs（67）、lib/index.js（21-29）
- 测试套件实读：test/test-integration.mjs、test/test-resume.mjs、test/test-late-service.mjs、test/test-harness.mjs、test/test.mjs、test/test-main-1..4.mjs、test/support.mjs

### 3.2 写入清单

- test/coverage/I4.md（新建，覆盖映射 + 缺口清单 + 18 条提案）
- reports/inventory-i4.md（本文件，五段报告）

`git status --short` 应只显示这两个新增文件（test/ 与 reports/ 均在 .gitignore 覆盖范围之外？test/ 与 scripts/ 在 .gitignore 内，reports/ 不在）。

## 四、决策

1. **盘点口径**：断言数分两口径——套件级用官方结果行/update.md 实测（integration 464、test.mjs 1752、resume 57），节级用源文件 `check(`/`ok(` 调用点计数并逐表标注，避免把「调用点数」冒充「运行计数」。
2. **覆盖状态判定**：以「主路径 + 主要降级分支是否有可观测断言」为准；间接覆盖（经 gate/todo-gate/dispatch-gate/index.js 装配面）计入，但必须注明装配点行号，不把间接覆盖记成直接覆盖。
3. **缺口优先级**：按安全/正确性语义（高）> 降级/回退/容量/生命周期（中）> 诊断字段与防御兜底（低）排三档；高风险仅 3 条，集中补测即可，不建议为低风险缺口扩套件。
4. **写域自律**：只新建 test/coverage/I4.md 与 reports/inventory-i4.md；lib/ 与既有 test/ 一行未改；疑似问题只记录。
5. **本阶段不做**：不修任何代码、不改 test-mutation 锚表、不新增测试文件（提案落点写在 I4.md §2.4，等 lead 的 G4 通知再执行）。

## 五、未解决问题

1. **提案落点待 lead 定**：I4-N01~N05 与 I4-N15 建议新建独立套件（`test/test-facts-store.mjs`、`test/test-services-unit.mjs`），这需要同步改 `scripts/test-counts.mjs` SUITES 与 package.json——超出本工位写域，需 lead 裁决是否采用「并入既有分片」替代。
2. **G1/G2 是否补变异锚**：askWithDeadline 两分支属「修坏必红」候选，但锚表以 test/test-mutation.mjs 为单一事实源（当前 113 锚），补锚需顺延编号并在 update.md 留痕；本阶段只建议不执行。
3. **疑似问题 4 条仅记录**（I4.md §2.3）：run-registry 与 gate 的删除逻辑重复实现（设计注记，M15 锚依赖）、askWithDeadline 错误语义未测、send_interrupt 三通道归属 tools.mjs、interruptFlagState 诊断字段无断言。均未修。
4. **test-agent-error.mjs / test-tier-ledger.mjs 的覆盖归属**：这两个次套件实际承担了 ledger 的 agent/error 链路与 reset 墓碑覆盖（G6/G8），但不在本批「主套件」清单内。若后续把次套件也算入台账族覆盖基线，G6/G8 的优先级可从「高」下调为「中」——建议 lead 在 G4 阶段明确覆盖基线口径。
