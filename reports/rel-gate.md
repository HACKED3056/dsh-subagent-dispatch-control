# 发版批锚收口 + 142 锚分区聚合闸（rel-gate）

- 工位：rel-gate（1.2.0 发版批锚收口 + 聚合闸），任务 task-89
- 日期：2026-12-09
- 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control（bash 路径 /d/桌面/...）
- 写域：test/test-mutation.mjs、reports/rel-gate.md

## 一、结论

1. **锚入组：137 → 142（M138-M142 共 5 锚）**。W10-A/W10-B、W11-A/W11-B 四条候选原 find 串各恰好命中 1 次代码行，直接入组；W9 两条候选中 **W9-A 未入组**（find 串随 W10 主规则改动失效，且其「主规则视口居中」语义已被 W10 守卫覆盖，按任务书不重复入组，如实记录），**W9-B 按现行为修正 find 串后入组**（原串因 W10 给老宿主回退补 `right:auto` 失效；语义不变，红点落在 W10 同语义断言上）。
2. **`--check-anchors`：142/142 通过**（入组前 137/137）。
3. **定点红验：5/5 锚 rc=0、抓取率 1/1、还原复跑全绿、无重试**。红点：M138 test-client 1 红（badge-client 全绿）；M139 test-client 2 红；M140 test-client 1 红；M141 test-client 8 红；M142 test-client 4 红；M139-M142 的 test-badge-client 均以退出码 1「崩溃」形态被抓（未捕获异常 `provider "boom" resolve threw`，按闸设计计为抓到，见 2.5 说明）。
4. **四路分区聚合闸：142/142 被抓、0 未生效 / 0 环境失败 / 0 未抓到、142/142 还原复跑全绿**；四路 rc=0 且日志末行 `EXIT_CODE=0`；每路污染检查 93 通过 / 0 失败；四路 `suitesHash` 一致（`6da3aecb09eea86d`）；重试留痕 2 条（M75、M104，均为首次 `test.mjs [60] A-02` 负载型性能断言红、第二次全绿，逐条见 2.5）；墙钟 51 分 10 秒（19:01:12 → 19:52:22）。
5. **发版门判定：变异闸口径通过（142/142 + rc=0 + 0 异常），可进 1.2.0 发版**。遗留两项见第五节（W9-A 反向漂移无专属锚、test-badge-client 崩溃形态）。

## 二、证据

### 2.1 入组前 find 串命中核对（代码行、非注释）

| 候选 | find 串（目标位置） | 命中 | 处置 |
| --- | --- | --- | --- |
| W9-A | `top:calc(anchor(bottom) + 8px);left:50%;transform:translateX(-50%);right:auto;bottom:auto;` | 0 次 | 失效，不入组：translateX 已被 W10 从主规则删除，语义被 W10 覆盖（W10-A 即打回 W9 视口居中） |
| W9-B（原串） | `  .tp-menu{top:56px;left:50%;transform:translateX(-50%)}` | 0 次 | 失效：W10 给老宿主回退补了 `right:auto` |
| W9-B（修正串） | `  .tp-menu{top:56px;left:50%;right:auto;transform:translateX(-50%)}` | 1 次（client.js:4012，代码行） | 入组 M138 |
| W10-A | `left:12px;right:12px;justify-self:anchor-center;bottom:auto;` | 1 次（client.js:3991） | 入组 M139 |
| W10-B | `  .tp-menu{left:50%;right:auto;transform:translateX(-50%)}` | 1 次（client.js:4018） | 入组 M140 |
| W11-A | 5 行块：`if (ledger ... 'error' ...) { errorIds.add(agent.id) continue }` | 1 次（client.js:4353-4357） | 入组 M141 |
| W11-B | 7 行块：`agentStats.error > 0 ? h('span', { className: 'tp-error' ... }) : null` | 1 次（client.js:10191-10197） | 入组 M142 |

核对方法：`client.js` 原始字节上的 `indexOf` 循环计数（等价逐条 grep），命中位置逐条对行号；多行 find 串按报告逐字复制、含缩进。

### 2.2 锚点校验与定点红验

