/**
 * 并发建议评分器 —— 从「四维评分」提炼的可执行实现。
 *
 * 设计来源：dispatch SKILL.md 的四维评分体系（见 07-并发思路学习笔记.md §1）。
 * 原体系是给人看的判断框架，这里把它变成**确定性代码**，供工具调用。
 *
 * 核心机制（笔记 §1.1 一句话）：
 *   依赖度 → 选机制（串行 / 并行 / 工作流）
 *   散乱度 × 难度 → 选模型档
 *   规模 → 选并发数
 *
 * 四维不是四个平行分数，而是三组决策的输入。
 *
 * 决策层只产出结构化 facts（code 全集见 docs/FACTS-CONTRACT.md §3），不含任何文案。
 * 渲染层按**最终** mode 过滤 facts 后再生成中文，所以本模块不 push 中文散文，
 * 也不做事后回删 —— 结论改变时重新渲染即可，过期文案在结构上不可能存在。
 *
 * ⚠️ 历史缺口与当前补法（笔记 §1.4）：
 *   原体系里「散乱度高 + 难度高」（如 10 个独立深度审查）落不进任何一行；
 *   本实现**显式补上这一行**：走并行，但并发数取保守下限 + 建议升级模型档
 *   （实现见 decide() 的 gap.deepScatter / deepScatterCap 块与 deepCapFor 单点）。
 */

/** 并发上限。超过此值收益递减，且主会话中转成本上升。 */
const MAX_CONCURRENCY = 8

/** 纯结构并行的单批上限（X1：结构只能证明「可以并行」，不能证明「值得超过 4 路」）。 */
const STRUCTURE_PARALLEL_CAP = 4

/**
 * 深度任务「单批并行度上限」——**唯一实现点**（P1-2 / F12 单点）。
 *
 * 三处消费方全部经此函数，禁止各写一份公式：
 *   1. decide() 的 deepCap（legacy 评分路径的 gap 块与区间块）；
 *   2. computeReasoningPlan() 的 X1 推理路径（显式并发 / 反串行 / 结构裁决）；
 *   3. deepCapOf()（供报告文案「难度上限 N」使用）。
 *
 * 数值：浅任务不惩罚（= MAX_CONCURRENCY）；中难度 -2；高难度 -4，下限 2。
 * 公式全模块唯一定义于本函数体内一处（§15.3 的「常量减参数只出现一次」护栏据此成立）。
 *
 * @param {'high'|'medium'|'low'|'none'} deepLevel
 * @returns {number}
 */
export function deepCapFor(deepLevel) {
  const penalty = deepLevel === 'high' ? 2 : deepLevel === 'medium' ? 1 : 0
  return Math.max(2, MAX_CONCURRENCY - penalty * 2)
}

/** 派发本身有成本：低于此规模不值得派。 */
const MIN_DELEGATION_SUBTASKS = 2

/**
 * 关键词表。
 *
 * 每个维度用「强信号词」和「弱信号词」两档：
 *   强信号 → 命中 1 次即判定该维度为高
 *   弱信号 → 计分累积：1 次为低，2 次及以上为中
 *
 * 全部为中文 + 常见英文，因为 DSH 用户主要是中文。
 */
const KEYWORDS = {
  /** 可并行性：能拆成互不依赖的子任务 */
  parallel: {
    strong: [
      '并发', '并行', '同时', '一起', '批量', '扇出', '并行处理',
      'concurrently', 'in parallel', 'parallel', 'fan out', 'batch',
    ],
    medium: [
      // X1：'逐个' / '逐一' 是串行指令，已移到 serial.strong（旧版误挂在这里）。
      '分别', '各个', '每个', '所有', '全部', '多处',
      'each', 'every', 'all of', 'across', 'these', 'those', 'multiple',
    ],
  },

  /** 依赖关系：后一步需要前一步的输出 */
  dependent: {
    strong: [
      '然后', '接着', '之后', '基于', '根据结果',
      '先分析', '先看', '先做', '第一步', '第二步', '第三步',
      'then', 'after that', 'based on', 'depends on', 'afterwards', 'subsequently',
    ],
    medium: [
      '分阶段', '流程', '步骤', '迭代', '循环', '逐步',
      '再', '依赖', '前提',
      'phase', 'stage', 'step by step', 'iterative', 'sequence', 'pipeline',
    ],
  },

  /**
   * 显式串行要求：用户明确说了「不要并发 / 按顺序 / 依次」。
   *
   * 审计 P1-4：早先「不要并发，按顺序处理这 10 个文件」会被判成 8 路并发，
   * 因为「并发」命中了 parallel 强信号，而「不要」「按顺序」不在任何词表里。
   * 这是把用户的**显式约束读反**，会产生真实的错误派发。
   *
   * 这一维优先级最高：强信号命中（或弱信号累计到中档）即 serial，压过所有 parallel 信号。
   */
  serial: {
    strong: [
      '串行', '按顺序', '依次', '逐个来', '一个一个', '一次一个', '依次处理',
      // X1 串行同义词补全（P1-B：常见串行表述此前系统性漏收）。
      '按先后顺序', '先后顺序', '顺序处理', '顺序执行', '一个接一个', '一个挨一个',
      '挨个', '逐个', '逐一', '依次进行', '排队', '排好队', '一个个',
      '不能并发', '不要并发', '无需并发', '不要并行', '不能并行', '避免并发',
      'sequentially', 'serially', 'one at a time', 'one by one', 'one-by-one',
      'in order', 'in sequence', 'step by step',
    ],
    medium: [
      '顺序执行', '依次执行', '逐步执行', 'in order',
    ],
  },

  /** 思考难度：需要重推理 */
  deep: {
    strong: [
      '架构', '设计', '重构', '根因', '安全审计', '威胁建模',
      '深度', '彻底', '全面审查', '方案权衡', 'trade-off',
      'architecture', 'design', 'refactor', 'root cause', 'security audit',
      'threat model', 'in depth', 'comprehensive review',
    ],
    medium: [
      '分析', '推理', '评估', '排查', '诊断', '优化', '性能',
      '审查', '复核', '对比',
      'analyze', 'analyse', 'reason', 'evaluate', 'diagnose', 'review',
      'compare', 'assess', 'investigate',
    ],
  },

  /** 操作型：机械、可批量、低思考量 */
  mechanical: {
    strong: [
      '重命名', '改名', '格式化', '替换', '批量修改', '迁移', '复制',
      'rename', 'format', 'replace', 'migrate', 'copy', 'bulk edit',
    ],
    medium: [
      '检查', '列出', '统计', '扫描', '收集', '整理',
      'check', 'list', 'count', 'scan', 'collect', 'grep', 'search',
    ],
  },
}

/**
 * 数字 + 量词：估算规模。
 *
 * P2-5：早先用 `(\d+)` 会把小数的小数部分、千分位的后三位当成独立数量：
 *   "1.5 个文件"    → 匹配到 "5 个"    → count = 5（错）
 *   "10,000 个文件" → 匹配到 "000 个"  → count = 0（错）
 * 现在数字 token 支持「千分位」与「小数」两种形态：
 *   \d{1,3}(?:,\d{3})+  → 10,000 / 1,234,567（解析时去掉逗号）
 *   \d+(?:\.\d+)?       → 10 / 1.5
 * 小数的处理：按 Math.ceil 向上取整（1.5 个文件 → 2）。理由：宁可多估 1 个，
 * 也不把小数部分误当成独立数量；整数与千分位的结果保持不变。
 */
const SCALE_PATTERNS = [
  /(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(?:个|处|份|张|条|项|篇|模块|文件|接口|函数|类|页面|组件|目录|服务|仓库|包)/g,
  /(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(?:files?|modules?|items?|entries?|functions?|classes?|pages?|components?|services?|repos?)/gi,
]

/**
 * 判断文本是否包含某个关键词。
 *
 * ⚠️ 审计 P1-9：早先一律用 `text.includes(word)`，导致英文子串大面积误判：
 *   "strengthen" 含 "then"      → 被判成有依赖，整句转串行
 *   "information" 含 "format"   → 被判成操作型，模型档降 cheap
 *   "copyright"   含 "copy"     → 同上
 *   "designated"  含 "design"   → 被判成高难度
 *   "research"    含 "search"   → 被判成操作型
 *
 * 中文没有词边界问题，继续用 includes；
 * 纯 ASCII 关键词改用词边界正则（\b 对 CJK 不适用，所以按内容分流）。
 *
 * @param {string} text 已小写化的文本
 * @param {string} word 关键词（可能含空格，如 'in parallel'）
 * @returns {boolean}
 */
const ASCII_WORD = /^[\x00-\x7F]+$/
const regexCache = new Map()

function containsWord(text, word) {
  if (!ASCII_WORD.test(word)) {
    // 含中文/全角字符 → 子串匹配（中文无词边界概念）
    return text.includes(word)
  }
  let re = regexCache.get(word)
  if (re === undefined) {
    // 转义正则元字符，再按词边界包裹
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    re = new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'i')
    regexCache.set(word, re)
  }
  return re.test(text)
}

/**
 * 从文本里统计关键词命中数。
 * @param {string} text 已小写化的文本
 * @param {{strong: string[], medium: string[]}} table
 * @returns {{strong: number, medium: number, hits: string[]}}
 */
function countHits(text, table) {
  const hits = []
  let strong = 0
  let medium = 0
  for (const word of table.strong) {
    if (containsWord(text, word)) {
      strong += 1
      hits.push(word)
    }
  }
  for (const word of table.medium) {
    if (containsWord(text, word)) {
      medium += 1
      hits.push(word)
    }
  }
  // 审计 P2-12：同义重叠（「并行」与「并行处理」）会污染展示（strong/medium 计数保持原语义）。
  // 若某命中词是另一命中词的子串，只保留更长的那个。
  // 审计 P2-11：同一词同时出现在 strong 与 medium 时 hits 会出现两次，完全相同的只保留一次。
  const unique = [...new Set(hits)]
  const deduped = unique.filter(
    (word) => !unique.some((other) => other !== word && other.length > word.length && other.includes(word)),
  )
  return { strong, medium, hits: deduped }
}

/**
 * 从文本估算子任务规模。
 * @param {string} text
 * @returns {{count: number, evidence: string[]}}
 */
function estimateScale(text) {
  const evidence = []
  let count = 0
  for (const pattern of SCALE_PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      // P2-5：千分位先去掉逗号再解析；小数按 Math.ceil 向上取整（见 SCALE_PATTERNS 注释）。
      const n = Math.ceil(Number.parseFloat(match[1].replace(/,/g, '')))
      if (Number.isFinite(n) && n > 0) {
        count = Math.max(count, n)
        evidence.push(match[0].trim())
      }
    }
  }
  return { count, evidence }
}

/**
 * 四维评分（外加「显式串行」守卫维度）。
 *
 * dimensions 每维固定为 {level, hits} 形状：
 *   - level 已编码「有无信号」：'none' 表示该维一个词都没命中，其余档位均代表有信号；
 *   - hits 仅供展示与证据（渲染层截断后展示），不参与任何档位计算。
 * 因此下游只消费 level 即可，无需另行传递 strong / medium 原始命中数。
 *
 * @param {string} task 任务描述（模型传入）
 * @returns {{
 *   dimensions: {
 *     parallel: {level: 'high'|'medium'|'low'|'none', hits: string[]},
 *     dependent: {level: 'high'|'medium'|'low'|'none', hits: string[]},
 *     deep: {level: 'high'|'medium'|'low'|'none', hits: string[]},
 *     mechanical: {level: 'high'|'medium'|'low'|'none', hits: string[]},
 *     serial: {level: 'high'|'medium'|'low'|'none', hits: string[]},
 *     scale: {count: number, evidence: string[]},
 *   },
 *   verdict: object,
 * }}
 */
export function scoreTask(task) {
  const text = String(task ?? '').toLowerCase()

  const parallel = countHits(text, KEYWORDS.parallel)
  const dependent = countHits(text, KEYWORDS.dependent)
  const deep = countHits(text, KEYWORDS.deep)
  const mechanical = countHits(text, KEYWORDS.mechanical)
  const serial = countHits(text, KEYWORDS.serial)
  const scale = estimateScale(text)

  /** 把命中数映射为档位：强信号 1 次即高；弱信号 1 次为低、2 次及以上为中。 */
  const levelOf = (result) => {
    if (result.strong >= 1) return 'high'
    if (result.medium >= 2) return 'medium'
    if (result.medium >= 1) return 'low'
    return 'none'
  }

  const dimensions = {
    parallel: { level: levelOf(parallel), hits: parallel.hits },
    dependent: { level: levelOf(dependent), hits: dependent.hits },
    deep: { level: levelOf(deep), hits: deep.hits },
    mechanical: { level: levelOf(mechanical), hits: mechanical.hits },
    serial: { level: levelOf(serial), hits: serial.hits },
    scale: { count: scale.count, evidence: scale.evidence },
  }

  // ── X1：结构优先的最终裁决 ──
  //
  // decide(dimensions) 是 docs/FACTS-CONTRACT.md 冻结的历史评分器，继续保留：
  // 72 份 golden 逐字依赖它。但当描述里存在**显式模态约束**（串行同义词 / 否定 /
  // 提及）时，关键词评分会把方向读反 —— 此时以 analyzeTask 的结构 + 模态判定为准。
  const analysis = analyzeTask(String(task ?? ''))
  const modality = analyzeModality(String(task ?? ''))
  const legacy = decide(dimensions)
  const plan = computeReasoningPlan(analysis, dimensions, legacy, modality)
  const mentionedOnly = serialHitsMentionedOf(analysis, dimensions, modality)
  const planDiffers = plan.mode !== legacy.mode || plan.concurrency !== legacy.concurrency
  // Issue#3（2026-12-04）：dependencyConflict 不改 mode / concurrency（planDiffers 恒 false），
  // 但它必须向 verdict.facts 追加对账事实 —— 这类「只补事实不改结论」的 override
  // 单独放行：结构 verdict 与 legacy verdict 同为 serial 时，facts 以结构侧为准
  // （buildStructureVerdict 在纯依赖场景产出的 fact 集与 legacy 逐字兼容）。
  const factSupplement = plan.reason === 'dependencyConflict'
  const override = factSupplement || (planDiffers && (plan.reason === 'explicitSerial'
    || plan.reason === 'antiSerial'
    || plan.reason === 'antiConcurrent'
    || plan.reason === 'explicitParallel'
    || (plan.reason === 'score' && mentionedOnly)))
  return {
    dimensions,
    verdict: override ? buildStructureVerdict(plan, dimensions, analysis, modality) : legacy,
  }
}

/**
 * 效率公式（纯函数，单一实现）。
 *
 * 决策 4 的原有公式抽到这里，供两个消费点复用：
 *   1. 主效率评估 —— 以最终 `concurrency` 计算；
 *   2. 区间下限警告（P2-7b）—— 以 `concurrencyRange.min` 计算。
 * 任何一处都不再复制阈值/成本因子，避免两份公式漂移。
 *
 * 判定逻辑：
 *   gain  = 理论加速比 = 总子任务数 / 批次数（subtasks 未知时退化为单批并行度）
 *   cost  = 深度任务协调成本因子（high 2.5 / medium 1.6 / 其余 1）
 *   level = gain / cost ≥ 3 → high；≥ 1.5 → moderate；否则 low
 *
 * @param {number} concurrency 单批并行度
 * @param {number} subtasks 子任务数（0 表示未给出数量）
 * @param {'high'|'medium'|'low'|'none'} deepLevel 思考难度档
 * @returns {{level: 'high'|'moderate'|'low', gain: number}}
 */
function efficiencyOf(concurrency, subtasks, deepLevel) {
  // 批次数：没有数量词（subtasks = 0）时按单批处理。
  const batches = subtasks > 0 && concurrency > 0 ? Math.ceil(subtasks / concurrency) : 1
  // 真实批处理加速比 = 总子任务数 / 批次数：
  //   10 个文件、并发 8、2 批 → 10/2 = 5×（不是 8×）
  const gain = subtasks > 0 ? subtasks / Math.max(1, batches) : concurrency

  // 成本因子：深度任务需要更多协调与复核，深度越高并发收益越小。
  // 数值是「协调成本相对于单路执行时间的经验倍数」，不是公式推导值：
  //   浅任务（机械操作）：协调开销 ≈ 0，因子 1；中等难度：1.6；高难度：2.5。
  const costFactor = deepLevel === 'high' ? 2.5 : deepLevel === 'medium' ? 1.6 : 1
  const ratio = gain / costFactor
  const level = ratio >= 3 ? 'high' : ratio >= 1.5 ? 'moderate' : 'low'
  return { level, gain }
}

