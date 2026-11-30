/**
 * test-concurrency-count.mjs —— 「建议路数 ≤ 可拆单元数」回归测试（并发计数缺陷修复）。
 *
 * 缺陷背景（2026-11-27 修复）：
 *   · computeReasoningPlan() 的 verdict.mode === 'parallel' 分支曾直接
 *     concurrency = Math.max(2, verdict.concurrency)：既不夹 unitCount，
 *     也不读 modality.requestedConcurrency —— 评分卡凭「8 个文件」的数量词给 8 路，
 *     结构解析实际只有 2 个单元时，报告仍推荐 8 路（6 路空转）。
 *   · whyNotMore() 的「最多只有 N 个可独立执行单元，超过 M 路会有 … 路空转」
 *     以 concurrency 为基数造句，在 concurrency ≤ unitCount 的正常结论下自相矛盾
 *    （「最多只有 2 个单元，超过 2 路会有 1 路空转」）。
 *
 * 本文件只新增断言，不改写任何既有断言（断言纪律：只增不减）。
 * 核心不变量（P0）：mode === 'parallel' 时，concurrency ≤ max(2, unitCount)，
 * 且用户显式「N 路并发」时 concurrency ≤ N。
 *
 * 运行：node test/test-concurrency-count.mjs（退出码非 0 即有失败）
 */

import { isDeepStrictEqual, inspect } from 'node:util'

const cases = []
const failed = []
let passed = 0

/**
 * 严格深比较（W7-004）。旧实现：数组按逐元素 ===（浅）、纯对象用 JSON.stringify 相等 ——
 * 后者把 undefined 丢键/变 null、NaN 变 null、依赖键序。现在统一用 isDeepStrictEqual：
 * null ≠ undefined、NaN 相等、键序无关、嵌套结构与 Map/Set 按内容比较。
 */
function check (label, actual, expected) {
  const ok = isDeepStrictEqual(actual, expected)
  if (ok) {
    passed += 1
    cases.push(label)
  } else {
    failed.push({ label, actual, expected })
  }
}

const { reasoningPlanOf, analyzeTask, analyzeModality, scoreTask, buildReasoningReport } =
  await import('../lib/concurrency.mjs')

/** 核心不变量：parallel 结论必须 ≤ 单元数（且 ≥ 2）。 */
function checkClampInvariant (label, task) {
  const plan = reasoningPlanOf(task)
  const unitCount = Math.max(1, analyzeTask(task).unitCount)
  if (plan.mode === 'parallel') {
    check(label + '（不变量：结论 ≤ 单元数）', plan.concurrency <= Math.max(2, unitCount), true)
    check(label + '（不变量：结论 ≥ 2）', plan.concurrency >= 2, true)
  } else {
    check(label + '（不变量：非 parallel 结论为 1 路）', plan.concurrency, 1)
  }
  return { plan, unitCount }
}

console.log('[CC] P0：建议路数 ≤ 可拆单元数（单元数夹取 + 显式 N 路）')

// ── A. 缺陷复现原样样例：2 单元 vs 数量词 8 ──
{
  const taskA = '① 修改 lib/a.mjs；② 修改 lib/b.mjs；预计总共涉及 8 个文件，并行处理'
  const { plan, unitCount } = checkClampInvariant('[CC] A1 双单元+8文件数量词', taskA)
  check('[CC] A1a 单元数为 2', unitCount, 2)
  check('[CC] A1b 结论为 2 路（曾被数量词推到 8 路）', plan.concurrency, 2)
  check('[CC] A1c mode 仍为 parallel', plan.mode, 'parallel')

  const taskA2 = '描述里只有 2 个可拆单元：改 index.js 与改 readme.md，本轮 2 路'
  const planA2 = reasoningPlanOf(taskA2)
  check('[CC] A2 「本轮 2 路」描述 → 结论恰好 2 路', planA2, { mode: 'parallel', concurrency: 2 })
}

