/**
 * /dispatch —— 用户主动启动并发流程的会话命令（v1.0.0）。
 *
 * 语义：用户敲 `/dispatch <任务描述>`（别名 /parallel、/team、/cc）即启动
 * plan-first 并发流程——不依赖模型判断是否该调用 suggest_concurrency。
 * 命令本身只做三件事：
 *   ① 用与 suggest_concurrency 同一套评分器（scoreTask + planVerdictOf）给出建议路数；
 *   ② 用 planSeedLineOf 生成「原任务 + 并发建议 + 依据 + 结尾句 + 执行者契约句 +（可选）领取纪律句」种子行；
 *   ③ 通过官方 commands.execute(agent, '/plan …', [], signal) 进入计划模式
 *      （与 suggest_concurrency 的 plan-first 路径完全同一条）。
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
import { planSeedLineOf, readConcurrencyPreference, resolvePreferredDisplay, TASK_CLAIM_DISCIPLINE } from './tools.mjs'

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
        text: '已进入计划模式（建议 ' + recConcurrency + ' 路）：请先与用户确定计划（目标 / 拆分 / 每路写入范围 / 验收），用 exit_plan_mode 提交审核；批准后按计划正文的显式路数执行。'
          + TASK_CLAIM_DISCIPLINE,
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
