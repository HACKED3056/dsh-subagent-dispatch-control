/**
 * 档位路由显式化（第二波）自测：强/快档按白名单产生 provider/model + 档位状态记录。
 *
 * 覆盖（假 ctx / agent，零依赖、不启动 DSH、不写真实 ~/.dsh；DSH_SUBROUTE_HOME 真实重定向到
 * mkdtemp 临时目录 —— 见文件末的 SUBROUTE_HOME 初始化，W7-014）：
 *   §1 resolveNamedTierOf 纯函数：强/快档解析成功、no-whitelist、no-match、缺省 policy；
 *   §2 强/快档解析成功（经真实确认卡）：modelRoute + 回执「→ provider/model」+ 可抄传参；
 *   §3 诚实降级：白名单为空（no-whitelist）/ 启发式无匹配（no-match）→ route undefined、
 *      回执如实写「沿用徽标/父路由」，绝不编造路由；
 *   §4 custom 通道照旧（命中白名单 → route + 回执）；
 *   §5 recordConfirmedTier 被调用：经真实 tier-state 读回（readConfirmedTier）核对
 *      记录的档位名与 route；回退路径（未识别 label / 指定模型不在白名单）与未作答不记录；
 *   §6 兼容钉：MODEL_TIER_LABELS 三值不变、question id 不变、registerTools 单参/双参兼容、
 *      工具注册顺序不变；
 *   §7 【变更 2026-11-27 档位配置】/tier 深度绑定 → 强模型档解析 + detail 披露当前深度模型；
 *   §8 【变更 2026-11-27 badge 绑定并读】badge deep 绑定（readTierBindings）参与档位解析：
 *      badge 绑定存在且 tier-config 为空 → 「强模型」档解析用 badge 路由；tier-config
 *      与 badge 并存 → tier-config 覆盖 badge；detail 显示合并后的当前深度模型；
 *      badge settings 缺失 / 命名空间不存在 / 无 deep 绑定 → 静默退回旧行为。
 *
 * 运行：node test/test-tier-card.mjs
 */

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../lib/index.js'
import {
  askUserToConfirmConcurrency, resolveNamedTierOf, MODEL_TIER_LABELS,
  PLAN_QUESTION_ID, MODEL_TIER_QUESTION_ID, registerTools,
} from '../lib/tools.mjs'
import * as tierState from '../lib/tier-state.mjs'
import { TIER_LABELS, defaultTierPolicy as tierPolicyOf } from '../lib/tier-policy.mjs'

// W7-014：头注释承诺的 DSH_SUBROUTE_HOME 重定向必须真实存在（旧实现全文件仅注释一处、无赋值）。
// tools.mjs 的 globalPreferencePath() 在**调用时**读 env —— 静态 import 之后再赋值同样生效；
// 这样即使将来本套件触发偏好写入，也绝不会落到真实 ~/.dsh。
const SUBROUTE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'tier-card-home-'))
process.env.DSH_SUBROUTE_HOME = SUBROUTE_HOME
process.on('exit', () => { try { fs.rmSync(SUBROUTE_HOME, { recursive: true, force: true }) } catch { /* 清理失败无害 */ } })

let pass = 0
let fail = 0
// W7-004：断言从 JSON.stringify 比较改为 assert.deepEqual（strict）——undefined / null /
// 键顺序不再被静默同化（旧写法把缺失键与显式 undefined 视为相同）。
function check(label, actual, expected) {
  try {
    assert.deepEqual(actual, expected)
    pass++
    console.log('  ✓ ' + label)
  } catch {
    fail++
    console.log('  ✗ ' + label + '\n      期望: ' + JSON.stringify(expected) + '\n      实际: ' + JSON.stringify(actual))
  }
}

// ── 测试夹具：白名单（deep 命中 glm，cheap 命中 flash —— 与 tier-policy 关键词表一致）──
const ROUTES = [
  { provider: 'magpie', model: 'zhipu/glm-5.3' },
  { provider: 'magpie', model: 'deepseek-v4-flash' },
]
// 启发式既不命中 deep 也不命中 cheap 的中性白名单（≥2 条 → 走 no-match 而非单条兜底）。
const NEUTRAL_ROUTES = [
  { provider: 'acme', model: 'alpha' },
  { provider: 'beta', model: 'bravo' },
]

/**
 * 假 ctx + agent（test.mjs [67] 同款替身）：projection register() 返回 stateOf → routes。
 * 必须先 apply(ctx)：readAllowedModels 只认 apply 注册的投影句柄（P1-2 纯读路径）。
 */
