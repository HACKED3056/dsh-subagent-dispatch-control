/**
 * 【63-合并 M3 迁移】徽标区逻辑测试（无浏览器）：读合并包 client.js，只跑徽标半的契约。
 *
 * 最小 React 替身 + 最小 __ModuleLoader__ 替身 + 最小 cordis ctx 替身，
 * 验证可脱离 GUI 验证的契约：
 *   [1] 模块加载与导出结构（id / inject / apply / 槽位 / 字典 / 扩展点）
 *   [2] 扩展点注册表校验
 *   [3] 白名单读取（官方 { enabled, allowedModels } 结构假设）
 *   [4] 路由合法性与徽标语义（绿/红、会话冻结策略、白名单外）
 *   [5] effort 组装（与 provider+model 同时、非法值降级、写 Host）
 *   [6] localStorage 持久化、脏数据、旧格式迁移
 *   [7] 错误路径（服务缺失 / 晚到 / 目录未加载 / primitives 缺失 / 无 react-dom）
 *   [8] 监听器与定时器清理
 *   [9] 安全面（不 select 主模型、无 innerHTML、无 eval）
 *   [10] 已修复缺陷回归（P1-1 / P1-2 / P1-3）与仍存缺陷
 *   [11] 官方模型名显示（nameIndex → 徽标主行 / 菜单两行样式）
 *   [12] tone 判据：会话授权优先
 *   [13] 选择桥接启动对账（P2-4）与 effort 纠正写
 *   [14] /tier 命令 → 徽标采纳（Host sessions 表 → 本地选择）
 *   [15] /tier 档位绑定 → 菜单展示（deepProvider/deepModel/deepEffort）
 *   [16] 深度思考模型二级菜单（deepModels）+ writeDeepBinding
 *   [17] 本轮修复回归（W1-F-01/02/03/09/10/11/12/25 负向用例）
 *   [18] NEW-12 触发器前缀一致性（手动选择态补「子代理模型:」前缀）
 *
 * 编号说明（2026-11-28 审计 W1-F-21 / W7-016）：本节列表此前只写到 [9]，
 * 「选择桥接启动对账」与「官方模型名显示」都编成 [11]（重复节号），
 * 且 [14] 的标题仍写「只读展示」而代码早已可点击切换。现按实际顺序
 * 重排为 [1]-[17]（[6b] 作为 [6] 的子节保留）。
 *
 * 已知缺陷用「现状」断言钉住（标注 P0/P1/P2/P3），修复后应翻转。
 * P1-1 / P1-2 / P1-3 已于 2026-11-22 修复：对应断言已翻转为「正确行为」的回归，
 * 见 [4]（无策略时仅「显式选择 == 父路由」可用）、[3]/[10]（enabled=false）、[10]（mutate 拒绝/抛错）。
 * 2026-11-28 修复批（W1-F-01/02/04/05/08/09/12/25、W7-011）的断言翻转与新增
 * 负向用例见 [3]（按条容错）、[8]（目录解绑）、[10]（react-dom 降级 / storage 监听）、
 * [16]（deep 写入返回值）、[17]（本轮全部回归）。
 * 运行：node test/test-badge-client.mjs（包根目录）
 */
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')

let pass = 0
let fail = 0
const failedLabels = []
function check(label, actual, expected) {
  try {
    assert.deepEqual(actual, expected)
    pass += 1
    console.log('  ok  ' + label)
  } catch {
    fail += 1
    failedLabels.push(label)
    console.log('  FAIL ' + label)
    console.log('       actual: ' + JSON.stringify(actual))
    console.log('       expect: ' + JSON.stringify(expected))
  }
}
function ok(label, value) { check(label, Boolean(value), true) }

// ════════════════════════════════════════════════════════════════
// 最小 React 替身
//
// 关键：hook 槽位必须**按组件实例分桶**。client.js 里有两层组件
// （SubagentRouteBadge 外壳 + RouteBadge 主体），共用一套全局槽位会把
// 两者的 useState 串在一起，导致 props 错位、菜单永远打不开。
// ════════════════════════════════════════════════════════════════
const instances = new Map()
let activeKey = null
let renderCount = 0

function bucket(key) {
  if (!instances.has(key)) {
    instances.set(key, { hooks: [], cursor: 0, effects: [], layout: [], committed: [], committedLayout: [], unsubscribes: [], dirty: false })
  }
  return instances.get(key)
}
function resetInstance(key) {
  const b = bucket(key)
  b.cursor = 0
  b.effects = []
  b.layout = []
  b.dirty = false
  return b
}

const element = (type, props, ...children) => ({
  type,
  props: props ?? {},
  children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false),
})
const React = {
  createElement: element,
  useState(initial) {
    const b = bucket(activeKey)
    const index = b.cursor++
    if (b.hooks[index] === undefined) {
      b.hooks[index] = { value: typeof initial === 'function' ? initial() : initial }
    }
    const slot = b.hooks[index]
    return [slot.value, (next) => {
      slot.value = typeof next === 'function' ? next(slot.value) : next
      b.dirty = true
    }]
  },
  useRef(initial) {
    const b = bucket(activeKey)
    const index = b.cursor++
    if (b.hooks[index] === undefined) b.hooks[index] = { value: { current: initial } }
    return b.hooks[index].value
  },
  useEffect(fn, deps) { bucket(activeKey).effects.push({ fn, deps }) },
  useLayoutEffect(fn, deps) { bucket(activeKey).layout.push({ fn, deps }) },
  useSyncExternalStore(subscribe, getSnapshot) {
    const b = bucket(activeKey)
    b.cursor += 1
    b.subscriptions = b.subscriptions ?? []
    const storeIndex = b.subscriptions.length
    b.subscriptions.push(getSnapshot)
    b.storeNotifications = b.storeNotifications ?? []
    if (b.storeNotifications[storeIndex] === undefined) b.storeNotifications[storeIndex] = 0
    // 传入真实监听器（而非 no-op）：用于观测「store 的 notify 是否真正触达
    // 已挂载订阅」。P2-1 的「晚到 notify 必达」回归靠它，不再被 rerenderAll 掩盖。
    const unsubscribe = subscribe(() => { b.storeNotifications[storeIndex] += 1 })
    if (typeof unsubscribe === 'function') b.unsubscribes.push(unsubscribe)
    return getSnapshot()
  },
}
const createPortal = (node) => ({ type: '__PORTAL__', props: {}, children: [node] })

// 官方 primitives 是纯展示组件；字符串标签替代不影响被验证逻辑。
const primitivesStub = {
  MenuSurface: 'div',
  MenuGroup: 'div',
  IconCheckOutlineRegular: 'span',
  IconChevronDownOutlineRegular: 'span',
  IconChevronRightOutlineRegular: 'span',
}

// ── 最小浏览器环境 ──
class FakeElement {
  constructor() {
    this.containsResult = false
    this.rect = { top: 10, bottom: 38, left: 20, width: 120 }
  }
  getBoundingClientRect() { return this.rect }
  contains() { return this.containsResult }
  closest() { return null }
}
globalThis.Element = FakeElement
const documentListeners = []
globalThis.document = {
  body: { tag: 'body' },
  addEventListener(type) { documentListeners.push(type) },
  removeEventListener(type) {
    const at = documentListeners.indexOf(type)
    if (at >= 0) documentListeners.splice(at, 1)
  },
}

// ── 假定时器：手动 tick / 手动推进时间，便于断言清理 ──
//
// client.js 的写入重试有两类定时器：
//   - setInterval：每 100ms 一次的重试 tick（tickIntervals 逐 tick 触发）
//   - setTimeout：单次宿主写入的超时（3000ms，writeWithTimeout）
// 两者都要接管，否则「挂死 mutate + 超时」测试会真的等 3 秒，
// 且未清掉的 timeout 会拖住 Node 进程（正是缺陷 1 要防的问题）。
const fakeTimers = {
  intervals: new Map(),
  timeouts: new Map(), // id -> { fn, at }
  nextId: 1,
  created: 0,
  cleared: 0, // 仅统计 clearInterval，保持既有断言语义
  timeoutsCleared: 0,
  now: 0,
}
globalThis.setInterval = (fn) => {
  const id = fakeTimers.nextId++
  fakeTimers.intervals.set(id, fn)
  fakeTimers.created += 1
  return id
}
globalThis.clearInterval = (id) => {
  if (fakeTimers.intervals.delete(id)) fakeTimers.cleared += 1
}
globalThis.setTimeout = (fn, ms = 0, ...args) => {
  const id = fakeTimers.nextId++
  fakeTimers.timeouts.set(id, { fn: () => fn(...args), at: fakeTimers.now + ms })
  fakeTimers.created += 1
  return id
}
globalThis.clearTimeout = (id) => {
  if (fakeTimers.timeouts.delete(id)) fakeTimers.timeoutsCleared += 1
}
function resetTimers() {
  fakeTimers.intervals.clear()
  fakeTimers.timeouts.clear()
  fakeTimers.nextId = 1
  fakeTimers.created = 0
  fakeTimers.cleared = 0
  fakeTimers.timeoutsCleared = 0
  fakeTimers.now = 0
}
// FIX15-1：重试总预算用 Date.now() 计时。绝大多数用例保持真实 Date.now
// （否则既有的「30 次超时」假时钟用例会被预算提前截断）；只有专门验证
// 「Host 挂死 3s 预算」的用例把假时间同时映射到 Date.now。
const realDateNow = Date.now
function useFakeDateNow() { Date.now = () => fakeTimers.now }
function restoreRealDateNow() { Date.now = realDateNow }
// P1-3 修复后 Host 写入是 async 的：重试定时器在 microtask 里才创建/清理。
// 断言定时器状态前必须先把 microtask 队列跑空，否则看到的是旧状态。
async function settle() {
  for (let n = 0; n < 8; n += 1) await Promise.resolve()
}
async function tickIntervals(times = 1) {
  for (let n = 0; n < times; n += 1) {
    for (const fn of [...fakeTimers.intervals.values()]) fn()
    await settle()
  }
}
// 推进假时间，按到期顺序执行 setTimeout 回调（每次执行后跑空 microtask），
// 用于验证 writeWithTimeout 的 3000ms 单次超时。
async function advanceTime(ms) {
  fakeTimers.now += ms
  for (;;) {
    let dueId = null
    let dueEntry = null
    for (const [id, entry] of fakeTimers.timeouts) {
      if (entry.at > fakeTimers.now) continue
      if (dueEntry === null || entry.at < dueEntry.at
        || (entry.at === dueEntry.at && id < dueId)) {
        dueId = id
        dueEntry = entry
      }
    }
    if (dueEntry === null) return
    fakeTimers.timeouts.delete(dueId)
    dueEntry.fn()
    await settle()
  }
}

// ── localStorage 替身（可注入读写故障） ──
function makeStorage(seed = {}) {
  const map = new Map(Object.entries(seed))
  return {
    map,
    failRead: false,
    failWrite: false,
    getItem(key) {
      if (this.failRead) throw new Error('storage read denied')
      return map.has(key) ? map.get(key) : null
    },
    setItem(key, value) {
      if (this.failWrite) throw new Error('storage write denied')
      map.set(key, String(value))
    },
    removeItem(key) {
      if (this.failWrite) throw new Error('storage write denied')
      map.delete(key)
    },
  }
}

// ── 模块加载 ──
function loadModule(options = {}) {
  const { withPrimitives = true, withReactDom = true, storage = makeStorage() } = options
  let spec = null
  // W7-011 / P3-1：跨标签页同步需要真实的 window 事件 API 替身。
  // 早先替身没有 addEventListener，client.js 也就「合理地」不监听 storage——
  // 现在两侧都补齐：client 注册监听，测试可派发 storage 事件验证行为。
  const windowListeners = new Map()
  const fakeWindow = {
    localStorage: storage,
    innerWidth: 1280,
    __ModuleLoader__: { load(input) { spec = input } },
    addEventListener(type, listener) {
      if (!windowListeners.has(type)) windowListeners.set(type, new Set())
      windowListeners.get(type).add(listener)
    },
    removeEventListener(type, listener) {
      windowListeners.get(type)?.delete(listener)
    },
    /** 当前注册的某类 window 监听器数量（验证卸载解绑用）。 */
    listenerCount(type) {
      return windowListeners.get(type)?.size ?? 0
    },
    /** 派发一个 window 事件（模拟另一个标签页改了 localStorage）。 */
    dispatch(type, event) {
      for (const listener of [...(windowListeners.get(type) ?? [])]) {
        try { listener(event) } catch {}
      }
    },
  }
  const requireFn = (name) => {
    if (name === 'react') return React
    if (name === 'react-dom') {
      if (!withReactDom) throw new Error('react-dom not available')
      return { createPortal }
    }
    if (name === '@deepseek-ai/dsh-client-ui-primitives') {
      if (!withPrimitives) throw new Error('primitives not installed')
      return primitivesStub
    }
    throw new Error('unexpected require: ' + name)
  }
  new Function('window', source)(fakeWindow)
  const mod = spec.factory(requireFn)
  return { spec, mod, window: fakeWindow, storage }
}

// ── 渲染树工具 ──
function walk(node, visit) {
  if (node === null || node === undefined) return
  if (Array.isArray(node)) { for (const c of node) walk(c, visit); return }
  if (typeof node !== 'object') return
  visit(node)
  for (const child of node.children ?? []) walk(child, visit)
}
function findAll(node, predicate) {
  const out = []
  walk(node, (entry) => { if (predicate(entry)) out.push(entry) })
  return out
}
function optionRows(node) {
  return findAll(node, (e) => typeof e.type === 'function' && e.type.name === 'OptionRow')
}
function byTestId(node, id) {
  return findAll(node, (e) => e.props?.['data-testid'] === id)[0]
}
function texts(node) {
  const out = []
  walk(node, (e) => { for (const c of e.children ?? []) if (typeof c === 'string') out.push(c) })
  return out
}
// ── 最小 cordis ctx 替身 ──
function makeCtx(options = {}) {
  const {
    configForms, modelDirectories, injectConfigForms = true, injectModelDirectories = true,
    // W1-F-03：cordis 里 ctx.get() 与 inject 声明无关（inject 只影响回调何时执行）。
    // 早先替身把两者绑在一起，「服务存在但 inject 回调未执行」的晚到场景
    // 无法复现（ctx.get 也返回 undefined，effect 直接走缺失分支）。该开关
    // 让晚到场景可测：ctx.get 拿得到服务，但注入回调要等 deliver()。
    exposeConfigFormsToGet = false,
  } = options
  const registered = []
  const disposers = []
  const dictionaries = new Map()
  const pendingCalls = []
  const activate = (pending) => {
    if (pending.active !== undefined) return
    const scope = {}
    if (pending.deps.includes('configForms')) scope.configForms = configForms
    if (pending.deps.includes('modelDirectories')) scope.modelDirectories = modelDirectories
    pending.active = pending.callback(scope)
    disposers.push({ label: 'inject:' + pending.deps.join(','), disposer: pending.active })
  }
  const deactivate = (pending) => {
    if (pending.active === undefined) return
    const disposer = pending.active
    pending.active = undefined
    if (typeof disposer === 'function') disposer()
  }
  const ctx = {
    effect(fn, label) {
      const disposer = fn()
      const entry = { label, disposer }
      disposers.push(entry)
      return () => {
        if (typeof disposer === 'function') disposer()
        const at = disposers.indexOf(entry)
        if (at >= 0) disposers.splice(at, 1)
      }
    },
    get(name) {
      if (name === 'configForms') {
        return (injectConfigForms || exposeConfigFormsToGet) ? configForms : undefined
      }
      return undefined
    },
    locale: {
      register(namespace, dict) {
        dictionaries.set(namespace, dict)
        return () => { dictionaries.delete(namespace) }
      },
      bind(namespace) {
        return (key, params) => {
          const dict = (dictionaries.get(namespace) ?? {}).zh ?? {}
          let text = dict[key] ?? key
          for (const [name, value] of Object.entries(params ?? {})) {
            text = text.split('{' + name + '}').join(String(value))
          }
          return text
        }
      },
    },
    // 与 cordis 一致：依赖服务缺席时不调用回调，等服务到达再调用。
    inject(deps, callback) {
      const pending = { deps, callback, active: undefined }
      pendingCalls.push(pending)
      if (deps.includes('configForms') && injectConfigForms) activate(pending)
      else if (deps.includes('modelDirectories') && injectModelDirectories) activate(pending)
      else if (!deps.includes('configForms') && !deps.includes('modelDirectories')) activate(pending)
      return () => { deactivate(pending) }
    },
    slots: {
      inject(name, fn) { fn() },
      register(descriptor, component) {
        registered.push({ descriptor, component })
        return () => {}
      },
    },
  }
  // 测试用：晚到服务投递 / 销毁
  const deliver = (namespace) => {
    for (const pending of pendingCalls) {
      if (!pending.deps.includes(namespace)) continue
      if (namespace === 'configForms') activate(pending)
      if (namespace === 'modelDirectories') activate(pending)
    }
  }
  const destroy = (namespace) => {
    for (const pending of pendingCalls) {
      if (!pending.deps.includes(namespace)) continue
      deactivate(pending)
    }
  }
  return { ctx, registered, disposers, dictionaries, deliver, destroy, pendingCalls }
}

