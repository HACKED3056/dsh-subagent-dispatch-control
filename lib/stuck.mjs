/**
 * 子代理卡死只读提示（FIX16；FIX17 自包含加固；FIX18 无进展判定）。
 *
 * ── 为什么需要这个模块 ─────────────────────────────
 *
 * 官方 `subagent` 工具**启动即返回**（`{kind:"activation"}`），子代理在后台
 * 运行；`subagent/start` / `subagent/end` 是 Cordis 生命周期事件，不落
 * parent session 的 session events。客户端因此拿不到子代理运行时长，进度
 * 面板无法直接显示，只能由宿主侧自行检测。
 *
 * 本模块是**只读看门狗**：订阅生命周期事件记录每个 run 的开始时间，并订阅
 * 子代理 session 的 `session/event` 刷新「最后进展时间」；周期检查
 * **无进展时长（idle）**而不是墙钟总时长，超过阈值才提醒一次。
 * 它不拦截、不改变 gate / todo-gate / 官方配置的任何行为，也不伪造 session 事件。
 *
 * ── FIX18：为什么必须按「无进展」而不是「纯墙钟」判定 ──────────
 *
 * 旧实现 `elapsedMs = now - record.startedAt` 是纯墙钟：一个**正常工作但
 * 跑了 10 分钟以上**的子代理也会被提示「可能卡住」，这是误报。用户要求
 * 「一直卡在不输出也不运行」才判卡死。因此：
 *   - `subagent/start` 的 `info.id` 是子代理的 SessionId，用它建立
 *     `runKeyById`（id → runKey）索引；
 *   - `ctx.on("session/event", (session, event) => ...)` 的第一个参数是
 *     session 对象（含 id），第二个是事件；只要该 session 有任意事件，
 *     就说明子代理在产出，刷新 `lastProgressAt = now()`；
 *   - 判定改为 `idleMs = now - lastProgressAt`，孤儿回收也基于 idleMs。
 *
 * 进度信号是「有任意 session 事件」这一通用事实，本模块不解析事件内容，
 * 也不改变 start/end/去重/孤儿回收的任何既有语义。
 *
 * ── 提示通道（B2：定时检测 + 下一次 post-execute 注入，双通道）────
 *
 * 历史结论（FIX16）：「没有干净方式在定时器触发时把提醒注入指定 parent」——
 * 该结论只对「定时器触发当刻定向注入」成立，对「下一次工具结果注入」不成立。
 * B2 起采用 completion.mjs / notice.mjs 的既有两段式通道：
 *   ① 定时器 tick 检测到「无回执」→ 把文案排进本模块的待注入队列；
 *   ② 父会话下一次 `tools/post-execute`（notice.mjs 的既有监听器）把队列作为
 *      snapshot section 注入模型上下文（makeRawSnapshotMessage 信封，FIX6-MSGID：
 *      id / role / source.kind 由 notice 单点生成）。
 * 因此注入不是「定时器当刻」送达，而是「父代理下一次执行工具后」送达——这已
 * 足以解决实证①（stuck.mjs 只写宿主日志、lead 没有被动信号）：lead 只要再执行
 * 任何一次工具（含 job_output 返回后的下一步），就会收到提醒。`warnOnce` 宿主
 * 日志通道保留（排障用），两条通道互不替代。
 *
 * ── 判死口径（B2，防误报；实证②）────────────────
 *
 * 「距上次收场时长」不能单独作为判死依据：v-gate 在长回合里轮询日志、没有收场
 * 事件，被标「超 57 分钟疑似已死」但实际活着（日志持续增长、进程在跑）。因此
 * 本模块按「无回执时长」检测，但判死前先读存活证据：
 *   - 子代理 session 的任意新事件（lastProgressAt，FIX18 既有信号）；
 *   - 子代理工具活动时间戳（lastToolActivityAt，由 notice.mjs 的 post-execute
 *     在子代理执行工具时回填）——v-gate 的日志轮询就会刷新它；
 *   - 可选 `stuckActivityProbe(record, now)`：宿主若能定位后台 job 日志，返回
 *     mtime 毫秒时间戳或 `{ lastActivityAt }`；读不到返回 null（或抛错）。
 * 判定：`now - 最新活动时刻 < stuckIdleMs` → 有活动迹象（长回合中，不判死）；
 * 否则 → 无活动迹象，疑似已死。活动源不可读时**不得默认不判死**（那会把真死
 * 也吞掉），而是按无活动判定并在文案里如实标注「后台活动源不可读」。
 *
 * ── 配置（全部从 installStuckWatcher(ctx, config) 读取）──
 *   enabled      默认 true；false 时完全不注册（不订阅、不起 timer）
 *   stuckIdleMs  无进展阈值，默认 600_000（10 分钟）；取值限定 [1, 2^31-1]，越界回落默认
 *   stuckRunMs   旧配置名（向后兼容别名）：未配 stuckIdleMs 时用作 stuckIdleMs；
 *                两者都配时以 stuckIdleMs 为准
 *   stuckCheckMs 默认 60_000（1 分钟）；同上
 *   stuckInjectEnabled   默认 true；false 时不排注入（warnOnce 日志仍工作）
 *   stuckInjectRepeatMs  同一 run 两次注入的最小间隔，默认 1_800_000（30 分钟），
 *                        防长跑工位刷屏；取值限定 [1, 2^31-1]，越界回落默认
 *   stuckActivityProbe   可选函数 (record, now) => 毫秒时间戳 | { lastActivityAt } | null；
 *                        返回 null（或抛错）表示后台活动源不可读，判死按无活动处理，
 *                        文案里如实标注「后台活动源不可读」
 *   orphanRunMs  孤儿回收阈值，默认 0（= stuckIdleMs * 2）；end 丢失的 run
 *                无进展到该阈值即回收（删除记录、id 索引与已提示标记）。
 *                **必须严格大于 stuckIdleMs**：显式值 <= stuckIdleMs 时在配置期
 *                校正为 stuckIdleMs * 2 并 warnOnce（FIX19）。
 *
 * FIX19 说明（L1-B P2-1，「配置边界下看门狗静默永不提示」）：
 *   - 默认 orphanRunMs 不再夹到 MAX_TIMER_DELAY_MS：它只参与 idleMs 比较、
 *     不传给 setInterval，没有定时器溢出风险；夹了会在 stuckIdleMs > 2^30
 *     时让 orphanRunMs <= stuckIdleMs。
 *   - 显式 orphanRunMs <= stuckIdleMs 时配置期校正为 stuckIdleMs * 2 + warnOnce，
 *     不再静默接受一个会让功能失效的配置。
 *   - 周期检查改为「先提示、后回收」：提示是看门狗唯一的用户可见产出，
 *     不能被孤儿回收抢先；回收语义不变（到 orphanRunMs 仍一定清掉记录）。
 *
 * FIX18 说明：
 *   - 记录新增 lastProgressAt，初始 = startedAt；session/event 只更新它。
 *   - 「运行时长」只用于文案里的 elapsed；是否提示、是否回收只看 idleMs。
 *
 * FIX17 说明（§6.2/§6.3/§6.6）：
 *   - `runs` / `runKeyById` 增加孤儿回收：宿主 rollback 等路径可能只发
 *     start 不发 end，没有 TTL 时记录会永久残留；周期检查里按 orphanRunMs
 *     回收，并同步清 `notified`，避免「已提示」标记无主留存。
 *   - 匿名 start（runId/id 都缺失）无法反查 end：onEnd 在两者都缺失时按
 *     FIFO 删除最早的一条匿名记录（runs 的插入顺序即 FIFO）。
 *   - 所有**输入**时间配置统一限定在 Node 定时器合法区间 [1, 2^31-1]；超大
 *     finite（如 1e12）不再触发 Node 的 TimeoutOverflowWarning 被钳成 1ms，
 *     而是诚实回落到默认值。派生的默认 orphanRunMs（stuckIdleMs * 2）不传给
 *     定时器，因此不参与该上界（FIX19）。
 *
 * 测试可注入 `now` / `setInterval` / `clearInterval` 以摆脱真实时钟，
 * 不传则使用全局实现。
 */

