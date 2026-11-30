/**
 * test-tier-inject.mjs —— 确认档位状态（lib/tier-state.mjs）与档位注入
 * （route.resolveEffectiveRoute 的 tierSelection 优先级 + inject.mjs 接线）的单元测试。
 *
 * 覆盖：
 *  A. tier-state：记录 / 覆盖 / 过期 / 清除 / 非法输入 / 快照隔离 / __resetTierState /
 *     source 字段（缺省 'card'、显式 'command' 原样读回）；
 *  B. resolveEffectiveRoute：显式参数优先 / 档位白名单命中注入（source:'confirmed-tier'）/
 *     档位路由不在白名单 → 回退界面选择 / 无档位 → 界面选择照常 / 白名单缺省 → 继承 /
 *     档位压过界面选择 / effort 透传 / 形状非法的 tierSelection 诚实忽略 /
 *     source='command' 档位 vs 徽标改选（不同 → 界面胜出 / 相同 → 档位照常 / 'card' → 档位压过）；
 *  C. 注入接线（真实 installAutoRouteInjection + 最小 ctx 替身）：
 *     档位命中 → 参数真的被替换 / 正控制（界面选择）不受影响 / 档位路由不在白名单 → 不注入。
 *
 * 纪律：零依赖（只用 node:assert/strict），不启动 DSH、不读盘、不写盘、
 * 不碰 tools/gate；tier-state 是纯内存模块，各用例前后 __resetTierState 隔离，
 * C 组按序执行（共享同一份模块级状态，不能并发跑）。
 *
 * 运行：cd 02-team-preflight && node test/test-tier-inject.mjs
 */

import assert from 'node:assert/strict'
import {
  recordConfirmedTier,
  readConfirmedTier,
  clearConfirmedTier,
  __resetTierState,
} from '../lib/tier-state.mjs'
import { resolveEffectiveRoute, hasExplicitRouteArgs } from '../lib/route.mjs'
import { installPolicyProjection } from '../lib/projection.mjs'
import { installAutoRouteInjection, injectedExecutions } from '../lib/inject.mjs'

let passed = 0
const failures = []

/** 执行一条同步断言；失败记录下来继续跑（跑完再汇总，一次看全貌）。 */
function check(label, fn) {
  try {
    fn()
    passed += 1
  } catch (error) {
    failures.push({ label, error })
  }
}

/** 异步版 check（C 组专用）；调用点必须 await，保证共享的 tier-state 串行使用。 */
async function checkAsync(label, fn) {
  try {
    await fn()
    passed += 1
  } catch (error) {
    failures.push({ label, error })
  }
}

/* ─────────────────────────── A. tier-state ─────────────────────────── */

const T0 = 1_700_000_000_000
const DEFAULT_TTL = 2 * 60 * 60 * 1000
const ROUTE = { provider: 'magpie', model: 'auto/glm-5.3', effort: 'high' }
const ROUTE_NO_EFFORT = { provider: 'magpie', model: 'auto/deepseek-v4-flash' }

__resetTierState()

check('A1 记录后可按同键读回（tier/route/at 一致）', () => {
  recordConfirmedTier('sess-a', 'deep', ROUTE, T0)
  // 【变更】期望形状 +source:'card'：tier-state 记录新增 source 字段（2026-11-27，规格要求）
  assert.deepEqual(readConfirmedTier('sess-a', T0 + 1), { tier: 'deep', route: ROUTE, at: T0, source: 'card' })
})

check('A2 无 route 的记录：route 字段为 undefined（不臆造路由）', () => {
  recordConfirmedTier('sess-a2', 'cheap', undefined, T0)
  // 【变更】期望形状 +source:'card'（同 A1）
  assert.deepEqual(readConfirmedTier('sess-a2', T0 + 1), { tier: 'cheap', route: undefined, at: T0, source: 'card' })
})

