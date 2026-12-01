# BOOST 实践证据卡（LEV-1–8）

> ⚠️ 本文件为 2026-11-19 快照，可能与当前实现不一致；引用前请以代码与实跑测试为准。

> **测试脚本不在发布包**：本文件出现的套件（`test/`、`scripts/`）只存在于开发态；发布包 `files[]` 不含它们，1.1.0 起仓库也不再跟踪（开发时从 `历史归档-测试脚本-*.zip` 恢复）。下文只保留「套件名 + 断言名」，不再给可直接执行的 `node test/...` 命令。

> 文档性质：**逐实践静态证据清单 + 可复现验证方法**，不是 BOOST 评级、不是认证、不是市场准入。
> 生成日期：2026-11-19
> 被测对象：`dsh-team-preflight@1.1.0`（本文件是 2026-11-19 的 **1.1.0 历史快照**；当前交付版为 `@1.4.0`，见 `package.json:3`）
> ⚠ 版本变更后部分可验证命题已变化，请先读 §12「勘误（对照现行 v1.4.0）」再引用本文。
> 规范依据：`dsh-plugin-guide@0.5.9` 的 `docs/boost.md`（LEV-1–8 与十三字段证据卡规则）
> 运行环境：Node `v24.21.0` / `win32 x64`；命令均在插件目录执行
> 写作用域：本文件为只读证据文档；未修改 `lib/`、`test*.mjs`、`README.md`、`docs/FACTS-CONTRACT.md`。

## 0. 读法：静态证据 ≠ measured 卡

`dsh-plugin-guide/docs/boost.md:31-87` 要求一张 measured 证据卡恰好包含十三个字段：`subject` / `host` / `method` / `scope` / `command` / `result` / `negativeControl` / `generatedAt` / `expiresAt` / `recordHash` / `claimLevel` / `issuer` / `selfAssessed`。缺任一字段即按 `not-measured` 处理（`boost.md:77-87`）。

本文件**不是**这样的证据卡：没有真实宿主环境、没有 negative control、没有 `recordHash`，也没有 token/缓存/重启次数的测量。因此：

- 下表的「证据」是**静态源码证据**（文件:行号 + 可复现 grep/断言名）；
- 每一条 LEV 的测量状态都是 `not-measured`（或明确写「不适用」）；
- `dsh-levels` 的 `boost.state` 仍是 `not-measured`，八项全部 `not-measured`。

```text
boost.state = "not-measured"
reason = "no --boost-evidence file; benchmarks/evidence cards are not run by this tool"
LEV-1..LEV-8 = not-measured
```

## 1. LEV-1–8 汇总

