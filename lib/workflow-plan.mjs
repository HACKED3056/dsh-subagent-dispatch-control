/**
 * 计划结构（节点表）解析器（Issue#1 M1-W1，2026-12-05）
 *
 * 目的：把计划正文中「计划结构：」段解析为显式依赖图（nodes + edges），
 * 供派发层按依赖调度工位（fan-in / 跨阶段依赖），替代「只看路数」的扁平口径。
 *
 * 约定输入格式（W2 的种子行契约句会引导模型按此格式写计划）：
 *   计划正文出现「计划结构：」引导词，随后每行形如：
 *     阶段1：工位A(模型档) → 工位B(模型档)；工位C(模型档) 依赖 A、B
 *     阶段2：工位D(模型档) 依赖 C
 *   · 「阶段N：」开头的是节点行（N 为阶段序号）；
 *   · 「；」= 行内子句分隔（不是链延续）：每个子句独立解析；
 *   · 子句内「→」= 同阶段顺序依赖（B 依赖 A，fan-in 雏形），链不跨子句延续；
 *   · 子句尾「依赖 X、Y」= 跨阶段/同阶段显式依赖，只作用于该子句的工位
 *     （X、Y 是工位名，顿号 / 半角逗号 / 空白分隔，目标数量不限——「依赖 A、B、C、D」
 *     四个目标全部建边）；引用可写在被引用工位之前（前向引用），全表收齐后统一解析；
 *   · 工位名后括号内为模型档（如 (快速) / (强) / (provider/model/effort)），缺省为 undefined；
 *   · 【容错 2026-12-06 工位A】单行写法（用户真实计划书实证）：整个节点表可能写在同一行，
 *     多个「阶段N：」以空白分隔——同一行内从第二个「阶段N：」起按边界自动切分为阶段块，
 *     与换行写法逐项等价；行首不是「阶段N：」的行仍整行跳过（散文不惩罚，零回归）。
 *   · 【F4 2026-12-07 用户裁决】Markdown 嵌套列表写法（树形结构进计划书本体，
 *     计划卡原生渲染即可见）：
 *       - 阶段1（并发）
 *         - 工位A(provider/model·effort=max)
 *         - 工位B(...) 依赖 A
 *       - 阶段2（独立复核，依赖 阶段1 全部）
 *         - 终审工位(...)
 *     `- 阶段N（标签）` / `- 阶段N：标签` 开启阶段；其下缩进更深的列表项
 *     `- 工位(模型档)` 归属该阶段（翻译为「阶段N：…」块后与旧写法共用同一套子句 /
 *     依赖 / 括号判据——同一语义两种写法解析出的 workflow 等价，绝不第二套判据）；
 *     工位行尾「依赖 X、Y」建边；「依赖 阶段N 全部」展开为该阶段全部节点 id
 *     （该阶段无节点 → parseWarnings，绝不臆造边）；阶段行标签里的「依赖 …」
 *     对该阶段每个工位生效；列表外的散文行照旧跳过（零回归）。
 *   · 【F5 2026-12-07 审计 A2 修复】**列表区终止判据**（恢复「绝不臆造节点」fail-closed）：
 *     列表节点区只存在于「计划结构」段内，遇到下列任一即结束列表区——
 *       a) 空行；
 *       b) 非列表项的散文行（含「写入范围：」「验收标准：」这类章节标题行）；
 *       c) 旧写法「阶段N：」行（列表区与旧写法段落互不续接）；
 *       d) 列表项缩进回退到阶段行同级或更浅（阶段行本身除外，它开启新的列表阶段）。
 *     列表区结束后，后续缩进更深的列表项一律按散文跳过：**不进 nodes、不建边、
 *     不继承阶段级依赖**。旧实现只在「同级或更浅的列表项」处重置当前阶段，空行 /
 *     散文行 / 旧写法行都不重置，导致「计划结构」段之后任何缩进更深的 bullet
 *     （写入范围 / 验收标准 / 风险等章节，正是种子行强制要求的章节）被吞成工位节点
 *     ——实测一份完整计划书凭空多出 5 个假工位并继承阶段级依赖（用户可见）。
 *     终止判据只做「少认节点」方向，绝不引入新的节点来源；旧写法（换行 / 单行 /
 *     顿号 / 逗号 / 括号三段式）与 F4 列表写法零回归。
 *   · 【F8 2026-12-07 双表示】**围栏代码块内的行不解析**（展示层不是数据层）：
 *     计划「计划结构」段可按「列表机读 + 紧跟 ``` 围栏代码块写 ├─ 缩进树人读」双表示；
 *     块内行一律跳过（不产节点、不建边、不进 warnings），围栏按 Markdown 反引号
 *     围栏配对（开栏行首最多 3 空格、可带信息串；闭栏反引号数不少于开栏且行尾仅空白）；
 *     围栏开栏行本身是散文行，按 F5 判据 b 结束列表区。未闭合围栏 fail-closed：
 *     到文末视为块内（不臆造节点 / 边），并记一条 parseWarnings「未闭合代码块」。
 *     既有全部写法零回归。
 *   · 【F9 2026-12-08 树节点职责摘要】工位行可在模型档括号后写一句话职责（像任务板
 *     subject，可含 task id），让树不只显示工位名/模型档/依赖，还显示该工位干什么：
 *       - 阶段1（并发）
 *         - 工位A(provider/model·effort=max) 功能盘点 task-43
 *       - 阶段2（复核）
 *         - 终审工位(glm-5.3·effort=max) 汇总结论 依赖 A
 *     摘要 = 闭括号后、「依赖」子句前的剩余文本（trim）；依赖子句仍按既有 DEPS_CLAUSE
 *     判据先切走（摘要里出现「依赖」字样已按依赖子句处理，沿用既有判据、绝不第二套）。
 *     无摘要的旧写法零回归：summary 键缺席（不是空串）；没有括号的工位项不猜测摘要
 *     （fail-closed：没有闭括号就没有「括号后」位置，旧写法的尾部散文仍按旧口径忽略）；
 *     围栏代码块内仍整块跳过。summary 不参与路数推断 / 依赖建边 / 警告计数。
 *   · 【容错 2026-12-06 工位A】括号三段式：括号内容形如「provider/model·effort=xx」
 *     （如 magpie/auto/deepseek-flash·effort=max）→ 按本插件约定归一（N15 裁决）：
 *     provider = 第一段（magpie，不含斜杠）、model = 其余各段（auto/deepseek-flash，
 *     即真实路由 model 串）、modelTier = 最后一段模型名（deepseek-flash）、effort 单列（max）；
 *     非该形态（(快速) / (强) / (provider/model/effort) 既有斜杠三段约定）保持原语义，
 *     modelTier 原样（零回归）。
 *   · id 与 worker 的约定（与示例「工位A(档) … 依赖 A、B」逐字对齐）：
 *     worker = 计划行里的工位名原样（「工位A」）；id = 依赖子句里被引用的名字
 *     （「A」，即 worker 去掉一个前导「工位」得到；无该前缀则 id = worker）；
 *     deps 与 edges 统一存 id——依赖子句写什么，输出就是什么，绝不改写引用名。
 *
 * 语义（fail-closed）：
 *   · 解析不到「计划结构：」段 → 返回 null（绝不臆造节点、绝不回退到路数推断）；
 *   · 行非法（无工位名 / 结构残缺）→ 该行跳过并计入 parseWarnings（含行号与原因）；
 *   · 「计划结构：」段存在但全部行非法 → nodes 为空数组 + parseWarnings（不回 null）；
 *   · 「依赖 X」指向不存在的工位 → 该依赖忽略并记 parseWarnings（绝不臆造节点）；
 *   · 非字符串 / 空输入 → null（与「解析不到」同口径）。
 *
 * 纪律：
 *   · 纯函数、零 I/O、零依赖（不被任何模块 import 之外的东西）；
 *   · 全部入口 try/catch 静默降级（解析失败绝不影响计划提交本身）；
 *   · 中文文案、无 emoji、不加感叹号。
 */

