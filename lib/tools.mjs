/**
 * 三个 ToolDefinition（check_subagent_selection / suggest_concurrency / send_interrupt）
 * + buildReport + 确认卡（工具定义与其私有 helper）。
 *
 * 从 lib/index.js 原样搬出，函数体逐字未改。
 *
 * v10（2026-11-25，N3 决策工具链合并工位）：
 *   ① SEC-B-01 撤销接线：answered && !concurrencyApproved → revokeConcurrencyConfirmation
 *      （同轮「最近答复」撤销既有授权，写序见 execute 内注释）；
 *   ② 确认卡判断先行：detail 首行 = 四维结论一句话 + 推荐 + 理由（自有设计④）；
 *   ③ 不派发主动推荐：single 四维都低时推荐项 description 写劝退理由（自有设计①）；
 *   ④ 并发数三档选项（下限/中位/上限，推荐下限；偏好可覆盖推荐档）+ 偏好两层**读取**
 *      （~/.dsh/subroute.json 全局 + <workspace>/.dsh/subroute.json 工作区覆盖，
 *      读序工作区 > 全局 > 无；**写入只落工作区层**，全局层保留为只读回退；
 *      仍逐次问不免除；fs 读写 try/catch 静默降级）。
 *
 * 【变更 2026-11-27 档位配置】（/tier 编辑档位模型，lane T1 交付 tier-config.mjs）：
 *   ① resolveModelTierOf 读本会话档位绑定（readTierConfig(sessionKeyOf(agent))）合并进
 *      档位策略 —— /tier 深度 绑定的模型用于「强模型」档解析（显式绑定 > 白名单启发式）；
 *   ② 第二问 detail 首句披露当前深度思考模型（绑定 → 「当前深度思考模型：provider/model」；
 *      未绑定 → 「深度思考模型未设置（可先 /tier 深度 选择）」）；选项顺序/标签零改动。
 * 【变更 2026-11-27 badge 绑定并读】01 徽标「深度思考代理模型」二级菜单把选择写进
 *   徽标宿主会话表条目（deepProvider/deepModel/deepEffort）；档位解析与披露改为
 *   readTierBindings（badge UI 绑定）+ readTierConfig（/tier 命令）按序合并 ——
 *   tier-config 优先于 badge，读取失败/无会话键各自静默降级（硬约束第 4 条）。
 */

import { scoreTask, analyzeTask, buildReasoningBrief, reasoningPlanOf, planVerdictOf, verdictForConcurrency } from './concurrency.mjs'
import { concurrencyModeLabel } from './messages.mjs'
import { buildReasoningConcurrencyReport } from './report.mjs'
import { teamEnabled, readUiSelection, sessionKeyOf, hasDiscoveryTool } from './services.mjs'
// 【1.3.0-dev 并发判断会话级开关】关态短路：suggest_concurrency 入口先问状态层
// （按会话读 settings 会话表的 dispatchFlow 字段，默认关）。关态下不评分、不弹卡、
// 不进 plan-first、不写任何状态，直接返回固定引导文本（单一文案常量见下方）。
// 依赖方向：tools → flow-state → services，静态图无环（flow-state 只 import services）。
import { flowEnabledOf } from './flow-state.mjs'
import { readAllowedModels, allowedRoutesFrom } from './projection.mjs'
import { resolveChildRoute, parentRouteOf, formatRoute, resolveEffectiveRoute } from './route.mjs'
// §26.20（路由偏离审计修 2）：派发实例「路由固化」探测复用 inject.mjs 的三态判据。
// 依赖方向 tools → inject：inject.mjs 只 import services / route / tier-state / projection，
// 不 import tools.mjs，静态图单向无环。
import { routeInstanceProbe } from './inject.mjs'
// W4-27：提问通道原语（ASK_TIMEOUT_MS / askWithDeadline）搬到最底层 lib/facts-store.mjs ——
// command.mjs 也要用它，留在本模块会让「命令（入口层）→ 工具大模块」的分层倒置继续存在。
// 本地仍需绑定这两个名字（本文件内部直接调用），并在下方原样 re-export 保持旧导入面
// （test.mjs 仍从 './lib/tools.mjs' 取 askWithDeadline）。
import { ASK_TIMEOUT_MS, askWithDeadline } from './facts-store.mjs'
import { markConcurrencyConfirmed, markConcurrencyUnavailable, recordDecisionEpoch, revokeConcurrencyConfirmation, readLedgerSnapshotByKey, unfinishedAgentsOfSnapshot } from './gate.mjs'
// V-INT（批次 2 / B2-1）：中断标志的**唯一**状态源在 gate.mjs（与确认纪元同表纪律）。
// tools.mjs 只负责「解析目标 + 写标志 + 发消息 + 出回执」，不持有第二份标志表。
import { setInterruptFlag } from './gate.mjs'
// 【变更 2026-11-28 启动恢复检查】自检报告的「未完成子代理」段：台账快照 + 未完成判定
// 都取自 gate.mjs（单一真相源），本模块只做「读取 + 渲染」，不持第二份台账状态。
// ═══ 档位路由显式化（第二波，2026-11-27）═══
// tier-policy.mjs（第一波交付）：档位 → 白名单路由的**纯函数**单一真相源（resolveTierRoute）；
// tier-state.mjs（另一 lane 交付）：已确认档位的纯内存会话状态（recordConfirmedTier）——
// 用户在第二问里真实选定档位后按会话记录，供 inject.mjs 在委派前读取（第二优先级来源）。
import { resolveTierRoute, defaultTierPolicy } from './tier-policy.mjs'
import { readConfirmedTier, recordConfirmedTier } from './tier-state.mjs'
// 【变更 2026-11-27 档位配置】/tier 编辑档位模型（lane T1 交付 tier-config.mjs）：
// 本会话档位绑定的**唯一读取口**——用户经 /tier 写进配置的档位 → 路由绑定（deep/
// standard/cheap → {provider,model,effort?}），读取失败/未设置返回 undefined。
// resolveModelTierOf 在白名单策略之上合并它，使「/tier 深度 绑定的模型」
// 用于确认卡第二问的「强模型」档解析。
// 【变更 2026-11-27 badge 绑定并读】01 徽标新增的「深度思考代理模型」二级菜单把选择
// 写进徽标宿主会话表条目的 deepProvider/deepModel/deepEffort（badge-sync.readTierBindings
// 读取）——tools.mjs 的档位解析必须看到这层 UI 绑定，合并序见 resolveModelTierOf。
import { readTierConfig } from './tier-config.mjs'
import { readTierBindings } from './badge-sync.mjs'

// 【变更 2026-11-27 plan-first】并发必须先经官方 plan mode：计划意图 / 计划批准
// 的唯一状态源在 plan-gate.mjs（纯内存、零 I/O），本模块只做读取与引导文案。
import { notePlanIntent, readPlanApproval, consumePlanApproval } from './plan-gate.mjs'

/**
 * ── 并发偏好两层持久化（N3 子项四；自有设计③「偏好接缝」，2026-11-25）──
 *
 * 内联说明：本实现原为独立 lib/preference.mjs，因 integration §14.1 的
 * 「lib/ 源文件集合精确等于 21 个」结构护栏（四套不可改套件之一，断言冻结）
 * 而内联进 tools.mjs —— 文件集护栏的本意是「新文件漏建 / 废弃文件残留」会被
 * 源码扫描静默缩水，新增非必要文件即触发；偏好逻辑属于确认卡的私有支撑，
 * 内联在语义上也成立（唯一消费者是本模块）。
 *
 * 两层文件（Node fs 同步读写，全部 try/catch 静默降级）：
 *   · 全局：~/.dsh/subroute.json        —— 用户跨项目的一般偏好
 *   · 工作区：<workspace>/.dsh/subroute.json —— 项目级覆盖（本插件按工作目录作用）
 * 读序：工作区 > 全局 > 无。读到偏好时，确认卡的推荐路数取偏好值（卡片标注来源），
 * **仍逐次问不免除** —— 历史设计的教训：会话级沿用会让默认档在长会话里被静默
 * 固化、绕过用户（早前确认 ≠ 现在确认）；偏好只省「重复点选」，不省「被问到」。
 *
 * 形状：{ concurrency: <正整数>, updatedAt: <ISO 时间串> }；其余字段忽略。
 * 写入时机：用户在确认卡上确认并发（concurrencyApproved === true）时记录该次路数。
 * 降级纪律：读不到 / 解析失败 / 形状不符 / 无 agent 会话 → 返回 undefined；
 * 写失败（磁盘只读 / 目录不可建 / JSON 序列化失败）→ 静默放弃。偏好只是推荐项
 * 的取值来源，任何 I/O 失败都绝不影响确认卡 / 闸的本体行为。
 */

export { ASK_TIMEOUT_MS, askWithDeadline }

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, dirname, resolve, relative, isAbsolute } from 'node:path'
import { homedir } from 'node:os'

/**
 * 全局层根目录：DSH_SUBROUTE_HOME 环境变量优先（测试接缝 + 部署可重定向），
 * 未设置回落 os.homedir()。测试通过它把两层偏好整体重定向到临时目录，
 * 绝不读写真实 ~/.dsh/subroute.json（否则测试自身会把偏好写进全局层，
 * 污染同机其它套件的「无偏好」前置——integration/functional 冻结断言依赖无偏好）。
 */
function globalPreferencePath() {
  const home = typeof process.env.DSH_SUBROUTE_HOME === 'string' && process.env.DSH_SUBROUTE_HOME !== ''
    ? process.env.DSH_SUBROUTE_HOME
    : homedir()
  return join(home, '.dsh', 'subroute.json')
}

/**
 * 工作区层：<workspace>/.dsh/subroute.json。
 *
 * workspace 的判定纪律（防御式，取不到即放弃工作区层）：
 *   · 只认 agent **显式携带**的工作区路径：agent.cwd / workingDirectory /
 *     workspaceDirectory / session.cwd / session.directory / session.workspace。
 *   · **不回退 process.cwd()**：宿主进程 cwd 不一定是用户工作区（误写风险），
 *     且测试进程 cwd = 仓库目录，裸 agent 的确认测试会把偏好写进仓库 ——
 *     写侧必须比读侧更保守（读不到偏好只是推荐项回默认，写错位置是真实污染）。
 * @param {object} agent
 * @returns {string|undefined}
 */
function workspacePreferencePath(agent) {
  const root = workspaceRootOf(agent)
  return root === undefined ? undefined : join(root, '.dsh', 'subroute.json')
}

/** 取 agent 显式携带的工作区根（不做任何护栏判定，纯取值）。 */
function workspaceRootOf(agent) {
  const candidates = [
    agent?.cwd,
    agent?.workingDirectory,
    agent?.workspaceDirectory,
    agent?.session?.cwd,
    agent?.session?.directory,
    agent?.session?.workspace,
  ]
  return candidates.find((value) => typeof value === 'string' && value !== '')
}

/**
 * ── A-07（P2，批次内按 P1 处理）：写侧「非项目根」护栏 ──
 *
 * 缺陷：`workspacePreferencePath` 直接拿 `agent.cwd` 拼 `/.dsh/subroute.json`。
 * `agent.cwd` 就是工作区根，而**任何以主目录为工作区启动 DSH 的用户**（极常见
 * 形态）每一次确认都会写 `~/.dsh/subroute.json` —— 从「边缘误操作」变成
 * 「默认行为」。写出的值随后被 `readConcurrencyPreference` 当 `layer:'global'`
 * 命中，影响后续所有项目的推荐档。这违背本模块与 README 的明文契约
 * （「全局层 = 只读回退层，绝不写」）。
 *
 * 仲裁修法（§2.2 判断点 2）：**加写侧护栏，不把偏好从授权链里摘出去** ——
 * 偏好参与闸授权是正确产品语义（卡片首选项 / 问题文本 / 闸授权三者同源），
 * 该修的是「写到哪里」。
 *
 * 判据（保守，宁可少写不可错写）：
 *   · 主目录本身（`homedir()` 或 `DSH_SUBROUTE_HOME` 重定向后的等价根）→ 拒写
 *   · 文件系统根 / 盘符根（`/`、`C:\\`、`\\\\server\\share` 之类）→ 拒写
 *   · 主目录的**祖先**（如 `C:\\Users`）→ 拒写（写进去等于跨项目污染）
 *   · 主目录的**子孙**（`~/repo/foo`）→ **允许**（那是真正的项目目录）
 *
 * 为什么拒「主目录祖先」而不是只拒「等于」：`C:\\Users` 作工作区同样是
 * 「没有项目标记的目录」，写进去会污染该机器上所有用户的所有项目。
 * 判据用 path.relative 而不是字符串前缀，避免 `/home/ab` 误匹配 `/home/abc`。
 *
 * @param {string} root agent 显式携带的工作区根
 * @returns {{allowed: boolean, reason?: string}} 判定结果（reason 供诊断/测试）
 */
function preferenceWriteGuard(root) {
  let resolved
  try {
    resolved = resolve(String(root))
  } catch {
    // 路径非法（含 NUL 等）→ 交给后面的 fs 层自然失败，这里不额外拦
    return { allowed: true }
  }
  // 文件系统根 / 盘符根：resolve('C:\\') 之后 relative 到自身为空串
  if (resolve(resolved, '..') === resolved) return { allowed: false, reason: 'filesystem-root' }

  let home
  try {
    home = resolve(typeof process.env.DSH_SUBROUTE_HOME === 'string' && process.env.DSH_SUBROUTE_HOME !== ''
      ? process.env.DSH_SUBROUTE_HOME
      : homedir())
  } catch {
    home = undefined
  }
  if (home === undefined || home === '') return { allowed: true }

  const toHome = relative(resolved, home)
  // 相等：resolved 就是主目录
  if (toHome === '') return { allowed: false, reason: 'home-dir' }
  // resolved 是主目录的祖先：home 在 resolved 之内
  const homeInsideResolved = toHome !== '' && !toHome.startsWith('..') && !isAbsolute(toHome)
  if (homeInsideResolved) return { allowed: false, reason: 'home-ancestor' }
  return { allowed: true }
}

/**
 * 读单层偏好文件：不存在 / 读取失败 / 解析失败 / 形状不符 → undefined（静默）。
 * @param {string} file
 * @param {'workspace'|'global'} layer 命中时回传的层名（确认卡来源标注用）
 * @returns {{concurrency: number, updatedAt: string, source: string, layer: string}|undefined}
 */
function readPreferenceFile(file, layer) {
  try {
    const raw = readFileSync(file, 'utf8')
    const parsed = JSON.parse(raw)
    // ── A-30（P3）：读侧同样严格 —— 只认 JSON number 且为正整数 ──
    //
    // 旧实现 `Number(parsed?.concurrency)` 接受 true→1、"3"→3、2.9→2（R1-P3-4）。
    // 文件头契约写的是「形状不符 → 返回 undefined」，宽松转换与之矛盾。
    // 注意 JSON.parse 出来的 number 与 JS number 同型，故 typeof 判定足够；
    // 非整数（2.9）也拒 —— 路数没有小数语义，静默 floor 会让「写 2.9 读 2」
    // 看起来像被接受了。
    const value = parsed?.concurrency
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) return undefined
    return {
      concurrency: value,
      updatedAt: String(parsed?.updatedAt ?? ''),
      source: file,
      layer,
    }
  } catch {
    return undefined
  }
}

/**
 * 读并发偏好：工作区层优先，未命中回退全局层（读序：工作区 > 全局 > 无）。
 * 读侧工作区定位允许 process.cwd() 兜底（宿主通常从工作区根启动；读失败无害）。
 * @param {object} agent 调用方 agent（用于定位工作区层；可为 undefined）
 * @returns {{concurrency: number, updatedAt: string, source: string, layer: string}|undefined}
 */
export function readConcurrencyPreference(agent) {
  const explicit = workspacePreferencePath(agent)
  const workspaceFile = explicit ?? (typeof process.cwd() === 'string' && process.cwd() !== ''
    ? join(process.cwd(), '.dsh', 'subroute.json')
    : undefined)
  if (workspaceFile !== undefined) {
    const local = readPreferenceFile(workspaceFile, 'workspace')
    if (local !== undefined) return local
  }
  return readPreferenceFile(globalPreferencePath(), 'global')
}

/**
 * 写并发偏好：**只写工作区层**（且仅当 agent 显式携带工作区路径）。
 *
 * ── 为什么不写全局层（刻意保守，N3 设计取舍 2026-11-25）──
 * 全局层 = 用户主目录下的真实文件（~/.dsh/subroute.json）。确认卡上的一次点选
 * 就写用户主目录，是带副作用的全局状态变更：插件测试套件（本仓库六个套件都走
 * 真实确认链路）会把测试用的路数写进开发者机器的全局层，跨套件、跨项目地
 * 改变后续确认卡的推荐项（实测污染：一轮试跑让四个冻结断言转红）。
 * 因此：写侧只落**项目级**工作区层（作用域可见、可 git-ignore、可删）；
 * 全局层保留为**只读回退**（用户/运维手工放置，或未来宿主暴露可信工作区/
 * 主目录信号后再接线写侧）。读序工作区 > 全局 > 不变；逐次问不变。
 *
 * 失败静默降级：目录不可建 / 磁盘只读 / JSON 序列化失败 → 返回 false，
 * 绝不影响确认主流程。无显式工作区（裸 agent / 测试替身）→ 不写（返回 false）。
 * @param {object} agent 调用方 agent（定位工作区层）
 * @param {number} concurrency 用户确认的路数（非正数忽略）
 * @returns {boolean} 写入成功
 */
export function saveConcurrencyPreference(agent, concurrency) {
  // ── A-30（P3）：严格数值判定，不再走 Number() 宽松转换 ──
  //
  // 旧实现 `Number(concurrency)` 静默接受 true→1、"3"→3、2.9→2、[3]→3，
  // 与本模块明文契约「形状不符 → 放弃」不一致（R1-P3-4 实测四种脏值全部被采纳）。
  // 修法：只认 number 类型本身 + 整数 + 正数。字符串 / 布尔 / 数组一律拒绝 ——
  // 调用方（execute）传的是 confirmation.concurrency（内部算出的 number），
  // 严格化对生产路径零影响，只是把「脏值静默接受」变成「脏值静默拒绝」。
  if (typeof concurrency !== 'number' || !Number.isInteger(concurrency) || concurrency < 1) return false
  const value = concurrency
  const file = workspacePreferencePath(agent)
  if (file === undefined) return false
  // ── A-07：写侧护栏（主目录 / 盘符根 / 主目录祖先 → 拒写）──
  const guard = preferenceWriteGuard(workspaceRootOf(agent))
  if (guard.allowed !== true) return false
  try {
    const payload = JSON.stringify({ concurrency: Math.floor(value), updatedAt: new Date().toISOString() })
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, payload, 'utf8')
    return true
  } catch {
    // 静默降级：偏好写入绝不影响确认主流程
    return false
  }
}

/**
 * ── A-02（P1）：任务描述硬上限（码点）──
 *
 * 为什么必须有：`suggest_concurrency` 的 description 自己鼓励「描述越具体判断越准」，
 * 粘贴目录树 / minified JS / base64 是**正常用法**；而 FILE_TOKEN_RE 的嵌套量词
 * 在无分隔长 token 上是 O(n²)（修前 20KB 单正则 162–490ms，叠加 scoreTask 内部
 * 三处重复扫描 ×3.5 即 R3 实测 86.6s / R2 实测 46.9s 的全局冻结）。插件与宿主
 * 同进程，同步回溯期间整个 DSH 主进程停摆 —— 这不是「慢」，是全局失效。
 *
 * 20000 码点的选取：本仓最长的冻结语料 177 码点，真实任务描述极少过千；
 * 20KB 是修前曲线开始进入百毫秒级的拐点。限长取「足够宽松到永不误伤正常用法」
 * 而不是「刚好够用」，避免把性能防护变成功能阉割。
 */
const MAX_TASK_CHARS = 20000

/**
 * V-INT：send_interrupt 的 reason 长度上限（码点）。
 *
 * 理由会**原样**进两个面：子代理的 tool result 提示文本 + 本会话 ledger.jsonl 的
 * 一行中断记账。两个面都要求有界——提示文本会进模型上下文（超长理由等于替调用方
 * 往子代理上下文里灌内容），记账行会无界增长（JSONL 是追加文件，一行一条，永不回收）。
 * 1000 码点足够写清「为什么停」（真实用法通常一句话），又远小于任何上下文预算。
 * 与 MAX_TASK_CHARS 同一套入口截断纪律：截断而非抛错，并在回执里如实标注已截断。
 */
const MAX_INTERRUPT_REASON_CHARS = 1000

/**
 * A-02：截断标注。超长输入被入口截到 MAX_TASK_CHARS 后，输出尾部补一行提示，
 * 让模型明确知道「这份建议只基于前 N 码点」，而不是误以为覆盖了全文。
 *
 * 只在真的截断时追加 —— 正常调用（99.99%）的输出逐字不变，
 * 冻结 golden / 逐字结构断言（如 integration §16.10 的「覆盖版 6 行」）零影响。
 * @param {string} text 报告正文
 * @param {boolean} truncated 入口是否发生过截断
 * @returns {string}
 */
function withTruncationNotice(text, truncated) {
  if (truncated !== true) return text
  return text + '\n\n（输入超长：任务描述已按前 ' + MAX_TASK_CHARS + ' 个字符评分，'
    + '建议仅基于这段开头；如需全文判断请拆成多条任务。）'
}

/** F14（P3）：按码点安全截断，绝不劈开 UTF-16 代理对。 */
function truncateSafe(value, max) {
  const chars = Array.from(String(value ?? ''))
  return chars.length > max ? chars.slice(0, max).join('') + '…' : chars.join('')
}

/** F8（P2）：把任务原文压成单行，避免多行任务污染「任务：」行。 */
function oneLine(value) {
  return String(value ?? '').replace(/\s*[\r\n]+\s*/g, ' ').trim()
}

/* ── 【变更 2026-11-28 plan-first 携带并发判断】/plan 种子文本 ──────────
 *
 * 背景：官方 /plan 命令（dsh-plan-mode lib/index.js:196-236）在 message 非空时
 * 除了 set(agent, true) 还会 agent.steer(任务消息)——旧的空参 '/plan' 只开模式
 * 不注入任务，模型进了计划模式却不知道「要计划什么 / 建议拆几路」。本构造器把
 * 「原任务 + 并发建议 + 依据 + 结尾句」压成单行种子，随 '/plan ' 一起进命令入口。
 *
 * 纯函数（无 I/O、无状态）：tools.mjs 计划闸与 test-plan-gate 单测共用同一实现，
 * 避免测试复制格式导致漂移。导出仅为可测性（与 truncateSafe 同款纪律）——
 * 「空 task 占位」分支经 execute 不可达（入口对空 task 先抛错），只能单测直达。
 */

/** 种子文本码点上限：整段（不含 '/plan ' 前缀）最多 2000 码点，超长截断不加省略号。 */
export const PLAN_SEED_MAX_CHARS = 2000

/**
 * Issue#2（提醒式闭环）：共享任务领取纪律句（单一文案源）。
 *
 * 背景：root 建了共享任务却不在派发 prompt 里写 task id，子代理不 claim、完成后也不
 * complete，面板长期 pending（实测 task-57/58）。修法是**提醒式**：在计划模式入口把
 * 「prompt 第一条写明领取 task-XXX（claim），完成后 complete」送到模型眼前；本插件
 * 绝不替模型改任务状态（任务板仍只由模型 / 用户操作）。
 *
 * 三处可见面共用同一句：planSeedLineOf 种子行（固定尾位）+ suggest_concurrency /
 * /dispatch 的计划模式回执 + dispatch-gate 放行回执（同款句式，task-XXX 换成具体 id）。
 * 文案纪律：中文、无 emoji、不加感叹号。
 *
 * 【变更 2026-12-05 Issue#6 A0 执行者分层】追加执行者分工句（既有两句一字不动，只追加）：
 * 产品契约是「主模型 = 决策 + 审查；一切代码修改与生成 = 子代理」。Issue#3/#4 收尾实测
 * 主模型亲做吞掉已批准的路数，根因之一是派发纪律只讲「领任务」不讲「谁实现」。
 * 因此纪律句补「实现类工作归 worker，lead 只留审批/仲裁/合并/单行修复」。
 * 注意：lib/dispatch-gate.mjs:497 有一份**逐字副本**（两模块不互相 import，改文案须两处同步，
 * 该文件不在本工位写域 —— 已写入交付报告的交界清单）。
 */
export const TASK_CLAIM_DISCIPLINE = '派发 prompt 第一条写明领取 task-XXX（claim），完成后 complete；spawn 后可 reassign 归属。实现类工作归 worker，lead 只留审批/仲裁/合并/单行修复。'

/**
 * Issue#6 A0（执行者分层，2026-12-05 用户裁定）：计划正文执行者契约句（单一文案源）。
 *
 * 呈现缺口实测（Issue#3 收尾 4 路、Issue#4 收尾 2 路）：旧种子行只要求写 what
 * （每路任务 / 写入范围）与验收标准，不要求写 who（每路谁执行），主模型亲做吞掉几路
 * 对用户完全不可见 —— 也违背插件「主模型 = 调度 + 仲裁，worker = 实现」的分层设计。
 *
 * 修法（呈现层，提醒式，不强制禁止亲做）：固定追加在结尾句之后，要求逐路写明执行者，
 * 并把 lead 亲做收敛到**四类白名单**（并发卡审批 / 跨工位冲突仲裁 / 合并部署 /
 * 单行仲裁修复），超出白名单须写明理由。纯文案，不写任何状态、不改任务板。
 * 文案纪律：中文、无 emoji、不加感叹号。
 *
 * 【变更 2026-12-05 Issue#6 第二批 A0+】契约补第三维「模型档」（issue #6「补强」段实测）：
 *   ① 显式子路由的 effort 会被官方「路由变化即清除 effort」规则清掉，子代理实际跑模型
 *      默认思考强度，用户却以为派的是 max；
 *   ② 计划卡只有 who（每路执行者）没有 with what（每路 provider/model/effort），
 *      用户审批时看不到各路模型档。
 * 修法：在「每路执行者（…）」后**插入**「及模型档（provider/model/effort）；未写明的路按
 * tier 绑定档执行；」，其余逐字不动（单一文案源、固定尾位、双写副本纪律全部不变）。
 * 「未写明的路按 tier 绑定档执行」给兜底口径：tier 绑定档 = /tier 或徽标「深度思考代理
 * 模型」写下的档位路由（tier-config / readTierBindings 的合并表，见 resolveNamedTierOf）。
 * 预算核对：固定段 116 → 161 码点（rec=8、无依据、不开 claimDiscipline 的实测值），
 * 仍远低于 PLAN_SEED_MAX_CHARS=2000；§5g.7/.8 的 2000 码点边界不受影响（结尾句仍恰在
 * 截断点前收尾，实测命令行长 2006 不变）。
 * 【变更 2026-12-05 Issue#1 M1-W2】其后再追加 PLAN_STRUCTURE_CONTRACT（计划结构契约句，
 * 实测 70 码点）：两契约句合计 191 码点；「§5g.7/.8 不受影响」自本变更为过时口径，
 * 固定段与边界重算见下方 PLAN_STRUCTURE_CONTRACT 与 planSeedLineOf 的预算核对注释。
 */
export const PLAN_EXECUTOR_CONTRACT = '计划正文须写明每路执行者（worker 或 lead 亲做）及模型档（provider/model/effort）；未写明的路按 tier 绑定档执行；lead 亲做仅限并发卡审批、跨工位冲突仲裁、合并部署、单行仲裁修复四类，超出须写明理由。'

