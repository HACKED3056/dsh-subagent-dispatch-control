# 终审报告：F 独立终审（A 类修复批次）

- 任务：task-73「F 独立终审（A 批）」；工位：f-review-a（全新独立 agent，未复用任何工位）。
- 写域：仅 `reports/final-review-a.md`；其余全部只读（允许跑测试命令，未修改任何文件）。
- 复核方式：全部数字以本工位亲自实跑 / 实读为准，不采信任何工位口头或报告自述。
- 复核时间：2026-12-08 21:05 起，约 20 分钟内完成（3 块验收未拆分，未超预算）。

## 一、结论

**GO。**

判据（五条全过即 GO，任一不过即 NO-GO）：
1. 复跑抽查全绿：test.mjs 1752/0、test-client 1528/0、6 个 gap 套件独立运行 64/71/125/44/52/181 共 537 check 0 失败；
2. 锚唯一性自验通过：`--check-anchors` 127/127（本工位实跑，非引用 V 报告）;
3. 新锚定点红验：抽 M121（W3 B1）+ M125（W4 封顶）实跑，抓取率 2/2、退出码 0、还原复跑一次全绿无重试；
4. 修法证据独立复核 15 处（超出 ≥10 要求）全部与源码 / 测试事实一致，零处不符；
5. 写域越界复核：W1-W7、R、V、D 十路文件清单与任务板声明写域逐一对上，两处扩写均有 lead 授权记录，零处未授权越界。

A 批七路修复（W1-W7）+ 全量回归（R）+ 127 锚并发变异闸（V）+ 文档同步（D）的产物经独立复核成立，可进入 lead 收尾（提交 / update.md 登记 / 部署裁决）。

## 二、证据

### 2.1 修法证据独立复核（15 处，全部亲自实读源码与测试）

| # | 修法 | 实读证据 | 判定 |
| --- | --- | --- | --- |
| 1 | W1 NOOP_LEDGER 落地 | lib/gate-state.mjs:20-25 定义（getEpochDiskState→null、append→false、diskWarnOf→undefined），:40 `const ledger = deps.ledger ?? NOOP_LEDGER` | 成立 |
| 2 | W1 与生产路径恒注入不冲突 | lib/gate.mjs:293 `const ledger = facts.ledger`，:311-315 createGateState({ clock, currentGen, ledger }) 恒传真实台账；默认兜底仅服务直接构造工厂的测试/探针（G-06 六条实测佐证） | 成立 |
| 3 | W2 tier-config 先删再设 | lib/tier-config.mjs:124-125 `tierConfigs.delete(sessionKey); tierConfigs.set(sessionKey, config)`，:46 MAX=512，:67-71 容量淘汰最久未写入键 | 成立 |
| 4 | W2 tier-state 先删再设 | lib/tier-state.mjs:87-88 同款写法，:28 MAX=512，:46-49 淘汰 | 成立 |
| 5 | W3 B1 disposer | lib/notice.mjs:2210 `const off = ctx.on('tools/result', ...)`，:2225-2228 返回幂等 disposer（off 非函数安全 no-op、摘除异常不冒泡）；git diff 实读确认由裸 ctx.on 改造 | 成立 |
| 6 | W3 B6 白名单 | git diff lib/notice.mjs：SPAWN_ROUTE_SOURCES 三值 → 四值（+confirmed-tier），JSDoc 同步说明归并语义与展示层文案不变 | 成立 |
| 7 | W3 B2 tier 校验 | git diff lib/badge-sync.mjs：`if (!TIER_FIELD_PREFIXES.includes(tier)) return { ok:false, reason:'bad-tier' }`，先校验后写 | 成立 |
| 8 | W3 B3 脏 entry | git diff lib/badge-sync.mjs：数组/null/原始值 entry → undefined（与 readBadgeSession 脏条目判据一致）；条目缺失仍返回 {} | 成立 |
| 9 | W3 期望同步 | test/test-gap-notice.mjs:345 N03-8（B6）、:851 N09-2（B2）、:888 N09-4（B3）新语义断言在位，52/0 全绿 | 成立 |
| 10 | W4 封顶规则 | client.js:3989 `#tp-menu-body{max-width:min(420px,calc(100vw - 24px));max-height:min(420px,calc(100vh - 96px))}`，id 特异性 1,0,0 压皮肤类规则（:3983-3988 注释含活体实测依据） | 成立 |
| 11 | W4 换行 | client.js:4028 `.tp-text{...overflow-wrap:anywhere;white-space:normal}`，不再 nowrap/ellipsis | 成立 |
| 12 | W5 登记一致性 | package.json test:all 追加 harness+6 gap（20→28）；scripts/test-counts.mjs SUITES 同款追加（21→28）；两集合一致、gap-client 9 条期望改动后 181/0（实跑） | 成立 |
| 13 | W6 resume 校验不放宽 | test/test-mutation.mjs:2063-2085 readResultsFile（撕裂尾行容忍、中间坏行拒绝）、:2113-2136 validateResumeRecords（未知锚号 / 缺 hash / 锚语义漂移 / SUITES 指纹不符四类均拒绝）、:2266-2275 解析失败与校验失败均 rc=2；SUITES 加 6 gap（27，不含 harness，符合 task-69 裁决③） | 成立 |
| 14 | W7 接线且 effect 计数不变 | git diff lib/index.js：接住 resultDiagnosticsDisposer 并入既有 ctx.effect 闭包（一个 effect 包两个 disposer，不新增 effect 调用），effect 登记失败分支立刻回收两个监听器；test-gap-notice :467 N04-6 断言在位且 52/0 | 成立 |
| 15 | D 仅注释行改动 | git diff lib/notice.mjs 逐块核对：D 的授权改动为 JSDoc（B1 说明段 13 行 + @param/@returns 注释行）与 JSDoc 类型标注同步；代码行改动（SPAWN_ROUTE_SOURCES / off / return disposer）属 W3/W7 本体，非 D 越界 | 成立 |

