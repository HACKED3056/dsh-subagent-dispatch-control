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
// B2 卡死看门狗：检测在 stuck.mjs 的定时器 tick，注入在本文件的 post-execute
// （既有通道、同一条 snapshot 信封）。单向依赖 notice → stuck，无环。
import { drainStuckNotices, noteStuckToolActivity } from './stuck.mjs'
// 【1.3.1 W2 闸降级可见化】gate.mjs 在各降级分支把提醒排进 gate-notice 队列，
// 本文件在既有 post-execute 注入段取走（与 stuck-watchdog 同一条 snapshot 通道）。
// 依赖方向：notice → gate-notice（零依赖叶子模块），gate → gate-notice，无环。
import { drainGateNotices } from './gate-notice.mjs'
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
 * Issue#1 M1-W3（artifact 五段契约）：工位完成报告的五段要求 —— **单一文案源**。
 *
 * 消费方：lib/dispatch-gate.mjs 的 buildReserveNoticeMessage（放行回执）经既有
 * import 引用本常量（dispatch-gate → notice 同方向、无环；与 TASK_CLAIM_DISCIPLINE
 * 的「逐字副本」纪律不同 —— 那份副本存在是因为闸门层不反向依赖文案层 tools.mjs，
 * 而本文件本就是 gate 的既有依赖，直接 import 即可，不造第二份副本）。
 * 风格：中文、陈述句、无 emoji、不加感叹号（与 TASK_CLAIM_DISCIPLINE 同款）。
 */
export const ARTIFACT_CONTRACT = '每个工位的完成报告须含五段：结论、证据、文件、决策、未解决问题；报告落盘为文件（reports/ 路径见 AGENTS.md），lead 只从文件汇总。'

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

/**
 * Issue#6 B′ 契约键：面板「主模型亲做中」标注的事实载体。
 *
 * 键设计（注入侧写、面板读，双方逐字遵守，与 teamPreflightInbox 同一条投影）：
 *   teamPreflightLeadHandsOn = { active: boolean }
 *   · active === true  —— lead 本回合白名单外写操作 ≥ 3 且板上仍有未领任务
 *                         （= B′ 注入判据；任务被领取 / 派发后回 false）；
 *   · active === false —— 常态（键恒存在，面板据此不显示）；
 *   · 键缺失           —— 旧宿主 / 旧版本（面板静默不显示，零回归）。
 * 为什么扩既有视图而不新起投影：钩子数受 Rules of Hooks 约束（客户端 hook 数固定），
 * 扩字段保持 useProjection 调用数量不变；且该键与未认领事实同源（同一块任务板）。
 *
 * 返回**冻结**的新对象（不改入参）：宿主用 Object.is 抑制重复发布，调用方按
 * sessionId 缓存，active 不变时返回同一引用。
 * @param {object} view buildUnclaimedFactsView 的返回值（已冻结）
 * @param {boolean} active 本会话是否亲做中
 * @returns {object}
 */
function withLeadHandsOn(view, active) {
  return Object.freeze({
    ...view,
    teamPreflightLeadHandsOn: Object.freeze({ active: active === true }),
  })
}

/* ══════════════════════════════════════════════════════════════════════════
 * Issue#6 B0+「派发回执显示模型档」的 facts 契约键：teamPreflightSpawnRoutes
 *
 * 背景：宿主 `subagent/start` 载荷（SubagentRunInfo）只有
 *   { runId, provider(运行时名), parentSessionId, id, local } —— **不含**实际
 *   provider/model/effort（2026-12-05 从宿主 app.asar 的 interface 定义取证）。
 *   run-registry / ledger 记账也没有这三项。因此客户端面板无法从官方投影或
 *   台账得到「这一路实际跑在哪个模型上」。
 *
 * 数据流（单一真相源）：
 *   lib/dispatch-gate.mjs 在 tools/execute 用 route.mjs 的 resolveChildRoute
 *   （与 check_subagent_selection / 自动注入同一条解析链）解析本路实际路由，
 *   用 AsyncLocalStorage owner 精确配对到 subagent/start 的 childId，然后调用
 *   本文件的 recordSpawnRouteFact(sessionKey, agentId, fact) 记账；
 *   facts 投影 view（会话级）追加 `teamPreflightSpawnRoutes` 键送达客户端。
 *
 * 键形状（注入侧写、面板读，逐字遵守）：
 *   teamPreflightSpawnRoutes = {
 *     [agentId(childSessionId)]: { provider: string, model: string,
 *                                  effort: string|null,           // null = 未指定（模型默认）
 *                                  source: 'explicit'|'auto-injected'|'inherited'|'confirmed-tier' }
 *   }
 *   · 键缺失 / 该 agent 无条目 → 面板不显示模型档（旧宿主 / 旧运行行，零回归）；
 *   · 无 effort 一律 null，**绝不用空串冒充**；面板显示「默认（未指定）」。
 *
 * 为什么扩既有 view 而不新起投影：客户端 hook 数受 Rules of Hooks 约束（7h-1 = 14），
 * 扩字段保持 useProjection 调用数量不变；与 teamPreflightLeadHandsOn 同一先例。
 * ══════════════════════════════════════════════════════════════════════════ */

/** spawn route facts 的契约键（客户端 useProjection('subagentTeamFacts').teamPreflightSpawnRoutes 同字面量）。 */
export const TEAM_PREFLIGHT_SPAWN_ROUTES_KEY = 'teamPreflightSpawnRoutes'

