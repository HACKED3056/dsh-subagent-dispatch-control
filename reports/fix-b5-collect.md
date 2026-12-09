# 工位报告：B5 断言锚收口（B 批）

- 日期：2026-12-09
- 工位：b5-collect（task-81）；批次：B 类批次 B5（断言锚收口）
- 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control（bash：/d/桌面/github上传/dsh-subagent-dispatch-control）
- 写域内写入：test/test-mutation.mjs、reports/fix-b5-collect.md
- 写域外未改：lib/、client.js、AGENTS.md、update.md、TODO.md、其它 test/ 文件
- 声明档：provider=magpie / model=auto/deepseek-flash（任务书给定）

## 一、结论

1. **锚全部入组（验收①完成）**：M44/M125 两条失效锚重写（编号保留、不增锚数），
   B1 三锚（M128-M130）、B2 四锚（M131-M134，含可选 B2-D）、W8 三锚（M135-M137）入组，
   新增 10 条。锚数 127 → **137**，`node test/test-mutation.mjs --check-anchors` 结果
   **137/137 通过**（无 0 命中、无多次命中）。
2. **定点红验（验收①抽验完成并超额）**：重写锚 M44/M125 与 B1/B2/W8 各前 2 条共 8 条走
   `--only`（mktemp 副本、全 27 套件变异初跑 + 还原复跑）：两分区各 4/4 抓到、退出码 0、
   还原复跑全绿、插件目录污染检查通过。其余 4 条（M130/M133/M134/M137）用同款 mktemp 副本
   定向复验（只跑受影响套件）补证，变异均被抓、还原一致。12 条锚逐条变异后 `node --check`
   语法合法、find 串均落在代码行（非注释）。
3. **现状核验（验收②完成）**：锚入组前在仓库现态跑三套件，结果与任务书给定基准一致：
   test-integration 477 通过 / 0 失败，test-client 1536 通过 / 0 失败，
   test-badge-client 513 通过 / 0 失败（B1/B2/W8 声称的新断言当前全绿，本工位未新增套件断言）。
4. **重复取舍落实**：W8 锚候选 2 与重写后的 M44 同款语义 → 归 M44，W8 ② 不单独入组；
   W8 锚候选 3 与重写的 M125 同款语义 → 归 M125，W8 ③ 不单独入组（详见第四节决策 4）。
5. **报告落盘（验收③完成）**：本文件五段齐全，含锚入组表、M44/M125 重写决策、
   W8 ② 重复取舍、最终锚数。

## 二、证据

### 2.1 最终锚数与锚点校验

| 命令 | 结果 |
| --- | --- |
| `node test/test-mutation.mjs --check-anchors`（入组前） | 锚点校验 125/127 通过（M44、M125 命中 0 次，为两条待重写失效锚） |
| `node test/test-mutation.mjs --check-anchors`（入组后） | **锚点校验 137/137 通过** |
| `node --check test/test-mutation.mjs` | OK |

find 串逐条复核（临时脚本，不入库）：12 条锚（M44/M125/M128-M137）在目标文件均**恰 1 次命中**，
命中起始行去除缩进后均非注释行（非 `//`、`*`、`/*` 开头），变异后目标文件 `node --check` 均 OK。

### 2.2 锚入组表

红点计数格式为「套件 通过/失败」；基线为 test-integration 477/0、test-client 1536/0、
test-badge-client 513/0。

