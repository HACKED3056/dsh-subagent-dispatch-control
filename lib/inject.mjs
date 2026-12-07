/**
 * 委派前的自动路由注入。
 *
 * 历史：2026-11-19 从旧 lib/index.js 拆分；拆分后经过多轮修复（档位/优先级/降级路径等，
 * 见文中【变更】标记），**不再与旧实现逐字相同**。旧行号属 1529 行时期快照，仅作历史参考。
 */

import { warnOnce } from './services.mjs'
import { isDelegationTool, hasExplicitRouteArgs, resolveEffectiveRoute } from './route.mjs'
import { readUiSelection, sessionKeyOf } from './services.mjs'
import { readConfirmedTier } from './tier-state.mjs'
import { allowedRoutesOf } from './projection.mjs'

/**
 * 允许自动注入路由的工具。
 *
 * 只有启用 `modelSelection: true` 的工具实例才接受 provider/model 字段。
 *
 * 官方 preset 中：
 *   - tool-subagent      (toolName: subagent)      modelSelection: true   ✓
 *   - tool-subagent-fork (toolName: subagent_fork) 未启用                  ✗
 *
 * ⚠️ 2026-11-18 回归：早先只排除 `subagent_fork`，把 `- insert:` 新增的
 * `subagent_glm` 也算作可注入。但该实例在 profile 里只配了 `agentOptions`，
 * **没有 `modelSelection: true`** —— 注入 provider/model 会让官方
 * `requestedAgentOptions` 直接抛 "child model selection is disabled"，
 * 把一次本来能成功的委派变成 100% 失败。这是插件自己制造的故障。
 *
 * 现在改为**运行时探测**：读该工具实例的 parameters.properties，
 * 只有同时含 `provider` 与 `model` 才注入 —— 那是「该实例开放了模型选择」
 * 的唯一可靠信号（`dsh-tool-subagent` 只在 modelSelection 开启时才把
 * 这三个字段放进 schema）。
 *
 * 探测不到时**保守选择不注入**：宁可少一次自动生效，
 * 也不能把用户的委派打挂。
 *
 * @param ctx cordis context
 * @param agent 调用方 agent（tools.view 需要）
 * @param name 工具名
 * @returns {boolean}
 */
export function isModelSelectableTool(ctx, agent, name) {
  if (!isDelegationTool(name)) return false
  // fork 明确不支持。
  // 决策记录（V3 校验定论 2026-11-24）：对 t3 问题8 建议②「删除此排除」的有意偏离——
  // 宿主当前无 subagent_fork 服务端委派工具，此行属死防御；test-functional F10 与
  // test-integration §20.16 故意喂 fork 含 provider/model 的 schema，证明排除靠名字规则
  // 而非 schema 探测，删除须同步重写两条断言且不改变真实宿主行为，故保留。
  // 详见 30-审计修复-20261124/校验报告/V3-02核心-校验.md 残留 R1。
  if (name === 'subagent_fork') return false
  try {
    const tools = ctx.get?.('tools')
    if (tools === undefined) {
      // 服务缺失 → 不注入。但这意味着「界面选择永不生效」，必须留下线索，
      // 否则用户以为选好了、实际从未注入，而自检工具也不会报告这个降级。
      warnOnce(ctx, 'tools-service-missing', 'team-preflight: tools service missing; route injection disabled')
      return false
    }
    // definitions() 返回该 scope 可见的完整工具定义（含 parameters）
    const definitions = tools.definitions?.(agent)
    if (!Array.isArray(definitions)) {
      warnOnce(ctx, 'definitions-unavailable',
        'team-preflight: tools.definitions() unavailable or not an array; route injection disabled')
      return false
    }
    const def = definitions.find((entry) => entry?.name === name)
    if (def === undefined) {
      warnOnce(ctx, `no-definition:${name}`,
        `team-preflight: no tool definition for "${name}"; route injection disabled`)
      return false
    }
    const properties = def?.parameters?.properties
    if (properties === null || typeof properties !== 'object') {
      warnOnce(ctx, `no-properties:${name}`,
        `team-preflight: tool "${name}" exposes no parameters.properties; route injection disabled`)
      return false
    }
    // 只有 schema 同时含 provider 与 model 才注入。
    // 依据：官方 dsh-tool-subagent/src/index.ts:246
    //   ...modelSelectionEnabled ? { provider, model, reasoning_effort } : {}
    // 即 modelSelection 关闭时 schema 不含这三个字段。
    if (!('provider' in properties) || !('model' in properties)) return false
    return true
  } catch (error) {
    // 探测抛错 → 不注入（保守），但记下原因
    warnOnce(ctx, `probe-threw:${name}`,
      `team-preflight: route probe threw for "${name}": ${error?.message ?? error}`)
    return false
  }
}

