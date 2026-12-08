/**
 * /tier 档位绑定的会话级内存状态（零依赖 / 零 I/O）。
 *
 * 【变更 2026-11-27 档位配置】新增模块（lane T1）：/tier 的语义从「切换当前档位」
 * 改为「编辑各档位绑定的模型」——用户把某个档位（深度思考 / 标准 / 快速）绑定到
 * 官方白名单里的一条具体路由，之后确认卡第二问、注入等消费点在解析该档位时
 * 优先采用这层绑定。本模块只存「档位 → 路由」的绑定本身，**绝不**承载
 * 「当前会话用什么模型」：那是 tier-state（确认档位）与徽标（界面选择）的职责。
 *
 * 单一职责：把「用户经 /tier 写下的档位 → 路由绑定」按会话键存取：
 *   - lib/command.mjs（/tier 深度 provider/model 等）：写入口（setTierBinding / clearTierBinding）；
 *   - lib/tools.mjs 的 resolveModelTierOf / modelTierQuestionOf：唯一读取口
 *     （readTierConfig → 合并进档位策略，绑定优先于白名单关键词启发式）。
 *
 * 设计约束（与 tier-policy.mjs / tier-state.mjs 同款纪律）：
 *  1. 纯内存（模块级 Map）、零依赖（不 import 任何模块）、零 I/O（不读盘、不写盘、
 *     不碰 settings、不碰 ctx）—— 宿主重启即清空，属可接受的语义：档位绑定本就是
 *     会话内的一次配置；
 *  2. 只做「记录 / 读取（带 TTL）/ 清除」三件事，不做档位归一化、不做白名单校验
 *     （归一化在 command.parseTierAction，白名单命中判定在 tier-policy.resolveTierRoute）；
 *  3. 非法输入诚实降级：sessionKey 非空字符串才记录，档位名 / 路由形状不合法
 *     一律拒绝记录（返回 undefined），读不到 / 已过期一律 undefined，绝不臆造；
 *  4. route 做防御性浅拷贝并冻结：调用方在记录后改动自己手里的对象，
 *     不应改写已确认的绑定（配置结果是事实，不是可变引用）。
 */

/** 默认 TTL：2 小时。与 tier-state 的确认档位同量级（一次长会话内的有效窗口）。 */
export const DEFAULT_TIER_CONFIG_TTL_MS = 2 * 60 * 60 * 1000

/**
 * 合法档位名（与 tier-policy.TIER_IDS 一致；此处不 import，保持零依赖）。
 *
 * W4-23：三份 TIER 列表（tier-policy.TIER_IDS / 本文件 / command.mjs）过去无一致性断言，
 * 新增/改名档位时会静默分叉（/tier 认的档位与 policy 不认）。现在导出本副本，
 * 由 test-tier-config 的跨文件断言钉住「三份集合逐字一致」。
 */
export const TIER_NAMES = ['deep', 'standard', 'cheap']

/**
 * sessionKey → { deep: {route, at}, standard: {...}, cheap: {...} }。
 * 只存有绑定的档位；某档无绑定 = 键不存在（读回 undefined = 未绑定，继承缺省策略）。
 */
const tierConfigs = new Map()

/** 会话键容量上限（W4-22：模块级 Map 不得随 sessionKey churn 无界增长；B-I2-01：淘汰按最近写入序）。 */
const MAX_TIER_CONFIG_SESSIONS = 512
/** 全量过期清扫的写操作间隔（W4-22：过期回收不再只发生在「读同一个 key」时）。 */
const CONFIG_SWEEP_EVERY_N_WRITES = 128
/** 距上次清扫的写次数（用计数而非时钟：测试注入假 now 时仍然确定）。 */
let writesSinceSweep = 0

/**
 * W4-22：Map 边界维护（容量 LRU 上限 + 周期性全量过期清扫）。
 *
 * 旧行为：过期删除只在「读同一个 sessionKey」时发生 —— 长期运行的宿主遇到大量
 * 不同 sessionKey 且不再读取时，每条记录保留到进程结束（TTL 不主动清理），
 * 与项目对无界增长的既有纪律（gate 的 512 有界同款）不一致。
 *
 * B-I2-01：淘汰口径按「最近写入序」（LRU）—— 更新已有会话键时刷新其顺序（见
 * setTierBinding 的先删再设），容量上限 512 与超限淘汰一条的口径不变。
 *
 * @param {number} now 当前时刻（ms）
 */
