/**
 * 闸降级提醒队列（gate-notice，1.3.1 批次 W2）。
 *
 * ── 为什么需要这个模块 ─────────────────────────────
 *
 * 并发确认闸有若干「降级放行」路径（判定异常 / sanity 逃生阀 / 环境拿不到用户确认 /
 * 拿不到会话键）。这些路径过去只写宿主日志 warn：用户与模型都不知道「这一次派发其实
 * 没经过并发判定」。日志只在宿主侧，模型上下文里看不到，于是「闸已放行」容易被误读成
 * 「已获并发授权」——这是纪律层面最危险的信息缺口。本模块把这些降解事实排成
 * **模型可见提醒**，由 notice.mjs 的既有 tools/post-execute 注入通道在父会话下一次
 * 工具结果里送达（与 B2 卡死看门狗同一两段式：检测在闸内 / 注入在 post-execute）。
 *
 * ── 设计取舍 ─────────────────────────────────────
 *
 * ① 为什么 20 分钟 TTL：提醒只在「刚刚发生过降解」时才有意义。队列的正常寿命只有
 *    一次工具调用（闸写入 → 该次派发的 post-execute 立即取走）；20 分钟是兜底上界，
 *    超过它说明会话已长时间没有工具执行，旧降解与当前上下文不再相关——继续注入只会
 *    刷屏。20 分钟与派发链路的其它时间常量（中断标志 10 分钟 / 看门狗重投 30 分钟）
 *    同量级：既不会漏掉正常注入，也不会让陈旧事实在长会话里反复出现。
 * ② 为什么读后清：一次注入即完成使命。drain 的语义是「取走并清空」——同一事实只应
 *    进入模型上下文一次；不清空则父会话每执行一次工具就重放一遍同一条提醒，提醒本身
 *    比降级更吵。清空同时把内存占用限定为「尚未送达」的条目。
 * ③ 为什么用 Map 而不落盘：提醒是**即时性**信息，进程内生命周期即可。重启后并发闸的
 *    授权状态（confirmedSessions）与在跑计数同样只在内存，磁盘上的旧提醒既无法对应
 *    新会话状态，也无法判断是否已送达——持久化只会制造一条无法处置的陈旧事实。这也与
 *    模块纪律一致：内存提醒队列不碰磁盘，不引入 I/O 与重定向接缝。
 * ④ 为什么容量 512 FIFO：会话键数量在单进程内有限，但宿主可长期运行；与
 *    gate-state.mjs 的纪元表 / plan-gate 的批准表同口径取 512，FIFO 淘汰最久未写
 *    会话，保证任何异常输入都不会让队列无界增长。
 *
 * ── 串行降级疑似（serialSuspect）────────────────────
 *
 * 「已确认并发 N 路，但长时间零派发」疑似模型擅自把并发降级成串行：这是事后**提醒**
 * 不是拦截（判断时机太晚，拦截已无意义）。检测与记录分居两处：gate.mjs 在
 * subagent/end 记「本轮最后一路 end 的时刻」，在下一次派发进入 guard 时判定
 * 「距最后 end 超过 10 分钟且仍无在跑/在途」→ 调本模块 noteSerialSuspect 入队。
 * 「每轮最多一次」由记录里的 gen（轮次代数，gate.mjs 的 currentGen(key)）比对实现：
 * 同一轮已有记录 → 跳过。注意 drain 会删除记录（按上面 ② 的读后清纪律），所以同一
 * 轮里被提醒之后**再出现新的 10 分钟断流**会重新提醒——这是「新的证据」而非同一条
 * 事实重复投放，属于刻意边界。
 *
 * ── 依赖方向 ─────────────────────────────────────
 *
 * 零依赖叶子模块（不 import 任何 lib 模块）：gate.mjs 与 notice.mjs 都 import 本模块，
 * 本模块不反向依赖它们，无环。key 的取得与会话键规范化由调用方负责（本模块只接受
 * 非空字符串键，脏键一律 no-op 不抛）；提醒层绝不向上抛错——闸的 fail-open 语义
 * 不能被记账逻辑破坏。
 */

/** 提醒条目的存活上限（毫秒）。读时过期删除，见头注释 ①。 */
export const GATE_NOTICE_TTL_MS = 20 * 60 * 1000

/** 每张表的容量上限（FIFO 淘汰最久未写会话），见头注释 ④。 */
export const GATE_NOTICE_MAX_KEYS = 512

/**
 * 降级放行记录：Map<sessionKey, { reason: string, at: number }>。
 * reason 是短原因短语（由闸的各降级分支给出），at 是写入时刻（毫秒）。
 * @type {Map<string, { reason: string, at: number }>}
 */
const degradedByKey = new Map()

/**
 * 疑似串行降级记录：Map<sessionKey, { limit: number, at: number, gen: unknown }>。
 * limit = 用户本轮确认的并发路数上限；at = 入队时刻；gen = 记录时所在轮次代数
 * （用于「每轮最多一次」比对）。
 * @type {Map<string, { limit: number, at: number, gen: unknown }>}
 */
const serialSuspectByKey = new Map()

