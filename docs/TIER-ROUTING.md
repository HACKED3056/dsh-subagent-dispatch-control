# TIER-ROUTING.md —— 档位路由显式化（设计说明，2026-11-27）

> 本文是「档位路由显式化」（第二波交付：`lib/tier-policy.mjs` + `lib/tier-state.mjs` + 确认卡/注入/台账/提示接线）的完整设计说明。所有行为以源码与测试实际输出为准；文中引用的实现细节转录自当前工作区代码快照（`package.json` 版本以交付时为准）。

## 1. 目标

确认卡第二问「强模型 / 快速模型 / 指定模型」原来只影响回执文案：用户点了「快速模型」，模型派发时既不解析成具体路由、也不记录这次表态——选择只是「显示」而非「生效」。

本波交付把「模型档位」收口成一套显式机制：

1. **单一真相源**：档位 → 标签 / 描述 / 路由的全部映射规则只活在 `lib/tier-policy.mjs`（纯函数、零依赖、零 I/O），确认卡、注入、台账、提示各调用点不复制第二份逻辑；
2. **档位确认变成事实**：用户真实作答后按会话记录（`lib/tier-state.mjs`，纯内存），委派前作为第二优先级注入来源；
3. **诚实降级**：白名单无匹配（`no-whitelist` / `no-match`）、显式配置不在白名单（`not-in-whitelist`）、档位非法（`bad-tier`）一律如实回传原因，绝不臆造路由、绝不把回退冒充成用户的选择；
4. **可观测**：台账 start 行带 `tier` / `model`，委派后提示追加「本次档位：…（provider/model）」。

## 2. tier-policy API（`lib/tier-policy.mjs`）

纯函数、零依赖（不 import 任何模块）、零 I/O（不读 ctx、不碰网络、不读盘）。未知输入一律诚实降级（返回 `undefined` / `''` / 明确 reason）。

| 导出 | 说明 |
|---|---|
| `TIER_IDS` | `['deep', 'standard', 'cheap']`（冻结，顺序 深 → 标准 → 快） |
| `TIER_LABELS` | `deep` → 深度档、`standard` → 标准档、`cheap` → 便宜快速档（唯一文案源） |
| `TIER_DESCRIPTIONS` | `deep` → 更仔细、更慢、更贵；`standard` → 均衡，够用就好；`cheap` → 便宜快，适合机械操作型 |
| `normalizeTier(value)` | trim + 小写；不在 `TIER_IDS` 或非字符串 → `undefined` |
| `tierLabelOf(value)` | 已知档位 → 对应标签；未知 → `''`（不臆造） |
| `defaultTierPolicy()` | 三档均为空配置（`provider` / `model` / `effort` 空串）；每次返回全新对象，调用方可安全修改 |
| `resolveTierRoute(tier, allowedRoutes, policy)` | 档位 → 白名单里的一条具体路由（规则见 §3） |

## 3. resolveTierRoute 规则

输入先做防御性清洗：`allowedRoutes` 仅保留 `provider` / `model` 均为字符串的条目；`available`（`provider/model` 展示串）如实回传。

解析顺序：

1. **档位非法** → `{ ok: false, reason: 'bad-tier', available }`；
2. **清洗后白名单为空** → `{ ok: false, reason: 'no-whitelist', available }`；
3. **① 显式配置优先**：`policy[tier]` 同时有非空 `provider` + `model` → 必须在白名单里**精确命中**（provider 与 model 逐字相等）；命中 → 返回该条（entry 的 effort 非空才附带）；不命中 → `{ ok: false, reason: 'not-in-whitelist' }`——**不会偷偷退回启发式**，避免用户配置被静默忽略；
4. **② 关键词启发式**（无显式配置时）：
   - `deep` 优先匹配 `/glm|pro|max|opus|sonnet|thinking|reason/i`；
   - `cheap` 优先匹配 `/flash|mini|fast|lite|haiku|small/i`；
   - `standard` 优先「两条正则都不命中」的平衡项；
   - 多条命中取第一条（白名单顺序即优先级）；
5. **③ 单条兜底**：启发式无匹配且白名单恰好 1 条 → 用该条；
6. **④ 无匹配** → `{ ok: false, reason: 'no-match', available }`。

失败 reason 全集：`bad-tier` / `no-whitelist` / `not-in-whitelist` / `no-match`。

档位策略表可经插件配置注入：`lib/index.js` 把 `config.tierPolicy` 透传给 `registerTools(ctx, config)`（`lib/tools.mjs`），再传入确认卡链路；缺省 `defaultTierPolicy()` → 纯启发式。配置形状与 `policy` 表一致（三档各 `{ provider, model, effort }`）。