check('A3 重复记录覆盖（后写赢，tier 与 at 都换成新值）', () => {
  recordConfirmedTier('sess-b', 'deep', ROUTE, T0)
  recordConfirmedTier('sess-b', 'cheap', ROUTE_NO_EFFORT, T0 + 100)
  // 【变更】期望形状 +source:'card'（同 A1）
  assert.deepEqual(readConfirmedTier('sess-b', T0 + 101), {
    tier: 'cheap',
    route: ROUTE_NO_EFFORT,
    at: T0 + 100,
    source: 'card',
  })
})

check('A4 未过 TTL 可读（边界：now - at == ttl 恰好可读）', () => {
  recordConfirmedTier('sess-c', 'standard', ROUTE, T0)
  assert.notEqual(readConfirmedTier('sess-c', T0 + DEFAULT_TTL), undefined)
})

check('A5 默认 TTL 2 小时：超过即过期返回 undefined', () => {
  recordConfirmedTier('sess-c', 'standard', ROUTE, T0)
  assert.equal(readConfirmedTier('sess-c', T0 + DEFAULT_TTL + 1), undefined)
})

check('A6 自定义 TTL 生效（ttlMs=0 → 下一刻即过期）', () => {
  recordConfirmedTier('sess-d', 'cheap', ROUTE, T0)
  assert.notEqual(readConfirmedTier('sess-d', T0, 0), undefined)
  assert.equal(readConfirmedTier('sess-d', T0 + 1, 0), undefined)
})

check('A7 ttlMs 非有限数值 → 回退默认 TTL（不把脏输入当「永不过期」）', () => {
  recordConfirmedTier('sess-e', 'cheap', ROUTE, T0)
  assert.notEqual(readConfirmedTier('sess-e', T0 + 10, NaN), undefined)
  assert.notEqual(readConfirmedTier('sess-e', T0 + 10, undefined), undefined)
  assert.equal(readConfirmedTier('sess-e', T0 + DEFAULT_TTL + 1, NaN), undefined)
})

check('A8 过期读取顺手回收：第二次同刻读取仍 undefined（条目已删）', () => {
  recordConfirmedTier('sess-f', 'deep', ROUTE, T0)
  assert.equal(readConfirmedTier('sess-f', T0 + DEFAULT_TTL + 1), undefined)
  assert.equal(readConfirmedTier('sess-f', T0 + 1), undefined)
})

check('A9 clearConfirmedTier 后读不到；对不存在的键是安全空操作', () => {
  recordConfirmedTier('sess-g', 'deep', ROUTE, T0)
  clearConfirmedTier('sess-g')
  assert.equal(readConfirmedTier('sess-g', T0 + 1), undefined)
  assert.doesNotThrow(() => clearConfirmedTier('sess-g'))
  assert.doesNotThrow(() => clearConfirmedTier('never-recorded'))
})

check('A10 会话隔离：一个会话的记录不影响另一个会话', () => {
  recordConfirmedTier('sess-h1', 'deep', ROUTE, T0)
  recordConfirmedTier('sess-h2', 'cheap', ROUTE_NO_EFFORT, T0)
  assert.equal(readConfirmedTier('sess-h1', T0 + 1).tier, 'deep')
  assert.equal(readConfirmedTier('sess-h2', T0 + 1).tier, 'cheap')
  clearConfirmedTier('sess-h1')
  assert.notEqual(readConfirmedTier('sess-h2', T0 + 1), undefined)
})

check('A11 空串 / 非字符串 sessionKey：不记录、读不到（诚实降级，不臆造键）', () => {
  assert.equal(recordConfirmedTier('', 'deep', ROUTE, T0), undefined)
  assert.equal(recordConfirmedTier(undefined, 'deep', ROUTE, T0), undefined)
  assert.equal(recordConfirmedTier(42, 'deep', ROUTE, T0), undefined)
  assert.equal(readConfirmedTier('', T0 + 1), undefined)
  assert.equal(readConfirmedTier(undefined, T0 + 1), undefined)
})

check('A12 route 做快照：记录后改动调用方对象不影响已确认状态', () => {
  const mutable = { provider: 'p1', model: 'm1', effort: 'high' }
  recordConfirmedTier('sess-i', 'deep', mutable, T0)
  mutable.provider = 'hacked'
  mutable.model = 'hacked'
  assert.deepEqual(readConfirmedTier('sess-i', T0 + 1).route, { provider: 'p1', model: 'm1', effort: 'high' })
})

