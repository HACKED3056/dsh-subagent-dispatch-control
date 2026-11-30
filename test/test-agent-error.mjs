#!/usr/bin/env node
/**
 * test-agent-error.mjs —— v13 agent/error 捕获（台账 error 行 + 面板报错确切化）。
 *
 * 覆盖四层：
 *   A. 端到端磁盘链路（真实 gate 实例 + fake ctx.on 捕获事件 + DSH_TP_HOME 重定向）：
 *      subagent/start → agent/error → ledger.jsonl 出现 kind:'error' 行
 *      （字段齐备 / message 截断 200 / 失败静默 / 落盘目录正确）；
 *   B. applyLedgerEvent 重建语义（gate.__test 透传，纯函数、不落盘）：
 *      errorAt / stopReason / errorMessage / 不设 endedAt / 孤儿 / 脏行 / 幂等 / 撞号；
 *   C. 快照形状：errorAt 可选字段（null 不挂键）；旧格式行（无 errorAt）行为逐字不变；
 *   D. client 侧：ledgerStatusOf 保留 errorAt / durationOf errorAt 固定时长 /
 *      agentRowStateOf errorAt 显示（报错）。
 *
 * 磁盘卫生：DSH_TP_HOME 重定向到 mkdtemp 临时目录，绝不写真实 ~/.dsh。
 * 运行：cd 02-team-preflight && node test/test-agent-error.mjs
 */

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { makeGateCtx, createDiskHelpers, createFreshGate } from './test-harness.mjs'

let passed = 0
let failed = 0
function check(label, actual, expected) {
  try {
    assert.deepEqual(actual, expected)
    passed += 1
    console.log('  ✓ ' + label)
  } catch (error) {
    failed += 1
    console.log('  ✗ ' + label)
    console.log('      实际: ' + JSON.stringify(actual))
    console.log('      期望: ' + JSON.stringify(expected))
  }
}
function ok(label, value) { check(label, Boolean(value), true) }

/* ── 磁盘隔离（必须在 import gate.mjs 之前设置 DSH_TP_HOME）── */
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-error-home-'))
process.env.DSH_TP_HOME = home
const { sessionDirOf, ledgerPathOf, parseLedger } = createDiskHelpers(home)

/** 台账文件逐行解析（坏行 → null）。 */

/** 最小 gate 宿主 ctx（on/emit 收发 + 静音 logger；与 test-client 同款）。 */

const T0 = 1700000000000

// 每个用例独立 ?query 实例（gate 是模块级状态，隔离互不污染）
let caseSeq = 0
const freshGate = createFreshGate('agent-error')