// ── B. 显式「N 路并发」必须生效（requestedConcurrency 此前被 verdict 分支忽略）──
{
  const { plan } = checkClampInvariant('[CC] B1 「2 路并发」+8 文件', '2 路并发处理这 8 个文件')
  check('[CC] B1a 用户显式 2 路生效', plan.concurrency, 2)
  check('[CC] B1b requestedConcurrency 解析为 2', analyzeModality('2 路并发处理这 8 个文件').requestedConcurrency, 2)

  const { plan: plan3 } = checkClampInvariant('[CC] B2 「并发 3 路」+10 文件', '并发 3 路处理这 10 个文件')
  check('[CC] B2a 结论 ≤ 3 且为 3', plan3.concurrency, 3)

  const { plan: plan4 } = checkClampInvariant('[CC] B3 「4 路并发」+6 模块', '4 路并发，分别重构这 6 个模块')
  check('[CC] B3a 结论为 4（6 单元 ≥ 4，要求生效）', plan4.concurrency, 4)

  const { plan: plan8 } = checkClampInvariant('[CC] B4 「并发 8 路」但只有 3 个编号单元', '① 检查模块A；② 检查模块B；③ 检查模块C，并发 8 路一起跑')
  check('[CC] B4a 8 路要求被单元数夹到 3', plan8.concurrency, 3)
}

// ── C. 2 / 3 / 4 单元的结构裁决 ──
{
  const two = reasoningPlanOf('① 修改 lib/a.mjs；② 修改 lib/b.mjs')
  check('[CC] C1 2 单元 → 2 路', two, { mode: 'parallel', concurrency: 2 })

  const three = reasoningPlanOf('① 检查模块A的代码质量；② 检查模块B的代码质量；③ 检查模块C的代码质量')
  check('[CC] C2 3 单元 → 3 路', three, { mode: 'parallel', concurrency: 3 })

  const fourLanes = reasoningPlanOf('分四条 lane 并行：Lane A 修改 lib/a.mjs；Lane B 修改 lib/b.mjs；Lane C 修改 lib/c.mjs；Lane D 修改 lib/d.mjs')
  check('[CC] C3 4 个 lane 单元 → 结论 ≤ 4', fourLanes.concurrency <= 4, true)
  check('[CC] C3a mode 为 parallel', fourLanes.mode, 'parallel')

  const fourNumbered = reasoningPlanOf('1. 修改 a.mjs\n2. 修改 b.mjs\n3. 修改 c.mjs\n4. 修改 d.mjs')
  check('[CC] C4 4 个编号单元 → 4 路', fourNumbered, { mode: 'parallel', concurrency: 4 })

  checkClampInvariant('[CC] C5 4 单元+8 文件数量词', '① 检查模块A；② 检查模块B；③ 检查模块C；④ 检查模块D，并行处理，共涉及 8 个文件')

  const twoDeep = reasoningPlanOf('① 深入重构模块A的架构，每个都要彻底分析；② 深入重构模块B的架构')
  check('[CC] C6 2 个深度单元 → 2 路（不被深度上限写成其它数）', twoDeep, { mode: 'parallel', concurrency: 2 })
}

// ── D. 无数量词（defaultThree 路径不被本修复改变）──
{
  const plan = reasoningPlanOf('并发处理 5 个文件')
  check('[CC] D1 数量词 5 且无显式要求 → 5 路', plan, { mode: 'parallel', concurrency: 5 })

  checkClampInvariant('[CC] D2 显式并发无数量词', '并行处理这些目录下的文件，一起跑')
}

// ── E. 单单元：即使写「并行」也必须 single / 1 路 ──
{
  const single = reasoningPlanOf('并行处理，只改 lib/a.mjs')
  check('[CC] E1 单单元+并行词 → 不派发', single, { mode: 'single', concurrency: 1 })

  const single2 = reasoningPlanOf('并发检查这 1 个文件')
  check('[CC] E2 「1 个文件」→ 不派发', single2, { mode: 'single', concurrency: 1 })

  checkClampInvariant('[CC] E3 单单元夹取不变量', '帮我看看这个函数')
}

