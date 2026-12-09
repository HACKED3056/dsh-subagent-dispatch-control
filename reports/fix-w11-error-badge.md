# W11 报错角标修复报告

工位：W11（client.js 报错角标修复，worker 实现岗）
任务：共享任务 task-87「W11 报错角标修复」
日期：2026-12-09
写域：client.js、test/test-client.mjs、test/test-badge-client.mjs、reports/fix-w11-error-badge.md

## 一、结论

修复完成，三块验收全部落地并实测全绿。

- 用户实证缺口：子代理报错后，展开面板行已显示红「（报错）」，但收起态进度胶囊旁**没有任何角标**，
  顶部只有「0/1 · 0%」。根因是 `agentProgressOf` 四类集合（completed / running / pausedIds /
  orphanIds）都不收报错 agent（它有 endedAt/errorAt，不是孤儿 open 形态），整条报错事实被吞。
- 修法落地：
  1. `agentProgressOf` 新增 `errorIds` 集合与 `error` 计数，判据与行渲染 `agentRowStateOf`
     的报错分支**逐字同源**：`ledger.status === 'error' && (ledger.endedAt != null || ledger.errorAt != null)`。
     报错 agent 在 completed/paused/orphan 统计前 `continue`，因此**不计入 completed**（分子不含，
     percent 口径不变，报错不等于完成，不虚增百分比）。
  2. 收起态新增第四角标 `span.tp-error`「N 报错」，title「报错的子代理数」，danger 红
     `var(--dsw-alias-state-danger-primary,#e5484d)`（与行内 `tp-icon-error` 同色系），
     与「N 运行中」「N 已暂停」「N 已停止」同排、可并存互不吞。
  3. 读屏 `aria-label` 追加「，N 报错」（位置在「，N 已停止」之后、主模型亲做中之前）。
- 测试数字（实测，0 失败）：
  - test/test-client.mjs：1540 通过 → **1554 通过（+14）**，0 失败
  - test/test-badge-client.mjs：515 通过 → **520 通过（+5）**，0 失败
  - 零回归抽跑：test/test.mjs 1752/0（同基线）、test/test-agent-error.mjs 46/0、
    `node --check client.js` 通过、`node test/test-mutation.mjs --check-anchors` 137/137
    （本工位未改锚表，新锚候选交后续入组流程）
- 锚候选 2 个，均已在影子副本上实测「修坏必红」（真文件未被变异污染），见证据第 5 条。

## 二、证据

### 1. 改动落点（client.js，改后行号）

| 落点 | 行号 | 内容 |
| --- | --- | --- |
| `agentProgressOf` JSDoc | 4292-4303 | 返回值类型补 `errorIds/error`，W11 口径说明 |
| errorIds 声明 | 4319 | `const errorIds = new Set()`（与 pausedIds/orphanIds 同款） |
| 判据收集 | 4349-4358 | ledger 取数后、orphan 检查前：同源判据命中 → `errorIds.add` + `continue` |
| 返回值 | 4378 | `orphanIds, errorIds, error: errorIds.size` |
| CSS 第四角标 | 4159-4161 | `.tp-error:not(.tp-row){flex:none;color:...danger-primary,#e5484d;font-size:10px;line-height:16px;white-space:nowrap}` |
| 渲染分支 | 10189-10198 | `agentStats.error > 0` → `span.tp-error`「N 报错」+ title「报错的子代理数」 |
| aria-label | 10136 | `+ (agentStats.error > 0 ? '，' + agentStats.error + ' 报错' : '')` |

### 2. 端到端行为（test-client §35，14 条新断言）

- 纯函数：报错 agent → `errorIds` 含它、`error=1`（35-1）；`completed=0 / percent=0`（35-2）；
  同一行判据与 `agentRowStateOf` 同源返回「报错」（35-3）；只有 `errorAt` 无 `endedAt` 的
  error 行同样计入（35-4，v13 事实源）；error 行无 endedAt/errorAt → 不误报（35-5，与行渲染
  同保守）。
