/**
 * 派发硬闸（X5 确立 / X6 语义修正）：仅多路并发时要求共享任务。
 *
 * ── X6 修正（用户判断 + 官方源码实据）──
 *
 *   官方 subagent 工具描述："Delegate a self-contained task" —— 自包含任务，
 *   不要求创建共享任务。TEAM_POLICY（dsh-tool-agent-team）把共享任务板定位为
 *   多方协调工具：Split write work into disjoint scopes + task dependencies +
 *   agents claim ready tasks themselves。
 *
 *   旧版（X5）把"必须存在可领取任务"做成**任何派发**（含第 1 路）的前置条件，
 *   等于把协调工具变成了派发前置门槛，过严：单个 agent 根本没必要走共享任务板。
 *
 *   现在改为【仿 todo-gate 的本轮并发计数】语义：
 *
 *     单路派发（本轮 running === 0）          → 放行（官方自包含任务，不需要共享板）
 *     真并发（本轮 running >= 1，本次是第 2+ 路）→ 要求存在可领取任务，否则拦
 *
 * ── 判定顺序（tools/execute 拦截派发工具）──
 *   a. config.enabled === false            → 放行（整闸不生效）
 *   b. runningCount(key) === 0             → 放行（单路，官方不要求共享任务）
 *   c. readUnclaimed(...) === null         → 放行（服务不可用，不拦）
 *   d. available = 可领取(ready!==false) - 本会话 reserved 为空 → 拦（文案区分「被依赖挡住」/「被占用」）
 *   e. reserve 最小 id → 放行；派发体抛错则释放本次 reserve
 *   f.（X10 修法一）e 放行后，在结果上附加「本路已占用 task-XXX」提示 ——
 *      拦截文案只在拦时可见，放行时静默会让主 agent 从不知道要把 task id 写进
 *      子代理 prompt（用户实测 6 路并发审计：21 个任务建了全部 pending 无人领）。
 *
 * ── V-FLOW（1.3.0-dev 批次 W2）：并发判断会话级开关，默认关 ──
 *
 *   开关状态层在 lib/flow-state.mjs：按会话读 settings 会话表的 dispatchFlow 字段
 *   （'on' = 开；'off' / 缺失 / 脏值 = 模块默认关），一切读取异常折默认。
 *   关态 = 本会话不启用判断层 = **完全不走插件协调**：本闸在会话键取得之后直接
 *   `next()`，不判「第 2 路起要求存在可领取共享任务」、不 reserve 占位（reserved
 *   不变）、不追加放行回执；开态行为与旧版逐字一致。
 *   不属判断层、与开关解耦的观察面照常运转：tools/execute 上的 V-INT 中断提示
 *   查点、生命周期 run 记录、台账 / 投影 / 面板（关闸不关账，与 enabled:false
 *   同族纪律）。旁路读取异常一律按默认关处理（旁路）。
 *
 * ── 本轮并发计数（与 todo-gate.mjs 同构）──
 *   · 订阅 subagent/start（记 runKey + turn）与 subagent/end（按 runKey 删）
 *   · 订阅 session/event 的 turn/start 清上一轮记录（本轮第 1 路永远按单路放行）
 *   · runningCount(key) 只统计本轮（同 turn）的 run + 在途派发（pre-emit 窗口）
 *   · 带 staleRunMs（30 分钟）与 sanityCap（32）逃生阀
 *   · 语义边界（F5 同源）：跨轮逐条派发（每路之间等一个完整子代理生命周期）不计入本轮并发；
 *     turn/start 清零后本轮第 1 路永远按单路放行 —— 这是刻意边界，不属本闸拦截范围。
 *
 * ── 状态维护 ──
 *   reserved       = Map<sessionKey+SEP+taskId, { turn, at, session, taskId }>  // 按会话归因的短期占位（t3-6）
 *   runningByParent= Map<parentKey, Map<runKey,{turn,startedAt}>>  // 本轮在跑的子代理
 *   callsByParent  = Map<parentKey, Map<callToken,{enteredAt}>>    // 在途派发
 *   turnBySession  = Map<sessionKey, number>        // 每个会话的轮次
 *
 * ── 必须的逃生阀（缺一不可）──
 *   ① config.enabled === false → 放行
 *   ② agentTeams 服务不可用 / 无 listTasks / listTasks 抛错 → 放行
 *   ③ sanityCap（默认 32）：本轮在跑数 / reserved 超限视为异常残留，降级放行
 *   ④ staleRunMs（默认 30 分钟）：孤儿 start 超时自动回收
 *   ⑤ 拦截/派发抛错前释放本次 reserve；派发失败撤销在途占位
 *   ⑥ dispose 时清空所有状态并摘监听器
 *   所有逃生阀方向都是 fail-open（宁可少拦，绝不永久锁死）。
 */

// X10 修法一：信封走 notice.mjs 的唯一构造函数（FIX6-MSGID：注入必须是完整 user 消息，
// 裸对象会让官方 assertMessageEventShape 拒绝、整份会话历史从此加载失败）。
// Issue#1 M1-W3：artifact 五段契约的**单一文案源**也在 notice.mjs —— 本文件本就依赖
// notice.mjs（同方向、无环），直接 import 引用，不造第二份副本。
import { ARTIFACT_CONTRACT, makeRawSnapshotMessage, recordSpawnRouteFact } from './notice.mjs'
// A-16（R2-SEC-03 / 仲裁 §2.4「P3 批首项」）：转义纪律复用 completion.mjs 的既有实现，
// 不在本文件写第三份。completion.mjs 只 import notice.mjs，与本文件无环。
import { escapeSystemReminder } from './completion.mjs'
// V-INT（批次 2 / B2-1）：中断标志的**唯一**状态源在 gate.mjs（与确认纪元 / 轮次代数同表纪律）。
// 本文件只做「读标志 + 往结果上挂提示」的查点，不持有第二份标志表 —— 两份状态必然漂移。
// 依赖方向（W2-F-20）：gate.mjs 不 import 本文件；它除**顶层动态加载 tier-state.mjs** 外
// 不 import 其它项目模块，因此无环。
import { checkInterrupt } from './gate.mjs'
// 【1.3.0-dev 并发判断会话级开关】会话开关状态层：settings 会话表 dispatchFlow 字段
// （默认关；读取异常折默认）。只读、零监听器；本文件在派发协调判定之前消费。
// 依赖方向：flow-state.mjs 只 import services.mjs；本文件 → flow-state 单向边，无环。
import { flowEnabledOf } from './flow-state.mjs'
// W2-F-07：三闸共用的 run 计数/记录（同一套实现，禁止在本模块再复制一份）。
import { createRunRegistry, isDelegationName as sharedIsDelegationName, parentKeyOf as sharedParentKeyOf, sessionOrAgentKey, nonEmptyStringOf } from './run-registry.mjs'
// Issue#6 B0+（派发回执 / 面板行显示实际模型档）：路由解析**复用** route.mjs 的既有
// 解析链（与 check_subagent_selection / 自动注入同一条），本文件不写第二份解析。
//   · resolveChildRoute —— 父路由 + 显式参数 → 子代理实际路由（含「显式请求清空 effort」
//     的官方语义；这正是 issue 里「显式路由无 effort 时如实标默认」的判据来源）；
//   · hasExplicitRouteArgs —— 参数里是否显式给过 provider/model/reasoning_effort；
//   · injectedExecutions —— 这些参数是不是 inject.mjs 刚自动注入的（区分「手动指定」
//     与「按档位/界面选择自动应用」）。
// 依赖方向：inject.mjs → route/services/tier-state/projection，route.mjs 零依赖；
// 二者都不 import 本文件，无环。
import { resolveChildRoute, hasExplicitRouteArgs } from './route.mjs'
// §26.20（路由偏离审计修 2）：本路工具实例是否「路由固化」（schema 无 provider/model，
// 调用方参数不可覆盖）——判据复用 inject.mjs 的 routeInstanceProbe 三态，不写第二份探测。
// 依赖方向：inject.mjs 不 import 本文件，本文件 → inject 是单向边。
import { injectedExecutions, routeInstanceProbe } from './inject.mjs'

