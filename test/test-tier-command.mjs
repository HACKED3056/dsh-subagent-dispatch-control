/**
 * /tier 会话级命令自测（【变更 2026-11-27 档位配置】按「编辑档位绑定」语义重写）。
 *
 * 旧版断言（切换当前档位语义：recordConfirmedTier / 已切换到…档 / tier-state 读写）
 * 已按【变更】整体替换为本套件——/tier 现在只编辑三档绑定（tier-config + 徽标 tier*
 * 字段），绝不写 tier-state、绝不写徽标当前选择（provider/model/effort）。
 *
 * 覆盖（fake ctx：settings（官方白名单 ns + 徽标 ns，mutate 回写）/ userQuestions /
 * commands.register 捕获；零依赖、不启动 DSH、不写真实 ~/.dsh）：
 *   §1 parseTierAction 纯函数：空输入 = status、中文/英文档位词与别名、第二参
 *      继承（clear）、第二参 provider/model（bind，大小写保留）、继承 / 查看 /
 *      帮助、未知 → undefined、非字符串 → undefined；
 *   §2 注册契约：name='tier'、description / input.hint（中文 hint）逐字钉死、
 *      handler async、经真实 apply 接线、config 双参透传；
 *   §3 查看语义：空输入 / 查看 / status 三态一致；未绑定 → 「未设置（继承主代理）」；
 *      绑定后逐档显示 provider/model + 尾注「不改变当前模型」；
 *   §4 选择器语义：官方白名单 ns 驱动选项表（继承主代理在首位）、detail 文案钉死、
 *      选择模型 → tier-config 写入 + 徽标 tier* 字段写入、选择「继承主代理」→ 清除、
 *      超时 → error + 可用清单 + 直接指定提示、答复为空 → error；
 *   §5 直接指定：命中白名单 → 双写 + 回执钉死；不在白名单 → error + 可用清单 +
 *      「未绑定、档位配置未更改」；非 provider/model 形式 → error；
 *   §6 继承语义：/tier 继承 清全部（内存 + 徽标字段）、/tier 深度 继承 只清该档
 *      （其它档字段保留）；
 *   §7 降级与真伪：无 userQuestions → error、白名单为空 → error 且可用（白名单为空）、
 *      settings 缺失时绑定仍成功且回执写徽标失败、失败绝不写 tier-config、
 *      绝不写 tier-state / 徽标当前选择、会话隔离、handler 吞异常。
 *   §8 【变更 2026-11-27 badge 绑定并读】/tier 查看合并显示徽标 tier* 绑定：
 *      badge deep 绑定（01 徽标「深度思考代理模型」二级菜单写下）显示 provider/model
 *      并标注「（徽标）」；badge 与 tier-config 并存 → tier-config 优先显示（不标注）；
 *      清除后（tier-config 与徽标字段都删）→ 显示未设置；badge 读不到 → 静默退回。
 *
 * 运行：node test/test-tier-command.mjs
 * 输出：=== 结果: N 通过, M 失败 ===；失败时退出码 1。
 */

import assert from 'node:assert/strict'

const { parseTierAction, createTierCommandHandler, installTierCommand } = await import('../lib/command.mjs')
const tierConfig = await import('../lib/tier-config.mjs')
const tierState = await import('../lib/tier-state.mjs')
const { apply } = await import('../lib/index.js')

let pass = 0
let fail = 0
// W7-004：断言从 JSON.stringify 比较改为 assert.deepEqual（strict）。
// 旧写法把数组里的 undefined 序列化成 null（例：test-tier-command:433 的四元组期望
// [undefined,undefined,undefined,undefined]，实际 null 也能通过），且受键顺序影响。
function check(label, actual, expected) {
  try {
    assert.deepEqual(actual, expected)
    pass++
    console.log('  ✓ ' + label)
  } catch {
    fail++
    console.log('  ✗ ' + label + '\n      期望: ' + JSON.stringify(expected) + '\n      实际: ' + JSON.stringify(actual))
  }
}
function checkTruthy(label, actual) {
  if (actual === true || (typeof actual === 'function')) { pass++; console.log('  ✓ ' + label) }
  else { fail++; console.log('  ✗ ' + label + '（实际: ' + String(actual) + '）') }
}

// ── 测试夹具 ──
const OFFICIAL_WL_NS = 'subagent-model-selection-settings'
const BADGE_NS = 'subagent-route-badge'
const OFFICIAL_ROUTES = [
  { provider: 'magpie', model: 'zhipu/glm-5.3' },
  { provider: 'magpie', model: 'deepseek-v4-flash' },
]

/**
 * fake ctx：官方白名单 ns（describe）+ 徽标 ns（describe + mutate 回写，含 revision）+
 * userQuestions（脚本化答复）+ commands.register 捕获 + 投影白名单（allowedRoutesOf 回退用）。
 * answer 脚本：'first' = 选第一条白名单模型；'inherit' = 选「继承主代理」；
 * 函数 = 原样调用（可自定义答复 / 永不 resolve）。
 */
