# 阶段 4 模块拆分方案（SPLIT-PLAN）

> 性质：**只读分析产出，不实施拆分**。本文只给出目标结构、逐符号映射、迁移步骤、测试影响与风险。
> 依据：`09-重新设计方案.md §2.1`（目标模块结构）+ 2026-11-19 现场快照（`lib/index.js` 1529 行 / `lib/concurrency.mjs` 594 行 / `lib/messages.mjs` 456 行 / `lib/report.mjs` 150 行）。
> 关键原则（09 §四·阶段 4）：**只搬代码、不改逻辑；测试必须全绿。**

## 0. 先读结论（TL;DR）

1. 09 §2.1 的**方向正确**（index 只做装配、路由纯函数、投影唯一 owner、决策/文案分离），但其中 7 处行数/职责估计与 2026-11-19 的实际代码不符（见 §2.3）。本方案给出修正版：**13 个源文件**。
2. 推荐结构：`lib/index.js`（装配）+ `route / projection / inject / notice / services / tools / report / messages` + `concurrency/{index,keywords,score,decide}`。其中 `messages.mjs` **保持顶层、不并入 `concurrency/`**（理由见 §2.3 偏差 4）。
3. 迁移分 **7 步**（S0 基线冻结 + S1–S6）。每一步都保持三个测试套件可跑，并用「函数级源码哈希 + 行为 golden JSON + 未变文件 md5」三重证明「只搬不改」。
4. 测试影响集中在：`test.mjs` 的 1 条 import（`concurrency.mjs` 路径）、`test-integration.mjs` 的 **§11 文件数 = 4** 与 **§14.1 文件集合精确 = 4** 两处硬断言（必须改成递归收集 + 13 个文件的精确列表），以及 `test-mutation.mjs` 的 5 条变异目标路径（M1/M2/M4/M6 + M5）+ 非递归指纹函数。
5. 当前工作树**不是绿基线**：实测 `node test/test.mjs` = 325 通过 / 2 失败、`node test/test-integration.mjs` = 127 通过 / 2 失败（`FACT_RULES 34 条` 相关，task-14/15 正在改并发与文案、task-16 尚未适配 35 个事实码）。**拆分必须等 task-14 / task-15 / task-16 完成、基线回到全绿后再开始**（见 §3.0）。

---

## 1. 现状盘点

### 1.1 文件规模（现场实测）

| 文件 | 行数 | 行尾 | 角色 |
|---|---:|---|---|
| `lib/index.js` | 1529 | CRLF | 目前几乎全部 Host 侧逻辑（路由/投影/注入/提示/工具/系统提示/装配） |
| `lib/concurrency.mjs` | 594 | LF | 关键词 + 评分 + 决策（只输出 facts） |
| `lib/messages.mjs` | 456 | LF | 34 条事实码的**唯一文案出口** + 渲染辅助 |
| `lib/report.mjs` | 150 | LF | `buildConcurrencyReport` 报告组装（纯函数，零 ctx） |

`lib/index.js` 的 `apply()` 单函数 336 行（含注释，1194–1529），内部实际承担 6 块职责：

| apply 内部块 | 行号 | 行数 | 说明 |
|---|---:|---:|---|
| 投影注册 + 生命周期 | 1199–1250 | 52 | `registerPolicyProjection` 异步注册、`policyPending`、`ctx.effect` 清理 |
| 自动路由注入安装 | 1252–1254 | 3 | `installAutoRouteInjection(ctx)` |
| `tools/post-execute` 提示 | 1256–1465 | 210 | 委派后 snapshot 提示 + 路由标记 content |
| `tools/result` 归因 | 1467–1495 | 29 | 注入被 `modelSelection disabled` 拒绝时告警 |
| 工具注册 | 1497–1501 | 5 | `check_subagent_selection` / `suggest_concurrency` |
| 系统提示注册 | 1503–1527 | 25 | `systemPrompt.section` 引导「并发前先问用户」 |

### 1.2 `lib/index.js` 顶层符号清单（行号区间均含前置文档注释）

| # | 符号 | 类型 | 行号区间 | 行数 | 直接依赖（调用/读取的其它符号） | 被谁调用 |
|---:|---|---|---:|---:|---|---|
| 1 | `name` | const（export） | 21–22 | 2 | — | Cordis 运行时；`test.mjs` / `test-functional.mjs` import |
| 2 | `inject` | const（export） | 24–29 | 6 | — | Cordis 运行时 |
| 3 | `DELEGATION_TOOL_PREFIX` | const | 31–42 | 12 | — | `isDelegationTool` |
| 4 | `warnedOnce` | const（WeakMap） | 44–53 | 10 | — | `warnOnce` |
| 5 | `warnOnce` | function | 55–72 | 18 | `warnedOnce`, `ctx.logger` | `isModelSelectableTool`、`apply`（投影服务缺失告警） |
| 6 | `isDelegationTool` | function | 74–78 | 5 | `DELEGATION_TOOL_PREFIX` | `isModelSelectableTool`、`tools/post-execute`、`tools/result` |
| 7 | `isModelSelectableTool` | function | 80–151 | 72 | `isDelegationTool`, `warnOnce`, `ctx.get('tools')` | `installAutoRouteInjection`、`tools/post-execute` |
| 8 | `PREFLIGHT_SOURCE` | const | 153–154 | 2 | — | `makeSnapshotMessage` |
| 9 | `POLICY_KEY` | const | 156–157 | 2 | — | `registerPolicyProjection` |
| 10 | `POLICY_STATE_VERSION` | const | 158 | 1 | — | `registerPolicyProjection` |
| 11 | `UI_SELECTION_NS` | const | 160–161 | 2 | — | `readUiSelection` |
| 12 | `assertAllowedModelRoutes` | function | 163–201 | 39 | — | `policySchema.parse`、`registerPolicyProjection.apply` |
| 13 | `policySchema` | const | 203–213 | 11 | `assertAllowedModelRoutes` | `registerPolicyProjection` |
| 14 | `parentRouteOf` | function | 215–237 | 23 | `agent.options` / `session.requestHeader` | `resolveChildRoute`、`buildReport`、`allowedRoutesFrom` |
| 15 | `resolveChildRoute` | function | 239–302 | 64 | `parentRouteOf` | `resolveEffectiveRoute`、`buildReport` |
| 16 | `hasExplicitRouteArgs` | function | 304–322 | 19 | — | `resolveEffectiveRoute`、`installAutoRouteInjection`、`tools/post-execute` |
| 17 | `normalizeRoute` | function | 324–341 | 18 | — | `resolveEffectiveRoute` |
| 18 | `resolveEffectiveRoute` | function（export） | 343–446 | 104 | `resolveChildRoute`, `hasExplicitRouteArgs`, `normalizeRoute` | `buildReport`、`installAutoRouteInjection`、`tools/post-execute`；`test.mjs` 3 处 import |
| 19 | `policyHandles` | const（WeakMap） | 448–466 | 19 | — | `readAllowedModels`、`apply` |
| 20 | `policyPending` | const（WeakMap） | 468–480 | 13 | — | `readAllowedModels`、`apply` |
| 21 | `policyDisposed` | const（WeakSet） | 482–490 | 9 | — | `apply` |
| 22 | `registerPolicyProjection` | async function | 492–573 | 82 | `POLICY_KEY`, `POLICY_STATE_VERSION`, `policySchema`, `assertAllowedModelRoutes`, `ctx.get('sessionProjections')` | `apply` |
| 23 | `readAllowedModels` | async function | 575–609 | 35 | `policyHandles`, `policyPending` | `buildReport`、`allowedRoutesOf`、`makeConcurrencyTool.execute` |
| 24 | `teamEnabled` | function | 611–620 | 10 | `ctx.get('agentTeams')` | `buildReport`、`makeConcurrencyTool.execute`、`tools/post-execute` |
| 25 | `readUiSelection` | function | 622–657 | 36 | `UI_SELECTION_NS`, `ctx.get('settings')` | `buildReport`、`installAutoRouteInjection`、`tools/post-execute` |
| 26 | `hasDiscoveryTool` | function | 659–683 | 25 | `ctx.get('tools')` | `buildReport` |
| 27 | `formatRoute` | function | 685–691 | 7 | — | `buildReport`、`tools/post-execute` |
| 28 | `buildReport` | async function | 693–779 | 87 | `teamEnabled`, `resolveChildRoute`, `readAllowedModels`, `allowedRoutesFrom`, `hasDiscoveryTool`, `parentRouteOf`, `formatRoute`, `readUiSelection`, `resolveEffectiveRoute` | `makeCheckTool.execute` |
| 29 | `injectedExecutions` | const（WeakSet） | 781–782 | 2 | — | `installAutoRouteInjection`、`tools/result` |
| 30 | `lastSnapshotBySession` | const（WeakMap） | 784–791 | 8 | — | `tools/post-execute` |
| 31 | `sessionKeyOf` | function | 793–810 | 18 | `agent.session` | `tools/post-execute` |
| 32 | `makeSnapshotMessage` | function | 812–840 | 29 | `PREFLIGHT_SOURCE`, `randomUUID` | `tools/post-execute` |
| 33 | `allowedRoutesFrom` | function | 842–861 | 20 | `parentRouteOf` | `buildReport`、`allowedRoutesOf` |
| 34 | `allowedRoutesOf` | async function | 863–873 | 11 | `allowedRoutesFrom`, `readAllowedModels` | `installAutoRouteInjection`、`tools/post-execute` |
| 35 | `installAutoRouteInjection` | function | 875–960 | 86 | `isModelSelectableTool`, `injectedExecutions`, `hasExplicitRouteArgs`, `readUiSelection`, `allowedRoutesOf`, `resolveEffectiveRoute` | `apply` |
| 36 | `makeCheckTool` | function | 962–1007 | 46 | `buildReport` | `apply`（`ctx.tools.register`） |
| 37 | `makeConcurrencyTool` | function | 1009–1092 | 84 | `scoreTask`, `teamEnabled`, `readAllowedModels`, `buildConcurrencyReport`, `askUserToConfirmConcurrency` | `apply`（`ctx.tools.register`） |
| 38 | `askUserToConfirmConcurrency` | async function | 1094–1192 | 99 | `ctx.get('userQuestions')` | `makeConcurrencyTool.execute` |
| 39 | `apply` | function（export） | 1194–1529 | 336 | 上述全部；`ctx.on` / `ctx.effect` / `ctx.tools.register` / `ctx.get('systemPrompt')` | Cordis 运行时；`test.mjs` / `test-integration.mjs` / `test-functional.mjs` |

