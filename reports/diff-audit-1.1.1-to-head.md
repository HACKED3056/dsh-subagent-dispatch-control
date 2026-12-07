# reports/diff-audit-1.1.1-to-head.md — npm 1.1.1 → 当前 HEAD 全量差异审计

- 工位：diff-audit-head（task-20）
- 日期：2026-12-06
- 仓库：`D:/桌面/github上传/dsh-subagent-dispatch-control`（bash：`/d/桌面/github上传/dsh-subagent-dispatch-control`）
- 对比基线：`v1.1.1`（annotated tag，peel 后 `80c27b3` = npm latest 1.1.1 用户实际拿到的版本）→ `HEAD` `fd2f530`（`9ba2f7f` 之后仅文档提交；远程本地一致）
- 写域：仅本文件。`lib/`、`client.js`、`docs/`、`test/`、`reports/` 其它文件全部只读；未做任何修复、未改任何配置、未部署。
- 纪律：只读；中文、无 emoji；每项结论带证据（文件:行号 / 提交 hash / 报告引用）。

---

## 一、结论

1. **差异全貌**：13 个提交、35 个文件、+4706 / -154 行；其中产品代码 14 个文件（`lib/` 12 + `client.js` + `package.json`），文档 7 份，报告 14 份。功能增量横跨 6 个 issue 批次（#3、#4、#6 两批、#1-M1、#7、树接线），**不是微版本级改动**，升 1.2.0 在版本语义上成立。

2. **质量结论一句话**：六批工程质量整体高（测试全绿、87 锚全抓、fail-open/转义/单一文案源纪律基本贯穿），但**最新两批（#7 与树接线）引入了 5 项 P2 用户可见缺陷**，且都是「新功能自带的诚实性/正确性问题」，不是 1.1.1 行为回归；另有一项「并发确认卡接树」实为不可达通道（K1）。

3. **结论表（数字自洽）**：

| 维度 | 数量 | 明细 |
|---|---|---|
| 优化面（用户可感知的功能增量） | **11 组** | O1-O11，见 2.2 |
| 本期新引入 bug | **14 项** | P1 = **0**；P2 = **5**（N1-N5）；P3 = **9**（N6-N14） |
| 不该写的（死代码/第二实现/覆盖假象） | **5 项** | K1-K5，见 2.6 |
| 遗留自 1.1.1 的未修问题 | **8 项** | J1-J8，见 2.3.2 |
| 已知未修问题归位 | 7 项全部归位 | 本期引入 5 / 跨两界 1（A7）/ 流程状态 1（A4） |

4. **发版判定**：**值得升 1.2.0；新 bug 不构成技术阻塞（NO-GO 条件未触发），但为「有条件 GO」**。理由与前置项见第四节：无 P1 崩溃/数据损坏/1.1.1 行为回归；测试与锚在我独立复跑下全绿（见 2.1.3）。但 N1/N2/N5 与 WIP 解析修复正是本版卖点，建议闭合后再发布——否则 1.2.0 会把用户 2026-12-06 截图报告的那个 bug 原样打包。

5. **WIP 状态**：工作树有 2 个未提交文件（`AGENTS.md` +1 行、`lib/workflow-plan.mjs` +77 行）。`workflow-plan.mjs` 的两个容错函数**未接线、未测试、未部署**（部署目录 sha 对比仅该文件 DIFF，其余 4 个核心文件 MATCH）；本报告正文一律以 `v1.1.1..HEAD` 干净比对着笔，WIP 单独在 2.8 定性。

---

## 二、证据

### 2.1 基线与差异全貌

#### 2.1.1 基线校验

- `git rev-parse 'v1.1.1^{commit}'` → `80c27b335215fcb20179d581a23ce0a8dc785206`，提交信息 `chore: add screenshots.json, repository field, bump to 1.1.1`。与任务书给的口径一致。
- `HEAD` = `fd2f530`，`origin` 同 commit（`git log --oneline -1 origin`）。`git rev-list --count v1.1.1..HEAD` = 13。
- **注意**：`package.json` 的 `version` 在 HEAD 仍是 `1.1.1`（`:3`），与 npm latest 相同。这不是笔误——直接 `npm publish` 会被 npm 拒绝（版本已存在），所以「升 1.2.0」在流程上是**必须动作**，不仅是建议。

#### 2.1.2 批次分组与逐批数字（提交层面）

| 批次 | 提交 | 文件/行数 | 内容一句话 |
|---|---|---|---|
| 文档 | `d99ef34` | README 2/2 | README 版本徽标 1.1.0 → 1.1.1 |
| Issue#3 信号对账 | `54a69b2` | 5 files, +74/-14 | `mode.serial.dependentConflict`（事实码 36 → 37）+ `package.json` scripts |
| Issue#4 提醒收件箱 | `5da646b` | 3 files, +239/-55 | 持久化 v2（`delivered` 记账）+ 合并重投 + 面板积压角标 |
| Issue#6 A0/B′/D | `a474a04` | 4 files, +882/-26 | 执行者契约句、亲做检测、派发断流、面板「主模型亲做中」 |
| Issue#6 A0+/B0+ | `f902e9f` | 9 files, +444/-28 | 每路模型档（计划卡/回执/面板行）+ 路由偏离修 2 |
| Issue#1 M1 | `8fc9c67` | 15 files, +1318/-43 | 计划结构解析（新文件 `workflow-plan.mjs`）+ artifact 五段契约 + 修 2 |
| Issue#7 六工位 | `7cf74cb` | 17 files, +1450/-48 | effort 全链路 + 深档下钻 + 缩进树 + 三件套提示 |
| 树接线修复 | `9ba2f7f` | 2 files, +235/-3 | 计划结构树接进 `suggest_concurrency` 链（批准回执 + 确认卡） |
| 文档收尾 | `bf83cc5`/`a8fbf01`/`742c2b0`/`fd2f530` | 文档 | update.md/AGENTS.md/TODO.md 同步 |

`git diff v1.1.1..HEAD --stat` 全貌：`client.js` +431、`lib/notice.mjs` +845、`lib/tools.mjs` +571、`lib/dispatch-gate.mjs` +220、`lib/inject.mjs` +204、`lib/workflow-plan.mjs` +210（新）、`lib/dispatch-command.mjs` +116、`lib/plan-gate.mjs` +103、`lib/concurrency.mjs` +45、`lib/command.mjs` +16、`lib/index.js` +12、`lib/messages.mjs` +8、`lib/route.mjs` +4、`package.json` +10；报告 14 份 +update.md 83 行。

#### 2.1.3 数字对账（update.md 声称 vs 本工位独立复跑）

