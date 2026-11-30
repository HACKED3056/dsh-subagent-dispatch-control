/**
 * dsh-team-preflight 逻辑自测（零依赖，不启动 DSH）。
 * 用真实会话数据 + 构造的假 ctx 验证：路由解析、投影读取、报告生成、降级行为。
 * 运行：node test/test.mjs
 */
import { apply, name, resolveEffectiveRoute } from '../lib/index.js'
import {
  scoreTask, analyzeTask, buildReasoningReport, reasoningPlanOf, buildReasoningBrief,
  maskMentions, analyzeModality, hitQuote, planVerdictOf, deepCapFor,
} from '../lib/concurrency.mjs'
import {
  FACT_RULES, renderFacts, efficiencyLabel, writeRiskLabel, tierLabel, confidenceLabel,
  labelOf, rangeLines, splitHintOf, executionTips,
} from '../lib/messages.mjs'
import { buildConcurrencyReport, buildReasoningConcurrencyReport } from '../lib/report.mjs'
import { createChecker } from './test-harness.mjs'

// ── 断言器（W7-004 / W7-005）──
// 旧实现：JSON.stringify(actual) === JSON.stringify(expected)。它把数组中的 undefined
// 序列化成 null（[undefined] 与 [null] 相等）、丢弃对象里值为 undefined 的键、NaN 变 null，
// 并依赖键插入顺序 —— 于是「未写入 / 显式 null / 缺键」互不可分，红线断言可被 null 冒充。
// 现统一走 test-harness.mjs 的严格深比较（isDeepStrictEqual），并复用唯一权威实现。
const checker = createChecker()
const check = checker.report
let pass = 0
let fail = 0

// ── 区块标记（W7-006 的定位缓解）──
// main() 是 1 万行的单体流程：任意区块内的非断言异常都会冒到 main().catch 并中止后续所有
// 区块。拆分是结构性改造（FIX-PLAN §0 缓办，见报告）；这里的 sectionMark 至少让异常
// 能定位到「最后进入的区块」，而不是只剩一句「自测异常」。
let currentSection = '(main 之前)'
function sectionMark(title) {
  currentSection = title
  console.log('\n' + title)
}

// ── 运行唯一标识（W7-001 测试侧）──
// 旧实现用固定会话键（'epoch-sess' / 'cap-0' / 'm13-seq' …）。gate.mjs 的确认纪元在
// 内存无记录时会先读磁盘 epochs.jsonl 续写 seq，于是同一个 DSH_TP_HOME 连跑两遍时，
// 第二遍会读到上一遍的纪元（{epochTime, seq} 前移）→ 假红。
// 这里给每个进程一个唯一后缀，固定键改为「每进程唯一」：同一 HOME 二跑互不污染。
// 另注：L3 已在 gate.mjs 侧补了 reset 墓碑（append-only 作废续写基线），
// 这里是测试侧的独立防线（两层都成立时二跑才稳定全绿）。
const RUN_TAG = process.pid.toString(36) + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8)
const uniqueSessionId = (prefix) => prefix + '-' + RUN_TAG

/**
 * mock 保真度：四类结构性盲区（t6 P2-1，2026-11-24 复核）
 *   1. 冻结参数（已封）：官方 pipeline.js:327-331 对 exec.arguments 做 deepFreeze，原地改字段会
 *      静默丢弃（严格模式抛错）。observe() 的 exec.arguments 现经 deepFreeze()，断言注入必须
 *      「替换引用」而非原地写；[54] 直接回归此点（此前 40+ 处 exec 构造 0 冻结）。
 *   2. waterfall 编排（已知限制，未完全复刻）：fakeCtx 的 listeners 按注册顺序串联并转发 tail，
 *      但未复刻官方 pipeline 的决策合并 / 异常 containment；多监听器场景靠 [45]/gate 各节间接覆盖。
 *   3. effect 时序（已知限制）：mock effect 同步执行 fn；真实 cordis effect 经 fiber 提交，
 *      projection.mjs:331-338 的 INACTIVE_EFFECT 回收分支在本 mock 无覆盖（test-late-service 另用模拟器）。
 *   4. on 返回值（已封）：真实 ctx.on 返回 disposer；fakeCtx.on 现返回可移除该 handler 的 disposer，
 *      覆盖 completion/todo-gate 里 `typeof off === 'function'` 的真分支（此前 mock 恒 undefined）。
 */

