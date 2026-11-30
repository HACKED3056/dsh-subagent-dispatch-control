/**
 * 白名单路由投影的唯一定义 / 注册 / 生命周期 owner。
 *
 * 历史：2026-11-19 从旧 lib/index.js 拆分（installPolicyProjection 由 apply 中原注册块包成函数壳）；
 * 拆分后经过多轮修复（A-06 注册回滚、P2/v11 双路径、W4-01 服务替换重注册、W4-02 服务实例跟踪等），
 * **已不再与旧实现逐字相同**。旧行号（1199–1250）属 1529 行时期快照，仅作历史参考。
 */

import { warnOnce } from './services.mjs'
import { parentRouteOf } from './route.mjs'
// W4-27：事实读取改用最底层的 lib/facts-store.mjs —— 旧实现 import './gate.mjs' 是
// 「基础设施 → 业务闸」的分层倒置（projection 是投影定义/注册 owner，不该依赖闸的
// 模块图）。旧 import 里的 readConfirmationEpochByKey（内存纪元）本文件从未使用，
// 属 import 残留，一并删除；投影实际只用磁盘纪元兜底 + 台账快照两条读事实。
import { readConfirmationEpochFromDisk, readLedgerSnapshotByKey } from './facts-store.mjs'

/** 白名单路由投影。与 dsh-tool-subagent 同 key / 同 stateVersion，引用计数共享。 */
const POLICY_KEY = 'subagentModelSelectionPolicy'
const POLICY_STATE_VERSION = 1

/**
 * 复刻官方 `assertAllowedModelRoutes`（dsh-tool-subagent/src/model-selection.ts:42-62）。
 *
 * 为什么必须逐字一致：本插件与官方**共享**同一个投影单元
 * （key = `subagentModelSelectionPolicy`），而共享单元只有一个 `def` ——
 * 谁先注册谁的定义生效。若本插件的校验比官方宽松，畸形 durable 事件
 * （空数组 / 缺字段 / 重复路由）会被静默接受，随后
 * `subagentModelSelectionPolicy()` 返回重复项或 `[]`，
 * 而 `assertAllowedModelSelection` 对 `[]` 的处理是「一律拒绝」——
 * **授权语义被悄悄改变**。
 *
 * 官方语义四条：
 *   1. 必须是数组
 *   2. 每项必须是非 null、非数组的对象
 *   3. provider / model 必须是非空字符串
 *   4. 不允许重复路由（按 provider + model 判重）
 *
 * @param {unknown} routes
 * @throws {Error} 任一条件不满足
 */
function assertAllowedModelRoutes(routes) {
  if (!Array.isArray(routes)) {
    throw new Error('subagent model selection requires an array of routes')
  }
  const seen = new Set()
  for (const candidate of routes) {
    if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)
      || typeof candidate.provider !== 'string'
      || typeof candidate.model !== 'string'
      || candidate.provider.length === 0 || candidate.model.length === 0) {
      throw new Error('subagent model selection requires non-empty provider and model ids')
    }
    const key = `${candidate.provider}\u0000${candidate.model}`
    if (seen.has(key)) {
      throw new Error(`subagent model selection repeats route "${candidate.provider}/${candidate.model}"`)
    }
    seen.add(key)
  }
}

/**
 * 极简 stateSchema，满足 ProjectionDefinition 要求的 `parse(value)` 契约。
 * 与 dsh-tool-subagent 的 zod 版语义一致：数组或 null。
 */
const policySchema = {
  parse(value) {
    if (value === null) return null
    assertAllowedModelRoutes(value)
    return value.map((route) => ({ provider: route.provider, model: route.model }))
  },
}

/**
 * 每个 ctx 的共享投影句柄：在 apply 时注册**一次**，随插件生命周期 dispose。
 *
 * 用 WeakMap 按 ctx 隔离，而不是模块级单变量：
 *   - 模块级变量会在「同一进程内多次 apply」（测试、热重载）时跨实例泄漏
 *   - WeakMap 让 ctx 被回收时条目自动消失
 *
 * 为什么不再每次读取都 register/dispose：
 *   - refs 归零时该 unit 退出 live drive 且 summaryKeySet 失效，
 *     下次注册用全新 Registration + 全新 WeakMap → 从 init 重新折叠整条日志；
 *     每次工具调用都付一次全量重折的代价。
 *   - 官方工具在时会一直持有引用（refs 不归零）所以通常不触发，
 *     但一旦 profile 没挂 subagent 工具，就是每次调用一次全量重折。
 *   - practices.md：「Registrations are effects owned by a context」。
 *
 * （W4-18：旧实现在此之前还留了一段无归属的 JSDoc 空壳，已合并进本注释。）
 */
const policyHandles = new WeakMap()

/**
 * 每个 ctx 当前 handle 所注册的**服务实例**（W4-02）。
 *
 * 为什么需要：同步路径（apply 时服务已就绪）注册后，inject 晚到回调只按
 * 「policyHandles 非空」幂等早退 —— 服务 provider 被热替换时，旧 handle 永远
 * 持有旧实例，白名单读路径持续失败（降级为「本会话未记录策略」，路由注入只剩父路由）。
 * 记下实例身份后，回调就能分辨「同一实例重复就绪（幂等）」与「换实例（必须先释放再重注册）」。
 */
const policyServiceByCtx = new WeakMap()

/**
 * 每次 apply 共享的投影服务读取（P2/v11）。
 *
 * installPolicyProjection 与 installProgressProjections 都要在 apply 时探测
 * sessionProjections；探测通过 ctx.get（未声明服务的唯一正当通道，integration
 * 的「无未声明服务直访」扫描只放行 ctx.get）。用 WeakMap 按 ctx 缓存结果，
 * 两个安装函数共享同一次读取 —— test.mjs [27] 的「apply 只读 1 次投影服务」
 * 计数契约（missing/late 场景）保持不变。
 */
const projectionServiceByCtx = new WeakMap()

/** 探测本 ctx 的 sessionProjections（每次 apply 一次；缓存共享）。 */
function resolveProjectionService(ctx) {
  if (projectionServiceByCtx.has(ctx)) return projectionServiceByCtx.get(ctx)
  let service
  try { service = ctx.get?.('sessionProjections') } catch { service = undefined }
  projectionServiceByCtx.set(ctx, service)
  return service
}

