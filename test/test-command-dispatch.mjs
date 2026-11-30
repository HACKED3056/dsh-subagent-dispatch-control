#!/usr/bin/env node
/**
 * /dispatch 会话命令自测（v1.0.0，零依赖，不启动 DSH、不写真实 ~/.dsh）。
 *
 * 覆盖：
 *   §1 注册契约：dispatch 主名 + parallel/team/cc 三个别名，4 条定义共用同一 handler；
 *      description / input.hint 逐字钉死；经真实 lib/index.js apply 接线也能注册。
 *   §2 空输入 → usage（kind:error，含用法与别名）。
 *   §3 正常输入 → commands.execute 恰调一次：args=[]、signal 透传、命令行以 '/plan ' 开头，
 *      种子文本含原任务与「并发建议：N 路」（N 与 scoreTask + planVerdictOf 同源），
 *      成功回执「已进入计划模式（建议 N 路）」。
 *   §4 降级：commands 服务缺失 / execute 抛错 / execute 返回 undefined（/plan 未注册）
 *      → kind:error 且不抛错；安装阶段 commands 缺失不注册、不崩。
 *   §5 授权纪律：执行 /dispatch 后并发闸仍未确认（不写并发确认），且源码无该调用 / 无 ctx.effect。
 *
 * 运行：node test/test-command-dispatch.mjs
 * 输出：=== 结果: N 通过, M 失败 ===；失败时退出码 1。
 */

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// 【变更 2026-11-30 仓库整理】测试脚本已集中到 test/：HERE 取插件根（上一级），相对路径基准不变。
const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
// 测试隔离：DSH_TP_HOME / DSH_SUBROUTE_HOME 都重定向到临时目录（绝不读写真实 ~/.dsh，
// 也保证 readConcurrencyPreference 读不到开发者机器的偏好）。
const TEST_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-dispatch-cmd-'))
process.env.DSH_TP_HOME = TEST_HOME
process.env.DSH_SUBROUTE_HOME = TEST_HOME
process.on('exit', () => {
  try { fs.rmSync(TEST_HOME, { recursive: true, force: true }) } catch { /* 清理失败无害 */ }
})

const dispatch = await import('../lib/dispatch-command.mjs')
const gate = await import('../lib/gate.mjs')
const { scoreTask, planVerdictOf } = await import('../lib/concurrency.mjs')
const { apply } = await import('../lib/index.js')

let pass = 0
let fail = 0
function check(label, actual, expected) {
  try {
    assert.deepEqual(actual, expected)
    pass += 1
    console.log('  ✓ ' + label)
  } catch {
    fail += 1
    console.log('  ✗ ' + label + '\n      期望: ' + JSON.stringify(expected) + '\n      实际: ' + JSON.stringify(actual))
  }
}
function ok(label, value) { check(label, value === true || typeof value === 'function', true) }

/** 可观测的 commands 服务替身：登记表 + execute 调用记录。 */
function makeCommands(options = {}) {
  const registered = []
  const executions = []
  const commands = {
    register(definition) {
      if (typeof options.onRegister === 'function') options.onRegister(definition)
      registered.push(definition)
      return () => {}
    },
    async execute(agent, line, args, signal) {
      executions.push({ agent, line, args, signal })
      if (typeof options.execute === 'function') return options.execute(agent, line, args, signal)
      return { commandId: 'cmd-test-1', result: { kind: 'success', text: 'Plan mode on.' } }
    },
  }
  return { commands, registered, executions }
}

/** 最小 ctx 替身：get 分派 + inject 同步回调（真实宿主晚绑定路径）+ effect/on 捕获。 */
function makeCtx(options = {}) {
  const state = { warns: [], effects: [] }
  const target = {
    get(service) {
      if (service === 'commands') return options.commands
      if (service === 'sessionProjections') {
        return { async register() { return { stateOf: () => null, async dispose() {} } } }
      }
      if (service === 'settings') return { describe: () => [] }
      if (service === 'agentTeams') return { isEnabled: () => false }
      if (service === 'tools') {
        return {
          register() { return () => {} },
          view: () => ({ visible: new Map(), knownNames: new Set() }),
          definitions: () => [],
        }
      }
      if (service === 'llm') return { listProviders: () => [] }
      return undefined
    },
    on() { return () => {} },
    effect(fn) {
      const cleanup = fn()
      state.effects.push(cleanup)
      return () => { if (typeof cleanup === 'function') cleanup() }
    },
    logger: {
      warn(...args) { state.warns.push(args.map(String).join(' ')) },
      debug() {},
    },
    tools: { register() { return () => {} } },
    inject(deps, callback) {
      // 只模拟 commands 依赖就绪（其它 inject 由 apply 的同步 ctx.get 兜底覆盖）。
      if (deps.includes('commands')) callback({ get: (name) => target.get(name) })
      return { dispose() {} }
    },
  }
  return { ctx: target, state }
}

