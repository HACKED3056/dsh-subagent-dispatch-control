/**
 * 档位策略核心模块（纯函数 / 零依赖 / 零 I/O）。
 *
 * 单一职责：把「模型档位」这一概念收口成一套**可复用、无副作用**的纯函数，
 * 供确认卡、报告、注入等调用点共用，避免各处各写一份标签/白名单匹配逻辑而漂移。
 *
 * 设计约束（与项目既有纪律一致）：
 *  1. 纯函数、零依赖（不 import 任何模块）、零 I/O —— 可直接被任何模块单向依赖；
 *  2. 只做「档位 → 标签/描述/路由」的确定性推导，不读 ctx、不碰网络、不读盘；
 *  3. 未知输入一律**诚实降级**（返回 undefined / '' / 明确 reason），绝不臆造。
 */

/** 三个档位 id，顺序固定（深 → 标准 → 快）。 */
export const TIER_IDS = Object.freeze(['deep', 'standard', 'cheap'])

/** 档位 id → 中文标签（唯一文案源）。 */
export const TIER_LABELS = Object.freeze({
  deep: '深度档',
  standard: '标准档',
  cheap: '便宜快速档',
})

/**
 * 档位 id → 中文描述（面向用户的一句话解释）。
 * @internal W4-13：生产 lib 内 0 消费（仅测试/文档引用）；保留为测试缝，勿在新生产路径依赖。
 */
export const TIER_DESCRIPTIONS = Object.freeze({
  deep: '更仔细、更慢、更贵',
  standard: '均衡，够用就好',
  cheap: '便宜快，适合机械操作型',
})

/** deep 档启发式关键词（优先匹配）。 */
const DEEP_PATTERN = /glm|pro|max|opus|sonnet|thinking|reason/i

/** cheap 档启发式关键词（优先匹配）。 */
const CHEAP_PATTERN = /flash|mini|fast|lite|haiku|small/i

/**
 * 归一化档位输入：trim + 小写；未知/非字符串 → undefined。
 *
 * @param {unknown} value
 * @returns {'deep'|'standard'|'cheap'|undefined}
 */
export function normalizeTier(value) {
  if (typeof value !== 'string') return undefined
  const normalized = value.trim().toLowerCase()
  return TIER_IDS.includes(normalized) ? normalized : undefined
}

/**
 * 取档位中文标签：已知档位 → 对应标签；未知 → ''（诚实降级，不臆造）。
 *
 * @internal W4-13：生产 lib 内 0 消费（messages.tierLabel 是生产入口；本函数仅测试引用）。
 * @param {unknown} value
 * @returns {string}
 */
export function tierLabelOf(value) {
  const tier = normalizeTier(value)
  return tier === undefined ? '' : TIER_LABELS[tier]
}

/**
 * 默认档位策略：三档均为空配置（provider / model / effort 都是空串）。
 * 每次调用返回**全新对象**（调用方可安全修改，不影响下一次）。
 *
 * @returns {{deep: {provider: string, model: string, effort: string}, standard: {provider: string, model: string, effort: string}, cheap: {provider: string, model: string, effort: string}}}
 */
export function defaultTierPolicy() {
  return {
    deep: { provider: '', model: '', effort: '' },
    standard: { provider: '', model: '', effort: '' },
    cheap: { provider: '', model: '', effort: '' },
  }
}

/** 非空字符串判定（trim 后非空）。 */
const isNonEmptyString = (value) => typeof value === 'string' && value.trim() !== ''

/** 路由 → 'provider/model'（available 展示用）。 */
const combinedOf = (route) => `${route.provider}/${route.model}`

/**
 * 由白名单条目构造返回 route（effort 非空才带上）。
 *
 * @param {{provider: string, model: string, effort?: string}} route
 * @param {unknown} [effort]
 * @returns {{provider: string, model: string, effort?: string}}
 */
const routeOf = (route, effort) => {
  const out = { provider: route.provider, model: route.model }
  if (isNonEmptyString(effort)) out.effort = effort
  return out
}

/**
 * 把某个档位解析成白名单里的一条具体路由。
 *
 * 解析顺序：
 *  ① 显式配置优先：`policy[tier]` 同时有非空 provider + model → 必须在 allowedRoutes 里
 *     **精确命中**，否则 `not-in-whitelist`（不会偷偷退回启发式，避免用户配置被静默忽略）；
 *  ② 无显式配置 → 关键词启发式：
 *     deep 优先 /glm|pro|max|opus|sonnet|thinking|reason/i；
 *     cheap 优先 /flash|mini|fast|lite|haiku|small/i；
 *     standard 优先「非 deep 非 cheap」的平衡项；多条匹配取第一条；
 *  ③ 启发式无匹配且白名单**只有 1 条** → 用该条；
 *  ④ 否则 `no-match`。
 *
 * @param {unknown} tier 档位（会先 normalizeTier）
 * @param {Array<{provider: string, model: string, effort?: string}>} allowedRoutes 白名单路由
 * @param {object} policy 档位策略（可缺省）
 * @returns {{ok: true, route: {provider: string, model: string, effort?: string}}
 *   | {ok: false, reason: 'bad-tier'|'no-whitelist'|'not-in-whitelist'|'no-match', available: string[]}}
 */
export function resolveTierRoute(tier, allowedRoutes, policy) {
  const routes = (Array.isArray(allowedRoutes) ? allowedRoutes : [])
    .filter((route) => route !== null && typeof route === 'object'
      && typeof route.provider === 'string'
      && typeof route.model === 'string')
  const available = routes.map(combinedOf)

  // 档位非法 → bad-tier（available 仍如实回传，便于调用方展示可选范围）
  const normalizedTier = normalizeTier(tier)
  if (normalizedTier === undefined) {
    return { ok: false, reason: 'bad-tier', available }
  }

  // 无白名单 → no-whitelist
  if (routes.length === 0) {
    return { ok: false, reason: 'no-whitelist', available }
  }

  const policyTable = policy !== null && typeof policy === 'object' ? policy : {}
  const rawEntry = policyTable[normalizedTier]
  const entry = rawEntry !== null && typeof rawEntry === 'object' ? rawEntry : {}

  // ① 显式配置：provider + model 都非空 → 必须精确命中
  if (isNonEmptyString(entry.provider) && isNonEmptyString(entry.model)) {
    const hit = routes.find((route) => route.provider === entry.provider && route.model === entry.model)
    if (hit === undefined) {
      return { ok: false, reason: 'not-in-whitelist', available }
    }
    return { ok: true, route: routeOf(hit, entry.effort) }
  }

  // ② 关键词启发式
  let matched
  if (normalizedTier === 'deep') {
    matched = routes.find((route) => DEEP_PATTERN.test(combinedOf(route)))
  } else if (normalizedTier === 'cheap') {
    matched = routes.find((route) => CHEAP_PATTERN.test(combinedOf(route)))
  } else {
    matched = routes.find((route) => !DEEP_PATTERN.test(combinedOf(route)) && !CHEAP_PATTERN.test(combinedOf(route)))
  }

  if (matched !== undefined) {
    return { ok: true, route: routeOf(matched, matched.effort) }
  }

  // ③ 无匹配但白名单只有 1 条 → 用该条
  if (routes.length === 1) {
    return { ok: true, route: routeOf(routes[0], routes[0].effort) }
  }

  // ④ 无匹配
  return { ok: false, reason: 'no-match', available }
}
