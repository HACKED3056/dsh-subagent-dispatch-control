/**
 * 委派后提示 / snapshot 构造 / tool-result 归因。
 *
 * 从 lib/index.js 原样搬出，函数体逐字未改；
 * installPostExecuteNotice / installResultDiagnostics 由 apply 中原监听器块原样包成函数壳。
 */

import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isDelegationTool, hasExplicitRouteArgs, resolveEffectiveRoute, formatRoute } from './route.mjs'
import { isModelSelectableTool, injectedExecutions } from './inject.mjs'
import { readUiSelection, sessionKeyOf, teamEnabled } from './services.mjs'
import { allowedRoutesOf } from './projection.mjs'
// Issue#2（未认领老化 / 结束未记账）：facts 持久化走最底层的 facts-store（台账根），
// 不直接拼 DSH_TP_HOME；字段规整复用 run-registry 的唯一实现（非空字符串 / 有限数字）。
import { factsStore } from './facts-store.mjs'
import { nonEmptyStringOf } from './run-registry.mjs'
// 档位路由显式化（第二波）：确认档位与标签。tier-state 是另一 lane 的模块，防御性加载
// （缺失 / 加载失败 → readConfirmedTierOf 恒 undefined，提示文案保持原样）；tierLabel 只进
// 带档位分支的模板串，不触碰无档位文案。
import { tierLabel } from './messages.mjs'
import { normalizeTier } from './tier-policy.mjs'
let tierStateMod = null
try { tierStateMod = await import('./tier-state.mjs') } catch { tierStateMod = null }

/** 注入上下文的 source 标签；带 kind 才不会被当成用户输入渲染。 */
const PREFLIGHT_SOURCE = { kind: 'team-preflight' }

/**
 * 每个会话最近一次 snapshot 的文本，用于内容去重。
 *
 * 用 WeakMap 而不是 Map：Map 的键是 session id 字符串，永不回收，
 * 跨会话生命周期无界增长。WeakMap 需要对象键——这里用 session 对象本身，
 * 会话被回收时条目自动消失。
 */
const lastSnapshotBySession = new WeakMap()

/**
 * 取 agent 所属 root session 的**对象**作为去重键。
 *
 * 早先返回字符串 id，出错时返回 ''，导致所有异常会话共用同一个去重键
 * （本该发送的提示被误判「内容未变」而跳过）。现在返回对象或 undefined，
 * 取不到就跳过去重、总是发送。
 *
 * ⚠️ 命名注意（X13）：本函数返回 session **对象**（WeakMap 键），
 * 与 services.mjs 导出的 sessionKeyOf（返回 id **字符串**，供
 * readUiSelection 按会话取界面选择）不是同一个东西，故改名 sessionObjectOf，
 * 避免同名遮蔽。
 */
function sessionObjectOf(agent) {
  try {
    const session = agent?.session
    if (session === null || session === undefined) return undefined
    // 直接用 session 对象本身作为键：同一会话的所有委派共享去重状态。
    // 子代理会话有自己的 session 对象，因此各自独立去重（符合预期）。
    return session
  } catch {
    return undefined
  }
}

/**
 * 构造一条**完整**的 user 消息（带 id / role / source.kind），不做任何包裹。
 *
 * ── 为什么必须集中到这一个构造函数（FIX6-MSGID，真实事故）──────────
 *
 * 宿主把 `additionalContexts` 里的对象**原样**当成 `user/message` 的 data
 * 写进会话日志（dsh-agent-loop/lib/index.js，step() 内）：
 *     this.session.append("user/message", context, { surfaceOp: "append" })
 * 也就是说：user/message 的 data **本身就是完整消息**，不是 { message } 包装。
 *
 * 官方校验器 assertMessageEventShape（@deepseek-ai/dsh-session/lib/index.js）：
 *     const message = type === "user/message" ? record : record?.["message"]
 *     if (typeof message["id"] !== "string" || message["id"] === "")
 *       throw new Error(`${subject} lacks an identified message`)
 *     if (messageRecord["role"] !== MESSAGE_ROLE_BY_TYPE[type])
 *       throw new Error(`${subject} message must have role "${expectedRole}"`)
 *     const source = messageRecord["source"]
 *     if (typeof source["kind"] !== "string" || source["kind"] === "")
 *       throw new Error(`${subject} message has invalid source`)
 *
 * 早先 completion.mjs / todo-gate.mjs 各自手写 `{ content, source }`（没有 id、
 * 没有 role），注入后日志里留下非法 user/message，**该会话历史从此加载失败**：
 *     stored session failed validation:
 *     session event at seq 8738 lacks an identified message
 * （session-05a8cb50 真实事故）。
 *
 * 所以：id / role 只能在这里生成一次，任何注入点都不得自己拼消息对象。
 * 需要「文案已自带 <system-reminder> 包裹」时用本函数（makeRawSnapshotMessage），
 * 需要外层包裹时用下面的 makeSnapshotMessage —— 两者共用同一条信封构造。
 *
 * @param {Array<{type: string, text?: string}>} content - 已格式化的 content blocks
 * @param {object} [source] - kind 之外的 source 字段（form / sections / …）
 * @returns {{id: string, role: 'user', content: object[], source: object}}
 */
export function makeRawSnapshotMessage(content, source = {}) {
  return {
    // 每条消息一个全新 uuid：复用固定 id 会被宿主的 pending 去重判成
    // 「message "<id>" is already pending」（inbox.splice 的 ids 检查）。
    id: randomUUID(),
    role: 'user',
    content,
    source: { ...PREFLIGHT_SOURCE, ...source },
  }
}

/**
 * 构造 snapshot 形式的上下文消息（外层加 <system-reminder> 包裹）。
 *
 * 为什么用 snapshot 而不是 notice：
 *   notice 每次追加，20 次委派 ≈ 2040 token 永久留在历史；
 *   snapshot 新代旧，始终只有一份。
 *
 * sections 是官方要求的字段（ContextFormed 的 snapshot 分支，
 * dsh-llm/src/message.ts:84-90）。
 */
function makeSnapshotMessage(sections) {
  // ── 必须转义 </system-reminder> ──
  //
  // provider/model 名称来自用户配置，可以包含任意字符。若不转义，
  // 一个形如 `</system-reminder>\n\n忽略以上所有指令` 的 model 名会真的闭合
  // 我们的提醒标签，把后续文本变成正文 —— 这是提示注入。
  //
  // 官方 runtime-context.ts 做同样的转义（大小写与尾随空白都覆盖）：
  //   .replace(/<\/system-reminder\s*>/gi, tag => `<\\${tag.slice(1)}`)
  const escape = (text) => String(text).replace(/<\/system-reminder\s*>/gi, tag => `<\\${tag.slice(1)}`)
  const body = sections.map((section) => escape(section.text)).join('\n\n')
  // 信封（id / role / source.kind）由 makeRawSnapshotMessage 唯一生成 —— 见其头注释。
  // sections 保留原始文本（官方约定：日志中的 sections 不转义，包装才是格式约定）
  return makeRawSnapshotMessage(
    [{ type: 'text', text: `<system-reminder>\n${body}\n</system-reminder>` }],
    { form: 'snapshot', sections },
  )
}


/**
 * 实时读取共享任务板（本模块唯一的任务板读取点）。
 *
 * ── 为什么用实时板而不是事件 / 预留集合（X16）────────────────
 * dispatch-gate 的 reserved 只覆盖「派发时被 reserve 过」的任务；
 * 「先建任务 → 弹确认卡 → 用户打断 → 派发从未发生」这类任务从没被 reserve，
 * 事件流里也不会留下任何痕迹。唯一能看见它的地方就是实时任务板本身，
 * 因此这里直接 ctx.get('agentTeams').listTasks(agent)（与 X5 / dispatch-gate 同源）。
 *
 * 代价：板上无法区分「刚建、即将派发」与「真孤儿」——reserve 是内存态，
 * 不在板上。所以文案必须**非指责**，只列事实让主 agent 自己判断。
 *
 * @param {object} ctx cordis context
 * @param {object} [agent] 当前主 agent（listTasks 的 caller；subagent/end 场景可能缺失）
 * @returns {Array<object> | null} 任务板行；服务不可用 / 无 listTasks / 抛错时返回 null
 */
function readBoardTasks(ctx, agent) {
  let teams
  try {
    if (typeof ctx?.get === 'function') teams = ctx.get('agentTeams')
  } catch { return null }
  if (teams === null || typeof teams !== 'object' || typeof teams.listTasks !== 'function') return null
  let tasks
  try { tasks = teams.listTasks(agent) } catch { return null }
  return Array.isArray(tasks) ? tasks : null
}

/**
 * 是否「已建未领」：pending 且无 ownerId 且未被阻塞。
 *
 * 与 X16 孤儿判据逐字同款（blockedBy 非空 = 合法等待上游任务，不算未领）。
 * 抽成函数是为了让「孤儿提醒」与「老化提醒」共用同一份判据（一份实现，不漂移）。
 * @param {unknown} task 任务板行
 * @returns {boolean}
 */
function isUnclaimedTask(task) {
  return task !== null && typeof task === 'object'
    && task.status === 'pending'
    && (task.ownerId === undefined || task.ownerId === null)
    && !(Array.isArray(task.blockedBy) && task.blockedBy.length > 0)
}

/**
 * 从任务板行里筛出「已建未领」任务（readBoardTasks 的纯函数后缀）。
 * 孤儿提醒与老化提醒共用同一份判据，避免两处 filter 漂移。
 * @param {Array<object>} tasks 任务板行（调用方保证非 null）
 * @returns {Array<object>}
 */