// ── F. 串行：显式串行 / 冲突 / 依赖 / 反并发优先级保持 ──
{
  check('[CC] F1 显式串行（按顺序）', reasoningPlanOf('按顺序处理这 10 个文件'), { mode: 'serial', concurrency: 1 })
  check('[CC] F2 反并发（不要并发）', reasoningPlanOf('不要并发，逐个改这 4 个模块'), { mode: 'serial', concurrency: 1 })
  check('[CC] F3 写冲突 → 串行', reasoningPlanOf('① 写 config.json；② 写 config.json'), { mode: 'serial', concurrency: 1 })
  check('[CC] F4 依赖链 → 串行', reasoningPlanOf('先分析架构问题，然后重构核心模块'), { mode: 'serial', concurrency: 1 })
  check('[CC] F5 矛盾时以串行约束为准（既有 X1 断言同向）',
    reasoningPlanOf('按顺序处理这 6 个文件，同时并发执行'), { mode: 'serial', concurrency: 1 })
  check('[CC] F6 串行多单元仍是 1 路', reasoningPlanOf('依次修改 a.mjs、修改 b.mjs、修改 c.mjs、修改 d.mjs'), { mode: 'serial', concurrency: 1 })
}

// ── G. 深度任务（deepCap）与用户上限（concurrencyLimit）协同 ──
{
  const deepExplicit = '不要串行，并发深度重构这 20 个模块的架构，每个都要彻底分析'
  const { plan: deepPlan } = checkClampInvariant('[CC] G1 深度显式并发', deepExplicit)
  check('[CC] G1a 深度上限 4 生效（deepCap 单点不变）', deepPlan.concurrency, 4)
  check('[CC] G1b 与 legacy 去掉「不要串行」同结论（既有 F1 断言同向）',
    JSON.stringify(reasoningPlanOf(deepExplicit)), JSON.stringify(reasoningPlanOf('并发深度重构这 20 个模块的架构，每个都要彻底分析')))

  const limited = reasoningPlanOf('并发执行（不要超过 4 路）：处理 8 个文件')
  check('[CC] G2 用户上限 4 生效', limited.concurrency, 4)
  checkClampInvariant('[CC] G3 上限+单元数双夹取', '并发执行（不要超过 3 路）：处理 20 个文件')
  check('[CC] G3a 上限 3 生效', reasoningPlanOf('并发执行（不要超过 3 路）：处理 20 个文件').concurrency, 3)
}

// ── H. whyNotMore 文案：不再以 concurrency 为基数造矛盾句 ──
{
  const report = buildReasoningReport('① 修改 lib/a.mjs；② 修改 lib/b.mjs；预计总共涉及 8 个文件，并行处理')
  const moreLine = report.split('\n').find((line) => line.includes('更多路：')) ?? ''
  check('[CC] H1 更多路行以「最多只有 2 个可独立执行单元」开头（unitCount 口径）',
    moreLine.includes('最多只有 2 个可独立执行单元'), true)
  check('[CC] H2 不再有「超过 N 路会有 M 路空转」的矛盾句式', /超过 \d+ 路会有/.test(moreLine), false)
  check('[CC] H3 不再出现与结论矛盾的建议数字（结论 2 路时行内不写「超过 2 路」）',
    moreLine.includes('超过 2 路'), false)

  const deepReport = buildReasoningReport('不要串行，并发深度重构这 20 个模块的架构，每个都要彻底分析')
  const deepLine = deepReport.split('\n').find((line) => line.includes('更多路：')) ?? ''
  check('[CC] H4 深度任务更多路行仍给单批纪律上限理由（deepCap=4）',
    deepLine.includes('单批纪律上限是 4 路'), true)

  const threeReport = buildReasoningReport('① 修改 lib/a.mjs；② 修改 lib/b.mjs；③ 修改 lib/c.mjs')
  const threeLine = threeReport.split('\n').find((line) => line.includes('更多路：')) ?? ''
  check('[CC] H5 3 单元结论 3 路：文案同样以单元数为准', threeLine.includes('最多只有 3 个可独立执行单元'), true)

  const headline = report.split('\n').find((line) => line.startsWith('【并发度】')) ?? ''
  check('[CC] H6 头行为「建议 2 路」（结论与拆解同向）', headline.includes('建议 2 路'), true)
}

