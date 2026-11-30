/**
 * test/test-main-2.mjs —— W7-006 分片：原 test.mjs main() 的 part13 ~ part25 段。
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
import { makeGateCtx as makeGateCtxShared } from '../test-harness.mjs'

/** 插件根目录 URL：搬出 test.mjs 后 import.meta.url 指向 test/，源码读取类断言必须钉回插件根。 */
const PLUGIN_URL = new URL('../test.mjs', import.meta.url)

/** 原 test.mjs 行 2868-2979（112 行）。 */
export async function part13() {
  // ── [36] round-7：并发确认闸（gate.mjs，v3 生命周期语义）──
  //
  // 用户实测反馈：模型可以完全不调 suggest_concurrency 就直接并发派发，
  // 用户从未被问过并发数。这里把 gate.mjs 的语义逐条钉死。
  //
  // v3 的判据是「当前真正在跑的子代理数」（订阅 subagent/start、subagent/end），
  // 不是工具调用期（v1 会被逐条重发绕过）、也不是时间窗口（v2 会误伤串行）。
  // round-13（B1-P0-1）起判据是「在跑数 + **在途派发数**」：官方 batch 调度器会并发
  // 启动同批调用，而 subagent/start 要等多层 await 才 emit —— 只数生命周期事件时
  // 第 2 路必然看不到第 1 路。详见 lib/gate.mjs 的 v5 说明。
  //
  // 关键不变量（每条都是"改坏就红"）：
  //   1. 串行派发（前一个 end 后才 start 下一个）→ 永不拦
  //   2. 同批并发（第 1 路还在跑时第 2 路进入）→ 未确认则拦
  //   3. 逐条重发（第 1 路仍在跑）→ 仍拦，不能绕过
  //   4. 已确认 → 放行
  //   5. 非委派工具 → 永不拦
  //   6. 拿不到 session 标识 → 放行
  //   7. enabled:false → 永不拦
  //   8. 多 session 隔离
  //   9. 同批并发在**真实时序**（start 在多层 await 之后 emit）下第 2 路也必须被拦，
  //      且与 emit 前 await 深度无关（B1-P0-1）
  //  10. 失败一路的回滚只删**自己** emit 的 run，兄弟的 run 必须保留（B1-P1-2）
  sectionMark('[36] round-7：并发确认闸（生命周期语义）')
  {
    const {
      installConcurrencyGate, markConcurrencyConfirmed,
      resetConcurrencyConfirmation, inFlightCount, pendingDispatchCount,
    } = await import('../lib/gate.mjs')

    /** 最小 ctx：记录监听器，并支持按事件名触发。 */
    const makeGateCtx = () => makeGateCtxShared({ exposeEventMap: true, gateGetter: true, spreadEmit: false, logger: 'warn', onDisposer: 'none' })
    const makeGateAgent = (id) => ({ session: { id } })

    /**
     * 模拟一次完整派发：工具体（多层 await 之后才 emit start）→ 返回 / 抛错。
     *
     * ── round-13（B1-P0-1）：mock 必须复刻真实时序，否则测不出闸的竞态 ──
     *
     * 旧 mock 在工具体里**同步** emit subagent/start，于是第 2 路进入时第 1 路已经计数，
     * 闸看起来永远拦得住 —— 这正是掩盖 P0 竞态的原因。真实宿主里：
     *   · 官方 batch 调度器并发启动同批 isConcurrencySafe 调用
     *     （dsh-tools/lib/types/batch.js fillPool：dispatch 不 await，继续启动下一路）
     *   · subagent/start 在子代理工具体内 resolveDirectory → materialize →
     *     agents.create 多层 await 之后才 emit
     *     （dsh-subagent manager.startActivation 的最后一步 emitLifecycle）
     * C2 扫描实测：emit 前 await=0 时闸拦得住，await≥1 时两路必然全部放行。
     *
     * 所以这里默认先 await 2 个 microtask 再 emit；microtasksBeforeStart 允许扫描深度。
     * round-9（F1 报告的覆盖缺口）的两条修复也保留：dispatch 带 runId、
     * nextTurn() 显式驱动轮次边界（否则 A-01/C3-02 的修复测不到）。
     */
    const MICROTASKS_BEFORE_START = 2
    const settleMicrotasks = async (count) => {
      for (let index = 0; index < count; index += 1) await Promise.resolve()
    }
    let runSeq = 0
    const dispatch = async (ctx, agent, {
      stayRunning = true,
      args = {},
      runId,
      fail = false,
      microtasksBeforeStart = MICROTASKS_BEFORE_START,
    } = {}) => {
      const sessionId = agent.session.id
      const rid = runId ?? 'run-' + (runSeq += 1)
      let started = false
      let toolFailed = false
      let error = ''
      try {
        await ctx.gate({ name: 'subagent', agent, arguments: args }, async () => {
          started = true
          // 真实时序：emit 在多层 await 之后，不是同步的
          await settleMicrotasks(microtasksBeforeStart)
          // 载荷与宿主 runInfo 对齐：{ runId, provider, parentSessionId, id, local }
          ctx.emit('subagent/start', { runId: rid, provider: 'mock', parentSessionId: sessionId, id: 'child-' + rid, local: true })
          if (fail) {
            // 模拟宿主 rollbackUnpublished：emit start 之后失败 → 抛错，且**不补发 end**
            toolFailed = true
            throw new Error('materialize failed: ' + rid)
          }
          return 'started'
        })
      } catch (caught) {
        error = String(caught?.message ?? caught)
      }
      if (!stayRunning && started && !fail) {
        ctx.emit('subagent/end', { runId: rid, parentSessionId: sessionId, id: 'child-' + rid })
      }
      return { started, error, runId: rid, toolFailed }
    }

    /** 显式驱动轮次边界（宿主 dsh-agent-loop 每轮发 turn/start）。 */
    const nextTurn = (ctx, agent, turn = undefined) => {
      ctx.emit('session/event', { id: agent.session.id }, { type: 'turn/start', data: turn === undefined ? {} : { turn } })
    }

  return { installConcurrencyGate, markConcurrencyConfirmed, resetConcurrencyConfirmation, inFlightCount, pendingDispatchCount, makeGateCtx, makeGateAgent, MICROTASKS_BEFORE_START, settleMicrotasks, runSeq, dispatch, nextTurn }
  }
}
/** 原 test.mjs 行 2980-3369（390 行）。 */
export async function part14(shared) {
  const { installConcurrencyGate, markConcurrencyConfirmed, resetConcurrencyConfirmation, inFlightCount, pendingDispatchCount, makeGateCtx, makeGateAgent, MICROTASKS_BEFORE_START, settleMicrotasks, runSeq, dispatch, nextTurn } = shared
    // ── 1. 串行派发：前一个 end 后才派下一个 → 永不拦 ──
    {
      const ctx = makeGateCtx()
      installConcurrencyGate(ctx)
      const agent = makeGateAgent('gate-serial')
      resetConcurrencyConfirmation()
      const results = []
      for (let index = 1; index <= 3; index += 1) {
        results.push(await dispatch(ctx, agent, { stayRunning: false }))
      }
      check('[36] 串行派发 3 次（每次等前一个结束）→ 全部放行',
        results.map((entry) => entry.started), [true, true, true])
      check('[36] 串行结束后在跑数为 0', inFlightCount(agent), 0)
    }

    // ── 2. 同批并发：第 1 路还在跑时第 2 路进入 → 拦 ──
    {
      const ctx = makeGateCtx()
      installConcurrencyGate(ctx)
      const agent = makeGateAgent('gate-concurrent')
      resetConcurrencyConfirmation()
      const first = await dispatch(ctx, agent, { stayRunning: true })
      const second = await dispatch(ctx, agent, { stayRunning: true })
      check('[36] 第 1 路（未确认）→ 放行', first.started, true)
      check('[36] 第 2 路（第 1 路仍在跑，未确认）→ 被拦截', second.started, false)
      check('[36] 拦截文案要求先调用 suggest_concurrency',
        second.error.includes('suggest_concurrency'), true)
      check('[36] 拦截文案说明逐条重发不能绕过', second.error.includes('逐条重发'), true)
      check('[36] 拦截文案说明串行不受影响', second.error.includes('串行派发'), true)
      check('[36] 被拦的那次不增加在跑数', inFlightCount(agent), 1)
    }

    // ── 3. 逐条重发不能绕过（R1-01 回归）──
    {
      const ctx = makeGateCtx()
      installConcurrencyGate(ctx)
      const agent = makeGateAgent('gate-retry')
      resetConcurrencyConfirmation()
      const results = []
      for (let index = 1; index <= 5; index += 1) {
        results.push(await dispatch(ctx, agent, { stayRunning: true }))
      }
      check('[36] R1-01 回归：逐条重发 5 次 → 只放行第 1 路',
        results.map((entry) => entry.started), [true, false, false, false, false])
    }

    // ── 3b. B1-P0-1（P0）：同批两路并发派发 → 第 2 路必须被拦 ──
    //
    // 官方 batch 调度器把同一条消息里的 subagent 调用**并发启动**（dispatch 不 await），
    // 而 subagent/start 要等工具体内多层 await 之后才 emit。旧闸只数生命周期 run →
    // 第 2 路判定时第 1 路尚未计数 → 两路同时放行（C2 复现 PASS/PASS，用户 0 次确认）。
    //
    // 撤销修复（去掉在途派发计数）→ 本块两条断言立刻变红。
    {
      const ctx = makeGateCtx()
      installConcurrencyGate(ctx)
      const agent = makeGateAgent('gate-batch-race')
      resetConcurrencyConfirmation()
      const [first, second] = await Promise.all([
        dispatch(ctx, agent, { stayRunning: true, runId: 'batch-1' }),
        dispatch(ctx, agent, { stayRunning: true, runId: 'batch-2' }),
      ])
      check('[36] B1-P0-1：同批 2 路并发（真实时序）→ 第 1 路放行', first.started, true)
      check('[36] B1-P0-1：同批 2 路并发（真实时序）→ 第 2 路被拦（旧实现两路全放行）',
        second.started, false)
      check('[36] B1-P0-1：第 2 路是被硬闸拦下（错误信息来自并发闸）',
        second.error.includes('并发派发被拦下'), true)
      // 第 2 路被拦时第 1 路的 start 甚至还没 emit —— 闸靠的是在途占位，不是生命周期事件
      check('[36] B1-P0-1：被拦后只有第 1 路的 run 计入在跑数', inFlightCount(agent), 1)
      check('[36] B1-P0-1：批次结束后不残留派发占位（finally 释放）',
        pendingDispatchCount(agent), 0)
    }

    // ── 3c. B1-P0-1：扫描 emit 前的 await 深度 —— 结构性必然，不是时序巧合 ──
    //
    // C2 的实测口径：await=0 时旧闸拦得住，await≥1 时必然全部放行。
    // 修复后必须与深度无关（0..4 全部 BLOCKED），否则只是把运气窗口挪了个位置。
    {
      const outcomes = []
      for (const depth of [0, 1, 2, 4]) {
        const ctx = makeGateCtx()
        installConcurrencyGate(ctx)
        const agent = makeGateAgent('gate-race-depth-' + depth)
        resetConcurrencyConfirmation()
        const batch = await Promise.all([
          dispatch(ctx, agent, { stayRunning: true, microtasksBeforeStart: depth }),
          dispatch(ctx, agent, { stayRunning: true, microtasksBeforeStart: depth }),
        ])
        outcomes.push({ depth, started: batch.map((entry) => entry.started) })
      }
      check('[36] B1-P0-1：emit 前 await 深度 0/1/2/4 时同批第 2 路都被拦',
        outcomes.map((entry) => entry.started), [[true, false], [true, false], [true, false], [true, false]])
    }

    // ── 3d. B1-P1-2：失败一路的回滚不得误删同批兄弟的合法 run ──
    //
    // 场景：同批两路（已确认 → 两路都能真正进入工具体）
    //   A：emit start → 工具体正常返回（子代理留在后台跑）
    //   B：emit start → 工具体抛错（宿主 rollbackUnpublished：只 emit 不补发 end）
    // 旧实现按「不在 B 进入时的快照里」删除 → A 的合法 run 一起被删（C2 实测 inFlight=0）。
    {
      const ctx = makeGateCtx()
      installConcurrencyGate(ctx)
      const agent = makeGateAgent('gate-rollback-sibling')
      resetConcurrencyConfirmation()
      markConcurrencyConfirmed(agent)
      const [first, second] = await Promise.all([
        dispatch(ctx, agent, { stayRunning: true, runId: 'sib-ok' }),
        dispatch(ctx, agent, { stayRunning: false, runId: 'sib-fail', fail: true }),
      ])
      check('[36] B1-P1-2：兄弟 A 正常放行', first.started, true)
      check('[36] B1-P1-2：失败一路确实进了工具体（emit 之后才抛）', second.toolFailed, true)
      check('[36] B1-P1-2：A 的 run 没有被 B 的回滚删掉（旧实现会掉到 0）',
        inFlightCount(agent), 1)
      check('[36] B1-P1-2：回滚后不残留派发占位', pendingDispatchCount(agent), 0)
    }

    // ── 3e. B1-P1-2 反面对照：单路失败时自己的孤儿仍必须被回收 ──
    //
    // 回滚能力不能被"顺手删掉"：修 B1-P1-2 只能收窄删除范围，不能取消回收。
    {
      const ctx = makeGateCtx()
      installConcurrencyGate(ctx)
      const agent = makeGateAgent('gate-rollback-solo')
      resetConcurrencyConfirmation()
      const only = await dispatch(ctx, agent, { stayRunning: false, runId: 'solo-fail', fail: true })
      check('[36] B1-P1-2 对照：单路失败 → 自己 emit 的孤儿被精确回收',
        only.started && only.toolFailed, true)
      check('[36] B1-P1-2 对照：失败后不在跑数为 0', inFlightCount(agent), 0)
      check('[36] B1-P1-2 对照：失败后无派发占位残留', pendingDispatchCount(agent), 0)
    }

    // ── 3f. B1-P1-2：无法归因的 start（孤儿 / 宿主延迟 emit）绝不被回滚删除 ──
    //
    // 没有调用上下文的 start 归因为 null。修法只删 owner 是自己的 run，
    // 所以这些 run 必须原样保留 —— 宁可留给 turn/start 或 TTL，也不误删。
    {
      const ctx = makeGateCtx()
      installConcurrencyGate(ctx)
      const agent = makeGateAgent('gate-rollback-unowned')
      const sessionId = agent.session.id
      resetConcurrencyConfirmation()
      markConcurrencyConfirmed(agent)
      // 直接 emit 两个孤儿 start（不在任何 tools/execute 的调用栈里）
      ctx.emit('subagent/start', { runId: 'orphan-1', parentSessionId: sessionId, id: 'child-orphan-1' })
      ctx.emit('subagent/start', { runId: 'orphan-2', parentSessionId: sessionId, id: 'child-orphan-2' })
      const failed = await dispatch(ctx, agent, { stayRunning: false, runId: 'unowned-fail', fail: true })
      check('[36] B1-P1-2：失败一路确实抛错', failed.toolFailed, true)
      check('[36] B1-P1-2：无法归因的 2 个 run 原样保留（只删自己那个）',
        inFlightCount(agent), 2)
    }

    // ── 4. 已确认 → 放行 ──
    {
      const ctx = makeGateCtx()
      installConcurrencyGate(ctx)
      const agent = makeGateAgent('gate-confirmed')
      resetConcurrencyConfirmation()
      markConcurrencyConfirmed(agent)
      const first = await dispatch(ctx, agent, { stayRunning: true })
      const second = await dispatch(ctx, agent, { stayRunning: true })
      check('[36] 已确认 → 第 1 路放行', first.started, true)
      check('[36] 已确认 → 第 2 路也放行', second.started, true)
    }

    // ── 4b. t3 问题4：确认按轮生效（可撤销）——turn/start 后旧确认失效，需重新确认 ──
    //
    // 修前 confirmedSessions 是只增不改的 Set：点过一次「并发 N 路」→ 本会话永久免确认、
    // 无法撤销（会话级单向阀门）。修后确认记录 {turn} 并随 turn/start 失效。
    {
      const gateMod = await import('../lib/gate.mjs')
      const ctx = makeGateCtx()
      installConcurrencyGate(ctx)
      const agent = makeGateAgent('gate-confirm-turn')
      resetConcurrencyConfirmation()
      markConcurrencyConfirmed(agent)
      const s1 = await dispatch(ctx, agent, { stayRunning: true })
      const s2 = await dispatch(ctx, agent, { stayRunning: true })
      check('[36] t3-4：本轮确认 → 第 1/2 路都放行', [s1.started, s2.started], [true, true])
      // 结束本轮：直接驱动 session/event 监听器（本块的 makeGateCtx.emit 只转发单参，
      // 这里显式传 session+event 两参，才能真正走到 recordTurnStart）。
      for (const fn of ctx.byEvent.get('session/event') ?? []) {
        fn({ id: agent.session.id }, { type: 'turn/start', data: { turn: 2 } })
      }
      check('[36] t3-4：turn/start 后旧确认失效（isConcurrencyConfirmed === false）',
        gateMod.isConcurrencyConfirmed(agent), false)
      const n1 = await dispatch(ctx, agent, { stayRunning: true })
      const n2 = await dispatch(ctx, agent, { stayRunning: true })
      check('[36] t3-4：新轮第 1 路放行（单路不受影响）', n1.started, true)
      check('[36] t3-4：新轮未重新确认 → 第 2 路被拦（修前永久放行）', n2.started, false)
      // 再确认一次 → 同轮放行恢复（证明可撤销 ≠ 功能损坏）
      markConcurrencyConfirmed(agent)
      const n3 = await dispatch(ctx, agent, { stayRunning: true })
      check('[36] t3-4：新轮重新确认后第 2 路放行（可再次授权）', n3.started, true)
    }

    // ── 4c. v8（t3 问题4 授权粒度）：按 N 路放行（V2 残留#2）——确认 N 路后本轮最多放行 N 路 ──
    //
    // 修前 markConcurrencyConfirmed 无 N：确认一次就放行任意路数（确认 4 路实际放行 6 路的粒度错位）。
    // 修后按「本轮在跑+在途 < N」放行；「只派 1 路」选项即 N=1 特例（本轮恰好放行 1 路、第 2 路拦）。
    {
      const ctx = makeGateCtx()
      installConcurrencyGate(ctx)
      const agent = makeGateAgent('gate-confirmed-n2')
      resetConcurrencyConfirmation()
      markConcurrencyConfirmed(agent, 2)
      const r1 = await dispatch(ctx, agent, { stayRunning: true })
      const r2 = await dispatch(ctx, agent, { stayRunning: true })
      const r3 = await dispatch(ctx, agent, { stayRunning: true })
      check('[36] v8 确认 N=2 → 第 1 路放行', r1.started, true)
      check('[36] v8 确认 N=2 → 第 2 路放行（未达上限）', r2.started, true)
      check('[36] v8 确认 N=2 → 第 3 路被拦（达到上限 2）', r3.started, false)
      check('[36] v8 确认 N=2 → 第 3 路错误信息说明「已确认的并发上限是 2 路」',
        r3.error.includes('已确认的并发上限') && r3.error.includes('2 路'), true)
      check('[36] v8 确认 N=2 → 在跑数计为 2（第 3 路未增加）', inFlightCount(agent), 2)
    }
    {
      const ctx = makeGateCtx()
      installConcurrencyGate(ctx)
      const agent = makeGateAgent('gate-confirmed-n1')
      resetConcurrencyConfirmation()
      markConcurrencyConfirmed(agent, 1)
      const r1 = await dispatch(ctx, agent, { stayRunning: true })
      const r2 = await dispatch(ctx, agent, { stayRunning: true })
      check('[36] v8 确认 N=1（只派 1 路）→ 第 1 路放行', r1.started, true)
      check('[36] v8 确认 N=1（只派 1 路）→ 第 2 路被拦（恰好放行 1 路）', r2.started, false)
    }

    // ── 5. 非委派工具 → 永不拦 ──
    {
      const ctx = makeGateCtx()
      installConcurrencyGate(ctx)
      const agent = makeGateAgent('gate-non-delegation')
      resetConcurrencyConfirmation()
      // 先让一个子代理在跑
      await dispatch(ctx, agent, { stayRunning: true })
      let ran = false
      await ctx.gate({ name: 'read', agent, arguments: {} }, async () => { ran = true })
      check('[36] 非委派工具（read）→ 不拦', ran, true)
    }

    // ── 6. 拿不到 session 标识 → 放行 ──
    //
    // D-02（第九轮审计 D lane 变异验证）：旧版本只断言"放行"，是**恒真**的——
    // 删掉 gate.mjs 里 `key === undefined` 的降级分支后，代码会走到
    // isConcurrencyConfirmed → sweepExpired(undefined) → countActive(undefined) → 0，
    // 结论同样是放行，所以整份测试仍全绿，降级分支没有任何测试保护。
    //
    // 修法：不靠"最终结果"区分（两条路径结果相同），而是直接观测**降级分支独有的副作用**：
    //   ① 该分支是唯一会打 'no-session-key' 告警的地方（warnOnce 的可见痕迹）；
    //   ② 该分支直接给出 verdict，**不会**再调 isConcurrencyConfirmed(agent)——
    //      后者会重新读一次 agent.session（见 sessionKeyOf），
    //      因此用 getter 计数即可证明"确认判定没有被咨询过"。
    // 删掉降级分支后，①变 0 条、②变 2 次，两条断言都会红。
    {
      const ctx = makeGateCtx()
      installConcurrencyGate(ctx)
      resetConcurrencyConfirmation()
      /** 捕获 gate 的 warn（降级分支唯一的可见痕迹）。 */
      const warnings = []
      ctx.logger = { warn: (message) => warnings.push(String(message)) }
      const sessionWarns = () => warnings.filter((line) => line.includes('拿不到 agent.session.id'))

      // 反向对照：有 session 标识的正常 agent 不走降级分支 → 不应出现该 warn。
      // 没有这条对照，"warn 恰好出现"就无法证明它来自降级分支。
      const normalAgent = makeGateAgent('gate-no-session-control')
      let normalRan = false
      await ctx.gate({ name: 'subagent', agent: normalAgent, arguments: {} }, async () => { normalRan = true })
      check('[36] 对照：有 session 标识时不走降级分支（无 no-session warn）', sessionWarns().length, 0)
      check('[36] 对照：正常 agent 照常放行', normalRan, true)

      // 被测 agent：session 存在但取不到 id（sessionKeyOf → undefined）。
      // session 用 getter 计数，用来观测"降级分支没有再调一次 sessionKeyOf"。
      let sessionReads = 0
      const sessionWithoutId = {}
      const agent = {
        get session() { sessionReads += 1; return sessionWithoutId },
      }
      let ran = false
      await ctx.gate({ name: 'subagent', agent, arguments: {} }, async () => { ran = true })
      check('[36] 拿不到 session 标识 → 放行（查不了不等于不能用）', ran, true)
      // ① 降级分支留下痕迹：删掉该分支 → 0 条 → 红。
      check('[36] 拿不到 session 标识 → 走的是降级分支（留下 no-session warn）',
        sessionWarns().length, 1)
      // ② 降级分支不咨询确认判定：删掉该分支 → 多读一次 session → 2 → 红。
      check('[36] 拿不到 session 标识 → 不进入确认判定（session 只被读 1 次）',
        sessionReads, 1)
    }

    // ── 7. enabled:false → 永不拦 ──
    {
      const ctx = makeGateCtx()
      installConcurrencyGate(ctx, { enabled: false })
      const agent = makeGateAgent('gate-disabled')
      resetConcurrencyConfirmation()
      const first = await dispatch(ctx, agent, { stayRunning: true })
      const second = await dispatch(ctx, agent, { stayRunning: true })
      check('[36] enabled:false → 第 1 路放行', first.started, true)
      check('[36] enabled:false → 第 2 路也放行', second.started, true)
      check('[36] enabled:false → 不计在跑数', inFlightCount(agent), 0)
    }

    // ── 8. 多 session 隔离 ──
    {
      const ctx = makeGateCtx()
      installConcurrencyGate(ctx)
      const agentA = makeGateAgent('gate-session-a')
      const agentB = makeGateAgent('gate-session-b')
      resetConcurrencyConfirmation()
      markConcurrencyConfirmed(agentA)
      await dispatch(ctx, agentA, { stayRunning: true })
      const secondA = await dispatch(ctx, agentA, { stayRunning: true })
      const firstB = await dispatch(ctx, agentB, { stayRunning: true })
      const secondB = await dispatch(ctx, agentB, { stayRunning: true })
      check('[36] 多 session：A 已确认 → 第 2 路放行', secondA.started, true)
      check('[36] 多 session：B 未确认 → 第 1 路放行', firstB.started, true)
      check('[36] 多 session：B 未确认 → 第 2 路被拦', secondB.started, false)
    }

    // ── 9. R1-06 回归：不回退 agent.id（防串号）──
    {
      const ctx = makeGateCtx()
      installConcurrencyGate(ctx)
      resetConcurrencyConfirmation()
      const agentA = { id: 'shared-id', session: { id: 'sess-A' } }
      const agentB = { id: 'shared-id', session: { id: 'sess-B' } }
      markConcurrencyConfirmed(agentA)
      const firstB = await dispatch(ctx, agentB, { stayRunning: true })
      check('[36] R1-06：A 的确认不影响 B（B 第 1 路本就放行）', firstB.started, true)
      check('[36] R1-06：B 的在跑数独立计为 1', inFlightCount(agentB), 1)
    }

    // ── 10. R1-07 回归：subagentx 不是委派工具 ──
    {
      const ctx = makeGateCtx()
      installConcurrencyGate(ctx)
      const agent = makeGateAgent('gate-name')
      resetConcurrencyConfirmation()
      await dispatch(ctx, agent, { stayRunning: true })
      let xRan = false
      await ctx.gate({ name: 'subagentx', agent, arguments: {} }, async () => { xRan = true })
      check('[36] R1-07：subagentx 不被当作委派工具', xRan, true)
    }

    // ── 11. R3-01 回归：ask:false 不得自动解锁 ──
    {
      const { readFileSync } = await import('node:fs')
      const toolsSource = readFileSync(new URL('./lib/tools.mjs', PLUGIN_URL), 'utf8')
      check('[36] R3-01：ask:false 分支不调用 markConcurrencyConfirmed',
        /if \(args\?\.ask === false\) \{\s*markConcurrencyConfirmed/.test(toolsSource), false)
      // A-02（P1）同批：ask:false 分支的返回值外包了一层 withTruncationNotice（超长输入
      // 追加截断标注），但语义不变 —— 仍然「只返回报告、不解锁」。断言按语义改向：
      // 不再钉死 return 的右侧字面量，而是钉死「ask:false 分支的 return 语句存在且
      // 其表达式只引用报告（report / withTruncationNotice(report…)），不夹带任何
      // 解锁调用」。判别力不降：若有人把 markConcurrencyConfirmed 塞进这一行，
      // 第一条断言（不调用）与本条（表达式不含 mark）会同时变红。
      check('[36] R3-01：ask:false 分支只返回报告（不得夹带解锁调用）',
        /if \(args\?\.ask === false\) return (?![^\n]*markConcurrencyConfirmed)[^\n]*\breport\b/.test(toolsSource), true)
      check('[36] 解锁判定读 confirmed 字段',
        toolsSource.includes('confirmation.confirmed === true'), true)
      check('[36] 解锁判定不依赖 text 前缀',
        toolsSource.includes("confirmation.text.startsWith('⚠')"), false)
    }

    // ── 12. R2-04 回归：卸载清理必须接线 ──
    {
      const { readFileSync } = await import('node:fs')
      const indexSource = readFileSync(new URL('./lib/index.js', PLUGIN_URL), 'utf8')
      check('[36] R2-04：installConcurrencyGate 的返回值被接住',
        /const disposeConcurrencyGate = installConcurrencyGate\(ctx\)/.test(indexSource), true)
      check('[36] R2-04：清理函数注册进 ctx.effect',
        indexSource.includes('ctx.effect(() => disposeConcurrencyGate)'), true)
      // 清理函数真的能清空确认状态：用「已确认则第 2 路放行」间接观测
      const ctx = makeGateCtx()
      const dispose = installConcurrencyGate(ctx)
      const agent = makeGateAgent('gate-dispose')
      resetConcurrencyConfirmation()
      markConcurrencyConfirmed(agent)
      const beforeDispose = await dispatch(ctx, agent, { stayRunning: true })
      const beforeSecond = await dispatch(ctx, agent, { stayRunning: true })
      check('[36] R2-04：dispose 前已确认 → 第 2 路放行', beforeSecond.started, true)
      check('[36] R2-04：dispose 前第 1 路放行', beforeDispose.started, true)
      dispose()
      // dispose 清空确认状态 + 在跑数；重新走一遍，第 2 路应被拦
      resetConcurrencyConfirmation()
      const afterFirst = await dispatch(ctx, agent, { stayRunning: true })
      const afterSecond = await dispatch(ctx, agent, { stayRunning: true })
      check('[36] R2-04：dispose 后第 1 路放行', afterFirst.started, true)
      check('[36] R2-04：dispose 后未确认 → 第 2 路被拦', afterSecond.started, false)
    }
}
/** 原 test.mjs 行 3372-3393（22 行）。 */
export async function part15() {
  // ── [37] round-8：进度面板硬闸（todo-gate.mjs）──
  //
  // 设计见 19-进度硬闸设计/00-设计.md。核心判据：
  //   todo_write 会同步 append 'todo/write' 会话事件；todos 投影在 turn/start 重置。
  //   因此「本轮是否写过 todo」是精确可观测的硬信号。
  //
  // 只拦真并发（已有子代理在跑）：单路派发不需要进度面板，
  // 且允许"先派一个探索、再规划"——无条件拦会误伤（round-7 v2 的教训）。
  sectionMark('[37] round-8：进度面板硬闸')
  {
    const {
      installTodoGate, resetTodoGateState, hasTodoThisTurn, setTodoSeen, runningCount,
      pendingDispatchCount,
    } = await import('../lib/todo-gate.mjs')

    /**
     * 最小 ctx：记录监听器，并支持按事件名触发。
     *
     * W2-F-13 后半：真实 cordis 的 ctx.on 返回 disposer；旧 mock 不返回也不记录，
     * 于是「卸载清理」只测到内存表被清空，测不到 7 个监听器是否真的摘掉。
     * 现在 on 返回可摘除该 handler 的 disposer，并记录每次 off 调用。
     */
  return { installTodoGate, resetTodoGateState, hasTodoThisTurn, setTodoSeen, runningCount, pendingDispatchCount }
  }
}
/** 原 test.mjs 行 3394-3776（383 行）。 */
export async function part16(shared) {
  const { installTodoGate, resetTodoGateState, hasTodoThisTurn, setTodoSeen, runningCount, pendingDispatchCount } = shared
    const makeTodoCtx = () => {
      const byEvent = new Map()
      const offCalls = []
      return {
        byEvent,
        offCalls,
        on(event, fn) {
          if (!byEvent.has(event)) byEvent.set(event, [])
          byEvent.get(event).push(fn)
          return () => {
            const list = byEvent.get(event) ?? []
            const index = list.indexOf(fn)
            if (index >= 0) list.splice(index, 1)
            offCalls.push(event)
          }
        },
        emit(event, ...payload) {
          for (const fn of byEvent.get(event) ?? []) fn(...payload)
        },
        get gate() { return (byEvent.get('tools/execute') ?? [])[0] },
        get post() { return (byEvent.get('tools/post-execute') ?? [])[0] },
        logger: { warn: () => {} },
      }
    }
    /** 当前在位的监听器总数（卸载断言用）。 */
    const listenerCountOf = (ctx) => [...ctx.byEvent.values()].reduce((sum, list) => sum + list.length, 0)
    const makeAgent = (id) => ({ session: { id } })

    /** 模拟一次派发：可选先写 todo、可选让子代理留在跑。 */
    // round-9（E-02 修复）：有效进度面板的判定从「写过任意 todo/write」
    // 收紧为「至少 2 条，且至少 1 条 in_progress」。
    //
    // 原因（第八轮审计 E-02 实测）：旧判定只看 event.type，模型写一条
    // {content:"x",status:"pending"} 甚至空数组 [] 就能绕过整个硬闸，
    // 而面板侧同一份数据 percent=0 —— 闸以为有面板、面板显示 0%。
    const VALID_PANEL = [
      { content: '审查模块 A', status: 'in_progress' },
      { content: '审查模块 B', status: 'pending' },
    ]

    // round-13（B1-P0-1 同源）：本闸与并发闸是同源实现，旧 mock 同样是"工具体内同步
    // emit subagent/start"，于是第 2 路进入时第 1 路已经计数 → 掩盖了真实时序下的竞态
    // （官方 batch 调度器并发启动同批调用，start 在多层 await 之后才 emit）。
    // 现在默认先 await 2 个 microtask 再 emit；fail 模拟宿主 rollbackUnpublished。
    const TODO_MICROTASKS_BEFORE_START = 2
    const settleMicrotasks = async (count) => {
      for (let index = 0; index < count; index += 1) await Promise.resolve()
    }
    let todoRunSeq = 0
    const dispatch = async (ctx, agent, {
      writeTodo = false,
      stayRunning = true,
      todos,
      fail = false,
      microtasksBeforeStart = TODO_MICROTASKS_BEFORE_START,
    } = {}) => {
      const sessionId = agent.session.id
      if (writeTodo) {
        // 真实 todo_write 会同步 append 会话事件 → 本闸的 session/event 监听器收到
        ctx.emit('session/event', { id: sessionId }, { type: 'todo/write', data: { todos: todos ?? VALID_PANEL } })
      }
      let started = false
      let toolFailed = false
      let error = ''
      const runId = 'trun-' + (todoRunSeq += 1)
      try {
        await ctx.gate({ name: 'subagent', agent, arguments: {} }, async () => {
          started = true
          await settleMicrotasks(microtasksBeforeStart)
          ctx.emit('subagent/start', { runId, parentSessionId: sessionId, id: 'c-' + runId })
          if (fail) {
            toolFailed = true
            throw new Error('materialize failed: ' + runId)
          }
          return 'started'
        })
      } catch (caught) {
        error = String(caught?.message ?? caught)
      }
      if (!stayRunning && started && !fail) {
        // 刻意只发 id、不发 runId：保留 endRun 的「无 runId → 结束最早那一路」兜底分支的覆盖
        ctx.emit('subagent/end', { parentSessionId: sessionId, id: 'legacy-end' })
      }
      return { started, error, runId, toolFailed }
    }

    // ── 1. 单路派发（无 todo）→ 放行（防误伤）──
    {
      const ctx = makeTodoCtx()
      installTodoGate(ctx)
      resetTodoGateState()
      const agent = makeAgent('todo-single')
      const first = await dispatch(ctx, agent, { writeTodo: false, stayRunning: false })
      const second = await dispatch(ctx, agent, { writeTodo: false, stayRunning: false })
      check('[37] 单路派发（无 todo）→ 放行', first.started, true)
      check('[37] 串行第二路（仍无 todo）→ 也放行（不误伤）', second.started, true)
    }

    // ── 2. 真并发 + 无 todo → 拦 ──
    {
      const ctx = makeTodoCtx()
      installTodoGate(ctx)
      resetTodoGateState()
      const agent = makeAgent('todo-concurrent')
      const first = await dispatch(ctx, agent, { writeTodo: false, stayRunning: true })
      const second = await dispatch(ctx, agent, { writeTodo: false, stayRunning: true })
      check('[37] 第 1 路（无 todo，单路）→ 放行', first.started, true)
      check('[37] 第 2 路（真并发 + 无 todo）→ 被拦截', second.started, false)
      check('[37] 拦截文案要求先调用 todo_write', second.error.includes('todo_write'), true)
      check('[37] 拦截文案说明与 team_task_* 不是二选一', second.error.includes('不是二选一'), true)
      check('[37] 拦截文案说明单路不受影响', second.error.includes('单路派发不受本闸影响'), true)
    }

    // ── 2b. B1-P0-1（同源）：真实时序下同批两路并发 → 第 2 路必须被拦 ──
    //
    // 本闸与并发闸是同源实现（都只数 emit 过的 subagent/start），所以同样被 batch
    // 调度器的并发启动 + start 的多层 await 打穿：C2 的 N-2 结论是「真实时序下两道闸
    // 双双失效」。修法与 gate.mjs 同构（在途占位），业务判据不变。
    {
      const ctx = makeTodoCtx()
      installTodoGate(ctx)
      resetTodoGateState()
      const agent = makeAgent('todo-batch-race')
      const [first, second] = await Promise.all([
        dispatch(ctx, agent, { writeTodo: false, stayRunning: true }),
        dispatch(ctx, agent, { writeTodo: false, stayRunning: true }),
      ])
      check('[37] B1-P0-1 同源：同批 2 路并发（真实时序）→ 第 1 路放行', first.started, true)
      check('[37] B1-P0-1 同源：同批 2 路并发（真实时序）→ 第 2 路被拦（旧实现两路全放行）',
        second.started, false)
      check('[37] B1-P0-1 同源：拦截文案仍要求先写 todo_write',
        second.error.includes('todo_write'), true)
      check('[37] B1-P0-1 同源：批次结束后不残留派发占位',
        pendingDispatchCount(agent), 0)
    }

    // ── 2c. B1-P1-2（同源）：失败一路的回滚不得误删兄弟的 run ──
    {
      const ctx = makeTodoCtx()
      installTodoGate(ctx)
      resetTodoGateState()
      const agent = makeAgent('todo-rollback-sibling')
      // 先写有效面板 → 两路都能真正进入工具体
      const [first, second] = await Promise.all([
        dispatch(ctx, agent, { writeTodo: true, stayRunning: true }),
        dispatch(ctx, agent, { writeTodo: false, stayRunning: false, fail: true }),
      ])
      check('[37] B1-P1-2 同源：兄弟 A 正常放行', first.started, true)
      check('[37] B1-P1-2 同源：失败一路确实 emit 之后才抛', second.toolFailed, true)
      check('[37] B1-P1-2 同源：A 的 run 没被 B 的回滚删掉（旧实现会掉到 0）',
        runningCount(agent), 1)
      check('[37] B1-P1-2 同源：回滚后不残留派发占位', pendingDispatchCount(agent), 0)
    }

    // ── 3. 真并发 + 已写 todo → 放行 ──
    {
      const ctx = makeTodoCtx()
      installTodoGate(ctx)
      resetTodoGateState()
      const agent = makeAgent('todo-written')
      const first = await dispatch(ctx, agent, { writeTodo: true, stayRunning: true })
      const second = await dispatch(ctx, agent, { writeTodo: true, stayRunning: true })
      check('[37] 已写 todo → 第 1 路放行', first.started, true)
      check('[37] 已写 todo → 真并发第 2 路也放行', second.started, true)
      check('[37] hasTodoThisTurn 为 true', hasTodoThisTurn(agent), true)
    }

    // ── 4. turn/start 重置 → 新的一轮又要 todo ──
    {
      const ctx = makeTodoCtx()
      installTodoGate(ctx)
      resetTodoGateState()
      const agent = makeAgent('todo-turn-reset')
      const sessionId = agent.session.id
      await dispatch(ctx, agent, { writeTodo: true, stayRunning: true })
      check('[37] 第 1 轮写过 todo → 状态为 true', hasTodoThisTurn(agent), true)
      // 新一轮开始（官方 todos 投影在此刻置 null）
      ctx.emit('session/event', { id: sessionId }, { type: 'turn/start', data: {} })
      check('[37] turn/start 后 todo 状态重置为 false', hasTodoThisTurn(agent), false)
      // round-9（A-01 修复）：turn/start 现在也会清空上一轮的在跑记录。
      //
      // 旧语义下这里断言"新一轮无 todo + 上一轮在跑 → 被拦"，但那正是 A-01 的缺陷：
      // 用户上一轮的长任务还没跑完，这一轮任何单路委派都会被拒（而文案还骗模型说单路没事）。
      // 修复后：新一轮只统计本轮 start 的 run，所以单路派发正常放行。
      check('[37] A-01 回归：turn/start 后上一轮的在跑记录已清空', runningCount(agent), 0)
      const first = await dispatch(ctx, agent, { writeTodo: false, stayRunning: true })
      check('[37] A-01 回归：新一轮单路派发不被误拦', first.started, true)
      // 但同一轮内再派第 2 路，仍必须被拦（闸的核心职责不变）
      const second = await dispatch(ctx, agent, { writeTodo: false, stayRunning: true })
      check('[37] 同轮第 2 路（无有效面板）→ 仍被拦', second.started, false)
    }

    // ── 5. 非委派工具 → 不拦 ──
    {
      const ctx = makeTodoCtx()
      installTodoGate(ctx)
      resetTodoGateState()
      const agent = makeAgent('todo-non-delegation')
      await dispatch(ctx, agent, { writeTodo: false, stayRunning: true })
      let ran = false
      await ctx.gate({ name: 'read', agent, arguments: {} }, async () => { ran = true })
      check('[37] 非委派工具（read）→ 不拦', ran, true)
    }

    // ── 6. todoGate:false → 不拦 ──
    //
    // D-03（第九轮审计 D lane 变异验证）：旧版本这一节**从未 emit 过 todo/write**，
    // 于是 hasTodoThisTurn 恒为 false —— 删掉 todo-gate.mjs 里 `if (!enabled) return`
    // 后断言依然成立，测试全绿，enabled 开关没有任何测试保护。
    //
    // 修法：真的写一次**有效**进度面板（VALID_PANEL：2 条且含 in_progress），
    // 再断言 enabled:false 时状态仍为 false；顺带断言运行记录同样不被跟踪。
    {
      const ctx = makeTodoCtx()
      installTodoGate(ctx, { enabled: false })
      resetTodoGateState()
      const agent = makeAgent('todo-disabled')
      const first = await dispatch(ctx, agent, { writeTodo: false, stayRunning: true })
      const second = await dispatch(ctx, agent, { writeTodo: false, stayRunning: true })
      check('[37] enabled:false → 第 1 路放行', first.started, true)
      check('[37] enabled:false → 真并发第 2 路也放行', second.started, true)
      // 关键：真的写一次有效面板。若 session/event 监听器里的 enabled 检查被删，
      // 这里会把本轮状态置为 true，下面的断言立刻变红。
      ctx.emit('session/event', { id: agent.session.id },
        { type: 'todo/write', data: { todos: VALID_PANEL } })
      // 标签保持原样（其它 lane 的报告按此引用），但断言已改为"真写过有效面板后仍为 false"。
      check('[37] enabled:false → 不跟踪 todo 状态',
        hasTodoThisTurn(agent), false)
      // 同理：subagent/start 的 enabled 检查被删 → 这里会记成 1。
      check('[37] enabled:false → 不记录在跑子代理', runningCount(agent), 0)
    }

    // ── 7. 多 session 隔离 ──
    {
      const ctx = makeTodoCtx()
      installTodoGate(ctx)
      resetTodoGateState()
      const agentA = makeAgent('todo-sess-a')
      const agentB = makeAgent('todo-sess-b')
      await dispatch(ctx, agentA, { writeTodo: true, stayRunning: true })
      const firstB = await dispatch(ctx, agentB, { writeTodo: false, stayRunning: true })
      const secondB = await dispatch(ctx, agentB, { writeTodo: false, stayRunning: true })
      check('[37] A 写过 todo 不影响 B 的判定（B 第 1 路放行）', firstB.started, true)
      check('[37] B 自己没写 todo → 第 2 路被拦', secondB.started, false)
      check('[37] A 的 todo 状态仍为 true', hasTodoThisTurn(agentA), true)
    }

    // ── 8. 软提醒：委派结束仍无 todo → 注入 notice ──
    {
      const ctx = makeTodoCtx()
      installTodoGate(ctx)
      resetTodoGateState()
      const agent = makeAgent('todo-notice')
      const notice = await ctx.post(
        { name: 'subagent', agent, arguments: {} },
        {},
        async () => ({ kind: 'accept' }),
      )
      const text = notice.additionalContexts?.[0]?.content?.[0]?.text ?? ''
      check('[37] 缺 todo 时注入提醒', text.includes('本轮尚未建立进度面板'), true)
      check('[37] 提醒说明 team_task_* 不是进度面板', text.includes('不是给用户看的进度面板'), true)
      check('[37] 提醒 form 是 snapshot', notice.additionalContexts?.[0]?.source?.form, 'snapshot')
    }

    // ── 8b. t4 F7：失败委派不注入软提醒，且不污染去重（同轮后续成功仍提醒）──
    //
    // 修前读 downstream?.isError（PostToolDecision 无此字段）恒 false → 失败委派照样注入提醒，
    // 且写入 (session,turn) 去重表，同轮后续真实成功的委派反被吞掉。
    {
      const ctx = makeTodoCtx()
      installTodoGate(ctx)
      resetTodoGateState()
      const agent = makeAgent('todo-notice-failed')
      const failedOut = await ctx.post(
        { name: 'subagent', agent, arguments: {} },
        { isError: true, error: { message: 'child model selection is disabled' } },
        async () => ({ kind: 'accept' }),
      )
      check('[37] F7：失败委派（result.isError）不注入软提醒', (failedOut.additionalContexts ?? []).length, 0)
      // 关键：失败没有写 lastNoticeTurnBySession 去重 → 同轮随后的成功委派仍能得到提醒
      const okOut = await ctx.post(
        { name: 'subagent', agent, arguments: {} },
        { isError: false },
        async () => ({ kind: 'accept' }),
      )
      check('[37] F7：失败不污染去重，同轮后续成功委派仍注入提醒', (okOut.additionalContexts ?? []).length, 1)
      // 对照：downstream.kind==='block' 也视为失败、不注入
      const blockedOut = await ctx.post(
        { name: 'subagent', agent: makeAgent('todo-notice-block'), arguments: {} },
        { isError: false },
        async () => ({ kind: 'block' }),
      )
      check('[37] F7：downstream.kind===block 也视为失败、不注入', (blockedOut.additionalContexts ?? []).length, 0)
    }

    // ── 9. 软提醒：已写 todo → 不注入 ──
    {
      const ctx = makeTodoCtx()
      installTodoGate(ctx)
      resetTodoGateState()
      const agent = makeAgent('todo-notice-skip')
      setTodoSeen(agent, true)
      const notice = await ctx.post(
        { name: 'subagent', agent, arguments: {} },
        {},
        async () => ({ kind: 'accept' }),
      )
      check('[37] 已写 todo → 不注入提醒',
        (notice.additionalContexts ?? []).length, 0)
    }

    // ── 10. 卸载清理已接线 ──
    {
      const { readFileSync } = await import('node:fs')
      const indexSource = readFileSync(new URL('./lib/index.js', PLUGIN_URL), 'utf8')
      check('[37] installTodoGate 的返回值被接住',
        /const disposeTodoGate = installTodoGate\(ctx\)/.test(indexSource), true)
      check('[37] 清理函数注册进 ctx.effect',
        indexSource.includes('ctx.effect(() => disposeTodoGate)'), true)
      // 清理真的生效
      const ctx = makeTodoCtx()
      const dispose = installTodoGate(ctx)
      const agent = makeAgent('todo-dispose')
      resetTodoGateState()
      setTodoSeen(agent, true)
      // W2-F-13 后半：7 个监听器（session/event、subagent/start、subagent/end、
      // 3× tools/execute、tools/post-execute）必须真的被摘掉 —— 只清内存表不算清理。
      check('[37] installTodoGate 注册 7 个监听器（卸载断言前置）', listenerCountOf(ctx), 7)
      check('[37] dispose 前状态为 true', hasTodoThisTurn(agent), true)
      dispose()
      check('[37] dispose 后 7 个监听器全部摘除（W2-F-13：旧断言只查状态）', listenerCountOf(ctx), 0)
      check('[37] dispose 对每个 on 返回的 disposer 各调一次（共 7 次）', ctx.offCalls.length, 7)
      check('[37] dispose 后状态被清空', hasTodoThisTurn(agent), false)
    }

    // ── 10b. E-02 回归：占位 todo 不得绕过硬闸 ──
    //
    // 第八轮审计 E-02（Lead 亲验）：旧判定只看 event.type，模型写一条
    // {content:"x",status:"pending"} 甚至空数组 [] 就能解锁整个硬闸，
    // 而面板侧同一份数据 percent=0 —— 闸以为有面板、面板显示 0%。
    // 现在要求「至少 2 条，且至少 1 条 in_progress」。
    {
      const cases = [
        { label: '空数组 []', todos: [] },
        { label: '单条 pending', todos: [{ content: 'x', status: 'pending' }] },
        // 这一条守 MIN_TODO_ITEMS：单条 in_progress 只满足「有 in_progress」，
        // 但条数不足 2。若把 MIN_TODO_ITEMS 降为 1，这条断言会变红（M13 变异）。
        { label: '单条 in_progress（条数不足）', todos: [{ content: 'x', status: 'in_progress' }] },
        { label: '2 条全 pending', todos: [{ content: 'a', status: 'pending' }, { content: 'b', status: 'pending' }] },
        { label: '2 条全 completed', todos: [{ content: 'a', status: 'completed' }, { content: 'b', status: 'completed' }] },
      ]
      for (const testCase of cases) {
        const ctx = makeTodoCtx()
        installTodoGate(ctx)
        resetTodoGateState()
        const agent = makeAgent('todo-bypass-' + testCase.label)
        await dispatch(ctx, agent, { writeTodo: false, stayRunning: true })
        ctx.emit('session/event', { id: agent.session.id }, { type: 'todo/write', data: { todos: testCase.todos } })
        const second = await dispatch(ctx, agent, { writeTodo: false, stayRunning: true })
        check('[37] E-02 回归：' + testCase.label + ' 不算有效面板 → 仍被拦', second.started, false)
      }
      // 正向：真正有效的面板必须放行
      const ctx = makeTodoCtx()
      installTodoGate(ctx)
      resetTodoGateState()
      const agent = makeAgent('todo-bypass-valid')
      await dispatch(ctx, agent, { writeTodo: false, stayRunning: true })
      ctx.emit('session/event', { id: agent.session.id }, { type: 'todo/write', data: { todos: VALID_PANEL } })
      const second = await dispatch(ctx, agent, { writeTodo: false, stayRunning: true })
      check('[37] E-02 回归：2 条且含 in_progress → 有效面板，放行', second.started, true)
    }

    // ── 11. 与并发闸的独立性 ──
    {
      const ctx = makeTodoCtx()
      installTodoGate(ctx)
      resetTodoGateState()
      const agent = makeAgent('todo-independence')
      // 写 todo 但不确认并发：进度闸放行、并发闸仍会拦（两者独立）
      await dispatch(ctx, agent, { writeTodo: true, stayRunning: true })
      check('[37] 写过 todo → 进度闸放行', hasTodoThisTurn(agent), true)
      check('[37] 在跑数独立维护为 1', runningCount(agent), 1)
    }
}
/** 原 test.mjs 行 3779-4126（348 行）。 */
export async function part17() {
  // ── [38] round-9：三条 P1 修复的鉴别力断言 ──
  //
  // 为什么需要单独一节：F1 lane 用变异验证发现，把下面三条修复**逐个撤销**后，
  // 旧的 test.mjs 仍然 495/0 全绿 —— 修复没有测试保护。
  //
  // 根因是旧脚手架的盲区：
  //   ① subagent/start 不带 runId → 走 id 退化路径，测不到「end 按 runId 精确删除」
  //   ② 从不 emit turn/start → 测不到「上一轮 run 出清」
  //
  // 本节每条断言都直接对应一个修复点，撤销修复必然变红。
  sectionMark('[38] round-9：P1 修复的鉴别力断言')
  {
    const { installConcurrencyGate, resetConcurrencyConfirmation, inFlightCount } =
      await import('../lib/gate.mjs')

    // ⚠️ 关键：真实 Cordis 的 session/event 监听器签名是 (session, event) —— 两个参数。
    // 旧版 emit 只转发一个 payload，导致 turn/start 永远传不进闸，
    // A-01 的修复完全测不到（这正是 F1 报告的覆盖缺口根源）。
    // 这里改成变参转发，与真实签名对齐。
    const makeCtx = () => {
      const byEvent = new Map()
      return {
        byEvent,
        on(event, fn) {
          if (!byEvent.has(event)) byEvent.set(event, [])
          byEvent.get(event).push(fn)
        },
        emit(event, ...payload) {
          for (const fn of byEvent.get(event) ?? []) fn(...payload)
        },
        get gate() { return (byEvent.get('tools/execute') ?? [])[0] },
        logger: { warn: () => {} },
      }
    }
    const makeAgent = (id) => ({ session: { id } })

    let seq = 0
    const fire = async (ctx, agent, { stayRunning = true, runId } = {}) => {
      const sid = agent.session.id
      const rid = runId ?? 'r-' + (seq += 1)
      let started = false
      let error = ''
      try {
        await ctx.gate({ name: 'subagent', agent, arguments: {} }, async () => {
          started = true
          ctx.emit('subagent/start', { runId: rid, provider: 'mock', parentSessionId: sid, id: 'c-' + rid, local: true })
          return 'ok'
        })
      } catch (caught) {
        error = String(caught?.message ?? caught)
      }
      if (!stayRunning && started) {
        ctx.emit('subagent/end', { runId: rid, parentSessionId: sid, id: 'c-' + rid })
      }
      return { started, error, runId: rid }
    }
    // session/event 是 (session, event) 双参：session 对象 + 事件对象
    const nextTurn = (ctx, agent, turn) => {
      ctx.emit('session/event', agent.session, { type: 'turn/start', data: turn === undefined ? {} : { turn } })
    }

    // ── 38.1 A-01：turn/start 必须出清上一轮的 run ──
    //
    // 撤销 turn/start 清理 → 第 2 轮单路被误拦 → 红。
    {
      const ctx = makeCtx()
      installConcurrencyGate(ctx)
      resetConcurrencyConfirmation()
      const agent = makeAgent('p1-a01')
      const first = await fire(ctx, agent, { stayRunning: true })
      check('[38] A-01：第 1 轮单路放行', first.started, true)
      check('[38] A-01：第 1 轮后有 1 个在跑 run', inFlightCount(agent), 1)
      nextTurn(ctx, agent, 2)
      check('[38] A-01：turn/start 后上一轮 run 已出清（关键）', inFlightCount(agent), 0)
      const second = await fire(ctx, agent, { stayRunning: true })
      check('[38] A-01：新一轮单路不被误拦（撤销修复则红）', second.started, true)
    }

    // ── 38.2 A-02：孤儿 start 最多锁死自己那一轮，下一轮自愈 ──
    //
    // 撤销 turn/start 清理 → 孤儿永久残留 → 后续单路全被拦 → 红。
    {
      const ctx = makeCtx()
      installConcurrencyGate(ctx)
      resetConcurrencyConfirmation()
      const agent = makeAgent('p1-a02')
      const sid = agent.session.id
      // 造一个只 start 不 end 的孤儿（模拟宿主 rollbackUnpublished 路径）
      ctx.emit('subagent/start', { runId: 'orphan', provider: 'mock', parentSessionId: sid, id: 'c-orphan', local: true })
      const sameTurn = [await fire(ctx, agent), await fire(ctx, agent)]
      check('[38] A-02：孤儿所在轮，单路被拦（正确语义：确实有 run 在跑）',
        sameTurn.map((r) => r.started), [false, false])
      nextTurn(ctx, agent, 2)
      // 关键断言：下一轮的**第 1 路**必须放行。
      // 修复前孤儿永久残留 → 第 1 路就被拦（这才是 A-02 的"永久锁死"）。
      // 第 2 路被拦是正确语义（本轮已有一路在跑 + 未确认）。
      const firstOfNextRound = await fire(ctx, agent)
      check('[38] A-02：下一轮第 1 路放行（撤销修复则永久锁死）', firstOfNextRound.started, true)
      // 再进一轮，验证"锁死"彻底解除：连续三轮的第 1 路都放行
      const rounds = [firstOfNextRound.started]
      for (let index = 0; index < 2; index += 1) {
        nextTurn(ctx, agent, 3 + index)
        rounds.push((await fire(ctx, agent)).started)
      }
      check('[38] A-02：连续三轮第 1 路都放行（无残留累加）', rounds, [true, true, true])
    }

    // ── 38.3 C3-02：重复 end 必须幂等，不得下溢 ──
    //
    // 撤销「end 按 runId 精确删除」→ 重复 end 抵消另一个 run → 下溢漏拦 → 红。
    {
      const ctx = makeCtx()
      installConcurrencyGate(ctx)
      resetConcurrencyConfirmation()
      const agent = makeAgent('p1-c302')
      const sid = agent.session.id
      ctx.emit('subagent/start', { runId: 'rA', provider: 'mock', parentSessionId: sid, id: 'cA', local: true })
      ctx.emit('subagent/start', { runId: 'rB', provider: 'mock', parentSessionId: sid, id: 'cB', local: true })
      check('[38] C3-02：2 个 run 在跑', inFlightCount(agent), 2)
      ctx.emit('subagent/end', { runId: 'rA', parentSessionId: sid, id: 'cA' })
      check('[38] C3-02：rA 结束后剩 1 个', inFlightCount(agent), 1)
      // 同一个 runId 再发一次 end（宿主异常路径可能重复 emit）
      ctx.emit('subagent/end', { runId: 'rA', parentSessionId: sid, id: 'cA' })
      check('[38] C3-02：重复 end 幂等，rB 仍在跑（撤销修复则下溢为 0）', inFlightCount(agent), 1)
      const third = await fire(ctx, agent)
      check('[38] C3-02：第 3 路仍被拦（下溢会导致漏拦）', third.started, false)
    }

    // ── 38.4 inFlightCount 只计本轮 ──
    {
      const ctx = makeCtx()
      installConcurrencyGate(ctx)
      resetConcurrencyConfirmation()
      const agent = makeAgent('p1-scope')
      const sid = agent.session.id
      // 直接 emit 两个 start（不经 fire，因为第 2 路会被闸拦下、不会真正启动）
      ctx.emit('subagent/start', { runId: 'q1', provider: 'mock', parentSessionId: sid, id: 'c1', local: true })
      ctx.emit('subagent/start', { runId: 'q2', provider: 'mock', parentSessionId: sid, id: 'c2', local: true })
      check('[38] 本轮 2 路 → 计数 2', inFlightCount(agent), 2)
      nextTurn(ctx, agent, 2)
      check('[38] 上一轮的 2 路不计入本轮 → 计数 0', inFlightCount(agent), 0)
    }

    // ── 38.5 TTL 兜底：宿主不发 turn/start 时孤儿也会被回收 ──
    //
    // 撤销 TTL 回收 → 孤儿永不释放 → 红。
    {
      const ctx = makeCtx()
      let fakeNow = 1_000_000
      installConcurrencyGate(ctx, { staleRunMs: 5_000, now: () => fakeNow })
      resetConcurrencyConfirmation()
      const agent = makeAgent('p1-ttl')
      const sid = agent.session.id
      ctx.emit('subagent/start', { runId: 'ttl-orphan', provider: 'mock', parentSessionId: sid, id: 'c-ttl', local: true })
      check('[38] TTL：孤儿刚起时计入', inFlightCount(agent), 1)
      fakeNow += 6_000
      check('[38] TTL：超时后被回收（撤销修复则永久残留）', inFlightCount(agent), 0)
      const after = await fire(ctx, agent)
      check('[38] TTL：回收后单路恢复放行', after.started, true)
    }

    // ── 38.6 sanityCap 逃生阀：异常多的在跑 run 降级放行 ──
    //
    // 撤销逃生阀 → end 大面积丢失时永久锁死 → 红。
    {
      const ctx = makeCtx()
      installConcurrencyGate(ctx, { sanityCap: 4 })
      resetConcurrencyConfirmation()
      const agent = makeAgent('p1-sanity')
      const sid = agent.session.id
      for (let index = 0; index < 5; index += 1) {
        ctx.emit('subagent/start', { runId: 's' + index, provider: 'mock', parentSessionId: sid, id: 'c' + index, local: true })
      }
      const escaped = await fire(ctx, agent)
      check('[38] sanityCap：超过上限时降级放行（撤销修复则永久锁死）', escaped.started, true)
    }

    // ── 38.7 无 runId 的旧载荷仍能工作（向后兼容）──
    //
    // 宿主老版本/第三方 provider 可能不发 runId，闸必须退化到 id 路径而不是崩溃。
    {
      const ctx = makeCtx()
      installConcurrencyGate(ctx)
      resetConcurrencyConfirmation()
      const agent = makeAgent('p1-norunid')
      const sid = agent.session.id
      ctx.emit('subagent/start', { parentSessionId: sid, id: 'legacy-1' })
      check('[38] 无 runId 的 start 仍被计数', inFlightCount(agent), 1)
      ctx.emit('subagent/end', { parentSessionId: sid, id: 'legacy-1' })
      check('[38] 无 runId 的 end 仍能释放', inFlightCount(agent), 0)
    }
  }

  // ── [39] round-10：完成即记录（completion.mjs）──
  //
  // 官方层面没有"子代理完成自动写 todo"的机制（已从 app.asar 全文确认：
  // todo 投影只认 todo/write 与 turn/start，整个插件里 subagent 出现 0 次）。
  // 所以由插件订阅 subagent/end，把**可验证的事实**注入给主 agent，
  // 由主 agent 自己写 todo —— 插件不替它猜，这是不产生幻觉的关键。
  sectionMark('[39] round-10：完成即记录')
  {
    const { installCompletionReminder, buildCompletionReminder } = await import('../lib/completion.mjs')
    /** 布尔断言：等价于 check(label, value, true)。 */
    const ok = (label, value) => check(label, Boolean(value), true)

    const makeCtx = () => {
      const byEvent = new Map()
      return {
        on(event, fn) {
          if (!byEvent.has(event)) byEvent.set(event, [])
          byEvent.get(event).push(fn)
        },
        emit(event, ...payload) {
          for (const fn of byEvent.get(event) ?? []) fn(...payload)
        },
        get end() { return (byEvent.get('subagent/end') ?? [])[0] },
        get post() { return (byEvent.get('tools/post-execute') ?? [])[0] },
        logger: { warn: () => {} },
      }
    }
    const makeAgent = (id) => ({ session: { id } })

    // ── 39.1 文案只陈述事实 ──
    {
      const text = buildCompletionReminder({ name: 'a-lane', stopReason: 'completed', summary: '审查完成，发现 3 个问题' })
      ok('39.1 含子代理名', text.includes('a-lane'))
      ok('39.1 含 stopReason', text.includes('completed'))
      ok('39.1 含摘要', text.includes('审查完成，发现 3 个问题'))
      ok('39.1 提示调 todo_write', text.includes('todo_write'))
      ok('39.1 提醒是整体替换', text.includes('整体替换'))
      ok('39.1 包在 system-reminder 里', text.startsWith('<system-reminder>'))
    }

    // ── 39.2 失败场景不得诱导谎报完成 ──
    {
      const text = buildCompletionReminder({ name: 'b-lane', stopReason: 'error', summary: '' })
      ok('39.2 明确说明没有正常完成', text.includes('没有正常完成'))
      ok('39.2 禁止谎报 completed', text.includes('不要为了') && text.includes('completed'))
      ok('39.2 建议如实记录', text.includes('如实记录'))
    }

    // ── 39.3 拿不到 stopReason 时不臆断 ──
    {
      const text = buildCompletionReminder({ name: 'c-lane' })
      ok('39.3 说明无法确定', text.includes('无法确定'))
      ok('39.3 不臆断', text.includes('不要臆断'))
      check('39.3 不出现 completed 建议', text.includes('把对应条目改为 completed'), false)
    }

    // ── 39.4 无名字时安全降级 ──
    {
      const text = buildCompletionReminder({})
      ok('39.4 无名字显示未命名', text.includes('（未命名）'))
    }

    // ── 39.5 摘要截断（防止挤占上下文）──
    {
      const long = 'x'.repeat(500)
      const text = buildCompletionReminder({ name: 'd', stopReason: 'completed', summary: long })
      check('39.5 长摘要被截断（带省略号）', text.includes('x'.repeat(160) + '…'), true)
      // 断言"确实截短了"：摘要行里最长的连续 x 串必须正好是 160
      const summaryLine = text.split('\n').find((line) => line.includes('最后一条回复')) ?? ''
      const longestRun = (summaryLine.match(/x+/g) ?? []).reduce((max, run) => Math.max(max, run.length), 0)
      check('39.5 摘要实际长度被截到 160（不是 500）', longestRun, 160)
    }

    // ── 39.6 端到端：end 事件 → post-execute 注入 ──
    {
      const ctx = makeCtx()
      installCompletionReminder(ctx)
      const agent = makeAgent('sess-e2e')
      ctx.emit('subagent/end', {
        runId: 'r1', parentSessionId: 'sess-e2e', id: 'c1',
        stopReason: 'completed',
        lastAssistantMessage: [{ type: 'text', text: '已完成审查' }],
      })
      const notice = await ctx.post({ name: 'subagent', agent, arguments: {} }, {}, async () => ({ kind: 'accept' }))
      const text = notice.additionalContexts?.[0]?.content?.[0]?.text ?? ''
      ok('39.6 注入了一条提醒', text.includes('已完成审查'))
      ok('39.6 标记为 snapshot', notice.additionalContexts?.[0]?.source?.form, 'snapshot')
      // 注入后应清空，不重复提醒
      const again = await ctx.post({ name: 'subagent', agent, arguments: {} }, {}, async () => ({ kind: 'accept' }))
      check('39.6 同一次完成只提醒一次', (again.additionalContexts ?? []).length, 0)
    }

    // ── 39.7 多路完成合并成一条 ──
    {
      const ctx = makeCtx()
      installCompletionReminder(ctx)
      const agent = makeAgent('sess-multi')
      for (let index = 1; index <= 3; index += 1) {
        ctx.emit('subagent/end', {
          runId: 'r' + index, parentSessionId: 'sess-multi', id: 'c' + index,
          stopReason: 'completed',
          lastAssistantMessage: [{ type: 'text', text: 'lane' + index + ' 完成' }],
        })
      }
      const notice = await ctx.post({ name: 'subagent', agent, arguments: {} }, {}, async () => ({ kind: 'accept' }))
      const text = notice.additionalContexts?.[0]?.content?.[0]?.text ?? ''
      ok('39.7 合并提醒说明有 3 个', text.includes('3 个子代理已结束'))
      ok('39.7 列出第 1 个', text.includes('lane1 完成'))
      ok('39.7 列出第 3 个', text.includes('lane3 完成'))
      check('39.7 只注入一条合并提醒', (notice.additionalContexts ?? []).length, 1)
    }

    // ── 39.8 不同 session 隔离 ──
    {
      const ctx = makeCtx()
      installCompletionReminder(ctx)
      ctx.emit('subagent/end', { runId: 'x', parentSessionId: 'sess-A', stopReason: 'completed', lastAssistantMessage: [] })
      const agentB = makeAgent('sess-B')
      const notice = await ctx.post({ name: 'subagent', agent: agentB, arguments: {} }, {}, async () => ({ kind: 'accept' }))
      check('39.8 A 的完成不提醒 B', (notice.additionalContexts ?? []).length, 0)
    }

    // ── 39.9 enabled:false 不提醒 ──
    {
      const ctx = makeCtx()
      installCompletionReminder(ctx, { enabled: false })
      const agent = makeAgent('sess-off')
      ctx.emit('subagent/end', { runId: 'y', parentSessionId: 'sess-off', stopReason: 'completed', lastAssistantMessage: [] })
      const notice = await ctx.post({ name: 'subagent', agent, arguments: {} }, {}, async () => ({ kind: 'accept' }))
      check('39.9 enabled:false 不注入', (notice.additionalContexts ?? []).length, 0)
    }

    // ── 39.10 非文本 block 安全跳过 ──
    {
      const text = buildCompletionReminder({
        name: 'e', stopReason: 'completed',
        summary: '',
      })
      check('39.10 无摘要时不出现"最后一条回复"', text.includes('它的最后一条回复'), false)
      // 载荷里混入 image block 不应崩
      const ctx = makeCtx()
      installCompletionReminder(ctx)
      let threw = false
      try {
        ctx.emit('subagent/end', {
          runId: 'z', parentSessionId: 'sess-img', stopReason: 'completed',
          lastAssistantMessage: [{ type: 'image', data: 'xxx' }, { type: 'text', text: '文字部分' }],
        })
      } catch { threw = true }
      check('39.10 混入非文本 block 不抛错', threw, false)
      const notice = await ctx.post({ name: 'subagent', agent: makeAgent('sess-img'), arguments: {} }, {}, async () => ({}))
      const out = notice.additionalContexts?.[0]?.content?.[0]?.text ?? ''
      ok('39.10 只取 text block', out.includes('文字部分'))
    }
  }
}
/** 原 test.mjs 行 4128-4273（146 行）。 */
export async function part18() {
  // ── [40] round-11：第 10 次审计发现的 4 个测试盲区 ──
  //
  // Lead 用"不在 test-mutation 里的新变异"扫描测试网，发现 4 处
  // **实现正确但测试抓不住回归**的地方。本节补上鉴别力断言。
  //
  // 这四条都不是实现 bug —— 当前实现是对的，但谁改坏了测试不会红。
  sectionMark('[40] round-11：测试盲区补强')
  {
    // ── 40.1 todo-gate 的 sanityCap 逃生阀（X3 盲区）──
    //
    // §38.6 只测了 gate.mjs 的 sanityCap，没测 todo-gate 的同款逻辑。
    // 删掉 todo-gate 的逃生阀，测试仍 546/0 全绿。
    {
      const { installTodoGate, resetTodoGateState } = await import('../lib/todo-gate.mjs')
      const ctx = (() => {
        const byEvent = new Map()
        return {
          on(e, f) { if (!byEvent.has(e)) byEvent.set(e, []); byEvent.get(e).push(f) },
          emit(e, ...p) { for (const f of byEvent.get(e) ?? []) f(...p) },
          get gate() { return (byEvent.get('tools/execute') ?? [])[0] },
          logger: { warn: () => {} },
        }
      })()
      installTodoGate(ctx, { sanityCap: 4 })
      resetTodoGateState()
      const agent = { session: { id: 'x3-sanity' } }
      const sid = 'x3-sanity'
      // 造 5 个孤儿 run（超过 sanityCap=4）
      for (let index = 0; index < 5; index += 1) {
        ctx.emit('subagent/start', { runId: 'x3-' + index, provider: 'mock', parentSessionId: sid, id: 'c' + index, local: true })
      }
      let escaped = false
      try {
        await ctx.gate({ name: 'subagent', agent, arguments: {} }, async () => { escaped = true; return 'ok' })
      } catch { /* 拦 */ }
      check('[40] X3：todo-gate 的 sanityCap 超过上限时降级放行（删掉逃生阀则红）', escaped, true)
    }

    // ── 40.2 services 的 Team 段必须按开关分叉（X6 盲区）──
    //
    // 把 Team 段改成"永远返回文案"，测试仍 546/0 全绿。
    // 这是 E-03 修复的回归风险：Team 关闭时 team_task_* 工具不存在，
    // 却告诉模型"两者分工配合" → 诱导调用不存在的工具。
    {
      const { installConcurrencyPrompt } = await import('../lib/services.mjs')
      const makeCtx = (teamEnabled) => {
        const sections = []
        const ctx = {
          get(s) {
            if (s === 'systemPrompt') return ctx.systemPrompt
            if (s === 'agentTeams') {
              return teamEnabled
                ? { isEnabled: () => true }
                : undefined
            }
            return undefined
          },
          effect(fn) { fn(); return () => {} },
          logger: { warn: () => {} },
        }
        ctx.systemPrompt = { section(s) { sections.push(s); return () => {} }, getSectionOrder: () => 100 }
        installConcurrencyPrompt(ctx)
        return sections
      }
      const sectionsOff = makeCtx(false)
      const teamSectionOff = sectionsOff.find((s) => s.name === 'tool:suggest_concurrency:team')
      ok40('40.2 Team 段已注册', teamSectionOff !== undefined)
      check('40.2 X6：Team 关闭时 Team 段返回空串（改成永远返回文案则红）',
        teamSectionOff.text({ agent: { session: { id: 'x' } } }), '')
      const sectionsOn = makeCtx(true)
      const teamSectionOn = sectionsOn.find((s) => s.name === 'tool:suggest_concurrency:team')
      ok40('40.2 Team 开启时 Team 段非空（Team 开关失效则红）',
        String(teamSectionOn.text({ agent: { session: { id: 'x' } } })).includes('team_task_*'))
    }

    // ── 40.3 tools 的提问超时必须 confirmed:false（X7 盲区）──
    //
    // 把超时分支的 confirmed 改成 true，测试仍 546/0 全绿。
    // 这是 round-7b 的核心安全属性：超时 ≠ 用户确认，闸必须继续拦。
    {
      const { askWithDeadline } = await import('../lib/tools.mjs')
      // 永不 resolve 的 answerer
      const hanging = { ask() { return new Promise(() => {}) } }
      const result = await askWithDeadline(hanging, { agent: {}, questions: [{ id: 'q' }] }, 300)
      check('40.3 X7：永不 resolve 的 ask 会超时返回', result.timedOut, true)
      ok40('40.3 X7：超时结果不含 answer（不能伪装成用户答复）', result.answer === undefined)

      // 源码级断言：timedOut 分支必须写 confirmed: false
      const { readFileSync } = await import('node:fs')
      const toolsSource = readFileSync(new URL('./lib/tools.mjs', PLUGIN_URL), 'utf8')
      const timeoutBranch = toolsSource.slice(
        toolsSource.indexOf('if (asked.timedOut === true) {'),
        toolsSource.indexOf('if (asked.timedOut === true) {') + 600,
      )
      check('40.3 X7：超时分支显式写 confirmed: false（改成 true 则红）',
        timeoutBranch.includes('confirmed: false'), true)
      check('40.3 X7：超时分支有「超时绝不能被当作已确认」的注释',
        timeoutBranch.includes('绝不能被当作已确认'), true)
    }


    // ── 40.4 H1-04：无 userQuestions 环境不得死锁（fail-open）──
    //
    // 第 10 次审计 H1-04 发现：确认状态的唯一写入点是"弹卡拿到答复"，
    // 而无 userQuestions 服务时永远拿不到 → 第 2 路并发永久被拦 = 死锁。
    // 修法：环境性失败标「确认不可用」→ 闸降级放行；但用户没答/超时仍继续拦。
    {
      const { installConcurrencyGate, resetConcurrencyConfirmation, markConcurrencyUnavailable, isConcurrencyUnavailable } = await import('../lib/gate.mjs')
      const { installConcurrencyGate: _unused } = await import('../lib/gate.mjs')
      const ctx = (() => {
        const byEvent = new Map()
        return {
          on(e, f) { if (!byEvent.has(e)) byEvent.set(e, []); byEvent.get(e).push(f) },
          emit(e, ...p) { for (const f of byEvent.get(e) ?? []) f(...p) },
          get gate() { return (byEvent.get('tools/execute') ?? [])[0] },
          logger: { warn: () => {} },
        }
      })()
      installConcurrencyGate(ctx)
      resetConcurrencyConfirmation()
      const agent = { session: { id: 'h1-04' } }
      const sid = 'h1-04'
      // 第 1 路：放行
      let first = false
      await ctx.gate({ name: 'subagent', agent, arguments: {} }, async () => { first = true; return 'ok' })
      ctx.emit('subagent/start', { runId: 'h1-04-r1', parentSessionId: sid, id: 'c1' })
      check('[40] H1-04：第 1 路放行', first, true)
      // 未确认 + 未标不可用 → 第 2 路必须拦（这是闸的核心职责，不能被死锁修复削弱）
      let blockedBefore = false
      try { await ctx.gate({ name: 'subagent', agent, arguments: {} }, async () => {}) } catch { blockedBefore = true }
      check('[40] H1-04：未确认且环境可用时第 2 路仍被拦（防修复过度放宽）', blockedBefore, true)
      // 标记「环境不可用」→ 第 2 路必须放行（否则死锁）
      markConcurrencyUnavailable(agent)
      check('[40] H1-04：isConcurrencyUnavailable 为 true', isConcurrencyUnavailable(agent), true)
      check('[40] H1-04：它不是 confirmed（语义不混用）', (await import('../lib/gate.mjs')).isConcurrencyConfirmed(agent), false)
      let escaped = false
      try { await ctx.gate({ name: 'subagent', agent, arguments: {} }, async () => { escaped = true }) } catch { /* 拦 */ }
      check('[40] H1-04：环境不可用时第 2 路降级放行（不修复则永久死锁）', escaped, true)
      // reset 必须清掉这个状态，否则跨测试污染
      resetConcurrencyConfirmation()
      check('[40] H1-04：reset 后不可用状态被清空', isConcurrencyUnavailable(agent), false)
    }

    /** 40 节内部用的布尔断言。 */
    function ok40(label, value) { check(label, Boolean(value), true) }
  }
}
/** 原 test.mjs 行 4276-4501（226 行）。 */
export async function part19() {
  // ── [41] FIX6-MSGID：注入消息必须是**完整**的 user 消息 ──
  //
  // 真实事故（session-05a8cb50）：
  //   stored session failed validation:
  //   session event at seq 8738 lacks an identified message
  //
  // 根因：completion.mjs / todo-gate.mjs 往 additionalContexts 里塞的是裸对象
  // `{ content, source }` —— 缺 id、缺 role。宿主把该对象**原样**当
  // user/message 的 data 写进会话日志（dsh-agent-loop step()：
  //   this.session.append("user/message", context, { surfaceOp: "append" })），
  // 于是日志里留下非法事件，**整份会话历史从此加载失败**（不是本条提示丢失，
  // 是会话打不开）。
  //
  // 本节用「官方校验模拟器」逐条校验每个注入的上下文。模拟器逐字复刻
  // @deepseek-ai/dsh-session/lib/index.js 的 assertMessageEventShape
  // （2026-11-21 从 app.asar 提取核对，不是凭记忆写的）：
  //     const message = type === "user/message" ? record : record?.["message"]
  //     if (typeof message["id"] !== "string" || message["id"] === "")
  //       throw new Error(`${subject} lacks an identified message`)
  //     if (messageRecord["role"] !== MESSAGE_ROLE_BY_TYPE[type]) throw …
  //     const source = messageRecord["source"]
  //     if (typeof source["kind"] !== "string" || source["kind"] === "") throw …
  //     if (!Array.isArray(messageRecord["content"])) throw …
  sectionMark('[41] FIX6-MSGID：注入消息必须是完整 user 消息（id/role/source）')
  {
    const { randomUUID } = await import('node:crypto')
    /** 官方 uuid 形状（randomUUID 的输出；不用宽松正则，避免 'x' 也算过）。 */
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    const ok41 = (label, value) => check(label, Boolean(value), true)
    /** 断言 fn 抛错（用于证明模拟器真的有鉴别力）。 */
    const throws41 = (fn) => { try { fn(); return false } catch { return true } }

    /**
     * 官方校验模拟器：只实现 user/message 分支（本插件只产出这一种）。
     * 校验失败抛错，文案与官方逐字一致，便于对照真实报错。
     */
    function assertOfficialUserMessage(context, subject) {
      // user/message 的 data **就是消息本身**，没有 { message } 包装
      const message = typeof context === 'object' && context !== null ? context : undefined
      if (typeof message !== 'object' || message === null
        || typeof message.id !== 'string' || message.id === '') {
        throw new Error(`${subject} lacks an identified message`)
      }
      if (message.role !== 'user') throw new Error(`${subject} message must have role "user"`)
      const source = message.source
      if (typeof source !== 'object' || source === null
        || typeof source.kind !== 'string' || source.kind === '') {
        throw new Error(`${subject} message has invalid source`)
      }
      if (!Array.isArray(message.content)) throw new Error(`${subject} message has invalid content`)
      return message
    }

    /** 批量校验：返回第一条失败原因（空串 = 全部通过）。 */
    function firstViolation(contexts) {
      for (let index = 0; index < contexts.length; index += 1) {
        try {
          assertOfficialUserMessage(contexts[index], `additionalContexts[${index}]`)
        } catch (error) {
          return String(error?.message ?? error)
        }
      }
      return ''
    }

    // ── 41.1 模拟器自身的鉴别力（防止「模拟器永远通过」的恒真护栏）──
    //
    // 这一组是本节的地基：如果模拟器对旧代码也放行，后面的断言全是废的。
    {
      const text = [{ type: 'text', text: '<system-reminder>x</system-reminder>' }]
      check('[41] 模拟器有鉴别力：旧裸对象（无 id/role）被判非法',
        throws41(() => assertOfficialUserMessage({ content: text, source: { kind: 'team-preflight' } }, 'old')), true)
      check('[41] 模拟器有鉴别力：报错文案与官方一致（lacks an identified message）',
        (() => {
          try { assertOfficialUserMessage({ content: text, source: { kind: 'team-preflight' } }, 'old') } catch (error) { return error.message }
          return ''
        })(), 'old lacks an identified message')
      check('[41] 模拟器有鉴别力：有 id 但 role 缺失/错误仍被判非法',
        throws41(() => assertOfficialUserMessage({ id: randomUUID(), role: 'assistant', content: text, source: { kind: 'x' } }, 'bad-role')), true)
      check('[41] 模拟器有鉴别力：source.kind 为空串被判非法',
        throws41(() => assertOfficialUserMessage({ id: randomUUID(), role: 'user', content: text, source: { kind: '' } }, 'bad-source')), true)
      check('[41] 模拟器有鉴别力：content 不是数组被判非法',
        throws41(() => assertOfficialUserMessage({ id: randomUUID(), role: 'user', content: 'x', source: { kind: 'x' } }, 'bad-content')), true)
    }

    /** 最小 ctx：记录监听器、可按事件名触发（completion / todo-gate 共用）。 */
    const makeEventCtx = () => {
      const byEvent = new Map()
      return {
        on(event, fn) {
          if (!byEvent.has(event)) byEvent.set(event, [])
          byEvent.get(event).push(fn)
        },
        emit(event, ...payload) {
          for (const fn of byEvent.get(event) ?? []) fn(...payload)
        },
        get post() { return (byEvent.get('tools/post-execute') ?? [])[0] },
        logger: { warn: () => {} },
      }
    }
    const accept = async () => ({ kind: 'accept' })

    // ── 41.2 completion 的 post-execute 注入路径（本次事故点之一）──
    {
      const { installCompletionReminder } = await import('../lib/completion.mjs')
      const ctx = makeEventCtx()
      installCompletionReminder(ctx)
      const agent = { session: { id: 'fix6-completion' } }
      ctx.emit('subagent/end', {
        runId: 'r1', parentSessionId: 'fix6-completion', id: 'c1',
        stopReason: 'completed',
        lastAssistantMessage: [{ type: 'text', text: '审查完成' }],
      })
      const first = await ctx.post({ name: 'subagent', agent, arguments: {} }, {}, accept)
      const contexts = first.additionalContexts ?? []
      check('[41] completion 前置：确实注入了上下文', contexts.length, 1)
      check('[41] completion 注入的上下文全部通过官方校验', firstViolation(contexts), '')
      const message = contexts[0] ?? {}
      ok41('[41] completion 注入消息 id 是 UUID 格式', UUID_RE.test(String(message.id)))
      check('[41] completion 注入消息 role 是 user', message.role, 'user')
      check('[41] completion 注入消息 source.kind 非空', typeof message.source?.kind === 'string' && message.source.kind !== '', true)
      // 文案自带 <system-reminder>，不得被 makeSnapshotMessage 再包一层
      const completionText = message.content?.[0]?.text ?? ''
      check('[41] completion 文案只被 system-reminder 包一层（不二次包裹）',
        (completionText.match(/<system-reminder>/g) ?? []).length, 1)
      check('[41] completion 文案仍是原提醒（内容未被信封改动）',
        completionText.includes('审查完成'), true)

      // id 必须每次新生成：复用固定 id 会被宿主判「already pending」
      ctx.emit('subagent/end', {
        runId: 'r2', parentSessionId: 'fix6-completion', id: 'c2',
        stopReason: 'completed', lastAssistantMessage: [{ type: 'text', text: '第二个完成' }],
      })
      const second = await ctx.post({ name: 'subagent', agent, arguments: {} }, {}, accept)
      const secondId = (second.additionalContexts ?? [])[0]?.id
      ok41('[41] completion 第二次注入的 id 是 UUID', UUID_RE.test(String(secondId)))
      check('[41] completion 两次注入的 id 不同（不得复用固定 id）', secondId !== message.id, true)
    }

    // ── 41.3 todo-gate 的软提醒注入路径（本次事故点之二）──
    {
      const { installTodoGate, resetTodoGateState } = await import('../lib/todo-gate.mjs')
      const ctx = makeEventCtx()
      installTodoGate(ctx)
      resetTodoGateState()
      const agentA = { session: { id: 'fix6-todo-a' } }
      const noticeA = await ctx.post({ name: 'subagent', agent: agentA, arguments: {} }, {}, accept)
      const contextsA = noticeA.additionalContexts ?? []
      check('[41] todo-gate 前置：确实注入了提醒', contextsA.length, 1)
      check('[41] todo-gate 注入的上下文全部通过官方校验', firstViolation(contextsA), '')
      const todoMessage = contextsA[0] ?? {}
      ok41('[41] todo-gate 注入消息 id 是 UUID 格式', UUID_RE.test(String(todoMessage.id)))
      check('[41] todo-gate 注入消息 role 是 user', todoMessage.role, 'user')
      check('[41] todo-gate 注入消息 source.kind 非空', typeof todoMessage.source?.kind === 'string' && todoMessage.source.kind !== '', true)
      const todoText = todoMessage.content?.[0]?.text ?? ''
      check('[41] todo-gate 文案只被 system-reminder 包一层（不二次包裹）',
        (todoText.match(/<system-reminder>/g) ?? []).length, 1)
      check('[41] todo-gate 文案仍是原提醒', todoText.includes('本轮尚未建立进度面板'), true)

      // 换一个 session（去重按 session+turn）→ 第二次注入，id 必须不同
      const agentB = { session: { id: 'fix6-todo-b' } }
      const noticeB = await ctx.post({ name: 'subagent', agent: agentB, arguments: {} }, {}, accept)
      const secondTodoId = (noticeB.additionalContexts ?? [])[0]?.id
      ok41('[41] todo-gate 第二次注入的 id 是 UUID', UUID_RE.test(String(secondTodoId)))
      check('[41] todo-gate 两次注入的 id 不同（不得复用固定 id）', secondTodoId !== todoMessage.id, true)
      check('[41] todo-gate 第二次注入同样通过官方校验', firstViolation(noticeB.additionalContexts ?? []), '')
    }

    // ── 41.4 notice 的 snapshot 注入路径（原本就正确，防止未来改坏）──
    {
      const ctx = fakeCtx()
      apply(ctx)
      const post = ctx.listeners['tools/post-execute']
      const agentA = fakeAgent({ header: { provider: 'magpie', model: 'auto/deepseek-flash' }, sessionId: 'fix6-notice-a' })
      const first = await post({ name: 'subagent', agent: agentA, arguments: {} }, {}, accept)
      const contexts = first.additionalContexts ?? []
      ok41('[41] notice 前置：确实注入了 snapshot', contexts.length >= 1)
      check('[41] notice 注入的上下文全部通过官方校验', firstViolation(contexts), '')
      const noticeMessage = contexts[0] ?? {}
      ok41('[41] notice 注入消息 id 是 UUID 格式', UUID_RE.test(String(noticeMessage.id)))
      check('[41] notice 注入消息 role 是 user', noticeMessage.role, 'user')
      check('[41] notice 注入消息 source.kind 非空', typeof noticeMessage.source?.kind === 'string' && noticeMessage.source.kind !== '', true)
      check('[41] notice 文案仍被 system-reminder 包裹',
        String(noticeMessage.content?.[0]?.text ?? '').startsWith('<system-reminder>'), true)

      // 换 session + 换路由 → 文案变化 → 再注入一条，id 必须不同
      const agentB = fakeAgent({ header: { provider: 'magpie', model: 'group/smart-split-1' }, sessionId: 'fix6-notice-b' })
      const second = await post({ name: 'subagent', agent: agentB, arguments: {} }, {}, accept)
      const secondId = (second.additionalContexts ?? [])[0]?.id
      ok41('[41] notice 第二次注入的 id 是 UUID', UUID_RE.test(String(secondId)))
      check('[41] notice 两次注入的 id 不同（不得复用固定 id）', secondId !== noticeMessage.id, true)
    }

    // ── 41.5 信封构造点唯一：id/role 只允许在 notice.mjs 生成 ──
    //
    // 结构护栏（不是文案护栏）：任何模块再手写 { content, source } 注入对象，
    // 都是同一个事故的复发。这里断言 completion / todo-gate 都不再自己拼消息。
    {
      const { readFileSync } = await import('node:fs')
      const readLib = (name) => readFileSync(new URL('./lib/' + name, PLUGIN_URL), 'utf8')
      const noticeSource = readLib('notice.mjs')
      const completionSource = readLib('completion.mjs')
      const todoGateSource = readLib('todo-gate.mjs')
      check('[41] makeRawSnapshotMessage 从 notice.mjs 导出',
        /export function makeRawSnapshotMessage/.test(noticeSource), true)
      // 只统计**代码行**里的 role 字面量：JSDoc/注释里的示例（如 `@returns {{role: 'user'}}`）
      // 不是生成点，若一并计数会让本断言永远红（FIX6-MSGID 收尾修正）。
      const codeOnly = (source) => source
        .split('\n')
        .filter((line) => {
          const t = line.trim()
          return !t.startsWith('*') && !t.startsWith('//') && !t.startsWith('/*')
        })
        .join('\n')
      check('[41] notice.mjs 是 id/role 的唯一生成点（代码中 role: \'user\' 只出现 1 次）',
        (codeOnly(noticeSource).match(/role: 'user'/g) ?? []).length, 1)
      check('[41] completion.mjs 不再手写 role（信封只能来自 notice.mjs）',
        /role:\s*'user'/.test(completionSource), false)
      check('[41] todo-gate.mjs 不再手写 role（信封只能来自 notice.mjs）',
        /role:\s*'user'/.test(todoGateSource), false)
      check('[41] completion.mjs 确实调用 makeRawSnapshotMessage',
        completionSource.includes('makeRawSnapshotMessage'), true)
      check('[41] todo-gate.mjs 确实调用 makeRawSnapshotMessage',
        todoGateSource.includes('makeRawSnapshotMessage'), true)
    }
  }
}
/** 原 test.mjs 行 4504-4550（47 行）。 */
export async function part20() {
  // ── [41] FIX6-MSGID 回归：注入的上下文必须是完整 user 消息 ──
  //
  // 真实事故：早期版本在 additionalContexts 里返回裸对象 { content, source }，
  // 缺 id 与 role。宿主把它原样当 user/message 的 data 写进会话日志，
  // 官方 assertMessageEventShape 校验失败 → **整份会话历史无法加载**：
  //   stored session failed validation:
  //   session event at seq 9176 lacks an identified message
  //
  // 本节锁死三件事：
  //   ① 所有注入点产出的对象都有 id / role / source.kind
  //   ② id 是合法非空字符串且每次不同（复用会被 pending 去重判重）
  //   ③ 源码里不存在裸对象注入（结构性断言，防止有人新写一个注入点）
  sectionMark('[41b] FIX6-MSGID：注入上下文必须是完整 user 消息（W7-016：与首个 [41] 区分）')
  {
    const { makeRawSnapshotMessage } = await import('../lib/notice.mjs')
    const message = makeRawSnapshotMessage([{ type: 'text', text: 'x' }])
    check('[41b] 有 id', typeof message.id === 'string' && message.id !== '', true)
    check('[41b] role 是 user', message.role, 'user')
    check('[41b] source.kind 非空', typeof message.source?.kind === 'string' && message.source.kind !== '', true)
    check('[41b] content 原样保留', Array.isArray(message.content) && message.content.length, 1)
    // id 必须每次不同（复用固定 id 会被宿主 pending 去重判成重复）
    const second = makeRawSnapshotMessage([{ type: 'text', text: 'y' }])
    check('[41b] 两次调用 id 不同', message.id === second.id, false)

    // 结构性断言：lib/ 里所有 additionalContexts 注入都必须经由信封函数
    const { readFileSync } = await import('node:fs')
    const { readdirSync } = await import('node:fs')
    const libDir = new URL('./lib/', PLUGIN_URL)
    const offenders = []
    for (const file of readdirSync(libDir)) {
      if (!file.endsWith('.mjs') && !file.endsWith('.js')) continue
      const source = readFileSync(new URL(file, libDir), 'utf8')
      // 找 additionalContexts: [ 之后紧跟 { 的地方（裸对象）。
      // 必须**排除注释行**：completion.mjs 的文档注释里保留了旧代码示例
      // （"旧代码（错）：additionalContexts: [{..."），那是说明不是实现。
      const codeOnly = source
        .split('\n')
        .filter((line) => {
          const trimmed = line.trim()
          return !trimmed.startsWith('//') && !trimmed.startsWith('*') && !trimmed.startsWith('/*')
        })
        .join('\n')
      const matches = [...codeOnly.matchAll(/additionalContexts:\s*\[\s*\n?\s*\{/g)]
      if (matches.length > 0) offenders.push(file)
    }
    check('[41b] lib/ 里没有裸对象注入 additionalContexts', offenders, [])
  }
}
/** 原 test.mjs 行 4551-4763（213 行）。 */
export async function part21() {
  // ── [42] R2 返工：token 单调 + 清理路径回归 ──
  //
  // 背景（V2 校验 §6.3 / §7.1，task-57 返工）：
  //   ① resetConcurrencyConfirmation / resetTodoGateState / dispose 曾把 callSeq 归零。
  //      若此时有在途调用：老调用 A 的 token 是 call-1 → reset 归零 → 新调用 B 又拿到
  //      call-1 → A 迟到 finally 的 endCall 把 B 的占位删掉 → 瞬时 fail-open。
  //      触发路径：测试 reset、热重载、插件禁用再启用。修法：callSeq 只增不减。
  //   ② 三条清理路径原先没有任何断言守护（V2 的 GAP-TURN / GAP-TTL / GAP-TODO-TURN，
  //      删掉后 test.mjs 仍 627/0 全绿）：本节的断言使它们各自变红。
  sectionMark('[42] R2 返工：token 单调 + 清理路径回归')
  {
    const gate = await import('../lib/gate.mjs')
    const todo = await import('../lib/todo-gate.mjs')

    /** 最小 ctx：on 返回卸载函数（dispose 场景必须真的能摘掉监听器）。 */
    const makeCtx = () => {
      const byEvent = new Map()
      return {
        byEvent,
        on(event, fn) {
          if (!byEvent.has(event)) byEvent.set(event, [])
          const list = byEvent.get(event)
          list.push(fn)
          return () => {
            const index = list.indexOf(fn)
            if (index >= 0) list.splice(index, 1)
          }
        },
        emit(event, ...payload) {
          for (const fn of [...(byEvent.get(event) ?? [])]) fn(...payload)
        },
        get gate() { return (byEvent.get('tools/execute') ?? [])[0] },
        logger: { warn: () => {} },
      }
    }
    const makeAgent = (id) => ({ session: { id } })

    /** 一个永不 resolve 的工具体；release() 后正常返回。用于制造「在途调用」。 */
    const blockForever = () => {
      let release
      const promise = new Promise((resolve) => { release = resolve })
      return { promise, release: (value) => release(value) }
    }

    // ── 42.1 gate：recordTurnStart 必须清空该会话的在途占位 ──
    //
    // 撤销 gate.mjs recordTurnStart 里的 callsByParent.delete(key) → 下面第 2 条红。
    {
      const ctx = makeCtx()
      gate.installConcurrencyGate(ctx)
      gate.resetConcurrencyConfirmation()
      const agent = makeAgent('r2-turn-pending')
      const blocked = blockForever()
      const first = ctx.gate({ name: 'subagent', agent, arguments: {} }, () => blocked.promise)
      check('[42] recordTurnStart：turn/start 前有 1 个在途占位',
        gate.pendingDispatchCount(agent), 1)
      ctx.emit('session/event', agent.session, { type: 'turn/start', data: { turn: 2 } })
      check('[42] recordTurnStart：turn/start 必须清空在途占位（撤销清理则红）',
        gate.pendingDispatchCount(agent), 0)
      blocked.release('ok')
      await first
      check('[42] recordTurnStart：旧调用 finally 后不残留', gate.pendingDispatchCount(agent), 0)
    }

    // ── 42.2 gate：sweepExpiredCalls 必须回收超时未返回的在途占位 ──
    //
    // 撤销 gate.mjs sweepExpiredCalls 的删除逻辑（或让它直接 return 0）→ 第 1 条红；
    // 顺带断言行为面：回收后新派发真的放行（不是只把计数抹掉的假回收）。
    {
      const ctx = makeCtx()
      let fakeNow = 1_000_000
      gate.installConcurrencyGate(ctx, { staleRunMs: 5_000, now: () => fakeNow })
      gate.resetConcurrencyConfirmation()
      const agent = makeAgent('r2-ttl-pending')
      const blocked = blockForever()
      const first = ctx.gate({ name: 'subagent', agent, arguments: {} }, () => blocked.promise)
      check('[42] sweepExpiredCalls：刚进入时不回收（在途 1）',
        gate.pendingDispatchCount(agent), 1)
      fakeNow += 6_000
      check('[42] sweepExpiredCalls：TTL 到期后回收在途占位（撤销回收则红）',
        gate.pendingDispatchCount(agent), 0)
      let ran = false
      try {
        await ctx.gate({ name: 'subagent', agent, arguments: {} }, async () => { ran = true; return 'ok' })
      } catch { ran = false }
      check('[42] sweepExpiredCalls：回收后新派发不再被旧占位拦', ran, true)
      blocked.release('ok')
      await first
    }

    // ── 42.3 todo-gate：beginNewTurn 必须清空该会话的在途占位 ──
    {
      const ctx = makeCtx()
      todo.installTodoGate(ctx)
      todo.resetTodoGateState()
      const agent = makeAgent('r2-todo-turn-pending')
      const blocked = blockForever()
      const first = ctx.gate({ name: 'subagent', agent, arguments: {} }, () => blocked.promise)
      check('[42] todo beginNewTurn：turn/start 前有 1 个在途占位',
        todo.pendingDispatchCount(agent), 1)
      ctx.emit('session/event', { id: agent.session.id }, { type: 'turn/start', data: { turn: 2 } })
      check('[42] todo beginNewTurn：turn/start 必须清空在途占位（撤销清理则红）',
        todo.pendingDispatchCount(agent), 0)
      blocked.release('ok')
      await first
      check('[42] todo beginNewTurn：旧调用 finally 后不残留', todo.pendingDispatchCount(agent), 0)
    }

    // ── 42.4 gate：reset 后老调用的 finally 不得误删新调用占位（token 复用）──
    //
    // 用**全新模块实例**（import 加 query 让 ESM 不复用缓存）：实例内 callSeq 从 0 开始，
    // A 必然拿到 call-1 —— 与「首次派发后遇到 reset」的真实触发条件一致。
    // 旧实现 reset 归零 → B 也拿 call-1 → A 迟到 finally 误删 B（下面第 3 条红）。
    {
      const ctx = makeCtx()
      const freshGate = await import('../lib/gate.mjs?r2-token-reset')
      freshGate.installConcurrencyGate(ctx)
      const agent = makeAgent('r2-token-reset')
      const a = blockForever()
      const first = ctx.gate({ name: 'subagent', agent, arguments: {} }, () => a.promise)
      check('[42] token reset：A 在途 1', freshGate.pendingDispatchCount(agent), 1)
      freshGate.resetConcurrencyConfirmation()
      check('[42] token reset：reset 后 pending 归零（不能漏清）',
        freshGate.pendingDispatchCount(agent), 0)
      const b = blockForever()
      const second = ctx.gate({ name: 'subagent', agent, arguments: {} }, () => b.promise)
      check('[42] token reset：B 在途 1', freshGate.pendingDispatchCount(agent), 1)
      a.release('ok')
      await first
      check('[42] token reset：老调用 A 的 finally 不误删新调用 B 的占位（撤销修复则红）',
        freshGate.pendingDispatchCount(agent), 1)
      b.release('ok')
      await second
      check('[42] token reset：B 结束后 pending 归零', freshGate.pendingDispatchCount(agent), 0)
    }

    // ── 42.5 gate：dispose（插件禁用）后重新 install，token 不得复用 ──
    //
    // 全新模块实例：A 是实例内第 1 次派发（call-1）。旧实现 dispose 归零 →
    // 重装后 B 又拿 call-1 → A 迟到 finally 误删 B（下面第 3 条红）。
    {
      const ctx = makeCtx()
      const freshGate = await import('../lib/gate.mjs?r2-token-dispose')
      let dispose = freshGate.installConcurrencyGate(ctx)
      const agent = makeAgent('r2-token-dispose')
      const a = blockForever()
      const first = ctx.gate({ name: 'subagent', agent, arguments: {} }, () => a.promise)
      check('[42] token dispose：dispose 前 A 在途 1', freshGate.pendingDispatchCount(agent), 1)
      dispose()
      check('[42] token dispose：dispose 后 pending 归零', freshGate.pendingDispatchCount(agent), 0)
      dispose = freshGate.installConcurrencyGate(ctx)
      const b = blockForever()
      const second = ctx.gate({ name: 'subagent', agent, arguments: {} }, () => b.promise)
      check('[42] token dispose：重装后 B 在途 1', freshGate.pendingDispatchCount(agent), 1)
      a.release('ok')
      await first
      check('[42] token dispose：禁用前老调用 A 的 finally 不误删重装后 B 的占位（撤销修复则红）',
        freshGate.pendingDispatchCount(agent), 1)
      b.release('ok')
      await second
      check('[42] token dispose：B 结束后 pending 归零', freshGate.pendingDispatchCount(agent), 0)
      dispose()
    }

    // ── 42.6 todo-gate：reset 后 token 复用同样不得误删 ──
    {
      const ctx = makeCtx()
      const freshTodo = await import('../lib/todo-gate.mjs?r2-todo-token-reset')
      freshTodo.installTodoGate(ctx)
      const agent = makeAgent('r2-todo-token-reset')
      const a = blockForever()
      const first = ctx.gate({ name: 'subagent', agent, arguments: {} }, () => a.promise)
      check('[42] todo token reset：A 在途 1', freshTodo.pendingDispatchCount(agent), 1)
      freshTodo.resetTodoGateState()
      check('[42] todo token reset：reset 后 pending 归零',
        freshTodo.pendingDispatchCount(agent), 0)
      const b = blockForever()
      const second = ctx.gate({ name: 'subagent', agent, arguments: {} }, () => b.promise)
      check('[42] todo token reset：B 在途 1', freshTodo.pendingDispatchCount(agent), 1)
      a.release('ok')
      await first
      check('[42] todo token reset：老调用 A 的 finally 不误删新调用 B 的占位（撤销修复则红）',
        freshTodo.pendingDispatchCount(agent), 1)
      b.release('ok')
      await second
      check('[42] todo token reset：B 结束后 pending 归零', freshTodo.pendingDispatchCount(agent), 0)
    }

    // ── 42.7 todo-gate：dispose 后重新 install，token 不得复用 ──
    {
      const ctx = makeCtx()
      const freshTodo = await import('../lib/todo-gate.mjs?r2-todo-token-dispose')
      let dispose = freshTodo.installTodoGate(ctx)
      const agent = makeAgent('r2-todo-token-dispose')
      const a = blockForever()
      const first = ctx.gate({ name: 'subagent', agent, arguments: {} }, () => a.promise)
      check('[42] todo token dispose：dispose 前 A 在途 1', freshTodo.pendingDispatchCount(agent), 1)
      dispose()
      check('[42] todo token dispose：dispose 后 pending 归零', freshTodo.pendingDispatchCount(agent), 0)
      dispose = freshTodo.installTodoGate(ctx)
      const b = blockForever()
      const second = ctx.gate({ name: 'subagent', agent, arguments: {} }, () => b.promise)
      check('[42] todo token dispose：重装后 B 在途 1', freshTodo.pendingDispatchCount(agent), 1)
      a.release('ok')
      await first
      check('[42] todo token dispose：禁用前老调用 A 的 finally 不误删重装后 B 的占位（撤销修复则红）',
        freshTodo.pendingDispatchCount(agent), 1)
      b.release('ok')
      await second
      check('[42] todo token dispose：B 结束后 pending 归零', freshTodo.pendingDispatchCount(agent), 0)
      dispose()
    }
  }
}
/** 原 test.mjs 行 4765-5123（359 行）。 */
export async function part22() {
  // ── [43] FIX16：子代理卡死只读提示 ──
  //
  // 本轮只做只读看门狗：订阅 start/end + 周期检查 + warnOnce，不拦截任何行为。
  // 提示通道结论见 lib/stuck.mjs 头注释：tools/post-execute 无法在定时器
  // 触发时定向注入指定 parent，故退化为 warnOnce 日志（不伪造 session 事件）。
  sectionMark('[43] FIX16：子代理卡死只读提示（warnOnce 通道）')
  {
    const {
      installStuckWatcher, buildStuckReminder, stuckWatcherStats,
      DEFAULT_STUCK_IDLE_MS, DEFAULT_STUCK_RUN_MS, DEFAULT_STUCK_CHECK_MS, MAX_TIMER_DELAY_MS,
    } = await import('../lib/stuck.mjs')

    /** 构造可控时钟 / 可控 timer / 记录 warn 的假 ctx。 */
    const makeStuckHarness = () => {
      const listeners = new Map()
      const warns = []
      const cleared = []
      const offCalls = []
      let clock = 0
      let scheduled
      let nextTimer = 1
      const ctx = {
        on(event, fn) {
          if (!listeners.has(event)) listeners.set(event, [])
          listeners.get(event).push(fn)
          // 真实 Cordis 的 ctx.on 返回摘除函数：这里同步移除，让「卸载后监听
          // 是否真的摘掉」可以被事件投递行为直接验证，而不只看 offCalls。
          return () => {
            offCalls.push(event)
            const list = listeners.get(event)
            if (list === undefined) return
            const index = list.indexOf(fn)
            if (index >= 0) list.splice(index, 1)
          }
        },
        get() { return undefined },
        logger: { warn: (...args) => warns.push(args.join(' ')), debug: () => {} },
      }
      const emit = (event, ...payload) => {
        for (const fn of listeners.get(event) ?? []) fn(...payload)
      }
      const config = {
        now: () => clock,
        setInterval: (fn, ms) => {
          scheduled = { fn, ms }
          return 'timer-' + nextTimer++
        },
        clearInterval: (id) => { cleared.push(id) },
      }
      return {
        ctx, config, warns, cleared, offCalls, emit,
        advance: (delta) => { clock += delta },
        get scheduled() { return scheduled },
        get listenerCounts() {
          return Object.fromEntries([...listeners].map(([event, fns]) => [event, fns.length]))
        },
        tick: () => scheduled?.fn(),
      }
    }

    // ── 43.1 未到阈值不提示；默认值保守 ──
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config })
      check('43.1 默认阈值 = 10 分钟', DEFAULT_STUCK_RUN_MS, 600000)
      check('43.1 默认检查间隔 = 60 秒', DEFAULT_STUCK_CHECK_MS, 60000)
      check('43.1 默认按 60 秒注册 timer', h.scheduled?.ms, 60000)
      h.emit('subagent/start', { runId: 'r1', parentSessionId: 'sess-a', name: 'lane-a' })
      h.advance(9 * 60 * 1000)
      h.tick()
      check('43.1 未到 10 分钟不提示', h.warns.length, 0)
      dispose()
    }

    // ── 43.2 到阈值提示一次；43.3 再检查不重复；43.4 end 后清理 ──
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config })
      h.emit('subagent/start', { runId: 'r1', parentSessionId: 'sess-a', name: 'lane-a' })
      h.advance(10 * 60 * 1000)
      h.tick()
      check('43.2 到阈值提示一次', h.warns.length, 1)
      const text = h.warns[0] ?? ''
      check('43.2 文案含子代理名', text.includes('lane-a'), true)
      check('43.2 文案含运行分钟数', text.includes('已运行 10 分钟'), true)
      check('43.2 文案含无输出语义（最近 10 分钟无事件）',
        text.includes('最近 10 分钟没有任何新事件（无输出）'), true)
      check('43.2 文案含卡死判断', text.includes('它可能卡死了'), true)
      check('43.2 文案含 list_agents 指引', text.includes('list_agents'), true)
      check('43.2 文案声明只读', text.includes('本提示只读'), true)
      h.tick()
      check('43.3 再检查不重复提示', h.warns.length, 1)
      h.emit('subagent/end', { runId: 'r1', parentSessionId: 'sess-a' })
      h.advance(30 * 60 * 1000)
      h.tick()
      check('43.4 end 后记录清理，不再提示', h.warns.length, 1)
      // end 后同名 run 重新开始，计时必须从新起点算（旧记录没有残留）
      h.emit('subagent/start', { runId: 'r1', parentSessionId: 'sess-a', name: 'lane-a' })
      h.advance(1000)
      h.tick()
      check('43.4 end 后同 runId 重开：新记录未到阈值不提示', h.warns.length, 1)
      h.advance(10 * 60 * 1000)
      h.tick()
      check('43.4 end 后同 runId 重开：新 run 到阈值可再次提示（旧去重已清）', h.warns.length, 2)
      dispose()
    }

    // ── 43.5 阈值可配置：5000ms ──
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config, stuckRunMs: 5000, stuckCheckMs: 1000 })
      check('43.5 stuckCheckMs 可配置', h.scheduled?.ms, 1000)
      h.emit('subagent/start', { runId: 'r-fast', parentSessionId: 'sess-fast', name: 'fast' })
      h.advance(4999)
      h.tick()
      check('43.5 4999ms 未到阈值', h.warns.length, 0)
      h.advance(1)
      h.tick()
      check('43.5 5000ms 到阈值提示一次', h.warns.length, 1)
      check('43.5 文案按配置阈值计算（无进展 0.1 分钟）',
        (h.warns[0] ?? '').includes('最近 0.1 分钟没有任何新事件'), true)
      dispose()
    }

    // ── 43.6 enabled:false 完全不注册 ──
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config, enabled: false })
      check('43.6 enabled:false 不注册监听器', h.offCalls.length, 0)
      check('43.6 enabled:false 不注册 timer', h.scheduled, undefined)
      h.emit('subagent/start', { runId: 'r-off', parentSessionId: 'sess-off' })
      check('43.6 enabled:false 不记录 run（无提示）', h.warns.length, 0)
      dispose()
    }

    // ── 43.7 卸载：timer 清除 + 集合清空 ──
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config })
      h.emit('subagent/start', { runId: 'r-unload', parentSessionId: 'sess-unload' })
      dispose()
      check('43.7 卸载调用 clearInterval', h.cleared, ['timer-1'])
      check('43.7 卸载摘除 start/end/session-event 三个监听器',
        h.offCalls.slice().sort(), ['session/event', 'subagent/end', 'subagent/start'])
      h.advance(60 * 60 * 1000)
      h.tick()
      check('43.7 卸载后不再提示（记录已清空）', h.warns.length, 0)
    }

    // ── 43.8 缺 name → 用 runId 兜底不崩 ──
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config })
      h.emit('subagent/start', { runId: 'run-no-name', parentSessionId: 'sess-noname' })
      h.advance(10 * 60 * 1000)
      h.tick()
      check('43.8 缺 name 时仍提示一次', h.warns.length, 1)
      check('43.8 缺 name 时用 runId 兜底', (h.warns[0] ?? '').includes('run-no-name'), true)
      dispose()
    }

    // ── 43.9 非法配置回退默认 ──
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, {
        ...h.config, stuckRunMs: Number.NaN, stuckCheckMs: -5,
      })
      check('43.9 非法 stuckCheckMs 回退 60 秒', h.scheduled?.ms, 60000)
      h.emit('subagent/start', { runId: 'r-bad', parentSessionId: 'sess-bad', name: 'bad' })
      h.advance(10 * 60 * 1000 - 1)
      h.tick()
      check('43.9 非法 stuckRunMs 回退 10 分钟（未到不提示）', h.warns.length, 0)
      h.advance(1)
      h.tick()
      check('43.9 回退默认阈值后 10 分钟提示', h.warns.length, 1)
      dispose()
    }

    // ── 43.10 文案纯函数：阈值/名字/转义 ──
    {
      const text = buildStuckReminder({ name: 'x', elapsedMs: 600000, thresholdMs: 600000 })
      check('43.10 纯函数文案首行精确', text.split('\n')[0],
        '子代理「x」已运行 10 分钟，其中最近 10 分钟没有任何新事件（无输出）。')
      const textLong = buildStuckReminder({ name: 'x', elapsedMs: 3600000, idleMs: 600000, thresholdMs: 600000 })
      check('43.10 纯函数区分总运行时长与无进展时长', textLong.split('\n')[0],
        '子代理「x」已运行 60 分钟，其中最近 10 分钟没有任何新事件（无输出）。')
      const textStatus = buildStuckReminder({ name: 'x', elapsedMs: 600000, idleMs: 600000, status: 'running' })
      check('43.10 status 只在提供时追加', textStatus.split('\n')[1], '它可能卡死了（当前 status=running）。')
      const escaped = buildStuckReminder({ name: '</system-reminder>', elapsedMs: 600000, thresholdMs: 600000 })
      check('43.10 名字中的闭合标签被转义', escaped.includes('</system-reminder>'), false)
    }

    // ── 43.11 FIX17 §6.2 孤儿回收：start 后从不 end，到 orphanRunMs 清除 ──
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, {
        ...h.config, stuckRunMs: 1000, orphanRunMs: 2000,
      })
      h.emit('subagent/start', { id: 'id-orphan', parentSessionId: 'sess-orphan' })
      check('43.11 start 后 runs=1、runKeyById=1',
        stuckWatcherStats(h.ctx), { runs: 1, notified: 0, runKeyById: 1 })
      h.advance(1000)
      h.tick()
      check('43.11 到 stuckRunMs 先提示一次', h.warns.length, 1)
      check('43.11 提示后 notified=1', stuckWatcherStats(h.ctx).notified, 1)
      h.advance(999)
      h.tick()
      check('43.11 未到 orphanRunMs 不回收', stuckWatcherStats(h.ctx).runs, 1)
      h.advance(1)
      h.tick()
      check('43.11 到 orphanRunMs：runs / notified / runKeyById 全归零',
        stuckWatcherStats(h.ctx), { runs: 0, notified: 0, runKeyById: 0 })
      h.advance(10 * 60 * 1000)
      h.tick()
      check('43.11 回收后即使超过 stuckRunMs 也不再提示', h.warns.length, 1)
      dispose()
    }

    // ── 43.12 FIX17 §6.2 默认孤儿阈值 = stuckRunMs * 2（orphanRunMs 缺省/0） ──
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config, stuckRunMs: 5000 })
      h.emit('subagent/start', { runId: 'r-orphan-default', parentSessionId: 'sess-od', name: 'od' })
      h.advance(9999)
      h.tick()
      check('43.12 默认 orphanRunMs = stuckRunMs*2：9999ms 仍保留', stuckWatcherStats(h.ctx).runs, 1)
      h.advance(1)
      h.tick()
      check('43.12 默认 orphanRunMs = stuckRunMs*2：10000ms 回收', stuckWatcherStats(h.ctx).runs, 0)
      dispose()
    }
    {
      // 显式 orphanRunMs: 0 = 自动（与缺省同义）。
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, {
        ...h.config, stuckRunMs: 5000, orphanRunMs: 0,
      })
      h.emit('subagent/start', { runId: 'r-orphan-zero', parentSessionId: 'sess-oz', name: 'oz' })
      h.advance(9999)
      h.tick()
      check('43.12 orphanRunMs:0 = stuckRunMs*2：9999ms 仍保留', stuckWatcherStats(h.ctx).runs, 1)
      h.advance(1)
      h.tick()
      check('43.12 orphanRunMs:0 = stuckRunMs*2：10000ms 回收', stuckWatcherStats(h.ctx).runs, 0)
      dispose()
    }

    // ── 43.13 FIX17 §6.3 匿名 end：按 FIFO 删除最早一条匿名记录 ──
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config })
      h.emit('subagent/start', { parentSessionId: 'sess-anon' })
      h.emit('subagent/start', { parentSessionId: 'sess-anon' })
      check('43.13 两条匿名 start 记录', stuckWatcherStats(h.ctx).runs, 2)
      h.emit('subagent/end', { parentSessionId: 'sess-anon' })
      check('43.13 匿名 end 按 FIFO 删除最早一条', stuckWatcherStats(h.ctx).runs, 1)
      h.emit('subagent/end', { parentSessionId: 'sess-anon' })
      check('43.13 第二条匿名 end 后记录归零', stuckWatcherStats(h.ctx).runs, 0)
      h.advance(10 * 60 * 1000)
      h.tick()
      check('43.13 匿名 run 已清理，不产生提示', h.warns.length, 0)
      dispose()
    }

    // ── 43.14 FIX17 §6.6 时间配置统一 clamp 到 [1, 2^31-1] ──
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config, stuckCheckMs: 1e12 })
      check('43.14 stuckCheckMs=1e12 回落 60000（不是被钳成 1ms）', h.scheduled?.ms, 60000)
      dispose()
    }
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config, stuckCheckMs: MAX_TIMER_DELAY_MS })
      check('43.14 stuckCheckMs=2^31-1 是合法上界', h.scheduled?.ms, MAX_TIMER_DELAY_MS)
      dispose()
    }
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config, stuckCheckMs: 2 ** 31 })
      check('43.14 stuckCheckMs=2^31 越界回落 60000', h.scheduled?.ms, 60000)
      dispose()
    }
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config, stuckCheckMs: 0.5 })
      check('43.14 stuckCheckMs<1 回落 60000（下界 1ms）', h.scheduled?.ms, 60000)
      dispose()
    }
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config, stuckRunMs: 1e12 })
      check('43.14 stuckRunMs=1e12 回落默认（检查间隔仍 60000）', h.scheduled?.ms, 60000)
      h.emit('subagent/start', { runId: 'r-big', parentSessionId: 'sess-big' })
      h.advance(10 * 60 * 1000 - 1)
      h.tick()
      check('43.14 stuckRunMs=1e12 回落 10 分钟：599999ms 不提示', h.warns.length, 0)
      h.advance(1)
      h.tick()
      check('43.14 stuckRunMs=1e12 回落 10 分钟：600000ms 提示', h.warns.length, 1)
      dispose()
    }
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, {
        ...h.config, stuckRunMs: 5000, orphanRunMs: 1e12,
      })
      h.emit('subagent/start', { runId: 'r-orbig', parentSessionId: 'sess-orbig' })
      h.advance(9999)
      h.tick()
      check('43.14 orphanRunMs=1e12 回落 stuckRunMs*2：9999ms 仍保留', stuckWatcherStats(h.ctx).runs, 1)
      h.advance(1)
      h.tick()
      check('43.14 orphanRunMs=1e12 回落 stuckRunMs*2：10000ms 回收', stuckWatcherStats(h.ctx).runs, 0)
      dispose()
    }

    // ── 43.15 FIX18：卡死判定从「纯墙钟」改为「无进展」 ──
    //
    // 关键语义：elapsedMs（总运行时长）只进文案；是否提示只看 idleMs
    // （now - lastProgressAt）。session/event 只要来自该子代理 session 就刷新
    // lastProgressAt。旧纯墙钟实现会在「正常工作但跑得久」时误报。

    // 43.15.1 关键回归：事件持续来 → 跑到 60 分钟也不提示（旧实现会在第 10 分钟误报）
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config })
      h.emit('subagent/start', {
        runId: 'r-long-f18', id: 'sess-long-f18', parentSessionId: 'sess-parent', name: 'long-task',
      })
      for (let i = 1; i <= 6; i += 1) {
        h.advance(10 * 60 * 1000)
        h.emit('session/event', { id: 'sess-long-f18' }, { type: 'assistant/message', data: {} })
        h.tick()
        check('43.15.1 第 ' + i + ' 个 10 分钟末尾有事件 → 不提示', h.warns.length, 0)
      }
      check('43.15.1 累计运行 60 分钟仍不提示（旧纯墙钟会误报）', h.warns.length, 0)
      check('43.15.1 默认无进展阈值 = 10 分钟', DEFAULT_STUCK_IDLE_MS, 600000)
      check('43.15.1 旧名 DEFAULT_STUCK_RUN_MS 保持兼容', DEFAULT_STUCK_RUN_MS, DEFAULT_STUCK_IDLE_MS)
      dispose()
    }

    // 43.15.2 无任何事件 → 到阈值提示（文案区分 elapsed 与 idle）
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config })
      h.emit('subagent/start', { runId: 'r-idle-f18', id: 'sess-idle-f18', parentSessionId: 'p', name: 'idle-task' })
      h.advance(10 * 60 * 1000 - 1)
      h.tick()
      check('43.15.2 无事件 599999ms 不提示', h.warns.length, 0)
      h.advance(1)
      h.tick()
      check('43.15.2 无事件 600000ms 提示一次', h.warns.length, 1)
      const text = h.warns[0] ?? ''
      check('43.15.2 文案同时给出已运行与最近无事件分钟数',
        text.includes('已运行 10 分钟，其中最近 10 分钟没有任何新事件（无输出）'), true)
      dispose()
    }

  return { installStuckWatcher, buildStuckReminder, stuckWatcherStats, DEFAULT_STUCK_IDLE_MS, DEFAULT_STUCK_RUN_MS, DEFAULT_STUCK_CHECK_MS, MAX_TIMER_DELAY_MS, makeStuckHarness }
  }
}
/** 原 test.mjs 行 5124-5510（387 行）。 */
export async function part23(shared) {
  const { installStuckWatcher, buildStuckReminder, stuckWatcherStats, DEFAULT_STUCK_IDLE_MS, DEFAULT_STUCK_RUN_MS, DEFAULT_STUCK_CHECK_MS, MAX_TIMER_DELAY_MS, makeStuckHarness } = shared
    // 43.15.3 提示后来事件 → lastProgressAt 更新（不重复提示，idle 重置；且不再按 elapsed 回收）
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, {
        ...h.config, stuckIdleMs: 5000, orphanRunMs: 10000,
      })
      h.emit('subagent/start', { runId: 'r-reset-f18', id: 'sess-reset-f18', parentSessionId: 'p', name: 'reset' })
      h.advance(6000)
      h.tick()
      check('43.15.3 无事件 6000ms 先提示一次', h.warns.length, 1)
      h.emit('session/event', { id: 'sess-reset-f18' }, { type: 'assistant/message' })
      h.advance(4000) // 总 elapsed 10000 ≥ orphan，但 idle 只有 4000
      h.tick()
      check('43.15.3 提示后事件刷新进展：elapsed 到 orphan 也不回收', stuckWatcherStats(h.ctx).runs, 1)
      check('43.15.3 提示后事件刷新进展：不重复提示', h.warns.length, 1)
      h.advance(6000) // 距最后进展 10000 → 孤儿回收
      h.tick()
      check('43.15.3 事件后重新计时：idle 到 orphan 才回收', stuckWatcherStats(h.ctx).runs, 0)
      dispose()
    }

    // 43.15.4 其它 session 的事件不影响该 run 的计时
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config })
      h.emit('subagent/start', { runId: 'r-mine-f18', id: 'sess-mine-f18', parentSessionId: 'p', name: 'mine' })
      h.advance(9 * 60 * 1000)
      h.emit('session/event', { id: 'sess-other-f18' }, { type: 'assistant/message' })
      h.advance(60 * 1000)
      h.tick()
      check('43.15.4 其它 session 事件不刷新本 run：到 10 分钟仍提示', h.warns.length, 1)
      check('43.15.4 其它 session 事件不改变本 run 记录', stuckWatcherStats(h.ctx).runs, 1)
      dispose()
    }

    // 43.15.5 stuckIdleMs 可配置（5000ms）
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config, stuckIdleMs: 5000, stuckCheckMs: 1000 })
      h.emit('subagent/start', { runId: 'r-idlecfg', id: 'sess-idlecfg', parentSessionId: 'p', name: 'cfg' })
      h.advance(4999)
      h.tick()
      check('43.15.5 stuckIdleMs=5000：4999ms 不提示', h.warns.length, 0)
      h.advance(1)
      h.tick()
      check('43.15.5 stuckIdleMs=5000：5000ms 提示', h.warns.length, 1)
      check('43.15.5 文案按 stuckIdleMs 计算无进展分钟数',
        (h.warns[0] ?? '').includes('最近 0.1 分钟没有任何新事件'), true)
      dispose()
    }

    // 43.15.6 stuckRunMs 作为向后兼容别名生效
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config, stuckRunMs: 5000 })
      h.emit('subagent/start', { runId: 'r-alias', id: 'sess-alias', parentSessionId: 'p', name: 'alias' })
      h.advance(4999)
      h.tick()
      check('43.15.6 只配 stuckRunMs：4999ms 不提示', h.warns.length, 0)
      h.advance(1)
      h.tick()
      check('43.15.6 只配 stuckRunMs：5000ms 提示（别名生效）', h.warns.length, 1)
      dispose()
    }

    // 43.15.7 两者都配 → 以 stuckIdleMs 为准
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, {
        ...h.config, stuckIdleMs: 3000, stuckRunMs: 9000,
      })
      h.emit('subagent/start', { runId: 'r-both-1', id: 'sess-both-1', parentSessionId: 'p', name: 'both1' })
      h.advance(2999)
      h.tick()
      check('43.15.7 stuckIdleMs=3000/stuckRunMs=9000：2999ms 不提示', h.warns.length, 0)
      h.advance(1)
      h.tick()
      check('43.15.7 stuckIdleMs 优先：3000ms 提示（不是 9000ms）', h.warns.length, 1)
      dispose()
    }
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, {
        ...h.config, stuckIdleMs: 9000, stuckRunMs: 3000,
      })
      h.emit('subagent/start', { runId: 'r-both-2', id: 'sess-both-2', parentSessionId: 'p', name: 'both2' })
      h.advance(3000)
      h.tick()
      check('43.15.7 stuckIdleMs=9000/stuckRunMs=3000：3000ms 不提示', h.warns.length, 0)
      h.advance(6000)
      h.tick()
      check('43.15.7 stuckIdleMs 优先：9000ms 才提示', h.warns.length, 1)
      dispose()
    }

    // 43.15.8 孤儿回收基于 idleMs：有事件时不按 elapsed 回收
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config, stuckIdleMs: 5000 })
      h.emit('subagent/start', { runId: 'r-orphan-idle', id: 'sess-orphan-idle', parentSessionId: 'p', name: 'oi' })
      h.advance(9000)
      h.emit('session/event', { id: 'sess-orphan-idle' }, { type: 'tool/start' })
      h.advance(1000) // elapsed 10000 = 默认 orphan（stuckIdleMs*2），idle 仅 1000
      h.tick()
      check('43.15.8 有事件时 elapsed 到 orphan 不回收', stuckWatcherStats(h.ctx).runs, 1)
      h.advance(4000) // idle 5000 → 提示
      h.tick()
      check('43.15.8 idle 到 stuckIdleMs 正常提示', h.warns.length, 1)
      h.advance(4999) // idle 9999 < orphan 10000
      h.tick()
      check('43.15.8 idle 未到 orphan 仍保留', stuckWatcherStats(h.ctx).runs, 1)
      h.advance(1) // idle 10000
      h.tick()
      check('43.15.8 idle 到 orphan 才回收', stuckWatcherStats(h.ctx).runs, 0)
      check('43.15.8 回收同时清 notified', stuckWatcherStats(h.ctx).notified, 0)
      dispose()
    }

    // 43.15.9 name 缺失用 runId 兜底（idle 口径下仍成立）
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config })
      h.emit('subagent/start', {
        runId: 'run-no-name-f18', id: 'sess-noname-f18', parentSessionId: 'p',
      })
      h.advance(10 * 60 * 1000)
      h.tick()
      check('43.15.9 缺 name 时提示一次', h.warns.length, 1)
      check('43.15.9 缺 name 时用 runId 兜底', (h.warns[0] ?? '').includes('run-no-name-f18'), true)
      dispose()
    }

    // 43.15.10 卸载时摘掉 session/event 监听
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config })
      h.emit('subagent/start', { runId: 'r-unload-f18', id: 'sess-unload-f18', parentSessionId: 'p' })
      check('43.15.10 安装后有记录', stuckWatcherStats(h.ctx).runs, 1)
      check('43.15.10 安装后 session/event 监听 = 1', h.listenerCounts['session/event'], 1)
      dispose()
      check('43.15.10 卸载调用 session/event 的 off', h.offCalls.includes('session/event'), true)
      check('43.15.10 卸载后 session/event 监听被摘除', h.listenerCounts['session/event'] ?? 0, 0)
      check('43.15.10 卸载后记录清空', stuckWatcherStats(h.ctx), { runs: 0, notified: 0, runKeyById: 0 })
      h.emit('session/event', { id: 'sess-unload-f18' }, { type: 'assistant/message' })
      h.advance(60 * 60 * 1000)
      h.tick()
      check('43.15.10 卸载后事件与计时都不再产生提示', h.warns.length, 0)
    }

    // 43.15.11 event.sessionId 兜底：session 参数缺失时也能识别 session id
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config })
      h.emit('subagent/start', { runId: 'r-fallback', id: 'sess-fallback', parentSessionId: 'p', name: 'fb' })
      h.advance(9 * 60 * 1000)
      h.emit('session/event', undefined, { sessionId: 'sess-fallback', type: 'assistant/message' })
      h.advance(60 * 1000)
      h.tick()
      check('43.15.11 event.sessionId 兜底可刷新进展（不提示）', h.warns.length, 0)
      h.advance(9 * 60 * 1000) // idle 10 分钟
      h.tick()
      check('43.15.11 无后续事件到 10 分钟提示', h.warns.length, 1)
      dispose()
    }

    // 43.15.12 status 只是可选措辞，不参与判定，异常也不影响
    {
      const h = makeStuckHarness()
      h.ctx.get = (service) => (service === 'agents'
        ? { get: (id) => ({ id, status: 'running' }) }
        : undefined)
      const dispose = installStuckWatcher(h.ctx, { ...h.config })
      h.emit('subagent/start', { runId: 'r-status', id: 'sess-status', parentSessionId: 'p', name: 'status' })
      h.advance(10 * 60 * 1000)
      h.tick()
      check('43.15.12 status=running 仍按无进展提示（status 不参与判定）', h.warns.length, 1)
      check('43.15.12 可取到 status 时写进文案',
        (h.warns[0] ?? '').includes('（当前 status=running）'), true)
      dispose()
    }
    {
      const h = makeStuckHarness()
      h.ctx.get = (service) => (service === 'agents'
        ? { get() { throw new Error('status boom') } }
        : undefined)
      const dispose = installStuckWatcher(h.ctx, { ...h.config })
      h.emit('subagent/start', { runId: 'r-status-boom', id: 'sess-status-boom', parentSessionId: 'p', name: 'sb' })
      h.advance(10 * 60 * 1000)
      h.tick()
      check('43.15.12 status 读取抛错不影响提示', h.warns.length, 1)
      check('43.15.12 取不到 status 就不写', (h.warns[0] ?? '').includes('status='), false)
      dispose()
    }

    // ── 43.16 FIX19（R4 / L1-B P2-1）：配置边界下看门狗不得静默永不提示 ──
    //
    // 修前两处边界都会「先回收、后提示」→ 探针 warns=0 runs=0：
    //   1. stuckIdleMs > 2^30 时默认 orphan 被 Math.min 钳到 MAX <= idle；
    //   2. 显式 orphanRunMs <= stuckIdleMs 被静默接受。
    // 修法是「配置期校正 orphan > idle」+「检查顺序改为先提示、后回收」；
    // 下面两组断言分别锁住这两半，任意一半回退都会红。

    // 43.16.1 默认 orphan 不再夹到 MAX_TIMER_DELAY_MS（L1-B MA 变异点）
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config, stuckIdleMs: MAX_TIMER_DELAY_MS })
      check('43.16.1 stuckIdleMs=2^31-1：安装期无配置告警', h.warns.length, 0)
      h.emit('subagent/start', {
        runId: 'r-max-idle', id: 'sess-max-idle', parentSessionId: 'p', name: 'max',
      })
      h.advance(MAX_TIMER_DELAY_MS)
      h.tick()
      check('43.16.1 到 2^31-1 无进展必须提示一次（修前 warns=0）', h.warns.length, 1)
      check('43.16.1 默认 orphan = stuckIdleMs*2、不夹 MAX：记录仍保留（修前被回收）',
        stuckWatcherStats(h.ctx).runs, 1)
      check('43.16.1 提示后 notified=1', stuckWatcherStats(h.ctx).notified, 1)
      h.advance(MAX_TIMER_DELAY_MS - 1)
      h.tick()
      check('43.16.1 idle=2*MAX-1 未到 orphan：不重复提示、记录仍在',
        [h.warns.length, stuckWatcherStats(h.ctx).runs], [1, 1])
      h.advance(1)
      h.tick()
      check('43.16.1 idle=2*MAX 到 orphan：记录 / 已提示 / 索引全清',
        stuckWatcherStats(h.ctx), { runs: 0, notified: 0, runKeyById: 0 })
      dispose()
    }

    // 43.16.2 显式 orphanRunMs < stuckIdleMs：配置期校正为 2 倍 + warnOnce
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, {
        ...h.config, stuckIdleMs: 5000, orphanRunMs: 3000,
      })
      check('43.16.2 倒挂配置安装期告警一次', h.warns.length, 1)
      const text = h.warns[0] ?? ''
      check('43.16.2 告警写明原值与校正值',
        [
          text.includes('orphanRunMs=3000'),
          text.includes('stuckIdleMs=5000'),
          text.includes('已校正为 10000ms'),
        ], [true, true, true])
      h.emit('subagent/start', {
        runId: 'r-inverted', id: 'sess-inverted', parentSessionId: 'p', name: 'inv',
      })
      h.advance(4000)
      h.tick()
      check('43.16.2 idle=4000（旧 orphan 阈值）不回收（修前 runs=0）',
        stuckWatcherStats(h.ctx).runs, 1)
      check('43.16.2 idle=4000 未到提示阈值不提示', h.warns.length, 1)
      h.advance(1000)
      h.tick()
      check('43.16.2 idle=5000 到提示阈值：提示一次（修前永不提示）', h.warns.length, 2)
      check('43.16.2 idle=5000 提示后记录保留', stuckWatcherStats(h.ctx).runs, 1)
      h.advance(4999)
      h.tick()
      check('43.16.2 idle=9999 未到校正后 orphan：记录仍在', stuckWatcherStats(h.ctx).runs, 1)
      h.advance(1)
      h.tick()
      check('43.16.2 idle=10000 到校正后 orphan：全清',
        stuckWatcherStats(h.ctx), { runs: 0, notified: 0, runKeyById: 0 })
      dispose()
    }

    // 43.16.3 orphanRunMs === stuckIdleMs 也必须校正（要求「严格大于」）
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, {
        ...h.config, stuckIdleMs: 5000, orphanRunMs: 5000,
      })
      check('43.16.3 orphan == idle 也告警校正', h.warns.length, 1)
      h.emit('subagent/start', {
        runId: 'r-equal', id: 'sess-equal', parentSessionId: 'p', name: 'eq',
      })
      h.advance(5000)
      h.tick()
      check('43.16.3 idle=5000：先提示一次（不是先回收）', h.warns.length, 2)
      check('43.16.3 idle=5000：提示后记录保留', stuckWatcherStats(h.ctx).runs, 1)
      h.advance(5000)
      h.tick()
      check('43.16.3 idle=10000：到校正后 orphan 才回收', stuckWatcherStats(h.ctx).runs, 0)
      dispose()
    }

    // 43.16.4 合法显式 orphan > idle：不过度校正、无配置告警
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, {
        ...h.config, stuckIdleMs: 5000, orphanRunMs: 12000,
      })
      check('43.16.4 合法配置安装期无告警', h.warns.length, 0)
      h.emit('subagent/start', {
        runId: 'r-valid-orphan', id: 'sess-valid-orphan', parentSessionId: 'p', name: 'vo',
      })
      h.advance(6000)
      h.tick()
      check('43.16.4 idle=6000：提示一次', h.warns.length, 1)
      h.advance(5999)
      h.tick()
      check('43.16.4 idle=11999：未到显式 orphan 不回收', stuckWatcherStats(h.ctx).runs, 1)
      h.advance(1)
      h.tick()
      check('43.16.4 idle=12000：按显式 orphan 回收', stuckWatcherStats(h.ctx).runs, 0)
      dispose()
    }

    // 43.16.5 单次检查同时跨过两个阈值：先提示、后回收（顺序回退变异点）
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config, stuckIdleMs: 5000 })
      h.emit('subagent/start', {
        runId: 'r-jump', id: 'sess-jump', parentSessionId: 'p', name: 'jump',
      })
      h.advance(20000)
      h.tick()
      check('43.16.5 跨过 idle 与 orphan：仍必须提示（修前先回收 → warns=0）',
        h.warns.length, 1)
      check('43.16.5 提示后回收语义不变：记录全清',
        stuckWatcherStats(h.ctx), { runs: 0, notified: 0, runKeyById: 0 })
      dispose()
    }

    // ── 43.17 FIX19（R4 / L1-B P3-1 / MC）：onEnd 必须同步清 runKeyById ──
    //
    // 修前 onEnd 的 `runKeyById.delete(record.id)` 无测试覆盖：删掉它 test.mjs
    // 仍全绿（L1-B 3.4 MC）。正常 end 后索引残留会让「已结束的 id」永久可反查：
    // 虽然 onSessionEvent 查不到 record 时会 return，但索引本身不再有界。

    // 43.17.1 start 只带 id、end 只带 id
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config })
      h.emit('subagent/start', { id: 'sess-end-idx', parentSessionId: 'p' })
      check('43.17.1 start 后 runs=1 / runKeyById=1', stuckWatcherStats(h.ctx),
        { runs: 1, notified: 0, runKeyById: 1 })
      h.advance(10 * 60 * 1000)
      h.tick()
      check('43.17.1 提示后 notified=1', stuckWatcherStats(h.ctx).notified, 1)
      h.emit('subagent/end', { id: 'sess-end-idx', parentSessionId: 'p' })
      check('43.17.1 end 后三集合全清（删清理则 runKeyById 残留 1）',
        stuckWatcherStats(h.ctx), { runs: 0, notified: 0, runKeyById: 0 })
      dispose()
    }

    // 43.17.2 start 带 runId + id、end 只带 runId：id 索引也要清
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config })
      h.emit('subagent/start', {
        runId: 'r-end-mixed', id: 'sess-end-mixed', parentSessionId: 'p',
      })
      check('43.17.2 start 同时带 runId / id：runKeyById=1',
        stuckWatcherStats(h.ctx).runKeyById, 1)
      h.emit('subagent/end', { runId: 'r-end-mixed', parentSessionId: 'p' })
      check('43.17.2 end 只带 runId：id 索引同步清空（删清理则残留 1）',
        stuckWatcherStats(h.ctx), { runs: 0, notified: 0, runKeyById: 0 })
      dispose()
    }

    // 43.17.3 end 后同 id 重新 start：索引重建且功能正常（不是把索引删死）
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config })
      h.emit('subagent/start', { id: 'sess-reid', parentSessionId: 'p' })
      h.emit('subagent/end', { id: 'sess-reid', parentSessionId: 'p' })
      check('43.17.3 end 后索引归零', stuckWatcherStats(h.ctx).runKeyById, 0)
      h.emit('subagent/start', { id: 'sess-reid', parentSessionId: 'p' })
      check('43.17.3 同 id 重开后索引重建', stuckWatcherStats(h.ctx).runKeyById, 1)
      h.emit('session/event', { id: 'sess-reid' }, { type: 'assistant/message' })
      h.advance(9 * 60 * 1000)
      h.tick()
      check('43.17.3 新 run 的事件按新记录刷新（idle 9 分钟不提示）', h.warns.length, 0)
      h.advance(60 * 1000)
      h.tick()
      check('43.17.3 新 run 到阈值提示一次', h.warns.length, 1)
      dispose()
    }

    // 43.17.4 未知 id 的 end 不得误清其它记录 / 索引
    {
      const h = makeStuckHarness()
      const dispose = installStuckWatcher(h.ctx, { ...h.config })
      h.emit('subagent/start', { id: 'sess-known', parentSessionId: 'p' })
      h.emit('subagent/end', { id: 'sess-unknown', parentSessionId: 'p' })
      check('43.17.4 未知 id 的 end 不影响既有记录', stuckWatcherStats(h.ctx),
        { runs: 1, notified: 0, runKeyById: 1 })
      dispose()
    }
}
/** 原 test.mjs 行 5513-5886（374 行）。 */
export async function part24() {
  // ── [44] FIX17：enabled:false 不登记 no-op effect ──
  //
  // §6.7：installStuckWatcher 在 disabled 时返回 no-op；若 apply 仍把它接到
  // ctx.effect，插件会多一个「装了但什么都不做」的清理函数。这里用可计数的
  // fakeCtx 断言：默认安装 6 个 effect，disabled 时与未安装看门狗一致（5 个，
  // 只剩投影 + 并发闸 + 进度闸 + 完成提醒 + 委派后提示 disposer）。
  // 【变更 2026-11-28 W4-26 跨工位】5→6 / 4→5：L3 把 installPostExecuteNotice 的
  // disposer 接到 ctx.effect（apply 级 effect 整体 +1）。全服务口径 8→9 由
  // scripts/effect-probe.mjs 独立进程实测（本文件新增一条同口径断言）。
  // 数字口径以 scripts/effect-probe.mjs 为可复跑证据；改接线必须两处同时变。
  sectionMark('[44] FIX17：disabled 时不登记 no-op effect')
  {
    const withWatcher = fakeCtx()
    apply(withWatcher)
    await new Promise((resolve) => setTimeout(resolve, 20))
    const withoutWatcher = fakeCtx()
    apply(withoutWatcher, { stuckWatcher: { enabled: false } })
    await new Promise((resolve) => setTimeout(resolve, 20))
    check('[44] 默认安装：投影 + 3 个闸 + 卡死看门狗 + 委派提示 = 6 个 effect', withWatcher.effects.length, 6)
    check('[44] enabled:false：与未安装看门狗一致 = 5 个 effect', withoutWatcher.effects.length, 5)
    check('[44] disabled 恰好少 1 个卡死看门狗 effect', withWatcher.effects.length - withoutWatcher.effects.length, 1)
    // 全服务口径（W4-26 跨工位 8→9）：systemPrompt（2 条提示）+ ctx.inject（进度投影晚绑定）
    // 各多登记 effect；与 scripts/effect-probe.mjs 的「全服务」档同源。
    const fullService = fakeCtx({
      inject: true,
      systemPrompt: { section: () => () => {}, getSectionOrder: () => undefined },
    })
    apply(fullService)
    await new Promise((resolve) => setTimeout(resolve, 20))
    check('[44] 全服务（systemPrompt + inject）：投影 + 2 提示 + 3 闸 + 看门狗 + 委派提示 = 9 个 effect',
      fullService.effects.length, 9)
  }

  // ── [45] R1 修复：确认语义收紧（P1）/ unavailable 生命周期（M1）/ 卸载摘监听（P2）──
  //
  // 三个缺陷（第二轮三层审计：L2-C1 探针 + L1-B P2-2）：
  //   P1：确认卡**任意**选项都让闸永久放行并发 —— single 模式点推荐项
  //       （= 用户选了「不派发」）也被当成「同意并发」，此后本会话全部放行；
  //   M1：unavailable 标记写入后从不清除 —— turn/start 不自愈、单会话 reset 漏清；
  //   P2：gate dispose 只清状态不摘监听器 —— off 调用数 0，卸载后闸仍拦。
  //
  // 本节同时钉两层证据：
  //   A. **返回值语义**（直接调 askUserToConfirmConcurrency，按结构化字段断言）；
  //   B. **可观测后果**（同轮第 2 路 PASSED / BLOCKED）—— 后者才是无法被文案
  //      改动骗过的证据：P1 的修法必须让「single 点推荐项 → 第 2 路 BLOCKED」成立。
  sectionMark('[45] R1：确认语义（P1）/ unavailable 生命周期（M1）/ 卸载摘监听（P2）')
  {
    const gate = await import('../lib/gate.mjs')
    const { askUserToConfirmConcurrency } = await import('../lib/tools.mjs')
    const { readFileSync } = await import('node:fs')

    const PARALLEL_TASK = '审查这 8 个模块的架构设计，每个都要深度分析'
    const SERIAL_TASK = '先分析架构问题，然后重构核心模块'
    const SINGLE_TASK = '帮我看看这个函数'

    // ══ A. 返回值语义（不解析文案，只看结构化字段）══
    const askDirect = async (task, pick, options = {}) => {
      const scored = scoreTask(task)
      const asked = []
      const userQuestions = options.noService === true
        ? undefined
        : {
          async ask(request) {
            asked.push(request)
            const question = request.questions[0]
            return { answers: [pick(question)] }
          },
        }
      const ctx = { get: (service) => (service === 'userQuestions' ? userQuestions : undefined) }
      const agent = { session: { id: 'r1-direct-' + Math.random().toString(36).slice(2) } }
      const result = await askUserToConfirmConcurrency(ctx, agent, scored.verdict, scored.dimensions)
      return { result, asked, agent, verdict: scored.verdict }
    }
    const pickRec = (question) => ({ id: question.id, selected: [question.options[0].label] })
    const pickLabel = (text) => (question) => ({
      id: question.id,
      selected: [question.options.find((option) => option.label.includes(text)).label],
    })

    // A1. single 模式点**推荐项**（推荐项本身就是「不派发」）：答复过 ≠ 同意并发
    const singleRec = await askDirect(SINGLE_TASK, pickRec)
    check('[45] P1：single 模式点推荐项 → confirmed === false',
      singleRec.result.confirmed, false)
    check('[45] P1：single 模式点推荐项 → concurrencyApproved === false',
      singleRec.result.concurrencyApproved, false)
    check('[45] P1：single 模式点推荐项 → answered === true（确实答复了，语义不混用）',
      singleRec.result.answered, true)
    check('[45] P1：single 模式点推荐项 → 回执仍写「按建议执行」（文案未改）',
      singleRec.result.text.includes('按建议执行'), true)

    // A2. parallel 模式点推荐项：这才是真正的「同意并发」
    const parallelRec = await askDirect(PARALLEL_TASK, pickRec)
    check('[45] P1：parallel 模式点推荐项 → confirmed === true',
      parallelRec.result.confirmed, true)
    check('[45] P1：parallel 模式点推荐项 → concurrencyApproved === true',
      parallelRec.result.concurrencyApproved, true)

    // A3. 明确拒绝并发
    // 【人话化变更 2026-11-26】「改为串行（按序执行）」→「一件件做，不并发」
    const chooseSerial = await askDirect(PARALLEL_TASK, pickLabel('一件件做，不并发'))
    check('[45] P1：改选「一件件做，不并发」→ confirmed === false',
      chooseSerial.result.confirmed, false)
    // 【人话化变更】「不派发，主会话直接做」→「不用助手，我直接做」
    const chooseNone = await askDirect(PARALLEL_TASK, pickLabel('不用助手'))
    check('[45] P1：改选「不派发」→ confirmed === false',
      chooseNone.result.confirmed, false)

    // A4. 自定义输入：无法从自由文本推断「同意并发」→ 不放行
    const custom = await askDirect(PARALLEL_TASK,
      (question) => ({ id: question.id, selected: [], custom: '随便' }))
    check('[45] P1：自定义输入「随便」→ confirmed === false', custom.result.confirmed, false)
    check('[45] P1：自定义输入「随便」→ answered === true', custom.result.answered, true)

    // A5. 未作答
    const unanswered = await askDirect(PARALLEL_TASK,
      (question) => ({ id: question.id, selected: [] }))
    check('[45] P1：未作答 → confirmed === false', unanswered.result.confirmed, false)
    check('[45] P1：未作答 → answered === false', unanswered.result.answered, false)

    // A6. serial 模式明确改选「改为并发 2 路」→ 用户主动要求并发 → 放行
    const serialToParallel = await askDirect(SERIAL_TASK, pickLabel('改为并发'))
    check('[45] P1：serial 改选「改为并发 2 路」→ confirmed === true（明确同意并发）',
      serialToParallel.result.confirmed, true)

    // A7. 未登记的 label（第三方 UI / 宿主回填）→ 未知 → 不放行
    const unknownLabel = await askDirect(PARALLEL_TASK,
      (question) => ({ id: question.id, selected: ['随便选的'] }))
    check('[45] P1：未登记的选项 label → confirmed === false（不按文案猜）',
      unknownLabel.result.confirmed, false)

    // A8. 无 userQuestions 服务 → 降级：三个语义字段全 false（语义不混用）
    const noService = await askDirect(PARALLEL_TASK, pickRec, { noService: true })
    check('[45] P1：无提问服务 → confirmed / concurrencyApproved 均 false',
      [noService.result.confirmed, noService.result.concurrencyApproved], [false, false])
    gate.resetConcurrencyConfirmation()

    // A9. 源码级护栏：解锁判定必须读结构化字段，且不得回到文案前缀判断
    const toolsSource = readFileSync(new URL('./lib/tools.mjs', PLUGIN_URL), 'utf8')
    check('[45] P1：解锁判定同时要求 concurrencyApproved',
      toolsSource.includes('confirmation.concurrencyApproved === true'), true)
    check('[45] P1：确认语义不使用文案前缀判断（回归脆弱耦合）',
      /startsWith\(\s*['"](?:按建议执行|改为串行|不派发|改为并发)/.test(toolsSource), false)

    // ══ B. 可观测后果：确认结果 → 闸是否放行第 2 路 ══
    const makeToolsCtx = (userQuestions) => {
      const defs = []
      const target = {
        get(service) {
          if (service === 'sessionProjections') return { async register() { return { stateOf: () => [{ provider: 'magpie', model: 'zhipu/glm-5.3-flash' }], async dispose() {} } } }
          if (service === 'settings') return { describe: () => [{ ns: 'subagent-route-badge', value: null }] }
          if (service === 'agentTeams') return { isEnabled: () => true }
          if (service === 'tools') return { view: () => ({ visible: new Map(), knownNames: new Set() }), definitions: () => [] }
          if (service === 'llm') return { listProviders: () => [{ id: 'magpie', models: [{}] }] }
          if (service === 'userQuestions') return userQuestions
          return undefined
        },
        on() {},
        effect(fn) {
          const cleanup = fn()
          return () => { if (typeof cleanup === 'function') cleanup() }
        },
        logger: { warn() {}, debug() {} },
        tools: { register(definition) { defs.push(definition); return () => {} } },
      }
      return { ctx: target, defs }
    }
    const makeGateCtx = () => makeGateCtxShared({ exposeEventMap: true, gateGetter: true, trackOff: true })
    const settleMicrotasks = async (count = 2) => {
      for (let index = 0; index < count; index += 1) await Promise.resolve()
    }
    const dispatchOnce = async (gateCtx, agent, runId) => {
      if (typeof gateCtx.gate !== 'function') return { started: false, unhooked: true }
      let started = false
      try {
        await gateCtx.gate({ name: 'subagent', agent, arguments: {} }, async () => {
          started = true
          await settleMicrotasks()
          gateCtx.emit('subagent/start', {
            runId, parentSessionId: agent.session.id, id: 'child-' + runId, local: true,
          })
          return 'ok'
        })
      } catch { /* 被闸拦下 */ }
      return { started, unhooked: false }
    }
    const offTotalOf = (gateCtx) => Object.values(gateCtx.offCount)
      .reduce((sum, count) => sum + count, 0)
    const listenerCountsOf = (gateCtx) => Object.fromEntries(
      [...gateCtx.byEvent].map(([event, list]) => [event, list.length]),
    )

    /** 跑一次真实卡片（经 suggest_concurrency 工具），再看同轮第 2 路是否放行。 */
    const cardThenTwoPaths = async (task, pick, tag) => {
      gate.resetConcurrencyConfirmation()
      const gateCtx = makeGateCtx()
      const disposeGate = gate.installConcurrencyGate(gateCtx)
      const harness = makeToolsCtx({
        async ask(request) {
          const question = request.questions[0]
          return { answers: [pick(question)] }
        },
      })
      apply(harness.ctx)
      const tool = harness.defs.find((definition) => definition.name === 'suggest_concurrency')
      const agent = { session: { id: 'r1-gate-' + tag } }
      await tool.execute({ task }, { agent })
      const confirmed = gate.isConcurrencyConfirmed(agent)
      const first = await dispatchOnce(gateCtx, agent, tag + '-1')
      const second = await dispatchOnce(gateCtx, agent, tag + '-2')
      disposeGate()
      gate.resetConcurrencyConfirmation()
      return { confirmed, first: first.started, second: second.started }
    }

    // B1. P1 的原始形态：single 模式点推荐项（= 不派发）→ 第 2 路必须仍被拦
    const b1 = await cardThenTwoPaths(SINGLE_TASK, pickRec, 'single-rec')
    check('[45] P1：single 点推荐项 → 闸未解锁（修前 unlocked=true）', b1.confirmed, false)
    check('[45] P1：single 点推荐项 → 第 1 路放行', b1.first, true)
    check('[45] P1：single 点推荐项 → 第 2 路仍被拦（修前 PASSED）', b1.second, false)

    // B2. 对照：parallel 模式点推荐项 → 真正解锁，第 2 路放行
    const b2 = await cardThenTwoPaths(PARALLEL_TASK, pickRec, 'parallel-rec')
    check('[45] P1：parallel 点推荐项 → 闸已解锁', b2.confirmed, true)
    check('[45] P1：parallel 点推荐项 → 第 2 路放行', b2.second, true)

    // B3. 改选「改为串行」→ 未解锁，第 2 路被拦
    const b3 = await cardThenTwoPaths(PARALLEL_TASK, pickLabel('一件件做，不并发'), 'choose-serial')
    check('[45] P1：改选「改为串行」→ 闸未解锁', b3.confirmed, false)
    check('[45] P1：改选「改为串行」→ 第 2 路被拦', b3.second, false)

    // B4. 自定义输入 → 未解锁，第 2 路被拦
    const b4 = await cardThenTwoPaths(PARALLEL_TASK,
      (question) => ({ id: question.id, selected: [], custom: '随便' }), 'custom')
    check('[45] P1：自定义输入 → 第 2 路被拦', b4.second, false)

    // ══ C. M1：unavailable 是「本轮探测缓存」，不得永久粘滞 ══
    gate.resetConcurrencyConfirmation()
    const m1Ctx = makeGateCtx()
    const disposeM1 = gate.installConcurrencyGate(m1Ctx)
    const m1Agent = { session: { id: 'r1-unavailable' } }
    gate.markConcurrencyUnavailable(m1Agent)
    check('[45] M1：标记后 unavailable === true', gate.isConcurrencyUnavailable(m1Agent), true)
    await dispatchOnce(m1Ctx, m1Agent, 'm1-1')
    const m1SameTurnSecond = await dispatchOnce(m1Ctx, m1Agent, 'm1-2')
    check('[45] M1：同一轮内环境不可用 → 第 2 路降级放行（既有语义保留）',
      m1SameTurnSecond.started, true)
    // 宿主每轮发 turn/start → 缓存必须失效（否则一次环境失败 = 永久失效）
    m1Ctx.emit('session/event', { id: m1Agent.session.id }, { type: 'turn/start', data: { turn: 2 } })
    check('[45] M1：turn/start 后 unavailable 被清除（修前恒 true）',
      gate.isConcurrencyUnavailable(m1Agent), false)
    const m1NewFirst = await dispatchOnce(m1Ctx, m1Agent, 'm1-3')
    const m1NewSecond = await dispatchOnce(m1Ctx, m1Agent, 'm1-4')
    check('[45] M1：新轮第 1 路仍放行（单路不受影响）', m1NewFirst.started, true)
    check('[45] M1：新轮第 2 路重新被拦（修前静默放行）', m1NewSecond.started, false)
    // 单会话 reset 必须同时清两个集合
    gate.markConcurrencyUnavailable(m1Agent)
    gate.resetConcurrencyConfirmation(m1Agent)
    check('[45] M1：单会话 reset 同时清掉 unavailable',
      [gate.isConcurrencyUnavailable(m1Agent), gate.isConcurrencyConfirmed(m1Agent)], [false, false])
    // 降级语义不能被修没：环境真的问不了时，重新探测 → 重新降级放行（不死锁）
    gate.markConcurrencyUnavailable(m1Agent)
    const m1Degraded = await dispatchOnce(m1Ctx, m1Agent, 'm1-5')
    check('[45] M1：重新探测后仍降级放行（清除不会造成死锁）', m1Degraded.started, true)
    disposeM1()
    gate.resetConcurrencyConfirmation()

    // ══ D. P2：dispose 必须真的摘掉监听器，不是只清状态 ══
    gate.resetConcurrencyConfirmation()
    const disposeCtx = makeGateCtx()
    const disposeP2 = gate.installConcurrencyGate(disposeCtx)
    const disposeAgent = { session: { id: 'r1-dispose' } }
    // 【变更 2026-11-28 agent/error】新增 listen('agent/error') 记账监听器 → 4+1=5
    check('[45] P2：安装后注册 5 个监听器',
      Object.keys(listenerCountsOf(disposeCtx)).length, 5)
    gate.markConcurrencyConfirmed(disposeAgent)
    await dispatchOnce(disposeCtx, disposeAgent, 'p2-1')
    disposeP2()
    // 【变更 2026-11-28 agent/error】agent/error 监听器一并 dispose off → 4+1=5
    check('[45] P2：dispose 调用了 5 个 off（修前为 0）', offTotalOf(disposeCtx), 5)
    check('[45] P2：dispose 后所有事件监听器被摘除',
      Object.values(listenerCountsOf(disposeCtx)).filter((count) => count !== 0), [])
    check('[45] P2：dispose 仍清空确认状态', gate.isConcurrencyConfirmed(disposeAgent), false)
    check('[45] P2：dispose 后 tools/execute 中间件不再存在（闸无法再拦）',
      typeof disposeCtx.gate, 'undefined')
    // 卸载后重装：闸恢复工作（不是把功能弄没了）
    const reinstallGate = gate.installConcurrencyGate(disposeCtx)
    gate.resetConcurrencyConfirmation()
    const afterReinstallFirst = await dispatchOnce(disposeCtx, disposeAgent, 'p2-2')
    const afterReinstallSecond = await dispatchOnce(disposeCtx, disposeAgent, 'p2-3')
    check('[45] P2：重装后第 1 路放行', afterReinstallFirst.started, true)
    check('[45] P2：重装后未确认 → 第 2 路被拦', afterReinstallSecond.started, false)
    reinstallGate()
    gate.resetConcurrencyConfirmation()
  }

  // ── [46] E1：services.warnOnce 的 key 上限（warnedOnce 无界增长修复）──
  //
  // warnedOnce 是 WeakMap<ctx, Set<key>>，Set 只增不减：注入门禁每次委派都会
  // 产生带工具名 / 探测原因的 key，异常环境下可无限增长（实测 10 万 key ≈63.5MB）。
  // 照 gate.mjs 的现成做法：每 ctx 的 Set 超过 64 个 key 就整体清空重建。
  //
  // 取舍：重置后同一 key 可能再提醒一次（gate.mjs 同款），去重只是防刷屏，
  // 不是正确性约束。
  sectionMark('[46] E1：services.warnOnce 的 key 上限（warnedOnce 无界增长修复）')
  {
    const { warnOnce } = await import('../lib/services.mjs')
    const makeWarnCtx = () => {
      const messages = []
      return { messages, logger: { warn: (message) => messages.push(message) } }
    }

    // 46.1 同一 key 第二次不提醒
    {
      const ctx = makeWarnCtx()
      warnOnce(ctx, 'same-key', 'first')
      warnOnce(ctx, 'same-key', 'second')
      check('[46] 同一 key 第二次不提醒', ctx.messages.length, 1)
    }

    // 46.2 不同 key 都提醒
    {
      const ctx = makeWarnCtx()
      warnOnce(ctx, 'key-a', 'a')
      warnOnce(ctx, 'key-b', 'b')
      check('[46] 不同 key 都提醒', ctx.messages.length, 2)
    }

    // 46.3 超过 64 个 key 后重置：第 65 个提醒，且旧 key 提醒状态被清
    {
      const ctx = makeWarnCtx()
      for (let index = 0; index < 64; index += 1) warnOnce(ctx, 'cap-' + index, 'm' + index)
      const withinLimit = ctx.messages.length
      warnOnce(ctx, 'cap-64', 'm64')
      const atReset = ctx.messages.length
      warnOnce(ctx, 'cap-0', 'm0-again')
      const afterOldKey = ctx.messages.length
      check('[46] 超过 64 个 key 后重置：第 65 个提醒，且旧 key 提醒状态被清',
        [withinLimit, atReset, afterOldKey], [64, 65, 66])
    }

    // 46.4 重置路径不抛错（logger 抛错也被吞掉）
    {
      const ctx = { logger: { warn() { throw new Error('logger down') } } }
      let threw = false
      try {
        for (let index = 0; index < 100; index += 1) warnOnce(ctx, 'err-' + index, 'm')
      } catch {
        threw = true
      }
      check('[46] 重置路径不抛错（logger 抛错也被吞掉）', threw, false)
    }
  }
}
/** 原 test.mjs 行 5888-6016（129 行）。 */
export async function part25() {
  // ── [47] L2：suggest_concurrency 推理式输出 ──
  //
  // 用户原话：「不应该仅仅展示评价……根本没说为什么要那么做，你仅仅是总结不是按照
  // 主agent进行思考的」。本节钉住三件事：
  //   1. 结构拆解优先于关键词评分：并列编号 / 分号 / 顿号 / 文件路径都要能识别，
  //      单元数与文件数分开统计；
  //   2. 报告必须是「拆解 → 并发度 → 为什么不选别的 → 风险 → 评分附录」四段式，
  //      评分与理由只能在附录，不能放开头；
  //   3. 单单元必须不派发、多单元同文件必须串行并指名冲突文件。
  sectionMark('[47] L2：suggest_concurrency 推理式输出（四段式 + 单元拆解）')
  {
    // ── 47.1 三 lane 带文件路径 → 3 单元 / 3 组文件 ──
    const THREE_LANE_TASK = '分三条 lane 并行：Lane A 修改 lib/a.mjs；Lane B 修改 lib/b.mjs；Lane C 修改 lib/c.mjs'
    const lanes = analyzeTask(THREE_LANE_TASK)
    check('[47] 三 lane → 识别 3 个单元', lanes.unitCount, 3)
    check('[47] 三 lane → 识别 3 个文件', lanes.fileCount, 3)
    check('[47] 三 lane → 单元 1 的写入文件', lanes.units[0].files, ['lib/a.mjs'])
    check('[47] 三 lane → 单元 2 的写入文件', lanes.units[1].files, ['lib/b.mjs'])
    check('[47] 三 lane → 单元 3 的写入文件', lanes.units[2].files, ['lib/c.mjs'])
    check('[47] 三 lane → 编号类型是 lane', lanes.splitter, 'lane')

    // ── 47.2 输出含四段标题（+ 附录），评分只在附录 ──
    const laneReport = buildReasoningReport(THREE_LANE_TASK)
    for (const title of ['【拆解】', '【并发度】', '【为什么不选别的】', '【风险】', '【评分（附录）】']) {
      check(`[47] 输出含标题 ${title}`, laneReport.includes(title), true)
    }
    check('[47] 首行是「并发建议」', laneReport.split('\n')[0], '并发建议')
    // A-22（P2）：推理报告的「任务：」行改为截 60（与附录 report.mjs 的 taskLineOf
    // 「任务：」行唯一出口同口径；W7-012：注释只引用符号名，不写会漂移的行号）。
    // 本条断言守的是「不改写 / 不转义 / 不丢原文」，**不是**「必须全文保留」——
    // 该任务 71 码点 > 60，旧写法全文回显，新写法截 60 + 「…」。故按语义改向：
    // 短任务（< 60 码点）仍逐字全文；长任务断言「原文开头逐字保留 + 有截断标记」。
    // R3 RM11 已预警这条会因 A-22 变红，并要求「同步更新该断言」。
    const shortTask = '检查 lib/only.mjs 的拼写'
    check('[47] 短任务（< 60 码点）任务行仍逐字保留全文',
      buildReasoningReport(shortTask).includes('任务：' + shortTask), true)
    check('[47] 任务原文不被改写 / 转义（长任务保留开头 60 码点）',
      laneReport.includes('任务：' + Array.from(THREE_LANE_TASK).slice(0, 60).join('')), true)
    check('[47] 长任务任务行有截断标记（与附录同口径，不再全文回显）',
      laneReport.split('\n').find((line) => line.startsWith('任务：'))?.endsWith('…'), true)
    const appendixIndex = laneReport.indexOf('【评分（附录）】')
    check('[47] 可并行性评分出现在附录区之后（不在开头）',
      appendixIndex >= 0 && laneReport.indexOf('可并行性 ') > appendixIndex, true)
    check('[47] 评分段含「单元 / 文件」两个口径',
      laneReport.includes('规模 3 单元 / 3 文件'), true)

    // ── 47.3 判据必须引用描述原文片段，不是关键词名 ──
    const criteriaLine = laneReport.split('\n').find((line) => line.includes('判据：')) ?? ''
    check('[47] 判据行存在', criteriaLine !== '', true)
    check('[47] 判据引用描述原文（Lane A / lib/a.mjs）',
      criteriaLine.includes('Lane A') && criteriaLine.includes('lib/a.mjs'), true)
    check('[47] 判据不是关键词名（不含「可并行性」标签）', criteriaLine.includes('可并行性'), false)

    // ── 47.4 单单元 → 不派发 + 必须写明「只解析出 1 个单元」 ──
    const singleTask = '检查 lib/only.mjs 的拼写'
    const singleAnalysis = analyzeTask(singleTask)
    check('[47] 单单元 → unitCount === 1', singleAnalysis.unitCount, 1)
    const singleReport = buildReasoningReport(singleTask)
    check('[47] 单单元 → 建议不派发', singleReport.includes('建议不派发'), true)
    check('[47] 单单元 → 必须写明「只解析出 1 个单元」', singleReport.includes('只解析出 1 个单元'), true)
    check('[47] 单单元 → 不出现「建议 N 路」', /建议 \d+ 路/.test(singleReport), false)

    // ── 47.5 两单元写同一文件 → 串行 + 指名冲突文件 ──
    const conflictTask = '① 修改 lib/shared.mjs 里的 parse 函数；② 修改 lib/shared.mjs 里的 format 函数'
    const conflictAnalysis = analyzeTask(conflictTask)
    check('[47] 同文件 → 2 个单元', conflictAnalysis.unitCount, 2)
    check('[47] 同文件 → 1 个文件', conflictAnalysis.fileCount, 1)
    check('[47] 同文件 → 冲突文件被识别',
      conflictAnalysis.conflicts.map((entry) => entry.file), ['lib/shared.mjs'])
    const conflictReport = buildReasoningReport(conflictTask)
    check('[47] 同文件 → 建议串行', conflictReport.includes('建议串行'), true)
    check('[47] 同文件 → 报告指名冲突文件路径', conflictReport.includes('lib/shared.mjs'), true)
    check('[47] 同文件 → 风险段写明写冲突', conflictReport.includes('写冲突'), true)

    // ── 47.6 ① ② ③ 能识别（含「①②③ 分别…」紧凑写法）──
    const circled = analyzeTask('① 修改 lib/a.mjs ② 修改 lib/b.mjs ③ 修改 lib/c.mjs')
    check('[47] ① ② ③ → 3 个单元', circled.unitCount, 3)
    check('[47] ① ② ③ → splitter 为 circled', circled.splitter, 'circled')
    const compactCircled = analyzeTask('①②③ 分别修改 lib/a.mjs、lib/b.mjs、lib/c.mjs')
    check('[47] 「①②③ 分别…」紧凑写法 → 3 个单元', compactCircled.unitCount, 3)
    check('[47] 「①②③ 分别…」紧凑写法 → 3 个文件', compactCircled.fileCount, 3)
    const compactLane = analyzeTask('Lane A/B/C 分别修改 lib/a.mjs、lib/b.mjs、lib/c.mjs')
    check('[47] 「Lane A/B/C 分别…」紧凑写法 → 3 个单元', compactLane.unitCount, 3)
    check('[47] 「Lane A/B/C 分别…」紧凑写法 → 3 个文件', compactLane.fileCount, 3)

    // ── 47.7 数字编号 / 分号 / 顿号并列都能识别 ──
    const numbered = analyzeTask('1. 修改 lib/a.mjs 2. 修改 lib/b.mjs 3. 修改 lib/c.mjs')
    check('[47] 1. 2. 3. → 3 个单元', numbered.unitCount, 3)
    check('[47] 1. 2. 3. → splitter 为 number', numbered.splitter, 'number')
    const semicolon = analyzeTask('修改 lib/a.mjs；更新 lib/b.mjs；补充 README.md')
    check('[47] 分号并列 → 3 个单元', semicolon.unitCount, 3)
    check('[47] 分号并列 → 3 个文件', semicolon.fileCount, 3)
    check('[47] 分号并列 → splitter 为 semicolon', semicolon.splitter, 'semicolon')
    const dunhao = analyzeTask('修改 lib/a.mjs、更新 lib/b.mjs、补充文档')
    check('[47] 顿号并列子句 → 3 个单元', dunhao.unitCount, 3)
    check('[47] 顿号并列子句 → 2 个文件（单元数≠文件数）', dunhao.fileCount, 2)

    // ── 47.8 派发单元数 vs 文件数必须分开统计 ──
    const mixedUnits = analyzeTask('① 修改 lib/a.mjs 和 lib/b.mjs；② 修改 lib/c.mjs')
    check('[47] 2 单元 / 3 文件：单元数', mixedUnits.unitCount, 2)
    check('[47] 2 单元 / 3 文件：文件数', mixedUnits.fileCount, 3)
    const tenFiles = analyzeTask('10 个文件')
    check('[47] 只给数量：单元数 10', tenFiles.unitCount, 10)
    check('[47] 只给数量：文件数 10（数量词映射）', tenFiles.fileCount, 10)

    // ── 47.9 评分仍在（附录区）且置信度随信号维度变化 ──
    const lowConf = buildReasoningReport('帮我看看这个函数')
    const midConf = buildReasoningReport('分析这 2 个模块')
    const highConf = buildReasoningReport('并发分析并评估这 10 个文件的性能，重构架构，检查每个模块')
    const confOf = (report) => report.match(/置信度：(low|mid|high)（信号 (\d)\/4）/)?.[1] ?? ''
    check('[47] 置信度三档可区分（low / mid / high）',
      [confOf(lowConf), confOf(midConf), confOf(highConf)], ['low', 'mid', 'high'])
    check('[47] 置信度附带信号维度数（0/4）', lowConf.includes('（信号 0/4）'), true)
    check('[47] 评分仍是 scoreTask 的档位（附录含可并行性 高）', laneReport.includes('可并行性 高'), true)

    // ── 47.10 反方案三段与瓶颈/依据/风险齐全 ──
    check('[47] 【为什么不选别的】含串行 / 更多路 / 不派发三条',
      ['串行：', '更多路：', '不派发：'].every((label) => laneReport.includes(label)), true)
    check('[47] 并发度段含瓶颈与依据', laneReport.includes('瓶颈：') && laneReport.includes('依据：'), true)
    check('[47] 风险段至少一条', /【风险】\n  - /.test(laneReport), true)

    // ── 47.11 旧 scoreTask 形状不受影响（评分只加导出，不改历史契约）──
    const untouched = scoreTask('并发检查这 1 个文件')
    check('[47] scoreTask verdict 仍是 10 个键',
      Object.keys(untouched.verdict).sort(),
      ['batches', 'concurrency', 'concurrencyRange', 'confidence', 'efficiency',
        'efficiencyGain', 'facts', 'mode', 'modelTier', 'writeRisk'])
    check('[47] 旧单文件任务仍是 single', untouched.verdict.mode, 'single')
  }
}

/** 按物理顺序执行本分片的全部段。 */
export async function run() {
  const part13Shared = await part13()
  await part14(part13Shared)
  const part15Shared = await part15()
  await part16(part15Shared)
  await part17()
  await part18()
  await part19()
  await part20()
  await part21()
  const part22Shared = await part22()
  await part23(part22Shared)
  await part24()
  await part25()
}
