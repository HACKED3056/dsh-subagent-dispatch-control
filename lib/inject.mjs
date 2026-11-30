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
 *   4. 注入失败静默跳过，绝不影响正常委派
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
    return next()
  })
}
