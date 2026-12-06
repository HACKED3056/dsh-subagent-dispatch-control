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
import { readPlanApproval } from './plan-gate.mjs'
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

/** 命令描述（与任务口径逐字一致）。 */
export const DISPATCH_COMMAND_DESCRIPTION = '并发流程：按任务评分进入计划模式（建议 N 路）'

/** 输入提示（命令补全/输入框显示）。 */
export const DISPATCH_COMMAND_HINT = '<任务描述>'

/** 用法文本（空输入与帮助共用；单一文案源）。 */
export const DISPATCH_USAGE = [
  '用法：/dispatch <任务描述>（别名 /parallel、/team、/cc）',
  '按任务评分进入计划模式（建议 N 路）；计划批准后再并发派发。',
].join('\n')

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
 * 构造 /dispatch 的 handler（导出供单测）。永远不抛：一切异常折进 error 回执。
 *
 * 流程：rawInput 空 → usage；否则 scoreTask + planVerdictOf + resolvePreferredDisplay
 * → planSeedLineOf → commands.execute(agent, seedLine, [], signal)。
 *
 * @param {object} ctx cordis context（只做可选读取：commands）
 * @returns {(invocation: {agent: object, rawInput?: string, signal?: AbortSignal}) => Promise<{kind: 'success'|'error', text: string}>}
 */
export function createDispatchCommandHandler(ctx) {
  return async function handler(invocation) {
    try {
      const agent = invocation?.agent
      const rawInput = typeof invocation?.rawInput === 'string' ? invocation.rawInput : ''
      const task = rawInput.trim()
      if (task === '') return { kind: 'error', text: DISPATCH_USAGE }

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
