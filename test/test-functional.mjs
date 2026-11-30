/**
 * dsh-team-preflight 功能测试（FUNC）—— 阶段 3 契约 §4
 *
 * 与前三层的分工：
 *   test.mjs             单元：纯逻辑 + 部分 mock
 *   test-integration.mjs 结构护栏 + 契约（含真实 projection registry）
 *   test-mutation.mjs    测试网有效性（变异是否被抓）
 *   test-functional.mjs  功能：像真实 DSH 那样把插件完整用一遍
 *
 * 本文件的核心原则：
 *   1. 真实 Cordis ctx 形状：用 Proxy 复刻「未在 inject 声明、也不是 Cordis
 *      自身 API 的属性，访问时同步抛错」。假 ctx 若静默返回 undefined，
 *      会掩盖真实环境里的崩溃（本项目复现过的事故）。
 *   2. 真实工具调用链：apply → 工具注册 → 工具 execute → tools/execute
 *      waterfall（委派路由注入）→ tools/post-execute（提示）→ tools/result
 *      （路由标记）。不是直接调内部函数。
 *   3. 零依赖：只用 node:assert / node:path / node:url；用 import.meta.url
 *      自定位插件目录，可从任意 cwd 运行。
 *
 * 覆盖契约 §4.3 的 F1–F19 旅程（F16/F17 为 2026-11-19 P1-1/P1-2/P1-3 回归，
 * F18 为确认卡 detail 短句化回归：FIX3-CARD「依据」段 → X15 单块短语连排）。
 * 运行：node test/test-functional.mjs
 * 输出：=== 结果: N 通过, M 失败 ===；失败时退出码 1。
 */
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

// ── 自定位：只依赖本文件的位置，不依赖 process.cwd() ──
// 【变更 2026-11-30 仓库整理】测试脚本已集中到 test/：HERE 取插件根（上一级），相对路径基准不变。
const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PLUGIN_ENTRY = path.join(HERE, 'lib', 'index.js')
const { apply, name: pluginName } = await import(pathToFileURL(PLUGIN_ENTRY).href)
const { buildReasoningBrief } = await import(pathToFileURL(path.join(HERE, 'lib', 'concurrency.mjs')).href)

// ═══════════════════════════════════════════════════════════════
// 真实 Cordis ctx 的复刻
// ═══════════════════════════════════════════════════════════════

/** Cordis 自身 API：这些属性永远可以直接访问（不经过 inject）。 */
const CORDIS_API = new Set([
  'get', 'inject', 'effect', 'on', 'emit', 'set', 'start', 'stop',
  'logger', 'reflect', 'events', 'fiber', 'scope', 'root', 'dispose',
  'plugin', 'registry', 'runtime',
])

/** 插件声明 inject = ['tools']，因此只有 tools 是已注入服务。 */
const DECLARED_SERVICES = new Set(['tools'])

/** 等一次事件循环：apply 里的投影注册是异步的（registerPolicyProjection 返回 Promise）。 */
const tick = () => new Promise((resolve) => setTimeout(resolve, 20))

/**
 * 构造假 Agent（复刻 DSH Agent 的最小可观察形状）。
 * sessionId（X13）：可选，写入 session.id，供注入 / 自检按会话取界面选择。
 */
function makeAgent({ options = {}, header, sessionId } = {}) {
  return {
    options,
    session: {
      ...(sessionId === undefined ? {} : { id: sessionId }),
      requestHeader: () => (header === undefined ? undefined : { config: header }),
    },
  }
}

/**
 * 创建「真实 Cordis 形状」的 ctx。
 *
 * 提供的服务（全部通过 ctx.get(name) 读取，这是 Cordis 的官方可选服务访问方式）：
 *   - sessionProjections：可配置 present / missing / late，register 计数 + dispose 计数
 *   - settings：模拟 dsh-subagent-route-badge 的 namespace
 *   - agentTeams：isEnabled
 *   - tools：register / definitions / view
 *
 * Proxy 陷阱复刻 cordis/src/reflect.ts:152 的语义：
 *   未在 inject 声明、也不是 Cordis 自身 API 的属性 → 同步抛
 *   cannot get property "X" without inject
 *
 * @param {object} [options]
 * @param {'present'|'missing'|'late'} [options.projection='present']
 *   present = apply 时服务可用；missing = 永远缺失；late = apply 后手动 enableProjections()
 * @param {Array<{provider:string, model:string}>|null} [options.policy=null]
 *   stateOf(session) 返回的白名单策略
 * @param {{provider:string, model:string, effort?:string}|null} [options.uiSelection]
 *   undefined = settings 服务缺失；null = 用户选择继承父代理
 * @param {boolean} [options.team] undefined = agentTeams 服务缺失
 * @param {boolean} [options.discovery=false] list_subagent_models 是否可见
 * @param {Array<object>} [options.definitions=[]] tools.definitions() 返回的工具定义
 * @param {{ask: (request: object) => Promise<object>}} [options.userQuestions]
 *   ctx.userQuestions seam（与官方 ask_user_question 同一套）。
 *   undefined = 服务缺失（suggest_concurrency 走「未能获取用户确认」降级）。
 */
function createRealisticCtx(options = {}) {
  const state = {
    projectionsMode: options.projection ?? 'present',
    projectionsAvailable: options.projection !== 'missing' && options.projection !== 'late',
    policy: options.policy ?? null,
    uiSelection: options.uiSelection,
    // X13：可选的 sessions 会话表（对象形式，describe 时序列化成 JSON 文本）。
    sessionsTable: options.sessionsTable,
    team: options.team,
    discovery: options.discovery ?? false,
    definitions: options.definitions ?? [],
    userQuestions: options.userQuestions,
    asked: [],
    registerCount: 0,
    disposeCount: 0,
    projections: [],
    registeredTools: [],
    listeners: Object.create(null),
    effects: [],
    warns: [],
  }

  const toolsService = {
    register(definition) {
      state.registeredTools.push(definition)
      return () => {}
    },
    definitions() {
      return state.definitions
    },
    view() {
      const names = state.discovery ? ['list_subagent_models'] : []
      return {
        visible: new Map(names.map((name) => [name, { name }])),
        knownNames: new Set(names),
      }
    },
  }

  const projectionsService = {
    register(definition) {
      state.registerCount += 1
      state.projections.push(definition)
      return {
        stateOf() {
          return state.policy
        },
        async dispose() {
          state.disposeCount += 1
        },
      }
    },
  }

  const settingsService = state.uiSelection === undefined
    ? undefined
    : {
        describe: () => [{
          ns: 'subagent-route-badge',
          // X13：sessions 会话表（JSON 文本）与平铺三键独立：
          // uiSelection === null 以外的任何形状都可以同时带上会话表——这正是
          // 01 新版 badge 的写入形状（三键恒写空串哨兵 + sessions 表）。
          value: {
            provider: state.uiSelection === null ? '' : (state.uiSelection.provider ?? ''),
            model: state.uiSelection === null ? '' : (state.uiSelection.model ?? ''),
            effort: state.uiSelection === null ? '' : (state.uiSelection.effort ?? ''),
            ...(state.sessionsTable === undefined ? {} : { sessions: JSON.stringify(state.sessionsTable) }),
          },
        }],
      }

  const target = {
    get(service) {
      if (service === 'sessionProjections') {
        return state.projectionsAvailable ? projectionsService : undefined
      }
      if (service === 'settings') return settingsService
      if (service === 'agentTeams') {
        return state.team === undefined ? undefined : { isEnabled: () => state.team }
      }
      if (service === 'tools') return toolsService
      if (service === 'userQuestions') {
        if (state.userQuestions === undefined) return undefined
        // 记录每次提问，便于断言「真的发问了」而不是静默降级。
        return {
          ask(request) {
            state.asked.push(request)
            return state.userQuestions.ask(request)
          },
        }
      }
      return undefined
    },
    on(event, handler) {
      (state.listeners[event] ??= []).push(handler)
    },
    effect(fn, label) {
      const cleanup = fn()
      const entry = { label, cleanup, disposed: false }
      state.effects.push(entry)
      return () => {
        if (entry.disposed) return
        entry.disposed = true
        if (typeof cleanup === 'function') cleanup()
      }
    },
    logger: {
      warn(...args) {
        state.warns.push(args)
      },
      debug() {},
    },
    tools: toolsService,
  }

  const ctx = new Proxy(target, {
    get(obj, prop, receiver) {
      if (typeof prop === 'symbol') return Reflect.get(obj, prop, receiver)
      if (prop in obj) return Reflect.get(obj, prop, receiver)
      if (CORDIS_API.has(prop) || DECLARED_SERVICES.has(prop)) {
        return Reflect.get(obj, prop, receiver)
      }
      // 与真实 Cordis 一致：未声明服务直访 → 同步抛错，而不是 undefined
      throw new Error('cannot get property "' + String(prop) + '" without inject')
    },
    has(obj, prop) {
      return prop in obj
    },
  })

  return {
    ctx,
    state,
    /** 模拟「投影服务在 apply 之后才就绪」。 */
    enableProjections() {
      state.projectionsAvailable = true
    },
    /** 模拟插件卸载：执行 ctx.effect 登记的 cleanup。 */
    disposeEffects() {
      for (const effect of state.effects) {
        if (effect.disposed) continue
        effect.disposed = true
        if (typeof effect.cleanup === 'function') effect.cleanup()
      }
    },
    /** 取 apply 注册的工具定义。 */
    registeredTool(name) {
      return state.registeredTools.find((definition) => definition.name === name)
    },
  }
}