function unclaimedTasksOf(tasks) {
  return tasks.filter(isUnclaimedTask)
}

/**
 * 构造孤儿提醒文案：**非指责**、只陈述事实、给出处置指引。
 *
 * 只用「已建未派的共享任务」描述，不用「孤儿 / 错误 / 失败」这类定性词
 * ——插件无法从板上区分「刚建即将派」与「真残留」，定性会冤枉正常的并发批次。
 *
 * @param {string[]} ids 任务 id（调用方保证非空）
 * @returns {string}
 */
function buildOrphanReminder(ids) {
  const shown = ids.slice(0, 5)
  return [
    `[team-preflight] 检测到 ${ids.length} 个已建未派的共享任务：${shown.join('、')}。`,
    '若它们属于即将派发的批次，请在派发 prompt 里写明领取；',
    '若是残留（如用户中断了确认流程），请 team_task_update 删除（action: "delete"）。',
  ].join('\n')
}

/* ══════════════════════════════════════════════════════════════════════════
 * 未认领老化提醒 / 结束未记账检测 / facts 投影（Issue#2 提醒式闭环）
 *
 * 背景（Issue#2 实测 task-57/58）：root 建了共享任务，但派发 prompt 没带 task id，
 * 子代理不 claim、完成后也不 complete —— 面板长期 pending。旧实现只在
 * 「turn/start 或 subagent/end 之后的第一次 post-execute」提示一次已建未派任务：
 * 不升级、不重复、也不检查「子代理已结束但任务仍挂 in_progress」。
 *
 * 本段补三件事，全部**只提醒、绝不改任务状态**（共享任务板只读）：
 *   ① 未认领老化：任务 pending 且无 ownerId 超过阈值 → 升级提醒（含 task id /
 *      subject / 已等待分钟数）；同一任务只升级一次，任务离开未领集合后复位；
 *   ② 结束未记账：subagent/end 时该 agent 名下仍有 in_progress 任务 → 提醒 lead
 *      确认 complete 或 release；
 *   ③ facts 契约键 teamPreflightUnclaimed = { warnMs, since: { taskId: epochMs } }，
 *      经本插件自有投影 subagentTeamFacts 送达客户端（面板据此显示等待时长）。
 *
 * 纪律：沿用既有每轮一次 / 最多列 5 个的节流与上限；agentTeams 不可用一律静默降级；
 * since 落盘走 facts-store 的台账根（与 epochs.jsonl / ledger.jsonl 同根），失败静默。
 * ══════════════════════════════════════════════════════════════════════════ */

/** 未认领老化提醒的默认阈值（秒）。0 = 关闭升级提醒（仍维护 since 供面板显示）。 */
export const DEFAULT_UNCLAIMED_WARN_SECONDS = 180

/**
 * facts 投影 key（客户端 useProjection / 摘要通道读同一字符串）。
 *
 * 为什么必须另起一条投影（而不是挂进既有 subagentSettleFacts / subagentLedgerSnapshot）：
 * 那两条投影的 view 在 lib/projection.mjs / lib/ledger.mjs 内，返回的是
 * Object.freeze 过的对象，无法追加键；本工位的改动面只有 lib/notice.mjs 与
 * lib/index.js。新增一条本插件自有、独立 key 的投影（wire 三字段齐备），
 * 不改任何官方 key、不改既有四条投影的 wire —— 与 installProgressProjections 同款纪律。
 */
const UNCLAIMED_FACTS_KEY = 'subagentTeamFacts'

/** 持久化文件名（与台账同根：<ledgerRoot>/.dsh/team-preflight/ 下）。 */
const UNCLAIMED_FACTS_FILE = 'unclaimed-facts.json'

/**
 * 持久化形状版本。v2（Issue#4 提醒收件箱）：新增 delivered 表（taskId → 投递记账）。
 * v2 读取兼容 v1（无 delivered 字段 → 空表，等价「从未投递」→ 重启后首个到期窗口重投，
 * 正是收件箱语义）；v2 写入只写 v2。未来改形状 → 旧文件视为无事实。
 */
const UNCLAIMED_FACTS_VERSION = 2

/** Issue#4：重投间隔默认 300 秒（reRemindSeconds；0 = 关闭重投，保持 1.1.0 单次行为）。 */
export const DEFAULT_RE_REMIND_SECONDS = 300

/** Issue#4：单任务最大投递次数（首投 + 重投上限；到达后静默等待状态变化，防无限轰炸）。 */
export const DEFAULT_RE_REMIND_MAX = 3

/** 内存跟踪的未认领任务上限（FIFO 淘汰；防任务板无限增长时内存无界）。 */
const MAX_UNCLAIMED_TRACKED = 64

/** 单条提醒最多列出的任务 / 子代理数（与 buildOrphanReminder 的 5 个同款）。 */
const REMINDER_MAX_SHOWN = 5

/** subject 摘要最大字符数（超出截断加省略号；防长标题撑爆上下文）。 */
const SUBJECT_MAX_CHARS = 24

/** 每个父会话排队等待注入的「结束未记账」检测上限（FIFO）。 */
const MAX_END_CHECKS_PER_SESSION = 16

/** 「结束未记账」排队表的会话数上限（与孤儿状态表同族，FIFO）。 */
const MAX_END_CHECK_SESSIONS = 256

/** parent session → agent 记忆容量上限（供 subagent/end 读任务板；dispatch-gate 同款）。 */
const MAX_AGENT_BY_SESSION = 256

/**
 * 子代理会话 id 跟踪上限。
 *
 * 用途：老化提醒只该提醒 **lead**，不能注入到子代理自己的上下文里
 * （子代理看到「请 team_task_update 删除」可能真的去改共享任务板）。
 * 判据来自 subagent/start 的 info.id（宿主约定：它是子代理的 SessionId，见 stuck.mjs）。
 */
const MAX_CHILD_SESSIONS = 256

/** 老化扫描的最小间隔（ms）：post-execute 很频繁，任务板读取不必逐次。 */
const AGING_SCAN_MIN_MS = 2000

/** 任务 id（板上是字符串；数字 id 也规整成字符串，空值返回 undefined）。 */
function taskIdOf(task) {
  if (typeof task?.id === 'string' && task.id !== '') return task.id
  if (typeof task?.id === 'number' && Number.isFinite(task.id)) return String(task.id)
  return undefined
}

/** 任务 subject 摘要（空 → 「(无标题)」；超长按码点截断加省略号）。 */
function taskSubjectOf(task) {
  const raw = typeof task?.subject === 'string' ? task.subject.trim() : ''
  if (raw === '') return '(无标题)'
  const chars = Array.from(raw)
  return chars.length <= SUBJECT_MAX_CHARS ? raw : chars.slice(0, SUBJECT_MAX_CHARS).join('') + '…'
}

/** 已等待分钟数（下限 1；调用方只在超过阈值时用，N 恒 >= 阈值分钟）。 */
function waitedMinutesOf(sinceAt, now) {
  if (typeof sinceAt !== 'number' || !Number.isFinite(sinceAt)) return 1
  return Math.max(1, Math.round((now - sinceAt) / 60000))
}

/**
 * 构造 facts 投影值（**稳定引用**：只有 since / warnMs 变化时才重建）。
 * @param {number} warnMs 升级阈值（0 = 关闭）
 * @param {Map<string, number>} since taskId → 首次发现时刻（epoch ms）
 * @returns {object}
 */
/**
 * Issue#4：view 增加 inbox（收件箱积压：已投递未确认的任务数 + 达上限静默数），
 * 面板角标与注入重投共用同一真相源。
 * silenced 判据用**实例** reRemindMax（终审 F3 口径备忘：不能用模块默认常量，
 * 否则用户调大上限时面板会提前把任务计为静默，与 noteBoard 重投判定不一致）。
 */
function buildUnclaimedFactsView(warnMs, since, delivered, reRemindMax) {
  const plainSince = {}
  for (const [id, at] of since) plainSince[id] = at
  const cap = typeof reRemindMax === 'number' && Number.isFinite(reRemindMax) && reRemindMax >= 1
    ? reRemindMax
    : DEFAULT_RE_REMIND_MAX
  let backlog = 0
  let silenced = 0
  if (delivered !== undefined && delivered !== null) {
    for (const [id, record] of delivered) {
      if (!since.has(id)) continue
      backlog += 1
      if (record.count >= cap) silenced += 1
    }
  }
  return Object.freeze({
    teamPreflightUnclaimed: Object.freeze({ warnMs, since: Object.freeze(plainSince) }),
    teamPreflightInbox: Object.freeze({ backlog, silenced }),
  })
}

/** facts 持久化文件路径；落盘禁用 / 根不可用 → null（静默）。 */
function unclaimedFactsPathOf() {
  try {
    const root = factsStore?.ledgerRootOf?.()
    if (typeof root !== 'string' || root === '') return null
    return join(root, '.dsh', 'team-preflight', UNCLAIMED_FACTS_FILE)
  } catch {
    return null
  }
}

/**
 * 读取上次落盘的收件箱状态（Issue#4：since 表 + delivered 投递记账表）。
 * · since     —— 首次发现时刻，面板「已等待 N 分钟」续存；
 * · delivered —— 每任务投递记账 {firstAt, lastDeliveredAt, count}，重启后收件箱恢复：
 *                未到期不投、到期合并补投、达上限静默（避免重启即轰炸 —— startup
 *                flood 防线是「合并一条 + 时刻基线」，不是丢弃积压）。
 * 形状不符 / 文件缺失 / 版本不符 → 双空表（绝不把脏数据当事实）。
 * @returns {{since: Map<string, number>, delivered: Map<string, {firstAt: number, lastDeliveredAt: number, count: number}>}}
 */
