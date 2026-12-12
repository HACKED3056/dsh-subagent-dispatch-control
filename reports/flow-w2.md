# flow-w2：三闸会话级旁路（W2 工位报告）

复跑时点：首跑 2026-12-11 14:58（CST，含并发 lane 在途态）；最终独立复核 15:09。
仓库：D:/桌面/github上传/dsh-subagent-dispatch-control。本报告五段：结论 / 证据 / 文件 / 决策 / 未解决问题。

## 一、结论

1. **三闸会话级旁路已落地并按验收块实现**：
   - `lib/gate.mjs`：`makeConcurrencyDelegationGuard` 在「全局 enabled 检查 + isDelegationName 检查 + 会话键取得」之后、
     确认判定链之前读 `flowEnabledOf(ctx, key)`，关态直接 `next()` 放行；头注新增 v14 开关语义块。
   - `lib/todo-gate.mjs`：`makeTodoDelegationGuard`（真并发拦截判定）同款旁路；`session/event` 的 todo 状态跟踪、
     turn 边界、`subagent/start|end` run 记录**保持运转**；V-ORCH 两条校验与 owner 补记不属于并发判断层，开关不影响。
   - `lib/dispatch-gate.mjs`：`dispatchGuard` 在会话键取得之后、任何协调副作用（`lastAgentBySession`、`reserve`、放行回执）
     之前旁路；关态不占位、不回执、不判「第 2 路起要求共享任务」；V-INT 中断查点与生命周期记录照常。
   三者头注释均写明「关态 = 判断层不干预 → 闸放行」「关闸不关账（台账 / 中断 / 投影 / 面板等观察面与开关解耦，
   与 enabled:false 同族纪律）」「读取异常按默认关处理」。

2. **新套件 `test/test-flow-gates.mjs` 33 通过 / 0 失败**，覆盖：关态三闸放行、开态拦截逐字回归
   （并发确认闸未确认第 2 路文案 golden 逐字、进度闸无面板、派发闸无共享任务）、多会话 A 关 B 开混合、
   默认关三种读取失败形态（无 settings / settings getter 抛错 / ctx.get 整体抛错）、dispatch-gate 关态不占位
   （对照开态确会 reserve）、静态引用计数（四闸 import 各 1、`flowEnabledOf` 判定各 1、三闸旁路结构在位、
   /dispatch 命令 2 处、lib 合计 ≥6）。

3. **验收复跑（15:09 独立进程复核）全绿**：
   `test/test.mjs` 1756 通过 / 0 失败；`test/test-integration.mjs` 477 / 0；`test/test-plan-gate.mjs` 475 / 0；
   `test/test-functional.mjs` 21 / 0；`test/test-late-service.mjs` 12 / 0；`test/test-concurrency-count.mjs` 88 / 0；
   `test/test-flow-gates.mjs` 33 / 0；`test/test-gap-gates.mjs` 65 / 0。
   14:58 那次复跑的红全部来自并发 lane（W3）当时在途的 `lib/tools.mjs` / `lib/services.mjs` 关态门控 + 其 fixture
   尚未收口；W3 收口后按 lead 指定的四套件 + test.mjs 整体复跑即全绿，W2 判定面无残余红。

4. **断言只增不减**：新套件新增 33 条 check；既有套件只追加开态 fixture 行与注释，未删除、未改写既有断言。

5. 未 git 提交；未改 package.json / test-mutation.mjs / 文档 / update.md / TODO.md；未改 W3/W4 的
   lib/tools.mjs、lib/services.mjs、test/test-client.mjs（仅保留此前在 test-client 的一处 fixture 行）、
   test/test-badge-client.mjs。

## 二、证据

### 2.1 语法与静态结构

- `node --check lib/gate.mjs && node --check lib/todo-gate.mjs && node --check lib/dispatch-gate.mjs` → 全部通过（SYNTAX-OK）。
- 静态计数（新套件 §6 断言，全绿）：gate/todo-gate/dispatch-gate/plan-gate 各自 `from './flow-state.mjs'` 恰 1 处、
  `flowEnabledOf(` 判定恰 1 处；三闸各有 `let flowOff = false` 与 `if (flowOff) return next()` 各 1 处；
  `lib/dispatch-command.mjs` 判定 2 处；`lib/*.mjs` 合计调用点 ≥6（下界断言，允许后续 lane 增加消费点）。

### 2.2 双计数（分别如实给，不相加）

（a）各套件**汇总行 check 数**（套件自报的 `通过/失败`，15:09 独立复跑）：