| 声称（update.md） | 声称值 | 本工位复跑 | 结论 |
|---|---|---|---|
| 树接线批次 integration | 459/0 | `node test/test-integration.mjs` → **459 通过 / 0 失败** | 一致 |
| test.mjs | 1752/0 | **1752 / 0** | 一致 |
| command-dispatch | 60/0 | **60 / 0** | 一致 |
| plan-gate | 232/0 | **232 / 0** | 一致 |
| tier-command（#7 声称 93） | 93/0 | **93 / 0** | 一致 |
| functional（#7 声称 21） | 21/0 | **21 / 0** | 一致 |
| 变异锚（#7 声称 61 → 87） | 87/87 | `--check-anchors` → **87/87 通过**（rc=0） | 一致；**M88-M91 确不在锚表**（见 2.3.1） |
| 锚号示例（AGENTS.md L33） | 仍写「44 → 61」 | 现锚数 87 | 文档滞后（既有，J7） |

说明：`test-client.mjs`（1523）、`test-badge-client.mjs`（505）等长套件未在本工位独立复跑（时间预算），采信 `final-review-i7.md` 与 update.md 记录；本工位未复跑项在第五节列明。

---

### 2.2 优化面盘点（按用户能感知到什么组织）

> 组织原则：不按提交/文件，按「用户在使用中会看到/感受到什么」。每项一句话 + 源码证据。

| 编号 | 用户能感知到什么 | 源码证据 |
|---|---|---|
| **O1 计划结构可见化** | 提交计划后，批准回执里多一棵「阶段-工位-模型档-依赖」缩进树；`/dispatch` 成功回执同样带树；计划写节点表才出现，不写则与旧版逐字一致 | 解析 `lib/workflow-plan.mjs:156`（`parsePlanWorkflow` 两遍：`pendingDeps` 记账 `:252`、第二遍落边 `:259-270`）；渲染 `lib/tools.mjs:568`（`formatPlanWorkflowTree`）、`:641`（`planStructureTreeSectionOf`）；接线 `lib/tools.mjs:1209`（批准放行回执）、`lib/dispatch-command.mjs:66`（`planStructureSectionOf`） |
| **O2 执行者契约（who）** | `/plan` 种子行与计划模式回执固定要求「每路执行者 + 每路模型档」，lead 亲做收敛到四类白名单；计划卡里能看到 who | `lib/tools.mjs:408`（`PLAN_EXECUTOR_CONTRACT`）、`:480-486`（`planSeedLineOf` 固定追加两契约句，见 `:485`/`:488`）、`:1241`/`:1263`（计划模式回执五段清单）；`README.md:22` |
| **O3 每路模型档展示链** | 计划确认卡多一行「各路模型档：provider/model · effort=…」，question 首句同步括注；check 报告「本次将使用」之外新增「派发 effort」；spawn 放行回执多一行「本次派发模型档：…（来源）」；进度面板每个子代理行右侧显示「模型档 provider/model · effort=…」 | 卡片 `lib/tools.mjs:2886`（`各路模型档`）、`:2963`（question 首句）；取数 `:2718`（`resolveLaneTierOf`）；回执 `lib/dispatch-gate.mjs:129`/`:156`/`:212`/`:681`；面板 facts 写入 `lib/notice.mjs:443`（`recordSpawnRouteFact`）+ 读取 `client.js:5182`（`spawnRoutesFactsOf`）、渲染 `client.js:8876`/`:8900` |
| **O4 effort 全链路** | `/tier` 绑定/查看/选择器显示 `provider/model · effort=XX`；深度思考子菜单新增「推理等级 ›」下钻，可单独改 deep effort 且保留同模型重选；check 报告新增「派发 effort」三态行与「tier 对账」行 | `/tier` `lib/command.mjs:180-188`、`:117`（用法说明）；deep 下钻 `client.js:3009`（`buildDeepEffortRows`）、`:3392`（视图分派）、`:2718`（外壳接线）、`:1529-1568`（`writeDeepEffort` 写通道）；三态 `lib/tools.mjs:772-786`（`dispatchEffortStateOf`）、`:862`；对账 `:797-816`（`tierReconcileLineOf`）、`:869` |
| **O5 三件套提示** | 手动传了 provider/model 却没带 reasoning_effort、且界面/父路由本来有 effort 时，check 报告 problems 明说「官方会清除 effort，子代理跑模型默认」，并给出补救句 | `lib/tools.mjs:935-956`；测试 `test/test-integration.mjs:6155-6212`（§26.22） |
| **O6 路由偏离可见化** | 用 `subagent_glm` 这类路由固化实例派发时：注入不再静默跳过（工具结果后追加一条 system-reminder，每会话一次）、check 报告 problems 出现「路由固化实例」警示、放行回执出现对账提示行——三处同一判据 | `lib/inject.mjs:131`（`routeInstanceProbe` 三态）、`:228-235`、`:365`（跳过提示）；`lib/tools.mjs:958-975`（自检警示）；`lib/dispatch-gate.mjs:141`（回执对账行）、`:1064` |
| **O7 解析健壮性** | 「依赖 A、B、C、D」四个目标都建边；依赖可前向引用（写在被引用工位之前）；半角逗号/引用名形态放宽——M1 实测缺口闭合 | `lib/workflow-plan.mjs:83-88`（`resolveDepIdOf`）、`:251-270`（记账 + 第二遍）；测试 `test/test-plan-gate.mjs:1128-1210`（§10a-e） |
| **O8 信号对账** | 「读取审查，然后并发多个 agent」这类两段式指令：评分器不再单边判串行，报告会同时摆出「依赖推断」与「并行意图」并提示计划正文须写明路数 | `lib/concurrency.mjs:1789-1795`（`dependencyConflict`）、`:310-313`（`factSupplement` 放行 override）、`lib/messages.mjs:99-106`（新事实码）；`docs/FACTS-CONTRACT.md:126`（37 条） |
| **O9 提醒收件箱** | 建了共享任务没人领的提醒不再「重启即丢/发一次就哑」：持久化投递记账，未确认按间隔合并重投（默认 300s、最多 3 次），达上限静默；面板「待领取」组头出现「提醒 N」积压角标 | `lib/notice.mjs:264-267`（默认值）、`:608`（`createUnclaimedAging` 收投递表）、`:735-781`（重投判定）、`:789-801`（`markDelivered`）、`client.js:9118-9130`（角标）；配置 `lib/index.js:86-90` |
| **O10 执行者分层护栏** | 主模型连续直接编辑文件且板上有未领任务时：面板出现「主模型亲做中」标注，工具结果注入「该派不派」提醒；长工具链且子代理已完成未消化时注入「派发断流」提醒 | `lib/notice.mjs:1226-1229`（阈值）、`:1264`（写操作近似判据）、`:1364`（`createLeadFlowState`）、`:1743-1747`（注入）；`client.js:10037`/`10124`（facts + 角标） |
| **O11 文案与文档** | 「显式指定」→「手动指定」；`/dispatch` 回执多一行「默认模型档（计划未显式指定时）：…」；artifact 五段契约在放行回执固定注入；README/TIER-ROUTING/PACKAGE-README 同步新能力 | `lib/route.mjs:209`、`lib/dispatch-gate.mjs:200`、`lib/dispatch-command.mjs:47`/`:216-224`；`lib/notice.mjs:39`（`ARTIFACT_CONTRACT`）、`lib/dispatch-gate.mjs:677`；文档 `README.md:22`、`docs/TIER-ROUTING.md:235-237`、`docs/PACKAGE-README.md:329-340` |

