# 工位报告 — B1/B6/B2/B3 通知徽标族修复（task-67，W3）

- 日期：2026-12-08
- 工位：w3-notice（A 类修复批次 W3，task-67）
- 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control（bash：/d/桌面/github上传/dsh-subagent-dispatch-control）
- 本工位声明档：provider=magpie / model=auto/deepseek-flash / reasoning_effort=max（任务书指定；单路派发，无「本次派发模型档」回执行可核，如实标注）
- 写域：lib/notice.mjs、lib/badge-sync.mjs、test/test-gap-notice.mjs、test/coverage/G5.md、reports/fix-a-notice-badge.md
- 任务粒度核对：验收 3 块、实测约 14 分钟（18:04 领取 → 18:18 收尾），未超 3 块 / 20 分钟上限，按原任务书执行。

## 一、结论

1. **B1 已修（lib/notice.mjs）**：`installResultDiagnostics` 不再丢弃 `ctx.on` 返回值，改为保存 off 并**返回 disposer**（幂等；`ctx.on` 未返回函数时安全 no-op）。新用例 N04-4 实测「卸载后不再收到事件」（监听数 1 → 0、warn 不增加），N04-5 钉住测试替身 / 老宿主无 off 的降级路径。
2. **B6 已修（lib/notice.mjs）**：`SPAWN_ROUTE_SOURCES` 白名单纳入 `confirmed-tier`（值与 `route.mjs:266` 枚举一致，原样保留）；未知 source 仍丢弃。新用例 N03-8 钉住「合法保留 / 未知丢弃」两态。
3. **B2 已修（lib/badge-sync.mjs）**：`syncTierBinding` 增加模块自身 tier 校验——非 `deep/standard/cheap` → `{ ok:false, reason:'bad-tier' }`，**不触达 settings**（先校验、后写）。原 G5b-N09-2「按现状钉住 undefined* 脏键」用例已同步改为修复后语义期望。
4. **B3 已修（lib/badge-sync.mjs）**：`readTierBindings` 对「条目存在但不是普通对象」（数组 / null / 原始值）返回 `undefined`（读不到不冒充结论），与 `readBadgeSession` 的脏条目判据同款；条目缺失仍返回 `{}`（既有语义不回归）。原 G5b-N09-4「数组 entry → {}」用例已同步改为修复后语义期望。
5. **用例与覆盖文档同步**：test/test-gap-notice.mjs 47 → **50 用例**、静态断言 144 → **163**（只增不减：新增 N03-8/N04-4/N04-5 共 +19 断言；N09-2 断言 2→8、N09-4 3→5 属期望同步，数量只增）；test/coverage/G5.md 的风险表、两/三 pass 汇总、缺口登记与锚候选登记全部同步。
6. **本域既有套件零回归**（实跑，全部 exit 0）：test-integration **464/0**、test-notice-cap **19/0**、test-badge-integration **86/0**、test-badge-sync **65/0**、test.mjs **1752/0**。
7. **修复前红实证**：临时副本取 `git show HEAD` 的 lib/notice.mjs + lib/badge-sync.mjs（修复前实现），配本工位新增/改写的用例整跑 → **45 通过 / 5 失败、rc=1**，失败点恰为 N03-8、N04-4、N04-5、N09-2、N09-4（见二.1）；修复后同套件 **50/0**。
8. **变异锚候选 4 个**（C8–C11；lead 已于 2026-12-08 分配锚号 **M121–M124**，入组动作在 test/test-mutation.mjs 写域外）：find 串各在目标文件命中恰好 1 次且落在代码行（非注释）；临时副本逐个单独突变 → 语法合法、test-gap-notice 退出码 1 且红点精确落在对应新用例，还原后复跑 50/0（见二.5）。本工位未改 test/test-mutation.mjs。
9. **未闭环项**：B1 的生产接线在 lib/index.js:189，属本工位写域外——disposer 已返回但当前无人调用，需 lead 接线（建议并入既有 postExecuteNotice 的 `ctx.effect`，effect 计数契约不变）；详见五.1。

## 二、证据

### 2.1 修复前红实证（HEAD 原实现 + 本工位新用例）

系统临时目录整仓副本，lib/notice.mjs 与 lib/badge-sync.mjs 取 `git show HEAD` 原实现，测试文件取本工位修改后版本：

