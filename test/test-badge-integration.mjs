#!/usr/bin/env node
/**
 * 【63-合并 M3 迁移】徽标区 Host 半边集成测试（原 01-route-badge/test-integration.mjs）。
 *
 * A2 审计交付：Host 半边集成测试。合并包形态：Host 半边在 lib/badge-policy.mjs
 * （原 01 index.js 整体迁入），单包入口在 lib/index.js（name = subagent-route-badge）。
 * 用最小 mock ctx 复刻 Cordis 语义：
 *   - ctx.inject(names, callback) 只在服务可用时调用 callback，并收集其返回的 disposer
 *   - ctx.logger.warn / debug 记录日志（可注入抛错行为）
 *
 * 覆盖（对应 28-三层审计/A2-index审计.md 的结论）：
 *   1. 模块导出结构 / inject 声明
 *   2. Config 契约（Cordis ~standard + dsh-settings volatileForm 所需形状）
 *   3. apply() 注册行为（只做 sessionProjections 可选注入 + 注册投影）
 *   4. 投影 apply 语义（白名单正常 / 空 / 脏数据）
 *   5. dispose 配对（正常释放 / 释放先于注册完成 / 无 dispose / dispose 抛错）
 *   6. 服务缺失降级（无 sessionProjections 时 apply 不崩、不注册）
 *   7. package.json / cordis.patch.yml 与代码的一致性
 *   8. 不修改主模型 / Host 不读官方白名单
 *
 * 运行：node test/test-badge-integration.mjs（包根目录）
 * 退出码 0 = 全部通过。
 */
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
// 【变更 2026-11-30 仓库整理】测试脚本已集中到 test/：PLUGIN_DIR 取插件根（上一级）。
const PLUGIN_DIR = path.resolve(HERE, '..')
// 【变更 2026-11-29 63-合并 M3】合并包的 Host 半边在 lib/ 下：
//   lib/badge-policy.mjs —— 原 01 index.js 整体迁入（Config / installBadgePolicy / assertWireShape）
//   lib/index.js         —— 单包入口（name = subagent-route-badge；apply 内调用 installBadgePolicy）
const HOST_HALF_PATH = path.join(PLUGIN_DIR, 'lib', 'badge-policy.mjs')
const HOST_ENTRY_PATH = path.join(PLUGIN_DIR, 'lib', 'index.js')

let pass = 0
let fail = 0
const failed = []

function ok(name, fn) {
  try {
    fn()
    pass += 1
    console.log('  \u2713 ' + name)
  } catch (error) {
    fail += 1
    failed.push(name)
    console.log('  \u2717 ' + name)
    console.log('      ' + String(error && error.message ? error.message : error).split('\n')[0])
  }
}

async function okAsync(name, fn) {
  try {
    await fn()
    pass += 1
    console.log('  \u2713 ' + name)
  } catch (error) {
    fail += 1
    failed.push(name)
    console.log('  \u2717 ' + name)
    console.log('      ' + String(error && error.message ? error.message : error).split('\n')[0])
  }
}

function section(title) {
  console.log('\n=== ' + title + ' ===')
}

function tick(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms === undefined ? 20 : ms) })
}

// ─────────────────────────── mock ctx ───────────────────────────

function makeHandle(behavior) {
  const handle = {
    disposeCount: 0,
    stateOf: function () { return null },
  }
  if (behavior === 'no-dispose') return { stateOf: function () { return null } }
  handle.dispose = function () {
    handle.disposeCount += 1
    if (behavior === 'dispose-throws') throw new Error('dispose boom')
    if (behavior === 'dispose-rejects') return Promise.reject(new Error('dispose reject boom'))
    return Promise.resolve()
  }
  return handle
}

function makeProjectionService(behavior) {
  const calls = []
  const handles = []
  const service = {
    register: function (definition) {
      calls.push(definition)
      if (behavior === 'register-throws') throw new Error('register boom')
      const handle = makeHandle(behavior)
      handles.push(handle)
      if (behavior === 'deferred') {
        service._release = function () { return handle }
        return new Promise(function (resolve) { service._resolve = function () { resolve(handle) } })
      }
      return handle
    },
  }
  return { service: service, calls: calls, handles: handles }
}

function makeCtx(options) {
  const opts = options || {}
  const record = { injects: [], effects: [], warnings: [], debugs: [], disposers: [] }
  const logger = opts.logger || {
    warn: function () { record.warnings.push(Array.prototype.slice.call(arguments)) },
    debug: function () { record.debugs.push(Array.prototype.slice.call(arguments)) },
  }
  const ctx = {
    logger: logger,
    inject: function (names, callback) {
      record.injects.push({ names: names, callback: callback })
      if (opts.provideService !== true) return { name: 'pending-fiber' }
      // 真实 Cordis 的子 context 原型链继承 ctx.logger；mock 必须同样透传，
      // 否则 projection apply 内的 reject() 日志会被 ?. 静默吞掉。
      const scope = { sessionProjections: opts.projectionService, logger: logger }
      const disposer = callback(scope)
      record.disposers.push(disposer)
      return { name: 'child-fiber' }
    },
    effect: function (fn) {
      const disposer = fn()
      record.effects.push(disposer)
      return disposer
    },
  }
  return { ctx: ctx, record: record }
}