**优化面小结**：11 组增量里，O1-O5 直接服务「用户看得见模型档/计划结构」的主线，O6/O9/O10 是「不再静默失败」的可见化，O7/O8 是评分与解析正确性，O11 是文案一致性。功能密度足以支撑 1.2.0。

---

### 2.3 问题面（a）：已知未修问题归位——「本期引入」vs「1.1.1 遗留」

#### 2.3.1 任务书点名的 7 项

| # | 问题 | 材料出处 | 归位 | 现状证据 |
|---|---|---|---|---|
| A1 | M17 `modelTierNotice` 无消费方 | `reports/audit-d2-plugin.md:21,109,293`（F4） | **本期引入**（`7cf74cb` W3） | `lib/plan-gate.mjs:342,451` 写入；全仓 grep 仅 plan-gate/测试/报告，`lib/tools.mjs` 批准回执（`:1209-1214`）与 `dispatch-command` 均未渲染 → 功能对用户不可见（N8） |
| A2 | 两件套文案互斥（「显式传 provider/model」 vs 三件套纪律） | `reports/audit-d3-conflict.md:39,65,89`（D-02，判 P1） | **本期引入**（`8fc9c67` 修 2 两处 + `7cf74cb` W6） | `lib/inject.mjs:232`、`lib/tools.mjs:973` 只教两件套；`lib/tools.mjs:951` 又警告漏 effort 会被清除。实测两条可同时出现在同一份 check 报告（见 2.5 N5） |
| A3 | 表/树口径（契约句承诺「表」，回执已是「树」） | `reports/audit-d3-conflict.md:103`（D-06）、`audit-final-agents.md` 仲裁 | **本期引入**（M1 写句子 `8fc9c67`，W5 换树 `7cf74cb` 未改句子） | `lib/tools.mjs:429`「批准后回执将展示阶段-工位-依赖表」；实际 `lib/tools.mjs:568` 树、`lib/dispatch-command.mjs:50` 前导行含「模型档」——句子与呈现不一致（N9） |
| A4 | WIP 未部署 | `reports/fix-parse-approval.md:7,124`；`update.md:20` | **本期流程状态**（非 bug） | 部署目录 sha 对比：`lib/workflow-plan.mjs` **DIFF**，`tools/inject/notice/client` 4 文件 MATCH；工作树 `git status` 仅 `M AGENTS.md` + `M lib/workflow-plan.mjs`（见 2.8） |
| A5 | 悬空引用 `ARTIFACT_CONTRACT` →「reports/ 路径见 AGENTS.md」 | `reports/audit-d2-plugin.md:47,285`（F10）、`audit-d3-conflict.md:81`（D-18） | **本期引入**（`8fc9c67` M1-W3） | `lib/notice.mjs:39` 文案；`grep 'reports/' AGENTS.md` 仅命中 `:25` 一处偶然的审计报告路径引用，无「报告落盘路径规范」——契约指向不存在的文档内容（N7） |
| A6 | M88-M91 待入组 | `update.md:16`、`reports/fix-tree-wiring.md:129-146`、`fix-parse-approval.md:122` | **本期引入**（`9ba2f7f` 树接线批次） | `test/test-mutation.mjs` grep `M88` = 0；`--check-anchors` 87/87（末锚 M87）。`fix-parse-approval.md:122` 还写「与既有 M88 同锚，入组时去重」→ 候选状态记录前后不一致（D1 C12 同款） |
| A7 | 「显式」残留 | `reports/audit-d3-conflict.md:35,64`（D-01，D3 数到 6 项） | **跨两界**：本期 4 处 / 遗留 3 处 | 本期：`AGENTS.md:24`（`492859a` 建）、`lib/inject.mjs:232`（`8fc9c67`）、`lib/tools.mjs:973`（`8fc9c67`）、`lib/dispatch-command.mjs:47`（`f902e9f`，D3 清单之后新增）。遗留：`docs/FLOW-COVERAGE.md:62,144`、`docs/STAGE3-CONTRACT.md:215`（`git log -S` 指向 `18cd399` v1.0.0）、`test/test-functional.mjs:523`（开发态）。（N14/J7） |

#### 2.3.2 从两份终审报告与四份审计报告提取的遗留自 1.1.1 的问题（J 表）

| # | 遗留问题 | 出处 | 为何判「1.1.1 遗留」 |
|---|---|---|---|
| J1 | 面板显示父路由的结构缺口（读不到实例 `agentOptions`，「继承主代理」可能与实例实际不符） | `reports/final-review-m1.md:139`（未解决 3）、`audit-d2-plugin.md` P1-3 | 机制（`resolveChildRoute` 只读父路由）在 1.1.1 前已如此；本期只做「提示可见」未补数据 |
| J2 | check 主行 tier-blind（主决策不读已确认档位，inject 读） | `reports/final-review-i7.md:156`（未解决 3） | 预存在行为；本期 W2 新增「派发 effort」行把它放大成显式假事实（N3） |
| J3 | auto-injected 带 effort 分支无专属红项 | `reports/final-review-i7.md:157`（未解决 4） | 测试网覆盖面缺口，早于本期 |
| J4 | 变异闸 runner「还原复跑」无重试（87 锚长跑 3/87 瞬时抖动） | `reports/final-review-i7.md:161`（未解决 8） | runner 机制早存在 |
| J5 | `test/` 与 `scripts/` 在 `.gitignore`（锚表/测试无 git 历史）；归档 zip 备份停在 1.1.0 | `reports/final-review-m1.md:142`、`audit-final-agents.md` AG-39 | 仓库策略早于 1.1.1 |
| J6 | 全量变异闸耗时随锚数线性增长（87 锚约 40 分钟） | `reports/final-review-i7.md:159` | 同上 |
| J7 | 文档旧词与陈旧数字：`docs/FLOW-COVERAGE.md:62,144`、`docs/STAGE3-CONTRACT.md:215` 仍写「显式指定」；`docs/TIER-ROUTING.md:253` 仍称「lib 共 21 个源文件」（实际 30）；`README.md:24`「计划闸要求显式路数」（实现为保守 1 路） | `audit-d3-conflict.md` D-01/D-16、`audit-d1-docs.md:101` | 文件内容来自 v1.0.0/v1.1.x，本期未同步（其中「lib 21→30」被本期新增 `workflow-plan.mjs` 进一步拉大） |
| J8 | 暂停/中止口径矛盾：插件文案「结掉共享任务（complete）」vs 本次 WIP AGENTS 新增「任务板保持 in_progress 便于续接」 | `audit-d1-docs.md` C1（叫停语义）、`audit-final-agents.md` AG-15 | 插件文案（`lib/dispatch-gate.mjs:748`、`lib/tools.mjs:3332,3452`）是 1.1.1 前既有；WIP 新增句使它从「文档未写」变成「两处正面矛盾」 |

---

### 2.4 问题面（b）：新增代码静态扫描（空值边界 / 回退路径 / 六硬约束）