## 4. tier-state 生命周期（`lib/tier-state.mjs`）

纯内存、零依赖、零 I/O 的会话级状态（模块级 `Map`）：

| 导出 | 说明 |
|---|---|
| `DEFAULT_TIER_TTL_MS` | 2 小时（`2 * 60 * 60 * 1000`） |
| `recordConfirmedTier(sessionKey, tier, route, now?)` | 记录；重复记录覆盖（后写赢）。`route` 做防御性浅拷贝并冻结；`sessionKey` 非空字符串才记录（非法 → `undefined`） |
| `readConfirmedTier(sessionKey, now?, ttlMs?)` | 读取；不存在 / 已过期 / 非法键 → `undefined`。**过期即回收**（读路径顺手删除）；`ttlMs` 非有限数值回退默认 |
| `clearConfirmedTier(sessionKey)` | 清除；对不存在的键是安全空操作 |
| `__resetTierState()` | 清空全部，**仅供测试** |

设计取舍：

- **会话键**：注入侧用 `sessionKeyOf(exec.agent)`（与徽标 uiSelection、todo-gate 同一套归一化）；记录侧用 `sessionKeyOf(agent)`。
- **宿主重启即清空**：档位确认本就是会话内的一次表态，不落盘、不跨重启。
- **记录内容**：`{ tier, route: {provider, model, effort?} | undefined, at }`。确认卡只在「用户真实作答且非回退路径」时记录：强 → `deep`、快 → `cheap`、custom 命中白名单 → `custom`（记其路由）；强/快档解析不出路由时仍记档位名（route 为 undefined）；未作答 / 未识别 label / 指定模型不在白名单等回退路径**不记录**。
- **记录失败静默降级**：`try/catch` 包裹，绝不影响确认卡回执与闸行为。

## 5. 注入优先级（`lib/route.mjs` + `lib/inject.mjs`）

注入接线（`installAutoRouteInjection`）挂在 `tools/execute` 瀑布上，决策统一委托 `resolveEffectiveRoute`（注入 / 提示 / 自检三处共用同一份判断）。优先级从高到低：

| 优先级 | 来源 | 条件 | 决策 |
|---|---|---|---|
| 1 | **显式参数** | 参数里带了 `provider`/`model` 字段（含插件自己注入过的 exec） | 注入方让路，绝不覆盖调用方意图 |
| 2 | **确认档位 `tierSelection`** | `readConfirmedTier` 有记录，且其 `route` 在本会话白名单内**精确命中**（provider + model 相等） | 注入，`source: 'confirmed-tier'`，reason「按确认档位自动应用」；effort 一并透传为 `reasoning_effort` |
| 3 | **徽标 `uiSelection`** | 界面选择且在白名单内 | 注入，`source: 'auto-injected'`，reason「按界面选择自动应用」 |
| 4 | **继承父路由** | 以上皆无 | `source: 'inherited'`，`willInject: false`；界面选择不在白名单时，reason 列出白名单可选路由（不静默降级） |

要点：

- **确认档位压过徽标**：确认卡是用户对本会话档位的显式确认，比徽标的会话设置更具体；
- **白名单是授权边界**：档位路由不在白名单（白名单是会话级的，会收缩）→ 整体忽略档位，落到界面选择 / 继承——绝不注入一条官方必拒的路由；
- **省读优化**：仅当「可能注入」（非 autoInjected 且参数无显式路由）时才读 tier-state / uiSelection / 白名单投影；
- **注入实现**：`exec.arguments` 被 deepFreeze，注入是换新对象（`injectedExecutions` WeakSet 防重复注入）；`next()` 只在 try 之外调用一次（既有纪律不变）。
## 6. 台账与回执

**台账（`lib/gate.mjs`）**：`ledger.jsonl` 的 start 行新增可选 `tier` / `model` 字段：

- 数据真相只有一处：`tier-state` 的确认档位（防御性加载——模块缺失 / 读取抛错 → 不写字段，台账照记）；
- 值域：`tier` ∈ `deep` / `standard` / `cheap` / `custom` / `null`；`model` = 确认 `route?.model`（缺 / 空 → `null`）；
- 无确认 / 确认已过期（TTL 由 tier-state 判）→ 两字段为 `null`；
- **旧文件兼容**：旧格式行（无这两键）重放行为逐字不变（重放侧归一为键级缺席，快照行不带这两个键）；脏值（非字符串）归 `null`，绝不透传；
- 落盘挂在既有 `subagent/start` 监听器内，**不新增 `ctx.on`**。