/**
 * 按真实 tools waterfall 语义串行执行监听器：
 *   handler(args..., next)，next() 进入下一个监听器，最后调用 terminal()。
 */
async function runWaterfall(handlers, args, terminal) {
  let index = 0
  const next = async () => {
    if (index < handlers.length) {
      const handler = handlers[index]
      index += 1
      return handler(...args, next)
    }
    return terminal()
  }
  return next()
}

/**
 * 走完整链路调用插件注册的工具：
 *   tools/execute waterfall → 工具 execute → 构造 result → tools/post-execute → tools/result
 *
 * @returns {Promise<{value: unknown, exec: object, result: object, decision: object}>}
 */
async function invokeTool(harness, toolName, args, agent) {
  const tool = harness.registeredTool(toolName)
  if (tool === undefined) throw new Error('工具未注册: ' + String(toolName))
  const exec = { name: toolName, agent, arguments: args }
  const executeHandlers = harness.state.listeners['tools/execute'] ?? []
  const downstream = await runWaterfall(executeHandlers, [exec], async () => {
    const value = await tool.execute(exec.arguments, exec)
    return { kind: 'accept', value }
  })
  const result = {
    isError: false,
    content: tool.output.render(exec.arguments, downstream.value),
  }
  const postHandlers = harness.state.listeners['tools/post-execute'] ?? []
  const decision = await runWaterfall(postHandlers, [exec, result], async () => ({ kind: 'accept' }))
  for (const observer of harness.state.listeners['tools/result'] ?? []) observer(exec, result)
  return { value: downstream.value, exec, result, decision }
}

/**
 * 走完整链路调用一次「委派工具」（subagent / subagent_fork / 变体）。
 * terminal 记录真实 dispatch 到的参数（验证注入后参数确实被下游拿到）。
 */
async function invokeDelegation(harness, { name: toolName, args, agent, result }) {
  const exec = { name: toolName, agent, arguments: args }
  let dispatched
  const executeHandlers = harness.state.listeners['tools/execute'] ?? []
  await runWaterfall(executeHandlers, [exec], async () => {
    dispatched = exec.arguments
    return { kind: 'accept' }
  })
  const finalResult = result ?? {
    isError: false,
    content: [{ type: 'text', text: 'started ' + toolName }],
  }
  const postHandlers = harness.state.listeners['tools/post-execute'] ?? []
  const decision = await runWaterfall(postHandlers, [exec, finalResult], async () => ({ kind: 'accept' }))
  for (const observer of harness.state.listeners['tools/result'] ?? []) observer(exec, finalResult)
  return { exec, dispatched, result: finalResult, decision }
}

/** 从报告里取「标签：值」形式的一行（全角冒号）。找不到返回 undefined。 */
function fieldOf(report, label) {
  const match = new RegExp('^' + label + '：\\s*(.*)$', 'm').exec(report)
  return match === null ? undefined : match[1].trim()
}

// ═══════════════════════════════════════════════════════════════
// 测试运行器：每条旅程一个 test()，逐条统计断言数
// ═══════════════════════════════════════════════════════════════
let pass = 0
let fail = 0
const journeyStats = []

function createChecker() {
  let count = 0
  return {
    get count() {
      return count
    },
    ok(value, message) {
      count += 1
      assert.ok(value, message)
    },
    equal(actual, expected, message) {
      count += 1
      assert.equal(actual, expected, message)
    },
    deepEqual(actual, expected, message) {
      count += 1
      assert.deepEqual(actual, expected, message)
    },
    includes(haystack, needle, message) {
      count += 1
      assert.ok(
        haystack.includes(needle),
        message ?? '期望包含 ' + JSON.stringify(needle) + '，实际：' + JSON.stringify(haystack),
      )
    },
    notIncludes(haystack, needle, message) {
      count += 1
      assert.ok(
        !haystack.includes(needle),
        message ?? '期望不包含 ' + JSON.stringify(needle) + '，实际：' + JSON.stringify(haystack),
      )
    },
    match(value, pattern, message) {
      count += 1
      assert.match(value, pattern, message)
    },
    throws(fn, expected, message) {
      count += 1
      assert.throws(fn, expected, message)
    },
  }
}

async function test(title, fn) {
  const t = createChecker()
  try {
    await fn(t)
    pass += 1
    journeyStats.push({ title, assertions: t.count, ok: true })
    console.log('  ✓ ' + title + '（' + t.count + ' 条断言）')
  } catch (error) {
    fail += 1
    journeyStats.push({ title, assertions: t.count, ok: false })
    console.log('  ✗ ' + title + '（第 ' + t.count + ' 条断言失败）')
    console.log('      ' + String(error?.message ?? error).split('\n').join('\n      '))
  }
}

// ═══════════════════════════════════════════════════════════════
// 公共夹具
// ═══════════════════════════════════════════════════════════════

const PARENT_ROUTE = { provider: 'magpie', model: 'parent/default', reasoningEffort: 'max' }
const UI_ROUTE = { provider: 'magpie', model: 'ui/glm', effort: 'max' }
const POLICY = [
  { provider: 'magpie', model: 'parent/default' },
  { provider: 'magpie', model: 'ui/glm' },
]

/** 官方 subagent 类工具的 schema 形状（只有 modelSelection 开启才带 provider/model）。 */
const DELEGATION_DEFINITIONS = [
  {
    name: 'subagent',
    parameters: {
      properties: {
        description: { type: 'string' },
        prompt: { type: 'string' },
        provider: { type: 'string' },
        model: { type: 'string' },
        reasoning_effort: { type: 'string' },
      },
    },
  },
  {
    // fork 不支持模型选择：即使测试里故意给它 provider/model，也不得注入（F10）
    name: 'subagent_fork',
    parameters: {
      properties: {
        description: { type: 'string' },
        prompt: { type: 'string' },
        provider: { type: 'string' },
        model: { type: 'string' },
      },
    },
  },
  {
    // - insert: 新增实例，profile 只配 agentOptions，未开启 modelSelection
    name: 'subagent_glm',
    parameters: {
      properties: {
        description: { type: 'string' },
        prompt: { type: 'string' },
      },
    },
  },
  {
    // 退化 schema：只有 provider 没有 model —— 也不得注入（保守）
    name: 'subagent_half',
    parameters: {
      properties: {
        description: { type: 'string' },
        prompt: { type: 'string' },
        provider: { type: 'string' },
      },
    },
  },
]

// ═══════════════════════════════════════════════════════════════
// F1–F18
// ═══════════════════════════════════════════════════════════════
console.log('\n=== dsh-team-preflight 功能测试（F1–F18）===\n')