| 套件 | 最终结果 | 说明 |
| --- | --- | --- |
| test/test.mjs（聚合四片） | **1756 通过 / 0 失败** | 含 W3 新增套件与 fixture 后的口径 |
| test/test-integration.mjs | **477 通过 / 0 失败** | 含 §22-§26 闸族段 |
| test/test-plan-gate.mjs | **475 通过 / 0 失败** | 含 §7a/§15a 开态 fixture |
| test/test-functional.mjs | **21 通过 / 0 失败** | 含 F20 makeMini 开态 fixture |
| test/test-late-service.mjs | **12 通过 / 0 失败** | — |
| test/test-concurrency-count.mjs | **88 通过 / 0 失败** | — |
| test/test-flow-gates.mjs（新） | **33 通过 / 0 失败** | W2 新套件 |
| test/test-gap-gates.mjs | **65 通过 / 0 失败** | 闸族缺口套件 |

历史对照（14:58，W3 在途态；仅作归因记录，不计入最终数字）：test.mjs 1422/116 且 main-4 [64] 中断；
test-integration 471/6；test-plan-gate §5 2 红后中断；test-concurrency-count 运行期 TypeError；
test-functional 18/3；test-late-service 11/1。失败文案逐字为「并发判断已关闭（可用 /dispatch on 或子代理
模型菜单开启）：请直接按官方 team 流程派发，不要调用本工具评估。」，均来自 W3 在途的 tools/services 门控，
与 W2 三闸判定面无关；W3 收口后即消失。

（b）**静态 `grep -c 'assert.'`**（独立计数，仅作断言规模证据，**不与上表相加**）：
test/test-integration.mjs 994、test/test-functional.mjs 7、test/test-tier-ledger.mjs 5、test/test-client.mjs 1、
test/test-main-3.mjs 1；test/test-flow-gates.mjs 0（新套件统一走 `test-harness.mjs` 的 `checker.report`，不用 node:assert）、
test/test-plan-gate.mjs 0、test/test-main-2.mjs 0（同口径）。

### 2.3 W2 判定面证据

- `test/test.mjs` 失败清单（14:58 在途态）按区段为 [27]1 / [34]17 / [48]2 / [50]1 / [52]1 / [53]8 / [60]2，
  **不含**闸段 [36][37][38][40][42][45][56][57][58]——这些正是 W2 补 fixture 的区段，15:09 全绿。
- `test/test-integration.mjs` 14:58 的 6 条失败逐条为 README golden、§15.11 子进程、F7/F17/F18、§16.7/16.8/16.10/16.12，
  **不含** §22-§26 闸族断言；15:09 全绿。
- `test/test-tier-ledger.mjs`（含 M2/M5 并发确认判定、M8d 闸锁 1 路、M8e/M8f 关态对照）全绿。
- 新套件 §1-§6 全绿（关态放行 / 开态逐字回归 / 多会话混合 / 默认关三形态 / dispatch 关态不占位 / 静态计数）。

## 三、文件

只读（未改）：
- `lib/flow-state.mjs`（W1 状态层，本工位只消费）
- `lib/plan-gate.mjs`、`lib/index.js`、`lib/dispatch-command.mjs`（W1 已落地，本工位只读对账）
- `lib/tools.mjs`、`lib/services.mjs`（W3 写域，仅观察/归因）
- `test/support.mjs`、`test/test-harness.mjs`（共享测试设施，刻意未改）
- `test/test-flow-command.mjs`（W1 新套件）、`test/test-command-dispatch.mjs`（W1 已补 fixture）
- `test/test-client.mjs`、`test/test-badge-client.mjs`（W4 写域；W2 仅在 test-client 保留此前一处 fixture 行，未再触碰）

写入：
- `lib/gate.mjs`（+import、v14 头注、guard 旁路）
- `lib/todo-gate.mjs`（+import、V-FLOW 头注、委派硬闸旁路）
- `lib/dispatch-gate.mjs`（+import、V-FLOW 头注、dispatchGuard 旁路）
- `test/test-flow-gates.mjs`（新建，33 条 check）
- `test/test-plan-gate.mjs`（§7a todoCtx、§15a gateCtx15 补开态 settings）
- `test/test-main-2.mjs`（[36][37][40][42][45] 假 ctx 创建时置开；[45] apply 后重新置开）
- `test/test-main-3.mjs`（[56][57] apply 后重新置开；[58] A-16 真实 reserve 路径前置开）
- `test/test-integration.mjs`（§22-§26 各假 ctx 工厂置开：makeGateCtx[§22]/makeCtx[§23-25]/makeDispatchCtx[§24-26]/
  makeCtxX10/makeGateCtx19/makeGateCtx20/ctxGate25）
- `test/test-functional.mjs`（F20 makeMini 前置开）
- `test/test-tier-ledger.mjs`（M 系列 ctxM 与 M8d ctxGateE2E 显式 settings `dispatchFlow:'on'`；M8e/M8f 关态对照保持无 settings）
- `test/test-client.mjs`（gate 用例文件顶部置开——W4 收口前的既有 fixture，保留）
- `reports/flow-w2.md`（本报告）

写域纪律：未越界改 `package.json` / `test/test-mutation.mjs` / 文档 / `update.md` / `TODO.md`；未 git 提交。

## 四、决策

