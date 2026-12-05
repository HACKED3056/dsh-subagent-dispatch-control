# 修 2：注入跳过可见化（工位 fix2-visibility / task-4）

工位：fix2-visibility　时间：2026-12-06　输入：reports/route-deviation-audit.md
本路派发：provider=magpie / model=auto/deepseek-flash（显式指定，见审计修 1 纪律）

## 一、结论

审计报告里「用户选了 deepseek-flash，但派发用了 subagent_glm（schema 无 provider/model）→
注入静默跳过 → 实例 agentOptions 固化路由接管」这条链上的**三个静默点已全部堵上**：

| 静默点 | 修后行为 | 落点 |
|---|---|---|
| 注入跳过不告知 | 工具结果追加一条 system-reminder：「本路界面选择（provider/model）未生效：该派发工具实例不支持模型选择（schema 无 provider/model 字段），实际路由由实例配置决定。如需按界面选择派发，请用标准 subagent 工具并显式传 provider/model。」**每会话一次** | lib/inject.mjs |
| 自检报告主行误报「按界面选择自动应用」，脚注被忽略 | 会话里挂有**确定路由固化**的派发实例、且本会话有界面选择时，`problems` 追加一条「本会话存在路由固化的派发实例：`<名字>`（参数不可覆盖，界面选择对其无效）——派发实现工位请用标准 subagent 工具并显式传 provider/model」，结论从「✅ 可以委派」转「⚠ 有需要留意的项」并逐条 • 呈现 | lib/tools.mjs |
| 放行回执只报「模型档是多少」，不报「这个档不是界面选择决定的」 | 回执在「本次派发模型档：」行之后追加「注意：该工具实例路由固化，界面选择未生效；实际路由以实例配置为准。」 | lib/dispatch-gate.mjs |

三处共用**同一个判据** `routeInstanceProbe`（inject.mjs 导出，三态：selectable / fixed /
unknown）：selectable 仍由既有 `isModelSelectableTool` 唯一决定，只有「读得到定义、读得到
properties、且 provider 与 model 两个字段**都不存在**」才判 fixed；探测不到一律 unknown、
不示警（说不知道远好于说错）。fork 由名字规则排除、不算固化实例。

测试：`node test/test-integration.mjs` 437 通过 0 失败（既有 429 全绿 + 新增 8 条）；
`node test/test.mjs` 1752 通过 0 失败；`node test/test-functional.mjs` 21/0；
`test-contract` 34/0、`test-tier-inject` 39/0、`test-plan-gate` 182/0、`test-command-dispatch` 52/0
均无回归。既有断言**零改动**（test-integration 只在文件末尾追加 §26.20 区块）。

## 二、证据

### 2.1 新增 §26.20 区块（test/test-integration.mjs 末尾，8 条断言）

- `§26.20.0` 四个模块可加载（前置）
- `§26.20a` 真实 `installAutoRouteInjection` + `tools/execute` 监听器直调：假 `tools.definitions`
  返回 subagent_glm 式 schema（只有 description/prompt）+ settings 有界面选择
  → 结果 `additionalContexts` 末条含「本路界面选择（magpie/auto/deepseek-flash）未生效」
  「schema 无 provider/model 字段」「请用标准 subagent 工具并显式传 provider/model」；
  参数对象原样未替换、`next()` 恰好 1 次
- `§26.20a2` 信封守 FIX6-MSGID：`role === 'user'`、`id` 非空字符串、`source.kind === 'team-preflight'`
- `§26.20d` 会话级节流：同会话第二次派发结果原样返回（`out === downstream`）
- `§26.20e` 无界面选择（readUiSelection 返回 null，即继承父代理）→ 不提示、结果原样；
  并加源码护栏钉住「null / undefined 必须显式早退」（不得靠拼文案时抛错兜底）
- `§26.20f` 半开 schema（只有 provider）→ `routeInstanceProbe` 返回 unknown、不提示
- `§26.20b` 真实 `registerTools` + `check_subagent_selection.execute`：报告含「⚠ 有需要留意的项」、
  「本会话存在路由固化的派发实例：subagent_glm」、「参数不可覆盖，界面选择对其无效」、
  标准工具指引
- `§26.20c` 真实 `installDispatchGate` + reserve 放行路径：回执含
  `ROUTE_FIXED_RECEIPT_LINE`，且既有「本路派发已占用共享任务 task-2620-a」与
  `ARTIFACT_CONTRACT` 五段契约仍在（零漂移）

### 2.2 变异锚实测（在仓库副本中逐个施加后复跑，跑完即还原）

