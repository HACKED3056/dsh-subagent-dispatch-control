# 工位报告 — B1 disposer 生产接线（task-74，W7）

- 日期：2026-12-08
- 工位：w7-b1-wiring（A 类修复批次 W7，task-74）
- 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control（bash：/d/桌面/github上传/dsh-subagent-dispatch-control）
- 本工位声明档：provider=magpie / model=auto/deepseek-flash / reasoning_effort=max（任务书指定；单路派发，如实标注）
- 写域：lib/index.js、test/test-gap-notice.mjs、reports/fix-a-b1-wiring.md
- 任务粒度核对：验收 3 块、实测约 10 分钟（18:22 领取 → 18:32 收尾），未超 3 块 / 20 分钟上限，按原任务书执行。

## 一、结论

1. **B1 生产接线已落地（lib/index.js）**：`installReadSurfaces` 现在接住 `installResultDiagnostics(ctx)` 的返回值（disposer），并入既有 `ctx.effect` 清理闭包（W4-26 先例，同一闭包内与 `postExecuteNoticeDisposer` 合并调用）。主动卸载路径上 `tools/result` 监听被摘除，重复清理幂等。
2. **effect 计数契约不变**：没有新增 / 减少 `ctx.effect` 调用。`node scripts/effect-probe.mjs` 实测 fakeCtx=6、enabled:false=5、全服务=9 三档全 ✓；`node test/test.mjs` 中 [44] 的 6/9/5 断言同批实跑通过（1752/0）。
3. **测试追加 2 条（断言只增不减）**：`test/test-gap-notice.mjs` 50 → **52 用例**，新增 N04-6（apply 生产接线：卸载后不再收到事件 / 监听摘除 / 清理幂等 / effect 计数 6）与 N04-7（`ctx.on` 未返回 off 时合并清理安全 no-op）。
4. **验收三套件全绿（exit 0）**：test-gap-notice **52/0**、test-integration **464/0**、test.mjs **1752/0**；另抽查 test-gap-client 181/0、test-late-service 12/0、test-functional 21/0，均零回归。
5. **变异锚候选 1 个（W7-1，锚号 M127，由 lead 统一分配）**：lead 已更正编号——W4（面板）占 M125/M126，本锚顺延 **M127**。find 串为单行代码、在 lib/index.js 恰好命中 1 次；临时副本定点突变后 N04-6 精确变红，还原后同套件 52/0（见二.4）。
6. **未闭环项**：lib/notice.mjs 的 JSDoc（L2183-2186）仍写「生产接线在 lib/index.js，属本工位写域外 / 见报告未解决问题第 1 条」，现已过时；该文件属 W3 写域，本工位只记录不修（见五.1）。

## 二、证据

### 2.1 接线实现（lib/index.js，改后行号）

```text
180  // ── 2. 观察最终结果：识别「注入导致工具拒收」并给出归因 ──
182  // 【A 类修复批次 W7 · B1 闭环】W3 已让 installResultDiagnostics 保存 ctx.on 的
183  // 返回值并**返回 disposer**（摘 tools/result 监听、幂等、ctx.on 未返回 off 时安全
184  // no-op），但旧生产接线丢弃返回值 → 主动卸载路径上监听器摘不掉。此处接住 disposer，
185  // 交给下方「卸载接线」块并入既有 ctx.effect 清理闭包。
187  const resultDiagnosticsDisposer = installResultDiagnostics(ctx)
189  // ── 卸载接线（W4-26 + W7 B1）：委派后提示 + 结果诊断两个 disposer 合并为同一个
190  //    ctx.effect 清理闭包 —— 不新增 ctx.effect 调用，test.mjs [44] 的 effect 计数
191  //    契约 6 / 9 / 5 保持不变。──
192  if (typeof postExecuteNoticeDisposer === 'function' && typeof ctx.effect === 'function') {
193    try {
194      ctx.effect(() => () => {
195        postExecuteNoticeDisposer()
196        resultDiagnosticsDisposer()
197      }, 'team-preflight: post-execute notice')
198    } catch {
199      // effect 登记失败（INACTIVE_EFFECT 等）：立刻回收两个监听器，绝不泄漏。
200      try { postExecuteNoticeDisposer() } catch { /* ctx 已销毁：监听器本就不在 */ }
201      try { resultDiagnosticsDisposer() } catch { /* 同上 */ }
202    }
203  }
```

要点：
- 旧代码第 189 行是裸 `installResultDiagnostics(ctx)`（丢弃返回值）；现先接住 disposer，再把它并入同一 `ctx.effect` 的 cleanup 闭包，`ctx.effect` 调用次数 1 → 1。
- `installResultDiagnostics` 的调用点从 effect 之后上移到 effect 之前（为接住返回值）；`ctx.effect(...)` 本身不注册任何监听器，`tools/result` 与其它监听器的注册顺序不变（CL-32/33/34 顺序断言复跑绿）。
- catch 分支（effect 登记失败）同时回收两个 disposer，保持既有「登记失败立刻回收，绝不泄漏监听器」纪律。
- effect 标签逐字未变（`'team-preflight: post-execute notice'`），test-gap-client CL-34 标签断言零回归。

