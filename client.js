/**
 * dsh-subagent-dispatch-control —— 合并客户端半（单 bundle / 双槽位）
 *
 * 本文件是「63-合并-20261129」M2 客户端合并工位的产物：把
 *   01-route-badge（子代理路由徽标）与 02-team-preflight（常驻进度面板）
 * 两块 UI 合进**同一个** __ModuleLoader__ bundle。不引构建步骤：仍是单文件、
 * 单次 load、单 factory。
 *
 * ── 合并方式（为什么不是平铺）──────────────────────────────
 * 两个原件各是「一整个 factory 体」，顶层都有一批同名声明
 *   （React / h / createPortal / NS / STYLE_ID / ensureStyle …）
 * 与各自独立的模块级状态（粘性 todos、选择存储、provider 注册表 …）。
 * 平铺必须把 ~200 个顶层名字逐个改名，收益为零、回归风险极高。
 * 因此这里**一个符号都不改名**：用两个 section 函数把各自 factory 体
 * 原样包住 —— body 逐字未改（含缩进，便于 cmp 逐字对账），只是外层由
 *   factory(require) { … }  →  (require) => { … }
 * 作用域天然隔离，两块代码互不污染。
 *
 * ── 槽位（官方子代理按钮 10 → 徽标 11 → 面板 12，list 结构按 order 升序）──
 *   徽标区：conversation.session.header.actions / id "subagent-route-badge" / order 11 / locale NS
 *   面板区：conversation.session.header.actions / id "team-preflight.progress" / order 12
 * 两侧仍是「同一个槽位、两个 list 项」，没有独占单一槽位（硬约束 2 不变）。
 *
 * ── 服务与降级 ────────────────────────────────────────────
 * - 模块 inject: ['slots', 'locale'] —— 两侧必需服务的并集（徽标要 locale 文案，
 *   面板不要）。01 原 inject 逐字保留；02 原 inject 的 slots 仍是必需项。
 * - 可选服务一律不写进 inject（旧宿主会整个插件起不来），各自 apply 内用
 *   ctx.inject / ctx.get?.() 晚绑定：01 的 configForms / modelDirectories /
 *   uiWorkspace、02 的 uiWorkspace 全部逐字保留。
 * - 两个 section 的 apply 各自 try/catch：合并后它们是同一个 apply，一侧装配
 *   失败不得让另一侧连槽位都注册不上（硬约束 4：静默降级）。
 *
 * ── 测试面 ────────────────────────────────────────────────
 * - __test 里 02 的 173 个键**原样**保留（套件按原键取值；合并后顶层 __test
 *   另加 __badge，共 174 键——2026-12-08 P3-10 实测口径，旧注释「160」是漂移）；
 * - 另加 __badge（01 的内部接缝：原插件对象 inject/apply），不删改既有键；
 * - 01 的 locale 文案在 locale/{zh,en}.json（文件名与 NS 未变），icon.svg 取 01 的。
 */

window.__ModuleLoader__.load({
  id: 'dsh-subagent-dispatch-control',
  factory(require) {
    // ═════════════════════════════════════════════════════════════════
    // ── 徽标区：01-route-badge/client.js 的 factory 体原样迁入 ──
    // ═════════════════════════════════════════════════════════════════
    // 以下是 01 原文件头（保留以维持 [A]~[L] 分区索引；其中「本文件」
    // 自本行起指的就是这个徽标分区）。
    //
/**
 * dsh-subagent-route-badge — 子代理模型快速切换
 *
 * ── 设计依据（全部来自官方源码）─────────────────────
 *
 * 1. 子代理模型来源（dsh-subagent/src/child-agent.ts:98-119）：
 *    （行号与 docs/DETAIL.md 已统一为 98-119；2026-11-28 审计 W1-F-20 记录：
 *     本环境 app.asar 不可读，无法逐行核对官方源码，升级 DSH 后需重新核对）
 *      子代理路由 = 父代理路由 + 调用时传入的 requested 覆盖
 *    即：不传 provider/model → 继承父代理；传了 → 用传入的（须在白名单内）。
 *
 * 2. 白名单（dsh-tool-subagent/src/model-selection-settings.ts）：
 *      settings namespace = 'subagent-model-selection-settings'
 *      结构 = { enabled: boolean, allowedModels: [{provider, model}] }
 *      allowedModels 就是「子代理可以使用的路由集合」——
 *      多个模型同时可选，正是靠这个列表。
 *
 * 3. 显式选择的前置条件（dsh-tool-subagent/src/index.ts）：
 *      modelSelection: true 时，subagent 工具才暴露 provider/model/reasoning_effort 字段。
 *
 * ── 本插件的定位 ─────────────────────────────────
 *
 * 官方接口已经齐全，本插件只做「快速切换界面」：
 *   - 从白名单读取可选路由，做成一个常驻下拉
 *   - 用户选中后记住该选择（localStorage），供下次委派使用
 *   - **绝不调用 modelDirectories.directoryFor().select()** ——
 *     那是主会话的模型目录，调用它会切换主模型，属于篡改。
 *
 * 4. 思考强度（reasoning effort）的唯一来源是官方模型目录（adapter 自报）：
 *      ctx.modelDirectories.directoryFor(sessionId).store.getSnapshot().groups
 *        → 匹配 group.id === provider && model.id === model
 *        → model.reasoning.efforts（模型可能没有 reasoning 字段 = 不支持思考）
 *    目录只读：getSnapshot() + load()，绝不 select()。服务缺失/未加载时
 *    降级为「不显示 effort 分组」，徽标照常工作。
 *    注入约束（dsh-tool-subagent/src/model-selection.ts:113-118）：
 *    reasoning_effort 必须与 provider + model 同时提供，不能单独给；
 *    因此「有 effort → 三者一起」「无 effort → 只给 provider+model」。
 *
 * ── 视觉 ────────────────────────────────────────
 * 对齐官方模型选择器：28px 高、13/20/400、hover 底色、chevron 旋转；
 * 菜单用官方 MenuSurface / MenuGroup，option 行 min-height 34px、尾部对勾。
 */

/**
 * ── 内部职责分区（W1-F-07）─────────────────────────────────────────
 *
 * 本文件受 `window.__ModuleLoader__.load({ id, factory })` 单文件注入约束：
 * 宿主把 client bundle 整体作为一个模块注入，factory 内没有本地文件 require，
 * 因此**不做物理拆包**，只在 factory 内部按职责分区。全文检索锚点统一为
 * `── [X]`（X 为单字母），下表即分区索引：
 *
 *   [A] 常量区          namespace / 存储键 / 写入纪律 / 诊断键 / 样式常量
 *   [B] 会话表 I/O      entryOf / parseSessions / trimSessions / mutateOnce /
 *                       writeSessionsTable（Host sessions 表的唯一读写入口）
 *   [C] 扩展点          provider 注册表（window.__DSH_SUBAGENT_ROUTE_BADGE__）
 *   [D] 路由原语        routeText / routeKey / effortOf / sameRoute /
 *                       hostTierRouteOf / serializeSelection / parseStoredRoute
 *   [E] 选择存储        createSelectionStore（localStorage，每会话一键）
 *   [F] Host 桥接写入   mergeSelectionIntoSessions / createSessionWriter /
 *                       createRetryWriter / createHostSyncBinder / createHostProbes /
 *                       createBridgeEpoch（唯一的同步链路）
 *   [G] 白名单存储      createAllowlistStore / createAllowlistBridge（外层稳定壳）
 *   [H] 模型目录索引    reasoningKey / buildReasoningIndex / buildNameIndex /
 *                       reasoningOf / nameOf / supportedEffort / createCatalogStore
 *   [I] 默认 provider   toneColor / defaultProvider.resolve（文案、颜色、可用性判据）
 *   [J] 视图组件        OptionRow / 菜单分区构建器 / RouteBadge
 *   [K] 槽位外壳        useHostBridgeSync / makeSlotComponent（SubagentRouteBadge）
 *   [L] 插件对象        inject / apply（服务装配 + 槽位注册）+ createDiagnose
 *
 * 构建边界评估（为什么不能拆成多个文件）见 docs/DETAIL.md「构建边界评估」。
 */

    // ═════════════════════════════════════════════════════════════════
    // ── 徽标区 section 壳：外层的 factory(require){} 换成 (require) => {} ──
    //    body 从下一行开始逐字未改（含缩进），以便与 01 原件 cmp 对账。
    // ═════════════════════════════════════════════════════════════════
    const badgeSection = (require) => {
    const React = require('react')
    // ═════════════════════════════════════════════════════════════════
    // ── [A] 常量区：平台模块获取 / namespace / 存储键 / 写入纪律 / 诊断键 / 样式
    // ═════════════════════════════════════════════════════════════════
    // ── react-dom 也是**可选**平台模块（W1-F-08 / W7-011）──
    //
    // DSH Web 正常运行时有 react-dom，但「平台没给 react-dom」不等于插件该崩：
    // 早先这里是顶层无条件 require，缺失时整个 factory 直接抛错，连「只渲染
    // 触发器」的降级机会都没有——而 primitives 早就 try/catch 降级了（见下），
    // 两套策略不一致。
    //
    // 现在缺失时 createPortal 为 undefined，菜单退回非 portal 分支
    // （MenuSurface 直接挂在触发器旁的相对定位容器里）：不跟随浮动定位，
    // 但徽标、白名单、选择、Host 同步全部照常工作。
    const createPortal = (() => {
      try {
        return require('react-dom').createPortal
      } catch {
        return undefined
      }
    })()
    const h = React.createElement

    /** 惰性获取官方 primitives；缺失时退化为最小实现，保证徽标仍渲染。 */
    const primitives = (() => {
      try {
        return require('@deepseek-ai/dsh-client-ui-primitives')
      } catch (error) {
        try {
          console.warn('[subagent-route-badge] primitives unavailable, falling back:', error?.message)
        } catch {}
        return undefined
      }
    })()

    const MenuSurface = primitives?.MenuSurface ?? ((props) => h('div', props, props.children))
    const MenuGroup = primitives?.MenuGroup ?? ((props) => h('div', { role: 'group', 'aria-label': props.label }, [
      props.label === undefined || props.label === ''
        ? null
        : h('div', {
            key: 'label',
            style: {
              padding: '6px 7px 4px',
              color: 'var(--dsw-alias-label-tertiary)',
              fontSize: '11px',
              lineHeight: '16px',
            },
          }, props.label),
      h('div', { key: 'rows' }, props.children),
    ]))
    const IconCheckOutlineRegular = primitives?.IconCheckOutlineRegular
      ?? ((props) => h('span', { ...props, 'aria-hidden': true }, '✓'))
    const IconChevronDownOutlineRegular = primitives?.IconChevronDownOutlineRegular
      ?? ((props) => h('span', { ...props, 'aria-hidden': true }, '▾'))
    // 下钻行（「模型 ›」「推理等级 ›」）用右箭头。primitives 未导出时退回文本箭头，
    // 与上面两个图标的降级策略一致。
    const IconChevronRightOutlineRegular = primitives?.IconChevronRightOutlineRegular
      ?? ((props) => h('span', { ...props, 'aria-hidden': true }, '›'))
    // 信息图标：官方 TeamModeToggle 行左侧信息按钮用 IconInfoOutlineRegular（size 11）。
    // primitives 未导出该图标时退回文本「ⓘ」，与上面三个图标的降级纪律一致。
    const IconInfoOutlineRegular = primitives?.IconInfoOutlineRegular
      ?? ((props) => h('span', { ...props, 'aria-hidden': true }, 'ⓘ'))

    /** 白名单配置 namespace（官方 dsh-tool-subagent/model-selection-settings）。 */
    const SELECTION_NS = 'subagent-model-selection-settings'
    /**
     * 本插件自己的 settings namespace：把浏览器端的选择同步到 Host，
     * 供 dsh-team-preflight 的 check_subagent_selection 工具读取。
     * 与 host 半边 index.js 的 Config namespace 一致。
     */
    const BRIDGE_NS = 'subagent-route-badge'
    /** 字典 namespace。 */
    const NS = 'subagent-route-badge'
    /**
     * localStorage 旧全局键：升级前记住的唯一选中路由（X13 起仅作过渡回退，
     * 见 createSelectionStore 的注释：任一会话首次新写后退役）。
     * 每会话的正式存储键是 `${STORAGE_KEY}:${sessionId}`。
     */
    const STORAGE_KEY = 'dsh.subagentRouteBadge.selection'

    /** 会话表容量上限：settings `sessions` 键里最多保留多少个会话条目。 */
    const SESSIONS_CAP = 64

    // ── 宿主写入的统一纪律（W1-F-02）──
    //
    // 选择写入（write/buildOps 那条链）与深度绑定写入（writeDeepBinding）
    // 必须遵守同一套：await mutate 的真实结果、单次 3s 超时、按同一预算与
    // 间隔重试、只有 Host 接受（=== true）才算成功。
    /** 单次宿主写入的超时（ms）。 */
    const WRITE_TIMEOUT_MS = 3000
    /** 整次同步（首次写入 + 全部重试）的总预算（ms）。 */
    const RETRY_BUDGET_MS = 3000
    /** 重试间隔（ms）。 */
    const RETRY_INTERVAL_MS = 100
    /** 重试次数上限（首次写入另计）。 */
    const MAX_WRITE_TRIES = 30

    /**
     * 诊断通道的存储键（W1-F-07 常量集中）：
     *   - DIAG_KEY：最近一次诊断记录（读取入口见 registry.diagnostics()）
     *   - DIAG_FLAG：调试开关，置 '1' 后诊断才落盘（默认静默）
     */
    const DIAG_KEY = 'dsh.subagentRouteBadge.diag'
    const DIAG_FLAG = 'dsh.subagentRouteBadge.debug'

    /** 菜单最大宽度（px）：portal 定位与视口 clamp 共用（W1-F-07 常量集中）。 */
    const MENU_MAX_WIDTH = 420

    /** 二级（思考强度）行相对模型行的缩进量。 */
    const EFFORT_INDENT = '20px'

    /** 官方 trigger 样式（对齐 ModelSelect.module.css .trigger）。 */
    const triggerStyle = {
      display: 'flex',
      alignItems: 'center',
      gap: '4px',
      minWidth: 0,
      maxWidth: '360px',
      height: '28px',
      padding: '0 4px 0 8px',
      border: 'none',
      borderRadius: 'var(--dsw-radius-sm)',
      outline: 'none',
      background: 'transparent',
      color: 'var(--dsw-alias-label-secondary)',
      fontSize: '13px',
      lineHeight: '20px',
      fontWeight: 400,
      cursor: 'pointer',
    }

    const triggerLabelStyle = {
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
    }

    const chevronStyle = {
      width: '14px',
      height: '14px',
      flex: '0 0 auto',
      color: 'var(--dsw-alias-label-caption)',
      transition: 'transform .12s',
    }

    /** 菜单卡片样式（对齐官方 MenuSurface）。 */
    const menuStyle = {
      position: 'fixed',
      zIndex: 1100,
      display: 'flex',
      flexDirection: 'column',
      width: 'fit-content',
      height: 'fit-content',
      minWidth: 'min(260px, calc(100vw - 24px))',
      maxWidth: 'min(420px, calc(100vw - 24px))',
      maxHeight: 'min(360px, calc(100dvh - 96px))',
      overflow: 'hidden',
      padding: '4px',
      border: 0,
      '--dsw-elevation-stroke-color': 'var(--dsw-alias-border-l1)',
      boxShadow: 'var(--dsw-elevation-prominent)',
      color: 'var(--dsw-alias-label-primary)',
      '--dsh-scrollbar-thumb': 'var(--dsw-alias-scrollbar-bg-l2)',
      '--dsh-scrollbar-thumb-hover': 'var(--dsw-alias-scrollbar-hover-l2)',
    }

    /**
     * 滚动容器（对应官方 ModelSelect.module.css .groups{min-height:0;overflow-y:auto}）。
     * 没有它，路由超过卡片高度时会被 maxHeight + overflow:hidden 直接裁掉。
     */
    const listStyle = {
      display: 'flex',
      flexDirection: 'column',
      minHeight: 0,
      flex: '1 1 auto',
      overflowX: 'hidden',
      overflowY: 'auto',
      overscrollBehavior: 'contain',
    }

    const hintStyle = {
      padding: '4px 7px 8px',
      color: 'var(--dsw-alias-label-tertiary)',
      fontSize: '11px',
      lineHeight: '16px',
    }

    /** option 行样式（对齐官方 .option，min-height 34px）。 */
    const optionStyle = {
      boxSizing: 'border-box',
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      width: '100%',
      minHeight: '34px',
      padding: '6px 7px',
      border: 0,
      borderRadius: 'var(--dsw-radius-sm)',
      background: 'transparent',
      color: 'inherit',
      font: 'inherit',
      fontSize: '13px',
      lineHeight: '20px',
      textAlign: 'left',
      cursor: 'pointer',
    }


    // ═════════════════════════════════════════════════════════════════
    // ── [B] 会话表 I/O：Host settings sessions 表的唯一读写入口
    // ═════════════════════════════════════════════════════════════════
    /** 会话表条目 → 纯对象（非对象 / 数组一律视为「不是条目」）。 */
    function entryOf(value) {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
      return value
    }

    /**
     * JSON 文本 → 会话表。
     *
     * 脏值（非法 JSON / 非对象 / 数组）→ undefined，由调用方决定「当空表重建」；
     * 这里只做解析，不做策略（W1-F-22：替代四处重复的 JSON.parse + 形状校验）。
     */
    function parseSessions(raw) {
      if (typeof raw !== 'string' || raw === '') return undefined
      let parsed
      try {
        parsed = JSON.parse(raw)
      } catch {
        return undefined
      }
      return entryOf(parsed)
    }

    /** 会话表超过 SESSIONS_CAP 时删掉最旧（表头）条目；JSON 对象保持插入序。 */
    function trimSessions(table) {
      const keys = Object.keys(table)
      const excess = keys.length - SESSIONS_CAP
      for (let index = 0; index < excess; index += 1) delete table[keys[index]]
      return table
    }

    /**
     * 单次 mutate：await 真实结果 + 单次超时。
     *
     * false（Host 拒绝）/ rejection（传输失败）/ 超时全部算失败；只有
     * resolve 出的值严格 === true 才算接受（官方契约 mutate → Promise<boolean>）。
     *
     * @returns {Promise<{ accepted: boolean, failure?: string }>}
     */
    function mutateOnce(form, ops, trackTimeout, untrackTimeout) {
      return new Promise((resolve) => {
        let settled = false
        let timeoutId
        const settle = (outcome) => {
          if (settled) return
          settled = true
          clearTimeout(timeoutId)
          if (typeof untrackTimeout === 'function') untrackTimeout(timeoutId)
          resolve(outcome)
        }
        timeoutId = setTimeout(() => {
          // Host 挂死：底层 mutate 不可取消，但本次 attempt 到此为止
          settle({ accepted: false, failure: 'transport' })
        }, WRITE_TIMEOUT_MS)
        if (typeof trackTimeout === 'function') trackTimeout(timeoutId)
        let result
        try {
          result = form.mutate(ops)
        } catch {
          settle({ accepted: false, failure: 'transport' })
          return
        }
        if (result === null || typeof result !== 'object' || typeof result.then !== 'function') {
          // 非 Promise 实现（旧/坏替身）：只有真值 true 才算接受
          settle(result === true ? { accepted: true } : { accepted: false, failure: 'rejected' })
          return
        }
        result.then(
          (accepted) => settle(accepted === true ? { accepted: true } : { accepted: false, failure: 'rejected' }),
          () => settle({ accepted: false, failure: 'transport' }),
        )
      })
    }

    /**
     * 统一的 sessions 表写入链路（W1-F-02）。
     *
     * 早先 writeDeepBinding 直接调用 form.mutate 后**立刻** return true：
     * false / rejection 全被忽略（还会产生 unhandledRejection），且绕过
     * 64 条容量上限；与选择写入链（await + accepted + 重试）完全不对称。
     *
     * 现在两条链路共用：await mutate、3s 单次超时、同预算/间隔重试、
     * 只有 Host 接受才返回 true。失败返回 false，调用方可感知。
     */
    async function writeSessionsTable(options) {
      const { formOf, buildOps } = options
      const shouldStop = typeof options.shouldStop === 'function' ? options.shouldStop : () => false
      const report = typeof options.diagnose === 'function' ? options.diagnose : () => {}
      const startedAt = Date.now()
      let lastFailure
      let tries = 0
      for (;;) {
        if (shouldStop()) break
        let form
        try {
          form = formOf()
        } catch (error) {
          lastFailure = 'get-threw'
          report('get-threw', { message: error?.message ?? String(error) })
          form = undefined
        }
        if (form === undefined || form === null || typeof form.mutate !== 'function') {
          lastFailure = 'no-form'
          report('no-form', {})
        } else {
          let ops
          try {
            ops = buildOps()
          } catch (error) {
            lastFailure = 'build-threw'
            report('build-threw', { message: error?.message ?? String(error) })
          }
          if (ops === undefined) {
            // 快照不可读 / 形状残缺：绝不按空表重建（见 readSessionsValue 注释）
            lastFailure = lastFailure === 'build-threw' ? lastFailure : 'snapshot-unreadable'
            report('snapshot-unreadable', {})
          } else {
            report('attempt', { namespace: BRIDGE_NS, ops })
            const outcome = await mutateOnce(
              form,
              ops,
              options.trackTimeout,
              options.untrackTimeout,
            )
            if (outcome.accepted) {
              report('ok', { namespace: BRIDGE_NS })
              return true
            }
            lastFailure = outcome.failure
            report(outcome.failure === 'transport' ? 'transport-error' : 'rejected', { failure: outcome.failure })
          }
        }
        tries += 1
        if (tries >= MAX_WRITE_TRIES) break
        if (Date.now() - startedAt >= RETRY_BUDGET_MS) break
        // 与选择写入链同一间隔（100ms）；定时器由调用方的 track/untrack 负责清理
        await new Promise((resolve) => { setTimeout(resolve, RETRY_INTERVAL_MS) })
      }
      report('never-available', { tries, failure: lastFailure })
      return false
    }

    /** 内置字典。 */
    const DICTIONARIES = {
      zh: {
        'trigger.label': '子代理模型',
        'trigger.inherit': '继承主代理',
        'trigger.none': '未配置',
        'trigger.aria': '子代理模型：{route}',
        'menu.aria': '选择子代理模型',
        'menu.sessionOnly': '需开新会话后可用',
        'menu.group.inherit': '继承',
        'menu.inherit.label': '继承主代理路由',
        'menu.inherit.hint': '不传参，子代理使用父代理当前路由',
        'menu.group.models': '模型',
        'menu.group.efforts': '推理等级',
        'menu.model.label': '模型',
        'menu.effort.label': '推理等级',
        'menu.back': '返回',
        'menu.back.hint': '回到上一级',
        'menu.model.hint': '选择子代理使用的模型',
        'menu.effort.hint': '选择思考强度',
        'menu.effort.default': '模型默认',
        'menu.effort.defaultHint': '不传 reasoning_effort，使用模型自带的默认强度',
        'menu.effort.unsupported': '该模型不支持这个思考强度，委派时不带 reasoning_effort',
        'menu.loading': '正在读取白名单…',
        'menu.empty': '白名单为空，请先在设置中添加子代理模型',
        'menu.empty.hint': '设置 → 插件 → 子代理 → 模型选择',
        'menu.failed': '无法读取白名单配置',
        'menu.hint': '此处选择仅影响后续委派，不改变当前会话模型',
        'menu.notAllowed': '该路由已不在白名单内，请重新选择',
        'menu.outsideConfig': '已不在设置列表中',
        'menu.selectionOff': '官方已关闭「允许子代理选择模型」，只能继承父代理',
        'menu.selectionOff.hint': '设置 → 插件 → 子代理 → 打开「允许子代理选择模型」',
        'deepModel': '深度思考代理模型',
        // 【变更 2026-11-27 深度行可切换】深度思考二级菜单文案
        'menu.deep.hint': '选择委派时注入的深度思考模型',
        'menu.deep.back.hint': '回到主菜单',
        'menu.deep.inherit': '继承主代理（不指定）',
        'menu.deep.inheritHint': '删除本会话的深度思考绑定，委派时不指定深度思考模型',
        'menu.deep.group': '深度思考模型',
        'menu.deep.empty': '白名单为空，暂无可选的深度思考模型',
        // 【变更 2026-12-06 W4-I7】deep 子菜单「推理等级」下钻（只改 deepEffort）
        'menu.deep.effort.back.hint': '回到深度思考模型列表',
        // 【变更 2026-12-11 1.3.0-dev W4】并发判断会话级开关行（主菜单分组 + 开关行）
        'menu.group.flow': '并发判断',
        'menu.flow.label': '并发评估与派发闸',
        'menu.flow.on': '开启',
        'menu.flow.off': '关闭',
        'menu.flow.hint': '关闭后插件不再评分、弹卡或拦截并发派发；进度面板等只读功能不受影响',
        'notSet': '未设置',
      },
      en: {
        'trigger.label': 'Subagent model',
        'trigger.inherit': 'inherits parent',
        'trigger.none': 'not configured',
        'trigger.aria': 'Subagent model: {route}',
        'menu.aria': 'Select subagent model',
        'menu.sessionOnly': 'available after starting a new session',
        'menu.group.inherit': 'Inherit',
        'menu.inherit.label': 'Inherit parent route',
        'menu.inherit.hint': 'Omit the route; the child uses the parent current route',
        'menu.group.models': 'Model',
        'menu.group.efforts': 'Reasoning effort',
        'menu.model.label': 'Model',
        'menu.effort.label': 'Reasoning effort',
        'menu.back': 'Back',
        'menu.back.hint': 'Return to the previous level',
        'menu.model.hint': 'Choose the model the subagent uses',
        'menu.effort.hint': 'Choose the reasoning effort',
        'menu.effort.default': 'Model default',
        'menu.effort.defaultHint': 'Omit reasoning_effort; the model keeps its own default',
        'menu.effort.unsupported': 'This model does not support that effort; reasoning_effort is omitted when delegating',
        'menu.loading': 'Reading allowlist…',
        'menu.empty': 'Allowlist is empty; add subagent models in Settings first',
        'menu.empty.hint': 'Settings → Plugins → Subagent → Model selection',
        'menu.failed': 'Cannot read the allowlist configuration',
        'menu.hint': 'This choice only affects later delegations; it does not change the current session model',
        'menu.notAllowed': 'This route is no longer allowlisted; pick another one',
        'menu.outsideConfig': 'no longer in settings',
        'menu.selectionOff': 'Model selection is turned off in official settings; only the parent route can be inherited',
        'menu.selectionOff.hint': 'Settings → Plugins → Subagent → turn on allowed subagent models',
        'deepModel': 'Deep-thinking model',
        // [change 2026-11-27 deep row switchable] deep sub-menu strings
        'menu.deep.hint': 'Choose the deep-thinking model injected when delegating',
        'menu.deep.back.hint': 'Return to the main menu',
        'menu.deep.inherit': 'Inherit parent (unspecified)',
        'menu.deep.inheritHint': 'Remove this session\u2019s deep-thinking binding; no deep model is passed when delegating',
        'menu.deep.group': 'Deep-thinking models',
        'menu.deep.empty': 'Allowlist is empty; no deep-thinking model to pick',
        // [change 2026-12-06 W4-I7] deep sub-menu reasoning-effort drill-down (deepEffort only)
        'menu.deep.effort.back.hint': 'Return to the deep-thinking model list',
        // [change 2026-12-11 1.3.0-dev W4] concurrency-judgment session toggle row (main menu)
        'menu.group.flow': 'Concurrency judgment',
        'menu.flow.label': 'Concurrency gate',
        'menu.flow.on': 'On',
        'menu.flow.off': 'Off',
        'menu.flow.hint': 'Off: no scoring, card or dispatch gate; read-only panels unaffected',
        'notSet': 'Not set',
      },
    }

    // ═════════════════════════════════════════════════════════════════
    // ── [C] 扩展点：provider 注册表（window.__DSH_SUBAGENT_ROUTE_BADGE__）
    // ═════════════════════════════════════════════════════════════════
    /**
     * 全局 provider 注册表 —— 对外扩展点。
     *
     * 版本化：HMR/刷新后旧注册表可能还挂在 window 上，里面是旧版 provider
     * （旧的 tone 语义、旧的文案）。若直接复用，新版逻辑永远不生效。
     * 因此带 REGISTRY_VERSION，版本不一致就整体重建。
     */
    const REGISTRY_VERSION = 2
    const registry = (() => {
      const existing = window.__DSH_SUBAGENT_ROUTE_BADGE__
      if (existing !== undefined
        && typeof existing.register === 'function'
        && existing.version === REGISTRY_VERSION) {
        return existing
      }
      const providers = []
      const api = {
        version: REGISTRY_VERSION,
        providers,
        /**
         * 注册一个展示 provider。
         * @param {{id: string, order?: number, resolve: Function, sections?: Function}} provider
         * @returns {() => void} 注销函数
         */
        register(provider) {
          if (provider === null || typeof provider !== 'object') {
            throw new TypeError('subagent-route-badge: provider must be an object')
          }
          if (typeof provider.id !== 'string' || provider.id === '') {
            throw new TypeError('subagent-route-badge: provider.id must be a non-empty string')
          }
          if (typeof provider.resolve !== 'function') {
            throw new TypeError('subagent-route-badge: provider.resolve must be a function')
          }
          if (providers.some((entry) => entry.id === provider.id)) {
            throw new Error(`subagent-route-badge: provider "${provider.id}" is already registered`)
          }
          providers.push(provider)
          providers.sort((left, right) => (left.order ?? 100) - (right.order ?? 100))
          return () => {
            const index = providers.indexOf(provider)
            if (index >= 0) providers.splice(index, 1)
          }
        },
        /** 覆盖同 id 的 provider（用于 HMR 时替换自身实现）。 */
        replace(provider) {
          const index = providers.findIndex((entry) => entry.id === provider.id)
          if (index >= 0) providers.splice(index, 1)
          return api.register(provider)
        },
        /**
         * 读取最近一次诊断记录（配合 `dsh.subagentRouteBadge.debug = '1'` 使用）。
         *
         * 这让 diag 键有了真正的读取方 —— 之前它只写不读，属死键。
         * 控制台里执行：`__DSH_SUBAGENT_ROUTE_BADGE__.diagnostics()`
         * @returns {{ at: number, stage: string, detail?: unknown } | null}
         */
        diagnostics() {
          try {
            const raw = window.localStorage?.getItem(DIAG_KEY)
            return raw === null || raw === undefined ? null : JSON.parse(raw)
          } catch {
            return null
          }
        },
        /** 清除诊断记录。 */
        clearDiagnostics() {
          try {
            window.localStorage?.removeItem(DIAG_KEY)
          } catch {}
        },
      }
      window.__DSH_SUBAGENT_ROUTE_BADGE__ = api
      return api
    })()

    // ═════════════════════════════════════════════════════════════════
    // ── [D] 路由原语：身份键 / effort / 等价比较 / 序列化
    // ═════════════════════════════════════════════════════════════════
    /** 把 {provider, model} 渲染成一行文本（**不含 effort**，effort 另行拼接）。 */
    function routeText(route) {
      if (route === null || route === undefined) return undefined
      if (route.provider === undefined && route.model === undefined) return undefined
      return `${route.provider ?? '?'}/${route.model ?? '?'}`
    }

    /**
     * 路由身份键 —— **故意不含 effort**，用于「是不是同一条路由」的比较。
     *
     * 为什么不含 effort：官方白名单 `allowedModels` 只有 provider/model。
     * 若把 effort 混进键里，选了 `magpie/auto/x` + `max` 之后，
     * 这个键就再也匹配不上白名单里的 `magpie/auto/x`，徽标会误判成红色
     * （「该路由已不在白名单内」）。effort 单独比较（见 effortOf / supportedEffort）。
     */
    function routeKey(route) {
      const text = routeText(route)
      return text === undefined ? '' : text
    }

    /** 取出路由上的合法 effort（空串 / 非字符串一律视为「未选 effort」）。 */
    function effortOf(route) {
      if (route === null || route === undefined) return undefined
      const effort = route.reasoningEffort
      return typeof effort === 'string' && effort !== '' ? effort : undefined
    }

    /**
     * 两个路由是否指向同一选择（provider + model + effort 全部相同）。
     *
     * 用于设置桥接轮询的「过期检测」：tick 时若当前选择已不是本次 route，
     * 说明用户在等待期间改了选择，本定时器应立即放弃，绝不把旧值写回 Host。
     *
     * @param {object|null|undefined} left
     * @param {object|null|undefined} right
     * @returns {boolean}
     */
    function sameRoute(left, right) {
      return (left?.provider ?? '') === (right?.provider ?? '')
        && (left?.model ?? '') === (right?.model ?? '')
        && (effortOf(left) ?? '') === (effortOf(right) ?? '')
    }

    /**
     * /tier 命令写入的 Host sessions 条目 → 徽标可采纳的路由。
     *
     * Host 侧 settings namespace `subagent-route-badge` 的 sessions 表，除了本
     * 插件自己写的条目（provider/model/effort，**无** updatedBy 字段）外，还会被
     * /tier 命令写入 `updatedBy: 'tier-command'` 的条目——那是「命令已替本会话
     * 定好路由」的权威信号，徽标 UI 必须采纳（单向：Host → 本地）。
     *
     * 只有同时满足以下条件才认定为 tier 命令条目（返回路由对象）：
     *   - entry 是对象；
     *   - updatedBy === 'tier-command'；
     *   - provider 与 model 都是非空字符串。
     * effort 为非空字符串时带 reasoningEffort，否则省略（= 注入时不带 effort）。
     * 其余情况一律返回 undefined——不是 tier 命令条目，交由本地选择 / 继承逻辑，
     * 本插件自己写的条目（无 updatedBy）因此绝不会被当成外部命令覆盖用户选择。
     */
    function hostTierRouteOf(entry) {
      if (entry === null || typeof entry !== 'object') return undefined
      if (entry.updatedBy !== 'tier-command') return undefined
      const provider = entry.provider
      const model = entry.model
      if (typeof provider !== 'string' || provider === '') return undefined
      if (typeof model !== 'string' || model === '') return undefined
      const effort = entry.effort
      return {
        provider,
        model,
        ...(typeof effort === 'string' && effort !== '' ? { reasoningEffort: effort } : {}),
      }
    }

    /**
     * 选中项 → localStorage 文本。
     *
     * 用 JSON 而不是 `provider/model/effort` 三段文本：model id 本身可能含 `/`
     * （官方就有 `auto/deepseek-flash`、`zhipu/glm-5.3-flash`），
     * 三段文本无法可靠地切出 effort。JSON 无歧义，且天然支持可选字段。
     */
    function serializeSelection(route) {
      const key = routeKey(route)
      if (key === '') return ''
      const payload = { provider: route.provider ?? '', model: route.model ?? '' }
      const effort = effortOf(route)
      if (effort !== undefined) payload.reasoningEffort = effort
      return JSON.stringify(payload)
    }

    /**
     * localStorage 文本 → 选中项。
     *
     * 兼容旧格式：老版本写的是两段文本 `provider/model`（provider 不含 `/`，
     * 所以按第一个 `/` 切分是安全的），读到时 effort 为 undefined。
     */
    function parseStoredRoute(text) {
      if (typeof text !== 'string' || text === '') return undefined
      const trimmed = text.trim()
      if (trimmed === '') return undefined

      if (trimmed.startsWith('{')) {
        let value
        try {
          value = JSON.parse(trimmed)
        } catch {
          return undefined
        }
        if (value === null || typeof value !== 'object') return undefined
        const provider = typeof value.provider === 'string' ? value.provider : undefined
        const model = typeof value.model === 'string' ? value.model : undefined
        if (provider === undefined || model === undefined) return undefined
        if (provider === '' || model === '') return undefined
        const effort = typeof value.reasoningEffort === 'string' && value.reasoningEffort !== ''
          ? value.reasoningEffort
          : undefined
        return {
          provider,
          model,
          ...(effort === undefined ? {} : { reasoningEffort: effort }),
        }
      }

      // 旧格式：两段文本 `provider/model`
      const index = trimmed.indexOf('/')
      if (index <= 0 || index === trimmed.length - 1) return undefined
      return { provider: trimmed.slice(0, index), model: trimmed.slice(index + 1) }
    }

    /**
     * 用户选中的子代理路由（localStorage 持久化 + 同步到 Host）。
     *
     * 这是本插件唯一的持久状态，与官方配置完全分离：
     * 官方负责「哪些路由被授权」（白名单），本插件负责「这次用哪一个」。
     *
     * 同步到 Host 的通道：写 settings namespace `subagent-route-badge`，
     * 供 dsh-team-preflight 的 check_subagent_selection 读取。
     * 这样「模型能看到用户在界面上选了什么」，才能真正把选择传给委派。
     *
     * ── X13（会话化）：选择按会话独立且持久 ──
     *
     * 官方主模型是每会话独立的，而旧版把选中路由存在插件全局 settings
     * （平铺 provider/model/effort 三键）里，导致所有对话共享同一个选中路由。
     * 现在两层存储都改成按会话分桶：
     *   - localStorage：每会话一个键 `${STORAGE_KEY}:${sessionId}`，
     *     徽标显示本会话自己的选择；
     *   - Host settings：ns=subagent-route-badge 的 `sessions` 键存 JSON 会话表
     *     `{ [sessionId]: { provider, model, effort } }`（单键存表——settings 的
     *     volatile path 是静态 schema 声明，`provider@sessionId` 这类动态键走不通），
     *     dsh-team-preflight 按当前会话 id 取条目。
     *   - 「继承父代理」= 删除本会话条目（写回不含它）。
     *
     * ── 过渡兼容（读路径）──
     *
     * 本会话还没有自己的键时，回退读旧全局键：升级前用户的全局选择在
     * 首次新写之前对所有会话照常显示（与 Host 端旧三键回退一致，显示与注入
     * 两侧不会分叉）。任一会话的首次新写会移除旧全局键、并把 Host 端旧三键
     * 清成空串哨兵，此后从未选择过的会话统一回到「继承」。
     *
     * @param {(sessionId: string|undefined, readSession: Function) => (route: object|undefined) => void} makeSyncToHost
     *   按会话创建 Host 同步闭包；readSession 重读本会话存储（重试期间
     *   用它判断用户是否改了**本会话**的选择）。
     */
    // ═════════════════════════════════════════════════════════════════
    // ── [E] 选择存储：localStorage（每会话一键）
    // ═════════════════════════════════════════════════════════════════
    function createSelectionStore(makeSyncToHost) {
      /** 已创建的会话句柄：useSyncExternalStore 要求 read/subscribe 引用稳定。 */
      const handles = new Map()

      const forSession = (sessionId) => {
        // 会话 id 拿不到（undefined / 空串 / 非字符串）→ '' 句柄，
        // 存储退回旧全局键：这是遗留全局语义的唯一存续场景。
        const id = typeof sessionId === 'string' && sessionId !== '' ? sessionId : ''
        const existing = handles.get(id)
        if (existing !== undefined) return existing

        const storageKey = id === '' ? STORAGE_KEY : `${STORAGE_KEY}:${id}`
        const listeners = new Set()
        let cached
        let cachedRaw

        const read = () => {
          let raw
          try {
            raw = window.localStorage?.getItem(storageKey) ?? ''
            // 过渡兼容：本会话键不存在 → 回退旧全局键（见函数头注释）。
            // 首次新写会移除旧全局键，因此「继承」点击不会被旧值顶回来。
            if (raw === '' && storageKey !== STORAGE_KEY) {
              raw = window.localStorage?.getItem(STORAGE_KEY) ?? ''
            }
          } catch {
            raw = ''
          }
          if (raw === cachedRaw) return cached
          cachedRaw = raw
          cached = raw === '' ? null : parseStoredRoute(raw) ?? null
          return cached
        }

        const syncToHost = makeSyncToHost(id === '' ? undefined : id, read)

        const write = (route) => {
          const text = serializeSelection(route)
          try {
            if (text === '') window.localStorage?.removeItem(storageKey)
            else window.localStorage?.setItem(storageKey, text)
            // 过渡兼容：任一会话的首次新写让旧全局选择退役（见函数头注释）。
            if (storageKey !== STORAGE_KEY) window.localStorage?.removeItem(STORAGE_KEY)
          } catch {}
          cachedRaw = undefined
          cached = undefined
          // 同步到 Host：失败不影响本地选择，但必须留下线索 ——
          // 这是「界面选择能否到达 Host」的唯一通道，静默失败会让徽标看起来正常、
          // 实际委派却不生效，排查成本极高。
          try {
            syncToHost?.(route)
          } catch (error) {
            try {
              console.warn('[subagent-route-badge] host sync threw:', error?.message ?? error, {
                route: serializeSelection(route),
              })
            } catch {}
          }
          for (const listener of listeners) {
            try { listener() } catch {}
          }
        }

        /**
         * 外部改了同一个存储键（另一个标签页）→ 缓存失效 + 通知本页订阅者。
         *
         * 由 watchStorage() 的 storage 事件驱动（W7-011 / P3-1）。缓存必须一起
         * 清掉，否则 read() 会因「原文本没变」继续返回旧对象。
         */
        const invalidate = () => {
          cachedRaw = undefined
          cached = undefined
          for (const listener of listeners) {
            try { listener() } catch {}
          }
        }

        const handle = {
          read,
          write,
          invalidate,
          subscribe: (listener) => {
            listeners.add(listener)
            return () => { listeners.delete(listener) }
          },
        }
        handles.set(id, handle)
        return handle
      }

      /**
       * 跨标签页选择同步（W7-011 / P3-1）。
       *
       * 早先全文件 0 处 storage 监听：两个标签页各自读自己的缓存，A 页改了
       * 选择，B 页徽标一直显示旧值（直到刷新）。这里注册**一个** storage 监听，
       * 命中 STORAGE_KEY 或任一 STORAGE_KEY:sessionId 时让对应句柄失效并通知
       * 已挂载的订阅者。
       *
       * 返回 disposer（由 apply 的 ctx.effect 持有，插件卸载即解绑）。
       * window / 事件 API 缺失（非浏览器环境、测试替身）时静默降级为 no-op。
       */
      const watchStorage = () => {
        if (typeof window === 'undefined') return () => {}
        if (typeof window.addEventListener !== 'function') return () => {}
        const onStorage = (event) => {
          try {
            const key = event?.key
            if (typeof key !== 'string') return
            for (const [id, handle] of handles) {
              const storageKey = id === '' ? STORAGE_KEY : STORAGE_KEY + ':' + id
              if (key !== storageKey && key !== STORAGE_KEY) continue
              handle.invalidate()
            }
          } catch {}
        }
        try {
          window.addEventListener('storage', onStorage)
        } catch {
          return () => {}
        }
        return () => {
          try {
            window.removeEventListener?.('storage', onStorage)
          } catch {}
        }
      }

      return { forSession, watchStorage }
    }

    // ═════════════════════════════════════════════════════════════════
    // ── [F] Host 桥接写入：合并 / 单次写入 / 重试状态机 / 绑定器
    // ═════════════════════════════════════════════════════════════════
    /**
     * 会话表读-改-写：当前表 → 合并本会话条目 → 序列化。
     *
     * - 表为脏值（非法 JSON / 非对象 / 数组）→ 当作空表重建，绝不让
     *   一份坏数据把写入通道整个堵死；
     * - 「继承父代理」（route === undefined）→ 只删本会话条目，
     *   其他会话的条目原样保留；
     * - 重选的会话先删后加：键移到表尾，让淘汰「第一个 key」删掉的
     *   恰好是**最久未更新**的会话（纯插入序会把刚重选的旧会话误淘汰）。
     * - 上限 SESSIONS_CAP（64）条：超出删最旧。JSON 对象保持插入序
     *   （ES2015+），第一个 key 即最旧条目。条目键是 sessionId 字符串
     *   （DSH 会话 id 形如 session-xxx / uuid，非纯数字，不会触发
     *   整数键的数值排序例外）。
     */
    function mergeSelectionIntoSessions(raw, sessionId, route) {
      const parsed = parseSessions(raw)
      const table = parsed === undefined ? {} : parsed
      if (sessionId !== undefined) {
        // 【变更 2026-11-27 档位配置】保留本会话既有条目里本插件不认识的
        // 字段（02 的 /tier 档位绑定写 deepProvider/deepModel/deepEffort、
        // standard*/cheap* 同理）。先取旧值再重插（键仍移到表尾，保持
        // 「最旧条目在前」的淘汰序），展开保留扩展字段后覆盖三键。
        const prev = { ...(entryOf(table[sessionId]) ?? {}) }
        delete table[sessionId]
        if (route !== undefined) {
          table[sessionId] = {
            ...prev,
            provider: route.provider ?? '',
            model: route.model ?? '',
            // effort 空串 = 模型默认（同旧三键语义）
            effort: effortOf(route) ?? '',
          }
          // updatedBy 是 02 /tier 命令的写入标记：留在本插件自己写的条目上
          // 会让 hostTierRouteOf 把用户手选误判成命令条目（采纳环）。tier 是
          // 02 的档位对象，本插件不消费也不转发。deep* 等扩展字段原样保留。
          delete table[sessionId].updatedBy
          delete table[sessionId].tier
        } else {
          // ── W1-F-01：选「继承」不得连带清掉档位绑定 ──
          //
          // 早先这里是无条件 delete table[sessionId]，只有 route !== undefined
          // 才重建，于是「继承」把整条条目（含 02 的 deepProvider/deepModel/
          // deepEffort、standard*/cheap*）一起删掉——与上面 2199-2202 的
          // 注释承诺正好相反，属于正常操作即可触发的数据丢失。
          //
          // 现在只清本插件的路由三键与 02 的命令标记，扩展字段原样保留；
          // 条目清空后才真正删除（不留空对象）。
          delete prev.provider
          delete prev.model
          delete prev.effort
          delete prev.updatedBy
          delete prev.tier
          if (Object.keys(prev).length > 0) table[sessionId] = prev
        }
      }
    return JSON.stringify(trimSessions(table))
  }

    /**
     * 单次写入执行器（[F] 区 / W1-F-07：从同步闭包内提取）。
     *
     * 负责「读当前表 → 组 ops → 写一次」，并记录失败类别；重试 / 超时 / 预算
     * 归 createRetryWriter 管。attemptSeq 保证只有最新 attempt 才能改写失败类别
     * 与诊断（FIX15 / C2）。
     *
     * @param {object} deps
     * @param {Function} deps.configFormsOf 读官方 configForms 服务
     * @param {Function} deps.diagnose      诊断输出
     * @param {string|undefined} deps.sessionId 会话 id（undefined = 遗留降级路径）
     * @param {object|undefined} deps.route      本次选择（undefined = 继承）
     * @returns {{
     *   write: () => Promise<boolean>,
     *   invalidateAttempt: () => void,
     *   markTransport: () => void,
     *   getFailure: () => string|undefined,
     * }}
     */
    function createSessionWriter(deps) {
      const { configFormsOf, diagnose, sessionId, route } = deps

      /** 最近一次写入失败的类别；重试耗尽时据此决定是否硬告警。 */
      let lastFailure

      /** 每次 write 的序号：只有最新 attempt 才允许改写共享的 lastFailure / 诊断。 */
      let attemptSeq = 0

      /**
       * 读 Host 当前 sessions 值。
       *
       * 读的是桥接表单的 getSnapshot（与 Settings 界面同一路径）。两种
       * 「读不到」必须严格区分（W1-F-12）：
       *   - 返回 **''**：表确实还不存在 / 值为空（首次写入）→ 可以按空表新建；
       *   - 返回 **undefined**：快照本身不可读（configForms 未就绪、抛错、
       *     value 缺失）→ **绝不按空表重建**。否则用户一次选择就会用
       *     「只有本会话」的空表整表覆盖 Host 上其他会话的条目。
       * 调用方（buildOps）收到 undefined 即放弃本次写入，交给重试。
       */
      const readSessionsValue = () => {
        try {
          const value = configFormsOf()?.get?.(BRIDGE_NS)?.getSnapshot?.()?.value
          if (value === null || value === undefined) return undefined
          const raw = value.sessions
          if (raw === null || raw === undefined) return ''
          return typeof raw === 'string' ? raw : ''
        } catch {
          return undefined
        }
      }

      // 合并规则见 [F] mergeSelectionIntoSessions 的文档（此处只做委托）。
      const mergeSessions = (raw) => mergeSelectionIntoSessions(raw, sessionId, route)

      /**
       * 组装本次写入的 ops。**每次写入前重新组**（写前重读）：
       * 另一个会话可能在我们重试的间隙写了同一张表，沿用陈旧 ops 会把
       * 它的条目整个覆盖掉。重读-重算后竞态窗口缩小到单次 mutate 内。
       */
      const buildOps = () => {
        // 遗留降级（拿不到会话 id）：旧全局语义，真实路由进旧三键。
        if (sessionId === undefined) {
          return [
            { op: 'set', path: ['provider'], value: route?.provider ?? '' },
            { op: 'set', path: ['model'], value: route?.model ?? '' },
            { op: 'set', path: ['effort'], value: effortOf(route) ?? '' },
          ]
        }
        // X13 正常路径：旧三键恒写空串哨兵（继承语义），真实数据只进会话表。
        // 注：这个字面量块是跨插件契约（test-contract.mjs §C3）的抽取点，
        // 四个 path 与 02 读取的 found.value?.* 必须一一对应，改名前先看契约。
        //
        // W1-F-12：快照不可读（undefined）时放弃本次写入 —— 绝不把「读不到」
        // 当成「表为空」。
        const current = readSessionsValue()
        if (current === undefined) return undefined
        const ops = [
          { op: 'set', path: ['provider'], value: '' },
          { op: 'set', path: ['model'], value: '' },
          { op: 'set', path: ['effort'], value: '' },
          { op: 'set', path: ['sessions'], value: mergeSessions(current) },
        ]
        return ops
      }

      /**
       * 走官方 configForms 通道（与 Settings 界面同一路径）。
       * 契约：mutate(ops, expectedRevision?) → Promise<boolean>
       *   true  = Host 接受
       *   false = Host 拒绝（已内部恢复读取）
       * 见 dsh-client-ui-settings/src/client/config-form-types.ts:46-55。
       *
       * 2026-11-21 审查 P1-3：早先这里调用 mutate 后**立刻** return true，
       * 于是 false（Host 拒绝）被当成成功，重试逻辑永不启动，本地与 Host
       * 永久分叉且默认静默。现在必须等 Promise 兑现，只有 true 才算成功。
       *
       * @returns {Promise<boolean>} 真实写入结果
       */
      const write = async () => {
        // FIX15（C2）：每次写带序号。底层 mutate 不可取消，旧 attempt 迟到的
        // resolve 绝不能改写当前 attempt 的 lastFailure / 诊断（否则会吞掉
        // 超时分支写下的 transport，耗尽告警随之静默）。
        const myAttempt = ++attemptSeq
        const isCurrent = () => myAttempt === attemptSeq
        let form
        try {
          form = configFormsOf()?.get?.(BRIDGE_NS)
        } catch (error) {
          if (isCurrent()) {
            lastFailure = 'get-threw'
            diagnose('get-threw', { message: error?.message ?? String(error) })
          }
          return false
        }
        if (form === undefined || typeof form.mutate !== 'function') {
          if (isCurrent()) {
            lastFailure = 'no-form'
            diagnose('no-form', { hasConfigForms: configFormsOf() !== undefined })
          }
          return false
        }
        // X13：ops 在**每次 attempt 开头**重算（写前重读），绝不缓存复用——
        // 重试间隙其他会话可能写过同一张会话表。
        //
        // W1-F-12：快照不可读 → buildOps 返回 undefined，本 attempt 直接失败
        // （交给重试），绝不按空表重建覆盖别人的条目。
        const ops = buildOps()
        if (ops === undefined) {
          if (isCurrent()) {
            lastFailure = 'snapshot-unreadable'
            diagnose('snapshot-unreadable', { namespace: BRIDGE_NS })
          }
          return false
        }
        if (isCurrent()) diagnose('attempt', { namespace: BRIDGE_NS, ops })
        try {
          const accepted = await form.mutate(ops)
          if (isCurrent()) {
            lastFailure = accepted === true ? undefined : 'rejected'
            diagnose(accepted === true ? 'ok' : 'rejected', { accepted })
          }
          return accepted === true
        } catch (error) {
          // 官方契约：传输失败走 rejection（而不是 resolve(false)）。
          if (isCurrent()) {
            lastFailure = 'transport'
            diagnose('transport-error', { message: error?.message ?? String(error) })
          }
          return false
        }
      }

      return {
        write,
        invalidateAttempt: () => { attemptSeq += 1 },
        markTransport: () => { lastFailure = 'transport' },
        getFailure: () => lastFailure,
      }
    }

    /**
     * 重试状态机（[F] 区 / W1-F-07：从同步闭包内提取）。
     *
     * 定时器句柄是**本闭包私有**的（不共享外层变量），且每次重试前先确认
     * 「用户当前选择仍是本次 route」——否则说明期间选了别的路由，
     * 本定时器应立即自清，绝不把过期路由写回 Host。
     *
     * 超时 / 预算 / 间隔 / 次数上限都取自**模块级常量**（WRITE_TIMEOUT_MS、
     * RETRY_BUDGET_MS、RETRY_INTERVAL_MS、MAX_WRITE_TRIES，见 [A] 常量区）：
     * W1-F-02 要求深度绑定写入与选择写入走同一套纪律，两处各写一份常量
     * 迟早会漂移。
     *
     * @param {object} deps
     * @param {object} deps.writer           createSessionWriter 的返回
     * @param {Function} deps.readSession    读本会话 localStorage 选择
     * @param {object|undefined} deps.route  本次选择
     * @param {Function} deps.isDisposed     插件是否已卸载
     * @param {Function} deps.diagnose       诊断输出
     * @param {Function} deps.configFormsOf  读官方 configForms 服务
     * @param {Set} deps.activeTimers        活跃 interval 集合
     * @param {Set} deps.activeTimeouts      活跃 timeout 集合
     * @returns {{ start: () => void }}
     */
    function createRetryWriter(deps) {
      const {
        writer, readSession, route, isDisposed, diagnose, configFormsOf, activeTimers, activeTimeouts,
      } = deps

      /**
       * 本次同步的起始时刻：首次写入也计入预算。
       * Host 挂死时第一次 3s 超时后预算即耗尽，总墙钟约 3s；
       * 否则 30 × 100ms ≈ 3s。两个上限谁先到谁结束。
       */
      const retryStartedAt = Date.now()

      // 定时器句柄是**本闭包私有**的（不共享外层变量），且每次重试前先确认
      // 「用户当前选择仍是本次 route」——否则说明期间选了别的路由，
      // 本定时器应立即自清，绝不把过期路由写回 Host。
      //
      // P1-3 修复后，重试不再只服务「configForms 晚到」：mutate 明确拒绝
      // （false）或传输失败（rejection）也走这条失败路径，而不是被当成成功。
      let tries = 0
      let inFlight = false
      // 当前重试定时器（本闭包私有）；由 startRetry 创建，统一由 stopTimer 清理。
      let timer

      const stopTimer = () => {
        if (timer === undefined) return
        clearInterval(timer)
        activeTimers.delete(timer)
        timer = undefined
      }

      /**
       * 带单次超时的写入：Host bridge 挂死时 mutate 可能返回**永不 settle**
       * 的 Promise。若直接 await，inFlight 会永远为 true，重试 tick 全部在
       * 第一行 return —— 既走不到「用户改选自清」，也永远到不了 30 次上限。
       *
       * 超时按 transport 失败处理（与 mutate rejection 同一类别）。成功 /
       * 失败 / 超时三条路径都必须 clearTimeout：否则悬挂的 timer 会拖住
       * Node 进程，浏览器里也会白留一个句柄。
       *
       * @returns {Promise<boolean>} 真实写入结果（超时视为 false）
       */
      const writeWithTimeout = () => new Promise((resolve) => {
        let settled = false
        let timeoutId
        const finish = (accepted) => {
          if (settled) return
          settled = true
          clearTimeout(timeoutId)
          activeTimeouts.delete(timeoutId)
          resolve(accepted)
        }
        timeoutId = setTimeout(() => {
          // 超时即让本 attempt 退役：底层 mutate 不可取消，它之后再 resolve
          // 也不能把超时写入的 transport 覆盖掉（否则耗尽告警会被吞）。
          writer.invalidateAttempt()
          writer.markTransport()
          diagnose('transport-timeout', { timeoutMs: WRITE_TIMEOUT_MS })
          finish(false)
        }, WRITE_TIMEOUT_MS)
        activeTimeouts.add(timeoutId)
        // write() 内部已 catch 全部错误；这里只兜底，避免未处理 rejection。
        writer.write().then(finish, (error) => {
          if (settled === false) {
            writer.markTransport()
            diagnose('rejected', { message: error?.message ?? String(error) })
          }
          finish(false)
        })
      })

      const reportExhausted = () => {
        stopTimer()
        diagnose('never-available', {
          tries,
          failure: writer.getFailure(),
          hasConfigForms: configFormsOf() !== undefined,
        })
        // ── W1-F-09：所有失败类别都要留线索 ──
        //
        // diagnose 默认静默（要开 debug 开关），用户与 team-preflight 会
        // 永久分叉却毫无线索。早先只对 rejected / transport warn，
        // no-form / get-threw（Host settings namespace 未装配、configForms
        // 读抛错）完全静默：badge 看起来正常、localStorage 有值，但 Host
        // 永远读不到，02 实际按「继承」委派，用户毫无感知。
        //
        // 现在统一 warn 一次（不依赖 debug 开关），并按类别补充线索。
        try {
          const missing = writer.getFailure() === 'no-form' || writer.getFailure() === 'get-threw'
            ? ' the settings bridge "subagent-route-badge" was unavailable (is the plugin host half active?);'
            : ''
          console.warn(
            `[subagent-route-badge] Host did not accept the subagent route after ${tries} attempts (${writer.getFailure() ?? 'unknown'});`
            + missing
            + ' the badge and team-preflight may disagree until the next successful write.',
            { route: serializeSelection(route) },
          )
        } catch {}
      }

      const startRetry = () => {
        // 插件已卸载 → 不再新增 interval（异步晚到的 .then 可能在卸载之后）
        if (isDisposed()) return
        const ownTimer = setInterval(() => {
          // 总预算先于其它检查：Host 挂死时每个 attempt 会占满 WRITE_TIMEOUT_MS，
          // 只靠 30 次上限会把墙钟拖到约 90s；预算耗尽必须立即收手。
          if (Date.now() - retryStartedAt >= RETRY_BUDGET_MS) {
            stopTimer()
            reportExhausted()
            return
          }
          // 用户在等待期间又选了别的路由 → 放弃本次重试。
          // 这个检查必须放在 inFlight 之前：若 Host 写入挂死（永不 settle），
          // inFlight 会长期为 true；先查路由才能保证改选后旧 interval 立即自清。
          // X13：读**本会话**的存储（readSession）——另一个会话改选不该
          // 误杀本会话的重试，反之亦然。
          const current = readSession()
          if (!sameRoute(current, route)) {
            clearInterval(ownTimer)
            activeTimers.delete(ownTimer)
            timer = undefined
            return
          }
          // 上一次异步写入还没回来 → 本 tick 不叠加第二次 mutate
          if (inFlight) return
          inFlight = true
          writeWithTimeout().then((accepted) => {
            inFlight = false
            if (accepted) {
              stopTimer()
              return
            }
            tries += 1
            if (tries >= MAX_WRITE_TRIES) reportExhausted()
          }, (error) => {
            // write() 内部已 catch 全部错误，这里只做兜底，避免未处理 rejection。
            inFlight = false
            tries += 1
            writer.markTransport()
            diagnose('rejected', { message: error?.message ?? String(error) })
            if (tries >= MAX_WRITE_TRIES) reportExhausted()
          })
        }, RETRY_INTERVAL_MS)
        timer = ownTimer
        activeTimers.add(ownTimer)
      }

      /**
       * 首次同步：成功即结束；失败（拒绝 / 服务未到 / 抛错 / 单次超时）
       * 进入重试。首次写入与重试共享 3000ms 总预算和 30 次上限，谁先到谁结束：
       * 正常路径 30 × 100ms ≈ 3s；Host 挂死时 1 次 3s 超时后预算即耗尽。
       * 旧实现把「已调用」当成功，因此永远走不到这里。
       */
      const start = () => {
        writeWithTimeout().then((accepted) => {
          if (accepted) return
          startRetry()
        }, (error) => {
          writer.markTransport()
          diagnose('rejected', { message: error?.message ?? String(error) })
          startRetry()
        })
      }

      return { start }
    }

    /**
     * Host 桥接同步闭包（[F] 区 / W1-F-07：从 apply 内整体搬迁，逻辑逐字保留）。
     *
     * 这是「选择 → Host settings sessions 表」的唯一写入链路，由三个零件拼成：
     *   - createSessionWriter：读-改-写一次（含失败类别记录）；
     *   - createRetryWriter：超时 / 预算 / 次数上限 / 过期自清；
     *   - 本函数：按 deal 参数把两者接起来并触发首次同步。
     *
     * @param {object} deps
     * @param {Function} deps.configFormsOf 读官方 configForms 服务（可选服务，静默降级）
     * @param {Function} deps.diagnose      诊断输出（受 debug 开关控制）
     * @param {Set} deps.activeTimers       活跃 interval 集合（卸载时统一清理）
     * @param {Set} deps.activeTimeouts     活跃 timeout 集合（卸载时统一清理）
     * @param {Function} deps.isDisposed    插件是否已卸载
     * @returns {(sessionId: string|undefined, readSession: Function) => (route: object|undefined) => void}
     */
    function createHostSyncBinder(deps) {
      const { configFormsOf, diagnose, activeTimers, activeTimeouts, isDisposed } = deps
      return (sessionId, readSession) => (route) => {
        const writer = createSessionWriter({ configFormsOf, diagnose, sessionId, route })
        const retry = createRetryWriter({
          writer,
          readSession,
          route,
          isDisposed,
          diagnose,
          configFormsOf,
          activeTimers,
          activeTimeouts,
        })
        retry.start()
      }
    }


    /**
     * Host 只读探针 + 深度思考写入（[F] 区 / W1-F-07：从 apply 内整体搬迁）。
     *
     * 七个成员（W4 新增 writeDeepEffort）全部只经由官方可选服务 configForms
     * 读写 Host settings，任何缺失 / 抛错 / 脏值都静默降级为 undefined
     * （invariant：绝不打断渲染）。搬迁只把作用域依赖经 deps 显式传入，
     * 逻辑与注释逐字保留。
     *
     * @param {object} deps
     * @param {Function} deps.configFormsOf 读官方 configForms 服务
     * @param {Function} deps.diagnose      诊断输出
     * @param {Set} deps.activeTimeouts     活跃 timeout 集合（统一清理）
     * @param {Function} deps.isDisposed    插件是否已卸载
     */
    function createHostProbes(deps) {
      const { configFormsOf, diagnose, activeTimeouts, isDisposed } = deps
      // P2-4/P2-3 启动对账所需的两个只读探针（见 shell 组件里的对账 effect）：
      //   - readHostSession(sessionId)：读 Host 侧 sessions 表里本会话的条目；
      //   - hasOwnSelection(sessionId)：localStorage 里本会话是否有**自己的**键
      //     （升级过渡期只存在旧全局键的会话不主动写，避免提前退役全局键）。
      const readHostSession = (sessionId) => {
        try {
          const value = configFormsOf()?.get?.(BRIDGE_NS)?.getSnapshot?.()?.value
          const raw = value?.sessions
          if (typeof raw !== 'string' || raw === '') return undefined
          // W1-F-22：sessions 解析统一走 parseSessions/entryOf，不再四处各写一份
          const table = parseSessions(raw)
          if (table === undefined) return undefined
          const entry = entryOf(table[sessionId])
          if (entry === undefined) return undefined
          return entry
        } catch {
          return undefined
        }
      }
      // /tier 档位绑定（02 的 /tier 编辑档位模型写入）→ 只读展示形状。
      //
      // 与 hostTierRouteOf 不同：这里**不要求 updatedBy**，因为档位绑定条目
      // 的扩展字段（deepProvider/deepModel/deepEffort；standard*/cheap* 同理）
      // 会叠加在本插件自己写的条目上（mergeSessions 保留未知字段），不存在
      // 「命令专属标记」。每个字段独立校验：非字符串一律视为未设置（undefined），
      // 缺失 / 脏值都不抛错——这是只读展示，任何异常都不允许打断徽标渲染。
      // deepEffort 与 effort 同语义：空串 / 非字符串 = 模型默认（不带）。
      const readTierBindings = (sessionId) => {
        try {
          if (typeof sessionId !== 'string' || sessionId === '') return undefined
          const entry = readHostSession(sessionId)
          if (entry === undefined) return undefined
          const provider = entry.deepProvider
          const model = entry.deepModel
          if (typeof provider !== 'string' || provider === '') return undefined
          if (typeof model !== 'string' || model === '') return undefined
          const deepEffort = entry.deepEffort
          return {
            provider,
            model,
            ...(typeof deepEffort === 'string' && deepEffort !== '' ? { reasoningEffort: deepEffort } : {}),
          }
        } catch {
          return undefined
        }
      }
      // 【变更 2026-11-27 深度行可切换】深度思考模型选择 → Host 桥接表。
      //
      // route === undefined（继承）时从本会话条目里删除 deepProvider/deepModel/
      // deepEffort 三个字段；route 有值时写空串哨兵语义（deepEffort 空串 =
      // 模型默认，同 02 写法）。表为脏值（非法 JSON / 非对象 / 数组）→ 当作
      // 空表重建，不让坏数据堵死写入通道。
      //
      // ── W1-F-02：必须 await mutate 的真实结果，并走统一链路 ──
      //
      // 早先这里是「一次性单发」：form.mutate(...) 之后**立刻** return true，
      // false（Host 拒绝）与 rejection（传输失败）全被忽略——try/catch 只能
      // 捕同步 throw，捕不到 Promise rejection（还会产生 unhandledRejection），
      // 用户以为切了深度模型其实没写进去。同时它直接 table[sessionId] = entry，
      // 绕过 SESSIONS_CAP=64 的容量上限。
      //
      // 现在改 async：buildOps 负责统一容量裁剪（trimSessions）+ 读-改-写，
      // writeSessionsTable 负责 await / 单次超时 / 同一预算与间隔重试。
      // 只有 Host 接受（mutate === true）才返回 true；失败返回 false，并且
      // warn 一次（UI 侧无返回值消费，至少让控制台与排障有线索）。
      const writeDeepBinding = async (sessionId, route) => {
        if (typeof sessionId !== 'string' || sessionId === '') return false
        const readTable = (form) => {
          const value = form?.getSnapshot?.()?.value
          if (value === null || value === undefined) return undefined
          const raw = value.sessions
          if (raw === null || raw === undefined) return {}
          return parseSessions(typeof raw === 'string' ? raw : '') ?? {}
        }
        const buildOps = () => {
          let form
          try {
            form = configFormsOf()?.get?.(BRIDGE_NS)
          } catch {
            return undefined
          }
          if (form === null || typeof form !== 'object' || typeof form.mutate !== 'function') return undefined
          const current = readTable(form)
          // 快照不可读 → 放弃本次写入（绝不按空表覆盖别人的条目，同 W1-F-12）
          if (current === undefined) return undefined
          const table = current
          const entry = { ...(entryOf(table[sessionId]) ?? {}) }
          // 与 mergeSessions 一致的淘汰序：先删后插，键移到表尾
          delete table[sessionId]
          if (route !== undefined) {
            // W1-F-11：重选**同一模型**且没给 effort 时保留既有 deepEffort，
            // 不再把已配置的 'high' 之类静默清成空串（= 模型默认）。
            const sameModel = entry.deepProvider === (route.provider ?? '')
              && entry.deepModel === (route.model ?? '')
            const previousEffort = typeof entry.deepEffort === 'string' ? entry.deepEffort : ''
            entry.deepProvider = route.provider ?? ''
            entry.deepModel = route.model ?? ''
            entry.deepEffort = effortOf(route) ?? (sameModel ? previousEffort : '')
          } else {
            delete entry.deepProvider
            delete entry.deepModel
            delete entry.deepEffort
          }
          table[sessionId] = entry
          // W1-F-02：容量上限对所有写入生效
          return [{ op: 'set', path: ['sessions'], value: JSON.stringify(trimSessions(table)) }]
        }
        const accepted = await writeSessionsTable({
          formOf: () => configFormsOf()?.get?.(BRIDGE_NS),
          buildOps,
          shouldStop: () => isDisposed(),
          trackTimeout: (id) => activeTimeouts.add(id),
          untrackTimeout: (id) => activeTimeouts.delete(id),
          diagnose,
        })
        if (!accepted) {
          try {
            console.warn(
              '[subagent-route-badge] deep-thinking binding was not accepted by the Host;'
              + ' the menu row may stay stale until the next successful write.',
              { sessionId },
            )
          } catch {}
        }
        return accepted
      }
      // 【变更 2026-12-06 W4-I7】深度思考「推理等级」下钻的写入通道。
      //
      // 只改本会话条目的 deepEffort 一个字段：deepProvider/deepModel 归「深度
      // 思考模型」子菜单负责，这里绝不触碰（也不拿 UI 侧可能过期的路由去覆盖）。
      // 读-改-写与 writeDeepBinding 同款：buildOps 统一容量裁剪 + 保留条目里
      // 既有未知字段，写入走 writeSessionsTable（await 真实结果 + 重试）。
      //
      // 语义与 02 的 effort 一致：空串 = 模型默认（委派时不传 reasoning_effort）；
      // undefined / 非字符串一律按空串处理。条目没有深度模型绑定时没有可写的
      // 等级（不凭空造条目），返回 false。
      const writeDeepEffort = async (sessionId, effort) => {
        if (typeof sessionId !== 'string' || sessionId === '') return false
        const readTable = (form) => {
          const value = form?.getSnapshot?.()?.value
          if (value === null || value === undefined) return undefined
          const raw = value.sessions
          if (raw === null || raw === undefined) return {}
          return parseSessions(typeof raw === 'string' ? raw : '') ?? {}
        }
        const buildOps = () => {
          let form
          try {
            form = configFormsOf()?.get?.(BRIDGE_NS)
          } catch {
            return undefined
          }
          if (form === null || typeof form !== 'object' || typeof form.mutate !== 'function') return undefined
          const current = readTable(form)
          // 快照不可读 → 放弃本次写入（绝不按空表覆盖别人的条目，同 W1-F-12）
          if (current === undefined) return undefined
          const table = current
          const existing = entryOf(table[sessionId])
          if (existing === undefined) return undefined
          const provider = existing.deepProvider
          const model = existing.deepModel
          if (typeof provider !== 'string' || provider === '') return undefined
          if (typeof model !== 'string' || model === '') return undefined
          const entry = { ...existing }
          // 与 mergeSessions 一致的淘汰序：先删后插，键移到表尾
          delete table[sessionId]
          entry.deepEffort = typeof effort === 'string' ? effort : ''
          table[sessionId] = entry
          // W1-F-02：容量上限对所有写入生效
          return [{ op: 'set', path: ['sessions'], value: JSON.stringify(trimSessions(table)) }]
        }
        const accepted = await writeSessionsTable({
          formOf: () => configFormsOf()?.get?.(BRIDGE_NS),
          buildOps,
          shouldStop: () => isDisposed(),
          trackTimeout: (id) => activeTimeouts.add(id),
          untrackTimeout: (id) => activeTimeouts.delete(id),
          diagnose,
        })
        if (!accepted) {
          try {
            console.warn(
              '[subagent-route-badge] deep-thinking effort was not accepted by the Host;'
              + ' the menu row may stay stale until the next successful write.',
              { sessionId },
            )
          } catch {}
        }
        return accepted
      }
      // 【变更 2026-12-11 1.3.0-dev W4】并发判断会话级开关的写入通道。
      //
      // 与 writeDeepBinding 逐字同结构（读-改-写 + writeSessionsTable 统一
      // 链路）：只改本会话条目的 dispatchFlow 一个字段，条目里既有的
      // provider/model/effort/deep*/standard*/cheap*/tier 等字段原样保留，
      // 其它会话条目一个不碰；delete 后重插把本会话键移到表尾；trimSessions
      // 统一容量裁剪；只有 Host 接受（mutate === true）才返回 true，失败
      // warn 一次（UI 侧不消费返回值，至少让控制台与排障有线索）。
      //
      // 与 deep 绑定不同的两点（有意为之）：
      //   · 本开关没有「删除恢复默认」分支——显式 off 就是用户表态，
      //     写 'off' 而不是删字段（删掉会被读取层当成「缺失 → 默认关」，
      //     语义虽然同为关，但把用户的选择退化成「没设置过」，回执与
      //     排障都无法区分）；
      //   · 只接受严格布尔 true 写 'on'，其余一律写 'off'（fail-safe 方向
      //     与读取层一致：读不准/写不确定时落到默认关，不制造额外干预）。
      //
      // 快照不可读（configForms 未就绪 / getSnapshot 抛错）→ buildOps 返回
      // undefined → 放弃写入（绝不按空表覆盖别人的条目，同 W1-F-12）。
      const writeFlowToggle = async (sessionId, enabled) => {
        if (typeof sessionId !== 'string' || sessionId === '') return false
        const readTable = (form) => {
          const value = form?.getSnapshot?.()?.value
          if (value === null || value === undefined) return undefined
          const raw = value.sessions
          if (raw === null || raw === undefined) return {}
          return parseSessions(typeof raw === 'string' ? raw : '') ?? {}
        }
        const buildOps = () => {
          let form
          try {
            form = configFormsOf()?.get?.(BRIDGE_NS)
          } catch {
            return undefined
          }
          if (form === null || typeof form !== 'object' || typeof form.mutate !== 'function') return undefined
          const current = readTable(form)
          // 快照不可读 → 放弃本次写入（绝不按空表覆盖别人的条目，同 W1-F-12）
          if (current === undefined) return undefined
          const table = current
          const entry = { ...(entryOf(table[sessionId]) ?? {}) }
          // 与 mergeSessions 一致的淘汰序：先删后插，键移到表尾
          delete table[sessionId]
          entry.dispatchFlow = enabled === true ? 'on' : 'off'
          table[sessionId] = entry
          // W1-F-02：容量上限对所有写入生效
          return [{ op: 'set', path: ['sessions'], value: JSON.stringify(trimSessions(table)) }]
        }
        const accepted = await writeSessionsTable({
          formOf: () => configFormsOf()?.get?.(BRIDGE_NS),
          buildOps,
          shouldStop: () => isDisposed(),
          trackTimeout: (id) => activeTimeouts.add(id),
          untrackTimeout: (id) => activeTimeouts.delete(id),
          diagnose,
        })
        if (!accepted) {
          try {
            console.warn(
              '[subagent-route-badge] concurrency-judgment toggle was not accepted by the Host;'
              + ' the menu row may stay stale until the next successful write.',
              { sessionId },
            )
          } catch {}
        }
        return accepted
      }
      const hasOwnSelection = (sessionId) => {
        try {
          return window.localStorage?.getItem(`${STORAGE_KEY}:${sessionId}`) != null
        } catch {
          return false
        }
      }
      // 桥接表单是否可用：对账前必须确认能读 Host，否则（configForms 缺失或
      // 桥接 namespace 未注册）readHostSession 恒为 undefined，会把「读不到」
      // 误当成「Host 缺失」而反复空写。无桥接时不尝试对账（本就无法同步）。
      const hasBridge = () => {
        try {
          return configFormsOf()?.get?.(BRIDGE_NS) !== undefined
        } catch {
          return false
        }
      }
      // /tier 命令采纳所需的第三个探针：桥接表单本体（供徽标 effect 订阅）。
      // 槽位组件在 apply 作用域之外（makeSlotComponent 是模块级函数），拿不到
      // configFormsOf，因此和 readHostSession / hasBridge 一样经 stores 转交；
      // 组件侧再配 has getSnapshot/subscribe 的形状校验，服务残缺也静默降级。
      const bridgeFormOf = () => {
        try {
          return configFormsOf()?.get?.(BRIDGE_NS)
        } catch {
          return undefined
        }
      }
      return {
        readHostSession,
        readTierBindings,
        writeDeepBinding,
        // 【变更 2026-12-06 W4-I7】深度思考推理等级只改 deepEffort
        writeDeepEffort,
        // 【变更 2026-12-11 1.3.0-dev W4】并发判断会话级开关只改 dispatchFlow
        writeFlowToggle,
        hasOwnSelection,
        hasBridge,
        bridgeFormOf,
      }
    }

    /**
     * 桥接服务就绪纪元（W1-F-07：[F] 区，从 apply 内搬迁）。
     *
     * configForms 的可选注入是**晚到**的；组件用 useSyncExternalStore 订阅本
     * 纪元并放进三个 effect 的依赖，服务到达 / 销毁时 bump 一次，让已挂载的
     * effect 重建订阅。逻辑与注释逐字保留。
     */
    function createBridgeEpoch() {
      // ── W1-F-03：桥接服务就绪纪元 ──
      //
      // configForms 的可选注入是**晚到**的（cordis 在 _reload 的微任务里执行
      // 回调）。早先 adopt / deep 两个 effect 的依赖里没有「桥接是否就绪」，
      // 注释承诺的「服务晚到 → 外壳重渲染 → effect 重建订阅」在 React 语义下
      // 并不成立（依赖不变就不重跑），于是 /tier 采纳与 deep 绑定展示要等到
      // 换会话 / 重挂才恢复。
      //
      // 现在把「桥接就绪」做成可订阅纪元：inject 回调到达 / 销毁时 bump 一次，
      // 组件用 useSyncExternalStore 读它并放进三个 effect 的依赖。
      let bridgeEpochValue = 0
      const bridgeEpochListeners = new Set()
      const bridgeEpoch = {
        read: () => bridgeEpochValue,
        subscribe: (listener) => {
          bridgeEpochListeners.add(listener)
          return () => { bridgeEpochListeners.delete(listener) }
        },
        bump: () => {
          bridgeEpochValue += 1
          for (const listener of [...bridgeEpochListeners]) {
            try { listener() } catch {}
          }
        },
      }
      return bridgeEpoch
    }

    // ═════════════════════════════════════════════════════════════════
    // ── [G] 白名单存储：官方配置读取 + 恒定外层壳（晚到自愈）
    // ═════════════════════════════════════════════════════════════════
    /**
     * 白名单订阅器。
     *
     * @param configForms - 已注入的 configForms 服务（来自 ctx.inject 的 scope）
     *
     * getSnapshot 必须返回引用稳定的值（useSyncExternalStore 要求），
     * 因此按内容键缓存：内容不变就返回同一个数组。
     */
    function createAllowlistStore(configForms) {
      const scope = (() => {
        try {
          return configForms?.get?.(SELECTION_NS)
        } catch {
          return undefined
        }
      })()

      /** 内容键缓存：内容不变就返回同一个数组（useSyncExternalStore 要求）。 */
      let cached
      let cacheKey

      /**
       * 官方 `SubagentModelSelectionConfig.current()` 的语义：
       *   allowedModels = enabled ? allowedModels : undefined
       * 即开关关闭时 Host 根本不发会话策略事件，白名单一条都不生效。
       * 所以 `enabled === false` 必须视为「没有白名单」，而不是「白名单为空」——
       * 后者会把用户引向错误操作（去添加模型），而真正该做的是打开开关。
       * `enabled` 缺失或 true 时保持原有行为（兼容旧快照）。
       */
      const allowlistOf = (value) => {
        if (value === null || value === undefined) return undefined
        if (!Array.isArray(value.allowedModels)) return undefined
        if (value.enabled === false) return []
        // ── W1-F-04：按条容错，绝不「一条脏路由 = 整份白名单消失」──
        //
        // 早先是裸 map(route => route.provider)：数组里混入一个 null 就抛
        // TypeError，被外层 catch 吞掉后 read() 返回 undefined，用户**已配置的
        // 全部路由**都从菜单里消失（徽标显示「白名单为空」）。缓存键（下方 read）
        // 是按内容算的，坏值还会被缓存持续命中，故障比单次失败更持久。
        //
        // 现在坏条目单独跳过、好条目照常返回；对象条目即使缺 model 也保留
        // （与既有「部分字段」行为一致，缺失值原样是 undefined）。
        const routes = []
        for (const route of value.allowedModels) {
          try {
            if (route === null || typeof route !== 'object') continue
            routes.push({ provider: route.provider, model: route.model })
          } catch {
            // getter 抛错等异常：只损失这一条
          }
        }
        return routes
      }

      const read = () => {
        try {
          const value = scope?.getSnapshot?.()?.value
          if (value === null || value === undefined) return undefined
          if (!Array.isArray(value.allowedModels)) return undefined
          // enabled 也进入缓存键：开关切换时即使列表内容不变，也要给
          // useSyncExternalStore 一个新引用，否则界面会停在旧的「开关状态」。
          const key = (value.enabled === false ? '0' : '1') + '\u0000' + value.allowedModels
            .map((route) => `${route?.provider ?? ''}\u0000${route?.model ?? ''}`)
            .join('\u0001')
          if (key === cacheKey) return cached
          cacheKey = key
          cached = allowlistOf(value)
          return cached
        } catch {
          return undefined
        }
      }

      /**
       * 官方「允许子代理选择模型」开关状态。
       * false = 明确关闭；true = 打开；undefined = 配置服务不可用/未知。
       * 与 read() 分开暴露：read() 只回答「有哪些可选路由」，
       * 而「为什么没有」需要 UI 区别对待（开关关闭 ≠ 白名单为空）。
       */
      const enabled = () => {
        try {
          const value = scope?.getSnapshot?.()?.value
          if (value === null || value === undefined) return undefined
          if (value.enabled === false) return false
          if (value.enabled === true) return true
          return undefined
        } catch {
          return undefined
        }
      }
      const subscribe = (onChange) => {
        if (typeof scope?.subscribe !== 'function') return () => {}
        try {
          const unsubscribe = scope.subscribe(() => { onChange() })
          return typeof unsubscribe === 'function' ? unsubscribe : () => {}
        } catch {
          return () => {}
        }
      }

      /**
       * 主动通知订阅者重读。
       *
       * 2026-11-18 审查 P2-6：`ctx.inject(['configForms'], ...)` 晚到时只替换
       * 了外层 `allowlist` 变量，**不触发重渲染**。而 `useSyncExternalStore`
       * 仍订阅着旧的 emptyAllowlist（status='unavailable'），
       * 于是徽标会一直停在「无法读取白名单」，直到任意无关状态变化才恢复。
       *
       * 现在 inject 回调里显式调用 notify()，与 catalog 的 refresh() 对称。
       */
      // 注（W1-F-15）：内层 store 不再自带 localListeners/notify —— 那是
      // 死代码（外层 allowlistStore 有自己的 listeners 集合，见 apply 内
      // 「稳定的外层白名单 store」）。内层只负责委托服务。

      /** 配置是否就绪（用于区分「加载中」与「真的为空」）。 */
      const status = () => {
        try {
          return scope?.getSnapshot?.()?.status
        } catch {
          return undefined
        }
      }

      return {
        read,
        enabled,
        subscribe,
        status,
      }
    }

    /**
     * 白名单外层壳 —— 恒定不换的对象，内层 store 可替换
     * （[G] 区 / W1-F-07：从 apply 内整体搬迁，逻辑与注释逐字保留）。
     *
     * 为什么需要外层：configForms 服务**晚到**（或重挂/重连替换）时，inject 回调在
     * cordis 的 _reload() 微任务里异步执行（fiber.ts:681-691 首行 await Promise.resolve()）。
     * 此时徽标早已挂载，useSyncExternalStore 订阅登记在**旧的** emptyAllowlist
     * （subscribe 为 no-op）上。若直接换内层再 notify()，遍历的是**新 store** 的
     * 空 localListeners，永远触达不到旧订阅者。外层壳把监听器集合保存在自己身上，
     * setInner 时 resubscribe + notify，才能真正触达已挂载订阅。
     *
     * @returns {{ store: object, setInner: (inner: object|undefined) => void }}
     */
    function createAllowlistBridge() {
      // 白名单服务晚到也能工作：空实现兜底，服务到达后替换。
      //
      // 兜底的 status 必须是 'unavailable' 而不是 'loading'：
      // 'loading' 表示「还在读、稍后会好」，而这里代表「服务根本不在」。
      // 若用 'loading'，用户禁用 @deepseek-ai/dsh-client-ui-settings 后
      // 菜单会**永久**停在「正在读取白名单…」，永远走不到错误提示。
      const emptyAllowlist = {
        read: () => undefined,
        enabled: () => undefined,
        subscribe: () => () => {},
        status: () => 'unavailable',
      }
      // ── P2-1 修复：稳定的外层白名单 store ──
      //
      // configForms 服务**晚到**（或重挂/重连替换）时，inject 回调在
      // cordis 的 `_reload()` 微任务里异步执行（fiber.ts:681-691 首行
      // `await Promise.resolve()`）。此时徽标早已挂载，useSyncExternalStore
      // 订阅登记在**旧的** emptyAllowlist（subscribe 为 no-op）上。
      // 旧实现直接 `allowlist = createAllowlistStore(...)` 再 `notify()`——
      // notify 遍历的是**新 store** 的空 localListeners，永远触达不到旧订阅者，
      // 「晚到自愈」实为空谈（审计已核实补丁无效）。
      //
      // 现在引入一个恒定不换的外层对象：组件始终订阅/读取它，它把读写委托给
      // 内层（可替换）store，并把监听器集合保存在**外层**。替换内层后
      // resubscribe + notify 会真正触达已挂载订阅，无需等下一次无关重渲染。

      const allowlistListeners = new Set()
      const allowlistInnerUnsubs = new Map()
      let allowlistInner = emptyAllowlist
      const resubscribeAllowlist = () => {
        for (const listener of [...allowlistListeners]) {
          try { allowlistInnerUnsubs.get(listener)?.() } catch {}
          let un = () => {}
          try { un = allowlistInner.subscribe(listener) } catch {}
          allowlistInnerUnsubs.set(listener, un)
        }
      }
      const allowlistStore = {
        read: () => allowlistInner.read(),
        enabled: () => allowlistInner.enabled(),
        status: () => allowlistInner.status(),
        subscribe: (onChange) => {
          allowlistListeners.add(onChange)
          let un = () => {}
          try { un = allowlistInner.subscribe(onChange) } catch {}
          allowlistInnerUnsubs.set(onChange, un)
          return () => {
            allowlistListeners.delete(onChange)
            try { allowlistInnerUnsubs.get(onChange)?.() } catch {}
            allowlistInnerUnsubs.delete(onChange)
          }
        },
        notify: () => {
          for (const listener of allowlistListeners) {
            try { listener() } catch {}
          }
        },
      }
      /**
       * 换内层 store（服务到达 / 重挂 / 销毁）：迁移监听器并通知重读。
       * undefined = 回到空实现（服务销毁）。
       */
      const setInner = (inner) => {
        allowlistInner = inner === undefined ? emptyAllowlist : inner
        resubscribeAllowlist()
        try { allowlistStore.notify() } catch {}
      }
      return { store: allowlistStore, setInner }
    }

    // ═════════════════════════════════════════════════════════════════
    // ── [H] 模型目录索引：reasoning / 显示名 / 能力判定（只读）
    // ═════════════════════════════════════════════════════════════════
    /** 模型目录索引键（provider 与 model 之间用 NUL 分隔，不会与 id 里的字符冲突）。 */
    function reasoningKey(provider, model) {
      return `${provider}\u0000${model}`
    }

    /**
     * 官方模型目录 groups → 「provider\0model → reasoning 元数据」索引。
     *
     * 只保留**确实支持思考**的模型：没有 `reasoning` 字段、或 efforts 为空的
     * 模型不进索引。索引里查不到 = 不显示 effort 分组。
     *
     * 返回 Map 而不是数组：查询是 O(1)，且引用按快照缓存后天然稳定。
     */
    function buildReasoningIndex(groups) {
      if (!Array.isArray(groups)) return undefined
      const index = new Map()
      for (const group of groups) {
        const provider = group?.id
        if (typeof provider !== 'string' || provider === '') continue
        if (!Array.isArray(group.models)) continue
        for (const model of group.models) {
          const id = model?.id
          if (typeof id !== 'string' || id === '') continue
          const reasoning = model.reasoning
          if (reasoning === null || typeof reasoning !== 'object') continue
          if (!Array.isArray(reasoning.efforts)) continue
          const efforts = []
          for (const effort of reasoning.efforts) {
            if (effort === null || typeof effort !== 'object') continue
            if (typeof effort.id !== 'string' || effort.id === '') continue
            efforts.push({
              id: effort.id,
              name: typeof effort.name === 'string' && effort.name !== '' ? effort.name : effort.id,
              description: typeof effort.description === 'string' ? effort.description : undefined,
            })
          }
          if (efforts.length === 0) continue
          index.set(reasoningKey(provider, id), {
            efforts,
            defaultEffort: typeof reasoning.defaultEffort === 'string' && reasoning.defaultEffort !== ''
              ? reasoning.defaultEffort
              : undefined,
          })
        }
      }
      return index
    }

    /**
     * 官方模型目录 groups → 「provider\0model → 显示名」索引。
     *
     * 与 buildReasoningIndex 不同：**收录全部模型**，不论是否支持思考。
     * 只用于展示官方设置里的 group.name / model.name；name 缺失或空串时
     * 一律回退到对应 id，绝不显示空字符串。
     *
     * 返回 Map 而不是数组：查询是 O(1)，且引用按快照缓存后天然稳定。
     */
    function buildNameIndex(groups) {
      if (!Array.isArray(groups)) return undefined
      const index = new Map()
      for (const group of groups) {
        const provider = group?.id
        if (typeof provider !== 'string' || provider === '') continue
        if (!Array.isArray(group.models)) continue
        const providerName = typeof group.name === 'string' && group.name !== '' ? group.name : provider
        for (const model of group.models) {
          const id = model?.id
          if (typeof id !== 'string' || id === '') continue
          index.set(reasoningKey(provider, id), {
            providerName,
            modelName: typeof model.name === 'string' && model.name !== '' ? model.name : id,
          })
        }
      }
      return index
    }

    /** 从索引里取某条路由的 reasoning 元数据；查不到返回 undefined。 */
    function reasoningOf(index, route) {
      if (index === undefined || index === null) return undefined
      if (typeof index.get !== 'function') return undefined
      if (route === null || route === undefined) return undefined
      const { provider, model } = route
      if (typeof provider !== 'string' || provider === '') return undefined
      if (typeof model !== 'string' || model === '') return undefined
      try {
        return index.get(reasoningKey(provider, model))
      } catch {
        return undefined
      }
    }

    /** 从名字索引里取某条路由的显示名；查不到返回 undefined。 */
    function nameOf(index, route) {
      if (index === undefined || index === null) return undefined
      if (typeof index.get !== 'function') return undefined
      if (route === null || route === undefined) return undefined
      const { provider, model } = route
      if (typeof provider !== 'string' || provider === '') return undefined
      if (typeof model !== 'string' || model === '') return undefined
      try {
        return index.get(reasoningKey(provider, model))
      } catch {
        return undefined
      }
    }

    /**
     * 选中的 effort **经过校验**后才返回。
     *
     * 安全边界：只有当该 effort 确实出现在该模型的官方 efforts 列表里时才算数。
     * 目录缺失、模型不支持思考、模型已从目录消失、effort 不在列表里——
     * 一律返回 undefined，即「不注入 effort」（只传 provider + model）。
     * 这样切模型/换目录后不会残留一个非法值。
     */
    function supportedEffort(index, route) {
      const effort = effortOf(route)
      if (effort === undefined) return undefined
      const reasoning = reasoningOf(index, route)
      if (reasoning === undefined) return undefined
      if (!Array.isArray(reasoning.efforts)) return undefined
      return reasoning.efforts.some((entry) => entry.id === effort) ? effort : undefined
    }

    /**
     * 官方模型目录订阅器 —— **只读**，用来拿每个模型的 reasoning 元数据。
     *
     * 数据来源（官方 ModelDirectoryResolver / ModelCatalogDirectory）：
     *   ctx.modelDirectories.directoryFor(sessionId).store.getSnapshot().groups
     *     → group.id === provider && model.id === model
     *     → model.reasoning.efforts
     *
     * 三条硬约束：
     *   1. 绝不调用 `.select()` —— 那会切换主模型。
     *   2. 服务晚到（ctx.inject 异步）必须自愈：内部按需重新解析目录，
     *      refresh() 时通知订阅者重渲染。
     *   3. 任何异常都降级为「没有 reasoning 数据」，绝不抛给渲染层。
     *
     * getSnapshot 必须引用稳定（useSyncExternalStore 要求）：索引按快照对象
     * 身份缓存，快照不变就返回同一个 Map。
     */
    function createCatalogStore(getModelDirectories) {
      // P3-3 修复：按会话缓存的句柄用 **WeakRef** 持有，避免永久强引用
      // 官方 ModelDirectory 及其订阅（官方用 WeakMapWithValues 弱引用管理目录，
      // 插件若强引用句柄就绕过了它的回收路径）。句柄本身在组件仍在使用时被
      // useSyncExternalStore / effect 依赖强引用，不会被提前回收；组件卸载后
      // 交由 GC 回收。同时在 refresh() 里顺手清理已被回收的键，防止 Map 只增不减。
      const sessions = new Map()

      /** 尽力解析会话目录；服务缺失/会话无 scope 时返回 undefined（不抛）。 */
      const resolveDirectory = (sessionId) => {
        let service
        try {
          service = getModelDirectories()
        } catch {
          service = undefined
        }
        if (service === undefined || service === null) return undefined
        if (typeof service.directoryFor !== 'function') return undefined
        try {
          const directory = service.directoryFor(sessionId)
          if (directory === undefined || directory === null) return undefined
          if (typeof directory.store?.getSnapshot !== 'function') return undefined
          return directory
        } catch {
          // 例如 addressed subagent 会话：官方会抛错，这里静默降级
          return undefined
        }
      }

      const forSession = (sessionId) => {
        const cacheKey = String(sessionId)
        const existing = sessions.get(cacheKey)?.deref?.()
        if (existing !== undefined) return existing

        const listeners = new Set()
        let directory
        let boundDirectory
        let detach
        // 目录快照 → 展示数据缓存。reasoning 索引只收支持思考的模型，
        // name 索引收全部模型；两者随同一个快照对象一起重建，保证引用稳定。
        let catalogCache
        let catalogSnapshot

        const notify = () => {
          for (const listener of listeners) {
            try {
              listener()
            } catch {}
          }
        }

        /** 订阅当前目录；只在目录对象真的换了时重新绑定，避免重复订阅。 */
        const bind = () => {
          if (boundDirectory === directory) return
          try {
            detach?.()
          } catch {}
          detach = undefined
          boundDirectory = directory
          if (directory === undefined) return
          try {
            detach = directory.store.subscribe(() => { notify() })
          } catch {
            detach = undefined
          }
        }

        /**
         * 服务晚到/重连后重新解析目录；目录变了就丢弃索引缓存。
         *
         * **不在这里订阅**：read() 会在渲染期被 useSyncExternalStore 调用，
         * 订阅只发生在 subscribe() / refresh() 里，避免渲染期产生副作用。
         */
        const currentDirectory = () => {
          const next = resolveDirectory(sessionId)
          if (next !== directory) {
            directory = next
            catalogCache = undefined
            catalogSnapshot = undefined
          }
          return directory
        }

        const read = () => {
          const active = currentDirectory()
          if (active === undefined) return undefined
          let snapshot
          try {
            snapshot = active.store.getSnapshot()
          } catch {
            return undefined
          }
          if (snapshot === null || snapshot === undefined) return undefined
          if (snapshot === catalogSnapshot) return catalogCache
          catalogSnapshot = snapshot
          catalogCache = {
            reasoningIndex: buildReasoningIndex(snapshot.groups),
            nameIndex: buildNameIndex(snapshot.groups),
          }
          return catalogCache
        }

        /**
         * 订阅当前目录。
         *
         * W1-F-05 / W7-011：早先退订只做 listeners.delete，**最后一个订阅者
         * 离开时不 detach()**，于是组件卸载后目录仍被订阅（测试曾把该缺陷
         * 钉成期望）。现在显式引用计数：最后一个监听器退订即解绑并清空
         * boundDirectory，下次订阅重新绑定；反复挂载/卸载不再累积闭包。
         */
        const subscribe = (onChange) => {
          listeners.add(onChange)
          // 订阅是唯一绑定目录的时机；服务此前缺失的话，这里再试一次
          currentDirectory()
          bind()
          let active = true
          return () => {
            if (!active) return
            active = false
            listeners.delete(onChange)
            if (listeners.size > 0) return
            try {
              detach?.()
            } catch {}
            detach = undefined
            // 允许下次 subscribe() 重新绑定同一目录
            boundDirectory = undefined
          }
        }

        /** 触发一次目录加载（官方共享 catalog，一次 Host 代只真正拉一次）。 */
        const load = () => {
          const active = currentDirectory()
          if (active === undefined) return
          try {
            const result = active.load?.()
            if (result !== null && result !== undefined && typeof result.catch === 'function') {
              result.catch((error) => {
                // 目录加载失败只影响「思考强度」列表的可见性，不影响路由选择，
                // 但静默会让人误以为模型不支持 reasoning。
                try {
                  console.warn('[subagent-route-badge] model catalog load failed:', error?.message ?? error)
                } catch {}
              })
            }
          } catch (error) {
            try {
              console.warn('[subagent-route-badge] model catalog load threw:', error?.message ?? error)
            } catch {}
          }
        }

        /**
         * 服务注入/销毁后重新解析目录、重新绑定并通知订阅者。
         *
         * W1-F-25：这里**也要尝试 load()** —— 目录服务晚到时若其它消费者从未
         * 加载过这份共享 catalog，早先只有挂载 effect 会 load，refresh 后
         * reasoning / 模型名可能永远为空。load() 官方幂等（同一 Host 代只真正
         * 拉一次），重复调用无副作用。
         */
        const refresh = () => {
          currentDirectory()
          bind()
          load()
          notify()
        }

        // 注（W1-F-15）：句柄不再暴露 status()——全文件 0 消费方（死字段）。
        const handle = { read, subscribe, load }
        handle.refresh = refresh
        sessions.set(cacheKey, typeof WeakRef === 'function' ? new WeakRef(handle) : { deref: () => handle })
        return handle
      }

      /** 服务注入/销毁时调用：让所有已挂载会话重新解析目录并重渲染。 */
      const refresh = () => {
        for (const [key, ref] of sessions) {
          const handle = ref?.deref?.()
          if (handle === undefined) {
            // 会话句柄已被 GC 回收 → 顺手清掉失效键，Map 不再只增不减。
            sessions.delete(key)
            continue
          }
          handle.refresh()
        }
      }

      return { forSession, refresh }
    }

    // ═════════════════════════════════════════════════════════════════
    // ── [I] 默认 provider：徽标文案、颜色与可用性判据
    // ═════════════════════════════════════════════════════════════════
    /**
     * 状态点颜色。语义只有两种：
     *   on  = 已连接（有可用的子代理路由）→ 绿
     *   off = 未连接（没有可用路由）      → 红
     *
     * 注意：不要用 `var(--x, fallback)` 这种带 fallback 的写法判断——
     * 如果 CSS 变量不存在，浏览器会静默回退到 fallback，看起来"生效了"
     * 但颜色不对。这里直接给出具体色值，确保任何主题下都可见。
     */
    function toneColor(tone) {
      if (tone === 'on' || tone === 'ok') return '#2e7d32'
      if (tone === 'off' || tone === 'warn' || tone === 'error') return '#d92d20'
      // 兜底：未知 tone 视为未连接，用红色，避免出现"无色/灰色"的第三种状态
      return '#d92d20'
    }

    /**
     * 默认 provider：展示「下一次委派将使用的子代理路由」。
     *
     * 圆点语义（用户要求的两态）：
     *   绿 = 已连接：子代理能按当前选择工作。
     *   红 = 未连接：当前选择无法工作（选中路由已不在白名单内）。
     *
     * 判据要精确（官方契约：委派时的**唯一**授权判据是会话冻结策略）：
     *   - 选「继承」→ 只要父代理路由已知就是绿（子代理会继承它，一定可用）
     *   - 选了某路由 → 以**本会话是否真授权**（usableHere）为唯一颜色依据：
     *       官方 assertAllowedModelSelection 只读会话策略（subagent/model-selection-policy），
     *       当前设置只影响「以后新建的会话」，从不参与委派校验。
     *     所以本会话可委派 → 绿，即使该路由已从设置移除、或官方开关已关闭。
     *   - inConfig / selectionOff 只用于**不可委派时的措辞**，不参与颜色，
     *     否则「明明能委派却显示红点」就是事实性错误（P2-3）。
     *
     * 之前把 routes.length > 0 也当成可用条件是错的：
     * 选了白名单外的路由时，白名单非空但仍不能用，应显示红。
     *
     * effort 不参与「是否可用」的判定：官方只按 provider/model 校验白名单，
     * 所以只要路由合法，即使 effort 被降级丢弃，委派依然能成功（绿）。
     */
    const defaultProvider = {
      id: 'core.route',
      order: 1000,
      resolve({ selectedRoute, selectedEffort, allowlist, allowlistEnabled, sessionRoutes, parentRoute, nameIndex, reasoningIndex, t }) {
        const routes = Array.isArray(allowlist) ? allowlist : []
        const selectedKey = routeKey(selectedRoute)
        const parentKey = routeKey(parentRoute)

        if (selectedKey === '') {
          // 继承模式：父代理路由已知即可用
          const usable = parentKey !== ''
          return {
            label: `${t('trigger.label')}: ${parentKey === '' ? t('trigger.none') : parentKey} · ${t('trigger.inherit')}`,
            detail: t('menu.inherit.hint'),
            tone: usable ? 'on' : 'off',
          }
        }

        // 官方「允许子代理选择模型」开关关闭 = 白名单整体不生效
        const selectionOff = allowlistEnabled === false
        // 在官方设置里 = 配置有效
        const inConfig = routes.some((route) => routeKey(route) === selectedKey)
        // 在本会话冻结策略里 = 现在就能委派。
        //
        // 官方 subagentModelSelectionPolicy() 的 JSDoc 原文是
        //   "undefined to restrict selection to the parent route"
        // 即 undefined 不是「无限制」，而是「只能继承父路由」。
        // 官方 assertAllowedModelSelection 在 policy === void 0 时放行
        //   provider === parentOptions.provider && model === parentOptions.model
        // 所以无策略时：显式选择 == 父路由仍可用（绿）；选别的路由才红。
        const usableHere = Array.isArray(sessionRoutes)
          ? sessionRoutes.some((route) => routeKey(route) === selectedKey)
          : (parentKey !== '' && selectedKey === parentKey)

        // 徽标主行：官方模型显示名（model.name），查不到时回退到 provider/model。
        // effort 不占主行；完整路由与 effort 放进 title，悬停即可看全。
        //
        // 【NEW-12】手动选择态也必须带「子代理模型:」前缀 —— 与继承态文案对齐。
        // 早先只有继承分支带前缀，手动态直接是裸模型名（例如
        // 「GLM 5.3 FlashX · routing group」），别人看不懂这个徽标在说什么。
        // title（完整路由 + effort + detail）与菜单行不变；aria 用 shortLabel
        // （裸名）保持原样，避免「子代理模型：子代理模型: …」重复前缀。
        const display = nameOf(nameIndex, selectedRoute)
        const shortLabel = display?.modelName ?? selectedKey
        const label = `${t('trigger.label')}: ${shortLabel}`
        const fullRoute = selectedEffort === undefined
          ? selectedKey
          : `${selectedKey} / effort=${selectedEffort}`

        // 存了 effort 但**目录明确剔除**了它 → 如实说明「会被降级」，而不是假装生效。
        // 只在目录已加载、且能查到该模型、其 efforts 列表确实不含此值时才判定「不支持」；
        // 目录缺失（reasoningIndex undefined）时无从判断，不谎称「不支持」。
        const storedEffort = effortOf(selectedRoute)
        const selectedReasoning = reasoningOf(reasoningIndex, selectedRoute)
        const dropped = storedEffort !== undefined && selectedEffort === undefined
          && selectedReasoning !== undefined
          && Array.isArray(selectedReasoning.efforts)
          && !selectedReasoning.efforts.some((entry) => entry.id === storedEffort)

        // 颜色只看「本会话真实授权」（usableHere）—— 这是官方委派时唯一的校验依据。
        // 本会话可委派就给绿，不再被「设置里有没有」「开关开没开」否决。
        //
        // 文案只在**不可委派**时解释原因，按用户能行动的顺序排列：
        //   ① 官方开关关着        → 去设置打开开关
        //   ② 设置里没有这条路由  → 去设置重新添加
        //   ③ 本会话未授权        → 需开新会话（会话策略在创建时冻结）
        // 开关关闭时白名单整体不生效（allowlist 已按 enabled 归零），
        // 因此必须让 selectionOff 先于 !inConfig，否则会把用户引向错误操作。
        const detail = usableHere
          ? (dropped ? t('menu.effort.unsupported') : undefined)
          : selectionOff
            ? t('menu.selectionOff')
            : !inConfig
              ? t('menu.notAllowed')
              : t('menu.sessionOnly')

        return {
          label,
          // 【NEW-12】shortLabel 只供 aria 使用：第三方 provider 未实现时回退 label
          // （与旧行为一致），默认 provider 则保持 aria 文案不变。
          shortLabel,
          title: detail === undefined ? fullRoute : `${fullRoute} · ${detail}`,
          detail,
          tone: usableHere ? 'on' : 'off',
        }
      },
    }

    // ═════════════════════════════════════════════════════════════════
    // ── [J] 视图组件：OptionRow / 菜单分区构建器 / RouteBadge
    // ═════════════════════════════════════════════════════════════════
    /** 单个菜单行。hover 底色用状态驱动，不直接改 DOM。 */
    function OptionRow(props) {
      const { label, hint, value, current, onActivate, indent, chevron, ...rest } = props
      const [hover, setHover] = React.useState(false)
      const background = hover ? 'var(--dsw-alias-interactive-bg-hover)' : 'transparent'
      const rowStyle = {
        ...optionStyle,
        background,
        // 二级行缩进：让「思考强度」视觉上属于上面的模型
        ...(indent === true ? { paddingLeft: EFFORT_INDENT } : {}),
      }
      const rightSlot = chevron === true
        ? h('span', {
            key: 'chevron',
            'aria-hidden': true,
            style: {
              display: 'inline-flex',
              alignItems: 'center',
              color: 'var(--dsw-alias-label-tertiary)',
              flex: '0 0 auto',
            },
          }, h(IconChevronRightOutlineRegular))
        : h('span', {
            key: 'check',
            style: {
              display: 'inline-flex',
              alignItems: 'center',
              color: 'var(--dsw-alias-label-caption)',
              flex: '0 0 auto',
            },
          }, current === true ? h(IconCheckOutlineRegular) : null)

      // ── 单行模式（对齐官方主模型 UI）：标签在左、当前值在右、箭头收尾 ──
      //   模型      magpie/auto/glm-5.3-flash  ›
      //   推理等级   Max                        ›
      if (value !== undefined) {
        return h('button', {
          type: 'button',
          style: rowStyle,
          title: rest.title ?? `${label}: ${value}`,
          role: rest.role,
          'aria-checked': rest['aria-checked'],
          onMouseEnter: () => setHover(true),
          onMouseLeave: () => setHover(false),
          onFocus: () => setHover(true),
          onBlur: () => setHover(false),
          onClick: onActivate,
        }, [
          h('span', {
            key: 'label',
            style: {
              color: 'var(--dsw-alias-label-secondary)',
              flex: '0 0 auto',
              whiteSpace: 'nowrap',
            },
          }, label),
          h('span', {
            key: 'value',
            style: {
              flex: 1,
              minWidth: 0,
              textAlign: 'right',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              color: 'var(--dsw-alias-label-tertiary)',
              marginLeft: '12px',
            },
          }, value),
          rightSlot,
        ])
      }

      return h('button', {
        type: 'button',
        style: rowStyle,
        title: rest.title ?? label,
        role: rest.role,
        'aria-checked': rest['aria-checked'],
        onMouseEnter: () => setHover(true),
        onMouseLeave: () => setHover(false),
        onFocus: () => setHover(true),
        onBlur: () => setHover(false),
        onClick: onActivate,
      }, [
        h('span', {
          key: 'copy',
          style: { display: 'flex', flex: 1, flexDirection: 'column', minWidth: 0 },
        }, [
          h('span', {
            key: 'name',
            style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
          }, label),
          hint === undefined || hint === ''
            ? null
            : h('span', {
                key: 'hint',
                style: {
                  color: 'var(--dsw-alias-label-caption)',
                  fontSize: '11px',
                  lineHeight: '14px',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                },
              }, hint),
        ]),
        rightSlot,
      ])
    }

    // ── 官方 TeamModeToggle 行 / Switch 原语的视觉复刻（【新增 2026-12-11 1.3.0-dev W7】）──
    //
    // 参数逐条取自宿主 app.asar 的 TeamModeToggle 行（CSS 类 _64OBAq_*）与 Switch
    // 原语（CSS 类 _switch_1ik0f_5 / _thumb_1ik0f_33）。本工位只改呈现层：行读的仍是
    // flowEnabled、点击仍调 onToggleFlow(!flowOn) 走 writeFlowToggle，状态层与写入通道
    // 零改动。
    //
    // 为什么不用 OptionRow 的文字值行：用户实测对比官方「启用智能体团队协作」行后判定
    // 文字值行不像开关。这里按官方行结构（左侧 label + 信息钮、右侧 Switch）整行复刻。
    //
    // 【变更 2026-12-11 1.3.0-dev W8】内边距与圆角改按本菜单 OptionRow 的节奏
    // （optionStyle：'6px 7px' / --dsw-radius-sm），不再照搬官方 TeamModeToggle 行的
    // '0 8px' / --dsw-radius-md——后者是官方面板语境，套进本徽标菜单会让开关行比相邻
    // 行更宽、更凸，行节奏脱节（用户拿官方截图对比后判定开关块偏大）。行高（34px）、
    // space-between、gap 16 仍按官方行口径保留。
    /** 官方 Switch 轨道的基础样式；选中 / 禁用差异在组件内用三元补足。 */
    const flowSwitchTrackStyle = {
      boxSizing: 'border-box',
      position: 'relative',
      flex: '0 0 auto',
      width: '36px',
      height: '20px',
      padding: '2px',
      border: 0,
      borderRadius: '999px',
      cursor: 'pointer',
    }
    /** 官方 Switch 圆点样式；checked 时的位移与配色在组件内用三元补足。 */
    const flowSwitchThumbStyle = {
      display: 'block',
      width: '16px',
      height: '16px',
      borderRadius: '50%',
      transition: 'transform .12s ease',
    }
    /**
     * 官方 TeamModeToggle 行的基础布局；hover 底色由状态驱动。
     *
     * 行高 34px、space-between、gap 16 对齐官方行；内边距与圆角跟随本菜单
     * OptionRow 的节奏（optionStyle：'6px 7px' / --dsw-radius-sm）。官方行的
     * '0 8px' / --dsw-radius-md 是面板语境，本菜单相邻行不是那个口径，照搬会让
     * 开关行在菜单里显得更宽更凸、行节奏脱节（W8 用户截图对比后的判定）。
     */
    const flowRowBaseStyle = {
      boxSizing: 'border-box',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '16px',
      width: '100%',
      minHeight: '34px',
      padding: '6px 7px',
      borderRadius: 'var(--dsw-radius-sm)',
      color: 'var(--dsw-alias-label-primary)',
      fontSize: '13px',
      lineHeight: '20px',
      textAlign: 'left',
      background: 'transparent',
    }

    /**
     * 官方 Switch 原语的复刻：纯函数组件、不新增 hook（B-04 契约）。
     *
     * DOM 与宿主同构：button[role="switch"][aria-checked] + 内部 span 圆点。
     * 官方 CSS 用 [aria-checked="true"] 属性选择器切换配色与位移；inline style 无法
     * 表达属性选择器，这里用 checked 三元实现同一效果（复刻手段，非官方实现）。
     * 官方还有 corner-shape: round（宿主新特性），border-radius 999px / 50% 已达成
     * 同视觉，故省略。
     *
     * onChange 不是函数时视为「没有写入通道」（外部直挂 RouteBadge），组件仍渲染，
     * 按官方 disabled 视觉降级（opacity .5 / cursor default），并置 disabled 属性。
     */
    function FlowSwitch(props) {
      const { checked, onChange, label, title } = props
      const disabled = typeof onChange !== 'function'
      const trackStyle = {
        ...flowSwitchTrackStyle,
        background: checked ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-border-l3)',
        ...(disabled ? { opacity: 0.5, cursor: 'default' } : {}),
      }
      const thumbStyle = {
        ...flowSwitchThumbStyle,
        background: checked
          ? 'var(--dsw-alias-label-primary-foreground)'
          : 'var(--dsw-alias-switch-thumb)',
        transform: checked ? 'translate(16px)' : 'none',
      }
      // 官方 Switch 的 focus-visible 有 outline（官方 token）。inline style 无法表达
      // 伪状态，这里在聚焦事件里按同一组 token 补 outline，失焦清掉；无法区分
      // focus-visible 与鼠标聚焦，按聚焦即显环处理（诚实降级）。
      const setFocusRing = (event, visible) => {
        const element = event?.currentTarget
        if (element === null || element === undefined) return
        if (visible) {
          element.style.outline = 'var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary))'
          element.style.outlineOffset = '2px'
        } else {
          element.style.outline = ''
          element.style.outlineOffset = ''
        }
      }
      return h('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': checked === true,
        'aria-label': label,
        title,
        disabled,
        style: trackStyle,
        onClick: disabled ? undefined : () => onChange(checked !== true),
        onFocus: (event) => setFocusRing(event, true),
        onBlur: (event) => setFocusRing(event, false),
      }, h('span', { key: 'thumb', 'aria-hidden': true, style: thumbStyle }))
    }

    /**
     * 并发判断开关行：官方 TeamModeToggle 行的整行复刻。
     *
     * 左侧 label + 信息钮，右侧 Switch；行高 / 间距 / hover 底色对齐官方行，
     * 内边距与圆角跟随本菜单 optionStyle 的节奏（见 flowRowBaseStyle 注释）。
     * hover 用 useState 驱动（先例是上面的 OptionRow；这里是新增组件，未给既有组件
     * 加 hook，符合 B-04）。官方行 hover 只在开关可操作时出现
     *（.row:has(.toggle:not(:disabled)):hover），这里用 writable 条件保持一致。
     *
     * 信息钮：官方用 Tooltip（side top / delayMs 300 / maxWidth 300）包住图标；
     * 本插件没有 Tooltip 原语，退化为 button 的 title 承载说明（诚实降级，不伪造弹层）。
     *
     * 写入通道与状态层零改动：flowOn 由上层读桥接快照传入，点击 Switch 调用
     * onChange → onToggleFlow(!flowOn)；回调不返回 Promise，行不阻塞 UI、菜单不关、
     * 视图不换（与旧 OptionRow 的 onActivate 行为逐字一致）。
     */
    function FlowToggleRow(props) {
      const { flowOn, onToggleFlow, t } = props
      const writable = typeof onToggleFlow === 'function'
      const [hover, setHover] = React.useState(false)
      const label = t('menu.flow.label')
      const hint = t('menu.flow.hint')
      const rowStyle = {
        ...flowRowBaseStyle,
        background: hover ? 'var(--dsw-alias-interactive-bg-hover)' : 'transparent',
      }
      // 官方行 hover 的前提是开关可操作；不可写时不给 hover 反馈，避免暗示可点。
      const hoverHandlers = writable
        ? {
            onMouseEnter: () => setHover(true),
            onMouseLeave: () => setHover(false),
            // 官方「行内 toggle focus-visible 时行背景同为 hover 色」。React 合成
            // focus 事件会冒泡，用行级 onFocus/onBlur 复刻；inline style 无法写
            // :has(:focus-visible)，此口径下信息钮聚焦也会点亮行，属诚实降级。
            onFocus: () => setHover(true),
            onBlur: () => setHover(false),
          }
        : {}
      return h('div', { style: rowStyle, ...hoverHandlers }, [
        h('span', {
          key: 'label',
          style: { display: 'inline-flex', alignItems: 'center', gap: '4px', minWidth: 0 },
        }, [
          h('span', {
            key: 'text',
            style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
          }, label),
          h('button', {
            key: 'info',
            type: 'button',
            // 官方 Tooltip 无对应原语，用原生 title 承载同一句说明（诚实降级）。
            title: hint,
            'aria-label': hint,
            style: {
              boxSizing: 'border-box',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '20px',
              height: '20px',
              padding: 0,
              border: 0,
              background: 'transparent',
              color: 'var(--dsw-alias-label-caption)',
              flex: '0 0 auto',
              zIndex: 1,
              cursor: 'pointer',
            },
          }, h(IconInfoOutlineRegular, { key: 'icon', size: 11, 'aria-hidden': true })),
        ]),
        h(FlowSwitch, {
          key: 'switch',
          checked: flowOn === true,
          // 不 return onToggleFlow 的 Promise：与旧行 onActivate 一样不等 await，
          // 行不阻塞 UI；快照订阅回读后自然刷新。
          onChange: writable
            ? (next) => { onToggleFlow(next === true) }
            : undefined,
          label,
          title: hint,
        }),
      ])
    }

    // ═════════════════════════════════════════════════════════════════
    // ── [K] 槽位外壳：SubagentRouteBadge（投影/选择/目录订阅 + 桥接同步）
    // ═════════════════════════════════════════════════════════════════
    /**
     * 徽标组件。
     *
     * props 来自 conversation.session.header.actions（scope=session）：
     *   sessionId、useProjection、useSession、useSessions、t
     */
    /**
     * 桥接同步三 effect（[K] 区 / W1-F-07：从 SubagentRouteBadge 内搬迁）。
     *
     * 三个 effect 的调用顺序与依赖数组逐字保留 —— hook 顺序必须稳定，
     * 因此本函数必须在组件顶层**无条件调用一次**（它本身不是组件）。
     *   1) P2-4 / P2-3 启动对账（本地选择 ↔ Host 条目，幂等）；
     *   2) /tier 命令 → 徽标单向采纳（Host sessions 表 → 本地选择）；
     *   3) /tier 档位绑定 → 展示（deepBinding，只读刷新）；
     *   4) 【变更 2026-12-11 1.3.0-dev W4】并发判断开关 → 展示
     *      （sessions[sessionId].dispatchFlow，'on' 视为开，其余按默认关）。
     *
     * @returns {{ deepBinding: object|undefined, flowEnabled: boolean }}
     *   桥接快照的复合读数：deep 绑定（未设置时 undefined）与并发判断
     *   开关（缺失 / 脏值 / 读不到一律 false = 默认关）。
     */
    function useHostBridgeSync({ stores, sessionId, bridgeEpoch, selectionHandle, reasoningIndex }) {
      // ── P2-4 / P2-3 启动对账（补「选择桥接无启动对账」与「effort 降级只有文案」）──
      //
      // 场景（审计 P2-4）：profile 重置 / 换机后 Host 侧 sessions 表没有本会话条目，
      // 而 localStorage 仍留着选择——徽标显示「已连接」绿灯，实际委派静默走继承。
      // 场景（审计 P2-3）：目录变更后某 effort 已不被支持，本地仍存着它，
      // Host 也仍存着它 → 02 继续注入一个失效的 reasoning_effort，而徽标只说
      // 「委派时不带」（与事实相反）。
      //
      // 做法：挂载/目录就绪时做一次**幂等**对账——
      //   1) 只在「本会话有自己 localStorage 键」时进行（升级过渡期只存在旧全局键的
      //      会话不主动写，避免提前退役全局键，保持旧全局回退语义）；
      //   2) 若所选 effort 已被目录明确剔除（索引里能查到该模型、且 efforts 列表
      //      不含它），把 effort 降级为空（= 不注入）；
      //   3) 与 Host 现有条目比较，不一致才重推一次（避免每次渲染空写）。
      // 目录尚未加载（reasoningIndex undefined）时不做 effort 降级，避免误删合法值。
      React.useEffect(() => {
        if (typeof sessionId !== 'string' || sessionId === '') return
        if (!stores.hasBridge()) return
        if (!stores.hasOwnSelection(sessionId)) return
        const local = selectionHandle.read()
        if (local === null || local === undefined) return
        let desired = local
        const storedEffort = local.reasoningEffort
        if (typeof storedEffort === 'string' && storedEffort !== '' && reasoningIndex !== undefined) {
          const reasoning = reasoningOf(reasoningIndex, local)
          if (reasoning !== undefined && Array.isArray(reasoning.efforts)
            && !reasoning.efforts.some((entry) => entry.id === storedEffort)) {
            desired = { provider: local.provider, model: local.model }
          }
        }
        const host = stores.readHostSession(sessionId)
        // W1-F-22：路由比较统一走 sameRoute（host 条目是三键平铺形状）
        const same = host !== undefined
          && sameRoute({ provider: host.provider, model: host.model, reasoningEffort: host.effort }, desired)
        if (!same) selectionHandle.write(desired)
      }, [selectionHandle, reasoningIndex, sessionId, bridgeEpoch])

      // ── /tier 命令 → 徽标采纳（Host sessions 表 → 本地选择，单向）──
      //
      // /tier 命令直接往 Host settings 的 sessions 表写
      // `sessions[sessionId] = { provider, model, effort, updatedBy: 'tier-command' }`。
      // 徽标的选择存储在 localStorage，Host 条目只是镜像——命令写入的这条
      // 例外必须反向同步：徽标 UI 采纳它，否则命令改了路由而界面（以及后续
      // 委派读到的本地选择）仍停在旧值。
      //
      // 做法：订阅桥接表单，快照一变就对账一次——
      //   1) 读 BRIDGE_NS 表单快照的 sessions JSON → 会话表 → 本会话条目；
      //   2) hostTierRouteOf 认定是 tier 命令条目才继续（本插件自己写的条目
      //      没有 updatedBy，绝不会被采纳，用户手选永远优先）；
      //   3) 与本地选择逐字段比对（provider/model/reasoningEffort 全同则跳过，
      //      避免每次通知都空写一遍）；
      //   4) 不同 → selectionHandle.write(desired)，写本地 + 通知重渲染。
      // 表单缺失 / 快照残缺 / JSON 脏值 / 会话 id 不可用一律静默跳过：
      // 这是增强同步，任何异常都不允许打断徽标本身的渲染。
      React.useEffect(() => {
        if (typeof sessionId !== 'string' || sessionId === '') return undefined
        let form
        try {
          form = stores.bridgeFormOf?.()
        } catch {
          return undefined
        }
        if (form === null || typeof form !== 'object') return undefined
        if (typeof form.getSnapshot !== 'function' || typeof form.subscribe !== 'function') {
          return undefined
        }

        const adopt = () => {
          try {
            const snapshot = form.getSnapshot()
            const value = snapshot?.value
            // W1-F-22：sessions 解析统一走 parseSessions（脏值 / 空值 → undefined），
            // 不再在调用点各写一份 JSON.parse + 形状校验。
            const table = parseSessions(value?.sessions)
            if (table === undefined) return
            const desired = hostTierRouteOf(table[sessionId])
            if (desired === undefined) return
            const local = selectionHandle.read()
            // W1-F-22：同一比较只留一份实现（sameRoute 比 provider/model/effort）
            const same = local !== null && local !== undefined && sameRoute(local, desired)
            if (same) return
            selectionHandle.write(desired)
          } catch {}
        }

        // 挂载先对账一次：命令可能在本 effect 建立之前就已写入。
        adopt()
        // 之后快照每次变更（命令再写 / 其它会话写表）都对账一次。
        return form.subscribe(adopt)
        // W1-F-03：桥接晚到 / 重挂 → 纪元变化 → 重跑本 effect 重建订阅
        // （依赖不变时 React 不会重跑，旧注释的口径据此更正）。
      }, [sessionId, selectionHandle, bridgeEpoch])

      // ── /tier 档位绑定 → 展示（Host sessions 表扩展字段 → 菜单行）──
      //
      // 02 的 /tier 编辑档位模型会往 Host sessions 表的本会话条目写扩展字段
      // deepProvider/deepModel/deepEffort（standard*/cheap* 同理）。这些字段
      // 只用于**展示**（徽标菜单里一行「深度思考代理模型」），绝不反写本地
      // 选择——与上面的「采纳」 effect 读写不同一份数据、互不干扰。
      // 【变更 2026-11-27 深度行可切换】该行可点击切换深度模型，写入走
      // stores.writeDeepBinding（见 apply 作用域）；本订阅仍只负责读侧刷新。
      //
      // 做法：同样订阅桥接表单，快照一变就重读本会话的 deep 绑定与并发判断
      // 开关并 setState（复合快照，见下）。
      // 表单缺失 / 形状残缺 / 会话 id 为空 → 跳过（deepBinding 保持 undefined，
      // 菜单行显示「未设置」）；服务晚到时 inject 回调的 catalog.refresh() 一类
      // 通知会让外壳重渲染，本 effect 随之重建订阅。
      // 【变更 2026-12-11 1.3.0-dev W4】复合快照：deep 绑定 + 并发判断开关。
      //
      // 为什么仍是一个 useState（B-04 / Rules of Hooks 契约：本函数在组件
      // 顶层无条件执行，hook 数量与顺序必须稳定）：并发判断开关与 deep 绑定
      // 读的是**同一份**桥接快照，交给同一个订阅回读最自然；换成复合对象后
      // 每次快照变化 setState 都产生新对象，外壳必然重渲染——deep 绑定原先
      // 只在有绑定时换新对象（undefined → undefined 会被 React bail），
      // 单靠它无法保证开关行在快照更新后刷新。
      //
      // 不新增订阅：仍然复用下面这个既有 effect 的 form.subscribe(rebind)。
      const [hostBridgeState, setHostBridgeState] = React.useState({
        deepBinding: undefined,
        flowEnabled: false,
      })
      React.useEffect(() => {
        if (typeof sessionId !== 'string' || sessionId === '') return undefined
        let form
        try {
          form = stores.bridgeFormOf?.()
        } catch {
          return undefined
        }
        if (form === null || typeof form !== 'object') return undefined
        if (typeof form.getSnapshot !== 'function' || typeof form.subscribe !== 'function') {
          return undefined
        }

        const rebind = () => {
          try {
            setHostBridgeState({
              deepBinding: stores.readTierBindings?.(sessionId),
              // 并发判断开关：与 deep 绑定读同一份快照。只认字面量 'on'
              // （W1 flow-state 契约：'on' 才是开；'off' / 缺失 / 脏值一律
              // 按默认关显示，与宿主读取层对同一份数据的解释保持一致）。
              flowEnabled: stores.readHostSession?.(sessionId)?.dispatchFlow === 'on',
            })
          } catch {
            setHostBridgeState({ deepBinding: undefined, flowEnabled: false })
          }
        }

        // 挂载先读一次：绑定可能在本 effect 建立之前就已写入。
        rebind()
        // 之后快照每次变更（/tier 再写 / 其它会话写表 / 本菜单写开关）都重读一次。
        return form.subscribe(rebind)
        // W1-F-03：桥接晚到 / 重挂 → 纪元变化 → 重跑本 effect 重建订阅。
      }, [sessionId, bridgeEpoch])

      return hostBridgeState
    }

    function makeSlotComponent(stores, fallbackT) {
      return function SubagentRouteBadge(props) {
        const sessionId = props.sessionId

        // 全部 hook 无条件在顶层调用
        const selection = props.useProjection('modelSelection', (value) => value)
        const addressed = props.useSession((snapshot) => snapshot.subagent !== null)
        const listedChild = props.useSessions((state) => state.byId[sessionId]?.origin === 'subagent')

        // 本会话**实际授权**的路由（host 投影 subagentRouteBadgePolicy）。
        // 这是委派时真正校验的那份，优先于当前设置。
        const sessionPolicy = props.useProjection('subagentRouteBadgePolicy', (value) => value)

        // 当前设置里的白名单（官方配置）—— 作为投影不可用时的兜底
        const configAllowlist = React.useSyncExternalStore(
          stores.allowlist.subscribe,
          stores.allowlist.read,
          stores.allowlist.read,
        )
        // 用户选中的路由（本插件持久化，X13 起按会话独立）。
        // forSession 按 sessionId 缓存句柄：同一会话的 read/subscribe 引用稳定，
        // 满足 useSyncExternalStore 的要求；换会话即换句柄，选择互不串扰。
        const selectionHandle = stores.selection.forSession(sessionId)
        const selectedRoute = React.useSyncExternalStore(
          selectionHandle.subscribe,
          selectionHandle.read,
          selectionHandle.read,
        )

        // 官方模型目录里的 reasoning 元数据与显示名（只读；服务缺失时为 undefined）。
        // forSession 按 sessionId 缓存句柄，因此 subscribe/read 引用稳定，
        // 满足 useSyncExternalStore 的要求。
        const catalog = stores.catalog.forSession(sessionId)
        const catalogSnapshot = React.useSyncExternalStore(
          catalog.subscribe,
          catalog.read,
          catalog.read,
        )
        const reasoningIndex = catalogSnapshot?.reasoningIndex
        const nameIndex = catalogSnapshot?.nameIndex

        // W1-F-03：桥接服务就绪纪元。放在三个已存在的 useSyncExternalStore 之后
        // 追加（不改动前面订阅的下标语义），只用于让下面三个 effect 在服务
        // 晚到 / 销毁后重建订阅。
        const bridgeEpoch = React.useSyncExternalStore(
          stores.bridgeEpoch.subscribe,
          stores.bridgeEpoch.read,
          stores.bridgeEpoch.read,
        )

        // 目录服务晚到：挂载后主动触发一次加载（官方共享 catalog，幂等）
        React.useEffect(() => {
          catalog.load()
        }, [catalog])

        // 【变更 2026-12-11 1.3.0-dev W4】桥接快照的复合读数：
        //   · deepBinding：/tier 档位绑定的只读展示数据；
        //   · flowEnabled：本会话并发判断开关（'on' 视为开，其余默认关）。
        const hostBridgeState = useHostBridgeSync({
          stores, sessionId, bridgeEpoch, selectionHandle, reasoningIndex,
        })
        const deepBinding = hostBridgeState.deepBinding

        const t = typeof props.t === 'function' ? props.t : fallbackT

        // 子代理会话不显示（对齐官方 SubagentCatalogAction 的判定）
        if (addressed || listedChild) return null

        // ── 数据源：以**官方设置**为准 ──
        // 徽标必须和「设置 → 插件 → 子代理 → 模型选择」里看到的一致，
        // 否则用户会认为插件没同步。会话冻结策略只用于标注「本会话是否可用」，
        // 不作为菜单数据源。
        const allowlist = Array.isArray(configAllowlist) ? configAllowlist : []
        // 本会话真正授权的路由（可能比设置少：设置在会话创建后改过时）
        const sessionRoutes = Array.isArray(sessionPolicy) ? sessionPolicy : undefined
        // 官方「允许子代理选择模型」开关：false 时白名单整体不生效（见 createAllowlistStore）
        const allowlistEnabled = stores.allowlist.enabled()

        return h(RouteBadge, {
          sessionId,
          allowlist,
          allowlistEnabled,
          sessionRoutes,
          allowlistStatus: stores.allowlist.status(),
          selectedRoute,
          // 只有被该模型官方 efforts 列表认可的值才算「生效的 effort」；
          // 否则为 undefined（= 注入时不带 reasoning_effort）
          selectedEffort: supportedEffort(reasoningIndex, selectedRoute),
          reasoningIndex,
          nameIndex,
          parentRoute: routeFromSelection(selection),
          // /tier 档位绑定的只读展示数据（undefined = 未设置，菜单行显示「未设置」）
          deepBinding,
          // 【变更 2026-12-11 1.3.0-dev W4】并发判断开关：读数来自同一份桥接快照
          // （sessions[sessionId].dispatchFlow），写入走 writeFlowToggle
          // （与 writeDeepBinding 同款读-改-写单条 set sessions）。
          flowEnabled: hostBridgeState.flowEnabled === true,
          onToggleFlow: (enabled) => stores.writeFlowToggle(sessionId, enabled),
          t,
          onSelect: (route) => { selectionHandle.write(route) },
          // 【变更 2026-11-27 深度行可切换】深度思考选择写 Host 桥接表
          // （writeDeepBinding 内部自管读-改-写与失败返回 false；GUI 反映靠
          // deepBinding 的订阅 effect 重读快照）。
          onSelectDeep: (route) => stores.writeDeepBinding(sessionId, route),
          // 【变更 2026-12-06 W4-I7】深度思考「推理等级」下钻：只改本会话条目的
          // deepEffort（undefined / 空串 = 模型默认，写空串哨兵），provider/model 不动。
          onSelectDeepEffort: (effort) => stores.writeDeepEffort(sessionId, effort),
        })
      }
    }

    /** 从会话快照的 modelSelection 投影读当前主代理路由（只读，绝不写）。 */
    function routeFromSelection(selection) {
      if (selection === null || selection === undefined) return undefined
      const next = selection.next ?? selection.lastUsed
      if (next === null || next === undefined) return undefined
      if (next.provider === undefined && next.model === undefined) return undefined
      return {
        ...(next.provider === undefined ? {} : { provider: next.provider }),
        ...(next.model === undefined ? {} : { model: next.model }),
        ...(next.reasoningEffort === undefined ? {} : { reasoningEffort: next.reasoningEffort }),
      }
    }

    /**
     * 菜单状态提示条（[J] 区 / W1-F-07：从 RouteBadge 内搬迁，渲染逐字保留）。
     * 附加在列表上方，不替换列表本身。
     */
    function buildStatusHints(allowlistStatus, t) {
      const children = []
      if (allowlistStatus === 'loading') {
        children.push(h('div', { key: 'loading', style: hintStyle }, t('menu.loading')))
      } else if (allowlistStatus === 'unavailable' || allowlistStatus === 'error') {
        children.push(h('div', { key: 'error', style: hintStyle }, t('menu.failed')))
      }      return children
    }

    /**
     * 扩展 provider 的自定义分区（[J] 区 / W1-F-07：从 RouteBadge 内搬迁）。
     * 第三方 provider 抛错只 warn 一次并跳过该 provider，绝不打断其余分区。
     */
    function buildProviderSections(providers, context, setOpen) {
      const children = []
      // 扩展 provider 的自定义分区
      for (const provider of providers) {
        if (typeof provider.sections !== 'function') continue
        let sections
        try {
          sections = provider.sections(context)
        } catch (error) {
          // 同 resolve：第三方 provider 抛错会让菜单分区静默消失，至少留一条线索。
          try {
            console.warn(
              `[subagent-route-badge] provider "${provider?.id ?? '?'}" sections threw:`,
              error?.message ?? error,
            )
          } catch {}
          continue
        }
        if (!Array.isArray(sections)) continue
        for (const section of sections) {
          if (section === null || section === undefined) continue
          const items = Array.isArray(section.items) ? section.items : []
          if (items.length === 0) continue
          children.push(h(MenuGroup, { key: `secg-${section.id}`, label: section.title ?? '' },
            items.map((item, index) => h(OptionRow, {
              key: `${section.id}-${item.id ?? index}`,
              role: 'menuitem',
              label: item.label,
              hint: item.detail,
              onActivate: () => {
                setOpen(false)
                try {
                  item.onSelect?.()
                } catch (error) {
                  // 用户点击后毫无反应是最难排查的失败；至少记一条 warn。
                  try {
                    console.warn(
                      `[subagent-route-badge] section item "${item.id ?? index}" onSelect threw:`,
                      error?.message ?? error,
                    )
                  } catch {}
                }
              },
            }))))
        }
      }      return children
    }

    /**
     * 子视图：模型列表（[J] 区 / W1-F-07：从 RouteBadge 内搬迁，渲染逐字保留）。
     * 选完回到主视图、**不关菜单**：用户可以立刻接着改「推理等级」。
     */
    function buildModelRows({ routes, selectedKey, sessionRoutes, parentKey, nameIndex, t, onSelect, setView }) {
      // ── 子视图：模型列表（选完回到主视图，**不关菜单**）──
      const rows = [
        h(OptionRow, {
          key: 'back',
          label: t('menu.back'),
          hint: t('menu.back.hint'),
          onActivate: () => setView('main'),
        }),
      ]
      for (const route of routes) {
        const key = routeKey(route)
        const isCurrent = key === selectedKey
        // 官方两行样式：主行 model.name（缺失回退 id），次行 group.name · provider/model。
        const info = nameOf(nameIndex, route)
        const modelName = info?.modelName ?? key
        const providerName = info?.providerName ?? route.provider
        const routeHint = `${providerName} · ${route.provider}/${route.model}`
        // 本会话未授权的路由：仍然显示（与官方设置一致），但标注出来，
        // 避免用户选了一个委派时会被拒的项。
        // 同 defaultProvider.resolve：无策略时仅「本行路由 == 父路由」可用。
        const usableHere = Array.isArray(sessionRoutes)
          ? sessionRoutes.some((entry) => routeKey(entry) === key)
          : (parentKey !== '' && key === parentKey)
        rows.push(h(OptionRow, {
          key,
          role: 'menuitemradio',
          'aria-checked': isCurrent,
          title: usableHere ? key : `${key} · ${t('menu.sessionOnly')}`,
          current: isCurrent,
          label: modelName,
          hint: usableHere ? routeHint : `${routeHint} · ${t('menu.sessionOnly')}`,
          onActivate: () => {
            // 选模型只改 provider+model，effort 自动清空（官方 routeChanged 语义）。
            // 关键：不关闭菜单，回到主视图，用户可以立刻接着改「推理等级」。
            if (!isCurrent) onSelect({ provider: route.provider, model: route.model })
            setView('main')
          },
        }))
      }
      return rows
    }

    /**
     * 子视图：推理等级（[J] 区 / W1-F-07：从 RouteBadge 内搬迁，渲染逐字保留）。
     * 选完回到主视图、**不关菜单**。
     */
    function buildEffortRows({ currentReasoning, selectedEffort, currentRoute, t, onSelect, setView }) {
      // ── 子视图：推理等级（选完回到主视图，**不关菜单**）──
      const efforts = Array.isArray(currentReasoning?.efforts) ? currentReasoning.efforts : []
      const rows = [
        h(OptionRow, {
          key: 'back',
          label: t('menu.back'),
          hint: t('menu.back.hint'),
          onActivate: () => setView('main'),
        }),
        h(OptionRow, {
          key: 'effort-default',
          role: 'menuitemradio',
          'aria-checked': selectedEffort === undefined,
          current: selectedEffort === undefined,
          label: t('menu.effort.default'),
          hint: t('menu.effort.defaultHint'),
          onActivate: () => {
            if (currentRoute !== undefined) {
              onSelect({ provider: currentRoute.provider, model: currentRoute.model })
            }
            setView('main')
          },
        }),
      ]
      for (const effort of efforts) {
        rows.push(h(OptionRow, {
          key: `effort-${effort.id}`,
          role: 'menuitemradio',
          'aria-checked': effort.id === selectedEffort,
          current: effort.id === selectedEffort,
          label: effort.name,
          hint: effort.description,
          onActivate: () => {
            if (currentRoute !== undefined) {
              onSelect({
                provider: currentRoute.provider,
                model: currentRoute.model,
                reasoningEffort: effort.id,
              })
            }
            setView('main')
          },
        }))
      }
      return rows
    }

    /**
     * 子视图：深度思考模型（[J] 区 / W1-F-07：从 RouteBadge 内搬迁，渲染逐字保留）。
     * 与「模型」子视图同构：第一行返回、第二行「继承（不指定）」、其后白名单逐条。
     *
     * 【变更 2026-12-06 W4-I7】对齐主选择的「模型 › / 推理等级 ›」双下钻：
     * 已绑定深度模型且目录能查到它的思考等级时，多一行「推理等级 ›」入口，
     * 点击进入 'deepEfforts' 子视图（写入只改 deepEffort，见 writeDeepEffort）。
     */
    function buildDeepRows({
      routes, deepBinding, reasoningIndex, nameIndex, t,
      onSelectDeep, onSelectDeepEffort, setView,
    }) {
      // ── 【变更 2026-11-27 深度行可切换】子视图：深度思考模型 ──
      // 与「模型」子视图同构：第一行返回；然后「继承（不指定）」；
      // 再按官方白名单逐条列出。选择经 onSelectDeep 写 Host 桥接表后回主视图，
      // 菜单不关。deepBinding（含 deepEffort）由外壳订阅桥接表单实时传入，
      // Host 写入成功后行会随之更新。
      const deepKey = deepBinding === null || deepBinding === undefined
        ? undefined
        : routeKey(deepBinding)
      const deepEffort = effortOf(deepBinding)
      // 等级列表只认官方目录：deepBinding 缺 provider/model、或目录查不到该模型
      // （模型不支持思考 / 目录未加载）时不显示下钻入口——绝不臆造等级列表。
      const deepReasoning = reasoningOf(reasoningIndex, deepBinding)
      const deepRows = [
        h(OptionRow, {
          key: 'back',
          label: t('menu.back'),
          hint: t('menu.deep.back.hint'),
          onActivate: () => setView('main'),
        }),
        h(OptionRow, {
          key: 'deep-inherit',
          'data-testid': 'subagent-route-badge-deep-inherit',
          role: 'menuitemradio',
          'aria-checked': deepKey === undefined || deepKey === '',
          current: deepKey === undefined || deepKey === '',
          label: t('menu.deep.inherit'),
          hint: t('menu.deep.inheritHint'),
          onActivate: () => {
            onSelectDeep(undefined)
            setView('main')
          },
        }),
      ]
      // 推理等级下钻入口：只在「已有深度模型绑定 + 该模型有官方等级列表 +
      // 外壳提供了写入通道」时出现（否则点了也无处可写）。
      if (deepKey !== undefined && deepKey !== ''
        && deepReasoning !== undefined && Array.isArray(deepReasoning.efforts)
        && typeof onSelectDeepEffort === 'function') {
        const effortName = deepEffort === undefined
          ? t('menu.effort.default')
          : (deepReasoning.efforts.find((entry) => entry.id === deepEffort)?.name ?? deepEffort)
        deepRows.push(h(OptionRow, {
          key: 'deep-effort',
          'data-testid': 'subagent-route-badge-deep-effort',
          label: t('menu.effort.label'),
          value: effortName,
          title: t('menu.effort.hint'),
          chevron: true,
          onActivate: () => setView('deepEfforts'),
        }))
      }
      if (routes.length === 0) {
        deepRows.push(h('div', { key: 'deep-empty', style: hintStyle }, t('menu.deep.empty')))
      } else {
        for (const route of routes) {
          const key = routeKey(route)
          const isCurrent = deepKey === key
          // 与「模型」子视图一致的两行样式：主行模型显示名，次行 provider · provider/model
          const info = nameOf(nameIndex, route)
          const modelName = info?.modelName ?? key
          const providerName = info?.providerName ?? route.provider
          deepRows.push(h(OptionRow, {
            key,
            role: 'menuitemradio',
            'aria-checked': isCurrent,
            title: key,
            current: isCurrent,
            label: modelName,
            hint: `${providerName} · ${route.provider}/${route.model}`,
            onActivate: () => {
              // 【变更 2026-12-06 W4-I7】重选**同一**深度模型时把当前 effort 显式
              // 带回（写作侧 W1-F-11 本就会保留未给 effort 的旧值，这里显式携带
              // 让「同模型保留」不依赖隐式路径）。换模型**不携带**旧等级：新模型
              // 未必支持它，写作侧按「未给 effort」清成模型默认（与主选择一致）。
              onSelectDeep({
                provider: route.provider,
                model: route.model,
                ...(isCurrent && deepEffort !== undefined ? { reasoningEffort: deepEffort } : {}),
              })
              setView('main')
            },
          }))
        }
      }
      return deepRows
    }

    /**
     * 子视图：深度思考推理等级（W4-I7 新增）。
     *
     * 形态与主选择的推理等级子视图（buildEffortRows）一致：返回行 +
     * 「模型默认」行 + 官方等级逐条；选中后只写本会话条目的 deepEffort
     * （onSelectDeepEffort 通道 → writeDeepEffort），回到深度思考模型列表，
     * **菜单不关**（与主选择同款：可以接着改深度模型）。
     *
     * 等级列表数据源同 reasoningIndex（只读目录），绝不臆造。
     */
    function buildDeepEffortRows({ deepBinding, reasoningIndex, t, onSelectDeepEffort, setView }) {
      const deepEffort = effortOf(deepBinding)
      const deepReasoning = reasoningOf(reasoningIndex, deepBinding)
      const efforts = Array.isArray(deepReasoning?.efforts) ? deepReasoning.efforts : []
      const backToDeep = () => setView('deepModels')
      const rows = [
        h(OptionRow, {
          key: 'back',
          label: t('menu.back'),
          hint: t('menu.deep.effort.back.hint'),
          onActivate: backToDeep,
        }),
        h(OptionRow, {
          key: 'deep-effort-default',
          role: 'menuitemradio',
          'aria-checked': deepEffort === undefined,
          current: deepEffort === undefined,
          label: t('menu.effort.default'),
          hint: t('menu.effort.defaultHint'),
          onActivate: () => {
            // undefined = 清空 deepEffort（writeDeepEffort 写空串哨兵）
            if (typeof onSelectDeepEffort === 'function') onSelectDeepEffort(undefined)
            backToDeep()
          },
        }),
      ]
      for (const effort of efforts) {
        rows.push(h(OptionRow, {
          key: `deep-effort-${effort.id}`,
          role: 'menuitemradio',
          'aria-checked': effort.id === deepEffort,
          current: effort.id === deepEffort,
          label: effort.name,
          hint: effort.description,
          onActivate: () => {
            if (typeof onSelectDeepEffort === 'function') onSelectDeepEffort(effort.id)
            backToDeep()
          },
        }))
      }
      return rows
    }

    /**
     * 主视图：继承 / 模型 › / 推理等级 › / 深度思考行 / 并发判断开关
     *（[J] 区 / W1-F-07：从 RouteBadge 内搬迁，渲染与顺序逐字保留；
     *  【变更 2026-12-11 1.3.0-dev W4】追加并发判断开关；
     *  【变更 2026-12-11 1.3.0-dev W8】开关行改为无可见分组标题的裸行，
     *  直接跟在主菜单最后一行之后，对齐官方「启用智能体团队协作」行）。
     */
    function buildMainRows({
      routes, allowlistStatus, allowlistEnabled, selectedRoute, selectedKey, currentRoute,
      currentReasoning, currentEffortName, nameIndex, t, onSelect, onSelectDeep, deepBinding,
      flowEnabled, onToggleFlow,
      setOpen, setView,
    }) {
      const children = []

      // 分组一：继承父代理（清空选择）
      const inheritCurrent = routeKey(selectedRoute) === ''
      children.push(h(MenuGroup, { key: 'grp-inherit', label: t('menu.group.inherit') }, [
        h(OptionRow, {
          key: 'inherit',
          role: 'menuitemradio',
          'aria-checked': inheritCurrent,
          title: t('menu.inherit.hint'),
          current: inheritCurrent,
          label: t('menu.inherit.label'),
          hint: t('menu.inherit.hint'),
          onActivate: () => {
            setOpen(false)
            setView('main')
            onSelect(undefined)
          },
        }),
      ]))

      // 分组二：模型 / 推理等级 —— 对齐官方主模型 UI 的**单行布局**：
      //   模型      magpie/auto/glm-5.3-flash  ›
      //   推理等级   Max                        ›
      // 标签在左、当前值在右、箭头收尾，不再让标签独占一行。
      // 两项各走各的下钻，选完只回主视图，菜单不关。
      const pickRows = []
      if (routes.length === 0) {
        if (allowlistStatus !== 'loading') {
          // 开关关闭 ≠ 白名单为空：前者要去设置里打开开关，后者要去添加模型。
          // 用同一句「请先添加模型」会把用户引向错误的操作，也掩盖了「官方开关已关」。
          const off = allowlistEnabled === false
          pickRows.push(h('div', { key: 'empty', style: hintStyle }, [
            h('div', { key: 'text' }, off ? t('menu.selectionOff') : t('menu.empty')),
            h('div', { key: 'hint', style: { color: 'var(--dsw-alias-label-caption)' } },
              off ? t('menu.selectionOff.hint') : t('menu.empty.hint')),
          ]))
        }
      } else {
        // ── W1-F-10：不能把「设置外的显式选择」显示成「继承主代理路由」──
        //
        // currentRoute 只在**当前设置**的白名单里找；选中路由被从设置里
        // 移除、但本会话授权里仍在（徽标是绿的、委派确实生效）时，
        // currentRoute === undefined，早先 value 回退成「继承主代理路由」，
        // 与徽标绿点自相矛盾，用户会以为在继承。
        // 现在：显式选择（selectedKey 非空）就显示该路由本身并标注
        // 「已不在设置列表中」；只有真的没有选择（selectedKey === ''）才显示继承。
        const currentModelValue = currentRoute !== undefined
          ? (nameOf(nameIndex, currentRoute)?.modelName
            ?? `${currentRoute.provider}/${currentRoute.model}`)
          : (selectedKey === ''
            ? t('menu.inherit.label')
            : `${selectedKey} · ${t('menu.outsideConfig')}`)
        pickRows.push(h(OptionRow, {
          key: 'pick-model',
          label: t('menu.model.label'),
          value: currentModelValue,
          title: t('menu.model.hint'),
          chevron: true,
          onActivate: () => setView('models'),
        }))
        // 推理等级：只有当前模型支持思考时才出现（官方同样按模型能力决定）
        if (currentReasoning !== undefined && currentRoute !== undefined) {
          pickRows.push(h(OptionRow, {
            key: 'pick-effort',
            label: t('menu.effort.label'),
            value: currentEffortName,
            title: t('menu.effort.hint'),
            chevron: true,
            onActivate: () => setView('efforts'),
          }))
        }
      }
      // /tier 档位绑定行（02 的 /tier 编辑档位模型写入 deep* 字段）：
      // 【变更 2026-11-27 深度行可切换】从只读展示升级为可点击二级菜单入口——
      // 单行布局与「模型 / 推理等级」一致，带 chevron，点击进入 'deepModels'
      // 子视图后可直接切换深度思考模型（onSelectDeep 写 Host 桥接表）。
      // 数据来自本会话 Host 条目的扩展字段 deepProvider/deepModel/deepEffort，
      // 由外壳订阅桥接表单后经 prop 传入；白名单为空（无下钻行）时也照常显示，
      // 绑定信息不依赖白名单。onSelectDeep 缺失时行退回只读（无 chevron）。
      const deepDisplay = deepBinding === null || deepBinding === undefined
        ? t('notSet')
        : deepBinding.provider + '/' + deepBinding.model
      // W1-F-11：绑定了 deepEffort 时把它显示出来（title 追加，不改 value ——
      // value 是「provider/model」的行值契约，既有回归断言依赖它）。
      // 早先菜单完全不显示 effort，用户既看不到也改不了，重选同模型还会被
      // 静默清空（写作侧已修，见 writeDeepBinding）。
      const deepEffort = effortOf(deepBinding)
      // 【变更 2026-12-06 W4-I7】未指定等级时显式标注「模型默认」，与主选择的
      // 推理等级行同款诚实口径：用户能看出深度思考跑的是模型默认强度，而不是
      // 以为选过档。已指定时沿用 W1-F-11 的「· XX」格式（既有断言依赖它）。
      const deepTitle = deepBinding === null || deepBinding === undefined
        ? deepDisplay
        : deepDisplay + ' · ' + (deepEffort ?? t('menu.effort.default'))
      pickRows.push(h(OptionRow, {
        key: 'deep-model',
        'data-testid': 'subagent-route-badge-deep-model',
        label: t('deepModel'),
        value: deepDisplay,
        title: deepTitle,
        ...(onSelectDeep === undefined ? {} : { chevron: true, onActivate: () => setView('deepModels') }),
      }))
      children.push(h(MenuGroup, { key: 'grp-pick', label: undefined }, pickRows))

      // 第三段：并发判断开关行（【变更 2026-12-11 1.3.0-dev W4】会话级开关）
      //
      // 语义：本会话是否启用「并发判断」干预层（任务评分 / 并发确认卡 /
      // 计划闸解锁 / 派发闸）。默认关；关闭时插件只保留只读能力（进度面板、
      // 看门狗、完成提醒、报告），不再因判断层介入并发派发。
      //
      // 【变更 2026-12-11 1.3.0-dev W7】呈现层升级为官方 TeamModeToggle 同款整行：
      // 左侧 label + 信息钮、右侧 Switch；不再用 OptionRow 的文字值（开启 / 关闭）。
      // 为什么换：用户实测对比官方「启用智能体团队协作」行（截图）后判定文字值行
      // 不像开关，本工位只动呈现层。
      //
      // 显示值只认字面量 'on'：'off' / 缺失 / 脏值一律按默认关显示——菜单与宿主
      // 读取层（W1 flow-state）对同一份数据的解释必须一致，不能让一个宽容解析把
      //「读到别的东西」渲染成确定的开启。FlowToggleRow 里同样用 flowOn === true。
      //
      // 切换行为与旧行逐字一致：onToggleFlow(!flowOn)，**不关菜单、不换视图**；
      // 写入不阻塞 UI（不等 await），行靠桥接快照订阅回读后自然刷新。
      // onToggleFlow 缺失（外部直挂 RouteBadge）时 Switch 仍渲染，FlowSwitch 内部
      // 按 disabled 语义降级（不可切换）。
      //
      // 【变更 2026-12-11 1.3.0-dev W8】去掉可见分组标题，改纯容器：
      // 官方「启用智能体团队协作」行没有分组标题，直接跟在「更多模型」行之后；
      // 本菜单原先用 MenuGroup(label='并发判断') 包了一层，多渲染出约 26px 的灰色
      // 小标题，开关块因此比官方行厚。现在容器改纯 div（role='group' + aria-label
      // 承载同一 i18n 键 'menu.group.flow'），不渲染任何可见标题行，开关行直接跟
      // 在本菜单最后一行之后。键保留不删：aria-label 与测试断言仍按字典核对。
      //
      // menu.flow.on / menu.flow.off 两个键保留不删：/dispatch 回执与测试断言仍按
      // 字典核对；行内不再渲染文字值，避免与官方开关行视觉不一致。
      const flowOn = flowEnabled === true
      children.push(h('div', {
        key: 'grp-flow',
        role: 'group',
        'aria-label': t('menu.group.flow'),
      }, [
        h(FlowToggleRow, {
          key: 'flow-toggle',
          flowOn,
          onToggleFlow,
          t,
        }),
      ]))
      return children
    }

    /**
     * 依次尝试注册的 provider，取第一个非空结果（[J] 区 / W1-F-07：从
     * RouteBadge 内搬迁）。单个 provider 抛错只 warn 一次，不打断其余。
     */
    function resolveBadgeView(providers, context) {
      let resolved
      for (const provider of providers) {
        try {
          const result = provider.resolve(context)
          if (result !== null && result !== undefined) {
            resolved = result
            break
          }
        } catch (error) {
          // 第三方 provider 的 bug 若完全静默，表现为「徽标不显示」且无从排查。
          // 记一次 warn（含 provider.id），但不打断其余 provider。
          try {
            console.warn(
              `[subagent-route-badge] provider "${provider?.id ?? '?'}" resolve threw:`,
              error?.message ?? error,
            )
          } catch {}
        }
      }
      return resolved
    }

    /**
     * 触发器按钮（[J] 区 / W1-F-07：从 RouteBadge 内搬迁，渲染逐字保留）。
     * label / aria / 状态点颜色全部来自 resolved（provider 解析结果）。
     */
    function renderBadgeTrigger(options) {
      const { triggerRef, open, hover, setHover, toggle, resolved, t } = options
      const label = resolved.label
      // 【NEW-12】aria 用短标签（裸模型名），保持既有读屏文案；
      // 自定义 provider 若没提供 shortLabel，则回退 label（旧行为）。
      const aria = t('trigger.aria', { route: resolved.shortLabel ?? label })
      const triggerBg = (hover || open) ? 'var(--dsw-alias-interactive-bg-hover)' : 'transparent'

      return h('button', {
        ref: triggerRef,
        type: 'button',
        style: { ...triggerStyle, background: triggerBg },
        'aria-haspopup': 'menu',
        'aria-expanded': open,
        'aria-label': aria,
        title: resolved.title ?? resolved.detail ?? label,
        'data-testid': 'subagent-route-badge',
        onMouseEnter: () => setHover(true),
        onMouseLeave: () => setHover(false),
        onFocus: () => setHover(true),
        onBlur: () => setHover(false),
        onClick: toggle,
      }, [
        h('span', {
          key: 'dot',
          'aria-hidden': true,
          style: {
            width: '8px',
            height: '8px',
            borderRadius: '50%',
            background: toneColor(resolved.tone),
            boxShadow: `0 0 0 2px ${toneColor(resolved.tone)}33`,
            flex: '0 0 auto',
          },
        }),
        h('span', { key: 'label', style: triggerLabelStyle }, label),
        h(IconChevronDownOutlineRegular, {
          key: 'chev',
          style: { ...chevronStyle, transform: open ? 'rotate(180deg)' : undefined },
        }),
      ])    }

    /** 徽标主体。 */
    function RouteBadge(props) {
      const {
        sessionId, allowlist, allowlistEnabled, sessionRoutes, allowlistStatus, selectedRoute,
        // 【变更 2026-11-27 深度行可切换】新增 onSelectDeep：深度思考子菜单的写入通道
        // 【变更 2026-12-06 W4-I7】新增 onSelectDeepEffort：深度思考推理等级
        // （只改 deepEffort，provider/model 不动）
        // 【变更 2026-12-11 1.3.0-dev W4】新增 flowEnabled / onToggleFlow：
        // 并发判断会话级开关（读数 / 写入通道，主菜单开关行使用）
        selectedEffort, reasoningIndex, nameIndex, parentRoute, deepBinding, t, onSelect, onSelectDeep,
        onSelectDeepEffort, flowEnabled, onToggleFlow,
      } = props
      const [open, setOpen] = React.useState(false)
      const [hover, setHover] = React.useState(false)
      const rootRef = React.useRef(null)
      const triggerRef = React.useRef(null)
      const menuRef = React.useRef(null)
      const [anchorRect, setAnchorRect] = React.useState(null)
      // 菜单内部视图：'main' | 'models' | 'efforts' | 'deepModels' | 'deepEfforts'
      // 【变更 2026-11-27 深度行可切换】新增 'deepModels'：深度思考模型二级菜单
      // 【变更 2026-12-06 W4-I7】新增 'deepEfforts'：深度思考推理等级下钻
      // （对齐主选择的「模型 / 推理等级」双下钻；写入只改 deepEffort）。
      //
      // 为什么需要它：以前点模型就直接关闭菜单，用户想改思考强度还得重新打开。
      // 现在改成「模型」「推理等级」两个下钻入口（对齐官方主模型 UI），
      // 在子视图里选完只回到主视图、菜单保持打开，可以接着改另一项。
      const [view, setView] = React.useState('main')

      // 解析展示文案：依次尝试注册的 provider
      // context 是公开扩展点契约：新增 selectedEffort，原有字段保持不变。
      const context = {
        selectedRoute,
        selectedEffort,
        reasoningIndex,
        nameIndex,
        allowlist,
        allowlistEnabled,
        sessionRoutes,
        parentRoute,
        sessionId,
        t,
      }
      const resolved = resolveBadgeView(registry.providers, context)

      const toggle = () => {
        const next = !open
        // 每次打开都从主视图开始，避免停留在上次的「模型」/「推理等级」子视图
        if (next) setView('main')
        setOpen(next)
      }

      // 点击外部关闭。注意：菜单 portal 到 document.body，必须用 menuRef 判定；
      // 若 MenuSurface 不透传 ref，则用 closest('[role="menu"]') 兜底，
      // 否则捕获阶段的 pointerdown 会先卸载菜单，导致行永远点不中。
      React.useEffect(() => {
        if (!open) return undefined
        const onPointerDown = (event) => {
          const target = event.target
          if (rootRef.current?.contains(target) === true) return
          if (menuRef.current?.contains(target) === true) return
          if (target instanceof Element && target.closest('[role="menu"]') !== null) return
          setOpen(false)
        }
        const onKeyDown = (event) => {
          if (event.key === 'Escape') {
            setOpen(false)
            triggerRef.current?.focus()
          }
        }
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown, true)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown, true)
        }
      }, [open])

      // 记录触发器位置：只存纯数字，关闭时清空，避免下次打开沿用旧位置。
      React.useLayoutEffect(() => {
        if (!open) {
          setAnchorRect(null)
          return undefined
        }
        const element = triggerRef.current
        if (element === null) return undefined
        const measure = () => {
          const box = element.getBoundingClientRect()
          const next = { top: box.top, bottom: box.bottom, left: box.left, width: box.width }
          setAnchorRect((previous) => (
            previous !== null
            && previous.top === next.top
            && previous.bottom === next.bottom
            && previous.left === next.left
            && previous.width === next.width
              ? previous
              : next
          ))
        }
        measure()
        // P3-7 修复：菜单是 position:fixed 的 portal，锚点只在打开瞬间测量。
        // 打开期间若窗口滚动/缩放，触发器会移动而菜单停在原地 → 错位脱离。
        // 打开期间监听窗口的 scroll（capture 捕获任意滚动容器）与 resize 重算锚点。
        // 用 window 且做能力检测：无 window.addEventListener 的环境（测试替身）自然跳过。
        let reflowBound = false
        const onReflow = () => { measure() }
        try {
          if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
            window.addEventListener('resize', onReflow)
            window.addEventListener('scroll', onReflow, true)
            reflowBound = true
          }
        } catch {}
        return () => {
          if (!reflowBound) return
          try {
            window.removeEventListener('resize', onReflow)
            window.removeEventListener('scroll', onReflow, true)
          } catch {}
        }
      }, [open])

      // 所有 hook 已执行完毕，此处早退不会改变 hook 数量
      if (resolved === undefined) return null

      const trigger = renderBadgeTrigger({ triggerRef, open, hover, setHover, toggle, resolved, t })

      if (!open) {
        return h('div', { ref: rootRef, style: { position: 'relative', minWidth: 0 } }, trigger)
      }

      // ── 菜单内容 ──
      const children = []

      children.push(...buildStatusHints(allowlistStatus, t))

      const routes = Array.isArray(allowlist) ? allowlist : []
      const selectedKey = routeKey(selectedRoute)
      // 父代理路由身份键：无会话策略时官方唯一允许的显式选择就是它。
      const parentKey = routeKey(parentRoute)
      const currentRoute = routes.find((route) => routeKey(route) === selectedKey)
      const currentReasoning = currentRoute === undefined ? undefined : reasoningOf(reasoningIndex, currentRoute)
      const currentEffortName = selectedEffort === undefined
        ? t('menu.effort.default')
        : (currentReasoning?.efforts?.find((effort) => effort.id === selectedEffort)?.name ?? selectedEffort)

      if (view === 'models') {
        children.push(h(MenuGroup, { key: 'grp-models', label: t('menu.group.models') }, buildModelRows({ routes, selectedKey, sessionRoutes, parentKey, nameIndex, t, onSelect, setView })))
      } else if (view === 'efforts') {
        children.push(h(MenuGroup, { key: 'grp-efforts', label: t('menu.group.efforts') }, buildEffortRows({ currentReasoning, selectedEffort, currentRoute, t, onSelect, setView })))
      } else if (view === 'deepModels') {
        children.push(h(MenuGroup, { key: 'grp-deep', label: t('menu.deep.group') }, buildDeepRows({
          routes, deepBinding, reasoningIndex, nameIndex, t,
          onSelectDeep, onSelectDeepEffort, setView,
        })))
      } else if (view === 'deepEfforts') {
        children.push(h(MenuGroup, { key: 'grp-deep-efforts', label: t('menu.group.efforts') }, buildDeepEffortRows({
          deepBinding, reasoningIndex, t, onSelectDeepEffort, setView,
        })))
      } else {
        children.push(...buildMainRows({
          routes, allowlistStatus, allowlistEnabled, selectedRoute, selectedKey, currentRoute,
          currentReasoning, currentEffortName, nameIndex, t, onSelect, onSelectDeep, deepBinding,
          flowEnabled, onToggleFlow,
          setOpen, setView,
        }))
      }

      // 底部说明：强调不改主模型
      children.push(h('div', { key: 'hint', style: hintStyle }, t('menu.hint')))

      children.push(...buildProviderSections(registry.providers, context, setOpen))

      const viewportWidth = typeof window === 'undefined' ? 1024 : window.innerWidth
      const portalStyle = anchorRect === null ? { ...menuStyle, top: 0, left: 0 } : {
        ...menuStyle,
        top: `${anchorRect.bottom + 8}px`,
        left: `${Math.max(12, Math.min(anchorRect.left, viewportWidth - MENU_MAX_WIDTH - 12))}px`,
      }

      // 关键：必须给 MenuSurface 挂 ref，否则 menuRef 恒为 null，点击判定失效。
      //
      // portal 不可用（无 document.body / react-dom 缺失被降级）→ 就地渲染，
      // 保留全部交互（菜单只是不跟随视口定位）。
      const canPortal = typeof createPortal === 'function'
        && typeof document !== 'undefined' && document.body !== null
      const menu = !canPortal
        ? h(MenuSurface, { ref: menuRef, role: 'menu', 'aria-label': t('menu.aria'), style: portalStyle },
            h('div', { style: listStyle }, children))
        : createPortal(h(MenuSurface, {
            ref: menuRef,
            role: 'menu',
            'aria-label': t('menu.aria'),
            style: portalStyle,
          }, h('div', { style: listStyle }, children)), document.body)

      return h('div', { ref: rootRef, style: { position: 'relative', minWidth: 0 } }, [trigger, menu])
    }


    // ═════════════════════════════════════════════════════════════════
    // ── [L] 插件对象：inject / apply（服务装配 + 槽位注册）+ factory 级工具
    // ═════════════════════════════════════════════════════════════════
    /**
     * 诊断通道（W1-F-07：[L] apply 内的诊断实现整体搬迁到 factory 级）。
     *
     * 行为与搬迁前逐字一致：默认静默，只有 localStorage 调试开关为 '1' 时
     * 才 console.debug + 落盘一行记录（键名常量在 [A] 常量区）。
     *
     * @returns {(stage: string, detail?: unknown) => void}
     */
    function createDiagnose() {
      // ── 诊断通道 ──
      //
      // Electron 未开远程调试端口时读不到 console，排查只能靠持久化记录。
      // 早先版本无条件写 localStorage，但**没有任何读取方** —— 纯写不读的死键，
      // 只会污染 leveldb 历史。
      //
      // 现在改为：
      //   - 默认静默（console 仍然输出，正常用户零存储开销）
      //   - 设置 localStorage 键 'dsh.subagentRouteBadge.debug' = '1' 后开启持久记录
      //   - 读取入口：window.__DSH_SUBAGENT_ROUTE_BADGE__?.diagnostics()
      const DIAG_KEY = 'dsh.subagentRouteBadge.diag'
      const DIAG_FLAG = 'dsh.subagentRouteBadge.debug'
      const diagEnabled = () => {
        try {
          return window.localStorage?.getItem(DIAG_FLAG) === '1'
        } catch {
          return false
        }
      }
      const diagnose = (stage, detail) => {
        // console 输出也受 debug 开关控制：早先无条件 warn，
        // 导致每次页面启动都打印 apply、每次选择都打印 attempt，属噪音。
        // 真正需要排查时把 dsh.subagentRouteBadge.debug 设为 '1' 即可。
        if (!diagEnabled()) return
        try {
          console.debug(`[subagent-route-badge] ${stage}`, detail ?? '')
        } catch {}
        try {
          window.localStorage?.setItem(
            DIAG_KEY,
            JSON.stringify({ at: Date.now(), stage, detail }),
          )
        } catch {}
      }
      return diagnose
    }

    return {
      // 为什么选择 configForms 作为设置桥接通道（P3-5 更正论据）：
      //   - configForms 是真正由官方注册的 cordis 服务（@deepseek-ai/dsh-client-ui-settings
      //     的客户端 inject 就是 ['remote', 'remote.settings']，该包正常运行；
      //     所以旧注释「remote.settings 是永不存在的服务」与官方实现相悖，已更正）。
      //   - 选它的真实理由：它自带 revision 管理、失败恢复、快照合并，且与
      //     「设置」界面走同一条 mutate 通道（同路径写入，语义一致、便于排查）。
      //   - 注意 configForms 仍是**可选**服务（bundle 可被禁用），见下方 inject 说明。
      // ── 必需服务 vs 可选服务 ──
      //
      // 必需：slots（没有它无法挂载）、locale（文案）。
      //
      // configForms **不放在 inject 里**：它由 @deepseek-ai/dsh-client-ui-settings 提供，
      // 而那个 bundle 可以被用户禁用。若写进 inject，禁用 UI Settings 会导致
      // 整个徽标永不挂载 —— 违反「插件间不直接依赖」。
      // 正确做法是 ctx.inject 可选注入（见 apply 内），缺失时只降级「同步到 Host」。
      inject: ['slots', 'locale'],
      apply(ctx) {
        const diagnose = createDiagnose()

        // ── configForms 必须走 ctx.get()，不能用 ctx.configForms ──
        //
        // 2026-11-18 事故（徽标彻底不显示）：
        //   configForms 是**可选**服务，因此故意没有写进 `inject: ['slots','locale']`
        //   （写进去会让「禁用 UI Settings」连带让整个徽标永不挂载）。
        //   但 Cordis 的 context 是 Proxy，get 陷阱对**未 inject 的属性**会**同步抛错**
        //   （cordis/src/reflect.ts:152）：
        //       throw new Error(`cannot get property "configForms" without inject`)
        //
        //   而 apply 里遗留了 4 处 `ctx.configForms` 直接访问，第一处就在下面的
        //   diagnose('apply', ...) 里。于是 apply **第一行就抛错** →
        //   函数末尾的 ctx.slots.inject(...) 永远执行不到 → 徽标不显示。
        //
        //   为什么 09:36 能工作、10:11 后失效：09:37 把 inject 从
        //   ['slots','locale','configForms'] 改成 ['slots','locale']（为可选注入），
        //   但访问点还在。当时 diagnose 无条件先写 localStorage 再求值参数，
        //   所以错误被推迟；10:11 把 diagnose 改成「先判 debug 开关再输出」后，
        //   `ctx.configForms` 成了 apply 中第一个被求值的未声明属性，bug 100% 触发。
        //
        // 安全读法：ctx.get('configForms')（reflect.get，不做 inject 检查）。
        const configFormsOf = () => {
          try {
            return ctx.get?.('configForms')
          } catch {
            return undefined
          }
        }

        diagnose('apply', {
          hasConfigForms: configFormsOf() !== undefined,
          namespace: BRIDGE_NS,
        })

        ctx.effect(() => ctx.locale.register(NS, DICTIONARIES), 'subagent-route-badge: dictionaries')
        const fallbackT = ctx.locale.bind(NS)

        ctx.effect(() => registry.replace(defaultProvider), 'subagent-route-badge: default provider')

        // 卸载时移除 window 全局扩展点，避免禁用插件后残留一个指向死实现的 API。
        // 只在全局仍指向本实例时才删（HMR 可能已由新实例接管）。
        ctx.effect(
          () => () => {
            try {
              if (window.__DSH_SUBAGENT_ROUTE_BADGE__ === registry) {
                delete window.__DSH_SUBAGENT_ROUTE_BADGE__
              }
            } catch {}
          },
          'subagent-route-badge: window extension point',
        )

        // 选择存 localStorage（每会话一键），并同步到 Host 的 settings namespace。
        // Host 端 Config 是 volatile 平铺键；X13 起新增第四键 `sessions`（string，
        // 存 JSON 会话表）——settings 的 volatile path 是静态 schema 声明，
        // `provider@sessionId` 这类动态键走不通，所以会话表进单键（方案 A）。
        //
        // 四个字段都已在 index.js 的 schema 里声明为 volatile —— 这是必须的：
        // `dsh-settings` 的 mutate 对每个 path 做 isVolatilePath 校验，
        // 未声明的路径会让**整次** mutate 抛错（"Config field X is not volatile"），
        // 连 provider/model 都写不进去。
        //
        // ── X13 写入形状与混装行为（双端版本可能不一致，必须写明）──
        //
        // 会话 id 可用（正常路径）：
        //   provider/model/effort → 一律空串（「空串哨兵」= 继承父代理）。
        //     旧三键保留声明并恒写空串：未升级的旧 preflight 读三键会得到
        //     「继承」，而不是注入一个早已过期的全局路由（可接受）。
        //   sessions → JSON 会话表（读-改-写，见 buildOps）。
        //
        // 会话 id 拿不到（遗留降级）：按旧行为把真实路由写进旧三键。
        //
        // 混装矩阵：
        //   新 badge（写 sessions + 空串三键）+ 旧 preflight（只读三键）
        //     → 旧端读到空串 → 显示「继承」（可接受）。
        //   旧 badge（写真实三键）+ 新 preflight（sessions 优先、三键回退）
        //     → sessions 表里没有本会话 → 回退命中三键（可接受）。
        //   两端都新 → sessions 表按会话命中，各自生效（X13 目标态）。
        //
        // ── 设置桥接重试定时器 ──
        //
        // 2026-11-18 审查发现竞态（P1-1）：
        //   早先所有闭包共享一个外层 `retryTimer` 变量，于是：
        //     选 A（configForms 未就绪 → 进入轮询）
        //     → 100ms 内选 B（B 写入成功，不进入重试，不碰定时器）
        //     → A 的 tick 继续跑 → write_A() 成功 → **Host 被写回 A**
        //   结果：localStorage 显示 B，team-preflight 实际注入 A，委派用错模型且无提示。
        //   反向：A、B 相继进入轮询时 retryTimer 被覆盖，A 的 interval 孤儿化，
        //   可连续多次重写过期路由；B 的 interval 被错误清除后永不重试。
        //
        // X13 之后「改选」多了一个维度——会话：A、B 是**两个会话**的选择时，
        // 重试闭包按会话各自持有、staleness 只读本会话的存储，互不误杀；
        // 会话表合并（buildOps）在每次写入前重读，不会把另一个会话的条目写丢。
        //
        // 修法两条一起用：
        //   1. 每个 syncToHost 闭包持有**自己的** timer（不再共享外层变量）
        //   2. tick 先比对 localStorage 当前值是否仍是本次 route，不一致就自清放弃
        //
        // 外层只保留一个「全部活跃 timer 的集合」供卸载时统一清理。
        const activeTimers = new Set()
        // FIX15（C3）：writeWithTimeout 的 setTimeout 也登记在这里，卸载时统一清理。
        // 否则插件被禁用后，一个最长 3s 的 pending timeout 仍会触发并拖住进程。
        const activeTimeouts = new Set()
        // P1-3：写入改成异步后，重试定时器可能在卸载的 microtask 之后才创建。
        // 用 disposed 标志兜住，保证卸载后绝不再新增 interval（否则会泄漏）。
        let bridgeDisposed = false
        ctx.effect(() => () => {
          bridgeDisposed = true
          for (const timer of activeTimers) clearInterval(timer)
          activeTimers.clear()
          for (const timeout of activeTimeouts) clearTimeout(timeout)
          activeTimeouts.clear()
        }, 'subagent-route-badge: settings bridge retry timer')

        const selection = createSelectionStore(createHostSyncBinder({
          configFormsOf,
          diagnose,
          activeTimers,
          activeTimeouts,
          isDisposed: () => bridgeDisposed,
        }))

        // X13：选择 store 已按会话分句柄（createSelectionStore 返回 { forSession }），
        // 每个句柄自带 read / write / subscribe（write 后通知本会话的监听器），
        // 不再需要外层包装。

        // W7-011 / P3-1：跨标签页选择同步。早先没有任何 storage 监听，两个
        // 标签页会长期显示不同选择；现在由 selection store 统一监听并按会话
        // 失效缓存。插件卸载时解绑（ctx.effect 的 disposer）。
        ctx.effect(() => selection.watchStorage(), 'subagent-route-badge: cross-tab storage sync')

        // 白名单外层壳 + 桥接就绪纪元（实现见 [G] createAllowlistBridge /
        // [F] createBridgeEpoch）：两者都是「可选服务晚到自愈」的基础设施。
        const bridgeEpoch = createBridgeEpoch()
        const allowlistBridge = createAllowlistBridge()
        const allowlistStore = allowlistBridge.store
        ctx.inject(['configForms'], (scope) => {
          // 内层已换：迁移监听器 + 通知重读（setInner 内部完成）。
          allowlistBridge.setInner(createAllowlistStore(scope.configForms))
          // W1-F-03：桥接就绪 → 纪元 +1，已挂载的 adopt / deep effect 重建订阅
          bridgeEpoch.bump()
          return () => {
            allowlistBridge.setInner(undefined)
            bridgeEpoch.bump()
          }
        })

        // 官方模型目录（只读）—— 思考强度的唯一来源。
        // 服务晚到/缺失都能工作：catalog 内部按需重新解析目录，
        // 服务到达或销毁时 refresh() 让已挂载的徽标重渲染。
        let modelDirectories
        const catalog = createCatalogStore(() => modelDirectories)
        ctx.inject(['modelDirectories'], (scope) => {
          modelDirectories = scope.modelDirectories
          catalog.refresh()
          return () => {
            modelDirectories = undefined
            catalog.refresh()
          }
        })

        const probes = createHostProbes({
          configFormsOf,
          diagnose,
          activeTimeouts,
          isDisposed: () => bridgeDisposed,
        })

        const stores = {
          allowlist: allowlistStore,
          selection,
          catalog,
          // 【变更 2026-11-27 深度行可切换】Host 只读探针 + 深度思考模型选择
          // 写入（读-改-写单发），见 [F] createHostProbes。
          ...probes,
          // W1-F-03：桥接服务就绪纪元（组件放进 effect 依赖）
          bridgeEpoch,
        }

        // 位置：官方子代理按钮在 conversation.session.header.actions、order 10；
        // 本槽位是 list，按 order 升序，故 11 紧随其右。
        ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
          name: 'conversation.session.header.actions',
          id: 'subagent-route-badge',
          order: 11,
          locale: NS,
        }, makeSlotComponent(stores, fallbackT)))
      },
    }
    }

    // ═════════════════════════════════════════════════════════════════
    // ── 面板区：02-team-preflight/client.js 的 factory 体原样迁入 ──
    // ═════════════════════════════════════════════════════════════════
    // 以下是 02 原文件头（保留设计论证；其中「本文件」自本行起指面板分区）。
    //
/**
 * dsh-team-preflight — 常驻动画进度面板（客户端半）
 *
 * ── 这个文件解决什么 ─────────────────────────────
 *
 * 用户实测反馈：「主 agent 只 wait_agent，根本不知道任务完成进度」。
 *
 * round-7/8 的解法是「用闸逼模型写 todo」——保证数据存在。
 * 但数据存在 ≠ 用户看得见。本文件补上「看得见」这一层：
 * 把进度放进**会话头部动作区**，常驻、不需要展开任何菜单。
 *
 * ── 设计依据（全部来自官方源码）─────────────────────
 *
 * 1. 数据来源：官方 `dsh-tool-todo` 注册的 `todos` 投影 —— **模型自己的计划**。
 *      key: 'todos'
 *      wire view: [{ content: string, status: 'pending'|'in_progress'|'completed' }] | null
 *
 *    ⚠ 该投影在 **每个 turn/start 时重置为 null**（官方源码）：
 *        apply: (state, event) => {
 *          if (event.type === 'todo/write') return event.data.todos
 *          if (event.type === 'turn/start') return null
 *          return state
 *        }
 *    若直接用它，面板只在「模型这一轮刚写过 todo」时可见，跨轮立即消失
 *    —— 用户实测反馈「像随机唤醒」「动画看不到」正是这个原因。
 *
 *    **解法：粘性记忆**（见 todosOf）。投影回到 null 时沿用上一次非空列表，
 *    只有更新的权威值才覆盖它。面板因此跨轮常驻。
 *
 *    ⚠ `agentTeam` 是共享任务板，**不能整表直读**：官方 Users 菜单已渲染
 *    同一份数据，且它跨会话累积几十条历史任务（实测 86 条），不是「本次进度」。
 *    因此 todos 是「本轮计划」节的唯一来源。
 *
 *    ⚠ 顶部进度条的数据源**不是** todos（2026-11-26 用户要求改口径）：
 *    todos 是主模型的**计划**完成度 —— 计划永远滚动挂着 pending / active 条目，
 *    实测几乎从不到 100%，进度条长期停在 60~80%。用户原话：「多少个 agent
 *    完成了就进度多少就行……那不如换成子 agent 完成任务进度」。
 *    故顶部「N/M · P%」与进度条改口径为**本轮轮内子代理完成度**
 *    （agentProgressOf：displayAgents 里 isAgentCompleted 的占比，与派遣列表
 *    同一批数据、同一套判据）；todos 的计划进度仍逐条渲染在「本轮计划」节。
 *
 *    「当前/最近派遣」的判据是官方 `subagentCatalog` 的 **createdAt 聚类**：
 *    X15（2026-11-24 用户实测反馈）起展示范围是「**轮次累积**」：用「结束时刻
 *    链条重建」找出当前轮起点（见 roundStartIndexOf / displayBatchesOf），从轮
 *    起点到 catalog 末尾的**全部** agent（跨 120s 批次、不管是否已完成）及其名下
 *    全部共享任务都显示；只有主模型派出新一轮（轮起点前移）才整轮清空替换。
 *    用户原话：「记录当前派发的，直到……主模型派出了新的一轮就清空替换了」——
 *    修掉 X14「在跑段 ∪ 最新段」把已完成的早拨整段抹掉的塌缩。
 *    用户实测（2026-11-23）：「正在跑的子代理在面板上看不到，只显示上一轮」——
 *    子代理不一定领共享任务，旧判据「in_progress 任务 ownerId 交集」
 *    （currentAgentsOf）会把它整个漏掉；现在只作为 external / 无时间戳数据的兜底。
 *    批次任务取 agentTeam.tasks 里 ownerId 属于这批的表项（历史任务仍被挡住）。
 *    刷新页面时 catalog 本身就是持久的，approxEndedAt 每次从 now/settledMs 现算，
 *    所以首次渲染天然有内容；lastRoundByScope 内存只作为 catalog / team 暂时
 *    读不到时的补充。**不新增任何 Host 侧投影，只读官方已有的。**
 *
 *    W8：运行状态不再靠任务状态猜 —— 槽位 props 提供官方 `useSessions`
 *    （与官方子代理按钮在同一槽位），可读每个子会话的
 *    SessionSummary.projectionValues.subagentTiming：
 *      { settledMs: number, active?: { since: number, through: number }, lastTurnCompleted?: boolean }
 *    `timing.active` 存在 = 该子会话当前有一个打开的 turn = **本插件的运行判据**。
 *    ⚠ 与官方不同源：官方 SubagentHeaderLineage 的**运行判定**用会话级状态
 *    `statuses.get(id)?.running ?? summaries[id]?.running`，`timing.active` 在官方
 *    只参与 activityDuration 的**时长计算**（active===undefined 时直接返回 settledMs）。
 *    二者语义相近（稳态下都等价「有打开的 turn」）但**数据源不同**，宿主推送边沿
 *    可能有短暂不一致；本插件读不到会话级并行信号时按「读不到 = 不宣称运行」保守降级。
 *    旧宿主没有 useSessions → summaries 恒 undefined →
 *    isRunning 恒 false，界面自动退回 W7 行为（只按任务状态推断图标），不崩。
 *    仍然**不新增任何投影**，只读官方已有的。
 *
 *    W9：区分「能判定已结束」与「不能判定」——timing 可读（summary /
 *    projectionValues / subagentTiming 都是对象）但 active 缺失 = 已结束，
 *    标题标「（已结束）」；timing 读不到 = 状态未知，绝不宣称结束。
 *
 *    SR（2026-11-26）：陈旧运行检测（stale running）—— 宿主被强杀 / 崩溃时
 *    subagent/end 未落，官方 subagentTiming.active 永真（settled 只在优雅退出
 *    路径写盘）→ 面板一直「正在运行」，而子代理其实已终止。显示层修正：
 *    active 仍在 + active.since 与 subagentLastEvent **都**静默 ≥ STALE_RUNNING_MS
 *    （45 分钟，依据见常量注释）→ 行显示「（疑似中断）」灰字（不是红 error，
 *    不确定真死），保留在列表、不切轮、不清除；新事件到达自动转回「正在运行」。
 *    **不改 timing 真值、不做真回收**；进度条里 stale 归「未完成但不算在跑」。
 *
 * 2. 槽位：`conversation.session.header.actions`
 *    官方槽位目录声明 `{ kind: 'list', scope: 'session' }`：按 order 升序渲染，
 *    **常驻**在会话头部动作区（不是下拉菜单内部）。
 *      - 官方子代理按钮        order 10
 *      - 01-route-badge        order 11（已验证可用的常驻徽标）
 *      - 本面板                order 12，紧随其后
 *
 *    ⚠ round-8 审计 B-01 / E-01（两个 lane 独立确认）：本面板**曾经**注册在
 *    `conversation.session.header.actions.subagent.footer`。官方
 *    `dsh-client-ui-subagent/src/client/SubagentHeaderLineage.tsx` 里：
 *        renderFooter 只在 `open && createPortal(...)` 的 children 末尾被调用
 *        visible = variant === 'switcher' || hasBoardContent
 *                  || catalog.state === 'error' || entries.length > 0
 *        hasBoardContent = footerAvailable && (hasSharedTasks || hasTaskFailure)
 *        hasSharedTasks  = agentTeam?.enabled === true && 有未删除任务
 *    即：**只有用户点开子代理下拉菜单时才渲染，且 Team 未开启时
 *    hasBoardContent 恒为 false** —— 与「余光可感知」的设计意图直接冲突。
 *    已迁出该槽位，迁到上面的常驻列表槽位。
 *
 * 3. 视觉语义：官方 TeamBoard 用 StateDot 的 idle/ongoing/done 三态。
 *    本面板把「ongoing」做成脉冲动画——因为"还在跑"这件事，
 *    动画比文字更符合"余光可感知"的需求。
 *
 * ── 边界（一律降级为「空状态 / 不显示」，绝不抛错）────────────
 *
 * - 槽位运行时没注入 useProjection（旧宿主 / 裁剪构建）→ 渲染 null
 * - 官方 todo 插件被禁用 / 模型没写 todo → 面板仍常驻：计数显示 0/0，
 *   展开态三节（当前/最近派遣 / 共享任务 / 本轮计划）常驻，空节显示各自空状态行
 * - 所有动画尊重 prefers-reduced-motion
 *
 * ── 三条被审计点名、这里显式修掉的坑 ──────────────
 *
 * - B-02 百分比精度：以前 `Math.round` 让 199/200 显示成 100%。现在用整数运算
 *   向下取整 `Math.floor(completed * 100 / total)`：只有 completed === total
 *   才可能得到 100%，也只有那时进度条才转绿。
 *   （2026-11-26 起这条精度规则同时用于两个口径：子代理完成度 agentProgressOf
 *   与计划完成度 computeProgress —— 后者只出现在「本轮计划」节。）
 * - B-03 样式残留：注入的 <style> 带 `data-plugin="dsh-team-preflight"`，
 *   卸载时按标记清理，禁用插件后不再残留样式。
 * - B-04 Rules of Hooks：useProjection 的存在性判断搬到**组件外**
 *   （resolveProjectionHook），组件内 hook 调用点恒定，
 *   不再「在 hooks 之前 return null」。
 */

    // ═════════════════════════════════════════════════════════════════
    // ── 面板区 section 壳：同样是 (require) => {}，body 逐字未改 ──
    // ═════════════════════════════════════════════════════════════════
    const panelSection = (require) => {
    const React = require('react')
    const h = React.createElement

    /**
     * react-dom 只用来 createPortal —— 官方子代理切换器 / 模型选择器
     * 都是「触发器在页头、菜单 createPortal 到 document.body」的两段式结构。
     * 若宿主裁剪了 react-dom，退化为「不渲染浮层」（面板仍显示收起态）。
     */
    let createPortal = undefined
    try {
      const reactDom = require('react-dom')
      if (typeof reactDom?.createPortal === 'function') createPortal = reactDom.createPortal
    } catch { /* 无 react-dom：浮层不可用，降级 */ }

    const STYLE_ID = 'dsh-team-preflight-progress-style'
    /** 样式归属标记：卸载/排查时按 [data-plugin] 定位本插件注入的 <style>。 */
    const PLUGIN_ID = 'dsh-team-preflight'
    /**
     * 客户端构建标记（W5-P2-06）：每次客户端行为变更 bump，写入
     * tp-batch-idle-diag:last 的 rev 字段 —— 部署纪律（AGENTS.md「部署与生效」）靠它
     * 核对「宿主是否真的加载了新 bundle」。旧值 'v7-segments' 自 2026-11-28
     * 的 latestDispatch / orphan / errorAt 合入后已不代表当前构建。
     */
    const CLIENT_REV = 'v1.3.0-dev'
    // 展示上限已取消：菜单改为**全部显示 + 滚动**（用户反馈「不显示完全的，或者没有滚动条的」）。
    // W5-P3-01：MAX_VISIBLE 死常量已删（全插件含 test*.mjs 0 引用；旧注释「保留为向后兼容旧测试」不实）。
    // 不要重新引入常量裁剪 —— 上限由菜单 max-height + overflow-y 滚动承担。
    /**
     * 派遣批次间隔（毫秒）：subagentCatalog 相邻两条 createdAt 相差超过它 →
     * 视为**新的一批派遣**。2 分钟足够容纳「一口气派 3 个子代理」（实测间隔
     * 几秒到几十秒），又能把隔了十几分钟的历史会话切到上一批。
     */
    const BATCH_GAP_MS = 120000
    /**
     * NEW-7：同一 agent id 被「跨波复用」的判定阈值（最新 run 起点 - catalog
     * 首次创建 > 30 分钟）。用于分段时区分「同波重试/续跑」与「隔了好几个小时
     * 又重新派发」：后者必须用最新 run 起点参与分段，否则旧 catalog 时刻 +
     * 新 run 的长 end 会把中间所有批并成巨型批（NEW-7 用户实测）。
     */
    const RUN_REUSE_SPLIT_MS = 30 * 60 * 1000
    /**
     * 轮次延续间隔（毫秒）：X15 轮起点判定的 CHAIN_GAP_MS。
     *
     * 判据用的是「之前最后一个已结束时刻」而非相邻 createdAt：agent[i] 若在
     * max(approxEndedAt[0..i-1]) + CHAIN_GAP_MS 之内创建，就与前面同属一轮。
     *
     * ── 取值论证（默认 10 分钟）──────────────────────────────
     * 本会话轮内链条实测：15 个工位 agent 的 createdAt 从 16:38 到 18:00，跨度
     * 82 分钟，链内**最长**的 createdAt 间隔约 15 分钟（m6-docs 17:41 → v6-docs-verify
     * 18:00）。但注意判据不看相邻创建间隔，而看「v6 创建时，之前最后结束的 agent
     * （m6-docs）是否已经结束超过 10 分钟」——实测 v6 18:00 创建时 m6-docs 尚未结束
     * （在跑，或 settled 距离 < 10 分钟），故链条延续，15 个同属一轮。
     * 取 10 分钟的理由：① 明显大于「一口气派一批」的秒级/分钟级抖动（不含误切）；
     * ② 小于「用户隔了很久又起一轮」的真实换轮间隔（不会把两轮并成一轮）；
     * ③ 与本会话实测的最大合理「同轮相邻结束差」相比留有安全裕度。
     * 边界在 test-client.mjs 中钉死：恰好 = max+CHAIN_GAP 不翻转，+1 才翻转。
     *
     * ⚠ 这是纯时间启发式，无法完美区分「快速开新轮」与「同轮长间隔」；失效时
     * 只是显示多/少一轮，没有任何功能损害（数据完好，纯展示语义）。
     */
    const CHAIN_GAP_MS = 600000
    /**
     * 批空闲切轮间隔（毫秒）：**批全部完成 → 收口** 的判据阈值。
     *
     * ── 用户规则（2026-11-26 17:1x 原话归纳）──────────────────────
     * ① 无卡自动派发 → 不切轮（并入当前轮，防在跑/已完成记录丢失）；
     * ② 批次全部完成 → 收口（此时刷新，旧轮可清，下批开新轮）；
     * ③ 切轮时机 = 用户主动（点卡）或批空闲（无人在跑）——不在有 agent 在跑时自动切。
     * 本常量就是判据 ② 的阈值：**当前轮全部收工（settled / stale）之后，再过多久
     * 收到的新派发算「下一批」而不是「同一批的尾巴」**。
     *
     * ── 取值论证（默认 120s，与 BATCH_GAP_MS 同值但语义不同）──────────
     * 两个常量数值相同、量的是**不同**的间隔，切勿合并：
     *   · BATCH_GAP_MS  = 相邻 createdAt 的聚类阈值（分批用，看「派发间隔」）；
     *   · BATCH_IDLE_GAP_MS = 「最后一个收工时刻 → 下一个新 agent 的 createdAt」的
     *     间隔（切轮用，看「批结束到下次派发之间空闲了多久」）。
     * 取 120s 的理由：
     *   ① 远大于「一口气派 N 个」的秒级/几十秒抖动（实测同批相邻创建几秒到几十秒），
     *      不会把同一次派发劈成两轮；
     *   ② 与用户「批全完成 → 收口」的感知粒度一致：一次批结束后，若主模型几秒内
     *      接着补派（典型：并发派完发现漏一个），仍算同一批并入；隔了 2 分钟以上
     *      再派，用户视角已是新的指令 → 开新轮、旧轮清空；
     *   ③ 本机实测（245 会话 / 268 子代理 turn）批间空闲普遍在十分钟量级，
     *      120s 对「真换批」零漏检，对「同批补派」零误切。
     * 边界在 test-client.mjs [BI] 节钉死：119s 不切 / 恰好 120s 切（≥ 判据）。
     *
     * ⚠ 纯时间启发式：失效时只是多显示/少显示一轮（数据完好，纯展示语义），
     * 与 CHAIN_GAP_MS 同性质。切轮还有**在跑保护**：前缀（被收口的那批）里只要
     * 还有真在跑者（非 stale）→ 一律不切，等它 settled 再说。
     */
    const BATCH_IDLE_GAP_MS = 120000
    /**
     * 陈旧运行阈值（毫秒）：2026-11-26 用户报告「子代理已终止、面板仍显示正在运行」。
     *
     * 根因（trunc-cure 17:0x 实证）：宿主被强杀 / 崩溃时 subagent/end 事件来不及发 →
     * 官方 subagentTiming.active 永不落（settled 只在**优雅退出**路径写盘；崩溃 /
     * fresh environment / stateOwner 缺失等路径无 end）→ 面板判据 isRunning 永真。
     *
     * 判据（显示层修正，**不动 timing 真值**；不做真回收）：
     *   仍 active（isRunning 为真）+ 两张时间源**都**静默超过本阈值：
     *     ① active.since —— 本轮 run 起点时刻（event.time，ms）
     *     ② subagentLastEvent —— 该子会话最后一条事件时刻（ms，跨重启不变的历史事实）
     *   两源都 ≥ 阈值才判「疑似中断」——单源静默不判（见下「长任务」依据）。
     *
     * ── 阈值依据（实测本机 dsh-subagent-plugins-review 245 会话 / 606 turn）──
     * 子代理 turn 内相邻事件最大间隔分布：p50=72s p90=120s p99=240s p99.9=461s；
     * 最大观测=1315s（21.9 分钟）—— 一个真实长任务（aa00adf8，turn 长达 183 分钟，
     * 单个 step/start→assistant/message 的模型调用静默 21.9 分钟）。
     *   45 分钟 = 2700s ≈ 5.8×p99.9(461s)，约 2× 最大观测(1315s)；
     *   268 个健康子代理 turn 中 **0 个**会误判（>30min 0、>45min 0）。
     * 取 3-5 倍余量（相对 p99.9）取整为用户建议的 45 分钟。
     *
     * ⚠ 为什么必须**双源**：若只看 active.since，上面那个 183 分钟的长 turn
     * 会被误判（起点久远但事件新鲜）；lastEvent 新鲜即证明它还活着。
     */
    const STALE_RUNNING_MS = 45 * 60 * 1000
    /** 三节各自的空状态文案（用户指定原文）：三节常驻，空节显示标题 + 一行灰字。 */
    const EMPTY_AGENTS_TEXT = '当前没有派遣的子代理'
    const EMPTY_SHARED_TEXT = '当前没有共享任务'
    const EMPTY_PLAN_TEXT = '当前没有任务计划'
    /**
     * U3（Issue#2）共享任务行三态标记文案 —— 只读提示，绝不改官方任务板状态：
     *   未认领   —— pending + 无 ownerId + 未被 blockedBy 挡住（「真的没人干」）；
     *   认领超时 —— 未认领时长 ≥ facts 契约键 teamPreflightUnclaimed.warnMs（加深强调）；
     *   待收尾   —— 任务仍 in_progress 但 owner 子代理的**客户端行**已 ended
     *               （「干完了没记账」，与 X16 的 settleFacts/台账检测**不同源**）。
     * 时长在 sharedTaskStateTextOf 里拼接（「未认领 · 已等 3分05秒」）；facts 键缺失
     * 时只显示状态词（优雅降级，绝不假装知道等了多久）。
     */
    const TASK_STATE_UNCLAIMED = '未认领'
    const TASK_STATE_OVERDUE = '认领超时'
    const TASK_STATE_AWAITING_CLOSE = '待收尾'
    /** X10 修法三：「待领取」组最多直列的行数；超出折叠成「+N 项」
     *  （X12 起「+N 项」是可点击的展开/收起按钮，不再是死文本）。 */
    const MAX_UNCLAIMED_ROWS = 10

    // 布局按「会话头部动作区的一列小字」设计：无边框、无背景、宽度收敛。
    // 面板常驻，所以每一像素都要省：6 行 + 头部约 120px。
    const CSS = `
/* anchor-name 必须写在触发器上：菜单的 position-anchor 靠它找到锚点。
   官方 model-selection 的 .trigger 同样是 anchor-name: var(--dsh-model-anchor)。 */
.tp-trigger{anchor-name:var(--tp-anchor);display:inline-flex;align-items:center;gap:6px;padding:4px 8px;border:0;background:transparent;border-radius:7px;color:var(--dsw-alias-label-secondary,#666);font-size:11px;line-height:16px;font-family:inherit;cursor:pointer;transition:background-color .12s;position:relative}
.tp-trigger:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12))}
.tp-trigger:focus-visible{outline:1px solid var(--dsw-alias-state-business-primary,#4a8cff);outline-offset:1px}
.tp-trigger[aria-expanded="true"]{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12))}
/* position:fixed 是必须的：没有它，bottom/right 不生效，
   菜单会落进正常文档流 —— 跑到页面末尾，用户看到的就是"放到别处了"。
   官方 .menu 同样写 position:fixed。
   定位策略：向下展开 —— top: anchor(bottom) + 8px 紧跟触发器下方；
   水平以触发器（进度胶囊）中心为锚点：justify-self:anchor-center 把菜单中心
   对到 anchor 中心，宽度仍是 width:max-content —— 内容窄时菜单窄且仍居中，
   内容宽时向左右两侧均衡伸展，不是只向一边长。
   W10（2026-12-09 用户最终裁决，覆盖 W9 视口居中）：用户原话「我说的居中是
   按照进度作为锚点的，如果超越字数的话就可以向两边拉伸，不需要单单的一边」。
   此前 W8 是 right:anchor(right) 右缘对齐、W9 是视口水平居中，都不满足锚点语义。
   视口夹取：left:12px + right:12px 声明一条 12px 安全带（inset-modified containing
   block），anchor-center 在居中会超出安全带时自动平移回安全带内 —— 这处理了
   宿主皮肤把触发器右缘顶出视口约 57px（reports/fix-a-panel.md 未解决 3）的现场，
   菜单始终完整落在视口内。注意不能再用 transform:translateX(-50%)：锚点居中已由
   对齐属性完成，再叠 transform 会把菜单再左移一半宽度（双重偏移）。 */
.tp-menu{box-sizing:border-box;position:fixed;position-anchor:var(--tp-anchor);top:calc(anchor(bottom) + 8px);left:12px;right:12px;justify-self:anchor-center;bottom:auto;z-index:1100;width:max-content;min-width:240px;max-width:min(420px,calc(100vw - 24px));max-height:min(320px,calc(50vh));overflow:auto;padding:6px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.22));border-radius:10px;background:var(--dsw-alias-bg-elevated,#252528);box-shadow:0 8px 28px rgba(0,0,0,.34);color:var(--dsw-alias-label-primary,#ddd);font-size:12px;line-height:18px}
/* 封顶必须再用 id 选择器写一遍：宿主皮肤 dsh-claude-style 会注入
   body[data-dsh-claude-style] [role="dialog"]:not(...)（特异性 0,3,1），
   把 max-width 改成 calc(var(--dsh-claude-page-width,100vw) - 48px)、
   max-height 改成 calc(var(--dsh-claude-page-height,100vh) - 48px)；
   它压过上面的 .tp-menu（0,1,0），封顶整条失效（2026-12-08 活体实测：
   computed max-width=978.4px、max-height=554.4px，面板 553x417 近全屏）。
   #tp-menu-body 特异性 1,0,0 直接压过皮肤规则，且不需要 !important。
   残余风险：皮肤若改用 !important 或更高特异性，本封顶会再次失效。
   W8（2026-12-08 用户裁决「不需要一次性展示那么多，竖着滚轮滑动」）：宽度仍 420 封顶，
   高度收紧为 min(320px, calc(50vh)) —— 320px 上限 + 半屏比例；1026x602 视口下约 301px，
   约 7 行两行式子代理行；内容多时纵向滚动（overflow-y:auto 保留），不再铺满大半屏。
   W10 注意：水平/垂直定位仍留在 .tp-menu 主规则，不并入本条 id 规则 —— @supports
   回退规则特异性是 0,1,0，若定位写进 1,0,0 的 id 规则，老宿主回退会压不过而失效。 */
#tp-menu-body{max-width:min(420px,calc(100vw - 24px));max-height:min(320px,calc(50vh));scrollbar-width:thin;scrollbar-color:rgba(128,128,128,.35) transparent}
/* 老宿主回退之一：不支持 CSS Anchor Positioning（无 anchor() / position-anchor）。
   退回顶部水平居中固定位置（top:56px 近似页头下方），至少不会掉到文档流末尾。
   主规则把水平定位写成了 left:12px/right:12px，回退必须显式补 right:auto ——
   否则 left:50% 与 right:12px 同时生效会按 CSS 2.1 过约束规则丢右值，语义漂移。
   不得残留 right:16px：那会把菜单拉回右缘对齐，与居中裁决矛盾。 */
@supports not (position-anchor: --tp) {
  .tp-menu{top:56px;left:50%;right:auto;transform:translateX(-50%)}
}
/* 老宿主回退之二：支持 anchor() 但不支持 justify-self:anchor-center 的中间世代
   Chromium。水平退化为 W9 的视口居中（垂直仍由主规则的 top:anchor(bottom)+8px
   负责），代价是失去「以触发器为锚点」，如实记录在 reports/fix-w10-anchor-center.md。 */
@supports not (justify-self: anchor-center) {
  .tp-menu{left:50%;right:auto;transform:translateX(-50%)}
}
.tp-menu-head{display:flex;align-items:center;gap:8px;padding:4px 6px 8px}
.tp-menu-title{flex:none;color:var(--dsw-alias-label-secondary,#999);font-size:11px}
.tp-menu-count{margin-left:auto;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary,#888);font-size:11px}
.tp-title{flex:none;color:var(--dsw-alias-label-tertiary,#888);font-size:11px}
.tp-track{position:relative;flex:1;min-width:32px;height:6px;border-radius:3px;background:var(--dsw-alias-bg-skeleton,rgba(128,128,128,.18));overflow:hidden}
.tp-fill{height:100%;border-radius:3px;background:var(--dsw-alias-state-business-primary,#4a8cff);transition:width .32s cubic-bezier(.22,.61,.36,1),background-color .3s ease}
.tp-fill.tp-done{background:var(--dsw-alias-state-success-primary,#22a06b)}
.tp-count{flex:none;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary,#888);font-size:11px;white-space:nowrap}
.tp-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:1px}
/* 滚动条：菜单自带 max-height + overflow-y，条目全展示时可滚动。
   细滚动条 + 只在本区域内滚（overscroll-behavior 防止滚动穿透到页面）。
   W8（2026-12-08 用户反馈）：宿主默认滚动条（亮色上下箭头按钮 + 默认 thumb）与深色面板
   违和。滚动条伪元素规则并入 #tp-menu-body（id 特异性 1,0,0，A 批同款手法，压过宿主皮肤
   的 .tp-menu 级 token 规则；缩进见 flex:none 三项的既有教训）：
   · 隐藏上下箭头按钮与按钮占位（::-webkit-scrollbar-button display:none、宽高归零）；
   · thumb 固定中性灰半透明（不依赖宿主 --dsw-alias-scrollbar-* token，深/浅主题都协调），
     2px 透明边框做内缩；hover 稍亮；
   · track / corner 透明，不出现亮色轨道；
   · Firefox 用 scrollbar-width:thin + scrollbar-color 兜底（同一中性灰，已在
     #tp-menu-body 规则内）。 */
.tp-menu{overflow-y:auto;overscroll-behavior:contain}
#tp-menu-body::-webkit-scrollbar{width:8px;height:8px}
#tp-menu-body::-webkit-scrollbar-button{display:none;width:0;height:0}
#tp-menu-body::-webkit-scrollbar-thumb{background:rgba(128,128,128,.35);border-radius:4px;border:2px solid transparent;background-clip:padding-box}
#tp-menu-body::-webkit-scrollbar-thumb:hover{background:rgba(128,128,128,.55);background-clip:padding-box}
#tp-menu-body::-webkit-scrollbar-track{background:transparent}
#tp-menu-body::-webkit-scrollbar-corner{background:transparent}
.tp-row{display:flex;align-items:center;gap:5px;min-width:0;border-radius:4px;padding:0 2px}
.tp-row.tp-in_progress{background-image:linear-gradient(90deg,transparent,var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12)),transparent);background-size:180px 100%;background-repeat:no-repeat;animation:tp-sweep 2.2s linear infinite}
.tp-row.tp-completed{animation:tp-flash .6s ease-out 1}
.tp-dot{flex:none;width:7px;height:7px;border-radius:50%;box-sizing:border-box}
.tp-pending .tp-dot{border:1.5px solid var(--dsw-alias-label-tertiary,#999)}
.tp-in_progress .tp-dot{background:var(--dsw-alias-state-business-primary,#4a8cff);animation:tp-pulse 1.4s ease-in-out infinite}
/* paused：上轮停在 in_progress、但本轮并没有在跑 —— 静态空心蓝点，无动画。
   2026-11-21 用户反馈「update.md 一直在任务中」：粘性记忆保留了上轮的 in_progress，
   若不降级就会永远转圈。这是"不假装在工作"的诚实表达。 */
.tp-paused .tp-dot{background:transparent;border:1.5px solid var(--dsw-alias-state-business-primary,#4a8cff)}
.tp-row.tp-paused{background:none;animation:none}
.tp-paused .tp-text{color:var(--dsw-alias-label-tertiary,#888)}
.tp-stale-tag{margin-left:4px;font-size:10px;color:var(--dsw-alias-label-caption,#999);white-space:nowrap}
.tp-completed .tp-dot{background:var(--dsw-alias-state-success-primary,#22a06b)}
/* 长文本换行（2026-12-08 用户反馈：单行横排把面板撑到近全屏宽）。
   白空格恢复正常，长词/无空格串用 overflow-wrap:anywhere 强制断行；
   不再用 nowrap + ellipsis + overflow:hidden 做单行截断。 */
.tp-text{min-width:0;font-size:11px;line-height:16px;overflow-wrap:anywhere;white-space:normal}
.tp-completed .tp-text{color:var(--dsw-alias-label-tertiary,#888);text-decoration:line-through}
/* 分区（当前/最近派遣 / 共享任务 / 本轮计划）：三节常驻，分隔线区分小节。
   三节顺序由渲染端固定：当前/最近派遣 → 共享任务 → 本轮计划。 */
.tp-section{display:flex;flex-direction:column;gap:1px;padding:2px 0;min-width:0}
.tp-section+.tp-section{border-top:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));margin-top:2px;padding-top:4px}
.tp-section-head{padding:0 2px 2px;color:var(--dsw-alias-label-tertiary,#888);font-size:10px;line-height:14px}
/* 三节常驻：空节显示标题 + 一行灰字。行结构复用 .tp-row（缩进/行高与内容行一致），
   颜色取次要文本色，单行截断。 */
.tp-empty{color:var(--dsw-alias-label-tertiary,#888);font-size:11px;line-height:16px}
/* 行内图标/任务 id/领取者：共享任务行专用 */
.tp-icon{flex:none;width:10px;text-align:center;color:var(--dsw-alias-label-tertiary,#888);font-size:10px;line-height:16px}
/* X9：行图标三色（对齐官方 StateDot 的 ongoing/done/idle）。
   running=蓝（同「（正在运行）」后缀色系）；done=绿（完成）；idle=次要文本灰（未运行/中断）。
   external 静态行不套这三个 class（渲染端跳过），保持旧灰。 */
.tp-icon-running{color:var(--dsw-alias-state-business-primary,#4a8cff)}
.tp-icon-done{color:var(--dsw-alias-state-success-primary,#22a06b)}
.tp-icon-idle{color:var(--dsw-alias-label-tertiary,#888)}
/* X17：台账 error 行的 ✕ 图标色（对齐 StateDot 的 error 态；token 缺失时红兜底）。 */
.tp-icon-error{color:var(--dsw-alias-state-danger-primary,#e5484d)}
/* 【变更 2026-11-28 启动恢复检查】手动中止（stopReason=aborted + send_interrupt 中断记账
   在案）的 ⏹ 图标色：灰/橙警示（对齐 .tp-task-health 的 warning 色系，区别于绿的完成、
   红的报错——中止是「用户/系统主动收场」，用次级警示色；token 缺失时 #c47f17 兜底）。 */
.tp-icon-aborted{color:var(--dsw-alias-state-warning-primary,#c47f17)}
.tp-task-id{flex:none;max-width:72px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary,#888);font-size:10px;line-height:16px}
.tp-shared-task-row .tp-text{flex:1}
.tp-owner{flex:none;max-width:96px;margin-left:auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-caption,#999);font-size:10px;line-height:16px}
/* X16：stale 共享任务标注（任务 in_progress 但 owner 子代理已结束）——小号警示色、
   不换行、跟在 owner 之后；灰/警示（不抢行），只提示，不改任务状态。 */
.tp-task-health{flex:none;max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-left:2px;color:var(--dsw-alias-state-warning-primary,#c47f17);font-size:10px;line-height:16px}
/* U3（Issue#2）：共享任务行三态标记（未认领 / 认领超时 / 待收尾）。
   与 .tp-task-health 同族（10px、单行、不换行、不抢行），但语义是「状态」不是「死任务原因」：
   · 未认领   —— warning 黄（与 .tp-paused / ⏹ 同色系）；
   · 认领超时 —— 加深强调：升到 danger 色 + 加粗（比未认领更该被看见，但不是报错）；
   · 待收尾   —— warning 黄（干完了没记账，提示主模型收尾）。
   时长（「已等 N分N秒」）来自 facts 契约键 teamPreflightUnclaimed；键缺失时只显示状态词。 */
.tp-task-state{flex:none;max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-left:2px;font-size:10px;line-height:16px;font-variant-numeric:tabular-nums}
.tp-task-state-unclaimed{color:var(--dsw-alias-state-warning-primary,#c47f17)}
.tp-task-state-overdue{color:var(--dsw-alias-state-danger-primary,#e5484d);font-weight:600}
.tp-task-state-awaiting-close{color:var(--dsw-alias-state-warning-primary,#c47f17)}
/* 待领取组行没有 owner 列（owner 恒空），三态标记直接靠右对齐，避免和 subject 挤在一起。 */
.tp-shared-task-row.tp-unclaimed .tp-task-state{margin-left:auto}
/* 最近一轮：行整体降噪，状态点按任务状态显示 ○ / ✓ / ▸（未知不宣称完成）。 */
.tp-shared-task-row-past .tp-text{color:var(--dsw-alias-label-tertiary,#888)}
/* X10 修法三：「待领取」组标题行（组内小标题，复用节标题的降噪样式）。 */
.tp-group-head{padding:2px 2px 0;color:var(--dsw-alias-label-tertiary,#888);font-size:10px;line-height:14px}
/* X10 修法三：待领取行整体灰（○ 图标 + 文本降噪，与 idle 同色系）。 */
.tp-shared-task-row.tp-unclaimed .tp-text{color:var(--dsw-alias-label-tertiary,#888)}
/* X10 修法三：超出 MAX_UNCLAIMED_ROWS 的折叠行（与 .tp-fold 同款降噪；W5-P3-02 后 .tp-more 已删）。 */
.tp-fold{padding-left:12px;color:var(--dsw-alias-label-caption,#999);font-size:11px;line-height:16px}
/* X12：「+N 项」折叠行从死文本升级为原生 <button>（与子代理行 .tp-agent-button 同款）：
   Tab 可聚焦、focus-visible 保留焦点环、hover 轻背景；文本色继承 .tp-fold 的
   次要文本色（--dsw-alias-label-caption），不引入新颜色 token。 */
.tp-fold-button{display:inline-flex;align-items:center;border:0;background:transparent;padding:0;border-radius:4px;color:inherit;font:inherit;text-align:left;cursor:pointer}
.tp-fold-button:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12))}
.tp-fold-button:focus-visible{outline:1px solid var(--dsw-alias-state-business-primary,#4a8cff);outline-offset:1px}
.tp-agent-row-past .tp-text{color:var(--dsw-alias-label-tertiary,#888)}
.tp-icon.tp-status-icon{font-size:11px}
/* W8：正在运行的子代理行 —— 名字转主题蓝 + 后缀「（正在运行）」，余光可辨。 */
.tp-agent-running .tp-text,.tp-agent-running .tp-agent-primary{color:var(--dsw-alias-state-business-primary,#4a8cff)}
.tp-agent-note{flex:none;margin-left:2px;color:var(--dsw-alias-label-caption,#999);font-size:10px;line-height:16px;white-space:nowrap}
/* SR（2026-11-26）：疑似中断（stale running）—— 保留在列表、灰字提示，不用红色
   （不确定真死）；名字也不转 running 蓝，仅降噪为次要文本色。恢复新事件后自动复原。 */
.tp-agent-stale .tp-agent-primary{color:var(--dsw-alias-label-tertiary,#888)}
.tp-agent-stale .tp-agent-note{color:var(--dsw-alias-label-tertiary,#888)}
/* RW（2026-11-26）：回滚前批次 —— 回滚信号触发后仍保留显示的旧分支 agent 行。
   只降噪名字 + 行尾灰字徽标「（回滚前批次）」，不删行、不改任务状态
   （agentTeam 自标记为准，本插件不重复作废）。 */
.tp-agent-rewind .tp-agent-primary{color:var(--dsw-alias-label-tertiary,#888)}
.tp-agent-rewind-badge{flex:none;margin-left:2px;color:var(--dsw-alias-label-caption,#999);font-size:10px;line-height:16px;white-space:nowrap}
/* 子代理行（对齐官方 SubagentHeaderLineage）：双行主/副标签 + 右侧 tokens·时长。 */
.tp-agent-content{display:flex;flex-direction:column;justify-content:center;min-width:0;flex:1}
.tp-agent-primary{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tp-agent-secondary{margin-top:1px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-tertiary,#888);font-size:10px;line-height:13px}
.tp-agent-metrics{flex:none;margin-left:6px;color:var(--dsw-alias-label-tertiary,#888);font-size:10px;line-height:16px;white-space:nowrap;font-variant-numeric:tabular-nums}
/* W8（2026-12-08 用户反馈）：子代理行曾横向溢出 —— metrics/note 都是 flex:none + nowrap，
   名称列 .tp-agent-content 是 flex:1（basis 0%）+ min-width:0，数据一长名称列被压到 0 宽
   （隔离复测 contentW=0/8/11px，名字不可见），末项 note 再越出菜单内容右边界 1.4px，
   被 .tp-menu 的 overflow:auto 放大成底部横向滚动条。
   修法（用户要求「字数过多换行即可」）：允许行内换行 + 名称列保底 96px，
   tokens/时长与状态后缀换到次行；external 静态行同款处理。
   同日用户裁决删除面板行「模型档」小字（小字元素与规则已删，
   档位信息保留在 check 报告等 lib 侧），布局回到 1.1.1 的两行结构。 */
.tp-agent-button{flex-wrap:wrap}
.tp-agent-content{flex:1 1 auto;min-width:96px}
.tp-agent-row-static{flex-wrap:wrap}
.tp-agent-row-static .tp-text{flex:1 1 auto;min-width:96px}
/* 收起态：运行中的子代理数（可选增强，无运行中时不渲染）。 */
.tp-running{flex:none;color:var(--dsw-alias-state-business-primary,#4a8cff);font-size:10px;line-height:16px;white-space:nowrap}
/* NEW-6：收起态「N 已暂停」角标（warning token，与 ⏹ / .tp-icon-aborted 同色系）。
   需 :not(.tp-row) 限定：.tp-paused 同时是计划行的静态第四态 class，
   裸选择器会把计划行的文字也染成警告色。 */
.tp-paused:not(.tp-row){flex:none;color:var(--dsw-alias-state-warning-primary,#c47f17);font-size:10px;line-height:16px;white-space:nowrap}
/* NEW-10：头部「N 已停止」角标（error token，红；与 .tp-icon-error 同色系）。 */
.tp-stopped:not(.tp-row){flex:none;color:var(--dsw-alias-state-danger-primary,#e5484d);font-size:10px;line-height:16px;white-space:nowrap}
/* W11：头部「N 报错」角标（danger 红，与行内 ✕ .tp-icon-error 同色系）。
   与「N 运行中」「N 已暂停」「N 已停止」同排、可并存互不吞（收起态第四角标）。 */
.tp-error:not(.tp-row){flex:none;color:var(--dsw-alias-state-danger-primary,#e5484d);font-size:10px;line-height:16px;white-space:nowrap}
/* Issue#6 B′：面板「主模型亲做中」标注（lead 白名单外亲做 ≥3 次 + 板上仍有未领任务）。
   与「N 运行中」/「N 已暂停」同排（触发器角标位 + 展开菜单 head），warning 色系
   —— 它不是错误，是提醒用户「worker 闲置、主模型在干活」。facts 键缺失 → 不渲染。 */
.tp-hands-on:not(.tp-row){flex:none;color:var(--dsw-alias-state-warning-primary,#c47f17);font-size:10px;line-height:16px;white-space:nowrap}
/* W5-P3-02：回逆缺口——图标回逆位一直在渲染（tp-chevron）但 CSS 未定义。 */
.tp-chevron{flex:none;color:var(--dsw-alias-label-tertiary,#888);font-size:9px;line-height:16px}
/* 当前子代理：可点击行用原生 <button>，保留键盘焦点环。
   external 模式没有本地子会话 → 渲染静态行（无 button）。 */
.tp-agent-button{display:flex;align-items:center;gap:5px;min-width:0;flex:1;border:0;background:transparent;padding:0;border-radius:4px;color:inherit;font:inherit;text-align:left;cursor:pointer}
.tp-agent-button:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12))}
.tp-agent-button:focus-visible{outline:1px solid var(--dsw-alias-state-business-primary,#4a8cff);outline-offset:1px}
.tp-agent-row-static{color:var(--dsw-alias-label-tertiary,#888)}
@keyframes tp-pulse{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(1.45);opacity:.5}}
@keyframes tp-sweep{0%{background-position:-180px 0}100%{background-position:180px 0}}
@keyframes tp-flash{0%{background-color:var(--dsw-alias-state-success-tertiary,rgba(34,160,107,.2))}100%{background-color:transparent}}
/* 减少动态效果：用**渲染树真实存在的属性**做选择器。
   旧写法用的 .tp-panel 是历史类名（渲染端从没用过，W5-P3-02 已连同死 CSS 删除），
   用它会让整条媒体查询命中 0 个元素 —— 动画对这类用户永不降级。
   data-team-preflight-progress 同时出现在收起态根节点、展开态根节点、
   触发器与 portal 到 body 的菜单上，覆盖所有动画载体。 */
@media (prefers-reduced-motion:reduce){[data-team-preflight-progress],[data-team-preflight-progress] *{animation:none!important;transition:none!important}}
`

    /**
     * 一次性注入样式（多实例/多次挂载不会重复插入）。
     *
     * B-03：元素带 `data-plugin` 标记。卸载钩子按标记精确清理，
     * 不会误删别人的 <style>，也不会在禁用插件后留下无主样式。
     */
    function ensureStyle() {
      try {
        if (typeof document === 'undefined') return
        if (document.getElementById(STYLE_ID) !== null) return
        const element = document.createElement('style')
        element.id = STYLE_ID
        element.setAttribute('data-plugin', PLUGIN_ID)
        element.textContent = CSS
        document.head.appendChild(element)
      } catch { /* 样式注入失败不应影响面板逻辑 */ }
    }

    /** 移除本插件注入的样式（只删带本插件标记的那一份）。 */
    function removeStyle() {
      try {
        if (typeof document === 'undefined') return
        const element = document.getElementById(STYLE_ID)
        if (element === null || element === undefined) return
        if (typeof element.getAttribute === 'function'
          && element.getAttribute('data-plugin') !== PLUGIN_ID) return
        if (typeof element.remove === 'function') element.remove()
        else element.parentNode?.removeChild?.(element)
      } catch { /* 清理失败无害：下次挂载仍会复用/重建 */ }
    }

    /**
     * 从 todos 计算进度。纯函数，便于单测。
     *
     * B-02：百分比用**整数运算向下取整**，不用 Math.round。
     *   - Math.round 让 199/200 = 99.5 显示成 100% —— 明明没做完却报完成、还转绿。
     *   - 先做浮点除法再取整也不安全：29/100 * 100 在 IEEE754 下是 28.999…，
     *     floor 会得到 28。先乘 100（整数）再除，既无精度损失也无偏差。
     * 因此 percent === 100 当且仅当 completed === total。
     *
     * @param {unknown} todos - 官方 todos 投影的值（数组或 null）
     * @returns {{list: Array<{content: string, status: string}>, total: number, completed: number, active: number, pending: number, percent: number}}
     */
    function computeProgress(todos) {
      const list = Array.isArray(todos)
        ? todos.filter((todo) => todo !== null && typeof todo === 'object'
            && typeof todo.content === 'string' && todo.content.trim().length > 0)
        : []
      let completed = 0
      let active = 0
      let pending = 0
      for (const todo of list) {
        // displayStatus 优先：陈旧列表里的 in_progress 被降级为 paused，
        // 进度统计按「未完成」算——paused 计入 pending（未完成）桶，
        // 没有独立的 paused 计数（返回值只有 completed/active/pending 三桶）。
        const s = todo.displayStatus ?? todo.status
        if (s === 'completed') completed += 1
        else if (s === 'in_progress') active += 1
        else pending += 1
      }
      const total = list.length
      // 整数除法 + floor：只有全完成才 100%，其余一律向下取整（199/200 → 99%）
      const percent = total === 0 ? 0 : Math.floor((completed * 100) / total)
      return { list, total, completed, active, pending, percent }
    }

    /**
     * 子代理完成度（**顶部进度条 / 「N/M · P%」的数据源**）。纯函数，绝不抛错。
     *
     * ── 为什么换口径（2026-11-26 用户原话）────────────────
     * 「多少个 agent 完成了就进度多少就行，进度和主模型的任务进度显示一样的，
     *  这就导致了很少情况是完成 100%。那不如换成子 agent 完成任务进度」
     * 旧口径 percent = todos.completed / todos.total 量的是**主模型计划**的
     * 完成度：本轮计划永远滚动挂着 pending / active 条目，实测几乎从不到 100%，
     * 进度条长期停在中间，用户读不出「这轮到底跑完没有」。
     *
     * ── 口径定义（与派遣列表 **同源同批**，不引入第二套分类）──────
     *   total     = agents.length（调用方传 displayAgents —— 就是
     *               「当前/最近派遣」列表 renderAgentsSection 渲染的**那一批**，
     *               由 displayBatchesOf / currentAgentsOf / lastRound 归集；
     *               纪元切轮后新轮从 0 重新计，旧轮整批退出）
     *   completed = 该批里 isAgentCompleted() 为真的 agent —— 即行上是绿 ✓
     *               「（已完成）」的那些（不在跑 + lastTurnCompleted === true）
     *   running   = isRunning() 为真的 agent —— **正在跑的一律算未完成**
     *   stale     = isRunning() 为真但 staleRunningOf() 为真的 agent（疑似中断）
     *               —— 归「未完成」（没 settled，不算完成），但**不算在跑**：
     *               不进 runningIds / 不阻断后续批空闲切轮；仅记录 staleIds 供接口复用。
     *   percent   = Math.floor(completed * 100 / total)（整数运算，防浮点；
     *               与 computeProgress 同款，只有全完成才是 100%）
     *
     * 于是「N/M · P%」里的 N 与用户在列表里数到的 ✓ 行数**永远一致**：
     * 一个数据源（displayAgents）喂两个渲染（汇总条 + 列表行），不许两套计算。
     * 中断的子代理（lastTurnCompleted !== true）不计完成 —— 行上是灰 ○，
     * 汇总条也就不会替它宣称完成。
     *
     * ── total === 0 的默认值：0%（空条 + 「0/0 · 0%」）──────────
     * 没派发过子代理 ≠ 全部完成；画满 100% 会被读成「做完了」。0% 与
     * W6「面板常驻」+ 10j「从没派发 → 0/0」的既有语义一致。
     *
     * @param {unknown} agents - 轮内 agents（displayAgents）
     * @param {unknown} summaries - useSessions(state => state.byId) 的返回值
     * @param {unknown} [now] - 当前毫秒时间戳（stale 判据用；缺省用 Date.now()）
     * @param {unknown} [ledgerStatus] - ledgerStatusOf(subagentLedgerSnapshot) 的 Map。
     *   W5-P1-02：台账通道的「确切完成」于此并入 completed，与
     *   行渲染 agentRowStateOf 共用 ledgerCompletedOf（同源不两套）；
     *   缺省 / undefined = 旧行为（仅摘要通道）。
     * @returns {{total: number, completed: number, running: number, percent: number,
     *   completedIds: Set<string>, runningIds: Set<string>,
     *   staleIds: Set<string>, stale: number,
     *   pausedIds: Set<string>, paused: number, orphanIds: Set<string>,
     *   errorIds: Set<string>, error: number}}
     *   NEW-6：pausedIds/paused = 被用户叫停（ledgerPausedOf）的集合与计数 ——
     *   供收起态「N 已暂停」角标与读屏文案使用，与行 ⏹ / 顶部进度同源。
     *   NEW-8：orphanIds = 孤儿运行（已停止但台账 open）集合 —— 供死任务提示同源。
     *   W11：errorIds/error = 确切报错的子代理集合与计数 —— 判据与行渲染
     *   agentRowStateOf 的报错分支逐字同源（status==='error' 且 endedAt/errorAt
     *   任一在场），供收起态「N 报错」角标与读屏文案使用；报错计未完成，
     *   不进 completed 分子（percent 不虚增）。
     */
    function agentProgressOf(agents, summaries, now, ledgerStatus, statuses) {
      const list = Array.isArray(agents) ? agents : []
      let total = 0
      let completed = 0
      let running = 0
      const completedIds = new Set()
      const runningIds = new Set()
      // NEW-6：用户叫停集合（收起态角标的唯一数据源；不另起一套遍历）。
      const pausedIds = new Set()
      // NEW-8：孤儿运行集合（台账 open 无 end + 摘要可读但无 active）——
      // 供共享任务死任务提示 taskHealthOf 使用（同一遍遍历，不另算）。
      const orphanIds = new Set()
      // W11：确切报错集合（收起态「N 报错」角标的唯一数据源；不另起一套遍历）。
      // 判据与行渲染 agentRowStateOf 的报错分支逐字同源，报错不等于完成、
      // 也不等于用户叫停 —— 旧实现四类都不进，收起态没有任何角标，报错被吞。
      const errorIds = new Set()
      // SR：疑似中断集合 —— 归「未完成」，但**不算在跑**（给后续批空闲切轮留接口：
      // stale 不阻断「批空闲」判定；也不进「N 运行中」角标，因为它实际很可能已死）。
      const staleIds = new Set()
      for (const agent of list) {
        // total 按数组长度计（= 列表行数）；脏条目算未完成，绝不虚增完成数。
        total += 1
        if (agent === null || typeof agent !== 'object' || Array.isArray(agent)) continue
        if (typeof agent.id !== 'string' || agent.id === '') continue
        if (isRunning(summaries, agent.id, statuses) === true) {
          // SR：疑似中断（双时间源都静默超阈值）→ 计入 staleIds、**不**计入 running；
          // 也不落入下面的 completed（它没 settled，不可能完成）→ 天然算未完成。
          // 这样 percent 不到 100%（没假装完成），但 anyRunning 不为真（不阻断切轮）。
          if (staleRunningOf(summaries, agent.id, now, undefined, statuses) === true) {
            staleIds.add(agent.id)
            continue
          }
          running += 1
          runningIds.add(agent.id)
          continue
        }
        const summary = (summaries !== null && summaries !== undefined
          && typeof summaries === 'object' && !Array.isArray(summaries))
          ? summaries[agent.id]
          : undefined
        // W5-P1-02：完成判定与行渲染同源 —— 摘要通道（isAgentCompleted）**或**
        // 台账通道（ledgerCompletedOf：status=completed + endedAt 非空 + 不在跑）任一为真。
        // 上方 running 分支已 continue，走到这里 running 恒 false → 台账判据与行
        // 状态逐字一致；否则「0/1 · 0%」会与列表里的 ✓ 同屏。
        const ledger = ledgerFactOf(ledgerStatus, agent.id)
        // W11：确切报错（与行渲染 agentRowStateOf:8566 的报错分支逐字同源）——
        // 先收 errorIds 再 continue：报错既不进 completed（不虚增百分比），
        // 也不进 paused/orphan（行上是 ✕ 报错，收起态必须是「N 报错」）。
        // 判据只认已收场/已留错误的行：error 且 endedAt 或 errorAt 任一非空。
        if (ledger !== null && typeof ledger === 'object'
          && ledger.status === 'error' && (ledger.endedAt != null || ledger.errorAt != null)) {
          errorIds.add(agent.id)
          continue
        }
        // NEW-8：孤儿运行记入 orphanIds（不影响完成度；它本就不完成）。
        if (ledgerOrphanStoppedOf(ledger, false, statusReadableOf(summaries, agent.id, statuses)) === true) {
          orphanIds.add(agent.id)
        }
        // NEW-5：用户叫停的 run（completed/ended + interruptAt）不计完成 ——
        // 行上是 ⏹「已暂停」，顶部 N/M 与标题也不得宣称完成/已结束。
        // NEW-6：同时计入 pausedIds/paused（收起态角标用）。
        if (ledgerPausedOf(ledger, false) === true) {
          pausedIds.add(agent.id)
          continue
        }
        if (isAgentCompleted(agent.mode, false, summary) === true
          || ledgerCompletedOf(ledger, false) === true) {
          completed += 1
          completedIds.add(agent.id)
        }
      }
      // 整数除法 + floor：只有 completed === total（且 total > 0）才 100%。
      const percent = total === 0 ? 0 : Math.floor((completed * 100) / total)
      return { total, completed, running, percent, completedIds, runningIds, staleIds, stale: staleIds.size,
        pausedIds, paused: pausedIds.size, orphanIds, errorIds, error: errorIds.size }
    }

    /** 把状态规整成三个合法 class 之一。 */
    function normalizeStatus(status) {
      if (status === 'completed') return 'completed'
      if (status === 'in_progress') return 'in_progress'
      if (status === 'paused') return 'paused'
      return 'pending'
    }

    /**
     * 记住「本会话最后一次见到的 todo 列表」—— 解决 `todos` 投影每轮清空的问题。
     *
     * ── 问题 ─────────────────────────────────────────
     *
     * 官方 `dsh-tool-todo` 的投影在**每个 turn 开始时重置为 null**：
     *     apply: (state, event) => {
     *       if (event.type === 'todo/write') return event.data.todos
     *       if (event.type === 'turn/start') return null    // ← 每轮清空
     *       return state
     *     }
     * 于是面板只在「模型这一轮刚写过 todo」时可见，跨轮立即消失 ——
     * 用户实测反馈「像随机唤醒」「动画看不到」正是这个原因。
     *
     * ── 为什么不改用 agentTeam（曾经试过，已回退）──────
     *
     * `agentTeam` 确实是持久投影，但它是**共享任务板**：
     *   - 官方 Users 图标菜单里已经渲染了同一份数据，重复展示
     *   - 它跨会话累积，会带出几十条历史任务，不是「本次进度」
     *   - 用户要的是**主 agent 自己的**计划，不是团队调度板
     * 所以数据源必须是 `todos`（模型自己的 todo_write 计划）。
     *
     * ── 解法：粘性记忆 ────────────────────────────────
     *
     * 投影回到 null 时不立刻放弃，而是**沿用上一次非空列表**。
     * 生命周期由「本会话最近一次 todo/write」界定，而不是 turn：
     *   - 模型写新 todo → 覆盖（这是权威值）
     *   - 投影变 null（新 turn 开始）→ 沿用旧值，面板不闪
     *   - 换会话 → **换键隔离**（旧会话的粘性值保留至 STICKY_MAX 的 FIFO 淘汰），
     *     并非立即清空；仅**卸载插件**时才 clearStickyTodos() 全部清空
     *
     * 为什么这是安全的：todo_write 是整表替换，模型每次都会重发完整列表；
     * 粘性值只会被**更新的**权威值覆盖，不会被陈旧数据污染。
     * 代价是「上一轮的计划在本轮开头仍可见」—— 这正是用户想要的
     * （否则并发时他看不到任何进度）。
     */
    const STICKY_MAX = 32
    let stickyByScope = new Map()

    /**
     * 退化作用域键：拿不到 sessionId 时的**单一全局键**（刻意保留的遗留兼容）。
     *
     * ⚠ A-18（批次 1 修复）：该键是跨会话共享的 —— 一旦落到它，两个会话就共用
     * 同一份粘性 todos / 轮边界 / 确认纪元。轮边界有 catalogContinuous 守卫挡住
     * 大部分情况，**纪元没有**（A 的确认会清空 B 的面板）。故所有「纪元」相关
     * 路径在降级作用域下必须停用（见 displayBatchesOf 与 ProgressPanel）。
     */
    const GLOBAL_SCOPE_KEY = '__global__'

    /** 取粘性作用域键：优先真实 sessionId，测试可注入 __scopeId；都缺失时退化为单一全局键。 */
    function stickyKeyOf(props) {
      // 宿主 conversation.session.header.actions 槽位传入的是 sessionId（不是
      // __scopeId）。只读 __scopeId 会让生产环境所有会话都落到 __global__，
      // 于是会话 A 的 todo 粘进会话 B（跨会话串味 + 内存常驻）。
      const scope = props?.sessionId ?? props?.__scopeId
      return typeof scope === 'string' && scope !== '' ? scope : GLOBAL_SCOPE_KEY
    }

    // ── localStorage 持久化底座（缺陷一/二共用）────────────────────────
    //
    // 宿主重启会重置模块内存（stickyByScope / lastRoundByScope 全空），并把所有
    // 子会话 subagentTiming.settledMs 重置为「距重启时刻」（实测：21:37 结束的
    // agent 重启后 settledMs=27s / 38s）——客户端内存与 timing 基准同时不可靠。
    // 故把两样「跨重启仍要保留」的东西落 localStorage：
    //   ① 轮边界（tp-round-boundary:<scope>）—— 钳制因 timing 重置而过度链合的轮起点；
    //   ② 粘性 todos 快照（tp-sticky-todos:<scope>）—— 重启后进度不再 0/0。
    // 与 01-route-badge/client.js 同款惯例：自有键、读写一律 try/catch；不可用
    // （隐私模式 / 老宿主 / SSR）时静默降级为纯内存行为，绝不抛错。
    const TODO_STORAGE_PREFIX = 'tp-sticky-todos:'

    /** JSON.parse 的安全封装：脏值 / 空串 → null，绝不抛错。 */
    function parseJson(raw) {
      if (typeof raw !== 'string' || raw === '') return null
      try { return JSON.parse(raw) } catch { return null }
    }

    /** 读一个 localStorage 键；不可用 / 抛错 → null（绝不抛错）。 */
    function storageGet(key) {
      try {
        if (typeof window === 'undefined' || window === null) return null
        const ls = window.localStorage
        if (ls === null || ls === undefined) return null
        const raw = typeof ls.getItem === 'function' ? ls.getItem(key) : null
        return typeof raw === 'string' ? raw : null
      } catch { return null }
    }

    /** 写一个 localStorage 键；不可用 / 抛错 → false（绝不抛错）。 */
    function storageSet(key, value) {
      try {
        if (typeof window === 'undefined' || window === null) return false
        const ls = window.localStorage
        if (ls === null || ls === undefined) return false
        if (typeof ls.setItem !== 'function') return false
        ls.setItem(key, value)
        return true
      } catch { return false }
    }

    /** 精确删除一个 localStorage 键（前缀匹配会误删同前缀的兄弟键）。静默，绝不抛错。 */
    function storageRemove(key) {
      try {
        if (typeof window === 'undefined' || window === null) return
        const ls = window.localStorage
        if (ls === null || ls === undefined) return
        if (typeof ls.removeItem !== 'function') return
        ls.removeItem(key)
      } catch { /* 静默降级 */ }
    }

    /** 删除所有以 prefix 开头的 localStorage 键（卸载插件清粘性快照用）。静默。 */
    function storageRemoveByPrefix(prefix) {
      try {
        if (typeof window === 'undefined' || window === null) return
        const ls = window.localStorage
        if (ls === null || ls === undefined) return
        if (typeof ls.key !== 'function' || typeof ls.length !== 'number') return
        const keys = []
        for (let i = 0; i < ls.length; i += 1) {
          const k = ls.key(i)
          if (typeof k === 'string' && k.indexOf(prefix) === 0) keys.push(k)
        }
        for (const k of keys) { if (typeof ls.removeItem === 'function') ls.removeItem(k) }
      } catch { /* 静默降级 */ }
    }


    // ── 用户并发确认纪元（M11 用户设计转向 2026-11-25 09:40）──────────────
    //
    // 轮次边界的确定性事实源：用户「开启新一轮并发」的确认时刻。宿主侧由
    // gate.mjs 的 confirmationEpochs 记录，经 subagentRoundEpoch 投影送到浏览器
    // （见 lib/projection.mjs）。确认是历史事实，跨重启有效 —— 故这里同步落
    // localStorage（新 key tp-confirm-epoch:<scope>，与 M8 轮边界同款 try/catch），
    // 重启后投影尚未加载时用持久值兜底。
    //
    // 优先级：投影值（实时、权威）> localStorage（重启兜底）；多个纪元取「更晚的
    // epochTime」（多次确认取最近一次，返修轮再确认 → 重开新轮，符合用户语义）。
    const CONFIRM_EPOCH_PREFIX = 'tp-confirm-epoch:'

    /** 纪元存储键（与 stickyKeyOf 同作用域：sessionId 优先，缺省 __global__）。 */
    function confirmEpochKeyOf(scope) {
      const id = typeof scope === 'string' && scope !== '' ? scope : GLOBAL_SCOPE_KEY
      return CONFIRM_EPOCH_PREFIX + id
    }

    /**
     * 该作用域是否为**退化**（共享）作用域 —— A-18。
     *
     * 退化作用域下会话之间共用同一个 localStorage 键，纪元过滤会跨会话串味
     * （A 的确认清空 B 的面板）。纪元是三项共享状态里最危险的一项，故在此
     * 单独给出判据，让纪元路径整体停用（轮边界另有 catalogContinuous 守卫）。
     *
     * @param {unknown} scope - stickyKeyOf 的返回值
     * @returns {boolean} true = 退化作用域，纪元路径必须停用
     */
    function isDegradedScope(scope) {
      return typeof scope !== 'string' || scope === '' || scope === GLOBAL_SCOPE_KEY
    }

    /** 规整一个纪元对象（脏值 → null）。{ epochTime, seq }。绝不抛错。 */
    function normalizeEpochValue(value) {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
      if (typeof value.epochTime !== 'number' || !Number.isFinite(value.epochTime)) return null
      const seq = typeof value.seq === 'number' && Number.isFinite(value.seq) ? value.seq : 0
      return { epochTime: value.epochTime, seq }
    }

    /** 解析持久纪元；脏值 / 缺 epochTime → null。绝不抛错。 */
    function parseConfirmEpoch(raw) { return normalizeEpochValue(parseJson(raw)) }

    /** 读持久纪元（无 / 脏 → null）。绝不抛错。 */
    function readConfirmEpoch(scope) { return parseConfirmEpoch(storageGet(confirmEpochKeyOf(scope))) }

    /** 写持久纪元（去抖：值未变不重写）。绝不抛错。 */
    function writeConfirmEpoch(scope, epoch) {
      const norm = normalizeEpochValue(epoch)
      if (norm === null) return
      const existing = readConfirmEpoch(scope)
      if (existing !== null && existing.epochTime === norm.epochTime && existing.seq === norm.seq) return
      storageSet(confirmEpochKeyOf(scope), JSON.stringify(norm))
    }

    /**
     * 合并「投影纪元」与「持久纪元」→ 生效纪元。纯读 + 受控持久化。绝不抛错。
     *
     * - 投影有值 → 与持久值按（epochTime，同刻再比 seq）取更晚者为生效值；
     * - 投影无值（重启后未加载）→ 用持久值；
     * - 都没有 → null（本会话从未确认过并发）。
     *
     * 写盘方向（V11 报告 R2 修复）：**只有投影纪元更晚**（epochTime 更大，或同刻
     * seq 更大）才落盘——即投影确实是更新的事实时才回写。投影较旧（重启后投影还没
     * 追上 / 多标签页另一窗已写更晚纪元 / 系统时钟回拨）时保留持久值不动；否则会用
     * 旧投影把更晚的持久纪元覆盖回退（V11 A6/A7：持久 E5000 被旧投影 E1000 覆盖，
     * 下一次解析回退 E1000）。
     */
    /** 纪元 a 是否晚于 b（epochTime 优先，同刻比 seq）。 */
    function newerEpochOf(a, b) {
      return a.epochTime > b.epochTime || (a.epochTime === b.epochTime && a.seq > b.seq)
    }

    /**
     * 合并「投影纪元 / 磁盘纪元 / 持久纪元」→ 生效纪元。纯读 + 受控持久化。绝不抛错。
     *
     * P2（任务-52）三层结构：投影（实时，宿主 view 已内嵌磁盘兜底）> 磁盘
     * （subagentLedgerSnapshot 快照内嵌的宿主纪元，独立投影通道）> localStorage
     * （最后兜底）。三层取「更晚者」（epochTime，同刻比 seq）——多次确认取最近一次。
     *
     * 写盘方向（V11 R2 规则扩展到磁盘层）：只有胜者比持久值**更晚**才落盘；
     * 胜者较旧（重启后投影/磁盘还没追上 / 多标签页已写更晚纪元 / 时钟回拨）时
     * 保留持久值不动，防止旧值覆盖回退（V11 A6/A7）。
     * 两参调用（diskValue 缺省）→ 行为与 P2 之前完全一致（三层退两层）。
     */
    function resolveConfirmEpoch(projectionValue, scope, diskValue) {
      const fromProjection = normalizeEpochValue(projectionValue)
      const fromDisk = normalizeEpochValue(diskValue)
      const stored = readConfirmEpoch(scope)
      let best = stored
      if (fromProjection !== null && (best === null || newerEpochOf(fromProjection, best))) best = fromProjection
      if (fromDisk !== null && (best === null || newerEpochOf(fromDisk, best))) best = fromDisk
      if (best !== null && best !== stored) writeConfirmEpoch(scope, best)
      return best
    }

    /** 取纪元的 epochTime（无效 → null）。 */
    function epochTimeOf(epoch) {
      if (epoch === null || typeof epoch !== 'object' || Array.isArray(epoch)) return null
      const t = epoch.epochTime
      return typeof t === 'number' && Number.isFinite(t) ? t : null
    }

    /**
     * entries 中第一个**正在运行**（timing.active）的条目下标；没有 → -1。
     * 纯函数，绝不抛错。
     *
     * A-20 自愈用：时钟回拨后纪元硬过滤会把回拨后派发的 agent 全部误判为
     * 「确认前」→ 面板清空。只要还有在跑者，就不能显示为空。
     */
    function firstRunningIndexOf(entries, summaries, ledgerFacts, now) {
      const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
      const n = Array.isArray(entries) ? entries.length : 0
      for (let index = 0; index < n; index += 1) {
        const entry = entries[index]
        if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue
        if (isRunning(summaries, entry.id) === true) return index
        // BIP-2：摘要读不到时，磁盘台账里「未收工 run」同样算在跑（跨重启事实）。
        // W5-P2-05：判态与 settleFactOf 同源 —— 只有 settleFactFromLedger 判
        // kind==='running' 才算在跑；老孤儿 open（stale）与 errorAt 报错（settled）
        // 都不算，否则确认卡后的 A-20 救援会把早已收工的旧 agent 拉回显示。
        const fact = ledgerFactOf(ledgerFacts, entry.id)
        if (fact !== null && fact.open === true
          && settleFactFromLedger(fact, at).kind === 'running') return index
      }
      return -1
    }

    /**
     * 纪元 → 轮起点下标：entries（createdAt 升序）中第一个 createdAt >= epochTime
     * 的条目。全部早于纪元 → 返回 entries.length（清空：确认后尚无新 agent）。
     * 纯函数，绝不抛错。
     */
    function roundStartByEpoch(entries, epochTime) {
      const n = Array.isArray(entries) ? entries.length : 0
      if (typeof epochTime !== 'number' || !Number.isFinite(epochTime)) return 0
      for (let index = 0; index < n; index += 1) {
        const entry = entries[index]
        if (entry !== null && typeof entry === 'object' && typeof entry.createdAt === 'number'
          && Number.isFinite(entry.createdAt) && entry.createdAt >= epochTime) return index
      }
      return n
    }

    // ── P2 磁盘台账（subagentLedgerSnapshot 投影）规整 ──────────────────
    //
    // 快照值 { epoch, agents }：宿主侧从 epochs.jsonl + ledger.jsonl 重建（gate 缓存，
    // 引用稳定）。这里做浏览器侧的第二道脏值防御（wire.viewSchema.parse 之外）。

    /** 规整磁盘台账快照：null / undefined / 非对象 / 数组 → null。绝不抛错。 */
    function normalizeLedgerSnapshot(value) {
      if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) return null
      return value
    }

    /**
     * 磁盘台账快照 → catalog 形状行（displayBatchesOf 数据源双轨的「磁盘」轨）。
     * 脏行丢弃：id 非空字符串 + createdAt 有限数字才收；name 缺失用 id、mode 缺失用 unknown。
     * 纯函数，绝不抛错。
     */
    function ledgerAgentsOf(value) {
      const snap = normalizeLedgerSnapshot(value)
      const rows = snap !== null && Array.isArray(snap.agents) ? snap.agents : null
      if (rows === null) return []
      const out = []
      for (const row of rows) {
        if (row === null || typeof row !== 'object' || Array.isArray(row)) continue
        if (typeof row.id !== 'string' || row.id === '') continue
        if (typeof row.createdAt !== 'number' || !Number.isFinite(row.createdAt)) continue
        const name = typeof row.name === 'string' && row.name.trim() !== '' ? row.name.trim() : row.id
        const mode = typeof row.mode === 'string' && row.mode !== '' ? row.mode : 'unknown'
        out.push({ id: row.id, name, mode, createdAt: row.createdAt })
      }
      return out
    }

    /** 磁盘快照内嵌的宿主纪元（三层合并的「磁盘」层）。脏值 → null。绝不抛错。 */
    function ledgerEpochOf(value) {
      const snap = normalizeLedgerSnapshot(value)
      if (snap === null) return null
      return normalizeEpochValue(snap.epoch)
    }

    /**
     * 磁盘台账快照 → **每个 agent 的收工事实**（BIP-2：跨重启可用的 settle 事实源）。
     *
     * 为什么需要（2026-11-26 用户重启复验失败：显示 9 个旧轮）：批空闲判据的时间源
     * 是「子会话的收工时刻」。宿主重启后浏览器侧 `useSessions.byId` **可能还没有这些
     * 子会话**（或 timing 投影尚未加载）→ settleFactOf 全部 unknown → 前缀一上来就
     * blocked → 切点算不出来 → 面板回退到卡片纪元起点（9 个）。
     * 而本插件宿主侧台账（`ledger.jsonl`，经 subagentLedgerSnapshot 投影送达浏览器）
     * 记了每次派发的 start/end，**是跨重启不变的磁盘事实**，且不依赖客户端会话存储。
     *
     * 行形状（gate.mjs buildLedgerSnapshot）：{ id, name, mode, createdAt, endedAt, status }，
     * **一行一个 run**（同一 agent 续跑可能多行）：
     *   · 任一行 `endedAt === null` → 该 agent 仍有未收工的 run → open=true（视作在跑，
     *     保护性阻断切轮，绝不把在跑者切出显示）；
     *   · 全部行都有 endedAt → 取**最晚** endedAt 作收工时刻。
     * 脏行（非对象 / id 空 / endedAt 非有限数且非 null）丢弃。
     *
     * @param {unknown} value - subagentLedgerSnapshot 投影值
     * @returns {Map<string, {open: boolean, endedAt: number|null}>}
     */
    function settleFactsOf(value) {
      // BIP5：一行一个 run，同一 agent 可能多行 —— 只有**最新一次 run** 代表它现在的状态。
      // 旧口径「任一行未收工 → 在跑」会把宿主重启丢了 end 的**孤儿 run** 当成在跑，
      // 前缀被永久阻断（实测：trunc-cure 17:10 的孤儿 run 让面板卡在 trunc-cure，
      // 22:24 的新批再也切不出来）。故带 createdAt 的行按「最晚 run」判态；
      // 无 createdAt 的旧形态（v1 / 裸数组）才退回「open 优先」的保守合并。
      const latestRun = new Map() // id -> { createdAt, endedAt|null, lastEndAt }
      const legacy = new Map()    // id -> { open, endedAt }
      // 【变更 2026-11-28 errorAt 贯通】agent/error 行的报错时刻随最新 run 记录：
      // 有限正数才认（脏值/缺失当没有）；输出 fact 仅在有值时带 errorAt 键（旧无错形状
      // 逐字不变）。最新 run 的 errorAt 覆盖更早 run 的（后写的报错更新）。
      const addRow = (id, createdAt, endedAt, errorAt) => {
        if (typeof id !== 'string' || id === '') return
        const hasEnd = typeof endedAt === 'number' && Number.isFinite(endedAt) && endedAt > 0
        const hasCreated = typeof createdAt === 'number' && Number.isFinite(createdAt)
        const hasError = typeof errorAt === 'number' && Number.isFinite(errorAt) && errorAt > 0
        if (hasCreated) {
          const current = latestRun.get(id)
          if (current === undefined || createdAt > current.createdAt) {
            latestRun.set(id, {
              createdAt,
              endedAt: hasEnd ? endedAt : null,
              lastEndAt: hasEnd ? endedAt : (current !== undefined ? current.lastEndAt : null),
              errorAt: hasError ? errorAt : (current !== undefined ? current.errorAt : null),
            })
          } else {
            // 更早的 run：只更新「历史最晚收工时刻」（供陈旧 open run 的兜底收工时刻用）
            if (hasEnd && (current.lastEndAt === null || endedAt > current.lastEndAt)) current.lastEndAt = endedAt
            if (createdAt === current.createdAt && !hasEnd && current.endedAt !== null) current.endedAt = null
            if (hasError && current.errorAt === null) current.errorAt = errorAt
          }
          return
        }
        const current = legacy.get(id)
        if (current === undefined) {
          legacy.set(id, hasEnd ? { open: false, endedAt } : { open: true, endedAt: null })
          return
        }
        if (current.open === true) return
        if (!hasEnd) { legacy.set(id, { open: true, endedAt: null }); return }
        if (endedAt > current.endedAt) legacy.set(id, { open: false, endedAt })
      }
      const visit = (node, depth) => {
        if (node === null || node === undefined || depth > 3) return
        // ④ JSON 字符串（老宿主 / 字符串化下发）→ 解析后再看
        if (typeof node === 'string') { visit(parseJson(node), depth + 1); return }
        // ③ 直接数组 [{ id|agentId, createdAt, endedAt }]
        if (Array.isArray(node)) {
          for (const row of node) {
            if (row === null || typeof row !== 'object' || Array.isArray(row)) continue
            addRow(row.id ?? row.agentId ?? row.childId, row.createdAt, row.endedAt ?? row.ended, row.errorAt)
          }
          return
        }
        if (typeof node !== 'object') return
        // ① 台账快照视图 { epoch, agents: [...] }（ledgerSnapshot 投影通道；行含 createdAt）
        if (Array.isArray(node.agents)) { visit(node.agents, depth + 1); return }
        // ② settle 事实摘要 { v:2, runs: [[id, createdAt, endedAt|null], ...] }
        //    v1（两元组）也接受 → 当 legacy（无 createdAt）处理
        if (Array.isArray(node.runs)) {
          for (const pair of node.runs) {
            if (!Array.isArray(pair) || pair.length < 2) continue
            if (pair.length >= 3) addRow(pair[0], pair[1], pair[2])
            else addRow(pair[0], undefined, pair[1])
          }
          return
        }
        // ⑤ 其它对象（如投影 state {sessionId,tick} / 未知形状）→ 忽略（空表，不抛错）
      }
      visit(value, 0)
      const out = new Map()
      for (const [id, fact] of legacy) { if (!latestRun.has(id)) out.set(id, fact) }
      for (const [id, run] of latestRun) {
        // 【变更 2026-11-28 errorAt 贯通】仅在有报错事实时附加 errorAt 键 ——
        // 无错行的 fact 形状与旧实现逐字相同（既有深比较断言不漂移）。
        const errorPart = (typeof run.errorAt === 'number' && Number.isFinite(run.errorAt) && run.errorAt > 0)
          ? { errorAt: run.errorAt }
          : {}
        out.set(id, run.endedAt === null
          ? { open: true, endedAt: null, startedAt: run.createdAt, lastEndAt: run.lastEndAt, ...errorPart }
          : { open: false, endedAt: run.endedAt, startedAt: run.createdAt, lastEndAt: run.lastEndAt, ...errorPart })
      }
      return out
    }

    /**
     * 兼容包装：ledgerSettleFactsOf = settleFactsOf（旧名保留给既有断言与调用点）。
     * @deprecated 用 settleFactsOf（BIP3 起同时接受摘要紧凑形态）
     */
    function ledgerSettleFactsOf(value) { return settleFactsOf(value) }

    /**
     * 合并多份 settle 事实表（BIP3：两条投影通道取并集，保守方向优先）。
     * 规则：任一份说「未收工（open）」→ open；都收工 → 取更晚 endedAt。
     * @param {...(Map|undefined|null)} maps
     * @returns {Map<string, {open: boolean, endedAt: number|null}>}
     */
    function mergeSettleFacts(...maps) {
      const out = new Map()
      // 【变更 2026-11-28 L5 W5-P1-01】errorAt 与 open/endedAt 改成**两段合并**：
      //   ① 先合报错事实（与 open/endedAt 无关）——任一份有则保留，两份都有取
      //      有限值中**更早**的那个（报错发生在先；旧注释承诺如此、旧实现却没做到）；
      //   ② 再按既有规则选基底：任一份 open → open；都收工 → 取更晚 endedAt。
      // 旧实现在 ① 之前就用 current.open===true 就 continue / out.set(id, fact)
      // 整条覆盖，于是「摘要通道（open:false、无 errorAt）在前 + 台账通道
      // （open+errorAt）在后」这一生产顺序（ProgressPanel 合并两通道的顺序）必然丢 errorAt
      // → settleFactFromLedger 仍判 running，报错 agent 阻断切轮最长 45 分钟。
      // 无报错事实时输出形状与旧实现逐字相同（既有深比较断言零漂移）。
      const errorAtOf = (fact) => (fact !== null && typeof fact === 'object'
        && typeof fact.errorAt === 'number' && Number.isFinite(fact.errorAt) && fact.errorAt > 0)
        ? fact.errorAt
        : undefined
      for (const map of maps) {
        if (!(map instanceof Map)) continue
        for (const [id, fact] of map) {
          const current = out.get(id)
          if (current === undefined) { out.set(id, fact); continue }
          const candidates = [errorAtOf(current), errorAtOf(fact)].filter((value) => value !== undefined)
          const mergedError = candidates.length === 0 ? undefined : Math.min(...candidates)
          let base = current
          if (current.open !== true) {
            if (fact.open === true) base = fact
            else if (fact.endedAt > current.endedAt) base = fact
          }
          if (base === current) {
            // 基底不变：errorAt 也一致 → 原对象直通（引用/形状零变化）。
            if (mergedError === undefined ? current.errorAt === undefined : current.errorAt === mergedError) continue
            out.set(id, mergedError === undefined ? current : { ...current, errorAt: mergedError })
            continue
          }
          out.set(id, mergedError === undefined ? base : { ...base, errorAt: mergedError })
        }
      }
      return out
    }

    /** 取某 agent 的台账收工事实（ledgerSettleFactsOf 的 Map；缺失 / 脏 → null）。 */
    function ledgerFactOf(ledgerFacts, agentId) {
      if (typeof agentId !== 'string' || agentId === '') return null
      if (ledgerFacts instanceof Map) {
        const fact = ledgerFacts.get(agentId)
        return fact === undefined ? null : fact
      }
      if (ledgerFacts !== null && typeof ledgerFacts === 'object' && !Array.isArray(ledgerFacts)) {
        const fact = ledgerFacts[agentId]
        return fact === undefined ? null : fact
      }
      return null
    }

    /**
     * X16 共享任务行交叉检测（②）：subagentLedgerSnapshot 投影 → **每 agent 的
     * 最新状态行**（status + endedAt）。与 settleFactsOf 的区别：settleFacts 只
     * 折叠出 open/endedAt（收工事实），这里保留 ledger 行的 status 原值 ——
     * 官方 agentTeam 的共享任务只读透传、异常收场的任务可能永远停在 in_progress，
     * 需要用「owner 子代理已结束」来提示死任务（只提示，不改任务状态）。
     *
     * 行口径（同 ledgerAgentsOf 的脏值防御，另认 status/endedAt）：
     *   - 快照形状三兼容：{epoch, agents:[...]} / 裸数组 / JSON 字符串（同 settleFactsOf）
     *   - 一行一个 run：同一 agent 多行时取 createdAt **最新**的一行（与 settleFactsOf
     *     的「最新 run 判态」同构，BIP5 教训：旧口径会把孤儿 run 当成在跑）
     *   - 收行条件：id 非空字符串 + createdAt 有限数字；status 非字符串丢弃该字段
     *     （视作 undefined，交给 taskHealthOf 判「其它已结束」）；endedAt 只认有限正数 /
     *     null（脏值丢弃该字段）；errorAt（v13，可选）只认有限正数，脏值/缺失当没有（null）；
     *     stopReason（【变更 2026-11-28 启动恢复检查】，可选）只认非空字符串，脏值/缺失当没有
     *     （undefined）；interruptAt（同上，可选）只认有限正数，脏值/缺失当没有（null）
     *   - 全脏 / 缺失 → 空 Map。纯函数，绝不抛错。
     *
     * @param {unknown} value - subagentLedgerSnapshot 投影值
     * @returns {Map<string, {status: string|undefined, endedAt: number|null, createdAt: number, errorAt: number|null, stopReason: string|undefined, interruptAt: number|null}>}
     *   （X17：createdAt 一并保留 —— 子代理行固定时长的起点；同 id 多 run 取最新行的 createdAt。
     *     v13：errorAt 一并保留 —— 报错行固定时长的终点与「报错」确切判态的事实源；
     *     【变更 2026-11-28 启动恢复检查】stopReason / interruptAt 一并保留 ——
     *     「已结束」与「手动中止 / 意外中止」的区分判据）
     */
    function ledgerStatusOf(value) {
      try {
        const snap = normalizeLedgerSnapshot(value)
        const rows = snap !== null && Array.isArray(snap.agents) ? snap.agents
          : Array.isArray(value) ? value
          : null
        if (rows === null) {
          // ④ JSON 字符串（老宿主 / 字符串化下发）→ 解析后再走一遍。
          const parsed = typeof value === 'string' ? parseJson(value) : null
          if (parsed === null || parsed === value) return new Map()
          return ledgerStatusOf(parsed)
        }
        const latest = new Map() // id -> { createdAt, status|undefined, endedAt:number|null|undefined }
        for (const row of rows) {
          if (row === null || typeof row !== 'object' || Array.isArray(row)) continue
          if (typeof row.id !== 'string' || row.id === '') continue
          if (typeof row.createdAt !== 'number' || !Number.isFinite(row.createdAt)) continue
          const current = latest.get(row.id)
          if (current !== undefined && row.createdAt <= current.createdAt) continue
          const status = typeof row.status === 'string' && row.status !== '' ? row.status : undefined
          const endedAt = row.endedAt === null || (typeof row.endedAt === 'number' && Number.isFinite(row.endedAt) && row.endedAt > 0)
            ? row.endedAt
            : undefined
          // v13：报错时刻一并保留（可选字段；有限正数才认，脏值当没有）。
          const errorAt = typeof row.errorAt === 'number' && Number.isFinite(row.errorAt) && row.errorAt > 0
            ? row.errorAt
            : undefined
          // 【变更 2026-11-28 启动恢复检查】收场判词（stopReason，string|undefined）与
          // 中断时刻（interruptAt，有限正数才认）一并保留：agentRowStateOf 据此区分
          // 「已结束」与「手动中止 / 意外中止」，脏值一律 undefined（当没有）。
          const stopReason = typeof row.stopReason === 'string' && row.stopReason !== '' ? row.stopReason : undefined
          const interruptAt = typeof row.interruptAt === 'number' && Number.isFinite(row.interruptAt) && row.interruptAt > 0
            ? row.interruptAt
            : undefined
          latest.set(row.id, { createdAt: row.createdAt, status, endedAt, errorAt, stopReason, interruptAt })
        }
        const out = new Map()
        for (const [id, run] of latest) {
          // X17：createdAt 一并透出（收行条件已保证它是有限数字）—— durationOf 的
          // 固定时长分支用 endedAt - createdAt，丢掉 createdAt 就没有固定时长可用。
          // v13：errorAt 同样透出（无报错 → null）—— durationOf 固定到报错时刻、
          // agentRowStateOf / taskHealthOf 的「报错」判据不再要求 endedAt 非空。
          out.set(id, {
            createdAt: run.createdAt,
            status: run.status,
            endedAt: run.endedAt === undefined ? null : run.endedAt,
            errorAt: run.errorAt === undefined ? null : run.errorAt,
            // 【变更 2026-11-28 启动恢复检查】stopReason：string|undefined（脏值当没有）；
            // interruptAt：有限正数|null（脏值/无中断记账 → null）。agentRowStateOf /
            // taskHealthOf 的「手动中止」判据需要这两个字段。
            stopReason: run.stopReason,
            interruptAt: run.interruptAt === undefined ? null : run.interruptAt,
          })
        }
        return out
      } catch { return new Map() }
    }

    /**
     * X16 共享任务行交叉检测（③）：单条共享任务的「死任务」健康判定。
     *
     * 背景：共享任务来自官方 agentTeam 投影（只读透传）；子代理异常结束 / 未领取
     * 时任务可能永远停在 in_progress —— 面板蓝点一直扫光，用户以为还在干活。
     * 这里用两个只读事实源交叉判定「owner 已结束」：
     *   ① settleFacts（收工事实，双通道合并后的 Map）：fact.open === false → 已结束；
     *   ② ledgerStatus（ledgerStatusOf 的 Map）：statusRow.status ∈
     *      completed / error / ended 且 endedAt != null → 已结束；
     *      v13：status === 'error' 且 errorAt != null（agent/error 行无 end）同样算 ——
     *      报错是确切事实，不再因缺 endedAt 落回「疑似中断」。
     * 判定「已结束」后按 status 分型：error → 'agent-error'（⚠ 报错）、
     * completed → 'agent-completed'（⚠ 已完成）、其它 → 'agent-ended'（⚠ 已结束）；
     * 【变更 2026-11-28 启动恢复检查】ended + stopReason==='aborted' 再按 interruptAt 分型：
     * 有 → 'agent-aborted-manual'（⚠ 手动中止）、无 → 'agent-aborted'（⚠ 意外中止）。
     * 【变更 2026-11-28 C1 面板消费端】ended + stopReason='max-tokens' →
     * 'agent-max-tokens'（⚠ 达上限未完成）、'refusal' → 'agent-refusal'（⚠ 已拒接）。
     *
     * 规则（只读，绝不改任务状态）：
     *   - task 非对象 / status !== 'in_progress' / ownerId 非非空字符串 → undefined
     *     （非 in_progress 任务官方板自会收敛，无需提示；无 owner 无从判定）
     *   - 两个事实源都读不到 owner → undefined（不猜：没有证据不宣称「已结束」，
     *     与 W7「无 timing 绝不宣称已结束」同一纪律）
     *
     * @param {unknown} task - 共享任务（官方 agentTeam.tasks 的一行或面板行）
     * @param {Map<string, {open: boolean, endedAt: number|null}>|undefined} settleFacts
     * @param {Map<string, {status: string|undefined, endedAt: number|null, errorAt?: number|null, stopReason?: string|undefined, interruptAt?: number|null}>|undefined} ledgerStatus
     * @returns {'agent-error'|'agent-completed'|'agent-ended'|'agent-aborted-manual'|'agent-aborted'|'agent-max-tokens'|'agent-refusal'|undefined}
     */
    function taskHealthOf(task, settleFacts, ledgerStatus, orphanIds) {
      try {
        if (task === null || typeof task !== 'object' || Array.isArray(task)) return undefined
        if (task.status !== 'in_progress') return undefined
        const ownerId = typeof task.ownerId === 'string' ? task.ownerId.trim() : ''
        if (ownerId === '') return undefined
        // ① 收工事实优先（settleFacts 双通道合并，含摘要通道）：open === false → 已结束。
        const fact = settleFacts !== null && typeof settleFacts === 'object' && typeof settleFacts.get === 'function'
          ? settleFacts.get(ownerId)
          : undefined
        let ended = false
        if (fact !== null && typeof fact === 'object' && fact.open === false) ended = true
        // ② 台账状态行：既作「已结束」的兜底判据（①没判出时），也给 error/completed
        // 分型（①已判出时只读取，不改判——分型需要 status 原值）。
        let rowStatus
        const statusRow = ledgerStatus !== null && typeof ledgerStatus === 'object' && typeof ledgerStatus.get === 'function'
          ? ledgerStatus.get(ownerId)
          : undefined
        if (statusRow !== null && typeof statusRow === 'object') {
          const { status } = statusRow
          if ((status === 'completed' || status === 'error' || status === 'ended') && statusRow.endedAt != null) {
            ended = true
            rowStatus = status
          } else if (status === 'error' && statusRow.errorAt != null) {
            // v13：error 行只带 errorAt（agent/error 之后没有 end）—— 报错本身是确切
            // 事实，死任务分型照出（收场与否不影响「owner 已报错」这个提示语义）。
            ended = true
            rowStatus = status
          }
        }
        // NEW-8：孤儿运行（台账 open 无 end、摘要已无 active）的 owner：死任务提示
        // 必须说「已停止，任务未收工」，不能再说「有进行中任务」。
        if (!ended) {
          const orphan = orphanIds instanceof Set && typeof ownerId === 'string' && orphanIds.has(ownerId)
          return orphan === true ? 'agent-stale' : undefined
        }
        if (rowStatus === 'error') return 'agent-error'
        // NEW-5：completed + interruptAt（用户叫停）→ '已暂停'（不能告诉用户
        // 「子代理已完成」）；无 interruptAt 的正常完成仍 'agent-completed'。
        if (rowStatus === 'completed') {
          return statusRow.interruptAt != null ? 'agent-paused-manual' : 'agent-completed'
        }
        // 【变更 2026-11-28 启动恢复检查】ended + stopReason='aborted' 按中断记账分型：
        // 有 interruptAt（send_interrupt 在案）= 手动中止；无 = 意外中止（宿主硬停 /
        // 回滚路径没留下记账）。两者都是「owner 未收工任务」的死任务提示，只分文案。
        if (rowStatus === 'ended' && statusRow.stopReason === 'aborted') {
          return statusRow.interruptAt != null ? 'agent-aborted-manual' : 'agent-aborted'
        }
        // 【变更 2026-11-28 C1 面板消费端】ended + 达上限 / 拒接 → 独立 health 值，
        // 死任务提示分开说人话（与 agentRowStateOf 同口径）；status 仍 'ended'。
        if (rowStatus === 'ended' && statusRow.stopReason === 'max-tokens') return 'agent-max-tokens'
        if (rowStatus === 'ended' && statusRow.stopReason === 'refusal') return 'agent-refusal'
        return 'agent-ended'
      } catch { return undefined }
    }

    /* ══════════════════════════════════════════════════════════════════════
     * U3（Issue#2）共享任务三态：未认领 / 认领超时 / 待收尾
     * ──────────────────────────────────────────────────────────────────────
     * 背景（Issue#2 实测 task-57/58）：root 建了共享任务但派发 prompt 没带 task id →
     * 子代理不 claim、完成后不 complete → 面板长期 pending。修法是**提醒式闭环**
     * （老化升级提醒 + 结束未记账检测 + 放行回执注入），面板这层只负责「看得见」：
     *   · 未认领   —— pending 无 owner 且未被 blockedBy 挡住（真的没人干）；
     *   · 认领超时 —— 未认领时长 ≥ 契约键 teamPreflightUnclaimed.warnMs（加深强调；
     *                facts 由 U1 经自有 summary 投影 subagentTeamFacts 送达）；
     *   · 待收尾   —— 任务仍 in_progress 但 owner 子代理的客户端行已 ended
     *                 （干完了没记账；与 X16 的死任务检测**不同源**）。
     * 边界（与全文件纪律一致）：纯展示、只读；任何缺失 / 脏值 → undefined（不标注），
     * 绝不抛错、绝不改官方任务板状态、不新增 Host 投影、不占新槽位。
     * ══════════════════════════════════════════════════════════════════════ */

    /**
     * U3 契约键（U1 服务端写、U3 客户端读；键名固定，双方逐字遵守）。
     * 值形状：{ warnMs: number, since: { [taskId]: epochMs } }
     *
     * 定版载体（U1 + lead 2026-12-01）：本插件**自有** summary 投影
     *   key = 'subagentTeamFacts'，view = null | { teamPreflightUnclaimed: {warnMs, since} }
     * 主通道 useProjection('subagentTeamFacts')；摘要通道
     * selfSummary.projectionValues.subagentTeamFacts 兜底（summary:true 两通道都到）。
     * ⚠ 新增该投影调用使 hook 数 13 → 14（追加在 turnOutline 之后，前序顺序不变）——
     * 既有断言 test-client 7h-1/7h-4 需随本【变更】+1 / 末位追加（U4 统一更新测试）。
     */
    const TEAM_PREFLIGHT_UNCLAIMED_KEY = 'teamPreflightUnclaimed'
    /** U1 定版载体投影 key（summary:true → 摘要通道可读）。 */
    const TEAM_FACTS_PROJECTION_KEY = 'subagentTeamFacts'

    /**
     * Issue#6 B0+ 契约键（lib/notice.mjs 的 recordSpawnRouteFact 写）：
     * teamPreflightSpawnRoutes = { [agentId]: { provider, model, effort: string|null, source? } }
     * W8（2026-12-08 用户裁决「模型不写了删除吧」）：面板行「模型档」小字已整个删除，
     * 客户端渲染不再消费本键（渲染路径不读 spawnRoutesFactsOf / 不读 model.spawnRoutes）；
     * 契约键仍由 lib 侧写入（check 报告 / 派发回执等不受影响），此处保留常量与容错读取器
     * 作为 lib 契约的对齐点与 __test 诊断面（不新增 useProjection，hook 数保持 14）。
     */
    const TEAM_PREFLIGHT_SPAWN_ROUTES_KEY = 'teamPreflightSpawnRoutes'
    /**
     * 规整 facts 契约键 teamPreflightUnclaimed 的**值**。纯函数，绝不抛错。
     *
     * 契约形状（U1 写 / U3 读，逐字遵守）：
     *   { warnMs: number, since: { [taskId]: epochMs } }
     *   · warnMs —— 未认领老化阈值（毫秒；未认领时长 ≥ 它升级成「认领超时」）；
     *   · since  —— 每个任务「首次观测到未认领」的时刻（epoch ms，宿主时钟）。
     *
     * 优雅降级（键缺失 / 形状不符 → 面板只显示「未认领」，不带时长）：
     *   · 非对象 / 数组 → null（等于「键不存在」）；
     *   · warnMs 非有限正数 → warnMs=null（不升级超时；since 可用时仍显示时长）；
     *   · since 非对象 → 空 Map（没有时长）；
     *   · since 单条脏值（非有限正数）→ 丢弃该条（不猜）；
     *   · warnMs 与 since 都不可用 → null。
     *
     * @param {unknown} value - facts 投影里该键的原值
     * @returns {{warnMs: number|null, since: Map<string, number>}|null}
     */
    function normalizeUnclaimedAging(value) {
      try {
        if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
        const warnMs = typeof value.warnMs === 'number' && Number.isFinite(value.warnMs) && value.warnMs > 0
          ? value.warnMs
          : null
        const since = new Map()
        const sinceRaw = value.since
        if (sinceRaw !== null && typeof sinceRaw === 'object' && !Array.isArray(sinceRaw)) {
          for (const key of Object.keys(sinceRaw)) {
            const at = sinceRaw[key]
            if (typeof at === 'number' && Number.isFinite(at) && at > 0) since.set(key, at)
          }
        }
        if (warnMs === null && since.size === 0) return null
        return { warnMs, since }
      } catch { return null }
    }

    /** 从容器对象上取契约键（非对象 / 无该键 / 值为 undefined → undefined）。纯函数。 */
    function contractFieldOf(container) {
      if (container === null || typeof container !== 'object' || Array.isArray(container)) return undefined
      return Object.prototype.hasOwnProperty.call(container, TEAM_PREFLIGHT_UNCLAIMED_KEY)
        ? container[TEAM_PREFLIGHT_UNCLAIMED_KEY]
        : undefined
    }

    /**
     * 读契约键 teamPreflightUnclaimed 的**载体容错**适配器（客户端侧唯一读点）。纯函数。
     *
     * 定版载体（U1 + lead 2026-12-01）：本插件自有 summary 投影 subagentTeamFacts，其 view 为
     *   null | { teamPreflightUnclaimed: { warnMs, since } }
     * 两条通道都读（summary:true）：A1 useProjection('subagentTeamFacts')（主通道，即时）；
     * A2 selfSummary.projectionValues.subagentTeamFacts（摘要通道兜底，与 settleFacts 同源）。
     * 读取顺序（最可能 → 兜底，命中即用）：
     *   ① A1 投影 view 顶层 teamPreflightUnclaimed（定版主通道）；
     *   ② A2 摘要 projectionValues.subagentTeamFacts.teamPreflightUnclaimed；
     *   ③ ledgerSnapshot 投影 view 顶层（subagentLedgerSnapshot，旧方案兜底）；
     *   ④ projectionValues 顶层直接挂契约键 / 任一 facts 投影 view 的附加字段。
     * 都读不到 / 形状不符 → null（面板优雅降级为「未认领」不带时长、不升级超时）。
     *
     * @param {unknown} ledgerProjection - useProjection('subagentLedgerSnapshot') 的值
     * @param {unknown} selfSummary - 本会话（父会话）的 SessionSummary
     * @param {unknown} teamFactsProjection - useProjection('subagentTeamFacts') 的值（定版载体）
     * @returns {{warnMs: number|null, since: Map<string, number>}|null}
     */
    function teamPreflightAgingOf(ledgerProjection, selfSummary, teamFactsProjection) {
      try {
        // ① 定版主通道：useProjection('subagentTeamFacts') → { teamPreflightUnclaimed: {...} }
        //    形状不符 → 视为「这个载体没给有效事实」，继续尝试后面的兜底载体
        //    （不因一个脏载体丢掉另一条通道上的有效事实）。
        const fromProjection = normalizeUnclaimedAging(contractFieldOf(teamFactsProjection))
        if (fromProjection !== null) return fromProjection
        const projectionValues = selfSummary !== null && selfSummary !== undefined
          && typeof selfSummary === 'object' && !Array.isArray(selfSummary)
          ? selfSummary.projectionValues
          : undefined
        if (projectionValues !== null && projectionValues !== undefined
          && typeof projectionValues === 'object' && !Array.isArray(projectionValues)) {
          // ② 摘要通道：selfSummary.projectionValues.subagentTeamFacts.teamPreflightUnclaimed
          const fromSummary = normalizeUnclaimedAging(contractFieldOf(projectionValues[TEAM_FACTS_PROJECTION_KEY]))
          if (fromSummary !== null) return fromSummary
          // ④ 兜底：契约键直接挂在 projectionValues 顶层（U1 若改注册独立 summary 投影）
          const direct = normalizeUnclaimedAging(contractFieldOf(projectionValues))
          if (direct !== null) return direct
        }
        // ③ 兜底：ledgerSnapshot 投影 view 顶层（旧方案）
        const fromLedger = normalizeUnclaimedAging(contractFieldOf(ledgerProjection))
        if (fromLedger !== null) return fromLedger
        if (projectionValues === null || typeof projectionValues !== 'object'
          || Array.isArray(projectionValues)) return null
        // ⑤ 兜底：任一 facts 投影 view 的附加字段（如 subagentSettleFacts.teamPreflightUnclaimed）
        for (const key of Object.keys(projectionValues)) {
          const nested = normalizeUnclaimedAging(contractFieldOf(projectionValues[key]))
          if (nested !== null) return nested
        }
        return null
      } catch { return null }
    }

    /**
     * Issue#4 提醒收件箱 facts 容错适配器（与 teamPreflightAgingOf 同款纪律）：
     * 读取投影 view / 摘要 projectionValues 里的 teamPreflightInbox 键，返回
     * { backlog, silenced } | null。形状不符 → null（面板静默不显示角标）。
     * @param {unknown} teamFactsProjection useProjection('subagentTeamFacts') 的值
     * @param {unknown} selfSummary 本会话 SessionSummary
     */
    function inboxFactsOf(teamFactsProjection, selfSummary) {
      const normalize = (carrier) => {
        if (carrier === null || typeof carrier !== 'object' || Array.isArray(carrier)) return null
        const inbox = carrier.teamPreflightInbox
        if (inbox === null || typeof inbox !== 'object' || Array.isArray(inbox)) return null
        const backlog = inbox.backlog
        const silenced = inbox.silenced
        if (typeof backlog !== 'number' || !Number.isInteger(backlog) || backlog < 0) return null
        if (typeof silenced !== 'number' || !Number.isInteger(silenced) || silenced < 0) return null
        return { backlog, silenced }
      }
      try {
        const fromProjection = normalize(teamFactsProjection)
        if (fromProjection !== null) return fromProjection
        const projectionValues = selfSummary !== null && selfSummary !== undefined
          && typeof selfSummary === 'object' && !Array.isArray(selfSummary)
          ? selfSummary.projectionValues
          : undefined
        if (projectionValues === null || typeof projectionValues !== 'object' || Array.isArray(projectionValues)) return null
        const fromSummary = normalize(projectionValues[TEAM_FACTS_PROJECTION_KEY])
        if (fromSummary !== null) return fromSummary
        return normalize(projectionValues)
      } catch { return null }
    }

    /**
     * Issue#6 B′ 面板标注 facts 容错适配器（与 inboxFactsOf 同款纪律）：
     * 读契约键 teamPreflightLeadHandsOn = { active: boolean }，返回 true / false / undefined。
     *
     * 契约（注入侧写、面板读，逐字遵守；键设计见 lib/notice.mjs 段头）：
     *   active === true  → lead 本回合白名单外写操作 ≥3 且板上仍有未领任务
     *                      （= B′ 注入判据；任务被领取 / 派发后回 false）；
     *   键缺失 / 载体缺失 / 形状不符 → undefined（面板不显示标注，零回归）。
     *
     * 与 teamPreflightInbox 同源：subagentTeamFacts 投影视图（主通道）与
     * selfSummary.projectionValues.subagentTeamFacts（摘要通道兜底）。
     * @param {unknown} teamFactsProjection useProjection('subagentTeamFacts') 的值
     * @param {unknown} selfSummary 本会话 SessionSummary
     * @returns {boolean|undefined}
     */
    function leadHandsOnFactsOf(teamFactsProjection, selfSummary) {
      /** 载体 → active（键不在 / 形状不符 → undefined，不猜）。纯函数，绝不抛错。 */
      const read = (carrier) => {
        try {
          if (carrier === null || typeof carrier !== 'object' || Array.isArray(carrier)) return undefined
          const field = carrier.teamPreflightLeadHandsOn
          if (field === null || typeof field !== 'object' || Array.isArray(field)) return undefined
          return typeof field.active === 'boolean' ? field.active : undefined
        } catch { return undefined }
      }
      try {
        // ① 定版主通道：useProjection('subagentTeamFacts')
        const fromProjection = read(teamFactsProjection)
        if (fromProjection !== undefined) return fromProjection
        // ② 摘要通道：selfSummary.projectionValues.subagentTeamFacts
        const projectionValues = selfSummary !== null && selfSummary !== undefined
          && typeof selfSummary === 'object' && !Array.isArray(selfSummary)
          ? selfSummary.projectionValues
          : undefined
        if (projectionValues === null || projectionValues === undefined
          || typeof projectionValues !== 'object' || Array.isArray(projectionValues)) return undefined
        const fromSummary = read(projectionValues[TEAM_FACTS_PROJECTION_KEY])
        if (fromSummary !== undefined) return fromSummary
        // ③ 兜底：契约键直接挂在 projectionValues 顶层（与 teamPreflightInbox 同款兜底）
        return read(projectionValues)
      } catch { return undefined }
    }

    /**
     * Issue#6 B0+ 面板行模型档 facts 容错适配器（W8 起面板渲染不再消费，仅保留为
     * lib 契约对齐点与 __test 诊断面；与 leadHandsOnFactsOf 同款容错纪律）：
     * 读可选契约键 teamPreflightSpawnRoutes = { [agentId]: { provider, model, effort|null, source? } }。
     *
     * 数据来源：宿主 subagent/start 载荷不含路由（SubagentRunInfo 只有运行时 provider），
     * 路由由 lib/dispatch-gate.mjs 在放行前用 route.mjs 的 resolveChildRoute 解析、
     * 以 childId 为键经 lib/notice.mjs 的 recordSpawnRouteFact 记入本 facts 视图。
     * 面板行「模型档」小字已按用户 2026-12-08 裁决删除，本适配器不再被渲染调用。
     *
     * 容错：键缺失 / 载体缺失 / 形状不符 / 某条脏条目 → 丢弃该条（绝不臆造）。
     * @param {unknown} teamFactsProjection useProjection('subagentTeamFacts') 的值
     * @param {unknown} selfSummary 本会话 SessionSummary（摘要通道兜底）
     * @returns {Record<string, {provider: string, model: string, effort: string|null, source?: string}>|null}
     */
    function spawnRoutesFactsOf(teamFactsProjection, selfSummary) {
      /** 载体 → 规整表；无有效条目 → null。纯函数，绝不抛错。 */
      const normalize = (carrier) => {
        try {
          if (carrier === null || typeof carrier !== 'object' || Array.isArray(carrier)) return null
          const routes = carrier[TEAM_PREFLIGHT_SPAWN_ROUTES_KEY]
          if (routes === null || typeof routes !== 'object' || Array.isArray(routes)) return null
          const out = {}
          for (const [agentId, fact] of Object.entries(routes)) {
            if (typeof agentId !== 'string' || agentId === '') continue
            if (fact === null || typeof fact !== 'object' || Array.isArray(fact)) continue
            const provider = fact.provider
            const model = fact.model
            if (typeof provider !== 'string' || provider === '') continue
            if (typeof model !== 'string' || model === '') continue
            const effort = typeof fact.effort === 'string' && fact.effort !== '' ? fact.effort : null
            const source = typeof fact.source === 'string' && fact.source !== '' ? fact.source : undefined
            out[agentId] = source === undefined
              ? { provider, model, effort }
              : { provider, model, effort, source }
          }
          return Object.keys(out).length === 0 ? null : out
        } catch { return null }
      }
      try {
        // ① 定版主通道：useProjection('subagentTeamFacts')
        const fromProjection = normalize(teamFactsProjection)
        if (fromProjection !== null) return fromProjection
        // ② 摘要通道：selfSummary.projectionValues.subagentTeamFacts
        const projectionValues = selfSummary !== null && selfSummary !== undefined
          && typeof selfSummary === 'object' && !Array.isArray(selfSummary)
          ? selfSummary.projectionValues
          : undefined
        if (projectionValues === null || projectionValues === undefined
          || typeof projectionValues !== 'object' || Array.isArray(projectionValues)) return null
        const fromSummary = normalize(projectionValues[TEAM_FACTS_PROJECTION_KEY])
        if (fromSummary !== null) return fromSummary
        // ③ 兜底：契约键直接挂在 projectionValues 顶层（与 teamPreflightInbox 同款兜底）
        return normalize(projectionValues)
      } catch { return null }
    }

    /**
     * 一条 spawn route fact → 一行文本（**跨端格式契约**，与 lib/dispatch-gate.mjs 的
     * formatSpawnRoute 逐字同口径；格式：`provider/model · effort=…`，无 effort →
     * 「默认（未指定）」）。两份实现分处宿主 / 浏览器，改格式必须两处同步。
     * W8 起面板行不再显示模型档，本函数仅保留给 __test / 诊断与格式契约对齐。
     * @param {{provider?: string, model?: string, effort?: string|null}|undefined} fact
     * @returns {string} 读不到 provider/model → ''
     */
    function formatSpawnRouteFact(fact) {
      if (fact === null || typeof fact !== 'object') return ''
      const provider = typeof fact.provider === 'string' && fact.provider !== '' ? fact.provider : ''
      const model = typeof fact.model === 'string' && fact.model !== '' ? fact.model : ''
      if (provider === '' || model === '') return ''
      const effort = typeof fact.effort === 'string' && fact.effort !== '' ? fact.effort : '默认（未指定）'
      return provider + '/' + model + ' · effort=' + effort
    }

    /**
     * 共享任务行三态判定（U3 核心纯函数；U4 单测入口）。只读，绝不抛错。
     *
     * 判定顺序（互斥；都不命中 → undefined = 普通行，不标注）：
     *   ① 未认领 / 认领超时：task.status === 'pending' 且无 ownerId 且**未被 blockedBy 挡住**
     *      （blockedBy 非空 = 合法等待上游任务，与 lib/notice.mjs readOrphanTasks 同口径；
     *       被挡住的 pending 不加标记、不催领）。
     *      since[task.id] 与 now 都可读 → waitMs = max(0, now - since)；
     *      waitMs ≥ warnMs → 'overdue'（认领超时，加深强调），否则 'unclaimed'（未认领）。
     *      facts 缺失 → waitMs=null / warnMs=null → 只可能是 'unclaimed'（无时长）。
     *   ② 待收尾：task.status === 'in_progress' 且有 ownerId，且该 owner 在
     *      endedOwnerIds（客户端 agent 行 ended 状态集合，见 endedAgentIdsOf）里。
     *      与 X16 的 taskHealthOf **不同源**（X16 读 settleFacts/台账，这里读客户端行判态）；
     *      两者都只是提示，绝不改任务状态。
     *
     * @param {unknown} task - 共享任务行（agentTeam.tasks 的一行或面板行）
     * @param {{now?: number, aging?: {warnMs: number|null, since: Map<string, number>}|null,
     *   endedOwnerIds?: Set<string>}} [context] - 判定原料（都可缺失 → 优雅降级）
     * @returns {{state: 'unclaimed'|'overdue'|'awaiting-close', waitMs: number|null,
     *   warnMs: number|null, emphasize: boolean}|undefined}
     *   waitMs 仅未认领两态有值（时长不可读时为 null）；emphasize 为 true 仅 'overdue'。
     */
    function sharedTaskStateOf(task, context) {
      try {
        if (task === null || typeof task !== 'object' || Array.isArray(task)) return undefined
        const status = typeof task.status === 'string' ? task.status : ''
        const ownerId = typeof task.ownerId === 'string' ? task.ownerId.trim() : ''
        const ctx = context !== null && context !== undefined
          && typeof context === 'object' && !Array.isArray(context) ? context : {}
        if (status === 'pending' && ownerId === '') {
          // 被依赖挡住的 pending 是合法等待（不是「没人认领」）—— 不加三态标记。
          // 行来源二选一：unclaimedTasksOf 的行带 blockedBy 只读副本；直接传任务板原行也可。
          if (Array.isArray(task.blockedBy) && task.blockedBy.length > 0) return undefined
          const aging = ctx.aging !== null && ctx.aging !== undefined
            && typeof ctx.aging === 'object' && !Array.isArray(ctx.aging) ? ctx.aging : null
          const taskId = typeof task.id === 'string' ? task.id : ''
          const since = aging !== null && aging.since instanceof Map && taskId !== ''
            ? aging.since.get(taskId)
            : undefined
          const now = typeof ctx.now === 'number' && Number.isFinite(ctx.now) ? ctx.now : Date.now()
          const waitMs = typeof since === 'number' && Number.isFinite(since) && since > 0
            ? Math.max(0, now - since)
            : null
          const warnMs = aging !== null && typeof aging.warnMs === 'number'
            && Number.isFinite(aging.warnMs) && aging.warnMs > 0 ? aging.warnMs : null
          const overdue = waitMs !== null && warnMs !== null && waitMs >= warnMs
          return {
            state: overdue ? 'overdue' : 'unclaimed',
            waitMs,
            warnMs,
            emphasize: overdue,
          }
        }
        if (status === 'in_progress' && ownerId !== '') {
          const endedOwnerIds = ctx.endedOwnerIds
          if (endedOwnerIds instanceof Set && endedOwnerIds.has(ownerId)) {
            return { state: 'awaiting-close', waitMs: null, warnMs: null, emphasize: false }
          }
        }
        return undefined
      } catch { return undefined }
    }

    /**
     * 三态标记的显示文案（纯函数）：状态词 +（可读且 ≥1 秒时）等待时长。
     *   unclaimed      → 「未认领」/「未认领 · 已等 3分05秒」
     *   overdue        → 「认领超时」/「认领超时 · 已等 4分12秒」
     *   awaiting-close → 「待收尾」（没有「等待时长」语义：owner 已结束，等的是收尾）
     * 时长用 formatDuration（与 agent 行 metrics 同一格式化口径）。
     * @param {ReturnType<typeof sharedTaskStateOf>} state - sharedTaskStateOf 的返回值
     * @returns {string} '' 表示不标注
     */
    function sharedTaskStateTextOf(state) {
      if (state === null || state === undefined || typeof state !== 'object') return ''
      const kind = state.state
      if (kind !== 'unclaimed' && kind !== 'overdue' && kind !== 'awaiting-close') return ''
      const label = kind === 'overdue' ? TASK_STATE_OVERDUE
        : kind === 'awaiting-close' ? TASK_STATE_AWAITING_CLOSE
        : TASK_STATE_UNCLAIMED
      // <1 秒不显示时长：「已等 0秒」没有信息量，只会让行变长。
      const waitText = typeof state.waitMs === 'number' && Number.isFinite(state.waitMs)
        && state.waitMs >= 1000
        ? formatDuration(state.waitMs)
        : ''
      return waitText === '' ? label : label + ' · 已等 ' + waitText
    }

    /**
     * 客户端 agent 行「已结束（ended）」集合（U3 待收尾判据）。纯函数，绝不抛错。
     *
     * 与 agent 行渲染**同源**（不另起一套判态）：
     *   · isRunning（W8：官方 subagentTiming / 会话级状态 = 本插件运行判据）为真 → **不算结束**
     *     （疑似中断 stale 仍算「在跑」，行上是 ◌ 不是 ended，绝不宣称结束）；
     *   · 台账确切收场（X17）：status=error 且 endedAt/errorAt 非空；status=completed/ended
     *     且 endedAt 非空 → 结束（跨重启的磁盘事实，摘要不可读也能判）；
     *   · statusReadableOf（W9：会话级状态 / timing 可读）为真且不在跑 → 可判定已结束。
     * external 模式没有本地子会话 → 无法判定，一律不进集合。
     *
     * @param {Array} agents - 实际展示的 agent 行（displayAgents）
     * @param {unknown} summaries - useSessions(state => state.byId)
     * @param {unknown} statuses - 会话级状态（useSessionStatus）
     * @param {unknown} ledgerStatus - ledgerStatusOf 的 Map
     * @returns {Set<string>}
     */
    function endedAgentIdsOf(agents, summaries, statuses, ledgerStatus) {
      const ids = new Set()
      try {
        for (const agent of Array.isArray(agents) ? agents : []) {
          if (agent === null || typeof agent !== 'object' || Array.isArray(agent)) continue
          if (typeof agent.id !== 'string' || agent.id === '') continue
          if (agent.mode === 'external') continue
          if (isRunning(summaries, agent.id, statuses) === true) continue
          const ledger = ledgerStatus !== null && ledgerStatus !== undefined
            && typeof ledgerStatus === 'object' && typeof ledgerStatus.get === 'function'
            ? ledgerStatus.get(agent.id)
            : undefined
          if (ledger !== null && ledger !== undefined && typeof ledger === 'object') {
            const { status } = ledger
            if (status === 'error' && (ledger.endedAt != null || ledger.errorAt != null)) {
              ids.add(agent.id)
              continue
            }
            if ((status === 'completed' || status === 'ended') && ledger.endedAt != null) {
              ids.add(agent.id)
              continue
            }
          }
          if (statusReadableOf(summaries, agent.id, statuses) === true) ids.add(agent.id)
        }
      } catch { /* 纯展示判据：任何异常都降级为「不标注」 */ }
      return ids
    }

    /**
     * 读某子代理的「最后事件时刻」（subagentLastEvent 投影，跨重启不变的历史事实）。
     * 从 SessionSummary.projectionValues.subagentLastEvent 取（summary 投影）。
     * 读不到 / 脏值 → undefined。纯函数，绝不抛错。
     */
    function lastEventOf(summaries, agentId) {
      if (summaries === null || summaries === undefined || typeof summaries !== 'object') return undefined
      const summary = summaries[agentId]
      const value = summary?.projectionValues?.subagentLastEvent
      return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
    }

    /** 规整 todos 列表（fresh 与持久快照共用同一套过滤/投影）。 */
    function normalizeTodoList(value) {
      if (!Array.isArray(value)) return []
      return value
        .filter((t) => t !== null && typeof t === 'object'
          && typeof t.content === 'string' && t.content.trim().length > 0)
        .map((t) => ({ content: t.content, status: t.status }))
    }

    /**
     * 把 `todos` 投影的值规整成面板用的列表，并维护粘性记忆。
     *
     * @param {unknown} todos - 官方 todos 投影（数组或 null）
     * @param {string} key - 粘性作用域键
     * @returns {{list: Array<{content: string, status: string}>, stale: boolean}}
     *   `stale: true` 表示这份列表来自**上一轮**的粘性记忆，不是本轮的权威值。
     */
    function todosOf(todos, key) {
      const fresh = normalizeTodoList(todos)

      // 有权威值 → 覆盖粘性记忆（本轮实时），并持久化快照。
      if (fresh.length > 0) {
        stickyByScope.set(key, fresh)
        // 防止会话无限增长（最旧的作用域先淘汰）
        if (stickyByScope.size > STICKY_MAX) {
          const oldest = stickyByScope.keys().next()
          if (!oldest.done) stickyByScope.delete(oldest.value)
        }
        // 缺陷二（宿主重启 todos 粘性清空 → 进度 0/0）：每次拿到 fresh 非空列表就
        // 落一份快照。持久按 sessionId 单键覆盖即可 —— localStorage 键本就按会话
        // 隔离（每会话各写自己那条 'tp-sticky-todos:<key>'），无需把多作用域塞进
        // 一个 blob；内存 stickyByScope 的 STICKY_MAX/FIFO 只用于跨会话内存上限，
        // 与持久键互不影响。重启后内存空、投影 null 时再读回这份快照（标 stale）。
        // W5-P2-04：同值去抖 —— 只有内容变化才落盘（旧实现每次渲染都写；
        // useNow 每秒 tick 时展开面板会持续 setItem）。
        const text = JSON.stringify(fresh)
        if (storageGet(TODO_STORAGE_PREFIX + key) !== text) storageSet(TODO_STORAGE_PREFIX + key, text)
        return { list: fresh, stale: false }
      }

      // 投影为 null（新 turn 开始）→ 沿用上次的非空列表，但标记为陈旧
      const sticky = stickyByScope.get(key)
      if (Array.isArray(sticky) && sticky.length > 0) {
        return { list: sticky, stale: true }
      }
      // 缺陷二：内存粘性为空（典型：宿主刚重启，模块内存清零）→ 回读持久快照。
      // 有则沿用并标 stale（与内存粘性同语义：只当「上一轮计划」，不当本轮权威值）。
      const persisted = normalizeTodoList(parseJson(storageGet(TODO_STORAGE_PREFIX + key)))
      if (persisted.length > 0) return { list: persisted, stale: true }
      return { list: [], stale: true }
    }

    /**
     * 把陈旧列表里的 `in_progress` 降级为 `paused`（面板专用第四态）。
     *
     * ── 为什么需要这个 ────────────────────────────────
     *
     * 2026-11-21 用户反馈：「为什么现在这个 update.md 一直在任务中？」
     *
     * 场景：上一轮最后一条 todo 停在 `in_progress`（模型还没标完成就结束了回合），
     * 粘性记忆把它原样保留到后续所有回合。于是面板永远显示「进行中」+ 动画，
     * 但实际上**什么东西都没在跑** —— 动画在说谎。
     *
     * 正确语义：
     *   - 本轮权威值（stale=false）→ `in_progress` 是真的在跑，保留动画
     *   - 上轮粘性值（stale=true）  → `in_progress` 只是「上次停在这里」，
     *     渲染成 `paused`：静态蓝色空心点，无扫光、无脉冲
     *
     * 这不是丢弃状态：任务仍在列表里、进度仍按它算，只是不再假装正在执行。
     *
     * @param {Array<{content: string, status: string}>} list
     * @param {boolean} stale
     * @returns {Array<{content: string, status: string, displayStatus: string}>}
     */
    function markStaleInProgress(list, stale) {
      const out = []
      if (!Array.isArray(list)) return out
      for (const item of list) {
        const status = item.status === 'completed' || item.status === 'in_progress'
          ? item.status
          : 'pending'
        const displayStatus = stale === true && status === 'in_progress' ? 'paused' : status
        out.push({ content: item.content, status, displayStatus })
      }
      return out
    }

    // ── 共享任务 / 当前子代理（只读官方投影，不新增任何投影）──────────
    //
    // 用户反馈：「这个进度应该显示的是当前派出的子agent完成任务，不然去看
    // 官方的话就会显示全部了，导致找很久，同时把当前派发的共享任务也拉出来」。
    //
    // 官方投影（均只读、可缺失）：
    //   agentTeam       { enabled, tasks: [{ id, subject, status, ownerId?, ownerName?, ... }] }
    //   subagentCatalog [{ id, createdAt, mode, label?, name? }]
    //
    // 关键：agentTeam 是共享任务板，实测累积 86 条历史；subagentCatalog 可能
    // 有 87 条历史条目。必须按 in_progress + ownerId 交叉过滤，否则面板会重新
    // 变成「显示全部、找很久」。

    /**
     * 官方共享任务板 → 面板「共享任务」列表。纯函数，绝不抛错。
     *
     * 规则（用户要求，硬约束）：
     *   - team.enabled !== true / 投影为 null / 脏值 → 空列表（整节隐藏）
     *   - 只保留 status === 'in_progress'
     *   - completed / pending / deleted / 未知状态一律丢弃
     *   - 不返回任何累计计数或百分比（历史口径不进入面板）
     *
     * @param {unknown} team - 官方 agentTeam 投影
     * @returns {Array<{id: string, subject: string, status: 'in_progress', ownerId: string, ownerName: string}>}
     */
    function sharedTasksOf(team) {
      if (team === null || typeof team !== 'object' || Array.isArray(team)) return []
      if (team.enabled !== true) return []
      const tasks = Array.isArray(team.tasks) ? team.tasks : []
      const list = []
      for (const task of tasks) {
        if (task === null || typeof task !== 'object' || Array.isArray(task)) continue
        if (task.status !== 'in_progress') continue
        const subject = typeof task.subject === 'string' ? task.subject.trim() : ''
        if (subject === '') continue
        const id = typeof task.id === 'string' && task.id.trim() !== '' ? task.id.trim() : '(无 id)'
        const ownerId = typeof task.ownerId === 'string' ? task.ownerId.trim() : ''
        const ownerName = typeof task.ownerName === 'string' ? task.ownerName.trim() : ''
        list.push({ id, subject, status: 'in_progress', ownerId, ownerName })
      }
      return list
    }

    /**
     * 官方共享任务板 → 面板「待领取」列表（X10 修法三）。纯函数，绝不抛错。
     *
     * 背景（用户实测 6 路并发审计会话）：主 agent 建了 21 个共享任务、派了 6 路子代理，
     * 但没在任何子代理 prompt 里写「领取 task-XXX」→ 任务全部 pending 无人领。
     * 面板「共享任务」节只显示批次名下 / in_progress 任务 → **已建但未领的任务完全
     * 不可见**，用户以为没建。本组把全板 pending 无主任务拉出来，让「建了没人领」
     * 这个状态在面板上可见。
     *
     * 规则（与 sharedTasksOf 同口径的脏值防御）：
     *   - team.enabled !== true / 投影为 null / 脏值 / tasks 非数组 → 空列表
     *   - 只保留 status === 'pending' 且无 owner（ownerId 缺失 / 空串 / 非字符串）
     *   - 有 owner 的 pending（已领未做）、in_progress / completed / deleted 不进本组
     *   - subject 空白的脏任务跳过（与 sharedTasksOf 一致）
     *   - 排序按 id 数字降序（最新在前）；无数字的排最后；上限与折叠由渲染层处理
     *
     * U3（Issue#2）补充：行携带 `blockedBy`（只读副本）—— 面板三态判定要区分
     * 「真的没人认领」与「被依赖挡住的合法等待」（后者不标「未认领」、不催领）。
     * 只增字段、不改筛选/排序语义（既有断言只看 id / subject / status）。
     *
     * @param {unknown} team - 官方 agentTeam 投影
     * @returns {Array<{id: string, subject: string, status: 'pending', blockedBy: string[]}>}
     */
    function unclaimedTasksOf(team) {
      if (team === null || typeof team !== 'object' || Array.isArray(team)) return []
      if (team.enabled !== true) return []
      const tasks = Array.isArray(team.tasks) ? team.tasks : []
      const list = []
      for (const task of tasks) {
        if (task === null || typeof task !== 'object' || Array.isArray(task)) continue
        if (task.status !== 'pending') continue
        // 无 owner：ownerId 不是非空字符串即视为无人领取。
        const ownerId = typeof task.ownerId === 'string' ? task.ownerId.trim() : ''
        if (ownerId !== '') continue
        const subject = typeof task.subject === 'string' ? task.subject.trim() : ''
        if (subject === '') continue
        const id = typeof task.id === 'string' && task.id.trim() !== '' ? task.id.trim() : '(无 id)'
        // U3：只读复制 blockedBy（非字符串 / 空白项丢弃）—— 三态判定用，不改任务板。
        const blockedBy = Array.isArray(task.blockedBy)
          ? task.blockedBy.filter((entry) => typeof entry === 'string' && entry.trim() !== '')
          : []
        list.push({ id, subject, status: 'pending', blockedBy })
      }
      // id 数字降序（最新在前）；无数字的脏 id 排最后；同值按字符串降序保证稳定。
      list.sort((a, b) => {
        const left = trailingNumber(a.id)
        const right = trailingNumber(b.id)
        if (left !== null && right !== null && left !== right) return right - left
        if (left !== null && right === null) return -1
        if (left === null && right !== null) return 1
        if (a.id === b.id) return 0
        return a.id < b.id ? 1 : -1
      })
      return list
    }

    /**
     * **旧交集兜底**：官方子代理目录 × 共享任务 ownerId → 子代理列表。纯函数。
     *
     * W5 起「当前/最近派遣」的主判据是 catalog.createdAt 聚类（batchesOf / displayBatchesOf）；
     * 本函数只在派遣批次算不出来时兜底（老 catalog 没有 createdAt / 只有 external），
     * 保住旧行为（external 静态行、87 条目录里按 ownerId 过滤）。
     *
     * 规则：
     *   - 只取 sharedTasksOf 结果里每个任务的 ownerId
     *   - 只到 subagentCatalog 里找 id 匹配的条目，找不到跳过
     *   - 目录可能有 87 条历史，绝不整表展示；同一 ownerId 只显示一次
     *   - name 优先，缺失用 label，再缺失用 id
     *
     * @param {unknown} catalog - 官方 subagentCatalog 投影（数组）
     * @param {Array<{ownerId: string}>} tasks - sharedTasksOf 的结果
     * @returns {Array<{id: string, name: string, mode: string}>}
     */
    function currentAgentsOf(catalog, tasks) {
      if (!Array.isArray(catalog)) return []
      const wanted = new Set()
      for (const task of Array.isArray(tasks) ? tasks : []) {
        if (task !== null && typeof task === 'object'
          && typeof task.ownerId === 'string' && task.ownerId !== '') {
          wanted.add(task.ownerId)
        }
      }
      if (wanted.size === 0) return []
      const byId = new Map()
      for (const entry of catalog) {
        if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue
        const id = typeof entry.id === 'string' && entry.id.trim() !== '' ? entry.id.trim() : ''
        if (id === '' || byId.has(id)) continue
        const label = typeof entry.label === 'string' && entry.label.trim() !== '' ? entry.label.trim() : undefined
        const name = typeof entry.name === 'string' && entry.name.trim() !== ''
          ? entry.name.trim()
          : (label !== undefined ? label : id)
        const mode = typeof entry.mode === 'string' && entry.mode !== '' ? entry.mode : 'unknown'
        byId.set(id, { id, name, label, mode })
      }
      const list = []
      for (const id of wanted) {
        const agent = byId.get(id)
        if (agent !== undefined) list.push(agent)
      }
      return list
    }

    // ── 派遣批次（官方 createdAt 聚类，刷新不丢）──────────────────
    //
    // batchesOf 仍按 createdAt 相邻间隔 > BATCH_GAP_MS 聚成多段（供轮次重建与
    // 旧宿主降级路径使用）。
    //
    // X15（2026-11-24 用户实测反馈）：展示范围从 X14 的「在跑段 ∪ 最新段」改为
    // 「**轮次累积**」（displayBatchesOf）：从当前轮起点 agent 到 catalog 末尾的
    // 全部 agent（跨 120s 批次、不管是否已完成）及其全部共享任务都显示，只有
    // 主模型派出新一轮才整轮清空替换。
    //
    // 2026-11-23 用户实测：**正在跑的子代理在面板上看不到**，只显示上一轮。
    // 根因：旧判据是「catalog ∩ in_progress 任务的 ownerId」——子代理不一定
    // 领共享任务，就被整个漏掉（W5 核心修复，至今保留）。
    //
    // 官方 subagentCatalog 每条都有 createdAt（毫秒时间戳）：同一批派发的
    // agent 时间接近，隔开一批则相距很远。因此「当前轮」可以从官方投影直接
    // 算出来 —— 页面刷新 / 重载后依然有内容，不依赖任何客户端内存。

    /**
     * 官方 subagentCatalog → **全部派遣批次**（X14 修法）。纯函数，绝不抛错。
     *
     * X14 根因（2026-11-24 用户报告）：旧 latestBatchOf 只返回**最后一段**。
     * 主 agent「分拨派发」（每拨间隔 > BATCH_GAP_MS）把目录切成多段后，
     * 早拨（含已完成）被最新一段整体顶出显示 —— 用户视角这是同一轮并发，
     * 时间切片却把它拆散了（「完成的直接挂载完成就行了，为什么要删掉呢？」）。
     *
     * 规则（内部聚类逻辑与旧 latestBatchOf 完全一致）：
     *   - 只认 createdAt 为有限数字的条目（缺失/脏值无法聚类，忽略）
     *   - 同一 id 重复出现取 createdAt 最大的一条（catalog 只增不减，容错）
     *   - 按 createdAt 升序排序，相邻间隔 > BATCH_GAP_MS 处切成新段
     *   - 返回**所有段**的数组：段间按段首 createdAt 升序、每段内按 createdAt
     *     升序；没有可用条目 → []
     *   - 不在这里排除 external（那是展示层 batchAgentsOf 的职责，便于单测聚类）
     *
     * @param {unknown} catalog - 官方 subagentCatalog 投影
     * @returns {Array<Array<{id: string, name: string, label: string|undefined, mode: string, createdAt: number}>>}
     */
    function batchesOf(catalog) {
      if (!Array.isArray(catalog)) return []
      const byId = new Map()
      let sequence = 0
      for (const entry of catalog) {
        if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue
        const id = typeof entry.id === 'string' && entry.id.trim() !== '' ? entry.id.trim() : ''
        if (id === '') continue
        const createdAt = typeof entry.createdAt === 'number' && Number.isFinite(entry.createdAt)
          ? entry.createdAt
          : null
        if (createdAt === null) continue
        const previous = byId.get(id)
        if (previous !== undefined && previous.createdAt >= createdAt) continue
        const label = typeof entry.label === 'string' && entry.label.trim() !== '' ? entry.label.trim() : undefined
        const name = typeof entry.name === 'string' && entry.name.trim() !== ''
          ? entry.name.trim()
          : (label !== undefined ? label : id)
        const mode = typeof entry.mode === 'string' && entry.mode !== '' ? entry.mode : 'unknown'
        byId.set(id, { id, name, label, mode, createdAt, sequence: sequence++ })
      }
      const entries = [...byId.values()]
      if (entries.length === 0) return []
      entries.sort((a, b) => a.createdAt - b.createdAt || a.sequence - b.sequence)
      const batches = []
      let current = []
      for (let index = 0; index < entries.length; index += 1) {
        if (index > 0 && entries[index].createdAt - entries[index - 1].createdAt > BATCH_GAP_MS) {
          batches.push(current)
          current = []
        }
        current.push({
          id: entries[index].id,
          name: entries[index].name,
          label: entries[index].label,
          mode: entries[index].mode,
          createdAt: entries[index].createdAt,
        })
      }
      if (current.length > 0) batches.push(current)
      return batches
    }

    /**
     * 官方 subagentCatalog → **最新派遣批次**（batchesOf 的薄封装：取最后一段）。
     *
     * X15 起面板「当前/最近派遣」的展示判据是「轮次累积」（displayBatchesOf）；
     * W5-P3-03：生产路径 0 调用（仅 __test 导出）；旧注释「保留给既有调用」不实。
     *
     * @param {unknown} catalog - 官方 subagentCatalog 投影
     * @returns {Array<{id: string, name: string, mode: string, createdAt: number}>}
     */
    function latestBatchOf(catalog) {
      const batches = batchesOf(catalog)
      return batches.length === 0 ? [] : batches[batches.length - 1]
    }

    /**
     * 展示批次 = **轮次累积**（X15 修法）。纯函数，绝不抛错。
     *
     * ── 决策依据（用户实测反馈，2026-11-24 20:33）────────────────
     * 用户原话：「一旦一个会话派发多了，你根本不知道是谁负责的，还有什么共享
     * 任务。我的建议是记录当前派发的，直到用户提出新的并发或者主模型派出了新的
     * 一轮的时候。就清空替换了。」
     * 即：面板记录**当前这一轮**派出的全部 agent 与共享任务，直到主模型派出新的
     * 一轮（或用户发起新的并发）才整体清空替换。
     *
     * ── 旧语义（X14，已被本修法取代）──────────────────────────
     * X14 展示范围是「在跑段 ∪ 最新段」：batchesOf 按 createdAt 相邻间隔
     * > BATCH_GAP_MS(120s) 切段，一段全员结束且不是最新段就整段退出显示。
     * 本会话实测（15 个工位 agent 被 120s 切成 6 段）：全部结束后只剩最后一段
     * 1 个（v6-docs-verify）→ 用户看到「那么多 agent 和共享任务全清空了」。
     * 根因是「按段取舍」：完成的早拨被晚拨/新段顶出，用户视角这明明是同一轮并发。
     * （X14 的 W5 核心修复「不要求领共享任务」仍有效，本轮只换成按轮累积。）
     *
     * ── 新语义（轮次累积）────────────────────────────────────
     * 展示范围 = 从**当前轮起点 agent** 到 catalog 末尾的**全部** agent（跨 120s
     * 批次、不管是否已完成），以及它们名下全部非 deleted 共享任务。轮起点用
     * 「结束时刻链条重建」判定（见 roundStartIndexOf）：
     *   approxEndedAt = now - settledMs（渲染时现算；在跑 agent 视为未结束）；
     *   从 catalog 最后一条往前回溯，agent[i] 若 createdAt ≤
     *   max(approxEndedAt[0..i-1]) + CHAIN_GAP_MS 则与前面同属一轮；一旦某条
     *   创建晚于「之前所有已结束时刻」+ CHAIN_GAP，链条断开 → 它就是新一轮首个
     *   agent（清空替换，旧轮整轮退出）。
     * 因此「全部结束」时不再塌缩到一段：本轮 15 个 agent 与 15 条任务全部保留，
     * 标题降级为「最近派遣（已结束）」但**列表不缩水**。
     *
     * ── 批空闲切轮（2026-11-26 用户规则②，新增层）─────────────
     * 「批次全部完成 → 收口」：本轮全部收工（settled / stale，无真在跑）且距**最后
     * 一个收工时刻**已满 BATCH_IDLE_GAP_MS(120s) → 此后首个新派发的 agent（createdAt
     * 落在 idleAt 之后）起**开新轮**，旧轮整轮退出显示。判据见 batchIdleStartIndexOf /
     * batchIdleOf；卡片纪元与它取「更晚者」（谁后谁有效）。用户规则①（无卡自动派发
     * 不切轮）由「前缀在跑保护」实现：被收口那批只要还有真在跑者 → 不切，新 agent 并入。
     * 作用域前提：scope 为非空字符串才启用（面板恒满足；无 scope 直调保留既有语义）。
     *
     * ── 降级 A：timing 读不到 ─────────────────────────────
     * summaries 整体读不到（旧宿主没有 useSessions / 摘要里查不到这些 agent）→
     * 无法重建轮次 → 退回 unionRunningLatest（X14 旧行为「在跑段 ∪ 最新段」），
     * 绝不抛错。
     *
     * ── 降级 B：timing 读到但疑似被宿主重启重置（M9 引入 / M10 判据升级）──
     * timingResetSuspected 命中（结束时刻挤成一团、创建跨度巨大）→ 同样退回
     * unionRunningLatest，且**不读不写持久值**（关闭「首跑把错误轮起点写盘」的污染
     * 窗口）。与降级 A 语义不同（A 读不到、B 读到假值），代码里分开成两个 return，
     * 绝不合并成一个 degraded 分支。
     *
     * ── 缺陷一（宿主重启）单调钳制 ─────────────────────────
     * 纯链条结果 roundStartIndexOf 在宿主重启、settledMs 被重置后会过度链合（详见
     * clampRoundStartIndexOf 头注释）。故链条结果再经 clampRoundStartIndexOf 用
     * **持久化的上一次轮起点**做 max 钳制（轮起点只前移）。仅在提供了 scope 且
     * 非降级路径时读写持久值；缺省 scope 时行为与旧实现完全一致。
     *
     * 顺序：段序在前（按段首 createdAt 升序）、段内 createdAt 升序；按 id 去重。
     *
     * @param {unknown} batches - batchesOf 的结果（段数组）
     * @param {unknown} summaries - useSessions(state => state.byId) 的返回值
     * @param {number} [now] - 当前毫秒时间戳（缺省 Date.now()；测试可注入固定值）
     * @param {string} [scope] - 轮边界持久化作用域（sessionId；缺省不读不写）
     * @param {{epoch?: unknown, ledgerFacts?: Map<string, {open: boolean, endedAt: number|null}>,
     *   ledger?: unknown}} [options] - epoch：卡片纪元；ledgerFacts / ledger：磁盘台账
     *   （BIP-2：摘要不可读时的 settle 事实源）
     * @returns {Array<{id: string, name: string, mode: string, createdAt: number}>}
     */
    function displayBatchesOf(batches, summaries, now, scope, options) {
      if (!Array.isArray(batches) || batches.length === 0) return []
      const context = buildDisplayBatchesContext(batches, summaries, now, scope, options)
      if (context === null) return []
      // ⚠ W5-P2-01【已按实现校正旧注释】：latestDispatch 模式**不是**「原计算照跑、
      // 函数末尾换取值」—— 无纪元时立即 return latestDispatchViewOf()，其后的批空闲 /
      // 种子 / 回滚切点 / M8 单调钳制**都不会执行**。ProgressPanel 唯一生产调用恒传
      // mode:'latestDispatch'，所以普通会话（无 confirmEpoch）的生产路径 = 本模式；
      // 下面的旧链只服务「默认直调」的单元测试与 fallback 语义，属 **legacy 代码**
      // （W5-P2-01 已记录、未删除：既有测试直接覆盖它）。若将来把 latestDispatch
      // 降为临时方案，必须恢复会话级 mode 选择，而不是删这段注释。
      if (context.latestDispatchMode === true) {
        // 纪元（用户显式意志）优先于本模式：epoch 在场时保持既有纪元语义（含 A-20 自救、
        // 批空闲取更晚、单调钳制），本模式只接管「无纪元会话」的展示范围收敛。
        if (context.epochTime === null) return latestDispatchViewOf(context)
      }
      if (context.epochTime !== null) return displayBatchesByEpoch(context)
      return displayBatchesByLegacyChain(context)
    }

    /**
     * displayBatchesOf 的上下文层：展平 / 纪元 / 批空闲种子 / 分段 / 回滚切点。
     * 纯计算 + 与抽取前逐字一致的持久化调用时序（readBatchIdleCut / writeSegments / readSegments / readRewindMark）。
     */
    function buildDisplayBatchesContext(batches, summaries, now, scope, options) {
      const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
      const latestDispatchMode = options !== null && typeof options === 'object' && options.mode === 'latestDispatch'
      // 展平所有段 → 按 id 去重（保留先出现的一条；batchesOf 已按 createdAt 升序
      // 分段，展平后即 createdAt 升序，同 id 先出现者 createdAt 更小，与容错口径一致）。
      // 分段架构：展平逻辑抽到 entriesOfBatches（与渲染 hook 共用以保证分段口径一致）。
      const entries = entriesOfBatches(batches)
      if (entries.length === 0) return null
      // ── 主判据（M11 用户设计转向）：用户确认纪元 → 轮起点 ──
      // 有确认纪元时，从「第一个 createdAt >= epochTime 的 agent」开始显示（确认前
      // 的全部清出，之后的累积）。这是**确定性**事实，不做任何时间猜测；此时不再
      // 走下面的 settledMs 链条 / 重置签名判据。仍经 M8 单调钳制做纵深防御。
      // A-18（纵深防御）：退化作用域（__global__）下纪元跨会话共享，一律不过滤。
      // 注意只对**显式的退化键**生效 —— scope 为 null/undefined 是「测试直调 / 不持久化」
      // 的既有语义（此时纪元过滤照常生效，既有 15 处直调断言依赖它）。
      const rawEpochTime = options !== null && typeof options === 'object' ? epochTimeOf(options.epoch) : null
      // ── 自动切轮的作用域前提（批空闲切轮是否启用）────────────────────
      // 批空闲切轮是**会话级「轮」语义**：只有确定了作用域（sessionId）才谈得上
      // 「这一轮」，也与轮边界持久化（clampRoundStartIndexOf / writeRoundBoundary）
      // 保持同一条作用域前提——缺省 scope（测试直调 / 未识别会话）保留既有纯链条 /
      // 纯纪元语义，向后兼容不破（CHAIN_GAP 兜底链的单元契约继续有效）。
      // 退化作用域（__global__，取不到 sessionId）**仍启用**：批空闲判据只读本会话
      // 的 entries + summaries，没有跨会话共享状态，与 A-18 关掉的纪元（跨会话共享）
      // 性质不同，不会串味；且此时用户规则同样需要生效。
      const autoCutAllowed = typeof scope === 'string' && scope !== ''
      const epochTime = scope === GLOBAL_SCOPE_KEY ? null : rawEpochTime
      // ── BIP（2026-11-26）：持久切点种子 —— 只读一次，两条路径共用 ────────
      // 用户实测 bug：重启前显示 2 个 agent（批空闲切轮生效），重启后回退显示 8 个
      // （旧轮全回来）。根因：切点纯内存推导，而重启把 subagentTiming.settledMs
      // 重置为「距重启」、subagentLastEvent 投影在首帧还可能没加载 → 切点判不出来
      // → 重置签名降级 / 纪元路径回退到纪元起点。故把切点（idleAt）落 localStorage，
      // 重启后读回作**种子**（与现算取更晚，只前移不后退）。
      // 退化作用域不读（readBatchIdleCut 内建判定，A-18 同款跨会话安全）。
      // BIP-2：磁盘台账的收工事实（跨重启可用，不依赖浏览器侧子会话摘要）。
      // 允许直接传 options.ledger（原始快照）或 options.ledgerFacts（已规整的 Map）。
      const optionLedger = options !== null && typeof options === 'object' ? options.ledger : undefined
      const ledgerFacts = options !== null && typeof options === 'object' && options.ledgerFacts !== undefined
        ? options.ledgerFacts
        : (optionLedger !== undefined && optionLedger !== null ? ledgerSettleFactsOf(optionLedger) : undefined)
      const storedIdleCut = autoCutAllowed === true ? readBatchIdleCut(scope, at) : null
      const seedStartByIdleAt = storedIdleCut === null
        ? -1
        : batchIdleSeedStartIndexOf(entries, summaries, storedIdleCut.idleAt, ledgerFacts)
      // BIP4：第二道磁盘锚 —— 上次算出的轮起点 **agent id**，按 id 找下标（不依赖时间）。
      const storedStart = autoCutAllowed === true ? readBatchIdleStart(scope, at) : null
      let seedStartById = storedStart === null ? -1 : indexOfEntryId(entries, storedStart.roundStartId)
      // 防御：越界下标一律作废（脏/陈旧种子不得把面板切空或切到不存在的位置）。
      if (seedStartById >= entries.length) seedStartById = -1
      const seedStart = seedStartByIdleAt > seedStartById ? seedStartByIdleAt : seedStartById
      // ── 分段架构（用户方案：批=数据结构）主判据 ────────────────────────────
      // 台账 run 时间轴单遍分段（segmentsOf）：当前轮 = 最后一个批 + 在跑者。优先用现算
      // 分段；台账完全读不到（现算为空）才读持久分段兜底（重启后台账未加载的首帧）。
      // 旧判据链（batchIdleCutOf / roundStartIndexOf / M8）仅在 effectiveSegments 为空时兜底。
      const optionSegments = options !== null && typeof options === 'object' ? options.segments : undefined
      // NEW-11：会话级事件源（useSessionStatus）透传给展示层的 settle 判态。
      const optionStatuses = options !== null && typeof options === 'object' ? options.statuses : undefined
      const computedSegments = Array.isArray(optionSegments)
        ? optionSegments
        : segmentsOf(ledgerFacts, entries, BATCH_IDLE_GAP_MS, { summaries, now: at, statuses: optionStatuses })
      const persistedSegments = computedSegments.length === 0 && autoCutAllowed === true
        ? readSegments(scope, at)
        : null
      const effectiveSegments = computedSegments.length > 0
        ? computedSegments
        : (persistedSegments === null ? [] : persistedSegments.batches)
      const segmentCut = autoCutAllowed === true && effectiveSegments.length > 0
        ? segmentCutIndexOf(entries, effectiveSegments, summaries, at, ledgerFacts)
        : -1
      // 现算分段非空 → 持久化（纯兜底语义：现算永远优先，重启后台账未加载时读回）。
      if (computedSegments.length > 0 && autoCutAllowed === true) writeSegments(scope, computedSegments, at)
      // ── RW（2026-11-26）：回滚点 = **强切轮点** ─────────────────────────
      // 用户回滚后重新发消息就是新的一轮（旧分支的派发不该再算「本轮」）。回滚标记
      // 由 detectRewindForScope 落盘；这里只做「切点 → 下标」，并与批空闲 / 种子
      // **取更晚者**（谁后谁有效，与纪元×批空闲同一套「取更晚」语义）。
      // 空面板保护：回滚点之后还没有任何条目 → 不切（rewindCutIndexOf 返回 -1 或
      // 越界都被丢弃）——「不误清记录」优先，绝不因回滚把面板清空。
      const optionRewind = options !== null && typeof options === 'object' ? options.rewind : undefined
      const storedRewind = optionRewind !== undefined
        ? normalizeRewindMark(optionRewind)
        : (autoCutAllowed === true ? readRewindMark(scope, at) : null)
      let rewindCut = rewindCutIndexOf(entries, storedRewind)
      if (rewindCut >= entries.length) rewindCut = -1
      return { batches, summaries, now, at, entries, latestDispatchMode, autoCutAllowed, epochTime,
        ledgerFacts, seedStart, effectiveSegments, segmentCut, scope, rewindCut, optionSegments, optionStatuses }
    }

    /** 分段切点 → { index, idleAt }（无切点返回 null）。 */
    function segmentIdleCutOf(segmentCut, effectiveSegments, at) {
      if (segmentCut < 0) return null
      const lastBatch = effectiveSegments[effectiveSegments.length - 1]
      const idleAt = lastBatch !== null && typeof lastBatch.startAt === 'number' && Number.isFinite(lastBatch.startAt) ? lastBatch.startAt : at
      return { index: segmentCut, idleAt }
    }

    /**
     * 【变更 2026-11-28 按派发批次显示】latestDispatch 模式收口。
     * 把展示范围收敛为「batches 的最后一个启动批 + 更早批次中 settleFactOf 判 running 的
     * agent」。判据用 settleFactOf（台账 + 摘要双源）而不是 isRunning：台账判 stale
     * 的孤儿 open 不再误留，真在跑（新起点 / 新事件）才保留。返回按 entries 原序
     * （createdAt 升序 = 展示序）。段与批都在 → 正常取值；任一缺失 → 透传原结果
     * （守旧路径，不猜）。纪元命中时显式意志优先，本模式不覆盖纪元语义。
     */
    function latestDispatchViewOf(context) {
      const { batches, entries, summaries, at, ledgerFacts, effectiveSegments, optionSegments, optionStatuses } = context
      // NEW-7：优先用**台账分段**的最后一个批（分段按 run 时间轴，能正确
      // 处理「同一 agent id 多轮复用」）；没有分段时退回旧 catalog
      // 批次口径（保持 22d 既有行为）。两种口径都只保留最后批成员 +
      // 更早批中仍真在跑的 agent。
      const lastSeg = Array.isArray(optionSegments) && effectiveSegments.length > 0
        ? effectiveSegments[effectiveSegments.length - 1]
        : null
      const lastBatch = Array.isArray(batches) && batches.length > 0 ? batches[batches.length - 1] : null
      if (lastSeg === null && (lastBatch === null || !Array.isArray(lastBatch))) return entries
      const keepIds = new Set()
      if (lastSeg !== null && Array.isArray(lastSeg.agentIds)) {
        // NEW-7：分段末批内再按 catalog 派发批收口（与 SEG-16 的「最近一次
        // 派发的启动批」口径一致：5min > 2min 的 d/e 仍算两次派发）。
        const memberIds = new Set(lastSeg.agentIds.filter((id) => typeof id === 'string' && id !== ''))
        const memberEntries = entries.filter((entry) => entry !== null && typeof entry === 'object'
          && typeof entry.id === 'string' && memberIds.has(entry.id))
        const memberBatches = batchesOf(memberEntries)
        const startBatch = memberBatches.length > 0 ? memberBatches[memberBatches.length - 1] : []
        for (const entry of startBatch) {
          if (entry !== null && typeof entry === 'object' && typeof entry.id === 'string') keepIds.add(entry.id)
        }
      } else {
        for (const entry of lastBatch) {
          if (entry !== null && typeof entry === 'object' && typeof entry.id === 'string') keepIds.add(entry.id)
        }
      }
      for (const entry of entries) {
        if (entry === null || typeof entry !== 'object' || typeof entry.id !== 'string') continue
        if (keepIds.has(entry.id)) continue
        const kind = settleFactOf(summaries, entry.id, at, ledgerFacts, optionStatuses).kind
        if (kind === 'running') { keepIds.add(entry.id); continue }
        if (kind === 'stale' && isRunning(summaries, entry.id) === true
          && staleRunningOf(summaries, entry.id, at) !== true) keepIds.add(entry.id)
      }
      return entries.filter((entry) => keepIds.has(entry.id))
    }

    /** displayBatchesOf 的纪元分支（确认卡纪元 → 轮起点，含 A-20 自救 / 批空闲取更晚 / M8 单调钳制）。 */
    function displayBatchesByEpoch(context) {
      const { summaries, now, at, entries, autoCutAllowed, epochTime, ledgerFacts, seedStart, effectiveSegments,
        segmentCut, scope, rewindCut, optionStatuses } = context
      let startByEpoch = roundStartByEpoch(entries, epochTime)
      if (startByEpoch >= entries.length) {
        // 确认后尚无新 agent（全部早于纪元）→ 清空（不是显示旧轮）。
        //
        // A-20 自愈（批次 1）：**时钟回拨**会让「确认之后派发」的 agent 的
        // createdAt 小于纪元 epochTime → 被 roundStartByEpoch 判为「确认前」→
        // 面板显示为空，即使确实有新 agent 在跑（纪元路径是硬过滤，没有
        // settledMs 那样的降级兜底）。故：只要存在**在跑** agent（timing.active），
        // 就绝不返回空 —— 把纪元起点钳到「最早一个在跑 agent」的下标，让在跑者
        // 及其后条目照常显示。没有在跑者时才清空（真·确认后尚未派发）。
        // 与 timingResetSuspected 同思路：读不到 timing 时不妄判（isRunning 恒 false）。
        const rescue = firstRunningIndexOf(entries, summaries, ledgerFacts, now)
        if (rescue < 0) return []
        startByEpoch = rescue
      }
      // NEW-7：保存「纪元自身定的起点」，用于判断后续批空闲/种子是否
      // 真的把轮起点**前移**了（前移后要补回旧批真在跑者）。
      const epochStartIndex = startByEpoch
      // ── 批空闲切轮 vs 卡片纪元：**取更晚者**（谁后谁有效）──────────
      // 用户规则③的例外条款：卡片纪元是用户显式意志，永远是切轮候选；但若用户
      // 点卡之后又过了很久（> BATCH_IDLE_GAP_MS）才派发，批空闲切点比纪元更晚
      // → 由批空闲定轮起点（纪元不过滤掉更晚的新轮）。反之用户刚派发完再点卡，
      // 纪元更晚 → 纪元清空（startByEpoch > idleStart，保持不变）。
      // 与 epochTime 取 max 等价（entries 已按 createdAt 升序，下标大 = 时刻晚）。
      // M10 组合判据：timing 疑似被宿主重启重置时**不采信**批空闲切点（重置后的
      // settledMs / lastEvent 关系不可信，链上时间全是假值）→ 保持纯纪元语义。
      // 无作用域直调（测试 / 未识别会话）→ 跳过批空闲，保留既有纯纪元语义。
      // 重置签名命中时**不采信现算切点**（读到的收工时刻是假值）；但持久切点
      // （BIP：重启前已成立的磁盘事实）照旧生效 —— 这正是用户实测 bug 的修法。
      const resetSuspectedEpoch = autoCutAllowed === true
        && timingResetSuspected(entries, summaries, at) === true
      // 重置签名命中 → 不采信 summaries 派生的收工时刻（假值），**改用磁盘台账**
      // （BIP-2：ledger.jsonl 的 endedAt，重启后仍可用）。两条都没有 → 不做批空闲，
      // 保持纯纪元语义（旧行为，[BI-16..18] 不回归）。
      // 分段架构：有分段 → 用分段切点（台账权威，不受 reset 摘要假值影响）；
      // 分段为空（台账完全读不到）→ 旧链 batchIdleCutOf 兜底。
      const idleCut = autoCutAllowed === true
        ? (effectiveSegments.length > 0
            ? segmentIdleCutOf(segmentCut, effectiveSegments, at)
            : batchIdleCutOf(entries, resetSuspectedEpoch === true ? undefined : summaries, at, { ledgerFacts }))
        : null
      if (idleCut !== null) {
        if (idleCut.index > startByEpoch) startByEpoch = idleCut.index
        // 持久化切点：只写「现算（timing 或台账均可）、且未被重置签名污染」的值；单调不回退。
        writeBatchIdleCut(scope, idleCut.idleAt, at)
        // BIP4：轮起点 id 同步落盘（第二道磁盘锚；按 id 找下标，不依赖时钟）。
        writeBatchIdleStart(scope, entries, idleCut.index, idleCut.idleAt, at)
      }
      if (seedStart > startByEpoch) startByEpoch = seedStart
      // RW：回滚点同样只前移轮起点（回滚后=新轮；与批空闲取更晚）。
      if (rewindCut > startByEpoch) startByEpoch = rewindCut
      // A-21：纪元起点是**确定性事实**，不受 M8 单调钳制约束（trusted）。
      // 否则上一轮曾把 start 钳到更晚时，持久值会压过纪元起点，「确认清空旧轮」
      // 语义失效（时钟回拨 / 多标签页可构造）。
      const startIndex = clampRoundStartIndexOf(entries, startByEpoch, scope, at, { trusted: true })
      const tail = entries.slice(startIndex)
      // NEW-7：切点被批空闲 / 持久种子**前移**时，补回：
      //   · 最新分段批里被复用的老 id（catalog 行 createdAt 更早）—— 用户要看到
      //     「l5」这类本轮重新派发的行；
      //   · 旧批中仍真在跑的 agent。
      // 但不把中间旧轮已收工行带回来（那正是 NEW-7 的用户报险）。
      const forwardCut = startIndex > epochStartIndex && (idleCut !== null || seedStart > epochStartIndex)
      if (forwardCut) {
        const lastSeg = effectiveSegments.length > 0 ? effectiveSegments[effectiveSegments.length - 1] : null
        const lastSegIds = new Set(lastSeg !== null && Array.isArray(lastSeg.agentIds) ? lastSeg.agentIds : [])
        const extras = []
        for (let index = 0; index < startIndex; index += 1) {
          const entry = entries[index]
          if (entry === null || typeof entry !== 'object' || typeof entry.id !== 'string') continue
          if (lastSegIds.has(entry.id)) { extras.push(entry); continue }
          if (settleFactOf(summaries, entry.id, at, ledgerFacts, optionStatuses).kind === 'running') extras.push(entry)
        }
        if (extras.length > 0) return extras.concat(tail)
      }
      return tail
    }

    /**
     * displayBatchesOf 的 legacy 兜底链（无确认纪元）。
     * @legacy W5-P2-01：以下兜底链在生产路径不可达（ProgressPanel 恒传
     * mode:'latestDispatch'，且无纪元时已上方早退）；保留仅为既有直调单元测试。
     * ── 兜底链（无确认纪元：本会话从未确认过并发，如纯串行）：
     *    **批空闲切轮**（用户规则②，新增层）→ lastEvent 时间链（跨重启事实）
     *    → settledMs + M10 判据 → M8 单调钳制 ──
     * 层次（从上到下，越上越强）：
     *   ① 卡片纪元（displayBatchesByEpoch）
     *   ② 批空闲切轮：本轮全收工 + 空闲 ≥ 120s → 之后首个新 agent 起开新轮
     *   ③ lastEvent 时间链（roundStartIndexOf）
     *   ④ settledMs + M10 重置签名（timingResetSuspected → 降级 unionRunningLatest）
     *   ⑤ M8 持久轮边界单调钳制（clampRoundStartIndexOf）
     * ② 只前移轮起点，且**不修改** ③④⑤ 的任何判据：批空闲判不出来（有在跑 /
     * 时间源读不到 / gap 未满）时原样落到 ③④⑤，故 M10 重置签名降级链完全不回归。
     */
    function displayBatchesByLegacyChain(context) {
      const { batches, summaries, at, entries, autoCutAllowed, ledgerFacts, seedStart, effectiveSegments,
        segmentCut, scope, rewindCut } = context
      const round = roundStartIndexOf(entries, summaries, at)
      const resetSuspected = timingResetSuspected(entries, summaries, at)
      // ── ② 批空闲（先于所有降级分支）───────────────────────────────────
      // 重置签名命中 → summaries 的收工时刻是假值，改用**磁盘台账**（BIP-2）；
      // 台账也读不到 → 切点算不出来 → 原样落到下面的降级 / 兜底链（旧行为不变）。
      if (autoCutAllowed === true) {
        const idleCut = effectiveSegments.length > 0
          ? segmentIdleCutOf(segmentCut, effectiveSegments, at)
          : batchIdleCutOf(entries, resetSuspected === true ? undefined : summaries, at, { ledgerFacts })
        if (idleCut !== null) {
          // 持久化切点（单调不回退）：下一轮重启后的种子就是它。
          writeBatchIdleCut(scope, idleCut.idleAt, at)
          writeBatchIdleStart(scope, entries, idleCut.index, idleCut.idleAt, at)
          const cutStart = Math.max(idleCut.index, seedStart, rewindCut)
          return entries.slice(clampRoundStartIndexOf(entries, cutStart, scope, at))
        }
      }
      // 降级路径 A（timing 读不到）：旧宿主 / 摘要缺失，无法重建轮次 → 旧 X14 并集。
      // BIP：timing 读不到时持久切点仍是**磁盘事实**（重启后 lastEvent 投影尚未
      // 加载正是此形态）→ 有种子就用它，没有才退回旧 X14 并集（向后兼容不破）。
      if (round.degraded === true) {
        // RW：回滚点也是磁盘事实 → 与种子取更晚者（没有回滚标记时与旧实现等价）。
        const cutStart = Math.max(seedStart, rewindCut)
        if (cutStart >= 0) return entries.slice(cutStart)
        return unionRunningLatest(batches, summaries)
      }
      // 降级路径 B（M9：timing 读得到但疑似被宿主重启重置）——与 A 语义不同，绝不合并：
      // A 是「我们读不到 timing」，B 是「读到了、但读到的是被重置的假值」。B 命中时若
      // 继续走链条重建 + 持久化，会把「全天 18 agent 链成一轮」的错误轮起点写进
      // localStorage（首跑污染窗口，M8 漏洞）→ 故此处**直接降级显示、且不读不写持久值**。
      // 批空闲切点同理不采信：重置后的收工时刻是假值，据此切轮会清掉不该清的记录。
      if (resetSuspected === true) {
        // 降级 B：仍**不读不写轮边界**（M9/M10 污染窗口约束不动），但持久切点是
        // 重启前已成立的磁盘事实 —— 正是 BIP 要用的兜底（实测：重启后 2 → 8 回退）。
        // RW：回滚点同属「重启前已成立的磁盘事实」，同口径参与。
        const cutStart = Math.max(seedStart, rewindCut)
        if (cutStart >= 0) return entries.slice(cutStart)
        return unionRunningLatest(batches, summaries)
      }
      // 缺陷一：用持久轮起点对链条结果做单调钳制（缺省 scope → 原样返回链条结果）。
      // BIP：持久切点与链条起点取更晚（切点只会前移轮起点）。
      const startIndex = clampRoundStartIndexOf(entries, Math.max(round.start, seedStart, rewindCut), scope, at)
      return entries.slice(startIndex)
    }

    /**
     * X14 旧行为（降级路径）：展示「在跑段 ∪ 最新段」。纯函数，绝不抛错。
     *
     * 只在 summaries 整体读不到、无法重建轮次时使用（旧宿主 / 裁剪构建）。
     * 无在跑成员时退化为「最新段」（= 最旧的单段行为）。
     *
     * @param {unknown} batches - batchesOf 的结果（段数组）
     * @param {unknown} summaries - useSessions(state => state.byId) 的返回值
     * @returns {Array<{id: string, name: string, mode: string, createdAt: number}>}
     */
    function unionRunningLatest(batches, summaries) {
      if (!Array.isArray(batches) || batches.length === 0) return []
      const out = []
      const seenIds = new Set()
      const pushBatch = (batch) => {
        if (!Array.isArray(batch)) return
        for (const entry of batch) {
          if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue
          if (typeof entry.id !== 'string' || entry.id === '') continue
          if (seenIds.has(entry.id)) continue
          seenIds.add(entry.id)
          out.push(entry)
        }
      }
      for (let index = 0; index < batches.length; index += 1) {
        const batch = batches[index]
        if (!Array.isArray(batch) || batch.length === 0) continue
        const isLatest = index === batches.length - 1
        let batchRunning = false
        for (const entry of batch) {
          if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue
          if (typeof entry.id === 'string' && isRunning(summaries, entry.id) === true) {
            batchRunning = true
            break
          }
        }
        if (batchRunning || isLatest) pushBatch(batch)
      }
      return out
    }

    /**
     * 轮起点（结束时刻链条重建）。纯函数，绝不抛错。
     *
     * 返回 { start, degraded }：
     *   - degraded=true：整批 agent 的 timing 都读不到（旧宿主 / 摘要缺失），无法
     *     重建 → 调用方退回 unionRunningLatest；此时 start 无意义。
     *   - start：本轮在 entries 中的起始下标（含）。从 start 到末尾即当前轮全部
     *     agent；全轮延续时 start=0。
     *
     * approxEndedAt 规则（每个 agent）：
     *   - 在跑（timing.active 存在）→ 未结束，无 approxEndedAt，不参与「之前已
     *     结束时刻」的最大值计算（还在动，不能当已结束边界）。
     *   - timing 可读且 settledMs 有限 → approxEndedAt = now - settledMs。
     *   - timing 可读但 settledMs 缺失 / timing 不可读 → 保守取 approxEndedAt =
     *     其 createdAt（最早可能的结束时刻，绝不把链条错误延长）。
     *
     * 回溯判据（i 从末尾到 1）：
     *   maxBefore = max(approxEndedAt[0..i-1])（仅已结束者；全为在跑时无定义）
     *   - maxBefore 无定义（之前的都在跑）→ 链条延续
     *   - entries[i].createdAt ≤ maxBefore + CHAIN_GAP_MS → 延续
     *   - 否则链条在此断开 → start=i
     *
     * @param {Array<{id: string, createdAt: number}>} entries - createdAt 升序、已去重
     * @param {unknown} summaries - useSessions 的 byId 表
     * @param {number} now - 当前毫秒时间戳
     * @returns {{start: number, degraded: boolean}}
     */
    function roundStartIndexOf(entries, summaries, now) {
      const n = Array.isArray(entries) ? entries.length : 0
      if (n === 0) return { start: 0, degraded: false }
      // 整体可读性：一个都读不到 → 降级（旧宿主 / 摘要缺失）。
      let anyReadable = false
      for (const entry of entries) {
        if (timingReadable(summaries, entry.id) === true) { anyReadable = true; break }
      }
      if (!anyReadable) return { start: n - 1, degraded: true }
      // 每个 agent 的 approxEndedAt：null = 在跑（未结束）、数字 = 近似结束时刻。
      const endedAt = new Array(n)
      for (let index = 0; index < n; index += 1) {
        const entry = entries[index]
        if (isRunning(summaries, entry.id) === true) { endedAt[index] = null; continue }
        if (timingReadable(summaries, entry.id) === true) {
          // M11：优先用「最后事件时刻」（subagentLastEvent 投影，跨重启不变的历史事实）
          // 作为真实结束时刻 —— 它不受 settledMs 重启重置影响。
          const lastEvent = lastEventOf(summaries, entry.id)
          if (lastEvent !== undefined) {
            endedAt[index] = lastEvent
            continue
          }
          const timing = summaries[entry.id].projectionValues.subagentTiming
          const settled = timing.settledMs
          if (typeof settled === 'number' && Number.isFinite(settled)) {
            endedAt[index] = now - settled
            continue
          }
        }
        // 可读但 settledMs 缺失 / 不可读 → 保守取 createdAt（不延长链条）。
        endedAt[index] = entry.createdAt
      }
      // prefixMax[index] = max(endedAt[0..index])（忽略 null 的在跑者）。
      const prefixMax = new Array(n)
      let runningMax = null
      for (let index = 0; index < n; index += 1) {
        if (endedAt[index] !== null && (runningMax === null || endedAt[index] > runningMax)) {
          runningMax = endedAt[index]
        }
        prefixMax[index] = runningMax
      }
      // 从末尾往前回溯，找链条断点。
      let start = 0
      for (let index = n - 1; index >= 1; index -= 1) {
        const maxBefore = prefixMax[index - 1]
        if (maxBefore === null) continue // 之前的都在跑 → 延续
        if (entries[index].createdAt <= maxBefore + CHAIN_GAP_MS) continue
        start = index
        break
      }
      return { start, degraded: false }
    }

    /**
     * **timing 重置签名检测**（M9 引入，M10 判据升级为「关系判别式」；纯函数，绝不抛错）。
     *
     * 只解决一个问题：宿主重启后，{@link roundStartIndexOf} 会不会因为 timing 被重置而
     * 过度链合（把重启前多轮 agent 全链成一轮）。M8 的 clamp 用「持久值」钳制它，但
     * **首跑撞上重启**时还没有持久值可钳（新会话 / 首次部署 / localStorage 被清），于是
     * 链条重建直接跑在重置数据上 → 全表；若再调用 writeRoundBoundary 把错误轮起点写盘，
     * 污染还会被持久化（M8 漏洞）。本函数负责在「读到 timing、但读到的值明显是被重置的」
     * 时给出**独立判据**，让 displayBatchesOf 走「降级显示 + 不读不写持久值」。
     *
     * ── 为什么能判出来（宿主重启的重置特征）──────────────────────────
     * 宿主重启把每个子会话 subagentTiming.settledMs 重置为「距重启时刻」，且各会话投影
     * 是**错峰重算**的，settledMs 天然带分钟级散布（V9 真实 4-agent 批实测 approxEndedAt
     * 挤在 10.7min 内：26958/38356/546027/641313）。故 approxEndedAt = now - settledMs
     * 全部落在**重启时刻附近（分钟级簇）**，而 createdAt 是真实历史、跨度以小时计。
     * 正常运行时相反：结束时刻天然分散（spread 小时级）。
     *
     * ── M10 判别式（V9-R1 召回修复：旧「endSpread 严格 < CHAIN_GAP」被真实重启数据击穿）──
     * 旧判据要求 endSpread **严格 < 10min**；真实重启批 endSpread=614355（10.2min）> 600000
     * → 漏检（且各会话投影**错峰重算**，settledMs 天然分钟级散布，严格 10min 召回不足）。
     * 单纯放宽 endSpread 阈值（方向 A：< 30min）会把「滚动长轮集中收尾」误判为重置（假阳性，
     * 与形状 3 数学冲突）。故采用**方向 A 的放宽聚类 + 方向 B 的强关系判别式**的组合：
     *
     * 判据（对候选集计算，候选 = timingReadable 且**不在跑**且 settledMs 有限的 agent）：
     *   · 候选数 < 2 → 不命中（**保守放行**：样本不足不妄判，维持 M8 现状链重建）。
     *   · createdSpread = max(createdAt) - min(createdAt)（**同一候选集**）；
     *     要求 createdSpread **严格大于** 2 * CHAIN_GAP_MS（排除单短跑批次）。
     *   · endSpread = max(approxEndedAt) - min(approxEndedAt)；
     *     要求 endSpread **严格小于** 3 * CHAIN_GAP_MS（结束聚成一簇，容忍分钟级散布）。
     *   · 关系式：min(approxEndedAt) **严格大于** max(createdAt)——**连最早的结束都晚于最新创建**。
     *   三条同时成立 → 命中。
     *
     * 为什么这样能区分（关系式是关键、且等价于方向 B「全部」形态但阈值取 max(createdAt)）：
     * 重置后所有 approxEndedAt≈重启时刻（重启在所有创建之后），故**全体**结束晚于最新创建 →
     * minEnd > maxCreated 成立；正常日/滚动收尾里早创建者在各自真实完成时刻结束（早于最新
     * 创建）→ 该条不成立 → 不命中。相较「lateCount≥半数（阈值 maxCreated+CHAIN_GAP）」：正常
     * 流里「当前轮跑得久」的那半批也会晚于 maxCreated+CHAIN_GAP（如 TWO_ROUNDS 的 r2a/r2b），
     * 半数计数会假阳性；改判「**全部**结束 > 最新创建」既排除该半批、又不依赖脆弱的 10min 间距。
     *
     * ── 边界设计（在跑者混入）────────────────────────────────────
     * **在跑者既不参与 endSpread 也不参与 createdSpread**（它们没有「结束时刻」，且若
     * 其 createdAt 天然最晚，掺进 createdSpread 只会无端放大跨度、抬高误报，故一并排除）。
     * 排除是保守方向：真正重启场景里老 agent 都已结束，候选集即全体，不影响命中；
     * 若重置时恰好有在跑者导致候选 < 2，则滑回「不命中 → M8 现状」，属可接受降级。
     *
     * @param {Array<{id: string, createdAt: number}>} entries - createdAt 升序、已去重
     * @param {unknown} summaries - useSessions 的 byId 表
     * @param {number} now - 当前毫秒时间戳
     * @returns {boolean} true = 疑似宿主重启重置了 timing
     */
    function timingResetSuspected(entries, summaries, now) {
      const n = Array.isArray(entries) ? entries.length : 0
      if (n < 2) return false
      const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
      const endedAts = []
      const createdAts = []
      for (let index = 0; index < n; index += 1) {
        const entry = entries[index]
        if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue
        if (timingReadable(summaries, entry.id) !== true) continue
        // 在跑者不参与（见头注释「边界设计」）。
        if (isRunning(summaries, entry.id) === true) continue
        // M11：有「最后事件时刻」这一真实历史事实时优先用它 —— 真实结束时刻天然
        // 分散（小时级），不会落进「重置聚簇」判据，从而避免把「其实读得到真相」的
        // 会话误判成 timing 被重置。无 lastEvent 时才退回 now - settledMs（M10 现状）。
        const lastEvent = lastEventOf(summaries, entry.id)
        let endedAt
        if (lastEvent !== undefined) {
          endedAt = lastEvent
        } else {
          const timing = summaries[entry.id].projectionValues.subagentTiming
          const settled = timing.settledMs
          if (typeof settled !== 'number' || !Number.isFinite(settled)) continue
          endedAt = at - settled
        }
        if (!Number.isFinite(endedAt)) continue
        endedAts.push(endedAt)
        createdAts.push(entry.createdAt)
      }
      if (endedAts.length < 2) return false
      // ── 判据①（保留）：创建跨度巨大 = 这段 catalog 跨越多个真实轮次（非单短跑）──
      let minCreated = createdAts[0]
      let maxCreated = createdAts[0]
      for (const value of createdAts) {
        if (value < minCreated) minCreated = value
        if (value > maxCreated) maxCreated = value
      }
      // 严格大于：创建跨度必须远超一「轮」的合理宽度（恰等不命中，边界钉死）。
      if (!(maxCreated - minCreated > 2 * CHAIN_GAP_MS)) return false
      // ── 判据②（M10 关系判别式，替代旧「endSpread 严格 < CHAIN_GAP」的脆阈值）──
      // (a) 结束时刻仍聚成一簇：endSpread < 3*CHAIN_GAP（放宽到 30min，容忍重启错峰重算的
      //     分钟级散布；V9 真实批 endSpread=614355≈10.2min，旧 10min 阈值恰被击穿）。
      let minEnd = endedAts[0]
      let maxEnd = endedAts[0]
      for (const value of endedAts) {
        if (value < minEnd) minEnd = value
        if (value > maxEnd) maxEnd = value
      }
      if (!(maxEnd - minEnd < 3 * CHAIN_GAP_MS)) return false
      // (b) 关键关系：**连最早的结束时刻都晚于「最新创建时刻」**（minEnd > max(createdAt)）。
      //     正常流里早创建的 agent 在各自真实完成时刻结束（远早于最新创建）；滚动收尾形状里
      //     早完成者亦然。只有 timing 被重置到「所有创建之后」的同一簇，才会全体晚于最新创建。
      //     此条同时排除「当前轮跑得久、结束晚于 maxCreated+CHAIN_GAP」的正常半批（仅个别晚，
      //     非全体），故比「lateCount≥半数」更稳（不变式：全部结束 > 最新创建）。
      return minEnd > maxCreated
    }

    // ── 轮边界持久化 + 单调钳制（缺陷一）──────────────────────────────
    //
    // 根因（宿主重启后实测，主代理探针 timing-reset-check.mjs）：重启把所有子会话
    // subagentTiming.settledMs 重置为「距重启时刻」（实测 21:37 结束的 agent 重启后
    // settledMs=27s、21:50 结束的=38s、21:31 结束的=9min）。于是 approxEndedAt =
    // now - settledMs 全部聚到重启时刻附近 → roundStartIndexOf 回溯时 maxBefore 恒≈now，
    // 几乎任何 createdAt 都落进 +CHAIN_GAP → 链条被**过度延长**，把重启前的多轮
    // agent 全链成同一轮（实测 18 个 agent 同轮、displayBatchesOf 拉出全部 30 条共享
    // 任务，面板退化成 agentTeam 面板）。
    //
    // 关键不变式：轮起点只会**向前移**（新一轮只能由「链条断裂后新建的 agent」开启；
    // 既有 agent 不可能被追溯划入新一轮）。据此：把上一次成功算出的轮起点持久化；
    // 重算得 chainStart 后与原持久轮起点取 max —— 过度链合（chainStart 偏小）被钳回
    // 正确起点；真实新轮（chainStart 前移，> persistedStart）则不受阻（max 取前者）。
    const ROUND_BOUNDARY_PREFIX = 'tp-round-boundary:'
    /**
     * 持久轮边界的有效期（7 天）。
     *
     * updatedAt 只在「轮起点 / catalog 末条 id 变化」时刷新，因此 TTL 表达的是
     * 「这个轮边界多少天没被重新确认」。真实会话的轮次时长以小时计，远小于 7 天；
     * 取 7 天可确保：① 正常重启（重启前刚写过，updatedAt 很新）不被误判陈旧而失效；
     * ② 宿主长期停用、会话被复用时遗留的陈旧边界（>7 天）被丢弃，避免钳到早已结束
     * 的旧轮。7 天 =「明显大于任何真实轮次、又小于跨周复用间隔」的折中。
     */
    const ROUND_BOUNDARY_TTL_MS = 7 * 24 * 60 * 60 * 1000

    /** 轮边界存储键（与 stickyKeyOf 同作用域：sessionId 优先，缺省 __global__）。 */
    function roundBoundaryKeyOf(scope) {
      const id = typeof scope === 'string' && scope !== '' ? scope : '__global__'
      return ROUND_BOUNDARY_PREFIX + id
    }

    /** 解析持久轮边界；脏值 / 缺 roundStartId → null。绝不抛错。 */
    function parseRoundBoundary(raw) {
      const obj = parseJson(raw)
      if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) return null
      const roundStartId = typeof obj.roundStartId === 'string' ? obj.roundStartId : ''
      if (roundStartId === '') return null
      return {
        lastCatalogId: typeof obj.lastCatalogId === 'string' ? obj.lastCatalogId : '',
        roundStartId,
        updatedAt: typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : 0,
      }
    }

    /** 读持久轮边界（含 TTL 陈旧判定）；无 / 脏 / 陈旧 → null。绝不抛错。 */
    function readRoundBoundary(scope, now) {
      const parsed = parseRoundBoundary(storageGet(roundBoundaryKeyOf(scope)))
      if (parsed === null) return null
      const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
      if (parsed.updatedAt > 0 && at - parsed.updatedAt > ROUND_BOUNDARY_TTL_MS) {
        // A-23：TTL 过期不只判 null，顺手回收该键 —— 否则过期键永久占位
        // （与卸载清理互补：长期不卸载的场景靠这里回收）。静默，绝不抛错。
        storageRemove(roundBoundaryKeyOf(scope))
        return null
      }
      return parsed
    }

    /** entries 中按 id 找下标；找不到 → -1。 */
    function indexOfEntryId(entries, id) {
      if (!Array.isArray(entries) || typeof id !== 'string' || id === '') return -1
      for (let i = 0; i < entries.length; i += 1) {
        const e = entries[i]
        if (e !== null && typeof e === 'object' && e.id === id) return i
      }
      return -1
    }

    /**
     * 写持久轮边界。**只在 non-degraded 路径调用**（displayBatchesOf 在 degraded 时
     * 已提前返回 unionRunningLatest，不会走到这里；满足「降级路径不写不删」）。
     * 去抖：lastCatalogId + roundStartId 未变则不重写，避免每渲染写盘，此时
     * updatedAt 保持首次确立时刻。绝不抛错。
     */
    function writeRoundBoundary(scope, entries, startIndex, now) {
      if (!Array.isArray(entries) || entries.length === 0) return
      const start = Number.isInteger(startIndex) && startIndex >= 0 && startIndex < entries.length
        ? startIndex
        : 0
      const startEntry = entries[start]
      const lastEntry = entries[entries.length - 1]
      const roundStartId = startEntry !== null && typeof startEntry === 'object'
        && typeof startEntry.id === 'string' ? startEntry.id : ''
      const lastCatalogId = lastEntry !== null && typeof lastEntry === 'object'
        && typeof lastEntry.id === 'string' ? lastEntry.id : ''
      if (roundStartId === '') return
      const key = roundBoundaryKeyOf(scope)
      const existing = parseRoundBoundary(storageGet(key))
      if (existing !== null && existing.lastCatalogId === lastCatalogId
        && existing.roundStartId === roundStartId) return
      const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
      storageSet(key, JSON.stringify({ lastCatalogId, roundStartId, updatedAt: at }))
    }

    /**
     * 单调钳制轮起点（缺陷一核心）。纯计算 + 受控持久化，绝不抛错。
     *
     * finalStart = max(chainStart, persistedStart)：
     *   - persistedStart = 持久值 roundStartId 在当前 entries 中的下标；找不到
     *     （catalog 被清 / 换会话）→ 忽略持久值。
     *   - 额外 catalog 连续性守卫：持久值 lastCatalogId 若非空却已不在当前 entries
     *     （catalog 被整体替换）→ 同样忽略持久值，避免跨环境误钳。
     *
     * @param {Array} entries - createdAt 升序、已去重的 catalog 条目
     * @param {number} chainStart - roundStartIndexOf 的 start（可能因 timing 重置偏小）
     * @param {string} [scope] - 作用域键；缺省（测试直调 / 无 sessionId）时**不读不写**
     *   持久值，行为与旧实现完全一致（纯链条结果）。
     * @param {number} now - 当前时刻
     * @param {{trusted?: boolean}} [options] - trusted:true（A-21）表示 chainStart 来自
     *   **确定性事实**（用户确认纪元），不参与 M8 单调钳制：既不读也不写持久值。
     *   理由：钳制的语义是「修正 timing 猜测」，纪元不是猜测；让持久值压过纪元
     *   起点会让「确认清空旧轮」的语义失效。
     * @returns {number} 最终轮起点下标（>= chainStart）
     */
    function clampRoundStartIndexOf(entries, chainStart, scope, now, options) {
      // A-21：纪元路径（trusted）直接返回 —— 不读不写持久轮边界。
      // NEW-7：chainStart === entries.length 是合法值（切点在末尾 → 展示为空，
      // 由调用方补最后批成员）；旧实现把它归 0 会把整断旧轮又拉回来。
      if (options !== null && typeof options === 'object' && options.trusted === true) {
        return Number.isInteger(chainStart) && chainStart >= 0 ? Math.min(chainStart, entries.length) : 0
      }
      let start = Number.isInteger(chainStart) && chainStart >= 0 && chainStart < entries.length
        ? chainStart
        : 0
      if (typeof scope === 'string' && scope !== '') {
        const persisted = readRoundBoundary(scope, now)
        if (persisted !== null) {
          const startIdx = indexOfEntryId(entries, persisted.roundStartId)
          const lastIdx = persisted.lastCatalogId === ''
            ? -2
            : indexOfEntryId(entries, persisted.lastCatalogId)
          const catalogContinuous = lastIdx !== -1
          if (startIdx >= 0 && catalogContinuous && startIdx > start) start = startIdx
        }
        // 持久化：非降级路径 + 链条重建成功（本函数只在此调用）才写。
        writeRoundBoundary(scope, entries, start, now)
      }
      return start
    }

    /**
     * 展示批次（轮次累积：轮起点到末尾的全部 agent）→ 面板展示用子代理：排除 external。
     *
     * external 模式没有本地子会话（点开也跳不过去），不算本地派遣批次；
     * 若轮次里全是 external（或整体读不到 timing 的降级路径里全是 external），
     * 展示层会回退到旧交集判据（见 ProgressPanel）。
     *
     * @param {Array<{id: string, name: string, mode: string}>} batch
     * @returns {Array<{id: string, name: string, mode: string}>}
     */
    function batchAgentsOf(batch) {
      if (!Array.isArray(batch)) return []
      const agents = []
      for (const agent of batch) {
        if (agent === null || typeof agent !== 'object' || Array.isArray(agent)) continue
        if (agent.mode === 'external') continue
        if (typeof agent.id !== 'string' || agent.id === '') continue
        agents.push({
          id: agent.id,
          name: typeof agent.name === 'string' ? agent.name : agent.id,
          label: typeof agent.label === 'string' ? agent.label : undefined,
          mode: typeof agent.mode === 'string' ? agent.mode : 'unknown',
        })
      }
      return agents
    }

    /** 取 task id 末尾数字：'task-hist-12' → 12；没有数字 → null（排序用）。 */
    function trailingNumber(id) {
      const match = /(\d+)(?!.*\d)/.exec(typeof id === 'string' ? id : '')
      return match === null ? null : Number(match[1])
    }

    /** task id 排序：数字升序优先；无数字的排后面，再按字符串比较。 */
    function compareTaskId(a, b) {
      const left = trailingNumber(a)
      const right = trailingNumber(b)
      if (left !== null && right !== null && left !== right) return left - right
      if (left !== null && right === null) return -1
      if (left === null && right !== null) return 1
      return typeof a < typeof b ? -1 : (a === b ? 0 : 1)
    }

    /**
     * 当前轮（展示批次）的共享任务：agentTeam.tasks 里 ownerId 属于这批 agents、
     * status !== 'deleted' 的任务，按 task id 数字升序。
     *
     * 注意：**不要求 agent 领任务**（那是 agent 展示的判据），任务只是这一批
     * 的附加信息；这批没有任务时展示层回退到当前 in_progress 任务。
     * ownerName 缺失时用任务自己的，再缺则用 agent 名，最后才显示「(未指派)」。
     *
     * @param {unknown} team - 官方 agentTeam 投影
     * @param {Array<{id: string, name: string}>} agents - batchAgentsOf 的结果
     * @returns {Array<{id: string, subject: string, status: string, ownerId: string, ownerName: string}>}
     */
    function tasksOfBatch(team, agents) {
      if (team === null || typeof team !== 'object' || Array.isArray(team)) return []
      const agentById = new Map()
      for (const agent of Array.isArray(agents) ? agents : []) {
        if (agent !== null && typeof agent === 'object'
          && typeof agent.id === 'string' && agent.id !== '') {
          agentById.set(agent.id, agent)
        }
      }
      if (agentById.size === 0) return []
      const tasks = Array.isArray(team.tasks) ? team.tasks : []
      const out = []
      for (const task of tasks) {
        if (task === null || typeof task !== 'object' || Array.isArray(task)) continue
        if (task.status === 'deleted') continue
        const id = typeof task.id === 'string' && task.id.trim() !== '' ? task.id.trim() : ''
        if (id === '') continue
        const ownerId = typeof task.ownerId === 'string' ? task.ownerId.trim() : ''
        const agent = agentById.get(ownerId)
        if (agent === undefined) continue
        const ownerName = typeof task.ownerName === 'string' && task.ownerName.trim() !== ''
          ? task.ownerName.trim()
          : agent.name
        out.push({
          id,
          subject: typeof task.subject === 'string' ? task.subject.trim() : '',
          status: typeof task.status === 'string' ? task.status : 'pending',
          ownerId,
          ownerName,
        })
      }
      out.sort((a, b) => compareTaskId(a.id, b.id))
      return out
    }

    // ── 「上一轮」记忆（纯客户端，按 session 隔离；现在只作补充）────────
    //
    // 用户反馈（2026-11-23）：「为什么你不记录当次运行的子agent呢？你结束任务
    // 直接关闭了，导致进度任务已经找不到当轮执行的agent了。还有共享任务也是。
    // 我的想法直到新开并发才清除上一轮调用的子agent和共享任务列表。」
    //
    // 官方 agentTeam 是持久投影：任务完成后仍在表里，只是状态变成 completed；
    // subagentCatalog 更是只增不减（本会话已累计 87 条）。面板若只显示
    // status === 'in_progress' 的任务，轮次一结束就清空 —— 用户看不到刚才
    // 跑过哪些 agent、派过哪些共享任务。
    //
    // 解法：模块级记忆最后一轮的「任务 + 子代理」快照，按 session 隔离。
    //   - 当前有 in_progress 任务 → 以当前为准，并写入/更新记忆
    //   - 当前没有 in_progress 任务 → 不动记忆，展示上一轮
    //   - roundKey（任务 id 排序 join）变了 → 新一批开始，整批替换（旧的全丢）
    // 这只存在于客户端内存，不新增任何 Host 投影，也不做跨轮累计统计。
    //
    // 2026-11-23 / W5：主判据已换成「派遣批次」（batchesOf 聚类；X15 起展示
    // 范围为轮次累积）—— 刷新后天然有内容。本记忆退居**补充**：只在
    // catalog / team 暂时读不到时兜底显示刚才那批，不再是「当前/上一轮」的唯一来源。
    const MAX_ROUND_SCOPES = 8
    let lastRoundByScope = new Map()

    /** 轮次指纹：当前任务 id 排序后 join（与任务状态无关）。 */
    function roundKeyOf(tasks) {
      if (!Array.isArray(tasks)) return ''
      return tasks
        .map((task) => (task !== null && typeof task === 'object' && typeof task.id === 'string' ? task.id : ''))
        .filter((id) => id !== '')
        .sort()
        .join(',')
    }

    /** 复制一条任务快照（只留面板需要的字段）。 */
    function snapshotTask(task) {
      return {
        id: typeof task.id === 'string' ? task.id : '',
        subject: typeof task.subject === 'string' ? task.subject : '',
        status: typeof task.status === 'string' ? task.status : 'pending',
        ownerId: typeof task.ownerId === 'string' ? task.ownerId : '',
        ownerName: typeof task.ownerName === 'string' ? task.ownerName : '',
      }
    }

    /**
     * 记录/更新「上一轮」快照，返回该作用域当前应展示的上一轮（可能为 null）。
     *
     * 规则（用户指定）：
     *   - tasks 为空 → 不动记忆，原样返回上一次快照（上一轮继续可见）
     *   - roundKey 与上一次不同 → 新一批开始，用当前整批替换（旧的全丢）
     *   - roundKey 相同 → 同一批，更新快照（同一批任务的状态会变）
     *
     * @param {string} key - 作用域键（与 todos 粘性一致，优先 sessionId）
     * @param {Array} tasks - 当前轮可见任务（sharedTasksOf 的结果）
     * @param {Array} agents - 当前轮可见子代理（currentAgentsOf 的结果）
     * @returns {{tasks: Array, agents: Array, roundKey: string}|null}
     */
    function rememberRound(key, tasks, agents) {
      const list = Array.isArray(tasks)
        ? tasks.filter((task) => task !== null && typeof task === 'object' && !Array.isArray(task))
        : []
      if (list.length === 0) return lastRoundByScope.get(key) ?? null
      const roundKey = roundKeyOf(list)
      const previous = lastRoundByScope.get(key)
      if (previous !== undefined && previous !== null && previous.roundKey === roundKey) {
        // 同一批：原地更新快照（任务状态可能从 in_progress → completed）
        previous.tasks = list.map(snapshotTask)
        previous.agents = Array.isArray(agents)
          ? agents.filter((agent) => agent !== null && typeof agent === 'object').map((agent) => ({ ...agent }))
          : []
        return previous
      }
      const snapshot = {
        tasks: list.map(snapshotTask),
        agents: Array.isArray(agents)
          ? agents.filter((agent) => agent !== null && typeof agent === 'object').map((agent) => ({ ...agent }))
          : [],
        roundKey,
      }
      lastRoundByScope.set(key, snapshot)
      // 上限：FIFO 淘汰最旧作用域，防止多会话无限增长
      while (lastRoundByScope.size > MAX_ROUND_SCOPES) {
        const oldest = lastRoundByScope.keys().next()
        if (oldest.done === true) break
        lastRoundByScope.delete(oldest.value)
      }
      return snapshot
    }

    /** 读取某作用域的上一轮快照（不存在返回 null）。 */
    function lastRoundOf(key) {
      return lastRoundByScope.get(key) ?? null
    }

    /** 清空上一轮记忆（卸载插件时调用，避免跨会话串味 / 内存常驻）。 */
    function clearLastRoundMemory() {
      lastRoundByScope = new Map()
    }

    /** 当前记忆了多少个作用域（上限 MAX_ROUND_SCOPES）。 */
    function lastRoundScopeCount() {
      return lastRoundByScope.size
    }

    /**
     * 上一轮任务行的状态：以 agentTeam 里的**最新状态**为准。
     *
     * 轮次结束后任务通常已是 completed（✓）；若仍在表里且状态是 pending
     * 则显示 ○。查不到（投影缺失 / 任务被删）按已结束处理 → completed。
     * 纯函数，绝不抛错。
     *
     * @param {Array} remembered - lastRound.tasks 快照
     * @param {unknown} team - 官方 agentTeam 投影
     * @returns {Array<{id: string, subject: string, status: string, ownerId: string, ownerName: string}>}
     */
    function resolveLastRoundTasks(remembered, team) {
      const liveById = new Map()
      // P3-1（A 方案）：team 关闭时 sharedTasksOf 已返回空（走上一轮兜底），此处若仍读
      // team.tasks 就会把「用户已关 Team」的 live 状态当权威值 —— 判 enabled 后一律按
      // remembered 快照处理，避免关断路径读到 in_progress 又被误判。
      if (team !== null && typeof team === 'object' && !Array.isArray(team)
        && team.enabled === true && Array.isArray(team.tasks)) {
        for (const task of team.tasks) {
          if (task === null || typeof task !== 'object' || Array.isArray(task)) continue
          if (typeof task.id !== 'string' || task.id === '') continue
          if (liveById.has(task.id) === false) liveById.set(task.id, task)
        }
      }
      const out = []
      for (const rememberedTask of Array.isArray(remembered) ? remembered : []) {
        if (rememberedTask === null || typeof rememberedTask !== 'object' || Array.isArray(rememberedTask)) continue
        const live = liveById.get(rememberedTask.id)
        // P3-1（B 方案）：**只有 live 缺失**（读不到当前投影）时才按 remembered 快照折算；
        // live 仍读得到 in_progress 时保留 in_progress（渲染成第四态灰圈，绝不折算成已完成），
        // 守住 W9「绝不把未知/进行中当完成」。
        let status
        if (live !== undefined && typeof live.status === 'string') {
          status = live.status
          if (status !== 'completed' && status !== 'pending' && status !== 'in_progress') status = 'pending'
        } else {
          status = rememberedTask.status
          if (status !== 'completed' && status !== 'pending') status = 'completed'
        }
        const subject = live !== undefined && typeof live.subject === 'string' && live.subject.trim() !== ''
          ? live.subject.trim()
          : rememberedTask.subject
        const ownerName = live !== undefined && typeof live.ownerName === 'string'
          ? live.ownerName.trim()
          : rememberedTask.ownerName
        const ownerId = live !== undefined && typeof live.ownerId === 'string'
          ? live.ownerId.trim()
          : rememberedTask.ownerId
        out.push({
          id: rememberedTask.id,
          subject: typeof subject === 'string' ? subject : '',
          status,
          ownerId: typeof ownerId === 'string' ? ownerId : '',
          ownerName: typeof ownerName === 'string' ? ownerName : '',
        })
      }
      return out
    }

    /**
     * 子代理会话跳转通道（可选服务 uiWorkspace）。
     *
     * ⚠ 不能把 uiWorkspace 写进模块级 inject 数组：它是**可选服务**，旧宿主没有时
     * Cordis 会让整个插件停在 pending（面板根本不出现）。正确做法是
     * `ctx.inject(['uiWorkspace'], ...)` 可选注入：服务可用时回调，缺席时插件照常运行。
     *
     * 两条通道都兜住：
     *   1) 某些宿主把服务直接挂在 ctx 上（属性路径）→ apply 里先试；
     *   2) 标准 Cordis 宿主 → ctx.inject(['uiWorkspace'], ...) 晚到绑定。
     * 都没有时 openSessionImpl 保持 null，点击静默忽略（旧宿主降级）。
     */
    let openSessionImpl = null

    /** 用某个 workspace 服务绑定跳转通道；服务不合法时返回 false 且不改动现有绑定。 */
    function bindOpenSession(workspace) {
      if (workspace === null || workspace === undefined) return false
      if (typeof workspace.openSession !== 'function') return false
      openSessionImpl = (address) => {
        try { workspace.openSession(address) } catch { /* 宿主服务抛错：不崩 */ }
      }
      return true
    }

    /** 请求打开一个子代理会话；没有可用通道时静默忽略。 */
    function requestOpenSession(address) {
      if (typeof openSessionImpl !== 'function') return
      try { openSessionImpl(address) } catch { /* 旧宿主：不崩 */ }
    }

    /**
     * 可点击行的交互属性：原生 <button type="button">，可 Tab 聚焦。
     * Enter/Space 由 onKeyDown 处理并 preventDefault，避免与原生激活双触发。
     *
     * @param {{parentSessionId?: string, childSessionId: string, mode: string}} address
     * @param {string} label 展示名（用于 title / aria-label）
     */
    function interactiveRowProps(address, label) {
      return {
        type: 'button',
        tabIndex: 0,
        title: '打开会话：' + label,
        'aria-label': '打开会话：' + label,
        onClick: () => requestOpenSession(address),
        onKeyDown: (event) => {
          const key = event === null || event === undefined ? undefined : event.key
          if (key !== 'Enter' && key !== ' ' && key !== 'Spacebar') return
          try { event.preventDefault?.() } catch { /* 忽略 */ }
          requestOpenSession(address)
        },
      }
    }

    /** 空节占位行：与内容行同构（li.tp-row > span.tp-text），单行灰字；data-empty 供测试。 */
    function renderEmptyRow(text, key) {
      return h('li', {
        className: 'tp-row tp-empty',
        'data-empty': 'true',
        key: key ?? 'empty',
      }, h('span', { className: 'tp-text', key: 'text' }, text))
    }

    /**
     * 单个 agent 的任务状态：'in_progress' | 'completed' | 'none'。纯函数。
     *
     * W7：subagentCatalog 的 wire 视图只有 { id, createdAt, mode, label?, name? }，
     * **没有 activity**；运行状态只存在于宿主内部 API（sessions.get(id) === undefined），
     * 客户端读不到。因此行图标只能按该 agent 名下**任务的投影状态**推断：
     *   - 有 in_progress 任务 → 'in_progress'
     *   - 否则有 completed 任务 → 'completed'
     *   - 没有任何任务（或只有 pending/未知）→ 'none'（未知，绝不宣称完成）
     */
    function agentTaskStatusOf(tasks, agentId) {
      if (!Array.isArray(tasks) || typeof agentId !== 'string' || agentId === '') return 'none'
      let completed = false
      for (const task of tasks) {
        if (task === null || typeof task !== 'object' || Array.isArray(task)) continue
        if (task.ownerId !== agentId) continue
        if (task.status === 'in_progress') return 'in_progress'
        if (task.status === 'completed') completed = true
      }
      return completed ? 'completed' : 'none'
    }

    /** agent 行图标：按任务状态，只有 in_progress 才 ▸，只有 completed 才 ✓，其余 ○。 */
    function agentIconOf(taskStatus) {
      if (taskStatus === 'in_progress') return '▸'
      if (taskStatus === 'completed') return '✓'
      return '○'
    }

    /**
     * 这条 agent 的 timing 是否**可读**（不是"在不在跑"，而是"我们能不能知道"）。
     *
     * W9 的关键区分：`active` 缺失有两种完全不同的含义 ——
     *   ① 读到了 subagentTiming（对象），active 确实不存在 → **已结束**（能确定）；
     *   ② 读不到 subagentTiming（旧宿主没有 useSessions / 摘要里查不到 id /
     *      projectionValues 缺失 / subagentTiming 是 null 或字符串）→ **状态未知**。
     * 只有 ① 才允许说「已结束」；② 必须保持沉默（绝不把未知当完成）。
     *
     * 前置检查必须与 isRunning 完全一致，只是最后不判 active。
     *
     * @param {unknown} summaries - useSessions(state => state.byId) 的返回值（byId 表）
     * @param {unknown} agentId - 子会话 id
     * @returns {boolean}
     */
    function timingReadable(summaries, agentId) {
      if (summaries === null || summaries === undefined) return false
      if (typeof summaries !== 'object' || Array.isArray(summaries)) return false
      if (typeof agentId !== 'string' || agentId === '') return false
      const summary = summaries[agentId]
      if (summary === null || typeof summary !== 'object' || Array.isArray(summary)) return false
      const projectionValues = summary.projectionValues
      if (projectionValues === null || typeof projectionValues !== 'object'
        || Array.isArray(projectionValues)) return false
      const timing = projectionValues.subagentTiming
      if (timing === null || typeof timing !== 'object' || Array.isArray(timing)) return false
      return true
    }

    /**
     * 子代理是否**正在运行**（官方 subagentTiming 投影）。纯函数，绝不抛错。
     *
     * 数据来源：槽位 props 里的官方 `useSessions` 钩子
     *     const summaries = useSessions(state => state.byId)
     * 每个子会话的 SessionSummary.projectionValues.subagentTiming：
     *     { settledMs: number, active?: { since: number, through: number },
     *       lastTurnCompleted?: boolean }
     * `active` 存在 = 当前有一个打开的 turn = 正在运行；不存在 = 已不在 turn 中。
     * ⚠ 数据源说明：这是本插件的运行判据；官方 SubagentHeaderLineage 的**运行判定**
     * 用会话级 `statuses.running ?? summary.running`，`timing.active` 在官方只用于
     * activityDuration 的**时长计算**。二者语义相近但不同源，勿混为「同一判据」。
     *
     * 安全降级：旧宿主没有 useSessions → summaries 为 undefined；摘要里查不到 id /
     * projectionValues 缺失 / subagentTiming 是 null 或字符串 → 一律 false。
     * 绝不把「读不到」当成「在跑」，也绝不抛错。
     *
     * @param {unknown} summaries - useSessions(state => state.byId) 的返回值（byId 表）
     * @param {unknown} agentId - 子会话 id
     * @returns {boolean}
     */
    /**
     * 运行状态的**数据源**（NEW-9：供孤儿判定与调试）。纯函数，绝不抛错。
     *   · 'status'  —— SessionSummary.running 是 boolean（官方会话级权威判据：
     *                  dsh-api-session-controller/src/list.ts summaryFor: running = agents.get(id)?.status === 'running'）；
     *   · 'timing'  —— 没有 running 字段但 subagentTiming 可读（旧宿主 / 测试夹具，保持旧判据）；
     *   · 'unknown' —— 两者都读不到。
     *
     * @param {unknown} summaries - useSessions(state => state.byId) 的返回值
     * @param {unknown} agentId - 子会话 id
     * @returns {'status'|'timing'|'unknown'}
     */
    /**
     * NEW-11：从 useSessionStatus 的 Map（也容忍普通对象）取该会话的状态行。
     * 负值 / 缺失 → undefined。纯函数，绝不抛错。
     */
    function sessionStatusOf(statuses, agentId) {
      if (statuses === null || statuses === undefined) return undefined
      if (typeof agentId !== 'string' || agentId === '') return undefined
      try {
        if (typeof statuses.get === 'function') {
          const value = statuses.get(agentId)
          return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : undefined
        }
        if (typeof statuses === 'object' && !Array.isArray(statuses)) {
          const value = statuses[agentId]
          return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : undefined
        }
      } catch { return undefined }
      return undefined
    }

    /** 会话级状态的 running（仅 boolean 才认）；缺失/脏值 → undefined。 */
    function sessionStatusRunningOf(statuses, agentId) {
      const entry = sessionStatusOf(statuses, agentId)
      return entry !== undefined && typeof entry.running === 'boolean' ? entry.running : undefined
    }

    function runningSourceOf(summaries, agentId, statuses) {
      // NEW-11：最优先官方会话级事件源 useSessionStatus（api-session/status push）。
      if (sessionStatusRunningOf(statuses, agentId) !== undefined) return 'session'
      if (summaries === null || summaries === undefined) return 'unknown'
      if (typeof summaries !== 'object' || Array.isArray(summaries)) return 'unknown'
      if (typeof agentId !== 'string' || agentId === '') return 'unknown'
      const summary = summaries[agentId]
      if (summary !== null && summary !== undefined && typeof summary === 'object' && !Array.isArray(summary)
        && typeof summary.running === 'boolean') return 'status'
      if (timingReadable(summaries, agentId) === true) return 'timing'
      return 'unknown'
    }

    /**
     * NEW-9：会话级状态是否足够可读以判「已停止」（孤儿判定用）。
     * running 字段存在（boolean）即可信；否则退回 timing 可读性。
     */
    function statusReadableOf(summaries, agentId, statuses) {
      const source = runningSourceOf(summaries, agentId, statuses)
      if (source === 'session' || source === 'status') return true
      return timingReadable(summaries, agentId) === true
    }

    function isRunning(summaries, agentId, statuses) {
      // NEW-11：最优先官方会话级事件源 useSessionStatus 的 running（boolean）。
      const sessionRunning = sessionStatusRunningOf(statuses, agentId)
      if (sessionRunning !== undefined) return sessionRunning
      // NEW-9：次优先官方会话级 running（boolean）。
      // 根因：subagent/end 未落（崩溃/强杀/用户在子会话里停止）时
      // subagentTiming.active **永真**（官方 settled 只在优雅退出路径落盘）——
      // 旧判据因此长期误报「正在运行」（demo-run2 实测）。
      // running===false 直接算不在跑（即使 active 还在）；running===true 即使 active
      // 缺失也算在跑（以官方 status 为准）。
      const source = runningSourceOf(summaries, agentId, statuses)
      if (source === 'status') return summaries[agentId].running === true
      if (source === 'timing') return summaries[agentId].projectionValues.subagentTiming.active !== undefined
      return false
    }

    /**
     * 子代理是否「疑似中断」（stale running）—— 显示层判据，**绝不改 timing 真值**。
     * 纯函数，绝不抛错。
     *
     * 为什么需要：宿主被强杀时 subagent/end 没来得及发 → 官方 subagentTiming.active
     * 永真 → isRunning 恒 true → 面板一直「正在运行」，而子代理其实早已终止
     * （trunc-cure 实证）。官方 settled 只在优雅退出路径落盘，崩溃路径无 end。
     *
     * 判据（双条件，缺一不判）：
     *   1) isRunning 为真（active 仍存在 —— 判 stale 的前提，settled 后 active 消失，
     *      自然永不 stale）；
     *   2) active.since 与 subagentLastEvent **都** ≥ STALE_RUNNING_MS 前：
     *        · since   = 本轮 run 起点（久 ≠ 死：可能是 183 分钟的长 turn）
     *        · lastEvent = 该子会话最后一条事件时刻（fresh 即证明还在动）
     *      只有两张时间源**都**静默才判疑似中断；任一源新鲜即不判。
     *      若 lastEvent 读不到（旧宿主 / 投影未加载）→ 保守返回 false（继续显示正在运行）。
     *
     * 与 isRunning 的关系：stale 是 isRunning 的**加强限定**，只影响显示与进度归类，
     * 不影响 isRunning（真值）/ displayBatchesOf（仍在轮内展示）/ durationOf。
     *
     * @param {unknown} summaries - useSessions(state => state.byId) 的返回值
     * @param {unknown} agentId - 子会话 id
     * @param {unknown} now - 当前毫秒时间戳（缺省用 Date.now()）
     * @param {{allowSinceFallback?: boolean}} [opts] - W5-P2-03：lastEvent 读不到时是否
     *   用 active.since 单源判陈旧在跑（切轮侧 BIP-7 传 true；显示侧缺省 false）。
     * @returns {boolean}
     */
    function staleRunningOf(summaries, agentId, now, opts, statuses) {
      // 前提：仍在跑。settled / 读不到 → 永不 stale。
      if (isRunning(summaries, agentId, statuses) !== true) return false
      // NEW-9：isRunning 可能由会话级 running===true 直接为真，此时 subagentTiming
      // 可能缺失（新宿主只给 running）→ 安全取值，缺失则不判 stale。
      const timing = summaries !== null && summaries !== undefined && typeof summaries === 'object'
        && !Array.isArray(summaries) ? summaries[agentId]?.projectionValues?.subagentTiming : undefined
      const active = timing !== null && typeof timing === 'object' && !Array.isArray(timing) ? timing.active : undefined
      if (active === null || typeof active !== 'object' || Array.isArray(active)) return false
      const since = active.since
      if (typeof since !== 'number' || !Number.isFinite(since)) return false
      const lastEvent = lastEventOf(summaries, agentId)
      const nowNum = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
      const sinceSilent = nowNum - since >= STALE_RUNNING_MS
      // W5-P2-03：判据只写一份（阈值 + since/event 两个时间源），
      // lastEvent 读不到时的行为由显式上下文开关决定：
      //   · allowSinceFallback!==true（显示侧 / W8 契约）→ 保守不判：长 turn（183
      //     分钟）在投影未加载时不能被误标「疑似中断」（W8 断言 13/14/16/17 钉此行为）；
      //   · allowSinceFallback===true（切轮 / 分段侧，settleFactOf 传入）→ 用 since
      //     单源判「陈旧在跑」（BIP-7：台账覆盖外的远古 agent 不能永远阻断切点）。
      //   lastEvent 可读时两种上下文都是双条件（单源新鲜不判）。
      // 这是“一份判据 + 显式上下文”，不是两套实现；完全同口径会让
      // 旧宿主 / 重启首帧的长 turn 全部假报中断（需产品裁定）。
      const allowSinceFallback = opts !== null && typeof opts === 'object'
        && opts.allowSinceFallback === true
      if (typeof lastEvent !== 'number' || !Number.isFinite(lastEvent) || lastEvent <= 0) {
        return allowSinceFallback === true ? sinceSilent : false
      }
      const eventSilent = nowNum - lastEvent >= STALE_RUNNING_MS
      return sinceSilent && eventSilent
    }

    // ── 批空闲切轮（用户规则 ②：批全完成 → 收口；③：在跑不切）──────────
    //
    // 三层切轮判据（优先级从高到低，见 45-批空闲切轮设计/00-设计稿.md）：
    //   ① 卡片纪元（resolveConfirmEpoch → options.epoch）：用户点卡 = 显式意志，最高；
    //   ② 批空闲切轮（本节 batchIdleStartIndexOf）：本轮全收工 + 距最后收工 ≥
    //      BATCH_IDLE_GAP_MS → 此后的首个新 agent 起开新轮（旧轮清空）；
    //   ③ 在跑保护（含在 ② 的判据里）：被收口的那批只要还有真在跑者（非 stale）
    //      → 不切，新 agent 并入当前轮（用户规则 ①）。
    // ② 与 ① 的优先级：**取更晚时刻**（谁后谁有效）——用户先点卡、又隔很久才派发，
    // 则批空闲切点更晚、由它定轮起点；用户刚派发完再点卡，则卡片纪元更晚、由它清空。
    //
    // 与兜底链的关系（displayBatchesOf 注释里有层次图）：
    //   纪元 > 批空闲 > lastEvent 时间链 > settledMs + M10 重置签名 > M8 单调钳制
    // 批空闲只**前移**轮起点（越界即停），落在兜底链之前；兜底链（含 M10 重置签名
    // 降级）的判据一字未改，只是不再被「批空闲已能确定」的场景征用。

    /**
     * 单个 agent 的「收工事实」——批空闲判据的**唯一**时间源。纯函数，绝不抛错。
     *
     * 四种 kind：
     *   · 'running' —— 真在跑（active 且非 stale）：没有收工时刻，**阻断**切轮（规则 ③）。
     *   · 'stale'   —— 疑似中断（SR 判据命中）：按用户规则「stale 视作收工」——
     *                  收工时刻取 subagentLastEvent（跨重启不变的历史事实；SR 判据
     *                  要求它存在，故必有）。**不阻断**切轮（agentProgressOf 已把
     *                  stale 排除出 runningIds，口径一致）。
     *   · 'settled' —— 已结束：收工时刻 = lastEvent（优先，跨重启事实）→ now - settledMs
     *                  → 都读不到则 null（收工时刻未知）。
     *   · 'unknown' —— timing 整体读不到（旧宿主 / 摘要缺失）：无法判断它是否在跑
     *                  → **阻断**切轮（保守：宁可不切，也不清掉可能还在跑的那批记录）。
     *
     * @param {unknown} summaries - useSessions(state => state.byId) 的返回值
     * @param {unknown} agentId - 子会话 id
     * @param {unknown} now - 当前毫秒时间戳（缺省 Date.now()）
     * @returns {{kind: 'running'|'stale'|'settled'|'unknown', settledAt: number|null}}
     */
    function settleFactOf(summaries, agentId, now, ledgerFacts, statuses) {
      const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
      const ledgerFact = ledgerFactOf(ledgerFacts, agentId)
      // ── BIP-6：台账在有该 agent 的事实 → **以台账为准**（不再让浏览器摘要抢先）────
      // 为什么必须如此（2026-11-26 第 7 次实测）：GUI 壳级重启后，渲染端
      // `useSessions.byId` 里**旧子会话的 subagentTiming 是缓存快照**，可能仍带
      // `active`（重启前的在跑态）→ settleFactOf 在「摘要优先」下会把早已收工的旧 agent
      // 判成 running → 前缀一上来就 blocked → batchIdleCutOf 返回 null → 面板卡在旧轮
      // （实测面包屑：rev=bip5 / factsN=34 / cutIdx=null）。
      // 台账（ledger.jsonl 的 start/end）是**跨重启的磁盘事实**，已被 hydrate 到宿主快照，
      // 有该 agent 的事实就以它为准；台账**没有**该 agent 时才退回摘要（新派发尚未落账等）。
      // 这同时保证「工作台在跑保护」不失效：在跑的 agent 在台账里就是无 end 的最新 run。
      if (ledgerFact !== null) {
        const ledgerState = settleFactFromLedger(ledgerFact, at)
        // NEW-13：台账 open 无 end（孤儿）+ 会话级 statuses.running===false →
        // 立即按已收工处理（settledAt = lastEndAt ?? startedAt），不再等 45min stale。
        // 与 segmentsOf 同源：否则分段已切新批，展示层的 extras 又把死孤儿
        // 当「真在跑」拉回最新视图（NEW-13 用户实测的 8 条里就有它）。
        if (ledgerState.kind === 'running' && sessionStatusRunningOf(statuses, agentId) === false) {
          const startedAt = typeof ledgerFact.startedAt === 'number' && Number.isFinite(ledgerFact.startedAt) ? ledgerFact.startedAt : null
          const lastEndAt = typeof ledgerFact.lastEndAt === 'number' && Number.isFinite(ledgerFact.lastEndAt) ? ledgerFact.lastEndAt : null
          return { kind: 'settled', settledAt: lastEndAt !== null ? lastEndAt : (startedAt !== null ? startedAt : at) }
        }
        return ledgerState
      }
      // timing 读不到 → 无从判断（旧宿主 / 摘要未加载 / 脏值）→ unknown（阻断切轮）。
      if (timingReadable(summaries, agentId) !== true) return { kind: 'unknown', settledAt: null }
      if (isRunning(summaries, agentId, statuses) === true) {
        // SR 口径直接复用（不另造一套 stale 判定）：stale 算收工，真在跑阻断。
        // W5-P2-03：BIP-7 的「lastEvent 缺失时用 active.since 兜底」已并入
        // staleRunningOf（同一判据只写一份），此处不再重复实现 ——
        // 两层各写一套就是 W5-P2-03 的口径分裂。
        if (staleRunningOf(summaries, agentId, at, { allowSinceFallback: true }, statuses) === true) {
          const lastEvent = lastEventOf(summaries, agentId)
          const active = summaries[agentId]?.projectionValues?.subagentTiming?.active
          const since = active !== null && typeof active === 'object' && typeof active.since === 'number'
            && Number.isFinite(active.since) ? active.since : null
          const validLast = typeof lastEvent === 'number' && Number.isFinite(lastEvent) && lastEvent > 0
          return { kind: 'stale', settledAt: validLast ? lastEvent : (since !== null ? since : at) }
        }
        return { kind: 'running', settledAt: null }
      }
      // 已结束：先取 lastEvent（跨重启不变），再退回 now - settledMs（官方 timing 口径）。
      const lastEvent = lastEventOf(summaries, agentId)
      if (lastEvent !== undefined) return { kind: 'settled', settledAt: lastEvent }
      const timing = summaries[agentId].projectionValues.subagentTiming
      const settled = timing.settledMs
      if (typeof settled === 'number' && Number.isFinite(settled)) {
        return { kind: 'settled', settledAt: at - settled }
      }
      // 已结束但两条时间源都读不到 → unknown（保守）。
      // W5-P3-04：走到这里 ledgerFact 已在函数开头被排除为 null，
      // settleFactFromLedger(null) 恒返回 unknown —— 冗余调用直接写死。
      return { kind: 'unknown', settledAt: null }
    }

    /**
     * 台账收工事实 → settleFact 形状（BIP-2）。纯函数，绝不抛错。
     *
     * @param {{open: boolean, endedAt: number|null}|null} fact - ledgerSettleFactsOf 的一条
     * @returns {{kind: 'running'|'settled'|'unknown', settledAt: number|null}}
     */
    function settleFactFromLedger(fact, now) {
      if (fact === null || fact === undefined) return { kind: 'unknown', settledAt: null }
      // 【变更 2026-11-28 errorAt 贯通】首判报错事实：errorAt 有限 → 报错即已收场
      //（agent/error 是确切事实，与 v13 面板「报错」语义同源），settledAt = errorAt，
      // 不再走 open/stale 判定 → 不阻断上一批的完成/超时判定。无 errorAt 时照旧。
      if (typeof fact.errorAt === 'number' && Number.isFinite(fact.errorAt) && fact.errorAt > 0) {
        return { kind: 'settled', settledAt: fact.errorAt }
      }
      if (fact.open === true) {
        // BIP-6：台账里「最新 run 未收工」但**已静默超过 STALE_RUNNING_MS** → 按陈旧
        // 在跑处理（与 SR「疑似中断」同一口径：收工时刻取该 agent 历史最晚 end，
        // 没有则取该 run 起点）。为什么需要：宿主重启丢了某次 run 的 end 时，台账里
        // 会留下一条**很老的 open run**；若一直当「在跑」就会永久阻断前缀、切点卡死
        // （第 7 次实测的另一半原因）。真正在跑的最新 run 其起点是新的，不会命中此分支。
        const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
        const startedAt = typeof fact.startedAt === 'number' && Number.isFinite(fact.startedAt)
          ? fact.startedAt
          : null
        if (startedAt !== null && at - startedAt > STALE_RUNNING_MS) {
          const settled = typeof fact.lastEndAt === 'number' && Number.isFinite(fact.lastEndAt)
            ? fact.lastEndAt
            : startedAt
          return { kind: 'stale', settledAt: settled }
        }
        return { kind: 'running', settledAt: null }
      }
      if (typeof fact.endedAt === 'number' && Number.isFinite(fact.endedAt)) {
        return { kind: 'settled', settledAt: fact.endedAt }
      }
      return { kind: 'unknown', settledAt: null }
    }

    /**
     * **批空闲判据**（纯函数，绝不抛错）：给定「本轮（当前显示集）」的 agents，
     * 判断这批是否已经整体收工、且距最后一个收工时刻已满 BATCH_IDLE_GAP_MS。
     *
     * 判据（用户规则 ②+③）：
     *   1) 全员 settled 或 stale（stale 视作收工——它没在跑，只是没 settled）；
     *   2) 没有任何真在跑者（running）→ 有则 not idle（在跑保护）；
     *   3) 收工时刻未知者（unknown）→ 同样 not idle（保守，见 settleFactOf）；
     *   4) now - lastSettleAt >= gapMs（默认 BATCH_IDLE_GAP_MS = 120s）。
     * 返回 idleAt = lastSettleAt + gapMs：**下一次派发**（新 agent 的 createdAt）
     * 落在它之后 → 该 agent 起开新轮。注意切轮判的是「新 agent 创建时刻 vs 收口
     * 时刻」，不是「渲染时刻 vs 收口时刻」——否则一直开着的面板会在零点几秒里
     * 把「同批补派」误切成新轮。
     *
     * @param {unknown} agents - 本轮 agents（displayAgents / entries）
     * @param {unknown} summaries - useSessions(state => state.byId) 的返回值
     * @param {unknown} [now] - 当前毫秒时间戳（缺省 Date.now()）
     * @param {{gapMs?: number}} [opts] - gapMs 覆盖（测试用；缺省 BATCH_IDLE_GAP_MS）
     * @returns {{idle: boolean, idleAt: number|null, lastSettleAt: number|null,
     *   total: number, settled: number, running: number, stale: number,
     *   unknown: number, blocked: boolean, gapMs: number}}
     */
    function batchIdleOf(agents, summaries, now, opts) {
      const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
      const gapMs = opts !== null && typeof opts === 'object'
        && typeof opts.gapMs === 'number' && Number.isFinite(opts.gapMs) && opts.gapMs >= 0
        ? opts.gapMs
        : BATCH_IDLE_GAP_MS
      const ledgerFacts = opts !== null && typeof opts === 'object' ? opts.ledgerFacts : undefined
      const list = Array.isArray(agents) ? agents : []
      let total = 0
      let settled = 0
      let running = 0
      let stale = 0
      let unknown = 0
      let lastSettleAt = null
      const noteSettle = (value) => {
        if (typeof value !== 'number' || !Number.isFinite(value)) return
        if (lastSettleAt === null || value > lastSettleAt) lastSettleAt = value
      }
      for (const agent of list) {
        total += 1
        if (agent === null || typeof agent !== 'object' || Array.isArray(agent)
          || typeof agent.id !== 'string' || agent.id === '') {
          unknown += 1
          continue
        }
        const fact = settleFactOf(summaries, agent.id, at, ledgerFacts)
        if (fact.kind === 'running') { running += 1; continue }
        if (fact.kind === 'unknown') { unknown += 1; continue }
        if (fact.kind === 'stale') { stale += 1; noteSettle(fact.settledAt); continue }
        // kind === 'settled'：settleFactOf 保证「settled」必有收工时刻（否则返回 unknown）。
        settled += 1
        noteSettle(fact.settledAt)
      }
      // 在跑保护（规则③）+ 不可判保护：任一存在 → 不 idle（不切轮）。
      const blocked = running > 0 || unknown > 0
      const idleAt = lastSettleAt === null ? null : lastSettleAt + gapMs
      const idle = blocked !== true && total > 0 && idleAt !== null && at >= idleAt
      return { idle, idleAt, lastSettleAt, total, settled, running, stale, unknown, blocked, gapMs }
    }

    /**
     * **批空闲切轮点**（纯函数，绝不抛错）：在 createdAt 升序的 entries 里找
     * 「批空闲之后的首个新 agent」下标 —— 它就是本轮轮起点；没有 → null（走兜底链）。
     *
     * 算法（一遍扫描，O(n)）：
     *   从左往右维护**前缀**（已被判定要收口的那批）的「最晚收工时刻 lastSettleAt」，
     *   以及 prefixBlocked（前缀里出现过真在跑 / 不可判者）。对每个 i：
     *     · 若 i > 0 且 !prefixBlocked 且 lastSettleAt 存在且
     *       entries[i].createdAt - lastSettleAt >= gapMs → 候选切点 = i；
     *     · 再把 entries[i] 并进前缀（更新 lastSettleAt / prefixBlocked）。
     *   取**最后**一个候选（= 最近一次「批收口后又派发」）。
     *
     * 为什么是「前缀」而不是「全表有无在跑」：被收口的是**旧批**，新派发的 agent
     * 当然可能正在跑——那正是「新轮」的标志。所以「在跑保护」只对前缀生效：
     * 旧批没跑完（或跑着什么没 settled）就绝不切，新 agent 并入当前轮（规则①）。
     * 一旦前缀里出现真在跑者，它自己及之后都不可能再成为更晚的切点（prefixBlocked）。
     *
     * @param {Array<{id: string, createdAt: number}>} entries - createdAt 升序、已去重
     * @param {unknown} summaries - useSessions(state => state.byId) 的返回值
     * @param {unknown} now - 当前毫秒时间戳
     * @param {{gapMs?: number}} [opts] - gapMs 覆盖（测试用）
     * @returns {number|null} 轮起点下标；null = 无批空闲切点（交给兜底链）
     */
    function batchIdleStartIndexOf(entries, summaries, now, opts) {
      const cut = batchIdleCutOf(entries, summaries, now, opts)
      return cut === null ? null : cut.index
    }

    /**
     * **批空闲切点**（纯函数，绝不抛错）：与 batchIdleStartIndexOf 同一遍扫描，
     * 额外返回该候选的 `idleAt` = lastSettleAt + gapMs —— 即「该切点在时间轴上的
     * 位置」。持久化（BIP）与「取更晚者」都靠这个时刻，而不是下标。
     *
     * 为什么必须带 idleAt：下标只在当前 catalog 内有意义；宿主重启 / catalog 新增
     * 条目后同一段历史的下标会漂移。idleAt 是**时间事实**，跨重启、跨 catalog
     * 变化都稳定 —— 这正是用户实测 bug（重启后切点丢失）的修法基础。
     *
     * @param {Array<{id: string, createdAt: number}>} entries - createdAt 升序、已去重
     * @param {unknown} summaries - useSessions(state => state.byId) 的返回值
     * @param {unknown} now - 当前毫秒时间戳
     * @param {{gapMs?: number}} [opts] - gapMs 覆盖（测试用）
     * @returns {{index: number, idleAt: number}|null} 切点下标 + 切点时刻；null = 无切点
     */
    function batchIdleCutOf(entries, summaries, now, opts) {
      const n = Array.isArray(entries) ? entries.length : 0
      if (n < 2) return null
      const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
      const gapMs = opts !== null && typeof opts === 'object'
        && typeof opts.gapMs === 'number' && Number.isFinite(opts.gapMs) && opts.gapMs >= 0
        ? opts.gapMs
        : BATCH_IDLE_GAP_MS
      const ledgerFacts = opts !== null && typeof opts === 'object' ? opts.ledgerFacts : undefined
      let lastSettleAt = null
      let prefixBlocked = false
      let start = null
      let startIdleAt = null
      for (let index = 0; index < n; index += 1) {
        const entry = entries[index]
        const createdAt = entry !== null && typeof entry === 'object'
          && typeof entry.createdAt === 'number' && Number.isFinite(entry.createdAt)
          ? entry.createdAt
          : null
        // 判定当前 entry 是否是「批空闲之后的新派发」（前缀已全部收工）。
        if (index > 0 && prefixBlocked !== true && lastSettleAt !== null
          && createdAt !== null && createdAt - lastSettleAt >= gapMs) {
          start = index
          startIdleAt = lastSettleAt + gapMs
        }
        // 把当前 entry 并入前缀。
        if (entry === null || typeof entry !== 'object' || Array.isArray(entry)
          || typeof entry.id !== 'string' || entry.id === '') {
          prefixBlocked = true
          continue
        }
        const fact = settleFactOf(summaries, entry.id, at, ledgerFacts)
        // W5-P3-04：settleFactOf 契约保证 settled 必有数字 settledAt
        //（现实现与 settleFactFromLedger 均如此）→ 旧 settledAt===null 分支不可达，已删。
        if (fact.kind === 'running' || fact.kind === 'unknown') {
          prefixBlocked = true
          continue
        }
        if (fact.settledAt !== null && (lastSettleAt === null || fact.settledAt > lastSettleAt)) {
          lastSettleAt = fact.settledAt
        }
      }
      if (start === null || startIdleAt === null) return null
      return { index: start, idleAt: startIdleAt }
    }

    /**
     * **批空闲判据诊断**（纯函数，绝不抛错；只服务面包屑）：复刻 batchIdleCutOf 的扫描，
     * 额外给出「第一个阻断前缀的下标与原因」——这样真实面板一渲染就能看出 cutIdx=null
     * 到底卡在谁身上（BIP-6 第 7 次实测定位用）。
     *
     * @returns {{candidateIdx: number|null, blockedIdx: number, blockedWhy: string|null}}
     */
    function batchIdleDebugOf(entries, summaries, now, ledgerFacts, opts) {
      const n = Array.isArray(entries) ? entries.length : 0
      const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
      // W5-P3-10：与 batchIdleCutOf 同款 gapMs 覆盖（旧实现固定
      // BATCH_IDLE_GAP_MS，自定义 gap 时诊断 cutIdx 与真实 cut 不一致）。
      const gapMs = opts !== null && typeof opts === 'object'
        && typeof opts.gapMs === 'number' && Number.isFinite(opts.gapMs) && opts.gapMs >= 0
        ? opts.gapMs
        : BATCH_IDLE_GAP_MS
      let lastSettleAt = null
      let candidateIdx = null
      let blockedIdx = -1
      let blockedWhy = null
      for (let index = 0; index < n; index += 1) {
        const entry = entries[index]
        if (blockedWhy === null) {
          const created = entry !== null && typeof entry === 'object' ? entry.createdAt : null
          if (index > 0 && lastSettleAt !== null && typeof created === 'number'
            && created - lastSettleAt >= gapMs) candidateIdx = index
        }
        if (entry === null || typeof entry !== 'object' || Array.isArray(entry)
          || typeof entry.id !== 'string' || entry.id === '') {
          if (blockedWhy === null) { blockedIdx = index; blockedWhy = 'bad-entry' }
          continue
        }
        const fact = settleFactOf(summaries, entry.id, at, ledgerFacts)
        if (fact.kind === 'running') { if (blockedWhy === null) { blockedIdx = index; blockedWhy = 'running' } continue }
        if (fact.kind === 'unknown') { if (blockedWhy === null) { blockedIdx = index; blockedWhy = 'unknown' } continue }
        if (fact.settledAt !== null && (lastSettleAt === null || fact.settledAt > lastSettleAt)) lastSettleAt = fact.settledAt
      }
      return { candidateIdx, blockedIdx, blockedWhy }
    }

    // ══════════════════════════════════════════════════════════════════════
    // 台账时间段分段架构（用户方案：**批 = 数据结构**）
    //
    // 八轮「显示判据链」debug 收敛失败（BIP1-7）后的架构替换：不再让显示层在多层
    // 环境（摘要/缓存/投影时机）上*推导*当前轮，而是**单遍扫描磁盘台账**（ledger.jsonl
    // 的 start/end run 时间对，append-only、跨重启恒定）把每个 agent 的 run 按时间轴
    // 排开，相邻 run 的「起点 - 前批最晚收工」>= BATCH_IDLE_GAP_MS 即批边界。分段结果
    // 可持久化、可复算、可审计 —— 显示层只消费分段，旧判据链仅作「台账完全读不到」兜底。
    // ══════════════════════════════════════════════════════════════════════

    /** 展平段数组 → 按 id 去重、按 createdAt 升序的 entries（displayBatchesOf / 分段共用）。纯函数。 */
    function entriesOfBatches(batches) {
      const list = []
      if (!Array.isArray(batches)) return list
      const seen = new Set()
      for (const batch of batches) {
        if (!Array.isArray(batch)) continue
        for (const entry of batch) {
          if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue
          if (typeof entry.id !== 'string' || entry.id === '') continue
          if (seen.has(entry.id)) continue
          seen.add(entry.id)
          list.push(entry)
        }
      }
      list.sort((a, b) => a.createdAt - b.createdAt)
      return list
    }

    /**
     * **台账时间段分段**（纯函数，绝不抛错）：批 = 数据结构。
     *
     * 数据源：磁盘台账的 run 时间轴。每个 agent 取「最新一次 run」的起止（孤儿 open run
     * 已被 settleFactsOf 的「最新 run 判态」折叠，不会把批无限延长——这是 BIP5/6 的教训）；
     * 按 catalog entry 的 createdAt 对齐排序（台账 start.createdAt 与 catalog childCreatedAt
     * 同源）；相邻 run 的「起点 - 前批最晚收工」>= gapMs → 新批。
     *
     * 与旧判据链的根本区别：**缺数据不 block，只降级归组** ——
     *   · 台账有事实 → 按 run 起止参与分段；
     *   · 台账无事实但有摘要 lastEvent（台账外远古 agent）→ 用 lastEvent 作收工时刻，
     *     分段后并入「最近批」（不新增批边界）；
     *   · 台账无事实且无 lastEvent（无时刻）→ 不阻塞分段：更早于台账起点的归「最早批」；
     *     不早于台账起点的按「待定新派发」参与分段（可开新批，但并批后阻断后续切点）。
     *
     * @param {unknown} ledgerFacts - settleFacts Map（也接受原始台账快照 / 数组 / 摘要紧凑值）
     * @param {unknown} entries - catalog 形状条目 [{id, createdAt}]（台账 start 对齐源）
     * @param {number} [gapMs] - 批间隔阈值（缺省 BATCH_IDLE_GAP_MS = 120s）
     * @param {{summaries?: unknown, now?: number}} [options] - summaries：台账外远古 agent 取 lastEvent 用；
     *   now：【变更 2026-11-28 orphan open run 分段修复】判 open run 是否陈旧的基准时刻
     *   （缺省 Date.now()，与 settleFactOf 同款纪律；渲染端传渲染时刻，测试可注入固定值）
     * @returns {Array<{batchNo: number, agentIds: string[], startAt: number|null, endAt: number|null}>}
     */
    function segmentsOf(ledgerFacts, entries, gapMs, options) {
      const gap = typeof gapMs === 'number' && Number.isFinite(gapMs) && gapMs >= 0 ? gapMs : BATCH_IDLE_GAP_MS
      let facts
      try { facts = ledgerFacts instanceof Map ? ledgerFacts : settleFactsOf(ledgerFacts) } catch { facts = new Map() }
      if (!(facts instanceof Map)) facts = new Map()
      const summaries = options !== null && typeof options === 'object' ? options.summaries : undefined
      // NEW-13：会话级事件状态（useSessionStatus）—— open 事实可用 running===false
      // 立即收工，不再等 STALE_RUNNING_MS（45min）。
      const statuses = options !== null && typeof options === 'object' ? options.statuses : undefined
      const at = options !== null && typeof options === 'object' && typeof options.now === 'number' && Number.isFinite(options.now)
        ? options.now
        : Date.now()
      // 【变更 2026-11-28 orphan open run 分段修复】：open 事实必须先过 settleFactFromLedger
      // 判态——最新 run 起点已静默超过 STALE_RUNNING_MS 的 open（宿主重启丢 end 的孤儿）按
      // stale 收工（settledAt = 历史最晚 end 或 run 起点），不再把 batch 永久 blocked；
      // 真在跑（起点新）仍是 running → 照旧 blocked（在跑保护不失效）。closed 事实原样透传。
      const factStateOf = (fact, agentId) => {
        const state = settleFactFromLedger(fact, at)
        if (fact !== null && fact !== undefined && typeof fact === 'object' && fact.open !== true) return { open: false, endedAt: fact.endedAt, startedAt: fact.startedAt, lastEndAt: fact.lastEndAt }
        // NEW-13：open 事实 + 会话级 statuses.running===false → 立即按已收工处理
        // （settledAt = lastEndAt ?? startedAt）。用户实测：demo-run2 14:50 崩死无 end，
        // 15:25 才 35min < 45min → 旧逻辑仍判 running → 分段永久 blocked →
        // deploy-4/5/6 全并进同一段（面板 8 条跨多轮）。
        // 只有 statuses 缺失 / true 才回落旧 settleFactFromLedger stale 判定（在跑保护不失效）。
        if (sessionStatusRunningOf(statuses, agentId) === false) {
          const startedAt = typeof fact.startedAt === 'number' && Number.isFinite(fact.startedAt) ? fact.startedAt : null
          const lastEndAt = typeof fact.lastEndAt === 'number' && Number.isFinite(fact.lastEndAt) ? fact.lastEndAt : null
          const settled = lastEndAt !== null ? lastEndAt : (startedAt !== null ? startedAt : at)
          return { open: false, endedAt: settled, startedAt: fact.startedAt, lastEndAt: fact.lastEndAt }
        }
        if (state.kind === 'running') return { open: true, endedAt: null, startedAt: fact.startedAt, lastEndAt: fact.lastEndAt }
        // stale / settled（errorAt 首判或 closed）→ 按收工处理：end 取 fact 自己的 endedAt
        //（真实收工），没有（errorAt 首判 / stale 判定）时用判定的 settledAt ——
        // 两条路都绝不把「已收场」的事实再放回 open（那是 22e-5 实证的分段阻断残留）。
        const end = typeof fact.endedAt === 'number' && Number.isFinite(fact.endedAt)
          ? fact.endedAt
          : state.settledAt
        return { open: false, endedAt: end, startedAt: fact.startedAt, lastEndAt: fact.lastEndAt }
      }
      // 规整 entries（id + createdAt 合法者；同 id 先出现者为准）。
      const entryById = new Map()
      if (Array.isArray(entries)) {
        for (const entry of entries) {
          if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue
          if (typeof entry.id !== 'string' || entry.id === '') continue
          if (typeof entry.createdAt !== 'number' || !Number.isFinite(entry.createdAt)) continue
          if (!entryById.has(entry.id)) entryById.set(entry.id, entry)
        }
      }
      const timeline = []          // 参与分段者：{ id, start, end, kind: 'ledger'|'pending' }
      const ancientSettled = []    // { id, lastEvent }：并入最近批
      const ancientUnknown = []    // id：归最早批
      let ledgerStart = null
      const noteStart = (t) => { if (ledgerStart === null || t < ledgerStart) ledgerStart = t }
      // ① entry 驱动（有事实 → ledger；无事实 → lastEvent 或 pending）
      for (const [id, entry] of entryById) {
        const fact = facts.get(id)
        if (fact !== null && fact !== undefined && typeof fact === 'object') {
          // NEW-7：起点取「本次（最新）run 的起点」与 catalog entry.createdAt 的**较晚者**。
          // 根因（真实台账复现）：同一 agent id 会被多轮复用（重派/续跑），catalog
          // createdAt 是**最早一次**；若仍用它作起点，最新 run 的长 end（如 13:37）
          // 会把 22:04→13:37 当成同一批的 maxEnd，把中间 11 小时的所有派发并进
          // 一个巨型批（5 批并成 1 批、轮起点卡在旧批 —— NEW-7 用户实测）。
          // fact.startedAt 是本次 run 的真实起点（settleFactsOf 已按最新 run 提取）；
          // 缺失（legacy 行）才退回 catalog 时刻。展示下标由 segmentCutIndexOf 按
          // 「第一个 createdAt >= 分段起点」定位（复用老 id 的 entry 不再拉回旧轮）。
          // 【变更 2026-11-28】open 先经 settleFactFromLedger 判态：老 open（孤儿）按 stale
          // 收工参与分段，不再把后续 agent 全并进同一段（blocked 失效是用户实测的显示缺陷）。
          const state = factStateOf(fact, id)
          const runStartedAt = typeof fact.startedAt === 'number' && Number.isFinite(fact.startedAt)
            ? fact.startedAt
            : null
          // NEW-7：只有「跨波复用」（最新 run 起点晚于 catalog 首次创建
          // 超过 RUN_REUSE_SPLIT_MS）才用最新 run 起点。同波内的重试/续跑
          // （如 trunc 孤儿 open 304 → 324 重试，相差 20min）仍用 catalog 锚点，
          // 保持 SEG-6 「trunc + w 同批」的既有分批语义；真实 15h 复用（l5）才切新波。
          const runEnd = typeof fact.endedAt === 'number' && Number.isFinite(fact.endedAt)
            ? fact.endedAt
            : null
          // 防脏值：开始还晚于结束的不一致 run 不参与分段锚点选择。
          const start = runStartedAt !== null && runStartedAt - entry.createdAt > RUN_REUSE_SPLIT_MS
            && (runEnd === null || runStartedAt <= runEnd)
            ? runStartedAt
            : entry.createdAt
          const end = state.open === true ? null
            : (typeof state.endedAt === 'number' && Number.isFinite(state.endedAt) ? state.endedAt : null)
          timeline.push({ id, start, end, kind: 'ledger' })
          noteStart(start)
          continue
        }
        const lastEvent = lastEventOf(summaries, id)
        if (typeof lastEvent === 'number' && Number.isFinite(lastEvent) && lastEvent > 0) {
          ancientSettled.push({ id, lastEvent })
        } else {
          timeline.push({ id, start: entry.createdAt, end: null, kind: 'pending' })
        }
      }
      // ② 事实驱动（台账有、catalog 无的 agent）：用事实起点参与分段
      for (const [id, fact] of facts) {
        if (entryById.has(id)) continue
        if (fact === null || fact === undefined || typeof fact !== 'object') continue
        const start = typeof fact.startedAt === 'number' && Number.isFinite(fact.startedAt) ? fact.startedAt : null
        if (start === null) continue
        // 【变更 2026-11-28】同①：open 过 settleFactFromLedger 判态，老 open 不再 blocked。
        const state = factStateOf(fact, id)
        const end = state.open === true ? null
          : (typeof state.endedAt === 'number' && Number.isFinite(state.endedAt) ? state.endedAt : null)
        timeline.push({ id, start, end, kind: 'ledger' })
        noteStart(start)
      }
      // 无任何台账型记录 → 返回 []（调用方【台账完全读不到】兜底到旧判据链）。
      const hasLedger = timeline.some((rec) => rec.kind === 'ledger')
      if (hasLedger !== true) return []
      // ③ 解算 pending：早于台账起点的归「最早批」（不阻塞）；否则保留为待定新派发
      const resolved = []
      for (const rec of timeline) {
        if (rec.kind === 'pending' && ledgerStart !== null && rec.start < ledgerStart) {
          ancientUnknown.push(rec.id)
          continue
        }
        resolved.push(rec)
      }
      resolved.sort((a, b) => (a.start - b.start) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      // ④ 单遍装批：maxEnd = 当前批最晚收工；blocked = 当前批出现真在跑 / 待定（阻断后续切点）
      const batches = []
      let cur = null
      const flush = () => { if (cur !== null) { batches.push(cur); cur = null } }
      for (const rec of resolved) {
        let startNew = false
        if (cur !== null && cur.blocked !== true && cur.maxEnd !== null && rec.start - cur.maxEnd >= gap) startNew = true
        if (startNew) flush()
        if (cur === null) cur = { agentIds: [], startAt: rec.start, endAt: null, maxEnd: null, blocked: false }
        cur.agentIds.push(rec.id)
        if (rec.start < cur.startAt) cur.startAt = rec.start
        if (rec.kind === 'ledger') {
          if (rec.end !== null) {
            cur.maxEnd = cur.maxEnd === null ? rec.end : Math.max(cur.maxEnd, rec.end)
            cur.endAt = cur.endAt === null ? rec.end : Math.max(cur.endAt, rec.end)
          } else {
            cur.blocked = true
          }
        } else if (rec.kind === 'pending') {
          cur.blocked = true
        }
      }
      flush()
      // ⑤ 台账外远古 agent 归组（不新增批、不阻塞）：有 lastEvent → 并入最近批；无时刻 → 最早批
      const attachOf = (lastEvent) => {
        if (batches.length === 0) return null
        let target = 0
        for (let i = 0; i < batches.length; i += 1) {
          const s = batches[i].startAt
          if (typeof s === 'number' && Number.isFinite(s) && s <= lastEvent) target = i
        }
        return target
      }
      for (const item of ancientSettled) {
        const idx = attachOf(item.lastEvent)
        if (idx === null) { batches.push({ agentIds: [item.id], startAt: item.lastEvent, endAt: item.lastEvent, maxEnd: item.lastEvent, blocked: false }); continue }
        batches[idx].agentIds.push(item.id)
      }
      if (ancientUnknown.length > 0) {
        if (batches.length === 0) batches.push({ agentIds: [], startAt: null, endAt: null, maxEnd: null, blocked: false })
        batches[0].agentIds = [...ancientUnknown, ...batches[0].agentIds]
      }
      return batches.map((b, i) => ({
        batchNo: i + 1,
        agentIds: b.agentIds,
        startAt: typeof b.startAt === 'number' && Number.isFinite(b.startAt) ? b.startAt : null,
        endAt: typeof b.endAt === 'number' && Number.isFinite(b.endAt) ? b.endAt : null,
      }))
    }

    /**
     * 分段 → 当前轮起点下标（displayBatchesOf 消费用）。纯函数，绝不抛错。
     *
     * 「当前批 = 分段最后一个批 + 在跑者」：取最后一批的 agentIds 与所有真在跑 agent 在
     * entries 里的**最小下标**（entries 按 createdAt 升序 = 展示序）。没有 → -1。
     * 取最小下标（而非仅最后批成员）是因为 catalog 只增不减：一个老 agent 可能「续跑」成
     * 最新 run（如 BIP5 的 bi 470 创建却在 637 重跑），它的 entry 下标可能早于后来者 ——
     * 只切到它即可让「它 + 其后派发者」都留在当前轮（X15 轮次累积语义）。
     */
    function segmentCutIndexOf(entries, segments, summaries, now, ledgerFacts) {
      const n = Array.isArray(entries) ? entries.length : 0
      if (n === 0) return -1
      const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
      const last = Array.isArray(segments) && segments.length > 0 ? segments[segments.length - 1] : null
      const lastStart = last !== null && typeof last.startAt === 'number' && Number.isFinite(last.startAt)
        ? last.startAt
        : null
      let min = -1
      const considerIndex = (index) => {
        if (typeof index === 'number' && index >= 0 && (min < 0 || index < min)) min = index
      }
      const idxById = new Map()
      for (let i = 0; i < n; i += 1) {
        const entry = entries[i]
        if (entry !== null && typeof entry === 'object' && typeof entry.id === 'string' && !idxById.has(entry.id)) idxById.set(entry.id, i)
      }
      const createdAtOf = (index) => {
        const entry = entries[index]
        return entry !== null && typeof entry === 'object'
          && typeof entry.createdAt === 'number' && Number.isFinite(entry.createdAt) ? entry.createdAt : null
      }
      // ① NEW-7：新批的「首个新派发」= 第一个 createdAt >= 最后分段起点的 entry。
      // 旧实现取「最后批成员 id 的最小下标」：复用老 id（如 l5 的 catalog
      // createdAt 22:04 却在 13:35 重新派发）会把切点拉回 22:04 —— 用户实测
      // 面板从 23:03 批一路累积 9 条的直接原因。
      let foundNew = false
      if (lastStart !== null) {
        for (let i = 0; i < n; i += 1) {
          const created = createdAtOf(i)
          if (created !== null && created >= lastStart) { considerIndex(i); foundNew = true; break }
        }
      }
      // ② 兜底：没有新 entry 时，最后批成员中**真在跑**者才用它们的旧下标。
      // （X15：在跑的续跑者要保留它 + 其后派发者，如 BIP5-3 的 bi；
      // 已收工的复用老 id 不得用旧下标拉回旧轮，NEW-7 实测）。
      if (foundNew !== true && last !== null && Array.isArray(last.agentIds)) {
        for (const id of last.agentIds) {
          if (settleFactOf(summaries, id, at, ledgerFacts).kind !== 'running') continue
          const idx = idxById.get(id)
          if (typeof idx === 'number') considerIndex(idx)
        }
      }
      // NEW-7：最后一批全是「复用老 id 在新时刻重新跑」（无新 entry、也无
      // 在跑成员）时，切点放在末尾 n，由 displayBatchesOf 的 extras 只把最后批成员加回来；
      // 不能回退到成员旧下标（那会把旧轮全部拉回，NEW-7 用户实测就是这个形态）。
      if (foundNew !== true && min < 0 && lastStart !== null
        && last !== null && Array.isArray(last.agentIds) && last.agentIds.length > 0) min = n
      // ③ 真在跑者：只有「新批起点之后」的在跑者参与下标考量
      // （旧批真在跑的 agent 由 displayBatchesOf 在最新批视图里**单独补回**，
      // 不用它的旧下标把中间旧轮行全拉回来）。
      for (let i = 0; i < n; i += 1) {
        const entry = entries[i]
        if (entry === null || typeof entry !== 'object' || typeof entry.id !== 'string') continue
        if (lastStart !== null) {
          const created = createdAtOf(i)
          if (created === null || created < lastStart) continue
        }
        if (settleFactOf(summaries, entry.id, at, ledgerFacts).kind === 'running') considerIndex(i)
      }
      return min
    }

    // ── 分段持久化（tp-segments:<scope>）─────────────────────────────────
    // 语义（务必写清）：「每次渲染都现算一遍 O(n) 分段」（廉价、可复算），持久化**不是**
    // 计算缓存，而是**重启后台账尚未加载时的兜底**——首帧 ledgerFacts 为空时，读回上次
    // 算好的分段，避免面板闪回旧轮。台账一加载即用现算分段覆盖（现算永远优先）。
    const SEGMENTS_STORAGE_PREFIX = 'tp-segments:'
    /** 分段持久有效期（7 天，与其它轮次键同值同理由）。 */
    const SEGMENTS_STORAGE_TTL_MS = 7 * 24 * 60 * 60 * 1000

    /** 分段存储键（退化作用域不持久化：跨会话共享键会串味）。 */
    function segmentsKeyOf(scope) {
      const id = typeof scope === 'string' && scope !== '' ? scope : GLOBAL_SCOPE_KEY
      return SEGMENTS_STORAGE_PREFIX + id
    }

    /** 规整一个持久分段对象（脏值 → null）。{ computedAt, batches }。绝不抛错。 */
    function normalizeSegments(value) {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
      if (!Array.isArray(value.batches)) return null
      const batches = []
      for (const b of value.batches) {
        if (b === null || typeof b !== 'object' || Array.isArray(b)) continue
        if (!Array.isArray(b.agentIds)) continue
        const agentIds = b.agentIds.filter((id) => typeof id === 'string' && id !== '')
        if (agentIds.length === 0) continue
        batches.push({
          batchNo: typeof b.batchNo === 'number' && Number.isFinite(b.batchNo) ? b.batchNo : batches.length + 1,
          agentIds,
          startAt: typeof b.startAt === 'number' && Number.isFinite(b.startAt) ? b.startAt : null,
          endAt: typeof b.endAt === 'number' && Number.isFinite(b.endAt) ? b.endAt : null,
        })
      }
      if (batches.length === 0) return null
      const computedAt = typeof value.computedAt === 'number' && Number.isFinite(value.computedAt) ? value.computedAt : 0
      return { computedAt, batches }
    }

    /** 读持久分段（无 / 脏 / 过期 / 退化作用域 → null）。过期键顺手回收。绝不抛错。 */
    function readSegments(scope, now) {
      if (typeof scope !== 'string' || scope === '' || scope === GLOBAL_SCOPE_KEY) return null
      const parsed = normalizeSegments(parseJson(storageGet(segmentsKeyOf(scope))))
      if (parsed === null) return null
      const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
      if (parsed.computedAt > 0 && at - parsed.computedAt > SEGMENTS_STORAGE_TTL_MS) {
        storageRemove(segmentsKeyOf(scope))
        return null
      }
      return parsed
    }

    /** 写持久分段（退化作用域不写）。同值去抖；写失败静默。绝不抛错。 */
    function writeSegments(scope, batches, now) {
      if (typeof scope !== 'string' || scope === '' || scope === GLOBAL_SCOPE_KEY) return false
      if (!Array.isArray(batches) || batches.length === 0) return false
      const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
      const payload = {
        computedAt: at,
        batches: batches.map((b, i) => ({
          batchNo: typeof b.batchNo === 'number' ? b.batchNo : i + 1,
          agentIds: Array.isArray(b.agentIds) ? b.agentIds : [],
          startAt: typeof b.startAt === 'number' ? b.startAt : null,
          endAt: typeof b.endAt === 'number' ? b.endAt : null,
        })),
      }
      try {
        // W5-P2-04：同值去抖按**分段内容**比较（忽略 computedAt）——旧实现把
        // computedAt 一起比，每次渲染 at 都不同 → 永远不等 → 每秒写盘。
        // 分段没变时不重写（computedAt 保持上次变化时刻，
        // readSegments 的 7 天 TTL 语义不变）。
        const batchesText = JSON.stringify(payload.batches)
        const previous = normalizeSegments(parseJson(storageGet(segmentsKeyOf(scope))))
        if (previous !== null && JSON.stringify(previous.batches) === batchesText) return false
        return storageSet(segmentsKeyOf(scope), JSON.stringify(payload))
      } catch { return false }
    }

    // ── BIP：批空闲切点持久化（2026-11-26 用户实测 bug）──────────────────
    //
    // 缺陷：用户重启 GUI 前面板显示 **2** 个 agent（批空闲切轮生效，旧轮已收口），
    // 重启后回退显示 **8** 个（旧轮全回来）。
    //
    // 根因（两层放大）：
    //   ① 批空闲切点的**时间源**原先是 subagentTiming.settledMs；宿主重启把它重置为
    //     「距重启时刻」→ approxEndedAt 全挤到重启时刻，判据全错；
    //   ② 切点本身只存在于内存推导里，没有落盘 —— 即使某次渲染算对了，重启后
    //     subagentLastEvent 投影尚未加载（首帧）就再也算不出来，于是重置签名降级 /
    //     纪元路径回到纪元起点 → 旧轮复活。
    //
    // 修法（两层，与 48-批空闲切轮 的判据语义**不冲突**）：
    //   ① settleFactOf 的 settledAt 优先取 lastEventOf（跨重启不变的磁盘事实），
    //     timing.settledMs 仅兜底 —— 重启后 lastEvent 可读则切点可原样重算；
    //   ② 本节：切成轮时把切点（idleAt，时间事实）落 localStorage
    //     `tp-batch-idle:<scope>`（M8 同款 try/catch + **单调不回退**：只允许更晚的
    //     切点覆盖）；重启后读回作**种子**，与现算切点取更晚。
    //
    // 纪元层不动：卡片纪元照旧最高，种子只前移轮起点（与「取更晚者」同语义）。
    // 退化作用域（__global__）不读不写：该键跨会话共享，A 会话的切点会把 B 会话的
    // 旧轮清掉（A-18 同款理由；批空闲判据本身仍对 __global__ 生效，只是不持久化）。
    const BATCH_IDLE_STORAGE_PREFIX = 'tp-batch-idle:'
    /**
     * 持久切点有效期（7 天，与 ROUND_BOUNDARY_TTL_MS 同值同理由）：
     * 真实会话轮次以小时计，7 天足以跨过任何正常重启；更久的键是「会话被复用后
     * 遗留的旧切点」，采纳会把当前 catalog 误切到很后面 → 过期即丢弃并回收。
     */
    const BATCH_IDLE_STORAGE_TTL_MS = 7 * 24 * 60 * 60 * 1000

    /** 持久切点存储键（真实 sessionId；退化作用域不持久化，见上）。 */
    function batchIdleKeyOf(scope) {
      const id = typeof scope === 'string' && scope !== '' ? scope : GLOBAL_SCOPE_KEY
      return BATCH_IDLE_STORAGE_PREFIX + id
    }

    /** 规整一个持久切点对象（脏值 → null）。{ idleAt, updatedAt }。绝不抛错。 */
    function normalizeBatchIdleCut(value) {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
      const idleAt = value.idleAt
      if (typeof idleAt !== 'number' || !Number.isFinite(idleAt) || idleAt <= 0) return null
      const updatedAt = typeof value.updatedAt === 'number' && Number.isFinite(value.updatedAt)
        ? value.updatedAt
        : 0
      return { idleAt, updatedAt }
    }

    /** 解析持久切点（垃圾 JSON / 错形状 → null）。绝不抛错。 */
    function parseBatchIdleCut(raw) { return normalizeBatchIdleCut(parseJson(raw)) }

    /**
     * 读持久切点（无 / 脏 / 过期 / 退化作用域 → null）。绝不抛错。
     * 过期键顺手回收（与 readRoundBoundary 同款，避免永久占位）。
     */
    function readBatchIdleCut(scope, now) {
      if (typeof scope !== 'string' || scope === '' || scope === GLOBAL_SCOPE_KEY) return null
      const parsed = parseBatchIdleCut(storageGet(batchIdleKeyOf(scope)))
      if (parsed === null) return null
      const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
      if (parsed.updatedAt > 0 && at - parsed.updatedAt > BATCH_IDLE_STORAGE_TTL_MS) {
        storageRemove(batchIdleKeyOf(scope))
        return null
      }
      return parsed
    }

    /**
     * 写持久切点。**单调不回退**：只允许更晚的切点覆盖（与轮边界「只前移」同一
     * 不变式 —— 切点只可能随新批收口而前移，回退会把已收口的旧轮重新放出来）。
     * 去抖：值未前进则不写盘。退化作用域不写。绝不抛错。
     *
     * @returns {boolean} 是否真的写了盘（测试用）
     */
    function writeBatchIdleCut(scope, idleAt, now) {
      if (typeof scope !== 'string' || scope === '' || scope === GLOBAL_SCOPE_KEY) return false
      if (typeof idleAt !== 'number' || !Number.isFinite(idleAt) || idleAt <= 0) return false
      const key = batchIdleKeyOf(scope)
      const existing = parseBatchIdleCut(storageGet(key))
      if (existing !== null && existing.idleAt >= idleAt) return false
      const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
      return storageSet(key, JSON.stringify({ idleAt, updatedAt: at }))
    }

    /**
     * 诊断面包屑（BIP-3）：把「两条 settle 事实通道各拿到什么形态」写 localStorage，
     * 供真实重启后确证链路（只读用途，绝不参与任何判断；每次值变化才写一行 bytes 级）。
     * 退化作用域不写（跨会话共享）。
     */
    const BATCH_IDLE_DIAG_PREFIX = 'tp-batch-idle-diag:'

    /** 投影值形态标签（诊断用，绝不抛错）。 */
    function projectionTagOf(value) {
      if (value === undefined) return 'undef'
      if (value === null) return 'null'
      if (Array.isArray(value)) return 'arr' + value.length
      if (typeof value !== 'object') return typeof value
      try {
        const keys = Object.keys(value)
        return 'obj{' + keys.slice(0, 4).join(',') + (keys.length > 4 ? ',…' : '') + '}'
      } catch { return 'obj' }
    }

    /** 诊断用：持久轮起点在当前 entries 里的下标（-1 = 无 / 退化作用域）。绝不抛错。 */
    function autoCutAllowedDiag(scope, entries, now) {
      if (typeof scope !== 'string' || scope === '' || scope === GLOBAL_SCOPE_KEY) return -1
      const stored = readBatchIdleStart(scope, now)
      if (stored === null) return -1
      return indexOfEntryId(entries, stored.roundStartId)
    }

    /** 写诊断面包屑（同值去抖；退化作用域不写）。绝不抛错。 */
    function writeBatchIdleDiag(scope, payload) {
      if (typeof scope !== 'string' || scope === '' || scope === GLOBAL_SCOPE_KEY) return
      try {
        const text = JSON.stringify(payload)
        const key = BATCH_IDLE_DIAG_PREFIX + scope
        if (storageGet(key) !== text) storageSet(key, text)
        // 固定键（跨会话最近一次）：DevTools 里搜 tp-batch-idle-diag:last 就能拿到
        // 当前窗口最近一次面板计算的自述，避免多会话/多窗口时抓到别人的。
        if (storageGet(BATCH_IDLE_DIAG_PREFIX + 'last') !== text) storageSet(BATCH_IDLE_DIAG_PREFIX + 'last', text)
      } catch { /* 静默：诊断绝不影响面板 */ }
    }

    // ── 轮起点 id 持久化（BIP4：切点时刻之外的**第二道**磁盘锚）──────────────
    //
    // 用户三次复验里出现的形态差异（idleAt 种子没生效 / 投影通道时有时无）说明：
    // 「只记一个时间戳」不够稳 —— 时钟、catalog 替换、投影空值任一环节出问题都会
    // 让种子算不出下标。再记一份**轮起点 agent id**：重启后直接在当前 entries 里
    // 按 id 找下标（与 M8 轮边界同款「按 id 锚」思路），完全不依赖时间比较。
    const BATCH_IDLE_START_PREFIX = 'tp-batch-idle-start:'

    /** 持久轮起点 id 的键（真实作用域；退化作用域不持久化）。 */
    function batchIdleStartKeyOf(scope) {
      const id = typeof scope === 'string' && scope !== '' ? scope : GLOBAL_SCOPE_KEY
      return BATCH_IDLE_START_PREFIX + id
    }

    /** 规整持久轮起点记录；脏值 → null。 */
    function parseBatchIdleStart(raw) {
      const obj = parseJson(raw)
      if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) return null
      const roundStartId = typeof obj.roundStartId === 'string' ? obj.roundStartId : ''
      if (roundStartId === '') return null
      const idleAt = typeof obj.idleAt === 'number' && Number.isFinite(obj.idleAt) ? obj.idleAt : 0
      const updatedAt = typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : 0
      return { roundStartId, idleAt, updatedAt }
    }

    /** 读持久轮起点 id（TTL 过期回收）。绝不抛错。 */
    function readBatchIdleStart(scope, now) {
      if (typeof scope !== 'string' || scope === '' || scope === GLOBAL_SCOPE_KEY) return null
      const parsed = parseBatchIdleStart(storageGet(batchIdleStartKeyOf(scope)))
      if (parsed === null) return null
      const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
      if (parsed.updatedAt > 0 && at - parsed.updatedAt > BATCH_IDLE_STORAGE_TTL_MS) {
        storageRemove(batchIdleStartKeyOf(scope))
        return null
      }
      return parsed
    }

    /** 写持久轮起点 id（单调：只允许更晚 idleAt 覆盖；去抖同值不写）。绝不抛错。 */
    function writeBatchIdleStart(scope, entries, startIndex, idleAt, now) {
      if (typeof scope !== 'string' || scope === '' || scope === GLOBAL_SCOPE_KEY) return false
      if (!Array.isArray(entries) || !Number.isInteger(startIndex) || startIndex < 0 || startIndex >= entries.length) return false
      const entry = entries[startIndex]
      const roundStartId = entry !== null && typeof entry === 'object' && typeof entry.id === 'string' ? entry.id : ''
      if (roundStartId === '') return false
      const nextIdleAt = typeof idleAt === 'number' && Number.isFinite(idleAt) ? idleAt : 0
      const key = batchIdleStartKeyOf(scope)
      const existing = parseBatchIdleStart(storageGet(key))
      if (existing !== null && existing.idleAt > nextIdleAt) return false
      if (existing !== null && existing.roundStartId === roundStartId && existing.idleAt === nextIdleAt) return false
      const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
      return storageSet(key, JSON.stringify({ roundStartId, idleAt: nextIdleAt, updatedAt: at }))
    }

    /**
     * 持久切点 → 轮起点下标（纯函数，绝不抛错）。
     * entries 中第一个 createdAt >= idleAt 的下标（与 batchIdleCutOf 的判据同边界）；
     * 没有（切点之后还没派发过）→ -1 = 不应用种子（切轮只在「新派发出现」时生效，
     * 当前轮照常显示，绝不因种子把面板清空）。
     */
    function batchIdleSeedIndexOf(entries, idleAt) {
      const n = Array.isArray(entries) ? entries.length : 0
      if (typeof idleAt !== 'number' || !Number.isFinite(idleAt) || idleAt <= 0) return -1
      for (let index = 0; index < n; index += 1) {
        const entry = entries[index]
        if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue
        if (typeof entry.createdAt === 'number' && Number.isFinite(entry.createdAt)
          && entry.createdAt >= idleAt) return index
      }
      return -1
    }

    /**
     * 持久切点种子（含在跑保护）。纯函数，绝不抛错。
     *
     * 种子来自**磁盘**，可能与当前投影不一致（旧轮某 agent 又跑起来 / 多标签页把
     * 更晚切点写盘）。故与 batchIdleCutOf 的在跑保护同精神：任何在跑者若落在种子
     * 之前，轮起点回退到它（不把在跑者切出显示之外）。
     *
     * @returns {number} 轮起点下标；-1 = 无可用种子
     */
    function batchIdleSeedStartIndexOf(entries, summaries, idleAt, ledgerFacts) {
      const start = batchIdleSeedIndexOf(entries, idleAt)
      if (start < 0) return -1
      // W5-P2-05：在跑保护同样走 settleFactOf 判态；时间基准用切点 idleAt
      //（相对于切点而言已静默超时的老 open run 不抢救）。
      const rescue = firstRunningIndexOf(entries, summaries, ledgerFacts, idleAt)
      if (rescue >= 0 && rescue < start) return rescue
      return start
    }

    // ── RW 回滚感知（2026-11-26）─────────────────────────────────────────
    //
    // ── 为什么需要这一层（研究结论，取证见 50-回滚感知/处置.md）──────────
    // 参考宿主实现用 `setActiveBranchGeneration(n)` 分支代数在回滚时丢弃
    // 旧分支通知；**DSH 没有对应实现**：
    //   · app.asar 全量 grep：`branchGeneration` / `setActiveBranchGeneration` = 0 命中；
    //   · 会话事件词汇表（KNOWN_SESSION_EVENT_TYPES，59 条，由
    //     scripts/gen-persistence-catalog.ts 从 SessionEventMap 生成）里没有
    //     rewind / rollback / branch 类事件 —— 连「回滚」这个概念都不存在；
    //   · 会话控制 API（create/list/fork/events/observeProjections/prompt/cancel/
    //     updateQueue/…）里没有 rewind / revert / truncate 方法；
    //   · 日志 append-only，唯一的「抹掉」原语是 surfaceOp:{op:'replace',startSeq,
    //     endSeq}（模型可见 surface 遮蔽，tool-result rewrite / image offload 用），
    //     连官方注释都写着它「is the wrong source for a human transcript」。
    // 即：**宿主无回滚事件可订阅**（真实报告，不是「没找到」）。
    //
    // ── 因此本层是**降级方案**：从「单调投影的回退」反推回滚 ────────────
    // 可观测的单调量（都是面板已经在读 / 官方已注册的投影）：
    //   ① 主会话 turn/seq：官方 `turnOutline` 投影（fold of turn/start，
    //      superRefine「strictly increasing by turn」，wire view = turns 数组）；
    //   ② 派遣目录规模：官方 `subagentCatalog`（只增不减的 fold）。
    // 二者任一**回退**且**二次确认**成立 → 记一个「回滚点」标记。
    // 为什么不一次就认：浏览器侧历史回载 / 投影首帧未到 / 重启首帧都可能让
    // 投影短暂变小（本项目 BIP 系列实测过），瞬时抖动 ≠ 回滚。故要求「同一形态
    // 的回退持续 ≥ REWIND_CONFIRM_MS」——回滚是**终态**（不会自愈），瞬时抖动会
    // 自愈，这条判据正好分开两者。
    //
    // ── 用户口径（2026-11-26 原话）─────────────────────────────────────
    // 「补缺口就好了啊，但是也不需要作废，因为本身 agentTeam 就会标记好，
    //   只是我们进度的插件需要修改记录」
    // → 本层**只修显示口径**：
    //   · 不删任何记录：回滚前批次里「已经从 catalog 消失」的 agent 行，从本插件
    //     自己持久化的高水位快照里补回来继续显示（数据来自本插件，不改宿主数据）；
    //   · 不作废任何任务：agentTeam 的 tasks 原样透传，一行不动（任务板以它为谁）；
    //   · 只加**行尾徽标**「（回滚前批次）」+ data-agent-rewind 属性（便于既有断言）；
    //   · 回滚点同时是**强切轮点**（用户回滚后重新发消息 = 新轮），与批空闲切轮
    //     取更晚者（见 displayBatchesOf 的 rewindCut）。
    // 无信号环境（旧宿主没有 turnOutline / catalog 读不到）→ 整层静默不生效，
    // 面板行为与既有实现完全一致（RD-11 钉死）。
    const REWIND_HW_PREFIX = 'tp-rewind-hw:'
    const REWIND_MARK_PREFIX = 'tp-rewind:'
    /** 高水位 / 标记有效期（7 天，与 ROUND_BOUNDARY_TTL_MS 同值同理由）。 */
    const REWIND_TTL_MS = 7 * 24 * 60 * 60 * 1000
    /** 高水位里保存的行快照上限（localStorage 体积有界：60 行 × ~90B ≈ 5KB）。 */
    const REWIND_ROWS_CAP = 60
    /** 二次确认窗口：同一形态的回退必须持续这么久才认作回滚（防历史回载抖动）。 */
    const REWIND_CONFIRM_MS = 1500
    /** 行尾徽标文案（用户原话口径）。 */
    const REWIND_BADGE_TEXT = '（回滚前批次）'

    /** 高水位存储键（真实 sessionId；退化作用域不持久化，A-18 同款理由）。 */
    function rewindHighWaterKeyOf(scope) {
      const id = typeof scope === 'string' && scope !== '' ? scope : GLOBAL_SCOPE_KEY
      return REWIND_HW_PREFIX + id
    }

    /** 回滚标记存储键。 */
    function rewindMarkKeyOf(scope) {
      const id = typeof scope === 'string' && scope !== '' ? scope : GLOBAL_SCOPE_KEY
      return REWIND_MARK_PREFIX + id
    }

    /**
     * 官方 turnOutline 投影 → 主会话进度 {turn, seq}。纯函数，绝不抛错。
     *
     * 支持两种形态（官方同源，两处都实测过）：
     *   · wire view：`[{ turn, seq, prompt, response }, …]`（projection wire.view
     *     就是 state.turns）；
     *   · projection state：`{ turns: [...], draft }`（宿主未剪枝时可能给整 state）。
     * 取 turn 最大的一条（同 turn 取 seq 最大）。脏值 / 空 / 缺字段 → null（不可读，
     * 绝不把「读不到」当成「回退」）。
     *
     * @param {unknown} turnOutline - 官方 turnOutline 投影值
     * @returns {{turn: number, seq: number|null}|null}
     */
    function turnProgressOf(turnOutline) {
      let list = null
      if (Array.isArray(turnOutline)) list = turnOutline
      else if (turnOutline !== null && typeof turnOutline === 'object'
        && Array.isArray(turnOutline.turns)) list = turnOutline.turns
      if (list === null) return null
      let best = null
      for (const entry of list) {
        if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue
        const turn = entry.turn
        if (typeof turn !== 'number' || !Number.isFinite(turn)) continue
        const seq = typeof entry.seq === 'number' && Number.isFinite(entry.seq) ? entry.seq : null
        if (best === null || turn > best.turn
          || (turn === best.turn && seq !== null && (best.seq === null || seq > best.seq))) {
          best = { turn, seq }
        }
      }
      return best
    }

    /** 规整一行 agent 快照（高水位 / 标记里存的就是这个形状）；脏行 → null。 */
    function normalizeRewindRow(value) {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
      const id = typeof value.id === 'string' && value.id !== '' ? value.id : ''
      if (id === '') return null
      const name = typeof value.name === 'string' && value.name !== '' ? value.name : id
      const label = typeof value.label === 'string' && value.label !== '' ? value.label : undefined
      const mode = typeof value.mode === 'string' && value.mode !== '' ? value.mode : 'unknown'
      const createdAt = typeof value.createdAt === 'number' && Number.isFinite(value.createdAt)
        ? value.createdAt
        : 0
      return label === undefined ? { id, name, mode, createdAt } : { id, name, label, mode, createdAt }
    }

    /**
     * 渲染输入 → 单调观测（回滚检测的原料）。纯函数，绝不抛错。
     *
     * @param {{turnOutline?: unknown, catalog?: unknown}} input
     *   catalog 传**面板实际使用的那些 entries**（batches.flat()，与显示同源），
     *   不是宿主原始投影 —— 这样台账兜底路径（catalog 投影断链）同样参与检测。
     * @returns {{turn: number|null, seq: number|null, count: number|null,
     *   rows: Array<object>, turnReadable: boolean, catalogReadable: boolean}}
     */
    function rewindObservationOf(input) {
      const value = input !== null && typeof input === 'object' && !Array.isArray(input) ? input : {}
      const progress = turnProgressOf(value.turnOutline)
      const catalog = value.catalog
      const rows = []
      const seen = new Set()
      if (Array.isArray(catalog)) {
        for (const entry of catalog) {
          const row = normalizeRewindRow(entry)
          if (row === null || seen.has(row.id)) continue
          seen.add(row.id)
          rows.push(row)
        }
      }
      return {
        turn: progress === null ? null : progress.turn,
        seq: progress === null ? null : progress.seq,
        count: Array.isArray(catalog) ? rows.length : null,
        rows: rows.slice(0, REWIND_ROWS_CAP),
        turnReadable: progress !== null,
        catalogReadable: Array.isArray(catalog),
      }
    }

    /** 规整高水位记录；脏值 / 三个轴全无 → null。 */
    function normalizeRewindHighWater(value) {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
      const turn = typeof value.turn === 'number' && Number.isFinite(value.turn) ? value.turn : null
      const seq = typeof value.seq === 'number' && Number.isFinite(value.seq) ? value.seq : null
      const count = typeof value.count === 'number' && Number.isFinite(value.count) ? value.count : null
      if (turn === null && count === null) return null
      const at = typeof value.at === 'number' && Number.isFinite(value.at) ? value.at : 0
      const rows = []
      if (Array.isArray(value.rows)) {
        for (const row of value.rows) {
          const normalized = normalizeRewindRow(row)
          if (normalized !== null) rows.push(normalized)
          if (rows.length >= REWIND_ROWS_CAP) break
        }
      }
      let pending = null
      if (value.pending !== null && typeof value.pending === 'object' && !Array.isArray(value.pending)
        && typeof value.pending.axis === 'string'
        && typeof value.pending.at === 'number' && Number.isFinite(value.pending.at)) {
        pending = {
          axis: value.pending.axis,
          from: value.pending.from,
          to: value.pending.to,
          at: value.pending.at,
        }
      }
      return { turn, seq, count, rows, at, pending }
    }

    /** 解析高水位（垃圾 JSON / 错形状 → null）。绝不抛错。 */
    function parseRewindHighWater(raw) { return normalizeRewindHighWater(parseJson(raw)) }

    /** 读高水位（无 / 脏 / 过期 / 退化作用域 → null；过期键顺手回收）。绝不抛错。 */
    function readRewindHighWater(scope, now) {
      if (typeof scope !== 'string' || scope === '' || scope === GLOBAL_SCOPE_KEY) return null
      const parsed = parseRewindHighWater(storageGet(rewindHighWaterKeyOf(scope)))
      if (parsed === null) return null
      const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
      if (parsed.at > 0 && at - parsed.at > REWIND_TTL_MS) {
        storageRemove(rewindHighWaterKeyOf(scope))
        return null
      }
      return parsed
    }

    /**
     * 写高水位。默认**只前进**（三个轴任一变大才写，且以最新观测的行快照为准）；
     * options.force = true 时无条件以当前观测为准（二次确认成立、回滚已坐实时复位）。
     * options.pending 显式给出时连同候选一起写（首次观测到回退，等待二次确认）。
     * 无变化不写盘（等值去抖）。退化作用域不写。绝不抛错。
     *
     * @returns {boolean} 是否真的写了盘（测试用）
     */
    function writeRewindHighWater(scope, observation, now, options) {
      if (typeof scope !== 'string' || scope === '' || scope === GLOBAL_SCOPE_KEY) return false
      const obs = observation !== null && typeof observation === 'object' ? observation : null
      if (obs === null) return false
      const opts = options !== null && typeof options === 'object' ? options : {}
      const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
      const key = rewindHighWaterKeyOf(scope)
      const existing = parseRewindHighWater(storageGet(key))
      const nextTurn = typeof obs.turn === 'number' && Number.isFinite(obs.turn) ? obs.turn : null
      const nextSeq = typeof obs.seq === 'number' && Number.isFinite(obs.seq) ? obs.seq : null
      const nextCount = typeof obs.count === 'number' && Number.isFinite(obs.count) ? obs.count : null
      const rows = Array.isArray(obs.rows) ? obs.rows.slice(0, REWIND_ROWS_CAP) : []
      // 无信号观测（turn 读不到且 catalog 是空表）不落盘：既没有可比较的单调量，
      // 也避免给每个空会话留一个占位键（RSP：count 0 本来也判不出回退）。
      if (nextTurn === null && (nextCount === null || nextCount <= 0)) return false
      let record = null
      if (opts.force === true) {
        record = { turn: nextTurn, seq: nextSeq, count: nextCount, rows, at }
      } else if (existing === null) {
        record = { turn: nextTurn, seq: nextSeq, count: nextCount, rows, at }
      } else {
        const turnAdvanced = nextTurn !== null && (existing.turn === null || nextTurn > existing.turn)
        const seqAdvanced = nextTurn !== null && nextSeq !== null && existing.turn === nextTurn
          && (existing.seq === null || nextSeq > existing.seq)
        const countAdvanced = nextCount !== null && (existing.count === null || nextCount > existing.count)
        if (!turnAdvanced && !seqAdvanced && !countAdvanced) {
          // 没有前进：只可能更新「候选回退」（pending），否则不写盘。
          if (opts.pending === undefined) return false
          record = existing
        } else {
          record = {
            turn: nextTurn !== null ? nextTurn : existing.turn,
            seq: nextTurn !== null && nextSeq !== null ? nextSeq : existing.seq,
            count: nextCount !== null ? nextCount : existing.count,
            rows: rows.length > 0 ? rows : existing.rows,
            at,
          }
        }
      }
      const pending = opts.pending === undefined ? (record.pending ?? null) : opts.pending
      const stored = {
        v: 1,
        turn: record.turn,
        seq: record.seq,
        count: record.count,
        rows: record.rows,
        at: record.at,
        pending,
      }
      const text = JSON.stringify(stored)
      if (storageGet(key) === text) return false
      return storageSet(key, text)
    }

    /** 规整回滚标记；脏值 / 无 at → null。 */
    function normalizeRewindMark(value) {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
      const at = typeof value.at === 'number' && Number.isFinite(value.at) && value.at > 0 ? value.at : 0
      if (at === 0) return null
      const rows = []
      if (Array.isArray(value.rows)) {
        for (const row of value.rows) {
          const normalized = normalizeRewindRow(row)
          if (normalized !== null) rows.push(normalized)
          if (rows.length >= REWIND_ROWS_CAP) break
        }
      }
      const num = (input) => (typeof input === 'number' && Number.isFinite(input) ? input : null)
      return {
        at,
        turn: num(value.turn),
        seq: num(value.seq),
        count: num(value.count),
        axis: typeof value.axis === 'string' ? value.axis : null,
        from: num(value.from),
        to: num(value.to),
        rows,
        // updatedAt 必须保留：readRewindMark 靠它做过期回收（丢掉它 TTL 就永远不生效）。
        updatedAt: num(value.updatedAt) === null ? 0 : num(value.updatedAt),
      }
    }

    /** 解析回滚标记（垃圾 → null）。绝不抛错。 */
    function parseRewindMark(raw) { return normalizeRewindMark(parseJson(raw)) }

    /** 读回滚标记（无 / 脏 / 过期 / 退化作用域 → null；过期顺手回收）。绝不抛错。 */
    function readRewindMark(scope, now) {
      if (typeof scope !== 'string' || scope === '' || scope === GLOBAL_SCOPE_KEY) return null
      const parsed = parseRewindMark(storageGet(rewindMarkKeyOf(scope)))
      if (parsed === null) return null
      const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
      const updatedAt = parsed.updatedAt
      if (typeof updatedAt === 'number' && updatedAt > 0 && at - updatedAt > REWIND_TTL_MS) {
        storageRemove(rewindMarkKeyOf(scope))
        return null
      }
      return parsed
    }

    /**
     * 写回滚标记。**同一作用域只保留最近一次回滚**（回滚点只会向未来移动：
     * 更早 at 覆盖更晚 at 会把新分支的派发又切回去）。等值去抖不写盘。
     * 退化作用域不写。绝不抛错。
     *
     * @returns {boolean} 是否真的写了盘（测试用）
     */
    function writeRewindMark(scope, mark, now) {
      if (typeof scope !== 'string' || scope === '' || scope === GLOBAL_SCOPE_KEY) return false
      const normalized = normalizeRewindMark(mark)
      if (normalized === null) return false
      const key = rewindMarkKeyOf(scope)
      const existing = parseRewindMark(storageGet(key))
      if (existing !== null && existing.at > normalized.at) return false
      const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
      const stored = {
        v: 1,
        at: normalized.at,
        turn: normalized.turn,
        seq: normalized.seq,
        count: normalized.count,
        axis: normalized.axis,
        from: normalized.from,
        to: normalized.to,
        rows: normalized.rows,
        updatedAt: at,
      }
      const text = JSON.stringify(stored)
      if (storageGet(key) === text) return false
      return storageSet(key, text)
    }

    /**
     * 可观测量的回退判据（纯函数，绝不抛错）。
     *
     * 三轴，按可信度排序（先命中先返回）：
     *   ① turn：主会话 turn 变小 —— 会话进度真的退回去了（turnOutline 是 strictly
     *      increasing，变小只可能是日志/投影回退）；
     *   ② seq：turn 相同但 turn/start 的 seq 变小 —— 同一轮的日志位置回退；
     *   ③ catalog：派遣目录条目数变小 —— 旧分支的 catalog 记录被丢弃。
     *      ⚠ 需要 count > 0：整表变空更可能是「投影首帧未到 / 历史回载中」
     *      （瞬时），宁可漏报不误报（用户规则：宁可多显示，不误清记录）。
     * 任一侧不可读 → null（不把「读不到」当回退）。
     *
     * @param {unknown} highWater - 上次高水位（normalizeRewindHighWater 的输入）
     * @param {unknown} observation - 本次观测（rewindObservationOf 的结果）
     * @returns {{axis: string, from: number, to: number}|null}
     */
    function rewindRegressedOf(highWater, observation) {
      const hw = normalizeRewindHighWater(highWater)
      if (hw === null) return null
      const obs = observation !== null && typeof observation === 'object' ? observation : null
      if (obs === null) return null
      const turn = typeof obs.turn === 'number' && Number.isFinite(obs.turn) ? obs.turn : null
      const seq = typeof obs.seq === 'number' && Number.isFinite(obs.seq) ? obs.seq : null
      const count = typeof obs.count === 'number' && Number.isFinite(obs.count) ? obs.count : null
      if (hw.turn !== null && turn !== null && turn < hw.turn) {
        return { axis: 'turn', from: hw.turn, to: turn }
      }
      if (hw.turn !== null && turn !== null && turn === hw.turn
        && hw.seq !== null && seq !== null && seq < hw.seq) {
        return { axis: 'seq', from: hw.seq, to: seq }
      }
      if (hw.count !== null && count !== null && count > 0 && count < hw.count) {
        return { axis: 'catalog', from: hw.count, to: count }
      }
      return null
    }

    /**
     * 回滚点 → 轮起点下标（纯函数，绝不抛错）。
     * 第一个 createdAt >= 回滚点时刻的条目下标（回滚点之前的都算回滚前批次）；
     * 没有（回滚后还未派发）→ -1（**不切开面板**：切轮只在「新分支有新派发」时
     * 生效 —— 与 BIP-13 种子同一条保护，「不误清记录」优先）。
     */
    function rewindCutIndexOf(entries, mark) {
      const n = Array.isArray(entries) ? entries.length : 0
      const normalized = normalizeRewindMark(mark)
      if (normalized === null || n === 0) return -1
      for (let index = 0; index < n; index += 1) {
        const entry = entries[index]
        if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue
        if (typeof entry.createdAt === 'number' && Number.isFinite(entry.createdAt)
          && entry.createdAt >= normalized.at) return index
      }
      return -1
    }

    /**
     * 回滚前批次行 = 高水位里有、当前 catalog 里已经没有的 agent（纯函数）。
     * 这些就是「被回滚丢掉的那条分支上的 agent」——本插件不删记录：从自己持久化的
     * 高水位里补回来继续显示，加徽标；任务状态仍以 agentTeam 为准（这里不碰任务）。
     *
     * @param {unknown} mark - 回滚标记
     * @param {Set<string>|Array<string>} currentIds - 当前 catalog 里仍存在的 id
     * @returns {Array<{id: string, name: string, label?: string, mode: string, createdAt: number}>}
     */
    function abandonedRewindRowsOf(mark, currentIds) {
      const normalized = normalizeRewindMark(mark)
      if (normalized === null) return []
      const known = currentIds instanceof Set
        ? currentIds
        : new Set(Array.isArray(currentIds) ? currentIds : [])
      const out = []
      for (const row of normalized.rows) {
        if (known.has(row.id)) continue
        out.push({ ...row })
      }
      return out
    }

    /**
     * 面板渲染点：观测 → （必要时）落回滚标记 → 返回**粘性**标记（无则 null）。
     *
     * 判据链：无信号（两个轴都不可读）→ null；高水位缺失 → 只记高水位；
     * 回退命中 → 记「候选」；同一形态回退持续 ≥ REWIND_CONFIRM_MS → 坐实回滚
     * （写标记 + 高水位复位到当前事实）；无回退 → 高水位照常前进、候选清空。
     *
     * 副作用仅限本插件自有 localStorage 键（退化作用域一律不读不写）。
     *
     * @param {string} scope - 面板作用域（生产恒为真实 sessionId）
     * @param {{turnOutline?: unknown, catalog?: unknown}} input - 渲染输入
     * @param {number} [now] - 当前毫秒时间戳（测试注入固定值）
     * @returns {object|null} 回滚标记（normalizeRewindMark 形状）
     */
    function detectRewindForScope(scope, input, now) {
      if (typeof scope !== 'string' || scope === '' || scope === GLOBAL_SCOPE_KEY) return null
      const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
      const observation = rewindObservationOf(input)
      if (observation.turnReadable !== true && observation.catalogReadable !== true) {
        return readRewindMark(scope, at)
      }
      const highWater = readRewindHighWater(scope, at)
      const regressed = highWater === null ? null : rewindRegressedOf(highWater, observation)
      if (regressed !== null) {
        const pending = highWater.pending
        const sameShape = pending !== null && pending.axis === regressed.axis
          && pending.from === regressed.from && pending.to === regressed.to
        if (sameShape === true && at - pending.at >= REWIND_CONFIRM_MS) {
          const currentIds = new Set(observation.rows.map((row) => row.id))
          const abandoned = highWater.rows.filter((row) => !currentIds.has(row.id))
          writeRewindMark(scope, {
            at: highWater.at > 0 ? highWater.at : at,
            turn: highWater.turn,
            seq: highWater.seq,
            count: highWater.count,
            axis: regressed.axis,
            from: regressed.from,
            to: regressed.to,
            rows: abandoned,
          }, at)
          // 高水位复位到当前事实：否则每次渲染都会重复命中同一次回退。
          writeRewindHighWater(scope, observation, at, { force: true, pending: null })
          return readRewindMark(scope, at)
        }
        // 首次观测到回退：只记候选（高水位保持回滚前的快照，供二次确认时取旧行）。
        writeRewindHighWater(scope, observation, at, {
          pending: { axis: regressed.axis, from: regressed.from, to: regressed.to, at },
        })
        return readRewindMark(scope, at)
      }
      writeRewindHighWater(scope, observation, at, { pending: null })
      return readRewindMark(scope, at)
    }

    /**
     * 子代理是否**跑成了**（对齐官方 completedEntry）。纯函数，绝不抛错。
     *
     * ── 官方口径（app.asar 实读，CatalogRows）────────────
     *     function completedEntry(entry, summary) {
     *       return entry.mode !== 'external' && entry.activity === 'inactive'
     *         && summary?.projectionValues?.subagentTiming?.lastTurnCompleted === true
     *     }
     * 即三个条件同时成立才算完成：
     *   1) mode !== 'external'（外部任务没有本地子会话，不算本地完成）
     *   2) activity === 'inactive'（不在运行；我们这里用 running !== true 表达）
     *   3) lastTurnCompleted === true（**跑成了**，不是「跑完了」）
     *
     * ⚠ 关键行为：「跑完了」和「跑成了」是两回事。中断 / aborted 的子代理
     * 虽然不在跑了（activity inactive），但 lastTurnCompleted !== true —— 官方
     * 不把它算完成，本面板也必须是灰 ○（idle），不是绿 ✓。这正是 W9「可读即已结束」
     * 与官方「completedEntry」的本质差异：可读只说明状态知道，不代表跑成了。
     *
     * 任一层缺失 / 脏值（summary 非对象、projectionValues 非对象、
     * subagentTiming 非对象、lastTurnCompleted 非严格 true）→ false。
     *
     * @param {unknown} mode - 子代理模式（'external' / 'one-shot' / 'continuable' / …）
     * @param {boolean} running - isRunning 的结果（true = activity active）
     * @param {unknown} summary - 该子会话的 SessionSummary
     * @returns {boolean}
     */
    function isAgentCompleted(mode, running, summary) {
      if (mode === 'external') return false
      if (running === true) return false
      if (summary === null || typeof summary !== 'object' || Array.isArray(summary)) return false
      const projectionValues = summary.projectionValues
      if (projectionValues === null || typeof projectionValues !== 'object'
        || Array.isArray(projectionValues)) return false
      const timing = projectionValues.subagentTiming
      if (timing === null || typeof timing !== 'object' || Array.isArray(timing)) return false
      return timing.lastTurnCompleted === true
    }

    /**
     * 台账「确切完成」判据（W5-P1-02 同源口径）。纯函数，绝不抛错。
     *
     * 行渲染（agentRowStateOf）与顶部进度（agentProgressOf）共用本函数：
     * 只有「台账 status==='completed' 且 endedAt 非空且不在跑」才算完成。
     * 两处各写一遍就是 W5-P1-02 的口径分裂（行 ✓ / 顶部 0/1 · 0% 同屏）。
     *
     * @param {unknown} ledger - ledgerStatusOf(...).get(agentId) 的值
     * @param {unknown} running - isRunning 的结果
     * @returns {boolean}
     */
    function ledgerCompletedOf(ledger, running) {
      // NEW-5：用户叫停过的 run（completed/ended + interruptAt）**不算完成** ——
      // 否则行显示「已暂停」而顶部进度计它完成，又是一次口径分裂。
      return ledger !== null && typeof ledger === 'object' && !Array.isArray(ledger)
        && ledger.status === 'completed' && ledger.endedAt != null && running !== true
        && ledgerPausedOf(ledger, running) !== true
    }

    /**
     * 台账「用户叫停（已暂停）」判据（NEW-5）。纯函数，绝不抛错。
     *
     * 判据：ledgerStatus 行的 interruptAt 是有限正数（send_interrupt 的
     * kind:'interrupt' 记账已在案），且该 run 已收场（completed / ended）。
     *   · error 优先：报错行即使带 interruptAt 也仍返回 false（仍显示 ✕ 报错）；
     *   · running === true 不判（同一 agent 又跑起来时行仍显示「正在运行」，与
     *     completed/ended 分支的 running 前提一致）；
     *   · completed 无 interruptAt → false（正常完成仍是绿 ✓，不能被改灰）。
     *
     * @param {unknown} ledger - ledgerStatusOf(...).get(agentId) 的值
     * @param {unknown} running - isRunning 的结果
     * @returns {boolean}
     */
    /**
     * 台账「孤儿运行（已停止）」判据（NEW-8）。纯函数，绝不抛错。
     *
     * 实测：宿主重启杀死正在干活的子代理 → 台账只有 start 没有 end
     * （status='running'），摘要已无 active（isRunning=false），但共享任务仍
     * in_progress → 旧实现命中第 2 档「▸（有进行中任务）」，看起来像还在跑。
     *
     * 判据：ledger 行 status==='running'（或 status 缺失但有 createdAt、endedAt 为空）
     * 且 endedAt == null 且 running !== true 且 timing 可读（摘要已加载但无 active）。
     * 不误伤：running===true 保持正在运行；stale===true 保持疑似中断；timing 不可读
     * （重启首帧摘要尚未加载）保守不判。
     *
     * @param {unknown} ledger - ledgerStatusOf(...).get(agentId) 的值
     * @param {unknown} running - isRunning 的结果
     * @param {unknown} readable - timingReadable(summaries, agentId) 的结果
     * @returns {boolean}
     */
    function ledgerOrphanStoppedOf(ledger, running, readable) {
      if (ledger === null || typeof ledger !== 'object' || Array.isArray(ledger)) return false
      if (running === true) return false
      if (readable !== true) return false
      if (ledger.endedAt != null) return false
      if (ledger.status === 'running') return true
      return ledger.status === undefined && typeof ledger.createdAt === 'number' && Number.isFinite(ledger.createdAt)
    }

    function ledgerPausedOf(ledger, running) {
      if (ledger === null || typeof ledger !== 'object' || Array.isArray(ledger)) return false
      if (ledger.status === 'error') return false
      if (running === true) return false
      if (ledger.status !== 'completed' && ledger.status !== 'ended') return false
      return typeof ledger.interruptAt === 'number' && Number.isFinite(ledger.interruptAt)
        && ledger.interruptAt > 0
    }

    /**
     * agent 行状态（X9 四态，对齐官方 StateDot）。纯函数，绝不抛错。
     *
     * 优先级（严格按用户给定表）：
     *   1. isRunning === true            → ▸ + tp-icon-running（蓝）+「（正在运行）」
     *   2. 有 in_progress 任务            → ▸ + tp-icon-running（蓝）+「（有进行中任务）」
     *   3. isAgentCompleted === true     → ✓ + tp-icon-done（绿）+「（已完成）」
     *   4. 其余（中断 / 读不到 / 未知）  → ○ + tp-icon-idle（灰）+ 无后缀
     *
     * 第 4 态是关键（对齐官方 completedEntry）：
     *   - 跑完但 lastTurnCompleted !== true（中断 / aborted）→ 灰 ○，**不是绿 ✓**；
     *   - 旧宿主读不到 timing → 灰 ○（状态未知，绝不宣称完成）。
     *
     * iconClass 是图标颜色 class：running=蓝、done=绿、idle=灰（与官方
     * StateDot 的 ongoing/done/idle 一一对应）。external 静态行不套色，
     * 由渲染端跳过该 class。
     *
     * @param {boolean} running - isRunning 的结果
     * @param {string} taskStatus - agentTaskStatusOf 的结果
     * @param {boolean} completed - isAgentCompleted 的结果
     * @param {{status?: string|undefined, endedAt: number|null, createdAt?: number, errorAt?: number|null, stopReason?: string|undefined, interruptAt?: number|null}} [ledger] -
     *   X17：台账状态行（ledgerStatusOf 该 agent 的值）。优先级按实现校正
     *   （W5-P3-06：旧注释过度概括）：
     *     · status==='error' 且（endedAt 或 errorAt）非空 → **确切报错**，真正优先于 running/stale；
     *     · status==='completed' 且 endedAt 非空 **且 running !== true** → ✓ 已完成；
     *       （running 真值在先：同一 agent 又跑起来时行仍显示「正在运行」，
     *        对齐 test-client 17b-19 的断言）
     *     · status==='ended' 且 endedAt 非空 **且 running !== true** → 按 stopReason 分型（下方）。
     *   缺省 undefined = 台账不可读，四态判法不变（v1.4.x 兼容）。
     *   v13：status==='error' 且 errorAt 非空（agent/error 行，无 endedAt）同样确切
     *   「报错」—— endedAt 与 errorAt 任一在场即判。
     *   【变更 2026-11-28 启动恢复检查】status==='ended' 且 endedAt 非空时按收场判词分型：
     *   stopReason==='aborted' + interruptAt 非空 → ⏹（手动中止）tp-icon-aborted；
     *   stopReason==='aborted' 无 interruptAt → ⚠（意外中止）tp-icon-error；
     *   【变更 2026-11-28 C1 面板消费端】stopReason==='max-tokens' → ⚠（达上限未完成）
     *   tp-icon-error；stopReason==='refusal' → ⚠（已拒接）tp-icon-error；
     *   其它 stopReason → 旧行为 ○（已结束）tp-icon-idle 逐字不变。
     * @returns {{icon: string, note: string, iconClass: string}}
     */
    function agentRowStateOf(running, taskStatus, completed, stale, ledger, readable) {
      // X17：台账确切收场优先于 stale/running —— error 是**确切**状态（磁盘事实），
      // 不再叫「疑似中断」（SR 的灰 ◌ 表达的是「不确定」，与确切报错语义冲突）。
      // 前提 endedAt 非空：只认已收场的行（running 中途的 error 行没有 endedAt，不判）。
      // v13：error 行没有 endedAt 但带 errorAt（agent/error 事实）同样确切 —— 报错
      // 已经发生，不该再显示「疑似中断」；endedAt 与 errorAt 任一在场即可判。
      if (ledger !== null && typeof ledger === 'object') {
        if (ledger.status === 'error' && (ledger.endedAt != null || ledger.errorAt != null)) {
          return { icon: '✕', note: '（报错）', iconClass: 'tp-icon-error' }
        }
        // NEW-5：用户叫停（interruptAt 记账在案）优先于完成/结束判定 ——
        // 用户视角是「我明明说暂停」，不能显示绿 ✓「（已完成）」。
        // 并入既有手动中止语义（旧的 aborted+interruptAt 分支一并收敛到这里）。
        if (ledgerPausedOf(ledger, running)) {
          return { icon: '⏹', note: '（已暂停 · 用户叫停）', iconClass: 'tp-icon-aborted' }
        }
        if (ledgerCompletedOf(ledger, running)) {
          return { icon: '✓', note: '（已完成）', iconClass: 'tp-icon-done' }
        }
        if (ledger.status === 'ended' && ledger.endedAt != null && running !== true) {
          // 【变更 2026-11-28 启动恢复检查】「已结束」按收场判词分型：
          //   · stopReason='aborted' + interruptAt（send_interrupt 中断记账在案）→
          //     ⏹（手动中止）tp-icon-aborted —— 用户叫停的事实，不是未知结束；
          //   · stopReason='aborted' 无 interruptAt → ⚠（意外中止）tp-icon-error ——
          //     宿主硬停 / 回滚路径没有留下中断记账，按异常收场警示；
          //   · 其它 stopReason（含缺失）→ 旧行为 ○（已结束）tp-icon-idle 不变。
          // NEW-5：aborted + interruptAt 已在上方 ledgerPausedOf 分支收敛为
          // 「（已暂停 · 用户叫停）」；这里只剩「意外中止」（无中断记账）。
          if (ledger.stopReason === 'aborted') {
            return { icon: '⚠', note: '（意外中止）', iconClass: 'tp-icon-error' }
          }
          // 【变更 2026-11-28 C1 面板消费端】达上限 / 拒接：模型自己没跑完（58 号报告
          // C1）—— 都按异常收场警示（⚠ + tp-icon-error），note 分开说人话，让用户
          // 一眼分清「跑超了」与「不肯干」；status 仍 'ended'，不新增 status 值。
          if (ledger.stopReason === 'max-tokens') {
            return { icon: '⚠', note: '（达上限未完成）', iconClass: 'tp-icon-error' }
          }
          if (ledger.stopReason === 'refusal') {
            return { icon: '⚠', note: '（已拒接）', iconClass: 'tp-icon-error' }
          }
          return { icon: '○', note: '（已结束）', iconClass: 'tp-icon-idle' }
        }
      }
      // NEW-8：孤儿运行（台账 open 无 end，摘要可读但已无 active）——
      // 宿主重启杀死的子代理不能再显示蓝色「（有进行中任务）」。
      if (ledgerOrphanStoppedOf(ledger, running, readable) === true) {
        return taskStatus === 'in_progress'
          ? { icon: '⚠', note: '（已停止 · 任务未收工）', iconClass: 'tp-icon-error' }
          : { icon: '⚠', note: '（已停止 · 进程中断）', iconClass: 'tp-icon-error' }
      }
      // SR（2026-11-26）：疑似中断优先于「正在运行」——显示层修正。
      // 仅当 running=true（仍 active）且 stale=true（双时间源都静默超阈值）时命中；
      // 图标用灰 ◌（tp-icon-idle）而非红 error：不确定真死，不吓用户；
      // 行仍保留在列表（不切轮不清除），恢复新事件后 stale 转 false 自动回「正在运行」。
      if (running === true && stale === true) {
        return { icon: '◌', note: '（疑似中断）', iconClass: 'tp-icon-idle' }
      }
      if (running === true) return { icon: '▸', note: '（正在运行）', iconClass: 'tp-icon-running' }
      if (taskStatus === 'in_progress') return { icon: '▸', note: '（有进行中任务）', iconClass: 'tp-icon-running' }
      if (completed === true) return { icon: '✓', note: '（已完成）', iconClass: 'tp-icon-done' }
      return { icon: '○', note: '', iconClass: 'tp-icon-idle' }
    }

    /**
     * agent 行后缀文案（agentRowStateOf 的 note 部分）。保持旧签名兼容：
     * 前两个参数与 W8 相同，第三个参数 completed 缺省为 false。
     *
     * @param {boolean} running - isRunning 的结果
     * @param {string} taskStatus - agentTaskStatusOf 的结果
     * @param {boolean} [completed] - isAgentCompleted 的结果
     * @param {{status?: string|undefined, endedAt?: number|null, errorAt?: number|null, stopReason?: string|undefined, interruptAt?: number|null}} [ledger] -
     *   NEW-5：可选台账行。传入时与 agentRowStateOf 同源：用户叫停
     *   （interruptAt 记账在案）返回「（已暂停 · 用户叫停）」，**不会**
     *   再说「（已完成）」。缺省 = 旧行为（无台账信息）。
     * @returns {string} '' | '（正在运行）' | '（有进行中任务）' | '（已完成）' | '（疑似中断）'
     *   | '（已暂停 · 用户叫停）' | '（报错）' | '（已结束）' 等台账类后缀（后者仅 ledger 传入时）。
     */
    function agentNoteOf(running, taskStatus, completed, stale, ledger) {
      return agentRowStateOf(running, taskStatus, completed, stale, ledger).note
    }

    // ── 子代理行指标（对齐官方 SubagentHeaderLineage）────────────────────
    //
    // 官方每行右侧显示 tokens 与时长：
    //   tokenTotal  = projectionValues.tokenUsage 四桶之和（缺一桶即视为不可用）
    //   durationMs  = activityDuration（active 存在 → settledMs + now - since；否则 settledMs）
    //   formatTokens / formatDuration 与官方 zh 文案一致（「623K tok」「1分52秒」）。
    // 全部做脏值防御：任何缺失 / 非对象 / 非数字 → 返回空串（不显示），绝不抛错。

    /** tokenUsage 四桶：官方 tokenTotal 的拆分口径。 */
    const TOKEN_BUCKETS = ['uncachedInputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens']

    /**
     * 四桶之和（官方 tokenTotal）。任一桶缺失 / 非有限数字 → null（不可用）。
     * @param {unknown} usage - projectionValues.tokenUsage
     * @returns {number|null}
     */
    function tokenTotalOf(usage) {
      if (usage === null || typeof usage !== 'object' || Array.isArray(usage)) return null
      let total = 0
      for (const key of TOKEN_BUCKETS) {
        const value = usage[key]
        if (typeof value !== 'number' || !Number.isFinite(value)) return null
        total += value
      }
      return total
    }

    /**
     * token 数格式化（官方 formatTokens）：<1000 原值；<1M 显示 x.xK；>=1M 显示 x.xM。
     * 采用官方 scaled 规则（>=100 取整，否则保留 1 位小数）。
     * @param {number} value
     * @returns {string} '' 表示不可用
     */
    function formatTokens(value) {
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return ''
      const scaled = (next) => (next >= 100 ? String(Math.round(next)) : String(Math.round(next * 10) / 10))
      if (value < 1000) return String(Math.round(value))
      if (value < 1000000) return scaled(value / 1000) + 'K'
      return scaled(value / 1000000) + 'M'
    }

    /** token 指标文案（官方 tokens.total：「{value} tok」）；不可用 → ''。 */
    function tokenMetricOf(summary) {
      if (summary === null || typeof summary !== 'object' || Array.isArray(summary)) return ''
      const projectionValues = summary.projectionValues
      if (projectionValues === null || typeof projectionValues !== 'object'
        || Array.isArray(projectionValues)) return ''
      const total = tokenTotalOf(projectionValues.tokenUsage)
      if (total === null) return ''
      const rendered = formatTokens(total)
      return rendered === '' ? '' : rendered + ' tok'
    }

    /**
     * 活动时长（ms，官方 activityDuration）：
     *   - X17：opts.createdAt 与 opts.endedAt 都是有限正数 → max(0, endedAt - createdAt)
     *     （台账固定时长。子代理已报错 / 已结束但 timing.active 残留时，官方算式拿 now
     *     一直涨；台账收行是跨重启的磁盘事实，以它为准**冻结**，永不随 now 增长）；
     *   - v13：opts.errorAt（有限正数）与 opts.createdAt 都有限 → max(0, errorAt - createdAt)
     *     固定时长，**优先于 endedAt**（报错行没有 endedAt；报错时刻就是最后事实时刻）；
     *   - X17：opts.stale===true 且 active.through 是有限数字 →
     *     settledMs + max(0, active.through - active.since)（疑似中断冻结到**最后活动
     *     时刻**——stale 本身就是双时间源静默超阈值，继续按 now 走字只会放大假时长）；
     *   - timing.active 存在（运行中）→ settledMs + max(0, now - active.since)
     *   - 否则 → settledMs
     *   - 缺失 / 脏值 → null（不显示）
     * settledMs 缺失按 0 计（官方对 active 分支用 settledMs + …，缺失即 0 的等价简化）。
     * @param {unknown} summary - SessionSummary
     * @param {unknown} now - 当前毫秒时间戳（缺省用 Date.now()）
     * @param {{endedAt?: unknown, createdAt?: unknown, errorAt?: unknown, stale?: boolean}} [opts] - X17 可选修正：
     *   endedAt/createdAt/errorAt 来自台账状态行（ledgerStatusOf），stale 来自 staleRunningOf。
     *   缺省 / 脏值 / 不传 → 行为与旧版完全一致（v1.4.x 兼容）。
     * @returns {number|null}
     */
    function durationOf(summary, now, opts) {
      // W5-P3-07：台账固定时长分支前移到**摘要校验之前** —— 台账兜底重建的
      // agent 行（summary 缺失）只要台账有 createdAt + endedAt/errorAt 就能显示固定时长；
      // 缺任一就落回旧算式（旧行为不变）。errorAt 优先于 endedAt。
      const earlyOpts = opts !== null && typeof opts === 'object' && !Array.isArray(opts) ? opts : null
      if (earlyOpts !== null) {
        const ledCreated = earlyOpts.createdAt
        const ledEnded = earlyOpts.endedAt
        const ledError = earlyOpts.errorAt
        if (typeof ledError === 'number' && Number.isFinite(ledError) && ledError > 0
          && typeof ledCreated === 'number' && Number.isFinite(ledCreated) && ledCreated > 0) {
          return Math.max(0, ledError - ledCreated)
        }
        if (typeof ledCreated === 'number' && Number.isFinite(ledCreated) && ledCreated > 0
          && typeof ledEnded === 'number' && Number.isFinite(ledEnded) && ledEnded > 0) {
          return Math.max(0, ledEnded - ledCreated)
        }
      }
      if (summary === null || typeof summary !== 'object' || Array.isArray(summary)) return null
      const projectionValues = summary.projectionValues
      if (projectionValues === null || typeof projectionValues !== 'object'
        || Array.isArray(projectionValues)) return null
      const timing = projectionValues.subagentTiming
      if (timing === null || typeof timing !== 'object' || Array.isArray(timing)) return null
      const hasSettled = typeof timing.settledMs === 'number' && Number.isFinite(timing.settledMs)
      const settled = hasSettled ? timing.settledMs : 0
      const active = timing.active
      // X17/v13 台账固定时长分支已前移到函数开头（W5-P3-07）；
      // 此处只保留 optObj 供下方 stale 冻结分支使用。
      const optObj = opts !== null && typeof opts === 'object' && !Array.isArray(opts) ? opts : null
      if (active !== null && active !== undefined && typeof active === 'object' && !Array.isArray(active)) {
        const since = active.since
        if (typeof since !== 'number' || !Number.isFinite(since)) return null
        // X17 ②：疑似中断 + active.through 可读 → 冻结到最后活动时刻（不随 now 走字）。
        // stale 由 staleRunningOf 判定（双时间源都静默 ≥45min），只作修正不改 timing 真值。
        if (optObj !== null && optObj.stale === true) {
          const through = active.through
          if (typeof through === 'number' && Number.isFinite(through)) {
            return settled + Math.max(0, through - since)
          }
        }
        const nowNum = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
        return settled + Math.max(0, nowNum - since)
      }
      return hasSettled ? settled : null
    }

    /**
     * 时长格式化（官方 zh formatDuration 风格）：
     *   <1 分钟 → 「Ns」→「{seconds}秒」；<1 小时 → 「{minutes}分{seconds}秒」；
     *   >=1 小时 → 「{hours}小时{minutes}分{seconds}秒」（分/秒两位补零）。
     * @param {number} ms
     * @returns {string} '' 表示不可用
     */
    function formatDuration(ms) {
      if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return ''
      const totalSeconds = Math.floor(ms / 1000)
      const seconds = totalSeconds % 60
      const totalMinutes = Math.floor(totalSeconds / 60)
      const minutes = totalMinutes % 60
      const totalHours = Math.floor(totalMinutes / 60)
      if (totalHours > 0) {
        return totalHours + '小时' + String(minutes).padStart(2, '0')
          + '分' + String(seconds).padStart(2, '0') + '秒'
      }
      if (totalMinutes > 0) {
        return totalMinutes + '分' + String(seconds).padStart(2, '0') + '秒'
      }
      return seconds + '秒'
    }

    /** 时长指标文案；不可用 → ''。X17：opts 透传 durationOf（固定 / stale 冻结修正）。 */
    function durationMetricOf(summary, now, opts) {
      const ms = durationOf(summary, now, opts)
      return ms === null ? '' : formatDuration(ms)
    }

    /** 右侧指标串：tokens · duration（都缺失 → ''）。X17：opts 透传（同上）。 */
    function agentMetricsOf(summary, now, opts) {
      const parts = [tokenMetricOf(summary), durationMetricOf(summary, now, opts)]
        .filter((value) => value !== '')
      return parts.join(' · ')
    }

    /** 模式角标文案（官方 mode.*）：一次性 / 可继续 / 外部任务 / 模式未知。 */
    function modeLabelOf(mode) {
      if (mode === 'one-shot') return '一次性'
      if (mode === 'continuable') return '可继续'
      if (mode === 'external') return '外部任务'
      return '模式未知'
    }

    /**
     * 子代理小节标题（X9 三态）。纯函数，便于测试。
     *   - 没有派遣数据 / 有运行中 / 有 in_progress 任务 → 「当前派遣」
     *   - 无运行中且批次内**所有**非 external agent 都已跑成（allCompleted）→「最近派遣（已结束）」
     *   - 只要有一个中断（不在跑但 lastTurnCompleted !== true）/ 读不到 →「最近派遣」
     *
     * X9 收紧：旧口径是「任一 agent timing 可读」就标「（已结束）」——可读只说明
     * 状态知道，不代表跑成了。官方 completedEntry 要求 lastTurnCompleted===true。
     * 因此改为 allCompleted：批次里没有中断、没有读不到，才敢说「已结束」。
     *
     * @param {boolean} anyRunning
     * @param {boolean} anyTaskInProgress
     * @param {boolean} allCompleted - 批次内所有非 external agent 均 isAgentCompleted
     * @param {boolean} noDispatch
     * @returns {string}
     */
    function agentSectionTitleOf(anyRunning, anyTaskInProgress, allCompleted, noDispatch) {
      if (noDispatch === true || anyRunning === true || anyTaskInProgress === true) return '当前派遣'
      if (allCompleted === true) return '最近派遣（已结束）'
      return '最近派遣'
    }

    /**
     * 共享任务小节标题（X9 三态）。纯函数，便于测试。
     *   - 没有派遣数据 / 有运行中 / 有 in_progress 任务 → 「共享任务」
     *   - 无运行中且批次内所有非 external agent 都已跑成 →「最近共享任务（已结束）」
     *   - 有中断 / 读不到 →「最近共享任务」
     *
     * X10：调用方在有「待领取」任务时把 anyTaskInProgress 置真（见 ProgressPanel），
     * 使标题保持「共享任务」——未领取任务是当前任务板状态，不该被降级成「最近」。
     *
     * @param {boolean} anyRunning
     * @param {boolean} anyTaskInProgress
     * @param {boolean} allCompleted - 批次内所有非 external agent 均 isAgentCompleted
     * @param {boolean} noDispatch
     * @returns {string}
     */
    function sharedSectionTitleOf(anyRunning, anyTaskInProgress, allCompleted, noDispatch) {
      if (noDispatch === true || anyRunning === true || anyTaskInProgress === true) return '共享任务'
      if (allCompleted === true) return '最近共享任务（已结束）'
      return '最近共享任务'
    }

    /**
     * 子代理小节：图标 + 名称（+ 状态后缀）；external 模式静态行（无本地子会话，不可点）。
     *
     * W9/X9：图标与后缀按四态判断（agentRowStateOf），**不是**「timing 可读即已结束」
     * （W5-P2-07：旧注释停留在 X9 收紧之前）：
     *   正在运行（timing.active 存在，非 stale）        → ▸ + 「（正在运行）」
     *   疑似中断（SR 双时间源静默）                  → ◌ + 「（疑似中断）」
     *   有 in_progress 任务（未在跑）                    → ▸ + 「（有进行中任务）」
     *   已跑成（lastTurnCompleted===true）               → ✓ + 「（已完成）」
     *   其余（中断 / 读不到 / 未知）                     → ○（无后缀，不宣称完成）
     * 台账例外（X17）：status=error/completed/ended 且有 endedAt（error 认 errorAt）优先按
     * 确切收场显示（✕ 报错 / ✓ 已完成 / ⏹ 手动中止 / ⚠ 意外中止 / ○ 已结束）
     * 标题由调用方算好的三态串传入（agentSectionTitleOf）；data-round 仍表示
     * 「当前 / 最近」的版式语义。
     * W6：本节常驻 —— agents 为空时渲染一行「当前没有派遣的子代理」。
     *
     * @param {Array} agents - 这批要展示的子代理
     * @param {Array} tasks - 这批的共享任务
     * @param {object|undefined} props - 槽位 props（跳转用 sessionId）
     * @param {string} roundMode - 'current' | 'last'
     * @param {unknown} summaries - useSessions(state => state.byId) 的返回值
     * @param {string} title - 小节标题（三态之一）
     * @param {Map<string, {status: string|undefined, endedAt: number|null, createdAt: number, errorAt?: number|null}>} [ledgerStatus] -
     *   X17：台账状态行（ledgerStatusOf）。行级用途有二：① agentRowStateOf 判
     *   「报错/已完成/已结束」确切收场；② agentMetricsOf 的 endedAt/createdAt/errorAt →
     *   台账固定时长（active 残留不再无限走字）。缺省 undefined = 台账不可读，旧行为。
     */
    function renderAgentsSection(agents, tasks, props, roundMode, summaries, title, now, rewindIds, ledgerStatus, statuses) {
      const lastRound = roundMode === 'last'
      const rows = agents.length === 0
        ? [renderEmptyRow(EMPTY_AGENTS_TEXT)]
        : agents.map((agent) => {
            const summary = (summaries !== null && summaries !== undefined
              && typeof summaries === 'object' && !Array.isArray(summaries))
              ? summaries[agent.id]
              : undefined
            const running = isRunning(summaries, agent.id, statuses) === true
            // SR：疑似中断（active 仍真 + 双时间源都静默超阈值）→ 显示「（疑似中断）」灰字，
            // 但**不**清除行、不改 timing 真值；恢复新事件后自动转回「正在运行」。
            const stale = staleRunningOf(summaries, agent.id, now, undefined, statuses) === true
            const taskStatus = agentTaskStatusOf(tasks, agent.id)
            const readable = timingReadable(summaries, agent.id) === true
            // X9：官方 completedEntry 口径 —— 跑成了（lastTurnCompleted===true）才算完成（绿 ✓）；
            // 中断 / 读不到一律灰 ○。external 由 isAgentCompleted 内部直接判 false。
            const completed = isAgentCompleted(agent.mode, running, summary) === true
            // X17：台账状态行 —— 有才参与判态与固定时长；无（undefined）→ 旧行为不回归。
            const ledger = ledgerStatus !== null && typeof ledgerStatus === 'object' && typeof ledgerStatus.get === 'function'
              ? ledgerStatus.get(agent.id)
              : undefined
            // NEW-9：孤儿判定的可读性需包含会话级 running 字段（新宿主可能无 timing）；
            // data-agent-timing-readable 属性仍用 timing 口径（W9 断言不变）。
            const statusReadable = statusReadableOf(summaries, agent.id, statuses)
            const state = agentRowStateOf(running, taskStatus, completed, stale, ledger, statusReadable)
            // RW：这一行是不是「回滚前批次」的（标记里存过、当前 catalog 已无）。
            const rewound = rewindIds instanceof Set && rewindIds.has(agent.id) === true
            // 主标签 = label || summary.title || name；副标签 = name（仅当 label 存在且与主标签不同）。
            const label = typeof agent.label === 'string' && agent.label.trim() !== '' ? agent.label.trim() : ''
            const name = typeof agent.name === 'string' && agent.name.trim() !== '' ? agent.name.trim() : agent.id
            const summaryTitle = (summary !== null && summary !== undefined
              && typeof summary === 'object' && !Array.isArray(summary)
              && typeof summary.title === 'string' && summary.title.trim() !== '')
              ? summary.title.trim()
              : ''
            const primaryLabel = label !== '' ? label : (summaryTitle !== '' ? summaryTitle : name)
            const external = agent.mode === 'external'
            // X9：图标颜色 class —— running=蓝 / done=绿 / idle=灰。external 静态行不套色。
            const iconClassName = external ? 'tp-icon' : 'tp-icon ' + state.iconClass
            const children = [
              h('span', { className: iconClassName, key: 'icon', 'aria-hidden': 'true' }, state.icon),
            ]
            if (external) {
              // external：没有本地子会话 → 维持旧静态单行（图标 + 名称 + 后缀），不显示 metrics / 模式角标。
              children.push(h('span', { className: 'tp-text', key: 'text' }, name))
              if (state.note !== '') {
                children.push(h('span', { className: 'tp-agent-note', key: 'note' }, state.note))
              }
              if (rewound) {
                children.push(h('span', { className: 'tp-agent-rewind-badge', key: 'rewind' }, REWIND_BADGE_TEXT))
              }
            } else {
              // 双行结构：主标签 / 副标签（name · 模式角标）。
              const contentChildren = [
                h('span', { className: 'tp-agent-primary', key: 'primary' }, primaryLabel),
              ]
              // 副标签仅在 label 存在时出现：name · 模式角标（无 label → 无副标签）。
              const secondaryParts = []
              if (label !== '') {
                if (name !== label) secondaryParts.push(name)
                secondaryParts.push(modeLabelOf(agent.mode))
              }
              if (secondaryParts.length > 0) {
                contentChildren.push(h('span', {
                  className: 'tp-agent-secondary',
                  key: 'secondary',
                  'data-agent-mode-label': agent.mode,
                }, secondaryParts.join(' · ')))
              }
              children.push(h('div', { className: 'tp-agent-content', key: 'content' }, contentChildren))
              // 右侧指标：tokens · duration（都缺失则不显示）。
              // X17：台账 endedAt/createdAt → 固定时长；stale → 冻结到最后活动时刻。
              // v13：errorAt → 固定到报错时刻（优先于 endedAt）。
              const metrics = agentMetricsOf(summary, now, { endedAt: ledger?.endedAt, createdAt: ledger?.createdAt, errorAt: ledger?.errorAt, stale })
              if (metrics !== '') {
                children.push(h('span', { className: 'tp-agent-metrics', key: 'metrics' }, metrics))
              }
              if (state.note !== '') {
                children.push(h('span', { className: 'tp-agent-note', key: 'note' }, state.note))
              }
              // RW：回滚前批次徽标（只加标签，不改变行状态与任务状态）。
              if (rewound) {
                children.push(h('span', { className: 'tp-agent-rewind-badge', key: 'rewind' }, REWIND_BADGE_TEXT))
              }
            }
            const rowAttrs = {
              'data-agent-id': agent.id,
              'data-agent-mode': agent.mode,
              'data-agent-task-status': taskStatus,
              'data-agent-running': running ? 'true' : 'false',
              // SR：stale=true 时行显示「（疑似中断）」；running 真值仍为 true（口径不变）。
              'data-agent-stale': stale ? 'true' : 'false',
              // X17：台账状态原值透出（测试 / 诊断钩子；有行才设，无行不出现该属性）。
              ...(ledger !== null && typeof ledger === 'object' && typeof ledger.status === 'string'
                ? { 'data-agent-ledger-status': ledger.status }
                : {}),
              // 【变更 2026-11-28 启动恢复检查】收场判词透出（审计钩子）：stopReason 有值
              // 才设该属性（无值不出现，与 data-agent-ledger-status 同一条「有值才挂」纪律）。
              ...(ledger !== null && typeof ledger === 'object' && typeof ledger.stopReason === 'string'
                ? { 'data-agent-stop-reason': ledger.stopReason }
                : {}),
              'data-agent-timing-readable': readable ? 'true' : 'false',
              'data-round': lastRound ? 'last' : 'current',
              // RW：回滚前批次（true 时行尾带「（回滚前批次）」徽标）。
              'data-agent-rewind': rewound ? 'true' : 'false',
              key: agent.id,
            }
            const pastClass = lastRound ? ' tp-agent-row-past' : ''
            // RW：回滚前批次行整体降噪（名字转次要文本色，与 past 行同色系）。
            const rewindClass = rewound ? ' tp-agent-rewind' : ''
            // SR：疑似中断不套 running 的蓝色高亮（灰字提示即可），另加 tp-agent-stale 钩子。
            const runningClass = running && stale !== true ? ' tp-agent-running' : ''
            const staleClass = stale ? ' tp-agent-stale' : ''
            if (external) {
              return h('li', {
                ...rowAttrs,
                className: 'tp-row tp-agent-row tp-agent-row-static' + pastClass + rewindClass + runningClass + staleClass,
                title: primaryLabel,
              }, children)
            }
            return h('li', {
              ...rowAttrs,
              className: 'tp-row tp-agent-row tp-agent-row-clickable' + pastClass + rewindClass + runningClass + staleClass,
            }, [
              h('button', {
                ...interactiveRowProps({
                  parentSessionId: props?.sessionId,
                  childSessionId: agent.id,
                  mode: agent.mode,
                }, primaryLabel),
                className: 'tp-agent-button',
                key: 'button',
              }, children),
            ])
          })
      return h('div', {
        className: 'tp-section tp-section-agents',
        'data-section': 'agents',
        'data-round': lastRound ? 'last' : 'current',
        key: 'agents',
      }, [
        h('div', { className: 'tp-section-head', key: 'head' }, title),
        h('ul', { className: 'tp-list tp-agent-list', key: 'list' }, rows),
      ])
    }

    /**
     * 共享任务小节：状态点 + task.id + subject + ownerName（缺失显示「(未指派)」）。
     *
     * roundMode === 'last' 时是「最近共享任务」：状态点用文字
     * ✓（completed）或 ○（仍为 pending）；当前轮保持原来的脉冲圆点。
     * W9：标题由调用方传入三态串（sharedSectionTitleOf）：
     * 「共享任务」/「最近共享任务（已结束）」/「最近共享任务」。
     *
     * X10 修法三：本节扩展为两组 ——
     *   · 进行中（现状保留）：调用方传入的 tasks（批次 agent 名下任务 + 回退
     *     in_progress），渲染完全不变；
     *   · 待领取（新增）：全板 status === 'pending' 且无 owner 的任务
     *     （unclaimedTasksOf 的结果），标题行「待领取」+ 灰 ○ 图标，
     *     折叠态最多直列 MAX_UNCLAIMED_ROWS 条，超出部分由「+N 项」按钮
     *     展开（X12：不再是死文本）—— 点击展开全部、再点收起；
     *     待领取反映的是**当前任务板**状态，不随 roundMode 降级。
     * 空状态（EMPTY_SHARED_TEXT）只在两组都空时出现：只建了任务还没人领时，
     * 用户必须在面板上看到它们（用户实测：21 个任务建了全部 pending 无人领，
     * 旧版「当前没有共享任务」让用户以为没建）。
     *
     * @param {Array} tasks - 这批共享任务
     * @param {string} roundMode - 'current' | 'last'
     * @param {string} title - 小节标题（三态之一）
     * @param {Array} [unclaimed] - 全板待领取任务（unclaimedTasksOf 的结果）
     * @param {boolean} [unclaimedExpanded] - X12：待领取组当前是否展开（组件局部状态）
     * @param {Function} [toggleUnclaimed] - X12：展开/收起切换（readUnclaimedExpanded 的 toggle）
     * @param {Map<string, {open: boolean, endedAt: number|null}>} [ledgerFacts] - X16：收工事实
     *   （settleFacts 双通道合并，taskHealthOf 事实源①；缺省 undefined = 不检测）
     * @param {Map<string, {status: string|undefined, endedAt: number|null}>} [ledgerStatus] - X16：
     *   台账状态行（ledgerStatusOf，taskHealthOf 事实源②；缺省 undefined = 不检测）
     * @param {Set<string>} [orphanIds] - NEW-8：孤儿运行集合（taskHealthOf 用）
     * @param {{now?: number, aging?: {warnMs: number|null, since: Map<string, number>}|null,
     *   endedOwnerIds?: Set<string>}} [stateCtx] - U3（Issue#2）三态判定原料：
     *   渲染时刻 now / 未认领老化事实（契约键 teamPreflightUnclaimed）/ owner 已结束集合。
     *   缺省 / 脏值 → 三态判定优雅降级（未认领照显示但不带时长、不升级超时、不标待收尾）。
     */
    function renderSharedTasksSection(tasks, roundMode, title, unclaimed, unclaimedExpanded, toggleUnclaimed, ledgerFacts, ledgerStatus, orphanIds, stateCtx) {
      const lastRound = roundMode === 'last'
      const pendingList = Array.isArray(unclaimed) ? unclaimed : []
      // U3：三态判定的上下文（所有字段都可缺失 —— sharedTaskStateOf 内部逐项降级）。
      const stateContext = stateCtx !== null && stateCtx !== undefined
        && typeof stateCtx === 'object' && !Array.isArray(stateCtx) ? stateCtx : {}
      const rows = []
      // ── 组一：进行中（现状保留；两组都空才出空状态行）──
      if (tasks.length === 0) {
        if (pendingList.length === 0) rows.push(renderEmptyRow(EMPTY_SHARED_TEXT))
      } else {
        for (const task of tasks) {
          // P2-2：诚实状态 —— 按 task.status **真实值**渲染，绝不把 completed / pending
          // 画成 in_progress（旧实现 current 轮恒 'in_progress'，批次部分活跃时让已完成/
          // 排队任务带蓝点扫光，违背「不假装在工作」）。
          // 当前轮：completed→绿点静态 / pending→空心静态 / in_progress→蓝点动画。
          // 上一轮（P3-1）：completed→✓ / pending→○ / in_progress→○（第四态灰圈，
          // 不宣称完成，行 class 用 tp-paused 抑制扫光动画）。
          const rawStatus = typeof task.status === 'string' ? task.status : 'pending'
          let status
          let rowStatusClass
          if (lastRound) {
            if (rawStatus === 'completed') { status = 'completed'; rowStatusClass = 'tp-completed' }
            else if (rawStatus === 'in_progress') { status = 'in_progress'; rowStatusClass = 'tp-paused' }
            else { status = 'pending'; rowStatusClass = 'tp-pending' }
          } else {
            if (rawStatus === 'completed') { status = 'completed'; rowStatusClass = 'tp-completed' }
            else if (rawStatus === 'in_progress') { status = 'in_progress'; rowStatusClass = 'tp-in_progress' }
            else { status = 'pending'; rowStatusClass = 'tp-pending' }
          }
          const glyph = status === 'completed' ? '✓' : '○'
          // X16：只读交叉检测 —— 任务停在 in_progress 但 owner 子代理已结束 → 行尾
          // 警示标注（死任务提示）。只加 span 与 data-task-health 属性，不改
          // data-status / data-group / 行 class，也绝不改官方任务板状态。
          const health = taskHealthOf(task, ledgerFacts, ledgerStatus, orphanIds)
          const healthAttrs = health === undefined ? {} : { 'data-task-health': health }
          // U3（Issue#2）三态：本组只会命中「待收尾」（任务仍 in_progress 但 owner 行已 ended）。
          // 只加 span / data-task-state，不改 data-status / data-group / 行 class，
          // 也绝不改官方任务板状态（提醒式，不接管）。
          const state = sharedTaskStateOf(task, stateContext)
          const stateAttrs = state === undefined ? {} : { 'data-task-state': state.state }
          const stateText = sharedTaskStateTextOf(state)
          const healthText = health === 'agent-error' ? '⚠ 子代理报错，任务未收工'
            : health === 'agent-completed' ? '⚠ 子代理已完成，任务未收工'
            : health === 'agent-ended' ? '⚠ 子代理已结束，任务未收工'
            // 【变更 2026-11-28 启动恢复检查】手动中止 / 意外中止分型文案：
            // 中断记账在案（send_interrupt）说「已中止」；缺席说「意外中止」（宿主硬停
            // / 回滚路径没有留下记账，语义上是不明异常收场，按警示色提示）。
            : health === 'agent-paused-manual' ? '⚠ 子代理已暂停（用户叫停），任务未收工'
            : health === 'agent-stale' ? '⚠ 子代理已停止，任务未收工'
            : health === 'agent-aborted-manual' ? '⚠ 子代理已中止，任务未收工'
            : health === 'agent-aborted' ? '⚠ 子代理意外中止，任务未收工'
            // 【变更 2026-11-28 C1 面板消费端】达上限 / 拒接分型文案（与 agentRowStateOf
            // 的 note 同口径说人话；owner 死于何种收场，任务就没收工）。
            : health === 'agent-max-tokens' ? '⚠ 子代理达上限未完成，任务未收工'
            : health === 'agent-refusal' ? '⚠ 子代理已拒接，任务未收工'
            : null
          rows.push(h('li', {
            className: 'tp-row tp-shared-task-row ' + rowStatusClass
              + (lastRound ? ' tp-shared-task-row-past' : ''),
            'data-task-id': task.id,
            'data-status': status,
            'data-group': 'batch',
            'data-round': lastRound ? 'last' : 'current',
            ...healthAttrs,
            ...stateAttrs,
            key: task.id,
            title: task.subject,
          }, [
            lastRound
              ? h('span', { className: 'tp-icon tp-status-icon', key: 'dot', 'aria-hidden': 'true' }, glyph)
              : h('span', { className: 'tp-dot', key: 'dot', 'aria-hidden': 'true' }),
            h('span', { className: 'tp-task-id', key: 'id' }, task.id),
            h('span', { className: 'tp-text', key: 'text' }, task.subject),
            h('span', {
              className: 'tp-owner',
              key: 'owner',
              title: task.ownerName === '' ? undefined : task.ownerName,
            }, task.ownerName === '' ? '(未指派)' : task.ownerName),
            // U3：三态标记插在 health 文案**之前** —— 既有断言把 health span 当行尾
            // （test-client 16b-33/34：children[children.length - 1] 是 ⚠ 文案），
            // 状态标记前置后，既有行尾语义与断言零变化。
            state === undefined ? null : h('span', {
              className: 'tp-task-state tp-task-state-' + state.state,
              key: 'state',
              'data-task-state': state.state,
              title: stateText,
            }, stateText),
            healthText === null ? null : h('span', {
              className: 'tp-task-health',
              key: 'health',
              title: healthText,
            }, healthText),
          ]))
        }
      }
      // ── 组二：待领取（X10 新增；X12 起超出部分可展开/收起）──
      if (pendingList.length > 0) {
        // Issue#4 提醒收件箱角标：积压（已投递未确认）> 0 才显示；达上限静默数并入提示
        // 文案（title 悬浮可查）。inbox facts 缺失（旧宿主/旧投影）→ 不显示，零回归。
        const inbox = stateContext.inbox
        const inboxBadge = inbox !== null && inbox !== undefined && inbox.backlog > 0
          ? h('span', {
              className: 'tp-task-state tp-task-state-unclaimed',
              key: 'inbox',
              'data-inbox-backlog': inbox.backlog,
              title: '提醒收件箱：' + inbox.backlog + ' 条已投递未确认'
                + (inbox.silenced > 0 ? '（' + inbox.silenced + ' 条已达重投上限，静默等待状态变化）' : ''),
            }, '提醒 ' + inbox.backlog)
          : null
        rows.push(h('li', {
          className: 'tp-row tp-group-head',
          'data-group': 'unclaimed-head',
          key: 'unclaimed-head',
        }, [
          h('span', { className: 'tp-text', key: 'text' }, '待领取'),
          inboxBadge,
        ]))
        // X12：「+N 项」从死文本改为可点击按钮 —— 折叠态只直列前
        // MAX_UNCLAIMED_ROWS 条，展开态显示全部；按钮文本随状态切换。
        const expanded = unclaimedExpanded === true
        const hidden = pendingList.length - MAX_UNCLAIMED_ROWS
        const shown = expanded || hidden <= 0 ? pendingList : pendingList.slice(0, MAX_UNCLAIMED_ROWS)
        for (const task of shown) {
          // U3（Issue#2）三态：本组只会命中「未认领 / 认领超时」——pending 无 owner 且
          // 未被 blockedBy 挡住的才算未认领；被挡住的保持旧渲染（不加标记、不催领）。
          // 时长来自 facts 契约键 teamPreflightUnclaimed；键缺失 → 只显示状态词。
          const state = sharedTaskStateOf(task, stateContext)
          const stateAttrs = state === undefined ? {} : { 'data-task-state': state.state }
          const stateText = sharedTaskStateTextOf(state)
          rows.push(h('li', {
            className: 'tp-row tp-shared-task-row tp-unclaimed',
            'data-task-id': task.id,
            'data-status': 'pending',
            'data-group': 'unclaimed',
            'data-round': 'current',
            ...stateAttrs,
            key: 'unclaimed-' + task.id,
            title: task.subject,
          }, [
            h('span', { className: 'tp-icon tp-status-icon tp-icon-idle', key: 'icon', 'aria-hidden': 'true' }, '○'),
            h('span', { className: 'tp-task-id', key: 'id' }, task.id),
            h('span', { className: 'tp-text', key: 'text' }, task.subject),
            state === undefined ? null : h('span', {
              className: 'tp-task-state tp-task-state-' + state.state,
              key: 'state',
              'data-task-state': state.state,
              title: stateText,
            }, stateText),
          ]))
        }
        // X12：按钮行（与子代理行同款原生 <button type="button">，Tab 可聚焦）。
        // 用户报告：「+6 项，我都不知道还有什么，怎么判断任务对不对」——
        // 展开后可核对全部待领取任务，再点一下收起。
        if (hidden > 0) {
          rows.push(h('li', {
            className: 'tp-row tp-fold',
            'data-group': 'unclaimed-fold',
            'data-fold': expanded ? 'false' : 'true',
            'data-hidden': String(hidden),
            key: 'unclaimed-fold',
          }, h('button', {
            type: 'button',
            tabIndex: 0,
            className: 'tp-fold-button',
            'data-unclaimed-toggle': expanded ? 'collapse' : 'expand',
            'aria-expanded': expanded ? 'true' : 'false',
            'aria-label': expanded
              ? '收起待领取列表'
              : '展开其余 ' + hidden + ' 条待领取任务',
            title: expanded ? '收起待领取列表' : '展开其余 ' + hidden + ' 条待领取任务',
            key: 'button',
            onClick: () => (typeof toggleUnclaimed === 'function' ? toggleUnclaimed() : undefined),
            onKeyDown: (event) => {
              // 与 interactiveRowProps 同款：Enter/Space 手动激活并阻止默认，
              // 避免与原生 button 的合成 click 双触发（展开后立刻被收起）。
              const key = event === null || event === undefined ? undefined : event.key
              if (key !== 'Enter' && key !== ' ' && key !== 'Spacebar') return
              try { event.preventDefault?.() } catch { /* 忽略 */ }
              if (typeof toggleUnclaimed === 'function') toggleUnclaimed()
            },
          }, h('span', { className: 'tp-text', key: 'text' }, expanded ? '收起' : '+' + hidden + ' 项'))))
        }
      }
      return h('div', {
        className: 'tp-section tp-section-shared',
        'data-section': 'shared-tasks',
        'data-round': lastRound ? 'last' : 'current',
        key: 'shared-tasks',
      }, [
        h('div', { className: 'tp-section-head', key: 'head' }, title),
        h('ul', { className: 'tp-list tp-shared-list', key: 'list' }, rows),
      ])
    }

    /**
     * 本轮计划小节：沿用 FIX7 的圆点 + 单行截断（内容与原有渲染完全一致）。
     *
     * W6：本节常驻 —— 始终带「本轮计划」标题；planRows 为空时渲染一行
     * 「当前没有任务计划」。P3-3：当列表来自上一轮粘性记忆（stale=true）时，
     * 标题追加「上轮」角标（顶部汇总条自 2026-11-26 起是子代理口径，
     * 不再挂 todo 的「上轮」标记 —— 计划自己的标记留在这里）。
     *
     * 2026-11-26：计划完成度（computeProgress 的 todos 口径）**只**在这里出现 ——
     * 作为本节的 aria 摘要（'本轮计划：N/M 完成'），逐条绿点/蓝点/待办点照旧。
     * 顶部汇总条用子代理完成度，二者互不覆盖。
     *
     * @param {Array} planRows - markStaleInProgress 的结果
     * @param {boolean} stale - 是否来自上一轮粘性记忆
     * @param {{completed: number, total: number}} [planStats] - todos 口径计划统计（仅 aria）
     */
    function renderPlanSection(planRows, stale, planStats) {
      const rows = planRows.length === 0
        ? [renderEmptyRow(EMPTY_PLAN_TEXT)]
        : planRows.map((todo, index) => {
            const status = normalizeStatus(todo.displayStatus ?? todo.status)
            return h('li', {
              className: 'tp-row tp-' + status,
              'data-status': todo.status,
              'data-display-status': status,
              key: index,
              title: todo.content,
            }, [
              h('span', { className: 'tp-dot', key: 'dot', 'aria-hidden': 'true' }),
              h('span', { className: 'tp-text', key: 'text' }, todo.content),
            ])
          })
      const list = h('ul', { className: 'tp-list', key: 'list', id: 'tp-list-body' }, rows)
      const hasPlanStats = planStats !== null && planStats !== undefined
        && typeof planStats === 'object'
        && typeof planStats.completed === 'number' && typeof planStats.total === 'number'
      return h('div', {
        className: 'tp-section tp-section-plan',
        'data-section': 'plan',
        // 计划口径的进度摘要（供读屏 / 测试核对「计划状态没丢、也没串到汇总条」）
        'data-plan-completed': hasPlanStats ? String(planStats.completed) : undefined,
        'data-plan-total': hasPlanStats ? String(planStats.total) : undefined,
        'aria-label': hasPlanStats
          ? '本轮计划：' + planStats.completed + '/' + planStats.total + ' 完成'
          : undefined,
        key: 'plan',
      }, [
        h('div', { className: 'tp-section-head', key: 'head' }, [
          '本轮计划',
          // P3-3：展开态上轮计划补「上轮」角标，与收起态 stale 角标对称（不假装本轮）。
          stale === true && planRows.length > 0
            ? h('span', {
                className: 'tp-stale-tag',
                key: 'stale',
                'data-plan-stale': 'true',
                title: '这是上一轮的计划，本轮尚未开始',
              }, '上轮')
            : null,
        ]),
        list,
      ])
    }

    /**
     * 清空粘性记忆（卸载插件时调用，避免跨会话串味）。
     *
     * A-23（批次 1）：原先只清 TODOS 前缀 —— 纪元键 `tp-confirm-epoch:<scope>` 与
     * 轮边界键 `tp-round-boundary:<scope>` **永久残留**（实测 50 会话 = 100 个残留键）。
     * localStorage 一旦写满，`storageSet` 静默失败 → **全部持久化同时失效**
     * （轮边界 + 纪元 + todos 一起），面板退化为纯内存行为。故卸载时把本插件
     * **全部自有前缀**一并清掉（仍是自有键，绝不碰其它 localStorage 键）。
     */
    function clearStickyTodos() {
      stickyByScope = new Map()
      // 缺陷二配套：卸载时把持久快照一并清掉，避免「禁用再启用看到上一次的陈旧
      // 计划」（M7 原有语义）。只清本插件自有前缀，绝不碰其它 localStorage 键。
      storageRemoveByPrefix(TODO_STORAGE_PREFIX)
      // A-23：纪元 / 轮边界键同样回收（此前只清 todos，这两类永久残留）。
      storageRemoveByPrefix(CONFIRM_EPOCH_PREFIX)
      storageRemoveByPrefix(ROUND_BOUNDARY_PREFIX)
      // BIP：批空闲切点键一并回收（同属本插件自有前缀，避免卸载后残留占位）。
      storageRemoveByPrefix(BATCH_IDLE_STORAGE_PREFIX)
      // RW：回滚高水位 + 回滚标记一并回收（本插件自有前缀，避免卸载后残留占位；
      // 注意两个前缀互不为前缀关系，必须分别清）。
      storageRemoveByPrefix(REWIND_HW_PREFIX)
      storageRemoveByPrefix(REWIND_MARK_PREFIX)
      // W5-P2-02：补齐三个漏掉的自有前缀 —— storageRemoveByPrefix 是
      // indexOf(prefix)===0，而 'tp-batch-idle-start:' / 'tp-batch-idle-diag:' 不以
      // 'tp-batch-idle:' 开头；'tp-segments:' 也不属任何已清前缀。
      // 旧实现因此永久残留，卸载重启后旧分段可能参与首帧。
      storageRemoveByPrefix(SEGMENTS_STORAGE_PREFIX)
      storageRemoveByPrefix(BATCH_IDLE_START_PREFIX)
      storageRemoveByPrefix(BATCH_IDLE_DIAG_PREFIX)
    }

    /** 清空上一轮记忆（卸载插件时调用，避免跨会话串味 / 内存常驻）。 */
    function clearLastRound() {
      clearLastRoundMemory()
    }

    /**
     * 兜底钩子：槽位运行时没注入 useProjection 时使用。
     *
     * ⚠ Rules of Hooks：它必须消耗一个 hook 槽。
     * 真实宿主的 useProjection 内部是 useSyncExternalStoreWithSelector，
     * 每次调用消耗 1 个 hook。旧实现 `() => null` 一个都不消耗，于是
     * props 从「有 useProjection」变为「无」时 hook 数下降 →
     * "Rendered fewer hooks than during the previous render"（React #310）。
     *
     * 现在优先调用 React.useSyncExternalStore（与真实钩子同类同量），
     * 极端降级（没有 uSES）时至少调一次 useState 占槽。
     */
    const useSyncExternalStoreImpl = typeof React?.useSyncExternalStore === 'function'
      ? React.useSyncExternalStore
      : undefined
    const EMPTY_SUBSCRIBE = () => () => {}
    const EMPTY_SNAPSHOT = () => null

    function useNoProjection() {
      if (useSyncExternalStoreImpl !== undefined) {
        useSyncExternalStoreImpl(EMPTY_SUBSCRIBE, EMPTY_SNAPSHOT, EMPTY_SNAPSHOT)
      } else if (useStateImpl !== undefined) {
        useStateImpl(null)
      }
      return null
    }

    /**
     * 兜底钩子：旧宿主没有官方 `useSessions` 时使用。
     *
     * ⚠ 与 useNoProjection 同理（Rules of Hooks）：它必须消耗一个 hook 槽。
     * 否则「宿主提供 useSessions ↔ 不提供」跨越一次渲染时 hook 数变化，
     * React 抛 #310（Rendered fewer hooks than during the previous render）。
     * 优先 useSyncExternalStore 占槽（与真实 useSessions 同类同量），
     * 极端降级（没有 uSES）时至少调一次 useState。
     *
     * 返回值恒 undefined → isRunning 恒 false（W7 行为，安全降级）。
     */
    function useNoSessions() {
      if (useSyncExternalStoreImpl !== undefined) {
        useSyncExternalStoreImpl(EMPTY_SUBSCRIBE, EMPTY_SNAPSHOT, EMPTY_SNAPSHOT)
      } else if (useStateImpl !== undefined) {
        useStateImpl(null)
      }
      return undefined
    }

    /**
     * NEW-11：旧宿主没有 useSessionStatus 时的占位 hook（Rules of Hooks 同款）。
     * 必须消耗一个 hook 槽：否则「宿主提供↔不提供」跨更新会报 React #310。
     * 返回值恒 undefined（回退 NEW-9 的 summary.running / timing.active 判据）。
     */
    function useNoSessionStatus() {
      if (useSyncExternalStoreImpl !== undefined) {
        useSyncExternalStoreImpl(EMPTY_SUBSCRIBE, EMPTY_SNAPSHOT, EMPTY_SNAPSHOT)
      } else if (useStateImpl !== undefined) {
        useStateImpl(null)
      }
      return undefined
    }

    /**
     * 运行时钟（对齐官方 now 传参）：返回**当前**毫秒时间戳（每次渲染都现取）。
     *
     * ── X8 事故（2026-11-24）─────────────────────────────
     * 用户实测：刚派的子代理运行中，面板显示「23.2K tok · 0 秒 · （正在运行）」，
     * 且一直卡在 0 秒。
     *
     * 根因 1（首帧）：旧实现 `useStateImpl(Date.now())` 把初值固定为**挂载时刻**；
     *   子代理 active.since 距挂载可能只有几百 ms → now - since < 1000ms →
     *   formatDuration(→0) 得「0 秒」。
     * 根因 2（不再更新）：旧实现只靠 30s 的 setInterval 写回 state；数据事件
     *   （subagentTiming fold 输出变化）虽然会触发 store 通知重渲染，但渲染期
     *   读的是 state 里的旧 now，所以**数据刷新了 now 也不动** —— 用户全程 0 秒。
     *
     * ── 官方做法（SubagentHeaderLineage）────────────────
     * 官方 CatalogRows：`useState(() => Date.now())` + 1s `setInterval`
     * 兜底 tick；activityDuration(summary, activity, now) 里 running 时
     * `end = now`（Date.now()），即**时长随每次重渲染按当前时刻重算**，
     * 而重渲染主要由 session 事件（含 subagentTiming）驱动。
     *
     * ── 修法 ───────────────────────────────────────────
     * useState 只用于「触发重渲染」：setTick 写一个递增计数（其值不参与计算）。
     * 渲染期**永远返回 Date.now()** —— 数据事件触发重渲染时，时长立刻按当前
     * 时刻重算（主刷新源）；CLOCK_TICK_MS 的轻量心跳只作无人说话时的兜底走字。
     * X9：CLOCK_TICK_MS 由 5000 收紧为 1000，对齐官方 CatalogRows 的 1s 心跳
     * （每秒走一次字）。仍只在「展开且运行中」（active=true）时启动心跳，收起 / 结束即清理。
     *
     * ── since 单位自证 ─────────────────────────────────
     * active.since 来自官方 subagentTiming 投影的 `event.time`：
     *   - dsh-session/src/types.ts：`/** Unix epoch milliseconds. *\/ time: number`
     *   - dsh-session/src/index.ts：`createAppendEvent → time: Date.now()`
     *   - dsh-subagent/src/projection.ts：`active: { since: event.time, ... }`，
     *     turn/end 里 `settledMs + max(0, event.time - active.since)`
     *   - SubagentHeaderLineage.activityDuration：running 时 `end = now = Date.now()`
     * 故 since 与 Date.now() **同量级（Unix epoch 毫秒）**，公式 `now - since` 成立；
     * 若 since 是 0 起的相对时间，官方自身的 event.time - since 也会失真。
     *
     * Rules of Hooks：useState/useEffect 的有无由模块常量决定（同一模块实例内恒定），
     * 组件内每次渲染都以固定顺序调用，不随 active 变化。
     * 旧宿主 / 无 React.useState → 直接返回 Date.now()（测试与极端降级均可用）。
     *
     * @param {boolean} active - 是否「展开且运行中」（=true 才起心跳兜底）
     * @returns {number} 当前毫秒时间戳（每次渲染现取）
     */
    const CLOCK_TICK_MS = 1000
    function useNow(active) {
      // 无 React.useState（旧宿主 / 裁剪构建 / 测试替身）→ 直接现取，绝不缓存。
      if (useStateImpl === undefined) return Date.now()
      // 只用来触发重渲染：计数值本身不参与计算，渲染期永远 return Date.now()。
      // 用函数式更新，避免把旧计数读出来再写（并发渲染下更安全）。
      const [, setTick] = useStateImpl(0)
      if (useEffectImpl !== undefined) {
        useEffectImpl(() => {
          if (active !== true) return undefined
          if (typeof setInterval !== 'function') return undefined
          // 兜底心跳：数据流是主刷新源，这里只是「没人说话时」也让它走字。
          const timer = setInterval(() => {
            try { setTick((value) => (typeof value === 'number' ? value + 1 : 1)) } catch { /* 忽略 */ }
          }, CLOCK_TICK_MS)
          return () => { try { clearInterval(timer) } catch { /* 忽略 */ } }
        }, [active])
      }
      return Date.now()
    }

    /**
     * 官方 useSessions 的取值选择器：state.byId 就是「sessionId → SessionSummary」表。
     * state 为脏值（null / 非对象）时返回 undefined —— 绝不抛错。
     */
    const SESSIONS_SELECTOR = (state) => (state === null || state === undefined ? undefined : state.byId)

    /**
     * React.useState 的模块级捕获。W5-P3-05：原先贴在本常量上方的「折叠状态 hook」
     * JSDoc 已移回它真正描述的 useExpanded 上方；resolveProjectionHook 的 JSDoc 同理归位。
     */
    const useStateImpl = typeof React?.useState === 'function' ? React.useState : undefined

    /**
     * useEffect：用于「点面板外面 / 按 Esc 就关掉浮层」。
     *
     * 2026-11-22 用户反馈（附截图）：展开进度后去点子代理模型选择器，
     * 两个浮层同时开着，进度浮层被压在下层且**不会自己关**。
     * 官方菜单都是「开一个关另一个」，所以这里补外部点击关闭。
     *
     * 测试替身可以没有 useEffect —— 缺失时退化为不注册监听。
     */
    const useEffectImpl = typeof React?.useEffect === 'function' ? React.useEffect : undefined
    const useEffectSafe = useEffectImpl === undefined
      ? (fn) => { /* 无 useEffect：不注册 */ }
      : useEffectImpl

    /**
     * useId 用于生成**唯一**的 anchor 名。
     *
     * 为什么必须唯一：CSS `anchor-name` 在同一文档内必须唯一，重名时
     * 浏览器只认第一个，第二个面板的 `position-anchor` 会锚到别人的触发器上。
     * 官方 model-selection 也是 `const id = useId()` 再拼进 anchor 名。
     */
    const useIdImpl = typeof React?.useId === 'function' ? React.useId : undefined

    function resolveExpandedHook() {
      if (useStateImpl === undefined) {
        // 无 useState：退化为常量。返回 [false, noop, noop]
        return () => [false, () => false, () => false]
      }
      return () => {
        const [expanded, setExpanded] = useStateImpl(false)
        return [
          expanded,
          () => { setExpanded((previous) => !previous); return !expanded },
          // closeExtended：供「外部点击 / Esc」使用，幂等
          () => { setExpanded(false); return false },
        ]
      }
    }

    /**
     * 读取折叠状态。返回 [expanded, toggle]。
     *
     * 注意：调用点必须在组件顶层、每次渲染都执行 —— 所以这里返回的是
     * `resolveExpandedHook()` 的结果，而不是条件调用。
     */
    /**
     * 折叠状态 hook。
     *
     * 为什么要单独抽一层：React 的 hooks 调用点必须恒定（Rules of Hooks）。
     * 如果直接写 `React.useState`，在 React 未提供 useState（极端降级）时会崩；
     * 这里做一次存在性检查，缺失时退化为"永远收起"的常量函数。
     *
     * 折叠状态是**组件局部**的（不是全局/持久化）：刷新后回到收起，
     * 因为默认收起才是用户想要的（展开会撑高头部）。
     */
    function useExpanded() {
      const useHook = resolveExpandedHook()
      return useHook()
    }

    /**
     * 「待领取」组展开状态 hook（X12）。与 useExpanded 完全同模式：
     * 存在性检查在**模块级**完成，缺失 useState 时退化为「永远折叠」的常量，
     * 组件内调用点恒定，不随数据状态变化（Rules of Hooks）。
     *
     * 展开状态是**组件局部**的（不持久化）：刷新 / 重挂载后回默认折叠
     * （与 expandedState 同模式）；「+N 项」按钮是唯一切换入口。
     */
    function resolveUnclaimedExpandedHook() {
      if (useStateImpl === undefined) {
        // 无 useState（旧宿主 / 裁剪构建 / 测试替身）：永远折叠，切换为 no-op。
        return () => [false, () => false]
      }
      return () => {
        const [expanded, setExpanded] = useStateImpl(false)
        return [
          expanded,
          () => { setExpanded((previous) => !previous); return !expanded },
        ]
      }
    }

    function useUnclaimedExpanded() {
      const useHook = resolveUnclaimedExpandedHook()
      return useHook()
    }

    /**
     * 折叠状态的**唯一**读取入口，返回 `[expanded, toggle]`。
     *
     * ⚠ 必须在组件顶层、**任何提前 return 之前**调用（Rules of Hooks）。
     * 2026-11-21 事故：早先写在 `if (stats.total === 0) return null` 之后，
     * 于是「无任务 → 不调 hook」「有任务 → 调 hook」交替出现，
     * React 抛 error #310（Rendered more hooks than during the previous render），
     * 整个会话头部崩溃、面板根本不显示。
     */
    function readExpanded(props) {
      // __forceExpanded 只给测试用：把折叠状态变成受控值，
      // 免去在 mock React 里模拟 useState 的复杂度。生产运行时该字段为 undefined。
      const forced = props?.__forceExpanded
      if (typeof forced === 'boolean') return [forced, () => !forced, () => false]
      return useExpanded()
    }

    /**
     * 「待领取」组展开状态的**唯一**读取入口，返回 [expanded, toggle]。
     *
     * X12 用户报告：「+6 项，我都不知道还有什么，我怎么去判断任务对不对
     * 和派出了什么任务。」—— 待领取组默认折叠直列 10 条，剩余部分改为
     * 可点击的展开/收起按钮。
     *
     * ⚠ Rules of Hooks：必须在组件顶层、任何提前 return 之前**无条件**调用
     * （与 readExpanded 同模式，不许写进 if）。__forceUnclaimedExpanded
     * 只给测试用：把展开状态变成受控值；生产运行时该字段为 undefined →
     * 每次渲染都走 useUnclaimedExpanded 的 useState，hook 数恒定。
     */
    function readUnclaimedExpanded(props) {
      const forced = props?.__forceUnclaimedExpanded
      if (typeof forced === 'boolean') return [forced, () => !forced]
      return useUnclaimedExpanded()
    }

    /**
     * useProjection 的存在性判断 —— **在组件外**完成（B-04 / Rules of Hooks）。
     *
     * 以前写成 `if (typeof useProjection !== 'function') return null`，位置在
     * 第一个 hook 之前。只要 useProjection 的出现/消失跨越一次渲染，
     * React 就会抛 "Rendered more/fewer hooks than during the previous render"。
     * 现在判断在模块级函数里做，组件内 `useProjection('todos')` 永远执行，
     * 缺失时由常量 useNoProjection 顶上。
     *
     * @param {object|undefined} props
     * @returns {(key: string) => unknown}
     */
    function resolveProjectionHook(props) {
      const useProjection = props === null || props === undefined ? undefined : props.useProjection
      return typeof useProjection === 'function' ? useProjection : useNoProjection
    }

    /**
     * 官方 useSessions 的存在性判断 —— 同样在**组件外**完成（Rules of Hooks）。
     *
     * 官方子代理按钮与本面板在同一个槽位（conversation.session.header.actions），
     * 槽位 props 因此也带 useSessions（官方 SubagentHeaderLineage 用法：
     *   const { useSessions } = props
     *   const summaries = useSessions(state => state.byId) ）
     * 旧宿主 / 裁剪构建没有它 → 用 useNoSessions 顶一个 hook 槽，保证 hook 数恒定。
     *
     * @param {object|undefined} props
     * @returns {(selector: (state: unknown) => unknown) => unknown}
     */
    function resolveSessionsHook(props) {
      const useSessions = props === null || props === undefined ? undefined : props.useSessions
      return typeof useSessions === 'function' ? useSessions : useNoSessions
    }

    /**
     * NEW-11：官方会话级状态钩子 useSessionStatus（dsh-client-ui-session/src/client/index.ts:72，
     * SnapshotSelectorHook<SessionStatusSnapshot>）的存在性判断。
     * 值是 Map<SessionId, SessionStatus>，SessionStatus = { running?: boolean,
     * pendingInteraction, completionUnread }（**无 error 字段**）。
     * 旧宿主 / 裁剪构建没有 → useNoSessionStatus 占槽。
     */
    function resolveSessionStatusHook(props) {
      const useSessionStatus = props === null || props === undefined ? undefined : props.useSessionStatus
      return typeof useSessionStatus === 'function' ? useSessionStatus : useNoSessionStatus
    }

    /** useSessionStatus 的选择器：官方用法 value => value（整个 Map）。 */
    const SESSION_STATUS_SELECTOR = (value) => value

    /**
     * 动画进度面板（注册到 conversation.session.header.actions，常驻）。
     *
     * 数据源是官方 `todos` 投影 —— **模型自己**的计划（不是共享任务板）。
     * `todos` 每轮清空，故用粘性记忆（见 todosOf 头注释）让面板跨轮不消失。
     *
     * 2026-11-23 用户要求「任务常驻」：三节（当前/最近派遣 / 共享任务 / 本轮计划）
     * 永远常驻（W6）—— 收起态显示「进度 … 0/0」；展开态每节都渲染标题，
     * 空节显示一行灰字空状态，不再用一句全局空状态文案整段替代。
     * 只有槽位完全没有投影钩子（旧宿主）才返回 null。
     * 粘性 / stale / paused 规则保持不变：stale 列表照常显示，只是行降级为 paused。
     *
     * W5（2026-11-23）：派遣判据改为**最新派遣批次**（官方 subagentCatalog
     * createdAt 聚类，见 batchesOf）—— 同一个批次的 agent 全部显示，
     * 不再要求它们领共享任务；调度新批次时整批替换。刷新页面后 catalog 仍在，
     * 所以首次渲染天然有内容（lastRoundByScope 只作 catalog/team 缺失时兜底）。
     * X15（2026-11-24 用户实测反馈）：展示改为「轮次累积」（displayBatchesOf）——
     * 从当前轮起点 agent 到 catalog 末尾的全部 agent（跨 120s 批次、不管是否
     * 已完成）与其全部共享任务都显示；只有主模型派出新一轮（轮起点前移）才整轮
     * 清空替换。全部结束时不再塌缩到一段，标题降级「最近派遣（已结束）」但列表不缩水。
     * 标题（W9 三态）：有运行中 / 有 in_progress 任务 / 无派遣数据 → 「当前派遣」；
     * timing 可读且无运行中 → 「最近派遣（已结束）」；timing 不可读 → 「最近派遣」。
     *
     * W8（2026-11-23）：运行状态改读**官方** subagentTiming 投影（槽位 props 的
     * useSessions → state.byId → SessionSummary.projectionValues.subagentTiming）。
     * timing.active 存在 = 该子代理正在运行 → 行图标 ▸ +「（正在运行）」、
     * 这一批标题升格为「当前派遣」/「共享任务」、收起态带「N 运行中」。
     * 旧宿主没有 useSessions → 一切退回 W7 行为（按任务状态推断，不崩）。
     *
     * W9（2026-11-23）：区分「可读 / 不可读」—— timingReadable 为真且
     * active 缺失 = 已结束 → 标题「（已结束）」+ 行 ✓；读不到 → 状态未知 ○。
     */
    // ═══════════════════════════════════════════════════════════════════════════
    // 进度面板（ProgressPanel）职责分区（W5-P2-08 结构重构，行为零变更）：
    //   1) useProgressPanelHooks        —— 全部 React hook（顺序 / 数量恒定，Rules of Hooks）
    //   2) buildProgressPanelPlanModel  —— todos / 纪元 / 批次（纯计算）
    //   3) buildProgressPanelDispatchModel —— 分段 / 诊断 / 派遣与任务归集（纯计算 + 既有持久化）
    //   4) buildProgressPanelViewState  —— 顶部统计 / 标题 / 锚点 / 计划显示（纯计算）
    //   5) renderProgressTrigger / renderProgressMenu / renderProgressPanelTree —— 纯渲染
    // 原 ProgressPanel 单函数 511 行；拆分只做等价搬移，渲染树 / hook 顺序 / 持久化时序逐字不变。
    // ═══════════════════════════════════════════════════════════════════════════

    /** ProgressPanel 的 hook 层：hook 顺序与抽取前逐字一致（Rules of Hooks）。 */
    function useProgressPanelHooks(props) {
      // ── 所有 hook 必须在任何 return 之前调用（Rules of Hooks）──
      //
      // 2026-11-21 事故：早先 useExpanded() 写在 `if (stats.total === 0) return null`
      // 之后，导致「有任务 / 无任务」切换时 hook 数量变化，
      // React 抛 error #310，会话头部整个崩溃 —— 面板根本没渲染出来。
      // 现在所有 hook 无条件按固定顺序调用。
      const useProjection = resolveProjectionHook(props)          // hook 1
      const todos = useProjection('todos')                        // 计划（主进度）
      const team = useProjection('agentTeam')                     // 共享任务（官方）
      const catalog = useProjection('subagentCatalog')            // 当前子代理（官方）
      // hook 1d（M11）：用户并发确认纪元（自定义独立 key 投影，见 lib/projection.mjs）。
      // 轮次边界主判据；读不到（旧宿主 / 重启未加载）→ null，退回 localStorage / 时间链。
      const roundEpochProjection = useProjection('subagentRoundEpoch')
      // hook 1e（P2/v11）：磁盘台账快照（宿主 epochs.jsonl + ledger.jsonl 重建，经
      // subagentLedgerSnapshot 投影送达）。两个用途：① resolveConfirmEpoch 的「磁盘」层
      // （投影 > 磁盘 > localStorage 三层）；② catalog 投影断链/为空时从台账重建派遣行
      // （displayBatchesOf 数据源双轨，行同构、不新增 UI 元素）。
      const ledgerProjection = useProjection('subagentLedgerSnapshot')
      // hook 1f（RW，2026-11-26）：官方 turnOutline 投影 —— 主会话 turn/seq 进度
      // （fold of turn/start；wire view = [{turn, seq, prompt, response}]）。
      // 宿主**没有**回滚事件（见 REWIND 段头取证），故用它的**回退**作降级信号：
      // turnOutline 是 strictly increasing by turn，变小只可能是日志/投影回退。
      // 读不到（旧宿主 / 该投影未注册）→ undefined = 无信号，回滚层整体静默。
      const turnOutlineProjection = useProjection('turnOutline')
      // hook 1g（U3 / Issue#2）：本插件自有 summary 投影 subagentTeamFacts —— 共享任务
      // facts（契约键 teamPreflightUnclaimed = 未认领老化 {warnMs, since}）。由 U1 在
      // lib/notice.mjs 定义、lib/index.js 装配；summary:true → 投影通道与摘要通道都能读。
      // 无条件调用（Rules of Hooks）：旧宿主 / 未注册 → undefined → 三态优雅降级。
      // 【变更 U3】投影调用 +1（追加在 turnOutline 之后，前序 6 个投影顺序不变）：
      //   hook 数 13 → 14（test-client 7h-1/7h-4 需随本变更 +1 / 追加末位）。
      const teamFactsProjection = useProjection('subagentTeamFacts')
      // hook 2：官方 useSessions —— 子代理运行状态（SessionSummary.subagentTiming）。
      // 必须无条件调用（Rules of Hooks）：旧宿主没有它时由 useNoSessions 占一个槽。
      const useSessions = resolveSessionsHook(props)
      const summaries = useSessions(SESSIONS_SELECTOR)
      // hook 2b（NEW-11）：官方会话级状态（api-session/status 事件推送，SnapshotSelectorHook）。
      // 旧宿主没有 → useNoSessionStatus 占槽；调用包 try/catch（可选服务一律静默降级）。
      const useSessionStatus = resolveSessionStatusHook(props)
      let statuses
      try { statuses = useSessionStatus(SESSION_STATUS_SELECTOR) } catch { statuses = undefined }
      const [expandedState, toggleExpanded, closeExpanded] = readExpanded(props)  // hook 3
      // hook 3b：X12 待领取组展开状态（「+N 项」按钮的展开/收起）。
      // 必须无条件调用（Rules of Hooks）：__forceUnclaimedExpanded 只给测试用，
      // 生产运行时恒为 undefined → 每次 render 都走 useUnclaimedExpanded 的 useState。
      const [unclaimedExpanded, toggleUnclaimedExpanded] = readUnclaimedExpanded(props)
      // hook 4：唯一 anchor 名。测试可用 __anchorId 覆盖，生产走 useId。
      const reactId = useIdImpl === undefined ? undefined : useIdImpl()
      // hook 5：运行时钟。每次渲染都返回 Date.now()（事件驱动主刷新）：subagentTiming
      // 事件变化 → store 通知 → 重渲染 → 时长 / 轮起点按当前时刻重算。展开且运行中
      // 另有 CLOCK_TICK_MS 心跳兜底走字。测试可用 props.__now 注入固定时刻。
      // 注意：本 hook 已从纯计算之后**前移**到这里（轮次重建需要 now）；它仍是无条件
      // hook（位置恒在 useId 之后、useEffectSafe 之前），Rules of Hooks 不受影响。
      // NEW-8：展开（点击进度徽标）时必须用**当前时刻**重算子代理状态（孤儿 / 疑似中断
      // 都依赖 now）。旧实现只在「展开且有在跑」时启动 CLOCK_TICK_MS 心跳，展开后
      // 若无在跑（恰恰是孤儿场景）就只能等下一次 store 事件才刷新。
      // 现在展开期间恒有心跳（每秒重算）；点击本身也会触发重渲染 →
      // useNow 返回当前 Date.now()，不会拿旧缓存。测试可用 props.__now 注入固定时刻。
      const forcedNow = props?.__now
      const now = typeof forcedNow === 'number' && Number.isFinite(forcedNow)
        ? forcedNow
        : useNow(expandedState === true)
      return { todos, team, catalog, roundEpochProjection, ledgerProjection, turnOutlineProjection,
        teamFactsProjection,
        summaries, statuses, expandedState, toggleExpanded, closeExpanded,
        unclaimedExpanded, toggleUnclaimedExpanded, reactId, now }
    }

    /** 进度面板：todos / 纪元 / 批次（纯计算，绝不抛错）。 */
    function buildProgressPanelPlanModel(props, hooks) {
      const { summaries, todos, catalog, roundEpochProjection, ledgerProjection } = hooks
      // ── 纯计算（不是 hook）：先算数据，再决定渲染 ──
      // P3-2：当前会话是否为子会话（origin === 'subagent'）。用已取到的 useSessions byId，
      // 与官方 SubagentCatalogAction 的第二判据逐字同源；读不到 → false（旧宿主照常渲染）。
      const selfSummary = (summaries !== null && summaries !== undefined
        && typeof summaries === 'object' && !Array.isArray(summaries))
        ? summaries[props?.sessionId]
        : undefined
      const isChildSession = selfSummary !== null && selfSummary !== undefined
        && typeof selfSummary === 'object' && !Array.isArray(selfSummary)
        && selfSummary.origin === 'subagent'
      // 面板作用域键（sessionId 优先）：todos 粘性 / 轮边界持久化共用一个作用域。
      const panelScopeKey = stickyKeyOf(props)
      // M11 + P2：三层合并「投影纪元（实时，宿主 view 内嵌磁盘兜底）> 磁盘纪元
      // （subagentLedgerSnapshot 快照内嵌，独立投影通道）> localStorage（重启兜底）」
      // → 生效纪元。有值则同步落盘（确认是历史事实，跨重启有效；同 M8 惯例 try/catch 静默）。
      //
      // ⚠ A-01（批次 1 · 发布阻断 · 一行换序）：此处曾误传
      //     (roundEpochProjection, ledgerEpochOf(ledgerProjection), panelScopeKey)
      //   而签名是 (projectionValue, scope, diskValue) —— 第 2/3 实参互换，后果：
      //     ① 磁盘纪元对象被当成 scope → readConfirmEpoch(对象) → 键退化成
      //        tp-confirm-epoch:__global__，**磁盘纪元层在生产路径上从未参与合并**；
      //     ② 真实 panelScopeKey 被当成 diskValue → 规整后 null → 三层恒退两层。
      //   三条调用点级断言钉住（test-client §A-01 + W1 探针 probe-A01-callsite.mjs），
      //   另有静态护栏断言校验本行实参顺序（防再次换序）。
      // A-18：退化作用域（拿不到 sessionId）下**停用纪元过滤** —— 该键跨会话共享，
      // 启用会让 A 的确认清空 B 的面板。此时纪元置 null，退回时间链 / timing 判据。
      const confirmEpoch = isDegradedScope(panelScopeKey)
        ? null
        : resolveConfirmEpoch(roundEpochProjection, panelScopeKey, ledgerEpochOf(ledgerProjection))
      const { list: todoList, stale } = todosOf(todos, panelScopeKey)
      const planRows = markStaleInProgress(todoList, stale)
      // todos 口径照算，但**只服务「本轮计划」节**（行状态 + 计划节 aria 摘要）：
      // 顶部汇总条自 2026-11-26 起改口径为子代理完成度（见 agentProgressOf）。
      const stats = computeProgress(planRows)
      // ① 派遣批次（官方 catalog.createdAt 聚类）——「当前/最近派遣」的主判据。
      // 用户实测（2026-11-23）：正在跑的子代理不一定领共享任务，旧判据
      // 「in_progress 任务 ownerId 交集」会把它整个漏掉。catalog 有 createdAt，
      // 批次可以直接算出来 —— 刷新页面后天然有内容，不依赖客户端内存。
      // X15（2026-11-24 用户实测反馈）：展示改为「轮次累积」——从当前轮起点 agent
      // 到 catalog 末尾的全部 agent（跨 120s 批次、不管是否已完成）都显示；只有
      // 主模型派出新一轮才整轮清空替换。轮起点用「结束时刻链条重建」判定，需要
      // 渲染时的 now（approxEndedAt = now - settledMs），故先取 now 再算展示批次。
      // P2/v11 数据源双轨：catalog 投影（官方，主轨）> 磁盘台账重建（从轨）。
      // catalog 读不到 / 无可用 createdAt 条目时，用磁盘台账行重建派遣列表
      // （行与 catalog 同构，走同一套 batchesOf / displayBatchesOf 管线）——
      // 投影断链（本次实测场景）/ 重启后显示天然一致，不依赖运行时内存单点。
      let batches = batchesOf(catalog)
      if (batches.length === 0) {
        const ledgerRows = ledgerAgentsOf(ledgerProjection)
        if (ledgerRows.length > 0) batches = batchesOf(ledgerRows)
      }
      return { selfSummary, isChildSession, panelScopeKey, confirmEpoch, todoList, stale, planRows, stats, batches }
    }

    /** 进度面板：分段 / 诊断 / 派遣与任务归集（纯计算 + 既有持久化时序）。 */
    function buildProgressPanelDispatchModel(props, hooks, plan) {
      const { summaries, team, catalog, ledgerProjection, turnOutlineProjection, now, statuses } = hooks
      const { selfSummary, panelScopeKey, confirmEpoch, batches } = plan
      // 缺陷一：把作用域传给 displayBatchesOf，启用轮边界持久化 + 单调钳制。
      // BIP-2/BIP-3：settle 事实**双通道**合并 ——
      //   ① ledgerSnapshot 投影（summary:false，控制帧/历史首帧通道）：{epoch, agents}；
      //   ② settleFacts 摘要投影（summary:true，与 subagentLastEvent 同一通道，实证可用）：
      //      从**本会话自己的摘要**读（父会话摘要一定在，不依赖子会话摘要是否加载）。
      // 任一通道可用即可让批空闲判据在重启后仍算出切点（用户实测：显示 9 个旧轮）。
      const settleSummaryValue = selfSummary !== null && selfSummary !== undefined
        && typeof selfSummary === 'object' && !Array.isArray(selfSummary)
        && selfSummary.projectionValues !== null && typeof selfSummary.projectionValues === 'object'
        ? selfSummary.projectionValues.subagentSettleFacts
        : undefined
      const ledgerFacts = mergeSettleFacts(
        settleFactsOf(settleSummaryValue),
        settleFactsOf(ledgerProjection),
      )
      // X16 共享任务行交叉检测：台账**状态行**（status + endedAt，区别于上面的
      // settleFacts 收工事实）。供 renderSharedTasksSection → taskHealthOf 判定
      // 「任务 in_progress 但 owner 子代理已结束」的死任务（只提示，不改任务状态）。
      const ledgerStatus = ledgerStatusOf(ledgerProjection)
      // BIP-3 诊断面包屑：把「两条通道各拿到什么形态」落 localStorage（每次变化才写，
      // 一行 ~200B）。用于下一次真实重启后确证链路（只读，不参与判断）。
      // ── RW（2026-11-26）：回滚感知（宿主无回滚事件 → 「进度回退」降级检测）──
      // 观测原料与显示同源：batches.flat()（catalog 投影或台账兜底重建的 entries）。
      // 检测在 displayBatchesOf **之前**运行：一旦坐实回滚，本次渲染的切轮就用得到
      // 回滚切点（displayBatchesOf 自己会按 scope 读同一个标记）。
      // 无信号（turnOutline 与 catalog 都读不到）→ detectRewindForScope 返回旧的
      // 粘性标记或 null，行为与既有实现一致。
      const rewindMark = detectRewindForScope(panelScopeKey, {
        turnOutline: turnOutlineProjection,
        catalog: batches.flat(),
      }, now)
      // ── 分段架构：现算分段（与 displayBatchesOf 同一口径，供显示 + 面包屑共用）──
      const segEntries = entriesOfBatches(batches)
      // 【变更 2026-11-28 orphan open run 分段修复】传 now：分段内的 open run 判态（孤儿
      // 老按 stale 收工、新 open 仍 running）与渲染时刻同源，跨天挂机不再把分段冻结在旧批。
      // NEW-13：会话级状态（useSessionStatus）一并传入分段 —— open 孤儿在
      // statuses.running===false 时立即收工，不再等 45min stale，避免后续新批全并进同一段。
      const segmentsNow = segmentsOf(ledgerFacts, segEntries, BATCH_IDLE_GAP_MS, { summaries, now, statuses })
      // 【变更 2026-11-28 按派发批次显示】mode:'latestDispatch'：当前派遣收敛为「最近一次
      // 派发的启动批 + 更早批次中仍真在跑的 agent」——上一批已收工的不再跟着当前批累积显示
      // （用户实测：deep-row-switch 到 stop-reason-resume 全部同框）。纪元（用户确认卡）
      // 仍在场时纪元优先，本模式只接管无纪元会话的展示范围。
      const dispatchedAgents = batchAgentsOf(displayBatchesOf(batches, summaries, now, panelScopeKey, { epoch: confirmEpoch, ledgerFacts, segments: segmentsNow, mode: 'latestDispatch', statuses }))
      // 诊断面包屑 v7：把「分段 + 判据中间值」一并落盘，一次渲染即可定位
      // （面板显示几个 / 分成几段 / 当前第几批 / 跑的是哪一版客户端）。字段：
      //   rev     —— 客户端构建标记（CLIENT_REV；W5-P2-06 起随构建 bump）
      //   segmentsN / curBatchN —— 分段批数 / 当前批号（= 分段最后一个 batchNo）
      //   reset   —— timingResetSuspected 是否命中（命中时现算切点改用台账）
      //   cutIdx/cutAt —— 旧链 batchIdleCutOf 的返回值（null = 切不出来；分段主路径下仅参考）
      //   factsN  —— 合并后的 settle 事实条数；seed —— 持久轮起点 id 下标
      //   settleRunLen —— 摘要通道第一条 run 的长度（2=v1 旧形态 / 3=v2 新形态）
      const diagEntries = segEntries
      const diagReset = timingResetSuspected(diagEntries, summaries, now) === true
      const diagCut = diagReset
        ? batchIdleCutOf(diagEntries, undefined, now, { ledgerFacts })
        : batchIdleCutOf(diagEntries, summaries, now, { ledgerFacts })
      const diagSeed = autoCutAllowedDiag(panelScopeKey, diagEntries, now)
      const diagStoredStart = readBatchIdleStart(panelScopeKey, now) // 自带退化作用域判定
      const diagDebug = batchIdleDebugOf(diagEntries, diagReset ? undefined : summaries, now, ledgerFacts)
      const settleRuns = settleSummaryValue !== null && settleSummaryValue !== undefined
        && typeof settleSummaryValue === 'object' && Array.isArray(settleSummaryValue.runs)
        ? settleSummaryValue.runs : null
      writeBatchIdleDiag(panelScopeKey, {
        v: 7,
        // W5-P2-06：rev 从写死的 'v7-segments' 改为构建常量；同时透出展示模式
        // （生产恒为 latestDispatch），一眼能判断面板走的是哪条路。
        rev: CLIENT_REV,
        mode: 'latestDispatch',
        segmentsN: segmentsNow.length,
        curBatchN: segmentsNow.length > 0 ? segmentsNow[segmentsNow.length - 1].batchNo : null,
        sid: panelScopeKey,
        propSid: typeof props?.sessionId === 'string' ? props.sessionId : null,
        epoch: epochTimeOf(confirmEpoch),
        n: dispatchedAgents.length,
        first: dispatchedAgents.length > 0 ? dispatchedAgents[0].name : null,
        last: dispatchedAgents.length > 0 ? dispatchedAgents[dispatchedAgents.length - 1].name : null,
        ledger: projectionTagOf(ledgerProjection),
        settle: projectionTagOf(settleSummaryValue),
        settleRunLen: settleRuns !== null && settleRuns[0] !== undefined && Array.isArray(settleRuns[0]) ? settleRuns[0].length : null,
        summaries: summaries === undefined ? 'undef' : (summaries === null ? 'null' : 'obj'),
        self: selfSummary === undefined ? 'undef' : (selfSummary === null ? 'null' : 'obj'),
        factsN: ledgerFacts.size,
        reset: diagReset,
        cutIdx: diagCut === null ? null : diagCut.index,
        cutAt: diagCut === null ? null : diagCut.idleAt,
        seed: diagSeed,
        entriesLen: diagEntries.length,
        catalogLen: Array.isArray(catalog) ? catalog.length : -1,
        seedRaw: diagStoredStart === null ? null : String(diagStoredStart.roundStartId).slice(0, 40),
        blockIdx: diagDebug.blockedIdx,
        blockWhy: diagDebug.blockedWhy,
        sumsLen: summaries !== null && typeof summaries === 'object' && !Array.isArray(summaries)
          ? Object.keys(summaries).length : -1,
      })
      // ② 当前 in_progress 共享任务：旧交集回退 +「上一轮」记忆维护用。
      const currentTasks = sharedTasksOf(team)
      // ②b X10 修法三：全板待领取任务（pending 且无 owner）——「共享任务」节的第二组。
      // 用户实测：主 agent 建了任务但没让子代理领取 → 全板 pending 无人领 →
      // 旧版只看批次名下 / in_progress，这批任务在面板上完全不可见。
      const unclaimedTasks = unclaimedTasksOf(team)
      const hasUnclaimed = unclaimedTasks.length > 0
      // ③ 旧交集判据（catalog × in_progress ownerId）：只在算不出派遣批次时兜底，
      // 保住 external / 无 createdAt 的老数据行为。
      const currentAgents = currentAgentsOf(catalog, currentTasks)
      // ④ 「上一轮」记忆只作补充：catalog / team 暂时读不到时仍能显示刚才那批。
      // 用户要求：直到新开一批并发（roundKey 变化）才替换上一轮子代理 / 共享任务。
      const lastRound = rememberRound(panelScopeKey, currentTasks, currentAgents)

      let displayAgents = []
      let displayTasks = []
      if (dispatchedAgents.length > 0) {
        // 有轮次（轮起点到末尾的全部 agent）→ 这些 agent **全部**显示
        // （不要求领任务，这是 W5 核心修复；X15 起同一轮里已完成的早拨不被抹掉）；
        // 任务取这些 agent 名下的（含 completed / pending，只排除 deleted）。
        displayAgents = dispatchedAgents
        const batchTasks = tasksOfBatch(team, dispatchedAgents)
        // 这批还没有任务 → 回退到当前 in_progress 任务（旧行为不丢）
        displayTasks = batchTasks.length > 0 ? batchTasks : currentTasks
      } else if (currentAgents.length > 0) {
        // 算不出批次（external / 老 catalog 没有 createdAt）→ 旧交集兜底
        displayAgents = currentAgents
        displayTasks = currentTasks
      } else if (currentTasks.length > 0) {
        // 只有任务、算不出 agent：保留「共享任务」一节（旧宿主 / catalog 缺失）
        displayTasks = currentTasks
      } else if (lastRound !== null && Array.isArray(lastRound.tasks) && lastRound.tasks.length > 0) {
        // 最后补充：用客户端记忆里的上一轮（按 agentTeam 里的最新状态渲染）
        displayAgents = Array.isArray(lastRound.agents) ? lastRound.agents : []
        displayTasks = resolveLastRoundTasks(lastRound.tasks, team)
      }
      // ── RW（2026-11-26）：回滚前批次行（**只增不删**）─────────────────
      // 回滚标记里存着「回滚前那一刻 catalog 里的 agent 快照」；其中当前 catalog
      // 已经没有的就是「被回滚丢掉的那条分支上的 agent」。本插件不删记录：把它们
      // 从自己的快照里补回来继续显示、加「（回滚前批次）」徽标。
      // 用户口径：agentTeam 自己会标记任务，本插件**不重复作废** —— 任务榜一行不动
      // （这里只把它们的任务并进共享任务节，绝无删除 / 改状态）。
      // 进度条口径保持「本轮」（roundAgents）：回滚前批次不计入本轮完成度，
      // 避免旧分支的未完成把当前轮百分比拉低。
      const roundAgents = displayAgents
      const roundTasks = displayTasks
      // 「仍存在」的口径 = **当前 catalog 里还有**（不是「本轮显示列表里有」）：
      // 回滚切点会把回滚点之前的行切出本轮，但它们若仍在 catalog 里就**不是**被回滚
      // 丢掉的旧分支行，不得打徽标（否则会把现存旧 agent 全标成回滚前批次）。
      const catalogIds = new Set()
      for (const entry of batches.flat()) {
        if (entry !== null && typeof entry === 'object' && typeof entry.id === 'string') catalogIds.add(entry.id)
      }
      const rewoundRows = abandonedRewindRowsOf(rewindMark, catalogIds)
      const rewindIds = new Set(rewoundRows.map((row) => row.id))
      if (rewoundRows.length > 0) {
        displayAgents = roundAgents.concat(rewoundRows)
        const rewindTasks = tasksOfBatch(team, rewoundRows)
        if (rewindTasks.length > 0) displayTasks = roundTasks.concat(rewindTasks)
      }
      return { settleSummaryValue, ledgerFacts, ledgerStatus, rewindMark, segEntries, segmentsNow,
        dispatchedAgents, currentTasks, unclaimedTasks, hasUnclaimed, currentAgents, lastRound,
        displayAgents, displayTasks, roundAgents, roundTasks, rewoundRows, rewindIds }
    }

    /** 进度面板：顶部统计 / 标题 / 锚点 / 计划显示（纯计算）。 */
    function buildProgressPanelViewState(props, hooks, plan, dispatch) {
      const { summaries, statuses, expandedState, reactId, now } = hooks
      const { stale, planRows, stats } = plan
      const { ledgerFacts, ledgerStatus, roundAgents, roundTasks, displayAgents, displayTasks,
        unclaimedTasks, hasUnclaimed, rewindIds } = dispatch
      // 标题措辞（X9 三态）：先算「能不能确定全批都跑成了」——
      // 官方 completedEntry 口径：批次内**所有**非 external agent 都满足
      // isAgentCompleted（不在跑且 lastTurnCompleted===true）才敢标注「（已结束）」。
      // 只要有一个中断（不在跑但 lastTurnCompleted !== true）或读不到 →
      // 标题保持「最近派遣」/「最近共享任务」，绝不宣称「已结束」。
      // ── 顶部进度条口径：子代理完成度（2026-11-26 用户要求）──────────
      // 数据源就是上面归集出的 displayAgents —— 与「当前/最近派遣」列表**同一批**；
      // 完成判据复用行渲染的 isAgentCompleted（绿 ✓），一个分类喂两处渲染。
      // 不许另起一套 agents 归集/完成判定（要求：同源，不可两套计算）。
      const agentStats = agentProgressOf(roundAgents, summaries, now, ledgerStatus, statuses)
      const runningIds = agentStats.runningIds
      let nonExternalCount = 0
      let allCompleted = true
      for (const agent of roundAgents) {
        if (agent.mode === 'external') continue
        nonExternalCount += 1
        // 完成判定与列表行 / 汇总条同源：completedIds 命中才算跑成了。
        if (agentStats.completedIds.has(agent.id) !== true) allCompleted = false
      }
      const anyRunning = agentStats.running > 0
      // 没有可判定的非 external agent（纯 external / 空批次）→ 不能宣称已结束。
      const allCompletedTitle = nonExternalCount > 0 && allCompleted === true
      // X16：口径收窄 —— in_progress 但 owner 已结束（taskHealthOf 非空）的**死任务**
      // 不算「进行中」，否则异常收场的任务会把标题永远撑成「当前派遣」（共享任务节
      // 不降级、进度条口径不变；死任务在行级用 ⚠ 标注提示）。
      const anyTaskInProgress = roundTasks.some((task) => task !== null && typeof task === 'object'
        && task.status === 'in_progress'
        && taskHealthOf(task, ledgerFacts, ledgerStatus, agentStats.orphanIds) === undefined)
      // RW：noDispatch 只看**本轮**（回滚前批次不算「本轮有派遣」，否则标题会升级成
      // 「当前派遣」而其实是历史行）。无回滚标记时与既有判据逐字等价。
      const noDispatch = roundAgents.length === 0 && roundTasks.length === 0
      const roundMode = noDispatch || anyRunning || anyTaskInProgress ? 'current' : 'last'
      const agentsTitle = agentSectionTitleOf(anyRunning, anyTaskInProgress, allCompletedTitle, noDispatch)
      // X10 修法三：待领取组反映**当前任务板**状态 —— 有未领任务时节标题保持
      // 「共享任务」，不随批次结束降级成「最近共享任务」（用户要看的正是这些
      // 没人领的任务）。agents 节标题不受影响（派遣是否结束仍由批次判定）。
      const sharedTitle = sharedSectionTitleOf(anyRunning, anyTaskInProgress || hasUnclaimed, allCompletedTitle, noDispatch)
      // 旧宿主兜底：槽位完全没有投影钩子时无法读任何数据，渲染空壳无意义 → null。
      const projectable = typeof props?.useProjection === 'function'

      // 全部展示，超出菜单最大高度时由 CSS overflow-y 滚动（不再显示「+N 项」）
      // 【变更 2026-11-28 任务窗口累计治理】stale（上轮粘性）列表只显示**未完成**项：
      // 根因是主模型每次 todo_write 传全部历史（本轮 todos 一换轮就归 null，粘性把
      // 最后一次整表当「上轮计划」显示）→ 面板挂 25 条已完成历史。stale 行本就只是
      // 「上次停在这里」的参考，把其中已完成的过滤掉（pending / paused / in_progress
      // 保留），全部完成时回落空状态行；fresh（本轮权威值）逐条照旧、一字不动。
      // 只过滤**显示**，不动 todosOf 的粘性缓存语义（7g-11 等既有断言不受影响）。
      const shown = stale === true ? planRows.filter((todo) => (todo.displayStatus ?? todo.status) !== 'completed') : planRows
      // W5-P3-09：计划节 aria 摘要必须与**实际显示行**同口径 —— stale 过滤后重算；
      // fresh（本轮权威值）直接用 stats（与旧行为逐字一致）。
      const planStats = stale === true ? computeProgress(shown) : stats
      // 汇总条转绿判据：**子代理**全部完成才转绿（percent 用 floor，
      // 100 当且仅当 completed === total，且 total > 0 —— 没派发过不算完成）。
      const done = agentStats.total > 0 && agentStats.completed === agentStats.total

      // 折叠状态：默认**收起**，只显示一行进度条。
      // 用户反馈：展开时 6 行任务把头部撑得很高（截图里约 120px），"看不完"。
      // 收起后只占一行，需要时点箭头展开。
      const expanded = expandedState
      // 收起态不再展示"当前任务"，故无需计算 current

      // ── U3（Issue#2）共享任务三态的两块原料（纯展示，只读）──────────
      // ① 未认领老化事实：契约键 teamPreflightUnclaimed（U1 写，经其自有 summary 投影
      //    subagentTeamFacts 送达）。主通道 useProjection('subagentTeamFacts')（hook 1g），
      //    摘要通道 selfSummary.projectionValues.subagentTeamFacts 兜底（summary:true 两路都到）。
      //    缺失 / 形状不符 → null → 面板只显示「未认领」、不带时长、不升级「认领超时」。
      // ② owner 已结束集合：与 agent 行渲染同源（isRunning / statusReadableOf / 台账确切收场），
      //    用于把「仍 in_progress 但 owner 行已 ended」的任务标成「待收尾」。
      const unclaimedAging = teamPreflightAgingOf(hooks.ledgerProjection, plan.selfSummary, hooks.teamFactsProjection)
      // Issue#4 提醒收件箱：积压数（已投递未确认）与静默数（达重投上限）来自同一条
      // subagentTeamFacts 投影（view.teamPreflightInbox）；键缺失 → null（面板不显示角标）。
      const teamInbox = inboxFactsOf(hooks.teamFactsProjection, plan.selfSummary)
      // Issue#6 B′：执行者分层 facts（teamPreflightLeadHandsOn → 面板「主模型亲做中」标注）。
      // 与 teamInbox 同一条投影（不新增 useProjection，hook 数保持 14）；键缺失 /
      // active=false → false（不渲染）——旧宿主 / 未触发时与改动前逐字同构。
      const leadHandsOn = leadHandsOnFactsOf(hooks.teamFactsProjection, plan.selfSummary) === true
      const endedOwnerIds = endedAgentIdsOf(displayAgents, hooks.summaries, hooks.statuses, ledgerStatus)

      // ── 唯一 anchor 名：触发器与浮层共用 ──────────────
      //
      // 官方模型选择器 / 子代理切换器都用这套 CSS Anchor Positioning：
      //   trigger 与 menu 共用同一个 style 对象（声明 --xxx-anchor）
      //   menu 的 CSS 写 position-anchor: var(--xxx-anchor)
      //   menu 通过 createPortal 挂到 document.body，再靠 anchor() 定位
      // 这样菜单浮在内容之上，不会把页头撑高。
      const rawAnchorId = props?.__anchorId ?? reactId ?? 'default'
      // CSS 标识符不能含 ':'（React useId 会生成 ":r1:" 这类值）
      const anchorName = '--tp-anchor-' + String(rawAnchorId).replace(/[^A-Za-z0-9_-]/g, '')
      const anchorStyle = { '--tp-anchor': anchorName }
      return { agentStats, runningIds, anyRunning, allCompletedTitle, anyTaskInProgress, noDispatch,
        roundMode, agentsTitle, sharedTitle, projectable, shown, stale, planStats, done, expanded, now,
        anchorStyle, displayAgents, displayTasks, unclaimedTasks, unclaimedExpanded: hooks.unclaimedExpanded,
        toggleUnclaimedExpanded: hooks.toggleUnclaimedExpanded, toggleExpanded: hooks.toggleExpanded,
        rewindIds, ledgerFacts, ledgerStatus, summaries, statuses, props,
        unclaimedAging, teamInbox, endedOwnerIds, leadHandsOn }
    }

    /** 进度面板：收起态触发器（纯渲染）。 */
    function renderProgressTrigger(model) {
      const { agentStats, runningIds, anyRunning, done, expanded, anchorStyle, toggleExpanded, leadHandsOn } = model
      return h('button', {
        type: 'button',
        className: 'tp-trigger',
        style: anchorStyle,
        'data-team-preflight-progress': '',
        'data-expanded': expanded ? 'true' : 'false',
        'aria-haspopup': 'dialog',
        'aria-expanded': expanded ? 'true' : 'false',
        'aria-controls': expanded ? 'tp-menu-body' : undefined,
        // 汇总条读屏文案：口径是子代理完成度（不是 todos 计划进度）。
        // NEW-6：有暂停时补「，Z 已暂停」（有运行/完成也不覆盖）。
        // W11：有报错时补「，Z 报错」（与暂停/已停止并列，不互相吞）。
        'aria-label': '子代理进度：' + agentStats.completed + '/' + agentStats.total + ' 完成'
          + (agentStats.paused > 0 ? '，' + agentStats.paused + ' 已暂停' : '')
          + (agentStats.orphanIds.size > 0 ? '，' + agentStats.orphanIds.size + ' 已停止' : '')
          + (agentStats.error > 0 ? '，' + agentStats.error + ' 报错' : '')
          // Issue#6 B′：读屏也要能区分「worker 在干活」vs「主模型在干活」。
          + (leadHandsOn ? '，主模型亲做中' : ''),
        title: expanded ? '收起任务列表' : '展开任务列表',
        onClick: (event) => {
          try { event.stopPropagation() } catch { /* 忽略 */ }
          toggleExpanded()
        },
      }, [
        h('span', { className: 'tp-title', key: 'title' }, '进度'),
        h('div', {
          className: 'tp-track',
          key: 'track',
          role: 'progressbar',
          'aria-valuenow': agentStats.percent,
          'aria-valuemin': 0,
          'aria-valuemax': 100,
          'aria-valuetext': agentStats.completed + '/' + agentStats.total + ' 完成',
        }, h('div', {
          className: done ? 'tp-fill tp-done' : 'tp-fill',
          style: { width: agentStats.percent + '%' },
        })),
        // 「N/M · P%」：N = 已完成子代理数、M = 轮内子代理总数（在跑算未完成）。
        h('span', { className: 'tp-count', key: 'count' },
          agentStats.completed + '/' + agentStats.total + ' · ' + agentStats.percent + '%'),
        // W8（可选增强）：有子代理正在运行 → 收起态直接带运行数，余光可见。
        anyRunning
          ? h('span', {
              className: 'tp-running',
              key: 'running',
              title: '正在运行的子代理数',
            }, runningIds.size + ' 运行中')
          : null,
        // NEW-6：有被用户叫停的 run → 收起态模仿运行角标显示「N 已暂停」
        // （amber 警告色）。与「N 运行中」**可并存**：混合批次里必须能看出暂停存在；
        // 两者都无 → 不渲染（收起态仍是 4 个子元素）。
        agentStats.paused > 0
          ? h('span', {
              className: 'tp-paused',
              key: 'paused',
              title: '被用户叫停的子代理数',
            }, agentStats.paused + ' 已暂停')
          : null,
        // NEW-10：孤儿/已停止（台账 open 无 end + 摘要 running=false）→ 错误色角标，
        // 用户不用点进子会话才知道「已经错误/停止」；四个角标可并存、互不吞。
        agentStats.orphanIds.size > 0
          ? h('span', {
              className: 'tp-stopped',
              key: 'stopped',
              title: '已停止（进程中断）的子代理数',
            }, agentStats.orphanIds.size + ' 已停止')
          : null,
        // W11：确切报错的子代理（行内 ✕「（报错）」）→ 收起态第四角标「N 报错」。
        // 旧实现报错 agent 不进 completed/running/paused/orphan 任何集合，收起态
        // 没有任何角标，用户只能点开才发现报错；这里与三个既有角标同排可并存。
        agentStats.error > 0
          ? h('span', {
              className: 'tp-error',
              key: 'error',
              title: '报错的子代理数',
            }, agentStats.error + ' 报错')
          : null,
        // Issue#6 B′：主模型亲做中（与「N 运行中」/「N 已暂停」/「N 已停止」同排）。
        // 只在 facts 键 active === true 时渲染；任务被领取 / 派发后服务端回 false，
        // 下一次投影发布即消失（本组件不持有任何状态）。
        leadHandsOn
          ? h('span', {
              className: 'tp-hands-on',
              key: 'hands-on',
              'data-lead-hands-on': 'true',
              title: '主模型正在亲做实现（白名单外连续写操作，板上仍有未领任务）',
            }, '主模型亲做中')
          : null,
        // 收起态**不显示**当前任务（用户反馈：「当收缩的时候可以不需要去显示当前的任务了」）。
        // 收起只保留「进度条 + 计数」，需要看详情就展开菜单。
        //
        // 2026-11-26：汇总条改为子代理口径后，这里**不再挂「上轮」角标** ——
        // 那个角标说的是「todos 计划来自上一轮」，挂在子代理完成度旁边会让人读成
        // 「子代理数据是上轮的」。计划自己的「上轮」角标保留在展开态「本轮计划」节
        // （data-plan-stale），语义与位置都对齐。
        h('span', { className: 'tp-chevron', key: 'chevron', 'aria-hidden': 'true' }, '▾'),
      ])
    }

    /** 进度面板：展开态菜单（纯渲染）。 */
    function renderProgressMenu(model) {
      const { agentStats, done, anchorStyle, displayAgents, displayTasks, props, roundMode, summaries,
        agentsTitle, now, rewindIds, ledgerStatus, statuses, sharedTitle, unclaimedTasks,
        unclaimedExpanded, toggleUnclaimedExpanded, ledgerFacts, shown, stale, planStats,
        leadHandsOn, unclaimedAging, teamInbox, endedOwnerIds } = model
      // 展开态：浮层 portal 到 body，锚定在触发器右下方。
      // 分节顺序固定：当前/最近派遣 → 共享任务 → 本轮计划。W6：三节常驻，
      // 每节独立判断 —— 有内容正常显示，空节显示标题 + 一行灰字空状态。
      const menuChildren = [
        h('div', { className: 'tp-menu-head', key: 'mhead' }, [
          h('span', { className: 'tp-menu-title', key: 'mtitle' }, '进度'),
          h('div', {
            className: 'tp-track',
            key: 'mtrack',
            role: 'progressbar',
            'aria-valuenow': agentStats.percent,
            'aria-valuemin': 0,
            'aria-valuemax': 100,
            'aria-valuetext': agentStats.completed + '/' + agentStats.total + ' 完成',
          }, h('div', {
            className: done ? 'tp-fill tp-done' : 'tp-fill',
            style: { width: agentStats.percent + '%' },
          })),
          h('span', { className: 'tp-menu-count', key: 'mcount' },
            agentStats.completed + '/' + agentStats.total + ' · ' + agentStats.percent + '%'),
          // Issue#6 B′：展开菜单 head 与收起态角标同源（同一 facts 键，同一判定），
          // 用户展开后也能一眼看出「现在是主模型在干活，不是 worker」。
          leadHandsOn
            ? h('span', {
                className: 'tp-hands-on',
                key: 'mhands-on',
                'data-lead-hands-on': 'true',
                title: '主模型正在亲做实现（白名单外连续写操作，板上仍有未领任务）',
              }, '主模型亲做中')
            : null,
        ]),
      ]
      menuChildren.push(renderAgentsSection(displayAgents, displayTasks, props, roundMode, summaries, agentsTitle, now, rewindIds, ledgerStatus, statuses))
      // U3（Issue#2）：三态判定原料随渲染下传（now / 未认领老化 facts / owner 已结束集合）。
      menuChildren.push(renderSharedTasksSection(displayTasks, roundMode, sharedTitle, unclaimedTasks,
        unclaimedExpanded === true, toggleUnclaimedExpanded, ledgerFacts, ledgerStatus, agentStats.orphanIds,
        { now, aging: unclaimedAging, inbox: teamInbox, endedOwnerIds }))
      // todos 口径只服务计划节：把计划统计传下去做 aria 摘要（不进入顶部汇总条）。
      menuChildren.push(renderPlanSection(shown, stale, planStats))
      return h('div', {
        className: 'tp-menu',
        id: 'tp-menu-body',
        style: anchorStyle,
        role: 'dialog',
        'tabIndex': -1,
        'aria-label': '任务进度',
        'data-team-preflight-progress': '',
        'data-expanded': 'true',
      }, menuChildren)
    }

    /** 进度面板：根节点 / 收起态与 portal 分支（纯渲染）。 */
    function renderProgressPanelTree(model) {
      const trigger = renderProgressTrigger(model)
      // 收起 / 无法使用 portal → 只渲染触发器，不撑高页头
      if (!model.expanded || createPortal === undefined) {
        return h('div', {
          className: 'tp-root',
          'data-team-preflight-progress': '',
          'data-expanded': 'false',
        }, trigger)
      }
      return h('div', {
        className: 'tp-root',
        'data-team-preflight-progress': '',
        'data-expanded': 'true',
      }, [
        trigger,
        createPortal(renderProgressMenu(model), document.body),
      ])
    }

    /** 常驻动画进度面板：hook 层 → 纯计算模型 → 纯渲染。 */
    function ProgressPanel(props) {
      ensureStyle()
      const hooks = useProgressPanelHooks(props)
      const plan = buildProgressPanelPlanModel(props, hooks)
      const dispatch = buildProgressPanelDispatchModel(props, hooks, plan)
      const model = buildProgressPanelViewState(props, hooks, plan, dispatch)
      // hook 6：浮层打开且面板仍挂载时挂「外部点击 / Esc」监听，关闭/卸载即清理。
      // （W5-P3-05：旧注释误标 hook 4，hook 4 是上方的 anchor 名；本处为 hook 6。）
      // 必须在提前 return 之前无条件调用（Rules of Hooks）。
      //
      // 为什么用 pointerdown 而不是 click：
      //   click 要等 mouseup，若用户在别处按下拖拽，浮层会先跟着动一段。
      //   capture 阶段监听可以抢在其他菜单的 onClick 之前关掉本浮层。
      // 为什么用 closest 而不是 ref：
      //   浮层是 createPortal 到 body 的，触发器与浮层都用
      //   data-team-preflight-progress 标记，closest 一次覆盖两者，
      //   且不需要 useRef（测试替身里没有 ref）。
      const { expandedState, closeExpanded } = hooks
      const projectable = model.projectable
      useEffectSafe(() => {
        // 旧宿主（无投影钩子）整个面板返回 null：先复位展开态，再确保不注册监听。
        if (projectable !== true) {
          if (expandedState === true) closeExpanded()
          return undefined
        }
        if (expandedState !== true) return undefined
        if (typeof document === 'undefined') return undefined
        const isInside = (target) => target !== null && target !== undefined
          && typeof target.closest === 'function'
          && target.closest('[data-team-preflight-progress]') !== null
        const onPointerDown = (event) => {
          const target = event === null || event === undefined ? null : event.target
          if (isInside(target)) return
          closeExpanded()
        }
        const onKeyDown = (event) => {
          if (event !== null && event !== undefined && event.key === 'Escape') closeExpanded()
        }
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown, true)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown, true)
        }
      }, [expandedState, projectable])
      // 早退现在在**所有 hook 之后** —— 合法。
      // 只拦「槽位没给投影钩子」的旧宿主；只要钩子在，任何数据状态都渲染常驻面板。
      if (projectable !== true) return null
      // P3-2：子会话头部不渲染本面板 —— 与官方 SubagentCatalogAction 对子会话 return null
      // 一致（子会话的入口在 lineage 槽，不在此常驻动作区）。判据用官方同款
      // useSessions(state => state.byId[props.sessionId]?.origin === 'subagent')。
      // 位置在全部 hook 之后（合法早退）；旧宿主 summaries 缺失 → false，照常渲染。
      if (plan.isChildSession === true) return null
      return renderProgressPanelTree(model)
    }

    return {
      // 只需要 slots 服务；不依赖 locale（文案直接中文，避免多语言文件维护成本）
      inject: ['slots'],
      apply(ctx) {
        // 常驻槽位：会话头部动作区。官方槽位目录声明 kind:'list' / scope:'session'，
        // 按 order 升序渲染。官方子代理按钮 10、01-route-badge 11 → 本面板 12。
        //
        // 不再用 conversation.session.header.actions.subagent.footer：
        // 那个槽位只在子代理下拉菜单展开时渲染（B-01/E-01）。
        ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
          name: 'conversation.session.header.actions',
          id: 'team-preflight.progress',
          order: 12,
        }, ProgressPanel))

        // 点击「当前子代理」跳转到子代理会话（官方 catalogActions.openChild 同款）。
        //
        // 通道 1：直连兜底 —— 某些宿主把 UiWorkspaceService 直接挂在 ctx 上。
        // Cordis 对「未 inject 的属性」访问是同步抛错的（Proxy get 陷阱），
        // 所以整段包 try/catch：直连不成立就安静走通道 2。
        try {
          if (typeof ctx.uiWorkspace?.openSession === 'function') {
            openSessionImpl = (address) => {
              try { ctx.uiWorkspace?.openSession?.(address) } catch { /* 宿主服务抛错：不崩 */ }
            }
          }
        } catch { /* 旧宿主 / Cordis 未注入：忽略 */ }

        // 通道 2：Cordis 可选注入 —— 这是标准宿主真正能拿到服务的地方。
        // 关键：不能写进模块 inject 数组（旧宿主会整个插件起不来），必须用
        // ctx.inject(['uiWorkspace'], ...) 晚绑定；服务缺失时回调不会执行。
        try {
          if (typeof ctx.inject === 'function') {
            ctx.inject(['uiWorkspace'], (scope) => {
              const svc = scope ?? ctx
              let workspace
              try { workspace = svc.uiWorkspace } catch { workspace = undefined }
              if (workspace === undefined && typeof svc.get === 'function') {
                try { workspace = svc.get('uiWorkspace') } catch { workspace = undefined }
              }
              if (bindOpenSession(workspace) !== true) return undefined
              return () => { openSessionImpl = null }
            })
          }
        } catch { /* 宿主不支持可选注入：保持直连结果或 null */ }

        // 卸载时清理本插件注入的 <style>（B-03：禁用插件后不该残留）。
        // 宿主没有 effect 服务时跳过（不影响面板本身）。
        // W5-P3-08：可选服务一律静默降级（硬约束 4）—— effect 服务存在但抛错时
        // 不得让 apply 中断（否则样式清理 / 记忆清理都不注册）。
        try {
          if (typeof ctx.effect === 'function') {
            ctx.effect(() => () => {
              removeStyle()
              // 粘性 todo 记忆也要清 —— 否则禁用插件再启用会看到上一次的陈旧计划。
              clearStickyTodos()
              // 上一轮子代理 / 共享任务记忆同样清空（用户要求：卸载后不留上一轮）。
              clearLastRoundMemory()
            }, 'team-preflight: progress style')
          }
        } catch { /* 宿主 effect 服务抛错：跳过卸载清理，不影响面板 */ }
      },
      // 导出内部函数供测试使用（生产运行时不会读它）
      __test: {
        // W5-P3-03：以下 8 个函数生产路径 0 调用，仅 __test / 历史兼容存在：
        // lastRoundOf / lastRoundScopeCount / agentIconOf / agentNoteOf / latestBatchOf /
        // batchIdleOf / batchIdleStartIndexOf / clearLastRound。
        // 新代码不要调用；后续批次收敛到测试专用导出。
        computeProgress,
        agentProgressOf,
        normalizeStatus,
        todosOf,
        markStaleInProgress,
        clearStickyTodos,
        stickyKeyOf,
        sharedTasksOf,
        unclaimedTasksOf,
        MAX_UNCLAIMED_ROWS,
        currentAgentsOf,
        batchesOf,
        latestBatchOf,
        displayBatchesOf,
        unionRunningLatest,
        roundStartIndexOf,
        timingResetSuspected,
        clampRoundStartIndexOf,
        readRoundBoundary,
        parseRoundBoundary,
        writeRoundBoundary,
        roundBoundaryKeyOf,
        indexOfEntryId,
        ROUND_BOUNDARY_PREFIX,
        ROUND_BOUNDARY_TTL_MS,
        TODO_STORAGE_PREFIX,
        CONFIRM_EPOCH_PREFIX,
        confirmEpochKeyOf,
        parseConfirmEpoch,
        readConfirmEpoch,
        writeConfirmEpoch,
        resolveConfirmEpoch,
        normalizeLedgerSnapshot,
        ledgerAgentsOf,
        ledgerEpochOf,
        ledgerSettleFactsOf,
        settleFactsOf,
        mergeSettleFacts,
        ledgerFactOf,
        ledgerStatusOf,
        ledgerCompletedOf,
        ledgerPausedOf,
        taskHealthOf,
        // U3（Issue#2）共享任务三态：契约键读取 / 三态判定 / 文案 / owner 已结束集合
        teamPreflightAgingOf,
        normalizeUnclaimedAging,
        sharedTaskStateOf,
        sharedTaskStateTextOf,
        endedAgentIdsOf,
        TEAM_PREFLIGHT_UNCLAIMED_KEY,
        TEAM_FACTS_PROJECTION_KEY,
        // W8：面板不再渲染模型档小字；facts 读取器/格式化/契约键保留为契约对齐与 __test 诊断面
        TEAM_PREFLIGHT_SPAWN_ROUTES_KEY,
        spawnRoutesFactsOf,
        formatSpawnRouteFact,
        TASK_STATE_UNCLAIMED,
        TASK_STATE_OVERDUE,
        TASK_STATE_AWAITING_CLOSE,
        settleFactFromLedger,
        projectionTagOf,
        autoCutAllowedDiag,
        writeBatchIdleDiag,
        BATCH_IDLE_DIAG_PREFIX,
        BATCH_IDLE_START_PREFIX,
        batchIdleStartKeyOf,
        parseBatchIdleStart,
        readBatchIdleStart,
        writeBatchIdleStart,
        epochTimeOf,
        roundStartByEpoch,
        firstRunningIndexOf,
        lastEventOf,
        storageGet,
        storageSet,
        normalizeTodoList,
        batchAgentsOf,
        tasksOfBatch,
        agentTaskStatusOf,
        agentIconOf,
        isRunning,
        runningSourceOf,
        statusReadableOf,
        staleRunningOf,
        settleFactOf,
        batchIdleOf,
        batchIdleStartIndexOf,
        batchIdleCutOf,
        batchIdleDebugOf,
        batchIdleSeedIndexOf,
        batchIdleSeedStartIndexOf,
        entriesOfBatches,
        segmentsOf,
        segmentCutIndexOf,
        segmentsKeyOf,
        normalizeSegments,
        readSegments,
        writeSegments,
        SEGMENTS_STORAGE_PREFIX,
        SEGMENTS_STORAGE_TTL_MS,
        BATCH_IDLE_STORAGE_PREFIX,
        BATCH_IDLE_STORAGE_TTL_MS,
        REWIND_HW_PREFIX,
        REWIND_MARK_PREFIX,
        REWIND_TTL_MS,
        REWIND_ROWS_CAP,
        REWIND_CONFIRM_MS,
        REWIND_BADGE_TEXT,
        rewindHighWaterKeyOf,
        rewindMarkKeyOf,
        turnProgressOf,
        rewindObservationOf,
        normalizeRewindRow,
        normalizeRewindHighWater,
        parseRewindHighWater,
        readRewindHighWater,
        writeRewindHighWater,
        normalizeRewindMark,
        parseRewindMark,
        readRewindMark,
        writeRewindMark,
        rewindRegressedOf,
        rewindCutIndexOf,
        abandonedRewindRowsOf,
        detectRewindForScope,
        batchIdleKeyOf,
        normalizeBatchIdleCut,
        parseBatchIdleCut,
        readBatchIdleCut,
        writeBatchIdleCut,
        timingReadable,
        isAgentCompleted,
        agentRowStateOf,
        agentNoteOf,
        tokenTotalOf,
        formatTokens,
        tokenMetricOf,
        durationOf,
        formatDuration,
        durationMetricOf,
        agentMetricsOf,
        modeLabelOf,
        useNow,
        CLOCK_TICK_MS,
        agentSectionTitleOf,
        sharedSectionTitleOf,
        resolveSessionsHook,
        resolveSessionStatusHook,
        SESSION_STATUS_SELECTOR,
        sessionStatusOf,
        sessionStatusRunningOf,
        SESSIONS_SELECTOR,
        BATCH_GAP_MS,
        CHAIN_GAP_MS,
        BATCH_IDLE_GAP_MS,
        STALE_RUNNING_MS,
        roundKeyOf,
        rememberRound,
        lastRoundOf,
        lastRoundScopeCount,
        resolveLastRoundTasks,
        clearLastRound,
        clearLastRoundMemory,
        MAX_ROUND_SCOPES,
        requestOpenSession,
        bindOpenSession,
        interactiveRowProps,
        resolveProjectionHook,
        ensureStyle,
        removeStyle,
        STYLE_ID,
        PLUGIN_ID,
        CLIENT_REV,
        EMPTY_AGENTS_TEXT,
        EMPTY_SHARED_TEXT,
        EMPTY_PLAN_TEXT,
      },
    }
    }

    // ═════════════════════════════════════════════════════════════════
    // ── 装配：两个 section 各执行一次（等价于宿主原先分别调用两个 factory）──
    //   模块级常量 / DICTIONARIES / provider 注册表（window.__DSH_SUBAGENT_ROUTE_BADGE__）
    //   都在这里建立；apply 只做服务装配 + 槽位注册。
    // ═════════════════════════════════════════════════════════════════
    const badge = badgeSection(require)
    const panel = panelSection(require)

    return {
      // 必需服务取两侧并集：徽标要 slots + locale，面板只要 slots。
      // 可选服务（configForms / modelDirectories / uiWorkspace）一律不写进来。
      inject: ['slots', 'locale'],
      apply(ctx) {
        // 注册顺序与 order 一致：先徽标（order 11），后面板（order 12）。
        // 各自 try/catch —— 合并后是同一个 apply，一侧服务异常不得阻断另一侧
        // （硬约束 4：可选服务一律静默降级；02 原 apply 已对每个可选服务如此处理，
        //   这里把「同一 apply 里两块互不牵连」也纳入同一条纪律）。
        try { badge.apply(ctx) } catch { /* 徽标区装配失败：不影响面板区 */ }
        try { panel.apply(ctx) } catch { /* 面板区装配失败：不影响徽标区 */ }
      },
      // 面板区 __test 原样展开（02 的 173 个键一个不少、名值不变；顶层 174 键含 __badge）。
      __test: {
        ...panel.__test,
        // 【M2 新增】徽标区内部接缝：01 原本没有 __test，合并后把它的插件对象
        // （inject / apply）挂在这里，供徽标套件迁移时定位；不改动 02 的既有键。
        __badge: badge,
      },
    }
  },
})