/** 深冻结：模拟官方 pipeline 对 exec.arguments 的 deepFreeze（原地改字段时严格模式抛错、非严格静默丢弃）。 */
function deepFreeze(obj) {
  if (obj !== null && typeof obj === 'object' && !Object.isFrozen(obj)) {
    Object.freeze(obj)
    for (const key of Object.keys(obj)) deepFreeze(obj[key])
  }
  return obj
}

/** 构造假 Agent：requestHeader 优先于 options。 */
function fakeAgent({ options = {}, header, sessionId } = {}) {
  return {
    options,
    session: {
      ...(sessionId === undefined ? {} : { id: sessionId }),
      requestHeader: () => (header === undefined ? undefined : { config: header }),
    },
  }
}

/**
 * round-7b：把测试用的 agent 标记为「已确认并发方案」。
 *
 * 为什么需要：并发闸按「窗口内已有派发 + 本 session 未确认」判定，
 * 而绝大多数测试节会在同一 session 里连续派发多次（测注入、测提示、测 next() 契约）。
 * 那些节测的不是闸，闸会干扰它们。
 *
 * 约定：**除 [36] 节外**，所有涉及 tools/execute 的测试都应先调本函数。
 * [36] 节自己负责 reset + 精确控制确认状态。
 */
async function confirmGate(agent) {
  const { markConcurrencyConfirmed } = await import('../lib/gate.mjs')
  markConcurrencyConfirmed(agent)
}

