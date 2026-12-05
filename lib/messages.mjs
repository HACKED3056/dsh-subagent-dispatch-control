/**
 * 并发建议的 **facts 渲染唯一出口**（阶段 2 契约 §3 / §5）。
 *
 * ⚠️ 范围限定（W3-F-04）：本文件是「阶段 2：facts → 文案」这条路径的唯一出口。
 * 决策层 concurrency.mjs **不是**零文案：它同时承担 L2 展示层职责
 * （bottleneckOf / basisOf / buildReasoningReport / buildReasoningBrief 生成报告与
 * 确认卡的中文散文，tools.mjs 卡片直接消费 buildReasoningBrief 字段）。
 * 改报告/卡片文案时两处都要看，不要以为只改本文件就够。
 *
 * 设计约束（FACTS-CONTRACT.md 冻结契约）：
 *  1. 决策层的 facts 部分只产出结构化 facts（中文散文只在上述 L2 渲染段）；
 *  2. 本模块按**最终** verdict.mode 过滤 facts 后渲染文案 —— 结论一变，文案重渲染，
 *     过期文案在结构上不可能存在（这就是根因 A 的解法）；
 *  3. 数字单一真相源：所有「N 路 / N 批 / N×」一律从最终 verdict 插值
 *     （verdict.concurrency / verdict.batches / verdict.efficiencyGain），
 *     fact 里的数字只作为输入证据（subtasks / cap / gain）；
 *  4. 零 ctx、零 I/O、零 import —— 连 concurrency.mjs 都不 import，避免循环依赖。
 *
 * 唯一过滤实现：本文件的 visible()。任何其它模块都不得复制这段逻辑。
 */

/** $W 最多渲染几个关键词（决策层已截断，这里再兜一层）。 */
const MAX_WORDS = 3

/** fact.words → 'a、b、c'。 */
const wordsOf = (fact) => {
  const words = fact?.words
  return Array.isArray(words) ? words.slice(0, MAX_WORDS).join('、') : ''
}

/** 安全取数：只接受有限 number。 */
const numOf = (value, fallback = 0) => (
  typeof value === 'number' && Number.isFinite(value) ? value : fallback
)

/**
 * $G（加速比）：**只**从最终 verdict 取，fact.gain 仅在 verdict 缺字段时兜底。
 * @returns {string} 形如 '5.0'
 */
const gainOf = (fact, verdict) => {
  const fromVerdict = verdict?.efficiencyGain
  if (typeof fromVerdict === 'number' && Number.isFinite(fromVerdict)) return fromVerdict.toFixed(1)
  const fromFact = fact?.gain
  if (typeof fromFact === 'number' && Number.isFinite(fromFact)) return fromFact.toFixed(1)
  return '0.0'
}

/** gap.* 两条事实按 scatter 分岔：'high' 与 'none'（缺省按 none 处理）。 */
const isScatterHigh = (fact) => fact?.scatter === 'high'

/**
 * verdict → 人类可读的执行方式（N3 判断先行，2026-11-25 从 tools.mjs 迁入）。
 *
 * 消费点：确认卡推荐项 / 覆盖版「原建议」摘要（tools.mjs）—— 两处共用同一实现，
 * 保证推荐短语逐字同源不漂移。报告侧用的是 modeLine（不是本函数），
 * 旧注释宣称「报告『四维结论』行（report.mjs）」不实（W3-F-11）。
 * 放进本模块（零依赖叶子）的原因：report.mjs 需要它，而 tools.mjs 静态依赖
 * report.mjs —— 放 tools 会让 report 反向依赖 tools 形成循环（实测 top-level
 * await 环死锁）；messages.mjs 本就是两边的共同文案出口，单向依赖成立。
 * tools.mjs 保留 re-export 兼容既有调用点。
 *
 * @param {object} verdict
 * @returns {string}
 */
export function concurrencyModeLabel(verdict) {
  return verdict?.mode === 'parallel'
    ? `并发 ${verdict?.concurrency} 路`
    : verdict?.mode === 'serial'
      ? '串行（按序执行）'
      : '不派发，主会话直接做'
}

