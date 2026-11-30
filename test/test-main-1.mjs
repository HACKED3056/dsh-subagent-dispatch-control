/**
 * test/test-main-1.mjs —— W7-006 分片：原 test.mjs main() 的 part01 ~ part12 段。
 *
 * 只搬不改：断言文本 / 顺序 / 数量与原 mega-main 完全一致；由 test.mjs 入口按物理顺序 await。
 * 节内 harness 工厂需要跨 part 共享的，用 return / 解构显式传递（函数体逐字未改）。
 */
import {
  check, sectionMark,
  apply, name, resolveEffectiveRoute,
  scoreTask, analyzeTask, buildReasoningReport, reasoningPlanOf, buildReasoningBrief,
  maskMentions, analyzeModality, hitQuote, planVerdictOf, deepCapFor,
  FACT_RULES, renderFacts, efficiencyLabel, writeRiskLabel, tierLabel, confidenceLabel, labelOf,
  rangeLines, splitHintOf, executionTips,
  buildConcurrencyReport, buildReasoningConcurrencyReport,
  deepFreeze, fakeAgent, confirmGate, fakeCtx,
  routeTextOf, routeFromReport, routeFromNotice,
  RUN_TAG, uniqueSessionId,
  FROZEN_CORPUS, FACT_KEY_WHITELIST, FACT_CODE_PATTERN, SCATTER_VALUES, DEEP_VALUES, VERDICT_PROSE_KEYS,
} from './support.mjs'

/** 插件根目录 URL：搬出 test.mjs 后 import.meta.url 指向 test/，源码读取类断言必须钉回插件根。 */
const PLUGIN_URL = new URL('../test.mjs', import.meta.url)

