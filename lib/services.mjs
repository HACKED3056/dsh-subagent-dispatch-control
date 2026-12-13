/**
 * ctx 服务读取层（可选服务统一走 ctx.get，缺失降级）。
 *
 * 从 lib/index.js 原样搬出；`warnOnce` 于 E1 增加每 ctx 的 key 上限（64），其余函数体逐字未改。
 */

// 【1.3.0-dev 并发判断会话级开关】系统提示段按会话开关分流：关态给短引导（判断层不介入），
// 开态返回既有静态文案逐字原文（零回归）。状态读取的单一事实源在 lib/flow-state.mjs。
// 说明：flow-state.mjs 反向 import 本文件的 UI_SELECTION_NS（namespace 单一来源纪律），
// 构成 ESM 模块循环；两侧都只在**函数执行期**读取对方绑定、模块顶层无交叉取值，
// 因此循环安全（调用发生时两个模块图均已初始化完毕）。
import { flowEnabledOf } from './flow-state.mjs'

/**
 * 每个 ctx 的「已告警键」集合，用于把重复告警压成一条。
 *
 * 注入门禁在**每次委派**都会跑。若探测失败就直接 warn，会刷屏。
 * 但完全静默又会让「界面选择永不生效」变成一个无声的降级——
 * 用户以为选好了，实际从未注入。
 *
 * 折中：同一原因只告警一次。
 */
const warnedOnce = new WeakMap()

/**
 * 每个 ctx 的告警去重集合上限（与 gate.mjs 同款：超过就整体清空，避免无界增长）。
 *
 * 为什么需要：注入门禁每次委派都会跑，key 里带工具名 / 探测原因；异常环境下
 * key 可以无限增多。Set 只增不减 → 长期运行无界增长（实测 10 万 key ≈ 63.5MB）。
 *
 * 取舍：重置后同一 key 可能再次提醒一次。这是可接受的（gate.mjs 同款），
 * 因为去重只是防刷屏，不是正确性约束。
 */
const MAX_WARN_KEYS = 64

/**
 * 同一 ctx 下，同一 key 只告警一次。
 * @param ctx cordis context
 * @param key 去重键
 * @param message 告警文案
 */
export function warnOnce(ctx, key, message) {
  try {
    let seen = warnedOnce.get(ctx)
    if (seen === undefined) {
      seen = new Set()
      warnedOnce.set(ctx, seen)
    }
    if (seen.has(key)) return
    if (seen.size >= MAX_WARN_KEYS) {
      seen = new Set()
      warnedOnce.set(ctx, seen)
    }
    seen.add(key)
    ctx.logger?.warn?.(message)
  } catch {}
}

/**
 * 界面选择的 settings namespace（由 dsh-subagent-route-badge 提供）。
 * 【变更 2026-11-27 档位 UI 同步】加 export：lib/badge-sync.mjs 的 BADGE_NS
 * 引用本常量（test-contract §C2.4 单一来源纪律 —— namespace 字面量在 lib/ 下
 * 只允许出现这一处，禁止 badge-sync 再写一份硬编码副本）。行为不变。
 */
export const UI_SELECTION_NS = 'subagent-route-badge'

/** Team 模式是否开启。 */
export function teamEnabled(ctx, agent) {
  try {
    const agentTeams = ctx.get?.('agentTeams')
    if (agentTeams === undefined) return undefined
    return agentTeams.isEnabled(agent)
  } catch {
    return undefined
  }
}

/**
 * 从 agent 取会话标识（X13：readUiSelection 按会话取选择）。
 *
 * 归一化与 todo-gate 的 sessionKeyOf 同款：`tools/execute` 的 exec.agent.session
 * 与 `session/event` 的 session 对象都取 id / sessionId；取不到返回 undefined。
 * @param {object} sessionOrAgent
 * @returns {string | undefined}
 */
export function sessionKeyOf(sessionOrAgent) {
  try {
    const session = sessionOrAgent?.session ?? sessionOrAgent
    const id = session?.id ?? session?.sessionId
    return typeof id === 'string' && id !== '' ? id : undefined
  } catch {
    return undefined
  }
}

