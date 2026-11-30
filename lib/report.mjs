/**
 * 并发建议报告的**唯一组装点**（阶段 2 契约 §5）。
 *
 * 从 lib/index.js 整段搬入，只把「决策结果」的消费方式改为「facts + 最终 verdict」：
 *   - 理由 / 注意两段：renderFacts(verdict.facts, verdict) —— 已按最终 mode 过滤，
 *     过期话术在结构上不可能出现（不再需要任何正则回删）；
 *   - 效率说明 / 写冲突说明：noteOf(...)，同样只取当前 mode 可见的 fact；
 *   - 拆分建议：splitHintOf(verdict, dimensions.scale.count)（不建 fact，直接算）；
 *   - 建议行 / 区间分批 / 执行要点：modeLine / rangeLines / executionTips。
 *
 * 所有「N 路 / N 批 / N×」都从**最终 verdict** 插值，fact 里的数字只作为输入证据。
 *
 * 模块纯净度：零 ctx、零 I/O，静态依赖只有 messages.mjs 与 concurrency.mjs
 * 两个**单向**依赖（渲染层 → 决策层，决策层不反向 import 渲染层，无循环）。
 */

import {
  confidenceLabel,
  efficiencyLabel,
  executionTips,
  labelOf,
  modeLine,
  noteOf,
  rangeLines,
  renderFacts,
  splitHintOf,
  tierLabel,
  writeRiskLabel,
} from './messages.mjs'

// L2 推理报告生成器（A-17）：**静态 import**，不再用模块级 await。
//
// 旧写法 `const {...} = await import('./concurrency.mjs')` 与 01 自定的 DSC-10
// 纪律（docs/CONFORMANCE.md 坑 3：模块级 await 让每个 importer 的求值等待）
// 相反，同一代码库两套纪律。旧注释担心「反向静态导入会形成循环依赖」——
// 但循环依赖的方向是 concurrency.mjs → report.mjs，而 concurrency.mjs
// **不 import 任何模块**（零依赖叶子，见其头注释）；本文件 → concurrency.mjs
// 是单向边，静态 import 不可能成环。
//
// 静态 import 的额外收益：concurrency.mjs 若有语法/求值错误，会在加载期
// 清晰抛出（与 DSC-10 的修复理由一致），而不是被 await import 的异步求值
// 把失败推迟到第一次调用报告时。
import { buildReasoningReport, reasoningPlanOf, planVerdictOf } from './concurrency.mjs'

/**
 * 安全截断（F14/P3）：按 Unicode 码点截断，绝不劈开 UTF-16 代理对。
 * 旧实现 task.slice(0, 60) 会把 U+1F680 之类星体字符切成孤立高代理 → 渲染乱码。
 * @param {string} value
 * @param {number} max 码点上限
 * @returns {string}
 */
function truncateSafe(value, max) {
  const chars = Array.from(String(value ?? ''))
  return chars.length > max ? chars.slice(0, max).join('') + '…' : chars.join('')
}

/** 把任务原文压成单行（F8：多行任务会污染按行切片的附录）。 */
function oneLine(value) {
  return String(value ?? '').replace(/\s*[\r\n]+\s*/g, ' ').trim()
}

/**
 * 四维评分一行的渲染：档位 + 命中关键词（最多 3 个）。
 * @param {string} title 维度名（已补齐空格对齐）
 * @param {{level: string, hits: string[]}} dimension
 * @returns {string}
 */
function dimensionLine(title, dimension) {
  const hits = dimension?.hits ?? []
  return `  ${title}${labelOf(dimension?.level)}${
    hits.length ? `  (${hits.slice(0, 3).join('、')})` : ''
  }`
}

/**
 * 从旧评分卡里取「评分主体」：定位「四维评分：」行后整段保留（含效率/拆分/写冲突/
 * 执行要点/进度可见性/Team/路由）。
 *
 * 旧实现用 split('\n').slice(4)（假定标题 2 行 + 任务 1 行 + 空行恰为 4 行）：
 *   · F8（P2）：多行任务会使「任务：」行变成多物理行，slice(4) 把任务正文截进附录；
 *   · F15（P3）：固定 6 行偏移无锚定断言，行结构一变即静默错切。
 * 改为按「四维评分：」锚点切片，同时对任务行压成单行（见 buildConcurrencyReport），
 * 结构上消除这两类污染。
 *
 * @param {string} reportText buildConcurrencyReport 的完整输出
 * @returns {string[]}
 */
