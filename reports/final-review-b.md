# F 独立终审（B 批）— reports/final-review-b.md

> 独立终审纪律：全新独立 agent（f-review-b），不复用任何工位上下文；所有数字以本工位亲自实跑、实读、实解析为准，不采信任何工位口头或书面自述。核验时间 2026-12-09 14:09 起（Asia/Shanghai）。

## 一、结论

**GO。**

判据（四块全过，无 P1/P2 阻塞项）：

1. 修法证据独立复核 12 处（超出 ≥10 要求），0 处实质缺陷；
2. 复跑抽查 4 套件（2 既有 + 2 gap）全部 rc0，断言数与 R（B 批）基线逐位一致；`--check-anchors` 实测 **137/137**；新锚 M128-M137 全部 10 条 find 串逐条比对源码，均命中代码行非注释（超出抽 ≥4 要求）；M44/M125 重写锚 find 串均命中现行为代码行；
3. 写域越界复核 8 工位 + lead 仲裁：0 项实质越界；1 项归属待记账（详见决策 3 与未解决问题 5）；
4. V（B 批）137 锚闸：四路 JSONL 原始结果文件独立解析，34+34+34+35=137、并集去重恰 137 锚，caught/applied/restored 全 true、重试 0，与报告汇总一致；两段口径（暂停段 66 + 续跑段 71）与 round1 文件行数（17+16+17+16=66）互相印证。

已知记录级遗留 8 项（见「五、未解决问题」），全部为文档同步、写域外残留与流程注记性质，不阻塞发版决策。

## 二、证据

### 2.1 修法证据独立复核（12 处，实读源码与测试）