function warningsText(record) {
  return record.warnings.map(function (args) { return args.map(String).join(' ') }).join(' | ')
}

// ─────────────────────────── load module ───────────────────────────

section('0. 加载 lib/badge-policy.mjs（Host 半边）+ lib/index.js（单包入口）')

let mod
let loadError
try {
  mod = await import(pathToFileURL(HOST_HALF_PATH).href)
} catch (error) {
  loadError = error
}

// 单包入口只用于核对 name / 导出面 / patch 一致性（不 await 其 apply：那会装配 02 的全部服务）。
let entryMod = {}
let entryLoadError
try {
  entryMod = await import(pathToFileURL(HOST_ENTRY_PATH).href)
} catch (error) {
  entryLoadError = error
}

await okAsync('lib/badge-policy.mjs 可作为 ESM 加载（vendor schemastery 静态 import 成功）', async function () {
  assert.equal(loadError, undefined, '加载失败：' + String(loadError && loadError.message ? loadError.message : loadError))
  assert.ok(mod !== undefined)
})

if (loadError !== undefined) {
  console.log('\n致命：模块无法加载，后续用例无法执行。')
  process.exit(1)
}

// ─────────────────────────── 1. 导出结构 ───────────────────────────

section('1. 模块导出结构 / inject 声明')

ok('name 导出 === subagent-route-badge（取单包入口 lib/index.js）【变更 M3：01 的 name 不迁移到 badge-policy，改由合并包入口统一】', function () {
  assert.equal(entryLoadError, undefined, 'lib/index.js 加载失败：' + String(entryLoadError && entryLoadError.message ? entryLoadError.message : entryLoadError))
  assert.equal(entryMod.name, 'subagent-route-badge')
})

ok('inject 是数组且为空（硬依赖声明为空，可选注入在 apply 内）', function () {
  assert.ok(Array.isArray(mod.inject), 'inject 必须是数组')
  assert.deepEqual(mod.inject, [])
})

ok('Host 半边的装配函数是 installBadgePolicy（原 apply 改名）【变更 M3】', function () {
  assert.equal(typeof mod.installBadgePolicy, 'function')
})

ok('Config 是函数（schemastery Schema 可调用）', function () {
  assert.equal(typeof mod.Config, 'function')
})

ok('导出集合：Host 半边 = Config / inject / installBadgePolicy；单包入口 = Config / apply / inject / name / resolveEffectiveRoute【变更 M3】', function () {
  assert.deepEqual(Object.keys(mod).sort(), ['Config', 'inject', 'installBadgePolicy'])
  assert.deepEqual(Object.keys(entryMod).sort(), ['Config', 'apply', 'inject', 'name', 'resolveEffectiveRoute'])
})

// ─────────────────────────── 2. Config 契约 ───────────────────────────

section('2. Config 契约（Cordis ~standard + dsh-settings）')

ok('Config[~standard].validate 存在且是函数（cordis resolveConfig 硬性要求）', function () {
  assert.ok(mod.Config['~standard'] !== undefined, '缺少 ~standard 会让插件激活抛 reading validate')
  assert.equal(typeof mod.Config['~standard'].validate, 'function')
})

ok('validate({}) 无 issues，四个字段默认空串（三键 + X13 sessions）', function () {
  const result = mod.Config['~standard'].validate({})
  assert.equal(result.issues, undefined)
  assert.equal(result.value.provider.get(), '')
  assert.equal(result.value.model.get(), '')
  assert.equal(result.value.effort.get(), '')
  assert.equal(result.value.sessions.get(), '')
})

ok('validate(完整值) 四个 volatile 取值器返回原值', function () {
  const sessionsText = JSON.stringify({ 'session-1': { provider: 'magpie', model: 'auto/x', effort: 'high' } })
  const result = mod.Config['~standard'].validate({
    provider: 'magpie', model: 'auto/x', effort: 'high', sessions: sessionsText,
  })
  assert.equal(result.issues, undefined)
  assert.equal(result.value.provider.get(), 'magpie')
  assert.equal(result.value.model.get(), 'auto/x')
  assert.equal(result.value.effort.get(), 'high')
  assert.equal(result.value.sessions.get(), sessionsText)
})

