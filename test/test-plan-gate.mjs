/**
 * plan-first 并发闸自测（【变更 2026-11-27 plan-first】；零依赖，不启动 DSH、不写盘）。
 *
 * 覆盖：
 *   §1 notePlanIntent / readPlanIntent：记录、覆盖（后写赢）、非法输入、过期（TTL）、reset；
 *   §2 inferLanesFromPlan：中文「并发 N 路」/「N 路并发」、英文（不匹配）、无路数；
 *      【变更 2026-11-28 NEW-2】补「N 个并发/并行」「N 路」「第一波 N 个」「第一层 N 个工位」
 *      与显式串行/单路语义（串行/单路/只派 1 个 → 1 路）；
 *   §3 installPlanGate 的批准写入 + readPlanApproval / consumePlanApproval（读后即焚）；
 *   §4 端到端行为（fake ctx.on 捕获 listener + fake next）：
 *      · 有 intent 且计划含「并发 3 路」→ listener 调 next 恰一次、approval.lanes = 3、
 *        且 markConcurrencyConfirmed 生效（gate.mjs 真实读回）；
 *      · 无 intent 不崩溃，approval 记录默认 1；
 *      · 计划文本显式路数优先于 intent；
 *      · 非 exit_plan_mode 的执行直通 next，不写任何状态；
 *      · exit_plan_mode 后 intent 被清空；
 *      · agent 无会话键 → 不写状态不崩溃；disposer 摘除监听器。
 * 【变更 2026-11-28 PTC 兜底】§5 suggest_concurrency 的 plan-first 判定顺序（tools.mjs）：
 *      · ⓪ readPlanApproval 先行：**有批准时无 planMode 服务也返回「计划已批准」**
 *        （批准分支不依赖 planMode service——PTC profile 把 plan-mode 放在
 *        isolate: planMode:true 组里，插件根 ctx.get('planMode') 恒 undefined）；
 *      · ② PTC 兜底：无 planMode 且无批准 → fake commands.execute 记录 '/plan'
 *        调用（agent / args / signal 形状），返回非 undefined → 「已进入计划模式」文案；
 *      · ③ 无 commands 服务 / commands.execute 抛错 / 返回 undefined → 回退旧确认卡路径。
 * 【变更 2026-11-28 plan-first 携带并发判断】§5b/§5g/§5h（tools.mjs）：
 *      · 判定顺序再修正：commands 可用时**优先**走命令入口（官方 /plan 在 message
 *        非空时除 set(agent,true) 外还 agent.steer(任务消息)——空参 '/plan' 只开模式
 *        不注入任务）；planMode 服务仅作无 commands 时的 legacy 兜底（§5h 钉死优先级）；
 *      · '/plan ' 命令行携带种子文本（planSeedLineOf 纯函数单测 §5g）：原任务（空时
 *        占位「（用户未提供任务描述）」）+ 并发建议（N 路 / 串行（1 路））+ 依据
 *        （brief0.derivation / basisBrief，有则拼上）+ 结尾固定句；整段 oneLine 化，
 *        最多 2000 码点（超长截断、不加省略号）。
 *
 * 运行：node test/test-plan-gate.mjs
 */

import { isDeepStrictEqual, inspect } from 'node:util'
import {
  notePlanIntent, readPlanIntent, readPlanApproval, consumePlanApproval,
  inferLanesFromPlan, installPlanGate, __resetPlanGate,
} from '../lib/plan-gate.mjs'
import { planSeedLineOf, PLAN_SEED_MAX_CHARS } from '../lib/tools.mjs'
import {
  markConcurrencyConfirmed, resetConcurrencyConfirmation,
  isConcurrencyConfirmed, confirmedConcurrencyLimit,
} from '../lib/gate.mjs'
// 【变更 2026-11-28 W2-F-09/W2-F-10】todo-gate 的两条 P2 修复回归用例也钉在本套件：
// 本工位可写的测试文件只有 test-plan-gate.mjs（test.mjs 属 L6），故 §7 覆盖
// 「失败派发回滚必须清 live 子会话表」与「同 turn 最多一次任务板 I/O」。
import {
  installTodoGate, resetTodoGateState, liveChildIds, setTodoSeen, hasTodoThisTurn,
} from '../lib/todo-gate.mjs'

// W7-004：断言口径从 JSON.stringify 相等改为严格深比较（null ≠ undefined、NaN 相等、键序无关）。
// 只改比较口径，断言内容零改写（本套件 127 条在严格口径下全绿 = 无现存 null/undefined 混同）。
let pass = 0
let fail = 0
function formatValue(value) {
  try { return inspect(value, { depth: 6, breakLength: 160, compact: true, sorted: true }) } catch { return String(value) }
}
function check(label, actual, expected) {
  const hit = isDeepStrictEqual(actual, expected)
  if (hit) { pass++; console.log('  ✓ ' + label) }
  else { fail++; console.log('  ✗ ' + label + '\n      期望: ' + formatValue(expected) + '\n      实际: ' + formatValue(actual)) }
}
/** 语义断言（与 test-resume 的 ok 同名 helper）：真值即过。 */
function ok(label, value) { check(label, Boolean(value), true) }

/** 假 agent：session.id 形态（与 services.sessionKeyOf 同款归一化）。 */
const agentOf = (id) => ({ session: { id, requestHeader: () => undefined } })

/** 真 ctx.on：捕获 listener，返回可用 disposer（与 fakeCtx 同款语义）。 */
function captureCtx() {
  const listeners = new Map()
  return {
    listeners,
    on(event, handler) {
      if (!listeners.has(event)) listeners.set(event, [])
      listeners.get(event).push(handler)
      return () => {
        const chain = listeners.get(event)
        const i = chain.indexOf(handler)
        if (i >= 0) chain.splice(i, 1)
      }
    },
  }
}

const T0 = 1_800_000_000_000