console.log('\n[A] 端到端磁盘链路：subagent/start → agent/error → ledger.jsonl kind:error')
{
  const gate = await freshGate()
  const SID = 'ae-a-main'
  const ctx = makeGateCtx()
  // 生产时序对齐：agent/error 记账用 Date.now()（任务书口径），闸时钟同用真实时间 →
  // start < error < end 单调（冻结测试时钟会造出「end 早于 error」的非生产时序）。
  const dispose = gate.installConcurrencyGate(ctx, { diskRevalidateMs: 0 })
  ctx.emit('subagent/start', { runId: 'r-a1', parentSessionId: SID, id: 'child-a1', name: '甲代理', provider: 'magpie' })
  const errorObj = new Error('boom-' + 'x'.repeat(500))
  ctx.emit('agent/error', { agent: { session: { id: 'child-a1' } }, turn: 2, step: 5, error: errorObj })

  const lines = parseLedger(SID)
  const errLine = lines.find((row) => row?.kind === 'error')
  ok('A1 ledger.jsonl 出现 kind:error 行', errLine !== undefined)
  check('A2 error 行字段齐备（kind/agentId/runId/at/sessionKey）',
    [errLine?.kind, errLine?.agentId, errLine?.runId, typeof errLine?.at === 'number' && Number.isFinite(errLine?.at), errLine?.sessionKey],
    ['error', 'child-a1', 'r-a1', true, SID])
  check('A3 error 行 message = error.message 截断 200 字符',
    [typeof errLine?.message === 'string', errLine?.message?.length, errLine?.message?.startsWith('boom-')],
    [true, 200, true])
  check('A4 error 行落在**发起方**会话目录（start 行同目录同文件）',
    [lines.some((row) => row?.kind === 'start' && row?.runId === 'r-a1'), lines.some((row) => row?.kind === 'error')],
    [true, true])

  // 快照（本进程内存 + 磁盘一致）：status=error、errorAt 可选字段出现、endedAt 仍 null
  const snap = gate.readLedgerSnapshotByKey(SID)
  const row = snap?.agents?.[0]
  check('A5 快照行 status=error（未收场但已报错，不再是 running）',
    [row?.status, row?.endedAt], ['error', null])
  ok('A6 快照行带 errorAt（可选字段出现，值为 error 行的 at）', typeof row?.errorAt === 'number' && row.errorAt === errLine?.at)

  // end 之后收场：stopReason 由 end 行定（completed 压过报错？不——end 在后，endedAt 落定，
  // stopReason 由 end 行写入；error 行不回改 endedAt）
  ctx.emit('subagent/end', { runId: 'r-a1', parentSessionId: SID, id: 'child-a1', stopReason: 'completed' })
  const row2 = gate.readLedgerSnapshotByKey(SID)?.agents?.[0]
  check('A7 error 后正常 end → 收场 completed（end 行 stopReason 落定，生产单调时序）',
    [row2?.status, row2?.endedAt !== null], ['completed', true])
  check('A8 end 后快照行 errorAt 仍在（报错历史不丢；errorMessage 不出快照，属内存行字段）',
    [typeof row2?.errorAt === 'number', row2 !== undefined && !('errorMessage' in row2)], [true, true])

  dispose()
  gate.resetConcurrencyConfirmation()
}

{
  // 无 subagent/end 的纯报错（宿主重启 / 事件丢失场景）——v13 要解决的核心：
  const gate = await freshGate()
  const SID = 'ae-a-noend'
  const ctx = makeGateCtx()
  const dispose = gate.installConcurrencyGate(ctx, { now: () => T0, diskRevalidateMs: 0 })
  ctx.emit('subagent/start', { runId: 'r-b1', parentSessionId: SID, id: 'child-b1', name: '乙代理' })
  ctx.emit('agent/error', { agent: { session: { id: 'child-b1' } }, error: 'plain string error' })
  const row = gate.readLedgerSnapshotByKey(SID)?.agents?.[0]
  check('A9 无 end 的报错 → status=error + errorAt 有值 + endedAt=null（不再疑似中断）',
    [row?.status, typeof row?.errorAt === 'number', row?.endedAt], ['error', true, null])
  check('A10 字符串 error → message 原样（≤200 不截）',
    [gate.__test !== undefined, parseLedger(SID).find((row2) => row2?.kind === 'error')?.message], [true, 'plain string error'])
  dispose()
  gate.resetConcurrencyConfirmation()
}

{
  // 反查不上 → 不记账（无 start / 已 end / 拿不到 childSessionId）
  const gate = await freshGate()
  const SID = 'ae-a-ghost'
  const ctx = makeGateCtx()
  const dispose = gate.installConcurrencyGate(ctx, { now: () => T0, diskRevalidateMs: 0 })
  ctx.emit('agent/error', { agent: { session: { id: 'ghost-child' } }, error: 'no start' })
  ctx.emit('agent/error', { agent: {}, error: 'no session' })
  ctx.emit('agent/error', { error: 'no agent' })
  check('A11 反查不上（无 start / 无 session.id / 无 agent）→ 不落任何 error 行',
    parseLedger(SID).filter((row) => row?.kind === 'error').length, 0)
  ok('A12 ghost 会话目录不创建（无落点不建目录）', fs.existsSync(sessionDirOf(SID)) === false)

  // start → end → 迟到 error：反查表已清，不记
  ctx.emit('subagent/start', { runId: 'r-c1', parentSessionId: SID, id: 'child-c1' })
  ctx.emit('subagent/end', { runId: 'r-c1', parentSessionId: SID, id: 'child-c1', stopReason: 'completed' })
  const before = parseLedger(SID).length
  ctx.emit('agent/error', { agent: { session: { id: 'child-c1' } }, error: 'late' })
  check('A13 end 后迟到 error → 反查已清，不再追加 error 行',
    [parseLedger(SID).length, parseLedger(SID).some((row) => row?.kind === 'error')], [before, false])
  dispose()
  gate.resetConcurrencyConfirmation()
}

