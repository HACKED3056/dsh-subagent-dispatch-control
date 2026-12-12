/**
 * /dispatch —— 用户主动启动并发流程的会话命令（v1.0.0）。
 *
 * 语义：用户敲 `/dispatch <任务描述>`（别名 /parallel、/team、/cc）即启动
 * plan-first 并发流程——不依赖模型判断是否该调用 suggest_concurrency。
 * 命令本身只做四件事：
 *   ① 用与 suggest_concurrency 同一套评分器（scoreTask + planVerdictOf）给出建议路数；
 *   ② 用 planSeedLineOf 生成「原任务 + 并发建议 + 依据 + 结尾句 + 执行者契约句 +
 *      计划结构契约句 +（可选）领取纪律句」种子行；
 *   ③ 通过官方 commands.execute(agent, '/plan …', [], signal) 进入计划模式
 *      （与 suggest_concurrency 的 plan-first 路径完全同一条）；
 *   ④ 【Issue#1 M1-W2】成功回执按计划结构契约句的承诺展示计划结构：本会话已批准的计划
 *      含「计划结构：」段时，回执追加阶段-工位-模型档-依赖缩进树（【Issue#7 W5】呈现
 *      形态由四列表改为缩进树，解析不到 → 整段缺席，回执与旧版逐字一致）。
 *
 * 授权纪律：本命令绝不写并发确认、绝不切换模型——授权只发生在用户于
 * exit_plan_mode 批准计划之后（lib/plan-gate.mjs 负责记录与解锁）。
 *
 * 【1.3.0-dev 并发判断会话级开关】/dispatch 增加 off|on 两个**子命令**（大小写不敏感，
 * trim 后逐字匹配；在任务评分之前处理）：
 *   · /dispatch off —— 关闭本会话的并发判断干预层（评分 / 弹卡 / 并发闸 / 计划闸解锁）；
 *     写入 settings 同一会话条目的 dispatchFlow 字段（lib/badge-sync.mjs 的
 *     patchBadgeEntry，与子代理模型菜单同一张表同一字段），写入成功后再撤销本会话既有
 *     并发确认（gate.revokeConcurrencyConfirmation）并摘除既有计划批准
 *     （plan-gate.clearPlanApprovalFor）——关掉判断层后，旧确认/旧批准不能再被用于放行。
 *   · /dispatch on —— 重新开启（只写字段，不动任何授权状态）。
 *   写入失败（{ok:false,reason} / 抛错）→ error 回执如实转报原因，**绝不假装已切换**；
 *   重复执行同款回执（幂等）。关态下带任务描述的 /dispatch 返回 error 引导先 /dispatch on
 *   （判断层关闭 = 不走评分与计划模式），开态行为与旧版逐字一致。
 *
 * 降级纪律（可选服务 ctx.get?.() + try/catch，硬约束第 4 条）：
 *   - commands 服务缺失 → 返回 error 文本（明确告知无法进入计划模式），不抛错；
 *   - commands.execute 抛错 / 返回 undefined（找不到 /plan）→ error 文本；
 *   - 任何异常都折进 { kind: 'error' }，绝不让命令通道崩。
 * 不登记 ctx.effect / 不新增 ctx.on（test.mjs [44] 的 effect 计数契约不变）。
 */