> 覆盖承诺：本节逐一扫描 diff 中**全部新增 lib 函数与分支**（workflow-plan 两遍解析、tools 新增段、inject、dispatch-gate、plan-gate、dispatch-command、client deepEfforts/面板 facts、notice Issue#4/#6、concurrency Issue#3），结论按「无问题 / 有问题」给出，有问题项映射到 2.5 的 N 编号。

#### 2.4.1 `lib/workflow-plan.mjs`（新增 210 行，两遍解析）

- **两遍解析设计正确**：第一遍收节点 + `pendingDeps` 记账（`:252`），第二遍全表落边（`:259-270`），前向引用因此可命中；自依赖静默忽略；解析不到的依赖记 warning 不臆造。实测多目标/前向引用通过（`test/test-plan-gate.mjs:1142-1147`），本工位复跑 232/0。
- **边界/回退**：非字符串/空 → null（`:158`）；无「计划结构：」段 → null（`:160`）；段存在但行全非法 → 空 nodes + warnings（符合 JSDoc）；全入口 try/catch（`:283-285`）；`WORKER_ITEM.lastIndex` 每次复位（`:217`）。
- **问题 1（N6）**：`edges` 只做「落边」，未去重——当「→ 链」与「依赖 X」指向同一对时产生重复边。实测：`阶段1：工位A → 工位B 依赖 A` → `edges=[{A→B},{A→B}]`（deps 侧去重了，edges 没有）。当前唯一消费 `edges` 的 `planStructureCardSegmentOf`（`:669`）只用它算「M 边」，而该分支不可达（K3），故影响面为「潜在下游消费 + 卡片兜底文案口径」，判 P3。
- **问题 2（N2 根因）**：主循环按物理行逐行解析（`:173-255`），同一行内多个「阶段N：」只认第一个——用户真实单行计划书（golden）实测 nodes=1/edges=0（见 2.5 N2）。该限制随解析器在本期引入；WIP 已写 `splitStageLine` 但未接线。
- **注释/实现一致性**：文件头 `:18-24` 的「单行写法容错」「三段式归位」在 HEAD **未实现**（属 WIP 文档注释先行）；按干净对比，HEAD 的实现与 `:7-17` 的旧约定一致。

#### 2.4.2 `lib/tools.mjs` 新增段（+571 行）

- `formatPlanWorkflowTree`（`:568`）：`workflow` 空/非对象/nodes 空 → `''`；非法行过滤；`stage` 缺省显示 `阶段?`；`modelTier` 非字符串 → 未指定。**边界无崩溃**。
- **问题（N1）**：`:599-602` 把 `modelTier` 按 `/` 切三段：`parts.length >= 3` 即认定第三段起是 effort。这对 `deepseek/deepseek-chat/high` 正确，但对本插件实际的 `provider=magpie`、`model=auto/<name>` 约定（测试与文档一致：`provider:'magpie', model:'auto/glm-5.3-flash'`）会把 `(magpie/auto/deepseek-flash)` 错标成「模型档 magpie/auto · effort=deepseek-flash」——凭空产生 effort。实测见 2.5 N1。`§10f.1` 只测了 `deepseek/deepseek-chat/high`，未覆盖 provider 含斜杠的形态。
- `planStructureTreeSectionOf`（`:641`）：拼 `'\n' + 前导行 + '\n' + 树`，树空 → `''`；try/catch。回执追加点 `:1209-1214` 在 `consumePlanApproval` 之前取数，读后即焚时序不变。
- `planStructureCardSegmentOf`（`:662`）：降级正确，但 `:669` 的截断分支**恒不可达**（树行数 = 阶段行 + 工位行 ≤ 2×节点数 恒成立）→ K3。
- `formatPlanWorkflowTable`（`:518`）：保留导出，但 `lib/` 与 `client.js` **零生产消费**（grep 仅测试与锚 M55）→ K2。
- `fixedDispatchInstancesOf`（`:741`）：`ctx.get?.('tools')` + 调用点 try/catch（`:969`）符合硬约束 4；只收 `fixed` 不示警 `unknown`，口径与 inject 一致。
- `dispatchEffortStateOf`（`:772`）：三态判据取自 `resolveEffectiveRoute` 的同一 decision，避免第二套推断；但 `case 'confirmed-tier'`（`:778`）在唯一调用点（buildReport）不可达——buildReport 调 `resolveEffectiveRoute` 时**没传 `tierSelection`**（`:848-855`）。这正是 J2 的具体证据，并导致 N3。
- `tierReconcileLineOf`（`:797`）：无绑定 → `''`（整行缺席）；白名单不命中/无路由 → 如实「按上行执行」。回退路径 OK；`allowedRoutes` 不可读时文案与「未记录白名单」的真实原因略有偏差（P3 级措辞，未单列）。
- `buildReport` 三处新增（`:862` 派发 effort、`:866-873` tier 对账、`:935-956` 三件套提示、`:969-975` 固化警示）：全部包在 try 或纯读，主流程零阻断；但 N3/N5 的可见性问题在此落地。
- 计划模式回执（`:1241`、`:1263`）与 `enterPlanFirstMode` 树段：文案追加，旧断言由测试同步，零回归。

#### 2.4.3 `lib/inject.mjs` 跳过提示（+204 行）

- **硬约束 5（next() 恰一次）满足**：唯一 `next()` 在 try 之外（`:379`），下游异常原样上抛；决策阶段只做探测与记账。
- **硬约束 4（可选服务）满足**：`routeInstanceProbe`（`:131`）全程 `ctx.get?.('tools')` + try/catch；`claimRouteSkipNotice`（`:199`）读界面选择 try/catch。
- **转义满足**：`routeSkipNoticeTextOf`（`:228`）对 provider/model 走 `completion.mjs` 的唯一 `escapeSystemReminder`，并注释说明理由（`:232`）。
- **fall-open 满足**：`appendRouteSkipNotice` 对非对象/数组/错误结果返回 undefined（`:252-254`）；附加失败降级原结果 + 日志。
- **兼容性**：信封走 `makeRawSnapshotMessage(..., { form: 'snapshot' })`（`:255-262`），与 notice 的唯一构造函数一致；notes 提到的「函数内动态 import 破环」成立（notice 静态 import inject，inject 不静态 import notice）。
- **节流**：按会话 id → 会话对象 → agent 兜底；上限 512 FIFO；记账在发送前（一次下游失败不重发）。设计合理；无新问题。
- 唯一可提点：`routeSkipSelection` 的记账发生在 `next()` 之前，若下游失败则该会话永不重发（作者已注释为有意；P3 级取舍，不单列）。

#### 2.4.4 `lib/dispatch-gate.mjs`（+220 行）

