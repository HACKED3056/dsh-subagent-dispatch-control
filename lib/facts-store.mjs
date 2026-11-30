/**
 * 共享基础设施层（facts store）：台账 / 纪元事实读取 + 提问通道原语。
 *
 * ── 为什么单独一层（W4-27）──────────────────────────────────────────────
 * 审计结论「基础设施层反向依赖 gate/tools」：两条依赖边方向倒置 ——
 *   · projection.mjs → gate.mjs（投影是基础设施，却 import 业务闸的模块）；
 *   · command.mjs    → tools.mjs（命令是入口层，却 import 1200+ 行的工具大模块）。
 * 两者都不成环，但让「底层」反过来依赖「上层」，于是任何一次业务改动都会把
 * 基础设施一起拖进变更面（也把测试替身必须 mock 的面积放大）。
 *
 * 本模块是**最底层**：只依赖 ledger.mjs（台账实现），不 import 任何业务模块
 * （gate / projection / tools / command / notice 一律不碰）。依赖方向变为单向：
 *
 *   ledger.mjs ──> facts-store.mjs ──> { gate.mjs, projection.mjs, tools.mjs, command.mjs }
 *
 * 内容两族（都是「无业务判定的底层原语」）：
 *   ① 台账 / 纪元事实读取：readConfirmationEpochFromDisk / readLedgerSnapshotByKey
 *      （原来的 gate.mjs 转发面；台账实例的**唯一 owner** 在这里）；
 *   ② 提问通道原语：ASK_TIMEOUT_MS / askWithDeadline（原来在 tools.mjs，
 *      command.mjs 也要用 → 抽到本层后 command 不再 import tools）。
 *
 * ── 台账实例与「按实例隔离」语义（不许回退）──────────────────────────────
 * 旧实现里台账实例由 gate.mjs 模块级创建：每个 `gate.mjs?query` 测试实例各持
 * 一套（缓存 / 反查表 / 磁盘水合签名互不共享，测试隔离语义依赖它）。
 * 搬迁后保持同一条纪律：
 *   · `factsStore`（默认实例）= 无 query 的 gate.mjs 与 projection.mjs 共享的那一份
 *     （与旧实现「projection 直接 import 默认 gate」逐字等价）；
 *   · gate.mjs 带 ?query 时用 `createFactsStore()` 现建一套（与旧「每实例一套」等价）。
 * 实例创建自身不做任何 I/O（createLedger 只建表与闭包），配置（warnOnce / ctx /
 * 档位事实读取）由 gate.mjs 通过 configure() 迟绑定 —— 时序与旧实现一致：
 * 全部读取都发生在 install 之后。
 */

import { createLedger } from './ledger.mjs'

/* ══════════════════════════════════════════════════════════════════════════
 * ① 提问通道原语（自 tools.mjs 原样搬入：函数体逐字未改）
 * ══════════════════════════════════════════════════════════════════════════ */

/**
 * 确认卡提问超时（毫秒）。**不要**做成工具参数（见下面的理由）。
 *
 * 为什么需要：官方 `userQuestions.ask(request)` 是**阻塞式** waterfall，
 * 没有内建 deadline（带倒计时的 `askTimed()` 需要 Client 侧 callId 配合，
 * 插件拿不到）。不传 `request.signal` 时，只要用户不点卡片（离开、思考、
 * 切到别的会话），`await` 就永不 settle —— 整个模型 turn 永久卡住（C3-08）。
 *
 * 为什么是 90s：
 *   - 卡片正文 ≤400 字符，正常「读完 + 点选」在 10~30s 内完成；
 *   - 90s 给「用户正在认真想」留足余量，同时把「用户已经走了」的最坏等待
 *     压到 1.5 分钟 —— 之后降级为「请转述给用户」，turn 能继续，用户随时
 *     可以重新触发一次；再长就只是让用户白等一个已经没人看的卡片。
 *   - 刻意**不**暴露成工具参数：模型若能自设 1ms，就等于拿到一个「合法绕过
 *     确认闸」的开关（round-7b 教训：闸不能自己写出绕过方法）。要调只能改
 *     这里，且改小只会让降级更早发生，永远不会让「未确认」变成「已确认」。
 *
 * 兼容性：`AbortSignal.timeout` 在 Node ≥17.3 可用（本机 v24.21.0 实测可用，
 * package.json engines 要求 ≥24.9.0）。这里仍用 AbortController + setTimeout，
 * 因为需要 (a) 在 finally 里确定性清理定时器，(b) 可辨识的 abort reason。
 */
export const ASK_TIMEOUT_MS = 90_000

/** 内部哨兵：自己兜的 deadline 赢了竞速（区别于 answerer 抛出的错误）。 */
const ASK_DEADLINE = Symbol('ask-deadline')

/** 超时错误（name 用 TimeoutError，与 DOMException/AbortSignal 的约定一致）。 */
function askTimeoutError() {
  const error = new Error('提问超时：用户未在时限内作答')
  error.name = 'TimeoutError'
  error.code = 'ASK_TIMEOUT'
  return error
}