```text
--- 修复前 lib + G5c 用例（期望红）---
  ✗ N03-8 B6 修复：confirmed-tier 纳入白名单原样保留；非法 source 仍丢弃
  ✗ N04-4 B1 修复：installResultDiagnostics 返回 disposer，卸载后不再收到事件
  ✗ N04-5 B1 边界：ctx.on 未返回 off（测试替身 / 老宿主）时 disposer 安全 no-op
  ✗ N09-2 B2 修复：syncTierBinding tier 非法 / 缺失 → { ok:false, reason:bad-tier }，不写徽标表
  ✗ N09-4 B3 修复：数组 / null / 原始值 entry 按脏条目返回 undefined；条目缺失仍 {}
=== 结果: 45 通过, 5 失败 ===
rc=1
```

5 条红点与四个缺陷一一对应（B1 两条、B6 一条、B2 一条、B3 一条），其余 45 条（含既有 G5a/G5b 用例）零波及——证明新用例抓的是本次修复的行为，而不是顺带回归。

### 2.2 修复后实测

| 命令 | 结果 | 期望 |
|---|---|---|
| `node test/test-gap-notice.mjs` | 50 通过 / 0 失败（基线 47/0；静态断言 163，基线 144） | 新增 3 条 + 改写 2 条全绿 |
| `node test/test-integration.mjs` | 464 通过 / 0 失败 | 464 |
| `node test/test-notice-cap.mjs` | 19 条断言 / 0 失败 | 19 |
| `node test/test-badge-integration.mjs` | 86 项 / 0 失败 | 86 |
| `node test/test-badge-sync.mjs` | 65 通过 / 0 失败 | 65（§7 syncTierBinding 合法路径 / readTierBindings 正常路径零回归） |
| `node test/test.mjs` | 1752 通过 / 0 失败 | 1752 |

`node --check` 对 lib/notice.mjs、lib/badge-sync.mjs、test/test-gap-notice.mjs 均通过。

### 2.3 四个修复点的实现与用例口径

1. **B1**（lib/notice.mjs:2192-2226）：`const off = ctx.on('tools/result', ...)`；返回 `() => { if (typeof off !== 'function') return; try { off() } catch {} }`。JSDoc 写明「装配侧调用方负责卸载」与写域外说明。用例 N04-4 用带真实 off 的 ctx（makeDiagCtx 扩展为返回摘除函数、暴露 handlers）：安装后监听恰 1 条 → 命中事件 warn 1 条 → `dispose()` 后监听 0 条且再发事件 warn 不增 → 二次 dispose 不抛；N04-5 用 `on` 不返回 off 的替身：注册行为不变、disposer 两次调用均不抛。
2. **B6**（lib/notice.mjs:424）：`new Set(['explicit', 'auto-injected', 'inherited', 'confirmed-tier'])`；头部契约形状注释、recordSpawnRouteFact / spawnRoutesOf 的 JSDoc 同步。用例 N03-8：`recordSpawnRouteFact(..., source:'confirmed-tier')` 后 `spawnRoutesOf(...).a` 逐字段含 `source:'confirmed-tier'`；`source:'elsewhere'` 仍被丢弃（source 键缺席）。
3. **B2**（lib/badge-sync.mjs:339）：`if (!TIER_FIELD_PREFIXES.includes(tier)) return { ok:false, reason:'bad-tier' }`（位于 `patchBadgeEntry` 之前，非法输入不 describe / 不 mutate）。用例 N09-2：`tier=undefined` 与 `tier='weird'` 均 `{ ok:false, reason:'bad-tier' }` 且 mutations.length 恒 0；合法 `'deep'` 仍 `{ ok:true }`、恰好 1 次 mutate、写入 `deepProvider/deepModel` 前缀正确。
4. **B3**（lib/badge-sync.mjs:392-394）：`entry !== undefined && (entry === null || typeof entry !== 'object' || Array.isArray(entry)) → return undefined`；缺失条目不受影响。用例 N09-4：数组 / null / 字符串 entry 三类均 undefined；非法会话键 undefined；缺失条目仍 `{}`；`readTierBindings` JSDoc 同步。

### 2.4 断言只增不减核对

