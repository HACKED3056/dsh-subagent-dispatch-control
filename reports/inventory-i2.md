# 工位报告：I2 档位路由族盘点（TEST-DOC 阶段1）

- 工位：TEST-DOC 批次 I2（档位路由族盘点，worker 实现岗）
- 任务：盘点 `lib/tier-config.mjs`、`lib/tier-policy.mjs`、`lib/tier-state.mjs`、`lib/route.mjs`、`lib/inject.mjs` 的现有测试覆盖，产出覆盖映射 + 缺口清单
- 任务板：task-45（已领取并完成）
- 产出：`test/coverage/I2.md`（覆盖映射 + 缺口清单）、本报告

## 一、结论

1. 五个模块均已有覆盖，但成熟度分层明显：tier-config、tier-policy 在主套件内自足（直接单测 45 / 57 条）；tier-state 单元 17 条 + 卡片 8 条 + 集成 38 条（主体在 test-tier-ledger 消费侧）；route.mjs 核心 `resolveEffectiveRoute` 有专节（test-main-1 [8] 25 条 + test-tier-inject B 组 17 条），但纯函数边界无直接用例；inject.mjs 在本族套件内仅 15 条，主体覆盖在域外 `test-integration.mjs` §20（34 条）与 §26.20（8 条）。
2. 实测运行基线：6 个档位套件全部 0 失败，断言数依次为 45 / 57 / 61 / 93 / 39 / 57（合计 352）；`node test/test.mjs` 1752 通过 0 失败。
3. test.mjs 四分片档位段归属核对通过：档位族段落全部落在 main-1 的 [2]-[18] 区间与 main-4 的 [67]（part41），main-2/main-3 只有 `resolveEffectiveRoute` 的 import 行、零调用；全仓缺 [35] 编号（历史空档，与 I1 记录一致）。[67] 有 36 条断言涉模型档/tier，主体属 I3 的 tools.mjs，本域只登记为 tier-config/tier-policy 消费证据。
4. 缺口共 23 项（G-01..G-23），归并为 23 个提案用例 ID（I2-TC-1..4、I2-TP-1..5、I2-TS-1..2、I2-RT-1..7、I2-IN-1..5）。高优先级集中在 route.mjs 纯函数直测缺失与 inject.mjs 跳过提示防御分支；无「完全未覆盖的模块」。
5. 记录 1 项疑似缺陷（只记录不修）：tier-config / tier-state 的 512 容量淘汰按 Map 插入序执行，更新已有会话键不刷新顺序，满额后可能淘汰刚更新的活跃会话（本工位进程内实测复现，需 512 会话键，影响面 P3）。
6. 决策：本阶段只盘点，未改 `lib/` 与任何既有 `test/`；新用例全部以提案形式给出，等 lead 在 G2 决定落点（尤其是 route 直测放 `test-tier-inject.mjs` 新组还是独立文件）。

## 二、证据

### 2.1 运行证据（本工位实测）

| 命令 | 结果 |
| --- | --- |
| `node test/test-tier-config.mjs` | 45 通过，0 失败 |
| `node test/test-tier-policy.mjs` | 57 通过，0 失败 |
| `node test/test-tier-card.mjs` | 61 通过，0 失败 |
| `node test/test-tier-command.mjs` | 93 通过，0 失败 |
| `node test/test-tier-inject.mjs` | 39 通过，0 失败 |
| `node test/test-tier-ledger.mjs` | 57 通过，0 失败 |
| `node test/test.mjs` | 1752 通过，0 失败 |

疑似缺陷 B-I2-01 复现（进程内只读内存，不写盘）：

```text
[tier-config] size= 512 k0(刚更新)= undefined k512(新)= true
[tier-state] size= 512 s0(刚更新)= undefined s512(新)= true
```

### 2.2 源码证据（模块:行）

| 模块 | 证据 |
| --- | --- |
| tier-config | 导出与 TTL 常量 L28-37；容量与清扫 L45-78；normalizeRoute L88-97；setTierBinding L109-119；readTierBinding L133-146；readTierConfig L157-174；clearTierBinding L184-195；测试缝 L201-212 |
| tier-policy | TIER_IDS/LABELS/DESCRIPTIONS L14-31；关键词 L34-37；normalizeTier L45-49；tierLabelOf L58-61；defaultTierPolicy L69-75；resolveTierRoute L115-167 |
| tier-state | TTL L22；容量与清扫 L27-54；recordConfirmedTier L72-83；readConfirmedTier L97-107；clearConfirmedTier L117-120；测试缝 L126-137 |
| route | isDelegationTool L27-30；parentRouteOf L38-54；resolveChildRoute L91-119；hasExplicitRouteArgs L127-139；normalizeRoute L147-158；resolveEffectiveRoute L184-327；formatRoute L338-348 |
| inject | isModelSelectableTool L42-90；injectedExecutions L93；routeInstanceProbe L131-159；跳过提示记账 L168-215；提示正文 L228-233；附加 L251-271；installAutoRouteInjection L297-397 |
| 四分片 | 入口顺序 `test/test.mjs:16-20`；分片 run 顺序 main-1 2572-2584、main-2 3174-3187、main-3 2733-2745、main-4 2033-2041；档位段 [2]-[18] main-1 34-584；[67] main-4 1196-1525（part41，注释 1188-1195） |

### 2.3 覆盖归属的判定证据