await test('F1 全新安装：apply 注册 3 个工具（【B2-1 注册变更】）', async (t) => {
  const h = createRealisticCtx({ policy: POLICY, team: true, discovery: true })
  apply(h.ctx)
  await tick()

  // 【变更 2026-11-29 63-合并 M3】插件名与 cordis.patch.yml 条目 id 对齐为 subagent-route-badge
  // （M1 约束：dsh-settings namespace = 条目 id；名称 export 不再是 team-preflight）。
  t.equal(pluginName, 'subagent-route-badge', '插件名必须是 subagent-route-badge【变更 M3】')
  t.equal(h.state.registeredTools.length, 3, '【B2-1 注册变更】apply 必须注册 3 个工具')
  t.deepEqual(
    h.state.registeredTools.map((definition) => definition.name),
    ['check_subagent_selection', 'suggest_concurrency', 'send_interrupt'],
    '注册的工具名必须精确且顺序稳定',
  )
  const checkTool = h.registeredTool('check_subagent_selection')
  const suggestTool = h.registeredTool('suggest_concurrency')
  t.equal(typeof checkTool.execute, 'function', 'check_subagent_selection 必须有 execute')
  t.equal(typeof suggestTool.execute, 'function', 'suggest_concurrency 必须有 execute')
  // 描述必须与实现一致。
  // 2026-11-19：并发工具改为**默认向用户提问确认**（阻塞），
  // 因此它不再是「纯只读且可并发」——只有 ask:false 的纯咨询调用可并发。
  // V2 残留#6：描述如实化 —— 「纯只读，不改变任何状态」与 describe() 的缓存/事件副作用不符。
  t.includes(checkTool.description, '读取 settings 服务（describe），可能触及其缓存/事件',
    '自检工具描述必须如实说明读取 settings 的副作用')
  t.notIncludes(checkTool.description, '纯只读，不改变任何状态',
    '自检工具描述不得再笼统宣称「纯只读，不改变任何状态」')
  t.includes(suggestTool.description, '不派发任何子代理、不改变插件状态', '并发工具描述必须声明无副作用')
  t.includes(suggestTool.description, '默认不与其他工具并发执行', '并发工具描述必须声明默认阻塞')
  t.equal(checkTool.isConcurrencySafe(), true, '自检工具必须声明可并发')
  t.equal(suggestTool.isConcurrencySafe(), false, '并发工具默认会等用户确认，不得声明可并发')
  t.equal(suggestTool.isConcurrencySafe({ task: 'x', ask: false }), true, '纯咨询调用可并发')
  // 真实事件流必须全部接上
  t.equal(typeof h.state.listeners['tools/execute']?.[0], 'function', '必须监听 tools/execute')
  t.equal(typeof h.state.listeners['tools/post-execute']?.[0], 'function', '必须监听 tools/post-execute')
  t.equal(typeof h.state.listeners['tools/result']?.[0], 'function', '必须监听 tools/result')
  // Proxy 陷阱自检：未 inject 的 settings 直访必须同步抛错
  t.throws(() => h.ctx.settings, /cannot get property "settings" without inject/)
  t.equal(h.ctx.get('settings'), undefined, 'ctx.get("settings") 是合法的可选服务读取')
  t.equal(h.state.registerCount, 1, '全新安装应只在 apply 注册一次投影')
  t.equal(h.state.warns.length, 0, '正常安装不应有告警')
})

await test('F2 check_subagent_selection 正常路径：6 个字段齐全、结论正确', async (t) => {
  const h = createRealisticCtx({ policy: POLICY, uiSelection: null, team: true, discovery: true })
  apply(h.ctx)
  await tick()
  const agent = makeAgent({ header: PARENT_ROUTE })
  const { value: report } = await invokeTool(h, 'check_subagent_selection', {}, agent)

  t.equal(fieldOf(report, 'Team 模式'), '已开启', 'Team 模式字段')
  t.equal(fieldOf(report, '当前主代理路由'), 'magpie/parent/default / effort=max', '当前主代理路由字段')
  t.equal(fieldOf(report, '界面选择'), '继承父代理路由', '界面选择字段')
  t.equal(fieldOf(report, '本次将使用'), 'magpie/parent/default / effort=max（继承主代理）', '本次将使用字段')
  t.equal(fieldOf(report, '白名单路由'), '2 条', '白名单路由条数字段')
  t.includes(report, '\n  magpie/parent/default\n', '白名单必须列出第 1 条路由')
  t.includes(report, '\n  magpie/ui/glm\n', '白名单必须列出第 2 条路由')
  t.equal(fieldOf(report, 'list_subagent_models'), '已注册 ✓', 'list_subagent_models 字段')
  t.equal(fieldOf(report, '结论'), '✅ 可以委派', '结论行必须为可委派')
})

await test('F3 界面选择生效：「本次将使用」=== 界面选择的路由', async (t) => {
  const h = createRealisticCtx({ policy: POLICY, uiSelection: UI_ROUTE, team: true, discovery: true })
  apply(h.ctx)
  await tick()
  const agent = makeAgent({ header: PARENT_ROUTE })
  const { value: report } = await invokeTool(h, 'check_subagent_selection', {}, agent)

  t.equal(fieldOf(report, '界面选择'), 'magpie/ui/glm', '界面选择字段必须显示所选路由')
  t.equal(
    fieldOf(report, '本次将使用'),
    'magpie/ui/glm / effort=max（按界面选择自动应用）',
    '本次将使用必须精确等于界面选择（含 effort）',
  )
  t.includes(fieldOf(report, '本次将使用') ?? '', '按界面选择自动应用', '来源必须是按界面选择自动应用')
  t.equal(fieldOf(report, '结论'), '✅ 可以委派', '界面选择在白名单内时结论可委派')
})

await test('F4 显式传 provider/model：显示「显式指定」并通过白名单校验', async (t) => {
  const h = createRealisticCtx({
    policy: [{ provider: 'magpie', model: 'parent/default' }, { provider: 'magpie', model: 'explicit/model' }],
    uiSelection: null,
    team: false,
    discovery: true,
  })
  apply(h.ctx)
  await tick()
  const agent = makeAgent({ header: PARENT_ROUTE })
  const { value: report } = await invokeTool(
    h, 'check_subagent_selection', { provider: 'magpie', model: 'explicit/model' }, agent,
  )

  t.equal(fieldOf(report, '本次将使用'), 'magpie/explicit/model（显式指定）', '必须标注显式指定')
  t.match(report, /effort 已清除，使用所选模型自身默认值/, '显式传路由且未给 effort 时必须说明 effort 被清除')
  t.notIncludes(report, '不在白名单内', '白名单内的显式路由不得报警')
  t.equal(fieldOf(report, '结论'), '✅ 可以委派', '显式白名单内路由结论可委派')
})

await test('F5 白名单外显式路由：报告「委派会被拒绝」警告', async (t) => {
  const h = createRealisticCtx({
    policy: [{ provider: 'magpie', model: 'parent/default' }],
    uiSelection: null,
    team: false,
    discovery: true,
  })
  apply(h.ctx)
  await tick()
  const agent = makeAgent({ header: PARENT_ROUTE })
  const { value: report } = await invokeTool(
    h, 'check_subagent_selection', { provider: 'magpie', model: 'other/model' }, agent,
  )

  t.equal(fieldOf(report, '结论'), '⚠ 有需要留意的项', '白名单外显式路由必须给出警告结论')
  t.includes(
    report,
    '本次显式指定的 magpie/other/model 不在白名单内，委派会被拒绝',
    '必须明确写出「不在白名单内，委派会被拒绝」',
  )
})

await test('F6 无策略降级：显示「本会话未记录策略」且不抛错', async (t) => {
  const h = createRealisticCtx({
    projection: 'missing',
    uiSelection: undefined,
    team: undefined,
    discovery: false,
  })
  apply(h.ctx)
  await tick()
  const agent = makeAgent({ header: PARENT_ROUTE })
  // 投影服务缺失时，工具调用不得抛错、不得补偿性注册
  const { value: report } = await invokeTool(h, 'check_subagent_selection', {}, agent)

  t.equal(fieldOf(report, '白名单路由'), '(本会话未记录策略)', '无策略时必须诚实降级')
  t.includes(report, '显式选择仅限父代理当前路由', '无策略时必须说明显式选择只限父路由')
  t.equal(h.state.registerCount, 0, '服务缺失时 apply 不得注册（工具调用也不得补注册）')
})