> 行号口径：区间从各自**前置文档注释第一行**到函数体最后一行的右花括号；简短的 `/** 一行 */` 也算在内。全文 1–1529 无缝覆盖。

### 1.3 调用依赖图（当前 index.js 内部）

```text
apply
├── registerPolicyProjection ── assertAllowedModelRoutes, policySchema
├── installAutoRouteInjection
│     ├── isModelSelectableTool ── isDelegationTool, warnOnce
│     ├── hasExplicitRouteArgs
│     ├── readUiSelection
│     ├── allowedRoutesOf ── allowedRoutesFrom ── parentRouteOf
│     └── resolveEffectiveRoute ── resolveChildRoute ── parentRouteOf
│                              └── hasExplicitRouteArgs, normalizeRoute
├── tools/post-execute 处理器
│     ├── isDelegationTool, isModelSelectableTool
│     ├── readUiSelection, allowedRoutesOf, hasExplicitRouteArgs
│     ├── resolveEffectiveRoute, formatRoute, teamEnabled
│     ├── makeSnapshotMessage ── PREFLIGHT_SOURCE
│     └── sessionKeyOf, lastSnapshotBySession
├── tools/result 处理器 ── isDelegationTool, injectedExecutions
├── makeCheckTool ── buildReport ── teamEnabled, resolveChildRoute, readAllowedModels,
│                    allowedRoutesFrom, hasDiscoveryTool, parentRouteOf, formatRoute,
│                    readUiSelection, resolveEffectiveRoute
├── makeConcurrencyTool ── scoreTask, teamEnabled, readAllowedModels,
│                          buildConcurrencyReport, askUserToConfirmConcurrency
└── systemPrompt.section
```

结论：当前只有两处「跨层」耦合值得在拆分时特别保留——(a) `resolveEffectiveRoute` 被注入 / 提示 / 自检三处共用（唯一真相源）；(b) `readAllowedModels` 被自检 / 并发工具 / 注入 / 提示四处共用（纯读路径）。

### 1.4 模块级可变状态清单（拆分时最容易踩的坑）

| 状态 | 类型 | 键 / 值 | 唯一 owner（必须同模块） | 消费点 | 不变量 |
|---|---|---|---|---|---|
| `warnedOnce` | `WeakMap<ctx, Set<string>>` | 每 ctx 的已告警 key | `services.mjs`（建议） | `warnOnce` | 同一 ctx 同一 key 只告警一次 |
| `policyHandles` | `WeakMap<ctx, handle>` | 共享投影句柄 | `projection.mjs` | `readAllowedModels` / `apply` | 全进程每 ctx 至多一个 handle；apply 注册、卸载 dispose |
| `policyPending` | `WeakMap<ctx, Promise>` | apply 发起的注册 Promise | `projection.mjs` | `readAllowedModels` / `apply` | 唯一创建点是 apply；读路径只 await、绝不新建 |
| `policyDisposed` | `WeakSet<ctx>` | 已卸载标记 | `projection.mjs` | `apply` | 注册完成时先查该标记，已卸载立刻回收 |
| `injectedExecutions` | `WeakSet<exec>` | 本次 exec 的参数由插件注入 | `inject.mjs` | `installAutoRouteInjection` / `tools/result` | 按 exec 对象隔离，不能用 session 去重 |
| `lastSnapshotBySession` | `WeakMap<session, string>` | 最近一次提示文本 | `notice.mjs` | `tools/post-execute` | 按 session 对象去重；失败委派要删除记录 |
| `regexCache` | `Map<string, RegExp>` | 关键词 → 正则 | `concurrency/keywords.mjs` | `containsWord` | 纯缓存，条目数受词表上限约束 |

**硬约束**：以上三个投影状态（`policyHandles` / `policyPending` / `policyDisposed`）必须留在**同一个模块**里。拆到不同文件后，任何一个 `get`/`set` 用错实例都会让 P1-2 生命周期护栏失效（§15.1 / test.mjs [27] 会红）。

### 1.5 `lib/concurrency.mjs` 顶层符号（S1 拆分对象）

| 符号 | 行号区间 | 行数 | 去向 |
|---|---|---:|---|
| `MAX_CONCURRENCY` | 23–24 | 2 | `concurrency/decide.mjs`（只被 decide 使用） |
| `MIN_DELEGATION_SUBTASKS` | 26–27 | 2 | `concurrency/decide.mjs` |
| `KEYWORDS` | 29–113 | 85 | `concurrency/keywords.mjs` |
| `SCALE_PATTERNS` | 115–119 | 5 | `concurrency/keywords.mjs` |
| `ASCII_WORD` / `regexCache` | 138–139 | 2 | `concurrency/keywords.mjs` |
| `containsWord` | 141–154 | 14 | `concurrency/keywords.mjs` |
| `countHits` | 156–184 | 29 | `concurrency/keywords.mjs` |
| `estimateScale` | 186–204 | 19 | `concurrency/score.mjs` |
| `scoreTask` | 206–258 | 53 | `concurrency/index.mjs`（唯一公开入口，内部保留嵌套 `levelOf`） |
| `decide` | 260–594 | 335 | `concurrency/decide.mjs` |

---

## 2. 目标拆分映射

### 2.1 09 §2.1 的目标结构（原文）