/**
 * 精确派发工具名（subagent_* 前缀另行覆盖 subagent_fork / subagent_glm 等实例）。
 *
 * 注意：**不含 `spawn_teammate`**。该工具在官方 v0.2.1-rc.2 已被移除
 * （dsh/docs/upgrade-guide/v0.2.1-rc.2/agent-team-subagents/guide.md：移除 spawn_teammate
 * 及 Team 作用域的 send_message / list_agents / interrupt_agent，迁移为 subagent），目标宿主上
 * 不可达。此前 gate.mjs / todo-gate.mjs 只认 subagent 与 subagent_* 前缀，唯本文件多认一个
 * spawn_teammate，造成「三闸委派名单分叉」（t4 F6/P2）。现收敛为与另两闸完全一致的口径
 * （subagent 精确 + subagent_* 前缀）；保留本注释说明移除原因与官方依据。
 */
const DELEGATION_EXACT = new Set(['subagent'])

/**
 * 判断工具名是否为派发工具。
 * @param {unknown} name
 * @returns {boolean}
 */
function isDelegationName(name) {
  return sharedIsDelegationName(name)
}

/* ══════════════════════════════════════════════════════════════════════════
 * Issue#6 B0+：派发实际模型档（spawn route）
 *
 * 需求（issue #6 最新评论「补强」段 B0+）：spawn 成功回执与进度面板行显示
 * 该子代理**实际**路由（provider/model · effort）；显式路由无 effort 时如实标
 * 「effort=默认（未指定）」，不假装 max。
 *
 * 解析链（零第二实现）：全部委托给 route.mjs 的 resolveChildRoute ——
 *   · 它是 check_subagent_selection 的 resolveEffectiveRoute 的内部核心；
 *   · 它复刻官方 resolveChildAgentOptions：父路由 + 显式参数 + 「显式请求清空 effort」
 *     语义。本文件只做「取字段 + 格式化 + 记账」，不重写任何判定。
 * 数据源时点：tools/execute 的 exec.arguments 此时已经过 inject.mjs（若本插件按
 * 确认档位 / 界面选择自动注入，参数里已带 provider/model/reasoning_effort），
 * 因此这里解析出的就是**即将交给宿主的那一份**参数，与实际子代理一致。
 *
 * 记账（面板数据源）：宿主 subagent/start 载荷（SubagentRunInfo）只有
 * { runId, provider(运行时名), parentSessionId, id, local }，不含路由；所以由本文件
 * 在放行前解析、用 registry 的 AsyncLocalStorage owner 精确配对到 start 的 childId
 * （runInContext，gate.mjs 同款），再经 notice.mjs 的 facts 通道送达客户端。
 *
 * 诚实纪律：读不到 provider/model → 不记 facts、回执不出模型档行（绝不臆造）；
 * effort 缺失 → 显示「默认（未指定）」（绝不用空串冒充 max）。
 * ══════════════════════════════════════════════════════════════════════════ */

/** 回执行前缀（逐字契约，测试/文档按此断言）。 */
export const SPAWN_ROUTE_LINE_PREFIX = '本次派发模型档：'

/** 未指定 effort 时的诚实标注（issue 原文要求逐字一致）。 */
export const SPAWN_EFFORT_UNSPECIFIED = '默认（未指定）'

/**
 * §26.20（路由偏离审计修 2）：本路工具实例路由固化时的对账提示行。
 *
 * 与自检报告的「路由固化」警示、注入跳过提示同一判据（routeInstanceProbe === 'fixed'）：
 * 三处口径一致，才不会出现「回执说有、自检说没有」。
 * 只有在能**确证**实例不含模型选择字段时才出现；探测不到 → 整行缺席（绝不臆造）。
 */
export const ROUTE_FIXED_RECEIPT_LINE = '注意：该工具实例路由固化，界面选择未生效；实际路由以实例配置为准。'

/** 在途派发的已解析路由：callToken → fact（start 配对后即删；上限防泄漏）。 */
const pendingRouteFacts = new Map()
/** 在途路由表上限（与 sanityCap 同量级：一轮并发不可能更多）。 */
const MAX_PENDING_ROUTE_FACTS = 64

/**
 * 解析一次委派的实际路由 fact（纯函数、零 I/O、绝不抛错）。
 *
 * @param {object} agent 调用方 agent（父路由来源）
 * @param {unknown} args 工具参数（tools/execute 的 exec.arguments）
 * @param {boolean} [autoInjected] 参数是否由本插件自动注入（injectedExecutions）
 * @returns {{provider: string|null, model: string|null, effort: string|null, source: 'explicit'|'auto-injected'|'inherited'}|undefined}
 */
export function spawnRouteFactsOf(agent, args, autoInjected = false) {
  try {
    const resolved = resolveChildRoute(agent, args ?? undefined)
    const route = resolved !== null && typeof resolved === 'object' && resolved.route !== null
      && typeof resolved.route === 'object'
      ? resolved.route
      : {}
    const provider = typeof route.provider === 'string' && route.provider !== '' ? route.provider : null
    const model = typeof route.model === 'string' && route.model !== '' ? route.model : null
    // effort 用官方字段名 reasoningEffort；空串 / 非字符串一律视为未指定（= null）。
    const effort = typeof route.reasoningEffort === 'string' && route.reasoningEffort !== ''
      ? route.reasoningEffort
      : null
    let source = 'inherited'
    if (autoInjected === true) source = 'auto-injected'
    else if (hasExplicitRouteArgs(args)) source = 'explicit'
    return { provider, model, effort, source }
  } catch {
    return undefined
  }
}

/**
 * 一行渲染路由 fact（回执与面板行同一口径）。
 * 读不到 provider/model → ''（调用方据此不出该行，绝不臆造）。
 * @param {{provider?: string|null, model?: string|null, effort?: string|null}|undefined} fact
 * @returns {string}
 */
export function formatSpawnRoute(fact) {
  if (fact === null || typeof fact !== 'object') return ''
  const provider = typeof fact.provider === 'string' && fact.provider !== '' ? fact.provider : ''
  const model = typeof fact.model === 'string' && fact.model !== '' ? fact.model : ''
  if (provider === '' || model === '') return ''
  const effort = typeof fact.effort === 'string' && fact.effort !== '' ? fact.effort : SPAWN_EFFORT_UNSPECIFIED
  return provider + '/' + model + ' · effort=' + effort
}

/**
 * 来源后缀（只进回执行；面板行只显示路由本身，宽度有限）。
 * @param {string|undefined} source
 * @returns {string}
 */
export function spawnRouteSourceLabel(source) {
  // Issue#7 W6 文案可读化：'（显式指定）' → '（手动指定）'（判据不动，只改呈现词）。
  if (source === 'explicit') return '（手动指定）'
  if (source === 'auto-injected' || source === 'confirmed-tier') return '（按档位/界面选择自动应用）'
  if (source === 'inherited') return '（继承主代理）'
  return ''
}

/**
 * 回执里的模型档行（整行；读不到路由 → ''）。
 * 例：本次派发模型档：magpie/auto/deepseek-flash · effort=max（继承主代理）
 * @param {object|undefined} fact
 * @returns {string}
 */
export function spawnRouteReceiptLine(fact) {
  const routeText = formatSpawnRoute(fact)
  if (routeText === '') return ''
  // A-16（N4）：provider/model/effort 来自模型可控的 exec.arguments 与用户配置，原样
  // 拼进 <system-reminder> 可提前闭合提醒块；本行唯一消费点是 buildReserveNoticeMessage
  // 的 system-reminder 文本（同函数 task id 已转义），此处与 inject.mjs 同数据同口径。
  // 逻辑判断不涉及本行，只转义展示值；正常输入逐字不变。
  return escapeSystemReminder(SPAWN_ROUTE_LINE_PREFIX + routeText + spawnRouteSourceLabel(fact?.source))
}

/** 登记一次在途派发的路由（owner token 为键；provider/model 不全 → 不登记）。 */
function rememberPendingRoute(token, fact) {
  if (typeof token !== 'string' || token === '') return
  if (fact === null || typeof fact !== 'object') return
  if (typeof fact.provider !== 'string' || fact.provider === '') return
  if (typeof fact.model !== 'string' || fact.model === '') return
  if (!pendingRouteFacts.has(token) && pendingRouteFacts.size >= MAX_PENDING_ROUTE_FACTS) {
    const oldest = pendingRouteFacts.keys().next()
    if (oldest.done !== true) pendingRouteFacts.delete(oldest.value)
  }
  pendingRouteFacts.set(token, { provider: fact.provider, model: fact.model, effort: fact.effort ?? null, source: fact.source })
}

