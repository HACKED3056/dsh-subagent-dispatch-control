/**
 * plan-first 并发闸（【变更 2026-11-27 plan-first】；【变更 2026-11-28 NEW-1/W2-F-01】）
 *
 * 目的：并发派发必须先经 DSH 官方 plan mode —— 模型先 /plan 进入计划模式，
 * 与用户确定计划后用 exit_plan_mode 提交，官方 Plan review 卡批准之后，
 * suggest_concurrency 才按批准的计划路数放行（并顺带解锁既有并发闸）。
 *
 * 三个角色：
 *   · notePlanIntent / readPlanIntent —— suggest_concurrency 首次进入 plan 分支时
 *     记录「本会话有计划意图（含推荐路数）」，TTL 内有效。**推荐路数只用于提示**：
 *     绝不进入批准记录、绝不用于授权（NEW-1 硬纪律）。
 *   · installPlanGate —— 监听 tools/execute 上的 exit_plan_mode：宿主 Plan review
 *     卡返回且 result.approved === true 且无错误时，从**计划正文**解析显式并发路数
 *     （解析不到 → 保守 1），写 planApprovals；计划正文显式 ≥ 2 路时同步
 *     markConcurrencyConfirmed（官方批准后按该上限放行）。
 *   · readPlanApproval / consumePlanApproval —— suggest_concurrency 下次调用读取批准
 *     记录：有 → 按批准路数放行（读后即焚）；无且仍在计划模式 → 拦下并引导先提交计划。
 *
 * 批准语义（【变更 2026-11-28 NEW-1 / W2-F-01】）：
 *   · 只有宿主 exit_plan_mode 结果 **显式 approved === true**（且无 isError）才写批准；
 *     用户取消（approved:false）/ Keep planning / 提交报错一律不写批准、不解锁并发；
 *   · 批准路数**只来自计划正文的显式路数**；解析不到 → 保守 1；
 *     推荐路数（planIntents）只用于提示文案，**绝不参与授权**；
 *   · 计划显式串行/单路语义（「改为串行执行」「按单路执行」「只派 1 个」）→ lanes 1，
 *     且不 markConcurrencyConfirmed；
 *   · 计划显式 ≥ 2 路 → 按批准路数 markConcurrencyConfirmed（与是否有 intent 无关）。
 *
 * 纪律：
 *   · 模块零 I/O（不读盘、不读 ctx、不碰网络）；状态全在内存 Map；
 *   · 全部入口 try/catch 静默降级（可选服务一律 ctx.get?.() 同款纪律）；
 *   · 会话键与 services.mjs 的 sessionKeyOf 同款归一化（agent.session 取 id / sessionId）；
 *   · Map 容量上限（FIFO 淘汰），防长会话跨会话无限增长（与确认纪元 512 上限同族）。
 *
 * Issue#6 A0（执行者分层，2026-12-05）落点核对：本模块**不含**计划模板 / 提示文本，
 * 只做「计划正文 → 显式路数」的解析与批准记录（planText 原样存回，不生成文案）。
 * 计划模板的固定段（原任务 / 并发建议 / 依据 / 结尾句 + 执行者契约句
 * PLAN_EXECUTOR_CONTRACT）在 lib/tools.mjs 的 planSeedLineOf 与计划入口回执里，
 * 因此本文件不改（无模板可加），仅此注明避免后续误以为漏改。
 *
 * Issue#6 第二批 A0+（执行者契约补第三维「模型档」，2026-12-05）落点核对：同上 ——
 *   · 契约句扩展（及模型档 provider/model/effort；未写明的路按 tier 绑定档执行）
 *     落在 lib/tools.mjs 的 PLAN_EXECUTOR_CONTRACT 单一常量；
 *   · 卡片「各路模型档：」段与 question 首句落在 tools.mjs 的
 *     buildConcurrencyCardSegments / buildConcurrencyAskRequest（取数 resolveLaneTierOf
 *     复用 resolveEffectiveRoute + tier 绑定链，零第二实现）；
 *   · 本模块仍然**没有**计划模板 / 模型档文案可改，故代码零改动，仅补此条落点记录。
 *
 * Issue#1 M1-W1（计划结构化解析，2026-12-05）落点核对：
 *   · 节点表解析纯函数 parsePlanWorkflow 落在 lib/workflow-plan.mjs（本模块单向 import）；
 *   · 批准写入分支在既有 {lanes, at, planText, lanesSource} 基础上**可选**追加 workflow
 *     字段（解析为 null 时键缺席，不是 null）；readPlanApproval / consumePlanApproval 带回；
 *   · 既有字段与行为逐字不变（路数解析、markConcurrencyConfirmed、串行下调、TTL 全不动）。
 *
 * Issue#7 R3（plan-gate 模型档缺失软提示，2026-12-06）落点：
 *   · 纯函数 isModelTierMissing(planText) 落本模块（多路语义且无模型档痕迹 → true）；
 *   · 批准写入分支在批准条目上**可选**追加 modelTierNotice 字段（提示行文案常量
 *     PLAN_MODEL_TIER_NOTICE）；readPlanApproval / consumePlanApproval 原样带回，供批准回执
 *     方向的消费方（tools.mjs / dispatch 回执，本工位写域禁改）渲染；
 *   · 软强制：只提示、不拦截——不写批准之外的任何状态，不改变放行路数、不影响解锁/下调。
 */

