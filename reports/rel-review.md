# 1.2.0 发版终审（rel-review）

- 工位：rel-review（1.2.0 发版前最后一道质量门，全新独立 agent，不复用任何工位）
- 任务：task-90
- 日期：2026-12-09
- 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control
- 写域：仅 reports/rel-review.md；其余只读（允许跑测试命令，未修改任何被审文件）

## 一、结论

**NO-GO。**

五项判据逐项：

| 判据 | 结果 | 说明 |
| --- | --- | --- |
| 锚 142/142 | 通过 | `node test/test-mutation.mjs --check-anchors` 亲跑 rc=0，末行「锚点校验：142/142 通过」；M138-M142 五条 find 串各恰命中 1 次 client.js 代码行，非注释 |
| 套件全绿 | 通过 | 亲跑 test.mjs 1752/0、test-integration 477/0、test-gap-notice 52/0，均 rc=0 |
| 发布物就绪 | 通过 | package.json version 1.1.1；files 含 lib/client.js/docs/locale；README「1.2.0 更新内容」节 21 条（6+3+12）、行尾标签 0 命中、锚号 M\d 0 命中；update.md 顶部 1.2.0 发版条目 hash 占位 |
| 工作树干净 | **不通过** | `git status --porcelain` 除任务书豁免的两条 audit-vs-ayowait 外，另有未跟踪 `reports/rel-gate.md`。该文件是 rel-gate 工位的五段报告，未随 HEAD `57d5ab6` 提交 |
| 用户向文档合规 | 通过 | README 21 条用户语言；W11 同源双条已在 R1 报告登记不虚增；无行尾标签、无内部编号 |

判据原文为「五项全过才 GO」。「工作树干净」判据的任务书豁免清单只列两条 audit-vs-ayowait 未跟踪报告，rel-gate.md 不在豁免内，故按 NO-GO 执行。修复属 lead 仲裁，本工位只记录不改。

R1 与 rel-gate 声明写域与实际写入清单一致，未发现越界（见第二节 2.6）。

## 二、证据

以下全部为本工位亲自实跑 / 实读（2026-12-09 19:57 后， Asia/Shanghai），不采信任何工位口头汇报。

### 2.1 锚检查与新锚抽验

亲跑：`node test/test-mutation.mjs --check-anchors`，输出末行「锚点校验：142/142 通过」，退出码 0；逐锚「命中 1 次」，M138-M142 全在列表。

新锚 find 串命中（对 client.js 原始字节 indexOf 计数，行号按命中前换行数计算）：

| 锚 | find 串落点 | 命中 | 行号 | 非注释 |
| --- | --- | --- | --- | --- |
| M138 | `  .tp-menu{top:56px;left:50%;right:auto;transform:translateX(-50%)}` | 1 | client.js:4012 | 是 |
| M139 | `left:12px;right:12px;justify-self:anchor-center;bottom:auto;` | 1 | client.js:3991 | 是 |
| M140 | `  .tp-menu{left:50%;right:auto;transform:translateX(-50%)}` | 1 | client.js:4018 | 是 |
| M141 | errorIds 收集块（多行，首行 `if (ledger !== null && typeof ledger === 'object'`） | 1 | client.js:4355 起 | 是 |
| M142 | tp-error 角标渲染段（多行，含 `className: 'tp-error'`） | 1 | client.js:10193 起 | 是 |

与 reports/rel-gate.md 2.1 表的行号（4012 / 3991 / 4018 / 4353-4357 / 10191-10197）一致。锚定义读 test/test-mutation.mjs:1967-2034，find/replace 与 rel-gate 报告一致。

### 2.2 套件复跑

| 套件 | 结果 | 退出码 |
| --- | --- | --- |
| node test/test.mjs | 1752 通过, 0 失败 | 0 |
| node test/test-integration.mjs | 477 通过, 0 失败 | 0 |
| node test/test-gap-notice.mjs | 52 通过, 0 失败 | 0 |

### 2.3 rel-gate 报告与四路 JSONL 核对

实读 reports/rel-gate.md（127 行）全文；四路 JSONL 全量逐行解析（不止抽 2 路）：