/**
 * 37 条事实码（冻结表，顺序无关；渲染顺序由 facts 的 push 顺序决定；Issue#3 新增 mode.serial.dependentConflict）。
 *
 * 每条：
 *   bucket        reason → 理由列表；warning → 注意列表；note → 标量标签下的缩进说明
 *   onlyFor       **最终** mode 白名单；缺省表示不限
 *   supersededBy  这些 code 同时存在时本条不渲染（声明式去重，不是正则回删）
 *   text(fact, verdict)  渲染文案（逐字照抄改造前 lib/index.js / lib/concurrency.mjs）
 */
export const FACT_RULES = {
  // ── 机制（mode）──
  'mode.serial.explicit': {
    bucket: 'reason',
    onlyFor: ['serial'],
    text: (fact) => `用户明确要求串行（${wordsOf(fact)}）→ 不并发`,
  },
  'mode.serial.dependent': {
    bucket: 'reason',
    onlyFor: ['serial'],
    text: (fact) => `检测到依赖信号（${wordsOf(fact)}）→ 子任务需按序执行`,
  },
  'mode.serial.dependentMedium': {
    bucket: 'reason',
    onlyFor: ['serial'],
    text: (fact) => `检测到阶段性依赖（${wordsOf(fact)}）→ 建议小批串行`,
  },
  // Issue#3（2026-12-04）：信号对账 —— 依赖推断与用户显式并发/反串行意图冲突时，
  // 两边信号都摆出来，不以隐藏优先级替用户裁决；裁决权仍在计划正文（NEW-1）。
  'mode.serial.dependentConflict': {
    bucket: 'reason',
    onlyFor: ['serial'],
    text: (fact) => `信号对账：依赖推断（${wordsOf(fact)}）与你显式表达的并行意图（${Array.isArray(fact?.parallelWords) ? fact.parallelWords.join('、') : '并行'}）同时出现，可能是两段式指令（先串行阶段、后并行阶段）；本建议不作裁决，计划正文须显式写明路数`,
  },
  'mode.parallel.signal': {
    bucket: 'reason',
    onlyFor: ['parallel'],
    text: (fact) => `检测到可并行信号（${wordsOf(fact)}）→ 可同时开工`,
  },
  'mode.parallel.scale': {
    bucket: 'reason',
    onlyFor: ['parallel'],
    supersededBy: ['concurrency.byScale'],
    text: (fact) => `任务规模 ${numOf(fact?.subtasks)} 项，且无强依赖信号 → 适合并行`,
  },
  'mode.single.noSignal': {
    bucket: 'reason',
    onlyFor: ['single'],
    text: () => '未检测到明确的并行或依赖信号，且规模不足以摊派',
  },
  'serial.rationale': {
    bucket: 'reason',
    onlyFor: ['serial'],
    text: () => '串行执行：并发会因等待前序输出而空转',
  },
  'serial.explicitRequest': {
    bucket: 'reason',
    onlyFor: ['serial'],
    text: () => '按你的要求串行执行：不并发，按顺序逐个处理',
  },

  // ── 并发数（concurrency）──
  'concurrency.byScale': {
    bucket: 'reason',
    onlyFor: ['parallel'],
    text: (fact) => `规模 ${numOf(fact?.subtasks)} 项且无强依赖 → 按规模摊派并发`,
  },
  'concurrency.scaleOverCap': {
    bucket: 'warning',
    onlyFor: ['parallel'],
    text: (fact) => `规模 ${numOf(fact?.subtasks)} 超过建议上限 ${numOf(fact?.cap)}，多出的部分建议分批；`
      + '单批过大时主会话中转成本会吃掉并行收益',
  },
  'concurrency.singleUnit': {
    bucket: 'reason',
    onlyFor: ['single'],
    text: () => '只有 1 个可派发单元 → 并发无意义，主会话直接做',
  },
  'concurrency.defaultThree': {
    bucket: 'reason',
    onlyFor: ['parallel'],
    text: () => '检测到并行意图但未给出数量 → 按保守值摊派',
  },
  'concurrency.noCount': {
    bucket: 'warning',
    onlyFor: ['parallel'],
    text: () => '任务描述里没有数量词，建议在描述里写明「N 个 X」以便精确估算',
  },
  'concurrency.deepCap': {
    bucket: 'reason',
    onlyFor: ['parallel'],
    // $C：单批并行度上限 == 最终 concurrency（决策层收敛后两者相等）
    text: (_fact, verdict) => `难度较高 → 单批并行度上限 ${numOf(verdict?.concurrency, 1)}（深度任务协调成本更高）`,
  },

  // ── 模型档（tier）──
  'tier.deep': {
    bucket: 'reason',
    text: (fact) => `检测到高思考难度信号（${wordsOf(fact)}）→ 建议用深度模型`,
  },
  'tier.standard.medium': {
    bucket: 'reason',
    text: () => '中等思考难度 → 用标准档即可',
  },
  'tier.cheap': {
    bucket: 'reason',
    text: (fact) => `检测到操作型强信号（${wordsOf(fact)}）且无难度信号 → 建议用便宜快速的模型`,
  },
  'tier.standard.mixed': {
    bucket: 'reason',
    text: () => '检测到操作型信号，但也存在难度信号 → 保守用标准档',
  },
  'tier.standard.none': {
    bucket: 'reason',
    text: () => '未检测到明显难度信号 → 用标准档',
  },
  'tier.unknownTaskType': {
    bucket: 'warning',
    onlyFor: ['parallel'],
    text: () => '只给出了数量、未说明任务类型：并发数可参考，但模型档只能按标准档猜测。'
      + '建议在描述里补「做什么」（如「审查」还是「重命名」），才能判断该用深度档还是便宜档',
  },

  // ── 四维表缺口（散乱 × 难度）──
  'gap.deepScatter': {
    bucket: 'reason',
    onlyFor: ['parallel'],
    text: (fact) => (isScatterHigh(fact)
      ? '（补齐原四维表缺口：散乱高+难度高 → 并行但收敛并发、升级模型档）'
      : '（规模大 + 深度任务 → 并行但收敛并发、升级模型档）'),
  },
  'gap.deepScatterCap': {
    bucket: 'warning',
    onlyFor: ['parallel'],
    text: (fact, verdict) => {
      const prefix = isScatterHigh(fact) ? '散乱度高且难度高' : '规模大且难度高'
      return `${prefix}：并发收敛到 ${numOf(verdict?.concurrency, 1)}（深度任务单路耗时长，`
        + '并发过多会让主会话长时间等待；宁可少并行也不要假并行）'
    },
  },

  // ── 效率（efficiency）：note 与档位一一对应 ──
  'efficiency.single': {
    bucket: 'note',
    onlyFor: ['single'],
    text: () => '不派发：派发成本高于任务本身',
  },
  'efficiency.serialNeutral': {
    bucket: 'note',
    onlyFor: ['serial'],
    text: (fact, verdict) => verdict?.facts?.some((f) => f.code === 'serial.explicitRequest')
      ? '串行：按你的要求不并发'
      : '串行：并发无收益（子任务有先后依赖）',
  },
  'efficiency.high': {
    bucket: 'note',
    onlyFor: ['parallel'],
    text: (fact, verdict) => `约 ${gainOf(fact, verdict)}× 加速，协调成本可接受 → 值得并发`,
  },
  'efficiency.moderate': {
    bucket: 'note',
    onlyFor: ['parallel'],
    text: (fact, verdict) => `约 ${gainOf(fact, verdict)}× 加速，但协调成本占比不低 → 可并发，收益中等`,
  },
  'efficiency.downgraded': {
    bucket: 'note',
    onlyFor: ['serial'],
    text: (fact, verdict) => `加速比仅约 ${gainOf(fact, verdict)}×，而协调成本高 → 并发收益为负，建议串行`,
  },
  'efficiency.downgradeReason': {
    bucket: 'reason',
    onlyFor: ['serial'],
    text: (fact, verdict) => `虽然规模与散乱度允许并发，但效率评估为低（约 ${gainOf(fact, verdict)}× 加速 < 协调成本）`
      + '→ 最终建议串行',
  },
  'efficiency.downgradeWarning': {
    bucket: 'warning',
    onlyFor: ['serial'],
    text: (fact, verdict) => `效率评估为「低」：原计划的并发协调成本会吃掉并行收益（约 ${gainOf(fact, verdict)}×），`
      + '已改为串行建议',
  },
  // P2-7b：区间下限本身可能不效率可行。`gain` 是「按 min 执行」的加速比，
  // 必须直接用 fact.gain —— 不能用 gainOf()，后者优先取 verdict.efficiencyGain（按 c 计算）。
  'concurrency.rangeFloorLow': {
    bucket: 'warning',
    onlyFor: ['parallel'],
    text: (fact, verdict) => `若按区间下限 ${numOf(verdict?.concurrencyRange?.min, 1)} 路执行，效率会降为低（约 ${numOf(fact?.gain, 0).toFixed(1)}× 加速）；建议至少 ${numOf(verdict?.concurrency, 1)} 路`,
  },

  // ── 写冲突风险（writeRisk）──
  'write.none': {
    bucket: 'note',
    onlyFor: ['serial', 'single'],
    text: () => '不并发，无写冲突',
  },
  'write.high': {
    bucket: 'note',
    onlyFor: ['parallel'],
    text: () => '操作型任务会写文件，并发可能互相覆盖 —— 必须先划分各自的写入范围（writeScopes）',
  },
  'write.medium': {
    bucket: 'note',
    onlyFor: ['parallel'],
    text: () => '可能涉及写入，建议先确认各子任务改的文件不重叠',
  },
  'write.low.analysis': {
    bucket: 'note',
    onlyFor: ['parallel'],
    text: () => '分析型任务以只读为主，写冲突风险低',
  },
  'write.low.default': {
    bucket: 'note',
    onlyFor: ['parallel'],
    text: () => '未检测到写入型信号，默认按低风险处理（仍建议确认）',
  },

  // ── 置信度 ──
  'confidence.low': {
    bucket: 'warning',
    text: () => '信号很少，这是粗略建议；任务描述写得越具体（做什么、几个、有无先后），判断越准',
  },
}