import { scoreTask, planVerdictOf } from './concurrency.mjs'
import {
  planSeedLineOf, readConcurrencyPreference, resolvePreferredDisplay,
  formatPlanWorkflowTree, TASK_CLAIM_DISCIPLINE,
} from './tools.mjs'
// ── Issue#1 M1-W2（/dispatch 成功回执展示计划结构表）────────────────────────────
// 从 plan-gate 读本会话的批准记录（含 W1 解析出的可选 workflow 字段）。
// 只消费 readPlanApproval 的返回（不 import workflow-plan.mjs 解析器本身——
// 解析只发生在 plan-gate 的批准写入分支，本命令只负责渲染）。
import { readPlanApproval, clearPlanApprovalFor } from './plan-gate.mjs'
// ── 【1.3.0-dev 并发判断会话级开关】────────────────────────────────────────────────
// 状态读取层：flowEnabledOf 同步读 settings 会话表 dispatchFlow 字段（单一事实源）。
// 写入层：badge-sync.patchBadgeEntry 与子代理模型菜单写同一张表（不新增第二张表）；
// 撤销层：gate.revokeConcurrencyConfirmation 撤既有并发确认，
//         plan-gate.clearPlanApprovalFor 摘既有计划批准（关态后旧授权不得继续生效）。
import { flowEnabledOf } from './flow-state.mjs'
import { patchBadgeEntry } from './badge-sync.mjs'
import { revokeConcurrencyConfirmation } from './gate.mjs'
// ── Issue#6 B0+（/dispatch 成功回执显示「该批子代理将用的模型档」）──────────────
// 解析链**复用** check_subagent_selection 的同一套（resolveEffectiveRoute + readUiSelection +
// readConfirmedTier + allowedRoutesOf），不在本文件重写档位/界面/继承的判定。
// 格式化与派发回执共用 dispatch-gate.mjs 的同一份实现（跨端只此一份格式语义）。
import { resolveEffectiveRoute } from './route.mjs'
import { readUiSelection, sessionKeyOf } from './services.mjs'
import { readConfirmedTier } from './tier-state.mjs'
import { allowedRoutesOf } from './projection.mjs'
import { formatSpawnRoute, spawnRouteSourceLabel } from './dispatch-gate.mjs'

/** 成功回执里「默认模型档」行的前缀（逐字契约）。 */
export const DISPATCH_DEFAULT_ROUTE_PREFIX = '默认模型档（计划未显式指定时）：'

/** 成功回执里「计划结构」表段的前导行（逐字契约，Issue#1 M1-W2）。 */
export const DISPATCH_PLAN_STRUCTURE_PREFIX = '计划结构（阶段-工位-模型档-依赖）：'

/**
 * 组装「计划结构」段（Issue#1 M1-W2，【Issue#7 W5】呈现形态改为缩进树）：
 * 本会话已批准的计划含「计划结构：」节点表 → 返回前导行 + 缩进树；
 * 解析不到 → ''（整段缺席，回执与旧版逐字一致）。
 *
 * 诚实降级：readPlanApproval 抛错 / 无批准 / workflow 键缺席 / 树渲染为空 → ''，
 * 绝不臆造结构、绝不用推荐路数兜底（fail-closed 同族口径）。
 * 渲染复用 tools.mjs 的 formatPlanWorkflowTree（只此一份实现，表格函数保留导出供既有
 * 测试与其它消费方复用，本回执不再使用表形态）。
 * 只读不消费：readPlanApproval 不焚批准（消费只发生在 suggest_concurrency 放行分支），
 * /dispatch 与放行链路互不抢批准。
 * @param {object} agent 调用方 agent
 * @returns {string} '\n' + 前导行 + '\n' + 缩进树；缺席 → ''
 */
function planStructureSectionOf(agent) {
  try {
    const approval = readPlanApproval(agent)
    if (approval === undefined || approval === null) return ''
    const tree = formatPlanWorkflowTree(approval.workflow)
    if (tree === '') return ''
    return '\n' + DISPATCH_PLAN_STRUCTURE_PREFIX + '\n' + tree
  } catch {
    return ''
  }
}

/**
 * 解析「计划未显式指定模型档时，本批子代理将用的路由」——与 check_subagent_selection
 * 的「本次将使用：…」完全同一条链（同一组输入、同一个 resolveEffectiveRoute）。
 *
 * 诚实降级：任何读取失败 / 路由不完整 → ''（整行不出现），绝不臆造「继承主代理」。
 * @param {object} ctx cordis context
 * @param {object} agent 调用方 agent
 * @returns {Promise<string>} 完整行文本；无法解析 → ''
 */