- 收起态：trigger 含「1 报错」+ `tp-error` + title（35-6）；CSS 规则与 danger token 存在（35-7）；
  顶部仍「0/1 · 0%」（35-8）；aria-label「子代理进度：0/1 完成，1 报错」（35-9）。
- 口径并存：完成 + 报错 → 「1/2 · 50%」+「1 报错」（35-10，报错不吞完成、完成不吞报错）；
  运行中 + 已暂停 + 已停止 + 报错四角标并存（35-11）且 aria-label 依次补全
  「0/4 完成，1 已暂停，1 已停止，1 报错」（35-12）；无报错 → 不渲染且收起态仍 4 个固定子元素
  （35-13）；2 个报错 → 「2 报错」+「0/2 · 0%」（35-14）。

### 3. 合并包护栏（test-badge-client §9，5 条新断言）

- `.tp-error:not(.tp-row)` 规则存在且含 danger token / flex:none / 10px / nowrap；
- 渲染分支三要素（`className: 'tp-error'`、title、`agentStats.error + ' 报错'`）在合并 bundle 内；
- `agentStats.error > 0` 恰 2 处（读屏 aria-label + 角标渲染）；
- `agentProgressOf` 返回值含 `orphanIds, errorIds, error: errorIds.size`；
- 报错判据串恰 2 处（`agentRowStateOf` + `agentProgressOf`），钉住「同源不另起一套」。

### 4. 实跑命令与结果

```
node --check client.js                                   → 0（语法通过）
node test/test-client.mjs                                → 1554 通过, 0 失败（基线 1540）
node test/test-badge-client.mjs                          → 520 通过, 0 失败（基线 515）
node test/test.mjs                                       → 1752 通过, 0 失败（零回归）
node test/test-agent-error.mjs                           → 46 通过, 0 失败（读 client.js 的第三套件）
node test/test-mutation.mjs --check-anchors              → 137/137 通过（锚表未改）
git status --porcelain                                   → 仅 client.js 为修改（test/ 在 .gitignore；报告新增）
```

### 5. 锚候选（find 串为代码行、非注释；影子副本 `split` 计数实测恰 1 次）

影子做法：复制 client.js + lib/ + 两套件到 `.tmp-w11-mut/`，在影子副本上应用 find/replace 并跑套件，
跑完删除，**真 client.js 零污染**（脚本 test/w11-shadow-mutate.mjs 用后已删除）。

**锚候选 W11-A（建议入组编号 M138）**

```
id: 'M138'
title: '删 errorIds 收集块（报错不进集合）'
invariant: '报错 agent 必须进 errorIds（收起态「N 报错」与行渲染同源）'
expect: 'test-client.mjs 35-1/35-4/35-6/35-9/35-10/35-11/35-12/35-14 应红（实测 1546 通过/8 失败）；
test-badge-client.mjs「报错判据与行渲染逐字同源」应红（实测 519 通过/1 失败）'
file: 'client.js'
find: [
  "        if (ledger !== null && typeof ledger === 'object'",
  "          && ledger.status === 'error' && (ledger.endedAt != null || ledger.errorAt != null)) {",
  "          errorIds.add(agent.id)",
  "          continue",
  "        }",
].join('\n')
replace: ''
```

**锚候选 W11-B（建议入组编号 M139）**

```
id: 'M139'
title: '删收起态第四角标渲染段'
invariant: 'agentStats.error > 0 必须渲染 tp-error「N 报错」'
expect: 'test-client.mjs 35-6/35-10/35-11/35-14 应红（实测 1550 通过/4 失败）；
test-badge-client.mjs「报错角标渲染分支」「两处生效恰 2 处」应红（实测 518 通过/2 失败）'
file: 'client.js'
find: [
  "        agentStats.error > 0",
  "          ? h('span', {",
  "              className: 'tp-error',",
  "              key: 'error',",
  "              title: '报错的子代理数',",
  "            }, agentStats.error + ' 报错')",
  "          : null,",
].join('\n')
replace: ''
```