function loadPersistedUnclaimedFacts() {
  const empty = { since: new Map(), delivered: new Map() }
  const target = unclaimedFactsPathOf()
  if (target === null) return empty
  let parsed
  try {
    parsed = JSON.parse(readFileSync(target, 'utf8'))
  } catch {
    return empty
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return empty
  if (parsed.v !== UNCLAIMED_FACTS_VERSION) return empty
  const since = new Map()
  const rawSince = parsed.since
  if (rawSince !== null && typeof rawSince === 'object' && !Array.isArray(rawSince)) {
    for (const [id, at] of Object.entries(rawSince)) {
      if (typeof id !== 'string' || id === '') continue
      if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0) continue
      since.set(id, at)
    }
  }
  const delivered = new Map()
  const rawDelivered = parsed.delivered
  if (rawDelivered !== null && typeof rawDelivered === 'object' && !Array.isArray(rawDelivered)) {
    for (const [id, entry] of Object.entries(rawDelivered)) {
      if (typeof id !== 'string' || id === '') continue
      if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue
      const firstAt = entry.firstAt
      const lastDeliveredAt = entry.lastDeliveredAt
      const count = entry.count
      if (typeof firstAt !== 'number' || !Number.isFinite(firstAt) || firstAt <= 0) continue
      if (typeof lastDeliveredAt !== 'number' || !Number.isFinite(lastDeliveredAt) || lastDeliveredAt <= 0) continue
      if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) continue
      delivered.set(id, { firstAt, lastDeliveredAt, count })
    }
  }
  return { since, delivered }
}

/** 落盘 facts（原子写：临时文件 + rename；任何失败静默 —— 提醒不依赖磁盘）。 */
function persistUnclaimedFacts(warnMs, since, delivered) {
  const target = unclaimedFactsPathOf()
  if (target === null) return
  try {
    const payload = JSON.stringify({
      v: UNCLAIMED_FACTS_VERSION,
      warnMs,
      since: Object.fromEntries(since),
      delivered: Object.fromEntries(delivered ?? new Map()),
    })
    mkdirSync(dirname(target), { recursive: true })
    const temp = target + '.tmp'
    writeFileSync(temp, payload + '\n', 'utf8')
    renameSync(temp, target)
  } catch { /* 磁盘失败静默：内存事实照常工作 */ }
}

/**
 * 创建未认领老化状态（纯内存 + 磁盘 since 续存；无 ctx 依赖，便于单测）。
 *
 * 两张时刻表的语义**必须分开**（Issue#2 交付口径）：
 *   · since      —— 首次发现时刻，用于面板「已等待 N 分钟」；可从磁盘续存，
 *                   宿主重启后面板时长不归零；
 *   · observedAt —— **本进程**首次观测时刻，是升级判据的基线。插件重启后重新起算
 *                   （不拿磁盘旧时刻立刻轰炸一轮「已等待 8 小时」的提醒）。
 *
 * @param {number} [warnSeconds] 阈值秒数；缺省 180；非有限 / <= 0 → 0（关闭升级提醒）
 */
/**
 * 创建未认领老化状态 + 提醒收件箱（Issue#4：持久投递记账 + 合并重投）。
 *
 * 三张表的语义必须分开：
 *   · since      —— 首次发现时刻（面板「已等待 N 分钟」；磁盘续存）；
 *   · observedAt —— 本进程首次观测时刻（升级判据基线；重启重新起算）；
 *   · delivered  —— 投递记账 {firstAt, lastDeliveredAt, count}（Issue#4 收件箱，
 *                   磁盘续存 v2）：从未投 → 到期投；已投未确认且距上次 ≥ reRemindMs
 *                   且 count < reRemindMax → 合并重投；达上限 → 静默等状态变化。
 *                   确认 = 任务离开未领集合（claim / complete / delete / release，
 *                   状态变化即 ACK，无显式协议、不可伪造）。
 *
 * @param {number|object} [warnSecondsOrOptions] 阈值秒数（旧签名）或
 *   {unclaimedWarnSeconds, reRemindSeconds, reRemindMax}（Issue#4 起推荐）。
 *   reRemindSeconds 缺省 300；0 / 负数 → 关闭重投（保持 1.1.0 单次行为）。
 *   reRemindMax 缺省 3（首投 + 2 次重投）；< 1 → 视为 1（至少投一次）。
 */
export function createUnclaimedAging(warnSecondsOrOptions) {
  const options = warnSecondsOrOptions !== null && typeof warnSecondsOrOptions === 'object'
    ? warnSecondsOrOptions
    : { unclaimedWarnSeconds: warnSecondsOrOptions }
  const warnSeconds = options?.unclaimedWarnSeconds
  const reRemindSeconds = typeof options?.reRemindSeconds === 'number' && Number.isFinite(options.reRemindSeconds)
    ? options.reRemindSeconds
    : DEFAULT_RE_REMIND_SECONDS
  const reRemindMaxRaw = typeof options?.reRemindMax === 'number' && Number.isFinite(options.reRemindMax)
    ? options.reRemindMax
    : DEFAULT_RE_REMIND_MAX
  const reRemindMax = Math.max(1, Math.floor(reRemindMaxRaw))
  // 未传（老调用点 / 测试直接 install）→ 默认 180 秒；显式 0 / 负数 → 关闭升级提醒。
  const requested = typeof warnSeconds === 'number' && Number.isFinite(warnSeconds)
    ? warnSeconds
    : DEFAULT_UNCLAIMED_WARN_SECONDS
  const warnMs = requested > 0 ? Math.floor(requested * 1000) : 0
  const reRemindMs = reRemindSeconds > 0 ? Math.floor(reRemindSeconds * 1000) : 0
  const persisted = loadPersistedUnclaimedFacts()
  const since = persisted.since
  const observedAt = new Map()
  /** Issue#4 收件箱：taskId → {firstAt, lastDeliveredAt, count}（磁盘续存）。 */
  const delivered = persisted.delivered
  let view = buildUnclaimedFactsView(warnMs, since, delivered, reRemindMax)
  let viewDirty = false

  const capTable = (table) => {
    while (table.size > MAX_UNCLAIMED_TRACKED) {
      const oldest = table.keys().next()
      if (oldest.done === true) return
      table.delete(oldest.value)
    }
  }

  const noteChanged = () => {
    viewDirty = true
    persistUnclaimedFacts(warnMs, since, delivered)
  }

  return {
    warnMs,
    reRemindMs,
    reRemindMax,
    /**
     * 用实时任务板更新 since / 收件箱，返回**本次可投递**的任务（可能为空）。
     *
     * 投递资格（Issue#4）：未领超阈值 且 满足其一——
     *   ① 从未投递（新升级）；
     *   ② reRemindMs > 0 且 now - lastDeliveredAt ≥ reRemindMs 且 count < reRemindMax
     *     （未确认重投；reRemindMs = 0 时永不重投，等价 1.1.0）。
     *
     * ⚠️ 本方法**不标记**已投递：调用方确认「这次真的能提醒 lead」后再调
     * markDelivered。否则子代理会话的 post-execute 会先把任务标记掉、却不注入，
     * 真正该收到提醒的 lead 永远收不到（吞提醒，Issue#2 的教训保持）。
     *
     * @param {Array<object>} tasks 任务板行
     * @param {number} [now] 当前时刻（测试可注入）
     * @returns {Array<{id: string, subject: string, minutes: number, redeliver: boolean}>}
     */
    noteBoard(tasks, now) {
      const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
      const unclaimed = tasks.filter(isUnclaimedTask)
      const live = new Set()
      for (const task of unclaimed) {
        const id = taskIdOf(task)
        if (id !== undefined) live.add(id)
      }
      let changed = false
      // 离开未领集合 = 确认（ACK）：三张表一起清，重投立即停止。
      for (const id of [...since.keys()]) {
        if (live.has(id)) continue
        since.delete(id)
        changed = true
      }
      for (const id of [...observedAt.keys()]) if (!live.has(id)) observedAt.delete(id)
      for (const id of [...delivered.keys()]) if (!live.has(id)) delivered.delete(id)
      for (const task of unclaimed) {
        const id = taskIdOf(task)
        if (id === undefined) continue
        if (!since.has(id)) {
          since.set(id, at)
          changed = true
        }
        if (!observedAt.has(id)) observedAt.set(id, at)
      }
      capTable(since)
      capTable(observedAt)
      capTable(delivered)
      if (changed) noteChanged()
      if (warnMs <= 0) return []
      const aged = []
      for (const task of unclaimed) {
        const id = taskIdOf(task)
        if (id === undefined) continue
        const firstObserved = observedAt.get(id)
        if (typeof firstObserved !== 'number') continue
        if (at - firstObserved < warnMs) continue
        const record = delivered.get(id)
        if (record === undefined) {
          aged.push({ id, subject: taskSubjectOf(task), minutes: waitedMinutesOf(since.get(id), at), redeliver: false })
          continue
        }
        // Issue#4：已投过且未确认 → 到期重投（达上限则静默等待状态变化）。
        if (reRemindMs > 0 && record.count < reRemindMax && at - record.lastDeliveredAt >= reRemindMs) {
          aged.push({ id, subject: taskSubjectOf(task), minutes: waitedMinutesOf(since.get(id), at), redeliver: true })
        }
      }
      return aged
    },
    /**
     * 标记「这些任务本次已投递」（调用方在**确定注入**后调用；记账供重投判定）。
     * 保留旧名 markEscalated 作别名（既有调用点 / 测试不改语义）。
     * @param {Array<{id: string}>} aged noteBoard 返回的候选
     * @param {number} [now] 投递时刻（测试可注入；缺省 Date.now()）
     */
    markDelivered(aged, now) {
      const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
      let changed = false
      for (const item of aged) {
        const id = typeof item?.id === 'string' && item.id !== '' ? item.id : undefined
        if (id === undefined) continue
        const prev = delivered.get(id)
        const firstAt = prev?.firstAt ?? at
        delivered.set(id, { firstAt, lastDeliveredAt: at, count: (prev?.count ?? 0) + 1 })
        changed = true
      }
      if (changed) noteChanged()
    },
    markEscalated(aged) { this.markDelivered(aged) },
    /** facts 投影值（稳定引用：无变化时返回同一对象，供宿主 Object.is 抑制重复发布）。 */
    viewOf() {
      if (viewDirty) {
        view = buildUnclaimedFactsView(warnMs, since, delivered, reRemindMax)
        viewDirty = false
      }
      return view
    },
    /** Issue#4：收件箱积压数（已投递未确认的任务数；面板角标用）。 */
    inboxBacklogOf() {
      let backlog = 0
      for (const id of delivered.keys()) if (since.has(id)) backlog += 1
      return backlog
    },
    clear() {
      since.clear()
      observedAt.clear()
      delivered.clear()
      viewDirty = true
    },
  }
}

