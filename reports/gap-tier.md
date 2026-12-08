# 工位报告：G2 档位路由族缺口用例（TEST-DOC 阶段2）

- 工位：TEST-DOC 批次 I2（G2 续接），任务板 task-51
- 任务：按 `test/coverage/I2.md` 第二节缺口表（G-01..G-23）实现可实现缺口用例，独立套件 + 登记 + 自验
- 写入：`test/test-gap-tier.mjs`（新建）、`test/coverage/G2.md`（新建）、`reports/gap-tier.md`（本报告）
- 输出口径：中文、无 emoji、不加感叹号；既有套件与 `lib/` 只读

## 一、结论

1. 新建独立套件 `test/test-gap-tier.mjs`，实现 I2 缺口表中判定为 P2 行为缺口的 15 组用例（I2-TC-1/2、I2-TP-1..4、I2-TS-1、I2-RT-1..7、I2-IN-1），共 64 条新断言，运行全绿（64 通过 0 失败，退出码 0）。
2. 其余 8 项按全批纪律只登记不建用例：G-03（疑似缺陷/P3）、G-04（P3 质量）、G-09（P3 低危）、G-11（语义未定）、G-20/G-21/G-22/G-23（P3 防御或私有函数不可直测）；登记与理由见 `test/coverage/G2.md` 第二节。
3. 零回归：六套件复跑 352 通过 0 失败、`node test/test.mjs` 1752 通过 0 失败，与 I2 盘点基线逐项一致；既有套件断言与 `lib/` 零改动，断言只增不减。
4. 主套件清单按全批裁定（主套件 = 实际覆盖来源）在 `test/coverage/G2.md` 第三节纠偏：inject 主体覆盖在 `test-integration.mjs` §20/§26.20（域外，只读引用）；`test-tier-card.mjs` / `test-tier-command.mjs` 主被测是 tools/command（I3 域），本族只登记消费侧；route 纯函数直测由本次新套件补齐。
5. 疑似缺陷 B-I2-01（tier-config/tier-state 512 FIFO 更新键不刷新顺序，P3）维持只记录不修、不建用例；未在本次改动中触碰实现。

## 二、证据

### 2.1 运行证据（本工位实测）

| 命令 | 结果 |
| --- | --- |
| `node test/test-gap-tier.mjs` | 64 条断言，0 失败，退出码 0 |
| `node test/test-tier-config.mjs` | 45 通过，0 失败 |
| `node test/test-tier-policy.mjs` | 57 通过，0 失败 |
| `node test/test-tier-card.mjs` | 61 通过，0 失败 |
| `node test/test-tier-command.mjs` | 93 通过，0 失败 |
| `node test/test-tier-inject.mjs` | 39 通过，0 失败 |
| `node test/test-tier-ledger.mjs` | 57 通过，0 失败 |
| 六套件合计 | 352 通过，0 失败 |
| `node test/test.mjs` | 1752 通过，0 失败 |

### 2.2 用例与路径证据

| 组 | 缺口 | 断言数 | lib 证据（行） |
| --- | --- | --- | --- |
| I2-TC-1 | G-01 | 6 | `lib/tier-config.mjs:88-97`（normalizeRoute 三个防御分支） |
| I2-TC-2 | G-02 | 3 | `lib/tier-config.mjs:186-188`（tier === null 清全部） |
| I2-TP-1 | G-05 | 3 | `lib/tier-policy.mjs:90-94`（effort 哨兵） |
| I2-TP-2 | G-06 | 5 | `lib/tier-policy.mjs:133-135`（policy[tier] 非对象 / policy=null） |
| I2-TP-3 | G-07 | 5 | `lib/tier-policy.mjs:34、37`（关键词 pro/max/opus、fast/small） |
| I2-TP-4 | G-08 | 2 | `lib/tier-policy.mjs:116-120`（白名单过滤混排） |
| I2-TS-1 | G-10 | 3 | `lib/tier-state.mjs:78、101-102`（source 非字符串、负 ttlMs） |
| I2-RT-1 | G-12 | 1 | `lib/route.mjs:27-30`（isDelegationTool） |
| I2-RT-2 | G-13 | 5 | `lib/route.mjs:41-53`（parentRouteOf 回退/剥离） |
| I2-RT-3 | G-14 | 5 | `lib/route.mjs:94-108`（resolveChildRoute 半显式） |
| I2-RT-4 | G-15 | 5 | `lib/route.mjs:147-158`（normalizeRoute 丢 effort） |
| I2-RT-5 | G-16 | 1 | `lib/route.mjs:135-139`（hasExplicitRouteArgs 非对象） |
| I2-RT-6 | G-17 | 8 | `lib/route.mjs:338-348`（formatRoute 空串哨兵） |
| I2-RT-7 | G-18 | 4 | `lib/route.mjs:309-320`（白名单不可读文案） |
| I2-IN-1 | G-19 | 8 | `lib/inject.mjs:146-158`（routeInstanceProbe unknown 分支） |