### 2.2 实跑结果（当前工作树）

| 命令 | 结果 | 期望 |
|---|---|---|
| `node test/test-gap-notice.mjs` | 52 通过 / 0 失败（基线 50/0） | 新增 N04-6/N04-7 全绿 |
| `node test/test-integration.mjs` | 464 通过 / 0 失败 | 464 |
| `node test/test.mjs` | 1752 通过 / 0 失败（含 [44] effect 6/9/5、[45] 卸载摘监听） | 1752 |
| `node test/test-gap-client.mjs`（抽查） | 181 通过 / 0 失败（CL-32/33/34 装配顺序与 effect 标签） | 零回归 |
| `node test/test-late-service.mjs`（抽查） | 12 通过 / 0 失败 | 零回归 |
| `node test/test-functional.mjs`（抽查） | 21 通过 / 0 失败 | 零回归 |
| `node scripts/effect-probe.mjs` | fakeCtx `effect=6` ✓ / enabled:false `effect=5` ✓ / 全服务 `effect=9` ✓ | 6 / 5 / 9 |

`node --check lib/index.js`、`node --check test/test-gap-notice.mjs` 均通过。

### 2.3 新增用例口径

- **N04-6（生产接线）**：`fakeCtx()` + 真实 `apply()`（test/support.mjs 的装配级夹具）→ 定位标签 `team-preflight: post-execute notice` 的 effect entry；断言 `made.effects.length === 6`（接线不新增 effect）、`tools/result` 监听已注册；注入 `injectedExecutions` 后发一条命中事件 → warn 恰 1 条（生产监听生效）；执行该 effect 的 cleanup 后再发同一事件 → warn 仍为 1（监听已摘除）；cleanup 二次调用不抛（幂等）。
- **N04-7（无 off 降级）**：`fakeCtx()` 覆写 `on` 为「不返回摘除函数」（老宿主 / 测试替身），`await apply()` 后 effect 仍登记且计数 6；cleanup 两次调用均不抛（合并清理安全 no-op）。注：用 `await apply` 是因为 policy projection 的 effect 走异步注册路径，同步读会少 1 个 effect，属夹具时序而非实现差异。

`test/` 在 .gitignore（`.gitignore:8:/test/`），test-gap-notice.mjs 的改动为开发态，不入 git 跟踪；本工位的入库改动只有 lib/index.js 与 reports/fix-a-b1-wiring.md。

### 2.4 变异锚候选 W7-1 定点实测

锚候选（find 串落在**代码行**，非注释行；单行串规避仓库 CRLF 行尾问题）：

```text
find:            resultDiagnosticsDisposer()
replace:        void 0 // 变异：删除 resultDiagnosticsDisposer() 调用（W7 B1 接线锚）
```

- 命中校验：`lib/index.js` 中该 find 串出现 **1 次**（cleanup 调用行）；声明行（`const resultDiagnosticsDisposer = ...`）与 catch 兜底行（`try { resultDiagnosticsDisposer() } ...`）均不命中。
- 定点突变（临时副本 / 系统临时脚本，改后 `node --check` 通过）→ `node test/test-gap-notice.mjs` 输出：

```text
  ✗ N04-6 B1 生产接线：apply 的合并清理执行 disposer，卸载后 tools/result 监听被摘除
      卸载后不得再收到事件（tools/result 监听已摘除）
```

- 还原后 `cmp -s` 校验字节一致，同套件复跑 **52 通过 / 0 失败**。
- 预期红点：test-gap-notice.mjs「N04-6」；N04-7 不受影响（它只覆盖 no-op 降级）。入组时 SUITES 需含 `test/test-gap-notice.mjs`（现 test-mutation.mjs:127 已含）。

### 2.5 与 W3 交接事实的核对

- 实读 `lib/notice.mjs:2192-2228`：`installResultDiagnostics` 保存 `off` 并返回 disposer（`typeof off !== 'function'` 时安全 return、`off()` 包 try/catch），与 W3 报告一致；本次接线直接消费该返回值，未改 notice.mjs 一行。
- 实读 `lib/index.js` L175-189 原形态与 W3 建议一致（裸调用丢弃返回值），按推荐形态并入既有 effect，未采用「单独登记 effect」备选（会破坏计数契约）。
- W3 的 N04-4/N04-5（函数级 disposer）仍全绿，与本次生产接线断言（N04-6/N04-7）两层互补。

## 三、文件

### 3.1 写入清单（仅本工位写域）

