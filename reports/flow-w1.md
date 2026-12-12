# W1 工位报告：并发判断会话级开关（flow-state 状态层 + /dispatch off|on + plan-gate 旁路）

> 工位：w1-flow-state（task-91，revision 2 → complete）
> 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control
> 批次：v1.1.2 「并发判断干预层」会话级开关（默认关），本工位为宿主读取层与命令入口

## 一、结论

三个验收块全部落地，独立复跑全部 0 失败：

1. **状态读取层**：新增 `lib/flow-state.mjs`（119 行，零依赖叶子模块，零 `ctx.on` / 零 `ctx.effect`）。
   `flowEnabledOf(ctx, sessionKey)` 为纯同步读，读链逐字模仿 `services.readUiSelection`
   （`ctx.get?.('settings')` → **同步** `describe()` → `Array.isArray` → `descriptors.find(ns)` →
   `found.value.sessions` 字符串 JSON.parse → 表对象 → `table[sessionKey]` → `dispatchFlow`）。
   `'on'` → true、`'off'` → false；字段缺失 / 脏值 / 表不可读 / descriptor 缺失 / 服务缺失 /
   settings getter 或 describe 抛错 → 模块级全局默认（`setFlowDefault` 接线，默认 false=关）。
   命名空间常量 import `services.mjs` 的 `UI_SELECTION_NS`（单一事实源，`lib/*.mjs` 中
   `'subagent-route-badge'` 字面量仍只出现在 services.mjs）。
2. **命令入口**：`lib/dispatch-command.mjs` 增加 `off|on` 子命令（handler 入口 `rawInput.trim()`
   之后、任务评分之前；大小写不敏感且整体比较）。off：`patchBadgeEntry(ctx,key,{dispatchFlow:'off'})`
   写成功后才 `revokeConcurrencyConfirmation(agent)` + `clearPlanApprovalFor(key)`，成功回执为
   单一常量；写失败（`{ok:false,reason}` / 抛错）→ error 回执如实转报原因 + 「本次状态未变更」，
   且不撤销授权。on 只写字段。空输入 usage 追加「当前状态：开启/关闭（/dispatch off|on 切换）」；
   关态下带任务描述 → 关态引导 error 回执（不评分、不调 commands）；开态 → 既有 plan-first 流程逐字不变。
   `DISPATCH_COMMAND_DESCRIPTION` / `HINT` / `USAGE` 同步补 off|on。
3. **计划闸旁路与摘除**：`lib/plan-gate.mjs` 新增 `clearPlanApprovalFor(key)`（按会话键删
   `planApprovals`，fail-closed 语义见头注释）；`installPlanGate` 监听器在 key 取得之后、
   `isApprovedPlanResult` 之前加 `flowEnabledOf(ctx,key) === false → return result` 旁路
   （不写批准 / 不解锁 / 不动 planIntents）。
4. **Config 接线**：`lib/index.js` 的 `Config` 加 `dispatchFlowDefault: z.boolean().default(false)`，
   `apply` 开头 `setFlowDefault(config?.dispatchFlowDefault === true)` **接线一次**；除这两处
   （+ 必要 import）零改动，不新增 effect / 监听器，`test.mjs [44]` 的 6 / 5 / 9 effect 计数契约全绿。

## 二、证据

### 2.1 复跑测试数字（汇总行口径；每套件独立进程）

| 套件 | 结果 | 说明 |
| --- | --- | --- |
| test/test-flow-command.mjs | **61 通过, 0 失败** | 新套件（状态层 19 断言 + off/on 8 例 + 幂等 + 撤销 + 失败回执 + usage/关态/开态 + 别名） |
| test/test-command-dispatch.mjs | 103 通过, 0 失败 | 补开态 fixture + 新增 §2b 关态断言；golden 描述/hint 同步 |
| test/test-plan-gate.mjs | 475 通过, 0 失败 | captureCtx / agentOf 开态 fixture |
| test/test-gap-gates.mjs | 65 通过, 0 失败 | G-03 开态 fixture + 关态旁路对照 |
| test/test-concurrency-count.mjs | 88 通过, 0 失败 | J5 开态 fixture + J5c 关态旁路 |
| test/test-gap-workflow.mjs | 127 通过, 0 失败 | G15 开态 fixture；G18 模块默认开态 + G18.8/9 关态 |
| test/test-tier-ledger.mjs | 59 通过, 0 失败 | M8 开态 fixture + M8e/M8f 关态 |
| test/test-integration.mjs | 477 通过, 0 失败 | lib 文件数 30→31、§26.18e / §26.23 开态 fixture |
| test/test-contract.mjs | 34 通过, 0 失败 | §C2.4 单一来源（flow-state 注释里去掉引号字面量后恢复「只 services.mjs」） |
| test/test-gap-client.mjs | 181 通过, 0 失败 | CL-22 Config 有效键 7→8（新增 dispatchFlowDefault） |
| test/test.mjs | **1752 通过, 0 失败** | 含 [44] effect 6/5/9 全绿；W7-1 版本旧期望本次顺手修正（见 §五） |
| test/test-functional.mjs / test/test-late-service.mjs | 21/0、12/0 | lead 独立复核确认 |