/** 记录哪些 exec 的参数是被本插件自动注入的（用于提示文案区分）。 */
export const injectedExecutions = new WeakSet()

/**
 * ── §26.20 路由偏离审计修 2：注入跳过可见化（2026-12-06）──────────────
 *
 * 真实事故（reports/route-deviation-audit.md）：用户界面选了 deepseek-flash，但派发
 * 用的是本机 profile 的 `- insert:` 实例 subagent_glm（schema 无 provider/model 字段）
 * → isModelSelectableTool 返回 false → 本模块静默跳过注入 → 实例 agentOptions
 * （glm-5.3-flash）接管路由。产物质量未损，档位偏离计划，而主模型全程不知情。
 *
 * 修法：跳过**不再静默**。当能确证该实例不支持模型选择、且本会话确实有界面选择时，
 * 往本次工具结果后追加一条 system-reminder（与 dispatch-gate 放行回执同一条
 * additionalContexts 通道、同一个 makeRawSnapshotMessage 信封，FIX6-MSGID）。
 * 每会话只提示一次：多路并发派发时不该刷屏。
 */

/**
 * 判定一次派发调用所属**工具实例**的类别（纯探测：不注入、不改参数、不抛错）。
 *
 * 三种结论：
 *   · 'selectable' —— schema 含 provider/model，接受注入（官方 modelSelection: true）
 *   · 'fixed'      —— schema 明确不含任何模型选择字段（`- insert:` + agentOptions 形态）：
 *                     路由由实例配置固化，调用方参数不可覆盖
 *   · 'unknown'    —— 探测不到（服务缺失 / 定义缺失 / properties 缺失 / 半开 schema / 抛错），
 *                     或名字被规则排除（fork）
 *
 * 为什么必须区分 'fixed' 与 'unknown'：isModelSelectableTool 返回 false 本身有两种语义——
 * 「确定不支持」与「不知道」。只有前者可以宣称「界面选择未生效」；把「不知道」说成
 * 结论，正是本轮审计要修的失实（说不知道远好于说错）。
 *
 * 不重复 schema 判据：selectable 的判定仍由 isModelSelectableTool 唯一决定；这里只在
 * 它返回 false 之后，再按**同一份** definitions / properties 判「是不是确定没有字段」。
 *
 * @param {object} ctx cordis context
 * @param {object} agent 调用方 agent
 * @param {string} name 工具名
 * @returns {'selectable' | 'fixed' | 'unknown'}
 */
export function routeInstanceProbe(ctx, agent, name) {
  if (!isDelegationTool(name)) return 'unknown'
  // fork 是官方实例（无 agentOptions），名字规则已把它排除、注入永远不适用；
  // 它不属于「路由固化实例」，把它算进来会变成每会话必报的噪音。
  // （保留与 isModelSelectableTool 同一句 name 判断，理由见该函数头注释的决策记录。）
  if (name === 'subagent_fork') return 'unknown'
  let selectable = false
  try {
    selectable = isModelSelectableTool(ctx, agent, name)
  } catch {
    return 'unknown'
  }
  if (selectable) return 'selectable'
  // 已是「不注入」结论。只有读得到定义、读得到 properties、且**两个字段都不存在**，
  // 才能断言「路由固化」；半开 schema（只有 provider 或只有 model）属定义异常，不示警。
  try {
    const tools = ctx.get?.('tools')
    if (tools === undefined) return 'unknown'
    const definitions = tools.definitions?.(agent)
    if (!Array.isArray(definitions)) return 'unknown'
    const def = definitions.find((entry) => entry?.name === name)
    const properties = def?.parameters?.properties
    if (properties === null || typeof properties !== 'object') return 'unknown'
    if ('provider' in properties || 'model' in properties) return 'unknown'
    return 'fixed'
  } catch {
    return 'unknown'
  }
}

