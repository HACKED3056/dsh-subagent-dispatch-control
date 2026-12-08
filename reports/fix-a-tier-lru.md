# 工位报告 — B-I2-01 tier 族 512 淘汰改 LRU（task-66，W2 档位族）

- 日期：2026-12-08
- 工位：w2-tier（A 类修复批次 W2，task-66）
- 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control（bash：/d/桌面/github上传/dsh-subagent-dispatch-control）
- 本工位声明档：provider=magpie / model=auto/deepseek-flash / reasoning_effort=max（任务书指定；单路派发，无回放模型档行可核，如实标注）
- 写域：lib/tier-config.mjs、lib/tier-state.mjs、test/test-gap-tier.mjs、reports/fix-a-tier-lru.md
- 任务粒度核对：验收 3 块、预计约 15 分钟，未超 3 块 / 20 分钟上限，按原任务书执行。

## 一、结论

1. 缺陷 B-I2-01 已修复（tier-config / tier-state 同源两处）。两个写入口改为「先删再设」（delete+set）：更新已存在的会话键时把该键移到 Map 尾部，容量淘汰真正按最近写入序进行（LRU）；容量上限 512 与「超限只淘汰最旧一条」的口径不变。
2. 语义按计划批准口径落地：LRU = 更新即刷新最近使用序。读路径不刷新顺序（未扩大语义，理由见四.2）；非法写入在删/设之前返回，不刷新顺序（I2-TC-3d 断言钉住）。
3. 新增 I2-TC-3（tier-config，4 条断言）与同源 I2-TC-3T（tier-state，3 条断言），全部以新语义为期望；test-gap-tier 断言数 64 → 71、0 失败，既有 64 条断言零改动（断言只增不减）。
4. 修复前红实证：HEAD 原实现 + 新用例 → 68/71 通过、3 条红（I2-TC-3b / I2-TC-3d / I2-TC-3T-b）、退出码 1；探针复现「刚更新键被淘汰」（tc3-0 读回 undefined、tc3-new 存在；tier-state 同款）。
5. 六套件零回归，合计 352（45 + 57 + 61 + 93 + 39 + 57）/ 0 失败；node test/test.mjs 1752 / 0 失败；既有变异锚 --check-anchors 117/117 通过（未改锚表，M31 / M36 的 find 串未被触碰）。
6. 变异锚候选 2 个（A：tier-config；B：tier-state）：find 串各命中恰好 1 次且落在代码行，临时副本实测突变后新用例真红、退出码 1，还原后复跑全绿。
7. **重要集成风险**：test-mutation.mjs 的 SUITES（21 套件）不含 test/test-gap-tier.mjs。实测完整副本中该变异对 21 套件的检出与基线逐项一致（基线 20 绿 + test-contract 副本环境红；双锚变异后仍 20 绿 + 同一环境红）→ 候选锚若直接入组，全量闸会记「未抓到」。落点需 lead 裁决（见五.1）。

## 二、证据

### 2.1 缺陷复现（修复前，HEAD 原实现）

系统临时目录整仓副本，lib/tier-config.mjs 与 lib/tier-state.mjs 取 `git show HEAD` 原实现，测试文件取本工位修改后版本：

```text
--- 修复前 lib + 新用例（期望红）---
  FAIL I2-TC-3b 更新键刷新最近使用序：淘汰最久未写入的 tc3-1，不淘汰刚更新的 tc3-0
  FAIL I2-TC-3d 被拒绝的非法写入不刷新顺序：淘汰仍落在最久未写入的 tc3-2
  FAIL I2-TC-3T-b 更新键刷新最近使用序：淘汰最久未写入的 tst3-1，不淘汰刚更新的 tst3-0
test-gap-tier 失败：68/71 通过，3 条失败
test-gap-tier rc=1
--- 修复前 lib 探针 ---
[tier-config][修复前] k0(刚更新)= undefined k512(新)= true
[tier-state][修复前] s0(刚更新)= undefined s512(新)= true
```

