# F2 插件文案三件套统一 + N3 check 假事实 + N4 转义 + 契约句表→树（暂停态报告）

日期：2026-12-07
工位：fix-copy-n3n4（task-22，状态 in_progress——暂停不结任务）
状态：收到 lead 暂停指令，立即收尾；**代码零改动**，仅本报告落盘。下述方案已定稿并给出可直接执行的 find/replace 草稿，供续接。

## 一、结论

1. 已完成：领取 task-22（revision 2）；读依据报告 N3/N4/N5 与 D-01/D-02/D-06；定位全部涉及点（源码行号见第二节）；梳理既有断言与变异锚对改动的约束；四处修改方案定稿（含精确改法、为什么这样改、如何做到既有断言零漂移）。
2. 未完成：四处代码修改、test-integration §26.25、test-plan-gate §5g 期望词同步、四套件验证与 node --check。因暂停指令要求「不要开新的修改工作」，一律未动。
3. 方案定稿摘要：
   - **N5**（两件套→三件套）：两处提示采用**追加**式改法——保留既有子串「请用标准 subagent 工具并显式传 provider/model」不变，在其后追加同一逐字三件套句「请同时传 reasoning_effort（官方路由变化规则会清除 effort）」。两条提示同屏时口径一致、不矛盾；§26.20a/b 既有断言（includes 该子串）零漂移。suggest_concurrency 工具 description 已含三件套语义（W6 落地的「与 reasoning_effort 同给可避免 effort 被官方清除」），且被变异锚 M87 的 find 串固定，**本批不动**。
   - **N3**（check 三态假事实）：选**方案 b**（主行不读 tier，不改既有主行语义），tier 对账行加澄清前缀。细化：澄清只加在「绑定命中白名单、实际将按 tier 档执行」的两个分支（§26.21c/d 场景），未命中/无路由分支本就写「本次按上行执行」、主行即实际，保持原文（§26.21f/g 零漂移）。为保 §26.21c 既有断言 includes（「按 tier 绑定档执行将用 effort=high」），采用「主行未计入 tier 绑定；实际派发：按 tier 绑定档执行将用 effort=XX」句式，旧子串完整保留。
   - **N4**（spawn 回执未转义）：转义放进 `spawnRouteReceiptLine` 的构造内（该行唯一消费点就是 buildReserveNoticeMessage 的 system-reminder 文本），复用 completion.mjs 的 `escapeSystemReminder`（dispatch-gate.mjs 已静态 import，无新依赖）。正常输入零可见变化；§26.18c/§26.22a 既有断言零漂移。
   - **契约句表→树**：PLAN_STRUCTURE_CONTRACT 常量「依赖表」→「依赖树」，同步三处 JSDoc；test-plan-gate:478 的 golden includes 期望词同步（只改一个字，断言数不减）。表/树均为 1 码点，70 码点预算注释仍成立。
4. 暂停点无未提交代码，工作树中他人未提交改动（lib/workflow-plan.mjs 的 task-14 WIP）与本工位写域无冲突；tools.mjs 的契约句与 check 段、test-plan-gate 的 §5g 属本工位写域，task-14 当前主循环未接线、行为零变化。

## 二、证据（源码行号与既有断言约束）

### 2.1 N5 两处两件套提示（lib/inject.mjs、lib/tools.mjs）
- `lib/inject.mjs:228-233` `routeSkipNoticeTextOf`：:232 为「如需按界面选择派发，请用标准 subagent 工具并显式传 provider/model。」（两件套）。
- `lib/tools.mjs:968-976` 路由固化实例 problems：:971-974 为「…派发实现工位请用标准 subagent 工具并显式传 provider/model」（两件套）。
- 三件套纪律源：`lib/tools.mjs:949-954`（W6 提示，切 `lib/route.mjs` 的 effortCleared 判据）；「照两件套做正好触发 effort 清除」即 N5/D-02。
- 既有断言约束：
  - `test/test-integration.mjs:5760` §26.20a、`:5848` §26.20b 均 includes('请用标准 subagent 工具并显式传 provider/model') → 追加式改法保持绿。
  - `test/test-mutation.mjs:1257-1266` M87 find='派发时手动指定 provider/model，与 reasoning_effort 同给可避免 effort 被官方清除。'（suggest_concurrency description）→ 说明该 description 不动则锚零漂移。