| 变异 | 结果 | 变红断言 |
|---|---|---|
| M1 inject：`routeSkipSelection = claimRouteSkipNotice(ctx, exec.agent)` → `= undefined` | 435/2 | §26.20a、§26.20a2 |
| M2 tools：`if (fixedInstances.length > 0 && uiSelection !== null && uiSelection !== undefined) {` → `if (false) {` | 436/1 | §26.20b |
| M3 gate：`if (routeFixedInstance === true) text += ROUTE_FIXED_RECEIPT_LINE + '\n'` → `if (false) …` | 436/1 | §26.20c |
| M4 inject：`if ('provider' in properties \|\| 'model' in properties) return 'unknown'` → `if (false) return 'unknown'` | 435/2 | §26.20f、§20.6 |
| M5 inject：`if (routeSkipNotified.has(key)) return undefined` → `if (false) return undefined` | 436/1 | §26.20d |
| M6 inject：`if (selection === null \|\| selection === undefined) return undefined` → `if (selection === undefined) return undefined` | 436/1 | §26.20e（源码护栏） |

M6 的说明：去掉 null 早退后**行为**暂时不变（拼文案时 `selection.provider` 抛错被 fail-open
吞掉、结果仍原样）——那不是「按语义不添乱」，所以 §26.20e 用源码护栏钉住这层意图，
这也是 M6 只让源码护栏变红的原因。

### 2.3 既有套件复跑（改动前后对照）

- test.mjs：1752 / 0（前）→ 1752 / 0（后）
- test-integration.mjs：429 / 0（前）→ 437 / 0（后，+8 新增）
- test-functional.mjs：21 / 0（前）→ 21 / 0（后）

## 三、文件

| 文件 | 改动 |
|---|---|
| lib/inject.mjs | 新增 `routeInstanceProbe`（三态探测）、`resetRouteSkipNotices`、节流 Map（上限 512 条，`claimRouteSkipNotice`）、提示正文构造（`routeSkipNoticeTextOf`，展示值走 `escapeSystemReminder`）、`appendRouteSkipNotice`（additionalContexts 通道 + makeRawSnapshotMessage 信封）；`installAutoRouteInjection` 增加 else-if 跳过分支与 next() 之后的追加逻辑（next() 仍只调一次、错误原样上抛） |
| lib/tools.mjs | 新增 `fixedDispatchInstancesOf`；`buildReport` 在 `problems` 追加「路由固化」条（限本会话有界面选择时）；import `routeInstanceProbe` |
| lib/dispatch-gate.mjs | 导出 `ROUTE_FIXED_RECEIPT_LINE`；`buildReserveNoticeMessage` / `appendReserveNotice` 增加 `routeFixedInstance` 参数并在模型档行后拼接；`dispatchGuard` 放行前探测本路实例 |
| test/test-integration.mjs | 末尾追加 §26.20 区块（8 条断言）；既有行零改动 |
| reports/fix2-inject-visibility.md | 本报告 |

未触碰：lib/plan-gate.mjs、lib/workflow-plan.mjs、lib/notice.mjs、lib/dispatch-command.mjs、
test/test-plan-gate.mjs、test/test-command-dispatch.mjs（M1 产物冻结），以及
TASK_CLAIM_DISCIPLINE / ARTIFACT_CONTRACT 既有句（逐字未动，§26.19 与 §26.20c 双重验证）。

## 四、决策

1. **三态探测而不是「false 就示警」**。`isModelSelectableTool` 返回 false 有两种语义：
   「确定没有模型选择字段」与「探测不到」（tools 服务缺失 / definitions 不可用 / 定义缺失 /
   properties 缺失 / 抛错）。只有前者能宣称「界面选择未生效」。为此新增
   `routeInstanceProbe`：selectable 判定仍由 `isModelSelectableTool` 唯一决定（不复制判据），
   它返回 false 之后只再读同一份 definitions / properties 判「是否两个字段都不存在」。
2. **半开 schema（只有 provider 或只有 model）判 unknown、不示警**。这类定义属异常形态，
   不是 profile 的 agentOptions 固化实例；把它当 fixed 会把「定义有问题」误报成「路由固化」。
   代价：真正半开且路由固化的实例不会得到这条提示——按诚实优先取舍。
3. **注入提示与自检警示都以「本会话存在界面选择」为前提**。没有界面选择（继承父代理）时
   「选择被接管」这句话本身不成立；注入侧除此之外还有 null / undefined 两态区分
   （继承 vs 读不到），两者都不提示。
4. **节流按会话、不按全局**：两个会话各选各的路由、各应收到自己的提示。键序
   会话 id > 会话对象 > agent 对象 > 兜底常量；Map 带上限 512、超出淘汰最早一条
   （长驻进程会话数无界）。记账发生在**发出之前**：一次下游失败不该让同会话下一次重发。
5. **提示走 additionalContexts + makeRawSnapshotMessage**（与 dispatch-gate 放行回执同一条
   生产验证过的通道、同一条 FIX6-MSGID 信封纪律），不修改工具 value / content / isError。
