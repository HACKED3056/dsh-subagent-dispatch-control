/**
 * dsh-subagent-route-badge — Host 半边
 *
 * 两个职责：
 *
 * 1. settings namespace（`subagent-route-badge`）
 *    让浏览器端把「界面上选中的子代理路由」同步到 Host，供
 *    dsh-team-preflight 的 check_subagent_selection 与自动注入读取。
 *
 *    X13（会话化）：value 有两类键——
 *      - `sessions`（主通道）：string，存 JSON 会话表
 *        `{ [sessionId]: { provider, model, effort } }`，每会话一条，
 *        上限 64 条（超出删最旧）。effort 空串 = 模型默认（同旧语义）。
 *      - `provider`/`model`/`effort`（旧三键，过渡兼容）：现在只承载
 *        「空串哨兵」（= 继承父代理）。保留声明是为了：
 *        a) 未升级的旧 preflight 仍按三键读到「继承」而不是残留旧路由；
 *        b) 旧 badge 写出的真实三键仍能被新 preflight 的回退路径读到。
 *
 * 2. 会话授权投影（`subagentRouteBadgePolicy`）
 *    把本会话**真正允许**的子代理路由以 client-visible 的形式暴露给浏览器。
 *
 * ── 为什么需要第 2 项 ────────────────────────────────
 * DSH 的授权有两份，内容可能不同：
 *   - 当前设置（profile 文档）：对**新会话**生效
 *   - 会话冻结策略（`subagent/model-selection-policy` 事件）：**本会话**实际校验用
 *
 * 官方的 `subagentModelSelectionPolicy` 投影是 host-only（没有 wire 字段），
 * 浏览器读不到。若徽标菜单只读当前设置，就会出现「菜单里有的路由、委派时被拒」。
 * 因此这里注册一个**同名事件、独立 key、带 wire** 的投影，把会话冻结策略
 * 暴露给浏览器，让菜单与实际授权始终一致。
 *
 * ── 关于 schemastery ────────────────────────────────
 * Config 必须用与 DSH 同版本的 @deepseek-ai/schemastery（asar 内 3.19.0）。
 * 3.19 的 toJSON() 依赖 globalThis.__schemastery_refs__ 生成 {uid, refs}，
 * 用 profile 的 3.18.4 会产出普通 JSON，DSH 解析时访问 refs[uid] 为 undefined，
 * 报 "Cannot read properties of undefined (reading 'validate')"。
 * Node 无法 import asar 内文件，故把 3.19.0 复制到 vendor/ 下使用。
 */

// 静态 import（DSC-10 禁模块级 await import；见 checkVendorVersion 的说明）。
import { readFile } from 'node:fs/promises'
// 静态 import 必须在宿主加载期就抛出（不能静默降级成 fallback schema）。
import zImport from '../vendor/node_modules/@deepseek-ai/schemastery/lib/index.mjs'

/**
 * 合并说明（63-合并 M1，2026-11-29）：
 * 本模块是 01-route-badge/index.js（Host 半边）整体迁入的产物，仅供
 * dsh-subagent-dispatch-control 包内部使用。迁移纪律：
 *   - 常量 / 投影 key / vendor 版本号 / 日志与报错文案逐字保留；
 *   - `name` 导出不迁移（合并包插件 name 由 lib/index.js 统一为 team-preflight）；
 *   - `inject = []` 保留为文档性声明（badge 侧无硬依赖；合并包入口的硬依赖
 *     仍由 lib/index.js 的 `inject = ['tools']` 单独声明，不 re-export 本常量）；
 *   - 唯一路径调整：vendor 相对路径从包根 `./vendor/...` 改为 `../vendor/...`
 *     （本文件位于 lib/ 子目录）。
 */