/**
 * Issue#1 M1-W2（计划结构呈现契约，2026-12-05）：计划结构契约句（单一文案源）。
 *
 * 目的：W1 的 parsePlanWorkflow 只认计划正文中的「计划结构：」节点表段；若计划从不
 * 出现该段，解析恒为 null，批准回执永远无树。修法是呈现层引导（提醒式，不强制）：
 * 种子行固定追加本句，要求多工位计划附「计划结构」段，并把「批准后回执将展示
 * 阶段-工位-依赖树」写在句尾，让模型知道写这段的回报是什么。
 *
 * 【F4 2026-12-07 用户裁决】结构写法从「行内表」改为 **Markdown 嵌套列表**：
 *   ① 结构要进**计划书本体**（批准前可见）——计划卡由宿主渲染 Markdown，
 *      插件插不进去，但计划正文由模型写；批准后回执再用缩进树复述一遍。
 *      （F4 当时判断「列表在计划卡里就是一棵树」，该判断已被用户实证推翻，
 *      见下方 F8 段：宿主把嵌套列表渲染成普通圆点列表。）
 *   ② 括号里只写模型档、不写批注——用户实证「deepseek-flash·max 显式三件套」这类
 *      内部说明会被树原样显示；本句因此明确「括号内只写模型档（provider/model·effort=xx），
 *      不写其它说明」。
 * 骨架与 lib/workflow-plan.mjs 的解析约定逐字对齐（`- 阶段N（标签）` 开阶段、缩进两格
 * `- 工位(模型档)` 为节点、行尾「依赖 A、B」、「依赖 阶段N 全部」阶段级展开）。
 * 旧写法（换行 / 单行 / 顿号 / 半角逗号 / 括号三段式）仍被解析器兼容，本句只做引导。
 *
 * 【F8 2026-12-07 用户实证】用户实测：计划卡把 Markdown 嵌套列表渲染成普通圆点列表，
 * 视觉上不是树。修法 = **双表示**（只改呈现引导，解析数据面仍是列表）：
 *   ① Markdown 嵌套列表 = 机读骨架（沿用 F4 写法，parsePlanWorkflow 的数据来源）；
 *   ② 紧跟一个 ``` 围栏代码块（等宽字体原样显示，├─/└─/│ 行首前缀不会因宿主渲染
 *      变成圆点或跨行错位）= 人读缩进树，形态与 formatPlanWorkflowTree 输出同构
 *      （阶段行「├─ 阶段N · K 个工位」、子行「│    ├─ 工位（模型档 · effort=xx）」、
 *      行尾「依赖 X、Y」）。
 *   解析器对围栏代码块内的行一律跳过（展示层不是数据层）；未闭合围栏到文末按块内
 *   处理并记 parseWarnings（fail-closed），见 lib/workflow-plan.mjs。
 *   句内树骨架用「／」分隔等价于换行（种子行会被 oneLine 压成单行，不能真换行）。
 *
 * 【F9 2026-12-08 用户提议】树只有工位名/模型档/依赖，看不出每个工位干什么：
 * 句内骨架加**可选一句话职责**示例（列表写法「- 工位A(provider/model·effort=xx)
 * 一句话职责 依赖 A、B」；树写法另行点明「树行同样可在模型档括号后加一句话职责」），
 * 并给出摘要定位（括号后、依赖子句前，可含 task id）。机读列表骨架与人读树骨架的
 * 既有逐字片段全部保留（F8 双表示引导零改动），只在骨架后追加摘要说明。
 *
 * 风格与 PLAN_EXECUTOR_CONTRACT 同款：中文、无 emoji、陈述句、句尾句号——
 * 句号必须有：本句之后可能直接拼接 claimLine（TASK_CLAIM_DISCIPLINE 以「派发」起句），
 * 无句号会粘连成「…依赖树派发 prompt 第一条…」。
 *
 * 预算核对（PLAN_SEED_MAX_CHARS=2000，码点实测；F9 2026-12-08 重算）：
 * PLAN_EXECUTOR_CONTRACT 为 121 码点、本句（含句尾句号）为 494 码点，
 * 两契约句合计 615 码点；种子固定段基线（rec=8、无依据、不开 claimDiscipline）
 * 40 + 121 + 494 = 655 码点，仍远低于 2000（余量 1345 码点）；
 * §5g.7/.8 的 2000 码点边界按 655 重算后仍绿（见 test-plan-gate §5g 注释：
 * 截点仍落在结尾句内部，契约句整体在截点之后）。历史口径：F8 双表示版 413 码点 /
 * 固定段 574；F4 版 213 码点 / 固定段 374；行内表版 70 码点。
 */
export const PLAN_STRUCTURE_CONTRACT = '计划正文含多工位时，建议附「计划结构」段并用双表示：先用 Markdown 嵌套列表写机读骨架（骨架：- 阶段1（标签）／缩进两格 - 工位A(provider/model·effort=xx) 一句话职责 依赖 A、B／- 阶段2（标签，依赖 阶段1 全部）／缩进两格 - 工位B(provider/model·effort=xx) 一句话职责），再紧跟一个 ``` 围栏代码块（等宽字体原样显示，├─/└─/│ 行首前缀不跨行错位）写同构缩进树供人读（树骨架：├─ 阶段1 · 2 个工位／│    ├─ 工位A（model · effort=xx）／│    └─ 工位B（model · 模型默认）  依赖 A／└─ 阶段2 · 1 个工位／     └─ 工位C（model · effort=xx）  依赖 A、B；树行同样可在模型档括号后加一句话职责）。一句话职责 = 括号后、依赖子句前的一句话（可含 task id，如「功能盘点 task-43」），括号内只写模型档（provider/model·effort=xx），不写其它说明；批准后回执将展示阶段-工位-依赖树。'

/**
 * 构造 '/plan ' 种子行（纯函数）。五段：
 *   原任务：{oneLine(task)，空时占位「（用户未提供任务描述）」}
 *   并发建议：{recConcurrency >= 2 ? 'N 路' : '串行（1 路）'}
 *   [推导：{brief0.derivation}] / [判定依据：{brief0.basisBrief}]（有则拼上，没有省略）
 *   请在计划中明确拆分（每路任务/写入范围）与验收标准。（结尾固定句）
 *   {PLAN_EXECUTOR_CONTRACT}（【变更 2026-12-05 Issue#6 A0】执行者契约句：固定追加在
 *    结尾句之后 —— 逐路写明执行者 + lead 亲做四类白名单 + 超出须写理由；
 *    【变更 2026-12-05 Issue#6 第二批 A0+】再加第三维：每路模型档
 *    provider/model/effort + 未写明的路按 tier 绑定档执行）
 *   {PLAN_STRUCTURE_CONTRACT}（【变更 2026-12-05 Issue#1 M1-W2】计划结构契约句：固定追加在
 *    执行者契约句之后 —— 多工位计划建议附「计划结构」段，双表示写法见常量 JSDoc；
 *    【F8 2026-12-07】列表机读 + 紧跟围栏代码块 ├─ 缩进树人读，批准后回执展示阶段-工位-依赖树）
 * [可选第六段] options.claimDiscipline === true 时在**固定尾位**追加 TASK_CLAIM_DISCIPLINE
 *   （Issue#2：计划入口提醒 root 把 task id 写进每路派发 prompt）。默认关闭——历史
 *   golden（四段逐字断言）零漂移；生产两个入口（suggest_concurrency / /dispatch）显式开启。
 *
 * 取舍（Issue#6 A0）：执行者契约句**不走** claimDiscipline 那种「默认关」开关 —— 它是产品
 *   契约的呈现面（Issue#3/#4 两次实测缺口），必须对每一次并发计划生效，否则计划审批卡里
 *   仍看不到 who。代价是默认输出多一段固定文本：test-plan-gate 冻结逐字 golden
 *   （§5g.1 整串相等、§5g.7/.8 固定段码点数）会随之为红，属**测试写域**同步项
 *   （本工位只改实现、不改测试；精确冻结位置见交付报告）。
 *   【变更 2026-12-05 Issue#1 M1-W2】计划结构契约句同款取舍（呈现面必须常开，
 *   否则模型不知道要写「计划结构：」段）：默认输出再增固定文本，§5g golden
 *   同步项同上（W2 工位已同步，期望串仍从契约常量动态拼）。
 *   【F4 2026-12-07】契约句改 Markdown 嵌套列表骨架 + 括号纪律句后为 213 码点
 *   （旧行内表写法 70 码点）。
 *   【F8 2026-12-07】契约句再改**双表示**（列表机读 + 围栏代码块 ├─ 缩进树人读）
 *   后为 413 码点；【F9 2026-12-08】再加可选一句话职责示例后为 494 码点；
 *   预算重算见 PLAN_STRUCTURE_CONTRACT 的预算核对。
 * 整段 oneLine 化；超过 PLAN_SEED_MAX_CHARS 码点按码点截断（不劈代理对、不加省略号——
 * 计划正文另有模型自查，截断只发生在极端超长任务，保开头部分即可）。
 * 追加位置固定在**尾部**：默认段（结尾句 + 执行者契约句 + 计划结构契约句）参与长度
 * 计算，固定段合计 655 码点（rec=8、无依据、不开 claimDiscipline 的实测值；
 * F9 前为 574、F8 前为 374、F4 前为 231、A0 版为 116、A0+ 版为 161、旧版为 40，均远低于 2000 上限，
 * 见 PLAN_STRUCTURE_CONTRACT 的预算核对），远低于 PLAN_SEED_MAX_CHARS；
 * 极端超长任务下尾部先被截去，开头（原任务 / 并发建议）仍在，
 * 代理对安全与截断语义与旧版一字不变。
 * @param {string} task 任务原文（调用点已经过入口 trim；空值在此占位兜底）
 * @param {{recConcurrency: number, brief0?: {derivation?: string, basisBrief?: string}|null}} display
 *   resolvePreferredDisplay 的结果（推荐路数 + 任务简报，单一真相源）
 * @param {{claimDiscipline?: boolean}} [options] claimDiscipline=true 时追加领取纪律句
 * @returns {string} 以 '/plan ' 开头的完整命令行
 */
export function planSeedLineOf(task, display, options = {}) {
  const oneLined = oneLine(task)
  const seedTask = oneLined === '' ? '（用户未提供任务描述）' : oneLined
  const rec = display?.recConcurrency
  const seedLanes = rec >= 2 ? '并发建议：' + rec + ' 路' : '并发建议：串行（1 路）'
  const basisParts = []
  if (typeof display?.brief0?.derivation === 'string' && display.brief0.derivation !== '') basisParts.push('推导：' + display.brief0.derivation)
  if (typeof display?.brief0?.basisBrief === 'string' && display.brief0.basisBrief !== '') basisParts.push('判定依据：' + display.brief0.basisBrief)
  const claimLine = options?.claimDiscipline === true ? TASK_CLAIM_DISCIPLINE : ''
  const seedText = oneLine(
    '原任务：' + seedTask
    + '。' + seedLanes
    + (basisParts.length > 0 ? '。' + basisParts.join('；') : '')
    + '。请在计划中明确拆分（每路任务/写入范围）与验收标准。'
    // 【变更 2026-12-05 Issue#6 A0】执行者契约句：无条件固定追加（衔接结尾句句尾，
    // 不改既有句子；claimDiscipline 仍在最末固定尾位）。
    + PLAN_EXECUTOR_CONTRACT
    // 【变更 2026-12-05 Issue#1 M1-W2】计划结构契约句：固定追加在执行者契约句之后、
    // claimLine 之前（固定尾位纪律不变——claimLine 恒最末）。
    + PLAN_STRUCTURE_CONTRACT
    + claimLine,
  )
  const chars = Array.from(seedText)
  const capped = chars.length > PLAN_SEED_MAX_CHARS ? chars.slice(0, PLAN_SEED_MAX_CHARS).join('') : seedText
  return '/plan ' + capped
}

/**
 * 把 parsePlanWorkflow 的结果渲染为纯文本「阶段 | 工位 | 模型档 | 依赖」四列表
 * （Issue#1 M1-W2，纯函数、零 I/O）。
 *
 * 消费形状（W1 parsePlanWorkflow 的输出，本函数只读不改）：
 *   { nodes: [{id, stage, worker, modelTier, deps: []}], edges: [{from, to}], parseWarnings?: [] }
 *   · modelTier 缺省（undefined）→ 该列显示「未指定」；
 *   · deps 为空 → 该列显示「无」；
 *   · deps 用顿号连接（与计划正文「依赖 A、B」同款）。
 * 行序保持 nodes 原序（解析顺序 = 计划正文顺序，不重排）。
 *
 * 列分隔：两空格 + 竖线 + 两空格（无 Markdown 管道表依赖——回执走纯文本通道，
 * Markdown 表格在非渲染终端会露出管道噪音；对齐不做列宽填充，保持实现零状态）。
 *
 * 降级纪律（fail-closed 的呈现面同款）：workflow 为 null / undefined / 非对象 /
 * nodes 非数组 / nodes 为空数组 → 返回 ''（整表缺席，绝不输出只有表头的空表）；
 * nodes 里混有非法行（缺 id / worker）→ 跳过该行；全部行非法 → nodes 实际为空 → ''。
 *
 * @param {{nodes?: Array<{id?: string, stage?: number, worker?: string, modelTier?: string, deps?: string[]}>}|null|undefined} workflow
 *   W1 parsePlanWorkflow 的结果（plan-gate 批准记录的可选 workflow 字段）
 * @returns {string} 多行纯文本表（首行为表头）；无法渲染 → ''
 */
export function formatPlanWorkflowTable(workflow) {
  try {
    if (workflow === null || workflow === undefined || typeof workflow !== 'object') return ''
    const nodes = workflow.nodes
    if (!Array.isArray(nodes) || nodes.length === 0) return ''
    const rows = nodes
      .filter((node) => node !== null && typeof node === 'object'
        && typeof node.id === 'string' && node.id !== ''
        && typeof node.worker === 'string' && node.worker !== '')
      .map((node) => {
        const stage = '阶段' + (node.stage === undefined || node.stage === null ? '?' : String(node.stage))
        const modelTier = typeof node.modelTier === 'string' && node.modelTier !== '' ? node.modelTier : '未指定'
        const deps = Array.isArray(node.deps) && node.deps.length > 0 ? node.deps.join('、') : '无'
        return stage + ' | ' + node.worker + ' | ' + modelTier + ' | ' + deps
      })
    if (rows.length === 0) return ''
    return ['阶段 | 工位 | 模型档 | 依赖', ...rows].join('\n')
  } catch {
    return ''
  }
}

/**
 * 已知思考强度词表（识别旧三段斜杠写法 provider/model/effort 的第三段用）。
 * 只有 modelTier 末段命中该词表才把末段当 effort；未命中一律把整串当作模型档
 * （N1 修复：provider 含斜杠的真实写法 magpie/auto/deepseek-flash 不再被误标成
 * effort=deepseek-flash）。词表来源：DSH 模型目录 reasoning.efforts 的常见 id
 * （本仓实测出现 high / max / low / medium / mid / none / xhigh）。
 */
const PLAN_TREE_EFFORT_TOKENS = new Set(['minimal', 'low', 'medium', 'mid', 'high', 'max', 'xhigh', 'none'])

/**
 * 单节点模型档拆解（N1 修复，纯函数、零 I/O）：
 *   · node.effort 显式存在 → 优先（解析器三段式归位的可信结果，绝不再猜）；
 *   · 否则仅当 modelTier 按 / 切 ≥3 段、且末段命中已知强度词表 → 末段为 effort、
 *     其余为模型档文本（旧 provider/model/effort 斜杠约定的向后兼容）；
 *   · 否则 modelTier 整体原样作为模型档、effort 缺席（渲染层显示「模型默认」）。
 * @param {{modelTier?: string, effort?: string}} node 解析器节点（只读，不改动）
 * @returns {{modelTier: string, effort: string}} 模型档文本与 effort（空串 = 缺席）
 */
function planTreeTierOf(node) {
  const modelTier = typeof node.modelTier === 'string' ? node.modelTier.trim() : ''
  const explicitEffort = typeof node.effort === 'string' ? node.effort.trim() : ''
  if (explicitEffort !== '') return { modelTier: modelTier === '' ? '未指定' : modelTier, effort: explicitEffort }
  if (modelTier === '') return { modelTier: '未指定', effort: '' }
  const parts = modelTier.split('/')
  const tail = parts.length >= 3 ? parts[parts.length - 1].trim() : ''
  if (tail !== '' && PLAN_TREE_EFFORT_TOKENS.has(tail.toLowerCase())) {
    return { modelTier: parts.slice(0, -1).join('/'), effort: tail }
  }
  return { modelTier, effort: '' }
}

/**
 * 把 parsePlanWorkflow 的结果渲染为缩进树（Issue#7 W5，纯函数、零 I/O）。
 *
 * 形态（行首前缀只做缩进标记，不跨行对齐——无列宽敏感问题）：
 *   ├─ 阶段1 · 2 个工位
 *   │    ├─ 工位A（快速模型 · 模型默认）功能盘点 task-43
 *   │    └─ 工位B（deepseek/deepseek-chat · effort=high）  依赖 A
 *   └─ 阶段2 · 1 个工位
 *        └─ 工位C（强 · 模型默认）  依赖 A、B
 *
 * 消费形状（W1 parsePlanWorkflow 的输出，本函数只读不改）：
 *   { nodes: [{id, stage, worker, modelTier, summary?, deps: []}], edges: [{from, to}], parseWarnings?: [] }
 *   · 按阶段分组（阶段按首次出现顺序，组内保持 nodes 原序）；组内末子用「└─」，
 *     非末子用「├─」；末阶段的子行不再画「│」延续线；
 *   · 模型档文本 = node.modelTier；effort 只认显式 node.effort，或旧三段斜杠写法
 *     （modelTier 按 / 切 ≥3 段且末段是已知思考强度词，见 PLAN_TREE_EFFORT_TOKENS）
 *     的末段——不再单凭「≥3 段」猜 effort（N1：provider 含斜杠的真实写法
 *     magpie/auto/deepseek-flash 不再被误标成 effort=deepseek-flash）；
 *   · effort 缺席 → 显示「模型默认」
 *     （与面板「effort 空串 = 模型默认」同款诚实口径，绝不用空串冒充具体档位）；
 *   · deps 非空 → 行尾「  依赖 X、Y」（id 原样，与计划正文引用名一致；deps 为空不写「无」）。
 *   · node.summary 非空（F9）→ 模型档括号「）」后紧接摘要原文（trim 后），再接行尾
 *     依赖段（摘要与依赖之间是依赖段自带的两个空格）；summary 缺席 / 空串 / 非字符串
 *     → 该节点逐字保持旧形态（既有树 golden 零漂移）；摘要只做呈现，不读写 deps / edges。
 *
 * 降级纪律（fail-closed 的呈现面同款）：workflow 为 null / undefined / 非对象 /
 * nodes 非数组 / nodes 为空数组 → 返回 ''（整树缺席，绝不输出空树头）；
 * nodes 里混有非法行（缺 id / worker）→ 跳过该行；全部行非法 → 实际为空 → ''。
 *
 * @param {{nodes?: Array<{id?: string, stage?: number, worker?: string, modelTier?: string, summary?: string, effort?: string, deps?: string[]}>}|null|undefined} workflow
 *   W1 parsePlanWorkflow 的结果（plan-gate 批准记录的可选 workflow 字段）
 * @returns {string} 多行缩进树文本；无法渲染 → ''
 */
export function formatPlanWorkflowTree(workflow) {
  try {
    if (workflow === null || workflow === undefined || typeof workflow !== 'object') return ''
    const nodes = workflow.nodes
    if (!Array.isArray(nodes) || nodes.length === 0) return ''
    const rows = nodes.filter((node) => node !== null && typeof node === 'object'
      && typeof node.id === 'string' && node.id !== ''
      && typeof node.worker === 'string' && node.worker !== '')
    if (rows.length === 0) return ''
    // 按阶段分组：保持节点原序，阶段按首次出现顺序（不重排、不排序）。
    const stages = []
    const stageByName = new Map()
    for (const node of rows) {
      const stageName = '阶段' + (node.stage === undefined || node.stage === null ? '?' : String(node.stage))
      if (!stageByName.has(stageName)) {
        const group = { name: stageName, rows: [] }
        stageByName.set(stageName, group)
        stages.push(group)
      }
      stageByName.get(stageName).rows.push(node)
    }
    const lines = []
    for (let s = 0; s < stages.length; s += 1) {
      const stage = stages[s]
      const stageIsLast = s === stages.length - 1
      lines.push((stageIsLast ? '└─ ' : '├─ ') + stage.name + ' · ' + stage.rows.length + ' 个工位')
      const childPrefix = stageIsLast ? '     ' : '│    '
      for (let r = 0; r < stage.rows.length; r += 1) {
        const node = stage.rows[r]
        const nodeIsLast = r === stage.rows.length - 1
        const tier = planTreeTierOf(node)
        const summary = typeof node.summary === 'string' && node.summary.trim() !== '' ? node.summary.trim() : ''
        const deps = Array.isArray(node.deps) && node.deps.length > 0 ? '  依赖 ' + node.deps.join('、') : ''
        lines.push(childPrefix + (nodeIsLast ? '└─ ' : '├─ ') + node.worker
          + '（' + tier.modelTier + ' · ' + (tier.effort === '' ? '模型默认' : 'effort=' + tier.effort) + '）'
          + summary + deps)
      }
    }
    return lines.join('\n')
  } catch {
    return ''
  }
}

/* ── 树接线修复：suggest_concurrency 派发链的「计划结构」树段 ─────────────────
 *
 * 背景（用户 2026-12-06 截图实证）：Issue#7 W5 只把缩进树接进 /dispatch 命令的
 * 批准回执（dispatch-command.mjs 的 planStructureSectionOf），但真实派发链走
 * suggest_concurrency——该链两个可见面都没有树：
 *   ① 计划批准后的放行回执（本文件 enterPlanFirstMode 的 approved 分支）；
 *   ② 并发确认卡的 segments（「各路模型档：」行附近）。
 * 结果：用户看到五条「子代理路由：…」平铺明细，看不到阶段-工位-依赖结构。
 *
 * 取数纪律（与 /dispatch 同款）：
 *   · 树文本复用 formatPlanWorkflowTree（只此一份实现，绝不第二实现）；
 *   · readPlanApproval 只读不焚——消费只发生在放行分支的 consumePlanApproval；
 *   · 无 workflow / 树渲染为空 → 整段缺席（''），回执与卡片与旧版逐字一致。
 */

/** 计划结构树段的前导行（与 dispatch-command.mjs 的 DISPATCH_PLAN_STRUCTURE_PREFIX 逐字一致）。 */
export const PLAN_STRUCTURE_TREE_PREFIX = '计划结构（阶段-工位-模型档-依赖）：'

/**
 * 放行回执的「计划结构」树段（纯函数、零 I/O）。
 *
 * 形态与 /dispatch 回执同款：'\n' + 前导行 + '\n' + formatPlanWorkflowTree 输出。
 * 降级：workflow 缺席 / 非对象 / 节点为空 / 全部节点非法 → ''（整段缺席，
 * 绝不输出空树头；回执其余文案逐字不变）。
 * @param {object|null|undefined} workflow readPlanApproval().workflow（W1 解析结果）
 * @returns {string} 树段文本；无法渲染 → ''
 */
export function planStructureTreeSectionOf(workflow) {
  try {
    const tree = formatPlanWorkflowTree(workflow)
    if (tree === '') return ''
    return '\n' + PLAN_STRUCTURE_TREE_PREFIX + '\n' + tree
  } catch {
    return ''
  }
}

/**
 * 并发确认卡的「计划结构：」短段（纯函数、零 I/O）。
 *
 * 预算纪律（任务书口径）：树行数 ≤ 计划节点数 × 2 时全展示；超出则截断为
 * 「计划结构：共 N 节点 M 边，详见批准回执」一句话——不劈行、不留半棵树。
 * 说明：缩进树行数 = 阶段行数 + 节点行数，而阶段数 ≤ 节点数，故行数 ≤ 2×节点数
 * 恒成立；截断分支是防御性上限（外部传入超规 workflow 时仍守住卡片行数），
 * 不是常规路径。无 workflow / 树为空 → ''（整段缺席）。
 * @param {object|null|undefined} workflow readPlanApproval().workflow（W1 解析结果）
 * @returns {string} 卡片段文本；无法渲染 → ''
 */
export function planStructureCardSegmentOf(workflow) {
  try {
    const tree = formatPlanWorkflowTree(workflow)
    if (tree === '') return ''
    const nodes = Array.isArray(workflow?.nodes) ? workflow.nodes.length : 0
    const edges = Array.isArray(workflow?.edges) ? workflow.edges.length : 0
    const lines = tree.split('\n')
    if (nodes > 0 && lines.length <= nodes * 2) return '计划结构：\n' + tree
    return '计划结构：共 ' + nodes + ' 节点 ' + edges + ' 边，详见批准回执'
  } catch {
    return ''
  }
}

/* ── 【变更 2026-11-28 死亡语义】T2：running 行的「疑似已死」渲染（tools 层） ──────────
 *
 * 背景（58 号报告）：台账里 status==='running' 的行可能是**死亡残留**——宿主崩溃 /
 * 事件丢失后没有 end 行，该 run 永远「运行中」。渲染层按静默时长追加「疑似已死」注：
 * 超 45 分钟（复用 client.js STALE_RUNNING_MS 的同一条 45min 口径）→ 追加
 * 「（超 X 分钟无收场，疑似已死/lost）」；不到 45 分钟不追加（真在跑保护，旧行零漂移）。
 *
 * 边界（测试钉死）：恰好 45min（含）有注、44min59s（不含）无注——与 client 侧
 * 「≥ STALE_RUNNING_MS 判陈旧」同一边界方向。
 *
 * now 注入（函数参数 now 可注入，默认 Date.now()）：buildReport 生产路径传默认值；
 * 测试 / 未来调用方传固定时刻即可复现边界（绝不动 Date.now 全局）。
 */

/** running 行陈旧阈值：45 分钟（与 client.js STALE_RUNNING_MS 数值一致，唯一真相各守其层）。 */
export const STALE_RUNNING_MS = 45 * 60 * 1000

/**
 * 单行「疑似已死」注（纯函数）：running 且 createdAt 有限、now - createdAt ≥ 阈值
 * → 注文案；否则空串（未知 createdAt / 非 running / 阈值内一律不注）。
 * @param {{status: string, createdAt: number|null}} row unfinishedAgentsOfSnapshot 的行
 * @param {number} [now] 当前时刻（测试可注入；默认 Date.now()）
 * @returns {string}
 */
export function staleRunningNoteOf(row, now = Date.now()) {
  try {
    if (row === null || typeof row !== 'object') return ''
    if (row.status !== 'running') return ''
    const createdAt = typeof row.createdAt === 'number' && Number.isFinite(row.createdAt) ? row.createdAt : null
    if (createdAt === null) return ''
    const elapsed = now - createdAt
    if (elapsed < STALE_RUNNING_MS) return ''
    return `（超 ${Math.floor(elapsed / 60000)} 分钟无收场，疑似已死/lost）`
  } catch { return '' }
}

/** 报告时钟（默认 Date.now；仅测试经 __setReportNow 注入，生产恒为真实时钟）。 */
let reportNow = () => Date.now()

/** 测试接缝：注入报告时钟（buildReport 的 stale 计算用）。非函数入参忽略。 */
export function __setReportNow(fn) {
  if (typeof fn === 'function') reportNow = fn
}

/** 测试接缝：恢复真实时钟。 */
export function __restoreReportNow() {
  reportNow = () => Date.now()
}

/** buildReport 内部取当前时刻（经注入点，便于测试钉 44/46min 边界）。 */
function reportNowOf() {
  try { return reportNow() } catch { return Date.now() }
}

/**
 * 列出本会话里「确定路由固化」的派发实例名（§26.20）。
 *
 * 判据唯一来源是 inject.mjs 的 routeInstanceProbe（三态：selectable / fixed / unknown）——
 * 自检、注入跳过提示、放行回执三处必须同一口径，否则会出现「回执说有、自检说没有」。
 * 只收 'fixed'：探测不到（unknown）一律不示警（说不知道远好于说错）。
 *
 * @param {object} ctx cordis context
 * @param {object} agent 调用方 agent
 * @returns {string[]} 实例名（按名字排序，输出稳定）
 */
function fixedDispatchInstancesOf(ctx, agent) {
  const tools = ctx.get?.('tools')
  const definitions = tools?.definitions?.(agent)
  if (!Array.isArray(definitions)) return []
  const names = []
  for (const definition of definitions) {
    const candidate = definition?.name
    if (typeof candidate !== 'string' || candidate === '') continue
    if (routeInstanceProbe(ctx, agent, candidate) === 'fixed') names.push(candidate)
  }
  return names.sort()
}

/**
 * 「派发 effort」三态文案（Issue#7 W2 / R2：用户四点之②「当前派发将用的 effort」）。
 *
 * 判据全部取自 resolveEffectiveRoute 的决策结果（check 报告主行用的同一个 decision），
 * 绝不另起一套推断 —— 否则又会退回「自检一个说法、实际注入另一个说法」的老坑：
 *   · decision.route.reasoningEffort 为空 → 默认态（模型自身默认思考强度）；
 *   · 有 effort 时，来源看 decision.source（解析当时就确定的事实）：
 *     explicit → 手动指定（args 带 reasoning_effort）；
 *     inherited → 继承主代理（父路由 effort 生效）；
 *     auto-injected → 按界面选择生效（界面选择自带 effort，可能与父路由同值也可能不同）；
 *     confirmed-tier → 按确认档位生效。
 * 为什么不拿「与父路由 effort 比大小」猜来源：界面选择带 effort 且与父路由同值时
 * （F3 场景）比值分不清真来源，只有 source 分得清。
 *
 * @param {{route?: {provider?: string, model?: string, reasoningEffort?: string}, source?: string}|undefined} decision
 *   resolveEffectiveRoute 的返回值（与主行同一个对象，单一真相源）
 * @returns {string} 可直接接在「派发 effort：」行后的中文文案
 */