{
  // 多 run 各自归位 + enabled:false 只关闸不关账
  const gate = await freshGate()
  const SID = 'ae-a-multi'
  const ctx = makeGateCtx()
  const dispose = gate.installConcurrencyGate(ctx, { now: () => T0, enabled: false, diskRevalidateMs: 0 })
  ctx.emit('subagent/start', { runId: 'r-m1', parentSessionId: SID, id: 'child-m1' })
  ctx.emit('subagent/start', { runId: 'r-m2', parentSessionId: SID, id: 'child-m2' })
  ctx.emit('agent/error', { agent: { session: { id: 'child-m2' } }, error: 'm2 broke' })
  const lines = parseLedger(SID)
  const errs = lines.filter((row) => row?.kind === 'error')
  check('A14 enabled:false 仍记账（记录设施与闸解耦）；只记被报错的那一路',
    [errs.length, errs[0]?.runId, errs[0]?.agentId], [1, 'r-m2', 'child-m2'])
  dispose()
  gate.resetConcurrencyConfirmation()
}

{
  // 独立 parent 会话各自的目录
  const gate = await freshGate()
  const ctx = makeGateCtx()
  const dispose = gate.installConcurrencyGate(ctx, { now: () => T0, diskRevalidateMs: 0 })
  ctx.emit('subagent/start', { runId: 'r-p1', parentSessionId: 'ae-a-par1', id: 'child-p1' })
  ctx.emit('subagent/start', { runId: 'r-p2', parentSessionId: 'ae-a-par2', id: 'child-p2' })
  ctx.emit('agent/error', { agent: { session: { id: 'child-p1' } }, error: 'p1 error' })
  ctx.emit('agent/error', { agent: { session: { id: 'child-p2' } }, error: 'p2 error' })
  const e1 = parseLedger('ae-a-par1').find((row) => row?.kind === 'error')
  const e2 = parseLedger('ae-a-par2').find((row) => row?.kind === 'error')
  check('A15 两个 parent 会话的 error 行各落各的目录、各带各的 runId',
    [[e1?.runId, e1?.sessionKey], [e2?.runId, e2?.sessionKey]],
    [['r-p1', 'ae-a-par1'], ['r-p2', 'ae-a-par2']])
  dispose()
  gate.resetConcurrencyConfirmation()
}