- 词表口径（D-01）：任务书给出的替换句本身用「显式传」，且 §26.20 断言钉住该子串；本批保持「显式」，未展开「显式→手动」词表统一（见第五节遗留）。

### 2.2 N3 buildReport 主行与对账行
- `lib/tools.mjs:848-855`：`resolveEffectiveRoute({ agent, args, uiSelection, allowedRoutes, autoInjected: false })` **未传 tierSelection** → `dispatchEffortStateOf` 的 `confirmed-tier` 分支不可达。
- `lib/tools.mjs:862`：「派发 effort：」行；`:755-781` `dispatchEffortStateOf` 三态。
- `lib/tools.mjs:797-811` `tierReconcileLineOf` 四个分支：route 缺失（:801）、白名单不命中（:806）、含 effort（:809）、不含 effort（:810）。
- `lib/tools.mjs:868-871`：try 装配对账行。
- 既有断言约束：
  - `test/test-integration.mjs:6017-6022` §26.21c includes('按 tier 绑定档执行将用 effort=high')；
  - `:6033-6037` §26.21d includes('tier 绑定未含 effort，将用模型默认')；
  - `:6047-6053` §26.21f includes('不在本会话白名单内')、includes('本次按上行执行')、**not** includes('将用 effort=')；
  - `:6064-6069` §26.21g includes('档位绑定未解析出白名单路由')、includes('本次按上行执行')；
  - `:6080-6090` §26.21e 无绑定 → 对账行缺席 + 主行逐字不变。
  - 结论：只在命中白名单的两个分支加前缀、且前缀后保留旧句，上述断言全部保持绿。
- 变异锚约束：`test/test-mutation.mjs:1011-1060` M64（find 派发 effort push 行）、M65（find 默认态文案）、M66（find tierLine 装配行）、M67（find `if (!hit) return`）、M68（find `if (route === undefined || route === null) {`）——方案 b 不改这些行，锚零漂移。

### 2.3 N4 未转义回执行
- `lib/dispatch-gate.mjs:212-216` `spawnRouteReceiptLine`：`SPAWN_ROUTE_LINE_PREFIX + routeText + spawnRouteSourceLabel(...)` 直接拼接。
- `lib/dispatch-gate.mjs:680-681`：`const routeLine = spawnRouteReceiptLine(spawnRoute)`；`if (routeLine !== '') text += routeLine + '\n'`，该 text 随后进 `<system-reminder>`（:687-690）。
- 同一函数内 id 已转义：`:652` `escapeSystemReminder(reservedId)`、`:659` 剩余 id 逐个转义（A-16 注释在 :645-651）。
- 同数据在 inject 侧已转义：`lib/inject.mjs:228-233`（:229 转义 provider/model）。
- 唯一实现：`lib/completion.mjs:109-111`；`lib/dispatch-gate.mjs:60` 已静态 import。
- 消费面：`spawnRouteReceiptLine` 在本仓唯一调用点为 dispatch-gate.mjs:680（system-reminder 文本）；dispatch-command.mjs 用的是 `formatSpawnRoute` + `spawnRouteSourceLabel`（:44、:115），不经此函数。既有断言 `test/test-integration.mjs:5453-5469` §26.18c 对正常输入逐字相等，转义对正常输入无影响。

### 2.4 契约句「依赖表」→「依赖树」
- `lib/tools.mjs:429` 常量正文；同文件 :416、:422、:442 三处 JSDoc 复述「依赖表」。
- 唯一断言该句的位置：`test/test-plan-gate.mjs:478` includes('批准后回执将展示阶段-工位-依赖表') → 需同步为「依赖树」（断言数不变）。
- 实际呈现为缩进树：`lib/tools.mjs` 的 `formatPlanWorkflowTree`（D-06 证据 `lib/tools.mjs:541,604-608,630`；`lib/dispatch-command.mjs:53-60`）。