function makeCtx({ official = OFFICIAL_ROUTES, officialEnabled = true, badgeTable = {}, answer = 'first', withSettings = true, withQuestions = true, projectionRoutes = undefined } = {}) {
  const registered = []
  const state = {
    warns: [],
    badgeValue: { sessions: JSON.stringify(badgeTable) },
    badgeRevision: 7,
    badgeMutations: [],
    asked: [],
  }
  const settings = withSettings
    ? {
        describe: async () => [
          official === null
            ? { ns: OFFICIAL_WL_NS, value: {}, revision: state.badgeRevision }
            : { ns: OFFICIAL_WL_NS, value: { enabled: officialEnabled, allowedModels: official }, revision: state.badgeRevision },
          { ns: BADGE_NS, value: state.badgeValue, revision: state.badgeRevision },
        ],
        async mutate(ns, ops, revision) {
          state.badgeMutations.push({ ns, ops, revision })
          for (const op of ops) {
            if (op.op === 'set' && op.path.length === 1) state.badgeValue[op.path[0]] = op.value
          }
          state.badgeRevision += 1
        },
      }
    : undefined
  const answerer = withQuestions
    ? {
        async ask(request) {
          state.asked.push(request)
          if (typeof answer === 'function') return answer(request)
          const question = request.questions[0]
          const label = answer === 'inherit'
            ? question.options[0].label
            : answer === 'first'
              ? question.options[1].label
              : answer
          return { answers: [{ id: question.id, selected: label === '' ? [] : [label] }] }
        },
      }
    : undefined
  const target = {
    get(service) {
      if (service === 'commands') return { register(definition) { registered.push(definition); return () => {} } }
      if (service === 'settings') return settings
      if (service === 'userQuestions') return answerer
      if (service === 'sessionProjections') {
        return { async register() { return { stateOf: () => projectionRoutes ?? official ?? [], async dispose() {} } } }
      }
      if (service === 'agentTeams') return { isEnabled: () => false }
      if (service === 'tools') {
        return { view: () => ({ visible: new Map(), knownNames: new Set() }), definitions: () => [] }
      }
      if (service === 'llm') return { listProviders: () => [] }
      return undefined
    },
    on() {},
    effect(fn) { const cleanup = fn(); return () => { if (typeof cleanup === 'function') cleanup() } },
    logger: {
      warn(...args) { state.warns.push(args.map(String).join(' ')) },
      debug() {},
    },
    tools: { register() { return () => {} } },
    inject(deps, cb) {
      if (deps.includes('commands')) cb({ get: (name) => target.get(name) })
      return { dispose() {} }
    },
  }
  return { ctx: target, registered, state }
}

function makeAgent(sessionId) {
  return { options: { provider: 'parent', model: 'parent-model' }, session: { id: sessionId, requestHeader: () => undefined } }
}

/** 经真实 apply 拿到注册的 /tier 定义（走 index.js 接线路径）。 */
function tierDefViaApply(options) {
  const h = makeCtx(options)
  tierConfig.__resetTierConfig()
  tierState.__resetTierState()
  apply(h.ctx)
  const def = h.registered.find((d) => d.name === 'tier')
  return { ...h, def }
}

const invoke = async (def, agent, rawInput) => def.handler({ agent, rawInput })

console.log('§1 parseTierAction 纯函数（新别名表 / 二词输入 / 未知）')
{
  check('§1.1 空输入 → status（含纯空白）', [parseTierAction(''), parseTierAction('   ')], [{ action: 'status' }, { action: 'status' }])
  check('§1.2 深度/deep → select deep', [parseTierAction('深度'), parseTierAction('deep'), parseTierAction('DEEP')], [{ action: 'select', tier: 'deep' }, { action: 'select', tier: 'deep' }, { action: 'select', tier: 'deep' }])
  check('§1.3 标准/standard → select standard', [parseTierAction('标准'), parseTierAction('standard')], [{ action: 'select', tier: 'standard' }, { action: 'select', tier: 'standard' }])
  check('§1.4 快速/cheap/fast/浅度 → select cheap', [parseTierAction('快速'), parseTierAction('cheap'), parseTierAction('fast'), parseTierAction('浅度')],
    [{ action: 'select', tier: 'cheap' }, { action: 'select', tier: 'cheap' }, { action: 'select', tier: 'cheap' }, { action: 'select', tier: 'cheap' }])
  check('§1.5 深度 继承 / deep inherit → clear deep（只清该档）', [parseTierAction('深度 继承'), parseTierAction('deep inherit'), parseTierAction('deep off')],
    [{ action: 'clear', tier: 'deep' }, { action: 'clear', tier: 'deep' }, { action: 'clear', tier: 'deep' }])
  check('§1.6 快速 继承 → clear cheap', parseTierAction('快速 继承'), { action: 'clear', tier: 'cheap' })
  check('§1.7 深度 provider/model → bind（大小写保留）', parseTierAction('深度 Magpie/Deepseek-V4'),
    { action: 'bind', tier: 'deep', target: 'Magpie/Deepseek-V4' })
  check('§1.8 继承/inherit/off → inherit（清全部）', [parseTierAction('继承'), parseTierAction('inherit'), parseTierAction('off')],
    [{ action: 'inherit' }, { action: 'inherit' }, { action: 'inherit' }])
  check('§1.9 查看/status/状态/view/空 → status', [parseTierAction('查看'), parseTierAction('status'), parseTierAction('状态'), parseTierAction('view')],
    [{ action: 'status' }, { action: 'status' }, { action: 'status' }, { action: 'status' }])
  check('§1.10 帮助/help → help', [parseTierAction('帮助'), parseTierAction('help')], [{ action: 'help' }, { action: 'help' }])
  check('§1.11 未知词 / 非字符串 → undefined', [parseTierAction('gibberish'), parseTierAction('deepx'), parseTierAction(42), parseTierAction(undefined), parseTierAction(null)],
    [undefined, undefined, undefined, undefined, undefined])
}

