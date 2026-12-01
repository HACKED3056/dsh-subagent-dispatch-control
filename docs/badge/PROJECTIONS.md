# 会话投影注册契约

本文档记录本仓库两个插件对 `sessionProjections` 的注册，以及**必须遵守的契约**。

这些规则不是风格建议，而是从 2026-11-18 的一次真实事故中反推出来的：
错误的 `wire` 写法让**全部 213 个会话历史加载失败**（`gateway/internal`）。

---

## 一、注册清单

| 插件 | key | 与官方共享？ | wire | apply 抛错策略 |
|---|---|---|---|---|
| `dsh-team-preflight` | `subagentModelSelectionPolicy` | ✅ **共享** | **必须整个省略** | 必须与官方逐字一致（抛错） |
| `dsh-subagent-route-badge` | `subagentRouteBadgePolicy` | ❌ 独立 key | 必须三字段齐备 | 拒绝畸形时 warn |

---

## 二、`wire` 契约（事故根因）

### 规则

> **`wire` 一旦存在，注册表就无条件执行 `wire.viewSchema.parse()`。**
> 要么完整提供 `{ viewSchema, view }`，要么**整个省略** `wire`。
> **不存在「只给 summary」的写法。**

### 官方代码依据

`dsh-session-projection/src/index.ts` 有三处读取 `wire`，都是**先看 wire 是否存在、再直接访问 viewSchema**：

```js
// :680  viewCheckpoint
if (def.wire === undefined) continue
...
values[def.key] = def.wire.viewSchema.parse(def.wire.view(state))

// :750  restore
if (def.wire !== undefined) values[def.key] = def.wire.viewSchema.parse(def.wire.view(state))

// :927  drive（fold 循环内）
const value = wire.viewSchema.parse(views[1])
```

### 事故经过

2026-11-18，`dsh-team-preflight` 曾这样注册（想省掉会话摘要 payload）：

```js
wire: { summary: false }   // ← 缺 viewSchema 与 view
```

后果：

```
def.wire            = { summary: false }   → truthy，进入 if
def.wire.viewSchema = undefined
undefined.parse()   → TypeError: Cannot read properties of undefined (reading 'parse')
```

`restore()` 在 fold 循环里抛错，被 `dsh-session-query` 的 `preparedProjections` 接住并转成：

```
failed to project session "<id>": Cannot read properties of undefined (reading 'parse')（gateway/internal）
```

**所有会话的历史加载全部失败。**

### 第二条致命路径：共享 key 的 summary 比较

`dsh-session-projection/src/index.ts:419`：

```js
if (existing.def.wire?.summary !== erased.wire?.summary) {
  throw new Error(`... already registered with summary=${...}; refusing to share it with summary=${...}`)
}
```

官方 `subagentModelSelectionPolicy` 的定义**完全没有 `wire`**（`model-selection-state.ts:33-46`），
所以它的 `wire?.summary` 是 `undefined`。

若本插件传 `summary: false`：

- 本插件先注册 → 官方注册时 `false !== undefined` → **抛 refusing to share**
- 官方先注册 → 本插件注册时同样抛错

**两条路都会让投影系统失效。**

### 防护

两个插件各自加了启动期断言：

```js
// preflight：硬性禁止 wire
if ('wire' in definition) {
  throw new Error('team-preflight: projection for "subagentModelSelectionPolicy" must stay host-only...')
}

// badge：要求 wire 三字段齐备（viewSchema.parse / view / summary）
function assertWireShape(wire) {
  if (wire === undefined) return undefined
  if (typeof wire.viewSchema?.parse !== 'function') {
    throw new TypeError('... requires a viewSchema with .parse()')
  }
  if (typeof wire.view !== 'function') {
    throw new TypeError('... requires a view() function')
  }
  if (!('summary' in wire)) {
    throw new TypeError('... requires an explicit summary field')
  }
  return wire
}
```

**注册阶段就失败**，而不是等用户加载历史时才崩。

> 更正（2026-11-28 审计 W1-F-19）：这里原写「**启动即失败**」，夸大了失败模式。
> badge 的 `assertWireShape` 在 `registerPolicyProjection` 内抛出，而外层
> `register()` 的 try/catch 会**吞掉并降级**为一条 `ctx.logger.warn`
> （见 index.js 的 register 实现）——实际结果是「投影不注册、徽标仍可用」，
> 不是整个 Host 半边启动失败。

> 更新（2026-11-24）：本节代码块此前只有 viewSchema/view 两检查，漏了 `'summary' in wire`，
> 与本文件 §六「三字段齐备」的文字规则、以及 index.js:297-316 的现行三检查实现不一致
> （审计定谳为「文档漂移」——代码本身三检查有效）。现补齐为与实现一致的三检查。

---

## 三、`apply` 契约

### 规则

> **共享 key 的 `apply` 必须与官方逐字一致。**
> 独立 key 的 `apply` 可以有自己的策略，但拒绝输入时必须留下日志。

### 为什么共享 key 必须一致

注册表在 `restore()` 里这样折叠事件（`:748`）：

```js
for (let index = startIndex; index < events.length; index++) {
  state = def.apply(state, event)     // ← 没有 try/catch
}
```

