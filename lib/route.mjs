/**
 * 路由解析与格式化（纯函数，零 ctx、零 I/O）。
 *
 * 从 lib/index.js 原样搬出，函数体逐字未改。
 */

/**
 * 触发委派的工具名（用于「是否发提示」）。
 *
 * 早先是硬编码的两个名字，导致本机 profile 的 `subagent_glm`
 * （`- insert: tool-subagent-glm / toolName: subagent_glm`）完全漏掉：
 * 它实际走 agentOptions 指定的模型，但自检说「继承父代理」且委派后不发任何提示。
 *
 * 现在改为**动态识别**：任何名字以 `subagent` 开头的工具都算委派工具。
 * 这覆盖官方 `subagent` / `subagent_fork` 与所有 `- insert:` 新增的变体。
 *
 * ⚠️ 已知限制（2026-11-24 审计，问题 8）：识别只认 `subagent` / `subagent_` 前缀。
 *   管理员若以其它名字（如 `delegate`）挂载启用 modelSelection 的委派实例，
 *   本插件不会识别它 → 注入与提示对该实例静默（不报错、不告警）。
 *   官方默认部署（toolName: subagent）不受影响。
 *   此处**不提供** Config.toolNames 兜底——本插件从不读取该配置（早先注释曾
 *   如此声称，属失实，已更正为如实记录该限制）。
 */
const DELEGATION_TOOL_PREFIX = 'subagent'

/** 判断一个工具名是否是委派工具。 */
export function isDelegationTool(name) {
  if (typeof name !== 'string' || name === '') return false
  return name === DELEGATION_TOOL_PREFIX || name.startsWith(`${DELEGATION_TOOL_PREFIX}_`)
}

/**
 * 复刻 `parentAgentOptionsForDelegation`：优先父会话最近一次 request header
 * 的 config，退回 agent.options。
 * @param {object} agent
 * @returns {object}
 */
export function parentRouteOf(agent) {
  const options = agent?.options ?? {}
  let requestConfig
  try {
    requestConfig = agent?.session?.requestHeader?.()?.config
  } catch {
    requestConfig = undefined
  }
  if (requestConfig === undefined || requestConfig === null) return { ...options }
  const { provider: _p, model: _m, reasoningEffort: _r, ...createdOptions } = options
  return {
    ...createdOptions,
    provider: requestConfig.provider,
    model: requestConfig.model,
    ...(requestConfig.reasoningEffort === undefined ? {} : { reasoningEffort: requestConfig.reasoningEffort }),
  }
}

/**
 * 复刻 `resolveChildAgentOptions`（child-agent.ts:100-121）。
 * @param {object} agent 调用方 Agent
 * @param {object|undefined} args 工具参数
 * @returns {{route: object, explicit: boolean, effortCleared: boolean}}
 */
/**
 * 解析子代理最终路由。
 *
 * 与官方 requestedAgentOptions + resolveChildAgentOptions 对齐（两处修正）：
 *
 * 1. **effort 清除条件按「是否显式请求」判定，而非「路由是否变化」**
 *    官方 model-selection.ts:127-128 注释：
 *      "Explicit undefined also clears compatible parent effort during child-option merging."
 *    只要调用方显式给了 provider+model（哪怕与父路由相同），effort 就被清掉。
 *    早先按 `routeChanged` 判定，导致「显式重述父路由」时插件仍显示 effort=max，
 *    而官方实际已清空 —— 报告与真相不符。
 *
 * 2. **把工具实例的 agentOptions 当作基底**
 *    官方 index.ts:287-298 先算 configuredChildAgentOptions，再传给
 *    requestedAgentOptions；后者在无请求时直接返回 configured（:109），
 *    随后 resolveChildAgentOptions 把它 spread 在父选项之上。
 *    因此带 agentOptions 的实例（如 subagent_glm）实际路由是 agentOptions，
 *    不是父路由。早先忽略这一层，导致这类实例的报告全部错报「继承主代理」。
 *
 * @param agent 调用方 agent
 * @param args 工具参数
 *
 * ⚠️ 已知局限（2026-11-18 结构审计 P1-3）：
 *   `tools.definitions()` 只暴露 parameters schema，**不暴露 config.agentOptions**，
 *   所以本插件无法得知 `- insert:` 实例（如 subagent_glm）的实际默认路由。
 *
 *   早先这里有个 `configuredOptions` 参数想接这一层，但三处调用点全都没传，
 *   等于死参数 + 假注释。现在删掉，改为在报告里如实标注「读不到」。
 */