/**
 * 硬依赖：无。
 *
 * 为什么不用 `inject = ['sessionProjections']`：
 * 声明成硬依赖会让**整个 Host 半边**在该服务缺失时不激活 ——
 * 连带 `Config` 不注册、settings namespace 不存在，客户端每次 mutate 都失败。
 * 而 `registerPolicyProjection` 本身已有 try/catch 降级，
 * 说明投影本就可选：投影缺席时徽标仍能工作，只是读不到会话冻结策略。
 *
 * 因此改用 `ctx.inject(['sessionProjections'], ...)` 可选注入（见 apply）。
 */
export const inject = []

/** 会话授权投影的 key（客户端 useProjection 用同一个字符串）。 */
const POLICY_PROJECTION_KEY = 'subagentRouteBadgePolicy'

/** vendor package.json 的路径。 */
const VENDOR_PKG_URL = new URL(
  '../vendor/node_modules/@deepseek-ai/schemastery/package.json',
  import.meta.url,
)

/**
 * 已知的 DSH 内嵌 schemastery 版本。
 *
 * 为什么需要这个常量：插件 vendor 了一份 3.19.0 副本，因为 Node 无法 import
 * asar 内文件。但 DSH 升级后内嵌版本可能变化，此时 vendor 副本会与运行时
 * 结构不匹配，触发 "Cannot read properties of undefined (reading 'validate')"。
 *
 * ⚠️ 局限（必须知道）：这个检查比较的是「vendor 副本 vs 本常量」，
 * 而常量当初就是从该副本抄来的 —— 它**无法感知宿主（asar）里的版本变化**。
 * 它能防的是「有人手工替换了 vendor 但忘了改常量」，
 * 不能防「DSH 升级后宿主 schemastery 变了」。
 *
 * 后者只能靠升级 DSH 时的人工步骤：从新 asar 重新提取 schemastery 到 vendor/，
 * 并同步更新此常量（步骤见 docs/DETAIL.md → 更新 vendor）。
 */
const EXPECTED_SCHEMASTERY_VERSION = '3.19.0'

/**
 * 检查 vendor schemastery 版本是否与预期一致。
 * @returns {{ version: string, matches: boolean } | undefined}
 */
async function checkVendorVersion() {
  try {
    // 静态 import（文件顶部）而不是 await import：DSC-10 禁模块级 await import，
    // 且 02 的 test-integration §14.3b 对 lib/ 全域做源码级扫描（含函数体内的
    // `const x = await import(...)` 形态）。行为与 01 原实现逐字等价。
    const raw = await readFile(VENDOR_PKG_URL, 'utf8')
    const version = JSON.parse(raw).version
    if (typeof version !== 'string') return undefined
    return { version, matches: version === EXPECTED_SCHEMASTERY_VERSION }
  } catch {
    return undefined
  }
}

/**
 * 加载与 DSH 同版本的 schemastery。
 *
 * 用**静态 import** 而不是顶层 `await import()`：
 *   - `DSC-10`（C-10 import-time work）：模块级 await 会让每个 importer 的求值
 *     等待，且宿主无法注入清理。静态 import 由 ESM 链接器保证顺序，无此问题。
 *   - 静态 import 失败会**在加载期就抛出**（清晰的模块解析错误），
 *     而不是静默降级成一个没有 volatile 的 fallback schema
 *     ——后者会让 settings 通道神秘失效，用户只看到「插件没装」。
 *
 * vendor 目录是随包发布的（files 里包含 vendor），因此静态路径是可靠的。
 */

/**
 * vendor schemastery 是否可用。
 *
 * ⚠️ 现状（W1-F-06，仲裁 P3）：静态 import 在文件顶部，走到这里**必然已成功**，
 * 因此 `zAvailable === false` 与下面的 `fallbackSchema()`、`live === false`
 * 分支在当前代码里**不可达**。这是**有意的防御性保留**（未来若改成条件加载，
 * 落点已就位），不是遗漏的接线；仲裁结论为「防御性结构而非缺陷」。
 * 因此本文件不删它，但也不假装它生效——两个不可达分支各自在注释里标明。
 */