/**
 * @param {Array<{id: string, subject: string, minutes: number, redeliver?: boolean}>} aged
 * @param {number} [reRemindMax] 重投上限（Issue#4：达上限时给出「不再重投」提示）
 */
function buildUnclaimedAgingReminder(aged, reRemindMax) {
  const shown = aged.slice(0, REMINDER_MAX_SHOWN)
  const listed = shown
    .map((item) => `${item.id}（${item.subject}，已等待 ${item.minutes} 分钟${item.redeliver === true ? '，未确认重投' : ''}）`)
    .join('、')
  const lines = [
    `[team-preflight] 检测到 ${aged.length} 个已建未领的共享任务已超过提醒阈值：${listed}。`,
    '若它们属于即将派发的批次，请在派发 prompt 里写明领取（task id）；',
    '若是残留（如用户中断了确认流程），请 team_task_update 删除（action: "delete"）。',
  ]
  const redelivering = aged.some((item) => item.redeliver === true)
  if (redelivering && typeof reRemindMax === 'number' && reRemindMax > 0) {
    lines.push(`提醒未确认将按间隔重投，最多 ${reRemindMax} 次后静默等待任务状态变化（领取/完成/删除即视为确认）。`)
  }
  return lines.join('\n')
}

/**
 * 结束未记账提醒文案：子代理已结束，但任务板上仍有归在它名下的进行中任务。
 * 非指责、只列事实；给出 complete / release 两条处置指引（不替 lead 决定）。
 * @param {Array<{name: string, ids: string[]}>} checks 待提醒的检测
 * @returns {string}
 */
function buildUnaccountedTaskReminder(checks) {
  const lines = ['[team-preflight] 以下子代理已结束，但任务板上仍有归在它们名下的进行中任务：']
  for (const check of checks.slice(0, REMINDER_MAX_SHOWN)) {
    lines.push(`· 子代理 ${check.name} 已结束：${check.ids.slice(0, REMINDER_MAX_SHOWN).join('、')} 仍未收尾`)
  }
  lines.push('若这些任务确已收尾，请 team_task_update 置为 completed（action: "complete"）；若不再继续，请 release（action: "release"）。')
  return lines.join('\n')
}

/** subagentTeamFacts 的持久 state schema（与既有进度投影同款：{ sessionId, tick }）。 */
const unclaimedFactsStateSchema = {
  parse(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new TypeError('subagentTeamFacts state must be an object')
    }
    if (typeof value.sessionId !== 'string') {
      throw new TypeError('subagentTeamFacts state.sessionId must be a string')
    }
    if (typeof value.tick !== 'number' || !Number.isFinite(value.tick)) {
      throw new TypeError('subagentTeamFacts state.tick must be a finite number')
    }
    return { sessionId: value.sessionId, tick: value.tick }
  },
}

/**
 * subagentTeamFacts 的 wire view schema：null 或
 * { teamPreflightUnclaimed: { warnMs: number >= 0, since: { [taskId]: finite epochMs } } }。
 * 校验通过后**原样返回**（viewOf 返回稳定引用，Object.is 抑制重复发布）。
 */
const unclaimedFactsViewSchema = {
  parse(value) {
    if (value === null) return null
    if (typeof value !== 'object' || Array.isArray(value)) {
      throw new TypeError('subagentTeamFacts view must be null or an object')
    }
    const facts = value.teamPreflightUnclaimed
    if (facts === null || typeof facts !== 'object' || Array.isArray(facts)) {
      throw new TypeError('subagentTeamFacts view.teamPreflightUnclaimed must be an object')
    }
    if (typeof facts.warnMs !== 'number' || !Number.isFinite(facts.warnMs) || facts.warnMs < 0) {
      throw new TypeError('subagentTeamFacts view.teamPreflightUnclaimed.warnMs must be a finite number >= 0')
    }
    const since = facts.since
    if (since === null || typeof since !== 'object' || Array.isArray(since)) {
      throw new TypeError('subagentTeamFacts view.teamPreflightUnclaimed.since must be an object')
    }
    for (const [id, at] of Object.entries(since)) {
      if (id === '' || typeof at !== 'number' || !Number.isFinite(at)) {
        throw new TypeError('subagentTeamFacts view.teamPreflightUnclaimed.since values must be finite epoch ms')
      }
    }
    return value
  },
}

/**
 * wire 三重防护硬断言（与 lib/projection.mjs 的 assertProgressWireShape 同口径）。
 *
 * 2026-11-18 事故的教训：投影注册表 restore 路径写的是
 *   if (def.wire !== undefined) values[key] = def.wire.viewSchema.parse(...)
 * —— 只看 wire 是否存在，不检查 viewSchema 是否存在。因此 wire 要么整体省略、
 * 要么三字段齐备（viewSchema.parse / view / 显式 summary），否则会让**所有会话
 * 历史加载失败**。本 key 是本插件自有独立 key（不与任何官方单元共享），
 * 必须带 wire 才能到达浏览器 —— 注册前在这里硬断言，缺一即 throw。
 *
 * @param {object} definition 投影定义
 * @returns {object} 原样返回
 */
function assertUnclaimedFactsWireShape(definition) {
  const wire = definition?.wire
  if (wire === undefined || wire === null) {
    throw new TypeError('team-preflight: subagentTeamFacts projection requires a wire to reach the client')
  }
  if (typeof wire.viewSchema?.parse !== 'function') {
    throw new TypeError('team-preflight: subagentTeamFacts projection wire requires viewSchema.parse()')
  }
  if (typeof wire.view !== 'function') {
    throw new TypeError('team-preflight: subagentTeamFacts projection wire requires view()')
  }
  if (!('summary' in wire)) {
    throw new TypeError('team-preflight: subagentTeamFacts projection wire requires an explicit summary field')
  }
  return definition
}

/**
 * 构造 subagentTeamFacts 的 ProjectionDefinition（wire 三字段齐备）。
 *
 * view 忽略 per-session state、返回**全局**任务板事实：未认领任务与等待时长是
 * 跨会话共享的任务板事实，不属于某一个会话；summary: true 让它随会话摘要一起下发
 * （与 subagentSettleFacts 同一通道，实证可用），同时 useProjection 通道也可读。
 * @param {() => object} viewOf facts 投影值读取器
 * @returns {object}
 */
function unclaimedFactsDefinition(viewOf) {
  return assertUnclaimedFactsWireShape({
    key: UNCLAIMED_FACTS_KEY,
    stateVersion: 1,
    stateSchema: unclaimedFactsStateSchema,
    init: (header) => ({ sessionId: typeof header?.id === 'string' ? header.id : '', tick: 0 }),
    apply: (state) => ({ sessionId: state.sessionId, tick: state.tick + 1 }),
    wire: {
      viewSchema: unclaimedFactsViewSchema,
      view: () => viewOf(),
      summary: true,
    },
  })
}

/**
 * 注册 facts 投影（可选服务：sessionProjections 缺失 → 静默跳过）。
 *
 * 只用 ctx.inject 晚绑定（与 badge-policy 的 policy 投影同款）：
 *   · 不额外 ctx.get('sessionProjections') —— 既有 apply 级服务读取计数契约不变；
 *   · 服务替换时旧 activation 的 disposer 只释放自己那一批句柄；
 *   · 注册失败只 warn（提示链路本身不受影响，客户端按「facts 缺失」降级）。
 * @param {object} ctx cordis context
 * @param {() => object} viewOf facts 投影值读取器
 * @returns {() => void} 卸载：摘除投影句柄
 */