/**
 * 由四维评分得出建议。
 *
 * 决策顺序（对应笔记 §1.1 的「三组决策」；决策 0 是审计 P1-4 增补的安全阀）：
 *   0. 显式串行要求 → 直接串行（最高优先级，压过一切 parallel 信号）
 *   1. 依赖度 → 机制：高依赖走串行；中依赖在无并行强信号时也走串行，否则可并行
 *   2. 规模 → 并发数
 *   3. 散乱度 × 难度 → 模型档建议
 *
 * 只输出标量结论 + 结构化 facts；任何中文文案都由渲染层生成。
 * fact 的 payload 只允许 words / subtasks / cap / gain / scatter / deep。
 *
 * @param {object} dimensions 四维评分（形状见 scoreTask 的 JSDoc；只消费 level / hits / count）
 * @returns {{
 *   mode: 'serial'|'parallel'|'single',
 *   concurrency: number,
 *   // 语义：min = 可下调下限；max = 推荐值（parallel 时恒等于 concurrency；serial/single 为 1）
 *   concurrencyRange: {min: number, max: number},
 *   batches: number,
 *   efficiency: 'high'|'moderate'|'low'|'neutral'|'negative',
 *   efficiencyGain: number|null,
 *   writeRisk: 'none'|'low'|'medium'|'high',
 *   modelTier: 'cheap'|'standard'|'deep',
 *   confidence: 'high'|'medium'|'low',
 *   facts: Array<{code: string, words?: string[], subtasks?: number,
 *                 cap?: number, gain?: number, scatter?: 'high'|'none', deep?: string}>,
 * }}
 */
function decide(dimensions) {
  const facts = []

  const { parallel, dependent, deep, mechanical, serial, scale } = dimensions
  const subtasks = scale.count

  // ── 决策 0：显式串行要求（最高优先级）──
  //
  // 审计 P1-4：用户明确说「不要并发 / 按顺序 / 依次」时，
  // 必须压过一切 parallel 信号。把用户的显式约束读反是最严重的错误类型。
  const explicitlySerial = serial.level === 'high' || serial.level === 'medium'

  // ── 决策 1：机制（依赖度优先）──
  //
  // 笔记 §1.2 判据：「工作流吃的是结构不是难度」
  // 所以依赖度高 → 必须先串行，并发只会卡在主会话中转。
  let mode
  if (explicitlySerial) {
    mode = 'serial'
    facts.push({ code: 'mode.serial.explicit', words: serial.hits.slice(0, 3) })
  } else if (dependent.level === 'high') {
    mode = 'serial'
    facts.push({ code: 'mode.serial.dependent', words: dependent.hits.slice(0, 3) })
  } else if (dependent.level === 'medium' && parallel.level !== 'high') {
    // 审计 P1-3：早先只认 dependent === 'high'，导致「分阶段处理，每阶段依赖上一阶段」
    // 被判成「无依赖信号」并给 8 路并发，而报告自己的评分区显示「依赖 中」。
    // 现在 medium 级依赖也参与决策（但 parallel 强信号可覆盖，因为那更明确）。
    mode = 'serial'
    facts.push({ code: 'mode.serial.dependentMedium', words: dependent.hits.slice(0, 3) })
  } else if (parallel.level === 'high' || parallel.level === 'medium') {
    mode = 'parallel'
    facts.push({ code: 'mode.parallel.signal', words: parallel.hits.slice(0, 3) })
  } else if (subtasks >= MIN_DELEGATION_SUBTASKS) {
    mode = 'parallel'
    facts.push({ code: 'mode.parallel.scale', subtasks })
  } else {
    mode = 'single'
    facts.push({ code: 'mode.single.noSignal' })
  }

  // ── 决策 2：并发数（规模决定，但受机制约束）──
  //
  // ⚠️ 关键设计约束（审计 P0-2）：
  //   fact 的 payload 里**绝不写死最终并发数字**（cap 是策略常量例外，见契约 §2）。
  //   因为 concurrency 在后续步骤（缺口收敛、效率收敛）还会被改写，
  //   若 fact 里先记下「8 路」，最终结论变成 4 路时就会自相矛盾。
  //
  //   fact 只解释「为什么是这个机制」，具体数字统一在渲染层用
  //   verdict.concurrency 插值 —— 单一真相源。
  let concurrency = 1
  if (mode === 'parallel') {
    if (subtasks >= 2) {
      concurrency = Math.min(subtasks, MAX_CONCURRENCY)
      facts.push({ code: 'concurrency.byScale', subtasks })
      if (subtasks > MAX_CONCURRENCY) {
        facts.push({ code: 'concurrency.scaleOverCap', subtasks, cap: MAX_CONCURRENCY })
      }
    } else if (subtasks === 1) {
      // 只有 1 个子任务：并发无意义（审计 P1-5）
      mode = 'single'
      concurrency = 1
      facts.push({ code: 'concurrency.singleUnit' })
    } else {
      // 没有数量词但检测到并行意图 → 保守取 3
      concurrency = 3
      facts.push({ code: 'concurrency.defaultThree' })
      facts.push({ code: 'concurrency.noCount' })
    }
  } else if (mode === 'serial') {
    facts.push({ code: explicitlySerial ? 'serial.explicitRequest' : 'serial.rationale' })
  }

  // ── 决策 3：模型档（散乱度 × 难度）──
  //
  // 审计 P2-11：早先 mechanical medium 排在 deep medium 之前，
  // 导致「检查并扫描…评估性能并分析瓶颈」这种含分析的任务被判便宜档。
  // 现在要求「操作型强信号 且 无任何难度信号」才判 cheap。
  let modelTier
  if (deep.level === 'high') {
    modelTier = 'deep'
    facts.push({ code: 'tier.deep', words: deep.hits.slice(0, 3) })
  } else if (deep.level === 'medium') {
    modelTier = 'standard'
    facts.push({ code: 'tier.standard.medium' })
  } else if (mechanical.level === 'high' && deep.level === 'none') {
    modelTier = 'cheap'
    facts.push({ code: 'tier.cheap', words: mechanical.hits.slice(0, 3) })
  } else if (mechanical.level === 'high' || mechanical.level === 'medium') {
    // 有操作型信号但同时有难度信号 → 不降到 cheap
    modelTier = 'standard'
    facts.push({ code: 'tier.standard.mixed' })
  } else {
    modelTier = 'standard'
    facts.push({ code: 'tier.standard.none' })
  }

  // ── 难度对单批并行度的唯一约束（P1-6：合并原 gap 块与 hardMax 两处）──
  //
  // 两个消费点共用这一个上限：下方 gap 块的 conservative、并发区间块的 deepCap。
  // 单点实现见 deepCapFor()：与 X1 推理路径（computeReasoningPlan）同源，避免两处漂移。
  const deepCap = deepCapFor(deep.level)

  // ── 笔记 §1.4 的缺口：散乱高 + 难度高 ──
  //
  // 原表这一组合落不进任何一行。本实现显式补上：
  // 只要机制已判定为并行且难度高（散乱 high 或规模派生均可），
  // 就收敛并发到保守值 + 升级模型档。
  //
  // 审计 P2-10：散乱度档位不总是 high —— parallel.level 可能是 none
  // （mode 因规模而 parallel）。fact 用 scatter 如实区分这两种来源。
  if (mode === 'parallel' && deep.level === 'high') {
    const conservative = Math.max(2, Math.min(concurrency, deepCap))
    if (conservative < concurrency) {
      facts.push({ code: 'gap.deepScatterCap', scatter: parallel.level === 'none' ? 'none' : 'high' })
      concurrency = conservative
    }
    facts.push({ code: 'gap.deepScatter', scatter: parallel.level === 'none' ? 'none' : 'high' })
  }

  // ── 置信度 ──
  //
  // 笔记 §1.3 保守原则：拿不准时取保守档并让用户拍板。
  // 置信度低时明确告知「这是猜测」，不假装确定。
  //
  // 信号维度数 = parallel / dependent / deep / mechanical 四维中 level !== 'none' 的个数。
  // level 判定与旧版「原始命中数 > 0」等价（'low' 也是信号）；serial / scale 不计入，保持原行为。
  const signalDimensions = [parallel, dependent, deep, mechanical]
    .filter((dimension) => dimension.level !== 'none').length
  let confidence
  if (signalDimensions >= 3 && subtasks > 0) confidence = 'high'
  else if (signalDimensions >= 2 || (signalDimensions >= 1 && subtasks > 0)) confidence = 'medium'
  else confidence = 'low'

  if (confidence === 'low') {
    facts.push({ code: 'confidence.low' })
  }

  // ── 只给了数量、没给任务类型 → 结论不该太确定 ──
  //
  // 例如「10 个文件」：能判断规模，但完全不知道是「审查」（深度）
  // 还是「重命名」（操作型）。此时并发数可以给，但模型档只能是标准档的猜测。
  //
  // ⚠️ 2026-11-18 审计 P0-1：早先写的是
  //     deep.strong + deep.medium + mechanical.strong + mechanical.medium > 0
  //   但 decide() 收到的 deep/mechanical 形状是 { level, hits }，
  //   没有 .strong/.medium 字段 → 相加得 NaN → NaN > 0 恒为 false
  //   → 警告对所有「有数量 + 并行」的任务**无条件触发**，
  //   连「重命名 10 个文件」（已判定 cheap）也被告知「只能按标准档猜测」。
  //   现在改用 level，与模型档判定的依据同源。
  const hasTaskTypeSignal = deep.level !== 'none' || mechanical.level !== 'none'
  if (subtasks > 0 && !hasTaskTypeSignal && mode === 'parallel') {
    facts.push({ code: 'tier.unknownTaskType' })
  }

  // ── 并发区间与分批（笔记 §2.2 的纪律区间思路）──
  //
  // 单给一个数字太武断。实际派发时模型需要知道「推荐值 + 可下调下限」，
  // 才能根据上下文微调（如上下文吃紧就取下限）。
  //
  // 区间不是拍脑袋：下限 = 保证至少能摊薄派发成本；
  // 上限 = 推荐值 / 单批纪律上限（受单批收益递减约束，深度任务更低）。
  //
  // ⚠️ 2026-11-18 审计 P2-7：早先的写法是
  //     const max = Math.max(concurrency, Math.min(deepCap, ...))
  //   但 concurrency 已经受 subtasks 与 MAX_CONCURRENCY 封顶，
  //   Math.max 永远返回 concurrency → deepCap 从未生效，
  //   区间退化成 min(2,c)–c，失去「上限受难度约束」的设计意图。
  //
  //   ⚠️ 修的时候踩了一个坑：先写成 min(concurrency, deepCap)，
  //   结果出现「结论 8 路、区间 2-6 路」—— 结论不在自己的区间里。
  //   正确关系：**结论必须落在区间内**，且上限受难度约束。
  //   所以让 concurrency 本身也受 deepCap 约束，区间自然包含它。
  //
  // ℹ️ 2026-11-19 区间语义正名（P2-7，方案 A1）：max === concurrency 不是残留缺陷，
  //   而是定理 —— 推荐值 = min(规模上限, 难度上限)，且区间必须包含推荐值，
  //   故对有数量词的并行任务恒有 max === concurrency。本字段表达的是
  //   「推荐值（max）+ 可下调下限（min）」，不是「区间内任意取值都同样可行」；
  //   用户可见文案由 messages.rangeLines 渲染（可下调至 min 路（推荐 max 路））。
  let concurrencyRange = { min: 1, max: 1 }
  let batches = 1
  if (mode === 'parallel') {
    // 深度任务的单批并行度上限更低：先把结论本身压到 deepCap 以内
    if (concurrency > deepCap) {
      concurrency = deepCap
      facts.push({ code: 'concurrency.deepCap', deep: deep.level })
    }
    const min = Math.min(2, concurrency)
    const max = concurrency
    concurrencyRange = { min, max }

    if (subtasks > 0 && concurrency > 0) {
      batches = Math.ceil(subtasks / concurrency)
    }
  }

  // ── 效率评估：并发到底值不值 ──
  //
  // 派发本身有成本（启动子代理 + 主会话中转 + 结果回收）。
  // 规模太小或深度太高时，并发的净收益可能是负的。
  //
  // 判定逻辑：
  //   gain  = 理论加速比（受规模上限约束）
  //   cost  = 派发固定开销 + 深度任务的协调开销
  //   efficiency = gain 相对 cost 的档位
  let efficiency = 'neutral'
  let efficiencyGain = null
  if (mode === 'single') {
    efficiency = 'negative'
    facts.push({ code: 'efficiency.single' })
  } else if (mode === 'serial') {
    efficiency = 'neutral'
    facts.push({ code: 'efficiency.serialNeutral' })
  } else {
    // ── 真实加速比与效率档（公式见 efficiencyOf，P2-7b 复用于区间下限）──
    //
    // 早先这里内联了一整段 gain / costFactor 计算；P2-7b 需要在「按 min 执行」
    // 时再算一次同样的效率档，故抽成纯函数，禁止复制第二份公式。
    const { level, gain } = efficiencyOf(concurrency, subtasks, deep.level)
    // 进入效率评估即对外暴露加速比；single / 原本串行保持 null。
    efficiencyGain = gain

    // ⚠️ 2026-11-18 结构审计 P1-5：这里曾有一份 `if (subtasks === 1)` 分支，
    // 但它是**死代码**——进入效率阶段的前提是 mode === 'parallel'，
    // 而 subtasks === 1 在决策 2 已被改成 'single'（见上方「只有 1 个可派发单元」）。
    // 唯一入口在决策 2，这里不再重复判定。
    if (level === 'high') {
      efficiency = 'high'
      facts.push({ code: 'efficiency.high' })
    } else if (level === 'moderate') {
      efficiency = 'moderate'
      facts.push({ code: 'efficiency.moderate' })
    } else {
      efficiency = 'low'
      facts.push({ code: 'efficiency.downgraded' })
      // ⚠️ 效率为「低」时必须**真正降级为串行**，不能只留一条事实。
      //
      // 渲染层检查曾发现：只把 concurrency 夹到 2 而 mode 仍是 parallel，
      // 报告会同时出现「建议：并发 2 路」与「并发收益为负，建议串行」
      // —— 模型不知道该听哪个。
      //
      // efficiency 的语义是「这样派值不值」，所以它必须能反过来改 mode。
      //
      // 被推翻的并行事实**不在这里删除**：它们都标了 onlyFor: 'parallel'，
      // 降级后渲染层按最终 mode 过滤即自然消失（声明式，无正则回删）。
      facts.push({ code: 'efficiency.downgradeReason' })
      facts.push({ code: 'efficiency.downgradeWarning' })
      mode = 'serial'
      concurrency = 1
      concurrencyRange = { min: 1, max: 1 }
      batches = 1
    }
  }

  // ── 区间下限效率警告（P2-7b）──
  //
  // 契约允许「上下文吃紧取下限」，但下限不一定效率可行：
  // 同一套效率公式在 min 路上可能判 low（即本应串行）。若不提示，
  // 「可下调至 2 路」会把用户引向一个插件自己都不会推荐的派发。
  //
  // 只在最终仍是 parallel 时检查（已因效率降级为 serial 的路径不必重复警告）。
  // 用 efficiencyOf 复算，不复制公式；gain 是「按 min 执行」的加速比，
  // 与主评估的 verdict.efficiencyGain（按 c 计算）不是同一个数。
  if (mode === 'parallel' && concurrencyRange.min < concurrency) {
    const floor = efficiencyOf(concurrencyRange.min, subtasks, deep.level)
    if (floor.level === 'low') {
      facts.push({ code: 'concurrency.rangeFloorLow', gain: floor.gain })
    }
  }

  // ── 写冲突风险（官方强调的执行前提）──
  //
  // 官方 dsh-tool-subagent/src/index.ts:376 的 system prompt：
  //   "Bash, formatters, code generators, and scripts can overwrite concurrent
  //    edits without conflict detection; coordinate their changes explicitly.
  //    The agent integrating the work must review the final diff and run
  //    relevant tests."
  //
  // 官方把这个作为**并发的前提**强调，而早先我们只在 Team 段顺带提了任务板。
  // 这里按任务类型判定风险，让模型在决定并发时就知道要不要划分写入范围。
  //
  // 判定依据：操作型强信号（重命名/格式化/批量修改/迁移）会写文件 → 高风险；
  //          操作型中/弱信号（检查/扫描等可能涉及写入）→ 中风险；
  //          仅有分析/难度信号或没有任何信号 → 低风险（默认仍建议确认写入范围）。
  let writeRisk
  if (mode !== 'parallel') {
    writeRisk = 'none'
    facts.push({ code: 'write.none' })
  } else if (mechanical.level === 'high') {
    writeRisk = 'high'
    facts.push({ code: 'write.high' })
  } else if (mechanical.level === 'medium' || mechanical.level === 'low') {
    writeRisk = 'medium'
    facts.push({ code: 'write.medium' })
  } else if (deep.level !== 'none') {
    writeRisk = 'low'
    facts.push({ code: 'write.low.analysis' })
  } else {
    writeRisk = 'low'
    facts.push({ code: 'write.low.default' })
  }

  return {
    mode,
    concurrency,
    concurrencyRange,
    batches,
    efficiency,
    efficiencyGain,
    writeRisk,
    modelTier,
    confidence,
    facts,
  }
}