console.log('§1 notePlanIntent / readPlanIntent / 过期 / 重置')
{
  __resetPlanGate()
  const agent = agentOf('pg-s1')
  check('§1.1 未记录时 readPlanIntent → undefined', readPlanIntent(agent), undefined)
  notePlanIntent(agent, 4, T0)
  check('§1.2 记录后读到 {lanes:4, at:T0}', readPlanIntent(agent, T0 + 1), { lanes: 4, at: T0 })
  notePlanIntent(agent, 2, T0 + 10)
  check('§1.3 重复记录覆盖（后写赢）', readPlanIntent(agent, T0 + 20), { lanes: 2, at: T0 + 10 })
  check('§1.4 无会话键（undefined agent）→ undefined', readPlanIntent(undefined), undefined)
  notePlanIntent(undefined, 4, T0)
  check('§1.5 notePlanIntent 对无会话键安全（不抛错）', readPlanIntent(undefined), undefined)
  check('§1.6 过期（TTL 外）→ undefined', readPlanIntent(agent, T0 + 10 + 30 * 60 * 1000 + 1), undefined)
  notePlanIntent(agentOf('pg-s1b'), 3, T0)
  __resetPlanGate()
  check('§1.7 __resetPlanGate 后全部清空', readPlanIntent(agentOf('pg-s1b'), T0 + 1), undefined)
}

console.log('§2 inferLanesFromPlan（中文 / 英文 / 无）')
{
  check('§2.1 中文「并发 3 路」→ 3', inferLanesFromPlan('第一步按并发 3 路执行审计'), 3)
  check('§2.2 中文「2 路并发」→ 2', inferLanesFromPlan('用 2 路并发扫描'), 2)
  check('§2.3 多处出现取第一处', inferLanesFromPlan('先并发 3 路，随后并发 5 路'), 3)
  check('§2.4 纯英文计划 → undefined（只认中文路数句式）', inferLanesFromPlan('run three agents in parallel'), undefined)
  check('§2.5 无路数中文 → undefined', inferLanesFromPlan('按用户确认的方案执行，逐项落实'), undefined)
  check('§2.6 空串 → undefined', inferLanesFromPlan(''), undefined)
  check('§2.7 非字符串 → undefined', inferLanesFromPlan(undefined), undefined)
  check('§2.8 「并发 0 路」→ undefined（非正数不采纳）', inferLanesFromPlan('并发 0 路'), undefined)
  // 【变更 2026-11-28 NEW-2】措辞覆盖表：旧正则只认「并发 N 路」「N 路并发」，以下全漏判。
  check('§2.9 「第一波 7 个并发」→ 7', inferLanesFromPlan('第一波 7 个并发'), 7)
  check('§2.10 「第一层 7 个工位并发」→ 7', inferLanesFromPlan('第一层 7 个工位并发，同时开工'), 7)
  check('§2.11 「7 个工位并发」→ 7', inferLanesFromPlan('按 7 个工位并发推进'), 7)
  check('§2.12 「并行 3 路」→ 3', inferLanesFromPlan('并行 3 路推进'), 3)
  check('§2.13 「拆成 7 路」→ 7（N 路句式）', inferLanesFromPlan('拆成 7 路执行'), 7)
  check('§2.14 「并发 5 个工位」→ 5（并发 N 个句式）', inferLanesFromPlan('并发 5 个工位同时开工'), 5)
  check('§2.15 「改为串行执行」→ 1（显式串行）', inferLanesFromPlan('改为串行执行'), 1)
  check('§2.16 「按单路执行」→ 1（显式单路）', inferLanesFromPlan('按单路执行'), 1)
  check('§2.17 「只派 1 个」→ 1（显式单路）', inferLanesFromPlan('计划：只派 1 个'), 1)
  check('§2.18 串行出现在显式路数之后 → 以串行为准（1）', inferLanesFromPlan('先并发 8 路，后来改为串行执行'), 1)
  check('§2.19 串行出现在显式路数之前 → 以显式路数为准（3）', inferLanesFromPlan('先串行做 A，再并发 3 路做 B'), 3)
  check('§2.20 「N 个文件」不算路数（文件数 ≠ 并发路数）', inferLanesFromPlan('审查 10 个文件的方案'), undefined)
}

console.log('§3 installPlanGate 批准写入 + read / consume（读后即焚）')
{
  __resetPlanGate()
  const agent = agentOf('pg-s3')
  check('§3.1 未批准时 readPlanApproval → undefined', readPlanApproval(agent), undefined)
  check('§3.2 未批准时 consumePlanApproval → undefined', consumePlanApproval(agent), undefined)
  const ctx = captureCtx()
  const disposeUnused = installPlanGate(ctx)
  const listener = ctx.listeners.get('tools/execute')[0]
  const order = []
  // 【变更 2026-11-28 W2-F-01】宿主 exit_plan_mode 的真实返回是 { approved: boolean }；
  // 旧 fake 返回 { ok: true } 会被新的批准校验判为「未获批准」，测不到批准写入分支。
  const result = await listener(
    { name: 'exit_plan_mode', agent, arguments: { plan: '拆 4 路并发执行' } },
    async () => { order.push('next'); return { approved: true } },
  )
  check('§3.3 listener 返回下游 result 原样', result, { approved: true })
  check('§3.4 next 恰调用一次', order, ['next'])
  check('§3.5 approval 解析「4 路并发」→ lanes 4', readPlanApproval(agent)?.lanes, 4)
  check('§3.6 approval.planText 原样保存', readPlanApproval(agent)?.planText, '拆 4 路并发执行')
  const consumed = consumePlanApproval(agent)
  check('§3.7 consume 返回批准本体', consumed?.lanes, 4)
  check('§3.8 消费后 readPlanApproval → undefined', readPlanApproval(agent), undefined)
  check('§3.9 重复 consume → undefined', consumePlanApproval(agent), undefined)
  disposeUnused()
}

