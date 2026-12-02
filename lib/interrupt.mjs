/**
 * 中断阀门（interrupt）模块（W2-F-06）：中断标志投影 + 执行代对账 + 中断记账。
 * 从 gate.mjs 的「V-INT 打断阀门」整段迁出（B2-1，语义边界与双保险注释随迁）。
 *
 * 依赖方向：interrupt.mjs → run-registry.mjs（sessionKeyOf / nonEmptyStringOf）+
 * ledger.mjs（落盘入口）；currentGen 由 gate.mjs 注入。不 import gate.mjs（无环）。
 */
import { nonEmptyStringOf, parentKeyOf, sessionKeyOf } from './run-registry.mjs'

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
   * ── targetKey 只有一种形态：s:<childSessionId>（为什么不再有名字键）──────
   *   历史实现解析不出会话时会写「n:<agentName>」全局名字兜底键，读取侧再靠
   *   subagent/start 建立的全局 sessionId→name 反查表把它对上。两个父会话各派同名
   *   子代理时，这个全局名字键会让 A 的叫停命中 B 的同名子代理（Issue#5 市场反馈）。
   *   现在：名字→会话只在**发起方父会话自己的子代理子表**内解析（rememberInterruptTarget
   *   按宿主 runInfo.parentSessionId 分表），解析不出就**不写标志**、工具回执如实报未写入；
   *   写入只落精确的「s:<childSessionId>」键——读取侧（子代理自己的工具分派）手里就有
   *   自己的 session.id，不需要任何名字反查。跨父会话误停因此不再可能（Issue#5）。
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
   * @type {Map<string, { requested: boolean, at: number, reason: string, epochSeq: number|null, agent: string, targetKey: string, parentSessionKey: string|null }>}
   */
  let interruptFlags = new Map()

  /**
   * 父会话 → 该父会话派发的子代理子表（Issue#5：反查表加父会话维度）。
   *
   *   Map<parentSessionKey, {
   *     byName:    Map<agentName, { sessionKey, at }>,
   *     bySession: Map<sessionKey, { name, at }>,
   *   }>
   *
   * 为什么必须分表：名字只在一个父会话内唯一。历史实现用全局「名字→会话」表，
   * 两个父会话各派同名子代理就会互相串号（A 叫停 demo-run 把 B 的 demo-run 一起停掉）。
   * 每个子表 FIFO 上限 512；父表自身也按 512 有界（父会话数量不会无界增长）。
   * 缺 parentSessionId 的事件**不登记**——宁可不解析（工具回执如实报未解析），
   * 也绝不退回全局名字表。
   */
  const interruptTargetsByParent = new Map()

  /** 中断标志 TTL（10 分钟，设计文档 V-INT-4）。 */
  const DEFAULT_INTERRUPT_FLAG_TTL_MS = 10 * 60 * 1000

  /** 中断标志表容量上限（与 MAX_CONFIRMATION_EPOCHS 同款纪律）。 */
  const MAX_INTERRUPT_FLAGS = 512

  /** 每个父会话的反查子表容量上限（名字 / 会话各 512）。 */
  const MAX_INTERRUPT_TARGETS = 512

  /** 父会话子表数量上限（与标志表同款有界纪律）。 */
  const MAX_INTERRUPT_PARENTS = 512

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
   * 登记一个子代理目标（名字 ↔ 会话），挂在**所属父会话**的子表下（Issue#5）。
   *
   * 挂在既有 subagent/start 监听器内（**不新增 ctx.on**），与台账落盘同一条纪律：
   * 这是记录设施不是闸，enabled:false 只关闸不关账。
   *
   * parentSessionKey 取宿主 runInfo.parentSessionId（与 gate.mjs 台账 parentKeyOf 同源，
   * D-01 自检结论：它是创建者的 agent id）。**原样存、原样取**，不在登记侧做任何转换
   * 猜测；读取侧用 send_interrupt 的发起方会话（exec.agent 的 session.id）对齐。
   * @param {object} info 宿主 runInfo { id, name, parentSessionId, runId }
   */
  function rememberInterruptTarget(info) {
    const name = nonEmptyStringOf(info?.name)
    const sessionKey = nonEmptyStringOf(info?.id)
    const parentSessionKey = parentKeyOf(info)
    if (name === null || sessionKey === null || parentSessionKey === undefined) return
    const at = clock()
    let table = interruptTargetsByParent.get(parentSessionKey)
    if (table === undefined) {
      table = { byName: new Map(), bySession: new Map() }
      rememberBounded(interruptTargetsByParent, parentSessionKey, table, MAX_INTERRUPT_PARENTS)
    }
    rememberBounded(table.byName, name, { sessionKey, at }, MAX_INTERRUPT_TARGETS)
    rememberBounded(table.bySession, sessionKey, { name, at }, MAX_INTERRUPT_TARGETS)
  }

  /**
   * 取某父会话的子代理子表（未登记 / 无父会话键 → undefined）。
   * @param {unknown} parentSessionKey
   */
  function parentTargetsOf(parentSessionKey) {
    const key = nonEmptyStringOf(parentSessionKey)
    if (key === null) return undefined
    return interruptTargetsByParent.get(key)
  }

  /**
   * 名字 → 子代理会话：**只**在 parentSessionKey 自己的子表内解析。
   * 缺 parentSessionKey / 该子表没有这个名字 → null（不查其它父会话、不查全局——Issue#5）。
   * @param {unknown} name
   * @param {unknown} parentSessionKey
   * @returns {string|null}
   */
  function sessionByNameInParent(name, parentSessionKey) {
    const key = nonEmptyStringOf(name)
    if (key === null) return null
    const table = parentTargetsOf(parentSessionKey)
    if (table === undefined) return null
    return table.byName.get(key)?.sessionKey ?? null
  }

  /**
   * 子代理会话 → 名字：同样只在指定父会话子表内查（诊断 / 清理用）。
   * @param {unknown} sessionKey
   * @param {unknown} parentSessionKey
   * @returns {string|null}
   */
  function nameBySessionInParent(sessionKey, parentSessionKey) {
    const key = nonEmptyStringOf(sessionKey)
    if (key === null) return null
    const table = parentTargetsOf(parentSessionKey)
    if (table === undefined) return null
    return table.bySession.get(key)?.name ?? null
  }

  /**
   * 子代理会话的归属父会话（诊断用：显式 targetSessionId 写入时回填 record.parentSessionKey）。
   * 子表各 512、父表 512 都有界，O(父会话数) 扫描可接受；找不到 → null。
   * @param {unknown} sessionKey
   * @returns {string|null}
   */
  function parentOfChildSession(sessionKey) {
    const key = nonEmptyStringOf(sessionKey)
    if (key === null) return null
    for (const [parentSessionKey, table] of interruptTargetsByParent) {
      if (table.bySession.has(key)) return parentSessionKey
    }
    return null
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
   * 只产出「s:<childSessionId>」一种键：写入侧只写这一种（Issue#5），读取侧也只有它
   * 可能命中。接受三类入参：
   *   · string —— 已是「s:」/「n:」键、agent 名字、或 childSessionId
   *   · agent / session 对象 —— 取 session.id（sessionKeyOf），并用反查表补另一个键
   *   · { name?, sessionId? } —— 显式双字段
   *
   * 名字→会话的解析**只在 callerSession 自己的子表内**进行；callerSession 缺失时
   * 名字解析直接退化（不查全局）——这是 Issue#5 的隔离边界。s: 键路径不受影响。
   * @param {unknown} target
   * @param {unknown} [callerSession] 发起方父会话（按名字解析时限定子表；读取侧通常省略）
   * @returns {string[]}
   */
  function interruptKeysOf(target, callerSession) {
    const keys = []
    const addSessionKey = (sessionKey) => {
      const key = nonEmptyStringOf(sessionKey)
      if (key === null) return
      const flagKey = 's:' + key
      if (!keys.includes(flagKey)) keys.push(flagKey)
    }
    const addName = (name) => {
      // 名字 → 会话：仅限 callerSession 自己的子表（不跨父会话、不查全局名字表）
      addSessionKey(sessionByNameInParent(name, callerSession))
    }
    if (typeof target === 'string') {
      const raw = target.trim()
      if (raw === '') return keys
      if (raw.startsWith('s:')) { addSessionKey(raw.slice(2)); return keys }
      if (raw.startsWith('n:')) { addName(raw.slice(2)); return keys }
      addName(raw)            // 名字：只有解析出会话才产生键
      addSessionKey(raw)      // 直接传 childSessionId
      return keys
    }
    if (target === null || typeof target !== 'object') return keys
    try { addSessionKey(sessionKeyOf(target)) } catch { /* hostile getter → 只按名字 */ }
    addName(nonEmptyStringOf(target.name))
    addSessionKey(nonEmptyStringOf(target.sessionId))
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
   * Issue#5 语义（市场开发者原话）：「叫停标志只作用于当前父会话确认拥有的子代理，
   * 找不到目标时就结束，不要按全局名字继续写标志。」
   *   · 目标会话二选一：显式 options.targetSessionId（宿主 resolveName 结果），
   *     或 options.sessionKey（发起方父会话）子表内按名字解析；
   *   · 两者都拿不到 → **不写任何标志**并返回 false（调用方回执如实报「已不写入标志」）；
   *   · 写入只落精确的「s:<childSessionId>」键，不再写全局「n:<name>」键；
   *   · record 带 parentSessionKey（诊断用：这条叫停属于哪个父会话）。
   *
   * @param {string} agentName 目标子代理名（list_agents 的名字）
   * @param {{reason?: string, targetSessionId?: string, sessionKey?: string}} [options]
   *   reason：停止理由（缺省用默认文案）
   *   targetSessionId：已解析出的子代理会话（resolveName 结果）
   *   sessionKey：**发起方父会话**（名字解析范围 + 记账落盘目录；缺省则名字不解析、不落盘）
   * @returns {boolean} 是否写入成功（名字非法 / 目标会话解析不出 → false）
   */
  function setInterruptFlag(agentName, options = {}) {
    const name = nonEmptyStringOf(typeof agentName === 'string' ? agentName.trim() : agentName)
    if (name === null) return false
    const callerSession = nonEmptyStringOf(options?.sessionKey) ?? null
    const explicitSession = nonEmptyStringOf(options?.targetSessionId) ?? null
    // 名字 → 会话：只在发起方父会话的子表内解析（Issue#5：不跨父会话、不查全局名字表）。
    const resolvedSession = explicitSession ?? sessionByNameInParent(name, callerSession)
    // 找不到目标就结束：绝不退回「按名字写全局标志」——那正是跨会话误停的根因。
    if (resolvedSession === null) return false
    const at = clock()
    const reason = nonEmptyStringOf(options?.reason) ?? DEFAULT_INTERRUPT_REASON
    // 执行代在**写入时**取当前值：之后子代理若换轮（新 turn/start），代数前移 → 读取时
    // 判为陈旧标志并删除，绝不误伤新一轮（设计文档「执行代对账」）。
    const epochSeq = currentGen(resolvedSession)
    const targetKey = 's:' + resolvedSession
    // parentSessionKey 只做诊断：显式给出父会话时直接用它，否则查该子代理登记在哪个父会话下。
    const parentSessionKey = callerSession ?? parentOfChildSession(resolvedSession)
    const record = { requested: true, at, reason, epochSeq, agent: name, targetKey, parentSessionKey }
    // 只写精确会话键。为什么不再双写名字键：全局「n:<name>」键会让另一个父会话的同名
    // 子代理在读取侧命中（Issue#5 误停根因）；而读取侧（子代理自己的工具分派）手里就有
    // 自己的 session.id，不需要任何名字反查。
    rememberBounded(interruptFlags, targetKey, record, MAX_INTERRUPT_FLAGS)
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
   * @param {unknown} [callerSession] 发起方父会话（按名字查时限定子表；缺省不解析名字）
   * @returns {{ requested: boolean, at: number, reason: string, epochSeq: number|null, agent: string, targetKey: string, parentSessionKey: string|null } | undefined}
   */
  function getInterruptFlag(target, callerSession) {
    const now = clock()
    for (const key of interruptKeysOf(target, callerSession)) {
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
   *
   * Issue#5：不再按 agent 名字全表扫描删除——那会把其它父会话的同名子代理标志一起
   * 清掉（跨会话干扰，与误停是同一个根因的两面）。名字只在 callerSession 子表内解析
   * 成精确的会话键后再删；callerSession 缺失时名字路径不解析（只认 s: 键 / 会话对象）。
   * @param {unknown} target 名字 / sessionId / agent / session 对象
   * @param {unknown} [callerSession] 发起方父会话（按名字清理时限定子表）
   * @returns {boolean} 是否真的清掉了至少一条
   */
  function clearInterruptFlag(target, callerSession) {
    let cleared = false
    for (const key of interruptKeysOf(target, callerSession)) {
      if (interruptFlags.delete(key)) cleared = true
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
   * @param {unknown} [callerSession] 发起方父会话（按名字查时限定子表；读取侧通常省略）
   * @returns {{ kind: 'none' }
   *   | { kind: 'stale', agent: string, epochSeq: number|null, currentGen: number|null, at: number }
   *   | { kind: 'hit', agent: string, reason: string, at: number, epochSeq: number|null, currentGen: number|null, key: string }}
   */
  function checkInterrupt(target, callerSession) {
    const now = clock()
    const keys = interruptKeysOf(target, callerSession)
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
      // Issue#5 后一条记录只挂一个精确会话键，命中的键就是要删的键；仍按记录身份扫一遍，
      // 防止将来出现同一记录多键挂载时只删一半（已失效的停止请求在别的路径复活）。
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
   * targets = 各父会话子表里登记的子代理总数（父会话维度已分表，见 interruptTargetsByParent）。
   * @returns {{ size: number, keys: string[], ttlMs: number, targets: number, parents: number }}
   */
  function interruptFlagState() {
    let targets = 0
    for (const table of interruptTargetsByParent.values()) targets += table.byName.size
    return {
      size: interruptFlags.size,
      keys: [...interruptFlags.keys()],
      ttlMs: interruptFlagTtlMs,
      targets,
      parents: interruptTargetsByParent.size,
    }
  }
  /** 整体 reset / dispose：清空标志表与父会话子表。 */
  function resetAll() {
    interruptFlags = new Map()
    interruptTargetsByParent.clear()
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