/** 取走一次在途路由（配对后立即删，避免同一调用被多个 start 复用）。 */
function takePendingRoute(token) {
  if (typeof token !== 'string' || token === '') return undefined
  const fact = pendingRouteFacts.get(token)
  if (fact !== undefined) pendingRouteFacts.delete(token)
  return fact
}

/** 任务占位存活上限（毫秒）；turn/start 时清理超时条目。 */
const DEFAULT_RESERVED_TTL_MS = 30 * 60 * 1000

/** 单个 run 的存活上限（毫秒）。超过即视为 end 丢失的孤儿并回收（与 todo-gate 同名同默认）。 */
const DEFAULT_STALE_RUN_MS = 30 * 60 * 1000

/** 本轮在跑数 / reserved 超过此值即判为异常残留，降级放行并告警（逃生阀，与 todo-gate 同默认）。 */
const DEFAULT_SANITY_CAP = 32

/** 告警去重集合上限（超过就整体清空，避免无界增长）。 */
const MAX_WARN_KEYS = 64

/**
 * 已被某次派发占用、尚未被领取的任务。
 *
 * 键 = `sessionKey + RESERVED_KEY_SEP + taskId`（t3 问题6：reserved 曾以裸 task id 为键，
 * 官方 task id 形如 task-N 且每个根会话任务板独立起号，两个 Team 会话同时并发派发时裸
 * task-1 会互相假拦截 / 提前释放 —— 现按会话归因）。
 * @type {Map<string, {turn:number, at:number, session:string, taskId:string}>}
 */
const RESERVED_KEY_SEP = '\u0000'

/** 组合 reserved 主键（会话 + 任务 id）。 */
function reservedKeyFor(key, taskId) { return key + RESERVED_KEY_SEP + taskId }

/** 该会话当前占用的任务 id 列表（文案与判定用）。 */
function reservedTaskIdsFor(key) {
  const out = []
  for (const entry of reserved.values()) {
    if (entry.session === key) out.push(entry.taskId)
  }
  return out
}

/** 该会话是否占用了某任务。 */
function isReservedFor(key, taskId) {
  return reserved.has(reservedKeyFor(key, taskId))
}

let reserved = new Map()

/** 每个 parentSession 本轮在跑的子代理：Map<parentSessionId, Map<runKey, { turn, startedAt }>>。 */
/** 每个 parentSession 当前「已进入 tools/execute、尚未返回」的委派调用：Map<parentSessionId, Map<callToken, { enteredAt }>>。 */
/** 每个 session 的当前轮次：Map<sessionKey, number>。turn/start 时递增，缺省 0。 */
/** 每个 session 最近一次见到的 agent 引用：Map<sessionKey, object>。
 *  供 subagent/end 触发 reconcile 时读任务板（t4 F9）；读取失败一律 fail-open。 */
let lastAgentBySession = new Map()

/** 派发调用 token 的自增序号（只增不减，避免 reset 后旧调用误删新占位）。 */
/** 无 runId / id 的本地 start 事件用的自增序号。 */
/** 全局轮次自增（仅用于 dispatchGateState().turnSeq 诊断展示）。 */
let turnSeq = 0

/** 告警去重集合：同一类问题只 warn 一次。 */
let warnedKeys = new Set()

// ── W2-F-07：run 计数/记录统一由 lib/run-registry.mjs 提供（三闸共用同一套实现）──
const registry = createRunRegistry({
  clock: () => clock(),
  staleRunMs: () => staleRunMs,
  turnMode: 'turn',
  entryTurnField: 'turn',
  entryOf: ({ startedAt, turn }) => ({ turn, startedAt }),
  ttlRequiresPositive: true,
  invalidStartedAtExpired: true,
})

/** 当前生效的 reserve 存活上限（installDispatchGate 选项可覆盖）。 */
let reservedTtlMs = DEFAULT_RESERVED_TTL_MS

/** 当前生效的孤儿回收时长（installDispatchGate 选项可覆盖）。 */
let staleRunMs = DEFAULT_STALE_RUN_MS

/** 当前生效的逃生阀阈值（installDispatchGate 选项可覆盖）。 */
let sanityCap = DEFAULT_SANITY_CAP

/** 当前生效的时钟（测试可注入）。 */
let clock = () => Date.now()

/**
 * 去重告警。logger 不可用时静默跳过，绝不影响主流程。
 * @param {object} ctx
 * @param {string} tag
 * @param {string} message
 */
function warnOnce(ctx, tag, message) {
  try {
    if (warnedKeys.has(tag)) return
    if (warnedKeys.size >= MAX_WARN_KEYS) warnedKeys = new Set()
    warnedKeys.add(tag)
    ctx?.logger?.warn?.('[team-preflight] ' + message)
  } catch { /* logger 不可用也不影响放行 */ }
}

/**
 * 取任务 id 里的数字（task-115 → 115），无数字则 Infinity（排到最后）。
 * @param {string} id
 * @returns {number}
 */
function taskNumberOf(id) {
  const match = /(\d+)/.exec(String(id))
  return match === null ? Number.POSITIVE_INFINITY : Number(match[1])
}

/**
 * 实时读取当前可领取任务（status=pending 且无 ownerId）。
 *
 * 数据源：官方宿主服务 ctx.get('agentTeams').listTasks(agent)，与官方
 * dsh-tool-agent-team 的 team_task_list 同源，不依赖事件流。
 *
 * 返回 **pending 且无 owner** 的任务（**含被 blockedBy 挡住的**），由调用方用
 * `t.ready !== false` 过滤出真正可领取集合：这样拦截文案才能区分「被依赖挡住」与
 * 「被他人占用」（t3 问题5），且 reconcile 时仍能按「全部 pending 无主」正确对账。
 *
 * @param {object} ctx cordis context
 * @param {object} [agent] 当前派发的主 agent（listTasks 的 caller）
 * @returns {Array<object> | null} pending+无主任务数组；服务不可用 / 无 listTasks / 抛错时返回 null
 */
function readUnclaimed(ctx, agent) {
  let teams
  try {
    if (typeof ctx?.get === 'function') teams = ctx.get('agentTeams')
  } catch { teams = undefined }
  if (teams === null || typeof teams !== 'object' || typeof teams.listTasks !== 'function') return null
  try {
    const tasks = teams.listTasks(agent)
    if (!Array.isArray(tasks)) return null
    return tasks.filter((t) => t !== null && typeof t === 'object'
      && t.status === 'pending' && (t.ownerId === undefined || t.ownerId === null))
  } catch { return null }
}

/**
 * 从候选 id 列表里挑 id 数字最小的一个（同号按字典序稳定兜底）。调用前保证候选非空。
 * @param {string[]} ids
 * @returns {string | undefined}
 */
function pickSmallestAvailable(ids) {
  let best
  let bestNumber = Number.POSITIVE_INFINITY
  for (const id of ids) {
    const number = taskNumberOf(id)
    if (number < bestNumber || (number === bestNumber && (best === undefined || id < best))) {
      bestNumber = number
      best = id
    }
  }
  return best
}

/**
 * 从 session / agent 取会话标识（session/event 首参是 session，tools/execute 的 exec.agent.session 也是）。
 * @param {object} sessionOrAgent
 * @returns {string | undefined}
 */
function sessionKeyOf(sessionOrAgent) {
  return sessionOrAgentKey(sessionOrAgent)
}

/**
 * 取生命周期事件的 parentSessionId（宿主 runInfo 字段，非空字符串才有效）。
 * @param {object} info
 * @returns {string | undefined}
 */
function parentKeyOf(info) {
  return sharedParentKeyOf(info)
}

/**
 * 为一次 start 生成 run 标识（与 todo-gate 同构的前缀方案）。
 * 优先级：runId → id → 自增序号。加前缀避免「有 runId 的 end」与「只有 id 的 start」互相误删。
 * @param {object} info
 * @returns {string}
 */
// resolveRunKey 已并入 lib/run-registry.mjs（registry.recordStart 内部生成）。


/** @param {string} key @returns {number} 当前轮次（缺省 0） */
function currentTurnOf(key) {
  return registry.currentTurn(key)
}

/**
 * 进入新的一轮：轮次 +1，并清空上一轮遗留的运行记录与在途占位。
 * 上一轮子代理是否还在跑，与「本轮第几路派发」无关；不清理会把上一轮 in-flight 误当本轮真并发。
 * @param {string} key
 * @param {object} [event] turn/start 事件（data.turn 可用时优先采用宿主轮次号）
 */