console.log('§2 注册契约：name / description / 中文 hint / handler / apply 接线')
{
  tierConfig.__resetTierConfig()
  const h = makeCtx()
  const ok = installTierCommand(h.ctx)
  check('§2.1 真实宿主路径返回 true（inject 回调已注册）', ok, true)
  check('§2.2 恰好注册 1 条命令定义', h.registered.length, 1)
  const def = h.registered[0]
  check('§2.3 name=tier', def.name, 'tier')
  check('§2.4 description 逐字钉死（编辑档位模型）', def.description, '配置子代理各档位使用的模型（深度/标准/快速），从官方白名单选择')
  check('§2.5 input.hint 必须是中文', def.input, { hint: '深度 | 标准 | 快速 | 继承 | 查看' })
  checkTruthy('§2.6 handler 是 async 函数', typeof def.handler === 'function' && def.handler.constructor.name === 'AsyncFunction')
  const wired = tierDefViaApply()
  check('§2.7 lib/index.js apply 接线：apply 后 commands 注册了 /tier', wired.def !== undefined, true)
  tierConfig.__resetTierConfig()
}

console.log('§3 查看语义（status / 查看 / 空输入；未设置 / 已绑定逐档显示）')
{
  tierConfig.__resetTierConfig()
  const wired = tierDefViaApply()
  const def = wired.def
  const agent = makeAgent('s3-main')
  let out = await invoke(def, agent, '')
  check('§3.1 未绑定时三档全「未设置（继承主代理）」+ 尾注不改变当前模型',
    [out.kind, out.text.includes('深度思考档：未设置（继承主代理）'), out.text.includes('标准档：未设置（继承主代理）'), out.text.includes('快速档：未设置（继承主代理）'), out.text.includes('不改变当前模型')],
    ['success', true, true, true, true])
  out = await invoke(def, agent, 'status')
  check('§3.2 显式 status 与空输入同一文案', out.text, (await invoke(def, agent, '')).text)
  out = await invoke(def, agent, '查看')
  check('§3.3 中文「查看」同一文案', out.text, (await invoke(def, agent, '')).text)
  tierConfig.setTierBinding('s3-main', 'deep', OFFICIAL_ROUTES[0])
  tierConfig.setTierBinding('s3-main', 'cheap', OFFICIAL_ROUTES[1])
  out = await invoke(def, agent, '')
  check('§3.4 已绑定档显示 provider/model，未绑定档仍写未设置',
    [out.text.includes('深度思考档：magpie/zhipu/glm-5.3'), out.text.includes('标准档：未设置（继承主代理）'), out.text.includes('快速档：magpie/deepseek-v4-flash')],
    [true, true, true])
  check('§3.5 会话隔离：另一会话的 status 不显示别会话的绑定', !(await invoke(def, makeAgent('s3-other'), '')).text.includes('magpie/zhipu/glm-5.3'), true)
  tierConfig.__resetTierConfig()
}