import { markConcurrencyConfirmed, downscaleConcurrencyConfirmation } from './gate.mjs'
// Issue#1 M1-W1：计划结构（节点表）解析，依赖方向 plan-gate → workflow-plan（单向）。
import { parsePlanWorkflow } from './workflow-plan.mjs'

/** 计划意图 / 计划批准的通用 TTL：30 分钟（会话内足够长，跨天必过期）。 */
const PLAN_GATE_TTL_MS = 30 * 60 * 1000

/** 两个 Map 的容量上限；超出按插入序淘汰最旧（FIFO，与确认纪元 512 同族）。 */
const PLAN_GATE_CAP = 256

/**
 * 会话键 → 计划意图 { lanes, at }。
 * lanes：suggest_concurrency 当时推荐的并发路数。**只用于提示**（NEW-1：绝不作授权回退）。
 * @type {Map<string, {lanes: number, at: number}>}
 */
const planIntents = new Map()

/**
 * 会话键 → 计划批准 { lanes, at, planText, lanesSource, workflow? }。
 * planText：exit_plan_mode 提交的计划原文（readPlanApproval 原样带回，不解析第二份）。
 * lanesSource：路数来源（'explicit' | 'serial' | 'unparsed'），供工具层批准文案披露
 *   「计划正文未解析到路数 / 显式串行」用；**不含推荐路数本身**（NEW-1）。
 * workflow（Issue#1 M1-W1，可选）：parsePlanWorkflow(planText) 的解析结果
 *   { nodes, edges, parseWarnings }；计划无「计划结构：」段（解析为 null）时**键缺席**
 *   （不是 null，消费方用 Object.hasOwn / ?. 区分）。
 * modelTierNotice（Issue#7 R3，可选）：计划含多路派发但正文未写明模型档时附加的软提示行
 *   （PLAN_MODEL_TIER_NOTICE 全文）；不需要提示时**键缺席**（不是空串，同 workflow 纪律）。
 * @type {Map<string, {lanes: number, at: number, planText: string, lanesSource: string, workflow?: object, modelTierNotice?: string}>}
 */
const planApprovals = new Map()

/**
 * 会话键归一化（与 services.mjs 的 sessionKeyOf 同款：agent.session 取 id / sessionId；
 * 也直接接受字符串键，方便测试与 installPlanGate 的 exec.agent 直调）。
 * @param {object|string} agentOrKey
 * @returns {string|undefined}
 */