// ── 官方 configForms 替身（白名单 namespace + 桥接 namespace） ──
function makeConfigForms(options = {}) {
  const {
    allowlistValue = { enabled: true, allowedModels: [{ provider: 'magpie', model: 'auto/deepseek-flash' }] },
    allowlistStatus = 'ready', bridge = true, throwOnGet = false, mutateImpl = null,
  } = options
  const listeners = new Set()
  const mutateCalls = []
  const state = { value: allowlistValue, status: allowlistStatus }
  const allowlistScope = {
    getSnapshot() { return { status: state.status, value: state.value } },
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
  // X13：桥接表单替身升级为「真实 Host 语义」——mutate 被接受后把 ops 应用
  // 到本地 value，getSnapshot 反映最新值。这样 badge 的「读-改-写会话表」
  // 在第二次写入时能看到第一次写入的结果（与真实 Host 的 roundtrip 一致），
  // 多会话累积 / 继承删除 / 64 条上限淘汰测试才可信。
  const bridgeValue = { provider: '', model: '', effort: '', sessions: '' }
  // /tier 命令采纳测试（[14]）：桥接表单必须有真实登记的 subscribe——
  // badge 的对账 effect 靠 form.subscribe(adopt) 感知 Host 侧变化；
  // 早先的 no-op 替身永远收不到 setBridgeValue 的通知。
  const bridgeListeners = new Set()
  // W1-F-12：可注入「快照暂不可读」故障（configForms 未就绪 / 读抛错）。
  let snapshotBroken = false
  const form = {
    mutate(ops, expectedRevision) {
      mutateCalls.push({ ops, expectedRevision })
      if (mutateImpl !== null) return mutateImpl(ops, expectedRevision)
      for (const op of ops ?? []) {
        if (op?.op === 'set' && Array.isArray(op.path) && op.path.length === 1) {
          bridgeValue[op.path[0]] = op.value
        }
      }
      return Promise.resolve(true)
    },
    getSnapshot() {
      if (snapshotBroken) throw new Error('bridge snapshot unavailable')
      return { status: 'ready', value: bridgeValue }
    },
    subscribe(listener) {
      bridgeListeners.add(listener)
      return () => { bridgeListeners.delete(listener) }
    },
  }
  const service = {
    get(namespace) {
      if (throwOnGet) throw new Error('configForms.get denied')
      if (namespace === 'subagent-model-selection-settings') return allowlistScope
      if (namespace === 'subagent-route-badge') return bridge ? form : undefined
      return undefined
    },
  }
  return {
    service, allowlistScope, form, mutateCalls,
    setValue(next, status = 'ready') {
      state.value = next
      state.status = status
      for (const listener of listeners) listener()
    },
    listenerCount: () => listeners.size,
    /** W1-F-12：让桥接表单 getSnapshot 抛错（模拟快照暂不可读）。 */
    setSnapshotBroken(next) { snapshotBroken = Boolean(next) },
    // /tier 命令采纳测试（[14]）：模拟 Host 侧 sessions 键被外部改写
    // （字符串或对象均可，对象会先 JSON.stringify 成 Host 真实形状），
    // 然后通知全部桥接订阅者——与真实 configForms 的变更语义一致。
    setBridgeValue(next) {
      bridgeValue.sessions = typeof next === 'string' || next === null || next === undefined
        ? next
        : JSON.stringify(next)
      for (const listener of [...bridgeListeners]) {
        try { listener() } catch {}
      }
    },
    bridgeListenerCount: () => bridgeListeners.size,
  }
}

// ── 官方 modelDirectories 替身（只读目录，绝不 select） ──
function makeModelDirectories(groups, options = {}) {
  const { throws = false } = options
  const listeners = new Set()
  const snapshot = { groups, status: 'ready' }
  let loadCalls = 0
  let selectCalls = 0
  const directory = {
    store: {
      getSnapshot: () => snapshot,
      subscribe(listener) {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
    },
    load() { loadCalls += 1; return Promise.resolve() },
    select() { selectCalls += 1; throw new Error('select must never be called by this plugin') },
  }
  return {
    service: {
      directoryFor() { if (throws) throw new Error('addressed subagent session'); return directory },
    },
    directory, snapshot,
    listenerCount: () => listeners.size,
    loadCalls: () => loadCalls,
    selectCalls: () => selectCalls,
    notify() { for (const listener of listeners) listener() },
  }
}

const EFFORTS = [{ id: 'low', name: 'Low' }, { id: 'medium', name: 'Medium' }, { id: 'high', name: 'High' }]
function groupsWith(options = {}) {
  const {
    efforts = EFFORTS, provider = 'magpie', model = 'auto/deepseek-flash',
    withReasoning = true, providerName, modelName,
  } = options
  return [{
    id: provider,
    name: providerName ?? provider,
    models: [{
      id: model,
      name: modelName ?? model,
      ...(withReasoning ? { reasoning: { efforts, defaultEffort: 'medium' } } : {}),
    }],
  }]
}

// ── 渲染循环：两层组件各自独立槽位 ──
const KEYS = { shell: 'shell', badge: 'badge' }
function renderComponent(key, component, props) {
  const b = resetInstance(key)
  activeKey = key
  renderCount += 1
  const tree = component(props)
  b.hookCount = b.cursor
  b.cursor = 0
  return tree
}
function depsChanged(previous, next) {
  if (previous === undefined) return true
  if (next === undefined) return true
  if (previous.length !== next.length) return true
  return previous.some((value, index) => !Object.is(value, next[index]))
}
// 按 React 语义提交 effect：deps 变化 → 先 cleanup 旧值，再跑新值。
function flushEffects(key) {
  const b = bucket(key)
  for (const [index, effect] of b.effects.entries()) {
    const previous = b.committed[index]
    if (previous !== undefined && depsChanged(previous.deps, effect.deps)) {
      if (typeof previous.cleanup === 'function') previous.cleanup()
    }
    const cleanup = effect.fn()
    b.committed[index] = { deps: effect.deps, cleanup: typeof cleanup === 'function' ? cleanup : undefined }
    if (typeof cleanup === 'function') b.unsubscribes.push(cleanup)
  }
  b.effects = []
  for (const [index, layout] of b.layout.entries()) {
    const previous = b.committedLayout[index]
    if (previous !== undefined && depsChanged(previous.deps, layout.deps)) {
      if (typeof previous.cleanup === 'function') previous.cleanup()
    }
    const cleanup = layout.fn()
    b.committedLayout[index] = { deps: layout.deps, cleanup: typeof cleanup === 'function' ? cleanup : undefined }
  }
  b.layout = []
  return b.dirty
}
// 卸载：跑全部 cleanup（模拟 React 卸载顺序）
function unmount(key) {
  const b = bucket(key)
  for (const entry of [...b.committed].reverse()) {
    if (entry !== undefined && typeof entry.cleanup === 'function') entry.cleanup()
  }
  for (const entry of [...b.committedLayout].reverse()) {
    if (entry !== undefined && typeof entry.cleanup === 'function') entry.cleanup()
  }
  // useSyncExternalStore 的退订也必须在卸载时执行
  for (const unsubscribe of [...b.unsubscribes].reverse()) {
    if (typeof unsubscribe === 'function') unsubscribe()
  }
  b.committed = []
  b.committedLayout = []
  b.unsubscribes = []
  b.effects = []
  b.layout = []
}
function clearInstance(key) {
  const b = bucket(key)
  b.hooks = []
  b.cursor = 0
  b.effects = []
  b.layout = []
  b.unsubscribes = []
  b.dirty = false
}

// 官方槽位提供的 props（投影 hook）
function slotProps(overrides = {}) {
  const selection = 'modelSelection' in overrides
    ? overrides.modelSelection
    : { next: { provider: 'magpie', model: 'auto/deepseek-flash' }, lastUsed: null }
  const policy = 'policy' in overrides ? overrides.policy : undefined
  return {
    sessionId: overrides.sessionId ?? 'session-1',
    useProjection(key) {
      if (key === 'modelSelection') return selection
      if (key === 'subagentRouteBadgePolicy') return policy
      return undefined
    },
    useSession: () => overrides.addressed ?? false,
    useSessions: () => overrides.listedChild ?? false,
  }
}

// ── 组装插件实例 ──
function boot(options = {}) {
  const {
    withPrimitives = true, withReactDom = true, storage = makeStorage(),
    configForms = makeConfigForms(), modelDirectories = makeModelDirectories(groupsWith()),
    injectConfigForms = true, injectModelDirectories = true,
  } = options
  const loaded = loadModule({ withPrimitives, withReactDom, storage })
  const made = makeCtx({
    configForms: configForms.service, modelDirectories: modelDirectories.service,
    injectConfigForms, injectModelDirectories,
  })
  loaded.mod.apply(made.ctx)
  const entry = made.registered[0]
  instances.clear()
  documentListeners.length = 0
  return {
    ...loaded, ...made, configForms, modelDirectories,
    component: entry?.component, descriptor: entry?.descriptor, ctx: made.ctx,
  }
}

// 渲染外壳 → 得到 RouteBadge 的 props 与树
function mount(app, props) {
  const shell = renderComponent(KEYS.shell, app.component, props)
  if (shell === null || shell === undefined) return { shell: null, tree: null }
  const badgeProps = shell.props
  const tree = renderComponent(KEYS.badge, shell.type, badgeProps)
  flushEffects(KEYS.shell)
  flushEffects(KEYS.badge)
  return { shell, badgeProps, tree }
}
// 重渲染主体（保留 hooks，模拟 setState 触发）
function rerenderBadge(app, mounted) {
  const tree = renderComponent(KEYS.badge, mounted.shell.type, mounted.badgeProps)
  flushEffects(KEYS.badge)
  return { ...mounted, tree }
}
function rerenderAll(app, mounted, props) {
  const shell = renderComponent(KEYS.shell, app.component, props)
  const badgeProps = shell.props
  const tree = renderComponent(KEYS.badge, shell.type, badgeProps)
  flushEffects(KEYS.shell)
  flushEffects(KEYS.badge)
  return { shell, badgeProps, tree }
}
// 打开菜单：onClick → 重渲染 → 跑 effect → 若又脏再重渲染
function openMenu(app, mounted) {
  byTestId(mounted.tree, 'subagent-route-badge').props.onClick()
  let next = rerenderBadge(app, mounted)
  let guard = 0
  while (flushEffects(KEYS.badge) && guard < 4) {
    next = rerenderBadge(app, mounted)
    guard += 1
  }
  return next
}
function closeMenu(app, mounted) {
  byTestId(mounted.tree, 'subagent-route-badge').props.onClick()
  return rerenderBadge(app, mounted)
}
// 下钻：点 chevron 行 → 重渲染
function drill(app, mounted, label) {
  const row = optionRows(mounted.tree).find((r) => r.props.chevron === true && r.props.label === label)
  if (row === undefined) throw new Error('no chevron row labelled ' + label)
  row.props.onActivate()
  return rerenderBadge(app, mounted)
}
function clickRow(app, mounted, predicate) {
  const row = optionRows(mounted.tree).find(predicate)
  if (row === undefined) throw new Error('no matching option row')
  row.props.onActivate()
  return rerenderBadge(app, mounted)
}
// ════════════════════════════════════════════════════════════════
// [1] 模块加载与导出结构
// ════════════════════════════════════════════════════════════════
console.log('\n[1] 模块加载与导出结构')
{
  const app = boot()
  ok('client.js 调用 __ModuleLoader__.load', app.spec !== null)
  // 【变更 2026-11-29 63-合并 M3】模块 id：'@local/dsh-subagent-route-badge' → 'dsh-subagent-dispatch-control'
  // （合并包是单 bundle，ModuleLoader.load 的 id 即新包名；本条之外的 473 条断言原样未改。）
  check('模块 id【变更 M3】', app.spec.id, 'dsh-subagent-dispatch-control')
  ok('factory 是函数', typeof app.spec.factory === 'function')
  check('inject 只声明必需服务', app.mod.inject, ['slots', 'locale'])
  ok('configForms 不在 inject（可选注入）', !app.mod.inject.includes('configForms'))
  ok('modelDirectories 不在 inject（可选注入）', !app.mod.inject.includes('modelDirectories'))
  check('导出 apply', typeof app.mod.apply, 'function')

  // 【变更 2026-11-29 63-合并 M3】槽位个数 1 → 2：合并包在同一槽位注册徽标（order 11）+ 面板（order 12）；
  // registered[0] 仍是徽标（合并后的 apply 先注册徽标，后注册面板）。
  check('注册了 2 个槽位组件【变更 M3：徽标 11 + 面板 12】', app.registered.length, 2)
  check('槽位 name', app.descriptor.name, 'conversation.session.header.actions')
  check('槽位 id', app.descriptor.id, 'subagent-route-badge')
  check('槽位 order=11', app.descriptor.order, 11)
  check('槽位 locale namespace', app.descriptor.locale, 'subagent-route-badge')
  check('槽位组件是函数', typeof app.component, 'function')
  // t7-F10：把「绝不注册 single 槽位」钉进测试——descriptor 不得带 kind，
  // 也不得带 children（single 槽位的形态特征）。当前描述符靠缺省维持 list 语义
  // （官方 conversation.session.header.actions 声明为 kind:'list'）。
  ok('槽位描述符不含 kind（绝不注册 single）', !('kind' in app.descriptor))
  ok('槽位描述符不含 children（绝不注册 single）', !('children' in app.descriptor))

  const dict = app.dictionaries.get('subagent-route-badge')
  ok('注册了字典', dict !== undefined)
  check('字典有 zh 与 en 两套', Object.keys(dict).sort(), ['en', 'zh'])
  check('zh/en 键集合完全一致', Object.keys(dict.zh).sort(), Object.keys(dict.en).sort())

  const api = app.window.__DSH_SUBAGENT_ROUTE_BADGE__
  ok('暴露 window 扩展点', api !== undefined)
  check('扩展点版本', api.version, 2)
  ok('扩展点有 register/replace/diagnostics/clearDiagnostics',
    typeof api.register === 'function' && typeof api.replace === 'function'
    && typeof api.diagnostics === 'function' && typeof api.clearDiagnostics === 'function')
  check('默认注册了 core.route provider', api.providers.map((p) => p.id), ['core.route'])
}

// ════════════════════════════════════════════════════════════════
// [2] 扩展点注册表校验（第三方 provider 不得破坏渲染）
// ════════════════════════════════════════════════════════════════
console.log('\n[2] 扩展点注册表')
{
  const app = boot()
  const api = app.window.__DSH_SUBAGENT_ROUTE_BADGE__
  const offA = api.register({ id: 'a', order: 5, resolve: () => ({ label: 'A' }) })
  api.register({ id: 'b', order: 1, resolve: () => ({ label: 'B' }) })
  check('provider 按 order 升序（core.route 是 1000，排在 a(5) 之后）', api.providers.map((p) => p.id), ['b', 'a', 'core.route'])
  offA()
  check('注销后移除', api.providers.map((p) => p.id), ['b', 'core.route'])

  let threw = 0
  for (const bad of [null, undefined, 42, 'x', {}, { id: '' }, { id: 'x' }]) {
    try { api.register(bad) } catch { threw += 1 }
  }
  check('坏 provider 全部抛错', threw, 7)
  check('坏 provider 未污染注册表', api.providers.map((p) => p.id), ['b', 'core.route'])

  let dupThrew = false
  try { api.register({ id: 'b', resolve: () => ({ label: 'B2' }) }) } catch { dupThrew = true }
  ok('重复 id 抛错', dupThrew)
  api.replace({ id: 'b', resolve: () => ({ label: 'B-new' }) })
  check('replace 后同 id 只剩一条', api.providers.filter((p) => p.id === 'b').length, 1)
  check('replace 换成新实现', api.providers.find((p) => p.id === 'b').resolve().label, 'B-new')
}

// ════════════════════════════════════════════════════════════════
// [3] 白名单读取：官方 { enabled, allowedModels } 结构
// ════════════════════════════════════════════════════════════════
console.log('\n[3] 白名单读取（allowedModels 结构假设）')
{
  const cf = makeConfigForms({ allowlistValue: { enabled: true, allowedModels: [
    { provider: 'magpie', model: 'auto/deepseek-flash' },
    { provider: 'zhipu', model: 'glm-5.3-flash' },
  ] } })
  const app = boot({ configForms: cf })
  const m = mount(app, slotProps())
  check('读取到 2 条白名单路由', m.badgeProps.allowlist.length, 2)
  check('provider/model 原样保留', m.badgeProps.allowlist[0], { provider: 'magpie', model: 'auto/deepseek-flash' })
  check('条目只含 provider/model 两个字段',
    Object.keys(m.badgeProps.allowlist[0]).sort(), ['model', 'provider'])
  check('allowlistStatus 透传 ready', m.badgeProps.allowlistStatus, 'ready')
  check('allowlistEnabled 透传 true', m.badgeProps.allowlistEnabled, true)

  // P1-2：官方 `current()` 的语义是 allowedModels = enabled ? ... : undefined。
  // 开关关闭时 Host 不发策略事件，白名单整体不生效 → 不能当作可选数据源。
  const offApp = boot({ configForms: makeConfigForms({ allowlistValue: { enabled: false, allowedModels: [
    { provider: 'magpie', model: 'auto/deepseek-flash' },
  ] } }) })
  const offM = mount(offApp, slotProps())
  check('enabled=false → 白名单视为空', offM.badgeProps.allowlist.length, 0)
  check('enabled=false → allowlistEnabled=false', offM.badgeProps.allowlistEnabled, false)
  // enabled 缺失（旧快照/手写配置）→ 按原行为读取，避免升级即失效
  const legacyApp = boot({ configForms: makeConfigForms({ allowlistValue: { allowedModels: [
    { provider: 'a', model: 'b' },
  ] } }) })
  check('enabled 缺失 → 仍按原行为读取', mount(legacyApp, slotProps()).badgeProps.allowlist.length, 1)
  // useSyncExternalStore 要求 getSnapshot 引用稳定：内容不变时必须返回同一个数组。
  // 第一个 useSyncExternalStore 是白名单 store（外壳按 allowlist → selection → catalog 顺序订阅）。
  const allowlistRead = bucket('shell').subscriptions[0]
  check('白名单读三次返回同一数组引用',
    allowlistRead() === allowlistRead() && allowlistRead() === allowlistRead(), true)

  // 脏结构 → 空列表 + unavailable/undefined，不崩
  for (const bad of [null, {}, { allowedModels: 'nope' }, { allowedModels: null }, 42, []]) {
    const badApp = boot({ configForms: makeConfigForms({ allowlistValue: bad }) })
    const badM = mount(badApp, slotProps())
    check('allowedModels=' + JSON.stringify(bad) + ' → 空列表', badM.badgeProps.allowlist.length, 0)
  }

  // 【变更 W1-F-04】原断言（把缺陷钉成现状）：
  //   check('混入 null 项 → 整份白名单读取失败（长度 0）', mixedM.badgeProps.allowlist.length, 0)
  // 缺陷：数组里混入一个 null，map 直接读 route.provider 抛 TypeError，被外层
  // catch 吞掉后 read() 返回 undefined —— 用户已配置的全部路由凭空消失。
  // 修复后改为「按条容错」：坏条目单独跳过，好条目照常返回（长度 2 = a/b 与部分条目 c）。
  const mixedApp = boot({ configForms: makeConfigForms({ allowlistValue: { enabled: true, allowedModels: [
    { provider: 'a', model: 'b' }, null, { provider: 'c' },
  ] } }) })
  const mixedM = mount(mixedApp, slotProps())
  check('混入 null 项 → 坏条目跳过、好条目保留（长度 2）', mixedM.badgeProps.allowlist.length, 2)
  check('混入 null 项 → 第一条仍是 a/b', mixedM.badgeProps.allowlist[0], { provider: 'a', model: 'b' })
  check('混入 null 项 → 第三条仍被读到（provider=c）', mixedM.badgeProps.allowlist[1].provider, 'c')
  // 全脏（非对象）→ 空列表，且不崩
  const allDirtyApp = boot({ configForms: makeConfigForms({ allowlistValue: { enabled: true, allowedModels: [null, 42, 'x'] } }) })
  check('全脏条目 → 空列表（不是整份失败）', mount(allDirtyApp, slotProps()).badgeProps.allowlist.length, 0)

  // 对照：仅缺 model 字段（不是 null）时能读到，但条目残缺
  const partialApp = boot({ configForms: makeConfigForms({ allowlistValue: { enabled: true, allowedModels: [
    { provider: 'a', model: 'b' }, { provider: 'c' },
  ] } }) })
  const partialM = mount(partialApp, slotProps())
  check('缺 model 字段 → 仍读取到 2 条', partialM.badgeProps.allowlist.length, 2)
  check('缺 model 的条目 model 为 undefined', partialM.badgeProps.allowlist[1].model, undefined)
}

// ════════════════════════════════════════════════════════════════
// [4] 路由合法性 / 徽标两态语义
// ════════════════════════════════════════════════════════════════
console.log('\n[4] 路由合法性与徽标两态')
{
  const ALLOW = { enabled: true, allowedModels: [{ provider: 'magpie', model: 'auto/deepseek-flash' }] }
  const selected = (route) => makeStorage(route === undefined ? {} : {
    'dsh.subagentRouteBadge.selection': JSON.stringify(route),
  })
  const dotOf = (app, props = slotProps()) => {
    const m = mount(app, props)
    const o = openMenu(app, m)
    return { color: byTestId(o.tree, 'subagent-route-badge').children[0].props.style.background, title: byTestId(o.tree, 'subagent-route-badge').props.title, mounted: o }
  }

  // 继承模式 + 父路由已知 → 绿
  const inheritApp = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW }) })
  const inherit = dotOf(inheritApp)
  check('继承 + 父路由已知 → 绿', inherit.color, '#2e7d32')
  check('继承模式 label 含「继承主代理」', texts(inherit.mounted.tree)[0].includes('继承主代理'), true)

  // 继承模式 + 父路由未知 → 红
  const noParentApp = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW }) })
  const noParent = dotOf(noParentApp, slotProps({ modelSelection: { next: null, lastUsed: null } }))
  check('继承 + 父路由未知 → 红', noParent.color, '#d92d20')

  // 选中白名单内路由 + 本会话冻结策略也含该路由 → 绿
  //
  // 注意：旧断言用默认 policy=undefined 期待绿 —— 这等于把 P1-1 的 bug 钉成
  // 正确行为。官方 subagentModelSelectionPolicy 的 JSDoc 明确写着
  // "undefined to restrict selection to the parent route"，并且
  // assertAllowedModelSelection 在 policy === void 0 时**允许显式选择 == 父路由**：
  //   policy === void 0 ? provider === parentOptions.provider && model === parentOptions.model : ...
  // 所以无策略既不是「一律红」，也不是「一律绿」，而是只放行父路由等价。
  const inApp = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW }), storage: selected({ provider: 'magpie', model: 'auto/deepseek-flash' }) })
  check('选中白名单内路由（会话策略含该路由）→ 绿',
    dotOf(inApp, slotProps({ policy: [{ provider: 'magpie', model: 'auto/deepseek-flash' }] })).color, '#2e7d32')

  // P1-1 正向回归 A：无会话策略（= 只能继承父路由）时，显式选择 == 父路由 → 绿。
  // 默认 slotProps() 的父路由就是 magpie/auto/deepseek-flash，与 storage 选中一致。
  const noPolicySameApp = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW }), storage: selected({ provider: 'magpie', model: 'auto/deepseek-flash' }) })
  const noPolicySame = dotOf(noPolicySameApp)
  check('无会话策略 + 显式选择 == 父路由 → 绿（官方允许）', noPolicySame.color, '#2e7d32')
  ok('无会话策略 + 父路由等价 → 不提示「需开新会话后可用」',
    !noPolicySame.title.includes('需开新会话后可用'))

  // 同一判据在模型列表里也写了一遍：父路由等价行不得标注不可用。
  const noPolicySameDrill = drill(noPolicySameApp, noPolicySame.mounted, '模型')
  const noPolicySameRow = optionRows(noPolicySameDrill.tree).find((row) => row.props.role === 'menuitemradio')
  ok('无策略时模型行（== 父路由）不标注「需开新会话后可用」',
    noPolicySameRow !== undefined && !String(noPolicySameRow.props.hint).includes('需开新会话后可用'))

  // P1-1 正向回归 B：无会话策略 + 显式选择 != 父路由 → 必须红。
  const ALLOW_TWO = { enabled: true, allowedModels: [
    { provider: 'magpie', model: 'auto/deepseek-flash' },
    { provider: 'zhipu', model: 'glm-5.3-flash' },
  ] }
  const noPolicyDiffApp = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW_TWO }), storage: selected({ provider: 'magpie', model: 'auto/deepseek-flash' }) })
  const noPolicyDiff = dotOf(noPolicyDiffApp, slotProps({ modelSelection: { next: { provider: 'zhipu', model: 'glm-5.3-flash' }, lastUsed: null } }))
  check('无会话策略 + 显式选择 != 父路由 → 红', noPolicyDiff.color, '#d92d20')
  ok('无会话策略 + 父路由不等价 → 提示「需开新会话后可用」',
    noPolicyDiff.title.includes('需开新会话后可用'))

  // 同一判据在模型列表：非父路由行必须标注，父路由行不标注。
  const noPolicyDiffDrill = drill(noPolicyDiffApp, noPolicyDiff.mounted, '模型')
  const noPolicyDiffRows = optionRows(noPolicyDiffDrill.tree).filter((row) => row.props.role === 'menuitemradio')
  const magpieRow = noPolicyDiffRows.find((row) => String(row.props.title).startsWith('magpie/auto/deepseek-flash'))
  const zhipuRow = noPolicyDiffRows.find((row) => String(row.props.title).startsWith('zhipu/glm-5.3-flash'))
  ok('无策略 + 选中路由 != 父路由 → 该行标注「需开新会话后可用」',
    magpieRow !== undefined && String(magpieRow.props.hint).includes('需开新会话后可用'))
  ok('无策略时父路由行不标注「需开新会话后可用」',
    zhipuRow !== undefined && !String(zhipuRow.props.hint).includes('需开新会话后可用'))

  // P1-1 正向回归 C：显式选了路由但父路由未知（无策略）→ 无从等价，必须红。
  const noParentPolicyApp = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW }), storage: selected({ provider: 'magpie', model: 'auto/deepseek-flash' }) })
  const noParentPolicy = dotOf(noParentPolicyApp, slotProps({ modelSelection: { next: null, lastUsed: null } }))
  check('无会话策略 + 父路由未知 → 红', noParentPolicy.color, '#d92d20')
  ok('无会话策略 + 父路由未知 → 提示「需开新会话后可用」',
    noParentPolicy.title.includes('需开新会话后可用'))

  // 选中白名单外路由 → 红（不能因白名单非空就绿）
  const outApp = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW }), storage: selected({ provider: 'evil', model: 'x' }) })
  const out = dotOf(outApp)
  check('选中白名单外路由 → 红', out.color, '#d92d20')
  ok('白名单外提示语正确', out.title.includes('该路由已不在白名单内'))

  // 会话冻结策略里没有该路由 → 红（本会话不能委派）
  const frozenApp = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW }), storage: selected({ provider: 'magpie', model: 'auto/deepseek-flash' }) })
  const frozen = dotOf(frozenApp, slotProps({ policy: [] }))
  check('会话策略为空 → 红', frozen.color, '#d92d20')
  ok('会话策略提示「需开新会话后可用」', frozen.title.includes('需开新会话后可用'))

  // 会话策略含该路由 → 绿
  const allowedApp = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW }), storage: selected({ provider: 'magpie', model: 'auto/deepseek-flash' }) })
  check('会话策略含该路由 → 绿',
    dotOf(allowedApp, slotProps({ policy: [{ provider: 'magpie', model: 'auto/deepseek-flash' }] })).color, '#2e7d32')

  // 子代理会话不显示徽标
  check('addressed 会话 → 不渲染', mount(boot(), slotProps({ addressed: true })).shell, null)
  check('listedChild 会话 → 不渲染', mount(boot(), slotProps({ listedChild: true })).shell, null)
}