console.log('§4 installPlanGate 行为表（intent 交互 / 默认 1 / 直通 / 清 intent）')
{
  __resetPlanGate()
  // 4a. 有 intent + 计划显式「并发 3 路」→ approval lanes 3 + intent 清空
  const ctxA = captureCtx()
  installPlanGate(ctxA)
  const listenerA = ctxA.listeners.get('tools/execute')[0]
  const agentA = agentOf('pg-s4a')
  notePlanIntent(agentA, 4, T0)
  let nextCalls = 0
  // 【变更 2026-11-28 W2-F-01】fake next 改返回宿主真实批准形状 { approved: true }。
  const resultA = await listenerA(
    { name: 'exit_plan_mode', agent: agentA, arguments: { plan: '计划：并发 3 路并行审计' } },
    async () => { nextCalls++; return { approved: true } },
  )
  check('§4a.1 exit_plan_mode 结果原样返回', resultA, { approved: true })
  check('§4a.2 next 恰调用一次', nextCalls, 1)
  check('§4a.3 计划显式路数优先于 intent → lanes 3', readPlanApproval(agentA)?.lanes, 3)
  check('§4a.4 intent 已被清空', readPlanIntent(agentA), undefined)
  check('§4a.5 consume 拿到批准且读后即焚', [consumePlanApproval(agentA)?.lanes, readPlanApproval(agentA)], [3, undefined])

  // 4b. 无 intent：不崩溃，记录默认 1，不 markConcurrencyConfirmed
  __resetPlanGate()
  const ctxB = captureCtx()
  installPlanGate(ctxB)
  const listenerB = ctxB.listeners.get('tools/execute')[0]
  const agentB = agentOf('pg-s4b')
  // 【变更 2026-11-28 W2-F-01】fake next 改返回 { approved: true }（宿主真实形状）。
  const resultB = await listenerB(
    { name: 'exit_plan_mode', agent: agentB, arguments: { plan: '先梳理再动手，不写路数' } },
    async () => ({ approved: true }),
  )
  check('§4b.1 无 intent 不崩溃且结果原样', resultB, { approved: true })
  check('§4b.2 无 intent 无显式路数 → 默认 lanes 1', readPlanApproval(agentB)?.lanes, 1)
  check('§4b.3 无 intent 且 lanes<2 不解锁既有并发闸', isConcurrencyConfirmed(agentB), false)
  consumePlanApproval(agentB)

  // 4c. 非 exit_plan_mode：直通 next，不写任何状态
  __resetPlanGate()
  const ctxC = captureCtx()
  installPlanGate(ctxC)
  const listenerC = ctxC.listeners.get('tools/execute')[0]
  const agentC = agentOf('pg-s4c')
  notePlanIntent(agentC, 5, T0)
  const orderC = []
  const resultC = await listenerC(
    { name: 'subagent', agent: agentC, arguments: { prompt: 'x' } },
    async () => { orderC.push('next'); return { done: true } },
  )
  check('§4c.1 非委派执行直通 next（恰一次）', [resultC, orderC], [{ done: true }, ['next']])
  check('§4c.2 不写 approval', readPlanApproval(agentC), undefined)
  check('§4c.3 不清 intent', readPlanIntent(agentC, T0 + 1), { lanes: 5, at: T0 })

  // 4d. exit_plan_mode 但 agent 无会话键：不崩溃、不写状态
  __resetPlanGate()
  const ctxD = captureCtx()
  installPlanGate(ctxD)
  const listenerD = ctxD.listeners.get('tools/execute')[0]
  const resultD = await listenerD(
    { name: 'exit_plan_mode', agent: { session: {} }, arguments: { plan: '并发 2 路执行' } },
    async () => ({ approved: true }), // 【变更 2026-11-28 W2-F-01】宿主真实形状
  )
  check('§4d.1 无会话键不崩溃且结果原样', resultD, { approved: true })
  check('§4d.2 无会话键不写 approval', readPlanApproval({ session: {} }), undefined)

  // 4e. disposer：摘除监听器后不再拦截
  __resetPlanGate()
  const ctxE = captureCtx()
  const dispose = installPlanGate(ctxE)
  check('§4e.1 install 返回 disposer 函数', typeof dispose, 'function')
  dispose()
  check('§4e.2 dispose 后监听器已摘除', ctxE.listeners.get('tools/execute')?.length ?? 0, 0)

  // 4f. gate.mjs 真实联动：intent + 计划 ≥2 路 → markConcurrencyConfirmed 已按路数解锁
  __resetPlanGate()
  const ctxF = captureCtx()
  installPlanGate(ctxF)
  const listenerF = ctxF.listeners.get('tools/execute')[0]
  const agentF = agentOf('pg-s4f')
  notePlanIntent(agentF, 2, T0)
  resetConcurrencyConfirmation(agentF)
  await listenerF(
    { name: 'exit_plan_mode', agent: agentF, arguments: { plan: '按并发 2 路执行' } },
    async () => ({ approved: true }), // 【变更 2026-11-28 W2-F-01】宿主真实形状
  )
  check('§4f.1 计划路数 ≥2 已解锁既有并发闸', isConcurrencyConfirmed(agentF), true)
  check('§4f.2 解锁上限 = 计划路数 2', confirmedConcurrencyLimit(agentF), 2)
  resetConcurrencyConfirmation(agentF)

  // 4g. 【变更 2026-11-28 NEW-1】原断言「无显式路数回退 intent.lanes（4）」正是 P0 反授权的
  // 被修行为（推荐 4 路 + 计划没写路数 → 授权 4 路）。现改为：解析不到显式路数 → 保守 1，
  // 推荐值只用于提示、绝不进入批准记录/授权。
  __resetPlanGate()
  const ctxG = captureCtx()
  installPlanGate(ctxG)
  const listenerG = ctxG.listeners.get('tools/execute')[0]
  const agentG = agentOf('pg-s4g')
  notePlanIntent(agentG, 4, T0)
  resetConcurrencyConfirmation(agentG)
  await listenerG(
    { name: 'exit_plan_mode', agent: agentG, arguments: { plan: '按推荐拆分执行，不重复写路数' } },
    async () => ({ approved: true }),
  )
  check('§4g.1 【变更】无显式路数不采用推荐 4 → 保守 lanes 1', readPlanApproval(agentG)?.lanes, 1)
  check('§4g.2 【变更】推荐路数 ≥2 也不解锁既有并发闸', isConcurrencyConfirmed(agentG), false)
  check('§4g.3 【变更】批准来源标注 unparsed（仅提示用）', readPlanApproval(agentG)?.lanesSource, 'unparsed')
  resetConcurrencyConfirmation(agentG)
}

