/**
 * 闸状态（gate-state）模块（W2-F-06）：确认/不可用/纪元状态表与确认判定逻辑。
 * 从 gate.mjs 整段迁出（confirmedSessions / confirmationEpochs / epochSnapshots /
 * concurrencyUnavailableSessions / epochDiskVoided* / 全部确认查询与撤销入口）。
 *
 * 依赖方向：gate-state.mjs → run-registry.mjs（sessionKeyOf）+ ledger.mjs（epoch 落盘）+
 * gate.mjs 注入的 clock / currentGen；不 import gate.mjs（无环）。状态是工厂局部变量：
 * 每个 gate.mjs?query 实例创建自己的状态（测试隔离语义不变）。
 */
import { sessionKeyOf } from './run-registry.mjs'

/**
 * 未注入 ledger 时的默认台账实现（O-G1-01）。
 *
 * 生产路径恒注入真实台账（lib/gate.mjs 的 createGateState({ ..., ledger })），此默认值
 * 只服务直接构造工厂的测试 / 探针：语义等同真实台账在「磁盘层不可用」时的降级行为 ——
 * 读盘恒 null（无可续写历史）、写盘恒 false、无告警上下文。确认 / 纪元 / 快照均只存内存，
 * 不依赖台账，故内存层行为与注入真实台账时一致。
 */
const NOOP_LEDGER = Object.freeze({
  getEpochDiskState: () => null,
  appendEpochLine: () => false,
  appendEpochResetTombstone: () => false,
  diskWarnOf: () => undefined,
})

/**
 * 创建一份闸状态实例。
 *
 * @param {object} [deps] 依赖注入（均可选）
 * @param {() => number} [deps.clock] 时钟（默认 Date.now）
 * @param {(key: string) => number} [deps.currentGen] 轮次代数读取（默认恒 0）
 * @param {object} [deps.ledger] 磁盘台账（epochs.jsonl 落盘）。缺省时用 NOOP_LEDGER：
 *   确认 / 决策 / 撤销 / 单会话 reset 照常更新内存状态，只是不落盘（等同磁盘层不可用）。
 *   生产路径恒注入真实实例（gate.mjs）；测试 / 探针直接构造工厂时可省略。
 */
