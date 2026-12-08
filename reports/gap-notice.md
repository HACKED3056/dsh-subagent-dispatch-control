# 工位 I5 报告：G5 通知徽标族缺口用例实现与自验（G5a + G5b）

- 任务：G5a = task-54（P0 四项），G5b = task-63（P1 六项 + P2-N11）；TEST-DOC 阶段 2；日期 2026-12-08；仓库 `D:/桌面/github上传/dsh-subagent-dispatch-control`。
- 交付：`test/test-gap-notice.mjs`（新套件，A–K 段）、`test/coverage/G5.md`（登记 + 归属纠偏 + 运行期对账 + 锚候选/风险 + 全 pass 汇总）、本报告。
- 纪律：不改 `lib/` 与既有 `test/`；疑似 bug 只记录不修；中文无 emoji 不加感叹号。

## 一、结论

1. I5 盘点的 14 项缺口中 **11 项可实现的 P0/P1/P2 行为缺口全部落成用例**：G5a 完成 N01–N04（P0 整块零覆盖四项），G5b 完成 N05–N10（P1 边界六项）与 N11（P2 质量网）；N12/N13/N14（变异锚候选）只登记不落地。
2. 新套件 `test/test-gap-notice.mjs` 当前 **47 用例 / 144 断言，47 通过 0 失败**（exit 0，运行约 5–6 秒）：G5a 段 A–D 为 17 用例/49 断言，G5b 段 E–K 追加 30 用例/95 断言；断言只增不减（G5a 的 17 用例全部保留并持续通过）。
3. 本域既有套件两个 pass 实跑零回归（且未修改任何既有文件）：`test-integration` 464 通过/0 失败、`test.mjs` 1752 通过/0 失败、`test-notice-cap` 19 条断言 0 失败、`test-badge-integration` 86 项 0 失败、`test-badge-sync` 65 通过 0 失败；全部 exit 0。
4. I5 声明的「静态盘点未跑套件、运行期对账未完成」未解决问题已关闭：运行期数字与 lead 基线逐项一致（464/1752/19/86/65），静态计数与运行期口径差为 0。
5. 归属纠偏已落档并沿用：`test-agent-error` 从本族主套件移除（0 覆盖）、纳入 `test-integration`（notice 49 用例/167 断言）、`test-functional`、`test-tier-ledger`、`test-concurrency-count` 为实际覆盖来源。
6. 风险 B1–B6 只记录不修；其中 B2/B3 的现状被 G5b 用例钉住（修实现时会红，属预期），B5 由 N11 直接断言覆盖，B1/B6 仍待裁决；变异锚候选 C1–C7 只登记，本批 V 仅入组 M114–M117，通知族锚候选留待另批。
7. 两个 pass 均在估算 ≤20 分钟内完成（G5a 后 lead 硬拆两 task；G5b 按 3 块验收执行），写域仅 3 个文件，未越界。

## 二、证据

1. **新套件分布**（静态计数与运行自报一致，`test/test-gap-notice.mjs`）：
   - G5a（A–D，17 用例/49 断言）：N01 结束未记账 5/11（L140–L211）、N02 子代理会话抑制 2/5（L212–L250）、N03 派发路由 facts 7/28（L251–L339）、N04 installResultDiagnostics 3/5（L340–L409）；
   - G5b（E–K，30 用例/95 断言）：N05 aging 边界 7/19（L410–L483）、N06 facts 视图 4/14（L484–L555）、N07 持久化边界 5/10（L556–L628）、N08 stuck 防御 4/10（L629–L722）、N09 badge-sync 边界 4/14（L723–L787）、N10 badge-policy 可选注入 2/5（L788–L832）、N11 messages 未直测导出 4/23（L833–L884）。
2. **运行命令与结果**（G5b 末尾实跑；G5a 已实跑一次，两次一致，全部 exit 0）：
   - `node test/test-gap-notice.mjs` → `=== 结果: 47 通过, 0 失败 ===`（静态断言 144）
   - `node test/test-notice-cap.mjs` → `notice-cap 测试通过：19 条断言，0 失败`
   - `node test/test-badge-sync.mjs` → `=== 结果: 65 通过, 0 失败 ===`
   - `node test/test-badge-integration.mjs` → `通过 86 项，失败 0 项`
   - `node test/test-integration.mjs` → `=== 结果: 464 通过, 0 失败 ===`
   - `node test/test.mjs` → `=== 结果: 1752 通过, 0 失败 ===`
3. **实现期语义确认**（非缺陷，已写进 G5.md §五备忘）：
   - N01 的 `endChecks` 同签名去重只在排队期生效；队列被 post-execute 消费后同一 agent 再次 end 会重新排队——首版用例按「消费后不再提醒」写、实跑转红后按真实语义改为「消费前排队去重」，属用例设计纠错；
   - N02 受 `AGING_SCAN_MIN_MS=2000` 节流约束，用例用两次约 2.1 秒等待分别触达「child 抑制」与「lead 送达」；
   - N07-5 用「DSH_TP_HOME 指向普通文件」制造落盘失败验证 `persistUnclaimedFacts` 静默，测后恢复 env 并清理；用例数据全部落在 mkdtemp 目录，未写真实 `~/.dsh`。