- **next() 恰一次**：`const result = await registry.runInContext(call, () => next())`（`:1069`），catch 重抛、finally 释放；无第二次调用。
- **B0+ 路由配对**：`pendingRouteFacts`（call token → fact）+ `startRun` 用 `registry.recordStart` 返回的 `owner` 配对 childId（`:477-491`）；`recordStart` 确实返回 `{runKey, expired, owner}`（`lib/run-registry.mjs:289-300`）；`finally` 清理在途条目（`:1098`）防泄漏；上限 64 FIFO。
- **问题（N4）**：回执模型档行 `text += routeLine`（`:681`）**未走 `escapeSystemReminder`**，而同一函数的 reservedId/remaining 明确转义（`:652-666`，A-16 注释）。provider/model/effort 来自 `exec.arguments`（模型可控）与白名单/界面配置，与 notice.mjs `:130-138` 注释认定的「可含 `</system-reminder>`」同一边界——新行破坏该纪律（实测无法伤害现有宿主，但属安全回归）。
- **问题（N11 相关）**：固定实例路径下，`spawnRouteFactsOf` 用 `resolveChildRoute(agent, args)` 解析出的是「父路由/继承」，回执先显示「本次派发模型档：<父路由>（继承主代理）」，下一行又说「该实例路由固化，实际路由以实例配置为准」——两行互相拆台，模型档行对该实例不成立。判 P3（有第二行兜底，但第一行是错的事实）。
- 与 inject 的 import 方向：dispatch-gate → inject 单向（inject 不 import dispatch-gate），无环。

#### 2.4.5 `lib/plan-gate.mjs`（+103 行）

- 批准条目可选 `workflow` / `modelTierNotice`，键缺席语义（不是 null/空串）在 `readPlanApproval`（`:176-193`）与 `consumePlanApproval`（`:207-223`）都保持一致；批准分支 `:448`/`:451` 写入。
- `isModelTierMissing`（`:356`）：非字符串/空/异常 → false；多路判据复用 `inferLanesFromPlan`；误报边界有测试（§9c）。
- **问题（N8）**：`modelTierNotice` 写入无任何渲染消费方（见 A1），且测试只断言批准条目字段（`test/test-plan-gate.mjs:1030` §9a.5），未断言回执可见——测试绿但用户不可见，属覆盖假象的一部分。
- 计划正文解析在每次批准时执行，纯函数 + 入口 try/catch，不影响计划提交本身。

#### 2.4.6 `lib/dispatch-command.mjs`（+116 行）

- 树段 `planStructureSectionOf`（`:66`）只读不焚；`defaultSpawnRouteLineOf`（`:87-133`）全 try/catch，读不到路由 → `''` 整行缺席；`/dispatch` 成功回执拼接顺序：成功头 + 纪律句 +（可选）模型档行 +（可选）树段（`:216-224`）。
- **问题**：`DISPATCH_DEFAULT_ROUTE_PREFIX = '默认模型档（计划未显式指定时）：'`（`:47`）是 W6 文案统一之后新增的「显式指定」新残留（N14）。
- 无副作用、无 ctx.on/ctx.effect（测试 §5.4-§5.6 守护）。

#### 2.4.7 `client.js` deepEfforts + 面板 facts（+431 行）

- `deepEfforts` 视图分派（`:3392`）、`buildDeepEffortRows`（`:3009`）与主选择 `buildEffortRows` 同构：返回行 + 模型默认行 + 官方等级；`reasoningOf` 查不到目录 → 不显示下钻入口（`:2945-2949`），绝不臆造等级。
- `writeDeepEffort`（`:1529-1568`）：只改 `deepEffort` 一个字段；无深度模型绑定 → 放弃写入（不凭空造条目）；快照不可读 → 放弃（不按空表覆盖）；空串哨兵 = 模型默认；写失败 `console.warn` + 返回 false。
- 同模型重选携带既有 effort（`:2984-2990`），换模型不携带（交给 `writeDeepBinding` 清空）——与主选择语义一致。
- 面板行模型档：`spawnRoutesFactsOf`（`:5182`）逐条校验 provider/model，脏条目丢弃；`formatSpawnRouteFact`（`:5231`）无 effort → 「默认（未指定）」；无 facts 键 → 不渲染（零回归）。
- **潜在风险**：facts 键 = `subagent/start` 的 `info.id`，客户端按 `agent.id` 查找；两者是否同一命名空间无法从仓库内取证（宿主 interface 未入库）。且**没有端到端测试**（集成测试只 grep 源码导入，见 `test/test-integration.mjs:4362`），若 start 事件晚于 `next()` 返回，`finally` 已删 pending fact → 面板静默缺档（fail-open 无告警）。判 P3（N12）。

#### 2.4.8 `lib/notice.mjs`（+845 行：Issue#4 收件箱 + Issue#6 B′/D）

- 持久化 v2：`loadPersistedUnclaimedFacts` 对 since/delivered 双向校验（`:523-563`），脏数据丢弃；原子写（tmp + rename）；容量上限（64 任务 / 64 会话 / 512 会话视图缓存）。
- 重投判定：`noteBoard` 不标记、调用方确认注入后才 `markDelivered`（原有 Issue#2 教训保留）；ACK = 离开未领集合；`delivered` 与 `since` 同步清理；面板 `teamPreflightInbox` 与注入同源。
- B′/D：`createLeadFlowState`（`:1364`）每回合重置、容量上限、派发/`team_task_update` 视为消化；写操作识别与白名单判定在段头明确标注为「近似口径」。
- **问题（N10）**：`:261` 注释称「v2 读取兼容 v1（无 delivered 字段 → 空表）」，但实现 `:534` 是 `parsed.v !== 2 → 全空`——**v1 文件被整体拒绝**，升级后 since 与 delivered 全丢（面板「已等待」重置、收件箱重新起算）。属注释与实现漂移（P3）。
- **问题（N13 的一部分）**：`dispatchFlowSectionsOf` 的 JSDoc 称 boardOf「同一次 post-execute 内缓存」（`:1579`），实际传的是 `() => readBoardTasks(...)`（`:1746`），B′ 与 D 各自现读（最多两次）——注释漂移（P3）。
- 转义/信封：B′/D 文案是固定中文常量（无外部数据插值），`makeSnapshotMessage` 负责转义；无注入面。

#### 2.4.9 `lib/concurrency.mjs`（+45 行，Issue#3）

- `factSupplement`（`:310`）使 `dependencyConflict` 在 `planDiffers=false` 时也走 `buildStructureVerdict`，注释说明「纯依赖场景事实集与 legacy 兼容」；`dependencyConflict` 只在 `hasDependency && parallelIntent` 时产生（`:1789-1795`），mode 仍 serial（兼容下游断言）。
- 未发现空值/回退问题；`parallelWords` 缺省在渲染层兜底「并行」（`lib/messages.mjs:102`），与 `docs/FACTS-CONTRACT.md:75` 一致。

#### 2.4.10 六硬约束合规核对