- 静态断言：`grep -c "assert\."` 144 → 163（+19）。
- 用例数：47 → 50（+3：N03-8、N04-4、N04-5）。
- 改写而非删除：N09-2（2 → 8 条断言，旧「写入 undefined* 键」期望改为「拒绝 + 不 mutate」）、N09-4（3 → 5 条断言，数组 `{}` 期望改为 undefined 并补 null / 原始值两形态）。原有用例标题保留编号，语义注释标明「B2/B3 修复后语义」。
- 其余 A–K 用例与断言逐字未动（G5c 只改 N09-2/N09-4 两条 + 追加三条）。
- 口径提示（回应 W5 快照疑点）：本套件汇总行「50 通过」是**用例 / check 数**（基线 47），不是断言数；断言数一律以静态 `grep -c "assert\."` = **163** 为准（基线 144）。`scripts/test-counts.mjs` 的 parseCounts 只能解析汇总行，对 gap 套件报的是 check 数，勿与 G5.md 的断言基线直接对账。

### 2.5 变异锚候选（未入锚表，属 test/test-mutation.mjs 写域外；lead 已分配 M121–M124）

find 串在仓库当前文件中各命中恰好 1 次、均落在代码行（`node` 读取源文件 split 计数 + 行内容核对）；replace 串在临时副本中经 `node --check` 验证语法合法：

```js
{
  id: 'M121（原候选 C8）',
  title: 'G5c B1 回归：installResultDiagnostics 卸载不摘监听',
  invariant: 'installResultDiagnostics 必须返回可执行的 disposer，卸载后 tools/result 监听被摘除、不再收到事件',
  expect: 'test-gap-notice.mjs「N04-4 B1 修复 …卸载后不再收到事件」应红（退出码 1）',
  file: 'lib/notice.mjs',
  find: "    if (typeof off !== 'function') return",
  replace: '    return // [变异 C8] B1 回归：卸载不摘监听（探针）',
}
```

```js
{
  id: 'M122（原候选 C9）',
  title: 'G5c B6 回归：SPAWN_ROUTE_SOURCES 移除 confirmed-tier',
  invariant: 'route.mjs 的合法 source 全集（含 confirmed-tier）都必须被 spawn route facts 保留，不得静默丢弃',
  expect: 'test-gap-notice.mjs「N03-8 B6 修复 …」应红（退出码 1）',
  file: 'lib/notice.mjs',
  find: "const SPAWN_ROUTE_SOURCES = new Set(['explicit', 'auto-injected', 'inherited', 'confirmed-tier'])",
  replace: "const SPAWN_ROUTE_SOURCES = new Set(['explicit', 'auto-injected', 'inherited']) // [变异 C9] B6 回归",
}
```

```js
{
  id: 'M123（原候选 C10）',
  title: 'G5c B2 回归：syncTierBinding 不校验 tier（恢复 undefined* 脏键写入）',
  invariant: 'syncTierBinding 对非法 / 缺失 tier 必须拒绝（bad-tier）且不触达徽标 settings',
  expect: 'test-gap-notice.mjs「N09-2 B2 修复 …」应红（退出码 1）',
  file: 'lib/badge-sync.mjs',
  find: "  if (!TIER_FIELD_PREFIXES.includes(tier)) return { ok: false, reason: 'bad-tier' }",
  replace: '  // [变异 C10] B2 回归：不校验 tier',
}
```

```js
{
  id: 'M124（原候选 C11）',
  title: 'G5c B3 回归：readTierBindings 不校验脏 entry（数组重新展开为 {}）',
  invariant: '数组 / null / 原始值 entry 必须按脏条目返回 undefined，不得冒充「条目在、绑定未设置」',
  expect: 'test-gap-notice.mjs「N09-4 B3 修复 …」应红（退出码 1）',
  file: 'lib/badge-sync.mjs',
  find: [
    "    if (entry !== undefined && (entry === null || typeof entry !== 'object' || Array.isArray(entry))) {",
    '      return undefined',
    '    }',
  ].join('\n'),
  replace: '    // [变异 C11] B3 回归：不校验脏 entry',
}
```

临时副本逐个单独突变实测结果（每个候选突变 → 跑 test-gap-notice → 还原复跑）：

```text
=== 候选 A/B/C/D 全部：find 命中 1 次；突变后 node --check 通过 ===
A rc=1 结果: 49 通过, 1 失败 —— 红点 N04-4；还原后 50/0
B rc=1 结果: 49 通过, 1 失败 —— 红点 N03-8；还原后 50/0
C rc=1 结果: 49 通过, 1 失败 —— 红点 N09-2；还原后 50/0
D rc=1 结果: 49 通过, 1 失败 —— 红点 N09-4；还原后 50/0
总结：4/4 候选均按预期抓红并还原复绿
```