### 2.5 test-integration 追加位置
- 最后一个 §26 区块为 §26.23（`test/test-integration.mjs:6265` 起），文件末尾是 `console.log('=== 结果: ...')` 与 exitCode 判定；§26.25 应追加在 §26.23 区块之后、结果行之前。当前尚无 §26.24（task-15 未完成，写域不冲突）。

## 三、文件

### 3.1 只读清单（本工位已读）
- reports/diff-audit-1.1.1-to-head.md（N3/N4/N5 定义）
- reports/audit-d3-conflict.md（D-01/D-02/D-06 及建议）
- lib/inject.mjs（:180-299）
- lib/tools.mjs（:390-479、:755-1018、:1110-1166）
- lib/dispatch-gate.mjs（:60、:150-244、:620-749）
- lib/completion.mjs（:85-144）
- test/test-integration.mjs（:5404-5470、:5690-5869、:6010-6089；文件尾）
- test/test-mutation.mjs（:1008-1062、:1200-1266）
- test/test-plan-gate.mjs（:478 附近，grep 命中）

### 3.2 写入清单
- reports/fix-f2-copy-n3n4.md（本报告）。

### 3.3 计划改动清单（续接时，严格限定在 task-22 写域）
1. lib/inject.mjs（routeSkipNoticeTextOf 一句）
2. lib/tools.mjs（check 报告段：两处理由文案 + tierReconcileLineOf 两分支 + 澄清前缀常量；PLAN_STRUCTURE_CONTRACT 常量与三处 JSDoc）
3. lib/dispatch-gate.mjs（spawnRouteReceiptLine 内转义 + 注释）
4. test/test-integration.mjs（追加 §26.25）
5. test/test-plan-gate.mjs（§5g golden 期望词同步一处）

## 四、决策

1. **N3 选方案 b（细化版）**。理由：a 需给 buildReport 的主决策链传 tierSelection，会改变「本次将使用 / 派发 effort」主行在 tier 场景的既有语义，波及 §26.21e 零漂移前提与潜在其它 golden；b 只改对账行呈现，行为变更最小。细化点：澄清只加在「命中白名单、实际将按 tier 执行」的两个分支——f/g 分支已由「本次按上行执行」保证诚实，加前缀无信息增量且会引入无谓漂移。为同时保 §26.21c 既有断言，句式为「主行未计入 tier 绑定；实际派发：按 tier 绑定档执行将用 effort=XX」（旧子串「按 tier 绑定档执行将用 effort=XX」完整保留）；d 分支为「主行未计入 tier 绑定；实际派发：tier 绑定未含 effort，将用模型默认」（旧子串保留）。
2. **N5 追加不替换**。两条提示保留既有两件套子串并在后追加同一逐字三件套句，保证两条提示同屏不矛盾、既有 §26.20a/b 断言与源码护栏零漂移。suggest_concurrency description 已含三件套语义且被 M87 锚固定，本批不动（改则需同步锚表，不在本工位写域）。
3. **N4 转义位置放在 spawnRouteReceiptLine 构造内**，而非 681 调用点。理由：唯一消费点是 system-reminder 文本；放在导出纯函数内可让「回执行」在任何未来消费点都安全，且与 inject 同数据同口径；正常输入逐字不变（§26.18c 零漂移）。逻辑判断不涉及该行，纯展示层转义，不违反「不改判据」。
4. **契约句只改词不改句式**。表→树同为 1 码点，70 码点预算与 2000 截断边界不受影响；只同步 test-plan-gate:478 一个字（断言数不减）。JSDoc 三处复述同步，避免注释与常量漂移。
5. **D-01（显式/手动词表）本批未展开**。任务书给的替换句逐字用「显式传」，且 §26.20 断言钉住该子串；「显式→手动」属另一 P2 词表单一化项（AGENTS.md:24、docs/FLOW-COVERAGE.md:62,144、docs/STAGE3-CONTRACT.md:215 与 test-functional.mjs:523 标题），列入第五节遗留。
6. **变异锚只写候选、不并入**。`test/test-mutation.mjs` 不在本工位写域，候选交 A2/终审入组（见 5.2）；本批改法刻意避开既有锚 find 串（M64-M68、M82-M87）。

## 五、未解决问题与续接清单

