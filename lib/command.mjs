/**
 * /tier —— 编辑各档位绑定模型的 DSH 会话级命令（【变更 2026-11-27 档位配置】重写）。
 *
 * 语义（与旧版「切换当前档位」的根本区别）：/tier 不再改变「本会话当前用哪个模型」，
 * 而是编辑**各档位绑定的模型**——深度思考 / 标准 / 快速 三档各自绑定到官方白名单里的
 * 一条具体路由；之后确认卡第二问等消费点在解析该档位时优先采用这层绑定
 * （lib/tools.mjs 的 resolveModelTierOf 经 readTierConfig 合并）。两层写入：
 *   - lib/tier-config.mjs：会话级内存 Map（TTL 2 小时）——档位绑定的唯一状态源；
 *   - lib/badge-sync.mjs 的 tier* 字段 API：徽标宿主会话表条目上的档位绑定字段
 *     （deepProvider/…）——纯 UI 镜像。**绝不**写 tier-state 的当前档位，
 *     **绝不**写徽标条目的 provider/model/effort（当前选择）。
 *
 * 注册方式（工作区真实先例：Delthin__dsh-plugins@main packages/fast/index.js:101-112）：
 *   ctx.inject(['commands'], (injectedCtx) => {
 *     const commands = injectedCtx.get('commands')
 *     return commands.register({ name, description, input: { hint }, handler })
 *   })
 *   handler 签名 async ({ agent, rawInput }) => ({ kind: 'success'|'error', text })
 *
 * 设计约束（六条硬约束同款纪律）：
 *  1. 可选服务一律 ctx.get?.() / ctx.inject + try/catch 静默降级（第 4 条）——
 *     commands / settings / userQuestions 服务缺失绝不影响插件加载或命令成败；
 *  2. 绝不切换当前会话模型：不 import tier-state、不写徽标当前选择三键——
 *     「编辑档位绑定」与「切换当前模型」在模块与字段两个层面隔离；
 *  3. 失败不记录：白名单校验失败 / 选择超时绝不写 tier-config（把回退冒充成
 *     用户的绑定是本项目认定的事故，确认卡侧同款不变式）；
 *  4. 不登记 ctx.effect / 不新增 ctx.on —— test.mjs [44] 把 apply 的 effect 数
 *     钉死为 5，命令注册的生命周期交由 commands 服务自身管理。
 */

import { setTierBinding, readTierBinding, clearTierBinding } from './tier-config.mjs'
import { allowedRoutesOf } from './projection.mjs'
import { sessionKeyOf } from './services.mjs'
// 【变更 2026-11-27 档位配置】只写档位绑定字段（deepProvider/…）的增量 API：
// syncTierBinding / clearTierBindingFields。旧 syncBadgeTier / clearBadgeTier
// （写 provider/model 当前选择）已不再被命令使用——/tier 绝不切换当前模型。
// W4-05（P2）：badge-sync.mjs 里 readBadgeSession / syncBadgeTier / clearBadgeTier
// 三个导出全仓生产 0 引用（syncBadgeTier 还会写旧三键），属「活着的危险死代码」。
// 删除点在该文件（不在本工位写范围）—— 已上报 lead；本文件只保留「不再使用」的事实。
import { syncTierBinding, clearTierBindingFields, readTierBindings } from './badge-sync.mjs'
// 【变更 2026-11-27 档位配置】选择器走官方 userQuestions seam（与确认卡同一套）；
// askWithDeadline 提供双保险 deadline——用户不点卡片时命令通道不能永久挂起（C3-08）。
// W4-27：提问原语来自最底层 facts-store（旧实现 import './tools.mjs' —— 命令（入口层）
// 反过来 import 1200+ 行的工具大模块，属分层倒置）。
import { askWithDeadline, ASK_TIMEOUT_MS } from './facts-store.mjs'

