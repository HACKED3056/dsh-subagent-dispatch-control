#!/usr/bin/env node
/**
 * test-late-service.mjs —— sessionProjections「晚到」服务回归测试（LaneC）。
 *
 * 背景（第三轮审计 LaneC）：
 *   lib/projection.mjs 早先在 apply 里只 `ctx.get('sessionProjections')` 读一次。
 *   若投影服务**晚于**本插件挂载，读路径又受 P1-2 约束不得懒注册 →
 *   白名单读取永久降级为「本会话未记录策略」，只能重启。
 *
 * 修复（照 01-route-badge 的现成模式）：
 *   `ctx.inject(['sessionProjections'], cb)` —— Cordis 在服务可用时回调，晚到也能补注册；
 *   同时保留 `ctx.get` 同步兜底（服务可能同步可用，也可能永远不来）。
 *
 * 本文件用可手动「提供 / 重复通知 / 替换 / 卸载」服务的 ctx 仿件，锁死六种时序：
 *   1. 同步可用            → 白名单能正常读；
 *   2. 晚到（核心）        → 服务到达后能读到；
 *   3. 永不到来            → 不崩，降级为「(本会话未记录策略)」；
 *   4. 重复到达 / 重复注册 → 幂等（只注册一次、只持一个句柄）；
 *   5. dispose 后服务再来  → 不报错、不复活注册；
 *   6. 降级态下其它功能正常（完整 apply + 两个工具都可用）。
 *
 * 运行：node test/test-late-service.mjs
 * 退出码：0 = 全绿；1 = 有失败。
 */

import assert from 'node:assert/strict'
import { apply } from '../lib/index.js'
import { installPolicyProjection, installProgressProjections, readAllowedModels, allowedRoutesOf } from '../lib/projection.mjs'

/** 白名单策略：stateOf(session) 返回这份数组。 */
const POLICY = [
  { provider: 'magpie', model: 'zhipu/glm-5.3-flash' },
  { provider: 'magpie', model: 'auto/deepseek-flash' },
]

/** 测试用 Agent：readAllowedModels 只需要 session 存在。 */
const AGENT = { session: { id: 'sess-late-service' } }

/** 父路由 Agent：用于验证降级时 allowedRoutesOf 回退到父代理路由。 */
const PARENT_AGENT = {
  options: { provider: 'magpie', model: 'parent/default' },
  session: { id: 'sess-parent', requestHeader: () => undefined },
}

/** 等一轮微任务 + 定时器，让注册 Promise / inject 回调落地。 */
const tick = () => new Promise((resolve) => setTimeout(resolve, 10))

let pass = 0
let fail = 0
async function test(title, fn) {
  try {
    await fn()
    pass += 1
    console.log('  ✓ ' + title)
  } catch (error) {
    fail += 1
    console.log('  ✗ ' + title)
    const text = String(error?.stack ?? error?.message ?? error)
    console.log('      ' + text.split('\n').join('\n      '))
  }
}

/**
 * 构造「真实 Cordis 形状」的 ctx 仿件。
 *
 * 与 test.mjs / test-functional.mjs 的假 ctx 不同：本文件**必须实现 ctx.inject**，
 * 否则测不到晚到路径。语义尽量贴近 Cordis：
 *   - `ctx.inject(deps, cb)` 登记一个 activation；依赖全部可用时（异步）回调，
 *     回调返回的函数作为该 activation 的 disposer（服务消失 / 插件卸载时执行）；
 *   - `ctx.effect(fn, label)` 执行 fn 并把返回的 cleanup 登记在插件 fiber 上；
 *   - `provideProjections()` 模拟服务在 apply 之后才注册；
 *   - `notifyReady()` 模拟同一服务再次广播就绪（重复到达）；
 *   - `replaceProjection()` 模拟服务 provider 替换（旧 activation 卸载后重新挂载）。
 */
