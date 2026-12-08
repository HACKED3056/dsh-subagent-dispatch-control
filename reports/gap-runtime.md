# reports/gap-runtime.md — G4 运行时台账族缺口用例实现报告

> 工位：TEST-DOC 批次 / G4（续接 I4 盘点；task-53 已领取）
> 写域：`test/test-gap-runtime.mjs`、`test/coverage/G4.md`、`reports/gap-runtime.md`（本次仅写这三处）
> 时间：2026-12-08；仓库 `D:/桌面/github上传/dsh-subagent-dispatch-control`

## 一、结论

1. I4 登记的 18 条缺口，G4 落地 **17 条**、只登记 1 条（G10 容量质量网），产出独立可跑套件 `test/test-gap-runtime.mjs`：**44 条断言全绿、0 失败、退出码 0**（预计 51，差额来自 G6/G8 按清单纠偏只补残留分支、未重复次套件已有覆盖）。
2. 覆盖分布：A facts-store 10（G1-G5）、B ledger 9（G6-G9）、C run-registry 8（G11-G13）、D lifecycle 6（G16）、E projection 2（G14）、F services 4（G15）、G interrupt 5（G17-G18）。
3. 本域既有套件复跑零回归：test-integration **464/0**、test-resume **56/0**、test-late-service **12/0**（用例口径）、test-harness 退出码 0（不产断言）、test.mjs **1752/0**；全部退出码 0。
4. 清单纠偏（裁定②）：G6（ledger reset 墓碑）写侧与跨进程已由 `test/test-tier-ledger.mjs` K1a-K3 覆盖，G8（agent/error 台账链路）端到端已由 `test/test-agent-error.mjs` A1/B8-B10/C1-C5 覆盖——新套件只补两者的残留分支（读侧「墓碑之后又有新事实」、写侧 message 截断与反查表语义），未重复造链。同时纠正 test-resume 断言数为实测 56（I4 的 57 为调用点推算，作废）。
5. 只记录不修：I4 的 4 条疑似/设计注记全部继承，无新增 bug；`send_interrupt` 三通道回执属 tools.mjs（I3/G3 域）未重复覆盖，本套件只测 interrupt.mjs 标志表本域面。

## 二、证据

### 2.1 新套件实跑

```
node test/test-gap-runtime.mjs
=== 结果: 44 通过, 0 失败 ===   （退出码 0）
```

分节断言：G1 正常答复 1；G2 answerer 抛错 1；G3 三通道防线上限 3（signal 透传 / unhandledRejection 抑制 / 定时器清理）；G4 常量 1；G5 实例配置 4；G6 读侧墓碑 2；G7 foldLedgerEvent 2；G8 写侧与反查表 4；G9 二次写失败告警 1（内含 3 组断言）；G11 匿名键 2；G12 容量淘汰 2；G13 TTL 双开关 4；G14 早退 2；G15 回退链与归一化 4；G16 生命周期边界 6；G17 诊断与容量 2；G18 防御分支 3。

关键断言证据：
- G3 超时后 reject：`process.on('unhandledRejection')` 捕获 0 条 → 证明 facts-store.mjs:117 的 `pending.catch(() => {})` 生效。
- G6 读侧墓碑：手工写 `confirm → reset → decision` 三行后 `readConfirmationEpochFromDisk` 返回 `{epochTime:2000, seq:1}`；只有 `confirm → reset` 时返回 `undefined`。
- G9 写失败：把 `sessionDirOf(key)` 目录替换为同名文件，两次 mkdir 失败 → warn 标签恰 1 条 `disk-write-failed:`，快照仍能从内存层读到 `child-g9`（磁盘失败不影响判定）。
- G16 maxDepth：第 9 层放唯一 64 字节文件并把全树 mtime 设 40 天前 → 待删项 `kind:'empty'`、`totalBytes:0`（证明深度上限 8 生效）。
- G16 runOnce 失败告警：`withinRoot:()=>false` 注入 + 真定时器 60ms 等待 → `lifecycle sweep partial failure` 恰 1 条，目录未被删。
- G18 敌对 getter：`{ get session() { throw } }` 下 `checkInterrupt` 返回 `{kind:'none'}` 不抛；`{sessionId}` 兜底按执行代 2 命中 `kind:'hit'`。

### 2.2 既有套件复跑（零回归）