/**
 * 读取用户在界面上选中的子代理路由（X13：**按当前会话**）。
 *
 * 数据来源**只有一个**：dsh-subagent-route-badge 的 settings namespace
 * （浏览器 remote.settings.mutate 写入，这里 describe() 读）。value 有两类键：
 *   - `sessions`（主通道）：JSON 会话表 `{ [sessionId]: {provider, model, effort} }`，
 *     新版 badge 每会话一条，「继承」= 无条目。
 *   - `provider`/`model`/`effort`（旧三键，过渡兼容）：新版 badge 恒写空串哨兵；
 *     旧版 badge 写的是全局真实路由。
 *
 * 读取顺序：
 *   1. sessions 表能解析且**本会话**有条目 → 返回该会话的路由
 *      （effort 空串 = 模型默认，同旧语义）；
 *   2. 表里没有本会话（含表为脏值/条目残缺/拿不到会话 id）→ 回退旧三键
 *      （旧版 badge 写的真实三键在此命中）；
 *   3. 都没有（旧三键一个都没写过）→ null（继承父代理）。
 *   4. 旧三键**写了但形状非法**（非字符串 / 半对 / 半空串）→ undefined（无法读取）。
 *   5. 任何异常 → undefined（服务不可用语义，不变）。
 *
 * 脏值一律「按缺失处理」：非法 JSON / 表非对象 / 条目缺字段 → 走回退，绝不崩。
 *
 * 「无法读取」与「用户选择继承」是两个不同结论：前者返回 undefined，后者返回 null。
 * 把形状异常冒充成「继承」会与 notice 的「说不知道远好于说错」原则相悖。
 *
 * 不接受任何「调用方自报」的路由参数：本工具的全部价值是让用户看到真相，
 * 若审计对象（模型）能单方面让它说假话，就属信任链错位。sessionKey 只决定
 * 「读表里哪一条」，不决定读到的内容。
 *
 * @param ctx cordis context
 * @param {string | undefined} sessionKey 当前会话 id（sessionKeyOf 取得；
 *   undefined 时跳过会话表、直接走旧三键回退）
 * @returns {{provider: string, model: string} | null | undefined}
 *   undefined = 无法读取（插件未装/服务不可用）
 *   null      = 本会话没有选择 →「继承父代理」
 */
export function readUiSelection(ctx, sessionKey) {
  try {
    const settings = ctx.get?.('settings')
    if (settings === undefined || typeof settings.describe !== 'function') return undefined
    const descriptors = settings.describe()
    if (!Array.isArray(descriptors)) return undefined
    const found = descriptors.find((descriptor) => descriptor?.ns === UI_SELECTION_NS)
    if (found === undefined) return undefined

    // ── 1. 会话表优先（X13 主通道）──
    // 脏值（非法 JSON / 表非对象 / 条目非对象或缺字段）全部当作「本会话没有条目」，
    // 落到旧三键回退；绝不因一份坏数据把整个读取通道变成 undefined。
    const sessionsRaw = found.value?.sessions
    if (typeof sessionsRaw === 'string' && sessionsRaw !== '' && sessionKey !== undefined) {
      let table
      try {
        table = JSON.parse(sessionsRaw)
      } catch {
        table = undefined
      }
      if (table !== null && typeof table === 'object' && !Array.isArray(table)) {
        const entry = table[sessionKey]
        if (entry !== null && typeof entry === 'object' && !Array.isArray(entry)) {
          const provider = entry.provider
          const model = entry.model
          if (typeof provider === 'string' && typeof model === 'string'
            && provider !== '' && model !== '') {
            // effort 为空字符串表示「用模型默认」，等价于未指定（同旧三键语义）
            const effort = entry.effort
            return typeof effort === 'string' && effort !== ''
              ? { provider, model, reasoningEffort: effort }
              : { provider, model }
          }
        }
      }
    }

    // ── 2. 回退：旧三键平铺（过渡兼容，旧版 badge 只写这三键）──
    const provider = found.value?.provider
    const model = found.value?.model
    const effort = found.value?.effort
    // 旧三键「从未写过」（两者都缺失）= 与文档一致：用户选择继承（null）。
    // 注意这与「写了但形状非法」严格区分：后者绝不能冒充「继承」。
    if (provider === undefined && model === undefined) return null
    // 任一字段存在但**不是字符串**（写入中途被读 / schema 漂移）= 无法读取。
    // 诚实原则：说「不知道」远好于把它报成确定的「继承父代理」。
    if (typeof provider !== 'string' || typeof model !== 'string') return undefined
    // 双空串 = 明确选择「继承父代理」
    if (provider === '' && model === '') return null
    // 半空串（一个空、一个非空）= 无法确定真实意图，按无法读取处理
    if (provider === '' || model === '') return undefined
    // effort 为空字符串表示「用模型默认」，等价于未指定
    return typeof effort === 'string' && effort !== ''
      ? { provider, model, reasoningEffort: effort }
      : { provider, model }
  } catch {
    return undefined
  }
}

