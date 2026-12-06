# 树接线修复报告（task-13）

工位：fix-tree-wiring（子代理，provider=magpie / model=auto/deepseek-flash 显式声明）
批次：formatPlanWorkflowTree 接进 suggest_concurrency 派发链
日期：2026-12-06

## 结论

用户截图实证的缺口已闭合：真实派发链（`suggest_concurrency`）的两个可见面都接上了计划结构缩进树。

1. **批准回执接树（主修）**：`enterPlanFirstMode` 的批准放行分支在既有回执句之后追加
   「计划结构（阶段-工位-模型档-依赖）：」前导行 + `formatPlanWorkflowTree` 输出。
   前导行与 /dispatch 回执逐字一致；无 workflow 时整段缺席，回执整串与旧版相等。
2. **并发确认卡接树**：`buildConcurrencyCardSegments` 在「各路模型档：」行之后追加
   「计划结构：」短树段（含阶段行/子行/依赖）；无 workflow 时整段缺席。
3. **spawn 平铺回执**：按任务书允许的取舍保留原样（五条「子代理路由：…」明细不动），
   不加「本批计划结构见上」指引——理由见「决策」第 4 条。
4. 测试：`test/test-integration.mjs` 追加 §26.23 共 6 条检查；三套验收套件全绿。

测试数字（本工位实跑）：

| 套件 | 修复前 | 修复后 |
| --- | --- | --- |
| node test/test-integration.mjs | 453 通过 / 0 失败 | **459 通过 / 0 失败**（+6） |
| node test/test.mjs | 1752 通过 / 0 失败 | **1752 通过 / 0 失败** |
| node test/test-command-dispatch.mjs | 60 通过 / 0 失败 | **60 通过 / 0 失败**（/dispatch 路径零回归交叉验证） |
| node test/test-plan-gate.mjs（附加） | 232 通过 / 0 失败 | **232 通过 / 0 失败**（批准写入/读取语义未受影响） |

## 证据

### 证据 1：基线先行（未动代码时）

- `node test/test-integration.mjs` → `=== 结果: 453 通过, 0 失败 ===`
- `node test/test.mjs` → `=== 结果: 1752 通过, 0 失败 ===`

### 证据 2：修改后三套件（含新增区）实跑

- `node test/test-integration.mjs` → `=== 结果: 459 通过, 0 失败 ===`
  - 新增 §26.23.0 / §26.23a / §26.23a2 / §26.23b / §26.23c / §26.23d 全部 ✓。
- `node test/test.mjs` → `=== 结果: 1752 通过, 0 失败 ===`
- `node test/test-command-dispatch.mjs` → `=== 结果: 60 通过, 0 失败 ===`（§6 树回执断言全部仍绿）
- `node test/test-plan-gate.mjs` → `=== 结果: 232 通过, 0 失败 ===`

### 证据 3：新增断言的实测内容

- §26.23a：批准回执以「计划已批准：按计划并发 2 路执行。」开头（既有前半段零漂移），
  含前导行「计划结构（阶段-工位-模型档-依赖）：」、阶段行「├─ 阶段1 · 2 个工位」、
  「└─ 阶段2 · 1 个工位」、子行「│    ├─ 工位A（快速 · 模型默认）」，
  且整串以树末行「     └─ 工位C（强 · 模型默认）  依赖 A、B」结尾。
- §26.23a2：`readPlanApproval().workflow` 为 3 节点；`formatPlanWorkflowTree` 输出 5 行
  （2 阶段 + 3 工位）；放行分支仍读后即焚（`readPlanApproval` 回 undefined，既有语义不变）。
- §26.23b：真实调用 `askUserToConfirmConcurrency` 捕获卡片 detail——既有「各路模型档：」
  行仍在，其后出现「计划结构：」短段（含阶段行与子行），且不带回执前导行。
- §26.23c：无节点表批准 → 回执整串等于 `'计划已批准：按计划并发 2 路执行。'`（golden 相等），
  无前导行、无「├─」；无批准卡片 detail 无「计划结构」，首行仍为 `**评定：` 契约
  （§26.23c 断言 `**评定：` 前缀）。