function makeHarness({ routes = ROUTES, discovery = true, tierAnswer, badgeSessions = {} } = {}) {
  const defs = []
  const asked = []
  const visible = new Map()
  if (discovery) visible.set('list_subagent_models', {})
  const answerer = {
    async ask(request) {
      asked.push(request)
      const answers = []
      for (const question of request.questions) {
        if (question.id === 'model-tier') {
          if (tierAnswer === undefined) continue
          answers.push({
            id: question.id,
            selected: tierAnswer.selected ?? [],
            ...(tierAnswer.custom === undefined ? {} : { custom: tierAnswer.custom }),
          })
          continue
        }
        answers.push({ id: question.id, selected: [question.options[0].label] })
      }
      return { answers }
    },
  }
  const ctx = {
    get(service) {
      if (service === 'userQuestions') return answerer
      if (service === 'sessionProjections') {
        return { async register() { return { stateOf: () => routes, async dispose() {} } } }
      }
      // 【变更 2026-11-27 badge 绑定并读】settings 替身携带徽标宿主会话表（badgeSessions，
      // 默认 {} → readTierBindings 读到空表 = 无绑定）；真实徽标 ns 同名（subagent-route-badge）。
      if (service === 'settings') return { describe: () => [{ ns: 'subagent-route-badge', value: { sessions: JSON.stringify(badgeSessions) } }] }
      if (service === 'agentTeams') return { isEnabled: () => false }
      if (service === 'tools') {
        return { view: () => ({ visible, knownNames: new Set(visible.keys()) }), definitions: () => [] }
      }
      if (service === 'llm') return { listProviders: () => [] }
      return undefined
    },
    on() {},
    effect(fn) { const cleanup = fn(); return () => { if (typeof cleanup === 'function') cleanup() } },
    logger: { warn() {}, debug() {} },
    tools: { register(definition) { defs.push(definition); return () => {} } },
  }
  apply(ctx)
  const agent = {
    options: { provider: 'parent', model: 'parent-model' },
    session: { id: 'tier-card-' + Math.random().toString(36).slice(2), requestHeader: () => undefined },
  }
  return { ctx, defs, asked, agent }
}

/** 合成 verdict / dimensions（与 test.mjs [67] 同款，绕开评分启发式）。 */
const verdictOf = (mode) => ({
  mode,
  concurrency: mode === 'parallel' ? 3 : 1,
  concurrencyRange: mode === 'parallel' ? { min: 2, max: 3 } : { min: 1, max: 1 },
  batches: 1,
  efficiency: mode === 'parallel' ? 'high' : 'low',
  efficiencyGain: mode === 'parallel' ? 2.5 : 0,
  modelTier: 'deep',
  writeRisk: 'low',
  facts: [],
})
const DIMS = { parallel: { level: 'high' }, dependent: { level: 'low' }, deep: { level: 'high' }, scale: { count: 3 } }

/** 走真实确认卡：返回结构化结论 + 回执全文（receipt = 「用户确认」起的那一段）。 */
const runCard = async (options = {}) => {
  const harness = makeHarness(options)
  const result = await askUserToConfirmConcurrency(harness.ctx, harness.agent, verdictOf('parallel'), DIMS)
  const index = String(result.text).indexOf('用户确认')
  return { ...harness, result, receipt: index < 0 ? String(result.text) : String(result.text).slice(index) }
}

console.log('§1 resolveNamedTierOf 纯函数（解析成功 / no-whitelist / no-match / 缺省 policy）')
{
  const deep = resolveNamedTierOf('deep', ROUTES)
  check('§1.1 强档（deep）解析成功 → 白名单 glm 路由',
    deep, { tier: 'deep', route: { provider: 'magpie', model: 'zhipu/glm-5.3' } })
  const cheap = resolveNamedTierOf('cheap', ROUTES)
  check('§1.2 快档（cheap）解析成功 → 白名单 flash 路由',
    cheap, { tier: 'cheap', route: { provider: 'magpie', model: 'deepseek-v4-flash' } })
  check('§1.3 no-whitelist（空白名单）→ deep 无路由（不编造）',
    resolveNamedTierOf('deep', []), { tier: 'deep', route: undefined })
  check('§1.4 no-whitelist → cheap 同样无路由',
    resolveNamedTierOf('cheap', []), { tier: 'cheap', route: undefined })
  check('§1.5 no-match（白名单全不命中启发式且 >1 条）→ deep 无路由',
    resolveNamedTierOf('deep', NEUTRAL_ROUTES), { tier: 'deep', route: undefined })
  check('§1.6 no-match → cheap 同样无路由',
    resolveNamedTierOf('cheap', NEUTRAL_ROUTES), { tier: 'cheap', route: undefined })
  check('§1.7 缺省 policy 参（两参调用）→ 与显式 defaultTierPolicy() 同结果',
    resolveNamedTierOf('deep', ROUTES, undefined), deep)
}