/** 测试 agent：带显式 cwd=TEST_HOME，使并发偏好读取落在临时目录（无偏好）。 */
function makeAgent(id) {
  return {
    cwd: TEST_HOME,
    options: {},
    session: { id, requestHeader: () => undefined },
  }
}

const invoke = (definition, agent, rawInput, signal) => definition.handler({ agent, rawInput, signal })

console.log('§1 注册契约：4 个命令名 / 同一 handler / description+hint / apply 接线')
{
  const commands = makeCommands()
  const installed = dispatch.installDispatchCommand(makeCtx({ commands: commands.commands }).ctx)
  check('§1.1 installDispatchCommand 返回 true（4 条全部注册）', installed, true)
  check('§1.2 恰好注册 4 条命令定义', commands.registered.length, 4)
  check('§1.3 命令名 = dispatch/parallel/team/cc',
    commands.registered.map((definition) => definition.name), ['dispatch', 'parallel', 'team', 'cc'])
  check('§1.4 4 条定义共用同一 handler 实例',
    new Set(commands.registered.map((definition) => definition.handler)).size, 1)
  check('§1.5 description 逐字钉死',
    [...new Set(commands.registered.map((definition) => definition.description))],
    ['并发流程：按任务评分进入计划模式（建议 N 路）'])
  check('§1.6 input.hint 逐字钉死',
    [...new Set(commands.registered.map((definition) => JSON.stringify(definition.input)))], ['{"hint":"<任务描述>"}'])
  ok('§1.7 handler 是 async 函数',
    typeof commands.registered[0].handler === 'function' && commands.registered[0].handler.constructor.name === 'AsyncFunction')

  // 真实装配路径：apply(ctx) → installDispatchCommand → ctx.inject(['commands']) 注册。
  const wired = makeCommands()
  await apply(makeCtx({ commands: wired.commands }).ctx)
  check('§1.8 lib/index.js apply 接线：注册了 4 条 /dispatch 命令',
    wired.registered.filter((definition) => dispatch.DISPATCH_COMMAND_NAMES.includes(definition.name)).map((definition) => definition.name),
    ['dispatch', 'parallel', 'team', 'cc'])
  check('§1.9 apply 路径同样共用同一 handler',
    new Set(wired.registered.filter((definition) => dispatch.DISPATCH_COMMAND_NAMES.includes(definition.name)).map((definition) => definition.handler)).size, 1)
}

console.log('§2 空输入 → usage（kind:error）')
{
  const commands = makeCommands()
  const h = makeCtx({ commands: commands.commands })
  dispatch.installDispatchCommand(h.ctx)
  const definition = commands.registered[0]
  const agent = makeAgent('dispatch-empty')
  const out = await invoke(definition, agent, '')
  check('§2.1 空输入 kind=error', out.kind, 'error')
  ok('§2.2 usage 含 /dispatch 与 <任务描述>', out.text.includes('/dispatch') && out.text.includes('<任务描述>'))
  ok('§2.3 usage 含别名 /parallel、/team、/cc',
    out.text.includes('/parallel') && out.text.includes('/team') && out.text.includes('/cc'))
  const blank = await invoke(definition, agent, '   \n\t ')
  check('§2.4 纯空白同样 usage（不执行命令）', [blank.kind, commands.executions.length], ['error', 0])
}

console.log('§3 正常输入 → /plan 种子（原任务 + 并发建议 N 路）→ 计划模式回执')
{
  const task = '审查 10 个文件的并发方案'
  const scored = scoreTask(task)
  const expectedVerdict = planVerdictOf(task, scored)
  const expectedN = expectedVerdict.concurrency
  const commands = makeCommands()
  const h = makeCtx({ commands: commands.commands })
  dispatch.installDispatchCommand(h.ctx)
  const definition = commands.registered.find((entry) => entry.name === 'dispatch')
  const agent = makeAgent('dispatch-normal')
  const controller = new AbortController()
  const out = await invoke(definition, agent, '  ' + task + '  ', controller.signal)
  check('§3.1 commands.execute 恰调用一次', commands.executions.length, 1)
  const call = commands.executions[0]
  ok('§3.2 命令行以 /plan 开头', call.line.startsWith('/plan '))
  ok('§3.3 种子含原任务（trim 后 oneLine 化）', call.line.includes('原任务：' + task))
  ok('§3.4 种子含并发建议（N 与 planVerdictOf 同源）', call.line.includes('并发建议：' + expectedN + ' 路'))
  ok('§3.5 种子含结尾固定句', call.line.includes('请在计划中明确拆分（每路任务/写入范围）与验收标准。'))
  check('§3.6 execute 的 args = []', call.args, [])
  check('§3.7 execute 的 signal 原样透传', call.signal === controller.signal, true)
  check('§3.8 execute 的 agent 是调用方', call.agent === agent, true)
  check('§3.9 回执 kind=success', out.kind, 'success')
  ok('§3.10 回执「已进入计划模式（建议 N 路）：…」',
    out.text.includes('已进入计划模式（建议 ' + expectedN + ' 路）') && out.text.includes('exit_plan_mode'))
}