**委派后提示（`lib/notice.mjs`）**：有确认档位时追加一句，形如「本次档位：深度档（provider/model）」；无档位 / 模块缺失 / 读取抛错 / 过期 → 追加空串，`text` 与改造前逐字相同（向后兼容硬约束）。`tier` 非法但路由完整 → 兜底标 `custom`（不臆造档位名）；路由不完整 → 只写档位名。

**确认卡回执（`lib/tools.mjs`）**：

- 强模型档：`派发模型档：强模型（更仔细、更慢、更贵） → provider/model（派发时传 provider: "…"，model: "…"）`；
- 快速模型档：`派发模型档：快速模型（挑白名单里更快更便宜的） → provider/model（派发时传 …）`；
- 解析失败（`no-whitelist` / `no-match`）：`…；本会话白名单无匹配路由，沿用徽标/父路由`，`modelRoute` 为 undefined——派发参数照旧不传（沿用父路由）；
- custom 通道不变：命中白名单 → `已按你指定的模型 provider/model 派发`；不命中 / 没填名 / 无发现服务 → 回退强模型档并写明原因与可选路由。

第二问三选项 label（`MODEL_TIER_LABELS`：强模型（推荐） / 快速模型 / 指定模型）与 question id（`model-tier`）不变；`standard` 属评分器域，第二问没有对应选项，不走具名档位解析。

## 7. 测试矩阵

**六个档位专项套件**（`test-tier-*`；零依赖，不启动 DSH、不写真实 `~/.dsh`；台账重定向走既有环境变量）。断言数以 `node scripts/test-counts.mjs` 的实跑输出为准（W7-007，不再手写）：

| 套件 | 覆盖 |
|---|---|
| `test-tier-policy.mjs` | `TIER_IDS` / `TIER_LABELS` / `TIER_DESCRIPTIONS` / `normalizeTier` / `tierLabelOf` / `defaultTierPolicy` / `resolveTierRoute` 全分支（显式精确命中 / not-in-whitelist / 三档启发式 / 取第一条 / 单条兜底 / no-match / bad-tier / no-whitelist） |
| `test-tier-card.mjs` | `resolveNamedTierOf` 纯函数；经真实确认卡的强/快档解析（`modelRoute` + 回执「→ provider/model」+ 可抄传参）；诚实降级（no-whitelist / no-match → 回执如实写「沿用徽标/父路由」）；custom 通道照旧；`recordConfirmedTier` 真实读写回核对（回退路径与未作答不记录）；兼容钉（label 三值 / question id / `registerTools` 单参双参兼容） |
| `test-tier-inject.mjs` | tier-state 生命周期（记录 / 覆盖 / 过期 / 清除 / 非法输入 / 快照隔离 / reset）；`resolveEffectiveRoute` 档位分支（显式优先 / confirmed-tier 命中注入 / 档位不在白名单回退界面选择 / 档位压过界面选择 / effort 透传 / 形状非法诚实忽略）；真实 `installAutoRouteInjection` 接线（参数真的被替换 / 正控制不受影响 / 白名单外不注入） |
| `test-tier-ledger.mjs` | 写入路径（有确认 → start 行带 tier/model）；向后兼容（旧格式行重放逐字不变）；过期不写（TTL 后 start 行 tier/model 为 null）；tier-state 全局回收 |
| `test-tier-config.mjs` | tier-config 纯内存模块：常量 / set / read（TTL）/ readTierConfig / clear / 512 会话 FIFO + 每 128 次写全量清扫 |
| `test-tier-command.mjs` | /tier 命令：解析 / 注册契约 / 查看 / 选择器 / 直接指定 / 继承 / 降级与真伪红线（含官方 `enabled:false` 白名单整体无效的 W4-04 用例）/ effort 透出（【Issue#7 W1】回执与查看显示 `provider/model · effort=XX`，无 effort 不显示缀） |

既有回归套件（`test.mjs` / `test-client.mjs` / `test-integration.mjs` / `test-contract.mjs` / `test-functional.mjs` / `test-late-service.mjs` / `test-concurrency-count.mjs`）在本波交付时全部通过；具体断言数以各套件实际输出为准。

## 8. 已知限制与后续项