function enforceTierConfigBounds(now) {
  // 1) 容量上限：Map 迭代序 = 最近写入序（更新已有键时先删再设刷新），
  //    超限淘汰最久未写入的会话键；容量上限与「超限只淘汰一条」口径不变。
  while (tierConfigs.size > MAX_TIER_CONFIG_SESSIONS) {
    const oldest = tierConfigs.keys().next()
    if (oldest.done) break
    tierConfigs.delete(oldest.value)
  }
  // 2) 周期性全量清扫：每 N 次写扫一遍所有会话的过期档位（清空的会话键一并回收）。
  writesSinceSweep += 1
  if (writesSinceSweep < CONFIG_SWEEP_EVERY_N_WRITES) return
  writesSinceSweep = 0
  for (const [sessionKey, config] of tierConfigs) {
    for (const tier of Object.keys(config)) {
      if (now - config[tier].at > DEFAULT_TIER_CONFIG_TTL_MS) delete config[tier]
    }
    if (Object.keys(config).length === 0) tierConfigs.delete(sessionKey)
  }
}

/**
 * 校验 route 形状：provider 与 model 均为非空字符串才合法。
 * effort 可选（字符串原样收下；空串 / 非字符串一律丢弃——空串 = 模型默认，
 * 与徽标侧 effort 空串哨兵同一语义，落盘时不该有「看起来有值其实是空」的键）。
 *
 * @param {unknown} route
 * @returns {{provider: string, model: string, effort?: string}|undefined}
 */
function normalizeRoute(route) {
  if (route === null || typeof route !== 'object' || Array.isArray(route)) return undefined
  const provider = route.provider
  const model = route.model
  if (typeof provider !== 'string' || provider.trim() === '') return undefined
  if (typeof model !== 'string' || model.trim() === '') return undefined
  const out = { provider, model }
  if (typeof route.effort === 'string' && route.effort !== '') out.effort = route.effort
  return out
}

/**
 * 记录一个会话某档位的绑定路由。重复记录**覆盖**（后写赢），并把该会话键
 * 刷新为「最近使用」位置（容量 LRU：更新已存在的会话键同样刷新淘汰顺序，
 * 避免 512 上限到达后淘汰刚更新的活跃会话）。
 *
 * @param {string} sessionKey 会话标识（sessionKeyOf 取得；空串 / 非字符串不记录）
 * @param {unknown} tier 档位名（'deep' | 'standard' | 'cheap'；非法档位不记录）
 * @param {{provider: string, model: string, effort?: string}} route 绑定的路由
 *   （须命中本会话官方白名单——校验在命令层，这里只做形状防御）
 * @param {number} [now=Date.now()] 记录时刻（ms，测试可注入固定时钟）
 * @returns {object|undefined} 实际写入的绑定（非法 sessionKey / 档位 / route → undefined）
 */
export function setTierBinding(sessionKey, tier, route, now = Date.now()) {
  if (typeof sessionKey !== 'string' || sessionKey === '') return undefined
  if (!TIER_NAMES.includes(tier)) return undefined
  const normalized = normalizeRoute(route)
  if (normalized === undefined) return undefined
  const config = tierConfigs.get(sessionKey) ?? {}
  config[tier] = { route: Object.freeze(normalized), at: now }
  // B-I2-01：先删再设 —— Map 对已存在键 set 不改变插入顺序；这里希望「最近写入」
  // 排到末尾，让容量淘汰真正最久未写入的会话（LRU 口径，与 gate-state 确认纪元同款写法）。
  tierConfigs.delete(sessionKey)
  tierConfigs.set(sessionKey, config)
  enforceTierConfigBounds(now)   // W4-22：写入是唯一增长口 → 在这里做容量/过期检查
  return config[tier]
}