**`apply` 抛错会直接中断 restore。** 而共享单元只有一个 `def` —— **谁先注册谁的定义生效**。

若本插件的宽松 `apply` 先注册：

| 输入 | 官方 apply | 本插件宽松 apply |
|---|---|---|
| 空数组 | `throw` | 静默返回原状态 |
| 缺 model 的 route | `throw` | 静默返回原状态 |
| 重复 route | `throw`（`assertAllowedModelRoutes` 检测） | **未检测** |

后果：畸形数据流进授权判断，`subagentModelSelectionPolicy()` 返回重复项或 `[]`，
而 `assertAllowedModelSelection` 对 `[]` 的处理是「一律拒绝」——
**授权语义被悄悄改变，且无人知道。**

因此本插件改为**与官方逐字一致**：

```js
apply: (policy, event) => {
  if (policy !== null || event.type !== 'subagent/model-selection-policy') return policy
  const { allowedModels } = event.data
  assertAllowedModelRoutes(allowedModels)        // 含重复检测
  if (allowedModels.length === 0) {
    throw new Error('subagent/model-selection-policy requires at least one route')
  }
  return allowedModels
}
```

`assertAllowedModelRoutes` 的完整语义（`model-selection.ts:42-62`）：

1. 必须是数组
2. 每项必须是非 null 对象、非数组
3. `provider` / `model` 必须是非空字符串
4. **不允许重复路由**

### 独立 key 的策略

badge 的 `subagentRouteBadgePolicy` 不与任何单元共享，因此可以有自己的策略。
但「静默丢弃」会让徽标显示过期值而无提示，因此拒绝时 **必须 warn**。

---

## 四、`stateVersion` 契约

共享单元的 `stateVersion` 必须与官方一致，否则注册时直接抛错（`:414`）：

```js
if (existing.def.stateVersion !== erased.stateVersion) {
  throw new Error(`... already registered at stateVersion X; refusing to share it with stateVersion Y`)
}
```

当前：

| key | stateVersion | 官方值 |
|---|---|---|
| `subagentModelSelectionPolicy` | `1` | `1` ✅ |
| `subagentRouteBadgePolicy` | `1` | 无官方定义（独立 key） |

**修改 fold 语义时必须同时 bump `stateVersion`**，否则旧 checkpoint 会被错误复用。

---

## 五、注册时机契约

### 规则

> **投影注册是 effect，由 context 拥有。在 `apply` 里注册一次，disposer 由拥有它的作用域持有。**
>
> 更正（2026-11-28 审计 W1-F-19）：badge 的实际写法是
> `ctx.inject(['sessionProjections'], (scope) => { ... return () => disposeHandle() })`
> ——disposer 由 `ctx.inject` 的注入作用域持有（服务销毁/插件卸载时执行），
> 并非 `ctx.effect`。两种写法都满足「注册一次、由 context 拥有」，
> `test-integration.mjs` 还专门断言本插件**不**使用 `ctx.effect` 持有投影。
> 规则以「有作用域持有 disposer」为准，不强制某一种 API。

### 反例（已修复）

早先 `readAllowedModels()` 每次调用都 `register` / `dispose`：

- `refs` 归零时该 unit 退出 live drive，`summaryKeySet` 失效
- 下次注册用**全新 Registration + 全新 WeakMap** → 从 `init` 重新折叠整条日志
- 每次工具调用付一次全量重折代价

现在改为 `apply` 注册一次，`WeakMap<ctx, handle>` 持有。

---

## 六、检查清单

新增或修改投影注册时，逐项确认：

- [ ] key 是否与官方某个 key 相同？相同则视为**共享**，`wire` 必须省略
- [ ] 若带 `wire`：`viewSchema` 有 `.parse()`？`view` 是函数？三个字段齐备？
- [ ] `stateVersion` 与官方一致？
- [ ] 共享 key 的 `apply` 与官方逐字一致（含 `assertAllowedModelRoutes` + 空数组拒绝）？
- [ ] 独立 key 的 `apply` 拒绝输入时有 warn？
- [ ] 注册发生在 `apply` 内，且 disposer 有作用域持有（`ctx.effect` 或可选注入回调的返回值）？
- [ ] 卸载后 `refs` 归零，不残留？

---

## 七、验证方式

```bash
# 客户端行为测试（React/ModuleLoader 替身）与 Host 集成测试都是**开发态套件**：
#   test/test-client.mjs / test/test-integration.mjs
# 1.1.0 起测试脚本不在发布包（files[] 不含 test/、scripts/，仓库也不再跟踪；
# 开发时从历史归档恢复），发布 manifest 无 scripts，npm test / npm run test:* 不是有效入口。
# 恢复后在插件目录直接运行：
node test/test-client.mjs
node test/test-integration.mjs

# 契约检查（官方 ENTRY 检查，可独立运行）
npx dsh-standards check <plugin-dir> --scope entry --entry-claim static
```

**注意**：单元测试全绿**不代表**契约正确 —— 2026-11-18 事故时 90 项单元测试全部通过，
但真实注册表一运行就崩。必须跑集成测试。
