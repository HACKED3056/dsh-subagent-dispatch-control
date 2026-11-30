#!/usr/bin/env node
/**
 * test-tier-ledger.mjs —— 档位台账记账（第二波「档位路由显式化」，gate × tier-state × notice）。
 *
 * 覆盖三件事：
 *   ① 写入路径：tier-state 有确认档位 → ledgerRecordStart 的 start 行带 tier/model
 *     （值域 deep/standard/cheap/custom；model = 确认 route?.model）；
 *   ② 向后兼容：旧格式 ledger.jsonl（无 tier/model 键）重放行为逐字不变——
 *     快照行不带这两个键、既有字段一个不改、脏行防御照旧；
 *   ③ 过期不写：确认档位过 TTL 后 readConfirmedTier → undefined → start 行
 *     tier/model 为 null（键存在值 null；重放侧归一为键级缺席，读取侧缺失与 null 同口径）。
 *
 * ── tier-state：真实模块直连 + 「?tier-bare」降级模拟 ───────────────
 * 主链路直接 import 真实 lib/tier-state.mjs（同进程模块注册表：gate / notice 内部的
 * './tier-state.mjs' 动态 import 与本测试拿到的是**同一个**实例）——钉死的是真集成，
 * 不是桩对桩。降级路径（tier-state 通道缺失）用 node:module 的 register() 钩子模拟：
 * 只对父 URL 带 ?tier-bare 的 import 把 './tier-state.mjs' 重定向到**空模块**——
 * gate/notice 的防御性加载拿到没有 readConfirmedTier 的模块 → 恒走「通道缺失 → null」
 * 分支。绝不写其它 lane 的文件。
 *
 * 磁盘卫生：DSH_TP_HOME 重定向到 mkdtemp 临时目录，绝不写真实 ~/.dsh。
 *
 * 运行：cd 02-team-preflight && node test/test-tier-ledger.mjs
 */

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { register } from 'node:module'
import { pathToFileURL } from 'node:url'
import { TIER_LABELS } from '../lib/tier-policy.mjs'
import { tierLabel } from '../lib/messages.mjs'
import { makeGateCtx, createDiskHelpers } from './test-harness.mjs'

let passed = 0
const failures = []

/** 抛错断言体的哨兵：checkFn(label, fn) 走 fn() 分支（函数字面量直接当 expected 会被 deepEqual 当值比较）。 */
const CHECK_FN = Symbol('check-fn')

/** 执行一条断言；失败记录下来继续跑（跑完再汇总，一次看全貌）。 */
function check(label, actual, expected) {
  try {
    if (expected === CHECK_FN) actual()
    else assert.deepEqual(actual, expected)
    passed += 1
  } catch (error) {
    failures.push({ label, error })
  }
}

/** 抛错断言体形式（fn 内直接用 assert；失败走同一记录通道）。 */
const checkFn = (label, fn) => check(label, fn, CHECK_FN)

/* ─────────────────────────── 磁盘隔离与钩子 ─────────────────────────── */

const hookDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tier-ledger-hooks-'))
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tier-ledger-home-'))
const { sessionDirOf, ledgerPathOf, parseLedger } = createDiskHelpers(home)

/** 台账文件逐行解析（坏行 → null，调用方自己数）。 */

// 钩子源码：只对父 URL 带 ?tier-bare 的 gate/notice 实例，把 './tier-state.mjs'
// 重定向到空模块（模拟「tier-state 通道缺失」的防御性加载降级）；其余一律放行
// （真实模块照常解析——主链路是真集成）。
const hookSource = [
  "export async function resolve(specifier, context, nextResolve) {",
  "  if (specifier === './tier-state.mjs' && /[?&]tier-bare/.test(context.parentURL ?? '')) {",
  "    return { url: 'data:text/javascript;charset=utf-8,' + encodeURIComponent('export {}'), shortCircuit: true }",
  '  }',
  '  return nextResolve(specifier, context)',
  '}',
].join('\n')

const hooksPath = path.join(hookDir, 'tier-state-hooks.mjs')
fs.writeFileSync(hooksPath, hookSource, 'utf8')

/** 最小 gate 宿主 ctx（on/emit 收发 + 静音 logger；与 test-client 同款）。 */

/** 最小委派 exec / agent（提示链路用；无注入管线，纯 post-execute 路径）。 */
const makeAgent = (sessionId) => ({ options: { provider: 'magpie', model: 'auto/deepseek-flash' }, session: { id: sessionId } })
const makeExec = (agent) => ({ name: 'subagent', agent, arguments: {} })
const noticeTextOf = (decision) => decision?.additionalContexts?.[0]?.content?.[0]?.text ?? ''

const T0 = 1700000000000