/**
 * 唯一过滤实现（契约 §5，禁止复制到别处）。
 *
 * @param {{onlyFor?: string[], supersededBy?: string[]}} rule
 * @param {Array<{code: string}>} facts 全部 facts（用于 supersededBy 判定）
 * @param {string} mode 最终 verdict.mode
 * @returns {boolean}
 */
const visible = (rule, facts, mode) => (
  // mode 为 undefined 表示「调用方没有最终 verdict」（如 noteOf(facts, 'note') 的
  // bucket 自省用法），此时无法按 mode 过滤，只按 supersededBy 去重。
  // 报告渲染路径永远带着最终 verdict.mode，因此不受影响。
  (mode === undefined || rule.onlyFor === undefined || rule.onlyFor.includes(mode))
  && (rule.supersededBy === undefined
    || !rule.supersededBy.some((code) => facts.some((fact) => fact?.code === code)))
)

/**
 * 按最终 mode 过滤 facts，渲染理由与注意两段。
 *
 * 未知 code 不静默丢弃：追加「⚠ 内部：未注册的事实码 <code>」到 reasons 末尾。
 *
 * @param {Array<object>} facts verdict.facts
 * @param {object} verdict 最终 verdict
 * @returns {{reasons: string[], warnings: string[]}}
 */