探针步骤（与 test/coverage/I2.md 2.3 的复现口径一致）：写入 512 个不同会话键 → 更新第 1 个键 → 写入第 513 个键触发淘汰。修复前刚更新的第 1 个键被淘汰（读回 undefined），与缺陷描述逐字吻合。

### 2.2 修复后实测

| 命令 | 结果 | 期望 |
|---|---|---|
| `node test/test-gap-tier.mjs` | 71 通过 / 0 失败（基线 64） | 新增 7 条全绿 |
| `node test/test-tier-config.mjs` | 45 通过 / 0 失败 | 45 |
| `node test/test-tier-policy.mjs` | 57 通过 / 0 失败 | 57 |
| `node test/test-tier-card.mjs` | 61 通过 / 0 失败 | 61 |
| `node test/test-tier-command.mjs` | 93 通过 / 0 失败 | 93 |
| `node test/test-tier-inject.mjs` | 39 通过 / 0 失败 | 39 |
| `node test/test-tier-ledger.mjs` | 57 通过 / 0 失败 | 57 |
| 六套件合计 | 352 通过 / 0 失败 | 352 |
| `node test/test.mjs` | 1752 通过 / 0 失败 | 1752 |
| `node test/test-mutation.mjs --check-anchors` | 117/117 通过 | 既有锚未被破坏 |

`node --check` 对 lib/tier-config.mjs、lib/tier-state.mjs、test/test-gap-tier.mjs 均通过。

### 2.3 新用例口径（I2-TC-3 / I2-TC-3T）

新用例位于 test/test-gap-tier.mjs（I2-TC-3 块 L98-122，I2-TC-3T 块 L124-144），全部以 lead 批准的新语义为期望：

1. I2-TC-3a：写入 512 个不同会话键后 `__tierConfigSessionCount()` = 512（容量上限口径不变）。
2. I2-TC-3b：更新最旧键 tc3-0（第 513 次写）再写入新键 tc3-new（第 514 次写）→ 淘汰的必须是最久未写入的 tc3-1；tc3-0 读回更新后的路由。修复前该条红（淘汰 tc3-0）。
3. I2-TC-3c：第 513 个新键存活且会话键数仍为 512（上限与「超限只淘汰一条」口径不变）。
4. I2-TC-3d：非法 route 写入（provider 为空白串）被拒绝且不刷新顺序——随后写入新键，淘汰仍落在最久未写入的 tc3-2。用来钉「边界输入不回归」：只有合法写入才刷新 LRU 序。
5. I2-TC-3T-a/b/c：tier-state 同源三断言（512 上限、更新刷新序后淘汰 tst3-1 而非 tst3-0、新键存活且容量 512）；更新同时带 source='command'，读回记录逐字段比对。

### 2.4 变异锚候选实证（未入锚表，属 test/test-mutation.mjs 写域，候选交 lead）

find 串在仓库当前文件中各命中恰好 1 次（node 读取源文件 split 计数），且均落在代码行（非注释、非字符串）：

```text
A tier-config：lib/tier-config.mjs 命中 1 次
B tier-state：lib/tier-state.mjs 命中 1 次
```

临时副本实测（**每个锚单独**突变，还原后复核）：

```text
--- 锚 A（tier-config 去先删再设）---
  FAIL I2-TC-3b 更新键刷新最近使用序：淘汰最久未写入的 tc3-1，不淘汰刚更新的 tc3-0
  FAIL I2-TC-3d 被拒绝的非法写入不刷新顺序：淘汰仍落在最久未写入的 tc3-2
test-gap-tier rc=1
--- 锚 B（tier-state 去先删再设）---
  FAIL I2-TC-3T-b 更新键刷新最近使用序：淘汰最久未写入的 tst3-1，不淘汰刚更新的 tst3-0
test-gap-tier rc=1
--- 还原修复版后 ---
test-gap-tier 通过：71 条断言，0 失败
```

既有 21 套件盲区实测（完整副本，含 lib/docs/test/vendor/locale/scripts 与 package.json、README.md、client.js 等；逐套件跑退出码）：