function appendixFrom(reportText) {
  const all = String(reportText).split('\n')
  const scoreIndex = all.indexOf('四维评分：')
  // W3-F-14（P3）：旧 fallback 是 all.slice(4)（按「标题 2 行 + 任务 1 行 + 空行」的
  // 固定偏移猜），但 buildConcurrencyReport 118 行**无条件** push「四维评分：」，
  // 内部唯一调用点永远走不到 fallback —— 死分支且一旦报告改标题会静默错切。
  // 现在改为「找不到锚点就整段返回」：宁多勿丢，绝不按行号猜。
  return scoreIndex >= 0 ? all.slice(scoreIndex) : all
}

/**
 * 组装并发建议报告。
 *
 * @param {string} task 原始任务描述
 * @param {object} dimensions 四维评分
 * @param {object} verdict 决策结果（结构化 facts + 最终标量）
 * @param {boolean|undefined} team Team 模式状态
 * @param {Array|undefined} policy 白名单路由
 * @returns {string}
 */
export function buildConcurrencyReport(task, dimensions, verdict, team, policy) {
  const lines = []
  const facts = Array.isArray(verdict?.facts) ? verdict.facts : []

  lines.push('并发建议')
  lines.push('────────────────────────')
  // P3-1：task 不保证是字符串（工具入参可能为 null / 数字 / 对象 / Symbol）。
  // 先归一化为字符串再截断：null/undefined → 空串；其余走 String()，不会抛转换错误。
  const text = typeof task === 'string' ? task : String(task ?? '')
  // F8（P2）：任务原文可能是多行（形如「任务：」后接 1./2./3. 列表），直接拼进
  // 「任务：」行会使这一行变成多物理行；附录按行切片时就会把任务正文（如「2. readme.md」）
  // 截进附录。这里压成单行，从结构上消除污染。F14：截断按码点，不劈代理对。
  lines.push(`任务：${truncateSafe(oneLine(text), 60)}`)
  lines.push('')
  lines.push('四维评分：')
  lines.push(dimensionLine('可并行性   ', dimensions?.parallel))
  lines.push(dimensionLine('依赖关系   ', dimensions?.dependent))
  lines.push(dimensionLine('思考难度   ', dimensions?.deep))
  lines.push(dimensionLine('操作型     ', dimensions?.mechanical))
  const scale = dimensions?.scale ?? { count: 0, evidence: [] }
  lines.push(`  规模       ${scale.count > 0 ? `${scale.count} 项` : '未给出'}${
    scale.evidence?.length ? `  (${scale.evidence.slice(0, 3).join('、')})` : ''
  }`)
  lines.push('')

  lines.push(modeLine(verdict))

  // 区间 + 分批：单给一个数字太武断，模型需要知道可接受范围
  for (const line of rangeLines(verdict)) lines.push(line)

  // 效率评估：并发到底值不值（note 只在当前 mode 下可见）
  lines.push(`效率：${efficiencyLabel(verdict?.efficiency)}`)
  const efficiencyNote = noteOf(facts, verdict, 'efficiency.')
  if (efficiencyNote !== '') lines.push(`      ${efficiencyNote}`)
  else if (verdict?.mode === 'parallel' && verdict?.efficiency === 'low') {
    // W3-F-13（P3）：显式并发（trustMode）下不降级、但效率档仍如实为 low —— 必须说明
    // 「按你的显式要求并行、效率仅供参考」，否则「建议 4 路」+「效率：低（收益可能为负）」
    // 同屏会被读成自相矛盾。decide() 的默认路径在 low 时降级为 serial，不会走到这里。
    lines.push('      （按你的显式并发要求仍按并行执行；效率评估仅供参考）')
  }

  lines.push(`模型档：${tierLabel(verdict?.modelTier)}`)
  lines.push(`置信度：${confidenceLabel(verdict?.confidence)}`)
  lines.push('')

  // 理由 / 注意：唯一文案出口，已按最终 mode 过滤 + 声明式去重
  const { reasons, warnings } = renderFacts(facts, verdict)
  lines.push('理由：')
  for (const reason of reasons) lines.push(`  • ${reason}`)

  if (warnings.length > 0) {
    lines.push('')
    lines.push('注意：')
    for (const warning of warnings) lines.push(`  ⚠ ${warning}`)
  }

  lines.push('')
  lines.push(`拆分建议：${splitHintOf(verdict, scale.count)}`)

  // ── 写冲突风险（官方强调的并发前提）──
  lines.push(`写冲突风险：${writeRiskLabel(verdict?.writeRisk)}`)
  const writeRiskNote = noteOf(facts, verdict, 'write.')
  if (writeRiskNote !== '') lines.push(`      ${writeRiskNote}`)

  // ── 执行要点（官方 dsh-tool-subagent 的硬要求）──
  //
  // 官方 system prompt 明确要求：
  //   1. 并发委派必须在**同一条 assistant 消息**里发起
  //   2. 派发后继续做有用的事，不要 sleep 轮询
  //   3. 只等结果时结束当前轮次（下一个结果会开新一轮）
  //   4. 写文件前显式协调（避免并发覆盖）
  //   5. 整合者必须 review 最终 diff 并跑测试
  //
  // 这些官方本来就会注入到 system prompt，但**在决策点就近提醒**更有效：
  // 模型刚看完「建议并发 4 路」，紧接着看到「必须在同一条消息里发」，
  // 比在几千 token 前的系统提示里更不容易漏。
  //
  // 最关键的是第 1 条：如果模型分 4 条消息派，实际是串行的 —— 建议落空。
  for (const line of executionTips(verdict)) lines.push(line)

  // ── 进度可见性（round-7 新增；E-03 按 Team 开关分叉）──
  //
  // 用户实测反馈：并发派发后主 Agent 只 wait_agent，用户完全看不到"跑到哪了"。
  // 根因是模型只用了 team_task_*（agent 之间的调度板），没用 todo_write（给用户看的进度条）。
  // 两者不是同一件东西：
  //   todo_write    → 单个 agent 的私有清单，UI 渲染成工具调用行，**用户看得到**
  //   team_task_*   → 跨 agent 共享的调度协议，**子代理之间用**（Team 未开启时工具不存在）
  // 因此最后一条按 Team 开关分叉：Team 开启讲两者分工；关闭时只讲 todo_write，绝不提 team_task_*。
  if (verdict?.mode === 'parallel' && verdict.concurrency > 1) {
    lines.push('')
    lines.push('进度可见性（必须做）：')
    lines.push('  • 派发前先用 todo_write 建任务列表，每个子任务一条，状态标 in_progress')
    lines.push('  • 每完成一个子任务就立刻再调一次 todo_write，把该条改为 completed（注：todo_write 是整体替换，每次要传完整列表，不是追加）')
    if (team === true) {
      lines.push('  • 与共享任务板分工：team_task_* 给子代理之间调度用，todo_write 给用户看进度用')
    } else {
      lines.push('  • 进度只通过 todo_write 维护：子代理的内部调度不会显示给用户，必须由你同步')
    }
  }

  // ── 与 Team 模式结合 ──
  lines.push('')
  if (team === undefined) {
    lines.push('Team 模式：(不可用，无法判断是否可用共享任务板)')
  } else if (team) {
    lines.push('Team 模式：已开启 → 并发时可用共享任务板协调依赖与认领')
    if (verdict?.mode === 'parallel' && verdict.concurrency > 1) {
      lines.push('            建议为每个子任务建一条任务板条目，用 writeScopes 划分写入范围')
    }
  } else {
    lines.push('Team 模式：未开启 → 并发仍可行，但各自独立、无任务板依赖管理')
    if (verdict?.mode === 'parallel' && verdict.concurrency > 2) {
      lines.push(`            提示：并发 ${verdict.concurrency} 路时若无任务板，建议降到 2-3 路以便人工跟进`)
    }
  }

  // ── 与模型档结合 ──
  if (Array.isArray(policy) && policy.length > 0) {
    lines.push('')
    lines.push(`本会话可选路由 ${policy.length} 条：`)
    for (const route of policy.slice(0, 6)) lines.push(`  ${route.provider}/${route.model}`)
    if (policy.length > 6) lines.push(`  …（还有 ${policy.length - 6} 条）`)
    if (verdict?.mode === 'parallel' && policy.length === 1) {
      lines.push('  ⚠ 只有 1 条可选路由：并发只能重复用同一个模型，无法按难度分档')
    }
  }

  return lines.join('\n')
}