/**
 * 官方子代理白名单的 settings namespace（dsh-tool-subagent/model-selection-settings，
 * 结构 { enabled, allowedModels: [{provider, model}] }——与 01 徽标 client.js 的
 * SELECTION_NS 同一真相源）。命令层读取它构造选择器与直接指定的校验清单。
 */
const OFFICIAL_SELECTION_NS = 'subagent-model-selection-settings'

/** 选择器问题的 question id（官方契约：答复按 id 原样回传）。 */
const TIER_MODEL_QUESTION_ID = 'tier-model'

/** 「继承主代理」选项的 label（构造与分流共用的唯一真相源，分流只认这条字面量）。 */
const INHERIT_OPTION_LABEL = '继承主代理（不指定）'

/** 档位 id → 命令层显示名（唯一文案源）。 */
const TIER_DISPLAY_LABELS = Object.freeze({
  deep: '深度思考档',
  standard: '标准档',
  cheap: '快速档',
})

/** 档位 id → 直接指定用法里的中文档位词（/tier 深度 provider/model）。 */
const TIER_WORDS = Object.freeze({ deep: '深度', standard: '标准', cheap: '快速' })

/** 合法档位 id（与 tier-policy.TIER_IDS 同集；此处不 import，保持命令层自足）。 */
const TIER_NAMES = ['deep', 'standard', 'cheap']

/**
 * 解析 /tier 的输入。trim 后按空白切词；第一词查别名表（中英文别名并存，
 * 旧英文参数保留为别名），第二词只对档位动作有意义：
 *   - 省略 → 弹官方白名单选择器（bind-select）；
 *   - 继承（inherit/off）→ 只清该档绑定；
 *   - 其它 → 按 provider/model 直接绑定（原样保留大小写，model id 区分大小写）。
 *
 * @param {unknown} rawInput 命令原始输入（DSH 传字符串；防御非字符串）
 * @returns {{action:'status'}|{action:'inherit'}|{action:'help'}
 *   |{action:'select',tier:'deep'|'standard'|'cheap'}
 *   |{action:'clear',tier:string}
 *   |{action:'bind',tier:string,target:string}|undefined}
 *   空输入 = status（查看三档绑定）；未识别 → undefined。
 */
export function parseTierAction(rawInput) {
  if (typeof rawInput !== 'string') return undefined
  const tokens = rawInput.trim().split(/\s+/).filter((token) => token !== '')
  if (tokens.length === 0) return { action: 'status' }
  const word = tokens[0].toLowerCase()
  const tierAliases = {
    deep: 'deep', '深度': 'deep',
    standard: 'standard', '标准': 'standard',
    cheap: 'cheap', fast: 'cheap', '快速': 'cheap', '浅度': 'cheap',
  }
  const tier = tierAliases[word]
  if (tier !== undefined) {
    if (tokens.length === 1) return { action: 'select', tier }
    const second = tokens[1].toLowerCase()
    if (second === 'inherit' || second === 'off' || second === '继承') {
      return { action: 'clear', tier }
    }
    // 直接绑定目标原样拼接（不 lowercase：model id 大小写敏感）。
    return { action: 'bind', tier, target: tokens.slice(1).join(' ') }
  }
  if (word === 'inherit' || word === 'off' || word === '继承') return { action: 'inherit' }
  if (word === 'status' || word === '状态' || word === '查看' || word === 'view') return { action: 'status' }
  if (word === 'help' || word === '帮助') return { action: 'help' }
  return undefined
}

/** usage 文本（help 与未识别输入共用；单一文案源）。 */
const USAGE = [
  '用法：/tier 深度 | 标准 | 快速 | 继承 | 查看',
  '  /tier（或 /tier 查看）      显示深度思考 / 标准 / 快速 三档当前绑定',
  '  /tier 深度                  弹出官方白名单选择器，为深度思考档选模型',
  '  /tier 标准 / 快速           同上（标准档 / 快速档）；英文别名 deep/standard/cheap/fast 等价',
  '  /tier 深度 provider/model   直接绑定白名单里的模型（按第一个 / 分割）',
  '  绑定会一并带上官方白名单里的思考强度（effort）；查看与回执显示为 provider/model · effort=XX，白名单未配 effort 时只显示 provider/model。',
  '  /tier 深度 继承             只清除该档绑定（恢复继承主代理）',
  '  /tier 继承                  清除全部三档绑定',
  '档位绑定只对本会话生效（2 小时内有效）；只改档位配置，绝不改变当前会话模型。',
].join('\n')