console.log('§2 强/快档解析成功：provider/model 进回执（前缀保留 + 可抄传参）')
{
  const strong = await runCard({ tierAnswer: { selected: [MODEL_TIER_LABELS.strong] } })
  check('§2.1 强档白名单可解析 → modelRoute = 深度档路由（glm）',
    strong.result.modelRoute, { provider: 'magpie', model: 'zhipu/glm-5.3' })
  check('§2.2 强档回执保留既有前缀「派发模型档：强模型（更仔细、更慢、更贵）」',
    strong.receipt.includes('派发模型档：强模型（更仔细、更慢、更贵）'), true)
  check('§2.3 强档回执在「→ provider/model」写出解析路由',
    strong.receipt.includes('→ magpie/zhipu/glm-5.3'), true)
  check('§2.4 强档回执给出可原样传给 subagent 的 provider/model 参数',
    [strong.receipt.includes('provider: "magpie"'), strong.receipt.includes('model: "zhipu/glm-5.3"')],
    [true, true])
  check('§2.5 强档结构化字段：modelTier 为 strong、modelTierAnswered 为 true',
    [strong.result.modelTier, strong.result.modelTierAnswered], ['strong', true])

  const fast = await runCard({ tierAnswer: { selected: [MODEL_TIER_LABELS.fast] } })
  check('§2.6 快档白名单可解析 → modelRoute = 快速档路由（flash）',
    fast.result.modelRoute, { provider: 'magpie', model: 'deepseek-v4-flash' })
  check('§2.7 快档回执保留既有前缀「派发模型档：快速模型（挑白名单里更快更便宜的）」',
    fast.receipt.includes('派发模型档：快速模型（挑白名单里更快更便宜的）'), true)
  check('§2.8 快档回执在「→ provider/model」写出解析路由 + 可抄传参',
    [fast.receipt.includes('→ magpie/deepseek-v4-flash'), fast.receipt.includes('provider: "magpie"')],
    [true, true])
}

console.log('§3 诚实降级：白名单为空 / 启发式无匹配 → 沿用徽标/父路由，绝不编造路由')
{
  const strongNoWl = await runCard({ routes: [], tierAnswer: { selected: [MODEL_TIER_LABELS.strong] } })
  check('§3.1 白名单为空 → 强档 modelRoute 保持 undefined',
    strongNoWl.result.modelRoute === undefined, true)
  check('§3.2 白名单为空 → 强档回执如实写「本会话白名单无匹配路由，沿用徽标/父路由」',
    strongNoWl.receipt.includes('本会话白名单无匹配路由，沿用徽标/父路由'), true)
  check('§3.3 白名单为空 → 强档回执不出现 provider: "（不编造派发参数）',
    strongNoWl.receipt.includes('provider: "'), false)
  const fastNoWl = await runCard({ routes: [], tierAnswer: { selected: [MODEL_TIER_LABELS.fast] } })
  check('§3.4 白名单为空 → 快档 modelRoute undefined + 诚实回执（双断言）',
    [fastNoWl.result.modelRoute === undefined, fastNoWl.receipt.includes('沿用徽标/父路由')],
    [true, true])
  const strongNoMatch = await runCard({ routes: NEUTRAL_ROUTES, tierAnswer: { selected: [MODEL_TIER_LABELS.strong] } })
  check('§3.5 no-match → 强档 modelRoute undefined（绝不拿别的模型顶上）',
    strongNoMatch.result.modelRoute === undefined, true)
  const fastNoMatch = await runCard({ routes: NEUTRAL_ROUTES, tierAnswer: { selected: [MODEL_TIER_LABELS.fast] } })
  check('§3.6 no-match → 快档同样 undefined + 诚实回执（双断言）',
    [fastNoMatch.result.modelRoute === undefined, fastNoMatch.receipt.includes('本会话白名单无匹配路由')],
    [true, true])
}

