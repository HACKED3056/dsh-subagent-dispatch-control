/**
 * 数据生命周期（lifecycle）模块（W2-F-06）：会话目录清理器与触发钩子（D1–D6）。
 * 从 gate.mjs 的「数据生命周期」整段迁出（任务-97；语义与安全纪律逐字保留）。
 *
 * 依赖方向：lifecycle.mjs 只依赖 node:fs / node:path；落盘根（rootOf）与 TOCTOU 前缀
 * 校验（withinRoot）、缺省清理日志名由 gate.mjs 注入 —— 不 import gate.mjs（无环）。
 */
import { appendFileSync, lstatSync, mkdirSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve, sep } from 'node:path'

/** D1/D3/D4 生命周期缺省（毫秒）。 */
const LIFECYCLE_DEFAULTS = {
  activeMs: 7 * 24 * 60 * 60 * 1000,   // 7d：此内「活跃」，绝不删
  staleMs: 30 * 24 * 60 * 60 * 1000,   // 30d：有数据的目录超过即删
  emptyMs: 7 * 24 * 60 * 60 * 1000,    // 7d：空壳目录超过即删
  intervalMs: 24 * 60 * 60 * 1000,     // 每 24h 扫一次
  startupDelayMs: 1000,                // 启动后 1s 后台扫（不阻塞加载）
  maxDepth: 8,
}

/** 有限非负数判定（配置规整）。 */
function lifecycleNum(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback
}

/**
 * 会话目录根：<root>/.dsh/team-preflight/sessions。root 必须是绝对路径，否则返回 null
 * （与 ledgerRootOf 的 A-09 同款纪律：相对/空白根一律不认，绝不按 cwd 建怪目录）。
 */
function lifecycleSessionsRoot(root) {
  if (typeof root !== 'string') return null
  const trimmed = root.trim()
  if (trimmed === '' || !isAbsolute(trimmed)) return null
  return join(trimmed, '.dsh', 'team-preflight', 'sessions')
}

/**
 * 会话目录段名安全校验（路径段 + 会话键格式双校验，D5）。
 *   ① 非空、非 '.' / '..'；
 *   ② 无路径分隔符 / NUL（readdir 名本就无分隔符，此处是防御性直调断言）；
 *   ③ decodeURIComponent 可逆：encodeURIComponent(decode(name)) === name（规范编码键）。
 *      —— 挡住手工塞进来的怪名 / 大小写不规范的 %XX / 会逃出 sessions/ 的形态。
 */
export function isLifecycleSegmentSafe(name) {
  if (typeof name !== 'string' || name === '') return false
  if (name === '.' || name === '..') return false
  if (name.includes('/') || name.includes('\\') || name.includes('\0')) return false
  let decoded
  try { decoded = decodeURIComponent(name) } catch { return false }
  if (decoded === '' || decoded === '.' || decoded === '..') return false
  if (decoded.includes('/') || decoded.includes('\\') || decoded.includes('\0')) return false
  try { if (encodeURIComponent(decoded) !== name) return false } catch { return false }
  return true
}

/**
 * 扫描单个会话目录的指标（不跟随符号链接；深度有上限，防病态目录树）。
 * lastMtime = max(目录自身 mtime, 递归内所有 entry 的 mtime)：无文件时用目录 mtime 兜底，
 * 即「目录内最后动静」——比只数文件更稳（文件被删后目录 mtime 也会更新）。
 */
function scanSessionDirMetrics(dir) {
  // W2-F-17：只返回调用方真正消费的 totalBytes / fileCount / lastMtime
  // （旧实现还累加并返回 entryCount / ledgerBytes，全文件 0 读者）。
  let totalBytes = 0
  let fileCount = 0
  let lastMtime = 0
  try { lastMtime = statSync(dir).mtimeMs } catch { /* 目录不可 stat → 保持 0 */ }
  const stack = [{ p: dir, depth: 0 }]
  while (stack.length > 0) {
    const { p, depth } = stack.pop()
    let entries
    try { entries = readdirSync(p, { withFileTypes: true }) } catch { continue }
    for (const ent of entries) {
      const child = join(p, ent.name)
      let st
      try { st = lstatSync(child) } catch { continue }
      if (st.mtimeMs > lastMtime) lastMtime = st.mtimeMs
      if (ent.isDirectory() && !ent.isSymbolicLink()) {
        if (depth + 1 <= LIFECYCLE_DEFAULTS.maxDepth) stack.push({ p: child, depth: depth + 1 })
      } else if (ent.isFile()) {
        fileCount += 1
        totalBytes += st.size
      }
      // 符号链接：只算 mtime，不跟随、不计 size（避免逃逸到 sessions/ 之外）
    }
  }
  return { totalBytes, fileCount, lastMtime }
}