import { warnOnce } from './services.mjs'

/** 子代理连续无进展超过此阈值即提示一次（默认 10 分钟，保守值）。 */
export const DEFAULT_STUCK_IDLE_MS = 10 * 60 * 1000

/**
 * 旧名称（向后兼容）：FIX16 的「运行时长阈值」，FIX18 起作为 stuckIdleMs 别名。
 * 保留导出，避免既有调用方/测试 import 断裂。
 */
export const DEFAULT_STUCK_RUN_MS = DEFAULT_STUCK_IDLE_MS

/** 周期检查间隔（默认 1 分钟）。 */
export const DEFAULT_STUCK_CHECK_MS = 60 * 1000

/**
 * 同一 run 两次「无回执」注入的最小间隔（默认 30 分钟）。
 *
 * 长跑工位会在阈值后持续空闲；不节流会每次检查都排队一条，把父代理上下文刷屏。
 * 30 分钟与 intent 一致：既让 lead 每半小时被提醒一次，又不淹没别的提醒。
 */
export const DEFAULT_STUCK_INJECT_REPEAT_MS = 30 * 60 * 1000

/**
 * Node `setInterval` 允许的最大延迟（2^31-1 ms）。
 *
 * 超过该值的 finite 会被 Node 钳成 **1ms**（TimeoutOverflowWarning），
 * 造成高频空转；所有时间配置的统一上界取此值。
 */
export const MAX_TIMER_DELAY_MS = 2 ** 31 - 1

/**
 * 孤儿 run 的默认回收倍率：defaultOrphanRunMs = stuckIdleMs * 2。
 *
 * 2 倍的意图：先保证 1 倍阈值时能正常提示一次，再给宿主/日志留一个检查
 * 周期以上的余量，才把「end 丢失」的记录当作孤儿回收。
 */
const ORPHAN_RUN_FACTOR = 2

/**
 * 取正有限数；非法值（undefined / NaN / Infinity / ≤0 / 非 number）回退默认。
 *
 * 仅用于文案数值（elapsedMs / thresholdMs 等），不用于定时器配置——定时器
 * 配置必须走 {@link timeConfigOr} 的上界校验。
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
function positiveNumberOr(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
}

/**
 * 取合法时间配置：必须落在 [1, MAX_TIMER_DELAY_MS] 内的有限数；否则回退默认。
 *
 * 为什么越界是「回落默认」而不是「钳到上界」：`stuckCheckMs: 1e12` 的真实
 * 意图几乎不可能是「每 24.8 天检查一次」，更可能是单位写错；钳到上界会让
 * 配置错误变成几乎永不检查。回落默认（60 秒）是可预期、可诊断的行为。
 * @param {unknown} value
 * @param {number | undefined} fallback
 * @returns {number | undefined}
 */
function timeConfigOr(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value)
    && value >= 1 && value <= MAX_TIMER_DELAY_MS
    ? value
    : fallback
}

/**
 * 取非空字符串；否则 undefined。
 * @param {unknown} value
 * @returns {string | undefined}
 */
function nonEmptyString(value) {
  return typeof value === 'string' && value !== '' ? value : undefined
}

/**
 * 把毫秒格式化为分钟文案（整数分钟不带小数，非整数保留 1 位）。
 * @param {number} ms
 * @returns {string}
 */