await test('F7 suggest_concurrency 四种典型任务：mode / concurrency / batches / efficiency 精确', async (t) => {
  const h = createRealisticCtx({ policy: null, uiSelection: undefined, team: false, discovery: true })
  apply(h.ctx)
  await tick()
  const agent = makeAgent({ header: PARENT_ROUTE })

  const cases = [
    {
      task: '批量重命名这 50 个函数',
      mode: '并发 8 路',
      batches: '      共需 7 批（每批 8 路）',
      efficiency: '高（值得并发）',
      tier: '便宜快速档',
    },
    {
      task: '先分析架构问题，然后重构核心模块',
      mode: '串行（按序执行）',
      batches: null,
      efficiency: '—（并发无收益）',
      tier: '深度档',
    },
    {
      task: '帮我看看这个函数',
      mode: '不派发（主会话直接做）',
      batches: null,
      efficiency: '不建议派发',
      tier: '标准档',
    },
    {
      task: '审查这 8 个模块的架构设计，每个都要深度分析',
      mode: '并发 4 路',
      batches: '      共需 2 批（每批 4 路）',
      efficiency: '中（可并发，收益一般）',
      tier: '深度档',
    },
  ]

  t.equal(cases.length, 4, '必须覆盖四种典型任务')
  for (const sample of cases) {
    const { value: report } = await invokeTool(h, 'suggest_concurrency', { task: sample.task }, agent)
    t.equal(fieldOf(report, '建议'), sample.mode, '「' + sample.task + '」的机制/并发数')
    if (sample.batches === null) {
      t.notIncludes(report, '共需 ', '「' + sample.task + '」不应出现分批行')
    } else {
      t.includes(report, sample.batches, '「' + sample.task + '」的分批必须精确')
    }
    t.equal(fieldOf(report, '效率'), sample.efficiency, '「' + sample.task + '」的效率档')
    t.equal(fieldOf(report, '模型档'), sample.tier, '「' + sample.task + '」的模型档')
  }
})

await test('F8 委派注入：subagent 带 modelSelection schema 时注入 provider/model', async (t) => {
  const h = createRealisticCtx({
    policy: [{ provider: 'magpie', model: 'ui/glm' }],
    uiSelection: { provider: 'magpie', model: 'ui/glm', effort: 'high' },
    team: true,
    discovery: true,
    definitions: DELEGATION_DEFINITIONS,
  })
  apply(h.ctx)
  await tick()
  const agent = makeAgent({ header: PARENT_ROUTE })

  const subagentDef = h.state.definitions.find((definition) => definition.name === 'subagent')
  t.ok(subagentDef, 'fixture 必须含 subagent 定义')
  t.ok(
    'provider' in (subagentDef.parameters.properties ?? {}) && 'model' in (subagentDef.parameters.properties ?? {}),
    'subagent schema 必须同时含 provider 与 model（注入前提）',
  )

  const originalArgs = Object.freeze({ description: 'alpha', prompt: 'x' })
  const { exec, dispatched } = await invokeDelegation(h, { name: 'subagent', args: originalArgs, agent })

  t.equal(exec.arguments.provider, 'magpie', '必须注入 provider')
  t.equal(exec.arguments.model, 'ui/glm', '必须注入 model')
  t.equal(exec.arguments.reasoning_effort, 'high', '界面选择的 effort 必须一并注入')
  t.equal(originalArgs.provider, undefined, '原始（deepFreeze）参数不得被原地修改')
  t.ok(exec.arguments !== originalArgs, '必须替换为新对象而不是原地改')
  t.equal(dispatched, exec.arguments, '下游 dispatch 必须拿到注入后的参数对象')
})

await test('F9 委派注入：不含 modelSelection 的实例不注入（保守）', async (t) => {
  const h = createRealisticCtx({
    policy: [{ provider: 'magpie', model: 'ui/glm' }],
    uiSelection: { provider: 'magpie', model: 'ui/glm', effort: 'high' },
    team: true,
    discovery: true,
    definitions: DELEGATION_DEFINITIONS,
  })
  apply(h.ctx)
  await tick()
  const agent = makeAgent({ header: PARENT_ROUTE })

  const glmDef = h.state.definitions.find((definition) => definition.name === 'subagent_glm')
  t.ok(glmDef, 'fixture 必须含 subagent_glm 定义')
  t.ok(
    !('provider' in (glmDef.parameters.properties ?? {})) && !('model' in (glmDef.parameters.properties ?? {})),
    'subagent_glm schema 不得含 provider/model（模拟 modelSelection 关闭）',
  )

  const glmArgs = Object.freeze({ description: 'glm', prompt: 'y' })
  const glmRun = await invokeDelegation(h, { name: 'subagent_glm', args: glmArgs, agent })
  t.equal(glmRun.exec.arguments, glmArgs, 'subagent_glm 的参数必须原样不动')
  t.equal('provider' in glmRun.exec.arguments, false, 'subagent_glm 不得被注入 provider')
  t.equal(glmRun.dispatched, glmArgs, '下游必须拿到原始参数')

  const halfArgs = Object.freeze({ description: 'half', prompt: 'z' })
  const halfRun = await invokeDelegation(h, { name: 'subagent_half', args: halfArgs, agent })
  t.equal(halfRun.exec.arguments, halfArgs, '只有 provider 没有 model 的退化 schema 也不得注入')
  t.equal('model' in halfRun.exec.arguments, false, '退化 schema 不得被注入 model')
})

await test('F10 subagent_fork 不注入：即使 schema 含 provider/model', async (t) => {
  const h = createRealisticCtx({
    policy: [{ provider: 'magpie', model: 'ui/glm' }],
    uiSelection: { provider: 'magpie', model: 'ui/glm', effort: 'high' },
    team: true,
    discovery: true,
    definitions: DELEGATION_DEFINITIONS,
  })
  apply(h.ctx)
  await tick()
  const agent = makeAgent({ header: PARENT_ROUTE })

  const forkDef = h.state.definitions.find((definition) => definition.name === 'subagent_fork')
  t.ok(forkDef, 'fixture 必须含 subagent_fork 定义')
  t.ok(
    'provider' in (forkDef.parameters.properties ?? {}) && 'model' in (forkDef.parameters.properties ?? {}),
    'fixture 必须故意给 fork 含 provider/model（证明是名字规则排除，不是 schema 探测排除）',
  )

  const forkArgs = Object.freeze({ description: 'fork', prompt: 'q' })
  const run = await invokeDelegation(h, { name: 'subagent_fork', args: forkArgs, agent })
  t.equal(run.exec.arguments, forkArgs, 'subagent_fork 参数必须原样不动')
  t.equal('provider' in run.exec.arguments, false, 'subagent_fork 不得被注入 provider')
})

await test('F11 post-execute 提示：含路由、含 Team 状态、相同内容不重复', async (t) => {
  const h = createRealisticCtx({
    policy: [{ provider: 'magpie', model: 'ui/glm' }],
    uiSelection: { provider: 'magpie', model: 'ui/glm', effort: 'high' },
    team: true,
    discovery: true,
    definitions: DELEGATION_DEFINITIONS,
  })
  apply(h.ctx)
  await tick()
  const agent = makeAgent({ header: PARENT_ROUTE })

  const first = await invokeDelegation(h, { name: 'subagent', args: { description: 'alpha', prompt: 'x' }, agent })
  t.equal((first.decision.additionalContexts ?? []).length, 1, '第一次委派必须发一条提示')
  const message = first.decision.additionalContexts[0]
  t.equal(message?.source?.kind, 'team-preflight', '提示 source.kind 必须是 team-preflight')
  t.equal(message?.source?.form, 'snapshot', '提示必须使用 snapshot 形式')
  const text = message?.content?.[0]?.text ?? ''
  t.includes(text, '子代理路由：magpie/ui/glm / effort=high（按界面选择自动应用）', '提示必须含路由与来源')
  t.includes(text, 'Team 已开启', '提示必须含 Team 状态')

  const second = await invokeDelegation(h, { name: 'subagent', args: { description: 'beta', prompt: 'y' }, agent })
  t.equal((second.decision.additionalContexts ?? []).length, 0, '相同内容的提示不得重复发送')
})

await test('F12 tools/result 路由标记：content 含 delegated with <route>', async (t) => {
  const h = createRealisticCtx({
    policy: [{ provider: 'magpie', model: 'ui/glm' }],
    uiSelection: { provider: 'magpie', model: 'ui/glm', effort: 'high' },
    team: true,
    discovery: true,
    definitions: DELEGATION_DEFINITIONS,
  })
  apply(h.ctx)
  await tick()
  const agent = makeAgent({ header: PARENT_ROUTE })

  const originalResult = { isError: false, content: [{ type: 'text', text: 'started subagent alpha' }] }
  const first = await invokeDelegation(h, {
    name: 'subagent', args: { description: 'alpha', prompt: 'x' }, agent, result: originalResult,
  })
  const blocks = first.decision.content ?? []
  t.equal(blocks[0]?.text, 'started subagent alpha', '工具原始输出必须保留且排第一')
  t.includes(
    blocks.at(-1)?.text ?? '',
    '[team-preflight] delegated with magpie/ui/glm / effort=high',
    '必须追加实际路由标记',
  )

  // 第二次委派：去重只作用于提示，不吞掉路由标记
  const second = await invokeDelegation(h, { name: 'subagent', args: { description: 'beta', prompt: 'y' }, agent })
  const secondBlocks = second.decision.content ?? []
  t.ok(
    secondBlocks.some((block) => block.text?.includes('[team-preflight] delegated with magpie/ui/glm / effort=high')),
    '第二次委派仍必须有路由标记（去重不得吞标记）',
  )
})

