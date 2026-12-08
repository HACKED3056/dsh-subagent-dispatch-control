/**
 * 徽标同步（【变更 2026-11-27 档位 UI 同步】新增模块）。
 *
 * 单一职责（W4-17 修正语义）：把 /tier 命令写下的**档位绑定**（deep / standard / cheap
 * → 一张具体路由）同步进 01-route-badge 的宿主 settings 会话表，让徽标 UI 的
 * 「深度思考代理模型」等二级菜单立即显示绑定结果。第四波的「切换当前档位」语义已废弃：
 * 本模块**不改变**会话当前使用的模型（当前选择 = 旧三键 provider/model/effort）。
 *
 * 【变更 2026-11-27 档位配置】/tier 改为「编辑各档位绑定的模型」后新增一组
 * 档位绑定字段 API（patchBadgeEntry / syncTierBinding / clearTierBindingFields /
 * readTierBindings）：它们只增删改本会话条目上的 deepProvider/deepModel/deepEffort、
 * standardProvider/…、cheapProvider/… 键，**绝不**写旧三键 provider/model/effort
 * （那是 01 徽标的「当前选择」）——「编辑档位绑定」与「切换当前模型」在字段层面隔离。
 *
 * 数据通道（与 01 桥接写入 / 02 readUiSelection 同一张表，三方契约）：
 *   - settings namespace `subagent-route-badge` 的 `sessions` 键存 JSON 会话表
 *     `{ [sessionId]: entry }`；本模块写的 entry 形如
 *     `{ provider, model, effort, tier, updatedBy: 'tier-command' }`；
 *   - 01 徽标 client（hostTierRouteOf）只认领 `updatedBy === 'tier-command'`
 *     且 provider/model 非空的条目，经 form.subscribe(adopt) 在快照每次变更时
 *     单向采纳到本地选择——这就是「徽标 UI 采纳机制」，本模块只负责把条目写对；
 *   - 02 自己的读取路径（services.readUiSelection）只取 provider/model/effort，
 *     多出来的 tier / updatedBy 键对它透明；
 *   - W4-28 修正：本模块**只写空串哨兵**、绝不写非空旧三键 —— badgeOpsOf 每次
 *     随写 provider='' / model='' / effort=''（与 01 buildOps 同款、同键序），
 *     让旧版徽标回到「继承」；非空旧三键（= 01 的当前选择）永不触碰。
 *
 * 设计约束（六条硬约束同款纪律）：
 *  1. 可选服务一律 ctx.get?.() + try/catch 静默降级（第 4 条）——settings 缺失 /
 *     badge 命名空间不存在 / describe·mutate 抛错一律折成 { ok:false, reason }，
 *     绝不向命令通道冒泡，更不能让 /tier 因为徽标没装而失败；
 *  2. 纯函数收口：parseSessions / mergeBadgeEntry 零依赖零 I/O（与 01 client 的
 *     mergeSessions 同一套语义：脏值重建、删旧再插、64 条上限淘汰最旧）。
 *     W4-17：触 ctx 的**不止**旧三 API —— 新四 API 里的 patchBadgeEntry /
 *     readTierBindings（及 syncTierBinding / clearTierBindingFields 的底层）同样读
 *     ctx.get('settings')。旧三 API（readBadgeSession / syncBadgeTier / clearBadgeTier）
 *     已无生产调用，标注 @deprecated（见各函数）。
 *  3. 会话表是**共享数据**：本模块只增删本会话条目，其它会话的条目原样保留；
 *     重建（脏 JSON）只发生在整张表已不可解析时——那时旧表已不可信，按空表写
 *     是唯一诚实的选项（与 01 侧同款）。
 */

import { UI_SELECTION_NS } from './services.mjs'

/**
 * 徽标宿主 settings 命名空间（与 01-route-badge client.js 的 NS 逐字一致）。
 *
 * 单一来源纪律（test-contract §C2.4）：02 的 lib/ 下该字面量只允许出现在
 * services.mjs（UI_SELECTION_NS）一处 —— 这里引用它，而不是再写一份副本。
 */
export const BADGE_NS = UI_SELECTION_NS

/** 会话表上限：超出删最旧（插入序第一个 key 即最旧，与 01 侧 SESSIONS_CAP 同值）。 */
export const SESSIONS_CAP = 64

