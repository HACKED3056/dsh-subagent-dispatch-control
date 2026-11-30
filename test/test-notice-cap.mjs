/**
 * test-notice-cap.mjs —— W4-25：notice.mjs 孤儿检测三张 per-session 表的容量上限。
 *
 * ── 为什么单开一个套件 ──────────────────────────────────────────────────
 * 审计 W4-25：turnSeq / pending / alerted 三张 per-session 表**只在卸载时 clear()**，
 * 安装期间跨会话无界增长（宿主长期运行 + 多会话 / 多项目工作区）。
 * 本批把它改成「与 gate/todo-gate 同族的上限 + 超限淘汰最旧」——这是结构重构批次里
 * **唯一允许的行为变化**（内存有界化），因此必须能被用例直接钉住：
 *   · 既有套件（test.mjs / test-integration / test-tier-*）的计数一条都不能变；
 *   · 容量与淘汰规则本套件单独断言（新增用例，不动任何既有断言）。
 *
 * 覆盖：
 *   A. 语义保持：序号自增 / 同一轮去重 / 新一轮重新提醒 / pending 取走语义 / clear 清空；
 *   B. 默认上限 1024：三张表都不超过上限（注入 1025 个会话）；
 *   C. 超限淘汰最旧：最旧会话的状态被丢，最新会话保留（FIFO，非随机/非拒绝写入）；
 *   · pending / alerted 两张表同样受界（不经 turn/start 也能触达 pending）；
 *   · 淘汰后仍可正常写入（不抛错、序号从 1 重建）；
 *   · D 段（W4-27 结构护栏）：基础设施依赖方向单向 —— facts-store 只依赖 ledger，
 *     projection / command 不再反向 import gate / tools，wire 硬断言仍在。
 *
 * 纪律：零依赖（只用 node:assert/strict）、不读盘、不写盘、不发真实事件。
 *
 * 运行：cd 02-team-preflight && node test/test-notice-cap.mjs
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createOrphanNoticeState } from '../lib/notice.mjs'

let passed = 0
const failures = []

/** 执行一条断言；失败记录下来继续跑（跑完再汇总，一次看全貌）。 */
function check(label, fn) {
  try {
    fn()
    passed += 1
  } catch (error) {
    failures.push({ label, error })
  }
}

const DEFAULT_CAP = 1024
const keyOf = (index) => 'sess-' + index

/* ─────────────────── A. 语义保持（与旧实现逐字一致的部分） ─────────────────── */

check('A1 新会话初始序号为 0、无待检查标记', () => {
  const state = createOrphanNoticeState()
  assert.equal(state.turnSeqOf('never-seen'), 0)
  assert.equal(state.takePending('never-seen'), false)
  assert.equal(state.isAlerted('never-seen'), false, '未提醒过（alerted undefined ≠ 序号 0）→ false')
})

check('A2 turn/start → 序号 +1 并置 pending；同一轮重复 turn/start 继续自增', () => {
  const state = createOrphanNoticeState()
  state.noteTurnStart('a')
  assert.equal(state.turnSeqOf('a'), 1)
  assert.equal(state.takePending('a'), true, 'turn/start 应请求下一次 post-execute 检查')
  state.noteTurnStart('a')
  assert.equal(state.turnSeqOf('a'), 2)
})

check('A3 takePending 只成功一次（取走即清）', () => {
  const state = createOrphanNoticeState()
  state.notePending('b')
  assert.equal(state.takePending('b'), true)
  assert.equal(state.takePending('b'), false)
})

check('A4 同一轮：markAlerted 后 isAlerted=true，序号不变', () => {
  const state = createOrphanNoticeState()
  state.noteTurnStart('c')
  assert.equal(state.isAlerted('c'), false)
  state.markAlerted('c')
  assert.equal(state.isAlerted('c'), true)
  assert.equal(state.turnSeqOf('c'), 1, 'markAlerted 不得推进序号')
})