/**
 * 读取官方白名单路由（【变更 2026-11-27 档位配置】新增）。
 *
 * 优先级：
 *   ① ctx.get('settings').describe() 里 ns='subagent-model-selection-settings' 的
 *      value.allowedModels（官方白名单的直接形态，与 01 徽标浏览器侧读的同一份）；
 *   ② 不可用 / 为空 → allowedRoutesOf(ctx, agent)（本会话投影白名单 / 父路由回退）；
 *   ③ 都空 → []（诚实降级为 no-whitelist，不编造）。
 *
 * @param {object} ctx cordis context
 * @param {object} agent 命令调用方 agent
 * @returns {Promise<Array<{provider: string, model: string, effort?: string}>>}
 */
async function officialRoutesOf(ctx, agent) {
  try {
    const settings = ctx?.get?.('settings')
    if (settings !== undefined && settings !== null && typeof settings.describe === 'function') {
      const descriptors = await settings.describe()
      if (Array.isArray(descriptors)) {
        const found = descriptors.find((descriptor) => descriptor?.ns === OFFICIAL_SELECTION_NS)
        // ── W4-04（P2）：尊重官方 enabled:false ──
        // 01 徽标侧语义（01/client.js:524-540）：allowedModels = enabled ? allowedModels : undefined
        // —— 开关关闭时白名单一条都不生效。旧实现只取 allowedModels 数组，会把**已禁用**
        // 的白名单当成可绑定清单展示给用户。enabled===false 直接视为「没有官方白名单」。
        if (found?.value?.enabled === false) return []
        const allowed = found?.value?.allowedModels
        if (Array.isArray(allowed)) {
          const routes = allowed
            .filter((route) => route !== null && typeof route === 'object'
              && typeof route.provider === 'string' && route.provider !== ''
              && typeof route.model === 'string' && route.model !== '')
            .map((route) => ({
              provider: route.provider,
              model: route.model,
              ...(typeof route.effort === 'string' && route.effort !== '' ? { effort: route.effort } : {}),
            }))
          if (routes.length > 0) return routes
        }
      }
    }
  } catch {}
  try {
    const routes = await allowedRoutesOf(ctx, agent)
    if (Array.isArray(routes) && routes.length > 0) return routes
  } catch {}
  return []
}

/**
 * 路由 → 展示串：'provider/model'，绑定带 effort 时追加 ' · effort=XX'。
 * 【Issue#7 W1】effort 是档位绑定的一部分（官方白名单条目带 effort 时 /tier 一并绑定），
 * 回执 / 查看 / 可用清单三处都经本函数呈现——漏掉 effort，用户绑了 high 也看不出来。
 * effort 缺席或空串只显示 provider/model，绝不拼出「effort=」空缀。
 */
const combinedOf = (route) => route.provider + '/' + route.model
  + (typeof route?.effort === 'string' && route.effort !== '' ? ' · effort=' + route.effort : '')

/**
 * 路由 → 直接指定命令的输入形状（只 provider/model，不带 effort）。
 * 命令语法 `/tier 深度 provider/model` 不接受 effort（effort 随白名单条目自动带入），
 * 所以「可直接指定」的示例必须用这一形态：拿 combinedOf 当示例会拼出用户抄不进去的字面量。
 */
const bindTargetOf = (route) => route.provider + '/' + route.model

/**
 * 徽标同步的后缀拼装。成功 / 失败都在既有回执上**追加**一句：回执的既有前缀
 * 逐字不变（硬约束第 5 条「只追加不替换」在命令文案上的同款纪律）。
 */