| LEV | 实践（boost.md:14-23） | 本插件使用情况 | 最强静态证据 | 如何验证 | 测量状态 |
|---|---|---|---|---|---|
| LEV-1 | reversible effects（effects） | **部分**：`ctx.effect`（1.1.0 时 2 处；⚠ v1.4.0 为 7 处，见 §12.2），1 处有 label，1 处无 label | `lib/projection.mjs:283-287`（labelled cleanup）；`lib/services.mjs:128-135`（unlabelled prompt section） | `test/test-functional.mjs` F14（7 条断言）；`grep -n "ctx.effect" lib/*.mjs` | `not-measured` |
| LEV-2 | waiting correctly（inject/get） | **是** | `lib/index.js:33` `export const inject = ['tools']`；可选服务全部 `ctx.get?.()`（见 §3） | `test/test-integration.mjs` §11；`grep -rn "ctx\.[A-Za-z]" lib/` | `not-measured` |
| LEV-3 | hot configuration（volatile config） | **否（不适用）**：无 Config/schema/volatile 字段 | `grep -rn "export const Config\|export const schema\|volatile" lib/ package.json` 无输出 | 同上；没有可测的热配置 | `not-measured`（不适用） |
| LEV-4 | event discipline（event modes） | **是** | `lib/inject.mjs:111`（tools/execute + 唯一 `return next()` 在 :171）；`lib/notice.mjs:77-78`（tools/post-execute + `await next()`）；`lib/notice.mjs:303`（tools/result 观察者） | `test/test.mjs` [11]（next 只调用一次）；`test/test-functional.mjs` F11/F12 | `not-measured` |
| LEV-5 | seams and isolation（seams） | **是** | `lib/tools.mjs:288` `ctx.get?.('userQuestions')`；`lib/services.mjs:66` `ctx.get?.('settings')`；纯模块无 `ctx`/`import`（§5） | `test/test-integration.mjs` §11（`preflight 无未声明服务的直接访问`）；`grep -rn "^import" lib/*.mjs` | `not-measured` |
| LEV-6 | stable prefix / assembly（stable prompt prefixes） | **是（静态）** | `lib/tools.mjs:105-127`、`:178-206` 静态 tool schema；`lib/services.mjs:128-135` 固定系统提示段 | `test/test.mjs` [26]（6 条断言）；`grep -n "tool:suggest_concurrency" lib/services.mjs` | `not-measured`（无 prompt token/cache 测量） |
| LEV-7 | bounded parallel / long work（bounded parallel/jobs） | **部分**：不自行并行/长任务；通过 `isConcurrencySafe` 参与宿主调度 | `lib/tools.mjs:136`（只读工具可并发）、`:213`（`ask:false` 才可并发）；`grep -nE "Promise.all\|setTimeout\|setInterval\|child_process" lib/*` **1.1.0 时**无输出（⚠ v1.4.0 有命中，见 §12.1） | `test/test.mjs` [19]（默认 false / ask:false true）；`test/test-functional.mjs` F15 | `not-measured`（无 job/取消可测） |
| LEV-8 | composition / evidence cards（composition） | **部分**：单插件 manifest，无 bundle patch/preset；本文件不是十三字段卡 | `package.json:30-37`（`dsh.kind=plugin`，无 `bundle`）；`package.json:13-17`（files 仅 lib/README/LICENSE——**1.1.0 时点口径**；v1.4.1 实为 lib/client.js/README.md/LICENSE，包根另有 cordis.patch.yml，见 §9 订正） | `cat package.json`；`npx -y -p dsh-standards@1.6.12 dsh-levels . --format json` | `not-measured` |

## 2. LEV-1 reversible effects

**结论：部分使用。**

静态证据：

- `lib/projection.mjs:283-287`：共享投影单元的 cleanup 被 `ctx.effect` 认领，第二个参数是 label `'team-preflight: session policy projection'`；cleanup 内 `policyDisposed.add(ctx)`、`handle.dispose()`、`policyHandles.delete(ctx)`。注册竞态在 `:270-304` 处理（`policyDisposed` 检查 + `policyPending.finally` 清理）。
- `lib/services.mjs:128-135`：系统提示段用 `ctx.effect(() => systemPrompt.section({...}))` 注册；返回 disposer，但**未传 label**（`ctx.effect` 第二参数缺失）。这是本实践的一个小缺口。
- `grep -nE "setTimeout|setInterval|child_process|spawn|new WebSocket|\\.connect\\(" lib/*.mjs lib/*.js` → **1.1.0 时无匹配**；⚠ 现行 v1.4.0 已有命中（`lib/stuck.mjs` 的 `setInterval` 卡死看门狗、`lib/tools.mjs` 的 `askWithDeadline` 内 `setTimeout`），本句「插件没有定时器」对现行版为假，见 §12.1。

如何验证：

```sh
test/test-functional.mjs   # F14 卸载清理：ctx.effect cleanup 后 dispose 恰好 1 次（7 条断言）
grep -n "ctx.effect" lib/*.mjs
grep -nE "setTimeout|setInterval|child_process|spawn" lib/*.mjs lib/*.js || true
```

F14 的断言包括：apply 级 `state.effects.length === 6`（W4-26 后：投影 + 并发闸 + 进度闸 + 完成提醒 + 卡死看门狗 + 委派后提示 disposer）、`disposeCount === 1`、卸载后读路径降级且 register 次数仍为 1（按符号名检索，不写会漂移的行号）。