function dispatchEffortStateOf(decision) {
  const effort = decision?.route?.reasoningEffort
  if (typeof effort !== 'string' || effort === '') return '默认（未指定，模型默认强度）'
  switch (decision?.source) {
    case 'explicit': return `effort=${effort}（手动指定）`
    case 'auto-injected': return `effort=${effort}（按界面选择生效）`
    case 'confirmed-tier': return `effort=${effort}（按确认档位生效）`
    default: return `effort=${effort}（继承主代理）`
  }
}

/**
 * 对账行澄清前缀（N3）：buildReport 的主行（本次将使用 / 派发 effort）不读已确认 tier
 * 绑定（resolveEffectiveRoute 未传 tierSelection），而绑定命中白名单时实际派发将按
 * tier 档执行——不加这句，三行并列会互相矛盾。只加在「实际将按 tier 执行」的两个
 * 分支；未命中 / 无路由分支本就写「本次按上行执行」，主行即实际，保持原文零漂移。
 */
const TIER_RECONCILE_CAVEAT = '主行未计入 tier 绑定；实际派发：'

/**
 * 「tier 对账」行文案（Issue#7 W2 / 审计修 3：计划档 vs 实际档）。
 *
 * 数据源只用既有 tier-state.readConfirmedTier（本模块早已 import，零新通道）。
 * 更关键的是「将用」二字必须与注入方同一判据：已确认档位的路由要在本会话白名单
 * **精确命中**才会被注入（resolveEffectiveRoute 里 tierHit 的同一条规则）；
 * 不命中 / 未解析出路由时实际按上行执行 —— 对账行不许承诺一条注入方根本不会注入的
 * 路由，否则又是一次「自检说 A、开工用 B」。
 *
 * @param {{tier?: unknown, route?: {provider?: string, model?: string, effort?: string}}|undefined} tierRecord
 *   readConfirmedTier 的返回值（无绑定 / 已过期为 undefined）
 * @param {Array<{provider: string, model: string}>|undefined} allowedRoutes 本会话白名单
 * @returns {string} 整行文本；无绑定 → 空串（该行整行缺席，不添乱）
 */
function tierReconcileLineOf(tierRecord, allowedRoutes) {
  if (tierRecord === undefined || tierRecord === null) return ''
  const route = tierRecord.route
  if (route === undefined || route === null) {
    return 'tier 对账：        档位绑定未解析出白名单路由，本次按上行执行'
  }
  const hit = Array.isArray(allowedRoutes) && allowedRoutes.some(
    (allowed) => allowed.provider === route.provider && allowed.model === route.model,
  )
  if (!hit) return 'tier 对账：        档位绑定路由不在本会话白名单内，本次按上行执行'
  const effort = route.effort
  return typeof effort === 'string' && effort !== ''
    ? 'tier 对账：        ' + TIER_RECONCILE_CAVEAT + `按 tier 绑定档执行将用 effort=${effort}`
    : 'tier 对账：        ' + TIER_RECONCILE_CAVEAT + 'tier 绑定未含 effort，将用模型默认'
}

/** 组装自检报告文本。 */
async function buildReport(ctx, agent, args) {
  const lines = []
  const team = teamEnabled(ctx, agent)
  const resolved = resolveChildRoute(agent, args)
  // 与自动注入读同一份数据：策略 / 父路由回退都在 allowedRoutesFrom 里
  const policy = await readAllowedModels(ctx, agent)
  // 展示用的「白名单」保持原语义：undefined = 本会话未记录策略
  const allowed = policy
  const allowedRoutes = allowedRoutesFrom(agent, policy)
  const discovery = hasDiscoveryTool(ctx, agent)
  lines.push('子代理开工自检')
  lines.push('────────────────────────')
  lines.push(`Team 模式：        ${team === undefined ? '(不可用)' : team ? '已开启' : '未开启'}`)
  lines.push(`当前主代理路由：   ${formatRoute(parentRouteOf(agent))}`)

  // 用户在界面上的选择（插件未装时为 undefined）。
  // X13：读**当前会话**的界面选择——check_subagent_selection 的 agent
  // 就是当前会话的调用方，sessionKeyOf 取其会话 id。
  const uiSelection = readUiSelection(ctx, sessionKeyOf(agent))
  if (uiSelection === undefined) {
    lines.push('界面选择：         (未安装 dsh-subagent-route-badge，或服务不可用)')
  } else if (uiSelection === null) {
    lines.push('界面选择：         继承父代理路由')
  } else {
    lines.push(`界面选择：         ${uiSelection.provider}/${uiSelection.model}`)
  }

  // ── 预测本次委派的最终路由 ──
  //
  // 自检通常在**委派前**调用，此时自动注入还没发生。若只按 args 推断，
  // 会得出「继承主代理」的错误结论，与随后实际委派的结果不一致
  // （用户看到的就是「自检说 A、开工提示说 B」）。
  //
  // 因此这里不自己推断，而是调用与注入 / 提示同一个函数。
  const decision = resolveEffectiveRoute({
    agent,
    args,
    uiSelection,
    allowedRoutes,
    autoInjected: false,
  })

  lines.push(`本次将使用：       ${formatRoute(decision.route)}（${decision.reason}）`)
  if (resolved.effortCleared) lines.push('                   effort 已清除，使用所选模型自身默认值')
  // ── Issue#7 W2 / R2：本次派发将用的 effort 三态（用户四点之②）──
  //
  // 判据复用上面同一个 decision（resolveEffectiveRoute 的 route.reasoningEffort /
  // source），不做第二套推断 —— 与主行、注入、开工提示保持同一真相源。
  lines.push(`派发 effort：      ${dispatchEffortStateOf(decision)}`)
  // ── Issue#7 W2 / 审计修 3：tier 绑定档对账（计划档 vs 实际档）──
  //
  // 数据源只用既有 tier-state.readConfirmedTier（零新通道）。无绑定 → 整行缺席，
  // 报告其余部分与旧版逐字一致（既有 golden / 逐字断言零漂移）；读取失败 → 同样缺席
  // （增强信息绝不影响自检主流程，与台账段同一条纪律）。
  try {
    const tierLine = tierReconcileLineOf(readConfirmedTier(sessionKeyOf(agent)), allowedRoutes)
    if (tierLine !== '') lines.push(tierLine)
  } catch { /* 档位状态读取失败 → 对账行缺席（增强信息绝不影响自检主流程） */ }
  // 诚实标注（t3-问题2）：本插件从 tools.definitions() 读不到工具实例的 config.agentOptions，
  // 若实际被调用的委派工具是带 agentOptions 的 - insert: 实例（如 subagent_glm），其真实路由
  // 以实例配置为准。说「不知道」远好于给出确定但错误的「继承主代理」。
  lines.push('                   注：若实际调用的委派工具实例配置了 agentOptions（- insert: 实例），实际路由以实例配置为准，本插件读不到')

  if (allowed === undefined) {
    lines.push('白名单路由：       (本会话未记录策略)')
    lines.push('                   显式选择仅限父代理当前路由')
  } else {
    lines.push(`白名单路由：       ${allowed.length} 条`)
    for (const route of allowed) lines.push(`  ${route.provider}/${route.model}`)
  }

  if (discovery !== undefined) {
    lines.push(`list_subagent_models： ${discovery ? '已注册 ✓' : '未注册 ✗（preset 未启用 modelDiscovery）'}`)
  }

  // 白名单是「可跨安装复用的便携子集」，条数少是刻意设计而非缺陷，
  // 因此不对「白名单 < providers 总数」报警。只报真正会失败或易误解的情况。
  const problems = []
  // 显式路由校验必须用**有效白名单** allowedRoutes，而不是原始策略 allowed（P1-1）。
  // 无策略（policy === undefined）时官方只允许父代理当前路由；allowedRoutes 已按此
  // 回退为 [父路由]，若仍用 allowed 就会在「无策略」时直接跳过校验，
  // 把必被官方拒绝的显式非父路由误报成「✅ 可以委派」。
  if (resolved.explicit && allowedRoutes !== undefined) {
    const hit = allowedRoutes.some((route) =>
      route.provider === resolved.route.provider && route.model === resolved.route.model)
    if (!hit) problems.push(`本次手动指定的 ${formatRoute(resolved.route)} 不在白名单内，委派会被拒绝`)
  }
  // 继承路由不在白名单内是合法的（不传即继承），但模型若「多此一举」把同一个
  // 路由显式重述一遍就会被拒 —— 这是最容易踩的坑，值得点出来。
  if (allowed !== undefined) {
    const parent = parentRouteOf(agent)
    if (parent.provider !== undefined && parent.model !== undefined) {
      const parentInList = allowed.some((route) =>
        route.provider === parent.provider && route.model === parent.model)
      if (!parentInList && !resolved.explicit) {
        problems.push(`当前主代理路由 ${formatRoute(parent)} 不在白名单内：继承可用，但显式重述同一路由会被拒绝`)
      }
    }
  }
  // 官方硬性约束（dsh-tool-subagent/src/model-selection.ts）：
  //   · 字段存在即算「请求了路由」（hasDelegationModelRequest :76-80），与 route.mjs
  //     hasExplicitRouteArgs 的「字段存在」判定同源 —— 故这里用 !== undefined 判断字段是否给出（不看值）。
  //   · provider / model 必须成对给出，否则抛 "must be supplied together"（:114-118）；
  //   · 给出空串会被 assertNonEmpty 抛 "must be non-empty"（:83-87、:111-113）。
  //   · reasoning_effort 必须与 provider+model 同时给出（:124-132、README:231），否则抛
  //     "child LLM reasoning_effort requires both provider and model"（P1-2）。
  // t3-问题9（V2 残留#5，M2a/M3 双向指认收口）：{provider:'',model:''} / 仅 provider 此前无 problem
  // → 误报「✅ 可以委派」，与官方拒绝语义不一致。按官方「成对 + 非空」补齐 problem。
  const providerProvided = args?.provider !== undefined
  const modelProvided = args?.model !== undefined
  const hasProviderArg = typeof args?.provider === 'string' && args.provider.length > 0
  const hasModelArg = typeof args?.model === 'string' && args.model.length > 0
  if (providerProvided !== modelProvided) {
    problems.push('provider / model 必须成对给出（只给其中一个，官方会拒绝：must be supplied together）')
  }
  if ((providerProvided && !hasProviderArg) || (modelProvided && !hasModelArg)) {
    problems.push('provider / model 给出时不能是空字符串（官方会拒绝：must be non-empty）')
  }
  if (args?.reasoning_effort !== undefined && !(hasProviderArg && hasModelArg)) {
    problems.push('reasoning_effort 必须与 provider+model 同时给出，否则官方会拒绝')
  }
  // ── Issue#7 W6：手动传 provider/model 但漏带 reasoning_effort 的「三件套」提示 ──
  //
  // 官方规则（model-selection.ts:127-128 / route.mjs resolveChildRoute）：
  // 只要请求了 provider/model（显式路由）而未同时给出 reasoning_effort，effort 就会被清除
  // —— 用户在界面选的思考强度（如 Xhigh）会静默失效，子代理跑模型默认强度。面板如实写
  // 「默认（未指定）」，但用户观感是「UI 设置全部失效」，所以必须提前点明。
  //
  // 判据直接取 resolveChildRoute 的 effortCleared（与决策行 / 注入同一真相源，不另起推断）；
  // 再加「父/界面确实有可沿用的 effort」这一条 —— 没有 effort 可丢时提示只会添乱。
  // 纯提示层：只进 problems，不拦委派（改完 effort 仍由调用方自己传，插件不代传）。
  const parentEffort = parentRouteOf(agent)?.reasoningEffort
  const uiEffort = uiSelection?.reasoningEffort
  const hasEffortToPreserve = (typeof parentEffort === 'string' && parentEffort !== '')
    || (typeof uiEffort === 'string' && uiEffort !== '')
  if (resolved.effortCleared === true && hasEffortToPreserve) {
    problems.push(
      '手动指定了 provider/model 但未带 reasoning_effort：官方路由变化规则会清除 effort，'
      + '子代理将跑模型默认强度。若想沿用界面选择的思考强度，请同时传 reasoning_effort（与 provider/model 同给）',
    )
  }
  if (discovery === false) problems.push('list_subagent_models 未注册，模型无法查询可选路由')

  // ── §26.20 路由偏离审计修 2：实例路由固化警示（升格为 problems，不再只当脚注）──
  //
  // 事故复盘：界面选了 deepseek-flash，但派发走的是 subagent_glm 实例（schema 无
  // provider/model）——本报告的「本次将使用」一行仍写「按界面选择自动应用」，
  // 实际路由被实例 agentOptions 接管。主行是「按参数解析的预测」，对这类实例天然失真，
  // 而早先那句「注：若实例配置了 agentOptions…」埋在正文次要位置，模型一扫就漏。
  //
  // 现在：实例**确实**不含模型选择字段、且本会话确有界面选择（没有选择就谈不上
  // 「选择无效」）时，把它放进 problems —— 与既有 ⚠ 渲染同款（结论转「⚠ 有需要留意的项」+
  // 逐条 • 列出），并点明改用标准 subagent 工具显式传参。
  // 探测不到（服务缺失 / 定义缺失 / 半开 schema）一律不示警（unknown ≠ fixed）。
  try {
    const fixedInstances = fixedDispatchInstancesOf(ctx, agent)
    if (fixedInstances.length > 0 && uiSelection !== null && uiSelection !== undefined) {
      problems.push(
        '本会话存在路由固化的派发实例：' + fixedInstances.join('、')
        + '（参数不可覆盖，界面选择对其无效）——派发实现工位请用标准 subagent 工具并显式传 provider/model；请同时传 reasoning_effort（官方路由变化规则会清除 effort）',
      )
    }
  } catch { /* 增强信息失败绝不影响自检主流程（与台账段同一条纪律） */ }

  lines.push('────────────────────────')
  if (problems.length === 0) {
    lines.push('结论： ✅ 可以委派')
  } else {
    lines.push('结论： ⚠ 有需要留意的项')
    for (const problem of problems) lines.push(`  • ${problem}`)
  }
  // ── 【变更 2026-11-28 启动恢复检查】未完成子代理段（可选，只在有未完成时输出）──
  //
  // 背景（用户发现 b）：新会话 / 宿主重启后，主模型开工前应检查上次派发的子代理
  // 是否有未完成的（运行中 / 报错 / 被中止），并向用户确认是否继续或重新派发。
  // 数据源：发起方会话（当前 agent 的会话）的磁盘台账快照；判定唯一真相在
  // gate.unfinishedAgentsOfSnapshot（running / error / ended+aborted|error）。
  // 无未完成 → 本段整体缺席，报告逐字等于旧输出（既有 golden / 逐字断言零漂移）。
  // 读取失败（无会话键 / 台账禁用）→ 同样缺席：自检不因增强信息失败而失败。
  try {
    const snapshot = readLedgerSnapshotByKey(sessionKeyOf(agent))
    const unfinished = unfinishedAgentsOfSnapshot(snapshot)
    if (unfinished.length > 0) {
      lines.push('')
      lines.push('未完成子代理：')
      for (const row of unfinished) {
        // 状态标签：running=运行中、error=报错、ended+aborted+中断记账=手动中止、
        // ended+aborted（无中断记账）=意外中止、其余 ended=已结束（stopReason 原样示出）。
        // 【变更 2026-11-28 死亡语义】ended+max-tokens=达上限未完成、ended+refusal=已拒接
        // （G1 判定集扩展的渲染面；未知判词仍落「已结束」兜底标签）。
        const statusLabel = row.status === 'running' ? '运行中'
          : row.status === 'error' ? '报错'
          : row.status === 'ended' && row.stopReason === 'aborted' && row.interruptAt != null ? '手动中止'
          : row.status === 'ended' && row.stopReason === 'aborted' ? '意外中止'
          : row.status === 'ended' && row.stopReason === 'max-tokens' ? '达上限未完成'
          : row.status === 'ended' && row.stopReason === 'refusal' ? '已拒接'
          : '已结束'
        const stopNote = row.stopReason === null ? '' : `（stopReason=${row.stopReason}）`
        lines.push(`  - ${row.name}：${statusLabel}${stopNote}${staleRunningNoteOf(row, reportNowOf())}`)
      }
      lines.push('⚠ 请先向用户确认是否继续/重新派发这些任务，再开始新的派发。')
    }
  } catch { /* 台账读取失败 → 本段缺席（增强信息绝不影响自检主流程） */ }
  return lines.join('\n')
}

/** 手写 ToolDefinition（零依赖，等价 defineTool 的最小形态）。 */
function makeCheckTool(ctx) {
  return {
    name: 'check_subagent_selection',
    description:
      '在启动子代理或使用 Team 之前调用，返回本会话的子代理模型选择自检：'
      + 'Team 是否开启、当前主代理路由、本次委派将使用的 provider/model/effort、'
      + '白名单路由数量与内容，以及是否存在配置漂移。'
      + '若本会话台账有未完成的子代理（运行中 / 报错 / 被中止），报告会附「未完成子代理」段。'
      + '把结果原样告知用户并确认子代理选择是否正确。'
      + '只读查询：会读取 settings 服务（describe），可能触及其缓存/事件；不改变插件或会话状态。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        provider: {
          type: 'string',
          description: '可选。你打算手动指定的子代理 provider；与 model 一起给出时校验是否在白名单内。'
            + '与 reasoning_effort 同给可避免 effort 被官方清除。',
        },
        model: {
          type: 'string',
          description: '可选。你打算手动指定的子代理 model；需与 provider 一起给出。'
            + '与 reasoning_effort 同给可避免 effort 被官方清除。',
        },
        reasoning_effort: {
          type: 'string',
          description: '可选。你打算指定的推理强度。',
        },
      },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: String(value) }],
    },
    // 并发安全：本工具只读（不注册/注销投影单元、不改 settings），
    // 因此显式声明可并发。早先在 readAllowedModels 里有懒注册兜底，
    // 工具执行期会 register 共享投影单元 —— 那是 parent-owned state 变更，
    // 与 isConcurrencySafe 的声明矛盾（P1-2）；该懒注册已删除，读路径不写状态。
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const agent = exec.agent
      if (agent === undefined) throw new Error('check_subagent_selection 需要调用方 Agent')
      // 不接受任何「自报界面选择」的参数：
      // 本工具的全部价值是让用户看到真相，若审计对象（模型）能单方面让它说假话，
      // 就属信任链错位。界面选择只能从真实 settings namespace 读。
      return buildReport(ctx, agent, args)
    },
  }
}

/**
 * 并发建议工具 —— 按任务描述判断该不该并发、并发几路、用哪个模型档。
 *
 * 设计来源：dispatch SKILL.md 的四维评分体系。
 * 评分逻辑在 lib/concurrency.mjs（纯函数，可独立测试）。
 *
 * 职责边界：**只给建议 + 请用户确认，不执行派发**。
 *   派发由模型自己调 subagent（官方已支持同 step 多次调用即并发）。
 *
 * ⚠️ 2026-11-19 重要变更：**默认向用户提问确认**。
 *
 *   早先这个工具只返回一段文本给模型看，用户很可能只看到折叠的工具块，
 *   而且没有确认环节 —— 等于「建议只存在于模型脑子里」。
 *
 *   现在默认走官方 `ctx.userQuestions` seam（与 `ask_user_question` 同一套）
 *   向用户展示一张选项卡：
 *     「按建议执行：并发 4 路（推荐）」/「改为串行」/「不派发，主会话直接做」
 *   用户点选后，答案回到模型上下文，模型按用户选择执行。
 *
 *   降级：若当前环境没有 userQuestions（无 UI answerer、或本工具被 subagent
 *   调用 —— 官方明确拒绝 DELEGATED_CALLER），则不阻塞，改为在报告里
 *   明确写「未能获取用户确认，请转述给用户后再继续」，绝不静默继续。
 *
 * 与 Team 模式的关系：
 *   Team 开启时，并发派发可用共享任务板协调；
 *   未开启时并发仍可行（各自独立），但没有任务板依赖管理。
 */
/**
 * NEW-1 第二条 fail-open（P0 补口）/ NEW-4：解析「计划批准记录」的授权路数与披露标记。
 *
 * 背景：tools.mjs 的批准分支旧实现是
 *   lanes = Number.isFinite(approval.lanes) && approval.lanes > 0 ? approval.lanes : display.recConcurrency
 * —— 批准记录 lanes 非法 / 缺失时回退到**推荐路数**，与 NEW-1「推荐值永不进入授权路径」
 * 的 P0 纪律正面冲突（推荐 8 路就会授权 8 路）。现在保守兜底 1 路。
 *
 * lanesSource 由 plan-gate 单点判定（'explicit' | 'serial' | 'unparsed'），本函数只读：
 *   · 'unparsed' → 文案必须披露「计划正文未解析到并发路数，按 1 路保守执行」（NEW-4）；
 *   · 缺失且 lanes 也非法（旧版本记录 / 外部写入）→ 同样披露（无法证明解析成功）。
 * @param {{lanes?: number, lanesSource?: string}|undefined} approval readPlanApproval 的结果
 * @returns {{lanes: number, valid: boolean, lanesSource: string, unparsed: boolean}}
 */
export function approvalLanesOf(approval) {
  const raw = Number(approval?.lanes)
  const valid = Number.isFinite(raw) && raw > 0
  const lanesSource = typeof approval?.lanesSource === 'string' ? approval.lanesSource : ''
  const unparsed = lanesSource === 'unparsed' || (lanesSource === '' && valid === false)
  return { lanes: valid ? Math.floor(raw) : 1, valid, lanesSource, unparsed }
}

/** suggest_concurrency 的工具描述（W4-24：从工具定义里抽出，逐字未改）。 */
const CONCURRENCY_TOOL_DESCRIPTION =
  '在决定是否把任务拆成多个子代理并发执行前调用。'
  + '传入任务描述，会做四维评分（可并行性 / 依赖关系 / 思考难度 / 规模），'
  + '并**直接向用户展示选项卡片请其确认**：按建议执行 / 改为串行 / 不派发。'
  + '返回用户的选择结果。'
  // 42-模型档第二问：同一张卡的第二问，回执会带上模型档 / 派发参数。
  + '确认卡同时问「模型档」（强模型 / 快速模型 / 指定模型）；'
  + '用户手填模型名时按本会话白名单校验，命中就在回执里给出 provider/model，'
  + '未命中会回退强模型档并在回执写明（不会静默替换）。'
  // Issue#7 W6：回执给出 provider/model 后，派发时须把 reasoning_effort 一并带上。
  + '派发时手动指定 provider/model，与 reasoning_effort 同给可避免 effort 被官方清除。'
  + '本工具不派发任何子代理、不改变插件状态；默认会等待用户回答，'
  + '因此默认不与其他工具并发执行（ask:false 的纯咨询调用才可并发）。'
  + '注意：这是启发式建议，任务描述越具体（做什么、几个、有无先后）判断越准；'
  + '置信度低时如实告知不确定性。'
  + '若报告里出现「未能获取用户确认」，必须先把建议转述给用户并等待确认，再执行派发。'

/** suggest_concurrency 的参数 schema（W4-24：从工具定义里抽出，逐字未改）。 */
const CONCURRENCY_TOOL_PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  properties: {
    task: {
      type: 'string',
      // ── A-02（P1）第 ① 步：schema 层限长，立即封堵 ──
      //
      // 宿主会按 JSON Schema 校验入参，超长直接拒绝，连 execute 都进不来。
      // 20000 码点 ≈ 20KB：远超任何真实任务描述（本仓最长的冻结语料 177 码点），
      // 而 20KB 恰好是「正则二次方」从毫秒级跨到百毫秒级的量级（实测修前
      // 20KB 单正则 162–490ms）。限长放在 schema 与入口两处是刻意的双保险：
      // schema 拦住合规调用方，入口 slice 兜住绕过 schema 的直调（测试 / 第三方）。
      maxLength: MAX_TASK_CHARS,
      description:
        '任务描述原文。建议包含：要做什么、涉及多少个对象（如「10 个文件」）、'
        + '是否有先后依赖（如「先分析再重构」）。描述越具体，判断越准。',
    },
    ask: {
      type: 'boolean',
      description:
        '是否向用户提问确认，默认 true。设为 false 只返回建议、不打扰用户'
        + '（仅在用户已明确说「不用问我，你决定」时使用）。',
    },
  },
  required: ['task'],
}

/**
 * 计划模式优先路径（plan-first；【变更 2026-11-27】/【变更 2026-11-28】）。
 *
 * W4-24：从 execute 里整段抽出（90 行），行为逐字不变。判定顺序：
 *   ⓪ readPlanApproval 先行：有计划批准（installPlanGate 在 exit_plan_mode 提交
 *      成功后写入）→ 消费批准（读后即焚），按计划路数返回放行回执——不再弹卡。
 *      为什么提前：PTC profile 把 plan-mode 放在 isolate: planMode:true 组里，
 *      插件根 ctx.get('planMode') 恒为 undefined —— 批准是 plan-gate 自有内存
 *      事实，与 planMode 服务在不在无关，放行路径绝不能被服务缺席误杀。
 *   ①′ commands 优先：宿主 commands 服务可用 → 走官方命令入口并**携带种子文本**
 *      （原任务 + 并发建议 + 依据 + 结尾句，≤2000 码点）。commands 在但执行失败
 *      → 继续尝试下方 planMode 服务，再不行回退旧卡。
 *   ①″ planMode legacy 兜底（无 commands 或 commands 执行失败时保留原行为）：
 *      · 已在计划模式（active/pending）→ 不弹卡，引导先提交计划；
 *      · 未在计划模式 → 记录计划意图（含推荐路数）并置 planMode.set(agent, true)。
 *   ② commands 与 planMode 都缺席 / 都失败 → 返回 { handled: false }（回退旧确认卡）。
 * 全部读取 / 执行 try/catch 静默降级（可选服务 ctx.get?.() 同款纪律）。
 *
 * @param {object} ctx cordis context
 * @param {object} agent 调用方 agent
 * @param {string} task 任务原文（种子文本用）
 * @param {object} display resolvePreferredDisplay 的结果（推荐路数 / 种子）
 * @param {object} exec 工具执行上下文（取 abort signal）
 * @returns {Promise<{handled: boolean, text?: string}>} handled=true 时 text 为最终回执
 */