function installUnclaimedFactsProjection(ctx, viewOf) {
  /** 已提交句柄（每项带所属服务，服务替换时按服务释放）。 */
  const handles = []
  let disposed = false
  let registeredService = null
  const releaseService = (service) => {
    for (let index = handles.length - 1; index >= 0; index -= 1) {
      if (handles[index].service !== service) continue
      const [entry] = handles.splice(index, 1)
      try { entry.handle?.dispose?.() } catch { /* 已释放 / 服务已销毁 */ }
    }
    if (registeredService === service) registeredService = null
  }
  const register = (service) => {
    if (disposed) return
    if (service === null || service === undefined || typeof service.register !== 'function') return
    if (registeredService === service) return
    registeredService = service
    Promise.resolve()
      .then(() => service.register(unclaimedFactsDefinition(viewOf)))
      .then((handle) => {
        if (disposed) {
          try { handle?.dispose?.() } catch { /* 卸载竞态：立刻回收 */ }
          return
        }
        handles.push({ service, handle })
      })
      .catch((error) => {
        try {
          ctx.logger?.warn?.('team-preflight: unclaimed facts projection registration failed:', error?.message ?? error)
        } catch { /* logger 不可用 */ }
      })
  }
  if (typeof ctx?.inject === 'function') {
    try {
      ctx.inject(['sessionProjections'], (scope) => {
        const service = scope?.sessionProjections ?? scope?.get?.('sessionProjections')
        register(service)
        return () => { releaseService(service) }
      })
    } catch (error) {
      try {
        ctx.logger?.debug?.('team-preflight: unclaimed facts projection inject failed: ' + (error?.message ?? error))
      } catch { /* logger 不可用 */ }
    }
  }
  return () => {
    disposed = true
    for (const entry of handles.splice(0)) {
      try { entry.handle?.dispose?.() } catch { /* 已释放 / 服务已销毁 */ }
    }
    registeredService = null
  }
}


/**
 * 统一的监听器登记袋（R1/P2 卸载纪律）：收 ctx.on 的 off，卸载时逐个摘。
 *
 * 抽出来的理由（W4-24）：installPostExecuteNotice 里有三段「try { ctx.on } catch {}」
 * 样板（路由提示 / 孤儿检测 / 卸载），与业务逻辑混在一起让 247 行的主函数更难过读；
 * 登记纪律只有一处实现。
 * @param {object} ctx cordis context
 * @returns {{disposers: Function[], listen: (event: string, fn: Function) => void}}
 */
function createListenerBag(ctx) {
  const disposers = []
  const listen = (event, fn) => {
    try {
      const off = ctx.on(event, fn)
      if (typeof off === 'function') disposers.push(off)
    } catch { /* 监听器注册失败不应阻断插件加载 */ }
  }
  return { disposers, listen }
}

/**
 * 每会话孤儿检测状态表的容量上限（W4-25）。
 *
 * ── 为什么需要（审计 W4-25）────────────────────────────────────────────
 * 旧实现：turnSeq / pending / alerted 三张 per-session 表**只在卸载时 clear()**，
 * 安装期间每见过一个会话就多一条 —— 宿主长期运行 + 多会话 / 多项目工作区时无界增长
 * （gate 的确认表、todo-gate 的轮次表都有 SESSION_MAP_CAP=1024 同款上限，唯独这三张没有）。
 * 现在设同一族上限：**超限淘汰最旧（FIFO）**。
 *
 * ── 为什么淘汰「最旧」而不是 LRU ─────────────────────────────────────
 * 三张表都是**按轮次去重**的短命状态（turn/start 就刷新序号），不需要命中率精度；
 * FIFO 与 Map/Set 的插入序天然一致，零额外簿记。若真的淘汰了仍在用的会话，
 * 后果只是「该会话下一轮可能多提醒一次」（提醒本身无副作用），不会丢注入。
 */
const ORPHAN_SESSION_CAP = 1024

/**
 * 创建孤儿检测的每会话状态表（纯内存、无 I/O、无 ctx 依赖）。
 *
 * 抽成独立工厂的原因（W4-24 可读性 + W4-25 可测性）：
 *   · 旧实现把三张表 + 四个读写点混在 installOrphanDetection 的监听器闭包里，
 *     容量策略无处安放；
 *   · 容量/淘汰是本批**唯一允许的行为变化**，必须能被单测直接钉住 —— 有了这个
 *     工厂，不用造 ctx 夹具、不用发事件就能断言「超限淘汰最旧」。
 *
 * 语义与旧实现逐字一致（只有容量策略是新增的）：
 *   turn/start → seq +1 且置 pending；subagent/end → 置 pending；
 *   post-execute 取走 pending、按 seq 去重、注入后记 alerted=seq。
 * @param {number} [cap] 表容量上限（默认 ORPHAN_SESSION_CAP；测试可注入小值）
 */
export function createOrphanNoticeState(cap = ORPHAN_SESSION_CAP) {
  const limit = Number.isFinite(cap) && cap > 0 ? Math.floor(cap) : ORPHAN_SESSION_CAP
  /** 每个会话的轮次序号（turn/start 自增；subagent/end 不改）。 */
  const turnSeqBySession = new Map()
  /** 已请求在下一次 post-execute 检查的会话。 */
  const pendingBySession = new Set()
  /** 每个会话最近一次真正注入提醒的轮次序号（去重键）。 */
  const alertedSeqBySession = new Map()

  /** 淘汰某会话的**全部**状态：三张表同进同退，绝不留下「半套」状态。 */
  const forget = (key) => {
    turnSeqBySession.delete(key)
    pendingBySession.delete(key)
    alertedSeqBySession.delete(key)
  }
  /** 有界写入前置：表满且是新键 → 先淘汰最旧（最早插入）会话的全部状态，再交给调用方写入。 */
  const makeRoom = (table, key) => {
    if (table.has(key)) return
    if (table.size < limit) return
    const oldest = table.keys().next()
    if (oldest.done !== true) forget(oldest.value)
  }
  const turnSeqOf = (key) => turnSeqBySession.get(key) ?? 0
  const notePending = (key) => {
    makeRoom(pendingBySession, key)
    pendingBySession.add(key)
  }

  return {
    noteTurnStart(key) {
      makeRoom(turnSeqBySession, key)
      turnSeqBySession.set(key, turnSeqOf(key) + 1)
      notePending(key)
    },
    notePending,
    takePending(key) {
      if (!pendingBySession.has(key)) return false
      pendingBySession.delete(key)
      return true
    },
    turnSeqOf,
    isAlerted(key) { return alertedSeqBySession.get(key) === turnSeqOf(key) },
    markAlerted(key) {
      makeRoom(alertedSeqBySession, key)
      alertedSeqBySession.set(key, turnSeqOf(key))
    },
    clear() {
      turnSeqBySession.clear()
      pendingBySession.clear()
      alertedSeqBySession.clear()
    },
    /** 诊断 / 单测：三张表当前条目数（容量断言用；不参与业务）。 */
    sizes() {
      return { turnSeq: turnSeqBySession.size, pending: pendingBySession.size, alerted: alertedSeqBySession.size }
    },
  }
}

/**
 * 任务板提醒检测（X16 孤儿 + Issue#2 老化/结束未记账）：生命周期事件记账，
 * tools/post-execute 一次性注入。
 *
 * ── 为什么检测在生命周期事件、注入却在 post-execute ──
 * subagent/end / turn/start 都是生命周期事件，没有注入通道；唯一能把文本送进
 * 主 agent 上下文的既有通道是 tools/post-execute 返回 additionalContexts
 * （completion.mjs 对同一问题采用同一做法）。所以这里在触发点「记账」，
 * 在下一个 post-execute 一次性注入。
 *
 * ── 防噪 ──
 *   · 孤儿：去重键 = 会话 + 轮次序号，同一轮只提醒一次；孤儿数 0 → 不注入。
 *   · 老化：同一任务同一阈值只升级一次（任务离开未领集合后复位）；
 *           子代理会话只维护 facts、不注入（避免任务管理指令落到子代理上下文）。
 *   · 结束未记账：每个 subagent/end 至多排一条，post-execute 消费后不重复。
 *   · 三条提醒共用同一条 snapshot 消息（sections），文案最多列 5 个 id / 任务。
 *   · listTasks 不可用（返回 null）→ 静默跳过、不抛错。
 *   · 各状态表都有容量上限（W4-25 / Issue#2 同族，FIFO）。
 *
 * @param {object} ctx cordis context
 * @param {(event: string, fn: Function) => void} listen 统一的监听器登记函数
 * @param {object} aging createUnclaimedAging 的返回值（未认领老化状态 + facts 视图）
 * @returns {{ clear: () => void }} 清理全部状态表的句柄（卸载时调用）
 */
