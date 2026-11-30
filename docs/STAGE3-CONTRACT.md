# 阶段 3 契约（P1-2 / P1-6 / 文档一致性 / 功能测试）

> ⚠️ 历史契约（阶段 3，2026-11-19 冻结）。阶段 4 已把 lib/index.js 拆成 60 行装配层，registerPolicyProjection 移至 lib/projection.mjs；本文中的行号/注册点仅作历史记录。当前事实源：docs/FACTS-CONTRACT.md + 当前代码。

> 冻结于 2026-11-19。本文件是本轮**唯一事实源**。
> 任何与本文件冲突的代码注释、README 语句、旧文档都以本文件为准。
> 先实现，再写注释；**注释必须描述当前代码**（根因 C 的解法）。

---

## 0. 范围

| 编号 | 问题 | 归属文件 |
|---|---|---|
| P1-2 | `isConcurrencySafe: () => true` 声称只读，但 `readAllowedModels` 懒注册投影单元 | `lib/index.js` |
| P1-6 | 深度对并发上限的约束写了**两遍**（gap 块硬编码 4 + hardMax 公式） | `lib/concurrency.mjs` |
| DOC | README 与代码矛盾（4 处） | `README.md`、`docs/FACTS-CONTRACT.md` |
| FUNC | 缺一层「真实 Cordis 形状的端到端功能测试」 | `test-functional.mjs`（新建） |

**非目标（本轮不做）**：
- 不改任何启发式数值（`concurrency` / `range` / `batches` / `efficiency` / `tier` / `confidence` / `writeRisk` 必须与改造前逐值相同）
- 不改任何用户可见文案（§8 文案保真继续成立）
- 不重构 `index.js` 的 1516→1369 行拆分（阶段 4）
- 不动 `lib/messages.mjs`、`lib/report.mjs`

---

## 1. P1-2：删除工具执行期的懒注册

### 1.1 事实（已由 lead 实测复现）

```
apply 后 registerCount = 0（投影服务尚未就绪）
调用 check_subagent_selection 后 registerCount = 1   ← 缺陷
```

`check_subagent_selection` 与 `suggest_concurrency` 都声明了
`isConcurrencySafe: () => true`（官方 `executionMode` 依赖它判定可并发）。
但 `readAllowedModels` 的兜底分支在**工具执行期间**调用
`registerPolicyProjection(ctx)` —— 这是 parent-owned state 变更，
与「只读」声明矛盾（P1-2 根因 C 的典型：注释/声明描述的不是当前代码）。

### 1.2 修法（二选一，**优先 A**）

**方案 A（推荐）：删掉懒注册。**

`readAllowedModels` 改为纯读：
```js
async function readAllowedModels(ctx, agent) {
  try {
    if (agent?.session === undefined) return undefined
    let handle = policyHandles.get(ctx)
    if (handle === undefined) {
      // 只等待 apply 已经发起的注册；绝不在此处新建注册单元（P1-2）
      const pending = policyPending.get(ctx)
      if (pending !== undefined) {
        try { await pending } catch {}
        handle = policyHandles.get(ctx)
      }
      if (handle === undefined) return undefined
    }
    const state = handle.stateOf(agent.session)
    if (state === null || state === undefined) return undefined
    return state.map((route) => ({ provider: route.provider, model: route.model }))
  } catch {
    return undefined
  }
}
```

要求：
1. `readAllowedModels` 函数体内**不得出现** `registerPolicyProjection(`。
2. **可以** `await policyPending.get(ctx)`（等待 apply 已发起的注册，不是新建）。
3. `apply()` 仍是唯一注册点。
4. 服务晚到时降级为「本会话未记录策略」——这是**诚实降级**，必须在注释里写明。
5. 更新 `policyPending` 的文档注释：它现在只服务 apply 的注册 + 读路径等待，
   不再服务懒注册。

**方案 B（仅在 A 不可行时用）：保留懒注册但补齐所有权。**
懒注册必须 `ctx.effect` 认领 dispose、检查 `policyDisposed`、并在 `apply` 的
同一套 `policyHandles` 上登记。若选 B，必须在报告里说明为什么不选 A。