| 编号 | 来源 | find 简述（file） | 变异方向（replace） | 实测红点 | 验证方式 |
| --- | --- | --- | --- | --- | --- |
| M44（重写） | reports/fix-b8-panel2.md 第六节锚候选 2 | client.js `children.push(h('div', { className: 'tp-agent-content', key: 'content' }, contentChildren))` | 在该行前插入 `children.push(h('span', { className: 'tp-agent-route', key: 'route' }, '模型档 x'))`（恢复档位小字渲染应红） | test-client 1530/6：7p-0/7p-1/7p-3/7p-4/7p-5/7p-6；test-badge-client 512/1：合并包「面板行模型档小字已删除」 | --only=M44（全 27 套件） |
| M125（重写） | reports/fix-b8-panel2.md 锚候选 3 | client.js `#tp-menu-body{max-width:min(420px,calc(100vw - 24px));max-height:min(320px,calc(50vh));scrollbar-width:thin;scrollbar-color:...}` | 整行内 max-height 回退为 `min(420px,calc(100vh - 96px))`，其余属性不动 | test-client 1535/1：[5b]「菜单封顶高度同样用 #tp-menu-body 重写（W8 收紧为 min(320px, calc(50vh))）」；test-badge-client 512/1：[9]「合并包：进度面板封顶由 #tp-menu-body 重写（宽 420 + 高 min(320px,calc(50vh)) 两项都在）」 | --only=M125（全 27 套件） |
| M128 | reports/fix-b1-agents.md 2.4 B1-1 | lib/tools.mjs `要求它把已完成部分写进报告、不要再开新工作；` | 回退单态 `结掉共享任务` | test-integration 475/2：§26.27a、§26.27b | --only（全 27 套件） |
| M129 | reports/fix-b1-agents.md 2.4 B1-2 | lib/tools.mjs `把已完成部分写进报告、不要再开新工作；共享任务按两态处置——` | 回退单态 `结掉共享任务` | test-integration 475/2：§26.27b、§26.27c | --only（全 27 套件） |
| M130 | reports/fix-b1-agents.md 2.4 B1-3 | lib/tools.mjs `共享任务按两态处置——暂停=共享任务保持 in_progress（便于续接，不结任务）；终止=complete。` | 两态措辞漂移为「暂停=保持 in_progress（不结任务）」 | test-integration 476/1：§26.27a | 定向复验（mktemp 副本 + test-integration） |
| M131 | reports/fix-b2-watchdog.md 第五节 B2-A | lib/stuck.mjs `  if (injectEnabled && idleMs >= stuckIdleMs) {` | `if (false) {` 禁用注入检测段 | test-integration 471/6：§26.28a/b/c/d/e/f | --only（全 27 套件） |
| M132 | reports/fix-b2-watchdog.md 第五节 B2-B | lib/stuck.mjs `const activeEvidence = current - lastActivityAt < stuckIdleMs` | `const activeEvidence = false` 取消存活信号 | test-integration 476/1：§26.28c | --only（全 27 套件） |
| M133 | reports/fix-b2-watchdog.md 第五节 B2-C | lib/notice.mjs drainStuckNotices 消费段三行（for + sections.push + 闭括号） | 删消费段（注入队列永不出现在模型上下文） | test-integration 471/6：§26.28a/b/c/d/e/f | 定向复验（mktemp 副本 + test-integration） |
| M134 | reports/fix-b2-watchdog.md 第五节 B2-D（可选） | lib/stuck.mjs `if (lastInjectedAt === undefined \|\| current - lastInjectedAt >= injectRepeatMs) {` | `if (true) {` 取消 30 分钟节流 | test-integration 476/1：§26.28d | 定向复验（mktemp 副本 + test-integration） |
| M135 | reports/fix-b8-panel2.md 锚候选 1 | client.js `.tp-agent-content{flex:1 1 auto;min-width:96px}` | `min-width:0` 去掉名称列保底 | test-client 1535/1：[5b]「W8：名称列保底宽度」；test-badge-client 512/1：[9]「合并包：名称列保底 min-width:96px 且 basis auto」 | --only（全 27 套件） |
| M136 | reports/fix-b8-panel2.md 锚候选 4 | client.js `#tp-menu-body::-webkit-scrollbar-button{display:none;width:0;height:0}` | `display:block;width:16px;height:16px` 恢复箭头按钮 | test-client 1535/1：[5b]「W8：滚动条去上下箭头按钮」；test-badge-client 512/1：[9]「合并包：滚动条去箭头按钮 + thumb 中性灰」 | --only（全 27 套件） |
| M137 | reports/fix-b8-panel2.md 锚候选 5 | client.js `#tp-menu-body::-webkit-scrollbar-thumb{background:rgba(128,128,128,.35);...}` | background 回退 `var(--dsw-alias-scrollbar-bg-l2,rgba(128,128,128,.35))` | test-client 1535/1：[5b]「W8：滚动条 thumb 固定中性灰」；test-badge-client 512/1：[9]「合并包：滚动条去箭头按钮 + thumb 中性灰」 | 定向复验（mktemp 副本 + test-client/test-badge-client） |

未单列入组：W8 锚候选 2（归 M44）、锚候选 3（归 M125），原因见第四节决策 4。

### 2.3 定点红验证据（--only 两分区，全 27 套件）