function formatMinutes(ms) {
  const minutes = ms / 60000
  return Number.isInteger(minutes) ? String(minutes) : minutes.toFixed(1)
}

/**
 * A-29：转义前的硬上限（码点）。
 *
 * 为什么必须有上限：`name` / `status` 都来自宿主生命周期载荷，长度不受本模块
 * 控制。旧实现原样把 1MB 的 name 拼进 warn 文案 —— 日志通道被单条记录撑爆，
 * 且转义正则本身要在整段文本上跑。400 与 completion.mjs / notice.mjs 的
 * 「引用载荷必截断」同口径：真实 agent 名 / status 远短于 400（本仓最长语料
 * 的 agent 名 < 40 码点），截断对正常形态零影响。
 */
export const ESCAPE_TEXT_MAX = 400

/**
 * 按码点安全截断（绝不劈开 UTF-16 代理对），超长补「…」。
 * 与 concurrency.mjs / report.mjs / tools.mjs 的同名助手同语义。
 * @param {string} text
 * @param {number} max 码点上限
 * @returns {string}
 */
function truncateCodePoints(text, max) {
  const chars = Array.from(text)
  return chars.length > max ? chars.slice(0, max).join('') + '…' : chars.join('')
}

/**
 * 转义 `</system-reminder>`（与 completion.mjs / notice.mjs 同款）。
 *
 * 虽然本模块的提示只进日志、不进模型上下文，但 name 来自宿主生命周期
 * 载荷，保留转义是为了不把未来可能复用该文案的调用方带进提示注入坑。
 *
 * A-29（P3）：**先截断、后转义**。顺序不能反 —— 先转义再截断可能把一个
 * 转义序列（`<\/system-reminder>`）从中间劈开，留下半截标签重新变得可解析。
 * 截断用码点口径，代理对不劈（F14 同款）。
 *
 * @param {unknown} text
 * @returns {string}
 */
export function escapeStuckText(text) {
  const bounded = truncateCodePoints(String(text), ESCAPE_TEXT_MAX)
  return bounded.replace(/<\/system-reminder\s*>/gi, (tag) => '<\\' + tag.slice(1))
}

/**
 * 构造卡死提示文案（纯函数，测试可直接断言）。
 *
 * FIX18：文案改为「无输出」语义 —— 明确区分「已运行 elapsed」与「最近
 * idle 没有任何新事件」，避免把「跑得久」表述成「可能卡住」的唯一依据。
 *
 * @param {{
 *   name?: string,
 *   runId?: string,
 *   elapsedMs?: number,
 *   idleMs?: number,
 *   thresholdMs?: number,  // 兼容保留，不再渲染
 *   status?: string,
 * }} [facts]
 * @returns {string}
 */
export function buildStuckReminder(facts = {}) {
  const rawName = nonEmptyString(facts?.name) ?? nonEmptyString(facts?.runId) ?? '（未知）'
  const name = escapeStuckText(rawName)
  const elapsedMs = positiveNumberOr(facts?.elapsedMs, 0)
  // idleMs 允许 0（刚有事件）；缺省/非法时退回 elapsedMs，旧调用方
  // （只传 elapsedMs）仍得到一致文案。
  const idleCandidate = facts?.idleMs
  const idleMs = typeof idleCandidate === 'number' && Number.isFinite(idleCandidate) && idleCandidate >= 0
    ? idleCandidate
    : elapsedMs
  const statusRaw = nonEmptyString(facts?.status)
  const status = statusRaw === undefined ? '' : '（当前 status=' + escapeStuckText(statusRaw) + '）'
  return [
    '子代理「' + name + '」已运行 ' + formatMinutes(elapsedMs) + ' 分钟，其中最近 ' + formatMinutes(idleMs) + ' 分钟没有任何新事件（无输出）。',
    '它可能卡死了' + status + '。',
    '可用 list_agents 查看状态；需要叫停时用 send_interrupt（优先宿主 subagents.interrupt',
    '硬停；宿主不支持时降级为标志 + 消息软通道）。卡死的 LLM 流也会在约 5 分钟空闲后',
    '自行超时结束。',
    '本提示只读，不会拦截或改变任何行为。',
  ].join('\n')
}

/**
 * 构造「子代理已 N 分钟无回执」注入文案（B2；纯函数，测试可直接断言）。
 *
 * 与 buildStuckReminder 的分工：buildStuckReminder 是宿主日志的「无进展」提示，
 * 本函数是给父代理上下文看的「无回执」提示——先报事实（已 N 分钟无回执），
 * 再给存活判定（两态），最后给处置动作（send_interrupt / send_message）。
 * 判死口径见文件头注释「判死口径」段：有活动迹象只报事实不判死；无活动才判死；
 * 活动源不可读时按无活动处理并显式标注（绝不为了不误报而默认不判死）。
 *
 * 返回正文不含 <system-reminder> 包裹：包裹与信封（id / role / source.kind）
 * 由 notice.mjs 的注入通道统一负责（FIX6-MSGID 单点）。
 *
 * @param {{
 *   name?: string,
 *   runId?: string,
 *   inactivityMs?: number,
 *   idleMs?: number,               // 兼容别名：未传 inactivityMs 时使用
 *   activeEvidence?: boolean,      // true = 检测到活动迹象（长回合中，未判死）
 *   livenessUnavailable?: boolean, // true = 后台活动源不可读（无活动时如实标注）
 * }} [facts]
 * @returns {string}
 */