/** 节点行引导段：计划正文里出现该词后的内容才视为节点表（fail-closed 的锚）。 */
const STRUCTURE_HEADER = '计划结构：'

/** 节点行前缀：「阶段N：」（N 为数字）。 */
const STAGE_LINE_PREFIX = /^阶段\s*(\d+)\s*[：:]/

/** 工位项：工位名 + 可选括号模型档。工位名 = 中文/字母/数字/连字符/下划线，不为空。 */
const WORKER_ITEM = /([^\s()（）→；;，,]+)(?:[（(]([^（）()]+)[）)])?/g

/** 显式依赖标记：从「依赖」起取到行尾（分隔符为顿号/逗号/空白）。 */
const DEPS_CLAUSE = /依赖\s*(.+)$/

/** 阶段序号标记（行内切分用）：每个「阶段N：」都可能是新阶段块的起点。 */
const STAGE_MARKER = /阶段\s*(\d+)\s*[：:]/g

/** 阶段边界的合法前导字符：空白或中文/半角句读（避免把工位名里的「阶段」误切成边界）。 */
const STAGE_BOUNDARY_BEFORE = /^[\s；;，,。、]$/

/** 括号三段式：provider/model·effort=xx（允许 · 与 = 两侧带空白）。 */
const EXPLICIT_EFFORT_TIER = /^(.+?)\s*·\s*effort\s*=\s*(.+)$/i