export function resolveChildRoute(agent, args) {
  const base = parentRouteOf(agent)
  const requested = {}
  if (typeof args?.provider === 'string' && args.provider.length > 0) requested.provider = args.provider
  if (typeof args?.model === 'string' && args.model.length > 0) requested.model = args.model
  if (typeof args?.reasoning_effort === 'string' && args.reasoning_effort.length > 0) {
    requested.reasoningEffort = args.reasoning_effort
  }

  // 层级顺序：父 → 调用方显式参数
  // （中间的「实例 agentOptions」层读不到，见函数头注释）
  const resolved = { ...base, ...requested }

  // 官方语义：显式请求（provider 或 model 字段存在）且未给 effort → 清空 effort。
  // 注意用「字段是否存在」而非「路由是否变化」。
  const explicitRequest = requested.provider !== undefined || requested.model !== undefined
  const effortCleared = explicitRequest && requested.reasoningEffort === undefined
  if (effortCleared) delete resolved.reasoningEffort

  return {
    route: {
      ...(resolved.provider === undefined ? {} : { provider: resolved.provider }),
      ...(resolved.model === undefined ? {} : { model: resolved.model }),
      ...(resolved.reasoningEffort === undefined ? {} : { reasoningEffort: resolved.reasoningEffort }),
    },
    explicit: explicitRequest,
    effortCleared,
  }
}

/**
 * 「参数里是否已显式指定路由」的判定。
 *
 * 只看字段是否存在（不看值是否合法），与 installAutoRouteInjection 的注入门禁
 * 逐字一致 —— 否则 `willInject` 会与实际注入行为脱节。
 */
export function hasExplicitRouteArgs(args) {
  // 与官方 hasDelegationModelRequest 对齐：**三个字段都算**。
  //
  // 官方 model-selection.ts:78-82 的判定包含 reasoning_effort。
  // 早先只看 provider/model，导致只传 `reasoning_effort` 时插件认为
  // 「调用方未指定路由」而去注入 provider/model，但官方此时会抛
  // "child LLM `reasoning_effort` requires both `provider` and `model`"，
  // 把一次本该由调用方自己失败的委派变成插件参与后的另一种失败。
  return args !== null && typeof args === 'object'
    && (args.provider !== undefined
      || args.model !== undefined
      || args.reasoning_effort !== undefined)
}

/**
 * 归一化对外展示的路由。
 *
 * reasoning effort 只有依附于完整的 provider/model 才有意义；路由不完整时丢弃它，
 * 避免出现「(未定)/(未定) / effort=max」这种噪音。
 */
export function normalizeRoute(route) {
  const provider = route?.provider
  const model = route?.model
  const reasoningEffort = route?.reasoningEffort
  return {
    ...(provider === undefined ? {} : { provider }),
    ...(model === undefined ? {} : { model }),
    ...(provider === undefined || model === undefined || reasoningEffort === undefined
      ? {}
      : { reasoningEffort }),
  }
}

/**
 * 解析本次委派最终会使用的路由 —— 唯一真相来源。
 *
 * 三处调用方（注入 / 提示 / 自检）必须都走这里，否则会再次出现不一致
 * （历史 bug：自检说「继承主代理」，实际注入却生效了）。
 *
 * @param {object} input
 * @param {object} input.agent - 调用方 agent
 * @param {object} input.args - 工具参数（可能含 provider/model/reasoning_effort）
 * @param {{provider,model}|null|undefined} input.uiSelection - 界面选择
 * @param {{tier: string, route?: {provider: string, model: string, effort?: string}}|undefined}
 *   input.tierSelection - 已确认档位（tier-state.readConfirmedTier 的产物）。
 *   route 必须在 allowedRoutes **精确命中**才生效，否则整体忽略（落到 uiSelection / 继承），
 *   绝不把未授权的路由偷偷注入 —— 白名单是官方授权边界，不是建议
 * @param {Array<{provider,model}>|undefined} input.allowedRoutes - 本会话白名单；
 *   `undefined` 表示本次调用不参与自动注入（工具不支持 / 白名单不可读）
 * @param {boolean} input.autoInjected - 是否已由本插件注入过
 * @returns {{
 *   route: {provider?, model?, reasoningEffort?},
 *   source: 'explicit'|'auto-injected'|'inherited'|'confirmed-tier',
 *   reason: string,        // 中文文案，直接用于展示
 *   willInject: boolean,   // 注入方需要知道的决策
 * }}
 */