export function buildStuckInjectionReminder(facts = {}) {
  const rawName = nonEmptyString(facts?.name) ?? nonEmptyString(facts?.runId) ?? '（未知）'
  const name = escapeStuckText(rawName)
  const inactivityCandidate = facts?.inactivityMs ?? facts?.idleMs
  // 允许 0：刚启动的 run 在时钟测试里也可构造文案。
  const inactivityMs = typeof inactivityCandidate === 'number'
    && Number.isFinite(inactivityCandidate) && inactivityCandidate >= 0
    ? inactivityCandidate
    : 0
  const activeEvidence = facts?.activeEvidence === true
  const status = activeEvidence
    ? '检测到活动迹象，可能处于长回合中，未判死'
    : '无活动迹象，疑似已死'
  // 活动源不可读只影响「无活动」分支的表述：有其它活动证据时不需要这条标注。
  const degraded = !activeEvidence && facts?.livenessUnavailable === true
    ? '（后台活动源不可读，按无活动处理）'
    : ''
  return '[team-preflight] 子代理 ' + name + ' 已 ' + formatMinutes(inactivityMs) + ' 分钟无回执。'
    + status + '。' + degraded
    + '如需处置：send_interrupt 叫停，或 send_message 询问进度。'
}

/**
 * 已安装 watcher 的运行时状态（诊断/测试用）。
 *
 * WeakMap 不阻止 ctx 被回收；同一 ctx 重复安装时以最后一次为准（A-27）。
 * state 上额外挂 `dispose`：重复 install 时用它把上一次的 interval 与监听器
 * 摘干净，避免叠加。
 * @type {WeakMap<object, { runs: Map<string, object>, notified: Set<string>, runKeyById: Map<string, string>, pendingByParent: Map<string, Array<object>>, injectedTotal: { total: number }, dispose?: () => void }>}
 */
const watcherStateByCtx = new WeakMap()

/**
 * 最近安装的 watcher 运行时状态（B2：`noteStuckToolActivity` 的数据源）。
 *
 * 为什么用模块级「最近安装」而不是按 ctx 查：notice.mjs 注入通道拿到的是会话 id，
 * 不是子代理的 run 记录；而宿主同进程只装一个看门狗（apply 单次），取最近安装的
 * 状态即可。dispose 时若最新状态就是自己则清空（避免已卸状态被继续写入）。
 * 多 watcher 测试场景下以最后安装者为准（与 A-27 重复 install「最后一次为准」同口径）。
 * @type {object | undefined}
 */
let latestWatcherState

/**
 * 记录一次子代理工具活动（B2 存活信号；由 notice.mjs 的 post-execute 调用）。
 *
 * 实证②：v-gate 在长回合里轮询日志，session 上可能长时间没有「收场」事件，但工具
 * 一直在跑——工具活动时间戳比 session 事件更接近「还活着」的真相。父会话 / 未知
 * 会话 id 在 runKeyById 里查不到 → no-op（返回 false），绝不新建记录。
 *
 * @param {unknown} sessionId 子代理 session id（subagent/start 的 info.id）
 * @returns {boolean} 是否命中一条在跑的 run
 */
export function noteStuckToolActivity(sessionId) {
  try {
    const state = latestWatcherState
    if (state === undefined) return false
    const id = nonEmptyString(sessionId)
    if (id === undefined) return false
    const runKey = state.runKeyById.get(id)
    if (runKey === undefined) return false
    const record = state.runs.get(runKey)
    if (record === undefined) return false
    record.lastToolActivityAt = state.clock()
    return true
  } catch {
    return false
  }
}

/**
 * 取走某父会话待注入的「无回执」提醒（B2；由 notice.mjs 的 post-execute 调用）。
 *
 * 检测在定时器 tick（本模块），注入在父会话下一次 post-execute（notice.mjs 既有
 * 通道）——与 completion.mjs / notice.mjs 的「事件记账、post-execute 注入」同一
 * 两段式设计。只消费传入 ctx 上 watcher 的队列；ctx 不匹配 / 无队列 → 返回 []。
 *
 * @param {object} ctx cordis context（与 installStuckWatcher 同一个）
 * @param {unknown} parentSessionId 当前执行工具的会话 id（父会话才命中）
 * @returns {string[]} 待注入文案（已按 run 去重；调用方负责包 <system-reminder>）
 */
export function drainStuckNotices(ctx, parentSessionId) {
  try {
    const state = watcherStateByCtx.get(ctx)
    if (state === undefined) return []
    const key = nonEmptyString(parentSessionId)
    if (key === undefined) return []
    const queue = state.pendingByParent.get(key)
    if (queue === undefined || queue.length === 0) return []
    state.pendingByParent.delete(key)
    return queue.map((entry) => entry.text)
  } catch {
    return []
  }
}

/**
 * 读取某 ctx 上注入通道的诊断计数（测试与诊断用）。
 *
 * 与 stuckWatcherStats 分开：既有断言对 stuckWatcherStats 的形状做了深比较，
 * 新字段必须走独立入口，不能把旧形状改宽。
 * @param {object} ctx
 * @returns {{ pendingParents: number, pendingNotices: number, injectedTotal: number }}
 */
export function stuckInjectionStats(ctx) {
  const state = watcherStateByCtx.get(ctx)
  if (state === undefined) return { pendingParents: 0, pendingNotices: 0, injectedTotal: 0 }
  let pendingNotices = 0
  for (const queue of state.pendingByParent.values()) pendingNotices += queue.length
  return {
    pendingParents: state.pendingByParent.size,
    pendingNotices,
    injectedTotal: state.injectedTotal.total,
  }
}