ok('X13：sessions 是 string 键，JSON 会话表可原样往返（dsh-settings 按字符串存取）', function () {
  const table = { 'session-9': { provider: 'p', model: 'm', effort: '' } }
  const text = JSON.stringify(table)
  const result = mod.Config['~standard'].validate({ sessions: text })
  assert.equal(result.issues, undefined)
  assert.equal(result.value.sessions.get(), text)
  assert.deepEqual(JSON.parse(result.value.sessions.get()), table)
  // 非字符串 sessions → issues（真实 schemastery 拒绝写入，脏值防线在
  // 客户端写入方与 02 读取方，两端都按缺失处理、不崩）
  assert.ok(Array.isArray(mod.Config['~standard'].validate({ sessions: 42 }).issues)
    && mod.Config['~standard'].validate({ sessions: 42 }).issues.length > 0)
})

ok('validate 非对象输入返回 issues（不抛异常，Cordis 会转成 ValidationError）', function () {
  const result = mod.Config['~standard'].validate('x')
  assert.ok(Array.isArray(result.issues) && result.issues.length > 0)
})

ok('validate provider 非字符串返回 issues', function () {
  const result = mod.Config['~standard'].validate({ provider: 123 })
  assert.ok(Array.isArray(result.issues) && result.issues.length > 0)
  assert.equal(result.value, undefined)
})

ok('toJSON() 产出 {uid, refs}（schemastery 3.19 形状，3.18 的普通 JSON 会让宿主报错）', function () {
  const json = mod.Config.toJSON()
  assert.ok(json !== null && typeof json === 'object')
  assert.ok('uid' in json, '缺少 uid')
  assert.ok('refs' in json, '缺少 refs')
  assert.equal(typeof json.uid, 'number')
})

ok('toJSON().refs[uid] 是 object 且 dict 指向四个 string 字段（X13 含 sessions）', function () {
  const json = mod.Config.toJSON()
  const root = json.refs[json.uid]
  assert.ok(root !== undefined, 'refs 缺少根节点')
  assert.equal(root.type, 'object')
  assert.deepEqual(Object.keys(root.dict).sort(), ['effort', 'model', 'provider', 'sessions'])
  for (const key of ['provider', 'model', 'effort', 'sessions']) {
    const node = json.refs[root.dict[key]]
    assert.equal(node.type, 'string', key + ' 不是 string')
    assert.equal(node.meta.volatile, true, key + ' 不是 volatile')
  }
})

ok('连续两次 toJSON() 都成功（describe() 每次都会调用）', function () {
  const a = mod.Config.toJSON()
  const b = mod.Config.toJSON()
  assert.ok('uid' in a && 'uid' in b)
})

ok('Config.meta 是对象（dsh-settings 读 schema.meta；缺失会静默降级）', function () {
  assert.ok(mod.Config.meta !== null && typeof mod.Config.meta === 'object')
})

ok('四个字段 meta.volatile === true 且 default === 空串（X13 含 sessions）', function () {
  const dict = mod.Config.dict || {}
  for (const key of ['provider', 'model', 'effort', 'sessions']) {
    assert.ok(dict[key] !== undefined, '缺少字段 ' + key)
    assert.equal(dict[key].meta.volatile, true)
    assert.equal(dict[key].meta.default, '')
  }
})

ok('volatile 取值器带 Symbol.for(cosmokit.volatile.write) 协议（跨副本可识别）', function () {
  const value = mod.Config['~standard'].validate({}).value
  const WRITE = Symbol.for('cosmokit.volatile.write')
  for (const key of ['provider', 'model', 'effort', 'sessions']) {
    assert.equal(typeof value[key].get, 'function')
    assert.ok(WRITE in value[key], key + ' 缺少 volatile 写协议')
  }
})

ok('volatile 取值器对象是冻结的', function () {
  const value = mod.Config['~standard'].validate({}).value
  assert.equal(Object.isFrozen(value.provider), true)
})

ok('vendor schemastery 版本 === 3.19.0（与内嵌常量一致）', function () {
  const vendorPkg = JSON.parse(readFileSync(path.join(PLUGIN_DIR, 'vendor/node_modules/@deepseek-ai/schemastery/package.json'), 'utf8'))
  assert.equal(vendorPkg.version, '3.19.0')
})

ok('vendor 自带 cosmokit 与 @standard-schema/spec（静态 import 可解析）', function () {
  assert.ok(existsSync(path.join(PLUGIN_DIR, 'vendor/node_modules/@deepseek-ai/cosmokit/package.json')))
  assert.ok(existsSync(path.join(PLUGIN_DIR, 'vendor/node_modules/@standard-schema/spec/package.json')))
})

// ─────────────────────────── 3. apply() 注册行为 ───────────────────────────

section('3. apply() 注册行为（有 sessionProjections）')

const caseA = makeProjectionService('normal')
const ctxA = makeCtx({ provideService: true, projectionService: caseA.service })
let applyAError
try {
  await mod.installBadgePolicy(ctxA.ctx)
  await tick()
} catch (error) {
  applyAError = error
}

ok('apply() resolve，不抛异常', function () {
  assert.equal(applyAError, undefined, String(applyAError && applyAError.message))
})