/**
 * 组装**推理式**并发建议报告：推理在前，既有评分卡作为附录。
 *
 * 结构（与 L2 buildReasoningReport 一致）：
 *   【拆解】→【并发度】→【为什么不选别的】→【风险】→【评分（附录）】
 *
 * 评分卡不是丢掉，而是降为附录：模型档 / 效率 / 区间 / 分批 / Team / 路由
 * 这些都是本插件既有契约的一部分（test-functional F7 逐字校验），推理报告
 * 只负责解释「为什么是这个结论」。两段共用同一份 dimensions / verdict。
 *
 * ⚠️ 附录的边界（F2/F3 修复后）：旧评分卡除「四维评分 / 模型档 / 置信度」外，效率、
 * 拆分建议、写冲突风险、执行要点、进度可见性、Team 模式都是按 verdict.mode 生成的。
 * 推理段的结构判定优先于关键词评分，两者 mode 不一致时这些行会与推理段自相矛盾。
 *  · mode 一致：整段保留旧卡（逐字 golden 依赖）。
 *  · mode 不一致（分叉）：按 planVerdictOf（与 plan 完全同 mode）重新生成整张评分卡，
 *    mode-dependent 段按最终 plan.mode 渲染——既不矛盾，也不再把执行纪律整块丢掉。
 *
 * @param {string} task 原始任务描述
 * @param {object} dimensions 四维评分
 * @param {object} verdict 决策结果（结构化 facts + 最终标量）
 * @param {boolean|undefined} team Team 模式状态
 * @param {Array|undefined} policy 白名单路由
 * @returns {string}
 */