4. **风险证据**：B6 = `lib/notice.mjs` L415 `SPAWN_ROUTE_SOURCES` 仅 explicit/auto-injected/inherited，而 `lib/route.mjs` L179/L266 的 source 枚举含 `confirmed-tier`；`lib/dispatch-gate.mjs` L169–L172 已把注入类归并为 `auto-injected`，故当前无现症，只登记。B1 = `lib/notice.mjs` L2185 裸 `ctx.on('tools/result')` 无 disposer（`lib/index.js` L189 接线）。
5. **零回归证据**：`git status` 无已跟踪文件改动；既有套件两个 pass 复跑数字逐项一致；新套件不 import 既有套件夹具（自建最小 ctx），与既有套件解耦。

## 三、文件

只读清单（实读）：
- `lib/notice.mjs`（L165–L240、L408–L500、L608–L850、L859–L948、L1541–L1570、L1644–L1748、L2129–L2200）、`lib/inject.mjs`（L93、L317–L362）、`lib/services.mjs`（L35–L88）、`lib/facts-store.mjs`（L137–L173）、`lib/ledger.mjs`（L14–L36）、`lib/dispatch-gate.mjs`（L140–L205、L430–L500）、`lib/route.mjs`（L179、L266）、`lib/stuck.mjs`（L100–L170、L222–L260、L269–L560）、`lib/badge-sync.mjs`（L64–L385）、`lib/badge-policy.mjs`（L98–L502）、`lib/messages.mjs`（L60–L539）；
- `test/support.mjs`、`test/test-harness.mjs`（夹具约定）、`test/test-mutation.mjs`（锚表）、`test/test-integration.mjs`（§26 行为对齐）、`test/test-badge-sync.mjs`（fake settings 形态参考）。

写入清单（本工位写域）：
- `test/test-gap-notice.mjs`（新建 + G5b 顺序追加 E–K）；
- `test/coverage/G5.md`（新建 + G5b 全 pass 汇总更新）；
- `reports/gap-notice.md`（本报告，含 G5a/G5b 两 pass 结论与总结）。

## 四、决策

1. **按 lead 硬拆两 pass 执行**：G5a 只做 P0 四项、G5b 只做 P1 六项 + N11；G5b 在 G5a 套件尾部顺序追加 E–K，保持「独立可跑、断言只增不减」，未重写 A–D。
2. **新断言零依赖、自建最小夹具**：不 import `test/support.mjs`（其 fakeCtx 面向 apply 全链路），本套件自建最小 ctx / fake settings / 假 settings，保证 `node test/test-gap-notice.mjs` 一条命令可跑、与既有套件解耦。
3. **按当前实现断言、不修实现**：B2（`syncTierBinding` 不校验 tier）与 B3（数组 entry → {}）在 N09 中按现状钉住，并在 G5.md 风险表标注「修实现时必红、需同步改用例」；B6 只记录。
4. **运行期对账作为硬证据**：两个 pass 末尾都实跑五套既有套件 + 新套件，把数字写进 G5.md §四，关闭 I5 未解决问题。
5. **归属纠偏以运行证据落档**：test-agent-error 移除、四个补充套件纳入均有 I5 静态映射 + 运行期数字双重证据。
6. **变异锚只登记**：N12/N13/N14 候选 C1–C7 写进 G5.md §六，不落地，等另批分配编号；本批 V 仅 M114–M117，与本族无关。
7. **N11 归入 G5b 而非另 task**：N11 是 messages 的导出级直测，工作量小（4 用例），与 P1 六项同文件顺序追加最经济，避免再拆一个 pass。

## 五、未解决问题

1. **锚候选 C1–C7 待另批**：通知族候选锚尚未落地编号；C6（badge-policy vendor 版本漂移分支）需先有可控 `readFile` 桩才能做可红变异，当前接口无注入点。
2. **B1/B6 待裁决**：B1（`installResultDiagnostics` 裸 `ctx.on` 无 disposer）与 B6（`confirmed-tier` 不在 source 白名单）是否修、是否补锚，交 lead/用户裁决；本批只记录。
3. **B2/B3 的「现状钉住」需同步意识**：若后续修复 `syncTierBinding` tier 校验或 `readTierBindings` 数组 entry 语义，G5b-N09-2/N09-4 会按预期转红，需在同一变更里更新用例与 G5.md 风险表。
4. **vendor 漂移分支与 fallbackSchema 不可达分支**：按源码注释属「有意不可达/防御性结构」，G5b-N10 只覆盖「无 ctx.inject」与「正常 inject」，漂移 warn 分支留作 record-only。