- §26.23d：卡片取数只读不焚（调用后 `readPlanApproval` 仍在、workflow 键缺席）；
  同一会话「有批准但无 workflow」与「无批准」两次卡片 detail 逐字相等（既有卡片零漂移）。

### 证据 4：变异锚候选的定点红验证（临时副本实验，未污染工作区）

做法：把整个仓库复制到系统临时目录（基线 459/0 先绿），对 `lib/tools.mjs` 逐个施加下表
变异，跑 `node test/test-integration.mjs`，每次都是 **458 通过 / 1 失败**，且失败点恰好是
预期的那一条；实验后还原副本并删除。

| 候选锚 | 变异 | 实测红点 |
| --- | --- | --- |
| M88 | 删回执树段装配 | §26.23a 红（458/1） |
| M89 | 删卡片「计划结构：」段 | §26.23b 红（458/1） |
| M90 | 卡片取数 readPlanApproval → consumePlanApproval | §26.23d 红（458/1） |
| M91 | 前导行常量漂移为「计划结构XX（…）」 | §26.23a 红（458/1） |

四个 find 串均在工作区 `lib/tools.mjs` 中 `grep` 恰好 1 次命中；replace 后 `node --check`
语法合法（已逐条验证）。

### 证据 5：改动面

`git status --short` 仅 `M lib/tools.mjs`；`git diff --stat` = `1 file changed, 84 insertions(+), 3 deletions(-)`。
（`test/` 在 .gitignore 内，测试改动不入 git 视角；`reports/` 同为本地交付物。）

## 文件

- `lib/tools.mjs`（唯一产品改动，4 个接点）
  - `PLAN_STRUCTURE_TREE_PREFIX`（:630）：树段前导行常量，与 /dispatch 的
    `DISPATCH_PLAN_STRUCTURE_PREFIX` 逐字一致。
  - `planStructureTreeSectionOf`（:641）：放行回执树段（`'\n' + 前导行 + '\n' + 树`；
    渲染空 → `''`）。
  - `planStructureCardSegmentOf`（:662）：卡片「计划结构：」短段（行数预算 + 截断一句话）。
  - `enterPlanFirstMode` 批准分支（:1209 装配，:1210 追加）：回执句尾拼树段。
  - `buildConcurrencyCardSegments`（:2769 参数文档、:2891 追加点）：「各路模型档：」行后
    追加短段；`askUserToConfirmConcurrency`（:3204-3205 取数、:3211 传参）只读
    `readPlanApproval(agent)?.workflow`。
- `test/test-integration.mjs`：文件末尾追加 §26.23 区块（6 条 check，453 → 459）。
- `reports/fix-tree-wiring.md`：本报告。

未动：`lib/dispatch-command.mjs`、`lib/plan-gate.mjs`、`lib/workflow-plan.mjs`、
`client.js`、`lib/command.mjs`（均在写域之外，零改动）。

## 决策

1. **取数口用「只读不焚」的 readPlanApproval（两处都如此）**：/dispatch 既有实现同款
   （dispatch-command.mjs:66 注释即此纪律）。放行分支的「读后即焚」仍由
   `consumePlanApproval` 单点完成——树段在 consume 之前从 `approvalEarly` 算好，
   不改变消费时序。§26.23a2 / §26.23d 分别钉死「放行仍焚」「卡片不焚」两种语义。
2. **前导行常量在 tools.mjs 侧保留一份字面量，而不是从 dispatch-command.mjs import**：
   模块依赖方向是 dispatch-command → tools（前者已 import `formatPlanWorkflowTree`），
   反向 import 会成环。为守住「两通道逐字一致」，§26.23a 同时做字面量断言与常量相等断言
   （防「常量被改后测试跟着自证」）。这是刻意保留的**双副本 + 双锁**，不是第二实现：
   树文本本身只有 `formatPlanWorkflowTree` 一份。