1. **AGENTS.md 四纪律 + 组织结构条目**：`git diff --numstat AGENTS.md` = 33 insertions / 1 deletions。逐行核对 diff：唯一 1 deletion 是 §七看门狗行整行替换（「卡死看门狗（仅宿主日志，不进模型上下文）」→ 两态文案），即 lead 声明的白名单单行仲裁修复；**扣除该 1+/1- 后，B1/B3 写域内恰为 32 insertions / 0 deletions**，与任务书口径一致。新增条目实数 9 条：§一 1（向下拆分延伸句）、§二 2（计划书「为什么」优先、子代理中途自评上报）、§三 4（禁复用与审计独立、组织结构派发、拆分判据、worker 无 spawn 能力时）、§四 1（暂停落定确认）、§六 1（owner 报告子任务清单）。既有条目零删除零改动。
2. **K6 两态文案（tools.mjs）**：lib/tools.mjs:3411（description）与 :3531-3532（inbox 消息）均为「共享任务按两态处置——暂停=共享任务保持 in_progress（便于续接，不结任务）；终止=complete。」，与 AGENTS.md §四口径逐字一致；旧单态「结掉共享任务」在 tools.mjs 零残留（grep 证实）。
3. **B2 注入检测段（stuck.mjs）**：:799 `if (injectEnabled && idleMs >= stuckIdleMs)`（M131 find 串逐字命中）；:801 节流条件 `lastInjectedAt === undefined || current - lastInjectedAt >= injectRepeatMs`（M134 find 串命中）；默认节流 30 分钟（:119-122 DEFAULT_STUCK_INJECT_REPEAT_MS 注释与实现一致）。
4. **B2 两态判死**：:302-304 「检测到活动迹象，可能处于长回合中，未判死 / 无活动迹象，疑似已死」；:806 `activeEvidence = current - lastActivityAt < stuckIdleMs`（M132 find 串命中）；:698-706 存活证据三源合并（session 事件 lastProgressAt、工具活动 lastToolActivityAt、可选宿主探针 stuckActivityProbe），活动源不可读按无活动处理并标注（:56-57、:306）。
5. **B2 注入消费通道（notice.mjs）**：import 单向依赖 notice → stuck（:19-22 注释声明无环）；post-execute 内 `noteStuckToolActivity(key)` 回填工具活动时间戳；`drainStuckNotices(ctx, key)` 消费队列并以 `stuck-watchdog` section 注入，与既有 snapshot 同信封。测试面 §26.28a-g 落在 test/test-integration.mjs:6950 起，复跑输出含「§26.28g 文案纯函数」通过。
6. **W8 面板封顶与特异性**：client.js:3992 `#tp-menu-body{max-width:min(420px,calc(100vw - 24px));max-height:min(320px,calc(50vh));...}`；:3981-3987 注释说明宿主皮肤特异性 0,3,1 压过 .tp-menu（0,1,0）的实测证据（computed 978.4px/554.4px），id 选择器 1,0,0 反压。
7. **W8 换行与横条消除**：client.js:4042 `.tp-text{min-width:0;...;overflow-wrap:anywhere;white-space:normal}`（M126 关联行）；:4126 `.tp-agent-content{flex:1 1 auto;min-width:96px}`（M135 find 串逐字命中，名称列保底）；:4127-4128 静态行 wrap。
8. **W8 滚动条统一**：client.js:4020 `#tp-menu-body::-webkit-scrollbar-button{display:none;width:0;height:0}`（M136 find 串命中）；:4021 thumb `rgba(128,128,128,.35)` 固定中性灰（M137 find 串命中）；:4023-4024 track/corner 透明；:3992 内联 scrollbar-width:thin + scrollbar-color 兜底。
9. **W8 模型档小字已删**：client.js 全文 `tp-agent-route` 计数 **0 处**（grep 证实），且 M44 重写锚的注释（test-mutation.mjs:774-777）与 [7p] 删除断言构成反向守卫；名称恢复在 :8889 `primaryLabel = label !== '' ? label : (summaryTitle !== '' ? summaryTitle : name)` 主标签链。
10. **B4 并行跑法文档**：test/test-mutation.mjs 头注释「并行跑法」段存在（:45-52，分区原则、独立 --results-file、--resume、计划任务参数）；docs/MUTATION-PARALLEL.md 存在、303 行、未入库（?? 未跟踪，符合 test/docs 开发态策略——注意 docs/ 不在 .gitignore 属本批新增未提交件，入库与提交属 lead 收尾）。
11. **B5 锚收口**：`node test/test-mutation.mjs --check-anchors` 实测末行「锚点校验：137/137 通过」。M128-M137 十条 find 串逐一与源码比对：M128（tools.mjs:3410）、M129（:3531）、M130（:3411）、M131（stuck.mjs:799）、M132（:806）、M133（notice.mjs 消费段三行）、M134（stuck.mjs:801）、M135（client.js:4126）、M136（:4020）、M137（:4021），全部命中代码行非注释。M44 重写（test-mutation.mjs:770-793）find 串命中 client.js content push 行（:8910 区域），M125 重写（:1781-1797）find 串与 client.js:3992 整行逐字一致。
12. **R（B 批）双口径抽核**：静态 `grep -c 'assert.'` 实测 test-integration 994 / test-client 1 / test-badge-client 1 / test-gap-gates 0 / test-gap-notice 173，与 reports/regression-b.md 双口径表逐项相同；其数学核对（6163=6136+27、1806=1756+50、integration 464→477=B1+5/B2+8、client 1528→1536=W8+8、badge 507→513=W8+6）复算成立。

### 2.2 复跑抽查（独立运行，rc 与断言数）

| 套件 | 实测结果 | 与 R（B 批）基线 |
| --- | --- | --- |
| node test/test.mjs | 1752 通过 / 0 失败，rc0 | 一致 |
| node test/test-integration.mjs | 477 通过 / 0 失败，rc0 | 一致（含 §26.27/§26.28） |
| node test/test-gap-gates.mjs | 64 通过 / 0 失败，rc0 | 一致 |
| node test/test-gap-notice.mjs | 52 通过 / 0 失败，rc0 | 一致 |
| node test/test-mutation.mjs --check-anchors | 137/137 通过 | 一致 |

与 A 批基线差异仅三套件按登记上升（integration 477、client 1536、badge-client 513），本工位复跑的四套件与之零偏差。

### 2.3 V（B 批）原始结果文件独立解析