### 2.2 静态 `grep -c 'assert.'`（与上表 check 数**分别给出、不相加**）

| 套件 | assert. 行数 |
| --- | --- |
| test-flow-command | 1 |
| test-command-dispatch | 1 |
| test-plan-gate | 0 |
| test-gap-gates | 0 |
| test-concurrency-count | 0 |
| test-gap-workflow | 0 |
| test-tier-ledger | 5 |
| test-integration | 994 |
| test-contract | 65 |
| test-gap-client | 1 |

（多数套件用自定义 `check()`/`ok()` 断言器，静态 `assert.` 计数天然偏低；两套数字用途不同，
报告不混用、不相加。）

### 2.3 关键落点行号

- `lib/flow-state.mjs`：`globalFlowDefault` L45；`setFlowDefault` L55；`readFlowDefault` L63；
  `flowEnabledOf` L86（settings getter/describe 全部 try/catch，脏值 → 默认）。
- `lib/dispatch-command.mjs`：`DISPATCH_COMMAND_DESCRIPTION` L150、`HINT` L153、`USAGE` L156；
  回执常量 `DISPATCH_FLOW_ON_TEXT` L165 / `OFF_TEXT` L168 / `DISABLED_TEXT` L171 /
  `FAILURE_PREFIX` L174；`switchFlow` L263（成功回执）；关态回执分支 L296；off|on 解析在 handler
  入口（trim 后、评分前）。
- `lib/plan-gate.mjs`：`clearPlanApprovalFor` L145；批准写入点旁路 L711
  （`if (flowEnabledOf(ctx, key) === false) return result`）。
- `lib/index.js`：`Config.dispatchFlowDefault` L96；apply 唯一接线 `setFlowDefault(config?.dispatchFlowDefault === true)` L118。
- `test/test-flow-command.mjs`：61 条 check；`§1` 状态层、`§2` 8 例解析+幂等、`§3` 真实撤销、
  `§4` 写失败、`§5` usage/关态/开态、`§6` 别名。
- 源码护栏：`grep -v '^ \*' lib/flow-state.mjs | grep "ctx\.on|ctx\.effect"` → NONE；
  `grep -ln "'subagent-route-badge'" lib/*.mjs` → 仅 `services.mjs`。

## 三、文件

### 3.1 只读（先读后改的参考文件）

- `lib/services.mjs`（`readUiSelection` 读链 / `UI_SELECTION_NS` / `sessionKeyOf`）
- `lib/badge-sync.mjs`（`patchBadgeEntry` 写入契约与 ops 形状）
- `lib/gate.mjs`、`lib/gate-state.mjs`（`revokeConcurrencyConfirmation` / 确认状态真实读法）
- `lib/index.js`（Config 派生写法 / apply 装配顺序 / effect 计数注释）
- `lib/plan-gate.mjs`（`installPlanGate` 时序 / fail-closed 方向）
- `lib/dispatch-command.mjs`（既有 handler / 常量 / 注册方式）
- `test/` 下 10 个受影响套件的既有 fake ctx / 断言口径（grep `createDispatchCommandHandler` /
  `installPlanGate` 定位）

### 3.2 写入清单

新建：
- `lib/flow-state.mjs`（119 行）
- `test/test-flow-command.mjs`（429 行，新套件 61 断言）
- `reports/flow-w1.md`（本报告）

修改：
- `lib/dispatch-command.mjs`（+140/-8 diff 行：imports、常量、`switchFlow`、handler 入口分支）
- `lib/index.js`（+13 行：Config 键、apply 接线、import 与注释）
- `lib/plan-gate.mjs`（+28 行：import、`clearPlanApprovalFor`、批准写入点旁路）
- `test/test-command-dispatch.mjs`（开态 fixture + §1.5/1.6 golden + §1.10 + §2b 关态）
- `test/test-plan-gate.mjs`（`agentOf` 登记 + `captureCtx` settings fixture + §5 makeAgent 登记）
- `test/test-gap-gates.mjs`（G-03 settings 开态 fixture + 关态旁路对照）
- `test/test-concurrency-count.mjs`（J5 settings 开态 fixture + J5c 关态）
- `test/test-gap-workflow.mjs`（G15 settings 开态 fixture；G18 模块默认开态 + G18.8/9）
- `test/test-tier-ledger.mjs`（M8 settings 开态 fixture + M8e/M8f 关态）
- `test/test-integration.mjs`（lib 文件 30→31 与排序、§26.18e/§26.23 开态 fixture）
- `test/test-contract.mjs`（无改动；flow-state 注释去引号字面量使 §C2.4 恢复绿）
- `test/test-gap-client.mjs`（CL-22 Config 键 7→8）
- `test/test-main-4.mjs`（W7-1 版本期望 1.1.1 → 1.2.0，仅期望值/文案，断言数量不变）