/**
 * 模型档判定（与 decide() 的决策 3 同语义）。
 * 抽出来供结构裁决复用，避免两处漂移。
 */
function tierOf(dimensions) {
  const facts = []
  let modelTier
  if (dimensions.deep.level === 'high') {
    modelTier = 'deep'
    facts.push({ code: 'tier.deep', words: dimensions.deep.hits.slice(0, 3) })
  } else if (dimensions.deep.level === 'medium') {
    modelTier = 'standard'
    facts.push({ code: 'tier.standard.medium' })
  } else if (dimensions.mechanical.level === 'high' && dimensions.deep.level === 'none') {
    modelTier = 'cheap'
    facts.push({ code: 'tier.cheap', words: dimensions.mechanical.hits.slice(0, 3) })
  } else if (dimensions.mechanical.level === 'high' || dimensions.mechanical.level === 'medium') {
    modelTier = 'standard'
    facts.push({ code: 'tier.standard.mixed' })
  } else {
    modelTier = 'standard'
    facts.push({ code: 'tier.standard.none' })
  }
  return { modelTier, facts }
}

/** 写冲突风险判定（与 decide() 的写冲突段同语义）。 */
function writeRiskOf(mode, dimensions, facts) {
  if (mode !== 'parallel') {
    facts.push({ code: 'write.none' })
    return 'none'
  }
  if (dimensions.mechanical.level === 'high') {
    facts.push({ code: 'write.high' })
    return 'high'
  }
  if (dimensions.mechanical.level === 'medium' || dimensions.mechanical.level === 'low') {
    facts.push({ code: 'write.medium' })
    return 'medium'
  }
  if (dimensions.deep.level !== 'none') {
    facts.push({ code: 'write.low.analysis' })
    return 'low'
  }
  facts.push({ code: 'write.low.default' })
  return 'low'
}

/**
 * 结构裁决：把 computeReasoningPlan 的 mode / concurrency 翻译成完整 verdict。
 *
 * 只在 X1 的显式模态路径使用（串行同义词 / 否定 / 提及）；普通任务仍走 decide()，
 * 保证冻结语料与 36 条 fact 契约不漂移。
 */
function buildStructureVerdict(plan, dimensions, analysis, modality, options = {}) {
  // trustMode：plan 已是最终裁决（computeReasoningPlan 已应用 deepCap 与用户上限），
  // 供 planVerdictOf() 把「与 plan 完全同 mode」的完整 verdict 渲染成卡/附录。
  // 此时不再因效率低把 parallel 降级为 serial（否则 verdict.mode ≠ plan.mode，又成分叉）。
  const trustMode = options.trustMode === true
  const facts = []
  let mode = plan.mode
  let concurrency = plan.concurrency
  const unitCount = Math.max(1, analysis.unitCount)
  const subtasks = dimensions.scale.count > 0 ? dimensions.scale.count : unitCount
  const tier = tierOf(dimensions)
  let efficiency = 'neutral'
  let efficiencyGain = null

  if (mode === 'parallel') {
    if (modality.explicitParallel) {
      facts.push({ code: 'mode.parallel.signal', words: modality.parallelHits.slice(0, 3) })
    } else if (subtasks >= 2) {
      facts.push({ code: 'mode.parallel.scale', subtasks })
    }
    if (subtasks >= 2) {
      facts.push({ code: 'concurrency.byScale', subtasks })
      if (subtasks > MAX_CONCURRENCY) {
        facts.push({ code: 'concurrency.scaleOverCap', subtasks, cap: MAX_CONCURRENCY })
      }
    }
    const evaluated = efficiencyOf(concurrency, subtasks, dimensions.deep.level)
    efficiencyGain = evaluated.gain
    if (evaluated.level === 'high') {
      efficiency = 'high'
      facts.push({ code: 'efficiency.high' })
    } else if (evaluated.level === 'moderate') {
      efficiency = 'moderate'
      facts.push({ code: 'efficiency.moderate' })
    } else if (!trustMode) {
      // 结构上可并行，但效率为负 → 与 decide() 一样真的降级为串行。
      efficiency = 'low'
      facts.push({ code: 'efficiency.downgraded' })
      facts.push({ code: 'efficiency.downgradeReason' })
      facts.push({ code: 'efficiency.downgradeWarning' })
      mode = 'serial'
      concurrency = 1
    } else {
      // trustMode：保留 plan 的 parallel 裁决，只如实标注效率档为 low。
      // efficiency.downgraded 等事实 onlyFor: ['serial']，parallel 下本就不会渲染成
      // 「建议串行」，因此这里不 push，避免出现「建议并发 + 建议串行」矛盾。
      efficiency = 'low'
    }
  }

  if (mode === 'serial') {
    if (modality.explicitSerial) {
      facts.push({ code: 'mode.serial.explicit', words: modality.serialHits.slice(0, 3) })
      facts.push({ code: 'serial.explicitRequest' })
    } else if (dimensions.dependent.level !== 'none') {
      facts.push({ code: 'mode.serial.dependent', words: dimensions.dependent.hits.slice(0, 3) })
      // Issue#3：依赖串行结论与用户显式并发/反串行意图同时存在 → 追加冲突对账事实。
      // 只在对账场景 push（纯依赖任务零改动，FROZEN_TEXTS 与既有断言不受扰）。
      if (plan.reason === 'dependencyConflict') {
        facts.push({
          code: 'mode.serial.dependentConflict',
          words: dimensions.dependent.hits.slice(0, 3),
          parallelWords: (modality.antiSerial
            ? modality.antiSerialHits
            : modality.parallelHits).slice(0, 3),
        })
      }
    } else {
      facts.push({ code: 'serial.rationale' })
    }
    if (efficiency !== 'low') facts.push({ code: 'efficiency.serialNeutral' })
    efficiency = efficiency === 'low' ? 'low' : 'neutral'
  } else if (mode === 'single') {
    facts.push({ code: 'mode.single.noSignal' })
    facts.push({ code: 'concurrency.singleUnit' })
    facts.push({ code: 'efficiency.single' })
    efficiency = 'negative'
    efficiencyGain = null
  }

  facts.push(...tier.facts)
  const writeRisk = writeRiskOf(mode, dimensions, facts)

  const signalDimensions = [dimensions.parallel, dimensions.dependent, dimensions.deep, dimensions.mechanical]
    .filter((dimension) => dimension.level !== 'none').length
  let confidence
  if (signalDimensions >= 3 && subtasks > 0) confidence = 'high'
  else if (signalDimensions >= 2 || (signalDimensions >= 1 && subtasks > 0)) confidence = 'medium'
  else confidence = 'low'
  if (confidence === 'low') facts.push({ code: 'confidence.low' })

  let concurrencyRange = { min: 1, max: 1 }
  let batches = 1
  if (mode === 'parallel') {
    concurrencyRange = { min: Math.min(2, concurrency), max: concurrency }
    if (subtasks > 0) batches = Math.ceil(subtasks / concurrency)
  }

  return {
    mode,
    concurrency,
    concurrencyRange,
    batches,
    efficiency,
    efficiencyGain,
    writeRisk,
    modelTier: tier.modelTier,
    confidence,
    facts,
  }
}

// ═══════════════════════════════════════════════════════════════
// 推理式建议（L2，2026-11-23）：拆解 → 并发度 → 反方案 → 风险 → 评分附录
// ═══════════════════════════════════════════════════════════════
//
// 背景：早先 suggest_concurrency 只把「四维评分 + 结论」摆在最前面，用户看到的是
// 「评定：不派发」却没有看到判据；规模估算又只认数量词，三 lane / ①②③ 这类
// 结构化拆解会被漏掉。用户原话：「不应该仅仅展示评价……根本没说为什么要那么做，
// 你仅仅是总结不是按照主agent进行思考的」。
//
// 本段是**纯增量的只读分析/渲染**：
//   · scoreTask() 的签名、verdict 形状、facts 顺序、所有启发式数值一字不改
//     （docs/FACTS-CONTRACT.md §1 冻结）；
//   · analyzeTask() 从描述里解析「可执行单元 / 文件 / 冲突」，只输出结构化事实；
//   · buildReasoningReport() 把评分翻译成四段式可核对推理，评分与理由降为附录。
//
// 为什么要「单元数」和「文件数」分开：三个 lane 各改一个文件是 3 单元 / 3 文件；
// 两个 lane 都改同一文件是 2 单元 / 1 文件 —— 后者必须串行，前者才可并发。

/** 圈号按显示顺序取用；超过 20 个单元退化为阿拉伯数字。 */
const CIRCLED_NUMBERS = [
  '①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩',
  '⑪', '⑫', '⑬', '⑭', '⑮', '⑯', '⑰', '⑱', '⑲', '⑳',
]

/** 认作源文件的扩展名（只用于识别「写入什么文件」，不参与评分）。 */
const FILE_EXTENSIONS = [
  'mjs', 'cjs', 'js', 'jsx', 'ts', 'tsx', 'json', 'md', 'css', 'scss', 'less',
  'html', 'vue', 'py', 'go', 'rs', 'java', 'kt', 'rb', 'php', 'sh', 'bat', 'ps1',
  'yml', 'yaml', 'toml', 'sql', 'txt', 'xml',
]

/**
 * 文件 token 正则：带目录的路径优先（xx/yy.mjs），也接受裸文件名（a.mjs）。
 *
 * 用「左路径、右裸名」的单正则而不是两个正则分别扫，是为了避免
 * lib/a.mjs 同时命中两条规则而被算成两个文件。
 *
 * ── A-02（P1）二次方回溯封堵：分支 1 加「起点唯一」前导断言 ──
 *
 * 旧写法分支 1 是 `(?:[\w.@~$-]+[\/])+[\w.@~$-]+\.[ext]`：嵌套量词
 * `(X+/)+X+` 让每个字符位置都成为候选起点，且每个起点都要把整段 run
 * 回溯一遍 —— 单 token / 目录树 / base64 这类「无分隔长 run」是 O(n²)。
 * 实测（20KB，MAX_TASK 上限）旧写法 162–490ms，叠加 scoreTask 内部三处
 * 重复扫描（maskMentions / extractUnits / analyzeTask）即得 R3 实测的
 * 86.6s / R2 实测的 46.9s 量级。
 *
 * 修法不是改语义，而是把「候选起点」从「每个字符」收敛为「每个 run 起点」：
 *   `(?:(?<![\w.@~$/-])|(?<=(?<![\w.@~$-])/))`
 * 两个 lookbehind 都是零宽，匹配到的**文本与 index 逐字不变**（49 条语料
 * 含 URL / 盘符 / 反斜杠 / 混排 / 中文紧邻 / 纯斜杠 全部等价，见
 * 35-修复批次1/W2/probes/w2-regex-final3.mjs），只是把尝试次数从 O(n) 个
 * 起点降为 O(1) 个起点，总代价回到 O(n)。
 *
 * 为什么第二个分支要带 `/` 那个条件：POSIX 绝对路径 `/abs/x.mjs` 与 URL
 * 内路径 `https://host/a.mjs` 的 token 起点紧跟在 `/` 之后，而 `/` 本身
 * 属于分支 1 的 run 字符集 —— 只写 `(?<![\w.@~$/-])` 会把这两类整体丢掉
 * （实测：URL 与 `/abs/path/x.mjs` 提取为空）。补上「紧跟在 run 边界的 / 后」
 * 即恢复原语义。注意该 lookbehind 集合**不含反斜杠**：反斜杠在分支 1 里是
 * run 终止符而非 run 内字符，含进去会让 `lib\a/b.mjs` 由「命中 a/b.mjs」
 * 变成「不命中」。
 *
 * 复杂度回归断言：[62] 节 16KB 单 token scoreTask < 100ms（修前 ~250ms 必红）。
 */
const FILE_TOKEN_RE = new RegExp(
  '(?:(?<![\\w.@~$/-])|(?<=(?<![\\w.@~$-])/))'
    + '(?:[A-Za-z]:)?(?:[\\w.@~$-]+[\\/])+[\\w.@~$-]+\\.(?:'
    + FILE_EXTENSIONS.join('|')
    + ')\\b|(?<![\\w./\\\\-])[A-Za-z_][\\w.@~$-]*\\.(?:'
    + FILE_EXTENSIONS.join('|')
    + ')\\b',
  'gi',
)

/**
 * 目录 token 正则：只匹配**以 / 结尾且后面是分隔符**的纯目录（如「docs/」）。
 * 不能匹配 lib/a.mjs 里的「lib/」—— 否则每个文件都会多算一个目录。
 */
const DIR_TOKEN_RE = /(?<![\w./\\-])(?:[\w.@~$-]+\/)+(?=\s|[、，,；;。+）)]|$)/g

/** 并列子句里出现这些动作词，才认为「、」分隔的是子句而不是并列名词。 */
const ACTION_PATTERN = /(修改|更新|新增|删除|修复|实现|编写|补充|补写|改写|添加|增加|移除|重构|审查|审核|检查|分析|测试|设计|迁移|重命名|替换|格式化|整理|优化|评估|调研|扫描|验证|完善|调整|创建|生成|拆分|合并|安装|配置|部署|运行|执行|核对|改|写|做|跑|查)/