| 硬约束 | 结论 | 证据 |
|---|---|---|
| wire 三字段齐备 | 通过 | `lib/notice.mjs:989-1004`（viewSchema/view/summary）；新增可选键在 `viewSchema.parse` 校验（`:917-955`） |
| 无单槽注册 | 通过 | 本批无新增槽位/注册点；面板 facts 复用既有投影键 |
| 可选服务 `ctx.get?.()` + try/catch | 通过 | `lib/inject.mjs:131-158`；`lib/tools.mjs:741-748`（调用点 `:969` try）；`lib/notice.mjs:165-174` |
| `PostToolDecision` 追加不改 | 通过 | 新增 sections 只追加到 `additionalContexts` 前部（`lib/notice.mjs:1752-1758`），旧内容原样保留 |
| waterfall `next()` 恰一次 | 通过 | inject `:379` 唯一出口；dispatch-gate `:1069` 唯一出口 + catch 重抛 |
| 共享任务板只读 | 通过 | B′/D 只 `readBoardTasks`；`team_task_update` 仅用于识别「消化」动作，不写板 |

**2.4 小结**：新增代码在「崩溃/回退/硬约束」维度干净（无 P1）；问题集中在三处——树渲染的模型档语义（N1）、单行解析能力（N2）、以及「诚实呈现」类文案/转义/消费缺口（N3/N4/N5/N8）。

---

### 2.5 问题面（b）产出：本期新引入 bug 清单（M = 14）

#### P2（5 项，用户可见/安全边界）

| 编号 | 问题 | 现象与证据（实测/源码） | 触发条件 |
|---|---|---|---|
| **N1** | 计划结构树把「provider 含斜杠」的模型档误标成 effort | `lib/tools.mjs:599-602` 以 `parts.length >= 3` 判定三段；实测 `(magpie/auto/deepseek-flash)` → `工位A（magpie/auto · effort=deepseek-flash）`。本插件约定是 `provider=magpie / model=auto/<name>`（`test/test-integration.mjs:5968` `ROUTE_MAX_21`、`test/test-plan-gate.mjs:1000` 一带），故真实计划最常见的写法就会命中。用户看到不存在的「effort=deepseek-flash」。§10f.1 只测 `deepseek/deepseek-chat/high`，未覆盖斜杠 provider | 计划节点表里写 `(provider/model)` 且 provider 段含 `/`（真实场景：`magpie/auto/deepseek-flash`） |
| **N2** | 单行计划书解析丢失节点与依赖（用户 golden 复现） | `lib/workflow-plan.mjs:173-255` 逐物理行解析；实测用户原文 `计划结构： 阶段1：… 阶段2：… 依赖 W1` → nodes=1 / edges=0 / warnings=0，树只剩 W1。修复代码（`splitStageLine`）在 WIP **未接线**（`reports/fix-parse-approval.md:10,94`）。属「解析器本期引入 + 树渲染本期放大」的用户可见缺陷 | 计划把节点表写在同一行（用户 2026-12-06 实证写法） |
| **N3** | check 报告「派发 effort」在已确认 tier 场景给出假事实，并与下一行对账相互矛盾 | `lib/tools.mjs:862` 的 decision 由 `:848-855` 构造，**未传 `tierSelection`**；实测（录 `recordConfirmedTier('deep',{effort:'high'})` 后跑 check）：<br>`本次将使用： magpie/auto/glm-5.3-flash（继承主代理）`<br>`派发 effort： 默认（未指定，模型默认强度）`<br>`tier 对账： 按 tier 绑定档执行将用 effort=high`<br>——实际派发会用 effort=high，第四行才是真的。J2（遗留 tier-blind）在本期新行上变成「确定的错话」 | 会话有已确认档位且档位路由带 effort |
| **N4** | 派发回执模型档行未转义（`</system-reminder>` 可提前闭合） | `lib/dispatch-gate.mjs:681` 直接拼 `spawnRouteReceiptLine`；同函数 `:652-666` 对任务 id 走 `escapeSystemReminder`，并引用 A-16 纪律；`lib/notice.mjs:130-138` 注释明确 provider/model「来自用户配置，可以包含任意字符」。`lib/inject.mjs:228-235` 对同一数据已转义——三处口径不一致 | 调用参数/白名单里的 provider/model/effort 含 `</system-reminder>`（提示注入面；当前宿主白名单通常不可控，但纪律已破） |
| **N5** | 两件套提示与三件套提示互斥，照做正好丢 effort | `lib/inject.mjs:232`、`lib/tools.mjs:973` 说「请用标准 subagent 工具并显式传 provider/model」；`lib/tools.mjs:951` 说「未带 reasoning_effort 会被清除」。实测两条可同屏：<br>`• 手动指定了 provider/model 但未带 reasoning_effort：…请同时传 reasoning_effort`<br>`• 本会话存在路由固化的派发实例：subagent_glm…请用标准 subagent 工具并显式传 provider/model`<br>用户/模型照第二条做 → 精确复现第一条要堵的坑。审计 D-02 判 P1，本报告按「无状态损坏、纯文本误导」定 P2 | 会话有界面选择 + 存在路由固化实例 + 手动传参未带 effort |

#### P3（9 项，潜在/口径/覆盖问题）

| 编号 | 问题 | 证据 |
|---|---|---|
| **N6** | `parsePlanWorkflow` 的 `edges` 不去重：链依赖与显式依赖指向同一对时产生重复边（实测 `[{A→B},{A→B}]`），`deps` 侧去重而 `edges` 未去重 | `lib/workflow-plan.mjs:243-245` / `:266` / 反查表 `:273-278` 只对 deps 去重 |
| **N7** | `ARTIFACT_CONTRACT` 悬空引用：「报告落盘为文件（reports/ 路径见 AGENTS.md）」，AGENTS.md 无该规范 | `lib/notice.mjs:39`；`AGENTS.md` 全文仅 `:25` 一处偶然报告引用 |
| **N8** | M17 `modelTierNotice` 无消费方：计划缺模型档的软提示写进批准条目后再无渲染方，W3 的 R3 功能对用户不可见；测试只验条目字段 | `lib/plan-gate.mjs:342,451`；`lib/tools.mjs:1209-1214` 与 `lib/dispatch-command.mjs:66-77` 均不读该键；`test/test-plan-gate.mjs:1030` |
| **N9** | 表/树口径漂移：契约句承诺「批准后回执将展示阶段-工位-依赖表」，实际回执是含模型档的缩进树；`PLAN_STRUCTURE_TREE_PREFIX` 与 `DISPATCH_PLAN_STRUCTURE_PREFIX` 也不含「表」字 | `lib/tools.mjs:429` vs `:568`/`lib/dispatch-command.mjs:50` |
| **N10** | 收件箱持久化 v2 注释声称兼容 v1，实现直接拒绝 v1 → 升级后 since/delivered 全丢（面板「已等待」重置、收件箱重新起算） | `lib/notice.mjs:256-261` 注释 vs `:534` `parsed.v !== UNCLAIMED_FACTS_VERSION → empty` |
| **N11** | 路由固化实例的回执：先给「本次派发模型档：<父路由>（继承主代理）」，再给「实际路由以实例配置为准」——第一行对固定实例是错的事实 | `lib/dispatch-gate.mjs:156-163`（解析链只认父路由）+ `:681` + `:141`（对账行） |
| **N12** | 面板模型档 facts 链无端到端断言；且 `subagent/start` 若晚于 `next()` 返回，`finally` 已删 pending fact（`:1098`）→ 面板静默缺档（fail-open 无告警） | `lib/dispatch-gate.mjs:477-491,1098`；`test/test-integration.mjs` grep `teamPreflightSpawnRoutes` = 0（仅 test-client 用合成 facts） |
| **N13** | 注释/文档漂移三处：`boardOf` 自称「同一次 post-execute 内缓存」实际每次现读；`docs/PACKAGE-README.md:329` 称种子行「五段」但漏列 `PLAN_STRUCTURE_CONTRACT`（实际固定追加两句）；`lib/dispatch-command.mjs:47` 新「未显式指定」与 W6 统一声明冲突 | `lib/notice.mjs:1579` vs `:1746`；`docs/PACKAGE-README.md:329-340`；`lib/dispatch-command.mjs:47` |
| **N14** | 「显式」新残留 1 处（`dispatch-command.mjs:47`），审计清单的 6 项在本期后实为 7 项；配合 `AGENTS.md:24` 的「显式传」形成两种口径并存 | 见 2.3.1 A7 |
| **N15** | （WIP 专项，不计入 M）`parseBracketTierOf` 的三段式把 `magpie/auto/deepseek-flash` 切成 `provider="magpie/auto"`，与本插件 provider/model 约定不一致；若接线后有人消费 `provider` 字段会得到不存在的 provider | 工作树 `lib/workflow-plan.mjs`（WIP，未提交） |