6. **依赖方向修正**：任务书写「依赖方向 inject→notice 已存在无环」，与事实不符——
   notice.mjs 已静态 import inject.mjs 的 `isModelSelectableTool` / `injectedExecutions`，
   二者若互相静态 import 会成双向边。实现改为**函数内动态 import**（notice + completion，
   仅在真正要发提示时加载一次，ESM 加载器缓存），模块级依赖图保持无环，也不触发
   DSC-10（该纪律禁的是模块级 await import）。
7. **回执行位置放在「本次派发模型档：」之后、尾句之前**：两行都在讲「本路实际路由从哪来」，
   上一行报事实、这一行说「这个事实不由界面选择决定」，相邻才读得懂。
8. **文案标点**：任务书给的示意句无句尾句号；实现补了句号（「…实际路由以实例配置为准。」），
   与本回执其余各行一致。关键短语「路由固化」「界面选择未生效」逐字保留。

## 五、未解决问题

1. **面板仍显示父路由**（审计结构审计 P1-3）：`resolveChildRoute` 只解析「父路由 + 工具参数」，
   读不到工具实例的 `agentOptions`，所以面板上「继承主代理 / glm-5.3 · effort=max」与实例实际
   （glm-5.3-flash、effort 模型默认）不符。本批只让「主模型能看见偏离」，没有让面板说真话；
   面板那一路需要宿主暴露实例配置（或 facts 里补一份实例路由），属后续批次。
2. **注入提示依赖真实运行态才能端到端验证**：本批验证在单测 / 集成测试层面（假 ctx + 真实
   监听器与真实闸门路径）。真宿主上的渲染通道与放行回执相同（additionalContexts，生产已验证），
   但「面板 + 会话历史」实机复看仍建议由终审工位做一次。
3. **提示只在「fixed + 有界面选择」触发**：若用户没选路由（继承）却挂了固化实例，
   只有自检报告那句脚注（本次未升级为 ⚠）与回执对账行可见。是否要把警示扩到「无选择」场景，
   涉及「不添乱」与「宁多一句」的取舍，留给后续批次定夺。
4. **节流是进程内存**：宿主重启 / 插件重载后重置，同一会话会再提示一次。这是刻意的
   （内存态零 I/O、不落盘），非缺陷；如需跨重启节流得走 facts 持久化。
5. **`routeInstanceProbe` 每次调用会经 `isModelSelectableTool` 重读 definitions**（一次派发最多两次
   读取，工具数很少）。未做缓存：definitions 是活视图，缓存会把「刚挂载的实例」漏掉。
6. **变异锚 M6 只由源码护栏钉住**（见 2.2 说明）；另外 test-mutation 的自动变异基线本批未跑
   （不在本工位验收命令内），建议终审工位跑一次 `node test/test-mutation.mjs` 确认无新增存活变异。

## 附：变异锚候选（find / replace，供 test-mutation / 人工复核）

均以 lib/ 下文件为操作对象，`node test/test-integration.mjs` 为判据套件（改动前 437/0）。

1. **M1 注入提示分支（删分支 → §26.20a / a2 红，435/2）**
   - file: `lib/inject.mjs`
   - find: `routeSkipSelection = claimRouteSkipNotice(ctx, exec.agent)`
   - replace: `routeSkipSelection = undefined`
2. **M2 自检警示（关掉 problems 追加 → §26.20b 红，436/1）**
   - file: `lib/tools.mjs`
   - find: `if (fixedInstances.length > 0 && uiSelection !== null && uiSelection !== undefined) {`
   - replace: `if (false) {`
3. **M3 回执对账行（不拼该行 → §26.20c 红，436/1）**
   - file: `lib/dispatch-gate.mjs`
   - find: `if (routeFixedInstance === true) text += ROUTE_FIXED_RECEIPT_LINE + '\n'`
   - replace: `if (false) text += ROUTE_FIXED_RECEIPT_LINE + '\n'`
4. **M4 半开 schema 判据（unknown 误判为 fixed → §26.20f 与 §20.6 红，435/2）**
   - file: `lib/inject.mjs`
   - find: `if ('provider' in properties || 'model' in properties) return 'unknown'`
   - replace: `if (false) return 'unknown'`
5. **M5 会话节流（去掉已提示判断 → §26.20d 红，436/1）**
   - file: `lib/inject.mjs`
   - find: `if (routeSkipNotified.has(key)) return undefined`
   - replace: `if (false) return undefined`
6. **M6 无选择早退（源码护栏 → §26.20e 红，436/1；仅源码护栏能抓）**
   - file: `lib/inject.mjs`
   - find: `if (selection === null || selection === undefined) return undefined`
   - replace: `if (selection === undefined) return undefined`

（说明：在仓库副本中施加、跑完即还原；共享工作区未留任何变异痕迹。）