- `lib/index.js`：B1 接线（+18 / -4）。
- `test/test-gap-notice.mjs`：文件头 W7 说明 + 顶部动态 import（fakeCtx / apply）+ N04-6/N04-7 两个用例（50 → 52 用例，只增不减）。
- `reports/fix-a-b1-wiring.md`：本报告。

### 3.2 只读清单（实读，未改）

- `lib/notice.mjs`：读 `installResultDiagnostics` 的 disposer 实现与 JSDoc（未改）。
- `reports/fix-a-notice-badge.md`：读 W3 的 B1 建议与未解决问题第 1 条（未改）。
- `test/support.mjs`：只读复用 `fakeCtx`（装配级夹具，未改）。
- `test/test-mutation.mjs`：只读核对锚格式、`--check-anchors` 机制与 SUITES 是否含 test-gap-notice（未改）。
- `scripts/effect-probe.mjs`：实跑取 effect 计数证据（未改）。
- `test/test-main-2.mjs`、`test/test-gap-client.mjs`：只读核对 [44] 计数契约与 CL-32/33/34 顺序 / 标签断言（未改）。
- `lib/index.js` 周边装配段（apply / installGates）：只读核对既有合并 effect 先例（L307-314）。

### 3.3 未触碰声明

未改 `lib/notice.mjs`、`lib/badge-sync.mjs`、`package.json`、`update.md`、`TODO.md`、`test/test-mutation.mjs`、AGENTS.md、docs/；疑似新问题只记录（见五）。

## 四、决策

1. **采纳 W3 推荐形态（并入既有 ctx.effect），不新增独立 effect**：仓库把 apply 级 effect 数钉死为 6 / 9 / 5（test.mjs [44] + scripts/effect-probe.mjs 双证据）。合并到既有 cleanup 是零计数变化的最小实现，也不触碰 test.mjs。
2. **把 `installResultDiagnostics` 调用上移一行到 effect 注册之前**：为接住 disposer 并保持「同一声明块内可见」。`ctx.effect(fn)` 执行的是 fn（返回清理函数），本身不注册监听器，因此 `tools/result` 与其它事件的监听注册顺序不变；CL-32/33/34 顺序断言实测零回归。
3. **catch 分支同时回收两个 disposer**：与既有注释「若 effect 登记失败 → 立刻调用 disposer 回收，绝不让监听器泄漏」纪律对齐，避免只回收委派后提示、漏掉结果诊断。
4. **新增用例放在 test-gap-notice.mjs 的 D 段**（installResultDiagnostics 已有用例区），复用 test/support.mjs 的 `fakeCtx` 走真实 `apply()` 装配路径，而不是在测试里重写接线；不新增测试支撑文件。
5. **N04-7 用 `await apply()`**：policy projection 的 effect 异步登记（同步调用后立即读只会有 5 个 effect），用 await 消除夹具时序假红；该决策已写进用例注释口径。
6. **锚候选用单行 find 串**：仓库 lib 文件为 CRLF 行尾，而 test-mutation 用原始字符串 `split` / `replace` 精确匹配（不归一化换行）；多行 `\n` find 会 0 命中（本工位实测教训），单行代码串稳定且唯一。
7. **不修 notice.mjs 的过时 JSDoc**：属 W3 写域（本工位任务书明确只读），记录为未解决问题交 lead 收口。

## 五、未解决问题

1. **lib/notice.mjs JSDoc 过时（写域外，建议 lead 或文档收口同步）**：L2183-2186 仍写「生产接线在 lib/index.js，属本工位写域外 —— 见报告未解决问题第 1 条」，而 W7 已完成接线。该文件属 W3 写域，本工位未改；建议后续把 JSDoc 改为「生产接线见 lib/index.js 的卸载接线闭包（W7）」。
2. **锚号分配与入组（写域外）**：test/test-mutation.mjs 不在本工位写域；候选 W7-1 锚号已由 lead 定为 **M127**（W4 占 M125/M126，本锚顺延；当前已占 M118-M126），入组与 `--only` 复验归 lead / V 阶段。find / replace 串本身不变。
3. **test/coverage/G5.md 的 B1 条目未同步**：该文件仍写「生产接线待 lead 并入既有 postExecuteNotice 的 ctx.effect」，现已落地；属文档收口范围，本工位只记录。
4. **真实宿主 fiber 销毁路径未实测**：与 W3 五.5 同口径。本工位证明的是显式卸载通道（主动 cleanup 摘监听），不臆断 Cordis fiber 自动回收行为；两者不冲突，真实宿主行为待终审 / 宿主侧确认。
5. **并发写状态说明**：开工时 `git status` 已含 W1-W4 的 lib 改动（`M client.js`、`M lib/badge-sync.mjs`、`M lib/gate-state.mjs`、`M lib/notice.mjs`、`M lib/tier-config.mjs`、`M lib/tier-state.mjs` 等），均非本工位产物；本工位回归数字为当前工作树实测，终审若遇其它工位继续改 lib/ 需以终审复跑为准。