// ════════════════════════════════════════════════════════════════
// [5] effort 组装（官方约束：必须与 provider+model 同时提供）
// ════════════════════════════════════════════════════════════════
console.log('\n[5] effort 组装与降级')
{
  const ALLOW = { enabled: true, allowedModels: [{ provider: 'magpie', model: 'm' }] }
  const md = makeModelDirectories([{ id: 'magpie', name: 'magpie', models: [
    { id: 'm', name: 'M', reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }], defaultEffort: 'low' } },
  ] }])
  const stored = (effort) => makeStorage({
    'dsh.subagentRouteBadge.selection': JSON.stringify({ provider: 'magpie', model: 'm', ...(effort === undefined ? {} : { reasoningEffort: effort }) }),
  })

  // 合法 effort → 生效
  const okApp = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW }), modelDirectories: md, storage: stored('high') })
  check('合法 effort 生效', mount(okApp, slotProps()).badgeProps.selectedEffort, 'high')

  // 不在 efforts 列表 → undefined（不注入）
  const badApp = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW }), modelDirectories: md, storage: stored('max') })
  check('effort 不在列表 → undefined', mount(badApp, slotProps()).badgeProps.selectedEffort, undefined)

  // 目录缺失 → undefined（降级，不崩）
  const noCatApp = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW }), injectModelDirectories: false, storage: stored('high') })
  check('目录服务缺失 → effort undefined', mount(noCatApp, slotProps()).badgeProps.selectedEffort, undefined)

  // 目录 directoryFor 抛错 → undefined
  const throwCatApp = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW }), modelDirectories: makeModelDirectories([], { throws: true }), storage: stored('high') })
  check('directoryFor 抛错 → effort undefined', mount(throwCatApp, slotProps()).badgeProps.selectedEffort, undefined)

  // 模型不支持思考 → undefined
  const noReasonApp = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW }), modelDirectories: makeModelDirectories(groupsWith({ withReasoning: false })), storage: stored('high') })
  check('模型无 reasoning → effort undefined', mount(noReasonApp, slotProps()).badgeProps.selectedEffort, undefined)

  // 写 Host 的 ops（X13 后的形状）：旧三键恒写空串哨兵（= 继承语义，
  // 未升级的旧 preflight 因此读到「继承」而不是残留路由），真实选择只进
  // sessions 会话表的本会话条目。
  const writeApp = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW }), modelDirectories: md })
  let m = mount(writeApp, slotProps())
  m = openMenu(writeApp, m)
  m = drill(writeApp, m, '模型')
  m = clickRow(writeApp, m, (r) => r.props.role === 'menuitemradio')
  const opsNoEffort = writeApp.configForms.mutateCalls.at(-1).ops
  check('选模型后写 Host 的 ops 条数（三键哨兵 + sessions）', opsNoEffort.length, 4)
  check('ops 写 provider/model/effort/sessions 四键',
    opsNoEffort.map((o) => o.path[0]), ['provider', 'model', 'effort', 'sessions'])
  check('旧三键恒写空串哨兵（继承语义，未升级端读到继承）',
    [opsNoEffort[0].value, opsNoEffort[1].value, opsNoEffort[2].value], ['', '', ''])
  const noEffortTable = JSON.parse(opsNoEffort[3].value)
  check('sessions 表含本会话条目',
    noEffortTable['session-1'], { provider: 'magpie', model: 'm', effort: '' })
  check('sessions 表只有本会话一条', Object.keys(noEffortTable), ['session-1'])

  // 选 effort 后 → effort 进本会话条目，三键仍是空串哨兵
  m = rerenderAll(writeApp, m, slotProps())
  m = drill(writeApp, m, '推理等级')
  m = clickRow(writeApp, m, (r) => r.props.label === 'High')
  const opsWithEffort = writeApp.configForms.mutateCalls.at(-1).ops
  const withEffortTable = JSON.parse(opsWithEffort[3].value)
  check('选 effort 后本会话条目的 effort 正确', withEffortTable['session-1'].effort, 'high')
  check('选 effort 后三键仍是空串哨兵',
    [opsWithEffort[0].value, opsWithEffort[1].value, opsWithEffort[2].value], ['', '', ''])
  ok('条目的 provider/model 与该 effort 同一路由',
    withEffortTable['session-1'].provider === 'magpie' && withEffortTable['session-1'].model === 'm')
  check('读-改-写：第二次写入保留表结构（仍只有本会话）', Object.keys(withEffortTable), ['session-1'])

  // effort 不参与「是否可用」判定（官方只按 provider/model 校验）
  const droppedApp = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW }), modelDirectories: md, storage: stored('max') })
  const droppedM = mount(droppedApp, slotProps({ policy: [{ provider: 'magpie', model: 'm' }] }))
  const droppedO = openMenu(droppedApp, droppedM)
  check('effort 被降级但路由合法（会话策略含该路由）→ 仍绿',
    byTestId(droppedO.tree, 'subagent-route-badge').children[0].props.style.background, '#2e7d32')
}
// ════════════════════════════════════════════════════════════════
// [6] localStorage 持久化、脏数据、旧格式迁移
// ════════════════════════════════════════════════════════════════
console.log('\n[6] localStorage 持久化与脏数据降级')
{
  const KEY = 'dsh.subagentRouteBadge.selection'
  const selectedRouteOf = (seed) => {
    const app = boot({ storage: makeStorage(seed === undefined ? {} : { [KEY]: seed }) })
    return mount(app, slotProps()).badgeProps.selectedRoute
  }

  check('无存储 → null', selectedRouteOf(undefined), null)
  check('空串 → null', selectedRouteOf(''), null)
  check('非 JSON → null（不崩）', selectedRouteOf('not json'), null)
  check('JSON null → null', selectedRouteOf('null'), null)
  check('JSON 数组 → null', selectedRouteOf('[1,2]'), null)
  check('JSON 字符串 → null', selectedRouteOf('"abc"'), null)
  check('缺 model → null', selectedRouteOf('{"provider":"p"}'), null)
  check('缺 provider → null', selectedRouteOf('{"model":"m"}'), null)
  check('provider 为空串 → null', selectedRouteOf('{"provider":"","model":"m"}'), null)
  check('model 为空串 → null', selectedRouteOf('{"provider":"p","model":""}'), null)
  check('provider 非字符串 → null', selectedRouteOf('{"provider":5,"model":"m"}'), null)

  check('合法 JSON 读取成功', selectedRouteOf('{"provider":"p","model":"m"}'), { provider: 'p', model: 'm' })
  check('含 effort 读取成功', selectedRouteOf('{"provider":"p","model":"m","reasoningEffort":"high"}'),
    { provider: 'p', model: 'm', reasoningEffort: 'high' })
  check('effort 为空串 → 丢弃', selectedRouteOf('{"provider":"p","model":"m","reasoningEffort":""}'),
    { provider: 'p', model: 'm' })
  check('effort 非字符串 → 丢弃', selectedRouteOf('{"provider":"p","model":"m","reasoningEffort":5}'),
    { provider: 'p', model: 'm' })

  check('旧格式两段文本可读', selectedRouteOf('magpie/auto/x'), { provider: 'magpie', model: 'auto/x' })
  check('旧格式 model 含斜杠不丢', selectedRouteOf('a/b/c'), { provider: 'a', model: 'b/c' })
  check('旧格式只有斜杠 → null', selectedRouteOf('/'), null)
  check('旧格式尾斜杠 → null', selectedRouteOf('p/'), null)
  check('旧格式首斜杠 → null', selectedRouteOf('/m'), null)

  // X13：写入落在本会话自己的键上（slotProps 默认 sessionId 'session-1'）
  const SESSION_KEY = KEY + ':session-1'
  const app = boot()
  let m = mount(app, slotProps())
  m = openMenu(app, m)
  m = drill(app, m, '模型')
  m = clickRow(app, m, (r) => r.props.role === 'menuitemradio')
  const raw = app.storage.map.get(SESSION_KEY)
  ok('写入的是 JSON（不是三段文本）', raw.startsWith('{'))
  check('写入 JSON 可被重新解析', JSON.parse(raw), { provider: 'magpie', model: 'auto/deepseek-flash' })
  ok('X13：写入落在本会话键上', app.storage.map.has(SESSION_KEY), true)
  check('X13：首次新写移除旧全局键（过渡退役）', app.storage.map.has(KEY), false)

  m = rerenderAll(app, m, slotProps())
  m = closeMenu(app, m)
  m = openMenu(app, m)
  clickRow(app, m, (r) => r.props.label === '继承主代理路由')
  check('选「继承」→ 移除本会话存储键', app.storage.map.has(SESSION_KEY), false)

  const readFail = makeStorage()
  readFail.failRead = true
  const failApp = boot({ storage: readFail })
  check('localStorage 读抛错 → selectedRoute null', mount(failApp, slotProps()).badgeProps.selectedRoute, null)

  const writeFail = makeStorage()
  writeFail.failWrite = true
  const wfApp = boot({ storage: writeFail })
  let wf = mount(wfApp, slotProps())
  wf = openMenu(wfApp, wf)
  wf = drill(wfApp, wf, '模型')
  let threw = false
  try { clickRow(wfApp, wf, (r) => r.props.role === 'menuitemradio') } catch { threw = true }
  check('localStorage 写抛错不冒泡到渲染', threw, false)
}
// ════════════════════════════════════════════════════════════════
// [6b] X13 会话化：选中路由每会话独立且持久
//
// 用户拍板方案 A：settings value 加第四键 sessions（string，存 JSON 会话表
// { [sessionId]: { provider, model, effort } }），旧三键保留作过渡兼容。
// 下面五组对应交付测试点 1–5：
//   1 写选择 → sessions 键含本会话条目
//   2 两个会话各写各的 → 两条互不覆盖（会话隔离核心断言）
//   3 继承父代理 → 本会话条目删、其他会话保留
//   4 上限 64 → 第 65 个写入删最旧
//   5 旧三键仍可读（过渡）：localStorage 旧全局键回退 + 三键空串哨兵恒写
// ════════════════════════════════════════════════════════════════
console.log('\n[6b] X13 会话化：sessions 表 / 会话隔离 / 继承 / 上限 64 / 过渡')
{
  const KEY = 'dsh.subagentRouteBadge.selection'
  const ALLOW = { enabled: true, allowedModels: [
    { provider: 'magpie', model: 'auto/deepseek-flash' },
    { provider: 'zhipu', model: 'glm-5.3-flash' },
  ] }
  const routeA = { provider: 'magpie', model: 'auto/deepseek-flash' }
  const routeB = { provider: 'zhipu', model: 'glm-5.3-flash' }

  // ── 1+2 两个会话 id 各写各的 → 表里两条互不覆盖（隔离核心断言）──
  {
    const cf = makeConfigForms({ allowlistValue: ALLOW })
    const app = boot({ configForms: cf })
    // 会话 A 选中路由 A
    mount(app, slotProps({ sessionId: 'sess-A' })).badgeProps.onSelect(routeA)
    // 会话 B 选中路由 B
    rerenderAll(app, mount(app, slotProps({ sessionId: 'sess-B' })), slotProps({ sessionId: 'sess-B' }))
      .badgeProps.onSelect(routeB)
    await settle()
    const table = JSON.parse(cf.form.getSnapshot().value.sessions)
    check('两会话各写各的 → 表里两条', Object.keys(table).sort(), ['sess-A', 'sess-B'])
    check('会话 A 的条目不被 B 覆盖', table['sess-A'], { ...routeA, effort: '' })
    check('会话 B 的条目是自己的路由', table['sess-B'], { ...routeB, effort: '' })
    // Host 三键仍是空串哨兵（旧 preflight 读到继承，不会读到 A 或 B）
    check('写后 Host 三键是空串哨兵（过渡语义）',
      [cf.form.getSnapshot().value.provider, cf.form.getSnapshot().value.model,
        cf.form.getSnapshot().value.effort],
      ['', '', ''])
    // localStorage 同样按会话隔离（显示侧）
    check('会话 A localStorage 键存 A 的路由',
      JSON.parse(app.storage.map.get(KEY + ':sess-A')), routeA)
    check('会话 B localStorage 键存 B 的路由',
      JSON.parse(app.storage.map.get(KEY + ':sess-B')), routeB)
    // 徽标显示各自会话的选择（显示隔离）
    check('会话 A 徽标显示 A 的路由',
      mount(app, slotProps({ sessionId: 'sess-A' })).badgeProps.selectedRoute, routeA)
    check('会话 B 徽标显示 B 的路由',
      mount(app, slotProps({ sessionId: 'sess-B' })).badgeProps.selectedRoute, routeB)
    // 读-改-写：后写不丢先写（B 写入时重读了 A 的结果）
    const writes = cf.mutateCalls.map((call) => JSON.parse(call.ops[3].value))
    check('第一次写只含 A', Object.keys(writes[0]), ['sess-A'])
    check('第二次写包含 A 与 B（没把 A 写丢）', Object.keys(writes[1]).sort(), ['sess-A', 'sess-B'])
  }

  // ── 3 继承父代理 → 本会话条目删、其他会话条目保留 ──
  {
    const cf = makeConfigForms({ allowlistValue: ALLOW })
    const app = boot({ configForms: cf })
    mount(app, slotProps({ sessionId: 'sess-A' })).badgeProps.onSelect(routeA)
    rerenderAll(app, mount(app, slotProps({ sessionId: 'sess-B' })), slotProps({ sessionId: 'sess-B' }))
      .badgeProps.onSelect(routeB)
    rerenderAll(app, mount(app, slotProps({ sessionId: 'sess-A' })), slotProps({ sessionId: 'sess-A' }))
      .badgeProps.onSelect(undefined)
    await settle()
    const table = JSON.parse(cf.form.getSnapshot().value.sessions)
    check('继承 → 本会话条目被删', 'sess-A' in table, false)
    check('继承 → 其他会话条目保留', table['sess-B'], { ...routeB, effort: '' })
    check('继承 → 本会话 localStorage 键被移除', app.storage.map.has(KEY + ':sess-A'), false)
    check('继承 → 其他会话 localStorage 键保留', app.storage.map.has(KEY + ':sess-B'), true)
    check('继承后本会话显示「无选择」',
      mount(app, slotProps({ sessionId: 'sess-A' })).badgeProps.selectedRoute, null)
    check('继承后其他会话仍显示自己的选择',
      mount(app, slotProps({ sessionId: 'sess-B' })).badgeProps.selectedRoute, routeB)
  }

  // ── 4 上限 64 → 第 65 个写入删最旧 ──
  {
    const cf = makeConfigForms({ allowlistValue: ALLOW })
    const app = boot({ configForms: cf })
    let m = mount(app, slotProps({ sessionId: 's-0' }))
    m.badgeProps.onSelect(routeA)
    for (let i = 1; i <= 64; i += 1) {
      m = rerenderAll(app, m, slotProps({ sessionId: 's-' + i }))
      m.badgeProps.onSelect(routeB)
    }
    await settle()
    const table = JSON.parse(cf.form.getSnapshot().value.sessions)
    check('65 个会话写入 → 表被截到 64 条', Object.keys(table).length, 64)
    check('最旧的 s-0 被淘汰', 's-0' in table, false)
    check('次旧的 s-1 保留', 's-1' in table, true)
    check('最新的 s-64 仍在表里', 's-64' in table, true)
  }

  // ── 5 旧三键仍可读（过渡）：localStorage 旧全局键回退 ──
  {
    // 升级前的用户：旧全局键里有最后的选择，新会话没有自己的键 → 照常显示
    const app = boot({ storage: makeStorage({
      [KEY]: JSON.stringify(routeA),
    }) })
    check('本会话无键 → 回退读旧全局键（过渡显示）',
      mount(app, slotProps({ sessionId: 'fresh-1' })).badgeProps.selectedRoute, routeA)
    // 任一会话首次新写 → 旧全局键退役，未选择过的会话回到继承
    mount(app, slotProps({ sessionId: 'fresh-1' })).badgeProps.onSelect(routeB)
    await settle()
    check('首次新写移除旧全局键', app.storage.map.has(KEY), false)
    check('旧全局键退役后，未选择的会话显示继承',
      mount(app, slotProps({ sessionId: 'fresh-2' })).badgeProps.selectedRoute, null)
    check('写过的会话显示自己的选择',
      mount(app, slotProps({ sessionId: 'fresh-1' })).badgeProps.selectedRoute, routeB)
  }

  // ── 脏表自愈：Host 侧 sessions 是坏 JSON → 重建表，不崩不堵 ──
  {
    const cf = makeConfigForms({ allowlistValue: ALLOW })
    const app = boot({ configForms: cf })
    // 预置一份脏值（模拟 Host 里残留的非法 JSON）
    await cf.form.mutate([{ op: 'set', path: ['sessions'], value: 'not-json' }])
    mount(app, slotProps({ sessionId: 'sess-C' })).badgeProps.onSelect(routeA)
    await settle()
    const table = JSON.parse(cf.form.getSnapshot().value.sessions)
    check('脏表 → 重建为本会话一条', Object.keys(table), ['sess-C'])
    check('脏表自愈后条目完整', table['sess-C'], { ...routeA, effort: '' })
  }
}
// ════════════════════════════════════════════════════════════════
// [7] 错误路径：服务缺失 / 晚到 / primitives 缺失
// ════════════════════════════════════════════════════════════════
console.log('\n[7] 错误路径与降级')
{
  const noCfApp = boot({ injectConfigForms: false })
  const noCfM = mount(noCfApp, slotProps())
  check('configForms 缺失 → allowlist 空', noCfM.badgeProps.allowlist.length, 0)
  check('configForms 缺失 → status unavailable', noCfM.badgeProps.allowlistStatus, 'unavailable')
  const noCfO = openMenu(noCfApp, noCfM)
  ok('configForms 缺失 → 菜单显示「无法读取白名单配置」',
    texts(noCfO.tree).some((s) => s.includes('无法读取白名单配置')))
  ok('configForms 缺失 → 徽标仍渲染', byTestId(noCfO.tree, 'subagent-route-badge') !== undefined)

  const cfLate = makeConfigForms({ allowlistValue: { enabled: true, allowedModels: [
    { provider: 'magpie', model: 'auto/deepseek-flash' }, { provider: 'zhipu', model: 'glm-5.3-flash' },
  ] } })
  const made = makeCtx({ configForms: cfLate.service, modelDirectories: makeModelDirectories(groupsWith()), injectConfigForms: false })
  const loaded = loadModule({ storage: makeStorage() })
  loaded.mod.apply(made.ctx)
  instances.clear()
  const lateApp = { ...loaded, ...made, configForms: cfLate, component: made.registered[0].component }
  const before = mount(lateApp, slotProps())
  check('服务未到时 allowlist 空', before.badgeProps.allowlist.length, 0)
  made.deliver('configForms')
  const after = rerenderAll(lateApp, before, slotProps())
  check('服务晚到后白名单自动补上', after.badgeProps.allowlist.length, 2)
  check('服务晚到后 status 变 ready', after.badgeProps.allowlistStatus, 'ready')

  made.destroy('configForms')
  const destroyed = rerenderAll(lateApp, after, slotProps())
  check('服务销毁后 allowlist 归零', destroyed.badgeProps.allowlist.length, 0)
  check('服务销毁后 status 回 unavailable', destroyed.badgeProps.allowlistStatus, 'unavailable')

  // ── P2-1 回归：服务晚到时 notify 必须真正触达**已挂载**的订阅者 ──
  // 旧缺陷：inject 回调里 notify() 遍历的是**新建 store** 的空监听器集合，
  // 已挂载的 useSyncExternalStore 订阅登记在旧 emptyAllowlist 上收不到通知，
  // 「晚到自愈」实为空谈。此处**不调 rerenderAll**，只 deliver/destroy，
  // 断言订阅计数必须各 +1（若打在新 store 空监听器上则恒为 0，测试失败）。
  {
    const cfP21 = makeConfigForms({ allowlistValue: { enabled: true, allowedModels: [
      { provider: 'magpie', model: 'auto/deepseek-flash' },
    ] } })
    const madeP21 = makeCtx({ configForms: cfP21.service, modelDirectories: makeModelDirectories(groupsWith()), injectConfigForms: false })
    const loadedP21 = loadModule({ storage: makeStorage() })
    loadedP21.mod.apply(madeP21.ctx)
    instances.clear()
    const appP21 = { ...loadedP21, ...madeP21, configForms: cfP21, component: madeP21.registered[0].component }
    mount(appP21, slotProps())
    const beforeCount = bucket('shell').storeNotifications[0]
    madeP21.deliver('configForms')
    const afterCount = bucket('shell').storeNotifications[0]
    check('P2-1：晚到 notify 触达已挂载订阅（无需外部重渲染）', afterCount - beforeCount, 1)
    madeP21.destroy('configForms')
    const destroyedCount = bucket('shell').storeNotifications[0]
    check('P2-1：服务销毁 notify 触达已挂载订阅', destroyedCount - afterCount, 1)
  }

  const loadingApp = boot({ configForms: makeConfigForms({ allowlistStatus: 'loading', allowlistValue: undefined }) })
  const loadingM = mount(loadingApp, slotProps())
  const loadingO = openMenu(loadingApp, loadingM)
  ok('loading 状态显示「正在读取白名单」',
    texts(loadingO.tree).some((s) => s.includes('正在读取白名单')))
  ok('loading 状态不显示「白名单为空」',
    !texts(loadingO.tree).some((s) => s.includes('白名单为空')))

  const emptyApp = boot({ configForms: makeConfigForms({ allowlistValue: { enabled: true, allowedModels: [] } }) })
  const emptyM = mount(emptyApp, slotProps())
  const emptyO = openMenu(emptyApp, emptyM)
  ok('空白名单显示「白名单为空」', texts(emptyO.tree).some((s) => s.includes('白名单为空')))
  ok('空白名单显示设置路径指引', texts(emptyO.tree).some((s) => s.includes('设置 → 插件')))

  const noCatApp = boot({ injectModelDirectories: false })
  const noCatM = mount(noCatApp, slotProps())
  check('目录缺失 → reasoningIndex undefined', noCatM.badgeProps.reasoningIndex, undefined)
  check('目录缺失 → nameIndex undefined', noCatM.badgeProps.nameIndex, undefined)
  const noCatO = openMenu(noCatApp, noCatM)
  ok('目录缺失 → 菜单仍可打开', optionRows(noCatO.tree).length > 0)

  const throwApp = boot({ modelDirectories: makeModelDirectories(groupsWith(), { throws: true }) })
  const throwM = mount(throwApp, slotProps())
  check('directoryFor 抛错 → reasoningIndex undefined', throwM.badgeProps.reasoningIndex, undefined)
  ok('directoryFor 抛错 → 徽标仍渲染', byTestId(throwM.tree, 'subagent-route-badge') !== undefined)

  const noPrimApp = boot({ withPrimitives: false })
  const noPrimM = mount(noPrimApp, slotProps())
  ok('primitives 缺失 → 触发器仍渲染', byTestId(noPrimM.tree, 'subagent-route-badge') !== undefined)
  const noPrimO = openMenu(noPrimApp, noPrimM)
  ok('primitives 缺失 → 菜单仍可打开', optionRows(noPrimO.tree).length > 0)
  check('primitives 缺失 → 用 createPortal 挂载',
    findAll(noPrimO.tree, (e) => e.type === '__PORTAL__').length, 1)

  // 【变更 W1-F-08】原断言（把缺陷钉成现状）：
  //   check('react-dom 缺失 → factory 抛错（顶层无条件 require）', domThrew, true)
  // 修复后：react-dom 缺失不再抛错，徽标照常渲染（菜单退回非 portal）。
  let domThrew = false
  let noDomApp
  try { noDomApp = boot({ withReactDom: false }) } catch { domThrew = true }
  check('react-dom 缺失 → factory 不再抛错（try/catch 降级）', domThrew, false)
  const noDomM = mount(noDomApp, slotProps())
  ok('react-dom 缺失 → 徽标仍渲染', byTestId(noDomM.tree, 'subagent-route-badge') !== undefined)
  const noDomO = openMenu(noDomApp, noDomM)
  ok('react-dom 缺失 → 菜单仍可打开（就地渲染）', optionRows(noDomO.tree).length > 0)
}
// ════════════════════════════════════════════════════════════════
// [8] 监听器 / 定时器清理
// ════════════════════════════════════════════════════════════════
console.log('\n[8] 监听器与定时器清理')
{
  const app = boot()
  documentListeners.length = 0
  let m = mount(app, slotProps())
  check('初始无 document 监听', documentListeners.length, 0)
  m = openMenu(app, m)
  check('打开菜单注册 2 个 document 监听', documentListeners.length, 2)
  ok('注册的是 pointerdown + keydown',
    documentListeners.includes('pointerdown') && documentListeners.includes('keydown'))
  m = closeMenu(app, m)
  check('关闭菜单移除全部 document 监听', documentListeners.length, 0)
  for (let i = 0; i < 3; i += 1) { m = openMenu(app, m); m = closeMenu(app, m) }
  check('反复开关 3 次无泄漏', documentListeners.length, 0)

  const cf = makeConfigForms()
  const md = makeModelDirectories(groupsWith())
  const unApp = boot({ configForms: cf, modelDirectories: md })
  mount(unApp, slotProps({ sessionId: 'u1' }))
  ok('挂载后订阅了白名单', cf.listenerCount() >= 1)
  ok('挂载后订阅了模型目录', md.listenerCount() >= 1)
  unmount('shell')
  unmount('badge')
  check('卸载后白名单退订', cf.listenerCount(), 0)
  // 【变更 W1-F-05】原断言（把缺陷钉成现状）：
  //   check('卸载后目录仍被订阅（已知缺陷…）', md.listenerCount(), 1)
  // 修复后：最后一个订阅者退订即 detach（引用计数），卸载后目录不再被订阅。
  check('卸载后目录订阅被真正解绑（引用计数 detach）', md.listenerCount(), 0)
  // 再挂载同一目录 → 重新绑定（detach 后 boundDirectory 已清空）
  mount(unApp, slotProps({ sessionId: 'u2' }))
  check('卸载后重新挂载 → 目录重新订阅', md.listenerCount(), 1)
  unmount('shell')
  unmount('badge')
  check('第二次卸载 → 再次解绑（无泄漏累积）', md.listenerCount(), 0)

  const md2 = makeModelDirectories(groupsWith())
  const made2 = makeCtx({ configForms: makeConfigForms().service, modelDirectories: md2.service })
  const loaded2 = loadModule({ storage: makeStorage() })
  loaded2.mod.apply(made2.ctx)
  instances.clear()
  const app2 = { ...loaded2, ...made2, component: made2.registered[0].component }
  const m2 = mount(app2, slotProps({ sessionId: 'd1' }))
  check('目录服务在时被订阅', md2.listenerCount(), 1)
  made2.destroy('modelDirectories')
  check('目录服务销毁后退订', md2.listenerCount(), 0)
  const m2b = rerenderAll(app2, m2, slotProps({ sessionId: 'd1' }))
  check('目录销毁后 reasoningIndex 归 undefined', m2b.badgeProps.reasoningIndex, undefined)

  resetTimers()
  const bridgeMissing = makeConfigForms({ bridge: false })
  const retryApp = boot({ configForms: bridgeMissing })
  let r = mount(retryApp, slotProps())
  r = openMenu(retryApp, r)
  r = drill(retryApp, r, '模型')
  r = clickRow(retryApp, r, (row) => row.props.role === 'menuitemradio')
  await settle()
  check('桥接缺失 → 启动 1 个重试定时器', fakeTimers.intervals.size, 1)
  await tickIntervals(31)
  check('重试 31 次后定时器自清（上限 30）', fakeTimers.intervals.size, 0)
  ok('定时器确实被 clearInterval', fakeTimers.cleared >= 1)

  resetTimers()
  const retryApp2 = boot({ configForms: makeConfigForms({ bridge: false }) })
  let r2 = mount(retryApp2, slotProps())
  r2 = openMenu(retryApp2, r2)
  r2 = drill(retryApp2, r2, '模型')
  r2 = clickRow(retryApp2, r2, (row) => row.props.role === 'menuitemradio')
  await settle()
  ok('卸载前存在活跃定时器', fakeTimers.intervals.size >= 1)
  for (const entry of retryApp2.disposers.slice()) {
    if (typeof entry.disposer === 'function') entry.disposer()
  }
  check('插件卸载后定时器全部清除', fakeTimers.intervals.size, 0)

  // P1-3 防护回归：卸载发生在「首次写入失败 → startRetry」的 microtask 之前，
  // bridgeDisposed 必须挡住迟到的 startRetry，否则会在卸载后新建 interval（泄漏）。
  // 变异 M7（删掉 `if (bridgeDisposed) return`）会让本条变红。
  resetTimers()
  const disposedApp = boot({ configForms: makeConfigForms({ bridge: false }) })
  let dm = mount(disposedApp, slotProps())
  dm = openMenu(disposedApp, dm)
  dm = drill(disposedApp, dm, '模型')
  dm = clickRow(disposedApp, dm, (row) => row.props.role === 'menuitemradio')
  // 不 settle：write() 的 .then 还在 microtask 队列里；先模拟插件卸载（ctx.effect cleanup）
  for (const entry of disposedApp.disposers.slice()) {
    if (typeof entry.disposer === 'function') entry.disposer()
  }
  await settle()
  check('卸载先于失败回调 → bridgeDisposed 挡住迟到的重试（0 个定时器）', fakeTimers.intervals.size, 0)

  // P1-3 防护回归：上一次 mutate 尚未返回时，100ms tick 不得叠加第二次写。
  // 变异 M10（删掉 `if (inFlight) return`）会让本条变红。
  resetTimers()
  let infCount = 0
  const pendingWrites = []
  const inFlightApp = boot({
    configForms: makeConfigForms({
      allowlistValue: { enabled: true, allowedModels: [
        { provider: 'magpie', model: 'auto/deepseek-flash' },
        { provider: 'zhipu', model: 'glm-5.3-flash' },
      ] },
      mutateImpl: () => {
        infCount += 1
        if (infCount === 1) return Promise.resolve(false)
        return new Promise((resolve) => { pendingWrites.push(resolve) })
      },
    }),
  })
  let im = mount(inFlightApp, slotProps())
  im = openMenu(inFlightApp, im)
  im = drill(inFlightApp, im, '模型')
  im = clickRow(inFlightApp, im, (row) => row.props.role === 'menuitemradio')
  await settle()
  check('慢 mutate 场景：首次拒绝后进入重试（1 个定时器）', fakeTimers.intervals.size, 1)
  await tickIntervals(1)
  check('慢 mutate 已经发起（第 2 次）', infCount, 2)
  await tickIntervals(3)
  check('mutate 未回 → 后续 tick 不叠加写入（inFlight 防护）', infCount, 2)
  for (const resolve of pendingWrites) resolve(true)
  await settle()
  check('挂起写入接受后定时器自清', fakeTimers.intervals.size, 0)

  // ── FIX14-1：单次 write 的 3000ms 超时 ──
  // Host bridge 挂死时 mutate 可能永不 settle；若只靠 inFlight 等它，
  // 重试 tick 会永远停在第一行 —— 既不会因改选自清，也到不了 30 次上限。
  // 正常成功路径必须立刻 clearTimeout（不能白留 3000ms 定时器）。
  resetTimers()
  const okTimeoutApp = boot({ configForms: makeConfigForms({
    allowlistValue: { enabled: true, allowedModels: [{ provider: 'magpie', model: 'auto/deepseek-flash' }] },
  }) })
  let okm = mount(okTimeoutApp, slotProps())
  okm = openMenu(okTimeoutApp, okm)
  okm = drill(okTimeoutApp, okm, '模型')
  clickRow(okTimeoutApp, okm, (row) => row.props.role === 'menuitemradio')
  await settle()
  check('FIX14-1 成功写入后无残留 timeout（clearTimeout）', fakeTimers.timeouts.size, 0)
  check('FIX14-1 成功写入后无重试 interval', fakeTimers.intervals.size, 0)

  // FIX14-1 回归：挂死写入期间改选，旧 interval 必须自清（sameRoute 先于 inFlight）。
  // 变异：把 sameRoute 检查移回 inFlight 判断之后 → 本条变红。
  resetTimers()
  let hangCount = 0
  const hangResolvers = []
  const hangApp = boot({
    configForms: makeConfigForms({
      allowlistValue: { enabled: true, allowedModels: [
        { provider: 'magpie', model: 'auto/deepseek-flash' },
        { provider: 'zhipu', model: 'glm-5.3-flash' },
      ] },
      mutateImpl: () => {
        hangCount += 1
        if (hangCount === 1) return Promise.resolve(false) // A 首次拒绝 → 进入重试
        if (hangCount === 2) return new Promise((resolve) => { hangResolvers.push(resolve) }) // A 重试挂死
        return Promise.resolve(true) // B 首次成功
      },
    }),
  })
  let hm = mount(hangApp, slotProps())
  hm = openMenu(hangApp, hm)
  hm = drill(hangApp, hm, '模型')
  const hangRadiosA = optionRows(hm.tree).filter((row) => row.props.role === 'menuitemradio')
  check('FIX14-1 挂死场景：模型子视图 2 个单选项', hangRadiosA.length, 2)
  hangRadiosA[0].props.onActivate()
  await settle()
  check('FIX14-1 挂死场景：A 首次拒绝后 1 个定时器', fakeTimers.intervals.size, 1)
  await tickIntervals(1)
  check('FIX14-1 挂死场景：A 重试写入已发起（第 2 次）', hangCount, 2)
  hm = rerenderAll(hangApp, hm, slotProps())
  hm = drill(hangApp, hm, '模型')
  const hangRadiosB = optionRows(hm.tree).filter((row) => row.props.role === 'menuitemradio')
  hangRadiosB[1].props.onActivate()
  await settle()
  check('FIX14-1 挂死场景：改选 B 后只剩 A 的 interval（B 首写成功）', fakeTimers.intervals.size, 1)
  const hangCountBefore = hangCount
  await tickIntervals(1)
  check('FIX14-1 挂死写入期间改选 → 旧 interval 自清（sameRoute 优先于 inFlight）',
    fakeTimers.intervals.size, 0)
  check('FIX14-1 自清 tick 不叠加新的 mutate', hangCount, hangCountBefore)
  for (const resolve of hangResolvers) resolve(true)
  await settle()

  // FIX14-1 回归：单次写超时 3000ms → 按 transport 失败处理并释放 inFlight。
  // 变异：删掉 writeWithTimeout 的超时（改回裸 write()）→ 本条变红。
  resetTimers()
  let timeoutCount = 0
  const timeoutApp = boot({
    configForms: makeConfigForms({
      allowlistValue: { enabled: true, allowedModels: [{ provider: 'magpie', model: 'auto/deepseek-flash' }] },
      mutateImpl: () => { timeoutCount += 1; return new Promise(() => {}) },
    }),
  })
  let tmo = mount(timeoutApp, slotProps())
  tmo = openMenu(timeoutApp, tmo)
  tmo = drill(timeoutApp, tmo, '模型')
  clickRow(timeoutApp, tmo, (row) => row.props.role === 'menuitemradio')
  await settle()
  check('FIX14-1 首次 write 挂死：3000ms 前不进入重试', fakeTimers.intervals.size, 0)
  check('FIX14-1 首次 write 已发起', timeoutCount, 1)
  await advanceTime(2999)
  check('FIX14-1 2999ms 仍未超时（不提前失败）', fakeTimers.intervals.size, 0)
  await advanceTime(1)
  check('FIX14-1 3000ms 超时 → 按失败进入重试（1 个定时器）', fakeTimers.intervals.size, 1)
  const timeoutCountBefore = timeoutCount
  await tickIntervals(1)
  check('FIX14-1 超时释放后重试能再次发起写入', timeoutCount, timeoutCountBefore + 1)
  await advanceTime(3000)
  await tickIntervals(1)
  check('FIX14-1 连续超时后 inFlight 均能回到 false（可继续发起）',
    timeoutCount, timeoutCountBefore + 2)

  // FIX14-1：超时也必须计入 30 次上限（不改变重试上限语义），最终自清 + 告警。
  resetTimers()
  let exhaustCount = 0
  const exhaustApp = boot({
    configForms: makeConfigForms({
      allowlistValue: { enabled: true, allowedModels: [{ provider: 'magpie', model: 'auto/deepseek-flash' }] },
      mutateImpl: () => { exhaustCount += 1; return new Promise(() => {}) },
    }),
  })
  let exm = mount(exhaustApp, slotProps())
  exm = openMenu(exhaustApp, exm)
  exm = drill(exhaustApp, exm, '模型')
  clickRow(exhaustApp, exm, (row) => row.props.role === 'menuitemradio')
  await settle()
  await advanceTime(3000)
  check('FIX14-1 超时场景：首次超时后进入重试', fakeTimers.intervals.size, 1)
  const exhaustWarns = []
  const originalWarnExhaust = console.warn
  console.warn = (...args) => { exhaustWarns.push(args.map(String).join(' ')) }
  try {
    for (let i = 0; i < 30; i += 1) {
      await tickIntervals(1)
      await advanceTime(3000)
    }
  } finally {
    console.warn = originalWarnExhaust
  }
  check('FIX14-1 30 次超时后重试定时器自清（上限语义不变）', fakeTimers.intervals.size, 0)
  check('FIX14-1 30 次超时共 31 次写尝试（首次 + 30 重试）', exhaustCount, 31)
  check('FIX14-1 30 次超时后无残留 timeout', fakeTimers.timeouts.size, 0)
  ok('FIX14-1 30 次超时后 console.warn（transport）',
    exhaustWarns.some((s) => s.includes('Host did not accept')))

  // ── FIX15-1（C1）：Host 挂死时总预算 3000ms，不再 30 × 3s ≈ 90s ──
  // 首次写入 3s 超时后预算即耗尽：下一次重试 tick 立即 stopTimer + reportExhausted，
  // 整个挂死场景只发生 1 次 mutate。变异：删掉 tick 里的 RETRY_BUDGET_MS 检查 → 本条变红。
  resetTimers()
  useFakeDateNow()
  try {
    let budgetCount = 0
    const budgetApp = boot({
      configForms: makeConfigForms({
        allowlistValue: { enabled: true, allowedModels: [{ provider: 'magpie', model: 'auto/deepseek-flash' }] },
        mutateImpl: () => { budgetCount += 1; return new Promise(() => {}) },
      }),
    })
    let bm = mount(budgetApp, slotProps())
    bm = openMenu(budgetApp, bm)
    bm = drill(budgetApp, bm, '模型')
    clickRow(budgetApp, bm, (row) => row.props.role === 'menuitemradio')
    await settle()
    check('FIX15-1 挂死场景：首次写入已发起', budgetCount, 1)
    check('FIX15-1 挂死场景：3s 前不进入重试', fakeTimers.intervals.size, 0)
    await advanceTime(2999)
    check('FIX15-1 挂死场景：2999ms 仍未结束（不提前误判）', fakeTimers.intervals.size, 0)
    const budgetWarns = []
    const originalWarnBudget = console.warn
    console.warn = (...args) => { budgetWarns.push(args.map(String).join(' ')) }
    try {
      await advanceTime(1)
      check('FIX15-1 挂死场景：3000ms 超时后进入重试定时器', fakeTimers.intervals.size, 1)
      await tickIntervals(1)
    } finally {
      console.warn = originalWarnBudget
    }
    check('FIX15-1 挂死场景：预算耗尽后重试定时器自清', fakeTimers.intervals.size, 0)
    check('FIX15-1 挂死场景：只尝试了 1 次写（不再每 3s 重写 30 次）', budgetCount, 1)
    ok('FIX15-1 挂死场景：transport 耗尽告警仍触发',
      budgetWarns.some((s) => s.includes('Host did not accept')))
  } finally {
    restoreRealDateNow()
  }

  // FIX15-1（C1 边界）：正常但较慢的 Host（2.9s 成功）不能被 3s 预算误伤。
  resetTimers()
  useFakeDateNow()
  try {
    let slowCount = 0
    let resolveSlow
    const slowApp = boot({
      configForms: makeConfigForms({
        allowlistValue: { enabled: true, allowedModels: [{ provider: 'magpie', model: 'auto/deepseek-flash' }] },
        mutateImpl: () => { slowCount += 1; return new Promise((resolve) => { resolveSlow = resolve }) },
      }),
    })
    let sm = mount(slowApp, slotProps())
    sm = openMenu(slowApp, sm)
    sm = drill(slowApp, sm, '模型')
    clickRow(slowApp, sm, (row) => row.props.role === 'menuitemradio')
    await settle()
    check('FIX15-1 慢 Host：首次写入已发起', slowCount, 1)
    await advanceTime(2900)
    check('FIX15-1 慢 Host：2.9s 时无重试 interval', fakeTimers.intervals.size, 0)
    resolveSlow(true)
    await settle()
    check('FIX15-1 慢 Host：2.9s 成功仍算成功（只 1 次写）', slowCount, 1)
    check('FIX15-1 慢 Host：成功后无重试 interval', fakeTimers.intervals.size, 0)
    check('FIX15-1 慢 Host：成功后无残留 timeout', fakeTimers.timeouts.size, 0)
  } finally {
    restoreRealDateNow()
  }

  // ── FIX15-1（C2）：旧 attempt 的迟到 resolve 不得改写 lastFailure / 诊断 ──
  // 构造：第 1 次 mutate 挂起 → 3s 超时（写 transport）→ 重试 tick 发起第 2 次 mutate
  // → 此时 resolve 第 1 次的 promise true。若没有 attempt 序号，旧 write 会把
  // lastFailure 清成 undefined 并写 'ok' 诊断，耗尽告警随之静默。
  resetTimers()
  let lateCount = 0
  let resolveLate
  const lateStorage = makeStorage({ 'dsh.subagentRouteBadge.debug': '1' })
  const lateApp = boot({
    storage: lateStorage,
    configForms: makeConfigForms({
      allowlistValue: { enabled: true, allowedModels: [{ provider: 'magpie', model: 'auto/deepseek-flash' }] },
      mutateImpl: () => {
        lateCount += 1
        if (lateCount === 1) return new Promise((resolve) => { resolveLate = resolve })
        if (lateCount === 2) return new Promise(() => {})
        return Promise.reject(new Error('transport down'))
      },
    }),
  })
  let lm = mount(lateApp, slotProps())
  lm = openMenu(lateApp, lm)
  lm = drill(lateApp, lm, '模型')
  clickRow(lateApp, lm, (row) => row.props.role === 'menuitemradio')
  await settle()
  check('FIX15-1 迟到 resolve 场景：首次写已发起', lateCount, 1)
  await advanceTime(3000)
  check('FIX15-1 迟到 resolve 场景：超时后进入重试', fakeTimers.intervals.size, 1)
  await tickIntervals(1)
  check('FIX15-1 迟到 resolve 场景：旧 attempt 之上已发起新 attempt', lateCount, 2)
  const diagBefore = JSON.parse(lateStorage.map.get('dsh.subagentRouteBadge.diag')).stage
  check('FIX15-1 迟到 resolve 场景：新 attempt 诊断已就绪', diagBefore, 'attempt')
  resolveLate(true)
  await settle()
  const diagAfter = JSON.parse(lateStorage.map.get('dsh.subagentRouteBadge.diag'))
  check('FIX15-1 迟到 resolve 不改写诊断（仍为 attempt，不是 ok）', diagAfter.stage, 'attempt')
  ok('FIX15-1 迟到 resolve 不写成功诊断', diagAfter.stage !== 'ok')
  // 继续把重试耗尽，确认 transport 告警仍会触发（迟到成功没有吞掉告警通道）。
  const lateWarns = []
  const originalWarnLate = console.warn
  console.warn = (...args) => { lateWarns.push(args.map(String).join(' ')) }
  try {
    await advanceTime(3000)
    for (let i = 0; i < 30; i += 1) {
      await tickIntervals(1)
      await advanceTime(3000)
    }
  } finally {
    console.warn = originalWarnLate
  }
  ok('FIX15-1 迟到 resolve 后耗尽告警仍触发（transport）',
    lateWarns.some((s) => s.includes('Host did not accept')))

  // ── FIX15-1（C3）：卸载时清理 pending setTimeout ──
  resetTimers()
  const unmountTimeoutApp = boot({
    configForms: makeConfigForms({
      allowlistValue: { enabled: true, allowedModels: [{ provider: 'magpie', model: 'auto/deepseek-flash' }] },
      mutateImpl: () => new Promise(() => {}),
    }),
  })
  let um = mount(unmountTimeoutApp, slotProps())
  um = openMenu(unmountTimeoutApp, um)
  um = drill(unmountTimeoutApp, um, '模型')
  clickRow(unmountTimeoutApp, um, (row) => row.props.role === 'menuitemradio')
  await settle()
  check('FIX15-1 卸载前存在 pending timeout', fakeTimers.timeouts.size, 1)
  for (const entry of unmountTimeoutApp.disposers.slice()) {
    if (typeof entry.disposer === 'function') entry.disposer()
  }
  check('FIX15-1 卸载后 pending timeout 已清理', fakeTimers.timeouts.size, 0)
  ok('FIX15-1 卸载清理确实走了 clearTimeout', fakeTimers.timeoutsCleared >= 1)

  resetTimers()
  const ALLOW = { enabled: true, allowedModels: [
    { provider: 'magpie', model: 'auto/deepseek-flash' }, { provider: 'zhipu', model: 'glm-5.3-flash' },
  ] }
  const staleApp = boot({ configForms: makeConfigForms({ bridge: false, allowlistValue: ALLOW }) })
  let s = mount(staleApp, slotProps())
  s = openMenu(staleApp, s)
  s = drill(staleApp, s, '模型')
  const radiosA = optionRows(s.tree).filter((row) => row.props.role === 'menuitemradio')
  check('模型子视图有 2 个单选项（A 阶段）', radiosA.length, 2)
  radiosA[0].props.onActivate()
  await settle()
  check('选 A 后 1 个定时器', fakeTimers.intervals.size, 1)
  s = rerenderAll(staleApp, s, slotProps())
  s = drill(staleApp, s, '模型')
  const radios = optionRows(s.tree).filter((row) => row.props.role === 'menuitemradio')
  check('模型子视图有 2 个单选项', radios.length, 2)
  radios[1].props.onActivate()
  await settle()
  check('选 B 后 2 个定时器（各自私有）', fakeTimers.intervals.size, 2)
  await tickIntervals(1)
  check('A 的定时器在 tick 后自清（发现选择已变）', fakeTimers.intervals.size, 1)
  check('localStorage 保留的是 B（不是被放弃的 A）',
    JSON.parse(staleApp.storage.map.get('dsh.subagentRouteBadge.selection:session-1')),
    { provider: 'zhipu', model: 'glm-5.3-flash' })
}
// ════════════════════════════════════════════════════════════════
// [9] 安全面
// ════════════════════════════════════════════════════════════════
console.log('\n[9] 安全面')
{
  const md = makeModelDirectories(groupsWith())
  const app = boot({ modelDirectories: md, configForms: makeConfigForms({ allowlistValue: { enabled: true, allowedModels: [{ provider: 'magpie', model: 'auto/deepseek-flash' }] } }) })
  let m = mount(app, slotProps())
  m = openMenu(app, m)
  m = drill(app, m, '模型')
  clickRow(app, m, (r) => r.props.role === 'menuitemradio')
  check('全程未调用 directory.select()', md.selectCalls(), 0)
  // 注释里明确写了「绝不调用 .select()」，那是设计说明不是调用，故先剥注释。
  const codeOnly = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  check('代码里不出现 .select( 调用（注释除外）', (codeOnly.match(/\.select\s*\(/g) ?? []).length, 0)
  ok('源码不出现 dangerouslySetInnerHTML', !source.includes('dangerouslySetInnerHTML'))
  ok('源码不出现 innerHTML 赋值', !/\.innerHTML\s*=/.test(source))
  ok('源码不出现 eval(', !/\beval\s*\(/.test(source))
  ok('源码不出现 new Function(', !/new\s+Function\s*\(/.test(source))

  const evil = '<img src=x onerror=alert(1)>'
  const evilApp = boot({
    configForms: makeConfigForms({ allowlistValue: { enabled: true, allowedModels: [{ provider: evil, model: evil }] } }),
    storage: makeStorage({ 'dsh.subagentRouteBadge.selection': JSON.stringify({ provider: evil, model: evil }) }),
  })
  const evilM = mount(evilApp, slotProps())
  const trig = byTestId(evilM.tree, 'subagent-route-badge')
  check('恶意路由作为字符串子节点（非元素）', typeof trig.children[1].children[0], 'string')
  // 【变更 NEW-12】原期望值是裸路由（'evil/evil'）；手动选择态现在带「子代理模型:」前缀。
  check('恶意字符串原样保留在文本里（由 React 转义）', trig.children[1].children[0], '子代理模型: ' + evil + '/' + evil)
  const evilO = openMenu(evilApp, evilM)
  const evilDr = drill(evilApp, evilO, '模型')
  const evilRows = optionRows(evilDr.tree)
  ok('模型行 label 也是字符串（非元素）',
    evilRows.slice(1).every((r) => typeof r.props.label === 'string'))
  check('菜单里没有注入的 img 元素',
    findAll(evilDr.tree, (e) => e.type === 'img').length, 0)

  const api = evilApp.window.__DSH_SUBAGENT_ROUTE_BADGE__
  api.register({ id: 'boom', order: 1, resolve() { throw new Error('boom') } })
  let survived = true
  try { mount(evilApp, slotProps()) } catch { survived = false }
  check('provider.resolve 抛错不打断渲染', survived, true)

  const diagStorage = makeStorage()
  const diagApp = boot({ storage: diagStorage })
  check('默认不写诊断键（避免污染 leveldb）',
    diagStorage.map.has('dsh.subagentRouteBadge.diag'), false)
  const diagApi = diagApp.window.__DSH_SUBAGENT_ROUTE_BADGE__
  check('无记录时 diagnostics() 返回 null', diagApi.diagnostics(), null)
  diagStorage.map.set('dsh.subagentRouteBadge.diag', 'broken-json')
  check('脏诊断数据 → null（不崩）', diagApi.diagnostics(), null)
  diagApi.clearDiagnostics()
  check('clearDiagnostics 移除键', diagStorage.map.has('dsh.subagentRouteBadge.diag'), false)
}

// ════════════════════════════════════════════════════════════════
// [10] 已修复缺陷回归（P1-1 / P1-2 / P1-3 断言已翻转）+ 仍存在的已知缺陷
// ════════════════════════════════════════════════════════════════
console.log('\n[10] 已修复缺陷回归与仍存缺陷')
{
  // ── P1-1（已修复）：sessionRoutes === undefined = 只能继承父路由，不是无限制 ──
  // 官方 subagentModelSelectionPolicy 的 JSDoc 原文：
  //   "undefined to restrict selection to the parent route"
  // 行为回归见 [4]（无策略 + 选了非父路由 → 红；无策略 + 选了父路由本身 → 绿，
  // 对齐官方 assertAllowedModelSelection 的「policy undefined 时允许显式选择父路由」）。
  // 这里再钉源码判据，防止修复被回退成旧写法。
  ok('源码不再出现「sessionRoutes === undefined 视为无限制」的旧判据',
    !/sessionRoutes === undefined/.test(source))
  check('sessionRoutes 判据改成 Array.isArray（resolve + 模型列表两处）',
    (source.match(/Array\.isArray\(sessionRoutes\)/g) ?? []).length, 2)

  // ── P1-2（已修复）：enabled 字段必须读取 ──
  // 官方 Host 侧只在 enabled === true 时把 allowedModels 写进会话策略；
  // 关掉开关后若仍把白名单当可选，UI 就是直接说谎。
  const disabledApp = boot({
    configForms: makeConfigForms({ allowlistValue: { enabled: false, allowedModels: [
      { provider: 'magpie', model: 'auto/deepseek-flash' },
    ] } }),
    storage: makeStorage({ 'dsh.subagentRouteBadge.selection': JSON.stringify({ provider: 'magpie', model: 'auto/deepseek-flash' }) }),
  })
  // 注意：本用例用**空的会话策略**（policy: []）代表「本会话确实没有授权」。
  // 不能用 policy: null —— 修复 tone 判据（R2）后，无策略时官方允许
  // 「显式选择 == 父路由」，此时该路由是**真能委派**的，徽标应为绿；
  // 对应正向矩阵见 [12] ①。
  const disabledM = mount(disabledApp, slotProps({ policy: [] }))
  const disabledO = openMenu(disabledApp, disabledM)
  const disabledTrigger = byTestId(disabledO.tree, 'subagent-route-badge')
  check('enabled=false → 白名单不再作为可选数据源（长度 0）',
    disabledM.badgeProps.allowlist.length, 0)
  check('enabled=false + 本会话未授权 → 徽标红点（诚实降级，不再假装绿）',
    disabledTrigger.children[0].props.style.background, '#d92d20')
  ok('enabled=false → 徽标 title 说明「官方已关闭」',
    String(disabledTrigger.props.title).includes('官方已关闭'))
  ok('enabled=false → 菜单明确显示「官方已关闭」而不是「白名单为空」',
    texts(disabledO.tree).some((s) => s.includes('官方已关闭')))
  ok('enabled=false → 菜单不再显示「白名单为空」',
    !texts(disabledO.tree).some((s) => s.includes('白名单为空')))
  check('源码读取 enabled 字段（白名单判定 + 开关状态至少两处）',
    (source.match(/\.enabled\b/g) ?? []).length >= 2, true)

  // 运行时切换开关：enabled 必须参与缓存键，否则列表内容不变时 snapshot 引用不变，
  // useSyncExternalStore 不会重渲染，界面会停在「打开」状态。
  const toggleCf = makeConfigForms({ allowlistValue: { enabled: true, allowedModels: [
    { provider: 'magpie', model: 'auto/deepseek-flash' },
  ] } })
  const toggleApp = boot({ configForms: toggleCf })
  const toggleM = mount(toggleApp, slotProps())
  check('开关打开时白名单可读', toggleM.badgeProps.allowlist.length, 1)
  toggleCf.setValue({ enabled: false, allowedModels: [{ provider: 'magpie', model: 'auto/deepseek-flash' }] })
  const toggleM2 = rerenderAll(toggleApp, toggleM, slotProps())
  check('运行时关闭开关 → 白名单归零', toggleM2.badgeProps.allowlist.length, 0)
  check('运行时关闭开关 → allowlistEnabled=false', toggleM2.badgeProps.allowlistEnabled, false)

  // ── P1-3（已修复）：write() 必须等 mutate 的真实结果 ──
  // 官方 ConfigForm.mutate(): Promise<boolean>，false = Host 拒绝。
  // 旧实现「调用后立刻 return true」→ 拒绝被当成成功：不重试、不告警、本地与 Host 分叉。
  resetTimers()
  const refuseApp = boot({
    configForms: makeConfigForms({
      allowlistValue: { enabled: true, allowedModels: [{ provider: 'magpie', model: 'auto/deepseek-flash' }, { provider: 'zhipu', model: 'glm-5.3-flash' }] },
      mutateImpl: () => Promise.resolve(false),
    }),
  })
  let rm = mount(refuseApp, slotProps())
  rm = openMenu(refuseApp, rm)
  rm = drill(refuseApp, rm, '模型')
  clickRow(refuseApp, rm, (row) => row.props.role === 'menuitemradio')
  await settle()
  check('Host 拒绝（mutate→false）→ 走失败路径：进入重试（1 个定时器）',
    fakeTimers.intervals.size, 1)
  check('Host 拒绝时 localStorage 保留本地选择（本地意图，Host 侧由重试兜底）',
    refuseApp.storage.map.has('dsh.subagentRouteBadge.selection:session-1'), true)
  const warns = []
  const originalWarn = console.warn
  console.warn = (...args) => { warns.push(args.map(String).join(' ')) }
  try {
    await tickIntervals(31)
  } finally {
    console.warn = originalWarn
  }
  check('30 次仍被拒 → 重试定时器自清', fakeTimers.intervals.size, 0)
  ok('30 次仍被拒 → console.warn（不依赖 debug 开关）',
    warns.some((s) => s.includes('Host did not accept')))

  // mutate 的 rejection（传输失败）同样不得被当成成功
  resetTimers()
  const transportApp = boot({
    configForms: makeConfigForms({
      allowlistValue: { enabled: true, allowedModels: [{ provider: 'magpie', model: 'auto/deepseek-flash' }] },
      mutateImpl: () => Promise.reject(Object.assign(new Error('transport down'), { code: 'TRANSPORT' })),
    }),
  })
  let tm = mount(transportApp, slotProps())
  tm = openMenu(transportApp, tm)
  tm = drill(transportApp, tm, '模型')
  clickRow(transportApp, tm, (row) => row.props.role === 'menuitemradio')
  await settle()
  check('mutate 抛错（传输失败）→ 也进入重试', fakeTimers.intervals.size, 1)

  // ── 【变更 W1-F-08 / W7-011】react-dom 降级（原为「已知缺陷」断言）──
  //
  // 原断言（把缺陷钉成现状）：
  //   check('react-dom 缺失 → factory 整体抛错（缺陷：无降级）', factoryThrew, true)
  //   ok('primitives 缺失有降级，react-dom 没有', /try...require('react-dom')/.test(source) === false)
  // 修复后：react-dom 也 try/catch 降级，缺失时插件照常加载、菜单退回非 portal。
  let factoryThrew = false
  let noReactDomApp
  try { noReactDomApp = boot({ withReactDom: false }) } catch { factoryThrew = true }
  check('react-dom 缺失 → factory 不再抛错（有降级）', factoryThrew, false)
  ok('源码：react-dom require 被 try/catch 包住',
    /try\s*\{[\s\S]{0,200}require\('react-dom'\)/.test(source) === true)
  const noPortal = mount(noReactDomApp, slotProps())
  ok('react-dom 缺失 → 仍挂载出徽标（trigger 存在）',
    byTestId(noPortal.tree, 'subagent-route-badge') !== undefined)
  const noPortalMenu = openMenu(noReactDomApp, noPortal)
  ok('react-dom 缺失 → 菜单就地渲染（非 portal 分支）',
    findAll(noPortalMenu.tree, (e) => e.type === '__PORTAL__').length === 0)

  // ── 【变更 W7-011 / P3-1】跨标签页同步（原断言「源码没有 storage 事件监听」）──
  ok('源码注册了 storage 事件监听',
    /addEventListener\(\s*['"]storage/.test(source) === true)
  {
    const storage = makeStorage({ 'dsh.subagentRouteBadge.selection:session-1': JSON.stringify({ provider: 'magpie', model: 'auto/deepseek-flash' }) })
    const crossApp = boot({ storage })
    const cm = mount(crossApp, slotProps())
    check('跨标签页前置：本页读到原选择', cm.badgeProps.selectedRoute?.model, 'auto/deepseek-flash')
    // 另一个标签页改了同一个键（浏览器只给「本页之外的写入」派发 storage 事件）
    storage.map.set('dsh.subagentRouteBadge.selection:session-1', JSON.stringify({ provider: 'zhipu', model: 'glm-5.3-flash' }))
    crossApp.window.dispatch('storage', { key: 'dsh.subagentRouteBadge.selection:session-1' })
    const cm2 = rerenderAll(crossApp, cm, slotProps())
    check('storage 事件 → 本页选择随之更新（跨标签页同步）', cm2.badgeProps.selectedRoute?.model, 'glm-5.3-flash')
    ok('storage 事件 → 确实通知了 store 订阅者（触发重渲染）',
      (bucket('shell').storeNotifications ?? []).some((n) => n > 0))
    check('window storage 监听只注册一个', crossApp.window.listenerCount('storage'), 1)
    for (const entry of crossApp.disposers.slice()) {
      if (typeof entry.disposer === 'function') entry.disposer()
    }
    check('插件卸载 → window storage 监听被解绑', crossApp.window.listenerCount('storage'), 0)
  }
}
// ════════════════════════════════════════════════════════════════
// [11] 官方模型名显示（nameIndex → 徽标主行 / 菜单两行样式）
//
// P3 回归：此前「徽标显示官方模型名」这条逻辑**零鉴别测试**——
// 变异 `const display = undefined` 后 227 条全绿。下面按
// 「目录有 name / 目录缺失 / 查不到 / name 为空串 / 带 effort」五种输入
// 钉住显示结果，并把全路由仍可在 title 里看到一并钉住。
// ════════════════════════════════════════════════════════════════
console.log('\n[11] 官方模型名显示')
{
  const M1 = { provider: 'magpie', model: 'auto/deepseek-flash' }
  const ALLOW = { enabled: true, allowedModels: [M1] }
  const selected = (route) => makeStorage({ 'dsh.subagentRouteBadge.selection': JSON.stringify(route) })
  const OFFICIAL = 'DeepSeek Flash（官方名）'
  const official = makeModelDirectories(groupsWith({ providerName: 'Magpie', modelName: OFFICIAL }))
  const labelOf = (tree) => byTestId(tree, 'subagent-route-badge').children[1].children[0]

  const app = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW }), modelDirectories: official, storage: selected(M1) })
  const m = mount(app, slotProps({ policy: [M1] }))
  const trigger = byTestId(m.tree, 'subagent-route-badge')
  check('nameIndex 存下 model.name', m.badgeProps.nameIndex.get('magpie\u0000auto/deepseek-flash').modelName, OFFICIAL)
  check('nameIndex 存下 group.name', m.badgeProps.nameIndex.get('magpie\u0000auto/deepseek-flash').providerName, 'Magpie')
  // 【变更 NEW-12】手动选择态统一加「子代理模型:」前缀（与继承态一致）。
  check('目录有 model.name → 徽标主行显示官方名（带前缀）', labelOf(m.tree), '子代理模型: ' + OFFICIAL)
  ok('徽标主行不是 provider/model 字符串', labelOf(m.tree) !== 'magpie/auto/deepseek-flash')
  ok('完整路由仍在 title（悬停可见）', String(trigger.props.title).includes('magpie/auto/deepseek-flash'))
  ok('aria-label 用官方名', String(trigger.props['aria-label']).includes(OFFICIAL))

  const o = openMenu(app, m)
  const row = optionRows(drill(app, o, '模型').tree).find((entry) => entry.props.role === 'menuitemradio')
  check('菜单模型行主行显示官方名', row.props.label, OFFICIAL)
  check('菜单模型行次行 = group.name · provider/model', row.props.hint, 'Magpie · magpie/auto/deepseek-flash')

  // 目录服务缺失 → provider/model 兜底
  const noCatApp = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW }), injectModelDirectories: false, storage: selected(M1) })
  const noCatM = mount(noCatApp, slotProps({ policy: [M1] }))
  // 【变更 NEW-12】同上：期望值加前缀，判据本身不变（回退 provider/model）。
  check('目录缺失 → 徽标回退 provider/model（带前缀）', labelOf(noCatM.tree), '子代理模型: magpie/auto/deepseek-flash')

  // 目录存在但查不到该模型 → provider/model 兜底
  const otherCat = makeModelDirectories(groupsWith({ model: 'other-model', modelName: 'Other' }))
  const otherApp = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW }), modelDirectories: otherCat, storage: selected(M1) })
  const otherM = mount(otherApp, slotProps({ policy: [M1] }))
  // 【变更 NEW-12】同上。
  check('目录查不到该模型 → 徽标回退 provider/model（带前缀）', labelOf(otherM.tree), '子代理模型: magpie/auto/deepseek-flash')

  // name 为空串 → 回退模型 id（不是空串，也不是 provider/model）
  const emptyName = makeModelDirectories(groupsWith({ providerName: '', modelName: '' }))
  const emptyApp = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW }), modelDirectories: emptyName, storage: selected(M1) })
  const emptyM = mount(emptyApp, slotProps({ policy: [M1] }))
  // 【变更 NEW-12】同上。
  check('model.name 为空串 → 回退 model.id（带前缀）', labelOf(emptyM.tree), '子代理模型: auto/deepseek-flash')
  const emptyRow = optionRows(drill(emptyApp, openMenu(emptyApp, emptyM), '模型').tree)
    .find((entry) => entry.props.role === 'menuitemradio')
  check('group.name 为空串 → 菜单次行回退 provider id', emptyRow.props.hint, 'magpie · magpie/auto/deepseek-flash')

  // effort 不占主行：主行仍是官方模型名，effort 只在 title
  const withEffort = makeStorage({
    'dsh.subagentRouteBadge.selection': JSON.stringify({ ...M1, reasoningEffort: 'high' }),
  })
  const effortApp = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW }), modelDirectories: official, storage: withEffort })
  const effortM = mount(effortApp, slotProps({ policy: [M1] }))
  // 【变更 NEW-12】同上：effort 仍不占主行（主行只有前缀 + 官方模型名）。
  check('有 effort 时主行仍只显示官方模型名（带前缀）', labelOf(effortM.tree), '子代理模型: ' + OFFICIAL)
  ok('effort 只出现在 title', String(byTestId(effortM.tree, 'subagent-route-badge').props.title).includes('effort=high'))
}