async function enterPlanFirstMode(ctx, agent, task, display, exec) {
  const approvalEarly = readPlanApproval(agent)
  if (approvalEarly !== undefined) {
    // ── NEW-1 第二条 fail-open（P0 补口）+ NEW-4：统一走 approvalLanesOf（唯一判定点）。
    const approvalLanes = approvalLanesOf(approvalEarly)
    const lanes = approvalLanes.lanes
    const parseNote = approvalLanes.unparsed ? '（计划正文未解析到并发路数，按 1 路保守执行）' : ''
    if (approvalLanes.valid === false) {
      try { markConcurrencyConfirmed(agent, 1) } catch { /* 收紧失败也不影响回执（闸另有 fail-open 纪律） */ }
    }
    // 【变更 2026-11-27 badge 绑定并读】深度模型披露与档位解析同序合并：badge UI 绑定 → /tier 绑定。
    const execKey = sessionKeyOf(agent)
    const execDeep = { ...((await readTierBindings(ctx, execKey)) ?? {}), ...(readTierConfig(execKey) ?? {}) }.deep
    const modelNote = execDeep ? '；深度思考模型：' + execDeep.provider + '/' + execDeep.model : ''
    // ── 树接线修复：放行回执追加「计划结构」缩进树段 ──
    // 取数：approvalEarly.workflow（readPlanApproval 已带回；本分支在 consume 之前算好，
    // 不依赖消费顺序）。无 workflow → ''，回执与旧版逐字一致（零回归）。
    const planStructureSection = planStructureTreeSectionOf(approvalEarly.workflow)
    consumePlanApproval(agent)
    return {
      handled: true,
      text: '计划已批准：按计划' + (lanes >= 2 ? '并发 ' + lanes + ' 路执行' : '串行执行') + parseNote + modelNote + '。' + planStructureSection,
    }
  }
  // ── ①′ PTC 优先：commands 可用时优先（携带种子文本）──
  // 判定顺序变更：官方 /plan 命令（dsh-plan-mode lib/index.js:196-236）在 message
  // 非空时除了 set(agent, true) 还会 agent.steer(任务消息)——空参 '/plan' 只开模式
  // 不注入任务，模型进计划模式后看不到「要计划什么 / 建议拆几路」。因此 commands
  // 服务可用时**优先**走命令入口并携带种子文本（原任务 + 并发建议 + 依据 + 结尾句）；
  // planMode 服务仅作 legacy 兜底（没有 commands 的宿主，见下方 ①″）。
  // ── W3-F-08（P2）：可选服务读取一律 try/catch 静默降级（硬约束第 4 条）──
  // 旧实现裸 ctx.get?.('commands')：服务 getter 抛错时整个 suggest_concurrency 失败，
  // 而不是退化成「无 commands → planMode legacy 兜底 → 旧卡」。
  let commands
  try { commands = ctx.get?.('commands') } catch { commands = undefined }
  if (commands !== undefined && commands !== null && typeof commands.execute === 'function') {
    // 种子文本四段（原任务 / 并发建议 / 依据 / 结尾句）+ Issue#2 领取纪律句（固定尾位）
    // 由 planSeedLineOf 统一构造（纯函数导出，test-plan-gate 单测同源；占位与截断规则见其 doc 注释）。
    const seedLine = planSeedLineOf(task, display, { claimDiscipline: true })
    let planEntered = false
    try {
      const signal = exec?.signal ?? new AbortController().signal
      const result = await commands.execute(agent, seedLine, [], signal)
      planEntered = result !== undefined
    } catch { planEntered = false }
    if (planEntered === true) {
      try { notePlanIntent(agent, display.recConcurrency) } catch {}
      return {
        handled: true,
        text: '已进入计划模式：请先与用户确定计划（目标 / 拆分 / 每路执行者 / 每路写入范围 / 验收），用 exit_plan_mode 提交审核；批准后再执行并发（预计 ' + display.recConcurrency + ' 路）。'
          + TASK_CLAIM_DISCIPLINE,
      }
    }
    // commands 在但执行失败 → 继续往下尝试 planMode 服务（legacy 兜底），再不行回退旧卡。
  }
  // ── ①″ legacy 兜底：无 commands（或 commands 执行失败）且宿主提供 planMode 服务 ──
  // 直接置 planMode.set(agent, true)：此路径没有命令入口可携带种子文本，
  // 计划意图（含推荐路数）已由 notePlanIntent 记录，供 exit_plan_mode 提交后回退。
  {
    // W3-F-08：同款 try/catch 降级 —— planMode getter 抛错 = 该服务不可用。
    let planMode
    try { planMode = ctx.get?.('planMode') } catch { planMode = undefined }
    if (planMode !== undefined && planMode !== null && typeof planMode.get === 'function' && typeof planMode.set === 'function') {
      const planState = planMode.get(agent)
      if (planState?.active === true || planState?.pending === true) {
        return { handled: true, text: '当前处于计划模式：请先在对话中完成计划，并用 exit_plan_mode 提交审核；批准后再执行并发。' }
      }
      try { notePlanIntent(agent, display.recConcurrency) } catch {}
      try { planMode.set(agent, true) } catch {}
      return {
        handled: true,
        text: '已进入计划模式：请先与用户确定计划（目标 / 拆分 / 每路执行者 / 每路写入范围 / 验收），用 exit_plan_mode 提交审核；批准后再执行并发（预计 ' + display.recConcurrency + ' 路）。'
          + TASK_CLAIM_DISCIPLINE,
      }
    }
  }
  return { handled: false }
}

/**
 * 把确认结果落到闸 / 轮纪元 / 并发偏好（W4-24：从 execute 整段抽出，行为逐字不变）。
 *
 * M13 + v10（SEC-B-01）**同 tick 三步写序（顺序刻意固定）**：
 * ① recordDecisionEpoch：任何 answered === true 的真实决策都推进轮次纪元
 *    （面板据此清空旧轮）；与闸解锁解耦，串行 / 不派发 / 改选同样写。
 * ② v10 撤销：answered 且该答复**不构成并发同意**时，同轮可能存在早前的并发授权
 *    （如先确认并发 2 路、随后改选「只派 1 路」）—— 撤销 confirmedSessions 条目，
 *    让用户「降并发 / 改串行」的意图在闸层生效：第 2 路起重新被拦。只撤授权：
 *    纪元（①已写）与在跑计数都不动（见 gate.mjs revoke 注释）。
 * ③ markConcurrencyConfirmed：仅 confirmed && concurrencyApproved 时解锁（条件一字不动）；
 *    顺带同刻写纪元（seq 沿用，①②与③共用同一张表），并把用户确认的路数偏好落盘。
 * @param {object} agent 调用方 agent
 * @param {object} confirmation askUserToConfirmConcurrency 的结构化结果
 */
function applyConfirmationToGate(agent, confirmation) {
  if (confirmation.answered === true) recordDecisionEpoch(agent)
  if (confirmation.answered === true && confirmation.concurrencyApproved !== true) {
    revokeConcurrencyConfirmation(agent)
  }
  if (confirmation.confirmed === true && confirmation.concurrencyApproved === true) {
    markConcurrencyConfirmed(agent, confirmation.concurrency)
    saveConcurrencyPreference(agent, confirmation.concurrency)
  }
}

/**
 * 【1.3.0-dev 并发判断会话级开关】关态固定引导文本（单一文案源）。
 *
 * 为什么是一整句固定文本而不是报告：关态语义是「判断层整体不介入」——评分、计划模式、
 * 确认卡、闸/偏好/纪元全部不碰，因此没有可渲染的报告、也不能用报告形状伪装成「已评估」。
 * 文案要给模型**可执行的下一步**（按官方 team 流程直接派发）与**开启入口**
 * （/dispatch on 或子代理模型菜单），否则模型只会原地重试本工具。
 * 文案纪律：中文、无 emoji、不加感叹号。
 */
export const SUGGEST_CONCURRENCY_FLOW_OFF_TEXT = '并发判断已关闭（可用 /dispatch on 或子代理模型菜单开启）：请直接按官方 team 流程派发，不要调用本工具评估。'

/**
 * suggest_concurrency 的 execute 实现（W4-24：从工具定义里抽出，行为逐字不变）。
 *
 * 编排：入口截断 → 四维评分 / 报告 → 计划模式优先 → 确认卡 → 闸/偏好落账 → 回执。
 * 【1.3.0-dev 并发判断会话级开关】在入口截断之后、评分之前多一道关态短路（见下方实现）。
 * @param {object} ctx cordis context
 * @param {object} tierPolicy 具名档位策略表（registerTools(config.tierPolicy) 透传）
 * @param {object} args 工具入参 { task, ask }
 * @param {object} exec 工具执行上下文
 * @returns {Promise<string>} 面向模型的报告文本
 */
async function runSuggestConcurrency(ctx, tierPolicy, args, exec) {
  const agent = exec.agent
  // ── A-02（P1）第 ② 步：入口截断（兜底）──
  //
  // schema 的 maxLength 拦得住合规调用方，拦不住**绕过 schema 的直调**
  // （测试直接 execute、第三方复用工具定义、宿主未来放宽校验）。
  // 这里先按码点截到 MAX_TASK_CHARS 再 trim：截断而非抛错，是为了让
  // 「超长输入」退化成「按前 20KB 给建议」而不是整次调用失败 ——
  // 用户粘贴了整份日志时，拿一个基于开头部分的建议远好过拿一个报错。
  // 截断不静默：报告尾部的「输入超长已截断」提示由 buildReasoningReport 之外的
  // 调用点补（见下方 truncated 标记），确保模型知道自己给的不是全文。
  const rawTask = String(args?.task ?? '')
  const truncated = Array.from(rawTask).length > MAX_TASK_CHARS
  const task = (truncated ? Array.from(rawTask).slice(0, MAX_TASK_CHARS).join('') : rawTask).trim()
  if (task === '') throw new Error('suggest_concurrency 需要非空的 task 描述')

  // ── 【1.3.0-dev 并发判断会话级开关】关态短路 ──
  // 位置刻意选在「空 task 校验之后、scoreTask 之前」：
  //   ① 空 task 是调用方契约错误，报错语义不该随开关漂移（与是否开启判断层无关）；
  //   ② 判断层全链路（评分 → 计划模式 → 确认卡 → 闸/偏好/纪元）都排在 scoreTask 之后，
  //      在此 return 即保证关态下这些环节一处都不被触碰（不评分、不弹卡、不进 plan-first、
  //      不写偏好/确认/纪元）；先把评分跑完再丢弃结果没有任何产品价值。
  // 返回形态与正常分支一致：本函数各分支均为 Promise<string>（工具 output.schema 为 string），
  // 关态直接返回纯文本，不套 withTruncationNotice（截断提示只对评分报告有意义）。
  const flowSessionKey = sessionKeyOf(agent)
  if (flowEnabledOf(ctx, flowSessionKey) === false) return SUGGEST_CONCURRENCY_FLOW_OFF_TEXT

  const { dimensions, verdict } = scoreTask(task)
  const team = teamEnabled(ctx, agent)
  const policy = await readAllowedModels(ctx, agent)
  const report = buildReasoningConcurrencyReport(task, dimensions, verdict, team, policy)
  // ── F2（P1-3）：确认卡与报告正文统一按 plan.mode 渲染 ──
  // 报告正文（buildReasoningReport）按 plan.mode，确认卡（askUserToConfirmConcurrency）
  // 旧实现直接吃 verdict.mode；二者分叉时出现「卡说不派发、正文建议 2 路」。
  // 这里取「与 plan 完全同 mode」的 effectiveVerdict 供**确认卡/覆盖版/闸同意语义**使用：
  // plan 与 verdict 同 mode 时沿用 verdict（保持逐字旧卡），分叉时改用 planVerdictOf。
  // 审计修法二选一，本实现取 (b)：卡与正文统一按 plan.mode 渲染（最小改动面，
  // 不触碰 scoreTask 冻结语料与既有 verdict 消费者）。
  const plan = reasoningPlanOf(task, { dimensions, verdict })
  // ── W3-F-01（P1）：比较键必须同时含 mode **与 concurrency** ──
  // 旧实现只比 mode：用户显式「最多 3 路」被评分器读成 8 路时（同为 parallel），
  // plan.concurrency=3 被丢弃 → 卡片/闸/报告全按 8 路走（实测卡片写
  // 「评定：建议 8 路同时做（10 件事，最多 3 路）」）。任一不同即改用 planVerdictOf。
  const samePlan = plan.mode === verdict.mode && plan.concurrency === verdict.concurrency
  const effectiveVerdict = samePlan
    ? verdict
    : planVerdictOf(task, { dimensions, verdict })

  // ask 默认 true：默认就要用户拍板
  //
  // round-7b：ask:false **不再**自动解锁并发闸（第七轮审计 R3-01 发现）。
  //
  // 初版让 ask:false 直接 markConcurrencyConfirmed，且拦截文案还教模型
  // "传 ask:false 就能继续"——等于闸自己写出了绕过方法：模型只要每次都传
  // ask:false，就能在用户零参与的情况下无限并发派发，闸形同虚设。
  //
  // 现在 ask:false 的语义严格限定为「不弹确认卡片、只返回建议文本」，
  // **不解锁**。要真正解除限制，用户必须通过卡片做出选择（拿到答复）。
  // 用户口头说"你决定"时，正确做法是模型照常弹卡片并在卡片里体现用户已授权，
  // 而不是自己给自己发许可。
  if (args?.ask === false) return withTruncationNotice(report, truncated)

  // ── 子项四（自有设计③）：并发偏好两层持久化 ──
  // 读序：工作区 .dsh/subroute.json > 全局 ~/.dsh/subroute.json > 无。
  // 读到偏好时确认卡的推荐路数取偏好值（卡片正文标注来源），**仍逐次问不免除**
  // （历史设计教训：会话级沿用 = 长会话里默认档被静默固化、绕过用户）。
  // 读写全部 Node fs try/catch 静默降级 —— 偏好只是推荐项的取值来源，
  // 任何 I/O 失败都不能影响确认卡 / 闸的本体行为。
  const preference = readConcurrencyPreference(agent)
  // R-01：偏好 → 显示用推荐路数（卡片 / 报告 / 回执 / 闸单一真相源）。传给卡片复用，
  // 避免下面重建报告时再算一遍 brief（同一份计算，逐字同源）。
  const display = resolvePreferredDisplay(effectiveVerdict, dimensions, task, preference)

  // ── 并发确认卡之上的官方计划闸（plan-first；判定顺序见 enterPlanFirstMode）──
  const planFirst = await enterPlanFirstMode(ctx, agent, task, display, exec)
  if (planFirst.handled === true) return withTruncationNotice(planFirst.text, truncated)

  // 【档位路由显式化 2026-11-27】把档位策略传进确认卡（第 8 参 tierPolicy）。
  const confirmation = await askUserToConfirmConcurrency(ctx, agent, effectiveVerdict, dimensions, task, preference, display, tierPolicy)
  // round-7：只有**真正拿到用户答复**才解锁并发闸。
  // 用显式 confirmed 字段判定，不再依赖 text 前缀——
  // 前缀是文案，文案一改就会静默失效（这正是本轮要消除的那类脆弱耦合）。
  //
  // R1/P1（第二轮三层审计 L2-C1）：**答复 ≠ 同意并发**。早先只要拿到答复就写
  // confirmed: true（哪怕用户选的是「不派发」「改为串行」或写了句自定义输入），
  // 于是闸把「用户拒绝并发」读成「用户授权并发」，本会话永久放行后续并发派发。
  // 现在解锁要求两个结构化字段同时成立：concurrencyApproved 由「用户选择 vs
  // 建议 mode」的**选项语义表**得出（见 receiptOfConcurrencyAnswer），
  // confirmed 保留为同义兼容字段 —— 两者都读，任一为 false 都不解锁。
  // v10（SEC-B-01 / 仲裁 ARB-P3-05）：**非并发答复还要撤销同轮既有授权**。
  // v8（t3 问题4 授权粒度）：把本选项授权的路数上限 N 传给闸。
  // 写序与理由见 applyConfirmationToGate 的注释（M13 职责分离）。
  applyConfirmationToGate(agent, confirmation)
  if (confirmation.override !== true) {
    // ── R-01：偏好生效且用户按建议确认并发时，完整报告正文的并发数也要与卡片/闸同源 ──
    // 旧实现 report 在偏好生效前按 verdict.concurrency（默认 4 路）生成，模型读到
    // 「建议 4 路 / 这 4 路必须在同一条消息里发起」会派 4 路，第 4 路被上限 3 拦（矛盾）。
    // 这里用 display.recConcurrency 重建整个报告（推理段 headline / 附录「建议：并发 N 路」/
    // 执行要点「这 N 路必须…」全部同源）。无偏好 / 非并行 / 未获并发授权时沿用原 report
    // （逐字不变，冻结用例零影响——它们都无偏好）。concurrencyRange.max 同步为推荐值，
    // 使报告「可下调至 min 路（推荐 N 路）」与结论一致，不再残留旧的「推荐 4 路」。
    const applyPreferred = display.preferredUsable === true
      && effectiveVerdict.mode === 'parallel'
      && confirmation.concurrencyApproved === true
    // ── W3-F-02（P1）：整份重建必须用**同一个最终 verdict** ──
    // 旧实现 hand-roll 只覆盖 concurrency / concurrencyRange 两个字段：batches /
    // efficiencyGain / facts 全是旧 verdict 的，报告出现「建议 3 路 + 共需 2 批
    // （每批 3 路）」（10 件按 3 路实为 4 批）与「效率：高…约快 5 倍」。
    // display.finalVerdict 由 resolvePreferredDisplay 单点重建（verdictForConcurrency），
    // 卡片 / 报告 / 闸授权（confirmation.concurrency）读同一份数字。
    const body = applyPreferred && display.finalVerdict !== undefined
      ? buildReasoningConcurrencyReport(task, dimensions, display.finalVerdict, team, policy)
      : report
    return withTruncationNotice(`${body}\n\n${confirmation.text}`, truncated)
  }
  // 用户明确改选（非推荐项）：原报告里的并行执行指令必须整段丢弃，
  // 否则「建议并发 N 路…这 N 路必须在同一条消息里发起」会和用户选择的
  // 「改为串行 / 不派发」同框矛盾（P1-3）。覆盖版只保留任务、确认与原建议摘要。
  return withTruncationNotice(buildOverrideReport(task, effectiveVerdict, confirmation), truncated)
}

/**
 * suggest_concurrency 工具定义（W4-24：273 行 → 工具定义 + runSuggestConcurrency 编排）。
 * 只保留「定义 / 注册面」，全部执行逻辑在 runSuggestConcurrency。
 * 【档位路由显式化 2026-11-27】tierPolicy：registerTools(config.tierPolicy) 透传，
 * 经 askUserToConfirmConcurrency → resolveModelTierOf 进入具名档位解析（缺省纯启发式）。
 */
function makeConcurrencyTool(ctx, tierPolicy = defaultTierPolicy()) {
  return {
    name: 'suggest_concurrency',
    description: CONCURRENCY_TOOL_DESCRIPTION,
    parameters: CONCURRENCY_TOOL_PARAMETERS,
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: String(value) }],
    },
    // 会阻塞等待用户回答，不能与其它工具并发（避免多个确认卡互相干扰）。
    // 只有显式 ask:false 的纯咨询调用才是只读可并发的。
    isConcurrencySafe: (args) => args?.ask === false,
    async execute(args, exec) {
      return runSuggestConcurrency(ctx, tierPolicy, args, exec)
    },
  }
}


/**
 * verdict → 人类可读的执行方式（本模块内部调用；导入自 messages.mjs，见文件顶部）。
 *
 * W3-F-18：这里曾用 re-export 兼容「潜在外部引用」—— 全仓 grep 无任何模块从
 * tools.mjs 导入该符号（定义与消费都在 messages.mjs / tools.mjs 内部），属死导出，
 * 已删除。保留本注释说明迁移历史（要引用请直接从 messages.mjs 导入）。
 */

/**
 * 用户改选后的覆盖版报告（P1-3）。
 *
 * 原报告按「建议」生成，含「执行要点（官方要求）：这 N 路必须在同一条消息里
 * 一起发起」等并行执行指令。用户明确改选「改为串行 / 不派发」后继续返回
 * 原报告就是同框矛盾——模型可能一边看到「按用户选择执行」一边看到「并发 N 路」。
 * 因此覆盖版只保留任务、用户确认与原建议摘要，不含任何并行执行指令。
 *
 * @param {string} task 原始任务描述
 * @param {object} verdict 原建议（仅用于生成「原建议」摘要）
 * @param {{text: string}} confirmation askUserToConfirmConcurrency 的结构化结果
 * @returns {string}
 */
function buildOverrideReport(task, verdict, confirmation) {
  const lines = []
  lines.push('并发建议（已按用户选择覆盖）')
  lines.push('────────────────────────')
  lines.push(`任务：${truncateSafe(oneLine(task), 60)}`)
  lines.push('')
  lines.push(confirmation.text)
  lines.push(`原建议：${concurrencyModeLabel(verdict)}（已覆盖）`)
  return lines.join('\n')
}

/**
 * 并发数来源的短语版（卡片「评定：」段用）。
 *
 * 【人话化变更 2026-11-26】来源文案已由 concurrency.mjs 的 derivationOfBrief
 * 直接输出人话（如「8 件事，最多 4 路」），这里只做**超预算改写**。
 *
 * 【截断病修复 2026-11-26】旧实现 value.length > 20 → slice(0,19) + '…'：
 * 卡面「评定：建议 4 路同时做（8 件事，最多 4…）」这种半句就是这么来的。现按用户口径
 * 「超预算时丢括注只留主句」：
 *   ① 装得下（≤ DERIVATION_MAX 20 字）→ 原样；
 *   ② 超了 → 先去掉括注「（…）」整块；
 *   ③ 还超 → 只留主句（第一个「，」前的部分）。
 * 全程不 slice，不留省略号。
 */
const DERIVATION_MAX = 20
function derivationBrief(text) {
  const value = String(text ?? '').replace(/\s+/gu, ' ').trim()
  if (Array.from(value).length <= DERIVATION_MAX) return value
  const withoutNote = value.replace(/（[^）]*）/gu, '').trim()
  if (Array.from(withoutNote).length <= DERIVATION_MAX) return withoutNote
  return withoutNote.split('，')[0].trim()
}

/**
 * 把并发方案做成一张选项卡，请用户确认。
 *
 * 用官方 `ctx.userQuestions` seam —— 与 `ask_user_question` 工具同一套机制，
 * 因此 Web 端会渲染成标准的可点选卡片，而不是纯文本。
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {object|undefined} agent
 * @param {object} verdict scoreTask 的决策结果
 * @param {object} [dimensions] scoreTask 的四维评分（用于卡片里的「依据」摘要）
 * @returns {Promise<{
 *   text: string,
 *   selected: string,
 *   recommended: string,
 *   override: boolean,
 *   answered: boolean,
 *   concurrencyApproved: boolean,
 *   confirmed: boolean,
 * }>}
 *   text：供报告尾部追加的「确认结果」段落；
 *   selected：用户选中的选项 label（空串表示未选或自定义输入）；
 *   recommended：推荐项 label；
 *   override：用户选了非推荐项（true 时必须按用户选择执行，并抑制原并行指令）；
 *   answered：用户**真的作答过**（选了某个选项或写了自定义输入）。
 *     未作答 / 超时 / 环境无提问能力 / 提问抛错 → false；
 *   concurrencyApproved：该答复**是否构成「同意并发」**（唯一解锁依据）。
 *     由「用户选择 vs 建议 mode」的结构化语义表算出，不解析文案：
 *       · 按建议执行 且建议 mode === 'parallel' → true；
 *       · 明确改选为「并发 N 路」 → true；
 *       · single 模式改选「改为派发子代理」（副标题「由你决定拆几路」）→ true
 *         （L3：文案把拆分决定权交给执行方，本身就是并发授权，旗标必须同步）；
 *       · 改为串行 / 不派发 / 「改为串行派发」/ 自定义输入 / 未作答 → false。
 *   confirmed：concurrencyApproved 的同义兼容别名（调用点与既有审计断言读它；
 *     语义自 R1 起收紧为「答复了，且答复本身就是同意并发」）。
 *
 * 导出说明：本函数是 P1 修复的核心（确认语义），导出供测试**直接**断言每个字段，
 * 而不是靠源码正则或间接推断 —— 修复必须能被单元测试钉死，否则下次重构会静默失效。
 */
/**
 * 三档并发选项（v10 子项四；自有设计②「下限/中位/上限三档，推荐下限」）。
 *
 * 区间来自 verdict.concurrencyRange（经 brief 对齐后的 range0）：
 *   min = 可下调下限（保证至少摊薄派发成本），max = 推荐值（单批纪律上限）。
 * 推荐档 preferred（默认 = min 下限；偏好覆盖）在 label 上标「（推荐）」；
 * 与推荐档不同且 delta > 1 的档位补「±k」后缀（delta ≤ 1 省略，避免「下限 2 路（+0）」噪声）。
 *
 * @param {number} min 区间下限（可下调下限）
 * @param {number} max 区间上限（推荐值）
 * @param {number} preferred 推荐路数（偏好或下限）
 * @param {string} sourceNote 偏好来源标注（无偏好为空串）
 * @param {string} taskNote 本任务适配短注（B2-4：如「本任务 3 个单元」；旧调用点不传 = 不追加）
 * @returns {Array<{label: string, description: string, concurrency: number}>}
 */
export function concurrencyTierOptions(min, max, preferred, sourceNote = '', taskNote = '') {
  const note = String(sourceNote ?? '')
  // ── R-02（2026-11-25 P1 收口）：窄区间三档去重 ──
  // 候选档 [下限, 中位, 上限] 在窄区间会重复同一数值：
  //   range 2-3 → [2, floor(5/2)=2, 3] = [2,2,3]
  //   range 2-2 → [2,2,2]
  // 旧实现逐项 push，range 2-3 会产出两个完全相同的「改为并发 2 路（推荐）」，
  // range 2-2 会产出三个重复档（仲裁 R-02 实测）。先按数值去重（同值合并为单档），
  // 再逐档生成；去重后不足三档时在 description 标注「区间过窄」，如实告知可选档被合并
  // （不静默吞掉信息）。range 2-4 仍是完整三档，不受影响。
  const candidates = [min, Math.floor((min + max) / 2), max].filter((value) => Number.isFinite(value))
  const values = [...new Set(candidates)]
  const narrow = values.length < 3
  const tiers = []
  for (const value of values) {
    const delta = value - preferred
    const deltaNote = delta === 0
      ? ''
      : Math.abs(delta) > 1
        ? '（相对推荐 ' + (delta > 0 ? '+' : '') + delta + ' 路）'
        : ''
    const recommendNote = delta === 0 ? '（推荐）' + note : ''
    const narrowNote = narrow ? '（区间过窄，可选档不足三档）' : ''
    // B2-4：把「本任务有几个单元」写进档位描述（适配理由），不加功能介绍。
    const taskPart = String(taskNote ?? '') !== '' ? '；' + String(taskNote) : ''
    tiers.push({
      label: `改为并发 ${value} 路${recommendNote}${deltaNote}`,
      description: `${value} 路子代理并发执行${delta === 0 && note !== '' ? '，' + note.replace(/[（）]/g, '') : ''}${narrowNote}${taskPart}`,
      concurrency: value,
    })
  }
  return tiers
}

/**
 * 偏好 → 推荐路数（v10 子项四）。
 *
 * 只在偏好值能安全落进本任务的并发区间 [min, max] 时采纳（越界不采纳——偏好是
 * 「路数习惯」，不能覆盖单批纪律上限与规模下限）；并行模式外（serial/single）不采纳。
 * @param {{concurrency: number, source: string}|undefined} preference readConcurrencyPreference 的结果
 * @param {{min: number, max: number}} range 并发区间
 * @returns {{value: number, source: string|undefined}} value = 推荐路数；source 未采纳时 undefined
 */
export function preferredConcurrency(preference, range) {
  const value = Number(preference?.concurrency)
  const usable = Number.isFinite(value) && value >= 1
    && range?.max !== undefined && value >= range.min && value <= range.max
  return usable
    ? { value: Math.floor(value), source: String(preference.source ?? '偏好') }
    : { value: range?.min ?? 1, source: undefined }
}

// ═══════════════════════════════════════════════════════════════════════════
// 42-模型档第二问（2026-11-26）：确认卡第二问「模型档选什么？」+ 答复按 id 分流
// ═══════════════════════════════════════════════════════════════════════════
//
// 需求（用户点名）：并发方案的确认卡后面再跟一问「模型档」，三选项
//   强模型（推荐）/ 快速模型 / 指定模型（手填模型名，走 custom 通道）。
// 答复回来后**按 question id 分流**（不再只读 answers[0]）：
//   · 'concurrency-plan' → 走既有并发语义表（一字不动）；
//   · 'model-tier'       → 只影响「派给子代理用什么模型」，**不参与**并发授权判定
//     （模型档是资源选择，不是「同意并发」的表态 —— 两者绝不能互相污染，
//      否则用户随便点个「快速模型」就把闸解锁了）。
//
// 手填模型名的校验链复用 check_subagent_selection 的既有链路（不新开一套）：
//   ① hasDiscoveryTool  —— 「list_subagent_models」对当前 agent 可见性（README:356 的同一条）；
//   ② readAllowedModels —— 共享投影 subagentModelSelectionPolicy（官方白名单唯一真相源）；
//   ③ allowedRoutesFrom —— 无记录策略时回退「父代理当前路由」（与官方 assertAllowedModelSelection 同义）。
// 合法 → 把 provider/model 作为**派发参数**写进回执；不合法 → 回退强模型档并写明原因。
// **禁止静默替换**：任何回退都必须出现在回执文字里（回执是模型读的那份报告）。

/** 第一问（并发方案）的 question id —— 构造与分流共用的唯一真相源。 */
export const PLAN_QUESTION_ID = 'concurrency-plan'

/** 第二问（模型档）的 question id —— 构造与分流共用的唯一真相源。 */
export const MODEL_TIER_QUESTION_ID = 'model-tier'

/**
 * 模型档三选项的 label（**构造选项与分流答复共用的唯一真相源**）。
 * 改文案必须同步改这里：分流只认这三条 label（不解析前缀，避免「改一个字就静默失效」）。
 */
export const MODEL_TIER_LABELS = Object.freeze({
  strong: '强模型（推荐）',
  fast: '快速模型',
  custom: '指定模型',
})

/** 未作答 / 缺答 / 退化的统一缺省：强模型档，且**不**编造任何回执文字。 */
function emptyModelTier() {
  return { name: 'strong', answered: false, route: undefined, notice: '', suffix: '' }
}

/** 取一条答复的 selected[0]（非字符串 / 缺失一律空串，不猜）。 */
function firstSelectedOf(answer) {
  const selected = Array.isArray(answer?.selected) ? answer.selected : []
  return typeof selected[0] === 'string' ? selected[0] : ''
}