```text
--- 基线：完整副本未变异 ---
  RED: test/test-contract.mjs
  绿 20 / 红 1
--- 双锚变异（去先删再设）---
  RED: test/test-contract.mjs
  绿 20 / 红 1
```

test-contract 在基线与变异下同红，原因是副本缺同级 `01-route-badge/package.json`（`ENOENT`，环境性，与变异无关）；与 tier 语义相关的 test-tier-config / test-tier-ledger / test-tier-inject / test.mjs 在双锚变异下均仍绿。结论：**当前 SUITES 抓不到该变异**，候选锚的红点只在 test-gap-tier。

### 2.4.1 候选锚定义（建议编号续 W1 候选 M118 之后顺延，以 lead 入组时为准）

```js
{
  id: 'M119（建议；编号以入组时为准）',
  title: 'B-I2-01 回归：tier-config 更新已有键不再刷新最近使用序（退回插入序 FIFO）',
  invariant: 'tier-config 容量按最近写入序淘汰（LRU）：更新已存在会话键必须 delete+set 刷新其顺序，512 上限到达后淘汰最久未写入的会话而非刚更新的会话',
  expect: 'test-gap-tier.mjs「I2-TC-3b 更新键刷新最近使用序」「I2-TC-3d 被拒绝的非法写入不刷新顺序」应红（退出码 1；SUITES 落点见五.1）',
  file: 'lib/tier-config.mjs',
  find: [
    '  tierConfigs.delete(sessionKey)',
    '  tierConfigs.set(sessionKey, config)',
  ].join('\n'),
  replace: '  tierConfigs.set(sessionKey, config) // [M119 变异] 退回插入序 FIFO',
}
```

```js
{
  id: 'M120（建议；编号以入组时为准）',
  title: 'B-I2-01 回归：tier-state 更新已有键不再刷新最近使用序（退回插入序 FIFO）',
  invariant: 'tier-state 容量按最近写入序淘汰（LRU）：更新已存在会话键必须 delete+set 刷新其顺序，512 上限到达后淘汰最久未写入的会话而非刚更新的会话',
  expect: 'test-gap-tier.mjs「I2-TC-3T-b 更新键刷新最近使用序」应红（退出码 1；SUITES 落点见五.1）',
  file: 'lib/tier-state.mjs',
  find: [
    '  confirmedTiers.delete(sessionKey)',
    '  confirmedTiers.set(sessionKey, record)',
  ].join('\n'),
  replace: '  confirmedTiers.set(sessionKey, record) // [M120 变异] 退回插入序 FIFO',
}
```

两个 replace 串均在临时副本中经 `node --check` 验证语法合法，突变后 gap-tier 退出码 1、还原后复跑 71/71，红点正好落在本次新增断言上（修坏必红）。

### 2.5 消费方只读核对（无迭代序依赖）

`tierConfigs` / `confirmedTiers` 均为模块私有 Map，对外只有 set / read / clear 三类接口（lib/command.mjs 写绑定、lib/tools.mjs 与 lib/route.mjs / lib/inject.mjs 读确认档位）；仓库内无任何消费者依赖会话键的插入顺序，LRU 刷新顺序不影响读取结果，只影响容量淘汰时的选择。

## 三、文件

### 3.1 写入清单（本工位改动）

- lib/tier-config.mjs（221 行）：
  - setTierBinding 写入口改为先删再设（L122-125）：`tierConfigs.delete(sessionKey)` + `tierConfigs.set(sessionKey, config)`，把更新键移到 Map 尾（注释写明理由与 gate-state 同款写法）。
  - setTierBinding JSDoc 补 LRU 刷新序语义（L103-106）。
  - enforceTierConfigBounds 区注释同步为 LRU 口径（L52-66：「容量 LRU 上限」、淘汰最久未写入、上限与超限淘汰一条口径不变）；readTierBinding JSDoc 的「512 FIFO」改「512 LRU」（L135）；容量常量注释补 B-I2-01 一句（L45）。
  - 未动：正常路径 TTL 判断、读路径回收、clear、清扫计数、导出接口的其余代码。
