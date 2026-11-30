/**
 * 中断阀门（interrupt）模块（W2-F-06）：中断标志投影 + 执行代对账 + 中断记账。
 * 从 gate.mjs 的「V-INT 打断阀门」整段迁出（B2-1，语义边界与双保险注释随迁）。
 *
 * 依赖方向：interrupt.mjs → run-registry.mjs（sessionKeyOf / nonEmptyStringOf）+
 * ledger.mjs（落盘入口）；currentGen 由 gate.mjs 注入。不 import gate.mjs（无环）。
 */
import { nonEmptyStringOf, sessionKeyOf } from './run-registry.mjs'

/**
 * 创建一个中断阀门实例（每个 gate.mjs 模块实例一个；?query 测试实例互不共享）。
 */
export function createInterrupts(deps = {}) {
  const clock = typeof deps.clock === 'function' ? deps.clock : () => Date.now()
  const currentGen = typeof deps.currentGen === 'function' ? deps.currentGen : () => 0
  const ledger = deps.ledger

  // ═══════════════════════════════════════════════════════════════════════════
  // V-INT 打断阀门（批次 2 / B2-1，2026-11-26）：中断标志投影 + 执行代对账 + 中断记账
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * 中断标志投影：Map<targetKey, { requested, at, reason, epochSeq, agent, targetKey }>。
   *
   * ── 为什么需要（根因实证 00:31）────────────────────────────────
   * send_message 的投递模型是 inbox → **下一个 step 边界**注入：子代理正在长 step 连击
   * （run_code / 长探针）时，停止消息延迟 1-2 分钟且无法中断正在执行的工具调用
   * （实测叫停 w-batch-verify 135 秒）。宿主传输层掐 SSE 流的做法（见
   * 记录体系研究 §一 / §七-2）——DSH 插件层没有这个
   * 原语，硬掐做不了。可抄的只有两条：①执行代对账（停止意图带期望执行代，不符则拒绝，
   * 防「停止意图过期、误杀新任务」的乐观并发控制）；②优雅停机只能靠派发约定。
   *
   * 本投影就是 ② 的载体：**标志**（不是消息）在工具层被读到 → 下一次工具分派的结果上
   * 直接带「lead 已请求停止」提示，子代理秒级可见，不等 step 边界。
   * 这是插件层能做的最近似「掐流」：截断**下一次**工具调用的语义面，而不是当前流。
   *
   * ── targetKey 的两种形态（为什么不能只用名字）──────────────────
   *   「s:<childSessionId>」 写入时已解析出目标会话（send_interrupt 经
   *                         ctx.subagents.resolveName，或 subagent/start 的 name→id 表）
   *   「n:<agentName>」      解析不到会话时的名字兜底（读取侧靠 subagent/start 建立的
   *                         sessionId→name 反查表匹配）
   * 读取侧（子代理自己的工具分派）手里只有自己的 agent/session，**拿不到自己的名字**，
   * 所以纯名字键在读取侧无法命中——两张反查表（名字↔会话）是让两种键都能对上的唯一办法。
   *
   * ── 执行代（epochSeq）为什么取「轮次代数」而不是 confirmationEpochs.seq ──
   * 设计文档写「epochSeq 即执行代：写入时取当前确认纪元 seq」。落地时取的是 gate 既有的
   * **轮次代数** currentGen(sessionKey)（turn/start 自增，turnGenBySession），原因有二：
   *   ① 子代理会话几乎不会有确认纪元 —— confirmationEpochs 只由主会话的
   *      suggest_concurrency（markConcurrencyConfirmed / recordDecisionEpoch）写入，
   *      拿它给子代理做对账等于恒 undefined，永远无法对账（对账形同虚设）；
   *   ② 设计要防的语义是「子代理在标志写入后**换轮**（新确认 / 新任务）→ 旧标志自动失效」，
   *      而「换轮」在 gate 里的唯一既有真相源就是 turn/start 自增的轮次代数。
   * 写入侧与读取侧取同一个函数，即使宿主不给子代理会话 emit turn/start（两侧恒 0）也
   * 保持自洽——那时执行代退化为 TTL 单保险（fail-open，方向与全模块一致）。
   *
   * ── 双保险 ──
   *   ① 执行代不符 → 视为陈旧标志，**忽略并删除**（绝不误伤新一轮）；
   *   ② TTL 10 分钟：读取时判过期即失效（防止子代理已换轮但两侧代数都停在 0 的极端情形）。
   *
   * ── 生命周期（与 confirmationEpochs 同款纪律）──
   *   · FIFO 上限 512（防跨会话 / 跨子代理无限增长），最近写入排到末尾；
   *   · 子代理收尾（subagent/end）即自动清该目标全部键；
   *   · resetConcurrencyConfirmation / dispose 整体清空。
   * @type {Map<string, { requested: boolean, at: number, reason: string, epochSeq: number|null, agent: string, targetKey: string }>}
   */
  let interruptFlags = new Map()

  /** 名字 → 子代理会话（subagent/start 的 {name, id} 建立；FIFO 上限同款）。 */
  const childSessionByName = new Map()
  /** 子代理会话 → 名字（读取侧反查用）。 */
  const childNameBySession = new Map()

  /** 中断标志 TTL（10 分钟，设计文档 V-INT-4）。 */
  const DEFAULT_INTERRUPT_FLAG_TTL_MS = 10 * 60 * 1000

  /** 中断标志表容量上限（与 MAX_CONFIRMATION_EPOCHS 同款纪律）。 */
  const MAX_INTERRUPT_FLAGS = 512

  /** 名字↔会话反查表容量上限。 */
  const MAX_INTERRUPT_TARGETS = 512

  /** 未给 reason 时的默认理由（send_interrupt 的 reason 可选）。 */
  const DEFAULT_INTERRUPT_REASON = 'lead 请求停止当前工作'

  /** 由 installConcurrencyGate 覆盖：中断标志 TTL（测试可注入小值）。 */
  let interruptFlagTtlMs = DEFAULT_INTERRUPT_FLAG_TTL_MS

  /**
   * 有界 FIFO 写入（最近写入排末尾，超限淘汰最旧）——与 recordConfirmationEpoch 同款。
   * @param {Map<string, any>} map
   * @param {string} key
   * @param {any} value
   * @param {number} cap
   */
  function rememberBounded(map, key, value, cap) {
    map.delete(key)
    map.set(key, value)
    if (map.size > cap) {
      const oldest = map.keys().next()
      if (!oldest.done) map.delete(oldest.value)
    }
  }

  /**
   * 登记一个子代理目标（名字 ↔ 会话），供中断标志的写入 / 读取两侧互相解析。
   * 挂在既有 subagent/start 监听器内（**不新增 ctx.on**），与台账落盘同一条纪律：
   * 这是记录设施不是闸，enabled:false 只关闸不关账。
   * @param {object} info 宿主 runInfo { id, name, parentSessionId, runId }
   */
  function rememberInterruptTarget(info) {
    const name = nonEmptyStringOf(info?.name)
    const sessionKey = nonEmptyStringOf(info?.id)
    if (name === null || sessionKey === null) return
    const at = clock()
    rememberBounded(childSessionByName, name, { sessionKey, at }, MAX_INTERRUPT_TARGETS)
    rememberBounded(childNameBySession, sessionKey, { name, at }, MAX_INTERRUPT_TARGETS)
  }

  /**
   * 写一条中断记账到 ledger.jsonl（「中断 + 记账 + 可续」三件套的记账件）。
   *
   * 落盘位置 = **发起方会话**的台账目录（sessions/<encodeURIComponent(sessionKey)>/ledger.jsonl）：
   * 中断是主代理派发台账上的一件事实（「我叫停了这个子代理」），与 start/end 行同源同目录，
   * 面板 / 审计读同一份历史。kind='interrupt' 与既有 start/end 行并存，读侧
   * applyLedgerEvent 对未知 kind 天然跳过（不改重建语义，重建只认 start/end 配对）。
   * 失败静默（与全模块磁盘纪律一致：磁盘层不可用绝不影响中断本体）。
   * @param {string} sessionKey 发起方会话
   * @param {{agent: string, reason: string, at: number, epochSeq: number|null, targetKey: string}} row
   * @returns {boolean}
   */
  function appendInterruptLedgerLine(sessionKey, row) {
    return ledger.appendLedgerLine(sessionKey, {
      kind: 'interrupt',
      agent: row.agent,
      reason: row.reason,
      at: row.at,
      epochSeq: row.epochSeq,
      targetKey: row.targetKey,
    })
  }

  /**
   * 把 target 归一化成候选标志键（顺序 = 命中优先级）。
   *
   * 接受三类入参：
   *   · string —— 已是「s:」/「n:」键、agent 名字、或 childSessionId
   *   · agent / session 对象 —— 取 session.id（sessionKeyOf），并用反查表补另一个键
   *   · { name?, sessionId? } —— 显式双字段
   * @param {unknown} target
   * @returns {string[]}
   */
  function interruptKeysOf(target) {
    const keys = []
    const add = (key) => {
      if (typeof key === 'string' && key !== '' && !keys.includes(key)) keys.push(key)
    }
    const addName = (name) => {
      if (name === null) return
      add('n:' + name)
      const byName = childSessionByName.get(name)
      if (byName !== undefined) add('s:' + byName.sessionKey)
    }
    const addSession = (sessionKey) => {
      if (sessionKey === undefined || sessionKey === null || sessionKey === '') return
      add('s:' + sessionKey)
      const bySession = childNameBySession.get(sessionKey)
      if (bySession !== undefined) add('n:' + bySession.name)
    }
    if (typeof target === 'string') {
      const raw = target.trim()
      if (raw === '') return keys
      if (raw.startsWith('s:') || raw.startsWith('n:')) { add(raw); return keys }
      addName(raw)          // 按名字（同时补出它的会话键）
      add('s:' + raw)       // 直接传 childSessionId
      return keys
    }
    if (target === null || typeof target !== 'object') return keys
    try { addSession(sessionKeyOf(target)) } catch { /* hostile getter → 只按名字 */ }
    addName(nonEmptyStringOf(target.name))
    addSession(nonEmptyStringOf(target.sessionId))
    return keys
  }

  /**
   * 读 target 的**执行代**（轮次代数）。取不到会话时返回 null（执行代对账退化为 TTL）。
   * @param {unknown} target
   * @returns {number|null}
   */
  function executionGenOfTarget(target) {
    let key
    try { key = sessionKeyOf(target) } catch { return null }
    if (key === undefined) {
      const sessionId = nonEmptyStringOf(target?.sessionId)
      if (sessionId === null) return null
      return currentGen(sessionId)
    }
    return currentGen(key)
  }

  /**
   * 设置中断标志（主代理侧 send_interrupt 调用；同时落一条中断记账）。
   *
   * @param {string} agentName 目标子代理名（list_agents 的名字）
   * @param {{reason?: string, targetSessionId?: string, sessionKey?: string}} [options]
   *   reason：停止理由（缺省用默认文案）
   *   targetSessionId：已解析出的子代理会话（resolveName 结果）；缺省用 subagent/start 的反查表
   *   sessionKey：**发起方**会话（记账落盘目录；缺省则不落盘，内存层照常工作）
   * @returns {boolean} 是否写入成功（名字非法 → false）
   */
  function setInterruptFlag(agentName, options = {}) {
    const name = nonEmptyStringOf(typeof agentName === 'string' ? agentName.trim() : agentName)
    if (name === null) return false
    const at = clock()
    const resolvedSession = nonEmptyStringOf(options?.targetSessionId)
      ?? childSessionByName.get(name)?.sessionKey
      ?? null
    const reason = nonEmptyStringOf(options?.reason) ?? DEFAULT_INTERRUPT_REASON
    // 执行代在**写入时**取当前值：之后子代理若换轮（新 turn/start），代数前移 → 读取时
    // 判为陈旧标志并删除，绝不误伤新一轮（设计文档「执行代对账」）。
    const epochSeq = resolvedSession === null ? null : currentGen(resolvedSession)
    const targetKey = resolvedSession === null ? 'n:' + name : 's:' + resolvedSession
    const record = { requested: true, at, reason, epochSeq, agent: name, targetKey }
    // **双键写入**：解析出会话时同时写会话键与名字键。
    // 只写会话键的话，「按名字查」（主代理回执 / 测试 / 诊断）会查不到；只写名字键的话，
    // 子代理自己的工具分派（手里只有 session.id，拿不到名字）查不到。两条路径都必须能命中，
    // 所以两个键指向**同一份记录**（同一个对象引用，不是两份状态 —— 两份必然漂移）。
    rememberBounded(interruptFlags, targetKey, record, MAX_INTERRUPT_FLAGS)
    if (resolvedSession !== null) {
      rememberBounded(interruptFlags, 'n:' + name, record, MAX_INTERRUPT_FLAGS)
    }
    // 记账：中断事件落发起方会话台账（可审计、可续跑——恢复走既有唤醒续跑机制）。
    const ledgerKey = nonEmptyStringOf(options?.sessionKey)
    if (ledgerKey !== null) {
      appendInterruptLedgerLine(ledgerKey, { agent: name, reason, at, epochSeq, targetKey })
    }
    return true
  }

  /**
   * 读中断标志（TTL 在读取时判定：过期即删除并返回 undefined）。
   *
   * 只做「标志本身是否还在」的判定，**不做执行代对账**——需要「这次分派该不该提示」的
   * 调用点请用 checkInterrupt（它把执行代不符也一并判成「无提示」）。
   * @param {unknown} target 名字 / sessionId / agent / session 对象
   * @returns {{ requested: boolean, at: number, reason: string, epochSeq: number|null, agent: string, targetKey: string } | undefined}
   */
  function getInterruptFlag(target) {
    const now = clock()
    for (const key of interruptKeysOf(target)) {
      const flag = interruptFlags.get(key)
      if (flag === undefined) continue
      if (now - flag.at >= interruptFlagTtlMs) {
        interruptFlags.delete(key)
        continue
      }
      return flag
    }
    return undefined
  }

  /**
   * 清中断标志（子代理收尾 / 主代理撤销 / 测试用）。
   * @param {unknown} target
   * @returns {boolean} 是否真的清掉了至少一条
   */
  function clearInterruptFlag(target) {
    let cleared = false
    for (const key of interruptKeysOf(target)) {
      if (interruptFlags.delete(key)) cleared = true
    }
    // 双键写入的对偶：名字键与会话键可能指向同一份记录，只按候选键删会漏掉另一半
    // （例如按名字删掉了 n:key，s:key 还留着 → 子代理仍会读到已撤销的停止请求）。
    // 这里按「名字或目标键命中」整体扫一遍；表上限 512，O(n) 可接受。
    const names = new Set()
    const sessions = new Set()
    for (const key of interruptKeysOf(target)) {
      if (key.startsWith('n:')) names.add(key.slice(2))
      else if (key.startsWith('s:')) sessions.add(key.slice(2))
    }
    for (const [key, flag] of interruptFlags) {
      if (names.has(flag.agent)) { interruptFlags.delete(key); cleared = true; continue }
      if (flag.targetKey.startsWith('s:') && sessions.has(flag.targetKey.slice(2))) {
        interruptFlags.delete(key)
        cleared = true
      }
    }
    return cleared
  }

  /**
   * 工具分派查点用的完整判定：TTL 过期 + 执行代对账。
   *
   * 三种结论：
   *   { kind: 'none' }        没有标志 / 已过期（过期条目已删）
   *   { kind: 'stale', ... }  有标志但**执行代不符** → 陈旧，删除并**不提示**
   *                          （子代理在标志写入后换了轮：新确认 / 新任务，误杀会打断新一轮）
   *   { kind: 'hit', ... }    命中：调用方应把「立即收尾」提示注入该次工具结果
   *
   * @param {unknown} target 通常是子代理自己的 agent（tools/execute 的 exec.agent）
   * @returns {{ kind: 'none' }
   *   | { kind: 'stale', agent: string, epochSeq: number|null, currentGen: number|null, at: number }
   *   | { kind: 'hit', agent: string, reason: string, at: number, epochSeq: number|null, currentGen: number|null, key: string }}
   */
  function checkInterrupt(target) {
    const now = clock()
    const keys = interruptKeysOf(target)
    if (keys.length === 0) return { kind: 'none' }
    let hitKey
    let hitFlag
    for (const key of keys) {
      const flag = interruptFlags.get(key)
      if (flag === undefined) continue
      if (now - flag.at >= interruptFlagTtlMs) {
        interruptFlags.delete(key)
        continue
      }
      if (hitFlag === undefined) { hitKey = key; hitFlag = flag }
    }
    if (hitFlag === undefined) return { kind: 'none' }
    const current = executionGenOfTarget(target)
    // 执行代对账：只有两侧都拿得到代且不相等才算陈旧。拿不到代（null）时退化为 TTL 单保险
    // —— 方向 fail-open（宁可提示一次，不可让叫停永远失效）。
    if (hitFlag.epochSeq !== null && current !== null && hitFlag.epochSeq !== current) {
      // 双键写入的对偶：同一份记录挂在会话键与名字键上，陈旧时必须**两个键一起删**
      // （只删命中的那个，另一个会让已失效的停止请求在别的读取路径上复活）。
      for (const [key, flag] of interruptFlags) {
        if (flag === hitFlag) interruptFlags.delete(key)
      }
      return {
        kind: 'stale', agent: hitFlag.agent, epochSeq: hitFlag.epochSeq,
        currentGen: current, at: hitFlag.at,
      }
    }
    return {
      kind: 'hit', agent: hitFlag.agent, reason: hitFlag.reason, at: hitFlag.at,
      epochSeq: hitFlag.epochSeq, currentGen: current, key: hitKey,
    }
  }

  /**
   * 读中断标志表的诊断快照（测试 / 面板诊断用）。
   * @returns {{ size: number, keys: string[], ttlMs: number, targets: number }}
   */
  function interruptFlagState() {
    return {
      size: interruptFlags.size,
      keys: [...interruptFlags.keys()],
      ttlMs: interruptFlagTtlMs,
      targets: childSessionByName.size,
    }
  }
  /** 整体 reset / dispose：清空标志表与两张反查表。 */
  function resetAll() {
    interruptFlags = new Map()
    childSessionByName.clear()
    childNameBySession.clear()
  }

  /** 覆盖中断标志 TTL（installConcurrencyGate 的 interruptFlagTtlMs 选项）。 */
  function setTtl(ms) { interruptFlagTtlMs = ms }

  /** 恢复缺省 TTL（dispose）。 */
  function resetTtl() { interruptFlagTtlMs = DEFAULT_INTERRUPT_FLAG_TTL_MS }

  return {
    setInterruptFlag,
    getInterruptFlag,
    clearInterruptFlag,
    checkInterrupt,
    interruptFlagState,
    rememberInterruptTarget,
    resetAll,
    setTtl,
    resetTtl,
  }
}