function sessionKeyOf(agentOrKey) {
  if (typeof agentOrKey === 'string') return agentOrKey === '' ? undefined : agentOrKey
  try {
    const session = agentOrKey?.session
    const id = session?.id ?? session?.sessionId
    return typeof id === 'string' && id !== '' ? id : undefined
  } catch {
    return undefined
  }
}

/** 带容量上限的写入：超出上限时按插入序淘汰最旧（Map 迭代序即插入序）。 */
function rememberBounded(map, key, value) {
  if (map.size >= PLAN_GATE_CAP && !map.has(key)) {
    const oldest = map.keys().next()
    if (!oldest.done) map.delete(oldest.value)
  }
  map.set(key, value)
}

/** 读取并顺手回收过期条目（TTL 过期 = 没写过）。 */
function readLive(map, key, now) {
  const entry = map.get(key)
  if (entry === undefined) return undefined
  if (now - entry.at > PLAN_GATE_TTL_MS) {
    map.delete(key)
    return undefined
  }
  return entry
}

/**
 * 记录「本会话有并发计划意图」。suggest_concurrency 进入 plan 分支时调用；
 * 失败静默（agent 无会话键 / 非法 lanes 照记为 0，读取侧只作提示）。
 * **注意（NEW-1）**：本表的 lanes 是评分器推荐值，只用于 /plan 种子文案与提示，
 * 绝不作为 planApprovals 的路数来源，也绝不参与 markConcurrencyConfirmed。
 * @param {object|string} agent
 * @param {number} [lanes] 建议并发路数（非有限数值回退 0）
 * @param {number} [now] 时间戳（测试可注入固定时钟）
 */
export function notePlanIntent(agent, lanes, now = Date.now()) {
  try {
    const key = sessionKeyOf(agent)
    if (key === undefined) return
    rememberBounded(planIntents, key, { lanes: Number.isFinite(lanes) && lanes > 0 ? Math.floor(lanes) : 0, at: now })
  } catch { /* 静默降级：意图记录失败绝不影响建议文本 */ }
}

/**
 * 读取本会话的计划意图（未记录 / 已过期 / 无会话键 → undefined）。
 * **@internal 测试/诊断专用**（生产只写不读；推荐值不参与授权）。
 * @param {object|string} agent
 * @param {number} [now] 时间戳（测试可注入固定时钟）
 * @returns {{lanes: number, at: number}|undefined}
 */
export function readPlanIntent(agent, now = Date.now()) {
  try {
    const key = sessionKeyOf(agent)
    if (key === undefined) return undefined
    const entry = readLive(planIntents, key, now)
    return entry === undefined ? undefined : { lanes: entry.lanes, at: entry.at }
  } catch {
    return undefined
  }
}

/**
 * 读取本会话的计划批准（未批准 / 已过期 / 无会话键 → undefined）。
 * **不消费**：消费走 consumePlanApproval（读后即焚，一次批准只放行一次并发）。
 * Issue#1 M1-W1：计划含「计划结构：」段时带回 workflow（parsePlanWorkflow 结果）；
 * 无节点表 → workflow 键缺席（不是 null）。
 * Issue#7 R3：批准带软提示行时同步带回 modelTierNotice（不需要提示 → 键缺席）。
 * @param {object|string} agent
 * @param {number} [now] 时间戳（测试可注入固定时钟）
 * @returns {{lanes: number, at: number, planText: string, lanesSource: string, workflow?: object, modelTierNotice?: string}|undefined}
 */
export function readPlanApproval(agent, now = Date.now()) {
  try {
    const key = sessionKeyOf(agent)
    if (key === undefined) return undefined
    const entry = readLive(planApprovals, key, now)
    if (entry === undefined) return undefined
    const snapshot = {
      lanes: entry.lanes,
      at: entry.at,
      planText: entry.planText,
      lanesSource: entry.lanesSource,
    }
    // workflow / modelTierNotice 可选字段：键缺席语义（不是 null / 空串），消费方用 Object.hasOwn 区分。
    if (entry.workflow !== undefined) snapshot.workflow = entry.workflow
    if (entry.modelTierNotice !== undefined) snapshot.modelTierNotice = entry.modelTierNotice
    return snapshot
  } catch {
    return undefined
  }
}