check('A13 route 非对象（null / 字符串）→ 按 undefined 记录，不抛错', () => {
  recordConfirmedTier('sess-j', 'standard', null, T0)
  assert.equal(readConfirmedTier('sess-j', T0 + 1).route, undefined)
  recordConfirmedTier('sess-j2', 'standard', 'not-a-route', T0)
  assert.equal(readConfirmedTier('sess-j2', T0 + 1).route, undefined)
})

check('A14 记录被冻结：改写快照抛 TypeError，内部状态不受影响', () => {
  recordConfirmedTier('sess-k', 'deep', ROUTE, T0)
  const snapshot = readConfirmedTier('sess-k', T0 + 1)
  assert.equal(Object.isFrozen(snapshot), true)
  assert.equal(Object.isFrozen(snapshot.route), true)
  // ES 模块是严格模式：向冻结属性赋值会抛错 —— 用 assert.throws 把「冻住了」变成显式断言。
  assert.throws(() => { snapshot.tier = 'cheap' }, TypeError)
  assert.throws(() => { snapshot.route.model = 'hacked' }, TypeError)
  assert.equal(readConfirmedTier('sess-k', T0 + 1).tier, 'deep')
  assert.equal(readConfirmedTier('sess-k', T0 + 1).route.model, 'auto/glm-5.3')
})

check('A15 __resetTierState 清空全部会话', () => {
  recordConfirmedTier('sess-l1', 'deep', ROUTE, T0)
  recordConfirmedTier('sess-l2', 'cheap', ROUTE, T0)
  __resetTierState()
  assert.equal(readConfirmedTier('sess-l1', T0 + 1), undefined)
  assert.equal(readConfirmedTier('sess-l2', T0 + 1), undefined)
})

check('A16 source 缺省按 \'card\' 记录（既有调用点零改动即得原语义）', () => {
  recordConfirmedTier('sess-m1', 'deep', ROUTE, T0)
  assert.deepEqual(readConfirmedTier('sess-m1', T0 + 1), {
    tier: 'deep', route: ROUTE, at: T0, source: 'card',
  })
})

check('A17 source=\'command\' 显式传入原样记录、原样读回（readConfirmedTier 不做归一化）', () => {
  recordConfirmedTier('sess-m2', 'cheap', ROUTE_NO_EFFORT, T0, 'command')
  assert.deepEqual(readConfirmedTier('sess-m2', T0 + 1), {
    tier: 'cheap', route: ROUTE_NO_EFFORT, at: T0, source: 'command',
  })
  // 覆盖语义不变：同键后写换 source 也是后写赢
  recordConfirmedTier('sess-m2', 'deep', ROUTE, T0 + 100, 'card')
  assert.equal(readConfirmedTier('sess-m2', T0 + 101).source, 'card')
})

/* ─────────────────── B. resolveEffectiveRoute 的 tierSelection ─────────────────── */

const AGENT = { options: { provider: 'p', model: 'm', reasoningEffort: 'high' }, session: { id: 'sess' } }
const WHITELIST = [
  { provider: 'p', model: 'm' },
  { provider: 'p', model: 'm2' },
]
const UI = { provider: 'p', model: 'm2', reasoningEffort: 'high' }

check('B1 显式参数任一存在 → 档位让路（显式优先于确认档位）', () => {
  const decision = resolveEffectiveRoute({
    agent: AGENT,
    args: { reasoning_effort: 'low' },
    uiSelection: UI,
    tierSelection: { tier: 'deep', route: WHITELIST[1] },
    allowedRoutes: WHITELIST,
  })
  assert.equal(decision.source, 'inherited')
  assert.equal(decision.willInject, false)
})

check('B1b 显式 provider 字段存在（即使值为空串）→ 仍让路（与注入门禁逐字同源）', () => {
  assert.equal(hasExplicitRouteArgs({ provider: '' }), true)
  const decision = resolveEffectiveRoute({
    agent: AGENT,
    args: { provider: '' },
    uiSelection: UI,
    tierSelection: { tier: 'deep', route: WHITELIST[1] },
    allowedRoutes: WHITELIST,
  })
  assert.equal(decision.willInject, false)
})

