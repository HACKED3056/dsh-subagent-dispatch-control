/**
 * 已确认档位的纯内存会话状态（零依赖 / 零 I/O）。
 *
 * 单一职责：把「用户在确认卡里选定的档位（及其解析出的路由）」按会话键存取，
 * 供 inject.mjs 在委派前读取，作为路由注入的第二优先级来源
 * （显式参数 > 确认档位 > 界面选择 > 继承 —— 决策全在 resolveEffectiveRoute）。
 *
 * 2026-11-27 命令同步 UI：记录新增 source 字段（'card'=确认卡，缺省；'command'=/tier 命令）。
 * 「命令档位是否要让位给之后的徽标手动改选」不在本模块判定 —— 决策全在
 * route.resolveEffectiveRoute（source='command' + 界面改选不同路由 → 跳过档位）。
 *
 * 设计约束（与 tier-policy.mjs 同款纪律）：
 *  1. 纯内存（模块级 Map）、零依赖（不 import 任何模块）、零 I/O（不读盘、不写盘、
 *     不碰 settings）—— 宿主重启即清空，属可接受的语义：档位确认本就是会话内的一次表态；
 *  2. 只做「记录 / 读取（带 TTL）/ 清除」三件事，不做档位归一化、不做白名单校验
 *     （解析与命中判定在 tier-policy.resolveTierRoute 与 route.resolveEffectiveRoute）；
 *  3. 非法输入诚实降级：sessionKey 非空字符串才记录，读不到 / 已过期一律 undefined，
 *     绝不臆造一条「默认档位」。
 */

/** 默认 TTL：2 小时。与一次长会话里「确认卡选完 → 派发」的有效窗口同量级。 */
export const DEFAULT_TIER_TTL_MS = 2 * 60 * 60 * 1000

/** sessionKey → { tier, route: {provider, model, effort?}|undefined, at, source }。 */
const confirmedTiers = new Map()

/** 会话键容量上限（W4-22：与 tier-config / gate 的 512 有界纪律同款；B-I2-01：淘汰按最近写入序）。 */
const MAX_TIER_STATE_SESSIONS = 512
/** 全量过期清扫的写操作间隔（W4-22：过期回收不再只发生在「读同一个 key」时）。 */
const TIER_STATE_SWEEP_EVERY_N_WRITES = 128
/** 距上次清扫的写次数（用计数而非时钟：测试注入假 now 时仍然确定）。 */
let writesSinceSweep = 0

/**
 * W4-22：Map 边界维护（容量 LRU 上限 + 周期性全量过期清扫）。
 *
 * 旧行为：过期条目只在「读同一个 sessionKey」时删除 —— 大量不同会话键且不再读取时，
 * 每条记录保留到进程结束。这里在唯一增长口（recordConfirmedTier）做与 tier-config 同款兜底。
 *
 * B-I2-01：淘汰口径按「最近写入序」（LRU）—— 更新已有会话键时刷新其顺序（见
 * recordConfirmedTier 的先删再设），容量上限 512 与超限淘汰一条的口径不变。
 *
 * @param {number} now 当前时刻（ms）
 */
function enforceTierStateBounds(now) {
  while (confirmedTiers.size > MAX_TIER_STATE_SESSIONS) {
    const oldest = confirmedTiers.keys().next()
    if (oldest.done) break
    confirmedTiers.delete(oldest.value)
  }
  writesSinceSweep += 1
  if (writesSinceSweep < TIER_STATE_SWEEP_EVERY_N_WRITES) return
  writesSinceSweep = 0
  for (const [sessionKey, record] of confirmedTiers) {
    if (now - record.at > DEFAULT_TIER_TTL_MS) confirmedTiers.delete(sessionKey)
  }
}