check('A5 新一轮：序号前移 → 去重失效 → 可再次提醒', () => {
  const state = createOrphanNoticeState()
  state.noteTurnStart('d')
  state.markAlerted('d')
  assert.equal(state.isAlerted('d'), true)
  state.noteTurnStart('d')   // 同父会话的下一轮
  assert.equal(state.isAlerted('d'), false, '新一轮（序号 2）必须重新提醒')
})

check('A6 subagent/end 路径（notePending）不推进序号', () => {
  const state = createOrphanNoticeState()
  state.noteTurnStart('e')
  state.notePending('e')
  assert.equal(state.turnSeqOf('e'), 1)
})

check('A7 clear() 清空三张表（卸载语义不变）', () => {
  const state = createOrphanNoticeState()
  state.noteTurnStart('f')
  state.markAlerted('f')
  state.notePending('g')
  state.clear()
  assert.deepEqual(state.sizes(), { turnSeq: 0, pending: 0, alerted: 0 })
  assert.equal(state.turnSeqOf('f'), 0)
  assert.equal(state.isAlerted('f'), false)
  assert.equal(state.takePending('g'), false)
})

/* ─────────────────────── B. 默认上限（不超界） ─────────────────────── */

check('B1 默认上限 = 1024（与 gate / todo-gate 的 SESSION_MAP_CAP 同族）', () => {
  const state = createOrphanNoticeState()
  for (let i = 0; i < DEFAULT_CAP + 1; i += 1) {
    state.noteTurnStart(keyOf(i))
    state.markAlerted(keyOf(i))
  }
  const sizes = state.sizes()
  assert.equal(sizes.turnSeq, DEFAULT_CAP, 'turnSeq 表必须停在默认上限')
  assert.equal(sizes.alerted, DEFAULT_CAP, 'alerted 表必须停在默认上限')
  assert.ok(sizes.pending <= DEFAULT_CAP, 'pending 表必须不超过默认上限')
})

check('B2 超限写入不抛错、且写入的键仍可读（拒绝写入不是淘汰）', () => {
  const state = createOrphanNoticeState()
  for (let i = 0; i < DEFAULT_CAP + 5; i += 1) state.noteTurnStart(keyOf(i))
  assert.equal(state.turnSeqOf(keyOf(DEFAULT_CAP + 4)), 1, '最新写入必须生效')
})

/* ─────────────────────── C. 超限淘汰最旧（FIFO） ─────────────────────── */

check('C1 cap=3：第 4 个会话挤掉**最旧**的一个', () => {
  const state = createOrphanNoticeState(3)
  for (let i = 0; i < 3; i += 1) state.noteTurnStart(keyOf(i))
  assert.deepEqual(state.sizes().turnSeq, 3)
  state.noteTurnStart(keyOf(3))
  assert.deepEqual(state.sizes().turnSeq, 3, '仍为 cap 条')
  assert.equal(state.turnSeqOf(keyOf(0)), 0, '最旧会话（sess-0）被淘汰')
  assert.equal(state.turnSeqOf(keyOf(1)), 1, '次旧会话保留')
  assert.equal(state.turnSeqOf(keyOf(3)), 1, '新会话写入成功')
})

check('C2 cap=2：淘汰按插入序（FIFO）而不是按最近使用', () => {
  const state = createOrphanNoticeState(2)
  state.noteTurnStart('x')
  state.noteTurnStart('y')
  // 触碰 x（读/取 pending 不算重新插入；只有写入才更新插入序）
  state.takePending('x')
  state.noteTurnStart('z')
  assert.equal(state.turnSeqOf('x'), 0, 'x 先插入 → 先淘汰')
  assert.equal(state.turnSeqOf('y'), 1)
  assert.equal(state.turnSeqOf('z'), 1)
})

check('C3 alerted 表同样有界（只 markAlerted 不 turn/start 也不会无界）', () => {
  const state = createOrphanNoticeState(2)
  for (let i = 0; i < 5; i += 1) state.markAlerted(keyOf(i))
  assert.equal(state.sizes().alerted, 2, 'alerted 表必须停在 cap')
})