/** 会话表上限（FIFO；防长期运行宿主按会话数无界增长）。 */
const SPAWN_ROUTE_MAX_SESSIONS = 64
/** 单会话 agent 上限（FIFO；一个会话不可能同时保留这么多「当前轮」子代理）。 */
const SPAWN_ROUTE_MAX_AGENTS = 128
/**
 * 合法 source 取值（脏值 → 丢弃 source 键，不猜）。
 *
 * 【A 类修复批次 W3 · B6】补 `confirmed-tier`（lib/route.mjs:266 的
 * resolveEffectiveRoute 档位分支会产出该值）。当前 dispatch-gate.spawnRouteFactsOf
 * 把注入类统一归并为 auto-injected，故无现症；但若未来调用方直接传某条 decision.source，
 * 缺白名单会被静默丢弃（面板/回执少一行来源标注）。值原样保留：展示层
 * spawnRouteSourceLabel 已把 auto-injected 与 confirmed-tier 归为同一
 * 「按档位/界面选择自动应用」文案，白名单只决定「收不收」，不改变展示语义。
 */
const SPAWN_ROUTE_SOURCES = new Set(['explicit', 'auto-injected', 'inherited', 'confirmed-tier'])

/**
 * sessionKey → { facts: Map<agentId, fact>, view: frozen object|null }。
 * view 在 facts 变更时置 null，下次读取重建（稳定引用 → 宿主 Object.is 抑制重复发布）。
 */
const spawnRouteFacts = new Map()

/** 规整一条 route fact；provider/model 非法 → null（不臆造路由）。 */
function normalizeSpawnRouteFact(fact) {
  if (fact === null || typeof fact !== 'object' || Array.isArray(fact)) return null
  const provider = fact.provider
  const model = fact.model
  if (typeof provider !== 'string' || provider === '') return null
  if (typeof model !== 'string' || model === '') return null
  const effort = typeof fact.effort === 'string' && fact.effort !== '' ? fact.effort : null
  const source = SPAWN_ROUTE_SOURCES.has(fact.source) ? fact.source : null
  return source === null ? { provider, model, effort } : { provider, model, effort, source }
}

/**
 * 记录一次派发的实际路由（dispatch-gate 在 subagent/start 配对后调用）。
 * 纯内存、零 I/O、全防御：非法输入静默忽略；绝不抛错（facts 只是展示增强）。
 * @param {string} sessionKey 父会话 id
 * @param {string} agentId 子代理会话 id（= subagent/start 的 info.id）
 * @param {{provider: string, model: string, effort?: string|null, source?: 'explicit'|'auto-injected'|'inherited'|'confirmed-tier'|string}} fact
 *   source 不在 SPAWN_ROUTE_SOURCES 白名单 → 丢弃该键（不猜来源；B6 已纳入 confirmed-tier）
 * @returns {boolean} 是否记录成功
 */
export function recordSpawnRouteFact(sessionKey, agentId, fact) {
  try {
    if (typeof sessionKey !== 'string' || sessionKey === '') return false
    if (typeof agentId !== 'string' || agentId === '') return false
    const normalized = normalizeSpawnRouteFact(fact)
    if (normalized === null) return false
    let entry = spawnRouteFacts.get(sessionKey)
    if (entry === undefined) {
      while (spawnRouteFacts.size >= SPAWN_ROUTE_MAX_SESSIONS) {
        const oldest = spawnRouteFacts.keys().next()
        if (oldest.done === true) break
        spawnRouteFacts.delete(oldest.value)
      }
      entry = { facts: new Map(), view: null }
      spawnRouteFacts.set(sessionKey, entry)
    }
    // FIFO：新 agent 超上限 → 淘汰最早记录的（保留最近一批派遣）。
    if (!entry.facts.has(agentId)) {
      while (entry.facts.size >= SPAWN_ROUTE_MAX_AGENTS) {
        const oldest = entry.facts.keys().next()
        if (oldest.done === true) break
        entry.facts.delete(oldest.value)
      }
    }
    entry.facts.set(agentId, Object.freeze(normalized))
    entry.view = null
    return true
  } catch {
    return false
  }
}

/**
 * 读一个会话的 spawn route facts（冻结对象；无记录 → undefined）。
 * 稳定引用：facts 未变时返回同一对象（投影 view 的 Object.is 去重语义依赖它）。
 * @param {string} sessionKey
 * @returns {Readonly<Record<string, {provider: string, model: string, effort: string|null, source?: 'explicit'|'auto-injected'|'inherited'|'confirmed-tier'}>>|undefined}
 */
export function spawnRoutesOf(sessionKey) {
  if (typeof sessionKey !== 'string' || sessionKey === '') return undefined
  const entry = spawnRouteFacts.get(sessionKey)
  if (entry === undefined || entry.facts.size === 0) return undefined
  if (entry.view !== null) return entry.view
  const plain = {}
  for (const [agentId, fact] of entry.facts) plain[agentId] = fact
  entry.view = Object.freeze(plain)
  return entry.view
}

/** 清空 spawn route facts（安装卸载 / 测试隔离用）。 */
export function resetSpawnRouteFacts() {
  spawnRouteFacts.clear()
}