function beginNewTurn(key, event) {
  registry.beginNewTurn(key, event)
}

/**
 * 回收某 session 中超过存活上限仍未 end 的孤儿记录，返回剩余 bucket（A-02/C3-01 TTL 兜底）。
 * @param {string} key
 * @returns {Map<string, {turn:number, startedAt:number}> | undefined}
 */
function pruneExpiredRuns(key) {
  return registry.pruneExpiredRuns(key)
}

/**
 * 回收某 parent 下超过存活上限仍未返回的派发占位，返回剩余在途数。
 * @param {string} key
 * @returns {number}
 */
function pruneExpiredCalls(key) {
  return registry.pruneExpiredCalls(key)
}

/**
 * 登记一次派发调用（判定通过、即将进入工具体）。必须与判定同一同步段（中间不能有 await）。
 * @param {string} key
 * @returns {{ token: string, key: string, enteredAt: number }}
 */
function beginCall(key) {
  return registry.beginCall(key)
}

/**
 * 释放一次派发调用（成功、抛错、被拒都必须走到这里）。
 * @param {string} key
 * @param {string} token
 */
function endCall(key, token) {
  return registry.endCall(key, token)
}

/**
 * subagent/start：登记本轮 run；Issue#6 B0+ 把本次派发解析好的实际路由配对到
 * childId（面板行数据源）。
 *
 * 配对机制：registry.recordStart 内部用 AsyncLocalStorage（runInContext）算出该 start
 * 所属的派发调用 token（owner）—— start 来自哪个工具体调用，就归属哪个 token。
 * 归因失败（owner 缺失 / 不是本文件的调用）→ 不落账、不抛错：路由只是展示增强，
 * 绝不能因它影响派发本身（与全模块 fail-open 纪律一致）。
 * @param {object} info subagent/start 事件载荷
 */
function startRun(info) {
  const key = parentKeyOf(info)
  if (key === undefined) return
  const started = registry.recordStart(key, info)
  try {
    const owner = started === null || started === undefined ? undefined : started.owner
    if (owner === null || owner === undefined) return
    const fact = takePendingRoute(owner)
    if (fact === undefined) return
    const agentId = nonEmptyStringOf(info?.id)
    if (agentId === null) return
    // facts 写入侧全防御（recordSpawnRouteFact 自身也 try/catch）：失败静默。
    recordSpawnRouteFact(key, agentId, fact)
  } catch { /* facts 仅展示增强：失败静默，绝不打断生命周期统计 */ }
}

/**
 * subagent/end：按 runKey 精确对账；重复 end 幂等。无 runId 时退化为「结束最早开始的那一路」。
 * @param {object} info
 */
function endRun(info) {
  const key = parentKeyOf(info)
  if (key === undefined) return
  registry.recordEnd(key, info)
}

/**
 * 清理超过 reservedTtlMs 的 reserve 条目（turn/start 时调用，防泄漏）。
 * @returns {number} 清理条数
 */
function sweepReserved() {
  const now = clock()
  let removed = 0
  for (const [id, info] of reserved) {
    if (!Number.isFinite(info?.at) || now - info.at >= reservedTtlMs) {
      reserved.delete(id)
      removed += 1
    }
  }
  return removed
}

/**
 * 把已不在「可领取集合」里的 reserve 释放掉（任务被 claim / 完成后释放名额）。
 *
 * reserve 的语义是「我把这个任务留给某一路派发，等子代理来 claim」。任务一旦被
 * claim（ownerId 出现）或完成，它就不再出现在 unclaimed 里，这时占位已经没有意义，
 * 应立即释放，否则 reserved 只能等 TTL 才回收（名额泄漏）。
 * @param {string[]} unclaimedIds 当前可领取任务 id
 * @returns {number} 释放条数
 */
function reconcileReserved(key, unclaimedIds) {
  if (reserved.size === 0) return 0
  const set = new Set(unclaimedIds)
  let removed = 0
  // t3 问题6：只处理本会话的占位，绝不误删其它 Team 会话的 reserved（串号修复）。
  for (const [reservedKey, entry] of [...reserved]) {
    if (entry.session === key && !set.has(entry.taskId)) {
      reserved.delete(reservedKey)
      removed += 1
    }
  }
  return removed
}

/**
 * 用实时任务板对账某会话的 reserved（t4 F9：subagent/end 触发，及时释放已被领取的占位）。
 * 旧实现只在 tools/execute 判定分支 reconcile；子代理 claim 后到模型下次派发之间 reserved 滞留，
 * 连续被拦时文案会指向已被领取的任务。这里在子代理结束时顺手对账一次（全 try/catch，fail-open）。
 * @param {object} ctx
 * @param {string|undefined} key
 */
function reconcileReservedFromBoard(ctx, key) {
  if (key === undefined) return
  const agent = lastAgentBySession.get(key)
  const unclaimed = readUnclaimed(ctx, agent)
  if (unclaimed === null) return
  const allIds = []
  for (const task of unclaimed) {
    const id = typeof task?.id === 'string' ? task.id : ''
    if (id !== '') allIds.push(id)
  }
  reconcileReserved(key, allIds)
}

/**
 * 读取某 parentSession 本轮的**在途派发数**（测试与诊断用）。
 *
 * 在途 = 本轮已 emit start 且尚未 end 的 run（只算当前 turn、TTL 回收）
 *      + 已进入 tools/execute 但尚未返回、start 还没 emit 的派发（pre-emit 窗口）。
 * @param {object|string} target agent / session / sessionKey
 * @returns {number}
 */
export function runningCount(target) {
  const key = typeof target === 'string' ? target : sessionKeyOf(target)
  if (key === undefined) return 0
  return registry.runningCount(key)
}

/**
 * 读取某 parentSession 当前「已进入 tools/execute、尚未返回」的派发数（测试与诊断用）。
 * @param {object|string} target
 * @returns {number}
 */
export function pendingDispatchCount(target) {
  const key = typeof target === 'string' ? target : sessionKeyOf(target)
  if (key === undefined) return 0
  return registry.pruneExpiredCalls(key)
}

/**
 * 构造拦截错误（可执行文案：并发协调要求 + team_task_create 指引 + 单路说明）。
 * @param {{unclaimedIds?: string[], running?: number}} [detail]
 * @returns {Error}
 */
function buildBlockError(detail = {}) {
  const unclaimedIds = Array.isArray(detail.unclaimedIds) ? detail.unclaimedIds : []
  const running = Number.isFinite(detail.running) ? detail.running : 0
  const reservedIds = Array.isArray(detail.reservedIds) ? detail.reservedIds : []
  const blockedIds = Array.isArray(detail.blockedIds) ? detail.blockedIds : []
  const availableCount = unclaimedIds.filter((id) => !reservedIds.includes(id)).length
  const reservedCount = reservedIds.length
  let text = '并发派发被拦下：第 2 路起需要共享任务来协调写范围。\n'
    + '\n'
    + '依据：官方 TEAM_POLICY 把共享任务板定位为多方协调工具——'
    + '「Split write work into disjoint scopes, record expected write scopes on shared tasks」。\n'
    + '\n'
    + '请先：\n'
    + '1. 调用 team_task_create 建立任务（subject + description + write_scopes，写范围互不重叠）\n'
    + '2. 在子代理的 prompt 第一条写：用 team_task_update 领取 task-XXX（action: "claim"）\n'
    + '3. 再派这一路；第 3、4 路同理，每路对应一个可领取任务\n'
    + '\n'
    + '注意：单路派发不需要共享任务（官方 subagent 是自包含任务）；'
    + '只有本轮已有派发在跑、这是第 2 路起时才要求共享任务。\n'
    + '\n'
    + '当前状态：本轮在跑 ' + running + ' 路，未领取任务 ' + availableCount + ' 个，已占用但未领取 ' + reservedCount + ' 个。'
  if (blockedIds.length > 0) {
    text += '\n另有 ' + blockedIds.length + ' 个任务因依赖（blockedBy）尚未完成，暂时不可领取（ready=false）：'
      + blockedIds.join('、') + '。请先完成其依赖任务，或改用其它未领取任务；本闸不会占用它们。'
  }
  if (reservedIds.length > 0) {
    text += '\n已占用但没人领取的任务：' + reservedIds.join('、')
      + '。这些是本闸的占用记录；若对应子代理已经领取，下次派发时会自动释放，无需重复操作。'
      + '否则请让对应子代理用 team_task_update 领取（action: "claim"），或改用其它未领取任务。'
  }
  return new Error(text)
}