| 路 | 文件 | 行数 | caught | applied | environmental=true | restored | libIntact | recheckGreen | id 范围 | 重试 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| p1 | %TEMP%\mutation-rel-p1.jsonl | 36 | 36 | 36 | 0 | 36 | 36 | 36 | M1-M36 | 无 |
| p2 | %TEMP%\mutation-rel-p2.jsonl | 36 | 36 | 36 | 0 | 36 | 36 | 36 | M37-M72 | 无 |
| p3 | %TEMP%\mutation-rel-p3.jsonl | 35 | 35 | 35 | 0 | 35 | 35 | 35 | M73-M107 | M75、M104 各 1 次 |
| p4 | %TEMP%\mutation-rel-p4.jsonl | 35 | 35 | 35 | 0 | 35 | 35 | 35 | M108-M142 | 无 |

- 行数 36/36/35/35，与任务书及 rel-gate.md 2.4 表一致。
- caught 全 true（142/142）；environmental 全 false；还原三字段全 true。
- 四路 suitesHash 唯一值 `6da3aecb09eea86d`，与 rel-gate.md 2.5 一致。
- p3 重试 M75、M104 各 1 次，与 rel-gate.md 2.5「还原复跑重试留痕」一致。
- 并集 M1-M142 无重叠、无缺失（各路 unique 数等于行数，区间首尾相接）。

### 2.4 发布物核查

- package.json：`version` = `1.1.1`（未提前改版）；`files` = `["lib","client.js","cordis.patch.yml","vendor","locale","docs","icon.svg","README.md","LICENSE"]`，含 lib、client.js、docs、locale，四项齐全。
- README.md:18 起「## 1.2.0 更新内容」节存在；「上次更新以来 · 2026-12-02 → 2026-12-09」；新功能 6 条 / 改进 3 条 / 错误修复 12 条，合计 21 条 `- ` 列表项。
- 机检：该节内行尾 `\[.*\]$` 0 命中；`M\d` 锚号 0 命中。无内部编号、无行尾批次标签。
- 版本徽标仍 1.1.1（README.md:16 附近 img alt="version" … version-1.1.1），符合「发版提交才改」。
- update.md:7-35 顶部 1.2.0 发版条目存在；「提交 hash：随发版提交回填（占位）」；版本档位 1.2.0、日期 2026-12-09、批次内容、测试数字、路由对账、部署状态字段齐全。
- npm registry：`npm view dsh-subagent-dispatch-control version` = `1.1.1`。

### 2.5 git 状态核查

- HEAD：`57d5ab6570ce29a7cfb4cdf52267b123892a3e37`，subject「R1 用户向更新日志（终版：去行尾标签）+ 1.2.0 发版收口」，与任务书「最新 HEAD 57d5ab6」一致。
- `git status --porcelain`：
  - `?? reports/audit-vs-ayowait-local.md`（任务书豁免）
  - `?? reports/audit-vs-ayowait-remote.md`（任务书豁免）
  - `?? reports/rel-gate.md`（**不在豁免清单**）
- `git diff HEAD --stat` 为空（无已跟踪文件改动）。
- reports/ 目录 git ls-files 未见 rel-gate.md；`git log -- reports/rel-gate.md` 无历史。该报告是唯一未入库的工位五段报告。
- 说明：本工位开工时 team-preflight 曾提示 task-90「已建未派」，系本任务先建后领的正常间隙，非残留。

### 2.6 写域越界复核

**rel-gate（task-89）**：声明写域 `["test/test-mutation.mjs", "reports/rel-gate.md"]`。

- 报告第三节写入清单：test/test-mutation.mjs（追加 M138-M142）、reports/rel-gate.md——与声明一致。
- 报告只读清单为 client.js、lib/、test-client、test-badge-client、三份 W 报告、MUTATION-PARALLEL.md、AGENTS.md，均未列入写入。
- HEAD `57d5ab6` 及此前 W9/W10/W11 提交中，锚表改动在 test/test-mutation.mjs（gitignore，不入库），仓库可见面无越界文件。
- 结论：未越界。

**R1（task-88）**：声明写域 `["README.md", "update.md", "reports/fix-r1-changelog.md"]`。