// ════════════════════════════════════════════════════════════════
// [12] tone 判据：会话授权优先（P2-3 修复）
//
// 官方契约（app.asar 原码）：
//   model-selection-settings.ts:59-75 只在会话创建时采样白名单写进会话日志；
//   model-selection.ts:136-150 委派时**只**校验会话策略（不读当前设置/开关）。
// 所以「本会话可委派」必须压过「设置里没有」「开关关闭」：
//   tone = usableHere ? 'on' : 'off'
// 不可委派时的文案按用户可行动顺序：官方开关 → 设置里没有 → 需开新会话。
// ════════════════════════════════════════════════════════════════
console.log('\n[12] tone 判据：会话授权优先')
{
  const M1 = { provider: 'magpie', model: 'auto/deepseek-flash' }
  const M2 = { provider: 'zhipu', model: 'glm-5.3-flash' }
  const selected = (route) => makeStorage({ 'dsh.subagentRouteBadge.selection': JSON.stringify(route) })
  const probe = (app, overrides) => {
    const mounted = openMenu(app, mount(app, slotProps(overrides)))
    const trigger = byTestId(mounted.tree, 'subagent-route-badge')
    return {
      mounted,
      color: trigger.children[0].props.style.background,
      title: String(trigger.props.title),
    }
  }
  const parent = (route) => ({ modelSelection: { next: route, lastUsed: null } })

  // ① 官方开关关闭 + 本会话仍授权 → 绿（usableHere 救回红点；旧判据在此为红）
  const offAuthorizedApp = boot({
    configForms: makeConfigForms({ allowlistValue: { enabled: false, allowedModels: [M1] } }),
    storage: selected(M1),
  })
  const offAuthorized = probe(offAuthorizedApp, { ...parent(M2), policy: [M1] })
  check('开关关闭 + 本会话授权 → 绿（旧判据误报红）', offAuthorized.color, '#2e7d32')
  check('开关关闭但可用 → title 只给全路由，不谎称不可用', offAuthorized.title, 'magpie/auto/deepseek-flash')
  ok('开关关闭但可用 → 菜单仍提示「官方已关闭」（解释列表为空）',
    texts(offAuthorized.mounted.tree).some((text) => text.includes('官方已关闭')))

  // ② 设置里已移除 + 本会话仍授权 → 绿；菜单列表仍对齐设置（不把已授权项塞回来）
  const removedApp = boot({
    configForms: makeConfigForms({ allowlistValue: { enabled: true, allowedModels: [M2] } }),
    storage: selected(M1),
  })
  const removed = probe(removedApp, { ...parent(M2), policy: [M1] })
  check('设置移除但本会话授权 → 绿（usableHere 优先于 inConfig）', removed.color, '#2e7d32')
  check('设置移除但可用 → title 不出现「不在白名单」', removed.title.includes('不在白名单'), false)
  const removedRows = optionRows(drill(removedApp, removed.mounted, '模型').tree)
    .filter((row) => row.props.role === 'menuitemradio')
  check('菜单仍以设置为数据源（只列设置里的 1 条）', removedRows.length, 1)
  check('菜单不把「设置里没有但本会话授权」的项塞回来',
    removedRows[0].props.title.startsWith('zhipu/glm-5.3-flash'), true)

  // ③ 未授权 + 开关关闭 + 不在设置 → 红，文案先说「官方已关闭」（不能误导成「不在白名单」）
  const offRedApp = boot({
    configForms: makeConfigForms({ allowlistValue: { enabled: false, allowedModels: [M1] } }),
    storage: selected(M1),
  })
  const offRed = probe(offRedApp, parent(M2))
  check('开关关闭 + 未授权 → 红', offRed.color, '#d92d20')
  ok('不可用原因优先说「官方开关已关闭」', offRed.title.includes('官方已关闭'))
  check('不把开关关闭误报成「不在白名单」', offRed.title.includes('不在白名单'), false)

  // ④ 在设置里、但本会话未授权 → 红 + 「需开新会话」
  const frozenApp = boot({
    configForms: makeConfigForms({ allowlistValue: { enabled: true, allowedModels: [M1] } }),
    storage: selected(M1),
  })
  const frozen = probe(frozenApp, { ...parent(M1), policy: [] })
  check('本会话未授权 → 红', frozen.color, '#d92d20')
  ok('本会话未授权 → 提示「需开新会话」', frozen.title.includes('需开新会话'))
  check('本会话未授权 → 不说「不在白名单」', frozen.title.includes('不在白名单'), false)

  // ⑤ 设置里也没有 + 本会话未授权 → 红 + 「不在白名单」
  const absentApp = boot({
    configForms: makeConfigForms({ allowlistValue: { enabled: true, allowedModels: [M2] } }),
    storage: selected(M1),
  })
  const absent = probe(absentApp, parent(M2))
  check('不在设置且未授权 → 红', absent.color, '#d92d20')
  ok('不在设置且未授权 → 提示「不在白名单」', absent.title.includes('不在白名单'))

  // ⑥ 源码护栏：颜色只由 usableHere 决定；旧判据与旧的文案优先级不得回退
  ok('源码：tone 只由 usableHere 决定',
    /tone:\s*usableHere\s*\?\s*'on'\s*:\s*'off'/.test(source))
  ok('源码：旧的 !selectionOff && inConfig && usableHere 判据已删除',
    !/!selectionOff\s*&&\s*inConfig\s*&&\s*usableHere/.test(source))
  ok('源码：不可用文案顺序为 selectionOff → !inConfig → sessionOnly',
    /: selectionOff\s*\n\s*\?\s*t\('menu\.selectionOff'\)\s*\n\s*:\s*!inConfig\s*\n\s*\?\s*t\('menu\.notAllowed'\)\s*\n\s*:\s*t\('menu\.sessionOnly'\)/.test(source))
}