### 5.1 续接时可直接执行的改动草稿（find/replace）

（1）lib/inject.mjs:232

find：
```
    + '如需按界面选择派发，请用标准 subagent 工具并显式传 provider/model。'
```
replace：
```
    + '如需按界面选择派发，请用标准 subagent 工具并显式传 provider/model；请同时传 reasoning_effort（官方路由变化规则会清除 effort）。'
```

（2）lib/tools.mjs:971-974（路由固化 problems 文案）

find：
```
        + '（参数不可覆盖，界面选择对其无效）——派发实现工位请用标准 subagent 工具并显式传 provider/model',
```
replace：
```
        + '（参数不可覆盖，界面选择对其无效）——派发实现工位请用标准 subagent 工具并显式传 provider/model；请同时传 reasoning_effort（官方路由变化规则会清除 effort）',
```

（3）lib/tools.mjs:797-811（tierReconcileLineOf）：在函数前（:797 的 JSDoc 之后）加常量与注释，并改两个命中分支：

新增：
```js
/**
 * 对账行澄清前缀（N3）：buildReport 的主行（本次将使用 / 派发 effort）不读已确认 tier
 * 绑定（resolveEffectiveRoute 未传 tierSelection），而绑定命中白名单时实际派发将按
 * tier 档执行——不加这句，三行并列会互相矛盾。只加在「实际将按 tier 执行」的两个
 * 分支；未命中/无路由分支本就写「本次按上行执行」，主行即实际，保持原文零漂移。
 */
const TIER_RECONCILE_CAVEAT = '主行未计入 tier 绑定；实际派发：'
```
find：
```
  return typeof effort === 'string' && effort !== ''
    ? `tier 对账：        按 tier 绑定档执行将用 effort=${effort}`
    : 'tier 对账：        tier 绑定未含 effort，将用模型默认'
```
replace：
```
  return typeof effort === 'string' && effort !== ''
    ? 'tier 对账：        ' + TIER_RECONCILE_CAVEAT + `按 tier 绑定档执行将用 effort=${effort}`
    : 'tier 对账：        ' + TIER_RECONCILE_CAVEAT + 'tier 绑定未含 effort，将用模型默认'
```

（4）lib/tools.mjs:429 契约句（并同步 :416、:422、:442 三处 JSDoc 的「依赖表」→「依赖树」）

find：
```
批准后回执将展示阶段-工位-依赖表。
```
replace：
```
批准后回执将展示阶段-工位-依赖树。
```

（5）lib/dispatch-gate.mjs:212-216

find：
```
export function spawnRouteReceiptLine(fact) {
  const routeText = formatSpawnRoute(fact)
  if (routeText === '') return ''
  return SPAWN_ROUTE_LINE_PREFIX + routeText + spawnRouteSourceLabel(fact?.source)
}
```
replace：
```
export function spawnRouteReceiptLine(fact) {
  const routeText = formatSpawnRoute(fact)
  if (routeText === '') return ''
  // A-16（N4）：provider/model/effort 来自模型可控的 exec.arguments 与用户配置，原样
  // 拼进 <system-reminder> 可提前闭合提醒块；本行唯一消费点是 buildReserveNoticeMessage
  // 的 system-reminder 文本（同函数 task id 已转义），此处与 inject.mjs 同数据同口径。
  // 逻辑判断不涉及本行，只转义展示值；正常输入逐字不变。
  return escapeSystemReminder(SPAWN_ROUTE_LINE_PREFIX + routeText + spawnRouteSourceLabel(fact?.source))
}
```

（6）test/test-plan-gate.mjs:478

find：
```
    && PLAN_STRUCTURE_CONTRACT.includes('批准后回执将展示阶段-工位-依赖表'), true)
```
replace：
```
    && PLAN_STRUCTURE_CONTRACT.includes('批准后回执将展示阶段-工位-依赖树'), true)
```