console.log('§5 【变更 2026-11-28 PTC 兜底】suggest_concurrency 的 plan-first 判定顺序')
{
  const { apply } = await import('../lib/index.js')
  // 直接调工具的 execute（经 apply 装配注册，与真实宿主同一条注册链）：
  // fake ctx.get 是本组的核心旋钮——'planMode' / 'commands' 的有无决定走哪条分支。
  const makeAgent = (id) => ({
    session: { id, requestHeader: () => ({ config: { provider: 'magpie', model: 'parent' } }) },
  })
  const makeCtx = ({ planMode, commands, userQuestions } = {}) => {
    const registeredTools = []
    const target = {
      registeredTools,
      get(service) {
        if (service === 'planMode') return planMode
        if (service === 'commands') return commands
        if (service === 'userQuestions') return userQuestions
        if (service === 'sessionProjections') {
          return { async register() { return { stateOf: () => null, async dispose() {} } } }
        }
        if (service === 'settings') return { describe: () => [] }
        if (service === 'llm') return { listProviders: () => [{ id: 'magpie', models: [{}] }] }
        return undefined
      },
      on() { return () => {} },
      effect(fn2) { const c = fn2(); return () => { if (typeof c === 'function') c() } },
      logger: { warn() {}, debug() {} },
      tools: { register(def) { registeredTools.push(def) } },
    }
    apply(target)
    return target
  }
  const toolOf = (ctx) => ctx.registeredTools.find((d) => d.name === 'suggest_concurrency')

  // 5a. 无 planMode、无 commands、无批准 → 回退旧确认卡路径：
  //     fake userQuestions 收到提问（旧卡弹卡 = ask 被调用），非计划文案。
  {
    __resetPlanGate()
    const askCalls = []
    const ctx = makeCtx({ userQuestions: { async ask(request) { askCalls.push(request); return { answers: [] } } } })
    const tool = toolOf(ctx)
    const report = await tool.execute({ task: '审查 10 个文件的并发方案' }, { agent: makeAgent('pg-5a') })
    check('§5a.1 无 planMode 无 commands → 走旧卡（ask 被调用恰一次）', askCalls.length, 1)
    check('§5a.2 回执不是计划文案（无「已进入计划模式」）', report.includes('已进入计划模式'), false)
  }

  // 5b. PTC 兜底：无 planMode、fake commands.execute 记录 '/plan …' → 「已进入计划模式」
  //     【变更 2026-11-28 plan-first 携带并发判断】命令行不再空参：携带种子文本
  //     （原任务 + 并发建议 + 依据 + 结尾句），让官方 /plan 的 agent.steer 注入任务。
  {
    __resetPlanGate()
    const calls = []
    const commands = {
      async execute(agent, command, args, signal) {
        calls.push({ agent, command, args, signal })
        return { ok: true }
      },
    }
    const ctx = makeCtx({ commands })
    const tool = toolOf(ctx)
    const report = await tool.execute({ task: '审查 10 个文件的并发方案' }, { agent: makeAgent('pg-5b') })
    check('§5b.1 commands.execute 被调恰一次', calls.length, 1)
    check("§5b.2 命令行以 '/plan ' 开头", calls[0].command.startsWith('/plan '), true)
    check('§5b.3 args = []', calls[0].args, [])
    ok('§5b.4 agent 是调用方（session.id = pg-5b）', calls[0].agent?.session?.id === 'pg-5b')
    ok('§5b.5 signal 形状（AbortSignal）', calls[0].signal instanceof AbortSignal)
    // 【变更 2026-11-28 plan-first 携带并发判断】命令行同时包含：原任务、并发建议、依据、结尾句
    const line5b = calls[0].command
    ok('§5b.6 回执 = 已进入计划模式（含 exit_plan_mode 提交引导 + 预计路数）',
      report.includes('已进入计划模式') && report.includes('exit_plan_mode') && report.includes('预计 '), true)
    ok('§5b.8 命令行含原任务（oneLine 化）', line5b.includes('原任务：审查 10 个文件的并发方案'), true)
    ok('§5b.9 命令行含并发建议（该任务推荐 8 路）', line5b.includes('并发建议：8 路'), true)
    ok('§5b.10 命令行含依据（推导，brief0 同源）', line5b.includes('推导：你要 10 路，最多 8 路'), true)
    ok('§5b.11 命令行含依据（短语版判定依据）', line5b.includes('判定依据：每路要改哪些文件还没有说清'), true)
    ok('§5b.12 命令行含结尾固定句', line5b.includes('请在计划中明确拆分（每路任务/写入范围）与验收标准。'), true)
    // 意图已记录（installPlanGate 的回退路数来源）
    ok('§5b.7 notePlanIntent 已记录（PTC 兜底与 planMode 分支同写意图）', readPlanIntent('pg-5b') !== undefined, true)
  }

  // 5c. 有批准时**无 planMode 服务也放行**（本轮核心修复：批准分支不依赖 planMode service）
  {
    __resetPlanGate()
    // 写批准：notePlanIntent + exit_plan_mode listener（模拟 installPlanGate 提交后写表；
    // 与 planMode 服务无关——PTC profile 下 planMode 服务不存在，批准照样写）
    const capture = captureCtx()
    installPlanGate(capture)
    const agent = makeAgent('pg-5c')
    notePlanIntent(agent, 3, T0)
    await capture.listeners.get('tools/execute')[0](
      { name: 'exit_plan_mode', agent, arguments: { plan: '并发 3 路审查' } },
      async () => ({ approved: true }), // 【变更 2026-11-28 W2-F-01】宿主真实形状
    )
    ok('§5c.0 前置：批准已写入', readPlanApproval(agent) !== undefined, true)
    // 关键：ctx 里**没有任何 planMode 服务**（PTC profile 的真实形状）
    const commandsCalls = []
    const ctx = makeCtx({
      commands: { async execute(a, c) { commandsCalls.push(c); return { ok: true } } },
    })
    const tool = toolOf(ctx)
    const report = await tool.execute({ task: '审查 10 个文件的并发方案' }, { agent })
    ok('§5c.1 无 planMode + 有批准 → 返回「计划已批准」', report.includes('计划已批准'), true)
    ok('§5c.2 按计划路数放行（并发 3 路执行）', report.includes('并发 3 路执行'), true)
    check('§5c.3 不再经 /plan（批准分支在最前）', commandsCalls, [])
    // 【变更 2026-11-28 plan-first 携带并发判断】§5c.3/§5c.6 原断言值为 ['/plan']（空参）；
    // 命令行现携带种子文本，改按「以 '/plan ' 开头」判（语义不变：是否经过 /plan 入口）。
    check('§5c.4 批准读后即焚（consume 已生效）', readPlanApproval(agent), undefined)
    // 下一次调用：批准已消费、仍无 planMode → 走 /plan 兜底（回到待批准循环）
    const report2 = await tool.execute({ task: '审查 10 个文件的并发方案' }, { agent })
    ok('§5c.5 消费后再调用 → /plan 兜底重新进入计划', report2.includes('已进入计划模式'), true)
    // 【变更 2026-11-28 plan-first 携带并发判断】原断言值 ['/plan']；命令行现携带种子文本（见 §5c.3 注）。
    check('§5c.6 第二次调用恰再记一次 /plan（携带种子）', commandsCalls.length === 1 && commandsCalls[0].startsWith('/plan '), true)
  }

  // 5d. 无 commands 服务（且无 planMode、无批准）→ 回退旧卡（§5a 同路径，显式缺席形态）
  {
    __resetPlanGate()
    const askCalls = []
    const ctx = makeCtx({ commands: undefined, userQuestions: { async ask(request) { askCalls.push(request); return { answers: [] } } } })
    const tool = toolOf(ctx)
    const report = await tool.execute({ task: '批量重命名 8 个文件的并发方案' }, { agent: makeAgent('pg-5d') })
    check('§5d.1 commands 缺席 → 旧卡弹卡恰一次', askCalls.length, 1)
    check('§5d.2 不是计划文案', report.includes('已进入计划模式'), false)
  }

  // 5e. commands.execute 抛错 → 回退旧卡（兜底绝不阻塞派发）
  {
    __resetPlanGate()
    const askCalls = []
    const ctx = makeCtx({
      commands: { async execute() { throw new Error('command not found: /plan') } },
      userQuestions: { async ask(request) { askCalls.push(request); return { answers: [] } } },
    })
    const tool = toolOf(ctx)
    const report = await tool.execute({ task: '批量重命名 8 个文件的并发方案' }, { agent: makeAgent('pg-5e') })
    check('§5e.1 execute 抛错 → 旧卡弹卡恰一次', askCalls.length, 1)
    check('§5e.2 不是计划文案', report.includes('已进入计划模式'), false)
  }

  // 5f. commands.execute 返回 undefined（假入口）→ 回退旧卡（成功判据：非异常且非 undefined）
  {
    __resetPlanGate()
    const askCalls = []
    const ctx = makeCtx({
      commands: { async execute() { return undefined } },
      userQuestions: { async ask(request) { askCalls.push(request); return { answers: [] } } },
    })
    const tool = toolOf(ctx)
    const report = await tool.execute({ task: '批量重命名 8 个文件的并发方案' }, { agent: makeAgent('pg-5f') })
    check('§5f.1 execute 返回 undefined → 旧卡弹卡恰一次', askCalls.length, 1)
    check('§5f.2 不是计划文案', report.includes('已进入计划模式'), false)
  }

  // 5g. 【变更 2026-11-28 plan-first 携带并发判断】planSeedLineOf 纯函数单测：
  //     占位 / oneLine / 串行建议 / 无 brief0 省略依据 / 2000 码点边界与截断（不加省略号、不劈代理对）。
  //     「空 task 占位」分支经 execute 不可达（入口对空 task 先抛错），只能单测直达——
  //     与 truncateSafe 同款「导出纯函数 + 直测」纪律。
  {
    const END = '请在计划中明确拆分（每路任务/写入范围）与验收标准。'
    check('§5g.1 完整四段格式（推导 + 判定依据都拼上）',
      planSeedLineOf('修 3 个 bug', { recConcurrency: 3, brief0: { derivation: '3 件事，最多 3 路', basisBrief: '三件同类小事' } }),
      '/plan 原任务：修 3 个 bug。并发建议：3 路。推导：3 件事，最多 3 路；判定依据：三件同类小事。' + END)
    ok('§5g.2 串行建议（recConcurrency < 2 → 串行（1 路））',
      planSeedLineOf('就改一行文案', { recConcurrency: 1, brief0: { derivation: '就 1 件事，不用分头', basisBrief: '单件小事' } }).includes('并发建议：串行（1 路）'), true)
    ok('§5g.3 空 task → 占位「（用户未提供任务描述）」',
      planSeedLineOf('', { recConcurrency: 2, brief0: null }).startsWith('/plan 原任务：（用户未提供任务描述）。并发建议：2 路。'), true)
    ok('§5g.4 空白多行 task → 同样占位（oneLine 后为空）',
      planSeedLineOf('  \n\t ', { recConcurrency: 2, brief0: null }).includes('（用户未提供任务描述）'), true)
    ok('§5g.5 多行 task → oneLine 化（换行压成单空格）',
      planSeedLineOf('第一行\n第二行', { recConcurrency: 2, brief0: null }).includes('原任务：第一行 第二行。'), true)
    const noBasis = planSeedLineOf('任意任务', { recConcurrency: 4, brief0: null })
    ok('§5g.6 无 brief0 → 依据两段全省略（不残留「推导：/判定依据：」）',
      !noBasis.includes('推导：') && !noBasis.includes('判定依据：')
      && noBasis.includes('。并发建议：4 路。' + END), true)
    // 【变更 2026-11-28 W7-015】期望值改为从 PLAN_SEED_MAX_CHARS 计算，不再写死 2000/2006；
    // 固定段 40 码点（原任务：4 + 。1 + 并发建议：8 路 8 + 。1 + 结尾句 26），
    // 命令行总长 = PLAN_SEED_MAX_CHARS + '/plan '.length（前缀 6）。
    const FIXED_SEED_CHARS = 40
    const CMD_PREFIX_CHARS = '/plan '.length
    const exact = planSeedLineOf('X'.repeat(PLAN_SEED_MAX_CHARS - FIXED_SEED_CHARS), { recConcurrency: 8, brief0: null })
    check('§5g.7 恰 PLAN_SEED_MAX_CHARS 码点 → 不截断（结尾句完整）',
      [Array.from(exact).length, exact.endsWith(END), exact.includes('…')], [PLAN_SEED_MAX_CHARS + CMD_PREFIX_CHARS, true, false])
    // 超 1 码点：截到 PLAN_SEED_MAX_CHARS：正文恰好多出结尾句的末字（「。」被削去）、不加省略号。
    const over = planSeedLineOf('X'.repeat(PLAN_SEED_MAX_CHARS - FIXED_SEED_CHARS + 1), { recConcurrency: 8, brief0: null })
    check('§5g.8 超 1 码点 → 截到 PLAN_SEED_MAX_CHARS（结尾句削去末字、无省略号）',
      [Array.from(over).length, over.endsWith(END.slice(0, -1)), over.includes('…'), over.includes(END)], [PLAN_SEED_MAX_CHARS + CMD_PREFIX_CHARS, true, false, false])
    // 代理对安全：𝕏（增补平面，1 码点 = 2 UTF-16 单元）恰在整段第 2000 码点——
    // 天真的 UTF-16 slice(0,2000) 会把它劈成孤立高代理；按码点截断 → 𝕏 完整保留为末字。
    const astral = planSeedLineOf('A'.repeat(1995) + '𝕏' + 'B'.repeat(50), { recConcurrency: 8, brief0: null })
    check('§5g.9 截断不劈代理对（𝕏 为末字完整保留、B 段全截掉、UTF-16 长 2007）',
      [Array.from(astral).at(-1), astral.includes('B'), astral.length, astral.includes('…')], ['𝕏', false, 2007, false])
    ok('§5g.10 防御：display 缺 recConcurrency → 串行（1 路）',
      planSeedLineOf('t', {}).includes('并发建议：串行（1 路）'), true)
  }

  // 5h. 【变更 2026-11-28 plan-first 携带并发判断】commands 与 planMode 同时存在 → commands 优先。
  //     原 §5 顺序 planMode 分支在前（会 set(agent, true)、不携带任务）；本轮把 commands
  //     挪到最前：官方 /plan 非 message 非空时还会 agent.steer(任务)，planMode 服务
  //   降为「没有 commands 时的 legacy 兜底」（§5a/§5d 的无 commands 路径仍覆盖它）。
  {
    __resetPlanGate()
    const calls = []
    const setCalls = []
    const getCalls = []
    const ctx = makeCtx({
      commands: { async execute(agent, command) { calls.push(command); return { ok: true } } },
      planMode: {
        get(agent) { getCalls.push(agent); return { active: false, pending: false } },
        set(agent, value) { setCalls.push([agent, value]) },
      },
    })
    const tool = toolOf(ctx)
    const report = await tool.execute({ task: '审查 10 个文件的并发方案' }, { agent: makeAgent('pg-5h') })
    check('§5h.1 commands 恰被调一次（优先走命令入口）', calls.length, 1)
    ok('§5h.2 命令行携带种子（/plan + 原任务 + 并发建议）',
      calls[0].startsWith('/plan 原任务：审查 10 个文件的并发方案。并发建议：8 路'), true)
    check('§5h.3 planMode.set 不被调用（planMode 降为 legacy 兜底）', setCalls, [])
    check('§5h.4 planMode.get 不被读（未轮到 legacy 分支）', getCalls, [])
    ok('§5h.5 回执仍是「已进入计划模式」+ 预计路数',
      report.includes('已进入计划模式') && report.includes('预计 8 路'), true)
  }

  __resetPlanGate()
}