const zAvailable = typeof zImport === 'function' && typeof zImport.object === 'function'

/**
 * 降级 schema：在 vendor schemastery 不可用时替代 `z.object({...})`。
 *
 * 必须满足 **Cordis Config 契约**，否则插件激活即崩溃：
 *   cordis/lib/index.js:244-250
 *     function resolveConfig(runtime, config) {
 *       if (!runtime.Config) return config
 *       const result = runtime.Config["~standard"].validate(config)   // ← 硬性要求
 *       if ("then" in result) throw new TypeError(...)
 *       if (result.issues) throw new ValidationError(result.issues)
 *       else return result.value
 *     }
 *
 * 早先版本只提供 `parse` + `toJSON`，缺少 `~standard`，
 * 结果 vendor 加载失败时抛 `Cannot read properties of undefined (reading 'validate')`，
 * 整个 Host 插件激活失败 —— 与「badge 仍能工作」的降级承诺相反。
 *
 * 另外 dsh-settings 还需要：
 *   - `schema.meta`（读取 volatile 元数据；缺失会静默降级，不抛错）
 *   - `'toJSON' in schema`（dsh-settings/lib/index.js 用它枚举 volatile 路径）
 *
 * 注意：降级 schema **没有 volatile 字段**，因此 settings 界面不会列出它，
 * 「界面选择同步到 Host」会失效。这是有意的降级：徽标本身仍可渲染与选择。
 *
 * ⚠️ 当前**不可达**（见 `zAvailable` 注释）：静态 import 成功时不会调用到这里。
 * 保留它是为了「未来条件加载」时有现成的、符合 Cordis 契约的落点。
 */
function fallbackSchema() {
  const normalize = (value) => {
    if (value === null || value === undefined) {
      return { provider: '', model: '', effort: '', sessions: '' }
    }
    if (typeof value !== 'object') throw new TypeError('subagent-route-badge config must be an object')
    return {
      provider: typeof value.provider === 'string' ? value.provider : '',
      model: typeof value.model === 'string' ? value.model : '',
      effort: typeof value.effort === 'string' ? value.effort : '',
      // X13：降级 schema 同样归一化 sessions（脏类型 → 空串 = 无会话表）
      sessions: typeof value.sessions === 'string' ? value.sessions : '',
    }
  }

  /**
   * 把普通值包成 volatile 取值器。
   *
   * 为什么要包：真实 schemastery 的 `.volatile()` 字段在 validate 结果里
   * **不是原始值，而是 `{ get(), [cosmokit.volatile.write] }`**。
   * 官方消费方（如 dsh-tool-subagent 的 `this.config.enabled.get()`）
   * 一律通过 `.get()` 读取。降级 schema 若直接给字符串，
   * 同一段消费代码就会从「正常工作」变成「`.get is not a function`」。
   */
  const volatileValue = (v) => ({
    get: () => v,
    [Symbol.for('cosmokit.volatile.write')]: () => {},
  })

  /** Standard Schema v1 校验：Cordis 通过它读取配置。 */
  const validate = (value) => {
    try {
      const flat = normalize(value)
      // 与真实 schema 一致：volatile 字段暴露取值器
      return {
        value: {
          provider: volatileValue(flat.provider),
          model: volatileValue(flat.model),
          effort: volatileValue(flat.effort),
          sessions: volatileValue(flat.sessions),
        },
      }
    } catch (error) {
      return {
        issues: [{ message: error instanceof Error ? error.message : String(error) }],
      }
    }
  }

  return Object.assign(
    (value) => normalize(value),
    {
      // Cordis 唯一依赖的入口（缺它会抛 "reading 'validate'"）
      '~standard': { version: 1, vendor: 'local', validate },
      // dsh-settings 读取 volatile 元数据；降级模式下为空对象 = 不暴露设置项
      meta: {},
      parse: normalize,
      toJSON() {
        return {
          type: 'object',
          properties: {
            provider: { type: 'string', default: '' },
            model: { type: 'string', default: '' },
            effort: { type: 'string', default: '' },
            sessions: { type: 'string', default: '' },
          },
        }
      },
    },
  )
}