/**
 * 安全解析 sessions JSON 会话表。脏值一律 → {}（空表）：
 * 非字符串 / 空串 / 非法 JSON / 数组 / null / 原始值都按「表为空」处理，
 * 绝不让一份坏数据把读写通道整个堵死（与 01 侧 mergeSessions 同款语义）。
 *
 * @param {unknown} raw descriptor.value.sessions（JSON 字符串或任何脏值）
 * @returns {Record<string, object>} 解析出的对象表；不可解析 → {}
 */
export function parseSessions(raw) {
  if (typeof raw !== 'string' || raw === '') return {}
  try {
    const parsed = JSON.parse(raw)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return parsed
  } catch {
    return {}
  }
}

/**
 * 会话表读-改-写：删除本会话旧键后按需重插（重选移到表尾），超出上限删最旧。
 *
 * - entry 为 undefined → 只删本会话条目（继承语义），其它会话原样保留；
 * - entry 为对象 → 先删后插：键移到表尾，让淘汰「第一个 key」删掉的恰好是
 *   **最久未更新**的会话（纯插入序会把刚重选的旧会话误淘汰，01 侧同款）；
 * - 超出 SESSIONS_CAP（64）条 → 从表头（最旧）开始删除；
 * - table 非对象（脏值）→ 按空表重建，绝不抛错。
 *
 * JSON 对象保持插入序（ES2015+）；条目键是 sessionId 字符串（session-xxx /
 * uuid 形状，非纯数字），不触发整数键的数值排序例外。
 *
 * @param {unknown} table 当前会话表（parseSessions 的产物或脏值）
 * @param {string} sessionKey 会话标识
 * @param {object|undefined} [entry] 要写入的本会话条目；undefined = 只删
 * @returns {Record<string, object>} 新表（输入不被原地修改）
 */
export function mergeBadgeEntry(table, sessionKey, entry) {
  const source = table !== null && typeof table === 'object' && !Array.isArray(table) ? table : {}
  const next = { ...source }
  if (typeof sessionKey === 'string' && sessionKey !== '') {
    delete next[sessionKey]
    if (entry !== null && typeof entry === 'object') {
      next[sessionKey] = entry
    }
  }
  const keys = Object.keys(next)
  const excess = keys.length - SESSIONS_CAP
  for (let index = 0; index < excess; index += 1) delete next[keys[index]]
  return next
}

/**
 * 读宿主会话表里**本会话**的徽标条目（status 对照用）。
 *
 * 返回形状与 services.readUiSelection 同款约定：
 *   - effort 非空 → 带 reasoningEffort；空串 / 缺失 → 省略（= 模型默认）；
 *   - tier 非空字符串 → 带 tier（/tier 写下的档位名），否则省略；
 *   - 服务缺失 / 无命名空间 / 脏表 / 条目残缺（provider 或 model 非非空字符串）/
 *     会话键非法 / 任何异常 → undefined（「读不到」不冒充任何结论）。
 *
 * @param {object} ctx cordis context（只做可选读取）
 * @param {string|undefined} sessionKey 会话标识（sessionKeyOf 取得）
 * @returns {Promise<{provider: string, model: string, reasoningEffort?: string, tier?: string}|undefined>}
 */
/** @deprecated W4-05：生产 0 引用（仅 test-badge-sync 覆盖）。按 docs/TIER-ROUTING.md 的
 *  绑定语义应读 readTierBindings；保留只为兼容旧调用方，勿在新代码使用。 */
export async function readBadgeSession(ctx, sessionKey) {
  try {
    if (typeof sessionKey !== 'string' || sessionKey === '') return undefined
    const settings = ctx?.get?.('settings')
    if (settings === undefined || settings === null || typeof settings.describe !== 'function') return undefined
    const descriptors = await settings.describe()
    if (!Array.isArray(descriptors)) return undefined
    const found = descriptors.find((descriptor) => descriptor?.ns === BADGE_NS)
    if (found === undefined) return undefined
    const table = parseSessions(found.value?.sessions)
    const entry = table[sessionKey]
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return undefined
    const provider = entry.provider
    const model = entry.model
    if (typeof provider !== 'string' || provider === '' || typeof model !== 'string' || model === '') {
      return undefined
    }
    const effort = entry.effort
    const tier = entry.tier
    return {
      provider,
      model,
      ...(typeof effort === 'string' && effort !== '' ? { reasoningEffort: effort } : {}),
      ...(typeof tier === 'string' && tier !== '' ? { tier } : {}),
    }
  } catch {
    return undefined
  }
}