- 入组后 `node test/test-mutation.mjs --check-anchors` 末行：`锚点校验：142/142 通过`（rc=0）。
- 分区计数（`--check-anchors --from/--to`）：M1-M36 `36/36`、M37-M72 `36/36`、M73-M107 `35/35`、M108-M142 `35/35`，合计 142。
- 定点红验（逐条串行，`--only=Mxx`）：全部 `抓取率：1/1`、`还原：已写回原始内容，lib/ 指纹与初始一致；还原后复跑：全绿`、`还原复跑重试留痕：无`、`退出码 0`。

| 锚 | 变异对象 | 实际红点（日志原文摘要） | rc | 抓取率 | 还原复跑 | 重试 |
| --- | --- | --- | --- | --- | --- | --- |
| M138 | W9 老宿主回退删 translateX 并退回 right:16px | test-client 1 红：「W10：老宿主 @supports 回退顶部居中且不再 right:16px（top:56px + left:50% + right:auto + translateX）」；badge-client 全绿（合并包护栏不覆盖回退） | 0 | 1/1 | 全绿 | 无 |
| M139 | W10 主规则打回 W9 视口居中 | test-client 2 红：「W10：菜单以触发器中心为锚点居中…」「W10：视口夹取安全带…」；badge-client 崩溃退出码 1（`provider "boom" resolve threw`） | 0 | 1/1 | 全绿 | 无 |
| M140 | W10 中间世代回退删 translateX | test-client 1 红：「W10：中间世代 @supports 回退…」；badge-client 崩溃退出码 1（同上） | 0 | 1/1 | 全绿 | 无 |
| M141 | W11 删 errorIds 收集块 | test-client 8 红（日志列 35-1/35-4/35-6/35-9 后标「…等 8 条」）；badge-client 崩溃退出码 1（同上） | 0 | 1/1 | 全绿 | 无 |
| M142 | W11 删第四角标渲染段 | test-client 4 红（35-6/35-10/35-11/35-14）；badge-client 崩溃退出码 1（同上） | 0 | 1/1 | 全绿 | 无 |

### 2.3 四路分区与结果文件

条件：Windows 本机、隐藏计划任务 `mutation-rel-p1..p4`（`-Hidden`、`-AllowStartIfOnBatteries`、`-DontStopIfGoingOnBatteries`、2099 占位触发、手动 `Start-ScheduledTask`）、每路独立 `--results-file` 与 `--resume`、工作目录 = 仓库根。

| 路 | 锚区间 | 锚数 | 结果文件 | 日志 | 任务名 |
| --- | --- | --- | --- | --- | --- |
| p1 | M1-M36 | 36 | `%TEMP%\mutation-rel-p1.jsonl` | `%TEMP%\mutation-rel-p1.log` | mutation-rel-p1 |
| p2 | M37-M72 | 36 | `%TEMP%\mutation-rel-p2.jsonl` | `%TEMP%\mutation-rel-p2.log` | mutation-rel-p2 |
| p3 | M73-M107 | 35 | `%TEMP%\mutation-rel-p3.jsonl` | `%TEMP%\mutation-rel-p3.log` | mutation-rel-p3 |
| p4 | M108-M142 | 35 | `%TEMP%\mutation-rel-p4.jsonl` | `%TEMP%\mutation-rel-p4.log` | mutation-rel-p4 |

区间首尾相接、互不重叠，36+36+35+35 = 142，并集 = 1..142。

### 2.4 聚合闸逐路验收

条件：Windows 本机；隐藏计划任务 `mutation-rel-p1..p4`（Hidden=True、AllowStartIfOnBatteries=False、StopIfGoingOnBatteries=False、2099 占位触发、手动 `Start-ScheduledTask`）；每路独立 `--results-file` 与 `--resume`、独立 UTF-8 日志；工作目录 = 仓库根。启动时四路日志均记录「续跑模式（--resume）：结果文件 …（不存在，将从零开始）；已有记录 0 条」，四路 `runId` 各一（无二次启动/续跑叠加）。