async function main() {
  // ── 先挂钩子 → ?tier-bare 实例的 tier-state 通道被替换为空模块 ──
  await register(pathToFileURL(hooksPath).href)

  // 降级实例（真实模块缺失的防御路径）：其内部 './tier-state.mjs' → 空模块。
  const gateBare = await import('../lib/gate.mjs?tier-bare')
  const noticeBare = await import('../lib/notice.mjs?tier-bare')

  // 真实 tier-state（与本进程后续 gate/notice 实例共享同一注册表）。
  const tierState = await import('../lib/tier-state.mjs')
  check('[TIER-LEDGER] S1 真实 tier-state 接口四件套齐备（readConfirmedTier / recordConfirmedTier / clearConfirmedTier / __resetTierState）',
    [typeof tierState.readConfirmedTier, typeof tierState.recordConfirmedTier,
      typeof tierState.clearConfirmedTier, typeof tierState.__resetTierState],
    ['function', 'function', 'function', 'function'])
  checkFn('[TIER-LEDGER] S2 读侧 TTL：过期 → undefined、未过期 → 可读（D 块过期不写的读端依据）', () => {
    tierState.__resetTierState()
    const key = 'tl-s2-ttl'
    // 3 小时前记录，默认 TTL 2 小时 → 已过期
    tierState.recordConfirmedTier(key, 'deep', { provider: 'magpie', model: 'x' }, Date.now() - 3 * 60 * 60 * 1000)
    assert.equal(tierState.readConfirmedTier(key), undefined)
    // 重新记录（未过期）→ 可读
    tierState.recordConfirmedTier(key, 'deep', { provider: 'magpie', model: 'x' })
    assert.equal(tierState.readConfirmedTier(key)?.tier, 'deep')
    tierState.clearConfirmedTier(key)
  })

  // 主实例（无 bare 查询 → 真实 tier-state）：与 tierState 同一注册表。
  const gate = await import('../lib/gate.mjs?tier-ledger')
  const notice = await import('../lib/notice.mjs?tier-ledger')

  const savedHome = process.env.DSH_TP_HOME
  process.env.DSH_TP_HOME = home
  try {
    /* ══════════ A. 写入路径：tier-state 写入后 start 行含 tier/model ══════════ */
    tierState.__resetTierState()
    {
      const SID = 'tl-a-deep'
      tierState.recordConfirmedTier(SID, 'deep', { provider: 'magpie', model: 'zhipu/glm-5.3' })
      const ctx = makeGateCtx()
      const dispose = gate.installConcurrencyGate(ctx, { now: () => T0 })
      ctx.emit('subagent/start', { runId: 'r-a1', parentSessionId: SID, id: 'child-a1', name: '甲代理', provider: 'magpie' })
      dispose()
      gate.resetConcurrencyConfirmation()

      const lines = parseLedger(SID)
      const start = lines.find((row) => row?.kind === 'start')
      check('[TIER-LEDGER] A1 start 行存在且 kind/agentId/runId 既有字段在',
        [start?.kind, start?.agentId, start?.runId], ['start', 'child-a1', 'r-a1'])
      check('[TIER-LEDGER] A2 start 行 tier = 确认档位 deep', start?.tier, 'deep')
      check('[TIER-LEDGER] A3 start 行 model = 确认 route.model', start?.model, 'zhipu/glm-5.3')
      checkFn('[TIER-LEDGER] A4 start 行既有字段集合逐字未动（新增只加 tier/model）', () => {
        assert.deepEqual(
          [start.kind, start.agentId, start.runId, start.name, start.mode, start.provider, start.createdAt, start.sessionKey],
          ['start', 'child-a1', 'r-a1', '甲代理', null, 'magpie', T0, SID])
      })
    }
    {
      // cheap 档 + route 带 effort（model 只取 model 字段，effort 不入台账）
      const SID = 'tl-a-cheap'
      tierState.recordConfirmedTier(SID, 'cheap', { provider: 'magpie', model: 'auto/deepseek-flash', reasoningEffort: 'low' })
      const ctx = makeGateCtx()
      const dispose = gate.installConcurrencyGate(ctx, { now: () => T0 })
      ctx.emit('subagent/start', { runId: 'r-a2', parentSessionId: SID, id: 'child-a2' })
      dispose()
      gate.resetConcurrencyConfirmation()
      const start = parseLedger(SID).find((r) => r?.kind === 'start')
      check('[TIER-LEDGER] A5 cheap 档 + effort 路由 → tier/model 记账，effort 不混入',
        [start?.tier, start?.model], ['cheap', 'auto/deepseek-flash'])
    }
    {
      // custom 档：值域照录（任务书 tier 可为 'custom'）
      const SID = 'tl-a-custom'
      tierState.recordConfirmedTier(SID, 'custom', { provider: 'magpie', model: 'auto/balanced-x' })
      const ctx = makeGateCtx()
      const dispose = gate.installConcurrencyGate(ctx, { now: () => T0 })
      ctx.emit('subagent/start', { runId: 'r-a3', parentSessionId: SID, id: 'child-a3' })
      dispose()
      gate.resetConcurrencyConfirmation()
      const start = parseLedger(SID).find((r) => r?.kind === 'start')
      check('[TIER-LEDGER] A6 custom 档照录（不归一、不臆造）', [start?.tier, start?.model], ['custom', 'auto/balanced-x'])
    }
    {
      // 确认档位无 route → model 如实 null，tier 照写（值级独立）
      const SID = 'tl-a-noroute'
      tierState.recordConfirmedTier(SID, 'standard', undefined)
      const ctx = makeGateCtx()
      const dispose = gate.installConcurrencyGate(ctx, { now: () => T0 })
      ctx.emit('subagent/start', { runId: 'r-a4', parentSessionId: SID, id: 'child-a4' })
      dispose()
      gate.resetConcurrencyConfirmation()
      const start = parseLedger(SID).find((r) => r?.kind === 'start')
      check('[TIER-LEDGER] A7 确认无 route → tier 照写、model null',
        [start?.tier, start?.model], ['standard', null])
    }

    /* ══════════ B. 重放：新格式行带 tier/model → 快照行可选带档位 ══════════ */
    {
      const SID = 'tl-b-replay'
      const dir = sessionDirOf(SID)
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(ledgerPathOf(SID), [
        JSON.stringify({ kind: 'start', agentId: 'child-b1', runId: 'r-b1', name: '乙代理', mode: null, provider: 'magpie', createdAt: 10, sessionKey: SID, tier: 'deep', model: 'zhipu/glm-5.3' }),
        JSON.stringify({ kind: 'end', agentId: 'child-b1', runId: 'r-b1', endedAt: 20, stopReason: 'completed', sessionKey: SID }),
      ].join('\n') + '\n', 'utf8')
      const gateR = await import('../lib/gate.mjs?tier-ledger-replay-b')
      const snap = gateR.readLedgerSnapshotByKey(SID)
      const row = snap?.agents?.[0]
      check('[TIER-LEDGER] B1 重放行既有形状关键字段全在（id/name/mode/createdAt/endedAt/status）',
        [row?.id, row?.name, row?.mode, row?.createdAt, row?.endedAt, row?.status],
        ['child-b1', '乙代理', 'unknown', 10, 20, 'completed'])
      check('[TIER-LEDGER] B2 重放行带 tier/model（快照 agents 可选字段生效）',
        [row?.tier, row?.model], ['deep', 'zhipu/glm-5.3'])
    }

    /* ══════════ C. 旧格式兼容：无 tier/model 键 → 行为逐字不变 ══════════ */
    {
      const SID = 'tl-c-legacy'
      const dir = sessionDirOf(SID)
      fs.mkdirSync(dir, { recursive: true })
      // 旧格式 start（无 tier/model）+ 旧格式 end + 一条坏行（脏行防御不变）
      fs.writeFileSync(ledgerPathOf(SID), [
        JSON.stringify({ kind: 'start', agentId: 'child-c1', runId: 'r-c1', name: '丙代理', mode: null, provider: 'magpie', createdAt: 5, sessionKey: SID }),
        '{"kind":"start","agentId":"torn',
        JSON.stringify({ kind: 'end', agentId: 'child-c1', runId: 'r-c1', endedAt: 15, stopReason: 'completed', sessionKey: SID }),
      ].join('\n') + '\n', 'utf8')
      const gateR = await import('../lib/gate.mjs?tier-ledger-replay-c')
      const snap = gateR.readLedgerSnapshotByKey(SID)
      const row = snap?.agents?.[0]
      checkFn('[TIER-LEDGER] C1 旧格式重放：行形状与改造前逐字相同（无 tier/model 键）【变更 2026-11-28 启动恢复检查：end 行 stopReason 有值才挂键】', () => {
        assert.deepEqual(row, {
          id: 'child-c1', name: '丙代理', mode: 'unknown',
          createdAt: 5, endedAt: 15, status: 'completed',
          stopReason: 'completed',
        })
      })
      check('[TIER-LEDGER] C2 旧格式重放：tier/model 键级缺席（不是 null 值）',
        [row !== undefined && !('tier' in row), row !== undefined && !('model' in row)], [true, true])
      check('[TIER-LEDGER] C3 旧格式坏行防御不变：坏行跳过、好行全重建',
        snap?.agents?.length, 1)
    }

    /* ══════════ D. 过期不写 + 无确认不写（落盘行键值 null）══════════ */
    {
      const SID = 'tl-d-expired'
      tierState.__resetTierState()
      // 3 小时前确认（默认 TTL 2 小时）→ 读侧 undefined → start 行不带档位
      tierState.recordConfirmedTier(SID, 'deep', { provider: 'magpie', model: 'zhipu/glm-5.3' }, Date.now() - 3 * 60 * 60 * 1000)
      check('[TIER-LEDGER] D1 读侧前置：过期 readConfirmedTier → undefined', tierState.readConfirmedTier(SID), undefined)
      const ctx = makeGateCtx()
      const dispose = gate.installConcurrencyGate(ctx, { now: () => T0 })
      ctx.emit('subagent/start', { runId: 'r-d1', parentSessionId: SID, id: 'child-d1' })
      dispose()
      gate.resetConcurrencyConfirmation()
      const start = parseLedger(SID).find((r) => r?.kind === 'start')
      check('[TIER-LEDGER] D2 过期确认 → start 行 tier/model 为 null（不写档位）',
        [start?.tier, start?.model], [null, null])
      // 重放侧同口径：null 值行重建后不带档位键
      const gateR = await import('../lib/gate.mjs?tier-ledger-replay-d')
      const row = gateR.readLedgerSnapshotByKey(SID)?.agents?.[0]
      check('[TIER-LEDGER] D3 过期落盘行重放 → 快照行不带 tier/model 键',
        [row !== undefined && !('tier' in row), row !== undefined && !('model' in row)], [true, true])
      // 同会话重新确认（未过期）→ 新 start 行恢复带档位（证明 D2 是 TTL 而非永久丢）
      tierState.recordConfirmedTier(SID, 'cheap', { provider: 'magpie', model: 'auto/deepseek-flash' })
      const ctx2 = makeGateCtx()
      const dispose2 = gate.installConcurrencyGate(ctx2, { now: () => T0 + 1 })
      ctx2.emit('subagent/start', { runId: 'r-d2', parentSessionId: SID, id: 'child-d2' })
      dispose2()
      gate.resetConcurrencyConfirmation()
      const starts = parseLedger(SID).filter((r) => r?.kind === 'start')
      const second = starts.find((r) => r.runId === 'r-d2')
      check('[TIER-LEDGER] D4 重新确认（未过期）→ 新 start 行恢复 tier/model',
        [second?.tier, second?.model], ['cheap', 'auto/deepseek-flash'])
    }
    {
      // 无任何确认 → 落盘行键存在值 null
      const SID = 'tl-d-none'
      tierState.__resetTierState()
      const ctx = makeGateCtx()
      const dispose = gate.installConcurrencyGate(ctx, { now: () => T0 })
      ctx.emit('subagent/start', { runId: 'r-d3', parentSessionId: SID, id: 'child-d3' })
      dispose()
      gate.resetConcurrencyConfirmation()
      const start = parseLedger(SID).find((r) => r?.kind === 'start')
      check('[TIER-LEDGER] D5 无任何确认 → start 行 tier/model null（键存在值为 null）',
        [start?.tier, start?.model, start !== undefined && 'tier' in start, start !== undefined && 'model' in start],
        [null, null, true, true])
    }

    /* ══════════ E. tier-state 通道缺失（?tier-bare 实例）→ 台账照记、无档位 ══════════ */
    {
      const SID = 'tl-e-bare'
      // 真实注册表里有确认（证明 bare 实例读的是自己的空通道，不是共享注册表）
      tierState.recordConfirmedTier(SID, 'deep', { provider: 'magpie', model: 'zhipu/glm-5.3' })
      const ctx = makeGateCtx()
      const dispose = gateBare.installConcurrencyGate(ctx, { now: () => T0 })
      ctx.emit('subagent/start', { runId: 'r-e1', parentSessionId: SID, id: 'child-e1' })
      ctx.emit('subagent/end', { runId: 'r-e1', parentSessionId: SID, id: 'child-e1', stopReason: 'completed' })
      dispose()
      gateBare.resetConcurrencyConfirmation()
      const starts = parseLedger(SID).filter((r) => r?.kind === 'start')
      check('[TIER-LEDGER] E1 tier-state 通道缺失 → start 行照落、tier/model null（真实注册表有确认也不显示）',
        [starts.length, starts[0]?.tier, starts[0]?.model], [1, null, null])
      const gateR = await import('../lib/gate.mjs?tier-ledger-replay-e')
      const row = gateR.readLedgerSnapshotByKey(SID)?.agents?.[0]
      check('[TIER-LEDGER] E2 通道缺失行重放：形状与旧格式一致（无 tier/model 键）',
        [row?.id, row?.status, row !== undefined && !('tier' in row), row !== undefined && !('model' in row)],
        ['child-e1', 'completed', true, true])
      tierState.clearConfirmedTier(SID)
    }

    /* ══════════ F. 脏值防御：tier/model 脏值 → null（不透传、不抛错）══════════ */
    {
      const SID = 'tl-f-dirty'
      const dir = sessionDirOf(SID)
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(ledgerPathOf(SID), [
        JSON.stringify({ kind: 'start', agentId: 'child-f1', runId: 'r-f1', name: '丁代理', createdAt: 5, sessionKey: SID, tier: 123, model: { evil: true } }),
        JSON.stringify({ kind: 'start', agentId: 'child-f2', runId: 'r-f2', name: '戊代理', createdAt: 6, sessionKey: SID, tier: '', model: 0 }),
        'not-json-at-all',
        JSON.stringify({ kind: 'end', agentId: 'ghost', runId: 'r-ghost', endedAt: 9, stopReason: 'completed', sessionKey: SID }),
      ].join('\n') + '\n', 'utf8')
      const gateR = await import('../lib/gate.mjs?tier-ledger-replay-f')
      const snap = gateR.readLedgerSnapshotByKey(SID)
      const rows = snap?.agents ?? []
      check('[TIER-LEDGER] F1 脏行防御不变：数字/对象/空串 tier 与对象 model 全归 null → 键级缺席；坏行与孤儿 end 照旧丢弃',
        [rows.length, rows.every((row) => !('tier' in row) && !('model' in row)), rows.map((row) => row.id)],
        [2, true, ['child-f1', 'child-f2']])
      // 快照冻结与既有契约一致（引用稳定由 [59] A-05 守护，这里只验冻结形状不破）
      check('[TIER-LEDGER] F2 快照仍冻结（agents 与快照对象）',
        [Object.isFrozen(snap), Object.isFrozen(snap.agents)], [true, true])
    }

    /* ══════════ G. 旧文件 + 新写入共存（同会话先后两代格式）══════════ */
    {
      const SID = 'tl-g-mixed'
      const dir = sessionDirOf(SID)
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(ledgerPathOf(SID), JSON.stringify({ kind: 'start', agentId: 'old', runId: 'r-old', name: '旧格式', createdAt: 1, sessionKey: SID }) + '\n', 'utf8')
      tierState.recordConfirmedTier(SID, 'deep', { provider: 'magpie', model: 'zhipu/glm-5.3' })
      const ctx = makeGateCtx()
      const dispose = gate.installConcurrencyGate(ctx, { now: () => T0 })
      ctx.emit('subagent/start', { runId: 'r-new', parentSessionId: SID, id: 'new-agent', name: '新格式' })
      dispose()
      gate.resetConcurrencyConfirmation()
      const gateR = await import('../lib/gate.mjs?tier-ledger-replay-g')
      const rows = gateR.readLedgerSnapshotByKey(SID)?.agents ?? []
      const oldRow = rows.find((row) => row.id === 'old')
      const newRow = rows.find((row) => row.id === 'new-agent')
      check('[TIER-LEDGER] G1 旧行不带档位键、新行带（同一快照两代格式共存）',
        [oldRow !== undefined && !('tier' in oldRow), newRow?.tier, newRow?.model],
        [true, 'deep', 'zhipu/glm-5.3'])
      check('[TIER-LEDGER] G2 落盘行数 = 1 旧 + 1 新 start（追加式不重写历史）',
        parseLedger(SID).filter((row) => row?.kind === 'start').length, 2)
      tierState.clearConfirmedTier(SID)
    }

    /* ══════════ H. notice.mjs：档位句 / 原文案不变 ══════════ */
    {
      // H1 有确认档位 → 追加一句；原文案前缀保留
      const SID = 'tl-h1'
      tierState.__resetTierState()
      tierState.recordConfirmedTier(SID, 'cheap', { provider: 'magpie', model: 'auto/deepseek-flash' })
      const byEvent = new Map()
      const ctx = {
        on(event, fn) { if (!byEvent.has(event)) byEvent.set(event, []); byEvent.get(event).push(fn); return () => {} },
        get() { return undefined },
        logger: { warn() {} },
      }
      notice.installPostExecuteNotice(ctx)
      const post = (byEvent.get('tools/post-execute') ?? [])[0]
      const decision = await post(makeExec(makeAgent(SID)), { content: [] }, async () => ({ kind: 'accept' }))
      const text = noticeTextOf(decision)
      check('[TIER-LEDGER] H1 有确认档位 → 提示含「本次档位：便宜快速档（magpie/auto/deepseek-flash）」',
        [text.includes('；本次档位：便宜快速档（magpie/auto/deepseek-flash）'), text.includes('子代理路由：')],
        [true, true])

      // H2 无确认 → 文案与改造前逐字相同（快照信封外壳 + 原文案正文）
      const agentH2 = makeAgent('tl-h2-never')
      tierState.clearConfirmedTier('tl-h2-never')
      const decision2 = await post(makeExec(agentH2), { content: [] }, async () => ({ kind: 'accept' }))
      check('[TIER-LEDGER] H2 无确认档位 → 文案逐字等于原文案（一个字符都不多）',
        noticeTextOf(decision2),
        '<system-reminder>\n子代理路由：magpie/auto/deepseek-flash（继承主代理）；Team 不可用\n</system-reminder>')

      // H3 过期确认 → 同样原文案（3 小时前记录，默认 TTL 2 小时）
      tierState.recordConfirmedTier('tl-h3', 'deep', { provider: 'magpie', model: 'zhipu/glm-5.3' }, Date.now() - 3 * 60 * 60 * 1000)
      const decision3 = await post(makeExec(makeAgent('tl-h3')), { content: [] }, async () => ({ kind: 'accept' }))
      check('[TIER-LEDGER] H3 过期确认 → 文案仍是原文案（过期不显示）',
        noticeTextOf(decision3),
        '<system-reminder>\n子代理路由：magpie/auto/deepseek-flash（继承主代理）；Team 不可用\n</system-reminder>')

      // H4 custom 档 → 诚实标 custom
      tierState.recordConfirmedTier('tl-h4', 'custom', { provider: 'magpie', model: 'auto/balanced-x' })
      const decision4 = await post(makeExec(makeAgent('tl-h4')), { content: [] }, async () => ({ kind: 'accept' }))
      check('[TIER-LEDGER] H4 custom 档 → 「本次档位：custom（…）」（不臆造档位名）',
        noticeTextOf(decision4).includes('；本次档位：custom（magpie/auto/balanced-x）'), true)

      // H5 effort 路由 → formatRoute 同款格式
      // W4-08（跨工位）：生产形状是 effort（tier-policy.routeOf 返回 out.effort），本用例暂用
      // 旧形状 reasoningEffort（formatRoute 只认它）。改回生产形状要求 notice.mjs 的
      // tierSentenceOf 先做 effort→reasoningEffort 映射（审计 W4-11，L2 工位）；对方未修时
      // 改本行会制造「真实缺陷假红」。执行顺序见 L3 报告「W4-08 跨工位协同」。
      tierState.recordConfirmedTier('tl-h5', 'deep', { provider: 'magpie', model: 'zhipu/glm-5.3', reasoningEffort: 'high' })
      const decision5 = await post(makeExec(makeAgent('tl-h5')), { content: [] }, async () => ({ kind: 'accept' }))
      check('[TIER-LEDGER] H5 档位路由带 effort → 与 formatRoute 同款（… / effort=high）',
        noticeTextOf(decision5).includes('；本次档位：深度档（magpie/zhipu/glm-5.3 / effort=high）'), true)

      // H6 档位名与 tier-policy 标签同源（deep 逐字 = 深度档）
      tierState.recordConfirmedTier('tl-h6', 'deep', { provider: 'magpie', model: 'zhipu/glm-5.3' })
      const decision6 = await post(makeExec(makeAgent('tl-h6')), { content: [] }, async () => ({ kind: 'accept' }))
      check('[TIER-LEDGER] H6 档位标签取自 TIER_LABELS（深度档）',
        noticeTextOf(decision6).includes('；本次档位：' + TIER_LABELS.deep + '（'), true)

      // H7 去重语义不破：无档位文案恒定 → 第二次不发提示（去重键是 session 对象，须复用 H2 的 agent）
      const decision7 = await post(makeExec(agentH2), { content: [] }, async () => ({ kind: 'accept' }))
      check('[TIER-LEDGER] H7 无档位第二次委派 → 去重命中不发提示（既有契约不变）',
        decision7?.additionalContexts ?? [], [])

      // H8 文案随档位变化 → 变化后重新发提示（去重只挡相同文案；同 agent 对象）
      tierState.recordConfirmedTier('tl-h2-never', 'standard', { provider: 'magpie', model: 'auto/balanced-x' })
      const decision8 = await post(makeExec(agentH2), { content: [] }, async () => ({ kind: 'accept' }))
      check('[TIER-LEDGER] H8 出现档位 → 文案变化 → 新提示发出（含标准档句）',
        noticeTextOf(decision8).includes('；本次档位：标准档（magpie/auto/balanced-x）'), true)
    }

    /* ══════════ I. notice.mjs：tier-state 通道缺失（?tier-bare）→ 原文案 ══════════ */
    {
      const byEvent = new Map()
      const ctx = {
        on(event, fn) { if (!byEvent.has(event)) byEvent.set(event, []); byEvent.get(event).push(fn); return () => {} },
        get() { return undefined },
        logger: { warn() {} },
      }
      noticeBare.installPostExecuteNotice(ctx)
      const post = (byEvent.get('tools/post-execute') ?? [])[0]
      tierState.recordConfirmedTier('tl-i-bare', 'deep', { provider: 'magpie', model: 'zhipu/glm-5.3' })
      const decision = await post(makeExec(makeAgent('tl-i-bare')), { content: [] }, async () => ({ kind: 'accept' }))
      check('[TIER-LEDGER] I1 tier-state 通道缺失 → 文案逐字等于原文案（真实注册表有确认也不显示）',
        noticeTextOf(decision),
        '<system-reminder>\n子代理路由：magpie/auto/deepseek-flash（继承主代理）；Team 不可用\n</system-reminder>')
      tierState.clearConfirmedTier('tl-i-bare')
    }

    /* ══════════ J. 台账标签跨文件一致性（messages.tierLabel ↔ tier-policy）══════════ */
    check('[TIER-LEDGER] J1 messages.tierLabel 三档与 tier-policy.TIER_LABELS 逐字同源',
      [tierLabel('deep'), tierLabel('standard'), tierLabel('cheap')],
      [TIER_LABELS.deep, TIER_LABELS.standard, TIER_LABELS.cheap])

    /* ══════════ M. NEW-1 残留：串行/单路计划 → fail-closed 下调既有并发确认 ══════════ */
    {
      gate.resetConcurrencyConfirmation()
      const listenersM = new Map()
      const ctxM = {
        on(event, fn) {
          if (!listenersM.has(event)) listenersM.set(event, [])
          listenersM.get(event).push(fn)
          return () => {}
        },
        emit(event, ...args) {
          let out
          for (const fn of [...(listenersM.get(event) ?? [])]) out = fn(...args)
          return out
        },
        logger: { warn() {}, debug() {} },
      }
      const disposeM = gate.installConcurrencyGate(ctxM, { now: () => 1000 })
      const agentM = { session: { id: 'tl-m-new1' } }
      gate.markConcurrencyConfirmed(agentM, 8)
      check('[TIER-LEDGER] M1 先确认 8 路 → 上限 8', gate.confirmedConcurrencyLimit(agentM), 8)
      // 模拟第 1 路已在跑（闸判据：本轮在跑 + 在途）
      ctxM.emit('subagent/start', { runId: 'r-m1', parentSessionId: 'tl-m-new1', id: 'c-m1', name: '甲' })
      const execM = { name: 'subagent', agent: agentM, arguments: {} }
      const dispatch = async () => {
        let blocked
        try { await ctxM.emit('tools/execute', execM, async () => ({ ok: true })) } catch (error) { blocked = String(error?.message ?? error) }
        return blocked
      }
      check('[TIER-LEDGER] M2 旧行为：8 路上限 + 1 路在跑 → 第 2 路放行（1 < 8）', await dispatch(), undefined)

      // 串行计划落下 → fail-closed 下调到 1 路（旧实现无此入口，既有 8 路授权继续放行）
      const down = gate.downscaleConcurrencyConfirmation(agentM, 1)
      check('[TIER-LEDGER] M3 下调返回 {downscaled:true, from:8, to:1}', [down.downscaled, down.from, down.to], [true, 8, 1])
      check('[TIER-LEDGER] M4 下调后上限 = 1，且仍算「本轮已确认」',
        [gate.confirmedConcurrencyLimit(agentM), gate.isConcurrencyConfirmed(agentM)], [1, true])
      const blocked = await dispatch()
      check('[TIER-LEDGER] M5 下调后第 2 路被拦（文案：本轮已确认的并发上限是 1 路）',
        [typeof blocked === 'string', String(blocked).includes('本轮已确认的并发上限是 1 路')], [true, true])
      check('[TIER-LEDGER] M6 只降不升：下调(8) 不放大授权（仍 1）',
        [gate.downscaleConcurrencyConfirmation(agentM, 8).downscaled, gate.confirmedConcurrencyLimit(agentM)], [false, 1])
      check('[TIER-LEDGER] M7 无确认记录 → no-op（不虚报）',
        gate.downscaleConcurrencyConfirmation({ session: { id: 'tl-m-none' } }, 1).downscaled, false)
      disposeM()

      // ── M8 端到端（NEW-1 残留闭环）：先 8 路确认 → exit_plan_mode 提交「改为串行执行」
      //    → 实际授权收紧到 1 路，且闸按 1 路锁第 2 路（plan-gate.mjs 串行分支调用
      //    gate.downscaleConcurrencyConfirmation；cross-lane 2 行改动由 lead 授权）。
      const gateDefault = await import('../lib/gate.mjs')   // 与 plan-gate 内部 import 同一实例
      const planGate = await import('../lib/plan-gate.mjs')
      gateDefault.resetConcurrencyConfirmation()
      planGate.__resetPlanGate()
      const planListeners = new Map()
      const ctxPlan = {
        on(event, fn) {
          if (!planListeners.has(event)) planListeners.set(event, [])
          planListeners.get(event).push(fn)
          return () => {}
        },
        logger: { warn() {}, debug() {} },
      }
      const disposePlan = planGate.installPlanGate(ctxPlan, { now: () => 1000 })
      const agentE2E = { session: { id: 'tl-m-new1-e2e' } }
      gateDefault.markConcurrencyConfirmed(agentE2E, 8)
      check('[TIER-LEDGER] M8a 前置：已确认 8 路', gateDefault.confirmedConcurrencyLimit(agentE2E), 8)
      const exitExec = { name: 'exit_plan_mode', agent: agentE2E, arguments: { plan: '改为串行执行：逐个工位顺序处理' } }
      const planListener = (planListeners.get('tools/execute') ?? [])[0]
      await planListener(exitExec, async () => ({ approved: true }))
      check('[TIER-LEDGER] M8b 串行计划后授权收紧到 1 路（未接线时仍 8）',
        gateDefault.confirmedConcurrencyLimit(agentE2E), 1)
      check('[TIER-LEDGER] M8c 计划批准记录 lanes=1 / lanesSource=serial',
        (() => { const approval = planGate.readPlanApproval(agentE2E, 1000); return [approval?.lanes, approval?.lanesSource] })(),
        [1, 'serial'])

      // 闸行为：1 路在跑 → 第 2 路必须被拦（上限 1 路）
      const gateListenersE2E = new Map()
      const ctxGateE2E = {
        on(event, fn) {
          if (!gateListenersE2E.has(event)) gateListenersE2E.set(event, [])
          gateListenersE2E.get(event).push(fn)
          return () => {}
        },
        emit(event, ...args) {
          let out
          for (const fn of [...(gateListenersE2E.get(event) ?? [])]) out = fn(...args)
          return out
        },
        logger: { warn() {}, debug() {} },
      }
      const disposeGateE2E = gateDefault.installConcurrencyGate(ctxGateE2E, { now: () => 1000 })
      ctxGateE2E.emit('subagent/start', { runId: 'r-e2e', parentSessionId: 'tl-m-new1-e2e', id: 'c-e2e', name: '乙' })
      let blockedE2E
      try {
        await ctxGateE2E.emit('tools/execute', { name: 'subagent', agent: agentE2E, arguments: {} }, async () => ({ ok: true }))
      } catch (error) { blockedE2E = String(error?.message ?? error) }
      check('[TIER-LEDGER] M8d 闸按 1 路锁第 2 路（文案「本轮已确认的并发上限是 1 路」）',
        [typeof blockedE2E === 'string', String(blockedE2E).includes('本轮已确认的并发上限是 1 路')],
        [true, true])
      disposeGateE2E()
      disposePlan()
      planGate.__resetPlanGate()
      gateDefault.resetConcurrencyConfirmation()
      gate.resetConcurrencyConfirmation()
    }

    /* ══════════ L. W4-22：tier-state Map 容量上限与周期清扫 ══════════ */
    {
      tierState.__resetTierState()
      for (let index = 0; index < 600; index += 1) tierState.recordConfirmedTier('tl-l-cap-' + index, 'deep', { provider: 'p', model: 'm' }, 1000)
      check('[TIER-LEDGER] L1 容量上限 512：会话键数被限界（旧实现 600）',
        tierState.__tierStateSessionCount(), 512)
      check('[TIER-LEDGER] L2 容量上限 FIFO：最旧被淘汰、最新保留',
        [tierState.readConfirmedTier('tl-l-cap-0', 1001), tierState.readConfirmedTier('tl-l-cap-599', 1001) !== undefined],
        [undefined, true])

      tierState.__resetTierState()
      tierState.recordConfirmedTier('tl-l-stale', 'deep', { provider: 'p', model: 'm' }, 0)
      const TEN_HOURS = 10 * 60 * 60 * 1000
      for (let index = 0; index < 127; index += 1) tierState.recordConfirmedTier('tl-l-fresh-' + index, 'deep', { provider: 'p', model: 'm' }, TEN_HOURS)
      check('[TIER-LEDGER] L3 第 128 次写触发全量清扫：过期会话键被真正删除（计数 127 而非 128）',
        tierState.__tierStateSessionCount(), 127)
      check('[TIER-LEDGER] L4 清扫不影响未过期项',
        tierState.readConfirmedTier('tl-l-fresh-0', TEN_HOURS + 1) !== undefined, true)
      tierState.__resetTierState()
    }

    /* ══════════ K. W7-001：reset 同步清磁盘纪元（跨进程幂等根因）══════════ */
    {
      const K1 = 'tl-w7001-single'
      gate.resetConcurrencyConfirmation()
      const ctxK = makeGateCtx()
      let nowK = 1000
      const disposeK = gate.installConcurrencyGate(ctxK, { now: () => nowK })
      gate.markConcurrencyConfirmed({ session: { id: K1 } }, 2)
      check('[TIER-LEDGER] K1a 首次确认 seq=1',
        gate.readConfirmationEpoch({ session: { id: K1 } }), { epochTime: 1000, seq: 1 })
      check('[TIER-LEDGER] K1b 纪元已落盘',
        gate.readConfirmationEpochFromDisk(K1), { epochTime: 1000, seq: 1 })

      gate.resetConcurrencyConfirmation({ session: { id: K1 } })
      check('[TIER-LEDGER] K1c 单会话 reset 后磁盘纪元一并作废（旧实现仍返回旧纪元 → 跨进程续写 seq）',
        gate.readConfirmationEpochFromDisk(K1), undefined)
      const epochRows = fs.readFileSync(path.join(sessionDirOf(K1), 'epochs.jsonl'), 'utf8')
        .split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line))
      check('[TIER-LEDGER] K1d reset 以 append-only 墓碑行落盘（不删历史：原 confirm 行仍在）',
        [epochRows.some((row) => row.kind === 'confirm' && row.epochTime === 1000 && row.seq === 1),
          epochRows.some((row) => row.kind === 'reset')],
        [true, true])

      nowK = 2000
      gate.markConcurrencyConfirmed({ session: { id: K1 } }, 2)
      check('[TIER-LEDGER] K1e reset 后再确认从 seq=1 起算（旧实现读盘续写成 seq=2）',
        gate.readConfirmationEpoch({ session: { id: K1 } }), { epochTime: 2000, seq: 1 })

      // K2 跨进程二跑：同一 DSH_TP_HOME、固定会话键，两次独立进程都必须 seq=1
      // （W7-001 的原始症状：test.mjs 同 HOME 二跑 10 红 / test-client 3 红）
      const { execFileSync } = await import('node:child_process')
      const childDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tier-ledger-w7001-'))
      const childPath = path.join(childDir, 'epoch-child.mjs')
      const gateUrl = pathToFileURL(path.join(process.cwd(), 'lib', 'gate.mjs')).href
      fs.writeFileSync(childPath, [
        'const gate = await import(' + JSON.stringify(gateUrl) + ')',
        'const t = Number(process.argv[2])',
        'gate.resetConcurrencyConfirmation()',
        'gate.installConcurrencyGate({ on() { return () => {} }, logger: { warn() {}, debug() {} } }, { now: () => t })',
        "gate.markConcurrencyConfirmed({ session: { id: 'w7001-fixed-key' } }, 2)",
        "process.stdout.write(JSON.stringify(gate.readConfirmationEpoch({ session: { id: 'w7001-fixed-key' } })))",
        '',
      ].join('\n'), 'utf8')
      const runChild = (t) => JSON.parse(execFileSync(process.execPath, [childPath, String(t)], {
        encoding: 'utf8',
        env: { ...process.env, DSH_TP_HOME: home },
      }))
      const run1 = runChild(1000)
      const run2 = runChild(2000)
      check('[TIER-LEDGER] K2 同 HOME 两进程（固定键）各自 seq=1（旧实现第二跑 seq=2）',
        [run1, run2], [{ epochTime: 1000, seq: 1 }, { epochTime: 2000, seq: 1 }])
      fs.rmSync(childDir, { recursive: true, force: true })

      // K3 语义边界：整体 reset 只作废「写侧续写基线」，磁盘只读事实仍可读
      // （A-19「时钟回拨后重启读回最后一条有效行」契约不得回退）
      const K3 = 'tl-w7001-read-after-global-reset'
      const dirK3 = sessionDirOf(K3)
      fs.mkdirSync(dirK3, { recursive: true })
      fs.writeFileSync(path.join(dirK3, 'epochs.jsonl'), [
        JSON.stringify({ kind: 'confirm', epochTime: 5000, seq: 1, at: 5000, sessionKey: K3 }),
        JSON.stringify({ kind: 'decision', epochTime: 1000, seq: 2, at: 1000, sessionKey: K3 }),
        '',
      ].join('\n'), 'utf8')
      gate.resetConcurrencyConfirmation()
      check('[TIER-LEDGER] K3 整体 reset 后磁盘只读事实仍可读（A-19 契约不回退）',
        gate.readConfirmationEpochFromDisk(K3), { epochTime: 1000, seq: 2 })
      disposeK()
    }
  } finally {
    if (savedHome === undefined) delete process.env.DSH_TP_HOME
    else process.env.DSH_TP_HOME = savedHome
    try { tierState.__resetTierState() } catch { /* 已清 */ }
    try { gate.resetConcurrencyConfirmation() } catch { /* 已清 */ }
    try { gateBare.resetConcurrencyConfirmation() } catch { /* 已清 */ }
  }
}

try {
  await main()
} finally {
  // 磁盘卫生：临时 home 与钩子目录全删（绝不留下任何测试痕迹）
  for (const dir of [home, hookDir]) {
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* 清理失败忽略 */ }
  }
  // 崩溃也要看全貌：main 抛错时已跑过的断言照样汇总（失败不能被异常吞掉）。
  const total = passed + failures.length
  if (failures.length > 0) {
    console.error(`❌ tier-ledger 测试失败：${passed}/${total} 通过，${failures.length} 条失败\n`)
    for (const { label, error } of failures) {
      console.error(' - ' + label)
      console.error('   ' + String(error && error.message ? error.message : error).split('\n').join('\n   '))
    }
    process.exitCode = 1
  } else {
    console.log(`✅ tier-ledger 测试通过：${passed} 条断言，0 失败`)
  }
}