1. **徽标显示命令路由（档位名不直接上徽标）**：【变更 2026-11-27 档位 UI 同步，见 §10】/tier 写下的条目已被徽标 UI 采纳并显示具体 provider/model；徽标菜单里仍以模型呈现，档位中文名（深度档/快速档）不单独展示。
2. **档位状态不跨重启**：`tier-state` 是纯内存模块级 Map（会话级，TTL 2 小时），宿主重启即清空；确认档位在重启后需要重新表态。（徽标宿主表里的命令条目会留存，`/tier inherit` 或用户在徽标上重选都会覆盖/删除它。）
3. **启发式匹配是词面的**：关键词正则只看 `provider/model` 字符串，不理解模型真实能力；白名单条目命名不含关键词且不止 1 条时 → `no-match` 诚实失败（宁可回退父路由，不猜）。
4. **显式配置不回退**：`config.tierPolicy` 配了某档且不在白名单 → `not-in-whitelist` 失败（不静默退回启发式）——用户需保证配置与白名单一致。
5. **standard 档不在第二问**：确认卡第二问只有强 / 快 / 指定；`standard` 目前是评分器域的档位，无用户确认入口。

## 9. /tier 会话级命令（2026-11-27 第三波：`lib/command.mjs`；【变更 2026-11-27 档位配置】语义已被 §11 取代）

> 【变更 2026-11-27 档位配置】本节描述的「切换当前档位」语义（recordConfirmedTier / 已切换到…档）已被 §11 的「编辑档位绑定」取代，保留作历史记录；现行行为以 §11 与 `lib/command.mjs` 源码为准。

确认卡是「派发前的表态」；`/tier` 把同一个表态变成会话内随时可用的命令。注册先例：`packages/fast/index.js:101-112`（`ctx.commands.register` + `input.hint` + `async handler({ agent, rawInput })`）。

### API（`lib/command.mjs`）

| 导出 | 说明 |
|---|---|
| `parseTierAction(rawInput)` | trim + 小写查别名表：`deep`/`深度`→deep、`standard`/`标准`→standard、`cheap`/`fast`/`浅度`/`快速`→cheap、`inherit`/`off`/`继承`→inherit、`status`/`状态`→status、`help`/`帮助`→help；**空输入→status**；未知/非字符串→`undefined` |
| `createTierCommandHandler(ctx, config)` | 返回 `async ({ agent, rawInput }) => ({ kind: success 或 error, text })`；全程 try/catch，异常折成 `切换档位失败：…` 的 error 回执 |
| `installTierCommand(ctx, config)` | `ctx.inject([commands], (injectedCtx) => injectedCtx.get(commands).register({ name: tier, description, input: { hint }, handler }))`；无 `ctx.inject` 的替身走 `ctx.get` 同步兜底；服务缺失静默、注册抛错 warn 一次、**绝不影响插件加载** |

### 行为表

| 输入 | 行为 | 失败语义 |
|---|---|---|
| `status`（空输入同） | `readConfirmedTier(sessionKeyOf(agent))`：有 → `当前档位：深度档 → provider/model（本会话，2 小时内有效）`；无 → `当前档位：未设置（继承徽标/父路由）`；确认时白名单无匹配（只记档位名）→ 如实注明沿用徽标/父路由，不编造路由 | — |
| `deep` / `standard` / `cheap` | `allowedRoutesOf(ctx, agent)` + `resolveTierRoute(tier, routes, config.tierPolicy ?? defaultTierPolicy())` → 成功 `recordConfirmedTier(sessionKeyOf(agent), tier, route)` 并回执 `已切换到…档：provider/model（当前会话，后续子代理委派生效；不改变主模型）` | 回执写明 reason（`bad-tier` / `no-whitelist` / `not-in-whitelist` / `no-match`）与白名单可用清单；**不记录、不改变当前档位** |
| `inherit` | `clearConfirmedTier(sessionKeyOf(agent))` → `已恢复继承（徽标/父路由）` | 对不存在的键安全空操作 |
| `help` / 未识别 | usage 文本（未识别带原文提示，kind:error） | — |

### 不变量（与确认卡同款）

- **同一条状态**：写的就是 `tier-state` 三件套（`recordConfirmedTier` / `readConfirmedTier` / `clearConfirmedTier`），TTL 2 小时、会话级内存；`inject.mjs` 的委派前注入对两个来源一视同仁。
- **失败不记录**：解析失败绝不写 tier-state —— 不把回退冒充成用户的选择。
- **白名单是边界**：路由解析只认本会话 `allowedRoutesOf`（纯读路径，P1-2），服务缺失降级为 `no-whitelist`。
- **计数契约不动**：不登记 `ctx.effect`、不新增 `ctx.on`，`test.mjs [44]` 的 apply effect 计数（=5）不变。
- **降级不炸**：`commands` 缺失静默跳过；`register` 抛错 `logger.warn` 一次；handler 内异常折成 error 回执。