未触碰：`test/test-mutation.mjs`（W5 写域）、`package.json`（版本未改）、`client.js`、git 未提交、未部署。

## 四、决策

1. **既有套件的「开态 fixture」策略**：默认关会让所有既有「开态旧行为」用例翻转，故按套件结构选
   最小侵入写法——
   - `test-plan-gate`：`agentOf(id)` 登记会话 id，`captureCtx().get('settings')` 返回 sessions 表
     （按已登记 id 预置 `dispatchFlow:'on'`，describe 时动态生成，不维护 id 清单）；
   - `test-command-dispatch`：`makeAgent` 登记 + `makeCtx` 默认开态 settings，5 处本地 capture 统一加
     `get('settings')`；关态用显式 `settings:{describe:()=>[]}` 构造；
   - `test-gap-gates` / `test-concurrency-count` / `test-tier-ledger` / `test-integration`：就地给对应
     ctx 加假 settings sessions 条目（会话 id 固定）；
   - `test-gap-workflow` G18：ctx.get 整体抛错（读不到 settings），唯一可行开态是模块级
     `setFlowDefault(true)`，段末恢复 false 并补关态断言。
   选择标准：**不靠模块全局默认**做既有套件开态（`apply()` 会把它重置为 false，且会掩盖设置链
   路），只有「读不到 settings」的用例才用模块默认。
2. **大小写变体的语义**：`/dispatch` 子命令对 `off|on` 大小写不敏感（用户输入），但 settings 里
   `'ON'|'On'` 等非逐字小写按脏值 → 默认关（settings 只由写入方按规范化小写写；宽容解析会让
   「读到别的东西」冒充确定状态，与诚实原则相悖）。
3. **off 的顺序纪律**：先写 settings，成功后才撤销并发确认与计划批准；撤销本身失败静默
   （读侧已按 settings 关态裁决，旧授权不会被判断层消费）。写失败 → 不改任何授权状态。
4. **无会话键**：`/dispatch off|on` 返回 error 回执（无法定位持久化目标），不假装成功；
   `patchBadgeEntry` 对 undefined key 会返回 ok:true 但不落表，故在命令层前置拦截。
5. **单源纪律**：flow-state 不复制 namespace 字符串；`test-contract §C2.4` 是唯一发现点——
   初版 flow-state 头注释里写了一个带单引号的 ns 字面量导致红，改为 `UI_SELECTION_NS` 指代后恢复。
6. **版本断言顺手修复**（lead 指示）：`test-main-4.mjs:717` 期望值 1.1.1 → 1.2.0，根因是 1.2.0
   发版批漏改该旧断言（package.json 在 HEAD 与工作区均为 1.2.0，`git status` 无 package.json 改动，
   非本批引入）；只改期望与标签文案，断言数量不变（test.mjs 1752 条不变，1751/1 → 1752/0）。

## 五、未解决问题

1. **W7-1 版本断言漏改（已按 lead 指示修复，根因留档）**：`test/test.mjs` 聚合的
   `test-main-4.mjs:717` W7-1 断言曾把「当前发布版」写成 1.1.1，而 package.json 已是 1.2.0
   （1.2.0 发版批漏改旧断言），导致干净树上 test.mjs 恒为 1751/1。本工位顺手改为 1.2.0 后
   1752/0；该失败**非本批引入**，`package.json` 未改动、未提交。
2. **`package.json` 的 `test:all` 未收录 `test/test-flow-command.mjs`**：package.json 不在本工位
   写域（任务书只授权 index.js 的 Config/apply 两处），建议 lead/发版批决定是否加入 test:all。
3. **其余三道闸的关态旁路属 W2 写域**（并发确认闸 / 进度面板闸 / 派发硬闸）：本工位只完成
   plan-gate 这一道 + 状态读取层；四道闸全部接线后建议做一次整体回归（关态下多路派发不弹卡、
   不拦截，开态行为逐字不变）。
4. **变异锚不属本工位**：`test/test-mutation.mjs` 是 W5 写域，本次未运行、未改动、未新增锚。
5. **UI 菜单开关入口不在本工位写域**（原生/徽标侧写同一 `dispatchFlow` 字段）：本工位保证
   `/dispatch off|on` 与 `flowEnabledOf` 两端就绪，菜单侧由对应工位/批次接线。