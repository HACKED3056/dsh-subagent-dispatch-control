# 插件开发规范符合性

本文档记录两个插件按 DSH 官方插件规范（`dsh-plugin-guide` + `dsh-standards`）
的自检结果，以及踩过的坑。

> **本报告不是认证、安全审计或市场准入。** `dsh-standards` 是第三方检查器，
> 与 DSH 官方无关。ENTRY `recognized` 不等于运行时通过，`static` 不是 pass，
> `not-run` 不是 pass。

---

## 一、检查结果

检查器：`dsh-standards@1.6.12`，宿主版本 `0.2.2-rc.3`。

```sh
npx -y dsh-standards@1.6.12 check <plugin-dir> \
  --scope entry --entry-claim static --no-exec --host-version 0.2.2-rc.3
```

| 插件 | Status | Blocking | Hygiene | 说明 |
|---|---|---|---|---|
| `@local/dsh-subagent-route-badge` | **pass** | 0 | 0 | ENTRY recognized |
| `dsh-team-preflight` | **pass** | 0 | 0 | ENTRY recognized |

### 三层状态（`dsh-levels`）

| 层 | 状态 | 说明 |
|---|---|---|
| ENTRY | `recognized`（static claim） | 包形状、入口、patch、版本范围、metadata 均通过 |
| FLOW | `not-run` | 未执行 J1–J8 用户旅程；**不是 pass** |
| BOOST | `not-measured` | 未做 LEV-1–8 实践取证；**不是 pass** |

**FLOW 和 BOOST 需要运行时证据，当前未采集。** 按证据纪律，这里如实记为
`not-run` / `not-measured`，不写成通过。

---

## 二、manifest 契约（参考官方 recipe）

两个插件的 `package.json` 参考了官方 `recipes.md` 的最小形状，但**实际字段按各自需要有所扩展**
（例如 badge 需要 `dsh.client`、`exports["./client"]`、`files` 里包含 `vendor` 与 `locale`；
preflight 的 `main` 是 `./lib/index.js`）。

下面是**最小模板**，用于说明哪些字段是契约必需的；实际清单以各自的 `package.json` 为准。

```json
{
  "name": "...",
  "version": "1.3.0",
  "license": "MIT",
  "type": "module",
  "main": "./index.js",
  "exports": { ".": "./index.js" },
  "files": ["index.js", "cordis.patch.yml"],
  "engines": {
    "node": ">=24.9.0",
    "dsh": ">=0.2.2-0 <0.3.0"
  },
  "peerDependencies": {
    "@deepseek-ai/dsh": ">=0.2.2-0 <0.3.0"
  },
  "peerDependenciesMeta": {
    "@deepseek-ai/dsh": { "optional": true }
  },
  "dsh": {
    "manifestVersion": 1,
    "kind": "plugin",
    "bundle": { "patch": "./cordis.patch.yml" },
    "capabilities": [],
    "labels": []
  }
}
```

### `engines.dsh` 的 `-0` 下界是必须的

```json
"dsh": ">=0.2.2-0 <0.3.0"     ✅ 包含 0.2.2-rc.3
"dsh": ">=0.2.2 <0.3.0"       ❌ 不包含（prerelease 排在 release 之前）
```

宿主自 `0.2.1-alpha.4` 起**只读这个字段**，有它时忽略 `peerDependencies`。
写错会让宿主拒绝加载。

### `capabilities` 按静态触发面声明

| 插件 | 静态触发 | 声明 |
|---|---|---|
| badge | 无（`ctx.tools.register` / `ctx.fs` / `ctx.web` 等均未命中） | `[]` |
| preflight | `ctx.tools.register(` | `["tools:register"]` |

**`[]` 是显式的「不使用任何能力」声明，不是占位。** 一旦声明了数组（哪怕空），
任何未声明的静态触发都会从 WARN 升级为 **FAIL**。

### `labels` 只在需要时声明

`C-13.2` 只在特定能力下要求 label：

| 能力 | 必需 label |
|---|---|
| `system-prompt:write` | `prompt-modification` |
| `llm:adapter` + `network:egress` | `third-party-model-provider` |
| `network:ingress` | `remote-access` |
| 声明了 `dsh.upstream` | `mirror` |

两个插件都不命中，故 `labels: []`。

**禁止**使用 `official` / `verified` / `certified` / `secure` / `audited`
——这些词会被当作背书声明，直接 FAIL。

---

## 三、踩过的坑

### 坑 1：`ctx.configForms` 直接访问让整个 client 插件不加载

**症状**：徽标 UI 完全不显示。但 bundle 加载、模块解析、slot 契约全部正常。

**根因**：`configForms` 是可选服务，故意没写进 `inject: ['slots','locale']`。
但 Cordis 的 context 是 **Proxy**，get 陷阱对未 inject 的属性**同步抛错**
（`cordis/src/reflect.ts:152`）：

```js
throw new Error(`cannot get property "configForms" without inject`)
```

而 `apply` 里有 4 处 `ctx.configForms` 直接访问，**第一处就在函数开头**。
于是 `apply` 立即抛错，末尾的 `ctx.slots.inject(...)` 永远执行不到。