```text
lib/
├── index.js          ≤80 行   name / inject / apply（只做装配）
├── route.mjs         ~250 行  路由解析（纯函数，零 ctx）
├── projection.mjs    ~200 行  投影注册（唯一 owner，处理生命周期）
├── inject.mjs        ~120 行  委派注入 + 提示构造
├── report.mjs        ~200 行  报告渲染（唯一的文案出口）
├── tools.mjs         ~120 行  两个 ToolDefinition
└── concurrency/
    ├── index.mjs     ~60 行   scoreTask（唯一导出）
    ├── keywords.mjs  ~180 行  词表 + containsWord + countHits
    ├── score.mjs     ~60 行   estimateScale + 四维评分
    ├── decide.mjs    ~200 行  决策（只输出结构化事实）
    └── messages.mjs  ~150 行  文案模板（唯一的文案来源）
```

关键约束：`concurrency/` 下除 `index.mjs` 外零 ctx、零 I/O；`decide.mjs` 不生成任何中文文案；`report.mjs` 是唯一文案出口（现状实际是 `messages.mjs`，见 §2.3）。

### 2.2 逐符号映射表

「09 目标」列是按 09 §2.1 字面能落到的文件；「推荐落点」是修正后实际应放的文件（见 §2.3）。

| 现有符号 | 09 目标 | 推荐落点 | 备注 |
|---|---|---|---|
| `name`, `inject`, `apply` | `index.js` | `index.js` | apply 只保留装配调用，见 §2.4 |
| `DELEGATION_TOOL_PREFIX`, `isDelegationTool` | `route.mjs`（无更合适归属） | `route.mjs` | 纯函数、零 ctx；同时被注入/提示两处使用 |
| `parentRouteOf`, `resolveChildRoute` | `route.mjs` | `route.mjs` | 纯路由解析 |
| `hasExplicitRouteArgs`, `normalizeRoute`, `resolveEffectiveRoute` | `route.mjs` | `route.mjs` | `resolveEffectiveRoute` 继续由 `index.js` re-export |
| `formatRoute` | `route.mjs`（隐含） | `route.mjs` | 纯格式化，自检/提示共用 |
| `warnedOnce`, `warnOnce` | `projection.mjs`（猜测） | `services.mjs` | 被投影与注入共用，放 projection 会造成反向耦合 |
| `isModelSelectableTool` | `inject.mjs` | `inject.mjs` | 注入前的运行时探测 |
| `PREFLIGHT_SOURCE`, `makeSnapshotMessage` | `inject.mjs`（提示构造） | `notice.mjs` | 提示属于「委派后」而非「委派前注入」 |
| `POLICY_KEY`, `POLICY_STATE_VERSION`, `policySchema`, `assertAllowedModelRoutes` | `projection.mjs` | `projection.mjs` | 共享投影定义的完整性 |
| `policyHandles`, `policyPending`, `policyDisposed` | `projection.mjs` | `projection.mjs` | 三个状态必须同模块 |
| `registerPolicyProjection` | `projection.mjs` | `projection.mjs` | 唯一注册点 |
| `readAllowedModels` | `projection.mjs` | `projection.mjs` | 纯读路径 |
| `allowedRoutesFrom`, `allowedRoutesOf` | `projection.mjs`（推测） | `projection.mjs` | 授权读取的派生层 |
| `UI_SELECTION_NS`, `teamEnabled`, `readUiSelection`, `hasDiscoveryTool` | `report.mjs` / `tools.mjs`（无处安放） | `services.mjs` | 统一 `ctx.get` 服务读取层，避免重复 |
| `buildReport` | `report.mjs`（报告渲染） | `tools.mjs` | 它读 ctx，不能放纯渲染 `report.mjs`（§14.3 会红） |
| `injectedExecutions` | `inject.mjs` | `inject.mjs` | 与 `installAutoRouteInjection` 同 owner |
| `lastSnapshotBySession`, `sessionKeyOf` | `inject.mjs` | `notice.mjs` | 与 post-execute 去重同 owner |
| `installAutoRouteInjection` | `inject.mjs` | `inject.mjs` | 委派前参数注入 |
| `makeCheckTool`, `makeConcurrencyTool`, `askUserToConfirmConcurrency` | `tools.mjs` | `tools.mjs` | 两个 ToolDefinition + 确认卡 |
| `buildConcurrencyReport`（现 `report.mjs`） | `report.mjs` | `report.mjs`（不动） | 已是纯渲染 |
| `FACT_RULES` 等（现 `messages.mjs`） | `concurrency/messages.mjs` | `messages.mjs`（不动） | 见偏差 4 |
| `scoreTask` | `concurrency/index.mjs` | `concurrency/index.mjs` | 唯一公开入口 |
| `KEYWORDS`, `SCALE_PATTERNS`, `ASCII_WORD`, `regexCache`, `containsWord`, `countHits` | `concurrency/keywords.mjs` | `concurrency/keywords.mjs` | 词表与匹配 |
| `estimateScale` | `concurrency/score.mjs` | `concurrency/score.mjs` | `levelOf` 是 scoreTask 内嵌函数，留在 `index.mjs`，避免改变结构 |
| `decide` + `MAX_CONCURRENCY` + `MIN_DELEGATION_SUBTASKS` | `concurrency/decide.mjs` | `concurrency/decide.mjs` | 只输出 facts |

### 2.3 09 目标与实际不符的 7 处 + 修正理由

1. **`index.js ≤80 行` 不现实，但「只做装配」成立。** 现状 `apply()` 336 行包含 6 块职责（§1.1）。即使全部抽出，保留必要的 import、name/inject、六个安装调用和注释，实测约 **90–110 行**。把注释压缩到极简可到 ≤80，但不建议为行数删注释；建议把验收改为「index.js 无业务函数定义，只有装配调用」，行数 ≤120 即达标。
2. **`inject.mjs ~120 行` 低估了「提示构造」。** `installAutoRouteInjection` 86 行 + `makeSnapshotMessage` 29 行 ≈115 行，恰好是 09 的估计；但 `tools/post-execute` 处理器本体还有 **210 行**（含大量事故注释），加上 `tools/result` 15 行、`sessionKeyOf` 18 行、`lastSnapshotBySession` 8 行。把一个 250+ 行的监听器塞进 120 行模块只会制造新的巨石。**修正：新增 `lib/notice.mjs`（委派后提示 / 路由标记 / 结果归因）**。
3. **`report.mjs ~200 行` 与「唯一文案出口」有歧义。** 现状 `report.mjs` 150 行已是纯渲染；而自检报告 `buildReport` 87 行是**另一份报告**且读 ctx（teamEnabled / readUiSelection / readAllowedModels…）。它不能进 `report.mjs`——`test-integration §14.3` 明文断言 `report.mjs` 无 `ctx.`。**修正：`buildReport` 放 `tools.mjs`（只服务 check 工具）**；`report.mjs` 保持现状。
4. **`concurrency/messages.mjs ~150 行` 与现状 456 行差 3 倍。** 更要命的是方向：`report.mjs → messages.mjs`，而 `concurrency/`（决策层）**绝不能 import 文案**（否则根因 A「决策层生成文案」复活）。把 `messages.mjs` 放进 `concurrency/` 会让「决策层不 import messages」这条纪律失去物理边界。**修正：`lib/messages.mjs` 保持顶层不动**。副作用：test.mjs / test-integration 的 4 条 import 与 §14.3 完全不用改（少 3 个文件的 churn）。
5. **`tools.mjs ~120 行` 放不下 4 个函数（`buildReport` 87 + `makeCheckTool` 46 + `makeConcurrencyTool` 84 + `askUserToConfirmConcurrency` 99 ≈316 行）。** 再拆成 `selfcheck.mjs` / `confirm.mjs` 会让文件数从 13 变 15，且这两个函数只被对应工具调用，内聚性足够。**修正：保留一个 ~330 行的 `tools.mjs`**，并在文件头注释中说明「含工具定义 + 其私有 helper」。
6. **`projection.mjs ~200 行` 低估了 apply 内的注册块。** 把 `apply` 的 1199–1250（52 行）搬成 `installPolicyProjection(ctx)` 正是「唯一 owner」要求的做法，加进去后约 300 行。**修正：接受 ~300 行**；若强行压到 200 行只能把读路径拆走，会破坏「三个 WeakMap 同模块」的硬约束。
7. **`concurrency/score.mjs ~60 行` 偏大。** `levelOf` 是 `scoreTask` 的内嵌箭头函数（232–237），把它提为独立函数属于「改结构」，不是「搬代码」。**修正：`score.mjs` 只放 `estimateScale`（约 20 行），`scoreTask` 连同内嵌 `levelOf` 放 `concurrency/index.mjs`（约 60 行）**；最终两个文件合计仍约 80 行，符合「四维评分」职责。