/**
 * `list_subagent_models` 是否**对当前 agent 可见**。
 *
 * 用 `visible` 而不是 `knownNames`：
 *   knownNames 是「restriction 之前的名字集合」，被 restriction 隐藏的工具
 *   仍然在里面（dsh-tools/src/index.ts 在 admits() 判断前就 add 了）。
 *   用它会让报告说「已注册 ✓」而 agent 根本看不到该工具。
 */
export function hasDiscoveryTool(ctx, agent) {
  try {
    const tools = ctx.get?.('tools')
    if (tools === undefined) return undefined
    const view = tools.view?.(agent)
    if (view !== undefined) {
      const visible = view.visible
      if (visible !== undefined && typeof visible.has === 'function') {
        return visible.has('list_subagent_models')
      }
      // 降级：老版本没有 visible 时退回 knownNames
      const known = view.knownNames
      if (known === undefined) return undefined
      return typeof known.has === 'function' ? known.has('list_subagent_models') : false
    }
    // 私有 view() 不可用（官方升级改名/移除）→ 退回**公开** tools.definitions(agent)。
    // 官方 ToolsService.definitions(scope) 返回的正是 view(scope).visible 的值集合
    //（dsh-tools/src/index.ts:305-306），语义等价。这样即使 view() 消失，
    // 报告里的 list_subagent_models 一行也不至于直接丢失（早先的唯一依赖点）。
    const definitions = tools.definitions?.(agent)
    if (Array.isArray(definitions)) {
      return definitions.some((definition) => definition?.name === 'list_subagent_models')
    }
    return undefined
  } catch {
    return undefined
  }
}

/**
 * 【1.3.0-dev 并发判断会话级开关】关态系统提示引导（单一文案源）。
 *
 * 关态下判断层（评分 / 确认卡 / 计划闸）不介入，因此提示段不能再教模型「先调用
 * suggest_concurrency 交用户确认」——那会指向一条已被关掉的链路，模型反复调用只会拿到
 * 关态固定文本。这里改为给可执行的替代路径：按官方 team 流程直接派发，并说明 Team 开关
 * 两种形态下各自的派发载体（任务板 / subagent 工具）。
 * 文案纪律：中文、无 emoji、不加感叹号。
 */
export const SUGGEST_CONCURRENCY_FLOW_OFF_PROMPT = '并发判断已关闭（/dispatch on 或子代理模型菜单开启）：按官方 team 流程直接派发（Team 开启走任务板，未开启用 subagent 工具），不要调用 suggest_concurrency 做并发评估。'

/**
 * 【1.3.1 纪律全局注入】派发行为纪律系统提示段（单一文案源）。
 *
 * 为什么要有这一段：仓库 AGENTS.md 只在 cwd 位于仓库时随上下文注入——换一个目录
 * 开会话就拿不到，用户每个新仓库还得手动放一份文件。这四条纪律是跨仓库通用的
 * 行为约束，必须由插件自己的 systemPrompt 通道全局生效、任意 cwd 可见。
 *
 * 为什么是**纯静态字符串**（不是函数）：纪律与「并发判断」会话级开关无关——判断层
 * 关掉只是不再弹评分/确认卡/拦派发，错误不降级、阻塞声明、任务书粒度、禁复用这四条
 * 照旧成立。关态开态返回同一串，因此不做 flowEnabledOf 分流。
 *
 * 段尾指引句给出完整守则的位置（在仓库内工作时生效），本段只承载四条核心，
 * 不复制 AGENTS.md 全文，避免两份副本必然漂移。
 *
 * 文案纪律：中文、无 emoji、不加感叹号；约 300 码点（预算上限 400）。
 */