async function defaultSpawnRouteLineOf(ctx, agent) {
  try {
    const key = sessionKeyOf(agent)
    let uiSelection
    try { uiSelection = readUiSelection(ctx, key) } catch { uiSelection = undefined }
    let tierSelection
    try { tierSelection = readConfirmedTier(key) } catch { tierSelection = undefined }
    let allowedRoutes
    try {
      const needsAllowed = (uiSelection !== undefined && uiSelection !== null)
        || (tierSelection !== undefined && tierSelection !== null)
      allowedRoutes = needsAllowed ? await allowedRoutesOf(ctx, agent) : undefined
    } catch { allowedRoutes = undefined }
    const decision = resolveEffectiveRoute({
      agent,
      args: {},
      uiSelection,
      tierSelection,
      allowedRoutes,
      autoInjected: false,
    })
    const route = decision !== null && typeof decision === 'object' && decision.route !== null
      && typeof decision.route === 'object'
      ? decision.route
      : {}
    const provider = typeof route.provider === 'string' && route.provider !== '' ? route.provider : null
    const model = typeof route.model === 'string' && route.model !== '' ? route.model : null
    const effort = typeof route.reasoningEffort === 'string' && route.reasoningEffort !== '' ? route.reasoningEffort : null
    const routeText = formatSpawnRoute({ provider, model, effort })
    if (routeText === '') return ''
    const source = decision?.source === 'explicit' ? 'explicit'
      : (decision?.source === 'auto-injected' || decision?.source === 'confirmed-tier') ? 'auto-injected'
        : 'inherited'
    return DISPATCH_DEFAULT_ROUTE_PREFIX + routeText + spawnRouteSourceLabel(source)
  } catch {
    return ''
  }
}

/** 注册的命令名（主名 + 3 个别名；同一 handler 实例）。 */
export const DISPATCH_COMMAND_NAMES = Object.freeze(['dispatch', 'parallel', 'team', 'cc'])

/** 命令描述（与任务口径逐字一致；1.3.0-dev 补开关用法）。 */
export const DISPATCH_COMMAND_DESCRIPTION = '并发流程：按任务评分进入计划模式（建议 N 路）；off|on 开关并发判断'

/** 输入提示（命令补全/输入框显示）。 */
export const DISPATCH_COMMAND_HINT = '<任务描述> | off | on'

/** 用法文本（空输入与帮助共用；单一文案源）。 */
export const DISPATCH_USAGE = [
  '用法：/dispatch <任务描述>（别名 /parallel、/team、/cc）',
  '按任务评分进入计划模式（建议 N 路）；计划批准后再并发派发。',
  '用法：/dispatch off|on 关闭 / 开启本会话的并发判断（默认关闭，会话级）。',
].join('\n')

// ── 开关回执文案（单一常量源：handler 不散落拼接，测试可直接引用对账）──────────

/** /dispatch on 成功回执。 */
export const DISPATCH_FLOW_ON_TEXT = '并发判断已开启：多路派发前会按原流程评估与确认（suggest_concurrency / 计划批准）。'

/** /dispatch off 成功回执（人话说明关掉的是什么、什么不受影响、怎么恢复）。 */
export const DISPATCH_FLOW_OFF_TEXT = '并发判断已关闭：插件不再评分、弹卡或拦截并发派发，直接按官方 team 流程派发即可；进度面板与看门狗等只读功能不受影响。/dispatch on 可随时恢复。'

/** 关态下带任务描述的 /dispatch 回执（引导先 /dispatch on，或走官方 team 流程）。 */
export const DISPATCH_FLOW_DISABLED_TEXT = '并发判断已关闭：请先运行 /dispatch on（或用子代理模型菜单开启）后再启动并发流程，或直接按官方 team 流程派发。'

/** 开关写入失败回执前缀（后缀拼写入层如实转报的原因 + 状态未变更声明）。 */
export const DISPATCH_FLOW_FAILURE_PREFIX = '并发判断开关切换失败：'

/** 开关写入失败回执后缀（明确状态未变更，绝不假装已切换）。 */
export const DISPATCH_FLOW_FAILURE_SUFFIX = '（本次状态未变更）'

/** 空输入 usage 末尾「当前状态」行前缀（状态值 + 切换提示见两个常量）。 */
export const DISPATCH_FLOW_STATE_PREFIX = '当前状态：'