check('C4 pending 表同样有界（subagent/end 直连 notePending 也不会无界）', () => {
  const state = createOrphanNoticeState(2)
  for (let i = 0; i < 5; i += 1) state.notePending(keyOf(i))
  assert.equal(state.sizes().pending, 2, 'pending 表必须停在 cap')
  assert.equal(state.takePending(keyOf(4)), true, '最新 pending 仍在')
  assert.equal(state.takePending(keyOf(0)), false, '最旧 pending 已被淘汰')
})

check('C5 淘汰后旧会话再出现：序号从 1 重建（不抛错、不残留半套状态）', () => {
  const state = createOrphanNoticeState(2)
  state.noteTurnStart('old')
  state.noteTurnStart('mid')
  state.markAlerted('old')
  state.noteTurnStart('new')      // 淘汰 old
  assert.equal(state.turnSeqOf('old'), 0)
  state.noteTurnStart('old')      // 重新进入
  assert.equal(state.turnSeqOf('old'), 1)
  assert.equal(state.isAlerted('old'), false, '被淘汰后去重记录一并消失 → 下一轮可提醒')
})

check('C6 非正数 / 非有限 cap 一律回落到默认上限（防「cap=0 = 永不淘汰」）', () => {
  for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 'x']) {
    const state = createOrphanNoticeState(bad)
    for (let i = 0; i < 3; i += 1) state.noteTurnStart(keyOf(i))
    assert.equal(state.turnSeqOf(keyOf(0)), 1, 'cap 非法时不得退化成「写一个丢一个」：' + String(bad))
  }
})

/* ────────── D. 结构护栏（W4-27）：基础设施依赖方向必须单向 ────────── */

/**
 * 依赖方向断言（源码级，不依赖 import 副作用）：
 *   ledger.mjs ──> facts-store.mjs ──> { gate, projection, tools, command }
 * 反向边（projection→gate、command→tools）一旦回来，说明分层倒置复发。
 */
const readLibSource = (name) => readFileSync(new URL('../lib/' + name, import.meta.url), 'utf8')

check('D1 facts-store.mjs 只依赖台账实现（不 import 任何业务模块）', () => {
  const imports = [...readLibSource('facts-store.mjs').matchAll(/^import .* from '([^']+)'/gm)]
    .map((match) => match[1])
  assert.deepEqual(imports, ['./ledger.mjs'])
})

check('D2 projection.mjs 不再 import gate.mjs（基础设施不再反依赖业务闸）', () => {
  const src = readLibSource('projection.mjs')
  assert.equal(/from '\.\/gate\.mjs'/.test(src), false)
  assert.equal(/from '\.\/tools\.mjs'/.test(src), false)
  assert.ok(src.includes("from './facts-store.mjs'"), 'projection 必须从 facts-store 取事实')
})

check('D3 command.mjs 不再 import tools.mjs（命令入口不反依赖工具大模块）', () => {
  const src = readLibSource('command.mjs')
  assert.equal(/from '\.\/tools\.mjs'/.test(src), false)
  assert.ok(src.includes("from './facts-store.mjs'"), 'command 必须从 facts-store 取提问原语')
})

check('D4 六条硬约束第 3 条：wire 三重防护的硬断言仍在 projection.mjs', () => {
  assert.match(readLibSource('projection.mjs'), /if \('wire' in definition\) \{/)
})

/* ─────────────────────────── 汇总 ─────────────────────────── */

const total = passed + failures.length
if (failures.length > 0) {
  console.error('❌ notice-cap 测试失败：' + passed + '/' + total + ' 通过，' + failures.length + ' 条失败\n')
  for (const { label, error } of failures) {
    console.error(' - ' + label)
    console.error('   ' + String(error && error.message ? error.message : error).split('\n').join('\n   '))
  }
  process.exitCode = 1
} else {
  console.log('✅ notice-cap 测试通过：' + passed + ' 条断言，0 失败')
}