console.log('§4 降级：服务缺失 / execute 抛错 / 未找到 /plan（error 不崩）')
{
  // 4a. 安装阶段 commands 缺失：不注册、不抛错、返回 false。
  const missing = makeCtx({ commands: undefined })
  let threw = false
  let installed = true
  try { installed = dispatch.installDispatchCommand(missing.ctx) } catch { threw = true }
  check('§4.1 commands 缺失时安装不抛错且返回 false', [threw, installed], [false, false])

  // 4b. handler 运行时 commands 缺失 → error 文本（不静默）。
  const handler = dispatch.createDispatchCommandHandler(makeCtx({ commands: undefined }).ctx)
  const outMissing = await handler({ agent: makeAgent('dispatch-4b'), rawInput: '审查 10 个文件的并发方案' })
  check('§4.2 运行时 commands 缺失 → kind=error', outMissing.kind, 'error')
  ok('§4.3 error 文本点名 commands 服务不可用', outMissing.text.includes('commands 服务不可用'))

  // 4c. execute 抛错 → error 文本（包装原始错误），不冒泡。
  const throwing = makeCommands({ execute() { throw new Error('command not found: /plan') } })
  const hThrow = makeCtx({ commands: throwing.commands })
  dispatch.installDispatchCommand(hThrow.ctx)
  const outThrow = await invoke(throwing.registered[0], makeAgent('dispatch-4c'), '审查 10 个文件的并发方案')
  check('§4.4 execute 抛错 → kind=error 不冒泡', outThrow.kind, 'error')
  ok('§4.5 error 文本含 /plan 失败与原始原因',
    outThrow.text.includes('执行 /plan 失败') && outThrow.text.includes('command not found: /plan'))

  // 4d. execute 返回 undefined（/plan 未注册）→ error 文本。
  const undefinedCommands = makeCommands({ execute() { return undefined } })
  const hUndef = makeCtx({ commands: undefinedCommands.commands })
  dispatch.installDispatchCommand(hUndef.ctx)
  const outUndef = await invoke(undefinedCommands.registered[0], makeAgent('dispatch-4d'), '审查 10 个文件的并发方案')
  check('§4.6 execute 返回 undefined → kind=error', outUndef.kind, 'error')
  ok('§4.7 error 文本点名 /plan 命令未注册', outUndef.text.includes('/plan 命令未注册'))

  // 4e. execute 返回 { result: { kind:'error' } }（命令自身失败）→ 如实转报。
  const errorResult = makeCommands({ execute() { return { commandId: 'c', result: { kind: 'error', text: 'plan mode unavailable' } } } })
  const hErr = makeCtx({ commands: errorResult.commands })
  dispatch.installDispatchCommand(hErr.ctx)
  const outErr = await invoke(errorResult.registered[0], makeAgent('dispatch-4e'), '审查 10 个文件的并发方案')
  check('§4.8 /plan 返回 error → kind=error', outErr.kind, 'error')
  ok('§4.9 error 文本保留命令原始原因', outErr.text.includes('plan mode unavailable'))
}

console.log('§5 授权纪律：不写并发确认 / 无 ctx.effect')
{
  const agent = makeAgent('dispatch-no-confirm')
  gate.resetConcurrencyConfirmation(agent)
  const commands = makeCommands()
  const h = makeCtx({ commands: commands.commands })
  dispatch.installDispatchCommand(h.ctx)
  const out = await invoke(commands.registered[0], agent, '审查 10 个文件的并发方案')
  check('§5.1 正常执行成功（前置）', out.kind, 'success')
  check('§5.2 执行 /dispatch 后并发闸仍未确认', gate.isConcurrencyConfirmed(agent), false)
  check('§5.3 未产生并发授权上限（undefined = 无授权）', gate.confirmedConcurrencyLimit(agent), undefined)

  const source = fs.readFileSync(path.join(HERE, 'lib/dispatch-command.mjs'), 'utf8')
  const code = source.split('\n').filter((line) => {
    const trimmed = line.trim()
    return !trimmed.startsWith('*') && !trimmed.startsWith('//') && !trimmed.startsWith('/*')
  }).join('\n')
  check('§5.4 源码无 markConcurrencyConfirmed 调用', code.includes('markConcurrencyConfirmed'), false)
  check('§5.5 源码无 ctx.effect 登记', code.includes('ctx.effect'), false)
  check('§5.6 源码无 ctx.on 监听器登记', /ctx\.on\s*\(/.test(code), false)
}

console.log('\n=== 结果: ' + pass + ' 通过, ' + fail + ' 失败 ===')
process.exitCode = fail === 0 ? 0 : 1