### 2.4 修正版目标结构（推荐落地形态）

```text
lib/
├── index.js               ~90 行    name / inject / apply（只做装配：6 个 install/register 调用）
├── route.mjs              ~252 行   路由解析与格式化（纯函数，零 ctx、零 I/O）
├── projection.mjs         ~306 行   投影定义 + 注册 + 生命周期 + 白名单读取（唯一 owner）
├── inject.mjs             ~168 行   委派前参数自动注入（isModelSelectableTool + installAutoRouteInjection）
├── notice.mjs             ~291 行   委派后提示 / snapshot / tool-result 归因
├── services.mjs           ~134 行   ctx 服务读取层（warnOnce / teamEnabled / readUiSelection / hasDiscoveryTool / systemPrompt）
├── tools.mjs              ~326 行   两个 ToolDefinition + buildReport + 确认卡
├── report.mjs               150 行   并发报告渲染（现状不动）
├── messages.mjs             456 行   34 条事实码文案唯一出口（现状不动）
└── concurrency/
    ├── index.mjs           ~61 行   scoreTask（唯一导出）
    ├── keywords.mjs       ~127 行   KEYWORDS / SCALE_PATTERNS / containsWord / countHits
    ├── score.mjs           ~22 行   estimateScale
    └── decide.mjs         ~347 行   decide（只输出结构化 facts；含 MAX_CONCURRENCY / MIN_DELEGATION_SUBTASKS）
```

合计 **13 个文件**（09 原方案 11 个；新增 `notice.mjs` / `services.mjs`，`messages.mjs` 保留顶层）。估算总行数 ≈2740，与现状 2729 基本持平（差额来自重复的 import/文件头与行尾规范化）。

### 2.5 模块依赖 DAG（禁止出现反向边）

```text
index.js
 ├── projection.mjs ──> services.mjs, route.mjs
 ├── inject.mjs     ──> route.mjs, projection.mjs, services.mjs
 ├── notice.mjs     ──> route.mjs, services.mjs, projection.mjs, inject.mjs（只取 injectedExecutions）
 ├── tools.mjs      ──> route.mjs, projection.mjs, services.mjs, concurrency/index.mjs, report.mjs
 └── services.mjs   （0 依赖）

report.mjs  ──> messages.mjs
messages.mjs（0 依赖）
concurrency/index.mjs ──> keywords.mjs, score.mjs, decide.mjs
concurrency/decide.mjs（0 依赖，纯函数）
concurrency/keywords.mjs（0 依赖）
concurrency/score.mjs（0 依赖）
```

**禁止边**：`route.mjs` 不得 import 任何带 ctx 的模块；`report.mjs` / `messages.mjs` 不得 import `concurrency/*`；`projection.mjs` 不得 import `tools.mjs` / `notice.mjs`（否则 apply 装配会成环）。

### 2.6 最终文件 → 符号归属清单（逐符号覆盖检查）

| 最终文件 | 承接符号（全部来自现有代码） |
|---|---|
| `index.js` | `name`, `inject`, `apply`（仅装配调用） |
| `route.mjs` | `DELEGATION_TOOL_PREFIX`, `isDelegationTool`, `parentRouteOf`, `resolveChildRoute`, `hasExplicitRouteArgs`, `normalizeRoute`, `resolveEffectiveRoute`, `formatRoute` |
| `projection.mjs` | `POLICY_KEY`, `POLICY_STATE_VERSION`, `policySchema`, `assertAllowedModelRoutes`, `policyHandles`, `policyPending`, `policyDisposed`, `registerPolicyProjection`, `readAllowedModels`, `allowedRoutesFrom`, `allowedRoutesOf`, `installPolicyProjection`（由 apply 1199–1250 抽出） |
| `inject.mjs` | `isModelSelectableTool`, `injectedExecutions`, `installAutoRouteInjection` |
| `notice.mjs` | `PREFLIGHT_SOURCE`, `lastSnapshotBySession`, `sessionKeyOf`, `makeSnapshotMessage`, `installPostExecuteNotice`（原 1256–1465）, `installResultDiagnostics`（原 1467–1495） |
| `services.mjs` | `warnedOnce`, `warnOnce`, `UI_SELECTION_NS`, `teamEnabled`, `readUiSelection`, `hasDiscoveryTool`, `installConcurrencyPrompt`（原 1503–1527） |
| `tools.mjs` | `buildReport`, `makeCheckTool`, `makeConcurrencyTool`, `askUserToConfirmConcurrency`, `registerTools`（新包装） |
| `report.mjs` | `buildConcurrencyReport`, `dimensionLine`（现状） |
| `messages.mjs` | `FACT_RULES`, `visible`, `renderFacts`, `noteOf`, 各 label / `modeLine` / `rangeLines` / `splitHintOf` / `executionTips`（现状） |
| `concurrency/index.mjs` | `scoreTask`（含内嵌 `levelOf`） |
| `concurrency/keywords.mjs` | `KEYWORDS`, `SCALE_PATTERNS`, `ASCII_WORD`, `regexCache`, `containsWord`, `countHits` |
| `concurrency/score.mjs` | `estimateScale` |
| `concurrency/decide.mjs` | `MAX_CONCURRENCY`, `MIN_DELEGATION_SUBTASKS`, `decide` |

---

## 3. 迁移顺序

### 3.0 前置条件：基线冻结（S0，不动任何 lib 代码）

**为什么必须先做**：当前工作树不是绿基线（实测 325/2、127/2，失败均与 `FACT_RULES 34 条` 有关，task-14/15 正在改 `concurrency.mjs` / `messages.mjs`、task-16 尚未适配）。在这些改动落定前做拆分，失败无法归因。

1. 等 task-14 / task-15 / task-16 全部完成，确认：
   - `node test/test.mjs` 0 失败（记录通过数 N1）
   - `node test/test-integration.mjs` 0 失败（记录 N2）
   - `node test/test-functional.mjs` 0 失败（记录 N3）
   - `node test/test-mutation.mjs` 6/6、exit 0
2. 建立基线快照目录 `docs/split-baseline/`（**不放进 lib，不影响任何文件集合断言**）：
   - 复制 `lib/index.js`、`lib/concurrency.mjs`、`lib/messages.mjs`、`lib/report.mjs`
   - `md5sum` 四个文件写入 `docs/split-baseline/MD5SUMS`
3. 写一次性验证脚本 `scripts/split-golden.mjs`（不入 `lib/`、不发布），做两件事：
   - **行为 golden**：调用当前实现，把下列输出序列化为稳定 JSON（键排序、NaN→null）写入 `docs/split-baseline/golden.json`：
     a. 24 条冻结语料 × `scoreTask` 完整 verdict（10 个字段 + facts 数组，逐值）
     b. 24 条语料 × team ∈ {undefined,false,true} 的 `buildConcurrencyReport` 文本（72 份）
     c. `resolveEffectiveRoute` 固定矩阵（父 options / requestHeader 覆盖 / 显式 provider+model / 只 provider / 只 effort / uiSelection 命中白名单 / 不在白名单且白名单空 / 不在白名单且非空 / allowedRoutes undefined / autoInjected=true / effort 清除，约 12 组）
     d. `check_subagent_selection` 在 6 个 fixture ctx（team 三态 × policy 有无 × discovery 两态）下的完整报告文本（用 fake ctx 捕获 `ctx.tools.register` 的 def 后直接 execute）
   - **函数级源码哈希**：对 §1.2 表中除 `apply` 外的 38 个顶层符号，从基线副本抽取源码块（见 §3.2），计算 SHA-256 存 `docs/split-baseline/functions.json`。
4. 记录 `node --version`（engines >=24.9.0）、文件行尾（index.js CRLF；concurrency/messages/report LF）。

### 3.1 分步迁移（S1–S6）