两个 find 串均只命中代码行；replace 后 `node --check` 合法（删除块后仅余空行，不影响语法）。
注意：W11-A 的 find 串同时是「同源判据串」的第二次出现，删它会让 test-badge-client 的同源计数
断言先红 —— 属预期第二信号，不是假锚。

## 三、文件

只读清单（未修改，按纪律核对）：

- lib/ 全部模块（本工位未改任何 lib/）
- test/test.mjs、test/test-agent-error.mjs（仅复跑零回归）
- test/test-mutation.mjs（仅 --check-anchors 核锚，未改锚表）
- AGENTS.md（自动注入的工位契约）
- 临时影子目录 `.tmp-w11-mut/` 与临时脚本 `test/w11-shadow-mutate.mjs`（用后删除，净零残留）

写入清单：

- client.js（+36/-3：errorIds 收集 + 第四角标 CSS/渲染 + aria-label + 注释/文档）
- test/test-client.mjs（追加 §35 区块，14 条断言；既有 1540 条零改动）
- test/test-badge-client.mjs（§9 合并包护栏追加 5 条断言；既有 515 条零改动）
- reports/fix-w11-error-badge.md（本报告）

## 四、决策

1. **判据逐字同源**：新增收集块直接复用行渲染判据串，不抽公共函数（抽取会动 8566 行渲染分支，
   超出本工位最小修法范围）；用 test-badge-client 的「判据串恰 2 处」断言钉住同源关系。
2. **收集位置与 continue**：放在 ledger 取数后、orphanIds 检查前，命中即 `continue`。这样报错
   agent 既不进 completed（不虚增百分比），也不进 paused/orphan（与行渲染 error 分支优先一致）。
   错误行有 endedAt 时 `ledgerOrphanStoppedOf` 本就恒 false，位置前移也消除「脏数据同时 open」
   的理论并存。
3. **class 命名与选择器**：`tp-error` + `:not(.tp-row)` 限定，沿用 `.tp-stopped` 先例；当前没有
   名为 `tp-error` 的计划行 class，限定为防御性写法（族内一致，防未来复用误染）。
4. **角标顺序**：视觉顺序 运行中 → 已暂停 → 已停止 → 报错 → 主模型亲做中；aria-label 同序
   （「已停止」后补「报错」），与视觉一致。
5. **百分比口径不变**：报错仍算未完成（0/1 · 0%），不把「报错」改造成「已结束」，避免虚增完成度；
   若产品上希望报错收场另计，需用户裁决（见第五节）。
6. **测试分工**：行为断言进 test-client（渲染树口径），合并包源码护栏进 test-badge-client
   （延续 W4/W8/W10 的 [9] 合并包护栏模式），两处互补而非重复。

## 五、未解决问题

1. **running 与 error 并存时的循环顺序缺口（理论）**：`agentProgressOf` 先判 `isRunning` 再读台账；
   若摘要/会话事件源仍报 running 而同 id 台账已 error+endedAt，行渲染会显示「报错」（error 分支
   优先于 running），但 errorIds 不收（顶部无「N 报错」）。本次按 lead 指令只在 orphan 附近最小
   插入，真实用户场景（报错后 isRunning=false）已由 §35 覆盖。是否把 error 判据前移到 running
   分支之前（或统一由行状态派生），会改变 running 计数语义，留 lead 裁决。
2. **展开态面板 head 无第四角标**：现状三个角标的唯一展示位是收起态 trigger；本任务目标是收起态
   可见性。若用户希望展开态 head 也显示「N 报错」，可另立最小任务。
3. **真实 GUI 观感未验证**：本工位按 Node 侧渲染树口径断言（颜色 token、字号、nowrap、并存顺序），
   实际视觉效果需用户在 GUI 里确认（尤其是红色角标与既有红「已停止」并排时的辨识度）。