const appendBadgeSuffix = (text, outcome, successSuffix) => outcome?.ok === true
  ? text + '；' + successSuffix
  : text + '；⚠ 徽标绑定同步失败（' + String(outcome?.reason ?? 'unknown') + '），界面可能仍显示旧绑定'

/**
 * 构造「无法弹出选择」的 error 回执：列出可用模型并提示直接指定
 * （超时 / 无 userQuestions / 答复为空共用；绝不写 tier-config）。
 * 「可用：」前缀与直接指定的失败回执同款（同一清单一种写法）；示例按发起动作
 * 的档位词给出（/tier 快速 的超时提示不会让用户再去抄 /tier 深度）。
 */
const selectionFailureText = (why, routes, tier) => {
  const available = routes.length > 0 ? routes.map(combinedOf).join('、') : '（白名单为空）'
  const word = TIER_WORDS[tier] ?? '深度'
  return why + '\n可用：' + available + '\n可直接指定：/tier ' + word + ' provider/model（如 /tier ' + word + ' '
    + (routes.length > 0 ? bindTargetOf(routes[0]) : 'provider/model') + '）'
}

/**
 * 从答复里取第一条选择（官方形状 answers[0].selected[0]；兼容旧替身的
 * answer.selected[0] 平铺形状）。选不出非空字符串 → ''。
 */
function firstSelectedOf(answer) {
  const list = Array.isArray(answer?.answers) ? answer.answers : []
  const item = (list.find((entry) => entry !== null && typeof entry === 'object' && entry.id === TIER_MODEL_QUESTION_ID))
    ?? (list.length > 0 ? list[0] : undefined)
  const flat = item ?? answer
  const selected = Array.isArray(flat?.selected) ? flat.selected : []
  return typeof selected[0] === 'string' ? selected[0] : ''
}

/**
 * /tier 的 status 视图：显示三档当前绑定（W4-24：自 handler 内联分支抽出，逐字搬移）。
 *
 * 【变更 2026-11-27 badge 绑定并读】查看也读 01 徽标「深度思考代理模型」二级菜单
 * 写下的 tier* 绑定（readTierBindings，async、可选服务失败 → undefined 静默降级）。
 * 合并序与 tools.resolveModelTierOf 完全一致：badge UI 绑定 → /tier 绑定
 * （tier-config 优先）——查看显示的与档位解析真正用的是同一份真相。
 * @param {object} ctx cordis context（只做可选读取）
 * @param {string|undefined} sessionKey 会话键（undefined = 无会话 → 只显示未设置）
 * @returns {Promise<{kind: 'success', text: string}>}
 */
async function tierStatusReply(ctx, sessionKey) {
  const badgeBindings = sessionKey === undefined ? undefined : await readTierBindings(ctx, sessionKey)
  const lines = TIER_NAMES.map((tier) => {
    const badgeRoute = badgeBindings?.[tier]
    const route = sessionKey === undefined ? undefined : readTierBinding(sessionKey, tier)
    const effective = route ?? badgeRoute
    if (effective === undefined) return TIER_DISPLAY_LABELS[tier] + '：未设置（继承主代理）'
    // 徽标来源（tier-config 未覆盖）→ 标注「徽标」，让用户知道这条绑定来自 01 的 UI。
    if (route === undefined && badgeRoute !== undefined) {
      return TIER_DISPLAY_LABELS[tier] + '：' + combinedOf(badgeRoute) + '（徽标）'
    }
    return TIER_DISPLAY_LABELS[tier] + '：' + combinedOf(route)
  })
  lines.push('（以上为本会话档位绑定，2 小时内有效；只改档位配置，不改变当前模型）')
  return { kind: 'success', text: lines.join('\n') }
}

/**
 * 白名单命中项 → 可写入的绑定路由（effort 只在存在时携带，不补 undefined 字段）。
 * bind 与 select 两条路径共用，避免两份手工拼装漂移（W4-24）。
 * @param {{provider: string, model: string, effort?: string}} hit 官方白名单路由
 * @returns {{provider: string, model: string, effort?: string}}
 */