| 路 | 锚区间 | 锚数 | rc（EXIT_CODE / LastTaskResult） | 抓取 | 未生效/环境失败/未抓到 | 还原复跑全绿 | 重试 | 污染检查 | 平均锚耗时 | 完成时刻（日志末写） | 墙钟（自 19:01:12） |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| p1 | M1-M36 | 36 | 0 / 0 | 36/36 | 0/0/0 | 36/36 | 0 | 93 通过 / 0 失败 | 81.1 秒 | 19:50:37 | 49 分 25 秒 |
| p2 | M37-M72 | 36 | 0 / 0 | 36/36 | 0/0/0 | 36/36 | 0 | 93 通过 / 0 失败 | 83.4 秒 | 19:51:59 | 50 分 47 秒 |
| p3 | M73-M107 | 35 | 0 / 0 | 35/35 | 0/0/0 | 35/35 | 2（M75、M104） | 93 通过 / 0 失败 | 86.4 秒 | 19:52:22 | 51 分 10 秒 |
| p4 | M108-M142 | 35 | 0 / 0 | 35/35 | 0/0/0 | 35/35 | 0 | 93 通过 / 0 失败 | 85.0 秒 | 19:51:31 | 50 分 19 秒 |

四路日志均有且仅有一行「→ 基线全绿，可以开始变异。」；0 行「环境性失败」；日志末行均为 `EXIT_CODE=0`，计划任务 `LastTaskResult` 均为 0。

### 2.5 聚合校验与说明

- 并集与唯一性：四路 JSONL 合计 142 行 = 142 个唯一锚号；锚号范围 1..142；缺失 0；跨路重叠 0；越界 0；每路锚号均落在自己的区间内。
- 抓取：`caught=true` 142/142；`applied=true` 142/142；`environmental=false` 142/142；日志「未被任何套件抓到」0 行；每路「抓取率：36/36、36/36、35/35、35/35」「退出码 0：全部变异被抓，测试网有效。」
- 还原：`restore.restored=true` 142/142；`restore.libIntact=true` 142/142；`restore.recheckGreen=true` 142/142；「还原失败」0 行。
- 重试留痕（逐条）：M75、M104 各 1 次。两次均为第一次 `test/test.mjs` 红在「[60] A-02 规模翻倍耗时比 < 3（线性 ≈2 / 旧二次方 ≈3.8）」（负载相关性能断言），第二次全绿；JSONL `restore.retries` 与 p3 日志「还原复跑重试留痕：本轮触发 2 次」逐条一致，不涉及抓取判定、lib 指纹或污染检查（这些层不重试）。
- 套件一致：四路 `suitesHash` 全部为 `6da3aecb09eea86d`（同一份 SUITES，抓取口径可比）。
- 污染检查：每路「插件目录污染检查（运行前后 sha256 比对）」93 通过 / 0 失败；无「插件目录被污染」告警；闸后 `git status` 仅新增未跟踪报告（本报告与两条既有 audit 报告），`client.js` 与 `lib/` 零改动。
- 闸后复验：`--check-anchors` 仍 142/142；四路 JSONL 尾行完整（均以 `}` 结尾，无撕裂）；四路任务已注销（`Get-ScheduledTask mutation-rel-p*` 剩余 0）。
- 运行窗口：启动前 `list_agents` 全 inactive、无其它 node 闸进程；四路在 19:01:12 同时启动，窗口内无仓库写入。

说明一：`test-badge-client.mjs` 在 M139-M142 四条定点红验中以「崩溃（退出码 1）：[subagent-route-badge] provider "boom" resolve threw: boom」形态被抓，M138 时该套件全绿。脚本的抓取判定按套件退出码非 0 计，崩溃计入「抓到」而非环境失败（与 reports/fix-close-3-fullgate.md 同款说明）；基线全绿 + 还原复跑全绿，故不构成假锚。断言级主要红点（test-client）逐条可见。
说明二：M141 的 find 串同时是「同源判据串」第二次出现，删它先触发 test-badge-client 同源计数断言（W11 报告已预告，属预期第二信号，不是假锚）；本次该套件先以未捕获异常退出，红因仍是同一变异。

### 2.6 耗时

- 入组 + 定点红验：18:42:02 → 19:00:49，约 18 分 47 秒（含一次宿主会话替换导致的 M140-M142 重跑；M138/M139 一次通过）。
- 四路聚合闸墙钟：19:01:12 → 19:52:22，**51 分 10 秒（3070 秒）**。
- 单锚平均 84.0 秒（最短 40.2 秒、最长 151.7 秒）；四路锚耗时合计 11923 秒。
- 单跑外推 142 × 84 秒 ≈ 11928 秒 ≈ 3 小时 18 分 48 秒；加速 = 单跑外推 / 墙钟 ≈ **3.89 倍**；并发利用率 11923 / 3070 ≈ 3.88 倍。
- 对比 B 批（137 锚、27 套件、两段合计 62 分 42 秒、平均约 101 秒/锚）：本批套件表 21、平均 84 秒/锚，墙钟少约 11 分钟，属套件表缩减后的预期差异。
- 锚总数变化：137 → 142（+5）。

