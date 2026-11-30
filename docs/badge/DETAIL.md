# 子代理模型快速切换

给官方已有的子代理模型选择接口加一个常驻下拉，让「这次委派用哪个模型」一步可切。

## 它做什么，不做什么

| 做 | 不做 |
|---|---|
| 从官方白名单读取可选路由 | ❌ 不修改主会话的模型 |
| 记住你选中的路由，供下次委派使用 | ❌ 不写 `agentOptions` 插件配置 |
| 显示当前选择与连接状态 | ❌ 不篡改任何官方 UI 槽位 |

**核心约束：绝不调用 `modelDirectories.directoryFor(sessionId).select()`。**
那是主会话的模型目录，调用它会切换主模型——这不是本插件的目的。

## 官方设计依据

### 1. 子代理模型怎么来的

`dsh-subagent/src/child-agent.ts:98-119`（节选）：

> 行号说明（2026-11-28 审计 W1-F-20）：本行号与 `client.js` 头注释里的
> `child-agent.ts:100-121` 历史上不一致（两处至少一处过期），而本环境
> `app.asar` 不可读、无法逐行核对。现已统一为本文这一处（98-119），
> `client.js:6` 同步改成同一范围并标注「无法核对」。升级 DSH 后请按实际
> 源码重新核对一次。

```ts
export function resolveChildAgentOptions(parent, requested, childDepth) {
  const parentOptions = parentAgentOptionsForDelegation(parent)
  const resolved = {
    ...parentProvider !== undefined ? { provider: parentProvider } : {},
    ...parentModel !== undefined ? { model: parentModel } : {},
    ...parentReasoningEffort !== undefined ? { reasoningEffort: parentReasoningEffort } : {},
    ...parentMaxTokens !== undefined ? { maxTokens: parentMaxTokens } : {},
    ...requested,          // ← 工具调用时传入的覆盖
    subagentDepth: childDepth,
  }
  const routeChanged = resolved.provider !== parentProvider || resolved.model !== parentModel
  if (routeChanged && requested?.reasoningEffort === undefined) delete resolved.reasoningEffort
  return resolved
}
```

**子代理路由 = 父代理路由 + 调用时覆盖。** 不传就继承。

### 2. 多模型并存靠白名单

`dsh-tool-subagent/src/model-selection-settings.ts`：

```ts
static Config = z.object({
  enabled: z.boolean().default(false).volatile(),
  allowedModels: z.array(AllowedModelRouteSchema).default([]).volatile(),
})
```

namespace = `subagent-model-selection-settings`，结构 = `{ enabled, allowedModels: [{provider, model}] }`。

**`allowedModels` 里的每个路由都可以被子代理使用**——这就是「多个 agent 模型同时选择」的实现方式。

### 3. 显式选择的前置条件

`dsh-tool-subagent/src/index.ts`：`modelSelection: true` 时，`subagent` 工具才暴露 `provider` / `model` / `reasoning_effort` 字段。

### 4. 三层优先级

README 第 79 行原文：

> Static `provider.agentRouteDefaults`, when present, form the provider/model baseline; **tool configuration and model fields overlay it** before route-aware effort merging and exact-route preflight.

```
1. provider.agentRouteDefaults   后端默认
2. config.agentOptions           插件实例配置（cordis.patch.yml，需重启）
3. 工具调用参数                   每次委派显式指定（受白名单约束）
4. 都没给                        继承父代理
```

本插件对应第 3 层——**只影响下一次委派，立即生效，不动任何配置**。

## client.js 职责地图（单文件，3463 行）

> W1-F-07（62 结构重构批次）：本文件受 `window.__ModuleLoader__.load({ id, factory })`
> **单文件注入约束**，因此不物理拆包；改为在 factory 内按职责分区（全文检索锚点
> `── [X]`，X 为 A–L）。为什么不能拆成多个文件见下节「构建边界评估」。