### 1.3 验收

- `grep -c "registerPolicyProjection" lib/index.js` === **2**
  （1 个函数定义 + 1 个 apply 调用点；懒注册那一处必须消失）
- `grep -c "const created = registerPolicyProjection"` === 0（该模式只在懒注册里出现）
- 行为测试：`apply` 后工具执行 **不增加** register 次数（见 §5.1）
- 全部现有测试仍绿

---

## 2. P1-6：深度收敛合并到单点

### 2.1 事实（已实测）

```
deep=high,  c=8 → gap.deepScatterCap=true,  concurrency.deepCap=false  (cap=4)
deep=medium,c=8 → gap.deepScatterCap=false, concurrency.deepCap=true   (cap=6)
deep=none,  c=8 → 都不触发                                            (cap=8)
```

同一规则写了两遍：
- `lib/concurrency.mjs:391`：`Math.max(2, Math.min(concurrency, 4))` —— 硬编码 4
- `lib/concurrency.mjs:453-454`：`Math.max(2, MAX_CONCURRENCY - deepPenalty * 2)` ——
  deep=high 时同样得 4

两者一旦漂移（有人改 `MAX_CONCURRENCY` 或改 4），就会给出不一致的上限。

### 2.2 修法：把 `deepCap` 提到单一定义点

> ⚠️ **X1 后现状（2026-11-24）**：下面内联的两行是**阶段 3 的历史形态**；当前实现已把难度上限收敛为
> `lib/concurrency.mjs` 顶部的**单点函数 `deepCapFor(deepLevel)`**（`return Math.max(2, MAX_CONCURRENCY - penalty * 2)`），
> `decide()` 的 gap 块与区间块、以及 X1 推理路径 `computeReasoningPlan` 均调用它（`deepCapOf()` 也转调 `deepCapFor()`），
> 从而杜绝两处漂移。本文的行号与内联结构仅作历史记录，当前事实源是代码与 `FACTS-CONTRACT.md`。

```js
// ── 难度对单批并行度的唯一约束（P1-6：合并原 gap 块与 hardMax 两处）──
const deepPenalty = deep.level === 'high' ? 2 : deep.level === 'medium' ? 1 : 0
const deepCap = Math.max(2, MAX_CONCURRENCY - deepPenalty * 2)
```

- `gap` 块（deep=high）用 `Math.max(2, Math.min(concurrency, deepCap))`
- 区间块用同一个 `deepCap`，不再重算 `deepPenalty` / `hardMax`
- `concurrency.deepCap` 的 fact payload 仍为 `{ code: 'concurrency.deepCap', deep: deep.level }`

### 2.3 硬约束

1. **数值零变化**：24 条冻结语料 × 8 个标量（`mode/concurrency/concurrencyRange.min/max/batches/efficiency/efficiencyGain/modelTier`）与改造前**逐值相同**。
2. **facts 零变化**：24 条语料的 `verdict.facts` 的 code 序列与 payload 与改造前**完全相同**。
3. **文案零变化**：72 份报告（24 × 3 Team 态）与改造前**逐字相同**。
4. 源码里 `MAX_CONCURRENCY -` 只能出现 **1 次**，且该行必须在 gap 块之前；
   硬编码的 `Math.min(concurrency, 4)` 必须消失（0 次）；
   `deepCap` 出现 ≥ 3 次（定义 + gap 块 + 区间块）。
   （`deepPenalty` 在改造前也只声明 1 次，所以它不适合当护栏）

> ⚠️ **X1 后现状（2026-11-24）**：第 4 条是阶段 3 对**内联实现**的计数式结构快照。当前实现把难度上限收敛为
> 单点函数 `deepCapFor()` 后，**不再以「`MAX_CONCURRENCY -` / `deepCap` 的出现次数」作护栏**，改以
> 「两条路径（`decide()` 与 `computeReasoningPlan`）同任务同结论、两处 deepCap 同值」的**行为断言**为准
> （见 `test.mjs` [53] B3「两处 deepCap 同值」）。结构计数条款仅作历史记录，不再维护。

