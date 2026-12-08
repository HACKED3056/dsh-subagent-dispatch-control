# 工位 I5 报告：通知徽标族测试覆盖盘点（TEST-DOC 阶段 1）

- 任务：task-48（TEST-DOC 批次工位 I5，通知徽标族盘点）；日期 2026-12-08；仓库 `D:/桌面/github上传/dsh-subagent-dispatch-control`。
- 交付：`test/coverage/I5.md`（覆盖映射 + 缺口清单与新用例提案）、本报告。
- 纪律：只读盘点，未改 `lib/` 与既有 `test/`；未运行套件；疑似 bug 只记录不修。

## 一、结论

1. 6 模块覆盖映射已按「模块→套件→节(§)→用例→断言数（证据到 §/行号）」完成，`test.mjs` 四分片本族段归属已逐节核对；`locale/*.json` 按要求注明为数据文件（经徽标客户端套件间接覆盖，不单独盘点）。
2. 覆盖状态：badge-policy **充分**（86 用例/160 断言）；badge-sync **充分偏边界**（65/65，1 锚）；messages **基本充分**（渲染主路径与 37 条事实码全覆盖，2 锚）；report **基本充分**（两个组装点 + 附录分支，0 锚）；stuck **基本充分**（159 条断言，0 锚）；notice **部分覆盖**（137 用例/约 278 断言，7 锚，但存在成块零覆盖功能路径）。
3. **存在缺口，共 14 项**：P0 级整块零覆盖 4 项——结束未记账提醒（I5-N01）、老化提醒的子代理会话抑制（I5-N02）、派发实际路由 facts 生产端（I5-N03）、`installResultDiagnostics`（I5-N04）；P1 级边界/降级 6 项（N05–N10）；P2 级质量网 4 项（N11–N14）。每项均给源码证据、提案用例 ID 与验证方法（见 `test/coverage/I5.md` 第二节）。
4. 主套件清单需修正：`test/test-agent-error.mjs` 对本族 6 模块**零覆盖**（45 条断言全部在 gate 的 agent/error 台账与 client errorAt 展示，全文无本族符号）；而任务书未列出的 `test-integration.mjs`、`test-functional.mjs`、`test-tier-ledger.mjs`、`test-concurrency-count.mjs` 实为 notice/messages/report 的主要覆盖来源，已单列「补充套件」并给证据。
5. 变异网偏薄：本族 6 模块仅 10/114 锚（notice 7、messages 2、badge-sync 1；report/stuck/badge-policy 各 0），与断言体量不匹配；只登记提案，本阶段不改 `test-mutation.mjs`。
6. 疑似风险 5 条已登记（B1–B5，如 `installResultDiagnostics` 监听未纳入统一卸载登记、`syncTierBinding` 不校验 tier）——按纪律只记录不修。

## 二、证据

1. **实读基线**（`ops_inspect_local_file`，各文件 revision 见工具回执）：`lib/notice.mjs` 2200 行、`lib/messages.mjs` 538 行、`lib/report.mjs` 290 行、`lib/stuck.mjs` 567 行、`lib/badge-policy.mjs` 502 行、`lib/badge-sync.mjs` 385 行。
2. **套件计数**（静态脚本按节统计 `check(`/`ok(`/`assert.*`/`t.*`）：
   - `test-notice-cap.mjs` 19 用例/45 断言（A–C 段 15/38 为本模块行为，D 段 4/7 为结构护栏）；
   - `test-badge-integration.mjs` §0–§9 合计 86 用例/160 断言（L146–L853）；
   - `test-badge-sync.mjs` §1–§7 合计 65 用例/65 断言（L73–L356）；
   - `test-main-2.mjs` §[43] 132 用例（L1937–L2696），§[41]/§[41b] 中 notice 相关 17 条（L1614–L1711）；
   - `test-main-4.mjs` §[63] 中 stuck 相关 27 条（A-27 L592–L652、A-29 L661–L684、加载 L432）；
   - `test-integration.mjs` 按 `check('§N.M` 归组：§26.15 7/21、§26.16 11/68、§26.19 5/22、§26.1–26.11 11/20、§26.12–26.14 6/15、§18 3/4、§19.7–19.8 3/7、§24.26 1/3、§26.20a2 1/4。
3. **零覆盖证据**（`ops_grep` 全 `test/` 检索）：
   - `installResultDiagnostics`、`spawnRoutesOf`、`resetSpawnRouteFacts`、`recordSpawnRouteFact(` → 0 命中；
   - `endChecks|未记账|结束未记账` → 只命中 `test-integration.mjs:4742` 的注释；测试中 `subagent/end` 载荷均无 `name`（如 L4569/4586/4633），`noteUnaccountedTasks` 永远早退；
   - `childSession|子代理会话` → 0 命中（老化抑制无测试）；
   - `lib/` 内 `locale` → 0 命中；`locale/zh.json` 832 B、`locale/en.json` 937 B，消费方为 `client.js` L3538/L3689，间接覆盖在 `test-client.mjs` L72/L452–L454、`test-badge-client.mjs` L732/L743。