| 分区 | 内容 | 定位线索（函数名） |
|---|---|---|
| `[A]` 常量区 | 平台模块获取 / namespace / 存储键 / 写入纪律 / 诊断键 / 样式常量 | `SELECTION_NS`、`BRIDGE_NS`、`STORAGE_KEY`、`SESSIONS_CAP`、`WRITE_TIMEOUT_MS`、`DIAG_KEY`、`MENU_MAX_WIDTH`、`EFFORT_INDENT`、`triggerStyle` |
| `[B]` 会话表 I/O | Host `sessions` 表的唯一读写入口（解析 / 容量裁剪 / 单次 mutate / 统一写入链） | `entryOf`、`parseSessions`、`trimSessions`、`mutateOnce`、`writeSessionsTable` |
| `[C]` 扩展点 | provider 注册表（window 全局扩展点，带版本化） | `REGISTRY_VERSION`、`registry` |
| `[D]` 路由原语 | 身份键 / effort / 等价比较 / 序列化 | `routeText`、`routeKey`、`effortOf`、`sameRoute`、`hostTierRouteOf`、`serializeSelection`、`parseStoredRoute` |
| `[E]` 选择存储 | localStorage 按会话 + 跨标签页同步 | `createSelectionStore`（含 `watchStorage`） |
| `[F]` Host 桥接写入 | 会话表合并 → 单次写入 → 重试状态机 → 绑定器；只读探针；桥接纪元 | `mergeSelectionIntoSessions`、`createSessionWriter`、`createRetryWriter`、`createHostSyncBinder`、`createHostProbes`、`createBridgeEpoch` |
| `[G]` 白名单存储 | 官方 `subagent-model-selection-settings` 读取（按条容错）+ 恒定外层壳（晚到自愈） | `createAllowlistStore`、`createAllowlistBridge` |
| `[H]` 模型目录索引 | 官方只读目录 → reasoning / 显示名 / 能力判定 | `reasoningKey`、`buildReasoningIndex`、`buildNameIndex`、`supportedEffort`、`createCatalogStore` |
| `[I]` 默认 provider | 徽标文案、圆点颜色与「本会话是否可用」判据 | `toneColor`、`defaultProvider.resolve` |
| `[J]` 视图组件 | 触发器 + 菜单 + 子视图构建器 | `OptionRow`、`renderBadgeTrigger`、`buildModelRows`、`buildEffortRows`、`buildDeepRows`、`buildMainRows`、`buildProviderSections`、`RouteBadge` |
| `[K]` 槽位外壳 | 投影 hook + 桥接同步三 effect | `useHostBridgeSync`、`makeSlotComponent`（`SubagentRouteBadge`） |
| `[L]` 插件对象 | inject / apply（服务装配 + 槽位注册）+ factory 级工具 | `createDiagnose`、`apply` |

### 函数长度（重构前 → 重构后）

| 函数 | 前 | 后 | 处理方式 |
|---|---:|---:|---|
| `factory`（ModuleLoader 外壳） | 3067 | 3389 | 不拆：它就是单文件注入单元（见下节） |
| `apply` | 797 | 190 | 拆出诊断 / 桥接同步 / 探针 / 纪元 / 白名单壳 / 定时器登记 |
| `RouteBadge` | 516 | 181 | 菜单分区拆为 6 个构建器 + provider 解析 + 触发器渲染 |
| `makeSlotComponent` | 229 | 98 | 三个 effect 并入 `useHostBridgeSync` |
| `SubagentRouteBadge` | 227 | 96 | 同上 |
| `createHostSyncBinder` | 350（重构中期形态） | 24 | 拆为 merge / 单次写入 / 重试状态机 / 绑定器 |
| **除 factory 外最长函数** | **797** | **190** | — |

### 构建边界评估（为什么不能拆成多个文件）

1. **注入契约以「一个文件 = 一个模块」为单位**：`client.js` 顶层是
   `window.__ModuleLoader__.load({ id: '@local/dsh-subagent-route-badge', factory(require) { … } })`。
   宿主 client bundle 加载器按 id 注册**这一个 factory**，文件本身是注册单元。