落点说明（诚实记录）：test-mutation.mjs 的 SUITES 在本工位执行期间被并发改动（21 → 27，第 127 行含 `test/test-gap-notice.mjs`；同一并发改动还更新了 package.json 的 test:all 与 scripts/test-counts.mjs）——这些文件不在本工位写域，本工位未改；该改动使 C8–C11 具备被全量闸抓到的落点（本工位未跑全量闸，按长任务纪律留 lead）。

## 三、文件

### 3.1 写入清单（本工位改动）

- lib/notice.mjs（2200 → 2228 行）：
  - B6：`SPAWN_ROUTE_SOURCES` 白名单加 `confirmed-tier`（L424）与配套注释（L414-423）；契约形状注释（L398）、recordSpawnRouteFact JSDoc（L449-450）、spawnRoutesOf JSDoc（L489）同步。
  - B1：`installResultDiagnostics` 增 JSDoc（L2180-2191）、保存 `off`（L2209）、返回 disposer（L2224-2227），未改四道守卫与 warn 文案。
- lib/badge-sync.mjs（385 → 399 行）：
  - B2：`syncTierBinding` 校验块（L335-339）+ JSDoc 更新（L329-333 附近）。
  - B3：`readTierBindings` 脏 entry 校验（L388-395）+ JSDoc 更新（L370-376 附近）。
- test/test-gap-notice.mjs（878 → 940 行）：头注补 G5c 说明；makeDiagCtx 返回 off 并暴露 handlers；新增 N03-8（L340）、N04-4（L428）、N04-5（L447）；N09-2（L800）与 N09-4（L837）改为修复后语义期望；既有 A–K 其余用例零改动。
- test/coverage/G5.md：头注 G5c 行、§一结论 2/3/6/7、§二 N03/N04/N09 状态、§四 gap 套件运行期数字、§五 A–K 行号与用例/断言数、§六 C8–C11 候选、§七 B1/B2/B3/B6 处置、§八 G5c 列。
- reports/fix-a-notice-badge.md：本报告。

### 3.2 只读清单（未改动，仅核对）

- lib/index.js（L189 `installResultDiagnostics(ctx)` 无 disposer 接线；L175-186 是 postExecuteNotice 的 effect 包裹先例）——写域外，接线建议见五.1。
- lib/route.mjs（L179 source 枚举、L266 `source: 'confirmed-tier'`）：B6 的语义来源，只读核对。
- lib/dispatch-gate.mjs（`spawnRouteFactsOf` 只产出 explicit/auto-injected/inherited、`spawnRouteSourceLabel` 已把 confirmed-tier 与 auto-injected 同文案）：B6「无现症」依据。
- test/test-badge-sync.mjs §7（syncTierBinding 合法路径 / readTierBindings 正常与脏字段路径）：回归基线，只读复跑。
- test/test-mutation.mjs（锚表格式与 SUITES，观察期被并发改动）：只读，未写入。
- docs/TIER-ROUTING.md（L244-246 绑定字段四件套文档）、test/coverage/I5.md、reports/gap-notice.md、reports/fix-a-o-g1-01.md、reports/fix-a-tier-lru.md：口径与报告体例参照，只读。

### 3.3 写域外零触碰

`git status --short` 中本工位产物为 `M lib/badge-sync.mjs`、`M lib/notice.mjs`（test/ 与 test/coverage 在 .gitignore 属开发态，改动已在 3.1 登记；reports/ 为未跟踪新文件）。同批 W1/W2 的 `M lib/gate-state.mjs`、`M lib/tier-config.mjs`、`M lib/tier-state.mjs` 与本次锚统计相关的 `M package.json`、`M scripts/test-counts.mjs`、`?? reports/fix-a-o-g1-01.md`、`?? reports/fix-a-tier-lru.md` 均非本工位改动（后两者为并发工位产物）。变异实验全部在系统临时目录副本完成并已删除，未改 test/test-mutation.mjs，未改 update.md / TODO.md / AGENTS.md / docs。

## 四、决策