/**
 * 读取一个会话某档位的绑定。不存在 / 已过期 / sessionKey 非法 / 档位非法 → undefined。
 *
 * 过期即回收：过期条目从该会话的配置里顺手删掉；整份配置删空后会话键一并回收。
 * W4-22 修正：这条「读时回收」只是**热路径顺手**，不能单独兜住长期 churn ——
 * 真正的边界由 enforceTierConfigBounds 在写侧保证（512 会话 LRU + 每 128 次写全量清扫）。
 *
 * @param {string} sessionKey
 * @param {unknown} tier 档位名（'deep' | 'standard' | 'cheap'）
 * @param {number} [now=Date.now()] 当前时刻（ms，测试可注入固定时钟）
 * @returns {{provider: string, model: string, effort?: string}|undefined}
 */
export function readTierBinding(sessionKey, tier, now = Date.now()) {
  if (typeof sessionKey !== 'string' || sessionKey === '') return undefined
  if (!TIER_NAMES.includes(tier)) return undefined
  const config = tierConfigs.get(sessionKey)
  if (config === undefined) return undefined
  const entry = config[tier]
  if (entry === undefined) return undefined
  if (now - entry.at > DEFAULT_TIER_CONFIG_TTL_MS) {
    delete config[tier]
    if (Object.keys(config).length === 0) tierConfigs.delete(sessionKey)
    return undefined
  }
  return entry.route
}

/**
 * 读取一个会话的全部档位绑定（只含未过期项）。
 *
 * @param {string} sessionKey
 * @param {number} [now=Date.now()] 当前时刻（ms，测试可注入固定时钟）
 * @returns {{deep?: {provider, model, effort?}, standard?: {...}, cheap?: {...}}|undefined}
 *   无任何未过期绑定 / sessionKey 非法 → undefined（调用方据此走纯缺省策略）；
 *   返回对象是**新对象**（删改它不影响模块状态），且每条 route 冻结。
 */
export function readTierConfig(sessionKey, now = Date.now()) {
  if (typeof sessionKey !== 'string' || sessionKey === '') return undefined
  const config = tierConfigs.get(sessionKey)
  if (config === undefined) return undefined
  const out = {}
  let expiredKeys = 0
  for (const tier of Object.keys(config)) {
    const entry = config[tier]
    if (now - entry.at > DEFAULT_TIER_CONFIG_TTL_MS) {
      delete config[tier]
      expiredKeys += 1
      continue
    }
    out[tier] = entry.route
  }
  if (expiredKeys > 0 && Object.keys(config).length === 0) tierConfigs.delete(sessionKey)
  return Object.keys(out).length === 0 ? undefined : out
}

/**
 * 清除一个会话的档位绑定。tier 省略 / undefined = 清全部三档；给定档位只清该档
 * （/tier 深度 继承 与 /tier 继承 的区别正在这里）。对不存在的键是安全空操作。
 *
 * @param {string} sessionKey
 * @param {unknown} [tier] 档位名；省略 = 清全部。非法档位名 → 空操作（不抛错）
 * @param {number} [_now=Date.now()] 保留时钟形参（与读写三件套形状一致；清除不判过期）
 */
export function clearTierBinding(sessionKey, tier, _now = Date.now()) {
  if (typeof sessionKey !== 'string' || sessionKey === '') return
  if (tier === undefined || tier === null) {
    tierConfigs.delete(sessionKey)
    return
  }
  if (!TIER_NAMES.includes(tier)) return
  const config = tierConfigs.get(sessionKey)
  if (config === undefined) return
  delete config[tier]
  if (Object.keys(config).length === 0) tierConfigs.delete(sessionKey)
}

/**
 * 清空全部档位绑定。**仅供测试**：生产代码没有任何「全撤」语义，
 * 误用会把其它会话的档位配置一起抹掉。
 */
export function __resetTierConfig() {
  tierConfigs.clear()
  writesSinceSweep = 0
}

/**
 * 当前存活的会话键数（**仅供测试/诊断**，W4-22 容量上限的行为断言用）。
 * @returns {number}
 */
export function __tierConfigSessionCount() {
  return tierConfigs.size
}