/** 空输入 usage 末尾「当前状态」行切换提示。 */
export const DISPATCH_FLOW_STATE_HINT = '（/dispatch off|on 切换）'

/** on/off 子命令字面量（大小写不敏感比较用；写入 settings 的值恒为小写这两个之一）。 */
const FLOW_SWITCH_ON = 'on'
const FLOW_SWITCH_OFF = 'off'


/** 取可用的 commands 服务；getter 抛错 → undefined（可选服务静默降级）。 */
function commandsOf(ctx) {
  try { return ctx?.get?.('commands') } catch { return undefined }
}

/** 安全取 abort signal（官方 CommandInvocation 带 signal；测试可缺省）。 */
function signalOf(invocation) {
  const signal = invocation?.signal
  if (signal !== undefined && signal !== null && typeof signal.addEventListener === 'function') return signal
  return new AbortController().signal
}

/** 异常 → 单行文字（不信任 hostile getter 的字符串化）。 */
function errorTextOf(error) {
  try { return String(error?.message ?? error) } catch { return 'unknown error' }
}

/**
 * 空输入 usage 的尾行：当前开关状态（唯一状态源 = flow-state.flowEnabledOf）。
 * @param {object} ctx cordis context
 * @param {string|undefined} sessionKey 会话标识
 * @returns {string}
 */
function flowStateLineOf(ctx, sessionKey) {
  const enabled = flowEnabledOf(ctx, sessionKey) === true
  return DISPATCH_FLOW_STATE_PREFIX + (enabled ? '开启' : '关闭') + DISPATCH_FLOW_STATE_HINT
}

/**
 * 开关写入失败回执：如实转报写入层原因 + 明示状态未变更（绝不假装已切换）。
 * @param {unknown} reason patchBadgeEntry 的 reason / 异常文本
 * @returns {string}
 */
function flowSwitchFailureTextOf(reason) {
  return DISPATCH_FLOW_FAILURE_PREFIX + String(reason ?? 'unknown error') + DISPATCH_FLOW_FAILURE_SUFFIX
}

/**
 * 处理 /dispatch off|on 子命令（1.3.0-dev）。
 *
 * 顺序纪律：**先写 settings 会话表**（与子代理模型菜单同一张表、同一字段，单一事实源），
 * 写成功后才做关闭侧的授权撤销。写失败 → error 回执如实转报原因，不改动任何授权状态，
 * 也绝不回「已关闭 / 已开启」。
 *
 * 关闭侧撤销（仅 off）：先撤既有并发确认（gate.revokeConcurrencyConfirmation），
 * 再摘本会话既有计划批准（plan-gate.clearPlanApprovalFor）。两者失败静默——settings
 * 字段已写成 off，读取侧已按关态裁决，旧授权残留也不会被判断层消费；这里只是把
 * 内存授权状态同步干净（日后重开 on 时不带旧批准）。
 *
 * 幂等：重复 off 会再次写同一个值并再次撤销，回执同款（无「已切换过」分支）。
 *
 * @param {object} ctx cordis context
 * @param {object} agent 调用方 agent
 * @param {string|undefined} sessionKey 会话标识
 * @param {boolean} enabled true = on；false = off
 * @returns {Promise<{kind: 'success'|'error', text: string}>}
 */
async function switchFlow(ctx, agent, sessionKey, enabled) {
  try {
    if (typeof sessionKey !== 'string' || sessionKey === '') {
      return { kind: 'error', text: flowSwitchFailureTextOf('无法解析当前会话标识') }
    }
    const written = await patchBadgeEntry(ctx, sessionKey, { dispatchFlow: enabled ? 'on' : 'off' })
    if (written === null || written === undefined || written.ok !== true) {
      return { kind: 'error', text: flowSwitchFailureTextOf(written?.reason ?? 'settings 写入未确认成功') }
    }
  } catch (error) {
    return { kind: 'error', text: flowSwitchFailureTextOf(errorTextOf(error)) }
  }
  if (enabled === false) {
    try { revokeConcurrencyConfirmation(agent) } catch { /* 静默：可选授权状态层 */ }
    try { clearPlanApprovalFor(sessionKey) } catch { /* 静默：可选授权状态层 */ }
  }
  return { kind: 'success', text: enabled === true ? DISPATCH_FLOW_ON_TEXT : DISPATCH_FLOW_OFF_TEXT }
}