check('B2 档位路由在白名单精确命中 → 注入（source=confirmed-tier）', () => {
  const decision = resolveEffectiveRoute({
    agent: AGENT,
    args: {},
    uiSelection: UI,
    tierSelection: { tier: 'cheap', route: WHITELIST[0] },
    allowedRoutes: WHITELIST,
  })
  assert.equal(decision.source, 'confirmed-tier')
  assert.equal(decision.reason, '按确认档位自动应用')
  assert.equal(decision.willInject, true)
  // 档位路由无 effort → 注入参数不带 reasoning_effort → 按官方「显式请求清 effort」
  // 语义（resolveChildRoute 修正 1），父 effort 'high' 被清掉 = 用模型默认档。
  assert.deepEqual(decision.route, { provider: 'p', model: 'm' })
})

check('B2b 档位路由带 effort → reasoning_effort 一并注入（官方要求三字段同现）', () => {
  const decision = resolveEffectiveRoute({
    agent: AGENT,
    args: {},
    uiSelection: undefined,
    tierSelection: { tier: 'deep', route: { provider: 'p', model: 'm2', effort: 'low' } },
    allowedRoutes: WHITELIST,
  })
  assert.equal(decision.source, 'confirmed-tier')
  assert.equal(decision.willInject, true)
  assert.deepEqual(decision.route, { provider: 'p', model: 'm2', reasoningEffort: 'low' })
})

check('B2c 档位路由无 effort → 不带 reasoning_effort（用模型默认）', () => {
  const decision = resolveEffectiveRoute({
    agent: AGENT,
    args: {},
    uiSelection: undefined,
    tierSelection: { tier: 'cheap', route: { provider: 'p', model: 'm2' } },
    allowedRoutes: WHITELIST,
  })
  assert.deepEqual(decision.route, { provider: 'p', model: 'm2' })
})

check('B3 档位路由不在白名单 → 忽略档位，落到界面选择（auto-injected，不是 confirmed-tier）', () => {
  const decision = resolveEffectiveRoute({
    agent: AGENT,
    args: {},
    uiSelection: UI,
    tierSelection: { tier: 'deep', route: { provider: 'other', model: 'x' } },
    allowedRoutes: WHITELIST,
  })
  assert.equal(decision.source, 'auto-injected')
  assert.equal(decision.reason, '按界面选择自动应用')
  assert.equal(decision.willInject, true)
  assert.deepEqual(decision.route, { provider: 'p', model: 'm2', reasoningEffort: 'high' })
})

check('B3b 白名单为空数组 → 档位必不命中 → 继承（绝不注入未授权路由）', () => {
  const decision = resolveEffectiveRoute({
    agent: AGENT,
    args: {},
    uiSelection: UI,
    tierSelection: { tier: 'cheap', route: WHITELIST[0] },
    allowedRoutes: [],
  })
  assert.equal(decision.source, 'inherited')
  assert.equal(decision.willInject, false)
})

check('B3c allowedRoutes 缺省（读不到白名单）→ 档位忽略、无界面选择 → 继承父路由', () => {
  const decision = resolveEffectiveRoute({
    agent: AGENT,
    args: {},
    uiSelection: undefined,
    tierSelection: { tier: 'cheap', route: WHITELIST[0] },
  })
  assert.equal(decision.source, 'inherited')
  assert.equal(decision.reason, '继承主代理')
  assert.equal(decision.willInject, false)
  assert.deepEqual(decision.route, { provider: 'p', model: 'm', reasoningEffort: 'high' })
})

check('B4 无档位（undefined）→ 界面选择照常注入（既有语义零改写）', () => {
  const decision = resolveEffectiveRoute({
    agent: AGENT,
    args: {},
    uiSelection: UI,
    tierSelection: undefined,
    allowedRoutes: WHITELIST,
  })
  assert.equal(decision.source, 'auto-injected')
  assert.equal(decision.willInject, true)
  assert.deepEqual(decision.route, { provider: 'p', model: 'm2', reasoningEffort: 'high' })
})