// ════════════════════════════════════════════════════════════════
// [13] 选择桥接启动对账（P2-4）与 effort 纠正写（P2-3）
// ════════════════════════════════════════════════════════════════
console.log('\n[13] 选择桥接启动对账与 effort 纠正写')
{
  resetTimers()
  const SESS_KEY = (id) => 'dsh.subagentRouteBadge.selection:' + id
  const tableOf = (cf) => {
    const raw = cf.form.getSnapshot().value.sessions
    return typeof raw === 'string' && raw !== '' ? JSON.parse(raw) : {}
  }

  // P2-4：Host 侧本会话条目丢失（profile 重置/换机），localStorage 仍留选择
  // → 挂载时静默重推一次，不再「徽标绿、委派静默走继承」。
  {
    const route = { provider: 'magpie', model: 'auto/deepseek-flash' }
    const cf = makeConfigForms({ allowlistValue: { enabled: true, allowedModels: [route] } })
    const app = boot({
      configForms: cf,
      modelDirectories: makeModelDirectories(groupsWith()),
      storage: makeStorage({ [SESS_KEY('session-1')]: JSON.stringify(route) }),
    })
    check('P2-4 前置：Host 起始无 sessions 表', cf.form.getSnapshot().value.sessions, '')
    mount(app, slotProps())
    await settle(); await settle()
    check('P2-4：挂载后本会话选择被重推进 Host', tableOf(cf)['session-1'], { ...route, effort: '' })
  }

  // P2-3：目录已加载且**明确不含**所存 effort → 对账把它降级为空并重推 Host，
  // 使徽标「委派时不带 reasoning_effort」与实际注入参数一致。
  {
    const route = { provider: 'magpie', model: 'm', reasoningEffort: 'max' }
    const md = makeModelDirectories([{ id: 'magpie', name: 'magpie', models: [
      { id: 'm', name: 'M', reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }], defaultEffort: 'low' } },
    ] }])
    const cf = makeConfigForms({ allowlistValue: { enabled: true, allowedModels: [{ provider: 'magpie', model: 'm' }] } })
    const app = boot({
      configForms: cf, modelDirectories: md,
      storage: makeStorage({ [SESS_KEY('session-1')]: JSON.stringify(route) }),
    })
    const m = mount(app, slotProps())
    check('P2-3 前置：失效 effort 显示为未生效（selectedEffort undefined）', m.badgeProps.selectedEffort, undefined)
    await settle(); await settle()
    check('P2-3：失效 effort 被对账降级为空后写入 Host', tableOf(cf)['session-1'], { provider: 'magpie', model: 'm', effort: '' })
  }

  // P2-3 反例：目录服务缺失（无从判断 effort 是否合法）→ 不得误删合法 effort。
  {
    const route = { provider: 'magpie', model: 'm', reasoningEffort: 'high' }
    const cf = makeConfigForms({ allowlistValue: { enabled: true, allowedModels: [{ provider: 'magpie', model: 'm' }] } })
    const app = boot({
      configForms: cf, injectModelDirectories: false,
      storage: makeStorage({ [SESS_KEY('session-1')]: JSON.stringify(route) }),
    })
    mount(app, slotProps())
    await settle(); await settle()
    check('P2-3 反例：目录缺失时保留合法 effort（不误删）', tableOf(cf)['session-1'], { provider: 'magpie', model: 'm', effort: 'high' })
  }
}