export function buildReasoningConcurrencyReport(task, dimensions, verdict, team, policy) {
  const reasoning = buildReasoningReport(task, { dimensions, verdict })
  const lines = reasoning.split('\n')

  // 契约要求「四维评分」字面量仍在（既有断言 includes('四维评分')），
  // 但不得把评分放回开头：只在附录标题下加一行说明。
  const appendixIndex = lines.indexOf('【评分（附录）】')
  if (appendixIndex >= 0) lines.splice(appendixIndex + 1, 0, '  四维评分（附录）')

  // 推理段与旧评分卡必须使用**同一个**判定函数，避免两处逻辑漂移。
  const plan = reasoningPlanOf(task, { dimensions, verdict })
  // ── W3-F-01（P1）：附录沿用条件必须同时比较 mode **与 concurrency** ──
  // 旧实现只比 mode：用户「最多 3 路」被评分器读成 8 路（同为 parallel）时，
  // 附录整段按旧 verdict 渲染 → 同一份报告出现「【并发度】建议 3 路」与
  // 「建议：并发 8 路 / 共需 2 批（每批 8 路）」。任一不同即按 planVerdictOf 重渲染。
  if (plan.mode === verdict?.mode && plan.concurrency === verdict?.concurrency) {
    // mode 与路数都一致：旧评分卡整段保留（现状行为，README 示例与逐字 golden 依赖）。
    lines.push(...appendixFrom(buildConcurrencyReport(task, dimensions, verdict, team, policy)))
  } else {
    // ── F2（P1-3）+ F3（P1-4）：mode 分叉时按 plan.mode 重渲染整张评分卡 ──
    // 旧实现只保留 mode-neutral 的评分信息，把 效率/拆分建议/写冲突风险/执行要点/
    // 进度可见性 整块丢弃 —— 写冲突任务恰恰最需要「整合者必须复核 diff」等纪律。
    // 现按 planVerdictOf（与 plan 完全同 mode 的完整 verdict）重新生成旧评分卡，
    // mode-dependent 段全部按最终 plan.mode 渲染：既不与推理段矛盾，也不缺失。
    const planVerdict = planVerdictOf(task, { dimensions, verdict })
    lines.push(...appendixFrom(buildConcurrencyReport(task, dimensions, planVerdict, team, policy)))
  }
  return lines.join('\n')
}