### 测试

`test-tier-command.mjs`（47 条断言，零依赖 fake ctx：inject 捕获 + fake commands.register）：§1 别名表（9）、§2 注册契约（9，含真实 `apply` 接线）、§3 handler kind 契约（13）、§4 tier-state 真实读写（11）、§5 降级纪律（5）。`test-integration.mjs` §11/§14 文件集断言 17 → 18（【变更 2026-11-27 档位命令】）。

## 10. 徽标同步（2026-11-27 第四波：`lib/badge-sync.mjs`，【变更 2026-11-27 档位 UI 同步】）

/tier 切档后徽标还显示旧模型——两套真相并排矛盾，是本波要消灭的最后一处档位盲区。做法：命令把确认路由**写进 01 徽标的宿主会话表**，徽标 UI 已有的单向采纳机制（Host → 本地）随即把显示换成命令选的模型。

### 数据通道（三方契约）

- 宿主 settings namespace `subagent-route-badge` 的 `sessions` 键存 JSON 会话表；`/tier` 写入的条目形如 `{ provider, model, effort, tier, updatedBy: 'tier-command' }`；
- **01 徽标的采纳机制**（`client.js` 的 `hostTierRouteOf` + `form.subscribe(adopt)`）：只有 `updatedBy === 'tier-command'` 且 provider/model 非空的条目才被认领为「命令已替本会话定好路由」，快照每次变更都单向采纳到本地选择——01 自己写的条目（无 `updatedBy`）绝不会被当成外部命令覆盖用户选择；
- 02 自己的读取路径（`services.readUiSelection`）只取 provider/model/effort，多出来的 `tier` / `updatedBy` 键对它透明；
- 旧三键 `provider`/`model`/`effort` 每次随写空串哨兵（与 01 桥接 buildOps 同款、同键序），保证旧版徽标的「继承」语义不被污染。

### API（`lib/badge-sync.mjs`）

| 导出 | 说明 |
|---|---|
| `BADGE_NS` | `'subagent-route-badge'`——引用 `services.mjs` 的 `UI_SELECTION_NS`（test-contract §C2.4 单一来源纪律，lib/ 下不写第二份字面量） |
| `SESSIONS_CAP` | `64`：会话表上限，超出删最旧（插入序第一个 key） |
| `parseSessions(raw)` | 安全解析对象表；脏值（非字符串 / 非法 JSON / 数组 / null）→ `{}` |
| `mergeBadgeEntry(table, sessionKey, entry?)` | 删旧键后按需重插（重选移到表尾，淘汰的恰好是最久未更新的会话）；`entry=undefined` 只删本会话；返回新表（不原地修改） |
| `readBadgeSession(ctx, sessionKey)` | 读本会话徽标条目 → `{provider, model, reasoningEffort?, tier?}`；服务缺失 / 无 ns / 脏表 / 条目残缺 / 异常 → `undefined`（读不到不冒充任何结论） |
| `syncBadgeTier(ctx, sessionKey, route, tier)` | `describe()` 取 revision → 写 ops（三键哨兵 + 合并后的 sessions）→ `mutate(BADGE_NS, ops, revision)`；成功 `{ok:true}`，settings 缺失 / 无 ns / 抛错 → `{ok:false, reason}` |
| `clearBadgeTier(ctx, sessionKey)` | 同上但只删本会话条目（继承语义） |

### 命令接线（`lib/command.mjs`）

| 动作 | 行为 | 回执追加 |
|---|---|---|
| `deep` / `standard` / `cheap` | `recordConfirmedTier(sessionKey, tier, route, Date.now(), 'command')` 后调 `syncBadgeTier`（第五参 source='command'，与确认卡来源区分；lane C2 落地前该参被忽略） | 成功 `；徽标已同步`；失败 `；⚠ 徽标同步失败（reason），界面可能仍显示旧模型` |
| `inherit` | `clearConfirmedTier` 后调 `clearBadgeTier`（只删本会话） | 成功 `；徽标已同步恢复继承`；失败 `；徽标清除未生效（reason），界面可能仍显示命令写入的模型` |
| `status` | `readBadgeSession` 对照：徽标条目与 tier-state 路由的 provider/model 任一不同 → 追加 `；当前档位：已失效（徽标已改选 provider/model）`；读不到或一致 → 文案与改造前逐字相同 | （仅不一致时） |