**测量状态：`not-measured`。** 没有真实宿主重启前后 effect 计数基线、没有 negative control、没有 20 次重复；不能声称“重启回到 baseline”。

## 3. LEV-2 waiting correctly（inject/get）

**结论：是。**

静态证据：

- `lib/index.js:33`：`export const inject = ['tools']` —— 必需服务只有 `tools`，Cordis 保证 apply 在工具服务就绪后执行。
- 可选服务全部走 `ctx.get?.()`：`lib/inject.mjs:45`（tools）、`lib/projection.mjs:132` 与 `:272`（sessionProjections）、`lib/services.mjs:43`（agentTeams）、`:66`（settings）、`:98`（tools）、`:122`（systemPrompt）、`lib/tools.mjs:288`（userQuestions）。
- `lib/projection.mjs:209-228`：读路径先 `policyHandles.get(ctx)`，为空时 `await policyPending.get(ctx)` 等待 apply 已发起的注册；不新建注册（P1-2）。
- `grep -nE "setTimeout|setInterval" lib/*.mjs lib/*.js` → **1.1.0 时无匹配**；⚠ v1.4.0 已含 `setInterval`/`setTimeout`（见 §12.1），「没有轮询」仅对 1.1.0 成立。

如何验证：

```sh
test/test-integration.mjs   # §11：preflight 的 inject 声明可解析 / 声明了 tools / 无未声明服务的直接访问
test/test.mjs               # [27] P1-2：读路径不注册（工具执行期零状态变更）
grep -rn "ctx\.[A-Za-z]" lib/*.mjs lib/*.js
```

`test-integration.mjs` §11 的断言名：`preflight 的 inject 声明可解析`、`preflight 声明了 tools（实际: tools）`、`preflight 无未声明服务的直接访问`（`test-integration.mjs:858-864`）；它扫描 `lib/` 下全部源文件（`:876-881`）。

**测量状态：`not-measured`。** 没有在真实 Cordis 宿主验证“必需服务就绪后 apply”与“可选服务缺失不阻塞加载”；fixture 只模拟了 get 的返回值。

## 4. LEV-3 hot configuration（volatile config）

**结论：否（不适用）。**

静态证据：

- `grep -rn "export const Config\|export const schema\|volatile" lib/ package.json` → 无输出。插件没有声明任何配置 schema，也没有 `volatile()` 字段。
- `package.json` 中没有 `dsh.config` 或 `config` 字段（见 `package.json:30-37` 的 `dsh` 块）。
- 唯一相关的外部读取是 route-badge 的 settings namespace：`lib/services.mjs:37-38` 定义 `UI_SELECTION_NS = 'subagent-route-badge'`，`:64-86` 通过 `ctx.get?.('settings').describe()` 读取界面选择。这是**其他插件的设置**，不是本插件的热配置，也不能推出“修改后 0 次重启”。

如何验证：

```sh
grep -rn "export const Config\|export const schema\|volatile" lib/ package.json
node -e "const p=require('./package.json'); console.log(Object.keys(p))"
```

**测量状态：`not-measured`（不适用）。** 本插件没有可调配置面；不编造“volatile 配置通过”。

## 5. LEV-4 event discipline（event modes）

**结论：是。**

静态证据：

- `lib/inject.mjs:110-172`：`ctx.on('tools/execute', async (exec, next) => {...})`；唯一 `return next()` 位于 `:171`，在 try/catch 之外；注释 `:112-121` 说明历史事故是 try 内调用 next 导致双执行，现已修正。
- `lib/notice.mjs:75-285`：`ctx.on('tools/post-execute', async (exec, result, next) => {...})`；开头 `const downstream = await next()`（`:78`），后续只在 downstream 上附加 `additionalContexts` / `content`，不重复调用 next。
- `lib/notice.mjs:288-318`：`ctx.on('tools/result', (exec, result) => {...})` 是观察者，不调用 next —— 这是官方 `practices.md` 建议的最终结果观察点（注释 `:291-301`）。
- `grep -nE "@mode|serial\(|bail\(|parallel\(" lib/*.mjs lib/*.js` → 无匹配；事件模式依赖宿主 waterfall 契约。