> 每一步结束时都必须：三个测试套件 0 失败 + `node scripts/split-golden.mjs --check` 通过（行为 JSON 与基线逐字相等、未变文件 md5 不变、已搬函数源码哈希相等）。标了「跑 mutation」的步骤额外跑 `node test/test-mutation.mjs`。

#### S1：拆 `lib/concurrency.mjs` → `lib/concurrency/{keywords,score,decide,index}.mjs`

- **搬什么**：按 §1.5 表格整块搬。`KEYWORDS`/`SCALE_PATTERNS`/`ASCII_WORD`/`regexCache`/`containsWord`/`countHits` → `keywords.mjs`；`estimateScale` → `score.mjs`；`MAX_CONCURRENCY`/`MIN_DELEGATION_SUBTASKS`/`decide` → `decide.mjs`；`scoreTask`（含内嵌 `levelOf`）→ `index.mjs`，并从 `./keywords.mjs`、`./score.mjs`、`./decide.mjs` import。
- **删除**：`lib/concurrency.mjs`（不保留 shim，避免文件集合出现额外文件；test.mjs 同一步改 import）。
- **测试改动**：test.mjs:7 → `'./lib/concurrency/index.mjs'`；test-integration:1103 → `loadModule('lib/concurrency/index.mjs')`；test-integration §11 的 `concurrency.mjs 纯函数` 检查改为对 `concurrency/` 下 4 个文件循环；test-integration §14.2 的 `codeOf('concurrency.mjs')` 与 §15.3–§15.6 的 `concurrencySrc` 改读 `lib/concurrency/decide.mjs`；test-mutation 的 M1/M2/M4/M6 `file` → `lib/concurrency/decide.mjs`。
- **跑**：`node test/test.mjs`、`node test/test-integration.mjs`、`node test/test-functional.mjs`、`node scripts/split-golden.mjs --check`、**`node test/test-mutation.mjs`**（变异目标全变，必须此时跑）。
- **验收**：`scoreTask` 24 条语料 verdict 与 golden 逐值相等；`decide.mjs` 中 `MAX_CONCURRENCY -` 仍只出现 1 次。

#### S2：从 index.js 抽 `route.mjs` + `services.mjs`

- **搬什么**：
  - `route.mjs`：`DELEGATION_TOOL_PREFIX`(31–42), `isDelegationTool`(74–78), `parentRouteOf`(215–237), `resolveChildRoute`(239–302), `hasExplicitRouteArgs`(304–322), `normalizeRoute`(324–341), `resolveEffectiveRoute`(343–446), `formatRoute`(685–691)。
  - `services.mjs`：`warnedOnce`(44–53), `warnOnce`(55–72), `UI_SELECTION_NS`(160–161), `teamEnabled`(611–620), `readUiSelection`(622–657), `hasDiscoveryTool`(659–683)。
- **index.js 改动**：删除上述块，新增 import；`export { resolveEffectiveRoute } from './route.mjs'`（保持 export 面与 test.mjs:6/675/690 不变）。
- **测试改动**：无 import 变化；test-integration §14.1 期望文件集合在本步更新为当时集合（见 §4.2 的「每步更新」策略）。
- **跑**：三个套件 + golden。**不跑 mutation**（本步未动变异目标文本；S1 已改 target，M5 仍在 index 未动可暂不跑，最终 S6 必跑）。

#### S3：从 index.js 抽 `projection.mjs`

- **搬什么**：`POLICY_KEY`(156–157), `POLICY_STATE_VERSION`(158), `assertAllowedModelRoutes`(163–201), `policySchema`(203–213), `policyHandles`(448–466), `policyPending`(468–480), `policyDisposed`(482–490), `registerPolicyProjection`(492–573), `readAllowedModels`(575–609), `allowedRoutesFrom`(842–861), `allowedRoutesOf`(863–873)；并把 `apply` 的 1199–1250 整块包成 `export function installPolicyProjection(ctx)`（只加函数壳与缩进归一，不改任何语句；内部仍同步发起注册并记录 `policyPending`）。
- **index.js 改动**：apply 开头改为调用 `installPolicyProjection(ctx)`（原块是同步 try 包裹异步注册，注意保持「先 `policyDisposed.delete(ctx)`、再同步 set `policyPending`」的时序；`installPolicyProjection` 内部保持原样同步返回）。若担心 await 改变 apply 同步性，可让 `installPolicyProjection(ctx)` 返回 void（内部照旧 `void pending.finally(...)`），apply 不 await——**必须与现状行为一致**。
- **测试改动**：test-integration §15.1/§15.2 的目标源码从 `lib/index.js` 改为 `lib/projection.mjs`（`registerPolicyProjection` 仍恰好 2 处：定义 + install 内调用）；test-mutation M5 的 `file` → `lib/projection.mjs`。
- **跑**：三个套件 + golden + **mutation**（M5 目标已换文件）。

#### S4：从 index.js 抽 `inject.mjs` + `notice.mjs`

- **搬什么**：
  - `inject.mjs`：`isModelSelectableTool`(80–151), `injectedExecutions`(781–782), `installAutoRouteInjection`(875–960)。建议 export `wasAutoInjected(exec)` / `markAutoInjected(exec)` 两个小函数而不是直接 export WeakSet（防止被整体替换）。
  - `notice.mjs`：`PREFLIGHT_SOURCE`(153–154), `lastSnapshotBySession`(784–791), `sessionKeyOf`(793–810), `makeSnapshotMessage`(812–840)，以及 apply 的 `ctx.on('tools/post-execute', ...)`(1256–1465) 整块 → `installPostExecuteNotice(ctx)`、`ctx.on('tools/result', ...)`(1467–1495) → `installResultDiagnostics(ctx)`。
- **index.js 改动**：调用 `installAutoRouteInjection(ctx)`、`installPostExecuteNotice(ctx)`、`installResultDiagnostics(ctx)`；保持监听器注册顺序（注入 → post-execute → tools/result）。
- **测试改动**：无 import 变化（test.mjs 与 test-integration 都是经 apply 走真实事件）。§13（同 session 三路并发）与 test.mjs [11][12][13][16][17] 是主要行为护栏。
- **跑**：三个套件 + golden。

#### S5：从 index.js 抽 `tools.mjs`

- **搬什么**：`buildReport`(693–779), `makeCheckTool`(962–1007), `makeConcurrencyTool`(1009–1092), `askUserToConfirmConcurrency`(1094–1192)；新增 `export function registerTools(ctx)` 内部按现状顺序注册两个工具并返回。
- **index.js 改动**：`ctx.tools.register(makeCheckTool(ctx))` 两行 → `registerTools(ctx)`。
- **测试改动**：test-integration §14.4 的「index.js 改为从 report.mjs 取渲染」改为 `tools.mjs` 含 `from './report.mjs'`；其余经 apply 的行为断言不变。
- **跑**：三个套件 + golden + **mutation**（确认 M1/M2/M4/M6 仍能定位 `concurrency/decide.mjs`）。

#### S6：收尾（index 装配化 + 全部测试/文档）

- **搬什么**：`apply` 的 `systemPrompt` 注册块(1503–1527) → `services.mjs` 的 `installConcurrencyPrompt(ctx)`；index.js 最终只剩 `name` / `inject` / `apply` 六个调用。
- **清理**：删除 index.js 中已无用的 import 与注释；确认 index.js 无任何业务函数（除 apply）。行数目标 ≤120（能到 ~90）。
- **文档**：README 三处结构引用（§4「决策与文案分离」的 `lib/concurrency.mjs` → `lib/concurrency/decide.mjs`；测试章节「文件数精确断言 = 4」→ 13；按需补结构树）。`docs/FACTS-CONTRACT.md` 不需要改（messages/report 路径未变）。
- **测试改动**：见 §4.3 全套硬断言更新 + §4.4 mutation 递归化 + README 断言若引用文字则同步。
- **跑**：三个套件 + golden + **mutation 6/6** + 手工 `node -e "import('./lib/index.js').then(m=>console.log(Object.keys(m)))"` 检查 export 面。
- **验收**：`lib/index.js` 行数、13 文件集合、md5 清单归档、README 与代码一致。