/**
 * 每会话「界面选择未生效」提示的记账（节流键 → true）。
 *
 * 为什么按会话记而不是全局记：两个会话各自选了路由，各应收到自己的提示。
 * 键优先取会话 id；拿不到 id（少数调用形态）时退到会话对象本身 —— 同会话共享一条。
 * 用 Map 记账、带上限淘汰：长驻进程里会话数无界，条目不能只增不减。
 */
const routeSkipNotified = new Map()

/** 记账上限（会话数量级；一轮并发远小于它）。 */
const MAX_ROUTE_SKIP_SESSIONS = 512

/** 节流键：会话 id > 会话对象 > agent 对象 > 兜底常量（绝不把不同会话混成一条）。 */
function routeSkipNotifyKeyOf(agent) {
  try {
    return sessionKeyOf(agent) ?? agent?.session ?? agent ?? '(anonymous)'
  } catch {
    return '(anonymous)'
  }
}

/** 测试用：清空节流记账（同一会话 id 跨用例复用时必须复位）。 */
export function resetRouteSkipNotices() {
  routeSkipNotified.clear()
}

/**
 * 读取本会话界面选择并完成节流记账；不需要提示时返回 undefined。
 *
 * 返回 null / undefined 都不提示：
 *   · null      = 用户明确选择「继承父代理」——不存在「选择被实例接管」这回事；
 *   · undefined = 读不到（插件未装 / 服务异常）——说不知道，不脑补一句结论。
 * 记账放在**发出之前**：一次下游失败不该让同会话的下一次派发重发同一条提示。
 *
 * @param {object} ctx cordis context
 * @param {object} agent 调用方 agent
 * @returns {{provider: string, model: string} | undefined} 界面选择（需要提示时）
 */
function claimRouteSkipNotice(ctx, agent) {
  let selection
  try {
    selection = readUiSelection(ctx, sessionKeyOf(agent))
  } catch {
    return undefined
  }
  if (selection === null || selection === undefined) return undefined
  const key = routeSkipNotifyKeyOf(agent)
  if (routeSkipNotified.has(key)) return undefined
  if (routeSkipNotified.size >= MAX_ROUTE_SKIP_SESSIONS) {
    const oldest = routeSkipNotified.keys().next()
    if (oldest.done !== true) routeSkipNotified.delete(oldest.value)
  }
  routeSkipNotified.set(key, true)
  return selection
}

/**
 * 构造「界面选择未生效」提示的**正文**（纯函数，便于逐字断言）。
 *
 * 展示值走 escapeSystemReminder 转义：provider/model 来自用户配置，可以含
 * `</system-reminder>`，不转义就能提前闭合提醒块（与 notice.mjs / completion.mjs
 * 同一条转义纪律；转义实现复用 completion.mjs 的唯一实现，不写第三份）。
 *
 * @param {{provider: string, model: string}} selection 本会话界面选择
 * @param {(text: string) => string} escape 展示层转义函数
 * @returns {string}
 */
function routeSkipNoticeTextOf(selection, escape) {
  const route = escape(String(selection.provider) + '/' + String(selection.model))
  return '[team-preflight] 本路界面选择（' + route + '）未生效：'
    + '该派发工具实例不支持模型选择（schema 无 provider/model 字段），实际路由由实例配置决定。'
    + '如需按界面选择派发，请用标准 subagent 工具并显式传 provider/model；请同时传 reasoning_effort（官方路由变化规则会清除 effort）。'
}