await test('F13 P1-2 回归：工具执行不注册，register 次数恒为 1', async (t) => {
  // 场景 A：apply 时投影服务可用 → 只注册 1 次，之后的工具调用不得再注册
  const h = createRealisticCtx({ policy: POLICY, uiSelection: null, team: true, discovery: true })
  apply(h.ctx)
  await tick()
  t.equal(h.state.registerCount, 1, 'apply 后 register 次数必须为 1')

  const agent = makeAgent({ header: PARENT_ROUTE })
  for (let i = 0; i < 5; i += 1) {
    await invokeTool(h, 'check_subagent_selection', {}, agent)
  }
  for (let i = 0; i < 5; i += 1) {
    await invokeTool(h, 'suggest_concurrency', { task: '检查这 10 个文件' }, agent)
  }
  await tick()
  t.equal(h.state.registerCount, 1, '连续 10 次工具调用后 register 次数仍必须为 1')
  t.equal(h.state.disposeCount, 0, '正常工具执行不得 dispose 共享投影')

  // 场景 B：apply 时投影服务缺失（历史上的 P1-2 触发条件）→ 工具执行不得补注册
  const late = createRealisticCtx({
    projection: 'late',
    policy: [{ provider: 'magpie', model: 'ui/glm' }],
    uiSelection: null,
    team: true,
    discovery: true,
  })
  apply(late.ctx)
  await tick()
  t.equal(late.state.registerCount, 0, '服务未就绪时 apply 后 register 次数必须为 0')
  late.enableProjections()
  for (let i = 0; i < 10; i += 1) {
    await invokeTool(late, 'check_subagent_selection', {}, agent)
  }
  await tick()
  t.equal(late.state.registerCount, 0, '服务晚到后工具执行也不得补偿性注册（P1-2）')
  const degraded = await invokeTool(late, 'check_subagent_selection', {}, agent)
  t.includes(degraded.value, '(本会话未记录策略)', '服务晚到必须诚实降级为「本会话未记录策略」')
})

await test('F14 卸载清理：ctx.effect cleanup 后 dispose 恰好 1 次，无泄漏', async (t) => {
  const h = createRealisticCtx({ policy: POLICY, uiSelection: null, team: true, discovery: true })
  apply(h.ctx)
  await tick()

  // round-7/8/10/FIX16：apply 登记 5 个 effect；W4-26 再 +1（委派后提示 disposer）。
  //   ① 投影单元（原有）
  //   ② 并发闸的清理函数（R2-04：必须接线，否则确认状态跨重载泄漏）
  //   ③ 进度闸的清理函数（round-8）
  //   ④ 完成提醒的清理函数（round-10）
  //   ⑤ 子代理卡死看门狗的清理函数（FIX16：timer + 记录集合）
  //   ⑥ 委派后提示（installPostExecuteNotice）的 disposer（W4-26：旧实现直接丢弃 → 监听器泄漏）
  // 【变更 2026-11-28 W4-26 跨工位】5 → 6：index.js 新增第 ⑥ 个 effect（它自己的注释也写明
  // 「fakeCtx 基线 5 → 6」）。本条不是本工位引入；原因是产品修复必须把 disposer 接到
  // ctx.effect 才能覆盖主动 dispose 路径。原 5 条 effect 的语义逐条不变。
  t.equal(h.state.effects.length, 6, 'apply 必须登记 6 个 effect（投影 + 并发闸 + 进度闸 + 完成提醒 + 卡死看门狗 + 委派后提示 disposer）')
  // 不依赖登记顺序：按标签查找投影 effect
  const projectionEffect = h.state.effects.find((entry) => entry?.label === 'team-preflight: session policy projection')
  t.ok(projectionEffect !== undefined, '必须存在投影 effect（标签正确）')
  t.equal(h.state.registerCount, 1, '卸载前 register 次数为 1')

  h.disposeEffects()
  t.equal(h.state.disposeCount, 1, 'ctx.effect cleanup 必须恰好 dispose 1 次')

  const agent = makeAgent({ header: PARENT_ROUTE })
  const { value: report } = await invokeTool(h, 'check_subagent_selection', {}, agent)
  t.includes(report, '(本会话未记录策略)', '卸载后读路径必须降级，不得复活已释放的投影')
  t.equal(h.state.registerCount, 1, '卸载后的工具调用不得重新注册（无泄漏）')
  t.equal(h.state.disposeCount, 1, '卸载后不得再发生 dispose')
})

await test('F15 并发调用：10 路并发 check_subagent_selection 结果一致且只注册 1 次', async (t) => {
  const h = createRealisticCtx({ policy: POLICY, uiSelection: null, team: true, discovery: true })
  apply(h.ctx)
  await tick()
  const agent = makeAgent({ header: PARENT_ROUTE })

  const runs = await Promise.all(
    Array.from({ length: 10 }, () => invokeTool(h, 'check_subagent_selection', {}, agent)),
  )
  const reports = runs.map((run) => run.value)
  t.equal(reports.length, 10, '必须真的发起 10 路并发调用（守卫：样本不能为空）')
  t.ok(reports.every((report) => typeof report === 'string' && report.length > 0), '每路都必须返回非空报告')
  t.equal(new Set(reports).size, 1, '10 路并发的结果必须完全一致')
  t.includes(reports[0], '子代理开工自检', '返回内容必须是自检报告')
  t.equal(h.state.registerCount, 1, '10 路并发也只得注册 1 次')
  t.equal(h.state.disposeCount, 0, '正常并发不得 dispose')
  t.equal(h.state.warns.length, 0, '正常并发不应产生告警')
})

await test('F16 P1-1/P1-2 输出级：无策略显式路由与 reasoning_effort 完整性', async (t) => {
  // 与 F5 的区别：F5 是「有策略但路由不在白名单」；
  // F16 是 P1-1 的原始缺陷场景 —— policy 读不到（projection missing）时，
  // 官方只允许父代理当前路由。早先校验用原始 allowed（undefined）直接跳过，
  // 把必被拒绝的显式非父路由误报成「✅ 可以委派」。
  const h = createRealisticCtx({
    projection: 'missing',
    uiSelection: undefined,
    team: undefined,
    discovery: true,
  })
  apply(h.ctx)
  await tick()
  const agent = makeAgent({ header: PARENT_ROUTE })

  // ① 显式非父路由（无策略）
  const { value: rejected } = await invokeTool(
    h, 'check_subagent_selection', { provider: 'magpie', model: 'not-allowed' }, agent,
  )
  t.includes(rejected, '本会话未记录策略', '无策略时必须先诚实降级')
  t.includes(rejected, '不在白名单内，委派会被拒绝', 'P1-1：显式非父路由必须报告会被拒绝')
  t.equal(fieldOf(rejected, '结论'), '⚠ 有需要留意的项', 'P1-1：结论必须是警告')

  // ② 显式父路由（无策略）→ 合法
  const { value: accepted } = await invokeTool(
    h, 'check_subagent_selection', { provider: 'magpie', model: 'parent/default' }, agent,
  )
  t.equal(fieldOf(accepted, '结论'), '✅ 可以委派', 'P1-1：显式父路由在无策略时合法')
  t.notIncludes(accepted, '不在白名单内，委派会被拒绝', 'P1-1：合法路由不得误报')

  // ③ 只给 reasoning_effort（无策略）→ 官方必拒
  const { value: effortOnly } = await invokeTool(
    h, 'check_subagent_selection', { reasoning_effort: 'max' }, agent,
  )
  t.includes(
    effortOnly,
    'reasoning_effort 必须与 provider+model 同时给出',
    'P1-2：只给 effort 必须报告官方拒绝原因',
  )
  t.equal(fieldOf(effortOnly, '结论'), '⚠ 有需要留意的项', 'P1-2：只给 effort 时结论必须是警告')

  // ④ provider+model+effort 齐备 → 不再报该警告
  const { value: complete } = await invokeTool(
    h, 'check_subagent_selection',
    { provider: 'magpie', model: 'parent/default', reasoning_effort: 'max' },
    agent,
  )
  t.notIncludes(
    complete,
    'reasoning_effort 必须与 provider+model 同时给出',
    'P1-2：三字段齐备时不得再报该警告',
  )
  t.equal(fieldOf(complete, '结论'), '✅ 可以委派', '三字段齐备且路由合法 → 可委派')

  // ⑤ V2 残留#5（t3 问题9）：provider/model 必须成对且非空 —— 对齐官方 model-selection.ts
  //    （字段存在判定 + must be supplied together + must be non-empty）。修前这些场景误报「✅ 可以委派」。
  const { value: pairOnly } = await invokeTool(
    h, 'check_subagent_selection', { provider: 'magpie' }, agent,
  )
  t.includes(pairOnly, '必须成对给出', 'V2#5：仅给 provider（缺 model）必须报「成对」问题')
  t.equal(fieldOf(pairOnly, '结论'), '⚠ 有需要留意的项', 'V2#5：半对参数结论必须是警告（不得谎报可委派）')

  const { value: emptyBoth } = await invokeTool(
    h, 'check_subagent_selection', { provider: '', model: '' }, agent,
  )
  t.includes(emptyBoth, '不能是空字符串', 'V2#5：空串 provider/model 必须报「非空」问题')
  t.equal(fieldOf(emptyBoth, '结论'), '⚠ 有需要留意的项', 'V2#5：空串参数结论必须是警告')

  const { value: emptyProvider } = await invokeTool(
    h, 'check_subagent_selection', { provider: '', model: 'parent/default' }, agent,
  )
  t.includes(emptyProvider, '不能是空字符串', 'V2#5：provider 空串 + model 非空 必须报「非空」问题')
})