/** 取一条答复的 custom（空串视为未填，与既有 custom 通道契约同款）。 */
function customOf(answer) {
  return typeof answer?.custom === 'string' && answer.custom.length > 0 ? answer.custom : ''
}

/**
 * ── 答复按 id 分流（42 核心）──
 *
 * 官方返回形状（本机 app.asar 内 dsh-tool-ask-user/src/index.ts + dsh-user-questions/
 * src/types.ts）：`{ answers: [{ id, selected: string[], custom?: string }] }`，一条问题
 * 一条答复、id 由调用方给定并被原样回传。因此**按 id 认领**是唯一不依赖顺序的读法。
 *
 * 兼容旧替身 / 第三方 answerer：只回一条、且 id 不是模型档时，按旧行为当作并发方案
 * 答复（旧实现就是 `answers[0]`；没有这条兜底，第三方 UI 会被当成「用户未作答」）。
 *
 * @param {{answers?: Array<object>}|undefined} answer
 * @returns {{plan: object|undefined, tier: object|undefined}}
 */
export function splitAnswerBatch(answer) {
  const list = Array.isArray(answer?.answers) ? answer.answers : []
  const byId = new Map()
  for (const item of list) {
    if (item === null || typeof item !== 'object') continue
    const id = item.id
    if (typeof id !== 'string' || id === '') continue
    if (byId.has(id)) continue // 同一 id 重复 → 只认第一条（不合并，避免猜）
    byId.set(id, item)
  }
  let plan = byId.get(PLAN_QUESTION_ID)
  if (plan === undefined && list.length === 1 && byId.size === 1) {
    const only = list[0]
    if (only !== null && typeof only === 'object' && only.id !== MODEL_TIER_QUESTION_ID) plan = only
  }
  return { plan, tier: byId.get(MODEL_TIER_QUESTION_ID) }
}

/**
 * 手填模型名 → 白名单路由（复用 check_subagent_selection 的三步链路）。
 *
 * 只做**校验与解析**，不派发：命中就返回该条白名单路由（provider + model），
 * 供回执写进派发参数。
 *
 * @param {object} ctx cordis context
 * @param {object} agent 调用方 agent
 * @param {string} typed 用户手填的模型名（可写 `model` 或 `provider/model`）
 * @returns {Promise<{ok: true, route: {provider: string, model: string}}
 *   | {ok: false, reason: 'empty'|'no-discovery'|'no-whitelist'|'not-listed',
 *      available?: Array<{provider: string, model: string}>}>}
 */
async function typedRouteOf(ctx, agent, typed) {
  const name = String(typed ?? '').trim().replace(/^`+|`+$/g, '')
  if (name === '') return { ok: false, reason: 'empty' }
  // ① list_subagent_models 可见性：注册=false 时模型无从查询可选路由（README:356 原文）。
  const discovery = hasDiscoveryTool(ctx, agent)
  if (discovery === false) return { ok: false, reason: 'no-discovery' }
  // ② 本会话白名单（共享投影；读路径不注册，见 projection.mjs P1-2）。
  const policy = await readAllowedModels(ctx, agent)
  // ③ 无记录策略 → 官方只允许父代理当前路由（allowedRoutesFrom 已按此回退）。
  const routes = allowedRoutesFrom(agent, policy)
  if (!Array.isArray(routes) || routes.length === 0) return { ok: false, reason: 'no-whitelist' }
  const lowered = name.toLowerCase()
  const hit = routes.find((route) =>
    String(route.model).toLowerCase() === lowered
    || `${route.provider}/${route.model}`.toLowerCase() === lowered)
  if (hit === undefined) return { ok: false, reason: 'not-listed', available: routes }
  return { ok: true, route: { provider: hit.provider, model: hit.model } }
}

/** 白名单的可选路由短列（写进回退回执，帮用户知道「该填什么」；超 5 条只说条数）。 */
function availableRoutesNote(routes) {
  const shown = routes.slice(0, 5).map((route) => `${route.provider}/${route.model}`)
  const more = routes.length > shown.length ? ` 等 ${routes.length} 条` : ''
  return shown.join('、') + more
}

/**
 * 具名档位 → 白名单路由（【档位路由显式化 2026-11-27】）。
 *
 * 纯函数、零 I/O：把 tier-policy.resolveTierRoute 的映射结果收敛成两种结局，
 * 供强/快档分支与测试共用（「不复制第二份逻辑」纪律 —— 映射规则只活在 tier-policy）：
 *   · 解析成功 → { tier, route }（route 含 provider/model，白名单条目带 effort 才附带）；
 *   · 解析失败（no-whitelist / no-match 等失败 reason）→ { tier, route: undefined }。
 *
 * 档位映射：强模型档 → 'deep'；快速模型档 → 'cheap'（TIER_IDS 的 'standard' 属评分器域，
 * 第二问没有对应选项，不走此函数）。失败不编造：绝不拿别的模型顶上。
 *
 * @param {'deep'|'cheap'} tier TIER_IDS 中的具名档位
 * @param {Array<{provider: string, model: string, effort?: string}>} allowedRoutes 本会话白名单
 * @param {object} [policy] 档位策略（缺省 defaultTierPolicy()，仅白名单启发式）
 * @returns {{tier: 'deep'|'cheap', route: {provider: string, model: string, effort?: string}|undefined}}
 */
export function resolveNamedTierOf(tier, allowedRoutes, policy = defaultTierPolicy()) {
  const verdict = resolveTierRoute(tier, allowedRoutes, policy)
  return verdict.ok === true
    ? { tier, route: verdict.route }
    : { tier, route: undefined }
}

/**
 * ── 模型档答复 → 结构化结论 + 回执文字（42；【档位路由显式化 2026-11-27】升级）──
 *
 * 三种结局各自带到回执里（**绝不静默替换**）：
 *   · 强模型 / 快速模型：写明选中的档；**本会话白名单可解析时**还给出对应的
 *     provider/model 派发参数（回执写「→ provider/model」与原样可抄的传参写法）；
 *     白名单解析不出（no-whitelist / no-match）→ 如实写「沿用徽标/父路由」，
 *     route 保持 undefined —— 绝不拿别的模型顶上，也绝不编造一条路由；
 *   · 指定模型 + 命中白名单：写明「已按你指定的模型 X 派发（provider=…, model=…）」；
 *   · 指定模型 + 未命中/无法校验：**回退强模型档**，并写明具体原因与可选路由
 *     （回退语义仍是「沿用父路由」，不按档位解析路由 —— 「绝不拿别的模型顶上」不变式保持）。
 *
 * @param {object} ctx cordis context
 * @param {object} agent 调用方 agent
 * @param {object|undefined} tierAnswer 第二问的答复（可能缺失）
 * @param {object} [policy] 档位策略（缺省 defaultTierPolicy()；测试注入点）
 * @returns {Promise<{name: 'strong'|'fast'|'custom', answered: boolean,
 *   route: {provider: string, model: string}|undefined, notice: string, suffix: string}>}
 */
async function resolveModelTierOf(ctx, agent, tierAnswer, policy = defaultTierPolicy()) {
  // 【变更 2026-11-27 档位配置】会话档位绑定优先：用户经 /tier 显式编辑过的档位
  // （如 /tier 深度 → 某 provider/model）必须压过白名单关键词启发式 ——
  // 合并序 { ...默认策略, ...会话绑定 }，显式绑定覆盖同档缺省（空串启发式），
  // 未绑定的档位维持缺省。readTierConfig 失败/未设置 → undefined → 纯缺省，行为逐字不变。
  // 【变更 2026-11-27 badge 绑定并读】badgeBindings 是 01 徽标「深度思考代理模型」
  // 二级菜单写下的 UI 绑定（readTierBindings 读徽标宿主会话表，async、读不到 →
  // undefined）；tier-config（/tier 命令）仍优先于它 —— 合并序 badge → tier-config。
  const sessionKey = sessionKeyOf(agent)
  const badgeBindings = await readTierBindings(ctx, sessionKey)
  const sessionPolicy = { ...(badgeBindings ?? {}), ...(readTierConfig(sessionKey) ?? {}) }
  const effectivePolicy = { ...(policy ?? defaultTierPolicy()), ...(sessionPolicy ?? {}) }
  const selected = firstSelectedOf(tierAnswer)
  const custom = customOf(tierAnswer)
  if (selected === '' && custom === '') return emptyModelTier()
  if (selected === MODEL_TIER_LABELS.strong) {
    // 前缀刻意用「派发模型档」而不是「模型档」：报告正文里已有「模型档：深度档」
    // （= 评分器推荐的档位），两者同时出现时用不同前缀才分得清「建议」与「用户的选择」。
    const notice = '派发模型档：强模型（更仔细、更慢、更贵）'
    // 【档位路由显式化 2026-11-27】白名单可解析 → 按深度档给出具体派发路由；
    // 解析不出（no-whitelist / no-match）→ route 保持 undefined，回执如实写沿用父路由。
    // 【变更 2026-11-27 档位配置】policy → effectivePolicy：/tier 绑定的深度模型优先。
    const resolved = resolveNamedTierOf('deep', allowedRoutesFrom(agent, await readAllowedModels(ctx, agent)), effectivePolicy)
    if (resolved.route === undefined) {
      const suffix = notice + '；本会话白名单无匹配路由，沿用徽标/父路由'
      return { name: 'strong', answered: true, route: undefined, notice, suffix }
    }
    const route = resolved.route
    const suffix = `${notice} → ${formatRoute(route)}（派发时传 provider: "${route.provider}", model: "${route.model}"）`
    return { name: 'strong', answered: true, route, notice, suffix }
  }
  if (selected === MODEL_TIER_LABELS.fast) {
    const notice = '派发模型档：快速模型（挑白名单里更快更便宜的）'
    // 【档位路由显式化 2026-11-27】与强模型档同一条解析链（同一函数、同一 policy），
    // 只是档位映射不同：快速模型档 → 'cheap'。
    // 【变更 2026-11-27 档位配置】policy → effectivePolicy：/tier 绑定的快速模型优先。
    const resolved = resolveNamedTierOf('cheap', allowedRoutesFrom(agent, await readAllowedModels(ctx, agent)), effectivePolicy)
    if (resolved.route === undefined) {
      const suffix = notice + '；本会话白名单无匹配路由，沿用徽标/父路由'
      return { name: 'fast', answered: true, route: undefined, notice, suffix }
    }
    const route = resolved.route
    const suffix = `${notice} → ${formatRoute(route)}（派发时传 provider: "${route.provider}", model: "${route.model}"）`
    return { name: 'fast', answered: true, route, notice, suffix }
  }
  // 用户**没有**点任何选项、只写了自定义文本：按「手填模型名」同等对待
  // （与既有 custom 通道契约一致：selected 空 + custom 非空 = 用户自己写的答案）。
  const typed = selected === MODEL_TIER_LABELS.custom ? custom : (selected === '' ? custom : '')
  if (selected !== MODEL_TIER_LABELS.custom && selected !== '') {
    // 未登记的 label（宿主 / 第三方 UI 回填）→ 不猜档位，按缺省强模型档并如实标注。
    const notice = `⚠ 未识别的模型档选项「${selected}」，已回退强模型档`
    return { name: 'strong', answered: true, route: undefined, notice, suffix: notice }
  }
  const verdict = await typedRouteOf(ctx, agent, typed)
  if (verdict.ok === true) {
    const route = verdict.route
    const notice = `已按你指定的模型 ${formatRoute(route)} 派发`
    return {
      name: 'custom',
      answered: true,
      route,
      notice,
      suffix: `${notice}（派发时传 provider: "${route.provider}", model: "${route.model}"）`,
    }
  }
  const shownName = String(typed ?? '').trim() === '' ? '（空）' : `「${String(typed).trim()}」`
  const reasonText = verdict.reason === 'empty'
    ? '选了「指定模型」但没填模型名'
    : verdict.reason === 'no-discovery'
      ? `本会话没有 list_subagent_models，无法校验手填模型${shownName}`
      : verdict.reason === 'no-whitelist'
        ? `读不到本会话白名单，无法校验手填模型${shownName}`
        : `填的模型${shownName}不在白名单`
  const options = Array.isArray(verdict.available) && verdict.available.length > 0
    ? `（可选：${availableRoutesNote(verdict.available)}）`
    : ''
  const notice = `⚠ ${reasonText}，已回退强模型档${options}`
  return { name: 'strong', answered: true, route: undefined, notice, suffix: notice }
}

/**
 * 构造第二问「模型档选什么？」。
 *
 * 强模型档的描述写**本任务适配理由**（读 verdict.modelTier / dimensions.deep 同一次判定，
 * 不新判）：推理重 → 「{任务性质}重推理，更仔细更慢更贵」；其余 → 「稳一点更保险，更仔细更慢更贵」。
 * 描述预算 30 字（与既有选项短句同款，GUI 单行装得下）。
 *
 * @param {object} verdict 生效 verdict（读 modelTier，不重算）
 * @param {object} dimensions 四维评分（读 deep.level）
 * @param {object|null} narrative 同一份分析的文案素材（取 nature；缺失不编造）
 * @param {object} [tierConfig] 【变更 2026-11-27 档位配置】readTierConfig(sessionKey) 的结果
 *   （deep/standard/cheap → {provider,model,effort?}；未绑定/读取失败 = undefined）。
 *   只用于 detail 首句提示「当前深度思考模型」；缺失时逐字退回旧文案。
 * @returns {{id: string, header: string, question: string, detail: string,
 *   options: Array<{label: string, description: string}>}}
 */
export function modelTierQuestionOf(verdict, dimensions, narrative, tierConfig) {
  const rawNature = narrative === null || narrative === undefined ? '' : String(narrative.nature ?? '')
  // natureNote 不再按 12 字切片（半句话的另一个来源）：整词装得下才带，装不下就不带。
  const natureNote = rawNature === '' ? '' : `${rawNature}类`
  const deepLevel = dimensions?.deep?.level
  const heavy = verdict?.modelTier === 'deep' || deepLevel === 'high'
  // 【截断病修复 2026-11-26】描述超 30 字时不再 clipSegment（会把「更仔细更慢更贵」砍半句），
  // 改为整句候选降级：带性质 → 不带性质 → 短句。
  const strongReason = heavy
    ? pickWholeOf([
      `${natureNote}重推理，更仔细更慢更贵`,
      '重推理，更仔细更慢更贵',
      '稳一点更保险，更仔细更慢更贵',
    ], CARD_SEGMENT_MAX)
    : '稳一点更保险，更仔细更慢更贵'
  return {
    id: MODEL_TIER_QUESTION_ID,
    header: '模型档',
    question: '模型档选什么？',
    // 【变更 2026-11-27 档位配置】detail 首句按本会话深度绑定分两种形态（披露当前深度模型）：
    //   · tierConfig?.deep 有值 → 「当前深度思考模型：provider/model。」
    //   · 未绑定 → 「深度思考模型未设置（可先 /tier 深度 选择）。」
    //   后半句「手填模型名会先查本会话白名单…」逐字保留（既有断言钉「白名单/悄悄」）。
    //   选项顺序 / 标签 / 描述一字不动。
    detail: (tierConfig !== null && typeof tierConfig === 'object' && tierConfig.deep !== undefined
      ? `当前深度思考模型：${String(tierConfig.deep.provider ?? '')}/${String(tierConfig.deep.model ?? '')}。`
      : '深度思考模型未设置（可先 /tier 深度 选择）。')
      + '手填模型名会先查本会话白名单；不在白名单就回退强模型档，不会悄悄换成别的模型。',
    options: [
      { label: MODEL_TIER_LABELS.strong, description: strongReason },
      { label: MODEL_TIER_LABELS.fast, description: '便宜快，适合机械操作型' },
      { label: MODEL_TIER_LABELS.custom, description: '手填模型名' },
    ],
  }
}

/**
 * ── R-01（2026-11-25 P1 收口）：偏好 → 显示用推荐路数（卡片 / 报告 / 回执 / 闸单一真相源）──
 *
 * 仲裁 R-01：偏好=3 时，卡面/问题/选项/闸授权都是 3 路，但「评定行 / 完整报告 / 回执」
 * 仍按 verdict.concurrency（默认 4 路）渲染 → 模型按报告派 4 路，第 4 路被上限 3 拦，
 * 自相矛盾。根因是这三处各自用未叠加偏好的 verdict 生成。
 *
 * 修法：把「范围 → 偏好 → 推荐路数 → 来源标注」抽成**唯一实现**，execute（重建报告）
 * 与 askUserToConfirmConcurrency（评定行 / 回执）共用，绝不复制计算。无偏好时
 * preferredUsable=false，modeLabel 仍逐字等于旧版（冻结兼容），绝不改写默认卡片。
 *
 * @param {object} verdict 用于卡片/闸的 effectiveVerdict（plan 与 verdict 同 mode）
 * @param {object} dimensions 四维评分
 * @param {string} task 任务原文（空串则跳过任务特定区间，只用 verdict.concurrencyRange）
 * @param {object|undefined} preference readConcurrencyPreference 的结果
 * @returns {{detailTask0: string, brief0: object|null, range0: {min:number,max:number},
 *   preferred: object, preferredUsable: boolean, recConcurrency: number, recSourceNote: string}}
 *
 * 【变更 2026-11-30 v1.0.0】导出供 /dispatch 命令复用：命令入口与 suggest_concurrency
 * 必须走同一份「偏好 → 推荐路数 → 简报」计算，绝不复制第二份公式（避免口径漂移）。
 */
export function resolvePreferredDisplay(verdict, dimensions, task, preference) {
  const detailTask0 = typeof task === 'string' ? task.trim() : ''
  // W3-F-22：整张卡片只做一次结构解析（brief / 叙事 / 批次都复用同一份 analysis）。
  const analysis0 = detailTask0 === '' ? null : analyzeTask(detailTask0)
  const briefBase = detailTask0 === ''
    ? null
    : buildReasoningBrief(detailTask0, { dimensions, verdict, analysis: analysis0 })
  const range0 = { min: briefBase !== null ? briefBase.rangeMin : verdict.concurrencyRange.min,
    max: briefBase !== null ? briefBase.rangeMax : verdict.concurrencyRange.max }
  const preferred = preferredConcurrency(preference, range0)
  const preferredUsable = preferred.source !== undefined
  const recConcurrency = preferredUsable ? preferred.value : verdict.concurrency
  // ── W3-F-02（P1）：偏好生效时先重建**最终 verdict**，卡片/报告/闸共用同一份数字 ──
  // 旧实现只覆写 concurrency / concurrencyRange：batches 仍是旧值（10 件按 3 路应为 4 批，
  // 却写「要分 2 批」）、efficiencyGain 仍是按 8 路算的 5×（卡片「8 路同跑，约快 5 倍」）。
  // finalVerdict 是唯一重建点（concurrency.mjs 的 verdictForConcurrency），下面所有
  // 展示字段（brief0 / 效率行 / 批次行 / 报告正文）都从它派生。
  // 有效子任务数：显式单元任务（①…②…）的 scale.count 可能为 0，与 buildStructureVerdict
  // 同一口径用 analyzeTask().unitCount 兜底（批次/效率必须按真实件数算）。
  const subtasksOfTask = detailTask0 === '' ? 0 : analyzeTask(detailTask0).unitCount
  const finalVerdict = preferredUsable && verdict.mode === 'parallel'
    ? verdictForConcurrency(verdict, dimensions, recConcurrency, subtasksOfTask)
    : verdict
  const brief0 = detailTask0 === ''
    ? null
    : (finalVerdict === verdict
      ? briefBase
      : buildReasoningBrief(detailTask0, { dimensions, verdict: finalVerdict, analysis: analysis0 }))
  // 来源标注：[人话化 2026-11-26] 「（偏好：工作区层）」→「（按你上次选的）」——
  // 普通用户只需要知道「这是照你以前的习惯」，层名是插件内部概念；完整来源
  // 仍在 preference.source / layer 里供诊断。
  const recSourceNote = preferredUsable ? '（按你上次选的）' : ''
  return { detailTask0, brief0, analysis0, range0, preferred, preferredUsable, recConcurrency, recSourceNote, finalVerdict }
}

// ═══════════════════════════════════════════════════════════════
// B2-4（2026-11-26）：确认卡文案深化 —— 四维评分对照研究的三处差距
// ═══════════════════════════════════════════════════════════════
//
// 依据：36-批次2-立项/01-卡片优化-B2-4.md。N3 批已吸收「判断先行 / 不派发主动推荐 /
// 三档选项 / 偏好两层」，参照设计仍领先的三处（本区要补的）：
//   ① 人话推导 vs 标签拼接：它的问句是「散乱度中高、依赖低、规模小、难度高（安全闸
//      审计）→ 推荐 heavy 分身扇出」—— 四维结论带**本任务上下文**（括注任务性质），
//      推荐带一句**为什么**（从命中词推出来）。我们的评定行只有标量标签。
//   ② option description 写的是**本任务适配理由**（引用拆解出的单元内容），不是通道
//      功能介绍（「操作型并发，结论要求更稳」这种 = 已被点名的反模式）。
//   ③ 劝退项（不派发 / 不改并发）要从**任务规模信号**说「这次为什么不划算」。
//
// 素材纪律（N3「不复制第二份逻辑」）：
//   四维 / 拆解单元 / facts 命中词全部取自 resolveReasoning 的**同源产物** ——
//   brief（buildReasoningBrief）、analyzeTask（resolveReasoning 内部同一次结构分析）、
//   verdict.facts（评分器产出的结构化事实）。本区只做「取材 → 压缩 → 排版」，
//   不新增任何判定阈值、不重算评分。
//
// 硬预算（宿主卡片 + 冻结测试）：
//   · detail 每个列表项 ≤ 30 字（test.mjs [34]「每段 ≤ 30 字（短句预算）」）——
//     所以「一句话推导」在本卡片上**拆成三项连读**：
//       评定行「**评定：{模式}{推导}｜{任务性质}**」
//       → 结论行「结论：{四维}（{任务性质}）→ 推荐{X}」
//       → 理由行「理由：{facts 命中词}」
//     括注优先放结论行（与这一句式同构）；结论行放不下时退到评定行尾（｜性质）。
//   · **例外：「拆解：」行** —— 单元只写**标题**（≤10 字宽，见 unitTitleOf），4 个标题连排
//     可 > 30 字（多行 Markdown 完整渲染）；test [34]/[64] 的 ≤30 断言显式豁免它。
//     【截断病修复 2026-11-26】这里过去写的是「完整单元文本不截断」（当时口径是为了躲
//     选项行的省略号），结果卡面被 4 条单元长句撑成一大段。用户口径改为：**卡片列标题，
//     全文留在工具返回的推理报告里**（报告通道一字未动）。
//   · 首行仍必须是以粗体「评定：」开头（integration §22b.14 冻结）；
//   · **选项描述只留通道短句（≤ 30 字）**：旧实现把「本任务拆解：①…②…③…；通道句」
//     整段塞进 option.description（每单元还截 15 字），三段拼起来仍超 GUI 单行宽 →
//     宿主加省略号（用户两次截图投诉）。现完整拆解只在 detail「拆解：」行，选项行短。
//
// 任务为空（直接调本函数、传合成 verdict 的单测）时 narrative = null：
// 所有「本任务」文案**逐字退回旧行为**，冻结的选项文案/顺序零影响。

/** 卡片段预算：detail 单个列表项 ≤ 30 字（test [34] 冻结，含「- 」标签在内）。
 *  【截断病修复 2026-11-26】超预算的处理**只有一条路：源头改写**（换说法 / 丢括注 /
 *  退标题），不再有 clipSegment 切半句这道兜底。 */
const CARD_SEGMENT_MAX = 30
/** 选项描述里的通道短句预算：30 - 5（「一件件做：」这类前缀）= 25。 */
const CARD_CHANNEL_MAX = 25
/** 「理由：」段的正文预算：30 - 3（标签）= 27。 */
const CARD_REASON_MAX = CARD_SEGMENT_MAX - 3
/** 任务性质全文上限：退到评定行尾时的兜底（不参与结论行预算）。 */
const CARD_NATURE_MAX = 18
/**
 * detail「拆解：」行最多点名几个单元（其后的以「…共 N 个」收口）。
 * 【截断病修复 2026-11-26】3 → 4：用户点名的形态是「①结构审计A ②结构审计B ③安全审计A
 * ④安全审计B」——4 个标题全列（标题化后每个 ≤10 字，一行装得下），不再出现「…共 N 个」。
 */
const UNIT_SUMMARY_SHOWN = 4

/**
 * 单元标题的字数预算（≈10 字）。
 * 「字」按**显示宽度**计：CJK 2 列、ASCII 1 列 —— 因为标题里常带文件名
 * （「shared.mjs 修复」= 10 列英文 + 2 汉字，字面 13 字符但视觉只占 7 个汉字宽）。
 * 用户给的样例「修改 lib/shared.mjs 里的 parse 函数 → shared.mjs 修复」正好落在 20 列内。
 */
const UNIT_TITLE_WIDTH_MAX = 20

/** 中文内容词判定：'format' / 'design' 这类 ASCII 命中词是标识符，不当「任务性质」。 */
const CJK_TEXT_RE = /[\u3400-\u9fff]/

/**
 * 单元标号字形表（①…⑩）。
 * 只借字形做排版；标号语义（第 N 个单元）仍由 concurrency.mjs 的 unitLabel 决定 ——
 * 这里不 import 内部函数（concurrency.mjs 未导出 unitLabel），也不定义新规则。
 */
const UNIT_MARK_GLYPHS = [
  '①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩',
  // 【截断病修复】11 个以后过去退化成「11.」，拼进标号串会粘成「⑨1.」「11.…共 60 个」
  // 这种读不通的怪物（病态输入实测）。补 ⑪…⑳ 后标号串恒为单字形。
  '⑪', '⑫', '⑬', '⑭', '⑮', '⑯', '⑰', '⑱', '⑲', '⑳',
]
function unitMarkAt(index) {
  return UNIT_MARK_GLYPHS[index] ?? String(index + 1) + '.'
}

// ── 卡片层不允许字符级截断（2026-11-26「截断病」修复）───────────────────
// 旧实现在这里有一个 clipSegment(text, max)：「超 max 字就切到 max-1 字再加 …」。
// 它把用户可见文案砍成半句（卡面实例：「（把项目里那份特别长的变更说…）」、
// 「①③⑤⑦⑨⑪…等 60 个 都要改 lib/a…」、「理由：①③⑤⑦⑨11.…共 60 个 改的是同一个文件，分…」）。
// 用户原则：**用户可见文案禁止字符级截断，超预算必须源头改写文案，不许补省略号了事**。
// 因此该函数已删除，卡片的每个组装点改为「整句候选里挑一句装得下的」：
//   · pickWholeOf（本文件）：给若干种说法，取第一个装得下的，一件都不切；
//   · sentBriefOf（concurrency.mjs）：同上，用于瓶颈 / 判据两段。
// 想加新文案时请沿用「改写候选」而不是「截断」——这里刻意不留兜底截断工具，
// 就是为了让截断病没有回来的路。
// （报告通道仍用 truncateSafe / quoteOf：那是给模型读的正文，不在本纪律范围内。）

/**
 * 从 verdict.facts 取一条事实（形状见 docs/FACTS-CONTRACT.md §3；缺失返回 undefined）。
 * 防御式读取：facts 可能被合成 verdict 省略，读不到就当作「没有这条事实」。
 */
function factOf(verdict, code) {
  const facts = Array.isArray(verdict?.facts) ? verdict.facts : []
  return facts.find((fact) => fact !== null && typeof fact === 'object' && fact.code === code)
}

/** 取某条事实的中文命中词（前 limit 个）：渲染层只展示，不改判定。 */
function cjkWordsOf(fact, limit = 2) {
  const words = Array.isArray(fact?.words) ? fact.words : []
  return words
    .filter((word) => typeof word === 'string' && word !== '' && CJK_TEXT_RE.test(word))
    .slice(0, limit)
}

/**
 * 任务原文首句切片（性质兜底素材）：去掉枚举标号与「帮我」类口头语，取第一个分句。
 * 只做排版净化，不做语义改写 —— 切片始终是原文子串。
 */
function taskHeadOf(taskText) {
  const first = String(taskText ?? '')
    .split(/[，,。；;：:\n]/)
    .map((part) => part.trim())
    .find((part) => part !== '') ?? ''
  const withoutMark = first
    // 圈号标号（①②）本身就是标记，可直接剥；
    .replace(/^[①②③④⑤⑥⑦⑧⑨⑩]+\s*/u, '')
    // 阿拉伯数字只有**带分隔符**时才是标号（「1. 」「2、」「3）」「4:」）——
    // 否则「21 项审计」会被剥成「项审计」（B2-4 回归实测）。
    .replace(/^[0-9]+\s*[.、．)）:：]\s*/u, '')
  return withoutMark
    .replace(/^(帮我|请帮我|麻烦你?|请)\s*/u, '')
    .trim()
}