/** 收集「当前会话」键集合（显式保护用；真实运行由「最近 mtime<7 天」天然覆盖）。 */
function lifecycleCurrentKeys(opts) {
  const set = new Set()
  if (opts && typeof opts.currentSessionKey === 'string' && opts.currentSessionKey !== '') {
    set.add(opts.currentSessionKey)
  }
  if (opts && Array.isArray(opts.currentSessionKeys)) {
    for (const key of opts.currentSessionKeys) if (typeof key === 'string' && key !== '') set.add(key)
  }
  return set
}

/**
 * 纯规划：返回应删清单（不删任何东西）。
 *
 * @param {string} root  宿主 home 根（如 DSH_TP_HOME），必须是绝对路径
 * @param {number} [now] 判定基准时刻（毫秒）
 * @param {object} [opts] { activeMs, staleMs, emptyMs, currentSessionKey, currentSessionKeys }
 * @returns {Array<{dir, name, sessionKey, kind:'empty'|'data', ageMs, lastActivity, totalBytes, fileCount}>}
 *   仅含满足删除条件的目录（已排除当前会话与最近 7 天活跃目录），按 name 排序，确定性输出。
 */
export function purgeStaleSessions(root, now = Date.now(), opts = {}) {
  const sessionsRoot = lifecycleSessionsRoot(root)
  if (sessionsRoot === null) return []
  const activeMs = lifecycleNum(opts.activeMs, LIFECYCLE_DEFAULTS.activeMs)
  const staleMs = lifecycleNum(opts.staleMs, LIFECYCLE_DEFAULTS.staleMs)
  const emptyMs = lifecycleNum(opts.emptyMs, LIFECYCLE_DEFAULTS.emptyMs)
  const currentKeys = lifecycleCurrentKeys(opts)
  let entries
  try { entries = readdirSync(sessionsRoot, { withFileTypes: true }) } catch { return [] }
  const plan = []
  for (const ent of entries) {
    const name = ent.name
    if (!ent.isDirectory() || ent.isSymbolicLink()) continue // 只处理真实目录
    if (!isLifecycleSegmentSafe(name)) continue              // 路径段 + 键格式校验
    let sessionKey = name
    try { sessionKey = decodeURIComponent(name) } catch { /* 已由 safe 校验兜底 */ }
    if (currentKeys.has(sessionKey) || currentKeys.has(name)) continue // 当前会话绝不删
    const dir = join(sessionsRoot, name)
    let m
    try { m = scanSessionDirMetrics(dir) } catch { continue }
    const lastActivity = m.lastMtime
    const ageMs = now - lastActivity
    const isEmptyShell = m.totalBytes === 0
    let decision
    if (ageMs < activeMs) decision = 'active'                       // <7 天活跃，绝不删
    else if (isEmptyShell) decision = ageMs > emptyMs ? 'purge' : 'retain-empty' // 空壳 7 天后删
    else decision = ageMs > staleMs ? 'purge' : 'retain'            // 有数据 30 天后删
    if (decision === 'purge') {
      plan.push({
        dir, name, sessionKey,
        kind: isEmptyShell ? 'empty' : 'data',
        ageMs, lastActivity, totalBytes: m.totalBytes, fileCount: m.fileCount,
      })
    }
  }
  plan.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  return plan
}

/** 追加一行清理日志（目录懒建）；失败返回 false，绝不抛错。 */
function appendLifecycleLog(logPath, payload) {
  try {
    mkdirSync(dirname(logPath), { recursive: true })
    appendFileSync(logPath, JSON.stringify(payload) + '\n', 'utf8')
    return true
  } catch { return false }
}


/**
 * 执行层：扫 + 判活跃 + 删 + 写清理日志。
 *
 * @param {string} [rootArg] home 根；省略时用 ledgerRootOf()（DSH_TP_HOME 优先）
 * @param {number} [now]
 * @param {object} [opts] 见 purgeStaleSessions；另支持 logPath（绝对路径，缺省落
 *   <root>/.dsh/team-preflight/cleanup-log.jsonl）
 * @returns {{ok:boolean, reason?:string, scanned:number, planned:string[], deleted:string[],
 *   failed:Array<{dir,error}>, logPath?:string, sessionsRoot?:string}}
 */