function createHarness({ projection = 'present', policy = POLICY } = {}) {
  const state = {
    projections: undefined,
    policy,
    registerCount: 0,
    disposeCount: 0,
    definitions: [],
    effects: [],
    injections: [],
    listeners: new Map(),
    warns: [],
    debugs: [],
    activationErrors: [],
    repeatErrors: [],
    repeatCleanups: [],
    disposeErrors: [],
    registeredTools: [],
    disposed: false,
  }

  const makeProjectionService = () => ({
    register(definition) {
      state.registerCount += 1
      state.definitions.push(definition)
      return {
        stateOf() { return state.policy },
        async dispose() { state.disposeCount += 1 },
      }
    },
  })

  if (projection === 'present') state.projections = makeProjectionService()

  const toolsService = {
    register(definition) {
      state.registeredTools.push(definition)
      return () => {}
    },
    definitions() { return [] },
    view() { return { visible: new Map(), knownNames: new Set() } },
  }

  function activate(activation) {
    if (state.disposed || activation.disposed || activation.active) return
    const depsReady = activation.deps.every((dep) => target.get(dep) !== undefined)
    if (!depsReady) return
    activation.active = true
    // 真实 Cordis 给 callback 的是子 context：服务从自身 scope 可读。
    const scope = {
      get: (name) => target.get(name),
      effect: target.effect,
      on: target.on,
      logger: target.logger,
    }
    try {
      const cleanup = activation.callback(scope)
      activation.cleanup = typeof cleanup === 'function' ? cleanup : undefined
    } catch (error) {
      activation.active = false
      state.activationErrors.push(String(error?.message ?? error))
    }
  }

  const target = {
    get(service) {
      if (service === 'sessionProjections') return state.projections
      if (service === 'tools') return toolsService
      if (service === 'settings') return undefined
      if (service === 'agentTeams') return undefined
      if (service === 'llm') return undefined
      if (service === 'userQuestions') return undefined
      if (service === 'systemPrompt') return undefined
      return undefined
    },
    on(event, handler) {
      if (!state.listeners.has(event)) state.listeners.set(event, [])
      state.listeners.get(event).push(handler)
    },
    effect(fn, label) {
      if (state.disposed) throw new Error('INACTIVE_EFFECT')
      const cleanup = fn()
      const entry = { label, cleanup, disposed: false }
      state.effects.push(entry)
      return () => {
        if (entry.disposed) return
        entry.disposed = true
        if (typeof entry.cleanup === 'function') entry.cleanup()
      }
    },
    inject(deps, callback) {
      const activation = { deps: [...deps], callback, active: false, disposed: false, cleanup: undefined }
      state.injections.push(activation)
      queueMicrotask(() => {
        if (state.disposed || activation.disposed) return
        activate(activation)
      })
      return {
        dispose() {
          activation.disposed = true
          if (!activation.active) return
          activation.active = false
          try { activation.cleanup?.() } catch (error) {
            state.disposeErrors.push(String(error?.message ?? error))
          }
          activation.cleanup = undefined
        },
      }
    },
    logger: {
      warn(...args) { state.warns.push(args.map(String).join(' ')) },
      debug(...args) { state.debugs.push(args.map(String).join(' ')) },
    },
    tools: toolsService,
  }

  /** 服务在 apply 之后才注册（晚到）。 */
  function provideProjections() {
    if (state.projections !== undefined) return
    state.projections = makeProjectionService()
    for (const activation of state.injections) activate(activation)
  }

  return {
    state,
    ctx: target,
    provideProjections,
    /** 同一服务再次广播就绪：真实宿主里可能触发重复 internal/get。 */
    notifyReady() {
      for (const activation of state.injections) {
        if (!activation.active) continue
        const scope = {
          get: (name) => target.get(name),
          effect: target.effect,
          on: target.on,
          logger: target.logger,
        }
        try {
          const cleanup = activation.callback(scope)
          if (typeof cleanup === 'function') state.repeatCleanups.push(cleanup)
        } catch (error) {
          state.repeatErrors.push(String(error?.message ?? error))
        }
      }
    },
    /** 服务 provider 替换：旧 activation 卸载（disposer 执行）→ 新 provider 挂载。 */
    replaceProjection() {
      for (const activation of state.injections) {
        if (!activation.active) continue
        activation.active = false
        try { activation.cleanup?.() } catch (error) {
          state.disposeErrors.push(String(error?.message ?? error))
        }
        activation.cleanup = undefined
      }
      state.projections = makeProjectionService()
      for (const activation of state.injections) activate(activation)
    },
    /** 插件卸载：先卸载 inject 子 fiber，再逆序执行 ctx.effect cleanups。 */
    dispose() {
      if (state.disposed) return
      state.disposed = true
      for (const activation of state.injections) {
        if (!activation.active) continue
        activation.active = false
        try { activation.cleanup?.() } catch (error) {
          state.disposeErrors.push(String(error?.message ?? error))
        }
        activation.cleanup = undefined
      }
      for (const effect of [...state.effects].reverse()) {
        if (effect.disposed) continue
        effect.disposed = true
        try {
          if (typeof effect.cleanup === 'function') effect.cleanup()
        } catch (error) {
          state.disposeErrors.push(String(error?.message ?? error))
        }
      }
    },
    registeredTool(name) {
      return state.registeredTools.find((definition) => definition.name === name)
    },
  }
}

