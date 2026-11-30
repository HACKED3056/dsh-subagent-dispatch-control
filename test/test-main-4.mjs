/**
 * test/test-main-4.mjs —— W7-006 分片：原 test.mjs main() 的 part37 ~ part43 段。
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

/** 原 test.mjs 行 8715-9090（376 行）。 */
export async function part37() {
  // ══════════════════════════════════════════════════════════════════════════
  // [62] 【B2-2】V-ORCH 编排硬校验（批次 2）—— 面板进度回退拦截 / 任务板一致性提示 /
  //      状态纪律（reset·dispose·存储位置）/ 源码护栏，共 60 条（A1~E6）。
  //
  // 来源：36-批次2/B2-2/断言草稿.mjs（自跑 60/0）。草稿本就是 check(name, actual, expected)
  //      一种形态，本段原样搬入（仅把 ok(name, fn) 折成「bool 条件 + check(..., true)」，
  //      判别力不降）。草稿自带的 makeCtx / dispatch waterfall 与套件 [57] 同构，保留为节内 harness。
  // ══════════════════════════════════════════════════════════════════════════
  sectionMark('[62] 【B2-2】V-ORCH 编排硬校验：面板进度回退 / 任务板一致性 / 状态纪律 / 源码护栏')
  {
    const TG62 = await import('../lib/todo-gate.mjs')
    const fs62 = await import('node:fs')
    const TODO_GATE_URL62 = new URL('./lib/todo-gate.mjs', PLUGIN_URL)

    /** 最小 ctx：tools/execute 按注册顺序 waterfull 串联（与宿主一致；[57] 同款）。 */
    const makeCtx62 = (options = {}) => {
      const byEvent = new Map()
      const warns = []
      const state = { agentTeams: options.agentTeams, sessionProjections: options.sessionProjections }
      const ctx = {
        on(event, listener) {
          if (!byEvent.has(event)) byEvent.set(event, [])
          byEvent.get(event).push(listener)
          return () => {
            const list = byEvent.get(event) ?? []
            const index = list.indexOf(listener)
            if (index >= 0) list.splice(index, 1)
          }
        },
        emit(event, ...payload) { for (const listener of [...(byEvent.get(event) ?? [])]) listener(...payload) },
        get(service) {
          if (service === 'agentTeams') return state.agentTeams
          if (service === 'sessionProjections') return state.sessionProjections
          return undefined
        },
        listenerCount(event) { return (byEvent.get(event) ?? []).length },
        logger: { warn(...args) { warns.push(args.join(' ')) }, debug() {} },
        warns,
        async dispatch(exec, body) {
          const chain = [...(byEvent.get('tools/execute') ?? [])]
          const run = async (index) => {
            if (index >= chain.length) return await body()
            return await chain[index](exec, () => run(index + 1))
          }
          return await run(0)
        },
      }
      return ctx
    }
    const makeAgent62 = (id) => ({ session: { id } })
    const writeTodo62 = async (ctx, agent, todos) => {
      try {
        const value = await ctx.dispatch({ name: 'todo_write', agent, arguments: { todos } }, async () => 'written')
        return { allowed: true, value }
      } catch (error) { return { allowed: false, error } }
    }
    const commitTodo62 = (ctx, agent, todos) => { ctx.emit('session/event', { id: agent.session.id }, { type: 'todo/write', data: { todos } }) }
    const turnStart62 = (ctx, agent, turn = 1) => { ctx.emit('session/event', { id: agent.session.id }, { type: 'turn/start', data: { turn } }) }
    const fresh62 = (options = {}) => {
      TG62.resetTodoGateState()
      const ctx = makeCtx62(options)
      const dispose = TG62.installTodoGate(ctx, options)
      return { ctx, dispose }
    }
    const panel62 = (completed, extra = []) => ([
      ...Array.from({ length: completed }, (_, index) => ({ content: '已完成-' + index, status: 'completed' })),
      ...extra,
    ])
    const bool62 = (fn) => { try { fn(); return true } catch { return false } }

    try {
      // ═══ A. ① 面板进度回退（evaluateTodoRegression 纯函数层）═══
      {
        const previous = panel62(5, [{ content: '进行中', status: 'in_progress' }])
        const next = panel62(3, [{ content: '进行中', status: 'in_progress' }])
        const verdict = TG62.evaluateTodoRegression(previous, next)
        check('[62] A1 completed 5→3（同批条目）→ 判为回退', verdict.regressed, true)
        check('[62] A1b 回退判定带上 from/to 数值', [verdict.from, verdict.to], [5, 3])
        check('[62] A2 completed 3→5 → 放行', TG62.evaluateTodoRegression(panel62(3), panel62(5)).regressed, false)
        check('[62] A3 completed 3→3（同数替换）→ 放行', TG62.evaluateTodoRegression(panel62(3), panel62(3)).regressed, false)
        check('[62] A4 合法重置：无基线（undefined）→ 放行', TG62.evaluateTodoRegression(undefined, panel62(0)).regressed, false)
        check('[62] A4b 合法重置：基线为空数组 → 放行', TG62.evaluateTodoRegression([], panel62(0)).regressed, false)
        check('[62] A5 合法重置：新列表清空 [] → 放行', TG62.evaluateTodoRegression(panel62(5), []).regressed, false)
        const disjointNext = [
          { content: '全新任务甲', status: 'pending' },
          { content: '全新任务乙', status: 'in_progress' },
        ]
        check('[62] A6 合法重置：与旧列表内容零重叠（换新计划）→ 放行', TG62.evaluateTodoRegression(panel62(5), disjointNext).regressed, false)
        const overlapSame = [
          { content: '已完成-0', status: 'completed' },
          { content: '已完成-1', status: 'completed' },
          { content: '已完成-2', status: 'completed' },
          { content: '进行中', status: 'in_progress' },
        ]
        check('[62] A7 有重叠 + completed 不降 → 放行',
          TG62.evaluateTodoRegression(panel62(3, [{ content: '进行中', status: 'in_progress' }]), overlapSame).regressed, false)
        check('[62] A8 脏输入（null / 数字 / 字符串）不抛错', bool62(() => {
          for (const bad of [null, undefined, 0, 'x', {}, [null], [{ content: 1 }]]) TG62.evaluateTodoRegression(bad, bad)
        }), true)
      }

      // ═══ B. ① 面板进度回退（tools/execute 拦截器端到端）═══
      {
        const { ctx, dispose } = fresh62()
        const agent = makeAgent62('vorch-regress')
        const first = await writeTodo62(ctx, agent, panel62(5, [{ content: '进行中', status: 'in_progress' }]))
        commitTodo62(ctx, agent, panel62(5, [{ content: '进行中', status: 'in_progress' }]))
        check('[62] B1 首次写入（无基线）→ 放行', first.allowed, true)
        const second = await writeTodo62(ctx, agent, panel62(3, [{ content: '进行中', status: 'in_progress' }]))
        check('[62] B1b completed 5→3 → 被拦截', second.allowed, false)
        check('[62] B1c 拦截错误带结构化 code', second.error?.code, 'TODO_PROGRESS_REGRESSION')
        check('[62] B1d 拦截文案含「面板进度回退」与「累计式列表」',
          [String(second.error?.message ?? '').includes('面板进度回退'), String(second.error?.message ?? '').includes('累计式列表')], [true, true])
        check('[62] B1e 拦截文案给出 completed 下降的具体数字（5→3）', String(second.error?.message ?? '').includes('5→3'), true)
        check('[62] B1f 拦截不改内容：错误对象上 from/to 与提交值一致', [second.error?.from, second.error?.to], [5, 3])
        dispose()
      }
      {
        const { ctx, dispose } = fresh62()
        const agent = makeAgent62('vorch-baseline-pure')
        await writeTodo62(ctx, agent, panel62(5))
        commitTodo62(ctx, agent, panel62(5))
        const blocked = await writeTodo62(ctx, agent, panel62(1))
        check('[62] B2 回退写入被拦', blocked.allowed, false)
        check('[62] B2b 被拦写入未推进基线（快照仍是 5 条 completed）',
          (TG62.todoSnapshotOf(agent) ?? []).filter((item) => item.status === 'completed').length, 5)
        const legal = await writeTodo62(ctx, agent, panel62(5))
        check('[62] B2c 被拦后重提合法列表（同数）→ 放行', legal.allowed, true)
        dispose()
      }
      {
        const { ctx, dispose } = fresh62()
        const agent = makeAgent62('vorch-reset-ok')
        await writeTodo62(ctx, agent, panel62(5))
        commitTodo62(ctx, agent, panel62(5))
        check('[62] B3 合法重置：清空 [] → 放行', (await writeTodo62(ctx, agent, [])).allowed, true)
        dispose()
      }
      {
        const { ctx, dispose } = fresh62()
        const agent = makeAgent62('vorch-same-count')
        await writeTodo62(ctx, agent, panel62(3))
        commitTodo62(ctx, agent, panel62(3))
        check('[62] B4 同数替换（completed 3→3）→ 放行', (await writeTodo62(ctx, agent, panel62(3))).allowed, true)
        dispose()
      }
      {
        const { ctx, dispose } = fresh62()
        const agent = makeAgent62('vorch-cross-turn')
        await writeTodo62(ctx, agent, panel62(5))
        commitTodo62(ctx, agent, panel62(5))
        turnStart62(ctx, agent, 2)
        check('[62] B5 跨 turn 首次建面板（completed 5→2）→ 放行（合法重置）', (await writeTodo62(ctx, agent, panel62(2))).allowed, true)
        check('[62] B5b 跨 turn 回退留一条诊断 warn（不拦但可查）', ctx.warns.some((line) => line.includes('跨 turn')), true)
        commitTodo62(ctx, agent, panel62(2))
        check('[62] B5c 同 turn 内 completed 2→1 → 仍被拦', (await writeTodo62(ctx, agent, panel62(1))).allowed, false)
        dispose()
      }
      {
        const { ctx, dispose } = fresh62()
        const agent = makeAgent62('vorch-other-tool')
        await writeTodo62(ctx, agent, panel62(5))
        commitTodo62(ctx, agent, panel62(5))
        let ran = false
        await ctx.dispatch({ name: 'read', agent, arguments: {} }, async () => { ran = true })
        check('[62] B6 非 todo_write 工具（read）→ 不受本闸影响', ran, true)
        dispose()
      }
      {
        const { ctx, dispose } = fresh62({ enabled: false })
        const agent = makeAgent62('vorch-disabled')
        await writeTodo62(ctx, agent, panel62(5))
        commitTodo62(ctx, agent, panel62(5))
        check('[62] B7 enabled:false → 进度回退也不拦', (await writeTodo62(ctx, agent, panel62(1))).allowed, true)
        dispose()
      }

      // ═══ C. ② 任务板一致性提示 ═══
      {
        const task = (id, status, ownerId, ownerName) => ({
          id, revision: 1, subject: 'task ' + id, description: '', status,
          blockedBy: [], writeScopes: [], ready: true, writeScopeWarnings: [],
          ...(ownerId === undefined ? {} : { ownerId, ownerName }),
        })
        const board = (tasks) => ({ listTasks: () => tasks })
        const projections = (values) => ({
          snapshot: (_session, keys) => {
            const out = {}
            for (const key of keys ?? []) if (key in values) out[key] = values[key]
            return { asOfSeq: 0, values: out }
          },
        })
        const catalog = (...modes) => modes.map((mode, index) => ({
          id: 'child-' + index, createdAt: index + 1, mode,
          ...(mode === 'continuable' ? { label: 'x', name: 'agent-' + index } : {}),
        }))

        {
          const { ctx, dispose } = fresh62({
            agentTeams: board([task('task-1', 'completed', 'child-0', '执行者甲')]),
            sessionProjections: projections({ subagentCatalog: catalog('continuable') }),
          })
          const agent = makeAgent62('vorch-board-hit')
          ctx.emit('subagent/start', { runId: 'r1', parentSessionId: agent.session.id, id: 'child-0' })
          const r = await writeTodo62(ctx, agent, panel62(1))
          check('[62] C1 completed 任务 + owner 正在跑 → 首个 todo_write 被拦', r.allowed, false)
          check('[62] C1b 错误带结构化 code', r.error?.code, 'TODO_BOARD_INCONSISTENT')
          check('[62] C1c 文案点名该任务 id', String(r.error?.message ?? '').includes('task-1'), true)
          check('[62] C1d 文案说明「重提即放行」', String(r.error?.message ?? '').includes('重新提交同一份'), true)
          check('[62] C1e 同 turn 重提 → 放行（每 turn 只提示一次）', (await writeTodo62(ctx, agent, panel62(1))).allowed, true)
          dispose()
        }
        {
          const { ctx, dispose } = fresh62({
            agentTeams: board([task('task-2', 'completed', 'child-0', '执行者甲')]),
            sessionProjections: projections({ subagentCatalog: catalog('continuable') }),
          })
          check('[62] C2 completed 任务但 owner 不在跑 → 不提示（放行）',
            (await writeTodo62(ctx, makeAgent62('vorch-board-idle'), panel62(1))).allowed, true)
          dispose()
        }
        {
          const { ctx, dispose } = fresh62({
            agentTeams: board([task('task-3', 'in_progress', 'child-0', '执行者甲')]),
            sessionProjections: projections({ subagentCatalog: catalog('continuable') }),
          })
          const agent = makeAgent62('vorch-board-pending')
          ctx.emit('subagent/start', { runId: 'r3', parentSessionId: agent.session.id, id: 'child-0' })
          check('[62] C3 owner 在跑但任务 in_progress → 不提示（放行）', (await writeTodo62(ctx, agent, panel62(1))).allowed, true)
          dispose()
        }
        {
          const { ctx, dispose } = fresh62({ agentTeams: undefined })
          const agent = makeAgent62('vorch-board-noservice')
          ctx.emit('subagent/start', { runId: 'r4', parentSessionId: agent.session.id, id: 'child-0' })
          check('[62] C4 agentTeams 缺失 → fail-open（放行）', (await writeTodo62(ctx, agent, panel62(1))).allowed, true)
          dispose()
        }
        {
          const { ctx, dispose } = fresh62({
            agentTeams: board([task('task-5', 'completed', 'child-0', '执行者甲')]),
            sessionProjections: undefined,
          })
          const agent = makeAgent62('vorch-board-noprojection')
          ctx.emit('subagent/start', { runId: 'r5', parentSessionId: agent.session.id, id: 'child-0' })
          check('[62] C5 catalog 投影缺失 → 仍按 live 表判定并提示', (await writeTodo62(ctx, agent, panel62(1))).allowed, false)
          dispose()
        }
        {
          const { ctx, dispose } = fresh62({
            agentTeams: board([task('task-6', 'completed', 'child-0', '执行者甲')]),
            sessionProjections: projections({ subagentCatalog: catalog('continuable') }),
          })
          const agent = makeAgent62('vorch-board-ended')
          ctx.emit('subagent/start', { runId: 'r6', parentSessionId: agent.session.id, id: 'child-0' })
          ctx.emit('subagent/end', { runId: 'r6', parentSessionId: agent.session.id, id: 'child-0' })
          check('[62] C6 owner 已结束 → 不提示（live 表按 runId 精确对账）', (await writeTodo62(ctx, agent, panel62(1))).allowed, true)
          check('[62] C6b live 表已清空', TG62.liveChildIds(agent), [])
          dispose()
        }
        {
          const { ctx, dispose } = fresh62({
            agentTeams: board([task('task-7', 'completed', 'child-0', '执行者甲')]),
            sessionProjections: projections({ subagentCatalog: catalog('continuable') }),
          })
          const agent = makeAgent62('vorch-board-crossturn')
          ctx.emit('subagent/start', { runId: 'r7', parentSessionId: agent.session.id, id: 'child-0' })
          turnStart62(ctx, agent, 2)
          check('[62] C7 turn/start 后 live 表仍保留（跨轮存活，与 runningByParent 有意不同）', TG62.liveChildIds(agent), ['child-0'])
          check('[62] C7b 新 turn 首个 todo_write → 仍提示（这正是立项要覆盖的场景）', (await writeTodo62(ctx, agent, panel62(1))).allowed, false)
          dispose()
        }
        {
          const { ctx, dispose } = fresh62({
            agentTeams: board([task('task-8', 'completed', 'child-0', '执行者甲')]),
            sessionProjections: projections({ subagentCatalog: catalog('one-shot') }),
          })
          const agent = makeAgent62('vorch-board-oneshot')
          ctx.emit('subagent/start', { runId: 'r8', parentSessionId: agent.session.id, id: 'child-0' })
          check('[62] C8 one-shot owner（不可续跑）→ 不提示', (await writeTodo62(ctx, agent, panel62(1))).allowed, true)
          dispose()
        }
      }

      // ═══ D. 状态纪律：reset / dispose / 存储位置 ═══
      {
        const { ctx, dispose } = fresh62()
        const agent = makeAgent62('vorch-reset')
        await writeTodo62(ctx, agent, panel62(2))
        commitTodo62(ctx, agent, panel62(2))
        check('[62] D1 提交后模块表有基线', (TG62.todoSnapshotOf(agent) ?? []).length, 2)
        TG62.resetTodoGateState()
        check('[62] D1b resetTodoGateState 清空基线（跨测试不污染）', TG62.todoSnapshotOf(agent), undefined)
        check('[62] D1c reset 后 live 表也清空', TG62.liveChildIds(agent), [])
        dispose()
      }
      {
        const { ctx, dispose } = fresh62()
        const agent = makeAgent62('vorch-dispose')
        await writeTodo62(ctx, agent, panel62(2))
        commitTodo62(ctx, agent, panel62(2))
        ctx.emit('subagent/start', { runId: 'rd', parentSessionId: agent.session.id, id: 'child-d' })
        dispose()
        check('[62] D2 dispose 清空基线', TG62.todoSnapshotOf(agent), undefined)
        check('[62] D2b dispose 清空 live 表', TG62.liveChildIds(agent), [])
        check('[62] D2c dispose 摘除全部监听器', ctx.listenerCount('tools/execute'), 0)
      }
      {
        const calls = []
        const projections = {
          snapshot: (session, keys) => {
            calls.push({ session, keys })
            return { asOfSeq: 0, values: { todos: panel62(5) } }
          },
        }
        TG62.resetTodoGateState()
        const ctx = makeCtx62({ sessionProjections: projections })
        const dispose = TG62.installTodoGate(ctx)
        const agent = makeAgent62('vorch-storage')
        await writeTodo62(ctx, agent, panel62(2))
        commitTodo62(ctx, agent, panel62(2))
        calls.length = 0
        const r = await writeTodo62(ctx, agent, panel62(1))
        check('[62] D3 模块表优先：from 取自模块表（2）而非投影（5）', r.error?.from, 2)
        check('[62] D3b 模块表命中时完全不读投影（零服务依赖）', calls.length, 0)
        dispose()
      }
      {
        const projections = {
          snapshot: (_session, keys) => ({ asOfSeq: 0, values: keys.includes('todos') ? { todos: panel62(4) } : {} }),
        }
        TG62.resetTodoGateState()
        const ctx = makeCtx62({ sessionProjections: projections })
        const dispose = TG62.installTodoGate(ctx)
        const r = await writeTodo62(ctx, makeAgent62('vorch-projection-fallback'), panel62(1))
        check('[62] D4 模块表为空 → 用官方 todos 投影兜底（from=4）', r.error?.from, 4)
        check('[62] D4b 投影兜底同样拦截', r.allowed, false)
        dispose()
      }
      for (const broken of [
        { snapshot: () => { throw new Error('projection-boom') } },
        { snapshot: () => null },
        { snapshot: () => ({ values: { todos: 'not-an-array' } }) },
        {},
      ]) {
        TG62.resetTodoGateState()
        const ctx = makeCtx62({ sessionProjections: broken })
        const dispose = TG62.installTodoGate(ctx)
        const r = await writeTodo62(ctx, makeAgent62('vorch-projection-broken'), panel62(1))
        check('[62] D5 投影异常（' + (broken.snapshot === undefined ? '无 snapshot' : '异常形状') + '）→ fail-open', r.allowed, true)
        dispose()
      }

      // ═══ E. 源码护栏 ═══
      {
        const src = fs62.readFileSync(TODO_GATE_URL62, 'utf8')
        const delegationAt = src.indexOf("if (!isDelegationName(exec?.name)) return next()")
        const vorchAt = src.indexOf("if (exec?.name !== TODO_WRITE_TOOL) return next()")
        check('[62] E1 注册顺序：todo_write 监听器在委派闸之后（保 test.mjs 的 [0] 契约）',
          [delegationAt > 0, vorchAt > 0, delegationAt < vorchAt], [true, true, true])
        check('[62] E2 不手写 role 字面量（信封只能来自 notice.mjs，FIX6-MSGID）', /role:\s*'user'/.test(src), false)
        check('[62] E3 声明了 V-ORCH 的两个错误码',
          [src.includes("'TODO_PROGRESS_REGRESSION'"), src.includes("'TODO_BOARD_INCONSISTENT'")], [true, true])
        const code = src.split(String.fromCharCode(10)).filter((line) => {
          const t = line.trim()
          return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
        }).join(String.fromCharCode(10))
        check('[62] E4 只读投影：不注册任何新投影单元（P1-2 / 共享 key 纪律）', /\.register\s*\(/.test(code), false)
        check('[62] E5 不写 localStorage（宿主侧硬闸不能依赖浏览器存储）', /localStorage/.test(code), false)
        check('[62] E6 存储位置论证写在源码头注释里（模块级 vs 投影 vs localStorage）',
          [src.includes('「上一快照」存哪里'), src.includes('localStorage = 不采用')], [true, true])
      }
    } finally {
      TG62.resetTodoGateState()
    }
  }
}
/** 原 test.mjs 行 9093-9415（323 行）。 */
export async function part38() {
  // ══════════════════════════════════════════════════════════════════════════
  // [63] 【B2-3】P3 清扫（批次 2）—— A-22 输出截断 / 「输出 ≤ 输入 × 1.5」形状无关口径 /
  //      A-27 installStuckWatcher 幂等 / A-29 escapeStuckText 截 400 / A-17 report.mjs 静态 import /
  //      W7 package.json 版本+files+engines，共 76 条。
  //
  // 来源：36-批次2/B2-3/断言草稿.mjs（自跑 76/0）。草稿的 checkThat(name, cond, detail) 折成
  //   「cond 为真 → check(..., true)；否则 check(name :: detail, false, true)」，失败仍带诊断串。
  //   ⚠ A-22/选形 与既有 [60] A-02 段同一探针但口径更严（本段补「末尾无 !」盲区形状），
  //     二者并存不冲突——既有 [60] 只覆盖 '!' 形状，本段补形状无关口径（判别力不降）。
  // ══════════════════════════════════════════════════════════════════════════
  sectionMark('[63] 【B2-3】P3 清扫：A-22 截断 / 选形口径 / A-27 幂等 / A-29 转义 / A-17 静态 import / W7 包元数据')
  {
    const fs63 = await import('node:fs')
    const { fileURLToPath: fileURLToPath63 } = await import('node:url')
    const PLUGIN_DIR63 = fileURLToPath63(new URL('.', PLUGIN_URL))
    const concurrency63 = await import('../lib/concurrency.mjs')
    const stuck63 = await import('../lib/stuck.mjs')
    const buildReasoningReport63 = (...args) => concurrency63.buildReasoningReport(...args)
    const analyzeTask63 = (...args) => concurrency63.analyzeTask(...args)
    const codesOf63 = (text) => Array.from(String(text))
    const checkThat63 = (label, condition, detail = '') => {
      if (condition === true) check(label, true, true)
      else check(label + ' :: ' + String(detail).slice(0, 300), false, true)
    }

    check('[63] B2-3-P0 concurrency.mjs 可加载（导出 buildReasoningReport / analyzeTask）',
      [typeof concurrency63.buildReasoningReport, typeof concurrency63.analyzeTask], ['function', 'function'])
    check('[63] B2-3-P0 stuck.mjs 可加载（导出 installStuckWatcher / escapeStuckText）',
      [typeof stuck63.installStuckWatcher, typeof stuck63.escapeStuckText], ['function', 'function'])

    // ═══ A-22 残留：unit.files 输出截断 ═══
    {
      const ONE_HUGE = 'a/'.repeat(10000)
      const oneReport = buildReasoningReport63(ONE_HUGE)
      const oneBreakdown = oneReport.split('\n').find((line) => line.trim().startsWith('①')) ?? ''
      checkThat63('[63] A-22-1 单条 20000 码点文件名：【拆解】行 ≤ 200 码点（修前 20071）',
        codesOf63(oneBreakdown).length <= 200, 'len=' + codesOf63(oneBreakdown).length)
      checkThat63('[63] A-22-2 单条超长文件名：整份报告 ≤ 输入 × 1.5（修前 1.0264）',
        codesOf63(oneReport).length <= codesOf63(ONE_HUGE).length * 1.5,
        'out=' + codesOf63(oneReport).length + ' in=' + codesOf63(ONE_HUGE).length)

      const MANY = Array.from({ length: 400 }, (_, i) => 'dir' + i + '/file' + i + '.mjs').join('、')
      const manyReport = buildReasoningReport63(MANY)
      const manyBreakdown = manyReport.split('\n').find((line) => line.trim().startsWith('①')) ?? ''
      const writeListOf = (breakdown) => {
        const at = breakdown.indexOf('—— 写入 ')
        return at < 0 ? '' : breakdown.slice(at + '—— 写入 '.length)
      }
      const manyWriteList = writeListOf(manyBreakdown)
      checkThat63('[63] A-22-3 400 个文件名：写入列表只列前 3 个（第 4 个 dir3/file3.mjs 不出现）',
        manyWriteList.includes('dir0/file0.mjs') && !manyWriteList.includes('dir3/file3.mjs'), manyWriteList)
      checkThat63('[63] A-22-4 400 个文件名：折成「…等 400 个」（N = 全部文件数，信息不丢）',
        manyWriteList.includes('…等 400 个'), manyWriteList)
      checkThat63('[63] A-22-5 400 个文件名：【拆解】行 ≤ 400 码点（修前 7450）',
        codesOf63(manyBreakdown).length <= 400, 'len=' + codesOf63(manyBreakdown).length)

      const CONFLICT_HUGE = 'a/'.repeat(4500) + '；' + 'a/'.repeat(4500)
      const conflictReport = buildReasoningReport63(CONFLICT_HUGE)
      const longestLine = Math.max(...conflictReport.split('\n').map((line) => codesOf63(line).length))
      checkThat63('[63] A-22-6 冲突文件名有界：最长行 ≤ 400 码点（修前 9099）', longestLine <= 400, 'longest=' + longestLine)
      checkThat63('[63] A-22-7 冲突场景整份报告 ≤ 输入 × 1.5（修前 4.04×）',
        codesOf63(conflictReport).length <= codesOf63(CONFLICT_HUGE).length * 1.5,
        'out=' + codesOf63(conflictReport).length + ' in=' + codesOf63(CONFLICT_HUGE).length)

      const MANY_UNITS = Array.from({ length: 200 }, (_, i) => '（' + (i + 1) + '）改 f' + i + '.mjs').join('；')
      const manyUnitsReport = buildReasoningReport63(MANY_UNITS)
      const manyUnitsLongest = Math.max(...manyUnitsReport.split('\n').map((line) => codesOf63(line).length))
      checkThat63('[63] A-22-8 200 单元同写场景：最长行 ≤ 600 码点（修前 5286）', manyUnitsLongest <= 600, 'longest=' + manyUnitsLongest)
      checkThat63('[63] A-22-9 200 单元同写场景：整份报告 ≤ 输入 × 1.5（修前 2.08×）',
        codesOf63(manyUnitsReport).length <= codesOf63(MANY_UNITS).length * 1.5,
        'out=' + codesOf63(manyUnitsReport).length + ' in=' + codesOf63(MANY_UNITS).length)

      const NORMAL = '① 修改 lib/a.mjs 与 lib/b.mjs；② 修改 lib/c.mjs'
      const normalReport = buildReasoningReport63(NORMAL)
      checkThat63('[63] A-22-10 不误伤：≤ 3 个文件时逐个列出且无「…等」',
        normalReport.includes('lib/a.mjs') && normalReport.includes('lib/b.mjs') && !normalReport.includes('…等'),
        normalReport.split('\n').find((l) => l.trim().startsWith('①')) ?? '')

      const analysisMany = analyzeTask63(MANY)
      check('[63] A-22-11 analyzeTask 仍返回全部 400 个文件（截断只在渲染层，不动决策数据）', analysisMany.files.length, 400)
      check('[63] A-22-12 analyzeTask 的单条文件名仍是原文全长（不被截断污染）', analyzeTask63(ONE_HUGE).units[0].files[0].length, 20000)
    }

    // ═══ 断言选形：「输出 ≤ 输入 × 1.5」形状无关口径 ═══
    {
      const SHAPES = [
        { name: '单条尾斜杠 token', task: 'a/'.repeat(10000) },
        { name: '单条目录前缀 token', task: 'src/components/'.repeat(1300).slice(0, 20000) },
        { name: '单条无分隔符长串', task: 'x'.repeat(20000) },
        { name: '尾斜杠 token + 末尾 !（旧断言形状）', task: 'a/'.repeat(51200) + '!' },
        { name: '尾斜杠 token 无 !（旧断言的盲区形状）', task: 'a/'.repeat(51200) },
        { name: '两单元同写超长文件（冲突）', task: 'a/'.repeat(4500) + '；' + 'a/'.repeat(4500) },
        { name: '三单元各写超长文件', task: 'a/'.repeat(3000) + '；' + 'b/'.repeat(3000) + '；' + 'c/'.repeat(3000) },
        { name: '编号列表 200 项', task: Array.from({ length: 200 }, (_, i) => (i + 1) + '. 改 f' + i + '.mjs').join('\n') },
        { name: '圆括号标记 200 项', task: Array.from({ length: 200 }, (_, i) => '（' + (i + 1) + '）改 f' + i + '.mjs').join('；') },
        { name: '分号重复（无文件）', task: 'a；'.repeat(10000) },
        { name: '顿号重复（无文件）', task: 'a、'.repeat(5000) },
        { name: '真实多 lane 任务', task: '① 修改 lib/concurrency.mjs 与 test.mjs；② 修改 README.md 与 docs/；③ 修改 lib/gate.mjs' },
        { name: '真实单句任务', task: '帮我看看这个函数' },
      ]
      // 口径：大输入（≥1000 码点）→ 输出 ≤ 输入 × 1.5；小输入 → 输出 ≤ 1200 码点绝对上限。
      const FIXED_OVERHEAD_FLOOR = 1000
      const ABSOLUTE_OUTPUT_CAP = 1200
      const rows = []
      for (const shape of SHAPES) {
        const report = buildReasoningReport63(shape.task)
        const inLen = codesOf63(shape.task).length
        const outLen = codesOf63(report).length
        const ratio = outLen / inLen
        rows.push({ name: shape.name, inLen, outLen, ratio })
        if (inLen >= FIXED_OVERHEAD_FLOOR) {
          checkThat63('[63] [选形] 大输入 输出 ≤ 输入 × 1.5：' + shape.name,
            outLen <= inLen * 1.5, 'ratio=' + ratio.toFixed(4) + ' in=' + inLen + ' out=' + outLen)
        } else {
          checkThat63('[63] [选形] 小输入 输出 ≤ ' + ABSOLUTE_OUTPUT_CAP + ' 码点绝对上限：' + shape.name,
            outLen <= ABSOLUTE_OUTPUT_CAP, 'out=' + outLen + ' in=' + inLen)
        }
      }
      const atCap = SHAPES.filter((shape) => {
        const len = codesOf63(shape.task).length
        return len >= 19000 && len <= 20001
      })
      for (const shape of atCap) {
        const report = buildReasoningReport63(shape.task)
        const inLen = codesOf63(shape.task).length
        const outLen = codesOf63(report).length
        checkThat63('[63] [选形] 20KB 输入 输出 ≤ 输入 × 1.02：' + shape.name,
          outLen <= inLen * 1.02, 'ratio=' + (outLen / inLen).toFixed(4))
      }
      const withBang = rows.find((row) => row.name.includes('末尾 !'))
      const withoutBang = rows.find((row) => row.name.includes('无 !'))
      checkThat63('[63] [选形] 同一输入加/不加末尾 ! 的输出体积同量级（旧断言撕裂：531 vs 102928）',
        Math.abs(withBang.ratio - withoutBang.ratio) < 0.5,
        'with!=' + withBang.ratio.toFixed(4) + ' without!=' + withoutBang.ratio.toFixed(4))
      const bigRows = rows.filter((row) => row.inLen >= FIXED_OVERHEAD_FLOOR)
      const worst = bigRows.reduce((a, b) => (a.ratio >= b.ratio ? a : b))
      checkThat63('[63] [选形] 全 ' + bigRows.length + ' 个大输入形状最坏放大比 < 1.5', worst.ratio < 1.5,
        'worst=' + worst.name + ' ' + worst.ratio.toFixed(4))
      checkThat63('[63] [选形] 小输入形状输出同样有界（全部 ≤ 1200 码点）',
        rows.filter((row) => row.inLen < FIXED_OVERHEAD_FLOOR).every((row) => row.outLen <= ABSOLUTE_OUTPUT_CAP),
        JSON.stringify(rows.filter((row) => row.inLen < FIXED_OVERHEAD_FLOOR)))
    }

    // ═══ A-27：installStuckWatcher 幂等 ═══
    {
      const installStuckWatcher63 = stuck63.installStuckWatcher
      const stuckWatcherStats63 = stuck63.stuckWatcherStats
      const makeHarness63 = () => {
        const listeners = new Map()
        const warns = []
        const cleared = []
        const offCalls = []
        const timers = []
        let clock = 0
        let nextTimer = 1
        const ctx = {
          on(event, fn) {
            if (!listeners.has(event)) listeners.set(event, [])
            listeners.get(event).push(fn)
            return () => {
              offCalls.push(event)
              const list = listeners.get(event)
              const index = list.indexOf(fn)
              if (index >= 0) list.splice(index, 1)
            }
          },
          get() { return undefined },
          logger: { warn: (...args) => warns.push(args.join(' ')), debug: () => {} },
        }
        const config = {
          now: () => clock,
          setInterval: (fn, ms) => { const timer = { fn, ms, id: 'timer-' + nextTimer++ }; timers.push(timer); return timer.id },
          clearInterval: (id) => { cleared.push(id) },
        }
        return {
          ctx, config, warns, cleared, offCalls, timers,
          advance: (delta) => { clock += delta },
          emit: (event, ...payload) => { for (const fn of listeners.get(event) ?? []) fn(...payload) },
          get listenerCounts() { return Object.fromEntries([...listeners].map(([event, fns]) => [event, fns.length])) },
          tickAll: () => { for (const timer of timers) timer.fn() },
        }
      }

      {
        const h = makeHarness63()
        const d1 = installStuckWatcher63(h.ctx, { ...h.config })
        const d2 = installStuckWatcher63(h.ctx, { ...h.config })
        check('[63] A-27-1 重复 install 后只保留 1 个活跃 timer（修前 2 个）', h.timers.length - h.cleared.length, 1)
        check('[63] A-27-2 重复 install 会 clearInterval 掉旧 timer（修前从不清理）', h.cleared.length, 1)
        d1(); d2()
      }
      {
        const h = makeHarness63()
        const d1 = installStuckWatcher63(h.ctx, { ...h.config })
        const d2 = installStuckWatcher63(h.ctx, { ...h.config })
        check('[63] A-27-3 重复 install 后 session/event 监听仍 = 1（修前 2）', h.listenerCounts['session/event'], 1)
        check('[63] A-27-4 重复 install 后 subagent/start 监听仍 = 1（修前 2）', h.listenerCounts['subagent/start'], 1)
        check('[63] A-27-5 重复 install 后 subagent/end 监听仍 = 1（修前 2）', h.listenerCounts['subagent/end'], 1)
        d1(); d2()
      }
      {
        const h = makeHarness63()
        installStuckWatcher63(h.ctx, { ...h.config })
        installStuckWatcher63(h.ctx, { ...h.config })
        h.emit('subagent/start', { runId: 'r1', parentSessionId: 's', name: 'lane-a' })
        h.advance(10 * 60 * 1000)
        h.tickAll()
        check('[63] A-27-6 重复 install 后单轮检查只提示 1 次（修前 2 次）', h.warns.length, 1)
      }
      {
        const h = makeHarness63()
        const dispose = installStuckWatcher63(h.ctx, { ...h.config })
        dispose(); dispose(); dispose()
        check('[63] A-27-7 dispose 幂等：clearInterval 只调 1 次', h.cleared.length, 1)
        check('[63] A-27-8 dispose 幂等：off 只调 3 次（start / end / session-event 各一次）', h.offCalls.length, 3)
      }
      {
        const h = makeHarness63()
        installStuckWatcher63(h.ctx, { ...h.config })
        h.emit('subagent/start', { runId: 'r-old', parentSessionId: 's' })
        check('[63] A-27-9 前置：旧 watcher 记录了 1 条 run', stuckWatcherStats63(h.ctx).runs, 1)
        installStuckWatcher63(h.ctx, { ...h.config })
        check('[63] A-27-10 重复 install 后旧记录已清空（不留无主记录）', stuckWatcherStats63(h.ctx).runs, 0)
      }
      {
        const h = makeHarness63()
        installStuckWatcher63(h.ctx, { ...h.config })
        installStuckWatcher63(h.ctx, { ...h.config, enabled: false })
        check('[63] A-27-11 enabled:false 重装会停掉旧 watcher（cleared=1）', h.cleared.length, 1)
        check('[63] A-27-12 enabled:false 重装不注册新 timer（timers 仍 1 个）', h.timers.length, 1)
        h.emit('subagent/start', { runId: 'r-x', parentSessionId: 's' })
        h.advance(60 * 60 * 1000)
        h.tickAll()
        check('[63] A-27-13 enabled:false 重装后不再产生任何提示', h.warns.length, 0)
      }
      {
        const h = makeHarness63()
        const dispose = installStuckWatcher63(h.ctx, { ...h.config })
        check('[63] A-27-14 正常路径：单次 install 只起 1 个 timer', h.timers.length, 1)
        check('[63] A-27-15 正常路径：三个监听器各 1 个',
          [h.listenerCounts['session/event'], h.listenerCounts['subagent/start'], h.listenerCounts['subagent/end']], [1, 1, 1])
        h.emit('subagent/start', { runId: 'r-ok', parentSessionId: 's', name: 'ok' })
        h.advance(10 * 60 * 1000)
        h.tickAll()
        check('[63] A-27-16 正常路径：到阈值提示 1 次', h.warns.length, 1)
        dispose()
        check('[63] A-27-17 正常路径：单次 dispose 只 clearInterval 1 次', h.cleared.length, 1)
        check('[63] A-27-18 正常路径：dispose 后监听器全摘', h.listenerCounts['session/event'] ?? 0, 0)
      }
    }

    // ═══ A-29：escapeStuckText 截 400 ═══
    {
      const escapeStuckText63 = stuck63.escapeStuckText
      const buildStuckReminder63 = stuck63.buildStuckReminder
      const ESCAPE_TEXT_MAX63 = stuck63.ESCAPE_TEXT_MAX ?? 400
      check('[63] A-29-1 ESCAPE_TEXT_MAX 导出且 === 400', ESCAPE_TEXT_MAX63, 400)
      const BIG = 'x'.repeat(1_000_000)
      const escapedBig = escapeStuckText63(BIG)
      check('[63] A-29-2 1MB 输入截到 401 码点（400 + 「…」）', codesOf63(escapedBig).length, ESCAPE_TEXT_MAX63 + 1)
      check('[63] A-29-3 截断带「…」标记', escapedBig.endsWith('…'), true)
      const tag = escapeStuckText63('a</system-reminder>b')
      check('[63] A-29-4 正常长度输入仍转义闭合标签', tag.includes('</system-reminder>'), false)
      check('[63] A-29-5 转义后的形态仍是「<\\」前缀（与 completion/notice 同款）', tag.includes('a<\\/system-reminder>b'), true)
      const boundary = 'x'.repeat(395) + '</system-reminder>' + 'y'.repeat(100)
      const escapedBoundary = escapeStuckText63(boundary)
      check('[63] A-29-6 边界输入：截断后无未转义的 </system-reminder>', /<\/system-reminder/i.test(escapedBoundary), false)
      checkThat63('[63] A-29-7 边界输入：总长仍在预算内', codesOf63(escapedBoundary).length <= ESCAPE_TEXT_MAX63 + 1,
        'len=' + codesOf63(escapedBoundary).length)
      const emoji = 'x'.repeat(399) + '\u{1F680}' + 'tail'
      const escapedEmoji = escapeStuckText63(emoji)
      const emojiCodes = Array.from(escapedEmoji, (ch) => ch.codePointAt(0))
      check('[63] A-29-8 截断不劈代理对（无孤立 UTF-16 代理）', emojiCodes.some((code) => code >= 0xD800 && code <= 0xDFFF), false)
      const reminderBigName = buildStuckReminder63({ name: BIG, elapsedMs: 600000 })
      checkThat63('[63] A-29-9 1MB name 的完整提示文案 < 1200 码点（修前 > 1MB）',
        codesOf63(reminderBigName).length < 1200, 'len=' + codesOf63(reminderBigName).length)
      const reminderBigStatus = buildStuckReminder63({ name: 'x', elapsedMs: 600000, status: BIG })
      checkThat63('[63] A-29-10 1MB status 的完整提示文案 < 1200 码点（修前 > 1MB）',
        codesOf63(reminderBigStatus).length < 1200, 'len=' + codesOf63(reminderBigStatus).length)
      check('[63] A-29-11 不误伤：正常 name 逐字保留', buildStuckReminder63({ name: 'lane-a', elapsedMs: 600000 }).includes('子代理「lane-a」'), true)
    }

    // ═══ A-17：report.mjs 静态 import（DSC-10 全域纪律）═══
    {
      const codeOf63 = (relative) => fs63.readFileSync(new URL('./' + relative, PLUGIN_URL), 'utf8')
        .split('\n')
        .filter((line) => {
          const trimmed = line.trim()
          return !trimmed.startsWith('*') && !trimmed.startsWith('//') && !trimmed.startsWith('/*')
        })
        .join('\n')
      const reportCode = codeOf63('lib/report.mjs')
      check('[63] A-17-1 report.mjs 用静态 import 取 concurrency.mjs',
        /^import \{[^}]*\} from '\.\/concurrency\.mjs'/m.test(reportCode), true)
      check('[63] A-17-2 report.mjs 不再有模块级 await import', /await\s+import\s*\(/.test(reportCode), false)
      const offenders = ['completion.mjs', 'concurrency.mjs', 'dispatch-gate.mjs', 'gate.mjs', 'index.js', 'inject.mjs',
        'messages.mjs', 'notice.mjs', 'projection.mjs', 'report.mjs', 'route.mjs', 'services.mjs',
        'stuck.mjs', 'todo-gate.mjs', 'tools.mjs']
        .filter((file) => /^\s*(?:const|let|var)\s+.*=\s*await\s+import\(/m.test(codeOf63('lib/' + file)))
      check('[63] A-17-3 lib/ 全域无模块级 await import（DSC-10 全域纪律）', offenders, [])
      check('[63] A-17-4 concurrency.mjs 是零依赖叶子（不 import 任何本地模块 → 与 report.mjs 不可能成环）',
        /from '\.\//.test(codeOf63('lib/concurrency.mjs')), false)
      check('[63] A-17-5 messages.mjs 是零依赖叶子', /from '\.\//.test(codeOf63('lib/messages.mjs')), false)
      const reportExports = Object.keys(await import('../lib/report.mjs')).sort()
      check('[63] A-17-6 report.mjs 可加载且导出两个组装点（静态 import 不破坏模块图）',
        reportExports, ['buildConcurrencyReport', 'buildReasoningConcurrencyReport'])
    }

    // ═══ W7：package.json（版本 + files[] + engines）【变更 2026-11-29 63-合并 M3：1.4.3 → 合并包首发；
    // 【变更 2026-11-30 仓库整理】全仓版本统一 1.0.0（清除 2.0.x 表述），W7-1 断言同步改向】═══
    {
      const pkg = JSON.parse(fs63.readFileSync(new URL('./package.json', PLUGIN_URL), 'utf8'))
      check('[63] W7-1 版本号统一为 1.0.0（仓库整理：清除 2.0.x 表述）【变更 2026-11-30 仓库整理】', pkg.version, '1.0.0')
      check('[63] W7-2 files[] 收录 cordis.patch.yml（A-15：patch 必须随包）', pkg.files.includes('cordis.patch.yml'), true)
      check('[63] W7-3 files[] 仍收录 lib 与 client.js（既有交付面不缩水）',
        ['lib', 'client.js'].every((entry) => pkg.files.includes(entry)), true)
      check('[63] W7-4 engines.node 下界仍 >=24.9.0', pkg.engines.node, '>=24.9.0')
      check('[63] W7-5 engines.dsh 用「-0」下界（否则 0.2.2-rc.3 这类 prerelease 被排除）', pkg.engines.dsh, '>=0.2.2-0 <0.3.0')
      check('[63] W7-6 engines.dsh 与 peerDependencies 的 @deepseek-ai/dsh 区间一致',
        pkg.peerDependencies['@deepseek-ai/dsh'], pkg.engines.dsh)
      check('[63] W7-7 A-15 选定「补 files[]」而非「改断言文案」：patch 文件真实存在',
        fs63.readFileSync(new URL('./cordis.patch.yml', PLUGIN_URL), 'utf8').includes('id: subagent-route-badge'), true) // 【变更 M3】条目 id 保持 subagent-route-badge
    }
  }
}
/** 原 test.mjs 行 9418-9749（332 行）。 */
export async function part39() {
  // ══════════════════════════════════════════════════════════════════════════
  // [64] 【B2-4】确认卡文案深化（批次 2）—— 评定区人话化 / 选项描述本任务化 /
  //      劝退项规模理由 / 超长任务名截断+硬预算 / 素材同源 / 病态输入有界，共 44 条。
  //
  // 来源：36-批次2/B2-4/断言草稿.mjs（自跑 44/0）。草稿本就 check(label, actual, expected)，
  //   本段原样搬入（会话内 harness 自带；偏好层 DSH_SUBROUTE_HOME 重定向在 try/finally 里收尾）。
  //   ⚠ A2/A5/B1/B5 标「前端」者实为「素材存在性前置证明」（先证 facts/analyzeTask 里有素材，
  //     再断言文案用了它），不依赖 client.js 渲染 → 归入本服务端套件，未拆去 test-client.mjs。
  // ══════════════════════════════════════════════════════════════════════════
  sectionMark('[64] 【B2-4】确认卡文案深化：评定人话化 / 选项本任务化 / 劝退规模理由 / 素材同源 / 病态有界')
  {
    const fs64 = await import('node:fs')
    const os64 = await import('node:os')
    const path64 = await import('node:path')
    const savedSubrouteHome64 = process.env.DSH_SUBROUTE_HOME
    const sectionHome64 = fs64.mkdtempSync(path64.join(os64.tmpdir(), 'b2-4-suitesec-'))
    process.env.DSH_SUBROUTE_HOME = sectionHome64

    const makeCtx64 = (asked) => {
      const defs = []
      const target = {
        get(service) {
          if (service === 'sessionProjections') return { async register() { return { stateOf: () => [{ provider: 'magpie', model: 'zhipu/glm-5.3-flash' }], async dispose() {} } } }
          if (service === 'settings') return { describe: () => [{ ns: 'subagent-route-badge', value: null }] }
          if (service === 'agentTeams') return { isEnabled: () => true }
          if (service === 'tools') return { view: () => ({ visible: new Map(), knownNames: new Set() }), definitions: () => [] }
          if (service === 'llm') return { listProviders: () => [{ id: 'magpie', models: [{}] }] }
          if (service === 'userQuestions') {
            return {
              async ask(request) {
                asked.push(request)
                const question = request.questions[0]
                return { answers: [{ id: question.id, selected: [question.options[0].label] }] }
              },
            }
          }
          return undefined
        },
        on() {},
        effect(fn) { const cleanup = fn(); return () => { if (typeof cleanup === 'function') cleanup() } },
        logger: { warn() {}, debug() {} },
        tools: { register(definition) { defs.push(definition); return () => {} } },
      }
      return { ctx: target, defs }
    }
    const fakeAgent64 = () => ({
      options: {},
      session: { id: 'b2-4-' + Math.random().toString(36).slice(2), requestHeader: () => undefined },
    })
    const captureCard64 = async (task) => {
      const asked = []
      const harness = makeCtx64(asked)
      apply(harness.ctx)
      const tool = harness.defs.find((definition) => definition.name === 'suggest_concurrency')
      if (tool === undefined) throw new Error('suggest_concurrency 未注册')
      await tool.execute({ task }, { agent: fakeAgent64() })
      const question = asked[0]?.questions?.[0]
      if (question === undefined) throw new Error('未发出确认卡')
      return question
    }
    const parseDetail64 = (detail) => {
      const lines = String(detail).split('\n').map((str) => str.trim()).filter((str) => str !== '')
      const headline = (lines[0] ?? '').replace(/^\*\*/, '').replace(/\*\*$/, '')
      const items = lines.slice(1).filter((str) => str.startsWith('- ')).map((str) => str.slice(2))
      return { headline, items, all: [headline, ...items] }
    }
    const itemOf64 = (card, prefix) => card.items.find((str) => str.startsWith(prefix)) ?? ''
    const descOf64 = (question, includes) => question.options.find((option) => option.label.includes(includes))?.description ?? ''
    const len64 = (text) => Array.from(String(text)).length
    // 从 detail 的「- 拆解：①…②…③…（…共 N 个）」行解析完整单元文本。
    const breakdownUnitsOf64 = (detail) => {
      const line = String(detail).split('\n').map((str) => str.trim()).find((str) => str.startsWith('- 拆解：'))
      if (line === undefined) return []
      const body = line.replace(/^- 拆解：/u, '').replace(/\s*…共 \d+ 个\s*$/u, '')
      const parts = body.match(/[①②③④⑤⑥⑦⑧⑨⑩][^①②③④⑤⑥⑦⑧⑨⑩]*/gu) ?? []
      return parts.map((part) => part.slice(1).trim())
    }

    const PARALLEL_TASK64 = '审查这 8 个模块的架构设计，每个都要深度分析'
    const SERIAL_TASK64 = '先分析架构问题，然后重构核心模块'
    const SINGLE_LOW_TASK64 = '帮我看看这个函数'
    const SINGLE_DEEP_TASK64 = '深度分析这个函数的性能瓶颈'
    const UNIT_PARALLEL_TASK64 = '① 修改 lib/a.mjs 的 parse；② 修改 lib/b.mjs 的 format；③ 修改 lib/c.mjs 的 load'
    const CONFLICT_TASK64 = '① 修改 lib/shared.mjs 里的 parse 函数；② 修改 lib/shared.mjs 里的 format 函数'
    const LONG_NAME_TASK64 = '请把项目里那份特别长的变更说明第 3 节到第 9 节重新组织一下顺序，并在末尾补一段摘要说明'
    const LONG_HEAD64 = '把项目里那份特别长的变更说明第 3 节到第 9 节重新组织一下顺序'
    const LOW_TASK64 = '21 项审计'

    try {
      const parallel = await captureCard64(PARALLEL_TASK64)
      const serial = await captureCard64(SERIAL_TASK64)
      const singleLow = await captureCard64(SINGLE_LOW_TASK64)
      const singleDeep = await captureCard64(SINGLE_DEEP_TASK64)
      const unitParallel = await captureCard64(UNIT_PARALLEL_TASK64)
      const conflict = await captureCard64(CONFLICT_TASK64)
      const longName = await captureCard64(LONG_NAME_TASK64)
      const low = await captureCard64(LOW_TASK64)

      // ═══ A 评定区人话化 ═══
      {
        const card = parseDetail64(parallel.detail)
        check('[64] A1 首行仍是「**评定：…**」（冻结形态不回退）', parallel.detail.startsWith('**评定：'), true)
        const scored = scoreTask(PARALLEL_TASK64)
        const deepFact = scored.verdict.facts.find((fact) => fact.code === 'tier.deep')
        const nature = (deepFact?.words ?? []).filter((word) => /[\u3400-\u9fff]/u.test(word)).slice(0, 2).join('·')
        check('[64] A2 前端：facts 里有中文命中词（性质素材来源）', nature.length > 0, true)
        const judgeBlock = [card.headline, card.items[0] ?? '', card.items[1] ?? ''].join(' | ')
        check('[64] A3 评定区含本任务性质括注（素材 = facts 命中词）', judgeBlock.includes(nature), true)
        // 【人话化变更 2026-11-26】结论行不再写「四维标签 → 推荐深度档×4」，
        // 改成一句普通话（结论：…（任务性质））；推荐（几路/哪个模型）在评定行与「模型：」段。
        check('[64] A4 结论行 = 一句人话 + 任务性质括注', /^结论：.+（.+）$/u.test(itemOf64(card, '结论：')), true)
        const scaleFact = scored.verdict.facts.find((fact) => fact.code === 'mode.parallel.scale')
        check('[64] A5 前端：facts 里有规模事实', scaleFact?.subtasks, 8)
        // 【人话化变更】「规模 8 项可独立摊派」→「8 件事能分开做」（数字仍取自 facts）
        check('[64] A6 理由行含 facts 的规模数字（同源取材、说人话）',
          itemOf64(card, '理由：').includes(String(scaleFact.subtasks)) && itemOf64(card, '理由：').includes('件事'), true)
        const serialCard = parseDetail64(serial.detail)
        const dependentFact = scoreTask(SERIAL_TASK64).verdict.facts.find((fact) => fact.code === 'mode.serial.dependent')
        check('[64] A7 串行卡理由行点名 facts 命中词（『然后』）', itemOf64(serialCard, '理由：').includes(dependentFact.words[0]), true)
        // 【人话化变更】「推荐串行」→ 结论行说清「有先后顺序」
        check('[64] A8 串行卡结论行说清先后（与建议 mode 同源）', itemOf64(serialCard, '结论：').includes('先后'), true)
      }

      // ═══ B 选项描述短句化 + 完整拆解上移 detail（2026-11-26 用户两次点名修复）═══
      {
        const recDesc = descOf64(unitParallel, '并发')
        check('[64] B1 前端：该任务确实拆出 3 个显式单元',
          analyzeTask(UNIT_PARALLEL_TASK64).units.filter((unit) => !unit.synthetic).length, 3)
        check('[64] B2 并发推荐项描述为短句（≤30 字 → GUI 不截断）', len64(recDesc) <= 30, true)
        check('[64] B2b 选项描述不再塞整段「本任务拆解：」（截断根因移出选项）', recDesc.includes('本任务拆解'), false)
        const unitDetail = parseDetail64(unitParallel.detail)
        const breakdown = breakdownUnitsOf64(unitParallel.detail)
        check('[64] B3 detail「拆解：」行含 ①②③ 三个单元标号',
          ['①', '②', '③'].every((mark) => itemOf64(unitDetail, '拆解：').includes(mark)), true)
        const units = analyzeTask(UNIT_PARALLEL_TASK64).units.filter((unit) => !unit.synthetic)
        // 【截断病修复 2026-11-26】拆解行由「完整单元文本」改为「单元标题」：
        //   卡片给人看的是**标题**（≤10 字宽），全文留在工具返回的报告通道（模型读）。
        const titleWidth64 = (text) => Array.from(String(text)).reduce((sum, ch) => sum + (ch.codePointAt(0) > 0xff ? 2 : 1), 0)
        check('[64] B5 detail「拆解：」行解析出 3 段单元标题', breakdown.length, 3)
        check('[64] B6a 每段标题 ≤10 字宽（汉字 2 列 / 英文 1 列 → 20 列）',
          breakdown.filter((text) => titleWidth64(text) > 20), [])
        check('[64] B6b 标题不是单元全文（标题化生效，长句退回标题）',
          breakdown.filter((text) => units.some((unit) => String(unit.text ?? '') === text)), [])
        check('[64] B6c 标题无省略号（不切字符）',
          breakdown.filter((text) => text.includes('…')), [])
        // 完整单元文本仍在**报告通道**（「【拆解】按可独立执行的单元列出」小节逐字列出）
        const report64 = buildReasoningReport(UNIT_PARALLEL_TASK64)
        check('[64] B6d 完整单元文本仍在报告通道（卡片省字 ≠ 信息丢失）',
          units.filter((unit) => !report64.includes(String(unit.text ?? ''))), [])
        // 【人话化变更】「各写自己的文件，互不重叠」→「各改各的文件，不重叠」
        check('[64] B7 parallel 通道适配句说写入范围（不写功能介绍）', recDesc.includes('各改各的文件'), true)
        const fallbackDesc = descOf64(parallel, '并发')
        check('[64] B8 无显式单元 → 选项写「N 件事同时做」且非空',
          fallbackDesc.includes('8 件事同时做') && fallbackDesc.length > 0, true)
        // 【人话化变更】不再出现 writeScopes 这种标识符 → 「派发前我补上」
        check('[64] B9 回退文案仍写适配理由（文件没说清 → 派发前我补上）', fallbackDesc.includes('派发前我补上'), true)
        // 【人话化变更】串行推荐项 label「按建议执行：串行（按序执行）（推荐）」→「…一件一件做（推荐）」
        const conflictCardRec = descOf64(conflict, '一件一件做（推荐）')
        const conflictUnit = parseDetail64(conflict.detail)
        check('[64] B10 串行卡：选项短句（≤30）+ detail 拆解行引用两个冲突单元',
          conflictCardRec.length <= 30 && ['①', '②'].every((mark) => itemOf64(conflictUnit, '拆解：').includes(mark)), true)
      }

      // ═══ C 劝退项规模理由 ═══
      {
        // 【人话化变更 2026-11-26】劝退项文案全部换成大白话（见 scaleNoteOf 注释）。
        const noneDesc = descOf64(parallel, '不用助手')
        check('[64] C1 parallel 劝退项写规模理由（8 件事要分 2 批）',
          noneDesc.includes('8 件事') && noneDesc.includes('2 批'), true)
        check('[64] C2 parallel 劝退项仍写「我自己做」（冻结文案锚点）', noneDesc.includes('我自己做'), true)
        const lowRec = singleLow.options[0]
        check('[64] C3 single 低四维劝退项写「拆不出能分开的活」', lowRec.description.includes('拆不出能分开的活'), true)
        check('[64] C4 single 低四维劝退项仍写省事（[57] C5 锚点）', lowRec.description.includes('我自己做更省事'), true)
        const deepRec = singleDeep.options[0]
        check('[64] C5 single 难度任务劝退项仍写「派助手反而更慢」（[57] C6 锚点）', deepRec.description.includes('派助手反而更慢'), true)
        check('[64] C6 single 难度任务劝退项含规模理由', deepRec.description.includes('拆不出能分开的活'), true)
        const singleFile = await captureCard64('修改 lib/shared.mjs 里的 parse 函数')
        check('[64] C7 单文件任务劝退项写「就一个文件，改起来快」', singleFile.options[0].description.includes('就一个文件'), true)
        check('[64] C8 21 项审计劝退项写批次理由（21 件事要分 3 批）',
          descOf64(low, '不用助手').includes('21 件事') && descOf64(low, '不用助手').includes('3 批'), true)
      }

      // ═══ D 超长任务名截断 + 卡片硬预算 ═══
      {
        const card = parseDetail64(longName.detail)
        check('[64] D1 每段 ≤ 30 字（含长任务名截断；detail「拆解：」行例外）',
          card.all.filter((segment) => !segment.startsWith('拆解：')).filter((segment) => len64(segment) > 30), [])
        // 【截断病修复 2026-11-26】旧断言「性质切片带省略号」= 把句子砍半句，正是用户
        // 点名的「截断病」。现改为：超长任务名的性质由**领域词改写**成短标签（不砍句子）。
        check('[64] D2 超长任务名 → 性质改写成短标签（领域词，无省略号）',
          card.all.filter((segment) => segment.includes('…')), [])
        check('[64] D2a 超长任务名 → 性质标签是改写句（文档·变更），不是半句原文',
          itemOf64(card, '结论：'), '结论：一体的活，拆不出第二件（文档·变更）')
        check('[64] D2b 超长任务首句不整段回显（截断生效）', card.all.every((segment) => !segment.includes(LONG_HEAD64)), true)
        const tooLong = [parallel, serial, singleLow, singleDeep, unitParallel, conflict, longName, low]
          .map((question) => question.detail.length)
          .filter((length) => length >= 400)
        check('[64] D3 八种任务的 detail 均 < 400 字', tooLong, [])
        const untagged = [parallel, serial, unitParallel, conflict, longName]
          .flatMap((question) => parseDetail64(question.detail).items)
          .filter((item) => !item.includes('：'))
        check('[64] D4 每个列表项都有「：」标签', untagged, [])
        // D5/D6/D7：偏好=3 场景（工作区层偏好），DSH_SUBROUTE_HOME 临时切到 prefHome
        {
          const prefHome = fs64.mkdtempSync(path64.join(os64.tmpdir(), 'b2-4-pref-'))
          const ws = fs64.mkdtempSync(path64.join(os64.tmpdir(), 'b2-4-ws-'))
          fs64.mkdirSync(path64.join(prefHome, '.dsh'), { recursive: true })
          fs64.mkdirSync(path64.join(ws, '.dsh'), { recursive: true })
          fs64.writeFileSync(path64.join(ws, '.dsh', 'subroute.json'), JSON.stringify({ concurrency: 3, updatedAt: 't' }))
          process.env.DSH_SUBROUTE_HOME = prefHome
          try {
            const asked = []
            const harness = makeCtx64(asked)
            apply(harness.ctx)
            const tool = harness.defs.find((definition) => definition.name === 'suggest_concurrency')
            await tool.execute({ task: PARALLEL_TASK64 }, { agent: { session: { id: 'b24-pref' }, cwd: ws } })
            const prefCard = parseDetail64(asked[0].questions[0].detail)
            // 【人话化变更】评定行「评定：并发 3 路（min…）」→「评定：建议 3 路同时做（按你上次选的）」
            check('[64] D5 偏好=3 时评定行以「评定：建议 3 路同时做」开头', prefCard.headline.startsWith('评定：建议 3 路同时做'), true)
            check('[64] D6 偏好=3 时评定行标注来源、结论行仍带任务性质括注',
              prefCard.headline.includes('按你上次选的') && /（.+）$/u.test(itemOf64(prefCard, '结论：')), true)
            const tierOptions = asked[0].questions[0].options.filter((option) => option.label.startsWith('改为并发'))
            check('[64] D7 偏好三档：三档都在（2/3/4 路）', tierOptions.length, 3)
            // 【人话化变更】「本任务 8 个单元」→「本任务 8 件事」
            check('[64] D7b 偏好三档：每档描述都带本任务短注（本任务 8 件事）',
              tierOptions.filter((option) => !option.description.includes('本任务 8 件事')), [])
            const tools64 = await import('../lib/tools.mjs')
            const tierDirect = tools64.concurrencyTierOptions(2, 4, 3, '', '本任务 8 件事')
            check('[64] D7c concurrencyTierOptions 可选第 5 参（本任务短注）不破坏旧 4 参调用',
              [tierDirect.map((tier) => tier.concurrency), tierDirect.every((tier) => tier.description.includes('本任务 8 件事'))],
              [[2, 3, 4], true])
          } finally {
            process.env.DSH_SUBROUTE_HOME = sectionHome64
            try { fs64.rmSync(prefHome, { recursive: true, force: true }) } catch { /* 清理失败无害 */ }
            try { fs64.rmSync(ws, { recursive: true, force: true }) } catch { /* 清理失败无害 */ }
          }
        }
      }

      // ═══ E 素材与 resolveReasoning 同源 ═══
      {
        const again = await captureCard64(PARALLEL_TASK64)
        check('[64] E1 同一任务两次抓卡 detail 逐字一致', again.detail === parallel.detail, true)
        const brief = buildReasoningBrief(PARALLEL_TASK64)
        const card = parseDetail64(parallel.detail)
        check('[64] E2 瓶颈段 = brief.bottleneckBrief（同一次分析）', itemOf64(card, '瓶颈：'), '瓶颈：' + brief.bottleneckBrief)
        check('[64] E3 判据段 = brief.basisBrief（同一次分析）', itemOf64(card, '判据：'), '判据：' + brief.basisBrief)
        const tools64b = await import('../lib/tools.mjs')
        const syntheticVerdict = {
          mode: 'parallel', concurrency: 3, concurrencyRange: { min: 2, max: 3 }, batches: 1,
          efficiency: 'high', efficiencyGain: 2.5, modelTier: 'standard', writeRisk: 'low', facts: [],
        }
        const syntheticDimensions = {
          parallel: { level: 'high' }, dependent: { level: 'low' }, deep: { level: 'medium' }, scale: { count: 3 },
        }
        const syntheticAsked = []
        const syntheticCtx = { get: (service) => (service === 'userQuestions' ? { async ask(request) { syntheticAsked.push(request); const question = request.questions[0]; return { answers: [{ id: question.id, selected: [question.options[0].label] }] } } } : undefined) }
        await tools64b.askUserToConfirmConcurrency(syntheticCtx, { session: { id: 'b24-synthetic' } }, syntheticVerdict, syntheticDimensions)
        const syntheticOptions = syntheticAsked[0].questions[0].options
        // 【人话化变更 2026-11-26】任务为空时的回退文案同步人话化（结构/顺序未变）
        check('[64] E4 任务为空 → 选项描述逐字回退（仍不打「本任务拆解」）',
          syntheticOptions.map((option) => option.description),
          ['按上面的建议执行', '一件一件做，不分批', '任务不大时，我自己做更省事'])
        check('[64] E5 任务为空 → 选项 label/顺序仍是冻结三项（文案已人话化）',
          syntheticOptions.map((option) => option.label),
          ['按建议执行：并发 3 路（推荐）', '一件件做，不并发', '不用助手，我直接做'])
        check('[64] E6 任务为空 → detail 不含「理由：」（没有素材就不编）',
          syntheticAsked[0].questions[0].detail.includes('理由：'), false)
      }

      // ═══ F 病态输入有界 ═══
      {
        const manyUnits = ('① 修改 lib/a.mjs 的 parse；② 修改 lib/b.mjs 的 format；\n').repeat(60)
        const manyCard = await captureCard64(manyUnits)
        const manyDesc = descOf64(manyCard, '一件一件做（推荐）')
        check('[64] F1 病态输入：选项描述 ≤ 200 字（标号串有界）', len64(manyDesc) <= 200, true)
        const manyDetail = parseDetail64(manyCard.detail)
        check('[64] F2 病态输入：每段 ≤ 30 字（detail 不被撑爆；「拆解：」行例外且带 …共 N 个 上界）',
          manyDetail.all.filter((segment) => !segment.startsWith('拆解：')).filter((segment) => len64(segment) > 30), [])
        check('[64] F3 病态输入：理由行标号串带「…共 N 个」上界标记', /…共 \d+ 个/u.test(itemOf64(manyDetail, '理由：')), true)
      }

      // ═══ G 卡片人话化（2026-11-26 用户反弹：「你这玩意说那么多，谁看得懂」）═══
      //
      // 用户原话：「如果不是专业人士的话根本不知道你在说什么」。
      // 这一组是**防复发**断言：卡片（detail + 选项）里不许再出现只有插件开发者认识的
      // 术语（档×N / writeScopes / 加速比 / 四维评分标签），并且人话关键词必须真的在。
      sectionMark('[65] 卡片人话化：术语退出用户界面 + 人话关键词在位（W7-016：按物理顺序重编号）')
      {
        const plainCard = await captureCard64(PARALLEL_TASK64)
        const plainUnits = await captureCard64(UNIT_PARALLEL_TASK64)
        const cardAll = parseDetail64(plainCard.detail).all
        const optionText = plainCard.options.map((option) => option.label + '｜' + option.description).join(' ')
        const cardAndOptions = [...cardAll, optionText, plainUnits.detail, ...plainUnits.options.map((o) => o.label + '｜' + o.description)].join(' ')
        // G1 黑话「深度档×4」：档位名 + 「×N」全部退出卡片
        check('[65] G1 卡片不含「档×N」黑话与档位名（深度档 / 标准档 / 便宜快速档）',
          /[档]×\d/.test(cardAndOptions) || ['深度档', '标准档', '便宜快速档'].some((word) => cardAndOptions.includes(word)),
          false)
        // G2 writeScopes 是给插件的参数名，不是给用户看的
        check('[65] G2 卡片与选项不含 writeScopes（标识符退出用户界面）',
          cardAndOptions.includes('writeScopes'), false)
        // G3 「加速比约 4.0×」→「4 路同跑，约快 4 倍」
        check('[65] G3 卡片不含「加速比」（已换成「约快 N 倍」）',
          cardAndOptions.includes('加速比'), false)
        // G4 四维评分标签（散乱/推理高/操作高/四维低）不进用户卡片
        check('[65] G4 卡片不含四维评分术语（散乱 / 推理高 / 操作高 / 四维低）',
          ['散乱', '推理高', '操作高', '四维低', '依赖高'].filter((word) => cardAll.some((segment) => segment.includes(word))),
          [])
        // G5 人话关键词必须真的在（不是删光了了事）
        check('[65] G5 卡片含人话关键词（同时做 / 强模型 / 约快 / 不打架 / 派发前我补上）',
          ['同时做', '强模型', '约快', '不打架', '派发前我补上']
            .filter((word) => !cardAndOptions.includes(word)),
          [])
        // G6 选项 label 人话化（本轮点名的两条）
        const plainLabels = plainCard.options.map((option) => option.label)
        check('[65] G6 选项 label 人话化（一件件做，不并发 / 不用助手，我直接做）',
          plainLabels.includes('一件件做，不并发') && plainLabels.includes('不用助手，我直接做'), true)
        // G7 串行 / 不派发卡的评定行同样是人话
        const plainSerial = await captureCard64(SERIAL_TASK64)
        const plainSingle = await captureCard64(SINGLE_LOW_TASK64)
        check('[65] G7 串行卡写「一件一件做」、不派发卡写「自己做最快」',
          plainSerial.detail.startsWith('**评定：一件一件做') && plainSingle.detail.startsWith('**评定：自己做最快'), true)
        // G8 「（写入未定取下限）」这种内部口径不再出现在路数段
        check('[65] G8 路数段不再写「写入未定取下限」',
          cardAll.some((segment) => segment.includes('写入未定取下限')), false)
      }
    } finally {
      if (savedSubrouteHome64 === undefined) delete process.env.DSH_SUBROUTE_HOME
      else process.env.DSH_SUBROUTE_HOME = savedSubrouteHome64
      try { fs64.rmSync(sectionHome64, { recursive: true, force: true }) } catch { /* 清理失败无害 */ }
    }
  }
}
/** 原 test.mjs 行 9750-9866（117 行）。 */
export async function part40() {
  // ═══════════════════════════════════════════════════════════════
  // [66] 卡片选项不再截断（用户两次截图点名「不要限制字数 / 不要省略」；W7-016 重编号）
  // ═══════════════════════════════════════════════════════════════
  //
  // 根因：B2-4 把「本任务拆解：①…②…③…」整段塞进 option.description，每单元还按
  //   UNIT_SUMMARY_MAX=15 截断，三段拼起来仍超 GUI 单行宽 → 宿主加省略号。
  // 修法：单元文本不截断；完整拆解移入 detail「拆解：」行（多行 Markdown 完整渲染）；
  //   选项行只留通道短句（≤30 字）。
  sectionMark('[66] 卡片选项不截断：完整拆解上移 detail / 选项短句 / 单元文本零截断（W7-016：按物理顺序重编号）')
  {
    const makeCtx65 = (asked) => {
      const defs = []
      const target = {
        get(service) {
          if (service === 'sessionProjections') return { async register() { return { stateOf: () => [{ provider: 'magpie', model: 'zhipu/glm-5.3-flash' }], async dispose() {} } } }
          if (service === 'settings') return { describe: () => [{ ns: 'subagent-route-badge', value: null }] }
          if (service === 'agentTeams') return { isEnabled: () => true }
          if (service === 'tools') return { view: () => ({ visible: new Map(), knownNames: new Set() }), definitions: () => [] }
          if (service === 'llm') return { listProviders: () => [{ id: 'magpie', models: [{}] }] }
          if (service === 'userQuestions') return { async ask(request) { asked.push(request); const q = request.questions[0]; return { answers: [{ id: q.id, selected: [q.options[0].label] }] } } }
          return undefined
        },
        on() {}, effect(fn) { const c = fn(); return () => { if (typeof c === 'function') c() } },
        logger: { warn() {}, debug() {} }, tools: { register(d) { defs.push(d); return () => {} } },
      }
      return { ctx: target, defs }
    }
    // 【截断病修复 2026-11-26】报告通道（工具返回文本）也要抓：卡片省字的前提是
    // 「完整单元文本仍在报告里给模型看」，本节要能证明它不是把信息删了了事。
    const reports65 = new Map()
    const capture65 = async (task) => {
      const asked = []
      const h = makeCtx65(asked)
      apply(h.ctx)
      const tool = h.defs.find((d) => d.name === 'suggest_concurrency')
      reports65.set(task, String(await tool.execute({ task }, { agent: { options: {}, session: { id: 'b65-' + Math.random().toString(36).slice(2), requestHeader: () => undefined } } }) ?? ''))
      return asked[0]?.questions?.[0]
    }
    const items65 = (detail) => String(detail).split('\n').map((s) => s.trim()).filter((s) => s.startsWith('- ')).map((s) => s.slice(2))
    const breakdownLine65 = (detail) => items65(detail).find((s) => s.startsWith('拆解：')) ?? ''
    const breakdownUnits65 = (detail) => {
      const line = breakdownLine65(detail)
      const body = line.replace(/^拆解：/u, '').replace(/\s*…共 \d+ 个\s*$/u, '')
      const parts = body.match(/[①②③④⑤⑥⑦⑧⑨⑩][^①②③④⑤⑥⑦⑧⑨⑩]*/gu) ?? []
      return parts.map((p) => p.slice(1).trim())
    }
    const desc65 = (q, includes) => q.options.find((o) => o.label.includes(includes))?.description ?? ''
    const len65 = (s) => Array.from(String(s)).length

    const LONG_UNIT_TASK = '① 修改 lib/alpha/parser.mjs 里的 parseExpression 函数；② 修改 lib/beta/formatter.mjs 里的 formatOutput 函数；③ 修改 lib/gamma/loader.mjs 里的 loadConfig 函数'
    const unitQ = await capture65(LONG_UNIT_TASK)
    const units = analyzeTask(LONG_UNIT_TASK).units.filter((u) => !u.synthetic)
    const detailUnits = breakdownUnits65(unitQ.detail)
    const recDesc = desc65(unitQ, '并发')

    // ── 2026-11-26 第二轮（「截断病」修复）：卡面**标题化** ──
    // 用户口径（有意推翻本节上一版「单元文本零截断」的断言）：当时那是为了让选项行
    // 不再被宿主加省略号，结果 detail 被 4 条单元长句撑成一段；现在卡片只写**标题**
    // （≤10 字宽），完整单元文本留在工具返回的报告通道里给模型（一字不少）。
    const titleWidth65 = (text) => Array.from(String(text)).reduce((sum, ch) => sum + (ch.codePointAt(0) > 0xff ? 2 : 1), 0)
    const unitTexts65 = units.map((unit) => String(unit.text ?? ''))
    const breakdownLine = breakdownLine65(unitQ.detail)
    // N1 长单元名（>15 字）在卡面只留标题
    const longUnitText = unitTexts65[0] ?? ''
    check('[66] N1 长单元（>15 字）在卡面只写标题（每段 ≤10 字宽 = 20 列）',
      longUnitText.length > 15 && detailUnits.filter((text) => titleWidth65(text) > 20), [])
    check('[66] N1b 卡面不再回显单元全文（标题 ≠ 原文整句）',
      detailUnits.filter((text) => unitTexts65.includes(text)), [])
    check('[66] N1c 标题从原文提炼、可区分（①parser.mjs 修复 ②formatter.mjs 修复 ③loader.mjs 修复）',
      detailUnits, ['parser.mjs 修复', 'formatter.mjs 修复', 'loader.mjs 修复'])
    // N2 拆解行含全部单元（①②③）
    check('[66] N2 detail「拆解：」行含全部 3 个单元标号 ①②③',
      ['①', '②', '③'].every((m) => breakdownLine.includes(m)), true)
    // N3 选项行短（≤30）
    check('[66] N3 并发推荐项选项行 ≤30 字（GUI 单行装得下）', len65(recDesc) <= 30, true)
    // N4 串行卡选项行短
    const SERIAL_CONFLICT = '① 修改 lib/shared.mjs 里的 parse 函数；② 修改 lib/shared.mjs 里的 format 函数'
    const serialQ = await capture65(SERIAL_CONFLICT)
    const serialDesc = desc65(serialQ, '一件一件做（推荐）')
    check('[66] N4 串行推荐项选项行 ≤30 字', len65(serialDesc) <= 30, true)
    // N5 不许字符级截断：标题里没有省略号（「半句话 + …」是用户点名的病）
    check('[66] N5 卡面标题无省略号（禁止字符级截断）',
      detailUnits.filter((text) => text.includes('…')), [])
    // N5b 信息不丢：完整单元文本仍在**报告通道**（模型读得到，卡片省字 ≠ 删信息）
    check('[66] N5b 信息不丢：完整单元文本仍在工具返回的报告通道',
      unitTexts65.filter((text) => !String(reports65.get(LONG_UNIT_TASK) ?? '').includes(text)), [])
    // N6 三个消费点一致
    check('[66] N6 三个消费点一致：并发/串行选项均无「本任务拆解」，拆解行只在 detail',
      !recDesc.includes('本任务拆解') && !serialDesc.includes('本任务拆解') && breakdownLine65(unitQ.detail) !== '' && breakdownLine65(serialQ.detail) !== '', true)
    // N7 拆解行可超 30 字（4 个标题连排，不受短句预算影响）
    check('[66] N7 detail「拆解：」行长度可 >30 字（多标题连排，不受短句预算截断）', len65(breakdownLine) > 30, true)
    // N8 病态多单元：只列 4 个标题 + 「…共 120 个」上界（用户点名的「4 个全列」上界）
    const MANY = ('① 修改 lib/a.mjs 的 parse；② 修改 lib/b.mjs 的 format；\n').repeat(60)
    const manyQ = await capture65(MANY)
    const manyLine = breakdownLine65(manyQ.detail)
    check('[66] N8 病态多单元：拆解行只列 4 个标题并带「…共 120 个」上界',
      (manyLine.match(/[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳]/gu) ?? []).length === 4 && /…共 120 个/u.test(manyLine), true)
    // N9 病态多单元：detail 仍 < 400 字（拆解行有界不失控）
    check('[66] N9 病态多单元：detail < 400 字（拆解行有上界）', len65(manyQ.detail) < 400, true)
    // N10 源码回归：截断常量 UNIT_SUMMARY_MAX 已删（防复发）
    const fs65 = await import('node:fs')
    const toolsSrc65 = fs65.readFileSync(new URL('./lib/tools.mjs', PLUGIN_URL), 'utf8')
    check('[66] N10 源码不再声明 UNIT_SUMMARY_MAX 截断常量（防复发）', /(?:const|let|var)\s+UNIT_SUMMARY_MAX\b/.test(toolsSrc65), false)
    // N11 【用户点名形态】4 个单元**全部列出**，标题短到一行装得下，不出现「…共 N 个」
    const FOUR_TITLED = '①结构审计A：检查 a 模块；②结构审计B：检查 b 模块；③安全审计A：检查 c 模块；④安全审计B：检查 d 模块'
    const fourQ = await capture65(FOUR_TITLED)
    const fourBody = breakdownLine65(fourQ.detail).replace(/^拆解：/u, '')
    check('[66] N11 4 个单元全列（①结构审计A ②结构审计B ③安全审计A ④安全审计B）',
      fourBody, '①结构审计A ②结构审计B ③安全审计A ④安全审计B')
    check('[66] N11b 4 个标题装得下 → 不出现「…共 N 个」',
      breakdownLine65(fourQ.detail).includes('…共'), false)
    check('[66] N11c 4 个标题连排后「拆解：」整行 ≤30 字（一行装得下，GUI 不折行）',
      len65(breakdownLine65(fourQ.detail)), 30)
    // N12 源码回归：卡片层不再有字符级截断工具（clipSegment 已删，防复发）
    check('[66] N12 源码不再有 clipSegment 字符级截断工具（防截断病复发）',
      /function\s+clipSegment\s*\(/.test(toolsSrc65), false)
  }
}
/** 原 test.mjs 行 9867-10193（327 行）。 */
export async function part41() {
  // ══════════════════════════════════════════════════════════════════════════
  // [67] 42-模型档第二问（2026-11-26）：确认卡第二问「模型档选什么？」+
  //      答复按 id 分流 / 三选项语义 / custom 读取 / 白名单合法传递 /
  //      不合法回退 + 回执文案（禁止静默替换）。共 45 条。
  //
  // 冻结保护：本节只断言**第二问**与**回执附录**；第一问的选项/顺序/detail 仍由
  //   test-integration §22.1 / §22b.13 / §22b.14 冻结，本节只做「未被本次改动波及」的
  //   轻量核对（选项数 3、首项推荐、detail 以粗体评定开头）。
  // ══════════════════════════════════════════════════════════════════════════
  console.log('[67] 42-模型档第二问：双问分流 / 白名单校验 / 回退不静默')
  {
    const fs67 = await import('node:fs')
    const os67 = await import('node:os')
    const path67 = await import('node:path')
    const savedHome67 = process.env.DSH_SUBROUTE_HOME
    const sectionHome67 = fs67.mkdtempSync(path67.join(os67.tmpdir(), 'model-tier-suitesec-'))
    process.env.DSH_SUBROUTE_HOME = sectionHome67
    const tools67 = await import('../lib/tools.mjs')

    const ROUTES67 = [
      { provider: 'magpie', model: 'zhipu/glm-5.3-flash' },
      { provider: 'magpie', model: 'deepseek-v4-flash' },
    ]
    /**
     * 复刻官方 answerer 形态（一条问题一条答案、id 原样回传）：
     *   tier === undefined       → 只答第一问（旧宿主 / 旧替身形态）
     *   tier = { selected, custom } → 第一问按 planPick，第二问按 tier
     *   rawAnswers 给了         → 原样返回（用来测空批次 / 怪形状）
     */
    // 【变更 2026-11-27】档位路由显式化：helper 增加 routes 选项（缺省 ROUTES67 逐字不变），
    // 供 B3a「白名单为空」场景构造空投影（既有 45 条断言的替身行为零变化）。
    const makeHarness67 = ({ tier, discovery = true, planPick = 'recommended', rawAnswers, routes = ROUTES67 } = {}) => {
      const defs = []
      const asked = []
      const visible = new Map()
      if (discovery) visible.set('list_subagent_models', {})
      const answerer = {
        async ask(request) {
          asked.push(request)
          if (Array.isArray(rawAnswers)) return { answers: rawAnswers }
          const answers = []
          for (const question of request.questions) {
            if (question.id === 'model-tier') {
              if (tier === undefined) continue
              answers.push({
                id: question.id,
                selected: tier.selected ?? [],
                ...tier.custom === undefined ? {} : { custom: tier.custom },
              })
              continue
            }
            const label = planPick === 'recommended'
              ? question.options[0].label
              : (question.options.find((option) => option.label.includes(planPick))?.label ?? '')
            answers.push({ id: question.id, selected: label === '' ? [] : [label] })
          }
          return { answers }
        },
      }
      const ctx = {
        get(service) {
          if (service === 'userQuestions') return answerer
          if (service === 'sessionProjections') {
            return { async register() { return { stateOf: () => routes, async dispose() {} } } }
          }
          if (service === 'settings') return { describe: () => [] }
          if (service === 'agentTeams') return { isEnabled: () => false }
          if (service === 'tools') {
            return { view: () => ({ visible, knownNames: new Set(visible.keys()) }), definitions: () => [] }
          }
          if (service === 'llm') return { listProviders: () => [] }
          return undefined
        },
        on() {},
        effect(fn) { const cleanup = fn(); return () => { if (typeof cleanup === 'function') cleanup() } },
        logger: { warn() {}, debug() {} },
        tools: { register(definition) { defs.push(definition); return () => {} } },
      }
      return { ctx, defs, asked }
    }
    const agent67 = () => ({
      options: { provider: 'parent', model: 'parent-model' },
      session: { id: 'model-tier-' + Math.random().toString(36).slice(2), requestHeader: () => undefined },
    })
    const DEEP_TASK67 = '审查这 8 个模块的架构设计，每个都要深度分析'
    const LOW_TASK67 = '帮我看看这个函数'
    const verdictOf67 = (mode) => ({
      mode,
      concurrency: mode === 'parallel' ? 3 : 1,
      concurrencyRange: mode === 'parallel' ? { min: 2, max: 3 } : { min: 1, max: 1 },
      batches: 1,
      efficiency: mode === 'parallel' ? 'high' : 'low',
      efficiencyGain: mode === 'parallel' ? 2.5 : 0,
      modelTier: 'deep',
      writeRisk: 'low',
      facts: [],
    })
    const dims67 = { parallel: { level: 'high' }, dependent: { level: 'low' }, deep: { level: 'high' }, scale: { count: 3 } }
    /** 回执 = 工具返回文本里从「用户确认」开始的那一段（报告正文在前）。 */
    const receiptOf67 = (text) => {
      const index = String(text).indexOf('用户确认')
      return index < 0 ? String(text) : String(text).slice(index)
    }
    /** 走真实工具（apply → suggest_concurrency）：卡片请求 + 回执。 */
    const runTool67 = async (options = {}, task = DEEP_TASK67) => {
      const harness = makeHarness67(options)
      apply(harness.ctx)
      const tool = harness.defs.find((definition) => definition.name === 'suggest_concurrency')
      if (tool === undefined) throw new Error('suggest_concurrency 未注册')
      const text = await tool.execute({ task }, { agent: agent67() })
      const request = harness.asked[0]
      return {
        text,
        receipt: receiptOf67(text),
        request,
        question: request?.questions?.[0],
        tierQuestion: request?.questions?.[1],
      }
    }
    /** 直接调确认函数（拿结构化字段；白名单投影仍由同一个 apply 注册）。 */
    const runDirect67 = async (options = {}, mode = 'parallel') => {
      const harness = makeHarness67(options)
      apply(harness.ctx)
      const result = await tools67.askUserToConfirmConcurrency(harness.ctx, agent67(), verdictOf67(mode), dims67)
      return { result, request: harness.asked[0] }
    }

    try {
      // ═══ A 双问结构（与 runtime 契约一致）═══
      const base = await runTool67()
      check('[67] A1 卡片发出两问（questions.length === 2）', base.request.questions.length, 2)
      check('[67] A2 第一问 id 仍是 concurrency-plan（冻结）', base.request.questions[0].id, 'concurrency-plan')
      check('[67] A3 第二问 id = model-tier', base.request.questions[1].id, 'model-tier')
      check('[67] A4 第二问题面 = 「模型档选什么？」', base.request.questions[1].question, '模型档选什么？')
      check('[67] A5 第二问三选项顺序 = 强模型 / 快速模型 / 指定模型',
        base.request.questions[1].options.map((option) => option.label),
        ['强模型（推荐）', '快速模型', '指定模型'])
      check('[67] A6 快速模型描述 = 「便宜快，适合机械操作型」',
        base.request.questions[1].options[1].description, '便宜快，适合机械操作型')
      check('[67] A7 指定模型描述 = 「手填模型名」',
        base.request.questions[1].options[2].description, '手填模型名')
      const strongDesc = base.request.questions[1].options[0].description
      check('[67] A8 强模型描述写本任务适配理由（含「重推理」+「更仔细更慢更贵」）',
        strongDesc.includes('重推理') && strongDesc.includes('更仔细更慢更贵'), true)
      check('[67] A9 强模型描述 ≤30 字（选项短句预算）', Array.from(strongDesc).length <= 30, true)
      const lowTierQ = (await runTool67({}, LOW_TASK67)).tierQuestion
      check('[67] A10 任务不重推理时强模型描述不自称「重推理」',
        lowTierQ.options[0].description.includes('重推理'), false)
      check('[67] A11 第一问选项数仍 3、首项仍推荐（本次未动第一问）',
        [base.question.options.length, base.question.options[0].label.includes('（推荐）')], [3, true])
      check('[67] A12 第一问 detail 仍以粗体评定行开头（§22b.14 冻结）',
        base.question.detail.startsWith('**评定：'), true)
      check('[67] A13 第二问 detail 明写「先查白名单 / 不悄悄换」（诚实披露）',
        base.tierQuestion.detail.includes('白名单') && base.tierQuestion.detail.includes('悄悄'), true)

      // ═══ B 答复按 id 分流 ═══
      const both = await runTool67({ tier: { selected: ['快速模型'] } })
      check('[67] B1 两问两答：第一问的并发确认仍在回执中',
        both.receipt.includes('用户确认：按建议执行'), true)
      check('[67] B2 第二问的答复按 id 认领（回执写「派发模型档：快速模型」）',
        both.receipt.includes('派发模型档：快速模型'), true)
      // 【变更 2026-11-27】档位路由显式化：快速模型档在本会话白名单可解析时产生 provider/model
      // 派发参数（旧断言「不产生」被新语义直接推翻，按 reports/tier-impact-tests.md §3.1 改向；
      // 解析走 tier-policy.resolveTierRoute 的 cheap 关键词启发式，命中白名单第 1 条 flash 路由）。
      check('[67] B3 快速模型档在白名单可解析时产生 provider/model 派发参数（按白名单，不越权）',
        [both.receipt.includes('provider: "'), both.receipt.includes('model: "'),
          both.receipt.includes('magpie/zhipu/glm-5.3-flash'), both.receipt.includes('→ magpie/zhipu/glm-5.3-flash')],
        [true, true, true, true])
      // 【变更 2026-11-27】新增（B3a，原 B3 的诚实降级半边独立成条）：白名单为空时仍不产生
      // provider/model —— route 保持 undefined，回执如实写「沿用徽标/父路由」，绝不编造路由。
      const fastNoWl = await runDirect67({ tier: { selected: ['快速模型'] }, routes: [] })
      check('[67] B3a 白名单为空 → 快速模型档仍不产生 provider/model（沿用徽标/父路由）',
        [fastNoWl.result.modelRoute === undefined, fastNoWl.result.text.includes('provider: "'),
          fastNoWl.result.text.includes('本会话白名单无匹配路由'), fastNoWl.result.modelTierAnswered],
        [true, false, true, true])
      const planSerial = await runTool67({ tier: { selected: ['强模型（推荐）'] }, planPick: '一件件做' })
      check('[67] B4 tier 答复不污染并发语义：plan 选「一件件做」→ 回执仍记该改选',
        planSerial.receipt.includes('一件件做，不并发'), true)
      check('[67] B5 tier 答复不污染并发语义：模型档同时被记录',
        planSerial.receipt.includes('派发模型档：强模型'), true)
      const planSerialDirect = await runDirect67({ tier: { selected: ['强模型（推荐）'] }, planPick: '一件件做' })
      check('[67] B6 结构化：plan 选「一件件做」+ tier 强模型 → concurrencyApproved === false',
        planSerialDirect.result.concurrencyApproved, false)
      check('[67] B7 结构化：第二问有答复时 modelTierAnswered === true',
        planSerialDirect.result.modelTierAnswered, true)

      // ═══ C custom 通道读取模型名 + 白名单合法传递 ═══
      const valid = await runDirect67({ tier: { selected: ['指定模型'], custom: 'zhipu/glm-5.3-flash' } })
      check('[67] C1 custom 字段作为模型名被读取：命中白名单 → modelTier 为 custom',
        valid.result.modelTier, 'custom')
      check('[67] C2 命中白名单 → modelRoute 就是该条白名单路由（派发参数）',
        valid.result.modelRoute, { provider: 'magpie', model: 'zhipu/glm-5.3-flash' })
      check('[67] C3 回执写明「已按你指定的模型 X 派发」',
        valid.result.text.includes('已按你指定的模型 magpie/zhipu/glm-5.3-flash 派发'), true)
      check('[67] C4 回执给出可原样传给 subagent 的 provider/model 参数',
        valid.result.text.includes('provider: "magpie"') && valid.result.text.includes('model: "zhipu/glm-5.3-flash"'), true)
      check('[67] C5 合法时不出现「已回退」（不误报回退）',
        valid.result.text.includes('已回退'), false)
      const validFull = await runDirect67({ tier: { selected: ['指定模型'], custom: 'magpie/deepseek-v4-flash' } })
      check('[67] C6 provider/model 全写也命中（同一套解析口径）',
        validFull.result.modelRoute, { provider: 'magpie', model: 'deepseek-v4-flash' })

      // ═══ D 不合法 → 回退强模型档 + 回执写明（禁止静默替换）═══
      const invalid = await runDirect67({ tier: { selected: ['指定模型'], custom: 'gpt-9-ultra' } })
      check('[67] D1 不在白名单 → 回退强模型档（modelTier 为 strong）', invalid.result.modelTier, 'strong')
      check('[67] D2 不在白名单 → 不产生任何 modelRoute（绝不拿别的模型顶上）',
        invalid.result.modelRoute === undefined, true)
      check('[67] D3 回执写明「不在白名单，已回退强模型档」',
        invalid.result.text.includes('不在白名单') && invalid.result.text.includes('已回退强模型档'), true)
      check('[67] D4 回执写出用户填的模型名（可追溯，不静默吞掉）',
        invalid.result.text.includes('gpt-9-ultra'), true)
      check('[67] D5 回退时回执列出白名单可选路由（告诉用户该填什么）',
        invalid.result.text.includes('可选：magpie/zhipu/glm-5.3-flash'), true)
      const emptyName = await runDirect67({ tier: { selected: ['指定模型'], custom: '' } })
      check('[67] D6 选了「指定模型」但没填名字 → 写明原因并回退',
        emptyName.result.text.includes('没填模型名') && emptyName.result.text.includes('已回退强模型档'), true)
      const noDiscovery = await runDirect67({
        tier: { selected: ['指定模型'], custom: 'zhipu/glm-5.3-flash' }, discovery: false,
      })
      check('[67] D7 本会话无 list_subagent_models → 无法校验 → 回退并写明原因',
        noDiscovery.result.text.includes('没有 list_subagent_models') && noDiscovery.result.text.includes('已回退'), true)
      const unknownTier = await runDirect67({ tier: { selected: ['未知档位'] } })
      check('[67] D8 未登记 label（宿主回填）→ 如实标注未识别 + 回退，不静默',
        unknownTier.result.text.includes('未识别的模型档选项') && unknownTier.result.text.includes('已回退'), true)

      // ═══ E 缺省 / 空答复：不编造、老行为不变 ═══
      const noTier = await runDirect67()
      check('[67] E1 只答第一问（旧宿主形态）→ modelTier 缺省 strong、modelTierAnswered 为 false',
        [noTier.result.modelTier, noTier.result.modelTierAnswered], ['strong', false])
      check('[67] E2 只答第一问 → 回执不编造模型档、不写回退',
        [noTier.result.text.includes('派发模型档'), noTier.result.text.includes('已回退')], [false, false])
      check('[67] E3 只答第一问 → 并发语义完全按旧行为（推荐项 = 同意并发）',
        noTier.result.concurrencyApproved, true)
      const emptyBatch = await runTool67({ rawAnswers: [] })
      check('[67] E4 answers 为空 → 仍是「用户未选择任何选项」旧文案',
        emptyBatch.receipt.includes('用户未选择任何选项'), true)

      // ═══ F splitAnswerBatch 纯函数（id 分流规则的单元级钉住）═══
      const split1 = tools67.splitAnswerBatch({
        answers: [
          { id: 'model-tier', selected: ['快速模型'] },
          { id: 'concurrency-plan', selected: ['按建议执行'] },
        ],
      })
      check('[67] F1 乱序答复也按 id 认领（不依赖数组顺序）',
        [split1.plan.selected[0], split1.tier.selected[0]], ['按建议执行', '快速模型'])
      const split2 = tools67.splitAnswerBatch({
        answers: [
          { id: 'concurrency-plan', selected: ['第一条'] },
          { id: 'concurrency-plan', selected: ['第二条'] },
        ],
      })
      check('[67] F2 同一 id 重复 → 只认第一条（不合并、不猜）', split2.plan.selected, ['第一条'])
      const split3 = tools67.splitAnswerBatch({ answers: [{ id: 'model-tier', selected: ['快速模型'] }] })
      check('[67] F3 只有模型档一条 → 绝不冒充并发方案答复（plan 为 undefined）',
        split3.plan === undefined, true)
      const split4 = tools67.splitAnswerBatch({ answers: [{ id: 'legacy-id', selected: ['旧答复'] }] })
      check('[67] F4 单条且 id 非模型档 → 按旧宿主兼容当作并发方案答复',
        split4.plan?.selected?.[0], '旧答复')
      check('[67] F5 answers 缺失 / 非法 → 两者皆 undefined（不抛错）',
        [tools67.splitAnswerBatch(undefined).plan === undefined, tools67.splitAnswerBatch({ answers: 'x' }).tier === undefined],
        [true, true])
      check('[67] F6 MODEL_TIER_LABELS 与卡片选项 label 同源（改文案必须同步）',
        [tools67.MODEL_TIER_LABELS.strong, tools67.MODEL_TIER_LABELS.fast, tools67.MODEL_TIER_LABELS.custom],
        base.request.questions[1].options.map((option) => option.label))
      check('[67] F7 question id 走常量（PLAN_QUESTION_ID / MODEL_TIER_QUESTION_ID，防漂移）',
        [tools67.PLAN_QUESTION_ID, tools67.MODEL_TIER_QUESTION_ID], ['concurrency-plan', 'model-tier'])

      // ═══ G【变更 2026-11-27 档位配置】/tier 深度绑定 → 「强模型」档解析用绑定路由 +
      //      第二问 detail 披露当前深度思考模型（新增，既有 A-F 断言零改动）═══
      // tier-config（lane T1）是零 I/O 纯内存模块：绑定写入走公开写契约 setTierBinding
      // （不落盘，无磁盘卫生问题），__resetTierConfig 只清内存态。
      // 绑定会话键：替身 agent 的会话 id 是随机的，下面用「固定 id 变体」helper，
      // 使 sessionKeyOf(agent) 恰好等于绑定写入的键（readTierConfig 才能读到）。
      const PINNED67 = 'model-tier-cfg-bound'
      // 判别式设计：绑定路由必须**命中本会话白名单**（tier-policy ①显式配置精确命中），
      // 这里把 deep 绑到白名单里的 flash 路由 —— 启发式本来会给 glm-5.3-flash，
      // 解析结果是 flash 才能证明「绑定赢了启发式」。
      const BOUND_ROUTE67 = { provider: 'magpie', model: 'deepseek-v4-flash' }
      const agentPinned67 = (id) => {
        const a = agent67()
        a.session.id = id
        return a
      }
      const runDirectKey67 = async (options = {}, sessionKey, mode = 'parallel') => {
        const harness = makeHarness67(options)
        apply(harness.ctx)
        const result = await tools67.askUserToConfirmConcurrency(harness.ctx, agentPinned67(sessionKey), verdictOf67(mode), dims67)
        return { result, request: harness.asked[0] }
      }
      try {
      let tierCfg67
      try {
        tierCfg67 = await import('../lib/tier-config.mjs')
      } catch { /* lane T1 模块缺失 → 断言会失败并如实报错；finally 仍安全清场 */ }
      tierCfg67?.__resetTierConfig?.()
      tierCfg67?.setTierBinding?.(PINNED67, 'deep', BOUND_ROUTE67)
      const strongBound = await runDirectKey67({ tier: { selected: ['强模型（推荐）'] } }, PINNED67)
      check('[67] G1 【变更 2026-11-27 档位配置】/tier 深度绑定存在时，强模型档解析用绑定路由（flash，压过启发式 glm-5.3-flash）',
        [strongBound.result.modelRoute?.provider, strongBound.result.modelRoute?.model], ['magpie', 'deepseek-v4-flash'])
      check('[67] G2 【变更 2026-11-27 档位配置】/tier 深度绑定路由进回执（→ provider/model 可抄传参）',
        [strongBound.result.text.includes('→ magpie/deepseek-v4-flash'),
          strongBound.result.text.includes('provider: "magpie"'),
          strongBound.result.text.includes('model: "deepseek-v4-flash"')], [true, true, true])
      check('[67] G3 【变更 2026-11-27 档位配置】/tier 深度绑定存在 → 第二问 detail 首句披露当前深度思考模型',
        strongBound.request.questions[1].detail.startsWith('当前深度思考模型：magpie/deepseek-v4-flash。'), true)
      tierCfg67?.__resetTierConfig?.()
      const unbound = await runDirectKey67({ tier: { selected: ['强模型（推荐）'] }, routes: [] }, 'model-tier-cfg-plain')
      check('[67] G4 【变更 2026-11-27 档位配置】无绑定 + 白名单为空 → 仍走诚实降级（沿用徽标/父路由，不编造）',
        [unbound.result.modelRoute === undefined, unbound.result.text.includes('本会话白名单无匹配路由')], [true, true])
      check('[67] G5 【变更 2026-11-27 档位配置】无绑定 → 第二问 detail 写「深度思考模型未设置（可先 /tier 深度 选择）」',
        unbound.request.questions[1].detail.startsWith('深度思考模型未设置（可先 /tier 深度 选择）。'), true)
      check('[67] G6 【变更 2026-11-27 档位配置】detail 后半句（手填白名单/不悄悄换）逐字保留（既有语义未漂移）',
        unbound.request.questions[1].detail.includes('手填模型名会先查本会话白名单；不在白名单就回退强模型档，不会悄悄换成别的模型。'), true)
      check('[67] G7 【变更 2026-11-27 档位配置】第二问选项顺序/标签零改动（detail 改文案不触碰选项）',
        strongBound.request.questions[1].options.map((option) => option.label),
        ['强模型（推荐）', '快速模型', '指定模型'])
      } finally {
        try { tierCfg67?.__resetTierConfig?.() } catch {}
      }
    } finally {
      if (savedHome67 === undefined) delete process.env.DSH_SUBROUTE_HOME
      else process.env.DSH_SUBROUTE_HOME = savedHome67
      try { fs67.rmSync(sectionHome67, { recursive: true, force: true }) } catch {}
    }
  }

}
/** 原 test.mjs 行 10194-10539（346 行）。 */
export async function part42() {
  // ══════════════════════════════════════════════════════════════════════════
  // [68] 【任务板认领修复】team_task_update 的 complete 无人认领 → 自动补记 owner
  //      （B2-2 补强；用户会话 46b0d8bb 实测：completed 但 owner 空 = 待领取+已完成矛盾）
  //
  // 覆盖：纯函数决策 / 无主 complete 自动认领 / 有主不变 / claim→complete 正常路径 /
  //       exec.arguments 不可改写的降级自完成 / 一致性闸不再提示该形态 /
  //       存量脏任务（completed 无主）读侧兼容 / 服务缺失与脏参 fail-open / 源码护栏。
  // ══════════════════════════════════════════════════════════════════════════
  console.log('')
  console.log('[68] 【任务板认领修复】complete 无主 → 自动补记 owner（纯函数 + 端到端 + 读侧兼容）')
  {
    const TG64 = await import('../lib/todo-gate.mjs')
    const fs64 = await import('node:fs')
    const TODO_GATE_URL64 = new URL('./lib/todo-gate.mjs', PLUGIN_URL)

    // ── 官方 TeamTaskBoard 行为替身：忠实复刻 app.asar dsh-agent-team/src/task-board.ts
    //    的转移规则（claim=仅 pending→in_progress 且写 owner；complete=须 in_progress 且
    //    owner/Lead；reassign=仅 Lead）──
    const makeBoard64 = (rootId, initialTasks = []) => {
      const tasks = new Map()
      for (const t of initialTasks) tasks.set(t.id, { ...t })
      const view = (task) => ({
        id: task.id,
        revision: task.revision,
        subject: task.subject,
        description: task.description ?? '',
        status: task.status,
        blockedBy: [...(task.blockedBy ?? [])],
        writeScopes: [...(task.writeScopes ?? [])],
        ready: task.status === 'pending',
        writeScopeWarnings: [],
        ...(task.ownerId === undefined ? {} : { ownerId: task.ownerId }),
        ...(task.ownerName === undefined ? {} : { ownerName: task.ownerName }),
      })
      const callerIdOf = (a) => a?.id ?? a?.session?.id
      const isLead = (a) => callerIdOf(a) === rootId
      const fail = (code, msg) => { const e = new Error(msg); e.code = code; throw e }
      return {
        getTask(caller, id) {
          const t = tasks.get(id)
          if (t === undefined) fail('TEAM_TASK_NOT_FOUND', 'team task "' + id + '" not found')
          return view(t)
        },
        listTasks() {
          return [...tasks.values()].filter((t) => t.status !== 'deleted').map(view)
        },
        async updateTask(caller, req) {
          const cur = tasks.get(req.taskId)
          if (cur === undefined) fail('TEAM_TASK_NOT_FOUND', 'not found')
          if (cur.revision !== req.expectedRevision) fail('TEAM_TASK_STALE_REVISION', 'stale')
          const callerId = callerIdOf(caller)
          const lead = isLead(caller)
          const owner = cur.ownerId === callerId
          const authorizeOwner = () => { if (!lead && !owner) fail('TEAM_TASK_UNAUTHORIZED', 'task mutation requires its owner or Team Lead') }
          const withoutOwner = (t) => { const { ownerId, ownerName, ...rest } = t; return rest }
          let next
          switch (req.action) {
            case 'claim':
              if (cur.ownerId !== undefined && cur.ownerId !== callerId) fail('TEAM_TASK_ALREADY_CLAIMED', 'owned by another member')
              if (cur.status !== 'pending') fail('TEAM_TASK_BLOCKED', 'only a pending task can be claimed')
              next = { ...withoutOwner(cur), status: 'in_progress', ownerId: callerId, ownerName: 'name-' + callerId }
              break
            case 'complete':
              authorizeOwner()
              if (cur.status !== 'in_progress') fail('TEAM_TASK_INVALID_TRANSITION', 'only an in-progress task can complete')
              next = { ...cur, status: 'completed' }
              break
            case 'reassign':
              if (!lead) fail('TEAM_LEAD_REQUIRED', 'only the Team Lead can reassign tasks')
              if (cur.status !== 'pending' && cur.status !== 'in_progress') fail('TEAM_TASK_INVALID_TRANSITION', 'bad transition')
              if (req.owner === undefined) { next = { ...withoutOwner(cur), status: 'pending' }; break }
              next = { ...withoutOwner(cur), status: 'in_progress', ownerId: req.owner, ownerName: 'name-' + req.owner }
              break
            case 'delete':
              authorizeOwner()
              next = { ...cur, status: 'deleted' }
              break
            default:
              fail('TEAM_INVALID_ARGUMENT', 'unsupported action')
          }
          const task = { ...next, revision: cur.revision + 1 }
          tasks.set(req.taskId, task)
          return view(task)
        },
      }
    }

    const makeCtx64 = (options = {}) => {
      const byEvent = new Map()
      const warns = []
      const state = { agentTeams: options.agentTeams, sessionProjections: options.sessionProjections, subagents: options.subagents }
      const ctx = {
        on(event, listener) {
          if (!byEvent.has(event)) byEvent.set(event, [])
          byEvent.get(event).push(listener)
          return () => { const l = byEvent.get(event) ?? []; const i = l.indexOf(listener); if (i >= 0) l.splice(i, 1) }
        },
        emit(event, ...payload) { for (const listener of [...(byEvent.get(event) ?? [])]) listener(...payload) },
        get(service) {
          if (service === 'agentTeams') return state.agentTeams
          if (service === 'sessionProjections') return state.sessionProjections
          if (service === 'subagents') return state.subagents
          return undefined
        },
        listenerCount(event) { return (byEvent.get(event) ?? []).length },
        logger: { warn(...args) { warns.push(args.join(' ')) }, debug() {} },
        warns,
        async dispatch(exec, body) {
          const chain = [...(byEvent.get('tools/execute') ?? [])]
          const run = async (index) => {
            if (index >= chain.length) return await body(exec)
            return await chain[index](exec, () => run(index + 1))
          }
          return await run(0)
        },
      }
      return ctx
    }
    const makeAgent64 = (id) => ({ id, session: { id } })
    const fresh64 = (options = {}) => {
      TG64.resetTodoGateState()
      const ctx = makeCtx64(options)
      const dispose = TG64.installTodoGate(ctx, options)
      return { ctx, dispose }
    }
    // 模拟官方 team_task_update 工具体：读 exec.arguments（可能被补写改写过）→ 转移 → NamedTaskView
    const hostUpdateBody = async (board, agent, exec) => {
      const a = exec.arguments
      const result = await board.updateTask(agent, { taskId: a.task_id, expectedRevision: a.expected_revision, action: a.action })
      const { ownerId, ownerName, ...rest } = result
      return ownerId === undefined ? rest : { ...rest, owner: ownerName ?? ownerId }
    }
    const update64 = async (ctx, board, agent, args) => {
      const exec = { name: 'team_task_update', agent, arguments: args }
      try {
        const value = await ctx.dispatch(exec, (e) => hostUpdateBody(board, agent, e))
        return { ok: true, value }
      } catch (error) { return { ok: false, error } }
    }
    const complete64 = (ctx, board, agent, taskId, revision) =>
      update64(ctx, board, agent, { task_id: taskId, expected_revision: revision, action: 'complete' })
    const taskRow = (id, status, ownerId, ownerName) => ({
      id, revision: 1, subject: 's-' + id, description: '', status,
      blockedBy: [], writeScopes: [],
      ...(ownerId === undefined ? {} : { ownerId, ownerName }),
    })
    const nativeOwner = (x) => (x && typeof x === 'object' && 'value' in x ? x.value?.owner : x?.owner)

    try {
      // ═══ A. 纯函数层：决策 / 分类 / 转换 ═══
      check('[68] A1 taskOwnerMissing：ownerId 缺失 → true', TG64.taskOwnerMissing({ id: 't' }), true)
      check('[68] A2 taskOwnerMissing：ownerId=null / 空串 → true',
        [TG64.taskOwnerMissing({ ownerId: null }), TG64.taskOwnerMissing({ ownerId: '' })], [true, true])
      check('[68] A3 taskOwnerMissing：有 ownerId → false', TG64.taskOwnerMissing({ ownerId: 's1' }), false)
      check('[68] A4 complete 补记决策：pending 无主 → claim',
        TG64.evaluateCompleteOwnerBackfill(taskRow('t', 'pending')).action, 'claim')
      check('[68] A5 complete 补记决策：in_progress 无主 → reassign-self',
        TG64.evaluateCompleteOwnerBackfill(taskRow('t', 'in_progress')).action, 'reassign-self')
      check('[68] A6 complete 补记决策：有主（in_progress / pending）→ none（不改既有行为）',
        [TG64.evaluateCompleteOwnerBackfill(taskRow('t', 'in_progress', 's1', 'n1')).action,
          TG64.evaluateCompleteOwnerBackfill(taskRow('t', 'pending', 's1', 'n1')).action], ['none', 'none'])
      check('[68] A7 complete 补记决策：已 completed 无主 → none（已落盘，读侧兼容）',
        TG64.evaluateCompleteOwnerBackfill(taskRow('t', 'completed')).action, 'none')
      check('[68] A8 脏值（null / undefined）不抛错，一律 none',
        [TG64.evaluateCompleteOwnerBackfill(null).action, TG64.evaluateCompleteOwnerBackfill(undefined).action], ['none', 'none'])
      check('[68] A9 analyzeBoardOwnership 分类：pending 无主 / completed 无主 / 有主 completed / in_progress 无主',
        (() => {
          const r = TG64.analyzeBoardOwnership([
            taskRow('p1', 'pending'), taskRow('c1', 'completed'),
            taskRow('c2', 'completed', 's1', 'n1'), taskRow('i1', 'in_progress'),
          ])
          return [r.unownedPending, r.unownedCompleted, r.ownedCompleted, r.unownedInProgress]
        })(), [['p1'], ['c1'], ['c2'], ['i1']])
      check('[68] A10 toNamedTaskView：去 ownerId/ownerName、补 owner（与宿主 withOwnerName 同构）',
        TG64.toNamedTaskView({ id: 't', ownerId: 's1', ownerName: '甲' }), { id: 't', owner: '甲' })

      // ═══ B. 写侧端到端：自动认领 / 有主不变 / claim→complete / 降级 ═══
      {
        const board = makeBoard64('lead-1', [taskRow('task-1', 'pending')])
        const { ctx, dispose } = fresh64({ agentTeams: board })
        const worker = makeAgent64('worker-a')
        const r = await complete64(ctx, board, worker, 'task-1', 1)
        const t = board.getTask(worker, 'task-1')
        check('[68] B1 无主 pending 直接 complete → 成功（自动认领不挡流程）', r.ok, true)
        check('[68] B2 owner 已写入为操作者（worker-a）', t.ownerId, 'worker-a')
        check('[68] B3 最终状态 completed', t.status, 'completed')
        check('[68] B4 revision 连跳两级（claim→complete，1→3）', t.revision, 3)
        check('[68] B5 工具输出为 NamedTaskView（带 owner、无 ownerId）',
          [r.value?.owner, Object.prototype.hasOwnProperty.call(r.value ?? {}, 'ownerId')], ['name-worker-a', false])
        check('[68] B6 读侧分类：补记后不再有「completed 无主」脏行',
          TG64.analyzeBoardOwnership(board.listTasks()).unownedCompleted, [])
        dispose()
      }
      {
        const board = makeBoard64('lead-1', [taskRow('task-2', 'in_progress', 'worker-b', 'name-worker-b')])
        const { ctx, dispose } = fresh64({ agentTeams: board })
        const ownerAgent = makeAgent64('worker-b')
        const r = await complete64(ctx, board, ownerAgent, 'task-2', 1)
        const t = board.getTask(ownerAgent, 'task-2')
        check('[68] B7 有主 in_progress complete → 成功且 owner 不变',
          [r.ok, t.status, t.ownerId], [true, 'completed', 'worker-b'])
        check('[68] B8 有主路径不额外 claim（revision 只 +1，1→2）', t.revision, 2)
        dispose()
      }
      {
        const board = makeBoard64('lead-1', [taskRow('task-3', 'pending')])
        const { ctx, dispose } = fresh64({ agentTeams: board })
        const worker = makeAgent64('worker-c')
        const claimed = await update64(ctx, board, worker, { task_id: 'task-3', expected_revision: 1, action: 'claim' })
        check('[68] B9 claim→complete 正常路径：claim 后 owner 已写入',
          [claimed.ok, claimed.value?.status, claimed.value?.owner], [true, 'in_progress', 'name-worker-c'])
        const r = await complete64(ctx, board, worker, 'task-3', claimed.value.revision)
        const t = board.getTask(worker, 'task-3')
        check('[68] B10 claim→complete 后 completed 且 owner 保留',
          [r.ok, t.status, t.ownerId], [true, 'completed', 'worker-c'])
        dispose()
      }
      {
        const board = makeBoard64('lead-1', [taskRow('task-4', 'pending')])
        const { ctx, dispose } = fresh64({ agentTeams: board })
        const worker = makeAgent64('worker-d')
        const exec = { name: 'team_task_update', agent: worker, arguments: { task_id: 'task-4', expected_revision: 1, action: 'complete' } }
        // 让 arguments 成为不可写属性：模拟宿主将来冻结 exec / 补写被拒
        Object.defineProperty(exec, 'arguments', {
          value: { task_id: 'task-4', expected_revision: 1, action: 'complete' },
          writable: false, configurable: true, enumerable: true,
        })
        let short = null
        try { short = await ctx.dispatch(exec, (e) => hostUpdateBody(board, worker, e)) } catch (e) { short = { error: e.message } }
        const t = board.getTask(worker, 'task-4')
        check('[68] B11 exec.arguments 不可改写 → 降级自完成 complete 成功', t.status, 'completed')
        check('[68] B12 降级路径 owner 仍写入操作者', t.ownerId, 'worker-d')
        check('[68] B13 降级路径返回 NamedTaskView（owner 字段）', nativeOwner(short), 'name-worker-d')
        dispose()
      }
      {
        const board = makeBoard64('lead-1', [taskRow('task-7', 'pending')])
        const { ctx, dispose } = fresh64({ enabled: false, agentTeams: board })
        const worker = makeAgent64('worker-f')
        const r = await complete64(ctx, board, worker, 'task-7', 1)
        const t = board.getTask(worker, 'task-7')
        check('[68] B14 enabled:false → 不补写（宿主自己拒绝：非 owner/Lead）', r.ok, false)
        check('[68] B15 禁用时任务仍 pending 无主（插件未介入）', [t.status, t.ownerId], ['pending', undefined])
        dispose()
      }
      {
        const { ctx, dispose } = fresh64({ agentTeams: undefined, subagents: undefined })
        const worker = makeAgent64('worker-g')
        let ran = false
        const res = await ctx.dispatch(
          { name: 'team_task_update', agent: worker, arguments: { task_id: 't', expected_revision: 1, action: 'complete' } },
          async () => { ran = true; return 'host' },
        )
        check('[68] B16 agentTeams 缺失 → fail-open 放行（交宿主）', [res, ran], ['host', true])
        dispose()
      }
      {
        const board = makeBoard64('lead-1', [])
        const { ctx, dispose } = fresh64({ agentTeams: board })
        const worker = makeAgent64('worker-h')
        let ran = false
        const res = await ctx.dispatch(
          { name: 'team_task_update', agent: worker, arguments: {} },
          async () => { ran = true; return 'host' },
        )
        check('[68] B17 缺参 / 非任务参数 → 不处理、交宿主（不抛错）', [res, ran], ['host', true])
        ran = false
        const res2 = await ctx.dispatch(
          { name: 'team_task_update', agent: worker, arguments: { task_id: 'x', expected_revision: 1, action: 'claim' } },
          async () => { ran = true; return 'host2' },
        )
        check('[68] B18 非 complete 动作（claim）→ 不介入', [res2, ran], ['host2', true])
        dispose()
      }
      {
        const board = makeBoard64('lead-1', [taskRow('task-8', 'in_progress')])
        const lead = makeAgent64('lead-1')
        const subagents = { rootOf: (a) => ({ id: a?.id === 'lead-1' ? 'lead-1' : 'other', session: { id: a?.id === 'lead-1' ? 'lead-1' : 'other' } }) }
        const { ctx, dispose } = fresh64({ agentTeams: board, subagents })
        const r = await complete64(ctx, board, lead, 'task-8', 1)
        const t = board.getTask(lead, 'task-8')
        check('[68] B19 in_progress 无主 + Lead → reassign 补记 owner 后 complete 成功',
          [r.ok, t.status, t.ownerId], [true, 'completed', 'lead-1'])
        check('[68] B20 Lead 补记路径 revision 连跳两级（reassign→complete，1→3）', t.revision, 3)
        dispose()
      }
      {
        const board = makeBoard64('lead-1', [taskRow('task-9', 'in_progress')])
        const worker = makeAgent64('worker-i')
        const subagents = { rootOf: () => ({ id: 'lead-1', session: { id: 'lead-1' } }) }
        const { ctx, dispose } = fresh64({ agentTeams: board, subagents })
        const r = await complete64(ctx, board, worker, 'task-9', 1)
        check('[68] B21 in_progress 无主 + 非 Lead → fail-open（宿主拒绝，状态不变）',
          [r.ok, board.getTask(worker, 'task-9').status], [false, 'in_progress'])
        dispose()
      }

      // ═══ C. 一致性闸不再提示该形态 / 存量脏任务读侧兼容 ═══
      {
        const board = makeBoard64('lead-1', [taskRow('task-5', 'pending')])
        const worker = makeAgent64('worker-e')
        const { ctx, dispose } = fresh64({ agentTeams: board })
        await complete64(ctx, board, worker, 'task-5', 1)
        const agent = makeAgent64('lead-1')
        const written = await ctx.dispatch(
          { name: 'todo_write', agent, arguments: { todos: [{ content: 'a', status: 'completed' }, { content: 'b', status: 'in_progress' }] } },
          async () => 'written',
        )
        check('[68] C1 自动认领后任务有主，读侧无「completed 无主」形态',
          [board.getTask(worker, 'task-5').ownerId !== undefined, TG64.analyzeBoardOwnership(board.listTasks()).unownedCompleted],
          [true, []])
        check('[68] C2 该形态不再产生任务板一致性拦截（todo_write 放行）', written, 'written')
        dispose()
      }
      {
        const board = makeBoard64('lead-1', [taskRow('task-6', 'completed')])
        const agent = makeAgent64('lead-1')
        const { ctx, dispose } = fresh64({ agentTeams: board })
        ctx.emit('subagent/start', { runId: 'r6', parentSessionId: 'lead-1', id: 'child-x' })
        const written = await ctx.dispatch(
          { name: 'todo_write', agent, arguments: { todos: [{ content: 'a', status: 'completed' }, { content: 'b', status: 'in_progress' }] } },
          async () => 'written',
        )
        check('[68] C3 存量「completed 无主」脏行 → 读侧归类为 legacy（unownedCompleted）',
          TG64.analyzeBoardOwnership(board.listTasks()).unownedCompleted, ['task-6'])
        check('[68] C4 存量脏行不触发 B2-2 拦截（owner 空不可能「在跑」），todo_write 放行', written, 'written')
        check('[68] C5 读侧留 legacy 诊断 warn（可查、不拦）', ctx.warns.some((l) => l.includes('存量任务')), true)
        dispose()
      }

      // ═══ D. 源码护栏 ═══
      {
        const src = fs64.readFileSync(TODO_GATE_URL64, 'utf8')
        const code64 = src.split(String.fromCharCode(10)).filter((line) => {
          const t = line.trim()
          return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
        }).join(String.fromCharCode(10))
        check('[68] D1 声明任务板更新工具名常量', src.includes("const TEAM_TASK_UPDATE_TOOL = 'team_task_update'"), true)
        check('[68] D2 拦截双门：工具名 + action==complete', [/exec\?\.name !== TEAM_TASK_UPDATE_TOOL/.test(code64), /args\.action !== 'complete'/.test(code64)], [true, true])
        check('[68] D3 自动补记走宿主 claim / reassign（不伪造 ownerId）', [code64.includes("action: 'claim'"), code64.includes("action: 'reassign'")], [true, true])
        check('[68] D4 不改宿主：不注册投影 / 不写 localStorage', [/\.register\s*\(/.test(code64), /localStorage/.test(code64)], [false, false])
      }
    } finally {
      TG64.resetTodoGateState()
    }
  }
}
/** 原 test.mjs 行 10540-10703（164 行）。 */
export async function part43() {
  // [69] 数据生命周期：磁盘会话目录清理器（D1–D6，任务-97 工位）
  // D1 7d 活跃/30d 删；D2 不压缩直接删；D3 空壳 7d 删；D4 启动扫+24h；
  // D5 路径白名单+删前日志+活跃不删；D6 不影响 sessions 之外的数据。
  // 全部 mkdtemp 隔离 + DSH_TP_HOME 重定向，绝不写真实 ~/.dsh。
  sectionMark('[69] 数据生命周期：清理器（阈值双侧 / 活跃保护 / 路径白名单 / 删前日志 / 触发钩子）')
  {
    const fs69 = await import('node:fs')
    const os69 = await import('node:os')
    const path69 = await import('node:path')
    const url69 = await import('node:url')
    const gate69 = await import('../lib/gate.mjs')
    const DAY = 24 * 60 * 60 * 1000
    const nowMs = Date.now()
    const sleep69 = (ms) => new Promise((r) => setTimeout(r, ms))
    const homes = []
    const newHome = () => { const h = fs69.mkdtempSync(path69.join(os69.tmpdir(), 'life69-')); homes.push(h); return h }
    const sessRoot = (home) => path69.join(home, '.dsh', 'team-preflight', 'sessions')
    /** 建会话目录：key 用 encodeURIComponent 编码为段名；ledger 为 null 表示无 ledger 文件。 */
    const mkDir = (home, key, ageDays, ledger) => {
      const SESS = sessRoot(home)
      fs69.mkdirSync(SESS, { recursive: true })
      const dir = path69.join(SESS, encodeURIComponent(key))
      fs69.mkdirSync(dir, { recursive: true })
      const t = (nowMs - ageDays * DAY) / 1000
      if (ledger !== null && ledger !== undefined) {
        const f = path69.join(dir, 'ledger.jsonl')
        fs69.writeFileSync(f, ledger, 'utf8')
        fs69.utimesSync(f, t, t)
      }
      fs69.utimesSync(dir, t, t)
      return dir
    }
    try {
      // ── A. 纯规划：阈值双侧 / 空壳判定 / 活跃与当前会话保护 / 路径段白名单 ──
      {
        const home = newHome()
        mkDir(home, 'data-old', 31, '{"kind":"start"}\n')       // >30d 有数据 → 删
        mkDir(home, 'data-29d', 29, '{"kind":"start"}\n')       // <30d → 留
        mkDir(home, 'data-8d', 8, '{"kind":"start"}\n')         // 7<age<30 → 留
        mkDir(home, 'data-5d', 5, '{"kind":"start"}\n')         // 活跃 → 留
        mkDir(home, 'empty-old', 8, null)                          // 空壳 >7d → 删
        mkDir(home, 'empty-0byte', 9, '')                          // 0 字节 ledger >7d → 删
        mkDir(home, 'empty-5d', 5, null)                           // 空壳活跃 → 留
        mkDir(home, 'cur-old', 40, '{"kind":"start"}\n')        // 当前会话（40d）→ 留
        mkDir(home, 'b30-over', 30 + 1 / 24, '{"kind":"start"}\n')  // 30d+1h → 删
        mkDir(home, 'b30-under', 30 - 1 / 24, '{"kind":"start"}\n') // 30d-1h → 留
        mkDir(home, 'b7-over', 7 + 1 / 24, null)                   // 7d+1h 空壳 → 删
        mkDir(home, 'b7-under', 7 - 1 / 24, null)                  // 7d-1h 空壳 → 留
        // 非规范编码名（含空格，不是合法 encodeURIComponent 段）→ 应被忽略
        const evil = path69.join(sessRoot(home), 'evil dir')
        fs69.mkdirSync(evil, { recursive: true })
        const te = (nowMs - 40 * DAY) / 1000
        fs69.utimesSync(evil, te, te)

        const plan = gate69.purgeStaleSessions(home, nowMs, { currentSessionKey: 'cur-old' })
        const names = plan.map((p) => p.sessionKey)
        const byKey = Object.fromEntries(plan.map((p) => [p.sessionKey, p]))
        check('[69] A1 有数据 31 天→在待删清单 / 29 天→不在', [names.includes('data-old'), names.includes('data-29d')], [true, false])
        check('[69] A2 有数据 8 天（7<age<30）→留 / 5 天（活跃）→留', [names.includes('data-8d'), names.includes('data-5d')], [false, false])
        check('[69] A3 空壳 8 天→删 / 0 字节 9 天→删 / 空壳 5 天→留', [names.includes('empty-old'), names.includes('empty-0byte'), names.includes('empty-5d')], [true, true, false])
        check('[69] A4 当前会话目录（40 天）绝不删（D5/D6）', names.includes('cur-old'), false)
        check('[69] A5 待删项 kind 分类：data / empty / 0 字节归 empty', [byKey['data-old'] && byKey['data-old'].kind, byKey['empty-old'] && byKey['empty-old'].kind, byKey['empty-0byte'] && byKey['empty-0byte'].kind], ['data', 'empty', 'empty'])
        check('[69] A6 30 天边界双侧：+1h→删 / -1h→留', [names.includes('b30-over'), names.includes('b30-under')], [true, false])
        check('[69] A7 7 天空壳边界双侧：+1h→删 / -1h→留', [names.includes('b7-over'), names.includes('b7-under')], [true, false])
        const safe = (n) => gate69.isLifecycleSegmentSafe(n)
        check('[69] A8 路径段白名单：.. / . / a-b 含分隔符 / %2e%2e%2f 逃逸一律拒绝，正常键通过',
          [safe('..'), safe('.'), safe('a/b'), safe('a\\b'), safe('%2e%2e%2f'), safe(encodeURIComponent('session-abc:123'))],
          [false, false, false, false, false, true])
        check('[69] A9 非规范编码名（空格）目录被忽略，不进待删清单', plan.some((p) => p.dir.endsWith('evil dir')), false)
        // 符号链接（若平台允许）指向外部目录：Dirent 非目录 → 不跟随、不删
        const outside = path69.join(home, 'outside-victim')
        fs69.mkdirSync(outside, { recursive: true })
        let symOk = true
        try { fs69.symlinkSync(outside, path69.join(sessRoot(home), 'link-evil'), 'dir') } catch { symOk = false }
        const planSym = gate69.purgeStaleSessions(home, nowMs, {})
        check('[69] A10 指向外部的符号链接不进待删清单（不跟随）', planSym.some((p) => p.dir.endsWith('link-evil')), false)
        void symOk
      }

      // ── B. sweepLifecycle：执行删除 + 删前清理日志 + 不越界 ──
      {
        const home = newHome()
        const oldData = mkDir(home, 'old-data', 40, '{"kind":"start"}\n')
        const oldEmpty = mkDir(home, 'old-empty', 9, null)
        const freshData = mkDir(home, 'fresh-data', 5, '{"kind":"start"}\n')
        const curOld = mkDir(home, 'current', 40, '{"kind":"start"}\n')
        const tpRoot = path69.join(home, '.dsh', 'team-preflight')
        const configFile = path69.join(tpRoot, 'config.json')
        fs69.writeFileSync(configFile, '{"keep":true}', 'utf8')
        const logPath = path69.join(home, 'cleanup-log.jsonl')
        const res = gate69.sweepLifecycle(home, nowMs, { currentSessionKey: 'current', logPath })
        check('[69] B1 sweep 删除过期数据目录（40 天）', fs69.existsSync(oldData), false)
        check('[69] B2 sweep 删除过期空壳（9 天）', fs69.existsSync(oldEmpty), false)
        check('[69] B3 sweep 保留活跃目录与当前会话目录', [fs69.existsSync(freshData), fs69.existsSync(curOld)], [true, true])
        check('[69] B4 D6：sessions 之外的团队文件不受影响', fs69.existsSync(configFile), true)
        check('[69] B5 返回结构：ok / 删除数 / 失败数', [res.ok, res.deleted.length, res.failed.length], [true, 2, 0])
        let logLines = []
        try { logLines = fs69.readFileSync(logPath, 'utf8').split('\n').filter((l) => l !== '').map((l) => JSON.parse(l)) } catch { logLines = [] }
        const planLine = logLines.find((l) => l.event === 'purge-plan')
        const resultLine = logLines.find((l) => l.event === 'purge-result')
        check('[69] B6 清理日志落盘：purge-plan 含 dirs / 条数 / 时间',
          [!!planLine, planLine && planLine.count, planLine && Array.isArray(planLine.dirs), planLine && typeof planLine.at], [true, 2, true, 'string'])
        check('[69] B7 清理日志 purge-result 记录实际删除数', [resultLine && resultLine.deleted, resultLine && resultLine.failed], [2, 0])
      }

      // ── C. installLifecycleSweep：启动后台扫 + dispose 纪律 + 无根 no-op ──
      {
        const home = newHome()
        const stale1 = mkDir(home, 'trig-a', 40, '{"kind":"start"}\n')
        const fakeCtx69 = { logger: { warn() {} } }
        const dispose = gate69.installLifecycleSweep(fakeCtx69, {
          root: home, startupDelayMs: 5, intervalMs: 100000, now: () => nowMs,
          logPath: path69.join(home, 'sweep-log.jsonl'),
        })
        await sleep69(40)
        check('[69] C1 触发器：启动后台 setTimeout 自动清理过期目录（不阻塞加载）', fs69.existsSync(stale1), false)
        const stale2 = mkDir(home, 'trig-b', 40, '{"kind":"start"}\n')
        await sleep69(25)
        check('[69] C2 未到 interval 不重复扫（24h 节流）', fs69.existsSync(stale2), true)
        dispose()
        const stale3 = mkDir(home, 'trig-c', 40, '{"kind":"start"}\n')
        await sleep69(40)
        check('[69] C3 dispose 清理定时器：之后不再自动删除', fs69.existsSync(stale3), true)
        const noop = gate69.installLifecycleSweep({ logger: { warn() {} } }, { root: 'relative/not-absolute' })
        check('[69] C4 无落盘根（相对路径）→ no-op 返回函数（不建定时器）', typeof noop, 'function')
        if (typeof noop === 'function') noop()
      }

      // ── D. 源码护栏：导出 / 接线 / 缺省日志路径 / 前缀再校验 ──
      {
        const here69 = path69.dirname(url69.fileURLToPath(PLUGIN_URL))
        const gateSrc = fs69.readFileSync(path69.join(here69, 'lib', 'gate.mjs'), 'utf8')
        const idxSrc = fs69.readFileSync(path69.join(here69, 'lib', 'index.js'), 'utf8')
        check('[69] D1 gate 导出清理三函数',
          [gateSrc.includes('export function purgeStaleSessions'), gateSrc.includes('export function sweepLifecycle'), gateSrc.includes('export function installLifecycleSweep')], [true, true, true])
        check('[69] D2 index.apply 接线 installLifecycleSweep 且并入既有 effect cleanup',
          [idxSrc.includes('installLifecycleSweep(ctx'), idxSrc.includes('disposeLifecycleSweep()')], [true, true])
        check('[69] D3 清理日志缺省落 team-preflight/cleanup-log.jsonl', gateSrc.includes("'cleanup-log.jsonl'"), true)
        check('[69] D4 删前前缀再次校验（TOCTOU 防御：isWithinSessionsRoot + dirname 直接子级）',
          [gateSrc.includes('function isWithinSessionsRoot'), gateSrc.includes('dirname(resolvedDir) !== resolvedRoot')], [true, true])
      }

      // ── E. DSH_TP_HOME 重定向（测试不碰真实 ~/.dsh）与空白根降级 ──
      {
        const home = newHome()
        const staleD = mkDir(home, 'env-redirect', 40, '{"kind":"start"}\n')
        const savedHome = process.env.DSH_TP_HOME
        process.env.DSH_TP_HOME = home
        let r1
        try { r1 = gate69.sweepLifecycle(undefined, nowMs, { logPath: path69.join(home, 'env-log.jsonl') }) } catch { r1 = null }
        process.env.DSH_TP_HOME = savedHome
        check('[69] E1 省略 root 时经 DSH_TP_HOME 重定向定位并清理', fs69.existsSync(staleD), false)
        const saved2 = process.env.DSH_TP_HOME
        process.env.DSH_TP_HOME = '   '
        let r2
        try { r2 = gate69.sweepLifecycle(undefined, nowMs, {}) } catch { r2 = null }
        process.env.DSH_TP_HOME = saved2
        check('[69] E2 空白 DSH_TP_HOME → no-root 降级（绝不按 cwd 建怪目录）', [r2 && r2.ok, r2 && r2.reason], [false, 'no-root'])
        void r1
      }
    } finally {
      for (const h of homes) { try { fs69.rmSync(h, { recursive: true, force: true }) } catch { /* 清理失败忽略 */ } }
    }
  }
}

/** 按物理顺序执行本分片的全部段。 */
export async function run() {
  await part37()
  await part38()
  await part39()
  await part40()
  await part41()
  await part42()
  await part43()
}