不变式：徽标同步失败**不改变命令成败**（档位已记录成功，tier-state 不回滚）；回执的既有前缀逐字保留、只追加（与 PostToolDecision 第 5 条同款纪律）；settings 服务缺失 / 01 未装（无命名空间）/ mutate 冲突全部折成 `{ok:false, reason}`，绝不向命令通道冒泡。

### 测试

`test-badge-sync.mjs`（65 断言 = 既有 44 + §7 字段四件套 21）：§1 parseSessions 脏值重建（6）、§2 mergeBadgeEntry 删旧重插 / 重选移尾 / 64 上限 / 清除只删本会话 / 不原地修改（9）、§3 readBadgeSession 全路降级（8）、§4 syncBadgeTier ops 形状 / revision 透传 / 全路降级 / 端到端 64 上限 / 脏 JSON 重建（13）、§5 clearBadgeTier（6）、§6 常量契约（2）。

`test-tier-command.mjs` §6（26 断言，【变更 2026-11-27 档位 UI 同步】新增；§3.7 inherit 全文断言按新回执改写为前缀断言）：fake settings（describe + mutate 回写）驱动 /tier deep → 徽标表出现 `updatedBy='tier-command'` 条目、重选移尾、inherit 删条目、status 失效提示、settings 缺失 / mutate 抛错时命令仍成功且回执如实写失败。

`test-integration.mjs` §11/§14 文件集断言 18 → 19（【变更 2026-11-27 档位 UI 同步】；badge-sync.mjs 排序在 completion.mjs 前）。

## 11. /tier 编辑档位绑定（2026-11-27 第五波：【变更 2026-11-27 档位配置】，`lib/tier-config.mjs` + 命令重写）

【变更 2026-11-27 档位配置】/tier 的语义从「切换当前档位」改为「**编辑各档位绑定的模型**」：深度思考 / 标准 / 快速 三档各自绑定到官方白名单里的一条具体路由，确认卡第二问解析该档位时优先采用这层绑定（`resolveModelTierOf` 经 `readTierConfig` 合并，见 §6 的合并序 `{ ...默认策略, ...会话绑定 }`）。**绝不切换当前会话模型**：不写 `tier-state` 的当前档位，不写徽标条目的 provider/model/effort（当前选择）——两个「绝不」由 test-tier-command §7.7/§7.8 红线断言钉死。

### tier-config API（`lib/tier-config.mjs`，纯内存 / 零依赖 / 零 I/O）

| 导出 | 说明 |
|---|---|
| `DEFAULT_TIER_CONFIG_TTL_MS` | 2 小时（`2 * 60 * 60 * 1000`，与 tier-state 同量级） |
| `setTierBinding(sessionKey, tier, route, now?)` | 记录 `{tier: {route, at}}`；重复覆盖（后写赢）；route 浅拷贝并冻结；sessionKey / 档位名 / route 形状非法 → undefined 不记录 |
| `readTierBinding(sessionKey, tier, now?)` | 单档读取；过期（now − at > TTL，严格大于）即回收该条并返回 undefined |
| `readTierConfig(sessionKey, now?)` | 全量读取，只含未过期项；无绑定 → undefined；返回新对象（route 冻结） |
| `clearTierBinding(sessionKey, tier?, now?)` | tier 省略 = 清全部三档；给定档位只清该档；安全空操作 |
| `__resetTierConfig()` | 清空全部，**仅供测试** |

### 命令行为表（`lib/command.mjs` 重写）

| 输入 | 行为 | 回执 |
|---|---|---|
| `/tier` / `查看` / `status` / 空输入 | 显示三档当前绑定（未绑定写「未设置（继承主代理）」；已绑定行按 `provider/model · effort=XX` 显示，白名单条目未配 effort 时只显示 `provider/model`） | success |
| `/tier 深度`（deep/深度；standard/标准；cheap/fast/快速 同理） | 无第二参数 → 弹官方白名单选择器（`askWithDeadline` + `ASK_TIMEOUT_MS`；选项 = 「继承主代理（不指定）」在首位 + 白名单逐条，label 为 `provider/model · effort=XX`） | 选中 → `「深度思考档」已绑定：provider/model（本会话，不改变当前模型）`（白名单条目带 effort 时写作 `provider/model · effort=XX`）；选「继承主代理」→ `已清除深度思考档绑定（继承主代理）` |
| `/tier 深度 provider/model` | 按**第一个 `/`** 分割；必须命中官方白名单，否则 error 列出可用清单 | 命中 → 绑定回执；不命中 → `未绑定、档位配置未更改` |
| `/tier 深度 继承`（`inherit`/`off` 作第二词） | 只清除该档（内存 + 徽标字段） | `已清除深度思考档绑定（继承主代理）` |
| `/tier 继承` | 清除全部三档（内存 + 徽标九键） | `已清除全部档位绑定（继承主代理）` |