/**
 * 任务领域词表：任务原文里没有可引用的首句（太长）时，用**领域词改写**出短性质标签。
 * 与 facts 命中词同一用途（「这卡是给哪类活做建议」），只是素材换成任务原文本身。
 */
const TASK_THEME_RULES = [
  [/重构|重写/u, '重构'],
  [/架构/u, '架构'],
  [/设计|方案/u, '设计'],
  [/性能|优化|加速|提速/u, '性能'],
  [/测试|用例|覆盖率/u, '测试'],
  [/文档|说明|注释|readme/iu, '文档'],
  [/变更|发布|上线|版本/u, '变更'],
  [/迁移|升级|切换/u, '迁移'],
  [/审计|审查|检查|复核/u, '审查'],
  [/分析|诊断|排查/u, '分析'],
  [/修复|修改/u, '修改'],
  [/安全|权限|鉴权/u, '安全'],
  [/配置|参数/u, '配置'],
  [/数据|日志|报表/u, '数据'],
  [/接口|api/iu, '接口'],
  [/样式|布局|界面|ui/u, '界面'],
  [/函数|模块|类|代码/u, '代码'],
]

/**
 * 领域标签（性质兜底素材）：从任务原文认领域词，最多取 2 个拼「文档·变更」。
 * **不切字**：装不下就少取一个词，再装不下就返回空串（卡片宁可不写括注，也不留半句）。
 */
function taskThemeOf(taskText, maxLength = CARD_NATURE_MAX) {
  const text = String(taskText ?? '')
  if (text === '') return ''
  const words = []
  for (const [pattern, word] of TASK_THEME_RULES) {
    if (words.includes(word)) continue
    if (pattern.test(text)) words.push(word)
    if (words.length === 2) break
  }
  for (const candidate of [words.join('·'), words[0] ?? '']) {
    if (candidate !== '' && Array.from(candidate).length <= maxLength) return candidate
  }
  return ''
}

/**
 * 本任务性质（「这卡是在给哪类活做建议」）—— 素材序（全部同源，不新判）：
 *   ① verdict.facts 里的中文命中词（tier.deep / tier.cheap / mode.*）：「架构·设计」
 *   ② 显式拆解出的单元：「①②③④ 共 5 项」（数量本身来自 analyzeTask）
 *   ③ 任务原文首句（整句装得下才用）：「看看这个函数」
 *   ④ 领域词改写：「文档·变更」（首句太长时，例如「请把项目里那份特别长的变更说明第
 *      3 节到第 9 节重新组织一下顺序…」）
 * 【截断病修复 2026-11-26】旧实现 ③ 是 clipSegment(首句) —— 卡面上出现
 * 「（把项目里那份特别长的变更说…）」这种**半句话 + 省略号**。现改为「整句装得下就用，
 * 装不下就换说法（领域词）」：超预算靠改写，不靠截断。
 * @returns {string} 必定 ≤ maxLength 且无省略号；任务为空/说不清时为空串
 */
function taskNatureOf(analysis, verdict, taskText, maxLength = CARD_NATURE_MAX) {
  const len = (text) => Array.from(text).length
  const FIT = (text) => text !== '' && len(text) <= maxLength
  const FACT_CODES = ['tier.deep', 'tier.cheap', 'mode.parallel.signal', 'mode.serial.explicit', 'mode.serial.dependent']
  for (const code of FACT_CODES) {
    const words = cjkWordsOf(factOf(verdict, code), 2)
    if (words.length === 0) continue
    const both = words.join('·')
    if (FIT(both)) return both
    if (FIT(words[0])) return words[0]
  }
  const explicit = analysis.units.filter((unit) => !unit.synthetic)
  if (explicit.length >= 2) {
    const marks = explicit.slice(0, UNIT_SUMMARY_SHOWN).map((_, index) => unitMarkAt(index)).join('')
    const withMarks = marks + ' 共 ' + explicit.length + ' 项'
    return FIT(withMarks) ? withMarks : '共 ' + explicit.length + ' 项'
  }
  const head = taskHeadOf(taskText)
  if (FIT(head)) return head
  return taskThemeOf(taskText, maxLength)
}

/**
 * 单元标号串（有界）：前 shown 个 +「…共 N 个」。
 * A-22 纪律：冲突单元的个数由输入长度决定（同一文件被上百个单元写时标号串上千字符，
 * 会把选项描述撑爆）—— 与 concurrency.mjs labelListText 同一上界语义，这里只负责渲染。
 */
function markListOf(indexes, shown = 6) {
  const list = Array.isArray(indexes) ? indexes : []
  const marks = list.slice(0, shown).map((index) => unitMarkAt(index)).join('')
  return list.length > shown ? marks + '…共 ' + list.length + ' 个' : marks
}

/**
 * 单元动作词表：从单元原文里认出「要干什么」，用来拼**短标题**（改写，不切字）。
 * 有序匹配（先命中先用）——「修改」排在「审查」前，因为「修改…的第 N 节」这类
 * 文本里两种动词都可能出现，取第一动作更贴近单元主旨。
 */
const UNIT_ACTION_RULES = [
  [/修改|修复|修正|改成|改为|改掉/, '修复'],
  [/新增|添加|增加|新建|补充/, '新增'],
  [/删除|移除|删掉/, '删除'],
  [/重命名|改名|换个名字/, '重命名'],
  [/重构|重写/, '重构'],
  [/审查|检查|核对|评审|复核/, '审查'],
  [/审计/, '审计'],
  [/分析|诊断|排查|定位/, '分析'],
  [/测试|用例|覆盖率/, '测试'],
  [/文档|说明|注释|readme/i, '文档'],
  [/设计|方案/, '设计'],
  [/调研|评估|对比/, '调研'],
  [/迁移|升级|切换/, '迁移'],
  [/合并|收敛/, '合并'],
  [/配置|参数/, '配置'],
  [/优化|加速|提速/, '优化'],
]

/** 标题显示宽度：「字」按视觉列数算（CJK 2 列 / ASCII 1 列），见 UNIT_TITLE_WIDTH_MAX。 */
function titleWidthOf(text) {
  let width = 0
  for (const ch of String(text ?? '')) width += ch.codePointAt(0) > 0xff ? 2 : 1
  return width
}

/** 单元标题：只给「这是哪一件」，完整原文留在工具返回的推理报告里（报告通道不动）。
 *
 * 【截断病修复 2026-11-26】用户给的原则：「用户可见文案禁止字符级截断，超预算必须源头
 * 改写文案」。所以这里**绝不切字**，而是按「改写候选」降级挑选：
 *   ① 原文「：」前的标题部分（「结构审计A：检查 a 模块」→「结构审计A」）；
 *   ② 「文件名 + 动作」（「修改 lib/shared.mjs 里的 parse 函数」→「shared.mjs 修复」——
 *      用户点名要的形态：从原文提炼，去掉目录与修饰语）；
 *   ③ 去掉扩展名的文件名 + 动作（「formatter.mjs 修复」超宽时退「formatter 修复」）；
 *   ④ 原文本身就够短（≤10 字宽）→ 整句照用；
 *   ⑤ 只剩动作（「修复」）；
 *   ⑥ 兜底「第 N 件」（保证一定有短标题，且不同单元可区分）。
 * 全部是「换一种说法」，没有一处 slice/截断。
 */
function unitTitleOf(unit, index = 0, used = undefined) {
  const text = oneLine(unit?.text).replace(/\s+$/u, '')
  const fallback = '第 ' + (index + 1) + ' 件'
  if (text === '') return fallback
  // 「装得下」+「与前面已列的标题不重复」（同一文件的 parse / format 两个单元都在
  // lib/shared.mjs 上时，只靠「文件名 + 动作」会拼出两个一模一样的标题）。
  const fits = (candidate) => candidate !== ''
    && titleWidthOf(candidate) <= UNIT_TITLE_WIDTH_MAX
    && !(used instanceof Set && used.has(candidate))
  const candidates = []
  const colonAt = text.search(/[：:]/u)
  const heading = colonAt > 0 ? text.slice(0, colonAt).trim() : ''
  if (heading !== '') candidates.push(heading)
  const action = UNIT_ACTION_RULES.find(([pattern]) => pattern.test(text))?.[1] ?? ''
  const file = Array.isArray(unit?.files) && unit.files.length > 0 ? String(unit.files[0]) : ''
  const base = file.split(/[\\/]/u).pop() ?? ''
  if (action !== '' && base !== '') {
    candidates.push(base + ' ' + action)
    // 「…里的 parse 函数」→ 用宾语名区分同文件的两个单元（「parse 修复」/「format 修复」）。
    const object = text.match(/(?:里的|中的|的)\s*([A-Za-z_$][\w$.]*)/u)?.[1] ?? ''
    if (object !== '') candidates.push(object + ' ' + action)
    const stem = base.replace(/\.[A-Za-z0-9]+$/u, '')
    if (stem !== base && stem !== '') candidates.push(stem + ' ' + action)
  }
  candidates.push(text)
  if (action !== '') candidates.push(action)
  return candidates.find(fits) ?? fallback
}

/**
 * 拆解摘要：「①shared.mjs 修复 ②formatter.mjs 修复」——**只列标题，不列全文**。
 *
 * 【截断病修复 2026-11-26】用户口径（有意推翻 [65] 当时的「单元文本零截断」断言）：
 * 那张卡上单元全文是「修改 lib/alpha/parser.mjs 里的 parseExpression 函数」这种长句，
 * 4 个连排 100+ 字，GUI 里读不成样；卡片需要的是**标题**（「哪几件事」），全文属于
 * 给模型看的报告通道（buildReasoningReport 已逐字列出，一字未动）。
 * 形态：UNIT_SUMMARY_SHOWN（4）个标题全列，超过才以「…共 N 个」收口；没有显式单元时为空串。
 */
function unitDigestOf(units) {
  const list = Array.isArray(units) ? units : []
  if (list.length === 0) return ''
  // 逐个生成并去重：标题重复时退到更具体的说法（宾语名 / 序号）。
  const used = new Set()
  const shown = list
    .slice(0, UNIT_SUMMARY_SHOWN)
    .map((unit, index) => {
      const title = unitTitleOf(unit, index, used)
      used.add(title)
      return unitMarkAt(index) + title
    })
    .join(' ')
  return list.length > UNIT_SUMMARY_SHOWN ? shown + ' …共 ' + list.length + ' 个' : shown
}

/**
 * 一句理由（评定区「理由：」段）：为什么给这个建议。
 * 素材 = analysis.conflicts（同一次结构分析）或 verdict.facts 命中词/数字 —— 不新判。
 *
 * 【人话化变更 2026-11-26】旧文案「命中『并发、同时』并发信号 / 规模 21 项超单批上限 8 /
 * 命中『然后』依赖信号」是评分器内部说法。现在改成直接把用户原话与结论说出来：
 * 「你说过『并发、同时』，可以同时做」「21 件事，一次最多同时做 8 件」。
 * facts 的 code / payload 零改动，取材路径与原来完全相同。
 */
/**
 * 整句候选里挑一句装得下的（**绝不切字符**）：先取第一个 ≤ max 的候选，
 * 都装不下就取最短的那句原样返回（宁可长一格，也不留「半句话 + …」）。
 * 与 concurrency.mjs 的 sentBriefOf 同一纪律：超预算靠**换说法**，不靠截断。
 */
function pickWholeOf(candidates, max = CARD_REASON_MAX) {
  const list = (Array.isArray(candidates) ? candidates : [candidates])
    .filter((text) => typeof text === 'string' && text !== '')
  if (list.length === 0) return ''
  const len = (text) => Array.from(text).length
  return list.find((text) => len(text) <= max) ?? list.reduce((best, text) => (len(text) < len(best) ? text : best))
}

function taskReasonOf(analysis, verdict) {
  // 【截断病修复 2026-11-26】每个分支都给「带标号/带引用」与「不带」两种说法：
  // 带标号的装不下时退**改写过**的那句（不是把前半句砍掉加省略号）。
  if (analysis.conflicts.length > 0) {
    const conflict = analysis.conflicts[0]
    return pickWholeOf([
      markListOf(conflict.unitIndexes) + ' 改的是同一个文件，分不开',
      '这几件事改的是同一个文件，分不开',
    ])
  }
  if (verdict?.mode === 'parallel') {
    const signalWords = cjkWordsOf(factOf(verdict, 'mode.parallel.signal'), 2)
    if (signalWords.length > 0) {
      return pickWholeOf([
        '你说过“' + signalWords.join('、') + '”，可以同时做',
        '你说过要同时做，可以分开派',
      ])
    }
    const overCap = factOf(verdict, 'concurrency.scaleOverCap')
    if (overCap !== undefined && typeof overCap.subtasks === 'number') {
      // W3-F-02 续：说「一次最多同时做几件」必须用**最终 verdict 的路数**，不能拿
      // 契约常量 cap（MAX_CONCURRENCY=8）——「最多 3 路」任务会变成
      // 「10 件事，一次最多同时做 8 件」，与卡片其余 3 路数字自相矛盾。
      const concurrentNow = typeof verdict?.concurrency === 'number' && Number.isFinite(verdict.concurrency)
        ? verdict.concurrency
        : overCap.cap
      return pickWholeOf([
        overCap.subtasks + ' 件事，一次最多同时做 ' + String(concurrentNow ?? '') + ' 件',
        overCap.subtasks + ' 件事得分批做',
      ])
    }
    const scale = factOf(verdict, 'mode.parallel.scale')
    if (scale !== undefined && typeof scale.subtasks === 'number') {
      return scale.subtasks + ' 件事能分开做'
    }
    return '几件事互不干扰，能同时做'
  }
  if (verdict?.mode === 'serial') {
    const explicitWords = cjkWordsOf(factOf(verdict, 'mode.serial.explicit'), 2)
    if (explicitWords.length > 0) {
      return pickWholeOf([
        '你说过“' + explicitWords.join('、') + '”，得按顺序',
        '你说过要按顺序做',
      ])
    }
    const dependentWords = cjkWordsOf(factOf(verdict, 'mode.serial.dependent'), 2)
    if (dependentWords.length > 0) {
      return pickWholeOf([
        '“' + dependentWords.join('、') + '”说明后一步要等前一步',
        '后一步要等前一步做完',
      ])
    }
    return verdict?.efficiency === 'low' ? '同时开太多，协调就把好处吃掉了' : '后一步要用前一步的结果'
  }
  return ''
}

/**
 * 劝退项的**规模理由**（B2-4 ③）：从任务规模信号生成，说清「这次为什么不划算」。
 *   · 单主体（1 个单元）→「单文件直改量小」/「无独立单元可拆」（立项点名的两条）；
 *   · 多单元 →「N 个单元需 K 批，全进主上下文噪声大」（阅读噪音论点，
 *     数字取自 analyzeTask.unitCount 与 verdict.batches，不另算）。
 */
function scaleNoteOf(analysis, verdict) {
  const units = analysis.unitCount
  const files = analysis.fileCount
  // 【人话化变更 2026-11-26】「无独立单元可拆 / 单文件直改量小」改为普通用户说法。
  if (files === 1 && units <= 1) return '就一个文件，改起来快'
  if (units <= 1) return analysis.scale.count >= 2 ? '有 ' + analysis.scale.count + ' 项活，但拆不出能分开的' : '拆不出能分开的活'
  const batches = Number(verdict?.batches) || 0
  return batches > 1 ? units + ' 件事要分 ' + batches + ' 批' : units + ' 件事不多'
}

/**
 * 通道适配句（选项描述的后半句）：为什么这条路**在这个任务上**成立。
 * 只陈述已有结构（冲突 / 文件路径 / 依赖），不写「操作型并发更稳」这类功能介绍。
 */
function channelNoteOf(analysis, verdict) {
  // 【人话化变更 2026-11-26】选项描述里的通道适配句同样去术语：
  // 「同写一文件 / 每路先补 writeScopes / 执行主体」都换成大白话。
  // 【截断病修复 2026-11-26】病态冲突（60 个单元）下这句会撑到 32 字 → 选项行被宿主
  // 单行截断（截断病的原始病灶）。这里给它一个通道预算（30 - 「一件件做：」5 字 = 25），
  // 装不下就**改写说法**（先丢尾巴的结论句，再丢标号），不切字。
  if (analysis.conflicts.length > 0) {
    const marks = markListOf(analysis.conflicts[0].unitIndexes)
    return pickWholeOf([
      marks + ' 都改同一个文件，只能按顺序',
      marks + ' 都改同一个文件',
      '这些事都改同一个文件，只能按顺序',
      '这些事都改同一个文件',
    ], CARD_CHANNEL_MAX)
  }
  if (verdict?.mode === 'parallel') {
    const withFiles = analysis.units.filter((unit) => unit.files.length > 0).length
    return withFiles > 0 ? '各改各的文件，不重叠' : '文件没说清，派发前我补上'
  }
  if (verdict?.mode === 'serial') {
    // unitCount 才是「有几个可独立派发的单元」（units.length 在数量词任务里恒为 1）。
    if (analysis.unitCount <= 1) return '就 1 条线'
    return '后一步要等前一步'
  }
  return '就 1 件事，拆不开'
}

/**
 * 确认卡的「本任务文案素材包」——同一次分析产物，渲染层只读不算。
 * 任务原文为空时调用方不要构造（narrative = null → 全部退回旧文案）。
 *
 * @param {string} task 任务原文（已 trim）
 * @param {object} verdict effectiveVerdict（与卡片 mode 同源）
 * @returns {{
 *   unitCount: number, fileCount: number, explicitCount: number,
 *   conflicts: Array<object>, nature: string, reason: string,
 *   scaleNote: string, channel: string, unitDigest: string,
 * }}
 */
function cardNarrativeOf(task, verdict, analysisInput) {
  // W3-F-22：优先复用调用方已算好的 analysis（同一次分析），不再重复解析。
  const analysis = analysisInput ?? analyzeTask(task)
  const explicit = analysis.units.filter((unit) => !unit.synthetic)
  return {
    unitCount: analysis.unitCount,
    fileCount: analysis.fileCount,
    explicitCount: explicit.length,
    conflicts: analysis.conflicts,
    nature: taskNatureOf(analysis, verdict, task),
    reason: taskReasonOf(analysis, verdict),
    scaleNote: scaleNoteOf(analysis, verdict),
    channel: channelNoteOf(analysis, verdict),
    unitDigest: unitDigestOf(explicit),
  }
}

// ═══════════════════════════════════════════════════════════════
// 卡片人话化（2026-11-26 用户原话：你这玩意说那么多，谁看得懂。
// 如果不是专业人士的话根本不知道你在说什么）
// ═══════════════════════════════════════════════════════════════
//
// 边界（与 [64]/[34] 的既有约束一致）：
//   · **只改展示层**：这些函数只把 verdict / dimensions / facts 的既有取值换个说法；
//     scoreTask / computeReasoningPlan / verdict.facts 的 code 与 payload 一字未动。
//   · 报告（buildReasoningReport / report.mjs）仍是给模型看的正文，措辞不变 ——
//     卡片是给「拍板的普通用户」看的。
//   · 每段仍受 30 字预算（CARD_SEGMENT_MAX）约束，拆行优先保完整。

/** 模型档 → 人话（用户只知道「强 / 快 / 普通」三个概念，不需要知道档位名）。 */
function plainTierOf(tier) {
  if (tier === 'deep') return '强模型（更仔细、更慢、更贵）'
  if (tier === 'cheap') return '快速模型（便宜、快，适合简单活）'
  return '普通模型（够用，不浪费）'
}

/**
 * 四维评分 → 人话短句。
 * 映射（只换说法，不换阈值）：
 *   散乱高 → 互不干扰（各干各的） / 依赖高 → 有先后顺序 / 推理高 → 每件都要认真分析
 *   操作高 → 都是照着改的活
 */
function plainDimPhrases(dimensions) {
  const levelOf = (key) => dimensions?.[key]?.level
  const pick = (key, high, medium, low) => {
    const level = levelOf(key)
    if (level === 'high') return high
    if (level === 'medium') return medium
    if (level === 'low') return low
    return ''
  }
  return {
    scatter: pick('parallel', '互不干扰', '大体互不干扰', '有点牵连'),
    dependent: pick('dependent', '有先后顺序', '有点先后', '顺序不严格'),
    deep: pick('deep', '每件都要认真分析', '也要动点脑', ''),
    mechanical: pick('mechanical', '都是照着改的活', '照着改就行', ''),
  }
}

/**
 * 结论句主干（「结论：」之后的半句）：
 *   parallel → 互不干扰，每件都要认真分析
 *   serial   → 两件事改同一个文件，只能排队 / 有先后顺序，…
 *   single   → 一体的活，拆不出第二件
 */
function plainConclusionBodyOf(verdict, dimsPlain, narrative) {
  if (verdict?.mode === 'parallel') {
    const parts = [dimsPlain.scatter, dimsPlain.deep || dimsPlain.mechanical]
      .filter((part) => part !== '')
    // 全 none 时也不能说「四维低」这种黑话：直接说「互不干扰，可以分开做」。
    return parts.length > 0 ? parts.join('，') : '互不干扰，可以分开做'
  }
  if (verdict?.mode === 'serial') {
    const conflicts = Array.isArray(narrative?.conflicts) ? narrative.conflicts : []
    if (conflicts.length > 0) return '两件事改同一个文件，只能排队'
    const parts = [dimsPlain.dependent, dimsPlain.deep].filter((part) => part !== '')
    return parts.length > 0 ? parts.join('，') : '后一步要用前一步的结果'
  }
  return '一体的活，拆不出第二件'
}

/**
 * 效率 → 人话（把「加速比约 N.N×」翻成「约快 N 倍」）。
 * 口径仍是 verdict.efficiency / brief.efficiencyGain，不重算。
 */
function plainEfficiencyOf(verdict, brief) {
  const gain = brief !== null && typeof brief?.efficiencyGain === 'number' && Number.isFinite(brief.efficiencyGain)
    ? brief.efficiencyGain
    : null
  if (verdict?.mode === 'parallel') {
    // W3-F-13：显式并发（trustMode）不降级时如实标注「按你的要求仍并行」，
    // 不让「建议 4 路」与「同时做不划算」同屏自相矛盾。
    if (verdict.efficiency === 'low') return '同时做不划算（按你的要求仍并行）'
    if (gain !== null) {
      const times = Number.isInteger(gain) ? String(gain) : gain.toFixed(1)
      return `${verdict.concurrency} 路同跑，约快 ${times} 倍`
    }
    return '同时做能省时间，但要看协调'
  }
  if (verdict?.efficiency === 'low') return '同时做不划算'
  if (verdict?.efficiency === 'high') return '同时做能快不少'
  if (verdict?.efficiency === 'moderate') return '同时做能快一些'
  return '分不分都一样'
}

/**
 * W3-F-09（P2）：确认卡「选项构造 + 选项语义表」的唯一构造点。
 *
 * 从 askUserToConfirmConcurrency 里原样抽出（行为保持重构）：
 *   · 输入全部是已决定好的展示值（模式 / 路数 / 偏好 / 文案素材），本函数不重算判定；
 *   · 输出 options（顺序 = 用户看到的顺序）与 optionSemanticsByLabel（label → 是否同意并发 + 授权路数）。
 * 抽出理由：原主函数 557 行，选项语义表与文案分支混在一起，是 F-01/F-02 这类数字问题的藏身处。
 */
function buildConcurrencyOptionTable(input) {
  const {
    verdict, dimensions, recLabel, recConcurrency, preferredUsable,
    range0, recSourceNote, narrative,
  } = input
  const optionSemanticsByLabel = new Map()
  const options = []
  const addOption = (label, description, approvesConcurrency = false, concurrency = undefined) => {
    options.push({ label, description })
    const approves = approvesConcurrency === true
    const limit = approves
      ? (typeof concurrency === 'number' && Number.isFinite(concurrency) && concurrency >= 1
          ? Math.floor(concurrency)
          : Infinity)
      : 0
    optionSemanticsByLabel.set(label, { approves, concurrency: limit })
  }

  // v10 三档（自有设计②）：parallel 卡在**偏好生效**时把「按建议执行」细化为
  // 下限/中位/上限三档（推荐档 = 偏好值，label 标（推荐）与来源；其余两档 delta>1 补 ±k）。
  // 无偏好时不展开：integration §22.1/§22b.13 的选项文案/顺序冻结表按 3 项锁定，
  // 默认卡保持逐字旧形态；三档是偏好场景的增强，不是默认行为的改写。
  // 三个分支各自登记推荐项（label 相同、description 按分支语义），避免重复 push。
  // ── B2-4 ②③ + 2026-11-26 截断修复：完整拆解进 detail，选项只留通道短句 ──
  //
  // 素材全部来自 narrative（同一份分析）：
  //   · 显式单元 → 完整拆解写进 detail 的「拆解：①…②…③…」行（见下方 segments）；
  //   · 选项描述只留**通道适配短句**（≤30 字）：并行「N 个单元并行摊派；{通道}」、
  //     串行「单路按序派发：{通道}」—— 不再塞整段拆解（那会被 GUI 单行省略号截断）；
  //   · 没有可引用的单元（规模来自数量词）→ 同上「N 个单元并行摊派」+ 通道句（保底不空）；
  //   · 任务为空（narrative = null）→ **逐字**沿用旧的通道通用语义（冻结表兼容）。
  // 劝退项（不派发 / 不改并发）额外带**规模理由**（scaleNote，B2-4 ③）：
  //   单主体 → 「单文件直改量小」/「无独立单元可拆」；多单元 → 「N 个单元需 K 批，噪声大」。
  // 选项描述**只留通道适配短句**（完整拆解已在 detail「拆解：」行）：
  // 旧实现把「本任务拆解：①…②…③…；通道句」整段塞进选项 → GUI 单行装不下 → 省略号截断
  // （用户两次截图投诉）。现在选项恒为 ≤30 字短句，完整信息一字不少地在 detail 里。
  // 【人话化变更 2026-11-26】选项描述同样去术语：「N 个单元并行摊派 / 单路按序派发 /
  // 主会话直接做 / 全进主上下文噪声大」全部换成普通用户说法（≤30 字，GUI 单行装得下）。
  const parallelRecDescription = narrative === null
    ? '按上面的建议执行'
    : `${narrative.unitCount} 件事同时做；${narrative.channel}`
  // 三档描述的短注（偏好场景）：点出本任务有几件事，不重复整段拆解。
  const tierTaskNote = narrative === null ? '' : `本任务 ${narrative.unitCount} 件事`
  const serialRecDescription = narrative === null
    ? '按上面的建议执行'
    : `一件件做：${narrative.channel}`
  const serialFallbackDescription = narrative === null
    ? '一件一件做，不分批'
    : `${narrative.unitCount} 件事一件件做，慢但最稳`
  const noneDescription = verdict.mode === 'serial'
    ? (narrative === null
        ? '这件事有先后顺序，我自己按顺序做就行'
        : `${narrative.unitCount > 1 ? `${narrative.unitCount} 件事要按顺序做` : '就 1 条线'}，我自己按顺序做就行`)
    : (narrative === null
        ? '任务不大时，我自己做更省事'
        : `${narrative.scaleNote}，我自己做更省事`)
  if (verdict.mode === 'parallel') {
    addOption(recLabel, parallelRecDescription, true, recConcurrency)
    // 三档的 label 各自登记语义（路数 = 档位值）；推荐档即首项 addOption（语义同源）。
    if (preferredUsable) {
      for (const tier of concurrencyTierOptions(range0.min, range0.max, recConcurrency, recSourceNote, tierTaskNote)) {
        if (tier.label === recLabel) continue
        // ── W3-F-06（P2）：同一路数不得有两个「（推荐）」入口 ──
        // concurrencyTierOptions 的推荐档模板（「改为并发 N 路（推荐）（按你上次选的）」）
        // 与 recLabel（「按建议执行：并发 N 路（推荐）」）不同，旧跳过条件永不成立：
        // 偏好 3 时卡片同时出现两个「3 路（推荐）」，用户容易误选。
        // 冻结契约（integration §22.1 的 6 选项结构）要求三档都在，因此保留档位、
        // 只把与推荐档同值的档位改成明确的「同推荐档」表述（唯一（推荐）留给首项）。
        const sameAsRecommended = tier.concurrency === recConcurrency
        addOption(
          sameAsRecommended ? ('改为并发 ' + tier.concurrency + ' 路（同推荐档）') : tier.label,
          tier.description, true, tier.concurrency,
        )
      }
    }
    // 【人话化】「改为串行（按序执行）」→「一件件做，不并发」；
    // 「不派发，主会话直接做」→「不用助手，我直接做」。
    addOption('一件件做，不并发', serialFallbackDescription)
    addOption('不用助手，我直接做', noneDescription)
  } else if (verdict.mode === 'serial') {
    // serial 分支的推荐项（= 串行，不构成并发同意 → approves=false）。
    // v10 重构时按分支登记推荐项：parallel / single 在各自分支内，serial 在这里。
    addOption(recLabel, serialRecDescription)
    // 明确写「并发 2 路」= 用户主动要求并发 → 属于同意并发（②），授权路数 N=2
    addOption('改为并发 2 路', narrative === null
      ? '按最小并发起步，协调成本自己扛'
      : '不管顺序硬分 2 路，协调成本自己扛', true, 2)
    addOption('不用助手，我直接做', noneDescription)
  } else {
    // L3 修复（A 方案）+ V2 残留#1：single 分支补齐「只派 1 路」表达途径。
    // 「改为派发子代理」= 由你决定拆几路 → 把路数交给执行方 → 构成并发同意，N=Infinity；
    //   description 明写「可能并发多路」（V2 建议），与「由你决定拆几路」是同一条契约。
    // 「只派 1 路子代理（不并发）」= 明确只派 1 路、不并发 → 旗标 false（不解锁）；
    //   落闸后本轮只放行第 1 路、第 2 路仍被拦，行为上与「确认 N=1」一致（#1/#2 合并设计）。
    // v10（自有设计①）：推荐项（= 不派发）的 description 写**本任务适配理由**：
    //   四维都低（可并行/依赖/难度全 none 且规模 < 2）→ 劝退文案（省额度省启动开销）；
    //   否则按 single 细分形态（仅 1 个执行主体 / 兜底）。判据直接读 dimensions：
    //   fact payload 是契约 §2 的冻结键白名单（{code,words,subtasks,cap,gain,scatter,deep}），
    //   劝退标记不能进 payload（test.mjs §13 断言），只能由消费侧现算。
    const lowFour = dimensions?.parallel?.level === 'none'
      && dimensions?.dependent?.level === 'none'
      && dimensions?.deep?.level === 'none'
      && (dimensions?.scale?.count ?? 0) < 2
    // single 分支内恒有「拆不出并行单元」这一事实（mode=single 的定义）；
    // concurrency.singleUnit fact 只覆盖「规模=1」的特例，缺数量词的 single 任务
    // （如「深度分析这个函数」）没有它 —— 细分理由按「仅 1 个执行主体」兜底全部非劝退形态。
    const singleUnit = !lowFour
    // B2-4 ③：劝退项的**规模理由**（立项点名的「无独立单元可拆 / 单文件直改量小」），
    // 由 analyzeTask 的单元数与文件数生成；任务为空时 narrative = null → 逐字旧文案。
    const scaleNote = narrative === null ? '' : narrative.scaleNote
    // 【人话化变更 2026-11-26】劝退项同样说人话：「省下子代理额度与启动开销 /
    // 只有 1 个执行主体」→「我自己做更省事 / 派助手反而更慢」。
    const recDescription = lowFour
      ? (scaleNote !== ''
          ? `${scaleNote}，我自己做更省事`
          : '拆不出能分开的活，我自己做更省事')
      : singleUnit
        ? (scaleNote !== ''
            ? `${scaleNote}，派助手反而更慢`
            : '只有一件事，派助手反而更慢')
        : '按上面的建议执行'
    addOption(recLabel, recDescription)
    addOption('改为派发子代理', '仍然派发，可能并发多路，由你决定拆几路', true)
    addOption('只派 1 路子代理（不并发）', '仍派发，但只派 1 路，不并发', false)
    addOption('改为串行派发', '派发但按顺序执行')
  }
  return { options, optionSemanticsByLabel }
}

