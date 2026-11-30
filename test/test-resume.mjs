#!/usr/bin/env node
/**
 * test-resume.mjs —— 【变更 2026-11-28 启动恢复检查】：
 *   A. gate.unfinishedAgentsOfSnapshot：running / error / ended+aborted（手动 / 意外）/
 *      completed / 普通 ended / 脏行 / 排序 / 非对象入参的过滤语义；
 *   B. gate.applyLedgerEvent（__test 透传）：kind:'interrupt' 行按 targetKey
 *      （s:<childSessionId> / n:<name> / agent 名兜底）归属 run，脏值忽略；
 *   C. check_subagent_selection 报告：无未完成 → 旧输出逐字不变（无「未完成子代理」段）；
 *      有未完成 → 段落 + 状态标签（运行中 / 报错 / 手动中止 / 意外中止）+ 用户确认提示。
 * 【变更 2026-11-28 死亡语义】新增：
 *   A′. G1 判定集扩展：ended+max-tokens / ended+refusal 进 unfinished；未知 stopReason
 *       （如 'unknown-stop'）不报（按普通收场）；A1 全景表随判定集同步扩列；
 *   C′. T1 状态标签：ended+max-tokens → 「达上限未完成」、ended+refusal → 「已拒接」；
 *   F.  T2 stale-running 渲染：staleRunningNoteOf 纯函数边界（44min 无注 / 45min 含 /
 *       46min 含）+ now 注入（buildReport 端到端 46min 老行出注、44min 新行零漂移）；
 *   D′. S1 systemPrompt 引导句：max-tokens → 「续接（宿主/watchdog 职责）或重派」、
 *       refusal → 「重派或改派」（纯提示，不新增拦截）。
 *
 * 磁盘卫生：DSH_TP_HOME 重定向到 mkdtemp 临时目录，绝不写真实 ~/.dsh。
 * 运行：cd 02-team-preflight && node test/test-resume.mjs
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createDiskHelpers, createFreshGate } from './test-harness.mjs'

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

/* ── 磁盘隔离（必须在 import gate/tools 之前设置 DSH_TP_HOME）── */
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'resume-home-'))
process.env.DSH_TP_HOME = home
const { sessionDirOf, ledgerPathOf } = createDiskHelpers(home)
const writeLedger = (key, rows) => {
  fs.mkdirSync(sessionDirOf(key), { recursive: true })
  fs.writeFileSync(ledgerPathOf(key), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8')
}

let caseSeq = 0   // W7-022：删除未使用的 T0 常量（全文件仅定义、0 引用）
const freshGate = createFreshGate('resume')

console.log('\n[A] unfinishedAgentsOfSnapshot：过滤语义')
{
  const gate = await freshGate()
  const fn = gate.unfinishedAgentsOfSnapshot
  ok('A0 导出 unfinishedAgentsOfSnapshot（函数）', typeof fn === 'function')

  // A1 全景表：running / error / ended+aborted+interrupt（手动）/ ended+aborted 无 interrupt（意外）/
  //    completed / 普通 ended（stopReason 其它值）/ 旧行（无 stopReason 键）
  const snap = { epoch: null, agents: [
    { id: 'r1', name: '运行甲', mode: 'unknown', createdAt: 1, endedAt: null, status: 'running' },
    { id: 'e1', name: '报错乙', mode: 'unknown', createdAt: 2, endedAt: null, status: 'error', errorAt: 20 },
    { id: 'm1', name: '手动丙', mode: 'unknown', createdAt: 3, endedAt: 30, status: 'ended', stopReason: 'aborted', interruptAt: 29 },
    { id: 'a1', name: '意外丁', mode: 'unknown', createdAt: 4, endedAt: 40, status: 'ended', stopReason: 'aborted' },
    { id: 'c1', name: '完成戊', mode: 'unknown', createdAt: 5, endedAt: 50, status: 'completed', stopReason: 'completed' },
    { id: 'd1', name: '结束己', mode: 'unknown', createdAt: 6, endedAt: 60, status: 'ended', stopReason: 'other' },
    { id: 'o1', name: '旧庚', mode: 'unknown', createdAt: 7, endedAt: 70, status: 'ended' },
  ] }
  const out = fn(snap)
  check('A1 只保留 running / error / ended+aborted|error（4 条，completed 与普通 ended 排除）',
    out.map((r) => r.id), ['r1', 'e1', 'm1', 'a1'])
  check('A2 手动中止行带 stopReason=aborted + interruptAt', out[2], { id: 'm1', name: '手动丙', status: 'ended', stopReason: 'aborted', interruptAt: 29, createdAt: 3, endedAt: 30 })
  check('A3 意外中止行 interruptAt=null（无中断记账）',
    [out[3].stopReason, out[3].interruptAt], ['aborted', null])
  check('A4 running 行 stopReason / interruptAt / endedAt 全 null',
    [out[0].stopReason, out[0].interruptAt, out[0].endedAt], [null, null, null])
  check('A5 按 createdAt 升序', out.map((r) => r.createdAt), [1, 2, 3, 4])

  // A6 输入乱序 → 输出仍升序
  const shuffled = fn({ epoch: null, agents: [
    { id: 'z', name: 'z', createdAt: 90, endedAt: null, status: 'running' },
    { id: 'a', name: 'a', createdAt: 10, endedAt: null, status: 'running' },
  ] })
  check('A6 输入乱序 → 输出 createdAt 升序', shuffled.map((r) => r.id), ['a', 'z'])

  // A7 ended+stopReason='error'（报错后收场判词停在 error）也算未完成
  const endedErr = fn({ epoch: null, agents: [
    { id: 'x', name: 'x', createdAt: 1, endedAt: 9, status: 'ended', stopReason: 'error' },
  ] })
  check("A7 ended + stopReason='error' → 未完成", endedErr.map((r) => [r.id, r.status]), [['x', 'ended']])

  // A8 脏行 / 脏值防御
  const dirty = fn({ epoch: null, agents: [
    null, 'x', 42,
    { id: '', createdAt: 1, status: 'running' },
    { id: 'noid', createdAt: 1 },
    { id: 'nost', createdAt: 1, status: 42 },
    { id: 'run-dirty', name: 42, createdAt: 'bad', endedAt: 'bad', status: 'running', interruptAt: 'x' },
  ] })
  check('A8 脏行全丢弃；合法行脏字段归 null', dirty, [
    { id: 'run-dirty', name: 'run-dirty', status: 'running', stopReason: null, interruptAt: null, createdAt: null, endedAt: null },
  ])

  // A9 非对象 / 空入参
  check('A9 null / undefined / 数组 / 标量 / 无 agents → []',
    [fn(null), fn(undefined), fn([1, 2]), fn('x'), fn(42), fn({ epoch: null }), fn({ epoch: null, agents: 'x' })],
    [[], [], [], [], [], [], []])

  // A10 interruptedAt 脏值 → null
  const dirtyInterrupt = fn({ epoch: null, agents: [
    { id: 'di', name: 'di', createdAt: 1, endedAt: 2, status: 'ended', stopReason: 'aborted', interruptAt: Number.NaN },
  ] })
  check('A10 interruptAt 脏值（NaN）→ null（意外中止口径）', dirtyInterrupt[0].interruptAt, null)

  // ── 【变更 2026-11-28 死亡语义】A′：G1 判定集扩展 ──
  // A11 ended+max-tokens（打到 token 上限收场）→ 未完成
  const mt = fn({ epoch: null, agents: [
    { id: 'mt1', name: '达限甲', createdAt: 1, endedAt: 10, status: 'ended', stopReason: 'max-tokens' },
  ] })
  check("A11 ended + stopReason='max-tokens' → 未完成", mt.map((r) => [r.id, r.status, r.stopReason]),
    [['mt1', 'ended', 'max-tokens']])
  // A12 ended+refusal（已拒接收场）→ 未完成
  const rf = fn({ epoch: null, agents: [
    { id: 'rf1', name: '拒接乙', createdAt: 1, endedAt: 10, status: 'ended', stopReason: 'refusal' },
  ] })
  check("A12 ended + stopReason='refusal' → 未完成", rf.map((r) => [r.id, r.status, r.stopReason]),
    [['rf1', 'ended', 'refusal']])
  // A13 未知 stopReason 不报（按普通收场；「宁可多报」只覆盖已知判词）
  const unk = fn({ epoch: null, agents: [
    { id: 'u1', name: '未知甲', createdAt: 1, endedAt: 10, status: 'ended', stopReason: 'unknown-stop' },
    { id: 'u2', name: '未知乙', createdAt: 2, endedAt: 20, status: 'ended', stopReason: 'max_token' },
  ] })
  check("A13 未知 stopReason（'unknown-stop' / 'max_token'）→ 不报", unk, [])
  // A14 全景表更新：判定集六形态一行看全（原 A1 扩 max-tokens / refusal / 未知）
  const wide = fn({ epoch: null, agents: [
    { id: 'w-ab', name: 'ab', createdAt: 1, endedAt: 8, status: 'ended', stopReason: 'aborted' },
    { id: 'w-er', name: 'er', createdAt: 2, endedAt: 8, status: 'ended', stopReason: 'error' },
    { id: 'w-mt', name: 'mt', createdAt: 3, endedAt: 8, status: 'ended', stopReason: 'max-tokens' },
    { id: 'w-rf', name: 'rf', createdAt: 4, endedAt: 8, status: 'ended', stopReason: 'refusal' },
    { id: 'w-uk', name: 'uk', createdAt: 5, endedAt: 8, status: 'ended', stopReason: 'other-thing' },
    { id: 'w-ok', name: 'ok', createdAt: 6, endedAt: 8, status: 'completed', stopReason: 'completed' },
  ] })
  check('A14 判定集全景：aborted/error/max-tokens/refusal 报，unknown/completed 不报',
    wide.map((r) => r.id), ['w-ab', 'w-er', 'w-mt', 'w-rf'])
}

console.log('\n[B] applyLedgerEvent：kind:interrupt 归属（gate.__test 透传，纯函数不落盘）')
{
  const gate = await freshGate()
  const { applyLedgerEvent } = gate.__test
  // B1 targetKey='s:<childSessionId>' → 按 childSessionId 归属
  const runs1 = new Map()
  applyLedgerEvent(runs1, { kind: 'start', agentId: 'child-1', runId: 'r1', name: '甲', createdAt: 100 })
  applyLedgerEvent(runs1, { kind: 'interrupt', agent: '甲', reason: 'lead 请求停止', at: 150, targetKey: 's:child-1' })
  const row1 = runs1.get('r1')
  check("B1 targetKey='s:childSessionId' → interruptAt=150 / reason 照录",
    [row1.interruptAt, row1.interruptReason], [150, 'lead 请求停止'])
  // B2 targetKey='n:<name>' → 按名归属
  const runs2 = new Map()
  applyLedgerEvent(runs2, { kind: 'start', agentId: 'child-2', runId: 'r2', name: '乙', createdAt: 100 })
  applyLedgerEvent(runs2, { kind: 'interrupt', agent: '乙', reason: '停', at: 160, targetKey: 'n:乙' })
  check("B2 targetKey='n:name' → 按名归属", [runs2.get('r2').interruptAt, runs2.get('r2').interruptReason], [160, '停'])
  // B3 无 targetKey（脏行）→ agent 名兜底
  const runs3 = new Map()
  applyLedgerEvent(runs3, { kind: 'start', agentId: 'child-3', runId: 'r3', name: '丙', createdAt: 100 })
  applyLedgerEvent(runs3, { kind: 'interrupt', agent: '丙', reason: '', at: 170 })
  check('B3 无 targetKey → agent 名兜底；reason 缺失 → null',
    [runs3.get('r3').interruptAt, runs3.get('r3').interruptReason], [170, null])
  // B4 at 缺失（脏行）→ 整行忽略
  const runs4 = new Map()
  applyLedgerEvent(runs4, { kind: 'start', agentId: 'child-4', runId: 'r4', name: '丁', createdAt: 100 })
  applyLedgerEvent(runs4, { kind: 'interrupt', agent: '丁', at: 'nope' })
  check('B4 at 脏值 → 整行忽略（interruptAt 仍 null）', runs4.get('r4').interruptAt, null)
  // B5 孤儿 interrupt（无 start）→ 无落点忽略（runs 仍空）
  const runs5 = new Map()
  applyLedgerEvent(runs5, { kind: 'interrupt', agent: '戊', at: 1, targetKey: 'n:戊' })
  check('B5 孤儿 interrupt → 不建行', runs5.size, 0)
  // B6 未知 kind 仍忽略（回归 B9 旧断言语义）
  const runs6 = new Map()
  applyLedgerEvent(runs6, { kind: 'mystery', agentId: 'x', at: 1 })
  check('B6 未知 kind → 忽略', runs6.size, 0)
}

console.log('\n[C] check_subagent_selection 报告：未完成子代理段')
{
  // 端到端：磁盘 ledger.jsonl → gate 快照 → tools 报告。
  // fake ctx 形状沿用 test.mjs fakeCtx 的最小集（tools/apply 全装，取 check 工具）。
  process.env.DSH_SUBROUTE_HOME = home // 偏好层也隔离（绝不读写真实 ~/.dsh）
  const { apply } = await import('../lib/index.js')
  const makeCtx = () => {
    const registeredTools = []
    const listeners = {}
    const target = {
      registeredTools,
      listeners,
      get(service) {
        if (service === 'sessionProjections') {
          return { async register() { return { stateOf: () => null, async dispose() {} } } }
        }
        if (service === 'settings') return { describe: () => [] }
        if (service === 'llm') return { listProviders: () => [{ id: 'magpie', models: [{}] }] }
        return undefined
      },
      on(event, handler) {
        ;(listeners[event] ??= []).push(handler)
        return () => {}
      },
      effect(fn2) { const c = fn2(); return () => { if (typeof c === 'function') c() } },
      logger: { warn() {}, debug() {} },
      tools: { register(def) { registeredTools.push(def) } },
    }
    apply(target)
    return target
  }
  // 每个用例独立会话键：同一键在 250ms 快照复验窗口内会命中缓存（diskRevalidateMs 默认值），
  // 覆写台账后立刻重读会拿到旧快照 —— 换键 = 各用例首次读取必走一次完整水合。
  const agentOf = (key) => ({ session: { id: key, requestHeader: () => ({ config: { provider: 'magpie', model: 'parent' } }) } })
  const AGENT = agentOf('resume-c1')

  // C1 无未完成 → 报告无「未完成子代理」段（旧输出逐字不变）
  {
    writeLedger('resume-main', [
      { kind: 'start', agentId: 'ok-1', runId: 'r-ok', name: '完成甲', createdAt: 10, sessionKey: 'resume-main' },
      { kind: 'end', agentId: 'ok-1', runId: 'r-ok', endedAt: 20, stopReason: 'completed', sessionKey: 'resume-main' },
    ])
    const ctx = makeCtx()
    const tool = ctx.registeredTools.find((d) => d.name === 'check_subagent_selection')
    const report = await tool.execute({}, { agent: AGENT })
    check('C1 无未完成 → 报告不含「未完成子代理」段', report.includes('未完成子代理'), false)
    check('C1b 报告不含恢复提示句', report.includes('请先向用户确认是否继续/重新派发'), false)
    check('C1c 既有结论行仍在（旧输出不变）', report.includes('✅ 可以委派'), true)
  }
  // C2 有未完成（六种形态）→ 段落 + 标签 + 提示
  // 【变更 2026-11-28 死亡语义】原「四种形态」扩为六种：增 max-tokens（达限己）/ refusal（拒接庚）
  // 两行（T1 标签的渲染面）；既有四形态断言零改写，行数与顺序断言按【变更】扩展。
  {
    writeLedger('resume-c2', [
      { kind: 'start', agentId: 'run-1', runId: 'r-run', name: '运行甲', createdAt: 10, sessionKey: 'resume-c2' },
      { kind: 'start', agentId: 'err-1', runId: 'r-err', name: '报错乙', createdAt: 20, sessionKey: 'resume-c2' },
      { kind: 'error', agentId: 'err-1', runId: 'r-err', at: 25, message: 'boom', sessionKey: 'resume-c2' },
      { kind: 'start', agentId: 'man-1', runId: 'r-man', name: '手动丙', createdAt: 30, sessionKey: 'resume-c2' },
      { kind: 'interrupt', agent: '手动丙', reason: 'stop', at: 35, targetKey: 's:man-1', sessionKey: 'resume-c2' },
      { kind: 'end', agentId: 'man-1', runId: 'r-man', endedAt: 36, stopReason: 'aborted', sessionKey: 'resume-c2' },
      { kind: 'start', agentId: 'acc-1', runId: 'r-acc', name: '意外丁', createdAt: 40, sessionKey: 'resume-c2' },
      { kind: 'end', agentId: 'acc-1', runId: 'r-acc', endedAt: 46, stopReason: 'aborted', sessionKey: 'resume-c2' },
      { kind: 'start', agentId: 'ok-2', runId: 'r-ok2', name: '完成戊', createdAt: 50, sessionKey: 'resume-c2' },
      { kind: 'end', agentId: 'ok-2', runId: 'r-ok2', endedAt: 60, stopReason: 'completed', sessionKey: 'resume-c2' },
      { kind: 'start', agentId: 'mt-1', runId: 'r-mt', name: '达限己', createdAt: 70, sessionKey: 'resume-c2' },
      { kind: 'end', agentId: 'mt-1', runId: 'r-mt', endedAt: 80, stopReason: 'max-tokens', sessionKey: 'resume-c2' },
      { kind: 'start', agentId: 'rf-1', runId: 'r-rf', name: '拒接庚', createdAt: 90, sessionKey: 'resume-c2' },
      { kind: 'end', agentId: 'rf-1', runId: 'r-rf', endedAt: 100, stopReason: 'refusal', sessionKey: 'resume-c2' },
    ])
    const ctx = makeCtx()
    const tool = ctx.registeredTools.find((d) => d.name === 'check_subagent_selection')
    const report = await tool.execute({}, { agent: agentOf('resume-c2') })
    const lines = report.split('\n')
    const headIdx = lines.findIndex((l) => l === '未完成子代理：')
    ok('C2 段标题出现', headIdx >= 0)
    ok('C2a 恢复提示句出现', report.includes('⚠ 请先向用户确认是否继续/重新派发这些任务，再开始新的派发。'), true)
    const segLines = lines.slice(headIdx + 1, lines.findIndex((l) => l.startsWith('⚠ 请先向用户确认')))
    check('C2b 六行未完成（completed 不列）', segLines.length, 6)
    ok('C2c running → 运行中', segLines.some((l) => l.includes('运行甲') && l.includes('运行中')), true)
    ok('C2d error → 报错', segLines.some((l) => l.includes('报错乙') && l.includes('报错')), true)
    ok('C2e aborted+interrupt → 手动中止（无 stopReason 后缀，判词即标签）',
      segLines.some((l) => l.includes('手动丙') && l.includes('手动中止')), true)
    ok('C2f aborted 无 interrupt → 意外中止',
      segLines.some((l) => l.includes('意外丁') && l.includes('意外中止')), true)
    check('C2g completed 不出现在段内', segLines.some((l) => l.includes('完成戊')), false)
    // 顺序：按 createdAt 升序（运行甲 10 → 报错乙 20 → 手动丙 30 → 意外丁 40 → 达限己 70 → 拒接庚 90）
    check('C2h 段内按 createdAt 升序',
      segLines.map((l) => l.trim().split('：')[0]), ['  - 运行甲', '  - 报错乙', '  - 手动丙', '  - 意外丁', '  - 达限己', '  - 拒接庚'].map((s) => s.trim()))
    // ── 【变更 2026-11-28 死亡语义】C2i/C2j：T1 新标签 ──
    ok('C2i ended+max-tokens → 达上限未完成',
      segLines.some((l) => l.includes('达限己') && l.includes('达上限未完成') && l.includes('（stopReason=max-tokens）')), true)
    ok('C2j ended+refusal → 已拒接',
      segLines.some((l) => l.includes('拒接庚') && l.includes('已拒接') && l.includes('（stopReason=refusal）')), true)
  }
  // C3 台账缺失 / 会话无键 → 段缺席、不抛错
  {
    const ctx = makeCtx()
    const tool = ctx.registeredTools.find((d) => d.name === 'check_subagent_selection')
    const report = await tool.execute({}, { agent: { session: { id: 'resume-empty', requestHeader: () => ({ config: { provider: 'magpie', model: 'parent' } }) } } })
    ok('C3 空台账会话 → 无段、不抛错', [typeof report, report.includes('未完成子代理：')], ['string', false])
  }
}

console.log('\n[D] installConcurrencyPrompt：恢复检查句（section text 追加）')
{
  const { installConcurrencyPrompt } = await import('../lib/services.mjs')
  const sections = []
  const ctx = {
    get(s) { return s === 'systemPrompt' ? ctx.systemPrompt : undefined },
    effect(fn2) { fn2(); return () => {} },
    logger: { warn() {} },
  }
  ctx.systemPrompt = { section(def) { sections.push(def); return () => {} }, getSectionOrder: () => 100 }
  installConcurrencyPrompt(ctx)
  const sec = sections.find((x) => x.name === 'tool:suggest_concurrency')
  ok('D1 基础段已注册', sec !== undefined)
  const text = String(sec?.text ?? '')
  ok('D2 追加恢复检查句（每次新会话/宿主重启后…先调用 check_subagent_selection）',
    text.includes('每次新会话/宿主重启后开始第一项工作前，先调用 check_subagent_selection'), true)
  ok('D3 追加确认句（若报告「未完成子代理」段非空，先向用户确认）',
    text.includes('若报告「未完成子代理」段非空，先向用户确认是否继续/重新派发这些任务，再开始新任务'), true)
  ok('D4 既有并发句保留（不回退）', text.includes('并发数只能由'), true)
  const teamSec = sections.find((x) => x.name === 'tool:suggest_concurrency:team')
  ok('D5 Team 段仍注册', teamSec !== undefined)
  // ── 【变更 2026-11-28 死亡语义】D′：S1 死亡形态引导句（纯提示、不拦截） ──
  ok("D6 max-tokens 引导句（续接（宿主/watchdog 职责）或重派）",
    text.includes('max-tokens（达上限未完成）') && text.includes('「续接（宿主/watchdog 职责）或重派」'), true)
  ok("D7 refusal 引导句（重派或改派）",
    text.includes('refusal（已拒接）') && text.includes('「重派或改派」'), true)
}

console.log('\n[F] 【变更 2026-11-28 死亡语义】T2：stale-running 渲染（44/46min 边界 + now 注入）')
{
  const toolsMod = await import('../lib/tools.mjs')
  const { staleRunningNoteOf, STALE_RUNNING_MS, __setReportNow, __restoreReportNow } = toolsMod

  // F1 常量：与 client.js 同一条 45min 口径
  check('F1 STALE_RUNNING_MS = 45 分钟', STALE_RUNNING_MS, 45 * 60 * 1000)

  const CREATE = 1_000_000_000
  const runningRow = { status: 'running', createdAt: CREATE }

  // F2 44min59s（不含）→ 无注
  const at44 = CREATE + 44 * 60 * 1000 + 59 * 1000
  check('F2 44min59s → 无注（不含）', staleRunningNoteOf(runningRow, at44), '')
  // F3 恰好 45min（含）→ 有注，「超 45 分钟」
  const at45 = CREATE + 45 * 60 * 1000
  check('F3 恰好 45min → 有注（含）', staleRunningNoteOf(runningRow, at45),
    '（超 45 分钟无收场，疑似已死/lost）')
  // F4 46min（含）→ 有注，「超 46 分钟」
  const at46 = CREATE + 46 * 60 * 1000
  check('F4 46min → 有注（含）', staleRunningNoteOf(runningRow, at46),
    '（超 46 分钟无收场，疑似已死/lost）')
  // F5 非 running / 无 createdAt / 脏值 → 恒无注
  check('F5 非 running（ended）→ 无注',
    staleRunningNoteOf({ status: 'ended', createdAt: CREATE }, at46), '')
  check('F5b running 无 createdAt → 无注', staleRunningNoteOf({ status: 'running', createdAt: null }, at46), '')
  check('F5c 脏入参 → 无注（不抛错）', [staleRunningNoteOf(null, at46), staleRunningNoteOf('x', at46)], ['', ''])
  // F6 now 注入与默认参数：显式传 now 与省略（默认 Date.now）两种形态都可用
  ok('F6 省略 now（默认 Date.now）可调用（函数形态）', typeof staleRunningNoteOf(runningRow) === 'string')

  // F7 buildReport 端到端（now 注入）：46min 老行出注、44min 新行零漂移
  //    会话键各用例独立（同一键在快照复验窗口内覆写台账会读旧快照，与 C 组同款纪律）。
  const { apply } = await import('../lib/index.js?resume-f')
  const makeCtxF = () => {
    const registeredTools = []
    const target = {
      registeredTools,
      get(service) {
        if (service === 'sessionProjections') {
          return { async register() { return { stateOf: () => null, async dispose() {} } } }
        }
        if (service === 'settings') return { describe: () => [] }
        if (service === 'llm') return { listProviders: () => [{ id: 'magpie', models: [{}] }] }
        return undefined
      },
      on() { return () => {} },
      effect(fn2) { const c = fn2(); return () => { if (typeof c === 'function') c() } },
      logger: { warn() {}, debug() {} },
      tools: { register(def) { registeredTools.push(def) } },
    }
    apply(target)
    return target
  }
  const agentKeyF = (key) => ({ session: { id: key, requestHeader: () => ({ config: { provider: 'magpie', model: 'parent' } }) } })
  // 7a. stale 老行（createdAt = now - 46min）→ 行尾出「疑似已死」注
  {
    const NOW = 2_000_000_000_000
    writeLedger('resume-f7a', [
      { kind: 'start', agentId: 'old-1', runId: 'r-old', name: '老幽灵', createdAt: NOW - 46 * 60 * 1000, sessionKey: 'resume-f7a' },
    ])
    __setReportNow(() => NOW)
    try {
      const ctx = makeCtxF()
      const tool = ctx.registeredTools.find((d) => d.name === 'check_subagent_selection')
      const report = await tool.execute({}, { agent: agentKeyF('resume-f7a') })
      ok('F7a 46min running 老行 → 报告出「疑似已死/lost」注',
        report.includes('老幽灵') && report.includes('（超 46 分钟无收场，疑似已死/lost）'), true)
    } finally { __restoreReportNow() }
  }
  // 7a-r. 注入接缝已还原：用「当下时刻 − 46min」的行再跑一次（真实时钟必然出注；
  //        若仍停在 7a 的注入时钟 NOW=2e12（2033 年），elapsed 为巨大负数 → 不出注）。
  {
    writeLedger('resume-f7ar', [
      { kind: 'start', agentId: 'live-1', runId: 'r-live', name: '现世行', createdAt: Date.now() - 46 * 60 * 1000, sessionKey: 'resume-f7ar' },
    ])
    const ctx = makeCtxF()
    const tool = ctx.registeredTools.find((d) => d.name === 'check_subagent_selection')
    const report = await tool.execute({}, { agent: agentKeyF('resume-f7ar') })
    ok('F7a-r __restoreReportNow 后回到真实时钟（46min 前的行出注）',
      report.includes('（超 46 分钟无收场，疑似已死/lost）'), true)
  }
  // 7b. fresh 行（createdAt = now - 44min）→ 无注（旧行零漂移）
  {
    const NOW = 2_100_000_000_000
    writeLedger('resume-f7b', [
      { kind: 'start', agentId: 'new-1', runId: 'r-new', name: '新苗', createdAt: NOW - 44 * 60 * 1000, sessionKey: 'resume-f7b' },
    ])
    __setReportNow(() => NOW)
    try {
      const ctx = makeCtxF()
      const tool = ctx.registeredTools.find((d) => d.name === 'check_subagent_selection')
      const report = await tool.execute({}, { agent: agentKeyF('resume-f7b') })
      const line = report.split('\n').find((l) => l.includes('新苗')) ?? ''
      ok('F7b 44min running 新行 → 行出现（零漂移：段不缺席）', line.includes('运行中'), true)
      check('F7b-r 44min 新行 → 无 stale 注', line.includes('疑似已死'), false)
    } finally { __restoreReportNow() }
  }
}

console.log('\n[E] check_subagent_selection 工具描述：声明未完成子代理段')
{
  const { apply } = await import('../lib/index.js?resume-desc')
  const registeredTools = []
  apply({
    get() { return undefined },
    on() { return () => {} },
    effect() { return () => {} },
    logger: { warn() {} },
    tools: { register(def) { registeredTools.push(def) } },
  })
  const tool = registeredTools.find((d) => d.name === 'check_subagent_selection')
  ok('E1 描述声明「未完成子代理」段',
    typeof tool?.description === 'string' && tool.description.includes('未完成子代理'), true)
}

console.log('\n=== 结果: ' + passed + ' 通过, ' + failed + ' 失败 ===')
// 【变更 2026-11-28 死亡语义】本文件新增断言组：A′(G1 判定集) / C′(T1 标签) / D′(S1 引导句) / F(T2 stale 边界)。
// 【变更 2026-11-28 PTC 兜底】suggest_concurrency 的 plan-first 兜底测试在 test-plan-gate.mjs（§5）。
if (failed > 0) process.exitCode = 1