ok('ctx.inject 只调用一次，依赖为 [sessionProjections]', function () {
  assert.equal(ctxA.record.injects.length, 1)
  assert.deepEqual(ctxA.record.injects[0].names, ['sessionProjections'])
})

ok('未使用 ctx.effect（没有其它需要配对的持久资源）', function () {
  assert.equal(ctxA.record.effects.length, 0)
})

ok('sessionProjections.register 只调用一次', function () {
  assert.equal(caseA.calls.length, 1)
})

const definition = caseA.calls[0]

ok('投影 definition.key === subagentRouteBadgePolicy（独立 key，不与官方共享）', function () {
  assert.equal(definition.key, 'subagentRouteBadgePolicy')
})

ok('投影 stateVersion === 1（安全整数）', function () {
  assert.equal(definition.stateVersion, 1)
  assert.ok(Number.isSafeInteger(definition.stateVersion))
})

ok('投影 stateSchema.parse 是函数', function () {
  assert.equal(typeof definition.stateSchema.parse, 'function')
})

ok('投影 init() 返回 null', function () {
  assert.equal(definition.init(), null)
})

ok('投影 apply 是函数', function () {
  assert.equal(typeof definition.apply, 'function')
})

ok('wire 三字段齐备：viewSchema.parse / view / summary===false', function () {
  assert.ok(definition.wire !== undefined, 'wire 缺失')
  assert.equal(typeof definition.wire.viewSchema.parse, 'function')
  assert.equal(typeof definition.wire.view, 'function')
  assert.equal(definition.wire.summary, false)
})

ok('debug 日志包含 host half ready', function () {
  assert.match(warningsText({ warnings: ctxA.record.debugs }), /host half ready/)
})

// ─────────────────────────── 4. 投影 apply 语义 ───────────────────────────

section('4. 投影 apply 语义（白名单：正常 / 空 / 脏数据）')

function policyEvent(allowedModels) {
  return { type: 'subagent/model-selection-policy', seq: 7, data: { allowedModels: allowedModels } }
}

function callApply(state, event) {
  return definition.apply(state, event)
}

ok('正常两路由 → 返回 [{provider,model}]', function () {
  const routes = callApply(null, policyEvent([{ provider: 'magpie', model: 'auto/a' }, { provider: 'magpie', model: 'auto/b' }]))
  assert.deepEqual(routes, [{ provider: 'magpie', model: 'auto/a' }, { provider: 'magpie', model: 'auto/b' }])
})

ok('路由的额外字段被剥掉（只留 provider/model）', function () {
  const routes = callApply(null, policyEvent([{ provider: 'p', model: 'm', extra: 1, nested: { a: 1 } }]))
  assert.deepEqual(routes, [{ provider: 'p', model: 'm' }])
  assert.deepEqual(Object.keys(routes[0]).sort(), ['model', 'provider'])
})

ok('allowedModels 为空数组 → 状态不变（null）且 warn', function () {
  const before = ctxA.record.warnings.length
  const routes = callApply(null, policyEvent([]))
  assert.equal(routes, null)
  assert.equal(ctxA.record.warnings.length, before + 1)
  assert.match(warningsText(ctxA.record), /allowedModels is empty/)
})

ok('allowedModels 非数组 → 状态不变且 warn', function () {
  const before = ctxA.record.warnings.length
  assert.equal(callApply(null, policyEvent('nope')), null)
  assert.equal(ctxA.record.warnings.length, before + 1)
  assert.match(warningsText(ctxA.record), /not an array/)
})

ok('route 缺 model → 状态不变且 warn', function () {
  const before = ctxA.record.warnings.length
  assert.equal(callApply(null, policyEvent([{ provider: 'p' }])), null)
  assert.equal(ctxA.record.warnings.length, before + 1)
})

ok('provider 空串 → 状态不变且 warn', function () {
  assert.equal(callApply(null, policyEvent([{ provider: '', model: 'm' }])), null)
})

ok('重复 route → 状态不变且 warn', function () {
  const before = ctxA.record.warnings.length
  assert.equal(callApply(null, policyEvent([{ provider: 'p', model: 'm' }, { provider: 'p', model: 'm' }])), null)
  assert.equal(ctxA.record.warnings.length, before + 1)
  assert.match(warningsText(ctxA.record), /duplicate route/)
})

ok('非政策事件 → 原状态且不 warn', function () {
  const before = ctxA.record.warnings.length
  const state = [{ provider: 'p', model: 'm' }]
  assert.equal(callApply(null, { type: 'session/title', seq: 1, data: {} }), null)
  assert.equal(callApply(state, { type: 'session/title', seq: 2, data: {} }), state)
  assert.equal(ctxA.record.warnings.length, before)
})

ok('已有状态时 first-wins：后续政策事件不覆盖', function () {
  const state = [{ provider: 'a', model: 'b' }]
  const result = callApply(state, policyEvent([{ provider: 'c', model: 'd' }]))
  assert.equal(result, state)
})