1. **A-08 纪律：`next()` 必须在任何 try 之外**。验收块给定的 `try { if (flowEnabledOf(...) === false) return next() } catch {}`
   若原样放进 gate/todo-gate 的判定 try 内，下游**同步**抛错会被判定 catch 吞掉、随后继续走判定/占位并对
   `next()` 二次调用（dispatch-gate.mjs 已记录过 "next() called multiple times" 的实测教训）。因此实现为
   `let flowOff = false; try { flowOff = flowEnabledOf(ctx, key) === false } catch { flowOff = true }` +
   `if (flowOff) return next()`（try 只包读取，放行在 try 之外）。语义与验收块一致（读取异常按默认关旁路），
   并消除二次 next 风险。

2. **gate/todo-gate 的会话键读取前移**：原实现把 `sessionKeyOf` 放进判定 try，取不到键时 catch → block:false →
   占位段 return next()。为保证旁路点「拿 key 之后」且 next 在 try 外，把键读取与 `key === undefined` 的既有
   fail-open（warn 一次后放行）前移到判定 try 之前；hostile getter 的 warn 文案与原 catch 同款。行为等价。
   （已知副作用：该前移使 M20 锚的降级分支缩进减两格、锚失配；代码分支仍在，lead 已归 W5 改锚指向，W2 未动锚表。）

3. **关态不进入判定支撑的占位**：`beginCall/endCall/回滚` 属于判定链内部（判定不运行即无占位）；代码保留、
   开态逐字不变。**观察面**（生命周期台账、agent/error、中断反查、投影、面板）由其它监听器照常记账——
   即「关闸不关账」，与既有 `enabled:false` 纪律同族。头注释如实写明，未把「关态跑占位」写成事实。

4. **dispatch-gate 关态位置在任何协调副作用之前**：`lastAgentBySession`、`reserve`、放行回执、路由 facts 全部不落；
   符合「关态 = 完全不走插件协调」。V-INT 中断提示查点在该监听器外层、不属于判断层，照常运转。

5. **todo-gate 只旁路真并发委派硬闸**：V-ORCH 两条校验（面板进度回退 / 任务板一致性提示）与 owner 补记不属于
   「并发判断干预层」，开关不影响；状态收集监听器保持运转（否则开态判定失去上下文）。

6. **既有套件 fixture 策略（两种并用，均只增断言）**：
   - 能显式枚举会话 id 的场景用「假 settings 的 sessions 表预置 `dispatchFlow:'on'`」——照 W1 在
     test-plan-gate / test-command-dispatch 的 `FLOW_ON_SESSIONS` 动态登记写法（test-plan-gate §7a/§15a、
     test-tier-ledger M 系列 / M8d）。
   - `test-main-2/3`、`test-integration`、`test-functional` 的闸段有上百处零散临时会话 id，且套件内部会调用
     `lib/index.js` 的 `apply()`（apply 会把 flow-state 模块默认重置为 false），无法用一张静态 sessions 表覆盖。
     改为「假 ctx 创建时 / `apply()` 之后调用 `setFlowDefault(true)`」，等价于「本次测试进程内所有会话开态」；
     会话级 off/on 与默认关的精确语义由新套件用显式 settings 表独立覆盖。该取舍已在每个补丁点写中文注释说明。

7. **静态断言用下界**：`lib/*.mjs` 合计调用点断言 `≥6`（而不是 `===6`），因为其它 lane 可能继续新增消费点；
   四道判断闸逐文件 import/判定各 `===1` 精确钉住，防止旁路被顺手删。

## 五、未解决问题

1. **M20 锚失配（已定位，归 W5）**：lead 定位根因是 W2 的 try/catch 前移使降级分支缩进减两格（代码分支仍在），
   由 W5 改锚指向；W2 未改 `test/test-mutation.mjs`。建议 W5 改完后跑 `--check-anchors` + `--only=M20` 定点复核。
2. **变异锚未由 W2 复跑**：本工位验收块未要求跑变异闸。三闸旁路属新增判断分支，建议在锚收口时补三条候选锚
   （「删旁路 → 新套件对应断言红」）：三个文件的 `if (flowOff) return next()`（各文件内唯一）替换为
   `if (false) return next()`，红点分别为 test-flow-gates §1.1/§1.2/§1.3 与 §3.1/§3.3/§3.5；是否入组由锚 owner 决定。
3. **fixture 的进程级语义（P3）**：`test-main-2/3`、`test-integration` 等用 `setFlowDefault(true)` 的段与
   「按会话」严格语义不同（进程内全局开态）。若后续要求全部改为显式 sessions 表，需要逐处枚举会话 id
   （预计 100+ 处），建议作为单独的收尾工位，不在本批扩大改动。
4. **client 侧不在本报告数字内**：test-client / test-badge-client 属 W4 写域，W4 已完成（lead 转述 1571/0、567/0）；
   W2 未复跑、未再触碰该两文件。