export function createGateState(deps = {}) {
  const clock = typeof deps.clock === 'function' ? deps.clock : () => Date.now()
  const currentGen = typeof deps.currentGen === 'function' ? deps.currentGen : () => 0
  const ledger = deps.ledger ?? NOOP_LEDGER

  /** 纪元「续写基线」作废标记（W7-001）：本进程已显式 reset 的会话键。 */
  const epochDiskVoidedKeys = new Set()

  /** 整体 reset 的进程级续写作废标记（W7-001：无法枚举未知会话键）。 */
  let epochDiskContinuationVoided = false

  /**
   * 已确认过并发方案的 session：Map<sessionKey, { turn: number, at: number, concurrency: number }>。
   *
   * v7（t3 问题4）：由 Set 改为 Map，记录「授权时所在轮次代数」与时间戳。
   *   - turn：markConcurrencyConfirmed 时该 session 的 currentGen(key)；
   *     isConcurrencyConfirmed / confirmedConcurrencyLimit 仅在 record.turn === currentGen(key) 时认。
   *   - at：授权时刻（诊断用；当前以轮次失效为准，不额外设 TTL）。
   *   - concurrency（v8，t3 问题4 授权粒度）：用户确认的路数上限 N（本轮最多放行 N 路）；
   *     Infinity = 未传 N 的 legacy 确认（不限路数）。放行判据「在跑+在途 < concurrency」。
   * 语义：一次确认只对本轮有效、且只放行到确认的路数 N，turn/start 换轮即失效（可撤销）；
   *   同轮内的改选同样撤销（v10 revokeConcurrencyConfirmation，见语义边界第 11 条）。
   * @type {Map<string, { turn: number, at: number, concurrency: number }>}
   */
  const confirmedSessions = new Map()

  /**
   * 「用户确认并发」的轮次纪元（M11 用户设计转向 2026-11-25 09:40）。
   *
   * ── 为什么需要（取代 settledMs / lastEvent 的时间猜测）──────────────
   * 面板轮次边界的本质是「用户何时开启了新一轮并发」。用户原话：「为什么不是
   * 按照用户发出的时间节点作为一个全新的开始起点呢？……当用户重新说明唤醒新的
   * agent 并发的时候，再清除原来的」。
   *
   * 因此轮次边界 = **用户的派发决策事件**。M13（用户实测 2026-11-25 12:1x：
   * 「串行点选不清空」）修正了早先的窄口径 —— 早先只有「同意并发」（markConcurrencyConfirmed，
   * tools.mjs 仅在 confirmed && concurrencyApproved 时调用）才推进纪元，于是串行 / 不派发 /
   * 改选等**同样开新轮**的真实决策不写纪元，旧轮 agent 一整天挂着。现在把职责拆开：
   *   · 闸放行（isConcurrencyConfirmed / confirmedSessions）：仍只由「同意并发」解锁；
   *   · 轮次纪元（confirmationEpochs）：任何 answered === true 的真实决策都推进
   *     （recordDecisionEpoch / markConcurrencyConfirmed 共同写入同一张表）。
   * 确认（决策）时刻之后创建的 agent 属新轮；之前的全部清出显示。
   *
   * ── M13 职责分离（记录防回退）──────────────────────────────────
   *   ① 闸解锁：tools.mjs 现条件不变（confirmed === true && concurrencyApproved === true
   *      → markConcurrencyConfirmed）。concurrencyApproved 语义保持「是否同意并发」。
   *   ② 纪元写入：answered === true（用户在卡上真实作答：按建议 / 改串行 / 不派发 /
   *      改选 / 自定义）即 recordDecisionEpoch —— **与是否同意并发解耦**。
   *   ask:false 纯咨询（用户未参与）、超时、未选择 / 环境无提问能力（answered === false）
   *   **不**写纪元。两个写入点共用 recordConfirmationEpoch 的单调逻辑（同刻 seq 沿用、
   *   跨刻 +1），不建第二套 Map。
   *
   * 与 confirmedSessions 的区别（务必分开，生命周期不同）：
   *   - confirmedSessions：**本轮放行授权**，turn/start 即失效（可撤销）——
   *     决定「这一轮还能不能派并发」；
   *   - confirmationEpochs：**轮次展示边界**，跨 turn 持久，直到下一次确认才前移
   *     —— 决定「面板从哪个 agent 开始显示」。故 recordTurnStart **不清**本表。
   *
   * 纪元形状：{ epochTime: 确认时刻(ms), seq: 单调计数 }。同刻重复确认不增 seq
   * （避免同毫秒两次确认把展示边界抖一下）；非同刻确认 seq+1。
   *
   * @type {Map<string, { epochTime: number, seq: number }>}
   */
  const confirmationEpochs = new Map()

  /**
   * 纪元快照缓存（V11 报告 R1 修复）。
   *
   * 框架契约：对象型投影 view **必须复用引用** —— 宿主 SessionProjectionRegistry 用
   * Object.is 比较 view 前后值，引用不变才抑制重复发布。原 readConfirmationEpochByKey
   * 每次克隆新对象 { epochTime, seq }，导致 subagentRoundEpoch.wire.view 每事件返回
   * 新引用 → 每个 committed event 多发一帧投影（V11 实测：纪元不变 + 10 事件 = 10 次
   * 发布，应 0 次；无死循环、无重复 apply，仅违反引用契约）。
   *
   * 修法：为每个 sessionKey 缓存「上次读出的纪元快照对象」。纪元未变（同 epochTime
   * 且同 seq）时返回**同一对象引用**；纪元变化时才创建新的冻结快照。快照与
   * confirmationEpochs 同生命周期 —— 512 FIFO 淘汰 / 单会话 reset / 整体 reset /
   * dispose 时一并清理（见各调用点），避免快照表随会话无限增长或复用陈旧引用。
   * @type {Map<string, { epochTime: number, seq: number }>}
   */
  const epochSnapshots = new Map()

  /** 纪元表容量上限（FIFO 淘汰最旧会话，防跨会话无限增长）。 */
  const MAX_CONFIRMATION_EPOCHS = 512

  /**
   * 「本会话环境无法获得用户确认」的 session 集合（第 10 次审计 H1-04）。
   *
   * 与 confirmedSessions 的区别：
   *   - confirmedSessions：用户**真的答复过**（弹卡 + 收到选择）
   *   - concurrencyUnavailableSessions：本环境**无法提问**（无服务 / 子代理 / 提问抛错）
   *
   * 两者都会让闸放行，但语义完全不同：前者是「已授权」，后者是「机制失效，降级」。
   * 混用会让审计无法区分「用户同意」和「问不了」。
   *
   * 生命周期（R1/M1 修复）：unavailable 是**本轮探测结果**的缓存，不是永久状态 ——
   *   - turn/start（recordTurnStart）与单会话 reset 都会清除，跨轮/重置后闸恢复拦截；
   *   - 环境仍无法提问时，下一次 suggest_concurrency 会重新探测并重新标记（降级放行）；
   *   - 单路派发从不被拦，因此清除不会造成死锁。
   * 旧实现只在写入时 add、**从不清除**：一次环境性失败 = 该会话的闸永久失效。
   * @type {Set<string>}
   */
  let concurrencyUnavailableSessions = new Set()

  /**
   * 标记本会话已确认过并发方案。
   * @param {object} agent
   * @param {number} [concurrency] 用户确认的路数上限 N（本轮最多放行 N 路）。
   *   省略 / 非有限值 / < 1 时记为 Infinity（legacy「本轮确认即放行、不限路数」，语义不回退）。
   * @returns {boolean}
   */
  function markConcurrencyConfirmed(agent, concurrency) {
    const key = sessionKeyOf(agent)
    if (key === undefined) return false
    // v8（t3 问题4 授权粒度）：记录授权路数上限 N；v7 记录轮次 turn（确认只对本轮有效，换轮失效）。
    const limit = (typeof concurrency === 'number' && Number.isFinite(concurrency) && concurrency >= 1)
      ? Math.floor(concurrency)
      : Infinity
    const now = clock()
    confirmedSessions.set(key, { turn: currentGen(key), at: now, concurrency: limit })
    // M11（用户设计转向）：同一次用户确认**同时**推进「轮次展示纪元」——这是面板
    // 轮起点的主判据（见 confirmationEpochs 头注释）。同刻重复确认不增 seq。
    recordConfirmationEpoch(key, now, 'confirm')
    return true
  }

  /**
   * 撤销本会话**本轮**的并发授权（v10 新增；SEC-B-01 · 仲裁 ARB-P3-05）。
   *
   * 触发点（tools.mjs）：确认卡拿到用户答复且该答复**不构成并发同意**
   * （answered === true 且 concurrencyApproved !== true）时调用 —— 用户在同轮内
   * 改选「改为串行 / 不派发 / 只派 1 路 / 自定义输入」，即撤回早前的并发授权。
   *
   * ── 为什么只删 confirmedSessions，不用 resetConcurrencyConfirmation ──
   *   reset(agent) 还会清 confirmationEpochs（M13 决策纪元）与 runsByParent /
   *   callsByParent（本轮在跑 / 在途计数）：
   *   · 清纪元 → 同 tick 刚写的决策纪元被抹掉，或 seq 从 1 重计（破坏单调）；
   *   · 清在跑计数 → 本轮已启动尚未结束的子代理从闸的账上消失（fail-open 破口）。
   *   撤销授权只需要「本轮不再放行并发」一件事，因此删除范围刻意最小。
   *
   * @param {object} agent
   * @returns {boolean} 确实删除了一条**本轮有效**的授权记录时 true；无记录 / 记录已过期返回 false
   */
  function revokeConcurrencyConfirmation(agent) {
    const key = sessionKeyOf(agent)
    if (key === undefined) return false
    const record = confirmedSessions.get(key)
    if (record === undefined) return false
    // 过期（上一轮的残留）记录不算「撤销了既有授权」：它本来就不放行，不虚报。
    if (record.turn !== currentGen(key)) {
      confirmedSessions.delete(key)
      return false
    }
    confirmedSessions.delete(key)
    // v11：撤销同样落盘（kind:'revoke' 只记事实、不推进展示纪元——读侧按 kind 过滤）。
    // 纪元值取当前生效值（v10：撤销不清纪元）；无纪元时 epochTime 取当前时刻、seq 取 0。
    const currentEpoch = readConfirmationEpochByKey(key)
    ledger.appendEpochLine(key, {
      kind: 'revoke',
      epochTime: currentEpoch !== undefined ? currentEpoch.epochTime : clock(),
      seq: currentEpoch !== undefined ? currentEpoch.seq : 0,
      at: clock(),
    }, ledger.diskWarnOf())
    return true
  }

  /**
   * fail-closed 下调本会话**本轮**的并发授权上限（NEW-1 残留）。
   *
   * 场景：用户先经确认卡同意「并发 8 路」（confirmedSessions 记录 concurrency=8），
   * 之后又提交一份明确写「改为串行执行」的新计划。plan-gate 对串行计划**不**
   * markConcurrencyConfirmed（正确：串行不解锁并发），但旧实现也不会撤销既有记录 ——
   * 于是同一轮里闸仍按 8 路放行，与用户最新的「串行」指令相反（fail-open 残留）。
   *
   * 本函数是**只降不升**的收紧入口（fail-closed）：
   *   · 无记录 / 记录已过期（上一轮）→ no-op；
   *   · 现有上限 <= 目标 → no-op（绝不放大授权）；
   *   · 现有上限 > 目标（含 Infinity）→ 就地改成目标值（保留 turn/at，仍算「本轮已确认」）。
   * 不推进确认纪元、不落盘（不是用户的新决策，只是把既有授权收紧）。
   *
   * 调用方（当前在 plan-gate.mjs 的串行分支；跨工位接线见 L3 报告）：
   *   downscaleConcurrencyConfirmation(exec.agent, 1)
   *
   * @param {object} agent
   * @param {number} [limit=1] 目标上限（非有限值 / < 1 → 1）
   * @returns {{downscaled: boolean, from?: number, to?: number}}
   */
  function downscaleConcurrencyConfirmation(agent, limit = 1) {
    try {
      const key = sessionKeyOf(agent)
      if (key === undefined) return { downscaled: false }
      const record = confirmedSessions.get(key)
      if (record === undefined) return { downscaled: false }
      if (record.turn !== currentGen(key)) {
        // 上一轮的残留：本来就不放行，顺手回收（与 revoke 同款语义）。
        confirmedSessions.delete(key)
        return { downscaled: false }
      }
      const target = (typeof limit === 'number' && Number.isFinite(limit) && limit >= 1)
        ? Math.floor(limit)
        : 1
      if (!(record.concurrency > target)) {
        return { downscaled: false, from: record.concurrency, to: record.concurrency }
      }
      confirmedSessions.set(key, { turn: record.turn, at: record.at, concurrency: target })
      return { downscaled: true, from: record.concurrency, to: target }
    } catch {
      return { downscaled: false }
    }
  }

  /**
   * 记录/前移某会话的确认纪元（内部；markConcurrencyConfirmed 调用）。
   *
   * 同刻重复确认（epochTime 相同）只保留原 seq，不制造“新纪元”抖动；
   * 非同刻确认 seq+1（单调）。容量上限 FIFO 淘汰最旧会话。
   *
   * @param {string} key sessionKey
   * @param {number} epochTime 确认时刻（ms）
   * @param {'decision'|'confirm'} [kind='decision'] 事件种类（落盘 kind 字段；两者都推进展示纪元）
   */
  function recordConfirmationEpoch(key, epochTime, kind = 'decision') {
    let prev = confirmationEpochs.get(key)
    if (prev === undefined && epochDiskContinuationVoided !== true && !epochDiskVoidedKeys.has(key)) {
      // v11 磁盘事实源：内存无记录时先读磁盘（重启后续写 seq，不回退；落盘禁用时 no-op）。
      // W7-001：显式 reset 之后不读 —— reset 的语义是「基线归零」，不是「重启续写」。
      const state = ledger.getEpochDiskState(key)
      if (state !== null && state.missing !== true && state.epoch !== null) {
        prev = { epochTime: state.epoch.epochTime, seq: state.epoch.seq }
      }
    }
    let seq
    if (prev !== undefined && prev.epochTime === epochTime) {
      seq = prev.seq
    } else {
      seq = prev !== undefined ? prev.seq + 1 : 1
    }
    // W7-001：本 key 已写出新纪元事实 → 单会话 reset 的作废标记解除（磁盘上墓碑后已有新行）。
    epochDiskVoidedKeys.delete(key)
    // 先删再设：Map 对已存在键 set 不改变插入顺序；这里希望“最近确认”排到末尾，
    // 让 FIFO 淘汰真正最久未确认的会话。
    confirmationEpochs.delete(key)
    confirmationEpochs.set(key, { epochTime, seq })
    if (confirmationEpochs.size > MAX_CONFIRMATION_EPOCHS) {
      const oldest = confirmationEpochs.keys().next()
      if (!oldest.done) {
        confirmationEpochs.delete(oldest.value)
        // V11 报告 R1：FIFO 清出的 key，其纪元快照一并清理，防止快照表无限增长 / 复用陈旧引用。
        epochSnapshots.delete(oldest.value)
      }
    }
    // v11：磁盘为历史事实——confirm/decision 全部追加（append-only；失败静默）。
    // A-03：磁盘层自愈 / 最终失败各告警一次（ctx 由 installConcurrencyGate 记下）。
    ledger.appendEpochLine(key, { kind, epochTime, seq, at: epochTime }, ledger.diskWarnOf())
  }

  /**
   * 读某会话的确认纪元（供投影/诊断）。未确认过返回 undefined。
   * @param {string} key sessionKey
   * @returns {{ epochTime: number, seq: number } | undefined}
   */
  function readConfirmationEpochByKey(key) {
    if (typeof key !== 'string' || key === '') return undefined
    const record = confirmationEpochs.get(key)
    if (record === undefined) {
      // 无记录：顺带清掉可能残留的快照（正常路径已在各删除点清理；此为防御）。
      epochSnapshots.delete(key)
      return undefined
    }
    // V11 报告 R1：纪元未变（同 epochTime 且同 seq）→ 复用同一对象引用，让投影的
    // wire.view 引用稳定、宿主 Object.is 抑制重复发布；纪元变化才换新的冻结快照。
    const cached = epochSnapshots.get(key)
    if (cached !== undefined && cached.epochTime === record.epochTime && cached.seq === record.seq) {
      return cached
    }
    const snapshot = Object.freeze({ epochTime: record.epochTime, seq: record.seq })
    epochSnapshots.set(key, snapshot)
    return snapshot
  }

  /**
   * 读某 agent 所属会话的确认纪元。未确认过返回 undefined。
   * @param {object} agent
   * @returns {{ epochTime: number, seq: number } | undefined}
   */
  function readConfirmationEpoch(agent) {
    return readConfirmationEpochByKey(sessionKeyOf(agent))
  }

  /**
   * 记录一次「用户的派发决策时刻」为轮次展示纪元（M13 新增）。
   *
   * ── 与 markConcurrencyConfirmed 的职责分离（M13 核心）──────────────
   * markConcurrencyConfirmed 原本做两件事：① 解锁并发闸（confirmedSessions）；
   * ② 顺带推进轮纪元（confirmationEpochs）。而它只在「同意并发」时被调用，
   * 于是「串行 / 不派发 / 改选 / 自定义」这些**同样是用户真实决策**的答复不写纪元，
   * 面板旧轮 agent 不清空（用户实测：点「串行」后全天旧轮 31 agent 仍在显示）。
   *
   * 现在拆开：
   *   · 闸解锁 → 仍由 markConcurrencyConfirmed（条件一字不动）负责；
   *   · 轮纪元 → 由本函数负责，任何 answered === true 的答复都调用它。
   * 两者共用同一张 confirmationEpochs 表 / 同一套 recordConfirmationEpoch 单调逻辑
   * （同刻 seq 沿用、跨刻 +1），**不建第二套 Map** —— 「决策纪元」与「并发确认纪元」
   * 本就是同一件事：用户的派发决策时刻。
   *
   * 不写纪元（调用方按 answered === false 自行排除）：ask:false 纯咨询（用户未参与）、
   * 提问超时、用户未选择、环境无提问能力。
   *
   * @param {object} agent
   * @returns {boolean} 有有效 sessionKey 时 true（写纪元）；否则 false
   */
  function recordDecisionEpoch(agent) {
    const key = sessionKeyOf(agent)
    if (key === undefined) return false
    recordConfirmationEpoch(key, clock(), 'decision')
    return true
  }

  /**
   * 读本轮有效的确认记录（内部）；过期记录顺带删除。
   *
   * v7/v8：turn 与当前轮次代数不一致即视为过期（可撤销），删除后返回 undefined。
   * @param {object} agent
   * @returns {{ turn: number, at: number, concurrency: number } | undefined}
   */
  function currentConfirmation(agent) {
    const key = sessionKeyOf(agent)
    if (key === undefined) return undefined
    const record = confirmedSessions.get(key)
    if (record === undefined) return undefined
    // v7（t3 问题4）：只认本轮授权 —— 上一轮的确认随 turn/start 失效（可撤销）。
    if (record.turn !== currentGen(key)) {
      confirmedSessions.delete(key)
      return undefined
    }
    return record
  }

  /**
   * 查询本会话本轮是否已确认过并发方案。
   * @param {object} agent
   * @returns {boolean}
   */
  function isConcurrencyConfirmed(agent) {
    return currentConfirmation(agent) !== undefined
  }

  /**
   * 读本轮确认的路数上限 N（未确认返回 undefined）。
   *
   * v8（t3 问题4）：供闸放行判据使用 —— 放行要求「本轮在跑+在途路数 < N」。
   * Infinity 表示未传 N 的 legacy 确认（不限路数）。
   * @param {object} agent
   * @returns {number | undefined}
   */
  function confirmedConcurrencyLimit(agent) {
    const record = currentConfirmation(agent)
    return record === undefined ? undefined : record.concurrency
  }

  /**
   * 标记「本会话所在环境无法获得用户确认」。
   *
   * ── 为什么需要（第 10 次审计 H1-04 发现的死锁）──
   *
   * 确认状态的唯一写入点是 tools.mjs 里 confirmation.confirmed === true 那一行，
   * 而它只在真的弹卡并拿到答复时成立。三类环境永远不会成立：
   *   ① 宿主没有 userQuestions 服务（headless / 精简部署）
   *   ② 调用者是子代理（DELEGATED_CALLER，官方拒绝子代理提问）
   *   ③ 提问服务抛错（NO_PROVIDER / CALLER_NOT_LIVE）
   *
   * 在这些环境里若闸坚持「未确认就拦」，结果是：模型永远无法获得确认，
   * 并发功能永久不可用 —— 这不是安全，是死锁。
   *
   * 所以引入显式的「确认不可用」状态：它**不等于已确认**，而是「这套机制在本环境无法生效」。
   * 闸遇到它时降级放行并 warn 一次 —— 与全模块的 fail-open 方向一致。
   *
   * @param {object} agent
   * @returns {boolean}
   */
  function markConcurrencyUnavailable(agent) {
    const key = sessionKeyOf(agent)
    if (key === undefined) return false
    concurrencyUnavailableSessions.add(key)
    return true
  }

  /**
   * 查询本会话是否处于「无法获得用户确认」的环境。
   * @param {object} agent
   * @returns {boolean}
   */
  function isConcurrencyUnavailable(agent) {
    const key = sessionKeyOf(agent)
    return key !== undefined && concurrencyUnavailableSessions.has(key)
  }
  // ── reset 辅助（由 gate.mjs 的 resetConcurrencyConfirmation / install dispose 编排）──

  /** 轮次边界：unavailable 与 confirmed 随 turn/start 失效（v7 / R1-M1）。 */
  function clearTurnState(key) {
    concurrencyUnavailableSessions.delete(key)
    confirmedSessions.delete(key)
  }

  /** 只清状态表（dispose 语义：不动续写基线，下次安装仍可按磁盘续写）。 */
  function clearAll() {
    confirmedSessions.clear()
    confirmationEpochs.clear()
    epochSnapshots.clear()
    concurrencyUnavailableSessions.clear()
  }

  /** 整体 reset：状态表全部清空 + 作废磁盘续写基线（W7-001）。 */
  function resetAll() {
    clearAll()
    epochDiskContinuationVoided = true
    epochDiskVoidedKeys.clear()
  }

  /** 单会话 reset：清该会话确认/纪元/快照/不可用，并追加 kind:'reset' 墓碑（W7-001）。 */
  function resetForSession(key) {
    confirmedSessions.delete(key)
    confirmationEpochs.delete(key)
    epochSnapshots.delete(key)
    concurrencyUnavailableSessions.delete(key)
    epochDiskVoidedKeys.add(key)
    if (epochDiskVoidedKeys.size > MAX_CONFIRMATION_EPOCHS) {
      const oldest = epochDiskVoidedKeys.values().next()
      if (!oldest.done) epochDiskVoidedKeys.delete(oldest.value)
    }
    ledger.appendEpochResetTombstone(key)
  }

  return {
    markConcurrencyConfirmed,
    revokeConcurrencyConfirmation,
    downscaleConcurrencyConfirmation,
    recordDecisionEpoch,
    recordConfirmationEpoch,
    readConfirmationEpochByKey,
    readConfirmationEpoch,
    isConcurrencyConfirmed,
    confirmedConcurrencyLimit,
    markConcurrencyUnavailable,
    isConcurrencyUnavailable,
    clearTurnState,
    clearAll,
    resetAll,
    resetForSession,
  }
}