ok('event.data 缺失 → 状态不变且 warn（不抛）', function () {
  const before = ctxA.record.warnings.length
  assert.equal(callApply(null, { type: 'subagent/model-selection-policy', seq: 9 }), null)
  assert.equal(ctxA.record.warnings.length, before + 1)
})

ok('stateSchema.parse(null) === null（init 值合法）', function () {
  assert.equal(definition.stateSchema.parse(null), null)
})

ok('stateSchema.parse 合法数组深相等', function () {
  assert.deepEqual(definition.stateSchema.parse([{ provider: 'p', model: 'm' }]), [{ provider: 'p', model: 'm' }])
})

ok('stateSchema.parse(字符串) 抛 TypeError（restore 会显式失败）', function () {
  assert.throws(function () { definition.stateSchema.parse('x') }, /array or null/)
})

ok('stateSchema.parse([]) 返回 []（比官方 min(1) 宽松，记录为已知差异）', function () {
  assert.deepEqual(definition.stateSchema.parse([]), [])
})

ok('wire.view 是恒等函数（返回同一个 state 引用）', function () {
  const state = [{ provider: 'p', model: 'm' }]
  assert.equal(definition.wire.view(state), state)
})

ok('wire.viewSchema.parse(view(state)) 产出独立副本（客户端拿不到宿主引用）', function () {
  const state = [{ provider: 'p', model: 'm' }]
  const view = definition.wire.viewSchema.parse(definition.wire.view(state))
  assert.deepEqual(view, state)
  assert.notEqual(view, state)
  assert.notEqual(view[0], state[0])
})

// ─────────────────────────── 5. dispose 配对 ───────────────────────────

section('5. dispose 配对')

await okAsync('正常 dispose → handle.dispose 恰好调用 1 次', async function () {
  const c = makeProjectionService('normal')
  const x = makeCtx({ provideService: true, projectionService: c.service })
  await mod.installBadgePolicy(x.ctx)
  await tick()
  assert.equal(c.handles.length, 1)
  assert.equal(c.handles[0].disposeCount, 0)
  x.record.disposers[0]()
  assert.equal(c.handles[0].disposeCount, 1)
})

await okAsync('重复 dispose 幂等（不重复释放）', async function () {
  const c = makeProjectionService('normal')
  const x = makeCtx({ provideService: true, projectionService: c.service })
  await mod.installBadgePolicy(x.ctx)
  await tick()
  x.record.disposers[0]()
  x.record.disposers[0]()
  assert.equal(c.handles[0].disposeCount, 1)
})

await okAsync('注册尚未完成时 dispose → 注册完成后仍恰好释放 1 次（无泄漏）', async function () {
  const c = makeProjectionService('deferred')
  const x = makeCtx({ provideService: true, projectionService: c.service })
  await mod.installBadgePolicy(x.ctx)
  assert.equal(x.record.disposers.length, 1)
  x.record.disposers[0]()
  assert.equal(c.handles.length, 1)
  assert.equal(c.handles[0].disposeCount, 0)
  c.service._resolve()
  await tick()
  assert.equal(c.handles[0].disposeCount, 1)
})

await okAsync('register 抛错 → apply 不抛，warn 记录失败（降级为无投影）', async function () {
  const c = makeProjectionService('register-throws')
  const x = makeCtx({ provideService: true, projectionService: c.service })
  let error
  try { await mod.installBadgePolicy(x.ctx); await tick() } catch (e) { error = e }
  assert.equal(error, undefined)
  assert.match(warningsText(x.record), /session policy projection failed/)
})

await okAsync('handle 没有 dispose() → warn 提示可能泄漏（不静默）', async function () {
  const c = makeProjectionService('no-dispose')
  const x = makeCtx({ provideService: true, projectionService: c.service })
  await mod.installBadgePolicy(x.ctx)
  await tick()
  x.record.disposers[0]()
  assert.match(warningsText(x.record), /possible leak/)
})

await okAsync('handle.dispose 同步抛错 → warn，不逃逸', async function () {
  const c = makeProjectionService('dispose-throws')
  const x = makeCtx({ provideService: true, projectionService: c.service })
  await mod.installBadgePolicy(x.ctx)
  await tick()
  x.record.disposers[0]()
  assert.match(warningsText(x.record), /dispose failed/)
})

await okAsync('handle.dispose 返回 rejected promise → warn，无 unhandledRejection', async function () {
  const c = makeProjectionService('dispose-rejects')
  const x = makeCtx({ provideService: true, projectionService: c.service })
  await mod.installBadgePolicy(x.ctx)
  await tick()
  x.record.disposers[0]()
  await tick()
  assert.match(warningsText(x.record), /dispose rejected/)
})