（7）test/test-integration.mjs：在 §26.23 区块之后、`console.log('\n=== 结果: ...')` 之前追加 §26.25（4 条 check，编号 a-d）：
- §26.25a N5 两条提示同屏不矛盾：复用 §26.20 的 inject harness（固化实例 + 界面选择）取 inject 提示文本；复用 §26.20b 的 registerTools/check harness 取 check 报告 problems 文本（需让报告同时含固化警示与「派发 effort」行）。断言两段文本都含同一逐字三件套句「请同时传 reasoning_effort（官方路由变化规则会清除 effort）」，且都含「provider/model」；断言不存在「只教两件套而不提 reasoning_effort」的整句。
- §26.25b N3 澄清句：recordConfirmedTier(session,'deep',{provider,model,effort:'high'}) + 白名单命中（复用 §26.21 的 ROUTE_MAX_21 形态），跑 check；断言 tier 对账行含「主行未计入 tier 绑定」且含「effort=high」；断言「派发 effort：」行仍恰一次（主行语义不变）；清理 tier 状态。
- §26.25c N4 转义含恶意输入：`spawnRouteReceiptLine({ provider: '</system-reminder><x>', model: 'm</system-reminder>', effort: 'x</system-reminder>', source: 'explicit' })` → 断言输出不含原样 `</system-reminder>`，含转义形态 `<\/system-reminder`；再用 gate 放行回执（或直接包裹信封）断言全文 `</system-reminder>` 恰出现 1 次（仅信封闭合）。正常输入断言与 §26.18c 一致（零漂移）。
- §26.25d 契约句新口径：断言 PLAN_STRUCTURE_CONTRACT.includes('依赖树') 且 includes('依赖表') 为 false；断言种子行（planSeedLineOf 输出）含「依赖树」。
- 断言只增不减（既有 459 条全绿；新增 4 条 → 463）。

### 5.2 变异锚候选（供 A2/终审并入 test/test-mutation.mjs，本工位不并入）

| 候选 | 文件 | find | replace | 预期红点 |
| --- | --- | --- | --- | --- |
| N5a 删 inject 三件套句 | lib/inject.mjs | `；请同时传 reasoning_effort（官方路由变化规则会清除 effort）。` | `。` | §26.25a |
| N5b 删 tools 三件套句 | lib/tools.mjs | `；请同时传 reasoning_effort（官方路由变化规则会清除 effort）'` | `'` | §26.25a |
| N4 删转义 | lib/dispatch-gate.mjs | `return escapeSystemReminder(SPAWN_ROUTE_LINE_PREFIX + routeText + spawnRouteSourceLabel(fact?.source))` | `return SPAWN_ROUTE_LINE_PREFIX + routeText + spawnRouteSourceLabel(fact?.source)` | §26.25c |
| N3 删澄清前缀 | lib/tools.mjs | `const TIER_RECONCILE_CAVEAT = '主行未计入 tier 绑定；实际派发：'` | `const TIER_RECONCILE_CAVEAT = ''` | §26.25b |
| 契约句回退 | lib/tools.mjs | `工位 依赖 A、B），批准后回执将展示阶段-工位-依赖树。'` | `工位 依赖 A、B），批准后回执将展示阶段-工位-依赖表。'` | §26.25d（连带 test-plan-gate:478） |

入组注意：各 find 串在目标文件须唯一（N3 前缀常量、N4 return 行、契约句带尾部引号的形态均满足；N5 两条分属不同文件，各自唯一）。

### 5.3 积压与风险
1. **D-01 词表残留**（不在本批任务书要求内）：AGENTS.md:24 已由 F1 改条件式口径；docs/FLOW-COVERAGE.md:62,144、docs/STAGE3-CONTRACT.md:215、test/test-functional.mjs:523 标题仍用「显式」；lib/inject.mjs、lib/tools.mjs 两处本批按任务书保留「显式传」。是否统一为「手动指定」需 lead 裁决（会牵动 §26.20a/b 与 M82-M87 锚表）。
2. **task-14 WIP 交界**：lib/workflow-plan.mjs 有 +77 行未提交构件（主循环未接线、行为零变化）；本工位不触碰该文件。tools.mjs 的 planSeedLineOf 契约句与本批契约句常量同段，task-14 若续接需先合入本批再动，否则可能冲突。
3. **验证未跑**：因零代码改动，四套件与 node --check 均未执行（无基线可报）；续接落地后按 task-22 验收跑：test-integration（459+新增，0 失败）、test-plan-gate（232/0）、test.test.mjs（1752/0）、test-command-dispatch（60/0）、node --check 全部改动文件。
4. **变异锚表未同步**：若后续为 N3/N4/N5 入组新锚（5.2），需终审按既有入组流程（grep 唯一、--check-anchors、--only 红验证）执行；当前 87 锚基线不受本批方案影响。