console.log('§4 选择器语义（官方白名单驱动 / 双写 / 继承选项 / 超时 / 空答复）')
{
  // 4a 选择第一条白名单模型 → tier-config + 徽标 tier* 字段双写
  tierConfig.__resetTierConfig()
  {
    const wired = tierDefViaApply()
    const def = wired.def
    const agent = makeAgent('s4a')
    const out = await invoke(def, agent, '深度')
    check('§4.1 /tier 深度（无第二参数）→ 弹选择器且选择后回执钉死',
      [out.kind, out.text], ['success', '「深度思考档」已绑定：magpie/zhipu/glm-5.3（本会话，不改变当前模型）；徽标绑定字段已同步'])
    check('§4.2 tier-config 确实写入深度档绑定', tierConfig.readTierBinding('s4a', 'deep'), OFFICIAL_ROUTES[0])
    const entry = JSON.parse(wired.state.badgeValue.sessions)['s4a']
    check('§4.3 徽标条目写入 tier* 字段（deepProvider/Model/Effort）',
      [entry.deepProvider, entry.deepModel, entry.deepEffort], ['magpie', 'zhipu/glm-5.3', ''])
    const request = wired.state.asked[0]
    check('§4.4 选择器请求形状：单问 / id / header / detail 逐字',
      [request.questions.length, request.questions[0].id, request.questions[0].header, request.questions[0].detail],
      [1, 'tier-model', '选择模型', '来自官方子代理白名单；只改档位配置，不改变当前会话模型。'])
    check('§4.5 选项表 = 继承主代理在首位 + 官方白名单逐条',
      request.questions[0].options,
      [{ label: '继承主代理（不指定）', description: '该档位不绑定模型' },
        { label: 'magpie/zhipu/glm-5.3', description: '官方白名单' },
        { label: 'magpie/deepseek-v4-flash', description: '官方白名单' }])
    check('§4.6 题面带档位名', request.questions[0].question, '选择「深度思考档」使用的模型')
  }

  // 4b 选择「继承主代理」→ 只清该档
  tierConfig.__resetTierConfig()
  {
    const wired = tierDefViaApply({ answer: 'inherit' })
    const def = wired.def
    const agent = makeAgent('s4b')
    tierConfig.setTierBinding('s4b', 'deep', OFFICIAL_ROUTES[0])
    wired.state.badgeValue.sessions = JSON.stringify({ s4b: { provider: 'ui', model: 'ui-model', effort: '', deepProvider: 'magpie', deepModel: 'zhipu/glm-5.3', deepEffort: '' } })
    const out = await invoke(def, agent, '深度')
    check('§4.7 选择「继承主代理」→ 清除深度档绑定（回执钉死）',
      [out.kind, out.text], ['success', '已清除深度思考档绑定（继承主代理）；徽标绑定字段已清除'])
    check('§4.8 tier-config 深度档已清', tierConfig.readTierBinding('s4b', 'deep'), undefined)
    const entry = JSON.parse(wired.state.badgeValue.sessions)['s4b']
    check('§4.9 徽标 tier* 字段已删、当前选择三键原样保留',
      [entry.deepProvider, entry.deepModel, entry.deepEffort, entry.provider, entry.model],
      [undefined, undefined, undefined, 'ui', 'ui-model'])
  }

  // 4c 超时 → error + 可用清单 + 直接指定提示
  tierConfig.__resetTierConfig()
  {
    const wired = tierDefViaApply({ answer: () => new Promise(() => {}) })
    // 注入 config.askTimeoutMs 接缝：直接构造 handler（不走 apply 的默认 config）
    const def = { handler: createTierCommandHandler(wired.ctx, { askTimeoutMs: 40 }) }
    const out = await invoke(def, makeAgent('s4c'), '快速')
    check('§4.10 选择超时 → kind:error 且不编造绑定',
      [out.kind, tierConfig.readTierBinding('s4c', 'cheap')], ['error', undefined])
    check('§4.11 超时回执写「未更改」+ 列出可用模型 + 直接指定提示',
      [out.text.includes('选择未完成'), out.text.includes('档位绑定未更改'), out.text.includes('magpie/zhipu/glm-5.3'), out.text.includes('/tier 快速 magpie/zhipu/glm-5.3')],
      [true, true, true, true])
  }

  // 4d 答复为空（用户跳过）→ error，不写绑定
  tierConfig.__resetTierConfig()
  {
    const wired = tierDefViaApply({ answer: '' })
    const def = wired.def
    const out = await invoke(def, makeAgent('s4d'), '标准')
    check('§4.12 答复为空 → error + 未更改（不把跳过冒充成绑定）',
      [out.kind, out.text.includes('未获取到选择'), out.text.includes('档位绑定未更改'), tierConfig.readTierBinding('s4d', 'standard')],
      ['error', true, true, undefined])
  }

  // 4e 各档动作带对档位名（standard → 标准档）
  tierConfig.__resetTierConfig()
  {
    const wired = tierDefViaApply()
    const def = wired.def
    const out = await invoke(def, makeAgent('s4e'), '标准')
    check('§4.13 /tier 标准 选择后写标准档（档位词正确）',
      [out.text.includes('「标准档」已绑定'), tierConfig.readTierBinding('s4e', 'standard')], [true, OFFICIAL_ROUTES[0]])
    const outFast = await invoke(def, makeAgent('s4f'), '快速')
    check('§4.14 /tier 快速 选择后写快速档',
      [outFast.text.includes('「快速档」已绑定'), tierConfig.readTierBinding('s4f', 'cheap')], [true, OFFICIAL_ROUTES[0]])
  }
  tierConfig.__resetTierConfig()
}

console.log('§5 直接指定（provider/model / 白名单校验 / 形式校验）')
{
  tierConfig.__resetTierConfig()
  {
    const wired = tierDefViaApply()
    const def = wired.def
    const agent = makeAgent('s5a')
    const out = await invoke(def, agent, '深度 magpie/deepseek-v4-flash')
    check('§5.1 直接指定命中白名单 → 双写 + 回执钉死',
      [out.kind, out.text], ['success', '「深度思考档」已绑定：magpie/deepseek-v4-flash（本会话，不改变当前模型）；徽标绑定字段已同步'])
    check('§5.2 tier-config 深度档 = 指定路由', tierConfig.readTierBinding('s5a', 'deep'), { provider: 'magpie', model: 'deepseek-v4-flash' })
    const entry = JSON.parse(wired.state.badgeValue.sessions)['s5a']
    check('§5.3 徽标 tier* 字段 = 指定路由',
      [entry.deepProvider, entry.deepModel], ['magpie', 'deepseek-v4-flash'])
    const outStd = await invoke(def, makeAgent('s5b'), 'standard magpie/zhipu/glm-5.3')
    check('§5.4 英文别名 + 直接指定同样可用（标准档）',
      [outStd.kind, tierConfig.readTierBinding('s5b', 'standard')], ['success', OFFICIAL_ROUTES[0]])
  }
  tierConfig.__resetTierConfig()
  {
    const wired = tierDefViaApply()
    const def = wired.def
    const out = await invoke(def, makeAgent('s5c'), '深度 magpie/not-in-wl')
    check('§5.5 不在白名单 → error + 可用清单 + 未更改',
      [out.kind, out.text.includes('不在本会话官方白名单'), out.text.includes('magpie/zhipu/glm-5.3'), out.text.includes('未绑定、档位配置未更改'), tierConfig.readTierBinding('s5c', 'deep')],
      ['error', true, true, true, undefined])
    const outForm = await invoke(def, makeAgent('s5d'), '深度 not-a-route')
    check('§5.6 非 provider/model 形式（无 /）→ error + 未更改',
      [outForm.kind, outForm.text.includes('不是 provider/model 形式'), outForm.text.includes('未绑定、档位配置未更改'), tierConfig.readTierBinding('s5d', 'deep')],
      ['error', true, true, undefined])
    const outBare = await invoke(def, makeAgent('s5e'), '深度 magpie/')
    check('§5.7 空 model 段 → error（不绑定空串）',
      [outBare.kind, outBare.text.includes('不是 provider/model 形式'), tierConfig.readTierBinding('s5e', 'deep')],
      ['error', true, undefined])
  }
  tierConfig.__resetTierConfig()
}