/**
 * 记录一个会话的已确认档位。重复记录**覆盖**（后写赢），并把该会话键刷新为
 * 「最近使用」位置（容量 LRU：更新已存在的会话键同样刷新淘汰顺序，避免 512
 * 上限到达后淘汰刚更新的活跃会话）。
 *
 * route 做防御性浅拷贝并冻结：调用方在记录后改动自己手里的对象，
 * 不应改写已确认的状态（确认结果是事实，不是可变引用）。
 *
 * @param {string} sessionKey 会话标识（sessionKeyOf 取得；空串 / 非字符串不记录）
 * @param {unknown} tier 档位 id（'deep'|'standard'|'cheap'，按调用方传入原样记录）
 * @param {{provider: string, model: string, effort?: string}|undefined} [route]
 *   确认时解析出的路由（tier-policy.resolveTierRoute 的产物）；非对象按 undefined 记录
 * @param {number} [now=Date.now()] 记录时刻（ms，测试可注入固定时钟）
 * @param {string} [source='card'] 记录来源：'card'=确认卡（缺省）/ 'command'=/tier 命令。
 *   原样记录不校验（与 tier 字段同纪律）；route.resolveEffectiveRoute 用它判定
 *   「命令档位是否要让位给之后的徽标改选」
 * @returns {object|undefined} 实际写入的记录（sessionKey 非法时 undefined）
 */
export function recordConfirmedTier(sessionKey, tier, route, now = Date.now(), source = 'card') {
  if (typeof sessionKey !== 'string' || sessionKey === '') return undefined
  const record = Object.freeze({
    tier,
    route: route !== null && typeof route === 'object' ? Object.freeze({ ...route }) : undefined,
    at: now,
    source,
  })
  // B-I2-01：先删再设 —— Map 对已存在键 set 不改变插入顺序；这里希望「最近写入」
  // 排到末尾，让容量淘汰真正最久未写入的会话（LRU 口径，与 tier-config 同款）。
  confirmedTiers.delete(sessionKey)
  confirmedTiers.set(sessionKey, record)
  enforceTierStateBounds(now)   // W4-22：容量/过期边界（唯一增长口）
  return record
}

/**
 * 读取一个会话的已确认档位。不存在 / 已过期 / sessionKey 非法 → undefined。
 *
 * 过期即回收：读路径顺手删掉过期条目。W4-22 修正：这只兜住「读到的 key」；
 * 全局边界（512 LRU + 每 128 次写全量清扫）在 recordConfirmedTier 一侧
 * 由 enforceTierStateBounds 保证，与 tier-config 同款。
 *
 * @param {string} sessionKey
 * @param {number} [now=Date.now()] 当前时刻（ms，测试可注入固定时钟）
 * @param {number} [ttlMs=DEFAULT_TIER_TTL_MS] 存活时长；非有限数值回退默认
 * @returns {{tier, route: {provider, model, effort?}|undefined, at, source}|undefined}
 */
export function readConfirmedTier(sessionKey, now = Date.now(), ttlMs = DEFAULT_TIER_TTL_MS) {
  if (typeof sessionKey !== 'string' || sessionKey === '') return undefined
  const record = confirmedTiers.get(sessionKey)
  if (record === undefined) return undefined
  const ttl = typeof ttlMs === 'number' && Number.isFinite(ttlMs) ? ttlMs : DEFAULT_TIER_TTL_MS
  if (now - record.at > ttl) {
    confirmedTiers.delete(sessionKey)
    return undefined
  }
  return record
}

/**
 * 清除一个会话的已确认档位（用户改选 / 显式撤销时调用）。
 * 对不存在的键是安全空操作，绝不抛错。
 *
 * @internal W4-13：当前生产代码 0 调用（/tier 走 tier-config 绑定语义，不清确认档位）；
 * 保留为测试缝/未来「撤销」语义入口，勿误认为现行主链路。
 * @param {string} sessionKey
 */
export function clearConfirmedTier(sessionKey) {
  if (typeof sessionKey !== 'string' || sessionKey === '') return
  confirmedTiers.delete(sessionKey)
}

/**
 * 清空全部已确认档位。**仅供测试**：生产代码没有任何「全撤」语义，
 * 误用会把其它会话的确认状态一起抹掉。
 */
export function __resetTierState() {
  confirmedTiers.clear()
  writesSinceSweep = 0
}

/**
 * 当前存活的会话键数（**仅供测试/诊断**，W4-22 容量上限的行为断言用）。
 * @returns {number}
 */
export function __tierStateSessionCount() {
  return confirmedTiers.size
}