function bindableRouteOf(hit) {
  return { provider: hit.provider, model: hit.model, ...(hit.effort !== undefined ? { effort: hit.effort } : {}) }
}

/**
 * bind 动作：直接指定 provider/model（按第一个 / 分割；必须在官方白名单内）。
 * @returns {Promise<{kind: 'success'|'error', text: string}>}
 */
async function tierBindReply(ctx, sessionKey, parsed, routes, availableNote) {
  const target = String(parsed.target ?? '').trim()
  const slash = target.indexOf('/')
  if (slash <= 0 || slash === target.length - 1) {
    return {
      kind: 'error',
      text: '「' + target + '」不是 provider/model 形式（按第一个 / 分割）：可用：' + availableNote
        + '；未绑定、档位配置未更改',
    }
  }
  const provider = target.slice(0, slash).trim()
  const model = target.slice(slash + 1).trim()
  const hit = routes.find((route) => route.provider === provider && route.model === model)
  if (hit === undefined) {
    return {
      kind: 'error',
      text: '「' + provider + '/' + model + '」不在本会话官方白名单：可用：' + availableNote
        + '；未绑定、档位配置未更改',
    }
  }
  const route = bindableRouteOf(hit)
  const stored = setTierBinding(sessionKey, parsed.tier, route)
  if (stored === undefined) {
    return { kind: 'error', text: '档位操作失败：绑定写入被拒绝（非法档位或路由形状）' }
  }
  const badge = await syncTierBinding(ctx, sessionKey, parsed.tier, route)
  return {
    kind: 'success',
    text: appendBadgeSuffix(
      '「' + TIER_DISPLAY_LABELS[parsed.tier] + '」已绑定：' + combinedOf(route) + '（本会话，不改变当前模型）',
      badge,
      '徽标绑定字段已同步',
    ),
  }
}

/**
 * select 动作：弹官方白名单选择器（无第二参数的档位动作）。
 * @param {object} ctx cordis context
 * @param {object} agent 调用方 agent
 * @param {string} sessionKey 会话键（调用方保证已取到）
 * @param {object} parsed parseTierAction 结果（含 tier）
 * @param {Array<object>} routes 官方白名单路由
 * @param {string} availableNote 白名单文案（「p/m、p/m」或「（白名单为空）」）
 * @param {number} askTimeoutMs 选择器 deadline（config.askTimeoutMs 接缝 / ASK_TIMEOUT_MS）
 * @returns {Promise<{kind: 'success'|'error', text: string}>}
 */