console.log('§6 继承语义（/tier 继承 清全部 / /tier 深度 继承 只清该档）')
{
  tierConfig.__resetTierConfig()
  {
    const wired = tierDefViaApply()
    const def = wired.def
    const agent = makeAgent('s6a')
    tierConfig.setTierBinding('s6a', 'deep', OFFICIAL_ROUTES[0])
    tierConfig.setTierBinding('s6a', 'standard', OFFICIAL_ROUTES[1])
    tierConfig.setTierBinding('s6a', 'cheap', OFFICIAL_ROUTES[0])
    wired.state.badgeValue.sessions = JSON.stringify({ s6a: { deepProvider: 'magpie', deepModel: 'zhipu/glm-5.3', deepEffort: '', standardProvider: 'magpie', standardModel: 'deepseek-v4-flash', standardEffort: '', cheapProvider: 'magpie', cheapModel: 'zhipu/glm-5.3', cheapEffort: '' } })
    const out = await invoke(def, agent, '继承')
    check('§6.1 /tier 继承 → 清全部回执钉死', [out.kind, out.text], ['success', '已清除全部档位绑定（继承主代理）；徽标绑定字段已清除'])
    check('§6.2 tier-config 三档全空', tierConfig.readTierConfig('s6a'), undefined)
    const entry = JSON.parse(wired.state.badgeValue.sessions)['s6a']
    check('§6.3 徽标九个 tier* 字段全删',
      [entry.deepProvider, entry.deepModel, entry.deepEffort, entry.standardProvider, entry.standardModel, entry.standardEffort, entry.cheapProvider, entry.cheapModel, entry.cheapEffort],
      [undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined])
  }
  tierConfig.__resetTierConfig()
  {
    const wired = tierDefViaApply()
    const def = wired.def
    const agent = makeAgent('s6b')
    tierConfig.setTierBinding('s6b', 'deep', OFFICIAL_ROUTES[0])
    tierConfig.setTierBinding('s6b', 'cheap', OFFICIAL_ROUTES[1])
    wired.state.badgeValue.sessions = JSON.stringify({ s6b: { deepProvider: 'magpie', deepModel: 'zhipu/glm-5.3', deepEffort: '', cheapProvider: 'magpie', cheapModel: 'deepseek-v4-flash', cheapEffort: '' } })
    const out = await invoke(def, agent, '深度 继承')
    check('§6.4 /tier 深度 继承 → 只清深度档（回执钉死）',
      [out.kind, out.text], ['success', '已清除深度思考档绑定（继承主代理）；徽标绑定字段已清除'])
    check('§6.5 tier-config：深度空、快速保留',
      [tierConfig.readTierBinding('s6b', 'deep'), tierConfig.readTierBinding('s6b', 'cheap')], [undefined, OFFICIAL_ROUTES[1]])
    const entry = JSON.parse(wired.state.badgeValue.sessions)['s6b']
    check('§6.6 徽标只删 deep* 字段、cheap* 保留',
      [entry.deepProvider, entry.deepModel, entry.deepEffort, entry.cheapProvider, entry.cheapModel],
      [undefined, undefined, undefined, 'magpie', 'deepseek-v4-flash'])
    const outFast = await invoke(def, makeAgent('s6c'), 'fast inherit')
    check('§6.7 英文别名 fast inherit 同样只清快速档',
      [outFast.kind, outFast.text.startsWith('已清除快速档绑定（继承主代理）')], ['success', true])
  }
  tierConfig.__resetTierConfig()
}