/**
 * 每个 ctx 的「apply 注册中」Promise。
 *
 * 只服务两件事：
 *   1. `apply()` 发起唯一一次注册，并把该 Promise 存放在这里；
 *   2. `readAllowedModels` 在 `policyHandles` 为空时等待它 —— 避免刚好撞上
 *      「注册正在进行」的瞬间，把「马上就有」误判成「本会话未记录策略」。
 *
 * 读路径**绝不**在这里新建注册：`check_subagent_selection` /
 * `suggest_concurrency` 声明了 `isConcurrencySafe: () => true`，工具执行期
 * 不允许做 parent-owned state 变更（P1-2）。因此 Promise 的唯一创建点是 `apply()`。
 */
const policyPending = new WeakMap()

/**
 * 每个 ctx 的 disposed 标志。
 *
 * ⚠️ 另一条泄漏路径：`apply` 里 `void register().then(...)` 是异步的。
 * 若插件在 await 期间被卸载，`ctx.effect` 会抛 INACTIVE_EFFECT，
 * 早先被 `try{}catch{}` 吞掉 → handle 永不 dispose。
 * 现在先检查 disposed 标志，已卸载则立刻回收。
 */
const policyDisposed = new WeakSet()

/**
 * 注册白名单投影（只在 apply 里调用一次）。
 *
 * apply 必须与官方 subagentModelSelectionProjectionDefinition 逐字一致地校验：
 *   - assertAllowedModelRoutes：拒绝空数组与字段缺失
 *   - 否则本插件可能先于官方注册，让整个会话用上宽松 schema
 *
 * ⚠️ 绝不能传 wire（2026-11-18 修复 resume 全挂）：
 *   官方同 key 投影是 host-only（wire === undefined）。
 *   共享判定要求 stateVersion 与 wire.summary 都与已注册单元一致：
 *   官方 wire.summary 为 undefined，若本插件传 wire:{summary:false}，
 *   无论谁先注册都会触发「refusing to share」冲突；而本插件先注册时，
 *   存活的 def 会带着 viewSchema === undefined 的 wire——
 *   restore()/viewCell() 无条件执行 def.wire.viewSchema.parse(...)，
 *   抛「Cannot read properties of undefined (reading 'parse')」，
 *   所有会话 resume/历史加载全部失败（gateway/internal）。
 *   只有完全省略 wire 才能与官方单元共享；本插件只读 state，
 *   本来就不需要 client-visible 视图（浏览器读的是
 *   dsh-subagent-route-badge 的独立 key 投影）。
 */
async function registerPolicyProjection(projections) {
  if (projections === undefined || projections === null || typeof projections.register !== 'function') return undefined
  const definition = {
    key: POLICY_KEY,
    stateSchema: policySchema,
    stateVersion: POLICY_STATE_VERSION,
    init: () => null,
    apply: (policy, event) => {
      if (policy !== null || event.type !== 'subagent/model-selection-policy') return policy
      // ── 行为与官方对齐（见 docs/PROJECTIONS.md 第三节）──
      //
      // 官方 subagentModelSelectionProjectionDefinition.apply
      // （dsh-tool-subagent/src/model-selection-state.ts:38-46）：
      //   if (policy !== null || event.type !== '...') return policy
      //   const { allowedModels } = event.data
      //   assertAllowedModelRoutes(allowedModels)
      //   if (allowedModels.length === 0) throw new Error('... requires at least one route')
      //   return allowedModels          ← 原样返回，不剥离字段
      //
      // 本插件早先是「静默返回原状态」。看似更安全，实际更危险：
      // 共享单元只有一个 def，若本插件先注册，官方那层严格校验就被绕过，
      // 畸形数据会流进授权判断。宽松不是宽容，是悄悄改变语义。
      //
      // ⚠️ 返回形状：早期实现是 `allowedModels.map(r => ({provider, model}))`，
      // 会**剥离额外字段**。官方是原样返回。虽然官方 schema 是 `.strict()`、
      // 正常情况下不会有额外字段，但「先注册的是谁」决定下游拿到什么，
      // 所以这里与官方保持一致：原样返回，不做转换。
      const { allowedModels } = event.data ?? {}
      assertAllowedModelRoutes(allowedModels)
      if (allowedModels.length === 0) {
        throw new Error('subagent/model-selection-policy requires at least one route')
      }
      return allowedModels
    },
  }
  // ── 硬性断言：绝不能带 wire ──
  //
  // 2026-11-18 事故：曾在此传 `wire: { summary: false }` 想省掉会话摘要 payload。
  // 投影注册表的 restore 路径写的是
  //   `if (def.wire !== undefined) values[key] = def.wire.viewSchema.parse(...)`
  // —— 只看 wire 是否存在，不检查 viewSchema。
  // 于是 `wire` 为 truthy、`viewSchema` 为 undefined → 抛
  // "Cannot read properties of undefined (reading 'parse')"
  // → **所有会话历史加载失败**（gateway/internal）。
  //
  // 另一条路径同样致命：本插件与官方共享同一 key，官方定义是 host-only
  // （无 wire）。若本插件先注册并带 wire:{summary:false}，
  // 官方随后注册时 `existing.def.wire?.summary !== erased.wire?.summary`
  // 变成 `false !== undefined` → 抛 "refusing to share"。
  //
  // 因此这里用断言把这个错误永久挡住。
  if ('wire' in definition) {
    throw new Error(
      'team-preflight: projection for "' + POLICY_KEY + '" must stay host-only. '
      + 'Passing wire breaks session restore: the registry reads '
      + 'def.wire.viewSchema.parse() whenever wire is defined, and the official '
      + 'definition of this shared key has no wire at all.',
    )
  }
  return projections.register(definition)
}

/**
 * 读取本会话已记录的白名单路由。读不到返回 undefined（降级为「本会话未记录策略」）。
 *
 * **纯读路径（P1-2）**：本函数不注册、不注销任何投影单元。
 * `check_subagent_selection` / `suggest_concurrency` 都声明了
 * `isConcurrencySafe: () => true`，而官方 executionMode 依赖它判定可并发；
 * 若这里在工具执行期 register，就是与声明矛盾的 parent-owned state 变更。
 * 唯一注册点是 `apply()`；这里只等待 apply 已经发起的注册 Promise。
 *
 * 服务晚到（apply 时投影服务未就绪、或注册失败）→ 返回 undefined，
 * 报告显示「(本会话未记录策略)」。这是**诚实降级**：宁可说「不知道」，
 * 也不在工具执行期补注册来伪造状态。
 *
 * @returns {Promise<Array<{provider: string, model: string}>|undefined>}
 */