check('B5 无档位、无界面选择 → 继承父代理（文案与 route 不变）', () => {
  const decision = resolveEffectiveRoute({
    agent: AGENT,
    args: {},
    uiSelection: undefined,
    tierSelection: undefined,
    allowedRoutes: WHITELIST,
  })
  assert.equal(decision.source, 'inherited')
  assert.equal(decision.reason, '继承主代理')
  assert.deepEqual(decision.route, { provider: 'p', model: 'm', reasoningEffort: 'high' })
})

check('B6 档位与界面选择同时命中白名单 → 档位压过界面选择（确认卡是更强的用户表态）', () => {
  const decision = resolveEffectiveRoute({
    agent: AGENT,
    args: {},
    uiSelection: UI,
    tierSelection: { tier: 'standard', route: WHITELIST[0] },
    allowedRoutes: WHITELIST,
  })
  assert.equal(decision.source, 'confirmed-tier')
  // 同 B2：档位路由无 effort → 父 effort 被官方显式请求语义清掉，路由取档位原文。
  assert.deepEqual(decision.route, { provider: 'p', model: 'm' })
})

check('B7 tierSelection 形状非法（null / 空档位 / 缺 route / route 残缺）→ 诚实忽略，不抛错', () => {
  for (const bad of [null, {}, { tier: '' }, { tier: 'deep' }, { tier: 'deep', route: null },
    { tier: 'deep', route: { provider: 'p' } }]) {
    const decision = resolveEffectiveRoute({
      agent: AGENT,
      args: {},
      uiSelection: UI,
      tierSelection: bad,
      allowedRoutes: WHITELIST,
    })
    assert.equal(decision.source, 'auto-injected', '非法 tierSelection 必须忽略：' + JSON.stringify(bad))
    assert.equal(decision.willInject, true)
  }
})

/* ───────── B8. source 判定：/tier 命令档位 vs 徽标改选（2026-11-27）───────── */

check('B8.1 source=\'command\' + 界面改选不同路由 → 界面选择胜出（跳过档位，source auto-injected）', () => {
  const decision = resolveEffectiveRoute({
    agent: AGENT,
    args: {},
    uiSelection: UI,                       // p/m2 ≠ 档位 p/m
    tierSelection: { tier: 'cheap', route: WHITELIST[0], source: 'command' },
    allowedRoutes: WHITELIST,
  })
  assert.equal(decision.source, 'auto-injected')
  assert.equal(decision.reason, '按界面选择自动应用')
  assert.equal(decision.willInject, true)
  assert.deepEqual(decision.route, { provider: 'p', model: 'm2', reasoningEffort: 'high' })
})

check('B8.2 source=\'command\' + 界面选择与档位路由相同 → 档位照常生效（auto-injected 与 confirmed-tier 同路由）', () => {
  const decision = resolveEffectiveRoute({
    agent: AGENT,
    args: {},
    uiSelection: WHITELIST[0],             // p/m === 档位路由
    tierSelection: { tier: 'cheap', route: WHITELIST[0], source: 'command' },
    allowedRoutes: WHITELIST,
  })
  // 不让位：不满足「不同」条件，档位分支原样返回
  assert.equal(decision.source, 'confirmed-tier')
  assert.equal(decision.reason, '按确认档位自动应用')
  assert.equal(decision.willInject, true)
  assert.deepEqual(decision.route, { provider: 'p', model: 'm' })
})

check('B8.3 source=\'card\' + 界面改选不同路由 → 档位仍压过界面选择（维持原语义）', () => {
  const decision = resolveEffectiveRoute({
    agent: AGENT,
    args: {},
    uiSelection: UI,
    tierSelection: { tier: 'cheap', route: WHITELIST[0], source: 'card' },
    allowedRoutes: WHITELIST,
  })
  assert.equal(decision.source, 'confirmed-tier')
  assert.equal(decision.willInject, true)
  assert.deepEqual(decision.route, { provider: 'p', model: 'm' })
})

