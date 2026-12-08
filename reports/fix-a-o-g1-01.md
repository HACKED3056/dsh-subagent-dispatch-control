# 工位报告 — O-G1-01 createGateState 缺 ledger 兜底（task-65，W1 闸族）

- 日期：2026-12-08
- 工位：w1-gates（A 类修复批次 W1，task-65）
- 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control（bash：/d/桌面/github上传/dsh-subagent-dispatch-control）
- 本工位声明档：provider=magpie / model=auto/deepseek-flash / reasoning_effort=max（任务书指定；单路派发，无回放模型档行可核，如实标注）
- 写域：lib/gate-state.mjs、test/test-gap-gates.mjs、reports/fix-a-o-g1-01.md
- 任务粒度核对：验收 3 块、预计约 12 分钟，未超 3 块 / 20 分钟上限，按原任务书执行。

## 一、结论

1. 缺陷 O-G1-01 已修复。修法选任务书推荐方案：**缺省 ledger 时补默认 no-op 台账（NOOP_LEDGER）+ JSDoc 说明**；未选「JSDoc 声明必填」方案（理由见四.1）。
2. 缺 `ledger` 时的四个落盘点全部不再抛 `TypeError`：`markConcurrencyConfirmed`（经 `recordConfirmationEpoch` 读 `getEpochDiskState` + 写 `appendEpochLine`）、`recordDecisionEpoch`（同一漏斗）、`revokeConcurrencyConfirmation`（写 `appendEpochLine`）、`resetForSession`（写 `appendEpochResetTombstone`）。
3. 已注入 ledger 时行为**逐字等价**：实现只有一行语义改动（`const ledger = deps.ledger` → `deps.ledger ?? NOOP_LEDGER`），注入对象原引用直传，四个调用点一行未动；生产路径恒注入（lib/gate.mjs:311），本次改动对其等价于「同一对象、同一执行路径」。
4. `test/test-gap-gates.mjs` 追加 F7 六条断言（58 通过 → **64 通过 / 0 失败**），既有断言零改动、零删除；断言增量 6 = 新增 check 数 6，可核只增不减。
5. 三套既有套件零回归，数字与任务书期望逐字一致：test-plan-gate **475 通过 / 0 失败**、test-concurrency-count **87 通过 / 0 失败**、test.mjs **1752 通过 / 0 失败**；`test-mutation.mjs --check-anchors` **117/117 通过**（本工位未改锚表）。
6. 变异锚候选 1 个（建议编号 M118，写入本报告，未入锚表）：find 串命中恰好 1 次且落在代码行；临时副本实测「删默认兜底」后新用例真红（TypeError + 退出码 1），还原后复跑全绿。

## 二、证据

### 2.1 缺陷复现（修复前，系统临时目录整仓副本，lib/gate-state.mjs 取 `git show HEAD` 原实现）

探针（不注入 ledger）：

```text
markConcurrencyConfirmed => THREW TypeError: Cannot read properties of undefined (reading 'getEpochDiskState')
recordDecisionEpoch      => THREW TypeError: Cannot read properties of undefined (reading 'getEpochDiskState')
```

带新用例整跑（原实现）：崩溃前第一条新断言即红，随后在等价断言处抛未捕获 TypeError，退出码 1：

```text
TypeError: Cannot read properties of undefined (reading 'getEpochDiskState')
    at recordConfirmationEpoch (.../lib/gate-state.mjs:241:28)
    at Object.markConcurrencyConfirmed (.../lib/gate-state.mjs:137:5)
    at .../test/test-gap-gates.mjs:318:12
```

栈定位 `lib/gate-state.mjs:241:28` 与任务书描述的缺陷位置逐字吻合（修复后因新增注释行号前移，同一调用点现为 L263）。

### 2.2 修复后实测

| 命令 | 结果 | 期望 |
|---|---|---|
| `node test/test-gap-gates.mjs` | 64 通过 / 0 失败（基线 58） | 新增 6 条全绿 |
| `node test/test-plan-gate.mjs` | 475 通过 / 0 失败 | 475 |
| `node test/test-concurrency-count.mjs` | 87 通过 / 0 失败 | 87 |
| `node test/test.mjs` | 1752 通过 / 0 失败 | 1752 |
| `node test/test-mutation.mjs --check-anchors` | 117/117 通过 | 锚表未被破坏 |

`node --check lib/gate-state.mjs` 通过；`grep -c "gate-state.mjs" test/test-mutation.mjs` = 0（既有锚无一条指向本文件，`--check-anchors` 117/117 亦为旁证）。