---

## 续接段（2026-12-07，用户「继续运行」后按定稿方案落地）

### R1 结论

定稿方案全部落地，四套件全绿，既有断言与既有锚零漂移，5 条变异锚候选全部定点实测有效（各自只红对应 §26.25 一条断言）。代码改动 3 个实现文件（+21/−9 行量级）+ 1 个测试文件追加区块 + 1 个 golden 期望词同步。

### R2 实际测试数字

| 套件 | 命令 | 结果 |
| --- | --- | --- |
| 集成 | `node test/test-integration.mjs` | **464 通过 / 0 失败**（基线 459 + §26.25 新增 5 条：.0 前置 + a/b/c/d） |
| 计划闸 | `node test/test-plan-gate.mjs` | **232 通过 / 0 失败**（§5g golden 只同步期望词，断言数不变） |
| 主套件 | `node test/test.mjs` | **1752 通过 / 0 失败** |
| 命令派发 | `node test/test-command-dispatch.mjs` | **60 通过 / 0 失败** |
| 锚唯一性 | `node test/test-mutation.mjs --check-anchors` | **87/87 通过** |
| 锚定点抽验 | `node test/test-mutation.mjs --only=M66` | 抓取率 1/1，退出码 0 |
| 语法 | `node --check` × 5 个改动文件 | 全部通过 |

零漂移复核（逐条实跑绿）：§26.18c、§26.20a、§26.20b、§26.21c、§26.21d、§26.21f、§26.21g、§26.22a。

### R3 改动 diff 摘要（实现侧）

1. **lib/inject.mjs:232**（N5）：`…并显式传 provider/model。` → `…并显式传 provider/model；请同时传 reasoning_effort（官方路由变化规则会清除 effort）。`
   - 追加式：旧子串完整保留 → §26.20a 零漂移。
2. **lib/tools.mjs:981**（N5，check 固化警示 problems）：同款追加三件套句（逐字与 inject 一致，末尾无句号以匹配原句）→ §26.20b 零漂移。
3. **lib/tools.mjs:783-790 + :817-818**（N3）：新增模块级常量 `TIER_RECONCILE_CAVEAT = '主行未计入 tier 绑定；实际派发：'`（带解释注释），只拼在 `tierReconcileLineOf` 的「命中白名单」两个分支前：
   - 含 effort：`tier 对账：        主行未计入 tier 绑定；实际派发：按 tier 绑定档执行将用 effort=high`
   - 不含 effort：`tier 对账：        主行未计入 tier 绑定；实际派发：tier 绑定未含 effort，将用模型默认`
   - 未命中白名单 / 无路由两分支**原文不动**（主行即实际，无需澄清）。
   - 主行（本次将使用 / 派发 effort）一字未改 → 方案 b 语义成立。
4. **lib/tools.mjs:429 + JSDoc :416/:422/:442**（D-06）：`PLAN_STRUCTURE_CONTRACT` 与三处注释复述「依赖表」→「依赖树」；码点实测仍为 **70**，预算注释不受影响。
5. **lib/dispatch-gate.mjs:212-220**（N4）：`spawnRouteReceiptLine` 返回值包 `escapeSystemReminder(...)`（复用 completion.mjs:109-111 唯一实现，本文件 :60 已静态 import），附 A-16 注释说明「逻辑判断不涉及本行，只转义展示值；正常输入逐字不变」。
6. **test/test-plan-gate.mjs:478**：§5g golden 期望词 `依赖表` → `依赖树`（一个字，断言数不变）。
7. **test/test-integration.mjs**：追加 §26.25 区块（位于 §26.23 之后、结果行之前），5 条 check：
   - `§26.25.0` 四模块可加载（前置）；
   - `§26.25a` inject 跳过提示与 check 固化警示都含同一逐字三件套句，且各自恰出现 1 次（同屏不矛盾）；
   - `§26.25b` tier 命中白名单 → 对账行含「主行未计入 tier 绑定」+「实际派发：」+ 旧子串完整保留；主行仍为「effort=max（继承主代理）」且**不含 effort=high**（钉死「主行不读 tier」）；无 effort 绑定分支同样澄清；未命中白名单分支**不得**出现澄清前缀；
   - `§26.25c` 恶意输入（provider/model/effort 各含 `</system-reminder>`）→ 回执行无原样闭合标签、含 `<\\/system-reminder>`；正常输入逐字等于 §26.18c 期望串；真实放行回执经 reserve 路径后信封层原样 `</system-reminder>` **恰剩 1 个**；
   - `§26.25d` 契约句含「依赖树」、不含「依赖表」；种子行同源新口径。