// ── I. legacy scoreTask verdict 契约不受影响（附录/区间断言前提）──
{
  const scored = scoreTask('检查这 10 个文件')
  check('[CC] I1 legacy verdict 并发 = 8（MAX_CONCURRENCY 封顶，未变）', scored.verdict.concurrency, 8)
  check('[CC] I2 legacy 区间仍含结论', scored.verdict.concurrency >= scored.verdict.concurrencyRange.min
    && scored.verdict.concurrency <= scored.verdict.concurrencyRange.max, true)
  const plan = reasoningPlanOf('检查这 10 个文件')
  check('[CC] I3 推理计划结论 = 8（10 单元 ≥ 8，不受夹取影响）', plan.concurrency, 8)
}


// ═══════════════════════════════════════════════════════════════════════════
// J. L2 负向回归（W3-F-01 / W3-F-02 / NEW-1b / NEW-4 / NEW-3 / W3-F-05 / W3-F-06 / W3-F-03 / W3-F-13）
//    每条都是「修坏必红」的锚：把对应修复回退成基线实现后，本段必须变红。
// ═══════════════════════════════════════════════════════════════════════════
console.log('[CC] J：并发数字贯穿 / 批准兜底 / 只读冲突 / 文案同源')

const { askUserToConfirmConcurrency, approvalLanesOf, registerTools, notePlanIntentForTest } = await import('../lib/tools.mjs')
const { buildReasoningConcurrencyReport } = await import('../lib/report.mjs')
const { verdictForConcurrency, buildReasoningBrief, planVerdictOf } = await import('../lib/concurrency.mjs')
const planGate = await import('../lib/plan-gate.mjs')

/** 直接调确认卡：userQuestions 选第一项（推荐项），返回卡片与结构化答复。 */
const askCard = async (verdict, dimensions, task) => {
  const asked = []
  const ctx = {
    get: (service) => (service === 'userQuestions'
      ? {
          async ask(request) {
            asked.push(request)
            const question = request.questions[0]
            return { answers: [{ id: question.id, selected: [question.options[0].label] }] }
          },
        }
      : undefined),
  }
  const agent = { session: { id: 'cc-' + Math.random().toString(36).slice(2) } }
  const result = await askUserToConfirmConcurrency(ctx, agent, verdict, dimensions, task)
  return { result, question: asked[0].questions[0] }
}

