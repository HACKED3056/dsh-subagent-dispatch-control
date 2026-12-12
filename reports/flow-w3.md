# W3 工位报告：suggest_concurrency 关态短路 + 系统提示段动态化

> 工位：w3-flow-tool（task-93，owner 已领取）
> 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control
> 批次：v1.1.2 「并发判断干预层」会话级开关（默认关），本工位为工具层与系统提示层的关态分流
> 写域：lib/tools.mjs、lib/services.mjs、test/test-flow-tool.mjs、受提示段函数化影响的既有测试

## 一、结论

三个验收块全部落地；lead 追加的翻转清单（main-4 [64] 中断、plan-gate §5a/§5b、functional
F7/F17/F18、late-service §6、integration 6 条、concurrency-count :252）全部补开态 fixture 后复绿。
全量常规套件（33 套 + test.mjs 聚合）独立进程复跑：**0 失败**；`test-mutation.mjs` 未运行、未改动。

1. **工具关态短路（验收块一，lib/tools.mjs）**：
   - 新增单一文案常量 `SUGGEST_CONCURRENCY_FLOW_OFF_TEXT`（L1389）；
   - `runSuggestConcurrency` 在「空 task 校验之后、`scoreTask` 之前」加关态短路（L1426-1427）：
     `flowEnabledOf(ctx, sessionKeyOf(agent)) === false` → 直接 `return` 固定文本；
   - 关态不评分（结构上位于 `scoreTask` 之前）、不弹卡（`userQuestions` 服务零读取）、
     不进 plan-first（`commands` / `planMode` 服务零读取）、不写偏好/确认/纪元（`readPlanIntent`
     undefined、`isConcurrencyConfirmed` false、`readConfirmationEpoch` undefined，均有断言）；
   - 返回形态与正常分支一致（纯 `Promise<string>`，不套 `withTruncationNotice`，截断提示只对评分报告有意义）；
   - 空 task 报错语义不随开关漂移（校验在开关之前，有断言）。
2. **系统提示段动态化（验收块二，lib/services.mjs）**：
   - `installConcurrencyPrompt` 的 `tool:suggest_concurrency` 段 `text` 从静态字符串改为函数
     （`({agent}={}) => string`，与既有 `:team` 段同款，L271-272）；
   - 关态 → 新常量 `SUGGEST_CONCURRENCY_FLOW_OFF_PROMPT`（L237）；开态 → 既有静态文案**逐字原文**
     （整段原样搬进 `return`，实测与 `git show HEAD:lib/services.mjs` 的旧表达式求值结果相等：
     614 码点、逐字节一致）；
   - `ctx` 直接用 `installConcurrencyPrompt` 的闭包参数；`:team` 段未动。
3. **测试（验收块三）**：新套件 `test/test-flow-tool.mjs`（§1 关态零副作用 + §2 默认关 +
   §3 开态回归 + §4 提示段两态，36 断言）；既有套件只补开态 fixture / 取串方式，**原断言句子
   一字未改**，test-main-1 [26b] 新增 4 条关态断言、test-resume §D 新增 4 条（D0/D8/D9/D10）。

## 二、证据

### 2.1 复跑测试数字（汇总行口径；每套件独立进程）

| 套件 | 结果 | 说明 |
| --- | --- | --- |
| test/test-flow-tool.mjs | **36 通过, 0 失败** | 新套件：§1 关态（13）/ §2 默认关（6）/ §3 开态（5）/ §4 提示段（12） |
| test/test.mjs（聚合 main-1..4 等） | **1756 通过, 0 失败** | main-1 [26b]/[33] 取串方式 + main-3 5 处 + main-4 [64]/[65]/[67] 开态 fixture |
| test/test-resume.mjs | **60 通过, 0 失败** | §D 开态后取串，原 D1-D7 句子不动；新增 D0/D8/D9/D10 关态断言 |
| test/test-integration.mjs | **477 通过, 0 失败** | §14.8 真实 apply 报告（README golden）与 §16 真实链路补开态；§15.11 子进程随 functional 复绿 |
| test/test-plan-gate.mjs | **475 通过, 0 失败** | §5 makeCtx 装配后置开（§5a/§5b）；§5 末复位为关，后续 §6+ 不受污染 |
| test/test-functional.mjs | **21 通过, 0 失败** | F7/F17（含 ask:false 对照）/F18 装配后置开 |
| test/test-late-service.mjs | **12 通过, 0 失败** | §6 完整 apply 后置开 |
| test/test-concurrency-count.mjs | **88 通过, 0 失败** | J1i/J2/J5a 手工装配 ctx 置开；J5c 关态对照前置回关 |
| test/test-flow-gates.mjs（W2 套件，回归核对） | 33 通过, 0 失败 | 未改动，确认本工位未破坏 W2 的旁路静态计数断言（§6.1-§6.4 按文件计数不含本工位文件；§6.5 为下界） |
| 其余 24 套常规套件 | 全部 exit 0 / 0 失败 | agent-error、badge-client、badge-integration、badge-sync、client、command-dispatch、contract、flow-command、gap-client、gap-gates、gap-notice、gap-runtime、gap-tier、gap-workflow、main-1..4、notice-cap、tier-card、tier-command、tier-config、tier-inject、tier-ledger、tier-policy |