/**
 * 带 deadline 的提问。**双保险，缺一不可**：
 *
 *   1. 把 `signal` 传给 answerer —— 官方实现监听到 abort 会 reject
 *      `ASK_ABORTED` 并把卡片撤下，不留下一个永远挂着的 pending question；
 *   2. 自己再 `Promise.race` 一个 deadline —— 若 answerer **不认** signal
 *      （旧实现 / 第三方 UI / 测试替身），只靠 signal 仍会永久挂起。
 *      C3-08 的实测正是这种「接受请求但永不 resolve」的情形，所以第 2 条
 *      才是「不再永久挂起」的真正保证。
 *
 * @param {{ask: (request: object) => Promise<object>}} questions
 * @param {object} request 除 signal 外的提问请求
 * @param {number} timeoutMs
 * @returns {Promise<{timedOut: boolean, answer?: object, error?: unknown}>}
 *   超时 → `{timedOut: true}`；answerer 抛错 → `{timedOut, error}`；
 *   正常答复 → `{timedOut: false, answer}`。调用方**必须**先看 timedOut，
 *   再看 error，最后才看 answer。
 */
export async function askWithDeadline(questions, request, timeoutMs) {
  const controller = new AbortController()
  let timedOut = false
  let timer
  let pending
  const deadline = new Promise((resolve) => {
    timer = setTimeout(() => {
      // 先置位再 abort：abort 会同步触发 answerer 的 abort 监听（可能立刻
      // reject pending），此时 timedOut 必须已经是 true，否则会被误判成
      // 「用户取消」而丢掉超时语义。
      timedOut = true
      controller.abort(askTimeoutError())
      resolve(ASK_DEADLINE)
    }, timeoutMs)
  })
  try {
    pending = questions.ask({ ...request, signal: controller.signal })
    const winner = await Promise.race([pending, deadline])
    if (winner === ASK_DEADLINE) return { timedOut: true }
    return { timedOut: false, answer: winner }
  } catch (error) {
    return { timedOut, error }
  } finally {
    clearTimeout(timer)
    // 超时后才被 reject 的提问不得变成 unhandledRejection
    if (pending !== undefined && typeof pending.catch === 'function') pending.catch(() => {})
  }
}

/* ══════════════════════════════════════════════════════════════════════════
 * ② 台账 / 纪元事实读取（台账实例的唯一 owner）
 * ══════════════════════════════════════════════════════════════════════════ */

/**
 * 创建一个事实读取实例（= 一套台账 + 它的全部缓存）。
 *
 * 配置项（全部可选，gate.mjs 通过 configure 迟绑定；缺省值 = 无告警 / 无 ctx /
 * 无档位事实 —— 正是「单独 import projection 做纯单测」时应有的降级形态）：
 *   · warnOnce(ctx, tag, message)：磁盘自愈 / 写失败的去重告警通道；
 *   · getCtx()：A-03 磁盘告警要用的 ctx；
 *   · tierStateMod：档位事实模块（readConfirmedTier；缺 = 台账不带档位字段）。
 *
 * @returns {{ledger: object, configure: (options: object) => void,
 *   readConfirmationEpochFromDisk: (key: string) => object|undefined,
 *   readLedgerSnapshotByKey: (key: string) => object|null,
 *   ledgerRootOf: () => string|null}}
 */
export function createFactsStore() {
  /** 迟绑定钩子（默认全部降级；configure 只覆盖传进来的那些）。 */
  const hooks = { warnOnce: () => {}, getCtx: () => null }
  /**
   * 档位事实模块的可变持有者：createLedger 只持有这个对象引用，
   * readTierFactOf 在**调用时**才读 `tierStateMod.readConfirmedTier`，
   * 因此 configure 之后写入即刻生效（gate.mjs 的 ?tier-bare 钩子也照旧生效）。
   */
  const tierHolder = {}
  const ledger = createLedger({
    warnOnce: (ctx, tag, message) => hooks.warnOnce(ctx, tag, message),
    getCtx: () => hooks.getCtx(),
    tierStateMod: tierHolder,
  })
  return {
    ledger,
    configure(options = {}) {
      if (typeof options.warnOnce === 'function') hooks.warnOnce = options.warnOnce
      if (typeof options.getCtx === 'function') hooks.getCtx = options.getCtx
      const tierMod = options.tierStateMod
      tierHolder.readConfirmedTier = typeof tierMod?.readConfirmedTier === 'function'
        ? tierMod.readConfirmedTier
        : undefined
    },
    readConfirmationEpochFromDisk: (key) => ledger.readConfirmationEpochFromDisk(key),
    readLedgerSnapshotByKey: (key) => ledger.readLedgerSnapshotByKey(key),
    ledgerRootOf: () => ledger.ledgerRootOf(),
  }
}

/**
 * 默认事实实例：无 query 的 gate.mjs 与 projection.mjs 共享的那一份
 * （= 旧实现里 projection 直接 import 默认 gate 模块所拿到的同一套台账）。
 */
export const factsStore = createFactsStore()

/** 确认纪元的磁盘兜底读（投影 view 的「磁盘」层）。@param {string} key */
export function readConfirmationEpochFromDisk(key) {
  return factsStore.readConfirmationEpochFromDisk(key)
}

/** 台账快照读（磁盘 epochs.jsonl + ledger.jsonl 重建）。@param {string} key */
export function readLedgerSnapshotByKey(key) {
  return factsStore.readLedgerSnapshotByKey(key)
}