### 3.2 「只搬代码不改逻辑」的三重证明（建议实现）

1. **函数级源码哈希（保真主证据）**
   - `scripts/split-golden.mjs` 内置花括号配平提取器（跳过注释/字符串），从基线副本按函数名抽取源码块；从新文件按同名抽取。
   - 归一化规则（只允许这四种差异）：① CRLF → LF；② 去掉声明前的 `export ` / `async ` 修饰顺序差异（仅比较函数体时）；③ 每行首尾空白归一；④ 整体缩进差 2 空格时按最小缩进回正。
   - 归一化后 SHA-256 必须逐一相等。**允许例外**：`apply` 本身（必然被删行/加调用）；`installPolicyProjection` / `installPostExecuteNotice` / `installResultDiagnostics` / `installConcurrencyPrompt` 四个「从 apply 切出来的壳」用**块级哈希**：基线 apply 中对应行块归一化后 vs 新函数体（去掉函数签名与包裹缩进）归一化后相等，且脚本显式列出「只允许增加一层函数壳、不允许改语句」。
2. **行为 golden（等价证据）**
   - 基线 `golden.json` 与每步 `--check` 输出 `JSON.stringify` 逐字节比较；差异必须是**空**。覆盖 scoreTask（24×全字段）、buildConcurrencyReport（72 份文本）、resolveEffectiveRoute（12 组）、check 报告（6 份）。
3. **未变文件 md5（防顺手改）**
   - `messages.mjs`、`report.mjs` 全程 md5 必须与 S0 完全相同（除非该步明确要动，本方案不动它们）。
   - `lib/index.js` 每步的 diff 只允许「删除已搬块 + 增加 import / 调用」；用脚本正则检查 index 中不再出现被搬函数名（如 `function warnOnce`）。
4. **人工 diff 复核**：每步产出一份 diff（无 git，直接对 `docs/split-baseline/` 副本做逐文件 diff）；lead 复核「无逻辑改动」后再进入下一步。禁止事项：改判断条件、改常量、改文案、改异步时序、把 `?.` 改成 `.`、合并/拆分语句。

### 3.3 每步门禁汇总

| 步骤 | 涉及文件（新增/删除） | index.js 约行数 | 必跑测试 | mutation |
|---|---|---:|---|---|
| S0 | 无 | 1529 | 3 套件全绿 + 记录基线 | 6/6 |
| S1 | 删 `concurrency.mjs`；增 `concurrency/{index,keywords,score,decide}.mjs` | 1529 | 3 套件 + golden | **跑** |
| S2 | 增 `route.mjs` / `services.mjs` | ~1186 | 3 套件 + golden | 不跑 |
| S3 | 增 `projection.mjs` | ~897 | 3 套件 + golden | **跑**（M5） |
| S4 | 增 `inject.mjs` / `notice.mjs` | ~464 | 3 套件 + golden | 不跑 |
| S5 | 增 `tools.mjs` | ~154 | 3 套件 + golden | **跑** |
| S6 | `services.mjs` 增 `installConcurrencyPrompt`；index 定稿 | ~90–120 | 3 套件 + golden + mutation | **6/6** |

> 每步「3 套件」= `node test/test.mjs && node test/test-integration.mjs && node test/test-functional.mjs`，必须 **0 失败**且通过数与 S0 记录一致（允许因测试文件自身的临时更新而增加断言数，必须记录原因）。

---

## 4. 测试影响

### 4.1 当前对 `lib/` 的 import 面（逐条）