// ── J1. W3-F-01：「最多 3 路」场景卡片 / 报告 / 闸授权全为 3 ──
{
  const task = '处理这 10 个文件，最多 3 路'
  const scored = scoreTask(task)
  const plan = reasoningPlanOf(task, scored)
  check('[CC] J1a 计划 3 路（legacy 8 路的同 mode 场景）', [plan.mode, plan.concurrency], ['parallel', 3])
  const effective = plan.mode === scored.verdict.mode && plan.concurrency === scored.verdict.concurrency
    ? scored.verdict : planVerdictOf(task, scored)
  check('[CC] J1b effective 规则同时比 mode 与 concurrency（结论 3 路）', effective.concurrency, 3)
  const { result, question } = await askCard(effective, scored.dimensions, task)
  check('[CC] J1c 卡片评定行 3 路（旧实现沿用 legacy 8 路）',
    [question.detail.includes('建议 3 路同时做'), question.detail.includes('建议 8 路')], [true, false])
  check('[CC] J1d 卡片效率行按 3 路算（不含「8 路同跑」）',
    [question.detail.includes('3 路同跑'), question.detail.includes('8 路同跑')], [true, false])
  check('[CC] J1e 卡片批次行按 3 路算（10 件 = 4 批，不含「2 批」）',
    [question.detail.includes('要分 4 批做完'), question.detail.includes('要分 2 批做完')], [true, false])
  check('[CC] J1f 闸授权 = 3（不是 legacy 8）', result.concurrency, 3)
  const report = buildReasoningConcurrencyReport(task, scored.dimensions, effective, true, null)
  check('[CC] J1g 报告正文与附录同为 3 路',
    [report.includes('【并发度】建议 3 路'), report.includes('建议：并发 3 路'), report.includes('建议：并发 8 路')],
    [true, true, false])
  check('[CC] J1h 报告批次 = 4 批（每批 3 路）', report.includes('共需 4 批（每批 3 路）'), true)

  // J1i/J1j 端到端：真实 execute 的 effectiveVerdict 规则必须同时比较 mode 与 concurrency。
  // 直接给 askCard 传 effective 会绕过 tools.mjs 的比较规则 —— 这两条才钉住生产路径。
  {
    const defs = []
    const askedMax = []
    const toolsService = { register: (definition) => { defs.push(definition); return () => {} }, definitions: () => [], view: () => ({ visible: new Map(), knownNames: new Set() }) }
    const ctxMax = { tools: toolsService, get: (service) => (service === 'userQuestions'
      ? { async ask(request) { askedMax.push(request); const question = request.questions[0]; return { answers: [{ id: question.id, selected: [question.options[0].label] }] } } }
      : (service === 'tools' ? toolsService : undefined)) }
    registerTools(ctxMax)
    const tool = defs.find((definition) => definition.name === 'suggest_concurrency')
    const outMax = await tool.execute({ task }, { agent: { session: { id: 'cc-max3-' + Date.now() } } })
    const detailMax = askedMax[0].questions[0].detail
    check('[CC] J1i 端到端：卡片 3 路（旧 effective 只比 mode → 8 路）',
      [detailMax.includes('建议 3 路同时做'), detailMax.includes('建议 8 路')], [true, false])
    check('[CC] J1j 端到端：回执闸授权 3 路', outMax.includes('用户确认：按建议执行 —— 并发 3 路'), true)
  }
  // J1k 把**旧 verdict（8 路）**直接喂报告：附录必须按 plan 的 3 路重渲染（W3-F-01 report 侧）。
  {
    const naive = buildReasoningConcurrencyReport(task, scored.dimensions, scored.verdict, true, null)
    check('[CC] J1k 附录按 3 路重渲染（旧实现按 legacy 8 路）',
      [naive.includes('建议：并发 3 路'), naive.includes('建议：并发 8 路')], [true, false])
  }
}

// ── J2. W3-F-02：偏好 3 路场景，卡片 / 报告不再出现旧「8 路 / 2 批」──
{
  const fs = await import('node:fs')
  const os = await import('node:os')
  const path = await import('node:path')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-pref-'))
  const home = path.join(root, 'home')
  const ws = path.join(root, 'ws')
  fs.mkdirSync(path.join(home, '.dsh'), { recursive: true })
  fs.mkdirSync(path.join(ws, '.dsh'), { recursive: true })
  fs.writeFileSync(path.join(ws, '.dsh', 'subroute.json'), JSON.stringify({ concurrency: 3, updatedAt: 't' }))
  const prevHome = process.env.DSH_SUBROUTE_HOME
  process.env.DSH_SUBROUTE_HOME = home
  try {
    const defs = []
    const asked = []
    const toolsService = { register: (definition) => { defs.push(definition); return () => {} }, definitions: () => [], view: () => ({ visible: new Map(), knownNames: new Set() }) }
    const ctx = {
      tools: toolsService,
      get: (service) => (service === 'userQuestions'
        ? {
            async ask(request) {
              asked.push(request)
              const question = request.questions[0]
              return { answers: [{ id: question.id, selected: [question.options[0].label] }] }
            },
          }
        : (service === 'tools' ? toolsService : undefined)),
    }
    registerTools(ctx)
    const tool = defs.find((definition) => definition.name === 'suggest_concurrency')
    const marks = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩']
    const task = marks.map((mark, index) => mark + ' 修改 lib/' + String.fromCharCode(97 + index) + '.mjs').join('；')
    const out = await tool.execute({ task }, { agent: { session: { id: 'cc-pref-wire' }, cwd: ws } })
    const detail = asked[0].questions[0].detail
    check('[CC] J2a 偏好 3 路：卡片效率行 3 路同跑（旧为 8 路同跑）',
      [detail.includes('3 路同跑'), detail.includes('8 路同跑')], [true, false])
    check('[CC] J2b 偏好 3 路：卡片批次 4 批（旧为 2 批）',
      [detail.includes('要分 4 批做完'), detail.includes('要分 2 批做完')], [true, false])
    check('[CC] J2c 偏好 3 路：报告 3 路 / 4 批，无 8 路 / 2 批残留',
      [out.includes('建议：并发 3 路'), out.includes('共需 4 批（每批 3 路）'), out.includes('8 路同跑'), out.includes('这 8 路必须')],
      [true, true, false, false])
    check('[CC] J2d 偏好 3 路：卡片只有一个「（推荐）」入口（W3-F-06）',
      asked[0].questions[0].options.filter((option) => option.label.includes('（推荐）')).length, 1)
    check('[CC] J2e 三档齐全且同推荐档有唯一表述',
      [asked[0].questions[0].options.filter((option) => option.label.startsWith('改为并发')).length,
        asked[0].questions[0].options.some((option) => option.label === '改为并发 3 路（同推荐档）')], [3, true])
  } finally {
    if (prevHome === undefined) delete process.env.DSH_SUBROUTE_HOME
    else process.env.DSH_SUBROUTE_HOME = prevHome
    fs.rmSync(root, { recursive: true, force: true })
  }
}