/** 把 spawn route facts 合并进 facts view（routes 缺失 → 原样返回，旧 view 形状逐字不变）。 */
function withSpawnRoutes(view, routes) {
  if (routes === undefined) return view
  return Object.freeze({ ...view, [TEAM_PREFLIGHT_SPAWN_ROUTES_KEY]: routes })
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
  // ── Issue#6 B′：teamPreflightLeadHandsOn 的会话级读取器（缺省恒 false）──
  // 为什么是函数而不是布尔：亲做态按会话保存在 createLeadFlowState 里，且每次
  // post-execute 都可能翻转；传入读取器让 facts 视图始终拿到**此刻**的真相。
  const leadHandsOnOf = typeof options?.leadHandsOnOf === 'function'
    ? options.leadHandsOnOf
    : () => false
  /** 按会话缓存的 facts 视图（active 不变 → 同一引用，供宿主 Object.is 抑制重复发布）。 */
  const leadHandsOnViews = new Map()
  /** 缓存对应的全局视图引用（全局视图重建 → 整批缓存失效）。 */
  let leadHandsOnViewBase = null

  /** 全局 facts 投影值（稳定引用：无变化时返回同一对象，供宿主 Object.is 抑制重复发布）。 */
  const baseViewOf = () => {
    if (viewDirty) {
      view = buildUnclaimedFactsView(warnMs, since, delivered, reRemindMax)
      viewDirty = false
    }
    return view
  }

  /** 任一 tracked 会话亲做中（供空会话键兜底；未接 flow 时恒 false）。 */
  const anyHandsOn = () => {
    try { return options?.anyHandsOnOf?.() === true } catch { return false }
  }

  /**
   * facts 投影值（会话级）：全局事实 + 本会话的 teamPreflightLeadHandsOn。
   *
   * 无参调用 = 旧行为（不追加 B′ 键），既有调用点 / 单测零回归；
   * 传会话 id（或带 sessionId 的投影 state）才追加该键 —— 亲做态是**会话**事实。
   * @param {string|object} [sessionIdOrState] 会话 id 或投影 state
   * @returns {object}
   */
  const viewOfFor = (sessionIdOrState) => {
    const base = baseViewOf()
    if (leadHandsOnViewBase !== base) {
      leadHandsOnViews.clear()
      leadHandsOnViewBase = base
    }
    const sessionId = typeof sessionIdOrState === 'string'
      ? sessionIdOrState
      : (typeof sessionIdOrState?.sessionId === 'string' ? sessionIdOrState.sessionId : '')
    let active = false
    try {
      // 空会话键（wire.view() 无参调用 / 老宿主）→ 任一会话亲做中即标注，
      // 避免「拿不到会话键就永远不显示」的静默失效。
      active = sessionId === '' ? anyHandsOn() : leadHandsOnOf(sessionId) === true
    } catch {
      active = false
    }
    // Issue#6 B0+：同一条 facts view 再追加本会话的派发实际路由（稳定引用 → Object.is 去重）。
    // routes 引用变化（新记录一次路由）也要使缓存失效，否则面板永远看不到新行。
    const routes = spawnRoutesOf(sessionId)
    const cached = leadHandsOnViews.get(sessionId)
    if (cached !== undefined && cached.active === active && cached.routes === routes) return cached.view
    const fresh = withSpawnRoutes(withLeadHandsOn(base, active), routes)
    if (!leadHandsOnViews.has(sessionId)) {
      while (leadHandsOnViews.size >= LEAD_HANDS_ON_VIEW_CAP) {
        const oldest = leadHandsOnViews.keys().next()
        if (oldest.done === true) break
        leadHandsOnViews.delete(oldest.value)
      }
    }
    leadHandsOnViews.set(sessionId, { active, routes, view: fresh })
    return fresh
  }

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
    /** facts 投影值（全局事实；无参 = 旧行为，不含 B′ 键）。 */
    viewOf: baseViewOf,
    /** Issue#6：facts 投影值（会话级：全局事实 + teamPreflightLeadHandsOn）。 */
    viewOfFor,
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

/**
 * 【1.3.1 W2】并发确认闸「降级放行」的模型可见提醒文案。
 *
 * 为什么需要：闸的降级分支（判定异常 / sanity 逃生阀 / 环境拿不到用户确认）过去只写
 * 宿主日志 warn，模型上下文里看不到——「闸没拦」容易被误读成「已获并发授权」。本提醒
 * 明确区分「放行」与「授权」：放行只是 fail-open 的降级结果，并发纪律与用户确认流程
 * 仍然适用。数据源是 gate.mjs 排进 gate-notice 队列的 reason（本文件只做转录，不判）。
 *
 * @param {string} reason 降级原因短语（gate.mjs 各降级分支给出）
 * @returns {string}
 */
function buildGateDegradedReminder(reason) {
  return '[team-preflight] 并发确认闸本次按放行处理（降级原因：' + reason + '）。'
    + '放行不等于已授权：并发纪律与用户确认流程仍适用；若非预期，请检查插件日志。'
}

/**
 * 【1.3.1 W2】「疑似未声明的串行降级」提醒文案。
 *
 * 语义：事后提醒，不拦截、不评判。已确认并发 N 路却长时间零派发时提示模型自查——
 * 若是有意串行（用户要求 / 错误处理）请在回复用户时说明，否则按原计划继续并发派发。
 * 这是纪律「错误不降级」的事后可见化：降级串行可以，但要向用户说明并留痕。
 *
 * @param {number} limit 用户本轮确认的并发路数上限
 * @returns {string}
 */
function buildSerialSuspectReminder(limit) {
  return '[team-preflight] 检测到疑似未声明的串行降级：本会话已确认并发 ' + limit
    + ' 路，但最后一路子代理结束后 10 分钟内无新派发。'
    + '若这是有意串行（用户要求或错误处理），请在回复用户时说明；否则按原计划继续并发派发。'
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
 * { teamPreflightUnclaimed: { warnMs: number >= 0, since: { [taskId]: finite epochMs } },
 *   teamPreflightInbox: { backlog, silenced },
 *   teamPreflightLeadHandsOn?: { active: boolean } }。
 * 校验通过后**原样返回**（viewOf 返回稳定引用，Object.is 抑制重复发布）。
 *
 * 【Issue#6】teamPreflightLeadHandsOn **可选**：旧版本发布的 view / 磁盘里恢复的
 * 历史 view 没有该键 —— 缺失合法（客户端按「不显示」降级），存在则必须是
 * { active: boolean }（形状不对仍然抛错，保持既有 wire 硬契约）。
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
    // Issue#6 B′：可选键；存在时必须是 { active: boolean }（缺失 = 旧 view，合法）。
    const handsOn = value.teamPreflightLeadHandsOn
    if (handsOn !== undefined) {
      if (handsOn === null || typeof handsOn !== 'object' || Array.isArray(handsOn)) {
        throw new TypeError('subagentTeamFacts view.teamPreflightLeadHandsOn must be an object')
      }
      if (typeof handsOn.active !== 'boolean') {
        throw new TypeError('subagentTeamFacts view.teamPreflightLeadHandsOn.active must be a boolean')
      }
    }
    // Issue#6 B0+：可选键 teamPreflightSpawnRoutes（缺失 = 旧 view，合法；存在则逐条校验）。
    // 与 LeadHandsOn 同款容错口径：**键存在但形状脏 → 照旧 throw**（wire 硬契约不弱化），
    // 只有「不挂键」才是合法的旧形态。
    const routes = value.teamPreflightSpawnRoutes
    if (routes !== undefined) {
      if (routes === null || typeof routes !== 'object' || Array.isArray(routes)) {
        throw new TypeError('subagentTeamFacts view.teamPreflightSpawnRoutes must be an object')
      }
      for (const [agentId, fact] of Object.entries(routes)) {
        if (agentId === '') {
          throw new TypeError('subagentTeamFacts view.teamPreflightSpawnRoutes keys must be non-empty agent ids')
        }
        if (fact === null || typeof fact !== 'object' || Array.isArray(fact)) {
          throw new TypeError('subagentTeamFacts view.teamPreflightSpawnRoutes entries must be objects')
        }
        if (typeof fact.provider !== 'string' || fact.provider === '') {
          throw new TypeError('subagentTeamFacts view.teamPreflightSpawnRoutes entry.provider must be a non-empty string')
        }
        if (typeof fact.model !== 'string' || fact.model === '') {
          throw new TypeError('subagentTeamFacts view.teamPreflightSpawnRoutes entry.model must be a non-empty string')
        }
        if (fact.effort !== null && typeof fact.effort !== 'string') {
          throw new TypeError('subagentTeamFacts view.teamPreflightSpawnRoutes entry.effort must be a string or null')
        }
        if (fact.source !== undefined && typeof fact.source !== 'string') {
          throw new TypeError('subagentTeamFacts view.teamPreflightSpawnRoutes entry.source must be a string')
        }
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
      // Issue#6：view 收 per-session state（host 传入 { sessionId, tick }），据此追加
      // 本会话的 teamPreflightLeadHandsOn；无 state 时退回全局事实（旧行为）。
      view: (state) => viewOf(state),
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

/* ══════════════════════════════════════════════════════════════════════════
 * Issue#6 B′/D：执行者分层护栏（lead 亲做检测 + 派发断流提醒）
 *
 * 产品契约（Issue#6 升级版）：主模型 = 决策（拆分 / 派发 / 路数 / 仲裁 / 合并）
 * + 审查（验收）；一切代码修改与生成 = 子代理。lead 越线亲做 → 派发断流 +
 * worker 闲置 + 实现细节淹没调度视图。
 *
 * 两件事共用一套**每回合**状态（turn/start 重置，与 Issue#4 的轮次去重同款生命周期）：
 *   B′ 该派不派：本回合 lead 的「白名单外写操作」≥ 3 次 且 板上仍有未领任务
 *      → 下一次工具结果注入提醒（每回合一次），并置 facts 键
 *      teamPreflightLeadHandsOn.active = true（面板「主模型亲做中」）。
 *   D 派发断流：本回合工具调用数 ≥ 10 且 本回合有子代理结束但未被消化
 *      → 注入「K 个完成未消化（含 L 个产出未验收）、M 个任务待派」提醒
 *      （每回合一次）。
 *
 * ── 为什么检测放在 lib/notice.mjs 而不是 lib/gate.mjs（选址理由）──
 *   ① 唯一能把文本送进主 agent 上下文的通道 tools/post-execute 在本模块，
 *      任务板读取 readBoardTasks 也在本模块（全模块唯一的板读取点）；
 *      gate.mjs 既没有注入通道，也不读任务板（它读的是台账）。
 *   ② 每回合去重状态（createLeadFlowState）、snapshot 信封（makeSnapshotMessage）、
 *      子代理会话白名单（childSessions）都在本模块 —— 搬到 gate 要复制三套实现，
 *      还会让 gate（派发前闸）反向依赖注入侧状态。
 *   ③ 语义边界：gate 是「派发前拦不拦」，B′/D 是「执行后提醒 + 可视化」，
 *      属于 post-execute 职责，与既有孤儿/老化提醒同一条通道。
 *
 * ── 近似口径（维护者必读；三条都是「宁可多提醒、绝不漏报」的取舍）────────
 *   · 写操作识别是**近似**：工具名 ∈ {run_code, ops_bash, edit, write} 且 args 里
 *     含非空 file_path / command 即算写操作（Issue#6 原话「edit/write 类」的落地）。
 *     ops_bash 只给 command 时无法定位目标文件（例如 `node test/test.mjs` 其实只读），
 *     也会被计入。提醒本身不改任何状态，误报的代价只是用户多看一眼。
 *   · 白名单判定是**近似**：写目标文件落在「板上任何任务声明的 writeScopes」里即算
 *     已下放（他人写域），不计入 lead 亲做。writeScopes 是 worker 的**声明**而不是
 *     运行时事实；比较按路径段做前缀判定，Windows 盘符 / MSYS 前缀已归一。
 *     目标无法定位（只有 command、没有 file_path）一律按「白名单外」计 ——
 *     无法证明已下放，就不能算合法亲做。
 *   · 「已结束未消化」的记账来源 = 宿主 subagent/end 事件（与 lib/run-registry.mjs
 *     的 end 记账同一事件源，不新增事件源）。run-registry 只维护「在跑」集合、
 *     end 即删除，无法表达「已结束但没人消化」，因此本模块按回合另记一份（只记
 *     名字，不碰 run 生命周期）；K/L/M 全是这份记录 + 任务板的派生值。
 *   · 「已结束未消化」的消化判据同样是近似：本回合内 lead 一旦派发（委派工具）
 *     或更新共享任务（team_task_update），就把此前结束的子代理视为已消化
 *     （重新派发 = 已回收结果；任务收尾 = 已验收产出）。
 * ══════════════════════════════════════════════════════════════════════════ */

/** B′ 阈值：本回合白名单外写操作达到这个数即「该派不派」。 */
export const HANDS_ON_WRITE_THRESHOLD = 3

/** D 阈值：本回合工具调用数达到这个数即「长工具链」（派发断流风险窗口）。 */
export const DISPATCH_FLOW_CALL_THRESHOLD = 10

/** 每会话状态表容量上限（与 ORPHAN_SESSION_CAP 同族，超限 FIFO 淘汰最旧）。 */
const FLOW_SESSION_CAP = 1024

/** 每会话跟踪的「已结束未消化」子代理上限（FIFO；只服务 D 的计数）。 */
const MAX_ENDED_TRACKED = 16

/** 每会话跟踪的写操作目标上限（FIFO；只服务 B′ 阈值判定）。 */
const MAX_WRITE_TRACKED = 8

/** facts 视图按会话缓存的条目上限（FIFO）。 */
const LEAD_HANDS_ON_VIEW_CAP = 256

/** 写操作工具名集合（近似口径见段头）。 */
const WRITE_TOOL_NAMES = new Set(['run_code', 'ops_bash', 'edit', 'write'])

/**
 * 「已消化」的 lead 动作：派发（委派工具）或写共享任务板。
 * @param {unknown} name 工具名
 * @returns {boolean}
 */
function isDigestionCall(name) {
  if (typeof name !== 'string' || name === '') return false
  if (isDelegationTool(name)) return true
  return name === 'team_task_update'
}

/**
 * 写操作识别（B′ 近似口径）：工具名 ∈ {run_code, ops_bash, edit, write}
 * 且 args 里含非空 file_path / command。纯函数，绝不抛错。
 * @param {unknown} name 工具名
 * @param {unknown} args 工具参数
 * @returns {boolean}
 */
export function isWriteLikeCall(name, args) {
  if (typeof name !== 'string' || !WRITE_TOOL_NAMES.has(name)) return false
  if (args === null || typeof args !== 'object' || Array.isArray(args)) return false
  if (typeof args.file_path === 'string' && args.file_path.trim() !== '') return true
  return typeof args.command === 'string' && args.command.trim() !== ''
}

/**
 * 写目标（只有带 file_path 的工具能定位；undefined = 目标未知，按白名单外计）。
 * @param {unknown} args 工具参数
 * @returns {string|undefined}
 */
export function writeTargetOf(args) {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) return undefined
  const target = args.file_path
  return typeof target === 'string' && target.trim() !== '' ? target.trim() : undefined
}

/** 路径归一：反斜杠 → 正斜杠、去 ./、去盘符 / MSYS 前缀、去尾斜杠、小写。 */
function normalizeScopePath(value) {
  if (typeof value !== 'string') return ''
  let text = value.trim().replace(/\\/g, '/')
  if (text === '') return ''
  text = text.replace(/^\.\//, '')
  text = text.replace(/^[A-Za-z]:\//, '')
  text = text.replace(/^\/[A-Za-z]\//, '')
  text = text.replace(/^\/+/, '')
  text = text.replace(/\/+$/, '')
  return text.toLowerCase()
}

/**
 * 写目标是否落在 worker 声明的写域里（近似：按路径段做前缀判定，见段头）。
 * @param {string|undefined} target 写目标文件（writeTargetOf 的结果）
 * @param {string[]} scopes 任务板声明写域（declaredWriteScopesOf 的结果）
 * @returns {boolean}
 */
export function isDelegatedWrite(target, scopes) {
  if (!Array.isArray(scopes) || scopes.length === 0) return false
  const normalizedTarget = normalizeScopePath(target)
  if (normalizedTarget === '') return false
  for (const scope of scopes) {
    const normalizedScope = normalizeScopePath(scope)
    if (normalizedScope === '') continue
    if (normalizedTarget === normalizedScope) return true
    if (normalizedTarget.startsWith(normalizedScope + '/')) return true
    if (normalizedTarget.endsWith('/' + normalizedScope)) return true
    if (normalizedTarget.includes('/' + normalizedScope + '/')) return true
  }
  return false
}

/**
 * 任务板上所有 worker 声明的写域（readBoardTasks 的纯函数后缀）。
 * @param {Array<object>|null} tasks 任务板行
 * @returns {string[]}
 */
export function declaredWriteScopesOf(tasks) {
  const scopes = []
  if (!Array.isArray(tasks)) return scopes
  for (const task of tasks) {
    const raw = task?.writeScopes
    if (!Array.isArray(raw)) continue
    for (const item of raw) {
      if (typeof item === 'string' && item.trim() !== '') scopes.push(item.trim())
    }
  }
  return scopes
}

/** B′ 注入文案（Issue#6 B 原案；N 路并发在 gate 内存态，本模块不 import gate）。 */
function buildLeadHandsOnReminder(unclaimedCount, directWriteCount) {
  return '[team-preflight] 共享任务板上仍有 ' + unclaimedCount + ' 个任务未被领取，而主会话本回合已连续直接编辑文件 '
    + directWriteCount + ' 次——若这些编辑属于可下放的实现工作，请派发 worker 领取；'
    + '若是仲裁/合并类必要亲做，请在计划或回复中说明。'
}

/** D 注入文案（任务板可读：K / L / M 都可算）。 */
function buildDispatchFlowReminder(endedCount, unverifiedCount, pendingCount) {
  return '[team-preflight] 本回合已有 ' + endedCount + ' 个子代理完成但未被消化（含 '
    + unverifiedCount + ' 个产出未验收），' + pendingCount + ' 个共享任务待派——建议先回收/分派，再继续亲做。'
}

/** D 注入文案（任务板不可读：只报 K，不臆造 M/L）。 */
function buildDispatchFlowReminderWithoutBoard(endedCount) {
  return '[team-preflight] 本回合已有 ' + endedCount + ' 个子代理完成但未被消化——建议先回收/分派，再继续亲做。'
}

/**
 * 创建执行者分层护栏的**每会话**状态（纯内存、无 I/O、无 ctx 依赖，便于单测）。
 *
 * 语义（与 Issue#4 轮次去重同款生命周期）：
 *   turn/start      → 本会话状态整体重置（新回合从 0 开始）；
 *   tools/post-execute → noteToolCall 累加本回合工具调用数 / 写操作目标；
 *   subagent/end    → noteEndedSubagent 记「本回合结束的子代理」（D 的 K）；
 *   派发 / team_task_update → 视为消化：清空写操作与结束队列（B′/D 复位）。
 *
 * 各表都有容量上限（与 ORPHAN_SESSION_CAP 同族，FIFO 淘汰最旧）。
 * @param {number} [cap] 会话表容量上限（测试可注入小值）
 */
export function createLeadFlowState(cap = FLOW_SESSION_CAP) {
  const limit = Number.isFinite(cap) && cap > 0 ? Math.floor(cap) : FLOW_SESSION_CAP
  /** parent session key → 本回合状态。 */
  const bySession = new Map()

  const freshEntry = () => ({
    calls: 0,
    writes: [],
    ended: [],
    handsOn: false,
    handsOnAlerted: false,
    flowAlerted: false,
  })

  const makeRoom = (key) => {
    if (bySession.has(key)) return
    while (bySession.size >= limit) {
      const oldest = bySession.keys().next()
      if (oldest.done === true) break
      bySession.delete(oldest.value)
    }
  }

  const entryOf = (key) => {
    let entry = bySession.get(key)
    if (entry === undefined) {
      makeRoom(key)
      entry = freshEntry()
      bySession.set(key, entry)
    }
    return entry
  }

  const pushBounded = (list, item, max) => {
    list.push(item)
    while (list.length > max) list.shift()
  }

  return {
    /** turn/start：本回合状态整体重置（与 Issue#4 的轮次去重同款）。 */
    noteTurnStart(key) {
      makeRoom(key)
      bySession.set(key, freshEntry())
    },
    /**
     * 记一次工具调用（lead 会话），返回本回合计数快照。
     * 派发 / team_task_update 视为「消化」：清空写操作计数与结束队列（B′/D 复位），
     * 但 calls 不清（「本回合工具调用数」的语义是整回合累计）。
     * @param {string} key 会话键
     * @param {unknown} name 工具名
     * @param {unknown} args 工具参数
     */
    noteToolCall(key, name, args) {
      const entry = entryOf(key)
      entry.calls += 1
      if (isDigestionCall(name)) {
        entry.writes.length = 0
        entry.ended.length = 0
        entry.handsOn = false
        return entry
      }
      if (isWriteLikeCall(name, args)) pushBounded(entry.writes, writeTargetOf(args), MAX_WRITE_TRACKED)
      return entry
    },
    /** 记「本回合结束了一个子代理」（D 的 K；name 供算 L 用）。 */
    noteEndedSubagent(key, name) {
      const entry = entryOf(key)
      pushBounded(entry.ended, { name: nonEmptyStringOf(name) ?? '', at: Date.now() }, MAX_ENDED_TRACKED)
    },
    /** 本回合计数快照（写操作目标 / 已结束子代理都返回副本，调用方只读）。 */
    countsOf(key) {
      const entry = bySession.get(key)
      if (entry === undefined) return { calls: 0, writes: [], ended: [] }
      return { calls: entry.calls, writes: entry.writes.slice(), ended: entry.ended.slice() }
    },
    /** 置「主模型亲做中」事实（facts 键 teamPreflightLeadHandsOn.active 的真相源）。 */
    setHandsOn(key, active) {
      entryOf(key).handsOn = active === true
    },
    /** 本会话是否处在亲做态。 */
    handsOnOf(key) {
      const entry = bySession.get(key)
      return entry !== undefined && entry.handsOn === true
    },
    /** 任一（主）会话是否亲做中 —— facts 视图拿不到会话键时的兜底。 */
    anyHandsOn() {
      for (const entry of bySession.values()) if (entry.handsOn === true) return true
      return false
    },
    /** 本回合是否已就 B′ 提醒过（取走语义：只在真要注入时调用）。 */
    takeHandsOnAlert(key) {
      const entry = entryOf(key)
      if (entry.handsOnAlerted) return false
      entry.handsOnAlerted = true
      return true
    },
    /** 本回合是否已就 D 提醒过（取走语义）。 */
    takeFlowAlert(key) {
      const entry = entryOf(key)
      if (entry.flowAlerted) return false
      entry.flowAlerted = true
      return true
    },
    clear() {
      bySession.clear()
    },
    /** 诊断 / 单测：会话表条目数（容量断言用；不参与业务）。 */
    sizes() {
      return { sessions: bySession.size }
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
 * Issue#6 起同一注入通道再承担 B′/D 两条提醒（见上方「执行者分层护栏」段头）：
 *   · lead-hands-on  —— 该派不派（白名单外写操作 ≥ 3 + 板上仍有未领任务）；
 *   · dispatch-flow  —— 派发断流（本回合工具调用 ≥ 10 + 有结束未消化的子代理）。
 * 两条共用本函数的每回合状态表（createLeadFlowState）与既有 snapshot 信封。
 *
 * @param {object} ctx cordis context
 * @param {(event: string, fn: Function) => void} listen 统一的监听器登记函数
 * @param {object} aging createUnclaimedAging 的返回值（未认领老化状态 + facts 视图）
 * @param {object} flow createLeadFlowState 的返回值（B′/D 的每回合状态）
 * @returns {{ clear: () => void }} 清理全部状态表的句柄（卸载时调用）
 */
function installOrphanDetection(ctx, listen, aging, flow) {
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

  /**
   * Issue#6 B′/D 判定（在既有 post-execute 监听器内调用一次）。
   *
   * 只做判定 + 取走「本回合已提醒」标记；不读板、不注入 —— 板读取经 boardOf 惰性触发
   * （B′ 与 D 各自只在阈值命中时读一次，未命中零 I/O），注入由调用方并入既有 snapshot。
   *
   * @param {string} key 父会话 key（lead）
   * @param {() => (Array<object>|null)} boardOf 任务板惰性读取器（同一次 post-execute 内缓存）
   * @returns {Array<{name: string, text: string}>} 需要注入的 sections（可能为空）
   */
  const dispatchFlowSectionsOf = (key, boardOf) => {
    const sections = []
    const counts = flow.countsOf(key)
    // ── B′ 该派不派：白名单外写操作 ≥ 阈值 且 板上仍有未领任务 ──
    let handsOn = false
    if (counts.writes.length >= HANDS_ON_WRITE_THRESHOLD) {
      const tasks = boardOf() ?? []
      const unclaimed = unclaimedTasksOf(tasks)
      if (unclaimed.length > 0) {
        const scopes = declaredWriteScopesOf(tasks)
        let directWrites = 0
        for (const target of counts.writes) {
          if (target === undefined || !isDelegatedWrite(target, scopes)) directWrites += 1
        }
        if (directWrites >= HANDS_ON_WRITE_THRESHOLD) {
          handsOn = true
          if (flow.takeHandsOnAlert(key)) {
            sections.push({ name: 'lead-hands-on', text: buildLeadHandsOnReminder(unclaimed.length, directWrites) })
          }
        }
      }
    }
    // facts 键真相源：任务被领取（未领归零）或派发后本函数会把 handsOn 置回 false。
    flow.setHandsOn(key, handsOn)
    // ── D 派发断流：本回合工具调用 ≥ 阈值 且 有结束未消化的子代理 ──
    if (counts.calls >= DISPATCH_FLOW_CALL_THRESHOLD && counts.ended.length > 0) {
      if (flow.takeFlowAlert(key)) {
        const board = boardOf()
        if (board === null) {
          sections.push({ name: 'dispatch-flow', text: buildDispatchFlowReminderWithoutBoard(counts.ended.length) })
        } else {
          // L（产出未验收）= 结束未消化的子代理名下仍挂 in_progress 的任务数；
          // M（待派）= 板上未领任务数（与 B′ 同一判据 isUnclaimedTask）。
          const names = new Set()
          for (const item of counts.ended) if (item.name !== '') names.add(item.name)
          let unverified = 0
          for (const task of board) {
            if (task?.status !== 'in_progress') continue
            if (names.has(task.ownerId)) unverified += 1
          }
          sections.push({
            name: 'dispatch-flow',
            text: buildDispatchFlowReminder(counts.ended.length, unverified, unclaimedTasksOf(board).length),
          })
        }
      }
    }
    return sections
  }

  // ── 触发点 1：turn/start —— 新一轮开始，最容易发现上一批遗留孤儿 ──
  listen('session/event', (session, event) => {
    try {
      if (event?.type !== 'turn/start') return
      const key = sessionKeyOf(session)
      if (key === undefined) return
      state.noteTurnStart(key)
      // Issue#6：B′/D 的每回合计数同回合重置（与孤儿去重同款生命周期）。
      flow.noteTurnStart(key)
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
      // Issue#6 D：记「本回合结束的子代理」——派发断流提醒的 K。
      // 与 noteUnaccountedTasks 同一触发点（subagent/end），不新增监听器（监听器计数零漂移）。
      flow.noteEndedSubagent(key, info?.name)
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
      // B2：子代理每次执行工具都刷新「最后工具活动时间」——看门狗判死前的存活证据
      // （v-gate 长回合轮询日志即靠这条信号避免误判）。父会话 / 未知会话 id 是 no-op。
      noteStuckToolActivity(key)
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
      // ④ Issue#6 B′/D：执行者分层护栏（同一注入通道 + 同一条 snapshot）。
      // 放在既有三条提醒之后：既有 sections 的顺序 / 文案一字不动（零回归），
      // 新提醒只在命中时追加在末尾。子代理会话不参与（与老化提醒同一白名单）。
      if (!childSessions.has(key)) {
        // 先记本次调用（calls / 写操作 / 派发消化），再判定 —— 「第 3 次写操作」的
        // 工具结果本身就是「下一次工具结果」，提醒必须在这一次就出现。
        flow.noteToolCall(key, exec?.name, exec?.arguments)
        // 任务板每次判定都**现读**：listTasks 是内存操作，而「任务被领取 / 派发后
        // 亲做标注要消失」要求看到最新状态（复用上面按节流读到的旧板会漏掉变化）。
        sections.push(...dispatchFlowSectionsOf(key, () => readBoardTasks(ctx, agent)))
      }
      // ⑤ B2 卡死看门狗：定时器检测到的「无回执」提醒在此刻注入（与上面各条同一
      // snapshot 通道、同一个 makeRawSnapshotMessage 信封）。只消费当前会话队列——
      // 子代理会话的 key 与它 parentSessionId 不同，天然不会串到子代理上下文。
      for (const stuckText of drainStuckNotices(ctx, key)) {
        sections.push({ name: 'stuck-watchdog', text: stuckText })
      }
      // ⑥ 【1.3.1 W2】并发确认闸的降级 / 疑似串行降级提醒（gate-notice 队列，读后清）。
      // 与 ⑤ 同一注入时机、同一条 snapshot 通道：
      //   · gate-degraded  —— 本次派发经过了闸的「降级放行」路径（异常 / 逃生阀 / 环境不可用）；
      //   · serial-suspect —— 已确认并发 N 路，但最后一路结束后 10 分钟无新派发（事后提醒）。
      // 队列为空（正常放行 / 拦截路径）→ 不追加任何 section，零噪声。
      // 只消费当前会话队列：子代理会话 key 与父会话不同，天然不会串到子代理上下文。
      const gateNotices = drainGateNotices(key)
      if (gateNotices.degraded !== undefined) {
        sections.push({ name: 'gate-degraded', text: buildGateDegradedReminder(gateNotices.degraded.reason) })
      }
      if (gateNotices.serialSuspect !== undefined) {
        sections.push({ name: 'serial-suspect', text: buildSerialSuspectReminder(gateNotices.serialSuspect.limit) })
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
      // Issue#6：B′/D 的每回合状态与既有三表同批清理（卸载后不残留亲做态）。
      flow.clear()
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

  // ── 1b（Issue#6）：执行者分层护栏的每回合状态（B′/D）──
  // 先于 aging 创建：facts 视图要读它的「本会话是否亲做中」。
  const flow = createLeadFlowState()

  // ── 2. 孤儿 + 未认领老化 + 结束未记账检测（Issue#2）──
  // Issue#4 提醒收件箱：reRemindSeconds / reRemindMax 透传（缺省 300 / 3；0 = 关闭重投）。
  // Issue#6：leadHandsOnOf / anyHandsOnOf 接 flow —— facts 视图据此追加
  // teamPreflightLeadHandsOn（会话级）；不传时（老调用点）键缺失、行为零变化。
  const aging = createUnclaimedAging({
    unclaimedWarnSeconds: options?.unclaimedWarnSeconds,
    reRemindSeconds: options?.reRemindSeconds,
    reRemindMax: options?.reRemindMax,
    leadHandsOnOf: (sessionId) => flow.handsOnOf(sessionId),
    anyHandsOnOf: () => flow.anyHandsOn(),
  })
  const orphanState = installOrphanDetection(ctx, listen, aging, flow)

  // ── 3. facts 契约键 teamPreflightUnclaimed → 客户端投影（可选服务，缺失静默）──
  // Issue#6：view 收 per-session state → 同一投影里带上 teamPreflightLeadHandsOn。
  const disposeFactsProjection = installUnclaimedFactsProjection(ctx, (state) => aging.viewOfFor(state))

  // ── 卸载：摘除本模块登记的全部监听器 + 清空去重状态 + 摘投影句柄 ──
  return () => {
    for (const off of disposers.splice(0)) {
      try { off() } catch { /* ctx 已销毁时忽略 */ }
    }
    orphanState.clear()
    aging.clear()
    disposeFactsProjection()
    // Issue#6 B0+：派发实际路由 facts 同批清理（卸载后不残留旧路由行）。
    resetSpawnRouteFacts()
  }
}

/**
 * 观察最终工具结果：识别「注入导致工具拒收」并给出归因。
 *
 * 【A 类修复批次 W3 · B1】旧实现裸 `ctx.on('tools/result', ...)` 丢弃返回值，
 * 卸载时无 disposer 可摘监听（与 installPostExecuteNotice 的 createListenerBag
 * 卸载纪律不一致）。现返回 disposer：装配侧调用方负责在卸载时执行
 * 生产接线已由 W7 完成（lib/index.js apply 内接住 disposer 并并入既有
 * ctx.effect 清理闭包，锚 M127 钉住），W3 遗留的「写域外待并入」已闭环。
 *
 * @param {object} ctx cordis context
 * @returns {() => void} 卸载：摘除 tools/result 监听（幂等；ctx 已销毁 / 测试替身
 *   `on` 未返回 off 时安全 no-op）
 */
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
  //
  // B1：保留 off（Cordis ctx.on 的返回值即摘除函数），交还给调用方做卸载。
  const off = ctx.on('tools/result', (exec, result) => {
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
  return () => {
    if (typeof off !== 'function') return
    try { off() } catch { /* ctx 已销毁时摘除可能抛错，卸载不冒泡 */ }
  }
}