/** 构造假 ctx，记录注册的工具与监听器。 */
function fakeCtx({ policy = null, providers = [], team = undefined, discovery = false, uiSelection, projections = 'present', inject = false, systemPrompt = undefined } = {}) {
  const registeredTools = []
  const listeners = {}
  // FIX17 [44]：apply 级 effect 计数（用于断言 enabled:false 不登记 no-op effect）。
  const effects = []
  // round-7：每个事件的所有 handler 按注册顺序保存，listeners[event] 是它们的组合 waterfall。
  const handlerChains = {}
  // [27] P1-2 可计数：register 次数 / sessionProjections 读取次数
  const projectionRegisters = []
  let projectionServiceReads = 0
  const target = {
    registeredTools,
    listeners,
    effects,
    projectionRegisters,
    get projectionServiceReads() { return projectionServiceReads },
    /**
     * 复刻真实 `ctx.effect(fn, label)`：执行 fn 并返回其 cleanup。
     *
     * ⚠️ 这个 mock 曾经缺失，导致 apply 里 `ctx.effect(...)` 抛 TypeError，
     * 被 `try{}catch{}` 吞掉后 handle 被立刻回收 —— 于是投影句柄恒为 undefined，
     * 白名单永远读不到。审查报告（风险 5）正是从「假 ctx 没有 effect」发现的。
     */
    effect(fn, label) {
      const cleanup = fn()
      effects.push({ label, cleanup })
      return () => { if (typeof cleanup === 'function') cleanup() }
    },
    get(service) {
      if (service === 'sessionProjections') {
        projectionServiceReads += 1
        // 阶段 3 [27] 三种形态：
        //   present（默认）→ 正常服务
        //   missing        → 始终缺失（诚实降级）
        //   late           → apply 时缺失、之后才就绪（P1-2 关键路径）
        if (projections === 'missing') return undefined
        if (projections === 'late' && projectionServiceReads === 1) return undefined
        return {
          async register(def) {
            projectionRegisters.push(def)
            return {
              stateOf: () => policy,
              async dispose() {},
            }
          },
        }
      }
      if (service === 'llm') {
        return { listProviders: () => providers }
      }
      if (service === 'agentTeams') {
        if (team === undefined) return undefined
        return { isEnabled: () => team }
      }
      if (service === 'settings') {
        // uiSelection === undefined → 服务缺失（插件未装）
        if (uiSelection === undefined) return undefined
        return {
          describe: () => [{ ns: 'subagent-route-badge', value: uiSelection }],
        }
      }
      if (service === 'systemPrompt') {
        // [44] 全服务口径：systemPrompt 就绪时 installConcurrencyPrompt 会多登记 2 个 effect。
        return systemPrompt
      }
      if (service === 'tools') {
        return {
          view: () => ({
            // visible 是「restriction 之后真正可见的」工具集合。
            // 真实实现里它是 Map<string, ToolDefinition>。
            visible: new Map(
              discovery ? [['list_subagent_models', { name: 'list_subagent_models' }]] : [],
            ),
            knownNames: new Set(discovery ? ['list_subagent_models'] : []),
          }),
          /**
           * 复刻真实 `tools.definitions(agent)`：返回该 scope 可见的工具定义。
           *
           * 关键：`dsh-tool-subagent` 只在 `modelSelection: true` 时才把
           * provider/model/reasoning_effort 放进 parameters.properties。
           * 本插件靠这一点判断「该实例是否支持注入」——
           * 早先硬编码黑名单导致向未开 modelSelection 的 subagent_glm 注入，
           * 使其 100% 委派失败。
           */
          definitions: () => [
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
              // fork 不支持模型选择
              name: 'subagent_fork',
              parameters: { properties: { description: { type: 'string' }, prompt: { type: 'string' } } },
            },
            {
              // - insert: 新增实例，profile 里只配了 agentOptions，没开 modelSelection
              name: 'subagent_glm',
              parameters: { properties: { description: { type: 'string' }, prompt: { type: 'string' } } },
            },
          ],
        }
      }
      return undefined
    },
    // round-7：真实 Cordis 对同一事件支持**多个**监听器（按注册顺序串成 waterfall）。
    // 早先这里只存最后一个 handler，于是 gate.mjs 的 tools/execute 监听器会把
    // inject.mjs 的注入监听器整个覆盖掉——注入行为在测试里凭空消失。
    //
    // 现在内部按数组保存，并把 listeners[event] 暴露成一个**组合 waterfall 函数**：
    // 调用点写法完全不变（仍是 listeners['tools/execute'](exec, next)），
    // 但它会按注册顺序依次执行所有 handler，语义与真实 Cordis 一致。
    on(event, handler) {
      const chain = (handlerChains[event] ??= [])
      chain.push(handler)
      // 监听器签名不统一：tools/execute 是 (exec, next)，
      // tools/post-execute 是 (exec, result, next)。这里不猜测签名，
      // 直接按真实 Cordis waterfall 语义转发：链尾调用调用方给的最后一个函数参数。
      listeners[event] = (...args) => {
        const tail = args[args.length - 1]
        const rest = args.slice(0, -1)
        const run = (index) => {
          if (index >= chain.length) {
            return typeof tail === 'function' ? tail() : Promise.resolve(undefined)
          }
          return chain[index](...rest, () => run(index + 1))
        }
        return run(0)
      }
      // t6 P2-1：真实 cordis ctx.on 返回 disposer。返回可移除本 handler 的函数，
      // 覆盖 completion/todo-gate 里 `typeof off === 'function'` 的真分支（此前 mock 恒 undefined）。
      return () => {
        const index = chain.indexOf(handler)
        if (index >= 0) chain.splice(index, 1)
      }
    },
    tools: {
      register(def) { registeredTools.push(def); return () => {} },
    },
  }

  // ── 用 Proxy 复刻真实 Cordis context 的 get 陷阱 ──
  //
  // 2026-11-18 审查 P1-3：早先 fakeCtx 是普通对象，`ctx.configForms` 直访
  // 只会静默返回 undefined；而真实 Cordis 的 context 是 Proxy，get 陷阱对
  // **未 inject 的属性会同步抛错**（cordis/src/reflect.ts:152）：
  //     throw new Error(`cannot get property "configForms" without inject`)
  //
  // 正是这个差异让「徽标彻底消失」那次事故的同类 bug 在 99 项测试下全绿。
  // 现在用 Proxy 复刻：未在 inject 声明、也不是 cordis 自身 API 的属性，
  // 访问即抛错。
  const CORDIS_API = new Set([
    'get', 'inject', 'effect', 'on', 'emit', 'set', 'start', 'stop',
    'logger', 'reflect', 'events', 'fiber', 'scope', 'root', 'dispose',
    'plugin', 'registry', 'runtime', 'tools',
  ])
  // [44] 全服务口径：真实 cordis 的 ctx.inject 会给 late binding 注册回调；这里只在
  // 显式要求时提供（默认 false，保持旧 mock 的「无 inject」基线不变）。
  if (inject) {
    target.inject = (deps, callback) => {
      try {
        const disposer = callback({ get: (service) => target.get(service) })
        return typeof disposer === 'function' ? disposer : () => {}
      } catch { return () => {} }
    }
  }

  // lib 声明 inject = ['tools']，故 tools 可用
  const DECLARED = new Set(['tools'])

  return new Proxy(target, {
    get(obj, prop, receiver) {
      if (typeof prop === 'symbol') return Reflect.get(obj, prop, receiver)
      if (prop in obj) return Reflect.get(obj, prop, receiver)
      if (CORDIS_API.has(prop) || DECLARED.has(prop)) return Reflect.get(obj, prop, receiver)
      // 复刻真实语义：未声明属性访问即抛错
      throw new Error(`cannot get property "${prop}" without inject`)
    },
    has(obj, prop) {
      return prop in obj
    },
  })
}