// ── J3. W3-F-02 单点重建：batches / efficiencyGain / range 全部按最终路数 ──
{
  const marks = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩']
  const task = marks.map((mark, index) => mark + ' 修改 lib/' + String.fromCharCode(97 + index) + '.mjs').join('；')
  const scored = scoreTask(task)
  const effective = planVerdictOf(task, scored)
  const rebuilt = verdictForConcurrency(effective, scored.dimensions, 3, 10)
  check('[CC] J3 重建 verdict：concurrency / batches / range / gain 同源',
    [rebuilt.concurrency, rebuilt.batches, rebuilt.concurrencyRange.max, Number(rebuilt.efficiencyGain.toFixed(1))],
    [3, 4, 3, 2.5])
}

// ── J4. NEW-1 第二条 fail-open：批准记录坏掉 → 保守 1 路，绝不回退推荐值 ──
{
  check('[CC] J4a 批准记录 lanes 缺失 → 1 路', approvalLanesOf({}).lanes, 1)
  check('[CC] J4b 批准记录 lanes=NaN / 0 → 1 路',
    [approvalLanesOf({ lanes: NaN }).lanes, approvalLanesOf({ lanes: 0 }).lanes], [1, 1])
  check('[CC] J4c 批准记录 lanes=3 → 3 路', approvalLanesOf({ lanes: 3 }).lanes, 3)
  check('[CC] J4d lanesSource=unparsed → 披露标记置位（NEW-4）',
    approvalLanesOf({ lanes: 1, lanesSource: 'unparsed' }).unparsed, true)
  check('[CC] J4e lanes 非法且无来源 → 同样披露（无法证明解析成功）',
    approvalLanesOf({ lanes: null }).unparsed, true)
}

// ── J5. NEW-4：批准文案披露「计划正文未解析到并发路数」（端到端）──
{
  planGate.__resetPlanGate()
  const listeners = new Map()
  const gateCtx = { on: (event, handler) => { listeners.set(event, handler); return () => {} }, get: () => undefined }
  planGate.installPlanGate(gateCtx)
  const exitHandler = listeners.get('tools/execute')
  const agent = { session: { id: 'cc-approval-' + Date.now() } }
  planGate.notePlanIntent(agent, 8)
  await exitHandler({ name: 'exit_plan_mode', arguments: { plan: '按步骤拆分执行，逐项完成' }, agent }, async () => ({ approved: true }))
  const defs = []
  const toolsService = { register: (definition) => { defs.push(definition); return () => {} }, definitions: () => [], view: () => ({ visible: new Map(), knownNames: new Set() }) }
  const ctx = { tools: toolsService, get: (service) => (service === 'tools' ? toolsService : undefined) }
  registerTools(ctx)
  const tool = defs.find((definition) => definition.name === 'suggest_concurrency')
  const out = await tool.execute({ task: '检查这 10 个文件' }, { agent })
  check('[CC] J5a 批准文案披露解析失败',
    [out.includes('计划已批准'), out.includes('按计划串行执行'), out.includes('未解析到并发路数'), out.includes('按 1 路保守执行')],
    [true, true, true, true])
  check('[CC] J5b 不得按推荐 8 路放行（文案无「并发 8 路」）', out.includes('并发 8 路'), false)
  planGate.__resetPlanGate()
}