async function tierSelectReply(ctx, agent, sessionKey, parsed, routes, availableNote, askTimeoutMs) {
  const questions = ctx?.get?.('userQuestions')
  if (questions === undefined || typeof questions.ask !== 'function') {
    return {
      kind: 'error',
      text: selectionFailureText('⚠ 本环境没有提问服务，无法弹出模型选择，档位绑定未更改', routes, parsed.tier),
    }
  }
  const request = {
    agent,
    questions: [{
      id: TIER_MODEL_QUESTION_ID,
      header: '选择模型',
      question: '选择「' + TIER_DISPLAY_LABELS[parsed.tier] + '」使用的模型',
      detail: '来自官方子代理白名单；只改档位配置，不改变当前会话模型。',
      options: [
        { label: INHERIT_OPTION_LABEL, description: '该档位不绑定模型' },
        ...routes.map((route) => ({ label: combinedOf(route), description: '官方白名单' })),
      ],
    }],
  }
  const asked = await askWithDeadline(questions, request, askTimeoutMs)
  if (asked.timedOut === true || asked.error !== undefined) {
    return {
      kind: 'error',
      text: selectionFailureText('⚠ 选择未完成（超时或提问失败），档位绑定未更改', routes, parsed.tier),
    }
  }
  const selected = firstSelectedOf(asked.answer)
  if (selected === '') {
    return {
      kind: 'error',
      text: selectionFailureText('⚠ 未获取到选择，档位绑定未更改', routes, parsed.tier),
    }
  }
  if (selected === INHERIT_OPTION_LABEL) {
    clearTierBinding(sessionKey, parsed.tier)
    const badge = await clearTierBindingFields(ctx, sessionKey, [parsed.tier])
    return { kind: 'success', text: appendBadgeSuffix('已清除' + TIER_DISPLAY_LABELS[parsed.tier] + '绑定（继承主代理）', badge, '徽标绑定字段已清除') }
  }
  const hit = routes.find((route) => combinedOf(route) === selected)
  if (hit === undefined) {
    // 理论不可达（选项来自同一份 routes），仍按诚实降级处理，绝不编造绑定。
    return {
      kind: 'error',
      text: '「' + selected + '」不在本会话官方白名单：可用：' + availableNote + '；未绑定、档位配置未更改',
    }
  }
  const route = bindableRouteOf(hit)
  const stored = setTierBinding(sessionKey, parsed.tier, route)
  if (stored === undefined) {
    return { kind: 'error', text: '档位操作失败：绑定写入被拒绝（非法档位或路由形状）' }
  }
  const badge = await syncTierBinding(ctx, sessionKey, parsed.tier, route)
  return {
    kind: 'success',
    text: appendBadgeSuffix(
      '「' + TIER_DISPLAY_LABELS[parsed.tier] + '」已绑定：' + combinedOf(route) + '（本会话，不改变当前模型）',
      badge,
      '徽标绑定字段已同步',
    ),
  }
}

/**
 * 构造 /tier 的 handler。返回的函数永远不抛：一切异常折进
 * { kind: 'error', text: '档位操作失败：…' }（命令通道的静默降级纪律）。
 *
 * W4-24（超长函数拆分）：原 161 行 handler 内联了 status / inherit / clear / bind /
 * select 五条动作分支，现在每条动作各自成函数（tierStatusReply / tierBindReply /
 * tierSelectReply），本函数只做「解析 → 分派 → 兜底 catch」三件事。
 * 拆分是纯搬移：文案、写入顺序、降级路径逐字不变。
 *
 * @param {object} ctx cordis context（只做可选读取：settings / userQuestions / 投影）
 * @param {object} [config] 插件配置；config.askTimeoutMs 可覆盖选择器 deadline（测试接缝）
 * @returns {(invocation: {agent: object, rawInput: string}) => Promise<{kind: 'success'|'error', text: string}>}
 */
export function createTierCommandHandler(ctx, config = {}) {
  return async function handler(invocation) {
    try {
      // agent / rawInput 都按必填直读（DSH 调 handler 时恒传对象）；
      // hostile getter 的异常由外层 catch 折进 error 回执，绝不冒泡。
      const agent = invocation?.agent
      const sessionKey = sessionKeyOf(agent)
      const parsed = parseTierAction(invocation.rawInput)

      // ── status（含空输入 / 查看）：显示三档当前绑定 ──
      if (parsed === undefined || parsed.action === 'help') {
        if (parsed?.action === 'help') return { kind: 'success', text: USAGE }
        return { kind: 'error', text: '未识别的输入：' + String(invocation?.rawInput ?? '') + '\n' + USAGE }
      }
      if (parsed.action === 'status') return await tierStatusReply(ctx, sessionKey)

      // 以下动作都需要会话键（绑定按会话记录）。
      if (sessionKey === undefined) {
        return { kind: 'error', text: '档位操作失败：取不到当前会话标识，档位绑定无法按会话记录' }
      }

      // ── inherit：清除全部三档绑定（内存 + 徽标字段）──
      if (parsed.action === 'inherit') {
        clearTierBinding(sessionKey)
        const badge = await clearTierBindingFields(ctx, sessionKey)
        return { kind: 'success', text: appendBadgeSuffix('已清除全部档位绑定（继承主代理）', badge, '徽标绑定字段已清除') }
      }

      // ── clear：只清一档 ──
      if (parsed.action === 'clear') {
        clearTierBinding(sessionKey, parsed.tier)
        const badge = await clearTierBindingFields(ctx, sessionKey, [parsed.tier])
        return { kind: 'success', text: appendBadgeSuffix('已清除' + TIER_DISPLAY_LABELS[parsed.tier] + '绑定（继承主代理）', badge, '徽标绑定字段已清除') }
      }

      const routes = await officialRoutesOf(ctx, agent)
      const availableNote = routes.length > 0 ? routes.map(combinedOf).join('、') : '（白名单为空）'

      // ── bind：直接指定 provider/model（按第一个 / 分割；必须在官方白名单内）──
      if (parsed.action === 'bind') return tierBindReply(ctx, sessionKey, parsed, routes, availableNote)

      // ── select：弹官方白名单选择器（无第二参数的档位动作）──
      return tierSelectReply(ctx, agent, sessionKey, parsed, routes, availableNote, config?.askTimeoutMs ?? ASK_TIMEOUT_MS)
    } catch (error) {
      return { kind: 'error', text: '档位操作失败：' + String(error?.message ?? error) }
    }
  }
}