/* ── 【变更 2026-12-05 Issue#6 第二批 A0+】确认卡「各路模型档」展示 ─────────────
 *
 * 缺口（issue #6「补强」段，用户 2026-12-05 实测两层）：①计划卡只有 who（每路执行者），
 * 没有 with what（每路跑什么模型档）；②显式子路由的 effort 会被官方「路由变化即清除
 * effort」规则清掉，子代理实际跑在模型默认思考强度上，用户却以为派的是 max。
 *
 * 取数（零第二实现，全部复用既有链路）：
 *   ① 本会话档位绑定（badge 绑定 → /tier 配置的合并表，与第二问同一份）命中**计划档位**
 *      （verdict.modelTier）且该路由在本会话白名单**精确命中** → 走 resolveNamedTierOf
 *      （与第二问「强模型 / 快速模型」解析同一条 tier-policy 链）取绑定路由（含 effort）；
 *   ② 否则与 check_subagent_selection / inject.mjs 同一条 resolveEffectiveRoute
 *      （已确认档位 → 界面选择 → 继承主代理），连「effort 已被清除」也由它算好
 *      —— 本模块绝不重复实现清除规则。
 *
 * 文案纪律（issue 明示的诚实呈现）：
 *   · 继承 → 「继承主代理 / effort=…」（父代理的 effort 原样显示）；
 *   · 显式完整路由 → 「provider/model / effort=…」；
 *   · 没有 effort（继承未设 / 显式路由被清除）→ 一律写「effort=默认（未指定）」，
 *     绝不假装 max。
 *
 * 预算取舍：[34]/[64] 冻结「detail 每个列表项 ≤ 30 码点」，所以模型档**独立成行**
 * （继承态整段 28 码点，装得下），只在有「路数：」段的 parallel 卡上出现；把整条
 * provider/model/effort 拼到「路数：…」行尾必然 > 30 → 既有断言红（test-main-* 不在
 * 本工位写域）。档位绑定解析出的完整路由属**数据**而非散文，允许超 30（卡片列表
 * 自动折行；用户要的是看到真实档，不以排版预算牺牲信息）。
 */

/** 路由上的 effort（reasoningEffort 优先、effort 兜底；空串视为未设 —— 与 formatRoute 同口径）。 */
function routeEffortOf(route) {
  const raw = route?.reasoningEffort !== undefined && route.reasoningEffort !== ''
    ? route.reasoningEffort
    : route?.effort
  return raw === undefined || raw === null || raw === '' ? '' : String(raw)
}

/**
 * 「一路模型档」的展示文本（纯函数；卡片行与 question 首句共用，导出仅供单测直达）。
 *
 * @param {string} source 路由来源：'inherited' = 继承主代理；其余（tier-binding /
 *   auto-injected / confirmed-tier / explicit）= 显式完整路由
 * @param {{provider?: string, model?: string, reasoningEffort?: string, effort?: string}} route
 * @returns {string} 继承 → 「继承主代理 / effort=…」；显式 → 「provider/model / effort=…」；
 *   无 effort 一律「effort=默认（未指定）」（诚实呈现，绝不假装 max）
 */
export function laneTierTextOf(source, route) {
  const effort = routeEffortOf(route)
  const effortPart = 'effort=' + (effort === '' ? '默认（未指定）' : effort)
  const complete = typeof route?.provider === 'string' && route.provider !== ''
    && typeof route?.model === 'string' && route.model !== ''
  // 继承 / 路由不完整（父代理未设路由、白名单不可读等）→ 如实说继承，不编造 provider/model。
  if (source === 'inherited' || !complete) return '继承主代理 / ' + effortPart
  // formatRoute 已把 effort 拼成「 / effort=x」；无 effort 时补「默认（未指定）」。
  return effort === '' ? formatRoute(route) + ' / ' + effortPart : formatRoute(route)
}

/**
 * 解析「各路派发时会用到的实际模型档」（卡片 / question 首句的单一取数口）。
 *
 * 与 check_subagent_selection / inject.mjs 同一解析链（绝不第二实现）：
 *   ① 档位绑定命中计划档位 → resolveNamedTierOf（tier-policy 的白名单精确命中语义）；
 *   ② 否则 resolveEffectiveRoute（已确认档位 → 界面选择 → 继承），effort 清除规则同源。
 *
 * @param {object} ctx cordis context
 * @param {object} agent 调用方 agent
 * @param {string} modelTier 评分器推荐档位（verdict.modelTier：deep / standard / cheap）
 * @param {object|undefined} tierBindings 本会话档位绑定合并表（badge → /tier；可为 undefined）
 * @returns {Promise<{source: string, route: object, text: string}>}
 */
async function resolveLaneTierOf(ctx, agent, modelTier, tierBindings) {
  let allowedRoutes
  try { allowedRoutes = allowedRoutesFrom(agent, await readAllowedModels(ctx, agent)) } catch { allowedRoutes = undefined }
  // ① 只认**显式绑定**（provider + model 都非空）：没有绑定就不拿白名单启发式冒充
  //    「用户绑定的档位」—— 那种情况由②如实显示当前实际来源（界面选择 / 继承）。
  const entry = tierBindings?.[modelTier]
  const explicitBinding = entry !== undefined && entry !== null
    && typeof entry.provider === 'string' && entry.provider.trim() !== ''
    && typeof entry.model === 'string' && entry.model.trim() !== ''
  if (explicitBinding) {
    try {
      const policy = { ...defaultTierPolicy(), ...(tierBindings ?? {}) }
      const resolved = resolveNamedTierOf(modelTier, allowedRoutes, policy)
      if (resolved.route !== undefined) {
        return { source: 'tier-binding', route: resolved.route, text: laneTierTextOf('tier-binding', resolved.route) }
      }
    } catch { /* 绑定解析失败 → 落到②的同源解析（绝不编造一条路由） */ }
  }
  // ② 与自检 / 注入同一真相源：读界面选择 + 已确认档位 + 白名单，交给 resolveEffectiveRoute。
  let uiSelection
  let tierSelection
  try { uiSelection = readUiSelection(ctx, sessionKeyOf(agent)) } catch { uiSelection = undefined }
  try { tierSelection = readConfirmedTier(sessionKeyOf(agent)) } catch { tierSelection = undefined }
  const decision = resolveEffectiveRoute({
    agent, args: undefined, uiSelection, tierSelection, allowedRoutes, autoInjected: false,
  })
  return { source: decision.source, route: decision.route, text: laneTierTextOf(decision.source, decision.route) }
}

/**
 * 确认卡正文（segments）的唯一构造点（W3-F-09）。
 *
 * 纯搬移：从 askUserToConfirmConcurrency 里原样抽出「卡片正文拼装」整段（行为保持不变）。
 *   · 输入全部是**已决定好的展示值**（verdict / 文案素材 narrative / brief / 推荐路数 /
 *     偏好是否生效），本函数不重算任何判定；
 *   · 输出 segments：首段落是粗体「**评定：…**」（宿主 detail 渲染契约），其余为列表项；
 *   · 抽出理由：原主函数 457 行（审计 W3-F-09），正文拼装含大量排版预算判断
 *     （CARD_SEGMENT_MAX 降级链），与「提问 / 回执」编排混在一起不可读。
 *
 * @param {object} input
 * @param {object} input.verdict 原始评分 verdict（mode / modelTier / concurrencyRange 取值）
 * @param {object} input.displayVerdict 展示用最终 verdict（偏好生效时按最终路数重算）
 * @param {object} input.dimensions 四维评分
 * @param {number} input.recConcurrency 推荐路数（卡片「路数：」段与评定行同源）
 * @param {string} input.recSourceNote 偏好来源标注（无偏好为空串）
 * @param {boolean} input.preferredUsable 偏好是否可用（决定评定行写来源还是推导）
 * @param {object|null} input.brief 同一次分析的推理摘要（null = 任务为空）
 * @param {object|null} input.narrative 本任务文案素材包（null = 任务为空）
 * @param {string} [input.laneTierText] 【A0+】各路实际模型档文本（resolveLaneTierOf 的 text；
 *   空串/缺省 = 不渲染该行，保证直接调用本函数的旧单测逐字退回）
 * @param {string} [input.planStructureText] 【树接线修复】计划结构短段
 *   （planStructureCardSegmentOf 的输出；空串/缺省 = 整段缺席，旧单测与无批准卡片逐字退回）
 * @returns {string[]} detail 段落数组（segments[0] 为粗体评定行）
 */
function buildConcurrencyCardSegments(input) {
  const {
    verdict, displayVerdict, dimensions, recConcurrency, recSourceNote, preferredUsable, brief, narrative,
    laneTierText, planStructureText,
  } = input

  // ── 人话化素材（2026-11-26 用户反馈「谁看得懂」）──
  // 全部是**读值 + 换说法**，不新增判定：mode / concurrency / efficiency /
  // modelTier / dimensions.level / facts 都还是原来的口径。
  const plainMode = verdict.mode === 'parallel'
    ? `建议 ${recConcurrency} 路同时做`
    : verdict.mode === 'serial' ? '一件一件做' : '自己做最快'
  const tierPlain = plainTierOf(verdict.modelTier)
  const dimsPlain = plainDimPhrases(dimensions)
  const efficiencyPlain = plainEfficiencyOf(displayVerdict, brief)

  const segments = []
  // ── v10 判断先行（自有设计④）：四维结论一句话 + 推荐 + 理由，位置 = 正文最前 ──
  // 宿主卡片 detail 渲染约束：首行必须是粗体「评定：」（integration §22b.14 冻结
  // assert detail.startsWith('**评定：')），因此「结论」作为**评定行后的第一个列表项**
  // —— 它仍是正文首个信息项（「- 结论：…」排在模型档/效率/路数之前），且用列表项
  // 形态让用户在 Markdown 列表里第一眼读到。任务为空（纯合成 verdict 单测）时跳过，
  // 不输出残句；判定依据与 detail 其余段共用同一次 brief 分析（brief0/brief 同源）。
  const judgmentFirst = brief !== null
  if (judgmentFirst) {
    // ── 结论行：四维评分翻成一句人话（素材仍是同一次 analyzeTask + facts，不新判）──
    //
    // 【人话化变更 2026-11-26】旧文案是「结论：散乱低、推理高（架构·设计） → 推荐深度档×4」
    // —— 评分器内部标签堆叠，用户原话「谁看得懂」。现在读起来是一句普通话：
    //   结论：8 件事互不干扰，每件都要认真分析（架构·设计）
    // 拆行优先保完整：规模前缀 / 括注按 30 字预算逐级降级，四维人话永不被裁。
    const scaleCount = dimensions?.scale?.count ?? 0
    const plainScale = verdict.mode === 'parallel' && scaleCount > 0 ? `${scaleCount} 件事` : ''
    const plainBody = plainConclusionBodyOf(verdict, dimsPlain, narrative)
    const nature = narrative === null ? '' : narrative.nature
    const buildConclusion = (scale, note) =>
      `结论：${scale}${plainBody}${note === '' ? '' : `（${note}）`}`
    let conclusion = buildConclusion(plainScale, nature)
    let headlineNature = ''
    if (narrative !== null && Array.from(conclusion).length > CARD_SEGMENT_MAX) {
      conclusion = buildConclusion('', nature)
    }
    if (narrative !== null && Array.from(conclusion).length > CARD_SEGMENT_MAX) {
      const room = CARD_SEGMENT_MAX - Array.from(buildConclusion('', '')).length - 2
      // 【截断病修复 2026-11-26】括注装不下时不再 clipSegment(nature, room)
      // —— 卡面「（①②③④ 共 5…）」这种半句就是这么来的。整块装不下就整块丢
      // （性质是装饰，主句才是结论），退到评定行尾；评定行也放不下就不写。
      if (room >= 3 && Array.from(nature).length <= room) {
        conclusion = buildConclusion('', nature)
      } else {
        conclusion = buildConclusion('', '')
        headlineNature = nature
      }
    }
    // R-01：偏好生效时只标来源，不再展示默认推导（推导基于 verdict.concurrency
    // 的默认口径，会与已改为推荐 3 的评定路数混淆）；无偏好时亮出人话推导
    // （「8 件事，最多 4 路」），数字仍可追溯。
    const derivationPart = verdict.mode === 'parallel'
      ? (preferredUsable ? recSourceNote : `（${derivationBrief(brief.derivation)}）`)
      : ''
    // 判定区第一行：模式 + 推导，剩余预算给「｜任务性质」。
    // 「｜」是排版分隔符不是标签 → 不新增「XX：」段（integration §22b.15 每项必须有「：」）。
    const headlineBase = `评定：${plainMode}${derivationPart}`
    const headlineRoom = CARD_SEGMENT_MAX - Array.from(headlineBase).length - 1
    // 评定行尾的「｜性质」同样**整块装得下才写**（不切半句）。
    const headlineTail = headlineNature === '' || Array.from(headlineNature).length + 1 > headlineRoom
      ? ''
      : '｜' + headlineNature
    segments.push(`**${headlineBase}${headlineTail}**`)
    segments.push(conclusion)
    // ── B2-4 ①（续）：一句理由（facts 命中词）──
    // single 分支不重复：它的「原因：」段（紧随其后）已经承担同一句话。
    if (narrative !== null && verdict.mode !== 'single' && narrative.reason !== '') {
      segments.push(`理由：${narrative.reason}`)
    }
    // ── B2-4（2026-11-26 修复）：完整拆解上移 detail 的「拆解：」行 ──
    // 单元文本一字不截（见 unitDigestOf），多行 Markdown 完整渲染；选项行只留短句。
    // 有显式单元才出该行（数量词任务没有可点名单元，不编造）。
    if (narrative !== null && narrative.unitDigest !== '') {
      segments.push(`拆解：${narrative.unitDigest}`)
    }
  }
  if (brief !== null && verdict.mode === 'single') {
    // single：只保留评定 + 原因短语（X15 规则；两个短语都来自同一次分析）。
    // 【人话化】「整件事只有 1 件，分不开」+「自己做最快」。
    segments.push(`原因：${brief.basisBrief}，自己做最快`)
  } else {
    // v10：判断先行分支已登记过「**评定：…**」首行 → 这里只补来源差异（de-dup）。
    if (!judgmentFirst) {
      const source = brief !== null && verdict.mode === 'parallel'
        ? `（${derivationBrief(brief.derivation)}）`
        : ''
      segments.push(`**评定：${plainMode}${source}**`)
    }
    // 【人话化】「模型档：深度档」→「模型：强模型（更仔细、更慢、更贵）」。
    segments.push(`模型：${tierPlain}`)
    // 【人话化】「效率：中，加速比约 4.0×」→「效率：4 路同跑，约快 4 倍」。
    segments.push(`效率：${efficiencyPlain}`)
    if (verdict.mode === 'parallel') {
      // 路数：说清区间与建议值（人话版；「写入未定取下限」这种内部口径已去掉，
      // 文件没写清爽 判据行直接说「派发前我补上」）。
      const lo = brief !== null ? brief.rangeMin : verdict.concurrencyRange.min
      const hi = brief !== null ? brief.rangeMax : verdict.concurrencyRange.max
      if (lo === hi) {
        segments.push(`路数：就 ${hi} 路，不用选`)
      } else if (recConcurrency === hi) {
        segments.push(`路数：${lo} 到 ${hi} 路都能选，建议 ${hi} 路`)
      } else {
        segments.push(`路数：${lo} 到 ${hi} 路都能选，建议 ${recConcurrency} 路${recSourceNote}`)
      }
      // 【变更 2026-12-05 Issue#6 第二批 A0+】各路实际模型档（含 effort）：紧贴「路数：」段
      // 之后**独立成行** —— [34]/[64] 冻结「每段 ≤ 30 码点」，拼在路数行尾必然超预算；
      // 继承态整段 28 码点，装得下。空串（直接调本函数的旧单测）→ 不渲染。
      if (typeof laneTierText === 'string' && laneTierText !== '') {
        segments.push(`各路模型档：${laneTierText}`)
      }
      // ── 树接线修复：计划结构短段（紧贴「各路模型档：」行之后）──
      // 只有本会话存在已批准计划且 workflow 有节点时出现；无 workflow → 空串 → 整段缺席，
      // 卡片正文与旧版逐字一致（既有 §22b / §26.21 卡片断言零漂移）。
      // 行数预算与外层格式由 planStructureCardSegmentOf 单点判定（不在这里劈行）。
      if (typeof planStructureText === 'string' && planStructureText !== '') {
        segments.push(planStructureText)
      }
      if (displayVerdict.batches > 1) segments.push(`批次：要分 ${displayVerdict.batches} 批做完`)
    }
    // 瓶颈 / 判据：与完整报告同一次分析的短语版（写冲突、未给文件路径都在这里说清）。
    if (brief !== null) {
      segments.push(`瓶颈：${brief.bottleneckBrief}`)
      segments.push(`判据：${brief.basisBrief}`)
    }
  }
  // 置信度低时如实说（不把「未评估」当「验证过」）：只在 low 时加一段，mid/high 不刷屏。
  // 【人话化】「信号 0/4」这种内部计数不进卡片，只说「线索少，仅供参考」。
  if (brief !== null && brief.confidence === 'low') {
    segments.push('置信度：低（线索少，仅供参考）')
  }
  return segments
}

/**
 * 未获得答复的统一回执形状（无提问能力 / 提问失败共用）。
 *
 * 三个语义字段必须同时为 false：answered（用户真的答过？）、concurrencyApproved
 * （答复是否构成并发同意）、confirmed（兼容别名）。没有提问能力 ≠ 用户确认过。
 * @param {string} recLabel 推荐项 label
 * @param {string} text 回执正文
 * @returns {object} 确认结果（字段形状与 askUserToConfirmConcurrency 的返回一致）
 */
function unansweredReceiptOf(recLabel, text) {
  return {
    text,
    selected: '',
    recommended: recLabel,
    override: false,
    answered: false,
    concurrencyApproved: false,
    confirmed: false,
    concurrency: 0,
  }
}

/**
 * 确认卡提问请求的唯一构造点（W3-F-09：从主函数整段抽出，行为逐字不变）。
 *
 * ── 42-模型档第二问：与并发方案**同一张卡**的第二问（官方支持多问）──
 * 官方契约（本机 app.asar 内 dsh-tool-ask-user/src/index.ts）：questions 是数组，
 * 答复按 id 原样回传；卡片 UI（QuestionComposer）是「1 / N」向导，提交时
 * answers = questions.map(...) 一条问题一条答案。故这里直接加第二项。
 * ⚠️ 第一问的 id / 选项 / detail 一字不动（integration §22.1 / §22b.13 / §22b.14 冻结）。
 *
 * detail 结构（X17）：首行粗体评定 → 空行（Markdown 段落）→ 每项「- 标签：…」。
 * 单个 \n 在 MarkdownText 里是软换行（会折叠），故列表项间用 \n 分项、
 * 首行与列表之间空行（\n\n）隔成独立段落。
 *
 * @param {object} input
 * @param {object} input.agent 调用方 agent
 * @param {object} input.verdict 评分 verdict（首句按 mode 渲染）
 * @param {number} input.recConcurrency 推荐路数（首句数字）
 * @param {string} input.recSourceNote 偏好来源标注（无偏好为空串）
 * @param {string[]} input.segments 卡片正文段落（buildConcurrencyCardSegments 的输出）
 * @param {Array<object>} input.options 选项（buildConcurrencyOptionTable 的输出）
 * @param {string} [input.laneTierText] 【A0+】各路实际模型档文本（parallel 首句同步披露；
 *   空串/缺省 → 首句逐字退回旧文案）
 * @param {object} input.modelTierQuestion 第二问（modelTierQuestionOf 的输出）
 * @returns {object} 官方 userQuestions.ask 的 request
 */
function buildConcurrencyAskRequest(input) {
  const { agent, verdict, recConcurrency, recSourceNote, segments, options, modelTierQuestion, laneTierText } = input
  // 【变更 2026-12-05 Issue#6 第二批 A0+】question 首句同步披露各路实际模型档
  // （issue 原文：「卡片『路数：』段与 question 首句同步展示」）。串行 / 不派发卡
  // 没有「路数」维度，首句逐字不变（零漂移）；空串 → 不带该括注。
  const laneNote = typeof laneTierText === 'string' && laneTierText !== ''
    ? `（各路模型档：${laneTierText}）`
    : ''
  return {
    agent,
    questions: [{
      id: PLAN_QUESTION_ID,
      header: '并发方案确认',
      // 【人话化变更 2026-11-26】首句不再写「并发授权仅本轮有效」这种制度术语，
      // 改成「只对这次有效，下一轮要重新确认」（语义不变：授权按轮失效）。
      question: verdict.mode === 'parallel'
        ? `这项任务建议 ${recConcurrency} 路同时做${recSourceNote}${laneNote}。按这个来吗？（只对这次有效，下一轮要重新确认）`
        : `这项任务建议${verdict.mode === 'serial' ? '一件一件做' : '不用助手，我自己做'}。按这个来吗？（只对这次有效，下一轮要重新确认）`,
      // X17：Markdown 列表 —— 首行粗体评定 + 空行 + 每项「- 」列表项。
      // v10：判断先行时 segments[1] 是「结论：…」，列表项形态保证「- 结论：…」
      // 是评定行后的第一个信息项（模型档/效率/路数之前）。
      detail: segments.length <= 1
        ? (segments[0] ?? '')
        : `${segments[0]}\n\n${segments.slice(1).map((s) => `- ${s}`).join('\n')}`,
      options,
    }, modelTierQuestion],
  }
}

/**
 * 答复 → 结构化回执（W3-F-09：四分支的唯一实现，行为逐字不变）。
 *
 * 「同意并发」只认两种（结构化语义表，绝不解析文案）：
 *   ① 按建议执行，且**建议本身**就是并发（verdict.mode === 'parallel'）；
 *   ② 用户明确改选到一个把并发决定权 / 拆分路数交给执行方的选项。
 * 其余（改串行 / 不派发 / 自定义输入 / 未作答）一律不算同意 → 闸继续拦。
 *
 * @param {object} input
 * @param {string} input.selected 用户选中的 label（空串 = 未选或自定义输入）
 * @param {string} input.custom 自定义输入（空串 = 无）
 * @param {string} input.recLabel 推荐项 label
 * @param {string} input.modeLabel 展示用最终 verdict 的 mode 人话
 * @param {Map<string, {approves: boolean, concurrency: number}>} input.optionSemanticsByLabel 选项语义表
 * @returns {{text: string, selected: string, override: boolean, answered: boolean,
 *   concurrencyApproved: boolean, confirmed: boolean, concurrency: number}}
 */
function receiptOfConcurrencyAnswer(input) {
  const { selected, custom, recLabel, modeLabel, optionSemanticsByLabel } = input
  if (custom.length > 0 && selected.length === 0) {
    // round-7：显式标记「用户真的答复过」，供并发闸判定。
    // R1/P1：**答复 ≠ 同意并发**。自定义文本没有任何结构化依据说明用户
    // 同意并发（用户完全可能写「不要并发」），所以两个语义字段都是 false：
    // 闸继续拦，直到用户通过某个**明确的**选项授权并发。
    return {
      text: `用户确认：${custom}（自定义）`,
      selected: '',
      override: false,
      answered: true,
      concurrencyApproved: false,
      confirmed: false,
      concurrency: 0,
    }
  }
  if (selected === recLabel) {
    // 「按建议执行」是否等于同意并发、授权几路，取决于**建议本身**（结构化比较，不解析文案）
    const semantics = optionSemanticsByLabel.get(recLabel) ?? { approves: false, concurrency: 0 }
    return {
      // #7：per-turn 语义落地后卡面/回执必须告知授权范围 —— 回执也标「本轮有效」。
      text: `用户确认：按建议执行 —— ${modeLabel}（本轮有效）`,
      selected,
      override: false,
      answered: true,
      concurrencyApproved: semantics.approves,
      // 兼容别名：语义已收紧为「答复且答复就是同意并发」（旧调用点 / 审计断言读它）
      confirmed: semantics.approves,
      // v8：授权路数上限 N（供 tools 传给 markConcurrencyConfirmed，「本轮在跑+在途 < N」放行）
      concurrency: semantics.concurrency,
    }
  }
  if (selected.length > 0) {
    // 改选：只按**构造时登记的结构化语义**判定，绝不解析文案。
    // 未登记的 label（宿主自定义 / 第三方 UI 回填）= 未知 → 不放行。
    const semantics = optionSemanticsByLabel.get(selected) ?? { approves: false, concurrency: 0 }
    return {
      // #7：改选也是一次授权（若构成并发同意）→ 回执同样标「本轮有效」，限定授权范围。
      text: `用户确认：${selected}（注意：与建议不同，请按用户选择执行）（本轮有效）`,
      selected,
      override: selected !== recLabel,
      answered: true,
      concurrencyApproved: semantics.approves,
      confirmed: semantics.approves,
      concurrency: semantics.concurrency,
    }
  }
  // 并发方案没作答（但模型档可能答了）：并发语义仍按旧行为 = 未作答；
  // 模型档结论照样并进回执（用户点了「快速模型」这一事实不能丢）—— 由调用方 done() 追加。
  return {
    text: '⚠ 用户未选择任何选项：请重新询问，不要自行假定。',
    selected: '',
    override: false,
    // 用户没有作答 → 不算确认，闸必须继续拦
    answered: false,
    concurrencyApproved: false,
    confirmed: false,
    concurrency: 0,
  }
}