/**
 * 构造「本路派发已占用共享任务 X」的占位提示消息（X10 修法一）。
 *
 * 信封只能走 makeRawSnapshotMessage（FIX6-MSGID）：id / role / source.kind 在
 * notice.mjs 单点生成，任何注入点不得自己拼消息对象。文案自带
 * <system-reminder> 包裹，故用 makeRawSnapshotMessage（不再二次包裹）。
 * Issue#2（提醒式闭环）：放行回执不能只说「占了 X」——root 派发 prompt 里仍可能不写
 * task id，子代理不 claim、完成后不 complete，面板长期 pending（实测 task-57/58）。
 * 因此这里再补两件**提醒**（绝不替模型改任务状态）：
 *   · 本批仍可领取的任务清单（可领取 = unclaimed 且非 blocked；调用方已扣除本会话
 *     占位与本路 chosen）——root 据此给后续每路 prompt 写 task id；
 *   · 同一句领取纪律（与 tools.mjs TASK_CLAIM_DISCIPLINE 逐字一致）。
 * 清单为空（本批只此一路 / 无剩余可领取）→ 文案与旧版逐字一致，不添乱。
 * @param {string} reservedId - 本次 reserve 占用的任务 id
 * @param {string[]} [claimableIds] - 本批可领取的任务 id（含 chosen；调用方传 verdict.claimable）
 * @param {object} [spawnRoute] - 本路实际路由 fact（spawnRouteFactsOf 的产物；缺省 → 不出该行）
 * @param {boolean} [routeFixedInstance] - 本路工具实例是否路由固化（§26.20；缺省 → 不出对账行）
 * @returns {{id: string, role: 'user', content: object[], source: object}}
 */
function buildReserveNoticeMessage(reservedId, claimableIds = [], spawnRoute = undefined, routeFixedInstance = false) {
  // A-16（R2-SEC-03）：reservedId 来自任务板（ctx.get('agentTeams').listTasks → task.id），
  // 是**跨信任边界**的数据。原样拼进 <system-reminder> 时，id 里若含
  // `</system-reminder>` 就能提前闭合提醒块，把后续文本降级成主 agent 上下文里的
  // 普通用户消息 —— 与 completion.mjs（name/stopReason/summary）、notice.mjs（provider/model）
  // 已建立的同一条转义纪律相悖。当前宿主 task id 由宿主生成（task-NN），不可利用，
  // 但一旦宿主放开自定义 id / 任务板来自其它写入方即变成提示注入。
  // 逻辑判断一律用原文，只有**展示值**转义（与 completion.mjs:134 的纪律一致）。
  const safeId = escapeSystemReminder(reservedId)
  // 本批仍可领取 = claimableIds（unclaimed 且非 blocked；调用方已扣除本会话占位）
  // 扣掉本路 chosen。逐 id 走 escapeSystemReminder —— 任务 id 来自任务板，跨信任边界（A-16 同款纪律）。
  const remaining = []
  if (Array.isArray(claimableIds)) {
    for (const id of claimableIds) {
      if (typeof id !== 'string' || id === '' || id === reservedId) continue
      remaining.push(escapeSystemReminder(id))
    }
  }
  let text = '[team-preflight] 本路派发已占用共享任务 ' + safeId + '。\n'
    + '请在该子代理的 prompt 第一条写明：用 team_task_update 领取 ' + safeId
    + '（action: "claim"），完成后 complete；spawn 后如需调整归属可用 reassign。\n'
  if (remaining.length > 0) {
    // 与 tools.mjs TASK_CLAIM_DISCIPLINE 逐字一致（两模块不互相 import：闸门层不反向依赖文案层，
    // 改文案时两处必须同步 —— 冒烟脚本逐字比对两份文本）。
    // 【Issue#6 A0 2026-12-05】同步追加执行者分工句（逐字副本，保持本文件既有的「复制」风格：
    // 闸门层不反向 import 文案层；此处只复制不做 import，两处必须同改）。
    text += '本批仍可领取的任务：' + remaining.join('、') + '。\n'
      + '派发 prompt 第一条写明领取 task-XXX（claim），完成后 complete；spawn 后可 reassign 归属。实现类工作归 worker，lead 只留审批/仲裁/合并/单行修复。\n'
  }
  // Issue#1 M1-W3（artifact 五段契约）：领取纪律句之后固定追加一次五段契约（单一文案源
  // ARTIFACT_CONTRACT，import 自 notice.mjs，不造副本；dispatch-gate → notice 同方向、无环）。
  // 这里是无条件追加 —— 领取纪律句藏在 remaining 分支里，清单为空时缺席；五段契约只要
  // 本回执出现（reserve 路径）就应带到 root 眼前，故独立于清单拼接。
  text += ARTIFACT_CONTRACT + '\n'
  // Issue#6 B0+：spawn 回执显示本路实际模型档（与面板行同一份解析 / 同一格式）。
  // 读不到 provider/model → 整行缺席（如实不显示，绝不臆造「继承主代理」）。
  const routeLine = spawnRouteReceiptLine(spawnRoute)
  if (routeLine !== '') text += routeLine + '\n'
  // §26.20（路由偏离审计修 2）：本路实例路由固化 → 模型档行后面紧跟对账提示行。
  // 两行都在讲「本路实际路由从哪来」，放在一起才读得懂：上一行报事实，这一行说
  // 「这个事实不由界面选择决定」。确证（fixed）才出；探测不到 → 整行缺席。
  if (routeFixedInstance === true) text += ROUTE_FIXED_RECEIPT_LINE + '\n'
  text += '若该子代理实际不负责此任务，请自行 team_task_update 调整。'
  return makeRawSnapshotMessage(
    [{ type: 'text', text: '<system-reminder>\n' + text + '\n</system-reminder>' }],
    { form: 'snapshot' },
  )
}

/**
 * 把占位提示附加到一次**放行**的派发结果上（X10 修法一）。纯函数，不抛错要求由调用方兜底。
 *
 * 为什么走 additionalContexts 而不是改写 value / content：宿主 dsh-tools 的
 * normalizeDispatchResult 对非规范结果会**按工具 output 契约重新渲染 content**
 * （pipeline.ts:578-596），改写 content 会被覆盖回去；additionalContexts 则在
 * dispatch() 与 postExecute() 里原样逐条并入（pipeline.ts:314-322 / 512-515），
 * 随结果交给 agent loop 作为 user 消息注入 —— 这是 notice.mjs / todo-gate 软提醒
 * 已在生产验证过的同一条通道。
 *
 * 规则：
 *   - 结果不是对象（字符串 / null / 数组 / 脏值）→ 不附加，原样返回 undefined
 *   - 结果是错误结果（isError === true）→ 不附加：子代理没起来，提示会误导
 *   - 其余：**克隆**后追加（生产结果被宿主 deepFreeze，原地改会抛错）；
 *     结果里已有的 additionalContexts 保留在前，本提示排最后
 *
 * @param {unknown} result - await next() 的返回值
 * @param {string} reservedId - 本次 reserve 占用的任务 id
 * @param {string[]} [claimableIds] - 本批可领取的任务 id（Issue#2 清单，可为空/缺省）
 * @param {object} [spawnRoute] - 本路实际路由 fact（Issue#6 B0+；缺省 → 不出模型档行）
 * @param {boolean} [routeFixedInstance] - 本路工具实例是否路由固化（§26.20；缺省 → 不出对账行）
 * @returns {object | undefined} 附加了提示的新结果；无法附加时 undefined（调用方回退原结果）
 */
function appendReserveNotice(result, reservedId, claimableIds = [], spawnRoute = undefined, routeFixedInstance = false) {
  if (result === null || typeof result !== 'object' || Array.isArray(result)) return undefined
  if (result.isError === true) return undefined
  return {
    ...result,
    additionalContexts: [
      ...(Array.isArray(result.additionalContexts) ? result.additionalContexts : []),
      buildReserveNoticeMessage(reservedId, claimableIds, spawnRoute, routeFixedInstance),
    ],
  }
}