> 说明：N15 是 WIP（未提交）风险，按任务书「WIP 单独看」不计入本期新 bug 的 14 项；见 2.8。上表 M 计数 = N1-N5（5）+ N6-N14（9）= **14**。

---

### 2.6 问题面（c）：「不该写的」候选（K = 5）

| 编号 | 候选 | 定性 | 证据 |
|---|---|---|---|
| **K1** | 并发确认卡树段在生产链路**不可达** | 代码正确但渠道无效：`enterPlanFirstMode` 一旦读到批准就 `return { handled: true }`（`lib/tools.mjs:1194-1215`），而 `askUserToConfirmConcurrency` 只在其后调用（`:1374`）——有 workflow 的批准必然先被放行分支消费，卡片永远拿不到 workflow。`test/test-integration.mjs` §26.23b/d 直接调用 `askUserToConfirmConcurrency` 才变绿，属覆盖假象。`reports/fix-tree-wiring.md:117-120` 自认「常规时序下卡片不会被弹」，但 `update.md:13` 仍把「并发确认卡接树」写成已交付 | `lib/tools.mjs:1194,1374`；`fix-tree-wiring.md:117-125`；`update.md:13` |
| **K2** | `formatPlanWorkflowTable` 生产零消费 | W5 把回执切成树后，表函数只剩测试与锚 M55 在养；注释仍说「供既有测试与其它消费方复用」，实际全仓 grep 无 lib/client 消费者 | `lib/tools.mjs:518`；grep 仅 `test/test-plan-gate.mjs:51,536-574`、`test/test-mutation.mjs:908` |
| **K3** | `planStructureCardSegmentOf` 截断分支恒不可达 | 树行数 = 阶段行 + 工位行，阶段数 ≤ 工位数 ⇒ 行数 ≤ 2×节点数 恒成立，`:669` 的条件永远为真；作者在 `fix-tree-wiring.md:111-113` 也承认构造不出触发输入、故不作为锚 | `lib/tools.mjs:669-670` |
| **K4** | 前导行常量双份（第二实现嫌疑） | `PLAN_STRUCTURE_TREE_PREFIX`（tools）与 `DISPATCH_PLAN_STRUCTURE_PREFIX`（dispatch-command）逐字重复；作者选择「双副本 + 双锁」（`fix-tree-wiring.md:105-109`）。当前由 `test/test-integration.mjs:6348` 常量相等 + 字面量断言兜底，非漏洞，但仍是维护点 | `lib/tools.mjs:630`、`lib/dispatch-command.mjs:50` |
| **K5** | 死兼容垫片与死枚举分支 | ① `markEscalated` 用 `this.markDelivered`（解构调用即坏）：`lib/notice.mjs:802`，生产零调用点；② `dispatchEffortStateOf` 的 `'confirmed-tier'` 分支在唯一调用点不可达（`:778`，见 N3）；③ `spawnRouteSourceLabel` 的 `'confirmed-tier'` 分支在 `spawnRouteFactsOf` 的产物中不可能出现（`lib/dispatch-gate.mjs:198-203` 只产 explicit/auto-injected/inherited） | 三处行号见左 |

**自证循环断言扫描（M54 型）**：新增测试里共扫描 26 处 `includes(<常量>)` / 源码护栏形态，**未发现新的完全自证断言**（即「断言侧与被测侧同步漂移、恒真」）。3 处「包含常量」形态均有同区块字面量兜底：
- `test/test-integration.mjs:5907`（`receiptText20.includes(ROUTE_FIXED_RECEIPT_LINE)`）——同块 `:5908` 有 `.includes('路由固化')` 字面量；
- `test/test-integration.mjs:5909`（`includes(ARTIFACT_CONTRACT20)`）——`test-integration.mjs:5612-5627` 有整串字面量相等；
- `test/test-plan-gate.mjs:452,472,487`（`includes(PLAN_*_CONTRACT)`）——同块 `:459-478` 有子串字面量。
真正需要记录的「测试绿但用户看不到」不是断言自证，而是 **K1（直调路径才绿）** 与 **N8（只验字段不验渲染）** 两处覆盖假象。

---

### 2.7 优化面 vs 问题面的平衡判断

- 新增代码里「单一文案源 / 单一解析链 / fail-open / 转义 / 键缺席语义」等已有纪律大多被遵守（`ARTIFACT_CONTRACT` 单点、`routeInstanceProbe` 三处同判据、`resolveChildRoute` 复用、facts 脏值全丢弃）。
- 缺陷不是「乱写」，而是两个典型模式：① **呈现层对真实数据形态的假设过窄**（N1 三段式、N2 单行、N11 固定实例）；② **新可见面只做了「写入/字段」没做「消费/渲染/转义」闭环**（N3/N4/N5/N8）。这解释了为什么测试全绿、用户仍看不到正确信息。
- 因此修复成本低（多为 1-3 行 + 断言），但必须修——否则 1.2.0 的「诚实呈现」卖点会被用户当场证伪。

---

### 2.8 WIP 专项（工作树 +78 行，未提交）