export const CONDUCT_PROMPT_TEXT = '派发行为纪律（判断层关闭时同样生效）：一、已获并发授权后遇到任何错误，第一动作是把错误如实报给用户并给出候选处置（重试、修复后重派、用户明示改串行），不得擅自把并发降级为串行。二、任何等待（等授权、等用户、等依赖）超过 10 分钟，必须显式声明「阻塞中」、在等什么、需要用户做什么，不得静默挂起。三、多工位的任务书不超过 3 个验收块、预计不超过 20 分钟，超出先回报请求拆分，不按原样硬做。四、交接与审计一律使用全新子代理，不复用执行者上下文，避免自证偏误。以上四条在任意工作目录与会话中均适用。完整工位协作守则见仓库 AGENTS.md（在仓库内工作时生效）。'

export function installConcurrencyPrompt(ctx) {
  // ── 4. 系统提示：引导模型在并发派发前先问用户 ──
  //
  // 2026-11-19：只注册工具不够 —— 模型可能根本不调用它，
  // 于是「给用户建议」永远不会发生。这里加一条精简提示（约 60 token），
  // 把「并发前先问用户」变成明确的流程要求。
  //
  // systemPrompt 是可选服务：拿不到就跳过（工具本身仍可用），不因此让插件加载失败。
  // E-03：Team 未开启时 `team_task_*` 工具不存在，进度分工必须按 Team 开关分叉。
  // W4-21（P3）：读取本身也包 try/catch（硬约束第 4 条字面口径）——getter 抛错与
  // 服务缺失同义，静默跳过。
  let systemPrompt
  try { systemPrompt = ctx.get?.('systemPrompt') } catch { systemPrompt = undefined }
  if (systemPrompt !== undefined && typeof systemPrompt.section === 'function') {
    try {
      // P2-6：getSectionOrder 可能返回 undefined（服务存在但未注册该 section），
      // 直接 +1 会得到 NaN 并作为 order 传给 systemPrompt.section。
      // 先取 base 再用 Number.isFinite 判定：非有限值（含 undefined/NaN/字符串）回退 500。
      const base = typeof systemPrompt.getSectionOrder === 'function'
        ? systemPrompt.getSectionOrder('TOOL_SUBAGENT')
        : undefined
      const order = Number.isFinite(base) ? base + 1 : 500
      // W4-03：本函数登记 3 条 systemPrompt effect（tool:suggest_concurrency、:team、
      // team-preflight:conduct），全插件 effect 总数（index/projection 等）请以 apply 实测为准
      // ——「effect=6」只是 fakeCtx（无 inject/systemPrompt）口径，不是真实宿主值。
      ctx.effect(() => systemPrompt.section({
        name: 'tool:suggest_concurrency',
        order,
        // 【1.3.0-dev 并发判断会话级开关】text 从静态字符串改为函数（与下方 :team 段同款签名）：
        // 宿主每次组装提示都会求值（官方源码 text(typeof === 'function' ? text(context) : text)）。
        // 关态 → 关态短引导常量；开态 → 既有静态文案逐字原文（整段原样搬进 return，一字未改，
        // 零回归硬约束）。ctx 是 installConcurrencyPrompt 的闭包参数，此处直接捕获使用。
        text: ({ agent } = {}) => {
          if (flowEnabledOf(ctx, sessionKeyOf(agent)) === false) return SUGGEST_CONCURRENCY_FLOW_OFF_PROMPT
          return (
          '当任务可能需要拆成多个子代理并发执行时（多个独立子任务、批量操作、多文件审查等），'
          + '先调用 `suggest_concurrency` 并把方案交给用户确认，再按用户的选择派发。'
          + '不要未经确认就自行决定并发数——插件会在 tools/execute 层拦下未确认的并发派发'
          + '（判据是「已有子代理正在运行，或已在启动途中的派发」，因此串行派发不受影响，逐条重发不能绕过）。'
          + '并发派发前必须先用 todo_write 建任务列表（每个子任务一条）；'
          + '之后**每完成一个子任务就立刻再调一次 todo_write**，把该条改为 completed——'
          + '注意它是整体替换（每次传完整列表），不是追加日志。'
          // E-04：并发数是唯一由本插件卡片解锁的信息，与宿主 ask_user_question 不互通。
          // 不写明这点，模型会在宿主工具里问一遍、再被迫用卡片问一遍 → 用户被重复提问。
          + '并发数只能由 `suggest_concurrency` 的确认卡片问用户：'
          + '改用 `ask_user_question` 等其它问答工具问并发数**不会解锁闸**，只会让用户被重复提问。'
          + '用户已在别处明确表态时，仍照常弹这张卡片，并在卡片里写明「用户已授权并发 N 路」，'
          + '不要绕过卡片直接派发。'
          // 【变更 2026-11-28 启动恢复检查】新会话 / 宿主重启后的第一件事：检查上次派发的
          // 子代理是否有未完成的（check_subagent_selection 报告「未完成子代理」段非空），
          // 向用户确认继续/重新派发后再开始新任务（提醒不是闸，fail-open 不新增拦截）。
          + '每次新会话/宿主重启后开始第一项工作前，先调用 check_subagent_selection；'
          + '若报告「未完成子代理」段非空，先向用户确认是否继续/重新派发这些任务，再开始新任务。'
          // 【变更 2026-11-28 死亡语义】未完成的三种死亡形态各自带一句「先问用户再行动」的
          // 引导（58 号报告 S1）：max-tokens（达上限未完成）→ 先问用户「续接（宿主/watchdog
          // 职责）或重派」；refusal（已拒接）→ 先问用户「重派或改派」。
          // 仍纯提示、不拦截——判据扩展在 gate.unfinishedAgentsOfSnapshot，这里只补「怎么问」。
          + '未完成行若是 max-tokens（达上限未完成），先问用户要「续接（宿主/watchdog 职责）或重派」；'
          + '若是 refusal（已拒接），先问用户要「重派或改派」。'
          )
        },
      }))
      // E-03：Team 分工不能写死在主提示里——Team 未开启时 `team_task_*` 工具根本不存在。
      // 单独注册一段「Team 分工」：只在 Team 真正开启时返回文案，关闭（或服务不可用）返回空串。
      // 官方 `dsh-tool-agent-team` 的 `team:policy` 段就是同一写法（text 函数读 agent）。
      ctx.effect(() => systemPrompt.section({
        name: 'tool:suggest_concurrency:team',
        order: Number.isFinite(order) ? order + 1 : 501,
        text: ({ agent } = {}) => {
          const team = agent === undefined ? undefined : teamEnabled(ctx, agent)
          return team === true
            ? 'Team 模式已开启：todo_write 管给用户看的进度，team_task_* 管子代理之间的协作调度（给子代理看），两者分工配合。'
            : ''
        },
      }))
      // 【1.3.1 纪律全局注入】第三个提示段：四条跨仓库通用的派发行为纪律。
      // 纯静态字符串（CONDUCT_PROMPT_TEXT）——纪律与判断层开关无关，关态开态同串，
      // 故与上面两段不同，text 直接给常量而不是函数。order 接在既有两段之后
      // （base+1、base+2 → base+3；base 非有限值时两段分别回退 500/501，本段回退 502）。
      ctx.effect(() => systemPrompt.section({
        name: 'team-preflight:conduct',
        order: Number.isFinite(order) ? order + 2 : 502,
        text: CONDUCT_PROMPT_TEXT,
      }))
    } catch (error) {
      // 提示注册失败不影响工具使用，但要留下痕迹
      ctx.logger?.warn?.('[team-preflight] systemPrompt 提示注册失败:', error)
    }
  }
}