---

## 3. 文档矛盾清单（DOC）

逐条核对并修正。**每条都在报告里写明改前/改后。**

### 3.1 README:42 —— `check_subagent_selection` 声称「不接受任何参数」

实际 `parameters.properties` 有 3 个**可选**参数：
`provider` / `model` / `reasoning_effort`（用于预测「本次将使用」哪条路由）。

✅ 改法（语义）：说明有 3 个可选参数，但**界面选择仍只从 settings 读**，
参数只表达「我打算显式传什么」，不参与界面选择的判定。
保留原来那句「审计对象不能自报界面选择」的信任链论述，但不要说「无参数」。

### 3.2 README:173 —— 「层级顺序：父 → 工具实例 `agentOptions` → 调用方显式参数」

代码实际（`resolveChildRoute` 与函数头注释）：
**实例的 `agentOptions` 读不到**（`tools.definitions()` 不暴露 config），
真实顺序是「父 → 调用方显式参数」。

✅ 改法：改为「父 → 调用方显式参数」，并注明实例 `agentOptions` 不可读、属已知局限。

### 3.3 README:3 —— 「只做「读 + 告知」」

实际还会：
- 在 `tools/execute` waterfall 里**注入** `provider`/`model` 到委派参数（写操作）
- 在 `apply` 注册一个共享投影单元（setup，一次性）

✅ 改法：准确描述为「读取状态并告知；委派前按界面选择注入路由参数（不改变任何校验逻辑）」。

### 3.4 README:186 —— 「不接受任何「调用方自报」的参数」

与 3.1 同一处矛盾。✅ 改法：改为「不接受任何「调用方自报**界面选择**」的参数」。

### 3.5 README:183-184 —— 「只在 `apply` 注册一次并由 `ctx.effect` 持有」

P1-2 修好后这句才为真。✅ 补一句：读路径**绝不注册**，服务晚到则降级为「未记录策略」。

### 3.6 `docs/FACTS-CONTRACT.md` §9

目前写着「isConcurrencySafe 懒注册（P1-2）→ 阶段 3/4」。
✅ 改为：已修（阶段 3），并简述修法。

### 3.7 README 自测章节

✅ 增加一行 `node test/test-functional.mjs`。
✅ 集成测试覆盖表增加「15 | 功能测试（真实 Cordis 形状的端到端旅程）」。

---

## 4. 功能测试（FUNC）—— 新建 `test-functional.mjs`

### 4.1 定位

现有三层是：`test.mjs`（单元）、`test-integration.mjs`（结构 + 契约）、`test-mutation.mjs`（测试网有效性）。
缺一层「**像真实 DSH 那样用一遍**」的功能测试：真实 Cordis ctx 形状（Proxy 陷阱）、
真实工具调用链、真实事件流。本文件补这一层。

### 4.2 要求

- 零依赖，只用 `node:fs/path/os/url/assert`。
- 自定位：用 `import.meta.url` 找到插件目录，不依赖 cwd（必须能从任意 cwd 运行）。
- 输出格式与其它套件一致：`=== 结果: N 通过, M 失败 ===`，失败时 `process.exitCode = 1`。
- **每个断言都要能独立失败**（不得出现恒真断言；对「样本为空」的情况加守卫断言）。

### 4.3 必测旅程（至少 12 条）