console.log('§4 custom 通道照旧（命中白名单 → route，回执写明）')
{
  const custom = await runCard({ tierAnswer: { selected: [MODEL_TIER_LABELS.custom], custom: 'zhipu/glm-5.3' } })
  check('§4.1 custom 命中白名单 → modelTier 为 custom',
    custom.result.modelTier, 'custom')
  check('§4.2 custom 命中 → modelRoute 就是该条白名单路由',
    custom.result.modelRoute, { provider: 'magpie', model: 'zhipu/glm-5.3' })
  check('§4.3 custom 回执写「已按你指定的模型 X 派发」+ 可抄传参',
    [custom.receipt.includes('已按你指定的模型 magpie/zhipu/glm-5.3 派发'),
      custom.receipt.includes('provider: "magpie"')], [true, true])
}

console.log('§5 recordConfirmedTier 被调用：经真实 tier-state 读回核对（mock 等价证据）')
{
  tierState.__resetTierState()
  const strong = await runCard({ tierAnswer: { selected: [MODEL_TIER_LABELS.strong] } })
  const strongRec = tierState.readConfirmedTier(strong.agent.session.id)
  check('§5.1 选强模型档 → 记录档位名 deep（readConfirmedTier 读回）',
    strongRec?.tier, 'deep')
  check('§5.2 强档记录携带解析出的路由（route = glm 路由）',
    strongRec?.route, { provider: 'magpie', model: 'zhipu/glm-5.3' })

  const fast = await runCard({ tierAnswer: { selected: [MODEL_TIER_LABELS.fast] } })
  const fastRec = tierState.readConfirmedTier(fast.agent.session.id)
  check('§5.3 选快速模型档 → 记录档位名 cheap + flash 路由',
    [fastRec?.tier, fastRec?.route],
    ['cheap', { provider: 'magpie', model: 'deepseek-v4-flash' }])

  const strongNoWl = await runCard({ routes: [], tierAnswer: { selected: [MODEL_TIER_LABELS.strong] } })
  const noWlRec = tierState.readConfirmedTier(strongNoWl.agent.session.id)
  check('§5.4 强档解析失败（no-whitelist）也记录档位名 deep（route 为空）',
    [noWlRec?.tier, noWlRec?.route === undefined], ['deep', true])

  const custom = await runCard({ tierAnswer: { selected: [MODEL_TIER_LABELS.custom], custom: 'deepseek-v4-flash' } })
  const customRec = tierState.readConfirmedTier(custom.agent.session.id)
  check('§5.5 custom 命中白名单 → 记录 custom + 其 route（flash 路由）',
    [customRec?.tier, customRec?.route],
    ['custom', { provider: 'magpie', model: 'deepseek-v4-flash' }])

  const unknown = await runCard({ tierAnswer: { selected: ['宿主回填的未知档位'] } })
  check('§5.6 未识别 label（回退强模型档）不记录 —— 不把回退冒充用户选择',
    tierState.readConfirmedTier(unknown.agent.session.id), undefined)

  const invalidCustom = await runCard({ tierAnswer: { selected: [MODEL_TIER_LABELS.custom], custom: '不在白名单的模型' } })
  check('§5.7 指定模型不在白名单（回退）不记录',
    tierState.readConfirmedTier(invalidCustom.agent.session.id), undefined)

  const noAnswer = await runCard({})
  check('§5.8 未作答第二问不记录（不编造档位表态）',
    tierState.readConfirmedTier(noAnswer.agent.session.id), undefined)
  tierState.__resetTierState()
}

console.log('§6 兼容钉：label / question id / registerTools 签名 / 注册顺序')
{
  check('§6.1 MODEL_TIER_LABELS 三值逐字不变（分流与选项同源）',
    MODEL_TIER_LABELS, { strong: '强模型（推荐）', fast: '快速模型', custom: '指定模型' })
  check('§6.2 question id 常量不变',
    [PLAN_QUESTION_ID, MODEL_TIER_QUESTION_ID], ['concurrency-plan', 'model-tier'])
  check('§6.3 tier-policy 档位标签表未被本 lane 改动（单一文案源）',
    TIER_LABELS, { deep: '深度档', standard: '标准档', cheap: '便宜快速档' })

  const defsSingle = []
  registerTools({ tools: { register: (definition) => defsSingle.push(definition) } })
  check('§6.4 registerTools 单参调用仍可用（向后兼容）',
    defsSingle.length, 3)
  const defsPair = []
  registerTools({ tools: { register: (definition) => defsPair.push(definition) } }, { tierPolicy: { deep: { provider: 'x', model: 'y' } } })
  check('§6.5 registerTools 双参调用可用（config.tierPolicy 透传不抛错）',
    defsPair.length, 3)
  const namesSingle = defsSingle.map((definition) => definition.name)
  const namesPair = defsPair.map((definition) => definition.name)
  check('§6.6 两种签名注册的工具名与顺序逐字一致（既有断言零影响）',
    [namesSingle, namesPair],
    [['check_subagent_selection', 'suggest_concurrency', 'send_interrupt'],
      ['check_subagent_selection', 'suggest_concurrency', 'send_interrupt']])
}