/** 与 lib 内 formatRoute 同格式，用于比对三处输出。 */
function routeTextOf(route) {
  const provider = route?.provider ?? '(未定)'
  const model = route?.model ?? '(未定)'
  const effort = route?.reasoningEffort === undefined ? '' : ` / effort=${route.reasoningEffort}`
  return `${provider}/${model}${effort}`
}

/** 从自检报告里取出「本次将使用」那一行。 */
function routeFromReport(report) {
  // reason 本身可能含全角括号（如「继承主代理（…不会注入）」），因此用贪婪匹配取最外层
  const match = /本次将使用：\s*(.+?)（(.*)）/.exec(report)
  return match === null ? undefined : { route: match[1], reason: match[2] }
}

/** 从委派后提示里取出路由与来源。 */
function routeFromNotice(text) {
  const match = /子代理路由：(.+?)（(.*)）/.exec(text)
  return match === null ? undefined : { route: match[1], reason: match[2] }
}

/**
 * 契约 §7 冻结语料（24 条，C/E 共用，不得增删）。
 * [25][26] 两节共用这一份，避免两处语料漂移。
 */
const FROZEN_CORPUS = [
  '批量重命名这 50 个函数',
  '审查这 8 个模块的架构设计，每个都要深度分析',
  '深度审查这 3 个模块的架构',
  '并发检查这 1 个文件',
  '检查这 10 个文件',
  '不要并发，按顺序处理这 10 个文件',
  '先分析架构问题，然后重构核心模块',
  '帮我看看这个函数',
  '10 个文件',
  '分阶段处理这 10 个文件，每阶段依赖上一阶段',
  '并发扫描 20 个仓库的安全问题',
  'rename 50 functions in batch',
  'analyze the architecture',
  'strengthen the 10 functions',
  '重命名这 10 个文件',
  '批量并发处理，然后基于结果再汇总',
  '并发深度审查这些模块的架构',
  '并发检查这些文件',
  '分析并评估这 10 个文件',
  '重命名并分析这 10 个文件',
  '同时评估这 5 个接口的性能，并给出优化方案',
  '逐个审查这 6 个模块的安全性',
  '深度审查这 20 个模块的架构，每个都要彻底分析',
  '并发评估这 3 个接口的性能',
]

/** 契约 §6 INV-1 三分法：fact 键白名单 / code 正则 / scatter·deep 枚举。 */
const FACT_KEY_WHITELIST = ['code', 'words', 'subtasks', 'cap', 'gain', 'scatter', 'deep']
const FACT_CODE_PATTERN = /^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$/
const SCATTER_VALUES = ['high', 'none']
const DEEP_VALUES = ['high', 'medium', 'low', 'none']
/** 契约 §1 明确删除的 5 个散文字段。 */
const VERDICT_PROSE_KEYS = ['reasons', 'warnings', 'efficiencyNote', 'writeRiskNote', 'splitHint']


// ── 跨分片共享导出（W7-006：main() 拆成 test/test-main-*.mjs 后，共享 helper 的唯一入口）──
export {
  checker, check, sectionMark,
  RUN_TAG, uniqueSessionId, deepFreeze, fakeAgent, confirmGate, fakeCtx,
  routeTextOf, routeFromReport, routeFromNotice,
  FROZEN_CORPUS, FACT_KEY_WHITELIST, FACT_CODE_PATTERN, SCATTER_VALUES, DEEP_VALUES, VERDICT_PROSE_KEYS,
  apply, name, resolveEffectiveRoute,
  scoreTask, analyzeTask, buildReasoningReport, reasoningPlanOf, buildReasoningBrief,
  maskMentions, analyzeModality, hitQuote, planVerdictOf, deepCapFor,
  FACT_RULES, renderFacts, efficiencyLabel, writeRiskLabel, tierLabel, confidenceLabel, labelOf,
  rangeLines, splitHintOf, executionTips,
  buildConcurrencyReport, buildReasoningConcurrencyReport,
}

/** 最后进入的区块标题（main().catch 定位用；分片各自调用 sectionMark 也会更新它）。 */
export function getCurrentSection() { return currentSection }