### 2.3 行为等价实证（新用例 F7 的断言口径）

`test/test-gap-gates.mjs` F7（L278-339）比较两条路径：`bare = createGateState({ clock, currentGen })`（不传 ledger）与 `diskless = createGateState({ ledger: 磁盘不可用台账, clock, currentGen })`（注入 `getEpochDiskState → null`、`appendEpochLine` / `appendEpochResetTombstone → false`、`diskWarnOf → undefined`）：

1. `markConcurrencyConfirmed(agent, 3)` 返回值、`confirmedConcurrencyLimit`、`readConfirmationEpoch` 两边逐项一致（`true / 3 / {epochTime:41000, seq:1}`）。
2. 时钟前移到 42000 后 `recordDecisionEpoch` 两边均 `true` 且纪元单调为 `{epochTime:42000, seq:2}`（证明 no-op 台账不影响内存纪元的「同刻沿用 / 跨刻 +1」单调逻辑）。
3. `revokeConcurrencyConfirmation` 两边均返回 `true`、随后 `isConcurrencyConfirmed` 均 `false`（证明撤销仍在内存层生效，不虚报）。
4. `resetForSession` 后该会话纪元读取为 `undefined`（证明 reset 不依赖磁盘墓碑即可清内存态）。

另有一条独立断言：上述四个落盘点串联调用全程 `catch` 到的 error 为 `null`（修复前该断言以 TypeError 红）。

### 2.4 变异锚候选实证（未入锚表，属 test/test-mutation.mjs 写域，候选交 lead）

建议编号 **M118**（现锚表止于 M117），候选内容：

```js
{
  id: 'M118',
  title: 'W1(O-G1-01) 缺 ledger 默认兜底被删：直接构造工厂的探针再抛 TypeError',
  invariant: 'createGateState 缺省 ledger 必须降级为 no-op 台账（磁盘层不可用语义）；删掉默认值后 markConcurrencyConfirmed / recordDecisionEpoch 在 recordConfirmationEpoch 读 undefined.getEpochDiskState 抛 TypeError',
  expect: 'test-gap-gates.mjs「缺 ledger 时确认 / 决策 / 撤销 / 单会话 reset 四个落盘点均不抛」应红（TypeError），随后等价断言处未捕获崩溃、退出码 1',
  file: 'lib/gate-state.mjs',
  find: '  const ledger = deps.ledger ?? NOOP_LEDGER',
  replace: '  const ledger = deps.ledger // [M118 变异] 退回去掉默认 no-op',
}
```

实测（系统临时目录副本，不写插件目录）：find 串含缩进命中**恰好 1 次**，位于代码行（L40，非注释、非字符串）；replace 后 `node --check` 合法；跑 `test/test-gap-gates.mjs` 退出码 1，首条红为「缺 ledger 时确认 / 决策 / 撤销 / 单会话 reset 四个落盘点均不抛」（实际 TypeError: Cannot read properties of undefined (reading 'getEpochDiskState')），随后等价断言处崩溃；把修复版写回后复跑 64 通过 / 0 失败、退出码 0。语义：只回退「默认兜底」一行，内存层逻辑未动，红点正好落在本次新增的缺 ledger 断言上，符合「修坏必红」。

## 三、文件

### 3.1 写入清单（本工位改动）

- `lib/gate-state.mjs`：新增模块级冻结常量 `NOOP_LEDGER`（L20-25：`getEpochDiskState: () => null`、`appendEpochLine: () => false`、`appendEpochResetTombstone: () => false`、`diskWarnOf: () => undefined`）；`createGateState` JSDoc 补 deps 三参说明与缺省 ledger 契约（L27-36）；唯一语义改动 `const ledger = deps.ledger ?? NOOP_LEDGER`（L40）。其余一字未动：四个落盘点 L194/199、L263、L290、L467 保持原样。
- `test/test-gap-gates.mjs`：文件头补 A 类修复批次说明（L18-20）；文件尾 [F] 段内、F6 之后追加 F7 块（L278-339，6 条 `check`），既有断言零改动（276 行 → 343 行，断言 58 → 64，增量 6 = 新增 check 数）。
- `reports/fix-a-o-g1-01.md`：本报告。

### 3.2 只读清单（未改动）