export async function readAllowedModels(ctx, agent) {
  try {
    if (agent?.session === undefined) return undefined
    let handle = policyHandles.get(ctx)
    if (handle === undefined) {
      // 只等待 apply 已经发起的注册；绝不在此处新建注册单元（P1-2）
      const pending = policyPending.get(ctx)
      if (pending !== undefined) {
        try { await pending } catch {}
        handle = policyHandles.get(ctx)
      }
      if (handle === undefined) return undefined
    }
    const state = handle.stateOf(agent.session)
    if (state === null || state === undefined) return undefined
    return state.map((route) => ({ provider: route.provider, model: route.model }))
  } catch {
    return undefined
  }
}

/**
 * 由「已读到的策略」推导本次允许的路由集合。
 *
 * 语义对齐 dsh-tool-subagent/src/model-selection.ts:141-150 的
 * assertAllowedModelSelection：
 *   - 有记录策略 → 策略里的路由
 *   - 无记录策略 → **只允许父代理当前路由**
 *
 * @param {object} agent
 * @param {Array<{provider: string, model: string}>|undefined} policy
 * @returns {Array<{provider: string, model: string}> | undefined}
 */
export function allowedRoutesFrom(agent, policy) {
  if (policy !== undefined) return policy
  const parent = parentRouteOf(agent)
  if (parent?.provider !== undefined && parent?.model !== undefined) {
    return [{ provider: parent.provider, model: parent.model }]
  }
  return undefined
}

/**
 * 读取本会话当前授权（冻结）的路由列表。
 * @returns {Promise<Array<{provider: string, model: string}> | undefined>}
 */
export async function allowedRoutesOf(ctx, agent) {
  try {
    return allowedRoutesFrom(agent, await readAllowedModels(ctx, agent))
  } catch {
    return undefined
  }
}

/**
 * 安装白名单投影：同步可用与晚到两种时序都必须覆盖。
 *
 * 时序问题（LaneC / 第三轮审计）：早先 apply 只在入口 `ctx.get('sessionProjections')`
 * 读一次；若服务晚于本插件挂载，读路径又受 P1-2 约束不得懒注册 → 白名单**永久**
 * 降级为「本会话未记录策略」，只能重启。
 *
 * 现在两条路径：
 *   1. 同步兜底：apply 时服务已经就绪 → 立即注册（老宿主 / 测试替身没有
 *      `ctx.inject` 时也走这里，行为与旧实现一致）。
 *   2. 晚到注入：`ctx.inject(['sessionProjections'], ...)` 由 Cordis 在服务
 *      **可用时回调**，服务什么时候来都能补注册；服务永远不来也不会阻塞插件。
 *      两条路径共用同一个 registration 入口，重复回调幂等。
 *
 * 不变量：
 *   - 读路径绝不注册（P1-2）；本函数是 apply 期唯一注册入口。
 *   - 读路径等待 `policyPending`，避免把「马上就有」误判成「未记录策略」。
 *   - dispose 时（`ctx.effect` cleanup 或 inject 回调的返回 disposer）回收
 *     projection handle，不留注册泄漏。
 */