// ════════════════════════════════════════════════════════════════
// [14] /tier 命令 → 徽标采纳（Host sessions 表 → 本地选择）
//
// /tier 命令直接写 Host settings 的 sessions 表：
//   sessions[sessionId] = { provider, model, effort, updatedBy: 'tier-command' }
// 徽标的选择存储在 localStorage（Host 条目只是镜像），所以命令写入的这条
// 必须**反向同步**：徽标 UI 采纳它。钉住的判据：
//   ① 本地无选择 + 挂载时已有 tier 条目 → 采纳（selectedRoute 变 + localStorage 落键）
//   ② 挂载后经真实 subscribe 收到 tier 条目 → 采纳；重复通知幂等（无空写）
//   ③ 无 updatedBy 的条目（含本插件自己写的形状）→ 绝不采纳、不覆盖本地
//   ④ 其它会话的 tier 条目 → 本会话不受影响
//   ⑤ sessions 清空 / 无效 JSON / 缺字段 / 数组 / null → 不崩、本地不被改写
//   ⑥ 表单缺 getSnapshot/subscribe、桥接缺失 → 静默降级（不订阅、不崩）
//   ⑦ 会话 id 为空 → effect 早退（不订阅、不采纳）
// ════════════════════════════════════════════════════════════════
console.log('\n[14] /tier 命令 → 徽标采纳')
{
  resetTimers()
  const SESSION = 'session-1'
  const SESS_KEY = 'dsh.subagentRouteBadge.selection:' + SESSION
  const ALLOW = { enabled: true, allowedModels: [
    { provider: 'magpie', model: 'auto/deepseek-flash' },
    { provider: 'zhipu', model: 'glm-5.3-flash' },
  ] }
  const freshApp = (storageSeed = {}) => boot({
    configForms: makeConfigForms({ allowlistValue: ALLOW }),
    modelDirectories: makeModelDirectories(groupsWith()),
    storage: makeStorage(storageSeed),
  })
  // badgeProps.selectedRoute 来自**外壳**渲染（SubagentRouteBadge 算好后传给
  // RouteBadge），所以观测采纳结果必须重渲染外壳（rerenderAll），不能只刷主体。
  const rerender = (app, m, overrides = {}) =>
    rerenderAll(app, m, slotProps({ sessionId: SESSION, ...overrides }))
  const mountBadge = async (app, overrides = {}) => {
    const props = () => slotProps({ sessionId: SESSION, ...overrides })
    const m = mount(app, props())
    await settle(); await settle()
    return rerenderAll(app, m, props())
  }

  // ① 挂载时 Host 已有 tier 条目 + 本地无选择 → 直接采纳
  {
    const cf = makeConfigForms({ allowlistValue: ALLOW })
    const app = boot({ configForms: cf, modelDirectories: makeModelDirectories(groupsWith()) })
    check('① 前置：本地无选择', app.storage.map.has(SESS_KEY), false)
    cf.setBridgeValue({ [SESSION]: { provider: 'magpie', model: 'auto/deepseek-flash', effort: 'high', updatedBy: 'tier-command' } })
    const m = await mountBadge(app)
    ok('① 挂载后订阅了桥接表单', cf.bridgeListenerCount() >= 1)
    check('① badge 采纳 tier 路由（provider/model/reasoningEffort）', m.badgeProps.selectedRoute,
      { provider: 'magpie', model: 'auto/deepseek-flash', reasoningEffort: 'high' })
    check('① localStorage 会话键写入采纳结果', app.storage.map.get(SESS_KEY),
      JSON.stringify({ provider: 'magpie', model: 'auto/deepseek-flash', reasoningEffort: 'high' }))
    check('① 采纳的 effort 经目录校验后生效', m.badgeProps.selectedEffort, 'high')
    const o = openMenu(app, m)
    ok('① 采纳后菜单照常可打开', optionRows(o.tree).length > 0)
  }

  // ② 挂载后经 subscribe 收到 tier 条目 → 采纳；重复通知幂等
  {
    const app = freshApp()
    const m = await mountBadge(app)
    check('② 前置：初始未采纳', m.badgeProps.selectedRoute, null)
    app.configForms.setBridgeValue({ [SESSION]: { provider: 'zhipu', model: 'glm-5.3-flash', updatedBy: 'tier-command' } })
    const after = rerender(app, m)
    check('② 推送后采纳为 zhipu 路由（无 effort → 不带 reasoningEffort）', after.badgeProps.selectedRoute,
      { provider: 'zhipu', model: 'glm-5.3-flash' })
    check('② localStorage 同步写入', app.storage.map.get(SESS_KEY),
      JSON.stringify({ provider: 'zhipu', model: 'glm-5.3-flash' }))
    await settle()
    const mutateBefore = app.configForms.mutateCalls.length
    app.configForms.setBridgeValue({ [SESSION]: { provider: 'zhipu', model: 'glm-5.3-flash', updatedBy: 'tier-command' } })
    const same = rerender(app, after)
    check('② 相同条目重复通知 → 与本地全同，跳过（无空写）', app.configForms.mutateCalls.length, mutateBefore)
    check('② 重复通知后选择保持不变', same.badgeProps.selectedRoute, { provider: 'zhipu', model: 'glm-5.3-flash' })
  }

  // ③ 无 updatedBy 的条目 → 不采纳、不覆盖本地（本地选择优先）
  {
    const local = { provider: 'magpie', model: 'auto/deepseek-flash' }
    const cf = makeConfigForms({ allowlistValue: ALLOW })
    const app = boot({
      configForms: cf, modelDirectories: makeModelDirectories(groupsWith()),
      storage: makeStorage({ [SESS_KEY]: JSON.stringify(local) }),
    })
    const m = await mountBadge(app)
    check('③ 前置：本地选择生效', m.badgeProps.selectedRoute, local)
    app.configForms.setBridgeValue({ [SESSION]: { provider: 'zhipu', model: 'glm-5.3-flash', effort: 'high' } })
    const after = rerender(app, m)
    check('③ 无 updatedBy 的条目不被采纳', after.badgeProps.selectedRoute, local)
    check('③ 本地存储未被覆盖', app.storage.map.get(SESS_KEY), JSON.stringify(local))
    await settle()
    const table = JSON.parse(cf.form.getSnapshot().value.sessions)
    check('③ Host 镜像被 P2-4 对账修回本地形状（无 updatedBy）',
      table[SESSION], { provider: 'magpie', model: 'auto/deepseek-flash', effort: '' })
  }

  // ③b 无 updatedBy + 本地无选择 → 也不采纳（保持继承）
  {
    const app = freshApp()
    const m = await mountBadge(app)
    app.configForms.setBridgeValue({ [SESSION]: { provider: 'zhipu', model: 'glm-5.3-flash' } })
    const after = rerender(app, m)
    check('③b 无 updatedBy 条目在本地无选择时也不采纳', after.badgeProps.selectedRoute, null)
    ok('③b 本地仍未写键', !app.storage.map.has(SESS_KEY))
  }

  // ④ 其它会话的 tier 条目 → 本会话不受影响
  {
    const app = freshApp()
    const m = await mountBadge(app)
    app.configForms.setBridgeValue({
      'session-other': { provider: 'zhipu', model: 'glm-5.3-flash', updatedBy: 'tier-command' },
    })
    const after = rerender(app, m)
    check('④ 其它会话条目 → 本会话不采纳', after.badgeProps.selectedRoute, null)
    ok('④ 本地会话键未被写入', !app.storage.map.has(SESS_KEY))
  }

  // ⑤ 清空 / 无效 JSON / 缺字段 / 数组 / null → 不崩、本地不被改写
  {
    const local = { provider: 'magpie', model: 'auto/deepseek-flash' }
    const app = freshApp({ [SESS_KEY]: JSON.stringify(local) })
    const m = await mountBadge(app)
    app.configForms.setBridgeValue('')
    const a1 = rerender(app, m)
    check('⑤ sessions 清空 → 本地保留、不崩', a1.badgeProps.selectedRoute, local)
    app.configForms.setBridgeValue('{not json')
    const a2 = rerender(app, a1)
    check('⑤ 无效 JSON → 本地保留、不崩', a2.badgeProps.selectedRoute, local)
    app.configForms.setBridgeValue(JSON.stringify({ [SESSION]: { provider: 'x', updatedBy: 'tier-command' } }))
    const a3 = rerender(app, a2)
    check('⑤ 缺 model 的 tier 条目不采纳', a3.badgeProps.selectedRoute, local)
    app.configForms.setBridgeValue(JSON.stringify(['nope']))
    const a4 = rerender(app, a3)
    check('⑤ 数组表 → 忽略、不崩', a4.badgeProps.selectedRoute, local)
    app.configForms.setBridgeValue(null)
    const a5 = rerender(app, a4)
    check('⑤ sessions 置 null → 忽略、不崩', a5.badgeProps.selectedRoute, local)
    check('⑤ 全程脏输入未改写本地选择', app.storage.map.get(SESS_KEY), JSON.stringify(local))
    await settle()
    const table = JSON.parse(app.configForms.form.getSnapshot().value.sessions)
    check('⑤ 镜像最终仍为本会话本地形状（P2-4 修复）',
      table[SESSION], { provider: 'magpie', model: 'auto/deepseek-flash', effort: '' })
  }

  // ⑥ 表单形态异常 → effect 静默退出（不崩、不订阅）
  {
    const partial = makeConfigForms({ allowlistValue: ALLOW })
    partial.form.getSnapshot = undefined
    const partialApp = boot({ configForms: partial, modelDirectories: makeModelDirectories(groupsWith()) })
    const pm = await mountBadge(partialApp)
    check('⑥ getSnapshot 缺失 → 徽标照常渲染（无本地选择 → null）', pm.badgeProps.selectedRoute, null)
    check('⑥ getSnapshot 缺失 → 不订阅桥接', partial.bridgeListenerCount(), 0)

    const noFormsApp = boot({
      configForms: makeConfigForms({ allowlistValue: ALLOW, bridge: false }),
      modelDirectories: makeModelDirectories(groupsWith()),
    })
    const nm = await mountBadge(noFormsApp)
    check('⑥ 桥接缺失 → 徽标照常渲染', nm.badgeProps.selectedRoute, null)
    ok('⑥ 桥接缺失 → selectedRoute 字段仍存在（组件未崩）', 'selectedRoute' in nm.badgeProps)
  }

  // ⑦ 会话 id 为空 → effect 早退（不订阅、不采纳、不崩）
  {
    const cf = makeConfigForms({ allowlistValue: ALLOW })
    const app = boot({ configForms: cf, modelDirectories: makeModelDirectories(groupsWith()) })
    const m = mount(app, slotProps({ sessionId: '' }))
    await settle(); await settle()
    ok('⑦ 空 sessionId → 不订阅桥接', cf.bridgeListenerCount() === 0)
    ok('⑦ 空 sessionId → 渲染不崩', m.tree !== null && m.tree !== undefined)
  }
}

// ════════════════════════════════════════════════════════════════
// [15] /tier 档位绑定 → 菜单展示（deepProvider/deepModel/deepEffort）
//
// 02 的 /tier 编辑档位模型往 Host sessions 表的本会话条目写扩展字段
// deepProvider/deepModel/deepEffort（standard*/cheap* 同理）。徽标菜单主视图
// 「推理等级」行之后新增一行展示。
// 【变更 2026-11-27 深度行可切换】该行从只读升级为二级菜单入口（判据见 [16]），
// ① 中「只读」判据随之翻转为「chevron + onActivate」。钉住的判据：
//   ① 有 deepProvider/deepModel → 菜单含该行、显示 provider/model、只读、
//     位置在「推理等级」行之后
//   ② 无绑定 → 该行显示「未设置」
//   ③ 快照变更 → 行内容随之更新；绑定移除 → 回到「未设置」
//   ④ deepEffort 脏值（空串/非字符串/null）不崩、不影响 provider/model 显示
//   ⑤ deep 字段缺失/非字符串 → 「未设置」；其它会话条目与脏 JSON 不串扰不崩
//   ⑥ 手动选模型 → deep* 扩展字段保留（mergeSessions 不再整条覆盖）
//   ⑦ 手动选模型 → updatedBy/tier 被清除
//   ⑧ 本会话既有条目是数组/null → 显示「未设置」、手动选择安全重建
//   ⑨ 无配置（桥接缺失 / 白名单为空）→ 该行照常渲染、显示「未设置」、不崩
//   ⑩ 空 sessionId → 不订阅桥接、不崩
// ════════════════════════════════════════════════════════════════
console.log('\n[15] /tier 档位绑定 → 菜单展示（可切换）')
{
  resetTimers()
  const SESSION = 'session-1'
  const SESS_KEY = 'dsh.subagentRouteBadge.selection:' + SESSION
  const DEEP_ROW = 'subagent-route-badge-deep-model'
  const ALLOW = { enabled: true, allowedModels: [
    { provider: 'magpie', model: 'auto/deepseek-flash' },
    { provider: 'zhipu', model: 'glm-5.3-flash' },
  ] }
  const freshApp = (storageSeed = {}) => boot({
    configForms: makeConfigForms({ allowlistValue: ALLOW }),
    modelDirectories: makeModelDirectories(groupsWith()),
    storage: makeStorage(storageSeed),
  })
  const rerender = (app, m, overrides = {}) =>
    rerenderAll(app, m, slotProps({ sessionId: SESSION, ...overrides }))
  const mountBadge = async (app, overrides = {}) => {
    const props = () => slotProps({ sessionId: SESSION, ...overrides })
    const m = mount(app, props())
    await settle(); await settle()
    return rerenderAll(app, m, props())
  }
  // 菜单开着时刷新数据：关一次再开一次（toggle 语义）
  const refresh = (app, m) => openMenu(app, closeMenu(app, m))
  const deepRowOf = (tree) => byTestId(tree, DEEP_ROW)

  // ① 有 deep 绑定 → 菜单含该行、显示 provider/model、只读、位于「推理等级」之后
  {
    const routeA = { provider: 'magpie', model: 'auto/deepseek-flash' }
    const cf = makeConfigForms({ allowlistValue: ALLOW })
    const app = boot({
      configForms: cf, modelDirectories: makeModelDirectories(groupsWith()),
      storage: makeStorage({ [SESS_KEY]: JSON.stringify(routeA) }),
    })
    cf.setBridgeValue({ [SESSION]: {
      provider: 'zhipu', model: 'glm-5.3-flash', effort: 'low',
      deepProvider: 'magpie', deepModel: 'auto/deepseek-flash', deepEffort: 'high',
    } })
    const m = await mountBadge(app)
    const o = openMenu(app, m)
    const row = deepRowOf(o.tree)
    ok('① deep 行渲染（data-testid）', row !== undefined)
    check('① 左侧文案 t(deepModel)', row?.props.label, '深度思考代理模型')
    check('① 右侧显示 provider/model', row?.props.value, 'magpie/auto/deepseek-flash')
    // 【变更 2026-11-27 深度行可切换】行从只读升级为二级菜单入口：带 chevron、
    // onActivate 进入 'deepModels' 子视图（不再是「无 chevron、无 onActivate」）。
    check('① 行可点击进入深度子菜单（chevron + onActivate）',
      [row?.props.chevron, typeof row?.props.onActivate], [true, 'function'])
    const deepMenu = clickRow(app, o, (r) => r.props['data-testid'] === DEEP_ROW)
    ok('① 点击 deep 行 → 进入深度子菜单（含返回与继承行）',
      optionRows(deepMenu.tree).some((r) => r.props.label === '返回')
      && optionRows(deepMenu.tree).some((r) => r.props.label === '继承主代理（不指定）'))
    const rowsInOrder = optionRows(o.tree)
    const effortAt = rowsInOrder.findIndex((r) => r.props.label === '推理等级')
    const deepAt = rowsInOrder.findIndex((r) => r.props.label === '深度思考代理模型')
    ok('① 行位于「推理等级」行之后', effortAt >= 0 && deepAt > effortAt)
  }

  // ② 无绑定 → 「未设置」
  {
    const app = freshApp()
    const m = await mountBadge(app)
    const o = openMenu(app, m)
    ok('② 无绑定 → 行仍渲染', deepRowOf(o.tree) !== undefined)
    check('② 无绑定 → 显示「未设置」', deepRowOf(o.tree)?.props.value, '未设置')
  }

  // ③ 快照变更 → 行内容更新；绑定移除 → 回到「未设置」
  {
    const cf = makeConfigForms({ allowlistValue: ALLOW })
    const app = boot({ configForms: cf, modelDirectories: makeModelDirectories(groupsWith()) })
    const m = await mountBadge(app)
    let o = openMenu(app, m)
    check('③ 前置：初始「未设置」', deepRowOf(o.tree)?.props.value, '未设置')
    cf.setBridgeValue({ [SESSION]: { deepProvider: 'zhipu', deepModel: 'glm-5.3-flash' } })
    o = refresh(app, rerender(app, o))
    check('③ 快照变更后显示新绑定', deepRowOf(o.tree)?.props.value, 'zhipu/glm-5.3-flash')
    cf.setBridgeValue({})
    o = refresh(app, rerender(app, o))
    check('③ 绑定移除后回到「未设置」', deepRowOf(o.tree)?.props.value, '未设置')
  }

  // ④ deepEffort 脏值不崩（展示只消费 provider/model）
  {
    const cf = makeConfigForms({ allowlistValue: ALLOW })
    const app = boot({ configForms: cf, modelDirectories: makeModelDirectories(groupsWith()) })
    const m = await mountBadge(app)
    let o = openMenu(app, m)
    for (const deepEffort of ['high', '', 5, null]) {
      cf.setBridgeValue({ [SESSION]: { deepProvider: 'magpie', deepModel: 'auto/deepseek-flash', deepEffort } })
      o = refresh(app, rerender(app, o))
      check('④ deepEffort=' + JSON.stringify(deepEffort) + ' → 行显示 provider/model 不崩',
        deepRowOf(o.tree)?.props.value, 'magpie/auto/deepseek-flash')
    }
  }

  // ⑤ deep 字段缺失/非字符串 → 「未设置」；其它会话条目与脏 JSON 不串扰不崩
  {
    const cf = makeConfigForms({ allowlistValue: ALLOW })
    const app = boot({ configForms: cf, modelDirectories: makeModelDirectories(groupsWith()) })
    const m = await mountBadge(app)
    let o = openMenu(app, m)
    for (const entry of [
      { deepModel: 'glm-5.3-flash' },
      { deepProvider: 'zhipu' },
      { deepProvider: '', deepModel: 'glm-5.3-flash' },
      { deepProvider: 5, deepModel: 'glm-5.3-flash' },
      { deepProvider: 'zhipu', deepModel: 7 },
    ]) {
      cf.setBridgeValue({ [SESSION]: entry })
      o = refresh(app, rerender(app, o))
      check('⑤ ' + JSON.stringify(entry) + ' → 「未设置」', deepRowOf(o.tree)?.props.value, '未设置')
    }
    cf.setBridgeValue({ 'session-other': { deepProvider: 'zhipu', deepModel: 'glm-5.3-flash' } })
    o = refresh(app, rerender(app, o))
    check('⑤ 其它会话的 deep 条目不影响本会话', deepRowOf(o.tree)?.props.value, '未设置')
    cf.setBridgeValue('{not json')
    o = refresh(app, rerender(app, o))
    check('⑤ sessions 脏 JSON → 「未设置」不崩', deepRowOf(o.tree)?.props.value, '未设置')
  }

  // ⑥+⑦ 手动选模型：deep* 保留、updatedBy/tier 清除、三键更新
  {
    const routeB = { provider: 'zhipu', model: 'glm-5.3-flash', reasoningEffort: 'low' }
    const cf = makeConfigForms({ allowlistValue: ALLOW })
    const app = boot({
      configForms: cf, modelDirectories: makeModelDirectories(groupsWith()),
      storage: makeStorage({ [SESS_KEY]: JSON.stringify(routeB) }),
    })
    // 本地选择与条目路由一致 → adopt / P2-4 对账都不会在挂载期写 Host，
    // 手动选模型的那次写就是唯一一次 mutate（at(-1) 一定命中它）。
    cf.setBridgeValue({ [SESSION]: {
      provider: 'zhipu', model: 'glm-5.3-flash', effort: 'low',
      updatedBy: 'tier-command',
      tier: { id: 'deep' },
      deepProvider: 'magpie', deepModel: 'auto/deepseek-flash', deepEffort: 'high',
    } })
    const m = await mountBadge(app)
    let o = openMenu(app, m)
    o = drill(app, o, '模型')
    o = clickRow(app, o, (r) => r.props.role === 'menuitemradio' && r.props.label === 'auto/deepseek-flash')
    await settle()
    const ops = cf.mutateCalls.at(-1).ops
    const written = JSON.parse(ops[3].value)
    check('⑥ 手动选模型写回保留 deepProvider/deepModel/deepEffort',
      [written[SESSION].deepProvider, written[SESSION].deepModel, written[SESSION].deepEffort],
      ['magpie', 'auto/deepseek-flash', 'high'])
    check('⑥ 三键更新为手选路由（effort 清空）',
      [written[SESSION].provider, written[SESSION].model, written[SESSION].effort],
      ['magpie', 'auto/deepseek-flash', ''])
    check('⑦ 写回条目不再携带 updatedBy', 'updatedBy' in written[SESSION], false)
    check('⑦ 写回条目不再携带 tier', 'tier' in written[SESSION], false)
    const hostTable = JSON.parse(cf.form.getSnapshot().value.sessions)
    check('⑥ Host 侧应用后 deep 字段仍在', hostTable[SESSION].deepProvider, 'magpie')
    check('⑦ Host 侧应用后 updatedBy 已清除', 'updatedBy' in hostTable[SESSION], false)
  }

  // ⑧ 既有条目是数组 / null → 显示「未设置」、手动选择安全重建
  {
    const cfA = makeConfigForms({ allowlistValue: ALLOW })
    const appA = boot({ configForms: cfA, modelDirectories: makeModelDirectories(groupsWith()) })
    cfA.setBridgeValue({ [SESSION]: ['not-an-entry'] })
    const mA = await mountBadge(appA)
    let oA = openMenu(appA, mA)
    check('⑧ 数组条目 → 「未设置」', deepRowOf(oA.tree)?.props.value, '未设置')
    oA = drill(appA, oA, '模型')
    oA = clickRow(appA, oA, (r) => r.props.role === 'menuitemradio')
    await settle()
    const tableA = JSON.parse(cfA.form.getSnapshot().value.sessions)
    check('⑧ prev 为数组 → 重建为干净三键条目', tableA[SESSION],
      { provider: 'magpie', model: 'auto/deepseek-flash', effort: '' })
  }
  {
    const cfN = makeConfigForms({ allowlistValue: ALLOW })
    const appN = boot({ configForms: cfN, modelDirectories: makeModelDirectories(groupsWith()) })
    cfN.setBridgeValue({ [SESSION]: null })
    const mN = await mountBadge(appN)
    let oN = openMenu(appN, mN)
    check('⑧ null 条目 → 「未设置」', deepRowOf(oN.tree)?.props.value, '未设置')
    oN = drill(appN, oN, '模型')
    oN = clickRow(appN, oN, (r) => r.props.role === 'menuitemradio')
    await settle()
    const tableN = JSON.parse(cfN.form.getSnapshot().value.sessions)
    check('⑧ prev 为 null → 重建为干净三键条目', tableN[SESSION],
      { provider: 'magpie', model: 'auto/deepseek-flash', effort: '' })
  }

  // ⑨ 无配置 → 行照常渲染、显示「未设置」、不崩
  {
    const noBridge = boot({
      configForms: makeConfigForms({ allowlistValue: ALLOW, bridge: false }),
      modelDirectories: makeModelDirectories(groupsWith()),
    })
    const nm = await mountBadge(noBridge)
    const no = openMenu(noBridge, nm)
    ok('⑨ 桥接缺失 → 行仍渲染', deepRowOf(no.tree) !== undefined)
    check('⑨ 桥接缺失 → 显示「未设置」', deepRowOf(no.tree)?.props.value, '未设置')
    ok('⑨ 桥接缺失 → 菜单整体照常', optionRows(no.tree).length > 0)

    const emptyList = boot({
      configForms: makeConfigForms({ allowlistValue: { enabled: true, allowedModels: [] } }),
      modelDirectories: makeModelDirectories(groupsWith()),
    })
    const em = await mountBadge(emptyList)
    const eo = openMenu(emptyList, em)
    ok('⑨ 白名单为空 → 行仍渲染', deepRowOf(eo.tree) !== undefined)
    check('⑨ 白名单为空 → 显示「未设置」', deepRowOf(eo.tree)?.props.value, '未设置')
  }

  // ⑩ 空 sessionId → 不订阅桥接、不崩
  {
    const cf = makeConfigForms({ allowlistValue: ALLOW })
    const app = boot({ configForms: cf, modelDirectories: makeModelDirectories(groupsWith()) })
    const m = mount(app, slotProps({ sessionId: '' }))
    await settle(); await settle()
    ok('⑩ 空 sessionId → 桥接订阅数为 0（含 deep 展示 effect）', cf.bridgeListenerCount() === 0)
    ok('⑩ 空 sessionId → 渲染不崩', m.tree !== null && m.tree !== undefined)
  }
}