/**
 * 把提示以 additionalContexts 追加到工具结果上（与 dispatch-gate 放行回执同一条通道）。
 *
 * fail-open（与 appendReserveNotice 同款）：结果不是对象 / 错误结果 / 构造失败
 * → 返回 undefined，调用方回退原结果，绝不影响这次委派本身。
 *
 * 信封（id / role / source.kind）只能由 notice.mjs 的 makeRawSnapshotMessage 生成
 * （FIX6-MSGID：手写裸对象会让官方 assertMessageEventShape 拒绝，整份会话历史
 * 从此加载失败）。依赖方向：notice.mjs 已静态 import 本模块，二者若互相静态 import
 * 会形成双向边；这里用**函数内**动态 import（DSC-10 禁的是模块级 await import，
 * 函数内动态 import 不进模块级依赖图，且被 ESM 加载器缓存）。
 *
 * @param {unknown} result await next() 的返回值
 * @param {{provider: string, model: string}} selection 本会话界面选择
 * @returns {Promise<object | undefined>} 附加了提示的新结果；无法附加时 undefined
 */
async function appendRouteSkipNotice(result, selection) {
  if (result === null || typeof result !== 'object' || Array.isArray(result)) return undefined
  // 错误结果不附加：派发压根没发生，「界面选择未生效」会误导成「已经派发出去了」。
  if (result.isError === true) return undefined
  const [noticeModule, completionModule] = await Promise.all([
    import('./notice.mjs'),
    import('./completion.mjs'),
  ])
  const text = routeSkipNoticeTextOf(selection, completionModule.escapeSystemReminder)
  const message = noticeModule.makeRawSnapshotMessage(
    [{ type: 'text', text: '<system-reminder>\n' + text + '\n</system-reminder>' }],
    { form: 'snapshot' },
  )
  return {
    ...result,
    additionalContexts: [
      ...(Array.isArray(result.additionalContexts) ? result.additionalContexts : []),
      message,
    ],
  }
}

/**
 * 在工具真正执行前，把界面上选中的子代理路由自动注入到委派参数里。
 *
 * 为什么需要这一步：
 *   用户期望「在徽标菜单里选了什么，委派就用什么」。但子代理的真实路由来自
 *   subagent 工具的 provider/model 参数（child-agent.ts:100-121），不来自任何
 *   会话设置。若只把选择存进 settings，模型派发时不主动传参，选择就只是
 *   「显示」而非「生效」。
 *
 * 做法（官方支持的机制）：
 *   dsh-tools/lib/pipeline.js:501 的 `tools/execute` 瀑布接收 mutableExec，
 *   允许在 dispatch 前替换参数。exec.arguments 本身被 deepFreeze，
 *   因此必须换一个新对象而不是改字段。
 *
 * 安全边界：
 *   1. 只在调用方**没有**显式指定 provider/model 时注入（显式优先）
 *   2. 优先级二：本会话**已确认档位**（tier-state，纯内存；确认卡选定后按会话生效）
 *   3. 只注入**本会话白名单内**的路由，否则委派必然被拒
 *   4. 注入失败不阻断委派；但「跳过」本身不再静默 —— 能确证实例不支持模型选择
 *      且本会话有界面选择时，会在工具结果后追加一条可见提示（§26.20，见下方注释）
 *
 * 决策本身不在本函数里做：全部委托给 resolveEffectiveRoute，与提示 / 自检共用
 * 同一份判断，`willInject` 即「注入 or 不注入」的唯一依据。
 */