/**
 * 构造 /dispatch 的 handler（导出供单测）。永远不抛：一切异常折进 error 回执。
 *
 * 流程：rawInput 空 → usage（+ 当前开关状态行）；off|on 子命令 → 写 settings 开关；
 * 否则 flowEnabledOf 关态 → 引导先 /dispatch on；开态 → scoreTask + planVerdictOf +
 * resolvePreferredDisplay → planSeedLineOf → commands.execute(agent, seedLine, [], signal)。
 *
 * @param {object} ctx cordis context（只做可选读取：settings / commands）
 * @returns {(invocation: {agent: object, rawInput?: string, signal?: AbortSignal}) => Promise<{kind: 'success'|'error', text: string}>}
 */
export function createDispatchCommandHandler(ctx) {
  return async function handler(invocation) {
    try {
      const agent = invocation?.agent
      const rawInput = typeof invocation?.rawInput === 'string' ? invocation.rawInput : ''
      const task = rawInput.trim()
      const sessionKey = sessionKeyOf(agent)
      if (task === '') {
        // 1.3.0-dev：既有 usage 末尾追加「当前状态」行（状态读 flowEnabledOf，单一状态源）。
        return { kind: 'error', text: DISPATCH_USAGE + '\n' + flowStateLineOf(ctx, sessionKey) }
      }

      // ── 【1.3.0-dev】off|on 子命令：trim 后整体大小写不敏感比较，先于任务评分处理 ──
      const subcommand = task.toLowerCase()
      if (subcommand === FLOW_SWITCH_ON || subcommand === FLOW_SWITCH_OFF) {
        return switchFlow(ctx, agent, sessionKey, subcommand === FLOW_SWITCH_ON)
      }

      // ── 关态：带任务描述的 /dispatch 不再评分、不进计划模式（引导先开启）──
      if (flowEnabledOf(ctx, sessionKey) === false) {
        return { kind: 'error', text: DISPATCH_FLOW_DISABLED_TEXT }
      }

      // 与 suggest_concurrency 同一套评分 / 显示解析（单一真相源，不复制公式）：
      //   scoreTask → planVerdictOf（最终 mode/路数与计划正文一致）
      //   → resolvePreferredDisplay（偏好叠加后的建议路数 + 简报）
      let scored
      let display
      try {
        scored = scoreTask(task)
        const verdict = planVerdictOf(task, scored)
        let preference
        try { preference = readConcurrencyPreference(agent) } catch { preference = undefined }
        display = resolvePreferredDisplay(verdict, scored.dimensions, task, preference)
      } catch (error) {
        return { kind: 'error', text: '并发流程启动失败：任务评分异常（' + errorTextOf(error) + '）' }
      }
      const recConcurrency = display?.recConcurrency
      // Issue#2：种子行尾部追加领取纪律句（固定尾位，≤2000 码点截断规则不变）。
      const seedLine = planSeedLineOf(task, display, { claimDiscipline: true })
      // Issue#6 B0+：回执展示「计划未显式指定模型档时」本批将用的路由（与实际派发同一解析链）。
      let defaultRouteLine = ''
      try { defaultRouteLine = await defaultSpawnRouteLineOf(ctx, agent) } catch { defaultRouteLine = '' }

      const commands = commandsOf(ctx)
      if (commands === undefined || commands === null || typeof commands.execute !== 'function') {
        return { kind: 'error', text: '无法进入计划模式：commands 服务不可用（宿主未提供命令注册表）；任务未执行。' }
      }
      let execution
      try {
        execution = await commands.execute(agent, seedLine, [], signalOf(invocation))
      } catch (error) {
        return { kind: 'error', text: '无法进入计划模式：执行 /plan 失败（' + errorTextOf(error) + '）；任务未执行。' }
      }
      if (execution === undefined || execution === null) {
        return { kind: 'error', text: '无法进入计划模式：/plan 命令未注册（commands.execute 返回 undefined）；任务未执行。' }
      }
      // 官方 execute 返回 { commandId, result }；result.kind === 'error' 时如实转报，
      // 绝不把「/plan 拒绝执行」说成「已进入计划模式」。
      const inner = execution.result
      if (inner !== undefined && inner !== null && inner.kind === 'error') {
        return { kind: 'error', text: '无法进入计划模式：' + String(inner.text ?? '计划命令返回错误') + '；任务未执行。' }
      }
      return {
        kind: 'success',
        // 【Issue#6 A0 2026-12-05】回执清单同步为五段式：补「每路执行者」，与 planSeedLineOf
        // 的执行者契约句、tools.mjs 的 plan-first 引导文案同口径（三处可见面同一份清单）。
        text: '已进入计划模式（建议 ' + recConcurrency + ' 路）：请先与用户确定计划（目标 / 拆分 / 每路执行者 / 每路写入范围 / 验收），用 exit_plan_mode 提交审核；批准后按计划正文的显式路数执行。'
          + TASK_CLAIM_DISCIPLINE
          // Issue#6 B0+：模型档行（解析不到 → 整行缺席，不必空行）。
          + (defaultRouteLine === '' ? '' : '\n' + defaultRouteLine)
          // Issue#1 M1-W2 / Issue#7 W5：计划结构缩进树段（批准记录无 workflow / 树为空 → 整段缺席）。
          + planStructureSectionOf(agent),
      }
    } catch (error) {
      return { kind: 'error', text: '并发流程启动失败：' + errorTextOf(error) }
    }
  }
}