// ════════════════════════════════════════════════════════════════
// [16] 深度思考模型二级菜单（deepModels）+ writeDeepBinding
//
// 【变更 2026-11-27 深度行可切换】徽标主视图「深度思考代理模型」行从只读
// 升级为可点击二级菜单：选择经 stores.writeDeepBinding 读-改-写 Host 桥接
// sessions 表（deepProvider/deepModel/deepEffort；「继承」= 删除三字段）。
// 钉住的判据：
//   ① 点击 deep 行 → 进入 'deepModels' 子视图（返回行 + 继承行 + 白名单逐条，
//     无绑定时继承行 aria-checked）
//   ② 选择模型 → mutate 只写 ['sessions'] 一个 op、Host 表出现
//     deepProvider/deepModel/deepEffort；Host 回显后徽标行显示新值、
//     子视图中对应模型 aria-checked
//   ③ 「继承（不指定）」→ 三字段从条目删除、行回「未设置」
//   ④ 条目已有其它字段（provider/model/effort/standard*/tier）→ 不被覆盖
//   ⑤ 重选另一模型 → 覆盖旧 deep 值；其它会话条目原样保留（读-改-写）
//   ⑥ 脏表（非法 JSON / 数组）→ 当空表重建，写入不崩
//   ⑦ 白名单为空 → 子视图显示空提示、继承仍可点
//   ⑧ 桥接缺失 → 选择不崩、无 mutate（writeDeepBinding 返回 false 的 UI 面）
//   ⑨ 空会话 id → 全程不崩、不写 Host
//   ⑩ 无 onSelectDeep（外部直挂 RouteBadge）→ deep 行退回只读、不崩
//   ⑪ badgeProps.onSelectDeep 直调：带 effort → deepEffort 原值写入
//   ⑫ badgeProps.onSelectDeep(undefined) 直调 → 删除三字段
// ════════════════════════════════════════════════════════════════
console.log('\n[16] 深度思考模型二级菜单与 writeDeepBinding')
{
  resetTimers()
  const SESSION = 'session-1'
  const DEEP_ROW = 'subagent-route-badge-deep-model'
  const DEEP_INHERIT = 'subagent-route-badge-deep-inherit'
  const ALLOW = { enabled: true, allowedModels: [
    { provider: 'magpie', model: 'auto/deepseek-flash' },
    { provider: 'zhipu', model: 'glm-5.3-flash' },
  ] }
  const freshApp = () => boot({
    configForms: makeConfigForms({ allowlistValue: ALLOW }),
    modelDirectories: makeModelDirectories(groupsWith()),
  })
  const tableOf = (cf) => {
    const raw = cf.form.getSnapshot().value.sessions
    return typeof raw === 'string' && raw !== '' ? JSON.parse(raw) : {}
  }
  const rerender = (app, m) => rerenderAll(app, m, slotProps({ sessionId: SESSION }))
  const mountBadge = async (app) => {
    const props = () => slotProps({ sessionId: SESSION })
    const m = mount(app, props())
    await settle(); await settle()
    return rerenderAll(app, m, props())
  }
  // 进入深度子菜单：打开菜单 → 点 deep 行 → 重渲染
  const openDeep = (app, m) => {
    const o = openMenu(app, m)
    const row = byTestId(o.tree, DEEP_ROW)
    if (row === undefined || row.props.onActivate === undefined) throw new Error('deep row not clickable')
    row.props.onActivate()
    return rerenderBadge(app, o)
  }
  // 替身 configForms 的 mutate 应用值但不通知订阅者（真实 Host 会回显推送）；
  // 这里用 setBridgeValue(raw) 模拟「Host 应用后的快照回显」。与 [14] 的
  // 模拟方式一致：变更语义属于 Host，不属于本插件。
  const echo = (app) => app.configForms.setBridgeValue(app.configForms.form.getSnapshot().value.sessions)

  // ① 点击 deep 行 → 进入子菜单；行构成与初始勾选
  {
    const app = freshApp()
    const m = await mountBadge(app)
    const o = openDeep(app, m)
    const rows = optionRows(o.tree)
    ok('① 子视图含返回行（onActivate 可点）',
      rows.some((r) => r.props.label === '返回' && typeof r.props.onActivate === 'function'))
    const inheritRow = rows.find((r) => r.props['data-testid'] === DEEP_INHERIT)
    ok('① 子视图含继承行', inheritRow !== undefined)
    check('① deepBinding undefined → 继承行 aria-checked', inheritRow?.props['aria-checked'], true)
    const modelRows = rows.filter((r) => r.props.role === 'menuitemradio' && r.props['data-testid'] === undefined)
    check('① 白名单两条全部列出', modelRows.length, 2)
    check('① 模型行 hint = provider · provider/model', modelRows[0]?.props.hint, 'magpie · magpie/auto/deepseek-flash')
    check('① 初始无绑定 → 模型行均未勾选', modelRows.map((r) => r.props['aria-checked']), [false, false])
    const back = clickRow(app, o, (r) => r.props.label === '返回')
    ok('① 返回后主视图 deep 行仍在', byTestId(back.tree, DEEP_ROW) !== undefined)
  }

  // ② 选择模型 → Host 表出现 deep* 三字段；回显后行显示新值、子视图勾选
  {
    const app = freshApp()
    const m = await mountBadge(app)
    let o = openDeep(app, m)
    o = clickRow(app, o, (r) => r.props.role === 'menuitemradio' && r.props.label === 'auto/deepseek-flash')
    await settle()
    const ops = app.configForms.mutateCalls.at(-1).ops
    check('② mutate 只写 sessions 一个 op', ops.map((op) => op.path?.[0]), ['sessions'])
    const entry = tableOf(app.configForms)[SESSION]
    check('② Host 表出现 deepProvider/deepModel/deepEffort（effort 空串哨兵）',
      [entry.deepProvider, entry.deepModel, entry.deepEffort], ['magpie', 'auto/deepseek-flash', ''])
    echo(app)
    // 选择后菜单仍开着（view 回 'main'、open 不变）：toggle 语义必须先关再开
    const reopened = openMenu(app, closeMenu(app, rerender(app, o)))
    check('② Host 回显后徽标行显示新值', byTestId(reopened.tree, DEEP_ROW)?.props.value, 'magpie/auto/deepseek-flash')
    const sub = clickRow(app, reopened, (r) => r.props['data-testid'] === DEEP_ROW)
    const checked = optionRows(sub.tree)
      .find((r) => r.props.role === 'menuitemradio' && r.props['data-testid'] === undefined && r.props['aria-checked'] === true)
    check('② 子视图中已选模型 aria-checked', checked?.props.label, 'auto/deepseek-flash')
  }

  // ③ 「继承（不指定）」→ 三字段删除；行回「未设置」
  {
    const app = freshApp()
    const m = await mountBadge(app)
    let o = openDeep(app, m)
    o = clickRow(app, o, (r) => r.props.role === 'menuitemradio' && r.props.label === 'auto/deepseek-flash')
    await settle()
    check('③ 前置：deep 字段已写', tableOf(app.configForms)[SESSION].deepProvider, 'magpie')
    // 同 ⑤：先关再重开，避免 toggle 把仍开着的菜单关掉
    o = openDeep(app, closeMenu(app, rerender(app, o)))
    o = clickRow(app, o, (r) => r.props['data-testid'] === DEEP_INHERIT)
    await settle()
    const entry = tableOf(app.configForms)[SESSION]
    ok('③ 继承后 deepProvider/deepModel/deepEffort 全部删除',
      entry !== undefined && !('deepProvider' in entry) && !('deepModel' in entry) && !('deepEffort' in entry))
    echo(app)
    // 同 ②：先关再开，避免 toggle 把菜单关掉
    const reopened = openMenu(app, closeMenu(app, rerender(app, o)))
    check('③ 继承后行回「未设置」', byTestId(reopened.tree, DEEP_ROW)?.props.value, '未设置')
  }

  // ④ 条目已有其它字段 → 选择深度模型不覆盖
  {
    const app = freshApp()
    app.configForms.setBridgeValue({ [SESSION]: {
      provider: 'zhipu', model: 'glm-5.3-flash', effort: 'low',
      standardProvider: 'x', standardModel: 'y', tier: { id: 'standard' },
    } })
    const m = await mountBadge(app)
    let o = openDeep(app, m)
    o = clickRow(app, o, (r) => r.props.role === 'menuitemradio' && r.props.label === 'auto/deepseek-flash')
    await settle()
    const entry = tableOf(app.configForms)[SESSION]
    check('④ 三键与 standard* 字段不被覆盖',
      [entry.provider, entry.model, entry.effort, entry.standardProvider, entry.standardModel],
      ['zhipu', 'glm-5.3-flash', 'low', 'x', 'y'])
    check('④ tier 字段保留', entry.tier, { id: 'standard' })
    check('④ deep 字段就位',
      [entry.deepProvider, entry.deepModel, entry.deepEffort], ['magpie', 'auto/deepseek-flash', ''])
  }

  // ⑤ 重选另一模型 → 覆盖旧 deep 值；其它会话条目原样保留
  {
    const app = freshApp()
    app.configForms.setBridgeValue({
      'session-other': { provider: 'magpie', model: 'auto/deepseek-flash', deepProvider: 'x', deepModel: 'y', deepEffort: '' },
    })
    const m = await mountBadge(app)
    let o = openDeep(app, m)
    o = clickRow(app, o, (r) => r.props.role === 'menuitemradio' && r.props.label === 'auto/deepseek-flash')
    await settle()
    // 选择后菜单仍开着：先关再重开（rerender 刷外壳，closeMenu 防 toggle 吞开）
    o = openDeep(app, closeMenu(app, rerender(app, o)))
    o = clickRow(app, o, (r) => r.props.role === 'menuitemradio' && r.props.label === 'zhipu/glm-5.3-flash')
    await settle()
    const table = tableOf(app.configForms)
    check('⑤ 重选覆盖旧 deep 值（读-改-写）',
      [table[SESSION].deepProvider, table[SESSION].deepModel], ['zhipu', 'glm-5.3-flash'])
    check('⑤ 其它会话条目原样保留', table['session-other'],
      { provider: 'magpie', model: 'auto/deepseek-flash', deepProvider: 'x', deepModel: 'y', deepEffort: '' })
  }

  // ⑥ 脏表 → 当空表重建，不崩
  {
    const app = freshApp()
    app.configForms.setBridgeValue('{not json')
    const m = await mountBadge(app)
    let o = openDeep(app, m)
    o = clickRow(app, o, (r) => r.props.role === 'menuitemradio' && r.props.label === 'auto/deepseek-flash')
    await settle()
    const table = tableOf(app.configForms)
    check('⑥ 非法 JSON → 重建为仅本会话的干净表', Object.keys(table), [SESSION])
    check('⑥ 重建条目含 deep 字段',
      [table[SESSION].deepProvider, table[SESSION].deepModel], ['magpie', 'auto/deepseek-flash'])
    app.configForms.setBridgeValue(['nope'])
    const o2 = openDeep(app, closeMenu(app, rerender(app, o)))
    await clickRow(app, o2, (r) => r.props.role === 'menuitemradio' && r.props.label === 'auto/deepseek-flash')
    await settle()
    const table2 = tableOf(app.configForms)
    check('⑥ 数组表 → 同样当空表重建', Object.keys(table2), [SESSION])
  }

  // ⑦ 白名单为空 → 子视图显示空提示、继承仍可点
  {
    const emptyApp = boot({
      configForms: makeConfigForms({ allowlistValue: { enabled: true, allowedModels: [] } }),
      modelDirectories: makeModelDirectories(groupsWith()),
    })
    const em = await mountBadge(emptyApp)
    const o = openDeep(emptyApp, em)
    ok('⑦ 白名单为空 → 子视图仍可进入', o.tree !== undefined)
    ok('⑦ 白名单为空 → 显示空提示',
      texts(o.tree).some((s) => s.includes('白名单为空，暂无可选的深度思考模型')))
    const modelRows = optionRows(o.tree).filter((r) => r.props.role === 'menuitemradio' && r.props['data-testid'] === undefined)
    check('⑦ 白名单为空 → 无模型行', modelRows.length, 0)
    const inherit = clickRow(emptyApp, o, (r) => r.props['data-testid'] === DEEP_INHERIT)
    await settle()
    ok('⑦ 空白名单下继承仍可点且不崩', inherit.tree !== undefined)
  }

  // ⑧ 桥接缺失 → 选择不崩、无 mutate（writeDeepBinding 失败返回 false 的 UI 面）
  {
    const noBridgeApp = boot({
      configForms: makeConfigForms({ allowlistValue: ALLOW, bridge: false }),
      modelDirectories: makeModelDirectories(groupsWith()),
    })
    const nm = await mountBadge(noBridgeApp)
    const before = noBridgeApp.configForms.mutateCalls.length
    const o = openDeep(noBridgeApp, nm)
    // 进入子菜单后主视图 deep 行自然不在树里：改查子菜单的继承行仍可打开
    ok('⑧ 桥接缺失 → 子菜单仍可打开',
      optionRows(o.tree).some((r) => r.props['data-testid'] === DEEP_INHERIT))
    const after = clickRow(noBridgeApp, o, (r) => r.props.role === 'menuitemradio' && r.props.label === 'auto/deepseek-flash')
    await settle()
    ok('⑧ 桥接缺失 → 选择后不崩', after.tree !== undefined)
    check('⑧ 桥接缺失 → 无 mutate 调用', noBridgeApp.configForms.mutateCalls.length, before)
  }

  // ⑨ 空会话 id → 全程不崩、不写 Host
  {
    const app = freshApp()
    const props = () => slotProps({ sessionId: '' })
    let m = mount(app, props())
    await settle(); await settle()
    m = rerenderAll(app, m, props())
    const before = app.configForms.mutateCalls.length
    const o = openDeep(app, m)
    const after = clickRow(app, o, (r) => r.props.role === 'menuitemradio' && r.props.label === 'auto/deepseek-flash')
    await settle()
    ok('⑨ 空会话 id → 全程不崩', after.tree !== undefined)
    check('⑨ 空会话 id → 不写 Host', app.configForms.mutateCalls.length, before)
  }

  // ⑩ 无 onSelectDeep（外部直挂 RouteBadge）→ deep 行退回只读、不崩
  {
    const app = freshApp()
    const props = () => slotProps({ sessionId: SESSION })
    const m0 = mount(app, props())
    await settle(); await settle()
    const m = rerenderAll(app, m0, props())
    const overridden = { ...m, badgeProps: { ...m.badgeProps, onSelectDeep: undefined } }
    const tree = renderComponent(KEYS.badge, m.shell.type, overridden.badgeProps)
    flushEffects(KEYS.badge)
    const o = openMenu(app, { ...overridden, tree })
    const row = byTestId(o.tree, DEEP_ROW)
    ok('⑩ 无 onSelectDeep → deep 行仍渲染', row !== undefined)
    check('⑩ 无 onSelectDeep → 行退回只读（无 chevron、无 onActivate）',
      [row?.props.chevron, row?.props.onActivate], [undefined, undefined])
  }

  // ⑪ badgeProps.onSelectDeep 直调：带 effort 的 route → deepEffort 原值写入
  {
    const app = freshApp()
    const m = await mountBadge(app)
    ok('⑪ 外壳传入 onSelectDeep（函数）', typeof m.badgeProps.onSelectDeep, 'function')
    // 【变更 W1-F-02】writeDeepBinding 现在必须 await mutate 的真实结果，
    // 因此 onSelectDeep 返回 Promise<boolean>；原断言直接比 === true（同步）
    // 只可能对应「调用即成功」的旧缺陷语义。
    const accepted = await m.badgeProps.onSelectDeep({ provider: 'zhipu', model: 'glm-5.3-flash', reasoningEffort: 'high' })
    await settle()
    check('⑪ 写入返回 true（await 后的真实结果）', accepted, true)
    const entry = tableOf(app.configForms)[SESSION]
    check('⑪ deepEffort 写入原值',
      [entry.deepProvider, entry.deepModel, entry.deepEffort], ['zhipu', 'glm-5.3-flash', 'high'])
  }

  // ⑫ badgeProps.onSelectDeep(undefined) 直调 → 删除三字段
  {
    const app = freshApp()
    const m = await mountBadge(app)
    // 【变更 W1-F-02】同上：返回 Promise，必须 await 再判 true。
    ok('⑫ 前置：先写一个绑定', await m.badgeProps.onSelectDeep({ provider: 'zhipu', model: 'glm-5.3-flash' }) === true)
    await settle()
    ok('⑫ 继承（undefined）→ 返回 true', await m.badgeProps.onSelectDeep(undefined) === true)
    await settle()
    const entry = tableOf(app.configForms)[SESSION]
    ok('⑫ 继承后条目无三字段',
      entry !== undefined && !('deepProvider' in entry) && !('deepModel' in entry) && !('deepEffort' in entry))
  }
}