export function installAutoRouteInjection(ctx) {
  ctx.on('tools/execute', async (exec, next) => {
    // ── next() 必须只在 try 之外、且只调用一次 ──
    //
    // 早先的写法把 `return next()` 放在 try 内。`next()` 是 waterfall 下游链，
    // 下游工具抛错会以 rejection 抛回监听器 → 被 catch 吞掉并误标成
    // 「auto route injection failed」→ 落到末尾**再调一次 next()**。
    // 后果：委派工具（subagent）被执行两次（可能起两个子代理），
    // 且真实错误被第二次执行的结果替换。
    //
    // 现在：try 内**只做决策 + 参数替换**，不调用 next()；
    // 唯一出口在 try 之后，下游错误原样向上传播。
    //
    // §26.20：跳过分支的可见提示要挂在**下游结果**上，因此先把「是否需要提示」的
    // 决策（含节流记账）留在 try 内做完，等 next() 回来后再追加 —— next() 仍然只有一次。
    let routeSkipSelection
    try {
      if (isModelSelectableTool(ctx, exec.agent, exec.name)) {
        const args = exec.arguments
        if (args !== null && typeof args === 'object') {
          const autoInjected = injectedExecutions.has(exec)
          // 只有可能走到「按界面选择注入」或「按确认档位注入」时才读选择与白名单
          // （省一次投影读取；与注入门禁 hasExplicitRouteArgs 逐字同源）。
          const mayInject = !autoInjected && !hasExplicitRouteArgs(args)
          // 第二优先级来源：本会话已确认档位（tier-state 纯内存，无 I/O）。
          // 读不到（未确认 / 已过期）→ undefined，决策自动落到界面选择 / 继承。
          const tierSelection = mayInject
            ? readConfirmedTier(sessionKeyOf(exec.agent))
            : undefined
          // X13：读**当前会话**的界面选择（exec.agent 里就有会话 id，
          // 归一化复用 services.sessionKeyOf，与 todo-gate 同款）。
          const uiSelection = mayInject
            ? readUiSelection(ctx, sessionKeyOf(exec.agent))
            : undefined
          // 白名单是「确认档位注入」与「界面选择注入」共用的授权边界：
          // 两者任一存在都必须读（省的那一次投影读取只在两条路都断时省）。
          const allowedRoutes = mayInject
            && (uiSelection !== undefined && uiSelection !== null || tierSelection !== undefined)
            ? await allowedRoutesOf(ctx, exec.agent)
            : undefined

          const decision = resolveEffectiveRoute({
            agent: exec.agent,
            args,
            uiSelection,
            tierSelection,
            allowedRoutes,
            autoInjected,
          })

          if (decision.willInject) {
            // deepFreeze 过的 arguments 不能原地改，必须替换为新对象
            exec.arguments = {
              ...args,
              provider: decision.route.provider,
              model: decision.route.model,
              // reasoning_effort 必须与 provider+model 同时给出（官方硬性约束，
              // model-selection.ts:113-118）。没有 effort 时不带该字段，
              // 由所选模型解析自身默认值。
              ...decision.route.reasoningEffort === undefined
                ? {}
                : { reasoning_effort: decision.route.reasoningEffort },
            }
            injectedExecutions.add(exec)
          }
        }
      } else if (routeInstanceProbe(ctx, exec.agent, exec.name) === 'fixed') {
        // §26.20：实例路由固化 + 本会话有界面选择 → 记住待提示的选择（节流在这里记账）。
        routeSkipSelection = claimRouteSkipNotice(ctx, exec.agent)
      }
    } catch (error) {
      // 决策阶段失败 → 不注入，照常委派。
      // 静默失败会让「界面选择」看起来正常、实际不生效，排查成本极高。
      try {
        ctx.logger?.warn?.(
          'team-preflight: auto route injection failed:',
          error?.message ?? error,
          { tool: exec.name },
        )
      } catch {}
    }
    // 唯一出口：下游错误在这里原样抛出，不会被上面 catch 吞掉
    const result = await next()
    if (routeSkipSelection === undefined) return result
    // §26.20：提示挂在**下游结果**上（additionalContexts 通道，与放行回执同一条）。
    // 附加失败一律降级为原结果 + 留痕：绝不能因为一条提示把委派打挂。
    try {
      const noticed = await appendRouteSkipNotice(result, routeSkipSelection)
      if (noticed !== undefined) return noticed
    } catch (error) {
      try {
        ctx.logger?.warn?.(
          'team-preflight: route skip notice attach failed:',
          error?.message ?? error,
          { tool: exec.name },
        )
      } catch {}
    }
    return result
  })
}