console.log('§7 【变更 2026-11-27 档位配置】/tier 深度绑定 → 强模型档解析 + detail 披露当前深度模型')
{
  // tier-config（lane T1）是**零 I/O 纯内存**模块：绑定写入走公开写契约 setTierBinding，
  // 不落盘（无磁盘卫生问题）；__resetTierConfig 只清内存态，保证用例间隔离。
  // 判别式设计：绑定路由必须**命中本会话白名单**（tier-policy ①显式配置精确命中语义），
  // 这里把 deep 绑到白名单里的 flash 路由 —— 启发式本来会给 glm，解析结果是 flash
  // 才能证明「绑定赢了启发式」。绑定会话键：替身 agent 会话 id 随机，用可钉住 id 的
  // 变体，使 sessionKeyOf(agent) 恰好等于绑定写入的键（readTierConfig 才能读到）。
  const runCardWithKey = async (options = {}, sessionKey) => {
    const harness = makeHarness(options)
    if (sessionKey !== undefined) harness.agent.session.id = sessionKey
    const result = await askUserToConfirmConcurrency(harness.ctx, harness.agent, verdictOf('parallel'), DIMS)
    const index = String(result.text).indexOf('用户确认')
    return { ...harness, result, receipt: index < 0 ? String(result.text) : String(result.text).slice(index) }
  }
  let cfg7
  try {
    cfg7 = await import('../lib/tier-config.mjs')
  } catch { /* 模块缺失 → §7 断言失败并如实报错；finally 清场照常 */ }
  try {
    cfg7?.__resetTierConfig?.()
    cfg7?.setTierBinding?.('tier-card-session-config', 'deep', { provider: 'magpie', model: 'deepseek-v4-flash' })

    // §7.1 纯函数层：会话绑定合并进 policy → deep 用绑定路由（启发式的 glm 被压过）
    check('§7.1 会话绑定合并 defaultTierPolicy → deep 解析用绑定路由（flash，压过启发式 glm）',
      resolveNamedTierOf('deep', ROUTES, { ...tierPolicyOf(), deep: { provider: 'magpie', model: 'deepseek-v4-flash' } }),
      { tier: 'deep', route: { provider: 'magpie', model: 'deepseek-v4-flash' } })
    check('§7.2 绑定缺省合并：cheap 档未绑定 → 不受 deep 绑定影响（NEUTRAL 无 cheap 命中 → 诚实无路由）',
      resolveNamedTierOf('cheap', NEUTRAL_ROUTES, { ...tierPolicyOf(), deep: { provider: 'magpie', model: 'deepseek-v4-flash' } }),
      { tier: 'cheap', route: undefined })

    // §7.3 卡片层：绑定存在 → 强模型档用绑定路由 + detail 披露当前深度思考模型
    const strongBound = await runCardWithKey({ tierAnswer: { selected: [MODEL_TIER_LABELS.strong] } }, 'tier-card-session-config')
    check('§7.3 /tier 深度绑定存在 → 强模型档解析用绑定路由（modelRoute = flash，非启发式 glm）',
      strongBound.result.modelRoute, { provider: 'magpie', model: 'deepseek-v4-flash' })
    check('§7.4 绑定路由进回执（→ provider/model + 可抄传参）',
      [strongBound.receipt.includes('→ magpie/deepseek-v4-flash'),
        strongBound.receipt.includes('provider: "magpie"'),
        strongBound.receipt.includes('model: "deepseek-v4-flash"')], [true, true, true])
    const qBound = strongBound.asked[0].questions[1]
    check('§7.5 绑定存在 → detail 首句「当前深度思考模型：magpie/deepseek-v4-flash。」',
      qBound.detail.startsWith('当前深度思考模型：magpie/deepseek-v4-flash。'), true)

    // §7.6 无绑定 → detail「深度思考模型未设置（可先 /tier 深度 选择）」+ 后半句逐字保留
    cfg7?.__resetTierConfig?.()
    const strongPlain = await runCardWithKey({ tierAnswer: { selected: [MODEL_TIER_LABELS.strong] }, routes: NEUTRAL_ROUTES }, 'tier-card-session-plain')
    const qPlain = strongPlain.asked[0].questions[1]
    check('§7.6 无绑定 → detail 首句「深度思考模型未设置（可先 /tier 深度 选择）。」',
      qPlain.detail.startsWith('深度思考模型未设置（可先 /tier 深度 选择）。'), true)
    check('§7.7 无绑定 → detail 后半句（手填白名单/不悄悄换）逐字保留',
      qPlain.detail.includes('手填模型名会先查本会话白名单；不在白名单就回退强模型档，不会悄悄换成别的模型。'), true)
    check('§7.8 无绑定 + NEUTRAL 白名单 → 强模型档诚实降级（route undefined，不拿别的模型顶上）',
      [strongPlain.result.modelRoute === undefined,
        strongPlain.receipt.includes('本会话白名单无匹配路由，沿用徽标/父路由')], [true, true])
    check('§7.9 detail 文案变化不触碰选项：顺序与标签逐字不变',
      [qBound, qPlain].map((q) => q.options.map((option) => option.label)),
      [['强模型（推荐）', '快速模型', '指定模型'], ['强模型（推荐）', '快速模型', '指定模型']])
    check('§7.10 绑定卡与未绑定卡的选项 description 完全一致（只有 detail 变了）',
      JSON.stringify(qBound.options), JSON.stringify(qPlain.options))
  } finally {
    try { cfg7?.__resetTierConfig?.() } catch {}
  }
}