/**
 * 构造与 01 桥接 buildOps 同款、同键序的写 ops：旧三键空串哨兵 + sessions 表。
 * （单点抽取：三键顺序 provider → model → effort → sessions 逐字对齐 01 侧，
 * 改名前先看 01 client.js 的 buildOps 与 test-contract.mjs §C5。）
 *
 * @param {Record<string, object>} nextTable mergeBadgeEntry 产物
 * @returns {Array<{op: 'set', path: string[], value: string}>}
 */
const badgeOpsOf = (nextTable) => [
  { op: 'set', path: ['provider'], value: '' },
  { op: 'set', path: ['model'], value: '' },
  { op: 'set', path: ['effort'], value: '' },
  { op: 'set', path: ['sessions'], value: JSON.stringify(nextTable) },
]

/**
 * 把 /tier 命令确认的档位路由写进宿主徽标会话表（深写入口）。
 *
 * 写入前经 describe() 取 descriptor.revision（乐观并发：徽标若在我们读表之后
 * 写过，mutate 会因 revision 不匹配抛错 → 折成 { ok:false, reason }，由命令
 * 回执如实告知「界面可能仍显示旧模型」，绝不静默假装同步成功）。
 *
 * @param {object} ctx cordis context
 * @param {string} sessionKey 会话标识
 * @param {{provider: string, model: string, effort?: string}} route 确认档位解析出的路由
 * @param {unknown} tier 档位 id（'deep'|'standard'|'cheap'）
 * @returns {Promise<{ok: true}|{ok: false, reason: string}>}
 */
/** @deprecated W4-05：生产 0 引用。**危险**：它写旧三键 provider/model/effort
 *  （即 01 的「当前选择」），与 /tier「不改变当前模型」的不变量冲突；
 *  新代码一律用 syncTierBinding（只写 tier* 绑定字段）。 */
export async function syncBadgeTier(ctx, sessionKey, route, tier) {
  try {
    const settings = ctx?.get?.('settings')
    if (settings === undefined || settings === null
      || typeof settings.describe !== 'function' || typeof settings.mutate !== 'function') {
      return { ok: false, reason: 'settings-unavailable' }
    }
    const descriptors = await settings.describe()
    if (!Array.isArray(descriptors)) return { ok: false, reason: 'settings-unavailable' }
    const descriptor = descriptors.find((item) => item?.ns === BADGE_NS)
    if (descriptor === undefined) return { ok: false, reason: 'badge-namespace-missing' }
    const table = parseSessions(descriptor.value?.sessions)
    const entry = {
      provider: route?.provider ?? '',
      model: route?.model ?? '',
      effort: route?.effort ?? '',
      tier,
      updatedBy: 'tier-command',
    }
    const ops = badgeOpsOf(mergeBadgeEntry(table, sessionKey, entry))
    await settings.mutate(BADGE_NS, ops, descriptor.revision)
    return { ok: true }
  } catch (error) {
    return { ok: false, reason: String(error?.message ?? error) }
  }
}

/**
 * 清除本会话的徽标条目（/tier inherit 恢复继承时调用；只删本会话，其它会话
 * 的条目原样保留）。失败语义与 syncBadgeTier 一致：折成 { ok:false, reason }。
 *
 * @param {object} ctx cordis context
 * @param {string} sessionKey 会话标识
 * @returns {Promise<{ok: true}|{ok: false, reason: string}>}
 */
/** @deprecated W4-05：生产 0 引用（仅 test-badge-sync 覆盖）；新代码用 clearTierBindingFields。 */
export async function clearBadgeTier(ctx, sessionKey) {
  try {
    const settings = ctx?.get?.('settings')
    if (settings === undefined || settings === null
      || typeof settings.describe !== 'function' || typeof settings.mutate !== 'function') {
      return { ok: false, reason: 'settings-unavailable' }
    }
    const descriptors = await settings.describe()
    if (!Array.isArray(descriptors)) return { ok: false, reason: 'settings-unavailable' }
    const descriptor = descriptors.find((item) => item?.ns === BADGE_NS)
    if (descriptor === undefined) return { ok: false, reason: 'badge-namespace-missing' }
    const table = parseSessions(descriptor.value?.sessions)
    const ops = badgeOpsOf(mergeBadgeEntry(table, sessionKey, undefined))
    await settings.mutate(BADGE_NS, ops, descriptor.revision)
    return { ok: true }
  } catch (error) {
    return { ok: false, reason: String(error?.message ?? error) }
  }
}