check('B8.4 source 缺省 → 按 \'card\' 处理（旧记录 / 直调不传 source 都维持档位优先）', () => {
  const decision = resolveEffectiveRoute({
    agent: AGENT,
    args: {},
    uiSelection: UI,
    tierSelection: { tier: 'cheap', route: WHITELIST[0] },
    allowedRoutes: WHITELIST,
  })
  assert.equal(decision.source, 'confirmed-tier')
  assert.equal(decision.willInject, true)
})

check('B8.5 source=\'command\' 但无界面选择 / 界面不在白名单 → 档位照常（让位条件不全则不让）', () => {
  const noUi = resolveEffectiveRoute({
    agent: AGENT,
    args: {},
    uiSelection: undefined,
    tierSelection: { tier: 'cheap', route: WHITELIST[0], source: 'command' },
    allowedRoutes: WHITELIST,
  })
  assert.equal(noUi.source, 'confirmed-tier')
  assert.equal(noUi.willInject, true)
  assert.deepEqual(noUi.route, { provider: 'p', model: 'm' })

  const uiOutOfWl = resolveEffectiveRoute({
    agent: AGENT,
    args: {},
    uiSelection: { provider: 'other', model: 'x' },
    tierSelection: { tier: 'cheap', route: WHITELIST[0], source: 'command' },
    allowedRoutes: WHITELIST,
  })
  // 界面不在白名单：即便不同也不让位——让位只落到「白名单内的改选」，
  // 否则会把档位白白降级成继承（注入一个官方必拒的路由没有意义）。
  assert.equal(uiOutOfWl.source, 'confirmed-tier')
  assert.equal(uiOutOfWl.willInject, true)
})

/* ─────────── C. 注入接线：installAutoRouteInjection 消费已确认档位 ─────────── */

/** settings 服务替身（旧三键形状，readUiSelection 原样消费）。 */
const settingsWith = (value) => ({ describe: () => [{ ns: 'subagent-route-badge', value }] })
/** 官方 modelSelection: true 时的工具定义形态。 */
const selectableDefinition = () => ({
  name: 'subagent',
  parameters: { properties: { provider: {}, model: {}, reasoning_effort: {} } },
})
const parentAgent = (id) => ({
  options: { provider: 'p', model: 'm', reasoningEffort: 'high' },
  session: { id },
})

const makeInjectCtx = (services = {}) => {
  const byEvent = new Map()
  return {
    on(event, fn) {
      if (!byEvent.has(event)) byEvent.set(event, [])
      byEvent.get(event).push(fn)
    },
    get(name) { return services[name] },
    effect(fn) { return fn() },
    logger: { warn() {} },
    get execute() { return (byEvent.get('tools/execute') ?? [])[0] },
  }
}

const runExecute = async (ctx, options = {}) => {
  installAutoRouteInjection(ctx)
  const args = options.args ?? {}
  const exec = { name: options.name ?? 'subagent', agent: options.agent, arguments: args }
  const downstream = { kind: 'accept' }
  let nextCalls = 0
  const out = await ctx.execute(exec, async () => { nextCalls += 1; return downstream })
  return { exec, args, out, downstream, nextCalls }
}

// C 组必须按序 await：四个用例共享 tier-state 的模块级 Map，不能并发跑。
await checkAsync('C1 正控制：无档位、界面选择在白名单 → 照常注入（接线改动没碰既有路径）', async () => {
  __resetTierState()
  const ctx = makeInjectCtx({
    tools: { definitions: () => [selectableDefinition()] },
    settings: settingsWith({ provider: 'p', model: 'm', effort: 'high' }),
  })
  const result = await runExecute(ctx, { agent: parentAgent('sess-inject') })
  assert.equal(result.exec.arguments.provider, 'p')
  assert.equal(result.exec.arguments.model, 'm')
  assert.equal(result.exec.arguments.reasoning_effort, 'high')
  assert.equal(injectedExecutions.has(result.exec), true)
})