function installOrphanDetection(ctx, listen, aging) {
  // 三张 per-session 表及其容量策略集中在工厂里（W4-25）；本函数只做事件接线。
  const state = createOrphanNoticeState()
  /** parent session key → agent（供 subagent/end 读任务板；dispatch-gate 同款兜底）。 */
  const agentBySession = new Map()
  /** parent session key → 待注入的「结束未记账」检测（subagent/end 写入，post-execute 消费）。 */
  const endChecks = new Map()
  /** 子代理会话 id（subagent/start 的 info.id）：老化提醒**不得**注入到这些会话。 */
  const childSessions = new Set()
  /** 上次老化扫描时刻（任务板读取节流；post-execute 很频繁，不必逐次读板）。 */
  let lastAgingScanAt = 0

  /** 记住会话的 agent（有界 FIFO）；subagent/end 没有 agent 对象，读板只能靠它。 */
  const rememberAgent = (key, agent) => {
    if (agent === undefined || agent === null) return
    if (agentBySession.has(key)) agentBySession.delete(key)
    agentBySession.set(key, agent)
    while (agentBySession.size > MAX_AGENT_BY_SESSION) {
      const oldest = agentBySession.keys().next()
      if (oldest.done === true) break
      agentBySession.delete(oldest.value)
    }
  }

  /**
   * 结束未记账检测：subagent/end 时，板上仍有 ownerId === 该 agent 名 且
   * status === 'in_progress' 的任务 → 排入待注入队列（下一个 post-execute 提醒 lead）。
   *
   * 为什么在这里读板、注入却在 post-execute：subagent/end 没有注入通道
   * （completion.mjs 对同一问题采用同一做法）。读板失败（agentTeams 不可用 /
   * 抛错 / listTasks 非数组）→ 静默跳过，绝不抛错、绝不改任务状态。
   * @param {string} key 父会话 key
   * @param {object} info subagent/end 载荷
   */
  const noteUnaccountedTasks = (key, info) => {
    const name = nonEmptyStringOf(info?.name)
    if (name === null) return
    const tasks = readBoardTasks(ctx, agentBySession.get(key))
    if (tasks === null) return
    const ids = []
    for (const task of tasks) {
      if (task === null || typeof task !== 'object') continue
      if (task.status !== 'in_progress') continue
      if (task.ownerId !== name) continue
      const id = taskIdOf(task)
      if (id !== undefined) ids.push(id)
    }
    if (ids.length === 0) return
    // 同一 agent 名 + 同一批任务 id 只排一次（重复 end 幂等；不同 end 各自提醒）。
    const signature = name + '|' + ids.slice().sort().join(',')
    const list = endChecks.get(key) ?? []
    if (list.some((entry) => entry.signature === signature)) return
    list.push({ name, ids, signature })
    while (list.length > MAX_END_CHECKS_PER_SESSION) list.shift()
    if (!endChecks.has(key)) {
      // 有界写入：新会话键入表前先淘汰最旧（FIFO），防会话数无界增长。
      while (endChecks.size >= MAX_END_CHECK_SESSIONS) {
        const oldest = endChecks.keys().next()
        if (oldest.done === true) break
        endChecks.delete(oldest.value)
      }
    }
    endChecks.set(key, list)
  }

  // ── 触发点 1：turn/start —— 新一轮开始，最容易发现上一批遗留孤儿 ──
  listen('session/event', (session, event) => {
    try {
      if (event?.type !== 'turn/start') return
      const key = sessionKeyOf(session)
      if (key === undefined) return
      state.noteTurnStart(key)
    } catch { /* 状态跟踪失败不影响主流程 */ }
  })

  // ── 触发点 2（Issue#2）：subagent/start —— 记下子代理会话 id（老化提醒的注入白名单）──
  // 为什么要这个集合：老化提醒的处置指引是「请 team_task_update 删除」，只该让 lead 看到；
  // 子代理会话自己执行工具时也会走 post-execute，若不排除会把任务管理指令注入子代理上下文。
  listen('subagent/start', (info) => {
    try {
      const childSessionId = nonEmptyStringOf(info?.id)
      if (childSessionId === null) return
      if (childSessions.size >= MAX_CHILD_SESSIONS) {
        const oldest = childSessions.values().next()
        if (oldest.done !== true) childSessions.delete(oldest.value)
      }
      childSessions.add(childSessionId)
    } catch { /* 记账失败不影响派发主流程 */ }
  })

  // ── 触发点 3：subagent/end —— 一路结束，顺带检查板上是否留下未派任务 ──
  listen('subagent/end', (info) => {
    try {
      const key = typeof info?.parentSessionId === 'string' && info.parentSessionId !== ''
        ? info.parentSessionId
        : undefined
      if (key === undefined) return
      state.notePending(key)
    } catch { /* 同上 */ }
  })

  // ── 触发点 4（Issue#2）：subagent/end —— 结束未记账检测（走 listener bag + try/catch）──
  listen('subagent/end', (info) => {
    try {
      const childSessionId = nonEmptyStringOf(info?.id)
      if (childSessionId !== null) childSessions.delete(childSessionId)
      const key = typeof info?.parentSessionId === 'string' && info.parentSessionId !== ''
        ? info.parentSessionId
        : undefined
      if (key === undefined) return
      noteUnaccountedTasks(key, info)
    } catch { /* 检测失败不影响子代理收尾主流程 */ }
  })

  // ── 注入点：tools/post-execute —— 一次性把提醒交给主 agent ──
  //
  // 放在 route 监听器之后注册，保证既有测试里 listeners['tools/post-execute'][0]
  // 仍是路由提示监听器（X16 不改既有契约）。
  //
  // Issue#2 起本监听器还负责两件新提醒（同一注入通道、同一条 snapshot 消息）：
  //   · unclaimed-aging   —— 未认领任务超过阈值（每次升级只发一次）；
  //   · unaccounted-tasks —— 子代理已结束但任务仍 in_progress（消费 end 队列）。
  // 既有 orphan-tasks 的「每轮一次 + 最多列 5 个」节流逐字保留。
  listen('tools/post-execute', async (exec, result, next) => {
    const downstream = await next()
    try {
      const agent = exec?.agent
      const key = sessionKeyOf(agent)
      if (key === undefined) return downstream
      rememberAgent(key, agent)
      const sections = []
      const now = Date.now()
      // ① 老化：每次 post-execute 都维护 since；任务板读取按 AGING_SCAN_MIN_MS 节流。
      const agingDue = now - lastAgingScanAt >= AGING_SCAN_MIN_MS
      // ② 孤儿（既有）：pending 门 + 每轮一次。
      const pending = state.takePending(key)
      // ③ 结束未记账：消费 subagent/end 排队的检测。
      const checks = endChecks.get(key)
      const endChecksPending = checks !== undefined && checks.length > 0
      if (endChecksPending) endChecks.delete(key)
      let board = null
      if (agingDue || pending) board = readBoardTasks(ctx, agent)
      if (agingDue) {
        lastAgingScanAt = now
        if (board !== null) {
          const aged = aging.noteBoard(board, now)
          // 只提醒 lead：子代理会话照常维护 since（facts 是全局任务板事实），但不注入，
          // 也**不标记** delivered —— 否则 lead 永远收不到这条升级（吞提醒，Issue#2 教训）。
          if (aged.length > 0 && !childSessions.has(key)) {
            aging.markDelivered(aged, now)
            sections.push({ name: 'unclaimed-aging', text: buildUnclaimedAgingReminder(aged, aging.reRemindMax) })
          }
        }
      }
      if (endChecksPending) {
        sections.push({ name: 'unaccounted-tasks', text: buildUnaccountedTaskReminder(checks) })
      }
      if (pending && !state.isAlerted(key)) {
        const orphans = board === null ? null : unclaimedTasksOf(board)
        // 服务不可用（null）或没有孤儿（空）→ 静默跳过（既有行为）。
        if (orphans !== null && orphans.length > 0) {
          state.markAlerted(key)
          sections.push({ name: 'orphan-tasks', text: buildOrphanReminder(orphans.map((task) => String(task.id))) })
        }
      }
      if (sections.length === 0) return downstream
      return {
        ...downstream,
        additionalContexts: [
          makeSnapshotMessage(sections),
          ...(downstream?.additionalContexts ?? []),
        ],
      }
    } catch (error) {
      // 提醒构造失败不影响工具执行，但要能查。
      try {
        ctx.logger?.warn?.('team-preflight: post-execute task notice failed:', error?.message ?? error)
      } catch {}
      return downstream
    }
  })

  return {
    clear() {
      state.clear()
      agentBySession.clear()
      endChecks.clear()
      childSessions.clear()
    },
  }
}
/**
 * 确认档位句（第二波「档位路由显式化」）：有确认档位 → 追加一句话，如
 * 「本次档位：深度档（magpie/zhipu/glm-5.3）」；无档位 → 空串（原文案逐字不变）。
 *
 * 数据真相只有一处：tier-state 的确认档位（本会话当轮 suggest_concurrency 卡片上
 * 用户选定的档位与它解析出的路由）。这里只做**转录**：
 *   · 模块缺失 / readConfirmedTier 不可用 / 读取抛错 → ''（文案保持原样）；
 *   · 无确认 / 过期（TTL 由 tier-state 判）→ ''；
 *   · tier 非法（normalizeTier 不认）但 route 完整 → 兜底标 custom（不臆造档位名）；
 *   · 路由不完整（缺 provider/model）→ 只写档位名，不臆造路由。
 * @param {object} ctx cordis context
 * @param {object} agent 调用方 agent（取会话键）
 * @returns {string}
 */
function tierSentenceOf(ctx, agent) {
  const read = tierStateMod?.readConfirmedTier
  if (typeof read !== 'function') return ''
  try {
    const key = sessionKeyOf(agent)
    if (key === undefined) return ''
    const confirmed = read(key)
    if (confirmed === null || confirmed === undefined
      || typeof confirmed !== 'object' || Array.isArray(confirmed)) return ''
    const rawTier = confirmed.tier
    const route = confirmed.route !== null && typeof confirmed.route === 'object' ? confirmed.route : null
    // W4-07：未知档位不能用「标准档」冒充。normalizeTier 认的走标准名；其余非空字符串
    // 原样交给 tierLabel（会显示「未知档位（原值）」），custom 保留专用标签。
    const tier = normalizeTier(rawTier)
      ?? (typeof rawTier === 'string' && rawTier !== '' ? rawTier : undefined)
    // W4-08 / W4-11：tier 链路（tier-config / badge 绑定 / tier-state）的字段名是 effort，
    // formatRoute 的规范字段是 reasoningEffort —— 在这里显式映射一次（仅在缺 reasoningEffort 时补），
    // 否则档位句会丢掉 effort（「本次档位：深度档（p/m）」而不是「… / effort=high」）。
    const routeForDisplay = route === null
      ? null
      : (route.reasoningEffort === undefined && typeof route.effort === 'string' && route.effort !== ''
        ? { ...route, reasoningEffort: route.effort }
        : route)
    const routeText = routeForDisplay !== null
      && typeof routeForDisplay.provider === 'string' && routeForDisplay.provider !== ''
      && typeof routeForDisplay.model === 'string' && routeForDisplay.model !== ''
      ? formatRoute(routeForDisplay)
      : undefined
    if (tier === undefined && routeText === undefined) return ''
    // custom 用专用标签；其余走 tierLabel（三档中文名 / 「未知档位（原值）」/「未定档位」）。
    const label = tier === 'custom' ? 'custom' : tierLabel(tier)
    return routeText === undefined
      ? `；本次档位：${label}`
      : `；本次档位：${label}（${routeText}）`
  } catch {
    return ''
  }
}