> `test-mutation.mjs` 未运行（本工位任务书写域不含、任务明确禁改；锚点建议见 §五）。

### 2.2 静态 `grep -c 'assert\.'`（与上表 check 数**分别给出、不相加**）

| 套件 | assert. 行数 |
| --- | --- |
| test-flow-tool | 0（用共享 checker.report） |
| test-main-1 | 0（用 support.check） |
| test-main-3 | 1 |
| test-main-4 | 0 |
| test-resume | 1 |
| test-integration | 994 |
| test-plan-gate | 0 |
| test-functional | 7 |
| test-late-service | 77 |
| test-concurrency-count | 0 |

（多数套件用自定义 `check()`/`ok()`/`t.*` 断言器，静态 `assert.` 计数天然偏低；两套数字用途不同，不混用、不相加。）

### 2.3 关键落点

- `lib/tools.mjs`：import flow-state L36；关态常量 L1389；短路判定 L1426-1427；空 task 校验 L1416（在短路之前）。
- `lib/services.mjs`：import flow-state L12；关态提示常量 L237；section `text` 函数 L271-272
  （`:team` 段保持在 L307，未动）。
- 逐字零回归核验（手工一次性脚本，非套件）：加载真实 `installConcurrencyPrompt`，开态 agent 求值
  得 614 码点字符串；与 `git show HEAD:lib/services.mjs` 中旧静态表达式 `eval` 结果严格相等（`===` true）。
- `test/test-flow-tool.mjs`：L127 §1.11 源码结构断言（短路点位于空校验后、`scoreTask` 前）、
  L188 §3.1 开态报告回归、L227 §4.2 text 是函数。
- `test/test-main-1.mjs`：L35 `applyOpen`（apply + setFlowDefault(true)）；L2141/L2150/L2154 新断言。
- `test/test-resume.mjs`：L307 开态；L311 D0；L330/L331 D8/D9。
- 静态护栏：`grep -n 'flowEnabledOf' lib/tools.mjs` → 1 处（入口短路）；`grep -n 'flowEnabledOf' lib/services.mjs` → 1 处（提示段）。

## 三、文件

### 3.1 只读（先读后改的参考文件）

- `lib/flow-state.mjs`（W1 状态层：`flowEnabledOf` / `setFlowDefault` / `readFlowDefault` 语义）
- `lib/services.mjs`（原 `tool:suggest_concurrency` 静态文案、`:team` 段函数先例、`sessionKeyOf`、`UI_SELECTION_NS`）
- `lib/tools.mjs`（`runSuggestConcurrency` 编排顺序、`withTruncationNotice` 信封、既有文案常量风格）
- `lib/index.js`（apply 的 `dispatchFlowDefault` 唯一接线点 —— 既有套件 apply 后会被重置为关的直接原因）
- `lib/plan-gate.mjs`、`lib/gate.mjs`（关态零副作用探针读取的 `readPlanIntent` / `isConcurrencyConfirmed` / `readConfirmationEpoch`）
- `test/support.mjs`、`test/test-harness.mjs`（fakeCtx / createChecker / 开态 fixture 先例）
- 既有套件：test-main-1/3/4、test-resume、test-integration、test-plan-gate、test-functional、test-late-service、test-concurrency-count（grep `suggest_concurrency` 定位全部真实 execute 点）

### 3.2 写入清单

新建：
- `test/test-flow-tool.mjs`（36 断言，独立可跑）
- `reports/flow-w3.md`（本报告）

修改（实现）：
- `lib/tools.mjs`（+28 行：import 注释、关态常量、入口短路；无既有行为改动）
- `lib/services.mjs`（+30/-2 行：import 注释、关态提示常量、section text 函数化；开态文案逐字原文）

修改（既有测试适配，均只补开态 fixture / 取串方式，原断言句子不动）：
- `test/test-main-1.mjs`（`applyOpen` helper + 14 处受影响装配替换；[26b] 新增 4 条关态断言）
- `test/test-main-3.mjs`（[48]/[50]/[52]/[53] B2p/[60] 共 5 处置开）
- `test/test-main-4.mjs`（`applyOpen` helper；[64] captureCard64/偏好块、[65] capture65、[67] runTool67 共 4 处置开）
- `test/test-resume.mjs`（§D 开态 + text 函数取串；新增 D0/D8/D9/D10）
- `test/test-plan-gate.mjs`（§5 makeCtx 装配后置开；§5 末复位为关）
- `test/test-functional.mjs`（F7、F17 两处 harness、F18 共 4 处置开）
- `test/test-late-service.mjs`（§6 完整 apply 后置开）
- `test/test-integration.mjs`（§14.8 apply 后、§16 makeHarness apply16 后共 2 处置开）
- `test/test-concurrency-count.mjs`（J1i/J2/J5a 共 3 处置开；J5c 关态对照前置回关）

