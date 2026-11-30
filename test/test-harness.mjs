/**
 * test-harness.mjs —— 02-team-preflight 测试套件的共享断言器（W7-004 / W7-005）。
 *
 * 为什么需要：
 *   1. W7-004：旧套件用 `JSON.stringify(actual) === JSON.stringify(expected)` 做断言，
 *      数组里的 undefined 会被序列化成 null、对象里值为 undefined 的键会被丢弃、NaN 变 null，
 *      且依赖键插入顺序 —— 「未写入 / 显式 null / 缺键」三种语义不可区分，红线可被 null 冒充。
 *      这里统一用 node:util 的 isDeepStrictEqual（strict 深比较）：null ≠ undefined、
 *      NaN 相等、键序无关、Map/Set 按内容比较。
 *   2. W7-005：12 个套件各写一份 check()；本文件是**唯一权威实现**，新套件应 import 本文件
 *      （本文件不进 package.json files[]，不随插件发布）。
 *
 * 只依赖 node 内建。W7-005 起本文件同时是跨套件 helper 的唯一实现（磁盘类工厂仅在调用时碰盘）。
 * 用法：
 *   import { createChecker } from './test-harness.mjs'
 *   const checker = createChecker()
 *   checker.report('标签', actual, expected)   // 返回 boolean；内部打印 ✓/✗ 并计数
 *   checker.pass / checker.fail                 // 汇总数字
 */
import { isDeepStrictEqual, inspect } from 'node:util'
import fs from 'node:fs'
import path from 'node:path'

/**
 * 把任意值渲染成可读文本（失败明细用）。
 *
 * 旧实现直接 JSON.stringify 渲染：遇到循环引用 / BigInt / 函数会抛错，且 undefined
 * 在对象里会消失。这里用 inspect 并兜底 String()，保证「断言失败」本身绝不二次抛错。
 */
export function formatValue(value) {
  try {
    return inspect(value, { depth: 6, breakLength: 160, compact: true, sorted: true })
  } catch {
    try { return String(value) } catch { return '<unprintable>' }
  }
}

/** 严格深比较（W7-004 的唯一判定口径）。 */
export function deepEqualStrict(actual, expected) {
  return isDeepStrictEqual(actual, expected)
}

/**
 * 创建断言器。
 * @param {{ logger?: Pick<Console, 'log'> }} [options]
 */
export function createChecker(options = {}) {
  const logger = options.logger ?? console
  let pass = 0
  let fail = 0
  function report(label, actual, expected) {
    if (isDeepStrictEqual(actual, expected)) {
      pass += 1
      logger.log('  ✓ ' + label)
      return true
    }
    fail += 1
    logger.log('  ✗ ' + label + '\n      期望: ' + formatValue(expected) + '\n      实际: ' + formatValue(actual))
    return false
  }
  return {
    report,
    get pass() { return pass },
    get fail() { return fail },
    reset() { pass = 0; fail = 0 },
  }
}



// ═══════════════════════════════════════════════════════════════
// W7-005：跨文件重复 helper 的唯一权威实现
//
// 这些工厂原先在多个套件里各写一份（makeStorage×12 份 / makeGateCtx×8 份 /
// sessionDirOf×3 份 / parseLedger×2 份 / freshGate×2 份 + test.mjs 内 2 处固定 query 变体），语义漂移无法审查。
// 收口到本文件后：套件只 import，不再各自复制函数体；参数差异用 options 表达。
// 注意：本文件仍只依赖 node 内建；磁盘类工厂只在被调用时才碰文件系统。
// ═══════════════════════════════════════════════════════════════

/**
 * 最小 gate 宿主 ctx（on/emit 收发 + 可配 disposer / logger / 事件表暴露）。
 *
 * 历史 8 份实现之间的真实差异全部落成选项（默认值与 test-agent-error /
 * test-tier-ledger 的原实现逐字一致）：
 *   - onDisposer  'noop'（默认，返回空 disposer）| 'none'（返回 undefined，旧 mock 保真）
 *                 | 'remove'（返回真正摘除 handler 的 disposer）
 *   - trackOff    true = 'remove' + 每次摘除记 offCount[event]（R1 卸载计数断言用）
 *   - exposeEventMap true = ctx.byEvent（既有用例直接读事件表）
 *   - gateGetter  true = ctx.gate 取 tools/execute 首个监听器（gate 只注册一个）
 *   - spreadEmit  true（默认）= listener(...payload)；false = listener(payload[0])（单参旧 mock 保真）
 *   - logger      'debug'（默认，warn+debug 静音）| 'warn'（只 warn）| 'none'（无 logger 字段）
 * @param {{ onDisposer?: 'noop'|'none'|'remove', trackOff?: boolean, exposeEventMap?: boolean,
 *   gateGetter?: boolean, spreadEmit?: boolean, logger?: 'debug'|'warn'|'none' }} [options]
 */