await test('F17 P1-3 用户改选一致性：覆盖版不得残留并行执行指令', async (t) => {
  // 审计 P1-3：用户明确改选「改为串行 / 不派发」后，若仍返回按「建议」生成的
  // 原报告，模型会同时看到「请按用户选择执行」与「这 N 路必须在同一条消息里
  // 一起发起」—— 同框矛盾。修法是改选时整段换成 buildOverrideReport。
  //
  // 本节断言三件事：
  //   1. 覆盖版确实记录了用户选择（含「与建议不同」提示）；
  //   2. 覆盖版含「已按用户选择覆盖」与原建议摘要（信息不丢）；
  //   3. 覆盖版**不含**任何并行执行指令（执行要点 / 这 N 路必须在 /
  //      分多条消息会变成串行 / 无任务板降级建议）。
  const PARALLEL_TASK = '审查这 8 个模块的架构设计，每个都要深度分析'

  /** 构造「用户选了指定 label」的 ctx。team:false 让原报告会带无任务板降级建议。 */
  const harnessWithChoice = (matcher) => {
    const h = createRealisticCtx({
      policy: null,
      uiSelection: undefined,
      team: false,
      discovery: true,
      userQuestions: {
        async ask(request) {
          const question = request.questions[0]
          const picked = question.options.find((option) => matcher(option.label))
          t.ok(picked !== undefined, '确认卡必须提供该选项：' + String(matcher))
          return { answers: [{ id: question.id, selected: [picked.label] }] }
        },
      },
    })
    apply(h.ctx)
    return h
  }

  const agent = makeAgent({ header: PARENT_ROUTE })

  // ── 基线：先证明「按建议执行」时原报告**确实**含这些并行指令 ──
  // 否则下面的「不含」断言可能是恒真的（空集假阳性）。
  const recommended = harnessWithChoice((label) => label.includes('（推荐）'))
  await tick()
  const { value: baseReport } = await invokeTool(
    recommended, 'suggest_concurrency', { task: PARALLEL_TASK }, agent,
  )
  t.includes(baseReport, '执行要点（官方要求）', '基线：按建议执行时报告必须含执行要点')
  t.includes(baseReport, '这 4 路必须在', '基线：按建议执行时报告必须含「这 N 路必须在」')
  t.includes(baseReport, '分多条消息会变成串行', '基线：按建议执行时报告必须含分消息警告')
  t.includes(baseReport, '若无任务板，建议降到', '基线：Team 未开启且并发>2 时必须含降级建议')

  // ── 用户改选「一件件做，不并发」──
  // 【人话化变更 2026-11-26】选项 label「改为串行（按序执行）」→「一件件做，不并发」
  const serialRun = harnessWithChoice((label) => label.includes('一件件做，不并发'))
  await tick()
  t.equal(serialRun.state.asked.length, 0, '确认卡尚未发出（前置守卫）')
  const { value: serialReport } = await invokeTool(
    serialRun, 'suggest_concurrency', { task: PARALLEL_TASK }, agent,
  )
  t.equal(serialRun.state.asked.length, 1, '必须真的向用户发问（不是静默降级）')

  t.includes(serialReport, '已按用户选择覆盖', 'P1-3：标题必须标明已覆盖')
  t.includes(serialReport, '用户确认：一件件做，不并发', 'P1-3：必须记录用户的选择')
  t.includes(serialReport, '请按用户选择执行', 'P1-3：必须提示按用户选择执行')
  t.includes(serialReport, '（注意：与建议不同', 'P1-3：必须标注与建议不同')
  t.includes(serialReport, '原建议：并发 4 路（已覆盖）', 'P1-3：必须保留原建议摘要并标已覆盖')
  t.includes(serialReport, '任务：' + PARALLEL_TASK, 'P1-3：覆盖版必须保留任务描述')

  t.notIncludes(serialReport, '执行要点（官方要求）', 'P1-3：覆盖版不得含并行执行要点')
  t.notIncludes(serialReport, '这 4 路必须在', 'P1-3：覆盖版不得含「这 N 路必须在」')
  t.notIncludes(serialReport, '分多条消息会变成串行', 'P1-3：覆盖版不得含分消息串行警告')
  t.notIncludes(serialReport, '若无任务板，建议降到', 'P1-3：覆盖版不得含无任务板降级建议')
  // 注意：按行首判定 —— 「原建议：并发 4 路（已覆盖）」里天然含子串「建议：并发」，
  // 用 includes 会恒假（不是真阳性）。真正要禁的是独立的「建议：…」结论行。
  t.ok(
    !serialReport.split('\n').some((line) => line.startsWith('建议：')),
    'P1-3：覆盖版不得再给出独立的「建议：…」结论行',
  )

  // ── 用户改选「不用助手，我直接做」──
  // 【人话化变更】「不派发，主会话直接做」→「不用助手，我直接做」
  const noneRun = harnessWithChoice((label) => label.includes('不用助手'))
  await tick()
  const { value: noneReport } = await invokeTool(
    noneRun, 'suggest_concurrency', { task: PARALLEL_TASK }, agent,
  )
  t.equal(noneRun.state.asked.length, 1, '不派发场景也必须真的发问')
  t.includes(noneReport, '已按用户选择覆盖', 'P1-3：不派发时标题同样标明已覆盖')
  t.includes(noneReport, '用户确认：不用助手', 'P1-3：必须记录「不用助手」选择')
  t.includes(noneReport, '请按用户选择执行', 'P1-3：不派发时也必须提示按用户选择执行')
  t.notIncludes(noneReport, '执行要点（官方要求）', 'P1-3：不派发时不得含并行执行要点')
  t.notIncludes(noneReport, '这 4 路必须在', 'P1-3：不派发时不得含「这 N 路必须在」')
  t.notIncludes(noneReport, '若无任务板，建议降到', 'P1-3：不派发时不得含无任务板降级建议')

  // ── 对照：ask:false 的纯咨询路径仍给完整报告（覆盖逻辑不得外溢）──
  const quiet = createRealisticCtx({ policy: null, uiSelection: undefined, team: false, discovery: true })
  apply(quiet.ctx)
  await tick()
  const { value: quietReport } = await invokeTool(
    quiet, 'suggest_concurrency', { task: PARALLEL_TASK, ask: false }, agent,
  )
  t.includes(quietReport, '四维评分', 'ask:false 仍返回完整报告')
  t.includes(quietReport, '执行要点（官方要求）', 'ask:false 的报告不得被覆盖逻辑改写')
  t.notIncludes(quietReport, '已按用户选择覆盖', 'ask:false 不得出现覆盖版标题')
})

