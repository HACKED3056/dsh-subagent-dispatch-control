# 工位报告：G1 闸族缺口用例实现与自验

- 任务：task-50「G1 闸族缺口用例实现与自验」
- 工位：TEST-DOC 阶段2（续接 I1 同域 worker）
- 写域：`test/test-gap-gates.mjs`、`test/coverage/G1.md`、`reports/gap-gates.md`（本文件）
- 上游：`test/coverage/I1.md` 第二节缺口清单 G-01..G-10 与 lead 裁定

## 一、结论

1. G-01..G-06 六项代码行为缺口全部落地为独立套件 `test/test-gap-gates.mjs`，实测 `=== 结果: 58 通过, 0 失败 ===`；断言只增不减，未修改任何既有 `test/` 文件与 `lib/` 实现。
2. 逐缺口断言分布：[A] G-01 非法 lanes 归一 8、[B] G-02 容量上限 256 FIFO 5、[C] G-03 批准表 TTL 6、[D] G-04 installPlanGate 降级 4、[E] G-05 extractUnits 直测 11、[F] G-06 createGateState 直测 24；合计 58。
3. 本域既有套件复跑零回归：`test-plan-gate.mjs` 475、`test-concurrency-count.mjs` 87、`test.mjs` 1752，均 0 失败，与 I1 盘点基线逐项一致。
4. lead 对 G-07/G-08/G-09/G-10 的裁定已登记入 `test/coverage/G1.md`「清单归属裁定」节（主套件 = 实际覆盖来源口径；G-08 取方案 a；G-09 本批不做；G-10 仅记录），未改动已 complete 的 `I1.md`。
5. 盘点发现 1 项疑似契约缺陷 O-G1-01（`createGateState` 缺 `ledger` 依赖时抛 TypeError），按纪律只记录不修，已入本报告与 `G1.md` 第四节，待 lead 裁定是否补兜底。

## 二、证据

### 2.1 实跑输出（本工位实测）

| 命令 | 输出 |
| --- | --- |
| `node test/test-gap-gates.mjs` | `=== 结果: 58 通过, 0 失败 ===` |
| `node test/test-plan-gate.mjs` | `=== 结果: 475 通过, 0 失败 ===` |
| `node test/test-concurrency-count.mjs` | `=== 并发计数回归: 87 通过, 0 失败 ===` |
| `node test/test.mjs` | `=== 结果: 1752 通过, 0 失败 ===` |

新套件分节计数（按 `✓` 行分段实测）：[A] 8、[B] 5、[C] 6、[D] 4、[E] 11、[F] 24，合计 58。

### 2.2 覆盖路径证据（源码:行）

- G-01：`lib/plan-gate.mjs:149-156`（`notePlanIntent` 的有限性与向下取整归一）；用例 `test/test-gap-gates.mjs:49-71`。实测 0/-3/NaN/Infinity → 0、2.9 → 2、4 → 4。
- G-02：`lib/plan-gate.mjs:78`（`PLAN_GATE_CAP = 256`）、`121-128`（`rememberBounded`）；写 300 键后下标 0/43 淘汰、44/299 保留。
- G-03：`lib/plan-gate.mjs:75`（`PLAN_GATE_TTL_MS`）、`130-147`（`readLive`）、`185-234`（读/消费）；`at+TTL` 可读、`at+TTL+1` 过期并回收、consume 不复活。
- G-04：`lib/plan-gate.mjs:719-733`（安装级 try/catch 降级）；三种 ctx 形态安装不抛且返回 disposer。
- G-05：`lib/concurrency.mjs:1357-1365`（`extractUnits` 导出探针）；空串/单段/圈号/数字/换行/Lane/非枚举反例 7 类形态 + `markers.kind` + 与 `analyzeTask.unitCount` 同源 4 样例 + 空串兜底例外。
- G-06：`lib/gate-state.mjs:15-465`（工厂：注入、隔离、归一、跨轮、纪元、512 FIFO）；用假 ledger（`getEpochDiskState`/`appendEpochLine`/`appendEpochResetTombstone`/`diskWarnOf` 四个依赖方法）完全隔离磁盘。