/**
 * Markdown 列表项（F4 2026-12-07）：group 1 = 行首缩进（制表符按 4 空格宽比较），
 * group 2 = 项目内容原文；-、*、+ 三种项目符号同义（Markdown 通用写法）。
 */
const MD_LIST_ITEM = /^([ \t]*)[-*+][ \t]+(.*)$/

/**
 * 列表阶段行（F4）：`阶段N` / `阶段N（标签）` / `阶段N：标签`。
 * 标签可空；标签里若含「依赖 …」子句则作为该阶段的阶段级依赖（对阶段内每个工位生效）。
 */
const MD_STAGE_ITEM = /^阶段\s*(\d+)\s*(?:[：:]\s*(.*)|[（(]\s*(.*?)\s*[）)]\s*)?$/

/** 列表阶段行疑似形态：无法匹配 MD_STAGE_ITEM 时据此记 parseWarnings（不静默丢结构）。 */
const MD_STAGE_LIKE = /^阶段\s*(?:\d|[（(])/

/**
 * 围栏代码块（F8 2026-12-07 双表示）：计划书里 ├─ 缩进树的**人读**展示层。
 *   开栏：行首最多 3 空格 + 至少 3 个反引号（其后可带信息串）；
 *   闭栏：行首最多 3 空格 + 反引号数不少于开栏 + 行尾仅空白。
 * 只认反引号围栏（与契约句引导逐字一致，不扩展 ~~~ 写法）；围栏外的反引号行按散文。
 */
const FENCE_OPEN = /^ {0,3}(`{3,})/
const FENCE_CLOSE = /^ {0,3}(`{3,})[ \t]*$/

/**
 * 引用名 = 工位名去掉一个前导「工位」前缀（「工位A」→「A」）；
 * 依赖子句引用的就是这个名字（「依赖 A、B」）。无前缀则原样返回。
 * @param {string} worker 计划行里的工位名原样
 * @returns {string}
 */
function refIdOf(worker) {
  return worker.startsWith('工位') ? worker.slice('工位'.length) : worker
}

/**
 * 依赖名 → 节点 id（引用名形态放宽，Issue#7 W5）：
 *   ① 依赖写法与 id 逐字一致（「A」「i7-w1-tier」）→ 直接命中；
 *   ② 依赖写成行内工位全名（「工位A」）→ 去掉一个前导「工位」后命中 id「A」。
 * 两者都解析不到 → undefined（调用方记 parseWarnings，绝不臆造节点、绝不臆造边）。
 * @param {string} name 依赖子句里的引用名（原样，未改写）
 * @param {Map<string, object>} nodesById 已收全的节点表（id → 节点）
 * @returns {string|undefined} 命中的节点 id；不命中 → undefined
 */
function resolveDepIdOf(name, nodesById) {
  if (nodesById.has(name)) return name
  const short = refIdOf(name)
  if (nodesById.has(short)) return short
  return undefined
}

/**
 * 列表项缩进宽度（F4）：制表符按 4 空格宽计——Markdown 渲染器同样把 tab 视作
 * 4 空格对齐；只用于「子项比阶段行更深」的归属判断，不做列宽对齐。
 * @param {string} indent 行首缩进原文（空格 / 制表符）
 * @returns {number} 视觉宽度
 */
function indentWidthOf(indent) {
  let width = 0
  for (const char of String(indent ?? '')) width += char === '\t' ? 4 : 1
  return width
}

/**
 * 阶段行标签里的依赖子句（F4）：标签里的「依赖 …」按依赖子句处理（与节点行同款判据）；
 * 解析不到的引用名进 parseWarnings（绝不臆造边）。标签中段出现「依赖」字样
 * （如「依赖注入检查」）同样会被当作依赖子句并记警告——诚实口径：宁可多一条警告，
 * 也不静默丢弃可能真实的依赖。
 * @param {string} text 阶段行标签原文
 * @returns {string} 依赖子句正文（无 → ''）
 */
function stageLabelDepsOf(text) {
  const label = typeof text === 'string' ? text.trim() : ''
  const matched = label.match(/依赖\s*(.+)$/)
  return matched === null ? '' : matched[1]
}

/**
 * 解析依赖子句正文（F4，节点行与阶段行共用）：
 *   · 「阶段N 全部」= 该阶段全部节点 id 的占位（全表收齐后展开；不可判定进 parseWarnings）；
 *   · 其余按顿号 / 半角逗号 / 分号 / 空白分隔（与旧口径一致）。
 * @param {string} text 依赖子句正文（已去掉「依赖」二字）
 * @returns {{names: Array<string>, stageAll: Array<number>}} 引用名与阶段全量占位
 */
function parseDepsTextOf(text) {
  const raw = typeof text === 'string' ? text.trim().replace(/^[（(]+/, '').replace(/[）)]+$/, '').trim() : ''
  if (raw === '') return { names: [], stageAll: [] }
  const stageAll = []
  const rest = raw.replace(/阶段\s*(\d+)\s*全部/g, (whole, digits) => {
    const stageNo = Number.parseInt(digits, 10)
    if (Number.isFinite(stageNo) && stageNo > 0 && !stageAll.includes(stageNo)) stageAll.push(stageNo)
    return ' '
  })
  const names = rest
    .split(/[、,，;；\s]+/)
    .map((part) => part.trim())
    .filter((part) => part !== '' && !/^[（）()]+$/.test(part))
  return { names, stageAll }
}

/**
 * 把一行（已确认以「阶段N：」开头）按阶段边界切成阶段块（用户实证单行写法容错）。
 * 第一个「阶段N：」必在行首（调用方已校验）；其后每个**前面是空白/句读**的
 * 「阶段N：」都算新阶段块的起点——「阶段1：工位W1(档) 阶段2：工位W2(档) 依赖 W1」
 * 因此切成两块。换行写法每行恰一个阶段块 → 输出与旧实现逐项一致（零回归）。
 * @param {string} line 已 trim 的节点行
 * @returns {Array<{stage: number, rest: string}>} 阶段块（stage = 序号，rest = 该阶段内容原文）
 */
function splitStageLine(line) {
  const matches = []
  STAGE_MARKER.lastIndex = 0
  let matched
  while ((matched = STAGE_MARKER.exec(line)) !== null) {
    matches.push({ index: matched.index, end: STAGE_MARKER.lastIndex, stage: Number.parseInt(matched[1], 10) })
  }
  if (matches.length === 0 || matches[0].index !== 0) return []
  const boundaries = matches.filter((entry, index) => index === 0
    || STAGE_BOUNDARY_BEFORE.test(line[entry.index - 1] ?? ''))
  const chunks = []
  for (let k = 0; k < boundaries.length; k += 1) {
    const boundary = boundaries[k]
    const restEnd = k + 1 < boundaries.length ? boundaries[k + 1].index : line.length
    chunks.push({ stage: boundary.stage, rest: line.slice(boundary.end, restEnd).trim() })
  }
  return chunks
}

/**
 * 解析工位括号内的模型档（三段式归位，用户实证缺陷 2；N15 裁决归一）。
 * 形态「provider/model·effort=xx」→ { modelTier, provider, model, effort }：
 *   · provider = 第一段（magpie，本插件约定 provider 不含斜杠）；
 *   · model = 其余各段（auto/deepseek-flash，即真实路由 model 串，与
 *     dispatch 呈现的「provider/model · effort=xx」同源）；
 *   · modelTier = 最后一段模型名（glm-5.3-flashx，树渲染与既有断言口径）；
 *   · effort 单列（max）——不再被误当模型档串的一部分。
 * 非该形态（(快速) / (强) / (provider/model/effort) 既有斜杠三段约定）原样返回
 * modelTier（向后兼容 W5 既有断言，零回归）。
 * @param {string|undefined} raw 括号内原文（WORKER_ITEM 第二组）
 * @returns {{modelTier: (string|undefined), provider?: string, model?: string, effort?: string, warning?: string}}
 *   三段式残缺（route / effort 为空）→ 原文保留 modelTier + warning（调用方记 parseWarnings）。
 */
function parseBracketTierOf(raw) {
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (text === '') return { modelTier: undefined }
  const explicit = text.match(EXPLICIT_EFFORT_TIER)
  if (explicit !== null) {
    const routePart = explicit[1].trim()
    const effort = explicit[2].trim()
    const segments = routePart.split('/').map((part) => part.trim()).filter((part) => part !== '')
    if (segments.length > 0 && effort !== '') {
      const tier = { modelTier: segments[segments.length - 1] }
      if (segments.length >= 2) {
        tier.provider = segments[0]
        tier.model = segments.slice(1).join('/')
      }
      tier.effort = effort
      return tier
    }
    // fail-closed：三段式形态残缺（provider/model 或 effort 为空）→ 原文保留、不臆造，
    // 由调用方把 warning 记入 parseWarnings（解析失败不静默）。
    return { modelTier: text, warning: '括号三段式残缺（provider/model 或 effort 为空），已按原文保留模型档' }
  }
  return { modelTier: text }
}

/**
 * 解析计划正文中的「计划结构：」段。
 * @param {string} planText 计划原文（exit_plan_mode 提交的 plan）
 * @returns {{nodes: Array<{id: string, stage: number, worker: string, modelTier: (string|undefined), summary?: string, effort?: string, provider?: string, model?: string, deps: Array<string>}>, edges: Array<{from: string, to: string}>, parseWarnings: Array<string>}|null}
 *   解析不到「计划结构：」段（或输入非字符串/空）→ null；段存在但行全非法 → 空 nodes + warnings。
 *   effort / provider / model 仅在括号写成「provider/model·effort=xx」三段式时出现（键缺席 = 旧形态）。
 *   summary（F9）仅在括号后确有非空职责文本时出现；无摘要的旧写法键缺席（不是空串）。
 */
export function parsePlanWorkflow(planText) {
  try {
    if (typeof planText !== 'string' || planText === '') return null
    const headerAt = planText.indexOf(STRUCTURE_HEADER)
    if (headerAt < 0) return null
    // 节点表 = 引导词之后到下一个空行/段落为止的行集合（保守：取引导词后的全部非空行，
    // 但只认「阶段N：」开头的行；其它行不算节点，也不当非法计警告——段落外的散文不该被惩罚）。
    const body = planText.slice(headerAt + STRUCTURE_HEADER.length)
    const lines = body.split(/\r?\n/)
    const nodes = []
    const edges = []
    const parseWarnings = []
    /** id → 节点（worker），用于重复检测与依赖校验。 */
    const nodesById = new Map()
    /** 显式依赖子句记账（延迟到全表收完后解析，前向引用才能命中）：{lineNo, ids, names}。 */
    const pendingDeps = []

    // 【容错 2026-12-06 工位A】节点行展开：同一物理行内的多个「阶段N：」按空白/句读边界
    // 切成多个阶段块（用户单行写法照常解析）；换行写法每行恰一块 → 与旧实现逐项等价
    //（零回归）。行首不是「阶段N：」的行仍整行跳过（散文不惩罚，旧口径不变）。
    // 【F4 2026-12-07】Markdown 嵌套列表：`- 阶段N（标签）` 开启阶段（记录缩进与阶段级
    // 依赖）；其下缩进更深的列表项翻译为「阶段N：…」节点块（每个子项一块，警告沿用
    // 子项自己的物理行号）；列表区域结束（同级或更浅的非阶段项）= 散文，静默跳过。
    // 两种写法共用同一套子句 / 依赖 / 括号判据——同一语义解析出的 workflow 等价。
    const stageBlocks = []
    /** 已开启的列表阶段行（含尚无子项的）：收尾时据此判「无工位项」并挂阶段级依赖。 */
    const listStageRows = []
    /** 当前打开的列表阶段（null = 不在列表节点区内）。 */
    let listStage = null
    /** 围栏代码块状态（F8）：开栏行号（0 = 不在块内）与开栏反引号数（闭栏须不少于它）。 */
    let fenceOpenLineNo = 0
    let fenceBackticks = 0
    for (let i = 0; i < lines.length; i += 1) {
      const rawLine = String(lines[i] ?? '')
      const line = rawLine.trim()
      // 【F8 2026-12-07 双表示】围栏代码块 = 人读缩进树（展示层不是数据层）：
      // 块内行一律跳过（不产节点、不建边、不进 warnings）；只有反引号数不少于开栏的
      // 闭栏行结束块内态。判断放在所有解析判据之前，块内的「- 阶段N」「阶段N：」等
      // 文本因此不会被误当数据行。
      if (fenceOpenLineNo !== 0) {
        const closeMatch = rawLine.match(FENCE_CLOSE)
        if (closeMatch !== null && closeMatch[1].length >= fenceBackticks) {
          fenceOpenLineNo = 0
          fenceBackticks = 0
        }
        continue
      }
      // 开栏行：先结束列表区（围栏行属散文行，F5 判据 b），再进入块内态。
      const fenceOpenMatch = rawLine.match(FENCE_OPEN)
      if (fenceOpenMatch !== null) {
        fenceOpenLineNo = i + 1
        fenceBackticks = fenceOpenMatch[1].length
        listStage = null
        continue
      }
      // 【F5 列表区终止判据 a】空行：结束列表区（其后缩进更深的 bullet 一律按散文跳过）。
      if (line === '') {
        listStage = null
        continue
      }
      // 列表项用**保留行首缩进**的原文匹配（缩进 = 阶段/工位的层级信号）；
      // 旧「阶段N：」判据仍用 trim 后的行（零回归）。
      const itemMatch = rawLine.replace(/[ \t]+$/, '').match(MD_LIST_ITEM)
      if (itemMatch !== null) {
        const indent = indentWidthOf(itemMatch[1])
        const content = itemMatch[2].trim()
        if (content === '') continue
        const stageMatch = content.match(MD_STAGE_ITEM)
        if (stageMatch !== null) {
          const stageNo = Number.parseInt(stageMatch[1], 10)
          const label = (stageMatch[2] ?? stageMatch[3] ?? '').trim()
          const labelDeps = stageLabelDepsOf(label)
          listStage = {
            lineNo: i + 1,
            stage: stageNo,
            indent,
            depsText: labelDeps,
            nodeIds: [],
          }
          if (!Number.isFinite(stageNo) || stageNo <= 0) {
            parseWarnings.push('第 ' + (i + 1) + ' 行：列表阶段行阶段序号非法（' + content + '），已跳过')
            listStage = null
          } else {
            listStageRows.push(listStage)
          }
          continue
        }
        if (MD_STAGE_LIKE.test(content)) {
          parseWarnings.push('第 ' + (i + 1) + ' 行：列表阶段行无法解析（' + content + '），已跳过')
          continue
        }
        if (listStage !== null && indent > listStage.indent) {
          // 缩进更深的列表项 = 该阶段的工位行（原文交给旧子句判据，绝不第二套解析）
          stageBlocks.push({ lineNo: i + 1, stage: listStage.stage, rest: content, listStage })
          continue
        }
        // 【F5 列表区终止判据 d】缩进回退到阶段行同级或更浅：列表节点区结束，
        // 该列表项及其后（未重新开启阶段前的）列表项都按散文静默跳过。
        listStage = null
        continue
      }
      // 【F5 列表区终止判据 b / c】非列表项的散文行（含「写入范围：」「验收标准：」等
      // 章节标题）与旧写法「阶段N：」行都结束列表区——列表写法与旧写法段落互不续接，
      // 段落之外再深的 bullet 也不再产节点（不进 nodes、不建边、不继承阶段依赖）。
      listStage = null
      if (line.match(STAGE_LINE_PREFIX) === null) continue // 非「阶段N：」行：不是节点行，跳过不计警告
      const chunks = splitStageLine(line)
      for (const chunk of chunks) {
        stageBlocks.push({ lineNo: i + 1, stage: chunk.stage, rest: chunk.rest, listStage: null })
      }
    }
    // 【F8 2026-12-07】未闭合围栏 fail-closed：到文末一律视为块内（上面的循环已跳过其
    // 全部行，不产节点 / 不建边），并记一条 parseWarnings —— 格式错误不静默，也不臆造。
    // 行号沿用本文件既有 parseWarnings 口径（以「计划结构：」引导行为第 1 行的相对行号，
    // 与 §10d/§13 的既有警告同款；不改既有口径，避免既有断言漂移）。
    if (fenceOpenLineNo !== 0) {
      parseWarnings.push('第 ' + fenceOpenLineNo + ' 行：未闭合代码块（至文末视为块内），已跳过')
    }
    // 列表阶段行记账（阶段级依赖的宿主对象；节点在下面的主解析循环里回填 nodeIds）。
    for (const block of stageBlocks) {
      const lineNo = block.lineNo
      const stage = block.stage
      if (!Number.isFinite(stage) || stage <= 0) {
        parseWarnings.push('第 ' + lineNo + ' 行：阶段序号非法，已跳过')
        continue
      }
      // rest = 去掉「阶段N：」前缀后的阶段块内容（换行写法 = 旧口径的「工位A(档) → …」原文）
      let rest = block.rest

      // 按子句拆分：「；」/「;」是子句分隔（不是链延续）——每个子句独立解析，
      // 子句内的「→」才是顺序依赖，子句尾的「依赖 X、Y」只作用于该子句的工位。
      const clauses = rest.split(/；|;/).map((s) => s.trim()).filter((s) => s !== '')
      if (clauses.length === 0) {
        parseWarnings.push('第 ' + lineNo + ' 行：无工位名，已跳过')
        continue
      }

      for (const clause of clauses) {
        // 拆显式依赖子句（「依赖 X、Y」取子句内第一处，其后内容一并归入依赖列表）；
        // 【F4】依赖正文共用 parseDepsTextOf：顿号/逗号/空白分隔 + 「阶段N 全部」占位。
        let declaredDeps = []
        let declaredStageAll = []
        let chainPart = clause
        const depsMatch = clause.match(DEPS_CLAUSE)
        if (depsMatch !== null) {
          chainPart = clause.slice(0, depsMatch.index).trim()
          const parsedDeps = parseDepsTextOf(depsMatch[1])
          declaredDeps = parsedDeps.names
          declaredStageAll = parsedDeps.stageAll
        }

        // 子句内按「→」拆成有序工位项：箭头两侧按顺序产生顺序依赖（链）
        const segments = chainPart.split('→').map((s) => s.trim()).filter((s) => s !== '')
        if (segments.length === 0) {
          parseWarnings.push('第 ' + lineNo + ' 行：子句无工位名（' + clause + '），已跳过')
          continue
        }

        const clauseIds = []
        for (const segment of segments) {
          WORKER_ITEM.lastIndex = 0
          const itemMatch = WORKER_ITEM.exec(segment)
          if (
            itemMatch === null || itemMatch[1] === undefined || itemMatch[1] === ''
            // 工位项必须从段首起匹配（锚定）：括号/箭头开头 = 结构残缺，不算工位名
            || itemMatch.index !== 0
          ) {
            parseWarnings.push('第 ' + lineNo + ' 行：工位项无法解析（' + segment + '），已跳过')
            continue
          }
          const worker = itemMatch[1]
          const tier = parseBracketTierOf(itemMatch[2])
          const modelTier = tier.modelTier
          // 【F9 2026-12-08】可选一句话职责（像任务板 subject）：摘要 = 工位项之后、
          // 「依赖」子句之前的剩余文本（依赖子句已在本子句入口按 DEPS_CLAUSE 切走）。
          // 无摘要旧写法零回归：摘要为空 → summary 键缺席（不是空串）；无括号的工位项
          // 不猜测摘要（fail-closed：没有闭括号就没有「括号后」位置，散文仍按旧口径忽略）。
          const summary = itemMatch[2] === undefined ? '' : segment.slice(itemMatch[0].length).trim()
          // fail-closed：括号三段式残缺不静默（原文保留 + parseWarnings，绝不臆造 effort）
          if (tier.warning !== undefined) parseWarnings.push('第 ' + lineNo + ' 行：' + tier.warning)
          const id = refIdOf(worker)
          // 同名工位重复出现：保留首见（节点 id 唯一），后见记警告（不臆造第二个节点）
          if (nodesById.has(id)) {
            parseWarnings.push('第 ' + lineNo + ' 行：工位 ' + worker + ' 重复出现，保留首见节点')
            if (!clauseIds.includes(id)) clauseIds.push(id) // 顺序依赖链仍要接上
          } else {
            const node = { id, stage, worker, modelTier, deps: [] }
            if (tier.provider !== undefined) node.provider = tier.provider
            if (tier.model !== undefined) node.model = tier.model
            if (tier.effort !== undefined) node.effort = tier.effort
            // 【F9 2026-12-08】摘要只在非空时设键（键缺席 = 旧形态；绝不写空串冒充摘要）。
            if (summary !== '') node.summary = summary
            nodes.push(node)
            nodesById.set(id, node)
            clauseIds.push(id)
            // 【F4】列表阶段行记账：阶段级「依赖 阶段N 全部」等要能展开到该阶段全部节点。
            if (block.listStage !== null) block.listStage.nodeIds.push(id)
          }
        }

        // 子句内顺序依赖：B 依赖 A（→ 链，按出现顺序，不跨子句延续）
        for (let k = 1; k < clauseIds.length; k += 1) {
          edges.push({ from: clauseIds[k - 1], to: clauseIds[k] })
        }

        // 显式依赖：「依赖 X、Y」→ 该子句全部工位各自依赖 X、Y（跨阶段/同阶段同款语义）。
        // 【Issue#7 W5】此处不再立即落边：先记账，待全表节点收齐后统一解析。
        // 计划常把依赖写在被引用工位所在行之前（前向引用），立即查表会把合法引用误判成
        // 「依赖不在节点表中」——M1 实证缺口（「依赖 A、B、C、D」只落 1 条边 + 3 条警告）。
        if (declaredDeps.length > 0 || declaredStageAll.length > 0) {
          // 【F4】stageAll（「依赖 阶段N 全部」占位）单独挂字段，不动 names 的记账形态。
          // 【F5 2026-12-07 审计 A2 P2-1】M79 变异锚的 find 串必须落在**代码行**里：
          // F4 重构时该串被搬进注释（注释行里的同形串让 --check-anchors 报假绿、
          // --only=M79 实测 0/1 未抓到），现恢复为「先 push 再补 stageAll」的写法，
          // 使 find 串（names 字段 + 对象闭合）逐字出现在 push 实参中且全文件仅此一处。
          pendingDeps.push({ lineNo, ids: clauseIds.slice(), names: declaredDeps })
          pendingDeps[pendingDeps.length - 1].stageAll = declaredStageAll
        }
      }
    }

    // 【F4】列表阶段行的阶段级依赖（阶段行标签里的「依赖 …」，含「依赖 阶段N 全部」）：
    // 等阶段内节点收齐后记账（对阶段内每个工位生效）；该阶段无工位项 → 警告、不落边。
    for (const stage of listStageRows) {
      if (stage.nodeIds.length === 0) {
        parseWarnings.push('第 ' + stage.lineNo + ' 行：列表阶段行无工位项，已跳过')
        continue
      }
      if (stage.depsText === '') continue
      const parsedStageDeps = parseDepsTextOf(stage.depsText)
      if (parsedStageDeps.names.length === 0 && parsedStageDeps.stageAll.length === 0) {
        parseWarnings.push('第 ' + stage.lineNo + ' 行：阶段行依赖子句为空，已忽略')
        continue
      }
      pendingDeps.push({
        lineNo: stage.lineNo,
        ids: [...new Set(stage.nodeIds)],
        names: parsedStageDeps.names,
        stageAll: parsedStageDeps.stageAll,
      })
    }

    // 第二遍：显式依赖落边（全表节点已收齐，前向引用可命中；引用名形态放宽见 resolveDepIdOf）。
    // 解析不到的依赖仍记 parseWarnings（绝不臆造边、绝不臆造节点）；自依赖静默忽略。
    // 【F4】「依赖 阶段N 全部」→ 展开为该阶段全部节点 id（全表收齐后可判定）；
    // 该阶段无节点（或阶段号不存在）→ parseWarnings，绝不臆造边。
    const stageIdsOf = new Map()
    for (const node of nodes) {
      if (!stageIdsOf.has(node.stage)) stageIdsOf.set(node.stage, [])
      stageIdsOf.get(node.stage).push(node.id)
    }
    for (const pending of pendingDeps) {
      const expandedNames = pending.names.slice()
      for (const stageNo of pending.stageAll ?? []) {
        const stageIds = stageIdsOf.get(stageNo) ?? []
        if (stageIds.length === 0) {
          parseWarnings.push('第 ' + pending.lineNo + ' 行：依赖 阶段' + stageNo + ' 全部 无法判定（该阶段无节点），已忽略')
          continue
        }
        expandedNames.push(...stageIds)
      }
      for (const id of pending.ids) {
        for (const name of expandedNames) {
          const dep = resolveDepIdOf(name, nodesById)
          if (dep === undefined) {
            parseWarnings.push('第 ' + pending.lineNo + ' 行：依赖 ' + name + ' 不在节点表中，已忽略')
          } else if (dep !== id) {
            edges.push({ from: dep, to: id })
          }
        }
      }
    }

    // 依赖反查表：to → [from,...]（显式依赖与顺序依赖同表）
    const depsByNode = new Map()
    for (const edge of edges) {
      if (!depsByNode.has(edge.to)) depsByNode.set(edge.to, [])
      if (!depsByNode.get(edge.to).includes(edge.from)) depsByNode.get(edge.to).push(edge.from)
    }
    for (const node of nodes) {
      node.deps = depsByNode.get(node.id) ?? []
    }

    return { nodes, edges, parseWarnings }
  } catch {
    return null
  }
}