// ═══ 【变更 2026-11-27 档位配置】/tier 编辑档位绑定字段（会话表条目内的 tier* 键）═══
//
// /tier 的语义改为「编辑各档位绑定的模型」后，徽标宿主表的本会话条目上新增一组
// 档位绑定字段：deepProvider / deepModel / deepEffort、standardProvider / …、
// cheapProvider / …。它们与旧三键 provider/model/effort（**当前界面选择**）活在
// 同一个条目对象里，但语义互斥：本组 API 只增删改 tier* 绑定键，**绝不**写
// provider/model/effort —— 那三个键是 01 徽标的「当前选择」，写它们就等于替用户
// 切换了当前模型（/tier 明令禁止的事）。旧三键空串哨兵随 mutate 原样发出（01 侧
// buildOps 同款键序不变），但值恒为空串哨兵本身，不带任何命令写入的路由。

/** 三档绑定字段的键前缀（tier id 原样作前缀：deep/standard/cheap）。 */
const TIER_FIELD_PREFIXES = ['deep', 'standard', 'cheap']

/**
 * 【变更 2026-11-27 档位配置】读本会话条目上的档位绑定字段。
 * 纯函数：脏字段（类型不对 / 空串 / 缺失）一律按「未绑定」跳过，绝不编造。
 *
 * @param {object|undefined} entry 本会话条目（parseSessions 产物的一格）
 * @returns {{deep?: {provider, model, effort?}, standard?: {...}, cheap?: {...}}}
 *   只含「provider+model 都非空字符串」的档位；一个都没有 → {}。
 */
function tierFieldsOf(entry) {
  const out = {}
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return out
  for (const prefix of TIER_FIELD_PREFIXES) {
    const provider = entry[prefix + 'Provider']
    const model = entry[prefix + 'Model']
    if (typeof provider !== 'string' || provider === '' || typeof model !== 'string' || model === '') continue
    const effort = entry[prefix + 'Effort']
    out[prefix] = { provider, model, ...(typeof effort === 'string' && effort !== '' ? { effort } : {}) }
  }
  return out
}

/**
 * 【变更 2026-11-27 档位配置】对宿主徽标会话表里**本会话条目**做一次字段级合并写。
 *
 * 语义（纯读-改-写，绝不发明第二张表）：
 *   ① describe() 取徽标 descriptor（revision 乐观并发，与 syncBadgeTier 同款）；
 *   ② 取本会话现有 entry（没有 → {} 从零起，其它会话条目原样保留）；
 *   ③ 把 patch 逐键合并进 entry：值为 null → 删除该字段；否则原样赋值——
 *      既有字段（provider/model/effort/tier/updatedBy/…）不碰的**原样保留**；
 *   ④ mutate（旧三键哨兵 + sessions 表，键序与 01 桥接逐字一致）。
 *
 * 失败语义与 syncBadgeTier 完全一致：settings 缺失 / 无 ns / mutate 抛错（含
 * revision 冲突）一律折成 { ok:false, reason }，绝不向命令通道冒泡。
 *
 * @param {object} ctx cordis context
 * @param {string} sessionKey 会话标识
 * @param {Record<string, unknown>} patch 字段级补丁（null = 删除该字段）
 * @returns {Promise<{ok: true}|{ok: false, reason: string}>}
 */
export async function patchBadgeEntry(ctx, sessionKey, patch) {
  try {
    if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) {
      return { ok: false, reason: 'bad-patch' }
    }
    const settings = ctx?.get?.('settings')
    if (settings === undefined || settings === null
      || typeof settings.describe !== 'function' || typeof settings.mutate !== 'function') {
      return { ok: false, reason: 'settings-unavailable' }
    }
    const descriptors = await settings.describe()
    if (!Array.isArray(descriptors)) return { ok: false, reason: 'settings-unavailable' }
    const descriptor = descriptors.find((item) => item?.ns === BADGE_NS)
    if (descriptor === undefined) return { ok: false, reason: 'badge-namespace-missing' }
    const table = parseSessions(descriptor.value?.sessions)
    const existing = table[sessionKey]
    const entry = existing !== null && typeof existing === 'object' && !Array.isArray(existing)
      ? { ...existing }
      : {}
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) delete entry[key]
      else entry[key] = value
    }
    const ops = badgeOpsOf(mergeBadgeEntry(table, sessionKey, entry))
    await settings.mutate(BADGE_NS, ops, descriptor.revision)
    return { ok: true }
  } catch (error) {
    return { ok: false, reason: String(error?.message ?? error) }
  }
}