export function renderFacts(facts, verdict) {
  const list = Array.isArray(facts) ? facts : []
  const mode = verdict?.mode
  const reasons = []
  const warnings = []
  const unknown = []

  for (const fact of list) {
    const code = fact?.code
    const rule = FACT_RULES[code]
    if (rule === undefined) {
      unknown.push(code)
      continue
    }
    if (!visible(rule, list, mode)) continue
    const text = rule.text(fact, verdict ?? {})
    if (typeof text !== 'string' || text === '') continue
    if (rule.bucket === 'reason') reasons.push(text)
    else if (rule.bucket === 'warning') warnings.push(text)
    // bucket === 'note' 不在这里渲染：由 noteOf() 单独取
  }

  for (const code of unknown) reasons.push(`⚠ 内部：未注册的事实码 ${String(code)}`)
  return { reasons, warnings }
}

/**
 * 取 note bucket 的文案（标量标签下的缩进说明）。
 *
 * 契约 §5 签名是 noteOf(facts, bucket)；报告层还需要按 code 前缀区分
 * 「效率说明」与「写冲突说明」（二者同属 note bucket），所以第二参数
 * 也接受最终 verdict、第三参数可按 code 前缀收窄。三种形态：
 *
 *   noteOf(facts, 'note')                 → note bucket 第一条（无 verdict，不做 mode 过滤）
 *   noteOf(facts, verdict)                → note bucket 第一条（按最终 mode 过滤）
 *   noteOf(facts, verdict, 'write.')      → 只在该前缀内取（按最终 mode 过滤）
 *
 * 事实的 push 顺序保证效率说明永远排在写冲突说明之前，
 * 因此「第一条」在两种 mode 下都恰好是效率说明。
 *
 * @param {Array<object>} facts verdict.facts
 * @param {object|string} verdictOrBucket 最终 verdict，或 bucket 名
 * @param {string} [codePrefix] 如 'efficiency.' / 'write.'
 * @returns {string} '' 表示无
 */