3. **卡片段用「短段」形态**：卡片 detail 是 Markdown 列表，`planStructureCardSegmentOf`
   统一决定「全树 / 一句话」；树行数 = 阶段数 + 节点数 ≤ 2×节点数 恒成立，所以截断分支
   实际是**防御性上限**（外部传入超规 workflow 时仍守住卡片行数），常规路径永远走全展示。
   该分支按任务书口径实现，但不作为变异锚（构造不出触发输入，无法定点红）。
4. **spawn 平铺回执不加树指引（任务书第 3 条允许的取舍）**：加「本批计划结构见上」需要改
   `lib/dispatch-gate.mjs`（写域外），且 §26.23 无法稳定断言「组首条」这一跨调用形态；
   平铺「子代理路由：…」明细本身保留完整，批准回执已提供树。故放弃该轻量指引，如实记录。
5. **卡片树段的常规可达性说明（诚实口径）**：常规时序下「有批准」会先被放行分支消费，
   卡片不会被弹；因此卡片树段覆盖的是直接调用 `askUserToConfirmConcurrency`
   （测试/未来编排）或批准尚未消费的调用形态。本工位通过直接调用把它钉死，不宣称
   它在当前主流程必然可见。主修（第 1 条）才是用户截图缺口的正面修复。

## 未解决问题

1. **卡片树段在主流程中通常不可见**：如上「决策 5」。若要求常规可见，需要把树前移到
   「计划审批」面（plan-gate / exit_plan_mode 交互路径），那属于新的产品决策与写域。
2. **/dispatch 与 suggest 链的前导行是两处字面量**（tools.mjs 与 dispatch-command.mjs）：
   将来改文案要同步两处；测试已双锁（§26.23a 字面量 + §6.5b 非自证），但仍是维护点。
3. **变异锚未并入 `test/test-mutation.mjs`**：该文件不在本工位写域（归终审工位）。
   候选 M88-M91（含 find/replace 串）见下，请终审按既有入组流程续编并入：
   - M88：`file: 'lib/tools.mjs'`，
     find = `    const planStructureSection = planStructureTreeSectionOf(approvalEarly.workflow)`，
     replace = `    const planStructureSection = '' // [M88 变异] 删回执树段`，
     expect = `test-integration.mjs「§26.23a」应红（回执树段缺席）`
   - M89：`file: 'lib/tools.mjs'`，
     find = `      if (typeof planStructureText === 'string' && planStructureText !== '') {\n        segments.push(planStructureText)\n      }`，
     replace = `      if (false) segments.push(planStructureText) // [M89 变异] 删卡片计划结构段`，
     expect = `test-integration.mjs「§26.23b」应红（卡片短段缺席）`
   - M90：`file: 'lib/tools.mjs'`，
     find = `  try { cardPlanStructure = planStructureCardSegmentOf(readPlanApproval(agent)?.workflow) } catch { cardPlanStructure = '' }`，
     replace = `  try { cardPlanStructure = planStructureCardSegmentOf(consumePlanApproval(agent)?.workflow) } catch { cardPlanStructure = '' } // [M90 变异] 只读改读后即焚`，
     expect = `test-integration.mjs「§26.23d」应红（批准被焚）`
   - M91：`file: 'lib/tools.mjs'`，
     find = `export const PLAN_STRUCTURE_TREE_PREFIX = '计划结构（阶段-工位-模型档-依赖）：'`，
     replace = `export const PLAN_STRUCTURE_TREE_PREFIX = '计划结构XX（阶段-工位-模型档-依赖）：' // [M91 变异]`，
     expect = `test-integration.mjs「§26.23a」应红（前导行漂移，字面量 + 常量双锁）`
   四条均已在临时副本实测「458/1 且红点唯一」。
4. **未部署**：本工位只改仓库工作区，未同步 `~/.dsh/plugins/dsh-subagent-dispatch-control`
   （部署与 sha 对账属 lead 合并职责）。
5. **树段格式对超长计划的阅读体验**：卡片全展示时缩进树嵌在列表项里（首行带「- 」，
   后续行无列表缩进），Markdown 渲染可能折叠；功能断言不受影响，若用户观感不佳，
   可后续改「卡片只给一句话 + 回执给全树」（预算分支已就绪，只需调阈值）。