| 测试文件 | 位置 | import 内容 | 拆分后是否变化 |
|---|---|---|---|
| `test.mjs` | 6 | `{ apply, name, resolveEffectiveRoute } from './lib/index.js'` | **不变**（index 继续导出这三个；`resolveEffectiveRoute` 用 re-export 保住） |
| `test.mjs` | 7 | `{ scoreTask } from './lib/concurrency.mjs'` | **改为** `'./lib/concurrency/index.mjs'` |
| `test.mjs` | 8–11 | `FACT_RULES, renderFacts, efficiencyLabel, writeRiskLabel, tierLabel, confidenceLabel, labelOf, rangeLines, splitHintOf, executionTips` from `'./lib/messages.mjs'` | **不变**（messages 保持顶层） |
| `test.mjs` | 12 | `{ buildConcurrencyReport } from './lib/report.mjs'` | **不变** |
| `test.mjs` | 675, 690 | `await import('./lib/index.js')` 取 `resolveEffectiveRoute` | **不变**（re-export） |
| `test-integration.mjs` | 174 | `PREFLIGHT_INDEX = .../lib/index.js` | **不变** |
| `test-integration.mjs` | 445, 942 | `await import(pathToFileURL(PREFLIGHT_INDEX))` 取 `apply` | **不变** |
| `test-integration.mjs` | 1103–1105 | `loadModule('lib/concurrency.mjs' / 'lib/messages.mjs' / 'lib/index.js')` | **第一条改为** `'lib/concurrency/index.mjs'`；后两条不变 |
| `test-integration.mjs` | 1573–1574 | 源码读取 `lib/index.js` / `lib/concurrency.mjs`（§15） | **改**（见 §4.3） |
| `test-functional.mjs` | 30–31 | `PLUGIN_ENTRY = lib/index.js` → `{ apply, name }` | **不变** |
| `test-mutation.mjs` | 45–46 | `COPY_FILES` / `COPY_DIRS = ['lib','docs']`（lib 整个目录递归复制） | **不变**（已递归） |
| `test-mutation.mjs` | 54–63 | `WATCHED` 4 个 lib 文件硬编码 | **必须改为递归枚举 lib/**（见 §4.4） |
| `test-mutation.mjs` | 73–161 | 6 个变异的目标 `file` 字段 | M1/M2/M4/M6 → `lib/concurrency/decide.mjs`；M3 不变；M5 → `lib/projection.mjs` |
| `test-mutation.mjs` | 220–228 | `fingerprintLib` 用 `fs.readdirSync(libDir)` 当文件读 | **必须递归化**，否则 `concurrency/` 子目录会 EISDIR 崩溃 |

### 4.2 test-integration 的两处「文件集合精确 = 4」硬断言（必须给更新方案）

**（A）§11 第 856 行**（当前）：
```js
const libFiles = fs.readdirSync(libDir)
  .filter((f) => f.endsWith('.js') || f.endsWith('.mjs'))
  .map((f) => path.join(libDir, f))
check(`lib/ 下有 ${libFiles.length} 个源文件被扫描`, () => assert.equal(libFiles.length, 4))
```
→ 改为**递归枚举 + 共享清单常量**：
```js
// test-integration.mjs 顶部（§11 之前）定义一次，§11 与 §14.1 共用
const LIB_SOURCES = [
  'index.js',
  'route.mjs',
  'projection.mjs',
  'inject.mjs',
  'notice.mjs',
  'services.mjs',
  'tools.mjs',
  'report.mjs',
  'messages.mjs',
  'concurrency/index.mjs',
  'concurrency/keywords.mjs',
  'concurrency/score.mjs',
  'concurrency/decide.mjs',
]
const listLibSources = (dir) => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return listLibSources(full)
    return /\.(mjs|js)$/.test(entry.name) ? [full] : []
  })
const libFiles = listLibSources(libDir)
check(`lib/ 下有 ${libFiles.length} 个源文件被扫描`, () => assert.equal(libFiles.length, LIB_SOURCES.length))
```
同时把 §11 的 `concurrency.mjs 是纯函数模块` 检查改为循环：
```js
for (const relative of ['concurrency/index.mjs', 'concurrency/keywords.mjs',
  'concurrency/score.mjs', 'concurrency/decide.mjs']) {
  check(`${relative} 是纯函数模块（不访问 ctx）`, () => {
    assert.doesNotMatch(codeOf(relative), /\bctx\./, `${relative} 不应访问 ctx`)
  })
}
```

**（B）§14.1 第 1054–1058 行**（当前）：
```js
check('lib/ 源文件集合精确等于 4 个（新文件漏建 / 旧文件没删干净都会红）', () => {
  const files = fs.readdirSync(LIB_DIR)
    .filter((f) => f.endsWith('.js') || f.endsWith('.mjs'))
    .sort()
  assert.deepEqual(files, ['concurrency.mjs', 'index.js', 'messages.mjs', 'report.mjs'])
})
```
→ 改为：
```js
check('lib/ 源文件集合精确等于 13 个（新文件漏建 / 旧文件没删干净都会红）', () => {
  const files = listLibSources(LIB_DIR)
    .map((file) => path.relative(LIB_DIR, file).split(path.sep).join('/'))
    .sort()
  assert.deepEqual(files, [...LIB_SOURCES].sort())
})
```
> 若希望「新增模块必须同步登记」也可反向断言：`LIB_SOURCES` 每一项都能在磁盘上找到（`assert.ok(fs.existsSync(...))`），否则 deepEqual 已能发现漏建/多建。

**迁移过程中的临时策略**：§11/§14.1 都读取同一个 `LIB_SOURCES` 常量；**每完成一步就把该常量更新为当步的文件集合**（S1 后 7 个、S2 后 9 个、S3 后 10 个、S4 后 12 个、S5/S6 后 13 个），保证每步测试可全绿，避免「一次性改完才绿」。这只改测试文件，不改实现。

### 4.3 test-integration 其它必须同步的源码断言

| 位置 | 现状 | 拆分后 |
|---|---|---|
| §14.2 1064–1071 | `codeOf('concurrency.mjs')` 检查 `parallelReasonPattern` / `staleWarningPattern` / `.splice(` | 改为 `codeOf('concurrency/decide.mjs')`（这些逻辑已随 decide 搬走） |
| §14.3 1076–1082 | 对 `['messages.mjs','report.mjs']` 断言纯渲染 | **不变**（两个文件不动） |
| §14.4 1086–1090 | `index.js` 无 `function buildConcurrencyReport`；`index.js` 含 `from './report.mjs'` | 第一条不变；第二条改为 `tools.mjs` 含 `from './report.mjs'`（报告消费点在 tools） |
| §14 1096–1115 | `loadModule('lib/concurrency.mjs')` | 改 `loadModule('lib/concurrency/index.mjs')` |
| §15.1 1573/1584 | `indexSrc` 中 `registerPolicyProjection` 恰好 2 处 | 改读 `projection.mjs`；仍断言 2 处（定义 + install 内调用） |
| §15.2 1587 | `indexSrc` 不含 `const created = registerPolicyProjection` | 改读 `projection.mjs` |
| §15.3–§15.6 1574/1593–1607 | `concurrencySrc` = `lib/concurrency.mjs` | 改读 `lib/concurrency/decide.mjs`（`MAX_CONCURRENCY -` / `deepCap` 均在 decide） |
| §13 942 | 顶层 `await import(PREFLIGHT_INDEX)` 取 apply（已知 TEST13 崩溃点） | 与 task-16 的 TEST13 修复合并：改用 `loadModule` 或 try/catch，确保 lib 被拆坏时 §14/§15 仍能报红而不是整个文件崩掉 |

### 4.4 test-mutation.mjs 更新方案

1. **`WATCHED`（54–63）**：改为 `['test.mjs','test-integration.mjs','test-functional.mjs']` + 递归枚举 `lib/` 下全部源文件（保持「插件目录零污染」校验覆盖新文件）。
2. **`fingerprintLib`（220–228）**：改为递归 `listFilesRecursive(path.join(dir,'lib'))`，键用相对路径（含 `concurrency/`），对内容做 sha256。
3. **变异目标（73–161）**：
   - M1（single 降级）、M2（efficiency low 不改 mode）、M4（`const max = concurrency`）、M6（`deepCap`）→ `lib/concurrency/decide.mjs`（find 串逐字不变，搬代码不改字）。
   - M3（onlyFor 恒真）→ `lib/messages.mjs`（不变）。
   - M5（懒注册复活）→ `lib/projection.mjs`；find 串 `'      if (handle === undefined) return undefined'` 在 `readAllowedModels` 中原样存在（缩进不变）。
4. **基线 fail-closed**：S0 的 mutation 6/6 是进入拆分的硬前提；每步涉及变异目标后重跑，若「变异未生效」说明 find 串因搬运被改字——必须停下修脚本而不是跳过。

### 4.5 test-functional / test.mjs 行为面

- **test-functional.mjs 不需要改**：只 import `lib/index.js` 的 `apply` / `name`，全部通过真实 Cordis 形状 ctx 与事件链验证（F1–F15）。它是 S4（post-execute 抽出）与 S5（tools 抽出）之后最好的端到端回归证据。
- **test.mjs 不需要改主体**：`apply` / 事件监听器 / `resolveEffectiveRoute` / `scoreTask` / messages 导出全部保持路径或经 index re-export。唯一硬改是 §4.1 的 `concurrency.mjs` → `concurrency/index.mjs`。
- **test-mutation.mjs 的 M3 / 其余文案冻结断言** 不受 messages 不动的影响。

### 4.6 README / docs 更新点

| 文件 | 位置 | 现状 | 拆分后 |
|---|---|---|---|
| `README.md` | 194 | 决策层 `lib/concurrency.mjs` | `lib/concurrency/decide.mjs` |
| `README.md` | 196 | 渲染层 `lib/messages.mjs` + `lib/report.mjs` | 保持（不变） |
| `README.md` | 346 | 「文件数精确断言 = 4」 | 「= 13」 |
| `README.md` | 结构说明章节（若有） | 未列目录树 | 建议补 §2.4 的树（可选，但推荐让读者知道分层） |
| `docs/FACTS-CONTRACT.md` | 180/200/213 | 引用 `lib/messages.mjs` / `lib/report.mjs` | **不变**（本方案不动这两个文件） |
| `docs/STAGE3-CONTRACT.md` | 历史契约 | 历史记录 | **不改**（历史文档不改写） |


---

## 5. 风险清单

| # | 风险 | 等级 | 触发条件 | 规避/验证 |
|---:|---|---|---|---|
| 1 | **循环依赖**：`tools.mjs → report.mjs` 与 `report.mjs → messages.mjs` 单向；若有人把 `buildConcurrencyReport` 改到 `tools` 或让 `report` import `concurrency`，即形成环 | 高 | 模块边界放错/后续重构 | 按 §2.5 DAG；§14.3 已禁止 report/messages import `./concurrency`；S6 用 `node --input-type=module -e "import('./lib/index.js')"` 加启动自检 |
| 2 | **模块级状态被复制/拆分**：`policyHandles` / `policyPending` / `policyDisposed` 若不在同一模块，P1-2 生命周期断裂；`injectedExecutions` 若被 re-export 后替换，§13 多路并发串扰 | 高 | 拆 projection 时把 WeakMap 分家；或 notice 直接持有另一份 WeakSet | 三个投影状态强制同模块（§1.4）；`injectedExecutions` 只通过 accessor 函数暴露；test.mjs [27]、test-integration §9/§13/§15 护栏 |
| 3 | **apply 装配顺序变化**：投影先于工具/监听器、post-execute 先于 tools/result、tools.register 在监听器安装之后，均影响首批调用 | 高 | S3/S4/S5 抽函数时把调用顺序改了 | S3–S5 的 apply diff 只允许「原位替换成调用」；顺序固定为：`policyDisposed.delete → installPolicyProjection → installAutoRouteInjection → installPostExecuteNotice → installResultDiagnostics → registerTools → installConcurrencyPrompt` |
| 4 | **export 面变化**：`package.json` 的 `main/exports` 只指向 `lib/index.js`；`name/inject/apply/resolveEffectiveRoute` 是现有 import 面 | 中 | index 只导出 apply 的新写法，丢掉 `resolveEffectiveRoute` re-export | S6 用 `Object.keys(import('./lib/index.js'))` 断言至少含 `name,inject,apply,resolveEffectiveRoute`；test.mjs 三处 import 为外部契约 |
| 5 | **CRLF/LF 混排**：`lib/index.js` 与 test/README 是 CRLF，`concurrency/messages/report` 是 LF。新 `.mjs` 若继承 CRLF，会让 test-mutation 的多行 find 串（`\n`）失效、diff 噪音巨大 | 中 | 直接复制 index 片段生成新 `.mjs` | 新文件统一 **LF、UTF-8 无 BOM**；index.js 保留 CRLF（只改内容不整体转行尾）；`split-golden` 哈希前统一 CRLF→LF；S1 起用 `file`/`grep -c $'\r'` 检查新文件 |
| 6 | **测试硬断言先红**：任何新增文件都会让 §11 的 `length===4` 与 §14.1 的 deepEqual 立刻失败 | 高 | 第一步 S1 就会红 | 按 §4.2「每步更新 LIB_SOURCES 常量」；S1 前先把两处断言改成递归 + 常量（可在 S0 做，允许测试先行） |
| 7 | **test-mutation 假红/崩溃**：`fingerprintLib` 非递归遇子目录 EISDIR；`WATCHED` 漏新文件导致污染检查失真；变异目标路径未更新会「变异未生效」 | 高 | S1 之后首次跑 mutation | 按 §4.4 全部改完后先跑一次未变异基线（6/6），再继续 |
| 8 | **§13 顶层 import 崩溃**：`test-integration` 在 lib/index.js 加载失败时整个文件崩，§14/§15 报不出来（已知 TEST13，task-16 在修） | 中 | 拆分中某步 index import 写错 | 拆分前确认 task-16 的 TEST13 修复已落盘；否则 S1 前先单独修 §13 的 import 方式（与 task-16 合并，不重复） |
| 9 | **副本同步遗漏**：插件本体与 `02-team-preflight` 副本分别存在；只改本体会让 review 包与运行插件不一致 | 中 | S6 完成后忘记同步 | 按既有流程 `cp -r` 同步并做 `md5sum` 对比；README 安装说明同步 |
| 10 | **无 git 仓库**：目录没有 .git，无法依赖 git diff/revert | 中 | 迁移出错 | S0 的 `docs/split-baseline/` 四文件副本 + `MD5SUMS` 是唯一回滚源；每步 diff 均对副本执行；建议迁移前额外整目录备份 `*.bak-split-<timestamp>` |
| 11 | **行为 golden 覆盖盲区**：`buildReport`（自检）、post-execute 提示不是纯函数，golden 覆盖有限 | 中 | 只靠 score/report 的 golden | 用 6 个 fixture check 报告 + test.mjs 现有 [11]–[18] 行为断言 + test-functional F1–F15 作为补充；S4 后重点复跑 test-functional |
| 12 | **文件行数目标被误解为验收硬指标**：09 的 ≤80/120 是估算，不是契约 | 低 | 为凑行数删注释/合并模块 | 验收改为「index 无业务函数 + 文件集合正确 + 测试/golden 全绿」；行数只做参考记录 |

---

## 6. 工作量估算

### 6.1 每步代码行数（不含自动生成的 golden 数据）

| 步骤 | 新增行（约） | 删除行（约） | 净变化 | index.js 约行数 | 说明 |
|---|---:|---:|---:|---:|---|
| S0 | +200（脚本） | 0 | +200（非 lib） | 1529 | 基线副本 + `scripts/split-golden.mjs` |
| S1 | +557 | −594 | −37 | 1529 | keywords 127 / score 22 / index 61 / decide 347 |
| S2 | +361 | −353 | +8 | ~1186 | route 252 / services 109 |
| S3 | +306 | −294 | +12 | ~897 | projection 306（含 apply 52 行块） |
| S4 | +459 | −441 | +18 | ~464 | inject 168 / notice 291 |
| S5 | +326 | −316 | +10 | ~154 | tools 326 |
| S6 | +25 | −25 | 0 | ~90–120 | systemPrompt 移入 services；index 定稿 |
| **合计** | **≈2234** | **≈2023** | **≈+211** | — | 其中 lib 源 ≈2034 新增 / ≈2023 删除（净 +11，差额为文件头/import 重复） |

### 6.2 测试/文档改动估算

| 文件 | 预计改动 |
|---|---|
| `test-integration.mjs` | +60 / −25 行（§11 递归扫描、§14.1 清单常量、§14.2/14.4 路径、§15.1–15.6、注释） |
| `test.mjs` | +1 / −1 行（仅 concurrency import） |
| `test-mutation.mjs` | +25 / −10 行（递归指纹 + WATCHED + 4 个 file 字段） |
| `test-functional.mjs` | 0 |
| `README.md` | +15 / −3 行（两处路径、一处计数、可选结构树） |
| `docs/SPLIT-PLAN.md`（本文） | 本文件 |

### 6.3 建议排期（相对顺序不可乱）

S0（0.5 天）→ S1（1 天）→ S2（0.5 天）→ S3（1 天）→ S4（1 天）→ S5（0.5 天）→ S6（0.5 天）≈ **5 个工作日**（含每步验证与 diff 复核；不含等待 task-14/15/16 的时间）。

---

## 7. 验收清单（Definition of Done，供实施后复核）

- [ ] `lib/` 恰好 13 个源文件，与 §2.4/§4.2 的 `LIB_SOURCES` 逐项相等（含子目录）。
- [ ] `lib/index.js` 只含 `name` / `inject` / `apply`，apply 只有 6 个装配调用；无任何业务函数定义。
- [ ] `node test/test.mjs` / `node test/test-integration.mjs` / `node test/test-functional.mjs` 全部 0 失败，通过数不低于 S0。
- [ ] `node test/test-mutation.mjs` 6/6 全抓、exit 0。
- [ ] `node scripts/split-golden.mjs --check`：行为 golden 逐字节相等；未变文件 md5 与 S0 相同；§1.2 的 39 个符号全部核对——38 个整块哈希相等，`apply` 与 4 个从 apply 切出的壳按块级哈希相等。
- [ ] `lib/index.js` 导出面包含 `name`、`inject`、`apply`、`resolveEffectiveRoute`（向后兼容 `test.mjs`）。
- [ ] README 的 `lib/concurrency.mjs` 与「文件数 = 4」两处引用已更新；`docs/FACTS-CONTRACT.md` 路径引用不变。
- [ ] `02-team-preflight` 副本已同步，md5 与本体一致；`docs/split-baseline/` 保留作为回滚源。

---

## 附录 A：golden 捕获脚本的固定输入清单

- **24 条冻结语料**：直接复制 `test-integration.mjs` §14 的 `CORPUS`（1124–1149），顺序不得改变。
- **team 三态**：`undefined`（服务缺失）、`false`、`true`。
- **policy 状态**：`undefined`（未记录）、`[]`（空）、1 条、3 条（报告渲染用；golden 至少覆盖 undefined 与 3 条，确保「本会话可选路由」块不漂移）。
- **resolveEffectiveRoute 矩阵**（12 组）：
  1. 父 options 无 header
  2. 父 options + requestHeader 覆盖
  3. 显式 provider+model
  4. 显式 provider 单字段
  5. 显式 reasoning_effort 单字段
  6. uiSelection + 白名单包含
  7. uiSelection + 白名单为空数组
  8. uiSelection + 白名单不含
  9. allowedRoutes undefined
  10. autoInjected=true
  11. 显式重述父路由（effort 清除）
  12. 无任何输入（继承）
- **check 报告 fixture（6 份）**：team true/false/undefined × policy 有/无 × discovery true/false 的代表组合，用 fake ctx 捕获工具 def 后直接调用 `check_subagent_selection.execute`。

## 附录 B：本文引用的实测基线（2026-11-19 11:5x 现场）

```text
lib/index.js        1529 lines  CRLF
lib/concurrency.mjs  594 lines  LF
lib/messages.mjs     456 lines  LF
lib/report.mjs       150 lines  LF
node test/test.mjs             325 通过 / 2 失败   ← 非绿（FACT_RULES 34 条相关，task-14/15/16 进行中）
node test/test-integration.mjs 127 通过 / 2 失败   ← 同上
node test/test-functional.mjs   15 通过 / 0 失败
```

> 该快照只用于说明「为什么 S0 必须先等基线恢复」；实际拆分前必须以 task-14/15/16 完成后的复测结果为准。