/**
 * 注册 /dispatch 及其别名。注册方式与 /tier（lib/command.mjs）完全同款：
 *   ① 真实宿主：ctx.inject(['commands'], …) 晚绑定（服务就绪时回调注册）；
 *   ② 老宿主 / 测试替身没有 ctx.inject：ctx.get('commands') 同步兜底。
 *
 * commands 缺失 → 不注册、不抛错（可选服务纪律，绝不影响插件加载）；
 * 单条 register 抛错（同名命令已注册等）→ warn 一次并继续尝试其它别名。
 * 不登记 ctx.effect / 不新增 ctx.on（effect 计数契约不变）。
 *
 * @param {object} ctx cordis context
 * @returns {boolean} 本次是否至少注册成功一条（真实宿主走晚绑定时，返回时刻
 *   回调尚未执行，恒为 false —— 注册状态以宿主为准）
 */
export function installDispatchCommand(ctx) {
  const handler = createDispatchCommandHandler(ctx)
  const definitions = DISPATCH_COMMAND_NAMES.map((name) => ({
    name,
    description: DISPATCH_COMMAND_DESCRIPTION,
    input: { hint: DISPATCH_COMMAND_HINT },
    handler,
  }))
  const registeredNames = new Set()
  let warned = false
  const warnDegraded = (why) => {
    if (warned) return
    warned = true
    try { ctx?.logger?.warn?.('team-preflight: /dispatch command unavailable, degraded: ' + why) } catch {}
  }
  const tryRegister = (commands) => {
    if (commands === undefined || commands === null || typeof commands.register !== 'function') return false
    let any = false
    for (const definition of definitions) {
      if (registeredNames.has(definition.name)) { any = true; continue }
      try {
        commands.register(definition)
        registeredNames.add(definition.name)
        any = true
      } catch (error) {
        // 单条失败不拖垮其它别名：常见的「同名命令已注册」不应让整个插件加载失败。
        warnDegraded('register /' + definition.name + ' failed: ' + String(error?.message ?? error))
      }
    }
    return any
  }
  if (typeof ctx?.inject === 'function') {
    try {
      ctx.inject(['commands'], (injectedCtx) => {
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
    tryRegister(commandsOf(ctx))
  }
  return registeredNames.size > 0
}