export function installPolicyProjection(ctx) {
  // ── 0. 注册共享投影单元（一次），随插件生命周期 dispose ──
  //
  // 三条泄漏路径都已处理：
  //   1. 每次读取都 register/dispose → 改为 apply 注册一次（唯一注册点）
  //   2. 读路径撞上「注册进行中」→ policyPending 缓存 apply 的注册 Promise，读取等待它
  //   3. await 期间被卸载 → 用 policyDisposed 标志，已卸载立刻回收
  policyDisposed.delete(ctx)

  /**
   * 唯一注册入口：同步路径与晚到路径共用。
   *
   * @param {object} serviceCtx 能解析 `sessionProjections` 的 context。
   *   同步路径传插件 ctx；晚到路径传 `ctx.inject` 回调给的 scope。
   * @param {boolean} ownEffect
   *   true（同步路径）→ 在插件 fiber 上登记 ctx.effect 负责 dispose；
   *   false（晚到路径）→ 由 inject 回调返回的 disposer 负责，避免服务重载时
   *   反复累积永不释放的 effect 记录。
   * @returns {Promise<object|undefined>|undefined} 已在注册中/已注册时返回既有
   *   Promise 或 undefined（调用方据此判断本次 activation 是否拥有 handle）。
   */
  const beginRegistration = (serviceCtx, ownEffect = true, service = undefined) => {
    if (policyHandles.get(ctx) !== undefined) return undefined
    const inflight = policyPending.get(ctx)
    if (inflight !== undefined) return inflight
    // W4-02：注册目标由调用方显式给出（同步路径 = ctx.get 的实例；晚到路径 = scope 的实例），
    // 缺省回落到 serviceCtx 上的 sessionProjections。
    const target = service !== undefined
      ? service
      : (serviceCtx?.get?.('sessionProjections') ?? serviceCtx?.sessionProjections)
    const pending = registerPolicyProjection(target).then((handle) => {
      if (handle === undefined) {
        return undefined
      }
      // 卸载竞态：注册完成时插件可能已经卸载
      if (policyDisposed.has(ctx)) {
        try { void handle.dispose?.() } catch {}
        return undefined
      }
      // 幂等：晚到 / 重复回调与同步路径可能并发，只保留第一个句柄。
      const current = policyHandles.get(ctx)
      if (current !== undefined) {
        try { void handle.dispose?.() } catch {}
        return current
      }
      policyHandles.set(ctx, handle)
      policyServiceByCtx.set(ctx, target)
      if (!ownEffect) return handle
      try {
        ctx.effect(() => () => {
          policyDisposed.add(ctx)
          try { void handle.dispose?.() } catch {}
          if (policyHandles.get(ctx) === handle) { policyHandles.delete(ctx); policyServiceByCtx.delete(ctx) }
        }, 'team-preflight: session policy projection')
      } catch (error) {
        // ctx.effect 抛错（例如已 INACTIVE）→ 立刻回收，不泄漏
        try { void handle.dispose?.() } catch {}
        if (policyHandles.get(ctx) === handle) { policyHandles.delete(ctx); policyServiceByCtx.delete(ctx) }
        try {
          ctx.logger?.warn?.('team-preflight: projection effect failed:', error?.message ?? error)
        } catch {}
      }
      return handle
    }).catch((error) => {
      try {
        ctx.logger?.warn?.('team-preflight: policy projection failed:', error?.message ?? error)
      } catch {}
    })
    policyPending.set(ctx, pending)
    void pending.finally(() => {
      if (policyPending.get(ctx) === pending) policyPending.delete(ctx)
    })
    return pending
  }

  // ── 1. 同步兜底：apply 时服务已就绪（旧宿主 / 测试替身没有 ctx.inject）──
  try {
    // P2/v11：读取走共享缓存（installProgressProjections 复用同一次探测，
    // 保持 [27]「apply 只读 1 次投影服务」计数契约）。
    const syncService = resolveProjectionService(ctx)
    if (syncService !== undefined) {
      void beginRegistration(ctx, true, syncService)
    }
  } catch (error) {
    try {
      ctx.logger?.warn?.('team-preflight: policy projection setup failed:', error?.message ?? error)
    } catch {}
  }

  // ── 2. 晚到路径：ctx.inject 在服务可用时回调，晚到也能补注册 ──
  //
  // 服务永远不来 → 回调永不执行，插件照常工作（读路径诚实降级为「未记录策略」）。
  // 老宿主没有 ctx.inject → 保留 warnOnce，明确这是**无法恢复**的降级。
  if (typeof ctx.inject === 'function') {
    try {
      ctx.inject(['sessionProjections'], (scope) => {
        const service = scope?.get?.('sessionProjections') ?? scope?.sessionProjections
        // 同步路径已经注册/正在注册 → 幂等跳过（不重复 register、不重复持句柄）。
        const existing = policyHandles.get(ctx)
        if (existing !== undefined) {
          if (policyServiceByCtx.get(ctx) === service) {
            try {
              ctx.logger?.debug?.('team-preflight: sessionProjections ready (already registered by sync path)')
            } catch {}
            return undefined
          }
          // W4-02：服务实例变了（provider 替换 / 热更新）→ 旧 handle 在旧实例上已失效。
          // 先释放旧的，再走下面的完整注册；否则「已注册」幂等早退会让白名单读永久降级。
          try { void existing.dispose?.() } catch {}
          if (policyHandles.get(ctx) === existing) policyHandles.delete(ctx)
          policyServiceByCtx.delete(ctx)
        }
        if (policyPending.get(ctx) !== undefined) {
          try {
            ctx.logger?.debug?.('team-preflight: sessionProjections ready (already registered by sync path)')
          } catch {}
          return undefined
        }

        let disposed = false
        let owned
        const pending = beginRegistration(scope ?? ctx, false, service)
        if (pending !== undefined) {
          void pending.then((handle) => {
            if (handle === undefined) return
            if (disposed) {
              // 等待注册期间 activation 已卸载（服务又消失 / 插件卸载）→ 回收
              try { void handle.dispose?.() } catch {}
              if (policyHandles.get(ctx) === handle) policyHandles.delete(ctx)
              return
            }
            owned = handle
          })
        }
        try {
          // 晚到不再是「降级警告」，而是「已就绪」信息（debug 级，避免启动噪音）。
          ctx.logger?.debug?.('team-preflight: sessionProjections service ready; whitelist projection active')
        } catch {}
        return () => {
          disposed = true
          if (owned === undefined) return
          const handle = owned
          owned = undefined
          try { void handle.dispose?.() } catch {}
          if (policyHandles.get(ctx) === handle) { policyHandles.delete(ctx); policyServiceByCtx.delete(ctx) }
        }
      })
    } catch (error) {
      try {
        ctx.logger?.warn?.('team-preflight: session projections inject registration failed:', error?.message ?? error)
      } catch {}
    }
  } else if (policyHandles.get(ctx) === undefined && policyPending.get(ctx) === undefined) {
    // 诚实降级（P1-2）：老宿主没有 ctx.inject，读路径不再懒注册，投影服务晚到
    // 就永远读不到白名单。不能静默 —— 否则用户只看到「本会话未记录策略」，
    // 无从判断是没策略还是服务缺失。
    warnOnce(ctx, 'projections-service-missing',
      'team-preflight: sessionProjections service unavailable and ctx.inject is not supported; whitelist reads will degrade to "未记录策略"')
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// M11（用户设计转向 2026-11-25 09:40）：轮次边界 = 用户并发确认纪元
// ═══════════════════════════════════════════════════════════════════════════
//
// 背景：面板轮次重建过去用 subagentTiming.settledMs 时间链（M7–M10 四轮修补），
// 但 settledMs 每次宿主重启都重置为「距重启」，任何 now-settledMs 都在重启后失真。
// 用户给出的更优设计：轮次边界就是「用户确认并发的那一刻」——这是历史事实，
// 不依赖任何时间猜测。markConcurrencyConfirmed（gate.mjs）就是这个确定性信号。
//
// 数据通路：
//   1. gate.mjs 模块级 confirmationEpochs 记录 {epochTime, seq}（确认时写入）；
//   2. 本文件注册两个**自定义、独立 key**的只读投影，把事实送到浏览器：
//        · subagentRoundEpoch  —— 每个会话一条，值是「该会话的确认纪元快照」；
//        · subagentLastEvent   —— 每个会话一条，值是「该会话最后一条事件时刻（ms）」。
//   3. client.js 读投影（useProjection / summaries），据此切轮 / 兜底。
//
// ── 为什么这里可以带 wire（与 policy 投影的零 wire 硬断言不冲突）──
// 那条 if ("wire" in definition) throw 断言**只**保护共享官方 key
// subagentModelSelectionPolicy（host-only，带 wire 会破坏所有会话 resume）。
// 本节最初的两个投影（roundEpoch / lastEvent；M11 后追加 ledgerSnapshot / settleFacts，
// 合计四个）是**本插件自有的独立 key**，不与任何官方单元共享，因此可以、
// 也必须带 wire（浏览器只看得到带 wire 的投影）——与 01-route-badge 的
// subagentRouteBadgePolicy 完全同款。policy 投影函数与其 wire 硬断言一字不动。
//
// ── subagentRoundEpoch 的 view 为什么读模块表（不纯，但安全）──
// 投影的 apply 只收到 (state, event)，拿不到 session id，也无法折叠「发生在工具
// 调用里、不在事件日志里」的确认动作。故把 sessionId 通过 init(header) 存进
// state，view 时用 state.sessionId 去 gate 的模块表取当前纪元。这是**本插件
// 自己的独立单元**，读自己的模块状态不会污染任何官方语义；唯一代价是 view 不纯
// （但 view 的结果与 state 无关，仅用于携带一个带外的宿主事实）。
// 反应性：apply 每事件把 tick+1（state 引用必变）→ drive 重算 view；纪元未变时
// view 返回**同一个 map 内对象引用** → Object.is 抑制发布；纪元变化时换成新对象
// → 发布。快照读（snapshot/viewCell）同样每次调用返回值引用的稳定对象，
// 不会触发 useSyncExternalStore 的 getSnapshot 死循环。
//
// 容量/清理：模块表由 gate.mjs 的 MAX_CONFIRMATION_EPOCHS(512) FIFO 兜底；
// 本投影随 sessionProjections 生命周期 dispose（inject 回调返回 disposer）。

/** 确认纪元投影 key（客户端 useProjection 用同一字符串）。 */
const ROUND_EPOCH_KEY = 'subagentRoundEpoch'
/** 最后事件时刻投影 key（客户端从 SessionSummary.projectionValues 读同一字符串）。 */
const LAST_EVENT_KEY = 'subagentLastEvent'
/** 磁盘台账快照投影 key（P2/v11；客户端 useProjection 用同一字符串）。 */
const LEDGER_SNAPSHOT_KEY = 'subagentLedgerSnapshot'

/**
 * 断言 wire 三字段齐备（viewSchema.parse / view / 显式 summary）。
 *
 * 2026-11-18 事故复盘：投影注册表在 restore/checkpoint 里写的是
 *   if (def.wire !== undefined) values[key] = def.wire.viewSchema.parse(...)
 * —— 只看 wire 是否存在，不检查 viewSchema 是否存在。故 wire 要么整体省略、
 * 要么三字段齐备。本文件的投影一律带完整 wire。
 * @param {object|undefined} wire
 * @returns {object|undefined}
 */
function assertProgressWireShape(wire) {
  if (wire === undefined) return undefined
  if (typeof wire.viewSchema?.parse !== 'function') {
    throw new TypeError('team-preflight: progress projection wire requires viewSchema.parse()')
  }
  if (typeof wire.view !== 'function') {
    throw new TypeError('team-preflight: progress projection wire requires view()')
  }
  if (!('summary' in wire)) {
    throw new TypeError('team-preflight: progress projection wire requires an explicit summary field')
  }
  return wire
}

/** subagentRoundEpoch 的持久 state：{ sessionId, tick }（tick 仅用于驱动重算）。 */
const roundEpochStateSchema = {
  parse(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new TypeError('subagentRoundEpoch state must be an object')
    }
    if (typeof value.sessionId !== 'string') {
      throw new TypeError('subagentRoundEpoch state.sessionId must be a string')
    }
    if (typeof value.tick !== 'number' || !Number.isFinite(value.tick)) {
      throw new TypeError('subagentRoundEpoch state.tick must be a finite number')
    }
    return { sessionId: value.sessionId, tick: value.tick }
  },
}

/** subagentRoundEpoch 的 wire 值：null 或 { epochTime, seq }。保持引用稳定。 */
const roundEpochViewSchema = {
  parse(value) {
    if (value === null) return null
    if (typeof value !== 'object' || Array.isArray(value)) {
      throw new TypeError('subagentRoundEpoch view must be null or an object')
    }
    if (typeof value.epochTime !== 'number' || !Number.isFinite(value.epochTime)) {
      throw new TypeError('subagentRoundEpoch view.epochTime must be a finite number')
    }
    if (typeof value.seq !== 'number' || !Number.isFinite(value.seq)) {
      throw new TypeError('subagentRoundEpoch view.seq must be a finite number')
    }
    // 原样返回：view 返回的是模块表里的对象引用，稳定引用是抑制重复发布的关键。
    return value
  },
}

/** subagentLastEvent 的 state/view 共用 schema：null 或有限数字（event.time, ms）。 */
const lastEventValueSchema = {
  parse(value) {
    if (value === null) return null
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new TypeError('subagentLastEvent value must be null or a finite number')
    }
    return value
  },
}