console.log('\n[B] applyLedgerEvent 重建语义（gate.__test 透传；纯函数、不落盘）')
{
  const gate = await freshGate()
  const { applyLedgerEvent } = gate.__test
  ok('B0 gate.__test 导出 applyLedgerEvent（函数）', typeof applyLedgerEvent === 'function')

  // B1 常规：start → error → 三字段落位、endedAt 不动
  const runs1 = new Map()
  applyLedgerEvent(runs1, { kind: 'start', agentId: 'c1', runId: 'r1', name: '甲', createdAt: 100 })
  applyLedgerEvent(runs1, { kind: 'error', agentId: 'c1', runId: 'r1', at: 150, message: 'exploded', sessionKey: 's' })
  let row = runs1.get('r1')
  check('B1 start+error → errorAt=at / stopReason=error / errorMessage=message / endedAt 仍 null',
    [row.errorAt, row.stopReason, row.errorMessage, row.endedAt], [150, 'error', 'exploded', null])

  // B2 error 缺 at（脏行）→ 整行忽略（不臆造时刻）
  const runs2 = new Map()
  applyLedgerEvent(runs2, { kind: 'start', agentId: 'c2', runId: 'r2', createdAt: 100 })
  applyLedgerEvent(runs2, { kind: 'error', agentId: 'c2', runId: 'r2', message: 'no-at' })
  row = runs2.get('r2')
  check('B2 error 行缺 at → 忽略（errorAt null / stopReason 不改 / errorMessage null）',
    [row.errorAt, row.stopReason, row.errorMessage], [null, null, null])

  // B3 孤儿 error（start 缺失）→ 忽略
  const runs3 = new Map()
  applyLedgerEvent(runs3, { kind: 'error', agentId: 'cx', runId: 'rx', at: 10, message: 'orphan' })
  check('B3 孤儿 error（无 start）→ 不建行', runs3.size, 0)

  // B4 runId 撞号不同 agentId → 不串行
  const runs4 = new Map()
  applyLedgerEvent(runs4, { kind: 'start', agentId: 'c4', runId: 'r4', createdAt: 100 })
  applyLedgerEvent(runs4, { kind: 'error', agentId: 'other', runId: 'r4', at: 120, message: 'hijack' })
  row = runs4.get('r4')
  check('B4 runId 撞号、agentId 不符 → 忽略（防串行）',
    [row.errorAt, row.stopReason], [null, null])

  // B5 error 后 end → 收场落定，error 事实保留
  const runs5 = new Map()
  applyLedgerEvent(runs5, { kind: 'start', agentId: 'c5', runId: 'r5', createdAt: 100 })
  applyLedgerEvent(runs5, { kind: 'error', agentId: 'c5', runId: 'r5', at: 150, message: 'mid-crash' })
  applyLedgerEvent(runs5, { kind: 'end', agentId: 'c5', runId: 'r5', endedAt: 200, stopReason: 'completed' })
  row = runs5.get('r5')
  check('B5 error 后 end → endedAt/stopReason 由 end 定，errorAt/errorMessage 保留',
    [row.endedAt, row.stopReason, row.errorAt, row.errorMessage], [200, 'completed', 150, 'mid-crash'])

  // B6 end 后迟到 error → 不回改收场（error 只写 error 三字段）
  const runs6 = new Map()
  applyLedgerEvent(runs6, { kind: 'start', agentId: 'c6', runId: 'r6', createdAt: 100 })
  applyLedgerEvent(runs6, { kind: 'end', agentId: 'c6', runId: 'r6', endedAt: 200, stopReason: 'completed' })
  applyLedgerEvent(runs6, { kind: 'error', agentId: 'c6', runId: 'r6', at: 150, message: 'late' })
  row = runs6.get('r6')
  check('B6 end 后迟到 error → endedAt 不被回改；已收场 run 只补史不改收场判词（errorAt 照记）',
    [row.endedAt, row.stopReason, row.errorAt], [200, 'completed', 150])

  // B7 幂等：重复 error 按 append-only「最后写入者胜出」（不回退时刻，后到覆盖文案）
  const runs7 = new Map()
  applyLedgerEvent(runs7, { kind: 'start', agentId: 'c7', runId: 'r7', createdAt: 100 })
  applyLedgerEvent(runs7, { kind: 'error', agentId: 'c7', runId: 'r7', at: 150, message: 'first' })
  applyLedgerEvent(runs7, { kind: 'error', agentId: 'c7', runId: 'r7', at: 150, message: 'dupe' })
  applyLedgerEvent(runs7, { kind: 'error', agentId: 'c7', runId: 'r7', at: 120, message: 'older' })
  row = runs7.get('r7')
  check('B7 重复 error → 后到覆盖（append-only「最后写入者胜出」，errorAt=120 / message=older）',
    [row.errorAt, row.errorMessage], [120, 'older'])

  // B8 message 缺失/脏 → null；非对象/未知 kind/缺 agentId → 行忽略
  const runs8 = new Map()
  applyLedgerEvent(runs8, { kind: 'start', agentId: 'c8', runId: 'r8', createdAt: 100 })
  applyLedgerEvent(runs8, { kind: 'error', agentId: 'c8', runId: 'r8', at: 150 })
  applyLedgerEvent(runs8, { kind: 'error', agentId: 'c8', runId: 'r8', at: 160, message: 42 })
  row = runs8.get('r8')
  check('B8 message 缺失 / 非字符串 → null（不透传脏值）', row.errorMessage, null)
  const runs9 = new Map()
  applyLedgerEvent(runs9, 'not-an-object')
  applyLedgerEvent(runs9, { kind: 'interrupt' })
  applyLedgerEvent(runs9, { kind: 'error', runId: 'r9', at: 1, message: 'x' }) // 缺 agentId → 忽略
  check('B9 非对象 / 未知 kind / 缺 agentId → 全部忽略（runs 仍空）', runs9.size, 0)

  // B10 旧格式行（无 errorAt 概念）行为逐字不变
  const runs10 = new Map()
  applyLedgerEvent(runs10, { kind: 'start', agentId: 'c10', runId: 'r10', name: '旧甲', mode: null, createdAt: 5 })
  applyLedgerEvent(runs10, { kind: 'end', agentId: 'c10', runId: 'r10', endedAt: 15, stopReason: 'completed' })
  row = runs10.get('r10')
  check('B10 旧格式 start/end 重放 → 既有字段逐字不变（errorAt/errorMessage 为 null 初值）',
    [[row.runId, row.agentId, row.name, row.mode, row.createdAt, row.endedAt, row.stopReason],
      row.errorAt, row.errorMessage],
    [['r10', 'c10', '旧甲', null, 5, 15, 'completed'], null, null])
}