如何验证：

```sh
test/test.mjs               # [11] 审计回归：next() 只调用一次（P1-2）（test.mjs:626）
test/test-functional.mjs   # F11 post-execute 提示 / F12 tools/result 路由标记
grep -n "ctx.on(" lib/*.mjs
```

**测量状态：`not-measured`。** 没有真实宿主的事件时序、错误路径、双执行计数测量；fixture 走的是复刻 waterfall。

## 6. LEV-5 seams and isolation（seams）

**结论：是。**

静态证据：

- `lib/tools.mjs:288`：`const questions = ctx.get?.('userQuestions')`，走官方 userQuestions seam（等价 `ask_user_question`），没有 import 或直接访问其实现。
- `lib/services.mjs:66`：`ctx.get?.('settings')`，读 route-badge 的 settings namespace；`:43` `ctx.get?.('agentTeams')`；`lib/projection.mjs:132` 与 `:272` `ctx.get?.('sessionProjections')`。
- 零实现 import：`grep -n "^import" lib/*.mjs` 只有本地 `./*.mjs` 与 `node:crypto`（`lib/notice.mjs:8`）；没有 `@deepseek-ai/*` 运行时 import（`package.json:22-29` 的 `@deepseek-ai/dsh` 只是可选 peerDependency）。
- 纯模块：`lib/concurrency.mjs`（无 import，纯函数 `scoreTask`，`:228`）、`lib/messages.mjs`（无 import，唯一文案出口）、`lib/report.mjs:17-29` 只 import `./messages.mjs`；`lib/route.mjs:174` 的 `resolveEffectiveRoute` 是纯导出，inject/notice/tools 共用同一判断。
- `lib/index.js` 只做装配：import 5 个本地模块并依次调用 `installPolicyProjection` / `installAutoRouteInjection` / `installPostExecuteNotice` / `installResultDiagnostics` / `registerTools` / `installConcurrencyPrompt`（`lib/index.js:17-21,39-60`）。

如何验证：

```sh
test/test-integration.mjs   # §11 扫描 lib/ 全部源文件的 ctx.X 直接访问（精确 10 个源文件的断言见 §14）
grep -n "^import" lib/*.mjs
test/test.mjs               # 纯函数/单测
```

**测量状态：`not-measured`。** 没有隔离/多实例/每 agent 上下文的宿主测量；这里的“seam”是静态导入面判断。

## 7. LEV-6 stable prefix / assembly（stable prompt prefixes）

**结论：是（静态实现），但没有缓存测量。**

静态证据：

- `lib/tools.mjs:102-146`：`makeCheckTool` 的 `name`、`description`、`parameters` 都是字面量（`description` 在 `:105-109`，参数 schema 在 `:110-127`），每次 apply 生成的字节内容稳定。
- `lib/tools.mjs:175-231`：`makeConcurrencyTool` 的 `description`/`parameters` 同样是字面量（`:178-206`）。
- `lib/services.mjs:128-135`：系统提示段 `name: 'tool:suggest_concurrency'`、固定 `order`（基于 `getSectionOrder('TOOL_SUBAGENT') + 1`）、固定 `text`（`:131-134`），不含 per-call nonce 或临时变量。
- 动态内容全部留在工具**结果**（`buildReport` / `buildConcurrencyReport`），不进入系统提示或工具声明。

如何验证：

```sh
test/test.mjs               # [26b] 系统提示引导：并发前先问用户（W7-016 重编号；按符号检索，不写行号）
grep -n "tool:suggest_concurrency" lib/services.mjs
grep -n "description:" lib/tools.mjs
```

**测量状态：`not-measured`。** 没有真实 provider 的 `cache_read_input_tokens / prompt_tokens` 对比，也没有 5 次会话 × 2 次调用的实验；不能声称稳定前缀命中缓存。若要升级为 measured 卡，需按 `boost.md:101-124` 的方式做 provider 采集并填满十三字段。