await okAsync('logger.debug 抛错 → apply 仍 resolve（catch 内 warn 正常）', async function () {
  const c = makeProjectionService('normal')
  const warnings = []
  const logger = {
    debug: function () { throw new Error('debug boom') },
    warn: function () { warnings.push(Array.prototype.slice.call(arguments).join(' ')) },
  }
  const x = makeCtx({ provideService: true, projectionService: c.service, logger: logger })
  let error
  try { await mod.installBadgePolicy(x.ctx); await tick() } catch (e) { error = e }
  assert.equal(error, undefined)
  assert.match(warnings.join(' | '), /session policy projection failed/)
})

// ─────────────────────────── 6. 服务缺失降级 ───────────────────────────

section('6. 服务缺失降级（无 sessionProjections）')

await okAsync('无 sessionProjections → apply 仍 resolve，不注册投影', async function () {
  const x = makeCtx({ provideService: false })
  let error
  try { await mod.installBadgePolicy(x.ctx) } catch (e) { error = e }
  assert.equal(error, undefined)
  assert.equal(x.record.injects.length, 1)
  assert.equal(x.record.disposers.length, 0)
})

await okAsync('无服务时仍打印 host half ready（settings 桥接不受影响）', async function () {
  const x = makeCtx({ provideService: false })
  await mod.installBadgePolicy(x.ctx)
  assert.match(warningsText({ warnings: x.record.debugs }), /host half ready/)
})

ok('Host 半边不访问 ctx.settings（settings 服务缺失不影响本插件激活）', function () {
  const src = readFileSync(HOST_HALF_PATH, 'utf8')
  assert.equal(/\bctx\.settings\b/.test(src), false)
})

// ─────────────────────────── 7. package.json / patch 一致性 ───────────────────────────

section('7. package.json / cordis.patch.yml 与代码一致性')

const pkg = JSON.parse(readFileSync(path.join(PLUGIN_DIR, 'package.json'), 'utf8'))
// 【变更 2026-11-29 63-合并 M3】原 01 index.js → 合并包 lib/badge-policy.mjs（Host 半边）
const indexSrc = readFileSync(HOST_HALF_PATH, 'utf8')
const clientSrc = readFileSync(path.join(PLUGIN_DIR, 'client.js'), 'utf8')
const patchSrc = readFileSync(path.join(PLUGIN_DIR, 'cordis.patch.yml'), 'utf8')

function expandGlob(pattern) {
  const parts = pattern.split('/')
  if (parts.length === 1) return existsSync(path.join(PLUGIN_DIR, pattern)) ? [pattern] : []
  const dir = path.join(PLUGIN_DIR, parts[0])
  if (!existsSync(dir)) return []
  const rx = new RegExp('^' + parts[1].replace(/[.]/g, '\\.').replace(/\*/g, '.*') + '$')
  return readdirSync(dir).filter(function (name) { return rx.test(name) }).map(function (name) { return parts[0] + '/' + name })
}

ok('package.json name === dsh-subagent-dispatch-control（合并包单包名）【变更 M3】', function () {
  assert.equal(pkg.name, 'dsh-subagent-dispatch-control')
})

ok('exports 的每个目标文件都存在', function () {
  const targets = Object.entries(pkg.exports || {})
  assert.ok(targets.length >= 3)
  for (const pair of targets) {
    const value = pair[1]
    if (value.includes('*')) {
      assert.ok(expandGlob(value).length > 0, 'glob 无匹配：' + value)
    } else {
      assert.ok(existsSync(path.join(PLUGIN_DIR, value)), '缺少导出文件：' + value)
    }
  }
})

ok('files 的每个条目都存在（含 vendor / locale / icon / docs）', function () {
  for (const entry of pkg.files || []) {
    assert.ok(expandGlob(entry).length > 0, 'files 条目不存在：' + entry)
  }
})

ok('cordis.patch.yml 随包；合并包沿用 02 基线部署方式（profile insert），不声明 dsh.bundle.patch【变更 M3】', function () {
  // 01 原 manifest 声明 dsh.bundle.patch；02 基线从未声明（patch 由部署 profile 的 insert 段加载）。
  // 合并包以 02 为基线：patch 文件必须随包（files 已收录 cordis.patch.yml），条目由 profile insert 提供。
  assert.equal(pkg.dsh.bundle, undefined)
  assert.ok(existsSync(path.join(PLUGIN_DIR, 'cordis.patch.yml')))
})

ok('dsh.client.platform === web', function () {
  assert.equal(pkg.dsh.client.platform, 'web')
})

ok('cordis.patch.yml 的 id 与 index.js 的 name 导出一致', function () {
  const match = patchSrc.match(/^\s*-\s*id:\s*(\S+)\s*$/m)
  assert.ok(match, 'patch 未声明 id')
  assert.equal(match[1], entryMod.name)
})

ok('cordis.patch.yml 的 name 与 package.json name 一致', function () {
  const match = patchSrc.match(/^\s*name:\s*'([^']+)'\s*$/m)
  assert.ok(match, 'patch 未声明 name')
  assert.equal(match[1], pkg.name)
})