console.log('\n=== dsh-team-preflight：sessionProjections 晚到服务测试 ===\n')

// ────────────────────────────────────────────────────────────────
// 1. 同步可用：apply 时服务已在 → ctx.get 兜底立即注册，白名单可读
// ────────────────────────────────────────────────────────────────
await test('1. 同步可用：服务在 apply 时已就绪 → 注册 1 次且白名单可读', async () => {
  const h = createHarness({ projection: 'present' })
  installPolicyProjection(h.ctx)
  await tick()

  assert.equal(h.state.registerCount, 1, '同步可用必须恰好注册 1 次')
  assert.equal(h.state.activationErrors.length, 0, 'inject activation 不得报错')
  const routes = await readAllowedModels(h.ctx, AGENT)
  assert.deepEqual(routes, POLICY, '白名单必须原样读出')
  assert.deepEqual(await allowedRoutesOf(h.ctx, AGENT), POLICY, 'allowedRoutesOf 必须读到同一份白名单')
  assert.equal(h.state.disposeCount, 0, '未卸载前不得 dispose')

  // 同一服务再次广播就绪也不得重复注册（同步路径 + inject 路径幂等）。
  h.notifyReady()
  await tick()
  assert.equal(h.state.registerCount, 1, '重复就绪通知不得重复注册')
  assert.equal(h.state.definitions.length, 1, '只允许注册一个投影定义')
})

// ────────────────────────────────────────────────────────────────
// 2. 晚到（核心）：apply 时服务缺失，之后才注册 → 服务到达后能读到
// ────────────────────────────────────────────────────────────────
await test('2. 晚到（核心）：apply 后服务才到达 → 服务到达后白名单可读', async () => {
  const h = createHarness({ projection: 'absent' })
  installPolicyProjection(h.ctx)
  await tick()

  assert.equal(h.state.registerCount, 0, '服务未到达前不得注册')
  assert.equal(await readAllowedModels(h.ctx, AGENT), undefined, '服务未到达时必须诚实返回 undefined')

  h.provideProjections()
  await tick()

  assert.equal(h.state.registerCount, 1, '晚到服务到达后必须补注册恰好 1 次')
  assert.deepEqual(await readAllowedModels(h.ctx, AGENT), POLICY, '晚到服务到达后白名单必须可读')
  assert.deepEqual(await allowedRoutesOf(h.ctx, AGENT), POLICY, 'allowedRoutesOf 也必须同步恢复')
  assert.ok(
    h.state.debugs.some((line) => line.includes('sessionProjections service ready')),
    '晚到就绪必须有「已就绪」信息（不是降级警告），实际 debug：' + JSON.stringify(h.state.debugs),
  )
  assert.equal(
    h.state.warns.some((line) => line.includes('not ready at apply')),
    false,
    '晚到路径不得再打「apply 时未就绪 → 永久降级」的旧警告',
  )
})

// ────────────────────────────────────────────────────────────────
// 3. 永不到来：不崩，降级为「本会话未记录策略」
// ────────────────────────────────────────────────────────────────
await test('3. 永不到来：服务始终缺失 → 不崩且降级为「本会话未记录策略」', async () => {
  const h = createHarness({ projection: 'absent' })
  let thrown
  try {
    installPolicyProjection(h.ctx)
    await tick()
  } catch (error) {
    thrown = error
  }
  assert.equal(thrown, undefined, '服务永不到来时 installPolicyProjection 不得抛错')
  assert.equal(h.state.registerCount, 0, '服务缺失时不得注册')
  assert.equal(await readAllowedModels(h.ctx, AGENT), undefined, '必须降级为 undefined（未记录策略）')
  assert.deepEqual(
    await allowedRoutesOf(h.ctx, PARENT_AGENT),
    [{ provider: 'magpie', model: 'parent/default' }],
    '降级时 allowedRoutesOf 必须回退为父代理当前路由',
  )
  assert.equal(h.state.activationErrors.length, 0, 'inject activation 不得报错')

  // 探针输出（交付报告会引用）：证明服务不来时是「安静降级」而不是崩溃。
  console.log('      [probe] 服务永不到来：无异常，registerCount=' + h.state.registerCount
    + '，readAllowedModels=' + String(await readAllowedModels(h.ctx, AGENT))
    + '，warns=' + JSON.stringify(h.state.warns))
})