console.log('\n[C] 快照形状：errorAt 可选字段 + 旧格式不回归')
{
  const gate = await freshGate()
  const SID = 'ae-c-snap'
  const dir = sessionDirOf(SID)
  fs.mkdirSync(dir, { recursive: true })
  // 旧格式：只有 start/end（无 error 行、行内无 errorAt 概念）
  fs.writeFileSync(ledgerPathOf(SID), [
    JSON.stringify({ kind: 'start', agentId: 'old-1', runId: 'r-old', name: '旧代理', mode: null, createdAt: 5, sessionKey: SID }),
    JSON.stringify({ kind: 'end', agentId: 'old-1', runId: 'r-old', endedAt: 15, stopReason: 'completed', sessionKey: SID }),
  ].join('\n') + '\n', 'utf8')
  const gateR = await import('../lib/gate.mjs?agent-error-snap-old')
  const snap = gateR.readLedgerSnapshotByKey(SID)
  const row = snap?.agents?.[0]
  check('C1 旧格式快照行：status=completed，且 **不带** errorAt 键（null 不挂键）',
    [row?.status, row !== undefined && !('errorAt' in row)], ['completed', true])
  checkFnLike('C2 旧格式快照行既有字段逐字不变【变更 2026-11-28 启动恢复检查：stopReason 有值才挂键，end 行带 completed】', () => {
    assert.deepEqual(row, { id: 'old-1', name: '旧代理', mode: 'unknown', createdAt: 5, endedAt: 15, status: 'completed', stopReason: 'completed' })
  })

  // 旧格式 running（无 end 无 error）→ status=running、无 errorAt 键
  const SID2 = 'ae-c-snap-running'
  fs.mkdirSync(sessionDirOf(SID2), { recursive: true })
  fs.writeFileSync(ledgerPathOf(SID2), [
    JSON.stringify({ kind: 'start', agentId: 'old-2', runId: 'r-old2', createdAt: 5, sessionKey: SID2 }),
  ].join('\n') + '\n', 'utf8')
  const gateR2 = await import('../lib/gate.mjs?agent-error-snap-running')
  const row2 = gateR2.readLedgerSnapshotByKey(SID2)?.agents?.[0]
  check('C3 旧格式 running 快照行：status=running（不误判 error）且无 errorAt 键',
    [row2?.status, row2 !== undefined && !('errorAt' in row2)], ['running', true])

  // 磁盘 error 行（无 end）重建 → status=error + errorAt 键在
  const SID3 = 'ae-c-snap-err'
  fs.mkdirSync(sessionDirOf(SID3), { recursive: true })
  fs.writeFileSync(ledgerPathOf(SID3), [
    JSON.stringify({ kind: 'start', agentId: 'err-3', runId: 'r-err', createdAt: 5, sessionKey: SID3 }),
    JSON.stringify({ kind: 'error', agentId: 'err-3', runId: 'r-err', at: 9, message: 'disk crash', sessionKey: SID3 }),
  ].join('\n') + '\n', 'utf8')
  const gateR3 = await import('../lib/gate.mjs?agent-error-snap-err')
  const snap3 = gateR3.readLedgerSnapshotByKey(SID3)
  const row3 = snap3?.agents?.[0]
  check('C4 磁盘 error 行（重启后）重建 → status=error + errorAt=9 + endedAt=null',
    [row3?.status, row3?.errorAt, row3?.endedAt], ['error', 9, null])

  // 脏 error 行（at 缺失）→ 快照仍 running（不臆造）
  const SID4 = 'ae-c-snap-dirty'
  fs.mkdirSync(sessionDirOf(SID4), { recursive: true })
  fs.writeFileSync(ledgerPathOf(SID4), [
    JSON.stringify({ kind: 'start', agentId: 'd-4', runId: 'r-d', createdAt: 5, sessionKey: SID4 }),
    JSON.stringify({ kind: 'error', agentId: 'd-4', runId: 'r-d', message: 'no at', sessionKey: SID4 }),
    'not-json',
  ].join('\n') + '\n', 'utf8')
  const gateR4 = await import('../lib/gate.mjs?agent-error-snap-dirty')
  const row4 = gateR4.readLedgerSnapshotByKey(SID4)?.agents?.[0]
  check('C5 脏 error 行（缺 at）+ 坏行 → 跳过，快照行照旧 running 无 errorAt 键',
    [row4?.status, row4 !== undefined && !('errorAt' in row4)], ['running', true])
}
function checkFnLike(label, fn) {
  try { fn(); passed += 1; console.log('  ✓ ' + label) }
  catch (error) { failed += 1; console.log('  ✗ ' + label); console.log('      ' + error.message) }
}