/** 原 test.mjs 行 349-353（5 行）。 */
export async function part01() {
  console.log(`\n=== ${name} 自测 ===\n`)

  console.log('[1] 插件契约')
  check('导出 apply', typeof apply, 'function')

}
/** 原 test.mjs 行 354-740（387 行）。 */
export async function part02() {
  sectionMark('[2] 路由解析：继承 vs 显式')
  {
    const ctx = fakeCtx({ policy: [{ provider: 'magpie', model: 'auto/deepseek-flash' }] })
    apply(ctx)
    const tool = ctx.registeredTools[0]
    check('【B2-1 注册变更】注册了 3 个工具（自检 + 并发建议 + 打断阀门）', ctx.registeredTools.length, 3)
    check('工具名正确', tool.name, 'check_subagent_selection')

    // 继承主代理：不传 provider/model
    const agent = fakeAgent({ header: { provider: 'magpie', model: 'auto/deepseek-flash', reasoningEffort: 'max' } })
    const inherited = await tool.execute({}, { agent })
    check('继承时标注继承主代理', inherited.includes('继承主代理'), true)
    check('继承时显示父路由', inherited.includes('magpie/auto/deepseek-flash / effort=max'), true)

    // 显式指定
    const explicit = await tool.execute({ provider: 'magpie', model: 'group/smart-split-1' }, { agent })
    check('显式时标注显式指定', explicit.includes('显式指定'), true)
    check('路由变化后清除 effort', explicit.includes('effort 已清除'), true)
    check('显式路由正确', explicit.includes('magpie/group/smart-split-1（显式指定）'), true)
  }

  sectionMark('[3] 便携白名单：条数少不报警（刻意设计）')
  {
    const ctx = fakeCtx({
      policy: [{ provider: 'magpie', model: 'auto/deepseek-flash' }],
      providers: [{ id: 'magpie', models: [{}, {}, {}, {}] }],
      discovery: true,
    })
    apply(ctx)
    const tool = ctx.registeredTools[0]
    const agent = fakeAgent({ header: { provider: 'magpie', model: 'auto/deepseek-flash' } })
    const report = await tool.execute({}, { agent })
    check('不因白名单少而报警', report.includes('白名单仅'), false)
    check('不推荐补齐脚本', report.includes('sync-subagent-models'), false)
    check('白名单内继承 → 可以委派', report.includes('✅ 可以委派'), true)
  }

  sectionMark('[3b] 主代理路由不在白名单：继承可用，显式重述会被拒')
  {
    const ctx = fakeCtx({ policy: [{ provider: 'magpie', model: 'auto/deepseek-flash' }] })
    apply(ctx)
    const tool = ctx.registeredTools[0]
    // 主代理用 zhipu/glm-5.3-flash，不在白名单
    const agent = fakeAgent({ header: { provider: 'magpie', model: 'zhipu/glm-5.3-flash' } })
    const inherited = await tool.execute({}, { agent })
    check('继承时提示这个坑', inherited.includes('继承可用，但显式重述同一路由会被拒绝'), true)
    check('继承本身不报错', inherited.includes('本次将使用：       magpie/zhipu/glm-5.3-flash（继承主代理）'), true)
  }

  sectionMark('[4] 白名单外显式指定 → 预警')
  {
    const ctx = fakeCtx({ policy: [{ provider: 'magpie', model: 'auto/deepseek-flash' }] })
    apply(ctx)
    const tool = ctx.registeredTools[0]
    const agent = fakeAgent({ header: { provider: 'magpie', model: 'auto/deepseek-flash' } })
    const report = await tool.execute({ provider: 'magpie', model: 'zhipu/glm-5.3-flash' }, { agent })
    check('提示会被拒绝', report.includes('不在白名单内，委派会被拒绝'), true)
  }

  sectionMark('[5] 无策略时降级')
  {
    const ctx = fakeCtx({ policy: null })
    apply(ctx)
    const tool = ctx.registeredTools[0]
    const agent = fakeAgent({ header: { provider: 'magpie', model: 'x' } })
    const report = await tool.execute({}, { agent })
    check('显示未记录策略', report.includes('本会话未记录策略'), true)
    check('不抛错', typeof report, 'string')
  }

  sectionMark('[6] 服务全缺失时降级')
  {
    const ctx = {
      on() {},
      get() { return undefined },
      tools: {
        _defs: [],
        register(def) { this._defs.push(def) },
      },
    }
    apply(ctx)
    // 按名字取：工具注册顺序可能变化（现在有 2 个工具）
    const tool = ctx.tools._defs.find((d) => d.name === 'check_subagent_selection')
    const agent = fakeAgent({ header: { provider: 'magpie', model: 'y' } })
    const report = await tool.execute({}, { agent })
    check('仍返回报告', typeof report, 'string')
    check('Team 显示不可用', report.includes('(不可用)'), true)
  }

  sectionMark('[7] 委派提示用 snapshot 形式注入（恒定一份）')
  {
    const ctx = fakeCtx()
    apply(ctx)
    const post = ctx.listeners['tools/post-execute']
    check('注册了 post-execute 监听', typeof post, 'function')
    const agent = fakeAgent({ header: { provider: 'magpie', model: 'auto/deepseek-flash' } })

    const first = await post({ name: 'subagent', agent, arguments: {} }, {}, async () => ({ kind: 'accept' }))
    check('附加了上下文', Array.isArray(first.additionalContexts), true)

    const msg = first.additionalContexts[0]
    check('form 是 snapshot', msg.source.form, 'snapshot')
    check('source.kind 正确', msg.source.kind, 'team-preflight')
    check('sections 是数组', Array.isArray(msg.source.sections), true)
    check('section 名为 subagent-route', msg.source.sections[0].name, 'subagent-route')
    check('文案含路由', msg.content[0].text.includes('magpie/auto/deepseek-flash'), true)
    check('文案含 Team 状态', msg.content[0].text.includes('Team'), true)

    // 关键：内容相同时不重复发送（snapshot 的去重语义）
    const second = await post({ name: 'subagent', agent, arguments: {} }, {}, async () => ({ kind: 'accept' }))
    check('内容相同时不重复注入', second.additionalContexts, undefined)

    // 非委派工具不注入
    const other = await post({ name: 'read', agent, arguments: {} }, {}, async () => ({ kind: 'accept' }))
    check('非委派工具不注入', other.additionalContexts, undefined)
  }

  sectionMark('[8] resolveEffectiveRoute：唯一真相来源（5 种情形）')
  {
    const parent = fakeAgent({ header: { provider: 'magpie', model: 'auto/deepseek-flash' } })
    const policy = [
      { provider: 'magpie', model: 'auto/deepseek-flash' },
      { provider: 'magpie', model: 'group/smart-split-1' },
      { provider: 'magpie', model: 'group/ui-pick' },
    ]

    // 1. args 显式指定
    {
      const decision = resolveEffectiveRoute({
        agent: parent,
        args: { provider: 'magpie', model: 'group/smart-split-1' },
        uiSelection: null,
        allowedRoutes: policy,
        autoInjected: false,
      })
      check('显式 → source', decision.source, 'explicit')
      check('显式 → willInject', decision.willInject, false)
      check('显式 → reason', decision.reason, '显式指定')
      check('显式 → route', decision.route, { provider: 'magpie', model: 'group/smart-split-1' })
    }

    // 2. 界面选择在白名单内
    {
      const decision = resolveEffectiveRoute({
        agent: parent,
        args: {},
        uiSelection: { provider: 'magpie', model: 'group/ui-pick' },
        allowedRoutes: policy,
        autoInjected: false,
      })
      check('界面命中 → source', decision.source, 'auto-injected')
      check('界面命中 → willInject', decision.willInject, true)
      check('界面命中 → reason', decision.reason, '按界面选择自动应用')
      check('界面命中 → route', decision.route, { provider: 'magpie', model: 'group/ui-pick' })
    }

    // 3. 界面选择不在白名单
    {
      const decision = resolveEffectiveRoute({
        agent: parent,
        args: {},
        uiSelection: { provider: 'magpie', model: 'group/not-listed' },
        allowedRoutes: policy,
        autoInjected: false,
      })
      check('界面未命中 → source', decision.source, 'inherited')
      check('界面未命中 → willInject', decision.willInject, false)
      // 「不静默降级」：reason 必须同时说明「选了什么」与「可选什么」，
      // 而不是只说「不在白名单内」让用户自己去翻设置。
      check('界面未命中 → reason 说明选中的路由',
        decision.reason.includes('group/not-listed'), true)
      check('界面未命中 → reason 列出可选路由（近档）',
        decision.reason.includes('可选：') && decision.reason.includes('magpie/group/ui-pick'), true)
      check('界面未命中 → route', decision.route, { provider: 'magpie', model: 'auto/deepseek-flash' })
    }

    // 4. 界面选择 null（用户选继承）
    {
      const decision = resolveEffectiveRoute({
        agent: parent,
        args: {},
        uiSelection: null,
        allowedRoutes: policy,
        autoInjected: false,
      })
      check('界面 null → source', decision.source, 'inherited')
      check('界面 null → willInject', decision.willInject, false)
      check('界面 null → reason', decision.reason, '继承主代理')
    }

    // 5. 界面选择 undefined（插件未装）
    {
      const decision = resolveEffectiveRoute({
        agent: parent,
        args: {},
        uiSelection: undefined,
        allowedRoutes: undefined,
        autoInjected: false,
      })
      check('界面 undefined → source', decision.source, 'inherited')
      check('界面 undefined → willInject', decision.willInject, false)
      check('界面 undefined → reason', decision.reason, '继承主代理')
      check('界面 undefined → route', decision.route, { provider: 'magpie', model: 'auto/deepseek-flash' })
    }

    // 额外：已注入过 → 归为 auto-injected，不会被误判成显式
    {
      const decision = resolveEffectiveRoute({
        agent: parent,
        args: { provider: 'magpie', model: 'group/ui-pick' },
        uiSelection: { provider: 'magpie', model: 'group/ui-pick' },
        allowedRoutes: policy,
        autoInjected: true,
      })
      check('已注入 → source', decision.source, 'auto-injected')
      check('已注入 → willInject', decision.willInject, false)
    }

    // 额外：reasoning_effort 只在 provider+model 都有时才出现在 route 里
    {
      const noParent = fakeAgent({})
      const decision = resolveEffectiveRoute({
        agent: noParent,
        args: { reasoning_effort: 'max' },
        uiSelection: undefined,
        allowedRoutes: undefined,
        autoInjected: false,
      })
      check('无 provider/model → route 不含 effort', decision.route, {})
      check('无 provider/model → 不含 effort 键', 'reasoningEffort' in decision.route, false)

      const withParent = resolveEffectiveRoute({
        agent: parent,
        args: { reasoning_effort: 'low' },
        uiSelection: undefined,
        allowedRoutes: undefined,
        autoInjected: false,
      })
      check('provider+model 齐全 → 含 effort', withParent.route,
        { provider: 'magpie', model: 'auto/deepseek-flash', reasoningEffort: 'low' })
    }
  }

  sectionMark('[9] 三处输出一致：注入 / 提示 / 自检')
  {
    /**
     * 跑完三个调用方，返回可比较的观测结果。
     * 每个场景用独立 sessionId，避免 snapshot 去重互相干扰。
     */
    async function observe({ label, policy, uiSelection, args, parentHeader, sessionId }) {
      const ctx = fakeCtx({ policy, uiSelection })
      apply(ctx)
      const tool = ctx.registeredTools[0]
      const agent = fakeAgent({ header: parentHeader, sessionId })

      // ── 调用方 1：注入（tools/execute）──
      const execute = ctx.listeners['tools/execute']
      // t6 P2-1：exec.arguments 深冻结（官方 pipeline 同款）。注入必须整对象替换，原地写会抛错/静默丢弃。
      const exec = { name: 'subagent', agent, arguments: deepFreeze({ ...args }) }
      const originalArguments = exec.arguments
      await execute(exec, async () => ({}))
      const didInject = exec.arguments !== originalArguments

      // ── 调用方 2：委派后提示（tools/post-execute）──
      const post = ctx.listeners['tools/post-execute']
      const posted = await post(exec, {}, async () => ({ kind: 'accept' }))
      const noticeText = posted.additionalContexts?.[0]?.content?.[0]?.text ?? ''
      const notice = routeFromNotice(noticeText)

      // ── 调用方 3：自检报告（check_subagent_selection）──
      const report = await tool.execute(args, { agent })
      const reported = routeFromReport(report)

      // ── 直接调用唯一真相来源，作为比对基准 ──
      // 白名单按 lib 的 allowedRoutesFrom 语义推导：有策略用策略，否则用父路由
      const allowedRoutes = policy !== null && policy !== undefined
        ? policy
        : (parentHeader?.provider !== undefined && parentHeader?.model !== undefined
          ? [{ provider: parentHeader.provider, model: parentHeader.model }]
          : undefined)
      const decision = resolveEffectiveRoute({
        agent,
        args,
        uiSelection,
        allowedRoutes,
        autoInjected: false,
      })

      check(`${label}｜注入行为 == willInject`, didInject, decision.willInject)
      check(`${label}｜自检 reason == 决策 reason`, reported?.reason, decision.reason)
      check(`${label}｜提示 reason == 决策 reason`, notice?.reason, decision.reason)
      check(`${label}｜自检 route == 提示 route`, reported?.route, notice?.route)
      check(`${label}｜三处 route == 决策 route`,
        [reported?.route, notice?.route], [routeTextOf(decision.route), routeTextOf(decision.route)])
    }

    const parentHeader = { provider: 'magpie', model: 'auto/deepseek-flash', reasoningEffort: 'max' }
    const policy = [
      { provider: 'magpie', model: 'auto/deepseek-flash' },
      { provider: 'magpie', model: 'group/smart-split-1' },
      { provider: 'magpie', model: 'group/ui-pick' },
    ]

    // 情形 1：args 显式指定（界面也选了 → 以显式为准）
    await observe({
      label: '显式优先',
      policy,
      uiSelection: { provider: 'magpie', model: 'group/ui-pick' },
      args: { provider: 'magpie', model: 'group/smart-split-1' },
      parentHeader,
      sessionId: 'session-explicit',
    })

    // 情形 2：界面选择在白名单内 → 注入
    await observe({
      label: '界面命中',
      policy,
      uiSelection: { provider: 'magpie', model: 'group/ui-pick' },
      args: {},
      parentHeader,
      sessionId: 'session-ui-hit',
    })

    // 情形 3：界面选择不在白名单 → 不注入
    await observe({
      label: '界面未命中',
      policy,
      uiSelection: { provider: 'magpie', model: 'group/not-listed' },
      args: {},
      parentHeader,
      sessionId: 'session-ui-miss',
    })

    // 情形 4：界面选择 null（用户选继承）
    await observe({
      label: '界面 null',
      policy,
      uiSelection: null,
      args: {},
      parentHeader,
      sessionId: 'session-ui-null',
    })

    // 情形 5：界面选择 undefined（插件未装）
    await observe({
      label: '界面 undefined',
      policy,
      uiSelection: undefined,
      args: {},
      parentHeader,
      sessionId: 'session-ui-undefined',
    })
  }

  sectionMark('[10] 安全边界：不支持的工具有界面选择也不注入')
  {
    const ctx = fakeCtx({
      policy: [{ provider: 'magpie', model: 'group/ui-pick' }],
      uiSelection: { provider: 'magpie', model: 'group/ui-pick' },
    })
    apply(ctx)
    const execute = ctx.listeners['tools/execute']
    const post = ctx.listeners['tools/post-execute']
    const agent = fakeAgent({
      header: { provider: 'magpie', model: 'auto/deepseek-flash' },
      sessionId: 'session-fork',
    })
    // round-7b：本节测注入，不测闸；显式确认以免被闸拦
    await confirmGate(agent)

    // subagent 支持模型选择 → 注入
    const sub = { name: 'subagent', agent, arguments: {} }
    await execute(sub, async () => ({}))
    check('subagent 被注入', sub.arguments, { provider: 'magpie', model: 'group/ui-pick' })

    // subagent_fork 不支持 → 不注入
    const fork = { name: 'subagent_fork', agent, arguments: {} }
    const forkArgs = fork.arguments
    await execute(fork, async () => ({}))
    check('fork 不被注入', fork.arguments === forkArgs, true)

    // fork 的提示也不能声称「按界面选择」
    const posted = await post(fork, {}, async () => ({ kind: 'accept' }))
    const text = posted.additionalContexts?.[0]?.content?.[0]?.text ?? ''
    check('fork 提示不声称按界面选择', text.includes('按界面选择'), false)
    check('fork 提示为继承主代理', text.includes('继承主代理'), true)
  }
}
/** 原 test.mjs 行 742-899（158 行）。 */
export async function part03() {
  sectionMark('[11] 审计回归：next() 只调用一次（P1-2）')
  {
    const ctx = fakeCtx()
    apply(ctx)
    const execute = ctx.listeners['tools/execute']
    const agent = fakeAgent({ header: { provider: 'magpie', model: 'auto/deepseek-flash' } })
    // round-7b：本节测注入/提示，不测闸；显式确认以免被闸拦
    await confirmGate(agent)
    // round-7b：本节测的是注入链的 next() 契约，不是并发闸。
    // 新闸按「窗口内已有派发 + 未确认」判定，同 session 连续派发会被拦。
    // 这里显式标记已确认，把闸摘出本节的作用范围（闸本身由 [36] 覆盖）。
    const { markConcurrencyConfirmed, resetConcurrencyConfirmation } = await import('../lib/gate.mjs')
    resetConcurrencyConfirmation()
    markConcurrencyConfirmed(agent)

    let calls = 0
    const exec = { name: 'subagent', agent, arguments: { prompt: 'x' } }
    await execute(exec, async () => { calls++; return { kind: 'accept' } })
    check('正常路径 next() 调 1 次', calls, 1)

    calls = 0
    const exec2 = { name: 'subagent', agent, arguments: { prompt: 'y' } }
    let threw = false
    try {
      await execute(exec2, async () => { calls++; throw new Error('下游失败') })
    } catch { threw = true }
    check('下游抛错时 next() 仍只调 1 次', calls, 1)
    check('下游错误原样传播', threw, true)
  }

  sectionMark('[12] 审计回归：动态识别委派工具名（P1-1）')
  {
    const ctx = fakeCtx()
    apply(ctx)
    const post = ctx.listeners['tools/post-execute']
    const agent = fakeAgent({ header: { provider: 'magpie', model: 'auto/deepseek-flash' } })

    // subagent_glm 是 - insert: 新增的实例，早先硬编码集合漏掉它
    const glm = { name: 'subagent_glm', agent, arguments: {} }
    const out = await post(glm, {}, async () => ({ kind: 'accept' }))
    check('subagent_glm 也会发提示', Array.isArray(out.additionalContexts), true)
  }

  sectionMark('[13] 审计回归：失败委派不发提示（P1-4）')
  {
    const ctx = fakeCtx()
    apply(ctx)
    const post = ctx.listeners['tools/post-execute']
    const agent = fakeAgent({ header: { provider: 'magpie', model: 'auto/deepseek-flash' } })

    const exec = { name: 'subagent', agent, arguments: {} }
    const out = await post(exec, { isError: true, error: { message: '白名单拒绝' } }, async () => ({ kind: 'accept' }))
    check('失败委派不附加上下文', out.additionalContexts, undefined)
  }

  sectionMark('[14] 审计回归：effort 清除按「显式请求」判定（P1-3）')
  {
    const { resolveEffectiveRoute } = await import('../lib/index.js')
    const agent = fakeAgent({ header: { provider: 'magpie', model: 'auto/deepseek-flash', reasoningEffort: 'max' } })
    // 显式重述与父相同的路由 → 官方会清 effort
    const d = resolveEffectiveRoute({
      agent,
      args: { provider: 'magpie', model: 'auto/deepseek-flash' },
      uiSelection: undefined,
      allowedRoutes: undefined,
      autoInjected: false,
    })
    check('显式重述父路由时 effort 被清除', d.route.reasoningEffort, undefined)
  }

  sectionMark('[15] 审计回归：reasoning_effort 单独出现也算显式（P2-7）')
  {
    const { resolveEffectiveRoute } = await import('../lib/index.js')
    const agent = fakeAgent({ header: { provider: 'magpie', model: 'auto/deepseek-flash' } })
    const d = resolveEffectiveRoute({
      agent,
      args: { reasoning_effort: 'low' },
      uiSelection: { provider: 'magpie', model: 'auto/glm-5.3-flash' },
      allowedRoutes: [{ provider: 'magpie', model: 'auto/glm-5.3-flash' }],
      autoInjected: false,
    })
    // 官方会拒绝这种参数；插件不应再注入 provider/model 掩盖它
    check('只给 effort 时不注入', d.willInject, false)
  }

  sectionMark('[16] 方案 C：实际路由写入 tool/result content')
  {
    const ctx = fakeCtx({
      uiSelection: { provider: 'magpie', model: 'auto/glm-5.3-flash' },
      policy: [{ provider: 'magpie', model: 'auto/glm-5.3-flash' }],
    })
    apply(ctx)
    const post = ctx.listeners['tools/post-execute']
    const agent = fakeAgent({ header: { provider: 'magpie', model: 'auto/deepseek-flash' } })
    const exec = { name: 'subagent', agent, arguments: {} }
    // 关键：原内容在 result 上（执行结果），不在 decision 上。
    // 2026-11-18 事故：误从 downstream.content 取，导致工具输出被子代理名称丢失。
    const result = { isError: false, content: [{ type: 'text', text: 'started subagent reviewer' }] }
    const out = await post(exec, result, async () => ({ kind: 'accept' }))
    const blocks = out.content ?? []
    check('保留 result 的原有 content', blocks.some((b) => b.text === 'started subagent reviewer'), true)
    check('追加路由标记', blocks.some((b) => b.type === 'text' && b.text.includes('[team-preflight] delegated with')), true)
    check('原内容在标记之前', blocks[0]?.text === 'started subagent reviewer', true)
  }

  sectionMark('[17] 回归：第二次委派仍必须有路由标记（风险 1）')
  {
    const ctx = fakeCtx({
      uiSelection: { provider: 'magpie', model: 'auto/glm-5.3-flash' },
      policy: [{ provider: 'magpie', model: 'auto/glm-5.3-flash' }],
    })
    apply(ctx)
    const post = ctx.listeners['tools/post-execute']
    // 关键：同一个 agent（同一个 session 对象），连续两次委派
    const agent = fakeAgent({ header: { provider: 'magpie', model: 'auto/deepseek-flash' } })
    const mk = (n) => ({ isError: false, content: [{ type: 'text', text: `started subagent ${n}` }] })

    const first = await post({ name: 'subagent', agent, arguments: {} }, mk('a'), async () => ({ kind: 'accept' }))
    const second = await post({ name: 'subagent', agent, arguments: {} }, mk('b'), async () => ({ kind: 'accept' }))

    const hasMark = (out) => (out.content ?? []).some((b) => b.text?.includes('[team-preflight] delegated with'))
    check('第 1 次有标记', hasMark(first), true)
    check('第 2 次也有标记（去重不应吞掉标记）', hasMark(second), true)
    check('第 2 次保留工具输出', (second.content ?? []).some((b) => b.text === 'started subagent b'), true)
    check('第 1 次发提示', (first.additionalContexts ?? []).length, 1)
    check('第 2 次不发重复提示（去重只作用于提示）', (second.additionalContexts ?? []).length, 0)
  }

  sectionMark('[18] 回归：未开 modelSelection 的实例不注入（风险 2）')
  {
    // ui 选了 glm-5.3-flash，必须同时给它白名单，否则注入会被正确跳过
    const ctx = fakeCtx({
      uiSelection: { provider: 'magpie', model: 'auto/glm-5.3-flash' },
      policy: [{ provider: 'magpie', model: 'auto/glm-5.3-flash' }],
    })
    apply(ctx)
    const execute = ctx.listeners['tools/execute']
    const agent = fakeAgent({ header: { provider: 'magpie', model: 'auto/deepseek-flash' } })
    // round-7b：本节测注入/提示，不测闸；显式确认以免被闸拦
    await confirmGate(agent)

    // subagent 的 schema 含 provider/model → 应注入
    const sub = { name: 'subagent', agent, arguments: { prompt: 'x' } }
    await execute(sub, async () => ({ kind: 'accept' }))
    check('subagent 被注入', sub.arguments.provider, 'magpie')

    // subagent_glm 的 schema 不含 provider/model → 不应注入
    const glm = { name: 'subagent_glm', agent, arguments: { prompt: 'y' } }
    const glmArgs = glm.arguments
    await execute(glm, async () => ({ kind: 'accept' }))
    check('subagent_glm 不被注入（否则必然失败）', glm.arguments === glmArgs, true)

    // fork 也不注入
    const fork = { name: 'subagent_fork', agent, arguments: { prompt: 'z' } }
    const forkArgs = fork.arguments
    await execute(fork, async () => ({ kind: 'accept' }))
    check('fork 不被注入', fork.arguments === forkArgs, true)
  }
}
/** 原 test.mjs 行 901-1145（245 行）。 */
export async function part04() {
  sectionMark('[19] 并发建议工具：四维评分与决策')
  {
    const ctx = fakeCtx({ policy: [{ provider: 'magpie', model: 'auto/glm-5.3-flash' }] })
    apply(ctx)
    const tool = ctx.registeredTools.find((d) => d.name === 'suggest_concurrency')
    check('注册了 suggest_concurrency', tool !== undefined, true)
    // 2026-11-19：默认会向用户提问确认（阻塞），因此不是并发安全的；
    // 只有显式 ask:false 的纯咨询调用才是只读可并发。
    check('默认不并发安全（会等用户确认）', tool.isConcurrencySafe({ task: 'x' }), false)
    check('ask:false 时并发安全（纯只读）', tool.isConcurrencySafe({ task: 'x', ask: false }), true)
    check('task 是必需参数', (tool.parameters.required ?? []).includes('task'), true)

    const agent = fakeAgent({ header: { provider: 'magpie', model: 'auto/deepseek-flash' } })
    const run = (task) => tool.execute({ task }, { agent })

    // ── 可并行 + 操作型 → 并发 + 便宜档 ──
    const batch = await run('批量重命名这 50 个函数')
    check('批量操作 → 建议并发', batch.includes('并发'), true)
    check('批量操作 → 便宜快速档', batch.includes('便宜快速档'), true)
    check('批量操作 → 提示分批', batch.includes('分批'), true)

    // ── 依赖明确 → 串行 ──
    const serial = await run('先分析架构问题，然后重构核心模块')
    check('有依赖 → 建议串行', serial.includes('串行'), true)
    check('有依赖 → 不并发', serial.includes('并发 1 路'), false)
    check('有依赖 → 深度档', serial.includes('深度档'), true)

    // ── 小任务 → 不派发 ──
    const tiny = await run('帮我看看这个函数')
    check('小任务 → 不派发', tiny.includes('不派发'), true)

    // ── 散乱高 + 难度高 → 并发但收敛（原四维表缺口）──
    const hard = await run('审查这 8 个模块的架构设计，每个都要深度分析')
    check('散乱高+难度高 → 仍建议并发', hard.includes('并发'), true)
    check('散乱高+难度高 → 收敛并发数', hard.includes('收敛'), true)
    check('散乱高+难度高 → 明确标注补齐缺口', hard.includes('补齐原四维表缺口'), true)

    // ── 空 task 必须报错（不能静默返回空建议）──
    let threw = false
    try { await tool.execute({ task: '   ' }, { agent }) } catch { threw = true }
    check('空 task 报错', threw, true)

    // ── 报告必须含 Team 模式与本会话路由 ──
    //
    // 2026-11-19 阶段 2 测试审计：原来的 includes('Team 模式') / includes('置信度')
    // / includes('拆分建议') / includes('效率') 在任何报告里都恒真（这些标签无条件
    // 渲染），等于没有断言。现改成「标签 + 当次 verdict 算出的值」。
    // 变异：Team 三态渲染错、置信度标签错、拆分建议为空、效率档错 → 红。
    const full = await run('并发扫描 20 个仓库的安全问题')
    const fullVerdict = scoreTask('并发扫描 20 个仓库的安全问题').verdict
    check('报告含 Team 模式段',
      full.includes('Team 模式：(不可用，无法判断是否可用共享任务板)'), true)
    check('报告含置信度',
      full.includes(`置信度：${confidenceLabel(fullVerdict.confidence)}`), true)
    check('报告含拆分建议', /^拆分建议：建议/m.test(full), true)

    // ── 新增：并发区间与分批 ──
    check('报告含可下调至',
      full.includes(`可下调至 ${fullVerdict.concurrencyRange.min} 路（推荐 ${fullVerdict.concurrencyRange.max} 路；上下文吃紧取下限）`), true)
    const batchReport = await run('批量重命名这 50 个函数')
    const batchVerdict = scoreTask('批量重命名这 50 个函数').verdict
    check('大规模时报告含分批', batchReport.includes(`共需 ${batchVerdict.batches} 批`), true)
    check('报告含效率评估',
      batchReport.includes(`效率：${efficiencyLabel(batchVerdict.efficiency)}`), true)

    // ── 新增：只给数量、没给任务类型 → 必须警告 ──
    const onlyCount = await run('10 个文件')
    check('只给数量时警告未说明任务类型', onlyCount.includes('未说明任务类型'), true)

    // ── 新增：英文任务也能判断 ──
    const english = await run('rename 50 functions in batch')
    check('英文批量 → 并发', english.includes('并发'), true)
    check('英文批量 → 便宜档', english.includes('便宜快速档'), true)
    const englishDeep = await run('analyze the architecture')
    check('英文深度 → 深度档', englishDeep.includes('深度档'), true)

    // ── 新增：依赖优先于散乱（决策顺序）──
    const both = await run('批量并发处理，然后基于结果再汇总')
    check('依赖信号优先于散乱信号', both.includes('串行'), true)

    // ── 新增：变异测试发现的三个盲区 ──
    //
    // 2026-11-18 变异测试：把 MAX_CONCURRENCY 改成 1、置信度恒 high、
    // 效率恒 high 时，原测试仍全绿 —— 说明这三处行为没有断言保护。
    // 下面几条把它们钉住。

    // 1) 并发上限必须 > 1（改成 1 会让「并发」名存实亡）
    const bigBatch = await run('批量重命名这 50 个函数')
    const concMatch = bigBatch.match(/并发 (\d+) 路/)
    check('并发上限 > 1（变异盲区 1）', concMatch !== null && Number(concMatch[1]) > 1, true)

    // 2) 信号很少时置信度必须是「低」，不能恒为高
    const weak = await run('帮我看看这个函数')
    check('弱信号 → 置信度低（变异盲区 2）', weak.includes('低（建议告知用户这是粗略判断）'), true)

    // 3) 效率不能恒为 high：不派发必须标「不建议派发」，串行必须标「并发无收益」
    const tinyEff = await run('帮我看看这个函数')
    check('小任务 → 效率标「不建议派发」（变异盲区 3）', tinyEff.includes('不建议派发'), true)
    const serialEff = await run('先分析架构问题，然后重构核心模块')
    check('串行 → 效率标「—（并发无收益）」', serialEff.includes('—（并发无收益）'), true)

    // ── 审计回归：P0/P1 各一条锁 ──
    //
    // 以下每条对应 2026-11-18 逻辑审计发现的一个真实缺陷，
    // 修复后必须留一条断言防止回退。

    // P0-1：已识别任务类型时不得假警告「只能按标准档猜测」
    const renameTen = await run('重命名这 10 个文件')
    check('P0-1 已识别操作型时不假警告', renameTen.includes('未说明任务类型'), false)
    check('P0-1 重命名 → 便宜档', renameTen.includes('便宜快速档'), true)

    // P0-2：理由/警告里的并发数必须与结论一致
    //
    // 两种情形都要覆盖：
    //   a) 结论是「并发 N 路」→ 理由段里的并发数必须都等于 N
    //   b) 结论是「串行」→ 理由段里不得出现任何「并发 N 路」
    //      （否则就是「理由说并行、结论说串行」的同型矛盾）
    //
    // 2026-11-19 阶段 2 改造：下面保留原有「切中文散文」的断言（仍然有效），
    // 并在旁边新增结构化版本 —— 直接读 verdict.facts 的渲染结果。
    // 若 renderFacts 忽略 onlyFor，把 parallel-only 理由漏进 serial 报告，
    // 结构化两条会红；旧文本断言可能因文案变化而失效，不能只靠它。
    const converge = await run('深度审查这 3 个模块的架构')
    const convergeVerdict = scoreTask('深度审查这 3 个模块的架构').verdict
    const parallelConclusion = converge.match(/建议：并发 (\d+) 路/)
    const isSerialConclusion = converge.includes('建议：串行')
    const reasonBlock = converge.split('理由：')[1]?.split('注意：')[0] ?? ''
    const reasonNumbers = [...reasonBlock.matchAll(/并发 (\d+) 路/g)].map((m) => Number(m[1]))

    if (isSerialConclusion) {
      check(
        'P0-2 串行结论时理由段不得出现并发数字',
        reasonNumbers.length === 0,
        true,
      )
      check(
        'P0-2 串行结论时理由段不得主张并行',
        /适合并行|按规模摊派并发/.test(reasonBlock),
        false,
      )
    } else {
      check(
        'P0-2 理由段不含与结论不同的并发数',
        parallelConclusion !== null && reasonNumbers.every((n) => n === Number(parallelConclusion[1])),
        true,
      )
    }
    // 结构化版本：不再切中文散文，直接渲染 verdict.facts。
    // 变异：visible() 丢掉 onlyFor（parallel 事实一律渲染）→ 理由段出现
    // 「可同时开工 / 适合并行 / 按规模摊派并发」→ 红。
    const convergeFactsRender = renderFacts(convergeVerdict.facts, convergeVerdict)
    const convergeReasonText = convergeFactsRender.reasons.join('\n')
    check('P0-2 结构化：串行结论的理由段不得出现「并发 N 路」',
      /并发 \d+ 路/.test(convergeReasonText), false)
    check('P0-2 结构化：串行结论的理由段不得主张并行',
      /适合并行|按规模摊派并发|可同时开工/.test(convergeReasonText), false)

    // 收敛警告必须明确写出最终值，不能只写旧值。
    //
    // 改造说明：原代码是 `if (converge.includes('已收敛到'))` 条件分支——
    // 「深度审查这 3 个模块的架构」最终降级为 serial，gap.deepScatter 只允许
    // parallel 渲染，分支恒不触发（等于没有断言）。现拆成两条真断言：
    //   a) 串行降级语料：gap.deepScatter 事实存在但绝不渲染；
    //   b) 并行收敛语料：gap.deepScatterCap 警告必须写明最终 verdict.concurrency。
    const convergeScatterFact = convergeVerdict.facts.find((fact) => fact.code === 'gap.deepScatter')
    check('P0-2 串行降级语料确实存在 gap.deepScatter 事实', convergeScatterFact !== undefined, true)
    check('P0-2 串行降级时「并行但收敛并发」不渲染（原条件分支恒不触发，已改真断言）',
      converge.includes('收敛到'), false)
    const convergeParallelTask = '审查这 8 个模块的架构设计，每个都要深度分析'
    const convergeParallel = await run(convergeParallelTask)
    const convergeParallelVerdict = scoreTask(convergeParallelTask).verdict
    check(
      'P0-2 收敛警告写明最终并发数',
      convergeParallelVerdict.facts.some((fact) => fact.code === 'gap.deepScatterCap')
        && convergeParallel.includes(`收敛到 ${convergeParallelVerdict.concurrency}`),
      true,
    )
    // 效率降级为串行时，结论必须是串行（不能「建议并发」+「效率低」并存）
    if (converge.includes('效率：低')) {
      check('P0-2 效率低时结论必须是串行', isSerialConclusion, true)
    }
    // 结构化版本：低效率必须与 serial 同现。
    // 变异：efficiency low 只改文案不改 mode → 红。
    check(
      'P0-2 结构化：efficiency === low 时 verdict.mode 必须是 serial',
      convergeVerdict.efficiency !== 'low' || convergeVerdict.mode === 'serial',
      true,
    )

    // P1-3：阶段性依赖不得宣称「无依赖」
    const phased = await run('分阶段处理这 10 个文件，每阶段依赖上一阶段')
    check('P1-3 阶段依赖 → 串行', phased.includes('串行'), true)
    check('P1-3 阶段依赖 → 不宣称无依赖', phased.includes('无强依赖信号'), false)

    // P1-4：用户明确要求串行时必须串行（把显式约束读反是最严重错误）
    const noConcurrent = await run('不要并发，按顺序处理这 10 个文件')
    check('P1-4 明确要求串行 → 串行', noConcurrent.includes('串行'), true)
    check('P1-4 明确要求串行 → 不出现并发建议', /建议：并发 \d+ 路/.test(noConcurrent), false)

    // P1-5：只有 1 个单元时不派发
    const oneFile = await run('并发检查这 1 个文件')
    check('P1-5 单文件 → 不派发', oneFile.includes('不派发'), true)

    // P1-9：英文子串不得误判（strengthen 含 then、information 含 format）
    // 注意：断言只看「建议：」那一行。
    // 「执行要点」段会提到「分多条消息会变成串行」，用全文 includes('串行') 会误命中。
    const modeLineOf = (report) => report.match(/^建议：(.+)$/m)?.[1] ?? ''
    const strengthen = await run('strengthen the 10 functions')
    check('P1-9 strengthen 不触发依赖', modeLineOf(strengthen).includes('串行'), false)
    const information = await run('summarize information from 10 files')
    check('P1-9 information 不触发格式化', information.includes('模型档：便宜快速档'), false)

    // P1-9 加强：多个子串陷阱一起验证（变异测试发现原断言不够）
    //
    // 注意：断言必须只看「模型档：」那一行。
    // 因为「只给数量」的警告文案里也会提到「深度档」「便宜档」这些词
    // （它是在解释「补上任务类型就能判断档位」），
    // 用全文 includes 会误命中警告文字。
    const tierOf = (report) => report.match(/模型档：(.+)/)?.[1]?.trim() ?? ''
    const substringTraps = [
      ['copyright headers in 10 files', '便宜快速档'],   // copy
      ['designated 10 modules', '深度档'],               // design
      ['research the 10 repositories', '便宜快速档'],    // search
      ['account for the 10 items', '便宜快速档'],        // count
    ]
    for (const [task, forbidden] of substringTraps) {
      const out = await run(task)
      check(
        `P1-9 子串陷阱「${task.slice(0, 20)}」不误判`,
        tierOf(out) === forbidden,
        false,
      )
    }

    // P1-6 加强：真实加速比必须是「总子任务数 / 批次数」，不是单批并行度。
    // 10 个文件、并发 8 → 2 批 → 真实 5×，不是 8×。
    const realGain = await run('检查这 10 个文件')
    const gainMatch = realGain.match(/约 ([\d.]+)× 加速/)
    const reportedGain = gainMatch ? Number(gainMatch[1]) : 0
    check(
      'P1-6 加速比是真实值（10 文件 2 批 → 5×，不是 8×）',
      reportedGain > 0 && reportedGain <= 5.5,
      true,
    )
  }
}
/** 原 test.mjs 行 1147-1393（247 行）。 */
export async function part05() {
  sectionMark('[20] 渲染层自洽性：mode / efficiency / 区间 / 分批 必须同向')
  {
    // 2026-11-18 渲染层检查发现：逻辑层修好后，渲染层仍可能出现
    //   「建议：并发 2 路」+「效率：低（收益可能为负，建议串行）」
    // 这类矛盾。本节把「报告文本自洽」固化成断言。

    const ctx = fakeCtx({
      policy: [{ provider: 'magpie', model: 'zhipu/glm-5.3-flash' }],
      uiSelection: null,
    })
    apply(ctx)
    const tool = ctx.registeredTools.find((d) => d.name === 'suggest_concurrency')
    const agent = fakeAgent({ header: { provider: 'magpie', model: 'auto/deepseek-flash' } })
    const run = (task) => tool.execute({ task }, { agent })

    const tasks = [
      '批量重命名这 50 个函数',
      '审查这 8 个模块的架构设计，每个都要深度分析',
      '深度审查这 3 个模块的架构',
      '并发检查这 1 个文件',
      '检查这 10 个文件',
      '不要并发，按顺序处理这 10 个文件',
      '先分析架构问题，然后重构核心模块',
      '帮我看看这个函数',
      '10 个文件',
    ]

    for (const task of tasks) {
      const out = await run(task)
      const conc = out.match(/建议：并发 (\d+) 路/)
      const isSerial = out.includes('建议：串行')
      // 新版推理报告在【为什么不选别的】里必然有一行「不派发：…」（那是被否掉的
      // 备选方案，不是结论）。这里必须锚定到旧评分卡的结论行「建议：不派发」，
      // 否则所有报告都会被误判成 single。
      const isSingle = /^建议：不派发/m.test(out)
      const eff = out.match(/效率：(.+)/)?.[1]?.trim() ?? ''
      const range = out.match(/可下调至 (\d+) 路（推荐 (\d+) 路/)
      const batches = out.match(/共需 (\d+) 批/)

      // 结构化真相：报告文本必须与 scoreTask 的最终 verdict 同向。
      // 改造说明：原 `/^高|^中（/` 靠切中文标签（第二个分支的 ^ 容易被误读，
      // 且文案一改就失效）；这里直接比 verdict.efficiency / verdict.mode，
      // 不降低强度，只是把「同向」检查从散文切分改为结构化字段。
      // 变异：渲染层把 mode 或效率档写错 → 下面两条红。
      const verdict20 = scoreTask(task).verdict
      const renderedMode = conc !== null ? 'parallel' : isSerial ? 'serial' : isSingle ? 'single' : 'unknown'
      check(`报告 mode == verdict.mode（${task.slice(0, 15)}）`, renderedMode, verdict20.mode)
      check(`报告效率标签 == verdict.efficiency（${task.slice(0, 15)}）`, eff, efficiencyLabel(verdict20.efficiency))

      if (conc && range) {
        const final = Number(conc[1])
        const lo = Number(range[1])
        const hi = Number(range[2])
        check(`区间包含结论（${task.slice(0, 15)}）`, final >= lo && final <= hi, true)
      }
      if (conc && batches) {
        const subtasksMatch = out.match(/规模\s+(\d+) 项/)
        if (subtasksMatch) {
          const capacity = Number(batches[1]) * Number(conc[1])
          check(`分批容量足够（${task.slice(0, 15)}）`, capacity >= Number(subtasksMatch[1]), true)
        }
      }
      if (isSerial) {
        check(`串行时效率不为高/中（${task.slice(0, 15)}）`, /^高|^中（/.test(eff), false)
        // 结构化版本：直接看 verdict.efficiency。
        // 变异：串行时 efficiency 仍为 high/moderate（只改文案不改字段）→ 红。
        check(`结构化：串行时 verdict.efficiency 不为 high/moderate（${task.slice(0, 15)}）`,
          ['high', 'moderate'].includes(verdict20.efficiency), false)
      }
      if (isSingle) {
        check(`不派发时效率为「不建议派发」（${task.slice(0, 15)}）`, eff.includes('不建议派发'), true)
      }
      if (eff.startsWith('低')) {
        check(`效率低时结论已改串行（${task.slice(0, 15)}）`, isSerial, true)
        // 结构化版本：低效率必须与 serial mode 同现。
        // 变异：efficiency low 只改文案不改 mode → 红。
        check(`结构化：效率低时 verdict.mode 必须是 serial（${task.slice(0, 15)}）`, verdict20.mode, 'serial')
      }
    }
  }

  sectionMark('[21] 区间语义：结论必须在区间内，且上限受难度约束')
  {
    // 2026-11-18 审计 P2-7：早先 hardMax / deepPenalty 是死代码，
    // 区间退化成 min(2,c)–c。修复后必须保证两条不变量：
    //   1. 结论 concurrency 落在 [min, max] 内
    //   2. 难度越高，单批上限越低（浅 8 / 中 6 / 深 4）
    const samples = [
      ['批量重命名这 50 个函数', 'none'],
      ['分析并评估这 20 个文件', 'medium'],
      ['深度审查这 20 个模块的架构', 'high'],
      ['检查这 10 个文件', 'none'],
      ['审查这 8 个模块的架构设计，每个都要深度分析', 'high'],
    ]

    for (const [task, expectDeep] of samples) {
      const v = scoreTask(task).verdict
      if (v.mode !== 'parallel') continue
      check(
        `结论在区间内（${task.slice(0, 18)}）`,
        v.concurrency >= v.concurrencyRange.min && v.concurrency <= v.concurrencyRange.max,
        true,
      )
    }

    // 上限随难度递减
    const shallow = scoreTask('批量重命名这 50 个函数').verdict.concurrencyRange.max
    const medium = scoreTask('分析并评估这 20 个文件').verdict.concurrencyRange.max
    const deep = scoreTask('深度审查这 20 个模块的架构').verdict.concurrencyRange.max
    // 下限断言：>=2 路时下限应为 2（不是恒为 1），否则「取下限」没有意义
    const manyFiles = scoreTask('检查这 10 个文件').verdict
    check('多任务时区间下限为 2', manyFiles.concurrencyRange.min, 2)
    const fewFiles = scoreTask('检查这 2 个文件').verdict
    check('少任务时下限不超过结论', fewFiles.concurrencyRange.min <= fewFiles.concurrency, true)

    check('浅任务上限 8', shallow, 8)
    check('中任务上限 6（低于浅）', medium, 6)
    check('深任务上限 4（低于中）', deep, 4)
    check('上限随难度单调递减', shallow >= medium && medium >= deep, true)
  }

  sectionMark('[22] 融合官方并发指导：写冲突风险 + 执行要点')
  {
    // 2026-11-18：对比官方 dsh-tool-subagent/src/index.ts:376 的 system prompt 后融合。
    //
    // 官方强调的执行细节（我们早先缺）：
    //   1. 并发必须在同一条 assistant 消息里发起（分多条 = 串行，建议落空）
    //   2. 派发后不要 sleep 轮询
    //   3. 写文件需显式协调（Bash/格式化/代码生成不检测冲突）
    //   4. 整合者必须 review diff + 跑测试
    //
    // 我们保留的决策优势：该不该并发、几路、什么档、效率评估。

    const ctx = fakeCtx({
      policy: [{ provider: 'magpie', model: 'zhipu/glm-5.3-flash' }],
      uiSelection: null,
    })
    apply(ctx)
    const tool = ctx.registeredTools.find((d) => d.name === 'suggest_concurrency')
    const agent = fakeAgent({ header: { provider: 'magpie', model: 'auto/deepseek-flash' } })
    const run = (task) => tool.execute({ task }, { agent })

    // 1) 操作型任务 → 写冲突高风险 + 完整执行要点
    const rename = await run('批量重命名这 50 个函数')
    check('操作型 → 写冲突高风险', rename.includes('写冲突风险：高'), true)
    check('操作型 → 提示 writeScopes', rename.includes('writeScopes'), true)
    check('操作型 → 执行要点含「同一条消息」', rename.includes('同一条消息'), true)
    check('操作型 → 执行要点含「不要 sleep 轮询」', rename.includes('sleep 轮询'), true)
    check('操作型 → 执行要点含 review diff', rename.includes('review 最终 diff'), true)

    // 2) 分析型任务 → 写冲突低风险，且不出现写协调条目
    const review = await run('审查这 8 个模块的架构设计，每个都要深度分析')
    check('分析型 → 写冲突低风险', review.includes('写冲突风险：低'), true)
    // 新版推理报告在【并发度·依据】里会提醒「描述未给出文件路径…派发前必须补
    // writeScopes」（合理的通用建议）。这条断言原本锁的是旧评分卡不误报写冲突，
    // 因此只看旧评分卡区间（从「四维评分：」开始），不把推理段的通用提醒算进来。
    check('分析型 → 评分卡不提示 writeScopes', review.slice(review.indexOf('四维评分：')).includes('writeScopes'), false)
    check('分析型 → 仍要求同一条消息', review.includes('同一条消息'), true)

    // 3) 串行/不派发时不给执行要点（没并发就没什么可执行的）
    const serial = await run('先分析架构问题，然后重构核心模块')
    check('串行 → 写冲突标记为不并发', serial.includes('写冲突风险：—（不并发）'), true)
    check('串行 → 不给并发执行要点', serial.includes('必须在**同一条消息**'), false)

    const single = await run('帮我看看这个函数')
    check('不派发 → 不给并发执行要点', single.includes('必须在**同一条消息**'), false)

    // 4) 决策层优势仍在（官方没有这些）
    //
    // 2026-11-19 阶段 2 测试审计：原来四个 includes 检查的都是无条件渲染的标签，
    // 恒真。现改为「标签 + 当次 verdict 算出的值」，才能抓到渲染退化。
    const reviewVerdict = scoreTask('审查这 8 个模块的架构设计，每个都要深度分析').verdict
    check('保留四维评分',
      ['可并行性', '依赖关系', '思考难度', '操作型'].every((name) => review.includes(`  ${name}`)), true)
    check('保留可下调至',
      review.includes(`可下调至 ${reviewVerdict.concurrencyRange.min} 路（推荐 ${reviewVerdict.concurrencyRange.max} 路；上下文吃紧取下限）`), true)
    check('保留效率评估',
      review.includes(`效率：${efficiencyLabel(reviewVerdict.efficiency)}`), true)
    check('保留模型档建议',
      review.includes(`模型档：${tierLabel(reviewVerdict.modelTier)}`), true)
  }

  sectionMark('[23] Team 三态渲染必须互斥（审计 P0-1）')
  {
    // 2026-11-18 测试审计 P0-1：Team 三态（undefined/false/true）渲染
    // 完全无断言 —— 三个变异全存活。而三态语义完全不同：
    //   undefined → 无法判断，不提示任务板
    //   true      → 提示用 writeScopes 划分写入范围
    //   false     → 并发>2 时提示降到 2-3 路
    // 若 agentTeams 服务名变更，teamEnabled 恒返回 undefined，
    // 报告永远显示「不可用」，模型因此不划分写入范围 —— 正是官方警告的并发事故源。
    const runWith = async (team) => {
      const c = fakeCtx({ policy: [{ provider: 'magpie', model: 'zhipu/glm-5.3-flash' }], team })
      apply(c)
      const t = c.registeredTools.find((d) => d.name === 'suggest_concurrency')
      const ag = fakeAgent({ header: { provider: 'magpie', model: 'auto/deepseek-flash' } })
      // 用并发>2 的任务，才能触发「降到 2-3 路」提示
      return t.execute({ task: '批量重命名这 50 个函数' }, { agent: ag })
    }

    const unavailable = await runWith(undefined)
    check('Team 不可用 → 明确标注', unavailable.includes('Team 模式：(不可用'), true)
    check('Team 不可用 → 不提示任务板', unavailable.includes('建议为每个子任务建一条任务板条目'), false)

    const enabled = await runWith(true)
    check('Team 已开启 → 标注已开启', enabled.includes('已开启 → 并发时可用共享任务板'), true)
    check('Team 已开启 → 提示 writeScopes', enabled.includes('建议为每个子任务建一条任务板条目'), true)
    check('Team 已开启 → 不提示降并发', enabled.includes('建议降到 2-3 路'), false)

    const disabled = await runWith(false)
    check('Team 未开启 → 标注未开启', disabled.includes('未开启 → 并发仍可行'), true)
    check('Team 未开启 → 提示降并发', /并发 \d+ 路时若无任务板，建议降到 2-3 路/.test(disabled), true)
    check('Team 未开启 → 不提示 writeScopes', disabled.includes('建议为每个子任务建一条任务板条目'), false)
  }

  sectionMark('[24] 白名单 0/1/多条的渲染分支（审计 P0-2）')
  {
    // 2026-11-18 测试审计 P0-2：白名单渲染零覆盖，五个变异全存活。
    // 其中「只有 1 条路由」的警告是本插件存在的核心理由之一 ——
    // 用户配了 1 条却期望按难度分档并发时，模型必须知道做不到。
    const runWithPolicy = async (policy) => {
      const c = fakeCtx({ policy, team: true })
      apply(c)
      const t = c.registeredTools.find((d) => d.name === 'suggest_concurrency')
      const ag = fakeAgent({ header: { provider: 'magpie', model: 'auto/deepseek-flash' } })
      return t.execute({ task: '检查这 10 个文件' }, { agent: ag })
    }

    const zero = await runWithPolicy([])
    check('0 条路由 → 不渲染路由段', zero.includes('本会话可选路由'), false)

    const one = await runWithPolicy([{ provider: 'magpie', model: 'zhipu/glm-5.3-flash' }])
    check('1 条路由 → 警告无法分档', one.includes('只有 1 条可选路由'), true)
    check('1 条路由 → 说明只能重复用同一模型', one.includes('并发只能重复用同一个模型'), true)

    const three = await runWithPolicy([
      { provider: 'a', model: 'm1' }, { provider: 'b', model: 'm2' }, { provider: 'c', model: 'm3' },
    ])
    check('3 条路由 → 条数正确', three.includes('本会话可选路由 3 条'), true)
    check('3 条路由 → 全部列出', three.includes('a/m1') && three.includes('b/m2') && three.includes('c/m3'), true)
    check('3 条路由 → 不警告无法分档', three.includes('只有 1 条可选路由'), false)

    const eight = await runWithPolicy(Array.from({ length: 8 }, (_, i) => ({ provider: 'p', model: `m${i}` })))
    check('8 条路由 → 条数正确', eight.includes('本会话可选路由 8 条'), true)
    check('8 条路由 → 只列 6 条', eight.includes('p/m0') && eight.includes('p/m5') && eight.includes('p/m6'), false)
    check('8 条路由 → 有截断提示', eight.includes('还有 2 条'), true)
  }
}
/** 原 test.mjs 行 1396-1561（166 行）。 */
export async function part06() {
  sectionMark('[25] facts 契约：决策层只输出结构化事实（INV-1）')
  {
    // 契约 §7 的 24 条冻结语料；本节全部基于这批语料，不依赖任何备份目录。
    const scored = FROZEN_CORPUS.map((task) => ({ task, ...scoreTask(task) }))
    const allFacts = scored.flatMap(({ task, verdict }) => verdict.facts.map((fact) => ({ task, fact })))

    // ── 1. verdict 形状：恰好 10 个键 + 5 个散文字段不存在（契约 §1）──
    // 变异：decide() 把 reasons/warnings/efficiencyNote/writeRiskNote/splitHint
    // 任一字段带回来 → 对应断言红。
    const EXPECTED_VERDICT_KEYS = ['batches', 'concurrency', 'concurrencyRange', 'confidence',
      'efficiency', 'efficiencyGain', 'facts', 'mode', 'modelTier', 'writeRisk']
    const badVerdictShapes = scored
      .filter(({ verdict }) => JSON.stringify(Object.keys(verdict).sort()) !== JSON.stringify(EXPECTED_VERDICT_KEYS))
      .map(({ task, verdict }) => ({ task, keys: Object.keys(verdict) }))
    check('verdict 恰好 10 个键（契约 §1 冻结形状）', badVerdictShapes, [])
    const presentProseKeys = scored.flatMap(({ task, verdict }) =>
      VERDICT_PROSE_KEYS.filter((key) => key in verdict).map((key) => `${task} :: ${key}`))
    check('五个散文字段（reasons/warnings/efficiencyNote/writeRiskNote/splitHint）全部不存在',
      presentProseKeys, [])

    // ── 2. facts 非空 + INV-1 三分法（code 正则 / scatter·deep 枚举 / words 长度与标点）──
    // 变异：facts 清空、payload 混入新键、code 写成中文、scatter 取值越界、
    // words 超长或含「→、（）、」等排版字符 → 对应断言红。
    const emptyFacts = scored
      .filter(({ verdict }) => !Array.isArray(verdict.facts) || verdict.facts.length === 0)
      .map(({ task }) => task)
    check('每条语料的 facts 都是非空数组（facts 是唯一过程证据）', emptyFacts, [])
    check('样本非空：24 条语料共产生 fact 条数 > 0（防止后续断言恒真）', allFacts.length > 0, true)
    const badFactKeys = allFacts
      .filter(({ fact }) => Object.keys(fact).some((key) => !FACT_KEY_WHITELIST.includes(key)))
      .map(({ task, fact }) => ({ task, keys: Object.keys(fact) }))
    check('fact 的键只允许 {code,words,subtasks,cap,gain,scatter,deep}', badFactKeys, [])
    const badFactCodes = allFacts
      .filter(({ fact }) => typeof fact.code !== 'string' || !FACT_CODE_PATTERN.test(fact.code))
      .map(({ task, fact }) => ({ task, code: fact.code }))
    check('fact.code 全部匹配契约 §6 正则（允许 camelCase 后续段）', badFactCodes, [])
    const badFactEnums = []
    for (const { task, fact } of allFacts) {
      if ('scatter' in fact && !SCATTER_VALUES.includes(fact.scatter)) badFactEnums.push({ task, key: 'scatter', value: fact.scatter })
      if ('deep' in fact && !DEEP_VALUES.includes(fact.deep)) badFactEnums.push({ task, key: 'deep', value: fact.deep })
    }
    check('fact.scatter / deep 只取固定枚举（scatter: high|none；deep: high|medium|low|none）', badFactEnums, [])
    const badFactWords = []
    for (const { task, fact } of allFacts) {
      if (!('words' in fact)) continue
      if (!Array.isArray(fact.words)) { badFactWords.push({ task, words: fact.words, why: '非数组' }); continue }
      if (fact.words.length > 3) badFactWords.push({ task, words: fact.words, why: '超过 3 个' })
      for (const word of fact.words) {
        if (typeof word !== 'string') badFactWords.push({ task, word, why: '非字符串' })
        else if (word.length > 12) badFactWords.push({ task, word, why: '长度 > 12' })
        else if (/[→、（）]/.test(word)) badFactWords.push({ task, word, why: '含排版字符' })
      }
    }
    check('fact.words：≤3 个、每个 ≤12 字、不含箭头/顿号/括号', badFactWords, [])
    const conclusionNumbers = allFacts
      .filter(({ fact }) => 'concurrency' in fact || 'batches' in fact)
      .map(({ task, fact }) => ({ task, fact }))
    check('fact 不携带结论数字（concurrency / batches 禁止进 payload）', conclusionNumbers, [])

    // ── 3. 关键证据 1（契约 §0 第 1 行）：parallel 信号事实存在，但最终 single 不渲染 ──
    // 变异：删掉 concurrency.singleUnit（single 降级失效）、或 renderFacts 忽略
    // onlyFor（parallel 话术漏进 single 报告）→ 红。
    const evidence1 = scoreTask('并发检查这 1 个文件').verdict
    const evidence1Codes = evidence1.facts.map((fact) => fact.code)
    check('证据 1：最终 mode 是 single（1 个单元不派发）', evidence1.mode, 'single')
    check('证据 1：facts 同时含 mode.parallel.signal 与 concurrency.singleUnit',
      [evidence1Codes.includes('mode.parallel.signal'), evidence1Codes.includes('concurrency.singleUnit')], [true, true])
    check('证据 1：parallel-only 事实「可同时开工」在最终 single 下不渲染',
      renderFacts(evidence1.facts, evidence1).reasons.some((line) => line.includes('可同时开工')), false)
    check('证据 1：同一事实在 parallel 上下文可渲染（证明上一条不是恒真）',
      renderFacts(evidence1.facts, { ...evidence1, mode: 'parallel', concurrency: 3 })
        .reasons.some((line) => line.includes('可同时开工')), true)

    // ── 4. 关键证据 2（契约 §0 第 2 行）：defaultThree + 效率降级事实均在，最终 serial ──
    // 变异：效率 low 只改文案不改 mode、或删掉 efficiency.downgradeReason、
    // 或 renderFacts 忽略 onlyFor → 红。
    const evidence2 = scoreTask('并发深度审查这些模块的架构').verdict
    const evidence2Codes = evidence2.facts.map((fact) => fact.code)
    check('证据 2：最终 mode 是 serial 且 efficiency 是 low（效率降级路径）',
      [evidence2.mode, evidence2.efficiency], ['serial', 'low'])
    check('证据 2：facts 同时含 concurrency.defaultThree 与 efficiency.downgradeReason',
      [evidence2Codes.includes('concurrency.defaultThree'), evidence2Codes.includes('efficiency.downgradeReason')], [true, true])
    check('证据 2：parallel-only 事实「按保守值摊派」在最终 serial 下不渲染',
      renderFacts(evidence2.facts, evidence2).reasons.some((line) => line.includes('按保守值摊派')), false)
    check('证据 2：同一事实在 parallel 上下文可渲染（证明上一条不是恒真）',
      renderFacts(evidence2.facts, { ...evidence2, mode: 'parallel', concurrency: 3 })
        .reasons.some((line) => line.includes('按保守值摊派')), true)

    // ── 5. 关键证据 3（契约 §0 第 3 行）：supersededBy 声明式去重 ──
    // 变异：FACT_RULES 里删掉 mode.parallel.scale 的 supersededBy →
    // 「适合并行」与「按规模摊派并发」同时出现 → 红。
    const evidence3 = scoreTask('审查这 8 个模块的架构设计，每个都要深度分析').verdict
    const evidence3Codes = evidence3.facts.map((fact) => fact.code)
    check('证据 3：facts 同时含 mode.parallel.scale 与 concurrency.byScale',
      [evidence3Codes.includes('mode.parallel.scale'), evidence3Codes.includes('concurrency.byScale')], [true, true])
    const evidence3Reasons = renderFacts(evidence3.facts, evidence3).reasons.join('\n')
    check('证据 3：supersededBy 生效——「适合并行」不渲染、「按规模摊派并发」保留',
      [evidence3Reasons.includes('适合并行'), evidence3Reasons.includes('按规模摊派并发')], [false, true])

    // ── 6. 全语料 onlyFor 守门：最终 mode ≠ parallel 时所有 parallel-only 事实不渲染 ──
    // 变异：visible() 丢掉 onlyFor 判断（parallel 事实一律渲染）→ 红。
    const parallelOnlyFacts = []
    const leakedParallelOnly = []
    for (const { task, verdict } of scored) {
      const rendered = renderFacts(verdict.facts, verdict)
      const renderedText = [...rendered.reasons, ...rendered.warnings]
      for (const fact of verdict.facts) {
        const rule = FACT_RULES[fact.code]
        if (rule === undefined || rule.onlyFor === undefined) continue
        if (rule.onlyFor.length !== 1 || rule.onlyFor[0] !== 'parallel') continue
        parallelOnlyFacts.push({ task, code: fact.code, mode: verdict.mode })
        if (verdict.mode === 'parallel') continue
        const text = rule.text(fact, verdict)
        if (renderedText.includes(text)) leakedParallelOnly.push({ task, code: fact.code })
      }
    }
    check('样本非空：存在 onlyFor=parallel 的事实（防止下一条恒真）', parallelOnlyFacts.length > 0, true)
    check('最终 mode ≠ parallel 时，所有 parallel-only 事实均不渲染', leakedParallelOnly, [])

    // ── 6b. gap.deepScatterCap 的存在条件：只与最终 parallel 共存 ──
    //
    // 测试审计记录（2026-11-19）：曾错误假设「serial 效率降级语料也有 Cap 事实」。
    // 实际 Cap 的 push 条件是 conservative < concurrency（即 concurrency > 4），
    // 而效率降级为 serial 的语料 concurrency 都是 3 → 不可能有 Cap。
    // 正确断言：Cap 只与最终 parallel 共存。
    // 变异：在 serial 分支误 push Cap、或 Cap 触发条件写错 → 红。
    const capEntries = scored.filter(({ verdict }) => verdict.facts.some((fact) => fact.code === 'gap.deepScatterCap'))
    check('gap.deepScatterCap 只与最终 parallel 共存（serial/single 下绝不出现）',
      capEntries.length > 0 && capEntries.every(({ verdict }) => verdict.mode === 'parallel'), true)

    // ── 7. efficiencyGain 四态（契约 §1）──
    // 变异：single / 原串行返回数字、或效率降级后把 gain 置 null → 红。
    const parallelEntries = scored.filter(({ verdict }) => verdict.mode === 'parallel')
    check('efficiencyGain：parallel → number（> 0）', parallelEntries.length > 0
      && parallelEntries.every(({ verdict }) => typeof verdict.efficiencyGain === 'number'
        && Number.isFinite(verdict.efficiencyGain) && verdict.efficiencyGain > 0), true)
    const serialLowEntries = scored.filter(({ verdict }) => verdict.mode === 'serial' && verdict.efficiency === 'low')
    check('efficiencyGain：serial 且效率降级（efficiency=low）→ 保留原 gain（number）', serialLowEntries.length > 0
      && serialLowEntries.every(({ verdict }) => typeof verdict.efficiencyGain === 'number'
        && Number.isFinite(verdict.efficiencyGain) && verdict.efficiencyGain > 0), true)
    const serialNeutralEntries = scored.filter(({ verdict }) => verdict.mode === 'serial' && verdict.efficiency === 'neutral')
    check('efficiencyGain：serial 且本来就走串行（efficiency=neutral）→ null', serialNeutralEntries.length > 0
      && serialNeutralEntries.every(({ verdict }) => verdict.efficiencyGain === null), true)
    const singleEntries = scored.filter(({ verdict }) => verdict.mode === 'single')
    check('efficiencyGain：single → null', singleEntries.length > 0
      && singleEntries.every(({ verdict }) => verdict.efficiencyGain === null), true)

    // ── 8. 事实码覆盖：24 条语料 === 契约 §3 全表 36 条（P2-7b 新增 rangeFloorLow）──
    // 变异：漏 push 任一事实码、或 FACT_RULES 多/少一条 → 红。
    const producedCodes = [...new Set(allFacts.map(({ fact }) => fact.code))]
    check('24 条语料产出的 distinct 事实码数 === 36（契约 §3 全表覆盖）', producedCodes.length, 36)
    check('FACT_RULES 恰好 36 条，且与语料产出双向全覆盖', {
      ruleCount: Object.keys(FACT_RULES).length,
      missingRules: producedCodes.filter((code) => FACT_RULES[code] === undefined),
      unusedRules: Object.keys(FACT_RULES).filter((code) => !producedCodes.includes(code)),
    }, { ruleCount: 36, missingRules: [], unusedRules: [] })

    // ── 9. 确定性：同一 task 连跑 3 次，facts 的 code 序列完全相同 ──
    // 变异：facts 顺序依赖 Set/对象遍历或引入随机数 → 红。
    const unstableTasks = []
    for (const task of FROZEN_CORPUS) {
      const signatures = [0, 1, 2].map(() => JSON.stringify(scoreTask(task).verdict.facts.map((fact) => fact.code)))
      if (new Set(signatures).size !== 1) unstableTasks.push(task)
    }
    check('确定性：同一 task 连跑 3 次，facts 的 code 序列完全相同（24 条语料）', unstableTasks, [])
  }
}
/** 原 test.mjs 行 1563-1607（45 行）。 */
export async function part07() {
  sectionMark('[26] 渲染不变式：INV-2 / INV-3 / §8 文案保真')
  {
    const scored = FROZEN_CORPUS.map((task) => ({ task, ...scoreTask(task) }))
    const TEAM_STATES = [true, false, undefined]

    // 先产 72 份报告：24 条语料 × 3 种 Team 状态（与契约 §8 的实测口径一致）。
    const reports = []
    for (const entry of scored) {
      for (const team of TEAM_STATES) {
        reports.push({
          task: entry.task,
          team,
          dimensions: entry.dimensions,
          verdict: entry.verdict,
          report: buildConcurrencyReport(entry.task, entry.dimensions, entry.verdict, team, undefined),
        })
      }
    }

    // ── 1. INV-2：最终 mode ≠ parallel 时不得出现任何并行话术（10 条冻结正则）──
    // 变异：renderFacts 忽略 onlyFor（parallel 事实一律渲染）→ 非 parallel 报告
    // 命中「可同时开工 / 按规模摊派并发 / 适合并行」等 → 红。
    const PARALLEL_PHRASES = [
      /可同时开工/,
      /按规模摊派并发/,
      /适合并行/,
      /共需 \d+ 批/,
      /可下调至/,
      /收敛到 \d+ 路/,
      /超过建议上限/,
      /同一条消息/,
      /建议为每个子任务建一条任务板条目/,
      /建议降到 2-3 路/,
    ]
    const nonParallelReports = reports.filter((entry) => entry.verdict.mode !== 'parallel')
    check('INV-2 样本覆盖：非 parallel 报告 > 0 份（防止断言恒真）', nonParallelReports.length > 0, true)
    const inv2Hits = []
    for (const entry of nonParallelReports) {
      for (const pattern of PARALLEL_PHRASES) {
        const hit = entry.report.match(pattern)
        if (hit !== null) inv2Hits.push({ task: entry.task, team: entry.team, hit: hit[0], pattern: String(pattern) })
      }
    }
    check('INV-2：最终 mode ≠ parallel 时报告不命中任何并行话术（10 条正则 × 全部非 parallel 报告）', inv2Hits, [])

  return { scored, reports }
  }
}
/** 原 test.mjs 行 1608-1965（358 行）。 */
export async function part08(shared) {
  const { scored, reports } = shared
    // ── 2. INV-3：最终 mode = parallel 时每处「并发 N 路」=== verdict.concurrency ──
    // 变异：任意一处渲染用旧 concurrency（如 deepCap 写 hardMax 而非最终值）→ 红。
    const parallelReports = reports.filter((entry) => entry.verdict.mode === 'parallel')
    check('INV-3 样本覆盖：parallel 报告 > 0 份（防止断言恒真）', parallelReports.length > 0, true)
    const inv3Hits = []
    let inv3Matches = 0
    for (const entry of parallelReports) {
      for (const match of entry.report.matchAll(/并发 (\d+) 路/g)) {
        inv3Matches += 1
        const rendered = Number.parseInt(match[1], 10)
        if (rendered !== entry.verdict.concurrency) {
          inv3Hits.push({ task: entry.task, team: entry.team, rendered, expected: entry.verdict.concurrency })
        }
      }
    }
    check('INV-3：每处「并发 N 路」都等于 verdict.concurrency', inv3Hits, [])
    check('INV-3：至少出现一处可校验的「并发 N 路」（防止空匹配恒真）', inv3Matches > 0, true)

    // ── 2b. gap.deepScatterCap 的渲染值必须 === 最终 verdict.concurrency ──
    // Cap 只出现在 parallel + 深度任务且需要收敛的语料（实测 2 条）。
    // 变异：文案写死旧的 hardMax / 保守值而非最终并发数 → 红。
    const capReports = reports.filter((entry) => entry.team === true
      && entry.verdict.facts.some((fact) => fact.code === 'gap.deepScatterCap'))
    const capOffenders = []
    for (const entry of capReports) {
      // 注意：契约 §3 的原文是「并发收敛到 $C（…」，数字后没有「路」字，
      // 因此这里只匹配「收敛到 N」，不要照抄 INV-2 的「收敛到 N 路」。
      const match = entry.report.match(/收敛到 (\d+)/)
      if (match === null || Number(match[1]) !== entry.verdict.concurrency) {
        capOffenders.push({ task: entry.task, rendered: match?.[1] ?? null, expected: entry.verdict.concurrency })
      }
    }
    check('gap.deepScatterCap 报告写明「收敛到 verdict.concurrency」（含 Cap 的语料）',
      capReports.length > 0 && capOffenders.length === 0, true)

    // ── 3. §8 文案保真：新增行 0，消失只允许 4 类 ──
    //
    // 旧实现（阶段 2 之前）没有 facts，直接在决定过程里 push 中文散文。
    // 这里用 FACT_RULES 把**全部** facts 渲染成散文（不按 onlyFor 过滤、不做
    // supersededBy 去重），并复刻旧实现效率降级时的两段正则回删（契约 §4
    // 544-552），得到「旧实现报告」。这是测试自带的 oracle，不读备份目录。
    //
    // 契约 §8 冻结：24 条语料 × 3 种 Team 状态 = 72 份报告中，
    // 新增行 0，删除行恰好 4 类、共 33 份报告有差异。
    const LEGACY_REASON_PATTERN = /适合并行|按规模摊派并发|可同时开工|并行但收敛并发/
    const LEGACY_WARNING_PATTERN = /并发\s*\d+\s*路|收敛到|建议分批|摊派并发|超过建议上限/
    function renderAllFactsLikeLegacy(facts, verdict) {
      const reasons = []
      const warnings = []
      for (const fact of facts) {
        const rule = FACT_RULES[fact.code]
        if (rule === undefined) continue
        const text = rule.text(fact, verdict)
        if (rule.bucket === 'reason') reasons.push(text)
        else if (rule.bucket === 'warning') warnings.push(text)
      }
      // 旧实现只在「效率降级为 low」时做这两段正则回删；新实现由 onlyFor 取代。
      if (verdict.efficiency === 'low') {
        for (let i = reasons.length - 1; i >= 0; i--) if (LEGACY_REASON_PATTERN.test(reasons[i])) reasons.splice(i, 1)
        for (let i = warnings.length - 1; i >= 0; i--) if (LEGACY_WARNING_PATTERN.test(warnings[i])) warnings.splice(i, 1)
      }
      return { reasons, warnings }
    }
    function legacyNoteOf(facts, verdict, prefix) {
      const fact = facts.find((candidate) => {
        const rule = FACT_RULES[candidate.code]
        return rule !== undefined && rule.bucket === 'note' && String(candidate.code).startsWith(prefix)
      })
      return fact === undefined ? '' : FACT_RULES[fact.code].text(fact, verdict)
    }
    function buildLegacyReport(task, dimensions, verdict, team, policy) {
      const lines = []
      const facts = verdict.facts
      const dimensionLineOf = (title, dimension) => `  ${title}${labelOf(dimension.level)}${dimension.hits.length ? `  (${dimension.hits.slice(0, 3).join('、')})` : ''}`
      lines.push('并发建议')
      lines.push('────────────────────────')
      lines.push(`任务：${task.length > 60 ? `${task.slice(0, 60)}…` : task}`)
      lines.push('')
      lines.push('四维评分：')
      lines.push(dimensionLineOf('可并行性   ', dimensions.parallel))
      lines.push(dimensionLineOf('依赖关系   ', dimensions.dependent))
      lines.push(dimensionLineOf('思考难度   ', dimensions.deep))
      lines.push(dimensionLineOf('操作型     ', dimensions.mechanical))
      lines.push(`  规模       ${dimensions.scale.count > 0 ? `${dimensions.scale.count} 项` : '未给出'}${dimensions.scale.evidence.length ? `  (${dimensions.scale.evidence.slice(0, 3).join('、')})` : ''}`)
      lines.push('')
      const modeText = verdict.mode === 'parallel'
        ? `并发 ${verdict.concurrency} 路`
        : verdict.mode === 'serial' ? '串行（按序执行）' : '不派发（主会话直接做）'
      lines.push(`建议：${modeText}`)
      for (const line of rangeLines(verdict)) lines.push(line)
      lines.push(`效率：${efficiencyLabel(verdict.efficiency)}`)
      const efficiencyNote = legacyNoteOf(facts, verdict, 'efficiency.')
      if (efficiencyNote !== '') lines.push(`      ${efficiencyNote}`)
      lines.push(`模型档：${tierLabel(verdict.modelTier)}`)
      lines.push(`置信度：${confidenceLabel(verdict.confidence)}`)
      lines.push('')
      const { reasons, warnings } = renderAllFactsLikeLegacy(facts, verdict)
      lines.push('理由：')
      for (const reason of reasons) lines.push(`  • ${reason}`)
      if (warnings.length > 0) {
        lines.push('')
        lines.push('注意：')
        for (const warning of warnings) lines.push(`  ⚠ ${warning}`)
      }
      lines.push('')
      lines.push(`拆分建议：${splitHintOf(verdict, dimensions.scale.count)}`)
      lines.push(`写冲突风险：${writeRiskLabel(verdict.writeRisk)}`)
      const writeRiskNote = legacyNoteOf(facts, verdict, 'write.')
      if (writeRiskNote !== '') lines.push(`      ${writeRiskNote}`)
      for (const line of executionTips(verdict)) lines.push(line)
      lines.push('')
      if (team === undefined) lines.push('Team 模式：(不可用，无法判断是否可用共享任务板)')
      else if (team) {
        lines.push('Team 模式：已开启 → 并发时可用共享任务板协调依赖与认领')
        if (verdict.mode === 'parallel' && verdict.concurrency > 1) {
          lines.push('            建议为每个子任务建一条任务板条目，用 writeScopes 划分写入范围')
        }
      } else {
        lines.push('Team 模式：未开启 → 并发仍可行，但各自独立、无任务板依赖管理')
        if (verdict.mode === 'parallel' && verdict.concurrency > 2) {
          lines.push(`            提示：并发 ${verdict.concurrency} 路时若无任务板，建议降到 2-3 路以便人工跟进`)
        }
      }
      if (Array.isArray(policy) && policy.length > 0) {
        lines.push('')
        lines.push(`本会话可选路由 ${policy.length} 条：`)
        for (const route of policy.slice(0, 6)) lines.push(`  ${route.provider}/${route.model}`)
        if (policy.length > 6) lines.push(`  …（还有 ${policy.length - 6} 条）`)
        if (verdict.mode === 'parallel' && policy.length === 1) {
          lines.push('  ⚠ 只有 1 条可选路由：并发只能重复用同一个模型，无法按难度分档')
        }
      }
      return lines.join('\n')
    }
    const multisetMinus = (lines, baseline) => {
      const remaining = new Map()
      for (const line of baseline) remaining.set(line, (remaining.get(line) || 0) + 1)
      const onlyInLines = []
      for (const line of lines) {
        const count = remaining.get(line) || 0
        if (count > 0) remaining.set(line, count - 1)
        else onlyInLines.push(line)
      }
      return onlyInLines
    }
    // 契约 §8 的 4 类消失文案（逐字冻结）。
    // #1 只允许出现在「并发检查这 1 个文件」；#2/#4 只允许出现在
    // 「并发深度审查这些模块的架构」；#3 只允许出现在「规模派生并行」的任务。
    const DISAPPEARANCE_CLASSES = [
      { id: 1, pattern: /^检测到可并行信号（并发）→ 可同时开工$/ },
      { id: 2, pattern: /^检测到并行意图但未给出数量 → 按保守值摊派$/ },
      { id: 3, pattern: /^任务规模 \d+ 项，且无强依赖信号 → 适合并行$/ },
      // 注意：行首的「  ⚠ 」是 bucket 前缀，classify 已剥离，这里只匹配正文。
      { id: 4, pattern: /^任务描述里没有数量词，建议在描述里写明「N 个 X」以便精确估算$/ },
    ]
    const classifyDisappearance = (line) => {
      const content = line.replace(/^ {2}[•⚠] ?/, '')
      const matched = DISAPPEARANCE_CLASSES.find((entry) => entry.pattern.test(content))
      return matched === undefined ? null : matched.id
    }
    // ── round-7 新增的「进度可见性」块（契约 §8 之外的白名单）──
    //
    // 用户实测反馈要求并发报告必须提醒模型用 todo_write 建进度面板，
    // 因此在 parallel 且 concurrency>1 时**有意新增 5 行**（1 标题 + 3 条 + 1 空行）。
    // 这里不是放宽守卫：新增行仍必须逐字等于下面这 5 行，且必须出现在
    // parallel 且 concurrency>1 的任务里。任何**其它**新增行仍然红。
    // round-9（E-03 修复）：进度块第 4 行现在按 Team 开关分叉。
    //
    // 原因：Team 关闭时 team_task_* 工具根本不存在，旧文案「这与任务板不是二选一」
    // 会让模型去调用不存在的工具。第八轮审计 E-03 实测到「两者都要用」与
    // 「Team 模式：未开启 → 无任务板」在同一份报告里并存。
    const progressBlockFor = (team) => [
      '进度可见性（必须做）：',
      '  • 派发前先用 todo_write 建任务列表，每个子任务一条，状态标 in_progress',
      '  • 每完成一个子任务就立刻再调一次 todo_write，把该条改为 completed（注：todo_write 是整体替换，每次要传完整列表，不是追加）',
      team === true
        ? '  • 与共享任务板分工：team_task_* 给子代理之间调度用，todo_write 给用户看进度用'
        : '  • 进度只通过 todo_write 维护：子代理的内部调度不会显示给用户，必须由你同步',
      '',
    ]
    const PROGRESS_HEADER = '进度可见性（必须做）：'
    /**
     * 从报告行数组里整块剔除「进度可见性」块（1 标题 + 3 条 + 1 空行）。
     *
     * 注意：必须**按块**剔除，不能按行白名单过滤——块的最后一行是空串，
     * 而空串在每份报告里都大量出现，按行过滤会把所有空行都删掉，
     * 导致 72 份报告全部"不相等"（这个坑本轮踩过一次）。
     * @param {string[]} lines
     * @returns {string[]}
     */
    const removeProgressBlock = (lines, team) => {
      const expected = progressBlockFor(team)
      const out = []
      let index = 0
      while (index < lines.length) {
        if (lines[index] === PROGRESS_HEADER) {
          // 跳过本块：标题 + 3 条 • + 1 空行
          const block = lines.slice(index, index + expected.length)
          const matchesBlock = block.length === expected.length
            && block.every((line, offset) => line === expected[offset])
          if (matchesBlock) {
            index += expected.length
            continue
          }
        }
        out.push(lines[index])
        index += 1
      }
      return out
    }
    const expectedRemovalsOf = ({ task, verdict }) => {
      const codes = new Set(verdict.facts.map((fact) => fact.code))
      const removals = []
      if (task === '并发检查这 1 个文件') {
        removals.push('  • 检测到可并行信号（并发）→ 可同时开工')
      }
      if (task === '并发深度审查这些模块的架构') {
        removals.push('  • 检测到并行意图但未给出数量 → 按保守值摊派')
        removals.push('  ⚠ 任务描述里没有数量词，建议在描述里写明「N 个 X」以便精确估算')
      }
      if (verdict.mode === 'parallel' && codes.has('mode.parallel.scale') && codes.has('concurrency.byScale')) {
        const scaleFact = verdict.facts.find((fact) => fact.code === 'mode.parallel.scale')
        removals.push(`  • 任务规模 ${scaleFact.subtasks} 项，且无强依赖信号 → 适合并行`)
      }
      return removals
    }
    const subtractLines = (lines, toRemove) => {
      const result = [...lines]
      for (const line of toRemove) {
        const index = result.indexOf(line)
        if (index === -1) return null
        result.splice(index, 1)
      }
      return result
    }

    const fidelity = []
    for (const entry of reports) {
      const legacyLines = buildLegacyReport(entry.task, entry.dimensions, entry.verdict, entry.team, undefined).split('\n')
      const actualLines = entry.report.split('\n')
      fidelity.push({
        task: entry.task,
        team: entry.team,
        verdict: entry.verdict,
        actualLines,
        legacyLines,
        added: multisetMinus(actualLines, legacyLines),
        removed: multisetMinus(legacyLines, actualLines),
        expected: expectedRemovalsOf(entry),
      })
    }
    // 变异：任何一行多删/少删（例如 visible() 漏掉 onlyFor、supersededBy
    // 失效、报告模板漏行、或多渲染一条新文案）→ 下面 6 条中的对应项红。
    // round-7：新增行只允许是「进度可见性」块，且只允许出现在
    // parallel 且 concurrency>1 的任务里。其它新增行仍必须为 0。
    // round-7：先整块剔除「进度可见性」块，再要求新增行严格为 0。
    // 块本身的合法性由下面两条正向断言单独守护，不靠"放宽为 0"蒙混。
    const addedLines = fidelity.flatMap((entry) => {
      const stripped = removeProgressBlock(entry.actualLines, entry.team)
      return multisetMinus(stripped, entry.legacyLines)
        .map((line) => ({ task: entry.task, team: entry.team, line }))
    })
    check('§8 文案保真：新增行数为 0（72 份报告，已整块剔除 round-7 进度可见性块）', addedLines, [])
    // 正向断言 1：进度块只允许出现在 parallel 且 concurrency>1 的报告里。
    const progressPlacement = fidelity
      .filter((entry) => entry.actualLines.includes(PROGRESS_HEADER))
      .filter((entry) => !(entry.verdict?.mode === 'parallel' && entry.verdict?.concurrency > 1))
      .map((entry) => ({ task: entry.task, team: entry.team, mode: entry.verdict?.mode, concurrency: entry.verdict?.concurrency }))
    check('§8 文案保真：进度可见性块只出现在 parallel 且 concurrency>1 的报告里', progressPlacement, [])
    // 正向断言 2：一旦出现就必须 5 行齐全（防「只加标题没加内容」的半截改动）。
    const malformedProgress = fidelity
      .filter((entry) => entry.actualLines.includes(PROGRESS_HEADER))
      .filter((entry) => {
        const index = entry.actualLines.indexOf(PROGRESS_HEADER)
        const expected = progressBlockFor(entry.team)
        const block = entry.actualLines.slice(index, index + expected.length)
        return !(block.length === expected.length
          && block.every((line, offset) => line === expected[offset]))
      })
      .map((entry) => ({ task: entry.task, team: entry.team }))
    check('§8 文案保真：出现进度块时必定 5 行齐全（不缺行不多行）', malformedProgress, [])
    // 正向断言 2b（R4-F1 回归）：进度块**只允许出现一次**。
    //
    // 第七轮审计 R4-F1：把进度块原样复制一份插进同一份报告，450/0 全绿，
    // 用户会看到两遍。根因是 removeProgressBlock 的 while 循环会移除**所有**匹配块，
    // 而「5 行齐全」断言用 indexOf 只看第一处出现。
    // 这里补一条计数断言：块出现次数必须恰好为 1（出现时）。
    const duplicatedProgress = fidelity
      .filter((entry) => entry.actualLines.includes(PROGRESS_HEADER))
      .map((entry) => {
        let count = 0
        let index = 0
        while ((index = entry.actualLines.indexOf(PROGRESS_HEADER, index)) !== -1) {
          count += 1
          index += 1
        }
        return { task: entry.task, team: entry.team, count }
      })
      .filter((entry) => entry.count !== 1)
    check('§8 文案保真：进度块在每份报告里恰好出现 1 次（防整块重复）', duplicatedProgress, [])

    // 正向断言 3：parallel 且 concurrency>1 的报告**必须**带进度块（防"忘了加"）。
    const missingProgress = fidelity
      .filter((entry) => entry.verdict?.mode === 'parallel' && entry.verdict?.concurrency > 1)
      .filter((entry) => !entry.actualLines.includes(PROGRESS_HEADER))
      .map((entry) => ({ task: entry.task, team: entry.team }))
    check('§8 文案保真：parallel 且 concurrency>1 的报告必须带进度可见性块', missingProgress, [])
    const unknownRemovals = fidelity.flatMap((entry) => entry.removed
      .filter((line) => classifyDisappearance(line) === null)
      .map((line) => ({ task: entry.task, team: entry.team, line })))
    check('§8 文案保真：消失行全部属于 §8 四类显式清单', unknownRemovals, [])
    const misplacedRemovals = []
    for (const entry of fidelity) {
      const actualRemoved = [...entry.removed].sort()
      const expectedRemoved = [...entry.expected].sort()
      if (JSON.stringify(actualRemoved) !== JSON.stringify(expectedRemoved)) {
        misplacedRemovals.push({ task: entry.task, team: entry.team, actual: actualRemoved, expected: expectedRemoved })
      }
    }
    check('§8 文案保真：四类消失只发生在契约指定任务/条件', misplacedRemovals, [])
    const classCounts = { 1: 0, 2: 0, 3: 0, 4: 0 }
    for (const entry of fidelity) {
      for (const line of entry.removed) {
        const id = classifyDisappearance(line)
        if (id !== null) classCounts[id] += 1
      }
    }
    // X1（2026-11-23）：'逐个审查这 6 个模块的安全性' 从 parallel 改判 serial
    // （「逐个」是串行指令，旧词表误挂 parallel.medium），此类从 9 个任务降为 8 个
    // → 第 3 类消失 27 行降为 24 行。逐字比对逻辑本身未变。
    check('§8 四类消失次数 = 1:3 / 2:3 / 3:24 / 4:3（合计 33 行）', classCounts, { 1: 3, 2: 3, 3: 24, 4: 3 })
    const lineMismatches = []
    for (const entry of fidelity) {
      const expectedLines = subtractLines(entry.legacyLines, entry.expected)
      // round-7：actualLines 里可能夹着「进度可见性」块（见上方 PROGRESS_VISIBILITY_BLOCK）。
      // 逐行相等对比前**整块**剔除；块的合法性已由上面三条正向断言单独守护。
      const actualWithoutProgress = removeProgressBlock(entry.actualLines, entry.team)
      if (expectedLines === null || JSON.stringify(expectedLines) !== JSON.stringify(actualWithoutProgress)) {
        lineMismatches.push({ task: entry.task, team: entry.team })
      }
    }
    check('§8 文案保真：72 份报告逐行等于「旧实现 − 四类清单」', lineMismatches, [])
    // X1：同上，11 个有差异任务降为 10 个（×3 种 Team 状态 = 30 / 72）。
    check('§8 文案保真：差异报告数 === 30 / 72（X1 后实测）',
      fidelity.filter((entry) => entry.removed.length > 0).length, 30)

    // ── 4. 未知 code 兜底（契约 §5）──
    // 变异：renderFacts 静默丢弃未知 code → 红。
    const unknownFactRender = renderFacts([{ code: 'zzz.notARegisteredCode' }], { mode: 'serial' })
    check('未知 code 兜底：产出「⚠ 内部：未注册的事实码 zzz.notARegisteredCode」',
      unknownFactRender.reasons.includes('⚠ 内部：未注册的事实码 zzz.notARegisteredCode'), true)
    // ── 5. 事实码全有规则 + 语料永不触发兜底 ──
    // 变异：messages.mjs 漏写一条规则 → 第一条红；语料里出现未知 code → 第二条红。
    const allProducedCodes = [...new Set(scored.flatMap(({ verdict }) => verdict.facts.map((fact) => fact.code)))]
    check('事实码全有规则：24 条语料产生的所有 code 都在 FACT_RULES 里',
      allProducedCodes.filter((code) => FACT_RULES[code] === undefined), [])
    check('冻结语料报告从不触发「未注册的事实码」兜底',
      reports.filter((entry) => entry.report.includes('未注册的事实码')).map((entry) => entry.task), [])
}
/** 原 test.mjs 行 1968-2268（301 行）。 */
export async function part09() {
  sectionMark('[27] P1-2：读路径不注册（工具执行期零状态变更）')
  {
    // 2026-11-19 阶段 3（契约 §5.1）：readAllowedModels 曾在工具执行期懒注册
    // 投影单元，与 check_subagent_selection / suggest_concurrency 的
    // `isConcurrencySafe: () => true` 声明矛盾（P1-2）。
    // 本节用可计数的 fake ctx 钉死「apply 之外零注册」。
    //
    // 变异：把 `const created = registerPolicyProjection(...)` 的懒注册分支
    // 塞回 readAllowedModels → 「服务晚到」场景的 registerCount 变 1 → 红。
    const agent = fakeAgent({ header: { provider: 'magpie', model: 'auto/deepseek-flash' } })
    const toolOf = (ctx2, name) => {
      const tool = ctx2.registeredTools.find((def) => def.name === name)
      if (tool === undefined) throw new Error(`[27] 工具未注册：${name}`)
      return tool
    }
    /** 连续执行 n 次 check_subagent_selection。 */
    const runCheck = async (ctx2, n) => {
      const tool = toolOf(ctx2, 'check_subagent_selection')
      const outputs = []
      for (let i = 0; i < n; i++) outputs.push(await tool.execute({}, { agent }))
      return outputs
    }
    /** 连续执行 n 次 suggest_concurrency。 */
    const runSuggest = async (ctx2, n) => {
      const tool = toolOf(ctx2, 'suggest_concurrency')
      const outputs = []
      for (let i = 0; i < n; i++) outputs.push(await tool.execute({ task: '检查这 10 个文件' }, { agent }))
      return outputs
    }

    // ── 场景 A：投影服务就绪（正常路径）──
    // apply 恰好注册 1 次；之后 10 次自检 + 10 次并发建议都不得再注册。
    const readyCtx = fakeCtx({ policy: [{ provider: 'magpie', model: 'auto/deepseek-flash' }], projections: 'present' })
    apply(readyCtx)
    check('[27] 服务就绪：apply 后 registerCount === 1', readyCtx.projectionRegisters.length, 1)
    const readyChecks = await runCheck(readyCtx, 10)
    await runSuggest(readyCtx, 10)
    check('[27] 服务就绪：10 次 check + 10 次 suggest 后 registerCount 仍 === 1',
      readyCtx.projectionRegisters.length, 1)
    check('[27] 服务就绪：读路径确实读到策略（白名单 1 条，非降级）',
      readyChecks.every((text) => /白名单路由：\s*1 条/.test(text) && !text.includes('本会话未记录策略')), true)

    // ── 场景 B：投影服务始终缺失 ──
    // 不得补偿性注册：apply 0 次，5 次工具调用后仍 0 次；报告诚实降级且不抛错。
    const missingCtx = fakeCtx({ policy: [{ provider: 'magpie', model: 'auto/deepseek-flash' }], projections: 'missing' })
    apply(missingCtx)
    check('[27] 服务缺失：apply 后 registerCount === 0', missingCtx.projectionRegisters.length, 0)
    const missingChecks = await runCheck(missingCtx, 3)
    const missingSuggestions = await runSuggest(missingCtx, 2)
    check('[27] 服务缺失：5 次工具调用后 registerCount 仍 === 0（不得补偿性注册）',
      missingCtx.projectionRegisters.length, 0)
    check('[27] 服务缺失：读路径不尝试读取投影服务（读取次数停留在 apply 的 1 次）',
      missingCtx.projectionServiceReads, 1)
    check('[27] 服务缺失：5 次工具调用均正常返回，自检报告显示「本会话未记录策略」且不抛错',
      missingChecks.length === 3 && missingChecks.every((text) => text.includes('本会话未记录策略'))
        && missingSuggestions.length === 2 && missingSuggestions.every((text) => typeof text === 'string' && text.includes('并发建议')), true)

    // ── 场景 C：投影服务晚到（apply 时 undefined，之后就绪）——P1-2 关键路径 ──
    // 旧实现会在第一次工具调用时懒注册（registerCount 0 → 1）；
    // 新实现必须保持 0，并诚实降级为「本会话未记录策略」。
    const lateCtx = fakeCtx({ policy: [{ provider: 'magpie', model: 'auto/deepseek-flash' }], projections: 'late' })
    apply(lateCtx)
    check('[27] 服务晚到：apply 后 registerCount === 0', lateCtx.projectionRegisters.length, 0)
    check('[27] 服务晚到：apply 只读了 1 次投影服务（读到 undefined）', lateCtx.projectionServiceReads, 1)
    const lateChecks = await runCheck(lateCtx, 10)
    await runSuggest(lateCtx, 10)
    check('[27] 服务晚到：10 次 check + 10 次 suggest 后 registerCount 仍 === 0（P1-2 关键路径）',
      lateCtx.projectionRegisters.length, 0)
    check('[27] 服务晚到：10 次工具调用后仍未再读投影服务（读路径绝不新建注册）',
      lateCtx.projectionServiceReads, 1)
    check('[27] 服务晚到：自检报告显示「本会话未记录策略」（诚实降级）',
      lateChecks.every((text) => text.includes('本会话未记录策略')), true)
  }

  sectionMark('[28] P1-6：深度上限单点（gap 块与区间块共用 deepCap）')
  {
    // 契约 §2：深度对单批并行度的约束只能有一个定义点。
    // 变异：把 deepCap 的 high 分支改成 5（与 gap 块漂移）、或把 gap 块改回硬编码 4
    // → 下面的上限 4 / 6 / 8 或互斥断言变红。
    const codesOf = (task) => scoreTask(task).verdict.facts.map((fact) => fact.code)
    const highTask = '深度审查这 20 个模块的架构'
    const highTask2 = '审查这 8 个模块的架构设计，每个都要深度分析'
    const mediumTask = '分析并评估这 20 个文件'
    const noneTask = '批量重命名这 50 个函数'

    // ── 真实语料的难度档核验（防止语料漂移让下面的上限断言失去意义）──
    check('[28] 语料核验：deep=high 样本带 tier.deep',
      [codesOf(highTask).includes('tier.deep'), codesOf(highTask2).includes('tier.deep')], [true, true])
    check('[28] 语料核验：deep=medium 样本带 tier.standard.medium',
      codesOf(mediumTask).includes('tier.standard.medium'), true)
    check('[28] 语料核验：deep=none 样本带 tier.cheap（cheap 仅在 deep=none 时成立）',
      codesOf(noneTask).includes('tier.cheap'), true)

    // ── 深度越高，单批上限越低：high 4 / medium 6 / none 8 ──
    const high = scoreTask(highTask).verdict
    check('[28] deep=high → concurrency === 4', high.concurrency, 4)
    check('[28] deep=high → concurrencyRange.max === 4', high.concurrencyRange.max, 4)
    check('[28] deep=high（第二个样本）→ concurrency === 4', scoreTask(highTask2).verdict.concurrency, 4)
    check('[28] deep=medium → concurrency === 6', scoreTask(mediumTask).verdict.concurrency, 6)
    check('[28] deep=medium → concurrencyRange.max === 6', scoreTask(mediumTask).verdict.concurrencyRange.max, 6)
    check('[28] deep=none → concurrency === 8', scoreTask(noneTask).verdict.concurrency, 8)
    check('[28] deep=none → concurrencyRange.max === 8', scoreTask(noneTask).verdict.concurrencyRange.max, 8)

    // ── 两种 cap 事实互斥：同一任务绝不既 gap.deepScatterCap 又 concurrency.deepCap ──
    // 若两个消费点各自漂移（gap 块 5、区间块 4），deep=high 的 8 路任务会先记 gap cap
    // 再记 concurrency.deepCap → 这条红。
    const scored = FROZEN_CORPUS.map((task) => ({ task, verdict: scoreTask(task).verdict }))
    const capEntries = scored.filter(({ verdict }) => {
      const codes = new Set(verdict.facts.map((fact) => fact.code))
      return codes.has('gap.deepScatterCap') || codes.has('concurrency.deepCap')
    })
    check('[28] 样本非空：24 条语料中存在 cap 事实（防止下一条恒真）', capEntries.length > 0, true)
    check('[28] 同一任务绝不既出现 gap.deepScatterCap 又出现 concurrency.deepCap',
      capEntries.filter(({ verdict }) => {
        const codes = new Set(verdict.facts.map((fact) => fact.code))
        return codes.has('gap.deepScatterCap') && codes.has('concurrency.deepCap')
      }).map(({ task }) => task), [])

    // ── gap.deepScatterCap 的 payload：scatter 只能是 high / none ──
    const gapCapFacts = scored.flatMap(({ task, verdict }) => verdict.facts
      .filter((fact) => fact.code === 'gap.deepScatterCap')
      .map((fact) => ({ task, scatter: fact.scatter })))
    const noneScatterTask = scoreTask(highTask).verdict
    const noneScatterFacts = noneScatterTask.facts.filter((fact) => fact.code === 'gap.deepScatterCap')
    const highScatterTask = scoreTask(highTask2).verdict
    const highScatterFacts = highScatterTask.facts.filter((fact) => fact.code === 'gap.deepScatterCap')
    gapCapFacts.push(...noneScatterFacts.map((fact) => ({ task: highTask, scatter: fact.scatter })))
    check('[28] 样本非空：存在 gap.deepScatterCap 事实，且 scatter 只取 high / none',
      gapCapFacts.length > 0 && gapCapFacts.every(({ scatter }) => scatter === 'high' || scatter === 'none'), true)
    check('[28] deep=high 且散乱度=none 时 gap.deepScatterCap 的 payload scatter === none',
      noneScatterFacts.length === 1 && noneScatterFacts[0].scatter, 'none')
    check('[28] deep=high 且散乱度=high 时 gap.deepScatterCap 的 payload scatter === high',
      highScatterFacts.length === 1 && highScatterFacts[0].scatter, 'high')

    // ── deep=high 且 concurrency 被压时：gap cap 事实与 tier.deep 同现，且结论 <= 4 ──
    const highGap = scored.filter(({ verdict }) => verdict.mode === 'parallel'
      && verdict.facts.some((fact) => fact.code === 'tier.deep')
      && verdict.facts.some((fact) => fact.code === 'gap.deepScatterCap'))
    check('[28] deep=high 且 concurrency 被压：gap.deepScatterCap 的 scatter 合法、结论 <= 4（样本非空）',
      highGap.length > 0 && highGap.every(({ verdict }) => {
        const fact = verdict.facts.find((item) => item.code === 'gap.deepScatterCap')
        return (fact.scatter === 'high' || fact.scatter === 'none') && verdict.concurrency <= 4
      }), true)
  }

  sectionMark('[29] 显式串行措辞：用户要求 ≠ 依赖导致（WORD）')
  {
    // 「不要并发，按顺序处理…」是**用户要求**串行，不是**依赖导致**串行。
    // 两者 mode 都是 serial，但话术必须不同 —— 否则用户明确要求不并发，
    // 理由段却告诉他「并发会因等待前序输出而空转」，属于措辞失实。
    const EXPLICIT_TASK = '不要并发，按顺序处理这 10 个文件'
    const DEPENDENT_TASK = '先分析架构问题，然后重构核心模块'

    const reportOf = (task) => {
      const { dimensions, verdict } = scoreTask(task)
      return { verdict, report: buildConcurrencyReport(task, dimensions, verdict, false, undefined) }
    }
    /** 取「理由：」到下一个空行之间的整段。 */
    const reasonBlockOf = (report) => {
      const reportLines = report.split('\n')
      const start = reportLines.indexOf('理由：')
      if (start === -1) return ''
      let end = start + 1
      while (end < reportLines.length && reportLines[end] !== '') end++
      return reportLines.slice(start + 1, end).join('\n')
    }
    /** 取「效率：」下一行（六空格缩进的说明行）。 */
    const efficiencyNoteOf = (report) => {
      const reportLines = report.split('\n')
      const start = reportLines.findIndex((line) => line.startsWith('效率：'))
      if (start === -1) return ''
      const next = reportLines[start + 1] ?? ''
      return next.startsWith('      ') ? next.trim() : ''
    }
    /** 取「拆分建议：」整行内容。 */
    const splitHintLineOf = (report) => {
      const line = report.split('\n').find((item) => item.startsWith('拆分建议：'))
      return line === undefined ? '' : line.slice('拆分建议：'.length)
    }
    const codesOf = (verdict) => verdict.facts.map((fact) => fact.code)

    const explicit = reportOf(EXPLICIT_TASK)
    const explicitReasons = reasonBlockOf(explicit.report)
    const explicitEfficiency = efficiencyNoteOf(explicit.report)
    const explicitSplit = splitHintLineOf(explicit.report)

    check('[29] 样本前提：显式串行任务 mode === serial', explicit.verdict.mode, 'serial')
    check('[29] 显式串行：理由段含「按你的要求串行执行：不并发，按顺序逐个处理」',
      explicitReasons.includes('按你的要求串行执行：不并发，按顺序逐个处理'), true)
    check('[29] 显式串行：理由段不含「并发会因等待前序输出而空转」',
      explicitReasons.includes('并发会因等待前序输出而空转'), false)
    check('[29] 显式串行：效率说明行含「串行：按你的要求不并发」',
      explicitEfficiency.includes('串行：按你的要求不并发'), true)
    check('[29] 显式串行：效率说明行不含「子任务有先后依赖」',
      explicitEfficiency.includes('子任务有先后依赖'), false)
    check('[29] 显式串行：拆分建议含「建议按顺序逐个处理，不必拆成并发」',
      explicitSplit.includes('建议按顺序逐个处理，不必拆成并发'), true)
    check('[29] 显式串行：拆分建议不含「每步等前一步结果再继续」',
      explicitSplit.includes('每步等前一步结果再继续'), false)

    const dependent = reportOf(DEPENDENT_TASK)
    const dependentReasons = reasonBlockOf(dependent.report)
    const dependentEfficiency = efficiencyNoteOf(dependent.report)
    const dependentSplit = splitHintLineOf(dependent.report)

    check('[29] 样本前提：依赖串行任务 mode === serial', dependent.verdict.mode, 'serial')
    check('[29] 依赖串行：理由段含「并发会因等待前序输出而空转」',
      dependentReasons.includes('并发会因等待前序输出而空转'), true)
    check('[29] 依赖串行：效率说明行含「子任务有先后依赖」',
      dependentEfficiency.includes('子任务有先后依赖'), true)
    check('[29] 依赖串行：拆分建议含「每步等前一步结果再继续」',
      dependentSplit.includes('每步等前一步结果再继续'), true)

    // facts 互斥：显式请求与依赖理由不得同时出现 —— 这是「文案岔路」的结构源头。
    check('[29] 显式串行 facts 含 serial.explicitRequest 且不含 serial.rationale',
      codesOf(explicit.verdict).includes('serial.explicitRequest')
        && !codesOf(explicit.verdict).includes('serial.rationale'), true)
    check('[29] 依赖串行 facts 含 serial.rationale 且不含 serial.explicitRequest',
      codesOf(dependent.verdict).includes('serial.rationale')
        && !codesOf(dependent.verdict).includes('serial.explicitRequest'), true)
  }

  sectionMark('[30] P2-7b：区间下限效率警告（concurrency.rangeFloorLow）')
  {
    // P2-7b（2026-11-19）：契约允许「上下文吃紧取下限」，但按 min 路执行
    // 不一定效率可行 —— 同一套 efficiencyOf 在 min 上判 low 时必须给 warning。
    // 5 条已知语料按 min 执行的加速比见下方 payload 断言。
    const FLOOR_LOW_TASKS = [
      '审查这 8 个模块的架构设计，每个都要深度分析',
      '分析并评估这 10 个文件',
      '同时评估这 5 个接口的性能，并给出优化方案',
      '深度审查这 20 个模块的架构，每个都要彻底分析',
      '并发评估这 3 个接口的性能',
    ]
    // 对照：min=2 时效率可行（不应产生 rangeFloorLow）。
    const CONTROL_TASK = '检查这 10 个文件'

    const scoreAndReport = (task) => {
      const { dimensions, verdict } = scoreTask(task)
      return {
        task,
        verdict,
        codes: verdict.facts.map((fact) => fact.code),
        report: buildConcurrencyReport(task, dimensions, verdict, undefined, undefined),
      }
    }
    const samples = FLOOR_LOW_TASKS.map(scoreAndReport)

    // 样本非空守卫：语料一旦解析漂移（mode 不再 parallel），下面循环会退化成空集恒真。
    check('[30] 样本非空：5 条已知语料全部可评分且 mode === parallel',
      samples.length === 5 && samples.every(({ verdict }) => verdict.mode === 'parallel'), true)

    // 事实层：5 条语料都必须含 concurrency.rangeFloorLow。
    // 变异：删掉 P2-7b 的 facts.push、或把触发条件写反 → 红。
    const missingFloorFacts = samples
      .filter(({ codes }) => !codes.includes('concurrency.rangeFloorLow'))
      .map(({ task }) => task)
    check('[30] 5 条已知语料的 facts 均含 concurrency.rangeFloorLow', missingFloorFacts, [])

    // payload.gain 是「按 min 执行」的加速比（不是 verdict.efficiencyGain 的按 c 值）：
    // min < c ⇒ 批次数更多 ⇒ gain 必须更小。
    const badFloorGains = samples
      .map(({ task, verdict }) => ({ task, fact: verdict.facts.find((item) => item.code === 'concurrency.rangeFloorLow'), verdict }))
      .filter(({ fact, verdict }) => !(typeof fact?.gain === 'number' && Number.isFinite(fact.gain)
        && fact.gain > 0 && typeof verdict.efficiencyGain === 'number' && fact.gain < verdict.efficiencyGain))
      .map(({ task, fact, verdict }) => ({ task, gain: fact?.gain, efficiencyGain: verdict.efficiencyGain }))
    check('[30] rangeFloorLow 的 payload gain 是按 min 计算的加速比（> 0 且 < 按推荐值的 efficiencyGain）',
      badFloorGains, [])

    // 渲染层：每条语料的报告都必须出现「若按区间下限」与「建议至少 N 路」。
    // 变异：FACT_RULES 漏写该 warning、或 onlyFor 过滤把它吞掉 → 对应条红。
    for (const { task, verdict, report } of samples) {
      check(`[30] 报告含「若按区间下限」（${task.slice(0, 15)}）`,
        report.includes('若按区间下限'), true)
      check(`[30] 报告含「建议至少 ${verdict.concurrency} 路」（${task.slice(0, 15)}）`,
        report.includes(`建议至少 ${verdict.concurrency} 路`), true)
    }

    // 对照：min=2 的效率可行任务不得出现该 fact / 文案（否则等于「凡是区间就告警」）。
    const control = scoreAndReport(CONTROL_TASK)
    check('[30] 对照：检查这 10 个文件（min=2 效率可行）不含 rangeFloorLow fact 与告警文案',
      { hasFact: control.codes.includes('concurrency.rangeFloorLow'), hasWarning: control.report.includes('若按区间下限') },
      { hasFact: false, hasWarning: false })

    // 契约层：bucket=warning、onlyFor=parallel；push 顺序在 efficiency.* 之后、write.* 之前。
    const floorRule = FACT_RULES['concurrency.rangeFloorLow']
    check('[30] 契约：rangeFloorLow 是 warning 且 onlyFor === [\'parallel\']',
      { bucket: floorRule?.bucket, onlyFor: floorRule?.onlyFor }, { bucket: 'warning', onlyFor: ['parallel'] })

    const badFloorOrder = []
    for (const { task, verdict } of samples) {
      const codes = verdict.facts.map((fact) => fact.code)
      const floorIndex = codes.indexOf('concurrency.rangeFloorLow')
      const lastEfficiencyIndex = codes.reduce((last, code, index) => (code.startsWith('efficiency.') ? index : last), -1)
      const firstWriteIndex = codes.findIndex((code) => code.startsWith('write.'))
      if (!(floorIndex > lastEfficiencyIndex && firstWriteIndex > floorIndex)) {
        badFloorOrder.push({ task, floorIndex, lastEfficiencyIndex, firstWriteIndex })
      }
    }
    check('[30] 契约：rangeFloorLow 位于 efficiency.* 之后、write.* 之前', badFloorOrder, [])
  }
}
/** 原 test.mjs 行 2270-2428（159 行）。 */
export async function part10() {
  sectionMark('[25b] 用户确认流程：建议必须给用户看、并由用户拍板（W7-016：与 [25] facts 契约区分）')
  {
    // 2026-11-19：早先 suggest_concurrency 只返回文本给模型看，
    // 用户可能只看到折叠的工具块，且没有确认环节 —— 等于「建议只存在于模型脑子里」。
    //
    // 现在默认走官方 ctx.userQuestions seam（与 ask_user_question 同一套）
    // 向用户展示选项卡。本节锁住这个行为。

    const mk = (userQuestions) => {
      const defs = []
      const target = {
        get(s) {
          if (s === 'sessionProjections') return { async register() { return { stateOf: () => [{ provider: 'magpie', model: 'zhipu/glm-5.3-flash' }], async dispose() {} } } }
          if (s === 'settings') return { describe: () => [{ ns: 'subagent-route-badge', value: null }] }
          if (s === 'agentTeams') return { isEnabled: () => true }
          if (s === 'tools') return { view: () => ({ visible: new Map(), knownNames: new Set() }), definitions: () => [] }
          if (s === 'llm') return { listProviders: () => [{ id: 'magpie', models: [{}] }] }
          if (s === 'userQuestions') return userQuestions
          return undefined
        },
        on() {},
        effect(fn) { const c = fn(); return () => c?.() },
        logger: { warn() {}, debug() {} },
        tools: { register(d) { defs.push(d); return () => {} } },
      }
      const C = new Set(['get', 'inject', 'effect', 'on', 'emit', 'set', 'start', 'stop',
        'logger', 'reflect', 'events', 'fiber', 'scope', 'root', 'dispose', 'plugin', 'registry', 'runtime', 'tools'])
      const ctx = new Proxy(target, {
        get(o, p, r) {
          if (typeof p === 'symbol') return Reflect.get(o, p, r)
          if (p in o) return Reflect.get(o, p, r)
          if (C.has(p)) return Reflect.get(o, p, r)
          throw new Error(`cannot get property "${p}" without inject`)
        },
      })
      return { ctx, defs }
    }
    const ag = fakeAgent({ header: { provider: 'magpie', model: 'auto/deepseek-flash' } })
    const TASK = '审查这 8 个模块的架构设计，每个都要深度分析'

    // ① 无 userQuestions → 降级为「请转述」
    const noService = mk(undefined)
    apply(noService.ctx)
    const t1 = noService.defs.find((d) => d.name === 'suggest_concurrency')
    const r1 = await t1.execute({ task: TASK }, { agent: ag })
    check('无 userQuestions → 明确提示未获取确认', r1.includes('未能获取用户确认'), true)
    check('无 userQuestions → 要求转述给用户', r1.includes('请先把上面的建议转述给用户'), true)

    // ② 有 userQuestions → 真的发问了
    const asked = []
    const withQ = mk({
      async ask(req) {
        asked.push(req)
        const q = req.questions[0]
        return { answers: [{ id: q.id, selected: [q.options[0].label] }] }
      },
    })
    apply(withQ.ctx)
    const t2 = withQ.defs.find((d) => d.name === 'suggest_concurrency')
    const r2 = await t2.execute({ task: TASK }, { agent: ag })
    check('有 userQuestions → 发起了提问', asked.length, 1)
    const q = asked[0]?.questions?.[0]
    check('提问 id 稳定', q?.id, 'concurrency-plan')
    check('提问标题正确', q?.header, '并发方案确认')
    // 【人话化变更 2026-11-26】提问首句由「建议并发 N 路」→「建议 N 路同时做」
    check('提问正文含建议模式', q?.question.includes('建议'), true)
    check('提供 3 个选项', q?.options.length, 3)
    check('首个选项是推荐项', q?.options[0].label.includes('（推荐）'), true)
    // 【人话化变更】「模型档：深度档」→「模型：强模型（更仔细、更慢、更贵）」
    check('detail 含模型段（人话）', q?.detail.includes('模型：'), true)
    // 【人话化变更】「效率：中，加速比约 4.0×」→「效率：4 路同跑，约快 4 倍」
    check('detail 效率写成人话（几路同跑、快几倍）', /效率：\d+ 路同跑，约快 \d+(\.\d)? 倍/.test(q?.detail ?? ''), true)
    check('用户选推荐 → 回执按建议执行', r2.includes('用户确认：按建议执行'), true)

    // ③ 用户改选其它项 → 必须尊重用户
    const withAlt = mk({
      async ask(req) {
        const qq = req.questions[0]
        // 【人话化变更 2026-11-26】选项 label「改为串行（按序执行）」→「一件件做，不并发」
        const alt = qq.options.find((o) => o.label.includes('一件件做，不并发'))
        return { answers: [{ id: qq.id, selected: [alt.label] }] }
      },
    })
    apply(withAlt.ctx)
    const t3 = withAlt.defs.find((d) => d.name === 'suggest_concurrency')
    const r3 = await t3.execute({ task: TASK }, { agent: ag })
    check('用户改选 → 回执记录改选', r3.includes('一件件做，不并发'), true)
    check('用户改选 → 提示按用户选择执行', r3.includes('请按用户选择执行'), true)

    // ④ 子代理调用 → DELEGATED_CALLER 降级
    const delegated = mk({
      async ask() {
        const e = new Error('delegated'); e.code = 'DELEGATED_CALLER'; throw e
      },
    })
    apply(delegated.ctx)
    const t4 = delegated.defs.find((d) => d.name === 'suggest_concurrency')
    const r4 = await t4.execute({ task: '批量重命名这 50 个函数' }, { agent: ag })
    check('子代理调用 → 说明不允许提问', r4.includes('官方不允许子代理向用户提问'), true)

    // ⑤ ask:false → 完全不打扰用户
    let called = false
    const quiet = mk({ async ask() { called = true; return { answers: [] } } })
    apply(quiet.ctx)
    const t5 = quiet.defs.find((d) => d.name === 'suggest_concurrency')
    const r5 = await t5.execute({ task: TASK, ask: false }, { agent: ag })
    check('ask:false → 不调用 userQuestions', called, false)
    check('ask:false → 无确认段', r5.includes('用户确认') || r5.includes('未能获取'), false)
    check('ask:false → 仍给完整报告', r5.includes('四维评分'), true)
  }

  sectionMark('[26b] 系统提示引导：并发前先问用户（否则工具永远不会被调用）（W7-016：与 [26] 渲染不变式区分）')
  {
    // 2026-11-19：只注册工具不够 —— 模型可能根本不调用它，
    // 「给用户建议」就永远不会发生。必须用系统提示把流程钉死。

    const sections = []
    const target = {
      get(s) {
        if (s === 'sessionProjections') return { async register() { return { stateOf: () => null, async dispose() {} } } }
        if (s === 'settings') return { describe: () => [] }
        if (s === 'agentTeams') return { isEnabled: () => true }
        if (s === 'tools') return { view: () => ({ visible: new Map(), knownNames: new Set() }), definitions: () => [] }
        if (s === 'llm') return { listProviders: () => [{ id: 'magpie', models: [{}] }] }
        if (s === 'systemPrompt') {
          return {
            section(def) { sections.push(def); return () => {} },
            getSectionOrder: () => 100,
          }
        }
        return undefined
      },
      on() {},
      effect(fn) { const c = fn(); return () => { if (typeof c === 'function') c() } },
      logger: { warn() {}, debug() {} },
      tools: { register() { return () => {} } },
    }
    const C = new Set(['get', 'inject', 'effect', 'on', 'emit', 'set', 'start', 'stop',
      'logger', 'reflect', 'events', 'fiber', 'scope', 'root', 'dispose', 'plugin', 'registry', 'runtime', 'tools'])
    const ctx = new Proxy(target, {
      get(o, p, r) {
        if (typeof p === 'symbol') return Reflect.get(o, p, r)
        if (p in o) return Reflect.get(o, p, r)
        if (C.has(p)) return Reflect.get(o, p, r)
        throw new Error(`cannot get property "${p}" without inject`)
      },
    })

    apply(ctx)
    await new Promise((r) => setTimeout(r, 20))

    check('注册了系统提示段', sections.length >= 1, true)
    const sec = sections.find((x) => x.name === 'tool:suggest_concurrency')
    check('提示段名正确', sec !== undefined, true)
    check('提示要求先调用 suggest_concurrency', (sec?.text ?? '').includes('suggest_concurrency'), true)
    check('提示要求用户确认', (sec?.text ?? '').includes('用户确认'), true)
    check('提示禁止未经确认自行决定', (sec?.text ?? '').includes('不要未经确认'), true)
    check('提示 order 是有限数', Number.isFinite(sec?.order), true)
  }
}
/** 原 test.mjs 行 2430-2740（311 行）。 */
export async function part11() {
  sectionMark('[31] P1-1：无策略时显式非父路由必须报警（官方只允许父代理当前路由）')
  {
    // 审计 P1-1：policy === undefined 时，官方 assertAllowedModelSelection 只允许
    // 父代理当前路由（model-selection.ts:141-150）。早先显式路由校验用的是原始
    // allowed（undefined）→ 整段被跳过，把必被官方拒绝的显式非父路由误报成
    // 「✅ 可以委派」。现在校验必须走 allowedRoutes（无策略时已回退为 [父路由]）。
    // discovery: true —— 否则「list_subagent_models 未注册」会独立触发 ⚠，
    // 掩盖本节真正要验证的白名单校验分支。
    const ctx = fakeCtx({ policy: null, discovery: true })
    apply(ctx)
    const tool = ctx.registeredTools.find((def) => def.name === 'check_subagent_selection')
    check('[31] 前置：自检工具已注册', tool !== undefined, true)
    const agent = fakeAgent({ header: { provider: 'magpie', model: 'parent' } })

    const rejected = await tool.execute({ provider: 'magpie', model: 'not-allowed' }, { agent })
    check('[31] 无策略 + 显式非父路由 → 报告「不在白名单内，委派会被拒绝」',
      rejected.includes('不在白名单内，委派会被拒绝'), true)
    check('[31] 无策略 + 显式非父路由 → 结论为「⚠ 有需要留意的项」',
      rejected.includes('⚠ 有需要留意的项'), true)
    check('[31] 无策略 + 显式非父路由 → 结论不得是「✅ 可以委派」',
      rejected.includes('✅ 可以委派'), false)
    check('[31] 无策略 + 显式非父路由 → 报告仍显示「本会话未记录策略」（诚实降级）',
      rejected.includes('本会话未记录策略'), true)

    const allowed = await tool.execute({ provider: 'magpie', model: 'parent' }, { agent })
    check('[31] 无策略 + 显式父路由 → 结论「✅ 可以委派」',
      allowed.includes('✅ 可以委派'), true)
    check('[31] 无策略 + 显式父路由 → 不得出现「不在白名单内，委派会被拒绝」',
      allowed.includes('不在白名单内，委派会被拒绝'), false)
    check('[31] 无策略 + 显式父路由 → 不得出现「⚠ 有需要留意的项」',
      allowed.includes('⚠ 有需要留意的项'), false)
  }

  sectionMark('[32] P1-2：reasoning_effort 必须与 provider+model 同时给出')
  {
    // 官方硬性约束（dsh-tool-subagent/src/model-selection.ts:124-132）：
    // 只给 reasoning_effort 会抛 "requires both provider and model"。
    // 自检必须把这条必失败组合提前点出来，而不是显示「✅ 可以委派」。
    const WARN = 'reasoning_effort 必须与 provider+model 同时给出'
    const agent = fakeAgent({ header: { provider: 'magpie', model: 'parent' } })

    // discovery: true —— 让 ⚠ 只可能来自本节要验证的 effort 完整性检查。
    const noPolicy = fakeCtx({ policy: null, discovery: true })
    apply(noPolicy)
    const t1 = noPolicy.registeredTools.find((def) => def.name === 'check_subagent_selection')
    const onlyEffort = await t1.execute({ reasoning_effort: 'max' }, { agent })
    check('[32] 无策略 + 只给 reasoning_effort → 含官方拒绝警告', onlyEffort.includes(WARN), true)
    check('[32] 无策略 + 只给 reasoning_effort → 结论为「⚠ 有需要留意的项」',
      onlyEffort.includes('⚠ 有需要留意的项'), true)
    check('[32] 无策略 + 只给 reasoning_effort → 结论不得是「✅ 可以委派」',
      onlyEffort.includes('✅ 可以委派'), false)

    const withPolicy = fakeCtx({ policy: [{ provider: 'magpie', model: 'parent' }], discovery: true })
    apply(withPolicy)
    const t2 = withPolicy.registeredTools.find((def) => def.name === 'check_subagent_selection')
    const inWhitelist = await t2.execute({ reasoning_effort: 'max' }, { agent })
    check('[32] 父路由在白名单内 + 只给 reasoning_effort → 仍含该警告', inWhitelist.includes(WARN), true)
    check('[32] 该场景白名单校验本身通过（不额外报「不在白名单内」）',
      inWhitelist.includes('不在白名单内'), false)

    const complete = await t2.execute({ provider: 'p', model: 'm', reasoning_effort: 'max' }, { agent })
    check('[32] provider+model+reasoning_effort 齐备 → 不含该警告', complete.includes(WARN), false)
    check('[32] provider+model+reasoning_effort 齐备 → 只报白名单问题（结论 ⚠ 另有原因）',
      complete.includes('不在白名单内，委派会被拒绝'), true)
  }

  sectionMark('[33] P2-5 / P2-6 / P3-1：数字解析、section order 回退、报告入参归一化')
  {
    // P2-5：早先 /(\d+)/ 会把小数部分与千分位后三位当成独立数量。
    const half = scoreTask('1.5 个文件').dimensions.scale
    check('[33] 「1.5 个文件」→ count === 2（向上取整，小数部分不得独立成数）', half.count, 2)
    check('[33] 「1.5 个文件」→ count 不再是 5（旧 bug 值）', half.count === 5, false)
    check('[33] 「1.5 个文件」→ evidence 保留原文「1.5 个」', half.evidence, ['1.5 个'])
    check('[33] 「10,000 个文件」→ count === 10000（千分位不得被截成 0）',
      scoreTask('10,000 个文件').dimensions.scale.count, 10000)
    check('[33] 「1,234,567 个文件」→ count === 1234567（多段千分位）',
      scoreTask('1,234,567 个文件').dimensions.scale.count, 1234567)
    check('[33] 对照：「10 个文件」→ count 仍为 10（修复不得改变整数行为）',
      scoreTask('10 个文件').dimensions.scale.count, 10)

    // P2-6：systemPrompt 服务存在但 getSectionOrder 未注册该 section → 返回 undefined。
    // 早先 base + 1 → NaN，NaN 作为 order 传给 systemPrompt.section。
    const sections = []
    const target = {
      get(s) {
        if (s === 'sessionProjections') return { async register() { return { stateOf: () => null, async dispose() {} } } }
        if (s === 'settings') return undefined
        if (s === 'agentTeams') return { isEnabled: () => false }
        if (s === 'tools') return { view: () => ({ visible: new Map(), knownNames: new Set() }), definitions: () => [] }
        if (s === 'systemPrompt') {
          return {
            section(definition) { sections.push(definition); return () => {} },
            // 关键：服务在，但该 section 未注册 → undefined
            getSectionOrder: () => undefined,
          }
        }
        return undefined
      },
      on() {},
      effect(fn) { const cleanup = fn(); return () => { if (typeof cleanup === 'function') cleanup() } },
      logger: { warn() {}, debug() {} },
      tools: { register() { return () => {} } },
    }
    const C = new Set(['get', 'inject', 'effect', 'on', 'emit', 'set', 'start', 'stop',
      'logger', 'reflect', 'events', 'fiber', 'scope', 'root', 'dispose', 'plugin', 'registry', 'runtime', 'tools'])
    const ctx = new Proxy(target, {
      get(obj, prop, receiver) {
        if (typeof prop === 'symbol') return Reflect.get(obj, prop, receiver)
        if (prop in obj) return Reflect.get(obj, prop, receiver)
        if (C.has(prop)) return Reflect.get(obj, prop, receiver)
        throw new Error(`cannot get property "${String(prop)}" without inject`)
      },
    })
    apply(ctx)
    await new Promise((resolve) => setTimeout(resolve, 20))
    const section = sections.find((entry) => entry.name === 'tool:suggest_concurrency')
    check('[33] getSectionOrder 返回 undefined → order 回退 500', section?.order, 500)
    check('[33] 回退后的 order 是有限数（不是 NaN）', Number.isFinite(section?.order), true)
    check('[33] 回退不影响提示正文', (section?.text ?? '').includes('suggest_concurrency'), true)

    // P3-1：buildConcurrencyReport 的 task 入参不保证是字符串。
    const scored = scoreTask('检查这 10 个文件')
    const badInputs = [null, undefined, 123, {}, Symbol('task')]
    const threw = []
    const reports = []
    for (const value of badInputs) {
      try {
        reports.push(buildConcurrencyReport(value, scored.dimensions, scored.verdict, true, undefined))
      } catch (error) {
        threw.push(String(error?.message ?? error))
      }
    }
    // 用 ?? '' 兜底：旧行为下 reports 可能不足 5 条，直接索引会让整轮测试崩掉，
    // 反而掩盖「哪条断言失败」。这里让失败表现为红色断言而不是异常。
    const lineOf = (report, prefix) =>
      (typeof report === 'string' ? report.split('\n') : []).find((line) => line.startsWith(prefix))
    check('[33] buildConcurrencyReport 对 null/undefined/123/{}/Symbol 均不抛', threw, [])
    check('[33] 样本非空：5 种非法 task 全部产出报告', reports.length, badInputs.length)
    check('[33] 首行仍是「并发建议」', lineOf(reports[0], '并发建议'), '并发建议')
    check('[33] null 归一化为空串 → 存在「任务：」行', lineOf(reports[0], '任务：'), '任务：')
    check('[33] 数字入参被 String 化 → 「任务：123」', lineOf(reports[2], '任务：'), '任务：123')
    check('[33] 报告其余段落完整（四维评分仍在）', String(reports[0] ?? '').includes('四维评分：'), true)
  }

  sectionMark('[34] 确认卡 detail 改 Markdown 列表：粗体评定 + 空行 + 「- 」分项（X17 回归）')
  {
    // 背景（2026-11-24 X17）：宿主 QuestionComposer 用 <MarkdownText text={detail}>
    // 渲染 detail —— Markdown 语义：单个 \n 是软换行会被折叠，「- 」才是无序列表项，
    // 「•」是普通字符仍会随机折行。修法：
    //   首行粗体评定（**评定：…**）+ 空行（\n\n）+ 每项「- 标签：…」无序列表项；
    //   瓶颈/判据短语版（≤ 24 字）作为列表项。renderFacts 模板句与四维摘要
    //   （给模型的判定信号）退出卡片，只留在报告里。
    const mkCardCtx = (userQuestions) => {
      const defs = []
      const target = {
        get(s) {
          if (s === 'sessionProjections') return { async register() { return { stateOf: () => [{ provider: 'magpie', model: 'zhipu/glm-5.3-flash' }], async dispose() {} } } }
          if (s === 'settings') return { describe: () => [{ ns: 'subagent-route-badge', value: null }] }
          if (s === 'agentTeams') return { isEnabled: () => true }
          if (s === 'tools') return { view: () => ({ visible: new Map(), knownNames: new Set() }), definitions: () => [] }
          if (s === 'llm') return { listProviders: () => [{ id: 'magpie', models: [{}] }] }
          if (s === 'userQuestions') return userQuestions
          return undefined
        },
        on() {},
        effect(fn) { const c = fn(); return () => c?.() },
        logger: { warn() {}, debug() {} },
        tools: { register(d) { defs.push(d); return () => {} } },
      }
      const C = new Set(['get', 'inject', 'effect', 'on', 'emit', 'set', 'start', 'stop',
        'logger', 'reflect', 'events', 'fiber', 'scope', 'root', 'dispose', 'plugin', 'registry', 'runtime', 'tools'])
      const ctx = new Proxy(target, {
        get(o, p, r) {
          if (typeof p === 'symbol') return Reflect.get(o, p, r)
          if (p in o) return Reflect.get(o, p, r)
          if (C.has(p)) return Reflect.get(o, p, r)
          throw new Error(`cannot get property "${p}" without inject`)
        },
      })
      return { ctx, defs }
    }

    const AGENT = fakeAgent({ header: { provider: 'magpie', model: 'auto/deepseek-flash' } })

    /** 跑一次 suggest_concurrency，抓回确认卡 detail 与完整报告。 */
    const capture = async (task) => {
      const asked = []
      const h = mkCardCtx({
        async ask(req) {
          asked.push(req)
          const q = req.questions[0]
          return { answers: [{ id: q.id, selected: [q.options[0].label] }] }
        },
      })
      apply(h.ctx)
      const tool = h.defs.find((d) => d.name === 'suggest_concurrency')
      if (tool === undefined) throw new Error('[34] suggest_concurrency 未注册')
      const report = await tool.execute({ task }, { agent: AGENT })
      const question = asked[0]?.questions?.[0]
      return { asked, question, detail: question?.detail ?? '', report }
    }

    /** 解析 X17 Markdown 列表 detail：首行评定（去 ** 粗体）+ 每个「- item」去前缀。 */
    const segmentsOf = (detail) => {
      const lines = String(detail).split('\n').map((s) => s.trim()).filter((s) => s !== '')
      return lines.map((s, i) => {
        if (s.startsWith('- ')) return s.slice(2)
        return i === 0 ? s.replace(/^\*\*/, '').replace(/\*\*$/, '') : s
      })
    }

    const PARALLEL_TASK = '审查这 8 个模块的架构设计，每个都要深度分析'
    const SERIAL_TASK = '先分析架构问题，然后重构核心模块'
    const SINGLE_TASK = '帮我看看这个函数'
    const CONFLICT_TASK = '① 修改 lib/shared.mjs 里的 parse 函数；② 修改 lib/shared.mjs 里的 format 函数'
    const LOW_TASK = '21 项审计'
    const WARN_TASK = '批量重命名这 50 个函数'

    // ── ① 并行任务：单块连排 + 每段带标签 ──
    const parallel = await capture(PARALLEL_TASK)
    const parallelSegments = segmentsOf(parallel.detail)
    check('[34] 前置：并行任务确实发出了确认卡', parallel.asked.length, 1)
    const parallelItems = parallel.detail.split('\n').map((s) => s.trim()).filter((s) => s.startsWith('- '))
    check('[34] detail 用 Markdown 列表分项（首行 + 空行 + 「- 」项）',
      parallel.detail.includes('\n\n') && parallelItems.length > 0, true)
    check('[34] detail 不含旧「 • 」分隔符（旧格式清除）', parallel.detail.includes(' • '), false)
    check('[34] 列表项 ≥ 4（信息字段一个不少）', parallelItems.length >= 4, true)
    check('[34] 每个列表项都有「：」标签（逐行可定位）', parallelItems.filter((s) => !s.includes('：')), [])
    check('[34] detail 以粗体「评定：」开头', parallel.detail.startsWith('**评定：'), true)
    check('[34] detail 含瓶颈短语段', parallel.detail.includes('瓶颈：'), true)
    check('[34] detail 含判据短语段', parallel.detail.includes('判据：'), true)
    check('[34] 旧「依据：」标题段不再出现', parallel.detail.includes('依据：'), false)
    check('[34] 四维摘要退出卡片（信号留给报告）', parallel.detail.includes('可并行性'), false)
    check('[34] renderFacts 模板句不进卡片（检测到可并行信号）', parallel.detail.includes('检测到可并行信号'), false)
    check('[34] renderFacts 模板句不进卡片（未检测到明显难度信号）', parallel.detail.includes('未检测到明显难度信号'), false)

    // ── ② 短语段与 brief 同源（同一份分析，不复制文案）──
    const parallelBrief = buildReasoningBrief(PARALLEL_TASK)
    check('[34] 瓶颈段 = brief.bottleneckBrief（与报告同一次分析）',
      parallelSegments.includes(`瓶颈：${parallelBrief.bottleneckBrief}`), true)
    check('[34] 判据段 = brief.basisBrief', parallelSegments.includes(`判据：${parallelBrief.basisBrief}`), true)
    // 【截断病修复 2026-11-26】这两段由 24 字放宽到 40 字（concurrency.mjs 的
    // BRIEF_SENT_MAX）：电报体短语改成完整句，且**禁止**字符级截断（不许出现「…」）。
    check('[34] 瓶颈/判据完整句 ≤ 40 字（BRIEF_SENT_MAX，2026-11-26 由 24 放宽）',
      [parallelBrief.bottleneckBrief, parallelBrief.basisBrief].filter((t) => Array.from(t).length > 40), [])
    check('[34] 瓶颈/判据是完整句（有逗号连接的分句，不是电报体半句）',
      [parallelBrief.bottleneckBrief, parallelBrief.basisBrief].filter((t) => !t.includes('，')), [])
    check('[34] 瓶颈/判据无省略号（禁止字符级截断）',
      [parallelBrief.bottleneckBrief, parallelBrief.basisBrief].filter((t) => t.includes('…')), [])
    check('[34] detail 不含瓶颈/判据完整长句（短语化生效）',
      parallel.detail.includes(parallelBrief.bottleneck) || parallel.detail.includes(parallelBrief.basis), false)
    // 【人话化变更 2026-11-26】「评定：并发 4 路（min(规模8, 难度4)）」→
    // 「评定：建议 4 路同时做（8 件事，最多 4 路）」——数字仍是同一处推导。
    check('[34] 评定段含人话版来源（N 件事，最多 M 路）',
      /评定：建议 \d+ 路同时做（\d+ 件事，最多 \d+ 路）/.test(parallel.detail), true)

    // ── ③ 串行任务：瓶颈/判据同样短语化 ──
    const serial = await capture(SERIAL_TASK)
    check('[34] 串行任务：detail 含瓶颈/判据短语段',
      serial.detail.includes('瓶颈：') && serial.detail.includes('判据：'), true)
    check('[34] 串行任务：判据短语与 brief 同源',
      segmentsOf(serial.detail).includes(`判据：${buildReasoningBrief(SERIAL_TASK).basisBrief}`), true)

    // ── ④ 冲突任务：短语指名文件与单元 ──
    const conflictBrief = buildReasoningBrief(CONFLICT_TASK)
    check('[34] 冲突任务：瓶颈短语指名冲突文件', conflictBrief.bottleneckBrief.includes('lib/shared.mjs'), true)
    check('[34] 冲突任务：瓶颈短语含单元标记 ①②',
      conflictBrief.bottleneckBrief.includes('①') && conflictBrief.bottleneckBrief.includes('②'), true)
    check('[34] 冲突任务：判据短语含单元与文件',
      conflictBrief.basisBrief.includes('①') && conflictBrief.basisBrief.includes('lib/shared.mjs'), true)

    // ── ⑤ single 模式：只保留评定 + 原因短语 ──
    const single = await capture(SINGLE_TASK)
    // 【人话化变更】段名「模型档：」→「模型：」
    check('[34] 不派发任务：不含模型/效率标量段',
      single.detail.includes('模型：') || single.detail.includes('效率：'), false)
    check('[34] 不派发任务：原因段有标签且为短语',
      segmentsOf(single.detail).some((s) => s.startsWith('原因：')), true)

    // ── ⑥ 置信度：low 才加 ──
    const low = await capture(LOW_TASK)
    // 【人话化变更】「信号 0/4」是内部计数 → 「线索少，仅供参考」
    check('[34] 置信度 low → detail 含「置信度：低（线索少，仅供参考）」',
      low.detail.includes('置信度：低（线索少，仅供参考）'), true)
    check('[34] 置信度 mid/high → 不含置信度段', parallel.detail.includes('置信度：'), false)

    // ── ⑦ 长度可控（6 种任务全部 < 400 字符）+ 每段短句预算 ──
    const warn = await capture(WARN_TASK)
    const details = { parallel, serial, single, conflict: await capture(CONFLICT_TASK), low, warn }
    const tooLong = Object.entries(details)
      .map(([key, run]) => `${key}=${run.detail.length}`)
      .filter((entry) => Number(entry.split('=')[1]) >= 400)
    check('[34] 六种任务的 detail 均 < 400 字符', tooLong, [])
    check('[34] 每段 ≤ 30 字（短句预算，连排不折行；detail「拆解：」行例外，完整单元不截断）',
      Object.values(details).flatMap((run) => segmentsOf(run.detail))
        .filter((s) => !s.startsWith('拆解：'))
        .filter((s) => s.length > 30), [])
    check('[34] 样本非空：六种任务都拿到了 detail',
      Object.values(details).filter((run) => run.detail.length > 0).length, 6)

    // ── ⑧ warnings 不进卡片（先证明报告里确实有 ⚠，否则断言恒真）──
    check('[34] 前置：写冲突任务在完整报告里确实有 ⚠ 警告', warn.report.includes('⚠'), true)
    check('[34] 写冲突任务：detail 不含任何 ⚠', warn.detail.includes('⚠'), false)

    // ── ⑨ 既有标量段仍在 ──
    // 【人话化变更】「模型档：」→「模型：」；值也从「深度档」换成「强模型（…）」
    check('[34] 卡片仍保留「模型：」「效率：」段',
      parallel.detail.includes('模型：') && parallel.detail.includes('效率：'), true)
    check('[34] 卡片仍保留「路数：」段（可选项 + 建议值，人话）',
      /路数：\d+ 到 \d+ 路都能选，建议 \d+ 路/.test(parallel.detail), true)
  }
}
/** 原 test.mjs 行 2742-2866（125 行）。 */
export async function part12() {
  // ═══════════════════════════════════════════════════════════════
  // [X11] 确认卡 brief：buildReasoningBrief 结构化字段与报告同源
  // ═══════════════════════════════════════════════════════════════
  //
  // GLM 审阅五条（2026-11-24）：卡片是用户拍板唯一界面，早先只堆标量。
  // 修法在 concurrency.mjs 新增 buildReasoningBrief，返回结构化字段，
  // bottleneck / basis 必须与 buildReasoningReport 复用同一次分析（同源证明见 X11-2/3）。
  sectionMark('[X11] buildReasoningBrief：结构化字段 + 与报告同源（GLM 五条）')
  {
    const PARALLEL = '审查这 8 个模块的架构设计，每个都要深度分析'

    // 1. 导出且字段齐全
    const b = buildReasoningBrief(PARALLEL)
    check('[X11-1] buildReasoningBrief 导出且返回 10 个字段（X15 增派生短语 bottleneckBrief / basisBrief）',
      Object.keys(b).sort(),
      ['basis', 'basisBrief', 'bottleneck', 'bottleneckBrief', 'confidence', 'derivation', 'efficiencyGain', 'headline', 'rangeMax', 'rangeMin'])
    // 【人话化变更 2026-11-26】headline 由「建议 4 路」→「建议 4 路同时做」
    check('[X11-1] headline 形如「建议 N 路同时做」', /^建议 \d+ 路同时做$/.test(b.headline), true)

    // 2 / 3. 与报告「瓶颈：」「依据：」行逐字一致（同源）
    const rep = buildReasoningReport(PARALLEL)
    const lineOf = (prefix) => {
      const line = rep.split('\n').map((l) => l.trim()).find((l) => l.startsWith(prefix))
      return line === undefined ? '' : line.slice(prefix.length)
    }
    check('[X11-2] brief.bottleneck === 报告「瓶颈：」原文', b.bottleneck, lineOf('瓶颈：'))
    check('[X11-3] brief.basis === 报告「依据：」原文', b.basis, lineOf('依据：'))

    // 4. derivation 存在且含数字
    check('[X11-4] derivation 存在且含数字', /\d/.test(b.derivation), true)

    // 5. efficiencyGain 数值透传
    const scored = scoreTask(PARALLEL)
    check('[X11-5] efficiencyGain 与 verdict 数值一致（透传）',
      b.efficiencyGain, scored.verdict.efficiencyGain)
    check('[X11-5] efficiencyGain 非 null 时为 number', typeof b.efficiencyGain, 'number')

    // 6. confidence 三档
    const low = buildReasoningBrief('21 项审计')
    const mid = buildReasoningBrief(PARALLEL)
    const high = buildReasoningBrief('并发分析并评估这 10 个文件的性能，重构架构，检查每个模块')
    check('[X11-6] confidence 三档可区分（low / medium / high）',
      [low.confidence, mid.confidence, high.confidence], ['low', 'medium', 'high'])

    // 7. 依赖维度为 — 时，brief 任何字段都不把「无强依赖」当成已验证结论
    const depNone = buildReasoningBrief('21 项审计')
    check('[X11-7] 依赖 — 时 brief 任何字段不含「无强依赖」',
      JSON.stringify(depNone).includes('无强依赖'), false)
    check('[X11-7] 前置：该任务依赖维度确实是 —', scoreTask('21 项审计').dimensions.dependent.level, 'none')
  }

  // ═══════════════════════════════════════════════════════════════
  // [X15] brief 短语字段：bottleneckBrief / basisBrief（卡片短句化的数据源）
  // ═══════════════════════════════════════════════════════════════
  //
  // 背景（2026-11-24 用户实测）：宿主卡片把 detail 的换行折叠成一坨连排，
  // 长句瓶颈/判据在卡片上不可读。concurrency.mjs 为 brief 增加两个**派生**短语
  // 字段（判定逻辑不动）：≤ 24 字、与长句同一次分析、主干不丢关键信息。
  // 完整长句仍由 buildReasoningReport 输出（golden 不变，[X11-2/3] 已锁同源）。
  sectionMark('[X15] bottleneckBrief / basisBrief：≤ 24 字短语 + 长句主干一致')
  {
    const CASES = [
      // 【人话化变更 2026-11-26】短语字段改成普通用户语言（「互不相交 / writeScopes /
      // 依赖 / 1 个」全部换成「文件 / 前一步 / 只有 1」等说法），token 随之更新；
      // 「短语与长句同源、不编造」的断言意图不变（两个说法都必须来自同一次分析）。
      {
        name: '并行·未给路径', task: '审查这 8 个模块的架构设计，每个都要深度分析',
        bottleneckToken: '文件', basisToken: '文件',
      },
      {
        name: '并行·带路径', task: '① 修改 lib/a.mjs；② 修改 lib/b.mjs',
        bottleneckToken: '文件', basisToken: '文件',
      },
      {
        name: '串行·依赖链', task: '先分析架构问题，然后重构核心模块',
        bottleneckToken: '前一步', basisToken: '前一步',
      },
      {
        name: '串行·写冲突', task: '① 修改 lib/shared.mjs 里的 parse 函数；② 修改 lib/shared.mjs 里的 format 函数',
        bottleneckToken: 'lib/shared.mjs', basisToken: 'lib/shared.mjs',
      },
      {
        name: '单单元', task: '帮我看看这个函数',
        bottleneckToken: '只有 1', basisToken: '1',
      },
    ]
    for (const c of CASES) {
      const b = buildReasoningBrief(c.task)
      check(`[X15-1] ${c.name}：两个短语字段均为非空字符串`,
        typeof b.bottleneckBrief === 'string' && b.bottleneckBrief.length > 0
          && typeof b.basisBrief === 'string' && b.basisBrief.length > 0, true)
      // 【截断病修复 2026-11-26】两段预算 24 → 40（BRIEF_SENT_MAX），且不许截断。
      check(`[X15-1] ${c.name}：两个短语均 ≤ 40 字（BRIEF_SENT_MAX，由 24 放宽）`,
        [b.bottleneckBrief, b.basisBrief].filter((t) => t.length > 40), [])
      check(`[X15-1b] ${c.name}：两个短语均无省略号（禁止字符级截断）`,
        [b.bottleneckBrief, b.basisBrief].filter((t) => t.includes('…')), [])
      check(`[X15-2] ${c.name}：bottleneckBrief 含主干「${c.bottleneckToken}」且长句也含（同源不编造）`,
        b.bottleneckBrief.includes(c.bottleneckToken) && b.bottleneck.includes(c.bottleneckToken), true)
      check(`[X15-3] ${c.name}：basisBrief 含主干「${c.basisToken}」且长句也含（同源不编造）`,
        b.basisBrief.includes(c.basisToken) && b.basis.includes(c.basisToken), true)
    }
    // 边界：空任务不抛；超长文件路径经 fileBrief 截断后仍在预算内。
    const edgeBrief = buildReasoningBrief('')
    check('[X15-4] 空任务不抛且短语在预算内',
      [edgeBrief.bottleneckBrief, edgeBrief.basisBrief].filter((t) => t.length > 40), [])
    const LONG_PATH = 'a'.repeat(40) + '/lib/shared/deeply/nested/file.mjs'
    const longBrief = buildReasoningBrief('① 修改 ' + LONG_PATH + '；② 修改 ' + LONG_PATH)
    // 【截断病修复 2026-11-26】旧实现 fileBrief 把路径砍成「aaaaa…」；现在改写说法
    // （「都要改同一个文件，会撞」），因此这里断言：不超预算 + 不含省略号 + 退到改写句。
    check('[X15-4] 超长动态拼接不超预算（改写说法兜底）',
      [longBrief.bottleneckBrief, longBrief.basisBrief].filter((t) => t.length > 40), [])
    check('[X15-4b] 超长路径 → 改写说法、不砍文件名（无省略号）',
      [longBrief.bottleneckBrief.includes('…'), longBrief.basisBrief.includes('…')], [false, false])
    check('[X15-4c] 超长路径 → 退到「同一个文件」的完整说法',
      [longBrief.bottleneckBrief, longBrief.basisBrief], ['①② 都要改同一个文件，会撞', '①② 改的是同一个文件'])

    // 【截断病修复 2026-11-26】用户点名的两段：电报体 → 完整句（逐字锚，防回退）。
    const noPathBrief = buildReasoningBrief('审查这 8 个模块的架构设计，每个都要深度分析')
    check('[X15-6] 并行·未给路径：瓶颈句写完整句（谁 / 什么没说 / 我怎么算 / 结论）',
      noPathBrief.bottleneckBrief, '各路要改哪些文件没有说明，先假设互不重叠，可同时做')
    check('[X15-6] 并行·未给路径：判据句写完整句（谁 / 什么没说清 / 我补什么）',
      noPathBrief.basisBrief, '每路要改哪些文件还没有说清，派发前我会把范围补上')
    check('[X15-6] 两段完整句长度 ≤ 27 字（卡片列表项 30 字预算 − 标签 3 字，GUI 单行装得下）',
      [noPathBrief.bottleneckBrief, noPathBrief.basisBrief].filter((t) => Array.from(t).length > 27), [])
  }
}

/** 按物理顺序执行本分片的全部段。 */
export async function run() {
  await part01()
  await part02()
  await part03()
  await part04()
  await part05()
  await part06()
  const part07Shared = await part07()
  await part08(part07Shared)
  await part09()
  await part10()
  await part11()
  await part12()
}
