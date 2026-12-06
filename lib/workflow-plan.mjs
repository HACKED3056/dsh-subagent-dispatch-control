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
 * 解析计划正文中的「计划结构：」段。
 * @param {string} planText 计划原文（exit_plan_mode 提交的 plan）
 * @returns {{nodes: Array<{id: string, stage: number, worker: string, modelTier: (string|undefined), deps: Array<string>}>, edges: Array<{from: string, to: string}>, parseWarnings: Array<string>}|null}
 *   解析不到「计划结构：」段（或输入非字符串/空）→ null；段存在但行全非法 → 空 nodes + warnings。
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

    for (let i = 0; i < lines.length; i += 1) {
      const raw = lines[i]
      const line = String(raw ?? '').trim()
      if (line === '') continue
      const stageMatch = line.match(STAGE_LINE_PREFIX)
      if (stageMatch === null) continue // 非「阶段N：」行：不是节点行，跳过不计警告
      const stage = Number.parseInt(stageMatch[1], 10)
      if (!Number.isFinite(stage) || stage <= 0) {
        parseWarnings.push('第 ' + (i + 1) + ' 行：阶段序号非法，已跳过')
        continue
      }
      // 去掉「阶段N：」前缀，剩「工位A(档) → 工位B(档)；工位C(档) 依赖 A、B」
      let rest = line.slice(stageMatch[0].length).trim()

      // 按子句拆分：「；」/「;」是子句分隔（不是链延续）——每个子句独立解析，
      // 子句内的「→」才是顺序依赖，子句尾的「依赖 X、Y」只作用于该子句的工位。
      const clauses = rest.split(/；|;/).map((s) => s.trim()).filter((s) => s !== '')
      if (clauses.length === 0) {
        parseWarnings.push('第 ' + (i + 1) + ' 行：无工位名，已跳过')
        continue
      }

      for (const clause of clauses) {
        // 拆显式依赖子句（「依赖 X、Y」取子句内第一处，其后内容一并归入依赖列表）
        let declaredDeps = []
        let chainPart = clause
        const depsMatch = clause.match(DEPS_CLAUSE)
        if (depsMatch !== null) {
          chainPart = clause.slice(0, depsMatch.index).trim()
          declaredDeps = depsMatch[1]
            .split(/[、,，;；\s]+/)
            .map((s) => s.trim())
            .filter((s) => s !== '')
        }

        // 子句内按「→」拆成有序工位项：箭头两侧按顺序产生顺序依赖（链）
        const segments = chainPart.split('→').map((s) => s.trim()).filter((s) => s !== '')
        if (segments.length === 0) {
          parseWarnings.push('第 ' + (i + 1) + ' 行：子句无工位名（' + clause + '），已跳过')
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
            parseWarnings.push('第 ' + (i + 1) + ' 行：工位项无法解析（' + segment + '），已跳过')
            continue
          }
          const worker = itemMatch[1]
          const modelTier = itemMatch[2] !== undefined && itemMatch[2] !== '' ? itemMatch[2] : undefined
          const id = refIdOf(worker)
          // 同名工位重复出现：保留首见（节点 id 唯一），后见记警告（不臆造第二个节点）
          if (nodesById.has(id)) {
            parseWarnings.push('第 ' + (i + 1) + ' 行：工位 ' + worker + ' 重复出现，保留首见节点')
            if (!clauseIds.includes(id)) clauseIds.push(id) // 顺序依赖链仍要接上
          } else {
            const node = { id, stage, worker, modelTier, deps: [] }
            nodes.push(node)
            nodesById.set(id, node)
            clauseIds.push(id)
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
        if (declaredDeps.length > 0) {
          pendingDeps.push({ lineNo: i + 1, ids: clauseIds.slice(), names: declaredDeps })
        }
      }
    }

    // 第二遍：显式依赖落边（全表节点已收齐，前向引用可命中；引用名形态放宽见 resolveDepIdOf）。
    // 解析不到的依赖仍记 parseWarnings（绝不臆造边、绝不臆造节点）；自依赖静默忽略。
    for (const pending of pendingDeps) {
      for (const id of pending.ids) {
        for (const name of pending.names) {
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