- lib/tier-state.mjs（145 行）：
  - recordConfirmedTier 写入口同样改为先删再设（L85-88）。
  - recordConfirmedTier JSDoc 补 LRU 刷新序语义（L59-62）。
  - enforceTierStateBounds 区注释同步为 LRU（L34-44）；容量常量注释（L27）与 readConfirmedTier JSDoc（L97）FIFO 改 LRU。
  - 未动：TTL、clear、清扫计数、G-11 涉及的 `{ ...route }` 拷贝逻辑（任务书明确本批不动）。
- test/test-gap-tier.mjs（317 → 372 行）：文件头补 I2-TC-3 / I2-TC-3T 两条清单与 G-03 已修复说明；import 增 `__tierConfigSessionCount` / `__tierStateSessionCount`；I2-TC-2 块后追加 I2-TC-3（L98-122）与 I2-TC-3T（L124-144）两块共 7 条 check。既有 64 条断言与既有区块零改动。
- reports/fix-a-tier-lru.md：本报告。

### 3.2 只读清单（未改动）

- test/test-mutation.mjs：锚表格式、SUITES 清单（21 套件，不含 test-gap-tier）、`--check-anchors` 语义（只读核对，未写入；锚候选只进本报告）。
- test/coverage/I2.md：G-03 缺口提案与 B-I2-01 记录（只读，作为 I2-TC-3 设计与复现口径来源）。
- test/test-tier-config.mjs §8.3-§8.6、test/test-tier-ledger.mjs L1-L4：既有 512 上限 / FIFO 新键淘汰 / 周期清扫断言（只读；纯插入序场景，LRU 下语义不变，实跑全绿）。
- lib/gate-state.mjs（L258-291）：`recordConfirmationEpoch` 的「先删再设」既有先例（只读核对，作为本修法同款依据）。
- lib/command.mjs / lib/tools.mjs / lib/route.mjs / lib/inject.mjs：tier 绑定与确认档位的写 / 读消费方（只读核对无迭代序依赖）。
- reports/fix-a-o-g1-01.md：W1 报告体例与锚候选格式参照。
- AGENTS.md、test/TEST-PLAN.md、test/coverage/G2.md、reports/gap-tier.md：纪律与缺口背景（只读）。

### 3.3 写域外零触碰

`git status --short` 中本工位仅 `M lib/tier-config.mjs`、`M lib/tier-state.mjs` 两行（test/ 在 .gitignore，属开发态文件，改动已在 3.1 登记）；`lib/gate-state.mjs` 的改动与 reports/fix-a-o-g1-01.md 属同批 W1 工位产物，非本工位改动。变异实验全部在系统临时目录副本中完成并已删除；未改 lib/tier-state.mjs 的 route 拷贝（G-11）、未改 test/test-mutation.mjs、未改任何覆盖文档、未改 update.md / TODO.md。

## 四、决策