- `lib/gate.mjs`：生产注入点 L311 `gateState = createGateState({ clock, currentGen, ledger })`（只读核对恒注入）。
- `lib/ledger.mjs`：`appendEpochLine` / `appendEpochResetTombstone` / `getEpochDiskState` / `diskWarnOf` 的返回形状与「目录非法 → null、写失败 → false」降级语义（NOOP_LEDGER 按此建模）。
- `lib/run-registry.mjs`：`sessionKeyOf`（只经 import 使用）。
- `test/test-mutation.mjs`：锚表格式与入组流程参照（未写入，锚候选只入报告）。
- `test/test-harness.mjs`、`test/test-plan-gate.mjs`、`test/test-concurrency-count.mjs`、`test/test.mjs`：回归对象，未改动。
- `AGENTS.md`：工位纪律；`update.md` / `TODO.md`：提交批次变更日志（写域外，未改）。

### 3.3 写域外零触碰

`git status --short` 仅 `M lib/gate-state.mjs` 一行（test/ 在 .gitignore，属开发态文件，改动已在 3.1 登记）；未改 lib/gate.mjs、lib/ledger.mjs、test/test-mutation.mjs、test/test-plan-gate.mjs、test/test-concurrency-count.mjs、test/test.mjs、update.md、TODO.md；仓库内无临时文件残留（变异实验全部在系统临时目录副本中完成）。

## 四、决策

1. **选「默认 no-op ledger + JSDoc」而非「JSDoc 声明必填」**：任务书两条线，选推荐方案。理由：缺陷被实测确认（探针 / 测试直接构造工厂必炸），声明必填只把契约写清、不消除崩溃，等于保留缺陷；而默认 no-op 与 `createGateState` 现有防御式默认参数风格一致（clock、currentGen 均有默认），且注入路径的行为完全不变（`deps.ledger` 非空时原引用直传）。生产恒注入（gate.mjs:311），两种方案对生产零差异，差别只在测试 / 探针是否继续炸——选不炸。
2. **NOOP_LEDGER 语义取「磁盘层不可用」而非「另造一套空实现」**：`getEpochDiskState → null` 对应真实台账 `sessionDirOf` 返回 null 的既有降级；`appendEpochLine / appendEpochResetTombstone → false` 对应写失败静默；`diskWarnOf → undefined` 对应无安装上下文。三者在真实 ledger 里都是既有代码路径，故缺省台账与真实台账的降级路径同构，不引入第三种状态语义。
3. **默认值放模块级冻结常量**：四个方法均为无状态纯函数，实例间复用一个冻结对象安全；避免每个工厂实例内联新建 4 个闭包。冻结保证测试无法意外改掉默认语义。
4. **不做「传入部分方法缺失的 ledger 对象」的逐方法兜底**：本缺陷口径是「未注入」，部分对象属调用方违约；逐方法兜底会掩盖契约错误、把 TypeError 变成静默降级，超出本批最小修复边界（记录于五.3）。
5. **测试只追加不修改**：F7 追加在 F6 之后、总结行之前，既有 58 条断言原样保留；头注只补批次说明，不改旧纪律表述中的历史语境。
6. **锚候选只进报告、不进锚表**：test/test-mutation.mjs 不在本工位写域；锚数 113 的历史口径已随 TEST-DOC 批次变为 117，本批建议入组 M118 后为 118，由 lead 统一登记 update.md 锚数。

## 五、未解决问题

1. **锚候选未入组**：候选 M118 已给出 find / replace 与实测红点，但 test/test-mutation.mjs 在写域外；建议 lead 按既有入组流程入组（编号顺延 118），并同步 update.md 锚数口径 117 → 118。全量变异闸整跑（历史基线约 40 分钟）未由本工位执行，建议 lead 起后台 job；本批只做 `--check-anchors`（117/117）与候选锚临时副本实证。
2. **变更日志未登记**：update.md / TODO.md 写域外。本批需登记：test-gap-gates 断言 58 → 64、锚候选 M118、O-G1-01 修复条目。
3. **部分方法缺失的 ledger 对象仍会在调用时空引用**：非本缺陷口径（缺陷是「未注入」），本次未加逐方法兜底（见四.4）。若后续希望工厂对不完整依赖也 fail-open，属独立防御性决策，需另行评估是否掩盖契约错误。
4. **部署未执行**：lib 改动属开发态，test/ 不入库；按 AGENTS.md，已提交批次才同步部署目录并重启宿主生效，由 lead 在提交批次统一处理。
5. **生产注入点仅只读核对、未做端到端运行**：本批仅验证缺省路径与既有套件；生产路径等价性论证基于「注入对象原引用直传 + 调用点零改动 + 三套件零回归」，如需运行期证据属终审核对范围。