// ════════════════════════════════════════════════════════════════
// [17] 本轮修复回归（W1-F-01/02/03/09/10/11/12/25）
//
// 全部为**负向用例**：把对应修复回退后必须变红（证据见 reports/L4-01插件.md
// 的变异自证表）。断言口径：
//   F-01 继承不得连带删除 deep*/standard*/cheap* 扩展字段
//   F-02 deep 写入必须 await mutate：reject/false 不得返回 true；走 64 条容量上限
//   F-03 桥接服务晚到 → adopt/deep effect 重建订阅（不是等换会话）
//   F-09 no-form / get-threw 耗尽也要 warn（此前完全静默）
//   F-10 设置外的显式选择不得显示成「继承主代理路由」
//   F-11 重选同一模型不得清空既有 deepEffort
//   F-12 快照不可读 → 绝不按空表重建覆盖整表
//   F-25 目录服务晚到 → refresh() 触发 load()
// ════════════════════════════════════════════════════════════════
console.log('\n[17] 本轮修复回归')
{
  const SESSION = 'session-1'
  const DEEP_ROW = 'subagent-route-badge-deep-model'
  const ALLOW = { enabled: true, allowedModels: [
    { provider: 'magpie', model: 'auto/deepseek-flash' },
    { provider: 'zhipu', model: 'glm-5.3-flash' },
  ] }
  const tableOf = (cf) => {
    const raw = cf.form.getSnapshot().value.sessions
    return typeof raw === 'string' && raw !== '' ? JSON.parse(raw) : {}
  }
  const mountBadge = async (app, props = slotProps({ sessionId: SESSION })) => {
    const m = mount(app, props)
    await settle(); await settle()
    return rerenderAll(app, m, props)
  }

  // ── W1-F-01：选「继承」必须保留 deep*/standard*/cheap* 扩展字段 ──
  {
    resetTimers()
    const cf = makeConfigForms({ allowlistValue: ALLOW })
    cf.setBridgeValue({ [SESSION]: {
      provider: 'magpie', model: 'auto/deepseek-flash', effort: '',
      deepProvider: 'zhipu', deepModel: 'glm-5.3-flash', deepEffort: 'high',
      standardProvider: 'std-p', standardModel: 'std-m',
      cheapProvider: 'cheap-p', cheapModel: 'cheap-m',
    } })
    const app = boot({ configForms: cf })
    const m = await mountBadge(app)
    // 用户先选一个显式路由（写三键），再选「继承主代理路由」
    m.badgeProps.onSelect({ provider: 'zhipu', model: 'glm-5.3-flash' })
    await settle()
    ok('F-01 前置：显式选择写入三键',
      tableOf(cf)[SESSION].provider === 'zhipu' && tableOf(cf)[SESSION].model === 'glm-5.3-flash')
    m.badgeProps.onSelect(undefined)
    await settle()
    const entry = tableOf(cf)[SESSION]
    ok('F-01 继承后条目仍存在（不再整条删除）', entry !== undefined)
    check('F-01 继承后 deep* 档位绑定仍在（P1 回归）',
      [entry?.deepProvider, entry?.deepModel, entry?.deepEffort], ['zhipu', 'glm-5.3-flash', 'high'])
    check('F-01 继承后 standard*/cheap* 仍在',
      [entry?.standardProvider, entry?.standardModel, entry?.cheapProvider, entry?.cheapModel],
      ['std-p', 'std-m', 'cheap-p', 'cheap-m'])
    ok('F-01 继承后路由三键被清（继承语义不变）',
      entry !== undefined && !('provider' in entry) && !('model' in entry) && !('effort' in entry))
    // 没有扩展字段时条目真的被删（不留空对象）
    const plainCf = makeConfigForms({ allowlistValue: ALLOW })
    plainCf.setBridgeValue({ [SESSION]: { provider: 'magpie', model: 'auto/deepseek-flash', effort: '' } })
    const plainApp = boot({ configForms: plainCf })
    const pm = await mountBadge(plainApp)
    pm.badgeProps.onSelect(undefined)
    await settle()
    ok('F-01 无扩展字段时条目被删除（不留空对象）', tableOf(plainCf)[SESSION] === undefined)
  }

  // ── W1-F-02（负向 1）：mutate reject → 不得返回 true，且真的重试 ──
  {
    resetTimers()
    useFakeDateNow()
    const warns = []
    const originalWarn = console.warn
    try {
      const cf = makeConfigForms({
        allowlistValue: ALLOW,
        // 只让「单 op 的 sessions 写入」（deep 绑定）失败：ops.length === 1
        mutateImpl: (ops) => (ops.length === 1
          ? Promise.reject(new Error('transport down'))
          : Promise.resolve(true)),
      })
      const app = boot({ configForms: cf })
      const m = await mountBadge(app)
      const before = cf.mutateCalls.length
      console.warn = (...args) => { warns.push(args.map(String).join(' ')) }
      let accepted
      const pending = m.badgeProps.onSelectDeep({ provider: 'zhipu', model: 'glm-5.3-flash' })
      await settle()
      await advanceTime(3500)
      accepted = await pending
      check('F-02 mutate reject → 返回 false（不再谎报成功）', accepted, false)
      ok('F-02 mutate reject → 走重试链路（写尝试 > 1 次）', cf.mutateCalls.length - before > 1)
      ok('F-02 mutate reject → 失败 warn 一次',
        warns.some((s) => s.includes('deep-thinking binding was not accepted')))
      ok('F-02 mutate reject → 表里没有写入半成品 deep 字段', tableOf(cf)[SESSION] === undefined)
    } finally {
      console.warn = originalWarn
      restoreRealDateNow()
      resetTimers()
    }
  }

  // ── W1-F-02（负向 2）：mutate 明确拒绝（false）→ 返回 false ──
  {
    resetTimers()
    useFakeDateNow()
    const originalWarn = console.warn
    try {
      const cf = makeConfigForms({
        allowlistValue: ALLOW,
        mutateImpl: (ops) => (ops.length === 1
          ? Promise.resolve(false)
          : Promise.resolve(true)),
      })
      const app = boot({ configForms: cf })
      const m = await mountBadge(app)
      console.warn = () => {}
      let accepted
      const pending = m.badgeProps.onSelectDeep({ provider: 'magpie', model: 'auto/deepseek-flash' })
      await settle()
      await advanceTime(3500)
      accepted = await pending
      check('F-02 mutate→false → 返回 false', accepted, false)
    } finally {
      console.warn = originalWarn
      restoreRealDateNow()
      resetTimers()
    }
  }

  // ── W1-F-02 / W1-F-14（负向 4）：桥接缺失时返回值必须是 false（而不只是「没调用 mutate」）──
  {
    resetTimers()
    const app = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW, bridge: false }) })
    const m = await mountBadge(app)
    const originalWarn = console.warn
    console.warn = () => {}
    useFakeDateNow()
    let accepted
    try {
      const pending = m.badgeProps.onSelectDeep({ provider: 'zhipu', model: 'glm-5.3-flash' })
      await settle()
      // no-form 会重试到预算/次数上限；用假时钟把预算推过 3000ms
      await advanceTime(3500)
      accepted = await pending
    } finally {
      console.warn = originalWarn
      restoreRealDateNow()
    }
    check('F-02 桥接缺失 → onSelectDeep 返回 false（可被上层感知）', accepted, false)
    check('F-02 桥接缺失 → 没有任何 mutate 调用', app.configForms.mutateCalls.length, 0)
    resetTimers()
  }

  // ── W1-F-02（负向 3）：深写也受 64 条容量上限约束 ──
  {
    resetTimers()
    const cf = makeConfigForms({ allowlistValue: ALLOW })
    const seed = {}
    for (let i = 0; i < 64; i += 1) seed['sess-' + i] = { provider: 'p', model: 'm' + i }
    cf.setBridgeValue(seed)
    const app = boot({ configForms: cf })
    const m = await mountBadge(app)
    const accepted = await m.badgeProps.onSelectDeep({ provider: 'zhipu', model: 'glm-5.3-flash' })
    const table = tableOf(cf)
    check('F-02 容量上限：写后仍为 64 条（不再无上限增长）', Object.keys(table).length, 64)
    ok('F-02 容量上限：本会话条目在表内', table[SESSION] !== undefined)
    ok('F-02 容量上限：最旧的 sess-0 被淘汰', table['sess-0'] === undefined)
    check('F-02 容量上限：写入真实被接受', accepted, true)
    resetTimers()
  }

  // ── W1-F-03：桥接服务晚到 → deep 绑定展示立即重建订阅 ──
  //
  // 场景：configForms 服务已存在（ctx.get 拿得到），但 cordis 的 inject 回调
  // 还没执行（服务晚到）。此时桥接表单已可读，但 adopt/deep 两个 effect 早先
  // 只在挂载时跑过一次（form undefined 直接 return），依赖里没有「就绪」信号，
  // React 不会重跑——深绑要等换会话/重挂才出现。
  {
    resetTimers()
    const cf = makeConfigForms({ allowlistValue: ALLOW })
    cf.setBridgeValue({ [SESSION]: { deepProvider: 'zhipu', deepModel: 'glm-5.3-flash' } })
    const made = makeCtx({
      configForms: cf.service,
      modelDirectories: makeModelDirectories(groupsWith()).service,
      injectConfigForms: false,
      exposeConfigFormsToGet: true,
    })
    const loaded = loadModule({ storage: makeStorage() })
    loaded.mod.apply(made.ctx)
    instances.clear()
    const app = { ...loaded, ...made, configForms: cf, component: made.registered[0].component }
    const props = () => slotProps({ sessionId: SESSION })
    const m = mount(app, props())
    await settle()
    const opened = openMenu(app, m)
    const beforeRow = byTestId(opened.tree, DEEP_ROW)
    check('F-03 前置：桥接注入未到 → 行显示「未设置」', beforeRow?.props.value, '未设置')
    const closed = closeMenu(app, opened)
    // ① 就绪信号必须**可订阅**：组件订阅的桥接纪元要收到通知（真实 React 里
    //    useSyncExternalStore 收到通知即重渲染 → effect 依赖变化 → 重建订阅）。
    //    本替身不会因 store notify 自动重渲染，所以这里只断言「通知真的到达
    //    已挂载的订阅」，再配合下面 ② 的源码依赖断言，才不会变成自证。
    const before = (bucket('shell').storeNotifications ?? [])[3] ?? 0
    made.deliver('configForms')
    const after = (bucket('shell').storeNotifications ?? [])[3] ?? 0
    check('F-03 桥接晚到 → 已挂载订阅收到「就绪」通知（桥接纪元）', after - before, 1)
    // ② 三个订阅 effect 的依赖里必须有 bridgeEpoch，否则 React 不会重跑
    ok('F-03 源码：adopt / deep effect 依赖含 bridgeEpoch',
      /\}, \[sessionId, selectionHandle, bridgeEpoch\]\)/.test(source)
      && /\}, \[sessionId, bridgeEpoch\]\)/.test(source))
    ok('F-03 源码：启动对账 effect 依赖含 bridgeEpoch',
      /\}, \[selectionHandle, reasoningIndex, sessionId, bridgeEpoch\]\)/.test(source))
    ok('F-03 源码：桥接 inject 回调里 bump 纪元',
      /bridgeEpoch\.bump\(\)/.test(source))
    // ③ 到达后（外部重渲染一次）深绑即可显示
    const m2 = rerenderAll(app, closed, props())
    const m3 = rerenderAll(app, m2, props())
    const afterRow = byTestId(openMenu(app, m3).tree, DEEP_ROW)
    check('F-03 桥接晚到后 → deep 绑定可显示（重渲染路径）',
      afterRow?.props.value, 'zhipu/glm-5.3-flash')
    // ④ 服务销毁 → 纪元再 +1（effect 会重新走「服务缺失」分支）
    const beforeDestroy = (bucket('shell').storeNotifications ?? [])[3] ?? 0
    made.destroy('configForms')
    const afterDestroy = (bucket('shell').storeNotifications ?? [])[3] ?? 0
    check('F-03 桥接销毁 → 纪元再次通知', afterDestroy - beforeDestroy, 1)
    resetTimers()
  }

  // ── W1-F-09：bridge 缺失（no-form）耗尽也必须 warn ──
  {
    resetTimers()
    const warns = []
    const app = boot({ configForms: makeConfigForms({ bridge: false }) })
    let m = mount(app, slotProps())
    await settle()
    m = openMenu(app, m)
    m = drill(app, m, '模型')
    clickRow(app, m, (row) => row.props.role === 'menuitemradio')
    await settle()
    const originalWarn = console.warn
    console.warn = (...args) => { warns.push(args.map(String).join(' ')) }
    try {
      await tickIntervals(31)
    } finally {
      console.warn = originalWarn
    }
    ok('F-09 no-form 耗尽 → 也 warn 一次（不再静默）',
      warns.some((s) => s.includes('Host did not accept') && s.includes('no-form')))
    resetTimers()
  }

  // ── W1-F-12：快照不可读 → 绝不按空表重建覆盖整表；恢复后自动补写 ──
  {
    resetTimers()
    const cf = makeConfigForms({ allowlistValue: ALLOW })
    cf.setBridgeValue({ 'session-other': { provider: 'p', model: 'm' } })
    cf.setSnapshotBroken(true)
    const app = boot({ configForms: cf })
    let m = mount(app, slotProps())
    await settle()
    m = openMenu(app, m)
    m = drill(app, m, '模型')
    const before = cf.mutateCalls.length
    clickRow(app, m, (row) => row.props.role === 'menuitemradio')
    await settle()
    check('F-12 快照不可读 → 一次都没写（不按空表重建）', cf.mutateCalls.length, before)
    cf.setSnapshotBroken(false)
    check('F-12 快照不可读期间其它会话条目未丢',
      Object.keys(tableOf(cf)), ['session-other'])
    // 重试链仍在：恢复可读后下一次 tick 应成功写入，且两会话并存
    await tickIntervals(1)
    await settle()
    const table = tableOf(cf)
    ok('F-12 快照恢复 → 重试补写成功', table[SESSION] !== undefined)
    ok('F-12 快照恢复 → 其它会话条目仍在', table['session-other'] !== undefined)
    resetTimers()
  }

  // ── W1-F-10：设置外的显式选择不得显示成「继承主代理路由」 ──
  {
    resetTimers()
    const app = boot({
      configForms: makeConfigForms({ allowlistValue: { enabled: true, allowedModels: [
        { provider: 'zhipu', model: 'glm-5.3-flash' },
      ] } }),
      storage: makeStorage({
        'dsh.subagentRouteBadge.selection:session-1': JSON.stringify({ provider: 'magpie', model: 'auto/deepseek-flash' }),
      }),
    })
    const m = mount(app, slotProps({ policy: [{ provider: 'magpie', model: 'auto/deepseek-flash' }] }))
    const o = openMenu(app, m)
    const row = optionRows(o.tree).find((r) => r.props.label === '模型' && r.props.chevron === true)
    check('F-10 设置外显式选择 → 显示该路由 + 已不在设置列表中',
      row?.props.value, 'magpie/auto/deepseek-flash · 已不在设置列表中')
    // 真正「无选择」仍显示继承文案（语义不被破坏）
    const inheritApp = boot({ configForms: makeConfigForms({ allowlistValue: { enabled: true, allowedModels: [
      { provider: 'zhipu', model: 'glm-5.3-flash' },
    ] } }) })
    const inheritO = openMenu(inheritApp, mount(inheritApp, slotProps()))
    const inheritRow = optionRows(inheritO.tree).find((r) => r.props.label === '模型' && r.props.chevron === true)
    check('F-10 无选择 → 仍显示「继承主代理路由」', inheritRow?.props.value, '继承主代理路由')
    resetTimers()
  }

  // ── W1-F-11：重选同一模型必须保留既有 deepEffort ──
  {
    resetTimers()
    const cf = makeConfigForms({ allowlistValue: ALLOW })
    cf.setBridgeValue({ [SESSION]: { deepProvider: 'zhipu', deepModel: 'glm-5.3-flash', deepEffort: 'high' } })
    const app = boot({ configForms: cf })
    const m = await mountBadge(app)
    // 展示：title 显示 effort（value 仍是 provider/model 行值契约）
    const row = byTestId(openMenu(app, m).tree, DEEP_ROW)
    check('F-11 行 title 显示 deepEffort', row?.props.title, 'zhipu/glm-5.3-flash · high')
    check('F-11 行 value 仍为 provider/model', row?.props.value, 'zhipu/glm-5.3-flash')
    const accepted = await m.badgeProps.onSelectDeep({ provider: 'zhipu', model: 'glm-5.3-flash' })
    const entry = tableOf(cf)[SESSION]
    check('F-11 重选同模型 → deepEffort 保留 high', [entry.deepEffort, accepted], ['high', true])
    await m.badgeProps.onSelectDeep({ provider: 'magpie', model: 'auto/deepseek-flash' })
    check('F-11 换模型 → deepEffort 回空串哨兵（模型默认）',
      tableOf(cf)[SESSION].deepEffort, '')
    resetTimers()
  }

  // ── W1-F-25：目录服务晚到 → refresh() 触发 load() ──
  {
    resetTimers()
    const md = makeModelDirectories(groupsWith())
    const loaded = loadModule({ storage: makeStorage() })
    const made = makeCtx({
      configForms: makeConfigForms().service,
      modelDirectories: md.service,
      injectModelDirectories: false,
    })
    loaded.mod.apply(made.ctx)
    instances.clear()
    const app = { ...loaded, ...made, component: made.registered[0].component }
    mount(app, slotProps())
    check('F-25 前置：目录服务晚到前未 load', md.loadCalls(), 0)
    made.deliver('modelDirectories')
    await settle()
    ok('F-25 目录晚到 → refresh 触发 load()（幂等，不重复拉）', md.loadCalls() >= 1)
    resetTimers()
  }
}

// ════════════════════════════════════════════════════════════════
// [18] NEW-12：触发器文案两种状态一致（手动选择态补「子代理模型:」前缀）
//
// 用户实测：继承态显示「子代理模型: magpie/auto/deepseek-flash · 继承主代理」，
// 手动选择态只有「GLM 5.3 FlashX」（裸名），别人看不懂徽标在说什么。
// 判据：
//   ① 手动选择态 label 以 t('trigger.label') 前缀开头（且精确等于前缀+模型名）
//   ② 继承态文案保持原样（不重复加前缀）
//   ③ 中英文 locale 两套都带前缀（zh 用内置字典，en 用外壳传入的 t）
//   ④ 菜单选项行不带前缀（不污染菜单）
//   ⑤ title / aria 不受影响（aria 不得出现重复前缀）
// ════════════════════════════════════════════════════════════════
console.log('\n[18] NEW-12 触发器前缀一致性')
{
  const MODEL = 'GLM 5.3 FlashX'
  const M1 = { provider: 'zhipu', model: 'glm-5.3-flash' }
  const ALLOW = { enabled: true, allowedModels: [M1] }
  const storage = (route) => makeStorage({ 'dsh.subagentRouteBadge.selection': JSON.stringify(route) })
  const labelOf = (tree) => byTestId(tree, 'subagent-route-badge').children[1].children[0]
  const dirs = () => makeModelDirectories(groupsWith({ provider: 'zhipu', model: 'glm-5.3-flash', modelName: MODEL, providerName: 'Zhipu' }))

  // ① 手动选择态：前缀 + 官方模型名
  {
    const app = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW }), modelDirectories: dirs(), storage: storage(M1) })
    const m = mount(app, slotProps({ policy: [M1] }))
    check('NEW-12 ① 手动选择态 label 精确等于「子代理模型: 模型名」', labelOf(m.tree), '子代理模型: ' + MODEL)
    ok('NEW-12 ① 手动选择态以 t(trigger.label) 前缀开头',
      String(labelOf(m.tree)).startsWith('子代理模型:'))
    // ⑤ title / aria 不受影响
    const trigger = byTestId(m.tree, 'subagent-route-badge')
    ok('NEW-12 ⑤ title 仍是完整路由（无前缀要求，含 provider/model）',
      String(trigger.props.title).includes('zhipu/glm-5.3-flash'))
    check('NEW-12 ⑤ aria 用短标签，不出现重复前缀', String(trigger.props['aria-label']), '子代理模型：' + MODEL)
  }

  // ② 继承态：原文案保持
  {
    const app = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW }), modelDirectories: dirs() })
    const m = mount(app, slotProps())
    check('NEW-12 ② 继承态文案保持原样（前缀只加一次）',
      labelOf(m.tree), '子代理模型: magpie/auto/deepseek-flash · 继承主代理')
    ok('NEW-12 ② 继承态不出现重复前缀', !String(labelOf(m.tree)).includes('子代理模型: 子代理模型:'))
  }

  // ③ 双语：zh 内置字典 + en（外壳传入 t）
  {
    ok('NEW-12 ③ zh 字典含 trigger.label', /'trigger\.label': '子代理模型'/.test(source))
    ok('NEW-12 ③ en 字典含 trigger.label', /'trigger\.label': 'Subagent model'/.test(source))
    const enT = (key, params) => {
      if (key === 'trigger.label') return 'Subagent model'
      if (key === 'trigger.aria') return 'Subagent model: ' + (params?.route ?? '')
      if (key === 'trigger.inherit') return 'inherits parent'
      if (key === 'trigger.none') return 'not configured'
      return key
    }
    const app = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW }), modelDirectories: dirs(), storage: storage(M1) })
    const props = { ...slotProps({ policy: [M1] }), t: enT }
    const m = mount(app, props)
    check('NEW-12 ③ en 手动选择态前缀正确', labelOf(m.tree), 'Subagent model: ' + MODEL)
    ok('NEW-12 ③ en 前缀以 Subagent model: 开头', String(labelOf(m.tree)).startsWith('Subagent model:'))
    // 继承态要用**没有**本地选择的实例（换 app 而不是复用带 storage 的 app）
    const inheritApp = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW }), modelDirectories: dirs() })
    const inheritEn = mount(inheritApp, { ...slotProps(), t: enT })
    check('NEW-12 ③ en 继承态前缀正确',
      labelOf(inheritEn.tree), 'Subagent model: magpie/auto/deepseek-flash · inherits parent')
  }

  // ④ 菜单选项行不带前缀
  {
    const app = boot({ configForms: makeConfigForms({ allowlistValue: ALLOW }), modelDirectories: dirs(), storage: storage(M1) })
    const m = mount(app, slotProps({ policy: [M1] }))
    const o = openMenu(app, m)
    const row = optionRows(drill(app, o, '模型').tree).find((entry) => entry.props.role === 'menuitemradio')
    check('NEW-12 ④ 菜单模型行仍是裸模型名（不带前缀）', row?.props.label, MODEL)
    ok('NEW-12 ④ 菜单行不含「子代理模型」前缀', !String(row?.props.label).includes('子代理模型'))
    const mainRow = optionRows(openMenu(app, m).tree).find((entry) => entry.props.label === '模型' && entry.props.chevron === true)
    ok('NEW-12 ④ 主视图「模型」行 value 也不带前缀', !String(mainRow?.props.value).includes('子代理模型:'))
  }
}

console.log('\n=== 结果: ' + pass + ' 通过, ' + fail + ' 失败 ===')
if (fail > 0) {
  console.log('失败项:')
  for (const label of failedLabels) console.log('  - ' + label)
  process.exitCode = 1
}