### 2.2 复跑抽查（本工位亲自实跑）

| 命令 | 结果 |
| --- | --- |
| `node test/test.mjs` | 1752 通过, 0 失败，rc0 |
| `node test/test-client.mjs` | 1528 通过, 0 失败（与 R 的 W4 +5 上升一致） |
| `node test/test-gap-gates.mjs` | 64 通过, 0 失败（G-06 六条缺 ledger 用例在输出中可见） |
| `node test/test-gap-notice.mjs` | 52 通过, 0 失败 |
| `node test/test-gap-client.mjs` | 181 通过, 0 失败 |
| `node test/test-gap-tier.mjs` | 71 条断言, 0 失败 |
| `node test/test-gap-workflow.mjs` | 125 通过, 0 失败 |
| `node test/test-gap-runtime.mjs` | 44 通过, 0 失败 |
| `node test/test-mutation.mjs --check-anchors` | 锚点校验 127/127 通过 |
| `node test/test-mutation.mjs --only=M121,M125` | 抓取率 2/2，rc0，还原复跑一次全绿、无重试留痕 |

6 个 gap 套件 check 合计 537（64/71/125/44/52/181）、静态 `grep -c 'assert.'` 合计 274（0/1/0/99/173/1），与 reports/regression.md 双口径表逐位一致，双口径未相加。

### 2.3 新锚 find 串命中代码行抽查（8 个，超出 ≥4 要求）

对照 test/test-mutation.mjs 锚表（:1700-1806）与源码实读，M118（gate-state.mjs:40）、M119（tier-config.mjs:124-125）、M120（tier-state.mjs:87-88）、M121（notice.mjs disposer 内 `typeof off !== 'function'`）、M122（notice.mjs SPAWN_ROUTE_SOURCES 四值行）、M125（client.js:3989 封顶规则）、M126（client.js:4028 换行规则）、M127（lib/index.js `resultDiagnosticsDisposer()` 调用行）的 find 串全部命中真实代码行，非注释（M79 假锚教训逐条核对通过）。其余 M123/M124/M125 徽标侧以 V 全量 127/127 聚合证据与 --check-anchors 为准。

### 2.4 写域越界复核（报告文件清单 vs 任务板声明写域）