| 分区命令 | 锚 | 结果 |
| --- | --- | --- |
| `node test/test-mutation.mjs --only=M44,M125,M128,M129` | M44、M125、M128、M129 | 抓取率 4/4，退出码 0；各锚「还原后复跑全绿」「lib/ 指纹与初始一致」；插件目录污染检查运行前后 sha256 一致 |
| `node test/test-mutation.mjs --only=M131,M132,M135,M136` | M131、M132、M135、M136 | 抓取率 4/4，退出码 0；同款还原/污染证据齐备 |

两分区锚集合互不重叠、各进程独立 temp 副本与独立 HOME，属 docs/MUTATION-PARALLEL.md 允许的
并行跑法（只读原目录、窗口内无人写 lib/ 与 test/）。单锚耗时约 101.8-119.2 秒（变异初跑 +
还原复跑各一遍 27 套件）。

补充定向复验（M130/M133/M134/M137）：复制插件只读资产到 mkdtemp 副本，施加变异后只跑受影响
套件，逐条核对失败行与结果计数，写回原文后比对一致（`还原一致=true`）；不作为 --only 证据的
替代，仅补强这 4 条未进 --only 抽验的锚。

### 2.4 现状核验（验收②）

| 命令 | 结果 |
| --- | --- |
| `node test/test-integration.mjs` | 477 通过，0 失败（基线 464 → B1 新增 §26.27 五条 → 469 → B2 新增 §26.28 八条 → 477，与 B1/B2 报告增量一致） |
| `node test/test-client.mjs` | 1536 通过，0 失败（W8 报告 1528 → 1536） |
| `node test/test-badge-client.mjs` | 513 通过，0 失败（W8 报告 507 → 513） |

以上为收口前现状核验，三套件全绿说明 B1/B2/W8 已落地的断言当前有效；本工位不新增套件断言。

## 三、文件

只读清单（未修改）：

- reports/fix-b1-agents.md（§2.4 锚候选与实测红点）
- reports/fix-b2-watchdog.md（第五节 B2-A/B2-B/B2-C/B2-D 候选）
- reports/fix-b8-panel2.md（第六节锚候选 1-5、取舍建议）
- lib/tools.mjs、lib/stuck.mjs、lib/notice.mjs、client.js（锚 find 串与代码行核对）
- test/test-client.mjs、test/test-badge-client.mjs、test/test-integration.mjs（断言标题与红点语义核对）
- docs/MUTATION-PARALLEL.md（并行跑法前提）

写入清单：

- test/test-mutation.mjs：
  - 重写 M44（find/replace/标题/invariant/expect 换为「恢复渲染应红」反向守卫锚，编号保留）；
  - 重写 M125（find 换为 W8 后新代码行，replace 保留高度回退旧值，编号保留）；
  - 新增 M128-M137 共 10 锚（B1 三锚、B2 四锚、W8 三锚）；
  - 各锚注释同步本次实测红点计数与验证方式说明（只改注释与锚定义，未动脚本逻辑/SUITES）。
- reports/fix-b5-collect.md（本文件）。

## 四、决策

1. **编号续编规则**：新增锚从 M128 起连续续编（M128-M137）；M44/M125 为原槽位重写，
   不新增编号、不占新号，最终锚数 127 + 10 = 137。M44 保留原编号的理由是语义延续
   ——两者都是「档位呈现守卫」，只是 W8 删档后守卫方向由「删显示应红」翻转为「恢复渲染应红」；
   M125 保留原编号的理由是同一封顶规则槽位（W4 面板 → W8 高度收紧），只是 find 串随代码更新。
2. **M44 重写决策**：原 find 串（spawnRouteText 整块）随 W8 删档消失，入组前实测命中 0 次。
   按 reports/fix-b8-panel2.md 锚候选 2 重写：find 换为 `children.push(h('div', { className: 'tp-agent-content', ...`，
   replace 在其前插入一行 route span（含 `tp-agent-route` 类与「模型档 x」文本）。变异不碰渲染流程
   其它判定、不挂 `data-agent-route` 属性，语法合法；实测 test-client 7p 节 6 条红（7p-2 因不挂
   属性仍绿、7p-7/7p-8 仍绿），test-badge-client [9] 合并包护栏 1 条红。原「备选回执锚」备注随旧
   锚块移除，改记入第五节未解决问题 4。