1. **B1 选「返回 disposer」而非「在 installResultDiagnostics 内部登记 ctx.effect」**：仓库有 effect 计数契约（test.mjs [44] 钉死 fakeCtx 6 / 全服务 9 / enabled:false 5），在本函数内新增 effect 会让 apply 级计数 +1，而 test.mjs 与 lib/index.js 均在写域外，无法同步；返回 disposer 是零计数变化的最小实现，且与 createListenerBag 的既有卸载纪律同款（登记与摘除分离由装配侧负责）。
2. **B6 选「纳入白名单」而非「显式归并 auto-injected」**：白名单只决定「收不收」，`confirmed-tier` 原样保留可保住未来「按确认档位自动应用」与「按界面选择自动应用」的来源区分能力；展示层 `spawnRouteSourceLabel` 已把两者归为同一文案，不会产生用户可见的两套说法。归并会丢失信息且需要改 normalize 逻辑，超出最小修复。
3. **B2 的 reason 用 `'bad-tier'`**：与 `patchBadgeEntry` 的 `'bad-patch'` 命名同款；校验放在 `patchBadgeEntry` 调用之前，保证非法输入不 describe / 不 mutate（与「先校验、后写」纪律一致）。
4. **B3 选 undefined 而非「归一化为 {}」**：任务书允许「加校验或归一化」，但把数组 entry 归一成 `{}` 正是缺陷本身（把脏条目冒充「条目在、绑定未设置」）；`readBadgeSession`（badge-sync.mjs:133）对同类脏条目早已返回 undefined，本次是让 `readTierBindings` 与其口径一致。条目缺失仍返回 `{}` 是既有语义（test-badge-sync §7.19 钉住），不动。
5. **N09-2/N09-4 在同一变更内改期望**：这两条原本就是「按现状钉住、修实现必红」的预期用例（G5.md §七 B2/B3 已登记），修实现后改期望属计划内同步，不是为保绿回退实现；断言数量只增不减（2→8、3→5）。
6. **锚候选只进报告**：test/test-mutation.mjs 不在写域；编号（当前最大 M117）与 SUITES 并发改动后的入组流程由 lead 裁决，避免撞号与二次返工。
7. **G5.md 口径同步到「已修」而非保留旧风险描述**：风险表若不改，会形成「代码已修、文档仍说只记录」的漂移；但保留 B4/B5 的只记录状态，不扩大本批范围。

## 五、未解决问题

1. **B1 的生产接线未落地（最高优先，需 lead 处理）**：`installResultDiagnostics` 已返回 disposer，但唯一生产调用点 lib/index.js:189 仍丢弃返回值，`tools/result` 监听在主动卸载路径上仍无摘除。建议（写域外，本工位未动）二选一：
   - 推荐：把该 disposer 并入 L180-186 已有的 `ctx.effect(() => postExecuteNoticeDisposer)` 闭包（例如 `ctx.effect(() => () => { postExecuteNoticeDisposer?.(); resultDiagnosticsDisposer?.() })`），effect 数不变，test.mjs [44] 的 6/9/5 计数契约无需改；
   - 或：单独登记一个 `ctx.effect`，同时把 test.mjs [44] 的 apply 级 effect 计数 +1 同步（写域外，需另派工位）。
   在此之前，B1 只能算「函数级修复 + 用例钉住」，不算完整闭环。
2. **文档口径未同步**：docs/TIER-ROUTING.md 的 `syncTierBinding` / `readTierBindings` 行仍按旧口径（无 tier 校验说明、未提脏 entry → undefined）、test/coverage/I5.md 与 reports/gap-notice.md 仍写「B1–B6 只记录不修」。这些文件不在本工位写域，未改；建议 lead 在文档收口时统一同步为「已修（G5c）+ 用例编号」。
3. **锚候选入组**：lead 已分配锚号 **M121–M124**（2026-12-08），入组动作在 test/test-mutation.mjs 写域外；本工位只读观察到该文件的 SUITES 已由并发改动纳入 test-gap-notice（L127），入组前仍建议以最终文件复核，避免「入组时 SUITES 又不含 gap 套件」的假锚风险。
4. **全量变异闸未由本工位执行**：按 AGENTS.md 长任务纪律（全量闸约 40+ 分钟）留 lead 起后台 job；本工位只做候选锚临时副本定点实测与五个回归套件。
5. **B1 的宿主回收边界未实测**：原 B1 记录称「Cordis 上下文销毁通常可回收监听」，本工位无法在真实宿主上验证 fiber 销毁路径；disposer 提供的是显式卸载通道，二者不冲突，但真实宿主行为待终审/宿主侧确认，此处如实登记不臆断。
6. **并发写状态说明**：本工位开工时 `git status` 已含 W1/W2 的 lib 改动；执行中观察到 package.json / scripts/test-counts.mjs / test/test-mutation.mjs 的并发改动（非本工位产物）。本工位回归数字（gap 50、integration 464、test.mjs 1752、badge-sync 65、notice-cap 19、badge-integration 86）均为当前工作树实测；若终审期间其它工位继续改动 lib/，需以终审复跑数字为准。