/** 统一文件路径写法：反斜杠转正斜杠、去掉开头的 ./，按首次出现去重。 */
function filePathsOf(text) {
  const seen = new Set()
  const files = []
  const push = (value) => {
    const normalized = String(value).replace(/\\/g, '/').replace(/^\.\//, '')
    const key = normalized.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    files.push(normalized)
  }
  FILE_TOKEN_RE.lastIndex = 0
  for (const match of String(text).matchAll(FILE_TOKEN_RE)) push(match[0])
  // 目录也是写入范围（如「重写 README.md + docs/」里的 docs/）。
  DIR_TOKEN_RE.lastIndex = 0
  for (const match of String(text).matchAll(DIR_TOKEN_RE)) push(match[0])
  return files
}

// ═══════════════════════════════════════════════════════════════
// 提及掩码 + 模态判定（2026-11-23，X1：结构优先决策）
// ═══════════════════════════════════════════════════════════════
//
// 旧决策层的致命缺陷：把「提及」当「指令」。
//   「P1-B 串行同义词补全」里的「串行」是 bug 名称的一部分，不是让用户串行执行；
//   「不要按顺序」里的「按顺序」被否定，语义恰恰是要求并发。
// 因此所有关键词判定都必须先做 maskMentions（区分提及与指令），再做否定窗口。

/** 名词化后缀：关键词紧跟这些后缀时是术语（串行同义词 / 串行化 / 并行模式），不是指令。 */
const NOMINAL_SUFFIXES = ['同义词', '表', '模式', '化', '框', '档', '级']

/** 否定词表（X1 规格）：出现于关键词前 6 个字符内即视为否定。 */
const NEGATION_WORDS = [
  '不要', '别', '不用', '无需', '不必', '禁止', '避免', '勿', '不准', '不能', '不该',
  '不需要', '没必要',
  // F13（P3）：补英文否定词，避免英文任务「do not fan out」被读成显式并发。
  // 只收不会误伤中文的常见英文多字母形式；窗口仍为关键词前 6 字符。
  // 刻意不收裸 'no'：它会命中 「node」「notebook」等英文词片段，误把中文任务读成否定。
  'not', 'never', 'without', "don't", 'cannot',
]

/**
 * 串行同义词（X1 规格补全）。
 *
 * 注意：这份词表只服务**模态判定**，不改 scoreTask 的四维评分表 ——
 * 后者是 docs/FACTS-CONTRACT.md 冻结的历史契约，改它会破坏 72 份 golden。
 */
const MODALITY_SERIAL_WORDS = [
  '串行', '按顺序', '依次', '依次处理', '依次进行', '逐个来', '一个一个', '一次一个',
  '按先后顺序', '先后顺序', '顺序处理', '顺序执行', '一个接一个', '一个挨一个',
  '挨个', '逐个', '逐一', '排队', '排好队', '逐步执行',
  'sequentially', 'serially', 'one at a time', 'one by one', 'one-by-one',
  'in order', 'in sequence', 'step by step',
]

/** 并发/并行词（X1 规格）：非否定命中即「显式并发要求」。 */
const MODALITY_PARALLEL_WORDS = [
  '并发', '并行', '并行处理', '同时', '一起', '批量', '扇出',
  'concurrently', 'in parallel', 'parallel', 'fan out', 'batch',
]

/** 反引号用字符码构造，避免本段源码被反引号包裹时的转义歧义。 */
const BACKTICK = String.fromCharCode(96)

/** 找到 word 在 text 里的全部出现下标（ASCII 走词边界，中文走子串）。 */
function occurrenceIndexes(text, word) {
  const indexes = []
  if (word === '') return indexes
  if (ASCII_WORD.test(word)) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp('(?<![a-z0-9])' + escaped + '(?![a-z0-9])', 'gi')
    for (const match of String(text).matchAll(re)) indexes.push(match.index)
    return indexes
  }
  const lower = String(text).toLowerCase()
  const needle = String(word).toLowerCase()
  let from = 0
  while (from <= lower.length) {
    const index = lower.indexOf(needle, from)
    if (index < 0) break
    indexes.push(index)
    from = index + needle.length
  }
  return indexes
}

/**
 * 把「提及」区间替换成等长占位符，保持下标不变。
 *
 * 识别四类提及（X1 规格）：
 *   1. 反引号代码段；
 *   2. 引号段（「」『』""“”）；
 *   3. 文件名 / 路径 / 目录；
 *   4. 关键词 + 名词化后缀（串行同义词 / 串行化 / 串行模式 …）。
 *
 * @param {string} task 任务描述原文
 * @returns {{masked: string, spans: Array<{start: number, end: number, kind: string, text: string}>}}
 */
export function maskMentions(task) {
  const text = String(task ?? '')
  const spans = []
  const add = (start, end, kind) => {
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) spans.push({ start, end, kind })
  }

  const codePattern = new RegExp(BACKTICK + '[^' + BACKTICK + ']*' + BACKTICK, 'g')
  for (const match of text.matchAll(codePattern)) add(match.index, match.index + match[0].length, 'code')
  for (const match of text.matchAll(/「[^」]*」|『[^』]*』|"[^"\n]*"|“[^”]*”/g)) {
    add(match.index, match.index + match[0].length, 'quote')
  }
  FILE_TOKEN_RE.lastIndex = 0
  for (const match of text.matchAll(FILE_TOKEN_RE)) add(match.index, match.index + match[0].length, 'file')
  DIR_TOKEN_RE.lastIndex = 0
  for (const match of text.matchAll(DIR_TOKEN_RE)) add(match.index, match.index + match[0].length, 'directory')

  // 术语复合词：只掩掉关键词本身 + 后缀，不掩整句（串行处理这 5 个文件仍是指令）。
  for (const word of [...MODALITY_SERIAL_WORDS, ...MODALITY_PARALLEL_WORDS]) {
    for (const index of occurrenceIndexes(text, word)) {
      const tail = text.slice(index + word.length)
      for (const suffix of NOMINAL_SUFFIXES) {
        if (tail.startsWith(suffix)) {
          add(index, index + word.length + suffix.length, 'term')
          break
        }
      }
    }
  }

  spans.sort((left, right) => left.start - right.start || left.end - right.end)
  const merged = []
  for (const span of spans) {
    const last = merged[merged.length - 1]
    if (last !== undefined && span.start <= last.end) {
      last.end = Math.max(last.end, span.end)
      continue
    }
    merged.push({ start: span.start, end: span.end, kind: span.kind })
  }

  let masked = ''
  let cursor = 0
  for (const span of merged) {
    masked += text.slice(cursor, span.start) + '\u0000'.repeat(span.end - span.start)
    cursor = span.end
  }
  masked += text.slice(cursor)

  return {
    masked,
    spans: merged.map((span) => ({ ...span, text: text.slice(span.start, span.end) })),
  }
}

/** 关键词是否处于否定窗口：检查它前 6 个字符内有没有否定词。 */
function isNegatedAt(text, index) {
  // 只看同一个子句内的前 6 个字符：逗号/分号/句号/顿号是子句边界，
  // 「不要并发，按顺序处理」里的「不要」不能跨越逗号去否定「按顺序」。
  const raw = String(text).slice(Math.max(0, index - 6), index)
  const boundary = raw.search(/[，,。；;、\n\r][^，,。；;、\n\r]*$/)
  const window = raw.slice(boundary < 0 ? 0 : boundary + 1).toLowerCase()
  return NEGATION_WORDS.some((word) => window.includes(word))
}

/** 从 masked 文本里解析用户显式要求的并发数（「4 路并发」/「并发 4 路」）。 */
function requestedConcurrencyOf(text) {
  for (const pattern of [/(\d{1,2})\s*路\s*(?:并发|并行)/, /(?:并发|并行)\s*(\d{1,2})\s*路/]) {
    const match = String(text).match(pattern)
    if (match !== null) {
      const value = Number.parseInt(match[1], 10)
      if (Number.isFinite(value) && value > 0) return value
    }
  }
  return undefined
}

/**
 * 从 masked 文本里解析用户的**并发上限**（F4，P2）：只收紧、不抬高。
 *
 * 与 requestedConcurrencyOf 是两种语义，绝不共用同一提取模式：
 *   · 「4 路并发 / 并发 4 路」= 显式**要求** 4 路（requestedConcurrency）；
 *   · 「不要超过 4 路 / 最多 4 路 / 不超过 4 路 / 至多 4 路 / 上限 4 路 / 4 路以内」= **上限**。
 * 旧实现只认前两种语序，用户写明的资源上限被静默忽略，模型按 8 路派发。
 *
 * @param {string} text
 * @returns {number|undefined}
 */
function concurrencyLimitOf(text) {
  const patterns = [
    /(?:不要|别|不能)?超过\s*(\d{1,2})\s*路/,
    /(?:最多|至多|上限)\s*(\d{1,2})\s*路/,
    /(\d{1,2})\s*路\s*(?:以内|以下)/,
    /(?:at most|no more than|up to)\s*(\d{1,2})\s*(?:concurrent|parallel|ways|lanes|路)/i,
  ]
  for (const pattern of patterns) {
    const match = String(text).match(pattern)
    if (match !== null) {
      const value = Number.parseInt(match[1], 10)
      if (Number.isFinite(value) && value > 0) return value
    }
  }
  return undefined
}

/**
 * 模态判定：在 masked 文本上区分「指令 / 提及 / 否定」。
 *
 * @param {string} task
 * @returns {{
 *   masked: string,
 *   spans: Array<{start: number, end: number, kind: string, text: string}>,
 *   explicitSerial: boolean,
 *   antiSerial: boolean,
 *   antiConcurrent: boolean,
 *   explicitParallel: boolean,
 *   contradiction: boolean,
 *   hasSignal: boolean,
 *   serialHits: string[],
 *   parallelHits: string[],
 *   antiSerialHits: string[],
 *   antiConcurrentHits: string[],
 *   requestedConcurrency?: number,
 * }}
 */
export function analyzeModality(task) {
  const text = String(task ?? '')
  const { masked, spans } = maskMentions(text)
  const collect = (words) => {
    const occurrences = []
    for (const word of words) {
      for (const index of occurrenceIndexes(masked, word)) {
        occurrences.push({ word, index, negated: isNegatedAt(masked, index) })
      }
    }
    return occurrences
  }
  const serialOccurrences = collect(MODALITY_SERIAL_WORDS)
  const parallelOccurrences = collect(MODALITY_PARALLEL_WORDS)
  const values = (occurrences, negated) => [...new Set(
    occurrences.filter((item) => item.negated === negated).map((item) => item.word),
  )]

  const explicitSerial = serialOccurrences.some((item) => !item.negated)
  const antiSerial = serialOccurrences.some((item) => item.negated)
  const explicitParallel = parallelOccurrences.some((item) => !item.negated)
  const antiConcurrent = parallelOccurrences.some((item) => item.negated)
  const requestedConcurrency = requestedConcurrencyOf(masked)
  const concurrencyLimit = concurrencyLimitOf(masked)

  return {
    masked,
    spans,
    explicitSerial,
    antiSerial,
    antiConcurrent,
    explicitParallel,
    contradiction: explicitSerial && explicitParallel,
    hasSignal: explicitSerial || antiSerial || antiConcurrent || explicitParallel,
    serialHits: values(serialOccurrences, false),
    parallelHits: values(parallelOccurrences, false),
    antiSerialHits: values(serialOccurrences, true),
    antiConcurrentHits: values(parallelOccurrences, true),
    requestedConcurrency,
    concurrencyLimit,
  }
}

/** 清掉子句首尾的分隔标点，保留正文。 */
function cleanUnitText(value) {
  return String(value)
    .replace(/^[\s:：,，、.。;；-]+/, '')
    .replace(/[\s;；。]+$/, '')
    .trim()
}

/**
 * 找出描述里的并列编号标记：①②③ / 1. 2. 3. / Lane A/B/C。
 * @param {string} text
 * @returns {Array<{index: number, end: number, label: string, kind: string}>}
 */
function findEnumerationMarkers(text) {
  const markers = []

  for (const match of text.matchAll(/[\u2460-\u2473]/g)) {
    markers.push({
      index: match.index,
      end: match.index + match[0].length,
      label: match[0],
      kind: 'circled',
    })
  }

  // 数字编号：允许「1. / 2、/ 3）」；排除小数（1.5 的「1.」后面是数字）。
  for (const match of text.matchAll(/(?:^|[\s；;。\n])\s*(\d{1,2})\s*[.、)）]\s*(?=[^\d\s])/g)) {
    const numberIndex = match[0].indexOf(match[1])
    markers.push({
      index: match.index + numberIndex,
      end: match.index + match[0].length,
      label: match[1],
      kind: 'number',
    })
  }

  // Lane A / lane B / LANE C
  for (const match of text.matchAll(/(?:^|[\s；;。，,：:（(])([Ll][Aa][Nn][Ee])\s*([A-Za-z])\b/g)) {
    const laneIndex = match[0].search(/[Ll]ane/)
    markers.push({
      index: match.index + laneIndex,
      end: match.index + match[0].length,
      label: 'Lane ' + match[2].toUpperCase(),
      kind: 'lane',
    })
  }

  markers.sort((left, right) => left.index - right.index)
  const deduped = []
  for (const marker of markers) {
    const last = deduped[deduped.length - 1]
    if (last !== undefined && marker.index < last.end) continue
    deduped.push(marker)
  }
  return deduped
}

/** 按标记把原文切成子句；标记前的引导语（如「分三条 lane：」）不计入单元。 */
function unitsFromMarkers(text, markers) {
  const units = []
  for (let index = 0; index < markers.length; index += 1) {
    const start = markers[index].end
    const end = index + 1 < markers.length ? markers[index + 1].index : text.length
    const unitText = cleanUnitText(text.slice(start, end))
    if (unitText === '') continue
    units.push({
      label: markers[index].label,
      text: unitText,
      files: filePathsOf(unitText),
      synthetic: false,
    })
  }
  return units
}

/** 按分隔符切子句（分号 / 换行）。 */
function splitBySeparator(text, separator) {
  return text.split(separator).map(cleanUnitText).filter((part) => part.length >= 2)
}

/**
 * 按顿号切并列子句。只在**每个片段都有动作词**时才切：
 *   「修改 lib/a.mjs、更新 lib/b.mjs、补充文档」→ 3 个子句
 *   「修改 lib/a.mjs、lib/b.mjs、lib/c.mjs」  → 1 个单元（3 个文件）
 */
function splitByDunhao(text) {
  const parts = text.split('、').map(cleanUnitText).filter((part) => part.length >= 2)
  if (parts.length < 2) return []
  if (!parts.every((part) => ACTION_PATTERN.test(part))) return []
  return parts
}

/** 紧凑编号：「①②③ 分别修改 a、b、c」或「Lane A/B/C 分别…」——标记挨在一起，正文在最后。 */
function unitsFromCompactMarkers(text, markers) {
  if (markers.length < 2) return []
  const first = markers[0]
  const clustered = markers.every((marker) => marker.index <= first.index + 40)
  if (!clustered) return []
  let tail = text.slice(markers[markers.length - 1].end)
    .replace(/^[\s：:，,。;；-]+/, '')
    .replace(/^(分别|各自|逐一|依次)\s*/, '')
  const parts = tail.split(/\s*[、,，;；]\s*/).map(cleanUnitText).filter((part) => part.length >= 2)
  if (parts.length < markers.length) return []
  const firstFile = filePathsOf(parts[0])[0]
  const prefix = firstFile === undefined
    ? ''
    : cleanUnitText(parts[0].slice(0, parts[0].indexOf(firstFile)))
  return markers.map((marker, index) => {
    let part = parts[index]
    if (index > 0 && prefix !== '' && !ACTION_PATTERN.test(part)) {
      part = prefix + (/[\u4e00-\u9fa5]$/.test(prefix) ? ' ' : '') + part
    }
    return { label: marker.label, text: part, files: filePathsOf(part), synthetic: false }
  })
}