/**
 * A-27：把 ctx 上已有的 watcher 卸掉（重复 install 的幂等守卫）。
 *
 * 为什么必须有这一步：`installStuckWatcher` 每调一次就 `ctx.on(...)` 三个监听器
 * 并起一个 `setInterval`。旧实现只在 WeakMap 里覆盖 state，**不摘旧的**
 * —— 重复 install（热重载 / 宿主重放 apply / 测试误调两次）会让监听器与
 * 定时器各叠加一份：提示条数翻倍、每次 tick 的检查次数翻倍、旧 state 的
 * runs 变成无主记录永不回收。
 *
 * 正常路径只 install 一次，所以这条守卫对既有行为零影响（43.7 的
 * 「卸载摘三个监听器」仍成立）。
 *
 * @param {object} ctx
 * @returns {boolean} 是否真的卸掉了一个旧 watcher
 */
function disposeExistingWatcher(ctx) {
  let previous
  try { previous = watcherStateByCtx.get(ctx) } catch { return false }
  if (previous === undefined || typeof previous.dispose !== 'function') return false
  try { previous.dispose() } catch { /* 旧 watcher 清理失败不影响新装 */ }
  return true
}

/**
 * 读取某 ctx 上 watcher 的记录数量（测试与诊断用）。
 *
 * 生产代码不依赖该值；它只把 runs/notified/runKeyById 的规模暴露给测试，
 * 让「孤儿回收后 runs.size 归零」这类生命周期行为可被直接断言，而不是靠
 * 间接的提示次数猜测。
 * @param {object} ctx
 * @returns {{ runs: number, notified: number, runKeyById: number }}
 */
export function stuckWatcherStats(ctx) {
  const state = watcherStateByCtx.get(ctx)
  if (state === undefined) return { runs: 0, notified: 0, runKeyById: 0 }
  return {
    runs: state.runs.size,
    notified: state.notified.size,
    runKeyById: state.runKeyById.size,
  }
}

/**
 * 安装子代理卡死只读提示。
 *
 * @param {object} ctx cordis context
 * @param {{
 *   enabled?: boolean,
 *   stuckIdleMs?: number,
 *   stuckRunMs?: number,
 *   stuckCheckMs?: number,
 *   orphanRunMs?: number,
 *   stuckInjectEnabled?: boolean,
 *   stuckInjectRepeatMs?: number,
 *   stuckActivityProbe?: (record: object, now: number) => number | { lastActivityAt?: number } | null,
 *   now?: () => number,
 *   setInterval?: (fn: () => void, ms: number) => unknown,
 *   clearInterval?: (timer: unknown) => void,
 * }} [config]
 * @returns {() => void} 卸载函数（调用方必须接线到 ctx.effect）
 */