/**
 * subagentLedgerSnapshot 的持久 state：{ sessionId, tick }（与 roundEpoch 同形状；
 * tick 每事件 +1 以驱动 view 重算——台账有新事实时 gate 侧缓存失效、引用更新）。
 */
const ledgerSnapshotStateSchema = roundEpochStateSchema

/** subagentLedgerSnapshot 的 wire 值 schema：null 或 { epoch, agents }。 */
const ledgerSnapshotViewSchema = {
  parse(value) {
    if (value === null) return null
    if (typeof value !== 'object' || Array.isArray(value)) {
      throw new TypeError('subagentLedgerSnapshot view must be null or an object')
    }
    const epoch = value.epoch
    if (epoch !== null && (typeof epoch !== 'object' || Array.isArray(epoch)
      || typeof epoch.epochTime !== 'number' || !Number.isFinite(epoch.epochTime)
      || typeof epoch.seq !== 'number' || !Number.isFinite(epoch.seq))) {
      throw new TypeError('subagentLedgerSnapshot view.epoch must be null or {epochTime, seq}')
    }
    if (value.agents !== null && !Array.isArray(value.agents)) {
      throw new TypeError('subagentLedgerSnapshot view.agents must be null or an array')
    }
    // 原样返回：view 返回的是 gate 缓存里的冻结快照，稳定引用是抑制重复发布的关键。
    return value
  },
}