console.log('§7 降级与真伪（无提问服务 / 白名单为空 / settings 缺失 / 绝不写 tier-state 与当前选择 / 吞异常）')
{
  // 7a 无 userQuestions
  tierConfig.__resetTierConfig()
  {
    const wired = tierDefViaApply({ withQuestions: false })
    const def = wired.def
    const out = await invoke(def, makeAgent('s7a'), '深度')
    check('§7.1 无 userQuestions → error + 未更改 + 直接指定提示',
      [out.kind, out.text.includes('本环境没有提问服务'), out.text.includes('档位绑定未更改'), out.text.includes('/tier 深度 magpie/zhipu/glm-5.3'), tierConfig.readTierBinding('s7a', 'deep')],
      ['error', true, true, true, undefined])
  }
  // 7b 白名单为空（官方白名单 value 无 allowedModels、投影也空）
  tierConfig.__resetTierConfig()
  {
    const wired = tierDefViaApply({ official: null, projectionRoutes: [] })
    const def = wired.def
    const out = await invoke(def, makeAgent('s7b'), '深度')
    check('§7.2 白名单为空 → 选择器 error 且「可用：（白名单为空）」',
      [out.kind, out.text.includes('可用：（白名单为空）'), tierConfig.readTierBinding('s7b', 'deep')], ['error', true, undefined])
    const outBind = await invoke(def, makeAgent('s7c'), '深度 magpie/x')
    check('§7.3 白名单为空时直接指定必然失败（不在白名单）',
      [outBind.kind, outBind.text.includes('可用：（白名单为空）'), tierConfig.readTierBinding('s7c', 'deep')], ['error', true, undefined])
  }
  // 7b2 【新增 2026-11-28 L6/W4-04 跨工位】官方 enabled:false ⇒ 白名单整体无效（W4-04）。
  // 旧实现只取 allowedModels 数组，会把「已禁用」的白名单当可绑定清单展示/绑定。
  // 这两条同时是 test-mutation M32 的守护锚（删掉 enabled===false 早退 → 这里必须红）。
  tierConfig.__resetTierConfig()
  {
    const wired = tierDefViaApply({ officialEnabled: false, projectionRoutes: [] })
    const def = wired.def
    const out = await invoke(def, makeAgent('s7b2'), '深度')
    check('§7.2b 官方 enabled:false（仍配了 allowedModels 也视为白名单为空）→ 选择器 error 且「可用：（白名单为空）」',
      [out.kind, out.text.includes('可用：（白名单为空）'), out.text.includes('magpie/zhipu/glm-5.3')], ['error', true, false])
    const outBind = await invoke(def, makeAgent('s7b2'), '深度 magpie/zhipu/glm-5.3')
    check('§7.2c 官方 enabled:false → 直接指定被禁用路由必然失败且不写绑定',
      [outBind.kind, outBind.text.includes('可用：（白名单为空）'), tierConfig.readTierBinding('s7b2', 'deep')], ['error', true, undefined])
  }
  // 7c settings 缺失：直接指定仍成功（绑定生效），徽标失败如实写
  tierConfig.__resetTierConfig()
  {
    const wired = tierDefViaApply({ withSettings: false })
    const def = wired.def
    const out = await invoke(def, makeAgent('s7d'), '深度 magpie/zhipu/glm-5.3')
    check('§7.4 settings 缺失：绑定仍成功（tier-config 已写）',
      [out.kind, tierConfig.readTierBinding('s7d', 'deep')], ['success', OFFICIAL_ROUTES[0]])
    check('§7.5 settings 缺失：回执写徽标同步失败与原因',
      out.text.includes('；⚠ 徽标绑定同步失败（settings-unavailable），界面可能仍显示旧绑定'), true)
    const outInh = await invoke(def, makeAgent('s7d'), '继承')
    check('§7.6 settings 缺失：inherit 仍 success + 如实写清除未生效',
      [outInh.kind, outInh.text.startsWith('已清除全部档位绑定（继承主代理）；⚠ 徽标绑定同步失败（settings-unavailable）')],
      ['success', true])
  }
  // 7d 绝不写 tier-state / 徽标当前选择（核心红线）
  tierConfig.__resetTierConfig()
  tierState.__resetTierState()
  {
    const wired = tierDefViaApply()
    const def = wired.def
    const agent = makeAgent('s7e')
    await invoke(def, agent, '深度 magpie/zhipu/glm-5.3')
    await invoke(def, agent, '快速')
    await invoke(def, agent, '深度')
    check('§7.7 红线：全部动作后 tier-state 仍为空（绝不切换当前档位）', tierState.readConfirmedTier('s7e'), undefined)
    const entry = JSON.parse(wired.state.badgeValue.sessions)['s7e']
    check('§7.8 红线：徽标当前选择三键不被写（provider/model/effort 不存在）',
      [entry.provider, entry.model, entry.effort, entry.updatedBy], [undefined, undefined, undefined, undefined])
    check('§7.9 徽标条目只有 tier* 绑定字段',
      [entry.deepProvider, entry.cheapProvider], ['magpie', 'magpie'])
  }
  // 7e 会话隔离：绑定为会话键维度
  tierConfig.__resetTierConfig()
  {
    const wired = tierDefViaApply()
    const def = wired.def
    await invoke(def, makeAgent('s7f-a'), '深度 magpie/zhipu/glm-5.3')
    check('§7.10 另一会话读不到该绑定', tierConfig.readTierBinding('s7f-b', 'deep'), undefined)
  }
  // 7f handler 吞异常（hostile getter）
  tierConfig.__resetTierConfig()
  {
    const wired = tierDefViaApply()
    const hostileInvocation = { agent: makeAgent('s7g'), get rawInput() { throw new Error('rawInput getter exploded') } }
    let out
    let threw
    try { out = await wired.def.handler(hostileInvocation) } catch (error) { threw = error }
    check('§7.11 hostile invocation：handler 不冒泡、返回 error + 「档位操作失败」前缀',
      [threw === undefined, out?.kind, out?.text.startsWith('档位操作失败：')], [true, 'error', true])
  }
  // 7g mutate 抛错（revision 冲突形状）：绑定仍成功、徽标失败如实写
  tierConfig.__resetTierConfig()
  {
    const wired = tierDefViaApply()
    const def = wired.def
    wired.ctx.get = (service) => {
      if (service === 'settings') {
        return {
          describe: async () => [
            { ns: OFFICIAL_WL_NS, value: { enabled: true, allowedModels: OFFICIAL_ROUTES }, revision: 7 },
            { ns: BADGE_NS, value: { sessions: JSON.stringify({}) }, revision: 7 },
          ],
          async mutate() { throw new Error('settings conflict') },
        }
      }
      if (service === 'commands') return { register() { return () => {} } }
      if (service === 'userQuestions') {
        return { async ask(request) { return { answers: [{ id: request.questions[0].id, selected: [request.questions[0].options[1].label] }] } } }
      }
      if (service === 'sessionProjections') {
        return { async register() { return { stateOf: () => OFFICIAL_ROUTES, async dispose() {} } } }
      }
      if (service === 'agentTeams') return { isEnabled: () => false }
      if (service === 'tools') { return { view: () => ({ visible: new Map(), knownNames: new Set() }), definitions: () => [] } }
      if (service === 'llm') return { listProviders: () => [] }
      return undefined
    }
    const out = await invoke(def, makeAgent('s7h'), '深度')
    check('§7.12 mutate 抛错：选择仍成功，回执写徽标失败原因',
      [out.kind, out.text.includes('已绑定'), out.text.includes('⚠ 徽标绑定同步失败（settings conflict）'), tierConfig.readTierBinding('s7h', 'deep')],
      ['success', true, true, OFFICIAL_ROUTES[0]])
  }
  // 7h usage / 未识别
  tierConfig.__resetTierConfig()
  {
    const wired = tierDefViaApply()
    const def = wired.def
    const out = await invoke(def, makeAgent('s7i'), 'gibberish')
    check('§7.13 未知输入 → kind:error 且带中文用法',
      [out.kind, out.text.includes('用法：/tier 深度 | 标准 | 快速 | 继承 | 查看')], ['error', true])
    const help = await invoke(def, makeAgent('s7i'), '帮助')
    check('§7.14 帮助 → success + usage', [help.kind, help.text.includes('深度 | 标准 | 快速 | 继承 | 查看')], ['success', true])
    const noSession = await invoke(def, { options: {}, session: {} }, '深度 magpie/x')
    check('§7.15 取不到会话键 → error（绑定无法按会话记录）',
      [noSession.kind, noSession.text.includes('取不到当前会话标识')], ['error', true])
  }
  tierConfig.__resetTierConfig()
  tierState.__resetTierState()
}