ok('dsh.client.inject 只含真实硬前置，可选服务不在其中且消费落点仍在', function () {
  const serviceOf = {
    '@deepseek-ai/dsh-client-locale': ['ctx.locale'],
    '@deepseek-ai/dsh-client-ui-conversation': ['conversation.session.header.actions'],
  }
  const inject = pkg.dsh.client.inject
  assert.ok(Array.isArray(inject) && inject.length === 2)
  for (const name of inject) {
    assert.ok(serviceOf[name] !== undefined, '未解释的 inject 项：' + name)
    for (const hint of serviceOf[name]) {
      assert.ok(clientSrc.includes(hint), name + ' 的落点 ' + hint + ' 不在 client.js')
    }
  }
  // 可选服务绝不能写进 inject：否则精简组合/禁用 UI Settings 会让整个客户端半 materialize 失败
  assert.equal(inject.includes('@deepseek-ai/dsh-client-ui-settings'), false)
  assert.equal(inject.includes('@deepseek-ai/dsh-client-ui-model-selection'), false)
  // 但二者的消费落点仍在 client.js（configForms 走 ctx.get?.()，modelDirectories 走 ctx.inject 可选注入）
  assert.ok(clientSrc.includes('configForms'))
  assert.ok(clientSrc.includes('modelDirectories'))
})

ok('dsh.client.inject 不含 renderer（client.js 0 处 require，1.4.0 的多余声明已移除）', function () {
  assert.equal(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-renderer'), false)
  assert.equal(clientSrc.includes("require('@deepseek-ai/dsh-client-ui-renderer')"), false)
})

ok('client.js require primitives 但 inject 未声明（平台 seed 模块，官方 4/57 才声明）', function () {
  assert.ok(clientSrc.includes("require('@deepseek-ai/dsh-client-ui-primitives')"))
  assert.equal(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-primitives'), false)
})

ok('index.js 没有裸包 import（只有 vendor 相对路径 + node: 内置）', function () {
  const specifiers = []
  // 只看真正的 import 语句（行首 import ... from '...' 与 await import('...')），
  // 避免把 JSDoc 里的 import('@deepseek-ai/cordis') 类型引用误判为运行时依赖。
  const staticRe = /^\s*import\s+[^;\n]*?from\s+'([^']+)'/gm
  let m
  while ((m = staticRe.exec(indexSrc)) !== null) specifiers.push(m[1])
  const dynamicRe = /await\s+import\('([^']+)'\)/g
  while ((m = dynamicRe.exec(indexSrc)) !== null) specifiers.push(m[1])
  assert.ok(specifiers.length > 0)
  for (const spec of specifiers) {
    // 【变更 M3】lib/ 子目录到 vendor 的相对路径是 '../vendor/...'（01 的 './vendor/...' 随迁入改前缀）
    assert.ok(spec.startsWith('./') || spec.startsWith('../') || spec.startsWith('node:'), '裸包 import：' + spec)
  }
})

ok('engines 声明了 node 与 dsh 范围', function () {
  assert.equal(typeof pkg.engines.node, 'string')
  assert.equal(typeof pkg.engines.dsh, 'string')
  assert.match(pkg.engines.dsh, /0\.2\.2/)
})

// ─────────────────────────── 8. 不修改主模型 / Host 不读白名单 ───────────────────────────

section('8. 不修改主模型 / Host 不读官方白名单')