## 8. LEV-7 bounded parallel / long work（bounded parallel/jobs）

**结论：部分使用（插件自身不做并行/长任务，只声明可并发性）。**

静态证据：

- `lib/tools.mjs:136`：`check_subagent_selection` 的 `isConcurrencySafe: () => true`（纯读，不注册/不写状态）；`lib/tools.mjs:213`：`suggest_concurrency` 的 `isConcurrencySafe: (args) => args?.ask === false`（默认等待用户确认，不能与其他工具并发）。
- `lib/tools.mjs:154-155` 注释明确：“只给建议 + 请用户确认，不执行派发”；插件不创建子代理、不跑 job。
- `grep -nE "Promise.all|Promise.race|setTimeout|setInterval|child_process|spawn\\(|execSync|job" lib/*.mjs lib/*.js` → **1.1.0 时无匹配**；⚠ v1.4.0 命中 `setTimeout`/`setInterval`/`Promise.race`（tools.mjs），此处结论仅对 1.1.0 成立，见 §12.1。

如何验证：

```sh
test/test.mjs               # [19] 并发建议工具：四维评分与决策（test.mjs:775-784：默认 false / ask:false true）
test/test-functional.mjs   # F15 10 路并发 check_subagent_selection 结果一致且只注册 1 次
grep -nE "Promise.all|setTimeout|setInterval|child_process|spawn" lib/*.mjs lib/*.js || true
```

**测量状态：`not-measured`。** 没有 job 生命周期、取消传播或长任务吞吐的可测对象；“bounded”只体现在工具并发声明与 F15 的 10 路只读调用。

## 9. LEV-8 composition / evidence cards（composition）

**结论：部分使用；本文件不是有效证据卡。**

静态证据：

- `package.json` 的 `dsh` 块：`dsh.manifestVersion = 1`、`dsh.kind = "plugin"`；**1.1.0 时** `capabilities: ["tools:register"]`、`labels: []`（**v1.4.0 现为 `capabilities` 含 `system-prompt:write`、`labels` 含 `prompt-modification`；并新增 `cordis.patch.yml`，见 §12**）；仍无 `dsh.bundle` / preset 字段。
- `package.json` 的 `files`：**1.1.0 时**为 `lib` / `README.md` / `LICENSE`（v1.4.0 现含 `client.js`）；这是单插件发布，不是 bundle 组合。
- 本文件按 LEV 分节提供静态证据，但**没有** `recordHash`、`host`、`negativeControl` 等十三字段，按 `boost.md:77-87` 不能当作 measured 证据卡。

如何验证：

```sh
cat package.json
npx -y -p dsh-standards@1.6.12 dsh-levels . --format json   # boost.state = not-measured
```

**测量状态：`not-measured`。** 没有 bundle patch/preset 可验证；没有有效证据卡，故 BOOST 不升级。

## 10. 附：进程内状态的有界性（支撑 LEV-1 / LEV-5）

任务要求特别核对 WeakMap 去重表的有界性。当前 `lib/` 的进程内可变结构全部按对象弱引用或按 ctx 隔离：

| 结构 | 位置 | 键/值 | 有界性 | 清理 |
|---|---|---|---|---|
| `warnedOnce` | `lib/services.mjs:16` | `WeakMap<ctx, Set<string>>` | 每个 ctx 一个 Set；key 是固定告警键或 `no-definition:<toolName>` / `probe-threw:<toolName>`，受工具数量约束 | ctx 被回收即回收；无全局 Map |
| `policyHandles` | `lib/projection.mjs:85` | `WeakMap<ctx, handle>` | 每个 ctx 一个 handle | cleanup 中 `delete`（`:286`） |
| `policyPending` | `lib/projection.mjs:99` | `WeakMap<ctx, Promise>` | 每个 ctx 至多一个 Promise | `pending.finally` 中 `delete`（`:301-304`） |
| `policyDisposed` | `lib/projection.mjs:109` | `WeakSet<ctx>` | 每个 ctx 一个布尔标记 | ctx 回收；apply 开始 `delete`（`:270`） |
| `injectedExecutions` | `lib/inject.mjs:86` | `WeakSet<exec>` | 每个 exec 一个标记 | exec 被回收 |
| `lastSnapshotBySession` | `lib/notice.mjs:24` | `WeakMap<session, string>` | 每个会话一个字符串 | 失败委派时 `delete`（`:117`）；会话对象回收即回收；注释 `:17-23` 说明用 WeakMap 防止 session id 字符串 Map 无界增长 |