console.log('§8 【变更 2026-11-27 badge 绑定并读】badge deep 绑定 → 强模型档解析 / tier-config 覆盖 / detail 披露')
{
  // 01 徽标「深度思考代理模型」二级菜单把选择写进徽标宿主会话表条目的
  // deepProvider/deepModel/deepEffort（badge-sync.readTierBindings 读取）。本节经
  // makeHarness 的 badgeSessions 替身（真实徽标 ns 'subagent-route-badge'）验证：
  //   · tier-config 为空时 badge 绑定喂进「强模型」档解析（判别式：badge 路由 = flash，
  //     启发式本来会给 glm —— 解析出 flash 才证明 badge 绑定生效）；
  //   · tier-config 与 badge 并存 → tier-config 优先（合并序 badge → tier-config）；
  //   · detail 首句显示合并后的当前深度模型；
  //   · badge 读不到（settings 缺失 / 无 ns / 无绑定）→ 静默退回旧行为（硬约束第 4 条）。
  const BADGE_DEEP = { provider: 'magpie', model: 'deepseek-v4-flash' }
  const badgeEntry = (deep) => ({
    ...(deep === undefined ? {} : { deepProvider: deep.provider, deepModel: deep.model, deepEffort: deep.effort ?? '' }),
  })
  // §8 本节自己的跑卡器（§7 的 runCardWithKey 在其块作用域内，不可跨节引用）：
  // makeHarness 的第三参喂徽标会话表，会话 id 钉住使 sessionKeyOf(agent) 命中表键。
  const runBadgeCard = async (options = {}, sessionKey, badgeSessions = {}) => {
    const harness = makeHarness({ ...options, badgeSessions })
    if (sessionKey !== undefined) harness.agent.session.id = sessionKey
    const result = await askUserToConfirmConcurrency(harness.ctx, harness.agent, verdictOf('parallel'), DIMS)
    const index = String(result.text).indexOf('用户确认')
    return { ...harness, result, receipt: index < 0 ? String(result.text) : String(result.text).slice(index) }
  }
  let cfg8
  try {
    cfg8 = await import('../lib/tier-config.mjs')
  } catch { /* 模块缺失 → §8 断言失败并如实报错；finally 清场照常 */ }
  try {
    cfg8?.__resetTierConfig?.()

    // §8.1 纯 badge 绑定（tier-config 空）→ 强模型档解析用 badge 路由（压过启发式 glm）
    const badgeOnly = await runBadgeCard({ tierAnswer: { selected: [MODEL_TIER_LABELS.strong] } }, 'tier-card-badge-only', { 'tier-card-badge-only': badgeEntry(BADGE_DEEP) })
    check('§8.1 badge deep 绑定存在且 tier-config 为空 → 强模型档解析用 badge 路由（flash，压过启发式 glm）',
      badgeOnly.result.modelRoute, { provider: 'magpie', model: 'deepseek-v4-flash' })
    check('§8.2 badge 绑定路由进回执（→ provider/model + 可抄传参）',
      [badgeOnly.receipt.includes('→ magpie/deepseek-v4-flash'),
        badgeOnly.receipt.includes('provider: "magpie"'),
        badgeOnly.receipt.includes('model: "deepseek-v4-flash"')], [true, true, true])
    const qBadgeOnly = badgeOnly.asked[0].questions[1]
    check('§8.3 badge 绑定存在 → detail 首句「当前深度思考模型：magpie/deepseek-v4-flash。」',
      qBadgeOnly.detail.startsWith('当前深度思考模型：magpie/deepseek-v4-flash。'), true)

    // §8.4 tier-config 与 badge 并存 → tier-config 覆盖 badge（glm 赢 flash）
    cfg8?.setTierBinding?.('tier-card-badge-vs-cfg', 'deep', { provider: 'magpie', model: 'zhipu/glm-5.3' })
    const bothSources = await runBadgeCard({ tierAnswer: { selected: [MODEL_TIER_LABELS.strong] } }, 'tier-card-badge-vs-cfg', { 'tier-card-badge-vs-cfg': badgeEntry(BADGE_DEEP) })
    check('§8.4 badge 与 tier-config 并存 → tier-config 优先（强模型档解析用 glm，badge flash 被覆盖）',
      bothSources.result.modelRoute, { provider: 'magpie', model: 'zhipu/glm-5.3' })
    check('§8.5 覆盖后 detail 显示 tier-config 的深度模型（非 badge 路由）',
      bothSources.asked[0].questions[1].detail.startsWith('当前深度思考模型：magpie/zhipu/glm-5.3。'), true)
    cfg8?.__resetTierConfig?.()

    // §8.6 无 badge 绑定 → detail「深度思考模型未设置」+ NEUTRAL 白名单诚实降级（旧行为）
    const noBadge = await runBadgeCard({ tierAnswer: { selected: [MODEL_TIER_LABELS.strong] }, routes: NEUTRAL_ROUTES }, 'tier-card-badge-none', {})
    check('§8.6 无 badge 绑定 → detail 首句「深度思考模型未设置（可先 /tier 深度 选择）。」（旧行为逐字）',
      noBadge.asked[0].questions[1].detail.startsWith('深度思考模型未设置（可先 /tier 深度 选择）。'), true)
    check('§8.7 无 badge 绑定 + NEUTRAL 白名单 → 强模型档诚实降级（不编造）',
      [noBadge.result.modelRoute === undefined,
        noBadge.receipt.includes('本会话白名单无匹配路由，沿用徽标/父路由')], [true, true])

    // §8.8 会话隔离：badge 绑定只喂本会话条目（另一会话读不到 → NEUTRAL 白名单无路由）
    const otherSession = await runBadgeCard({ tierAnswer: { selected: [MODEL_TIER_LABELS.strong] }, routes: NEUTRAL_ROUTES }, 'tier-card-badge-other', { 'tier-card-badge-only': badgeEntry(BADGE_DEEP) })
    check('§8.8 badge 绑定按会话条目隔离：别的会话读不到（NEUTRAL 白名单 → 诚实无路由）',
      [otherSession.result.modelRoute === undefined,
        otherSession.asked[0].questions[1].detail.startsWith('深度思考模型未设置')], [true, true])

    // §8.9 badge 条目存在但无 tier* 字段（只有旧三键 provider/model/effort）→ 读作空绑定
    const legacyEntry = await runBadgeCard({ tierAnswer: { selected: [MODEL_TIER_LABELS.strong] }, routes: NEUTRAL_ROUTES }, 'tier-card-badge-legacy', { 'tier-card-badge-legacy': { provider: 'ui', model: 'ui-model', effort: '' } })
    check('§8.9 徽标条目只有旧三键（无 tier* 字段）→ 绑定读作空（诚实降级，不冒充 deep 绑定）',
      [legacyEntry.result.modelRoute === undefined,
        legacyEntry.asked[0].questions[1].detail.startsWith('深度思考模型未设置')], [true, true])

    // §8.10 badge settings 服务缺失（settings = undefined）→ 静默退回，行为逐字不变
    {
      const harness = makeHarness({ tierAnswer: { selected: [MODEL_TIER_LABELS.strong] }, routes: NEUTRAL_ROUTES })
      const savedGet = harness.ctx.get
      harness.ctx.get = (service) => (service === 'settings' ? undefined : savedGet(service))
      const result = await askUserToConfirmConcurrency(harness.ctx, harness.agent, verdictOf('parallel'), DIMS)
      check('§8.10 badge settings 缺失 → 静默降级（NEUTRAL 白名单诚实无路由，不抛错）',
        [result.modelRoute === undefined, result.text.includes('本会话白名单无匹配路由')], [true, true])
    }

    // §8.11 徽标命名空间不存在（describe 空）→ 静默退回
    {
      const harness = makeHarness({ tierAnswer: { selected: [MODEL_TIER_LABELS.strong] }, routes: NEUTRAL_ROUTES })
      const savedGet11 = harness.ctx.get
      harness.ctx.get = (service) => (service === 'settings' ? { describe: async () => [] } : savedGet11(service))
      const result = await askUserToConfirmConcurrency(harness.ctx, harness.agent, verdictOf('parallel'), DIMS)
      check('§8.11 徽标命名空间不存在 → 静默降级（诚实无路由，不抛错）',
        [result.modelRoute === undefined, result.text.includes('本会话白名单无匹配路由')], [true, true])
    }

    // §8.12 端到端同源：badge 绑定经真实 /tier 命令写入徽标表 → 确认卡解析读回同一路由
    {
      const { createTierCommandHandler } = await import('../lib/command.mjs')
      const badgeTable = {}
      const ctxCmd = {
        get(service) {
          if (service === 'settings') {
            return {
              // /tier 直接指定必须命中官方白名单（ns 与 command.mjs OFFICIAL_SELECTION_NS 一致）。
              describe: async () => [
                { ns: 'subagent-model-selection-settings', value: { enabled: true, allowedModels: [{ provider: 'magpie', model: 'zhipu/glm-5.3' }, { provider: 'magpie', model: 'deepseek-v4-flash' }] }, revision: 1 },
                { ns: 'subagent-route-badge', value: { sessions: JSON.stringify(badgeTable) }, revision: 1 },
              ],
              async mutate(_ns, ops, _revision) {
                for (const op of ops) {
                  if (op.op === 'set' && Array.isArray(op.path) && op.path[0] === 'sessions') {
                    const next = JSON.parse(op.value)
                    for (const key of Object.keys(badgeTable)) delete badgeTable[key]
                    Object.assign(badgeTable, next)
                  }
                }
              },
            }
          }
          if (service === 'userQuestions') { return { async ask() { return { answers: [] } } } }
          if (service === 'agentTeams') return { isEnabled: () => false }
          return undefined
        },
        on() {},
        effect(fn) { const cleanup = fn(); return () => { if (typeof cleanup === 'function') cleanup() } },
        logger: { warn() {}, debug() {} },
        tools: { register() { return () => {} } },
      }
      const handler = createTierCommandHandler(ctxCmd, { askTimeoutMs: 50 })
      const cmdAgent = { options: { provider: 'parent', model: 'parent-model' }, session: { id: 'tier-card-badge-e2e', requestHeader: () => undefined } }
      const bound = await handler({ agent: cmdAgent, rawInput: '深度 magpie/deepseek-v4-flash' })
      const card = await runBadgeCard({ tierAnswer: { selected: [MODEL_TIER_LABELS.strong] } }, 'tier-card-badge-e2e', badgeTable)
      check('§8.12 端到端：/tier 命令写徽标表（deepProvider/Model 落盘）',
        [bound.kind, badgeTable['tier-card-badge-e2e']?.deepProvider, badgeTable['tier-card-badge-e2e']?.deepModel],
        ['success', 'magpie', 'deepseek-v4-flash'])
      check('§8.13 端到端：确认卡从徽标表读回绑定（强模型档解析 + detail 显示同一深度模型）',
        [card.result.modelRoute, card.asked[0].questions[1].detail.startsWith('当前深度思考模型：magpie/deepseek-v4-flash。')],
        [{ provider: 'magpie', model: 'deepseek-v4-flash' }, true])
    }
  } finally {
    try { cfg8?.__resetTierConfig?.() } catch {}
  }
}

console.log('\n=== 结果: ' + pass + ' 通过, ' + fail + ' 失败 ===\n')
if (fail > 0) process.exitCode = 1