/** 紧凑 lane 写法：「Lane A/B/C 分别修改…」。 */
function findCompactLaneMarkers(text) {
  const match = text.match(/(?:^|[\s；;。，,：:（(])[Ll]ane\s+([A-Za-z](?:\s*\/\s*[A-Za-z])+)/)
  if (match === null) return []
  const labels = match[1].split('/').map((label) => label.trim().toUpperCase()).filter((label) => label !== '')
  if (labels.length < 2) return []
  return labels.map((label) => ({
    index: match.index,
    end: match.index + match[0].length,
    label: 'Lane ' + label,
    kind: 'lane',
  }))
}

/**
 * 从任务描述里解析可独立执行的单元（只做结构解析，不做评分）。
 *
 * 【W3-F-17 导出契约】本函数是**诊断 / 测试探针的只读入口**（生产链路只经
 * analyzeTask 内部调用，无其它模块 import）。保留导出是为了让测试能直接对拍
 * 「拆解规则」而不必构造完整评分；它不是公共 API，改动不承诺向后兼容。
 *
 * @param {string} task
 * @returns {{
 *   units: Array<{label: string, text: string, files: string[], synthetic: boolean}>,
 *   splitter: 'circled'|'number'|'lane'|'mixed'|'semicolon'|'newline'|'dunhao'|'single'|'empty',
 *   markers: Array<{index: number, end: number, label: string, kind: string}>,
 * }}
 */
export function extractUnits(task) {
  const text = String(task ?? '').trim()
  if (text === '') return { units: [], splitter: 'empty', markers: [] }

  const markers = findEnumerationMarkers(text)
  if (markers.length >= 2) {
    const units = unitsFromMarkers(text, markers)
    if (units.length >= 2) {
      const kinds = new Set(markers.map((marker) => marker.kind))
      const splitter = kinds.size === 1 ? [...kinds][0] : 'mixed'
      return { units, splitter, markers }
    }
    // 「①②③ 分别改 a、b、c」：标记挤在开头，正文在最后 —— 按标记数量配对后面的并列项。
    const compactUnits = unitsFromCompactMarkers(text, markers)
    if (compactUnits.length >= 2) {
      const kinds = new Set(markers.map((marker) => marker.kind))
      return { units: compactUnits, splitter: kinds.size === 1 ? [...kinds][0] : 'mixed', markers }
    }
  }

  // 「Lane A/B/C 分别改 a、b、c」：紧凑 lane 写法，先展开成三个标记再配对。
  const compactLaneMarkers = findCompactLaneMarkers(text)
  if (compactLaneMarkers.length >= 2) {
    const compactUnits = unitsFromCompactMarkers(text, compactLaneMarkers)
    if (compactUnits.length >= 2) {
      return { units: compactUnits, splitter: 'lane', markers: compactLaneMarkers }
    }
  }

  for (const [separator, splitter] of [[/[；;]+/, 'semicolon'], [/[\n\r]+/, 'newline']]) {
    const parts = splitBySeparator(text, separator)
    if (parts.length >= 2) {
      return {
        units: parts.map((part) => ({
          label: '',
          text: part,
          files: filePathsOf(part),
          synthetic: false,
        })),
        splitter,
        markers: [],
      }
    }
  }

  const dunhaoParts = splitByDunhao(text)
  if (dunhaoParts.length >= 2) {
    return {
      units: dunhaoParts.map((part) => ({
        label: '',
        text: part,
        files: filePathsOf(part),
        synthetic: false,
      })),
      splitter: 'dunhao',
      markers: [],
    }
  }

  return {
    units: [{ label: '', text, files: filePathsOf(text), synthetic: true }],
    splitter: 'single',
    markers: [],
  }
}

/**
 * 只读 / 审计型动作词（NEW-3）：这类工位**不写文件**，引用同一源文件不构成写冲突。
 *
 * 判据顺序（保守：宁可贵误解成写）：
 *   1. 出现显式只读限定（只读 / 不要写 / 不改文件 …）→ 只读；
 *   2. 出现任何写动作词 → 写入（不是只读）；
 *   3. 只出现读类动作词（审计 / 审查 / 检查 / 分析 / 扫描 / 评估 / 核对 …）→ 只读；
 *   4. 都没有 → undefined（未知，按写入处理）。
 * @param {string} text 单元原文
 * @returns {boolean} true = 只读单元
 */
function isReadOnlyUnitOf(text) {
  const value = String(text ?? '')
  if (value === '') return false
  if (/(只读|不要写|不许写|不写文件|不改文件|不修改|不落盘|无写入|不要修改|只审不写)/.test(value)) return true
  if (/(修改|更新|新增|删除|修复|实现|编写|补充|补写|改写|添加|增加|移除|重构|迁移|重命名|替换|格式化|整理|优化|完善|调整|创建|生成|拆分|合并|安装|配置|部署|改|写|做|跑)/.test(value)) return false
  return /(审计|审查|审核|检查|分析|调研|扫描|评估|核对|阅读|查看|盘点|review|audit)/i.test(value)
}

/**
 * 结构分析结果（供报告与测试消费）。
 *
 * unitCount 与 fileCount 是**两个不同概念**：
 *   · unitCount：可独立派发的单元数（明确列出的子项优先；其次数量词）
 *   · fileCount：描述里显式出现的不同文件路径数（没有路径时退回「N 个文件」的数量）
 * 三个 lane 各改一个文件是 3 / 3；两个 lane 写同一文件是 2 / 1。
 *
 * @param {string} task
 * @returns {{
 *   task: string,
 *   units: Array<{label: string, text: string, files: string[], synthetic: boolean}>,
 *   files: string[],
 *   unitCount: number,
 *   fileCount: number,
 *   conflicts: Array<{file: string, unitIndexes: number[]}>,
 *   splitter: string,
 *   markers: string[],
 *   scale: {count: number, evidence: string[]},
 * }}
 */
export function analyzeTask(task) {
  const text = String(task ?? '').trim()
  const parsed = extractUnits(text)
  const scale = estimateScale(text)
  const explicit = parsed.units.filter((unit) => !unit.synthetic)

  const unitCount = explicit.length >= 2
    ? explicit.length
    : (scale.count >= 2 ? scale.count : Math.max(1, parsed.units.length))

  const files = []
  for (const unit of parsed.units) {
    for (const file of unit.files) {
      if (!files.some((existing) => existing.toLowerCase() === file.toLowerCase())) files.push(file)
    }
  }

  // 「10 个文件」这类没有具体路径的描述：文件数取数量词，但不影响单元的文件归属。
  // 注意 estimateScale 对「10 个文件」会先命中「10 个」，所以这里直接在原文上
  // 匹配「数字 +（个/份）+ 文件」，不能只看 scale.evidence 的后缀。
  const declaredFileMatch = text.match(/(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(?:个|份|批)?\s*(?:文件|files?)/i)
  const declaredFileCount = declaredFileMatch === null
    ? 0
    : Math.ceil(Number.parseFloat(declaredFileMatch[1].replace(/,/g, '')))
  const fileCount = files.length > 0 ? files.length : declaredFileCount

  // ── NEW-3（P2）：只读审计工位不计入写冲突 ──
  //
  // 缺陷：评分器把「多个只读审计工位引用同一源文件」判成写冲突 → 推荐串行。
  // 本会话实测：7 个工位只读审计同一 client.js，报告写「①③ 改的是 client.js」并给 1 路。
  // 只读工位不写文件，文件重叠不构成写冲突（报告文件还各自互斥）。
  // 判定逐个单元做（isReadOnlyUnitOf），任务整体明确「只读」时全部单元按只读处理。
  // 保守方向：未知动作词仍按写入处理，宁可误报冲突也不放过真实写冲突。
  const taskReadOnly = /(只读|不要写|不写文件|不修改|不改文件|仅审计|仅审查)/.test(text)
  const readOnlyUnitIndexes = []
  const byFile = new Map()
  parsed.units.forEach((unit, unitIndex) => {
    if (taskReadOnly || isReadOnlyUnitOf(unit.text)) {
      readOnlyUnitIndexes.push(unitIndex)
      return
    }
    for (const file of unit.files) {
      const key = file.toLowerCase()
      if (!byFile.has(key)) byFile.set(key, { file, unitIndexes: [] })
      byFile.get(key).unitIndexes.push(unitIndex)
    }
  })
  const conflicts = [...byFile.values()]
    .filter((entry) => entry.unitIndexes.length >= 2)
    .map((entry) => ({ file: entry.file, unitIndexes: entry.unitIndexes.slice() }))

  return {
    task: text,
    units: parsed.units,
    files,
    unitCount,
    fileCount,
    conflicts,
    // NEW-3 附加字段（只增不减）：只读单元下标，供报告/测试核对「为何没有冲突」。
    readOnlyUnitIndexes: readOnlyUnitIndexes.slice(),
    taskReadOnly,
    splitter: parsed.splitter,
    markers: parsed.markers.map((marker) => marker.label),
    scale,
  }
}

/** 单个单元在报告里的显示名：① / ② / ③（超过 20 个用 21.）。 */
function unitLabel(index) {
  return CIRCLED_NUMBERS[index] ?? String(index + 1) + '.'
}

/**
 * A-22：按码点安全截断，绝不劈开 UTF-16 代理对（与 report.mjs / tools.mjs 的同名助手同语义）。
 *
 * 为什么不 import report.mjs 的：本模块是零依赖叶子（不 import 任何模块），
 * 反向静态导入 report.mjs 会形成循环依赖；report.mjs 已改为**静态** import 本模块
 * （见 report.mjs 顶部 A-17 段注释）。三处各留一份 3 行实现是既有结构
 * （report.mjs 的 truncateSafe / tools.mjs 的 truncateSafe），语义一致性由
 * 「推理段与附录同口径」断言（test.mjs [62]）钉死。
 */
function truncateSafe(value, max) {
  const chars = Array.from(String(value ?? ''))
  return chars.length > max ? chars.slice(0, max).join('') + '…' : chars.join('')
}

/** A-22：把任务原文压成单行，避免多行任务污染「任务：」行（F8 同款纪律）。 */
function oneLineText(value) {
  return String(value ?? '').replace(/\s*[\r\n]+\s*/g, ' ').trim()
}

/**
 * A-22（批次 2 残留）：单个文件名 / 路径的显示预算（码点）。
 *
 * 为什么必须给文件名单独设预算：文件名来自 analyzeTask 的 `unit.files`，其长度
 * 完全由**输入决定**。输入末尾是一个未终止的文件 token 时（如 `'a/'.repeat(10000)`
 * 共 20000 码点），整个 token 会被收进 `unit.files`，于是「写入 <files>」这一行
 * 原样回显 20000 码点 —— 报告放大 1.03×，工具输出里塞进模型刚传的原文。
 * 60 与「任务：」行同口径（report.mjs 的 buildConcurrencyReport「任务：」行 /
 * 本文件 truncateSafe 调用点一致 —— 两处都按 60 码点截断）。
 */
const FILE_LABEL_MAX = 60

/**
 * A-22（批次 2 残留）：列表里最多列出的文件名个数，其余折成「…等 N 个」。
 *
 * 取 3 的理由：真实任务里单个单元通常写 1–3 个文件（本仓 24 条冻结语料最多 3 个），
 * 3 已覆盖全部正常形态；超过 3 个时信息价值递减，而「…等 N 个」保住了总量。
 */
const FILE_LIST_SHOWN = 3

/**
 * A-22（批次 2 残留）：冲突单元标签最多列出 6 个，其余折成「…等 N 个」。
 *
 * 6 与「判据」里 `markers.slice(0, 6)` 的既有预算一致（同一处文案的两种证据）。
 */
const LABEL_LIST_SHOWN = 6

/**
 * A-22（批次 2 残留）：`unit.files` 在报告里的**有界**列表文案。
 *
 * 旧写法 `unit.files.join('、')` 无任何上界，是 A-22 残留的唯一根因。
 * 现口径（与立项文档「truncateSafe 或只列前 3 个 +「…等 N 个」」二选一兼容）：
 *   1. 每个文件名先截 `FILE_LABEL_MAX` 码点（单个超长路径不再撑满整行）；
 *   2. 最多列前 3 个，其余折成「…等 N 个」（N = 该单元的**全部**文件数）。
 * 文件数信息不丢：N 用的是 files.length，不是被截断后的数量。
 *
 * @param {string[]} files 单元写入的文件列表
 * @param {string} [fallback] 列表为空时的占位文案
 * @returns {string}
 */
function fileListText(files, fallback = '未指定') {
  const list = Array.isArray(files)
    ? files.filter((file) => typeof file === 'string' && file !== '')
    : []
  if (list.length === 0) return fallback
  const shown = list.slice(0, FILE_LIST_SHOWN).map((file) => truncateSafe(file, FILE_LABEL_MAX))
  return list.length > shown.length
    ? shown.join('、') + '…等 ' + list.length + ' 个'
    : shown.join('、')
}

/**
 * A-22（批次 2 残留）：单个文件名的显示名（冲突文件名走这里）。
 *
 * 与 fileListText 同一个预算：冲突文件名同样来自 `unit.files`，同样由输入决定
 * 长度；旧写法在「两个单元都写同一个 9000 码点长 token」时会让瓶颈/依据/串行/
 * 更多路/风险/判据六行各回显一次，放大到 4.04×。
 */
function fileLabelOf(file) {
  return truncateSafe(file, FILE_LABEL_MAX)
}

/**
 * A-22（批次 2 残留）：单元标签列表的有界写法（①②③… 折成「…等 N 个」）。
 *
 * 触发面：`analysis.conflicts[i].unitIndexes` 的长度由输入决定（200 个子项同写
 * 一个文件时是 200 个标签），而标签会同时进「瓶颈」「依据」「串行」「更多路」
 * 「风险」五行 —— 无上界时同一条长输入被回显五次。
 *
 * @param {string[]} labels
 * @returns {string}
 */
function labelListText(labels) {
  const list = Array.isArray(labels) ? labels.filter((label) => typeof label === 'string' && label !== '') : []
  if (list.length === 0) return ''
  const shown = list.slice(0, LABEL_LIST_SHOWN)
  return list.length > shown.length
    ? shown.join('、') + '…等 ' + list.length + ' 个'
    : shown.join('、')
}

/** 原文引用：压缩空白并截断，保证「判据」引用的是描述原话而不是关键词名。 */
function quoteOf(value, maxLength = 32) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  return text.length > maxLength ? text.slice(0, maxLength - 1) + '…' : text
}

/** 按句号 / 分号 / 换行切子句，返回带序号的子句区间。 */
function clauseSpansOf(text) {
  const clauses = []
  for (const match of String(text).matchAll(/[^。；;\n\r]+/g)) {
    const raw = match[0]
    const leading = raw.search(/\S/)
    if (leading < 0) continue
    const start = match.index + leading
    const end = match.index + raw.replace(/\s+$/, '').length
    if (end <= start) continue
    clauses.push({ start, end, text: text.slice(start, end) })
  }
  return clauses
}

/**
 * 引用命中词所在的**完整子句**，并给出子句序号（X1：不再截片段残句）。
 *
 * 例：旧实现引「+ P1-B 串行同义词补全，改 test.」；新实现引
 * 「第 1 句「修复 … P1-B 串行同义词补全」」——用户能核对判据来自哪一句。
 */
export function hitQuote(task, hits) {
  const text = String(task ?? '')
  if (!Array.isArray(hits) || hits.length === 0) return ''
  const clauses = clauseSpansOf(text)
  const { spans: mentions } = maskMentions(text)
  const lower = text.toLowerCase()
  for (const hit of hits) {
    const needle = String(hit).toLowerCase()
    if (needle === '') continue
    let from = 0
    while (from <= lower.length) {
      const index = lower.indexOf(needle, from)
      if (index < 0) break
      const mentioned = mentions.some((span) => index >= span.start && index < span.end)
      if (!mentioned) {
        const clauseIndex = clauses.findIndex((clause) => index >= clause.start && index < clause.end)
        if (clauseIndex >= 0) {
          return '第' + (clauseIndex + 1) + '句「' + quoteOf(clauses[clauseIndex].text, 60) + '」'
        }
      }
      from = index + Math.max(1, needle.length)
    }
  }
  return ''
}

/** 档位 → 中文（与 messages.mjs 的 labelOf 同语义，但本模块不 import 渲染层）。 */
function levelText(level) {
  if (level === 'high') return '高'
  if (level === 'medium') return '中'
  if (level === 'low') return '低'
  return '—'
}

/** 置信度 → 报告口径（medium 显示 mid，与规格 low|mid|high 一致）。 */
function confidenceText(confidence) {
  if (confidence === 'high') return 'high'
  if (confidence === 'medium') return 'mid'
  return 'low'
}

/** 「串行 / 并行 / 更多路」文案里的加速比。 */
function gainTextOf(verdict, mode, unitCount, concurrency) {
  if (typeof verdict?.efficiencyGain === 'number' && Number.isFinite(verdict.efficiencyGain)) {
    return verdict.efficiencyGain.toFixed(1)
  }
  if (mode === 'parallel') return Math.min(unitCount, concurrency).toFixed(1)
  return '1.0'
}

/**
 * 与 decide() 的 deepCap 同值（推理段与 reasoningPlanOf 共用）——直接复用单点实现
 * deepCapFor()，本函数只做 dimensions → level 的解包，不再自带第二份公式（F12）。
 */
function deepCapOf(dimensions) {
  return deepCapFor(dimensions.deep.level)
}

/** 取评分结果：调用方已算好则复用，否则按任务原文现算。 */
function resolveScored(taskText, scored) {
  return scored !== undefined && scored !== null
    && scored.dimensions !== undefined && scored.verdict !== undefined
    ? scored
    : scoreTask(taskText)
}

/** 评分器的 serial 命中是否全部落在「提及」区间里（术语/文件名/引号）。 */
function serialHitsMentionedOf(analysis, dimensions, modality) {
  return dimensions.serial.hits.length > 0 && modality.spans.length > 0
    && dimensions.serial.hits.every((hit) => {
      const index = analysis.task.toLowerCase().indexOf(String(hit).toLowerCase())
      return index >= 0 && modality.spans.some((span) => index >= span.start && index < span.end)
    })
}

/**
 * 结构推理的**唯一判定点**：mode / concurrency。
 *
 * buildReasoningReport（渲染推理段）与 reasoningPlanOf（供报告层对齐附录）都调用本函数，
 * 避免「渲染说串行、附录比对说并行」这类双份逻辑漂移。
 *
 * @param {ReturnType<typeof analyzeTask>} analysis
 * @param {object} dimensions
 * @param {object} verdict
 * @param {ReturnType<typeof analyzeModality>} [modalityInput] 已算好的模态（可选，复用）
 * @returns {{mode: 'parallel'|'serial'|'single', concurrency: number, reason: string, modality: object}}
 */
function computeReasoningPlan(analysis, dimensions, verdict, modalityInput) {
  const modality = modalityInput ?? analyzeModality(analysis.task)
  const explicitUnits = analysis.units.filter((unit) => !unit.synthetic)
  const unitCount = Math.max(1, analysis.unitCount)
  const hasConflict = analysis.conflicts.length > 0
  const hasDependency = dimensions.dependent.level === 'high' || dimensions.dependent.level === 'medium'
  // 「串行」只在术语里出现（如 P1-B 串行同义词补全）→ 评分器的串行结论是误读提及，
  // 不能当作真实约束继承下来。
  const serialHitsMentioned = serialHitsMentionedOf(analysis, dimensions, modality)

  // 决策顺序（X1，结构优先 + 模态修正）：
  //   1. 显式串行约束（非提及、非否定）→ serial
  //   2. 写冲突 / 依赖链（结构性约束）→ serial
  //   3. 显式反并发（不要并发/不要并行）→ serial
  //   4. 显式反串行（不要串行/不要按顺序）→ parallel
  //   5. 显式并发要求（N 路并发/并发/并行/同时）且结构单元 >= 2 → parallel
  //   6. 结构：单元 >= 2 且无冲突无依赖 → parallel（n <= 4）
  //   7. 否则 single
  //
  // 关键词只在 1/3/4/5 做「显式约束修正」，绝不否决结构本身。
  let mode
  let reason
  if (modality.explicitSerial) {
    mode = 'serial'
    reason = 'explicitSerial'
  } else if (hasConflict) {
    mode = 'serial'
    reason = 'conflict'
  } else if (hasDependency) {
    // ── Issue#3（2026-12-04）：依赖维度 vs 显式并发 → 信号对账，不静默否决 ──
    //
    // 缺陷（X1 顺序规则2在规则5之前）：「读取审查，然后并发多个 agent」这类两段式
    // 指令里，「然后」是阶段连接词不是子任务依赖。评分器把它读成依赖维度命中，
    // 再吞掉用户的显式并发要求 —— 报告只剩一个串行结论，冲突信息对用户不可见。
    //
    // 中间路线（用户拍板）：结构推断保留（mode 仍 serial，兼容全部下游断言），
    // 但 reason 换新码 dependencyConflict，conflictingSignals 随 plan 带出，
    // 由 buildStructureVerdict 落成新事实码 mode.serial.dependentConflict，
    // 渲染层把两边信号都摆出来 —— 评分器不再以隐藏优先级替用户裁决。
    // 裁决权仍在计划正文（NEW-1）：本建议不作授权。
    const parallelIntent = (modality.explicitParallel && !modality.explicitSerial)
      || modality.antiSerial
    if (parallelIntent) {
      mode = 'serial'
      reason = 'dependencyConflict'
    } else {
      mode = 'serial'
      reason = 'dependency'
    }
  } else if (modality.antiConcurrent) {
    mode = 'serial'
    reason = 'antiConcurrent'
  } else if (modality.antiSerial) {
    mode = 'parallel'
    reason = 'antiSerial'
  } else if (modality.explicitParallel && unitCount >= 2) {
    mode = 'parallel'
    reason = 'explicitParallel'
  } else if (unitCount >= 2
    && (explicitUnits.length >= 2 || modality.hasSignal || serialHitsMentioned || verdict.mode === 'parallel')) {
    mode = 'parallel'
    reason = 'structure'
  } else if (verdict.mode === 'serial' && !serialHitsMentioned) {
    // 结构不足以拆出第二路：沿用评分器的 serial（依赖 / 效率降级）结论。
    mode = 'serial'
    reason = 'score'
  } else {
    mode = 'single'
    reason = 'score'
  }
  if (mode === 'parallel' && unitCount <= 1) {
    mode = 'single'
    reason = 'singleUnit'
  }

  let concurrency = 1
  if (mode === 'parallel') {
    // ── 单元数夹取（P0：建议路数 ≤ 可拆单元数）──
    //
    // 缺陷：verdict.mode === 'parallel' 分支只做了 Math.max(2, verdict.concurrency)，
    // 没夹 unitCount、也没读 modality.requestedConcurrency —— 评分卡凭「8 个文件」
    // 的数量词给 8 路时，结构解析实际只有 2 个单元，报告却推荐 8 路（6 路空转）；
    // 用户显式写「2 路并发」也被数量词覆盖。修复后两条路径共用同一个夹取：
    // 结论 ≤ unitCount（结构上限）且 ≤ requestedConcurrency（显式要求，纯收紧），
    // 下限 2 由单元数门（unitCount <= 1 → single）保证。
    const requestedOfUser = modality.requestedConcurrency
    const requested = requestedOfUser === undefined ? unitCount : Math.min(unitCount, requestedOfUser)
    if (verdict.mode === 'parallel') {
      // 与旧评分卡附录保持同一数字：mode 相同时报告层会整段保留旧卡，
      // 若这里给出第二个数字，同一份报告会出现两个「建议 N 路」。
      // 旧数字同样必须 ≤ 结构单元数与显式要求，否则附录/正文与拆解段自相矛盾。
      concurrency = Math.max(2, Math.min(verdict.concurrency, unitCount, requested))
    } else {
      const cap = modality.explicitParallel ? MAX_CONCURRENCY : STRUCTURE_PARALLEL_CAP
      concurrency = Math.max(2, Math.min(unitCount, requested, cap, MAX_CONCURRENCY))
    }
    // ── F1（P1-2）：深度任务单批上限必须约束**结论本身**，不只约束文案 ──
    // 旧实现只在 verdict.mode === 'parallel' 分支继承 decide() 已压过的数字；
    // 显式并发 / 反串行 / 结构裁决走 else 分支时取 MAX_CONCURRENCY(8)，整体绕过 deepCap
    // →「不要串行，并发深度重构这 20 个模块」被判 8 路而 legacy 同任务判 4 路。
    // 现在与 decide() 共用 deepCapFor() 单点实现，两条路径同任务同结论。
    const deepCap = deepCapFor(dimensions.deep.level)
    concurrency = Math.max(2, Math.min(concurrency, deepCap))
    // ── F4（P2）：用户显式资源上限「不要超过 N 路 / 最多 N 路」──
    // 与「要求 N 路」（requestedConcurrency）语义不同：本项只能**收紧**，不能抬高。
    // 取 min(显式上限, 结构/deepCap 上限)；上限 <= 1 等价于要求串行。
    const limit = modality.concurrencyLimit
    if (Number.isFinite(limit)) {
      if (limit <= 1) {
        mode = 'serial'
        concurrency = 1
      } else {
        concurrency = Math.min(concurrency, limit)
      }
    }
  }
  return { mode, concurrency, reason, modality }
}

/**
 * 推理段最终会采用的 mode / 并发数（供报告层判断旧评分卡能否整段作附录）。
 *
 * 与 buildReasoningReport 内部判定共用 computeReasoningPlan，保证两处结论永不漂移。
 *
 * @param {string} task 任务描述原文
 * @param {{dimensions: object, verdict: object}} [scored] 可选：复用 scoreTask 的结果
 * @returns {{mode: 'parallel'|'serial'|'single', concurrency: number}}
 */
export function reasoningPlanOf(task, scored) {
  const taskText = String(task ?? '').trim()
  const analysis = analyzeTask(taskText)
  const { dimensions, verdict } = resolveScored(taskText, scored)
  const plan = computeReasoningPlan(analysis, dimensions, verdict)
  // 对外只暴露 mode / concurrency（reason / modality 是报告内部证据）。
  return { mode: plan.mode, concurrency: plan.concurrency }
}

/**
 * 与推理段（plan）**完全同 mode** 的完整 verdict（供确认卡 / 附录渲染）。
 *
 * 背景（F2/P1-3 + F3/P1-4）：确认卡（tools.mjs）按 verdict.mode 渲染，
 * 报告正文（report.mjs）按 plan.mode 渲染。当二者分叉时出现「卡说不派发、
 * 正文建议 2 路」。审计给出两条修法，本实现取 (b)：卡与正文统一按 plan.mode 渲染。
 * 本函数把 computeReasoningPlan 的最终 plan 通过 buildStructureVerdict(trustMode)
 * 展开成**完整且 mode 与 plan 一致**的 verdict（含 modelTier/efficiency/writeRisk/
 * confidence/concurrencyRange/facts），从而确认卡、正文 headline、附录三方同 mode。
 *
 * 与 reasoningPlanOf 同源（同一 computeReasoningPlan 计算），只多展开展示字段。
 *
 * @param {string} task 任务描述原文
 * @param {{dimensions: object, verdict: object}} [scored] 可选：复用 scoreTask 的结果
 * @returns {object} 完整 verdict（mode/concurrency 与 plan 完全一致）
 */
export function planVerdictOf(task, scored) {
  const taskText = String(task ?? '').trim()
  const analysis = analyzeTask(taskText)
  const { dimensions, verdict } = resolveScored(taskText, scored)
  const modality = analyzeModality(taskText)
  const plan = computeReasoningPlan(analysis, dimensions, verdict, modality)
  return buildStructureVerdict(plan, dimensions, analysis, modality, { trustMode: true })
}

/**
 * W3-F-02（P1）：按**最终并发数**重算 verdict 的全部派生字段。
 *
 * 缺陷：偏好覆盖（或用户改选路数）后，旧实现只覆写 concurrency / concurrencyRange，
 * batches / efficiencyGain / facts 仍是旧 verdict 的值 —— 卡片同屏出现「3 路」与
 * 「8 路同跑，约快 5 倍」「要分 2 批」（10 件按 3 路应为 4 批），报告出现
 * 「建议 3 路」+「共需 2 批（每批 3 路）」的自相矛盾。
 *
 * 本函数是「同一最终 verdict」的唯一重建点（数字单一真相源）：
 *   · concurrency = 最终路数（夹到 ≥2；调用方保证 mode === 'parallel'）；
 *   · batches = ceil(subtasks / concurrency)（无数量词时保持 1）；
 *   · efficiency / efficiencyGain 用 efficiencyOf 同一公式按新路数复算；
 *   · facts 按新路数重排：效率类事实重建、deepCap/rangeFloorLow 等带数字的旧事实移除后
 *     按新值重推（fact code 集合仍是契约 36 条，不新增码）。
 * 不改变 mode / modelTier / writeRisk / confidence 与机制类事实。
 *
 * @param {object} verdict 现有完整 verdict（mode 必须为 parallel）
 * @param {object} dimensions 四维评分
 * @param {number} concurrency 最终并发路数
 * @param {number} [subtasksOverride] 有效子任务数（显式单元任务 scale.count 为 0 时，
 *   调用方传 analyzeTask().unitCount —— 与 buildStructureVerdict 的 subtasks 口径一致）
 * @returns {object} 新 verdict（形状与 decide() 完全一致）
 */
export function verdictForConcurrency(verdict, dimensions, concurrency, subtasksOverride) {
  const base = verdict !== null && typeof verdict === 'object' ? verdict : {}
  if (base.mode !== 'parallel') return base
  const subtasks = Number.isFinite(Number(subtasksOverride)) && Number(subtasksOverride) > 0
    ? Number(subtasksOverride)
    : (Number(dimensions?.scale?.count) || 0)
  const requested = Number(concurrency)
  const c = Math.max(2, Math.floor(Number.isFinite(requested) ? requested : base.concurrency ?? 2))
  const deepLevel = dimensions?.deep?.level
  const { level, gain } = efficiencyOf(c, subtasks, deepLevel)

  // ── facts 重建：保持原顺序，只替换/删除带「路数 / 加速比」的旧事实 ──
  const DROP = new Set([
    'efficiency.high', 'efficiency.moderate', 'efficiency.downgraded',
    'efficiency.downgradeReason', 'efficiency.downgradeWarning',
    'concurrency.rangeFloorLow', 'concurrency.deepCap',
  ])
  const facts = []
  let efficiencyPlaced = false
  for (const fact of Array.isArray(base.facts) ? base.facts : []) {
    const code = fact?.code
    if (DROP.has(code)) {
      if (!efficiencyPlaced && code.startsWith('efficiency.')) {
        if (level === 'high') facts.push({ code: 'efficiency.high' })
        else if (level === 'moderate') facts.push({ code: 'efficiency.moderate' })
        // parallel + low：与 trustMode 同口径 —— 并行结论保留，只把效率档如实标低，
        // 不 push efficiency.downgraded（那是 onlyFor: serial 的串行建议）。
        efficiencyPlaced = true
      }
      continue
    }
    facts.push(fact)
  }
  if (!efficiencyPlaced) {
    if (level === 'high') facts.push({ code: 'efficiency.high' })
    else if (level === 'moderate') facts.push({ code: 'efficiency.moderate' })
  }
  // 区间下限效率警告（与 decide() 同一条公式、同一触发条件）
  const min = Math.min(2, c)
  if (min < c) {
    const floor = efficiencyOf(min, subtasks, deepLevel)
    if (floor.level === 'low') facts.push({ code: 'concurrency.rangeFloorLow', gain: floor.gain })
  }

  return {
    ...base,
    concurrency: c,
    concurrencyRange: { min, max: c },
    batches: subtasks > 0 ? Math.ceil(subtasks / c) : 1,
    efficiency: level === 'high' ? 'high' : level === 'moderate' ? 'moderate' : 'low',
    efficiencyGain: subtasks > 0 ? gain : (Number.isFinite(gain) ? gain : null),
    facts,
  }
}

/** 模态信号 → 一句人话（报告里的「模态修正」行）。 */
function modalityTextOf(modality) {
  const parts = []
  if (modality.explicitSerial) {
    parts.push('显式串行' + (modality.serialHits.length > 0 ? '「' + modality.serialHits.slice(0, 3).join('、') + '」' : ''))
  }
  if (modality.antiSerial) {
    parts.push('否定串行' + (modality.antiSerialHits.length > 0 ? '「' + modality.antiSerialHits.join('、') + '」' : '') + '→ 视作要求并发')
  }
  if (modality.antiConcurrent) {
    parts.push('否定并发' + (modality.antiConcurrentHits.length > 0 ? '「' + modality.antiConcurrentHits.join('、') + '」' : '') + '→ 视作要求串行')
  }
  if (modality.explicitParallel && !modality.explicitSerial) {
    parts.push('显式并发' + (modality.parallelHits.length > 0 ? '「' + modality.parallelHits.slice(0, 3).join('、') + '」' : ''))
  }
  return parts.length > 0 ? parts.join('；') : '无显式串行约束'
}

// ═══════════════════════════════════════════════════════════════
// X11：确认卡「任务特定文案」与推理报告**共用同一次分析**
// ═══════════════════════════════════════════════════════════════
//
// 背景：buildReasoningReport 早已生成任务特定的 bottleneck / basis 行
// （「X 文件被单元①②共同写入」「描述未给出文件路径：派发前必须补 writeScopes」），
// 但只进了完整报告，没接到用户拍板的确认卡上。卡片正文堆的是标量标签。
//
// 修法：把「拆解 → 计划 → 瓶颈 / 依据」抽成 resolveReasoning / bottleneckOf / basisOf，
// 报告与卡片 brief 共用**同一计算路径**，绝不复制两份逻辑（复制就会漂移）。

/**
 * 推理分析上下文：把 buildReasoningReport 开头的「解析→评分→计划」抽成一次计算。
 * 报告与 buildReasoningBrief 都基于同一个 rc，保证瓶颈/依据逐字同源。
 *
 * @param {string} task 任务描述原文
 * @param {{dimensions: object, verdict: object}} [scored] 可选：复用 scoreTask 的结果
 */
function resolveReasoning(task, scored) {
  const text = String(task ?? '')
  const taskText = text.trim()
  // W3-F-22（P3）：调用方已算过 analyzeTask 时复用（scored.analysis），避免同一张卡片
  // 对同一任务重复结构解析（旧实现 buildReasoningBrief 与 cardNarrativeOf 各解析一次）。
  const analysis = scored !== undefined && scored !== null && scored.analysis !== undefined
    ? scored.analysis
    : analyzeTask(taskText)
  const { dimensions, verdict } = resolveScored(taskText, scored)
  const unitCount = analysis.unitCount
  const hasConflict = analysis.conflicts.length > 0
  const modality = analyzeModality(taskText)
  const plan = computeReasoningPlan(analysis, dimensions, verdict, modality)
  const conflict = hasConflict ? analysis.conflicts[0] : undefined
  // A-22（批次 2 残留）：同写一个文件的单元可能有上百个（「①…；②…；…」），
  // 标签串同样由输入长度决定 —— 只列前 6 个 + 「…等 N 个」，保住总量信息。
  const conflictLabels = conflict === undefined
    ? ''
    : labelListText(conflict.unitIndexes.map((index) => unitLabel(index)))
  return {
    taskText,
    analysis,
    dimensions,
    verdict,
    unitCount,
    hasConflict,
    modality,
    explicitSerial: modality.explicitSerial,
    plan,
    mode: plan.mode,
    concurrency: plan.concurrency,
    conflict,
    conflictLabels,
  }
}

/**
 * 写入文件最多的单元（并行模式下估「主要工作量」用）；所有单元都不超过
 * 1 个文件时为 undefined。bottleneckOf（长句）与 bottleneckBriefOf（短语）
 * 共用同一挑选规则 —— 两处若各自挑出不同的「主力单元」，卡片与报告会互相矛盾。
 */
function heaviestUnitOf(analysis) {
  return analysis.units
    .filter((unit) => unit.files.length > 1)
    .sort((left, right) => right.files.length - left.files.length)[0]
}

/** 瓶颈行（报告「瓶颈：」与卡片「瓶颈：」共用同一实现）。 */
function bottleneckOf(rc) {
  const { analysis, conflict, conflictLabels, mode, dimensions, taskText, modality } = rc
  if (rc.hasConflict) {
    return '「' + fileLabelOf(conflict.file) + '」被单元 ' + conflictLabels + ' 共同写入，是串行瓶颈'
  }
  if (mode === 'single') {
    return '整个任务只有 1 个执行主体，无法拆出并行单元'
  }
  if (mode === 'serial') {
    if (rc.explicitSerial) {
      return '用户明确要求按顺序执行（引 ' + hitQuote(taskText, modality.serialHits) + '），没有可并行的第二路'
    }
    if (dimensions.dependent.level !== 'none') {
      return '后一步依赖前一步的产物（引「' + hitQuote(taskText, dimensions.dependent.hits) + '」）'
    }
    return '串行路径上每一步都要等前一步结果'
  }
  const multiFileUnit = heaviestUnitOf(analysis)
  return multiFileUnit === undefined
    // 【人话化变更 2026-11-26】长句同步提到「文件」（短语版只说「改哪些文件没说…」），
    // 保证报告长句与卡片短语同源可核对；判定结论不变。
    ? '无单一串行瓶颈：各单元写入的文件互不相交，可以并行'
    : '「' + quoteOf(multiFileUnit.text, 28) + '」涉及 ' + multiFileUnit.files.length
      + ' 个文件，是主要工作量；其余单元可并行'
}

/** 依据行（报告「依据：」与卡片「判据：」共用同一实现）。 */
function basisOf(rc) {
  const { analysis, conflict, conflictLabels, mode, dimensions, taskText, modality, verdict, unitCount } = rc
  if (rc.hasConflict) {
    return '单元 ' + conflictLabels + ' 都写「' + fileLabelOf(conflict.file) + '」，写入范围重叠，拆开必然相互覆盖'
  }
  if (mode === 'parallel') {
    const withFiles = analysis.units.filter((unit) => unit.files.length > 0)
    if (withFiles.length > 0) {
      // A-22（批次 2 残留）：单元可能有上百个，逐个列出会把「依据」行撑到
      // 数千码点（实测 200 单元 → 该行 5286 码点，整份报告 2.08×）。只列前 3 个
      // 单元的写入范围，其余折成「…等 N 个单元」，结论（互不相交）不变。
      const parts = withFiles
        .slice(0, FILE_LIST_SHOWN)
        .map((unit) => quoteOf(unit.text, 20) + ' 写「' + fileListText(unit.files) + '」')
      const restText = withFiles.length > parts.length
        ? '…等 ' + withFiles.length + ' 个单元'
        : ''
      return '写入的文件：' + parts.join('；') + restText + '，互不相交'
    }
    return '描述未给出文件路径：只能按 ' + unitCount + ' 个单元估算并行度，派发前必须补 writeScopes'
  }
  if (mode === 'serial') {
    if (rc.explicitSerial) {
      return '用户原话 ' + hitQuote(taskText, modality.serialHits) + ' 构成显式串行要求'
    }
    if (dimensions.dependent.level !== 'none') {
      return '描述含「' + hitQuote(taskText, dimensions.dependent.hits) + '」，后一步需要前一步输出'
    }
    return '评分器判定串行：' + (verdict.efficiency === 'low' ? '并发收益为负' : '子任务有先后依赖')
  }
  return '只解析出 1 个单元，没有第二条可并行路径'
}

// ═══════════════════════════════════════════════════════════════
// X15：短语版 bottleneckBrief / basisBrief（2026-11-24，宿主折叠换行）
// ═══════════════════════════════════════════════════════════════
//
// 背景：宿主卡片把 detail 的换行折叠成一坨连排（HTML 折叠空白），
// 多行长句在卡片上**不可达**。卡片改为「短句 + • 分隔」单块后，长句必须
// 压成 ≤ 24 字短语；完整长句仍由 buildReasoningReport 输出（golden 不动），
// 短语只是**派生字段**（判定逻辑 computeReasoningPlan / scoreTask 一律不动）。
//
// 压缩规则（与 bottleneckOf / basisOf 的分支一一对应，同一次分析产出）：
//   1. 去掉「描述未给出文件路径：只能按 N 个单元估算并行度，」这类
//      「标签 + 解释」前缀 —— 标签已由卡片段的「瓶颈：」「判据：」承担；
//   2. 去掉「：」后的解释从句与「引 第N句「…」」原文引用
//      （连排里占位却无增量信息）；
//   3. 保留主干动作：冲突 → 谁同写哪个文件；并行 → 写入是否相交；
//      串行 → 在等谁；single → 为什么只有一条路；
//   4. 固定压缩映射（按分支写死）+ 少量动态拼接（文件名 / 单元标记 / 文件数）；
//   5. 动态拼接一律经 sentBriefOf 收口 —— **禁止字符级截断**（2026-11-26 截断病修复）：
//      超预算时换一种说法（丢文件路径 / 退短句），绝不把半句话砍成「……”。
//
// 【截断病修复 2026-11-26】用户原则：「用户可见文案禁止字符级截断，超预算必须源头改写
// 文案，不许补省略号了事」。旧实现的两段（并行·未给路径的瓶颈句 / 判据句）是电报体
// （「改哪些文件没说，先按互不重叠算」——缺主语缺谓语，读起来像便签），且动态拼接经
// briefOf 按 24 字截断（「①② 都要改 lib/a…」半句话 + 省略号）。
// 现改为：
//   · 瓶颈 / 判据两段写**完整句**「各路要改哪些文件没有说明，先假设互不重叠，可同时做」，
//     预算由 BRIEF_MAX(24) 放宽到 BRIEF_SENT_MAX(40)（只放宽这两段，BRIEF_MAX 仍是短候选口径）；
//   · 冲突段的文件名装不下时**改写说法**（「都要改同一个文件，会撞」），不砍名字；
//   · 句子的最终长度还须过 BRIEF_ITEM_MAX（detail 列表项 30 字 − 标签 3 字 = 27）。

/** 短语预算（X15 旧口径，24 字）：短候选 / 退档说法的上限，本卡的完整句另见 BRIEF_SENT_MAX。 */
const BRIEF_MAX = 24

/**
 * 完整句预算（2026-11-26 截断病修复：这两段由 24 放宽到 40）。
 * 只给「瓶颈 / 判据」两段的动词完整句用；BRIEF_MAX 不动其它消费点。
 */
const BRIEF_SENT_MAX = 40

/**
 * 卡片列表项预算换算：detail 单项 30 字（test [34] 冻结）−「瓶颈：」标签 3 字 = 27。
 * 完整句还须过这一关，否则列表项仍会被宿主单行截断（截断病只是从实现挪到了 UI）。
 */
const BRIEF_ITEM_MAX = 27

/**
 * 从**整句候选**里挑一句能装进预算的返回 —— 绝不切字符。
 *   ① 优先「完整句」：≤ BRIEF_SENT_MAX 且 ≤ BRIEF_ITEM_MAX；
 *   ② 退档：第一个 ≤ BRIEF_MAX 的短说法；
 *   ③ 都没有：取最短那一句原样返回（宁可句子长一点，也不留半句话 + 省略号）。
 * @param {string[]|string} candidates 同一语义的若干说法（长 → 短）
 * @returns {string}
 */
function sentBriefOf(candidates) {
  const list = (Array.isArray(candidates) ? candidates : [candidates])
    .filter((text) => typeof text === 'string' && text !== '')
  if (list.length === 0) return ''
  const len = (text) => Array.from(text).length
  const full = list.find((text) => len(text) <= BRIEF_SENT_MAX && len(text) <= BRIEF_ITEM_MAX)
  if (full !== undefined) return full
  const short = list.find((text) => len(text) <= BRIEF_MAX)
  if (short !== undefined) return short
  return list.reduce((best, text) => (len(text) < len(best) ? text : best))
}

/** 单元标记连排写法：①、② → ①②（省顿号）。 */
function labelsBrief(labels) {
  return String(labels ?? '').replace(/、/g, '')
}

/**
 * 瓶颈短语版：卡片「瓶颈：」段用，与瓶颈长句同一次分析。
 *
 * 【人话化变更 2026-11-26】用户原话：「你这玩意说那么多，谁看得懂。如果不是
 * 专业人士的话根本不知道你在说什么」。卡片段只给普通用户看，因此不再写
 * 「各单元写入互不相交，可并行」这类评分器内部措辞，改成陈述事实的大白话。
 * 改动**只限展示层**：bottleneckOf（报告长句）、computeReasoningPlan / scoreTask /
 * verdict.facts 的 code 与 payload 一字未动（判定仍走原来的机器口径）。
 */
function bottleneckBriefOf(rc) {
  const { analysis, conflict, conflictLabels, mode, dimensions, unitCount } = rc
  if (rc.hasConflict) {
    // 用户要知道的只有「谁跟谁抢同一个文件」，不是「串行瓶颈」这个术语。
    // 【截断病修复】文件名装不下就改写说法（不砍文件名、不留省略号）。
    const marks = labelsBrief(conflictLabels)
    const file = String(conflict.file ?? '')
    return sentBriefOf([
      marks + ' 都要改 ' + file + '，会撞',
      marks + ' 都要改同一个文件，会撞',
      '这些事都要改同一个文件，会撞',
    ])
  }
  if (mode === 'single') return '只有 1 件事，拆不开'
  if (mode === 'serial') {
    if (rc.explicitSerial) return '你要求按顺序做'
    if (dimensions.dependent.level !== 'none') return '后一步要等前一步做完'
    return '一件做完再做下一件'
  }
  const multiFileUnit = heaviestUnitOf(analysis)
  // X18：引用原文截断到 8 字不可读（用户实测「补全 3 个模...」），
  // 短语卡片改纯陈述 —— 引用是装饰，信息在文件数本身。
  if (multiFileUnit === undefined) {
    const withFiles = analysis.units.filter((unit) => unit.files.length > 0).length
    return withFiles > 0
      ? Math.max(2, unitCount) + ' 件事改的文件都不一样，不打架'
      // 【截断病修复 2026-11-26】电报体「改哪些文件没说，先按互不重叠算」→ 完整句：
      // 谁（各路）· 什么（要改哪些文件）· 没说明 · 我据此先怎么算 · 结论可同时做。
      : sentBriefOf([
        '各路要改哪些文件没有说明，先假设互不重叠，可同时做',
        '改哪些文件没说，先按互不重叠算',
      ])
  }
  return '最重的那件要改 ' + multiFileUnit.files.length + ' 个文件'
}

/**
 * 判据短语版：卡片「判据：」段用，与依据长句同一次分析。
 *
 * 【人话化变更 2026-11-26】同 bottleneckBriefOf：卡片不再出现 writeScopes 这类
 * 只有插件开发者认识的标识符，改成「派发前我补上」的大白话；长句 basisOf（报告）
 * 与机器判定不动。
 */
function basisBriefOf(rc) {
  const { analysis, conflict, conflictLabels, mode, dimensions, verdict } = rc
  if (rc.hasConflict) {
    // 【截断病修复】同上：名字装不下就改写说法，不砍文件名。
    const marks = labelsBrief(conflictLabels)
    const file = String(conflict.file ?? '')
    return sentBriefOf([
      marks + ' 改的是 ' + file,
      marks + ' 改的是同一个文件',
      '这些事改的是同一个文件',
    ])
  }
  if (mode === 'parallel') {
    const withFiles = analysis.units.filter((unit) => unit.files.length > 0)
    return withFiles.length > 0
      ? '每件事改的文件都不一样'
      // 【截断病修复 2026-11-26】电报体「没说清每路改哪些文件，派发前我补上」→ 完整句。
      : sentBriefOf([
        '每路要改哪些文件还没有说清，派发前我会把范围补上',
        '没说清每路改哪些文件，派发前我补上',
      ])
  }
  if (mode === 'serial') {
    if (rc.explicitSerial) return '你原话要求按顺序'
    if (dimensions.dependent.level !== 'none') return '后一步要用前一步的结果'
    return verdict?.efficiency === 'low' ? '同时做不划算，只能按顺序' : '后一步要等前一步做完'
  }
  return '整件事只有 1 件，分不开'
}

/** 卡片 headline（结构化字段，供不同版式各自排版）。
 *
 * 【人话化变更 2026-11-26】「串行 / 不派发」是插件内部术语，卡片侧改成
 * 「一件一件做 / 自己做」（报告正文的 headline 由 buildReasoningReport 自己
 * 拼「建议 N 路 / 建议串行 / 建议不派发」，属于给模型看的正文，保持不变）。
 */
function headlineOfBrief(rc) {
  if (rc.mode === 'parallel') return '建议 ' + rc.concurrency + ' 路同时做'
  if (rc.mode === 'serial') return '建议一件一件做'
  return '建议自己做'
}

/**
 * 并发数来源一行（数字可追溯）：怎么算的就怎么写。
 *   · 规模摊派：按批的上限与难度上限取小 = 结论
 *   · 显式请求：用户要的与单批上限取小 = 结论
 *   · 结构上限：单元数与结构上限取小 = 结论
 * 全部带数字，测试点「derivation 含数字」据此成立。
 *
 * 【人话化变更 2026-11-26】不再输出 min(规模上限 8，难度上限 4) = 4 这种公式，
 * 改成普通人读得懂的「8 件事，最多 4 路」。数字口径与判定不变（同一批 sizeCap /
 * deepCap / MAX_CONCURRENCY 常量算出来的），只是把展示换成人话。
 */
function derivationOfBrief(rc) {
  const { plan, dimensions, unitCount, concurrency, modality } = rc
  if (rc.mode === 'single') return '就 1 件事，不用分头'
  if (rc.mode === 'serial') {
    // Issue#3：依赖串行 + 显式并发意图 → 推导行写对账，不写成单边结论。
    if (rc.plan?.reason === 'dependencyConflict') {
      return '结构上有依赖，你却要求并发，两种信号都对，计划里须写明每段路数'
    }
    return '要按顺序做，不分开'
  }
  if (plan.reason === 'explicitParallel') {
    // ── W3-F-05（P2）：显式并发分支必须用**最终** concurrency ──
    // 旧实现写死 MAX_CONCURRENCY（8）：用户「并发 8 路、深度重构」被难度收敛到 4 路时，
    // 卡片与报告会出现「建议 4 路同时做（你要 8 路，最多 8 路）」的自相矛盾推导。
    // requested 只作为「你要几路」的原始诉求如实展示，上限一律取最终裁决值。
    const requested = modality?.requestedConcurrency ?? unitCount
    return '你要 ' + requested + ' 路，最多 ' + concurrency + ' 路'
  }
  if (plan.reason === 'antiSerial') {
    return Math.max(2, unitCount) + ' 件事，最多 ' + STRUCTURE_PARALLEL_CAP + ' 路'
  }
  const subtasks = Number(dimensions?.scale?.count) || 0
  if (subtasks > 0) {
    // 人话：直接说「有几件事、最多同时开几路」，不再写 min(规模上限, 难度上限) 公式。
    // 数字仍来自同一处判定（sizeCap × deepCap → concurrency），不重算。
    return subtasks + ' 件事，最多 ' + concurrency + ' 路'
  }
  // 没有数量词、但有显式并列单元时（如「① 改 a；② 改 b；③ 改 c」），
  // 说「几件事」比「没说几件」准确；确实拆不出多个单元时才退回保守说法。
  if (unitCount >= 2) return unitCount + ' 件事，最多 ' + concurrency + ' 路'
  return '没说几件，先按 ' + concurrency + ' 路'
}

/**
 * 确认卡用的结构化简报（X11）：字段而非整段文本，卡片与报告各自排版。
 *
 * 与 buildReasoningReport 共用 resolveReasoning / bottleneckOf / basisOf，
 * 因此 bottleneck / basis 与完整报告**逐字同源**（同一任务同一输出）。
 *
 * @param {string} task 任务描述原文
 * @param {{dimensions: object, verdict: object}} [scored] 可选：复用 scoreTask 的结果
 * @returns {{
 *   headline: string,
 *   bottleneck: string,
 *   basis: string,
 *   bottleneckBrief: string,
 *   basisBrief: string,
 *   efficiencyGain: number|null,
 *   derivation: string,
 *   confidence: 'high'|'medium'|'low',
 *   rangeMin: number,
 *   rangeMax: number,
 * }}
 */
export function buildReasoningBrief(task, scored) {
  const rc = resolveReasoning(task, scored)
  const { mode, concurrency, verdict } = rc
  const efficiencyGain = typeof verdict?.efficiencyGain === 'number' && Number.isFinite(verdict.efficiencyGain)
    ? verdict.efficiencyGain
    : null
  const rangeMin = typeof verdict?.concurrencyRange?.min === 'number'
    ? verdict.concurrencyRange.min
    : (mode === 'parallel' ? Math.min(2, concurrency) : 1)
  const rangeMax = typeof verdict?.concurrencyRange?.max === 'number'
    ? verdict.concurrencyRange.max
    : (mode === 'parallel' ? concurrency : 1)
  return {
    headline: headlineOfBrief(rc),
    bottleneck: bottleneckOf(rc),
    basis: basisOf(rc),
    // X15：短语版（≤ 24 字）——卡片 detail 单行连排专用，长句仍走报告。
    bottleneckBrief: bottleneckBriefOf(rc),
    basisBrief: basisBriefOf(rc),
    efficiencyGain,
    derivation: derivationOfBrief(rc),
    confidence: verdict?.confidence ?? 'low',
    rangeMin,
    rangeMax,
  }
}

/**
 * 生成四段式推理报告（评分与理由只出现在附录）。
 *
 * @param {string} task 任务描述原文
 * @param {{dimensions: object, verdict: object}} [scored] 可选：复用 scoreTask 的结果
 * @returns {string}
 */
export function buildReasoningReport(task, scored) {
  const rc = resolveReasoning(task, scored)
  const {
    taskText, analysis, dimensions, verdict, unitCount, hasConflict,
    modality, explicitSerial, mode, concurrency, conflict, conflictLabels,
  } = rc

  // 结构追踪只在「有模态信号」或「有显式并列单元」时展示：
  // 纯数量词任务（如 README 的 8 模块示例）保持既有逐字文案，避免破坏冻结 golden。
  const showStructureTrace = modality.hasSignal || analysis.units.some((unit) => !unit.synthetic)
  const structureCandidate = unitCount >= 2 ? unitCount : 1
  const deepCap = deepCapOf(dimensions)
  const concurrencyMin = mode === 'parallel' ? Math.min(2, concurrency) : 1
  const gainText = gainTextOf(verdict, mode, unitCount, concurrency)

  // ── 【拆解】 ──
  const breakdownLines = []
  const shownUnits = analysis.units.slice(0, 10)
  for (let index = 0; index < shownUnits.length; index += 1) {
    const unit = shownUnits[index]
    // A-22（批次 2 残留）：文件列表必须有界 —— 旧 `unit.files.join('、')` 无上界，
    // 输入末尾是未终止文件 token 时整段原样回显（20KB 输入 → 输出 20528 码点，1.03×）。
    const writeTargets = fileListText(unit.files)
    const suffix = unit.synthetic && unitCount > 1
      ? '（描述只给数量 ' + unitCount + ' 项，未逐项列出）'
      : ''
    breakdownLines.push('  ' + unitLabel(index) + ' ' + quoteOf(unit.text, 60) + ' —— 写入 ' + writeTargets + suffix)
  }
  if (analysis.units.length > shownUnits.length) {
    breakdownLines.push('  …（共 ' + analysis.units.length + ' 个单元，其余省略）')
  }

  // 「判据」必须引用描述原文片段：编号标记、分号子句或具体文件路径。
  let criteria
  if (hasConflict) {
    // ── W3-F-03（P2）：判据必须引用**真正冲突的那两个单元** ──
    // 旧实现固定取 analysis.units[0] / [1]；「①改 a ②改 b ③改 a」时它把①与②
    // 说成同写 a（实际②写 b，冲突的是①与③），用户按判据核对会被误导。
    // 改为按 conflict.unitIndexes 取前两个，并在多于两个时如实给出总数。
    const conflictIndexes = Array.isArray(conflict?.unitIndexes) ? conflict.unitIndexes : []
    const firstUnit = analysis.units[conflictIndexes[0]] ?? analysis.units[0]
    const secondUnit = analysis.units[conflictIndexes[1]] ?? analysis.units[1]
    const sharedNote = conflictIndexes.length > 2
      ? '共 ' + conflictIndexes.length + ' 个单元（' + labelListText(conflictIndexes.map((index) => unitLabel(index))) + '）都写「' + fileLabelOf(conflict.file) + '」'
      : '两者都写「' + fileLabelOf(conflict.file) + '」'
    criteria = '描述把「' + quoteOf(firstUnit?.text, 24) + '」与「'
      + quoteOf(secondUnit?.text, 24) + '」列成独立子项（'
      + (analysis.markers.length > 0 ? analysis.markers.join('、') : '分号分隔')
      + '），结构上可以分开；但' + sharedNote + '，拆开后必然冲突'
  } else if (analysis.markers.length >= 2) {
    const markerText = analysis.markers.slice(0, 6).map((marker) => '「' + marker + '」').join('')
    const quotes = analysis.units.slice(0, 4).map((unit) => '「' + quoteOf(unit.text, 24) + '」').join('、')
    criteria = '描述用' + markerText + '逐项编号列出 ' + analysis.units.length + ' 个子项：'
      + quotes + '，每个子项都有自己的动作与对象，彼此没有引用对方产物'
  } else if (analysis.splitter === 'semicolon') {
    const quotes = analysis.units.slice(0, 4).map((unit) => '「' + quoteOf(unit.text, 24) + '」').join('、')
    criteria = '描述用「；」分成 ' + analysis.units.length + ' 个并列子句：' + quotes
      + '，每个子句都可独立执行'
  } else if (analysis.splitter === 'dunhao') {
    const quotes = analysis.units.slice(0, 4).map((unit) => '「' + quoteOf(unit.text, 24) + '」').join('、')
    criteria = '描述用「、」把 ' + quotes + ' 并列，各子句动作不同，可分开执行'
  } else if (analysis.splitter === 'newline') {
    criteria = '描述用换行分成 ' + analysis.units.length + ' 个子项，各行独立成句'
  } else if (unitCount > 1) {
    criteria = '描述只给了数量「' + quoteOf(taskText, 40) + '」（约 ' + unitCount
      + ' 项），没有逐项列出可独立拆分的单元；规模按数量词估算，具体拆分需要先列清单'
  } else {
    criteria = '描述是单一整句「' + quoteOf(taskText, 40)
      + '」，没有并列编号、分号或并列动作，只能作为一个执行单元'
  }

  // ── 【并发度】 ──
  const headline = mode === 'parallel'
    ? '建议 ' + concurrency + ' 路（可下调至 ' + concurrencyMin + ' 路）'
    : mode === 'serial'
      ? '建议串行（1 路，不并发）'
      : '建议不派发（0 路）'

  // 瓶颈 / 依据与 buildReasoningBrief 共用同一实现（X11：卡片与报告逐字同源）
  const bottleneck = bottleneckOf(rc)
  const basis = basisOf(rc)

  // ── 【为什么不选别的】 ──
  let whyNotSerial
  let whyNotMore
  let whyNotSingle
  if (mode === 'parallel') {
    whyNotSerial = '串行要把 ' + unitCount + ' 个单元逐个执行，理论加速比约 ' + gainText
      + '× 拿不到，等于主动放弃并发收益'
    // 以 unitCount 为唯一口径：concurrency 已被单元数夹取（≤ unitCount），
    // 「超过 N 路会有 M 路空转」这种以 concurrency 为基数的旧文案在结构上不再成立
    //（它会输出「最多只有 2 个单元，超过 2 路会有 1 路空转」的自相矛盾句）。
    whyNotMore = unitCount <= concurrency
      ? '最多只有 ' + unitCount + ' 个可独立执行单元，建议已是每单元 1 路，再增加也无单元可分'
      : '单批纪律上限是 ' + deepCap + ' 路（深度任务协调成本高），再增加只会拉长主会话等待'
    whyNotSingle = '主会话顺序做 ' + unitCount + ' 个单元，没有并行收益（约 ' + gainText
      + '× 加速拿不到），还会占满主会话上下文'
  } else if (mode === 'serial') {
    whyNotSerial = hasConflict
      ? '本建议就是串行：「' + fileLabelOf(conflict.file) + '」被 ' + conflictLabels + ' 共同写入，强行并行只会互相覆盖'
      : explicitSerial
        ? '本建议就是串行：用户明确要求 ' + hitQuote(taskText, modality.serialHits) + ''
        : '本建议就是串行：单元之间存在先后依赖，并行只能空转等待'
    whyNotMore = hasConflict
      ? '多路会同时写「' + fileLabelOf(conflict.file) + '」，冲突必然发生，整合阶段一定返工'
      : explicitSerial
        ? '用户明确要求按顺序执行（' + hitQuote(taskText, modality.serialHits) + '），更多路违背约束'
        : '依赖未解除前多路只能等待，增加协调成本却没有加速'
    whyNotSingle = '仍有 ' + unitCount + ' 个单元要完成，主会话直接做没有派发价值；串行子代理至少能隔离上下文'
  } else {
    whyNotSerial = '只有 1 个单元，串行与主会话直接做没有区别，还多一次派发开销'
    whyNotMore = '只有 1 个可执行单元，多路只会空转'
    whyNotSingle = '本建议就是不派发：只解析出 1 个单元，主会话直接做最快'
  }

  // ── 【风险】 ──
  const risks = []
  if (hasConflict) {
    risks.push('写冲突：「' + fileLabelOf(conflict.file) + '」被 ' + conflict.unitIndexes.length + ' 个单元共同写入，必须串行或显式合并')
  } else if (mode === 'parallel') {
    if (analysis.fileCount === 0) {
      risks.push('写入范围未知：描述没有给出文件路径，无法验证各单元是否改同一文件')
    } else {
      risks.push('写冲突：' + analysis.fileCount + ' 个文件分属 ' + analysis.units.length
        + ' 个单元；若实际修改范围重叠，需要回退重排')
    }
    risks.push('协调成本：' + concurrency + ' 路结果的收集、合并与复核会占用主会话时间')
  }
  if (dimensions.deep.level !== 'none' && mode !== 'single') {
    risks.push('返工概率：深度任务依赖上下文判断，子代理理解可能不一致，整合者必须复核 diff')
  }
  if (risks.length === 0) {
    if (mode === 'serial' && unitCount > 1) {
      risks.push('串行执行 ' + unitCount + ' 个单元：总耗时按步累加，任何一步返工都会拖后整条链路')
    } else if (mode === 'serial') {
      risks.push('单单元串行没有并发风险，但主会话仍需等待该步完成')
    } else {
      risks.push('只有 1 个执行单元，无并发风险')
    }
  }

  // ── 附录评分 ──
  const signalDimensions = ['parallel', 'dependent', 'deep', 'mechanical']
    .filter((key) => dimensions[key].level !== 'none').length
  const signalParts = []
  for (const [key, title] of [['parallel', '可并行性'], ['dependent', '依赖'], ['deep', '难度'], ['mechanical', '操作型']]) {
    const hits = Array.isArray(dimensions[key].hits) ? dimensions[key].hits.slice(0, 2) : []
    if (hits.length > 0) signalParts.push(title + '「' + hits.join('、') + '」')
  }

  const lines = []
  lines.push('并发建议')
  lines.push('═══════════')
  // ── A-22（P2）：任务行截断，与 report.mjs 附录的「任务：」行口径统一 ──
  //
  // 旧实现把 taskText 原样拼进「任务：」行 → 输入 1:1 复制进输出（R3 实测
  // 100KB task → 输出 100859 字符）。模型拿到的工具输出里塞进自己刚传的整份
  // task，是纯 token 浪费；且同一次调用的两处「任务：」行（推理段 vs 附录）
  // 给出不一致的长度语义。
  //
  // 截断口径与 report.mjs 的 truncateSafe(oneLine(text), 60) 完全一致：按码点
  // 截 60、超长补「…」、压成单行（多行任务会把「任务：」行变成多物理行，
  // 附录按行切片时把任务正文截进附录 —— F8 已修的同一个坑）。
  // 注意 [47]「任务原样保留」断言守的是「不改写 / 不转义原文」，不是「必须
  // 全文保留」；短任务（< 60 码点）逐字不变，该断言仍绿。
  lines.push('任务：' + (taskText === '' ? '（空）' : truncateSafe(oneLineText(taskText), 60)))
  lines.push('')
  lines.push('【拆解】按可独立执行的单元列出：')
  for (const line of breakdownLines) lines.push(line)
  lines.push('  判据：' + criteria)
  lines.push('')
  lines.push('【并发度】' + headline)
  if (showStructureTrace) {
    lines.push('  结构：' + unitCount + ' 单元 / ' + analysis.fileCount + ' 文件 → 候选 ' + structureCandidate + ' 路')
    lines.push('  模态修正：' + modalityTextOf(modality) + ' → 最终 ' + concurrency + ' 路')
  }
  if (modality.contradiction) {
    lines.push('  ⚠ 矛盾：描述同时出现显式串行与显式并发要求，按更具体的串行约束执行')
  }
  lines.push('  瓶颈：' + bottleneck)
  lines.push('  依据：' + basis)
  lines.push('')
  lines.push('【为什么不选别的】')
  lines.push('  串行：' + whyNotSerial)
  lines.push('  更多路：' + whyNotMore)
  lines.push('  不派发：' + whyNotSingle)
  lines.push('')
  lines.push('【风险】')
  for (const risk of risks) lines.push('  - ' + risk)
  lines.push('')
  lines.push('【评分（附录）】')
  lines.push('  可并行性 ' + levelText(dimensions.parallel.level)
    + ' / 依赖 ' + levelText(dimensions.dependent.level)
    + ' / 难度 ' + levelText(dimensions.deep.level)
    + ' / 规模 ' + unitCount + ' 单元 / ' + analysis.fileCount + ' 文件')
  lines.push('  置信度：' + confidenceText(verdict.confidence) + '（信号 ' + signalDimensions + '/4）')
  if (signalParts.length > 0) lines.push('  判定信号：' + signalParts.join(' / '))
  return lines.join('\n')
}