| 套件 | 结果 | 耗时 |
| --- | --- | --- |
| test/test-integration.mjs | 464 通过 / 0 失败，exit 0 | 1.3s |
| test/test-resume.mjs | 56 通过 / 0 失败，exit 0 | 0.2s |
| test/test-late-service.mjs | 12 通过 / 0 失败，exit 0 | 0.5s |
| test/test-harness.mjs | 无结果行，exit 0 | 0.1s |
| test/test.mjs | 1752 通过 / 0 失败，exit 0 | 2.0s |

依据：写域只有 3 个新文件；既有套件、`lib/`、既有测试零改动；新套件不被既有聚合器 import，故对既有数字无影响。上表为实跑数字。

### 2.3 清单纠偏证据

- `test/test-tier-ledger.mjs:562-624`：K1a 首次确认 seq=1、K1c reset 后磁盘纪元作废、K1d 墓碑 append-only、K1e reset 后再确认 seq=1、K2 同 HOME 两进程各 seq=1、K3 整体 reset 后只读事实仍可读。
- `test/test-agent-error.mjs:56-110` A1 端到端 kind:error 行；`:240-330` B8-B10 error 折叠语义；C1-C5 快照 error 行重建。
- I4 引用 test-resume 57 → 实测结果行 56。

## 三、文件

### 3.1 只读清单（实读，未改）

- lib/facts-store.mjs、lib/ledger.mjs、lib/run-registry.mjs、lib/lifecycle.mjs、lib/projection.mjs、lib/services.mjs、lib/interrupt.mjs（实现签名与分支口径核对）
- 既有套件只读实跑：test/test-integration.mjs、test/test-resume.mjs、test/test-late-service.mjs、test/test-harness.mjs、test/test.mjs；纠偏核对只读：test/test-tier-ledger.mjs、test/test-agent-error.mjs
- test/coverage/I4.md（缺口来源，只读引用）

### 3.2 写入清单

- test/test-gap-runtime.mjs（新建，独立可跑，44 条断言）
- test/coverage/G4.md（新建，缺口映射 + 清单纠偏 + 验收数字）
- reports/gap-runtime.md（本文件，五段）

`git status --short` 应只显示 `reports/gap-runtime.md`（test/ 在 .gitignore 内不入索引）与既有他人报告；lib/ 零改动。

## 四、决策

1. **不重复建链**：G6/G8 按裁定②做清单纠偏而非重复造端到端用例；新套件只补次套件未覆盖的残留分支（读侧墓碑后新事实、写侧 error 截断与反查表语义），避免同一事实两处断言漂移。
2. **record-only 边界**：G10 容量（sessionDirCache 512 / childRunBySession 512）属纯内存有界纪律，无正确性语义，按裁定③只登记（G4.md §5）；低优先级其余 4 条（G4/G14/G15/G16）判为可低成本行为断言，已建用例。
3. **独立套件形态**：新套件自带 DSH_TP_HOME 临时目录与退出清理、零依赖（只 import node 内建与 lib 模块）、可单跑；未并入 test.mjs 聚合器（写域不含该文件），是否入套件矩阵由 lead 裁决。
4. **口径纪律**：结果行数字一律以实跑为准（test-resume 56 纠正 I4 的 57）；test-late-service 结果行是「用例数」不是断言数，登记时显式区分。
5. **只记录不修**：未改 lib/ 与既有 test/；4 条疑似/设计注记原样继承。

## 五、未解决问题

1. **套件矩阵登记**：新套件未登记进 `scripts/test-counts.mjs` SUITES 与 package.json test 脚本（写域外）。若不登记，套件数字不会出现在文档矩阵；需 lead 派工或授权追加。
2. **变异锚**：G1/G2/G6/G8 的断言属「修坏必红」候选；补锚需顺延 test/test-mutation.mjs 的 113 锚并更新 update.md 留痕，本批写域不含锚表，未执行。
3. **G10 容量断言**：若后续认为容量纪律也需要守护，可用 600 键循环 + 不抛错/读盘语义断言补 2 条，无正确性风险。
4. **主套件清单最终口径**：G4.md 已按「主套件 + 次套件」两级记录，若 lead 确定只以 6 个主套件为基线，则 G6/G8 的「主套件缺口」标签仍成立、但实际覆盖来源须引用次套件（本报告 §2.3 已给行号）。