- %TEMP%/mutation-b-p1..p4.jsonl：34/34/34/35 行，每行 `"caught":true`、`"applied":true`、`"restored":true`，`"retries":[{` 计数 0；
- 并集去重锚号 = **137**（node 解析 id 去重），恰等于锚表全集；
- round1 文件（暂停段）17+16+17+16=66 行，与报告「暂停时完成 66/137」一致；两段 66+71 与「续跑剩余 71 锚」闭环；
- 两段墙钟合计 62 分 42 秒、每路污染检查 93 通过 / 0 失败、重试 0——均见 reports/mutation-gate-b.md 第六节，与原始文件不矛盾。

### 2.4 写域越界复核（报告文件清单 vs 任务板声明写域）

| 工位（任务） | 声明写域 | 报告写入清单 | 判定 |
| --- | --- | --- | --- |
| B1（task-76） | AGENTS.md、lib/tools.mjs（send_interrupt 段）、lib/stuck.mjs（文案常量若需）、test-integration、本报告 | AGENTS.md、tools.mjs、test-integration §26.27、报告；明列 stuck.mjs 未改 | 一致 |
| B2（task-77） | lib/stuck.mjs、lib/notice.mjs、lib/gate.mjs（若需）、test-integration、本报告 | stuck.mjs、notice.mjs、test-integration §26.28、报告 | 一致（gate.mjs 未动，属「若需」未用） |
| B3（task-78） | reports/fix-b3-org.md 单文件 | 单文件 | 一致 |
| B4（task-79） | test-mutation 头注释、docs/、本报告 | 同左（附 sha 证据）；事故段如实记录一次误触无参全量跑且 2 分钟内 job_kill、无写入 | 一致 |
| W8（task-80） | client.js、test-client、test-badge-client、本报告 | client.js 50+/47-、两测试、报告；三次追加指令均在 task-80 范围内（横条/名称/滚动条同属面板呈现修复） | 一致 |
| B5（task-81） | test-mutation、本报告 | 锚表（M44/M125 重写 + M128-M137）、报告 | 一致 |
| R-B（task-82） | test/coverage/regression.md（追加）、reports/regression-b.md | 同左；A 批段 163 行零改动 | 一致 |
| V-B（task-83） | test-mutation（预期不改）、reports/mutation-gate-b.md | 报告声明未改 test-mutation（本工位 sha 抽验与 B5 后状态一致）；写入仅报告 | 一致 |
| lead | 白名单单行仲裁：AGENTS.md §七看门狗行（1+/1-） | 与 diff 实测吻合 | 属白名单第 4 类，合规 |

**越界项**：0 项实质越界。1 项归属待记账见决策 3。

## 三、文件

### 只读清单（本工位未修改）

- AGENTS.md、TODO.md、update.md、client.js、lib/tools.mjs、lib/stuck.mjs、lib/notice.mjs、lib/dispatch-gate.mjs、lib/index.js（未修改确认）
- test/test.mjs、test/test-integration.mjs、test/test-gap-gates.mjs、test/test-gap-notice.mjs、test/test-mutation.mjs、docs/MUTATION-PARALLEL.md
- reports/：fix-b1-agents.md、fix-b2-watchdog.md、fix-b3-org.md、fix-b4-parallel.md、fix-b5-collect.md、fix-b8-panel2.md、mutation-gate-b.md、regression-b.md
- %TEMP%/mutation-b-p1..p4.jsonl 与 p1..p4.round1.jsonl（V 原始结果）

### 写入清单

- reports/final-review-b.md（本报告，唯一写入）

## 四、决策

