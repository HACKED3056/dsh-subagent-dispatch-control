#!/usr/bin/env node
/**
 * effect-probe.mjs —— 实测 apply() 登记的 ctx.effect 数量（三档口径）。
 *
 * 背景（W4-26 跨工位）：L3 把 installPostExecuteNotice 的 disposer 接到 ctx.effect，
 * apply 级 effect 数整体 +1；test.mjs [44] 与 test-functional F14 的冻结数字必须同步。
 * 本脚本把三档口径写成可复跑证据，避免「注释里的 5/8」再漂移：
 *   1) fakeCtx 基线（无 inject / 无 systemPrompt）            → 6
 *   2) fakeCtx + stuckWatcher.enabled=false（enabled:false）  → 5
 *   3) 全服务（sessionProjections + systemPrompt + inject）    → 9
 *
 * 运行：DSH_TP_HOME="$(mktemp -d)" node scripts/effect-probe.mjs
 * 退出码：0 = 三档与预期一致；1 = 数字漂移（打印实际与预期）。
 */
import { apply } from '../lib/index.js'

function makeCtx({ full }) {
  const effects = []
  const target = {
    effects,
    tools: { register() { return () => {} } },
    on() { return () => {} },
    emit() {},
    effect(fn, label) {
      const cleanup = fn()
      effects.push({ label, cleanup })
      return () => { if (typeof cleanup === 'function') cleanup() }
    },
    logger: { warn() {}, debug() {} },
    get(service) {
      if (service === 'sessionProjections') return { async register() { return { stateOf: () => [], async dispose() {} } } }
      if (service === 'llm') return { listProviders: () => [] }
      if (service === 'agentTeams') return { isEnabled: () => false }
      if (service === 'settings') return { describe: () => [] }
      if (service === 'tools') return { view: () => ({ visible: new Map(), knownNames: new Set() }), definitions: () => [] }
      // systemPrompt 只在「全服务」档提供：否则 installConcurrencyPrompt 也会登记 2 条提示 effect
      if (service === 'systemPrompt' && full) return { section() { return () => {} }, getSectionOrder() { return undefined } }
      return undefined
    },
  }
  if (full) {
    // 真实 cordis ctx.inject：声明依赖后晚绑定回调；installProgressProjections 用它做
    // 「服务晚到 / 服务替换」重注册路径（同步路径已注册时走幂等跳过）。
    target.inject = (deps, callback) => {
      try { callback({ get: (service) => target.get(service) }) } catch { /* 降级 */ }
      return () => {}
    }
  }
  return target
}

const cases = [
  { name: 'fakeCtx 基线', options: { full: false }, config: {}, expected: 6 },
  { name: 'enabled:false', options: { full: false }, config: { stuckWatcher: { enabled: false } }, expected: 5 },
  { name: '全服务', options: { full: true }, config: {}, expected: 9 },
]

let failed = 0
for (const testCase of cases) {
  const ctx = makeCtx(testCase.options)
  apply(ctx, testCase.config)
  // apply 里投影晚绑定 / 提示注册走微任务，等一拍再计数（与 test.mjs [44] 同口径）。
  await new Promise((resolve) => setTimeout(resolve, 30))
  const actual = ctx.effects.length
  const ok = actual === testCase.expected
  if (!ok) failed += 1
  console.log((ok ? '✓' : '✗') + ' ' + testCase.name + '：effect=' + actual + '（预期 ' + testCase.expected + '）'
    + (ok ? '' : ' → 计数契约漂移，同步 test.mjs [44] / test-functional F14'))
  for (const effect of ctx.effects) console.log('    · ' + (effect.label ?? '(无 label)'))
}
process.exitCode = failed === 0 ? 0 : 1