| # | 旅程 | 断言要点 |
|---|---|---|
| F1 | 全新安装：`apply` 注册 3 个工具（suggest_concurrency + send_interrupt，B2 后） | 名字精确、描述的「纯只读」与实现一致 |
| F2 | `check_subagent_selection` 正常路径 | 6 个字段齐全、结论行正确 |
| F3 | 界面选择生效 | 「本次将使用」=== 界面选择的路由 |
| F4 | 显式传 provider/model | 报告显示「显式指定」并做白名单校验 |
| F5 | 白名单外显式路由 | 报告给出「委派必然被拒」的警告 |
| F6 | 无策略降级 | 「本会话未记录策略」且不抛错 |
| F7 | `suggest_concurrency` 四种典型任务 | mode / concurrency / batches / efficiency 精确 |
| F8 | 委派注入：`subagent` 带 modelSelection schema | `exec.arguments` 被注入 provider/model |
| F9 | 委派注入：不含 modelSelection 的实例 | **不注入**（保守） |
| F10 | `subagent_fork` 不注入 | 即使有 schema 也不注入 |
| F11 | `post-execute` 提示 | 含路由、含 Team 状态；相同内容不重复 |
| F12 | `tools/result` 路由标记 | content 含 `delegated with <route>` |
| F13 | **P1-2 回归** | 工具执行前后 register 次数不变（=1，只有 apply 那次） |
| F14 | 卸载清理 | ctx.effect cleanup 后 dispose 恰好 1 次，无泄漏 |
| F15 | 并发调用 | 10 路并发 `check_subagent_selection` 结果一致且只注册 1 次 |

### 4.4 真实 Cordis 形状

用 `Proxy` 复刻 `ctx`：未在 `inject` 声明、也不是 Cordis 自身 API 的属性，
访问时**同步抛错**（`cannot get property "X" without inject`）。
这能抓住「假 ctx 静默返回 undefined」掩盖的真实 bug（这是本项目复现过的事故）。

---

## 5. 回归护栏（另派）

### 5.1 `test.mjs` 新增

- **[27] P1-2：读路径不注册**
  - 用可计数的 fake ctx：`apply` 后 registerCount===1；连续 10 次工具调用后仍 ===1
  - 投影服务缺失时：apply→0，工具调用→0（不得补偿性注册）
- **[28] P1-6：深度上限单点**
  - `deep=high` → cap 4；`deep=medium` → cap 6；`deep=none` → cap 8
  - 两种 cap 事实互斥（同一任务不会既 `gap.deepScatterCap` 又 `concurrency.deepCap`）

### 5.2 `test-integration.mjs` 新增 §15

- `lib/index.js` 中 `registerPolicyProjection` 出现 **2** 次（定义 + apply 调用）；`const created = registerPolicyProjection` 出现 0 次
- `lib/concurrency.mjs` 中 `MAX_CONCURRENCY -` 只出现 1 次且位于 gap 块之前；`Math.min(concurrency, 4)` 出现 0 次；`deepCap` 出现 ≥ 3 次
- README 关键句与代码一致（3 条：参数数量、层级顺序、注册点）
- `test-functional.mjs` 存在且能独立跑通（子进程跑一次，断言 0 失败）

### 5.3 `test-mutation.mjs` 新增 2 个变异

- M5：把懒注册塞回 `readAllowedModels` → 必须被抓
- M6：把 `deepCap` 的 high 分支改成 5（与 gap 块漂移）→ 必须被抓

---

## 6. 验收

```
node test/test.mjs              → 0 失败（条数 ≥ 275）
node test/test-integration.mjs  → 0 失败（条数 ≥ 118）
node test/test-functional.mjs   → 0 失败（≥ 15 条）
node test/test-mutation.mjs     → 6/6 全抓，exit 0
```

外加 lead 独立验证：
- 24 语料 × 8 标量 vs 阶段 2 备份：**零差异**
- 72 份报告 vs 阶段 2 备份：**逐字相同**
- `readAllowedModels` 执行期 register 次数：**0**

---

## 7. 写作用域（互不重叠）

| 执行者 | 文件 |
|---|---|
| P12 | `lib/index.js` |
| P16 | `lib/concurrency.mjs` |
| DOC | `README.md`、`docs/FACTS-CONTRACT.md` |
| FUNC | `test-functional.mjs`（新建） |
| GUARD | `test.mjs`、`test-integration.mjs` |
| MUT | `test-mutation.mjs` |
| lead | `docs/STAGE3-CONTRACT.md`、同步与最终校验 |