export function installStuckWatcher(ctx, config = {}) {
  // A-27（P3）：install 必须幂等 —— 先把同一 ctx 上的旧 watcher 卸干净再装。
  // 不做这一步时，重复 install 会叠加 interval 与三份监听器（详见
  // disposeExistingWatcher 的注释）。放在 enabled 判断之前：显式 enabled:false
  // 的语义是「本插件不要看门狗」，旧 watcher 同样必须停掉。
  disposeExistingWatcher(ctx)

  // enabled 默认 true；只有显式 false 才关闭（与 gate.mjs / todo-gate.mjs 同口径）。
  if (config?.enabled === false) return () => {}

  // FIX18：stuckIdleMs 是主配置；stuckRunMs 是向后兼容别名（只在 stuckIdleMs
  // 未配置时生效）。非法值视同「未配置」，继续尝试别名 / 默认值；两者都配时
  // 以 stuckIdleMs 为准。
  const configuredIdleMs = timeConfigOr(config?.stuckIdleMs, undefined)
  const legacyRunMs = timeConfigOr(config?.stuckRunMs, undefined)
  const stuckIdleMs = configuredIdleMs ?? legacyRunMs ?? DEFAULT_STUCK_IDLE_MS
  const stuckCheckMs = timeConfigOr(config?.stuckCheckMs, DEFAULT_STUCK_CHECK_MS)
  // orphanRunMs 默认 0 = 自动取 stuckIdleMs * 2；显式值同样受时间配置上界约束。
  //
  // FIX19（R4 / L1-B P2-1）：**不要**把默认值夹到 MAX_TIMER_DELAY_MS。
  // orphanRunMs 只参与 idleMs 比较、从不传给 setInterval，没有定时器溢出
  // 风险；一旦夹到 MAX，当 stuckIdleMs > MAX/2（如 2^31-1）时
  // defaultOrphanRunMs <= stuckIdleMs，孤儿回收会抢在提示之前（探针
  // warns=0 runs=0）。不夹才是正确语义。
  const defaultOrphanRunMs = stuckIdleMs * ORPHAN_RUN_FACTOR
  const configuredOrphanRunMs = timeConfigOr(config?.orphanRunMs, defaultOrphanRunMs)
  // FIX19：配置期校正 —— orphanRunMs 必须**严格大于** stuckIdleMs。
  // 「孤儿回收」清的是 end 丢失的记录，晚一个检查周期没有副作用；而提示是
  // 看门狗唯一的用户可见产出，两者阈值相等/倒挂时旧实现会让提示永远不到达
  // （L1-B 探针：warns=0 runs=0）。这里显式提到默认的 2 倍并 warnOnce，
  // 让错误配置可诊断，而不是静默接受一个功能失效的配置。
  let orphanRunMs = configuredOrphanRunMs
  if (orphanRunMs <= stuckIdleMs) {
    orphanRunMs = defaultOrphanRunMs
    warnOnce(ctx, 'stuck:config:orphan-run-ms',
      '[team-preflight] orphanRunMs=' + configuredOrphanRunMs + 'ms 必须大于 stuckIdleMs=' + stuckIdleMs
      + 'ms；已校正为 ' + orphanRunMs + 'ms（stuckIdleMs × 2），保证先提示、后回收。')
  }
  // B2：注入通道配置。阈值沿用 stuckIdleMs（同一「无回执」口径，默认 10 分钟可配）；
  // 节流默认 30 分钟，受与所有时间配置相同的 [1, 2^31-1] 上界约束。
  const injectEnabled = config?.stuckInjectEnabled !== false
  const injectRepeatMs = timeConfigOr(config?.stuckInjectRepeatMs, DEFAULT_STUCK_INJECT_REPEAT_MS)
  const activityProbe = typeof config?.stuckActivityProbe === 'function' ? config.stuckActivityProbe : undefined
  const now = typeof config?.now === 'function' ? config.now : () => Date.now()
  const setIntervalFn = typeof config?.setInterval === 'function' ? config.setInterval : setInterval
  const clearIntervalFn = typeof config?.clearInterval === 'function' ? config.clearInterval : clearInterval

  /** 当前在跑的子代理记录：Map<runKey, { runKey, parentSessionId, name, runId, id, startedAt, lastProgressAt }>。 */
  const runs = new Map()
  /** 已提示过的 runKey（每 run 只提示一次；end / 孤儿回收时清理）。 */
  const notified = new Set()
  /** id ↔ runKey 辅助索引：兼容只有 id 没有 runId 的旧宿主 end 事件。 */
  const runKeyById = new Map()
  /** 无 runId / id 的 start 的自增序号（仅用于区分 run）。 */
  let anonymousSeq = 0
  /**
   * parentSessionId → 待注入的「无回执」提醒队列（B2）。
   *
   * 检测在 tick（本模块），注入在父会话下一次 post-execute（notice.mjs 既有通道，
   * 与 completion.mjs 同款两段式）。条目带 runKey：end 到达时能摘掉已失效提醒，
   * 避免「子代理刚正常结束却收到疑似死亡提醒」。
   */
  const pendingByParent = new Map()
  /** 累计排队注入条数（诊断用；独立对象，避免把 stuckWatcherStats 的形状改宽）。 */
  const injectedTotal = { total: 0 }
  /** 单个父会话的待注入上限（防无界增长；超出丢最旧）。 */
  const MAX_PENDING_PER_PARENT = 8
  /** 待注入父会话表上限（FIFO；正常并发远小于该值）。 */
  const MAX_PENDING_PARENTS = 64

  // A-27：state 上挂 dispose，供下一次 install 的幂等守卫调用（见 disposeExistingWatcher）。
  const state = {
    runs,
    notified,
    runKeyById,
    pendingByParent,
    injectedTotal,
    clock: now,
    injectEnabled,
    injectRepeatMs,
    activityProbe,
    dispose: undefined,
  }
  try {
    watcherStateByCtx.set(ctx, state)
    latestWatcherState = state
  } catch { /* ctx 非对象：诊断入口自然为空 */ }

  const disposers = []
  const listen = (event, listener) => {
    const off = ctx.on?.(event, listener)
    if (typeof off === 'function') disposers.push(off)
  }

  /**
   * 把一条「无回执」提醒排进父会话待注入队列（B2）。
   *
   * 上限策略：单父会话最多 8 条（超出丢最旧）、父会话表最多 64（FIFO）——
   * 与 W4-25 / Issue#2 的状态表同族，防长时间运行无界增长。
   * @param {string} parentSessionId
   * @param {object} record run 记录
   * @param {string} text buildStuckInjectionReminder 的产物
   */
  const enqueueStuckNotice = (parentSessionId, record, text) => {
    let queue = pendingByParent.get(parentSessionId)
    if (queue === undefined) {
      while (pendingByParent.size >= MAX_PENDING_PARENTS) {
        const oldest = pendingByParent.keys().next()
        if (oldest.done === true) break
        pendingByParent.delete(oldest.value)
      }
      queue = []
      pendingByParent.set(parentSessionId, queue)
    }
    queue.push({ runKey: record.runKey, text })
    while (queue.length > MAX_PENDING_PER_PARENT) queue.shift()
    injectedTotal.total += 1
  }

  /**
   * 从待注入队列里摘掉某 run 的提醒（子代理已正常 end：死亡提醒失效）。
   * @param {string} parentSessionId
   * @param {string} runKey
   */
  const dropStuckNoticesOfRun = (parentSessionId, runKey) => {
    const queue = pendingByParent.get(parentSessionId)
    if (queue === undefined) return
    const kept = queue.filter((entry) => entry.runKey !== runKey)
    if (kept.length === 0) pendingByParent.delete(parentSessionId)
    else pendingByParent.set(parentSessionId, kept)
  }

  /**
   * 记录一次 subagent/start。
   *
   * 同一 runKey 重复 start 不重置计时（保留最早开始时间），避免重复事件把
   * 已经到阈值的 run 又拖回未到期。
   * @param {object} info 宿主 runInfo：{ runId, parentSessionId, name, id, ... }
   */
  const onStart = (info) => {
    try {
      const parentSessionId = nonEmptyString(info?.parentSessionId)
      // 没有 parentSessionId 就无法归因到任何会话；不记录（不产生错误提示）。
      if (parentSessionId === undefined) return
      const runId = nonEmptyString(info?.runId)
      const id = nonEmptyString(info?.id)
      let runKey
      if (runId !== undefined) runKey = 'r:' + runId
      else if (id !== undefined) runKey = 'i:' + id
      else {
        anonymousSeq += 1
        runKey = 'a:' + anonymousSeq
      }
      if (runs.has(runKey)) return
      const name = nonEmptyString(info?.name)
      const startedAt = now()
      runs.set(runKey, {
        runKey,
        parentSessionId,
        name: name ?? runId ?? id ?? '',
        runId,
        id,
        startedAt,
        // FIX18：初始化时 lastProgressAt = startedAt —— 尚无事件时从启动算起。
        lastProgressAt: startedAt,
        // B2：工具活动时间戳（notice 的 post-execute 在子代理执行工具时回填）。
        // undefined = 尚未观测到工具活动；判死时只作存活证据，不参与「无回执」计时。
        lastToolActivityAt: undefined,
      })
      if (id !== undefined) runKeyById.set(id, runKey)
    } catch { /* 生命周期统计失败不影响主流程 */ }
  }

  /**
   * 记录一次 subagent/end：删除记录并清掉「已提示」标记。
   *
   * FIX17 §6.3：runId / id 都缺失的匿名 start 无法反查，按 FIFO 删除最早的
   * 一条匿名记录（Map 的插入顺序天然是 FIFO）。非匿名记录不受影响。
   * @param {object} info
   */
  const onEnd = (info) => {
    try {
      const runId = nonEmptyString(info?.runId)
      const id = nonEmptyString(info?.id)
      let runKey
      if (runId !== undefined) runKey = 'r:' + runId
      else if (id !== undefined) runKey = runKeyById.get(id)
      else {
        for (const [key, record] of runs) {
          if (record.runId === undefined && record.id === undefined) {
            runKey = key
            break
          }
        }
      }
      if (runKey === undefined || !runs.has(runKey)) return
      const record = runs.get(runKey)
      runs.delete(runKey)
      notified.delete(runKey)
      // B2：子代理已正常结束 → 它名下排队的「无回执」提醒作废（不注入过期死亡判定）。
      if (record !== undefined) dropStuckNoticesOfRun(record.parentSessionId, runKey)
      if (record?.id !== undefined && runKeyById.get(record.id) === runKey) runKeyById.delete(record.id)
    } catch { /* 同上 */ }
  }

  /**
   * 刷新「最后进展时间」：子代理 session 上任意 session/event 都算有进展。
   *
   * FIX18：只认事件、不解析内容 —— 无论是 assistant 文本、工具调用还是其它
   * 会话事件，只要能收到就说明子代理没有「既不输出也不运行」。
   * 必须复用 runKeyById（id → runKey）；其它 session 的事件不影响本 run。
   * 任何异常都吞掉，绝不影响 start/end/判定主流程。
   * @param {object} session session/event 第一个参数（session 对象，含 id）
   * @param {object} event   session/event 第二个参数
   */
  const onSessionEvent = (session, event) => {
    try {
      // 兼容真实 Cordis（session 对象）与测试/旧宿主（event.sessionId）。
      const sid = session?.id ?? session?.sessionId ?? event?.sessionId
      if (sid === undefined) return
      const runKey = runKeyById.get(String(sid))
      if (runKey === undefined) return
      const record = runs.get(runKey)
      if (record === undefined) return
      record.lastProgressAt = now()
    } catch { /* 进展统计失败不影响主流程 */ }
  }

  /**
   * 读取存活证据（B2 判死口径）：合并 session 事件、工具活动与可选的宿主活动源。
   *
   * 证据源优先级（取最新时刻）：
   *   ① lastProgressAt —— session/event（FIX18 既有）；
   *   ② lastToolActivityAt —— noteStuckToolActivity 回填（notice 的 post-execute）；
   *   ③ stuckActivityProbe —— 宿主若能定位后台 job 日志，返回 mtime / { lastActivityAt }。
   * 读不到 ③ 时 livenessUnavailable=true（文案如实标注），但**不**因此跳过判死：
   * 活动源不可读只是「无法确认」，按无活动处理——默认不判死会把真死也吞掉。
   *
   * @param {object} record run 记录
   * @param {number} current 当前时刻
   * @returns {{ lastActivityAt: number, livenessUnavailable: boolean }}
   */
  const livenessOf = (record, current) => {
    let lastActivityAt = record.lastProgressAt
    if (typeof record.lastToolActivityAt === 'number' && Number.isFinite(record.lastToolActivityAt)
      && record.lastToolActivityAt > lastActivityAt) {
      lastActivityAt = record.lastToolActivityAt
    }
    let livenessUnavailable = false
    if (activityProbe !== undefined) {
      try {
        const probed = activityProbe(record, current)
        let probedAt
        if (typeof probed === 'number' && Number.isFinite(probed)) {
          probedAt = probed
        } else if (probed !== null && typeof probed === 'object'
          && typeof probed.lastActivityAt === 'number' && Number.isFinite(probed.lastActivityAt)) {
          probedAt = probed.lastActivityAt
        } else {
          // null / undefined / 不可解析形态 → 活动源不可读。
          livenessUnavailable = true
        }
        if (probedAt !== undefined && probedAt > lastActivityAt) lastActivityAt = probedAt
      } catch {
        livenessUnavailable = true
      }
    }
    return { lastActivityAt, livenessUnavailable }
  }

  /**
   * 周期检查：对每个到阈值且尚未提示的 run 先触发一次提示，再回收 end
   * 丢失的孤儿记录。单条记录异常不打断其它记录，也不杀死 timer。
   *
   * B2 起同一 tick 还负责「无回执」注入的检测段：到阈值且不在节流期的 run
   * 把一条提醒排进父会话队列（下一次 post-execute 由 notice.mjs 注入）。
   * 检测与注入分离的理由见文件头「提示通道」段。
   *
   * FIX19（R4 / L1-B P2-1）：**先提示、后回收**。旧顺序（先回收、后提示）
   * 在 orphan 阈值 <= 提示阈值时会让提示永远不到达：idle 先满足回收判定，
   * 记录被删后 `continue`，提示分支根本没机会执行（L1-B 探针 warns=0 runs=0）。
   * 提示是看门狗唯一的用户可见产出，必须优先；回收清的是「end 丢失」的
   * 记录，晚一个检查周期没有副作用，语义不变（到达 orphanRunMs 仍一定清掉）。
   */
  const check = () => {
    let current
    try {
      current = now()
    } catch {
      return
    }
    for (const [runKey, record] of [...runs]) {
      try {
        const elapsedMs = current - record.startedAt
        if (!Number.isFinite(elapsedMs)) continue
        // FIX18：判定只看「无进展时长」——正常工作但跑得久的 run 不提示。
        const idleMs = current - record.lastProgressAt
        if (!Number.isFinite(idleMs)) continue
        // FIX19：提示判断在回收之前；notified 去重保留（每 run 只提示一次）。
        // 即使一次检查同时跨过两个阈值（检查间隔 > 阈值差），也先提示再回收。
        if (!notified.has(record.runKey) && idleMs >= stuckIdleMs) {
          notified.add(record.runKey)
          // FIX18 可选状态措辞（防御性，不参与判定）：能安全取到就写进文案，
          // 取不到就不写；任何异常都不影响提示本身。
          let statusText
          if (record.id !== undefined) {
            try {
              // 走 ctx.get 而不是 ctx.agents：agents 是可选服务，直接属性访问在
              // 未 inject 时会抛错（test-integration §11 的护栏也会拦下）。
              const agents = ctx.get?.('agents')
              const status = agents?.get?.(record.id)?.status
              if (typeof status === 'string' && status !== '') statusText = status
            } catch { statusText = undefined }
          }
          const text = buildStuckReminder({
            name: record.name,
            runId: record.runId,
            elapsedMs,
            idleMs,
            thresholdMs: stuckIdleMs,
            status: statusText,
          })
          // FIX16 的历史通道保留：宿主日志只用于排障，不是模型可见通道（B2 新增
          // 注入段见下方；两条通道并存，互不替代）。
          // key 带上 startedAt：同一 runId 结束后重新开始时是新 run，不能被旧 key 去重吞掉。
          warnOnce(ctx, 'stuck:' + record.runKey + ':' + record.startedAt, '[team-preflight] ' + text)
        }
        // ── B2：注入通道检测段 ──
        // 阈值与 warnOnce 同一 stuckIdleMs（「无回执」口径，默认 10 分钟可配）；
        // 节流卡在注入排队的间隔上（默认 30 分钟/run），防长跑工位每次检查都排队。
        if (injectEnabled && idleMs >= stuckIdleMs) {
          const lastInjectedAt = record.lastInjectedAt
          if (lastInjectedAt === undefined || current - lastInjectedAt >= injectRepeatMs) {
            const { lastActivityAt, livenessUnavailable } = livenessOf(record, current)
            // 判死口径（实证②：v-gate 长回合轮询日志被误判「超 57 分钟疑似已死」）：
            // 判死前先看存活证据。有活动迹象（最近 stuckIdleMs 内有事件/工具活动/
            // 宿主活动源）→ 只报「已 N 分钟无回执」不判死；无活动 → 疑似已死。
            const activeEvidence = current - lastActivityAt < stuckIdleMs
            const text = buildStuckInjectionReminder({
              name: record.name,
              runId: record.runId,
              inactivityMs: idleMs,
              activeEvidence,
              livenessUnavailable,
            })
            // 先记节流时间再排队：即使队列因上限被挤掉，也不会在同一次检查里重复排。
            record.lastInjectedAt = current
            enqueueStuckNotice(record.parentSessionId, record, text)
          }
        }
        // FIX17 §6.2（FIX18 改基）：end 丢失的孤儿记录无进展达到 orphanRunMs
        // → 回收记录、id 索引与「已提示」标记。配置期已保证 orphanRunMs >
        // stuckIdleMs，因此每个 run 至少有一次提示机会；同一次检查内若同时
        // 跨过两个阈值，上一段会先提示、这里再回收 —— 回收语义不变。
        if (idleMs >= orphanRunMs) {
          runs.delete(runKey)
          notified.delete(runKey)
          if (record?.id !== undefined && runKeyById.get(record.id) === runKey) runKeyById.delete(record.id)
        }
      } catch { /* 单条提示失败不影响其它 run */ }
    }
  }

  listen('subagent/start', onStart)
  listen('subagent/end', onEnd)
  listen('session/event', onSessionEvent)

  let timer
  try {
    timer = setIntervalFn(check, stuckCheckMs)
    // 行内注释：卸载会 clearInterval；unref 只为避免看门狗单独吊住进程（测试/短生命周期宿主）。
    timer?.unref?.()
  } catch {
    timer = undefined
  }

  // ── 卸载清理 ──
  // 必须清 timer + 三个集合 + 诊断映射，避免插件禁用/重载后残留记录或重复提示。
  //
  // A-27：本函数自身也必须幂等 —— 它既由调用方（ctx.effect）调，也可能由下一次
  // install 的 disposeExistingWatcher 调；重复执行必须只生效一次（否则第二次
  // clearInterval 会对已清的 timer 再调一次，off 会对已摘的监听器再调一次）。
  let disposed = false
  const dispose = () => {
    if (disposed) return
    disposed = true
    if (timer !== undefined) {
      try { clearIntervalFn(timer) } catch { /* timer 已随宿主销毁时忽略 */ }
      timer = undefined
    }
    for (const off of disposers.splice(0)) {
      try { off() } catch { /* 监听器已随 ctx 销毁时忽略 */ }
    }
    runs.clear()
    notified.clear()
    runKeyById.clear()
    // B2：未注入的排队提醒随 watcher 一起丢弃；activity 数据源若指向自己则摘掉。
    pendingByParent.clear()
    if (latestWatcherState === state) latestWatcherState = undefined
    if (watcherStateByCtx.get(ctx) === state) watcherStateByCtx.delete(ctx)
  }
  // A-27：把 dispose 挂到 state 上，下一次 install 的守卫才能找到它。
  state.dispose = dispose
  return dispose
}