export function sweepLifecycle(rootArg, now = Date.now(), opts = {}, deps = {}) {
  const root = rootArg === undefined ? deps.rootOf() : rootArg
  const sessionsRoot = lifecycleSessionsRoot(root)
  if (sessionsRoot === null) {
    return { ok: false, reason: 'no-root', scanned: 0, planned: [], deleted: [], failed: [] }
  }
  let scanned = 0
  try { scanned = readdirSync(sessionsRoot).length } catch { scanned = 0 }
  const plan = purgeStaleSessions(root, now, opts)
  const logPath = (typeof opts.logPath === 'string' && opts.logPath.trim() !== '')
    ? opts.logPath
    : join(root, '.dsh', 'team-preflight', deps.defaultLogFileName)
  const at = new Date(now).toISOString()
  const planned = plan.map((p) => p.dir)

  // ── D5：**删前**写清理日志（{删了哪些目录, 条数, 时间}）──
  if (planned.length > 0) {
    appendLifecycleLog(logPath, {
      at, ts: now, event: 'purge-plan', count: planned.length,
      dirs: planned, kinds: plan.map((p) => p.kind),
    })
  }

  const deleted = []
  const failed = []
  let sessionsReal = null
  try { sessionsReal = realpathSync(sessionsRoot) } catch { sessionsReal = null }
  for (const item of plan) {
    // 删前再次前缀校验（防 TOCTOU / 符号链接逃逸）
    if (!deps.withinRoot(item.dir, sessionsRoot, sessionsReal)) {
      failed.push({ dir: item.dir, error: 'prefix-check' })
      continue
    }
    try {
      rmSync(item.dir, { recursive: true, force: true })
      deleted.push(item.dir)
    } catch (error) {
      failed.push({ dir: item.dir, error: String(error?.message ?? error) })
    }
  }
  if (deleted.length > 0 || failed.length > 0) {
    appendLifecycleLog(logPath, {
      at, ts: now, event: 'purge-result', deleted: deleted.length, failed: failed.length, dirs: deleted,
    })
  }
  return { ok: true, scanned, planned, deleted, failed, logPath, sessionsRoot }
}

/**
 * D4 触发钩子：宿主启动后（startupDelayMs，后台 setTimeout）扫一遍 + 每 intervalMs 一次。
 * 只登记 unref 的定时器（不阻塞进程退出 / 不阻塞加载），返回 dispose。
 * 无落盘根（测试 argv / 未重定向 / 空白或相对 DSH_TP_HOME）→ 返回 no-op，不建定时器。
 *
 * @param {object} ctx  宿主上下文（仅用可选 logger.warn，全部 try/catch）
 * @param {object} [config] { enabled, root, now, intervalMs, startupDelayMs, activeMs, staleMs,
 *   emptyMs, currentSessionKey, logPath }
 * @returns {() => void} dispose：清两个定时器
 */
export function installLifecycleSweep(ctx, config = {}, deps = {}) {
  const cfg = config || {}
  if (cfg.enabled === false) return () => {}
  const root = cfg.root !== undefined ? cfg.root : deps.rootOf()
  if (lifecycleSessionsRoot(root) === null) return () => {} // 无落盘根 → no-op
  const nowFn = typeof cfg.now === 'function' ? cfg.now : () => Date.now()
  const intervalMs = Math.max(1, lifecycleNum(cfg.intervalMs, LIFECYCLE_DEFAULTS.intervalMs))
  const startupDelayMs = lifecycleNum(cfg.startupDelayMs, LIFECYCLE_DEFAULTS.startupDelayMs)
  const sweepOpts = {
    activeMs: cfg.activeMs,
    staleMs: cfg.staleMs,
    emptyMs: cfg.emptyMs,
    currentSessionKey: cfg.currentSessionKey,
    currentSessionKeys: cfg.currentSessionKeys,
    logPath: cfg.logPath,
  }
  let warned = false
  const warnOnce = (message) => {
    if (warned) return
    warned = true
    try { ctx?.logger?.warn?.('[team-preflight] ' + message) } catch { /* 无 logger */ }
  }
  const runOnce = () => {
    try {
      const result = sweepLifecycle(root, nowFn(), sweepOpts, deps)
      if (result && Array.isArray(result.failed) && result.failed.length > 0) {
        warnOnce('lifecycle sweep partial failure: ' + result.failed.length)
      }
    } catch (error) {
      warnOnce('lifecycle sweep failed: ' + String(error?.message ?? error))
    }
  }
  let startupTimer = null
  let intervalTimer = null
  try {
    startupTimer = setTimeout(runOnce, startupDelayMs)
    if (startupTimer && typeof startupTimer.unref === 'function') startupTimer.unref()
    intervalTimer = setInterval(runOnce, intervalMs)
    if (intervalTimer && typeof intervalTimer.unref === 'function') intervalTimer.unref()
  } catch { /* 无定时器环境：忽略（清理器静默降级） */ }
  return () => {
    try { if (startupTimer) clearTimeout(startupTimer) } catch { /* 已清 */ }
    try { if (intervalTimer) clearInterval(intervalTimer) } catch { /* 已清 */ }
    startupTimer = null
    intervalTimer = null
  }
}