1. **用 delete+set，不引入辅助 Map 或双向链表**：与 gate-state 的确认纪元同款既有写法（lib/gate-state.mjs:276-279 注释「先删再设：Map 对已存在键 set 不改变插入顺序」），单 Map 零额外簿记、内存不翻倍、两条同源写路径写法一致；容量淘汰逻辑（`keys().next()` 取最旧）本身不需要改。
2. **读路径不刷新顺序**：计划批准口径是「更新即刷新最近使用序」。若把读也算入 LRU，读操作会写 Map 顺序，改变读路径的副作用边界（readTierBinding / readConfirmedTier / readTierConfig 目前在无过期时纯读），超出本批最小修复边界；且本缺陷的触发条件是「更新活跃会话后被淘汰」，写侧刷新已消除该风险。此口径边界记录在五.2，供 lead 终审核对。
3. **非法写入不刷新顺序**：形状校验在 delete/set 之前返回，天然不刷新；新增 I2-TC-3d 以断言钉住，防止将来的重构把校验挪到写序之后（那样非法输入也会刷新 LRU，边界行为漂移）。
4. **先删再设放在「写入 config 之后、enforce 之前」**：`config` 引用来自 `tierConfigs.get`，先改 config 内容再 delete+set 保证同一对象引用，避免复制；enforce 在 set 之后看到的是最新顺序，超限时淘汰正确的最久未写入键。
5. **注释同步改 FIFO → LRU，并保留 W4-22 与 gate-state 的出处**：本缺陷的成因之一正是注释宣称「Map 插入序 = 最近写入序」而实现不符；修实现后必须同步口径，否则形成第二处源码漂移。未改任何既有锚的 find 串（M31/M36 指出的是 readTierBinding 与 enforceTierStateBounds 的 TTL 代码行，本次未触碰；--check-anchors 117/117 为证）。
6. **断言只增不减**：test-gap-tier 只追加两个块与 import / 头注，既有 64 条断言原样保留（64 → 71，增量 7 = 新增 check 数）。
7. **锚候选只进报告、不进锚表**：test/test-mutation.mjs 不在本工位写域；且 SUITES 落点问题（五.1）需要 lead 在入组前一并裁决，避免入组后全量闸记「未抓到」再返工。
8. **G-11 只记录不修**：数组 route 传 `recordConfirmedTier` 时 `{ ...route }` 展开为数值键对象的语义未定，任务书明确本批不动；本次未改该拷贝逻辑、未建用例、未改其注释，只在五.2 记录。

## 五、未解决问题

1. **候选锚的抓取落点缺口（需 lead 裁决，最高优先）**：test-mutation.mjs 的 SUITES 是 21 个常规套件，不含 test/test-gap-tier.mjs（也不含 W1 使用的 test-gap-gates.mjs）。候选锚 A/B 的红点只在 gap-tier；实测完整副本双锚变异下 21 套件与基线检出逐项一致（20 绿 + test-contract 副本环境红，变异前后不变）→ 直接入组会被全量闸判「未抓到」。建议二选一：(a) 把 test/test-gap-tier.mjs 加入 SUITES（test-mutation.mjs 内一行，属 lead 写域；可同时解决 W1 M118 对 test-gap-gates 的同类问题）；(b) 拒绝本候选，改在 test-tier-config.mjs / test-tier-ledger.mjs 的既有 SUITES 套件里落同款 LRU 断言（写域外，需另派工位）。顺带：package.json 的 `test:all` 也不含任何 test-gap-* 套件，是否纳入同属一次裁决。
2. **G-11 语义未定**：`recordConfirmedTier` 传入数组 route 时 `{ ...route }` 展开为数值键对象（tier-state.mjs:81）。本批未动、未建用例、未改注释；I2-TC-3T 只覆盖 LRU，不涉及数组 route。待 lead 单独裁决。
3. **覆盖文档仍写「只登记不建用例 / 只记录」**：test/coverage/I2.md（G-03 提案行与 2.3）、test/coverage/G2.md、reports/gap-tier.md 均描述「G-03 / B-I2-01 只记录不修」。这些文档不在本工位写域，未改；建议 lead 在文档收口时同步为「已修（LRU）+ I2-TC-3/3T」。
4. **变更日志与锚数口径未登记**：update.md / TODO.md 写域外。本批需登记：test-gap-tier 断言 64 → 71、tier 族 LRU 修复条目、锚候选 2 个（若入组则锚数 117 → 119；W1 候选 M118 是否先入组影响编号，以 lead 实际入组为准）。
5. **全量变异闸未由本工位执行**：本工位只做候选锚临时副本实测与 --check-anchors 117/117；按 AGENTS.md 长任务纪律，全量闸（历史基线约 40 分钟）应由 lead 起后台 job。
6. **并发写状态说明**：本工位开工时 `git status` 仅有 W1 的 lib/gate-state.mjs 改动；本工位回归数字与任务书期望逐字一致（六套件 352、test.mjs 1752），未见并行写干扰；若终审时同批其它工位已改动 lib，需以终审复跑数字为准。