/**
 * 消费本会话的计划批准（读后即焚）：返回批准并删除记录，下次调用回 undefined。
 * 一次计划批准只放行一轮并发派发；要再并发，重新 /plan 提交。
 * Issue#1 M1-W1：带回语义与 readPlanApproval 一致（workflow 键仅在节点表解析成功时存在）。
 * Issue#7 R3：modelTierNotice 带回语义同上（键仅在需要提示时存在）。
 * @param {object|string} agent
 * @param {number} [now] 时间戳（测试可注入固定时钟）
 * @returns {{lanes: number, at: number, planText: string, lanesSource: string, workflow?: object, modelTierNotice?: string}|undefined}
 */
export function consumePlanApproval(agent, now = Date.now()) {
  try {
    const key = sessionKeyOf(agent)
    if (key === undefined) return undefined
    const entry = readLive(planApprovals, key, now)
    if (entry === undefined) return undefined
    planApprovals.delete(key)
    const snapshot = {
      lanes: entry.lanes,
      at: entry.at,
      planText: entry.planText,
      lanesSource: entry.lanesSource,
    }
    if (entry.workflow !== undefined) snapshot.workflow = entry.workflow
    if (entry.modelTierNotice !== undefined) snapshot.modelTierNotice = entry.modelTierNotice
    return snapshot
  } catch {
    return undefined
  }
}

/* ── 计划正文路数解析（【变更 2026-11-28 NEW-2】）──────────────────────────
 *
 * 旧实现只认「并发 N 路」「N 路并发」两种写法；实测「第一波 7 个并发」
 * 「第一层 7 个工位并发」全部漏判 → 被降为 1 路（NEW-2）。
 * 现按「数字紧邻并发/并行/路/波次」的宽松句式识别，覆盖：
 *   · 并发 N 路 / N 路并发 / 并发 N 个（工位）/ 并行 N 路
 *   · N 个（工位/子代理/任务）并发 | 并行
 *   · N 路（任意上文） / 第一波|批|层|轮 N 个
 *   · N 个工位同时|一起
 * 并识别显式串行/单路语义（串行 / 单路 / 单线程 / 不并发 / 只派 1 个）→ 1 路。
 * 语义：显式路数与串行语义同时出现时，以**后出现**者为准（「改为串行」是修正）；
 * 两处显式路数取第一处（既有 §2.3 契约）。纯数字相邻的「N 个文件」不算路数
 * （文件数 ≠ 并发路数；宁可保守取 1，不可放大授权）。
 */

/** 显式并发路数句式；每个正则的第 1 个捕获组是路数。 */
const EXPLICIT_LANE_PATTERNS = [
  /并发\s*(\d+)\s*路/g,
  /(\d+)\s*路并发/g,
  /(?:并发|并行)\s*(\d+)\s*(?:个|名|位|条|支|路|线程|工位)?/g,
  /(\d+)\s*(?:个|名|位|条|支|路)?\s*(?:工位|子代理|任务|线程)?\s*(?:并发|并行)/g,
  /(\d+)\s*路/g,
  /第[一二三四五六七八九十百\d]+(?:波|批|层|轮|梯队)\s*(\d+)\s*(?:个|名|位|条|支|路|工位)?/g,
  /(\d+)\s*(?:个|名|位)\s*(?:工位|子代理|任务|agent)?\s*(?:同时|一起)/g,
]

/** 显式串行/单路语义句式（命中即「用户要串行」，路数只能 1）。 */
const SERIAL_PATTERNS = [
  /串行/g,
  /单路/g,
  /单线程/g,
  /(?:不要|不再|不|勿|无需|不必)\s*并发/g,
  /只(?:派|开|起|用|跑|发)?\s*(?:1|１|一)\s*(?:个|路|位|名|条)/g,
]