## 三、文件

只读清单（未修改）：

- `client.js`（变异目标；运行前后未改，聚合闸只读复制）
- `lib/` 全部模块（未修改；闸内每锚还原后 lib 指纹一致）
- `test/test-client.mjs`、`test/test-badge-client.mjs`（红点来源，只读）
- `reports/fix-w9-center.md`、`reports/fix-w10-anchor-center.md`、`reports/fix-w11-error-badge.md`（锚候选来源）
- `docs/MUTATION-PARALLEL.md`（并行跑法依据）
- `AGENTS.md`（仓库纪律）

写入清单：

- `test/test-mutation.mjs`：追加 M138-M142 五锚（含批次注释与 W9 处置说明）；M1-M137 未改动。
- `reports/rel-gate.md`：本报告。

仓库外临时产物（%TEMP%，未写入仓库）：`mutation-rel-p1..p4.jsonl` / `.log` / `.ps1`、`rel-gate-M138..M142.log`、`rel-gate-register.ps1`、`rel-gate-monitor.sh`、`rel-gate-aggregate.mjs`。

## 四、决策

1. **W9-A 不入组**：主规则已改为 `justify-self:anchor-center` 且注释明令不得再用 `translateX(-50%)`，W9-A 的 find 串 0 命中；若硬造会引入与 W10 用户裁决相反的假锚。其语义由 W10 守卫覆盖（W10-A 即把主规则打回 W9 视口居中，红点含 W10 主规则断言）。
2. **W9-B 修 find 串后入组**：硬约束要求「验锚失败先修 find 串，不静默跳锚」；W10 给老宿主回退补 `right:auto` 导致原串失效，修正为现行为串后命中 1 次。变异语义与原候选完全一致（老宿主回退不得残留 `right:16px`、必须保留 `translateX(-50%)` 居中），红点落在 W10 替换后的同语义断言上，不构成重复入组。
3. **编号按 W 批次顺序**：W9-B = M138、W10-A = M139、W10-B = M140、W11-A = M141、W11-B = M142（W11 报告建议的 M138/M139 因 W9/W10 先入组顺延）。
4. **四路按锚数均分**（36/36/35/35），不按文件或语义分组：分区只影响墙钟，不影响判定口径；首尾相接保证并集完整、便于逐区间 `--check-anchors` 核对。
5. **badge-client 崩溃按抓到处理**：闸的既有判据是「套件退出码非 0 即抓到」，崩溃不属 environment=true；若改判会导致与既有全量闸口径不一致。风险与排查建议记入第五节。
6. **定点红验串行、聚合闸并行**：定点阶段逐条跑避免负载干扰红点；聚合阶段才四路并发，且运行窗口内无其它工位写入 `lib/`、`test/`、`client.js`。

## 五、未解决问题

1. **W9-A 反向漂移无专属变异锚**：现有守卫只有 test-client 的「菜单规则不得含 `anchor(right)`」断言（W9/W10 反漂移，无对应变异锚）。建议后续补 1 锚：把主规则 `justify-self:anchor-center` 段替换为 `right:anchor(right)`，预期 test-client 该断言红。本次按任务书「失效的不硬造」未自行新造锚。
2. **test-badge-client 的崩溃形态**：4 条定点红验中该套件以未捕获异常退出而非断言级红（同一消息 `provider "boom" resolve threw`），虽按闸设计计为抓到，但存在「断言红被崩溃掩盖」的风险，建议排查该套件的未捕获 Promise / 时序敏感路径。
3. **锚数文档同步**：142 锚尚未同步到 AGENTS.md、README、TODO 等文档（现多为 137 口径），属发版文档批次，不在本工位写域。
4. **临时证据易失**：四路 JSONL 与日志在 `%TEMP%`，宿主重启或清理后不可复现；是否归档进仓库由 lead 决定。