2. **factory 的 `require` 是宿主平台模块表，不是文件系统解析器**：本文件只
   `require('react')`、可选 `react-dom`、可选 `@deepseek-ai/dsh-client-ui-primitives`。
   没有相对路径 `require('./xxx.js')` 能力，因此 factory 内无法引用同目录其他文件。
3. **清单只声明一个 client 入口**：`package.json` 的 `exports['./client']` 与
   `dsh.client = { platform: 'web', inject: [...] }` 指向单一 `client.js`；
   宿主按清单组装 bundle，不会去解析额外文件。
4. **拆包必须引入构建步骤**：要把多文件重新打回单文件，需要 rollup/esbuild 之类
   构建链与产物对账。本插件当前是「源码即部署副本」（全量 cp + sha256 对账，无构建产物），
   引入构建会改变部署与审计方式，属构建体系变更，超出结构重构批次范围。
5. **结论**：在不改宿主 bundle 契约、不引入构建链的前提下，拆文件的唯一代价是
   「部署对账失效 + 运行时加载失败」。因此本批只做 **factory 内部分区**：
   分区横幅 + 相关纯函数聚簇 + 常量集中，把最小可改单元（除 factory 外最长函数）
   从 797 行降到 190 行，而单文件注入契约、导出与行为零变更（01 套件 474/0、
   86/0 与基线逐字相等）。

## 数据来源

| 数据 | 来源 |
|---|---|
| 可选路由 | `configForms.get('subagent-model-selection-settings')` 的 `allowedModels` |
| 当前主代理路由 | 会话 `modelSelection` 投影（**只读**） |
| 用户选中 | 本插件 localStorage，**每会话一键**：`dsh.subagentRouteBadge.selection:<sessionId>`（旧全局键 `dsh.subagentRouteBadge.selection` 仅作升级过渡回退，见 client.js 的 createSelectionStore） |

> 更正（2026-11-28 审计 W1-F-18）：早先这里只写全局键。X13 起选择按会话独立，
> 全局键在任一会话首次新写后即退役。

## 圆点含义

只有两种状态，**颜色只由「本会话是否真的能用这条路由」决定**（`usableHere`）：

- 🟢 **绿** = 已连接：子代理能按当前选择工作
  - 选「继承」且父代理路由已知
  - 选中的路由在本会话的授权策略里（会话创建时冻结的那份），
    **即使它已经被从设置的白名单里删掉也仍然是绿**
- 🔴 **红** = 未连接：当前选择无法工作
  - 本会话没有授权该路由（例如设置在会话创建后才加的 → 「需开新会话后可用」）
  - 官方「允许子代理选择模型」开关关闭且本会话未授权
  - 没有任何选择也没有父路由可继承

> 更正（2026-11-28 审计 W1-F-13）：早先这里写「选了某路由且它在白名单内 = 绿 /
> 不在白名单内 = 红」，与实现相反。实现里 `inConfig`（是否在当前设置里）
> **只参与不可用时的措辞**，不参与颜色——判据见 client.js 的 `defaultProvider.resolve`
> 与其 `tone` 计算。按旧文档会把「设置里删了但本会话已授权」（实际为绿）
> 误判成插件 bug。

**不会出现第三种颜色。** 未知状态一律按红色处理。

## 选择如何传给委派

这是本插件的关键链路：

```
用户在徽标菜单里选中路由
    ↓ 写入 localStorage（浏览器本地）
    ↓ 同时写入 settings namespace 'subagent-route-badge'（跨端）
       浏览器：configFormsOf().get(ns).mutate(ops)     ← 见 client.js 的 write()
       Host：  ctx.settings.describe() 读到该 value
    ↓
dsh-team-preflight 的 check_subagent_selection 工具读取该值
    ↓
模型在委派前知道「用户选了什么」
    ↓
调用 subagent(provider, model) 时带上该路由
```