console.log('§8 【变更 2026-11-27 badge 绑定并读】/tier 查看合并显示徽标 tier* 绑定（tier-config 优先）')
{
  // 01 徽标「深度思考代理模型」二级菜单把选择写进徽标宿主会话表条目的
  // deepProvider/deepModel/deepEffort（badge-sync.readTierBindings 读取）。本节验证：
  //   · 徽标绑定存在 → status 显示 provider/model 并标注「（徽标）」（tier-config 没写）；
  //   · badge 与 tier-config 并存 → tier-config 优先显示（无「徽标」标注，与
  //     tools.resolveModelTierOf 的合并序一致：badge → tier-config）；
  //   · /tier 深度 继承 清掉两层 → 回到「未设置（继承主代理）」；
  //   · badge 读不到（settings 缺失 / 无 ns / 无 deep 字段）→ 静默退回旧行为。
  // 用例前清场；settings 替身经 makeCtx 的 badgeTable 参数喂徽标会话表。
  tierConfig.__resetTierConfig()
  tierState.__resetTierState()
  try {
    // 8a 徽标 deep 绑定存在（tier-config 空）→ 深度档显示 provider/model（徽标）
    {
      const wired = tierDefViaApply({ badgeTable: { s8a: { provider: 'ui', model: 'ui-model', effort: '', deepProvider: 'magpie', deepModel: 'deepseek-v4-flash', deepEffort: '' } } })
      const def = wired.def
      const out = await invoke(def, makeAgent('s8a'), '')
      check('§8.1 徽标 deep 绑定存在且 tier-config 为空 → 深度档显示 provider/model +「（徽标）」',
        [out.kind, out.text.includes('深度思考档：magpie/deepseek-v4-flash（徽标）')], ['success', true])
      check('§8.2 其余两档仍显示未设置（徽标只绑了 deep）',
        [out.text.includes('标准档：未设置（继承主代理）'), out.text.includes('快速档：未设置（继承主代理）')], [true, true])
      const outView = await invoke(def, makeAgent('s8a'), '查看')
      check('§8.3 「查看」与空输入同一合并显示', outView.text, out.text)
    }

    // 8b badge 与 tier-config 并存 → tier-config 优先（无「徽标」标注）
    {
      const wired = tierDefViaApply({ badgeTable: { s8b: { deepProvider: 'magpie', deepModel: 'deepseek-v4-flash', deepEffort: '' } } })
      const def = wired.def
      tierConfig.setTierBinding('s8b', 'deep', OFFICIAL_ROUTES[0])
      const out = await invoke(def, makeAgent('s8b'), '')
      check('§8.4 badge 与 tier-config 并存 → tier-config 优先（深度档显示 glm，无「徽标」标注）',
        [out.text.includes('深度思考档：magpie/zhipu/glm-5.3'), out.text.includes('（徽标）')], [true, false])
      const outOther = await invoke(def, makeAgent('s8c'), '')
      check('§8.5 badge 绑定按会话隔离：别的会话（无 tier-config、无徽标条目）→ 深度档未设置',
        outOther.text.includes('深度思考档：未设置（继承主代理）'), true)
    }

    // 8c 清除后显示未设置（tier-config 与徽标 tier* 字段都删）
    {
      const wired = tierDefViaApply({ badgeTable: { s8d: { deepProvider: 'magpie', deepModel: 'zhipu/glm-5.3', deepEffort: '' } } })
      const def = wired.def
      tierConfig.setTierBinding('s8d', 'deep', OFFICIAL_ROUTES[1])
      const outClear = await invoke(def, makeAgent('s8d'), '深度 继承')
      check('§8.6 /tier 深度 继承 → 清除回执钉死（内存 + 徽标字段双清）',
        [outClear.kind, outClear.text], ['success', '已清除深度思考档绑定（继承主代理）；徽标绑定字段已清除'])
      const out = await invoke(def, makeAgent('s8d'), '')
      check('§8.7 清除后 /tier 查看 → 深度档「未设置（继承主代理）」（两层都空，不残留）',
        out.text.includes('深度思考档：未设置（继承主代理）'), true)
    }

    // 8d 徽标 effort 非空 → status 显示 provider/model（combinedOf 不含 effort，逐字核对不改文案）
    {
      const wired = tierDefViaApply({ badgeTable: { s8e: { deepProvider: 'magpie', deepModel: 'zhipu/glm-5.3', deepEffort: 'high' } } })
      const def = wired.def
      const out = await invoke(def, makeAgent('s8e'), '')
      check('§8.8 徽标绑定带 effort → 深度档仍显示 provider/model（徽标）',
        out.text.includes('深度思考档：magpie/zhipu/glm-5.3（徽标）'), true)
    }

    // 8e settings 缺失 → badge 读不到 → 静默退回旧行为（不抛错、不编造绑定）
    {
      const wired = tierDefViaApply({ withSettings: false })
      const def = wired.def
      const out = await invoke(def, makeAgent('s8f'), '')
      check('§8.9 settings 缺失 → status 静默退回：三档全「未设置」（不冒充徽标绑定）',
        [out.kind, out.text.includes('深度思考档：未设置（继承主代理）'), out.text.includes('（徽标）')], ['success', true, false])
    }

    // 8f 徽标命名空间不存在（describe 无 badge ns）→ 静默退回
    {
      const wired = tierDefViaApply()
      const def = wired.def
      wired.ctx.get = (service) => {
        if (service === 'settings') {
          return { describe: async () => [{ ns: OFFICIAL_WL_NS, value: { enabled: true, allowedModels: OFFICIAL_ROUTES }, revision: 1 }] }
        }
        return wired.ctx.get(service)
      }
      const out = await invoke(def, makeAgent('s8g'), '')
      check('§8.10 徽标命名空间不存在 → status 静默退回（三档未设置，不抛错）',
        [out.kind, out.text.includes('深度思考档：未设置（继承主代理）'), out.text.includes('（徽标）')], ['success', true, false])
    }

    // 8g 徽标条目存在但无 tier* 字段（只有旧三键当前选择）→ 读作空绑定
    {
      const wired = tierDefViaApply({ badgeTable: { s8h: { provider: 'ui', model: 'ui-model', effort: '' } } })
      const def = wired.def
      const out = await invoke(def, makeAgent('s8h'), '')
      check('§8.11 徽标条目只有旧三键（无 tier* 字段）→ 深度档未设置（不把当前选择冒充绑定）',
        [out.text.includes('深度思考档：未设置（继承主代理）'), out.text.includes('（徽标）')], [true, false])
    }

    // 8h 端到端同源：badge 绑定经 status 显示后，/tier 直接指定覆盖 → 显示切到 tier-config
    {
      const wired = tierDefViaApply({ badgeTable: { s8i: { deepProvider: 'magpie', deepModel: 'deepseek-v4-flash', deepEffort: '' } } })
      const def = wired.def
      const agent = makeAgent('s8i')
      const before = await invoke(def, agent, '')
      const bind = await invoke(def, agent, '深度 magpie/zhipu/glm-5.3')
      const after = await invoke(def, agent, '')
      check('§8.12 覆盖前显示徽标路由（徽标）', before.text.includes('深度思考档：magpie/deepseek-v4-flash（徽标）'), true)
      check('§8.13 /tier 直接指定成功（双写回执钉死）',
        [bind.kind, bind.text], ['success', '「深度思考档」已绑定：magpie/zhipu/glm-5.3（本会话，不改变当前模型）；徽标绑定字段已同步'])
      check('§8.14 覆盖后显示 tier-config 路由（无「徽标」标注）——查看与解析同一份真相',
        [after.text.includes('深度思考档：magpie/zhipu/glm-5.3'), after.text.includes('（徽标）')], [true, false])
    }
  } finally {
    tierConfig.__resetTierConfig()
    tierState.__resetTierState()
  }
}

console.log('\n=== 结果: ' + pass + ' 通过, ' + fail + ' 失败 ===\n')
if (fail > 0) process.exitCode = 1