/**
 * 构建 subagentRoundEpoch 的 ProjectionDefinition。
 *
 * state 是 { sessionId, tick }：sessionId 由 init(header) 固定（投影折叠器唯一
 * 能拿到 session 标识的时机）；tick 每事件 +1 以强制 drive 重算 view。
 * @returns {object}
 */
function roundEpochDefinition() {
  return {
    key: ROUND_EPOCH_KEY,
    stateVersion: 1,
    stateSchema: roundEpochStateSchema,
    init: (header) => ({ sessionId: typeof header?.id === 'string' ? header.id : '', tick: 0 }),
    apply: (state) => ({ sessionId: state.sessionId, tick: state.tick + 1 }),
    wire: assertProgressWireShape({
      viewSchema: roundEpochViewSchema,
      // P2（v11 磁盘事实源）：内存命中优先（V11 R1 稳定引用）；内存 miss（宿主重启 /
      // 投影晚于首次读取）时读磁盘 epochs.jsonl 兜底——「投影 > 磁盘」两层在宿主侧
      // 合流，浏览器拿到的投影值已内嵌磁盘兜底，localStorage 仍为最后防线（client 侧）。
      view: (state) => readConfirmationEpochFromDisk(state.sessionId) ?? null,
      // 不进会话列表摘要：只有当前会话的面板需要它，避免每行都带一份。
      summary: false,
    }),
  }
}

/**
 * 构建 subagentLastEvent 的 ProjectionDefinition（纯折叠）。
 *
 * 每个会话折叠其**自身事件日志**得到最后一条事件的 time —— 这是 JSONL 里
 * 的历史事实，宿主重启后重新折叠结果不变（与 settledMs 被重置不同）。
 * 因为 summary=true，它会进入该会话的 SessionSummary.projectionValues，
 * 面板用 summaries[childId].projectionValues.subagentLastEvent 读到每个子代理
 * 的真实最后事件时刻，作为「无确认纪元」会话的时间链兜底。
 * @returns {object}
 */
function lastEventDefinition() {
  return {
    key: LAST_EVENT_KEY,
    stateVersion: 1,
    stateSchema: lastEventValueSchema,
    init: () => null,
    apply: (state, event) => {
      const time = event?.time
      if (typeof time === 'number' && Number.isFinite(time) && time !== state) return time
      return state
    },
    wire: assertProgressWireShape({
      viewSchema: lastEventValueSchema,
      view: (state) => state,
      // 进会话摘要：面板按子代理 id 从 summaries 读各自最后事件时刻。
      summary: true,
    }),
  }
}


/**
 * 构建 subagentLedgerSnapshot 的 ProjectionDefinition（P2 磁盘台账，任务-52）。
 *
 * 浏览器沙箱无法直读宿主磁盘；「磁盘层」经本投影送达：view 在宿主进程内读
 * gate.readLedgerSnapshotByKey（epochs.jsonl + ledger.jsonl 重建，脏行防御在 gate 侧），
 * 快照值 { epoch, agents }：
 *   - epoch：该会话的磁盘/内存纪元（displayBatchesOf 轮次边界的磁盘层）；
 *   - agents：台账重建行，与 catalog 行同构（{ id, name, mode, createdAt, endedAt, status }），
 *     client 在 catalog 投影断链/为空时用它重建派遣行（数据源双轨），不新增 UI 元素。
 * 引用稳定：快照由 gate 缓存（V11 R1 契约同款），无新事实时同一冻结引用。
 */
function ledgerSnapshotDefinition() {
  return {
    key: LEDGER_SNAPSHOT_KEY,
    stateVersion: 1,
    stateSchema: ledgerSnapshotStateSchema,
    init: (header) => ({ sessionId: typeof header?.id === 'string' ? header.id : '', tick: 0 }),
    apply: (state) => ({ sessionId: state.sessionId, tick: state.tick + 1 }),
    wire: assertProgressWireShape({
      viewSchema: ledgerSnapshotViewSchema,
      view: (state) => readLedgerSnapshotByKey(state.sessionId) ?? null,
      // 不进会话列表摘要：只有当前会话的面板需要它（与 roundEpoch 同款）。
      summary: false,
    }),
  }
}

/**
 * 批空闲 settle 事实的**摘要投影**（BIP3，2026-11-26 用户复验仍 9 个 → 形态/通道修复）。
 *
 * 为什么必须另加一条（而不是继续用 ledgerSnapshot 投影）：
 *   · ledgerSnapshot 是 **summary:false** 的「当前会话专用」投影 —— 它只经
 *     session 控制帧 / 历史首帧投递（客户端 useProjection 通道）；
 *   · 用户复验（宿主 20:42 启动晚于部署、磁盘台账充足）显示面板仍走纪元起点：
 *     客户端侧那一通道**没有**该值（或还没送达），批空闲判据拿到 0 条事实 → 不切轮。
 *   · 而 `subagentLastEvent`（summary: true）已被实证送达客户端
 *     （summaries[childId].projectionValues.subagentLastEvent 就是面板一直在用的），
 *     所以**摘要通道是已验证可用的通道**。本投影把「每个子代理的收工事实」做成紧凑
 *     摘要值，随会话列表/摘要一起下发（父会话自己的摘要一定在，不依赖子会话摘要加载）。
 *
 * 值形状（紧凑、引用稳定；v2 起带 run 创建时刻）：
 *   `{ v: 2, runs: [[agentId, createdAt, endedAt|null], ...] }` —— null = 该 run 未收工
 *   无任何台账事实 → null。
 * 为什么必须带 createdAt（BIP5，2026-11-26 实时实测仍不切轮）：一行一个 run，同一
 * agent 可能多行。客户端只有**最新一次 run** 才能代表它现在的状态；旧实现在此之前
 * 只有 [id, endedAt]，只能「任一行未收工 → 在跑」，于是**收养孤儿 open run**
 * （宿主重启丢了 end 的旧 run）会把前缀永久阻断 → 切点卡死在那个 agent，新批再也
 * 切不出来（实测：trunc-cure 17:10 的孤儿 run 把面板卡在 trunc-cure，22:24 新 agent
 * 也堆进来）。带 createdAt 后客户端按「最新 run」判态：最新 run 已收工 = 已收工。
 * 客户端（client.js `settleFactsOf`）同时接受本紧凑形状与 ledgerSnapshot 的
 * `{epoch, agents:[{id, endedAt}]}` 形状（形态契约见 test-client [BIP3]）。
 */