/**
 * 【变更 2026-11-27 档位配置】把一个档位的绑定路由写成本会话条目上的 tier* 字段。
 * 只写 tier+'Provider/Model/Effort' 三个键（effort 缺省写空串哨兵 = 模型默认），
 * 绝不触碰 provider/model/effort（当前选择）。通道是 patchBadgeEntry。
 *
 * @param {object} ctx cordis context
 * @param {string} sessionKey 会话标识
 * @param {unknown} tier 档位 id（'deep'|'standard'|'cheap'）
 * @param {{provider: string, model: string, effort?: string}} route 绑定的路由
 * @returns {Promise<{ok: true}|{ok: false, reason: string}>}
 *   非法 / 缺失 tier → { ok:false, reason:'bad-tier' }，**不写徽标表**（B2 模块自身防线）
 */
export async function syncTierBinding(ctx, sessionKey, tier, route) {
  // 【A 类修复批次 W3 · B2】模块自身防线：tier 必须是三档之一。
  // 旧实现 String(tier) 裸拼前缀：undefined → 写入 undefinedProvider/undefinedModel/
  // undefinedEffort 三个脏字段污染本会话徽标条目（生产调用点 /tier 有上游校验，故无现症；
  // 但模块不该依赖调用方）。非法 tier 一律拒绝且不触达 settings：先校验、后写。
  if (!TIER_FIELD_PREFIXES.includes(tier)) return { ok: false, reason: 'bad-tier' }
  return patchBadgeEntry(ctx, sessionKey, {
    [String(tier) + 'Provider']: route?.provider ?? '',
    [String(tier) + 'Model']: route?.model ?? '',
    [String(tier) + 'Effort']: route?.effort ?? '',
  })
}

/**
 * 【变更 2026-11-27 档位配置】删除本会话条目上给定档位的 tier* 绑定字段。
 * tiers 省略 = 清全部三档（/tier 继承）；给定子集只清对应字段（/tier 深度 继承）。
 *
 * @param {object} ctx cordis context
 * @param {string} sessionKey 会话标识
 * @param {Array<'deep'|'standard'|'cheap'>} [tiers=[]] 要清的档位；空 = 全部三档
 * @returns {Promise<{ok: true}|{ok: false, reason: string}>}
 */
export async function clearTierBindingFields(ctx, sessionKey, tiers = []) {
  const list = Array.isArray(tiers) && tiers.length > 0 ? tiers : TIER_FIELD_PREFIXES
  const patch = {}
  for (const tier of list) {
    patch[String(tier) + 'Provider'] = null
    patch[String(tier) + 'Model'] = null
    patch[String(tier) + 'Effort'] = null
  }
  return patchBadgeEntry(ctx, sessionKey, patch)
}

/**
 * 【变更 2026-11-27 档位配置】读本会话条目上的全部档位绑定（查看用，只读不写）。
 *
 * @param {object} ctx cordis context
 * @param {string} sessionKey 会话标识
 * @returns {Promise<{deep?: {provider, model, effort?}, standard?: {...}, cheap?: {...}}|undefined>}
 *   settings 缺失 / 无 ns / 脏表 / 会话键非法 / 异常 → undefined（读不到不冒充结论）；
 *   条目为脏非对象（数组 / null / 原始值）→ undefined（B3：与 readBadgeSession 脏条目光径一致）；
 *   条目缺失或存在但一个绑定都没有 → {}（空对象 = 「条目在、绑定未设置」，与 undefined 区分）。
 */
export async function readTierBindings(ctx, sessionKey) {
  try {
    if (typeof sessionKey !== 'string' || sessionKey === '') return undefined
    const settings = ctx?.get?.('settings')
    if (settings === undefined || settings === null || typeof settings.describe !== 'function') return undefined
    const descriptors = await settings.describe()
    if (!Array.isArray(descriptors)) return undefined
    const found = descriptors.find((descriptor) => descriptor?.ns === BADGE_NS)
    if (found === undefined) return undefined
    const table = parseSessions(found.value?.sessions)
    const entry = table[sessionKey]
    // 【A 类修复批次 W3 · B3】脏条目校验：条目存在但不是普通对象（数组 / null / 原始值）
    // → 按「读不到」返回 undefined，与 readBadgeSession 的脏条目判据（L133）逐字同款；
    // 绝不把数组展开成 {} 冒充「条目在、绑定未设置」。条目缺失（undefined）仍返回 {}
    // （既有语义：tierFieldsOf(undefined) = {}，test-badge-sync §7.19 钉住）。
    if (entry !== undefined && (entry === null || typeof entry !== 'object' || Array.isArray(entry))) {
      return undefined
    }
    return tierFieldsOf(entry)
  } catch {
    return undefined
  }
}