await test('F18 X17 确认卡 detail 改 Markdown 列表：粗体评定 + 「- 」分项，瓶颈/判据进卡片，不误伤 options', async (t) => {
  // 更新前后语义对照（X17，2026-11-24）：
  //   修前（FIX3-CARD）：detail 末尾追加「依据：」段 = 四维摘要一行 +
  //     ≤ 3 条 renderFacts 模板理由（「检测到可并行信号…」），按换行逐行排版。
  //   修后（X17）：宿主 QuestionComposer 用 <MarkdownText text={detail}> 渲染 →
  //     · detail 改为 Markdown 无序列表：首行粗体评定 + 空行 + 每项「- 标签：」；
  //     · 瓶颈/判据改用 ≤ 40 字完整句版（brief.bottleneckBrief / basisBrief，
  //       与推理报告同一次分析），完整长句仍在工具返回的报告里；
  //     · renderFacts 模板句与四维摘要（给模型的判定信号）退出卡片；
  //     · 旧「依据：」标题段不再出现。
  //   不变：options 三项与推荐项、question id / header、真实调用链。
  //
  // 本旅程走真实链路（invokeTool：tools/execute waterfall → 工具 execute →
  // tools/post-execute → tools/result），只把 userQuestions 换成记录型 mock，
  // 因此断言的是「用户真正会看到的卡片正文」，而不是内部函数返回值。
  const PARALLEL_TASK = '审查这 8 个模块的架构设计，每个都要深度分析'
  const asked = []
  const h = createRealisticCtx({
    policy: null,
    uiSelection: undefined,
    team: true,
    discovery: true,
    userQuestions: {
      async ask(request) {
        asked.push(request)
        const question = request.questions[0]
        return { answers: [{ id: question.id, selected: [question.options[0].label] }] }
      },
    },
  })
  apply(h.ctx)
  await tick()
  const agent = makeAgent({ header: PARENT_ROUTE })

  t.equal(asked.length, 0, '前置：确认卡尚未发出')
  const { value: report } = await invokeTool(h, 'suggest_concurrency', { task: PARALLEL_TASK }, agent)
  t.equal(asked.length, 1, '必须真的向用户发问（不是静默降级）')

  const question = asked[0].questions[0]
  const detail = question.detail
  const brief = buildReasoningBrief(PARALLEL_TASK)
  const items = detail.split('\n').map((s) => s.trim()).filter((s) => s.startsWith('- '))

  // ── Markdown 列表硬结构（X17 修法本体）──
  t.notIncludes(detail, ' • ', 'detail 不含旧「•」分隔符（旧格式清除）')
  t.ok(detail.includes('\n\n'), 'detail 首行评定与列表之间用空行分隔（Markdown 段落）')
  t.ok(items.length >= 4, 'detail 含 ≥ 4 个「- 」列表项')
  t.deepEqual(items.filter((s) => !s.includes('：')), [], '每个列表项都有「：」标签（逐行可定位）')
  t.ok(detail.startsWith('**评定：'), 'detail 以粗体「评定：」开头')

  // ── 瓶颈 / 判据短语段（信息密度不低于原 renderFacts bullet）──
  t.includes(detail, '瓶颈：', '卡片必须含瓶颈短语段')
  t.includes(detail, '判据：', '卡片必须含判据短语段')
  t.includes(detail, brief.bottleneckBrief, '瓶颈段 = brief.bottleneckBrief（与报告同一次分析）')
  t.includes(detail, brief.basisBrief, '判据段 = brief.basisBrief（与报告同一次分析）')
  // 【截断病修复 2026-11-26】这两段预算 24 → 40（BRIEF_SENT_MAX：电报体改完整句），
  // 且不许字符级截断（卡面不得出现省略号）。
  t.ok(Array.from(brief.bottleneckBrief).length <= 40 && Array.from(brief.basisBrief).length <= 40,
    '瓶颈/判据完整句 ≤ 40 字（BRIEF_SENT_MAX，由 24 放宽）')
  t.ok(!brief.bottleneckBrief.includes('…') && !brief.basisBrief.includes('…'),
    '瓶颈/判据无省略号（禁止字符级截断）')

  // ── 旧结构退出：依据段 / 四维摘要 / renderFacts 模板句 ──
  t.notIncludes(detail, '依据：', '旧「依据：」标题段不再出现')
  t.notIncludes(detail, '可并行性', '四维摘要退出卡片（信号留给报告）')
  t.notIncludes(detail, '检测到可并行信号', 'renderFacts 模板句不进卡片')
  t.notIncludes(detail, '未检测到明显难度信号', 'renderFacts 模板句不进卡片')

  // ── 完整长句仍在报告里（卡片删的是排版，不是信息）──
  t.includes(String(report), '瓶颈：' + brief.bottleneck, '完整瓶颈长句仍在报告「瓶颈：」行')
  t.includes(String(report), '依据：' + brief.basis, '完整判据长句仍在报告「依据：」行')
  t.includes(String(report), '四维评分', '四维摘要仍在完整报告（卡片不再展示）')

  // ── 原有信息仍在（短句化/人话化是换说法，不是删信息）──
  // 【人话化变更 2026-11-26】「模型档：深度档」→「模型：强模型（更仔细、更慢、更贵）」
  t.includes(detail, '模型：', '卡片仍保留「模型：」段')
  t.includes(detail, '效率：', '卡片仍保留「效率：」段')
  // 【人话化变更】「加速比约 4.0×」→「4 路同跑，约快 4 倍」
  t.match(detail, /效率：\d+ 路同跑，约快 \d+(\.\d)? 倍/, '效率段写成人话（几路同跑 / 快几倍）')

  // ── options 未被改坏：3 个选项、首个是推荐项 ──
  t.equal(question.options.length, 3, '卡片必须仍是 3 个选项')
  t.includes(question.options[0].label, '（推荐）', '首个选项必须仍是推荐项')
  t.equal(question.id, 'concurrency-plan', '提问 id 保持稳定')
  t.includes(question.header, '并发方案确认', '卡片标题保持稳定')
})

await test('F19 X13 会话化：两个会话各自注入各自的路由（settings sessions 会话表）', async (t) => {
  // X13 根因：旧版徽标把「选中子代理路由」存插件全局 settings（平铺三键），
  // 所有对话共享同一个选中路由，而官方主模型是每会话独立的。
  // 方案 A（用户拍板）：settings value 加第四键 sessions（string，存 JSON 会话表
  // { [sessionId]: {provider, model, effort} }），读取方按当前会话 id 取条目。
  // 本旅程用三个会话走完整委派链（waterfall → 工具体 → post-execute → result），
  // 断言：两个会话各自注入各自的；表里没有的会话回退空串三键 → 继承。
  const h = createRealisticCtx({
    policy: [{ provider: 'magpie', model: 'ui/glm' }, { provider: 'magpie', model: 'ui/other' }],
    uiSelection: null,
    sessionsTable: {
      'sess-alpha': { provider: 'magpie', model: 'ui/glm', effort: 'high' },
      'sess-beta': { provider: 'magpie', model: 'ui/other', effort: '' },
    },
    team: true,
    discovery: true,
    definitions: DELEGATION_DEFINITIONS,
  })
  apply(h.ctx)
  await tick()

  // ── 会话 alpha：注入自己的 ui/glm + effort=high ──
  const alpha = makeAgent({ header: PARENT_ROUTE, sessionId: 'sess-alpha' })
  const runA = await invokeDelegation(h, { name: 'subagent', args: { description: 'a', prompt: 'x' }, agent: alpha })
  t.equal(runA.exec.arguments.provider, 'magpie', '会话 alpha 注入 provider')
  t.equal(runA.exec.arguments.model, 'ui/glm', '会话 alpha 注入自己的 model')
  t.equal(runA.exec.arguments.reasoning_effort, 'high', '会话 alpha 的 effort 一并注入')
  t.equal(runA.dispatched, runA.exec.arguments, '下游 dispatch 拿到注入后的参数')

  // ── 会话 beta：注入自己的 ui/other，effort 空串 → 不注入 ──
  const beta = makeAgent({ header: PARENT_ROUTE, sessionId: 'sess-beta' })
  const runB = await invokeDelegation(h, { name: 'subagent', args: { description: 'b', prompt: 'y' }, agent: beta })
  t.equal(runB.exec.arguments.provider, 'magpie', '会话 beta 注入 provider')
  t.equal(runB.exec.arguments.model, 'ui/other', '会话 beta 注入自己的 model（不是 alpha 的）')
  t.equal('reasoning_effort' in runB.exec.arguments, false, '会话 beta effort 空串 = 模型默认，不注入')
  t.equal(runA.exec.arguments.model, 'ui/glm', '会话 alpha 的注入结果不被 beta 影响')

  // ── 表里没有的会话：回退空串三键 → 继承，不注入 ──
  const gamma = makeAgent({ header: PARENT_ROUTE, sessionId: 'sess-gamma' })
  const runC = await invokeDelegation(h, { name: 'subagent', args: { description: 'c', prompt: 'z' }, agent: gamma })
  t.equal('provider' in runC.exec.arguments, false, '表里没有的会话不注入（空串三键 = 继承）')

  // ── 自检工具同样按会话取（交付测试点 11）──
  const reportA = await invokeTool(h, 'check_subagent_selection', {}, alpha)
  t.equal(fieldOf(reportA.value, '界面选择'), 'magpie/ui/glm', '会话 alpha 的自检显示自己的界面选择')
  t.equal(
    fieldOf(reportA.value, '本次将使用'),
    'magpie/ui/glm / effort=high（按界面选择自动应用）',
    '会话 alpha 的自检预测自己的路由',
  )
  const reportB = await invokeTool(h, 'check_subagent_selection', {}, beta)
  t.equal(fieldOf(reportB.value, '界面选择'), 'magpie/ui/other', '会话 beta 的自检显示自己的界面选择（不是 alpha 的）')
  t.equal(
    fieldOf(reportB.value, '本次将使用'),
    'magpie/ui/other（按界面选择自动应用）',
    '会话 beta 的自检预测自己的路由（effort 空串不带 effort=）',
  )
  const reportC = await invokeTool(h, 'check_subagent_selection', {}, gamma)
  t.equal(fieldOf(reportC.value, '界面选择'), '继承父代理路由', '表里没有的会话：自检显示继承')
})