const SETTLE_FACTS_KEY = 'subagentSettleFacts'
/**
 * 简短摘要值 schema：null 或 { v: 2, runs: [[agentId, createdAt, endedAt|null], ...] }。
 * v2 三元组（BIP5 起带 run 创建时刻）；v1 的二元组 [id, endedAt] 已废弃。
 */
const settleFactsViewSchema = {
  parse(value) {
    if (value === null) return null
    if (typeof value !== 'object' || Array.isArray(value)) {
      throw new TypeError('subagentSettleFacts view must be null or an object')
    }
    if (value.v !== 2 || !Array.isArray(value.runs)) {
      throw new TypeError('subagentSettleFacts view must be { v: 2, runs: [...] }')
    }
    // W4-06：runs 元素形状也要校验（v2 三元组）。旧实现只看 v/Array.isArray ——
    // 畸形三元组（长度 2 / 非字符串 id / 非数字时刻）会被原样放行到客户端，
    // 客户端 settleFactsOf 解析时再静默丢弃，表现为「事实消失」而无任何报错。
    for (const run of value.runs) {
      if (!Array.isArray(run) || run.length !== 3) {
        throw new TypeError('subagentSettleFacts runs entries must be [agentId, createdAt, endedAt]')
      }
      if (typeof run[0] !== 'string' || run[0] === '') {
        throw new TypeError('subagentSettleFacts runs[0] must be a non-empty agentId string')
      }
      for (const index of [1, 2]) {
        const moment = run[index]
        if (moment !== null && !(typeof moment === 'number' && Number.isFinite(moment))) {
          throw new TypeError('subagentSettleFacts runs[' + index + '] must be a finite number or null')
        }
      }
    }
    // 原样返回：视图是 gate 快照的 memo 结果，稳定引用是抑制重复发布的关键。
    return value
  },
}

/** settle 事实视图的引用缓存（同一台账快照 → 同一视图对象，Object.is 抑制重复发布）。 */
const settleFactsViewCache = new WeakMap()
/** 台账快照为 null 时的哨兵（WeakMap 不能以 null 为键）。 */
let settleFactsViewForNull = null

/**
 * 台账快照 → 紧凑 settle 事实视图（纯函数，宿主侧）。
 * @param {object|null} snapshot - gate.readLedgerSnapshotByKey 的返回值
 * @returns {{v: 2, runs: Array<[string, number|null, number|null]>}|null}
 *   三元组 = [agentId, createdAt, endedAt|null]（v2；v1 二元组已废弃）
 */
export function settleFactsOfSnapshot(snapshot) {
  if (snapshot === null || typeof snapshot !== 'object' || !Array.isArray(snapshot.agents)) {
    return settleFactsViewForNull
  }
  const cached = settleFactsViewCache.get(snapshot)
  if (cached !== undefined) return cached
  const runs = []
  for (const row of snapshot.agents) {
    if (row === null || typeof row !== 'object' || Array.isArray(row)) continue
    if (typeof row.id !== 'string' || row.id === '') continue
    const createdAt = typeof row.createdAt === 'number' && Number.isFinite(row.createdAt) ? row.createdAt : null
    const endedAt = typeof row.endedAt === 'number' && Number.isFinite(row.endedAt) && row.endedAt > 0
      ? row.endedAt
      : null
    runs.push(Object.freeze([row.id, createdAt, endedAt]))
  }
  const view = Object.freeze({ v: 2, runs: Object.freeze(runs) })
  settleFactsViewCache.set(snapshot, view)
  return view
}

/**
 * 批空闲 settle 事实投影定义（summary: true → 进会话摘要，客户端 summaries 可见）。
 * @returns {object}
 */
function settleFactsDefinition() {
  return {
    key: SETTLE_FACTS_KEY,
    stateVersion: 1,
    stateSchema: roundEpochStateSchema,
    init: (header) => ({ sessionId: typeof header?.id === 'string' ? header.id : '', tick: 0 }),
    apply: (state) => ({ sessionId: state.sessionId, tick: state.tick + 1 }),
    wire: assertProgressWireShape({
      viewSchema: settleFactsViewSchema,
      view: (state) => settleFactsOfSnapshot(readLedgerSnapshotByKey(state.sessionId) ?? null),
      // 进会话摘要：客户端从 summaries[sessionId].projectionValues.subagentSettleFacts
      // 读（与 subagentLastEvent 同一通道，实证可用）。
      summary: true,
    }),
  }
}

/**
 * 安装四个只读进度投影（M11 + P2 + BIP3）：roundEpoch / lastEvent / ledgerSnapshot / settleFacts。
 *
 * P2（v11）注册双路径——根治「ctx.inject 晚绑定在真实宿主未生效」的单点断链：
 *   1. 同步路径：apply 时 `ctx.sessionProjections` 属性已可用 → 立即注册
 *      （读法与 01-route-badge 一致、真实宿主已验证；不经 ctx.get——保持 [27]
 *      投影服务读取计数契约不变）；handle 由 ctx.effect 持有（卸载纪律）。
 *   2. 晚到路径：ctx.inject（既有行为不变）；同步路径已注册则幂等跳过。
 * 两条路共用同一个 registerAll / handles / disposed 状态，重复回调幂等。
 *
 * 静默降级纪律不变：缺服务 / 缺 inject → debug 日志，不抛错；**注册异常 warn 一次**
 * （见 registerAll 的 catch —— 异常要可诊断，不能静默）。磁盘事实源 + localStorage /
 * settledMs 链兜底照常工作。
 * @param {object} ctx
 */