export function noteOf(facts, verdictOrBucket, codePrefix) {
  const list = Array.isArray(facts) ? facts : []
  const byBucketName = typeof verdictOrBucket === 'string'
  const bucket = byBucketName ? verdictOrBucket : 'note'
  const verdict = byBucketName ? undefined : (verdictOrBucket ?? {})
  const prefix = typeof codePrefix === 'string' ? codePrefix : ''

  for (const fact of list) {
    const code = fact?.code
    const rule = FACT_RULES[code]
    if (rule === undefined || rule.bucket !== bucket) continue
    if (prefix !== '' && !String(code).startsWith(prefix)) continue
    if (!visible(rule, list, verdict?.mode)) continue
    const text = rule.text(fact, verdict ?? {})
    if (typeof text === 'string' && text !== '') return text
  }
  return ''
}

/** 四维评分档位 → 高 / 中 / 低 / — */
export function labelOf(level) {
  if (level === 'high') return '高'
  if (level === 'medium') return '中'
  if (level === 'low') return '低'
  return '—'
}

/**
 * 效率档 → 中文标签（未知档原样回显；W3-F-19：缺值兜底为「—」，不渲染 undefined）。
 * @param {string|undefined} efficiency
 * @returns {string}
 */
export function efficiencyLabel(efficiency) {
  const table = {
    high: '高（值得并发）',
    moderate: '中（可并发，收益一般）',
    low: '低（收益可能为负）',
    neutral: '—（并发无收益）',
    negative: '不建议派发',
  }
  if (efficiency === undefined || efficiency === null || efficiency === '') return '—'
  return table[efficiency] ?? String(efficiency)
}

/** 写冲突档 → 中文标签（未知档原样回显；W3-F-19：缺值兜底为「—」）。 */
export function writeRiskLabel(writeRisk) {
  const table = {
    none: '—（不并发）',
    low: '低（以只读为主）',
    medium: '中（可能涉及写入）',
    high: '高（会写文件）',
  }
  if (writeRisk === undefined || writeRisk === null || writeRisk === '') return '—'
  return table[writeRisk] ?? String(writeRisk)
}

/**
 * 档位标签本地常量（deep/standard/cheap 三值；与 tier-policy.mjs 的 TIER_LABELS 逐字同源）。
 *
 * 刻意在本地定义而不 import：本文件是**零依赖叶子**（report.mjs / tools.mjs 的共同文案出口），
 * 保持零 import 才不会破坏模块图单向性（见 test-integration §14.3b / test.mjs A-17-5）。
 * 三值与 tier-policy.TIER_LABELS 的一致性由 test-tier-policy.mjs 跨文件断言守护。
 */
const TIER_LABELS = Object.freeze({
  deep: '深度档',
  standard: '标准档',
  cheap: '便宜快速档',
})

/**
 * 模型档 → 中文标签。
 *
 * W4-07：旧实现「?? 标准档」把「不知道」伪装成确定档位（未知 / 缺失值都显示标准档）。
 * 现在：缺失 → 「未定档位」；未知非空值 → 「未知档位（原值）」；三档标签逐字不变。
 * @param {string|undefined} modelTier
 * @returns {string}
 */
export function tierLabel(modelTier) {
  if (modelTier === undefined || modelTier === null || modelTier === '') return '未定档位'
  return TIER_LABELS[modelTier] ?? '未知档位（' + String(modelTier) + '）'
}