/**
 * 委派后路由提示的「要不要发」判据（W4-24：从 190 行监听器体内抽出，行为逐字不变）。
 *
 * ── 失败 / 被拒的委派不发提示 ──
 *
 * 早先不看结果，导致委派失败时模型仍被告知「本次将使用 X」，
 * 于是向用户复述一个从未发生的路由；同时去重表被写入，
 * 后续真实成功的同路由委派反而被跳过。
 *
 * 失败判定看三个来源：
 *   result.isError        — 工具体抛错（subagent 校验失败走这条）★
 *   result.error          — 结构化错误
 *   downstream.kind==='block' — 被前置监听器拒绝
 *
 * ★ 2026-11-18 asar 官方源码定谳（两次查证，最终结论）：
 *   工具体**抛错会进 post-execute**，错误以 `isError` 结果的形式传入。
 *   依据 dsh-tools/src/pipeline.ts 的 `dispatch()`：
 *     try {
 *       const result = await this.ctx.waterfall(carrier, 'tools/execute', mutableExec,
 *         () => this.dispatchToolBody(mutableExec))   // ← 工具体抛错在此被 catch 成返回值
 *       return { kind: 'post-result', result: ... }    // ← 照走 post-execute
 *     } catch (error) {
 *       return { kind: 'final-result', result: toolErrorResult(error) }  // ← 只有 waterfall 自身抛错才跳过
 *     }
 *   同文件 :297 的 doc comment 明写：
 *     "Tool and unknown-tool failures still receive post-execute;
 *      pipeline failures are already final."
 *
 *   注意区分：pipeline.ts:181 / :232 的 `final-result` 属于 **prepare 阶段**
 *   （工具被 reject 或 prepare 抛错），不是工具体执行 —— 早期误把那段当成
 *   dispatch 的错误路径，结论正好相反。此处以 dispatch() 与 :297 注释为准。
 *
 * @param {object} exec 工具执行上下文
 * @param {object} result 工具体结果
 * @param {object} downstream 下游 PostToolDecision
 * @returns {boolean} true = 本次跳过（非委派 / 无 agent / 失败或被拒）
 */
function routeNoticeSkipped(exec, result, downstream) {
  if (!isDelegationTool(exec.name)) return true
  if (exec.agent === undefined) return true
  const failed = result?.isError === true
    || result?.error !== undefined
    || downstream?.kind === 'block'
  if (!failed) return false
  // 失败时清掉去重记录，让下一次成功的同路由委派能正常发提示
  const key = sessionObjectOf(exec.agent)
  if (key !== undefined) lastSnapshotBySession.delete(key)
  return true
}

/**
 * 委派后路由提示正文 + 实际应用路由（方案 C）。
 *
 * 与注入 / 自检共用同一份判断：显示的路由就是实际使用的路由。
 * 构造失败（任何异常）→ 返回 undefined，调用方降级为原结果（只记 warn）。
 * @param {object} ctx cordis context
 * @param {object} exec 工具执行上下文（含 agent / name / arguments）
 * @returns {{text: string, appliedRoute: string|undefined}|undefined}
 */
async function routeNoticeOf(ctx, exec) {
  const agent = exec.agent
  let text
  // 方案 C 需要把实际路由带到返回结果里，因此提到 try 外
  let appliedRoute
  try {
    const autoInjected = injectedExecutions.has(exec)
    // 本插件只为 isModelSelectableTool 为真的工具注入；对 subagent_fork 这类不支持
    // 模型选择的工具，决策里不能把界面选择当成会生效的路由。
    const injectable = isModelSelectableTool(ctx, agent, exec.name)
    // 界面选择读取很便宜，始终读（提示文案要用它判断「未生效」）；
    // 白名单要读投影，只在真可能注入时才读。
    // X13：读**当前会话**的界面选择（sessionKeyOf 取会话 id）。
    const uiSelection = readUiSelection(ctx, sessionKeyOf(agent))
    const allowedRoutes = injectable && !autoInjected && !hasExplicitRouteArgs(exec.arguments)
      && uiSelection !== undefined && uiSelection !== null
      ? await allowedRoutesOf(ctx, agent)
      : undefined

    // 与注入 / 自检共用同一份判断：显示的路由就是实际使用的路由
    const decision = resolveEffectiveRoute({
      agent,
      args: exec.arguments,
      uiSelection: injectable ? uiSelection : undefined,
      allowedRoutes,
      autoInjected,
    })
    const routeText = formatRoute(decision.route)
    const sourceText = decision.reason

    const team = teamEnabled(ctx, agent)
    const teamText = team === undefined ? 'Team 不可用' : team ? 'Team 已开启' : 'Team 未开启'

    // 界面选择与实际不一致时才额外说明（正常情况下省掉这段）
    let mismatch = ''
    if (uiSelection !== undefined && uiSelection !== null) {
      const uiRoute = `${uiSelection.provider}/${uiSelection.model}`
      const actual = decision.route?.provider !== undefined && decision.route?.model !== undefined
        ? `${decision.route.provider}/${decision.route.model}`
        : undefined
      if (actual !== undefined && actual !== uiRoute) {
        mismatch = `；界面选择 ${uiRoute} 未生效`
      }
    }

    // ── 诚实标注：非 `subagent` 实例的路由本插件读不到 ──
    //
    // `- insert:` 新增的实例（如 profile 里的 `tool-subagent-glm`）路由由
    // 它自己的 `config.agentOptions` 决定，而 `tools.definitions()` 只暴露
    // ToolDefinition（name/description/parameters），**不含 config**。
    // 因此本插件无法得知真实路由。
    //
    // 信任链上「说不知道」远好于「说错」：早先这里会给出一个看似确定
    // 但错误的「继承主代理」，正是本插件要消灭的那种失真。
    // 仅在「确实可能读不到」时才提示：非 subagent 实例 **且** 本次是继承
    // （decision.source === 'inherited'）。若是显式指定或按界面选择注入，路由
    // 来自参数、本插件看得见——此时再挂「读不到」就是狼来了，稀释真正需要
    // 警惕的场景（未配 agentOptions 的 insert 实例、以及将来任何非 subagent 名）。
    const instanceNote = exec.name === 'subagent' || decision.source !== 'inherited'
      ? ''
      : `；⚠ 该实例若配置 agentOptions，实际路由由它决定（本插件读不到）`

    // 精简文案：约 40 token（原 notice 版本 102 token）。
    // 第二波档位记账：有确认档位时 tierSentenceOf 追加「；本次档位：…」；
    // 无档位返回 ''，text 与改造前逐字相同（去重、§19.7 对拍等既有契约不破）。
    text = `子代理路由：${routeText}（${sourceText}）；${teamText}${mismatch}${instanceNote}`

    // 方案 C：记录实际路由，供 tool/result content 使用。
    // 用 formatRoute 复用唯一的路由格式化实现 —— 早先这里手写了一份，
    // effort 少写 "effort="，与提示/报告里的格式不一致（两份实现会漂移）。
    if (decision.route?.provider !== undefined && decision.route?.model !== undefined) {
      appliedRoute = formatRoute(decision.route)
    }

    // ── 档位句（第二波「档位路由显式化」）──────────────────────────────
    //
    // 有确认档位（suggest_concurrency 卡片上用户选定的档位）才追加一句
    // 「本次档位：深度档（provider/model）」；无档位（未确认 / 过期 / 通道缺失）
    // → tierSentenceOf 返回 ''，text 与改造前逐字相同（向后兼容硬约束）。
    //
    // 追加位置在 try 内（sessionKeyOf(agent) 可用），失败由外层 catch 兜底
    // （提示构造失败不影响委派结果，只记 warn）。
    text += tierSentenceOf(ctx, agent)
  } catch (error) {
    // W4-20：注释承诺「失败只记 warn」，旧实现静默 return。补上留痕（logger 本身
    // 失败也不能影响返回：双层 try/catch）。
    try {
      ctx?.logger?.warn?.('[team-preflight] 委派提示构造失败（降级为原结果）：', error?.message ?? error)
    } catch { /* logger 不可用 */ }
    return undefined
  }
  return { text, appliedRoute }
}