- 报告第三节写入清单：README.md、update.md、reports/fix-r1-changelog.md——与声明一致。
- 同提交（57d5ab6）另有 TODO.md 第 12 条一处改动。R1 报告 3.2 写明「工作树另有 TODO.md 的 staged 改动（发版待办第 12 条，记录用户裁决；非本工位写入）」，已如实留痕。该行内容为发版流程描述，与 R1 用户向日志属同一发版收口语义，本工位不计为越界，仅登记供 lead 知悉。
- 结论：未越界（TODO.md 改动有留痕且已随 HEAD 提交）。

### 2.7 README 与 update.md 细节（不阻塞，随 rel-gate.md 一并记录）

- README.md:48 最后一条错误修复与下一节标题写成一行：`…统一成一套说法。## 能力`。R1 报告 3.1 称「插在原第 17 行『## 能力』之前」，插入时未保留原标题行独立。源码字符串核实 `## 能力` 前无换行。属排版缺陷，不影响「21 条 / 0 标签 / 0 锚号」机检，已过判据，随本报告登记待修。
- update.md:24 用户向摘要含「性能优化」节与开发数字（6136→6163、3.69 倍等），README 用户版已按用户裁决删除这些内容；两面呈现是设计而非矛盾，不判失败。
- README 21 条中新功能第 6 条（断点续跑）与错误修复第 11 条（无响应提醒）描述相近（10 分钟提醒 vs 断点继续），属两条独立变更，不判重复。

## 三、文件

只读清单（本工位未修改）：

- test/test-mutation.mjs（读锚定义 M138-M142）
- client.js（find 串命中核验）
- test/test.mjs、test/test-integration.mjs、test/test-gap-notice.mjs（执行，未改）
- reports/rel-gate.md、reports/fix-r1-changelog.md
- README.md、update.md、package.json、AGENTS.md、TODO.md
- %TEMP%\mutation-rel-p1..p4.jsonl
- git 元数据（status / log / show / ls-files / npm view）

写入清单：

- reports/rel-review.md：本报告（新建）

## 四、决策

1. **NO-GO，唯一阻塞项是 reports/rel-gate.md 未提交**。判据「工作树干净」的豁免清单是任务书明文（两条 audit-vs-ayowait），rel-gate.md 不在其中。修法建议（属 lead 仲裁，本工位不动）：把 reports/rel-gate.md 纳入版本库并提交（发版收口提交或单独提交均可），随后工作树只剩两条豁免未跟踪报告，即可转 GO。
2. **不自行提交 rel-gate.md**。本工位写域仅 reports/rel-review.md，提交推送属 lead 白名单（AGENTS.md 执行者分层第 3 类）。
3. **W9-A 无专属锚、AGENTS/README 锚数 142 文档同步、badge-client 崩溃形态**三项沿用 rel-gate.md 第五节登记，不重复展开；均不进 GO/NO-GO 判据，不因它们改判。
4. README 标题挤行与 TODO.md 第 12 条随 HEAD 提交两事，不进判据，登记待 lead 处置。

## 五、未解决问题

1. **reports/rel-gate.md 未提交（阻塞 GO）**：工作树第三个未跟踪文件。任务书豁免清单未含它。待 lead 决定入库提交时机。
2. **W9-A 反向漂移无专属变异锚**：rel-gate.md 第五节第 1 条已登记；W10-A 守卫覆盖主规则，但「主规则被改回 anchor(right)」无变异锚。待后续补锚。
3. **锚数 142 的文档同步未做**：AGENTS.md:35、:168 仍写「当前 137 锚」；README 用户版不含锚数（用户裁决，无需同步）。属发版文档批次。
4. **test-badge-client 崩溃形态**：M139-M142 定点红验中该套件以 `provider "boom" resolve threw` 未捕获异常退出，按闸设计计为抓到；存在断言红被崩溃掩盖的风险，rel-gate.md 第五节第 2 条已登记，待排查。
5. **README.md:48 标题挤行**：「## 能力」与最后一条错误修复同行。不阻塞判据，待排版修复。
6. **TODO.md 第 12 条随 R1 提交**：R1 声明写域不含 TODO.md，报告有留痕称非本工位写入。本工位不计越界，登记供 lead 对账。
7. **update.md 1.2.0 条目 hash 占位**：符合「发版提交才改」设计，随发版提交回填，非缺陷。
8. **临时证据易失**：四路 JSONL 与日志在 %TEMP%，宿主重启后不可复现；是否归档由 lead 决定（rel-gate.md 第五节第 4 条同款）。