- **官方白名单读取**（`officialRoutesOf`）：优先 `ctx.get('settings').describe()` 里 ns=`subagent-model-selection-settings` 的 `value.allowedModels`（与 01 徽标浏览器侧同一真相源）；不可用 / 为空 → `allowedRoutesOf(ctx, agent)`（会话投影 / 父路由回退）；都空 → `[]`（诚实降级）。
- **选择失败**（超时 / 无 userQuestions / 答复为空）→ kind:error：列出可用模型 + 提示 `/tier 深度 provider/model` 直接指定 + 「档位绑定未更改」，**绝不写 tier-config**。
- **双写**：绑定成功 → `setTierBinding`（状态源）+ `syncTierBinding`（徽标 tier* 字段镜像）；清除 → `clearTierBinding` + `clearTierBindingFields`。徽标失败不改变命令成败，回执追加 `；⚠ 徽标绑定同步失败（reason）`。
- **注册契约**：`name: 'tier'`、`description: '配置子代理各档位使用的模型（深度/标准/快速），从官方白名单选择'`、`input.hint: '深度 | 标准 | 快速 | 继承 | 查看'`（中文 hint）。旧英文参数（deep/standard/cheap/fast/inherit/status）保留为别名。
- **降级纪律不变**：commands 缺失静默、register 抛错 warn 一次、handler 异常折成 `档位操作失败：…` 的 error 回执、不登记 ctx.effect / 不新增 ctx.on。
- **effort 透出（【Issue#7 W1】）**：官方白名单条目可带 `effort`（思考强度）字段；`/tier` 绑定它时一并记入 tier-config 的 route 与徽标 `tier*Effort` 字段。回执、查看、选择器选项、可用清单统一按 `provider/model · effort=XX` 展示；条目未配 effort 时只显示 `provider/model`，不拼「effort=」空缀。**未指定 effort 时子代理跑模型默认思考强度**——绑定只记 provider/model，注入侧不传 `reasoning_effort`（这不是「低强度」，也不是命令层补的默认值）；只有绑定真的带 effort 时注入侧才透传（见 §5 优先级 2）。`/tier 深度 provider/model` 的输入形状仍只收 provider/model（effort 随白名单条目自动带入），所以用法提示里的「可直接指定」示例保持该形状。

### 徽标绑定字段四件套（`lib/badge-sync.mjs` 增量）

| 导出 | 说明 |
|---|---|
| `patchBadgeEntry(ctx, sessionKey, patch)` | 读 sessions 表 → 取本会话 entry（无则 `{}`）→ 合并 patch（值 null = 删除该字段）→ 保留 provider/model/effort 等既有字段 → mutate（旧三键哨兵 + sessions，键序不变）。返回 `{ok:true}\|{ok:false,reason}` |
| `syncTierBinding(ctx, sessionKey, tier, route)` | patch `{tier+'Provider': route.provider, tier+'Model': route.model, tier+'Effort': route.effort ?? ''}` |
| `clearTierBindingFields(ctx, sessionKey, tiers?)` | 删 tier+'Provider/Model/Effort'；tiers 省略 = 全三档 |
| `readTierBindings(ctx, sessionKey)` | 从 entry 的 tier* 字段读回 `{deep?, standard?, cheap?}`（脏字段跳过）；降级 → undefined |

### 测试

- `test-tier-config.mjs`（**45** 断言）：§1 常量与零依赖零 I/O（3）、§2 setTierBinding（11）、§3 readTierBinding TTL（7）、§4 readTierConfig（7）、§5 clear（6）、§6/§7 清场与会话隔离（5）、§8 边界（512 FIFO / 清扫 / 三份常量一致性）。
- `test-tier-command.mjs`（**93** 断言）：§1 parseTierAction（11）、§2 注册契约（7）、§3 查看（5）、§4 选择器（14）、§5 直接指定（7）、§6 继承（7）、§7 降级与真伪红线（15 + W4-04 enabled:false 2 条）、§8 徽标绑定读取（14）、§9 effort 透出（11，【Issue#7 W1】回执 / 查看 / 选择器 / 可用清单 / 用法提示）。
- `test-badge-sync.mjs`（65 断言 = 既有 44 + 新增 §7.1–§7.21）：字段四件套的行为 / 哨兵 / 脏值 / 降级。
- `test-integration.mjs` §11/§14 文件集断言 20 → 21（【变更 2026-11-27 档位配置】/ plan-first 增模块；当前 lib/ 共 21 个源文件，测试按实际文件集核对）。