验证：`grep -n "WeakMap\|WeakSet" lib/*.mjs`；`test/test-integration.mjs` §13（同 session 多路并发不串，见 README 集成覆盖表第 13 行）与 `test/test-functional.mjs` F15（10 路并发一致、只注册一次）。

## 11. 结论

- **没有任何 LEV 达到 measured。** `dsh-levels` 仍输出 `boost.state = not-measured`、`LEV-1..8 = not-measured`。
- 静态使用情况：LEV-2、LEV-4、LEV-5、LEV-6 为“是”；LEV-1、LEV-7、LEV-8 为“部分”；LEV-3 为“否（不适用）”。
- 本文只证明“代码中存在该实践的形状”，不证明运行时效果；不要把本文件读成 BOOST 评级、认证或通过。

## 12. 勘误（对照现行交付版 v1.4.0，2026-11-24）

> §1–§11 是 2026-11-19 对 `@1.1.0` 的快照证据。交付版已演进到 `@1.4.0`（`package.json:3`），
> 下列**可验证命题**在当前版本已不再成立，特此勘误，以免后续维护 / 审查被误导。以下均由本机实跑 `grep` 复核。

### 12.1「插件没有定时器」结论为假（仅对 1.1.0 成立）

`grep -rnE 'setInterval|setTimeout' lib/` 在当前 v1.4.0 命中（以下按**符号名**定位，不写行号以避免随版本漂移）：

- **卡死看门狗**（`lib/stuck.mjs`）：`timer = setIntervalFn(check, stuckCheckMs)` —— 真实 `setInterval`，由看门狗返回的 disposer 经 `ctx.effect` 接线清理；
- **提问超时截止**（`lib/tools.mjs` 的 `askWithDeadline`）：`timer = setTimeout(() => { ... })` —— 真实 `setTimeout`。

因此 §2（LEV-1 原「无匹配：插件没有定时器」）、§3（LEV-2「没有轮询等待」）、
§8（LEV-7「没有并行池」）中「无定时器 / 无轮询 / 无 setTimeout」的表述，**对 v1.4.0 为假**。
LEV-1 的可逆效果证据需相应纳入 stuck 看门狗的 `clearInterval` 清理（`lib/stuck.mjs` 的返回 disposer 经 `ctx.effect` 接线）。

### 12.2 `ctx.effect` 调用点为 7 处，不是「2 处」

`grep -rn 'ctx\.effect' lib/` 在 v1.4.0 的活动调用点共 **7 处**（按装配点/符号名定位，不写行号）：
`lib/index.js` 装配层 **4 处**（并发确认闸 cleanup、todo 闸 cleanup、完成提醒+派发闸合并 cleanup、stuck 看门狗 cleanup 各 1），
`lib/projection.mjs` 的 `installPolicyProjection` **1 处**，
`lib/services.mjs` 的 `systemPrompt.section` 写入 **2 处**。§1 汇总表 LEV-1 行与 §2 的「2 处」为 1.1.0 旧值，已过时。

### 12.3 行号与基线会随版本漂移

- §1–§11 的分文件行号（如 `lib/projection.mjs:283-287`、`lib/services.mjs:128-135`）是 1.1.0 行号，
  v1.4.0 已漂移；引用前请以符号名（`installPolicyProjection` / `beginRegistration` 等）与实跑 `grep` 为准。
- 四套件基线以实跑为准，见 `FLOW-COVERAGE.md` §6.1 与各测试文件当前输出。

> §11「没有任何 LEV 达到 measured」仍然成立；本勘误只订正静态事实，不改变 `boost.state = not-measured`。