ok('index.js 不触碰主模型（无 modelDirectories / .select( / 模型写入）', function () {
  assert.equal(/modelDirectories|\.select\(/.test(indexSrc), false)
})

ok('index.js 不含官方白名单 namespace（Host 不读 subagent-model-selection-settings）', function () {
  assert.equal(indexSrc.includes('subagent-model-selection-settings'), false)
})

ok('index.js 使用 subagentRouteBadgePolicy，client.js 用 useProjection 读同一 key', function () {
  assert.ok(indexSrc.includes('subagentRouteBadgePolicy'))
  assert.ok(clientSrc.includes("useProjection('subagentRouteBadgePolicy'"))
})

ok('client.js 含 subagent-model-selection-settings（白名单读取在浏览器侧）', function () {
  assert.ok(clientSrc.includes("const SELECTION_NS = 'subagent-model-selection-settings'"))
})

ok('index.js 不注册任何服务（无 ctx.provide）', function () {
  assert.equal(/ctx\.provide\(/.test(indexSrc), false)
})

// ─────────────────────────── 9. 防护负向测试 / 回归入口 ───────────────────────────

section('9. 防护负向测试（W1-F-14）与回归入口（W7-002 / W7-017）')

// W1-F-14：assertWireShape 的三重检查此前**只有正向测试**（wire 三字段齐备），
// 删掉其中任一检查，76 项仍全绿——防护本身没有被测试。这里把 index.js 里的
// 真实函数体抽出来（它不依赖任何 import），做三组负向测试：
// 缺 viewSchema / 缺 view / 缺显式 summary 都必须抛错，且错误信息点名缺哪个。
function extractAssertWireShape() {
  const match = indexSrc.match(/function assertWireShape\(wire\) \{[\s\S]*?\n\}/)
  assert.ok(match, 'index.js 里找不到 assertWireShape 函数体')
  return new Function(match[0] + '\nreturn assertWireShape;')()
}
const assertWireShape = extractAssertWireShape()
const wireViewSchema = { parse: function (value) { return value } }

ok('wire === undefined → 放行（不强制所有投影都带 wire）', function () {
  assert.equal(assertWireShape(undefined), undefined)
})

ok('缺 viewSchema → 抛错且信息点名 viewSchema（负向）', function () {
  assert.throws(function () { assertWireShape({ view: function (v) { return v }, summary: false }) },
    /viewSchema/)
})

ok('viewSchema 没有 parse → 抛错（负向）', function () {
  assert.throws(function () { assertWireShape({ viewSchema: {}, view: function (v) { return v }, summary: false }) },
    /viewSchema/)
})

ok('缺 view → 抛错且信息点名 view（负向）', function () {
  assert.throws(function () { assertWireShape({ viewSchema: wireViewSchema, summary: false }) }, /view\(\)/)
})

ok('缺显式 summary → 抛错且信息点名 summary（负向，删掉该检查本条必红）', function () {
  assert.throws(function () { assertWireShape({ viewSchema: wireViewSchema, view: function (v) { return v } }) },
    /summary/)
})

ok('summary === false 显式给出 → 放行（共享 key 语义正确）', function () {
  const wire = { viewSchema: wireViewSchema, view: function (v) { return v }, summary: false }
  assert.equal(assertWireShape(wire), wire)
})

ok('源码仍调用 assertWireShape 生成 wire（守卫没有被绕过）', function () {
  assert.match(indexSrc, /wire:\s*assertWireShape\(\{/)
})

// W7-002：回归入口（合并包：02 的 test / test:client / test:integration / test:all
// + 本次迁入的徽标两套件 test:badge-client / test:badge-integration）
ok('package.json 脚本入口齐备（test / test:client / test:integration / test:all / test:badge-*）【变更 M3】', function () {
  assert.ok(pkg.scripts !== undefined, 'package.json 缺少 scripts')
  for (const name of ['test', 'test:client', 'test:integration', 'test:all', 'test:badge-client', 'test:badge-integration']) {
    assert.equal(typeof pkg.scripts[name], 'string', '缺少 script: ' + name)
  }
})

ok('每个 script 里的 node 命令都指向真实存在的文件（命令可直接跑）【变更 M3：从 4 个脚本泛化到全部脚本】', function () {
  const RELATIVE = /node\s+((?:[\w@./-]+)\.(?:mjs|js))/g
  const offenders = []
  for (const name of Object.keys(pkg.scripts)) {
    const command = pkg.scripts[name]
    let m
    while ((m = RELATIVE.exec(command)) !== null) {
      if (!existsSync(path.join(PLUGIN_DIR, m[1]))) offenders.push(name + ' → ' + m[1])
    }
  }
  assert.deepEqual(offenders, [])
})

// W7-017：文档里的测试命令必须可执行（此前 PROJECTIONS.md 写 node test/test.mjs，
// 但 01 只有 test-client.mjs / test-integration.mjs，照做必然失败）。
// 【变更 2026-11-29 63-合并 M3】01 的 docs 已移入 docs/badge/：递归扫描 docs/（含子目录），
// 并跳过说明另一侧插件/旧 01 目录（02-team-preflight / 01-route-badge）的行。
ok('docs 里出现的 node test*.mjs 命令都指向存在的文件（W7-017）【变更 M3：递归 docs/ + docs/badge/】', function () {
  const docsDir = path.join(PLUGIN_DIR, 'docs')
  const offenders = []
  const walkDocs = function (dir, prefix) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walkDocs(full, prefix + entry.name + '/')
        continue
      }
      if (!entry.name.endsWith('.md')) continue
      const text = readFileSync(full, 'utf8')
      for (const line of text.split('\n')) {
        if (/team-preflight|01-route-badge|02-team-preflight/.test(line)) continue
        const re = /node\s+((?:[\w.-]+\/)*test[\w.-]*\.mjs)/g
        let m
        while ((m = re.exec(line)) !== null) {
          if (!existsSync(path.join(PLUGIN_DIR, m[1]))) offenders.push(prefix + entry.name + ' → ' + m[1])
        }
      }
    }
  }
  walkDocs(docsDir, '')
  assert.deepEqual(offenders, [])
})

// ─────────────────────────── summary ───────────────────────────

console.log('\n' + '─'.repeat(60))
console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项')
if (fail > 0) {
  console.log('失败用例：')
  for (const name of failed) console.log('  - ' + name)
}
process.exit(fail === 0 ? 0 : 1)