// ────────────────────────────────────────────────────────────────
// 4. 重复到达 / 重复注册：幂等
// ────────────────────────────────────────────────────────────────
await test('4. 重复到达：同一服务重复广播就绪 → 只注册一次、只持一个句柄', async () => {
  const h = createHarness({ projection: 'absent' })
  installPolicyProjection(h.ctx)
  await tick()

  h.provideProjections()
  await tick()
  assert.equal(h.state.registerCount, 1, '首次晚到：注册 1 次')

  h.notifyReady()
  h.notifyReady()
  h.notifyReady()
  await tick()
  assert.equal(h.state.registerCount, 1, '重复到达不得重复注册（幂等）')
  assert.equal(h.state.definitions.length, 1, '重复到达不得产生多余投影定义')
  assert.equal(h.state.disposeCount, 0, '重复到达不得误 dispose 现有句柄')
  assert.deepEqual(await readAllowedModels(h.ctx, AGENT), POLICY, '重复到达后白名单仍可读')

  // 服务 provider 真正替换：旧句柄回收 1 次、新句柄重新注册 1 次（不泄漏）。
  h.replaceProjection()
  await tick()
  assert.equal(h.state.registerCount, 2, '服务替换后必须重新注册 1 次')
  assert.equal(h.state.disposeCount, 1, '旧句柄必须被回收 1 次')
  assert.deepEqual(await readAllowedModels(h.ctx, AGENT), POLICY, '服务替换后白名单仍可读')

  h.replaceProjection()
  await tick()
  assert.equal(h.state.registerCount, 3, '再次替换：累计注册 3 次')
  assert.equal(h.state.disposeCount, 2, '再次替换：累计回收 2 次（无泄漏）')
})

// ────────────────────────────────────────────────────────────────
// 5. dispose 后服务再来：不报错、不复活注册
// ────────────────────────────────────────────────────────────────
await test('5. dispose 后服务再来 → 不报错且不复活注册', async () => {
  // 5a：服务从未到达就卸载，之后提供 → activate 必须不执行。
  const a = createHarness({ projection: 'absent' })
  installPolicyProjection(a.ctx)
  await tick()
  a.dispose()
  let threw
  try {
    a.provideProjections()
    await tick()
  } catch (error) {
    threw = error
  }
  assert.equal(threw, undefined, 'dispose 后服务再来不得抛错')
  assert.equal(a.state.registerCount, 0, 'dispose 后不得复活注册')
  assert.equal(a.state.activationErrors.length, 0, 'dispose 后 provide 不得触发 activation 错误')

  // 5b：服务晚到已注册后卸载 → 句柄 dispose 1 次；服务再来不得复活。
  const b = createHarness({ projection: 'absent' })
  installPolicyProjection(b.ctx)
  await tick()
  b.provideProjections()
  await tick()
  assert.equal(b.state.registerCount, 1, '前置：晚到注册 1 次')
  b.dispose()
  assert.equal(b.state.disposeCount, 1, '卸载必须恰好 dispose 句柄 1 次')
  let threw2
  try {
    b.replaceProjection()
    await tick()
  } catch (error) {
    threw2 = error
  }
  assert.equal(threw2, undefined, '卸载后服务替换不得抛错')
  assert.equal(b.state.registerCount, 1, '卸载后不得重新注册')
  assert.equal(b.state.disposeErrors.length, 0, '卸载过程不得有 dispose 错误')
})