### 2.3 断言只增不减证据

- 既有套件数字与 I1 基线（`test/coverage/I1.md` 1.1/1.3/1.7）逐项相同：475 / 87 / 1752。
- 写域仅新增 3 个文件；`lib/` 与既有 `test/` 无改动（本工位未执行任何写操作到这些位置）。

## 三、文件

### 只读清单

- `lib/plan-gate.mjs`、`lib/concurrency.mjs`、`lib/gate-state.mjs`（读实现与行为核对）
- `test/test-plan-gate.mjs`、`test/test-concurrency-count.mjs`、`test/test.mjs`、`test/test-harness.mjs`（复跑与断言器复用）
- `test/coverage/I1.md`（上游缺口清单与提案，只读）

### 写入清单

- `test/test-gap-gates.mjs`（新建；G-01..G-06 用例，276 行）
- `test/coverage/G1.md`（新建；用例登记 + 清单归属裁定 + 自验证据 + 疑似缺陷记录）
- `reports/gap-gates.md`（新建；本五段报告）

## 四、决策

1. **独立套件而非改既有套件**：既有套件断言基线已冻结（475/87/1752），G1 写域允许新增 `test/test-gap-gates.mjs` 但不允许改 `test-main-*.mjs`/`test-plan-gate.mjs`；新增独立套件可保证只增不减且零回归可核验。
2. **零外设依赖**：plan-gate 用例用假 ctx 捕获监听器，gate-state 用例用假 ledger，不启动 DSH、不写真实 `~/.dsh`，与既有套件的隔离纪律一致。
3. **疑似缺陷不固化**：O-G1-01 的缺失依赖路径不写进断言（不把异常行为当契约），仅记录待裁定；G-06 用例统一注入假 ledger。
4. **清单归属按 lead 裁定登记**：G-07 主套件 = 实际覆盖来源；G-08 方案 a（登记 integration 既有用例，不造同义断言）；G-09 超出写域不做；G-10 仅记录。登记在 `test/coverage/G1.md` 第二节，不改 `I1.md`。
5. **TTL 常量口径**：`PLAN_GATE_TTL_MS` 未导出，测试按 `lib/plan-gate.mjs:75` 的实现常量 `30*60*1000` 钉住，并在用例注释中标注来源；常量若变更需同步本套件（属正常契约维护）。

## 五、未解决问题

1. **G-09 段落标记统一**：`test-main-1.mjs:28`、`test-main-3.mjs:864,1922`、`test-main-4.mjs:1196,1526` 五节用 `console.log` 而非 `sectionMark`，影响 `getCurrentSection` 异常定位；属 `test.mjs` 体系文件质量改进，超出 G1 写域，留待另批裁决。
2. **G-10 `[35]` 编号空档**：四分片标题序号 [34]→[36] 缺 [35]，无对应源码段落；仅记录，无动作。
3. **O-G1-01 疑似契约缺陷**：`createGateState` 未注入 `ledger` 时调用确认/纪元相关方法抛 `TypeError`（`lib/gate-state.mjs:241`）；生产路径恒注入（`lib/gate.mjs:311`），影响面仅直接构造工厂的测试/探针。是否给工厂补默认 no-op ledger 或 JSDoc 声明必填，请 lead 裁定（本批不修 `lib/`）。
4. **新套件未登记进 `package.json` 的 `test:all` 脚本**：`package.json` 不在 G1 写域，`test-gap-gates.mjs` 目前只能手动运行；建议后续批次（或 M 汇编时）把 `node test/test-gap-gates.mjs` 加入 `test:all`，避免新套件被遗漏。
5. **G-05 形态覆盖的边界**：本次直测覆盖 empty/single/circled/number/newline/dunhao 与反例；紧凑标记（`unitsFromCompactMarkers`）与 `semicolon` 分支已由本次反例/既有分析链路间接触达但未逐分支断言，若后续要求 extractUnits 分支级全覆盖可追加用例（当前不构成行为缺口证据）。
