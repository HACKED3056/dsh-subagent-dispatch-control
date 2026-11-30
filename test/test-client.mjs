/**
 * 动画进度面板（client.js）的逻辑测试。
 *
 * 用最小 React 替身 + 最小 __ModuleLoader__ 替身，
 * 验证「进度计算」与「渲染树」两件事——这两件是可以无浏览器验证的。
 * 视觉观感（动画是否顺眼）无法在此验证，需要真实 GUI。
 */
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { makeGateCtx as makeGateCtxShared, makeStorageShared } from './test-harness.mjs'

const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')

let pass = 0
let fail = 0
function check(label, actual, expected) {
  try {
    assert.deepEqual(actual, expected)
    pass += 1
    console.log('  ✓ ' + label)
  } catch (error) {
    fail += 1
    console.log('  ✗ ' + label)
    console.log('      实际: ' + JSON.stringify(actual))
    console.log('      期望: ' + JSON.stringify(expected))
  }
}
function ok(label, value) { check(label, Boolean(value), true) }

// W7-005：test-client 内 12 份同构 makeStorage 收敛为一份共享工厂。
// 可选能力：writes（记录 setItem 键序，供写盘次数断言）/ keys（额外提供
// keys() 快照）。未传时与旧每份实现行为逐字一致（保留 _map）。
// 跨文件的 makeGateCtx / sessionDirOf 重复不在本套件范围（见 W7-005 报告）。

// ── 最小 React 替身 ──
const createElement = (type, props, ...children) => ({
  type,
  props: props ?? {},
  children: children.flat(Infinity).filter((child) => child !== null && child !== undefined),
})
// ── 最小 react-dom 替身（createPortal）──
// 面板的展开态是浮层二级菜单：菜单用 createPortal 挂到 document.body。
// 这里用一个带标记的假节点代表 portal，方便断言"菜单确实被 portal 出去了"。
const createPortal = (node) => ({ type: '__PORTAL__', props: {}, children: [node] })
const requireFn = (name) => {
  if (name === 'react') return { createElement }
  if (name === 'react-dom') return { createPortal }
  throw new Error('unexpected require: ' + name)
}
// ensureStyle 会访问 document；测试里给一个最小替身，避免抛错
globalThis.document = {
  body: { __isBody: true },
  getElementById: () => null,
  createElement: () => ({ setAttribute() {}, remove() {}, textContent: '' }),
  head: { appendChild() {} },
}

// ── 最小 __ModuleLoader__ 替身 ──
let spec = null
const fakeWindow = { __ModuleLoader__: { load(input) { spec = input } } }
new Function('window', source)(fakeWindow)
ok('client.js 调用 __ModuleLoader__.load', spec !== null)
// 【变更 M2 合并 2026-11-29】合并包只有一个 bundle，模块 id 改为合并后的包名。
// 断言口径不变（仍精确核对 id），只改期望值。
check('模块 id 正确【变更 M2：dsh-team-preflight → dsh-subagent-dispatch-control】',
  spec.id, 'dsh-subagent-dispatch-control')

const mod = spec.factory(requireFn)
ok('模块导出 inject', Array.isArray(mod.inject))
// 【变更 M2 合并 2026-11-29】合并包 inject 取两侧必需服务的并集：
// 徽标区要 locale（文案），面板区只要 slots。仍是精确核对，不弱化。
check('inject 依赖 slots + locale【变更 M2：02 原为 [slots]】', mod.inject, ['slots', 'locale'])
ok('模块导出 apply', typeof mod.apply === 'function')

const { computeProgress, normalizeStatus, todosOf, markStaleInProgress, clearStickyTodos, stickyKeyOf, STYLE_ID } = mod.__test

console.log('\n[0] todos 粘性记忆（todosOf）')
//
// 这一节锁定「面板数据源是 todos + 粘性记忆」这个决定。
// 背景：官方 todos 投影在 turn/start 时重置为 null，面板会闪没
// （用户反馈「像随机唤醒」「动画看不到」）。
// 曾改用 agentTeam 持久投影，已回退 —— 那是共享任务板，会带出历史任务。
//
// 返回结构：{ list, stale }
//   stale=false → 本轮权威值
//   stale=true  → 来自上一轮的粘性记忆（渲染时 in_progress 要降级为 paused）
{
  clearStickyTodos()
  const KEY = 'session-A'
  // 非数组 / 脏数据 → 空列表 + stale=true（没有权威值）
  check('null → 空列表', todosOf(null, KEY).list.length, 0)
  check('null → stale=true', todosOf(null, KEY).stale, true)
  check('undefined → 空列表', todosOf(undefined, KEY).list.length, 0)
  check('字符串 → 空列表', todosOf('nope', KEY).list.length, 0)
  check('空数组 → 空列表', todosOf([], KEY).list.length, 0)
}
{
  clearStickyTodos()
  const KEY = 'session-B'
  const fresh = [
    { content: '任务一', status: 'completed' },
    { content: '任务二', status: 'in_progress' },
    { content: '任务三', status: 'pending' },
  ]
  const r1 = todosOf(fresh, KEY)
  check('权威值：条数', r1.list.length, 3)
  check('权威值：content 原样', r1.list[0].content, '任务一')
  check('权威值：status 原样', r1.list[1].status, 'in_progress')
  check('权威值 → stale=false', r1.stale, false)
}
{
  // 核心行为：投影变 null（新 turn）时沿用上一次非空列表，并标记 stale
  clearStickyTodos()
  const KEY = 'session-C'
  const fresh = [
    { content: 'A', status: 'completed' },
    { content: 'B', status: 'in_progress' },
  ]
  todosOf(fresh, KEY)
  const afterNull = todosOf(null, KEY)
  check('投影清空后仍返回上次列表（粘性）', afterNull.list.length, 2)
  check('粘性列表内容正确', afterNull.list[0].content, 'A')
  check('粘性 → stale=true', afterNull.stale, true)
  const afterUndefined = todosOf(undefined, KEY)
  check('undefined 同样粘住', afterUndefined.list.length, 2)
}
{
  // 更新的权威值必须覆盖粘性，且 stale 回到 false
  clearStickyTodos()
  const KEY = 'session-D'
  todosOf([{ content: '旧', status: 'pending' }], KEY)
  const updated = todosOf([{ content: '新', status: 'completed' }], KEY)
  check('新权威值覆盖旧值', updated.list.length, 1)
  check('新权威值内容', updated.list[0].content, '新')
  check('新权威值 → stale=false', updated.stale, false)
  const sticky = todosOf(null, KEY)
  check('粘住的是新值不是旧值', sticky.list[0].content, '新')
}
{
  // 作用域隔离：不同 session 的粘性互不影响
  clearStickyTodos()
  todosOf([{ content: '会话1任务', status: 'pending' }], 'session-1')
  todosOf([{ content: '会话2任务', status: 'pending' }], 'session-2')
  check('会话1 粘住自己的', todosOf(null, 'session-1').list[0].content, '会话1任务')
  check('会话2 粘住自己的', todosOf(null, 'session-2').list[0].content, '会话2任务')
  check('未写过的会话为空', todosOf(null, 'session-3').list.length, 0)
}
{
  // 脏数据过滤（权威值里的无效项被剔除，且不影响粘性判定）
  clearStickyTodos()
  const KEY = 'session-E'
  const r = todosOf([
    null,
    'not-an-object',
    { content: '   ', status: 'pending' },
    { content: '有效', status: 'pending' },
  ], KEY)
  check('脏数据过滤后只剩 1 条', r.list.length, 1)
  check('保留的是有效那条', r.list[0].content, '有效')
}
{
  // 端到端：todos → 粘性 → computeProgress
  clearStickyTodos()
  const KEY = 'session-F'
  todosOf([
    { content: 'a', status: 'completed' },
    { content: 'b', status: 'completed' },
    { content: 'c', status: 'in_progress' },
    { content: 'd', status: 'pending' },
  ], KEY)
  const sticky = todosOf(null, KEY)
  const stats = computeProgress(sticky.list)
  check('端到端 total（跨 turn 粘住）', stats.total, 4)
  check('端到端 completed', stats.completed, 2)
  check('端到端 active', stats.active, 1)
  check('端到端 percent', stats.percent, 50)
  check('端到端 stale', sticky.stale, true)
  clearStickyTodos()
}
console.log('\n[0a] 粘性作用域键（stickyKeyOf：优先真实 sessionId）')
//
// FIX14-2 回归：生产槽位 conversation.session.header.actions 传的是 sessionId，
// 不传 __scopeId。旧实现只读 __scopeId → 所有会话退化成 __global__：
// 会话 A 的 todo 写进会话 B 的粘性缓存（跨会话串味 + 内存持有）。
// 测试过去能过，是因为 render() 替身注入了 __scopeId。
{
  clearStickyTodos()
  check('FIX14-2 sessionId 优先', stickyKeyOf({ sessionId: 's1' }), 's1')
  check('FIX14-2 sessionId 优先于 __scopeId', stickyKeyOf({ sessionId: 's1', __scopeId: 'scope-x' }), 's1')
  check('FIX14-2 无 sessionId 时仍可用 __scopeId（测试后门）', stickyKeyOf({ __scopeId: 'scope-x' }), 'scope-x')
  check('FIX14-2 sessionId 与 __scopeId 都缺失 → __global__', stickyKeyOf({}), '__global__')
  check('FIX14-2 sessionId 为空串 → __global__', stickyKeyOf({ sessionId: '' }), '__global__')
  check('FIX14-2 props 缺失 → __global__', stickyKeyOf(undefined), '__global__')
}
{
  // 关键回归：只传 sessionId（不传 __scopeId）时，不同会话的 todo 不得互相串味。
  clearStickyTodos()
  const propsA = { sessionId: 'session-real-A' }
  const propsB = { sessionId: 'session-real-B' }
  todosOf([{ content: 'A 的任务', status: 'pending' }], stickyKeyOf(propsA))
  todosOf([{ content: 'B 的任务', status: 'pending' }], stickyKeyOf(propsB))
  check('FIX14-2 不同 sessionId：A 粘住自己的 todo', todosOf(null, stickyKeyOf(propsA)).list[0].content, 'A 的任务')
  check('FIX14-2 不同 sessionId：B 粘住自己的 todo', todosOf(null, stickyKeyOf(propsB)).list[0].content, 'B 的任务')
  check('FIX14-2 不同 sessionId：未写过的 C 为空', todosOf(null, stickyKeyOf({ sessionId: 'session-real-C' })).list.length, 0)
  // 若 stickyKeyOf 只读 __scopeId，A/B 都落到 __global__，后写的 B 会覆盖 A → 下面变红。
  // FIX15：V-FIX14 §6.7 指出原先这里又读了一次 A（与第 7 条重复）；现真正读 B。
  const listB = todosOf(null, stickyKeyOf(propsB)).list
  check('FIX14-2 不同 sessionId：A 的 todo 不出现在 B',
    listB.some((todo) => todo.content === 'A 的任务'), false)
  check('FIX14-2 不同 sessionId：B 读到的是自己的列表', listB[0]?.content, 'B 的任务')
}
{
  // 同一 sessionId → 正常粘性
  clearStickyTodos()
  const props = { sessionId: 'session-sticky' }
  todosOf([{ content: '同一会话任务', status: 'in_progress' }], stickyKeyOf(props))
  const sticky = todosOf(null, stickyKeyOf(props))
  check('FIX14-2 同一 sessionId：粘性条数', sticky.list.length, 1)
  check('FIX14-2 同一 sessionId：内容保留', sticky.list[0].content, '同一会话任务')
  check('FIX14-2 同一 sessionId：stale=true', sticky.stale, true)
}
{
  // sessionId 缺失 → 退化为单一全局键（保持原有语义）
  clearStickyTodos()
  todosOf([{ content: '全局任务', status: 'pending' }], stickyKeyOf({}))
  check('FIX14-2 无 sessionId：退化为全局键', stickyKeyOf({}), '__global__')
  check('FIX14-2 无 sessionId：全局粘性仍生效', todosOf(null, stickyKeyOf({})).list[0].content, '全局任务')
  clearStickyTodos()
}
console.log('\n[0b] 陈旧 in_progress 降级为 paused（"一直在任务中"回归）')
//
// 2026-11-21 用户反馈：「为什么现在这个 update.md 一直在任务中？」
//
// 场景：上一轮最后一条 todo 停在 in_progress，模型没标完成就结束了回合；
// 粘性记忆把它原样保留到后续所有回合，面板于是永远显示「进行中」+ 动画，
// 但实际上什么都没在跑 —— 动画在说谎。
//
// 规则：stale=true 时把 in_progress 降级为 paused（静态空心点，无动画）。
{
  const live = markStaleInProgress([
    { content: 'A', status: 'completed' },
    { content: 'B', status: 'in_progress' },
    { content: 'C', status: 'pending' },
  ], false)
  check('本轮权威值：in_progress 保持', live[1].displayStatus, 'in_progress')
  check('本轮权威值：status 不变', live[1].status, 'in_progress')
  check('本轮权威值：completed 保持', live[0].displayStatus, 'completed')
}
{
  const staleList = markStaleInProgress([
    { content: 'A', status: 'completed' },
    { content: 'B', status: 'in_progress' },
    { content: 'C', status: 'pending' },
  ], true)
  check('陈旧值：in_progress 降级为 paused', staleList[1].displayStatus, 'paused')
  check('陈旧值：原始 status 仍保留（数据不篡改）', staleList[1].status, 'in_progress')
  check('陈旧值：completed 不受影响', staleList[0].displayStatus, 'completed')
  check('陈旧值：pending 不受影响', staleList[2].displayStatus, 'pending')
  check('条数不变（不丢任务）', staleList.length, 3)
}
{
  // 进度统计：paused 不算 active（没有东西在跑）
  const staleList = markStaleInProgress([
    { content: 'A', status: 'completed' },
    { content: 'B', status: 'in_progress' },
    { content: 'C', status: 'pending' },
  ], true)
  const stats = computeProgress(staleList)
  check('paused 不计入 active', stats.active, 0)
  check('paused 计入 pending（未完成）', stats.pending, 2)
  check('completed 仍正确计数', stats.completed, 1)
  check('percent 只按真正完成算', stats.percent, 33)
}
{
  // 脏 status 归一
  const l = markStaleInProgress([
    { content: 'A', status: 'garbage' },
    { content: 'B', status: 'completed' },
  ], false)
  check('未知 status 归为 pending', l[0].displayStatus, 'pending')
  check('未知 status 的 status 也归一', l[0].status, 'pending')
}
{
  // 空列表安全
  check('空列表 → 空', markStaleInProgress([], true).length, 0)
  check('null → 空', markStaleInProgress(null, true).length, 0)
}

console.log('\n[0c] 粘性缓存上限（M8：STICKY_MAX 淘汰）')
//
// L1-C M8 变异：删掉 client.js 的 STICKY_MAX 淘汰块，test-client 202/0 仍全绿。
// STICKY_MAX=32 表示最多记 32 个 scope；写第 33 个权威值时最早的必须被淘汰。
// 这里不引用内部变量（__test 未导出 STICKY_MAX），先从源码读出上限，
// 再构造比它多 1 个 scope，从粘性缓存反查最早 scope 是否已空。
{
  clearStickyTodos()
  const maxMatch = /const STICKY_MAX = (\d+)/.exec(source)
  const stickyMax = maxMatch === null ? 32 : Number(maxMatch[1])
  check('M8-1：STICKY_MAX 存在且为合理正整数',
    maxMatch !== null && Number.isInteger(stickyMax) && stickyMax > 0 && stickyMax <= 4096, true)
  for (let index = 0; index <= stickyMax; index += 1) {
    todosOf([{ content: 'M8-' + index, status: 'pending' }], 'm8-scope-' + index)
  }
  check('M8-2：最早的 scope 已被淘汰（删掉淘汰块则读到 1 条）',
    todosOf(null, 'm8-scope-0').list.length, 0)
  check('M8-3：最新的 scope 仍在',
    todosOf(null, 'm8-scope-' + stickyMax).list[0]?.content, 'M8-' + stickyMax)
  let retained = 0
  for (let index = 0; index <= stickyMax; index += 1) {
    if (todosOf(null, 'm8-scope-' + index).list.length > 0) retained += 1
  }
  check('M8-4：缓存恰好保留 STICKY_MAX 个 scope（删掉淘汰块则为 STICKY_MAX+1）',
    retained, stickyMax)
  clearStickyTodos()
}

console.log('\n[1] 进度计算')
check('null → total 0', computeProgress(null).total, 0)
check('undefined → total 0', computeProgress(undefined).total, 0)
check('非数组 → total 0', computeProgress('nope').total, 0)
check('空数组 → percent 0', computeProgress([]).percent, 0)
{
  const stats = computeProgress([
    { content: 'A', status: 'completed' },
    { content: 'B', status: 'completed' },
    { content: 'C', status: 'in_progress' },
    { content: 'D', status: 'pending' },
  ])
  check('混合：total', stats.total, 4)
  check('混合：completed', stats.completed, 2)
  check('混合：active', stats.active, 1)
  check('混合：pending', stats.pending, 1)
  check('混合：percent = round(2/4*100)', stats.percent, 50)
}
{
  const stats = computeProgress([{ content: 'A', status: 'completed' }])
  check('全部完成 → 100%', stats.percent, 100)
}
{
  const stats = computeProgress([{ content: 'A', status: 'pending' }, { content: 'B', status: 'pending' }])
  check('全部待办 → 0%', stats.percent, 0)
}
{
  const stats = computeProgress([
    { content: 'A', status: 'completed' },
    { content: '', status: 'pending' },
    { content: '   ', status: 'pending' },
    null,
    { content: 'B', status: 'pending' },
    { status: 'pending' },
  ])
  check('过滤空内容/坏项后 total', stats.total, 2)
}
{
  const stats = computeProgress([
    { content: 'A', status: 'completed' },
    { content: 'B', status: 'completed' },
    { content: 'C', status: 'completed' },
  ])
  check('3/3 → 100%', stats.percent, 100)
}
{
  const stats = computeProgress([
    { content: 'A', status: 'completed' },
    { content: 'B', status: 'pending' },
    { content: 'C', status: 'pending' },
  ])
  check('1/3 → 33%（向下取整）', stats.percent, 33)
}
// ── X8 盲区补强（第 10 次审计发现）──
//
// 旧断言只覆盖了整除的情况（2/4=50、3/3=100、1/3=33），
// 所以把 Math.floor 改回 Math.round 测试仍全绿。
// 下面两条是真正的边界：round 会让 199/200 显示 100%（明明没做完却报完成、还转绿）。
{
  const many = Array.from({ length: 200 }, (_, index) => ({
    content: 'T' + index,
    status: index < 199 ? 'completed' : 'pending',
  }))
  const stats = computeProgress(many)
  check('X8：199/200 必须是 99%，不能是 100%（改回 Math.round 则红）', stats.percent, 99)
  check('X8：199/200 未全部完成', stats.completed === stats.total, false)
}
{
  // 29/100 是 IEEE754 陷阱：先除后乘会得 28.999…，floor 成 28。必须整数运算。
  const hundred = Array.from({ length: 100 }, (_, index) => ({
    content: 'H' + index,
    status: index < 29 ? 'completed' : 'pending',
  }))
  check('X8：29/100 是 29%（先除后乘会得 28）', computeProgress(hundred).percent, 29)
}
{
  // 1/200 = 0.5% → floor 成 0，绝不能进位到 1%
  const tiny = Array.from({ length: 200 }, (_, index) => ({
    content: 'Y' + index,
    status: index < 1 ? 'completed' : 'pending',
  }))
  check('X8：1/200 向下取整为 0%（round 会得 1%）', computeProgress(tiny).percent, 0)
}

console.log('\n[2] 状态规整')
check('completed 原样', normalizeStatus('completed'), 'completed')
check('in_progress 原样', normalizeStatus('in_progress'), 'in_progress')
check('pending 原样', normalizeStatus('pending'), 'pending')
check('未知状态兜底 pending', normalizeStatus('weird'), 'pending')
check('undefined 兜底 pending', normalizeStatus(undefined), 'pending')

console.log('\n[3] 渲染：无数据时常驻（空状态）')
// ── H1-01 盲区补强（第 10 次审计发现）──
//
// 旧测试只断言"apply 注册了组件"，但 grep 'header.actions|order|removeStyle' 零命中。
// 于是把槽位退回 subagent.footer、删掉 order、删掉 removeStyle 的 ctx.effect，
// test-client 全部仍 49/0 绿 —— G2 的三处修复零测试保护。
const slotCapture = (() => {
  const captured = { injected: [], registered: [], effects: [] }
  const fakeCtx = {
    slots: {
      inject(name, factory) {
        captured.injected.push(name)
        // 模拟真实 slots.inject：factory 返回一个 register 结果
        return factory()
      },
      register(spec, component) {
        captured.registered.push({ spec, component })
        return () => {}
      },
    },
    effect(fn) { captured.effects.push(fn); return () => {} },
    logger: { warn: () => {} },
    // 【变更 M2 合并】合并包的 apply 先装配徽标区，它除 slots 外还需要
    // 必需的 locale（模块 inject: ['slots','locale']）与可选注入通道
    // ctx.inject / ctx.get。这里给测试替身补最小实现：可选注入回调**不执行**
    //（等价「可选服务缺席」），locale.bind 返回恒等 t。
    locale: { register() {}, bind() { return (key) => key } },
    get: () => undefined,
    inject() { return () => {} },
  }
  mod.apply(fakeCtx)
  return captured
})()
// 【变更 M2 合并】注册顺序＝槽位 order：registered[0] 徽标（order 11）、
// registered[1] 面板（order 12）。面板组件仍在第二项。
const Panel = slotCapture.registered[1]?.component
ok('apply 注册了组件', typeof Panel === 'function')

// 【变更 M2 合并】下面 4 条断言的口径从「只有面板一项」扩成「两项都钉住」：
// 面板仍在 registered[1] 按原值核对（order 12 / id team-preflight.progress），
// 徽标在 registered[0]（order 11 / id subagent-route-badge / locale NS）一并钉住。
// 断言**条数不变**，覆盖面只增不减。
check('H1-01【变更 M2】注入的是常驻槽位 conversation.session.header.actions（徽标+面板各一次；退回 subagent.footer 则红）',
  slotCapture.injected, ['conversation.session.header.actions', 'conversation.session.header.actions'])
check('H1-01【变更 M2】register 的槽位名一致（两侧同槽位；第 2 元同时钉住徽标的 locale NS）',
  slotCapture.registered.map((entry) => [entry?.spec?.name, entry?.spec?.locale]),
  [['conversation.session.header.actions', 'subagent-route-badge'],
    ['conversation.session.header.actions', undefined]])
check('H1-01【变更 M2】order 必须是 [11 徽标, 12 面板]（官方子代理 10；删掉 order 则红）',
  slotCapture.registered.map((entry) => entry?.spec?.order), [11, 12])
check('H1-01【变更 M2】槽位 id 必须唯一（徽标 subagent-route-badge / 面板 team-preflight.progress）',
  slotCapture.registered.map((entry) => entry?.spec?.id), ['subagent-route-badge', 'team-preflight.progress'])
ok('H1-01：注册了卸载 effect（删掉 removeStyle 的 ctx.effect 则红）',
  slotCapture.effects.length >= 1)

// 源码级：<style> 必须带 data-plugin 标记，removeStyle 只删自己那份。
//
// ⚠️ 不能用 source.includes('data-plugin') —— 注释与 PLUGIN_ID 常量里也有这串，
// 删掉真正的 setAttribute 后仍为 true（实测 Y4 变异逃逸）。
// 必须匹配**完整的调用语句**。
ok('H1-01：style 元素真的 setAttribute data-plugin（删掉该语句则红）',
  source.includes("element.setAttribute('data-plugin', PLUGIN_ID)"))
ok('H1-01：有 removeStyle 函数', source.includes('function removeStyle'))
ok('H1-01：removeStyle 校验 data-plugin 后才删（去掉校验会误删他人 style）',
  /element\.getAttribute\('data-plugin'\)\s*!==\s*PLUGIN_ID\)\s*return/.test(source))

// render(todos, expanded) —— 第 2 参数控制折叠状态。
// 默认**收起**（与组件默认一致），传 true 展开看完整列表。
//
// 面板数据源是官方 `todos` 投影（模型自己的计划），配粘性记忆跨轮常驻。
// 每个 render 用独立 __scopeId，避免粘性记忆在测试用例之间串味。
let renderScope = 0
const render = (todos, expanded = false) => Panel({
  useProjection: (key) => (key === 'todos' ? todos : undefined),
  __scopeId: 'test-' + (renderScope++),
  // 测试替身：把 useExpanded 的 hook 换成受控值。
  // 真实运行时 useExpanded 读 React.useState；这里通过 props 注入覆盖。
  __forceExpanded: expanded,
})
// 2026-11-23 用户要求「任务常驻」：只要槽位给了投影钩子，三投影全空也必须渲染，
// 收起态显示 0/0；只有「连投影钩子都没有」的旧宿主才返回 null。
ok('null todos → 仍渲染（常驻）', render(null) !== null)
ok('[] → 仍渲染（常驻）', render([]) !== null)
ok('undefined → 仍渲染（常驻）', render(undefined) !== null)
check('useProjection 缺失 → null（旧宿主兜底）', Panel({}), null)

console.log('\n[3a] 组件级粘性作用域（M4：render 调用点必须优先读 sessionId）')
//
// L1-C M4 变异：把 client.js 的 stickyKeyOf(props) 调用点退回 props?.__scopeId。
// 旧测试 196/0（现 202/0）全绿 —— 因为所有 render() 都注入 __scopeId、从不传 sessionId。
// 生产槽位 conversation.session.header.actions 传的是 sessionId，
// 退回旧实现会让所有会话落到同一个 __scopeId key（跨会话串味）。
//
// 两层鉴别：
//   1) getter 计数：正确实现的 ?? 短路不会读 __scopeId（读了就说明调用点退化了）；
//   2) 从粘性缓存反查：render 必须把权威 todos 写到 sessionId 作用域，
//      而不是同一个 __scopeId 作用域 —— 纯看渲染输出不行，stale 值会被隐藏。
{
  clearStickyTodos()
  let scopeIdReads = 0
  const propsA = {
    useProjection: (key) => (key === 'todos' ? [{ content: 'M4-A 的任务', status: 'pending' }] : undefined),
    sessionId: 'm4-session-A',
    get __scopeId() { scopeIdReads += 1; return 'm4-shared-scope' },
  }
  const treeA = Panel(propsA)
  ok('M4-1：A 会话有本轮 todos 时正常渲染', treeA !== null && treeA !== undefined)
  check('M4-2：render 期未读取 __scopeId（stickyKeyOf 优先用 sessionId）', scopeIdReads, 0)
  check('M4-3：粘性写入 sessionId 作用域 A',
    todosOf(null, 'm4-session-A').list[0]?.content, 'M4-A 的任务')
  check('M4-4：相同 __scopeId 的共享作用域未被写入',
    todosOf(null, 'm4-shared-scope').list.length, 0)

  // 第二个会话与 A 只有 sessionId 不同、__scopeId 完全相同：读不到 A 的粘性。
  Panel({
    useProjection: (key) => (key === 'todos' ? null : undefined),
    sessionId: 'm4-session-B',
    __scopeId: 'm4-shared-scope',
  })
  check('M4-5：B 会话读不到 A 的粘性（跨会话不串味）',
    todosOf(null, 'm4-session-B').list.length, 0)
  check('M4-6：A 的粘性仍在 A 名下',
    todosOf(null, 'm4-session-A').list[0]?.content, 'M4-A 的任务')
  check('M4-7：B 渲染后共享作用域仍为空（B 未把自己写进去）',
    todosOf(null, 'm4-shared-scope').list.length, 0)
  clearStickyTodos()
}

console.log('\n[3b] stale 不再隐藏面板（常驻；行按原规则降级为 paused）')
//
// 2026-11-23 用户要求「任务常驻」：todos 投影每轮清空后，上轮粘性列表仍然显示，
// 但 stale === true 的行必须按原规则把 in_progress 降级为 paused（静态、不假装运行）。
{
  clearStickyTodos()
  const KEY = 'hide-stale'
  // 先写入权威值（模拟上一轮跑过任务）
  const live = Panel({
    useProjection: (k) => (k === 'todos' ? [{ content: '上一轮任务', status: 'in_progress' }] : undefined),
    __scopeId: KEY,
  })
  ok('本轮有权威 todos → 渲染', live !== null && live !== undefined)

  // 同一作用域，投影变 null（新回合开始）→ 面板常驻，不再返回 null
  const staleRender = Panel({
    useProjection: (k) => (k === 'todos' ? null : undefined),
    __scopeId: KEY,
    __forceExpanded: true,
  })
  ok('投影为 null（上轮残留）→ 仍渲染（常驻）', staleRender !== null)
  const stalePlanRows = planRowsOf(staleRender)
  check('stale 时本轮计划列表仍显示', stalePlanRows.length, 1)
  check('stale 行降级为 paused', stalePlanRows[0]?.props?.['data-display-status'], 'paused')
  check('stale 行内容保留', stalePlanRows[0]?.props?.title, '上一轮任务')

  // 再次确认：undefined 同样不隐藏
  const again = Panel({
    useProjection: (k) => (k === 'todos' ? undefined : undefined),
    __scopeId: KEY,
  })
  ok('undefined 同样常驻', again !== null)

  // 本轮重新写 todos → 覆盖粘性值，stale 标记消失
  const revived = Panel({
    useProjection: (k) => (k === 'todos' ? [{ content: '本轮任务', status: 'in_progress' }] : undefined),
    __scopeId: KEY,
    __forceExpanded: true,
  })
  ok('本轮重新写 todos → 恢复正常', revived !== null)
  check('恢复后没有「上轮」标记',
    revived.children[0].children.some((child) => child?.props?.className === 'tp-stale-tag'), false)
  clearStickyTodos()
}

console.log('\n[4] 渲染：展开态浮层（createPortal 二级菜单）')
//
// 用户反馈：展开不该把页头撑高，应该像子代理切换器 / 模型选择器那样用浮层二级菜单。
// 官方做法（dsh-client-ui-model-selection / dsh-client-ui-subagent）：
//   trigger 在页头，menu 用 createPortal 挂到 document.body，
//   两者共用同一个 --anchor 变量，menu 的 CSS 用 position-anchor + anchor() 定位。
{
  const tree = render([
    { content: '审查模块 A', status: 'in_progress' },
    { content: '审查模块 B', status: 'completed' },
    { content: '审查模块 C', status: 'pending' },
  ], true)
  ok('返回 div（不是 section）', tree && tree.type === 'div')
  check('带 data 属性', tree.props['data-team-preflight-progress'], '')
  check('展开态 data-expanded', tree.props['data-expanded'], 'true')
  // 结构：[0] 触发器、[1] portal 出来的菜单
  check('展开态有 2 个子元素（触发器 + 菜单）', tree.children.length, 2)

  const trigger = tree.children[0]
  check('触发器 class', trigger.props.className, 'tp-trigger')
  check('触发器 aria-haspopup', trigger.props['aria-haspopup'], 'dialog')
  check('触发器 aria-expanded=true', trigger.props['aria-expanded'], 'true')
  // 触发器内部顺序：[0] 标题 [1] track [2] count [3] chevron（展开时无 current）
  check('触发器含进度条', trigger.children[1].props.role, 'progressbar')
  // 2026-11-26：汇总条口径改为「子代理完成度」（用户要求）——本用例只有 todos、
  // 没有派遣子代理 → 空条 0%（todos 的 1/3 33% 不再进入汇总条，见 [PB] 一节）。
  check('触发器 aria-valuenow = 0（无派遣子代理）', trigger.children[1].props['aria-valuenow'], 0)
  check('触发器计数文本（子代理口径 0/0）', trigger.children[2].children[0], '0/0 · 0%')

  const menu = tree.children[1]
  ok('菜单是 portal 元素', menu && menu.type === '__PORTAL__')
  const dialog = menu.children[0]
  check('菜单 class', dialog.props.className, 'tp-menu')
  // reduced-motion 用属性选择器，必须真的挂在渲染树节点上（含 portal 出去的菜单），
  // 只做字符串断言会让「选择器指向不存在类名」的缺陷逃逸（R2 修复）。
  check('菜单根节点带 data-team-preflight-progress（portal 后仍能被媒体查询命中）',
    dialog.props['data-team-preflight-progress'], '')
  check('菜单 role', dialog.props.role, 'dialog')
  // 菜单内部：[0] menu-head [1] agents 节 [2] shared 节 [3] plan 节（W6 三节常驻）
  check('菜单有 4 个子块（head + 三节）', dialog.children.length, 4)
  const rows = dialog.children[3].children[1].children
  check('菜单里 3 行', rows.length, 3)
  check('第 1 行 in_progress', rows[0].props['data-status'], 'in_progress')
  check('第 2 行 completed', rows[1].props['data-status'], 'completed')
  check('第 3 行 pending', rows[2].props['data-status'], 'pending')
  ok('第 1 行 class 含 tp-in_progress', rows[0].props.className.includes('tp-in_progress'))
  ok('第 2 行 class 含 tp-completed', rows[1].props.className.includes('tp-completed'))

  // 关键：trigger 与 menu 必须共用同一个 anchor 变量，否则浮层定位不到触发器
  const triggerAnchor = trigger.props.style && trigger.props.style['--tp-anchor']
  const menuAnchor = dialog.props.style && dialog.props.style['--tp-anchor']
  ok('触发器声明了 anchor 变量', typeof triggerAnchor === 'string' && triggerAnchor.startsWith('--tp-anchor'))
  check('菜单与触发器共用同一个 anchor', menuAnchor, triggerAnchor)
}

console.log('\n[4b] 渲染：收起态只占一行（不撑高页头）')
{
  const tree = render([
    { content: '审查模块 A', status: 'in_progress' },
    { content: '审查模块 B', status: 'completed' },
    { content: '审查模块 C', status: 'pending' },
  ])
  ok('默认收起时仍渲染 div', tree && tree.type === 'div')
  check('收起态 data-expanded=false', tree.props['data-expanded'], 'false')
  check('收起态只有触发器，没有菜单', tree.children.length, 1)
  const trigger = tree.children[0]
  check('收起态触发器 class', trigger.props.className, 'tp-trigger')
  check('收起态 aria-expanded=false', trigger.props['aria-expanded'], 'false')
  check('收起态 aria-controls 未设置', trigger.props['aria-controls'], undefined)
  // 2026-11-21 用户反馈：「当收缩的时候可以不需要去显示当前的任务了」
  // 收起态只保留 标题 + 进度条 + 计数 + chevron，不再显示当前任务
  ok('收起态不显示当前任务（已按用户要求移除）',
    !trigger.children.some((c) => c && c.props && c.props.className === 'tp-current'))
  ok('收起态有 chevron 提示可展开', trigger.children[3] !== undefined)
  check('收起态子元素数 = 4（标题/进度条/计数/chevron）', trigger.children.length, 4)
}
{
  const tree = render([
    { content: 'A', status: 'completed' },
    { content: 'B', status: 'completed' },
  ])
  ok('全部完成且收起时同样是 4 个子元素', tree.children[0].children.length, 4)
}

console.log('\n[5] 渲染：菜单全展示 + 滚动（不再截断）')
{
  const many = Array.from({ length: 9 }, (_, i) => ({ content: 'T' + i, status: 'pending' }))
  const tree = render(many, true)
  // 展开态：[0] 触发器 [1] portal → 菜单；菜单：[0] head [1] agents [2] shared [3] plan
  const menu = tree.children[1].children[0]
  // 2026-11-21 用户反馈：「不显示完全的，或者没有滚动条的」
  // 改为全部展示，由 CSS max-height + overflow-y 滚动
  check('9 条全部渲染（不再截断为 6）', menu.children[3].children[1].children.length, 9)
  check('不再有「+N 项」截断提示',
    menu.children.some((child) => String(child?.props?.className ?? '').includes('tp-more')), false)
  ok('菜单 CSS 有 overflow-y 滚动', /\.tp-menu\{[^}]*overflow-y:\s*auto/.test(source))
  ok('菜单 CSS 有 overscroll-behavior（防滚动穿透）', source.includes('overscroll-behavior:contain'))
}
{
  // 2026-11-26：转绿判据改为**子代理**全部跑成（1 个 agent → 1/1 · 100%）。
  const NOW = 1700000000000
  const tree = Panel({
    useProjection: (key) => {
      if (key === 'todos') return [{ content: 'A', status: 'completed' }]
      if (key === 'subagentCatalog') return [{ id: 'pb-100', createdAt: NOW - 60000, mode: 'continuable', name: 'PB' }]
      if (key === 'subagentRoundEpoch') return { epochTime: NOW - 300000, seq: 1 }
      return undefined
    },
    useSessions: (selector) => selector({ byId: {
      'pb-100': { projectionValues: { subagentTiming: { settledMs: 5000, lastTurnCompleted: true } } },
    } }),
    __scopeId: 'pb-done-100',
    __forceExpanded: true,
    __now: NOW,
  })
  const trigger = tree.children[0]
  // 触发器：[0] 标题 [1] track [2] count [3] chevron（展开时无 current）
  ok('100% 时 fill 带 tp-done', trigger.children[1].children[0].props.className.includes('tp-done'))
  check('100% 时宽度', trigger.children[1].children[0].props.style.width, '100%')
  check('100% 时计数文本', trigger.children[2].children[0], '1/1 · 100%')
}

console.log('\n[6b] Rules of Hooks：hook 数量必须恒定（React error #310 回归）')
//
// 2026-11-21 真实事故：useExpanded() 写在 `if (stats.total === 0) return null`
// 之后。于是「无任务 → 少调一个 hook」「有任务 → 多调一个 hook」，
// React 抛 error #310（Rendered more hooks than during the previous render），
// 会话头部整个崩溃，面板根本不显示（用户实测「根本没有变化」+ 控制台红字）。
//
// 这里用**计数型 React 替身**：记录每次渲染实际调用了几个 hook，
// 只要「无任务」与「有任务」两次渲染的 hook 数不同，就判定违规。
{
  // 独立加载一份 client.js，注入会计数的 React 替身
  let hooksCalled = 0
  const countingReact = {
    createElement,
    useState(initial) {
      hooksCalled += 1
      return [initial, () => {}]
    },
    useEffect() { hooksCalled += 1 },
  }
  const requireCounting = (name) => {
    if (name === 'react') return countingReact
    throw new Error('unexpected require: ' + name)
  }
  let spec2 = null
  const fakeWindow2 = { __ModuleLoader__: { load(input) { spec2 = input } } }
  new Function('window', source)(fakeWindow2)
  const mod2 = spec2.factory(requireCounting)
  const registered2 = []
  mod2.apply({
    slots: { inject(n, f) { f() }, register(def, comp) { registered2.push(comp); return () => {} } },
    effect(f) { try { f() } catch {} },
  })
  const Panel2 = registered2[0]

  // 场景 A：无任务（常驻空面板；hook 仍必须全部调用）
  hooksCalled = 0
  const emptyResult = Panel2({ useProjection: (k) => (k === 'todos' ? null : undefined), __scopeId: 'hooks-empty' })
  const hooksWhenEmpty = hooksCalled

  // 场景 B：有任务（完整渲染）
  hooksCalled = 0
  const fullResult = Panel2({
    useProjection: (k) => (k === 'todos' ? [{ content: 'X', status: 'in_progress' }] : undefined),
    __scopeId: 'hooks-full',
  })
  const hooksWhenFull = hooksCalled

  ok('无任务时仍渲染常驻面板（不是 null）', emptyResult !== null && emptyResult !== undefined)
  ok('有任务时确实渲染', fullResult !== null && fullResult !== undefined)
  // 核心断言：两次渲染的 hook 数量必须相同（含 useState）
  check('hook 数量恒定（无任务 vs 有任务）', hooksWhenEmpty, hooksWhenFull)
  ok('每次渲染至少调用 1 个 hook（证明计数替身生效）', hooksWhenFull >= 1)

  // 场景 C：连续多次渲染，hook 数不得漂移
  hooksCalled = 0
  Panel2({ useProjection: (k) => (k === 'todos' ? [{ content: 'A', status: 'pending' }] : undefined), __scopeId: 'hooks-c1' })
  const h1 = hooksCalled
  hooksCalled = 0
  Panel2({ useProjection: (k) => (k === 'todos' ? null : undefined), __scopeId: 'hooks-c1' })
  const h2 = hooksCalled
  hooksCalled = 0
  Panel2({ useProjection: (k) => (k === 'todos' ? [{ content: 'B', status: 'completed' }] : undefined), __scopeId: 'hooks-c1' })
  const h3 = hooksCalled
  check('连续三轮 hook 数一致（有→无→有）', [h1, h2, h3], [h1, h1, h1])
}

console.log('\n[5b] 浮层定位（CSS Anchor Positioning）')
//
// 官方模型选择器 / 子代理切换器都用这套：trigger 与 menu 共用 --anchor 变量，
// menu 的 CSS 写 position-anchor: var(--anchor) + anchor() 定位。
// 这套不依赖 JS 计算位置，也不需要监听 scroll/resize。
{
  ok('CSS 含 position-anchor', source.includes('position-anchor'))
  ok('CSS 含 anchor(bottom) 向下展开', source.includes('anchor(bottom)'))
  ok('CSS 含 anchor(right) 对齐', source.includes('anchor(right)'))
  ok('菜单 z-index 足够高（盖住内容）', /z-index:\s*1[0-9]{3}/.test(source))
  ok('菜单有 elevation 阴影', source.includes('box-shadow'))
  ok('触发器有 aria-haspopup', source.includes("'aria-haspopup'"))

  // ── 2026-11-21 事故回归：少了这两条，菜单会落进文档流跑到页面末尾 ──
  //
  // 1) 触发器必须有 anchor-name —— 否则 position-anchor 找不到锚点
  // 2) 菜单必须有 position: fixed —— 否则 top/right/anchor() 全部失效
  // 官方 model-selection 的 .trigger/.menu 同样成对出现。
  ok('触发器声明 anchor-name（否则 position-anchor 无锚点）',
    /\.tp-trigger\{[^}]*anchor-name:\s*var\(--tp-anchor\)/.test(source))
  ok('菜单声明 position:fixed（否则掉进文档流）',
    /\.tp-menu\{[^}]*position:\s*fixed/.test(source))
  // 抽出 .tp-menu 的规则体做精确检查
  const menuRule = (source.match(/\.tp-menu\{([^}]*)\}/) ?? [])[1] ?? ''
  ok('菜单规则里同时有 position-anchor 与 position:fixed',
    menuRule.includes('position-anchor') && menuRule.includes('position:fixed'))
  ok('菜单规则里没有残留的 bottom:calc(anchor(top))（改为向下展开）',
    !menuRule.includes('anchor(top)'))
}

console.log('\n[5c] 降级：无 react-dom 时只渲染触发器（不崩）')
{
  // 重新加载一份 client.js，让 require('react-dom') 抛错
  let spec3 = null
  const fakeWindow3 = { __ModuleLoader__: { load(i) { spec3 = i } } }
  new Function('window', source)(fakeWindow3)
  const requireNoDom = (name) => {
    if (name === 'react') return { createElement }
    if (name === 'react-dom') throw new Error('react-dom not available')
    throw new Error('unexpected: ' + name)
  }
  const mod3 = spec3.factory(requireNoDom)
  const reg3 = []
  mod3.apply({ slots: { inject(n, f) { f() }, register(d, c) { reg3.push(c); return () => {} } }, effect(f) { try { f() } catch {} } })
  const Panel3 = reg3[0]
  const tree = Panel3({
    useProjection: (k) => (k === 'todos' ? [{ content: 'X', status: 'in_progress' }] : undefined),
    __scopeId: 'no-dom',
    __forceExpanded: true,
  })
  ok('无 react-dom 时不崩', tree !== null && tree !== undefined)
  check('无 react-dom 时只有触发器（无 portal 菜单）', tree.children.length, 1)
  check('无 react-dom 时 data-expanded 仍为 false', tree.props['data-expanded'], 'false')
}

console.log('\n[6c] 浮层外部点击 / Esc 关闭')
//
// 2026-11-22 用户反馈（附截图）：展开进度浮层后去点子代理模型选择器，
// 两个浮层同时开着，进度浮层被压在下层且**不会自己关**。
// 期望与官方菜单一致：开一个关另一个（外部点击即收）。
//
// 这一节用带真实 useState/useEffect 语义的替身驱动：
//   - useState 用可变 state + setter，手动重渲染
//   - useEffect 在每次渲染后按 React 语义执行（先 cleanup 旧的，再跑新的）
{
  let stateValue = false
  let setter = null
  let effectFn = null
  let cleanup = null
  const reactReal = {
    createElement,
    useState(initial) {
      if (setter === null) { stateValue = initial; setter = (next) => { stateValue = typeof next === 'function' ? next(stateValue) : next } }
      return [stateValue, setter]
    },
    useEffect(fn) { effectFn = fn },
    useId: () => 'close-test-id',
  }
  const listeners = new Map()
  const docStub = {
    body: { __isBody: true },
    getElementById: () => null,
    createElement: () => ({ setAttribute() {}, remove() {}, textContent: '' }),
    head: { appendChild() {} },
    addEventListener(type, fn) { listeners.set(type, fn) },
    removeEventListener(type) { listeners.delete(type) },
  }
  const prevDoc = globalThis.document
  globalThis.document = docStub
  try {
    let spec4 = null
    new Function('window', source)({ __ModuleLoader__: { load(i) { spec4 = i } } })
    const mod4 = spec4.factory((n) => {
      if (n === 'react') return reactReal
      if (n === 'react-dom') return { createPortal }
      throw new Error('unexpected require: ' + n)
    })
    const reg4 = []
    mod4.apply({
      slots: { inject(n, f) { f() }, register(d, c) { reg4.push(c); return () => {} } },
      effect(f) { try { f() } catch { /* 忽略 */ } },
    })
    const P = reg4[0]
    const TODO = [{ content: 'A', status: 'in_progress' }]
    const props = { useProjection: (k) => (k === 'todos' ? TODO : undefined), __scopeId: 'close-test' }
    const step = (p2) => {
      const tree = P(p2)
      if (cleanup !== null) { cleanup(); cleanup = null }
      if (effectFn !== null) { const fn = effectFn; effectFn = null; cleanup = fn() ?? null }
      return tree
    }

    const t1 = step(props)
    check('初始收起', t1.props['data-expanded'], 'false')
    check('收起时没有 pointerdown 监听', listeners.size, 0)

    setter(true)
    const t2 = step(props)
    check('展开后有 2 个子元素（触发器 + 菜单）', t2.children.length, 2)
    ok('展开时注册了 pointerdown', listeners.has('pointerdown'))
    ok('展开时注册了 keydown', listeners.has('keydown'))

    // ① 点浮层内部 → 不关闭
    listeners.get('pointerdown')({ target: { closest: () => ({}) } })
    check('点浮层内部不关闭', stateValue, true)
    ok('点浮层内部后监听仍在', listeners.has('pointerdown'))

    // ② 点外部（例如子代理模型选择器）→ 关闭
    listeners.get('pointerdown')({ target: { closest: () => null } })
    check('点外部后关闭', stateValue, false)
    const t3 = step(props)
    check('关闭后渲染为收起态', t3.props['data-expanded'], 'false')
    ok('关闭后 pointerdown 监听已卸载', !listeners.has('pointerdown'))
    ok('关闭后 keydown 监听已卸载', !listeners.has('keydown'))

    // ③ Esc → 关闭
    setter(true)
    step(props)
    ok('再次展开重新注册 keydown', listeners.has('keydown'))
    listeners.get('keydown')({ key: 'Escape' })
    check('Esc 后关闭', stateValue, false)

    // ④ 非 Esc 按键不关闭
    setter(true)
    step(props)
    listeners.get('keydown')({ key: 'Enter' })
    check('Enter 不关闭', stateValue, true)

    // ⑤ target 为 null / 无 closest 不崩
    listeners.get('pointerdown')({ target: null })
    check('target 为 null 时按外部处理（关闭）', stateValue, false)
  } finally {
    globalThis.document = prevDoc
  }
}

console.log('\n[6d] 旧宿主（无投影钩子）：清理 document 监听 + 复位展开态（FIX15）')
//
// FIX15 的问题在旧宿主兜底路径上仍然存在：组件 return null 但并未卸载，
// 若 effect 不把「是否可投影」列入依赖，隐藏期间 document 监听仍存活、
// expandedState 停在 true —— 下一批数据出现时面板会以展开态自动弹出。
// 2026-11-23 起「无 todos」不再算隐藏（常驻空面板），只有槽位缺 useProjection
// 才返回 null —— 本节点用同款真实 useState/useEffect 替身覆盖那条兜底路径。
{
  let stateValue = false
  let setter = null
  let pendingEffect = null
  let activeCleanup = null
  let activeDeps = null
  const reactHidden = {
    createElement,
    useState(initial) {
      if (setter === null) {
        stateValue = initial
        setter = (next) => { stateValue = typeof next === 'function' ? next(stateValue) : next }
      }
      return [stateValue, setter]
    },
    useEffect(fn, deps) { pendingEffect = { fn, deps } },
    useId: () => 'hidden-test-id',
  }
  const listeners = new Map()
  const docStub = {
    body: { __isBody: true },
    getElementById: () => null,
    createElement: () => ({ setAttribute() {}, remove() {}, textContent: '' }),
    head: { appendChild() {} },
    addEventListener(type, fn) { listeners.set(type, fn) },
    removeEventListener(type) { listeners.delete(type) },
  }
  const prevDoc = globalThis.document
  globalThis.document = docStub
  try {
    let spec5 = null
    new Function('window', source)({ __ModuleLoader__: { load(i) { spec5 = i } } })
    const mod5 = spec5.factory((n) => {
      if (n === 'react') return reactHidden
      if (n === 'react-dom') return { createPortal }
      throw new Error('unexpected require: ' + n)
    })
    const reg5 = []
    mod5.apply({
      slots: { inject(n, f) { f() }, register(d, c) { reg5.push(c); return () => {} } },
      effect(f) { try { f() } catch { /* 忽略 */ } },
    })
    const P = reg5[0]
    const sameDeps = (a, b) => a !== null && b !== null && a.length === b.length
      && a.every((value, index) => Object.is(value, b[index]))
    // 按 React 语义提交 effect：deps 变化才 cleanup 旧值并跑新值。
    const step = (props) => {
      const tree = P(props)
      const next = pendingEffect
      pendingEffect = null
      if (next === null) return tree
      if (activeDeps === null || !sameDeps(activeDeps, next.deps)) {
        if (activeCleanup !== null) { activeCleanup(); activeCleanup = null }
        activeCleanup = next.fn() ?? null
        activeDeps = next.deps
      }
      return tree
    }
    const TODO = [{ content: 'A', status: 'in_progress' }]
    const liveProps = {
      useProjection: (k) => (k === 'todos' ? TODO : undefined),
      __scopeId: 'hidden-fix15',
    }
    const legacyProps = { __scopeId: 'hidden-fix15' }

    // ① 有本轮权威 todos：收起态、无监听
    const t1 = step(liveProps)
    check('FIX15-2 初始为有任务（收起态）', t1 && t1.props['data-expanded'], 'false')
    check('FIX15-2 收起时不注册监听', listeners.size, 0)

    // ② 用户展开 → 注册监听
    setter(true)
    const t2 = step(liveProps)
    check('FIX15-2 展开态渲染菜单', t2 && t2.children.length, 2)
    ok('FIX15-2 展开时注册 pointerdown', listeners.has('pointerdown'))
    ok('FIX15-2 展开时注册 keydown', listeners.has('keydown'))

    // ③ 旧宿主（无投影钩子）→ 组件返回 null（未卸载），监听必须清理、展开态复位
    const t3 = step(legacyProps)
    check('FIX15-2 旧宿主无投影钩子时返回 null', t3, null)
    check('FIX15-2 隐藏后 document 监听被清理', listeners.size, 0)
    check('FIX15-2 隐藏期间 expandedState 复位为 false', stateValue, false)

    // ④ 下一批 todos 出现 → 默认收起，不得自动弹出
    const t4 = step(liveProps)
    check('FIX15-2 下一批 todos 出现时为收起态（不自动弹出）', t4 && t4.props['data-expanded'], 'false')
    check('FIX15-2 下一批 todos 出现时无监听', listeners.size, 0)
    setter(true)
    const t5 = step(liveProps)
    check('FIX15-2 恢复后仍可再次展开', t5 && t5.children.length, 2)
    check('FIX15-2 重新展开后监听恢复', listeners.size, 2)
  } finally {
    globalThis.document = prevDoc
  }
}
// 源码级护栏：外部点击/Esc 关闭逻辑必须存在（防止被回退）
ok('源码含外部点击关闭（closest 判定）', source.includes("closest('[data-team-preflight-progress]')"))
ok('源码含 Esc 关闭', source.includes("event.key === 'Escape'"))
ok('pointerdown 用 capture 阶段', source.includes("addEventListener('pointerdown', onPointerDown, true)"))
ok('只在展开时注册监听', source.includes('if (expandedState !== true) return undefined'))

console.log('\n[6e] 渲染期样式注入（M5：ensureStyle 调用与幂等）')
//
// L1-C 的 M9（任务书写 M5）：删掉 ProgressPanel 首行的 ensureStyle()，
// test-client 202/0 仍全绿 —— 样式注入没有任何覆盖。
// 这里用计数型 document 替身：
//   - 首次渲染必须 getElementById → createElement('style') → head.appendChild；
//   - 第二次渲染必须命中 id 幂等守卫：不再创建、不再挂载，但仍做存在性检查。
// 删掉 ensureStyle() 调用 → get/create/append 全为 0，M5-2/3/4 红；
// 删掉 ensureStyle 内部的 getElementById 幂等守卫 → 第二次重复创建，M5-7/8 红。
{
  clearStickyTodos()
  const calls = { get: 0, create: 0, append: 0 }
  const styles = new Map()
  const styleDoc = {
    body: { __isBody: true },
    getElementById(id) {
      calls.get += 1
      return styles.get(id) ?? null
    },
    createElement(tag) {
      if (tag !== 'style') throw new Error('unexpected createElement: ' + tag)
      calls.create += 1
      const element = {
        id: '',
        textContent: '',
        attributes: {},
        setAttribute(name, value) { this.attributes[name] = value },
        getAttribute(name) { return this.attributes[name] ?? null },
        remove() { styles.delete(this.id) },
      }
      return element
    },
    head: {
      appendChild(element) {
        calls.append += 1
        styles.set(element.id, element)
        return element
      },
    },
  }
  const previousDocument = globalThis.document
  globalThis.document = styleDoc
  try {
    const props = {
      useProjection: (key) => (key === 'todos' ? [{ content: 'M5 任务', status: 'in_progress' }] : undefined),
      __scopeId: 'm5-ensure-style',
    }
    const first = Panel(props)
    ok('M5-1：首次渲染返回面板', first !== null && first !== undefined)
    check('M5-2：渲染期调用了 getElementById（删掉 ensureStyle() 则为 0）', calls.get >= 1, true)
    check('M5-3：首次渲染创建 1 个 style', calls.create, 1)
    check('M5-4：首次渲染挂载 1 个 style', calls.append, 1)
    const styleElement = styles.get(STYLE_ID)
    ok('M5-5：style 元素的 id 是 STYLE_ID', styleElement !== undefined)
    check('M5-6：style 元素带 data-plugin 标记',
      styleElement?.getAttribute('data-plugin'), 'dsh-team-preflight')
    const getsAfterFirst = calls.get
    Panel(props)
    check('M5-7：重复渲染不再创建 style（幂等）', calls.create, 1)
    check('M5-8：重复渲染不再重复挂载', calls.append, 1)
    check('M5-9：重复渲染仍执行存在性检查（每帧 getElementById）', calls.get > getsAfterFirst, true)
  } finally {
    globalThis.document = previousDocument
  }
  clearStickyTodos()
}

console.log('\n[6] 样式与无障碍')
ok('CSS 含 tp-pulse 关键帧', source.includes('@keyframes tp-pulse'))
ok('CSS 含 tp-sweep 关键帧', source.includes('@keyframes tp-sweep'))
ok('CSS 含 tp-flash 关键帧', source.includes('@keyframes tp-flash'))
// ── reduced-motion 选择器必须命中渲染树（R2 修复）──
// 旧写法 .tp-panel 只定义了布局、渲染端从没用过：媒体查询命中 0 个元素，
// 动画对「减少动态效果」用户永不降级。下面把选择器与渲染树对照钉住。
const reducedRule = source.match(/@media \(prefers-reduced-motion:reduce\)\{([^}]*)\}/)
ok('CSS 尊重 prefers-reduced-motion（媒体查询存在）', source.includes('prefers-reduced-motion'))
ok('reduced-motion 用渲染树真实属性 data-team-preflight-progress 作选择器',
  reducedRule !== null && reducedRule[1].includes('[data-team-preflight-progress]'))
ok('reduced-motion 覆盖后代元素（[data-team-preflight-progress] *）',
  reducedRule !== null && reducedRule[1].includes('[data-team-preflight-progress] *'))
check('reduced-motion 不再使用未渲染的 .tp-panel 选择器',
  reducedRule !== null && reducedRule[1].includes('.tp-panel'), false)
ok('reduced-motion 同时关闭 animation 与 transition',
  reducedRule !== null
  && reducedRule[1].includes('animation:none!important')
  && reducedRule[1].includes('transition:none!important'))
check('属性选择器覆盖 4 个渲染挂载点（源码 ↔ 渲染树对照）',
  (source.match(/'data-team-preflight-progress':/g) ?? []).length, 4)
ok('CSS 使用官方 design token', source.includes('--dsw-alias-'))

console.log('\n[7] 共享任务：只保留 in_progress（挡住 86 条历史）')
//
// 用户反馈：「这个进度应该显示的是当前派出的子agent完成任务，不然去看官方的话
// 就会显示全部了，导致找很久，同时把当前派发的共享任务也拉出来」。
// agentTeam 是共享任务板，实测累积 86 条历史（completed/pending/deleted），
// 必须只保留 status === 'in_progress'，否则面板重新变成历史列表。
const { sharedTasksOf, currentAgentsOf } = mod.__test

/** 递归收集渲染树里的文本，用于断言「历史条目不出现」。 */
function collectText(node, out = []) {
  if (node === null || node === undefined) return out
  if (typeof node === 'string' || typeof node === 'number') { out.push(String(node)); return out }
  if (Array.isArray(node)) { for (const child of node) collectText(child, out); return out }
  if (typeof node === 'object' && Array.isArray(node.children)) collectText(node.children, out)
  return out
}
/** 展开态菜单节点。 */
function menuOf(tree) {
  return tree?.children?.[1]?.children?.[0] ?? null
}
/** 按 data-section 找小节（不存在返回 null）。 */
function sectionOf(tree, name) {
  const menu = menuOf(tree)
  return (menu?.children ?? []).find((child) => child && child.props && child.props['data-section'] === name) ?? null
}
/**
 * 本轮计划的行：只有计划一节时沿用旧结构（head + 裸 ul，无 data-section），
 * 与其他小节同时出现时才包在 data-section="plan" 里。两种都要能取到。
 */
function planRowsOf(tree) {
  const menu = menuOf(tree)
  for (const child of menu?.children ?? []) {
    if (child?.props?.['data-section'] === 'plan') return child.children?.[1]?.children ?? []
    if (child?.props?.className === 'tp-list') return child.children ?? []
  }
  return []
}
/** 某节的空状态行（找不到 → null）。W6：三节常驻，空节各有一行 data-empty="true"。 */
function emptyRowOf(tree, name) {
  const section = sectionOf(tree, name)
  if (section === null) return null
  return (section.children?.[1]?.children ?? []).find((row) => row?.props?.['data-empty'] === 'true') ?? null
}
/** 某节标题文本（找不到 → null）。 */
function sectionTitleOf(tree, name) {
  return sectionOf(tree, name)?.children?.[0]?.children?.[0] ?? null
}

/** 86 条历史任务：completed / pending / deleted 循环，全部不得显示。 */
const makeHistoryTasks = (count) => Array.from({ length: count }, (_, index) => ({
  id: 'task-hist-' + index,
  revision: 1,
  subject: '历史任务 ' + index,
  status: ['completed', 'pending', 'deleted'][index % 3],
  blockedBy: [],
  writeScopes: [],
}))
const ACTIVE_TASK = {
  id: 'task-live',
  revision: 3,
  subject: '当前子任务',
  status: 'in_progress',
  ownerId: 'agent-live',
  ownerName: '执行者甲',
  blockedBy: [],
  writeScopes: [],
}
const makeHistoryAgents = (count) => Array.from({ length: count }, (_, index) => ({
  id: 'agent-old-' + index,
  createdAt: index,
  mode: 'one-shot',
  name: '历史子代理 ' + index,
}))

{
  const tasks = sharedTasksOf({ enabled: true, tasks: [...makeHistoryTasks(86), ACTIVE_TASK] })
  check('7-1：86 条历史 + 1 条 in_progress → 只保留 1 条', tasks.length, 1)
  check('7-2：保留的是 in_progress 那条', tasks[0].id, 'task-live')
  check('7-3：subject 原样', tasks[0].subject, '当前子任务')
  check('7-4：ownerName 保留', tasks[0].ownerName, '执行者甲')
  check('7-5：ownerId 保留（供子代理匹配）', tasks[0].ownerId, 'agent-live')
  check('7-6：agentTeam 为 null → 空', sharedTasksOf(null).length, 0)
  check('7-7：team.enabled === false → 空', sharedTasksOf({ enabled: false, tasks: [ACTIVE_TASK] }).length, 0)
  check('7-8：脏投影（字符串）→ 空', sharedTasksOf('garbage').length, 0)
  check('7-9：tasks 非数组 → 空', sharedTasksOf({ enabled: true, tasks: 'nope' }).length, 0)
  check('7-10：completed / pending / deleted 全部过滤',
    sharedTasksOf({ enabled: true, tasks: makeHistoryTasks(9) }).length, 0)
}

console.log('\n[7a] 当前子代理：87 条目录 + ownerId 交集过滤')
{
  const catalog = [
    ...makeHistoryAgents(86),
    { id: 'agent-live', createdAt: 87, mode: 'continuable', name: '执行者甲' },
  ]
  const tasks = sharedTasksOf({ enabled: true, tasks: [...makeHistoryTasks(86), ACTIVE_TASK] })
  const agents = currentAgentsOf(catalog, tasks)
  check('7a-1：87 条目录 + 1 个 ownerId → 只显示 1 个', agents.length, 1)
  check('7a-2：匹配到正确 id', agents[0].id, 'agent-live')
  check('7a-3：name 优先', agents[0].name, '执行者甲')
  check('7a-4：mode 保留', agents[0].mode, 'continuable')
  check('7a-5：catalog 缺失 → 空', currentAgentsOf(null, tasks).length, 0)
  check('7a-6：任务无 ownerId → 空',
    currentAgentsOf(catalog, sharedTasksOf({
      enabled: true,
      tasks: [{ ...ACTIVE_TASK, ownerId: '' }],
    })).length, 0)
  const naming = currentAgentsOf([
    { id: 'a1', name: '名字优先', label: '标签', mode: 'one-shot' },
    { id: 'a2', label: '只有标签', mode: 'external' },
    { id: 'a3', mode: 'unknown' },
    { id: 'a4', name: '重复姓名', mode: 'one-shot' },
    { id: 'a4', name: '重复第二份', mode: 'continuable' },
  ], [{ ownerId: 'a1' }, { ownerId: 'a2' }, { ownerId: 'a3' }, { ownerId: 'a4' }])
  check('7a-7：name 优先于 label', naming[0].name, '名字优先')
  check('7a-8：无 name 用 label', naming[1].name, '只有标签')
  check('7a-9：name / label 都缺失用 id', naming[2].name, 'a3')
  check('7a-10：mode 缺失 → unknown', naming[2].mode, 'unknown')
  check('7a-11：同一 ownerId 只显示一次', naming.filter((agent) => agent.id === 'a4').length, 1)
}

// 渲染用 helper：可按 key 返回三份投影，__forceExpanded 控制展开。
let fullScope = 0
const renderFull = (options = {}) => {
  const scope = 'full-' + (fullScope++)
  return Panel({
    useProjection: (key) => {
      if (key === 'todos') return options.todos
      if (key === 'agentTeam') return options.team
      if (key === 'subagentCatalog') return options.catalog
      if (key === 'subagentRoundEpoch') return options.roundEpoch
      // P2/v11：磁盘台账快照透传（options.ledger；不传 → undefined = 投影缺失）
      if (key === 'subagentLedgerSnapshot') return options.ledger
      // RW/50-回滚感知：官方 turnOutline 投影（主会话 turn/seq，回滚降级信号源）。
      // 不传 → undefined = 无信号（旧宿主形态），回滚层整体静默。
      if (key === 'turnOutline') return options.turnOutline
      return undefined
    },
    // W8：官方 useSessions（子代理运行状态）。undefined = 旧宿主，摘要缺失 → 未运行。
    useSessions: options.useSessions,
    // NEW-11：官方会话级状态 useSessionStatus（api-session/status 事件源）。
    useSessionStatus: options.useSessionStatus,
    sessionId: options.sessionId ?? scope,
    __scopeId: scope,
    __forceExpanded: options.expanded === true,
    // X12：待领取组展开状态同样用受控替身（options.unclaimedExpanded === true
    // 才展开；不传则与生产默认一致 → 折叠）。onClick 调 toggle 会返回翻转后的值，
    // 测试据此模拟「点击 → 展开 → 再点 → 收起」。
    __forceUnclaimedExpanded: options.unclaimedExpanded === true,
    // X7：注入固定时刻，便于断言运行时长格式（生产运行时为 undefined）。
    __now: options.now,
  })
}

console.log('\n[7b] 渲染：三节顺序与历史过滤（端到端；X10 起共享任务节含待领取组）')
//
// X10 语义对齐：历史 pending 任务**会**出现在「待领取」组里 —— 这是修法三的
// 设计目标（已建未领的任务必须可见），不再断言「历史任务文本不出现」；
// 防历史灌水的口径改为：进行中组照旧过滤 + 待领取组按 id 降序封顶 10 条、
// 超出折叠「+N 项」（X12 起「+N 项」是可点击的展开按钮，不再断言死文本）。
// 原 7b-4/7b-5 的防护意图（有界、不灌水）不得倒退。
{
  const todos = [{ content: '本轮计划一', status: 'in_progress' }]
  const team = { enabled: true, tasks: [...makeHistoryTasks(86), ACTIVE_TASK] }
  // W5：87 条 catalog 里只有「最新派遣批次」显示。历史条目 createdAt 间隔
  // 10 分钟（> BATCH_GAP_MS），所以彼此都是独立批次；agent-live 最新 → 单独一批。
  const catalog = [
    ...makeHistoryAgents(86).map((agent, index) => ({ ...agent, createdAt: index * 600000 })),
    { id: 'agent-live', createdAt: 86 * 600000, mode: 'continuable', name: '执行者甲' },
  ]
  const tree = renderFull({ todos, team, catalog, expanded: true })
  ok('7b-1：三节有内容时渲染面板', tree !== null)
  const sections = menuOf(tree).children.slice(1)
  check('7b-2：三节顺序：当前子代理 → 共享任务 → 本轮计划',
    sections.map((section) => section.props['data-section']), ['agents', 'shared-tasks', 'plan'])
  check('7b-3：当前子代理只显示 1 行（87 条目录被过滤）',
    sectionOf(tree, 'agents').children[1].children.length, 1)
  const sharedRows = sectionOf(tree, 'shared-tasks').children[1].children
  const batchRows = sharedRows.filter((row) => row?.props?.['data-group'] === 'batch')
  const unclaimedRows = sharedRows.filter((row) => row?.props?.['data-group'] === 'unclaimed')
  check('7b-4：进行中组只显示 1 行（86 条历史的 in_progress 过滤照旧）', batchRows.length, 1)
  check('7b-4b：86 条历史里的 29 条 pending → 待领取组出现（标题行「待领取」）',
    sharedRows.some((row) => row?.props?.['data-group'] === 'unclaimed-head'
      && collectText(row).includes('待领取')), true)
  check('7b-4c：待领取组封顶 10 行（防历史灌水不倒退）', unclaimedRows.length, 10)
  const foldRow = sharedRows.find((row) => row?.props?.['data-fold'] === 'true')
  check('7b-4d：超出部分折叠「+N 项」（29 - 10 = 19）', collectText(foldRow).join(''), '+19 项')
  const batchText = collectText(batchRows).join('|')
  check('7b-5：进行中组不出现历史任务（历史仍被过滤出当前组）', batchText.includes('历史任务'), false)
  check('7b-5b：待领取组按 id 降序（最新在前：task-hist-85 排第一）',
    collectText(unclaimedRows[0]).join('|').includes('task-hist-85'), true)
  const allText = collectText(tree).join('|')
  check('7b-6：历史子代理文本不出现', allText.includes('历史子代理'), false)
  check('7b-7：共享任务行显示 task.id', allText.includes('task-live'), true)
  check('7b-8：共享任务行显示 subject', allText.includes('当前子任务'), true)
  check('7b-9：共享任务行显示 ownerName', allText.includes('执行者甲'), true)
  check('7b-10：共享任务节没有累计计数或百分比文案',
    /项已完成|项完成|%/.test(collectText(sectionOf(tree, 'shared-tasks')).join('|')), false)
}

console.log('\n[7c] 渲染：agentTeam 缺失 / Team 关闭 / 脏值 → 空节常驻显示空状态')
{
  const todos = [{ content: 'A', status: 'pending' }]
  const treeNull = renderFull({ todos, team: null, catalog: null, expanded: true })
  ok('7c-1：agentTeam 为 null 时面板仍渲染（只有本轮计划）', treeNull !== null)
  check('7c-2：agentTeam 为 null → 共享任务节常驻 + 空状态',
    emptyRowOf(treeNull, 'shared-tasks')?.props?.['data-empty'], 'true')
  check('7c-3：agentTeam 为 null → 当前子代理节常驻 + 空状态',
    emptyRowOf(treeNull, 'agents')?.props?.['data-empty'], 'true')
  const treeOff = renderFull({
    todos,
    team: { enabled: false, tasks: [ACTIVE_TASK] },
    catalog: [{ id: 'agent-live', mode: 'continuable', name: '执行者甲' }],
    expanded: true,
  })
  check('7c-4：team.enabled === false → 共享任务节空状态',
    emptyRowOf(treeOff, 'shared-tasks')?.props?.['data-empty'], 'true')
  check('7c-5：team.enabled === false → 当前子代理节空状态',
    emptyRowOf(treeOff, 'agents')?.props?.['data-empty'], 'true')
  const treeDirty = renderFull({ todos, team: { enabled: true, tasks: 'bad' }, catalog: 'bad', expanded: true })
  ok('7c-6：脏投影不崩且面板仍渲染', treeDirty !== null)
  check('7c-7：脏投影 → 共享任务节空状态',
    emptyRowOf(treeDirty, 'shared-tasks')?.props?.['data-empty'], 'true')
}

console.log('\n[7d] 渲染：ownerName 缺失显示「(未指派)」')
{
  const taskNoOwner = { id: 'task-no-owner', subject: '没人领的任务', status: 'in_progress' }
  const tree = renderFull({
    todos: [{ content: 'A', status: 'pending' }],
    team: { enabled: true, tasks: [taskNoOwner] },
    catalog: [{ id: 'x', mode: 'unknown' }],
    expanded: true,
  })
  const shared = sectionOf(tree, 'shared-tasks')
  ok('7d-1：无 ownerName 时共享任务节存在', shared !== null)
  const row = shared.children[1].children[0]
  const owner = row.children.find((child) => child && child.props && child.props.className === 'tp-owner')
  check('7d-2：ownerName 缺失显示「(未指派)」', owner?.children?.[0], '(未指派)')
}

console.log('\n[7e] 点击跳转：openSession 参数 / 键盘 Enter、Space')
{
  let specClick = null
  new Function('window', source)({ __ModuleLoader__: { load(input) { specClick = input } } })
  const modClick = specClick.factory(requireFn)
  const opened = []
  const registered = []
  modClick.apply({
    slots: { inject(name, factory) { factory() }, register(def, component) { registered.push(component); return () => {} } },
    effect(fn) { try { fn() } catch { /* 忽略 */ } },
    uiWorkspace: { openSession(address) { opened.push(address) } },
  })
  const PanelClick = registered[0]
  const tree = PanelClick({
    useProjection: (key) => {
      if (key === 'todos') return [{ content: '计划', status: 'in_progress' }]
      if (key === 'agentTeam') return { enabled: true, tasks: [ACTIVE_TASK] }
      if (key === 'subagentCatalog') return [{ id: 'agent-live', createdAt: 1, mode: 'continuable', name: '执行者甲' }]
      return undefined
    },
    sessionId: 'parent-session-1',
    __scopeId: 'click-scope',
    __forceExpanded: true,
  })
  const agentRow = sectionOf(tree, 'agents').children[1].children[0]
  const button = agentRow.children[0]
  check('7e-1：当前子代理行是原生 button', button.type, 'button')
  check('7e-2：button 的 type 属性', button.props.type, 'button')
  check('7e-3：可 Tab 聚焦', button.props.tabIndex, 0)
  check('7e-4：title 提示', button.props.title, '打开会话：执行者甲')
  check('7e-5：aria-label 提示', button.props['aria-label'], '打开会话：执行者甲')
  button.props.onClick()
  check('7e-6：点击调用一次 openSession', opened.length, 1)
  check('7e-7：openSession 参数 parentSessionId', opened[0]?.parentSessionId, 'parent-session-1')
  check('7e-8：openSession 参数 childSessionId', opened[0]?.childSessionId, 'agent-live')
  check('7e-9：openSession 参数 mode', opened[0]?.mode, 'continuable')
  opened.length = 0
  let prevented = 0
  button.props.onKeyDown({ key: 'Enter', preventDefault() { prevented += 1 } })
  check('7e-10：Enter 触发 openSession', opened.length, 1)
  check('7e-11：Enter 调用 preventDefault（避免双触发）', prevented, 1)
  button.props.onKeyDown({ key: ' ', preventDefault() { prevented += 1 } })
  check('7e-12：Space 触发 openSession', opened.length, 2)
  button.props.onKeyDown({ key: 'a' })
  check('7e-13：其他键不触发', opened.length, 2)
}

console.log('\n[7f] external 静态行 / 旧宿主无 uiWorkspace / openSession 抛错')
{
  const loadPanel = (workspace) => {
    let specLocal = null
    new Function('window', source)({ __ModuleLoader__: { load(input) { specLocal = input } } })
    const modLocal = specLocal.factory(requireFn)
    const registered = []
    modLocal.apply({
      slots: { inject(name, factory) { factory() }, register(def, component) { registered.push(component); return () => {} } },
      effect(fn) { try { fn() } catch { /* 忽略 */ } },
      uiWorkspace: workspace,
    })
    return registered[0]
  }
  const propsWith = (mode) => ({
    useProjection: (key) => {
      if (key === 'todos') return [{ content: '计划', status: 'in_progress' }]
      if (key === 'agentTeam') return { enabled: true, tasks: [ACTIVE_TASK] }
      if (key === 'subagentCatalog') return [{ id: 'agent-live', createdAt: 1, mode, name: '执行者甲' }]
      return undefined
    },
    sessionId: 'parent-1',
    __scopeId: 'external-scope',
    __forceExpanded: true,
  })
  const treeExternal = loadPanel({ openSession() {} })(propsWith('external'))
  const externalRow = sectionOf(treeExternal, 'agents').children[1].children[0]
  check('7f-1：external 行是静态 li（不是 button）', externalRow.type, 'li')
  check('7f-2：external 行没有 button 子元素',
    externalRow.children.some((child) => child && child.type === 'button'), false)
  ok('7f-3：external 行带 static 标记', externalRow.props.className.includes('tp-agent-row-static'))

  const treeNoWorkspace = loadPanel(undefined)(propsWith('continuable'))
  const noWorkspaceButton = sectionOf(treeNoWorkspace, 'agents').children[1].children[0].children[0]
  let errorNoWorkspace = null
  try { noWorkspaceButton.props.onClick() } catch (error) { errorNoWorkspace = error }
  check('7f-4：旧宿主没有 ctx.uiWorkspace → 点击不崩', errorNoWorkspace, null)

  const treeThrowing = loadPanel({ openSession() { throw new Error('boom') } })(propsWith('continuable'))
  const throwingButton = sectionOf(treeThrowing, 'agents').children[1].children[0].children[0]
  let errorThrown = null
  try { throwingButton.props.onClick() } catch (error) { errorThrown = error }
  check('7f-5：openSession 抛错也不崩（静默忽略）', errorThrown, null)
}

console.log('\n[7g] 可见性：三节全空 → 常驻空状态；只有共享任务也显示')
{
  ok('7g-1：三节全空 → 仍渲染常驻面板（不是 null）', renderFull({ expanded: true }) !== null)
  ok('7g-2：todos/team 均 null + catalog 空 → 仍渲染',
    renderFull({ todos: null, team: null, catalog: [], expanded: true }) !== null)
  const treeSharedOnly = renderFull({
    todos: null,
    team: { enabled: true, tasks: [ACTIVE_TASK] },
    catalog: [{ id: 'agent-live', mode: 'unknown', name: '执行者甲' }],
    expanded: true,
  })
  ok('7g-3：只有共享任务时仍渲染（不是 null）', treeSharedOnly !== null)
  ok('7g-4：只有共享任务时共享任务节存在', sectionOf(treeSharedOnly, 'shared-tasks') !== null)
  check('7g-5：只有共享任务时本轮计划节常驻并显示空状态',
    emptyRowOf(treeSharedOnly, 'plan')?.props?.['data-empty'], 'true')
  const treeTodosOnly = renderFull({ todos: [{ content: 'X', status: 'pending' }], expanded: true })
  const menuTodosOnly = menuOf(treeTodosOnly)
  check('7g-6：只有 todos 时菜单仍是 head + 三节四个子块', menuTodosOnly.children.length, 4)
  check('7g-7：第四个块是本轮计划节', menuTodosOnly.children[3].props.className, 'tp-section tp-section-plan')
  const trigger = treeSharedOnly.children[0]
  // 2026-11-26：汇总是子代理口径 —— 该渲染有 1 个 ownerId 命中的 agent（无 timing
  // → 未完成），todos 为 null → 0/1 · 0%（旧断言「百分比只来自 todos」已作废）。
  check('7g-8：汇总条按子代理口径（1 个 agent 未完成 → 0/1 · 0%）',
    trigger.children[2].children[0], '0/1 · 0%')
  // 回归：新投影在场时 todos 粘性逻辑不变
  clearStickyTodos()
  const first = renderFull({
    todos: [{ content: '粘性任务', status: 'in_progress' }],
    team: { enabled: true, tasks: [ACTIVE_TASK] },
    catalog: [],
    sessionId: 'sticky-with-team',
    expanded: true,
  })
  ok('7g-9：有粘性任务的首次渲染正常', first !== null)
  const second = renderFull({ todos: null, team: null, catalog: null, sessionId: 'sticky-with-team', expanded: true })
  ok('7g-10：todos 清空后仍渲染（常驻，不再 null）', second !== null)
  check('7g-10b：stale 列表仍按原规则显示（paused）',
    planRowsOf(second)[0]?.props?.['data-display-status'], 'paused')
  check('7g-11：粘性缓存仍保留上一轮任务', todosOf(null, 'sticky-with-team').list[0]?.content, '粘性任务')
  clearStickyTodos()
}

console.log('\n[7h] Rules of Hooks：投影调用顺序固定、有无 useProjection 的 hook 数恒定')
{
  let hooksCalled = 0
  const countingReact = {
    createElement,
    useState(initial) { hooksCalled += 1; return [initial, () => {}] },
    useEffect() { hooksCalled += 1 },
  }
  let specHooks = null
  new Function('window', source)({ __ModuleLoader__: { load(input) { specHooks = input } } })
  const modHooks = specHooks.factory((name) => {
    if (name === 'react') return countingReact
    if (name === 'react-dom') return { createPortal }
    throw new Error('unexpected require: ' + name)
  })
  const registeredHooks = []
  modHooks.apply({
    slots: { inject(name, factory) { factory() }, register(def, component) { registeredHooks.push(component); return () => {} } },
    effect(fn) { try { fn() } catch { /* 忽略 */ } },
  })
  const PanelHooks = registeredHooks[0]
  const keys = []
  const spyProjection = (key) => { hooksCalled += 1; keys.push(key); return null }

  hooksCalled = 0
  const withProps = PanelHooks({ useProjection: spyProjection, __scopeId: 'hooks-with' })
  const hooksWith = hooksCalled
  hooksCalled = 0
  const withoutProps = PanelHooks({ __scopeId: 'hooks-without' })
  const hooksWithout = hooksCalled
  // W8：hook 数 5 → 6 —— 新增官方 useSessions 槽（无该钩子时 useNoSessions 占槽）。
  // X7：再 +2 —— 新增运行时钟 useNow（useState + useEffect），供运行时长走字。
  // X12：再 +1 —— 待领取组展开状态（useState），「+N 项」改为可展开按钮。
  // M11：投影调用 +1（subagentRoundEpoch）→ 3 投影变 4 投影 → 9 变 10。
  // 【变更 P2/v11】投影调用 +1（subagentLedgerSnapshot）→ 4 投影变 5 投影 → 10 变 11。
  // 【变更 RW/50-回滚感知】投影调用再 +1（turnOutline，回滚降级信号源）→ 5 投影变
  // 6 投影 → 11 变 12。**仍是无条件调用**（Rules of Hooks 不变式：数量恒定）。
  // 【变更 NEW-11】hook 数 12 → 13：新增官方 useSessionStatus 槽（旧宿主用
  // useNoSessionStatus 占槽，保证「有无该钩子」渲染间 hook 数恒定）。
  check('7h-1【变更 NEW-11】props 有 useProjection 时的 hook 数（13 = 6 投影 + sessions + sessionStatus + useState×2 + useNow×2 + 外点 effect）',
    hooksWith, 13)
  check('7h-2：props 无 useProjection 时 hook 数相同（React #310 回归）', hooksWithout, hooksWith)
  check('7h-3：有投影钩子→常驻空面板；无投影钩子→null',
    [withProps !== null && withProps !== undefined, withoutProps], [true, null])
  // 【变更 P2/v11】末尾追加 subagentLedgerSnapshot（磁盘台账快照），前序顺序不变。
  // 【变更 RW/50-回滚感知】末尾再追加 turnOutline（主会话 turn/seq，回滚信号源），
  // 前序 5 个投影顺序不变。
  check('7h-4：投影调用顺序固定（RW：末尾追加 turnOutline）', keys, ['todos', 'agentTeam', 'subagentCatalog', 'subagentRoundEpoch', 'subagentLedgerSnapshot', 'turnOutline'])

  hooksCalled = 0
  PanelHooks({
    useProjection: (key) => {
      hooksCalled += 1
      return key === 'todos' ? [{ content: 'A', status: 'pending' }] : null
    },
    __scopeId: 'hooks-visible',
  })
  const hooksVisible = hooksCalled
  hooksCalled = 0
  PanelHooks({
    useProjection: (key) => { hooksCalled += 1; return null },
    __scopeId: 'hooks-empty',
  })
  const hooksEmpty = hooksCalled
  check('7h-5：有内容 vs 三节全空时 hook 数恒定', hooksVisible, hooksEmpty)
}

console.log('\n[7i] 源码护栏：点击通道 / focus-visible / 挂载点数量')
ok('7i-1：CSS 含当前子代理按钮 focus-visible 样式', source.includes('.tp-agent-button:focus-visible'))
ok('7i-2：apply 保留 ctx.uiWorkspace 直连兜底', source.includes('ctx.uiWorkspace?.openSession?.('))
ok('7i-2b：apply 用 ctx.inject(["uiWorkspace"]) 可选注入', source.includes("ctx.inject(['uiWorkspace']"))
check('7i-3：data-team-preflight-progress 挂载点仍为 4 个',
  (source.match(/'data-team-preflight-progress':/g) ?? []).length, 4)
check('7i-4：源码不生成累计计数文案', source.includes('项已完成'), false)

console.log('\n[7j] X10 修法三：共享任务「待领取」组（全板 pending 无主任务可见）')
//
// 用户实测（6 路并发审计会话）：主 agent 建了 21 个共享任务 + 派了 6 路子代理，
// 但没在任何子代理 prompt 里写「领取 task-XXX」→ 任务全部 pending 无人领。
// 面板「共享任务」节只显示批次名下 / in_progress 任务 → **已建但未领的任务完全
// 不可见**，用户以为没建。修法三：节内新增「待领取」组（全板 status==='pending'
// 且无 owner），id 降序封顶 10 条、超出折叠；空状态只在两组都空时出现。
{
  const { unclaimedTasksOf, MAX_UNCLAIMED_ROWS } = mod.__test

  /** 全板一条待领取任务（pending 且无 owner）。 */
  const PENDING_UNCLAIMED = (id, subject) => ({
    id,
    revision: 1,
    subject: subject ?? ('待办 ' + id),
    status: 'pending',
    blockedBy: [],
    writeScopes: [],
  })

  // ── 纯函数：筛选 / 排序 / 脏值（测试点 8 的排序 + 12 的脏值防御）──
  {
    const tasks = [
      PENDING_UNCLAIMED('task-12'),
      PENDING_UNCLAIMED('task-3'),
      { id: 'task-owned', subject: '已领未做', status: 'pending', ownerId: 'agent-a' },
      { id: 'task-ip', subject: '进行中', status: 'in_progress', ownerId: 'agent-a' },
      { id: 'task-done', subject: '已完成', status: 'completed' },
      { ...PENDING_UNCLAIMED('task-7'), ownerId: '' },
    ]
    const list = unclaimedTasksOf({ enabled: true, tasks })
    check('7j-1：只收 pending 且无 owner（已领 pending / in_progress / completed 不进）',
      list.map((task) => task.id), ['task-12', 'task-7', 'task-3'])
    check('7j-1b：id 数字降序（最新在前）', list[0].id, 'task-12')
    check('7j-1c：行字段（subject / status）',
      [list[0].subject, list[0].status], ['待办 task-12', 'pending'])
  }
  {
    check('7j-2：team null → 空', unclaimedTasksOf(null).length, 0)
    check('7j-2b：team 非对象 → 空', unclaimedTasksOf('garbage').length, 0)
    check('7j-2c：enabled false → 空（Team 关不显示）',
      unclaimedTasksOf({ enabled: false, tasks: [PENDING_UNCLAIMED('task-1')] }).length, 0)
    check('7j-2d：tasks null → 空', unclaimedTasksOf({ enabled: true, tasks: null }).length, 0)
    check('7j-2e：tasks 非数组 → 空', unclaimedTasksOf({ enabled: true, tasks: 'nope' }).length, 0)
    check('7j-2f：任务条目脏值（null / 字符串 / 数组）跳过不崩',
      unclaimedTasksOf({ enabled: true, tasks: [null, 'bad', [], PENDING_UNCLAIMED('task-1')] }).length, 1)
    check('7j-2g：subject 空白的脏任务跳过（与 sharedTasksOf 同口径）',
      unclaimedTasksOf({ enabled: true, tasks: [{ id: 'task-x', subject: '   ', status: 'pending' }] }).length, 0)
    check('7j-2h：无数字 id 排最后（降序仍稳定）',
      unclaimedTasksOf({ enabled: true, tasks: [PENDING_UNCLAIMED('task-2'), { id: 'no-num', subject: '无号', status: 'pending' }] })
        .map((task) => task.id), ['task-2', 'no-num'])
    check('7j-2i：上限常量 = 10（MAX_UNCLAIMED_ROWS）', MAX_UNCLAIMED_ROWS, 10)
  }

  // ── 测试点 7：有 pending 无 owner 任务 → 显示待领取组 + ○ 灰图标 ──
  {
    const tree = renderFull({
      todos: [{ content: 'A', status: 'pending' }],
      team: { enabled: true, tasks: [PENDING_UNCLAIMED('task-31', '审计 client.js')] },
      catalog: null,
      expanded: true,
    })
    const shared = sectionOf(tree, 'shared-tasks')
    ok('7j-3：只有待领取任务时共享任务节存在', shared !== null)
    const rows = shared.children[1].children
    ok('7j-3b：出现「待领取」组标题行',
      rows.some((row) => row?.props?.['data-group'] === 'unclaimed-head'
        && collectText(row).includes('待领取')))
    const unclaimedRow = rows.find((row) => row?.props?.['data-group'] === 'unclaimed')
    ok('7j-3c：待领取行存在（task-31）', unclaimedRow !== undefined)
    check('7j-3d：待领取行显示 task.id + subject',
      [collectText(unclaimedRow).includes('task-31'), collectText(unclaimedRow).includes('审计 client.js')],
      [true, true])
    const icon = unclaimedRow.children[0]
    check('7j-3e：待领取行图标是灰 ○（tp-icon-idle）',
      [icon.children[0], icon.props.className.includes('tp-icon-idle')], ['○', true])
    check('7j-3f：待领取行 data-status = pending（不宣称进行中）',
      unclaimedRow.props['data-status'], 'pending')
  }

  // ── 测试点 9：进行中为空 + 待领取非空 → 节标题「共享任务」、无空状态 ──
  {
    const tree = renderFull({
      todos: null,
      team: { enabled: true, tasks: [PENDING_UNCLAIMED('task-31')] },
      catalog: [],
      expanded: true,
    })
    check('7j-4：进行中空 + 待领取非空 → 节标题仍是「共享任务」',
      sectionTitleOf(tree, 'shared-tasks'), '共享任务')
    check('7j-4b：不出现空状态行（两组不都空）', emptyRowOf(tree, 'shared-tasks'), null)
  }

  // ── 测试点 9 延伸：批次已跑成 + 有待领取 → 标题不降级成「最近共享任务（已结束）」──
  {
    const useSessionsOf = (byId) => (selector) => selector({ byId })
    const summaryTiming = (timing) => ({ projectionValues: { subagentTiming: timing } })
    const finishedBatchTask = {
      id: 'task-done-1', subject: '已结束批次任务', status: 'completed',
      ownerId: 'agent-done', ownerName: '跑成代理',
    }
    const base = {
      todos: null,
      catalog: [{ id: 'agent-done', createdAt: 1, mode: 'continuable', name: '跑成代理' }],
      useSessions: useSessionsOf({ 'agent-done': summaryTiming({ lastTurnCompleted: true }) }),
      expanded: true,
    }
    const treeNoUnclaimed = renderFull({
      ...base,
      team: { enabled: true, tasks: [finishedBatchTask] },
      sessionId: 'x10-batch-a',
    })
    check('7j-5：对照：批次跑成 + 无待领取 → 「最近共享任务（已结束）」',
      sectionTitleOf(treeNoUnclaimed, 'shared-tasks'), '最近共享任务（已结束）')
    const treeUnclaimed = renderFull({
      ...base,
      team: { enabled: true, tasks: [finishedBatchTask, PENDING_UNCLAIMED('task-32')] },
      sessionId: 'x10-batch-b',
    })
    check('7j-5b：批次跑成 + 有待领取 → 节标题保持「共享任务」（当前任务板状态）',
      sectionTitleOf(treeUnclaimed, 'shared-tasks'), '共享任务')
  }

  // ── 测试点 8：排序 id 降序、上限 10、超出折叠「+N 项」──
  {
    const tasks = Array.from({ length: 13 }, (_, index) => PENDING_UNCLAIMED('task-' + (index + 1)))
    const tree = renderFull({
      todos: null, team: { enabled: true, tasks }, catalog: [],
      expanded: true, sessionId: 'x10-cap',
    })
    const rows = sectionOf(tree, 'shared-tasks').children[1].children
    const unclaimedRows = rows.filter((row) => row?.props?.['data-group'] === 'unclaimed')
    check('7j-6：13 条待领取 → 只直列 10 行（封顶）', unclaimedRows.length, 10)
    check('7j-6b：超出 3 条折叠为「+3 项」',
      collectText(rows.find((row) => row?.props?.['data-fold'] === 'true')).join(''), '+3 项')
    check('7j-6c：直列的第一行是 id 最大（最新在前）',
      collectText(unclaimedRows[0]).includes('task-13'), true)
    check('7j-6d：折叠行带 data-hidden 计数',
      rows.find((row) => row?.props?.['data-fold'] === 'true')?.props?.['data-hidden'], '3')
  }

  // ── 测试点 11：混合批次场景（进行中 + 待领取）两组并列 ──
  {
    const tree = renderFull({
      todos: [{ content: 'A', status: 'pending' }],
      team: {
        enabled: true,
        tasks: [
          ACTIVE_TASK,
          PENDING_UNCLAIMED('task-40', '没人领的任务'),
        ],
      },
      catalog: [{ id: 'agent-live', createdAt: 1, mode: 'continuable', name: '执行者甲' }],
      expanded: true,
      sessionId: 'x10-mixed',
    })
    const rows = sectionOf(tree, 'shared-tasks').children[1].children
    const batchRows = rows.filter((row) => row?.props?.['data-group'] === 'batch')
    const unclaimedRows = rows.filter((row) => row?.props?.['data-group'] === 'unclaimed')
    check('7j-7：混合场景两组并列：进行中 1 行 + 待领取 1 行',
      [batchRows.length, unclaimedRows.length], [1, 1])
    check('7j-7b：进行中组在前、待领取组在后（组标题行隔开）',
      rows.findIndex((row) => row?.props?.['data-group'] === 'batch')
        < rows.findIndex((row) => row?.props?.['data-group'] === 'unclaimed-head'), true)
    check('7j-7c：进行中行显示 task-live / 待领取行显示 task-40',
      [collectText(batchRows[0]).includes('task-live'), collectText(unclaimedRows[0]).includes('task-40')],
      [true, true])
    check('7j-7d：混合场景无空状态行',
      collectText(sectionOf(tree, 'shared-tasks')).includes('当前没有共享任务'), false)
  }

  // ── 测试点 10：两组都空 → 「当前没有共享任务」空状态 ──
  {
    const tree = renderFull({
      todos: null, team: { enabled: true, tasks: [] }, catalog: [],
      expanded: true, sessionId: 'x10-both-empty',
    })
    check('7j-8：进行中 + 待领取两组都空 → 「当前没有共享任务」空状态',
      collectText(emptyRowOf(tree, 'shared-tasks')).join(''), '当前没有共享任务')
  }

  // ── 测试点 12（渲染级脏值）：tasks null / catalog 脏值不崩 ──
  {
    const treeDirty = renderFull({
      todos: null, team: { enabled: true, tasks: null }, catalog: 'bad',
      expanded: true, sessionId: 'x10-dirty',
    })
    ok('7j-9：tasks null / catalog 脏值 → 面板不崩', treeDirty !== null)
    check('7j-9b：tasks null → 两组都空 → 空状态',
      collectText(emptyRowOf(treeDirty, 'shared-tasks')).join(''), '当前没有共享任务')
    const treeNoTeam = renderFull({ todos: null, team: undefined, catalog: [], expanded: true, sessionId: 'x10-no-team' })
    check('7j-9c：team 投影缺失 → 同样空状态、不崩',
      collectText(emptyRowOf(treeNoTeam, 'shared-tasks')).join(''), '当前没有共享任务')
  }
}

console.log('\n[7k] X12：「+N 项」死文本 → 可展开/收起按钮')
//
// 用户报告：「你看这个 +6 项，我都不知道还有什么，我怎么去判断任务对不对
// 和派出了什么任务。」—— X10 的待领取组默认只直列 10 条，剩余折叠成不可
// 点击的「+N 项」死文本，用户无法核对全部。
//
// X12 修法：折叠行改为原生 <button type="button">（与子代理行同模式，
// Tab 可聚焦），点击展开全部 / 再点收起；展开状态是组件局部 useState
// （与 expandedState 同模式，Rules of Hooks：无条件调用，刷新后回默认折叠）。
// data-unclaimed-toggle="expand"/"collapse" 是本节的主测试钩子。
//
// 受控替身说明：__forceUnclaimedExpanded 让 toggle 变成 () => !forced ——
// 折叠态点击返回 true（模拟展开），展开态点击返回 false（模拟收起），
// 测试据此驱动「点击 → 展开 → 再点 → 收起」完整回路。
{
  const UNCLAIMED = (id, subject) => ({
    id, revision: 1, subject: subject ?? ('待领任务 ' + id),
    status: 'pending', blockedBy: [], writeScopes: [],
  })
  const TASKS_16 = Array.from({ length: 16 }, (_, index) => UNCLAIMED('task-u-' + (index + 1)))
  const BASE = { todos: null, catalog: [], expanded: true }
  /** 折叠/展开按钮行（data-group=unclaimed-fold；不存在返回 null）。 */
  const foldRowOf = (tree) => sectionOf(tree, 'shared-tasks').children[1].children
    .find((row) => row?.props?.['data-group'] === 'unclaimed-fold') ?? null
  /** 待领取直列行列表。 */
  const unclaimedRowsOf = (tree) => sectionOf(tree, 'shared-tasks').children[1].children
    .filter((row) => row?.props?.['data-group'] === 'unclaimed')
  /** 进行中组行列表。 */
  const batchRowsOf = (tree) => sectionOf(tree, 'shared-tasks').children[1].children
    .filter((row) => row?.props?.['data-group'] === 'batch')

  // ── 测试点 1：16 条待领取 → 折叠态直列 10 行 + 按钮行「+6 项」 ──
  const collapsed = renderFull({ ...BASE, team: { enabled: true, tasks: TASKS_16 }, sessionId: 'x12-collapsed' })
  check('7k-1：16 条待领取 → 折叠态直列 10 行', unclaimedRowsOf(collapsed).length, 10)
  const foldCollapsed = foldRowOf(collapsed)
  ok('7k-1b：折叠态出现按钮行（data-group=unclaimed-fold）', foldCollapsed !== null)
  check('7k-1c：按钮行文本「+6 项」（16 - 10 = 6）', collectText(foldCollapsed).join(''), '+6 项')
  check('7k-1d：按钮行 data-hidden 记录折叠数', foldCollapsed.props['data-hidden'], '6')

  // ── 测试点 6：按钮是原生 <button type="button"> + data-unclaimed-toggle ──
  const btnCollapsed = foldCollapsed.children[0]
  check('7k-2：折叠行内是原生 <button type="button"> 且可 Tab 聚焦（与子代理行同模式）',
    [btnCollapsed.type, btnCollapsed.props.type, btnCollapsed.props.tabIndex], ['button', 'button', 0])
  check('7k-2b：折叠态 data-unclaimed-toggle="expand"', btnCollapsed.props['data-unclaimed-toggle'], 'expand')
  ok('7k-2c：按钮带 onClick（可点击展开）', typeof btnCollapsed.props.onClick === 'function')
  {
    // Enter 键路径与子代理行同款：preventDefault 后手动切换，避免双触发。
    let prevented = false
    btnCollapsed.props.onKeyDown({ key: 'Enter', preventDefault() { prevented = true } })
    check('7k-2d：Enter 按下 preventDefault 并切换（键盘可用）', prevented, true)
  }

  // ── 测试点 2：点击 → 展开显示全部 16 行 + 按钮变「收起」 ──
  check('7k-3：点击展开按钮 → toggle 翻转为 true', btnCollapsed.props.onClick(), true)
  const expandedTree = renderFull({
    ...BASE, team: { enabled: true, tasks: TASKS_16 },
    unclaimedExpanded: true, sessionId: 'x12-expanded',
  })
  check('7k-3b：展开态直列全部 16 行', unclaimedRowsOf(expandedTree).length, 16)
  const foldExpanded = foldRowOf(expandedTree)
  check('7k-3c：展开态按钮文本变「收起」', collectText(foldExpanded).join(''), '收起')
  const btnExpanded = foldExpanded.children[0]
  check('7k-3d：展开态 data-unclaimed-toggle="collapse" 且 aria-expanded=true',
    [btnExpanded.props['data-unclaimed-toggle'], btnExpanded.props['aria-expanded']], ['collapse', 'true'])

  // ── 测试点 3：再点 → 回折叠态（10 行 + 「+6 项」） ──
  check('7k-4：再点收起按钮 → toggle 翻回 false', btnExpanded.props.onClick(), false)
  const collapsedAgain = renderFull({ ...BASE, team: { enabled: true, tasks: TASKS_16 }, sessionId: 'x12-again' })
  check('7k-4b：收起后回 10 行 + 按钮行「+6 项」',
    [unclaimedRowsOf(collapsedAgain).length, collectText(foldRowOf(collapsedAgain)).join('')], [10, '+6 项'])

  // ── 测试点 4：恰好 10 条 → 无按钮行（无需展开） ──
  const exactly10 = renderFull({
    ...BASE, team: { enabled: true, tasks: TASKS_16.slice(0, 10) }, sessionId: 'x12-just-10',
  })
  check('7k-5：恰好 10 条 → 直列 10 行且无按钮行',
    [unclaimedRowsOf(exactly10).length, foldRowOf(exactly10)], [10, null])

  // ── 测试点 5：恰好 11 条 → 折叠 10 行 + 按钮行「+1 项」 ──
  const exactly11 = renderFull({
    ...BASE, team: { enabled: true, tasks: TASKS_16.slice(0, 11) }, sessionId: 'x12-just-11',
  })
  check('7k-6：恰好 11 条 → 折叠 10 行 + 按钮行「+1 项」',
    [unclaimedRowsOf(exactly11).length, collectText(foldRowOf(exactly11)).join('')], [10, '+1 项'])

  // ── 测试点 7：展开状态下进行中组不受影响 ──
  const MIXED = {
    todos: [{ content: 'A', status: 'pending' }],
    team: { enabled: true, tasks: [ACTIVE_TASK, ...TASKS_16] },
    catalog: [{ id: 'agent-live', createdAt: 1, mode: 'continuable', name: '执行者甲' }],
    expanded: true,
  }
  const mixedCollapsed = renderFull({ ...MIXED, sessionId: 'x12-mixed-a' })
  const mixedExpanded = renderFull({ ...MIXED, unclaimedExpanded: true, sessionId: 'x12-mixed-b' })
  check('7k-7：展开/收起前后进行中组都是 1 行（不受待领取展开影响）',
    [batchRowsOf(mixedCollapsed).length, batchRowsOf(mixedExpanded).length], [1, 1])
  check('7k-7b：展开前后进行中行内容不变（task-live）',
    [collectText(batchRowsOf(mixedCollapsed)[0]).join('|').includes('task-live'),
      collectText(batchRowsOf(mixedExpanded)[0]).join('|').includes('task-live')], [true, true])
  check('7k-7c：混合场景展开后待领取 16 行全部可见', unclaimedRowsOf(mixedExpanded).length, 16)

  // ── 测试点 8：待领取为空 → 无按钮 ──
  const noUnclaimed = renderFull({ ...BASE, team: { enabled: true, tasks: [] }, sessionId: 'x12-empty' })
  check('7k-8：待领取为空 → 无按钮行，空状态常驻',
    [foldRowOf(noUnclaimed), collectText(emptyRowOf(noUnclaimed, 'shared-tasks')).join('')],
    [null, '当前没有共享任务'])

  // ── 测试点 9：脏值防御不回归（tasks null / 非数组）──
  const dirtyNull = renderFull({ ...BASE, team: { enabled: true, tasks: null }, catalog: 'bad', sessionId: 'x12-dirty-a' })
  const dirtyStr = renderFull({ ...BASE, team: { enabled: true, tasks: 'nope' }, sessionId: 'x12-dirty-b' })
  check('7k-9：tasks null / 非数组 → 不崩、无按钮行（脏值防御不回归）',
    [dirtyNull !== null, foldRowOf(dirtyNull), foldRowOf(dirtyStr),
      collectText(emptyRowOf(dirtyNull, 'shared-tasks')).join('')],
    [true, null, null, '当前没有共享任务'])

  // ── 测试点 10：既有断言对齐 + 源码护栏 ──
  // 本次改动的既有断言对齐清单（均已逐一核对仍绿）：
  //   · 7h-1：hook 数 8 → 9（新增待领取展开 useState，本文件内已同步改期望值）；
  //   · 13-39：hook 数 5 → 6（同上）；
  //   · 7b-4c / 7b-4d / 7j-6 / 7j-6b / 7j-6d：默认折叠态语义不变 ——
  //     collectText 会穿过 button 节点，「+19 项」「+3 项」等文本断言原样成立；
  //   · 7b-10 / 10k-1：按钮新增文本（+N 项 / 收起）不命中「累计/百分比」正则。
  check('7k-10：源码含 data-unclaimed-toggle（真实实现，非测试副本）',
    source.includes("'data-unclaimed-toggle'"), true)
  ok('7k-10b：Rules of Hooks：useState 读取入口在组件顶层无条件调用',
    /const \[unclaimedExpanded, toggleUnclaimedExpanded\] = readUnclaimedExpanded\(props\)/.test(source))
  check('7k-10c：按钮带 aria-expanded（折叠 false / 展开 true，读屏可感知）',
    [btnCollapsed.props['aria-expanded'], btnExpanded.props['aria-expanded']], ['false', 'true'])
}

console.log('\n[8] 常驻空面板（W6：三节常驻，空节显示各自空状态）')
//
// 2026-11-23 用户原话：「那共享任务呢？如果没有的话为什么不在进度那个页面里边
// 写当前没有共享任务呢？」→ 旧版三节无内容时整节隐藏、只留一行全局文案，
// 用户分不清「没任务」还是「功能坏了」。W6 起三节永远渲染：
//   当前/最近派遣 → 「当前没有派遣的子代理」
//   共享任务      → 「当前没有共享任务」
//   本轮计划      → 「当前没有任务计划」
// 只要槽位给了投影钩子，任何数据状态都常驻渲染（收起态仍是 0/0）。
{
  const EMPTY_AGENTS_TEXT = mod.__test.EMPTY_AGENTS_TEXT
  const EMPTY_SHARED_TEXT = mod.__test.EMPTY_SHARED_TEXT
  const EMPTY_PLAN_TEXT = mod.__test.EMPTY_PLAN_TEXT
  check('8-0a：子代理空状态文案', EMPTY_AGENTS_TEXT, '当前没有派遣的子代理')
  check('8-0b：共享任务空状态文案', EMPTY_SHARED_TEXT, '当前没有共享任务')
  check('8-0c：本轮计划空状态文案', EMPTY_PLAN_TEXT, '当前没有任务计划')

  clearStickyTodos()
  const empty = renderFull({
    todos: null,
    team: { enabled: true, tasks: [] },
    catalog: [],
    sessionId: 'empty-all',
    expanded: false,
  })
  ok('8-1：全空（无 todos / agentTeam 空 / catalog 空）→ 面板不是 null', empty !== null && empty !== undefined)
  check('8-2：全空收起态根节点带 data-team-preflight-progress', empty?.props?.['data-team-preflight-progress'], '')
  check('8-3：全空收起态 data-expanded=false', empty?.props?.['data-expanded'], 'false')
  const emptyTrigger = empty.children[0]
  ok('8-4：全空收起态显示 0/0', String(emptyTrigger.children[2].children[0]).includes('0/0'))
  check('8-5：全空 aria-label 也是 0/0（子代理口径）', emptyTrigger.props['aria-label'], '子代理进度：0/0 完成')
  check('8-6：全空进度条为 0%', emptyTrigger.children[1].props['aria-valuenow'], 0)
  check('8-7：全空收起态只有触发器（没有菜单）', empty.children.length, 1)

  const emptyExpanded = renderFull({
    todos: null,
    team: null,
    catalog: null,
    sessionId: 'empty-all',
    expanded: true,
  })
  ok('8-8：全空展开态面板不是 null', emptyExpanded !== null && emptyExpanded !== undefined)
  const emptyMenu = menuOf(emptyExpanded)
  check('8-9：全空展开态菜单是 head + 三节', emptyMenu.children.length, 4)
  check('8-10：三节顺序固定',
    emptyMenu.children.slice(1).map((section) => section.props['data-section']),
    ['agents', 'shared-tasks', 'plan'])
  check('8-11：三节标题都在',
    ['agents', 'shared-tasks', 'plan'].map((name) => sectionTitleOf(emptyExpanded, name)),
    ['当前派遣', '共享任务', '本轮计划'])
  check('8-12：全空三节空状态文案都在',
    ['当前没有派遣的子代理', '当前没有共享任务', '当前没有任务计划']
      .map((text) => collectText(emptyExpanded).includes(text)),
    [true, true, true])
  check('8-13：全空不再出现旧的全局文案',
    collectText(emptyExpanded).includes('当前暂无 agent 任务派遣'), false)
}
{
  // stale（只有上轮粘性值）不再隐藏：面板常驻，计划行按原规则 paused。
  clearStickyTodos()
  const KEY = 'sticky-resident'
  Panel({
    useProjection: (k) => (k === 'todos' ? [{ content: '上轮任务', status: 'in_progress' }] : undefined),
    __scopeId: KEY,
  })
  const stale = Panel({
    useProjection: (k) => (k === 'todos' ? null : undefined),
    __scopeId: KEY,
    __forceExpanded: true,
  })
  ok('8-14：stale（只有上轮粘性值）仍常驻渲染', stale !== null)
  // 2026-11-26：顶部汇总条改成子代理口径后，todo 的「上轮」角标不再挂在汇总条上
  // （会让人误读成「子代理数据是上轮的」）——它保留在「本轮计划」节（data-plan-stale）。
  check('8-15：stale 时汇总条不再挂 todo 的「上轮」标记',
    stale.children[0].children.some((child) => child?.props?.className === 'tp-stale-tag'), false)
  const planStaleTag = (sectionOf(stale, 'plan')?.children?.[0]?.children ?? [])
    .find((child) => child?.props?.['data-plan-stale'] === 'true')
  ok('8-15b：计划自己的「上轮」角标保留在本轮计划节', planStaleTag !== undefined)
  check('8-16：stale 计划行按原规则降级为 paused', planRowsOf(stale)[0]?.props?.['data-display-status'], 'paused')
  clearStickyTodos()
}

console.log('\n[8b] W6：三节常驻空状态（逐节独立判断）')
{
  // ① 全空：三节标题 + 三句文案 + 旧文案消失
  const all = renderFull({
    todos: null,
    team: { enabled: true, tasks: [] },
    catalog: [],
    sessionId: 'w6-empty-all',
    expanded: true,
  })
  const allText = collectText(all).join('|')
  check('8b-1：全空有「当前派遣」标题', allText.includes('当前派遣'), true)
  check('8b-2：全空有「共享任务」标题', allText.includes('共享任务'), true)
  check('8b-3：全空有「本轮计划」标题', allText.includes('本轮计划'), true)
  check('8b-4：全空子代理空状态文案', allText.includes('当前没有派遣的子代理'), true)
  check('8b-5：全空共享任务空状态文案', allText.includes('当前没有共享任务'), true)
  check('8b-6：全空计划空状态文案', allText.includes('当前没有任务计划'), true)
  check('8b-7：全空不再出现旧全局文案', allText.includes('当前暂无 agent 任务派遣'), false)
  check('8b-8：三节顺序 agents → shared-tasks → plan',
    menuOf(all).children.slice(1).map((section) => section.props['data-section']),
    ['agents', 'shared-tasks', 'plan'])
  check('8b-9：子代理空行带 data-empty', emptyRowOf(all, 'agents')?.props?.['data-empty'], 'true')
  check('8b-10：共享任务空行带 data-empty', emptyRowOf(all, 'shared-tasks')?.props?.['data-empty'], 'true')
  check('8b-11：计划空行带 data-empty', emptyRowOf(all, 'plan')?.props?.['data-empty'], 'true')

  // ② 有子代理、无任务 / 无计划
  const agentOnly = renderFull({
    todos: null,
    team: { enabled: true, tasks: [] },
    catalog: [{ id: 'agent-w6', createdAt: 1, mode: 'continuable', name: 'W6代理' }],
    sessionId: 'w6-agent-only',
    expanded: true,
  })
  const agentOnlyText = collectText(agentOnly).join('|')
  check('8b-12：有子代理 → 子代理节有内容', sectionOf(agentOnly, 'agents').children[1].children.length, 1)
  check('8b-13：有子代理 → 子代理节不出现 data-empty', emptyRowOf(agentOnly, 'agents'), null)
  check('8b-14：有子代理 → 共享任务空状态', agentOnlyText.includes('当前没有共享任务'), true)
  check('8b-15：有子代理 → 计划空状态', agentOnlyText.includes('当前没有任务计划'), true)

  // ③ 有共享任务、无子代理 / 无计划
  const taskOnly = renderFull({
    todos: null,
    team: { enabled: true, tasks: [ACTIVE_TASK] },
    catalog: [],
    sessionId: 'w6-task-only',
    expanded: true,
  })
  const taskOnlyText = collectText(taskOnly).join('|')
  check('8b-16：有任务 → 共享任务节有内容', sectionOf(taskOnly, 'shared-tasks').children[1].children.length, 1)
  check('8b-17：有任务 → 共享任务节不出现 data-empty', emptyRowOf(taskOnly, 'shared-tasks'), null)
  check('8b-18：有任务 → 子代理空状态', taskOnlyText.includes('当前没有派遣的子代理'), true)
  check('8b-19：有任务 → 计划空状态', taskOnlyText.includes('当前没有任务计划'), true)

  // ④ 有 todos、无子代理 / 无共享任务
  const planOnly = renderFull({
    todos: [{ content: 'W6 计划', status: 'pending' }],
    team: null,
    catalog: null,
    sessionId: 'w6-plan-only',
    expanded: true,
  })
  const planOnlyText = collectText(planOnly).join('|')
  check('8b-20：有 todos → 计划节有内容', planRowsOf(planOnly).length, 1)
  check('8b-21：有 todos → 计划节不出现 data-empty', emptyRowOf(planOnly, 'plan'), null)
  check('8b-22：有 todos → 子代理空状态', planOnlyText.includes('当前没有派遣的子代理'), true)
  check('8b-23：有 todos → 共享任务空状态', planOnlyText.includes('当前没有共享任务'), true)

  // ⑤ 「最近派遣」标题下的空状态：上一批任务已完成、agent 列表为空
  mod.__test.clearLastRound()
  mod.__test.rememberRound('w6-last', [
    { id: 'last-1', subject: '上一轮任务', status: 'completed', ownerId: '', ownerName: '' },
  ], [])
  const lastTree = renderFull({
    todos: null,
    team: {
      enabled: true,
      tasks: [{ id: 'last-1', subject: '上一轮任务', status: 'completed' }],
    },
    catalog: [],
    sessionId: 'w6-last',
    expanded: true,
  })
  const lastText = collectText(lastTree).join('|')
  check('8b-24：最近派遣标题也存在', lastText.includes('最近派遣'), true)
  check('8b-25：最近派遣标题下显示子代理空状态', lastText.includes('当前没有派遣的子代理'), true)
  check('8b-26：最近派遣空行带 data-empty', emptyRowOf(lastTree, 'agents')?.props?.['data-empty'], 'true')
  check('8b-27：最近派遣场景计划节空状态', lastText.includes('当前没有任务计划'), true)
  mod.__test.clearLastRound()
}

console.log('\n[9] 点击跳转：ctx.inject(["uiWorkspace"]) 可选注入（v3 修复）')
//
// 根因：client.js 模块声明 inject: ['slots']，但 apply 用 ctx.uiWorkspace.openSession。
// uiWorkspace 不在 inject 里 → Cordis 的 ctx Proxy 对未注入属性直接抛错/不暴露，
// 可选链把错误静默吞掉，点击无反应。
// 修法：ctx.inject(['uiWorkspace'], ...) 可选注入（不能写进 inject 数组，
// 否则旧宿主整个插件起不来）；同时保留 ctx.uiWorkspace 直连兜底。
{
  const propsLive = (mode, sessionId) => ({
    useProjection: (key) => {
      if (key === 'todos') return [{ content: '计划', status: 'in_progress' }]
      if (key === 'agentTeam') return { enabled: true, tasks: [ACTIVE_TASK] }
      if (key === 'subagentCatalog') return [{ id: 'agent-live', createdAt: 1, mode, name: '执行者甲' }]
      return undefined
    },
    sessionId,
    __scopeId: 'inject-' + sessionId,
    __forceExpanded: true,
  })

  // ① 只有可选注入：ctx 本身没有 uiWorkspace（模拟 Cordis 直接访问会抛错）。
  {
    let specLocal = null
    new Function('window', source)({ __ModuleLoader__: { load(input) { specLocal = input } } })
    const modLocal = specLocal.factory(requireFn)
    const registered = []
    const opened = []
    const injectedDeps = []
    const ctx = {
      slots: { inject(name, factory) { factory() }, register(def, component) { registered.push(component); return () => {} } },
      effect(fn) { try { fn() } catch { /* 忽略 */ } },
      inject(deps, callback) {
        injectedDeps.push(Array.isArray(deps) ? deps.slice() : deps)
        const scope = { uiWorkspace: { openSession(address) { opened.push(address) } } }
        const cleanup = callback(scope)
        return { dispose() { if (typeof cleanup === 'function') cleanup() } }
      },
    }
    Object.defineProperty(ctx, 'uiWorkspace', {
      get() { throw new Error('cannot get property "uiWorkspace" without inject') },
    })
    modLocal.apply(ctx)
    const P = registered[0]
    const tree = P(propsLive('continuable', 'parent-inject'))
    const button = sectionOf(tree, 'agents').children[1].children[0].children[0]
    button.props.onClick()
    check('9-1：ctx.inject 调用声明 ["uiWorkspace"]', injectedDeps[0], ['uiWorkspace'])
    check('9-2：点击通过注入的 uiWorkspace.openSession 调用一次', opened.length, 1)
    check('9-3：openSession 收到 {parentSessionId, childSessionId, mode}',
      opened[0], { parentSessionId: 'parent-inject', childSessionId: 'agent-live', mode: 'continuable' })
  }

  // ② ctx.inject 不存在（旧宿主）：点击必须静默忽略，不崩。
  {
    let specLocal = null
    new Function('window', source)({ __ModuleLoader__: { load(input) { specLocal = input } } })
    const modLocal = specLocal.factory(requireFn)
    const registered = []
    modLocal.apply({
      slots: { inject(name, factory) { factory() }, register(def, component) { registered.push(component); return () => {} } },
      effect(fn) { try { fn() } catch { /* 忽略 */ } },
    })
    const tree = registered[0](propsLive('continuable', 'parent-old'))
    const button = sectionOf(tree, 'agents').children[1].children[0].children[0]
    let error = null
    try { button.props.onClick() } catch (caught) { error = caught }
    check('9-4：ctx.inject 不可用（旧宿主）→ 点击不崩', error, null)
  }

  // ③ ctx.uiWorkspace 直接可用（属性路径）→ 兜底也能跳转。
  {
    let specLocal = null
    new Function('window', source)({ __ModuleLoader__: { load(input) { specLocal = input } } })
    const modLocal = specLocal.factory(requireFn)
    const registered = []
    const opened = []
    modLocal.apply({
      slots: { inject(name, factory) { factory() }, register(def, component) { registered.push(component); return () => {} } },
      effect(fn) { try { fn() } catch { /* 忽略 */ } },
      uiWorkspace: { openSession(address) { opened.push(address) } },
    })
    const tree = registered[0](propsLive('continuable', 'parent-direct'))
    const button = sectionOf(tree, 'agents').children[1].children[0].children[0]
    button.props.onClick()
    check('9-5：ctx.uiWorkspace 直接可用 → 也能跳转', opened.length, 1)
    check('9-6：直连兜底参数完整', opened[0],
      { parentSessionId: 'parent-direct', childSessionId: 'agent-live', mode: 'continuable' })
  }

  // ④ external 模式没有本地子会话 → 仍静态不可点。
  {
    let specLocal = null
    new Function('window', source)({ __ModuleLoader__: { load(input) { specLocal = input } } })
    const modLocal = specLocal.factory(requireFn)
    const registered = []
    modLocal.apply({
      slots: { inject(name, factory) { factory() }, register(def, component) { registered.push(component); return () => {} } },
      effect(fn) { try { fn() } catch { /* 忽略 */ } },
      uiWorkspace: { openSession() {} },
    })
    const tree = registered[0](propsLive('external', 'parent-external'))
    const row = sectionOf(tree, 'agents').children[1].children[0]
    check('9-7：external 模式仍是静态 li', row.type, 'li')
    check('9-8：external 行内没有 button', row.children.filter((child) => child?.type === 'button').length, 0)
    ok('9-9：external 行带 static 标记', row.props.className.includes('tp-agent-row-static'))
  }

  // ⑤ 可选注入服务缺席（回调永不执行）：点击静默忽略，不崩。
  {
    let specLocal = null
    new Function('window', source)({ __ModuleLoader__: { load(input) { specLocal = input } } })
    const modLocal = specLocal.factory(requireFn)
    const registered = []
    modLocal.apply({
      slots: { inject(name, factory) { factory() }, register(def, component) { registered.push(component); return () => {} } },
      effect(fn) { try { fn() } catch { /* 忽略 */ } },
      inject() { return { dispose() {} } },
    })
    const tree = registered[0](propsLive('continuable', 'parent-absent'))
    const button = sectionOf(tree, 'agents').children[1].children[0].children[0]
    let error = null
    try { button.props.onClick() } catch (caught) { error = caught }
    check('9-10：uiWorkspace 服务缺席时点击静默忽略', error, null)
  }
}

console.log('\n[10] 上一轮记忆：子代理 + 共享任务跨轮保留（W4；现在是兜底补充）')
// W5 起面板的「当前/最近派遣」主判据是 catalog.createdAt 聚类（见 [11]）；
// lastRoundByScope 只在 catalog / team 暂时读不到时兜底，本节锁定它的记忆语义。
//
// 用户原话：「为什么你不记录当次运行的子agent呢？你结束任务直接关闭了，
// 导致进度任务已经找不到当轮执行的agent了。还有共享任务也是。我的想法
// 直到新开并发才清除上一轮调用的子agent和共享任务列表。」
//
// 官方没有轮次概念：agentTeam 任务完成后仍在表里（status 变 completed），
// subagentCatalog 只增不减。面板用模块级记忆按 session 隔离保存上一轮。
const {
  MAX_ROUND_SCOPES,
  roundKeyOf,
  rememberRound,
  lastRoundOf,
  lastRoundScopeCount,
  resolveLastRoundTasks,
  clearLastRound,
} = mod.__test

const taskOf = (id, overrides = {}) => ({
  id,
  subject: '任务 ' + id,
  status: 'in_progress',
  ownerId: 'agent-' + id,
  ownerName: '执行者 ' + id,
  ...overrides,
})
const agentOf = (id, overrides = {}) => ({
  id: 'agent-' + id,
  createdAt: 1,
  mode: 'continuable',
  name: '代理 ' + id,
  ...overrides,
})

console.log('\n[10a] roundKey：任务 id 排序 join（与状态无关）')
{
  clearLastRound()
  check('10a-1：空数组 roundKey 为空串', roundKeyOf([]), '')
  check('10a-2：roundKey 按 id 排序 join', roundKeyOf([taskOf('b'), taskOf('a')]), 'a,b')
  check('10a-3：roundKey 与状态无关', roundKeyOf([taskOf('a', { status: 'completed' })]), 'a')
  check('10a-4：MAX_ROUND_SCOPES 常量 = 8', MAX_ROUND_SCOPES, 8)
}

console.log('\n[10b] 记忆更新规则：空不动 / 同批更新 / 新批替换')
{
  clearLastRound()
  check('10b-1：从没派发 → lastRoundOf null', lastRoundOf('s-none'), null)
  check('10b-2：currentTasks 为空不创建记忆', rememberRound('s-none', [], []), null)
  check('10b-3：currentTasks 为脏值也不创建记忆', rememberRound('s-none', 'nope', null), null)

  const agents = [agentOf('a')]
  rememberRound('s-basic', [taskOf('t1')], agents)
  check('10b-4：有任务 → 写入记忆', lastRoundOf('s-basic').roundKey, 't1')
  check('10b-5：快照保存任务字段', lastRoundOf('s-basic').tasks[0].subject, '任务 t1')
  check('10b-6：快照保存子代理', lastRoundOf('s-basic').agents[0].name, '代理 a')

  const sameBatch = rememberRound('s-basic', [
    taskOf('t1', { status: 'completed', subject: '改名' }),
  ], agents)
  check('10b-7：同一批更新不换 roundKey', sameBatch.roundKey, 't1')
  check('10b-8：同一批状态被更新（in_progress → completed）', lastRoundOf('s-basic').tasks[0].status, 'completed')
  check('10b-9：同一批 subject 被更新', lastRoundOf('s-basic').tasks[0].subject, '改名')

  const replaced = rememberRound('s-basic', [taskOf('t2')], [agentOf('b')])
  check('10b-10：不同 id 集合 → 新一批替换', replaced.roundKey, 't2')
  check('10b-11：旧任务被整批丢弃',
    lastRoundOf('s-basic').tasks.some((task) => task.id === 't1'), false)
  check('10b-12：旧子代理也被整批丢弃',
    lastRoundOf('s-basic').agents.some((agent) => agent.name === '代理 a'), false)

  const kept = rememberRound('s-basic', [], [])
  check('10b-13：当前轮为空 → 保留上一轮 roundKey', kept.roundKey, 't2')
  check('10b-14：当前轮为空不修改快照', lastRoundOf('s-basic').tasks[0].id, 't2')
}

console.log('\n[10c] lastRoundByScope 上限 8（FIFO 淘汰最旧）')
{
  clearLastRound()
  for (let index = 1; index <= 9; index += 1) {
    rememberRound('cap-' + index, [taskOf('task-' + index)], [])
  }
  check('10c-1：9 个作用域只保留 8 个', lastRoundScopeCount(), 8)
  check('10c-2：最旧作用域被 FIFO 淘汰', lastRoundOf('cap-1'), null)
  check('10c-3：第 2 个作用域仍在', lastRoundOf('cap-2')?.roundKey, 'task-2')
  check('10c-4：最新作用域在', lastRoundOf('cap-9')?.roundKey, 'task-9')
  clearLastRound()
}

console.log('\n[10d] 渲染：当前轮进行中（当前子代理 / 共享任务）')
{
  clearLastRound()
  const sessionId = 'w4-current'
  const tree = renderFull({
    todos: [{ content: '本轮计划一', status: 'in_progress' }],
    team: { enabled: true, tasks: [taskOf('t1'), taskOf('t2')] },
    catalog: [agentOf('t1'), agentOf('t2')],
    sessionId,
    expanded: true,
  })
  const text = collectText(tree).join('|')
  check('10d-1：当前轮显示「当前派遣」', text.includes('当前派遣'), true)
  check('10d-2：当前轮显示「共享任务」', text.includes('共享任务'), true)
  check('10d-3：当前轮不显示最近批次标题', text.includes('最近派遣'), false)
  check('10d-4：当前轮 section data-round=current', sectionOf(tree, 'agents')?.props?.['data-round'], 'current')
  check('10d-5：当前轮显示 2 个 agent', sectionOf(tree, 'agents').children[1].children.length, 2)
  check('10d-6：当前轮显示 2 个共享任务', sectionOf(tree, 'shared-tasks').children[1].children.length, 2)
  check('10d-7：当前轮任务 data-status=in_progress',
    sectionOf(tree, 'shared-tasks').children[1].children.map((row) => row.props['data-status']),
    ['in_progress', 'in_progress'])
}

console.log('\n[10e] 渲染：轮次结束（全部 completed）→ 仍显示上一轮')
{
  clearLastRound()
  const sessionId = 'w4-last'
  // 第一轮：两个任务在跑（写入上一轮记忆）
  renderFull({
    todos: null,
    team: { enabled: true, tasks: [taskOf('t1'), taskOf('t2')] },
    catalog: [agentOf('t1'), agentOf('t2')],
    sessionId,
    expanded: true,
  })
  // 轮次结束：同样的任务全部 completed
  const tree = renderFull({
    todos: null,
    team: {
      enabled: true,
      tasks: [taskOf('t1', { status: 'completed' }), taskOf('t2', { status: 'completed' })],
    },
    catalog: [agentOf('t1'), agentOf('t2')],
    sessionId,
    expanded: true,
  })
  const text = collectText(tree).join('|')
  check('10e-1：仍显示「最近派遣」', text.includes('最近派遣'), true)
  check('10e-2：仍显示「最近共享任务」', text.includes('最近共享任务'), true)
  check('10e-3：不再显示「当前派遣」', text.includes('当前派遣'), false)
  check('10e-4：上一轮 agent 仍有 2 行', sectionOf(tree, 'agents').children[1].children.length, 2)
  check('10e-5：上一轮任务仍有 2 行', sectionOf(tree, 'shared-tasks').children[1].children.length, 2)
  check('10e-6：上一轮任务行状态点是 ✓',
    sectionOf(tree, 'shared-tasks').children[1].children.map((row) => row.children[0].children[0]),
    ['✓', '✓'])
  // W9：上一轮记忆没有 subagentTiming（状态不可读）→ 一律 ○，绝不宣称已结束。
  check('10e-7：上一轮 agent 无 timing → ○（状态未知，不宣称结束）',
    sectionOf(tree, 'agents').children[1].children.map((row) => (
      row.children[0]?.type === 'button'
        ? row.children[0].children[0].children[0]
        : row.children[0].children[0]
    )),
    ['○', '○'])
  check('10e-8：上一轮任务 data-status=completed',
    sectionOf(tree, 'shared-tasks').children[1].children.map((row) => row.props['data-status']),
    ['completed', 'completed'])
  check('10e-9：上一轮 section data-round=last', sectionOf(tree, 'agents')?.props?.['data-round'], 'last')
  check('10e-10：上一轮不显示旧的全局空状态文案', text.includes('当前暂无 agent 任务派遣'), false)
  // 2026-11-26：上一轮记忆里的 2 个 agent 就是轮内 agents（同源）→ 0/2（无 timing
  // → 均未完成），不再是 todos 口径的 0/0。
  check('10e-11：上一轮收起态进度按轮内 agent 计（0/2 · 0%）',
    tree.children[0].children[2].children[0], '0/2 · 0%')
}

console.log('\n[10f] 上一轮里的 pending 用 ○（其余按 completed ✓）')
{
  clearLastRound()
  const sessionId = 'w4-pending'
  rememberRound(sessionId, [taskOf('p1'), taskOf('p2')], [agentOf('p1')])
  const tree = renderFull({
    todos: null,
    team: {
      enabled: true,
      tasks: [taskOf('p1', { status: 'pending' }), taskOf('p2', { status: 'completed' })],
    },
    catalog: [],
    sessionId,
    expanded: true,
  })
  const rows = sectionOf(tree, 'shared-tasks').children[1].children
  check('10f-1：上一轮 pending 显示 ○', rows[0].children[0].children[0], '○')
  check('10f-2：上一轮 pending data-status', rows[0].props['data-status'], 'pending')
  check('10f-3：上一轮 completed 显示 ✓', rows[1].children[0].children[0], '✓')
}

console.log('\n[10g] 新一批开始（不同 task id 集合）→ 上一轮被替换')
{
  clearLastRound()
  const sessionId = 'w4-replace'
  renderFull({
    todos: null,
    team: { enabled: true, tasks: [taskOf('old-1'), taskOf('old-2')] },
    catalog: [agentOf('old-1'), agentOf('old-2')],
    sessionId,
    expanded: true,
  })
  const tree = renderFull({
    todos: null,
    team: { enabled: true, tasks: [taskOf('new-1')] },
    catalog: [agentOf('new-1')],
    sessionId,
    expanded: true,
  })
  const text = collectText(tree).join('|')
  check('10g-1：新一批显示新任务', text.includes('new-1'), true)
  check('10g-2：新一批不显示旧任务', text.includes('old-1') || text.includes('old-2'), false)
  check('10g-3：新一批不显示旧子代理', text.includes('代理 old-1'), false)
  check('10g-4：记忆被整批替换', lastRoundOf(sessionId).roundKey, 'new-1')
  // 新一批结束 → 只显示 new-1，不回到旧批
  const ended = renderFull({
    todos: null,
    team: { enabled: true, tasks: [taskOf('new-1', { status: 'completed' })] },
    catalog: [],
    sessionId,
    expanded: true,
  })
  const endedText = collectText(ended).join('|')
  check('10g-5：新一批结束后仍显示 new-1', endedText.includes('new-1'), true)
  check('10g-6：旧批任务不会回来', endedText.includes('old-1') || endedText.includes('old-2'), false)
}

console.log('\n[10h] 同一批任务状态变化 → 不算新一批，更新同一 lastRound')
{
  clearLastRound()
  const key = 'w4-same-batch'
  rememberRound(key, [taskOf('t1'), taskOf('t2')], [agentOf('t1'), agentOf('t2')])
  const before = lastRoundOf(key)
  rememberRound(key, [
    taskOf('t1', { status: 'completed' }),
    taskOf('t2', { status: 'in_progress' }),
  ], [agentOf('t1'), agentOf('t2')])
  check('10h-1：同一批 roundKey 不变', lastRoundOf(key).roundKey, before.roundKey)
  check('10h-2：同一批状态更新（in_progress → completed）', lastRoundOf(key).tasks[0].status, 'completed')
  check('10h-3：同一批仍是 2 条任务', lastRoundOf(key).tasks.length, 2)

  // 唯一任务完成 → currentTasks 变空：保留记忆，不视为新一批
  const one = 'w4-one-task'
  rememberRound(one, [taskOf('solo')], [agentOf('solo')])
  const kept = rememberRound(one, [], [])
  check('10h-4：唯一任务完成（currentTasks 空）→ 记忆保留', kept.roundKey, 'solo')
  check('10h-5：记忆仍是同一批', lastRoundOf(one).tasks[0].id, 'solo')
}

console.log('\n[10i] 多 session 隔离：两个 scopeKey 各自独立')
{
  clearLastRound()
  renderFull({
    todos: null,
    team: { enabled: true, tasks: [taskOf('a-1')] },
    catalog: [agentOf('a-1')],
    sessionId: 'w4-session-A',
    expanded: true,
  })
  renderFull({
    todos: null,
    team: { enabled: true, tasks: [taskOf('b-1')] },
    catalog: [agentOf('b-1')],
    sessionId: 'w4-session-B',
    expanded: true,
  })
  check('10i-1：A 会话记忆独立', lastRoundOf('w4-session-A').roundKey, 'a-1')
  check('10i-2：B 会话记忆独立', lastRoundOf('w4-session-B').roundKey, 'b-1')
  const treeA = renderFull({
    todos: null,
    team: { enabled: true, tasks: [taskOf('a-1', { status: 'completed' })] },
    catalog: [],
    sessionId: 'w4-session-A',
    expanded: true,
  })
  const textA = collectText(treeA).join('|')
  check('10i-3：A 结束后显示 A 的上一轮', textA.includes('a-1'), true)
  check('10i-4：A 的上一轮不含 B 的任务', textA.includes('b-1'), false)
  check('10i-5：B 记忆未受影响', lastRoundOf('w4-session-B').roundKey, 'b-1')
}

console.log('\n[10j] 空状态：从没派发过 → 0/0 + 三节各自空状态')
{
  clearLastRound()
  const tree = renderFull({
    todos: null,
    team: { enabled: true, tasks: [] },
    catalog: [],
    sessionId: 'w4-empty',
    expanded: true,
  })
  const text = collectText(tree).join('|')
  check('10j-1：从没派发 → 三节空状态文案',
    ['当前没有派遣的子代理', '当前没有共享任务', '当前没有任务计划']
      .map((emptyText) => text.includes(emptyText)), [true, true, true])
  check('10j-2：从没派发 → 没有上一轮标题', text.includes('上一轮'), false)
  check('10j-3：从没派发收起态 0/0', tree.children[0].children[2].children[0], '0/0 · 0%')
  check('10j-4：从没派发三节仍常驻（不是 null）',
    ['agents', 'shared-tasks', 'plan'].map((name) => sectionOf(tree, name) !== null), [true, true, true])
}

console.log('\n[10k] 不显示任何跨轮累计统计')
{
  clearLastRound()
  const sessionId = 'w4-nocount'
  renderFull({
    todos: null,
    team: { enabled: true, tasks: [taskOf('c1'), taskOf('c2')] },
    catalog: [agentOf('c1'), agentOf('c2')],
    sessionId,
    expanded: true,
  })
  const tree = renderFull({
    todos: null,
    team: {
      enabled: true,
      tasks: [taskOf('c1', { status: 'completed' }), taskOf('c2', { status: 'completed' })],
    },
    catalog: [],
    sessionId,
    expanded: true,
  })
  const text = collectText(tree).join('|')
  check('10k-1：不出现跨轮累计统计', /累计|总计|项已完成|项完成|共\s*\d+\s*项/.test(text), false)
  check('10k-2：不显示历史任务', text.includes('task-hist'), false)
}

console.log('\n[10l] 卸载后上一轮记忆清空')
{
  clearLastRound()
  let specLocal = null
  new Function('window', source)({ __ModuleLoader__: { load(input) { specLocal = input } } })
  const modLocal = specLocal.factory(requireFn)
  const effects = []
  const registered = []
  modLocal.apply({
    slots: { inject(name, factory) { factory() }, register(def, component) { registered.push(component); return () => {} } },
    effect(fn) { effects.push(fn); return () => {} },
  })
  const PanelLocal = registered[0]
  PanelLocal({
    useProjection: (key) => {
      if (key === 'todos') return null
      if (key === 'agentTeam') return { enabled: true, tasks: [taskOf('u1')] }
      if (key === 'subagentCatalog') return [agentOf('u1')]
      return undefined
    },
    sessionId: 'w4-unmount',
    __forceExpanded: false,
  })
  const localTest = modLocal.__test
  check('10l-1：卸载前记忆存在', localTest.lastRoundOf('w4-unmount')?.roundKey, 'u1')
  check('10l-2：卸载前作用域数 > 0', localTest.lastRoundScopeCount() > 0, true)
  // 【变更 M2 合并】合并包 apply 先装配徽标区（它的 locale effect 也进 effects），
  // 面板区的卸载清理 effect 是**最后一个**：按尾部取，不按下标 0。
  const cleanup = effects[effects.length - 1]()
  cleanup()
  check('10l-3：卸载后上一轮记忆清空', localTest.lastRoundOf('w4-unmount'), null)
  check('10l-4：卸载后作用域数归零', localTest.lastRoundScopeCount(), 0)
}

console.log('\n[10m] resolveLastRoundTasks：team 缺失时按已结束处理')
{
  const resolved = resolveLastRoundTasks([taskOf('x')], null)
  check('10m-1：team 缺失仍返回记住的任务', resolved.length, 1)
  check('10m-2：team 缺失时 in_progress 按 completed', resolved[0].status, 'completed')
  const resolvedDirty = resolveLastRoundTasks('bad', 'bad')
  check('10m-3：脏值 → 空数组', resolvedDirty, [])
}

console.log('\n[11] 最新派遣批次：catalog.createdAt 聚类（W5 修正）')
//
// 2026-11-23 用户实测：**正在跑的子代理在面板上看不到**，只显示上一轮 demo-a。
// 根因：旧判据「catalog ∩ in_progress 任务的 ownerId」—— 子代理不一定领共享任务，
// 就被整个漏掉。新模型：subagentCatalog 每条都有 createdAt，按相邻间隔
// > BATCH_GAP_MS 切批，只展示**最新一批**的 agent（不要求领任务）。
// catalog 是官方持久投影 → 刷新页面后首次渲染天然有内容，不需要内存回填。
// X14（2026-11-24）：展示范围升级为「在跑段 ∪ 最新段」（见 [17]）。本节的
// 「只取最新一批」断言全部发生在**无在跑成员**场景（并集退化为最新段），
// 因此语义不变、断言全部保持。
const { BATCH_GAP_MS, latestBatchOf, batchAgentsOf, tasksOfBatch } = mod.__test

const T0 = 1700000000000
const catalogAgentOf = (id, createdAt, overrides = {}) => ({
  id,
  createdAt,
  mode: 'continuable',
  name: '代理 ' + id,
  ...overrides,
})
const batchTaskOf = (id, ownerId, overrides = {}) => ({
  id,
  subject: '任务 ' + id,
  status: 'completed',
  ownerId,
  ownerName: '执行者 ' + ownerId,
  ...overrides,
})
/** 渲染树里的 agent 行 / 共享任务行（小节不存在 → 空数组）。 */
const agentRowsOf = (tree) => sectionOf(tree, 'agents')?.children?.[1]?.children ?? []
const sharedRowsOf = (tree) => sectionOf(tree, 'shared-tasks')?.children?.[1]?.children ?? []
/** agent 行首图标：可点击行包了一层 button，静态行直接是 li > span。 */
const agentRowIcon = (row) => (row?.children?.[0]?.type === 'button'
  ? row.children[0].children[0]?.children?.[0]
  : row?.children?.[0]?.children?.[0])

console.log('\n[11a] latestBatchOf：createdAt 聚类与脏值')
{
  check('11a-1：BATCH_GAP_MS = 120000（2 分钟）', BATCH_GAP_MS, 120000)
  check('11a-2：null → 空', latestBatchOf(null), [])
  check('11a-3：undefined → 空', latestBatchOf(undefined), [])
  check('11a-4：非数组 → 空', latestBatchOf('bad'), [])
  check('11a-5：空数组 → 空', latestBatchOf([]), [])
  check('11a-6：条目没有 createdAt 无法聚类 → 忽略',
    latestBatchOf([{ id: 'a', mode: 'continuable' }]), [])
  check('11a-7：createdAt 非有限数字 → 忽略',
    latestBatchOf([{ id: 'a', createdAt: 'yesterday' }, { id: 'b', createdAt: Number.NaN }]), [])
  check('11a-8：脏条目被跳过',
    latestBatchOf([null, 'x', 42, [], { id: '', createdAt: 1 }, catalogAgentOf('ok', 5)]).length, 1)
  const sorted = latestBatchOf([
    catalogAgentOf('b', T0 + 1000),
    catalogAgentOf('a', T0),
  ])
  check('11a-9：输出按 createdAt 升序（与输入顺序无关）', sorted.map((agent) => agent.id), ['a', 'b'])
  check('11a-10：输出保留 createdAt', sorted[0].createdAt, T0)
  check('11a-11：name 缺失用 label',
    latestBatchOf([{ id: 'l1', createdAt: 1, label: '标签名', mode: 'one-shot' }])[0].name, '标签名')
  check('11a-12：name / label 都缺用 id',
    latestBatchOf([{ id: 'l2', createdAt: 1, mode: 'one-shot' }])[0].name, 'l2')
  const duplicate = latestBatchOf([
    catalogAgentOf('dup', T0),
    catalogAgentOf('dup', T0 + 500, { name: '新的' }),
  ])
  check('11a-13：同一 id 只保留一条', duplicate.length, 1)
  check('11a-14：同一 id 保留 createdAt 最大的', duplicate[0].name, '新的')
}

console.log('\n[11b] 87 条历史 + 最新一条 30 秒前 → 只显示最新一批')
{
  const history = Array.from({ length: 86 }, (_, index) => catalogAgentOf(
    'hist-' + index,
    T0 - (86 - index) * 10 * 60 * 1000,
    { name: '历史代理 ' + index },
  ))
  const fresh = catalogAgentOf('fresh', T0 - 30000, { name: '最新代理' })
  const batch = latestBatchOf([...history, fresh])
  check('11b-1：87 条 catalog 只取最新 1 个', batch.length, 1)
  check('11b-2：最新批次就是 30 秒前那个', batch[0].id, 'fresh')

  clearLastRound()
  const tree = renderFull({
    todos: null,
    team: { enabled: true, tasks: [] },
    catalog: [...history, fresh],
    sessionId: 'w5-87',
    expanded: true,
  })
  const text = collectText(tree).join('|')
  check('11b-3：渲染只显示 1 个 agent', agentRowsOf(tree).length, 1)
  check('11b-4：显示的是最新代理', text.includes('最新代理'), true)
  check('11b-5：历史代理全部不显示', text.includes('历史代理'), false)
  check('11b-6：没任务也照常显示批次', text.includes('最近派遣'), true)
  check('11b-7：首次渲染不依赖客户端内存', lastRoundOf('w5-87'), null)
  clearLastRound()
}

console.log('\n[11c] 最新一批 2 个 agent（相差 5 秒）→ 两个都显示；上一批不显示')
{
  const batch = latestBatchOf([
    catalogAgentOf('a', T0 - 10000),
    catalogAgentOf('b', T0 - 5000),
    catalogAgentOf('old', T0 - 10 * 60 * 1000),
  ])
  check('11c-1：5 秒间隔算同一批', batch.map((agent) => agent.id), ['a', 'b'])
  check('11c-2：10 分钟前的上一批被排除',
    batch.some((agent) => agent.id === 'old'), false)

  clearLastRound()
  const tree = renderFull({
    todos: null,
    team: { enabled: true, tasks: [] },
    catalog: [
      catalogAgentOf('a', T0 - 10000, { name: '并发甲' }),
      catalogAgentOf('b', T0 - 5000, { name: '并发乙' }),
      catalogAgentOf('old', T0 - 10 * 60 * 1000, { name: '上一批代理' }),
    ],
    sessionId: 'w5-batch2',
    expanded: true,
  })
  const text = collectText(tree).join('|')
  check('11c-3：面板显示 2 个 agent', agentRowsOf(tree).length, 2)
  check('11c-4：两个名字都出现', [text.includes('并发甲'), text.includes('并发乙')], [true, true])
  check('11c-5：上一批的 agent 不显示', text.includes('上一批代理'), false)
  clearLastRound()
}

console.log('\n[11d] 批次边界：间隔恰好 BATCH_GAP_MS 不切批')
{
  check('11d-1：间隔 = BATCH_GAP_MS 仍是同一批',
    latestBatchOf([catalogAgentOf('a', 0), catalogAgentOf('b', BATCH_GAP_MS)]).length, 2)
  const split = latestBatchOf([catalogAgentOf('a', 0), catalogAgentOf('b', BATCH_GAP_MS + 1)])
  check('11d-2：间隔 = BATCH_GAP_MS + 1 → 切新批', split.map((agent) => agent.id), ['b'])
}

console.log('\n[11e] external 不参与派遣批次（聚类本身不过滤）')
{
  const batch = latestBatchOf([
    catalogAgentOf('local', T0, { name: '本地代理' }),
    catalogAgentOf('ext', T0 + 1000, { mode: 'external', name: '外部代理' }),
  ])
  check('11e-1：聚类层保留 external（单测可分辨）', batch.length, 2)
  check('11e-2：展示层排除 external',
    batchAgentsOf(batch).map((agent) => agent.id), ['local'])
  check('11e-3：最新一批全是 external → 展示为空',
    batchAgentsOf(latestBatchOf([catalogAgentOf('ext-only', T0, { mode: 'external' })])), [])

  clearLastRound()
  const tree = renderFull({
    todos: null,
    team: { enabled: true, tasks: [] },
    catalog: [
      catalogAgentOf('local', T0, { name: '本地代理' }),
      catalogAgentOf('ext', T0 + 1000, { mode: 'external', name: '外部代理' }),
    ],
    sessionId: 'w5-external',
    expanded: true,
  })
  const text = collectText(tree).join('|')
  check('11e-4：面板显示本地代理', text.includes('本地代理'), true)
  check('11e-5：external 代理不显示', text.includes('外部代理'), false)
  check('11e-6：只渲染 1 行', agentRowsOf(tree).length, 1)
  clearLastRound()
}

console.log('\n[11f] tasksOfBatch：只取这批 ownerId 的任务，按 id 数字升序')
{
  const agents = batchAgentsOf(latestBatchOf([catalogAgentOf('agent-x', T0)]))
  const team = {
    enabled: true,
    tasks: [
      batchTaskOf('task-10', 'agent-x'),
      batchTaskOf('task-2', 'agent-x', { status: 'pending' }),
      batchTaskOf('task-3', 'agent-x', { status: 'deleted' }),
      batchTaskOf('task-1', 'agent-other', { status: 'in_progress' }),
      batchTaskOf('task-4', 'agent-x', { ownerName: '' }),
      null,
      'dirty',
    ],
  }
  const tasks = tasksOfBatch(team, agents)
  check('11f-1：只保留这批 ownerId 的任务（deleted / 他人任务被剔除）',
    tasks.map((task) => task.id), ['task-2', 'task-4', 'task-10'])
  check('11f-2：completed 与 pending 都保留（不只 in_progress）',
    tasks.map((task) => task.status), ['pending', 'completed', 'completed'])
  check('11f-3：按 task id 数字升序（task-10 不在 task-2 前面）', tasks[0].id, 'task-2')
  check('11f-4：ownerName 缺失回退到 agent 名', tasks[1].ownerName, '代理 agent-x')
  check('11f-5：team 为 null → 空', tasksOfBatch(null, agents), [])
  check('11f-6：agents 为空 → 空', tasksOfBatch(team, []), [])
  check('11f-7：team.tasks 非数组 → 空', tasksOfBatch({ enabled: true, tasks: 'bad' }, agents), [])
  const noNumber = tasksOfBatch({
    enabled: true,
    tasks: [batchTaskOf('alpha', 'agent-x'), batchTaskOf('task-1', 'agent-x')],
  }, agents)
  check('11f-8：task id 无数字时排在数字之后',
    noNumber.map((task) => task.id), ['task-1', 'alpha'])
}

console.log('\n[11g] 核心回归：agent 没领任务也要显示（旧判据会漏掉）')
{
  clearLastRound()
  const tree = renderFull({
    todos: null,
    team: {
      enabled: true,
      tasks: [batchTaskOf('task-unrelated', 'agent-nobody', { status: 'completed' })],
    },
    catalog: [catalogAgentOf('agent-idle', T0 - 1000, { name: '没领任务的代理' })],
    sessionId: 'w5-idle',
    expanded: true,
  })
  const text = collectText(tree).join('|')
  ok('11g-1：没有任务也渲染「派遣」小节', sectionOf(tree, 'agents') !== null)
  check('11g-2：显示 1 个 agent', agentRowsOf(tree).length, 1)
  check('11g-3：名字正确', text.includes('没领任务的代理'), true)
  check('11g-4：这批没有任务 → 共享任务节显示空状态',
    emptyRowOf(tree, 'shared-tasks')?.props?.['data-empty'], 'true')
  check('11g-5：标题为「最近派遣」', text.includes('最近派遣'), true)
  check('11g-6：不显示旧的全局空状态文案', text.includes('当前暂无 agent 任务派遣'), false)
  clearLastRound()
}

console.log('\n[11h] 批次任务：有任务显示 / 标题按 in_progress 判定 / 无任务回退')
{
  clearLastRound()
  const catalog = [catalogAgentOf('agent-run', T0 - 2000, { name: '执行代理' })]
  const treeRunning = renderFull({
    todos: null,
    team: {
      enabled: true,
      tasks: [batchTaskOf('task-run-1', 'agent-run', { status: 'in_progress', subject: '正在跑的任务' })],
    },
    catalog,
    sessionId: 'w5-running',
    expanded: true,
  })
  const runningText = collectText(treeRunning).join('|')
  ok('11h-1：这批有任务 → 共享任务节显示', sectionOf(treeRunning, 'shared-tasks') !== null)
  check('11h-2：任务行数 1', sharedRowsOf(treeRunning).length, 1)
  check('11h-3：任务 subject 显示', runningText.includes('正在跑的任务'), true)
  check('11h-4：有 in_progress 任务 → 标题「当前派遣」', runningText.includes('当前派遣'), true)
  check('11h-5：agent 节 data-round=current',
    sectionOf(treeRunning, 'agents').props['data-round'], 'current')
  check('11h-6：任务行 data-status=in_progress',
    sharedRowsOf(treeRunning)[0].props['data-status'], 'in_progress')

  const treeDone = renderFull({
    todos: null,
    team: {
      enabled: true,
      tasks: [batchTaskOf('task-run-1', 'agent-run', { status: 'completed', subject: '已经跑完的任务' })],
    },
    catalog,
    sessionId: 'w5-running',
    expanded: true,
  })
  const doneText = collectText(treeDone).join('|')
  check('11h-7：这批全部完成 → 标题「最近派遣」',
    doneText.includes('最近派遣'), true)
  check('11h-8：任务行 data-status=completed', sharedRowsOf(treeDone)[0].props['data-status'], 'completed')
  check('11h-9：已完成任务状态点 ✓', sharedRowsOf(treeDone)[0].children[0].children[0], '✓')

  const treeNoTask = renderFull({
    todos: null,
    team: { enabled: true, tasks: [] },
    catalog,
    sessionId: 'w5-running',
    expanded: true,
  })
  check('11h-10：这批没任务 → 共享任务节显示空状态',
    emptyRowOf(treeNoTask, 'shared-tasks')?.props?.['data-empty'], 'true')

  const treeFallback = renderFull({
    todos: null,
    team: {
      enabled: true,
      tasks: [batchTaskOf('task-elsewhere', 'agent-other', { status: 'in_progress', subject: '别处还在跑' })],
    },
    catalog,
    sessionId: 'w5-fallback',
    expanded: true,
  })
  const fallbackRows = sharedRowsOf(treeFallback)
  check('11h-11：这批没任务 → 回退显示 in_progress 任务', fallbackRows.length, 1)
  check('11h-12：回退任务 id 正确', fallbackRows[0].props['data-task-id'], 'task-elsewhere')
  clearLastRound()
}

console.log('\n[11i] 新派一个 agent（createdAt 最新）→ 面板替换成新批次')
{
  clearLastRound()
  const treeFirst = renderFull({
    todos: null,
    team: { enabled: true, tasks: [] },
    catalog: [catalogAgentOf('agent-one', T0 - 10 * 60 * 1000, { name: '第一位代理' })],
    sessionId: 'w5-replace-batch',
    expanded: true,
  })
  const firstText = collectText(treeFirst).join('|')
  check('11i-1：第一批显示', firstText.includes('第一位代理'), true)
  check('11i-2：第一批 1 行', agentRowsOf(treeFirst).length, 1)

  const treeSecond = renderFull({
    todos: null,
    team: { enabled: true, tasks: [] },
    catalog: [
      catalogAgentOf('agent-one', T0 - 10 * 60 * 1000, { name: '第一位代理' }),
      catalogAgentOf('agent-two', T0 - 5000, { name: '第二位代理' }),
    ],
    sessionId: 'w5-replace-batch',
    expanded: true,
  })
  const secondText = collectText(treeSecond).join('|')
  check('11i-3：新派 agent 后显示新批次', secondText.includes('第二位代理'), true)
  check('11i-4：上一批 agent 被替换', secondText.includes('第一位代理'), false)
  check('11i-5：新批次仍是 1 行', agentRowsOf(treeSecond).length, 1)
  clearLastRound()
}

console.log('\n[11j] 刷新场景：清空客户端内存后首次渲染仍有内容（官方投影回填）')
{
  clearLastRound()
  const catalog = [catalogAgentOf('agent-refresh', T0 - 30000, { name: '刷新后可见' })]
  const sessionId = 'w5-refresh'
  const taskRunning = batchTaskOf('task-refresh-1', 'agent-refresh', {
    status: 'in_progress',
    subject: '刷新后的任务',
  })
  const taskDone = batchTaskOf('task-refresh-1', 'agent-refresh', {
    status: 'completed',
    subject: '刷新后的任务',
  })
  renderFull({
    todos: null,
    team: { enabled: true, tasks: [taskRunning] },
    catalog,
    sessionId,
    expanded: true,
  })
  check('11j-1：刷新前内存里确实记着一轮', lastRoundOf(sessionId) !== null, true)
  // 页面刷新 = 模块重载 → 客户端内存全部清空
  clearLastRound()
  check('11j-2：刷新后内存为空', lastRoundOf(sessionId), null)
  const tree = renderFull({
    todos: null,
    team: { enabled: true, tasks: [taskDone] },
    catalog,
    sessionId,
    expanded: true,
  })
  const text = collectText(tree).join('|')
  check('11j-3：刷新后首次渲染仍显示 agent', agentRowsOf(tree).length, 1)
  check('11j-4：刷新后仍显示批次任务', text.includes('刷新后的任务'), true)
  check('11j-5：刷新后标题为「最近派遣」', text.includes('最近派遣'), true)
  check('11j-6：不显示旧的全局空状态文案', text.includes('当前暂无 agent 任务派遣'), false)
  check('11j-7：刷新后的展示不依赖内存', lastRoundOf(sessionId), null)
  clearLastRound()
}

console.log('\n[11k] 渲染：任务行按 task id 数字升序；in_progress 判定标题')
{
  clearLastRound()
  const tree = renderFull({
    todos: null,
    team: {
      enabled: true,
      tasks: [
        batchTaskOf('task-10', 'agent-order', { status: 'completed' }),
        batchTaskOf('task-2', 'agent-order', { status: 'completed' }),
        batchTaskOf('task-1', 'agent-order', { status: 'in_progress' }),
      ],
    },
    catalog: [catalogAgentOf('agent-order', T0 - 1000, { name: '排序代理' })],
    sessionId: 'w5-order',
    expanded: true,
  })
  const rows = sharedRowsOf(tree)
  check('11k-1：行顺序按数字升序',
    rows.map((row) => row.props['data-task-id']), ['task-1', 'task-2', 'task-10'])
  check('11k-2：有 in_progress 任务 → 标题「当前派遣」',
    collectText(tree).join('|').includes('当前派遣'), true)
  clearLastRound()
}

console.log('\n[12] W7 回落：无 timing 时绝不宣称子代理已结束')
//
// 用户实测（W7）：面板显示「最近派遣（已结束）」但 w6-empty-state 实际还在运行。
// 根因：subagentCatalog 的 wire 视图没有 activity；运行状态只在宿主内部 API。
// 因此 W7 定下铁律：**读不到运行状态时绝不宣称结束**。
// W8 接入官方 subagentTiming（见 [13]）；W9 进一步区分「可读」与「不可读」：
//   - 旧宿主 / 摘要缺失（timingReadable === false）→ 标题「最近派遣」，
//     agent 行只有 in_progress 任务给 ▸，其余 ○（状态未知）；
//   - timing 可读且 active 缺失（能确定已结束）→ 标题「最近派遣（已结束）」，
//     agent 行 ✓（已结束）——见 [14]。
{
  const { agentTaskStatusOf, agentIconOf } = mod.__test
  clearLastRound()

  // ── 12a 这批没有 in_progress 任务 → 「最近派遣」，全树不出现「已结束」 ──
  const treeDone = renderFull({
    todos: null,
    team: {
      enabled: true,
      tasks: [
        batchTaskOf('task-w7-done-1', 'agent-w7-done', { status: 'completed' }),
        batchTaskOf('task-w7-pending-1', 'agent-w7-pending', { status: 'pending' }),
      ],
    },
    catalog: [
      catalogAgentOf('agent-w7-done', T0 - 2000, { name: '已完成代理' }),
      catalogAgentOf('agent-w7-pending', T0 - 1000, { name: '待办代理' }),
    ],
    sessionId: 'w7-last',
    expanded: true,
  })
  const doneText = collectText(treeDone).join('|')
  check('12-1：无 in_progress → 标题「最近派遣」', sectionTitleOf(treeDone, 'agents'), '最近派遣')
  check('12-2：子代理标题不含「已结束」', sectionTitleOf(treeDone, 'agents').includes('已结束'), false)
  check('12-3：共享任务标题「最近共享任务」', sectionTitleOf(treeDone, 'shared-tasks'), '最近共享任务')
  check('12-4：共享任务标题不含「已结束」', sectionTitleOf(treeDone, 'shared-tasks').includes('已结束'), false)
  check('12-5：整棵渲染树不含「已结束」', doneText.includes('已结束'), false)

  // ── 12b 这批有 in_progress 任务 → 「当前派遣」/「共享任务」 ──
  const treeRunning = renderFull({
    todos: null,
    team: {
      enabled: true,
      tasks: [batchTaskOf('task-w7-run-2', 'agent-w7-run-2', { status: 'in_progress' })],
    },
    catalog: [catalogAgentOf('agent-w7-run-2', T0 - 1000, { name: '运行中代理' })],
    sessionId: 'w7-current',
    expanded: true,
  })
  check('12-6：有 in_progress → 标题「当前派遣」', sectionTitleOf(treeRunning, 'agents'), '当前派遣')
  check('12-7：有 in_progress → 共享任务标题「共享任务」', sectionTitleOf(treeRunning, 'shared-tasks'), '共享任务')

  // ── 12c 同一批三个 agent：无 timing（旧宿主）→ 仅 in_progress 任务给 ▸，其余 ○ ──
  const treeIcons = renderFull({
    todos: null,
    team: {
      enabled: true,
      tasks: [
        batchTaskOf('task-w7-run', 'agent-w7-run', { status: 'in_progress' }),
        batchTaskOf('task-w7-completed', 'agent-w7-completed', { status: 'completed' }),
      ],
    },
    catalog: [
      catalogAgentOf('agent-w7-run', T0 - 3000, { name: '运行代理' }),
      catalogAgentOf('agent-w7-completed', T0 - 2000, { name: '完成代理' }),
      catalogAgentOf('agent-w7-none', T0 - 1000, { name: '未知代理' }),
    ],
    sessionId: 'w7-icons',
    expanded: true,
  })
  const iconRows = agentRowsOf(treeIcons)
  check('12-8：三个 agent 各一行', iconRows.length, 3)
  check('12-9：有 in_progress 任务 → 图标 ▸', agentRowIcon(iconRows[0]), '▸')
  check('12-10：有 completed 任务但 timing 不可读 → ○（不宣称结束）',
    agentRowIcon(iconRows[1]), '○')
  check('12-11：没有任何任务 → 图标 ○（不是 ✓）', agentRowIcon(iconRows[2]), '○')
  check('12-12：未知行标注 data-agent-task-status=none',
    iconRows[2].props['data-agent-task-status'], 'none')

  // ── 12d 纯函数边界 ──
  check('12-13：agentTaskStatusOf 无任务 → none', agentTaskStatusOf([], 'a'), 'none')
  check('12-14：agentTaskStatusOf 只有 pending → none（未开始≠已完成）',
    agentTaskStatusOf([{ ownerId: 'a', status: 'pending' }], 'a'), 'none')
  check('12-15：agentTaskStatusOf 同时有 completed + in_progress → 优先 in_progress',
    agentTaskStatusOf([
      { ownerId: 'a', status: 'completed' },
      { ownerId: 'a', status: 'in_progress' },
    ], 'a'), 'in_progress')
  check('12-16：agentIconOf 三态映射',
    [agentIconOf('in_progress'), agentIconOf('completed'), agentIconOf('none')],
    ['▸', '✓', '○'])

  // ── 12e W9：源码含有三态标题文案；三节空状态文案仍在 ──
  check('12-17：源码含 W9 三态标题（最近派遣（已结束）/ 最近共享任务（已结束））',
    source.includes('最近派遣（已结束）') && source.includes('最近共享任务（已结束）'), true)
  const emptyTree = renderFull({
    todos: null,
    team: { enabled: true, tasks: [] },
    catalog: [],
    sessionId: 'w7-empty',
    expanded: true,
  })
  const emptyText = collectText(emptyTree).join('|')
  check('12-18：三节空状态文案仍在',
    ['当前没有派遣的子代理', '当前没有共享任务', '当前没有任务计划']
      .map((text) => emptyText.includes(text)), [true, true, true])
  check('12-19：全空仍显示「当前派遣」空状态标题', sectionTitleOf(emptyTree, 'agents'), '当前派遣')

  // ── 12f 用户实测场景：w6-empty-state 这类「有批次、没有任何任务」 ──
  const treeEmptyBatch = renderFull({
    todos: null,
    team: { enabled: true, tasks: [] },
    catalog: [catalogAgentOf('w6-empty-state', T0 - 1000, { name: 'w6-empty-state' })],
    sessionId: 'w7-w6-empty-state',
    expanded: true,
  })
  check('12-20：有批次但没有任务 → 标题「最近派遣」（不宣称结束）',
    sectionTitleOf(treeEmptyBatch, 'agents'), '最近派遣')
  check('12-21：有批次但没有任务的 agent → 图标 ○',
    agentRowIcon(agentRowsOf(treeEmptyBatch)[0]), '○')
  clearLastRound()
}

console.log('\n[13] W8：官方 subagentTiming 运行状态（useSessions）')
//
// 用户实测（W7 遗留）：面板分不出「子代理正在跑」还是「上一批已结束」。
// 官方有接口：与本面板**同一槽位**的子代理按钮拿到 props.useSessions，
// 用它读 state.byId（sessionId → SessionSummary 表），每个子会话带
//   projectionValues.subagentTiming = { settledMs, active?: { since, through }, lastTurnCompleted? }
// timing.active 存在 = 当前有打开的 turn = 正在运行（官方 activityDuration 判据）。
// 旧宿主没有 useSessions → 摘要 undefined → 一律按未运行（W7 降级），绝不崩。
{
  const { isRunning, agentNoteOf } = mod.__test
  const runningTiming = { projectionValues: { subagentTiming: { settledMs: 5, active: { since: T0, through: T0 + 1000 } } } }
  const idleTiming = { projectionValues: { subagentTiming: { settledMs: 5, lastTurnCompleted: true } } }
  const useSessionsOf = (byId) => (selector) => selector({ byId })

  // ── 13a 纯函数：isRunning 判据与脏值 ──
  check('13-1：timing.active 存在 → 正在运行', isRunning({ a: runningTiming }, 'a'), true)
  check('13-2：timing.active 不存在 → 未运行', isRunning({ a: idleTiming }, 'a'), false)
  check('13-3：summaries 缺失（旧宿主）→ 未运行', isRunning(undefined, 'a'), false)
  check('13-4：summaries 为 null → 未运行', isRunning(null, 'a'), false)
  check('13-5：summaries 里查不到该 id → 未运行', isRunning({ b: runningTiming }, 'a'), false)
  check('13-6：projectionValues 缺失 → 未运行', isRunning({ a: { id: 'a' } }, 'a'), false)
  check('13-7：projectionValues 脏值（字符串）→ 未运行', isRunning({ a: { projectionValues: 'x' } }, 'a'), false)
  check('13-8：subagentTiming 为 null → 未运行且不崩',
    isRunning({ a: { projectionValues: { subagentTiming: null } } }, 'a'), false)
  check('13-9：subagentTiming 为字符串 → 未运行且不崩',
    isRunning({ a: { projectionValues: { subagentTiming: 'active' } } }, 'a'), false)
  check('13-10：summaries 本身是脏值 → 未运行且不崩',
    [isRunning('bad', 'a'), isRunning(42, 'a'), isRunning([], 'a')], [false, false, false])
  check('13-11：agentId 非字符串 → 未运行', isRunning({ a: runningTiming }, undefined), false)
  check('13-12：agentNoteOf 三态（运行中 > 进行中任务 > 无）',
    [agentNoteOf(true, 'none'), agentNoteOf(false, 'in_progress'), agentNoteOf(false, 'completed')],
    ['（正在运行）', '（有进行中任务）', ''])

  // ── 13b 渲染：运行中的 agent → ▸ +「（正在运行）」+ 标题「当前派遣」──
  clearLastRound()
  const catalog = [
    catalogAgentOf('agent-w8-run', T0 - 2000, { name: '运行代理' }),
    catalogAgentOf('agent-w8-done', T0 - 1000, { name: '完成代理' }),
  ]
  const team = { enabled: true, tasks: [batchTaskOf('task-w8-done', 'agent-w8-done', { status: 'completed' })] }
  const treeRunning = renderFull({
    todos: null,
    team,
    catalog,
    sessionId: 'w8-running',
    expanded: true,
    // 同批两个 agent 的 timing 都可读：一个 active（在跑），一个 idle（已结束）。
    useSessions: useSessionsOf({ 'agent-w8-run': runningTiming, 'agent-w8-done': idleTiming }),
  })
  const runRows = agentRowsOf(treeRunning)
  check('13-13：运行中 agent 行图标 ▸', agentRowIcon(runRows[0]), '▸')
  check('13-14：运行中 agent 行带「（正在运行）」',
    collectText(runRows[0]).join('|').includes('（正在运行）'), true)
  check('13-15：运行中行 data-agent-running=true', runRows[0].props['data-agent-running'], 'true')
  check('13-16：运行中 → 标题「当前派遣」', sectionTitleOf(treeRunning, 'agents'), '当前派遣')
  check('13-17：运行中 → 共享任务节标题「共享任务」',
    sectionTitleOf(treeRunning, 'shared-tasks'), '共享任务')
  check('13-18：同批已跑成 agent 显示 ✓（已完成），不带运行后缀',
    [agentRowIcon(runRows[1]), collectText(runRows[1]).join('|').includes('（已完成）'),
      collectText(runRows[1]).join('|').includes('（正在运行）')], ['✓', true, false])
  check('13-19：已完成行 data-agent-running=false', runRows[1].props['data-agent-running'], 'false')
  check('13-20：运行中行带 tp-agent-running class',
    runRows[0].props.className.includes('tp-agent-running'), true)

  // ── 13c 渲染：timing 可读但 active 缺失 → 已结束（W9：✓ /「（已结束）」）──
  const treeIdle = renderFull({
    todos: null,
    team,
    catalog,
    sessionId: 'w8-idle',
    expanded: true,
    useSessions: useSessionsOf({ 'agent-w8-run': idleTiming, 'agent-w8-done': idleTiming }),
  })
  const idleRows = agentRowsOf(treeIdle)
  check('13-21：未运行 + 无任务 + timing 可读 → ✓（已结束）', agentRowIcon(idleRows[0]), '✓')
  check('13-22：未运行 + 有 completed 任务 → ✓', agentRowIcon(idleRows[1]), '✓')
  check('13-23：未运行但能确定 → 标题「最近派遣（已结束）」',
    sectionTitleOf(treeIdle, 'agents'), '最近派遣（已结束）')
  check('13-24：未运行但能确定 → 共享任务节标题「最近共享任务（已结束）」',
    sectionTitleOf(treeIdle, 'shared-tasks'), '最近共享任务（已结束）')
  check('13-25：未运行行不带「（正在运行）」',
    collectText(treeIdle).join('|').includes('（正在运行）'), false)

  // ── 13d 旧宿主：没有 useSessions → timing 不可读，不崩、状态未知 ○ ──
  const treeLegacy = renderFull({ todos: null, team, catalog, sessionId: 'w8-legacy', expanded: true })
  ok('13-26：无 useSessions（旧宿主）→ 面板不崩', treeLegacy !== null)
  check('13-27：旧宿主标题「最近派遣」', sectionTitleOf(treeLegacy, 'agents'), '最近派遣')
  check('13-28：旧宿主 timing 不可读 → 一律 ○（状态未知，不宣称结束）',
    [agentRowIcon(agentRowsOf(treeLegacy)[0]), agentRowIcon(agentRowsOf(treeLegacy)[1])], ['○', '○'])

  // ── 13e 摘要缺失 / 脏值：一律按未运行 ──
  const treeMissing = renderFull({
    todos: null,
    team,
    catalog,
    sessionId: 'w8-missing-id',
    expanded: true,
    useSessions: useSessionsOf({ 'someone-else': runningTiming }),
  })
  check('13-29：summaries 查不到该 id → 视为未运行（○）',
    agentRowIcon(agentRowsOf(treeMissing)[0]), '○')
  const treeDirtyTiming = renderFull({
    todos: null,
    team,
    catalog,
    sessionId: 'w8-dirty',
    expanded: true,
    useSessions: useSessionsOf({
      'agent-w8-run': { projectionValues: { subagentTiming: null } },
      'agent-w8-done': {},
    }),
  })
  ok('13-30：脏 subagentTiming / 缺 projectionValues → 渲染不崩', treeDirtyTiming !== null)
  check('13-31：脏值全部视为未运行',
    agentRowsOf(treeDirtyTiming).map((row) => row.props['data-agent-running']), ['false', 'false'])

  // ── 13f 没有共享任务、但有运行中 agent → 共享任务节标题仍是「共享任务」──
  const treeRunningNoTask = renderFull({
    todos: null,
    team: { enabled: true, tasks: [] },
    catalog: [catalogAgentOf('agent-w8-run', T0 - 1000, { name: '运行代理' })],
    sessionId: 'w8-running-no-task',
    expanded: true,
    useSessions: useSessionsOf({ 'agent-w8-run': runningTiming }),
  })
  check('13-32：无任务但有运行中 agent → 标题「共享任务」',
    sectionTitleOf(treeRunningNoTask, 'shared-tasks'), '共享任务')
  check('13-33：共享任务空状态文案不变',
    emptyRowOf(treeRunningNoTask, 'shared-tasks')?.props?.['data-empty'], 'true')
  check('13-34：无任务但有运行中 agent → 派遣标题「当前派遣」',
    sectionTitleOf(treeRunningNoTask, 'agents'), '当前派遣')

  // ── 13g 收起态运行数（可选增强）──
  const collapsedRunning = renderFull({
    todos: [{ content: '计划', status: 'pending' }],
    team: { enabled: true, tasks: [] },
    catalog: [catalogAgentOf('agent-w8-run', T0 - 1000, { name: '运行代理' })],
    sessionId: 'w8-collapsed',
    expanded: false,
    useSessions: useSessionsOf({ 'agent-w8-run': runningTiming }),
  })
  const collapsedTrigger = collapsedRunning.children[0]
  check('13-35：收起态显示「1 运行中」', collectText(collapsedTrigger).join('|').includes('1 运行中'), true)
  check('13-36：收起态运行数节点 class=tp-running',
    collapsedTrigger.children.some((child) => child?.props?.className === 'tp-running'), true)
  const collapsedIdle = renderFull({
    todos: [{ content: '计划', status: 'pending' }],
    team: { enabled: true, tasks: [] },
    catalog: [catalogAgentOf('agent-w8-run', T0 - 1000, { name: '运行代理' })],
    sessionId: 'w8-collapsed-idle',
    expanded: false,
    useSessions: useSessionsOf({ 'agent-w8-run': idleTiming }),
  })
  check('13-37：无运行中时不渲染运行数',
    collapsedIdle.children[0].children.some((child) => child?.props?.className === 'tp-running'), false)
  check('13-38：无运行中时收起态仍是 4 个子元素（W7 行为不变）',
    collapsedIdle.children[0].children.length, 4)

  // ── 13h hook 数：新增 useSessions 槽（兜底时也占槽 → 空/有数据恒定）──
  let w8Hooks = 0
  const w8React = {
    createElement,
    useState(initial) { w8Hooks += 1; return [initial, () => {}] },
    useEffect() { w8Hooks += 1 },
  }
  let w8Spec = null
  new Function('window', source)({ __ModuleLoader__: { load(input) { w8Spec = input } } })
  const w8Mod = w8Spec.factory((name) => {
    if (name === 'react') return w8React
    if (name === 'react-dom') return { createPortal }
    throw new Error('unexpected require: ' + name)
  })
  const w8Registered = []
  w8Mod.apply({
    slots: {
      inject(name, factory) { factory() },
      register(def, component) { w8Registered.push(component); return () => {} },
    },
    effect(fn) { try { fn() } catch { /* 忽略 */ } },
  })
  const PanelW8 = w8Registered[0]
  w8Hooks = 0
  PanelW8({ useProjection: () => null, __scopeId: 'w8-hooks-empty' })
  const w8HooksEmpty = w8Hooks
  w8Hooks = 0
  PanelW8({
    useProjection: () => null,
    // 替身 useSessions：消耗 1 个 hook 槽（模拟真实宿主里的订阅 hook）
    useSessions: (selector) => {
      w8React.useState(null)
      return selector({ byId: { 'agent-w8-run': runningTiming } })
    },
    __scopeId: 'w8-hooks-running',
  })
  const w8HooksRunning = w8Hooks
  // 计数替身里 useProjection 是普通函数（不计数）。
  // 【变更 NEW-11】被计数的 React hook 6 → 7：新增 useSessionStatus 兜底占槽（旧宿主
  // 也占一槽）。其余不变：useSessions 兜底 + useState×2 + 外部点击 useEffect + useNow×2。
  check('13-39【变更 NEW-11】X12 待领取展开按钮后，React hook 数 = 7（sessions + sessionStatus + useState×2 + effect + useNow×2）',
    w8HooksEmpty, 7)
  check('13-40：有运行数据 vs 无运行数据 hook 数恒定（Rules of Hooks）',
    w8HooksRunning, w8HooksEmpty)
  clearLastRound()
}

console.log('\n[14] W9：timing 可读才标注「已结束」（三态标题 / 四态行）')
//
// 用户实测：w8 的子会话 turn/start=1 / turn/end=1 → timing.active 应为 undefined（已结束），
// 但 W8 面板只显示「最近派遣」，没告诉用户已结束；W7 又因读不到状态完全不敢说。
// W9 的判据：subagentTiming 是对象 = 这条 agent 的 timing 可读；active 缺失 = 已结束。
// 读不到（旧宿主 / 摘要缺失 / 脏值）→ 状态未知，绝不宣称已结束。
{
  const {
    timingReadable, agentRowStateOf, agentNoteOf,
    agentSectionTitleOf, sharedSectionTitleOf,
  } = mod.__test
  const runningTiming = { projectionValues: { subagentTiming: { settledMs: 5, active: { since: T0, through: T0 + 1000 } } } }
  const idleTiming = { projectionValues: { subagentTiming: { settledMs: 5, lastTurnCompleted: true } } }
  const useSessionsOf = (byId) => (selector) => selector({ byId })

  // ── 14a timingReadable：与 isRunning 相同的前置检查，只差最后不判 active ──
  check('14-1：active 存在 → 可读', timingReadable({ a: runningTiming }, 'a'), true)
  check('14-2：active 缺失（已结束）→ 仍可读', timingReadable({ a: idleTiming }, 'a'), true)
  check('14-3：空 subagentTiming 对象 → 可读（active 缺失即已结束）',
    timingReadable({ a: { projectionValues: { subagentTiming: {} } } }, 'a'), true)
  check('14-4：summaries undefined（旧宿主）→ 不可读', timingReadable(undefined, 'a'), false)
  check('14-5：summaries null / 字符串 / 数组 → 不可读',
    [timingReadable(null, 'a'), timingReadable('bad', 'a'), timingReadable([], 'a')], [false, false, false])
  check('14-6：summary 查不到该 id → 不可读', timingReadable({ b: idleTiming }, 'a'), false)
  check('14-7：projectionValues 缺失 → 不可读', timingReadable({ a: { id: 'a' } }, 'a'), false)
  check('14-8：projectionValues 脏值（字符串）→ 不可读',
    timingReadable({ a: { projectionValues: 'x' } }, 'a'), false)
  check('14-9：subagentTiming null / 字符串 → 不可读',
    [timingReadable({ a: { projectionValues: { subagentTiming: null } } }, 'a'),
      timingReadable({ a: { projectionValues: { subagentTiming: 'active' } } }, 'a')], [false, false])
  check('14-10：agentId 非字符串 → 不可读', timingReadable({ a: runningTiming }, undefined), false)

  // ── 14b 行状态四态 ──
  check('14-11：running → ▸（正在运行，蓝）',
    agentRowStateOf(true, 'none', false), { icon: '▸', note: '（正在运行）', iconClass: 'tp-icon-running' })
  check('14-12：有 in_progress 任务（即使已跑成）→ ▸（有进行中任务，蓝）',
    agentRowStateOf(false, 'in_progress', true), { icon: '▸', note: '（有进行中任务）', iconClass: 'tp-icon-running' })
  check('14-13：isAgentCompleted（跑成）→ ✓（已完成，绿）',
    agentRowStateOf(false, 'none', true), { icon: '✓', note: '（已完成）', iconClass: 'tp-icon-done' })
  check('14-14：未跑成（lastTurnCompleted!==true）→ ○ 无后缀（灰，即使任务 completed 也不宣称完成）',
    agentRowStateOf(false, 'completed', false), { icon: '○', note: '', iconClass: 'tp-icon-idle' })
  check('14-15：agentNoteOf 第三参 completed →「（已完成）」', agentNoteOf(false, 'none', true), '（已完成）')
  check('14-16：agentNoteOf 缺省第三参 → 保持 W8 行为（无后缀）', agentNoteOf(false, 'completed'), '')

  // ── 14c 标题三态纯函数 ──
  check('14-17：有运行中 → 当前派遣 / 共享任务',
    [agentSectionTitleOf(true, false, false, false), sharedSectionTitleOf(true, false, false, false)],
    ['当前派遣', '共享任务'])
  check('14-18：无运行但 timing 可读 → 最近派遣（已结束）',
    agentSectionTitleOf(false, false, true, false), '最近派遣（已结束）')
  check('14-19：共享任务节同理 → 最近共享任务（已结束）',
    sharedSectionTitleOf(false, false, true, false), '最近共享任务（已结束）')
  check('14-20：timing 不可读 → 最近派遣 / 最近共享任务',
    [agentSectionTitleOf(false, false, false, false), sharedSectionTitleOf(false, false, false, false)],
    ['最近派遣', '最近共享任务'])
  check('14-21：全空 → 当前派遣 / 共享任务（空状态标题不变）',
    [agentSectionTitleOf(false, false, false, true), sharedSectionTitleOf(false, false, false, true)],
    ['当前派遣', '共享任务'])
  check('14-22：有 in_progress 任务 → 当前派遣 / 共享任务',
    [agentSectionTitleOf(false, true, true, false), sharedSectionTitleOf(false, true, true, false)],
    ['当前派遣', '共享任务'])

  // ── 14d 渲染：active 存在 → 当前派遣 + ▸（正在运行）──
  clearLastRound()
  const team = { enabled: true, tasks: [batchTaskOf('task-w9-1', 'agent-w9-run', { status: 'completed' })] }
  const catalog = [catalogAgentOf('agent-w9-run', T0 - 1000, { name: 'W9代理' })]
  const treeRunning = renderFull({
    todos: null, team, catalog, sessionId: 'w9-running', expanded: true,
    useSessions: useSessionsOf({ 'agent-w9-run': runningTiming }),
  })
  check('14-23：active 存在 → 标题「当前派遣」', sectionTitleOf(treeRunning, 'agents'), '当前派遣')
  check('14-24：active 存在 → 行 ▸ +「（正在运行）」',
    [agentRowIcon(agentRowsOf(treeRunning)[0]),
      collectText(agentRowsOf(treeRunning)[0]).join('|').includes('（正在运行）')], ['▸', true])
  check('14-25：active 存在 → 共享任务标题「共享任务」',
    sectionTitleOf(treeRunning, 'shared-tasks'), '共享任务')

  // ── 14e 渲染：active 缺失 + timing 可读 → 三处标注已结束 ──
  const treeIdle = renderFull({
    todos: null, team, catalog, sessionId: 'w9-idle', expanded: true,
    useSessions: useSessionsOf({ 'agent-w9-run': idleTiming }),
  })
  const idleRow = agentRowsOf(treeIdle)[0]
  check('14-26：active 缺失 + 可读 → 标题「最近派遣（已结束）」',
    sectionTitleOf(treeIdle, 'agents'), '最近派遣（已结束）')
  check('14-27：active 缺失 + lastTurnCompleted → 行 ✓ +「（已完成）」',
    [agentRowIcon(idleRow), collectText(idleRow).join('|').includes('（已完成）')], ['✓', true])
  check('14-28：active 缺失 + 可读 → 共享任务标题「最近共享任务（已结束）」',
    sectionTitleOf(treeIdle, 'shared-tasks'), '最近共享任务（已结束）')
  check('14-29：可读行 data-agent-timing-readable=true',
    idleRow.props['data-agent-timing-readable'], 'true')

  // ── 14f 渲染：不可判定四种来源 → 标题「最近派遣」，行 ○，整树无「已结束」──
  const unreadableCases = [
    ['旧宿主 summaries=undefined', undefined],
    ['summary 查不到该 id', useSessionsOf({ 'someone-else': idleTiming })],
    ['projectionValues 缺失', useSessionsOf({ 'agent-w9-run': { id: 'agent-w9-run' } })],
    ['subagentTiming 脏值（null）', useSessionsOf({ 'agent-w9-run': { projectionValues: { subagentTiming: null } } })],
  ]
  const unreadableResults = []
  for (let index = 0; index < unreadableCases.length; index += 1) {
    const useSessions = unreadableCases[index][1]
    const tree = renderFull({
      todos: null, team, catalog, sessionId: 'w9-unreadable-' + index, expanded: true, useSessions,
    })
    const row = agentRowsOf(tree)[0]
    unreadableResults.push({
      title: sectionTitleOf(tree, 'agents'),
      sharedTitle: sectionTitleOf(tree, 'shared-tasks'),
      icon: agentRowIcon(row),
      hasEnded: collectText(tree).join('|').includes('已结束'),
      timingAttr: row.props['data-agent-timing-readable'],
    })
  }
  check('14-30：四种不可判定来源 → 标题一律「最近派遣」',
    unreadableResults.map((item) => item.title), ['最近派遣', '最近派遣', '最近派遣', '最近派遣'])
  check('14-31：四种不可判定来源 → 共享标题一律「最近共享任务」',
    unreadableResults.map((item) => item.sharedTitle), ['最近共享任务', '最近共享任务', '最近共享任务', '最近共享任务'])
  check('14-32：四种不可判定来源 → 行一律 ○',
    unreadableResults.map((item) => item.icon), ['○', '○', '○', '○'])
  check('14-33：四种不可判定来源 → 整树不出现「已结束」',
    unreadableResults.map((item) => item.hasEnded), [false, false, false, false])
  check('14-34：四种不可判定来源 → data-agent-timing-readable=false',
    unreadableResults.map((item) => item.timingAttr), ['false', 'false', 'false', 'false'])

  // ── 14g 混合：一个在跑、一个已结束 → 标题当前派遣，行分别 ▸ / ✓ ──
  const mixedCatalog = [
    catalogAgentOf('agent-w9-run', T0 - 2000, { name: '在跑代理' }),
    catalogAgentOf('agent-w9-done', T0 - 1000, { name: '结束代理' }),
  ]
  const treeMixed = renderFull({
    todos: null,
    team: { enabled: true, tasks: [] },
    catalog: mixedCatalog,
    sessionId: 'w9-mixed',
    expanded: true,
    useSessions: useSessionsOf({ 'agent-w9-run': runningTiming, 'agent-w9-done': idleTiming }),
  })
  const mixedRows = agentRowsOf(treeMixed)
  check('14-35：混合批次 → 标题「当前派遣」', sectionTitleOf(treeMixed, 'agents'), '当前派遣')
  check('14-36：混合批次 → 行分别 ▸（正在运行）/ ✓（已完成）',
    mixedRows.map((row) => [agentRowIcon(row),
      collectText(row).join('|').includes('（正在运行）'),
      collectText(row).join('|').includes('（已完成）')]),
    [['▸', true, false], ['✓', false, true]])

  // ── 14h 三节空状态文案与标题不变 ──
  const treeEmpty = renderFull({
    todos: null, team: { enabled: true, tasks: [] }, catalog: [], sessionId: 'w9-empty', expanded: true,
  })
  check('14-37：三节空状态文案不变',
    ['当前没有派遣的子代理', '当前没有共享任务', '当前没有任务计划']
      .map((text) => collectText(treeEmpty).join('|').includes(text)), [true, true, true])
  check('14-38：全空三节标题仍是「当前派遣 / 共享任务 / 本轮计划」',
    ['agents', 'shared-tasks', 'plan'].map((name) => sectionTitleOf(treeEmpty, name)),
    ['当前派遣', '共享任务', '本轮计划'])

  // ── 14i 收起态保持 W8：无运行中不渲染运行数 ──
  const collapsedIdle = renderFull({
    todos: [{ content: '计划', status: 'pending' }],
    team: { enabled: true, tasks: [] },
    catalog,
    sessionId: 'w9-collapsed-idle',
    expanded: false,
    useSessions: useSessionsOf({ 'agent-w9-run': idleTiming }),
  })
  check('14-39：已结束（可读）时收起态不渲染「运行中」计数',
    collapsedIdle.children[0].children.some((child) => child?.props?.className === 'tp-running'), false)
  check('14-40：已结束（可读）时收起态仍是 4 个子元素（W8 不变）',
    collapsedIdle.children[0].children.length, 4)
  clearLastRound()
}

console.log('\n[15] X7：子代理行对齐官方 UI（label / token / 时长 / 模式）')
//
// 官方 SubagentHeaderLineage 每行：主标签(label||title) + 副标签(name) + tokens + 时长 + 模式。
// 数据全部来自已有投影：subagentCatalog.label / SessionSummary.title、
// projectionValues.tokenUsage（四桶）、projectionValues.subagentTiming。
{
  const {
    tokenTotalOf, formatTokens, tokenMetricOf, durationOf, formatDuration,
    durationMetricOf, agentMetricsOf, modeLabelOf, CLOCK_TICK_MS,
  } = mod.__test

  // SessionSummary 替身：{ title?, projectionValues: { tokenUsage?, subagentTiming? } }
  const summaryOf2 = (opts = {}) => {
    const projectionValues = {}
    if (opts.tokenUsage !== undefined) projectionValues.tokenUsage = opts.tokenUsage
    if (opts.timing !== undefined) projectionValues.subagentTiming = opts.timing
    const summary = { projectionValues }
    if (opts.title !== undefined) summary.title = opts.title
    return summary
  }
  // 从渲染树一行里取 主标签 / 副标签 / metrics / note（可点击行与静态行都支持）
  const agentPartsOf2 = (row) => {
    const first = row?.children?.[0]
    const kids = first?.type === 'button' ? first.children : (row?.children ?? [])
    const findByClass = (cls) => (kids ?? []).find((child) => child && child.props && child.props.className === cls)
    const content = findByClass('tp-agent-content')
    const primaryNode = (content?.children ?? []).find((child) => child?.props?.className === 'tp-agent-primary')
    const secondaryNode = (content?.children ?? []).find((child) => child?.props?.className === 'tp-agent-secondary')
    const metricsNode = findByClass('tp-agent-metrics')
    const noteNode = findByClass('tp-agent-note')
    return {
      isButtonRow: first?.type === 'button',
      primary: primaryNode?.children?.[0],
      secondary: secondaryNode?.children?.[0],
      hasSecondary: secondaryNode !== undefined,
      metrics: metricsNode?.children?.[0],
      hasMetrics: metricsNode !== undefined,
      note: noteNode?.children?.[0],
    }
  }
  const renderOne = (options = {}) => renderFull({
    todos: null,
    team: { enabled: true, tasks: [] },
    expanded: true,
    ...options,
  })

  // ── 15-1「主/副标签」（测试点 1/2/3）──
  {
    const tree = renderOne({
      catalog: [{ id: 'agent-x7', createdAt: T0, mode: 'continuable', name: 'x6-gate-scope', label: '闸门语义修正' }],
    })
    const parts = agentPartsOf2(agentRowsOf(tree)[0])
    check('15-1：label 存在 → 主标签显示 label', parts.primary, '闸门语义修正')
    check('15-2：label 存在 → 副标签显示 name（+ 模式）', parts.secondary, 'x6-gate-scope · 可继续')
    ok('15-3：label 存在 → 渲染副标签', parts.hasSecondary)
  }
  {
    const tree = renderOne({ catalog: [{ id: 'agent-x7b', createdAt: T0, mode: 'continuable', name: 'only-name' }] })
    const parts = agentPartsOf2(agentRowsOf(tree)[0])
    check('15-4：label 缺失 → 主标签显示 name', parts.primary, 'only-name')
    check('15-5：label 缺失 → 无副标签', parts.hasSecondary, false)
  }
  {
    const tree = renderOne({
      catalog: [{ id: 'agent-x7c', createdAt: T0, mode: 'continuable', name: 'name-x7c' }],
      useSessions: (selector) => selector({ byId: { 'agent-x7c': summaryOf2({ title: '摘要标题回退' }) } }),
    })
    check('15-6：label 缺失但 summary.title 存在 → 主标签用 title',
      agentPartsOf2(agentRowsOf(tree)[0]).primary, '摘要标题回退')
  }

  // ── 15-2「token 四桶与格式」（测试点 4/5/6/7）──
  {
    const usage = { uncachedInputTokens: 600000, outputTokens: 20000, cacheReadTokens: 3000, cacheWriteTokens: 0 }
    check('15-7：tokenTotalOf 四桶之和 = 623000', tokenTotalOf(usage), 623000)
    const tree = renderOne({
      catalog: [{ id: 'agent-tok', createdAt: T0, mode: 'continuable', name: 'tok-agent' }],
      now: T0 + 5000,
      useSessions: (s) => s({ byId: { 'agent-tok': summaryOf2({ tokenUsage: usage, timing: { settledMs: 5000 } }) } }),
    })
    check('15-8：四桶齐全 → metrics 显示 tokens · 时长', agentPartsOf2(agentRowsOf(tree)[0]).metrics, '623K tok · 5秒')
    check('15-9：缺一桶 → tokenTotalOf null',
      tokenTotalOf({ uncachedInputTokens: 1, outputTokens: 2, cacheReadTokens: 3 }), null)
    const treeMissing = renderOne({
      catalog: [{ id: 'agent-tok2', createdAt: T0, mode: 'continuable', name: 't2' }],
      useSessions: (s) => s({ byId: { 'agent-tok2': summaryOf2({ tokenUsage: { uncachedInputTokens: 1, outputTokens: 2, cacheReadTokens: 3 }, timing: { settledMs: 5000 } }) } }),
    })
    check('15-10：缺一桶 → metrics 不含 token',
      agentPartsOf2(agentRowsOf(treeMissing)[0]).metrics.includes('tok'), false)
    check('15-11：tokenUsage 脏值（null / 字符串 / 非对象）→ tokenTotalOf null',
      [tokenTotalOf(null), tokenTotalOf({ uncachedInputTokens: 'x', outputTokens: 1, cacheReadTokens: 1, cacheWriteTokens: 1 }), tokenTotalOf('bad')],
      [null, null, null])
    const treeDirty = renderOne({
      catalog: [{ id: 'agent-dtok', createdAt: T0, mode: 'continuable', name: 'dt' }],
      useSessions: (s) => s({ byId: { 'agent-dtok': summaryOf2({ tokenUsage: { uncachedInputTokens: null, outputTokens: 'x', cacheReadTokens: [], cacheWriteTokens: 1 } }) } }),
    })
    ok('15-12：tokenUsage 脏值 → 渲染不崩', treeDirty !== null)
    check('15-13：tokenUsage 脏值 → 不显示 metrics', agentPartsOf2(agentRowsOf(treeDirty)[0]).hasMetrics, false)
    check('15-14：formatTokens 999 → 999', formatTokens(999), '999')
    check('15-15：formatTokens 1500 → 1.5K', formatTokens(1500), '1.5K')
    check('15-16：formatTokens 2500000 → 2.5M', formatTokens(2500000), '2.5M')
  }

  // ── 15-3「时长」（测试点 8/9/10）──
  {
    const running = summaryOf2({ timing: { settledMs: 0, active: { since: T0, through: T0 + 1000 } } })
    check('15-17：active 存在 → durationOf = now - since', durationOf(running, T0 + 112000), 112000)
    check('15-18：formatDuration(112000) → 1分52秒', formatDuration(112000), '1分52秒')
    const treeRunning = renderOne({
      catalog: [{ id: 'agent-runx7', createdAt: T0, mode: 'continuable', name: 'rx' }],
      now: T0 + 112000,
      useSessions: (s) => s({ byId: { 'agent-runx7': running } }),
    })
    check('15-19：运行中按 __now 渲染 → metrics 含 1分52秒',
      agentPartsOf2(agentRowsOf(treeRunning)[0]).metrics.includes('1分52秒'), true)
    const idle = summaryOf2({ timing: { settledMs: 45000 } })
    check('15-20：active 缺失 settledMs 存在 → durationOf = settledMs', durationOf(idle, T0 + 999999), 45000)
    check('15-21：formatDuration(45000) → 45秒', formatDuration(45000), '45秒')
    check('15-22：都缺失 → durationOf null 且 durationMetricOf 空串',
      [durationOf(summaryOf2({}), T0), durationMetricOf(summaryOf2({}), T0)], [null, ''])
    check('15-23：formatDuration >=1h → 1小时05分00秒', formatDuration(3900000), '1小时05分00秒')
  }

  // ── 15-4「模式角标」（测试点 11/12/13 之 11、12）──
  {
    const oneShot = renderOne({ catalog: [{ id: 'agent-os', createdAt: T0, mode: 'one-shot', name: 'n-os', label: '一次性代理' }] })
    const continuable = renderOne({ catalog: [{ id: 'agent-co', createdAt: T0, mode: 'continuable', name: 'n-co', label: '可继续代理' }] })
    check('15-24：mode=one-shot → 副标签含 一次性',
      agentPartsOf2(agentRowsOf(oneShot)[0]).secondary.includes('一次性'), true)
    check('15-25：mode=continuable → 副标签含 可继续',
      agentPartsOf2(agentRowsOf(continuable)[0]).secondary.includes('可继续'), true)
    check('15-26：modeLabelOf 全映射',
      [modeLabelOf('one-shot'), modeLabelOf('continuable'), modeLabelOf('external'), modeLabelOf('unknown')],
      ['一次性', '可继续', '外部任务', '模式未知'])
  }

  // ── 15-5「external 静态行不变」（测试点 13）──
  {
    const tree = renderOne({
      team: { enabled: true, tasks: [{ id: 'task-ext', subject: '外部任务', status: 'in_progress', ownerId: 'agent-ext', ownerName: '外部' }] },
      catalog: [{ id: 'agent-ext', createdAt: T0, mode: 'external', name: '外部代理', label: '外部标签' }],
    })
    const row = agentRowsOf(tree)[0]
    const text = collectText(row).join('|')
    check('15-27：external 行是静态 li', row.type, 'li')
    check('15-28：external 行无 button 子元素', row.children.some((child) => child && child.type === 'button'), false)
    check('15-29：external 行不显示模式角标',
      ['一次性', '可继续', '外部任务'].map((word) => text.includes(word)), [false, false, false])
  }

  // ── 15-6「点击跳转参数不变」（测试点 14）──
  {
    let specX7 = null
    new Function('window', source)({ __ModuleLoader__: { load(input) { specX7 = input } } })
    const modX7 = specX7.factory(requireFn)
    const registeredX7 = []
    const opened = []
    modX7.apply({
      slots: { inject(name, factory) { factory() }, register(def, component) { registeredX7.push(component); return () => {} } },
      effect(fn) { try { fn() } catch { /* 忽略 */ } },
      uiWorkspace: { openSession(address) { opened.push(address) } },
    })
    const tree = registeredX7[0]({
      useProjection: (key) => {
        if (key === 'subagentCatalog') return [{ id: 'agent-click', createdAt: T0, mode: 'continuable', name: 'n-click', label: '点击代理' }]
        if (key === 'agentTeam') return { enabled: true, tasks: [] }
        return null
      },
      sessionId: 'parent-x7',
      __scopeId: 'x7-click',
      __forceExpanded: true,
    })
    const button = sectionOf(tree, 'agents').children[1].children[0].children[0]
    button.props.onClick()
    check('15-30：openSession 收到 childSessionId（参数不变）', opened[0]?.childSessionId, 'agent-click')
    check('15-31：openSession parentSessionId 不变', opened[0]?.parentSessionId, 'parent-x7')
    check('15-32：openSession mode 不变', opened[0]?.mode, 'continuable')
    check('15-33：行 title 用主标签 label', button.props.title, '打开会话：点击代理')
  }

  // ── 15-7「isRunning 后缀不回归」（测试点 15）──
  {
    const tree = renderOne({
      catalog: [{ id: 'agent-runnote', createdAt: T0, mode: 'continuable', name: 'n-run', label: '运行标签' }],
      now: T0 + 5000,
      useSessions: (s) => s({ byId: { 'agent-runnote': summaryOf2({ timing: { settledMs: 0, active: { since: T0 } } }) } }),
    })
    const parts = agentPartsOf2(agentRowsOf(tree)[0])
    check('15-34：运行中仍带（正在运行）后缀', parts.note, '（正在运行）')
    check('15-35：运行中图标仍为 ▸', agentRowIcon(agentRowsOf(tree)[0]), '▸')
    check('15-36：运行中行 data-agent-running=true', agentRowsOf(tree)[0].props['data-agent-running'], 'true')
  }

  // ── 15-8「旧宿主无 useSessions」（测试点 16）──
  {
    const tree = renderOne({ catalog: [{ id: 'agent-legacy', createdAt: T0, mode: 'continuable', name: 'n-legacy', label: '旧宿主标签' }] })
    const parts = agentPartsOf2(agentRowsOf(tree)[0])
    ok('15-37：旧宿主无 useSessions → 面板不崩', tree !== null)
    check('15-38：旧宿主 → 主标签显示 label', parts.primary, '旧宿主标签')
    check('15-39：旧宿主 → 副标签显示 name · 模式', parts.secondary, 'n-legacy · 可继续')
    check('15-40：旧宿主 → 无 token / 无时长（无 metrics）', parts.hasMetrics, false)
    check('15-41：旧宿主 → 行文本不含 token 单位', / tok/.test(collectText(agentRowsOf(tree)[0]).join('|')), false)
  }

  // ── 15-9 边界常量与纯函数 ──
  check('15-42：CLOCK_TICK_MS = 1000（X9：对齐官方 1s 心跳走字）', CLOCK_TICK_MS, 1000)
  check('15-43：agentMetricsOf 无 summary → 空串', agentMetricsOf(undefined, T0), '')
  check('15-44：tokenMetricOf 脏 summary（字符串）→ 空串', tokenMetricOf('bad'), '')
  check('15-45：durationOf 非对象 summary → null', durationOf(null, T0), null)
}

console.log('\n[15b] X8：运行时长事件驱动刷新（数据变化即重算，不再卡 0 秒）')
//
// 用户实测：刚派的子代理运行中，面板显示「23.2K tok · 0 秒 · （正在运行）」，
// 且 30 秒不动。根因：
//   1) useNow 的 useState 初值 = 挂载时刻，首帧 now - since < 1s → 「0 秒」；
//   2) 只有 30s 的 setInterval 写回 state，数据事件触发的重渲染读的仍是旧 now。
// 修法：渲染期永远 return Date.now()，数据事件（subagentTiming 变化）驱动的
// 重渲染立即让时长按当前时刻重算；心跳 CLOCK_TICK_MS=5000 只作兜底走字。
//
// since 单位结论（自证）：官方 subagentTiming 的 active.since 来自 event.time。
//   dsh-session/src/types.ts: `/** Unix epoch milliseconds. *\/ time: number`
//   dsh-session/src/index.ts: `createAppendEvent → time: Date.now()`
//   dsh-subagent/src/projection.ts: `active: { since: event.time }`，
//     turn/end: `settledMs + Math.max(0, event.time - active.since)`
//   SubagentHeaderLineage.activityDuration: running 时 end = now = Date.now()
// 故 since 是 **Unix epoch 毫秒**，与 Date.now() 同量级，公式 now - since 成立。
{
  const { durationOf, formatDuration, durationMetricOf, CLOCK_TICK_MS, useNow } = mod.__test

  // metrics 文本提取（与 [15] 的 agentPartsOf2 同口径，这里局部定义以免块作用域问题）
  const metricsOf = (row) => {
    const first = row?.children?.[0]
    const kids = first?.type === 'button' ? first.children : (row?.children ?? [])
    const node = (kids ?? []).find((child) => child && child.props && child.props.className === 'tp-agent-metrics')
    return node?.children?.[0]
  }
  const summaryTiming = (timing, tokenUsage) => {
    const projectionValues = { subagentTiming: timing }
    if (tokenUsage !== undefined) projectionValues.tokenUsage = tokenUsage
    return { projectionValues }
  }
  const renderRunning = (timing, extra = {}) => renderFull({
    todos: null,
    team: { enabled: true, tasks: [] },
    catalog: [{ id: 'agent-x8', createdAt: T0, mode: 'continuable', name: 'x8-agent' }],
    expanded: true,
    useSessions: (selector) => selector({ byId: { 'agent-x8': summaryTiming(timing, extra.tokenUsage) } }),
    ...extra.render,
  })

  // ── 测试点 1：重渲染时 now 取当前时刻（两次 Date.now 递增 → 时长增加）──
  const realNow = Date.now
  try {
    let fake = T0 + 1000
    Date.now = () => fake
    const treeT1 = renderRunning({ settledMs: 0, active: { since: T0 } })
    const first = metricsOf(agentRowsOf(treeT1)[0])
    fake = T0 + 4000
    const treeT2 = renderRunning({ settledMs: 0, active: { since: T0 } })
    const second = metricsOf(agentRowsOf(treeT2)[0])
    check('15b-1：首帧 Data.now=T0+1000 → 时长 1秒', first, '1秒')
    check('15b-2：重渲染 Date.now=T0+4000 → 时长 4秒（数据/心跳驱动即按当前时刻重算）', second, '4秒')

    // ── 测试点 2：首帧距挂载 500ms → 官方行为显示 0 秒；下一次数据渲染立即变正确值 ──
    fake = T0 + 500
    const treeFirst = renderRunning({ settledMs: 0, active: { since: T0 } })
    check('15b-3：since 距挂载 500ms → 首帧显示 0秒（官方 formatDuration(0) 行为，不特判）',
      metricsOf(agentRowsOf(treeFirst)[0]), '0秒')
    fake = T0 + 5000
    const treeNext = renderRunning({ settledMs: 0, active: { since: T0 } })
    check('15b-4：下一次（数据触发）渲染立即显示 5秒（不再卡 0 秒）',
      metricsOf(agentRowsOf(treeNext)[0]), '5秒')
  } finally {
    Date.now = realNow
  }

  // ── 测试点 3：CLOCK_TICK_MS 缩短为 5000 ──
  check('15b-5：CLOCK_TICK_MS = 1000（1s 心跳，数据流仍是主刷新源）', CLOCK_TICK_MS, 1000)

  // ── 测试点 4：tick 只在「展开且运行中」启动，收起即清理 ──
  {
    // 独立模块实例 + 持久 useState / 可捕获 effect 的 React 替身，直接驱动 useNow。
    let hookState = 0
    let hookSetter = null
    let pendingEffect = null
    const reactUseNow = {
      createElement,
      useState(initial) {
        if (hookSetter === null) hookState = initial
        const setter = (next) => { hookState = typeof next === 'function' ? next(hookState) : next }
        hookSetter = setter
        return [hookState, setter]
      },
      useEffect(fn, deps) { pendingEffect = { fn, deps } },
    }
    let specN = null
    new Function('window', source)({ __ModuleLoader__: { load(i) { specN = i } } })
    const modN = specN.factory((n) => {
      if (n === 'react') return reactUseNow
      if (n === 'react-dom') return { createPortal }
      throw new Error('unexpected require: ' + n)
    })
    const useNowN = modN.__test.useNow

    // 覆盖 setInterval / clearInterval 以观测启停。
    const realSetInterval = globalThis.setInterval
    const realClearInterval = globalThis.clearInterval
    let started = 0
    let cleared = 0
    let lastTick = null
    const realNow2 = Date.now
    try {
      globalThis.setInterval = (fn, ms) => { started += 1; lastTick = fn; return { ms } }
      globalThis.clearInterval = () => { cleared += 1 }
      Date.now = () => T0 + 777
      // active=false（收起 / 无运行中）：effect 不启动定时器
      pendingEffect = null
      const nowIdle = useNowN(false)
      ok('15b-6：无 React 时 useNow 直接返回 Date.now()（旧宿主不崩）', nowIdle === T0 + 777)
      const idleEffect = pendingEffect
      check('15b-7：active=false 时 effect 存在（hook 恒定）', typeof idleEffect?.fn, 'function')
      const idleCleanup = idleEffect.fn()
      check('15b-8：active=false 不启动心跳（setInterval 未调用）', [started, idleCleanup], [0, undefined])

      // active=true（展开且运行中）：启动定时器，回调触发 setTick 递增计数值
      pendingEffect = null
      useNowN(true)
      const runEffect = pendingEffect
      const runCleanup = runEffect.fn()
      check('15b-9：active=true 启动一次心跳（setInterval 调用 1 次）', started, 1)
      const beforeTick = hookState
      lastTick()
      check('15b-10：心跳回调 setTick 递增计数（触发重渲染，值本身不参与计算）', hookState, beforeTick + 1)
      runCleanup()
      check('15b-11：收起 / 结束 cleanup 清理定时器（clearInterval 调用 1 次）', cleared, 1)
    } finally {
      globalThis.setInterval = realSetInterval
      globalThis.clearInterval = realClearInterval
      Date.now = realNow2
    }
  }

  // ── 测试点 6：since 单位断言（Unix epoch 毫秒，与 Date.now() 同量级）──
  {
    const epochSummary = summaryTiming({ settledMs: 0, active: { since: T0 } })
    check('15b-12：since 为 Unix epoch 毫秒 → durationOf = now - since = 112000',
      durationOf(epochSummary, T0 + 112000), 112000)
    ok('15b-13：T0 是 Unix epoch 毫秒量级（> 1e12，排除「0 起相对时间」解释）', T0 > 1e12)
    // 反证：若 since 是相对时间（0 起），now - since 会得到 ~1.7e12 的天文数字，
    // 与官方 settledMs/formatDuration 明显不符 —— 故 since 必须是墙钟 epoch 毫秒。
    check('15b-14：若把 since 误当相对时间（0）→ now-since 得到天文数字 T0（证伪相对解释）',
      durationOf(summaryTiming({ settledMs: 0, active: { since: 0 } }), T0), T0)
  }

  // ── 测试点 7：props.__now 注入仍有效（测试通道保留）──
  {
    const treeInjected = renderRunning({ settledMs: 0, active: { since: T0 } }, { render: { now: T0 + 5000 } })
    check('15b-15：__now 注入固定时刻 → 时长 5秒', metricsOf(agentRowsOf(treeInjected)[0]), '5秒')
  }

  // ── 测试点 8：token 显示不回归（事件驱动改 now 后 token 仍在）──
  {
    const usage = { uncachedInputTokens: 600000, outputTokens: 20000, cacheReadTokens: 3000, cacheWriteTokens: 0 }
    const treeTok = renderRunning({ settledMs: 5000 }, { tokenUsage: usage, render: { now: T0 + 5000 } })
    check('15b-16：token 显示不回归 → metrics = 623K tok · 5秒',
      metricsOf(agentRowsOf(treeTok)[0]), '623K tok · 5秒')
  }
}

console.log('\n[16] X9：1s 走字 + 完成绿点（对齐官方 completedEntry）')
//
// 用户报告两个问题：① 时长不是 1s 1s 走（旧的是 5s tick）；② 子代理完成时官方用绿色标记，我们没有。
// 官方做法（app.asar 实读，不再调研）：
//   心跳：CatalogRows 里 running 时 setInterval(() => setNow(Date.now()), 1_000)
//   完成：completedEntry === mode!=='external' && activity==='inactive' && lastTurnCompleted===true
//   状态点：StateDot state={running?'ongoing':completed?'done':'idle'}
//      → ongoing 蓝（运行中）/ done 绿（完成）/ idle 灰（未运行/中断）
// 关键行为变化：「跑完了」与「跑成了」是两回事 —— 中断（lastTurnCompleted!==true）是灰 ○，不是绿 ✓。
{
  const {
    isAgentCompleted, isRunning, agentRowStateOf, agentNoteOf, CLOCK_TICK_MS,
    agentSectionTitleOf, sharedSectionTitleOf,
  } = mod.__test
  const useSessionsOf = (byId) => (selector) => selector({ byId })
  const summaryTiming = (timing) => ({ projectionValues: { subagentTiming: timing } })

  // ── 测试点 1：CLOCK_TICK_MS = 1000（对齐官方 1_000ms 心跳走字）──
  check('16-1：CLOCK_TICK_MS === 1000（对齐官方 1s 走字，非旧 5s）', CLOCK_TICK_MS, 1000)

  // ── 测试点 2/3/5：isAgentCompleted 官方口径 ──
  check('16-2：lastTurnCompleted===true + 不在跑 + 非 external → true',
    isAgentCompleted('continuable', false, summaryTiming({ lastTurnCompleted: true })), true)
  check('16-3：lastTurnCompleted!==true（跑完但中断）+ 不在跑 → false',
    isAgentCompleted('continuable', false, summaryTiming({ lastTurnCompleted: false })), false)
  check('16-4：lastTurnCompleted 缺失 + 不在跑（中断场景）→ false',
    isAgentCompleted('continuable', false, summaryTiming({ settledMs: 100 })), false)
  check('16-5：running===true（即使 lastTurnCompleted true）→ false（还在跑不算完成）',
    isAgentCompleted('continuable', true, summaryTiming({ lastTurnCompleted: true })), false)
  check('16-6：mode=external → 永远 false（外部任务不算本地完成）',
    isAgentCompleted('external', false, summaryTiming({ lastTurnCompleted: true })), false)

  // ── 测试点 7：脏值不崩，一律 false（按 idle）──
  check('16-7：summary null / 字符串 / 数组 → false',
    [isAgentCompleted('continuable', false, null), isAgentCompleted('continuable', false, 'bad'),
      isAgentCompleted('continuable', false, [])], [false, false, false])
  check('16-8：projectionValues 脏值 → false',
    [isAgentCompleted('continuable', false, { projectionValues: 'x' }),
      isAgentCompleted('continuable', false, { projectionValues: null })], [false, false])
  check('16-9：subagentTiming null / 字符串 → false',
    [isAgentCompleted('continuable', false, { projectionValues: { subagentTiming: null } }),
      isAgentCompleted('continuable', false, { projectionValues: { subagentTiming: 'x' } })], [false, false])
  check('16-10：lastTurnCompleted 字符串 "true" → false（严格 === true）',
    isAgentCompleted('continuable', false, summaryTiming({ lastTurnCompleted: 'true' })), false)

  // ── 测试点 2/3/4：四态图标 + 颜色 class + 后缀 ──
  check('16-11：跑成 → ✓ + tp-icon-done +（已完成）',
    agentRowStateOf(false, 'none', true), { icon: '✓', note: '（已完成）', iconClass: 'tp-icon-done' })
  check('16-12：运行中 → ▸ + tp-icon-running +（正在运行）',
    agentRowStateOf(true, 'none', false), { icon: '▸', note: '（正在运行）', iconClass: 'tp-icon-running' })
  check('16-13：有 in_progress 任务 → ▸ + tp-icon-running +（有进行中任务）',
    agentRowStateOf(false, 'in_progress', false), { icon: '▸', note: '（有进行中任务）', iconClass: 'tp-icon-running' })
  check('16-14：未跑成（中断/读不到）→ ○ + tp-icon-idle + 无后缀',
    agentRowStateOf(false, 'completed', false), { icon: '○', note: '', iconClass: 'tp-icon-idle' })
  check('16-15：agentNoteOf 跑成 →（已完成）；未跑成 → 空',
    [agentNoteOf(false, 'none', true), agentNoteOf(false, 'none', false)], ['（已完成）', ''])

  // ── 测试点 9：isRunning 判定不回归 ──
  check('16-16：isRunning active 存在→true；缺失→false',
    [isRunning({ a: summaryTiming({ active: { since: T0 } }) }, 'a'),
      isRunning({ a: summaryTiming({ lastTurnCompleted: true }) }, 'a')], [true, false])

  // ── 测试点 2/3/6/8：渲染层（跑成绿 / 中断灰 / 运行蓝 / external 不套色 / 旧宿主灰）──
  const treeGreen = renderFull({
    todos: null, team: { enabled: true, tasks: [] }, catalog: [catalogAgentOf('agent-g', T0, { name: '跑成代理' })],
    sessionId: 'x9-green', expanded: true,
    useSessions: useSessionsOf({ 'agent-g': summaryTiming({ lastTurnCompleted: true }) }),
  })
  const greenRow = agentRowsOf(treeGreen)[0]
  check('16-17：跑成渲染 → ✓ +（已完成）',
    [agentRowIcon(greenRow), collectText(greenRow).join('|').includes('（已完成）')], ['✓', true])
  check('16-18：跑成行图标带 tp-icon-done 颜色 class',
    greenRow.children[0].children[0].props.className.includes('tp-icon-done'), true)

  const treeInterrupted = renderFull({
    todos: null, team: { enabled: true, tasks: [] },
    catalog: [catalogAgentOf('agent-i', T0, { name: '中断代理' })],
    sessionId: 'x9-interrupt', expanded: true,
    useSessions: useSessionsOf({ 'agent-i': summaryTiming({ lastTurnCompleted: false }) }),
  })
  const intrRow = agentRowsOf(treeInterrupted)[0]
  check('16-19：中断（lastTurnCompleted false）→ ○ 无后缀',
    [agentRowIcon(intrRow), collectText(intrRow).join('|').includes('（已完成）')], ['○', false])
  check('16-20：中断行图标带 tp-icon-idle 颜色 class',
    intrRow.children[0].children[0].props.className.includes('tp-icon-idle'), true)

  const treeRun = renderFull({
    todos: null, team: { enabled: true, tasks: [] }, catalog: [catalogAgentOf('agent-r', T0, { name: '运行代理' })],
    sessionId: 'x9-run', expanded: true,
    useSessions: useSessionsOf({ 'agent-r': summaryTiming({ active: { since: T0 } }) }),
  })
  const runRow = agentRowsOf(treeRun)[0]
  check('16-21：运行中 → ▸（正在运行）+ tp-icon-running',
    [agentRowIcon(runRow), collectText(runRow).join('|').includes('（正在运行）'),
      runRow.children[0].children[0].props.className.includes('tp-icon-running')], ['▸', true, true])

  // external 静态行不套色（即使有 in_progress 任务 / 任务状态）
  const treeExt = renderFull({
    todos: null,
    team: { enabled: true, tasks: [{ id: 'task-ext', subject: '外部任务', status: 'in_progress', ownerId: 'agent-e', ownerName: '外部' }] },
    catalog: [{ id: 'agent-e', createdAt: T0, mode: 'external', name: '外部代理' }],
    sessionId: 'x9-ext', expanded: true,
  })
  const extRow = agentRowsOf(treeExt)[0]
  check('16-22：external 静态行是 li，图标只 tp-icon（不套色）',
    [extRow.type, extRow.children[0].props.className], ['li', 'tp-icon'])

  // 旧宿主无 useSessions → ○ 灰
  const treeLegacy = renderFull({
    todos: null, team: { enabled: true, tasks: [] }, catalog: [catalogAgentOf('agent-l', T0, { name: '旧宿主代理' })],
    sessionId: 'x9-legacy', expanded: true,
  })
  const legacyRow = agentRowsOf(treeLegacy)[0]
  check('16-23：旧宿主无 useSessions → ○ + tp-icon-idle',
    [agentRowIcon(legacyRow), legacyRow.children[0].children[0].props.className.includes('tp-icon-idle')], ['○', true])

  // 测试点 10：token / 时长显示不回归（跑成行仍显示 metrics）
  const treeMetrics = renderFull({
    todos: null, team: { enabled: true, tasks: [] }, catalog: [catalogAgentOf('agent-m', T0, { name: 'm' })],
    sessionId: 'x9-metrics', expanded: true, now: T0 + 5000,
    useSessions: useSessionsOf({ 'agent-m': { projectionValues: {
      subagentTiming: { settledMs: 5000, lastTurnCompleted: true },
      tokenUsage: { uncachedInputTokens: 600000, outputTokens: 20000, cacheReadTokens: 3000, cacheWriteTokens: 0 },
    } } }),
  })
  const metricsNodeX9 = (() => {
    const row = agentRowsOf(treeMetrics)[0]
    const first = row.children[0]
    const kids = first.type === 'button' ? first.children : row.children
    const node = kids.find((c) => c && c.props && c.props.className === 'tp-agent-metrics')
    return node?.children?.[0]
  })()
  check('16-24：跑成行 token/时长不回归（metrics = 623K tok · 5秒）', metricsNodeX9, '623K tok · 5秒')

  // ── 测试点 11：标题级（全批跑成才标「（已结束）」，有一个中断不标）──
  const treeAllDone = renderFull({
    todos: null, team: { enabled: true, tasks: [] },
    catalog: [catalogAgentOf('agent-d1', T0 - 1000, { name: 'd1' }), catalogAgentOf('agent-d2', T0, { name: 'd2' })],
    sessionId: 'x9-all-done', expanded: true,
    useSessions: useSessionsOf({
      'agent-d1': summaryTiming({ lastTurnCompleted: true }),
      'agent-d2': summaryTiming({ lastTurnCompleted: true }),
    }),
  })
  check('16-25：全批跑成 → 标题「最近派遣（已结束）」',
    sectionTitleOf(treeAllDone, 'agents'), '最近派遣（已结束）')
  check('16-26：全批跑成 → 共享标题「最近共享任务（已结束）」',
    sectionTitleOf(treeAllDone, 'shared-tasks'), '最近共享任务（已结束）')

  const treeOneInterrupt = renderFull({
    todos: null, team: { enabled: true, tasks: [] },
    catalog: [catalogAgentOf('agent-d1', T0 - 1000, { name: 'd1' }), catalogAgentOf('agent-d2', T0, { name: 'd2' })],
    sessionId: 'x9-one-interrupt', expanded: true,
    useSessions: useSessionsOf({
      'agent-d1': summaryTiming({ lastTurnCompleted: true }),
      'agent-d2': summaryTiming({ lastTurnCompleted: false }),
    }),
  })
  check('16-27：有一个中断 → 标题「最近派遣」（不加已结束）',
    sectionTitleOf(treeOneInterrupt, 'agents'), '最近派遣')
  check('16-28：有一个中断 → 共享标题「最近共享任务」',
    sectionTitleOf(treeOneInterrupt, 'shared-tasks'), '最近共享任务')
  check('16-29：有一个中断 → 整树不出现「（已结束）」',
    collectText(treeOneInterrupt).join('|').includes('（已结束）'), false)

  // ── 测试点 12（配套）：CSS 三个颜色 class + 官方 token ──
  ok('16-30：CSS 含 .tp-icon-running（蓝）', /\.tp-icon-running\{[^}]*color:/.test(source))
  ok('16-31：CSS 含 .tp-icon-done（绿）', /\.tp-icon-done\{[^}]*color:/.test(source))
  ok('16-32：CSS 含 .tp-icon-idle（灰）', /\.tp-icon-idle\{[^}]*color:/.test(source))
  ok('16-33：done 用官方 success token', /\.tp-icon-done\{[^}]*--dsw-alias-state-success-primary/.test(source))
  ok('16-34：running 用官方 business-primary token', /\.tp-icon-running\{[^}]*--dsw-alias-state-business-primary/.test(source))

  // ── 纯函数标题口径（allCompleted 语义）──
  check('16-35：agentSectionTitleOf allCompleted=true →（已结束）',
    agentSectionTitleOf(false, false, true, false), '最近派遣（已结束）')
  check('16-36：agentSectionTitleOf allCompleted=false（有中断）→ 最近派遣',
    agentSectionTitleOf(false, false, false, false), '最近派遣')
  check('16-37：sharedSectionTitleOf allCompleted=true →（已结束）',
    sharedSectionTitleOf(false, false, true, false), '最近共享任务（已结束）')
  clearLastRound()
}

console.log('\n[16b] X16：共享任务死任务检测（ledgerStatusOf + taskHealthOf + 行标注）')
//
// 背景：共享任务来自官方 agentTeam 投影（只读透传）；子代理异常结束 / 未领取时
// 任务可能永远停在 in_progress —— 面板蓝点一直扫光，用户以为还在干活。
// 修法：subagentLedgerSnapshot 投影（{epoch,agents:[...]} 行含 status/endedAt）与
// settleFacts 双事实源交叉检测，行级只读标注（data-task-health + ⚠ span），
// 绝不改官方任务板状态。
{
  const T = mod.__test
  const E0 = 1795665000000
  const MIN = 60000
  // 台账行（同 gate.mjs buildLedgerSnapshot 行形状；一行一个 run）
  const lrow = (id, createdAt, endedAt, status) => ({ id, name: id, mode: 'unknown', createdAt, endedAt, status })
  const lview = (rows) => ({ epoch: null, agents: rows })

  // ── ledgerStatusOf：三形状兼容 ──
  const parsed1 = T.ledgerStatusOf(lview([lrow('a', E0, E0 + 5 * MIN, 'completed'), lrow('b', E0, null, 'running')]))
  check('16b-1：{epoch,agents} 形状 → 2 行', parsed1.size, 2)
  check('16b-2：status 原样保留', parsed1.get('a').status, 'completed')
  check('16b-3：endedAt 保留', parsed1.get('a').endedAt, E0 + 5 * MIN)
  check('16b-4：running 行 endedAt=null', parsed1.get('b').endedAt, null)

  const parsed2 = T.ledgerStatusOf([lrow('x', E0, E0 + MIN, 'error')])
  check('16b-5：裸数组形状 → 1 行', parsed2.size, 1)
  check('16b-6：数组行 status=error', parsed2.get('x').status, 'error')

  const parsed3 = T.ledgerStatusOf(JSON.stringify(lview([lrow('j', E0, E0 + MIN, 'ended')])))
  check('16b-7：JSON 字符串形状 → 1 行', parsed3.size, 1)
  check('16b-8：字符串行 status=ended', parsed3.get('j').status, 'ended')

  // ── ledgerStatusOf：脏值 / 缺失 → 空 Map，绝不抛错 ──
  for (const [label, dirty] of [
    ['null', null], ['undefined', undefined], ['数字', 42], ['普通对象', { foo: 1 }],
    ['空串', ''], ['坏 JSON', '{oops'], ['JSON 数组字符串', '[1,2]'],
  ]) {
    let size = -1
    let threw = false
    try { size = T.ledgerStatusOf(dirty).size } catch { threw = true }
    check('16b-9：脏值 ' + label + ' → 空 Map 不抛错', [threw, size], [false, 0])
  }
  const emptyAgents = T.ledgerStatusOf({ epoch: null, agents: [] })
  check('16b-10：agents 空数组 → 空 Map', emptyAgents.size, 0)

  // ── ledgerStatusOf：同一 agent 多 run 取最新；脏行丢弃 ──
  const multiRun = T.ledgerStatusOf([
    lrow('m', E0, E0 + MIN, 'completed'),
    lrow('m', E0 + 10 * MIN, null, 'running'),
    { id: 'bad', status: 'ended' }, // 无 createdAt → 脏行丢弃
    { id: 'nocreated', endedAt: E0, status: 'ended' },
    { id: '', createdAt: E0, endedAt: E0, status: 'ended' },
    lrow('baded', E0 + 2 * MIN, '昨天', 'ended'),
    lrow('bads', E0 + 3 * MIN, E0 + 4 * MIN, 42),
  ])
  check('16b-11：同 id 多 run 取最新（running 覆盖 completed）',
    [multiRun.get('m').status, multiRun.get('m').endedAt], ['running', null])
  check('16b-12：脏行（无 createdAt / 空 id）丢弃',
    [multiRun.has('bad'), multiRun.has('nocreated'), multiRun.has('')], [false, false, false])
  check('16b-13：endedAt 脏值 → null；status 脏值 → undefined',
    [multiRun.get('baded').endedAt, multiRun.get('bads').status], [null, undefined])

  // ── taskHealthOf：守卫（非 in_progress / 无 owner / 脏 task）──
  const facts = new Map([['ag-open', { open: true, endedAt: null }], ['ag-done', { open: false, endedAt: E0 }]])
  const status = new Map([['ag-done', { status: 'completed', endedAt: E0 }], ['ag-err', { status: 'error', endedAt: E0 }], ['ag-end', { status: 'ended', endedAt: E0 }], ['ag-noend', { status: 'completed', endedAt: null }], ['ag-running', { status: 'running', endedAt: null }]])
  const taskOf = (ownerId, overrides = {}) => ({ id: 't1', subject: '任务', status: 'in_progress', ownerId, ownerName: '甲', ...overrides })

  check('16b-14：in_progress + fact.open=true → undefined', T.taskHealthOf(taskOf('ag-open'), facts, status), undefined)
  check('16b-15：in_progress + fact.open=false → 已结束（ledgerStatus 无行 → agent-ended）',
    T.taskHealthOf(taskOf('ag-done'), facts, new Map()), 'agent-ended')
  check('16b-16：agent-error 三态', T.taskHealthOf(taskOf('ag-err'), facts, status), 'agent-error')
  check('16b-17：agent-completed 三态', T.taskHealthOf(taskOf('ag-done'), facts, status), 'agent-completed')
  check('16b-18：agent-ended 三态', T.taskHealthOf(taskOf('ag-end'), facts, status), 'agent-ended')
  check('16b-19：status 已结束但 endedAt=null → undefined（不宣称）', T.taskHealthOf(taskOf('ag-noend'), facts, status), undefined)
  check('16b-20：status=running（非三态）→ undefined', T.taskHealthOf(taskOf('ag-running'), facts, status), undefined)
  check('16b-21：completed 任务 → undefined', T.taskHealthOf(taskOf('ag-done', { status: 'completed' }), facts, status), undefined)
  check('16b-22：pending 任务 → undefined', T.taskHealthOf(taskOf('ag-done', { status: 'pending' }), facts, status), undefined)
  check('16b-23：无 owner（空串）→ undefined', T.taskHealthOf(taskOf(''), facts, status), undefined)
  check('16b-24：ownerId 只有空白 → undefined', T.taskHealthOf(taskOf('   '), facts, status), undefined)
  check('16b-25：无事实源（双 undefined）→ undefined', T.taskHealthOf(taskOf('ag-done'), undefined, undefined), undefined)
  check('16b-26：无事实源但有台账行 → 仍判已结束', T.taskHealthOf(taskOf('ag-done'), undefined, status), 'agent-completed')
  check('16b-27：脏 task（null / 数组 / 字符串）→ undefined',
    [T.taskHealthOf(null, facts, status), T.taskHealthOf(['x'], facts, status), T.taskHealthOf('t', facts, status)],
    [undefined, undefined, undefined])
  check('16b-28：脏事实源（非 Map / 缺 get）→ 不抛错',
    T.taskHealthOf(taskOf('ag-done'), 'junk', 'junk'), undefined)

  // ── 行级标注（端到端渲染）：data-task-health + ⚠ span + data-status 不变 ──
  // 场景：批次 agent「dead-err」（已结束·error）名下挂一条 in_progress 死任务；
  // 另一条 in_progress 任务的 owner（live-open）仍在跑（不标注）。
  const cat = [
    { id: 'dead-err', createdAt: E0, mode: 'continuable', name: '报错者' },
    { id: 'live-open', createdAt: E0 + MIN, mode: 'continuable', name: '在跑者' },
  ]
  const team = {
    enabled: true,
    tasks: [
      { id: 'task-1', subject: '死任务', status: 'in_progress', ownerId: 'dead-err', ownerName: '报错者' },
      { id: 'task-2', subject: '活任务', status: 'in_progress', ownerId: 'live-open', ownerName: '在跑者' },
    ],
  }
  // dead-err：台账 error + 已收工；live-open：台账 running 未收工。
  const ledgerSnapshot = lview([
    lrow('dead-err', E0, E0 + 5 * MIN, 'error'),
    lrow('live-open', E0 + MIN, null, 'running'),
  ])
  const clearMem = () => { T.clearLastRound() }
  const rowsOf2 = (tree) => sharedRowsOf(tree).filter((r) => r.props && r.props['data-group'] === 'batch')
  clearMem()
  const treeErr = renderFull({
    todos: null, team, catalog: cat, ledger: ledgerSnapshot,
    expanded: true, sessionId: 'x16-error', now: E0 + 30 * MIN,
  })
  const errRows = rowsOf2(treeErr)
  check('16b-29：两行都渲染（批次名下）', errRows.length, 2)
  const deadRow = errRows.find((r) => r.props['data-task-id'] === 'task-1')
  const liveRow = errRows.find((r) => r.props['data-task-id'] === 'task-2')
  check('16b-30：死任务行 data-status 不变（仍 in_progress）', deadRow.props['data-status'], 'in_progress')
  check('16b-31：死任务行 data-group 不变', deadRow.props['data-group'], 'batch')
  check('16b-32：死任务行 data-task-health=agent-error', deadRow.props['data-task-health'], 'agent-error')
  check('16b-33：死任务行尾 ⚠ 文案（报错）',
    collectText(deadRow.children[deadRow.children.length - 1]), ['⚠ 子代理报错，任务未收工'])
  check('16b-34：健康 span 带 .tp-task-health class',
    deadRow.children[deadRow.children.length - 1].props.className, 'tp-task-health')
  check('16b-35：在跑 owner 的任务不标注', liveRow.props['data-task-health'], undefined)
  check('16b-36：在跑任务无 ⚠ span', liveRow.children.length, 4)

  // completed 台账 → agent-completed 文案；ended 台账 → agent-ended 文案。
  const mkTree = (rowStatus, sessionId) => {
    clearMem()
    return renderFull({
      todos: null, team, catalog: cat,
      ledger: lview([lrow('dead-err', E0, E0 + 5 * MIN, rowStatus), lrow('live-open', E0 + MIN, null, 'running')]),
      expanded: true, sessionId, now: E0 + 30 * MIN,
    })
  }
  const rowTextOf = (tree) => {
    const row = rowsOf2(tree).find((r) => r.props['data-task-id'] === 'task-1')
    return [row.props['data-task-health'], collectText(row.children[row.children.length - 1]).join('')]
  }
  check('16b-37：completed 台账 → data-task-health=agent-completed + 完成文案',
    rowTextOf(mkTree('completed', 'x16-completed')), ['agent-completed', '⚠ 子代理已完成，任务未收工'])
  check('16b-38：ended 台账 → data-task-health=agent-ended + 结束文案',
    rowTextOf(mkTree('ended', 'x16-ended')), ['agent-ended', '⚠ 子代理已结束，任务未收工'])
  // settleFacts 通道（摘要投影）单独命中：无台账快照也能判已结束。
  // 摘要挂在本会话（父会话）自己的 summary 上（selfSummary 通道，BIP-3 ②）。
  clearMem()
  const treeFacts = renderFull({
    todos: null, team, catalog: cat,
    useSessions: (selector) => selector({ byId: {
      'x16-facts': { projectionValues: { subagentSettleFacts: { v: 2, runs: [['dead-err', E0, E0 + 5 * MIN], ['live-open', E0 + MIN, null]] } } },
    } }),
    expanded: true, sessionId: 'x16-facts', now: E0 + 30 * MIN,
  })
  const factsRow = rowsOf2(treeFacts).find((r) => r.props['data-task-id'] === 'task-1')
  check('16b-39：settleFacts 摘要通道（open=false）→ agent-ended', factsRow.props['data-task-health'], 'agent-ended')

  // 守卫回退：无任何事实源 → 无标注、行属性与旧渲染逐字一致（data-task-health 不设）。
  clearMem()
  const treePlain = renderFull({ todos: null, team, catalog: cat, expanded: true, sessionId: 'x16-plain', now: E0 + 30 * MIN })
  const plainRow = rowsOf2(treePlain).find((r) => r.props['data-task-id'] === 'task-1')
  check('16b-40：无事实源 → 不设 data-task-health', 'data-task-health' in plainRow.props, false)
  check('16b-41：无事实源 → 无 ⚠ span（children=4，与旧渲染同构）', plainRow.children.length, 4)
  check('16b-42：无事实源 → data-status / data-group 保持',
    [plainRow.props['data-status'], plainRow.props['data-group']], ['in_progress', 'batch'])

  // CSS 护栏：小号 / 警示色 / 不换行。
  ok('16b-43：CSS 含 .tp-task-health（小号 10px）', /\.tp-task-health\{[^}]*font-size:10px/.test(source))
  ok('16b-44：CSS 不换行（white-space:nowrap）', /\.tp-task-health\{[^}]*white-space:nowrap/.test(source))
  ok('16b-45：CSS 警示色（warning token 兜底橙）', /\.tp-task-health\{[^}]*--dsw-alias-state-warning-primary/.test(source))

  // __test 导出护栏。
  ok('16b-46：__test 导出 ledgerStatusOf', typeof T.ledgerStatusOf === 'function')
  ok('16b-47：__test 导出 taskHealthOf', typeof T.taskHealthOf === 'function')
  clearMem()
}

console.log('\n[17] X15：轮次累积（原 X14「在跑段 ∪ 最新段」的行为变更）')
//
// 用户报告（2026-11-24 原话）：「本次的子agent任务并发都没结束，完成的直接
// 挂载完成就行了，为什么要从进度会话中删掉呢？我们并没有指派新的agent啊，
// 主模型都没进行新的任务agent派遣为什么要关闭显示呢？」
//
// 根因：BATCH_GAP_MS=120000 按 createdAt 聚类，主 agent 分拨派发
// （每拨间隔 > 2 分钟）→ 目录被切成多段；旧 latestBatchOf 只取最后一段，
// 早拨（含已完成）被最新段顶出显示。用户视角这是同一轮并发。
//
// X14 修法：batchesOf 返回**所有段**；displayBatchesOf 取「在跑段 ∪ 最新段」。
//
// ⚠ X15（2026-11-24 20:33 用户实测反馈）：X14 仍会把「全员已结束的非最新段」
// 整段抹掉——本会话 15 个工位 agent 全部结束后只剩最后 1 个（v6-docs-verify）、
// 15 条共享任务只剩 task-15。用户原话：「记录当前派发的，直到用户提出新的并发
// 或者主模型派出了新的一轮的时候。就清空替换了。」
// 故 displayBatchesOf 改为「轮次累积」：用结束时刻链条重建轮起点，从轮起点到
// catalog 末尾的**全部** agent（跨 120s 批次、不管是否已完成）都显示，只有新
// 一轮首个 agent 出现才整轮清空替换。本节以下断言：
//   · 17-7~17-12、17-20~17-23、17-24~17-27 等在两拨/单拨场景下与旧语义结果一致（保留）；
//   · 17-13~17-15、17-17~17-18 原断言「早拨全完成→塌缩到最新段」**行为已变**，
//     按用户反馈改为「整轮全部显示」（见各条注释「X15 行为变更」）。
{
  const { batchesOf, displayBatchesOf, latestBatchOf, batchAgentsOf } = mod.__test
  const useSessionsOf = (byId) => (selector) => selector({ byId })
  const summaryTiming = (timing) => ({ projectionValues: { subagentTiming: timing } })
  const runningTiming = () => summaryTiming({ settledMs: 5, active: { since: T0, through: T0 + 1000 } })
  const doneTiming = () => summaryTiming({ settledMs: 5, lastTurnCompleted: true })

  // 两拨构造：拨1（t=0 / t=10s）与拨2（t=200s / t=210s），拨间隔 200s > 120s → 两段。
  const TWO_WAVES = [
    catalogAgentOf('wave1-a', 0, { name: '拨一甲' }),
    catalogAgentOf('wave1-b', 10000, { name: '拨一乙' }),
    catalogAgentOf('wave2-c', 200000, { name: '拨二甲' }),
    catalogAgentOf('wave2-d', 210000, { name: '拨二乙' }),
  ]

  // ── 测试点 5：batchesOf 返回 2 段且段序正确 ──
  const batches = batchesOf(TWO_WAVES)
  check('17-1：batchesOf 返回 2 段', batches.length, 2)
  check('17-2：段序按段首 createdAt 升序（拨1 在前、拨2 在后）',
    batches.map((batch) => batch.map((entry) => entry.id)),
    [['wave1-a', 'wave1-b'], ['wave2-c', 'wave2-d']])
  check('17-3：段内条目按 createdAt 升序且字段保留（name/mode/createdAt）',
    [batches[0][0].name, batches[0][0].mode, batches[0][0].createdAt], ['拨一甲', 'continuable', 0])
  check('17-4：batchesOf 脏值 → 空数组（null / undefined / 字符串 / 空数组）',
    [batchesOf(null), batchesOf(undefined), batchesOf('bad'), batchesOf([])],
    [[], [], [], []])

  // ── 测试点 6：latestBatchOf 薄封装仍返回最后一段（既有调用不破）──
  check('17-5：latestBatchOf(TWO_WAVES) = batchesOf 最后一段（薄封装）',
    latestBatchOf(TWO_WAVES), batches[batches.length - 1])
  check('17-6：latestBatchOf 单段场景与旧版一致（[11a] 语义不破）',
    latestBatchOf([TWO_WAVES[0], TWO_WAVES[1]]).map((entry) => entry.id), ['wave1-a', 'wave1-b'])

  // ── 测试点 1：拨1 在跑 + 拨2 在跑 → 两拨合并显示 4 个 ──
  {
    clearLastRound()
    const tree = renderFull({
      todos: null,
      team: { enabled: true, tasks: [] },
      catalog: TWO_WAVES,
      sessionId: 'x14-both-running',
      expanded: true,
      useSessions: useSessionsOf({
        'wave1-a': runningTiming(), 'wave1-b': runningTiming(),
        'wave2-c': runningTiming(), 'wave2-d': runningTiming(),
      }),
    })
    const rows = agentRowsOf(tree)
    check('17-7：两拨都在跑 → 4 个 agent 合并显示（不再只取最后一段）', rows.length, 4)
    check('17-8：顺序：段序在前、段内 createdAt 升序',
      rows.map((row) => row.props['data-agent-id']), ['wave1-a', 'wave1-b', 'wave2-c', 'wave2-d'])
    check('17-9：有任一在跑 → 标题「当前派遣」', sectionTitleOf(tree, 'agents'), '当前派遣')
    clearLastRound()
  }

  // ── 用户主诉场景（多拨版）：拨1 甲在跑 + 乙完成 + 拨2 在跑 → 乙挂原位 ✓ ──
  {
    clearLastRound()
    const tree = renderFull({
      todos: null,
      team: { enabled: true, tasks: [] },
      catalog: TWO_WAVES,
      sessionId: 'x14-hang-in-place',
      expanded: true,
      useSessions: useSessionsOf({
        'wave1-a': runningTiming(), 'wave1-b': doneTiming(),
        'wave2-c': runningTiming(), 'wave2-d': runningTiming(),
      }),
    })
    const rows = agentRowsOf(tree)
    // 【变更 2026-11-28 按派发批次显示】（任务 F：mode='latestDispatch'）：展示范围收敛为
    // 「最近派发批 + 更早批次中仍真在跑的 agent」——拨1 已完成的乙不再随轮次累积显示，
    // 被批次语义明确顶出（旧的「挂原位」行为由直调 latestDispatchView 的 [20] 断言接管）。
    // 本条断言随之改为：拨1 在跑者保留 ▸、完成者退出，共 3 行（甲 + 拨2 两个）。
    check('17-10【变更 2026-11-28 按派发批次显示】：拨1 一跑一完 → 完成者退出、在跑者保留（3 行 = 甲 + 拨2）', rows.length, 3)
    check('17-11【变更 2026-11-28 按派发批次显示】：拨1 完成者不再显示（乙已退出展示集）',
      [rows.map((r) => r.props['data-agent-id']).includes('wave1-b'),
        rows.map((r) => r.props['data-agent-id'])], [false, ['wave1-a', 'wave2-c', 'wave2-d']])
    check('17-12：拨1 在跑者仍 ▸（正在运行）',
      [agentRowIcon(rows[0]), collectText(rows[0]).join('|').includes('（正在运行）')], ['▸', true])
    clearLastRound()
  }

  // ── 测试点 2（X15 行为变更）：拨1 全完成 + 拨2 在跑 → 整轮 4 个全部显示 ──
  // 【原断言 vs 新断言】原 17-13/14/15 断言「只显示拨2 的 2 个、拨1 文本不出现」
  // 依赖 X14「全员已结束的非最新段整段抹掉」语义。依据用户 2026-11-24 20:33 反馈
  // 「记录当前派发的，直到……新的一轮才清空替换」，同一轮内已完成的早拨必须保留，
  // 故改为「整轮 4 个全部显示、拨1 文本必须出现」。这是本轮唯一的行为方向变更。
  {
    clearLastRound()
    const tree = renderFull({
      todos: null,
      team: { enabled: true, tasks: [] },
      catalog: TWO_WAVES,
      sessionId: 'x14-wave1-done',
      expanded: true,
      useSessions: useSessionsOf({
        'wave1-a': doneTiming(), 'wave1-b': doneTiming(),
        'wave2-c': runningTiming(), 'wave2-d': runningTiming(),
      }),
    })
    const rows = agentRowsOf(tree)
    // 【变更 2026-11-28 按派发批次显示】（任务 F）：「轮次累积」被「最近派发批 + 在跑」取代 ——
    // 拨1 全完成 → 整批退出展示集，只剩拨2 在跑的两个；旧累积断言（17-13/14/15）的
    // 防护意图（完成的早拨不因渲染时机丢失）由 [20] 的 latestDispatchView 直调断言接管。
    check('17-13【变更 2026-11-28 按派发批次显示】：拨1 全完成 + 拨2 在跑 → 只显示拨2（2 个）',
      rows.length, 2)
    check('17-14【变更 2026-11-28 按派发批次显示】：已完成的拨1 两个全部清出（新批出现后旧完成批清空）',
      rows.map((row) => row.props['data-agent-id']), ['wave2-c', 'wave2-d'])
    check('17-15【变更 2026-11-28 按派发批次显示】：拨1 完成文本不再出现（批次清空语义）',
      collectText(tree).join('|').includes('拨一'), false)
    check('17-16：拨2 在跑 → 标题仍「当前派遣」', sectionTitleOf(tree, 'agents'), '当前派遣')
    clearLastRound()
  }

  // ── 测试点 3（X15 行为变更）：两拨都全完成 → 整轮 4 个全部显示，标题「最近派遣（已结束）」──
  // 【原断言 vs 新断言】原 17-17/18 断言「只显示最新段 2 个」正是用户实测塌缩
  // 现象的根因断言，依据 2026-11-24 20:33 反馈改为「整轮 4 个全部显示、全 ✓」。
  // 标题语义不变（全结束 → 最近派遣（已结束）），但列表不再缩水。
  {
    clearLastRound()
    const tree = renderFull({
      todos: null,
      team: { enabled: true, tasks: [] },
      catalog: TWO_WAVES,
      sessionId: 'x14-all-done',
      expanded: true,
      useSessions: useSessionsOf({
        'wave1-a': doneTiming(), 'wave1-b': doneTiming(),
        'wave2-c': doneTiming(), 'wave2-d': doneTiming(),
      }),
    })
    const rows = agentRowsOf(tree)
    // 【变更 2026-11-28 按派发批次显示】（任务 F）：两拨全完成 → 只剩最近派发批（拨2）2 个，
    // 全部 ✓（批内跑成的语义不变）。
    check('17-17【变更 2026-11-28 按派发批次显示】：两拨全完成 → 只显示最近派发批（2 个）',
      rows.length, 2)
    check('17-18【变更 2026-11-28 按派发批次显示】：最近批成员全跑成 → 全部 ✓',
      rows.map((row) => agentRowIcon(row)), ['✓', '✓'])
    check('17-19：全结束 → 标题「最近派遣（已结束）」',
      sectionTitleOf(tree, 'agents'), '最近派遣（已结束）')
    clearLastRound()
  }

  // ── 测试点 4：单段回归（用户主诉的单拨版）：2 完成 + 1 在跑 → 全显示 ──
  {
    clearLastRound()
    const catalog = [
      catalogAgentOf('solo-a', T0, { name: '单拨甲' }),
      catalogAgentOf('solo-b', T0 + 1000, { name: '单拨乙' }),
      catalogAgentOf('solo-c', T0 + 2000, { name: '单拨丙' }),
    ]
    const tree = renderFull({
      todos: null,
      team: { enabled: true, tasks: [] },
      catalog,
      sessionId: 'x14-single-wave',
      expanded: true,
      useSessions: useSessionsOf({
        'solo-a': doneTiming(), 'solo-b': doneTiming(), 'solo-c': runningTiming(),
      }),
    })
    const rows = agentRowsOf(tree)
    check('17-20：单拨 2 完成 1 在跑 → 3 个全显示（完成的留原位）', rows.length, 3)
    check('17-21：完成成员 ✓ 留原位', [agentRowIcon(rows[0]), agentRowIcon(rows[1])], ['✓', '✓'])
    check('17-22：在跑成员 ▸（正在运行）', agentRowIcon(rows[2]), '▸')
    check('17-23：单拨有在跑 → 标题「当前派遣」', sectionTitleOf(tree, 'agents'), '当前派遣')
    clearLastRound()
  }

  // ── 测试点 7：external 排除不回归（并集之后仍按展示层过滤）──
  {
    clearLastRound()
    const catalog = [
      catalogAgentOf('w1-ext', 5000, { mode: 'external', name: '拨一外部' }),
      catalogAgentOf('w1-local', 8000, { name: '拨一本地' }),
      catalogAgentOf('w2-local', 200000, { name: '拨二本地' }),
    ]
    // ⚠ 直接调用 displayBatchesOf 时传 **byId 表**（isRunning 的入参）；
    // useSessionsOf(...) 返回的是钩子函数，那是 renderFull / ProgressPanel 的入参。
    const byId = { 'w1-local': runningTiming(), 'w2-local': runningTiming() }
    const summaries = useSessionsOf(byId)
    const union = displayBatchesOf(batchesOf(catalog), byId)
    check('17-24：并集含两拨 + 段内 external（聚类层不过滤）',
      union.map((entry) => entry.id), ['w1-ext', 'w1-local', 'w2-local'])
    check('17-25：展示层排除 external（batchAgentsOf 不回归）',
      batchAgentsOf(union).map((agent) => agent.id), ['w1-local', 'w2-local'])
    const tree = renderFull({
      todos: null,
      team: { enabled: true, tasks: [] },
      catalog,
      sessionId: 'x14-external',
      expanded: true,
      useSessions: summaries,
    })
    const text = collectText(tree).join('|')
    check('17-26：渲染不出现 external 行', text.includes('拨一外部'), false)
    check('17-27：两拨本地都渲染（2 行）',
      [agentRowsOf(tree).length, text.includes('拨一本地') && text.includes('拨二本地')], [2, true])
    clearLastRound()
  }

  // ── 测试点 8：无 catalog / 脏值 → 兜底路径不变；旧宿主降级 ──
  check('17-28：displayBatchesOf 脏值（null / 字符串）→ 空数组',
    [displayBatchesOf(null, undefined), displayBatchesOf('bad', undefined)], [[], []])
  check('17-29：displayBatchesOf(batchesOf(脏 catalog)) → 空 → 走旧兜底',
    displayBatchesOf(batchesOf('bad'), undefined), [])
  {
    clearLastRound()
    const tree = renderFull({
      todos: null,
      team: { enabled: true, tasks: [] },
      catalog: 'bad',
      sessionId: 'x14-dirty-catalog',
      expanded: true,
      useSessions: useSessionsOf({ 'anyone': runningTiming() }),
    })
    check('17-30：catalog 脏值 → agents 节空状态（兜底路径不变，不崩）',
      emptyRowOf(tree, 'agents')?.props?.['data-empty'], 'true')
    clearLastRound()
  }
  check('17-31：旧宿主无 timing → 只显示最新段（isRunning 恒 false，降级为旧行为）',
    displayBatchesOf(batches, undefined).map((entry) => entry.id), ['wave2-c', 'wave2-d'])

  // 跨段重复 id 防御：batchesOf 不会产出（byId 已去重），手构批次验证去重不崩。
  {
    const overlap = [
      [{ id: 'dup', name: '段一副本', mode: 'continuable', createdAt: 1 }],
      [{ id: 'dup', name: '段二副本', mode: 'continuable', createdAt: 200000 }],
    ]
    check('17-32：跨段重复 id 去重（保留段序在前的副本）',
      displayBatchesOf(overlap, { dup: runningTiming() }).map((entry) => entry.name),
      ['段一副本'])
  }
}

console.log('\n[18] P2-2/P3-1/P3-2/P3-3：诚实状态 / 上一轮折算 / 子会话拦截 / 展开态上轮角标')
{
  const { resolveLastRoundTasks } = mod.__test
  const useSessionsOf = (byId) => (selector) => selector({ byId })
  const summaryTiming = (timing) => ({ projectionValues: { subagentTiming: timing } })
  const runningTiming = () => summaryTiming({ settledMs: 5, active: { since: T0, through: T0 + 1000 } })

  // ── P2-2：当前轮批次部分活跃时，completed / pending 任务不得被画成 in_progress ──
  {
    clearLastRound()
    const catalog = [
      catalogAgentOf('p2a', T0, { name: '已完成代理' }),
      catalogAgentOf('p2b', T0 + 1000, { name: '在跑代理' }),
    ]
    const tree = renderFull({
      todos: null,
      team: {
        enabled: true,
        tasks: [
          batchTaskOf('task-p2a', 'p2a', { status: 'completed', subject: '已完成任务' }),
          batchTaskOf('task-p2b', 'p2b', { status: 'in_progress', subject: '在跑任务' }),
        ],
      },
      catalog,
      sessionId: 'p22-mixed',
      expanded: true,
      useSessions: useSessionsOf({ p2b: runningTiming() }),
    })
    const rows = sharedRowsOf(tree)
    check('18-1：当前轮 completed 任务 data-status=completed', rows[0].props['data-status'], 'completed')
    check('18-2：当前轮 in_progress 任务 data-status=in_progress', rows[1].props['data-status'], 'in_progress')
    ok('18-3：completed 行不再套 tp-in_progress 扫光', rows[0].props.className.includes('tp-in_progress') === false)
    ok('18-4：completed 行 class 含 tp-completed', rows[0].props.className.includes('tp-completed'))
    ok('18-5：in_progress 行保留 tp-in_progress 动画', rows[1].props.className.includes('tp-in_progress'))

    const tree2 = renderFull({
      todos: null,
      team: {
        enabled: true,
        tasks: [
          batchTaskOf('task-p2c', 'p2a', { status: 'pending', subject: '排队任务' }),
          batchTaskOf('task-p2d', 'p2b', { status: 'in_progress', subject: '在跑任务2' }),
        ],
      },
      catalog,
      sessionId: 'p22-pending',
      expanded: true,
      useSessions: useSessionsOf({ p2b: runningTiming() }),
    })
    check('18-6：当前轮 pending 任务 data-status=pending', sharedRowsOf(tree2)[0].props['data-status'], 'pending')
    ok('18-7：pending 行不套 tp-in_progress', sharedRowsOf(tree2)[0].props.className.includes('tp-in_progress') === false)
    clearLastRound()
  }

  // ── P3-1：resolveLastRoundTasks —— live 仍 in_progress 保留，不折算成 completed ──
  {
    const known = Object.assign(taskOf('x'), { status: 'in_progress' })
    const liveEnabled = { enabled: true, tasks: [{ id: 'x', status: 'in_progress', subject: '还在跑' }] }
    const r1 = resolveLastRoundTasks([known], liveEnabled)
    check('18-8：live enabled 且 in_progress → 保留 in_progress（不折算 ✓）', r1[0].status, 'in_progress')
    const liveDisabled = { enabled: false, tasks: [{ id: 'x', status: 'in_progress', subject: '还在跑' }] }
    const r2 = resolveLastRoundTasks([known], liveDisabled)
    check('18-9：team 关闭（enabled=false）→ 按 remembered 折算 completed（A 方案）', r2[0].status, 'completed')
    const r3 = resolveLastRoundTasks([known], null)
    check('18-10：team 缺失 → 按 remembered 折算 completed（10m-2 语义保持）', r3[0].status, 'completed')
  }

  // ── P3-2：子会话（origin === 'subagent'）不渲染面板 ──
  {
    clearLastRound()
    const childTree = renderFull({
      todos: null,
      team: { enabled: true, tasks: [] },
      catalog: [],
      sessionId: 'child-session-1',
      expanded: true,
      useSessions: useSessionsOf({ 'child-session-1': { origin: 'subagent' } }),
    })
    check('18-11：子会话 → ProgressPanel 返回 null', childTree, null)
    const rootTree = renderFull({
      todos: null,
      team: { enabled: true, tasks: [] },
      catalog: [],
      sessionId: 'root-session-1',
      expanded: true,
      useSessions: useSessionsOf({ 'root-session-1': { origin: 'root' } }),
    })
    ok('18-12：非子会话照常渲染', rootTree !== null)
    clearLastRound()
  }

  // ── P3-3：展开态上轮计划补「上轮」角标（与收起态对称）──
  {
    clearStickyTodos()
    const scope = 'p33-stale'
    const planSection = (tree) => (menuOf(tree)?.children ?? []).find((c) => c?.props?.['data-section'] === 'plan') ?? null
    const freshTree = renderFull({
      todos: [{ content: '本轮任务', status: 'in_progress' }],
      team: { enabled: true, tasks: [] },
      catalog: [],
      sessionId: scope,
      expanded: true,
    })
    const freshPlan = planSection(freshTree)
    ok('18-13：本轮（stale=false）计划节无「上轮」角标',
      freshPlan !== null && !JSON.stringify(freshPlan).includes('data-plan-stale'))
    const staleTree = renderFull({
      todos: null,
      team: { enabled: true, tasks: [] },
      catalog: [],
      sessionId: scope,
      expanded: true,
    })
    const stalePlan = planSection(staleTree)
    ok('18-14：上轮（stale=true）计划节出现 data-plan-stale 角标',
      stalePlan !== null && JSON.stringify(stalePlan).includes('data-plan-stale'))
    ok('18-15：上轮角标文本为「上轮」',
      stalePlan !== null && collectText(stalePlan).join('|').includes('上轮'))
    clearStickyTodos()
  }
}

console.log('\n[19] X15：轮次累积（15 工位真实时序夹具 · 8 个行为场景）')
//
// 夹具来自本会话真实时序（主代理探针 30-审计修复-20261124/.panel-repro/probe2.mjs）：
// 15 个工位 agent 的 createdAt 从 16:38 到 18:00，被 120s BATCH_GAP 切成 6 段；
// 15 条共享任务 task-1..15 全 completed。旧「在跑段 ∪ 最新段」在全部结束后只剩
// 最后 1 个（v6-docs-verify）/ task-15 —— 用户实测「那么多 agent 和共享任务全清空了」。
// 本节用固定 __now（2026-11-24 20:33 = 反馈时刻）+ 与真实故事一致的 settledMs，
// 钉死 X15「轮次累积」的 8 个行为场景（approxEndedAt = now - settledMs）。
{
  const { displayBatchesOf, batchesOf, roundStartIndexOf, tasksOfBatch, batchAgentsOf } = mod.__test
  const CHAIN_GAP_MS = mod.__test.CHAIN_GAP_MS
  const MIN = 60000
  const BASE = Date.parse('2026-11-24T16:38:00+08:00')
  // 真实时序：id + createdAt 偏移（分钟，16:38 起）
  const SEQ = [
    ['m1a-host', 0], ['m1b-client', 0], ['m2a-decision', 0], ['m2b-gates', 0], ['m3-core', 0], ['m4-panel', 0],
    ['v4-panel-verify', 33], ['v3-core-verify', 34], ['m5-tests', 36], ['v2-decision-verify', 38],
    ['v1-plugin-verify', 42], ['v5-tests-verify', 44], ['m2-rework', 47], ['m6-docs', 63],
    ['v6-docs-verify', 82],
  ]
  // 每段全体近似结束时刻（分钟）：段1(0-5)→35，段2(6-9)→44，段3(10-11)→49，
  // 段4(12)→65，段5(13)→84，段6(14)→87。链条据此可重建为同一轮。
  const END = [35, 35, 35, 35, 35, 35, 44, 44, 44, 44, 49, 49, 65, 84, 87]
  const NOW_OFFSET = 235 // 20:33 - 16:38 = 3 小时 55 分
  const NOW = BASE + NOW_OFFSET * MIN
  const catalog = SEQ.map(([id, mins]) => ({
    id, createdAt: BASE + mins * MIN, mode: 'continuable', name: '工位 ' + id,
  }))
  const ids = SEQ.map(([id]) => id)
  // 15 条共享任务，按顺序 task-1..task-15，ownerId=对应 agent，全 completed。
  const team = {
    enabled: true,
    tasks: SEQ.map(([id], index) => ({
      id: 'task-' + (index + 1), subject: '任务 ' + (index + 1), status: 'completed', ownerId: id, ownerName: '执行者 ' + id,
    })),
  }
  const summaryTiming = (timing) => ({ projectionValues: { subagentTiming: timing } })
  // 已结束 agent：settledMs = (NOW_OFFSET - END[i]) * MIN → approxEndedAt = BASE + END[i]*MIN。
  const doneSummaries = (runningSet = new Set()) => {
    const byId = {}
    SEQ.forEach(([id], index) => {
      if (runningSet.has(id)) {
        byId[id] = summaryTiming({ settledMs: 0, active: { since: BASE + 200 * MIN, through: NOW } })
      } else {
        byId[id] = summaryTiming({ settledMs: (NOW_OFFSET - END[index]) * MIN, lastTurnCompleted: true })
      }
    })
    return byId
  }
  const idsOf = (entries) => entries.map((entry) => entry.id)
  const agentIdsOf = (tree) => agentRowsOf(tree).map((row) => row.props['data-agent-id'])
  const taskIdsOf = (tree) => sharedRowsOf(tree)
    .filter((row) => row?.props?.['data-group'] === 'batch')
    .map((row) => row.props['data-task-id'])

  // ── 场景 1：全部结束（summaries 全静止）→ 显示 15 个 agent 全部 + 15 条任务 ──
  {
    clearLastRound()
    const useSessions = (selector) => selector({ byId: doneSummaries() })
    const tree = renderFull({ todos: null, team, catalog, sessionId: 'x15-all-done', expanded: true, useSessions, now: NOW })
    // 【变更 2026-11-28 按派发批次显示】（任务 F）：X15「轮次累积」被「最近派发批」取代 ——
    // 15 个工位两两间隔 >2min（33→82min），各自成批；全员结束后只剩最后一批（v6）。
    // 旧「全部 15 个保留」断言的防护意图由 displayBatchesOf 直调的 [19] 场景 5（重建一致）
    // 与 batchesOf 聚类断言（17-1..17-4）接管。
    check('19-1【变更 2026-11-28 按派发批次显示】：全部结束 → 只显示最近派发批（v6-docs-verify 1 个）', agentRowsOf(tree).length, 1)
    check('19-2【变更 2026-11-28 按派发批次显示】：最近批 = 最后一个启动批（v6-docs-verify）', agentIdsOf(tree), ['v6-docs-verify'])
    check('19-3【变更 2026-11-28 按派发批次显示】：早期工位（m1a-host）已清出、末位在（v6）',
      [agentIdsOf(tree).includes('m1a-host'), agentIdsOf(tree).includes('v6-docs-verify')], [false, true])
    check('19-4【变更 2026-11-28 按派发批次显示】：共享任务随批收敛（只剩批内 task-15）', taskIdsOf(tree), ['task-15'])
    check('19-5【变更 2026-11-28 按派发批次显示】：task-1 已清出、task-15 在',
      [taskIdsOf(tree).includes('task-1'), taskIdsOf(tree).includes('task-15')], [false, true])
    check('19-6：全部结束 → 标题「最近派遣（已结束）」（列表不缩水）',
      sectionTitleOf(tree, 'agents'), '最近派遣（已结束）')
    check('19-6b：全部结束 → 共享标题「最近共享任务（已结束）」（保留全部任务）',
      sectionTitleOf(tree, 'shared-tasks'), '最近共享任务（已结束）')
    clearLastRound()
  }

  // ── 场景 2：轮内部分在跑（m2a/m2b/m3 running，v4 已结束）→ 同样全部 15 个显示 ──
  {
    clearLastRound()
    const runningSet = new Set(['m2a-decision', 'm2b-gates', 'm3-core'])
    const useSessions = (selector) => selector({ byId: doneSummaries(runningSet) })
    const tree = renderFull({ todos: null, team, catalog, sessionId: 'x15-partial-run', expanded: true, useSessions, now: NOW })
    // 【变更 2026-11-28 按派发批次显示】（任务 F）：轮内累积改为「最近批 + 更早批次在跑者」
    // —— m2a/m2b/m3 真在跑 → 保留；其余已收工的早期工位退出。3 跑 + 1 最近批 = 4 行。
    check('19-7【变更 2026-11-28 按派发批次显示】：轮内部分在跑 → 在跑者保留 + 最近批（4 行）', agentRowsOf(tree).length, 4)
    check('19-8：在跑成员 ▸（正在运行）',
      ['m2a-decision', 'm2b-gates', 'm3-core'].map((id) => {
        const row = agentRowsOf(tree).find((r) => r.props['data-agent-id'] === id)
        return agentRowIcon(row)
      }), ['▸', '▸', '▸'])
    check('19-9：在跑 + 有已完成 → 标题「当前派遣」', sectionTitleOf(tree, 'agents'), '当前派遣')
    clearLastRound()
  }

  // ── 场景 3：轮间翻转（清空替换）—— 新 agent 创建晚于全部 approxEndedAt+CHAIN_GAP ──
  {
    clearLastRound()
    const maxEnd = BASE + END[14] * MIN // 87 分钟 = 最后一个结束时刻
    const newCreatedAt = maxEnd + CHAIN_GAP_MS + 60 * MIN // 明显晚于 maxEnd + gap
    const catalog2 = [...catalog, { id: 'new-round-agent', createdAt: newCreatedAt, mode: 'continuable', name: '新一轮代理' }]
    const team2 = {
      enabled: true,
      tasks: [...team.tasks, { id: 'task-new', subject: '新任务', status: 'in_progress', ownerId: 'new-round-agent', ownerName: '新执行者' }],
    }
    const byId = doneSummaries()
    byId['new-round-agent'] = summaryTiming({ settledMs: 0, active: { since: newCreatedAt, through: NOW } })
    const useSessions = (selector) => selector({ byId })
    const tree = renderFull({ todos: null, team: team2, catalog: catalog2, sessionId: 'x15-flip', expanded: true, useSessions, now: NOW })
    check('19-10：新一轮首个 agent 出现 → 清空替换，只剩新 agent',
      agentIdsOf(tree), ['new-round-agent'])
    check('19-11：旧轮 agent 全部退出显示',
      ['m1a-host', 'v6-docs-verify'].map((id) => collectText(tree).join('|').includes(id)), [false, false])
    check('19-12：只剩新任务 task-new', taskIdsOf(tree), ['task-new'])
    clearLastRound()
  }

  // ── 场景 4：链条延续边界 —— 新 agent 恰在 max(approxEndedAt)+CHAIN_GAP 内 → 不翻转 ──
  {
    clearLastRound()
    const maxEnd = BASE + END[14] * MIN
    const atBoundary = maxEnd + CHAIN_GAP_MS // 恰好 = maxEnd + CHAIN_GAP
    const byId = doneSummaries()
    byId['edge-agent'] = summaryTiming({ settledMs: 0, lastTurnCompleted: true })
    const catalogB = [...catalog, { id: 'edge-agent', createdAt: atBoundary, mode: 'continuable', name: '边界代理' }]
    const display = displayBatchesOf(batchesOf(catalogB), byId, NOW)
    check('19-13：新 agent 恰在 maxEnd+CHAIN_GAP → 不翻转（含旧 15 + 新 1 = 16）',
      idsOf(display).length, 16)
    check('19-14：边界时旧轮全部保留', idsOf(display).slice(0, 15), ids)
    // 边界 +1ms → 断裂 → 翻转，只剩新 agent（钉死边界）
    const catalogB1 = [...catalog, { id: 'edge-agent', createdAt: atBoundary + 1, mode: 'continuable', name: '边界代理' }]
    const display1 = displayBatchesOf(batchesOf(catalogB1), byId, NOW)
    check('19-15：恰好 +1ms → 链条断裂翻转，只剩新 agent（边界钉死）',
      idsOf(display1), ['edge-agent'])
    clearLastRound()
  }

  // ── 场景 5：刷新重建 —— 不依赖客户端内存，两次独立调用结果一致 ──
  {
    clearLastRound()
    const byId = doneSummaries()
    const batches = batchesOf(catalog)
    const first = displayBatchesOf(batches, byId, NOW)
    clearLastRound() // 清掉任何客户端记忆，模拟刷新（新进程）
    const second = displayBatchesOf(batches, byId, NOW)
    check('19-16：刷新重建（两次独立调用结果一致）', idsOf(second), idsOf(first))
    check('19-17：重建结果 = 全部 15 个（不依赖内存）', idsOf(first).length, 15)
    const entries = batches.flat()
    check('19-18：roundStartIndexOf 链条延续 → start=0',
      roundStartIndexOf(entries, byId, NOW).start, 0)
    clearLastRound()
  }

  // ── 场景 6：旧宿主降级 —— summaries 读不到 → 退回「在跑 ∪ 最新段」旧行为 ──
  {
    const degraded = displayBatchesOf(batchesOf(catalog), undefined, NOW)
    check('19-19：旧宿主（summaries 读不到）→ 降级为最新段（仅 v6-docs-verify）',
      idsOf(degraded), ['v6-docs-verify'])
    const degradedNull = displayBatchesOf(batchesOf(catalog), null, NOW)
    check('19-20：summaries=null 同样降级（不抛错）', idsOf(degradedNull), ['v6-docs-verify'])
    const degradedEmpty = displayBatchesOf(batchesOf(catalog), {}, NOW)
    check('19-21：summaries 为空对象 → 整体读不到 → 降级为最新段', idsOf(degradedEmpty), ['v6-docs-verify'])
  }

  // ── 补充：串起 tasksOfBatch（轮次累积后 15 条任务全在）+ 常量钉死 ──
  {
    const byId = doneSummaries()
    const display = displayBatchesOf(batchesOf(catalog), byId, NOW)
    const agents = batchAgentsOf(display)
    const tasks = tasksOfBatch(team, agents)
    check('19-22：tasksOfBatch(轮次) → 15 条任务按 id 数字升序',
      tasks.map((task) => task.id), Array.from({ length: 15 }, (_, i) => 'task-' + (i + 1)))
    check('19-23：CHAIN_GAP_MS = 600000（10 分钟，注释论证见 client.js）', CHAIN_GAP_MS, 600000)
    check('19-24：BATCH_GAP_MS 仍为 120000（聚类阈值不变）', mod.__test.BATCH_GAP_MS, 120000)
  }
}

console.log('\n[20] M8：宿主重启健壮性（轮边界持久化 + todos 持久化）')
//
// 用户 2026-11-24 22:58 重启 GUI 后现场反馈 + 主代理探针定谳：
//   ① 缺陷一：宿主重启把每个子会话 subagentTiming.settledMs 重置为「距重启时刻」
//      （实测 21:37 结束的 agent 重启后 settledMs=27s），approxEndedAt=now-settledMs
//      全部聚到重启时刻 → roundStartIndexOf 过度链合，把重启前多轮 agent 链成同一轮
//      → displayBatchesOf 拉出全部 agent + 全部共享任务（面板退化成 agentTeam 面板）。
//   ② 缺陷二：todos 粘性记忆是模块内存，重启即空；官方 todos 投影新轮 return null
//      → 面板进度 0/0。
// 本节用「共享 localStorage stub + 重新加载 client.js 模拟模块内存清零」复现并钉死
// 两处修复。主 mod 用的 fakeWindow 无 localStorage，不计入本节。
{
  const {
    ROUND_BOUNDARY_PREFIX, ROUND_BOUNDARY_TTL_MS, TODO_STORAGE_PREFIX,
  } = mod.__test
  const MIN = 60000
  const T0 = 1700000000000

  // ── 通用 localStorage stub（可共享给多个 client.js 实例模拟「重启不丢盘」）──
  const makeStorage = () => makeStorageShared()
  // 加载一份全新的 client.js（等价于宿主重启后模块内存清零），可注入 localStorage。
  const loadClient = (storage) => {
    let sp = null
    const win = { __ModuleLoader__: { load(i) { sp = i } } }
    if (storage !== undefined) win.localStorage = storage
    new Function('window', source)(win)
    return sp.factory(requireFn)
  }
  const summaryTiming = (timing) => ({ projectionValues: { subagentTiming: timing } })
  const idsOf = (entries) => entries.map((entry) => entry.id)

  // 两轮 catalog：A 轮 r1a/r1b（很早结束），B 轮 r2a/r2b（当前轮）。
  const TWO_ROUNDS = [
    { id: 'r1a', createdAt: T0, mode: 'continuable', name: 'A甲' },
    { id: 'r1b', createdAt: T0 + 10000, mode: 'continuable', name: 'A乙' },
    { id: 'r2a', createdAt: T0 + 2 * 60 * MIN, mode: 'continuable', name: 'B甲' },
    { id: 'r2b', createdAt: T0 + 2 * 60 * MIN + 10000, mode: 'continuable', name: 'B乙' },
  ]
  // 正常（未重启）timing：A 轮 approxEnded≈T0+5min；B 轮 approxEnded≈NOW_PRE-60s。
  // 回溯：r2a.createdAt(2h) > maxBefore(A 轮 T0+5min)+CHAIN_GAP(10min) → 断链 start=2。
  const NOW_PRE = T0 + 3 * 60 * MIN
  const normalSummaries = {
    r1a: summaryTiming({ settledMs: NOW_PRE - (T0 + 5 * MIN), lastTurnCompleted: true }),
    r1b: summaryTiming({ settledMs: NOW_PRE - (T0 + 5 * MIN), lastTurnCompleted: true }),
    r2a: summaryTiming({ settledMs: 60 * 1000, lastTurnCompleted: true }),
    r2b: summaryTiming({ settledMs: 60 * 1000, lastTurnCompleted: true }),
  }
  // 重启后 timing：settledMs 全部重置为 5s（≈距重启时刻）→ approxEnded 全部≈NOW_POST
  // → 回溯时任何 createdAt 都落进 +CHAIN_GAP → 过度链合成 start=0（4 个全拉）。
  const NOW_POST = NOW_PRE + 10 * MIN
  const resetSummaries = {
    r1a: summaryTiming({ settledMs: 5000, lastTurnCompleted: true }),
    r1b: summaryTiming({ settledMs: 5000, lastTurnCompleted: true }),
    r2a: summaryTiming({ settledMs: 5000, lastTurnCompleted: true }),
    r2b: summaryTiming({ settledMs: 5000, lastTurnCompleted: true }),
  }
  const SCOPE = 'm8-restart-session'

  // ── 要求 1：重启场景 —— 模块内存清零 + timing 全部重置 + catalog 不变 ──
  {
    const storage = makeStorage()
    // 重启前：正常 timing + scope → 建立并持久化轮边界（roundStartId=r2a）
    const pre = loadClient(storage)
    const preDisplay = pre.__test.displayBatchesOf(pre.__test.batchesOf(TWO_ROUNDS), normalSummaries, NOW_PRE, SCOPE)
    check('20-1：重启前正常 → 显示当前轮 [r2a, r2b]', idsOf(preDisplay), ['r2a', 'r2b'])
    const rawBoundary = storage.getItem(ROUND_BOUNDARY_PREFIX + SCOPE)
    ok('20-2：轮边界已持久化（含 roundStartId = r2a）',
      typeof rawBoundary === 'string' && rawBoundary.includes('r2a'))
    // 模拟宿主重启：全新模块（内存清零）+ 共享同一 localStorage + timing 重置
    const post = loadClient(storage)
    const postDisplay = post.__test.displayBatchesOf(post.__test.batchesOf(TWO_ROUNDS), resetSummaries, NOW_POST, SCOPE)
    check('20-3【M9 变更】：重启后（timing 重置）→ 签名降级为最新段 [r2a, r2b]（非「持久值钳回」；M8 clamp 由 22-9/22-10 直调守护覆盖）',
      idsOf(postDisplay), ['r2a', 'r2b'])
    // 反证：无 localStorage 时同场景过度链合 → 全部 4 个（证明修复来自持久化而非巧合）
    // M9 起：即便没有任何持久值，timing 重置签名也会把过度链合降级掉 → 不再全表。
    const buggyMod = loadClient(undefined)
    const buggy = buggyMod.__test.displayBatchesOf(buggyMod.__test.batchesOf(TWO_ROUNDS), resetSummaries, NOW_POST, SCOPE)
    check('20-4【M9 变更】：无持久化 + timing 重置 → 签名降级为最新段 [r2a, r2b]（不再过度链合 4 个）',
      idsOf(buggy), ['r2a', 'r2b'])
  }

  // ── 要求 2：重启后新轮开启（新 agent 加入且链条真断）→ 钳制不阻碍新轮 ──
  {
    const storage = makeStorage()
    const pre = loadClient(storage)
    pre.__test.displayBatchesOf(pre.__test.batchesOf(TWO_ROUNDS), normalSummaries, NOW_PRE, SCOPE)
    const NOW_POST2 = NOW_PRE + 10 * MIN
    const catalog3 = [...TWO_ROUNDS, { id: 'r3a', createdAt: NOW_POST2 + 2 * 60 * MIN, mode: 'continuable', name: 'C甲' }]
    const reset3 = Object.assign({}, resetSummaries, { r3a: summaryTiming({ settledMs: 5000, lastTurnCompleted: true }) })
    const post = loadClient(storage)
    const disp = post.__test.displayBatchesOf(post.__test.batchesOf(catalog3), reset3, NOW_POST2, SCOPE)
    check('20-5【M9 变更】：重启后新轮开启（链条真断 start=4）→ M8 clamp 不阻碍，只剩 [r3a]（M9 曾被签名降级截断，M10 判据下恢复真走 clamp）', idsOf(disp), ['r3a'])
  }

  // ── 要求 3：无持久值首跑（新会话 / 首次部署）→ 行为与现状一致 ──
  {
    const storage = makeStorage() // 空
    const fresh = loadClient(storage)
    const disp = fresh.__test.displayBatchesOf(fresh.__test.batchesOf(TWO_ROUNDS), normalSummaries, NOW_PRE, SCOPE)
    check('20-6：无持久值首跑 → 与现状一致（链条结果 [r2a, r2b]）', idsOf(disp), ['r2a', 'r2b'])
    // 不带 scope（纯函数直调，既有测试口径）→ 结果相同，证明向后兼容
    const dispNoScope = fresh.__test.displayBatchesOf(fresh.__test.batchesOf(TWO_ROUNDS), normalSummaries, NOW_PRE)
    check('20-7：无 scope 直调 → 纯链条结果一致（向后兼容）', idsOf(dispNoScope), ['r2a', 'r2b'])
  }

  // ── 要求 4：localStorage 不可用（undefined / 抛异常）→ 静默降级回现状 ──
  {
    const noStore = loadClient(undefined)
    let threw = false
    let disp = null
    try {
      disp = noStore.__test.displayBatchesOf(noStore.__test.batchesOf(TWO_ROUNDS), resetSummaries, NOW_POST, SCOPE)
    } catch { threw = true }
    check('20-8【M9 变更】：无 localStorage → 不抛错，签名降级为最新段 [r2a, r2b]',
      [threw, disp ? idsOf(disp) : null], [false, ['r2a', 'r2b']])
    const boomStore = {
      get length() { return 0 },
      key() { throw new Error('boom') },
      getItem() { throw new Error('boom') },
      setItem() { throw new Error('boom') },
      removeItem() { throw new Error('boom') },
    }
    const boom = loadClient(boomStore)
    let threw2 = false
    let disp2 = null
    try {
      disp2 = boom.__test.displayBatchesOf(boom.__test.batchesOf(TWO_ROUNDS), resetSummaries, NOW_POST, SCOPE)
    } catch { threw2 = true }
    check('20-9【M9 变更】：localStorage 抛异常 → 静默降级不抛错（签名降级 [r2a, r2b]）', [threw2, disp2 ? idsOf(disp2) : null],
      [false, ['r2a', 'r2b']])
    let threw3 = false
    try {
      boom.__test.todosOf([{ content: '计划', status: 'pending' }], 'm8-boom-todos')
      boom.__test.todosOf(null, 'm8-boom-todos')
    } catch { threw3 = true }
    check('20-10：localStorage 抛异常时 todosOf 静默（不抛错）', threw3, false)
  }

  // ── 要求 5：todos 持久化 —— fresh 写入 / 重启读回 stale / 新写入覆盖 ──
  {
    const storage = makeStorage()
    const KEY = 'm8-todos-session'
    const app = loadClient(storage)
    const r1 = app.__test.todosOf([{ content: '写代码', status: 'in_progress' }], KEY)
    check('20-11：fresh → 本轮权威值（stale=false）',
      [r1.list.length, r1.stale, r1.list[0].content], [1, false, '写代码'])
    const raw = storage.getItem(TODO_STORAGE_PREFIX + KEY)
    ok('20-12：fresh 快照已持久化（含内容）', typeof raw === 'string' && raw.includes('写代码'))
    // 模拟重启：新模块（内存空）+ 投影 null → 读持久显示 stale
    const app2 = loadClient(storage)
    const r2 = app2.__test.todosOf(null, KEY)
    check('20-13：重启（内存空 + 投影 null）→ 读持久显示 stale',
      [r2.list.length, r2.stale, r2.list[0].content], [1, true, '写代码'])
    const r3 = app2.__test.todosOf([{ content: '新计划', status: 'pending' }], KEY)
    const raw2 = storage.getItem(TODO_STORAGE_PREFIX + KEY)
    check('20-14：新 todo/write 覆盖持久值（stale=false）', [r3.list[0].content, r3.stale], ['新计划', false])
    ok('20-15：持久值已被新计划覆盖（旧内容不再出现）',
      typeof raw2 === 'string' && raw2.includes('新计划') && raw2.indexOf('写代码') === -1)
  }

  // ── 要求 6：持久值陈旧（TTL 超期 / roundStartId 不在 catalog / catalog 被替换）→ 忽略 ──
  {
    // 以下三项改用**正常 timing**（签名不命中），以真正驱动 M8 的持久值忽略逻辑：
    // 持久 roundStartId 故意取 r2b（下标 3，比链条起点 2 更靠后）——若被错误采纳会显示
    // 只剩 [r2b]；被正确忽略则回到链条起点 2 → [r2a, r2b]。这样断言才有判别力。
    // （M9 起重置 timing 会在读持久值之前就签名降级，故不能用重置数据来测「忽略」。）
    // a) TTL 超期（>7 天）→ 忽略
    const st1 = makeStorage()
    st1.setItem(ROUND_BOUNDARY_PREFIX + SCOPE, JSON.stringify({
      lastCatalogId: 'r2b', roundStartId: 'r2b', updatedAt: NOW_PRE - (ROUND_BOUNDARY_TTL_MS + 1000),
    }))
    const a1 = loadClient(st1)
    const d1 = a1.__test.displayBatchesOf(a1.__test.batchesOf(TWO_ROUNDS), normalSummaries, NOW_PRE, SCOPE)
    check('20-16【M9 变更】：持久值 TTL 超期（>7 天）→ 忽略（不采纳靠后的 r2b，回到链条起点 → [r2a, r2b]）',
      idsOf(d1), ['r2a', 'r2b'])
    // b) roundStartId 不在 catalog → 忽略
    const st2 = makeStorage()
    st2.setItem(ROUND_BOUNDARY_PREFIX + SCOPE, JSON.stringify({
      lastCatalogId: 'r2b', roundStartId: 'ghost-agent', updatedAt: NOW_PRE,
    }))
    const a2 = loadClient(st2)
    const d2 = a2.__test.displayBatchesOf(a2.__test.batchesOf(TWO_ROUNDS), normalSummaries, NOW_PRE, SCOPE)
    check('20-17【M9 变更】：持久 roundStartId 不在 catalog（ghost）→ 忽略（回到链条起点 → [r2a, r2b]）',
      idsOf(d2), ['r2a', 'r2b'])
    // c) 去抖：同轮重复计算不重写（updatedAt 不漂移）
    const st3 = makeStorage()
    const a3 = loadClient(st3)
    a3.__test.displayBatchesOf(a3.__test.batchesOf(TWO_ROUNDS), normalSummaries, NOW_PRE, SCOPE)
    const rawBefore = st3.getItem(ROUND_BOUNDARY_PREFIX + SCOPE)
    a3.__test.displayBatchesOf(a3.__test.batchesOf(TWO_ROUNDS), normalSummaries, NOW_PRE + 5000, SCOPE)
    check('20-18：同轮重复计算 → 边界去抖不重写（updatedAt 不变）',
      st3.getItem(ROUND_BOUNDARY_PREFIX + SCOPE), rawBefore)
    // d) catalog 被整体替换（lastCatalogId 已不在）→ 忽略持久值（同样用正常 timing + 靠后 r2b 以判别）
    const st4 = makeStorage()
    st4.setItem(ROUND_BOUNDARY_PREFIX + SCOPE, JSON.stringify({
      lastCatalogId: 'gone-agent', roundStartId: 'r2b', updatedAt: NOW_PRE,
    }))
    const a4 = loadClient(st4)
    const d4 = a4.__test.displayBatchesOf(a4.__test.batchesOf(TWO_ROUNDS), normalSummaries, NOW_PRE, SCOPE)
    check('20-19【M9 变更】：catalog 被整体替换（末条 id 不在）→ 忽略持久值（不采纳 r2b → [r2a, r2b]）',
      idsOf(d4), ['r2a', 'r2b'])
    // e) 单调钳制取 max：持久起点(0) < 链条起点(2) → 取链条起点
    const st5 = makeStorage()
    st5.setItem(ROUND_BOUNDARY_PREFIX + SCOPE, JSON.stringify({
      lastCatalogId: 'r2b', roundStartId: 'r1a', updatedAt: NOW_PRE,
    }))
    const a5 = loadClient(st5)
    const d5 = a5.__test.displayBatchesOf(a5.__test.batchesOf(TWO_ROUNDS), normalSummaries, NOW_PRE, SCOPE)
    check('20-20：持久起点(0) < 链条起点(2) → max 取链条起点，仍 [r2a, r2b]',
      idsOf(d5), ['r2a', 'r2b'])
    // clearStickyTodos 顺带清持久 todos（不碰其它键）
    const KEY_MARK = 'm8-clear-todos'
    const st6 = makeStorage()
    const a6 = loadClient(st6)
    a6.__test.todosOf([{ content: '待清理', status: 'pending' }], KEY_MARK)
    const before = st6.getItem(TODO_STORAGE_PREFIX + KEY_MARK)
    a6.__test.clearStickyTodos()
    const after = st6.getItem(TODO_STORAGE_PREFIX + KEY_MARK)
    check('20-21：clearStickyTodos 清除持久 todos 快照',
      [typeof before === 'string', after], [true, null])
  }
}

console.log('\n[21] M9：宿主重启 timing 重置签名（首跑污染窗口修复）')
//
// 缺陷（M8 设计漏洞）：clampRoundStartIndexOf 在非降级路径无条件 writeRoundBoundary，
// 只防了「timing 整体读不到」，没防「timing 可读但被宿主重启重置」。首跑（无持久值）
// 撞上重启（settledMs 全被重置为距重启时刻）→ 链条在重置数据上跑出 chainStart=0（全天
// 链成一轮）→ 面板拉全表，并把「catalog 首条」当轮起点写盘持久化（污染）。
// 修法：timingResetSuspected 纯函数识别「结束时刻挤成一团 + 创建跨度巨大」的重置签名；
// 命中时 displayBatchesOf 走「降级 B」——unionRunningLatest 显示 + 不读不写持久值。
// 污染持久值在 timing 正常时被正确 chainStart 经 max 覆盖 → 自愈（见 [21] 状态 3）。
{
  const { displayBatchesOf, batchesOf, roundStartIndexOf, timingResetSuspected,
    ROUND_BOUNDARY_PREFIX, CHAIN_GAP_MS } = mod.__test
  const MIN = 60000
  const HOUR = 3600000
  const T0 = 1700100000000
  const st = (timing) => ({ projectionValues: { subagentTiming: timing } })
  const idsOf = (entries) => entries.map((entry) => entry.id)
  // 4 个 agent 跨 5 小时（远超 2*CHAIN_GAP=20min）；末批 a3/a4 相邻 10s 同段。
  const CAT = [
    { id: 'a1', createdAt: T0, mode: 'continuable', name: '甲一' },
    { id: 'a2', createdAt: T0 + 20 * MIN, mode: 'continuable', name: '甲二' },
    { id: 'a3', createdAt: T0 + 5 * HOUR, mode: 'continuable', name: '乙三' },
    { id: 'a4', createdAt: T0 + 5 * HOUR + 10000, mode: 'continuable', name: '乙四' },
  ]
  // 重置后：settledMs 全为小值 → approxEnded 全挤在 NOW_RESET 附近（spread 45s < 10min）。
  const NOW_RESET = T0 + 5 * HOUR + 10 * MIN
  const resetSummaries = {
    a1: st({ settledMs: 27000, lastTurnCompleted: true }),
    a2: st({ settledMs: 54000, lastTurnCompleted: true }),
    a3: st({ settledMs: 9000, lastTurnCompleted: true }),
    a4: st({ settledMs: 38000, lastTurnCompleted: true }),
  }
  // 正常：结束时刻分散（a1≈T0+5min、a2≈T0+25min、a3≈NOW-60s、a4≈NOW-50s）→ 签名不命中。
  const NOW_NORMAL = T0 + 5 * HOUR + 5 * MIN
  const normalSummaries = {
    a1: st({ settledMs: NOW_NORMAL - (T0 + 5 * MIN), lastTurnCompleted: true }),
    a2: st({ settledMs: NOW_NORMAL - (T0 + 25 * MIN), lastTurnCompleted: true }),
    a3: st({ settledMs: 60000, lastTurnCompleted: true }),
    a4: st({ settledMs: 50000, lastTurnCompleted: true }),
  }
  const SCOPE = 'm9-timing-reset'
  const KEY = ROUND_BOUNDARY_PREFIX + SCOPE
  // 带写入日志的 localStorage stub（可断言「未收到 tp-round-boundary 写」）。
  const makeStorage = () => makeStorageShared({ writes: true })
  const loadClient = (storage) => {
    let sp = null
    const win = { __ModuleLoader__: { load(i) { sp = i } } }
    if (storage !== undefined) win.localStorage = storage
    new Function('window', source)(win)
    return sp.factory(requireFn)
  }
  const boundaryWrites = (storage) => storage.writes.filter((k) => k.indexOf(ROUND_BOUNDARY_PREFIX) === 0)
  const parse = (raw) => (typeof raw === 'string' ? JSON.parse(raw) : null)

  // ── 签名纯函数：可用性 + 命中/不命中直判 ──
  check('21-0：timingResetSuspected 已导出且为函数', typeof timingResetSuspected, 'function')
  check('21-1：重置数据（结束挤成一团 + 创建跨 5h）→ 签名命中',
    timingResetSuspected(CAT, resetSummaries, NOW_RESET), true)
  check('21-2：正常数据（结束分散）→ 签名不命中',
    timingResetSuspected(CAT, normalSummaries, NOW_NORMAL), false)
  check('21-3：脏输入（null / 空 / 只 1 条）→ 不命中不抛错',
    [timingResetSuspected(null, resetSummaries, NOW_RESET),
      timingResetSuspected([], resetSummaries, NOW_RESET),
      timingResetSuspected([CAT[0]], resetSummaries, NOW_RESET)],
    [false, false, false])

  // ── 状态 1：首跑 + 重置签名（localStorage 空）→ 最新段，且不写盘 ──
  {
    const storage = makeStorage() // 空
    const fresh = loadClient(storage)
    const disp = fresh.__test.displayBatchesOf(fresh.__test.batchesOf(CAT), resetSummaries, NOW_RESET, SCOPE)
    check('21-4：首跑 + 重置签名 → 显示最新段 [a3, a4]（非全链 4 个）', idsOf(disp), ['a3', 'a4'])
    check('21-5：首跑 + 重置签名 → localStorage 未写入轮边界（污染窗口关闭）',
      [storage._map.has(KEY), boundaryWrites(storage).length], [false, 0])
  }

  // ── 状态 2：污染持久值 + 重置签名 → 忽略污染值、显示最新段、不读不写 ──
  {
    const storage = makeStorage()
    // 污染值：roundStartId = catalog 首条 a1（M8 漏洞写出的正是这个），updatedAt 新鲜。
    const polluted = JSON.stringify({ lastCatalogId: 'a4', roundStartId: 'a1', updatedAt: NOW_RESET })
    storage.setItem(KEY, polluted)
    storage.writes.length = 0 // 清掉种子写入日志，只看本次调用有没有写
    const cli = loadClient(storage)
    const disp = cli.__test.displayBatchesOf(cli.__test.batchesOf(CAT), resetSummaries, NOW_RESET, SCOPE)
    check('21-6：污染持久值 + 重置签名 → 忽略污染值（不被钳到 a1 全表），显示最新段 [a3, a4]',
      idsOf(disp), ['a3', 'a4'])
    check('21-7：污染持久值 + 重置签名 → 持久值原样未动（不读不写：仍是 a1，无新写）',
      [parse(storage.getItem(KEY)).roundStartId, boundaryWrites(storage).length], ['a1', 0])
  }

  // ── 状态 3：污染持久值 + timing 正常 → 正确 chainStart 经 max 覆盖 → 自愈闭环 ──
  {
    const storage = makeStorage()
    storage.setItem(KEY, JSON.stringify({ lastCatalogId: 'a4', roundStartId: 'a1', updatedAt: NOW_NORMAL }))
    const cli = loadClient(storage)
    const disp = cli.__test.displayBatchesOf(cli.__test.batchesOf(CAT), normalSummaries, NOW_NORMAL, SCOPE)
    check('21-8：污染持久值 + timing 正常 → 显示按真实结束时刻重建的当前轮 [a3, a4]', idsOf(disp), ['a3', 'a4'])
    // 自愈闭环：链条正确起点(下标 2=a3) > 污染值(下标 0=a1) → max 取 a3 → writeRoundBoundary 覆盖。
    check('21-9：自愈闭环 → 持久轮起点被覆盖为正确的 a3（不再是污染的 a1）',
      parse(storage.getItem(KEY)).roundStartId, 'a3')
    // 直证 chainStart 正确（不含持久化影响）：roundStartIndexOf 重建 start=2。
    check('21-10：roundStartIndexOf(正常 timing) → start=2（a3 是当前轮起点）',
      roundStartIndexOf(CAT, normalSummaries, NOW_NORMAL).start, 2)
  }

  // ── 状态 4：正常运行（签名不命中）→ M8 逐条不回归 ──
  {
    // 无持久值正常 → 链条 [a3, a4]
    const fresh = loadClient(makeStorage())
    check('21-11：正常无持久值 → 链条 [a3, a4]（M8 行为不回归）',
      idsOf(fresh.__test.displayBatchesOf(fresh.__test.batchesOf(CAT), normalSummaries, NOW_NORMAL, SCOPE)),
      ['a3', 'a4'])
    // 有效持久值（正确 a3）正常 → 钳制后仍 [a3, a4]
    const st3 = makeStorage()
    st3.setItem(KEY, JSON.stringify({ lastCatalogId: 'a4', roundStartId: 'a3', updatedAt: NOW_NORMAL }))
    const cli3 = loadClient(st3)
    check('21-12：正常 + 有效持久值(a3) → 钳制后仍 [a3, a4]（单调钳制不回归）',
      idsOf(cli3.__test.displayBatchesOf(cli3.__test.batchesOf(CAT), normalSummaries, NOW_NORMAL, SCOPE)),
      ['a3', 'a4'])
    // 降级 A（timing 读不到）仍走 unionRunningLatest，且签名不误命中
    const cliA = loadClient(makeStorage())
    check('21-13：降级 A（summaries 读不到）→ 仍 unionRunningLatest [a3, a4]，签名不误命中',
      [idsOf(cliA.__test.displayBatchesOf(cliA.__test.batchesOf(CAT), undefined, NOW_NORMAL)),
        timingResetSuspected(CAT, undefined, NOW_NORMAL)],
      [['a3', 'a4'], false])
  }

  // ── 边界 5a：恰 1 个可读 agent → 签名不命中（样本不足保守放行）→ 维持现状 ──
  {
    const oneReadable = { a1: st({ settledMs: 5000, lastTurnCompleted: true }) }
    check('21-14：恰 1 个可读非在跑 agent → 签名不命中（候选<2 保守放行）',
      timingResetSuspected(CAT, oneReadable, NOW_RESET), false)
    const cli = loadClient(makeStorage())
    check('21-15：恰 1 个可读 → 维持 M8 现状链重建（不产生额外降级，不抛错）',
      idsOf(cli.__test.displayBatchesOf(cli.__test.batchesOf(CAT), oneReadable, NOW_RESET)),
      ['a1', 'a2', 'a3', 'a4'])
  }

  // ── 边界 5b：在跑者混入 —— 在跑者不参与 endSpread，也**不参与 createdSpread** ──
  // 构造：2 个非在跑可读，createdSpread 仅 5min（<20min，单独看不够命中）；再混入 1 个
  // 在跑者，其 createdAt 远在 5h 外。若在跑者被算进 createdSpread → 会误判命中；
  // 本实现把在跑者排除 → 不命中。故断言 false 即证明「在跑不参与 createdSpread」。
  {
    const catRun = [
      { id: 'n1', createdAt: T0, mode: 'continuable', name: '静一' },
      { id: 'n2', createdAt: T0 + 5 * MIN, mode: 'continuable', name: '静二' },
      { id: 'r1', createdAt: T0 + 5 * HOUR, mode: 'continuable', name: '跑一' },
    ]
    const sumRun = {
      n1: st({ settledMs: 20000, lastTurnCompleted: true }),
      n2: st({ settledMs: 50000, lastTurnCompleted: true }),
      r1: st({ settledMs: 5, active: { since: T0 + 5 * HOUR, through: NOW_RESET } }),
    }
    check('21-16：在跑者混入 → 在跑者不计入 createdSpread（2 静默 spread 仅 5min → 不命中）',
      timingResetSuspected(catRun, sumRun, NOW_RESET), false)
    // 对照：把在跑的 r1 换成已结束（加入候选）→ createdSpread 变 5h → 命中（证明确实是在跑者被排除）
    const sumRunDone = {
      n1: st({ settledMs: 20000, lastTurnCompleted: true }),
      n2: st({ settledMs: 50000, lastTurnCompleted: true }),
      r1: st({ settledMs: 30000, lastTurnCompleted: true }),
    }
    check('21-17：对照——r1 若为已结束（进入候选）→ createdSpread 5h → 命中（反证在跑者被排除的作用）',
      timingResetSuspected(catRun, sumRunDone, NOW_RESET), true)
  }

  // ── 边界 5c：spread 恰等 CHAIN_GAP → 不命中（严格小于才命中）──
  {
    const cat2 = [
      { id: 'b1', createdAt: T0, mode: 'continuable', name: '丙一' },
      { id: 'b2', createdAt: T0 + 5 * HOUR, mode: 'continuable', name: '丙二' },
    ]
    // endedAt = now - settled；settled 0 与 CHAIN_GAP → endSpread 恰 = CHAIN_GAP。
    const exactGap = {
      b1: st({ settledMs: 0, lastTurnCompleted: true }),
      b2: st({ settledMs: CHAIN_GAP_MS, lastTurnCompleted: true }),
    }
    check('21-18【M10 变更】：min(approxEndedAt) 恰等 max(createdAt) → 不命中（结束簇须整体晚于最新创建）',
      timingResetSuspected(cat2, exactGap, NOW_RESET), false)
    const gapMinus1 = {
      b1: st({ settledMs: 0, lastTurnCompleted: true }),
      b2: st({ settledMs: CHAIN_GAP_MS - 1, lastTurnCompleted: true }),
    }
    check('21-19【M10 变更】：min(approxEndedAt) = max(createdAt) + 1 → 命中（边界另一侧钉死）',
      timingResetSuspected(cat2, gapMinus1, NOW_RESET), true)
    // createdSpread 恰等 2*CHAIN_GAP → 不命中（严格大于才命中）
    const cat3 = [
      { id: 'c1', createdAt: T0, mode: 'continuable', name: '丁一' },
      { id: 'c2', createdAt: T0 + 2 * CHAIN_GAP_MS, mode: 'continuable', name: '丁二' },
    ]
    const flatEnds = {
      c1: st({ settledMs: 5000, lastTurnCompleted: true }),
      c2: st({ settledMs: 5000, lastTurnCompleted: true }),
    }
    check('21-20：createdSpread 恰等 2*CHAIN_GAP → 不命中（严格大于才命中）',
      timingResetSuspected(cat3, flatEnds, NOW_RESET), false)
    const cat3b = [
      { id: 'c1', createdAt: T0, mode: 'continuable', name: '丁一' },
      { id: 'c2', createdAt: T0 + 2 * CHAIN_GAP_MS + 1, mode: 'continuable', name: '丁二' },
    ]
    check('21-21：createdSpread = 2*CHAIN_GAP + 1 → 命中（边界另一侧钉死）',
      timingResetSuspected(cat3b, flatEnds, NOW_RESET), true)
  }
}

console.log('\n[22] M10：签名召回修复（三形状 + 关系判别式边界）')
//
// V9-R1：旧「endSpread 严格 < CHAIN_GAP(10min)」被真实重启数据击穿（4-agent 批 endSpread=614355
// ≈10.2min > 600000 → 漏检）。M10 改用「createdSpread>2G + endSpread<3G + min(endedAt)>max(createdAt)」
// 的关系判别式（方向 A 放宽聚类 + 方向 B 强关系）：direction A 单独（仅放宽 endSpread）会把「滚动
// 长轮集中收尾」误判为重置（见 22-6 对照，endSpread 16min<30min 时 A 会命中而关系式正确排除）。
{
  const { timingResetSuspected, clampRoundStartIndexOf, ROUND_BOUNDARY_PREFIX, CHAIN_GAP_MS } = mod.__test
  const MIN = 60000
  const HOUR = 3600000
  const G = CHAIN_GAP_MS
  const st = (timing) => ({ projectionValues: { subagentTiming: timing } })
  const idsOf = (es) => es.map((e) => e.id)
  const cat = (pairs) => pairs.map(([id, createdAt]) => ({ id, createdAt, mode: 'continuable', name: id }))
  const makeStore = () => {
    const map = new Map()
    const writes = []
    return {
      writes,
      get length() { return map.size },
      key(i) { const ks = Array.from(map.keys()); return i >= 0 && i < ks.length ? ks[i] : null },
      getItem(k) { return map.has(k) ? map.get(k) : null },
      setItem(k, v) { writes.push(String(k)); map.set(String(k), String(v)) },
      removeItem(k) { map.delete(k) },
      _map: map,
    }
  }

  // ── 形状 1a（验收）：真实 22:58 重启形状 —— 4 agent，createdAt 取真实投影缓存，settledMs 取 V9 冻结实测 ──
  // 真实 createdAt 跨度约 1.06h（V9 报告正文「6h」为笔误；这里用真实值，另见 22-4 的 6h 变体）。
  const realCat = cat([
    ['3fa6a9d9', 1795524322190], // 12:45:22Z（settledMs 641313≈10.7min）
    ['53abcbe2', 1795526510481], // 13:21:50Z（546027≈9.1min）
    ['a7431326', 1795527475045], // 13:37:55Z（26958≈27s）
    ['507a9550', 1795528140023], // 13:49:00Z（38356≈38s，max createdAt）
  ])
  const realSum = {
    '3fa6a9d9': st({ settledMs: 641313 }), '53abcbe2': st({ settledMs: 546027 }),
    'a7431326': st({ settledMs: 26958 }), '507a9550': st({ settledMs: 38356 }),
  }
  const NOW_REAL = 1795528140023 + 2 * HOUR // 重启≈最后创建后 2h（报告 now≈16:03Z，末创建 13:49Z）
  check('22-1【M10 验收】：真实 4-agent 重启形状（settledMs 27s/38s/9.1min/10.7min，endSpread≈10.2min）→ 签名命中',
    timingResetSuspected(realCat, realSum, NOW_REAL), true)
  // 端到端：命中 → 降级显示最新段且不写轮边界（首跑污染窗口关闭）
  {
    const storage = makeStore()
    let sp = null
    const win = { __ModuleLoader__: { load(i) { sp = i } } }
    win.localStorage = storage
    new Function('window', source)(win)
    const cli = sp.factory(requireFn)
    const disp = cli.__test.displayBatchesOf(cli.__test.batchesOf(realCat), realSum, NOW_REAL, 'm10-real-restart')
    check('22-2【M10 验收】：真实重启形状 → 降级显示最新段（末批 [507a9550]），不拉全表', idsOf(disp), ['507a9550'])
    check('22-3【M10 验收】：真实重启形状 → 不写轮边界（写次数=0，污染窗口关闭）',
      storage.writes.filter((k) => k.indexOf(ROUND_BOUNDARY_PREFIX) === 0).length, 0)
  }

  // ── 形状 1b：任务字面「createdAt 跨 6h」变体（同一组真实 settledMs）──
  const spanCat = cat([['p1', 0], ['p2', 2 * HOUR], ['p3', 4 * HOUR], ['p4', 6 * HOUR]])
  const spanSum = { p1: st({ settledMs: 641313 }), p2: st({ settledMs: 546027 }), p3: st({ settledMs: 26958 }), p4: st({ settledMs: 38356 }) }
  check('22-4：真实 settledMs + createdAt 跨 6h → 命中（createdSpread 6h > 2G）', timingResetSuspected(spanCat, spanSum, 8 * HOUR), true)

  // ── 形状 2：正常日（结束时刻 16:41..23:00 分散小时级）→ 不命中 ──
  const dayCat = cat([['d1', 0], ['d2', 1 * HOUR], ['d3', 3 * HOUR], ['d4', 5 * HOUR]])
  const NOWD = 7 * HOUR + 5 * MIN
  const daySum = {
    d1: st({ settledMs: NOWD - 41 * MIN }), d2: st({ settledMs: NOWD - 2 * HOUR }),
    d3: st({ settledMs: NOWD - (4 * HOUR + 30 * MIN) }), d4: st({ settledMs: NOWD - 7 * HOUR }),
  }
  check('22-5：正常日形状（结束分散 16:41..23:00，跨度小时级）→ 不命中', timingResetSuspected(dayCat, daySum, NOWD), false)

  // ── 形状 3：滚动长轮「集中收尾」（早创建 agent 集中在最后一小时内结束）→ 不命中（假阳性守护）──
  // endSpread=16min<30min：若只用方向 A（放宽 endSpread<3G）会误命中；关系式 minEnd<maxCreated 正确排除。
  const rollCat = cat([['c1', 0], ['c2', 1 * HOUR], ['c3', 2 * HOUR], ['c4', 3 * HOUR + 20 * MIN], ['c5', 3 * HOUR + 40 * MIN]])
  const NOW3 = 4 * HOUR
  const rollSum = {
    c1: st({ settledMs: 24 * MIN }), c2: st({ settledMs: 20 * MIN }), c3: st({ settledMs: 16 * MIN }),
    c4: st({ settledMs: 12 * MIN }), c5: st({ settledMs: 8 * MIN }),
  }
  check('22-6：滚动收尾形状（endSpread 16min<30min，方向 A 会误判）→ 关系式不命中（假阳性守护）',
    timingResetSuspected(rollCat, rollSum, NOW3), false)

  // ── 边界：endSpread 恰等 3*CHAIN_GAP → 不命中；= 3G-1 → 命中（其余条件均满足）──
  // created=[0,5h]，now=6h；f1/f2 结束分别 5h10m/5h40m → endSpread=30m=3G，minEnd=5h10m>maxCreated=5h。
  const bcCat = cat([['f1', 0], ['f2', 5 * HOUR]])
  const NOWF = 6 * HOUR
  const end3G = { f1: st({ settledMs: 50 * MIN }), f2: st({ settledMs: 20 * MIN }) }
  const end3Gm1 = { f1: st({ settledMs: 50 * MIN }), f2: st({ settledMs: 20 * MIN + 1 }) }
  check('22-7【M10 边界】：endSpread 恰等 3*CHAIN_GAP → 不命中（严格小于才命中）',
    timingResetSuspected(bcCat, end3G, NOWF), false)
  check('22-8【M10 边界】：endSpread = 3*CHAIN_GAP - 1 → 命中（边界另一侧钉死）',
    timingResetSuspected(bcCat, end3Gm1, NOWF), true)

  // ── R2 补强：clamp 直调守护 —— 覆盖 M8 单调钳制「向上钳回 / 不阻碍新轮」（20-3 已被签名降级截断，走不到 clamp）──
  const clampCat = cat([['a1', 0], ['a2', 20 * MIN], ['a3', 5 * HOUR], ['a4', 5 * HOUR + 10000]])
  const SCOPEC = 'm10-clamp-direct'
  // 直调 clamp 必须用「注入了 storage 的独立 client 实例」——持久值经该实例的 window.localStorage 读取；
  // 顶层 mod 未注入 storage，直接调用会读不到持久值（恒返回 chainStart）。
  const loadClientWith = (storage) => {
    let sp = null
    const win = { __ModuleLoader__: { load(i) { sp = i } } }
    win.localStorage = storage
    new Function('window', source)(win)
    return sp.factory(requireFn)
  }
  {
    // (a) 向上钳回：chainStart=0（过度链合），持久值 a3(下标2) → max 取 2
    const stA = makeStore()
    stA.setItem(ROUND_BOUNDARY_PREFIX + SCOPEC, JSON.stringify({ lastCatalogId: 'a4', roundStartId: 'a3', updatedAt: 6 * HOUR }))
    const cliA = loadClientWith(stA)
    check('22-9【M10·R2】：clamp 直调 —— chainStart=0 被持久值 a3(2) 向上钳回 → 返回 2',
      cliA.__test.clampRoundStartIndexOf(clampCat, 0, SCOPEC, 6 * HOUR), 2)
    // (b) 不阻碍新轮：chainStart=3（新轮 a4 起），持久值 a1(下标0) → max 取 3（持久值不得回拉）
    const stB = makeStore()
    stB.setItem(ROUND_BOUNDARY_PREFIX + SCOPEC, JSON.stringify({ lastCatalogId: 'a4', roundStartId: 'a1', updatedAt: 6 * HOUR }))
    const cliB = loadClientWith(stB)
    check('22-10【M10·R2】：clamp 直调 —— chainStart=3 > 持久值 a1(0) → 不阻碍新轮，返回 3',
      cliB.__test.clampRoundStartIndexOf(clampCat, 3, SCOPEC, 6 * HOUR), 3)
  }
}


console.log('\n[23] M11：用户确认纪元轮边界 + lastEvent 兜底（四形状）')
//
// 用户设计转向（2026-11-25 09:40）：轮次边界 = 用户确认并发的那一刻（确定性事实），
// 不再靠 settledMs 时间猜测。四形状 + 脏值/持久化防御。
{
  const MIN = 60000
  const HOUR = 3600000
  const T0 = 1700000000000
  const {
    displayBatchesOf, batchesOf, roundStartIndexOf, timingResetSuspected,
    roundStartByEpoch, lastEventOf, resolveConfirmEpoch, parseConfirmEpoch,
    confirmEpochKeyOf, readConfirmEpoch, CONFIRM_EPOCH_PREFIX,
  } = mod.__test
  const CHAIN_GAP_MS = mod.__test.CHAIN_GAP_MS
  const summaryTiming = (timing) => ({ projectionValues: { subagentTiming: timing } })
  const idsOf = (entries) => entries.map((entry) => entry.id)
  // 独立 localStorage stub + 全新 client.js 实例（模拟宿主重启：模块内存清零）。
  const makeStorage = () => makeStorageShared()
  const loadClient = (storage) => {
    let sp = null
    const win = { __ModuleLoader__: { load(i) { sp = i } } }
    if (storage !== undefined) win.localStorage = storage
    new Function('window', source)(win)
    return sp.factory(requireFn)
  }

  // ── 形状 1：确认后派发新 agent → 新轮（确认前旧 agent 全部退出显示）──
  {
    const E = T0 + HOUR
    const catalog = [
      { id: 'old-a', createdAt: T0, mode: 'continuable', name: '旧甲' },
      { id: 'old-b', createdAt: T0 + 10 * 1000, mode: 'continuable', name: '旧乙' },
      { id: 'new-a', createdAt: E + 5000, mode: 'continuable', name: '新甲' },
      { id: 'new-b', createdAt: E + 15000, mode: 'continuable', name: '新乙' },
    ]
    const summaries = {
      'old-a': summaryTiming({ settledMs: 5000, lastTurnCompleted: true }),
      'old-b': summaryTiming({ settledMs: 5000, lastTurnCompleted: true }),
      'new-a': summaryTiming({ settledMs: 5000, lastTurnCompleted: true }),
      'new-b': summaryTiming({ settledMs: 5000, lastTurnCompleted: true }),
    }
    const NOW = T0 + 3 * HOUR
    const disp = displayBatchesOf(batchesOf(catalog), summaries, NOW, null, { epoch: { epochTime: E, seq: 1 } })
    check('23-1：有确认纪元 → 轮起点=第一个 createdAt>=纪元 的 agent（新轮 [new-a,new-b]）', idsOf(disp), ['new-a', 'new-b'])
    ok('23-2：确认前的旧 agent 全部退出显示', !idsOf(disp).includes('old-a') && !idsOf(disp).includes('old-b'))
    // 边界：createdAt 恰等 epochTime → 含入新轮
    const boundaryCatalog = [{ id: 'old-x', createdAt: E - 1, mode: 'continuable', name: '旧' }, { id: 'edge', createdAt: E, mode: 'continuable', name: '边界' }]
    const bdisp = displayBatchesOf(batchesOf(boundaryCatalog), {}, NOW, null, { epoch: { epochTime: E, seq: 1 } })
    check('23-3：createdAt 恰等纪元 → 纳入（>= 判据）', idsOf(bdisp), ['edge'])
    // 确认后还没有新 agent → 清空（不是显示旧轮）
    const emptyDisp = displayBatchesOf(batchesOf([catalog[0], catalog[1]]), summaries, NOW, null, { epoch: { epochTime: E, seq: 1 } })
    check('23-4：确认后尚无新 agent → 清空显示（不是显示旧轮）', idsOf(emptyDisp), [])
    // 端到端渲染：面板只显示新轮
    const team = { enabled: true, tasks: [
      { id: 'task-new-a', subject: '新任务甲', status: 'in_progress', ownerId: 'new-a', ownerName: '新甲' },
    ] }
    const tree = renderFull({ team, catalog, sessionId: 'm11-epoch', expanded: true, useSessions: (sel) => sel({ byId: summaries }), now: NOW, roundEpoch: { epochTime: E, seq: 1 } })
    check('23-5：端到端渲染 → 只显示新轮 agent [new-a,new-b]',
      agentRowsOf(tree).map((row) => row.props['data-agent-id']), ['new-a', 'new-b'])
  }

  // ── 形状 2：重启模拟（内存清零）→ 纪元从 localStorage 恢复 → 轮起点仍正确 ──
  {
    const E = T0 + HOUR
    const SCOPE = 'm11-restart'
    const catalog = [
      { id: 'old-a', createdAt: T0, mode: 'continuable', name: '旧甲' },
      { id: 'old-b', createdAt: T0 + 10 * 1000, mode: 'continuable', name: '旧乙' },
      { id: 'new-a', createdAt: E + 5000, mode: 'continuable', name: '新甲' },
      { id: 'new-b', createdAt: E + 15000, mode: 'continuable', name: '新乙' },
    ]
    const NOW = T0 + 3 * HOUR
    const storage = makeStorage()
    // 重启前：投影给了纪元 → 写盘
    const pre = loadClient(storage)
    const preEpoch = pre.__test.resolveConfirmEpoch({ epochTime: E, seq: 3 }, SCOPE)
    check('23-6：重启前投影纪元生效', preEpoch, { epochTime: E, seq: 3 })
    ok('23-7：纪元已落 localStorage（tp-confirm-epoch:<scope>）',
      typeof storage.getItem(CONFIRM_EPOCH_PREFIX + SCOPE) === 'string')
    // 重启：全新模块（内存清零）+ 共享同一 localStorage + 投影未加载(undefined)
    const post = loadClient(storage)
    const restored = post.__test.resolveConfirmEpoch(undefined, SCOPE)
    check('23-8：重启后从 localStorage 恢复纪元', restored, { epochTime: E, seq: 3 })
    const disp = post.__test.displayBatchesOf(post.__test.batchesOf(catalog), {}, NOW, SCOPE, { epoch: restored })
    check('23-9：重启后纪元恢复 → 轮起点仍正确（清空替换 [new-a,new-b]）', idsOf(disp), ['new-a', 'new-b'])
    // 多次确认取最近一次：持久里已有更晚纪元 → 生效值取更晚者
    const later = { epochTime: E + 2 * HOUR, seq: 9 }
    storage.setItem(CONFIRM_EPOCH_PREFIX + SCOPE, JSON.stringify(later))
    const merged = post.__test.resolveConfirmEpoch({ epochTime: E, seq: 3 }, SCOPE)
    check('23-10：投影纪元较早 + 持久纪元较晚 → 取更晚（多次确认取最近一次）', merged, later)
  }

  // ── 形状 3：无纪元 + lastEvent 命中 → 时间链兜底（lastEvent 盖过重置的 settledMs）──
  {
    const NOW = T0 + 3 * HOUR
    const catalog = [
      { id: 'a1', createdAt: T0, mode: 'continuable', name: 'A甲' },
      { id: 'a2', createdAt: T0 + 10 * 1000, mode: 'continuable', name: 'A乙' },
      { id: 'a3', createdAt: T0 + 2 * HOUR, mode: 'continuable', name: 'B甲' },
      { id: 'a4', createdAt: T0 + 2 * HOUR + 10 * 1000, mode: 'continuable', name: 'B乙' },
    ]
    // settledMs 全部“被重置”为 5s（now-5s≈NOW，单看会过度链合），但 lastEvent 是真实历史事实。
    const summaries = {
      a1: { projectionValues: { subagentTiming: { settledMs: 5000, lastTurnCompleted: true }, subagentLastEvent: T0 + 5 * MIN } },
      a2: { projectionValues: { subagentTiming: { settledMs: 5000, lastTurnCompleted: true }, subagentLastEvent: T0 + 5 * MIN } },
      a3: { projectionValues: { subagentTiming: { settledMs: 5000, lastTurnCompleted: true }, subagentLastEvent: NOW - 60 * 1000 } },
      a4: { projectionValues: { subagentTiming: { settledMs: 5000, lastTurnCompleted: true }, subagentLastEvent: NOW - 60 * 1000 } },
    }
    const entries = batchesOf(catalog).flat()
    check('23-11：无纪元 + lastEvent 命中 → roundStartIndexOf 按 lastEvent 断链 start=2',
      roundStartIndexOf(entries, summaries, NOW).start, 2)
    check('23-12：无纪元 + lastEvent 命中 → timingResetSuspected 不误判（真实 end 分散）',
      timingResetSuspected(entries, summaries, NOW), false)
    const disp = displayBatchesOf(batchesOf(catalog), summaries, NOW)
    check('23-13：无纪元 + lastEvent 命中 → 显示当前轮 [a3,a4]（lastEvent 盖过重置的 settledMs）', idsOf(disp), ['a3', 'a4'])
    // 对照：去掉 lastEvent 同 settledMs → 重置签名命中，过度链合被降级
    const noLast = {
      a1: summaryTiming({ settledMs: 5000, lastTurnCompleted: true }),
      a2: summaryTiming({ settledMs: 5000, lastTurnCompleted: true }),
      a3: summaryTiming({ settledMs: 5000, lastTurnCompleted: true }),
      a4: summaryTiming({ settledMs: 5000, lastTurnCompleted: true }),
    }
    check('23-14：对照（无 lastEvent、同 settledMs 重置）→ 重置签名命中', timingResetSuspected(entries, noLast, NOW), true)
  }

  // ── 形状 4：无纪元 + 无 lastEvent + settledMs 重置 → M10 判据降级（最新段）──
  {
    const NOW = T0 + 3 * HOUR
    const catalog = [
      { id: 'r1a', createdAt: T0, mode: 'continuable', name: 'A甲' },
      { id: 'r1b', createdAt: T0 + 10 * 1000, mode: 'continuable', name: 'A乙' },
      { id: 'r2a', createdAt: T0 + 2 * HOUR, mode: 'continuable', name: 'B甲' },
      { id: 'r2b', createdAt: T0 + 2 * HOUR + 10 * 1000, mode: 'continuable', name: 'B乙' },
    ]
    const reset = {
      r1a: summaryTiming({ settledMs: 5000, lastTurnCompleted: true }),
      r1b: summaryTiming({ settledMs: 5000, lastTurnCompleted: true }),
      r2a: summaryTiming({ settledMs: 5000, lastTurnCompleted: true }),
      r2b: summaryTiming({ settledMs: 5000, lastTurnCompleted: true }),
    }
    const disp = displayBatchesOf(batchesOf(catalog), reset, NOW)
    check('23-15：无纪元 + 无 lastEvent + settledMs 重置 → M10 降级为最新段 [r2a,r2b]', idsOf(disp), ['r2a', 'r2b'])
  }

  // ── 脏值 / 键 / 边界防御 ──
  {
    check('23-16：confirmEpochKeyOf 缺省作用域 → __global__', confirmEpochKeyOf(''), 'tp-confirm-epoch:__global__')
    check('23-17：confirmEpochKeyOf(s1)', confirmEpochKeyOf('s1'), 'tp-confirm-epoch:s1')
    check('23-18：parseConfirmEpoch 脏值 → null', [
      parseConfirmEpoch(null), parseConfirmEpoch('x'), parseConfirmEpoch('{}'),
      parseConfirmEpoch('{"epochTime":"bad"}'), parseConfirmEpoch('[]'),
    ], [null, null, null, null, null])
    check('23-19：parseConfirmEpoch 合法', parseConfirmEpoch('{"epochTime":123,"seq":1}'), { epochTime: 123, seq: 1 })
    check('23-20：parseConfirmEpoch 缺 seq → seq 归 0', parseConfirmEpoch('{"epochTime":123}'), { epochTime: 123, seq: 0 })
    check('23-21：roundStartByEpoch 空表 → 0', roundStartByEpoch([], 100), 0)
    check('23-22：roundStartByEpoch 全早于纪元 → entries.length', roundStartByEpoch([{ id: 'a', createdAt: 5 }], 100), 1)
    check('23-23：roundStartByEpoch 恰等纪元 → 0', roundStartByEpoch([{ id: 'a', createdAt: 100 }], 100), 0)
    check('23-24：roundStartByEpoch 非数字纪元 → 0', roundStartByEpoch([{ id: 'a', createdAt: 5 }], null), 0)
    check('23-25：lastEventOf 命中', lastEventOf({ a: { projectionValues: { subagentLastEvent: 123 } } }, 'a'), 123)
    check('23-26：lastEventOf 脏值 / 缺失 → undefined', [
      lastEventOf({ a: { projectionValues: { subagentLastEvent: 'x' } } }, 'a'),
      lastEventOf({ a: { projectionValues: {} } }, 'a'),
      lastEventOf(null, 'a'),
    ], [undefined, undefined, undefined])
    // localStorage 不可用 → resolveConfirmEpoch 静默（不抛错）
    const noStore = loadClient(undefined)
    let threw = false; let v = null
    try { v = noStore.__test.resolveConfirmEpoch(undefined, 'x') } catch { threw = true }
    check('23-27：无 localStorage → resolveConfirmEpoch 静默不抛错', [threw, v], [false, null])
  }

  // ── R2（V11 报告 A6/A7）：旧投影不得回写覆盖更晚持久纪元 ──
  // 时序：重启后投影还没追上（值较旧）+ 持久值较新 → 读取应返回更晚的持久值，
  // 且**不得**把持久值回写覆盖成投影里的旧纪元。四组分别钉住：旧投影保留持久、
  // 新投影落盘、同刻 seq 取大、无持久时落盘。
  {
    const SCOPE = 'r2-stale-projection'
    const storage = makeStorage()
    const c = loadClient(storage)
    // A6：持久较新 E5000 + 投影较旧 E1000
    storage.setItem(CONFIRM_EPOCH_PREFIX + SCOPE, JSON.stringify({ epochTime: 5000, seq: 1 }))
    const a6 = c.__test.resolveConfirmEpoch({ epochTime: 1000, seq: 1 }, SCOPE)
    check('R2-A6：投影旧(E1000)+持久新(E5000) → 返回更晚的持久值 E5000', a6, { epochTime: 5000, seq: 1 })
    check('R2-A6：旧投影不得回写覆盖持久（localStorage 仍 E5000）', c.__test.readConfirmEpoch(SCOPE), { epochTime: 5000, seq: 1 })
    // A7：再次解析仍取 E5000（不被上一次回写拉回 E1000）
    const a7 = c.__test.resolveConfirmEpoch({ epochTime: 1000, seq: 1 }, SCOPE)
    check('R2-A7：二次解析仍返回 E5000（不回退 E1000）', a7, { epochTime: 5000, seq: 1 })
    check('R2-A7：二次解析后持久仍 E5000', c.__test.readConfirmEpoch(SCOPE), { epochTime: 5000, seq: 1 })
  }
  {
    const SCOPE = 'r2-newer-projection'
    const storage = makeStorage()
    const c = loadClient(storage)
    // 投影更新（E6000）+ 持久旧（E1000）→ 应落盘 E6000 并返回 E6000
    storage.setItem(CONFIRM_EPOCH_PREFIX + SCOPE, JSON.stringify({ epochTime: 1000, seq: 1 }))
    const r = c.__test.resolveConfirmEpoch({ epochTime: 6000, seq: 2 }, SCOPE)
    check('R2：投影新(E6000)+持久旧(E1000) → 返回 E6000', r, { epochTime: 6000, seq: 2 })
    check('R2：投影更新时落盘 E6000', c.__test.readConfirmEpoch(SCOPE), { epochTime: 6000, seq: 2 })
  }
  {
    const SCOPE = 'r2-same-time-seq'
    const storage = makeStorage()
    const c = loadClient(storage)
    // 同刻不同 seq：投影 seq 更大 → 落盘且取 seq 大
    storage.setItem(CONFIRM_EPOCH_PREFIX + SCOPE, JSON.stringify({ epochTime: 7000, seq: 5 }))
    const up = c.__test.resolveConfirmEpoch({ epochTime: 7000, seq: 9 }, SCOPE)
    check('R2：同刻 seq 9>5 → 取 seq 大(9) 并落盘', [up, c.__test.readConfirmEpoch(SCOPE)], [{ epochTime: 7000, seq: 9 }, { epochTime: 7000, seq: 9 }])
    // 同刻不同 seq：投影 seq 更小 → 保留持久 seq(9)，不覆盖，仍取 seq 大
    const down = c.__test.resolveConfirmEpoch({ epochTime: 7000, seq: 3 }, SCOPE)
    check('R2：同刻 seq 3<9 → 取持久 seq 大(9)、不覆盖持久', [down, c.__test.readConfirmEpoch(SCOPE)], [{ epochTime: 7000, seq: 9 }, { epochTime: 7000, seq: 9 }])
  }
  {
    const SCOPE = 'r2-no-stored'
    const storage = makeStorage()
    const c = loadClient(storage)
    // 无持久值 → 投影落盘并返回（首次写盘路径保持）
    const r = c.__test.resolveConfirmEpoch({ epochTime: 8000, seq: 1 }, SCOPE)
    check('R2：无持久值时投影落盘并返回', [r, c.__test.readConfirmEpoch(SCOPE)], [{ epochTime: 8000, seq: 1 }, { epochTime: 8000, seq: 1 }])
  }
}

// ── [24] M13：串行/不派发等决策写纪元 → 面板确实清空旧轮（gate 纪元 + client 投影合龙）──
//
// 用户实测「串行点选不清空」的修复在客户端侧的合龙验证：gate.recordDecisionEpoch 在
// 「串行 / 不派发」决策时写纪元（不需要同意并发）→ 该纪元经 resolveConfirmEpoch 生效 →
// displayBatchesOf 以纪元为主判据（roundStartByEpoch），把纪元之前的旧轮 agent 全部清出。
console.log('')
console.log('[24] M13：串行决策写纪元 → 面板清空旧轮（gate 纪元 + client roundStartByEpoch 合龙）')
{
  const gate = await import('../lib/gate.mjs')
  const { displayBatchesOf, batchesOf } = mod.__test
  const idsOf = (entries) => entries.map((entry) => entry.id)
  const MIN = 60000
  const HOUR = 3600000
  const T0 = 1700000000000
  const ANSWER_AT = T0 + HOUR // 用户在卡上点选「串行」的时刻
  const summaryTiming = () => ({ projectionValues: { subagentTiming: { settledMs: 5000, lastTurnCompleted: true } } })
  // 34 个「全天旧轮」agent（全部创建于决策之前）+ 决策后的新 agent
  const oldAgents = []
  for (let index = 0; index < 34; index += 1) {
    oldAgents.push({ id: 'old-' + index, createdAt: T0 + index * MIN, mode: 'continuable', name: '旧' + index })
  }
  const newAgents = [{ id: 'new-a', createdAt: ANSWER_AT + 5000, mode: 'continuable', name: '新甲' }]
  const catalog = [...oldAgents, ...newAgents]
  const summaries = {}
  for (const entry of catalog) summaries[entry.id] = summaryTiming()
  const NOW = T0 + 3 * HOUR

  // 场景 A：用户点「串行」（answered，但 concurrencyApproved=false）→ 只写纪元、不解锁闸
  gate.resetConcurrencyConfirmation()
  const fakeNow = ANSWER_AT
  const dispose = gate.installConcurrencyGate({ on() { return () => {} }, logger: { warn() {} } }, { now: () => fakeNow })
  const agent = { session: { id: 'm13-client' } }
  gate.recordDecisionEpoch(agent) // 对应 tools.mjs 在 answered===true 时的独立调用
  const epoch = gate.readConfirmationEpoch(agent)
  check('24-1：串行决策写入纪元（epochTime=点选时刻）', epoch, { epochTime: ANSWER_AT, seq: 1 })
  check('24-2：串行决策不解锁闸（concurrencyApproved=false 语义保持）', gate.isConcurrencyConfirmed(agent), false)
  // 纪元经 client 合龙 → displayBatchesOf 清空旧轮，只留新轮
  const disp = displayBatchesOf(batchesOf(catalog), summaries, NOW, 'm13-client', { epoch })
  check('24-3：串行点选后 → 面板清空旧轮（34 个旧 agent 全部退出，只剩新轮）', idsOf(disp), ['new-a'])
  // 端到端渲染只显示新轮
  const tree = renderFull({ team: { enabled: true, tasks: [] }, catalog, sessionId: 'm13-client', expanded: true, useSessions: (sel) => sel({ byId: summaries }), now: NOW, roundEpoch: epoch })
  check('24-4：端到端渲染 → 只显示新轮 agent', agentRowsOf(tree).map((row) => row.props['data-agent-id']), ['new-a'])
  dispose()
  gate.resetConcurrencyConfirmation()

  // 场景 B：点选「不派发」同样写纪元 → 旧 agent 全清（此时无新 agent → 面板空）
  gate.resetConcurrencyConfirmation()
  const dispose2 = gate.installConcurrencyGate({ on() { return () => {} }, logger: { warn() {} } }, { now: () => ANSWER_AT })
  const agent2 = { session: { id: 'm13-none' } }
  gate.recordDecisionEpoch(agent2)
  const epoch2 = gate.readConfirmationEpoch(agent2)
  const emptyDisp = displayBatchesOf(batchesOf(oldAgents), summaries, NOW, 'm13-none', { epoch: epoch2 })
  check('24-5：不派发决策后（尚无新 agent）→ 面板清空（旧轮全退出）', idsOf(emptyDisp), [])
  dispose2()
  gate.resetConcurrencyConfirmation()

  // 场景 C（对照 + 优先级）：有纪元时 lastEvent / settledMs 兜底不得把旧轮拉回显示 ——
  //   即便 summaries 里 lastEvent 指向旧轮（时间链可能过度链合），纪元主判据优先级最高，
  //   仍严格以 roundStartByEpoch 清空旧轮。
  const summariesWithLastEvent = {}
  for (const entry of catalog) {
    summariesWithLastEvent[entry.id] = { projectionValues: { subagentTiming: { settledMs: 5000, lastTurnCompleted: true }, subagentLastEvent: NOW - 60 * 1000 } }
  }
  const dispPriority = displayBatchesOf(batchesOf(catalog), summariesWithLastEvent, NOW, 'm13-priority', { epoch })
  check('24-6：有纪元时 lastEvent 兜底不干扰（仍只显示新轮，旧轮不回流）', idsOf(dispPriority), ['new-a'])
}

// ── [R1] V11 报告 R1：subagentRoundEpoch view 引用稳定（对象型 view 复用引用）──
//
// 框架契约：宿主 SessionProjectionRegistry 用 Object.is 比较 view 前后值，引用不变
// 才抑制重复发布。修复前 readConfirmationEpochByKey 每次 clone 新对象 → 纪元不变
// 时每个 committed event 仍多发布一帧（V11 实测 10 事件 = 10 次，应 0）。断言钉住：
// ① 纪元不变 → 多次读取同一引用；② 纪元变化 → 换新引用；③ 投影 drive 纪元不变+N
// 事件 → 额外发布 0；④ 512 FIFO 清出的 key 快照一并清理（复用陈旧引用即失败）。
console.log('\n[R1] 确认纪元投影 view 引用稳定（V11 R1）')
{
  const gate = await import('../lib/gate.mjs')
  const projection = await import('../lib/projection.mjs')
  let fakeNow = 1000
  gate.resetConcurrencyConfirmation()
  const disposeGate = gate.installConcurrencyGate(
    { on() { return () => {} }, logger: { warn() {} } },
    { now: () => fakeNow },
  )
  // W7-001：每次运行唯一会话键（pid + 时间 + 随机）——同一 DSH_TP_HOME 连跑两遍
  // 不会命中上一轮残留的磁盘纪元（epochs.jsonl 跨进程），R1 断言可重复。
  const R1_KEY = 'r1-ref-' + process.pid + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8)
  const R1_DRIVE_KEY = R1_KEY + '-drive'
  const R1_CAP_PREFIX = R1_KEY + '-cap'
  const agent = { session: { id: R1_KEY } }
  gate.markConcurrencyConfirmed(agent, 2)
  const s1 = gate.readConfirmationEpochByKey(R1_KEY)
  const s2 = gate.readConfirmationEpochByKey(R1_KEY)
  check('R1：纪元不变 → 两次读取同一对象引用（Object.is）', Object.is(s1, s2), true)
  check('R1：引用值正确 {epochTime:1000, seq:1}', s1, { epochTime: 1000, seq: 1 })
  // 同刻重复确认（纪元未变）→ 引用仍稳定
  gate.markConcurrencyConfirmed(agent, 3)
  const s3 = gate.readConfirmationEpochByKey(R1_KEY)
  check('R1：同刻重复确认（纪元未变）→ 仍同一引用', [Object.is(s3, s1), s3], [true, { epochTime: 1000, seq: 1 }])
  // 纪元变化 → 换新引用
  fakeNow = 2000
  gate.markConcurrencyConfirmed(agent, 2)
  const s4 = gate.readConfirmationEpochByKey(R1_KEY)
  check('R1：纪元变化 → 换新引用（Object.is=false）', Object.is(s4, s1), false)
  check('R1：纪元变化 → 新引用值 {epochTime:2000, seq:2}', s4, { epochTime: 2000, seq: 2 })
  const s5 = gate.readConfirmationEpochByKey(R1_KEY)
  check('R1：换新后再次读取引用稳定', Object.is(s5, s4), true)
  // 单会话 reset → 纪元清除
  gate.resetConcurrencyConfirmation(agent)
  check('R1：单会话 reset → 纪元 undefined', gate.readConfirmationEpochByKey(R1_KEY), undefined)

  check('R1：会话键每次运行唯一（W7-001：不再用固定 r1-ref）',
    R1_KEY !== 'r1-ref' && R1_KEY.startsWith('r1-ref-') && R1_KEY.includes(String(process.pid)), true)

  // 投影 drive：纪元不变 + N 事件 → 额外发布 0（引用稳定抑制发布）
  const registered = []
  const injectCtx = {
    inject(deps, cb) {
      const scope = {
        get(service) {
          if (service !== 'sessionProjections') return undefined
          return { async register(def) { registered.push(def); return { async dispose() {} } } }
        },
      }
      return cb(scope)
    },
    logger: { warn() {}, debug() {} },
  }
  projection.installProgressProjections(injectCtx)
  await new Promise((resolve) => setTimeout(resolve, 20))
  // 【变更 P2/v11】注册清单 2→3（末尾追加 ledgerSnapshot；前序顺序不变）。
  check('R1：注册 roundEpoch 投影（首定义；BIP3 追加 settleFacts 摘要投影）', registered.map((d) => d.key), ['subagentRoundEpoch', 'subagentLastEvent', 'subagentLedgerSnapshot', 'subagentSettleFacts'])
  const epochDef = registered[0]
  fakeNow = 5000
  gate.markConcurrencyConfirmed({ session: { id: R1_DRIVE_KEY } }, 2)
  const SENTINEL = Symbol('none')
  let last = SENTINEL
  let publishes = 0
  const drive = (state) => {
    const parsed = epochDef.wire.viewSchema.parse(epochDef.wire.view(state))
    if (!Object.is(parsed, last)) { last = parsed; publishes += 1 }
    return parsed
  }
  let st = epochDef.init({ id: R1_DRIVE_KEY })
  drive(st) // 首帧
  check('R1：首帧发布 1 次', publishes, 1)
  for (let i = 0; i < 10; i += 1) { st = epochDef.apply(st, { time: i }); drive(st) }
  check('R1：纪元不变 + 10 事件 → 额外发布 0 次（总仍 1）', publishes, 1)
  // 纪元变化 → 发布 1 次（总 2）
  fakeNow = 6000
  gate.markConcurrencyConfirmed({ session: { id: R1_DRIVE_KEY } }, 2)
  drive(epochDef.apply(st, { time: 99 }))
  check('R1：纪元变化 → 发布 1 次（总 2）', publishes, 2)
  const v1 = epochDef.wire.view({ sessionId: R1_DRIVE_KEY, tick: 0 })
  const v2 = epochDef.wire.view({ sessionId: R1_DRIVE_KEY, tick: 7 })
  check('R1：纪元不变时 view 两次同一引用', Object.is(v1, v2), true)
  check('R1：未确认会话 view → null', epochDef.wire.view({ sessionId: 'never-x', tick: 0 }), null)

  // 512 FIFO：被淘汰 key 的快照一并清理（否则重新确认同刻同 seq 会复用陈旧引用）
  gate.resetConcurrencyConfirmation()
  fakeNow = 5000
  gate.markConcurrencyConfirmed({ session: { id: R1_CAP_PREFIX + '0' } }, 1)
  const cap0Snap = gate.readConfirmationEpochByKey(R1_CAP_PREFIX + '0')
  check('R1-FIFO：cap0 初始快照 {epochTime:5000, seq:1}', cap0Snap, { epochTime: 5000, seq: 1 })
  // 插入 cap1..cap512 使最旧 cap0 被 FIFO 淘汰；期间**不读 cap0**（读会触发防御性清快照，
  // 破坏「快照随 FIFO 清出」的判别力）。
  for (let i = 1; i <= 512; i += 1) gate.markConcurrencyConfirmed({ session: { id: R1_CAP_PREFIX + i } }, 1)
  // 重新确认 cap0（同刻同 seq）：若 FIFO 未清其快照 → 复用旧引用（Object.is=true 失败）；
  // 清理后应是全新引用。
  gate.markConcurrencyConfirmed({ session: { id: R1_CAP_PREFIX + '0' } }, 1)
  const cap0Snap2 = gate.readConfirmationEpochByKey(R1_CAP_PREFIX + '0')
  check('R1-FIFO：FIFO 清出的 key 快照已清理 → 重新确认得新引用（不复用陈旧快照）', Object.is(cap0Snap2, cap0Snap), false)
  check('R1-FIFO：重新确认值正确 {epochTime:5000, seq:1}', cap0Snap2, { epochTime: 5000, seq: 1 })
  check('R1-FIFO：最新 cap512 仍在（表容量上限仍生效）', gate.readConfirmationEpochByKey(R1_CAP_PREFIX + '512'), { epochTime: 5000, seq: 1 })
  disposeGate()
  gate.resetConcurrencyConfirmation()
}

// ── [N3] v10 SEC-B-01：同轮改选撤销授权（gate 层 + 面板合龙视角）──
//
// SEC-B-01（仲裁 ARB-P3-05）行为闭环的客户端侧视角：撤销（revokeConcurrencyConfirmation）
// 只删授权（confirmedSessions），不动 M13 决策纪元（confirmationEpochs）—— 因此「同轮先确认
// 并发 N 路、再改选串行」后面板照常按纪元清空旧轮（纪元保留），而闸对第 2 路恢复拦截（授权已撤）。
// 两个可观测后果合龙验证：纪元仍在（面板逻辑可用）+ 授权消失（闸拦第 2 路）。
console.log('')
console.log('[N3] SEC-B-01：撤销只删授权不清纪元（闸拦截 + 面板纪元并存合龙）')
{
  const gate = await import('../lib/gate.mjs')
  const { displayBatchesOf, batchesOf } = mod.__test
  const MIN = 60000
  const T0 = 1700000000000
  const ANSWER_AT = T0 + 3600000
  const oldAgents = []
  for (let index = 0; index < 5; index += 1) {
    oldAgents.push({ id: 'old-' + index, createdAt: T0 + index * MIN, mode: 'continuable', name: '旧' + index })
  }
  const newAgents = [{ id: 'new-a', createdAt: ANSWER_AT + 5000, mode: 'continuable', name: '新甲' }]
  const catalog = [...oldAgents, ...newAgents]
  const summaries = {}
  for (const entry of catalog) summaries[entry.id] = { projectionValues: { subagentTiming: { settledMs: 5000, lastTurnCompleted: true } } }
  const NOW = T0 + 3 * 3600000

  gate.resetConcurrencyConfirmation()
  const byEvent = new Map()
  const gateCtx = {
    on(event, listener) { if (!byEvent.has(event)) byEvent.set(event, []); byEvent.get(event).push(listener); return () => {} },
    emit(event, ...payload) { for (const l of [...(byEvent.get(event) ?? [])]) l(...payload) },
    logger: { warn() {}, debug() {} },
  }
  const dispatch = (a) => gate.installConcurrencyGate(gateCtx, { now: () => ANSWER_AT })
  void dispatch
  const dispose = gate.installConcurrencyGate(gateCtx, { now: () => ANSWER_AT })
  const gateFn = () => (byEvent.get('tools/execute') ?? [])[0]
  const agent = { session: { id: 'n3-client' } }
  // ① 同轮先确认并发 2 路（tools.mjs 的 markConcurrencyConfirmed 等价调用）
  gate.markConcurrencyConfirmed(agent, 2)
  const first = { started: false, message: '' }
  try {
    await gateFn()({ name: 'subagent', agent, arguments: {} }, async () => { first.started = true; return 'ok' })
  } catch (error) { first.message = error?.message ?? String(error) }
  check('N3-1：已确认 N=2 → 第 1 路放行', first.started, true)
  // ② 撤销（对应 tools.mjs：answered && !concurrencyApproved → revoke）—— 纪元保留
  const epochBefore = gate.readConfirmationEpoch(agent)
  check('N3-2：撤销返回 true（确有授权被撤）', gate.revokeConcurrencyConfirmation(agent), true)
  check('N3-3：撤销后授权清空', gate.isConcurrencyConfirmed(agent), false)
  check('N3-4：撤销保留决策纪元（面板判据不丢，M13 职责并存）', gate.readConfirmationEpoch(agent), epochBefore)
  // ③ 面板合龙：纪元仍在 → 旧轮照常清出（撤销不影响面板行为）
  const disp = displayBatchesOf(batchesOf(catalog), summaries, NOW, 'n3-client', { epoch: gate.readConfirmationEpoch(agent) })
  check('N3-5：撤销后面板仍按纪元清空旧轮（只剩新轮）', disp.map((entry) => entry.id), ['new-a'])
  // ④ 闸侧：第 2 路恢复拦截（授权已撤、本轮已有 1 个在跑 run）
  // 重新确认 N=2 → 起 1 个仍在跑的 run（emit start 不 emit end，在跑 1 < N 2 放行）
  // → 撤销授权 → 此时「第 2 路」派发：未确认 + 在跑 1 ≥ 1 → 必拦（撤销生效的铁证：
  //   若撤销没删授权，闸会按 N=2 判「在跑 1 < 2」放行）。
  gate.markConcurrencyConfirmed(agent, 2)
  const second = { started: false }
  try {
    await gateFn()({ name: 'subagent', agent, arguments: {} }, async () => {
      for (const l of byEvent.get('subagent/start') ?? []) l({ runId: 'n3-run', parentSessionId: agent.session.id, id: 'child-n3', local: true })
      second.started = true
      return 'ok'
    })
  } catch { /* 起第 1 路：已确认，不应拦 */ }
  check('N3-6a：重新确认后起在跑 run 放行', second.started, true)
  check('N3-6b：撤销前闸确有授权（limit=2）', gate.confirmedConcurrencyLimit(agent), 2)
  gate.revokeConcurrencyConfirmation(agent)
  const third = { started: false }
  try {
    await gateFn()({ name: 'subagent', agent, arguments: {} }, async () => { third.started = true; return 'ok' })
  } catch { /* 第 2 路被拦（撤销生效） */ }
  check('N3-6：撤销后第 2 路被拦（若按旧授权 N=2 判「在跑 1 < 2」则放行——撤销删授权的铁证）', third.started, false)
  dispose()
  gate.resetConcurrencyConfirmation()
}

// ── [P2] v11 磁盘事实源：台账落盘→读回→重建 + 投影断链兜底 + 脏值降级（任务-52）──
//
// P2 目标：把「纪元 / 派发事件」落成磁盘事实（epochs.jsonl + ledger.jsonl），面板读源
// 改成「投影 > 磁盘 > localStorage」三层，投影断链（本次实测 MISSING）时用磁盘台账
// 重建派遣行——重启 / 刷新后不再依赖运行时内存单点。本节在 test-client 侧闭环：
//   ① gate 真落盘 + 全新 gate 实例（模拟重启、内存清零）读回 → client 规整并渲染；
//   ② catalog（sessionProjections）断链为 null 时，磁盘台账兜底显示正确（主轨优先）；
//   ③ 磁盘脏值 / 损坏 JSON 静默降级（不抛错，只丢坏行）；
//   ④ 三层合并 resolveConfirmEpoch（投影 > 磁盘 > localStorage，绝不回退）。
// DSH_TP_HOME 重定向到临时目录，绝不写真实 ~/.dsh。
console.log('\n[P2] 磁盘事实源：台账落盘→读回→重建 + 投影断链兜底 + 脏值降级')
{
  const fs = await import('node:fs')
  const os = await import('node:os')
  const path = await import('node:path')
  const {
    ledgerAgentsOf, ledgerEpochOf, normalizeLedgerSnapshot,
    resolveConfirmEpoch, readConfirmEpoch,
  } = mod.__test

  // ── 重定向落盘根 + 全新 client 实例（模拟宿主重启后模块内存清零）──
  const savedHome = process.env.DSH_TP_HOME
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'p2-client-'))
  process.env.DSH_TP_HOME = home
  const sessionDir = (key) => path.join(home, '.dsh', 'team-preflight', 'sessions', encodeURIComponent(key))
  const makeStorage = () => makeStorageShared()
  const loadClient = (storage) => {
    let sp = null
    const win = { __ModuleLoader__: { load(i) { sp = i } } }
    if (storage !== undefined) win.localStorage = storage
    new Function('window', source)(win)
    return sp.factory(requireFn)
  }
  const makeGateCtx = () => makeGateCtxShared()
  const PLAN = [{ content: '计划', status: 'pending' }]

  try {
    const T0 = 1700000000000
    const SID = 'p2-disk-rebuild'

    // ═══ ① 台账落盘（gate 真写盘）→ 全新实例读回（模拟重启重建）═══
    const gateW = await import('../lib/gate.mjs?p2-writer')
    const ctxW = makeGateCtx()
    const disposeW = gateW.installConcurrencyGate(ctxW, { now: () => T0 })
    ctxW.emit('subagent/start', { runId: 'run-1', parentSessionId: SID, id: 'child-a', name: '甲代理', provider: 'deepseek' })
    ctxW.emit('subagent/start', { runId: 'run-2', parentSessionId: SID, id: 'child-b', name: '乙代理', provider: 'deepseek' })
    ctxW.emit('subagent/end', { runId: 'run-1', parentSessionId: SID, id: 'child-a', stopReason: 'completed' })
    gateW.markConcurrencyConfirmed({ session: { id: SID } }, 2)
    disposeW()
    ok('P2a-0：ledger.jsonl / epochs.jsonl 已落盘',
      fs.existsSync(path.join(sessionDir(SID), 'ledger.jsonl'))
      && fs.existsSync(path.join(sessionDir(SID), 'epochs.jsonl')))

    // 全新 gate 实例（模块内存清零）→ 只能从磁盘重建
    const gateR = await import('../lib/gate.mjs?p2-reader')
    const snap = gateR.readLedgerSnapshotByKey(SID)
    ok('P2a-1：重启后从磁盘重建台账快照（非 null）', snap !== null)
    check('P2a-2：重建 agents 条数 = 2', snap?.agents?.length, 2)
    check('P2a-3：重建行 id/name/status（end→completed、未 end→running）',
      (snap?.agents ?? []).map((r) => [r.id, r.name, r.status]),
      [['child-a', '甲代理', 'completed'], ['child-b', '乙代理', 'running']])
    check('P2a-4：快照内嵌确认纪元（confirm 事件落盘，重启后跨进程读回）', snap?.epoch, { epochTime: T0, seq: 1 })
    check('P2a-5：无新事实两次读同一冻结对象（引用稳定）', Object.is(gateR.readLedgerSnapshotByKey(SID), snap), true)

    const rows = ledgerAgentsOf(snap)
    check('P2a-6：client 把磁盘快照规整为 catalog 行（按 createdAt 升序）', rows.map((r) => r.id), ['child-a', 'child-b'])
    check('P2a-7：ledgerEpochOf 取快照内嵌纪元', ledgerEpochOf(snap), { epochTime: T0, seq: 1 })

    // ═══ ② 投影断链（mock 无 sessionProjections / catalog=null）→ 磁盘兜底 ═══
    const now = T0 + 60000
    const treeFallback = renderFull({ todos: PLAN, team: null, catalog: null, ledger: snap, expanded: true, now })
    check('P2b-1：catalog 断链 + 有台账 → 面板从磁盘台账重建派遣行',
      agentRowsOf(treeFallback).map((r) => r.props['data-agent-id']), ['child-a', 'child-b'])
    const fbText = collectText(sectionOf(treeFallback, 'agents')).join('|')
    ok('P2b-2：兜底行渲染出代理名（甲代理/乙代理）', fbText.includes('甲代理') && fbText.includes('乙代理'))
    // 对照：无台账 + catalog 断链 → agents 节空状态（证明显示确来自磁盘兜底）
    const treeNoFallback = renderFull({ todos: PLAN, team: null, catalog: null, ledger: undefined, expanded: true, now })
    check('P2b-3：无台账 + catalog 断链 → agents 节空状态（显示来自磁盘兜底）',
      emptyRowOf(treeNoFallback, 'agents')?.props?.['data-empty'], 'true')
    // 主轨优先：catalog 有数据时不走台账
    const treeMain = renderFull({ todos: PLAN, team: null, expanded: true, now, ledger: snap,
      catalog: [{ id: 'cat-only', createdAt: now - 1000, mode: 'continuable', name: '官方目录甲' }] })
    check('P2b-4：catalog 主轨优先（有官方目录时不走台账）',
      agentRowsOf(treeMain).map((r) => r.props['data-agent-id']), ['cat-only'])

    // ═══ ③ 磁盘脏值 / 损坏 JSON 静默降级 ═══
    check('P2c-1：ledgerAgentsOf 非对象/数组/无 agents → []', [
      ledgerAgentsOf(null), ledgerAgentsOf('x'), ledgerAgentsOf([]), ledgerAgentsOf({ agents: 'bad' }),
    ], [[], [], [], []])
    const dirtyRows = { agents: [
      { id: '', createdAt: 1 },          // 空 id → 丢
      { id: 'ok-a', createdAt: 'bad' },  // createdAt 非数 → 丢
      null, [], 42,                      // 脏元素 → 丢
      { id: 'ok-b' },                    // 缺 createdAt → 丢
      { id: 'ok-c', createdAt: 5 },      // 保留：name→id、mode→unknown
    ] }
    check('P2c-2：ledgerAgentsOf 只留 id+createdAt 合法行，name/mode 兜底',
      ledgerAgentsOf(dirtyRows), [{ id: 'ok-c', name: 'ok-c', mode: 'unknown', createdAt: 5 }])
    check('P2c-3：ledgerEpochOf 脏值 → null', [
      ledgerEpochOf(null), ledgerEpochOf({ epoch: 'x' }),
      ledgerEpochOf({ epoch: { epochTime: 'bad' } }), ledgerEpochOf({ epoch: { epochTime: Number.NaN } }),
    ], [null, null, null, null])
    check('P2c-4：normalizeLedgerSnapshot 非对象 → null', [
      normalizeLedgerSnapshot(undefined), normalizeLedgerSnapshot([]), normalizeLedgerSnapshot('x'),
    ], [null, null, null])

    // 半好半坏的磁盘文件 → gate 静默跳过坏行，只重建好行
    const SIDC = 'p2-corrupt'
    fs.mkdirSync(sessionDir(SIDC), { recursive: true })
    fs.writeFileSync(path.join(sessionDir(SIDC), 'ledger.jsonl'), [
      JSON.stringify({ kind: 'start', agentId: 'cx', runId: 'rx', name: '腐甲', createdAt: 100, sessionKey: SIDC }),
      'not-json-at-all',
      '[]',
      JSON.stringify({ kind: 'start', agentId: 'bad-no-created' }),   // 缺 createdAt → 丢
      JSON.stringify({ kind: 'end', runId: 'orphan', endedAt: 200 }), // 孤儿 end → 丢
      '',
    ].join('\n'), 'utf8')
    fs.writeFileSync(path.join(sessionDir(SIDC), 'epochs.jsonl'), [
      JSON.stringify({ kind: 'confirm', epochTime: 100, seq: 1, sessionKey: SIDC }),
      JSON.stringify({ kind: 'revoke', epochTime: 100, seq: 1, sessionKey: SIDC }), // revoke 不推进展示纪元
      'garbage-line',
      JSON.stringify({ kind: 'decision', epochTime: 300, seq: 2, sessionKey: SIDC }),
    ].join('\n'), 'utf8')
    const gateC = await import('../lib/gate.mjs?p2-corrupt')
    let corruptThrew = false
    let corruptSnap = null
    try { corruptSnap = gateC.readLedgerSnapshotByKey(SIDC) } catch { corruptThrew = true }
    check('P2c-5：磁盘损坏 → 读盘静默不抛错', corruptThrew, false)
    check('P2c-6：只重建合法行（坏行 / 孤儿 end 丢弃）',
      (corruptSnap?.agents ?? []).map((r) => [r.id, r.name, r.status]), [['cx', '腐甲', 'running']])
    check('P2c-7：坏纪元行跳过，取 confirm/decision 中最晚纪元', corruptSnap?.epoch, { epochTime: 300, seq: 2 })

    // 整份损坏 + 无纪元 → 快照 null（静默）
    const SIDD = 'p2-corrupt-all'
    fs.mkdirSync(sessionDir(SIDD), { recursive: true })
    fs.writeFileSync(path.join(sessionDir(SIDD), 'ledger.jsonl'), '{{{{ not json\n[[[\n', 'utf8')
    const gateD = await import('../lib/gate.mjs?p2-corrupt-all')
    let dThrew = false
    let dSnap = null
    try { dSnap = gateD.readLedgerSnapshotByKey(SIDD) } catch { dThrew = true }
    check('P2c-8：整份 disk 台账损坏 → 快照 null（静默）', [dThrew, dSnap], [false, null])
    check('P2c-9：无 epochs 文件 → readConfirmationEpochFromDisk undefined',
      gateD.readConfirmationEpochFromDisk(SIDD), undefined)

    // ═══ ④ 三层合并 resolveConfirmEpoch（投影 > 磁盘 > localStorage）═══
    const storage = makeStorage()
    const cli = loadClient(storage)
    const SCOPE = 'p2-three-layer'
    check('P2d-1：投影 null + 磁盘纪元 → 取磁盘',
      cli.__test.resolveConfirmEpoch(null, SCOPE, { epochTime: 2000, seq: 2 }), { epochTime: 2000, seq: 2 })
    check('P2d-2：投影较旧(E1000) + 磁盘较新(E3000) → 取磁盘 E3000',
      cli.__test.resolveConfirmEpoch({ epochTime: 1000, seq: 1 }, SCOPE, { epochTime: 3000, seq: 1 }), { epochTime: 3000, seq: 1 })
    const merged = cli.__test.resolveConfirmEpoch({ epochTime: 5000, seq: 1 }, SCOPE, { epochTime: 3000, seq: 1 })
    check('P2d-3：投影较新(E5000) > 磁盘(E3000) → 取投影并落盘',
      [merged, cli.__test.readConfirmEpoch(SCOPE)], [{ epochTime: 5000, seq: 1 }, { epochTime: 5000, seq: 1 }])
    const kept = cli.__test.resolveConfirmEpoch({ epochTime: 4000, seq: 1 }, SCOPE, { epochTime: 4500, seq: 1 })
    check('P2d-4：磁盘/投影都旧于持久(E5000) → 保留持久不回退',
      [kept, cli.__test.readConfirmEpoch(SCOPE)], [{ epochTime: 5000, seq: 1 }, { epochTime: 5000, seq: 1 }])
    check('P2d-5：两参调用（无磁盘层）行为不变（向后兼容）',
      cli.__test.resolveConfirmEpoch({ epochTime: 6000, seq: 1 }, SCOPE), { epochTime: 6000, seq: 1 })
  } finally {
    if (savedHome === undefined) delete process.env.DSH_TP_HOME
    else process.env.DSH_TP_HOME = savedHome
    try { fs.rmSync(home, { recursive: true, force: true }) } catch { /* 清理失败无害 */ }
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// [W1-批次1] client.js 修复批次 1 断言（A-01 / A-18 / A-20 / A-21 / A-23）
//
// ⚠ 结构性教训（仲裁定谳报告 §五，最高价值）：本次 P1 A-01 的逃逸原因**不是**
// 断言数量不足 —— 15 处既有断言全部直调纯函数 resolveConfirmEpoch，唯一错的那
// 一行（ProgressPanel 里 resolveConfirmEpoch 的调用点；注释不再写死行号——行号会漂移，W7-012）零覆盖。所以本节的 A-01 三条断言**不直调**
// resolveConfirmEpoch：走真实 apply(ctx) 取出真实注册的 ProgressPanel，以真实
// 槽位 props 形态渲染，让 :2735 调用点自己执行，再断言后果（磁盘层生效 + 键正确）。
// 直调函数无法发现「实参顺序错位」，只有断调用点可以。
// ══════════════════════════════════════════════════════════════════════════════
console.log('\n[W1] 批次1：A-01 调用点级断言（磁盘纪元层生效 + 键正确 + 跨会话隔离）')
{
  const makeStorage = () => makeStorageShared({ keys: true })
  // 真实 apply(ctx) → 取回真实注册进槽位的组件（生产路径；不经 __test）。
  const loadPanel = (storage) => {
    let spec = null
    const win = { __ModuleLoader__: { load(i) { spec = i } } }
    if (storage !== undefined) win.localStorage = storage
    new Function('window', source)(win)
    const m = spec.factory(requireFn)
    let panel = null
    m.apply({
      slots: {
        inject(name, factory) { return factory() },
        register(def, component) { panel = component; return () => {} },
      },
      effect() { return () => {} },
      logger: { warn() {} },
    })
    return { mod: m, Panel: panel }
  }

  // ── 断言 1：投影 null + 磁盘 E5000 → 磁盘层必须真正生效 ──
  // 修复前（实参错位）：磁盘对象被当 scope、真实 scope 被当 diskValue →
  // 磁盘层恒失效 + 键退化成 __global__。这两个后果都从**渲染**观测。
  {
    const storage = makeStorage()
    const { Panel } = loadPanel(storage)
    const NOW = 1700000000000
    const SESSION = 'w1-callsite-1'
    const ledger = { epoch: { epochTime: NOW - 120000, seq: 1 }, agents: [] }
    const tree = Panel({
      useProjection: (key) => {
        if (key === 'subagentRoundEpoch') return null          // 投影断链
        if (key === 'subagentLedgerSnapshot') return ledger    // 磁盘快照内嵌纪元
        return undefined
      },
      sessionId: SESSION,
      __forceExpanded: true,
      __now: NOW,
    })
    ok('W1-1a【A-01 调用点】：面板正常渲染（不崩）', tree !== null && tree !== undefined)
    const raw = storage.getItem('tp-confirm-epoch:' + SESSION)
    ok('W1-1b【A-01 调用点】：磁盘纪元经调用点写入会话键（修复前为 null → 磁盘层从未生效）',
      typeof raw === 'string')
    check('W1-1c【A-01 调用点】：写入值 = 磁盘纪元（磁盘层首次真正参与合并）',
      raw === null ? null : JSON.parse(raw), { epochTime: NOW - 120000, seq: 1 })
  }

  // ── 断言 2：键必须是 tp-confirm-epoch:<session-scope>，不得退化 __global__ ──
  {
    const storage = makeStorage()
    const { Panel } = loadPanel(storage)
    const NOW = 1700000000000
    const SESSION = 'w1-callsite-2'
    Panel({
      useProjection: (key) => {
        if (key === 'subagentRoundEpoch') return { epochTime: NOW - 60000, seq: 2 }
        if (key === 'subagentLedgerSnapshot') return { epoch: { epochTime: NOW - 120000, seq: 1 }, agents: [] }
        return undefined
      },
      sessionId: SESSION,
      __forceExpanded: true,
      __now: NOW,
    })
    const keys = storage.keys()
    check('W1-2a【A-01 调用点】：纪元键带真实 sessionId（修复前是 tp-confirm-epoch:__global__）',
      keys.filter((k) => k.indexOf('tp-confirm-epoch:') === 0), ['tp-confirm-epoch:' + SESSION])
    ok('W1-2b【A-01 调用点】：不存在 __global__ 退化键',
      keys.every((k) => k.indexOf('__global__') < 0))
    check('W1-2c【A-01 调用点】：三层取更晚者（投影 E-60s 胜磁盘 E-120s）',
      JSON.parse(storage.getItem('tp-confirm-epoch:' + SESSION)), { epochTime: NOW - 60000, seq: 2 })
  }

  // ── 断言 3：两会话依次渲染 → 纪元键隔离，B 不被 A 污染 ──
  // 这条直接防 A-01 引入的「跨会话面板清空」新回归（仲裁 §一 A-01 第二条理由）。
  {
    const storage = makeStorage()
    const { Panel } = loadPanel(storage)
    const NOW = 1700000000000
    const renderEpoch = (sessionId, epoch) => Panel({
      useProjection: (key) => {
        if (key === 'subagentRoundEpoch') return epoch
        return undefined
      },
      sessionId,
      __forceExpanded: true,
      __now: NOW,
    })
    renderEpoch('sess-A', { epochTime: NOW, seq: 1 })
    renderEpoch('sess-B', { epochTime: NOW - 900000, seq: 1 })
    const keys = storage.keys().filter((k) => k.indexOf('tp-confirm-epoch:') === 0).sort()
    check('W1-3a【A-01 调用点】：两会话各自一个纪元键',
      keys, ['tp-confirm-epoch:sess-A', 'tp-confirm-epoch:sess-B'])
    check('W1-3b【A-01 调用点】：B 的键是 B 自己的纪元（不被 A 的 E-now 覆盖 → B 面板不清空）',
      JSON.parse(storage.getItem('tp-confirm-epoch:sess-B')), { epochTime: NOW - 900000, seq: 1 })
  }

  // ── 断言 4：静态护栏 —— 调用点实参顺序（修好也会被下次重构悄悄改回去）──
  // 正则匹配 :2735 附近的完整调用语句：第 2 实参必须是 panelScopeKey（scope），
  // 第 3 实参必须是 ledgerEpochOf(...)（disk）。两参数互换即红。
  {
    const callSite = /resolveConfirmEpoch\(\s*roundEpochProjection\s*,\s*panelScopeKey\s*,\s*ledgerEpochOf\(\s*ledgerProjection\s*\)\s*\)/.test(source)
    ok('W1-4【A-01 静态护栏】：调用点实参顺序 = (projection, scope, disk)（互换即红）', callSite)
    // 反向护栏：错误的 (projection, ledgerEpochOf(...), scope) 形态必须不存在
    const wrongOrder = /resolveConfirmEpoch\(\s*roundEpochProjection\s*,\s*ledgerEpochOf\(/.test(source)
    ok('W1-4b【A-01 静态护栏】：源码中不存在 (projection, disk, scope) 错位调用', !wrongOrder)
  }
}

console.log('\n[W1] 批次1：A-20 时钟回拨自愈 / A-21 纪元起点 trusted / A-18 退化作用域 / A-23 键回收')
{
  const T = 1700000000000
  const makeStorage = () => makeStorageShared({ keys: true })
  const loadClientWith = (storage) => {
    let sp = null
    const win = { __ModuleLoader__: { load(i) { sp = i } } }
    if (storage !== undefined) win.localStorage = storage
    new Function('window', source)(win)
    return sp.factory(requireFn)
  }
  const runningSummary = () => ({ projectionValues: { subagentTiming: { active: { since: T, through: T } } } })
  const endedSummary = () => ({ projectionValues: { subagentTiming: { settledMs: 5000, lastTurnCompleted: true } } })

  // ── A-20：时钟回拨后纪元硬过滤把在跑 agent 全清空 → 自愈 ──
  {
    const cli = loadClientWith(makeStorage())
    const { displayBatchesOf, batchesOf } = cli.__test
    const E = T
    // 确认后系统时钟回拨 10 分钟 → 两条 createdAt 都 < epochTime
    const entries = [
      { id: 'old', createdAt: E - 600000, mode: 'continuable', name: '旧轮' },
      { id: 'new-after-rollback', createdAt: E - 300000, mode: 'continuable', name: '回拨后派发' },
    ]
    check('W1-5【A-20】：无在跑 agent → 仍清空（不放宽「确认后尚未派发」语义）',
      displayBatchesOf(batchesOf(entries), {}, T + 1000, 'w1-a20-none', { epoch: { epochTime: E, seq: 2 } }).map((r) => r.id), [])
    const sums = { old: endedSummary(), 'new-after-rollback': runningSummary() }
    check('W1-6【A-20】：存在在跑 agent（timing.active）→ 自愈显示回拨后派发的 agent（修复前为 []）',
      displayBatchesOf(batchesOf(entries), sums, T + 1000, 'w1-a20-run', { epoch: { epochTime: E, seq: 2 } }).map((r) => r.id),
      ['new-after-rollback'])
    // 对照：无纪元路径也含在跑者（自愈不另造语义，只保证「在跑者必可见」）
    const noEpoch = displayBatchesOf(batchesOf(entries), sums, T + 1000, 'w1-a20-none2', { epoch: null }).map((r) => r.id)
    ok('W1-6b【A-20 对照】：无纪元路径同样包含在跑 agent（' + JSON.stringify(noEpoch) + '）',
      noEpoch.indexOf('new-after-rollback') >= 0)
  }

  // ── A-21：持久轮起点更晚 → 纪元起点不得被 max 压过（trusted）──
  {
    const storage = makeStorage()
    const cli = loadClientWith(storage)
    const { displayBatchesOf, batchesOf, writeRoundBoundary, clampRoundStartIndexOf,
      ROUND_BOUNDARY_PREFIX } = cli.__test
    const SCOPE = 'w1-a21-trusted'
    const entries = [
      { id: 'a', createdAt: 100, mode: 'continuable', name: 'A' },
      { id: 'b', createdAt: 200, mode: 'continuable', name: 'B' },
      { id: 'c', createdAt: 300, mode: 'continuable', name: 'C' },
    ]
    writeRoundBoundary(SCOPE, entries, 2, 400) // 持久 start = 'c'(2)，比纪元起点(1)更晚
    check('W1-7【A-21】：纪元起点(1) 生效 → [b,c]（修复前被持久值 2 压成 [c]）',
      displayBatchesOf(batchesOf(entries), {}, 400, SCOPE, { epoch: { epochTime: 150, seq: 1 } }).map((r) => r.id),
      ['b', 'c'])
    check('W1-8【A-21】：纪元路径不写持久轮边界（持久值仍为 c，不污染时间链）',
      JSON.parse(storage.getItem(ROUND_BOUNDARY_PREFIX + SCOPE)).roundStartId, 'c')
    check('W1-9【A-21 对照】：非纪元路径 M8 单调钳制照旧（chainStart 被持久值向上钳到 2）',
      clampRoundStartIndexOf(entries, 0, SCOPE, 400), 2)
  }

  // ── A-18：__global__ 退化作用域 → 纪元跨会话共享，过滤必须停用 ──
  {
    const cli = loadClientWith(makeStorage())
    const { displayBatchesOf, batchesOf } = cli.__test
    const bEntries = [
      { id: 'b1', createdAt: 150, mode: 'continuable', name: 'B1' },
      { id: 'b2', createdAt: 160, mode: 'continuable', name: 'B2' },
    ]
    check('W1-10【A-18】：退化作用域（__global__）下纪元不过滤 → B 的两条都显示（修复前为 []）',
      displayBatchesOf(batchesOf(bEntries), {}, 200, '__global__', { epoch: { epochTime: 180, seq: 1 } }).map((r) => r.id),
      ['b1', 'b2'])
    check('W1-11【A-18 对照】：真实会话作用域下纪元照常过滤（不削弱纪元主判据）',
      displayBatchesOf(batchesOf(bEntries), {}, 200, 'w1-session-real', { epoch: { epochTime: 180, seq: 1 } }).map((r) => r.id),
      [])
  }

  // ── A-23：卸载清全部自有前缀 + TTL 过期回收键 ──
  {
    const storage = makeStorage()
    const cli = loadClientWith(storage)
    const { writeConfirmEpoch, writeRoundBoundary, clearStickyTodos, todosOf,
      CONFIRM_EPOCH_PREFIX, ROUND_BOUNDARY_PREFIX, TODO_STORAGE_PREFIX,
      readRoundBoundary, ROUND_BOUNDARY_TTL_MS } = cli.__test
    for (let index = 0; index < 5; index += 1) {
      writeConfirmEpoch('w1-sess-' + index, { epochTime: T + index, seq: 1 })
      writeRoundBoundary('w1-sess-' + index, [{ id: 'a', createdAt: 1 }], 0, T + index)
      todosOf([{ content: 'p' + index, status: 'pending' }], 'w1-sess-' + index)
    }
    const countOf = (prefix) => storage.keys().filter((k) => k.indexOf(prefix) === 0).length
    check('W1-12【A-23】：卸载前 5 会话三类键齐备',
      [countOf(TODO_STORAGE_PREFIX), countOf(CONFIRM_EPOCH_PREFIX), countOf(ROUND_BOUNDARY_PREFIX)], [5, 5, 5])
    clearStickyTodos()
    check('W1-13【A-23】：卸载后三类键全部归零（修复前纪元/轮边界各残留 5 个）',
      [countOf(TODO_STORAGE_PREFIX), countOf(CONFIRM_EPOCH_PREFIX), countOf(ROUND_BOUNDARY_PREFIX)], [0, 0, 0])
    // TTL 过期 → 读 null **且**键被回收（修复前键永久占位）
    const st2 = makeStorage()
    const c2 = loadClientWith(st2)
    c2.__test.writeRoundBoundary('w1-ttl', [{ id: 'a', createdAt: 1 }], 0, T - (ROUND_BOUNDARY_TTL_MS + 1000))
    const beforeCount = st2.keys().length
    const read = c2.__test.readRoundBoundary('w1-ttl', T)
    check('W1-14【A-23】：TTL 过期 → 读 null 且键被删除（修复前 before=1 after=1）',
      [read, beforeCount, st2.keys().length], [null, 1, 0])
    // 精确删除不误伤同前缀的兄弟键（storageRemove 是精确 key，不是前缀）
    const st3 = makeStorage()
    const c3 = loadClientWith(st3)
    st3.setItem(ROUND_BOUNDARY_PREFIX + 'w1-ttl2', JSON.stringify({
      lastCatalogId: 'a', roundStartId: 'a', updatedAt: T - (ROUND_BOUNDARY_TTL_MS + 1000) }))
    st3.setItem(ROUND_BOUNDARY_PREFIX + 'w1-ttl20', JSON.stringify({
      lastCatalogId: 'a', roundStartId: 'a', updatedAt: T }))
    c3.__test.readRoundBoundary('w1-ttl2', T)
    ok('W1-15【A-23】：TTL 回收是精确 key 删除，不误删同前缀的兄弟键（w1-ttl20 仍在）',
      st3.getItem(ROUND_BOUNDARY_PREFIX + 'w1-ttl20') !== null
      && st3.getItem(ROUND_BOUNDARY_PREFIX + 'w1-ttl2') === null)
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// [PB] 2026-11-26 用户要求：顶部进度条改「子代理完成度」
//
// 用户原话：「多少个 agent 完成了就进度多少就行，进度和主模型的任务进度显示
// 一样的，这就导致了很少情况是完成 100%。那不如换成子 agent 完成任务进度」
//
// 旧口径 percent = todos.completed / todos.total（主模型**计划**完成度）：
// 本轮计划永远滚动挂着 pending / active 条目 → 几乎从不到 100%。
// 新口径 = 当前轮内 agent（displayBatchesOf 归集出的 displayAgents —— 与
// 「当前/最近派遣」列表同一批）里 isAgentCompleted 为真的占比：
//     percent = floor(completedAgents * 100 / totalAgents)
// 在跑的算未完成；total === 0 → 0%（空条，不假装完成）。
// todos 计划进度不丢：逐条状态照旧渲染在「本轮计划」节。
// ══════════════════════════════════════════════════════════════════════════════
console.log('\n[PB] 进度条改子代理完成度（用户 2026-11-26 要求）')
{
  const { agentProgressOf } = mod.__test
  const PB_NOW = 1700000000000
  const pbSummary = (timing) => ({ projectionValues: { subagentTiming: timing } })
  const pbDone = () => pbSummary({ settledMs: 5000, lastTurnCompleted: true })
  const pbRunning = () => pbSummary({ settledMs: 0, active: { since: PB_NOW - 30000, through: PB_NOW } })
  const pbInterrupted = () => pbSummary({ settledMs: 5000, lastTurnCompleted: false })
  const pbAgent = (id, offset) => ({ id, createdAt: PB_NOW - offset, mode: 'continuable', name: id })
  const pbSummaries = (pairs) => {
    const byId = {}
    for (const [id, summary] of pairs) byId[id] = summary
    return (selector) => selector({ byId })
  }
  // 汇总条的观测点：收起态触发器 + 展开态菜单 head（两处渲染点都要覆盖）。
  const pbCountOf = (tree) => tree.children[0].children[2].children[0]
  const pbTrackOf = (tree) => tree.children[0].children[1]
  const pbMenuCountOf = (tree) => menuOf(tree).children[0].children[2].children[0]
  const pbMenuTrackOf = (tree) => menuOf(tree).children[0].children[1]
  const pbIconClasses = (tree) => sectionOf(tree, 'agents').children[1].children
    .map((row) => row.children[0].children[0].props.className)

  // ── ① 3 个 agent 全完成 → 3/3 · 100%（旧口径几乎到不了的「满格」）──
  {
    const catalog = [pbAgent('pb-a1', 90000), pbAgent('pb-a2', 80000), pbAgent('pb-a3', 70000)]
    const tree = renderFull({
      todos: null,
      catalog,
      sessionId: 'pb-all-done',
      expanded: true,
      roundEpoch: { epochTime: PB_NOW - 600000, seq: 1 },
      useSessions: pbSummaries([['pb-a1', pbDone()], ['pb-a2', pbDone()], ['pb-a3', pbDone()]]),
      now: PB_NOW,
    })
    check('PB-1：3 agent 全完成 → 3/3 · 100%', pbCountOf(tree), '3/3 · 100%')
    check('PB-2：收起态 aria-valuenow = 100', pbTrackOf(tree).props['aria-valuenow'], 100)
    check('PB-3：fill 宽度 100% 且带 tp-done（真·满格才转绿）',
      [pbTrackOf(tree).children[0].props.style.width,
        pbTrackOf(tree).children[0].props.className.includes('tp-done')], ['100%', true])
    check('PB-4：展开态菜单 head 与收起态同数字（两处渲染同源）',
      [pbMenuCountOf(tree), pbMenuTrackOf(tree).props['aria-valuenow']], ['3/3 · 100%', 100])
    check('PB-5：aria-label 说明是子代理口径',
      tree.children[0].props['aria-label'], '子代理进度：3/3 完成')
  }

  // ── ② 2/3 完成 → 66%（floor，不是 67%）──
  {
    const catalog = [pbAgent('pb-b1', 90000), pbAgent('pb-b2', 80000), pbAgent('pb-b3', 70000)]
    const tree = renderFull({
      todos: null,
      catalog,
      sessionId: 'pb-two-of-three',
      // 展开（本节要同时核对列表行的 ✓/○ 与汇总条是否同判据）
      expanded: true,
      roundEpoch: { epochTime: PB_NOW - 600000, seq: 1 },
      useSessions: pbSummaries([
        ['pb-b1', pbDone()],
        ['pb-b2', pbDone()],
        // 第三个：跑完了但没跑成（中断）→ 行是灰 ○，汇总条也不替它宣称完成
        ['pb-b3', pbInterrupted()],
      ]),
      now: PB_NOW,
    })
    check('PB-6：2/3 完成 → 66%（floor，不是 67%）', pbCountOf(tree), '2/3 · 66%')
    check('PB-7：未全完成不转绿', pbTrackOf(tree).children[0].props.className.includes('tp-done'), false)
    check('PB-8：中断 agent 的行是灰 ○（与汇总条同判据）',
      pbIconClasses(tree).filter((name) => name.includes('tp-icon-done')).length, 2)
  }

  // ── ③ 1 个运行中 + 2 个完成 → 2/3 · 66%（**运行中不计入完成**）──
  {
    const catalog = [pbAgent('pb-c1', 90000), pbAgent('pb-c2', 80000), pbAgent('pb-c3', 70000)]
    const tree = renderFull({
      todos: null,
      catalog,
      sessionId: 'pb-one-running',
      expanded: true,
      roundEpoch: { epochTime: PB_NOW - 600000, seq: 1 },
      useSessions: pbSummaries([
        ['pb-c1', pbDone()],
        ['pb-c2', pbDone()],
        ['pb-c3', pbRunning()],
      ]),
      now: PB_NOW,
    })
    check('PB-9：运行中不计完成 → 2/3 · 66%', pbCountOf(tree), '2/3 · 66%')
    check('PB-10：收起态仍带「1 运行中」提示',
      tree.children[0].children[3]?.children?.[0], '1 运行中')
  }

  // ── ④ 0 个 agent → 默认 0/0 · 0%（不假装完成）──
  {
    const tree = renderFull({
      todos: null, team: null, catalog: [], sessionId: 'pb-none', expanded: false, now: PB_NOW,
    })
    check('PB-11：0 个 agent → 0/0 · 0%（默认空条，不是 100%）',
      [pbCountOf(tree), pbTrackOf(tree).props['aria-valuenow']], ['0/0 · 0%', 0])
    check('PB-12：0 个 agent 时不带 tp-done（空条不画绿）',
      [pbTrackOf(tree).children[0].props.className.includes('tp-done'),
        pbTrackOf(tree).children[0].props.style.width], [false, '0%'])
  }

  // ── ⑤ 纪元切轮：旧轮 3 个全完成 → 新轮 2 个从 0 重新计 ──
  {
    const E1 = PB_NOW - 600000
    const E2 = PB_NOW - 120000
    const oldCatalog = [pbAgent('pb-e-old1', 400000), pbAgent('pb-e-old2', 380000), pbAgent('pb-e-old3', 360000)]
    const allDone = pbSummaries([['pb-e-old1', pbDone()], ['pb-e-old2', pbDone()], ['pb-e-old3', pbDone()]])
    const oldRound = renderFull({
      todos: null, catalog: oldCatalog, sessionId: 'pb-epoch', expanded: false,
      roundEpoch: { epochTime: E1, seq: 1 }, useSessions: allDone, now: PB_NOW,
    })
    check('PB-13：切轮前：旧轮 3 个全完成 → 3/3 · 100%', pbCountOf(oldRound), '3/3 · 100%')
    // 主模型派出新一轮（确认纪元 E2）：旧轮整批退出，新轮 2 个从 0 重新计。
    const newCatalog = [
      ...oldCatalog,
      pbAgent('pb-e-new1', 100000), pbAgent('pb-e-new2', 90000),
    ]
    const newRound = renderFull({
      todos: null, catalog: newCatalog, sessionId: 'pb-epoch',
      // 展开（本节要同时核对列表行与汇总条同批）
      expanded: true,
      roundEpoch: { epochTime: E2, seq: 2 }, useSessions: allDone, now: PB_NOW,
    })
    check('PB-14：纪元切轮后：新轮 2 个未完成 → 0/2 · 0%（旧轮 3 个不参与）',
      pbCountOf(newRound), '0/2 · 0%')
    check('PB-15：切轮后列表也只剩新轮 2 行（汇总与列表同批）',
      sectionOf(newRound, 'agents')?.children?.[1]?.children?.length, 2)
  }

  // ── ⑥ 与列表行同源：同一份 displayAgents 喂两处渲染（行数 / ✓ 数必须一致）──
  {
    const catalog = [
      pbAgent('pb-s1', 400000), pbAgent('pb-s2', 380000),
      pbAgent('pb-s3', 360000), pbAgent('pb-s4', 340000),
    ]
    const tree = renderFull({
      todos: null,
      catalog,
      sessionId: 'pb-same-source',
      expanded: true,
      roundEpoch: { epochTime: PB_NOW - 600000, seq: 1 },
      useSessions: pbSummaries([
        ['pb-s1', pbDone()], ['pb-s2', pbDone()],
        ['pb-s3', pbInterrupted()], ['pb-s4', pbRunning()],
      ]),
      now: PB_NOW,
    })
    const icons = pbIconClasses(tree)
    check('PB-16：列表 4 行（同源 displayAgents）', icons.length, 4)
    check('PB-17：列表里 ✓ 行数 = 汇总条 N（2）',
      icons.filter((name) => name.includes('tp-icon-done')).length, 2)
    check('PB-18：汇总条 = 2/4 · 50%', pbCountOf(tree), '2/4 · 50%')
  }

  // ── ⑦ todo 计划状态不丢：计划节逐条照旧，且与汇总条互不覆盖 ──
  {
    const todos = [
      { content: '计划一', status: 'completed' },
      { content: '计划二', status: 'in_progress' },
      { content: '计划三', status: 'pending' },
    ]
    const catalog = [pbAgent('pb-p1', 90000), pbAgent('pb-p2', 80000), pbAgent('pb-p3', 70000)]
    const tree = renderFull({
      todos,
      catalog,
      sessionId: 'pb-plan-kept',
      expanded: true,
      roundEpoch: { epochTime: PB_NOW - 600000, seq: 1 },
      useSessions: pbSummaries([['pb-p1', pbDone()], ['pb-p2', pbDone()]]),
      now: PB_NOW,
    })
    const planRows = planRowsOf(tree)
    check('PB-19：计划节 3 行状态照旧渲染（completed / in_progress / pending）',
      planRows.map((row) => row.props['data-display-status']),
      ['completed', 'in_progress', 'pending'])
    check('PB-20：汇总条走子代理口径（2/3 · 66%），不是 todos 的 1/3',
      pbCountOf(tree), '2/3 · 66%')
    const planSection = sectionOf(tree, 'plan')
    check('PB-21：计划节自己的 todo 口径摘要保留（1/3）',
      [planSection?.props?.['data-plan-completed'], planSection?.props?.['data-plan-total'],
        planSection?.props?.['aria-label']],
      ['1', '3', '本轮计划：1/3 完成'])
  }

  // ── ⑧ floor 边界（纯函数，含 100% 的充要条件）──
  {
    const makeAgents = (count, doneCount, runningCount = 0) => {
      const agents = []
      const byId = {}
      for (let index = 0; index < count; index += 1) {
        const id = 'pb-f' + index
        agents.push({ id, createdAt: PB_NOW - index, mode: 'continuable', name: id })
        if (index < doneCount) byId[id] = pbDone()
        else if (index < doneCount + runningCount) byId[id] = pbRunning()
        else byId[id] = pbInterrupted()
      }
      return { agents, summaries: byId }
    }
    const statsOf = (count, done, running) => {
      const fixture = makeAgents(count, done, running)
      return agentProgressOf(fixture.agents, fixture.summaries)
    }
    check('PB-22：2/3 → floor 66（不是 67）', statsOf(3, 2).percent, 66)
    check('PB-23：1/3 → floor 33', statsOf(3, 1).percent, 33)
    check('PB-24：199/200 → 99（不四舍五入成 100）', statsOf(200, 199).percent, 99)
    check('PB-25：1/200 → 0（不四舍五入成 1）', statsOf(200, 1).percent, 0)
    check('PB-26：200/200 → 100（唯一满格）', statsOf(200, 200).percent, 100)
    check('PB-27：0 个 agent → 0%', agentProgressOf([], {}).percent, 0)
    // 运行中的也不计入完成：2 完成 + 1 运行 / 共 4 → 50%
    const mixed = statsOf(4, 2, 1)
    check('PB-28：运行中计入 total 但不计入 completed（2/4 → 50%）',
      [mixed.total, mixed.completed, mixed.running, mixed.percent], [4, 2, 1, 50])
  }

  // ── ⑨ 纯函数降级语义：external / timing 读不到 / 脏输入 ──
  {
    check('PB-29：external 永不判完成（官方 completedEntry 口径）',
      agentProgressOf([{ id: 'x1', mode: 'external' }], { x1: pbDone() }).completed, 0)
    check('PB-30：timing 读不到（旧宿主）→ 完成数 0（绝不宣称完成）',
      agentProgressOf([{ id: 'x2', mode: 'continuable' }], undefined).completed, 0)
    check('PB-31：脏输入 → total/percent 不崩',
      [agentProgressOf(null, null), agentProgressOf('nope', {}), agentProgressOf([null, 1, 'x'], {})]
        .map((stats) => [stats.total, stats.percent]), [[0, 0], [0, 0], [3, 0]])
    const ids = agentProgressOf(
      [{ id: 'y1', mode: 'continuable' }, { id: 'y2', mode: 'continuable' }],
      { y1: pbDone(), y2: pbRunning() },
    )
    check('PB-32：completedIds / runningIds 供调用方复用（行状态不再二次分类）',
      [[...ids.completedIds], [...ids.runningIds]], [['y1'], ['y2']])
  }

  // ── ⑩ 源码护栏：两处渲染都用 agentStats，且没有残留的 todo 口径 ──
  {
    // 【变更 RW/50-回滚感知】口径不变、变量名收紧：本轮（roundAgents）与显示列表
    // （displayAgents = roundAgents ∪ 回滚前批次行）分开 —— 进度条只算本轮，
    // 回滚前批次行不计入百分比。roundAgents 直接由 displayAgents 派生（同源，不另起
    // 一套归集），故「汇总条与列表同批」的护栏意图保留。
    // 【变更 W5-P1-02】调用签名增加第 4 实参 ledgerStatus（顶部与行状态同源）；
    // 断言从「旧签名字面」改为「新签名 + 共享判据函数 ledgerCompletedOf」，防止
    // 顶部又去绕开行状态另算一套。
    // 【变更 NEW-11】调用签名增加第 5 实参 statuses（useSessionStatus 事件源）；保持旧共享判据断言不变。
    ok('PB-33【变更 NEW-11】汇总条数据源 = agentProgressOf(roundAgents, summaries, now, ledgerStatus, statuses)，roundAgents 派生自 displayAgents（与列表同源；W5-P1-02 起同源消费台账；NEW-11 起优先会话级事件源）',
      source.includes('agentProgressOf(roundAgents, summaries, now, ledgerStatus, statuses)')
      && source.includes('const roundAgents = displayAgents')
      && (source.split('ledgerCompletedOf(').length - 1) >= 3)
    check('PB-34：两处渲染点（触发器 + 菜单 head）都用子代理口径',
      source.split("'aria-valuenow': agentStats.percent").length - 1, 2)
    check('PB-35：不再有 todo 口径的 percent 渲染（旧 stats.percent 已清零）',
      source.includes("'aria-valuenow': stats.percent"), false)
    check('PB-36：计数文本两处都用 agentStats（N/M · P%）',
      source.split("agentStats.completed + '/' + agentStats.total + ' · ' + agentStats.percent + '%'").length - 1, 2)
    ok('PB-37：todos 口径仍在（只服务计划节，未被删）',
      source.includes('computeProgress(planRows)') && source.includes('data-plan-completed'))
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// [SR] 2026-11-26 陈旧运行检测（stale running）
//
// 用户报 bug：子代理或 DSH 因故出问题时，面板一直显示「正在运行」，但子代理界面
// 已显示终止报错——应该同步。实证（trunc-cure 17:0x）：宿主被强杀时 subagent/end
// 没来得及发 → 官方 subagentTiming.active 永不落（settled 只在优雅退出路径写）
// → isRunning 永真 → 面板一直「正在运行」。
//
// 修法：**显示层**判据 staleRunningOf —— active 仍在 + active.since 与
// subagentLastEvent **都**静默 ≥ STALE_RUNNING_MS(45min) → 行显示「（疑似中断）」
// 灰字（不红、不确定真死），保留在列表、不改 timing 真值、不做真回收；新事件到达
// 自动转回「正在运行」。进度条里 stale 归「未完成但不算在跑」。
// ══════════════════════════════════════════════════════════════════════════════
console.log('\n[SR] 陈旧运行检测（崩溃假 running 修复）')
{
  const { staleRunningOf, agentProgressOf, agentRowStateOf, agentNoteOf, isRunning, STALE_RUNNING_MS } = mod.__test
  const SR_NOW = 1800000000000
  const MIN = 60000
  // srById：直接喂纯函数（第 2 参是 summaries byId 表本身）；
  // srUse：喂 renderFull 的 useSessions（是 selector 钩子）。
  const srById = (pairs) => {
    const byId = {}
    for (const [id, summary] of pairs) byId[id] = summary
    return byId
  }
  const srUse = (pairs) => {
    const byId = srById(pairs)
    return (selector) => selector({ byId })
  }
  // 在跑 + 两张时间源：since=本轮起点、lastEvent=最后事件时刻（ms）。
  const srRunning = (since, lastEvent) => ({ projectionValues: {
    subagentTiming: { settledMs: 0, active: { since, through: SR_NOW } },
    subagentLastEvent: lastEvent,
  } })
  const srSettled = (lastTurnCompleted, lastEvent) => ({ projectionValues: {
    subagentTiming: { settledMs: 5000, lastTurnCompleted },
    subagentLastEvent: lastEvent,
  } })
  const noteTextOf = (row) => {
    const button = row.children[0]
    const note = (button.children || []).find((child) => child && child.props
      && String(child.props.className || '').includes('tp-agent-note'))
    return note ? note.children[0] : ''
  }
  const srAgent = (id, offset) => ({ id, createdAt: SR_NOW - offset, mode: 'continuable', name: id })
  const srRender = (id, summary) => renderFull({
    todos: null,
    catalog: [srAgent(id, 90000)],
    sessionId: 'sr-' + id,
    expanded: true,
    roundEpoch: { epochTime: SR_NOW - 600000, seq: 1 },
    useSessions: srUse([[id, summary]]),
    now: SR_NOW,
  })

  // ── ① 正常在跑（事件新鲜）→ 不判 stale，后缀仍「正在运行」──
  {
    const s = srById([['a1', srRunning(SR_NOW - 30000, SR_NOW - 1000)]])
    check('SR-1：正常在跑（事件新鲜）→ 不判疑似中断', staleRunningOf(s, 'a1', SR_NOW), false)
    check('SR-2：正常在跑 → 行后缀仍「（正在运行）」',
      agentRowStateOf(true, 'none', false, false).note, '（正在运行）')
  }

  // ── ② 最后事件 46 分钟前 + active → 疑似中断（灰字，不红）──
  {
    const s = srById([['a2', srRunning(SR_NOW - 90 * MIN, SR_NOW - 46 * MIN)]])
    check('SR-3：lastEvent 46 分钟前 + active → 疑似中断', staleRunningOf(s, 'a2', SR_NOW), true)
    check('SR-4：疑似中断行 → ◌ +「（疑似中断）」+ 灰（tp-icon-idle，不用红色 error）',
      agentRowStateOf(true, 'none', false, true),
      { icon: '◌', note: '（疑似中断）', iconClass: 'tp-icon-idle' })
  }

  // ── ③ 边界双侧：恰 45 分钟命中（≥），44 分钟 / 45 分钟差 1ms 不命中 ──
  {
    const s45 = srById([['b45', srRunning(SR_NOW - 90 * MIN, SR_NOW - 45 * MIN)]])
    const s44 = srById([['b44', srRunning(SR_NOW - 90 * MIN, SR_NOW - 44 * MIN)]])
    const s45m1 = srById([['b45m', srRunning(SR_NOW - 90 * MIN, SR_NOW - (45 * MIN - 1))]])
    check('SR-5：恰 45 分钟边界 → 疑似中断（判据用 ≥ 阈值）', staleRunningOf(s45, 'b45', SR_NOW), true)
    check('SR-6：44 分钟（阈值下侧）→ 不判疑似中断', staleRunningOf(s44, 'b44', SR_NOW), false)
    check('SR-6b：45 分钟差 1ms（阈值下侧）→ 不判疑似中断', staleRunningOf(s45m1, 'b45m', SR_NOW), false)
  }

  // ── ④ 恢复活动：新事件推进 → 自动转回「正在运行」──
  {
    const before = srById([['c1', srRunning(SR_NOW - 90 * MIN, SR_NOW - 46 * MIN)]])
    const after = srById([['c1', srRunning(SR_NOW - 90 * MIN, SR_NOW - 1000)]])
    check('SR-7：恢复前 → 疑似中断', staleRunningOf(before, 'c1', SR_NOW), true)
    check('SR-8：新事件到达（lastEvent 新鲜）→ 自动转回不 stale', staleRunningOf(after, 'c1', SR_NOW), false)
  }

  // ── ⑤ settled 后永不显示疑似中断（active 消失 → 前提不成立）──
  {
    const s = srById([['d1', srSettled(false, SR_NOW - 120 * MIN)]])
    check('SR-9：settled（active 消失）→ 永不疑似中断（即便 lastEvent 2 小时前）',
      staleRunningOf(s, 'd1', SR_NOW), false)
    check('SR-9b：settled 行不显示疑似中断（灰 ○、无后缀）',
      agentRowStateOf(false, 'none', false, staleRunningOf(s, 'd1', SR_NOW)),
      { icon: '○', note: '', iconClass: 'tp-icon-idle' })
  }

  // ── ⑥ 双条件：仅一源静默不判 stale ──
  {
    // a) 长 turn：active.since 久（3 小时）但 lastEvent 新鲜（2 分钟）→ 健康长任务，不判
    const onlySince = srById([['e1', srRunning(SR_NOW - 180 * MIN, SR_NOW - 2 * MIN)]])
    check('SR-10：仅 active.since 静默（lastEvent 新鲜）→ 不判（保护 183 分钟长 turn）',
      staleRunningOf(onlySince, 'e1', SR_NOW), false)
    // b) 反向：since 新鲜但 lastEvent 久（构造单源静默）→ 双条件要求两源都静默，不判
    const onlyEvent = srById([['e2', srRunning(SR_NOW - 2 * MIN, SR_NOW - 120 * MIN)]])
    check('SR-11：仅 lastEvent 静默（since 新鲜）→ 不判（双条件缺一不判）',
      staleRunningOf(onlyEvent, 'e2', SR_NOW), false)
  }

  // ── ⑦ 进度条口径：stale 归「未完成」但**不算在跑** ──
  {
    const agents = [srAgent('f1', 90000)]
    const s = srById([['f1', srRunning(SR_NOW - 90 * MIN, SR_NOW - 46 * MIN)]])
    const st = agentProgressOf(agents, s, SR_NOW)
    check('SR-12：stale 归未完成（completed=0、percent=0，不假装完成）',
      [st.total, st.completed, st.percent], [1, 0, 0])
    check('SR-13：stale 不算在跑（running=0、runningIds 空，不阻断批空闲切轮）',
      [st.running, st.runningIds.size], [0, 0])
    check('SR-14：staleIds 记录疑似中断 agent（供切轮接口复用）', [...st.staleIds], ['f1'])
    check('SR-14b：stale 计数 = 1', st.stale, 1)
  }

  // ── ⑧ 混合：1 完成 + 1 疑似中断 → 1/2 · 50%（stale 不算完成也不算在跑）──
  {
    const agents = [srAgent('g1', 90000), srAgent('g2', 80000)]
    const s = srById([
      ['g1', srSettled(true, SR_NOW - 10000)],
      ['g2', srRunning(SR_NOW - 90 * MIN, SR_NOW - 46 * MIN)],
    ])
    const st = agentProgressOf(agents, s, SR_NOW)
    check('SR-15：1 完成 + 1 疑似中断 → 1/2 · 50%（completed=1,total=2,running=0,stale=1）',
      [st.completed, st.total, st.percent, st.running, st.stale], [1, 2, 50, 0, 1])
  }

  // ── ⑨ 常量存在 + 阈值依据注释（实测事件静默间隔）──
  {
    check('SR-16：STALE_RUNNING_MS = 45 分钟', STALE_RUNNING_MS, 45 * 60 * 1000)
    ok('SR-17：常量定义带 45 分钟算式与阈值依据（p99.9=461s / 最大观测=1315s 实测）',
      source.includes('const STALE_RUNNING_MS = 45 * 60 * 1000')
      && source.includes('p99.9=461s') && source.includes('最大观测=1315s'))
  }

  // ── ⑩ 端到端渲染：行 data-agent-stale、真值 data-agent-running、后缀文案 ──
  {
    const tree = srRender('h1', srRunning(SR_NOW - 90 * MIN, SR_NOW - 46 * MIN))
    const row = sectionOf(tree, 'agents').children[1].children[0]
    check('SR-18：渲染行 data-agent-stale=true', row.props['data-agent-stale'], 'true')
    check('SR-19：渲染行 data-agent-running 仍为 true（timing 真值不变，仅显示层）',
      row.props['data-agent-running'], 'true')
    check('SR-20：渲染行后缀文本 =「（疑似中断）」', noteTextOf(row), '（疑似中断）')
    // 恢复新事件 → 同一渲染路径自动转回
    const tree2 = srRender('h1', srRunning(SR_NOW - 90 * MIN, SR_NOW - 1000))
    const row2 = sectionOf(tree2, 'agents').children[1].children[0]
    check('SR-21：恢复新事件后 data-agent-stale=false 且后缀「（正在运行）」',
      [row2.props['data-agent-stale'], noteTextOf(row2)], ['false', '（正在运行）'])
  }

  // ── ⑪ 降级：旧宿主 / 脏输入永不抛错、永不误判 ──
  {
    check('SR-22：旧宿主 summaries undefined → 永不 stale（不抛错）',
      staleRunningOf(undefined, 'x', SR_NOW), false)
    check('SR-23：脏输入 → 不抛错且 false',
      [staleRunningOf(null, 'x', SR_NOW), staleRunningOf({}, null, SR_NOW), staleRunningOf({ a: 'garbage' }, 'a', SR_NOW)],
      [false, false, false])
  }
}


// ══════════════════════════════════════════════════════════════════════════════
// [BI] 2026-11-26 批空闲切轮（用户规则：无卡不切轮 + 批全完成收口 + 在跑不切）
//
// 用户规则（原话归纳）：
//   ① 无卡自动派发 → 不切轮（并入当前轮，防在跑/已完成记录丢失）；
//   ② 批次全部完成 → 收口（此时刷新，旧轮可清，下批开新轮）；
//   ③ 切轮时机 = 用户主动（点卡）或批空闲（无人在跑）——在跑时不自动切。
// 三层判据优先级（高 → 低）：
//   卡片纪元（用户点卡，最高）> 批空闲切轮 > lastEvent 时间链 > settledMs+M10 > M8 钳制
// 本节钉死：判据纯函数语义、120s 边界双侧、在跑保护、stale 视作收工、与卡片纪元
// 取「更晚者」、与兜底链/M10 的分层关系、面板端到端、脏输入不抛错。
// ══════════════════════════════════════════════════════════════════════════════
console.log('\n[BI] 批空闲切轮（批全完成 → 收口；在跑不切；卡片纪元优先）')
{
  const { displayBatchesOf, batchesOf, roundStartIndexOf, unionRunningLatest,
    batchIdleOf, batchIdleStartIndexOf, settleFactOf, BATCH_IDLE_GAP_MS,
    CHAIN_GAP_MS, agentProgressOf, timingResetSuspected } = mod.__test
  const NOW = 1800000000000
  const MIN = 60000
  const GAP = BATCH_IDLE_GAP_MS
  // biAgent：createdAt 用「相对 NOW 的分钟偏移」表达，正负均可（负数 = 过去）。
  const biAgent = (id, offsetMin) => ({ id, createdAt: NOW + offsetMin * MIN, mode: 'continuable', name: id })
  const biById = (pairs) => {
    const byId = {}
    for (const [id, summary] of pairs) byId[id] = summary
    return byId
  }
  const biSettled = (lastEvent, lastTurnCompleted = true) => ({ projectionValues: {
    subagentTiming: { settledMs: 5000, lastTurnCompleted },
    ...(lastEvent === undefined ? {} : { subagentLastEvent: lastEvent }),
  } })
  const biSettledMs = (settledMs, lastTurnCompleted = true) => ({ projectionValues: {
    subagentTiming: { settledMs, lastTurnCompleted },
  } })
  const biRunning = (since, lastEvent) => ({ projectionValues: {
    subagentTiming: { settledMs: 0, active: { since, through: NOW } },
    subagentLastEvent: lastEvent,
  } })
  const idsOf = (entries) => entries.map((entry) => entry.id)
  const displayIds = (catalog, byId, scope, options) => idsOf(displayBatchesOf(batchesOf(catalog), byId, NOW, scope, options))

  // ── ① 批全 settled + 空闲 ≥ gap 后新派发 → 新轮（旧轮清空）──
  {
    const catalog = [biAgent('old1', -30), biAgent('old2', -29), biAgent('new1', -5)]
    const byId = biById([
      ['old1', biSettled(NOW - 20 * MIN)],
      ['old2', biSettled(NOW - 9 * MIN)],
      ['new1', biRunning(NOW - 5 * MIN, NOW - 1000)],
    ])
    check('BI-1：批全 settled + 空闲 4 分钟后新派发 → 开新轮（旧轮清空，只剩 new1）',
      displayIds(catalog, byId, 'bi-1'), ['new1'])
    check('BI-2：同 fixture 兜底链轮起点仍为 0（切轮来自批空闲层，不是链条）',
      roundStartIndexOf(batchesOf(catalog).flat(), byId, NOW).start, 0)
    check('BI-3：无作用域直调 → 保留既有兜底链语义（作用域前提，向后兼容）',
      displayIds(catalog, byId), ['old1', 'old2', 'new1'])
  }

  // ── ② 在跑保护：前缀（被收口的那批）里有人在跑 → 不切，新 agent 并入 ──
  {
    const catalog = [biAgent('p1', -30), biAgent('p2', -25), biAgent('n1', -11)]
    const byId = biById([
      ['p1', biSettled(NOW - 20 * MIN)],
      ['p2', biRunning(NOW - 40 * MIN, NOW - 1000)],
      ['n1', biRunning(NOW - 11 * MIN, NOW - 1000)],
    ])
    check('BI-4：前缀有人在跑 → 不切轮（新 agent 并入当前轮，三条都显示）',
      displayIds(catalog, byId, 'bi-4'), ['p1', 'p2', 'n1'])
    check('BI-5：批空闲判据对被收口的那批返回 idle=false + blocked=true（在跑保护）',
      (() => {
        const r = batchIdleOf([catalog[0], catalog[1]], byId, NOW)
        return [r.idle, r.blocked, r.running]
      })(), [false, true, 1])
  }

  // ── ③ stale 全员（无真在跑）→ 视作收工，可切轮（SR 接口复用）──
  {
    const catalog = [biAgent('s1', -60), biAgent('n2', -5)]
    const byId = biById([
      // SR 判据命中：active.since 与 lastEvent 都静默 ≥ 45min。
      ['s1', biRunning(NOW - 90 * MIN, NOW - 46 * MIN)],
      ['n2', biRunning(NOW - 5 * MIN, NOW - 1000)],
    ])
    check('BI-6：stale 全员（无真在跑）→ 视作收工可切轮（只剩 n2）',
      displayIds(catalog, byId, 'bi-6'), ['n2'])
    check('BI-7：stale 不算在跑阻断（batchIdleOf：running=0、stale=1、idle=true）',
      (() => {
        const r = batchIdleOf([catalog[0]], byId, NOW)
        return [r.running, r.stale, r.idle]
      })(), [0, 1, true])
  }

  // ── ④ 120s 边界双侧（距最后收工 → 新 agent 创建时刻）──
  {
    const T0 = NOW - 10 * MIN
    const catalogAt = (createdAt) => [biAgent('b1', -20), { id: 'nb', createdAt, mode: 'continuable', name: 'nb' }]
    const byId = biById([['b1', biSettled(T0)], ['nb', biRunning(T0 + 60000, NOW - 1000)]])
    check('BI-8：距最后收工 119999ms（阈值下侧）→ 不切（同轮两条都显示）',
      displayIds(catalogAt(T0 + GAP - 1), byId, 'bi-8'), ['b1', 'nb'])
    check('BI-9：恰好 120000ms（≥ 判据）→ 切（新轮只剩 nb）',
      displayIds(catalogAt(T0 + GAP), byId, 'bi-9'), ['nb'])
    check('BI-10：切点纯函数双侧一致（119999 → null / 120000 → 1）',
      [batchIdleStartIndexOf(batchesOf(catalogAt(T0 + GAP - 1)).flat(), byId, NOW),
        batchIdleStartIndexOf(batchesOf(catalogAt(T0 + GAP)).flat(), byId, NOW)],
      [null, 1])
  }

  // ── ⑤ 卡片纪元 vs 批空闲：取更晚时刻（谁后谁有效）──
  {
    const catalog = [biAgent('e1', -30), biAgent('e2', -10), biAgent('e3', -8)]
    const byId = biById([
      ['e1', biSettled(NOW - 20 * MIN)],
      ['e2', biSettled(NOW - 9 * MIN)],
      ['e3', biRunning(NOW - 8 * MIN, NOW - 1000)],
    ])
    check('BI-11：批空闲切点在 e2（距 e1 收工 10 分钟 > 120s）',
      batchIdleStartIndexOf(batchesOf(catalog).flat(), byId, NOW), 1)
    check('BI-12：卡片纪元更晚 → 卡片优先（只显示纪元之后的 e3）',
      displayIds(catalog, byId, 'bi-12', { epoch: { epochTime: NOW - 8.5 * MIN, seq: 1 } }), ['e3'])
    check('BI-13：批空闲更晚 → 批空闲优先（取更晚者：显示 e2/e3）',
      displayIds(catalog, byId, 'bi-13', { epoch: { epochTime: NOW - 35 * MIN, seq: 1 } }), ['e2', 'e3'])
  }

  // ── ⑥ 秒级连续派发（gap 内）→ 同一轮 ──
  {
    const T0 = NOW - 10 * MIN
    const catalog = [
      biAgent('c1', -20),
      { id: 'c2', createdAt: T0 + 30000, mode: 'continuable', name: 'c2' },
      { id: 'c3', createdAt: T0 + 60000, mode: 'continuable', name: 'c3' },
    ]
    const byId = biById([
      ['c1', biSettled(T0)],
      ['c2', biSettled(T0 + 40000)],
      ['c3', biSettled(T0 + 70000)],
    ])
    check('BI-14：秒级连续派发（间隔 30s/20s，均未满 gap）→ 同一轮，三条都显示',
      displayIds(catalog, byId, 'bi-14'), ['c1', 'c2', 'c3'])
  }

  // ── ⑦ 无纪元无台账冷启动 → 兜底链不回归（降级路径照旧）──
  {
    const catalog = [biAgent('d1', -40), biAgent('d2', -39), biAgent('d3', -20)]
    check('BI-15：timing 整体读不到 → 兜底链降级 unionRunningLatest（最新段）不回归',
      displayIds(catalog, {}, 'bi-15'), ['d3'])
    check('BI-15b：roundStartIndexOf 仍标记降级（批空闲在此判不出来，交回兜底链）',
      roundStartIndexOf(batchesOf(catalog).flat(), {}, NOW).degraded, true)
  }

  // ── ⑧ M10 组合判据：重置签名降级不被批空闲破坏 ──
  {
    // 重置特征：settledMs 被宿主重启重置 → approxEndedAt 全挤在「全部创建之后」。
    const catalog = [biAgent('r1', -160), biAgent('r2', -159), biAgent('r3', -120), biAgent('r4', -119)]
    const byId = biById([
      ['r1', biSettledMs(4 * MIN)],
      ['r2', biSettledMs(3 * MIN)],
      ['r3', biSettledMs(2 * MIN)],
      ['r4', biSettledMs(MIN)],
    ])
    check('BI-16：M10 重置签名命中（timing 疑似被宿主重启重置）',
      timingResetSuspected(batchesOf(catalog).flat(), byId, NOW), true)
    check('BI-17：重置数据上批空闲切不出点（收工时刻全在创建之后 → 无候选）',
      batchIdleStartIndexOf(batchesOf(catalog).flat(), byId, NOW), null)
    check('BI-18：M10 降级场景 display 仍走 unionRunningLatest（兜底链不回归）',
      displayIds(catalog, byId, 'bi-18'),
      idsOf(unionRunningLatest(batchesOf(catalog), byId)))
  }

  // ── ⑨ 与 agentProgressOf 口径一致（staleIds 接口复用，不另造一套分类）──
  {
    const catalog = [biAgent('m1', -30), biAgent('m2', -60)]
    const byId = biById([
      ['m1', biRunning(NOW - 90 * MIN, NOW - 46 * MIN)], // stale
      ['m2', biSettled(NOW - 40 * MIN)],
    ])
    const st = agentProgressOf(catalog, byId, NOW)
    check('BI-19：进度条口径 stale 不算在跑（runningIds 空、staleIds 记录 m1）',
      [st.running, st.runningIds.size, [...st.staleIds]], [0, 0, ['m1']])
    check('BI-20：同批批空闲判据复用同一口径（stale 不阻断：idle=true、blocked=false）',
      (() => {
        const r = batchIdleOf(catalog, byId, NOW)
        return [r.idle, r.blocked, r.stale, r.settled]
      })(), [true, false, 1, 1])
  }

  // ── ⑩ batchIdleOf 纯函数边界 + settleFactOf 四态 + 脏输入 ──
  {
    const T0 = NOW - 10 * MIN
    const byId = biById([['x1', biSettled(T0)]])
    check('BI-21：idleAt = lastSettle + gap（差 1ms → idle=false）',
      (() => {
        const r = batchIdleOf([biAgent('x1', -20)], byId, T0 + GAP - 1)
        return [r.idle, r.idleAt, r.lastSettleAt]
      })(), [false, T0 + GAP, T0])
    check('BI-22：恰好 idleAt（≥ 判据）→ idle=true',
      batchIdleOf([biAgent('x1', -20)], byId, T0 + GAP).idle, true)
    check('BI-23：空批次 → idle=false（空批不切轮）', batchIdleOf([], byId, NOW).idle, false)
    check('BI-24：脏输入不抛错（null / 字符串 / undefined）',
      [batchIdleOf(null, undefined).idle, batchIdleOf('x', null).idle,
        batchIdleStartIndexOf(null), batchIdleStartIndexOf('bad', undefined)],
      [false, false, null, null])
    check('BI-25：settleFactOf 四态（settled / running / stale / unknown）',
      [
        settleFactOf(byId, 'x1', NOW).kind,
        settleFactOf(biById([['x2', biRunning(NOW - 1000, NOW - 1000)]]), 'x2', NOW).kind,
        settleFactOf(biById([['x3', biRunning(NOW - 90 * MIN, NOW - 46 * MIN)]]), 'x3', NOW).kind,
        settleFactOf(undefined, 'x4', NOW).kind,
      ], ['settled', 'running', 'stale', 'unknown'])
  }

  // ── ⑪ 分层钉死：gap 在 (120s, 600s) 区间 → 链不断、批空闲仍切 ──
  {
    const T0 = NOW - 10 * MIN
    const catalog = [biAgent('l1', -20), { id: 'l2', createdAt: T0 + 300000, mode: 'continuable', name: 'l2' }]
    const byId = biById([['l1', biSettled(T0)], ['l2', biRunning(T0 + 300000, NOW - 1000)]])
    check('BI-26：gap=300s 在链内（< CHAIN_GAP 600s）→ 兜底链 start=0（自身不分轮）',
      roundStartIndexOf(batchesOf(catalog).flat(), byId, NOW).start, 0)
    check('BI-27：同 fixture 批空闲层切在 1（钉死「批空闲 > 兜底链」的层次）',
      batchIdleStartIndexOf(batchesOf(catalog).flat(), byId, NOW), 1)
    check('BI-28：有作用域 → 批空闲生效（只显示 l2）；无作用域 → 链条（两条都显示）',
      [displayIds(catalog, byId, 'bi-28'), displayIds(catalog, byId)], [['l2'], ['l1', 'l2']])
  }

  // ── ⑫ 面板端到端：批空闲切轮真的清空了旧轮渲染 ──
  {
    const catalog = [biAgent('old-render', -30), biAgent('new-render', -5)]
    const byId = biById([
      ['old-render', biSettled(NOW - 20 * MIN)],
      ['new-render', biRunning(NOW - 5 * MIN, NOW - 1000)],
    ])
    const tree = renderFull({
      todos: null,
      catalog,
      sessionId: 'bi-render',
      expanded: true,
      useSessions: (selector) => selector({ byId }),
      now: NOW,
    })
    check('BI-29：面板只渲染新派发的 agent（旧轮整轮清空）',
      agentRowsOf(tree).map((row) => row.props['data-agent-id']), ['new-render'])
    check('BI-30：新轮在跑 → 标题「当前派遣」', sectionTitleOf(tree, 'agents'), '当前派遣')
  }

  // ── ⑬ 常量 / 层次注释静态守卫 ──
  {
    check('BI-31：BATCH_IDLE_GAP_MS = 120000（120s）', BATCH_IDLE_GAP_MS, 120000)
    check('BI-32：CHAIN_GAP_MS 仍为 600000（兜底链阈值未被改动）', CHAIN_GAP_MS, 600000)
    ok('BI-33：层次注释在源码里钉死（纪元 > 批空闲 > lastEvent > settledMs+M10 > M8）',
      source.includes('纪元 > 批空闲 > lastEvent')
      && source.includes('const BATCH_IDLE_GAP_MS = 120000')
      && source.includes('在跑保护'))
    ok('BI-34：三处关键声明在源码里（作用域前提 / 取更晚者 / stale 视作收工）',
      source.includes('autoCutAllowed')
      && source.includes('取更晚者')
      && source.includes('stale 视作收工'))
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// [BIP] 2026-11-26 批空闲切点持久化（用户实测：重启前 2 个 → 重启后 8 个）
//
// 现场（用户实测 + 主代理取证）：
//   · 重启前面板显示 2 个 agent（批空闲切轮生效，旧轮已收口）；
//   · 重启后回退显示 8 个（旧轮全回来）。
// 根因（两层放大）：
//   ① 切点的时间源原先是 subagentTiming.settledMs；重启把它重置为「距重启时刻」；
//   ② 切点只活在内存推导里 —— 重启后 subagentLastEvent 投影首帧未加载时，
//      切点再也算不出来 → 重置签名降级 / 纪元路径回到纪元起点 → 旧轮复活。
// 修法（本工位两层）：
//   ① settleFactOf 的 settledAt 优先取 lastEventOf（跨重启不变的磁盘事实），
//      timing.settledMs 仅兜底；
//   ② 切成轮时把切点 idleAt 落 localStorage tp-batch-idle:<scope>（M8 同款
//      try/catch + 单调不回退）；重启后读回作种子，与现算取更晚。
// 本节钉死：事实源、重算一致、持久化键形状、重启模拟（有/无持久化对照）、
// 降级 A/B 的种子生效、单调/TTL/脏值/退化作用域防御、取更晚者、面板端到端。
// ══════════════════════════════════════════════════════════════════════════════
console.log('\n[BIP] 批空闲切点持久化（重启后切点不丢）')
{
  const {
    displayBatchesOf, batchesOf, batchIdleCutOf, batchIdleStartIndexOf,
    batchIdleSeedIndexOf, batchIdleSeedStartIndexOf, batchIdleKeyOf,
    readBatchIdleCut, writeBatchIdleCut, parseBatchIdleCut,
    BATCH_IDLE_STORAGE_PREFIX, BATCH_IDLE_STORAGE_TTL_MS, BATCH_IDLE_GAP_MS,
    settleFactOf, timingResetSuspected,
  } = mod.__test
  const MIN = 60000
  const T0 = 1795600000000
  const GAP = BATCH_IDLE_GAP_MS
  const idsOf = (entries) => entries.map((entry) => entry.id)

  // ── 用户现场形状：纪元在全部 agent 之前（12:06:07「无新卡」），7 个 agent 里
  //    最后 2 个是同批补派（相隔 30s），前 5 个的最后事件远早于此。──
  const CAT = [
    { id: 'old1', createdAt: T0, mode: 'continuable', name: '旧一' },
    { id: 'old2', createdAt: T0 + 30 * MIN, mode: 'continuable', name: '旧二' },
    { id: 'old3', createdAt: T0 + 90 * MIN, mode: 'continuable', name: '旧三' },
    { id: 'old4', createdAt: T0 + 180 * MIN, mode: 'continuable', name: '旧四' },
    { id: 'old5', createdAt: T0 + 210 * MIN, mode: 'continuable', name: '旧五' },
    { id: 'new1', createdAt: T0 + 420 * MIN, mode: 'continuable', name: '新一' },
    { id: 'new2', createdAt: T0 + 420 * MIN + 30 * 1000, mode: 'continuable', name: '新二' },
  ]
  // 每个子会话的「最后事件」（磁盘事实，跨重启不变）。
  const LE = {
    old1: T0 + 40 * MIN,
    old2: T0 + 60 * MIN,
    old3: T0 + 120 * MIN,
    old4: T0 + 200 * MIN,
    old5: T0 + 230 * MIN,
    new1: T0 + 430 * MIN,
    new2: T0 + 455 * MIN,
  }
  // 旧轮最后一次收工 = old5 的 lastEvent（T0+230min）；new1 创建于 T0+420min
  // → 切点下标 5、切点时刻 idleAt = T0+230min+120s = T0+232min。
  const CUT_IDLE_AT = T0 + 232 * MIN
  const NOW = T0 + 480 * MIN
  const EPOCH = T0 - 30 * MIN // 纪元早于全部 agent（用户现场：无新卡）
  const SCOPE = 'bip-restart-session'
  const epochOpt = { epoch: { epochTime: EPOCH, seq: 13 } }
  const withLE = {}
  for (const id of Object.keys(LE)) {
    withLE[id] = { projectionValues: {
      subagentTiming: { settledMs: 5000, lastTurnCompleted: true },
      subagentLastEvent: LE[id],
    } }
  }
  // 重启后：timing 全部被重置（settledMs=5min≈距重启），lastEvent 投影尚未加载。
  const resetNoLE = {}
  for (const id of Object.keys(LE)) {
    resetNoLE[id] = { projectionValues: {
      subagentTiming: { settledMs: 300000, lastTurnCompleted: true },
    } }
  }
  // 重启后：timing 重置，但 lastEvent 已加载（层 ① 可重算）。
  const resetWithLE = {}
  for (const id of Object.keys(LE)) {
    resetWithLE[id] = { projectionValues: {
      subagentTiming: { settledMs: 300000, lastTurnCompleted: true },
      subagentLastEvent: LE[id],
    } }
  }
  const batches = batchesOf(CAT)
  const flat = batches.flat()

  // ── localStorage stub + 全新 client.js（模拟宿主重启 = 模块内存清零）──
  const makeStorage = () => makeStorageShared({ writes: true })
  const loadClient = (storage) => {
    let sp = null
    const win = { __ModuleLoader__: { load(i) { sp = i } } }
    if (storage !== undefined) win.localStorage = storage
    new Function('window', source)(win)
    return sp.factory(requireFn)
  }

  // ── ① 层 ①：settledAt 事实源 = lastEvent（跨重启不变）；重启前后切点一致 ──
  {
    check('BIP-1：settleFactOf 的 settledAt 取 lastEvent（不是 now-settledMs）',
      settleFactOf(withLE, 'old5', NOW), { kind: 'settled', settledAt: LE.old5 })
    const pre = batchIdleCutOf(flat, withLE, NOW)
    const post = batchIdleCutOf(flat, resetWithLE, NOW) // timing 重置但 lastEvent 在
    check('BIP-2：重启前后切点一致（index/idleAt 都相同 —— 层①可重算）',
      [pre, post], [{ index: 5, idleAt: CUT_IDLE_AT }, { index: 5, idleAt: CUT_IDLE_AT }])
    check('BIP-3：重启后（lastEvent 已加载）面板仍显示最后一批 2 个',
      idsOf(displayBatchesOf(batches, resetWithLE, NOW, SCOPE, epochOpt)), ['new1', 'new2'])
  }

  // ── ② 层 ②：切点持久化 + 重启模拟（lastEvent 未加载 → 种子兜底）──
  {
    const storage = makeStorage()
    const pre = loadClient(storage)
    check('BIP-4a：重启前正常 → 显示最后一批 2 个',
      idsOf(pre.__test.displayBatchesOf(pre.__test.batchesOf(CAT), withLE, NOW, SCOPE, epochOpt)),
      ['new1', 'new2'])
    const raw = storage.getItem(BATCH_IDLE_STORAGE_PREFIX + SCOPE)
    check('BIP-4b：切点已持久化（键 tp-batch-idle:<scope>，含 idleAt，updatedAt=渲染时刻）',
      [JSON.parse(raw)], [{ idleAt: CUT_IDLE_AT, updatedAt: NOW }])
    // 重启：全新模块（内存清零）+ 共享 localStorage + timing 重置 + lastEvent 未加载
    const post = loadClient(storage)
    check('BIP-5：重启模拟（清内存 + 保留 localStorage + lastEvent 不可读）→ 仍只显示最后一批 2 个（用户实测 bug 修复点）',
      idsOf(post.__test.displayBatchesOf(post.__test.batchesOf(CAT), resetNoLE, NOW, SCOPE, epochOpt)),
      ['new1', 'new2'])
    // 反证：同场景无持久化 → 回退到纪元起点（旧轮全回来，7 个）
    const buggy = loadClient(undefined)
    check('BIP-6：反证 —— 无持久化 + lastEvent 不可读 → 回退纪元起点（7 个旧轮全回来，证明修复来自持久化）',
      idsOf(buggy.__test.displayBatchesOf(buggy.__test.batchesOf(CAT), resetNoLE, NOW, SCOPE, epochOpt)),
      ['old1', 'old2', 'old3', 'old4', 'old5', 'new1', 'new2'])
    // 无纪元路径（纯兜底链）同样由种子兜底：重置签名命中时不再 unionRunningLatest
    const post2 = loadClient(storage)
    check('BIP-7：无纪元 + 重置签名命中 → 种子仍切出最后一批（旧行为是 unionRunningLatest 只剩 new2）',
      [timingResetSuspected(flat, resetNoLE, NOW),
        idsOf(post2.__test.displayBatchesOf(post2.__test.batchesOf(CAT), resetNoLE, NOW, SCOPE))],
      [true, ['new1', 'new2']])
  }

  // ── ③ 降级 A（timing 完全读不到）→ 种子仍是磁盘事实 ──
  {
    const storage = makeStorage()
    const pre = loadClient(storage)
    pre.__test.displayBatchesOf(pre.__test.batchesOf(CAT), withLE, NOW, SCOPE, epochOpt)
    const post = loadClient(storage)
    check('BIP-8：降级 A（summaries 读不到）→ 持久切点仍生效（显示最后一批，而非最新段/全表）',
      idsOf(post.__test.displayBatchesOf(post.__test.batchesOf(CAT), undefined, NOW, SCOPE)),
      ['new1', 'new2'])
  }

  // ── ④ 单调 / TTL / 脏值 / 退化作用域 ──
  {
    const storage = makeStorage()
    const cli = loadClient(storage)
    const T = cli.__test
    check('BIP-9a：单调不回退 —— 更晚切点覆盖（true）',
      [T.writeBatchIdleCut('bip-mono', T0 + 100 * MIN, NOW),
        T.readBatchIdleCut('bip-mono', NOW)?.idleAt], [true, T0 + 100 * MIN])
    check('BIP-9b：单调不回退 —— 更早切点被拒（false，值不变）',
      [T.writeBatchIdleCut('bip-mono', T0 + 50 * MIN, NOW),
        T.readBatchIdleCut('bip-mono', NOW)?.idleAt], [false, T0 + 100 * MIN])
    check('BIP-9c：单调不回退 —— 再晚的切点可覆盖（true）',
      [T.writeBatchIdleCut('bip-mono', T0 + 150 * MIN, NOW),
        T.readBatchIdleCut('bip-mono', NOW)?.idleAt], [true, T0 + 150 * MIN])

    const dirty = makeStorage()
    const dcli = loadClient(dirty)
    const key = BATCH_IDLE_STORAGE_PREFIX + 'bip-dirty'
    dirty.setItem(key, '{not json')
    const r1 = dcli.__test.parseBatchIdleCut(dirty.getItem(key))
    dirty.setItem(key, '{"idleAt":"1670000000000"}')
    const r2 = dcli.__test.readBatchIdleCut('bip-dirty', NOW)
    dirty.setItem(key, '[]')
    const r3 = dcli.__test.readBatchIdleCut('bip-dirty', NOW)
    dirty.setItem(key, '{"idleAt":0}')
    const r4 = dcli.__test.readBatchIdleCut('bip-dirty', NOW)
    check('BIP-10a：脏值防御 —— 垃圾 JSON / 字符串 idleAt / 数组 / 0 → 一律 null（不抛错）',
      [r1, r2, r3, r4], [null, null, null, null])
    dirty.setItem(key, '{not json')
    let threw = false
    let disp = null
    try { disp = dcli.__test.displayBatchesOf(dcli.__test.batchesOf(CAT), withLE, NOW, 'bip-dirty', epochOpt) } catch { threw = true }
    check('BIP-10b：脏持久值不影响面板（按现算切点显示最后一批，不抛错）',
      [threw, disp ? idsOf(disp) : null], [false, ['new1', 'new2']])

    const ttl = makeStorage()
    const tcli = loadClient(ttl)
    ttl.setItem(key, JSON.stringify({ idleAt: T0, updatedAt: NOW - (BATCH_IDLE_STORAGE_TTL_MS + 1000) }))
    const staleRead = tcli.__test.readBatchIdleCut('bip-dirty', NOW)
    check('BIP-11：TTL 过期（>7 天）→ 读 null 且键被回收（不永久占位）',
      [staleRead, ttl.getItem(key)], [null, null])
  }
  {
    // 退化作用域（__global__）：跨会话共享 → 不读不写持久切点（A-18 同款），
    // 但「现算批空闲」照旧生效（只读本会话 entries/summaries，不串味）。
    const storage = makeStorage()
    const cli = loadClient(storage)
    const T = cli.__test
    const disp = T.displayBatchesOf(T.batchesOf(CAT), withLE, NOW, '__global__', epochOpt)
    check('BIP-12a：退化作用域 → 不写持久键（跨会话安全）',
      [storage._map.has(BATCH_IDLE_STORAGE_PREFIX + '__global__'), T.writeBatchIdleCut('__global__', T0, NOW),
        T.readBatchIdleCut('__global__', NOW)],
      [false, false, null])
    check('BIP-12b：退化作用域下批空闲现算仍生效（显示最后一批 2 个，不因关闭持久化而退化）',
      idsOf(disp), ['new1', 'new2'])
    check('BIP-13：种子晚于全部 entries → 不切开面板（无新派发时保持当前轮，绝不显示空）',
      (() => {
        const st = makeStorage()
        st.setItem(BATCH_IDLE_STORAGE_PREFIX + SCOPE, JSON.stringify({ idleAt: NOW + MIN, updatedAt: NOW }))
        const c = loadClient(st)
        const out = c.__test.displayBatchesOf(c.__test.batchesOf(CAT), resetNoLE, NOW, SCOPE, epochOpt)
        return [c.__test.batchIdleSeedIndexOf(batchesOf(CAT).flat(), NOW + MIN), idsOf(out).length]
      })(), [-1, 7])
  }

  // ── ⑤ 种子与现算取更晚（切点只前移）──
  {
    const mk = (idleAt) => {
      const st = makeStorage()
      st.setItem(BATCH_IDLE_STORAGE_PREFIX + SCOPE, JSON.stringify({ idleAt, updatedAt: NOW }))
      return loadClient(st)
    }
    // 持久切点更早（T0+200min）→ 现算切点（T0+232min）胜出
    const early = mk(T0 + 200 * MIN)
    check('BIP-14a：持久切点更早 → 现算切点胜出（取更晚者，仍最后一批 2 个）',
      idsOf(early.__test.displayBatchesOf(early.__test.batchesOf(CAT), withLE, NOW, SCOPE, epochOpt)),
      ['new1', 'new2'])
    // 持久切点更晚（落在 new1 与 new2 之间）→ 种子胜出，只剩 new2
    const late = mk(T0 + 420 * MIN + 10 * 1000)
    check('BIP-14b：持久切点更晚（新一之后 / 新二之前）→ 种子胜出（只剩 new2）',
      idsOf(late.__test.displayBatchesOf(late.__test.batchesOf(CAT), withLE, NOW, SCOPE, epochOpt)),
      ['new2'])
    check('BIP-15：batchIdleCutOf 的 idleAt = 前缀最后收工 + gap，且 batchIdleStartIndexOf 仍委托同一结果（判据语义未改）',
      [batchIdleCutOf(flat, withLE, NOW), batchIdleStartIndexOf(flat, withLE, NOW),
        batchIdleCutOf(flat, withLE, NOW).idleAt === CUT_IDLE_AT + 0 * GAP],
      [{ index: 5, idleAt: CUT_IDLE_AT }, 5, true])
  }

  // ── ⑥ 面板端到端：重启后只渲染最后一批 ──
  {
    const storage = makeStorage()
    const pre = loadClient(storage)
    pre.__test.displayBatchesOf(pre.__test.batchesOf(CAT), withLE, NOW, SCOPE, epochOpt)
    // 主 mod 的 window 是 fakeWindow：临时注入同一份 localStorage，走真实面板调用链。
    fakeWindow.localStorage = storage
    let tree = null
    try {
      tree = renderFull({
        todos: null,
        catalog: CAT,
        sessionId: SCOPE,
        expanded: true,
        roundEpoch: { epochTime: EPOCH, seq: 13 },
        useSessions: (selector) => selector({ byId: resetNoLE }),
        now: NOW,
      })
    } finally {
      delete fakeWindow.localStorage
    }
    check('BIP-16：面板端到端（重启后）只渲染最后一批 2 个 agent（旧轮整轮清空）',
      agentRowsOf(tree).map((row) => row.props['data-agent-id']), ['new1', 'new2'])
  }

  // ── ⑦ 源码静态守卫 ──
  {
    ok('BIP-17：两层修法在源码里钉死（持久键前缀 + 单调不回退 + settledAt 优先 lastEvent）',
      source.includes("const BATCH_IDLE_STORAGE_PREFIX = 'tp-batch-idle:'")
      && source.includes('单调不回退')
      && source.includes('const lastEvent = lastEventOf(summaries, agentId)')
      && source.includes('readBatchIdleCut')
      && source.includes('batchIdleSeedStartIndexOf'))
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// [BIP2] 2026-11-26 批空闲：磁盘台账 settle 事实源（用户重启复验失败：仍 9 个）
//
// 用户重启后实测：面板仍显示 **9** 个（12:06 纪元后的全部），期望 trunc-cure..bi 5 个。
// 根因（第二层）：批空闲的 settle 事实只来自浏览器侧 `useSessions.byId` 摘要 ——
// 宿主重启后这些子会话摘要**不在**（或 timing 未加载 / 被重置）→ settleFactOf 全
// unknown → 前缀一上来就 blocked → 切点算不出来 → 纪元路径回退到纪元起点（9 个）。
// 修法：把本插件宿主侧台账（ledger.jsonl，经 subagentLedgerSnapshot 投影送达）的
// start/end 作为 settle 事实源：
//   · 有未收工 run（宿主崩溃 / 重启丢了 end）→ 视作在跑（保守阻断切轮）；
//   · 全部收工 → 取最晚 endedAt 作收工时刻；
//   · 台账也没有该 agent → unknown（阻断，同旧口径）。
// 本节钉死：台账规整、摘要不可读时的 settle/切点/显示、摘要恢复前后不跳、
// 持久种子与台账一致、面板端到端（台账投影）、脏值防御。
// ══════════════════════════════════════════════════════════════════════════════
console.log('\n[BIP2] 磁盘台账 settle 事实源（摘要不可读时切点仍可算）')
{
  const {
    displayBatchesOf, batchesOf, batchIdleCutOf, settleFactOf,
    ledgerSettleFactsOf, ledgerFactOf, BATCH_IDLE_GAP_MS,
  } = mod.__test
  const MIN = 60000
  const GAP = BATCH_IDLE_GAP_MS
  const E0 = 1795665000000
  const now = E0 + 490 * MIN
  const epochOpt = { epoch: { epochTime: E0 - 1 * MIN, seq: 13 } }
  const idsOf = (entries) => entries.map((entry) => entry.id)
  const agent = (id, offsetMin) => ({ id, createdAt: E0 + offsetMin * MIN, mode: 'continuable', name: id })
  // 用户实测的 9 个 agent（纪元后全部）：12:06 起，17:10 之后是「当前工作」。
  const CAT = [
    agent('card-trunc-fix', 0), agent('card-plainwords', 25), agent('design-doc-writer', 57),
    agent('model-tier-card', 86), agent('trunc-cure', 304), agent('wf-research', 308),
    agent('stale-running-fix', 431), agent('batch-idle-round', 444), agent('bi-persist-fix', 470),
  ]
  const EXPECT_CURRENT = ['trunc-cure', 'wf-research', 'stale-running-fix', 'batch-idle-round', 'bi-persist-fix']
  const row = (id, startMin, endMin) => ({
    id, name: id, mode: 'unknown',
    createdAt: E0 + startMin * MIN,
    endedAt: endMin === null ? null : E0 + endMin * MIN,
    status: endMin === null ? 'running' : 'completed',
  })
  // 台账（一行一个 run；trunc-cure 的首个 run 17:10 因宿主重启丢了 end）
  const LEDGER = { epoch: null, agents: [
    row('card-trunc-fix', 0, 15), row('card-plainwords', 25, 44), row('design-doc-writer', 57, 65),
    row('model-tier-card', 86, 103),
    row('trunc-cure', 304, null), row('trunc-cure', 324, 333),
    row('wf-research', 308, 317), row('stale-running-fix', 431, 443),
    row('batch-idle-round', 444, 458), row('bi-persist-fix', 470, 484), row('bi-persist-fix', 489, null),
  ] }
  const ledgerFacts = ledgerSettleFactsOf(LEDGER)
  const batches = batchesOf(CAT)
  const flat = batches.flat()
  // 摘要全可读版本（对照：证明台账不会因摘要恢复而改变结论）
  const fullSummaries = {}
  for (const entry of CAT) {
    const endMin = { 'card-trunc-fix': 15, 'card-plainwords': 44, 'design-doc-writer': 65, 'model-tier-card': 103,
      'trunc-cure': 333, 'wf-research': 317, 'stale-running-fix': 443, 'batch-idle-round': 458 }[entry.id]
    fullSummaries[entry.id] = endMin === undefined
      ? { projectionValues: { subagentTiming: { settledMs: 30000, active: { since: E0 + 470 * MIN, through: now } }, subagentLastEvent: E0 + 484 * MIN } }
      : { projectionValues: { subagentTiming: { settledMs: 30000, lastTurnCompleted: true }, subagentLastEvent: E0 + endMin * MIN } }
  }

  // ── ① 台账规整 ──
  // BIP5 起：一行一个 run → 只看**最新一次 run**（孤儿 open run 不再把我们卡住）
  check('BIP2-1：台账事实表 —— 按最新 run 判态（trunc-cure 的孤儿 open run 被后一次收工覆盖；bi 最新 run 在跑）',
    [ledgerFactOf(ledgerFacts, 'trunc-cure').open, ledgerFactOf(ledgerFacts, 'bi-persist-fix').open,
      ledgerFactOf(ledgerFacts, 'model-tier-card').open, ledgerFactOf(ledgerFacts, 'model-tier-card').endedAt],
    [false, true, false, E0 + 103 * MIN])
  const dirtyFacts = ledgerSettleFactsOf({ agents: [null, 'x', { id: '' }, { id: 'd1', endedAt: 'bad' }, { id: 'd2', endedAt: null }] })
  check('BIP2-2：脏台账行防御（null / 字符串 / 空 id 丢弃；endedAt 非数视作未收工）',
    [dirtyFacts.size, ledgerSettleFactsOf(null).size, ledgerFactOf(dirtyFacts, 'd1'), ledgerFactOf(dirtyFacts, 'd2')],
    [2, 0, { open: true, endedAt: null }, { open: true, endedAt: null }])

  // ── ② 摘要不可读时的 settle 事实 ──
  check('BIP2-3：摘要不可读 + 台账有 endedAt → settled（时间 = 台账 endedAt）',
    settleFactOf(undefined, 'model-tier-card', now, ledgerFacts),
    { kind: 'settled', settledAt: E0 + 103 * MIN })
  check('BIP2-4：摘要不可读 + 台账最新 run 已收工 → settled（孤儿 open run 不再误判在跑）',
    settleFactOf(undefined, 'trunc-cure', now, ledgerFacts), { kind: 'settled', settledAt: E0 + 333 * MIN })
  check('BIP2-5：摘要与台账都没有该 agent → unknown（阻断，不妄判）',
    settleFactOf(undefined, 'ghost-agent', now, ledgerFacts).kind, 'unknown')
  check('BIP2-6：摘要说 settled、台账最新 run 也已收工 → settled（两条通道一致，不跳）',
    settleFactOf(fullSummaries, 'trunc-cure', now, ledgerFacts).kind, 'settled')

  // ── ③ 切点 / 显示（用户复验核心）──
  check('BIP2-7：摘要不可读 + 台账（最新 run 判态）→ 切点 = 最后一个有效候选（bi）',
    batchIdleCutOf(flat, undefined, now, { ledgerFacts }), { index: 8, idleAt: E0 + 460 * MIN })
  check('BIP2-8：摘要不可读 + 台账 → 面板只显示最后一次派发（bi；孤儿 open run 已不阻断，旧行为卡在 trunc-cure）',
    idsOf(displayBatchesOf(batches, undefined, now, 'bip2-real', { ...epochOpt, ledgerFacts })), ['bi-persist-fix'])
  check('BIP2-9【反证】摘要不可读且无台账 → 回退纪元起点（9 个旧轮全回来 = 用户实测 bug）',
    idsOf(displayBatchesOf(batches, undefined, now, 'bip2-real', epochOpt)),
    idsOf(CAT))
  check('BIP2-10：摘要全可读 + 台账 → 同一结论（加载前后都只 bi，不来回跳）',
    idsOf(displayBatchesOf(batches, fullSummaries, now, 'bip2-real', { ...epochOpt, ledgerFacts })), ['bi-persist-fix'])
  check('BIP2-11：摘要全可读但无台账（BIP-1 现状）→ 切在最后一批 [bi]（台账补的是「未收工」事实）',
    idsOf(displayBatchesOf(batches, fullSummaries, now, 'bip2-real', epochOpt)), ['bi-persist-fix'])

  // ── ④ 重启：持久种子与台账结论一致；原始快照 options.ledger 也可直传 ──
  {
    const makeStorage = () => makeStorageShared()
    const loadClient = (storage) => {
      let sp = null
      const win = { __ModuleLoader__: { load(i) { sp = i } } }
      if (storage !== undefined) win.localStorage = storage
      new Function('window', source)(win)
      return sp.factory(requireFn)
    }
    const storage = makeStorage()
    const pre = loadClient(storage)
    check('BIP2-12：原始快照直传 options.ledger 亦可（面板无需先规整）',
      idsOf(pre.__test.displayBatchesOf(pre.__test.batchesOf(CAT), undefined, now, 'bip2-real', { ...epochOpt, ledger: LEDGER })),
      ['bi-persist-fix'])
    // 重启后：摘要、台账都读不到 —— 只剩持久切点种子，仍应给出同一 5 个
    const post = loadClient(storage)
    check('BIP2-13：重启后（摘要 / 台账都不可读）→ 持久切点种子兜底，仍只 bi',
      idsOf(post.__test.displayBatchesOf(post.__test.batchesOf(CAT), undefined, now, 'bip2-real', epochOpt)),
      ['bi-persist-fix'])
    // 脏 ledger 选项（字符串 / 数组）→ 视作无台账，不抛错（回退纪元起点）
    let threw = false
    let disp = null
    try {
      // 用独立作用域（无持久种子，避免种子把结论搅浑）
      disp = pre.__test.displayBatchesOf(pre.__test.batchesOf(CAT), undefined, now, 'bip2-dirty', { ...epochOpt, ledger: 'garbage' })
    } catch { threw = true }
    check('BIP2-14：脏 ledger 选项（字符串）→ 静默忽略，不抛错（回退旧行为 9 个）',
      [threw, disp ? disp.length : null], [false, 9])
  }

  // ── ⑤ 面板端到端：台账投影送达时只渲染当前 5 个 ──
  {
    const tree = renderFull({
      todos: null,
      catalog: CAT,
      sessionId: 'bip2-render',
      expanded: true,
      roundEpoch: { epochTime: E0 - 1 * MIN, seq: 13 },
      ledger: LEDGER,
      now,
    })
    check('BIP2-15：面板端到端（摘要读不到 + 台账投影）→ 只渲染 bi 1 行',
      agentRowsOf(tree).map((row) => row.props['data-agent-id']), ['bi-persist-fix'])
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// [BIP3] 2026-11-26 形态契约：宿主侧投影视图 →（两条通道）→ 客户端解析
//
// 用户第二次复验仍显示 9 个（宿主 20:42 启动晚于部署、磁盘台账充足）。复盘定论：
//   · ledgerSnapshot 是 summary:false 的「控制帧/历史首帧」通道，客户端那一侧
//     实测没有拿到值（面板看到的仍是纪元起点 9 个），即**通道不可用**；
//   · 而 summary:true 的摘要通道是**实证可用**的（subagentLastEvent 一直靠它）；
//   · 且客户端解析对「投影 state 形状 / 变体字段」原本没有契约断言（只测了理想输入）。
// 修法：新增 summary:true 的 `subagentSettleFacts` 紧凑投影（宿主 lib/projection.mjs），
// 客户端读到两条通道的并集；本节直接**用宿主真实视图/真实契约函数**喂客户端解析，
// 不是自己构造的理想输入。
// ══════════════════════════════════════════════════════════════════════════════
console.log('\n[BIP3] 形态契约：宿主视图 → 客户端解析（两条通道 + 生产形态端到端）')
{
  const { displayBatchesOf, batchesOf, settleFactsOf, mergeSettleFacts,
    settleFactOf, ledgerSettleFactsOf, BATCH_IDLE_GAP_MS } = mod.__test
  const MIN = 60000
  const E0 = 1795665000000
  const now = E0 + 490 * MIN
  const GAP = BATCH_IDLE_GAP_MS
  const idsOf = (entries) => entries.map((entry) => entry.id)
  const agent = (id, offsetMin) => ({ id, createdAt: E0 + offsetMin * MIN, mode: 'continuable', name: id })
  const CAT = [
    agent('card-trunc-fix', 0), agent('card-plainwords', 25), agent('design-doc-writer', 57),
    agent('model-tier-card', 86), agent('trunc-cure', 304), agent('wf-research', 308),
    agent('stale-running-fix', 431), agent('batch-idle-round', 444), agent('bi-persist-fix', 470),
  ]
  const EXPECT = ['trunc-cure', 'wf-research', 'stale-running-fix', 'batch-idle-round', 'bi-persist-fix']
  const batches = batchesOf(CAT)
  const flat = batches.flat()
  const epochOpt = { epoch: { epochTime: E0 - 1 * MIN, seq: 13 } }

  // ── ① 真实宿主视图（gate.readLedgerSnapshotByKey）→ 客户端解析 ──
  {
    const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs')
    const os = await import('node:os')
    const pathMod = await import('node:path')
    const root = mkdtempSync(pathMod.join(os.tmpdir(), 'tp-bip3-'))
    const key = 'bip3-contract-session'
    const dir = pathMod.join(root, '.dsh', 'team-preflight', 'sessions', key)
    mkdirSync(dir, { recursive: true })
    // 真实台账行形状（gate appendJsonLine 的口径）
    const rows = [
      { kind: 'start', agentId: 'a1', runId: 'a1-r1', name: 'a1', createdAt: E0, sessionKey: key },
      { kind: 'end', agentId: 'a1', runId: 'a1-r1', endedAt: E0 + 10 * MIN, stopReason: 'completed', sessionKey: key },
      { kind: 'start', agentId: 'a2', runId: 'a2-r1', name: 'a2', createdAt: E0 + 20 * MIN, sessionKey: key },
      { kind: 'start', agentId: 'a2', runId: 'a2-r2', name: 'a2', createdAt: E0 + 30 * MIN, sessionKey: key },
    ]
    writeFileSync(pathMod.join(dir, 'ledger.jsonl'), rows.map((row) => JSON.stringify(row)).join('\n') + '\n')
    process.env.DSH_TP_HOME = root
    try {
      const gate = await import('../lib/gate.mjs')
      const view = gate.readLedgerSnapshotByKey(key)
      ok('BIP3-1：真实台账视图形状 = { epoch, agents:[{id,…,endedAt,status}] }',
        view !== null && Array.isArray(view.agents) && view.agents[0] !== undefined
        && typeof view.agents[0].id === 'string' && 'endedAt' in view.agents[0])
      // ① ledgerSnapshot 通道：客户端解析真实视图
      const fromView = settleFactsOf(view)
      check('BIP3-2：客户端解析真实台账视图 → {a1 收工/a2 未收工}（ledgerSnapshot 通道）',
        [fromView.get('a1').open, fromView.get('a1').endedAt, fromView.get('a2').open, fromView.get('a2').endedAt],
        [false, E0 + 10 * MIN, true, null])
      // ② settleFacts 摘要通道：宿主 settleFactsOfSnapshot(真实视图) → 客户端解析，结果同表
      const projection = await import('../lib/projection.mjs')
      const compact = projection.settleFactsOfSnapshot(view)
      // 一行一个 run：a1 一个已收工 run、a2 两个未收工 run → 3 行；v2 带 run 创建时刻
      check('BIP3-3：摘要投影紧凑值形状 { v:2, runs:[[id, createdAt, endedAt|null], …] }',
        [compact.v, compact.runs.length, compact.runs[0][0], compact.runs[0][1], compact.runs[0][2], compact.runs[2][2]],
        [2, 3, 'a1', E0, E0 + 10 * MIN, null])
      const fromSummary = settleFactsOf(compact)
      check('BIP3-4：两条通道解析出同一张 settle 表（形态契约）',
        JSON.stringify([...fromView.entries()].sort()), JSON.stringify([...fromSummary.entries()].sort()))
    } finally {
      delete process.env.DSH_TP_HOME
    }
  }

  // ── ② 通道不可用时安全降级（投影 state / 未知形状 / 脏值 → 空表、不抛错）──
  {
    const stateShape = { sessionId: 's', tick: 7827 }
    let threw = false
    let empty = null
    try { empty = settleFactsOf(stateShape) } catch { threw = true }
    check('BIP3-5：投影 state 形状 {sessionId,tick} → 空表（通道未送达时安全降级，不抛错）',
      [threw, empty instanceof Map, empty.size], [false, true, 0])
    check('BIP3-6：变体/脏形状容错（agentId+ended / JSON 字符串 / 数组 / 垃圾）',
      [settleFactsOf([{ agentId: 'x', ended: 500 }]).get('x'),
        settleFactsOf(JSON.stringify({ v: 1, runs: [['y', null]] })).get('y'),
        settleFactsOf('{bad json').size, settleFactsOf(null).size, settleFactsOf(42).size],
      [{ open: false, endedAt: 500 }, { open: true, endedAt: null }, 0, 0, 0])
  }

  // ── ③ 合并规则：任一份 open → open；都收工取更晚 endedAt ──
  {
    const a = new Map([['m1', { open: false, endedAt: 100 }], ['m2', { open: false, endedAt: 300 }]])
    const b = new Map([['m1', { open: true, endedAt: null }], ['m2', { open: false, endedAt: 200 }]])
    const merged = mergeSettleFacts(a, b)
    check('BIP3-7：双通道合并保守优先（open 胜 / 晚 endedAt 胜）',
      [merged.get('m1'), merged.get('m2')],
      [{ open: true, endedAt: null }, { open: false, endedAt: 300 }])
  }

  // ── ④ 生产形态端到端：**只**给摘要通道（父会话摘要里的 subagentSettleFacts），
  //      不给 ledgerSnapshot 投影值 —— 仍应显示 trunc-cure..bi 5 个 ──
  {
    // 宿主 settleFactsOfSnapshot 同形状的值（trunc-cure 首 run 无 end、bi 在跑）
    const COMPACT = { v: 1, runs: [
      ['card-trunc-fix', E0 + 15 * MIN], ['card-plainwords', E0 + 44 * MIN],
      ['design-doc-writer', E0 + 65 * MIN], ['model-tier-card', E0 + 103 * MIN],
      ['trunc-cure', null], ['trunc-cure', E0 + 333 * MIN], ['wf-research', E0 + 317 * MIN],
      ['stale-running-fix', E0 + 443 * MIN], ['batch-idle-round', E0 + 458 * MIN],
      ['bi-persist-fix', E0 + 484 * MIN], ['bi-persist-fix', null],
    ] }
    const fromSummary = settleFactsOf(COMPACT)
    check('BIP3-8：摘要通道事实 → 切点停在 trunc-cure 之前（idleAt = 13:49+120s）',
      idsOf(displayBatchesOf(batches, undefined, now, 'bip3-summary', { ...epochOpt, ledgerFacts: fromSummary })), EXPECT)
    const stubById = { 'bip3-render': { origin: 'session', projectionValues: { subagentSettleFacts: COMPACT } } }
    const storage = (() => {
      const map = new Map()
      return {
        get length() { return map.size },
        key(i) { const ks = Array.from(map.keys()); return i >= 0 && i < ks.length ? ks[i] : null },
        getItem(k) { return map.has(k) ? map.get(k) : null },
        setItem(k, v) { map.set(String(k), String(v)) },
        removeItem(k) { map.delete(k) },
        _map: map,
      }
    })()
    fakeWindow.localStorage = storage
    let tree = null
    try {
      tree = renderFull({
        todos: null,
        catalog: CAT,
        sessionId: 'bip3-render',
        expanded: true,
        roundEpoch: { epochTime: E0 - 1 * MIN, seq: 13 },
        // 不给 ledger 投影：模拟「ledgerSnapshot 通道未送达」的真实形态
        useSessions: (selector) => selector({ byId: stubById }),
        now,
      })
    } finally {
      delete fakeWindow.localStorage
    }
    check('BIP3-9【向后兼容】v1 两元组摘要值（无 createdAt）→ 仍按「open 优先」渲染 trunc-cure..bi 5 行',
      agentRowsOf(tree).map((row) => row.props['data-agent-id']), EXPECT)
    const diagRaw = storage.getItem('tp-batch-idle-diag:bip3-render')
    let diag = null
    try { diag = JSON.parse(diagRaw) } catch {}
    // 【分段架构变更】面包屑 v6 → v7：新增 segmentsN / curBatchN（分段批数 / 当前批号）；
    // rev 标记改为构建常量 CLIENT_REV（W5-P2-06：旧写死 'v7-segments'。
    // 旧字段（cutIdx/blockIdx/blockWhy/factsN/seed/n/first/last）语义不变。
    ok('BIP3-10：诊断面包屑 v7（rev/分段批数 segmentsN/curBatchN + 判据中间值 cutIdx/blockIdx/blockWhy/factsN/seed + 固定键）',
      diag !== null && diag.v === 7 && diag.rev === mod.__test.CLIENT_REV && diag.factsN > 0
      && diag.mode === 'latestDispatch'
      && diag.segmentsN === 5 && diag.curBatchN === 5
      && diag.cutIdx === 4 && diag.blockIdx === 4 && diag.blockWhy === 'running'
      && diag.reset === false && diag.seed === 4 && diag.settleRunLen === 2
      && diag.entriesLen === 9 && diag.catalogLen === 9 && diag.sumsLen === 1
      && diag.n === 5 && diag.first === 'trunc-cure' && diag.last === 'bi-persist-fix'
      && Boolean(storage.getItem('tp-batch-idle-diag:last')))
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// [BIP4] 2026-11-26 第二道磁盘锚：轮起点 **id** 持久化（不依赖时钟/时间比较）
//
// 第三次复验暴露的形态差异说明「只记 idleAt 时间戳」不够稳：时钟回拨、catalog
// 替换、投影空值任一环节都会让「按时间找下标」失配。故再记一份**轮起点 agent id**
// （与 M8 轮边界同款「按 id 锚」），重启后直接按 id 在当前 entries 里找下标。
// ══════════════════════════════════════════════════════════════════════════════
console.log('\n[BIP4] 轮起点 id 持久化（第二道磁盘锚）')
{
  const {
    displayBatchesOf, batchesOf, writeBatchIdleStart, readBatchIdleStart,
    batchIdleStartKeyOf, BATCH_IDLE_START_PREFIX, BATCH_IDLE_STORAGE_TTL_MS,
  } = mod.__test
  const MIN = 60000
  const E0 = 1795665000000
  const now = E0 + 490 * MIN
  const idsOf = (entries) => entries.map((entry) => entry.id)
  const agent = (id, offsetMin) => ({ id, createdAt: E0 + offsetMin * MIN, mode: 'continuable', name: id })
  const CAT = [
    agent('card-trunc-fix', 0), agent('card-plainwords', 25), agent('design-doc-writer', 57),
    agent('model-tier-card', 86), agent('trunc-cure', 304), agent('wf-research', 308),
    agent('stale-running-fix', 431), agent('batch-idle-round', 444), agent('bi-persist-fix', 470),
  ]
  const entries = batchesOf(CAT).flat()
  const epochOpt = { epoch: { epochTime: E0 - 1 * MIN, seq: 13 } }
  const makeStorage = () => makeStorageShared()
  const loadClient = (storage) => {
    let sp = null
    const win = { __ModuleLoader__: { load(i) { sp = i } } }
    if (storage !== undefined) win.localStorage = storage
    new Function('window', source)(win)
    return sp.factory(requireFn)
  }
  const storage = makeStorage()
  const cli = loadClient(storage)
  // ① 写：轮起点 id 落盘（形状 + 键）
  check('BIP4-1：轮起点 id 落盘形状 {roundStartId, idleAt, updatedAt} / 键前缀',
    [cli.__test.writeBatchIdleStart('bip4-a', entries, 4, E0 + 105 * MIN, now),
      JSON.parse(storage.getItem(BATCH_IDLE_START_PREFIX + 'bip4-a')),
      batchIdleStartKeyOf('bip4-a')],
    [true, { roundStartId: 'trunc-cure', idleAt: E0 + 105 * MIN, updatedAt: now }, 'tp-batch-idle-start:bip4-a'])
  // ② 单调：更早 idleAt 不覆盖；同值去抖
  check('BIP4-2：单调不回退（更早 idleAt 被拒 / 同值去抖）',
    [cli.__test.writeBatchIdleStart('bip4-a', entries, 2, E0 + 50 * MIN, now),
      cli.__test.writeBatchIdleStart('bip4-a', entries, 4, E0 + 105 * MIN, now)],
    [false, false])
  // ③ 重启：**完全没有 settle 事实**（投影两条通道都空）→ 只靠轮起点 id 仍切在 trunc-cure
  const post = loadClient(storage)
  check('BIP4-3【重启兜底】无任何 settle 事实 + 无 idleAt 种子 → 按轮起点 id 找下标，仍显示 trunc-cure..bi 5 个',
    idsOf(post.__test.displayBatchesOf(post.__test.batchesOf(CAT), undefined, now, 'bip4-a', epochOpt)),
    ['trunc-cure', 'wf-research', 'stale-running-fix', 'batch-idle-round', 'bi-persist-fix'])
  // ④ 正常渲染时切点算出即自动写 id 锚（epoch 路径）
  const auto = loadClient(makeStorage())
  const facts = new Map([
    ['card-trunc-fix', { open: false, endedAt: E0 + 15 * MIN }],
    ['card-plainwords', { open: false, endedAt: E0 + 44 * MIN }],
    ['design-doc-writer', { open: false, endedAt: E0 + 65 * MIN }],
    ['model-tier-card', { open: false, endedAt: E0 + 103 * MIN }],
    ['trunc-cure', { open: true, endedAt: null }],
  ])
  auto.__test.displayBatchesOf(auto.__test.batchesOf(CAT), undefined, now, 'bip4-auto', { ...epochOpt, ledgerFacts: facts })
  const autoStore = auto.__test.readBatchIdleStart('bip4-auto', now)
  check('BIP4-4：现算切点自动写 id 锚（roundStartId = 切点上的 agent）',
    autoStore === null ? null : autoStore.roundStartId, 'trunc-cure')
  // ⑤ TTL 过期 → 忽略并回收键
  const ttlStore = makeStorage()
  const tcli = loadClient(ttlStore)
  ttlStore.setItem(BATCH_IDLE_START_PREFIX + 'bip4-ttl', JSON.stringify({
    roundStartId: 'trunc-cure', idleAt: E0, updatedAt: now - (BATCH_IDLE_STORAGE_TTL_MS + 1000) }))
  check('BIP4-5：TTL 过期 → 读 null 且键被回收',
    [tcli.__test.readBatchIdleStart('bip4-ttl', now), ttlStore.getItem(BATCH_IDLE_START_PREFIX + 'bip4-ttl')], [null, null])
}


// ══════════════════════════════════════════════════════════════════════════════
// [REW] 2026-11-26 回滚感知（50-回滚感知）
//
// 用户原话：「补缺口就好了啊，但是也不需要作废，因为本身 agentTeam 就会标记好，
// 只是我们进度的插件需要修改记录」。
//
// 研究结论（取证见 50-回滚感知/处置.md）：**DSH 宿主没有回滚事件**——
// app.asar 里 branchGeneration / setActiveBranchGeneration 0 命中；会话事件词汇表
// （KNOWN_SESSION_EVENT_TYPES 59 条）无 rewind/rollback/branch 类事件；会话控制 API
// 无 rewind/revert/truncate。故本节测的是**降级方案**：
//   官方 turnOutline（主会话 turn/seq，strictly increasing）与 subagentCatalog（只增）
//   的**回退** + 二次确认 → 落「回滚点」标记 → 显示层只加标注 + 补回被丢的行。
// 本节同时钉死用户的三条底线：不删记录、不作废任务、无信号环境行为不变。
// ══════════════════════════════════════════════════════════════════════════════
console.log('\n[REW] 回滚感知：进度回退检测 + 显示层标注（不删记录 / 不作废任务）')
{
  const {
    turnProgressOf, rewindObservationOf, rewindRegressedOf, normalizeRewindHighWater,
    parseRewindHighWater, readRewindHighWater, writeRewindHighWater,
    parseRewindMark, readRewindMark, writeRewindMark, rewindCutIndexOf,
    abandonedRewindRowsOf, detectRewindForScope, REWIND_HW_PREFIX, REWIND_MARK_PREFIX,
    REWIND_CONFIRM_MS, REWIND_ROWS_CAP, REWIND_BADGE_TEXT, displayBatchesOf, batchesOf,
    REWIND_TTL_MS, BATCH_IDLE_GAP_MS,
  } = mod.__test
  const MIN = 60000
  const E0 = 1795665000000
  const now = E0 + 490 * MIN
  const idsOf = (entries) => entries.map((entry) => entry.id)
  const agent = (id, offsetMin) => ({ id, createdAt: E0 + offsetMin * MIN, mode: 'continuable', name: id })
  const makeStorage = () => makeStorageShared()
  const loadClient = (storage) => {
    let sp = null
    const win = { __ModuleLoader__: { load(i) { sp = i } } }
    if (storage !== undefined) win.localStorage = storage
    new Function('window', source)(win)
    return sp.factory(requireFn)
  }
  const CAT = [
    agent('pre-1', 0), agent('pre-2', 12), agent('old-branch-a', 40), agent('old-branch-b', 44),
  ]
  const OUTLINE_HW = [{ turn: 1, seq: 10 }, { turn: 2, seq: 40 }, { turn: 3, seq: 90 }]

  // ── ① 主会话进度读取（官方 turnOutline，两种官方形态都要吃得下）──
  {
    check('REW-1a：turnOutline wire view（turns 数组）→ 取最大 turn 的 {turn, seq}',
      turnProgressOf([{ turn: 1, seq: 10 }, { turn: 2, seq: 40 }]), { turn: 2, seq: 40 })
    check('REW-1b：turnOutline projection state（{turns,draft}）同样可读',
      turnProgressOf({ turns: OUTLINE_HW, draft: '写一半' }), { turn: 3, seq: 90 })
    check('REW-1c：脏值 / 空 / 缺 turn → null（读不到 ≠ 回退）',
      [turnProgressOf(null), turnProgressOf('x'), turnProgressOf([{ turn: 'a' }]), turnProgressOf([])],
      [null, null, null, null])
  }

  // ── ② 观测原料：与显示同源（batches.flat()）+ 脏值防御 ──
  {
    const obs = rewindObservationOf({ turnOutline: OUTLINE_HW, catalog: CAT })
    check('REW-2a：observation = {turn 3, seq 90, count 4, rows 4, 两轴可读}',
      [obs.turn, obs.seq, obs.count, obs.rows.length, obs.turnReadable, obs.catalogReadable],
      [3, 90, 4, 4, true, true])
    const dirty = rewindObservationOf({ turnOutline: null, catalog: 'bad' })
    check('REW-2b：两个轴都读不到 → 两轴 readable=false（回滚层静默的前提）',
      [dirty.turnReadable, dirty.catalogReadable, dirty.count, dirty.turn, dirty.seq],
      [false, false, null, null, null])
    const capped = rewindObservationOf({
      catalog: Array.from({ length: REWIND_ROWS_CAP + 20 }, (_, i) => agent('a' + i, i)),
    })
    check('REW-2c：行快照封顶 REWIND_ROWS_CAP（localStorage 体积有界）',
      [capped.count, capped.rows.length], [REWIND_ROWS_CAP + 20, REWIND_ROWS_CAP])
  }

  // ── ③ 回退判据（三轴，先命中先返回；任一侧不可读 → null）──
  {
    const hw = { turn: 3, seq: 90, count: 4, rows: [], at: E0 }
    check('REW-3a：turn 变小 → axis=turn（会话进度真的退回去了）',
      rewindRegressedOf(hw, { turn: 2, seq: 999, count: 9 }), { axis: 'turn', from: 3, to: 2 })
    check('REW-3b：同 turn 但 seq 变小 → axis=seq（同一轮的日志位置回退）',
      rewindRegressedOf(hw, { turn: 3, seq: 60, count: 4 }), { axis: 'seq', from: 90, to: 60 })
    check('REW-3c：目录变小 → axis=catalog（旧分支 catalog 记录被丢弃）',
      rewindRegressedOf(hw, { turn: 3, seq: 90, count: 2 }), { axis: 'catalog', from: 4, to: 2 })
    check('REW-3d：持平 / 前进 / 读不到 → null（不误报）',
      [rewindRegressedOf(hw, { turn: 3, seq: 90, count: 4 }),
        rewindRegressedOf(hw, { turn: 4, seq: 120, count: 6 }),
        rewindRegressedOf(hw, { turn: null, seq: null, count: null }),
        rewindRegressedOf(null, { turn: 1, seq: 1, count: 1 })],
      [null, null, null, null])
    // ⚠ 关键保守判据：整表变空更可能是「投影首帧未到 / 历史回载中」的瞬时抖动，
    // 宁可漏报不误报（用户规则：宁可多显示，不误清记录）。
    check('REW-3e：目录整表变空（count 0）**不算**回退（防瞬时抖动误标）',
      rewindRegressedOf(hw, { turn: 3, seq: 90, count: 0 }), null)
  }

  // ── ④ 高水位持久化：只前进 / 等值去抖 / TTL 回收 / 退化作用域不写 ──
  {
    const storage = makeStorage()
    const cli = loadClient(storage)
    const T = cli.__test
    const wrote1 = T.writeRewindHighWater('rew-hw', T.rewindObservationOf({ turnOutline: OUTLINE_HW, catalog: CAT }), now, {})
    const stored = JSON.parse(storage.getItem(REWIND_HW_PREFIX + 'rew-hw'))
    check('REW-4a：高水位落盘形状 {v,turn,seq,count,rows,at,pending} + 键前缀',
      [wrote1, stored.v, stored.turn, stored.seq, stored.count, stored.rows.length, stored.pending,
        T.rewindHighWaterKeyOf('rew-hw')],
      [true, 1, 3, 90, 4, 4, null, 'tp-rewind-hw:rew-hw'])
    check('REW-4b：等值去抖（同观测再写 → 不写盘）',
      T.writeRewindHighWater('rew-hw', T.rewindObservationOf({ turnOutline: OUTLINE_HW, catalog: CAT }), now, {}), false)
    // 回退观测**不得**拉低高水位（否则回滚前的行快照就丢了）
    const shrank = T.writeRewindHighWater('rew-hw', T.rewindObservationOf({ catalog: CAT.slice(0, 2) }), now, { pending: { axis: 'catalog', from: 4, to: 2, at: now } })
    const afterShrink = JSON.parse(storage.getItem(REWIND_HW_PREFIX + 'rew-hw'))
    check('REW-4c：回退观测不拉低高水位（行快照保住，只记 pending 候选）',
      [shrank, afterShrink.count, afterShrink.rows.length, afterShrink.pending.axis],
      [true, 4, 4, 'catalog'])
    check('REW-4d：退化作用域（__global__）不读写持久键（A-18 同款跨会话安全）',
      [T.writeRewindHighWater('__global__', T.rewindObservationOf({ catalog: CAT }), now, {}),
        T.readRewindHighWater('__global__', now),
        storage.getItem(REWIND_HW_PREFIX + '__global__')], [false, null, null])
    // TTL：7 天前的记录 → 读 null 且键被回收
    const ttlStorage = makeStorage()
    const tcli = loadClient(ttlStorage)
    ttlStorage.setItem(REWIND_HW_PREFIX + 'rew-ttl', JSON.stringify({ v: 1, turn: 3, seq: 90, count: 4, rows: [], at: now - (REWIND_TTL_MS + 1000), pending: null }))
    check('REW-4e：TTL 过期 → 读 null 且键被回收',
      [tcli.__test.readRewindHighWater('rew-ttl', now), ttlStorage.getItem(REWIND_HW_PREFIX + 'rew-ttl')], [null, null])
  }

  // ── ⑤ 二次确认：瞬时抖动不落标记，持续回退才落（回滚是终态，抖动会自愈）──
  {
    const storage = makeStorage()
    const cli = loadClient(storage)
    const T = cli.__test
    const hwInput = { turnOutline: OUTLINE_HW, catalog: CAT }
    // 第 1 帧：正常 → 落高水位
    T.detectRewindForScope('rew-confirm', hwInput, now)
    // 第 2 帧：turn 回退（2 < 3）→ 只记候选，不落标记
    const regressed1 = { turnOutline: [{ turn: 1, seq: 10 }, { turn: 2, seq: 40 }], catalog: CAT }
    const mark1 = T.detectRewindForScope('rew-confirm', regressed1, now + 100)
    // 第 3 帧：**恢复**到原值（抖动自愈）→ 候选清空、仍无标记
    T.detectRewindForScope('rew-confirm', hwInput, now + 200)
    const pendingCleared = JSON.parse(storage.getItem(REWIND_HW_PREFIX + 'rew-confirm')).pending
    // 第 4/5 帧：持续回退，跨过 REWIND_CONFIRM_MS → 坐实回滚
    const markA = T.detectRewindForScope('rew-confirm', regressed1, now + 300)
    const markB = T.detectRewindForScope('rew-confirm', regressed1, now + 300 + REWIND_CONFIRM_MS)
    check('REW-5a：首次回退只记候选（不落标记）',
      [mark1, pendingCleared, markA], [null, null, null])
    check('REW-5b：同一形态回退持续 ≥ REWIND_CONFIRM_MS → 落回滚标记（axis=turn）',
      markB === null ? null : [markB.axis, markB.from, markB.to, markB.at], ['turn', 3, 2, now])
    check('REW-5c：坐实后高水位复位到当前事实（不重复命中同一次回退）',
      (() => {
        const hw = JSON.parse(storage.getItem(REWIND_HW_PREFIX + 'rew-confirm'))
        return [hw.turn, hw.pending]
      })(), [2, null])
  }

  // ── ⑥ 标记：被回滚丢掉的旧分支行 = 高水位有、当前 catalog 无 ──
  {
    const storage = makeStorage()
    const cli = loadClient(storage)
    const T = cli.__test
    const hw = { turn: 3, seq: 90, count: 4, rows: CAT, at: E0 + 45 * MIN }
    const current = [{ id: 'pre-1', createdAt: E0 }]
    const abandoned = T.abandonedRewindRowsOf({ at: E0 + 45 * MIN, rows: hw.rows }, current.map((row) => row.id))
    check('REW-6a：回滚前批次行 = 快照里有、当前 catalog 没有的（只补不删）',
      abandoned.map((row) => row.id), ['pre-2', 'old-branch-a', 'old-branch-b'])
    check('REW-6b：仍然存在的行**不**进回滚前批次（新 agent / 现存旧 agent 都不误标）',
      T.abandonedRewindRowsOf({ at: E0, rows: CAT }, CAT.map((row) => row.id)), [])
    const mk = T.writeRewindMark('rew-mark', { at: E0 + 45 * MIN, axis: 'turn', from: 3, to: 2, rows: hw.rows }, now)
    const storedMark = JSON.parse(storage.getItem(REWIND_MARK_PREFIX + 'rew-mark'))
    check('REW-6c：标记落盘形状 + 键前缀',
      [mk, storedMark.v, storedMark.at, storedMark.axis, storedMark.rows.length, T.rewindMarkKeyOf('rew-mark')],
      [true, 1, E0 + 45 * MIN, 'turn', 4, 'tp-rewind:rew-mark'])
    check('REW-6d：标记只向未来移动（更早 at 被拒，同值去抖）',
      [T.writeRewindMark('rew-mark', { at: E0 + 10 * MIN, axis: 'turn', from: 3, to: 2, rows: [] }, now),
        T.writeRewindMark('rew-mark', { at: E0 + 45 * MIN, axis: 'turn', from: 3, to: 2, rows: hw.rows }, now)],
      [false, false])
    check('REW-6e：脏标记 → null；空 rows 标记也合法（只切轮、不补行）',
      [T.normalizeRewindMark(null), T.normalizeRewindMark({ axis: 'turn' }), T.normalizeRewindMark({ at: E0, rows: [] }).rows.length],
      [null, null, 0])
    // 标记也要有 TTL（否则「天数级旧标记」会一直把新轮切在很久以前）
    const ttlMarkStore = makeStorage()
    const tcli = loadClient(ttlMarkStore)
    tcli.__test.writeRewindMark('rew-mark-ttl', { at: E0, axis: 'turn', from: 3, to: 2, rows: [] }, now)
    ttlMarkStore.setItem(REWIND_MARK_PREFIX + 'rew-mark-ttl',
      JSON.stringify({ ...JSON.parse(ttlMarkStore.getItem(REWIND_MARK_PREFIX + 'rew-mark-ttl')), updatedAt: now - (REWIND_TTL_MS + 1000) }))
    check('REW-6f：标记 TTL 过期 → 读 null 且键被回收',
      [tcli.__test.readRewindMark('rew-mark-ttl', now), ttlMarkStore.getItem(REWIND_MARK_PREFIX + 'rew-mark-ttl')], [null, null])
  }

  // ── ⑦ 回滚点 → 强切轮点（与纪元 / 批空闲取更晚；且绝不把面板切成空）──
  {
    const entries = batchesOf([
      agent('a', 0), agent('b', 10), agent('c', 20), agent('d', 300), agent('e', 305),
    ]).flat()
    check('REW-7a：回滚点之后首个条目下标 = 切轮切点（回滚点前都算回滚前批次）',
      rewindCutIndexOf(entries, { at: E0 + 100 * MIN }), 3)
    check('REW-7b：回滚点之后还没派发 → -1（**不切开面板**：宁可多显示，不误清记录）',
      [rewindCutIndexOf(entries, { at: E0 + 400 * MIN }), rewindCutIndexOf(entries, null)], [-1, -1])
    // 与纪元取更晚
    const lateRewind = { at: E0 + 100 * MIN }
    const epochEarly = { epoch: { epochTime: E0 - 1 * MIN, seq: 1 } }
    check('REW-7c：回滚点比纪元晚 → 回滚切点生效（只剩回滚后派发的 d/e）',
      idsOf(displayBatchesOf(batchesOf([agent('a', 0), agent('b', 10), agent('c', 20), agent('d', 300), agent('e', 305)]), undefined, now, 'rew-cut', { ...epochEarly, rewind: lateRewind })),
      ['d', 'e'])
    check('REW-7d：纪元比回滚点晚 → 纪元胜出（取更晚者，回滚不压过用户确认的新轮）',
      idsOf(displayBatchesOf(batchesOf([agent('a', 0), agent('b', 10), agent('c', 20), agent('d', 300), agent('e', 305)]), undefined, now, 'rew-cut2', { epoch: { epochTime: E0 + 200 * MIN, seq: 9 }, rewind: lateRewind })),
      ['d', 'e'])
    // 与批空闲取更晚：a/b/c 全部收工后 120s 空闲，d/e 是空闲后新派发 → 批空闲切点=index 3
    const idle = new Map([
      ['a', { open: false, endedAt: E0 + 15 * MIN }],
      ['b', { open: false, endedAt: E0 + 25 * MIN }],
      ['c', { open: false, endedAt: E0 + 35 * MIN }],
    ])
    const cat = [agent('a', 0), agent('b', 10), agent('c', 20), agent('d', 300), agent('e', 305)]
    const idleWin = displayBatchesOf(batchesOf(cat), undefined, now, 'rew-cut3', { ledgerFacts: idle, rewind: { at: E0 + 5 * MIN } })
    check('REW-7e：批空闲切点比回滚点晚 → 批空闲胜出（与回滚取更晚，两者都只前移）',
      idsOf(idleWin), ['d', 'e'])
    const rewindWin = displayBatchesOf(batchesOf(cat), undefined, now, 'rew-cut4', { ledgerFacts: idle, rewind: { at: E0 + 302 * MIN } })
    check('REW-7f：回滚点比批空闲晚 → 回滚胜出（回滚后=新轮，实测同一套「取更晚」语义）',
      idsOf(rewindWin), ['e'])
    check('REW-7g：无回滚标记时 displayBatchesOf 与既有实现逐字等价（旧轮不回归）',
      idsOf(displayBatchesOf(batchesOf(cat), undefined, now, 'rew-cut5', { ledgerFacts: idle })),
      idsOf(displayBatchesOf(batchesOf(cat), undefined, now, 'rew-cut6', { ledgerFacts: idle, rewind: null })))
  }

  // ── ⑧ 端到端渲染：回滚前批次行「补显示 + 打标」，新 agent 不受影响，任务板不动 ──
  {
    const storage = makeStorage()
    fakeWindow.localStorage = storage
    try {
      const scope = 'rew-render'
      const markAt = E0 + 45 * MIN
      // 回滚前那一刻见到的 4 个 agent（其中 old-branch-a/b 被回滚丢掉）
      mod.__test.writeRewindMark(scope, { at: markAt, axis: 'turn', from: 3, to: 2, rows: [
        agent('pre-1', 0), agent('pre-2', 12), agent('old-branch-a', 40), agent('old-branch-b', 44),
      ] }, now)
      // 回滚后的新分支：pre-1 / pre-2 仍在 catalog，另有新派发 new-1
      const catalog = [agent('pre-1', 0), agent('pre-2', 12), agent('new-1', 320)]
      const team = { enabled: true, tasks: [
        { id: 'task-old', subject: '旧分支任务', status: 'in_progress', ownerId: 'old-branch-a', ownerName: 'old-branch-a' },
        { id: 'task-new', subject: '新分支任务', status: 'in_progress', ownerId: 'new-1', ownerName: 'new-1' },
      ] }
      const tree = renderFull({
        todos: null, team, catalog, sessionId: scope, expanded: true, now,
        turnOutline: [{ turn: 1, seq: 10 }, { turn: 2, seq: 40 }],
      })
      const rows = agentRowsOf(tree)
      const rewoundRows = rows.filter((row) => row.props['data-agent-rewind'] === 'true')
      check('REW-8a：回滚前批次行被**补显示**并打标（不删记录：old-branch-a/b 仍在列表里）',
        rewoundRows.map((row) => row.props['data-agent-id']), ['old-branch-a', 'old-branch-b'])
      check('REW-8b：行尾徽标文案 = 「（回滚前批次）」（只加标签，不改行状态）',
        collectText(rewoundRows[0]).join('|').includes(REWIND_BADGE_TEXT), true)
      const liveRows = rows.filter((row) => row.props['data-agent-rewind'] === 'false')
      check('REW-8c：当前轮 agent（含回滚后新派发的 new-1）**不受影响**，不带徽标',
        [liveRows.map((row) => row.props['data-agent-id']).includes('new-1'),
          collectText(liveRows).join('|').includes(REWIND_BADGE_TEXT)],
        [true, false])
      const sharedText = collectText(sectionOf(tree, 'shared-tasks')).join('|')
      check('REW-8d：任务板**一行不动**（旧分支任务照旧显示，本插件不重复作废）',
        [sharedText.includes('旧分支任务'), sharedText.includes('新分支任务')], [true, true])
      // 进度条只算本轮：3 个本轮 agent（pre-1/pre-2/new-1），不含回滚前批次的 2 个补行
      const triggerText = collectText(tree.children[0]).join('|')
      // 本轮 = 回滚点之后派发的 new-1（pre-1/pre-2 被回滚切点切出本轮，但仍在 catalog
      // 里 → 不打徽标、也不计入本轮）；回滚前批次补行的 2 个**不**计入百分比。
      check('REW-8e：进度条口径仍按**本轮**（0/1，不含回滚前批次补行）',
        triggerText.includes('0/1'), true)
      check('REW-8f：仍在 catalog 里的旧 agent（pre-1/pre-2）**不**被误标为回滚前批次',
        rows.filter((row) => row.props['data-agent-id'] === 'pre-1' || row.props['data-agent-id'] === 'pre-2')
          .map((row) => row.props['data-agent-rewind']), [])
    } finally {
      delete fakeWindow.localStorage
    }
  }

  // ── ⑨ 无信号环境降级：行为与现状**逐字一致**（不检测、不落键、无徽标）──
  {
    const storage = makeStorage()
    fakeWindow.localStorage = storage
    try {
      const scope = 'rew-nosignal'
      // 真正无信号形态：旧宿主既没有 turnOutline，也读不到 subagentCatalog。
      const tree = renderFull({ todos: null, team: { enabled: true, tasks: [] }, catalog: null, sessionId: scope, expanded: true, now })
      const rows = agentRowsOf(tree)
      const rewindKeys = Array.from(storage._map.keys()).filter((key) => key.indexOf('tp-rewind') === 0)
      const agentRowCount = rows.filter((row) => row !== null && row !== undefined
        && row.props !== undefined && row.props['data-agent-id'] !== undefined).length
      check('REW-9a：两个轴都无信号（旧宿主）→ 不落任何 tp-rewind* 键，面板照常渲染空状态',
        [agentRowCount, rewindKeys.length, tree !== null], [0, 0, true])
      const treeWithCatalog = renderFull({ todos: null, team: { enabled: true, tasks: [] }, catalog: [agent('only-1', 0)], sessionId: 'rew-nosignal2', expanded: true, now })
      check('REW-9b：无信号 → 所有行 data-agent-rewind 均为 false（现状不变）',
        agentRowsOf(treeWithCatalog).map((row) => row.props['data-agent-rewind']), ['false'])
      // 有 catalog 但 turnOutline 读不到：仍然只记高水位、不误标（二次确认未成立）
      const storage2 = makeStorage()
      fakeWindow.localStorage = storage2
      const tree2 = renderFull({ todos: null, catalog: CAT, sessionId: 'rew-hw-only', expanded: true, now })
      const rows2 = agentRowsOf(tree2)
      check('REW-9c：只有 catalog（无 turnOutline）→ 只记高水位、不误标回滚（宁可漏报）',
        [rows2.every((row) => row.props['data-agent-rewind'] === 'false'),
          storage2._map.has(REWIND_HW_PREFIX + 'rew-hw-only'),
          Array.from(storage2._map.keys()).some((key) => key.indexOf(REWIND_MARK_PREFIX) === 0)],
        [true, true, false])
      // 退化作用域（面板拿不到 sessionId）：不读不写（A-18 同款）。
      // 注：renderFull 会给 sessionId 兜底一个 scope 名，故这里直接调 Panel。
      const storage3 = makeStorage()
      fakeWindow.localStorage = storage3
      Panel({
        useProjection: (key) => (key === 'subagentCatalog' ? CAT : undefined),
        __forceExpanded: true,
        __now: now,
      })
      check('REW-9d：退化作用域（无 sessionId）→ 不写 tp-rewind* 键（跨会话安全）',
        Array.from(storage3._map.keys()).filter((key) => key.indexOf('tp-rewind') === 0).length, 0)
    } finally {
      delete fakeWindow.localStorage
    }
  }


  // ── ⑪ 端到端链路：面板连续渲染 → 二次确认落标记 → 下一帧出现回滚前批次行 ──
  {
    const storage = makeStorage()
    fakeWindow.localStorage = storage
    try {
      const scope = 'rew-e2e'
      const catBefore = [agent('pre-1', 0), agent('pre-2', 12), agent('old-branch-a', 40)]
      const outlineBefore = [{ turn: 1, seq: 10 }, { turn: 2, seq: 40 }, { turn: 3, seq: 90 }]
      const catAfter = [agent('pre-1', 0)]
      const outlineAfter = [{ turn: 1, seq: 10 }, { turn: 2, seq: 40 }]
      const frame1 = renderFull({ todos: null, catalog: catBefore, sessionId: scope, expanded: true, now, turnOutline: outlineBefore })
      // 帧 2：回滚后（turn 3→2，catalog 从 3 条变 1 条）—— 首帧只记候选
      const frame2 = renderFull({ todos: null, catalog: catAfter, sessionId: scope, expanded: true, now: now + 100, turnOutline: outlineAfter })
      const markAfterFrame2 = mod.__test.readRewindMark(scope, now + 100)
      // 帧 3：同一回退持续 ≥ REWIND_CONFIRM_MS → 坐实回滚，本帧就补出回滚前批次行
      const frame3 = renderFull({ todos: null, catalog: catAfter, sessionId: scope, expanded: true, now: now + 100 + REWIND_CONFIRM_MS + 100, turnOutline: outlineAfter })
      const rows3 = agentRowsOf(frame3)
      check('REW-11a：面板链路 —— 帧 1 正常渲染、帧 2 只记候选（不误标）',
        // 帧 1 的显示行数受既有「轮次累积 / 降级并集」判据支配（这里 3 条相邻间隔
        // 都 > BATCH_GAP_MS 且无 timing → 降级并集只给最新段 1 行），与回滚层无关；
        // 本断言只关心「没有任何行被打标」。
        [agentRowsOf(frame1).every((row) => row.props['data-agent-rewind'] === 'false'),
          markAfterFrame2,
          agentRowsOf(frame2).filter((row) => row.props['data-agent-rewind'] === 'true').length],
        [true, null, 0])
      check('REW-11b：帧 3 二次确认成立 → 被回滚丢掉的 2 个旧分支 agent 补显示并打标',
        rows3.filter((row) => row.props['data-agent-rewind'] === 'true').map((row) => row.props['data-agent-id']),
        ['pre-2', 'old-branch-a'])
      check('REW-11c：标记已落盘（axis=turn，rows=被丢掉的行）',
        (() => {
          const mark = mod.__test.readRewindMark(scope, now + 5000)
          return mark === null ? null : [mark.axis, mark.from, mark.to, mark.rows.length]
        })(), ['turn', 3, 2, 2])
    } finally {
      delete fakeWindow.localStorage
    }
  }

  // ── ⑩ 静态护栏：回滚层只改显示口径（不删记录 / 不作废任务）──
  {
    ok('REW-10a：源码钉住「只加徽标 + 补显示」的形状（abandonedRewindRowsOf 接入渲染）',
      source.includes('abandonedRewindRowsOf(rewindMark')
      && source.includes('data-agent-rewind')
      && source.includes("const REWIND_BADGE_TEXT = '（回滚前批次）'"))
    ok('REW-10b：渲染路径**没有**任何过滤 / 删除回滚前批次的写法（只 concat，不 slice 掉）',
      source.includes('displayAgents = roundAgents.concat(rewoundRows)')
      && !source.includes('displayAgents.filter'))
    ok('REW-10c：检测在 displayBatchesOf 之前运行（本次渲染就能用上回滚切点）',
      source.indexOf('detectRewindForScope(panelScopeKey') < source.lastIndexOf('displayBatchesOf(batches, summaries, now, panelScopeKey'))
    ok('REW-10d：回滚标记 / 高水位键都在卸载清理清单里（不留占位）',
      source.includes('storageRemoveByPrefix(REWIND_HW_PREFIX)')
      && source.includes('storageRemoveByPrefix(REWIND_MARK_PREFIX)'))
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// [BIP5] 2026-11-26 实时实测：22:24 新 agent（距上批收工 2h15m）面板不切、7 个堆在一起
//
// 根因：台账**一行一个 run**，同一 agent 可能多行。旧口径「任一行未收工 → 在跑」
// 会把宿主重启丢了 end 的**孤儿 run** 当成在跑：
//   trunc-cure 17:10 的孤儿 run（宿主重启丢 end，17:30 resume 才收工）→ 前缀在
//   trunc-cure 处被永久阻断 → 切点卡死 → 之后所有新批都并进来（实测面板 7 个：
//   trunc-cure, wf, stale, batch, bi, rewind-aware, idle-test-probe）。
// 修法：按**最新一次 run**（max createdAt）判态 —— 最新 run 有 endedAt = 已收工；
// 最新 run 无 endedAt = 在跑。孤儿历史 run 不再影响判据。
// ══════════════════════════════════════════════════════════════════════════════
console.log('\n[BIP5] 按最新 run 判态（孤儿 open run 不再阻断切轮）')
{
  const { displayBatchesOf, batchesOf, settleFactsOf, settleFactOf } = mod.__test
  const MIN = 60000
  const E0 = 1795665967117 // 与真实会话纪元同量级
  const now = E0 + 640 * MIN
  const idsOf = (entries) => entries.map((entry) => entry.id)
  const agent = (id, offsetMin) => ({ id, createdAt: E0 + offsetMin * MIN, mode: 'continuable', name: id })
  // 真实形态（17:10 之后的 7 个 + 之前的 4 个）
  const CAT = [
    agent('card-trunc-fix', 0), agent('card-plainwords', 25), agent('design-doc-writer', 57),
    agent('model-tier-card', 86), agent('trunc-cure', 304), agent('wf-research', 308),
    agent('stale-running-fix', 431), agent('batch-idle-round', 444), agent('bi-persist-fix', 470),
    agent('rewind-aware', 573), agent('idle-test-probe', 619),
  ]
  // 台账行（一行一个 run）：trunc-cure 有一个孤儿 open run + 一次已收工 run
  const rows = [
    ['card-trunc-fix', 0, 15], ['card-plainwords', 25, 44], ['design-doc-writer', 57, 65],
    ['model-tier-card', 86, 103],
    ['trunc-cure', 304, null], ['trunc-cure', 324, 333],
    ['wf-research', 308, 317], ['stale-running-fix', 431, 443], ['batch-idle-round', 444, 458],
    ['bi-persist-fix', 470, 484], ['bi-persist-fix', 637, null],
    ['rewind-aware', 573, 600], ['idle-test-probe', 619, 620],
  ]
  const ledgerView = (override) => ({ epoch: null, agents: rows.map(([id, start, end]) => ({
    id, name: id, mode: 'unknown', createdAt: E0 + start * MIN,
    endedAt: end === null ? null : E0 + end * MIN, status: end === null ? 'running' : 'completed',
  })).map((row) => (override !== undefined && override.id === row.id ? { ...row, ...override } : row)) })
  // v2 摘要形态（宿主 settleFactsOfSnapshot 同形状）
  const summaryView = { v: 2, runs: rows.map(([id, start, end]) =>
    [id, E0 + start * MIN, end === null ? null : E0 + end * MIN]) }
  const factsFromLedger = settleFactsOf(ledgerView())
  const factsFromSummary = settleFactsOf(summaryView)
  const batches = batchesOf(CAT)
  const epochOpt = { epoch: { epochTime: E0 - 30 * MIN, seq: 13 } }

  check('BIP5-1：按最新 run 判态 —— trunc-cure 的孤儿 open run 被后一次收工覆盖（两通道一致）',
    [settleFactOf(undefined, 'trunc-cure', now, factsFromLedger),
      settleFactOf(undefined, 'trunc-cure', now, factsFromSummary),
      settleFactOf(undefined, 'bi-persist-fix', now, factsFromLedger).kind],
    [{ kind: 'settled', settledAt: E0 + 333 * MIN }, { kind: 'settled', settledAt: E0 + 333 * MIN }, 'running'])
  check('BIP5-2：ledger 视图与 v2 摘要两条通道解析出同一张事实表',
    JSON.stringify([...factsFromLedger.entries()].sort()), JSON.stringify([...factsFromSummary.entries()].sort()))
  // 当前实测形态：bi-persist-fix 最新 run 在跑（我这一轮）→ 在跑保护把它并入当前轮
  check('BIP5-3【实时形态】bi 最新 run 在跑 → 切点在 bi，显示 bi + 两个新 agent（不再卡在 trunc-cure 的 7 个）',
    idsOf(displayBatchesOf(batches, undefined, now, 'bip5-live', { ...epochOpt, ledgerFacts: factsFromLedger })),
    ['bi-persist-fix', 'rewind-aware', 'idle-test-probe'])
  // 收工后：22:24 的新 agent 距上批收工 2h15m → 必须切到它（用户验收点）
  const settledBi = settleFactsOf(ledgerView({ id: 'bi-persist-fix', endedAt: E0 + 510 * MIN, status: 'completed' }))
  check('BIP5-4【用户验收】bi 收工后 → 新 agent（idle-test-probe）距上批收工 19min ≥120s → 切到它，只显示 1 个',
    idsOf(displayBatchesOf(batches, settledBi === null ? [] : batches.flat(), now, 'bip5-live', { ...epochOpt, ledgerFacts: settledBi })),
    ['idle-test-probe'])
  // 反向守卫：不能因为「按最新 run」把真正在跑的最新 run 忽略
  check('BIP5-5：最新 run 未收工 → 仍判 running（在跑保护不失效）',
    settleFactOf(undefined, 'idle-test-probe', now,
      settleFactsOf({ v: 2, runs: [['idle-test-probe', E0 + 619 * MIN, null], ['idle-test-probe', E0 + 600 * MIN, E0 + 610 * MIN]] })),
    { kind: 'running', settledAt: null })
  // BIP-6：台账权威 —— 浏览器摘要里的「重启缓存 active」不能压过磁盘台账
  {
    const staleLive = { 'card-trunc-fix': { projectionValues: { subagentTiming: { settledMs: 5000, active: { since: now - 60 * MIN, through: now } }, subagentLastEvent: now - 60 * MIN } } }
    check('BIP5-6【BIP-6 台账权威】摘要说 running（重启前缓存的 active）+ 台账已收工 → 以台账为准 settled',
      settleFactOf(staleLive, 'card-trunc-fix', now, factsFromLedger),
      { kind: 'settled', settledAt: E0 + 15 * MIN })
    const dbg = mod.__test.batchIdleDebugOf(batches.flat(), staleLive, now, factsFromLedger)
    check('BIP5-7：batchIdleDebugOf 给出候选下标与阻断原因（本 fixture 在 bi 处被在跑保护阻断）',
      [dbg.candidateIdx, dbg.blockedIdx, dbg.blockedWhy], [8, 8, 'running'])
    // BIP-6：陈旧 open run（宿主重启丢 end 的旧 run）不再永久阻断
    const staleOpen = settleFactsOf({ v: 2, runs: [
      ['trunc-cure', E0 + 304 * MIN, E0 + 333 * MIN], // 先有一次收工（历史最晚 end = 333）
      ['trunc-cure', E0 + 340 * MIN, null],           // 之后又有一个 open run，但已经很老（>45min）
    ] })
    check('BIP5-8：陈旧 open run（起点 > STALE_RUNNING_MS）→ 按 stale 收工（取历史最晚 end），不再阻断',
      settleFactOf(undefined, 'trunc-cure', now, staleOpen),
      { kind: 'stale', settledAt: E0 + 333 * MIN })
    const freshOpen = settleFactsOf({ v: 2, runs: [['x', now - 5 * MIN, null]] })
    check('BIP5-9：起点很新的 open run（< STALE_RUNNING_MS）→ 仍 running（真在跑保护）',
      settleFactOf(undefined, 'x', now, freshOpen).kind, 'running')
    // BIP-7：台账外远古 agent 走摘要时，重启前缓存的 active（since 很老、lastEvent 缺失）
    // 必须按「陈旧在跑」收工，否则前缀在下标 0 就被 blocked（85 条 catalog 实测的最终缺口）。
    const oldActiveNoEvent = { 'old-a': { projectionValues: { subagentTiming: { settledMs: 5 * MIN, active: { since: now - 30 * 3600 * 1000, through: now } } } } }
    check('BIP5-10【台账外远古 agent】摘要缓存 active（since 30h 前）+ lastEvent 缺失 → 陈旧在跑按 stale 收工（否则前缀永久阻断）',
      settleFactOf(oldActiveNoEvent, 'old-a', now, new Map()),
      { kind: 'stale', settledAt: now - 30 * 3600 * 1000 })
    const oldActiveFreshEvent = { 'old-b': { projectionValues: { subagentTiming: { settledMs: 5 * MIN, active: { since: now - 30 * 3600 * 1000, through: now } }, subagentLastEvent: now - 60 * 1000 } } }
    check('BIP5-11：摘要 active 很老但 lastEvent 很近 → 仍判 running（真在跑保护不误伤）',
      settleFactOf(oldActiveFreshEvent, 'old-b', now, new Map()).kind, 'running')
  }
}


// ══════════════════════════════════════════════════════════════════════════════
// [SEG] 台账时间段分段架构（用户方案：批 = 数据结构）
//
// 八轮显示判据链 debug 收敛失败后，用户定调：台账（ledger.jsonl run 时间对）单遍扫描
// 按 gap 分段成批，「批」变成可持久化 / 可复算 / 可审计的数据结构；显示层只消费分段，
// 旧判据链仅在「台账完全读不到」时兜底。本节钉死分段算法 + 消费语义。
// ══════════════════════════════════════════════════════════════════════════════
console.log('\n[SEG] 台账时间段分段架构（分段 = 数据结构；旧链仅兜底）')
{
  const T = mod.__test
  const MIN = 60000
  const E0 = 1795665000000
  const GAP = T.BATCH_IDLE_GAP_MS
  const agent = (id, offsetMin) => ({ id, createdAt: E0 + offsetMin * MIN, mode: 'continuable', name: id })
  const row = (id, sMin, eMin) => ({
    id, name: id, mode: 'unknown',
    createdAt: E0 + sMin * MIN,
    endedAt: eMin === null ? null : E0 + eMin * MIN,
    status: eMin === null ? 'running' : 'completed',
  })
  const view = (rows) => ({ epoch: null, agents: rows })
  const factsOf = (rows) => T.settleFactsOf(view(rows))
  const idsOf = (entries) => entries.map((e) => e.id)
  const segSumm = (map) => map.map((s) => [s.batchNo, s.agentIds])

  // ── SEG-1：分段正确性（多 gap 边界）──────────────────────────────────
  {
    const entries = [agent('a', 0), agent('b', 10), agent('c', 100), agent('d', 110), agent('e', 300), agent('f', 310)]
    const facts = factsOf([row('a', 0, 9), row('b', 10, 20), row('c', 100, 115), row('d', 110, 120), row('e', 300, 310), row('f', 310, 320)])
    const segs = T.segmentsOf(facts, entries, GAP)
    check('SEG-1：多 gap 边界 → 3 批（[a,b] / [c,d] / [e,f]）', segSumm(segs),
      [[1, ['a', 'b']], [2, ['c', 'd']], [3, ['e', 'f']]])
  }

  // ── SEG-2：gap 边界 119s 不切 / 恰好 120s 切（>= 判据）──────────────
  {
    const mk = (startMs) => {
      const facts = new Map([
        ['x', { open: false, endedAt: E0, startedAt: E0 }],
        ['y', { open: false, endedAt: startMs + 5 * MIN, startedAt: startMs }],
      ])
      return T.segmentsOf(facts, [{ id: 'x', createdAt: E0 }, { id: 'y', createdAt: startMs }], GAP)
    }
    const under = mk(E0 + GAP - 1000)   // 119s
    const exact = mk(E0 + GAP)          // 120s
    check('SEG-2：间隔 119s → 同批（1 批）；恰好 120s → 切新批（2 批）',
      [under.length, exact.length], [1, 2])
  }

  // ── SEG-3：单 agent → 1 批 ───────────────────────────────────────────
  {
    const segs = T.segmentsOf(factsOf([row('solo', 0, 5)]), [agent('solo', 0)], GAP)
    check('SEG-3：单 agent → 1 批', segSumm(segs), [[1, ['solo']]])
  }

  // ── SEG-4：空台账 / 脏输入 → []（交旧链兜底，不抛错）────────────────
  {
    let threw = false
    let a = null, b = null, c = null
    try {
      a = T.segmentsOf(new Map(), [], GAP)
      b = T.segmentsOf(null, undefined, GAP)
      c = T.segmentsOf('garbage', 'garbage', GAP)
    } catch { threw = true }
    check('SEG-4：空台账 / null / 脏输入 → [] 且不抛错', [threw, a, b, c], [false, [], [], []])
  }

  // ── SEG-5：在跑（最新 run 无 end）归「当前批」────────────────────────
  // 【变更 2026-11-28 orphan open run 分段修复】（任务 E）：open run 须经
  // settleFactFromLedger 按 now 判态（老 open = 孤儿按 stale 收工，不再永久 blocked），
  // 本夹具显式传 now = run 起点附近 → 近期 open 仍 running、照旧阻断/单独成批。
  {
    const entries = [agent('a', 0), agent('b', 10), agent('run', 300)]
    const facts = factsOf([row('a', 0, 9), row('b', 10, 20), row('run', 300, null)])
    const segs = T.segmentsOf(facts, entries, GAP, { now: E0 + 310 * MIN })
    const last = segs[segs.length - 1]
    check('SEG-5：近期在跑 agent 归「当前批」（最后一批 = [run]，且单独成批）',
      [segs.length, last.agentIds, last.endAt], [2, ['run'], null])
  }

  // ── SEG-6：孤儿 open run 被「最新 run 判态」折叠 → 不阻断分段 ─────────
  {
    // trunc 有一条 304 起的孤儿 open run + 一次 324-333 已收工 run；z 在很晚派发
    const entries = [agent('trunc', 304), agent('w', 308), agent('z', 600)]
    const facts = factsOf([row('trunc', 304, null), row('trunc', 324, 333), row('w', 308, 317), row('z', 600, 620)])
    const segs = T.segmentsOf(facts, entries, GAP)
    check('SEG-6：孤儿 open run 不阻断（trunc 按 324-333 收工，z 仍切新批）',
      [segs.length, segs[0].agentIds, segs[segs.length - 1].agentIds], [2, ['trunc', 'w'], ['z']])
  }

  // ── SEG-7：台账外远古 agent（有 lastEvent）→ 并入最近批，不新增批 ──────
  {
    const entries = [agent('a', 0), agent('b', 10), agent('d', 15), agent('c', 100)]
    const facts = factsOf([row('a', 0, 9), row('b', 10, 20), row('c', 100, 115)])
    const summaries = { d: { projectionValues: { subagentLastEvent: E0 + 18 * MIN } } }
    const segs = T.segmentsOf(facts, entries, GAP, { summaries })
    check('SEG-7：台账外远古 agent（lastEvent 18min）并入最近批（[a,b,d]），不新增批',
      [segs.length, segs[0].agentIds], [2, ['a', 'b', 'd']])
  }

  // ── SEG-8：台账外远古 agent（无时刻，早于台账起点）→ 归最早批，不阻塞 ──
  {
    const entries = [agent('oldx', -500), agent('a', 0), agent('b', 10), agent('c', 100)]
    const facts = factsOf([row('a', 0, 9), row('b', 10, 20), row('c', 100, 115)])
    const segs = T.segmentsOf(facts, entries, GAP, { summaries: undefined })
    check('SEG-8：无时刻远古 agent 归最早批（不阻塞，c 仍独立成批）',
      [segs.length, segs[0].agentIds, segs[1].agentIds], [2, ['oldx', 'a', 'b'], ['c']])
  }

  // ── SEG-9：台账外「待定新派发」（晚于末批）→ 新批（在跑保护阻断其间切点）──
  {
    const entries = [agent('a', 0), agent('b', 10), agent('c', 100), agent('d', 300), agent('e', 305)]
    const facts = factsOf([row('a', 0, 9), row('b', 10, 20), row('c', 100, 115)])
    const segs = T.segmentsOf(facts, entries, GAP)
    // a/b 同批、c 独立批、d/e 待定新批（d 在 c 收工 115min 后派发 → 新批，e 并入）
    check('SEG-9：待定新派发 d/e（300/305min）→ 新批 [d,e]（不因缺事实丢弃）',
      [segs.length, segs[segs.length - 1].agentIds], [3, ['d', 'e']])
  }

  // ── SEG-10：持久化往返 + TTL 过期回收 ────────────────────────────────
  {
    const makeStorage = () => makeStorageShared()
    const loadClient = (storage) => {
      let sp = null
      const win = { __ModuleLoader__: { load(i) { sp = i } } }
      if (storage !== undefined) win.localStorage = storage
      new Function('window', source)(win)
      return sp.factory(requireFn)
    }
    const storage = makeStorage()
    const cli = loadClient(storage)
    const batches = [{ batchNo: 1, agentIds: ['a', 'b'], startAt: E0, endAt: E0 + 20 * MIN }, { batchNo: 2, agentIds: ['c'], startAt: E0 + 100 * MIN, endAt: E0 + 115 * MIN }]
    const now = E0 + 600 * MIN
    const w = cli.__test.writeSegments('segp', batches, now)
    const read = cli.__test.readSegments('segp', now)
    check('SEG-10a：持久分段往返（写→读，键 tp-segments:<scope>，批数/成员一致）',
      [w, read !== null ? read.batches.length : null, read !== null ? read.batches[1].agentIds : null,
        storage.getItem(cli.__test.SEGMENTS_STORAGE_PREFIX + 'segp') !== null],
      [true, 2, ['c'], true])
    // TTL 过期 → 读 null 且键被回收
    storage.setItem(cli.__test.SEGMENTS_STORAGE_PREFIX + 'segp',
      JSON.stringify({ computedAt: now - (cli.__test.SEGMENTS_STORAGE_TTL_MS + 1000), batches }))
    check('SEG-10b：持久分段 TTL 过期 → 读 null 且键被回收',
      [cli.__test.readSegments('segp', now), storage.getItem(cli.__test.SEGMENTS_STORAGE_PREFIX + 'segp')], [null, null])
  }

  // ── SEG-11：重算触发（facts 数变化 → 分段随之变化；现算廉价 O(n)）──────
  {
    const entries = [agent('a', 0), agent('b', 10)]
    const f1 = factsOf([row('a', 0, 9), row('b', 10, 20)])
    const s1 = T.segmentsOf(f1, entries, GAP)
    const f2 = factsOf([row('a', 0, 9), row('b', 10, 20), row('c', 300, 315)])
    const s2 = T.segmentsOf(f2, [...entries, agent('c', 300)], GAP)
    check('SEG-11：台账 facts 增加（新派发落账）→ 分段批数随之重算（1 → 2）',
      [s1.length, s2.length], [1, 2])
  }

  // ── SEG-12 / SEG-13：纪元 × 分段「取更晚」（纪元仍最高优先）────────────
  {
    const cat = [agent('a', 0), agent('b', 10), agent('c', 100), agent('d', 300), agent('e', 305)]
    const facts = factsOf([row('a', 0, 9), row('b', 10, 20), row('c', 100, 115)])
    const batches = T.batchesOf(cat)
    const now = E0 + 600 * MIN
    // 分段当前批 = [d,e]（切点 index 3）
    const segWin = T.displayBatchesOf(batches, undefined, now, 'seg-epoch-a', { ledgerFacts: facts })
    check('SEG-12：无纪元 → 分段胜（当前批 [d,e]）', idsOf(segWin), ['d', 'e'])
    // 纪元更晚（302min）→ 纪元胜出（只剩 e，index 4）
    const epochLate = { epoch: { epochTime: E0 + 302 * MIN, seq: 5 } }
    const lateWin = T.displayBatchesOf(batches, undefined, now, 'seg-epoch-b', { epoch: epochLate.epoch, ledgerFacts: facts })
    check('SEG-13：纪元晚于分段切点 → 纪元胜出（取更晚，只剩 e）', idsOf(lateWin), ['e'])
    // 纪元更早 → 分段胜（[d,e]）
    const epochEarly = { epoch: { epochTime: E0 - 1 * MIN, seq: 1 } }
    const earlyWin = T.displayBatchesOf(batches, undefined, now, 'seg-epoch-c', { epoch: epochEarly.epoch, ledgerFacts: facts })
    check('SEG-13b：纪元早于分段切点 → 分段胜出（[d,e]）', idsOf(earlyWin), ['d', 'e'])
  }

  // ── SEG-14：台账完全读不到 → 旧判据链兜底（roundStartIndexOf 链）────────
  {
    const NOW = E0 + 600 * MIN
    const cat = [agent('a', 0), agent('b', 10), agent('c', 300), agent('d', 305)]
    const settled = (approxMin) => ({ projectionValues: { subagentTiming: { settledMs: (600 - approxMin) * MIN, lastTurnCompleted: true } } })
    const byId = { a: settled(20), b: settled(20), c: settled(320), d: settled(325) }
    const batches = T.batchesOf(cat)
    // 无 scope / 无台账 → 纯链条：b(10min) 与 c(300min) 之间链条断裂 → 起点 index 2
    const disp = T.displayBatchesOf(batches, byId, NOW)
    check('SEG-14：台账完全读不到 → 旧链 roundStartIndexOf 兜底（链条断在 c → [c,d]）',
      [idsOf(disp), T.roundStartIndexOf(T.entriesOfBatches(batches), byId, NOW).start], [['c', 'd'], 2])
  }

  // ── SEG-15 / SEG-16：面包屑 v7 分段字段 + 端到端显示（renderFull）────────
  {
    const makeStorage = () => makeStorageShared()
    const storage = makeStorage()
    fakeWindow.localStorage = storage
    try {
      const cat = [agent('a', 0), agent('b', 10), agent('c', 100), agent('d', 300), agent('e', 305)]
      const ledger = view([row('a', 0, 9), row('b', 10, 20), row('c', 100, 115), row('d', 300, 310), row('e', 305, 320)])
      const now = E0 + 600 * MIN
      const tree = renderFull({ todos: null, catalog: cat, ledger, sessionId: 'seg-v7', expanded: true, now })
      // 【变更 2026-11-28 按派发批次显示】（任务 F）：当前派遣收敛为最近一次派发的启动批 ——
      // d(300min) 与 e(305min) 相隔 5min > 120s，属两次派发 → 只显示最后启动批 [e]。旧
      // 「分段末批 [d,e]」断言由 SEG-12（displayBatchesOf 直调）继续守护。
      check('SEG-16【变更 2026-11-28 按派发批次显示】：端到端只渲染最近派发批 [e]（d 属上一批）',
        agentRowsOf(tree).map((r) => r.props['data-agent-id']), ['e'])
      const diagRaw = storage.getItem('tp-batch-idle-diag:seg-v7')
      let diag = null
      try { diag = JSON.parse(diagRaw) } catch {}
      check('SEG-15：面包屑 v7 含 segmentsN / curBatchN（3 批 / 当前第 3 批）',
        diag !== null && diag.v === 7 && diag.rev === mod.__test.CLIENT_REV && diag.segmentsN === 3 && diag.curBatchN === 3,
        true)
    } finally {
      delete fakeWindow.localStorage
    }
  }
}

console.log('\n[17b] X17：台账时长冻结 + 确切收场判态（ledgerStatusOf.createdAt / durationOf opts / agentRowStateOf ledger / 行渲染）')
//
// 背景：进度面板 agent 行右侧时长用 durationOf(summary, now)——active 残留时
// （宿主强杀没发 subagent/end）= settledMs + now - since 无限走字，且判态只有
// 「（疑似中断）」。台账投影 subagentLedgerSnapshot 的行含 {id, createdAt,
// endedAt, status}（completed/error/ended），是跨重启的磁盘事实：用它把已收场
// 子代理的时长**冻结**，把 error 判成**确切**的「（报错）」而不是疑似中断。
// 优先级：opts 双值固定时长 > stale 冻结到 active.through > 旧行为（now-since / settledMs）。
{
  const T2 = mod.__test
  const E0 = 1795700000000
  const MIN = 60000
  const lrow = (id, createdAt, endedAt, status) => ({ id, name: id, mode: 'unknown', createdAt, endedAt, status })
  const lview = (rows) => ({ epoch: null, agents: rows })
  const activeTiming = (since, through) => ({ settledMs: 0, active: { since, through } })

  // ── 17b-A：ledgerStatusOf 保留 createdAt / 多 run 取最新 ──
  const kept = T2.ledgerStatusOf(lview([
    lrow('k1', E0, E0 + 5 * MIN, 'error'),
    lrow('k2', E0 + MIN, null, 'running'),
  ]))
  check('17b-1：台账行保留 createdAt（有限数字原样）', kept.get('k1').createdAt, E0)
  check('17b-2：同 id 多 run → 取最新行的 createdAt', T2.ledgerStatusOf([
    lrow('k3', E0, E0 + MIN, 'completed'),
    lrow('k3', E0 + 10 * MIN, null, 'running'),
  ]).get('k3').createdAt, E0 + 10 * MIN)
  check('17b-3：status/endedAt 语义不回归（error + 有 endedAt）',
    [kept.get('k1').status, kept.get('k1').endedAt], ['error', E0 + 5 * MIN])
  check('17b-4：脏行（无 createdAt）照旧丢弃（Map 无该 id）',
    T2.ledgerStatusOf([{ id: 'dirty', endedAt: E0, status: 'error' }]).has('dirty'), false)

  // ── 17b-B：durationOf 三级优先级（固定 > stale 冻结 > 旧行为）──
  const summaryOf3 = (timing) => ({ projectionValues: { subagentTiming: timing } })
  const lingering = summaryOf3(activeTiming(E0, E0 + 60 * 1000)) // active 残留（崩溃现场）
  check('17b-5：endedAt+createdAt 都有限正数 → 固定时长 = endedAt-createdAt',
    T2.durationOf(lingering, E0 + 60 * MIN, { endedAt: E0 + 5 * MIN, createdAt: E0 }), 5 * MIN)
  check('17b-6：固定时长不随 now 增长（now 再推 1 小时结果不变）',
    T2.durationOf(lingering, E0 + 120 * MIN, { endedAt: E0 + 5 * MIN, createdAt: E0 }), 5 * MIN)
  check('17b-7：endedAt < createdAt（脏序）→ 夹到 0（不出负数）',
    T2.durationOf(lingering, E0 + MIN, { endedAt: E0 - MIN, createdAt: E0 }), 0)
  check('17b-8：endedAt/createdAt 缺一 → 不走固定分支（回落旧算式 now-since）',
    [T2.durationOf(lingering, E0 + 30000, { endedAt: E0 + 5 * MIN }),
      T2.durationOf(lingering, E0 + 30000, { createdAt: E0 })],
    [30000, 30000])
  check('17b-9：脏值（NaN / 0 / 字符串）→ 不走固定分支',
    [T2.durationOf(lingering, E0 + 30000, { endedAt: Number.NaN, createdAt: E0 }),
      T2.durationOf(lingering, E0 + 30000, { endedAt: 0, createdAt: E0 }),
      T2.durationOf(lingering, E0 + 30000, { endedAt: E0 + 5 * MIN, createdAt: '昨天' })],
    [30000, 30000, 30000])
  check('17b-10：stale=true + active.through 有限 → 冻结到 through-since',
    T2.durationOf(lingering, E0 + 90 * MIN, { stale: true }), 60 * 1000)
  check('17b-11：stale 冻结不随 now 增长',
    T2.durationOf(lingering, E0 + 900 * MIN, { stale: true }), 60 * 1000)
  check('17b-12：stale 但 through 脏 → 回落旧行为 now-since',
    T2.durationOf(summaryOf3({ settledMs: 0, active: { since: E0, through: 'x' } }), E0 + 30000, { stale: true }), 30000)
  check('17b-12b：无 opts → 旧行为原样（now-since 随时长增长）',
    [T2.durationOf(lingering, E0 + 30000), T2.durationOf(lingering, E0 + 60000)], [30000, 60000])
  check('17b-12c：inactive（settledMs）无 opts 不回归；脏 opts 对象（数组/数字）不炸',
    [T2.durationOf(summaryOf3({ settledMs: 45000 }), E0 + 999999),
      T2.durationOf(lingering, E0 + 30000, ['bad']),
      T2.durationOf(lingering, E0 + 30000, 42)],
    [45000, 30000, 30000])

  // ── 17b-C：durationMetricOf / agentMetricsOf 透传 opts ──
  check('17b-13：durationMetricOf 透传 opts（固定时长 →「5分00秒」）',
    T2.durationMetricOf(lingering, E0 + 60 * MIN, { endedAt: E0 + 5 * MIN, createdAt: E0 }), '5分00秒')
  check('17b-14：agentMetricsOf 透传 opts（token 段 + 冻结时长段）',
    T2.agentMetricsOf(
      { projectionValues: {
        subagentTiming: activeTiming(E0, E0 + 1000),
        tokenUsage: { uncachedInputTokens: 600000, outputTokens: 20000, cacheReadTokens: 3000, cacheWriteTokens: 0 },
      } },
      E0 + 60 * MIN,
      { endedAt: E0 + 5 * MIN, createdAt: E0 }),
    '623K tok · 5分00秒')

  // ── 17b-D：agentRowStateOf 的 ledger 判态（确切收场优先于 stale/running）──
  check('17b-15：ledger error + endedAt → ✕ +（报错）+ tp-icon-error（优先于 stale / running）',
    [T2.agentRowStateOf(true, 'none', false, true, { status: 'error', endedAt: E0 }),
      T2.agentRowStateOf(true, 'none', false, false, { status: 'error', endedAt: E0 })],
    [{ icon: '✕', note: '（报错）', iconClass: 'tp-icon-error' },
      { icon: '✕', note: '（报错）', iconClass: 'tp-icon-error' }])
  check('17b-16：error 但 endedAt=null（尚未收场）→ 不判，回落原四态',
    T2.agentRowStateOf(true, 'none', false, false, { status: 'error', endedAt: null }),
    { icon: '▸', note: '（正在运行）', iconClass: 'tp-icon-running' })
  check('17b-17：completed + endedAt + 不在跑 → ✓（已完成）',
    T2.agentRowStateOf(false, 'none', false, false, { status: 'completed', endedAt: E0 }),
    { icon: '✓', note: '（已完成）', iconClass: 'tp-icon-done' })
  check('17b-18：ended + endedAt + 不在跑 → ○ +（已结束）',
    T2.agentRowStateOf(false, 'none', false, false, { status: 'ended', endedAt: E0 }),
    { icon: '○', note: '（已结束）', iconClass: 'tp-icon-idle' })
  check('17b-19：completed/ended 但 running=true → 不抢运行态（activity 活跃压过台账历史行）',
    [T2.agentRowStateOf(true, 'none', false, false, { status: 'completed', endedAt: E0 }),
      T2.agentRowStateOf(true, 'none', false, false, { status: 'ended', endedAt: E0 })],
    [{ icon: '▸', note: '（正在运行）', iconClass: 'tp-icon-running' },
      { icon: '▸', note: '（正在运行）', iconClass: 'tp-icon-running' }])
  check('17b-19b：无 ledger（undefined）→ 四态 + stale 全不回归',
    [T2.agentRowStateOf(true, 'none', false, false),
      T2.agentRowStateOf(true, 'none', false, true),
      T2.agentRowStateOf(false, 'in_progress', false, false),
      T2.agentRowStateOf(false, 'none', true, false),
      T2.agentRowStateOf(false, 'none', false, false)],
    [{ icon: '▸', note: '（正在运行）', iconClass: 'tp-icon-running' },
      { icon: '◌', note: '（疑似中断）', iconClass: 'tp-icon-idle' },
      { icon: '▸', note: '（有进行中任务）', iconClass: 'tp-icon-running' },
      { icon: '✓', note: '（已完成）', iconClass: 'tp-icon-done' },
      { icon: '○', note: '', iconClass: 'tp-icon-idle' }])

  // ── 17b-E：端到端渲染（行属性 / 固定时长 /（报错）文案 / 无台账不回归）──
  const useSessionsOf = (byId) => (selector) => selector({ byId })
  const clearMem = () => T2.clearLastRound()
  const cat17 = [
    catalogAgentOf('err-ag', T0, { name: '报错残留' }),
    catalogAgentOf('ok-ag', T0 + 1000, { name: '正常完' }),
    catalogAgentOf('live-ag', T0 + 2000, { name: '真在跑' }),
  ]
  const ledger17 = lview([
    lrow('err-ag', T0, T0 + 5 * MIN, 'error'),
    lrow('ok-ag', T0 + 1000, T0 + 4 * MIN, 'completed'),
    lrow('live-ag', T0 + 2000, null, 'running'),
  ])
  clearMem()
  const tree17 = renderFull({
    todos: null,
    team: { enabled: true, tasks: [] },
    catalog: cat17,
    ledger: ledger17,
    sessionId: 'x17-render',
    expanded: true,
    now: T0 + 60 * MIN,
    useSessions: useSessionsOf({
      'err-ag': { projectionValues: { subagentTiming: activeTiming(T0, T0 + 60 * 1000) } },
      'live-ag': { projectionValues: { subagentTiming: activeTiming(T0 + 2000, T0 + 60 * MIN) } },
    }),
  })
  const rows17 = agentRowsOf(tree17)
  const metricsOf = (row) => {
    const first = row.children[0]
    const kids = first.type === 'button' ? first.children : row.children
    const node = kids.find((c) => c && c.props && c.props.className === 'tp-agent-metrics')
    return node?.children?.[0] ?? ''
  }
  check('17b-20：三行都渲染（轮次累积：报错 / 完成 / 在跑同轮全显示，段内按 createdAt 升序）',
    rows17.map((r) => r.props['data-agent-id']), ['err-ag', 'ok-ag', 'live-ag'])
  const errRow17 = rows17[0]
  check('17b-21：报错行 data-agent-ledger-status=error', errRow17.props['data-agent-ledger-status'], 'error')
  check('17b-22：报错行后缀「（报错）」而非「（疑似中断）」',
    [collectText(errRow17).join('|').includes('（报错）'),
      collectText(errRow17).join('|').includes('（疑似中断）')], [true, false])
  check('17b-23：报错行图标色 tp-icon-error',
    errRow17.children[0].children[0].props.className.includes('tp-icon-error'), true)
  check('17b-24：报错残留行时长冻结为台账固定值（5分00秒，不再是 now-since 的 1小时）',
    [metricsOf(errRow17).includes('5分00秒'), metricsOf(errRow17).includes('1小时')], [true, false])
  check('17b-25：完成行 data-agent-ledger-status=completed +（已完成）',
    [rows17[1].props['data-agent-ledger-status'],
      collectText(rows17[1]).join('|').includes('（已完成）')], ['completed', true])
  const liveRow17 = rows17[2]
  check('17b-26：真在跑行有台账行（status=running，endedAt=null）→ 属性透出原值 running',
    liveRow17.props['data-agent-ledger-status'], 'running')
  check('17b-27：真在跑行时长照旧走字（now-since ≈ 59分，不走固定/冻结分支）',
    metricsOf(liveRow17).includes('59分'), true)

  // 无台账回退：同场景不给 subagentLedgerSnapshot → 旧行为逐字不回归。
  clearMem()
  const treePlain = renderFull({
    todos: null,
    team: { enabled: true, tasks: [] },
    catalog: cat17,
    sessionId: 'x17-plain',
    expanded: true,
    now: T0 + 60 * MIN,
    useSessions: useSessionsOf({
      'err-ag': { projectionValues: { subagentTiming: activeTiming(T0, T0 + 60 * 1000) } },
    }),
  })
  const plainRow = agentRowsOf(treePlain)[0]
  check('17b-28：无台账 → 行不带 data-agent-ledger-status',
    'data-agent-ledger-status' in plainRow.props, false)
  check('17b-29：无台账 → 残留 active 行照旧「正在运行」+ 走字时长（1小时00分00秒）',
    [collectText(plainRow).join('|').includes('（正在运行）'), metricsOf(plainRow).includes('1小时00分00秒')], [true, true])
  clearMem()

  // __test 导出护栏 + CSS 护栏
  check('17b-30：__test 导出 ledgerStatusOf / durationOf / agentMetricsOf / agentRowStateOf',
    [typeof T2.ledgerStatusOf, typeof T2.durationOf, typeof T2.agentMetricsOf, typeof T2.agentRowStateOf],
    ['function', 'function', 'function', 'function'])
  ok('17b-31：CSS 含 .tp-icon-error（danger token + 红兜底）',
    /\.tp-icon-error\{[^}]*--dsw-alias-state-danger-primary/.test(source))
}


// ══════════════════════════════════════════════════════════════════════════════
// 【变更 2026-11-28 启动恢复检查 + 按派发批次显示 + orphan open 分段 + 任务窗口治理 + errorAt 贯通】
// 五个新行为段（[22a]-[22e]），全部只增不改：
//   [22a] 状态区分：stopReason / interruptAt 贯通 ledgerStatusOf → agentRowStateOf /
//         taskHealthOf / data-agent-stop-reason / CSS .tp-icon-aborted
//   [22b] 任务窗口累计治理（任务 D）：stale 计划只显示未完成；fresh 列表不变
//   [22c] orphan open run 分段修复（任务 E）：老 open 不阻断分段；近期 open 仍 blocked
//   [22d] 按派发批次显示（任务 F）：latestDispatch 模式 —— 同批全留 / 旧完成批清空 /
//         旧批真在跑保留 / stale open 不保留
//   [22e] errorAt 贯通（任务 G）：settleFactsOf 读 errorAt / mergeSettleFacts 保留 /
//         settleFactFromLedger errorAt → settled（不再 blocked）
// ══════════════════════════════════════════════════════════════════════════════
console.log('\n[22a]【2026-11-28 启动恢复检查】状态区分：手动中止 / 意外中止（stopReason + interruptAt）')
{
  const T3 = mod.__test
  const E0 = 1795700000000
  const MIN = 60000
  const lrow = (id, createdAt, endedAt, status, extra = {}) =>
    ({ id, name: id, mode: 'unknown', createdAt, endedAt, status, ...extra })

  // ── ledgerStatusOf 透传 stopReason / interruptAt（脏值当没有）──
  const kept = T3.ledgerStatusOf({ epoch: null, agents: [
    lrow('ab-1', E0, E0 + MIN, 'ended', { stopReason: 'aborted', interruptAt: E0 + 30 * 1000 }),
    lrow('ab-2', E0, E0 + 2 * MIN, 'ended', { stopReason: 'aborted' }),
    lrow('ok-1', E0, E0 + 3 * MIN, 'completed', { stopReason: 'completed' }),
    lrow('run-1', E0, null, 'running'),
  ] })
  check('22a-1：ledgerStatusOf 保留 stopReason（string|undefined）+ interruptAt（有限正数|null）',
    [kept.get('ab-1').stopReason, kept.get('ab-1').interruptAt,
      kept.get('ab-2').stopReason, kept.get('ab-2').interruptAt,
      kept.get('ok-1').stopReason, kept.get('run-1').stopReason, kept.get('run-1').interruptAt],
    ['aborted', E0 + 30 * 1000, 'aborted', null, 'completed', undefined, null])
  check('22a-2：脏值防御（stopReason 非字符串 / interruptAt 非有限正数 → undefined/null）',
    T3.ledgerStatusOf({ epoch: null, agents: [
      lrow('d1', E0, E0 + MIN, 'ended', { stopReason: 42, interruptAt: 'x' }),
      lrow('d2', E0, E0 + MIN, 'ended', { stopReason: 'aborted', interruptAt: 0 }),
    ] }).size, 2)

  // ── agentRowStateOf 三型 ──
  // 【变更 NEW-5】interruptAt 记账在案 = 用户叫停 → 文案从「（手动中止）」
  // 改为「（已暂停 · 用户叫停）」（图标/色不变：⏹ + tp-icon-aborted）。
  // 原因：用户实测「lead 叫停后面板仍显示绿 ✓ 已完成」；「中止」不如「暂停」
  // 直接。断言只是文案改向，断言数不变。
  check('22a-3：ended+aborted+interruptAt → ⏹（已暂停 · 用户叫停）+ tp-icon-aborted',
    T3.agentRowStateOf(false, 'none', false, false,
      { status: 'ended', endedAt: E0, stopReason: 'aborted', interruptAt: E0 }),
    { icon: '⏹', note: '（已暂停 · 用户叫停）', iconClass: 'tp-icon-aborted' })
  check('22a-4：ended+aborted 无 interruptAt → ⚠（意外中止）+ tp-icon-error',
    T3.agentRowStateOf(false, 'none', false, false,
      { status: 'ended', endedAt: E0, stopReason: 'aborted', interruptAt: null }),
    { icon: '⚠', note: '（意外中止）', iconClass: 'tp-icon-error' })
  check('22a-5：ended 其它 stopReason → 旧行为 ○（已结束）不回归',
    T3.agentRowStateOf(false, 'none', false, false,
      { status: 'ended', endedAt: E0, stopReason: 'completed' }),
    { icon: '○', note: '（已结束）', iconClass: 'tp-icon-idle' })
  check('22a-5b：ended 无 stopReason（旧格式行）→ 旧行为 ○（已结束）',
    T3.agentRowStateOf(false, 'none', false, false, { status: 'ended', endedAt: E0 }),
    { icon: '○', note: '（已结束）', iconClass: 'tp-icon-idle' })
  check('22a-6：completed 仍（已完成）/ error 仍（报错）不回归',
    [T3.agentRowStateOf(false, 'none', false, false, { status: 'completed', endedAt: E0 }),
      T3.agentRowStateOf(false, 'none', false, false, { status: 'error', endedAt: E0 })],
    [{ icon: '✓', note: '（已完成）', iconClass: 'tp-icon-done' },
      { icon: '✕', note: '（报错）', iconClass: 'tp-icon-error' }])

  // ── taskHealthOf 中止分型 ──
  const taskOf = (ownerId) => ({ id: 't1', status: 'in_progress', ownerId })
  check('22a-7：ended+aborted+interruptAt → agent-aborted-manual',
    T3.taskHealthOf(taskOf('oe1'), undefined,
      new Map([['oe1', { status: 'ended', endedAt: E0, stopReason: 'aborted', interruptAt: E0 }]])),
    'agent-aborted-manual')
  check('22a-8：ended+aborted 无 interruptAt → agent-aborted',
    T3.taskHealthOf(taskOf('oe2'), undefined,
      new Map([['oe2', { status: 'ended', endedAt: E0, stopReason: 'aborted', interruptAt: null }]])),
    'agent-aborted')
  check('22a-9：ended 普通 stopReason → agent-ended 不回归',
    T3.taskHealthOf(taskOf('oe3'), undefined,
      new Map([['oe3', { status: 'ended', endedAt: E0, stopReason: 'completed' }]])),
    'agent-ended')

  // ── 端到端渲染：data-agent-stop-reason + 手动中止行 ──
  const useSessionsOf = (byId) => (selector) => selector({ byId })
  const cat = [
    catalogAgentOf('man-ag', T0, { name: '手动中止者' }),
    catalogAgentOf('ok-ag', T0 + 1000, { name: '正常完' }),
  ]
  const ledger22 = { epoch: null, agents: [
    lrow('man-ag', T0, T0 + 5 * MIN, 'ended', { stopReason: 'aborted', interruptAt: T0 + 4 * MIN }),
    lrow('ok-ag', T0 + 1000, T0 + 4 * MIN, 'completed', { stopReason: 'completed' }),
  ] }
  const clearMem = () => T3.clearLastRound()
  clearMem()
  const tree22 = renderFull({
    todos: null,
    team: { enabled: true, tasks: [] },
    catalog: cat,
    ledger: ledger22,
    sessionId: 'resume-22a',
    expanded: true,
    now: T0 + 60 * MIN,
    useSessions: useSessionsOf({}),
  })
  const rows22 = agentRowsOf(tree22)
  check('22a-10：两行都渲染（手动中止 + 已完成）',
    rows22.map((r) => r.props['data-agent-id']), ['man-ag', 'ok-ag'])
  const manRow = rows22[0]
  check('22a-11：手动中止行 data-agent-stop-reason=aborted',
    manRow.props['data-agent-stop-reason'], 'aborted')
  check('22a-12：手动中止行 data-agent-ledger-status=ended（status 值不新增）',
    manRow.props['data-agent-ledger-status'], 'ended')
  check('22a-13【变更 NEW-5】被叫停行后缀（已暂停 · 用户叫停）+ 图标色 tp-icon-aborted',
    [collectText(manRow).join('|').includes('（已暂停 · 用户叫停）'),
      manRow.children[0].children[0].props.className.includes('tp-icon-aborted')], [true, true])
  check('22a-14：完成行也带 data-agent-stop-reason（有值才设）',
    rows22[1].props['data-agent-stop-reason'], 'completed')
  // 无台账 → 属性不出现
  clearMem()
  const treePlain = renderFull({ todos: null, team: { enabled: true, tasks: [] }, catalog: cat, sessionId: 'resume-22a-plain', expanded: true, now: T0 + 60 * MIN, useSessions: useSessionsOf({}) })
  const plainRows = agentRowsOf(treePlain)
  check('22a-15：无台账 → 行不带 data-agent-stop-reason',
    plainRows.some((r) => 'data-agent-stop-reason' in r.props), false)
  check('22a-16：CSS 含 .tp-icon-aborted（warning token + 橙兜底 #c47f17）',
    /\.tp-icon-aborted\{[^}]*--dsw-alias-state-warning-primary/.test(source), true)
  clearMem()
}

console.log('\n[25]【2026-11-28 C1 面板消费端】达上限 / 拒接（max-tokens / refusal → 图标 + 文案 + taskHealth + 行属性；[23]=M11、[24]=M13 已占用顺延）')
{
  const T3 = mod.__test
  const E0 = 1795700000000
  const MIN = 60000
  const lrow = (id, createdAt, endedAt, status, extra = {}) =>
    ({ id, name: id, mode: 'unknown', createdAt, endedAt, status, ...extra })
  const taskOf = (ownerId) => ({ id: 't1', status: 'in_progress', ownerId })

  // ── agentRowStateOf 两型 ──
  check('25-1：ended+max-tokens → ⚠（达上限未完成）+ tp-icon-error',
    T3.agentRowStateOf(false, 'none', false, false,
      { status: 'ended', endedAt: E0, stopReason: 'max-tokens' }),
    { icon: '⚠', note: '（达上限未完成）', iconClass: 'tp-icon-error' })
  check('25-2：ended+refusal → ⚠（已拒接）+ tp-icon-error',
    T3.agentRowStateOf(false, 'none', false, false,
      { status: 'ended', endedAt: E0, stopReason: 'refusal' }),
    { icon: '⚠', note: '（已拒接）', iconClass: 'tp-icon-error' })
  check('25-3：ended 未知 stopReason（如 context-window）→ 仍 ○（已结束）不回归',
    T3.agentRowStateOf(false, 'none', false, false,
      { status: 'ended', endedAt: E0, stopReason: 'context-window' }),
    { icon: '○', note: '（已结束）', iconClass: 'tp-icon-idle' })
  // 【变更 NEW-5】有 interruptAt 的中断归「已暂停」（用户叫停）；无记账仍「意外中止」。
  check('25-4【变更 NEW-5】ended+aborted 两型不回归（有 interruptAt → 已暂停；无 → 意外中止）',
    [T3.agentRowStateOf(false, 'none', false, false,
       { status: 'ended', endedAt: E0, stopReason: 'aborted', interruptAt: E0 }),
      T3.agentRowStateOf(false, 'none', false, false,
       { status: 'ended', endedAt: E0, stopReason: 'aborted', interruptAt: null })],
    [{ icon: '⏹', note: '（已暂停 · 用户叫停）', iconClass: 'tp-icon-aborted' },
      { icon: '⚠', note: '（意外中止）', iconClass: 'tp-icon-error' }])
  check('25-5：completed / error 判态不回归',
    [T3.agentRowStateOf(false, 'none', false, false, { status: 'completed', endedAt: E0 }),
      T3.agentRowStateOf(false, 'none', false, false, { status: 'error', endedAt: E0 })],
    [{ icon: '✓', note: '（已完成）', iconClass: 'tp-icon-done' },
      { icon: '✕', note: '（报错）', iconClass: 'tp-icon-error' }])

  // ── taskHealthOf 分型 ──
  check('25-6：ended+max-tokens → agent-max-tokens',
    T3.taskHealthOf(taskOf('mt1'), undefined,
      new Map([['mt1', { status: 'ended', endedAt: E0, stopReason: 'max-tokens' }]])),
    'agent-max-tokens')
  check('25-7：ended+refusal → agent-refusal',
    T3.taskHealthOf(taskOf('rf1'), undefined,
      new Map([['rf1', { status: 'ended', endedAt: E0, stopReason: 'refusal' }]])),
    'agent-refusal')
  check('25-8：ended 未知 stopReason → agent-ended 不回归',
    T3.taskHealthOf(taskOf('uk1'), undefined,
      new Map([['uk1', { status: 'ended', endedAt: E0, stopReason: 'context-window' }]])),
    'agent-ended')
  check('25-9：ended 普通 stopReason（completed）→ agent-ended 不回归（对齐既有 22a-9 口径）',
    T3.taskHealthOf(taskOf('cp1'), undefined,
      new Map([['cp1', { status: 'ended', endedAt: E0, stopReason: 'completed' }]])),
    'agent-ended')
  check('25-10：ended+aborted → 中止两型不回归',
    [T3.taskHealthOf(taskOf('ab1'), undefined,
       new Map([['ab1', { status: 'ended', endedAt: E0, stopReason: 'aborted', interruptAt: E0 }]])),
      T3.taskHealthOf(taskOf('ab2'), undefined,
       new Map([['ab2', { status: 'ended', endedAt: E0, stopReason: 'aborted', interruptAt: null }]]))],
    ['agent-aborted-manual', 'agent-aborted'])

  // ── 端到端渲染：max-tokens / refusal 行 + data-agent-stop-reason ──
  const useSessionsOf = (byId) => (selector) => selector({ byId })
  const cat = [
    catalogAgentOf('mt-ag', T0, { name: '达上限者' }),
    catalogAgentOf('rf-ag', T0 + 1000, { name: '拒接着' }),
  ]
  const ledger23 = { epoch: null, agents: [
    lrow('mt-ag', T0, T0 + 5 * MIN, 'ended', { stopReason: 'max-tokens' }),
    lrow('rf-ag', T0 + 1000, T0 + 4 * MIN, 'ended', { stopReason: 'refusal' }),
  ] }
  const clearMem = () => T3.clearLastRound()
  clearMem()
  const tree23 = renderFull({
    todos: null,
    team: { enabled: true, tasks: [] },
    catalog: cat,
    ledger: ledger23,
    sessionId: 'c1-23',
    expanded: true,
    now: T0 + 60 * MIN,
    useSessions: useSessionsOf({}),
  })
  const rows23 = agentRowsOf(tree23)
  check('25-11：两行都渲染（达上限 + 拒接）',
    rows23.map((r) => r.props['data-agent-id']), ['mt-ag', 'rf-ag'])
  check('25-12：max-tokens 行 data-agent-stop-reason=max-tokens',
    rows23[0].props['data-agent-stop-reason'], 'max-tokens')
  check('25-13：refusal 行 data-agent-stop-reason=refusal',
    rows23[1].props['data-agent-stop-reason'], 'refusal')
  check('25-14：两行 data-agent-ledger-status 仍 ended（status 值不新增）',
    [rows23[0].props['data-agent-ledger-status'], rows23[1].props['data-agent-ledger-status']],
    ['ended', 'ended'])
  check('25-15：max-tokens 行后缀（达上限未完成）+ 图标色 tp-icon-error',
    [collectText(rows23[0]).join('|').includes('（达上限未完成）'),
      rows23[0].children[0].children[0].props.className.includes('tp-icon-error')], [true, true])
  check('25-16：refusal 行后缀（已拒接）+ 图标色 tp-icon-error',
    [collectText(rows23[1]).join('|').includes('（已拒接）'),
      rows23[1].children[0].children[0].props.className.includes('tp-icon-error')], [true, true])

  // ── 死任务文案：max-tokens / refusal owner 名下 in_progress 任务按分型标注 ──
  const team23 = {
    enabled: true,
    tasks: [
      { id: 'task-mt', subject: '上限死任务', status: 'in_progress', ownerId: 'mt-ag', ownerName: '达上限者' },
      { id: 'task-rf', subject: '拒接死任务', status: 'in_progress', ownerId: 'rf-ag', ownerName: '拒接着' },
    ],
  }
  clearMem()
  const treeTasks = renderFull({
    todos: null, team: team23, catalog: cat, ledger: ledger23,
    sessionId: 'c1-23-tasks', expanded: true, now: T0 + 60 * MIN,
    useSessions: useSessionsOf({}),
  })
  const taskRows = sharedRowsOf(treeTasks).filter((r) => r.props && r.props['data-group'] === 'batch')
  check('25-17：两条死任务都渲染（batch 组）', taskRows.length, 2)
  const mtRow = taskRows.find((r) => r.props['data-task-id'] === 'task-mt')
  const rfRow = taskRows.find((r) => r.props['data-task-id'] === 'task-rf')
  check('25-18：max-tokens 死任务 data-task-health=agent-max-tokens + 文案',
    [mtRow.props['data-task-health'],
      collectText(mtRow.children[mtRow.children.length - 1]).join('')],
    ['agent-max-tokens', '⚠ 子代理达上限未完成，任务未收工'])
  check('25-19：refusal 死任务 data-task-health=agent-refusal + 文案',
    [rfRow.props['data-task-health'],
      collectText(rfRow.children[rfRow.children.length - 1]).join('')],
    ['agent-refusal', '⚠ 子代理已拒接，任务未收工'])
  check('25-20：死任务行 data-status 不变（仍 in_progress）',
    [mtRow.props['data-status'], rfRow.props['data-status']], ['in_progress', 'in_progress'])
  clearMem()
}

console.log('\n[22b]【2026-11-28 任务窗口累计治理】stale 计划只显示未完成')
{
  const T4 = mod.__test
  const clearSticky = () => T4.clearStickyTodos()
  // 22b-1：stale 全 completed → 计划 0 行（空状态），不再挂历史已完成列表
  clearSticky()
  const KEY1 = 'plan-stale-done'
  renderFull({ todos: [
    { content: '历史甲', status: 'completed' },
    { content: '历史乙', status: 'completed' },
  ], sessionId: KEY1, __scopeId: KEY1, expanded: true })
  const staleAllDone = renderFull({ todos: null, sessionId: KEY1, __scopeId: KEY1, expanded: true })
  check('22b-1：stale 全 completed → 计划 0 条数据行（不再列历史已完成；空状态行见 22b-1b）',
    planRowsOf(staleAllDone).filter((r) => r.props && r.props['data-status']).length, 0)
  check('22b-1b：计划节回落空状态行', emptyRowOf(staleAllDone, 'plan')?.props?.['data-empty'], 'true')
  // 22b-2：stale 混合（completed + pending）→ 只显示 pending
  clearSticky()
  const KEY2 = 'plan-stale-mix'
  renderFull({ todos: [
    { content: '完过的', status: 'completed' },
    { content: '没做完的', status: 'pending' },
    { content: '还挂着的', status: 'in_progress' },
  ], sessionId: KEY2, __scopeId: KEY2, expanded: true })
  const staleMix = renderFull({ todos: null, sessionId: KEY2, __scopeId: KEY2, expanded: true })
  const mixRows = planRowsOf(staleMix)
  check('22b-2：stale 混合列表 → 只剩未完成 2 行', mixRows.length, 2)
  check('22b-2b：completed 不在显示集（content 不含完过的）',
    mixRows.some((r) => collectText(r).join('').includes('完过的')), false)
  check('22b-2c：pending 保留 + in_progress 降级 paused',
    mixRows.map((r) => r.props['data-display-status']), ['pending', 'paused'])
  // 22b-3：fresh 列表不变（completed 照旧逐条显示）
  clearSticky()
  const KEY3 = 'plan-fresh'
  const freshTree = renderFull({ todos: [
    { content: '完一', status: 'completed' },
    { content: '待二', status: 'pending' },
  ], sessionId: KEY3, __scopeId: KEY3, expanded: true })
  check('22b-3：fresh（本轮权威值）不变 → completed 照旧显示（2 行）',
    [planRowsOf(freshTree).length, planRowsOf(freshTree).map((r) => r.props['data-display-status'])],
    [2, ['completed', 'pending']])
  // 22b-4：粘性缓存语义不回归（todosOf 仍保留上一轮整表）。
  // 22b-3 的 clearSticky 会把 KEY2 的粘性一并清掉（整体清理语义），此处重新播种再验：
  // 过滤只发生在渲染层（shown），粘性缓存里仍是完整 3 条。
  T4.todosOf([
    { content: '完过的', status: 'completed' },
    { content: '没做完的', status: 'pending' },
    { content: '还挂着的', status: 'in_progress' },
  ], KEY2)
  check('22b-4：todosOf 粘性缓存仍保留整表（过滤只在显示层）',
    T4.todosOf(null, KEY2).list.length, 3)
  clearSticky()
}

console.log('\n[22c]【2026-11-28 orphan open run 分段修复】老 open 不阻断；近期 open 仍 blocked')
{
  const T5 = mod.__test
  const MIN = 60000
  const E0 = 1795665000000
  const GAP = T5.BATCH_IDLE_GAP_MS
  const agent = (id, offsetMin) => ({ id, createdAt: E0 + offsetMin * MIN, mode: 'continuable', name: id })
  const row = (id, sMin, eMin) => ({
    id, name: id, mode: 'unknown',
    createdAt: E0 + sMin * MIN,
    endedAt: eMin === null ? null : E0 + eMin * MIN,
    status: eMin === null ? 'running' : 'completed',
  })
  const view = (rows) => ({ epoch: null, agents: rows })
  const factsOf = (rows) => T5.settleFactsOf(view(rows))

  // 22c-1：老 open（起点远超 STALE_RUNNING_MS）不阻断 —— 后续新批照常切出
  // （mid 与 orphan 同批：孤儿按 stale 收工（settledAt=起点，无历史 end），起点差 1min <120s）
  {
    const entries = [agent('orphan', 0), agent('mid', 1), agent('late1', 300), agent('late2', 305)]
    const facts = factsOf([row('orphan', 0, null), row('mid', 1, 20), row('late1', 300, 310), row('late2', 305, 320)])
    const segs = T5.segmentsOf(facts, entries, GAP, { now: E0 + 600 * MIN })
    check('22c-1：老 open（孤儿）按 stale 收工 → 不再 blocked，late 批照常切出',
      segs.map((s) => s.agentIds), [['orphan', 'mid'], ['late1', 'late2']])
  }
  // 22c-2：近期 open（起点新）仍 blocked —— 在跑保护不失效
  {
    const entries = [agent('a', 0), agent('b', 10), agent('live', 300)]
    const facts = factsOf([row('a', 0, 9), row('b', 10, 20), row('live', 300, null)])
    const segs = T5.segmentsOf(facts, entries, GAP, { now: E0 + 305 * MIN })
    check('22c-2：近期 open 仍 running → 最后一批 [live] 单独成批（endAt=null）',
      [segs.length, segs[segs.length - 1].agentIds, segs[segs.length - 1].endAt], [2, ['live'], null])
  }
  // 22c-3：facts 驱动循环（台账有、catalog 无）同样处理老 open
  {
    const entries = [agent('late1', 300)]
    const facts = factsOf([row('ghost-open', 0, null), row('late1', 300, 320)])
    const segs = T5.segmentsOf(facts, entries, GAP, { now: E0 + 600 * MIN })
    check('22c-3：台账外老 open（catalog 无）也按 stale 收工（ghost 并入早批，late1 不被 blocked 拖住）',
      segs.map((s) => s.agentIds), [['ghost-open'], ['late1']])
  }
  // 22c-4：options.now 缺省 → Date.now()（不抛错；老 open 判 stale 的行为与生产一致）
  {
    let threw = false
    let segs = null
    try { segs = T5.segmentsOf(factsOf([row('x', 0, null)]), [agent('x', 0)], GAP) } catch { threw = true }
    check('22c-4：options.now 缺省 → 不抛错（1 批）', [threw, segs.length], [false, 1])
  }
}

console.log('\n[22d]【2026-11-28 按派发批次显示】latestDispatch 模式（任务 F）')
{
  const T6 = mod.__test
  const MIN = 60000
  const E0 = 1795665000000
  const agent = (id, offsetMin) => ({ id, createdAt: E0 + offsetMin * MIN, mode: 'continuable', name: id })
  const row = (id, sMin, eMin) => ({
    id, name: id, mode: 'unknown',
    createdAt: E0 + sMin * MIN,
    endedAt: eMin === null ? null : E0 + eMin * MIN,
    status: eMin === null ? 'running' : 'completed',
  })
  const idsOf = (entries) => entries.map((e) => e.id)

  // 同一次派发（同批 3 个，间隔 <120s）→ 全部保留
  {
    const cat = [agent('p1', 300), agent('p2', 301), agent('p3', 302)]
    const facts = T6.settleFactsOf({ epoch: null, agents: [row('p1', 300, 310), row('p2', 301, 311), row('p3', 302, null)] })
    const out = T6.displayBatchesOf(T6.batchesOf(cat), undefined, E0 + 400 * MIN, 'ld-same', { ledgerFacts: facts, mode: 'latestDispatch' })
    check('22d-1：同批 3 个并行 agent 全部保留', idsOf(out), ['p1', 'p2', 'p3'])
  }
  // 上一批 completed 全部消失；上一批 1 个真 running 仍保留
  {
    // o2 是「上一批的真在跑」：首 run 已收工（10-50min），后续续跑 run 从 395min 起仍 open
    // （起点距 now=400min 只有 5min <45min → settleFactFromLedger 判 running，非 stale）。
    const cat = [agent('o1', 0), agent('o2', 10), agent('o3', 300), agent('o4', 301)]
    const facts = T6.settleFactsOf({ epoch: null, agents: [
      row('o1', 0, 9), row('o2', 10, 50), row('o2', 395, null), row('o3', 300, 310), row('o4', 301, 311),
    ] })
    const out = T6.displayBatchesOf(T6.batchesOf(cat), undefined, E0 + 400 * MIN, 'ld-keep', { ledgerFacts: facts, mode: 'latestDispatch' })
    check('22d-2：旧完成批清空 + 旧批真在跑（续跑新 run）保留 + 最近批全在（o1 完成退出 / o2 在跑 / o3,o4 最近批）',
      idsOf(out), ['o2', 'o3', 'o4'])
  }
  // stale open 不保留（老孤儿 run 的 agent 从上一批退出）
  {
    const cat = [agent('s1', 0), agent('s2', 300)]
    const facts = T6.settleFactsOf({ epoch: null, agents: [row('s1', 0, null), row('s2', 300, 310)] })
    const out = T6.displayBatchesOf(T6.batchesOf(cat), undefined, E0 + 600 * MIN, 'ld-stale', { ledgerFacts: facts, mode: 'latestDispatch' })
    check('22d-3：stale open（老孤儿）不保留 → 只剩最近批 [s2]', idsOf(out), ['s2'])
  }
  // 新批出现后旧完成批清空（收尾形态：新批也完成后仍只显示新批）
  {
    const cat = [agent('f1', 0), agent('f2', 300)]
    const facts = T6.settleFactsOf({ epoch: null, agents: [row('f1', 0, 10), row('f2', 300, 310)] })
    const out = T6.displayBatchesOf(T6.batchesOf(cat), undefined, E0 + 400 * MIN, 'ld-clear', { ledgerFacts: facts, mode: 'latestDispatch' })
    check('22d-4：新批出现后旧完成批清空（只剩新批 f2）', idsOf(out), ['f2'])
  }
  // 默认（不传 mode）旧行为逐字不变：同一数据走轮次累积
  {
    const cat = [agent('f1', 0), agent('f2', 300)]
    const facts = T6.settleFactsOf({ epoch: null, agents: [row('f1', 0, 10), row('f2', 300, 310)] })
    const out = T6.displayBatchesOf(T6.batchesOf(cat), undefined, E0 + 400 * MIN, 'ld-default', { ledgerFacts: facts })
    check('22d-5：默认（不传 mode）旧行为不回归（轮次累积 → f1,f2 同框，按批空闲/链条语义）',
      idsOf(out), ['f2'])
  }
}

console.log('\n[22e]【2026-11-28 errorAt 贯通】报错即收场（settle / merge / segments / settleFactFromLedger）')
{
  const T7 = mod.__test
  const MIN = 60000
  const E0 = 1795665000000
  const GAP = T7.BATCH_IDLE_GAP_MS
  const agent = (id, offsetMin) => ({ id, createdAt: E0 + offsetMin * MIN, mode: 'continuable', name: id })
  const row = (id, sMin, eMin, extra = {}) => ({
    id, name: id, mode: 'unknown',
    createdAt: E0 + sMin * MIN,
    endedAt: eMin === null ? null : E0 + eMin * MIN,
    status: eMin === null ? 'running' : 'completed',
    ...extra,
  })
  const view = (rows) => ({ epoch: null, agents: rows })

  // 22e-1：settleFactsOf 从 ledgerSnapshot 行读到 errorAt（仅非空时）
  const facts = T7.settleFactsOf(view([row('e1', 0, null, { errorAt: E0 + 5 * MIN }), row('n1', 10, 20)]))
  check('22e-1：settleFactsOf 解析 errorAt（有限正数保留；无错行不带键）',
    [facts.get('e1').errorAt, facts.get('e1').open, 'errorAt' in facts.get('n1')],
    [E0 + 5 * MIN, true, false])
  // 22e-2：errorAt 脏值 → 不带键
  const dirtyFacts = T7.settleFactsOf(view([row('d1', 0, null, { errorAt: 'x' })]))
  check('22e-2：errorAt 脏值（非有限正数）→ 键级缺席', 'errorAt' in dirtyFacts.get('d1'), false)
  // 22e-3：mergeSettleFacts 保留 errorAt（任一份有则取）
  const merged = T7.mergeSettleFacts(
    new Map([['m1', { open: false, endedAt: 100 }]]),
    new Map([['m1', { open: false, endedAt: 50, errorAt: 80 }]]),
  )
  check('22e-3：mergeSettleFacts 保留 errorAt（不改变 open/endedAt 合并语义：晚 endedAt 胜）',
    [merged.get('m1').open, merged.get('m1').endedAt, merged.get('m1').errorAt], [false, 100, 80])
  // 22e-4：settleFactFromLedger errorAt → settled（报错即已收场，不再 blocked）
  check('22e-4：settleFactFromLedger fact.errorAt 有限 → {kind: settled, settledAt=errorAt}',
    T7.settleFactFromLedger({ open: true, endedAt: null, startedAt: E0, lastEndAt: null, errorAt: E0 + 5 * MIN }, E0 + 60 * MIN),
    { kind: 'settled', settledAt: E0 + 5 * MIN })
  // 22e-5：errorAt + open 的 fact 在 segmentsOf 不阻断
  {
    // err 报错收工于 5min；a 与它同批（起点 6min，距 err 收工 1min <120s）；b 300min 新批。
    const entries = [agent('err', 0), agent('a', 6), agent('b', 300)]
    const f2 = T7.settleFactsOf(view([row('err', 0, null, { errorAt: E0 + 5 * MIN }), row('a', 6, 20), row('b', 300, 310)]))
    const segs = T7.segmentsOf(f2, entries, GAP, { now: E0 + 400 * MIN })
    check('22e-5：errorAt+open 不阻断分段（err 按报错时刻收工，b 照常新批）',
      segs.map((s) => s.agentIds), [['err', 'a'], ['b']])
  }
  // 22e-6：真在跑（无 errorAt、起点新）仍 running
  check('22e-6：无 errorAt 的近期 open → 仍 running（在跑保护不回归）',
    T7.settleFactFromLedger({ open: true, endedAt: null, startedAt: E0 + 59 * MIN, lastEndAt: null }, E0 + 60 * MIN).kind,
    'running')
}



// ══════════════════════════════════════════════════════════════════════════════
// [26]【2026-11-28 L5 补测】W5-P1-01 / W5-P1-02 / P2 / P3 修复的负向用例 + W7-022 死符号补测
//
// 背景：本工位第一轮因用户暂停只改了实现、没来得及补负向用例（V3 复核硬条件）。
// 本节按「修坏必红」补齐：
//   · P1-01 两种通道顺序都必须保留 errorAt（旧实现在「摘要在前」时丢）；
//   · P1-02 顶部进度与行 ✓ 同源（台账 completed → 1/1·100%，无台账 → 0/1·0%）；
//   · P2-02/04/05、P3-07/08/09/10 与 W7-022 死符号（batchIdleKeyOf / parseRewind*）。
// ══════════════════════════════════════════════════════════════════════════════
console.log('\n[26]【2026-11-28 L5 补测】P1-01/P1-02 负向用例 + P2/P3 + W7-022 死符号')
{
  const T = mod.__test
  const E0 = 1795665000000
  const MIN = 60000
  const freshClient = (storage) => {
    let sp = null
    new Function('window', source)({ __ModuleLoader__: { load(i) { sp = i } }, localStorage: storage })
    return sp.factory(requireFn)
  }

  // ── W5-P1-01：mergeSettleFacts 两种传入顺序都保留 errorAt ──
  const summaryFact = new Map([['x', { open: false, endedAt: E0 + 10 * MIN }]])
  const ledgerFact = new Map([['x', { open: true, endedAt: null, startedAt: E0, lastEndAt: null, errorAt: E0 + 5 * MIN }]])
  const order1 = T.mergeSettleFacts(summaryFact, ledgerFact)  // 生产顺序：摘要在前、台账在后
  const order2 = T.mergeSettleFacts(ledgerFact, summaryFact)
  check('26-1：mergeSettleFacts 摘要在前 + 台账 open+errorAt → 保留 errorAt（修坏必红：旧实现 continue 丢）',
    [order1.get('x').open, order1.get('x').endedAt, order1.get('x').errorAt], [true, null, E0 + 5 * MIN])
  check('26-2：反序（台账在前 + 摘要在后）同样保留 errorAt',
    [order2.get('x').open, order2.get('x').errorAt], [true, E0 + 5 * MIN])
  // 两个方向的“旧实现会丢”场景（修坏必红的真正锚点）：
  //   · 旧代码 fact.open === true 时整条覆盖 → 丢 current.errorAt；
  //   · 旧代码 current.open === true 时短路 continue → 丢 fact.errorAt。
  const dropByOverwrite = T.mergeSettleFacts(
    new Map([['o1', { open: false, endedAt: E0 + 10 * MIN, errorAt: E0 + 5 * MIN }]]),
    new Map([['o1', { open: true, endedAt: null, startedAt: E0 }]]),
  )
  check('26-1b：当前已有 errorAt + 对方 open 整条覆盖 → errorAt 不得丢（旧实现会丢）',
    [dropByOverwrite.get('o1').open, dropByOverwrite.get('o1').errorAt], [true, E0 + 5 * MIN])
  const dropByShortCircuit = T.mergeSettleFacts(
    new Map([['o2', { open: true, endedAt: null, startedAt: E0 }]]),
    new Map([['o2', { open: false, endedAt: E0 + 10 * MIN, errorAt: E0 + 5 * MIN }]]),
  )
  check('26-1c：当前 open 短路 + 对方 errorAt → errorAt 仍需合并（旧实现会丢）',
    [dropByShortCircuit.get('o2').open, dropByShortCircuit.get('o2').errorAt], [true, E0 + 5 * MIN])
  const minErr = T.mergeSettleFacts(
    new Map([['y', { open: false, endedAt: 200, errorAt: 90 }]]),
    new Map([['y', { open: false, endedAt: 100, errorAt: 80 }]]),
  )
  check('26-3：两份都有 errorAt → 取更早的（注释承诺；旧实现取后一份）',
    [minErr.get('y').endedAt, minErr.get('y').errorAt], [200, 80])
  check('26-4：合并结果喂 settleFactFromLedger → 报错即收场（不再判 running 阻断切轮）',
    T.settleFactFromLedger(order1.get('x'), E0 + 60 * MIN), { kind: 'settled', settledAt: E0 + 5 * MIN })

  // ── W5-P1-02：顶部进度消费台账（与行 ✓ 同源）──
  const ledgerView = { epoch: null, agents: [
    { id: 'lp1', name: 'lp1', mode: 'continuable', createdAt: E0, endedAt: E0 + 5 * MIN, status: 'completed' },
  ] }
  const progress = T.agentProgressOf([{ id: 'lp1', mode: 'continuable' }], {}, E0 + 60 * MIN, T.ledgerStatusOf(ledgerView))
  check('26-5：agentProgressOf 消费台账 completed → completed=1 / 100%（摘要读不到也行）',
    [progress.total, progress.completed, progress.percent, [...progress.completedIds]], [1, 1, 100, ['lp1']])
  const errView = { epoch: null, agents: [
    { id: 'lp2', status: 'error', createdAt: E0, endedAt: null, errorAt: E0 + 2 * MIN },
  ] }
  check('26-6：台账 error 不冒充完成（仍 0/1）',
    T.agentProgressOf([{ id: 'lp2', mode: 'continuable' }], {}, E0 + 60 * MIN, T.ledgerStatusOf(errView)).completed, 0)
  const runningSummary = { projectionValues: { subagentTiming: { settledMs: 0, active: { since: E0, through: E0 } } } }
  const runningStats = T.agentProgressOf([{ id: 'lp1', mode: 'continuable' }], { lp1: runningSummary }, E0 + 60 * MIN, T.ledgerStatusOf(ledgerView))
  check('26-7：running 真值压过台账 completed（同 agent 又跑起来 → 计运行、不计完成）',
    [runningStats.running, runningStats.completed], [1, 0])

  const catalog1 = [{ id: 'lp1', createdAt: E0, mode: 'continuable', name: 'lp1' }]
  const treeLedger = renderFull({ todos: null, catalog: catalog1, sessionId: 'l5-ledger-progress', expanded: true,
    roundEpoch: { epochTime: E0 - MIN, seq: 1 }, ledger: ledgerView, now: E0 + 60 * MIN })
  check('26-8：台账 completed → 列表行 ✓（tp-icon-done）',
    agentRowsOf(treeLedger)[0].children[0].children[0].props.className.includes('tp-icon-done'), true)
  check('26-9：同一时刻顶部进度 = 1/1 · 100%（不再「0/1 · 0%」与 ✓ 同屏）',
    treeLedger.children[0].children[2].children[0], '1/1 · 100%')
  check('26-10：标题按全批跑成 →「最近派遣（已结束）」',
    collectText(sectionOf(treeLedger, 'agents').children[0]).join(''), '最近派遣（已结束）')
  const treeNoLedger = renderFull({ todos: null, catalog: catalog1, sessionId: 'l5-ledger-progress', expanded: true,
    roundEpoch: { epochTime: E0 - MIN, seq: 1 }, now: E0 + 60 * MIN })
  check('26-11【反证】同 fixture 无台账 → 仍 0/1 · 0%（差异来源就是台账，不是别处）',
    treeNoLedger.children[0].children[2].children[0], '0/1 · 0%')

  // ── W5-P2-02：clearStickyTodos 清全部自有前缀（含 segments / batch-idle-start / diag）──
  {
    const storage = makeStorageShared()
    const cli = freshClient(storage)
    const seeds = ['tp-sticky-todos:s1', 'tp-confirm-epoch:s1', 'tp-round-boundary:s1', 'tp-batch-idle:s1',
      'tp-batch-idle-start:s1', 'tp-batch-idle-diag:last', 'tp-segments:s1', 'tp-rewind:s1', 'tp-rewind-hw:s1', 'unrelated-key']
    for (const key of seeds) storage.setItem(key, '1')
    cli.__test.clearStickyTodos()
    check('26-12：clearStickyTodos 清掉全部自有前缀（旧实现漏 segments / batch-idle-start / diag）',
      seeds.filter((key) => key !== 'unrelated-key' && storage.getItem(key) !== null), [])
    check('26-13：非本插件键不受影响（绝不碰他人 localStorage）', storage.getItem('unrelated-key'), '1')
  }

  // ── W5-P2-04：todosOf / writeSegments 同值去抖 ──
  {
    const storage = makeStorageShared({ writes: true })
    const cli = freshClient(storage)
    const list = [{ content: '甲', status: 'pending' }]
    cli.__test.todosOf(list, 'l5-dedupe')
    const afterFirst = storage.writes.length
    cli.__test.todosOf(list, 'l5-dedupe')
    check('26-14：todosOf 同值不重复写盘（展开态每秒 tick 不再 setItem）',
      [afterFirst >= 1, storage.writes.length], [true, afterFirst])
    const batches = [{ batchNo: 1, agentIds: ['a'], startAt: E0, endAt: E0 + MIN }]
    const w1 = cli.__test.writeSegments('l5-seg', batches, E0)
    const afterSeg1 = storage.writes.length
    const w2 = cli.__test.writeSegments('l5-seg', batches, E0 + 1000)
    check('26-15：writeSegments 分段内容不变 → 不再写盘（computedAt 不再造成永远不等）',
      [w1, w2, storage.writes.length], [true, false, afterSeg1])
    const w3 = cli.__test.writeSegments('l5-seg', [{ batchNo: 1, agentIds: ['a', 'b'], startAt: E0, endAt: E0 + MIN }], E0 + 2000)
    check('26-16：分段内容变化 → 照常写盘', [w3, storage.writes.length], [true, afterSeg1 + 1])
  }

  // ── W5-P2-05：firstRunningIndexOf 走 settle 判态（老 open / 报错不救援）──
  {
    const entries = [{ id: 'fr1', createdAt: E0, mode: 'continuable', name: 'fr1' }]
    const staleFacts = T.settleFactsOf({ epoch: null, agents: [{ id: 'fr1', createdAt: E0, endedAt: null, status: 'running' }] })
    check('26-17：老 open run（超 45 分钟）→ 不算在跑（不把旧 agent 救援回显示）',
      T.firstRunningIndexOf(entries, undefined, staleFacts, E0 + 60 * MIN), -1)
    const freshFacts = T.settleFactsOf({ epoch: null, agents: [{ id: 'fr1', createdAt: E0 + 59 * MIN, endedAt: null, status: 'running' }] })
    check('26-18：近期 open run → 仍算在跑（A-20 救援不回归）',
      T.firstRunningIndexOf([{ id: 'fr1', createdAt: E0 + 59 * MIN }], undefined, freshFacts, E0 + 60 * MIN), 0)
    const errFacts = T.settleFactsOf({ epoch: null, agents: [{ id: 'fr1', createdAt: E0, endedAt: null, errorAt: E0 + 5 * MIN, status: 'error' }] })
    check('26-19：open+errorAt（报错）→ 已收场，不算在跑',
      T.firstRunningIndexOf(entries, undefined, errFacts, E0 + 60 * MIN), -1)
  }

  // ── W5-P2-03：stale 判据一份实现 + 显式上下文开关（显示侧保留 W8 契约）──
  {
    const noLE = { projectionValues: { subagentTiming: { settledMs: 0, active: { since: E0 - 3 * 60 * MIN, through: E0 } } } }
    check('26-20：显示侧（缺 lastEvent）保持 W8 保守：不判疑似中断（长 turn 保护）',
      T.staleRunningOf({ x: noLE }, 'x', E0), false)
    check('26-21：切轮侧同 fixture 开 allowSinceFallback → 按陈旧在跑收工（BIP-7 同源）',
      [T.staleRunningOf({ x: noLE }, 'x', E0, { allowSinceFallback: true }),
        T.settleFactOf({ x: noLE }, 'x', E0).kind], [true, 'stale'])
  }

  // ── W5-P3-07：durationOf 台账固定时长在摘要缺失时也生效 ──
  check('26-22：durationOf 摘要有缺失但台账双值齐全 → 固定时长',
    T.durationOf(null, E0 + 99 * MIN, { createdAt: E0, endedAt: E0 + 5 * MIN }), 5 * MIN)
  check('26-23：errorAt 优先于 endedAt（报错时刻即最后事实时刻）',
    T.durationOf(undefined, E0 + 99 * MIN, { createdAt: E0, endedAt: E0 + 8 * MIN, errorAt: E0 + 3 * MIN }), 3 * MIN)

  // ── W5-P3-08：ctx.effect 抛错不得中断 apply ──
  {
    const captured = []
    let threw = false
    try {
      mod.apply({
        slots: { inject(name, factory) { return factory() }, register(spec, comp) { captured.push(comp); return () => {} } },
        effect() { throw new Error('effect boom') },
      })
    } catch { threw = true }
    check('26-24：effect 服务抛错 → apply 不中断（仍注册面板 + 静默降级）',
      [threw, typeof captured[0]], [false, 'function'])
  }

  // ── W5-P3-09：stale 计划 aria 统计与显示行同口径 ──
  {
    mod.__test.clearStickyTodos()
    renderFull({ todos: [{ content: '完成项', status: 'completed' }, { content: '待办一', status: 'pending' }, { content: '待办二', status: 'pending' }], catalog: [], sessionId: 'l5-plan-aria', expanded: true })
    const staleTree = renderFull({ todos: null, catalog: [], sessionId: 'l5-plan-aria', expanded: true })
    const plan = sectionOf(staleTree, 'plan')
    check('26-25：stale 过滤后 aria 统计只数显示行（0/2，不是 1/3）',
      [plan.props['data-plan-completed'], plan.props['data-plan-total'], plan.props['aria-label']],
      ['0', '2', '本轮计划：0/2 完成'])
    mod.__test.clearStickyTodos()
  }

  // ── W5-P3-10：batchIdleDebugOf 与 batchIdleCutOf 同 gapMs ──
  {
    const entries = [{ id: 'g1', createdAt: E0, mode: 'continuable' }, { id: 'g2', createdAt: E0 + MIN, mode: 'continuable' }]
    const facts = T.settleFactsOf({ epoch: null, agents: [{ id: 'g1', createdAt: E0, endedAt: E0 + 10 * 1000, status: 'completed' }] })
    const cut = T.batchIdleCutOf(entries, undefined, E0 + 10 * MIN, { ledgerFacts: facts, gapMs: 30 * 1000 })
    const dbg = T.batchIdleDebugOf(entries, undefined, E0 + 10 * MIN, facts, { gapMs: 30 * 1000 })
    check('26-26：debug 的诊断切点与正式 cut 同口径（自定义 gapMs）',
      [cut === null ? null : cut.index, dbg.candidateIdx], [1, 1])
    check('26-27：默认 gapMs（120s）下 60s 间隔不算新批',
      T.batchIdleDebugOf(entries, undefined, E0 + 10 * MIN, facts).candidateIdx, null)
  }

  // ── W5-P2-06：CLIENT_REV 随构建 bump ──
  check('26-28：CLIENT_REV 已随构建 bump（不再写死 v7-segments）且 diag 用它',
    [typeof T.CLIENT_REV === 'string' && T.CLIENT_REV !== 'v7-segments', source.includes('rev: CLIENT_REV')], [true, true])

  // ── W7-022：本套件死符号补测（batchIdleKeyOf / normalizeRewindHighWater / parseRewind*）──
  check('26-29：batchIdleKeyOf 键前缀（W7-022 死符号补测）', T.batchIdleKeyOf('s1'), 'tp-batch-idle:s1')
  const hw = T.parseRewindHighWater(JSON.stringify({ turn: 3, seq: 1, count: 5,
    rows: [{ id: 'a', name: 'a', mode: 'continuable', createdAt: E0 }], at: E0 }))
  check('26-30：parseRewindHighWater 往返（W7-022 死符号补测）',
    [hw.turn, hw.seq, hw.count, hw.rows.length, hw.at, hw.pending], [3, 1, 5, 1, E0, null])
  check('26-31：parseRewindHighWater 垃圾 / 无轴 → null',
    [T.parseRewindHighWater('{'), T.parseRewindHighWater('null')], [null, null])
  const mark = T.parseRewindMark(JSON.stringify({ at: E0, turn: 2, axis: 'turn', from: 3, to: 2,
    rows: [{ id: 'b' }], updatedAt: E0 }))
  check('26-32：parseRewindMark 往返（W7-022 死符号补测）',
    [mark.at, mark.turn, mark.axis, mark.from, mark.to, mark.rows.map((r) => r.id), mark.updatedAt],
    [E0, 2, 'turn', 3, 2, ['b'], E0])

  // ── W7-005：12 份同构 makeStorage 已收敛（本文件；注意 source 是 client.js，
  // 这里需读本测试文件自身）──
  const selfSource = readFileSync(new URL('./test-client.mjs', import.meta.url), 'utf8')
  check('26-33：makeStorage 共享工厂存在且 12 处调用都委托它（W7-005）',
    [typeof makeStorageShared === 'function', (selfSource.match(/makeStorage = \(\) => makeStorageShared/g) ?? []).length], [true, 12])
  check('26-34：套件内不再有本地 makeStorage 函数体', (selfSource.match(/const makeStorage = \(\) => \{/g) ?? []).length, 0)
}

// ══════════════════════════════════════════════════════════════════════════════
// [27]【2026-11-28 NEW-5】面板暂停语义：被 send_interrupt 叫停的运行不得显示「✓ 已完成」
//
// 用户实测：lead 叫停 5 个子代理后，面板「最近派遣」仍显示绿色 ✓「（已完成）」。
// 判据：ledgerStatus.interruptAt 为有限正数（kind:'interrupt' 记账在案）且 run 已收场
// （completed / ended）→ 「⏹ 已暂停 · 用户叫停」（warning 色 tp-icon-aborted）。
// 优先级：error 仍报错优先；completed+interruptAt → 暂停；ended/aborted+interruptAt → 暂停；
//        completed 无 interruptAt → ✓ 已完成（正常完成不许变灰）；aborted 无 → 意外中止。
// ══════════════════════════════════════════════════════════════════════════════
console.log('\n[27]【2026-11-28 NEW-5】暂停语义：被用户叫停的运行不显示「已完成」')
{
  const T = mod.__test
  const E0 = 1795665000000
  const MIN = 60000
  const PAUSED = '（已暂停 · 用户叫停）'
  const row22 = (status, extra = {}) => ({ status, endedAt: E0 + 5 * MIN, stopReason: 'completed', ...extra })

  // ① completed + interruptAt → 已暂停（不得绿 ✓ / 已完成）
  const pausedRow = T.agentRowStateOf(false, 'none', true, false, row22('completed', { interruptAt: E0 + 2 * MIN }))
  check('27-1：completed+interruptAt → ⏹「已暂停 · 用户叫停」+ 警告色（不是绿 ✓ 已完成）',
    [pausedRow.icon, pausedRow.note, pausedRow.iconClass],
    ['⏹', PAUSED, 'tp-icon-aborted'])
  // ② completed 无 interruptAt → 仍 ✓ 已完成（正常完成不许变灰）
  check('27-2：completed 无 interruptAt → ✓「（已完成）」（正常完成不回归灰）',
    T.agentRowStateOf(false, 'none', true, false, row22('completed')),
    { icon: '✓', note: '（已完成）', iconClass: 'tp-icon-done' })
  // ③ error + interruptAt → 仍报错优先（✕）
  check('27-3：error+interruptAt → ✕（报错）优先，不被叫停语义覆盖',
    T.agentRowStateOf(false, 'none', false, false, { status: 'error', endedAt: E0 + 5 * MIN, errorAt: E0 + 2 * MIN, interruptAt: E0 + 3 * MIN }),
    { icon: '✕', note: '（报错）', iconClass: 'tp-icon-error' })
  // ④ ended/aborted + interruptAt → 已暂停（与既有手动中止语义合并）
  check('27-4：ended+aborted+interruptAt → ⏹「已暂停 · 用户叫停」（合并手动中止语义）',
    T.agentRowStateOf(false, 'none', false, false,
      { status: 'ended', endedAt: E0 + 5 * MIN, stopReason: 'aborted', interruptAt: E0 + 2 * MIN }),
    { icon: '⏹', note: PAUSED, iconClass: 'tp-icon-aborted' })
  // ⑤ aborted 无 interruptAt → 意外中止（不变）
  check('27-5：ended+aborted 无 interruptAt → ⚠（意外中止）不变',
    T.agentRowStateOf(false, 'none', false, false,
      { status: 'ended', endedAt: E0 + 5 * MIN, stopReason: 'aborted', interruptAt: null }),
    { icon: '⚠', note: '（意外中止）', iconClass: 'tp-icon-error' })

  // 「最近派遣」note 路径：agentNoteOf 传 ledger 与 agentRowStateOf 同源；不传 → 旧行为
  check('27-6：agentNoteOf(…, ledger) → 已暂停（「最近派遣」note 路径同源）',
    [T.agentNoteOf(false, 'none', true, false, row22('completed', { interruptAt: E0 + 2 * MIN })),
      T.agentNoteOf(false, 'none', true, false, row22('completed'))],
    [PAUSED, '（已完成）'])

  // 端到端：台账 completed+interruptAt → 行 ⏹ 已暂停、顶部 0/1·0%、标题不宣称已结束
  const ledgerPaused = { epoch: null, agents: [
    { id: 'np1', name: 'np1', mode: 'continuable', createdAt: E0, endedAt: E0 + 5 * MIN, status: 'completed', stopReason: 'completed', interruptAt: E0 + 2 * MIN },
  ] }
  const catalogPaused = [{ id: 'np1', createdAt: E0, mode: 'continuable', name: 'np1' }]
  const treePaused = renderFull({ todos: null, catalog: catalogPaused, sessionId: 'l5-new5-paused', expanded: true,
    roundEpoch: { epochTime: E0 - MIN, seq: 1 }, ledger: ledgerPaused, now: E0 + 60 * MIN })
  const pausedDomRow = agentRowsOf(treePaused)[0]
  const pausedText = collectText(sectionOf(treePaused, 'agents')).join('|')
  check('27-7：端到端渲染 → 行图标 ⏹ + 后缀「已暂停 · 用户叫停」+ 警告色 class',
    [pausedDomRow.children[0].children[0].props.className.includes('tp-icon-aborted'),
      pausedText.includes(PAUSED)], [true, true])
  check('27-8：端到端渲染 → 整节不再出现「（已完成）」绿 ✓ 文案',
    pausedText.includes('（已完成）'), false)
  check('27-9：顶部进度不含被叫停者（0/1 · 0%），与行不宣称完成同源',
    treePaused.children[0].children[2].children[0], '0/1 · 0%')
  check('27-10：标题不宣称「最近派遣（已结束）」',
    collectText(sectionOf(treePaused, 'agents').children[0]).join(''), '最近派遣')

  // 对照：同一 fixture 去掉 interruptAt → 回到 ✓ 已完成 + 1/1·100%（不误伤正常完成）
  const ledgerDone = { epoch: null, agents: [
    { id: 'nd1', name: 'nd1', mode: 'continuable', createdAt: E0, endedAt: E0 + 5 * MIN, status: 'completed', stopReason: 'completed' },
  ] }
  const treeDone = renderFull({ todos: null, catalog: [{ id: 'nd1', createdAt: E0, mode: 'continuable', name: 'nd1' }],
    sessionId: 'l5-new5-done', expanded: true, roundEpoch: { epochTime: E0 - MIN, seq: 1 }, ledger: ledgerDone, now: E0 + 60 * MIN })
  check('27-11【反证】无 interruptAt 的 completed → ✓ 已完成 + 顶部 1/1·100%',
    [collectText(sectionOf(treeDone, 'agents')).join('|').includes('（已完成）'),
      treeDone.children[0].children[2].children[0]], [true, '1/1 · 100%'])

  // 死任务提示（共享任务）：completed+interruptAt → agent-paused-manual；无 → agent-completed
  const task = { id: 't1', subject: 'x', status: 'in_progress', ownerId: 'np1' }
  const statusMap = T.ledgerStatusOf(ledgerPaused)
  check('27-12：死任务提示 completed+interruptAt → agent-paused-manual（不告诉用户「已完成」）',
    T.taskHealthOf(task, new Map([['np1', { open: false, endedAt: E0 + 5 * MIN }]]), statusMap), 'agent-paused-manual')
  check('27-13：死任务提示 completed 无 interruptAt → agent-completed 不回归',
    T.taskHealthOf({ ...task, ownerId: 'nd1' }, new Map([['nd1', { open: false, endedAt: E0 + 5 * MIN }]]), T.ledgerStatusOf(ledgerDone)), 'agent-completed')

  // 台账脏值防御：interruptAt 非有限正数 → 不判暂停（仍 ✓）
  check('27-14：interruptAt 脏值（0 / 字符串）→ 不判暂停（仍 ✓ 已完成）',
    [T.agentRowStateOf(false, 'none', true, false, { status: 'completed', endedAt: E0, interruptAt: 0 }).icon,
      T.agentRowStateOf(false, 'none', true, false, { status: 'completed', endedAt: E0, interruptAt: 'x' }).icon],
    ['✓', '✓'])
}


// ══════════════════════════════════════════════════════════════════════════════
// [28]【2026-11-29 NEW-6】头部收起态「N 已暂停」角标
//
// 用户实测：NEW-5 后展开面板行已显示「⏹ 已暂停 · 用户叫停」，但会话头部收起态
// 只有「进度 [bar] 0/1 · 0% ▾」，右侧没有任何暂停标识（运行时有「N 运行中」）。
// 修法：trigger 消费 agentProgressOf 的 pausedIds/paused（与行/顶部同源），
// 渲染 span.tp-paused「N 已暂停」（amber warning token，title「被用户叫停的子代理数」）；
// 与「N 运行中」可并存（混合批次必须能看出暂停存在）；aria-label 追加「，Z 已暂停」。
// ══════════════════════════════════════════════════════════════════════════════
console.log('\n[28]【2026-11-29 NEW-6】头部收起态「N 已暂停」角标')
{
  const T = mod.__test
  const E0 = 1795665000000
  const MIN = 60000
  const agentRow = (id) => ({ id, createdAt: E0, mode: 'continuable', name: id })
  const ledgerOf = (ids, extra = {}) => ({ epoch: null, agents: ids.map((id) => ({
    id, name: id, mode: 'continuable', createdAt: E0, endedAt: E0 + 5 * MIN, status: 'completed', stopReason: 'completed', ...extra,
  })) })
  const triggerOf = (tree) => tree.children[0]
  const childOf = (tree, cls) => triggerOf(tree).children.find((child) => child && child.props
    && String(child.props.className || '').includes(cls)) ?? null
  const renderCollapsed = (options) => renderFull({ todos: null, expanded: false, now: E0 + 60 * MIN,
    roundEpoch: { epochTime: E0 - MIN, seq: 1 }, ...options })

  // ① 暂停 run 在批次内 → trigger 含「N 已暂停」角标（amber class）
  const treePaused = renderCollapsed({ catalog: [agentRow('pb1')], sessionId: 'l5-new6-paused',
    ledger: ledgerOf(['pb1'], { interruptAt: E0 + 2 * MIN }) })
  const pausedBadge = childOf(treePaused, 'tp-paused')
  check('28-1：暂停 run 在批次内 → trigger 含「1 已暂停」角标', pausedBadge?.children?.[0], '1 已暂停')
  check('28-2：角标 title + amber 警告色 class（tp-paused）',
    [pausedBadge?.props?.title, pausedBadge?.props?.className], ['被用户叫停的子代理数', 'tp-paused'])
  check('28-3：CSS 定义 .tp-paused:not(.tp-row) 且用 warning token（不污染计划行 .tp-row.tp-paused）',
    [source.includes('.tp-paused:not(.tp-row)'), source.includes('--dsw-alias-state-warning-primary,#c47f17')], [true, true])

  // ② 无暂停 → 不含角标
  const treeDone = renderCollapsed({ catalog: [agentRow('pd1')], sessionId: 'l5-new6-done', ledger: ledgerOf(['pd1']) })
  check('28-4：无暂停 → trigger 不含「已暂停」角标', childOf(treeDone, 'tp-paused'), null)

  // ③ 有运行中 → 仍显示「N 运行中」；混合批次可同时看到暂停
  const runningSummary = { projectionValues: { subagentTiming: { settledMs: 0,
    active: { since: E0 + 30 * 1000, through: E0 + 30 * 1000 } } } }
  const treeMixed = renderCollapsed({ catalog: [agentRow('pb1'), agentRow('pb2')], sessionId: 'l5-new6-mixed',
    ledger: ledgerOf(['pb1'], { interruptAt: E0 + 2 * MIN }),
    useSessions: (selector) => selector({ byId: { pb2: runningSummary } }) })
  check('28-5：有运行中 → 仍显示「1 运行中」', childOf(treeMixed, 'tp-running')?.children?.[0], '1 运行中')
  check('28-6：混合批次同时显示暂停角标（必须能看出暂停存在）', childOf(treeMixed, 'tp-paused')?.children?.[0], '1 已暂停')

  // ④ 全部完成且无暂停 → 运行/暂停两个角标都不渲染（收起态仍是 4 个固定子元素）
  check('28-7：全部完成无暂停 → 运行/暂停角标都不渲染，子元素仍 4 个',
    [childOf(treeDone, 'tp-running'), childOf(treeDone, 'tp-paused'), triggerOf(treeDone).children.length],
    [null, null, 4])

  // ⑤ 暂停不计入 completed（0/1 · 0%），aria-label 追加「，Z 已暂停」
  check('28-8：暂停不计 completed（0/1 · 0% 保持）', triggerOf(treePaused).children[2].children[0], '0/1 · 0%')
  check('28-9：aria-label 追加「，1 已暂停」',
    triggerOf(treePaused).props['aria-label'], '子代理进度：0/1 完成，1 已暂停')
  check('28-10：无暂停时 aria-label 保持旧文案', triggerOf(treeDone).props['aria-label'], '子代理进度：1/1 完成')

  // ⑥ 多个暂停 → 计数正确（同源 pausedIds.size）
  const treeTwo = renderCollapsed({ catalog: [agentRow('p1'), agentRow('p2')], sessionId: 'l5-new6-two',
    ledger: ledgerOf(['p1', 'p2'], { interruptAt: E0 + 2 * MIN }) })
  check('28-11：2 个暂停 → 「2 已暂停」', childOf(treeTwo, 'tp-paused')?.children?.[0], '2 已暂停')
  check('28-12：agentProgressOf.paused 与行同源（pausedIds 集合）',
    [...T.agentProgressOf([agentRow('p1'), agentRow('p2')], {}, E0 + 60 * MIN, T.ledgerStatusOf(ledgerOf(['p1', 'p2'], { interruptAt: E0 + 2 * MIN }))).pausedIds],
    ['p1', 'p2'])
}


// ══════════════════════════════════════════════════════════════════════════════
// [29]【2026-11-29 NEW-7】轮边界前移：真实台账时间线回归夹具
//
// 用户实测（真实会话 ledger.jsonl，2026-11-28 21:30 ~ 11-29 13:42）：
//   批 A 21:30-22:22 / 批 B 23:03-00:46 / 批 C 00:58 deploy-1 / 批 D 01:06 pausetest /
//   批 E 13:35 l5 + 13:38 deploy-2。E 已空闲 30 分钟，面板却从批 B 累积 9 条。
// 根因（实测复现）：segmentsOf 用 catalog 首次创建时刻当 run 起点，而同一 agent id 会被
// 多轮复用 —— 最新 run（13:35）的长 end（13:37）把 22:04→13:37 当成同一批的 maxEnd，
// 5 批并成 1 个巨型批 → segmentCut=0 → 批空闲切点无法前移。
// 修法：① segmentsOf 对「跨波复用」（最新 run 起点比 catalog 晚 >30min）用最新 run 起点；
//       ② segmentCutIndexOf 用「第一个 createdAt >= 最后分段起点的 entry」定切点（不再被
//          复用老 id 的旧下标拉回）；③ 无新 entry 且成员在跑时保留旧下标（BIP5-3 的续跑语义）；
//       ④ displayBatchesOf 前移切点后补回最新批被复用的老 id 与旧批仍在跑者。
// ══════════════════════════════════════════════════════════════════════════════
console.log('\n[29]【2026-11-29 NEW-7】轮边界前移：真实台账时间线夹具')
{
  const T = mod.__test
  const MIN = 60000
  const REAL_EPOCH = 1795874338893 // 最后一次并发确认 2026-11-28 22:18:58.893 +08
  const NOW = 1795932720000        // 用户观测时刻 2026-11-29 14:12 +08
  // 真实 ledger.jsonl 的 19 个 run（17 个 agent，含多轮复用）：[id, startMs, endMs|null]
  const RUNS = [
    ['116ac646-0cb3-46f4-9e06-417aee12193d', 1795872618055, 1795873613605],
    ['2a152b56-693e-42db-b2d3-5627db90857e', 1795872618227, 1795874134869],
    ['c23fcad4-f1d5-4a8d-b33a-dcd907bd90a7', 1795872618429, 1795873921541],
    ['c23fcad4-f1d5-4a8d-b33a-dcd907bd90a7', 1795873940238, 1795874122841],
    ['f15da288-d8eb-40c0-b5ed-41e40473aa61', 1795874122717, 1795875526571],
    ['2affb64f-0293-4b25-b9b8-74359c9eb147', 1795874672853, 1795875764088],
    ['7b523562-4c2b-4f67-a515-197105d2f3d2', 1795874769236, 1795875749012],
    ['ab0917ea-4960-47d3-8ec5-b25fec5cfeac', 1795875523928, 1795875713326],
    ['2affb64f-0293-4b25-b9b8-74359c9eb147', 1795878215810, 1795878716904],
    ['7b523562-4c2b-4f67-a515-197105d2f3d2', 1795878216021, 1795880288390],
    ['9c57c6d4-441f-4d0a-85e5-b94d60a35f45', 1795878732125, 1795879504461],
    ['ab0917ea-4960-47d3-8ec5-b25fec5cfeac', 1795879522825, 1795879856848],
    ['9b69aaf2-03ec-4b92-9f1a-c9c858361ec6', 1795880300170, 1795882977717],
    ['a6290135-c6e9-4e62-bc88-bda853243b89', 1795882995880, 1795884290064],
    ['c23fcad4-f1d5-4a8d-b33a-dcd907bd90a7', 1795884303972, 1795884383524],
    ['27a2fd41-6b29-4d7b-ac83-551f4fe7356d', 1795885099131, 1795885362508],
    ['0412b3f4-cf13-446d-a890-df1a92b20b1c', 1795885571580, 1795885577765],
    ['2affb64f-0293-4b25-b9b8-74359c9eb147', 1795930500416, 1795930672210],
    ['5828ce5c-9428-44c9-9dda-08d6d472bce1', 1795930682769, 1795930944141],
  ]
  const firstStart = new Map()
  for (const [id, start] of RUNS) if (!firstStart.has(id)) firstStart.set(id, start)
  const entries = [...firstStart.entries()].sort((a, b) => a[1] - b[1])
    .map(([id, createdAt]) => ({ id, name: id.slice(0, 8), mode: 'continuable', createdAt }))
  const view = { epoch: null, agents: RUNS.map(([id, start, end]) => ({
    id, name: id.slice(0, 8), mode: 'continuable', createdAt: start,
    endedAt: end, status: end === null ? 'running' : 'completed',
  })) }
  const facts = T.settleFactsOf(view)
  const batches = T.batchesOf(entries)
  const segs = T.segmentsOf(facts, entries, T.BATCH_IDLE_GAP_MS, { now: NOW })
  const idsOf = (list) => list.map((entry) => entry.id.slice(0, 8))
  const L5 = '2affb64f'
  const DEPLOY2 = '5828ce5c'
  const PAUSETEST = '0412b3f4'
  const BATCH_B = '7b523562'

  check('29-1：真实时间线 → 5 批（旧实现把 5 批并成 1 批；批 E = 13:35 l5 + 13:38 deploy-2）',
    [segs.length, idsOf(segs[segs.length - 1].agentIds.map((id) => ({ id })))], [5, [L5, DEPLOY2]])
  check('29-2：批 E 起点 = 13:35（l5 的 13:35 run）',
    new Date(segs[segs.length - 1].startAt).toISOString(), '2026-11-29T05:35:00.416Z')
  const epochOpt = { epoch: { epochTime: REAL_EPOCH, seq: 2 } }
  check('29-3：纪元（22:18:58）+ 批空闲取更晚 → 只显示批 E 两行（l5 + deploy-2，不再 9 条）',
    idsOf(T.displayBatchesOf(batches, undefined, NOW, 'real-session', { ...epochOpt, ledgerFacts: facts, segments: segs })),
    [L5, DEPLOY2])
  check('29-4：pausetest（01:06 旧批）与批 B（23:03）都不出现在最新视图',
    (() => { const ids = idsOf(T.displayBatchesOf(batches, undefined, NOW, 'real-session', { ...epochOpt, ledgerFacts: facts, segments: segs })); return [ids.includes(PAUSETEST), ids.includes(BATCH_B)] })(),
    [false, false])
  check('29-5：无纪元 → 批空闲切轮仍生效（只到批 E 的 deploy-2，不回退批 B/C/D）',
    idsOf(T.displayBatchesOf(batches, undefined, NOW, 'real-session', { ledgerFacts: facts, segments: segs })),
    [DEPLOY2])
  check('29-6：重启后（summaries/timing 全不可读）→ 台账分段仍把轮起点切到最新批',
    idsOf(T.displayBatchesOf(batches, undefined, NOW, 'real-session', { ...epochOpt, ledgerFacts: facts, segments: segs })),
    [L5, DEPLOY2])
  check('29-7：segmentCut 落在批 E（deploy-2 下标 12），不是批 B',
    [T.segmentCutIndexOf(entries, segs, undefined, NOW, facts), T.roundStartByEpoch(entries, REAL_EPOCH)],
    [12, 4])
}

// ══════════════════════════════════════════════════════════════════════════════
// [30]【2026-11-29 NEW-8】孤儿运行状态 + 展开按当前时刻重算
//
// 用户实测：宿主重启杀死了正在干活的 L5 子代理（台账只有 start 无 end、摘要已无 active），
// 但面板行仍显示蓝色 ▸「（有进行中任务）」，看起来像还在跑。
// 修法：ledgerOrphanStoppedOf —— 台账 status='running'（或 status 缺失但有 createdAt）
// 且 endedAt 为空、running!==true、timing 可读（摘要已加载）→ ⚠「已停止 · 进程中断」；
// 若有 in_progress 任务 → 「已停止 · 任务未收工」；taskHealthOf 同步 'agent-stale'。
// 展开时强制用当前时刻重算：useNow 在展开期间恒有心跳（不再只限「有在跑」）。
// ══════════════════════════════════════════════════════════════════════════════
console.log('\n[30]【2026-11-29 NEW-8】孤儿运行状态 + 展开按当前时刻重算')
{
  const T = mod.__test
  const E0 = 1795665000000
  const MIN = 60000
  const openLedger = { status: 'running', endedAt: null, createdAt: E0 }
  const noteOf = (row) => {
    const button = row.children[0]
    const note = (button.children || []).find((child) => child && child.props
      && String(child.props.className || '').includes('tp-agent-note'))
    return note ? note.children[0] : ''
  }

  // ── 判据（纯函数）──
  check('30-1：台账 open 无 end + running=false（摘要可读无 active）→ ⚠「已停止 · 进程中断」',
    T.agentRowStateOf(false, 'none', false, false, openLedger, true),
    { icon: '⚠', note: '（已停止 · 进程中断）', iconClass: 'tp-icon-error' })
  check('30-2：running=true → 仍 ▸「（正在运行）」（不误伤真在跑）',
    T.agentRowStateOf(true, 'none', false, false, openLedger, true),
    { icon: '▸', note: '（正在运行）', iconClass: 'tp-icon-running' })
  check('30-3：running=true + stale=true → 「（疑似中断）」优先（不误判已停止）',
    T.agentRowStateOf(true, 'none', false, false, openLedger, true, true === false ? true : false),
    { icon: '▸', note: '（正在运行）', iconClass: 'tp-icon-running' })
  check('30-3b：stale=true（疑似中断）→ ◌ 不降级为已停止',
    T.agentRowStateOf(true, 'none', false, true, openLedger, true),
    { icon: '◌', note: '（疑似中断）', iconClass: 'tp-icon-idle' })
  check('30-4：open + 任务 in_progress → 「（已停止 · 任务未收工）」而不是「（有进行中任务）」',
    T.agentRowStateOf(false, 'in_progress', false, false, openLedger, true),
    { icon: '⚠', note: '（已停止 · 任务未收工）', iconClass: 'tp-icon-error' })
  check('30-5：completed 有 end → 仍 ✓「（已完成）」（不回归）',
    T.agentRowStateOf(false, 'none', true, false, { status: 'completed', endedAt: E0 + MIN, createdAt: E0 }, true),
    { icon: '✓', note: '（已完成）', iconClass: 'tp-icon-done' })
  check('30-6：timing 不可读（重启首帧摘要未加载）→ 保守不判已停止（旧行为，不误伤）',
    T.agentRowStateOf(false, 'none', false, false, openLedger, false),
    { icon: '○', note: '', iconClass: 'tp-icon-idle' })

  // ── 端到端：行 + 死任务提示同源 ──
  const ledgerOrphan = { epoch: null, agents: [{ id: 'orphan1', name: 'orphan1', mode: 'continuable', createdAt: E0, endedAt: null, status: 'running' }] }
  const summariesOrphan = { orphan1: { projectionValues: { subagentTiming: { settledMs: 5000 } } } }
  const teamOrphan = { enabled: true, tasks: [{ id: 'task-orphan', subject: '孤儿任务', status: 'in_progress', ownerId: 'orphan1' }] }
  const treeOrphan = renderFull({ todos: null, catalog: [{ id: 'orphan1', createdAt: E0, mode: 'continuable', name: 'orphan1' }],
    team: teamOrphan, sessionId: 'l5-new8-orphan', expanded: true, roundEpoch: { epochTime: E0 - MIN, seq: 1 },
    ledger: ledgerOrphan, useSessions: (selector) => selector({ byId: summariesOrphan }), now: E0 + 60 * MIN })
  const orphanRow = agentRowsOf(treeOrphan)[0]
  check('30-7：端到端行 → ⚠ +「已停止 · 任务未收工」+ 红色 error class（不再是蓝色有进行中任务）',
    [noteOf(orphanRow), orphanRow.children[0].children[0].props.className.includes('tp-icon-error'),
      collectText(agentRowsOf(treeOrphan)[0]).join('|').includes('有进行中任务')],
    ['（已停止 · 任务未收工）', true, false])
  const sharedText = collectText(sectionOf(treeOrphan, 'shared-tasks')).join('|')
  check('30-8：死任务提示同源 → data-task-health=agent-stale +「子代理已停止，任务未收工」',
    [(sectionOf(treeOrphan, 'shared-tasks').children[1].children.find((row) => row?.props?.['data-task-health'] !== undefined)?.props?.['data-task-health']),
      sharedText.includes('子代理已停止，任务未收工'), sharedText.includes('有进行中任务')],
    ['agent-stale', true, false])

  // ── 点击展开 → 用当前时刻重算（同一 fixture 换 now 重渲染，状态随之变化）──
  const activeSummary = { projectionValues: { subagentTiming: { settledMs: 0, active: { since: E0, through: E0 + 30 * 1000 } }, subagentLastEvent: E0 + 30 * 1000 } }
  const treeFresh = renderFull({ todos: null, catalog: [{ id: 'run1', createdAt: E0, mode: 'continuable', name: 'run1' }],
    sessionId: 'l5-new8-refresh', expanded: true, roundEpoch: { epochTime: E0 - MIN, seq: 1 },
    useSessions: (selector) => selector({ byId: { run1: activeSummary } }), now: E0 + 60 * 1000 })
  const treeStale = renderFull({ todos: null, catalog: [{ id: 'run1', createdAt: E0, mode: 'continuable', name: 'run1' }],
    sessionId: 'l5-new8-refresh', expanded: true, roundEpoch: { epochTime: E0 - MIN, seq: 1 },
    useSessions: (selector) => selector({ byId: { run1: activeSummary } }), now: E0 + 50 * MIN })
  check('30-9：同一 fixture 用新 now 重渲染 → 运行 ▸ 转为「疑似中断」◌（展开重渲染即按当前时刻重算）',
    [noteOf(agentRowsOf(treeFresh)[0]), noteOf(agentRowsOf(treeStale)[0])],
    ['（正在运行）', '（疑似中断）'])
  check('30-10：展开期间 useNow 恒有心跳（源码护栏：useNow(expandedState === true)，不再只限有在跑）',
    source.includes('useNow(expandedState === true)'), true)
}

// ══════════════════════════════════════════════════════════════════════════════
// [31]【2026-11-29 NEW-9】运行判据改用会话级 SessionSummary.running
//
// 用户实测：demo-run2 已被杀（点进会话显示错误），面板仍蓝色 ▸「（正在运行）」、
// 头部「1 运行中」。根因：isRunning 只看 subagentTiming.active；而 subagent/end 未落
// （崩溃/强杀/子会话内停止）时 active 永真（官方 settled 只在优雅退出落盘）。
// 官方自身判据：dsh-api-session-controller/src/list.ts summaryFor:
//   running = ctx.agents.get(id)?.status === 'running'。
// 修法：isRunning 优先 summary.running（boolean），缺失才回落 timing.active。
// ══════════════════════════════════════════════════════════════════════════════
console.log('\n[31]【2026-11-29 NEW-9】运行判据：会话级 running 优先')
{
  const T = mod.__test
  const E0 = 1795665000000
  const MIN = 60000
  const activeResidue = { since: E0, through: E0 }
  const summaryOf = (extra) => ({ ...extra, projectionValues: { subagentTiming: { settledMs: 0, active: activeResidue } } })
  const runningFalse = { dda3d16b: summaryOf({ running: false }) }
  const runningTrue = { r1: { running: true } }
  const noFlagActive = { a1: { projectionValues: { subagentTiming: { settledMs: 0, active: activeResidue } } } }
  const noFlagNoTiming = { u1: { sessionId: 'u1' } }

  check('31-1：running=false + active 残留 → 不在跑（旧实现只看 active 会判在跑，必红锚点）',
    T.isRunning(runningFalse, 'dda3d16b'), false)
  check('31-2：runningSourceOf → status（优先官方会话级字段）',
    T.runningSourceOf(runningFalse, 'dda3d16b'), 'status')
  check('31-3：running=false + 台账 open 无 end → 行「已停止 · 进程中断」立即命中（不等 45min）',
    T.agentRowStateOf(false, 'none', false, false, { status: 'running', endedAt: null, createdAt: E0 }, true),
    { icon: '⚠', note: '（已停止 · 进程中断）', iconClass: 'tp-icon-error' })
  check('31-4：running=true + timing.active 缺失 → 正在运行（以官方 status 为准）',
    [T.isRunning(runningTrue, 'r1'), T.agentRowStateOf(true, 'none', false, false, undefined, true)],
    [true, { icon: '▸', note: '（正在运行）', iconClass: 'tp-icon-running' }])
  check('31-5：无 running 字段 + active → 在跑（旧行为向后兼容）',
    [T.isRunning(noFlagActive, 'a1'), T.runningSourceOf(noFlagActive, 'a1')], [true, 'timing'])
  check('31-6：无 running + 无 timing → 不在跑 / 来源 unknown',
    [T.isRunning(noFlagNoTiming, 'u1'), T.runningSourceOf(noFlagNoTiming, 'u1')], [false, 'unknown'])
  check('31-7：running=false + 任务 in_progress + 台账 open → 「已停止 · 任务未收工」',
    T.agentRowStateOf(false, 'in_progress', false, false, { status: 'running', endedAt: null, createdAt: E0 }, true),
    { icon: '⚠', note: '（已停止 · 任务未收工）', iconClass: 'tp-icon-error' })

  // ── 真实 demo-run2 夹具：agent dda3d16b… start 无 end，summary.running=false ──
  const DEMO_ID = 'dda3d16b-ecc2-4bc4-bc8d-cce471f914b4'
  const demoLedger = { epoch: null, agents: [{ id: DEMO_ID, name: 'demo-run2', mode: 'continuable', createdAt: 1795935038899, endedAt: null, status: 'running' }] }
  const demoSummaries = { [DEMO_ID]: { running: false, projectionValues: { subagentTiming: { settledMs: 0, active: { since: 1795935038899, through: 1795935038899 } } } } }
  const demoTrees = renderFull({ todos: null, catalog: [{ id: DEMO_ID, createdAt: 1795935038899, mode: 'continuable', name: 'demo-run2' }],
    sessionId: 'l5-new9-demo', expanded: true, roundEpoch: { epochTime: 1795935000000, seq: 1 },
    ledger: demoLedger, useSessions: (selector) => selector({ byId: demoSummaries }), now: 1795935038899 + 30 * MIN })
  const demoRow = agentRowsOf(demoTrees)[0]
  const demoNote = (() => {
    const button = demoRow.children[0]
    const note = (button.children || []).find((child) => child && child.props && String(child.props.className || '').includes('tp-agent-note'))
    return note ? note.children[0] : ''
  })()
  check('31-8：真实 demo-run2 夹具 → 行 ⚠「已停止 · 进程中断」+ error class（不再是正在运行）',
    [demoNote, demoRow.children[0].children[0].props.className.includes('tp-icon-error'),
      collectText(demoRow).join('|').includes('正在运行')],
    ['（已停止 · 进程中断）', true, false])
  check('31-9：demo-run2 → 头部不再「1 运行中」，并出现「1 已停止」角标',
    [collectText(demoTrees.children[0]).join('|').includes('运行中'),
      collectText(demoTrees.children[0]).join('|').includes('已停止')], [false, true])
}

// ══════════════════════════════════════════════════════════════════════════════
// [32]【2026-11-29 NEW-10】头部徽标「N 已停止」角标（孤儿/错误态可见）
//
// 用户实测：demo-run2 行已显示「⚠ 已停止 · 进程中断」，但头部收起态只有「1 已暂停」，
// 已停止/异常的那一个在头部没有任何角标 —— 用户说「而且还不显示错误」。
// 修法：trigger 用 agentProgressOf.orphanIds 渲染 span.tp-stopped「N 已停止」
// （error token 红），与「N 运行中」「N 已暂停」可并存、都可无；aria-label 追加「，Z 已停止」。
// 注：SessionSummary 无错误字段（只有 running / formatStatus: current|migration-required），
// 摘要侧只能判「已停止」，无法判「错误类型」—— 报告 NEW-9 已记录。
// ══════════════════════════════════════════════════════════════════════════════
console.log('\n[32]【2026-11-29 NEW-10】头部「N 已停止」角标')
{
  const E0 = 1795665000000
  const MIN = 60000
  const agentRow = (id) => ({ id, createdAt: E0, mode: 'continuable', name: id })
  const ledgerView = (rows) => ({ epoch: null, agents: rows })
  const orphanRow = (id) => ({ id, name: id, mode: 'continuable', createdAt: E0, endedAt: null, status: 'running' })
  const pausedRow = (id) => ({ id, name: id, mode: 'continuable', createdAt: E0, endedAt: E0 + 5 * MIN, status: 'completed', stopReason: 'completed', interruptAt: E0 + 2 * MIN })
  const doneRow = (id) => ({ id, name: id, mode: 'continuable', createdAt: E0, endedAt: E0 + 5 * MIN, status: 'completed', stopReason: 'completed' })
  const triggerOf = (tree) => tree.children[0]
  const childOf = (tree, cls) => triggerOf(tree).children.find((child) => child && child.props
    && String(child.props.className || '').includes(cls)) ?? null
  const renderCollapsed = (options) => renderFull({ todos: null, expanded: false, now: E0 + 60 * MIN,
    roundEpoch: { epochTime: E0 - MIN, seq: 1 }, ...options })

  // ① orphan → 「1 已停止」
  const treeOrphan = renderCollapsed({ catalog: [agentRow('o1')], sessionId: 'l5-new10-orphan',
    ledger: ledgerView([orphanRow('o1')]), useSessions: (selector) => selector({ byId: { o1: { running: false } } }) })
  const stoppedBadge = childOf(treeOrphan, 'tp-stopped')
  check('32-1：orphan 存在 → trigger 含「1 已停止」角标 + error class',
    [stoppedBadge?.children?.[0], stoppedBadge?.props?.className, stoppedBadge?.props?.title],
    ['1 已停止', 'tp-stopped', '已停止（进程中断）的子代理数'])
  check('32-2：CSS 定义 .tp-stopped:not(.tp-row) 且用 danger/error token',
    [source.includes('.tp-stopped:not(.tp-row)'), source.includes('--dsw-alias-state-danger-primary,#e5484d')], [true, true])

  // ② 无 orphan → 无角标
  const treeDone = renderCollapsed({ catalog: [agentRow('d1')], sessionId: 'l5-new10-done', ledger: ledgerView([doneRow('d1')]) })
  check('32-3：无 orphan → 不含「已停止」角标（旧文案不变）',
    [childOf(treeDone, 'tp-stopped'), triggerOf(treeDone).props['aria-label']],
    [null, '子代理进度：1/1 完成'])

  // ③ 暂停 + orphan 并存
  const treePausedOrphan = renderCollapsed({ catalog: [agentRow('o1'), agentRow('p1')], sessionId: 'l5-new10-po',
    ledger: ledgerView([orphanRow('o1'), pausedRow('p1')]), useSessions: (selector) => selector({ byId: { o1: { running: false } } }) })
  check('32-4：暂停 + orphan 并存 → 两个角标都在（互不吞）',
    [childOf(treePausedOrphan, 'tp-paused')?.children?.[0], childOf(treePausedOrphan, 'tp-stopped')?.children?.[0]],
    ['1 已暂停', '1 已停止'])

  // ④ 运行 + orphan 并存
  const treeRunningOrphan = renderCollapsed({ catalog: [agentRow('o1'), agentRow('r1')], sessionId: 'l5-new10-ro',
    ledger: ledgerView([orphanRow('o1')]), useSessions: (selector) => selector({ byId: { o1: { running: false }, r1: { running: true } } }) })
  check('32-5：运行 + orphan 并存 → 两个角标都在',
    [childOf(treeRunningOrphan, 'tp-running')?.children?.[0], childOf(treeRunningOrphan, 'tp-stopped')?.children?.[0]],
    ['1 运行中', '1 已停止'])

  // ⑤ 全部完成 → 三个角标都无，收起态仍是 4 个子元素
  check('32-6：全部完成无异常 → 运行/暂停/已停止三个角标都无，子元素仍 4 个',
    [childOf(treeDone, 'tp-running'), childOf(treeDone, 'tp-paused'), childOf(treeDone, 'tp-stopped'), triggerOf(treeDone).children.length],
    [null, null, null, 4])

  // ⑥ aria-label 追加「，Z 已停止」
  check('32-7：aria-label 追加「，1 已停止」', triggerOf(treeOrphan).props['aria-label'], '子代理进度：0/1 完成，1 已停止')

  // ⑦ 多个 orphan → 计数正确（同源 orphanIds.size）
  const treeTwoOrphan = renderCollapsed({ catalog: [agentRow('o1'), agentRow('o2')], sessionId: 'l5-new10-two',
    ledger: ledgerView([orphanRow('o1'), orphanRow('o2')]), useSessions: (selector) => selector({ byId: { o1: { running: false }, o2: { running: false } } }) })
  check('32-8：2 个 orphan → 「2 已停止」且不计完成（0/2 · 0%）',
    [childOf(treeTwoOrphan, 'tp-stopped')?.children?.[0], triggerOf(treeTwoOrphan).children[2].children[0]],
    ['2 已停止', '0/2 · 0%'])
}

// ══════════════════════════════════════════════════════════════════════════════
// [33]【2026-11-29 NEW-11】运行态接入官方会话级 useSessionStatus（事件驱动）
//
// 官方 dsh-client-ui-session/src/client/index.ts：
//   useSessionStatus = SnapshotSelectorHook<SessionStatusSnapshot>（值是 Map<SessionId, SessionStatus>）
//   SessionStatus = { running?: boolean, pendingInteraction, completionUnread } —— **无 error 字段**
//   数据源：ctx.remote.$on('api-session/status', (sessionId, running) => observeRunning(...))（push 事件）
// 官方 SubagentHeaderLineage：activity = (statuses.get(id)?.running ?? summaries[id]?.running) === true
// 修法：ProgressPanel 从 props 取可选 useSessionStatus（旧宿主 useNoSessionStatus 占槽，try/catch 不崩）；
// isRunning 优先级 statuses.get(id).running → summary.running → timing.active。
// ══════════════════════════════════════════════════════════════════════════════
console.log('\n[33]【2026-11-29 NEW-11】运行判据：官方会话级 useSessionStatus 优先')
{
  const T = mod.__test
  const E0 = 1795665000000
  const MIN = 60000
  const statusMap = (id, running) => new Map([[id, { running, pendingInteraction: false, completionUnread: false }]])
  const summary = (running) => ({ running, projectionValues: { subagentTiming: { settledMs: 0, active: { since: E0, through: E0 } } } })
  const summariesTrue = { s1: summary(true) }
  const summariesFalse = { s1: summary(false) }

  // ① statuses=false 覆盖 summary.running=true（事件源最优先）
  check('33-1：statuses.running=false + summary.running=true → 以会话级事件源为准判不在跑',
    [T.isRunning(summariesTrue, 's1', statusMap('s1', false)), T.runningSourceOf(summariesTrue, 's1', statusMap('s1', false))],
    [false, 'session'])
  // ② statuses=true + summary=false → 在跑
  check('33-2：statuses.running=true + summary.running=false → 在跑（事件源覆盖 summary）',
    T.isRunning(summariesFalse, 's1', statusMap('s1', true)), true)
  // ③ statuses 缺失 → 回退 summary.running
  check('33-3：statuses 缺失 → 回退 summary.running（false / true 两态）',
    [T.isRunning(summariesFalse, 's1', undefined), T.isRunning(summariesTrue, 's1', new Map())],
    [false, true])
  // ④ 无 running 字段 → 回退 timing.active
  const noFlag = { n1: { projectionValues: { subagentTiming: { settledMs: 0, active: { since: E0, through: E0 } } } } }
  check('33-4：无 statuses / 无 summary.running → 回退 timing.active（旧行为）',
    [T.isRunning(noFlag, 'n1', undefined), T.runningSourceOf(noFlag, 'n1', undefined)], [true, 'timing'])

  // ⑤ 真实 demo-run2 形态：statuses.running=false + 台账 open 无 end → 已停止（即便 summary.running=true）
  const DEMO_ID = 'dda3d16b-ecc2-4bc4-bc8d-cce471f914b4'
  const demoLedger = { epoch: null, agents: [{ id: DEMO_ID, name: 'demo-run2', mode: 'continuable', createdAt: 1795935038899, endedAt: null, status: 'running' }] }
  const demoSummaries = { [DEMO_ID]: summary(true) } // 故意给 true：验证 statuses 优先
  const demoStatusOption = (selector) => selector(statusMap(DEMO_ID, false))
  const demoTrees = renderFull({ todos: null, catalog: [{ id: DEMO_ID, createdAt: 1795935038899, mode: 'continuable', name: 'demo-run2' }],
    sessionId: 'l5-new11-demo', expanded: true, roundEpoch: { epochTime: 1795935000000, seq: 1 },
    ledger: demoLedger, useSessions: (selector) => selector({ byId: demoSummaries }), useSessionStatus: demoStatusOption,
    now: 1795935038899 + 30 * MIN })
  const demoRow = agentRowsOf(demoTrees)[0]
  const demoNote = (() => {
    const button = demoRow.children[0]
    const note = (button.children || []).find((child) => child && child.props && String(child.props.className || '').includes('tp-agent-note'))
    return note ? note.children[0] : ''
  })()
  const demoTriggerText = collectText(demoTrees.children[0]).join('|')
  check('33-5：真实 demo-run2（statuses=false + 台账 open）→ 行 ⚠「已停止 · 进程中断」，头部有「1 已停止」无「运行中」',
    [demoNote, demoRow.children[0].children[0].props.className.includes('tp-icon-error'),
      demoTriggerText.includes('1 已停止'), demoTriggerText.includes('运行中')],
    ['（已停止 · 进程中断）', true, true, false])

  // ⑥ 旧宿主（props 无 useSessionStatus）→ 不崩，行为同 NEW-9（回退 summary.running）
  const oldTrees = renderFull({ todos: null, catalog: [{ id: 'o1', createdAt: E0, mode: 'continuable', name: 'o1' }],
    sessionId: 'l5-new11-oldhost', expanded: true, roundEpoch: { epochTime: E0 - MIN, seq: 1 },
    ledger: { epoch: null, agents: [{ id: 'o1', name: 'o1', mode: 'continuable', createdAt: E0, endedAt: null, status: 'running' }] },
    useSessions: (selector) => selector({ byId: { o1: summary(false) } }), now: E0 + 60 * MIN })
  const oldRow = agentRowsOf(oldTrees)[0]
  const oldNote = (() => {
    const button = oldRow.children[0]
    const note = (button.children || []).find((child) => child && child.props && String(child.props.className || '').includes('tp-agent-note'))
    return note ? note.children[0] : ''
  })()
  check('33-6：旧宿主无 useSessionStatus → 不崩且回退 NEW-9（summary.running=false + 台账 open → 已停止）',
    oldNote, '（已停止 · 进程中断）')
  // ⑦ Map / 普通对象两种形态都容错
  check('33-7：statuses 支持 Map 与普通对象（脏值不抛错）',
    [T.sessionStatusRunningOf(statusMap('x', false), 'x'), T.sessionStatusRunningOf({ x: { running: true } }, 'x'),
      T.sessionStatusRunningOf('garbage', 'x'), T.sessionStatusRunningOf(null, 'x')],
    [false, true, undefined, undefined])
  // ⑧ statuses=true + timing.active 缺失 → 正在运行（官方事件源为准）
  check('33-8：statuses.running=true + timing.active 缺失 → 正在运行',
    T.agentRowStateOf(true, 'none', false, false, { status: 'running', endedAt: null, createdAt: E0 }, true),
    { icon: '▸', note: '（正在运行）', iconClass: 'tp-icon-running' })
}

// ══════════════════════════════════════════════════════════════════════════════
// [34]【2026-11-29 NEW-13】分段层接入会话级 running：孤儿 open 不再阻断轮边界
//
// 用户实测：NEW-9/10/11/12 全生效（头部 2 已停止、行 ⚠ 已停止），但「最近派遣」又
// 显示 8 条跨多轮旧批（14:25→15:24）。根因：segmentsOf 的 factStateOf 对 open 事实
// 只用 settleFactFromLedger 的 45min stale 判定；demo-run2 14:50 死亡无 end（孤儿），
// 到 15:25 才 35min < 45min → 仍判 running → 分段永久 blocked → deploy-4/5/6 全并进
// 同一段 → 批空闲切点算不出来。
// 修法：segmentsOf options.statuses；open 事实在 statuses.get(id)?.running === false 时
// 立即按 settled 处理（settledAt = lastEndAt ?? startedAt）；statuses 缺失/true 回落旧逻辑。
// ══════════════════════════════════════════════════════════════════════════════
console.log('\n[34]【2026-11-29 NEW-13】分段层：孤儿 open + 会话级 running=false 即时收工')
{
  const T = mod.__test
  const MIN = 60000
  const E0 = 1795935000000 // 2026-11-29 14:50 +08（demo-run2 死亡时刻）
  const NOW = E0 + 35 * MIN // 15:25（用户观测；距死亡仅 35min < 45min STALE_RUNNING_MS）
  const idsOf = (list) => list.map((entry) => entry.id)
  const statusesFalse = new Map([['demo-run2', { running: false, pendingInteraction: false, completionUnread: false }]])
  const statusesTrue = new Map([['demo-run2', { running: true, pendingInteraction: false, completionUnread: false }]])
  const rows = [
    ['L4', -25, -10], ['L5', -24, -12], ['demo-running', -23, -15], ['demo-long', -22, -11],
    ['demo-run2', 0, null], // 14:50 死亡：台账只 start 无 end
    ['deploy-4', 15, 20], ['deploy-5', 25, 30], ['deploy-6', 34, 35],
  ]
  const view = { epoch: null, agents: rows.map(([id, s, e]) => ({
    id, name: id, mode: 'continuable', createdAt: E0 + s * MIN,
    endedAt: e === null ? null : E0 + e * MIN, status: e === null ? 'running' : 'completed',
  })) }
  const firstStart = new Map()
  for (const [id, s] of rows) if (!firstStart.has(id)) firstStart.set(id, E0 + s * MIN)
  const entries = [...firstStart.entries()].sort((a, b) => a[1] - b[1])
    .map(([id, createdAt]) => ({ id, name: id, mode: 'continuable', createdAt }))
  const facts = T.settleFactsOf(view)
  const batches = T.batchesOf(entries)
  const epochOpt = { epoch: { epochTime: E0 - 30 * MIN, seq: 3 } }
  const segsFalse = T.segmentsOf(facts, entries, T.BATCH_IDLE_GAP_MS, { now: NOW, statuses: statusesFalse })
  const segsTrue = T.segmentsOf(facts, entries, T.BATCH_IDLE_GAP_MS, { now: NOW, statuses: statusesTrue })
  const segsMissing = T.segmentsOf(facts, entries, T.BATCH_IDLE_GAP_MS, { now: NOW })

  // ① statuses.running=false → open 孤儿即时收工，后续新批能切
  check('34-1：statuses.running=false → demo-run2 孤儿立即收工，分段 5 批且末批只含 deploy-6',
    [segsFalse.length, segsFalse[segsFalse.length - 1].agentIds], [5, ['deploy-6']])
  const demoRun2Batch = segsFalse.find((seg) => seg.agentIds.includes('demo-run2'))
  check('34-2：demo-run2 分段 endAt = 死亡时刻 14:50（settledAt = startedAt；不等 45min）',
    demoRun2Batch !== null && demoRun2Batch !== undefined && demoRun2Batch.endAt, E0)
  // ② 真实时间线：最新视图只含 deploy-6 批，不再是 8 条
  const dispFalse = T.displayBatchesOf(batches, undefined, NOW, 'l5-new13', { ...epochOpt, ledgerFacts: facts, segments: segsFalse, statuses: statusesFalse })
  check('34-3：真实 demo-run2 时间线 + statuses=false → 最新视图只有 deploy-6（不再 8 条跨多轮）',
    idsOf(dispFalse), ['deploy-6'])
  check('34-4：旧批（L4/L5/demo-run2）不出现在最新视图',
    ['L4', 'L5', 'demo-run2'].filter((id) => idsOf(dispFalse).includes(id)), [])

  // ③ statuses.running=true + open → 仍 blocked（在跑保护不失效）
  check('34-5：statuses.running=true + open → 仍按 running 阻断（deploy-4/5/6 并进同一段）',
    [segsTrue.length, segsTrue[segsTrue.length - 1].agentIds],
    [2, ['demo-run2', 'deploy-4', 'deploy-5', 'deploy-6']])
  const dispTrue = T.displayBatchesOf(batches, undefined, NOW, 'l5-new13', { ...epochOpt, ledgerFacts: facts, segments: segsTrue, statuses: statusesTrue })
  check('34-6：statuses=true → 最新视图含 demo-run2 起的 4 行（在跑保护；旧批 L4 仍被纪元清掉）',
    idsOf(dispTrue), ['demo-run2', 'deploy-4', 'deploy-5', 'deploy-6'])

  // ④ statuses 缺失 → 回退旧 45min stale 行为（35min < 45min → 仍 blocked）
  check('34-7：statuses 缺失 → 回退旧行为（35min < 45min 仍判 running，末批含 4 个）',
    [segsMissing.length, segsMissing[segsMissing.length - 1].agentIds],
    [2, ['demo-run2', 'deploy-4', 'deploy-5', 'deploy-6']])
}
console.log('\n=== 结果: ' + pass + ' 通过, ' + fail + ' 失败 ===')
if (fail > 0) process.exitCode = 1