/**
 * 注册 /tier 命令。两条路径：
 *   ① 真实宿主：ctx.inject(['commands'], …) 晚绑定（commands 服务就绪时回调注册）；
 *   ② 同步兜底：老宿主 / 测试替身没有 ctx.inject 时直接 ctx.get('commands')。
 * 真实 Cordis inject 恒存在且不同步抛 → 只走①，不会双注册。
 *
 * 降级纪律：commands 服务读不到 → 静默跳过（不告警，测试替身常态缺）；
 * 注册抛错 / inject 本身同步抛 → logger.warn 一次留线索；
 * 任何情况都不让插件加载失败，绝不向 apply 冒泡。
 *
 * @param {object} ctx cordis context
 * @param {object} [config] 插件配置（透传给 handler；askTimeoutMs 测试接缝）
 * @returns {boolean} 本次是否确认注册成功（真实宿主走晚绑定时，返回时刻
 *   回调尚未执行，恒为 false —— 注册状态本身以宿主为准）
 */
export function installTierCommand(ctx, config = {}) {
  const definition = () => ({
    name: 'tier',
    description: '配置子代理各档位使用的模型（深度/标准/快速），从官方白名单选择',
    input: { hint: '深度 | 标准 | 快速 | 继承 | 查看' },
    handler: createTierCommandHandler(ctx, config),
  })
  let registered = false
  let warned = false
  /** 降级告警：整个过程最多一条（多路失败不刷屏）。 */
  const warnDegraded = (why) => {
    if (warned) return
    warned = true
    try {
      ctx?.logger?.warn?.('team-preflight: /tier command unavailable, degraded: ' + why)
    } catch {}
  }
  /** 幂等注册：已注册 / 服务不可读 / register 抛错都安全返回，绝不向调用方冒泡。 */
  const tryRegister = (commands) => {
    if (registered) return true
    if (commands === undefined || commands === null || typeof commands.register !== 'function') return false
    try {
      commands.register(definition())
      registered = true
      return true
    } catch (error) {
      warnDegraded('register failed: ' + String(error?.message ?? error))
      return false
    }
  }
  if (typeof ctx?.inject === 'function') {
    try {
      ctx.inject(['commands'], (injectedCtx) => {
        // 服务未就绪（真实宿主只在服务可用时回调；测试替身可能同步调用）→
        // 安静退出、不告警：替身缺 commands 是常态而非故障。
        try {
          tryRegister(injectedCtx?.get?.('commands'))
        } catch (error) {
          warnDegraded('inject callback failed: ' + String(error?.message ?? error))
        }
      })
    } catch (error) {
      warnDegraded('inject threw: ' + String(error?.message ?? error))
    }
  } else {
    // 同步兜底：老宿主 / 测试替身没有 ctx.inject
    tryRegister(ctx?.get?.('commands'))
  }
  return registered
}