const z = zAvailable ? zImport : undefined

/**
 * 插件配置 schema（平铺字段：volatile 要求固定对象路径）。
 *
 * 三个字段都必须声明为 volatile：dsh-settings 的 mutate 会逐 path 校验
 * isVolatilePath，未声明的路径会让**整次** mutate 抛错，
 * 连 provider/model 都写不进去。
 */
export const Config = z === undefined
  ? fallbackSchema()
  : z.object({
      provider: z.string().default('').volatile(),
      model: z.string().default('').volatile(),
      effort: z.string().default('').volatile(),
      // X13（会话化）：单键存会话表。settings 的 volatile path 是静态
      // schema 声明，不支持 `provider@sessionId` 这类动态键，因此会话表
      // 以 JSON 文本形式存进这一个 string 键（方案 A，用户拍板）。
      // 旧三键保留：见文件头注释的过渡兼容说明。
      sessions: z.string().default('').volatile(),
    })

/**
 * 会话授权投影用的极简 schema（不需要 volatile——投影不参与设置界面）。
 * 语义：`{provider, model}[] | null`。
 */
const policySchema = {
  parse(value) {
    if (value === null || value === undefined) return null
    if (!Array.isArray(value)) throw new TypeError('subagent route policy must be an array or null')
    return value.map((route) => {
      if (typeof route !== 'object' || route === null) throw new TypeError('route must be an object')
      if (typeof route.provider !== 'string' || route.provider.length === 0) {
        throw new TypeError('route.provider must be a non-empty string')
      }
      if (typeof route.model !== 'string' || route.model.length === 0) {
        throw new TypeError('route.model must be a non-empty string')
      }
      return { provider: route.provider, model: route.model }
    })
  },
}

/**
 * 注册会话授权投影。
 *
 * 折叠的事件与官方 `subagentModelSelectionPolicy` 完全相同
 * （`subagent/model-selection-policy`），但 **key 不同**（本插件用
 * `subagentRouteBadgePolicy`），因此不与官方单元共享，可以安全地带 wire
 * 让浏览器读取。
 *
 * ⚠️ wire 的三个字段必须同时齐备（2026-11-18 事故复盘）：
 *   投影注册表在 restore/checkpoint 路径里写的是
 *     `if (def.wire !== undefined) values[key] = def.wire.viewSchema.parse(...)`
 *   —— **只看 wire 是否存在，不检查 viewSchema 是否存在**。
 *   因此 `wire: { summary: false }` 这种「只想要 summary 语义」的写法会让
 *   `def.wire` 为 truthy 而 `viewSchema` 为 undefined，直接抛
 *   `Cannot read properties of undefined (reading 'parse')`，
 *   导致**所有会话历史加载失败**（gateway/internal）。
 *
 *   要么完整提供 { viewSchema, view }，要么整个省略 wire。
 *   下面用 assertWireShape 在注册前强制这条约束。
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx
 */
/**
 * 断言 wire 形状合法。
 *
 * 2026-11-18 审查 P2-1：早先只检查 `viewSchema?.parse` 与 `view`，
 * **缺 summary 检查**。但注释与 docs/PROJECTIONS.md 都写「三字段必须齐备」。
 *
 * 当前实际注册三字段齐备、且用独立 key（不与官方共享），今天无触发路径。
 * 但若未来改回共享官方 key，缺 summary 或误传 `false` 时守卫拦不住
 * `refusing to share`（官方定义 wire.summary 为 undefined）。
 *
 * 所以补上：wire 一旦存在，必须显式含 `summary` 键。
 *
 * @param {object|undefined} wire
 * @returns {object|undefined}
 */