/**
 * 构造「lead 已请求停止」提示的**文本**（设计文档 V-INT-2 的逐字要求）。
 *
 * 为什么是纯文本而不是 snapshot 消息：本提示挂在 **tool result** 上（不是
 * additionalContexts），走的是模型的工具返回通道——子代理在**同一 step 的下一次**
 * 模型请求里就读到，不需要等 step 边界。这是插件层能做到的最近似「掐流」：
 * 不改当前流，但立刻截断「继续开新工作」这条路径。
 *
 * 转义纪律（A-16 同款）：interrupt.agent / interrupt.reason 来自
 * send_interrupt 的参数（模型可写），且 agent 名经 ctx.subagents.resolveName 可回显；
 * 拼进文本前只做**展示层**转义，逻辑判断一律用原文。这里文本不进 <system-reminder>
 * （是 tool result 内容），但仍统一走 escapeSystemReminder —— 同一份纪律不因通道不同而分叉。
 * @param {{agent: string, reason: string}} interrupt
 * @returns {string}
 */
function buildInterruptNoticeText(interrupt) {
  const safeReason = escapeSystemReminder(String(interrupt?.reason ?? ''))
  const lines = [
    '[team-preflight] lead 已请求停止：请立即收尾。'
    + (safeReason === '' ? '' : '理由：' + safeReason),
    '把已完成部分写进报告、结掉共享任务（team_task_update action: complete），不要再开新工作。'
    + '当前这次工具调用的结果照常可用，但不要据此启动下一项任务。',
  ]
  return lines.join('\n')
}

/**
 * 把「立即收尾」提示**前置**注入到一次工具调用的结果上（设计文档 V-INT-2）。
 *
 * ── 为什么是前置而不是追加 ──
 * 设计文档明写「作为工具 result 的前置提示」。语义上也是对的：子代理此刻大概率正在
 * 埋头跑长任务，工具输出动辄几千行，把停止指令追加在末尾等于让它被淹没。
 *
 * ── 为什么不动 value / 不改 isError ──
 * 「不改变工具本身语义」是任务书的硬要求：
 *   · value 是工具的结构化输出契约（宿主按 output.schema 校验过），改它会触发
 *     normalizeDispatchResult 的重渲染路径，把工具真实产出覆盖掉；
 *   · 把结果改成 isError 会让模型误以为工具失败、进而重试——正好与「别再开新工作」相反。
 * 所以只**追加一个 content 文本块**（前置），其余字段原样透传。
 *
 * 无法附加的三种情形一律原样返回（调用方回退）：
 *   ① 结果不是对象 / 是数组 / 是 null —— 不是宿主结果形状；
 *   ② 结果没有 content 数组 —— 没有可前置的渲染面，硬塞会破坏 result 契约；
 *   ③ 构造过程抛错 —— 由调用方 catch 兜底。
 * @param {unknown} result await next() 的返回值
 * @param {{agent: string, reason: string}} interrupt checkInterrupt 的 hit 结果
 * @returns {object | undefined} 注入了提示的新结果；无法附加时 undefined
 */
function appendInterruptNotice(result, interrupt) {
  if (result === null || typeof result !== 'object' || Array.isArray(result)) return undefined
  if (!Array.isArray(result.content)) return undefined
  return {
    ...result,
    content: [
      { type: 'text', text: buildInterruptNoticeText(interrupt) },
      ...result.content,
    ],
  }
}

/**
 * W2-F-11（P2）：硬闸**拦截抛错**时同样要把「立即收尾」提示送到子代理眼前。
 *
 * 旧实现只处理 dispatchGuard 正常返回的结果对象；dispatchGuard 抛 buildBlockError
 * （第 2 路被拦）时异常直接上抛，appendInterruptNotice 不执行 —— 注释承诺的
 * 「无论放行还是抛错，只要拿到结果对象就挂」对抛错路径不成立。
 * 异常没有 content 数组，只能改写 message（原拦截文案原样保留在后面，语义不变）。
 * @param {unknown} error dispatchGuard 抛出的错误
 * @param {{agent: string, reason: string}} interrupt
 * @returns {Error|undefined} 附加了提示的新错误；无法附加时 undefined（调用方重抛原错误）
 */
function appendInterruptNoticeToError(error, interrupt) {
  if (error === null || typeof error !== 'object') return undefined
  if (typeof error.message !== 'string' || error.message === '') return undefined
  const noticed = new Error(buildInterruptNoticeText(interrupt) + '\n\n' + error.message)
  if (typeof error.name === 'string' && error.name !== 'Error') noticed.name = error.name
  return noticed
}

/** 清空全部状态（测试与卸载用）。 */
export function resetDispatchGateState() {
  reserved = new Map()
  lastAgentBySession = new Map()
  pendingRouteFacts.clear()
  registry.resetAll(true)
  warnedKeys = new Set()
  turnSeq = 0
  // callSeq 不归零（run-registry 内部保存）：旧调用的 finally 可能迟到，归零会让新调用复用同号 token。
  reservedTtlMs = DEFAULT_RESERVED_TTL_MS
  staleRunMs = DEFAULT_STALE_RUN_MS
  sanityCap = DEFAULT_SANITY_CAP
  clock = () => Date.now()
}

/**
 * 读取当前状态快照（测试与诊断用）。
 * @returns {{ reserved: string[], turnSeq: number, reservedTtlMs: number, staleRunMs: number, sanityCap: number }}
 */
export function dispatchGateState() {
  return {
    reserved: [...reserved.values()].map((entry) => entry.taskId),
    turnSeq,
    reservedTtlMs,
    staleRunMs,
    sanityCap,
  }
}

/**
 * 安装派发硬闸。
 *
 * @param ctx cordis context
 * @param {{
 *   enabled?: boolean,
 *   reservedTtlMs?: number,
 *   reserveTtlMs?: number,
 *   staleRunMs?: number,
 *   runTtlMs?: number,
 *   sanityCap?: number,
 *   now?: () => number,
 * }} [options]
 *   enabled：false 时整个闸不生效（逃生阀①）。
 *   reservedTtlMs：reserve 存活上限，默认 30 分钟；reserveTtlMs 为等价别名。
 *   staleRunMs：孤儿 start 存活上限，默认 30 分钟；runTtlMs 为等价别名。
 *   sanityCap：本轮在跑数 / reserved 逃生阀阈值，默认 32。
 *   now：可注入时钟（测试用）。
 * @returns {() => void} 卸载函数（调用方负责接线到 ctx.effect / 生命周期）
 */