await checkAsync('C2 档位路由在白名单 → 注入档位路由（确认档位压过界面选择）', async () => {
  __resetTierState()
  recordConfirmedTier('sess-d2', 'cheap', { provider: 'p', model: 'm2', effort: 'low' }, Date.now())
  const ctx = makeInjectCtx({
    tools: { definitions: () => [selectableDefinition()] },
    settings: settingsWith({ provider: 'p', model: 'm', effort: 'high' }),
    sessionProjections: { register: () => ({ stateOf: () => WHITELIST, dispose() {} }) },
  })
  installPolicyProjection(ctx)
  const result = await runExecute(ctx, { agent: parentAgent('sess-d2') })
  assert.equal(result.exec.arguments.provider, 'p')
  assert.equal(result.exec.arguments.model, 'm2')
  assert.equal(result.exec.arguments.reasoning_effort, 'low')
  assert.equal(injectedExecutions.has(result.exec), true)
})

await checkAsync('C3 档位路由不在白名单 → 不注入档位路由（无界面选择 → 继承，绝不注入未授权路由）', async () => {
  __resetTierState()
  recordConfirmedTier('sess-d3', 'deep', { provider: 'other', model: 'x' }, Date.now())
  const ctx = makeInjectCtx({
    tools: { definitions: () => [selectableDefinition()] },
    settings: settingsWith({ provider: '', model: '', effort: '' }),
    sessionProjections: { register: () => ({ stateOf: () => WHITELIST, dispose() {} }) },
  })
  installPolicyProjection(ctx)
  const result = await runExecute(ctx, { agent: parentAgent('sess-d3') })
  assert.equal('provider' in result.exec.arguments, false)
  assert.equal('model' in result.exec.arguments, false)
  assert.equal(injectedExecutions.has(result.exec), false)
})

await checkAsync('C4 档位未确认（其它会话的记录不串扰）→ 不注入', async () => {
  __resetTierState()
  recordConfirmedTier('sess-d4-other', 'cheap', { provider: 'p', model: 'm2' }, Date.now())
  const ctx = makeInjectCtx({
    tools: { definitions: () => [selectableDefinition()] },
    settings: settingsWith({ provider: '', model: '', effort: '' }),
    sessionProjections: { register: () => ({ stateOf: () => WHITELIST, dispose() {} }) },
  })
  installPolicyProjection(ctx)
  const result = await runExecute(ctx, { agent: parentAgent('sess-d4') })
  assert.equal('provider' in result.exec.arguments, false)
  assert.equal(injectedExecutions.has(result.exec), false)
})

/** 会话表形状的 settings 替身：readUiSelection 的 X13 主通道（sessions 键 → {provider, model}）。 */
const settingsWithSessions = (sessions) => ({
  describe: () => [{ ns: 'subagent-route-badge', value: { sessions: JSON.stringify(sessions) } }],
})

await checkAsync('C5 source=\'command\' + 徽标改选不同路由 → 注入界面路由（端到端接线：让位在真实 inject 生效）', async () => {
  __resetTierState()
  recordConfirmedTier('sess-d5', 'cheap', { provider: 'p', model: 'm' }, Date.now(), 'command')
  const ctx = makeInjectCtx({
    tools: { definitions: () => [selectableDefinition()] },
    settings: settingsWithSessions({ 'sess-d5': { provider: 'p', model: 'm2' } }),
    sessionProjections: { register: () => ({ stateOf: () => WHITELIST, dispose() {} }) },
  })
  installPolicyProjection(ctx)
  const result = await runExecute(ctx, { agent: parentAgent('sess-d5') })
  // 注入的是界面选择 p/m2（徽标改选），不是档位路由 p/m
  assert.equal(result.exec.arguments.provider, 'p')
  assert.equal(result.exec.arguments.model, 'm2')
  assert.equal('reasoning_effort' in result.exec.arguments, false)
  assert.equal(injectedExecutions.has(result.exec), true)
})

/* ─────────────────────────── 汇总 ─────────────────────────── */

const total = passed + failures.length
if (failures.length > 0) {
  console.error('❌ tier-inject 测试失败：' + passed + '/' + total + ' 通过，' + failures.length + ' 条失败\n')
  for (const { label, error } of failures) {
    console.error('  ✗ ' + label)
    console.error('      ' + String(error?.message ?? error))
  }
  process.exitCode = 1
} else {
  console.log('✅ tier-inject 测试通过：' + passed + ' 条断言，0 失败')
}