function assertWireShape(wire) {
  if (wire === undefined) return undefined
  if (typeof wire.viewSchema?.parse !== 'function') {
    throw new TypeError(
      'subagent-route-badge: projection wire requires a viewSchema with .parse(); '
      + 'omit wire entirely if the value is host-only',
    )
  }
  if (typeof wire.view !== 'function') {
    throw new TypeError('subagent-route-badge: projection wire requires a view() function')
  }
  if (!('summary' in wire)) {
    throw new TypeError(
      'subagent-route-badge: projection wire requires an explicit summary field; '
      + 'a shared key compares wire.summary against the existing unit, and an absent '
      + 'summary (undefined) will not match an explicit false',
    )
  }
  return wire
}

async function registerPolicyProjection(scope) {
  // 可选服务纪律（六条硬约束第 4 条）：真实 Cordis 的 inject 子 context 直接挂
  // sessionProjections；测试替身只提供 get() 形态时按 ctx.get?.() 兜底。
  const sessionProjections = scope.sessionProjections ?? scope.get?.('sessionProjections')
  // 可选服务缺席（异常宿主 / 服务被拔除）→ 静默降级为「无投影」，绝不抛错。
  if (sessionProjections === undefined || sessionProjections === null
    || typeof sessionProjections.register !== 'function') return undefined
  const handle = await sessionProjections.register({
    key: POLICY_PROJECTION_KEY,
    stateVersion: 1,
    stateSchema: policySchema,
    init: () => null,
    apply: (state, event) => {
      if (state !== null || event.type !== 'subagent/model-selection-policy') return state
      // ── 必须校验，不能原样返回 ──
      //
      // 官方同语义投影会 assertAllowedModelRoutes 并拒绝畸形输入。
      // 若不校验：畸形 durable 事件（例如缺 model 的 route）会被当成合法状态，
      // 随后 wire.viewSchema.parse 在投影 drive() 的 fold 循环内抛错。
      // 那个抛错虽被 session/event 的 per-listener containment 接住、
      // 不损坏会话日志，但每次遇到畸形事件都会丢一次发布并刷一条错误日志。
      //
      // 校验失败 → 返回原状态（不变），投影保持上一个合法值。
      //
      // 但**必须 warn**：静默丢弃会让徽标一直显示过期值，
      // 用户看到的「本会话可用路由」与实际授权不一致却毫无线索。
      // （本 key 独立，不与官方共享，因此可以有自己的策略；
      //   共享 key 必须抛错，见 docs/PROJECTIONS.md 第三节。）
      const allowed = event.data?.allowedModels
      const reject = (reason) => {
        try {
          scope.logger?.warn?.(
            `subagent-route-badge: ignoring malformed ${POLICY_PROJECTION_KEY} event: ${reason}`,
            { seq: event.seq },
          )
        } catch {}
        return state
      }
      if (!Array.isArray(allowed)) return reject('allowedModels is not an array')
      if (allowed.length === 0) return reject('allowedModels is empty')
      const routes = []
      const seen = new Set()
      for (const route of allowed) {
        const provider = route?.provider
        const model = route?.model
        if (typeof provider !== 'string' || provider === '') return reject('route.provider is not a non-empty string')
        if (typeof model !== 'string' || model === '') return reject('route.model is not a non-empty string')
        const key = `${provider}\u0000${model}`
        if (seen.has(key)) return reject(`duplicate route ${provider}/${model}`)
        seen.add(key)
        routes.push({ provider, model })
      }
      return routes
    },
    // 三个字段必须齐备；assertWireShape 在注册前拦下不完整写法
    wire: assertWireShape({
      viewSchema: policySchema,
      view: (state) => state,
      // 该值不进会话列表摘要：每个会话行少带一份 payload。
      summary: false,
    }),
  })
  return handle
}

/**
 * 合并包内部装配函数（原 01-route-badge 的 apply，逐字迁入）。
 *
 * 由 lib/index.js 的 apply 调用；单独导出便于等价性测试直接对照 61/62 的
 * 01-route-badge/index.js。
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx
 */