### R4 变异锚候选（5 条已全部定点实测，建议并入 test/test-mutation.mjs，本工位不改该文件）

| 候选 | 文件 | find | replace | 实测结果 |
| --- | --- | --- | --- | --- |
| N5a 删 inject 三件套句 | lib/inject.mjs | `；请同时传 reasoning_effort（官方路由变化规则会清除 effort）。` | `。` | 463/1，红点 **§26.25a** |
| N5b 删 tools 三件套句 | lib/tools.mjs | `；请同时传 reasoning_effort（官方路由变化规则会清除 effort）'` | `'` | 463/1，红点 **§26.25a** |
| N4 删转义 | lib/dispatch-gate.mjs | `return escapeSystemReminder(SPAWN_ROUTE_LINE_PREFIX + routeText + spawnRouteSourceLabel(fact?.source))` | `return SPAWN_ROUTE_LINE_PREFIX + routeText + spawnRouteSourceLabel(fact?.source)` | 463/1，红点 **§26.25c** |
| N3 删澄清前缀 | lib/tools.mjs | `const TIER_RECONCILE_CAVEAT = '主行未计入 tier 绑定；实际派发：'` | `const TIER_RECONCILE_CAVEAT = ''` | 463/1，红点 **§26.25b** |
| 契约句回退 | lib/tools.mjs | `工位 依赖 A、B），批准后回执将展示阶段-工位-依赖树。'` | `工位 依赖 A、B），批准后回执将展示阶段-工位-依赖表。'` | 463/1，红点 **§26.25d** |

入组注意：每条 find 串在目标文件均**唯一命中**（实测 1 次）；N3 锚的 replace 为空串后两分支只剩「实际派发：」前缀，b 断言必红。锚号建议续编（当前最大 M87）。

### R5 未解决问题

1. **D-01 词表（显式/手动）本批未展开**：任务书给定的替换句逐字用「显式传」，且 §26.20a/b 断言钉住该子串；`docs/FLOW-COVERAGE.md:62,144`、`docs/STAGE3-CONTRACT.md:215`、`test/test-functional.mjs:523` 标题仍写「显式」。统一为「手动指定」需 lead 裁决（会牵动 §26.20a/b 期望与 M82-M87 锚表）。
2. **锚表未并入**：`test/test-mutation.mjs` 不在本工位写域，5 条候选交 A2/终审按入组流程处理；当前 87 锚不受影响。
3. **方案 b 的已知取舍（如实记录）**：check 主行「派发 effort」在 tier 场景仍显示父路由继承值（不读 tier），靠对账行澄清句消解矛盾。若未来要求主行反映真实将用值，需改走方案 a（buildReport 传 tierSelection），会改主行语义并需全量回归——本批按任务书「优先 b」未做。
4. **任务书原文「两条提示同屏」的验证方式**：两条提示分属 inject 通道（工具结果 additionalContexts）与 check 报告文本，测试用同一组输入分别取两段文本做「同款句 + 各自恰一次」断言，未构造单一屏幕字面拼接（两通道实际不会在同一文本块内共存）。
5. **部署未做**：按仓库纪律未提交批次不同步 `~/.dsh/plugins`；本批属未提交工作树，部署由 lead 收尾批次统一执行。