> **2026-11-18 更正**：早先这里写的是 `ctx.remote.settings.mutate(ns, ops, revision)`，
> 与实现不符。实际走的是 `configForms` 通道（与 Settings 界面同一路径），
> 契约见 `dsh-client-ui-settings/src/client/config-form.ts`：
> `mutate(ops, expectedRevision?) → Promise<boolean>`。
> `true` = Host 接受，`false` = Host 拒绝（已内部恢复读取）。

**为什么需要这条链路**：浏览器端的 localStorage 在 Host 进程里不可见。要让「模型知道用户选了什么」，必须走 DSH 官方的 settings 通道。

**委派时的提示**：`dsh-team-preflight` 会在每次 `subagent` / `subagent_fork` 后注入一条消息，包含：

- 本次实际使用的模型（继承 / 显式）
- Team 模式状态（已开启 / 未开启 / 服务不可用）
- 界面选择与实际是否一致（不一致会标 ⚠）

## 用法

1. 点头部「子代理模型」徽标
2. 选一个白名单路由，或选「继承主代理路由」
3. 下次委派时带上该路由（模型侧调用 `subagent(provider, model)`）

菜单底部固定提示：**此处选择仅影响后续委派，不改变当前会话模型**。

## 白名单为空怎么办

菜单会提示去设置里添加：

> 设置 → 插件 → 子代理 → 模型选择

那里可以勾选任意多个模型（这就是官方的多模型并存界面）。

## 扩展点

```js
const api = window.__DSH_SUBAGENT_ROUTE_BADGE__
const off = api.register({
  id: 'my.provider',
  order: 10,
  resolve({ selectedRoute, allowlist, parentRoute, sessionId, t }) {
    if (!allowlist?.some(r => r.provider === 'my-provider')) return null
    return { label: '自建: ...', detail: '...', tone: 'on' }
  },
  sections: () => [{ id: 'mine', title: '我的', items: [{ id: 'a', label: '切到 A', onSelect() {} }] }],
})
```

`tone` 支持 `'on'`（绿）/ `'off'`（红）；**其它值一律按红色（未连接）处理，没有灰色态。**

## 已知限制

- **选择以浏览器本地为准**：主存储是 localStorage（按会话一键），换浏览器/清缓存会丢；
  同时会**尽力同步**到 Host 的 `subagent-route-badge` settings 表（`sessions` 键），
  供 `dsh-team-preflight` 的 `check_subagent_selection` 读取。
  同步失败（configForms 缺失 / Host 拒绝 / 传输失败）不影响本地选择，但会在控制台
  warn 一次（耗尽重试后）。见「选择如何传给委派」一节。
  > 更正（2026-11-28 审计 W1-F-18）：早先这里写「只存在于浏览器本地」，与本文件
  > 自己的同步链路描述矛盾。
- **不改 `agentOptions`**。那是插件实例配置，不在 `configForms` 暴露范围内，插件无权修改；如需改子代理默认模型，请编辑 profile 的 `cordis.patch.yml` 并重启。
- **白名单来自配置文档的当前值**，而每个会话在创建时会冻结当时的白名单（`subagent/model-selection-policy` 事件）。已有会话的授权不会因改设置而变。
- 子代理会话里不显示此徽标（与官方子代理 UI 重复）。

## 更新 vendor（schemastery）

插件内嵌了一份 `@deepseek-ai/schemastery` 副本，位于 `vendor/node_modules/@deepseek-ai/schemastery/`。

> vendor 复制范围（2026-11-28 审计 W1-F-16）：`vendor/` 是**上游包的整包副本**
> （schemastery + cosmokit + @standard-schema/spec，共 22 个文件），其中运行时
> 真正被 import 链走到的只有 `schemastery/lib/index.mjs` 与 `cosmokit/lib/index.js`
> （外加各自 package.json）。其余文件（`lib/index.cjs`、`src/*.ts`、LICENSE/README、
> `@standard-schema/spec` 整个包）与运行无关。
> **保留整包是刻意选择**：裁剪会让「从上游 tarball 重新提取」的对账步骤不成立，
> 也无法用上游校验和验证副本完整性；升级 vendor 时按整包替换、不手工裁剪。
> 这属于**接受包体积/噪音的已知取舍**，不是遗漏清理。