// ────────────────────────────────────────────────────────────────
// 6. 降级态下其它功能正常：完整 apply + 两个工具均可用
// ────────────────────────────────────────────────────────────────
await test('6. 降级态下其它功能正常：完整 apply，两工具可用且报告诚实降级', async () => {
  const h = createHarness({ projection: 'absent' })
  apply(h.ctx, { stuckWatcher: { enabled: false } })
  await tick()

  const checkTool = h.registeredTool('check_subagent_selection')
  const suggestTool = h.registeredTool('suggest_concurrency')
  assert.ok(checkTool !== undefined, '降级态下 check_subagent_selection 必须已注册')
  assert.ok(suggestTool !== undefined, '降级态下 suggest_concurrency 必须已注册')

  const report = await checkTool.execute({}, { agent: AGENT })
  assert.ok(report.includes('子代理开工自检'), '降级态下自检报告必须正常生成')
  assert.ok(report.includes('(本会话未记录策略)'), '降级态下报告必须显示「(本会话未记录策略)」')
  const suggestion = await suggestTool.execute({ task: '检查这 10 个文件', ask: false }, { agent: AGENT })
  assert.ok(suggestion.includes('并发建议'), '降级态下 suggest_concurrency 必须正常返回')

  // 服务晚到后，同一个已注册工具必须自动恢复白名单读取（无需重启）。
  h.provideProjections()
  await tick()
  const recovered = await checkTool.execute({}, { agent: AGENT })
  assert.ok(
    recovered.includes('白名单路由：       ' + POLICY.length + ' 条'),
    '服务晚到后同一工具必须读到白名单，实际：' + recovered,
  )
  assert.equal(recovered.includes('(本会话未记录策略)'), false, '恢复后不得再显示降级文案')
  h.dispose()
})

// ────────────────────────────────────────────────────────────────
// 7. 进度投影（W4-01）：服务替换后四个投影必须重新注册
//
// 旧实现（基线）：inject 回调的 disposer 直接接 disposeAll → disposed = true 永久置位；
// 服务 provider 替换后新的 activation 调 registerAll，入口 `if (registered || registering || disposed) return`
// 直接早退 → registerCount 停在 4，roundEpoch/lastEvent/ledgerSnapshot/settleFacts 永久消失。
// ────────────────────────────────────────────────────────────────
const PROGRESS_KEYS = ['subagentRoundEpoch', 'subagentLastEvent', 'subagentLedgerSnapshot', 'subagentSettleFacts']

await test('7. 进度投影：同步可用时服务替换 → 四个投影全部重新注册（W4-01）', async () => {
  const h = createHarness({ projection: 'present' })
  installProgressProjections(h.ctx)
  await tick()

  assert.equal(h.state.registerCount, 4, '首次安装必须注册四个进度投影')
  assert.deepEqual(h.state.definitions.map((d) => d.key), PROGRESS_KEYS, '四个投影 key / 顺序不变')

  h.replaceProjection()
  await tick()
  assert.equal(h.state.registerCount, 8, '服务替换后必须重新注册四个（累计 8）')
  assert.equal(h.state.disposeCount, 4, '旧实例的四个句柄必须被回收')
  assert.deepEqual(h.state.definitions.slice(-4).map((d) => d.key), PROGRESS_KEYS, '替换后重注册的仍是同一组四个')

  h.replaceProjection()
  await tick()
  assert.equal(h.state.registerCount, 12, '两次替换：累计注册 12')
  assert.equal(h.state.disposeCount, 8, '两次替换：累计回收 8（无泄漏、不重复）')
  assert.equal(h.state.disposeErrors.length, 0, '替换过程不得有 dispose 错误')
  assert.equal(h.state.activationErrors.length, 0, '替换过程不得有 activation 错误')
})

await test('8. 进度投影：晚到服务到达/替换 → 注册与重注册（W4-10 覆盖盲区）', async () => {
  const h = createHarness({ projection: 'absent' })
  installProgressProjections(h.ctx)
  await tick()
  assert.equal(h.state.registerCount, 0, '服务未到达前不得注册')

  h.provideProjections()
  await tick()
  assert.equal(h.state.registerCount, 4, '晚到服务到达后必须注册四个')

  h.replaceProjection()
  await tick()
  assert.equal(h.state.registerCount, 8, '晚到路径同样必须跟进服务替换（累计 8）')
  assert.equal(h.state.disposeCount, 4, '晚到路径替换时旧句柄回收四个')
})