**修复**：所有**读取**可选服务的地方必须走 `ctx.get()`（`reflect.get`，不做 inject 检查）：

> 口径更正（2026-11-28 审计 W1-F-24）：本文件早先写成「所有可选服务必须走 `ctx.get()`」，
> 与实现方式不完全一致，容易让 reviewer 误报。**两条都合法**：
> 1. `ctx.get?.('name')` + try/catch 静默降级（读点用，例如 `configFormsOf`）；
> 2. `ctx.inject(['name'], (scope) => { ...; return disposer })` 可选注入
>    （需要订阅/生命周期时用，例如白名单 store、模型目录、Host 的 sessionProjections）。
>
> 唯一红线是：**可选服务绝不能写进 `export const inject = []` 或 package.json 的
> `dsh.client.inject`**——那会变成硬依赖，服务缺失时整个半边不 materialize。

```js
const configFormsOf = () => {
  try {
    return ctx.get?.('configForms')
  } catch {
    return undefined
  }
}
```

**防护**：跨插件的 `ctx.X` 源码扫描位于 `02-team-preflight/test-integration.mjs` 的 §10（扫描对象是本插件的 `client.js`）与 §11（扫描 02 自身 `lib/`）——任何 `ctx.X` 直接访问，若 X 既不在 `inject` 里、又不在 `ctx.inject([...])` 可选注入里，测试失败。本插件自己的 `test-integration.mjs` 只含 §0–§8，不含该扫描。

### 坑 2：`wire` 缺 `viewSchema` 让全部会话历史加载失败

**症状**：`failed to project session "...": Cannot read properties of undefined
(reading 'parse')（gateway/internal）`，所有会话打不开。

**根因**：投影注册表写的是

```js
if (def.wire !== undefined) values[key] = def.wire.viewSchema.parse(...)
```

——**只看 `wire` 是否存在，不检查 `viewSchema`**。于是
`wire: { summary: false }`（想省掉会话摘要 payload）会让 `def.wire` 为 truthy
而 `viewSchema` 为 undefined，直接崩。

**第二条致命路径**：与官方共享 key 时，`wire.summary` 必须一致
（`index.ts:419`）。官方定义无 `wire`，`summary` 是 `undefined`；
传 `false` 就 `false !== undefined` → 抛 `refusing to share`。

**修复**：
- preflight（共享 key）：硬性断言 `if ('wire' in definition) throw`
- badge（独立 key）：`assertWireShape()` 要求三字段齐备

**规则**：`wire` 要么三字段齐备，要么整个省略。**不存在「只给 summary」的写法。**

详见 `docs/badge/PROJECTIONS.md`（63-合并 M3：01 文档已移入 docs/badge/）。

### 坑 3：模块级 await（`DSC-10`）

**症状**：检查器报 `WARN C-10.1`。

**原写法**：

```js
const z = await loadSchemastery()   // 模块级 await
```

**问题**：模块级 await 让每个 importer 的求值等待，宿主无法注入清理。
更糟的是 `loadSchemastery()` 失败时**静默降级**成没有 volatile 的 fallback
schema，导致 settings 通道神秘失效——用户只看到「插件没装」。

**修复**：改用静态 import，失败会在加载期清晰抛出。

```js
import zImport from './vendor/node_modules/@deepseek-ai/schemastery/lib/index.mjs'
const z = typeof zImport === 'function' && typeof zImport.object === 'function'
  ? zImport
  : undefined
```

### 坑 4：`PostToolDecision.content` 是**替换**语义

**症状**：委派子代理时，工具输出变成只有路由标记，子代理名称丢失。

**根因**：误用 `downstream.content`（决策对象，没有 content）而非
`result.content`（执行结果）。`content` 是替换不是追加，于是原输出被整个替换。

**修复**：从 `result.content` 取原内容再拼接。

---

## 四、未完成的证据

按证据纪律，以下项**未采集**，不能写成通过：

| 项 | 状态 | 需要什么 |
|---|---|---|
| FLOW J1–J8 | `not-run` | 安装/卸载/启用/禁用/配置/首次成功/权限/升级的运行时记录 |
| BOOST LEV-1–8 | `not-measured` | 逐实践的十三字段证据卡 |
| ENTRY runtime claim | `NA` | `--runtime` 或 `--host` 的实际启动证据 |
| 安全审计 | 未做 | `--scope security` 是静态扫描，不等于安全审计 |

**ENTRY 的 `recognized` 只说明包能被识别。** 它不保证运行时行为正确，
也不覆盖 FLOW（用户旅程是否顺畅）和 BOOST（是否用好 Cordis）。

---

## 五、复现检查

```sh
# 单元测试（纯函数逻辑）
cd ~/.dsh/plugins/dsh-subagent-dispatch-control && node test/test.mjs

# 集成测试（含投影契约、client inject 扫描）
cd ~/.dsh/plugins/dsh-subagent-dispatch-control && node test/test-integration.mjs

# 官方 ENTRY 检查
npx -y dsh-standards@1.6.12 check <plugin-dir> \
  --scope entry --entry-claim static --no-exec --host-version 0.2.2-rc.3

# 三层自检
npx -y -p dsh-standards@1.6.12 dsh-levels <plugin-dir> --format json
```