**import 链事实（62 结构重构批次 W1-F-16 复核，逐文件 grep + sha256）**：

- 运行入口：`index.js` 第 110 行 `import zImport from
  './vendor/node_modules/@deepseek-ai/schemastery/lib/index.mjs'`。
- `schemastery/lib/index.mjs` 第 1 行（也是唯一 import）
  `import { … } from "@deepseek-ai/cosmokit"` → 解析到 `vendor/…/cosmokit/lib/index.js`；
  该文件自身**零 import**（自包含）。
- `schemastery/lib/index.cjs` 不被使用：`index.js` 是 ESM（`package.json` 的
  `"type": "module"`），走 `exports.import` 分支。
- `@standard-schema/spec` 运行时零使用：它只出现在 `schemastery/package.json` 的
  `dependencies` 与 `schemastery/src/index.ts` 的类型 import 里；`dist/index.js`
  实测为 0 字节（纯类型占位）。整包 5 个文件都不在任何运行 import 链上。
- `client.js` **完全不 import vendor**：浏览器侧只 `require` 宿主平台模块
  （`react` / 可选 `react-dom` / 可选 `@deepseek-ai/dsh-client-ui-primitives`）。

按严格口径，运行时必需 = 2 个入口（schemastery/lib/index.mjs、cosmokit/lib/index.js）
+ 2 个 `package.json`（ESM exports/main 解析）= **4/22**；其余 **18/22** 不在运行
import 链上。任务口径记为「16/22 运行时无关」，差异来自是否把 `lib/index.cjs` 与
两个包的清单/证书算入「运行时相关」；两种口径结论一致：**整包保留、本轮零改动**。

62 批次对账结果（`sha256sum` 逐文件比对 61 稳定版）：**22/22 文件哈希完全相同**，
本批对 `vendor/` 无任何增删改。

### 为什么需要 vendor

DSH 的 settings 机制要求插件 Config 带 `volatile` 字段（`dsh-settings/src/schema.ts:37` 的
`volatileForm()` 只列出含 volatile 元数据的 schema）。而 `volatile` 依赖 schemastery 3.19 的
`toJSON()` 生成的 `{uid, refs}` 结构。

插件目录经 `link:` 安装，看不到 profile 的 `node_modules`；profile 里的是 3.18.4，
结构不匹配会触发 `Cannot read properties of undefined (reading 'validate')`。
Node 又无法 import asar 内文件（`ERR_MODULE_NOT_FOUND`），因此把 asar 内的 3.19.0 复制进来。

### DSH 升级后如何更新

1. 从 `D:\software\dsh\resources\app.asar` 提取 schemastery：
   ```
   dsh/node_modules/@deepseek-ai/schemastery/
     ├── lib/index.mjs
     ├── lib/index.cjs
     ├── package.json
     └── LICENSE
   ```
   同时提取它的依赖 `dsh/node_modules/@deepseek-ai/cosmokit/`。

2. 覆盖到插件的 `vendor/node_modules/@deepseek-ai/` 下。

3. 更新 `index.js` 里的 `EXPECTED_SCHEMASTERY_VERSION` 常量为新版本号。

4. 重启 DSH，检查日志里是否出现：
   ```
   subagent-route-badge: vendored schemastery X.Y.Z OK
   ```

### 版本不匹配的征兆

启动日志会出现：
```
subagent-route-badge: vendored schemastery A.B.C does not match the expected X.Y.Z.
The settings bridge may fail with a "validate" error.
```

此时「界面选择同步到 Host」会失效，但徽标本身仍能显示和选择（只是 Host 读不到）。