console.log('§6 【变更 2026-11-28 NEW-1/W2-F-01】批准语义负向：取消/报错/解析失败/空计划一律不授权')
{
  /** 每次装一个干净的 plan-gate（固定时钟 T0），返回 tools/execute 监听器。 */
  const makeInstall = () => {
    __resetPlanGate()
    const ctx = captureCtx()
    installPlanGate(ctx, { now: () => T0 })
    return ctx.listeners.get('tools/execute')[0]
  }

  // 6a. approved:false（用户在 Plan review 卡点取消）→ 不写批准、不解锁并发。
  {
    const listener = makeInstall()
    const agent = agentOf('pg-s6-cancel')
    resetConcurrencyConfirmation(agent)
    notePlanIntent(agent, 8, T0)
    const result = await listener(
      { name: 'exit_plan_mode', agent, arguments: { plan: '并发 8 路执行' } },
      async () => ({ approved: false }),
    )
    check('§6a.1 用户取消（approved:false）→ 不写批准', readPlanApproval(agent), undefined)
    check('§6a.2 用户取消 → 不解锁并发闸（推荐 8 路不生效）', isConcurrencyConfirmed(agent), false)
    check('§6a.3 下游 result 原样返回', result, { approved: false })
  }

  // 6b. isError:true（提交报错）→ 不写批准。
  {
    const listener = makeInstall()
    const agent = agentOf('pg-s6-error')
    resetConcurrencyConfirmation(agent)
    notePlanIntent(agent, 8, T0)
    await listener(
      { name: 'exit_plan_mode', agent, arguments: { plan: '并发 8 路执行' } },
      async () => ({ isError: true, approved: true }),
    )
    check('§6b.1 isError:true → 不写批准（即使 approved 字段为 true）', readPlanApproval(agent), undefined)
    check('§6b.2 isError:true → 不解锁并发闸', isConcurrencyConfirmed(agent), false)
  }

  // 6c. NEW-1 镜像场景：推荐 8 路 + 计划正文「改为串行执行」→ 只按 1 路批准，推荐值不进授权。
  {
    const listener = makeInstall()
    const agent = agentOf('pg-s6-serial')
    resetConcurrencyConfirmation(agent)
    notePlanIntent(agent, 8, T0)
    await listener(
      { name: 'exit_plan_mode', agent, arguments: { plan: '改为串行执行' } },
      async () => ({ approved: true }),
    )
    check('§6c.1 推荐 8 + 「改为串行执行」→ lanes 1（NEW-1 反授权已消除）', readPlanApproval(agent)?.lanes, 1)
    check('§6c.2 推荐 8 + 显式串行 → 不解锁并发闸', isConcurrencyConfirmed(agent), false)
    check('§6c.3 批准来源标注 serial（仅提示用，不含推荐值）', readPlanApproval(agent)?.lanesSource, 'serial')
  }

  // 6d. NEW-1 空计划：推荐 8 路 + 计划为空 → 保守 1 路，绝不按推荐放行。
  {
    const listener = makeInstall()
    const agent = agentOf('pg-s6-empty')
    resetConcurrencyConfirmation(agent)
    notePlanIntent(agent, 8, T0)
    await listener(
      { name: 'exit_plan_mode', agent, arguments: { plan: '' } },
      async () => ({ approved: true }),
    )
    check('§6d.1 推荐 8 + 空计划 → lanes 1', readPlanApproval(agent)?.lanes, 1)
    check('§6d.2 推荐 8 + 空计划 → 不解锁并发闸', isConcurrencyConfirmed(agent), false)
    check('§6d.3 批准来源标注 unparsed', readPlanApproval(agent)?.lanesSource, 'unparsed')
  }

  // 6e. 解析失败（计划写了流程但没写显式路数）→ 保守 1，不采用推荐 8。
  {
    const listener = makeInstall()
    const agent = agentOf('pg-s6-unparsed')
    resetConcurrencyConfirmation(agent)
    notePlanIntent(agent, 8, T0)
    await listener(
      { name: 'exit_plan_mode', agent, arguments: { plan: '按推荐拆分执行，先摸底再动手' } },
      async () => ({ approved: true }),
    )
    check('§6e.1 解析不到显式路数 → lanes 1（不采用推荐值）', readPlanApproval(agent)?.lanes, 1)
    check('§6e.2 解析不到显式路数 → 不解锁并发闸', isConcurrencyConfirmed(agent), false)
  }

  // 6f. W2-F-03：无 intent、计划正文显式 3 路、官方批准 → 按计划路数解锁（批准即授权）。
  {
    const listener = makeInstall()
    const agent = agentOf('pg-s6-manual')
    resetConcurrencyConfirmation(agent)
    await listener(
      { name: 'exit_plan_mode', agent, arguments: { plan: '计划：并发 3 路并行审计' } },
      async () => ({ approved: true }),
    )
    check('§6f.1 无 intent + 计划显式 3 路 → lanes 3', readPlanApproval(agent)?.lanes, 3)
    check('§6f.2 无 intent + 显式 3 路 → 解锁并发闸（W2-F-03）', isConcurrencyConfirmed(agent), true)
    check('§6f.3 解锁上限 = 计划路数 3', confirmedConcurrencyLimit(agent), 3)
    resetConcurrencyConfirmation(agent)
  }

  // 6g. 兼容宿主把工具返回值包在 { value: {...} } 的形态。
  {
    const listener = makeInstall()
    const agent = agentOf('pg-s6-wrapped')
    await listener(
      { name: 'exit_plan_mode', agent, arguments: { plan: '并发 2 路执行' } },
      async () => ({ value: { approved: true } }),
    )
    check('§6g.1 { value: { approved:true } } → 写批准', readPlanApproval(agent)?.lanes, 2)
  }

  // 6h. 取消新计划必须作废旧未消费批准（fail-closed）。
  {
    const listener = makeInstall()
    const agent = agentOf('pg-s6-stale')
    await listener(
      { name: 'exit_plan_mode', agent, arguments: { plan: '并发 4 路执行' } },
      async () => ({ approved: true }),
    )
    check('§6h.1 前置：先有一份未消费批准', readPlanApproval(agent)?.lanes, 4)
    await listener(
      { name: 'exit_plan_mode', agent, arguments: { plan: '改为串行执行' } },
      async () => ({ approved: false }),
    )
    check('§6h.2 新计划被取消 → 旧未消费批准作废', readPlanApproval(agent), undefined)
  }

  // 6i. 非法结果形状（undefined）→ 不写批准（fail-closed）。
  {
    const listener = makeInstall()
    const agent = agentOf('pg-s6-shape')
    await listener(
      { name: 'exit_plan_mode', agent, arguments: { plan: '并发 6 路执行' } },
      async () => undefined,
    )
    check('§6i.1 result=undefined → 不写批准', readPlanApproval(agent), undefined)
  }

  // 6j. 未批准时也必须 next 恰一次、且不吞下游异常后的返回值。
  {
    const listener = makeInstall()
    const agent = agentOf('pg-s6-next')
    let calls = 0
    const result = await listener(
      { name: 'exit_plan_mode', agent, arguments: { plan: '并发 9 路执行' } },
      async () => { calls += 1; return { approved: false } },
    )
    check('§6j.1 未批准路径 next 恰一次', calls, 1)
    check('§6j.2 未批准路径 result 原样', result, { approved: false })
  }

  // 6k. W2-F-27：installPlanGate 的 now 可注入——写入时刻必须用安装时时钟（T0），
  // 否则用 T0+1 读批准会因「写入时刻是真实时间」而 TTL 过期读不到。
  {
    const listener = makeInstall()
    const agent = agentOf('pg-s6-clock')
    await listener(
      { name: 'exit_plan_mode', agent, arguments: { plan: '并发 2 路执行' } },
      async () => ({ approved: true }),
    )
    check('§6k.1 注入时钟 T0：写入时刻可被 T0+1 读到（W2-F-27）', readPlanApproval(agent, T0 + 1)?.lanes, 2)
  }
}