合计 64 条断言，与套件自报数一致（`grep -c "  ok "` = 64）。

### 2.3 判定证据

- P2 判定：15 组均改变外部可观察结果（返回值、route 形状、决策 source/reason/willInject、探测分类），变异可使现有断言静默存活。
- 只登记 8 项的判定依据：G-03 属疑似缺陷（全批纪律④）；G-04/G-09/G-20/G-21/G-22/G-23 属 P3 防御/质量/不可直测分支；G-11 语义未定义（不擅自钉期望）。
- 主套件纠偏证据：I2 实测 + `test/test-integration.mjs` §20（L2344-2812）/§26.20（L5670-5928）/§26.22（L6103-6268）/§26.25a/§26.25c；`test-functional.mjs` F21（L1270-1283）。

## 三、文件

### 只读清单（本工位未修改）

- `lib/tier-config.mjs`、`lib/tier-policy.mjs`、`lib/tier-state.mjs`、`lib/route.mjs`、`lib/inject.mjs`
- `test/test-tier-config.mjs`、`test/test-tier-policy.mjs`、`test/test-tier-card.mjs`、`test/test-tier-command.mjs`、`test/test-tier-inject.mjs`、`test/test-tier-ledger.mjs`
- `test/test.mjs`、`test/test-main-1..4.mjs`、`test/support.mjs`（未使用其 harness，新套件零依赖）
- 只读引用：`test/test-integration.mjs`、`test/test-functional.mjs`、`test/coverage/I2.md`

### 写入清单

- `test/test-gap-tier.mjs`（新建，64 条断言，`node test/test-gap-tier.mjs` 独立可跑）
- `test/coverage/G2.md`（新建，用例 ID→断言数→覆盖路径→状态+归属裁定 + 主套件纠偏）
- `reports/gap-tier.md`（新建，本报告）

## 四、决策

1. 落点按全批裁定①：全部新断言集中在 `test/test-gap-tier.mjs`，不改既有套件；新套件零依赖（只用 `node:assert/strict` 与 lib 模块），不 import `test/support.mjs`，避免与分片 harness 耦合。
2. 缺口筛选按全批纪律③：只对 P2 行为缺口建用例；P3/防御/私有函数/语义未定项只登记。判定表落在 `test/coverage/G2.md` 第二节，避免「凭感觉跳过」。
3. 断言组织按提案 ID 分组（I2-TC/TP/TS/RT/IN），每组一个 `console.log` 头 + 顺序 `ok/FAIL` 行，便于与 I2.md 缺口表逐条对账；失败继续跑完再汇总，沿用本域套件风格。
4. 零回归自验按任务书三件套执行：新套件全绿、六套件 352、test.mjs 1752；未搭额外机检脚本，未改 `scripts/`。
5. 疑似缺陷 B-I2-01 只记录：未在 `lib/` 加测试缝、未改注释、未建「先钉现状」用例；若 lead 后续裁决语义，再按 I2.md G-03 提案补用例。
6. 任务板：task-51 完成后置 completed 并回报 lead；G2.md 与 I2.md 的套件口径差异以 G2.md 第三节为准。

## 五、未解决问题

1. G-11 语义未定：`tier-state.recordConfirmedTier` 传入数组 route 时 `{...route}` 展开为数值键对象，是否应显式拒绝或归一化，需产品语义确认后再定用例期望。
2. G-03 / B-I2-01 的语义裁决：512 FIFO 是否应「更新即刷新最近使用序」；若改实现，本次未建的 I2-TC-3 用例需同步补并以新语义为期望，否则维持只记录。
3. G-20 的测试缝问题：`claimRouteSkipNotice` / `routeSkipNotifyKeyOf` 为私有函数，512 淘汰与兜底键无法直测；若后续认为必须覆盖，需 lead 决定是否导出测试缝或接受 integration 级间接覆盖。
4. 本次新套件未被任何聚合入口（`test.mjs` / `scripts/` 机检）引用；是否需要接入 pre-commit 测试计数脚本（`scripts/test-counts.mjs`）或 CI 清单，属仓库质量配置决策，待 lead 在 G2 收尾统一处理。
5. `test/` 在 `.gitignore`（开发态不入库），新套件与 G2.md 的归档/入库策略沿用仓库既有待定策略，不由本工位裁决。