export function installDispatchGate(ctx, options = {}) {
  const enabled = options?.enabled !== false

  const rawReservedTtl = Number(options?.reservedTtlMs ?? options?.reserveTtlMs)
  reservedTtlMs = Number.isFinite(rawReservedTtl) && rawReservedTtl > 0 ? rawReservedTtl : DEFAULT_RESERVED_TTL_MS
  const rawStale = Number(options?.staleRunMs ?? options?.runTtlMs)
  staleRunMs = Number.isFinite(rawStale) && rawStale > 0 ? rawStale : DEFAULT_STALE_RUN_MS
  sanityCap = Number.isFinite(options?.sanityCap) && options.sanityCap >= 1 ? options.sanityCap : DEFAULT_SANITY_CAP
  clock = typeof options?.now === 'function' ? options.now : () => Date.now()

  const disposers = []
  const listen = (event, listener) => {
    if (typeof ctx?.on !== 'function') return
    const off = ctx.on(event, listener)
    if (typeof off === 'function') disposers.push(off)
  }

  // ── 1. session/event：turn/start 进入新轮并清上一轮记录 + 清理超时 reserve ──
  listen('session/event', (session, event) => {
    if (!enabled) return
    try {
      if (event?.type !== 'turn/start') return
      turnSeq += 1
      const key = sessionKeyOf(session)
      if (key !== undefined) beginNewTurn(key, event)
      sweepReserved()
    } catch { /* 状态跟踪失败不影响主流程 */ }
  })

  // ── 2. 子代理生命周期：本轮在跑数（runKey 对账，重复 end 幂等）──
  listen('subagent/start', (info) => {
    if (!enabled) return
    try { startRun(info) } catch { /* 生命周期统计失败不影响主流程 */ }
  })
  listen('subagent/end', (info) => {
    if (!enabled) return
    try { endRun(info) } catch { /* 同上 */ }
    // t4 F9：子代理结束往往伴随任务被领取/完成，此刻顺手对账一次，让 reserved 及时释放
    //（旧实现只在 tools/execute 判定分支 reconcile，连续被拦时文案会指向已被领取的任务）。
    try { reconcileReservedFromBoard(ctx, parentKeyOf(info)) } catch { /* fail-open */ }
  })

  // ── 2b. V-INT 打断阀门查点：**每次**工具分派前查中断标志（批次 2 / B2-1）──
  //
  // ── 挂点选择论证（为什么是这里，而不是 gate.mjs / todo-gate.mjs / 新 ctx.on）──
  //   ① 必须是 tools/execute 层：这是「下一次工具调用返回前」唯一的既有同步缝。
  //      子代理收尾提示若能进入 tool result，模型在**同一 step 的下一轮**就读到，
  //      不必等 step 边界（send_message 的 inbox 通道要等边界，实测 135 秒）。
  //   ② 必须是**每个工具**都过的监听器，不能只看委派工具：本文件第 3 节那条
  //      tools/execute 监听器对非委派工具直接 return next() 早退（它只管派发协调），
  //      gate.mjs / todo-gate.mjs 同样只认 subagent*。若把查点塞进它们的
  //      isDelegationName 分支之后，子代理被叫停时正在跑的往往是 run_code / 写文件，
  //      永远命中不了 —— 通道等于不存在。
  //   ③ 不新增 ctx.on：本文件已经在订阅 tools/execute（第 3 节）。这里把那条监听器
  //      的**注册**保留、把它的 handler 抽成 dispatchGuard，外层套一个统一出口。
  //      事件订阅数不变（test.mjs [44] 的 effect 计数、functional F1 的监听器契约
  //      全部不受影响），既有硬闸判据一字未动。
  //   ④ 为什么不是 inject.mjs（它也无名过滤）：那是另一个工位的独占文件
  //      （W 批写范围），本工位写范围只到本文件；且路由注入关注「参数改写」，
  //      与「结果注入」是两种职责，混在一起会让 inject 的单出口纪律（next() 只调一次）
  //      多背一条不相干的失败路径。
  //
  // ── 语义边界 ──
  //   · 只**追加**提示，绝不改工具本身语义（不替换 value / content，不把结果改成错误）；
  //   · 前置到 content 之前（设计文档「作为工具 result 的前置提示」）：模型读 tool result
  //     时第一眼就是它，而不是被工具输出淹没；
  //   · 结果不是对象 / 没有 content 数组 → 不注入（原样返回），绝不因查点自身缺陷
  //     影响一次正常工具调用（与 appendReserveNotice 同一条 fail-open 纪律）；
  //   · 查点自身任何异常 → 静默放行（绝不因阀门 bug 卡住工具链）。
  const dispatchGuard = async (exec, next) => {
    if (!enabled) return next()
    if (!isDelegationName(exec?.name)) return next()

    const agent = exec?.agent
    if (agent === null || typeof agent !== 'object') return next()

    let key
    let verdict

    // ── A-08（34-三层测试/仲裁定谳报告 §2.2 判断点 3 / §三-④ / R1-P2-2）──────────
    // 旧写法把 `return next()` 放在下面那个 try 块内：下游**同步**抛错时异常被
    // catch 吞掉，走到 fail-open 出口**二次**调用 next() → cordis 抛
    // "next() called multiple times"，真正的失败原因被替换成框架错误。
    // 异步下游因 rejection 不被同步 catch 捕获而侥幸正确 —— 同一分支两种下游形态
    // 行为分叉，正是硬约束 6（next() 只调一次）唯一的实现瑕疵。
    //
    // 现在：会话标识在独立小 try 里读（fail-open 语义与「session 只读 1 次」契约不变），
    // 拿不到就放行；next() 出现在**任何 try 之外**，因此无论下游是 async 还是同步抛错，
    // 都恰好调用 1 次，且原始错误原样上抛、不被替换。与 gate.mjs 的 callContext.run /
    // sessionEventKeyOf 附近的既有正确写法（next() 永远在 try 之外）对齐（W2-F-19：不再挂行号）。
    try {
      key = sessionKeyOf(agent)
    } catch (error) {
      // 读会话标识本身抛错（hostile getter）→ fail-open，绝不因闸自身 bug 卡住派发。
      try {
        ctx?.logger?.warn?.('[team-preflight] dispatch gate check failed:', error?.message ?? error)
      } catch { /* logger 不可用也不影响放行 */ }
      return next()
    }
    if (key === undefined) {
      warnOnce(ctx, 'no-session-key',
        'dispatch gate: 拿不到 agent.session.id，本次委派放行（本闸对该次派发失效）')
      return next()
    }

    // 【1.3.0-dev 并发判断会话级开关】关态旁路：会话键取得之后、协调判定之前。
    // 关态 = 本会话不启用判断层 = 完全不走插件协调 → 不判「第 2 路起要求可领取
    // 共享任务」、不 reserve 占位（reserved 不变）、不追加放行回执，直接 next()。
    // 位置必须在任何 reserve / 占位 / lastAgentBySession 副作用之前（关态不落任何
    // 协调状态）。读取异常按默认关处理（flowEnabledOf 内部已吞异常，这里再包一层）。
    // next() 放在 try 之外：与上方 A-08 纪律同款，绝不让读取 try 吞掉下游同步抛错。
    let flowOff = false
    try { flowOff = flowEnabledOf(ctx, key) === false } catch { flowOff = true }
    if (flowOff) return next()

    try {
      // t4 F9：记住该会话的 agent，供 subagent/end 触发 reconcile 时读任务板（读取时兜底 undefined）。
      lastAgentBySession.set(key, agent)

      // 本轮在途派发数（含已 emit start 的 run + 已进入 tools/execute 的在途占位）。
      const running = runningCount(key)

      if (running === 0) {
        // b. 单路派发：官方自包含任务，不需要共享任务板 → 放行。
        verdict = { allow: true, single: true }
      } else if (running > sanityCap) {
        // 逃生阀③：一轮内不可能真有这么多并发，判为 end 大面积丢失的残留，降级放行。
        warnOnce(ctx, 'sanity-running:' + key,
          'dispatch gate: 本轮在跑数 ' + running + ' 超过上限 ' + sanityCap
          + '，判为 end 丢失残留，本次降级放行（逃生阀）')
        verdict = { allow: true }
      } else {
        // c. 实时查询任务板；服务不可用 → 放行（不拦）。
        const unclaimed = readUnclaimed(ctx, agent)
        if (unclaimed === null) {
          verdict = { allow: true }
        } else if (reserved.size > sanityCap) {
          // 逃生阀③（reserved 维度）：异常残留，清空**本会话**的占位并放行。
          // W2-F-24（P3）：旧实现 reserved.clear() 是全局清空 —— 会把其它会话的正当
          // 占位一起抹掉（fail-open 到别的会话）。只清本会话前缀的键。
          let cleared = 0
          for (const reservedKey of [...reserved.keys()]) {
            if (reservedKey.startsWith(key + RESERVED_KEY_SEP)) {
              reserved.delete(reservedKey)
              cleared += 1
            }
          }
          warnOnce(ctx, 'sanity-reserved:' + key,
            'dispatch gate: reserved 数 ' + cleared + ' 超过上限 ' + sanityCap
            + '，判为异常残留，清空本会话占位并放行（逃生阀）')
          verdict = { allow: true }
        } else {
          // t3 问题5：区分「可领取（ready !== false）」与「被 blockedBy 挡住（ready===false）」。
          // 官方 TeamTaskView 自带 ready 字段；被挡任务不可 claim（claim 抛 TEAM_TASK_BLOCKED），
          // 本闸不得占用它们，否则子代理 claim 必败且名额滞留到 TTL。
          const allIds = []          // 全部 pending+无主（含被挡住的），用于 reconcile 对账
          const claimableIds = []    // 可领取（ready !== false）
          const blockedIds = []      // 被依赖挡住（ready === false）
          for (const task of unclaimed) {
            const id = typeof task?.id === 'string' ? task.id : ''
            if (id === '') continue
            allIds.push(id)
            if (task.ready === false) blockedIds.push(id)
            else claimableIds.push(id)
          }
          // 任务被 claim / 完成后释放名额（否则只能等 TTL）。对账用「本会话 + 全部 pending 无主 id」。
          reconcileReserved(key, allIds)
          const available = claimableIds.filter((id) => !isReservedFor(key, id))
          // d. 没有可领取任务 → 拦（这是并发协调要求，不是全局前置门槛）。
          if (available.length === 0) {
            verdict = { allow: false, unclaimed: claimableIds, blocked: blockedIds, running }
          } else {
            // e. reserve 最小 id → 放行。
            const chosen = pickSmallestAvailable(available)
            // claimable：本批仍可领取（unclaimed 且非 blocked，已扣除本会话占位）——放行回执清单用（Issue#2）。
            if (chosen === undefined) verdict = { allow: false, unclaimed: claimableIds, blocked: blockedIds, running }
            else verdict = { allow: true, chosen, running, claimable: available }
          }
        }
      }
    } catch (error) {
      // 任何内部异常都 fail-open，绝不因闸自身 bug 让用户永久无法派发。
      try {
        ctx?.logger?.warn?.('[team-preflight] dispatch gate check failed:', error?.message ?? error)
      } catch { /* logger 不可用也不影响放行 */ }
      return next()
    }

    if (verdict.allow !== true) {
      throw buildBlockError({
        unclaimedIds: verdict.unclaimed,
        running: verdict.running,
        reservedIds: reservedTaskIdsFor(key),
        blockedIds: verdict.blocked,
      })
    }

    // ── 4. 放行后：先占位（占任务 + 占在途），再进工具体；失败释放本次 reserve ──
    // 占位必须与判定同一个同步段（中间不能有 await），否则同批两路会先判定后占位。
    if (verdict.chosen !== undefined) {
      reserved.set(reservedKeyFor(key, verdict.chosen), {
        turn: currentTurnOf(key), at: clock(), session: key, taskId: verdict.chosen,
      })
    }
    const call = beginCall(key)
    // ── Issue#6 B0+：放行前解析本路实际模型档（纯函数、零 I/O）──
    //   ① 挂进 pendingRouteFacts（键 = 本次调用 token）→ subagent/start 监听器配对 childId
    //      落 facts（面板行数据源）；
    //   ② 回执行用同一份 fact（只有 reserve 的那一路有回执）。
    // 解析失败 / 读不到 provider/model → 不挂 pending、回执不出模型档行（绝不臆造）。
    let spawnRoute
    try {
      spawnRoute = spawnRouteFactsOf(agent, exec?.arguments, injectedExecutions.has(exec))
    } catch { spawnRoute = undefined }
    if (spawnRoute !== undefined) rememberPendingRoute(call.token, spawnRoute)
    // §26.20（路由偏离审计修 2）：本路工具实例是否路由固化（schema 无 provider/model →
    // 界面选择对它无效）。探测失败一律按「不固化」处理：回执宁可少一行，绝不添一行臆测。
    let routeFixedInstance = false
    try { routeFixedInstance = routeInstanceProbe(ctx, agent, exec?.name) === 'fixed' } catch { routeFixedInstance = false }
    try {
      // gate.mjs（B1-P1-2）同款：把工具体（含它 emit 的 subagent/start）跑在本次调用的
      // 异步上下文里 —— start 监听器据此把「本路实际路由」精确归属到 childId，
      // 兄弟路并发时不会串号（无上下文归属 → 不落账，方向 fail-open）。
      const result = await registry.runInContext(call, () => next())
      // ── X10 修法一：reserve 发生的那一路，放行后在结果上附加占位提示 ──
      //
      // 用户实测（6 路并发审计会话）：任务板有任务可领 → 主 agent 从没被本闸拦过
      // → 拦截文案里的「让子代理领取 task-XXX」指引一次也没露面 → 21 个共享任务
      // 全部 pending 无人领。指引不能只活在拦截文案里，放行通道也要给。
      //
      // 只对「reserve 发生的那一路」追加：单路放行（verdict.single）与服务不可用
      // 放行都没有 chosen，自然不追加。失败 / 错误结果由 appendReserveNotice 判定。
      // Issue#2：追加内容里带上「本批仍可领取的 task id 清单 + 领取纪律句」（verdict.claimable），
      // 让 root 知道后续每路该把哪个 task id 写进 prompt —— 只在回执里提醒，绝不改任务状态。
      // 任何附加失败都不得影响派发本身：try/catch 包住，降级为原结果 + 留痕。
      if (verdict.chosen !== undefined) {
        try {
          const noticed = appendReserveNotice(result, verdict.chosen, verdict.claimable, spawnRoute, routeFixedInstance)
          if (noticed !== undefined) return noticed
        } catch (error) {
          warnOnce(ctx, 'reserve-notice:' + key,
            'dispatch gate: reserve 提示附加失败，本次降级为原结果：' + String(error?.message ?? error))
        }
      }
      return result
    } catch (error) {
      // 派发体抛错 → 释放本次 reserve（不能占着名额不放，逃生阀⑤）。
      if (verdict.chosen !== undefined) reserved.delete(reservedKeyFor(key, verdict.chosen))
      throw error
    } finally {
      // 成功 / 抛错 / 被拒都要释放在途占位，否则一次失败就会把本会话永久锁死。
      // Issue#6 B0+：在途路由表同步清理（start 已配对时条目早已取走；未 emit start 的失败路径在此兜底）。
      pendingRouteFacts.delete(call.token)
      endCall(key, call.token)
    }
  }

  // ── 3. tools/execute 单一订阅点：V-INT 查点包住既有硬闸 ──
  //
  // 这里**复用**本文件原有的那一个 listen('tools/execute')（第 3 节那条注册没被删，
  // 只是它的 handler 抽成了上面的 dispatchGuard）——事件订阅数不变，
  // 因此 test.mjs [44] 的 effect 计数、functional F1 的监听器契约都不受影响。
  //
  // 顺序刻意是「查点 → 硬闸 → 结果上挂提示」：
  //   · 查点在硬闸**之前**：被硬闸拦下的派发也要能看到「lead 已请求停止」
  //     （否则子代理正被叫停时反而先收到一条「去建共享任务」的拦截文案，方向相反）；
  //   · 提示挂在**最终返回的结果**上：无论硬闸放行还是它自己抛错，只要拿到了结果对象就挂。
  listen('tools/execute', async (exec, next) => {
    // 查点失败一律当「没命中」：绝不因阀门自身缺陷卡住任何工具调用（全模块 fail-open 纪律）。
    let interrupt = null
    try { interrupt = checkInterrupt(exec?.agent) } catch { interrupt = null }
    if (interrupt === null || interrupt.kind !== 'hit') return dispatchGuard(exec, next)
    // W2-F-11：硬闸拦截抛错时也要让「lead 已请求停止」可见（见 appendInterruptNoticeToError）。
    // next() 仍然只由 dispatchGuard 调一次 —— 这里只处理它的返回值 / 异常，不重试、不补调。
    let result
    try {
      result = await dispatchGuard(exec, next)
    } catch (error) {
      let wrapped = error
      try {
        const noticed = appendInterruptNoticeToError(error, interrupt)
        if (noticed !== undefined) wrapped = noticed
      } catch (inner) {
        warnOnce(ctx, 'interrupt-notice-error:' + String(exec?.name ?? ''),
          'dispatch gate: 拦截错误的停止提示附加失败，本次降级为原错误：' + String(inner?.message ?? inner))
      }
      throw wrapped
    }
    try {
      const noticed = appendInterruptNotice(result, interrupt)
      if (noticed !== undefined) return noticed
    } catch (error) {
      warnOnce(ctx, 'interrupt-notice:' + String(exec?.name ?? ''),
        'dispatch gate: 中断提示附加失败，本次降级为原结果：' + String(error?.message ?? error))
    }
    return result
  })

  // ── 5. 卸载清理：摘监听器 + 清空所有状态（逃生阀⑥）──
  return () => {
    for (const off of disposers.splice(0)) {
      try { off() } catch { /* 监听器已随 ctx 销毁时忽略 */ }
    }
    reserved = new Map()
    lastAgentBySession = new Map()
    pendingRouteFacts.clear()
    registry.resetAll(true)
    warnedKeys = new Set()
    turnSeq = 0
    // callSeq 不归零。注入的选项随本次 install 失效（避免测试互相污染）。
    reservedTtlMs = DEFAULT_RESERVED_TTL_MS
    staleRunMs = DEFAULT_STALE_RUN_MS
    sanityCap = DEFAULT_SANITY_CAP
    clock = () => Date.now()
  }
}