console.log('§7 【变更 2026-11-28 W2-F-09/W2-F-10】todo-gate 回归：失败回滚清 live 表 + 每 turn 一次板 I/O')
{
  /** 假 ctx：捕获监听器 + agentTeams.listTasks 计数（两条修复的行为级观测点）。 */
  function todoCtx(options = {}) {
    const listeners = new Map()
    const counters = { listTasks: 0 }
    const warns = []
    return {
      listeners,
      counters,
      warns,
      on(event, handler) {
        if (!listeners.has(event)) listeners.set(event, [])
        listeners.get(event).push(handler)
        return () => {
          const chain = listeners.get(event)
          const i = chain.indexOf(handler)
          if (i >= 0) chain.splice(i, 1)
        }
      },
      get(service) {
        if (service === 'agentTeams') {
          if (options.tasks === undefined) return undefined
          return {
            listTasks() {
              counters.listTasks += 1
              return typeof options.tasks === 'function' ? options.tasks() : options.tasks
            },
          }
        }
        return undefined
      },
      logger: { warn(line) { warns.push(String(line)) } },
    }
  }

  // 7a. W2-F-10：失败派发回滚必须同时清 liveChildRunsByParent（旧实现只清 runningByParent）。
  {
    resetTodoGateState()
    const ctx = todoCtx()
    const dispose = installTodoGate(ctx)
    const startListener = ctx.listeners.get('subagent/start')[0]
    const gate = ctx.listeners.get('tools/execute')[0]
    const agent = agentOf('tg-s7-rollback')
    let threw = false
    try {
      await gate(
        { name: 'subagent', agent, arguments: {} },
        async () => {
          startListener({ runId: 'r-rb', parentSessionId: 'tg-s7-rollback', id: 'child-rb' })
          throw new Error('boom')
        },
      )
    } catch { threw = true }
    check('§7a.1 失败派发把原始错误原样上抛（next 不被吞）', threw, true)
    check('§7a.2 【W2-F-10】失败回滚后 live 子会话表已清空', liveChildIds('tg-s7-rollback'), [])
    dispose()
  }

  // 7b. W2-F-09：同 turn 第二次 todo_write 不再重复读任务板（每 turn 最多一次 I/O）。
  {
    resetTodoGateState()
    const ctx = todoCtx({ tasks: [] })
    const dispose = installTodoGate(ctx)
    const todoGate = ctx.listeners.get('tools/execute')[1]
    const sessionListener = ctx.listeners.get('session/event')[0]
    const agent = agentOf('tg-s7-io')
    const todos = [{ content: '甲', status: 'in_progress' }, { content: '乙', status: 'pending' }]
    await todoGate({ name: 'todo_write', agent, arguments: { todos } }, async () => ({ kind: 'allow' }))
    await todoGate({ name: 'todo_write', agent, arguments: { todos } }, async () => ({ kind: 'allow' }))
    check('§7b.1 【W2-F-09】同 turn 两次 todo_write 只读一次任务板', ctx.counters.listTasks, 1)
    // turn/start 进入新轮 → 允许再读一次（标记按轮次失效，不是永久缓存）。
    sessionListener({ id: 'tg-s7-io' }, { type: 'turn/start', data: { turn: 2 } })
    await todoGate({ name: 'todo_write', agent, arguments: { todos } }, async () => ({ kind: 'allow' }))
    check('§7b.2 新 turn 首个 todo_write 重新检查任务板（每 turn 一次）', ctx.counters.listTasks, 2)
    dispose()
  }

  // 7c. W2-F-12：每会话表容量上限——超过 1024 个会话后最旧键按 FIFO 淘汰（不无界增长）。
  {
    resetTodoGateState()
    for (let i = 0; i < 1030; i += 1) setTodoSeen(agentOf('tg-cap-' + i), true)
    check('§7c.1 超上限最旧会话被 FIFO 淘汰', hasTodoThisTurn(agentOf('tg-cap-0')), false)
    check('§7c.2 最新会话仍在（淘汰不误伤新会话）', hasTodoThisTurn(agentOf('tg-cap-1029')), true)
  }
  resetTodoGateState()
}

console.log('\n=== 结果: ' + pass + ' 通过, ' + fail + ' 失败 ===')
if (fail > 0) process.exitCode = 1