## 12. plan-first 并发闸（2026-11-27：【变更 2026-11-27 plan-first】，`lib/plan-gate.mjs`）

并发确认卡（§6 的第二问、以及 §9-§11 的档位绑定消费点）现在多了一道**官方 plan mode 前置闸**：并发必须先计划、计划经官方 Plan review 批准后才放行。

### 流程（宿主装有 `@deepseek-ai/dsh-plan-mode` 时）

1. 模型调 `suggest_concurrency`（默认 ask:true）→ `ctx.get('planMode')` 可用且无计划批准：
   - 未在计划模式 → `notePlanIntent` 记录计划意图（含 `display.recConcurrency` 推荐路数）+ `planMode.set(agent, true)`，返回「已进入计划模式」引导文案（目标 / 拆分 / 每路执行者 / 每路写入范围 / 验收），其中「每路执行者」须同时写明每路模型档（provider/model/effort；未写明按 tier 绑定档执行）；
   - 已在计划模式（`active` / `pending`）→ 返回「请先完成计划并用 `exit_plan_mode` 提交审核」，不弹卡。
2. 模型调官方 `exit_plan_mode` 提交 → `installPlanGate`（`lib/index.js` 接线，`tools/execute` 瀑布监听）在提交成功后写计划批准：**路数按优先级取显式路数 > 显式串行/单路 > 计划结构推断**（`inferLanesFromPlan` 覆盖「并发 N 路」「N 路并发」「第一波 N 个」等；无显式/串行语义时按计划结构推断——须有「计划结构：」段且阶段标注并发，按该阶段 DAG 源节点数、多阶段取最大不累加，`lanesSource='structure'` 如实标注、不冒充用户明示）；显式串行/单路 → 1 路且不解锁；**显式或结构推断 ≥ 2 时**顺带 `markConcurrencyConfirmed(agent, lanes)`——既有并发闸按该上限放行（与 §6 台账 / §5 注入共用 gate.mjs 同一张确认表）；推断不出或推断为 1 → 按 1 路保守执行、不授权（推荐值只提示）；串行计划会把既有确认只降不升地收紧到 1 路。intent 随即清空。
3. 用户在官方 Plan review 卡批准 → 官方置 `planMode` `active=false` → 模型再次调 `suggest_concurrency`：读到批准（`readPlanApproval`）→ `consumePlanApproval` 读后即焚 → 返回「计划已批准：按计划并发 N 路执行」+ 深度思考模型注（`readTierConfig` 的 deep 绑定，与 §11 配置同源）→ 不再弹旧卡，并发按计划路数执行。

### 纪律与降级

- `ask:false` 纯咨询永不触发计划模式（更早分支已返回）；一次批准只放行一轮并发；
- `lib/plan-gate.mjs` 纯内存、零 I/O、全入口 try/catch 静默；两个 Map 带 256 FIFO 上限，意图/批准 TTL 30 分钟；
- **旧宿主无 `planMode` 服务**（返回 undefined 或缺 `get`/`set`）→ 三支全跳过，降级为改造前的旧确认卡路径（行为逐字不变）；
- `installPlanGate` 的 disposer 并入 `index.js` 既有合并 effect；apply effect 计数契约（W4-26 后）：fakeCtx 6 / enabled:false 5 / 全服务 10（1.3.1 第三段提示 effect 后由 9 升至 10），由开发态探针 `scripts/effect-probe.mjs` 实测（测试脚本不在发布包，见历史归档）。

### 测试

`test-plan-gate.mjs`（**131** 断言，开发态套件；测试脚本不在发布包）：§1 意图记录 / 覆盖 / 非法输入 / 过期 / reset、§2 计划路数解析（中文多式 / 英文 / 无 / 非正数 / 串行语义优先）、§3 批准写入与读后即焚、§4 installPlanGate 行为表（显式路数优先 / 无 intent 默认 1 / 非 exit_plan_mode 直通 / 无会话键不写 / disposer 摘除 / 显式 ≥2 真实解锁 gate.mjs 并发闸）、§5 种子文本、§6 批准语义（approved===true / isError / 取消作废旧批准 / 解析不到一律 1 / 串行收紧）、§7 todo-gate 回归。`test-integration.mjs` §11/§14 文件集断言 20 → 21（plan-gate.mjs 排序在 messages.mjs 后、projection.mjs 前）。