await test('9. 进度投影：旧实例 disposer 迟到不误伤新实例（W4-01 验收第 2 条）', async () => {
  const h = createHarness({ projection: 'present' })
  installProgressProjections(h.ctx)
  await tick()
  assert.equal(h.state.registerCount, 4, '前置：同步路径注册四个')

  // 同一服务再次广播就绪：activation 必须持有自己的 disposer（服务替换时靠它复位）
  h.notifyReady()
  await tick()
  assert.equal(h.state.registerCount, 4, '重复就绪不得重复注册')
  const staleDisposer = h.state.repeatCleanups[0]
  assert.equal(typeof staleDisposer, 'function', '重复回调必须返回 disposer（服务生命周期归属）')

  h.replaceProjection()
  await tick()
  assert.equal(h.state.registerCount, 8, '替换后重新注册四个')
  assert.equal(h.state.disposeCount, 4, '替换时只回收旧实例四个')

  // 旧实例（旧服务）的 disposer 迟到：不得 dispose 新实例的 handle
  staleDisposer()
  assert.equal(h.state.disposeCount, 4, '旧实例迟到的 disposer 不得误伤新实例')
  assert.equal(h.state.disposeErrors.length, 0, '迟到 disposer 不得抛错')
})

await test('10. 进度投影：插件卸载后服务替换不得复活注册（卸载 ≠ 服务替换）', async () => {
  const h = createHarness({ projection: 'present' })
  installProgressProjections(h.ctx)
  await tick()
  assert.equal(h.state.registerCount, 4, '前置：注册四个')
  h.dispose()
  assert.equal(h.state.disposeCount, 4, '卸载必须回收四个句柄')
  const before = h.state.registerCount
  h.replaceProjection()
  await tick()
  assert.equal(h.state.registerCount, before, '卸载后服务替换不得复活任何注册')
})

// ────────────────────────────────────────────────────────────────
// 11. policy 投影（W4-02）：同步路径安装后服务替换 → 必须重新注册
//
// 旧实现：inject 晚到回调只按 policyHandles 非空幂等早退 → 同步路径的句柄永远指向
// 旧服务实例，provider 替换后白名单读持续失败（全部会话降级「未记录策略」）。
// ────────────────────────────────────────────────────────────────
await test('11. policy 投影：同步路径安装后服务替换 → 重新注册且白名单可读（W4-02）', async () => {
  const h = createHarness({ projection: 'present' })
  installPolicyProjection(h.ctx)
  await tick()
  assert.equal(h.state.registerCount, 1, '同步路径注册一次')
  assert.deepEqual(await readAllowedModels(h.ctx, AGENT), POLICY, '同步路径白名单可读')

  h.replaceProjection()
  await tick()
  assert.equal(h.state.registerCount, 2, '服务替换后必须重新注册（旧实现停在 1）')
  assert.equal(h.state.disposeCount, 1, '旧实例句柄必须回收一次')
  assert.deepEqual(await readAllowedModels(h.ctx, AGENT), POLICY, '替换后白名单仍可读（不降级）')
  assert.equal(h.state.disposeErrors.length, 0, '替换过程不得有 dispose 错误')
})

// ────────────────────────────────────────────────────────────────
// 12. settleFacts 视图 schema（W4-06）：v2 三元组形状必须被校验
//     旧实现只看 v/Array.isArray —— 畸形 runs 会被原样放行到客户端。
// ────────────────────────────────────────────────────────────────
await test('12. settleFacts viewSchema 校验 v2 三元组形状（W4-06）', async () => {
  const h = createHarness({ projection: 'present' })
  installProgressProjections(h.ctx)
  await tick()
  const definition = h.state.definitions.find((d) => d.key === 'subagentSettleFacts')
  assert.ok(definition?.wire?.viewSchema, 'settleFacts 必须有 wire.viewSchema')
  const schema = definition.wire.viewSchema
  assert.deepEqual(schema.parse(null), null, 'null 是合法视图（无事实）')
  const good = Object.freeze({ v: 2, runs: Object.freeze([Object.freeze(['agent-a', 1000, null])]) })
  assert.equal(schema.parse(good), good, '合法视图原样返回（引用稳定契约）')
  const bads = [
    { v: 1, runs: [] },
    { v: 2, runs: [['agent-a', 1000]] },
    { v: 2, runs: [[1, 1000, null]] },
    { v: 2, runs: [['agent-a', 'x', null]] },
    { v: 2, runs: [['agent-a', 1000, 'x']] },
  ]
  for (const bad of bads) {
    let threw = false
    try { schema.parse(bad) } catch { threw = true }
    assert.equal(threw, true, '畸形视图必须拒绝：' + JSON.stringify(bad))
  }
})

console.log('\n=== 结果: ' + pass + ' 通过, ' + fail + ' 失败 ===')
if (fail > 0) process.exitCode = 1