4. **变异锚**（解析 `test/test-mutation.mjs`，共 114 个锚对象）：notice 7（M22/M23/M26/M39/M40/M42/M51）、messages 2（M3/M38）、badge-sync 1（M33）、report 0、stuck 0、badge-policy 0；各锚 `expect` 指向的具体断言已写进 `test/coverage/I5.md` §1.5。
5. **分片归属证据**：`test.mjs` L10–L25 为聚合器、0 断言；main-1 路由提示段 L123–L584（31 条）、渲染段 L585–L2450（194 条）；main-2 §[41]/[41b] L1614–L1724（17 条）、§[43] L1937–L2696（132 条）；main-3 §[48]/[49]/[52]/[53] L37–L706（72 条）、[60] L2095（1 条边缘）；main-4 §[63] L592–L684（27 条）、A-17 L697–L709（2 条）。badge 两模块在四分片零直接覆盖（仅 `subagent-route-badge` settings 替身数据与文案词），覆盖全在独立套件。
6. **边界扫描**：对 6 模块 `^(export )?(async )?function` 与常量做导出清单，逐一比对测试引用面；未直测导出为 `concurrencyModeLabel`、`modeLine`、`noteOf`（直接形态）、notice 的 `DEFAULT_UNCLAIMED_WARN_SECONDS` / `DEFAULT_RE_REMIND_SECONDS` / `DEFAULT_RE_REMIND_MAX` / `TEAM_PREFLIGHT_SPAWN_ROUTES_KEY`。

## 三、文件

只读清单（实读或 grep）：
- `lib/notice.mjs`、`lib/messages.mjs`、`lib/report.mjs`、`lib/stuck.mjs`、`lib/badge-policy.mjs`、`lib/badge-sync.mjs`、`lib/index.js`；
- `test/test-notice-cap.mjs`、`test/test-agent-error.mjs`、`test/test-badge-integration.mjs`、`test/test-badge-sync.mjs`、`test/test.mjs`、`test/test-main-1.mjs`、`test/test-main-2.mjs`、`test/test-main-3.mjs`、`test/test-main-4.mjs`、`test/test-integration.mjs`、`test/test-functional.mjs`、`test/test-tier-ledger.mjs`、`test/test-tier-command.mjs`、`test/test-tier-card.mjs`、`test/test-concurrency-count.mjs`、`test/test-mutation.mjs`、`test/test-client.mjs`、`test/test-badge-client.mjs`、`test/support.mjs`、`test/test-harness.mjs`；
- `client.js`（消费侧旁证）、`locale/zh.json`、`locale/en.json`、`package.json` 相关行、`lib/index.js`。

写入清单（仅本工位写域）：
- `test/coverage/I5.md`（覆盖映射 + 缺口清单与新用例提案）；
- `reports/inventory-i5.md`（本报告）。

## 四、决策

1. **补充套件单列而不混入主表**：任务书主套件清单遗漏了 notice/messages/report 的主要覆盖来源；为不歪曲事实，主表保留任务书套件，另设「补充套件」列并在 §1.6 说明覆盖主体迁移，未把未列套件当作主套件。
2. **计数口径先行声明**（`test/coverage/I5.md` §0）：分片节给「该节 check 总数」并单列「本族证据行号」，不对「节内多少条属于本族」做主观估算，避免不可复核的数字。
3. **分片归属按直接调用证据**：只按节内实际调用/依赖本族符号的行号归属，不按 import 清单、注释或文本提及（如 main-4 [66] 的「徽标」是文案词，不算覆盖）。
4. **`test-agent-error` 判 0 覆盖**：以「全文无本族符号 + 45 条断言目标文件」为证据，如实报告与主套件清单的偏差，不为了对齐清单而虚构覆盖。
5. **locale 不单独盘点**：`lib/` 零引用 + 消费方为客户端，按任务书口径注明「经徽标/客户端套件间接覆盖」。
6. **疑似 bug 只记录**（B1–B5）：不修改 `lib/`，不把推断写成定论（B1 的泄漏风险取决于 Cordis 生命周期，已标注）。
7. **未运行套件**：本阶段只盘点、且任务预计 15–20 分钟；运行 `test-integration`/`test-functional` 等会显著超预算且与「只盘点」验收不符，故采用静态计数并在局限中声明。

## 五、未解决问题

1. **运行期对账**：静态计数与套件运行期 `pass` 数可能存在 1–2 条口径差；若 lead 要求「运行证据」而非静态盘点，需另派工位跑相关套件（预计 test-notice-cap/test-badge-sync 秒级，test-functional/test-integration 分钟级）。
2. **`test-integration.mjs` §4 环境依赖**：该节读取外部 `01-route-badge/index.js`（`BADGE_DIR` 解析 + 机器回退路径，L169–L171），本工位未验证该目录在当前机器是否存在、该节是否实际执行；若不存，§4 属跳过节，盘点中已按「旁证」处理（见 §2.4 B4）。
3. **缺口提案的排期**：I5-N01–N14 是否进入 TEST-DOC 后续阶段、新用例归属哪个套件（建议 N01/N02/N03 并入新的 notice 单测套件或 test-integration §26.26+，N11 并入 test.mjs 渲染段）、变异锚编号如何分配，待 lead 决定。
4. **疑似缺陷仲裁**：B2（`syncTierBinding` 不校验 tier）与 B3（数组 entry 返回 {}）是否构成缺陷、是否需要修，按纪律交 lead/用户裁决；本工位只留证据（`lib/badge-sync.mjs` L333–L339、L370–L381）。
5. **行号漂移**：`lib/notice.mjs` 2200 行，后续改动会让本盘点行号漂移；建议以函数名/节名为主键检索（I5.md 已同时给出两者）。