- 节级断言数：按 `check/checkAsync/checkFn/checkTruthy` 调用点逐节计数；`test-tier-command.mjs` 的 §2.6 用 `checkTruthy`（静态 92 + 1 = 运行 93），`test-tier-policy.mjs` / `test-tier-inject.mjs` 的 check 回调内含多 assert（57 用例 / 62 assert；39 用例 / 105 assert），口径已在 I2.md 头部与各表注明。
- 分片归属：`ops_grep` 证据——`test-main-2.mjs:9`、`test-main-3.mjs:9` 仅在 import 列表命中 `resolveEffectiveRoute`，其余档位族符号（tier-config/tier-state/tier-policy/formatRoute/installAutoRouteInjection）在两片中 0 命中；main-1 与 main-4 的命中集中在上表节区间。
- 编号空档：[35] 在 `test/` 全目录 0 命中。
- 补充覆盖：`test-integration.mjs` §20（L2344-2812，34）、§26.20（L5670-5928，8）、§26.21（L5926-6100，8）、§26.22（L6103-6268，8）、§26.25a/§26.25c（L6582/L6731，2）；`test-functional.mjs` F21（L1270-1283，2）；`test-contract.mjs` §C2.5（L341-354，1）。

## 三、文件

### 只读清单（本工位未修改）

- `lib/tier-config.mjs`、`lib/tier-policy.mjs`、`lib/tier-state.mjs`、`lib/route.mjs`、`lib/inject.mjs`
- `test/test-tier-config.mjs`、`test/test-tier-policy.mjs`、`test/test-tier-card.mjs`、`test/test-tier-command.mjs`、`test/test-tier-inject.mjs`、`test/test-tier-ledger.mjs`
- `test/test.mjs`、`test/test-main-1.mjs`、`test/test-main-2.mjs`、`test/test-main-3.mjs`、`test/test-main-4.mjs`
- 只读引用（域外证据）：`test/test-integration.mjs`、`test/test-functional.mjs`、`test/test-contract.mjs`、`test/coverage/I1.md`（核对 [35] 与 sectionMark 记录）
- 只读参考：`lib/tools.mjs`、`lib/command.mjs`、`lib/notice.mjs`、`lib/gate.mjs`（仅作覆盖载体引用，不盘点其主模块功能面）

### 写入清单

- `test/coverage/I2.md`（新建，覆盖映射 + 缺口清单 + 提案）
- `reports/inventory-i2.md`（新建，本报告）

## 四、决策

1. 覆盖映射口径：以任务书给定的 6 个档位套件 + test.mjs 四分片为「主套件断言口径」；`test-integration.mjs` / `test-functional.mjs` / `test-contract.mjs` 的覆盖单列为「主套件外补充」，计入覆盖判定但不计入主套件断言总数，避免与其他工位重复计数。
2. 归属口径：`test-tier-card.mjs` / `test-tier-command.mjs` 的主被测对象是 tools.mjs / command.mjs（I3 域）；本域只登记其中对 tier-config / tier-policy / tier-state 的覆盖行，不展开其自身功能面。`test-main-4.mjs` [67] 同理只登记 36 条 tier 相关断言中的本域消费证据。
3. 缺口严重度：只按「变异是否可静默存活」与影响面分 P2/P3，不写修复方案；是否补、补在哪个文件由 lead 在 G2 决定。
4. 疑似缺陷只记录（B-I2-01），不修、不改测试；若 lead 决定修正语义，先改用例钉住期望再改实现（断言只增不减）。
5. 文档落点按任务书写域：只写 `test/coverage/I2.md` 与 `reports/inventory-i2.md`；未触碰 `update.md` / `TODO.md` / 任务板他人条目（G2 变更日志由 lead 统一登记）。

## 五、未解决问题

1. route.mjs 直测落点待定：新增 `test-tier-inject.mjs` D 组（沿用现有 import/夹具）还是新建 `test-route.mjs`（独立套件需同步 test.mjs 之外的运行清单/机检脚本）。本工位倾向前者以减少新文件与脚本改动，等 lead 裁定。
2. inject.mjs 主体覆盖在域外 `test-integration.mjs` §20/§26.20：若 G2 要求「本族套件自足」，需要把其中约 10 条核心断言以同义用例迁入 `test-tier-inject.mjs`；是否接受双份维护需 lead 决策。
3. 疑似缺陷 B-I2-01 的语义归属：容量淘汰应「更新即刷新最近使用序」还是维持插入序并修正注释，涉及 tier-config/tier-state 两份同款代码与注释，需 lead 裁决后再定 I2-TC-3 的期望值。
4. `lib/tier-state.mjs` 对数组 route 的展开语义未定义（G-11），本工位不擅自定义，仅钉现状，待产品语义确认。
5. 四分片「断言总数与拆分前一致」无法直接复核：原 mega-main 未入库（AGENTS.md 第九节：test/ 在 .gitignore），只能凭 `test.mjs` 头注「只搬不改」与节号/物理顺序间接核对；如需硬证据，需 lead 提供拆分前快照或接受现状。
6. 主套件清单口径偏差（与 I1 同类问题）：任务书把 test.mjs 四分片列为档位族主套件，但 route/inject 的主体覆盖实际在 test-integration.mjs §20/§26.20/§26.22；建议 lead 在 G2 统一各工位「主套件」口径，避免汇总时重复或漏计。