- 内容：`AGENTS.md` +1 行（暂停/中止先 `send_interrupt` 叫停所有子代理）；`lib/workflow-plan.mjs` +77 行（`STAGE_MARKER`/`STAGE_BOUNDARY_BEFORE`/`EXPLICIT_EFFORT_TIER` 三常量 + `splitStageLine` + `parseBracketTierOf` + 文档注释 + JSDoc 扩展）。
- 状态判定（有作者自述 + 本工位核对）：**惰性构件、未接线**——`parsePlanWorkflow` 主循环（`:156-286`）未调用两个新函数，无测试、无锚、未部署（部署目录 sha DIFF）。`reports/fix-parse-approval.md:10,74,94,110` 自述一致。
- 风险：① 按现状直接提交 = 死代码 + 注释先于实现（文件头 `:18-24` 宣称的容错语义不存在）；② `parseBracketTierOf` 的 provider 切分与插件 `provider=magpie / model=auto/<name>` 约定冲突（N15），接线前需 lead 定夺取舍；③ WIP 未部署 → 用户当前拿到的仍是 N1/N2 行为。
- 另：WIP 的 `AGENTS.md` 新句「任务板保持 in_progress 便于续接」与插件文案「结掉共享任务」正面矛盾（J8），提交前应统一口径。
- 建议：接线 + §11 测试 + 三候选锚 + 四套件验收后再提交（`fix-parse-approval.md:110-123` 的续接清单可直接执行）。

---

## 三、文件

本工位写域内改动（唯一）：

| 文件 | 改动 |
|---|---|
| `reports/diff-audit-1.1.1-to-head.md` | 本报告（新建） |

只读核对过的文件（未改一字）：`lib/workflow-plan.mjs`、`lib/tools.mjs`、`lib/inject.mjs`、`lib/dispatch-gate.mjs`、`lib/plan-gate.mjs`、`lib/dispatch-command.mjs`、`lib/notice.mjs`、`lib/concurrency.mjs`、`lib/command.mjs`、`lib/route.mjs`、`lib/index.js`、`lib/messages.mjs`、`client.js`、`package.json`、`AGENTS.md`、`TODO.md`、`update.md`、`README.md`、`docs/FLOW-COVERAGE.md`、`docs/FACTS-CONTRACT.md`、`docs/PACKAGE-README.md`、`docs/STAGE3-CONTRACT.md`、`docs/TIER-ROUTING.md`、`reports/*.md`、`test/test-integration.mjs`、`test/test-plan-gate.mjs`、`test/test-command-dispatch.mjs`、`test/test-mutation.mjs`、`test/test-client.mjs`、`test/test-functional.mjs`、`test/test-multi*.mjs`。
未执行任何写操作（测试运行只在系统临时目录产生日志/临时态；部署目录、工作树、git 索引均未变更）。

---

## 四、决策

### 4.1 「值得升 1.2.0 吗」

**值得。** 依据：

1. **增量规模与版本语义匹配**：13 提交 / +4706 行 / 6 个 issue 批次 / 11 组用户可感知能力；npm latest 仍是 1.1.1 且 `package.json` 未 bump（`:3`），发版前必须改版本号——这本身就是一次必须的决策动作。
2. **无 1.1.1 行为回归**：所有新行为要么是追加（回执/卡片/面板多行、多一条提示），要么是键缺席零回归（无 workflow 回执整串相等、无 facts 不渲染、无绑定对账行缺席），且既有 golden 断言全绿。
3. **测试与锚现状可复现**：459/0、1752/0、232/0、60/0、93/0、21/0、锚 87/87（本工位独立复跑）。

### 4.2 「新 bug 是否阻塞发版」（对照发版前审计 GO/NO-GO 逻辑）

本项目 GO 判据（AGENTS.md 派发/终审纪律 + 两份 final-review 的口径）：套件全绿、锚全抓、无 P1、已知问题入册。

| 判据 | 现状 | 结论 |
|---|---|---|
| 套件全绿 | 6 套复跑全绿；长套件采信终审记录 | 满足 |
| 变异锚全抓 | 87/87 生效；但 M88-M91 未入组、树接线批次**无独立终审** | 部分满足（流程缺口） |
| 无 P1 | P1 = 0（无崩溃、无数据损坏、无 1.1.1 回归） | 满足 |
| 已知问题入册 | 本报告入册 14 项新 bug + 8 项遗留；但 `update.md` 的「表/树/两件套/M17」等尚未登记为已知问题 | 部分满足 |

**判定：GO（有条件），非 NO-GO。** 新 bug 不构成本项目意义上的技术阻塞——没有 P1、没有回归、没有测试/锚红。但若「立即发版」，1.2.0 会带着用户 2026-12-06 截图报的单行解析 bug（N2）与误标 effort（N1）发布，与本版「计划结构可见 / 模型档诚实」的宣传正面冲突。

### 4.3 发版前建议清单（按收益/成本排序）

1. **合入 WIP 解析修复并接线**（N2 根因；`fix-parse-approval.md` 续接清单第 1-7 条），同时按 N1 修正树的三段式判定（建议显式 `provider/model/effort` 三元语法或 `·effort=` 标记，不再用「≥3 段」猜）。
2. **改两处两件套文案为三件套口径**（N5，`inject.mjs:232`、`tools.mjs:973`；可合并为共享常量），并给 `dispatch-command.mjs:47` 的「未显式指定」改词（N14）。
3. **修转义**（N4）：`spawnRouteReceiptLine` 输出过 `escapeSystemReminder`。
4. **修「派发 effort」假事实**（N3）：buildReport 传 `tierSelection`（或在此行明示「主行不含档位，见对账行」）。
5. **流程项**：M88-M91 入组 + 本批独立终审；`update.md` 增加「已知问题」节；树接线批次的「卡片接树」要么删掉要么按 K1 修正描述（当前不可达）。

### 4.4 口径说明（避免与既有报告冲突）

- 审计 D-02（两件套）被 D3 判 P1，本报告判 P2：理由是本报告按「后果等级（崩溃/数据/回归 vs 文本误导）」分档，而 D3 的 P1 是「修复优先级」。两者不矛盾，发版前都建议修。
- 「新引入 vs 遗留」按提交 hash 判定：`v1.1.1..HEAD` 内新增即「本期」，其余为「遗留」；M17/两件套/表树/悬空引用/WIP/锚均在 `v1.1.1..HEAD` 内，故归本期。

---

## 五、未解决问题

1. **未独立复跑的长套件**：`test-client.mjs`（1523）、`test-badge-client.mjs`（505）、`test-badge-integration.mjs`、`test-contract.mjs` 未在本工位复跑（时间预算），采信 `final-review-i7.md` 记录；若要求全量独立复核，建议另开工位跑全量 `test:all`（20 套件）。
2. **宿主侧事实无法从仓库取证**：`subagent/start` 事件相对 `tools/execute next()` 的时序、`info.id` 与面板 `agent.id` 是否同一命名空间——决定 N12 是「潜在」还是「实际缺档」。需宿主 app.asar interface 或真机日志；本工位只读仓库，不下结论。
3. **N4（转义）的可利用性依赖宿主白名单是否允许任意字符串**：本工位按纪律风险记录，不作漏洞定级结论。
4. **N1 的修复方案涉及语义取舍**（三段式 vs `·effort=` 标记 vs provider 白名单反查），与 WIP `parseBracketTierOf` 的取舍互相纠缠，建议 lead 在续接工位一次性定稿，避免两处各切一刀。
5. **WIP 未提交/未部署**：本报告的 HEAD 结论不覆盖 WIP 行为；WIP 接线后需重跑 §11 与四套件，并按 N1/N15 复核解析语义。
