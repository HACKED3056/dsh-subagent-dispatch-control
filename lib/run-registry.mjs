/**
 * 三闸公共 run 注册表（W2-F-07）：gate / todo-gate / dispatch-gate 共用同一套
 * 「本轮在跑 run + 在途派发占位 + 轮次」计数与记录实现。
 *
 * 三个闸在 round-9 / round-13 演进中各自复制了一份同构实现（runKey 三级前缀、
 * beginCall/endCall 占位、owner 归因、TTL 回收、turn/start 出清）。三份代码只要有一份漂移，
 * 就会出现「gate 放行第 1 路、另一闸拦第 2 路」的同轮矛盾。现在这些表与全部读写操作只在这里
 * 实现一次；各闸通过 createRunRegistry(options) 创建**自己的实例**（模块状态隔离与 ?query
 * 测试语义不变）。
 *
 * 参数化差异（三闸历史语义逐项保留）：
 *   · turnMode 'gen'（gate：代数 +1，run 记 gen，只出清 gen < 新代）
 *     / 'turn'（todo/dispatch：可优先采用 event.data.turn，整桶清空上一轮）
 *   · turnCap / turnTouch：gate 512 FIFO（delete+set）；todo 1024（仅新键触底）；dispatch 不限
 *   · bucketCap：todo 每会话 Map 1024 FIFO（W2-F-12），gate/dispatch 不限
 *   · entryOf：gate {startedAt, gen, owner}；todo {turn, startedAt, owner}；dispatch {turn, startedAt}
 *   · TTL：gate 直接比较；todo/dispatch 在 staleRunMs > 0 时把非有限 startedAt 视为过期
 *
 * 依赖方向：gate/todo-gate/dispatch-gate → 本模块（单向，无环）。本模块只依赖 node:async_hooks。
 */
import { AsyncLocalStorage } from 'node:async_hooks'

/** 委派工具名前缀。 */
export const DELEGATION_PREFIX = 'subagent'

/** 单个 run 的存活上限（毫秒）。超过即视为 end 丢失的孤儿并回收（A-02 兜底）。 */
export const DEFAULT_STALE_RUN_MS = 30 * 60 * 1000

/** 本轮在跑数超过此值即判为"end 大面积丢失"的异常残留，降级放行并告警（逃生阀）。 */
export const DEFAULT_SANITY_CAP = 32

/** 判断工具名是否为委派工具（三闸同一口径：subagent 精确 + subagent_* 前缀）。 */
export function isDelegationName(name) {
  if (typeof name !== 'string') return false
  if (name === DELEGATION_PREFIX) return true
  return name.startsWith(DELEGATION_PREFIX + '_')
}

/** 取 agent 的 session 标识（严格读 agent.session.*，不回退 agent.id —— R1-06 防串号）。 */
export function sessionKeyOf(agent) {
  const session = agent?.session
  const id = session?.id ?? session?.sessionId
  return typeof id === 'string' && id !== '' ? id : undefined
}

/** 取 session / agent 的会话标识（session/event 首参是 session，exec.agent 是 agent）。 */
export function sessionOrAgentKey(sessionOrAgent) {
  const session = sessionOrAgent?.session ?? sessionOrAgent
  const id = session?.id ?? session?.sessionId
  return typeof id === 'string' && id !== '' ? id : undefined
}

/** 取 \`session/event\` 第一个参数的 session 标识（该参数本身是 session 对象）。 */
export function sessionEventKeyOf(subject) {
  return sessionOrAgentKey(subject)
}

/** 取生命周期事件的 parentSessionId（非空字符串才有效）。 */
export function parentKeyOf(info) {
  const key = info?.parentSessionId
  return typeof key === 'string' && key !== '' ? key : undefined
}

/** 取生命周期事件的 runId。 */
export function runIdOf(info) {
  const runId = info?.runId
  return typeof runId === 'string' && runId !== '' ? runId : undefined
}

/** 非空字符串判定。 */
export function nonEmptyStringOf(value) {
  return typeof value === 'string' && value !== '' ? value : null
}