// ── J6. NEW-3：只读审计工位同文件不算写冲突 ──
{
  const auditTask = '① 只读审计 lib/client.js 的渲染逻辑；② 只读审计 lib/client.js 的事件绑定；③ 只读审计 lib/client.js 的样式'
  const analysis = analyzeTask(auditTask)
  check('[CC] J6a 只读工位同文件不构成写冲突', analysis.conflicts.length, 0)
  check('[CC] J6b 只读审计 3 单元 → 并行 3 路（旧被误判为串行 1 路）',
    reasoningPlanOf(auditTask), { mode: 'parallel', concurrency: 3 })
  check('[CC] J6c 真写冲突仍保留（只读识别不误伤）',
    analyzeTask('① 修改 lib/a.mjs；② 修改 lib/a.mjs').conflicts.length, 1)
  const verbOnlyTask = '① 审计 lib/client.js 的渲染逻辑；② 审计 lib/client.js 的事件绑定；③ 审计 lib/client.js 的样式'
  check('[CC] J6d 无「只读」总注、仅单元动作是审计 → 仍不算写冲突', analyzeTask(verbOnlyTask).conflicts.length, 0)
}

// ── J7. W3-F-05：显式并发推导用最终 concurrency，不再写死 MAX_CONCURRENCY ──
{
  const brief = buildReasoningBrief('并发 8 路深度重构这 10 个模块的架构，每个都要彻底分析')
  check('[CC] J7 显式并发推导 = 最终 4 路（不是 MAX 8）', brief.derivation, '你要 8 路，最多 4 路')
}

// ── J8. W3-F-03：冲突判据必须引用真正冲突的单元（①③，不是②）──
{
  const report = buildReasoningReport('① 修改 lib/a.mjs 的 parse；② 修改 lib/b.mjs 的 format；③ 修改 lib/a.mjs 的 render')
  const criteria = report.split('\n').find((line) => line.includes('判据：')) ?? ''
  check('[CC] J8 判据引用①③（render）而非②（format）',
    [criteria.includes('render'), criteria.includes('format')], [true, false])
}

// ── J9. W3-F-13：trustMode 显式并行不降级，但效率档如实披露 ──
{
  const task = '并发 8 路深度重构这 10 个模块的架构，每个都要彻底分析'
  const scored = scoreTask(task)
  const trust = planVerdictOf(task, scored)
  check('[CC] J9a trustMode 保留 parallel 且效率如实为 low', [trust.mode, trust.efficiency], ['parallel', 'low'])
  const report = buildReasoningConcurrencyReport(task, scored.dimensions, trust, true, null)
  check('[CC] J9b 报告给「按你的显式并发要求仍按并行执行」披露',
    report.includes('按你的显式并发要求仍按并行执行'), true)
}

// ── 汇总 ──
console.log('')
for (const label of cases) console.log('  ✓ ' + label)
if (failed.length > 0) {
  console.log('')
  for (const item of failed) {
    console.log('  ✗ ' + item.label)
    console.log('      期望: ' + inspect(item.expected, { depth: 6, breakLength: 160, compact: true, sorted: true }))
    console.log('      实际: ' + inspect(item.actual, { depth: 6, breakLength: 160, compact: true, sorted: true }))
  }
}
console.log('')
console.log('=== 并发计数回归: ' + passed + ' 通过, ' + failed.length + ' 失败 ===')
if (failed.length > 0) process.exit(1)