| 工位 | 任务板写域 | 实际改动（git status / diff） | 判定 |
| --- | --- | --- | --- |
| W1 | gate-state.mjs、test-gap-gates.mjs、报告 | 一致 | 无越界 |
| W2 | tier-config/tier-state.mjs、test-gap-tier.mjs、报告 | 一致 | 无越界 |
| W3 | notice.mjs、badge-sync.mjs、test-gap-notice.mjs、G5.md、报告 | 一致（notice.mjs 代码行改动属 W3 授权范围） | 无越界 |
| W4 | client.js、test-client.mjs、test-badge-client.mjs、报告 | 一致（test-client 1528、badge-client 507 与 R 对账一致） | 无越界 |
| W5 | package.json、test-counts.mjs、TEST-PLAN.md、报告、gap-client.mjs（lead 2026-12-08 裁决授权扩写 9 条期望） | 一致，授权有据（task-69 revision 4 追加段） | 无越界 |
| W6 | test-mutation.mjs、报告 | 一致（未触 lib/、client.js、package.json） | 无越界 |
| W7 | index.js、test-gap-notice.mjs、报告 | 一致 | 无越界 |
| R | coverage/regression.md、reports/regression.md | 一致 | 无越界 |
| V | test-mutation.mjs、reports/mutation-gate.md | 一致（锚表 M118-M127 十锚入组） | 无越界 |
| D | TEST-PLAN.md、coverage/*.md、notice.mjs（仅 JSDoc）、报告 | 一致（notice.mjs 新增块逐行为注释/类型标注） | 无越界 |

本工位全程写入仅本报告；未修改 lib/、client.js、test/、update.md、TODO.md。

## 三、文件

### 只读清单（读取 / 执行，未修改）

- 源码：lib/gate-state.mjs、lib/gate.mjs、lib/tier-config.mjs、lib/tier-state.mjs、lib/notice.mjs、lib/badge-sync.mjs、lib/index.js、client.js。
- 测试：test/test.mjs、test-client.mjs、test-gap-{gates,tier,workflow,runtime,notice,client}.mjs、test-gap-notice.mjs 断言行、test/test-mutation.mjs（锚表与 resume 校验段）。
- 登记：package.json、scripts/test-counts.mjs（git diff 核对）。
- 报告与任务板：reports/fix-a-{o-g1-01,tier-lru,notice-badge,panel,registry,gate-resume,b1-wiring,doc-sync}.md、regression.md、mutation-gate.md；team_task_list task-64 至 task-75 写域声明。
- 执行的测试命令见 2.2 / 2.3（只执行，未写入任何仓库文件）。

### 写入清单

- reports/final-review-a.md（本报告，唯一写入）。

## 四、决策

1. **GO 判据自定并先行声明**：五条判据（复跑全绿 / 锚 127 自验 / 新锚定点红验 / ≥10 处证据复核 / 写域零越界）在复核前确定，复核后逐条对号，避免先有结论再找证据。
2. **锚复核口径**：本工位实测覆盖「锚唯一性全量（127/127）+ find 串代码行抽查 8 个 + 定点红验 2 个」；其余锚的「修坏必红」以 V 的全量聚合证据（127/127 被抓、还原全绿、污染通过）为准，不重复整跑 52 分钟全量闸（整跑属 V 已完成的整跑例外，终审不重复付费）。
3. **notice.mjs diff 的归属判定**：diff 含代码行不直接判 D 越界——逐块区分后，代码行（B1/B6 本体）属 W3 授权写域，D 的新增内容确为纯 JSDoc，与其任务板「仅 JSDoc 注释」约束一致。
4. **双口径独立复算**：6 个 gap 套件 check 与静态两口径均由本工位亲自重跑 / 重新计数，确认 R 的 537/274 对照表无手误，且两口径未被相加（616 勘误成立）。

## 五、未解决问题

1. **update.md / TODO.md 尚无 A 批条目（lead 收尾职责，非缺陷）**：R-A13 与 D 报告 §五.1 均已指出；本批数字（check 6136 / 静态 1756、gap 537/274、锚 117→127）可供 lead 按变更日志纪律登记。不阻塞 GO。
2. **观察项（P3，无行动要求）**：lib/notice.mjs:1110 附近孤儿检测三张表的容量淘汰仍为 FIFO（W4-25 历史决策，注释自带「为什么不用 LRU」论证，语义自洽）；与 W2 本批统一的 LRU 方向并存。属口径演进观察，不构成本批不一致，是否统一由 lead 裁决。
3. **旧文档差异（R-A7~A10）已在 D 批按「新章覆盖 + 历史快照保留」处理**：I4/I5/I3 历史数字未回改、TEST-PLAN 第十一章登记实测值；此处置方式本身是 D 的授权决策，无遗留行动项，列此仅存档。