export async function installBadgePolicy(ctx) {
  // ── vendor 版本自检 ──
  // 版本漂移会让 settings 通道神秘失败，这里提前告警。
  const vendor = await checkVendorVersion()
  if (vendor !== undefined && !vendor.matches) {
    try {
      ctx.logger?.warn?.(
        `subagent-route-badge: vendored schemastery ${vendor.version} does not match the expected `
        + `${EXPECTED_SCHEMASTERY_VERSION}. The settings bridge may fail with a "validate" error. `
        + 'Update vendor/node_modules/@deepseek-ai/schemastery from resources/app.asar '
        + '(see docs/DETAIL.md → 更新 vendor).',
      )
    } catch {}
  } else if (vendor !== undefined) {
    try { ctx.logger?.debug?.(`subagent-route-badge: vendored schemastery ${vendor.version} OK`) } catch {}
  }

  // ── 可选注入 sessionProjections ──
  // 服务缺席时只损失「读取会话冻结策略」，settings 桥接与 Config 仍照常工作。
  //
  // 合并包差异（M1）：合并包的 02 侧测试替身存在「没有 ctx.inject，但 ctx.get
  // 可读到投影服务」的形态（test.mjs [27]/test-functional F1 等）。Cordis 真实
  // 宿主恒提供 ctx.inject，因此用可选调用在缺失时静默跳过（可选注入的整体降级），
  // 绝不让 badge 半边拖垮合并包 apply。
  ctx.inject?.(['sessionProjections'], (scope) => {
    let handle
    let disposed = false

    /**
     * 安全释放投影句柄。
     *
     * 2026-11-18 审查 P2-5：早先是 `void handle?.dispose?.()`。
     * 两个问题：
     *   1. dispose 返回 rejected promise 时 `void` 不捕获 → unhandledRejection 噪音
     *   2. 句柄未来若无 dispose 方法，`?.` 静默跳过 → 静默泄漏，无任何日志
     * 现在显式处理两种失败。
     */
    const disposeHandle = () => {
      const current = handle
      handle = undefined
      if (current === undefined) return
      if (typeof current.dispose !== 'function') {
        try {
          ctx.logger?.warn?.('subagent-route-badge: projection handle has no dispose(); possible leak')
        } catch {}
        return
      }
      try {
        const result = current.dispose()
        // dispose 可能是 async：显式接住 reject，避免 unhandledRejection
        if (result !== null && typeof result?.then === 'function') {
          result.then(undefined, (error) => {
            try {
              ctx.logger?.warn?.('subagent-route-badge: policy projection dispose rejected:', error?.message ?? error)
            } catch {}
          })
        }
      } catch (error) {
        try {
          ctx.logger?.warn?.('subagent-route-badge: policy projection dispose failed:', error?.message ?? error)
        } catch {}
      }
    }

    const register = async () => {
      try {
        handle = await registerPolicyProjection(scope)
        if (disposed) { disposeHandle(); return }
        ctx.logger?.debug?.('subagent-route-badge: session policy projection registered')
      } catch (error) {
        ctx.logger?.warn?.('subagent-route-badge: session policy projection failed:', error?.message ?? error)
      }
    }
    void register()
    return () => {
      disposed = true
      disposeHandle()
    }
  })

  // 与 Config 的分支同源：静态 import 下恒为 true（`live === false` 分支不可达，
  // 见上方 zAvailable / fallbackSchema 注释）。保留是为了 future 条件加载时一致。
  const live = z !== undefined
  try {
    ctx.logger?.[live ? 'debug' : 'warn']?.(
      live
        ? 'subagent-route-badge: host half ready (volatile settings namespace + session policy projection)'
        : 'subagent-route-badge: vendored schemastery unavailable, settings bridge disabled '
          + '(badge still works; selection will not reach the Host)',
    )
  } catch {}
}