export function installProgressProjections(ctx) {
  /** 本批已提交的 handle（唯一 owner：releaseRegistered / disposeAll）。 */
  const handles = []
  /** 插件已卸载（**永久**）：置位后永不注册、永不复活。 */
  let disposed = false
  /** 四个投影在当前服务实例上全部注册成功。 */
  let registered = false
  /** 注册进行中（防重入：同步路径与晚到路径可能同一 tick 并发进入）。 */
  let registering = false
  /** 在途注册 Promise（重试只由「服务再次就绪」的 inject 回调触发，这里不链式重试）。 */
  let inflight = null
  /** 已提交批次所属的 activation token 与服务实例（W4-01：区分插件卸载与服务替换）。 */
  let committedToken = null
  let committedService = null
  /** 释放一组 handle（同步 dispose；返回 Promise 的挂个空 catch 防 unhandled rejection）。 */
  const disposeHandles = (list) => {
    for (const handle of list.splice(0)) {
      try {
        const result = handle?.dispose?.()
        if (result !== null && typeof result?.then === 'function') result.then(undefined, () => {})
      } catch { /* 已释放 / 服务已销毁：忽略 */ }
    }
  }
  /**
   * 释放当前批次并复位「已注册」状态 —— **只清投影句柄，不设置永久 disposed**。
   *
   * W4-01（P1）的关键区分：
   *   · 插件卸载（disposeAll）→ disposed = true，之后永不注册；
   *   · 服务 provider 替换 / 服务暂时消失（activation 的 disposer）→ 只复位本批次；
   *     下一个 activation 到来时必须能**重新注册**。旧实现把 activation 的 disposer
   *     接到 disposeAll 上（置 disposed = true），一次服务热替换就让 roundEpoch /
   *     lastEvent / ledgerSnapshot / settleFacts 四个进度投影永久消失，面板退回
   *     磁盘/localStorage，直到插件重载（W4-01 探针：替换后 registerCount 仍 4）。
   */
  const releaseRegistered = () => {
    disposeHandles(handles)
    registered = false
    committedToken = null
    committedService = null
  }
  const disposeAll = () => {
    disposed = true
    releaseRegistered()
  }
  /**
   * 注册四个只读进度投影；任一失败 / 中途失效 → 把本轮已注册的 handle 全部回滚。
   *
   * @param {object} service sessionProjections 服务实例（必须有 register）。
   * @param {{active: boolean}} token 本次 activation 的存活标记；服务被替换 / 卸载后
   *   置 active=false，在途注册检测到即回滚（不把旧实例的句柄提交到新实例名下）。
   * @returns {Promise<void>}
   */
  const registerAll = (service, token) => {
    if (disposed || token === null || token.active !== true || registered) return Promise.resolve()
    // 注册在途：本次幂等跳过（真实宿主会在服务再次就绪时重新回调 → 再走本函数）。
    if (inflight !== null) return inflight
    if (service === undefined || service === null || typeof service.register !== 'function') {
      try {
        ctx.logger?.debug?.('team-preflight: sessionProjections unavailable; progress projections skipped')
      } catch {}
      return Promise.resolve()
    }
    const run = (async () => {
      registering = true
      const staged = []
      try {
        for (const definition of [roundEpochDefinition(), lastEventDefinition(), ledgerSnapshotDefinition(), settleFactsDefinition()]) {
          staged.push(await service.register(definition))
          if (disposed || token.active !== true) { disposeHandles(staged); return }
        }
        // 全部成功才「提交」：先入 handles（disposeAll 的唯一 owner），再置位。
        // 两者之间没有 await，卸载竞态不可能插进来。staged 交空避免 catch 重复 dispose。
        handles.push(...staged.splice(0))
        registered = true
        committedToken = token
        committedService = service
      } catch (error) {
        disposeHandles(staged)
        try {
          ctx.logger?.warn?.('team-preflight: progress projections registration failed:', error?.message ?? error)
        } catch {}
      } finally {
        registering = false
      }
    })()
    inflight = run
    const settle = () => { if (inflight === run) inflight = null }
    void run.then(settle, settle)
    return run
  }

  // ── 同步路径（P2 根治投影单点断链）────────────────────────────
  // 服务探测走共享缓存（installPolicyProjection 的同一次 ctx.get，[27] 计数契约不变）。
  // 以 ctx.inject 能力存在为门：本路径的目标宿主是真实 Cordis（inject 恒存在）——
  // 真实宿主上 ctx.inject 晚绑定未生效时由这里补注册；而测试替身普遍没有 inject，
  // 门关着即保持旧行为，[44] effect 计数 / [27] registerCount 契约全部不变。
  const syncService = resolveProjectionService(ctx)
  if (typeof ctx.inject === 'function'
    && syncService !== undefined && syncService !== null && typeof syncService.register === 'function') {
    const syncToken = { active: true, sync: true }
    void registerAll(syncService, syncToken)
    // 同步注册的 handle 由插件级 effect 持有（与 installPolicyProjection 同款卸载纪律）。
    // 只在同步路径真正命中时登记——不影响「服务缺失」宿主的 effect 计数。
    if (typeof ctx.effect === 'function') {
      try {
        ctx.effect(() => () => { syncToken.active = false; disposeAll() }, 'team-preflight: progress projections')
      } catch { /* effect 不可用 → 句柄随服务生命周期（尽力而为） */ }
    }
  }

  // ── 晚到 / 服务替换路径：ctx.inject；同一服务实例已注册则幂等跳过 ──
  if (typeof ctx.inject === 'function') {
    try {
      ctx.inject(['sessionProjections'], (scope) => {
        const service = scope?.get?.('sessionProjections') ?? scope?.sessionProjections
        const token = { active: true, sync: false }
        if (registered) {
          if (committedService === service) {
            try {
              ctx.logger?.debug?.('team-preflight: sessionProjections ready (already registered by sync path)')
            } catch {}
          } else {
            // W4-01：服务实例换了（provider 替换 / 热更新）→ 旧批次在旧实例上，
            // 必须先释放并复位 registered，否则新实例上「已注册」永远为真、永不重注册。
            releaseRegistered()
          }
        }
        if (!registered) void registerAll(service, token)
        return () => {
          token.active = false
          // 只释放「本 activation 所看服务实例」上的批次：旧实例迟到的 disposer
          // 不得误伤新实例刚注册成功的 handle（W4-01 验收第 2 条）。
          if (registered && (committedService === service || committedToken === token)) releaseRegistered()
        }
      })
    } catch (error) {
      try {
        ctx.logger?.debug?.('team-preflight: installProgressProjections inject failed: ' + (error?.message ?? error))
      } catch {}
    }
  } else if (syncService === undefined) {
    try {
      ctx.logger?.debug?.('team-preflight: ctx.inject unavailable; progress projections skipped '
        + '(panel falls back to disk facts / localStorage / settledMs chain)')
    } catch {}
  }
}