/**
 * 找计划文本里第一处**有效**（N > 0）的显式路数。
 * @param {string} planText
 * @returns {{index: number, lanes: number}|undefined}
 */
function firstExplicitLane(planText) {
  let best
  for (const pattern of EXPLICIT_LANE_PATTERNS) {
    for (const match of planText.matchAll(pattern)) {
      const lanes = Number.parseInt(match[1], 10)
      if (!Number.isFinite(lanes) || lanes <= 0) continue
      if (best === undefined || match.index < best.index) best = { index: match.index, lanes }
    }
  }
  return best
}

/**
 * 找计划文本里第一处显式串行/单路语义的下标。
 * @param {string} planText
 * @returns {number|undefined}
 */
function firstSerialIndex(planText) {
  let best
  for (const pattern of SERIAL_PATTERNS) {
    for (const match of planText.matchAll(pattern)) {
      if (best === undefined || match.index < best) best = match.index
    }
  }
  return best
}

/**
 * 解析计划正文的路数意图（内部）：返回 { lanes, source }。
 *   · source='explicit'：显式 N 路（N > 0）；
 *   · source='serial'：显式串行/单路 → lanes 1；
 *   · source='unparsed'：解析不到 → lanes undefined（调用方保守取 1）。
 * @param {string} planText
 * @returns {{lanes: number|undefined, source: 'explicit'|'serial'|'unparsed'}}
 */
function parsePlanLaneIntent(planText) {
  try {
    if (typeof planText !== 'string' || planText === '') return { lanes: undefined, source: 'unparsed' }
    const explicit = firstExplicitLane(planText)
    const serialAt = firstSerialIndex(planText)
    // 显式路数出现在串行语义之后（如「先串行做 A，再并发 3 路做 B」）→ 以显式路数为准；
    // 串行语义出现在显式路数之后（如「先并发 8 路，后来改为串行」）→ 以串行为准（1 路）。
    if (explicit !== undefined && (serialAt === undefined || explicit.index > serialAt)) {
      return { lanes: explicit.lanes, source: 'explicit' }
    }
    if (serialAt !== undefined) return { lanes: 1, source: 'serial' }
    return { lanes: undefined, source: 'unparsed' }
  } catch {
    return { lanes: undefined, source: 'unparsed' }
  }
}

/**
 * 从计划文本解析显式并发路数（NEW-2 覆盖表见文件头）。
 * 找不到 / 非字符串 / 显式「0 路」→ undefined（调用方保守取 1，绝不回退推荐值）；
 * 显式串行/单路语义 → 1；多处出现取第一处。
 * @param {string} planText
 * @returns {number|undefined}
 */
export function inferLanesFromPlan(planText) {
  return parsePlanLaneIntent(planText).lanes
}

/* ── 模型档缺失软提示（【Issue#7 R3】）────────────────────────────────────
 *
 * 背景：A0+ 契约句已要求「每路模型档（provider/model/effort）」；本批升级为**软强制**：
 * 计划正文含多路派发却未写明模型档时，在批准回执方向给一行提示，**不拦截**（NEW-1
 * 计划正文裁决原则，不做硬闸）。
 *
 * 检测口径（与问题单逐字一致，宁可漏报提示、不可误报）：
 *   · 多路语义：复用 inferLanesFromPlan（显式 N 路）且 N ≥ 2；单路/串行/解析不到 → false；
 *   · 模型档痕迹：provider / model /「模型档」任一出现即视为已写（不区分大小写）；
 *   · 提示文案本身是单一常量，避免多处复制漂移。
 */

