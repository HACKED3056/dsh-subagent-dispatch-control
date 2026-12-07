# 插件开发规范符合性

本文档记录两个插件按 DSH 官方插件规范（`dsh-plugin-guide` + `dsh-standards`）
的自检结果，以及踩过的坑。

> 版本区间头注：本文 @02-team-preflight 1.4.1 / @01-route-badge 1.3.1（2026-11-24 复核；manifest 现值见 capabilities 表——M5 增 system-prompt:write / prompt-modification）。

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

## 二、manifest 契约（按官方 recipe）

两个插件都采用官方 `recipes.md` 的最小 `package.json` 形状：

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
| preflight | `ctx.tools.register(`（另有 `systemPrompt.section` 写入，见下） | `["tools:register", "system-prompt:write"]` |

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

preflight 声明 `labels: ["prompt-modification"]`（与其经 `ctx.get?.('systemPrompt').section(...)` 写系统提示的语义对齐；`dsh-standards` 静态扫描因触发形态不同未报，但语义上确属 `system-prompt:write`）；badge 不写系统提示，仍为 `labels: []`。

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

**修复**：所有可选服务必须走 `ctx.get()`（`reflect.get`，不做 inject 检查）：

```js
const configFormsOf = () => {
  try {
    return ctx.get?.('configForms')
  } catch {
    return undefined
  }
}
```

**防护**：`test-integration.mjs` 第 10 节做源码扫描——任何 `ctx.X` 直接访问，
若 X 既不在 `inject` 里、又不在 `ctx.inject([...])` 可选注入里，测试失败。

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

详见 `docs/PROJECTIONS.md`。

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

> **测试脚本不在发布包**：以下套件只存在于开发态（`test/`、`scripts/` 不在 `files[]`，1.1.0 起仓库也不再跟踪；开发时从 `历史归档-测试脚本-*.zip` 恢复），故不再给可直接执行的 `node test/...` 命令。

```sh
# 单元测试（纯函数逻辑）
cd ~/.dsh/plugins/dsh-team-preflight && test/test.mjs

# 集成测试（含投影契约、client inject 扫描）
cd ~/.dsh/plugins/dsh-team-preflight && test/test-integration.mjs

# 官方 ENTRY 检查
npx -y dsh-standards@1.6.12 check <plugin-dir> \
  --scope entry --entry-claim static --no-exec --host-version 0.2.2-rc.3

# 三层自检
npx -y -p dsh-standards@1.6.12 dsh-levels <plugin-dir> --format json
```

---

## 六、源码级硬约束（本仓库评审与测试纪律）

> 本节收编原先散落在 AGENTS.md 的六条源码级硬约束，适用于本仓库当前单包（`lib/` 与
> `client.js`）。约束**按名称引用，不写编号**：仓库内不同文档与测试注释曾出现互不一致的
> 「第 N 条」，编号本身就是漂移源。日常行为契约见 `AGENTS.md`，本节只负责源码与评审口径。
>
> 为什么放在本文件：这六条都属「插件运行时不自检、由测试与评审承担」的源码纪律，与上文
> 「踩过的坑」的根因一一对应；写进行为守则会诱导模型把测试责任当成运行时行为。

### wire 三字段齐备

- **要求**：定义 `wire` 时 `viewSchema` / `view` / `summary` 三字段必须齐备，不存在「只给
  summary」的写法；不需要投影时整个 `wire` 键省略。
- **为什么**：投影注册链只判 `wire` 是否为 truthy，缺 `viewSchema` 会让全部会话历史加载
  失败（见上文「wire 缺 viewSchema 让全部会话历史加载失败」的故障形态）；与官方共享 key 时
  自定义 `wire` 还会触发 refusing to share。
- **边界**：共享 key 的定义不得携带 `wire`；独立 key 才允许定义，且必须三字段齐备。
- **验证归属**：源码形状断言 + 集成测试的投影契约；不靠运行时自检。

### 无单槽注册

- **要求**：只向官方预留槽位注册 list 条目（会话头部 actions：徽标 order 11、面板 order 12），
  不占用单一槽位、不替换官方条目、不与其它插件争抢互斥注册。
- **为什么**：单槽注册会挤掉官方按钮或与其它插件互斥，用户侧表现为界面元素凭空消失。
- **边界**：同一槽位允许多条目并存；order 是布局约定，不是所有权声明。
- **验证归属**：README 的注册面描述与宿主实机并排可见性（人工复核）；无自动断言。

### 可选服务 ctx.get?.() + try/catch

- **要求**：所有非 inject 的可选服务必须走 `ctx.get?.()` 并 try/catch 静默降级，禁止
  `ctx.X` 直接访问。
- **为什么**：Cordis context 是 Proxy，未 inject 的属性 get 会同步抛错；`apply` 早期抛错会
  让后面的槽位注册全部丢失（见上文「`ctx.configForms` 直接访问让整个 client 插件不加载」的
  故障形态），用户只看到「插件没加载」。
- **边界**：服务缺失时对应功能降级、插件其余部分照常；晚到服务不补注册（避免注册次数漂移）。
- **验证归属**：集成测试的源码扫描（直接访问白名单外一律失败）。

### PostToolDecision 追加不改

- **要求**：决策层只能向 `additionalContexts` 追加内容，或基于 `result.content` 拼接后再返回；
  不得丢弃、替换执行结果。
- **为什么**：`content` 是替换语义而非追加（见上文「`PostToolDecision.content` 是替换语义」），
  误用会吞掉原工具输出（例如委派结果里的子代理名称）。
- **边界**：允许在原始输出前后注入提示；不允许清空既有 sections 或改写官方数据。
- **验证归属**：相关套件的「原内容保留」断言；评审复核改动点。

### waterfall next() 恰一次

- **要求**：每个拦截点要么直接放行（return next()），要么在唯一出口调用一次 next()；catch
  分支重抛前不得再调 next()。
- **为什么**：多调一次会让下游重复执行或重复渲染，漏调会让流程断流；两者都是静默故障，
  用户侧只看到重复或缺失。
- **边界**：异常路径必须保留原始错误再抛出，不得吞错后继续走 next()。
- **验证归属**：相关套件的 waterfall 计数断言；评审复核新增分支。

### 共享任务板只读

- **要求**：插件只读取任务板，不修改任务状态、描述与写域；唯一写例外是「owner 补记」——
  子代理 complete 无人认领时，在 `team_task_update` 层按宿主允许的转移补记 owner。
- **为什么**：任务板是用户与子代理的共享事实源，插件越权写会破坏状态机与用户信任；owner
  补记只修「completed 且 owner 为空」的脏行，属源头修复而非状态改写。
- **边界**：补记只走 `claim` / `reassign-self` 两种宿主转移，不 complete / delete 他人任务；
  其余路径一律只读。
- **验证归属**：源码检索写调用点（应仅 owner 补记一处）+ 任务板事实的只读断言。