/** 有限数字判定（不依赖任何 lib 模块，保持叶子模块零依赖）。 */
function finiteNumberOf(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** 非空字符串判定。 */
function nonEmptyStringOf(value) {
  return typeof value === 'string' && value !== '' ? value : null
}

/**
 * 取「此刻」毫秒：注入值非法（非有限数字）时回落到真实时钟。
 * @param {unknown} value
 * @returns {number}
 */
function nowOf(value) {
  return finiteNumberOf(value) ?? Date.now()
}

/**
 * 是否已过期：`now - at > TTL`（与 plan-gate 批准表 TTL 同口径：边界时刻仍有效）。
 * now 非法时不判过期（宁可不丢，也不因脏时钟误清）。
 * @param {{ at: number }} record
 * @param {number} now
 * @returns {boolean}
 */
function expiredOf(record, now) {
  const at = finiteNumberOf(record?.at)
  if (at === null || !Number.isFinite(now)) return false
  return now - at > GATE_NOTICE_TTL_MS
}

/**
 * 按 FIFO 纪律写入一张表：已存在键先删再设（刷新到「最近写入」末尾），
 * 超容量淘汰最旧键。键必须是调用方已校验过的非空字符串。
 * @param {Map<string, object>} table
 * @param {string} key
 * @param {object} value
 */
function setBounded(table, key, value) {
  table.delete(key)
  table.set(key, value)
  while (table.size > GATE_NOTICE_MAX_KEYS) {
    const oldest = table.keys().next()
    if (oldest.done) break
    table.delete(oldest.value)
  }
}

/**
 * 记一条「并发确认闸本次降级放行」提醒（供 gate.mjs 的各降级分支调用）。
 *
 * 同一会话重复降级只保留**最后一条**（后写赢：最新一次降级才是模型需要知道的上下文）。
 * 提醒层绝不抛错：任何异常都吞掉并返回 false，绝不影响闸的放行主流程。
 *
 * @param {string} key 会话键（非空字符串；脏键 no-op）
 * @param {string} reason 简短降级原因（注入文案原样拼进「降级原因：{reason}」）
 * @param {number} [at] 写入时刻（毫秒；缺省 Date.now；测试注入假时钟）
 * @returns {boolean} 是否确实入队
 */
export function noteGateDegraded(key, reason, at) {
  try {
    const sessionKey = nonEmptyStringOf(key)
    if (sessionKey === null) return false
    const text = nonEmptyStringOf(reason) ?? '未知原因'
    setBounded(degradedByKey, sessionKey, { reason: text, at: nowOf(at) })
    return true
  } catch {
    return false
  }
}

/**
 * 记一条「疑似未声明的串行降级」提醒（供 gate.mjs 的串行检测调用）。
 *
 * 「每轮最多一次」：同一会话已有记录且 `gen` 相同 → 跳过（不入队、不覆盖）。
 * 无记录 / 轮次已变 → 写入新记录。提醒层绝不抛错。
 *
 * @param {string} key 会话键（非空字符串；脏键 no-op）
 * @param {{ limit?: number, at?: number, gen?: unknown }} [options]
 *   limit = 用户本轮确认的并发路数上限（必须 >= 2，否则 no-op：1 路授权不构成「并发降级」）；
 *   at = 入队时刻（毫秒；缺省 Date.now；测试注入假时钟）；
 *   gen = 当前轮次代数（gate.mjs 的 currentGen(key)；缺省 undefined 视为同一轮不成立，照写）
 * @returns {boolean} 是否确实入队（同轮已记 → false）
 */
export function noteSerialSuspect(key, options = {}) {
  try {
    const sessionKey = nonEmptyStringOf(key)
    if (sessionKey === null) return false
    const limit = finiteNumberOf(options?.limit)
    if (limit === null || limit < 2) return false
    const at = nowOf(options?.at)
    const gen = options?.gen
    const existing = serialSuspectByKey.get(sessionKey)
    if (existing !== undefined && !expiredOf(existing, at) && existing.gen === gen) return false
    setBounded(serialSuspectByKey, sessionKey, { limit, at, gen })
    return true
  } catch {
    return false
  }
}

/**
 * 取走某会话待注入的闸提醒（供 notice.mjs 的 post-execute 注入段调用）。
 *
 * 读后清：无论条目是否过期，读到时一律删除（过期条目顺手清理）；过期条目不返回。
 * 返回值形状固定为对象（可能为空对象），调用方按键判定，队列为空时零噪声。
 *
 * @param {string} key 会话键（非空字符串；脏键返回空对象）
 * @param {number} [now] 当前时刻（毫秒；缺省 Date.now；测试注入假时钟）
 * @returns {{ degraded?: { reason: string }, serialSuspect?: { limit: number } }}
 */
export function drainGateNotices(key, now) {
  try {
    const sessionKey = nonEmptyStringOf(key)
    if (sessionKey === null) return {}
    const currentNow = nowOf(now)
    const out = {}
    const degraded = degradedByKey.get(sessionKey)
    if (degraded !== undefined) {
      degradedByKey.delete(sessionKey)
      if (!expiredOf(degraded, currentNow)) out.degraded = { reason: degraded.reason }
    }
    const serialSuspect = serialSuspectByKey.get(sessionKey)
    if (serialSuspect !== undefined) {
      serialSuspectByKey.delete(sessionKey)
      if (!expiredOf(serialSuspect, currentNow)) out.serialSuspect = { limit: serialSuspect.limit }
    }
    return out
  } catch {
    return {}
  }
}

/**
 * 丢弃某会话的待注入提醒（单会话 reset 用；测试与卸载路径）。
 * @param {string} key 会话键
 * @returns {boolean} 是否删掉了至少一条
 */
export function forgetGateNotices(key) {
  try {
    const sessionKey = nonEmptyStringOf(key)
    if (sessionKey === null) return false
    const removedDegraded = degradedByKey.delete(sessionKey)
    const removedSerial = serialSuspectByKey.delete(sessionKey)
    return removedDegraded || removedSerial
  } catch {
    return false
  }
}

/**
 * 清空全部提醒（卸载 / 整体 reset 用；测试隔离也用它）。
 * @returns {void}
 */
export function resetGateNotices() {
  try {
    degradedByKey.clear()
    serialSuspectByKey.clear()
  } catch { /* 清空失败不影响主流程 */ }
}