/** 有限数字判定。 */
export function finiteNumberOf(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/**
 * 按 runKey 从 run 表里精确删除一次 end 对应的记录（与旧 endRun 完全一致）。
 * 有 runId → 精确删 r:<runId>；无 runId → 先 i:<id>，仍找不到则结束最早开始的那一路。
 */
export function deleteRunFromBucket(bucket, info) {
  if (bucket === undefined) return
  const runId = runIdOf(info)
  if (runId !== undefined) {
    bucket.delete('r:' + runId)
    return
  }
  const id = info?.id
  const matched = typeof id === 'string' && id !== '' && bucket.delete('i:' + id)
  if (matched) return
  let oldestKey
  let oldestAt = Number.POSITIVE_INFINITY
  for (const [candidateKey, entry] of bucket) {
    const startedAt = entry?.startedAt
    if (Number.isFinite(startedAt) && startedAt < oldestAt) {
      oldestAt = startedAt
      oldestKey = candidateKey
    }
  }
  if (oldestKey !== undefined) bucket.delete(oldestKey)
}

/**
 * 创建一套 run 注册表（每个闸一个实例；?query 测试实例互不共享）。
 */
export function createRunRegistry(options = {}) {
  const clock = typeof options.clock === 'function' ? options.clock : () => Date.now()
  const staleRunMsOf = typeof options.staleRunMs === 'function'
    ? options.staleRunMs
    : () => DEFAULT_STALE_RUN_MS
  const turnMode = options.turnMode === 'gen' ? 'gen' : 'turn'
  const turnCap = Number.isFinite(options.turnCap) && options.turnCap > 0 ? options.turnCap : 0
  const turnTouch = options.turnTouch === true
  const bucketCap = Number.isFinite(options.bucketCap) && options.bucketCap > 0 ? options.bucketCap : 0
  const entryTurnField = options.entryTurnField === 'gen' ? 'gen' : 'turn'
  const entryOf = typeof options.entryOf === 'function'
    ? options.entryOf
    : ({ startedAt, turn }) => ({ turn, startedAt })
  const ttlRequiresPositive = options.ttlRequiresPositive === true
  const invalidStartedAtExpired = options.invalidStartedAtExpired === true

  let runsByParent = new Map()
  let callsByParent = new Map()
  let turnBySession = new Map()
  let callSeq = 0
  let anonymousSeq = 0
  const callContext = new AsyncLocalStorage()

  const rememberBucket = (map, key, value) => {
    if (bucketCap > 0 && map.size >= bucketCap && !map.has(key)) {
      const oldest = map.keys().next()
      if (!oldest.done) map.delete(oldest.value)
    }
    map.set(key, value)
  }

  const writeTurn = (key, value) => {
    if (turnTouch) {
      turnBySession.delete(key)
      turnBySession.set(key, value)
      while (turnCap > 0 && turnBySession.size > turnCap) {
        const oldest = turnBySession.keys().next()
        if (oldest.done) break
        turnBySession.delete(oldest.value)
      }
      return
    }
    if (turnCap > 0 && turnBySession.size >= turnCap && !turnBySession.has(key)) {
      const oldest = turnBySession.keys().next()
      if (!oldest.done) turnBySession.delete(oldest.value)
    }
    turnBySession.set(key, value)
  }

  function currentTurn(key) {
    return turnBySession.get(key) ?? 0
  }

  function resolveRunKey(info) {
    const runId = runIdOf(info)
    if (runId !== undefined) return 'r:' + runId
    const id = info?.id
    if (typeof id === 'string' && id !== '') return 'i:' + id
    anonymousSeq += 1
    return 'a:' + anonymousSeq
  }

  function sweepExpired(key) {
    const runs = runsByParent.get(key)
    if (runs === undefined) return 0
    const limit = staleRunMsOf()
    if (ttlRequiresPositive && !(limit > 0)) return 0
    const now = clock()
    let expired = 0
    for (const [runKey, run] of runs) {
      const startedAt = run?.startedAt
      const isExpired = invalidStartedAtExpired
        ? (!Number.isFinite(startedAt) || now - startedAt >= limit)
        : (now - startedAt >= limit)
      if (isExpired) {
        runs.delete(runKey)
        expired += 1
      }
    }
    if (runs.size === 0) runsByParent.delete(key)
    return expired
  }

  function pruneExpiredRuns(key) {
    if (runsByParent.get(key) === undefined) return undefined
    sweepExpired(key)
    return runsByParent.get(key)
  }

  function countActive(key) {
    if (key === undefined) return 0
    const runs = runsByParent.get(key)
    if (runs === undefined) return 0
    const turn = currentTurn(key)
    let count = 0
    for (const run of runs.values()) {
      if (run?.[entryTurnField] === turn) count += 1
    }
    return count
  }

  function sweepExpiredCalls(key) {
    const calls = callsByParent.get(key)
    if (calls === undefined) return 0
    const limit = staleRunMsOf()
    const now = clock()
    let expired = 0
    for (const [token, call] of calls) {
      const enteredAt = call?.enteredAt
      const isExpired = invalidStartedAtExpired
        ? (!Number.isFinite(enteredAt) || now - enteredAt >= limit)
        : (now - enteredAt >= limit)
      if (isExpired) {
        calls.delete(token)
        expired += 1
      }
    }
    if (calls.size === 0) callsByParent.delete(key)
    return expired
  }

  function pruneExpiredCalls(key) {
    const calls = callsByParent.get(key)
    if (calls === undefined) return 0
    const limit = staleRunMsOf()
    if (ttlRequiresPositive && !(limit > 0)) return calls.size
    const now = clock()
    for (const [token, call] of calls) {
      const enteredAt = call?.enteredAt
      const isExpired = invalidStartedAtExpired
        ? (!Number.isFinite(enteredAt) || now - enteredAt >= limit)
        : (now - enteredAt >= limit)
      if (isExpired) calls.delete(token)
    }
    if (calls.size === 0) {
      callsByParent.delete(key)
      return 0
    }
    return calls.size
  }

  function countDispatching(key) {
    if (key === undefined) return 0
    const calls = callsByParent.get(key)
    return calls === undefined ? 0 : calls.size
  }

  function beginCall(key) {
    pruneExpiredCalls(key)
    let calls = callsByParent.get(key)
    if (calls === undefined) {
      calls = new Map()
      rememberBucket(callsByParent, key, calls)
    }
    callSeq += 1
    const token = 'call-' + callSeq
    const enteredAt = clock()
    calls.set(token, { enteredAt })
    return { token, key, enteredAt }
  }

  function endCall(key, token) {
    const calls = callsByParent.get(key)
    if (calls === undefined) return
    calls.delete(token)
    if (calls.size === 0) callsByParent.delete(key)
  }

  function ownerTokenOf(key) {
    const store = callContext.getStore()
    if (store === undefined || store === null || store.key !== key) return null
    const calls = callsByParent.get(key)
    if (calls === undefined || !calls.has(store.token)) return null
    return store.token
  }

  function runInContext(call, fn) {
    return callContext.run(call, fn)
  }

  function recordStart(key, info) {
    const expired = sweepExpired(key)
    let runs = runsByParent.get(key)
    if (runs === undefined) {
      runs = new Map()
      rememberBucket(runsByParent, key, runs)
    }
    const runKey = resolveRunKey(info)
    const owner = ownerTokenOf(key)
    runs.set(runKey, entryOf({ startedAt: clock(), turn: currentTurn(key), owner }))
    return { runKey, expired, owner }
  }

  function recordEnd(key, info) {
    sweepExpired(key)
    const runs = runsByParent.get(key)
    if (runs === undefined) return
    deleteRunFromBucket(runs, info)
    if (runs.size === 0) runsByParent.delete(key)
  }

  function beginNewTurn(key, event) {
    const prev = currentTurn(key)
    let next
    if (turnMode === 'gen') {
      next = prev + 1
    } else {
      const raw = event?.data?.turn
      next = typeof raw === 'number' && Number.isFinite(raw) && raw > prev ? raw : prev + 1
    }
    writeTurn(key, next)
    callsByParent.delete(key)
    if (turnMode === 'gen') {
      const runs = runsByParent.get(key)
      if (runs === undefined) return 0
      let discarded = 0
      for (const [runKey, run] of runs) {
        if (run?.gen < next) {
          runs.delete(runKey)
          discarded += 1
        }
      }
      if (runs.size === 0) runsByParent.delete(key)
      return discarded
    }
    runsByParent.delete(key)
    return 0
  }

  function rollbackCallSpawns(key, token) {
    const runs = runsByParent.get(key)
    if (runs === undefined) return 0
    let rolledBack = 0
    for (const [runKey, run] of runs) {
      if (run?.owner === token) {
        runs.delete(runKey)
        rolledBack += 1
      }
    }
    if (runs.size === 0) runsByParent.delete(key)
    return rolledBack
  }

  function runningCount(key) {
    if (key === undefined) return 0
    const bucket = pruneExpiredRuns(key)
    const turn = currentTurn(key)
    let count = 0
    if (bucket !== undefined) {
      for (const entry of bucket.values()) {
        if (entry?.[entryTurnField] === turn) count += 1
      }
    }
    return count + pruneExpiredCalls(key)
  }

  function resetAll(resetAnonymous = false) {
    runsByParent = new Map()
    callsByParent = new Map()
    turnBySession = new Map()
    if (resetAnonymous) anonymousSeq = 0
  }

  function resetKey(key) {
    runsByParent.delete(key)
    callsByParent.delete(key)
  }

  return {
    currentTurn,
    bucketOf: (key) => runsByParent.get(key),
    dropBucketIfEmpty: (key) => {
      const runs = runsByParent.get(key)
      if (runs !== undefined && runs.size === 0) runsByParent.delete(key)
    },
    countActive,
    countDispatching,
    runningCount,
    ownerTokenOf,
    beginCall,
    endCall,
    runInContext,
    recordStart,
    recordEnd,
    beginNewTurn,
    sweepExpired,
    sweepExpiredCalls,
    pruneExpiredRuns,
    pruneExpiredCalls,
    rollbackCallSpawns,
    resetAll,
    resetKey,
  }
}