export function resolveEffectiveRoute(input) {
  const { agent, args, uiSelection, tierSelection, allowedRoutes, autoInjected } = input ?? {}
  // 只按「父路由 + 工具参数」解析。实例自身的 agentOptions 读不到（见 resolveChildRoute 注释）。
  const resolved = resolveChildRoute(agent, args)

  // 1. 已由本插件注入：参数里确实有 provider/model，但来源是界面选择，
  //    不能当成「手动指定」（Issue#7 W6：对外文案由「显式指定」改为「手动指定」——
  //    与「按界面选择自动应用」「继承主代理」并列时，用户一眼能看懂是谁选的）。
  if (autoInjected === true) {
    return {
      route: normalizeRoute(resolved.route),
      source: 'auto-injected',
      reason: '按界面选择自动应用',
      willInject: false,
    }
  }

  // 2. 参数里带了 provider/model 字段 → 注入方必须让路（显式优先）。
  //    注意「字段存在」与「值是合法非空字符串」是两回事：`provider: ''` 会被
  //    child 视为未指定（路由仍继承），但注入方依旧不能覆盖调用方的意图。
  if (hasExplicitRouteArgs(args)) {
    return {
      route: normalizeRoute(resolved.route),
      source: resolved.explicit ? 'explicit' : 'inherited',
      // Issue#7 W6 文案可读化：'显式指定' → '手动指定'（判据不动，只改呈现词）。
      reason: resolved.explicit ? '手动指定' : '继承主代理',
      willInject: false,
    }
  }

  // 2b. 已确认档位存在且其路由在本会话白名单内精确命中 → 注入
  //
  // 优先级高于界面选择：确认卡是用户对本会话档位的**显式确认**，比徽标的
  // 「挂在那里」的选择更强。同样必须过白名单：确认档解析出的路由若已不在
  // 本次授权里（白名单是会话级的，会收缩），绝不注入 —— 忽略档位、落到
  // 下面的界面选择 / 继承，比注入一条官方必拒的路由好。
  //
  // ── 例外（2026-11-27 /tier 命令同步 UI）：source === 'command' 的档位让位 ──
  //
  // /tier 命令与徽标写同一份状态：命令切档会同步徽标，但用户**之后**在徽标
  // 手动改选（界面选择与档位路由不同）时，那是一次更新的用户表态 —— 命令档位
  // 不能继续压过它，否则注入的路由与界面上挂的徽标分叉。判定全部落在
  // resolveEffectiveRoute（tier-state 只记录 source，不做决策）：
  //   · source = 'card'（确认卡，缺省）→ 维持原优先级：档位压过界面选择；
  //   · source = 'command' + 界面选择存在且在白名单内且路由不同（provider/model
  //     任一不同）→ 跳过档位，按界面选择走（source 仍是 'auto-injected'）；
  //   · source = 'command' + 界面选择相同 / 不存在 / 不在白名单 → 档位照常生效。
  const confirmed = tierSelection !== undefined && tierSelection !== null
    && typeof tierSelection === 'object'
    && typeof tierSelection.tier === 'string' && tierSelection.tier !== ''
  const tierHit = confirmed && Array.isArray(allowedRoutes)
    && tierSelection.route !== undefined && tierSelection.route !== null
    && allowedRoutes.some(
      (route) => route.provider === tierSelection.route.provider
        && route.model === tierSelection.route.model,
    )
  // 命令档位 vs 徽标改选：uiSelection 与档位路由 provider/model 任一不同即「改选」。
  // 规格四条件缺一不可：source='command' 且界面选择存在且**在本会话白名单内**且路由不同。
  // 界面不在白名单时不让位——否则会让档位白白降级成继承（注入官方必拒的路由没有意义）。
  const commandTierYieldsToUi = tierHit
    && tierSelection.source === 'command'
    && uiSelection !== undefined && uiSelection !== null
    && (uiSelection.provider !== tierSelection.route.provider
      || uiSelection.model !== tierSelection.route.model)
    && allowedRoutes.some(
      (route) => route.provider === uiSelection.provider
        && route.model === uiSelection.model,
    )
  if (tierHit && !commandTierYieldsToUi) {
    // 注入后的参数才是真实路由，按「注入后的参数」再解析一次（同下面界面选择：
    // route 未变时父 effort 保留；官方硬性要求 reasoning_effort 与 provider+model
    // 同现，没有 effort 时不带该字段）。
    const injectedArgs = {
      ...(args ?? {}),
      provider: tierSelection.route.provider,
      model: tierSelection.route.model,
      ...tierSelection.route.effort === undefined
        ? {}
        : { reasoning_effort: tierSelection.route.effort },
    }
    return {
      route: normalizeRoute(resolveChildRoute(agent, injectedArgs).route),
      source: 'confirmed-tier',
      reason: '按确认档位自动应用',
      willInject: true,
    }
  }

  // 3. 界面选择存在且在本会话白名单内 → 注入
  const hasSelection = uiSelection !== undefined && uiSelection !== null
  const permitted = hasSelection && Array.isArray(allowedRoutes)
    && allowedRoutes.some(
      (route) => route.provider === uiSelection.provider && route.model === uiSelection.model,
    )
  if (permitted) {
    // 注入后 child 解析出来的才是真实路由（route 未变时 effort 会保留），
    // 因此这里按「注入后的参数」再解析一次，而不是直接返回界面选择。
    //
    // reasoning_effort 必须一并带进注入参数：官方硬性要求它与 provider+model
    // 同时出现（model-selection.ts:113-118），漏掉就只剩路由没有强度。
    const injectedArgs = {
      ...(args ?? {}),
      provider: uiSelection.provider,
      model: uiSelection.model,
      ...uiSelection.reasoningEffort === undefined
        ? {}
        : { reasoning_effort: uiSelection.reasoningEffort },
    }
    return {
      route: normalizeRoute(resolveChildRoute(agent, injectedArgs).route),
      source: 'auto-injected',
      reason: '按界面选择自动应用',
      willInject: true,
    }
  }

  // 4. 其余情况继承父代理
  //
  // ── 「不静默降级」原则（2026-11-18 学习并发笔记后改进）──
  //
  // 早先只告诉用户「界面选择不在白名单内」，但**不告诉他白名单里有什么**。
  // 用户看到这句话仍然不知道该选哪个，只能自己去翻设置。
  //
  // 现在列出**近档**：白名单里实际可用的路由。这样用户能立刻知道
  // 「我该改成选什么」，而不是只知道「我选错了」。
  let reason = '继承主代理'
  if (hasSelection) {
    if (Array.isArray(allowedRoutes)) {
      const picked = `${uiSelection.provider}/${uiSelection.model}`
      const available = allowedRoutes.map((r) => `${r.provider}/${r.model}`)
      reason = available.length === 0
        ? `继承主代理（界面选择 ${picked} 不在本会话白名单内，且白名单为空）`
        : `继承主代理（界面选择 ${picked} 不在本会话白名单内，不会注入；可选：${available.join('、')}）`
    } else {
      reason = '继承主代理（界面选择未生效：读不到本会话白名单）'
    }
  }
  return {
    route: normalizeRoute(resolved.route),
    source: 'inherited',
    reason,
    willInject: false,
  }
}

/**
 * 一行渲染路由。
 *
 * W4-11：tier 链路（tier-config / badge 绑定 / tier-state）用的字段名是 effort，
 * 旧实现只认 reasoningEffort → 「/tier 深度 provider/model effort=high」的档位句
 * 丢掉了 effort。两个字段都认（reasoningEffort 优先，空串视为未设）。
 * @param {{provider?: string, model?: string, reasoningEffort?: string, effort?: string}|undefined} route
 * @returns {string}
 */
export function formatRoute(route) {
  const provider = route?.provider ?? '(未定)'
  const model = route?.model ?? '(未定)'
  const rawEffort = route?.reasoningEffort !== undefined && route.reasoningEffort !== ''
    ? route.reasoningEffort
    : route?.effort
  const effort = rawEffort === undefined || rawEffort === null || rawEffort === ''
    ? ''
    : ' / effort=' + String(rawEffort)
  return provider + '/' + model + effort
}