/**
 * 提问失败的降级判据（W3-F-09：从 catch 分支抽出，行为逐字不变）。
 *
 * 官方错误码：NO_PROVIDER（无 UI answerer）/ DELEGATED_CALLER（子代理不能问）/
 * CALLER_NOT_LIVE（agent 已失效）/ ASK_ABORTED（被取消）/ ASK_TIMED_OUT（超时）。
 * 超时相关一律归到「提问超时」这一条：ASK_TIMED_OUT 是官方 askTimed 的码，
 * ASK_ABORTED 也可能由我们传下去的 signal 触发；TimeoutError / AbortError 是 DOM
 * 约定，旧实现或第三方 UI 会用它们表示「等不到了」。四种都表示「没拿到用户答复」。
 *
 * H1-04：只有**环境性**失败才标「确认不可用」（fail-open，否则死锁）：
 *   - DELEGATED_CALLER / NO_PROVIDER / CALLER_NOT_LIVE → 这个环境压根问不了；
 *   - 超时 / 用户未作答 → 用户**有机会**回答但没答 → 继续拦（真实的「未确认」）。
 * 若把超时也标成 unavailable，闸就变成「等一会儿自动放行」，等于没有闸。
 * @param {unknown} error answerer 抛出的错误
 * @returns {{reason: string, environmentBlocked: boolean}}
 */
function describeAskFailure(error) {
  const code = error?.code ?? 'UNKNOWN'
  const name = error?.name ?? ''
  const timedOut = code === 'ASK_TIMED_OUT'
    || code === 'ASK_TIMEOUT'
    || code === 'ASK_ABORTED'
    || name === 'TimeoutError'
    || name === 'AbortError'
  const reason = timedOut
    ? '提问超时'
    : code === 'DELEGATED_CALLER'
      ? '本工具由子代理调用，官方不允许子代理向用户提问'
      : code === 'NO_PROVIDER'
        ? '当前界面没有可用的提问能力'
        : `提问失败（${code}）`
  const environmentBlocked = !timedOut
    && (code === 'DELEGATED_CALLER' || code === 'NO_PROVIDER' || code === 'CALLER_NOT_LIVE')
  return { reason, environmentBlocked }
}

/**
 * 记录用户真实答复过的「模型档」（tier-state 纯内存；失败静默）。
 *
 * 【档位路由显式化 2026-11-27】用户真实答复过第二问 → 按会话记录已确认档位
 * （tier-state.mjs 纯内存；inject.mjs 委派前读取，作第二优先级注入来源）。
 * 记录范围刻意收窄到**有效选择**：点名强/快档（无论白名单是否解析出路由，无路由
 * 也记档位名）与命中白名单的 custom（记其 route）。回退路径（未识别 label / 没填名 /
 * 不在白名单）不是用户的档位表态，不记录 —— 绝不把回退冒充成用户的选择。
 * 读取失败（拿不到会话键）不记录、不报错 —— 这是增强信息，不是授权链的必要环节。
 * @param {object} agent 调用方 agent
 * @param {object} split splitAnswerBatch 的结果（tier 段）
 * @param {object} modelTier resolveModelTierOf 的结果
 */
function recordTierChoiceOf(agent, split, modelTier) {
  if (modelTier.answered !== true) return
  try {
    const tierSelectedLabel = firstSelectedOf(split.tier)
    const choseNamed = tierSelectedLabel === MODEL_TIER_LABELS.strong || tierSelectedLabel === MODEL_TIER_LABELS.fast
    const choseCustom = modelTier.name === 'custom' && modelTier.route !== undefined
    if ((choseNamed || choseCustom) && sessionKeyOf(agent) !== undefined) {
      const confirmedTier = modelTier.name === 'custom' ? 'custom'
        : modelTier.name === 'fast' ? 'cheap'
          : 'deep'
      // route 传 modelTier.route：custom 命中 → 其路由；强/快档解析出 → 深度/快速档路由，
      // 没解析出 → undefined（tier-state 对非对象 route 按无路由记录，档位名仍在）。
      recordConfirmedTier(sessionKeyOf(agent), confirmedTier, modelTier.route)
    }
  } catch { /* 档位记录失败绝不影响确认卡回执与闸行为（静默降级纪律） */ }
}

export async function askUserToConfirmConcurrency(ctx, agent, verdict, dimensions, task, preference = undefined, display = undefined, tierPolicy = defaultTierPolicy()) {
  // 【档位路由显式化 2026-11-27】尾参 tierPolicy：具名档位（强/快）解析白名单路由的策略表。
  // 尾部追加（既有 7 参调用点逐字兼容 —— 全部测试替身与旧调用点零改动）。
  //
  // ── W3-F-09（P2）拆分说明 ──
  // 原函数 457 行（选项构造 + 正文拼装 + 提问 + 回执四件事混在一起）。现在四层各自成函数：
  //   · buildConcurrencyOptionTable    —— 选项构造 + label→语义表（既有，本轮之前已抽）
  //   · buildConcurrencyCardSegments   —— 卡片正文 segments（纯搬移）
  //   · buildConcurrencyAskRequest     —— 官方 questions/request 组装（纯搬移）
  //   · receiptOfConcurrencyAnswer     —— 答复 → 结构化回执（四个分支的唯一实现）
  //   · describeAskFailure / recordTierChoiceOf —— catch 判据 / 档位记账
  // 本函数只剩编排：取值 → 正文 → 提问 → 回执。行为零变更（纯搬移重构）。
  // ── R-01：范围 / 偏好 / 推荐路数 / 来源一次算清（与 execute 重建报告共用同一份）──
  // display 由 execute 传入以避免重复计算；直接调用（测试 / 旧调用点）时按需现算。
  const d = display ?? resolvePreferredDisplay(verdict, dimensions, task, preference)
  const detailTask0 = d.detailTask0
  const brief0 = d.brief0
  const range0 = d.range0
  const preferredUsable = d.preferredUsable
  const recConcurrency = d.recConcurrency
  const recSourceNote = d.recSourceNote
  // W3-F-02：卡片展示用的最终 verdict（偏好生效时为按最终路数重算过的完整 verdict）。
  // 效率 / 批次 / 评定行 / 路数行一律读它 —— 不再出现「3 路」与「8 路同跑 / 2 批」同屏。
  const displayVerdict = d.finalVerdict ?? verdict
  // 选项文案必须与最终 verdict 一致（不能用中间值）；偏好生效时用推荐路数，使
  // 「评定行 / 回执」与卡片首选项 / 闸授权同源（R-01）。无偏好时逐字等于旧 modeLabel。
  const modeLabel = concurrencyModeLabel(displayVerdict)

  // 推荐项 label：parallel 时按推荐档渲染；无偏好 → 恒 verdict.concurrency（冻结兼容），
  // 有偏好 → 偏好档（卡片「路数：」段与 question 首句同步标注来源）。
  // 【人话化变更 2026-11-26】「按建议执行：并发 N 路」保留（用户认得）；
  // 串行 / 不派发两档不再写「串行（按序执行）/ 不派发，主会话直接做」，
  // 改成「一件一件做 / 我自己做」。
  const recLabel = verdict.mode === 'parallel'
    ? `按建议执行：并发 ${recConcurrency} 路（推荐）`
    : verdict.mode === 'serial'
      ? '按建议执行：一件一件做（推荐）'
      : '按建议执行：我自己做（推荐）'

  // ── B2-4：本任务文案素材包（与 brief 同一次分析；渲染层只取材，不新判）──
  // 任务原文为空（合成 verdict 单测）→ narrative = null，下面所有「本任务」文案
  // 逐字退回旧行为（integration §22.1 / §22b.13 的选项文案冻结表零影响）。
  const narrative = detailTask0 === '' || brief0 === null ? null : cardNarrativeOf(detailTask0, displayVerdict, d.analysis0)

  // ── 选项语义表：**构造时**就登记「这个选项是否等于同意并发」（R1/P1 修复）──
  //
  // 早先任何 selected 非空的答复都写 confirmed: true，于是「按建议执行：不派发」/
  // 「改为串行」/ 自定义输入全部被当成「用户确认了并发方案」→ gate 在本会话**永久**
  // 放行后续并发派发（第二轮三层审计 L2-C1 探针）。修法见 buildConcurrencyOptionTable
  // 的头注释：**不解析文案**，而是在造选项时把「是否构成同意并发 + 授权路数上限 N」
  // 写进结构化表；用户答复回来后按 label **精确**命中，命中不了（未登记 label）= 未知 → 不放行。
  // 消费侧唯一实现在 receiptOfConcurrencyAnswer（文案 ↔ 旗标核对表见其注释）。
  const { options, optionSemanticsByLabel } = buildConcurrencyOptionTable({
    verdict, dimensions, recLabel, recConcurrency, preferredUsable,
    range0, recSourceNote, narrative,
  })

  // ── 42-模型档第二问：读本会话档位绑定（/tier 编辑档位模型）──
  // 【变更 2026-11-27 档位配置】第二问 detail 披露当前深度思考模型；读取失败
  // （tier-config 不可用 / 无会话键）静默退回未绑定文案。
  // 【变更 2026-11-27 badge 绑定并读】与 resolveModelTierOf 同序合并：badge UI 绑定 →
  // /tier 绑定（tier-config 优先），detail 显示的就是强模型档将要解析的那条 deep 路由。
  // 【变更 2026-12-05 Issue#6 第二批 A0+】同一份绑定表先喂给「各路模型档」解析
  // （resolveLaneTierOf）：卡片行与 question 首句共用这一份 text —— 一次读、两处展示，
  // 与第二问的档位绑定同源，不存在第二份档位口径。
  const cardSessionKey = sessionKeyOf(agent)
  const cardTierConfig = { ...((await readTierBindings(ctx, cardSessionKey)) ?? {}), ...(readTierConfig(cardSessionKey) ?? {}) }
  const laneTier = await resolveLaneTierOf(ctx, agent, verdict.modelTier, cardTierConfig)

  // ── 树接线修复：卡片「计划结构：」短段（「各路模型档：」行之后）──
  // 取数口 readPlanApproval（只读不焚：卡片路径不消费批准，批准消费只在放行分支）。
  // 无批准 / 无 workflow / 树为空 → 空串 → 整段缺席（旧卡片逐字退回）。
  let cardPlanStructure = ''
  try { cardPlanStructure = planStructureCardSegmentOf(readPlanApproval(agent)?.workflow) } catch { cardPlanStructure = '' }

  // ── 卡片正文（X17 / 人话化 / B2-4）：全部就读值与排版预算，不含新判定 ──
  // W3-F-09：整段抽到 buildConcurrencyCardSegments（纯搬移）。
  const segments = buildConcurrencyCardSegments({
    verdict, displayVerdict, dimensions, recConcurrency, recSourceNote, preferredUsable,
    brief: brief0, narrative, laneTierText: laneTier.text, planStructureText: cardPlanStructure,
  })

  // W3-F-08：userQuestions getter 抛错按「无提问能力」降级（H1-04 同一分支），
  // 绝不让可选服务的异常把整张卡片路径打断。
  let questions
  try { questions = ctx.get?.('userQuestions') } catch { questions = undefined }
  if (questions === undefined || typeof questions.ask !== 'function') {
    // H1-04（第 10 次审计）：本环境**根本没有提问能力**，不是"用户拒绝"。
    // 若闸坚持拦，模型永远无法获得确认 → 并发功能死锁（用户什么也做不了）。
    // 标记为「确认不可用」让闸降级放行——注意 confirmed 仍是 false（语义不混用）。
    markConcurrencyUnavailable(agent)
    return unansweredReceiptOf(recLabel,
      '⚠ 未能获取用户确认（当前环境无 userQuestions 服务）：'
      + '请先把上面的建议转述给用户并等待确认，再执行派发。')
  }

  const modelTierQuestion = modelTierQuestionOf(verdict, dimensions, narrative, cardTierConfig)

  // 【变更 2026-12-05 Issue#6 第二批 A0+】laneTierText 同时进 question 首句（parallel 卡）。
  const request = buildConcurrencyAskRequest({
    agent, verdict, recConcurrency, recSourceNote, segments, options, modelTierQuestion,
    laneTierText: laneTier.text,
  })

  // 提问必须有 deadline，否则用户不点卡片时整个 turn 永久挂起（C3-08）。
  // 详见 facts-store.mjs 的 ASK_TIMEOUT_MS / askWithDeadline 注释。
  const asked = await askWithDeadline(questions, request, ASK_TIMEOUT_MS)
  if (asked.timedOut === true) {
    return {
      text: '⚠ 未能获取用户确认（提问超时）：请先把上面的建议转述给用户并等待确认，再执行派发（下一轮可直接重新调用本工具再次弹卡）。',
      selected: '',
      recommended: recLabel,
      override: false,
      // 超时绝不能被当作已确认（round-7b 核心教训）→ 闸必须继续拦
      answered: false,
      concurrencyApproved: false,
      confirmed: false,
      concurrency: 0,
    }
  }

  try {
    // answerer 自己抛的错（NO_PROVIDER / DELEGATED_CALLER / CALLER_NOT_LIVE /
    // ASK_ABORTED / ASK_TIMED_OUT ...）统一走下面的 catch 降级。
    if (asked.error !== undefined) throw asked.error
    // ── 42：答复**按 id 分流**（不再只读 answers[0]）──
    // 'concurrency-plan' → 既有语义表一字不动；'model-tier' → 只决定派发模型档，
    // 绝不参与并发授权判定（模型档是资源选择，不是「同意并发」的表态）。
    const split = splitAnswerBatch(asked.answer)
    const picked = split.plan
    const selected = picked?.selected?.[0] ?? ''
    const custom = typeof picked?.custom === 'string' && picked.custom.length > 0 ? picked.custom : ''
    // 第二问的结论现算（只有用户真的选了「指定模型」才会去读白名单投影）。
    const modelTier = await resolveModelTierOf(ctx, agent, split.tier, tierPolicy)
    // 用户真实答复过第二问 → 按会话记录已确认档位（tier-state 纯内存）。
    recordTierChoiceOf(agent, split, modelTier)
    // 并进既有回执的**唯一**通道：不改任何并发语义字段，只在文字末尾追加一句
    // 「模型档 / 已按指定模型派发 / 已回退」。回执是模型读的那份报告 → 回退绝不静默。
    const done = (result) => ({
      ...result,
      text: modelTier.suffix === '' ? result.text : `${result.text}；${modelTier.suffix}`,
      modelTier: modelTier.name,
      modelRoute: modelTier.route,
      modelNotice: modelTier.notice,
      modelTierAnswered: modelTier.answered,
    })
    // 回执语义（推荐项 / 改选 / 自定义 / 未作答）由 receiptOfConcurrencyAnswer 单点判定。
    return done({
      ...receiptOfConcurrencyAnswer({ selected, custom, recLabel, modeLabel, optionSemanticsByLabel }),
      recommended: recLabel,
    })
  } catch (error) {
    // 超时 / 环境性失败 / 提问抛错：文案与 fail-open 判据由 describeAskFailure 单点给出。
    const { reason, environmentBlocked } = describeAskFailure(error)
    if (environmentBlocked) markConcurrencyUnavailable(agent)
    return unansweredReceiptOf(recLabel,
      `⚠ 未能获取用户确认（${reason}）：请先把上面的建议转述给用户并等待确认，再执行派发。`)
  }
}


/**
 * 打断阀门工具（批次 2 / B2-1，V-INT）：叫停一个子代理。
 *
 * ── 为什么需要这个工具（根因实证 00:31）──────────────────────
 * send_message 的投递是 inbox → 下一个 step 边界注入：子代理正在长 step 连击
 * （run_code / 长探针）时，停止消息延迟 1-2 分钟，且**无法中断正在执行的工具调用**
 * （实测叫停 w-batch-verify 135 秒）。本工具走**双通道**把这个延迟压到秒级：
 *   ① 消息通道：照旧发一条 send_message（子代理的 inbox，等 step 边界才读）；
 *   ② 标志通道：写中断标志（gate.mjs 的 interruptFlags）→ 子代理**下一次工具分派**
 *      的结果上就会带「lead 已请求停止」提示（见 dispatch-gate.mjs 的查点），
 *      不必等 step 边界。
 * 两条通道是**双保险**而不是替代关系：消息通道保证「子代理最终一定会被告知」，
 * 标志通道保证「它不必等到下一次 step 边界才知道」。
 *
 * ── 为什么带执行代（epochSeq）──
 * 参照实现的 InterruptSession 用 expectedExecutionId 做乐观并发控制（防停止意图过期、
 * 误杀新任务）。本工具写入标志时由 gate.mjs 记下当时的轮次代数；子代理若在此之后
 * 换轮（新确认 / 新任务），标志自动判陈旧失效——不需要调用方额外传执行代，
 * 因为「主代理此刻要停的是谁」本身就以写入时刻为准。
 *
 * ── 诚实降级（Issue#5 收紧）──
 * 解析不出目标会话（resolveName 失败 / 无 subagents 服务 / 发起方子表里没有该名字）时：
 * **不写任何中断标志**、不发消息，回执如实写明「已不写入标志」并逐通道报未调用原因。
 * 旧实现会退回「n:<name>」全局名字键，让其它父会话的同名子代理被误停（市场审查反馈）。
 * subagents 服务在但缺 sendMessage 时：标志通道照常生效，消息通道降级并如实写明——
 * 绝不假装已投递。这与 notice.mjs「说不知道远好于说错」是同一条信任链纪律。
 *
 * @param {object} ctx cordis context
 * @returns {object} ToolDefinition
 */
function makeInterruptTool(ctx) {
  return {
    name: 'send_interrupt',
    description:
      // 【变更 2026-11-28 send_interrupt 硬停】优先宿主 subagents.interrupt 真硬停；
      // 无该 API / 解析不出会话 id 时降级纯软通道，回执逐通道如实报告（不谎报）。
      '叫停一个正在跑的子代理：优先调用宿主 subagents.interrupt 真硬停（终止其当前活动），'
      + '同时写中断标志（工具层秒级可见）**并**发一条消息（inbox 通道）。'
      + '子代理下一次工具分派的结果上会带「lead 已请求停止：请立即收尾」提示，'
      + '要求它把已完成部分写进报告、不要再开新工作；'
      + '共享任务按两态处置——暂停=共享任务保持 in_progress（便于续接，不结任务）；终止=complete。'
      + '传入 agent（list_agents 返回的名字或会话 id）与可选 reason。'
      + '宿主没有 interrupt（解析不出目标会话 id）时不硬停、降级为纯软通道：'
      + '不掐断正在执行的模型流，只截断「继续开新工作」这条路径；'
      + '执行代对账 + 10 分钟 TTL 双保险防陈旧标志误杀新一轮任务。'
      + '注意（Issue#5）：目标会话解析不出时本工具直接失败——不写任何标志、不发消息，'
      + '绝不按名字写全局标志（否则会误停其它父会话的同名子代理）。'
      + '回执按「硬中断 / 标志 / 消息」三通道如实报告，未调用的通道写明原因，绝不谎报。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        agent: {
          type: 'string',
          description: '要停止的子代理：list_agents 返回的名字，或它的会话 id。',
        },
        reason: {
          type: 'string',
          description: '可选。停止理由（会原样转达给子代理，也会写进中断记账）。',
        },
      },
      required: ['agent'],
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: String(value) }],
    },
    // 只写一张内存标志表 + 一次消息投递，不阻塞、不等用户、不改其它会话状态 →
    // 同批多个叫停互不干扰，声明可并发。
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const caller = exec?.agent
      const target = String(args?.agent ?? '').trim()
      if (target === '') throw new Error('send_interrupt 需要非空的 agent（子代理名或会话 id）')
      // 理由截断（schema 拦不住绕过 schema 的直调，与 suggest_concurrency 的入口截断同款纪律）：
      // 超长理由会让记账行与提示文本无界增长，截断而非抛错——按前 MAX_INTERRUPT_REASON_CHARS
      // 个码点转达，并如实标注已截断。
      const rawReason = String(args?.reason ?? '').trim()
      const truncated = Array.from(rawReason).length > MAX_INTERRUPT_REASON_CHARS
      const reason = truncated
        ? Array.from(rawReason).slice(0, MAX_INTERRUPT_REASON_CHARS).join('')
        : rawReason
      // ── 0. 解析目标会话（名字 → 子代理会话 id）──
      // Issue#5：**没有名字兜底**。resolveName 失败 / 服务不可用即 targetSessionId 为空；
      // 下面标志通道若也解析不出（发起方父会话子表里没有这个名字）就直接结束——绝不退回
      // 「按名字写全局标志」，那会让其它父会话的同名子代理被误停（市场审查反馈）。
      let targetSessionId
      let subagents
      try {
        subagents = ctx?.get?.('subagents')
      } catch { subagents = undefined }
      if (subagents !== undefined && subagents !== null && typeof subagents.resolveName === 'function') {
        try {
          const resolved = await subagents.resolveName(caller, target, exec?.signal)
          if (typeof resolved === 'string' && resolved !== '') targetSessionId = resolved
        } catch { /* 解析失败 → targetSessionId 留空，按「未能解析目标」处理 */ }
      }
      // ── 0b. 【变更 2026-11-28 send_interrupt 硬停】硬中断通道（先硬停再消息）──
      //
      // 宿主 subagents.interrupt(targetSessionId, { kind:'user', parentSessionId }) 是真正的
      // 硬停止原语（宿主会终止该子代理当前活动），interrupt 同步 void、不返回结果。
      // 时序：先硬停再发消息——消息可能失败，硬停已生效；反序则「消息说停了、实际还在跑」。
      // 纪律：调用整体 try/catch 静默（含同步抛错与返回 Promise 的 reject），错误如实写入
      // hardStopNote；无 interrupt API / 无 targetSessionId 时降级（软通道照旧），绝不谎报。
      let hardStopOk = false
      let hardStopNote = ''
      // callerSession 先取：硬停参数 parentSessionId 与标志记账共用（声明必须先于硬停调用）。
      const callerSession = sessionKeyOf(caller)
      if (subagents !== undefined && subagents !== null && typeof subagents.interrupt === 'function') {
        if (targetSessionId !== undefined && targetSessionId !== null && targetSessionId !== '') {
          try {
            const returned = subagents.interrupt(targetSessionId, {
              kind: 'user',
              parentSessionId: callerSession,
            })
            // 宿主契约是同步 void，不 await（回执同步构建，异步结果本就进不了本次回执）；
            // 若环境返回 Promise（mock / 未来版本），挂一个静默 .catch：
            // 只为不产生 unhandledRejection 崩进程，不改变本次回执语义。
            if (returned !== undefined && returned !== null && typeof returned.catch === 'function') {
              returned.catch((error) => {
                hardStopNote = '调用失败（' + String(error?.message ?? error) + '）'
              })
            }
            hardStopOk = true
          } catch (error) {
            hardStopNote = '调用失败（' + String(error?.message ?? error) + '）'
          }
        } else {
          hardStopNote = '解析不出目标会话 id'
        }
      } else {
        hardStopNote = '宿主没有 subagents.interrupt'
      }
      // ── 1. 标志通道（工具层秒级）：写中断标志 + 落中断记账 ──
      // options.sessionKey = 发起方父会话：名字→会话只在本父会话子表内解析（Issue#5 隔离）。
      const flagged = setInterruptFlag(target, {
        reason: reason === '' ? undefined : reason,
        targetSessionId,
        sessionKey: callerSession,
      })
      // ── 1b. 解析不出目标会话 → 立即结束（Issue#5）──
      // 市场开发者原话：「叫停标志只作用于当前父会话确认拥有的子代理，找不到目标时就结束，
      // 不要按全局名字继续写标志。」这里三通道逐项如实报告：没硬停、没标志、没消息
      // （不按名字盲发），并明确写「已不写入标志」——绝不谎报已发出停止请求。
      if (!flagged) {
        const unresolved = []
        unresolved.push('未能解析目标会话（名字可能不存在或不属于本会话），已不写入标志。')
        unresolved.push('· 硬中断：' + (hardStopOk
          ? '已调用 subagents.interrupt（宿主会终止该子代理当前活动）'
          : '未调用（' + hardStopNote + '）'))
        unresolved.push('· 标志通道：未写入（目标会话未解析；按 Issue#5 语义不写全局名字标志）')
        unresolved.push('· 消息通道：未投递（目标会话未解析，不按名字盲发）')
        if (truncated) unresolved.push('· 注意：reason 超长已截断至 ' + MAX_INTERRUPT_REASON_CHARS + ' 码点。')
        return unresolved.join('\n')
      }
      // ── 2. 消息通道（inbox，照旧）：投递失败绝不冒充成功 ──
      let delivered = false
      let deliveryNote = ''
      const messageText = '[team-preflight] lead 已请求停止：请立即收尾。'
        + (reason === '' ? '' : '理由：' + reason)
        + '\n把已完成部分写进报告、不要再开新工作；共享任务按两态处置——'
        + '暂停=共享任务保持 in_progress（便于续接，不结任务）；终止=complete。'
      if (subagents === undefined || subagents === null) {
        deliveryNote = '本环境没有 subagents 服务：消息通道未投递（标志通道已生效）'
      } else if (typeof subagents.sendMessage !== 'function') {
        deliveryNote = '本环境的 subagents 服务没有 sendMessage：消息通道未投递（标志通道已生效）'
      } else if (targetSessionId === undefined || targetSessionId === null) {
        // 走到这里说明标志通道是靠发起方父会话子表解析出来的，但宿主没给出会话 id：
        // 消息通道没有可信落点，绝不按名字盲发（可能投给别的父会话的同名子代理）。
        deliveryNote = '未能从宿主解析目标会话 id：消息通道未投递（不按名字盲发；标志通道已生效）'
      } else {
        try {
          await subagents.sendMessage(caller, targetSessionId, [{ type: 'text', text: messageText }], { signal: exec?.signal })
          delivered = true
        } catch (error) {
          deliveryNote = '消息通道投递失败（' + String(error?.message ?? error) + '），标志通道已生效'
        }
      }
      // ── 3. 回执：只陈述可验证的事实，不夸大 ──
      const lines = []
      lines.push('已向子代理「' + target + '」发出停止请求。')
      lines.push('· 硬中断：' + (hardStopOk
        ? '已调用 subagents.interrupt（宿主会终止该子代理当前活动）'
        : '未调用（' + hardStopNote + '）'))
      lines.push('· 标志通道：已写入（子代理下一次工具分派的结果上会带「立即收尾」提示，秒级可见）')
      lines.push('· 消息通道：' + (delivered ? '已投递（等子代理下一次 step 边界才会读到）' : deliveryNote))
      lines.push('· 执行代对账：标志在子代理换轮（新确认 / 新任务）后自动失效；TTL 10 分钟；子代理收尾即自动清。')
      lines.push('· 记账：中断事件已写入本会话台账 ledger.jsonl（kind: interrupt），可审计、可续跑。')
      if (truncated) lines.push('· 注意：reason 超长已截断至 ' + MAX_INTERRUPT_REASON_CHARS + ' 码点。')
      lines.push('本工具优先宿主硬停（subagents.interrupt，已终止当前活动则无需等待）；'
        + '硬停未生效时若子代理正在跑一个很长的工具调用，')
      lines.push('它会在该调用返回后的下一次分派才看到提示——请据此判断是否需要人工介入。')
      return lines.join('\n')
    },
  }
}

/**
 * 注册全部工具（【档位路由显式化 2026-11-27】新增第二参 config，向后兼容）。
 *
 * 第二参 config 是 apply(ctx, config) 的插件配置透传（可选；缺省 {} 行为不变）：
 *   · tierPolicy —— 档位策略（形状同 tier-policy 的 policy 表）。
 *     传给确认卡的模型档解析链：显式 provider+model 命中白名单才用，
 *     否则回退白名单关键词启发式（defaultTierPolicy() = 仅启发式）。
 *   其余工具目前不读配置；后续接线不需要再改本签名。
 *
 * @param {object} ctx cordis context
 * @param {object} [config] 插件配置（apply 第二参；可选）
 */
export function registerTools(ctx, config = {}) {
  ctx.tools.register(makeCheckTool(ctx))
  ctx.tools.register(makeConcurrencyTool(ctx, config?.tierPolicy))
  // V-INT（批次 2 / B2-1）：打断阀门。与上面两个同款注册形态（手写 ToolDefinition、
  // 零依赖、ctx.tools.register），排在最后——既有两工具的顺序与索引不变，
  // 依赖 registeredTools[0] / [1] 的既有断言语义不受影响。
  ctx.tools.register(makeInterruptTool(ctx))
}