/** 置信度 → 中文标签。 */
export function confidenceLabel(confidence) {
  if (confidence === 'high') return '高'
  if (confidence === 'medium') return '中'
  return '低（建议告知用户这是粗略判断）'
}

/**
 * 「建议：…」整行（数字只从最终 verdict 取）。
 * @param {object} verdict
 * @returns {string}
 */
export function modeLine(verdict) {
  const text = verdict?.mode === 'parallel'
    ? `并发 ${numOf(verdict?.concurrency, 1)} 路`
    : verdict?.mode === 'serial'
      ? '串行（按序执行）'
      : '不派发（主会话直接做）'
  return `建议：${text}`
}

/**
 * 区间与分批两行（仅 parallel 才可能有内容）。
 * 返回的字符串已带 6 空格缩进，直接 push 即可。
 *
 * P2-7 语义正名（方案 A1）：concurrencyRange 不是「区间内任意取值都可行」，
 * 而是「推荐值（max = 单批纪律上限）+ 可下调下限（min）」。文案必须同时
 * 表达「推荐 max 路」与「可下调到 min 路」，否则会误导用户把下限当成等价选项。
 *
 * @param {object} verdict
 * @returns {string[]}
 */
export function rangeLines(verdict) {
  const lines = []
  if (verdict?.mode !== 'parallel' || verdict?.concurrencyRange === undefined || verdict.concurrencyRange === null) {
    return lines
  }
  const min = numOf(verdict.concurrencyRange.min, 1)
  const max = numOf(verdict.concurrencyRange.max, min)
  if (max > min) lines.push(`      可下调至 ${min} 路（推荐 ${max} 路；上下文吃紧取下限）`)
  const batches = numOf(verdict?.batches, 1)
  if (batches > 1) lines.push(`      共需 ${batches} 批（每批 ${numOf(verdict?.concurrency, 1)} 路）`)
  return lines
}

/**
 * 拆分建议（契约 §4：不建 fact，由 (mode, concurrency, batches, subtasks) 直接算）。
 *
 * @param {object} verdict
 * @param {number} subtasks dimensions.scale.count
 * @returns {string}
 */
export function splitHintOf(verdict, subtasks) {
  const count = numOf(subtasks, 0)
  if (verdict?.mode === 'parallel') {
    const batches = numOf(verdict?.batches, 1)
    const batchNote = batches > 1 ? `，共 ${batches} 批` : ''
    return count > 0
      ? `建议按「每个子项一路」拆成 ${numOf(verdict?.concurrency, 1)} 路${batchNote}，每路给足上下文后独立开工`
      : '建议先列出所有子项，再按子项拆成多路并发'
  }
  if (verdict?.mode === 'serial') {
    return verdict?.facts?.some((f) => f.code === 'serial.explicitRequest')
      ? '建议按顺序逐个处理，不必拆成并发'
      : '建议按阶段拆成顺序步骤，每步等前一步结果再继续'
  }
  return '建议主会话直接处理，不必派发'
}

/**
 * 「执行要点（官方要求）」整块（含前置空行）。不适用时返回空数组。
 * 依据官方 dsh-tool-subagent 的 system prompt：并发必须同一条消息发起、
 * 不要 sleep 轮询、写文件前显式协调、整合者 review diff 并跑测试。
 *
 * @param {object} verdict
 * @returns {string[]}
 */
export function executionTips(verdict) {
  if (verdict?.mode !== 'parallel' || numOf(verdict?.concurrency, 1) <= 1) return []
  const concurrency = numOf(verdict?.concurrency, 1)
  const lines = []
  lines.push('')
  lines.push('执行要点（官方要求）：')
  lines.push(`  • 这 ${concurrency} 路必须在**同一条消息**里一起发起；分多条消息会变成串行`)
  lines.push('  • 派发后继续做其他有用的事，不要 sleep 轮询等结果')
  lines.push('  • 只剩等待时结束当前轮次；下一个结果会自动开始新一轮')
  if (verdict?.writeRisk === 'high' || verdict?.writeRisk === 'medium') {
    lines.push('  • 写文件前先明确各自范围，避免并发覆盖（Bash/格式化/代码生成不会检测冲突）')
    lines.push('  • 整合结果时必须 review 最终 diff 并跑相关测试')
  }
  return lines
}