// ═══════════════════════════════════════════════════════════════
// F20（L2 负向回归）：W2-F-11 硬闸拦截也带停止提示 / W2-F-24 逃生阀只清本会话占位
// ═══════════════════════════════════════════════════════════════
await test('F20 W2-F-11/W2-F-24：拦截带停止提示 + 逃生阀只清本会话占位', async (t) => {
  const gate = await import('../lib/gate.mjs')
  const dg = await import('../lib/dispatch-gate.mjs')
  const makeMini = (listTasks) => {
    const listeners = new Map()
    const ctx = {
      get(service) {
        if (service === 'agentTeams') return { listTasks, isEnabled: () => true }
        return undefined
      },
      on(event, fn) {
        if (!listeners.has(event)) listeners.set(event, [])
        listeners.get(event).push(fn)
        return () => {}
      },
      effect(fn) { const cleanup = fn(); return () => { if (typeof cleanup === 'function') cleanup() } },
      logger: { warn() {}, debug() {} },
    }
    const emit = async (event, args, tail) => {
      const list = [...(listeners.get(event) ?? [])]
      const run = (index) => (index >= list.length ? (typeof tail === 'function' ? tail() : Promise.resolve(undefined)) : list[index](...args, () => run(index + 1)))
      return run(0)
    }
    const emitSync = (event, args) => { for (const fn of [...(listeners.get(event) ?? [])]) fn(...args) }
    return { ctx, emit, emitSync }
  }
  // ── W2-F-11：硬闸拦截（抛 buildBlockError）时也要带「lead 已请求停止」──
  {
    gate.resetConcurrencyConfirmation()
    dg.resetDispatchGateState()
    const h = makeMini(() => [])
    // 注意：这里**不装** gate 的并发确认闸 —— 它也会抛「并发派发被拦下」，会先于
    // dispatch-gate 的包装层拦截，导致本用例测不到 W2-F-11 的异常提示路径。
    const disposeDg = dg.installDispatchGate(h.ctx, {})
    const sid = 'l2-blocked-' + Date.now()
    gate.setInterruptFlag('w-l2-block', { targetSessionId: sid, reason: '工位已够' })
    h.emitSync('subagent/start', [{ runId: 'r-l2-1', parentSessionId: sid }])
    let caught
    try {
      await h.emit('tools/execute', [{ name: 'subagent', agent: { session: { id: sid } }, arguments: {} }], async () => ({ content: [{ type: 'text', text: 'BODY' }], isError: false }))
    } catch (error) { caught = error }
    t.ok(caught !== undefined, '第 2 路必须被硬闸拦下（否则本用例无意义）')
    t.includes(String(caught?.message ?? ''), '并发派发被拦下', '拦截文案原样保留')
    t.includes(String(caught?.message ?? ''), 'lead 已请求停止', '硬闸拦截时也要带「lead 已请求停止」提示（W2-F-11）')
    gate.clearInterruptFlag('w-l2-block')
    disposeDg(); gate.resetConcurrencyConfirmation(); dg.resetDispatchGateState()
  }
  // ── W2-F-24：逃生阀 reserved 清空只清本会话，不能抹掉其它会话的占位 ──
  {
    gate.resetConcurrencyConfirmation()
    dg.resetDispatchGateState()
    const tasks = [{ id: 'task-1', status: 'pending' }, { id: 'task-2', status: 'pending' }]
    const h = makeMini(() => tasks)
    const disposeDg = dg.installDispatchGate(h.ctx, { sanityCap: 2 })
    const sidA = 'l2-res-a-' + Date.now()
    const sidB = 'l2-res-b-' + Date.now()
    const fire = async (sid, runId) => {
      h.emitSync('subagent/start', [{ runId, parentSessionId: sid }])
      return h.emit('tools/execute', [{ name: 'subagent', agent: { session: { id: sid } }, arguments: {} }], async () => ({ content: [{ type: 'text', text: 'OK' }], isError: false }))
    }
    await fire(sidA, 'r-a-1')
    await fire(sidB, 'r-b-1')
    await fire(sidA, 'r-a-2')
    await fire(sidB, 'r-b-2')
    const reserved = dg.dispatchGateState().reserved
    t.ok(reserved.includes('task-1') && reserved.includes('task-2'), '逃生阀清空后其它会话（A）的占位必须保留（W2-F-24）')
    t.equal(reserved.length, 2, '清空范围只限本会话（B）：A 的两条占位都还在（旧实现 reserved.clear() 会是 0）')
    disposeDg(); gate.resetConcurrencyConfirmation(); dg.resetDispatchGateState()
  }
})

// ═══════════════════════════════════════════════════════════════
// F21（L2）：标签缺值不伪装 / tier effort 不丢 / 摘要按码点截断（W4-07、W3-F-19、W4-11、W3-F-15）
// ═══════════════════════════════════════════════════════════════
await test('F21 标签缺值不伪装 / tier effort 不丢 / 摘要码点截断', async (t) => {
  const messages = await import('../lib/messages.mjs')
  const route = await import('../lib/route.mjs')
  const completion = await import('../lib/completion.mjs')
  t.equal(messages.tierLabel(undefined), '未定档位', '缺档位显示「未定档位」而不是假装标准档（W4-07）')
  t.equal(messages.tierLabel('bogus'), '未知档位（bogus）', '未知档位如实显示原值（W4-07）')
  t.equal(messages.tierLabel('deep'), '深度档', '三档标签逐字不变')
  t.equal(messages.efficiencyLabel(undefined), '—', 'undefined 效率不渲染成 undefined（W3-F-19）')
  t.equal(messages.writeRiskLabel(undefined), '—', 'undefined 写风险不渲染成 undefined（W3-F-19）')
  t.equal(route.formatRoute({ provider: 'p', model: 'm', effort: 'high' }), 'p/m / effort=high', 'tier 链路 effort 字段不丢（W4-11）')
  t.equal(route.formatRoute({ provider: 'p', model: 'm', reasoningEffort: 'max' }), 'p/m / effort=max', 'reasoningEffort 优先（旧行为不变）')
  // 前缀 1 个 ASCII + 200 个 emoji：160 码元边界落在 emoji 中间，按码元截断必劈代理对。
  const emoji = 'x' + '🚀'.repeat(200)
  const reminder = completion.buildCompletionReminder({ name: '甲', stopReason: 'completed', summary: emoji })
  const summaryLine = reminder.split('\n').find((line) => line.includes('它的最后一条回复：')) ?? ''
  const summaryText = summaryLine.replace('它的最后一条回复：', '')
  const loneSurrogate = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(summaryText)
  t.equal(loneSurrogate, false, '摘要截断不劈代理对（W3-F-15）')
})
// ═══════════════════════════════════════════════════════════════
// 汇总
// ═══════════════════════════════════════════════════════════════
console.log('\n=== 每条旅程断言数 ===')
for (const stat of journeyStats) {
  console.log('  ' + (stat.ok ? '✓' : '✗') + ' ' + stat.title + '：' + stat.assertions + ' 条')
}
console.log('\n=== 结果: ' + pass + ' 通过, ' + fail + ' 失败 ===\n')
if (fail > 0) process.exitCode = 1