export function makeGateCtx(options = {}) {
  const {
    onDisposer = 'noop', trackOff = false, exposeEventMap = false,
    gateGetter = false, spreadEmit = true, logger = 'debug',
  } = options
  const byEvent = new Map()
  const offCount = {}
  const ctx = {
    on(event, listener) {
      if (!byEvent.has(event)) byEvent.set(event, [])
      const list = byEvent.get(event)
      list.push(listener)
      if (trackOff || onDisposer === 'remove') {
        return () => {
          const index = list.indexOf(listener)
          if (index >= 0) list.splice(index, 1)
          if (trackOff) offCount[event] = (offCount[event] ?? 0) + 1
        }
      }
      return onDisposer === 'none' ? undefined : () => {}
    },
    emit(event, ...payload) {
      for (const listener of [...(byEvent.get(event) ?? [])]) {
        if (spreadEmit) listener(...payload)
        else listener(payload[0])
      }
    },
  }
  if (exposeEventMap) ctx.byEvent = byEvent
  if (trackOff) ctx.offCount = offCount
  if (logger === 'debug') ctx.logger = { warn() {}, debug() {} }
  else if (logger === 'warn') ctx.logger = { warn: () => {} }
  if (gateGetter) {
    Object.defineProperty(ctx, 'gate', { get() { return (byEvent.get('tools/execute') ?? [])[0] } })
  }
  return ctx
}

/**
 * 磁盘台账路径/解析 helper（sessionDirOf / ledgerPathOf / parseLedger 的唯一实现）。
 * @param {string} home 该套件的 DSH_TP_HOME（mkdtemp 出来的临时目录）
 */
export function createDiskHelpers(home) {
  const sessionDirOf = (key) => path.join(home, '.dsh', 'team-preflight', 'sessions', encodeURIComponent(key))
  const ledgerPathOf = (key) => path.join(sessionDirOf(key), 'ledger.jsonl')
  const parseLedger = (key) => {
    try {
      return fs.readFileSync(ledgerPathOf(key), 'utf8').split('\n').filter((l) => l.trim() !== '')
        .map((line) => { try { return JSON.parse(line) } catch { return null } })
    } catch { return [] }
  }
  return { sessionDirOf, ledgerPathOf, parseLedger }
}

/**
 * 每用例独立 ?query 的 gate 实例工厂（freshGate 的唯一实现）。
 * gate 是模块级状态，query 唯一才会拿到全新实例。
 * @param {string} prefix query 前缀（套件名，如 'resume' / 'agent-error'）
 */
export function createFreshGate(prefix) {
  let caseSeq = 0
  return async () => {
    caseSeq += 1
    return import('../lib/gate.mjs?' + prefix + '-' + caseSeq)
  }
}

/**
 * 最小 localStorage 替身（makeStorage 的唯一实现）。
 * options.writes=true 记录 setItem 键序；options.keys=true 额外提供 keys() 快照。
 * 未传时与旧 12 份实现行为逐字一致（保留 _map）。
 */
export function makeStorageShared(options = {}) {
  const map = new Map()
  const writes = options.writes === true ? [] : null
  const storage = {
    get length() { return map.size },
    key(i) { const ks = Array.from(map.keys()); return i >= 0 && i < ks.length ? ks[i] : null },
    getItem(k) { return map.has(k) ? map.get(k) : null },
    setItem(k, v) { if (writes !== null) writes.push(String(k)); map.set(String(k), String(v)) },
    removeItem(k) { map.delete(k) },
    _map: map,
  }
  if (writes !== null) storage.writes = writes
  if (options.keys === true) storage.keys = () => Array.from(map.keys())
  return storage
}