3. **M125 重写决策**：原 find 含旧 max-height 值（420px/100vh-96px），W8 改值后命中 0 次。
   按锚候选 3 只换 find 串为当前新代码行（整行含 scrollbar-width/scrollbar-color，比报告里的
   前缀更长、避免与其它规则误配），replace 语义保留「回退 420/100vh-96px」；变异只改高度值、
   不动 id 选择器与滚动条属性。实测 test-client [5b] 高度断言 1 红、test-badge-client [9] 封顶
   断言 1 红，宽度 420 与滚动条断言仍绿。id 选择器特异性仍由该行所在 `#tp-menu-body` 规则与
   [5b] 两条正则断言守护（原 M125「降为类选择器」的变异方向本批不再由该锚覆盖，已在锚注释说明）。
4. **W8 ②/③ 重复取舍**：W8 锚候选 2 与 M44 重写后完全同款语义（同一 find、同一 replace、
   同一红点集合），锚候选 3 与 M125 重写后同款（同一行、同一红点）。若按 W8 报告再各入一条，
   锚数会虚增 2 条且全量闸每轮多付约 4 分钟、红点与既有锚完全重叠，故 **W8 ② 归 M44、
   W8 ③ 归 M125，不单独入组**；W8 五锚实际新增 3 条（①④⑤ = M135/M136/M137）。
5. **B2-D 纳入**：B2 报告标注为可选第 4 锚。其 find 串恰 1 次命中、变异（取消 30 分钟节流）
   独立红点 §26.28d 一条、与 B2 其它三锚红点不重叠，成本 1 锚，故一并入组。
6. **验证策略**：按任务书最低要求（重写锚 + 每来源前 2 条共 8 条走 --only）执行两分区并行
   --only，并对其余 4 条新增锚补做定向复验；全部 12 条锚的 find 唯一性与代码行属性由
   --check-anchors + 逐条脚本复核覆盖。未采用「只信报告红点」的写法，所有 expect 均按本次实测计数回填。
7. **写域纪律**：只改 test/test-mutation.mjs 与 reports/fix-b5-collect.md；定点红验全部发生在
   mkdtemp 副本或脚本自建 temp 目录，原插件目录零写入（污染检查通过）；lib/、client.js、AGENTS.md、
   update.md、TODO.md、其它 test/ 均未触碰。

## 五、未解决问题

1. **全量变异闸未跑**：137 锚全量约 40+ 分钟（按 AGENTS.md 长任务纪律，不属本工位 20 分钟粒度），
   本工位只做到 --check-anchors 全量与 8 条 --only 抽验 + 4 条定向复验。建议 lead 在清洁窗口内
   派整跑工位按锚号分区跑 137 锚全量闸。
2. **锚数口径同步（写域外）**：AGENTS.md §二/§九仍写「当前 113 锚」，update.md/TODO.md 的锚数
   记录亦为旧值，与实测 137 不符；B1/B2/W8 报告中的「127/127」是各自批次当时的快照，保持历史
   口径不改。需 lead 在收尾批次统一同步（本工位写域外，未改）。
3. **并行分区注释未更新**：test/test-mutation.mjs 头部「并行跑法」的 127 锚四路分区是历史实测
   记录（p1=M1-M32 / p2=M33-M64 / p3=M65-M96 / p4=M97-M127），本次未改写；下轮 137 锚全量闸
   若按四路分区需重新划界（如 p4 扩到 M137），不影响本批锚表与 --check-anchors。
4. **原 M44 备选回执锚仍未单列**：旧 M44 注释中的备选回执锚（lib/dispatch-gate.mjs 两行：
   `const routeLine = spawnRouteReceiptLine(spawnRoute)` 与 `if (routeLine !== '') text += routeLine + '\n'`，
   对应 test-integration §26.18f）本轮随重写移出锚注释。若终审要覆盖「回执装配点」，可另立
   M138 与 M44 分工（届时应重新核对 find 串命中与 §26.18a-d 仍绿的分离性）。
5. **B2 报告红点预期偏窄（历史报告口径，非锚缺陷）**：B2-A 报告写「§26.28a/c/d/f 应红」，
   B2-C 报告写「§26.28a 应红」；实测两者均为 §26.28a-f 六条全红（B2-A 禁用检测段后整条注入链路
   事实缺失，B2-C 删消费段后所有注入断言失据）。锚的 expect 已按实测写宽，B2 原报告未回改
   （非本工位写域），建议 lead 汇总时以实测为准。