/** 计划正文「多路派发但未写明模型档」的软提示行（单一文案源；只提示、不拦截）。 */
export const PLAN_MODEL_TIER_NOTICE = '提示：计划正文含多路派发但未写明模型档（provider/model/effort）；未写明的路将按 tier 绑定档执行，无绑定时为父路由继承。建议在计划中补写各路模型档。'

/** 模型档痕迹检测词：provider / model /「模型档」任一出现即视为已写。 */
const MODEL_TIER_TRACE_PATTERN = /provider|model|模型档/i

/**
 * 判定计划正文是否「含多路派发但未写明模型档」（Issue#7 R3 纯函数）。
 *
 * 语义：多路（inferLanesFromPlan ≥ 2）且正文无任何模型档痕迹 → true；否则 false。
 * 误报边界：单路/串行/解析不到路数 → false（单路官方自包含，不需要逐路模型档）；
 * 非字符串/空串 → false；函数内部异常 → false（提示是加法，失败绝不升级为拦截）。
 * @param {string} planText 计划正文（exit_plan_mode 提交原文）
 * @returns {boolean}
 */
export function isModelTierMissing(planText) {
  try {
    if (typeof planText !== 'string' || planText === '') return false
    const lanes = inferLanesFromPlan(planText)
    if (lanes === undefined || lanes < 2) return false
    return !MODEL_TIER_TRACE_PATTERN.test(planText)
  } catch {
    return false
  }
}

/**
 * 判定宿主 exit_plan_mode 的返回是否代表**用户已批准**（W2-F-01）。
 *
 * 宿主 dsh-plan-mode/lib/index.js：用户点 Approve 后 execute 返回 {approved:true}；
 * 用户取消（ASK_CANCELLED）返回 {approved:false}；Keep planning 直接抛错。
 * 本函数只认显式 approved === true 且无 isError；兼容结果包在 {value:{approved}} 的形态。
 * 其余（undefined / 非对象 / approved:false / isError:true / 未知形状）一律 false——
 * 批准语义宁可少写（fail-closed），绝不把用户取消当批准。
 * @param {unknown} result
 * @returns {boolean}
 */
function isApprovedPlanResult(result) {
  try {
    if (result === null || typeof result !== 'object') return false
    if (result.isError === true) return false
    const value = result.value
    if (value !== null && typeof value === 'object' && value.isError === true) return false
    const approved = result.approved !== undefined ? result.approved : value?.approved
    return approved === true
  } catch {
    return false
  }
}

/**
 * 安装 plan-first 闸：在 tools/execute 瀑布上监听 exit_plan_mode 的提交结果。
 *
 * 时序（W2-F-04 修正）：官方 /plan 进入计划模式 → 模型写计划 → exit_plan_mode 提交 →
 * 宿主在 execute 内 await interaction.ask(...)，**用户点 Approve 后才返回**
 * {approved:true}（取消返回 {approved:false}；Keep planning 抛错）。因此本监听器
 * 在 next() 返回后读到的 result 已包含用户决定；tools.mjs 的批准分支也不再查 planMode
 * 服务（PTC profile 下 planMode 可为 undefined），不存在「planMode 状态双闸」。
 *
 * 行为表（exec.name === 'exit_plan_mode' 且 next() 未抛错时）：
 *   · result 非显式 approved === true（含 approved:false / isError）→ 不写批准、
 *     不解锁并发、结果原样返回（W2-F-01）；
 *   · lanes = 计划正文显式路数（NEW-2）；解析不到 → 保守 1；
 *     **绝不回退 intent 的推荐路数**（NEW-1）；显式串行/单路 → 1；
 *   · 写 planApprovals（带计划原文 + lanesSource 提示标记）；
 *   · Issue#7 R3：多路派发（≥2）且正文无模型档痕迹（provider/model/模型档）→ 批准条目
 *     附带 modelTierNotice 软提示行（只提示、不拦截，不影响放行/解锁/下调）；
 *   · 计划正文显式 ≥ 2 → markConcurrencyConfirmed(agent, lanes)（W2-F-03：与 intent 无关）；
 *   · 清 planIntents（意图已兑现）；
 *   · 非 exit_plan_mode / 无会话键 / 任何异常 → 静默放行 result，绝不影响原结果。
 *
 * 返回卸载函数（本模块自身无监听器状态，卸载即由调用方摘除 ctx.on）。
 * @param {object} ctx Cordis context
 * @param {{now?: () => number}} [options] now：可注入时钟（W2-F-27，测试用）
 * @returns {() => void} dispose
 */