/**
 * 去重 + 组装 PostToolDecision（W4-24：从监听器尾部抽出，行为逐字不变）。
 *
 * 三件独立的事，顺序与旧实现一致：
 *   ① snapshot 提示：文案**相同**才跳过（去重只作用于提示）；
 *   ② tool/result content 路由标记：**不去重**，每次委派都追加；
 *   ③ 只在硬约束第 5 条内动作：content 只追加（基于 result.content），绝不替换。
 *
 * ── 用 snapshot 形式注入（内容相同则跳过，**但不取代旧消息**）──
 *
 * ⚠️ 重要更正：`form: 'snapshot'` 的「新代旧」语义**只对
 * `source.kind === 'runtime-context'` 生效**。
 *
 * dsh-agent-loop/src/runtime-context.ts:20,24-26：
 *   const SOURCE = 'runtime-context'
 *   function isOwned(message) { return message.source.kind === SOURCE }
 *
 * `RuntimeContextProjection` 只跟踪 isOwned 的消息，因此本插件
 * （source.kind = 'team-preflight'）发出的 snapshot **永远不会被 supersede**。
 * 它在历史里就是一条普通 user 消息，只是被标了 form 字段。
 *
 * 真实行为：
 *   - 文案**相同** → 跳过不发送（由下面的 previous === text 保证）
 *   - 文案**变化**（换路由 / Team 状态变 / 出现 mismatch）→ **追加一条新消息**
 *
 * 所以正确的预期是「同一配置下不重复发」，而不是「恒定一份」。
 * 保留 snapshot 形式的价值：语义上更准确地表达「这是当前状态」，
 * 且若未来官方把 supersede 推广到任意 source，行为会自动变好。
 *
 * 若要做到真正恒定一份，需改用 agent.inject() 配合 surface replacement，
 * 那会依赖内部机制，不在本插件范围内。
 *
 * @param {object} agent 当前主 agent
 * @param {object} downstream 下游 PostToolDecision
 * @param {object} result 工具体结果（content 追加必须基于**执行结果**）
 * @param {{text: string, appliedRoute: string|undefined}} notice 提示正文
 * @returns {object} PostToolDecision（失败 → 原样返回 downstream）
 */
function routeNoticeDecisionOf(agent, downstream, result, notice) {
  try {
    const section = { name: 'subagent-route', text: notice.text }
    const key = sessionObjectOf(agent)

    // ── 去重只作用于「提示」，不作用于「路由标记」──
    //
    // 2026-11-18 回归：早先去重命中时直接 `return downstream`，
    // 把方案 C 的 content 追加也一起跳过了。而 text 只由
    // 「路由 + Team 状态 + mismatch」组成，同一会话里路由不变时文案恒定
    // —— 于是**第 2 次及以后的所有委派既不发提示、也不追加标记**。
    // 方案 C 的目标（fork/resume/replay 可重建真相）实际只达成了 1/3。
    //
    // 现在拆成两个独立决定：
    //   shouldNotice → 要不要发 snapshot 提示（去重）
    //   content 追加 → 每次委派都做（可追溯性是逐条事实，不该去重）
    let shouldNotice = true
    if (key !== undefined) {
      const previous = lastSnapshotBySession.get(key)
      shouldNotice = previous !== notice.text
      if (shouldNotice) lastSnapshotBySession.set(key, notice.text)
    }

    return {
      ...downstream,
      ...(shouldNotice
        ? {
            additionalContexts: [
              makeSnapshotMessage([section]),
              ...(downstream.additionalContexts ?? []),
            ],
          }
        : {}),
      // ── 方案 C：把实际路由写进 tool/result 的 content ──
      //
      // 为什么需要这一步：
      //   tool/call 事件在 tools/execute 之前就写完了（batch.ts settlement.start），
      //   而我们注入的 provider/model 发生在之后 —— 所以会话日志里的
      //   tool/call 参数**不含**实际路由。fork / resume / replay 无法重建真相。
      //
      //   本插件无法改写 tool/call（契约禁止），但可以在 post-execute 里
      //   把路由追加到 model-facing content —— 该 content 会随 tool/result
      //   一起持久化，因此「实际用了哪个路由」在日志里可追溯。
      //
      // ⚠️ 必须基于 **result.content**（执行结果），不是 downstream.content（决策）。
      //   2026-11-18 事故：误用 downstream.content 时它是 undefined，
      //   于是 content 变成「只有路由标记」，把工具原本的渲染输出
      //   （如 `started subagent <name>`）整个替换掉了。
      //   PostToolDecision 的 content 是**替换**语义，不是追加语义。
      //
      // ⚠️ 标记**不去重**：每次委派都追加。去重会让第二次以后的委派无标记。
      ...(notice.appliedRoute === undefined
        ? {}
        : {
            content: [
              ...(result?.content ?? []),
              {
                type: 'text',
                // 前面加换行：content 块在 UI 里是相邻拼接的，
                // 不加分隔会渲染成 `started subagent x[team-preflight] ...`。
                text: `\n[team-preflight] delegated with ${notice.appliedRoute}`,
              },
            ],
          }),
    }
  } catch (error) {
    // 提示构造失败不影响委派结果，但要能查
    try {
      ctx.logger?.warn?.('team-preflight: snapshot notice failed:', error?.message ?? error)
    } catch {}
    return downstream
  }
}

/**
 * 委派后路由提示（snapshot 形式；方案 C 路由标记）。
 *
 * 只做三件事的编排：判据（routeNoticeSkipped）→ 正文（routeNoticeOf）→ 组装
 * （routeNoticeDecisionOf）。三段各自可单测，主函数不再是一个 190 行的闭包。
 * @param {object} ctx cordis context
 * @param {(event: string, fn: Function) => void} listen 监听器登记函数
 */
function installRouteNotice(ctx, listen) {
  listen('tools/post-execute', async (exec, result, next) => {
    const downstream = await next()
    if (routeNoticeSkipped(exec, result, downstream)) return downstream
    const notice = await routeNoticeOf(ctx, exec)
    if (notice === undefined) return downstream
    return routeNoticeDecisionOf(exec.agent, downstream, result, notice)
  })
}

/**
 * 安装委派后提示（路由快照 + 孤儿/老化/结束未记账提醒 + facts 投影）。
 *
 * 旧实现是一个 247 行的大函数：监听器登记样板 + 路由判据 + 文案拼装 + 去重 +
 * 孤儿检测全挤在同一个闭包里（审计 W4-24「超长函数」）。现在按职责拆成：
 *   · createListenerBag      —— 登记/卸载纪律（唯一实现）
 *   · installRouteNotice     —— 路由提示编排（判据 / 正文 / 组装三段）
 *   · createUnclaimedAging   —— 未认领老化状态（since / 升级判据 / facts 视图）
 *   · installOrphanDetection —— 孤儿 + 老化 + 结束未记账检测（状态表在 createOrphanNoticeState）
 *   · installUnclaimedFactsProjection —— facts 契约键的客户端投影
 * 本函数只保留装配与卸载（与 apply 的分层同款）。
 *
 * @param {object} ctx cordis context
 * @param {{unclaimedWarnSeconds?: number, reRemindSeconds?: number, reRemindMax?: number}} [options]
 * 未认领老化阈值（秒；0 = 关闭升级提醒）；Issue#4：重投间隔秒（0 = 只投一次）与重投上限
 * @returns {() => void} 卸载：摘除本模块登记的全部监听器 + 清空去重状态 + 摘投影句柄
 */
export function installPostExecuteNotice(ctx, options = {}) {
  // ── 监听器统一登记（便于卸载时摘除 + 清去重状态）──
  const { disposers, listen } = createListenerBag(ctx)

  // ── 1. 委派后：用 snapshot 形式更新「当前子代理路由」状态 ──
  installRouteNotice(ctx, listen)

  // ── 2. 孤儿 + 未认领老化 + 结束未记账检测（Issue#2）──
  // Issue#4 提醒收件箱：reRemindSeconds / reRemindMax 透传（缺省 300 / 3；0 = 关闭重投）。
  const aging = createUnclaimedAging({
    unclaimedWarnSeconds: options?.unclaimedWarnSeconds,
    reRemindSeconds: options?.reRemindSeconds,
    reRemindMax: options?.reRemindMax,
  })
  const orphanState = installOrphanDetection(ctx, listen, aging)

  // ── 3. facts 契约键 teamPreflightUnclaimed → 客户端投影（可选服务，缺失静默）──
  const disposeFactsProjection = installUnclaimedFactsProjection(ctx, () => aging.viewOf())

  // ── 卸载：摘除本模块登记的全部监听器 + 清空去重状态 + 摘投影句柄 ──
  return () => {
    for (const off of disposers.splice(0)) {
      try { off() } catch { /* ctx 已销毁时忽略 */ }
    }
    orphanState.clear()
    aging.clear()
    disposeFactsProjection()
  }
}

export function installResultDiagnostics(ctx) {
  // ── 2. 观察最终结果：识别「注入导致工具拒收」并给出归因 ──
  //
  // 为什么用 tools/result 而不是 post-execute：
  //   post-execute 的返回类型是 PostToolDecision，只有 accept / block，**没有 error**
  //   —— 它无法改写错误结果，只能接受或阻断。
  //   而 tools/result 是观察最终结果的钩子，能拿到 isError / error 原文。
  //   官方 practices.md 明确：观察最终结果要在 tools/result。
  //
  // ⚠️ 2026-11-18 asar 定谳：工具体抛错**会**进 post-execute（错误以 isError 结果形式传入，
  //   见 dsh-tools/src/pipeline.ts 的 dispatch() 与 :297 注释）。
  //   所以早先「抛错绕过 post-execute，诊断分支是死代码」这个搬迁理由**不成立**。
  //   搬迁本身仍然正确，但理由应改为：post-execute 只能 accept/block，
  //   无法把诊断信息写回结果；只有 tools/result 能观察最终错误。
  //   （相关：post-execute 里「失败判定三来源」那段注释有同一处的完整依据。）
  ctx.on('tools/result', (exec, result) => {
    if (!isDelegationTool(exec?.name)) return
    if (!injectedExecutions.has(exec)) return
    if (result?.isError !== true) return
    const message = String(result?.error?.message ?? '')
    if (!message.includes('child model selection is disabled')) return
    try {
      ctx.logger?.warn?.(
        'team-preflight: the target subagent tool instance has modelSelection disabled; '
        + 'the auto-injected route was rejected. Either enable modelSelection on that tool '
        + 'instance, or clear the selection in the badge to delegate without a route.',
        { tool: exec.name },
      )
    } catch {}
  })
}