1. **GO 判定**：四块验收全部达标且 0 实质缺陷；遗留全部为记录级，不构成 NO-GO 依据。
2. **「32/0」口径澄清**：任务书称 AGENTS.md「32 insertions / 0 deletions」；实测全文件 diff 为 33+/1-，唯一删除行是 lead 白名单单行仲裁（§七看门狗行），扣除后 B1/B3 写域内恰为 32+/0-。两项声明均属实，口径差异源于是否计入仲裁行，建议 lead 收尾时按「32+（B1/B3 写域）+ 1+/1-（lead 仲裁）」记账。
3. **TODO.md +1 行归属**：TODO.md 在 git 工作区有 1 行改动（#9 条目尾部追加「A 批已修……遗留观察……两处并入 B 批收尾或下一最小批」）。该文件不在任何 B 批工位声明写域内，亦非本工位所改；从内容与措辞判断属 lead 记账性质（与 task-80 的面板遗留观察直接对应），不判为工位越界，建议 lead 收尾时在批次记录里补一行归属说明。
4. **M44/M125 重写验证**：两条重写锚的 find 串均命中现行为代码行（M44→content push 行、M125→client.js:3992 整行逐字），编号保留、语义延续合理（M44 由「删显示」反转为「防恢复」守卫，M125 只换 find 串为新值行）；B5 报告的重复锚取舍（W8 候选 2/3 归 M44/M125 不重复入组）与锚注释一致，判定合理。
5. **B4 sha 口径注记**：B4 报告声称改动前后「正文 sha256 不变」，其对照基线是 B4 自身改动前后（aed15005→6a8f76a6）；当前文件 sha256 为 b6a3bd8f…，因 B5 随后新增 10 锚而漂移——非缺陷，属对照基线时点问题，本报告如实注记，不作为 B4 证据缺陷。
6. **docs/MUTATION-PARALLEL.md 锚数口径**：全文以 A 批 127 锚为实测示例（M1-M127 分区表），未更新至 137。文档自身声明「实测依据：A 批 V 工位」，示例性质非当前锚数宣称，方法学不受影响；建议下一文档批次顺带更新或加「锚数以 --check-anchors 实时为准」注记。
7. **docs/ 未跟踪文件**：MUTATION-PARALLEL.md 为未跟踪新文件；docs/ 不在 .gitignore，属待 lead 提交的正常新件，非入库策略违规。
8. **复跑授权引用**：本工位测试命令运行依据任务书「允许跑测试命令（R/V 已完成，无清洁窗口冲突）」；所有运行均为只读执行，未修改任何仓库文件。

## 五、未解决问题（不粉饰，修复属 lead 仲裁）

1. **AGENTS.md 锚数漂移（已知，lead 收尾同步）**：§二 :35 与 §九 :168 仍写「当前 113 锚」，实际 137（--check-anchors 实测）。§八 :159-160 的「M88-M113、87→113」是历史条目表述，非漂移，不需改。
2. **update.md 缺 B 批条目**：顶部最新条目仍为 A 批（1.1.4-dev 追加，2026-12-08）；B 批条目待 lead 收尾补齐（含锚 127→137、测试数字、路由对账）。
3. **lib/dispatch-gate.mjs:752 单态残留（已知，B1 写域外）**：「把已完成部分写进报告、结掉共享任务（team_task_update action: complete），不要再开新工作。」仍为旧单态口径，与 tools.mjs 两态文案不一致（该文件属工具描述面的逐字副本家族，改动须两处同步，B1 任务书明确写域外）。
4. **docs 36 锚历史快照（已知）**：docs/PACKAGE-README.md:775「36 个变异锚点」与 docs/FLOW-COVERAGE.md:188「36/36 全抓」为历史快照，未标注时效。
5. **TODO.md +1 行归属待记账**：见决策 3。
6. **面板修复活体验证依赖部署 + 重启**：W8 六项均已由 test-client 1536 / test-badge-client 513 断言钉住，但 computed 层面的最终确认需部署后宿主重启活体复核（W8/B5 报告已披露）；隔离复测页对宿主皮肤特异性压制的模拟有局限（client.js :3988 残余风险注释自认：皮肤若改用 !important 或更高特异性，封顶会再次失效）。
7. **TEST-PLAN/coverage 数字回填（承接 R-B 未决 1）**：test/TEST-PLAN.md 与 test/coverage/ 各片段仍为 A 批数字（integration 477、client 1536、badge 513 需回填），属登记类文档同步。
8. **V 两段式运行的过程注记**：V 首段因用户暂停未取得四路 rc0 与污染检查段，该段以「不把暂停记为通过」如实处理、续跑段补齐全部验收项；两段报告在 mutation-gate-b.md 内只增不改保留，口径完整，无遗留动作，仅提示阅读时需按第六节为准。