export function installPlanGate(ctx, options = {}) {
  const now = typeof options?.now === 'function' ? options.now : () => Date.now()
  let off
  try {
    off = ctx.on?.('tools/execute', async (exec, next) => {
      if (exec?.name !== 'exit_plan_mode') return next()
      const result = await next()
      try {
        const key = sessionKeyOf(exec.agent)
        if (!key) return result
        if (!isApprovedPlanResult(result)) {
          // 用户取消/提交失败：不写批准。若该会话还留着更早的未消费批准，一并作废
          // （fail-closed：旧批准不能跨过一次被取消的新计划继续放行）。
          try { planApprovals.delete(key) } catch { /* 静默 */ }
          return result
        }
        const planText = String(exec.arguments?.plan ?? '')
        // W2-F-02：计划意图的 TTL 在此刻真正生效（旧实现是裸 planIntents.get(key)，过期条目
        // 永不失效）。这里只做「过期即回收」，返回值**不参与任何授权判断**（NEW-1）。
        readLive(planIntents, key, now())
        const laneIntent = parsePlanLaneIntent(planText)
        const lanes = laneIntent.lanes === undefined ? 1 : laneIntent.lanes
        // Issue#1 M1-W1：节点表解析与路数解析并行做（互不影响）；解析不到「计划结构：」
        // → null → 批准条目**不设 workflow 键**（键缺席，不是 null，fail-closed 同族口径）。
        const workflow = parsePlanWorkflow(planText)
        const approval = {
          lanes,
          at: now(),
          planText,
          lanesSource: laneIntent.source,
        }
        if (workflow !== null) approval.workflow = workflow
        // Issue#7 R3：多路派发但正文未写明模型档 → 批准条目附带软提示行（只提示、不拦截；
        // 放行路数 / 解锁 / 下调全不受影响。不需要提示时键缺席，不是空串）。
        if (isModelTierMissing(planText)) approval.modelTierNotice = PLAN_MODEL_TIER_NOTICE
        rememberBounded(planApprovals, key, approval)
        // NEW-1：授权路数只来自计划正文；推荐值（intent.lanes）绝不参与授权。
        // W2-F-03：计划正文显式 ≥2 路即按批准路数解锁（不再要求 intent 存在）。
        if (laneIntent.source === 'explicit' && lanes >= 2) {
          markConcurrencyConfirmed(exec.agent, lanes)
        }
        // NEW-1 残留（L3 闭环；cross-lane 改动由 lead 明确授权）：串行/单路计划必须
        // fail-closed 下调该会话既有并发确认 —— 先确认 8 路、之后计划「改为串行执行」
        // → 本轮实际授权收紧到 1 路（只降不升，见 gate.downscaleConcurrencyConfirmation）。
        if (laneIntent.source === 'serial') {
          downscaleConcurrencyConfirmation(exec.agent, 1)
        }
        planIntents.delete(key)
      } catch { /* 批准记录失败不影响提交结果原样返回 */ }
      return result
    })
  } catch { /* ctx.on 缺失 / 抛错：plan-first 降级为不可用，插件加载不受影响 */ }
  return () => {
    try { if (typeof off === 'function') off() } catch { /* 已卸载的 off 抛错吞掉 */ }
  }
}

/** 清空全部 plan-gate 内存状态。**@internal 仅供测试**。 */
export function __resetPlanGate() {
  try {
    planIntents.clear()
    planApprovals.clear()
  } catch { /* 静默 */ }
}