未触碰：`package.json`、`test/test-mutation.mjs`、`docs/`、`client.js`、`test-client.mjs`、`test-badge-client.mjs`
（W4 写域）、`lib/gate.mjs` / `lib/todo-gate.mjs` / `lib/dispatch-gate.mjs`（W2 写域）；未 git 提交、未部署。

## 四、决策

1. **短路位置（空校验后、评分前）**：空 task 是调用方契约错误，该报错与开关状态无关，放在短路前
   才不会让「关态」把契约错误静默吞成一个引导文本；而判断层全链路（评分 → 计划模式 → 确认卡 →
   闸/偏好/纪元）都在 `scoreTask` 之后，短路在评分前即可一处不触碰全部，且不做无产品价值的
   「先评分再丢弃」。
2. **关态返回固定纯文本，而不是「降级报告」**：关态语义是判断层整体不介入，没有可渲染的报告；
   用报告形状伪装成「已评估」会误导模型把固定文本当评分结论；固定文本同时给可执行下一步
   （按官方 team 流程直接派发）与开关入口（/dispatch on 或子代理模型菜单），否则模型只会原地重试。
3. **文案单一来源**：工具侧 `SUGGEST_CONCURRENCY_FLOW_OFF_TEXT` 与提示侧
   `SUGGEST_CONCURRENCY_FLOW_OFF_PROMPT` 各只出现一次（前者是工具返回、后者是系统提示引导，
   受众/用途不同故不合并成一条），均 export 供测试逐字断言；中文、无 emoji、无感叹号（有断言）。
4. **text 函数签名**：照同文件 `:team` 段先例 `({agent}={}) => string`，宿主每次组装提示都会求值；
   `ctx` 用 `installConcurrencyPrompt` 的闭包参数。开态原文整段搬进 `return`，不重新拼写，
   并用「与 HEAD 旧静态表达式求值严格相等」做一次性核验（614 码点逐字节一致）。
5. **services ↔ flow-state 的 ESM 循环**：flow-state 反向 import services 的 `UI_SELECTION_NS`
   （namespace 单一来源纪律），services 现 import flow-state 的 `flowEnabledOf`。两侧都只在
   **函数执行期**读取对方绑定、模块顶层无交叉取值，循环安全（已用真实加载验证）；未复制
   namespace 字面量，`test-contract §C2.4` 保持绿。
6. **既有套件开态 fixture 策略**：根因是 `lib/index.js` 的 apply 会把模块级默认重置为关。按套件
   结构选最小侵入写法——
   - 走真实 `apply()` 的区块：apply 之后显式 `setFlowDefault(true)`（main-1 收成 `applyOpen`
     helper；main-3/4、functional、late-service、integration、plan-gate 就地补一行）；
   - 手工装配 ctx + `registerTools` 的区块（concurrency-count J1i/J2/J5a、main-3 B2p）：
     不调 apply，直接 `setFlowDefault(true)`；
   - 关态对照（concurrency-count J5c、main-1 [26b] 新增关态断言）用毕显式 `setFlowDefault(false)`
     防污染。
   既有断言句子全部保留，只改「怎么装配 / 怎么取串」；新增关态断言只增不减。
7. **为何新套件不用 spy 计数 `scoreTask`**：`scoreTask` 是静态 import 的纯函数，ESM 绑定不可替换，
   运行时无法挂计数器。改用两层证据：① 行为（关态返回与任务评分档无关、下游服务零读取、
   plan/确认/纪元零写入）；② 源码结构断言（§1.11 钉死短路 return 位于空校验后、`scoreTask` 前）。
   如实记录该可测性限制（见 §五）。

## 五、未解决问题

1. **`scoreTask` 未被调的直接 spy 缺位**：受 ESM 静态绑定限制，新套件用源码结构断言 + 行为探针
   替代（§1.11 与 §1.4-§1.10）。若后续把评分器改为可注入接缝，建议补一条直接计数器断言。
2. **变异锚未新增**：`test/test-mutation.mjs` 是本批禁改文件（W5 写域），本工位未运行、未改动、未加锚。
   建议候选锚（供 lead/W5 决定）：① 删掉 tools.mjs 的关态短路 return 行 → test-flow-tool §1.1 应红；
   ② 把短路挪到 `scoreTask` 之后 → §1.11 应红；③ 提示段 text 函数开态分支改成返回关态常量或改动
   原文一字 → §4.3/§4.4 应红；④ 关态分支写 `notePlanIntent` → §1.8 应红。
3. **`test/` 与 `scripts/` 在 .gitignore**（仓库既有事实）：本工位的测试改动不出现在 `git status` /
   `git diff`，交付以工作区文件为准；只读复核请直接看文件。
4. **W2/W4 并行写域未触碰**：`lib/gate.mjs` 等三闸与 `client.js` 的改动来自 W2/W4；本报告测试
   复跑覆盖了 W2 的 test-flow-gates（33/0）与全量常规套件，但整批合并后的最终全闸/变异闸仍需
   lead 按批次收口口径统一跑。
5. **提示段「关态减段 vs 短引导」的产品取舍**：本批按要求保留该 section 但返回短引导（不删段），
   避免 /dispatch on 后需要重新注册提示段；若后续希望关态连 section 都不注册（更彻底），需另定协议。