console.log('\n[D] client 侧：ledgerStatusOf / durationOf / agentRowStateOf 的 errorAt')
{
  // client.js 是 window.__ModuleLoader__.load 形状 —— 与 test-client.mjs 同款替身加载
  const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const createElement = (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity).filter((c) => c !== null && c !== undefined) })
  const createPortal = (node) => ({ type: '__PORTAL__', props: {}, children: [node] })
  const requireFn = (name) => {
    if (name === 'react') return { createElement }
    if (name === 'react-dom') return { createPortal }
    throw new Error('unexpected require: ' + name)
  }
  globalThis.document = globalThis.document ?? {
    body: { __isBody: true },
    getElementById: () => null,
    createElement: () => ({ setAttribute() {}, remove() {}, textContent: '' }),
    head: { appendChild() {} },
  }
  let spec = null
  new Function('window', source)({ __ModuleLoader__: { load(input) { spec = input } } })
  const T = spec.factory(requireFn).__test
  const clearMem = () => T.clearLastRound()
  const catalogAgentOf = (id, createdAt, overrides = {}) => ({ id, createdAt, mode: 'continuable', name: '代理 ' + id, ...overrides })

  const E0 = 1795700000000
  const MIN = 60000
  const lrow = (id, createdAt, endedAt, status, errorAt) => ({
    id, name: id, mode: 'unknown', createdAt, endedAt, status,
    ...(errorAt === undefined ? {} : { errorAt }),
  })
  const lingering = { projectionValues: { subagentTiming: { settledMs: 0, active: { since: E0, through: E0 + 60000 } } } }

  // D1 ledgerStatusOf 保留 errorAt
  const kept = T.ledgerStatusOf({ epoch: null, agents: [
    lrow('e1', E0, null, 'error', E0 + 5 * MIN),
    lrow('e2', E0, E0 + MIN, 'completed'),
    lrow('e3', E0, null, 'running'),
  ] })
  check('D1 ledgerStatusOf 保留 errorAt（有限正数原样；无 errorAt 行 → null）',
    [kept.get('e1').errorAt, kept.get('e2').errorAt, kept.get('e3').errorAt],
    [E0 + 5 * MIN, null, null])

  // D2 errorAt 脏值 → null
  const dirty = T.ledgerStatusOf({ epoch: null, agents: [
    lrow('d1', E0, null, 'error', 0),
    lrow('d2', E0, null, 'error', '昨天'),
    lrow('d3', E0, null, 'error', Number.NaN),
  ] })
  check('D2 errorAt 脏值（0 / 非数 / NaN）→ null', [dirty.get('d1').errorAt, dirty.get('d2').errorAt, dirty.get('d3').errorAt], [null, null, null])

  // D3 durationOf：errorAt + createdAt 都有限 → 固定 errorAt - createdAt（优先于 endedAt）
  check('D3 durationOf：errorAt+createdAt → 固定时长（active 残留不再走字）',
    T.durationOf(lingering, E0 + 60 * MIN, { errorAt: E0 + 5 * MIN, createdAt: E0 }), 5 * MIN)
  check('D4 durationOf：errorAt 优先于 endedAt（两者都在取 errorAt 差）',
    T.durationOf(lingering, E0 + 60 * MIN, { errorAt: E0 + 2 * MIN, endedAt: E0 + 5 * MIN, createdAt: E0 }), 2 * MIN)
  check('D5 durationOf：errorAt < createdAt（脏序）→ 夹 0',
    T.durationOf(lingering, E0 + MIN, { errorAt: E0 - MIN, createdAt: E0 }), 0)
  check('D6 durationOf：errorAt 脏 / 缺 → 不走 errorAt 分支（回落 endedAt 固定 / 旧行为）',
    [T.durationOf(lingering, E0 + 30000, { errorAt: 0, createdAt: E0 }),
      T.durationOf(lingering, E0 + 30000, { errorAt: E0 + MIN }),
      T.durationOf(lingering, E0 + 30000, { errorAt: 'x', createdAt: E0 })],
    [30000, 30000, 30000])

  // D7 agentRowStateOf：error + errorAt（无 endedAt）→ ✕（报错）
  check('D7 agentRowStateOf：error + errorAt（endedAt=null）→ ✕（报错）+ tp-icon-error',
    T.agentRowStateOf(true, 'none', false, true, { status: 'error', endedAt: null, errorAt: E0 }),
    { icon: '✕', note: '（报错）', iconClass: 'tp-icon-error' })
  check('D8 agentRowStateOf：error + endedAt（无 errorAt）→ 旧行为不回归',
    T.agentRowStateOf(false, 'none', false, false, { status: 'error', endedAt: E0 }),
    { icon: '✕', note: '（报错）', iconClass: 'tp-icon-error' })
  check('D9 agentRowStateOf：error 但 endedAt/errorAt 都缺 → 不判（回落四态）',
    T.agentRowStateOf(true, 'none', false, false, { status: 'error', endedAt: null, errorAt: null }),
    { icon: '▸', note: '（正在运行）', iconClass: 'tp-icon-running' })
  check('D10 taskHealthOf：error + errorAt（无 endedAt）→ agent-error（死任务分型照出）',
    T.taskHealthOf({ id: 't', status: 'in_progress', ownerId: 'oe' }, undefined,
      new Map([['oe', { status: 'error', endedAt: null, errorAt: E0 }]])),
    'agent-error')

  // D11 端到端渲染：报错行（errorAt 无 endedAt）→ data-agent-ledger-status=error +（报错）+ 固定时长
  // Panel 从模块 apply 注册的槽位组件取（与 test-client.mjs 同款 slotCapture 替身）。
  const slotCapture = (() => {
    const captured = { injected: [], registered: [], effects: [] }
    const fakeCtx = {
      slots: {
        inject(name, factory) { captured.injected.push(name); return factory() },
        register(spec2, component) { captured.registered.push({ spec: spec2, component }); return () => {} },
      },
      effect(fn) { captured.effects.push(fn); return () => {} },
      logger: { warn: () => {} },
    }
    spec.factory(requireFn).apply(fakeCtx)
    return captured
  })()
  const Panel = slotCapture.registered[0]?.component
  ok('D11 client apply 注册了 Panel 组件', typeof Panel === 'function')
  const useSessionsOf = (byId) => (selector) => selector({ byId })
  clearMem()
  const tree = Panel({
    useProjection: (key) => {
      if (key === 'todos') return null
      if (key === 'agentTeam') return { enabled: true, tasks: [] }
      if (key === 'subagentCatalog') return [catalogAgentOf('err-ag', E0, { name: '报错者' })]
      if (key === 'subagentLedgerSnapshot') {
        return { epoch: null, agents: [lrow('err-ag', E0, null, 'error', E0 + 3 * MIN)] }
      }
      return undefined
    },
    useSessions: useSessionsOf({
      'err-ag': { projectionValues: { subagentTiming: { settledMs: 0, active: { since: E0, through: E0 + 60000 } } } },
    }),
    sessionId: 'ae-render',
    __scopeId: 'ae-render',
    __forceExpanded: true,
    __now: E0 + 60 * MIN,
  })
  const collect = (node, out = []) => {
    if (node === null || node === undefined) return out
    if (typeof node === 'string' || typeof node === 'number') { out.push(String(node)); return out }
    if (Array.isArray(node)) { for (const child of node) collect(child, out); return out }
    if (typeof node === 'object' && Array.isArray(node.children)) collect(node.children, out)
    return out
  }
  const menuOf = (t) => t?.children?.[1]?.children?.[0] ?? null
  const sectionOf = (t, name) => (menuOf(t)?.children ?? []).find((c) => c && c.props && c.props['data-section'] === name) ?? null
  const rows = sectionOf(tree, 'agents')?.children?.[1]?.children ?? []
  const errRow = rows[0]
  check('D12 渲染：报错行 data-agent-ledger-status=error',
    errRow?.props?.['data-agent-ledger-status'], 'error')
  const rowText = collect(errRow).join('|')
  check('D13 渲染：报错行后缀（报错）而非（疑似中断）',
    [rowText.includes('（报错）'), rowText.includes('（疑似中断）')], [true, false])
  const first = errRow?.children?.[0]
  const kids = first?.type === 'button' ? first.children : errRow?.children ?? []
  const iconNode = kids.find((c) => c?.props?.className?.includes?.('tp-icon'))
  check('D14 渲染：报错行图标色 tp-icon-error', iconNode?.props?.className?.includes('tp-icon-error'), true)
  const metricsNode = kids.find((c) => c?.props?.className === 'tp-agent-metrics')
  const metricsText = metricsNode ? collect(metricsNode).join('') : ''
  check('D15 渲染：报错行时长冻结为 errorAt 固定值（3分00秒，不再走字 1 小时）',
    [metricsText.includes('3分00秒'), metricsText.includes('1小时')], [true, false])
  clearMem()
}

console.log('\n=== 结果: ' + passed + ' 通过, ' + failed + ' 失败 ===')
if (failed > 0) process.exitCode = 1
