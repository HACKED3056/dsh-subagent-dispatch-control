/**
 * 进度面板硬闸（round-8 新增；round-9 修复 A-01/A-02/E-02/A-04/A-03）。
 *
 * 背景：round-7 把「派发前用 todo_write 建进度面板」写进了 systemPrompt 与报告输出，
 * 但那只是**软要求**——模型完全可以无视。用户实测反馈：主 Agent 只 wait_agent，
 * 用户完全看不到进度。
 *
 * ── 先取证再定方案（round-7 的并发闸被审计打回两次的教训）──
 *
 * 从 app.asar 提取 `@deepseek-ai/dsh-tool-todo/lib/index.js` 确认三个事实：
 *
 *   ① `todo_write` 的 execute **同步** append 会话事件：
 *        exec.agent.session.append("todo/write", { todos })
 *      → 只要模型调了，会话里必然出现 todo/write。这是硬信号，不用猜。
 *
 *   ② `todos` 投影在 `turn/start` 重置为 null：
 *        if (event.type === "todo/write") return event.data.todos;
 *        if (event.type === "turn/start") return null;
 *      → todo 是**每轮**的，判定范围必须是「本轮」，不能跨轮累计。
 *
 *   ③ 订阅签名：`ctx.on("session/event", (session, event) => ...)`
 *
 * ── round-9 修复（第八轮审计 A/E lane 的实测证据；与 gate.mjs v4 同构）──
 *
 *   A-01 跨轮误拦：running 计数原来只减不随 turn 重置，而 todo 状态随 turn 归零，
 *     于是新一轮必然「todo=false + 在跑≥1」→ 单路派发被误拦。现在 running 记录带
 *     轮次：`turn/start` 会清空上一轮的运行记录（上一轮还在跑的子代理不参与
 *     「本轮第几路」判定）。`runningCount()` 只统计当前轮的 run。
 *
 *   A-02 孤儿 start 永久锁死：只 start 不 end 的记录会让计数永久 +1。现在
 *     `runningByParent` 是 `Map<parentSessionId, Map<runKey, { turn, startedAt }>>`：
 *       · start 按 runKey add，end 按 runKey 精确 delete（重复 end 幂等，不会下溢）；
 *       · 超过 `staleRunMs`（默认 30 分钟，与 gate.mjs 同名同默认）仍未 end 的孤儿
 *         记录在读取时自动回收；
 *       · `turn/start` 边界再兜底清空上一轮记录；
 *       · 工具调用失败时撤销「调用期间新起的 run」（对应宿主 rollbackUnpublished
 *         只 emit start 不补发 end 的路径，与 gate.mjs 同构）。
 *
 *   E-02/A-04 占位 todo 绕过硬闸：原来只看 `event.type === "todo/write"`。
 *     现在只有「**至少 2 条，且至少 1 条状态为 in_progress**」的列表才算已建面板；
 *     空数组 / 单条占位 / 全是 pending 都不算——这类写入会把本轮状态重置为「无面板」。
 *
 *   A-03 重复提醒：软提醒按 (sessionKey, turn) 去重，同一轮只注入一条。
 *
 * ── 与 gate.mjs（并发确认闸 v4）的语义对齐 ──
 *
 *   两闸是同一套「本轮并发」语义的两个消费者，改动必须同步：
 *     · 轮次：都订阅 `session/event` 的 `turn/start`；本闸优先采用 `event.data.turn`
 *       （宿主 `dsh-agent-loop` 的 turn 号，单调递增），缺失时退化为「代数 +1」。
 *       gate.mjs 只用「代数 +1」。在宿主正常发号时两者恒等。
 *     · runKey：都是 `r:<runId>` → `i:<id>` → `a:<自增>` 三级前缀。
 *     · 对账：都是 start 以 runKey 写入、end 以 runKey 删除；重复 end 幂等。
 *     · 兜底：都有 staleRunMs（30 分钟）、sanityCap（32）逃生阀、now 可注入时钟。
 *     · 差异（有意）：本闸不订阅 `subagent/start` 的 `gen` 冗余字段而是每条 run 自带
 *       `turn`；两者等价，因为 `turn/start` 边界会整体出清上一轮。
 *     · 确认状态（P1-C，第 29 轮审计 R4）：本闸的硬闸判定前先读 gate.mjs 的同一份
 *       confirmed / unavailable 状态（import 复用，不复制 Set）。用户已确认并发 → 本闸
 *       放行；确认机制在本环境不可用 → 本闸也放行（不代替 gate 做否决）。否则会出现
 *       「gate 放行第 1 路、本闸拦第 2 路」的同轮矛盾。
 *
 * ── round-13（B1-P0-1 / B1-P1-2，与 gate.mjs 同源同步修）──
 *
 *   ① B1-P0-1（P0 竞态）：本闸原来的判据是 runningCount()，只数已 emit 的
 *      subagent/start。但官方 batch 调度器对 isConcurrencySafe 的 subagent
 *      **并发启动**同批调用，而 subagent/start 要等子代理工具体内多层 await 之后
 *      才 emit —— 于是第 2 路判定时第 1 路还没计数，两道闸在真实时序下**双双失效**
 *      （C2 的 N-2：工具体 emit 前 await≥1 时必然全放行）。
 *      现在：判定通过后**先占位再进工具体**（beginCall / finally 释放），
 *      runningCount() = 生命周期在跑数 + 在途派发数，覆盖 pre-emit 窗口。
 *      业务判据不变：本轮无有效 todo + 已有在途派发 → 拦；单路派发仍不拦。
 *
 *   ② B1-P1-2：旧 rollbackCallSpawns 按「不在本调用进入时的 runKey 快照里」删除，
 *      会把同批兄弟刚起的合法 run 一起删掉（计数少算 → fail-open）。现在每次派发带
 *      唯一 token，用 AsyncLocalStorage 精确归因 owner，回滚只删 owner 是自己的 run；
 *      无法归因的 run（孤儿 start / 延迟 emit）不删，留给轮次边界或 TTL。
 *
 * ── 本闸的三层设计 ──
 *
 *   硬闸（tools/execute）：本轮无有效 todo **且** 本轮已有在途派发（在跑的子代理，
 *     或已进入 tools/execute 但 start 还没 emit 的派发 = 真并发）→ 拦。
 *     同一轮的首次派发（单路）不拦：单路不需要进度面板，且允许"先派一个探索、再规划"。
 *
 *   软提醒（tools/post-execute）：委派结束时本轮仍无有效 todo → 注入 snapshot notice，
 *     同一轮最多一次（A-03）。
 *
 *   状态（session/event）：todo/write 更新本轮面板有效性；turn/start 进入新轮、
 *     重置 todo 状态并清空上一轮运行记录（与官方 todos 投影的 turn 语义一致）。
 *
 * ── V-FLOW（1.3.0-dev 批次 W2）：并发判断会话级开关，默认关 ──
 *
 *   开关状态层在 lib/flow-state.mjs：按会话读 settings 会话表的 dispatchFlow 字段
 *   （'on' = 开；'off' / 缺失 / 脏值 = 模块默认关），一切读取异常折默认。
 *   本闸只有**真并发拦截判定**（上面「硬闸」那条 tools/execute 委派监听器）按会话
 *   旁路：关态 = 本会话不启用判断层 → 直接放行，不再因「本轮无进度面板」拦截。
 *   状态收集面**照常运转**（session/event 的 todo/write 与 turn/start 跟踪、
 *   subagent/start|end 的 run 记录都必须继续，否则开态判定失去上下文）——只旁路
 *   拦截点，不旁路跟踪。V-ORCH 两条校验（面板进度回退 / 任务板一致性提示）与
 *   owner 补记不属于并发判断层，开关不影响。关闸不关账：台账 / 中断 / 投影 / 面板
 *   等观察面全部保留（与 enabled:false 同族纪律）。
 *
 * ── V-ORCH（批次 2 / B2-2）：编排硬校验 ──
 *
 *   立项依据：36-批次2-立项/00-立项清单.md「V-ORCH 编排硬校验（todo/任务板一致性）」。
 *   两条规则都在 todo_write 到达 tools/execute 时判定（本文件职责内，不新开闸）。
 *
 *   ① 面板进度回退拦截
 *      todo_write 是**整体替换**语义（官方 tool-todo/src/index.ts:129
 *      「Each call appends a todo/write snapshot … replay is last-write-wins」），
 *      模型每次必须传完整列表。实测反复出现「恒 N 条」式回退：上一份面板 5 条
 *      completed，下一次写入只剩 3 条（已完成条目被改回 pending/in_progress，
 *      或被直接从列表里删掉），用户在面板上看到进度倒退。宿主没有任何校验
 *      （官方 execute 只做 content 非空 / 去重 / in_progress 数量校验）。
 *
 *      **「上一快照」存哪里（三选一的论证）**：
 *        · **模块级 Map（本文件 todoSnapshotBySession）= 主存储**。本闸已经订阅
 *          session/event 的 todo/write，能看见每一次**已提交**的写入 —— 这是
 *          最权威（提交后才更新，被拦的写入不会污染基线）、最省（零 I/O、零服务
 *          依赖）、且与 turnBySession / runningByParent 同一套生命周期的状态。
 *          tools/execute 拦截器是**同步判定点**，不允许异步 I/O，模块表天然满足。
 *        · **官方 todos 投影 = 冷启动兜底**（readTodosFromProjection）：插件热重载
 *          或进程内首写时模块表是空的，此时用
 *          ctx.get('sessionProjections').snapshot(session, ['todos']) 补一次。
 *          为什么不能当主存储：官方投影在 turn/start 置 null（tool-todo 的 apply），
 *          跨 turn 的基线会凭空消失；且它只覆盖 client-visible 单元，缺服务时整条
 *          判定会静默失效。读取是纯读路径（P1-2：绝不在此注册投影），拿不到就
 *          fail-open。投影读到的时刻恰好是**本次写入之前**的列表（当前写入的事件
 *          在 next() 之后才 append），语义正好等于「上一快照」。
 *        · **localStorage = 不采用**。那是浏览器沙箱里的存储，宿主进程读不到；
 *          进度回退是**宿主侧硬闸**，判定必须在宿主进程内同步完成。跨窗口 / 跨设备
 *          的本地存储也不可信（可被清空、可被旧窗口覆盖），不能作为拦截依据。
 *
 *      合法重置（放行）三选一：① 本 turn 没有上一份快照（新 turn 首次建面板 /
 *        插件重载后首写）；② 列表清空 `[]`（显式重置）；③ 与上一份**内容零重叠**
 *        （换了一份全新计划，不是同一批条目的回退）。
 *      拦截：与上一份有重叠、且 completed 数下降 → 抛结构化错误（**不改内容**，
 *        宿主的 tool/result 仍是 isError，模型可据此改正后重提）。
 *      边界（有意）：跨 turn 的首次面板按立项文档放行；只 warnOnce 记一笔诊断，
 *        不拦（官方投影也在 turn/start 清空，跨 turn 没有权威基线）。
 *
 *   ② 任务板一致性一次性提示
 *      主代理 send_message 唤醒续跑后，任务板上仍是 completed，但子代理其实又被
 *      唤醒工作 —— 面板（共享任务板）与真实状态矛盾（task-64 昨夜/今晨实证）。
 *      宿主动作（唤醒）插件看不见，所以降级为**只读对账**：每个 turn 的**首个**
 *      todo_write 到达时，读 agentTeams.listTasks（与 notice.mjs / dispatch-gate
 *      同源，官方 team_task_list 的同一份数据）与 subagentCatalog 投影
 *      （官方 dsh-subagent/src/catalog.ts 注册的 key，本插件只读不注册）；
 *      存在「status=completed 且 owner 仍在该 root 的 catalog 里（可续跑）」的任务
 *      → 拦下一次并给出处置指引。同一 turn 只提示一次，模型重提即放行
 *      （所以不会与「必须建面板」的硬闸互相锁死）。
 *      任一服务 / 投影不可用 → fail-open：不代替宿主做否决。
 */

import { AsyncLocalStorage } from 'node:async_hooks'

// W2-F-07：三闸共用的 run 计数/记录（同一套实现，禁止在本模块再复制一份）。
import { createRunRegistry, isDelegationName as sharedIsDelegationName, nonEmptyStringOf, parentKeyOf as sharedParentKeyOf, sessionOrAgentKey } from './run-registry.mjs'

import { makeRawSnapshotMessage } from './notice.mjs'
// P1-C：复用 gate.mjs 的确认状态（同一状态源，禁止在本模块再建一份 Set）。
import {
  isConcurrencyConfirmed as gateIsConcurrencyConfirmed,
  isConcurrencyUnavailable as gateIsConcurrencyUnavailable,
} from './gate.mjs'
// 【1.3.0-dev 并发判断会话级开关】会话开关状态层：settings 会话表 dispatchFlow 字段
// （默认关；读取异常折默认）。只读、零监听器，本模块只在「真并发拦截判定」处消费。
// 依赖方向：flow-state.mjs 只 import services.mjs；本模块 → flow-state 单向边，无环。
import { flowEnabledOf } from './flow-state.mjs'

/** 每个 session 本轮是否已建立**有效**进度面板：Map<sessionKey, boolean>。 */
let todoSeenThisTurn = new Map()

/**
 * 每个 parentSession 当前在跑的子代理：
 * Map<parentSessionId, Map<runId, { turn, startedAt, owner }>>。
 *
 * 用 runId 对账（而不是裸计数）：
 *   · 重复 end 天然幂等；
 *   · 孤儿 start 可按 turn 边界 / TTL 回收；
 *   · `runningCount()` 只统计当前 turn 的记录，避免跨轮误拦；
 *   · owner = 创建它的那次 tools/execute 调用 token（B1-P1-2）；无法精确归因时为 null，
 *     null 的 run 永远不会被失败回滚删除。
 */
/**
 * 每个 parentSession 当前「已进入 tools/execute、尚未返回」的委派调用：
 * Map<parentSessionId, Map<callToken, { enteredAt }>>（B1-P0-1，与 gate.mjs 同源）。
 *
 * 为什么需要：本闸的判据是「本轮是否已有子代理在跑」，而 subagent/start 要等子代理
 * 工具体内多层 await 之后才 emit，官方 batch 调度器又会并发启动同批调用 ——
 * 只看 emit 过的 start，第 2 路判定时第 1 路还没计数 → 两路都放行。
 * C2 实测：两道闸在真实时序下双双失效（本闸是「同源」那一半）。
 * @type {Map<string, Map<string, { enteredAt: number }>>}
 */
/**
 * 派发调用 token 的自增序号（唯一标识一次 tools/execute 调用）。
 *
 * R2 修复：**只增不减**。reset / dispose 绝不归零 —— 若归零，重置前在途的旧调用
 * 在 finally `endCall` 时可能删掉重置后新调用复用同号 token 的占位（瞬时 fail-open；
 * 触发路径：测试 reset、热重载、插件禁用再启用）。pending 集合仍由 reset / dispose
 * 整体替换，计数照常归零，两者互不矛盾。
 */
/**
 * 一次派发调用的异步归属上下文（B1-P1-2，与 gate.mjs 同一套做法）。
 *
 * 宿主 emit subagent/start 的调用栈是同步的
 * （tools/execute → 工具体 execute → subagents.startActivation → emitLifecycle），
 * 所以 `await next()` 跑在 `callContext.run(token)` 里时，start 监听器能精确读到
 * 「是这次调用起的 run」。旧实现按快照差集删除，会把同批兄弟的合法 run 一起删掉。
 */
/** 每个 session 的当前轮次：Map<sessionKey, number>。turn/start 时递增，缺省 0。 */
/** 每个 session 最近一次注入软提醒的轮次：Map<sessionKey, number>（A-03 去重）。 */
let lastNoticeTurnBySession = new Map()

/** 委派工具名前缀。 */
const DELEGATION_PREFIX = 'subagent'

/** 有效进度面板的最少条目数（E-02/A-04：至少 2 条）。 */
const MIN_TODO_ITEMS = 2

/** 单个 run 的存活上限（毫秒）。超过即视为 end 丢失的孤儿并回收（A-02 兜底，与 gate.mjs 同名同默认）。 */
const DEFAULT_STALE_RUN_MS = 30 * 60 * 1000

/** 本轮在跑数超过此值即判为"end 大面积丢失"，降级放行并告警（逃生阀，与 gate.mjs 同默认）。 */
const DEFAULT_SANITY_CAP = 32

/** 告警去重集合上限（超过整体清空，避免无界增长）。 */
const MAX_WARN_KEYS = 64

/**
 * 每会话 Map 的会话键容量上限（W2-F-12）：超出按插入序淘汰最旧键。
 * 宿主长生命周期 + 大量会话时，turnBySession / lastNoticeTurnBySession / todoSnapshotBySession
 * 等每会话表只在 reset/dispose 清理会单调增长；统一加 1024 FIFO 上限（与确认纪元 512 同族口径：
 * 正常使用远到不了上限，超限只会丢最老的已不活跃会话，不影响当前会话判定）。
 */
const SESSION_MAP_CAP = 1024

/** 带容量上限的每会话表写入（W2-F-12）：Map 迭代序即插入序，超限淘汰最旧键。 */
function rememberSessionEntry(map, key, value) {
  if (map.size >= SESSION_MAP_CAP && !map.has(key)) {
    const oldest = map.keys().next()
    if (!oldest.done) map.delete(oldest.value)
  }
  map.set(key, value)
}

/** 当前生效的孤儿回收时长；installTodoGate 的 staleRunMs 选项可覆盖。 */
let staleRunMs = DEFAULT_STALE_RUN_MS

/** 当前生效的逃生阀阈值；installTodoGate 的 sanityCap 选项可覆盖。 */
let sanityCap = DEFAULT_SANITY_CAP

/** 当前生效的时钟（测试可注入，与 gate.mjs 的 now 选项同义）。 */
let clock = () => Date.now()

/** 无 runId / id 的本地 start 事件用的自增序号。 */
/** 告警去重集合：同一类问题只 warn 一次。 */
let warnedKeys = new Set()

// ── W2-F-07：run 计数/记录统一由 lib/run-registry.mjs 提供（三闸共用同一套实现）──
const registry = createRunRegistry({
  clock: () => clock(),
  staleRunMs: () => staleRunMs,
  turnMode: 'turn',
  turnCap: SESSION_MAP_CAP,
  bucketCap: SESSION_MAP_CAP,
  entryTurnField: 'turn',
  entryOf: ({ startedAt, turn, owner }) => ({ turn, startedAt, owner }),
  ttlRequiresPositive: true,
  invalidStartedAtExpired: true,
})
const callContext = { run: (call, fn) => registry.runInContext(call, fn) }

// ── V-ORCH（B2-2）状态：见头注释「V-ORCH 编排硬校验」节 ──

/**
 * 每个 session 最近一次**已提交**的 todo 列表：Map<sessionKey, TodoItem[]>。
 *
 * 「上一快照」的**主存储**（论证见头注释）：由 session/event 的 todo/write 写入，
 * 因此只记录真正落进会话日志的列表 —— 被本闸拦下的写入不会污染基线。
 * turn/start 时轮转到 previousTurnSnapshotBySession（跨 turn 不拦，只诊断）。
 * @type {Map<string, Array<{content: string, status: string}>>}
 */
let todoSnapshotBySession = new Map()

/**
 * 上一轮结束时的面板快照：Map<sessionKey, TodoItem[]>。
 *
 * **只用于诊断告警**，不参与拦截：立项文档明确「新 turn 首次建面板」是合法重置，
 * 而官方 todos 投影同样在 turn/start 置 null —— 跨 turn 没有权威基线，
 * 拿它拦截就会误伤「上一轮收尾、这一轮重新规划」。这里保留它只为留一条
 * 可查的 warnOnce（跨 turn 回退是可疑但不是可判定的信号）。
 * @type {Map<string, Array<{content: string, status: string}>>}
 */
let previousTurnSnapshotBySession = new Map()

/** 每个 session 最近一次注入「任务板一致性」提示的轮次：Map<sessionKey, number>（同轮只提示一次）。 */
let boardNoticeTurnBySession = new Map()

/**
 * 每个 session 本 turn 是否已成功读过任务板：Map<sessionKey, turn>（W2-F-09 修复）。
 *
 * 旧实现只在「发现矛盾并提示」时写 boardNoticeTurnBySession，clean 检查不写标记 →
 * 同一 turn 的后续每次 todo_write 都重复 readBoardTasks + subagentCatalog 投影。
 * 现在单独记录「本 turn 已检查过」；服务不可用（readBoardTasks 返回 undefined）不写标记，
 * 保留下一次重试的机会。与 boardNoticeTurnBySession 分工：后者管「已提示、重提放行」，
 * 前者管「本 turn 不再重复 I/O」。
 * @type {Map<string, number>}
 */
let boardCheckedTurnBySession = new Map()

/**
 * 每个 parent 当前在跑的子代理的**子会话 id**：Map<parentKey, Map<runKey, {childId, startedAt}>>。
 *
 * 与 runningByParent **有意不同**：本表**不随 turn/start 清空**。
 * 理由：任务板一致性判定的场景正是「新一轮开始 → 主代理调 todo_write」，
 * 而此时被 send_message 唤醒的子代理仍在上一轮启动、跨轮继续跑。
 * 若沿用 turn 作用域的 runningByParent，判定永远看不到它（A-01 的清理正是为了
 * 让「本轮第几路」与上一轮无关，两者目的相反）。
 * 键与 runningByParent 完全同构（resolveRunKey），故 start/end 可精确对账；
 * 孤儿仍靠 staleRunMs TTL 回收。
 * @type {Map<string, Map<string, {childId: string|undefined, startedAt: number}>>}
 */
let liveChildRunsByParent = new Map()

/** todo 工具名（官方 dsh-tool-todo 注册的唯一工具名）。 */
const TODO_WRITE_TOOL = 'todo_write'

/** 官方 todos 投影 key（app.asar dsh-tool-todo/src/index.ts:125 `key: 'todos'`）。 */
const TODOS_PROJECTION_KEY = 'todos'

/** 官方 subagentCatalog 投影 key（app.asar dsh-subagent/src/catalog.ts:131）。 */
const SUBAGENT_CATALOG_KEY = 'subagentCatalog'

/** 任务板上「已完成」的状态字面量（官方 teamTaskSnapshotSchema status enum）。 */
const TASK_COMPLETED = 'completed'

/** 任务板「待领取 / 进行中」状态字面量（官方 TeamTaskStatus）。 */
const TASK_PENDING = 'pending'
const TASK_IN_PROGRESS = 'in_progress'

/**
 * 任务板更新工具名（官方 @deepseek-ai/dsh-tool-agent-team 注册的唯一写入工具）。
 * 本插件不改宿主实现（app.asar 不可改），在 tools/execute 层对本工具的 complete
 * 动作做「无主自动补记 owner」的拦截补充（B2-2 补强，见 installTodoGate 3d 节）。
 */
const TEAM_TASK_UPDATE_TOOL = 'team_task_update'

/**
 * 判断工具名是否为委派工具（与 gate.mjs 同语义：只认 subagent 与 subagent_*）。
 * @param {unknown} name
 * @returns {boolean}
 */
function isDelegationName(name) {
  return sharedIsDelegationName(name)
}

/**
 * 从 session 对象取标识。
 *
 * `session/event` 的第一个参数是 session 对象；`tools/execute` 的 exec.agent.session 也是。
 * 两者都取 id / sessionId。
 * @param {object} sessionOrAgent
 * @returns {string | undefined}
 */
function sessionKeyOf(sessionOrAgent) {
  return sessionOrAgentKey(sessionOrAgent)
}

/**
 * 本会话是否已通过确认卡授权并发（P1-C，与 gate.mjs 的 isConfirmed 语义对齐）。
 *
 * **同一状态源**：直接复用 gate.mjs 的 isConcurrencyConfirmed（其内部是模块级
 * confirmedSessions），本模块不得再建一份 Set —— 否则两闸还是会各看各的。
 * gate.mjs 只认 agent.session.id，本闸内部拿到的是归一化后的 sessionKey 字符串，
 * 这里包成 agent 形态再查，保证两闸对同一个会话读到同一结论。
 * @param {string} key
 * @returns {boolean}
 */
function isConcurrencyConfirmed(key) {
  if (typeof key !== 'string' || key === '') return false
  return gateIsConcurrencyConfirmed({ session: { id: key } }) === true
}

/**
 * 本会话是否处于「无法获得用户确认」的环境（gate.mjs H1-04 语义）。
 *
 * 未就绪时本闸也放行：拿不到确认状态不该由本闸代替 gate 做否决。
 * @param {string} key
 * @returns {boolean}
 */
function concurrencyGateUnavailable(key) {
  if (typeof key !== 'string' || key === '') return false
  return gateIsConcurrencyUnavailable({ session: { id: key } }) === true
}

/**
 * 判断一份 todos 是否构成「真进度面板」。
 *
 * E-02/A-04：必须**至少 2 条**且**至少 1 条 in_progress**。空数组、单条占位、
 * 全 pending 都不算——否则模型写一条 `{content:"x",status:"pending"}` 就能绕过硬闸，
 * 而面板侧同一份数据 percent=0，用户什么都看不到。
 *
 * @param {unknown} todos
 * @returns {boolean}
 */
function isValidTodoPanel(todos) {
  if (!Array.isArray(todos) || todos.length < MIN_TODO_ITEMS) return false
  let inProgress = 0
  for (const item of todos) {
    if (item === null || typeof item !== 'object') return false
    if (item.status === 'in_progress') inProgress += 1
  }
  return inProgress >= 1
}

/** @param {string} key @returns {number} 当前轮次（缺省 0） */
function currentTurnOf(key) {
  return registry.currentTurn(key)
}

// ═══════════════════════════════════════════════════════════════════════════
// V-ORCH ① 面板进度回退：纯函数层（不碰 ctx，可独立断言）
// ═══════════════════════════════════════════════════════════════════════════

/**
 * 数一份 todos 里 completed 的条数。
 *
 * 与官方 execute 的 counts.completed 同口径（tool-todo/src/index.ts:201）：
 * 按 status 字面量精确计数，非对象 / 无 status 的条目不计。
 * @param {unknown} todos
 * @returns {number}
 */
function countCompleted(todos) {
  if (!Array.isArray(todos)) return 0
  let completed = 0
  for (const item of todos) {
    if (item !== null && typeof item === 'object' && item.status === TASK_COMPLETED) completed += 1
  }
  return completed
}

/**
 * 取一份 todos 的内容集合（判「是不是同一批条目」用）。
 *
 * 用 content 而不是下标/条数：官方 todo_write 强制 content 非空且**全局唯一**
 * （tool-todo/src/index.ts:87-92 `duplicate content`），所以 content 就是条目的
 * 稳定身份。内容零重叠 = 换了一份全新计划（合法），有重叠 = 同一批条目的状态变动。
 * @param {unknown} todos
 * @returns {Set<string>}
 */
function contentSetOf(todos) {
  const out = new Set()
  if (!Array.isArray(todos)) return out
  for (const item of todos) {
    if (item !== null && typeof item === 'object' && typeof item.content === 'string') {
      out.add(item.content.trim())
    }
  }
  return out
}

/**
 * 判定一次 todo_write 是否构成「面板进度回退」（V-ORCH ① 的核心判据）。
 *
 * 立项文档判据：新列表 completed 数 < 旧列表 completed 数 → 拦截。
 * 三条合法重置（放行）：
 *   ① 没有上一份快照（新 turn 首写 / 插件重载后首写 / 本进程第一次见到该会话）
 *   ② 新列表清空 `[]`（显式重置面板 —— 用户主动清空不是「回退」）
 *   ③ 与上一份**内容零重叠**（换了一份全新计划，不是同一批条目被改回去）
 *
 * 第 ③ 条是必要的：todo_write 是整体替换，模型完全可能把「上一批已完成」
 * 换成「下一批新任务」，此时 completed 从 5 掉到 0 却是完全正常的推进。
 * 只有**同一批条目**的 completed 数下降才是真正的回退（昨夜/今晨两次实测的形态：
 * 「恒 N 条」式列表，已完成条目被改回 pending）。
 *
 * @param {unknown} previous 上一份已提交的列表（undefined/null = 无基线）
 * @param {unknown} next 本次要写入的列表
 * @returns {{ regressed: boolean, from: number, to: number, reason: string }}
 *   regressed=true 时 from/to 是 completed 数（用于文案），reason 是内部原因码。
 */
export function evaluateTodoRegression(previous, next) {
  const from = countCompleted(previous)
  // ── 合法重置 ①：无基线 ──
  if (!Array.isArray(previous) || previous.length === 0) {
    return { regressed: false, from, to: countCompleted(next), reason: 'no-baseline' }
  }
  // ── 合法重置 ②：显式清空 ──
  if (!Array.isArray(next) || next.length === 0) {
    return { regressed: false, from, to: countCompleted(next), reason: 'cleared' }
  }
  const to = countCompleted(next)
  // 数量没降 → 放行（同数替换 / 上升都正常）
  if (to >= from) return { regressed: false, from, to, reason: 'not-lower' }
  // ── 合法重置 ③：内容零重叠（换了一份全新计划）──
  const previousContents = contentSetOf(previous)
  const nextContents = contentSetOf(next)
  let overlap = 0
  for (const content of nextContents) {
    if (previousContents.has(content)) overlap += 1
  }
  if (overlap === 0) return { regressed: false, from, to, reason: 'disjoint-plan' }
  return { regressed: true, from, to, reason: 'completed-decreased' }
}

/**
 * 构造进度回退的拦截文案（结构化：错误对象上带 code / from / to / reason）。
 *
 * 文案三件事：① 说清事实（completed 从几掉到几）；② 说清正确写法（累计式，
 * 已完成条目不要回退）；③ 说清合法重置怎么走（清空 / 换新计划），避免模型
 * 卡死在一个它无法满足的要求上。
 * @param {{from: number, to: number}} verdict
 * @returns {Error}
 */
function buildRegressionError(verdict) {
  const error = new Error(
    '面板进度回退：completed 数下降（' + verdict.from + '→' + verdict.to + '）'
    + '——请用累计式列表，已完成条目不要回退。\n'
    + 'todo_write 是**整体替换**语义：每次都要传完整列表，已完成（completed）的条目必须原样保留，'
    + '不得改回 pending / in_progress，也不得从列表里删掉。\n'
    + '正确写法：只把**新完成**的条目从 pending / in_progress 改成 completed，其余条目原样带上。\n'
    + '确实要重置面板：传空列表 [] 先清空，或换一份与旧列表**内容完全不同**的新计划（两种都放行）。',
  )
  error.code = 'TODO_PROGRESS_REGRESSION'
  error.from = verdict.from
  error.to = verdict.to
  error.reason = verdict.reason
  return error
}

// ═══════════════════════════════════════════════════════════════════════════
// V-ORCH ② 任务板一致性：只读对账（服务/投影缺失一律 fail-open）
// ═══════════════════════════════════════════════════════════════════════════

/**
 * 只读官方 todos 投影，取该会话**当前已提交**的面板（冷启动兜底）。
 *
 * 为什么这是安全的纯读路径（P1-2）：
 *   · 只调 ctx.get('sessionProjections') 拿服务，**绝不 register**；
 *   · snapshot() 是同步纯读（session-projection/src/index.ts:514，从 watermark
 *     缓存读，缺 cell 时惰性折叠内存日志）；
 *   · 任何异常 / 服务缺失 / 值形状不对 → 返回 undefined（调用方 fail-open）。
 *
 * 时机语义正好：本函数在 todo_write 的 tools/execute 拦截器里、**在 next() 之前**
 * 调用 —— 本次写入的 todo/write 事件尚未 append，所以读到的就是「上一份」。
 *
 * @param {object} ctx cordis context
 * @param {object} session 调用方 agent 的 session 对象
 * @returns {Array<object>|undefined}
 */
function readTodosFromProjection(ctx, session) {
  try {
    if (session === null || typeof session !== 'object') return undefined
    const projections = typeof ctx?.get === 'function' ? ctx.get('sessionProjections') : undefined
    if (projections === null || typeof projections !== 'object') return undefined
    if (typeof projections.snapshot !== 'function') return undefined
    const snapshot = projections.snapshot(session, [TODOS_PROJECTION_KEY])
    const todos = snapshot?.values?.[TODOS_PROJECTION_KEY]
    return Array.isArray(todos) ? todos : undefined
  } catch {
    return undefined
  }
}

/**
 * 只读官方 subagentCatalog 投影，取该 parent 会话的直接子代理行。
 *
 * 官方注册在 dsh-subagent/src/index.ts:216（`ctx.sessionProjections.register(
 * subagentCatalogProjectionDefinition)`），key = 'subagentCatalog'（catalog.ts:131）。
 * 本插件**只读不注册**（注册会与官方争同一 key，正是 projection.mjs 头注释里
 * 反复警告的共享单元冲突）。
 *
 * 行的形状（catalog.ts:120-127）：{ id, createdAt, mode, label?, name? }。
 * 我们只用 id / mode / name —— 判定「某个已完成任务的 owner 是否还活着可续跑」。
 *
 * @param {object} ctx cordis context
 * @param {object} session parent 会话对象
 * @returns {Array<object>|undefined}
 */
function readCatalogFromProjection(ctx, session) {
  try {
    if (session === null || typeof session !== 'object') return undefined
    const projections = typeof ctx?.get === 'function' ? ctx.get('sessionProjections') : undefined
    if (projections === null || typeof projections !== 'object') return undefined
    if (typeof projections.snapshot !== 'function') return undefined
    const snapshot = projections.snapshot(session, [SUBAGENT_CATALOG_KEY])
    const entries = snapshot?.values?.[SUBAGENT_CATALOG_KEY]
    return Array.isArray(entries) ? entries : undefined
  } catch {
    return undefined
  }
}

/**
 * 只读任务板（官方 agentTeams 服务），与 notice.mjs / dispatch-gate.mjs 同源。
 * @param {object} ctx cordis context
 * @param {object} agent 当前 agent（listTasks 的 caller）
 * @returns {Array<object>|undefined} 非 deleted 的任务视图；服务不可用 / 抛错 → undefined
 */
function readBoardTasks(ctx, agent) {
  try {
    const teams = typeof ctx?.get === 'function' ? ctx.get('agentTeams') : undefined
    if (teams === null || typeof teams !== 'object' || typeof teams.listTasks !== 'function') return undefined
    const tasks = teams.listTasks(agent)
    return Array.isArray(tasks) ? tasks : undefined
  } catch {
    return undefined
  }
}

/**
 * 找出「已完成、但其 owner 子代理此刻仍在跑」的共享任务（V-ORCH ② 的判据）。
 *
 * 立项场景（task-64 昨夜/今晨矛盾实证）：主代理 send_message 唤醒子代理续跑，
 * 子代理确实又在工作，但它的共享任务仍是 completed —— 任务板与真实状态矛盾，
 * 主代理若据此写 todo 就会把「还在进行的工作」记成已完成。
 *
 * ── 判据为什么是「completed + owner 此刻在跑」而不是「completed + 在 catalog 里」──
 *
 * 立项原文是「completed 任务但其 owner agent 仍在 catalog active」。若把
 * 「在 catalog 里」当成 active，判定会**恒真**：官方 catalog 是 durable 追加流
 * （dsh-subagent/src/catalog.ts，appendChunkedList），行**永不删除**，任何
 * 历史 continuable 子代理都还在里面。那样每个 turn 的首个 todo_write 都会被拦，
 * 插件自己变成故障源。
 *
 * 所以拆成两个**互补的事实**，都取官方源：
 *   · 「此刻在跑」= liveChildRunsByParent（由宿主 subagent/start、subagent/end
 *     精确对账，跨轮存活，TTL 回收孤儿）。这是「被唤醒后确实又在工作」的硬证据。
 *   · 「是该 root 的可续跑子代理」= subagentCatalog 投影里 mode==='continuable'
 *     且 id 命中（catalog 只读投影，官方 key）。这一条把「同名/串号的陌生 session」
 *     排除掉，且证明它是**可被 send_message 续跑**的形态。
 * catalog 不可用（投影缺失 / 值形状不对）时**不放弃判定**：live 表本身就是
 * parentSessionId 归因的宿主事实，已足以判定；catalog 只作为增强校验。
 *
 * 结果：只有当「任务说完成」与「子代理正在跑」**同时成立**时才提示 —— 这正是
 * 不可调和的矛盾，不冤枉正常完成的批次。
 *
 * @param {Array<object>} tasks 任务板行（官方 listTasks 的 TeamTaskView[]）
 * @param {Set<string>} activeChildIds 此刻在跑的子会话 id（liveChildRunsByParent）
 * @param {Set<string>|undefined} continuableIds catalog 里的可续跑 id；undefined = catalog 不可用
 * @returns {Array<{id: string, ownerId: string, ownerName: string}>}
 */
function findCompletedButActive(tasks, activeChildIds, continuableIds) {
  if (activeChildIds.size === 0) return []
  const out = []
  for (const task of tasks) {
    if (task === null || typeof task !== 'object') continue
    if (task.status !== TASK_COMPLETED) continue
    const ownerId = typeof task.ownerId === 'string' ? task.ownerId : undefined
    if (ownerId === undefined || !activeChildIds.has(ownerId)) continue
    // catalog 可用时要求它也证明「可续跑」；不可用则信 live 表（fail-open 方向是
    // 「少提示」，不是「乱拦」——这里只是收紧，不影响兜底语义）。
    if (continuableIds !== undefined && !continuableIds.has(ownerId)) continue
    out.push({
      id: String(task.id ?? ''),
      ownerId,
      ownerName: typeof task.ownerName === 'string' ? task.ownerName : ownerId,
    })
  }
  return out
}

/**
 * 从 catalog 行里取可续跑子会话 id 集合（官方 mode 字面量 'continuable'）。
 * @param {Array<object>|undefined} catalog
 * @returns {Set<string>|undefined} undefined = catalog 不可用（调用方据此降级）
 */
function continuableIdsOf(catalog) {
  if (!Array.isArray(catalog)) return undefined
  const ids = new Set()
  for (const entry of catalog) {
    if (entry === null || typeof entry !== 'object') continue
    if (entry.mode !== 'continuable') continue
    if (typeof entry.id === 'string' && entry.id !== '') ids.add(entry.id)
  }
  return ids
}

// ═══════════════════════════════════════════════════════════════════════════
// B2-2 补强：任务板「无主 complete」——读侧分类 + 写侧自动补记 owner
//
// 用户实测（会话 46b0d8bb，11:4x）：3 个共享任务 status=completed 但 owner 字段
// 为空（面板显示「待领取」+「已完成」的矛盾状态）。根因是工位的「第零步 claim」
// 只写在 prompt 里（约定），任务板机制不校验 —— 工位不 claim 直接 complete 也成功，
// owner 永远空。
//
// 官方 @deepseek-ai/dsh-agent-team 的现状（app.asar 源码核对）：
//   · TeamTaskBoard.update 的 complete 分支：authorizeOwner()（须 owner 或 Lead）
//     + status 必须 in_progress —— 即现在直接 complete 一个 pending 无主任务会被宿主
//     拒绝（TEAM_TASK_UNAUTHORIZED / TEAM_TASK_INVALID_TRANSITION）。
//   · 但历史宿主允许 pending→completed 且不写 owner；存量日志里已有「completed +
//     owner 空」的脏行，且 README/面板仍照单显示。
//   · 插件侧无法改 asar。因此本模块在 tools/execute 层对 team_task_update 的
//     complete 做「补写」：owner 为空 → 先 claim（pending）或改派给自己（Lead 的
//     in_progress），再按新 revision 交回宿主 complete 收尾。
//
// 三条设计原则（与任务卡一致）：
//   ① 修在源头（写入时），不新增「completed 且 owner 空」的提示闸 —— 那是另一种矛盾，
//      用提示治标不治本；补写 owner 后该形态从源头消失。
//   ② 不挡流程 + 状态如实：补写走宿主自己的 claim / reassign 转移，ownerId 由宿主用
//      操作者身份写入（工具层通过 exec.agent 知道是谁在调 complete），不伪造身份。
//   ③ 存量兼容（读侧）：已落盘的「completed/in_progress + owner 空」历史脏行无法在
//      写入时回溯（它们早已 completed），读侧（analyzeBoardOwnership）把它们归类为
//      legacy 合法行 —— 不当作「待领取」、不触发 B2-2 提示、不拦截 todo_write。
// ═══════════════════════════════════════════════════════════════════════════

/**
 * 任务行是否「无 owner」：ownerId 缺失 / null / 空串都算（脏值防御）。
 *
 * 与 client.js unclaimedTasksOf 的判定同口径（ownerId 不是非空字符串即视为无主），
 * 但本函数把 null / 空串也纳入，覆盖历史日志里 ownerId 被写成空串的脏行。
 * @param {unknown} task
 * @returns {boolean}
 */
export function taskOwnerMissing(task) {
  if (task === null || typeof task !== 'object') return true
  const ownerId = task.ownerId
  return ownerId === undefined || ownerId === null || ownerId === ''
}

/**
 * 写侧决策（纯函数）：一次 team_task_update 的 complete 是否需要「补记 owner」，
 * 以及用哪种宿主转移补。
 *
 * 只处理 owner 为空的情况；有主 / 非任务 / 已 completed 一律 none（不动既有行为）。
 *   · status=pending  + 无主 → claim（pending→in_progress，宿主把 ownerId 记为调用者）
 *   · status=in_progress + 无主 → reassign（仅 Lead 可改派；把 owner 补记到 Lead 自己）
 *   · 其它 → none（交回宿主原有 complete，由宿主给标准错误）
 *
 * @param {unknown} task 官方 getTask 返回的 TeamTaskView
 * @returns {{ action: 'claim'|'reassign-self'|'none', reason: string }}
 */
export function evaluateCompleteOwnerBackfill(task) {
  if (task === null || typeof task !== 'object') return { action: 'none', reason: 'bad-task' }
  if (!taskOwnerMissing(task)) return { action: 'none', reason: 'owned' }
  if (task.status === TASK_PENDING) return { action: 'claim', reason: 'unowned-pending' }
  if (task.status === TASK_IN_PROGRESS) return { action: 'reassign-self', reason: 'unowned-in-progress' }
  return {
    action: 'none',
    reason: task.status === TASK_COMPLETED ? 'already-completed' : 'unsupported-status',
  }
}

/**
 * 读侧分类（纯函数）：把任务板行按「状态 × 是否有主」归类。
 *
 * 存在的意义是让读侧（一致性闸 / 诊断 / 测试）能区分「待领取（pending 无主）」与
 * 「存量脏行（completed/in_progress 无主）」——后者是本补丁写侧已经堵死、但历史日志
 * 里仍可能存在的形态，读侧按合法历史行处理，不当作矛盾、不当「待领取」展示。
 *
 * @param {unknown} tasks 官方 listTasks() 的行数组
 * @returns {{
 *   unownedPending: string[], unownedInProgress: string[],
 *   unownedCompleted: string[], ownedCompleted: string[],
 * }}
 */
export function analyzeBoardOwnership(tasks) {
  const result = {
    unownedPending: [],
    unownedInProgress: [],
    unownedCompleted: [],
    ownedCompleted: [],
  }
  if (!Array.isArray(tasks)) return result
  for (const task of tasks) {
    if (task === null || typeof task !== 'object') continue
    const id = String(task.id ?? '')
    const missing = taskOwnerMissing(task)
    if (task.status === TASK_COMPLETED) {
      if (missing) result.unownedCompleted.push(id)
      else result.ownedCompleted.push(id)
    } else if (task.status === TASK_IN_PROGRESS) {
      if (missing) result.unownedInProgress.push(id)
    } else if (task.status === TASK_PENDING) {
      if (missing) result.unownedPending.push(id)
    }
  }
  return result
}

/**
 * 把官方 TeamTaskView 转成工具输出契约要求的 NamedTaskView（去掉 ownerId/ownerName，
 * 补 owner 显示名）—— 与官方 dsh-tool-agent-team 的 withOwnerName 完全同构。
 *
 * 只在 tools/execute 拦截需要「自己完成 complete」的极端降级路径（exec.arguments 不可
 * 改写时）返回该值，正常路径仍把结果交给宿主自己的 complete 产出。
 * @param {unknown} task
 * @returns {object}
 */
export function toNamedTaskView(task) {
  if (task === null || typeof task !== 'object') return task
  const { ownerId, ownerName, ...rest } = task
  const hasOwner = typeof ownerId === 'string' && ownerId !== ''
  return hasOwner ? { ...rest, owner: ownerName ?? ownerId } : rest
}

/**
 * 改写本次 tools/execute 的下游参数，把 complete 的 CAS 前置版本更新为 claim/
 * reassign 之后的新 revision；改写成功返回 true（调用方继续 next() 交给宿主）。
 *
 * 宿主 pipeline 对 exec.arguments 的值做了 deepFreeze，但 exec 本身是可写的普通对象，
 * 因此这里「替换引用」而非原地改字段（与 test.mjs mock 保真度说明一致：冻结参数
 * 必须替换引用）。若宿主将来把 exec 冻结成只读、赋值静默失败/抛错，则返回 false，
 * 调用方改走「自己完成 complete」的降级路径。
 * @param {object} exec
 * @param {object} args 原始参数
 * @param {unknown} revision 新 revision
 * @returns {boolean}
 */
function rewriteExpectedRevision(exec, args, revision) {
  if (!Number.isInteger(revision)) return false
  try {
    exec.arguments = { ...args, expected_revision: revision }
    return exec.arguments !== null && typeof exec.arguments === 'object'
      && exec.arguments.expected_revision === revision
  } catch {
    return false
  }
}

/**
 * 写侧补记 owner 的执行体（effectful；两侧失败一律 fail-open 交回宿主）。
 *
 * @param {object} ctx cordis context
 * @param {object} exec tools/execute 的 exec（含 agent / arguments）
 * @returns {Promise<{ handled: boolean, value?: object }>}
 *   handled=true 表示已自行完成 complete 并给出工具输出值（降级路径）；
 *   handled=false 表示未处理、改写成功继续链、或不适用 —— 调用方统一 fallthrough 到 next()。
 */
async function applyCompleteOwnerBackfill(ctx, exec) {
  const agent = exec?.agent
  if (agent === null || typeof agent !== 'object') return { handled: false }
  const args = exec?.arguments
  if (args === null || typeof args !== 'object' || args.action !== 'complete') return { handled: false }
  const taskId = args.task_id
  if (typeof taskId !== 'string' || taskId === '') return { handled: false }

  let teams
  try {
    teams = typeof ctx?.get === 'function' ? ctx.get('agentTeams') : undefined
  } catch {
    teams = undefined
  }
  if (teams === null || typeof teams !== 'object'
    || typeof teams.getTask !== 'function' || typeof teams.updateTask !== 'function') {
    return { handled: false }
  }

  let task
  try {
    task = teams.getTask(agent, taskId)
  } catch {
    return { handled: false }
  }
  const plan = evaluateCompleteOwnerBackfill(task)
  if (plan.action === 'none') return { handled: false }

  try {
    if (plan.action === 'claim') {
      const claimed = await teams.updateTask(agent, {
        taskId,
        expectedRevision: task.revision,
        action: 'claim',
      })
      if (rewriteExpectedRevision(exec, args, claimed?.revision)) return { handled: false }
      const done = await teams.updateTask(agent, {
        taskId,
        expectedRevision: claimed?.revision,
        action: 'complete',
      })
      return { handled: true, value: toNamedTaskView(done) }
    }
    // reassign-self：仅 Team Lead 可改派（官方 reassign 是 TEAM_LEAD_REQUIRED）。
    const subs = typeof ctx?.get === 'function' ? ctx.get('subagents') : undefined
    const root = typeof subs?.rootOf === 'function' ? subs.rootOf(agent) : undefined
    const agentId = agent.id ?? agent.session?.id
    if (root === null || typeof root !== 'object' || root.id !== agentId) return { handled: false }
    const assigned = await teams.updateTask(agent, {
      taskId,
      expectedRevision: task.revision,
      action: 'reassign',
      owner: root.id,
    })
    if (rewriteExpectedRevision(exec, args, assigned?.revision)) return { handled: false }
    const done = await teams.updateTask(agent, {
      taskId,
      expectedRevision: assigned?.revision,
      action: 'complete',
    })
    return { handled: true, value: toNamedTaskView(done) }
  } catch {
    // claim/reassign 失败（被挡 / CAS 冲突 / 非 Lead 改派）→ fail-open：
    // 交回宿主原有 complete，由宿主给出它自己的标准错误，插件绝不吞错改错。
    return { handled: false }
  }
}

/**
 * 构造任务板一致性提示的拦截文案。
 *
 * 非指责、只列事实、给处置指引（与 notice.mjs 的 buildOrphanReminder 同风格）。
 * 明确「重提即放行」—— 否则模型会以为被永久拒绝，卡在这里反复试探。
 * @param {Array<{id: string, ownerName: string}>} stale
 * @returns {Error}
 */
function buildBoardConsistencyError(stale) {
  const shown = stale.slice(0, 5).map((task) => task.id + '（owner ' + task.ownerName + '）')
  const error = new Error(
    '任务板一致性检查：检测到 ' + stale.length + ' 个**已完成但 owner 子代理仍在运行**的共享任务：'
    + shown.join('、') + '。\n'
    + '任务板上它们是 completed，但它们对应的子代理此刻仍在跑（可能是被 send_message 唤醒续跑）'
    + '—— 任务板与真实状态矛盾，此时按任务板写 todo 会把「还在进行的工作」记成已完成，用户看到的进度就是假的。\n'
    + '请先核对：① 子代理确实还在工作 → 用 team_task_update 把它改回 in_progress，'
    + '并让 todo 里对应条目保持 in_progress；② 子代理确实已收尾 → 无需改动。\n'
    + '核对完**重新提交同一份 todo_write 即可放行**（本提示每个 turn 只出现一次）。',
  )
  error.code = 'TODO_BOARD_INCONSISTENT'
  error.tasks = stale.map((task) => task.id)
  return error
}

/**
 * 一次 todo_write 调用的完整 V-ORCH 判定（B2-2 的唯一决策点）。
 *
 * 顺序（先便宜后昂贵、先硬后软）：
 *   ① 面板进度回退 —— 用模块表（或投影兜底）取「上一快照」，纯内存比较；
 *   ② 任务板一致性 —— 本 turn **首次成功读到任务板**时读服务与投影，之后同 turn
 *      不再重复 I/O（boardCheckedTurnBySession 标记；W2-F-09 修复）。
 *
 * 为什么 ② 每 turn 只做一次：
 *   · 立项要求「每个 turn 开始时若发现矛盾 → 拦截本 turn 首个 todo_write」；
 *   · 同一 turn 的后续 todo_write 是模型的**修正动作**，再拦就会与 ① 一起把模型
 *     锁死（改也拦、不改也拦）。所以 boardNoticeTurnBySession 记录已提示过的轮次，
 *     同轮只提示一次 —— 重提即放行；clean 检查同样每 turn 只读一次（旧实现漏写
 *     clean 标记，注释声称的「每 turn 最多一次 I/O」不成立，见 W2-F-09）。
 *
 * @param {object} ctx cordis context
 * @param {string} key 会话标识
 * @param {object} session 会话对象（读投影用）
 * @param {object} agent 当前 agent（读任务板用）
 * @param {unknown} args todo_write 的参数（宿主校验前，可能是脏值）
 * @returns {Error|undefined} 需要拦截时返回错误对象；放行返回 undefined
 */
function evaluateTodoWriteCall(ctx, key, session, agent, args) {
  const nextTodos = args?.todos

  // ── ① 面板进度回退 ──
  //
  // 基线优先用模块表（权威、同步、零依赖）；模块表为空（插件热重载 / 本进程首次
  // 见到该会话）时用官方 todos 投影补一次 —— 纯读，绝不注册（P1-2）。
  let previous = todoSnapshotBySession.get(key)
  if (previous === undefined) previous = readTodosFromProjection(ctx, session)
  const verdict = evaluateTodoRegression(previous, nextTodos)
  if (verdict.regressed) return buildRegressionError(verdict)

  // ── ①b 跨 turn 回退：只诊断不拦 ──
  //
  // 走到这里说明本 turn 无基线（模块表已被 turn/start 轮转走）。若上一轮结束时的
  // 面板 completed 更多，留一条 warnOnce —— 「新 turn 首写」是立项明确的合法重置，
  // 但跨轮回退仍可疑（同一个「恒 N 条」缺陷换形态）。
  if (todoSnapshotBySession.get(key) === undefined && previous === undefined) {
    const lastTurn = previousTurnSnapshotBySession.get(key)
    const crossTurn = evaluateTodoRegression(lastTurn, nextTodos)
    if (crossTurn.regressed) warnCrossTurnRegression(ctx, key, crossTurn)
  }

  // ── ② 任务板一致性（每 turn 最多一次 I/O；W2-F-09 修复）──
  const turn = currentTurnOf(key)
  if (boardNoticeTurnBySession.get(key) === turn) return undefined
  if (boardCheckedTurnBySession.get(key) === turn) return undefined
  const tasks = readBoardTasks(ctx, agent)
  // 服务不可用 → **不**缓存「已检查」，本次跳过但下一次 todo_write 还能重试（fail-open 方向）。
  if (tasks === undefined) return undefined
  rememberSessionEntry(boardCheckedTurnBySession, key, turn)
  if (tasks.length === 0) return undefined

  // ── ②a 读侧兼容：存量「已完成/进行中但 owner 空」脏行（B2-2 补强）──
  //
  // 这些行是历史宿主允许 pending→completed 且不写 owner 时留下的（新任务已在
  // complete 时自动补记 owner，见 3d 节）。读侧把它们归类为 legacy 合法行：
  //   · 不当「待领取」展示（那是 pending 无主才有的语义）；
  //   · 不触发下面的「completed 但 owner 在跑」提示（findCompletedButActive 只认
  //     ownerId 命中在跑子代理，owner 空的行天然不命中）；
  //   · 只留一条 warnOnce 诊断，不拦截、不改变任何行为。
  const ownership = analyzeBoardOwnership(tasks)
  const legacyUnowned = ownership.unownedCompleted.length + ownership.unownedInProgress.length
  if (legacyUnowned > 0) {
    warnOnce(ctx, 'legacy-unowned:' + key,
      'todo gate: 任务板存在 ' + legacyUnowned + ' 个已完成/进行中但 owner 为空的存量任务'
      + '（历史遗留，读侧按合法行处理，不提示、不拦截；新任务在 complete 时已自动补记 owner）')
  }

  const activeChildIds = new Set(liveChildIds(key))
  if (activeChildIds.size === 0) return undefined
  const continuableIds = continuableIdsOf(readCatalogFromProjection(ctx, session))
  const stale = findCompletedButActive(tasks, activeChildIds, continuableIds)
  if (stale.length === 0) return undefined
  rememberSessionEntry(boardNoticeTurnBySession, key, turn)
  return buildBoardConsistencyError(stale)
}

/**
 * 跨 turn 回退的诊断告警（不拦，只 warnOnce）。
 *
 * 为什么跨 turn 不拦：官方 todos 投影在 turn/start 置 null（tool-todo apply），
 * 「新 turn 首次建面板」是立项文档明确列出的合法重置。但「上一轮结束时 5 条
 * completed、这一轮首写只有 3 条 completed」仍然可疑（可能是同一个「恒 N 条」
 * 缺陷换了形态），所以留一条可查的日志，不改变任何行为。
 * @param {object} ctx
 * @param {string} key
 * @param {{from: number, to: number}} verdict
 */
function warnCrossTurnRegression(ctx, key, verdict) {
  warnOnce(ctx, 'crossturn-regression:' + key,
    'todo gate: 跨 turn 面板 completed 数下降（' + verdict.from + '→' + verdict.to
    + '）—— 按「新 turn 首次建面板」视为合法重置，不拦截，仅记录（V-ORCH ① 诊断）')
}

/**
 * 进入新的一轮：轮次 +1，并清空上一轮遗留的运行记录。
 *
 * A-01：上一轮子代理是否还在跑，与「本轮第几路派发」无关；不清理就会把上一轮的
 * in-flight 当成本轮真并发，误拦本轮单路派发。
 *
 * @param {string} key
 * @param {object} [event] turn/start 事件（data.turn 可用时优先采用宿主轮次号）
 */
function beginNewTurn(key, event) {
  // W2-F-07：轮次推进 + 上一轮 run / 在途占位出清由 run-registry 统一完成。
  registry.beginNewTurn(key, event)
  // ── V-ORCH ① 轮转面板基线 ──
  // 上一轮的面板挪到 previousTurnSnapshotBySession（**只诊断、不拦截**），本轮的基线清空。
  const lastPanel = todoSnapshotBySession.get(key)
  if (lastPanel !== undefined) rememberSessionEntry(previousTurnSnapshotBySession, key, lastPanel) // W2-F-12
  todoSnapshotBySession.delete(key)
  // liveChildRunsByParent **有意不清理**：被 send_message 唤醒的子代理跨轮仍在跑。
}

/**
 * 回收某 session 中超过存活上限仍未 end 的孤儿记录（A-02/C3-01 的 TTL 兜底）。
 * @param {string} key
 * @returns {Map<string, {turn:number, startedAt:number}> | undefined}
 */
function pruneExpiredRuns(key) {
  return registry.pruneExpiredRuns(key)
}

/**
 * 回收某 parent 下超过存活上限仍未返回的派发占位，并返回剩余在途数（B1-P0-1）。
 *
 * 与 pruneExpiredRuns 同一套 TTL：正常情况下 finally 一定释放；工具挂死时靠这里回收，
 * 再不行还有 turn/start 边界兜底（beginNewTurn 会清空该 key 的在途表）。
 * @param {string} key
 * @returns {number} 剩余在途派发数
 */
function pruneExpiredCalls(key) {
  return registry.pruneExpiredCalls(key)
}

/**
 * 登记一次派发调用（判定通过、即将进入工具体）。
 *
 * 必须与判定同一个同步段（中间不能有 await），否则两路并发仍可能都先判定后占位。
 * @param {string} key
 * @returns {{ token: string, key: string, enteredAt: number }}
 */
function beginCall(key) {
  return registry.beginCall(key)
}

/**
 * 释放一次派发调用（成功、抛错、被拒都必须走到这里）。
 * @param {string} key
 * @param {string} token
 */
function endCall(key, token) {
  return registry.endCall(key, token)
}

/**
 * 取「emit 这次 start 的派发调用 token」；无法精确归因时返回 null。
 * 三条都满足才归因（与 gate.mjs 同实现）：有上下文、会话一致、该调用仍在途。
 * @param {string} key
 * @returns {string | null}
 */
function ownerTokenOf(key) {
  return registry.ownerTokenOf(key)
}

/**
 * 去重告警。logger 不可用（或被禁用）时静默跳过，绝不影响主流程（与 gate.mjs 同实现）。
 * @param {object} ctx
 * @param {string} tag 去重键
 * @param {string} message
 */
function warnOnce(ctx, tag, message) {
  try {
    if (warnedKeys.has(tag)) return
    if (warnedKeys.size >= MAX_WARN_KEYS) warnedKeys = new Set()
    warnedKeys.add(tag)
    ctx?.logger?.warn?.('[team-preflight] ' + message)
  } catch { /* logger 不可用也不影响放行 */ }
}

/**
 * 为一次 start 生成 run 标识（与 gate.mjs 同构的前缀方案）。
 *
 * 优先级：runId（宿主 runInfo 恒有，生产唯一真相）→ id（旧宿主/mock）→ 自增序号。
 * 加前缀是为了让「有 runId 的 end」与「只有 id 的 start」不可能互相误删。
 * @param {object} info
 * @returns {string}
 */
// resolveRunKey 已并入 lib/run-registry.mjs（registry.recordStart 内部生成）。


/**
 * 取生命周期事件的 parentSessionId（宿主 runInfo 字段，非空字符串才有效）。
 * @param {object} info
 * @returns {string | undefined}
 */
function parentKeyOf(info) {
  return sharedParentKeyOf(info)
}

/** @param {object} info subagent/start 事件载荷 */
function startRun(info) {
  const key = parentKeyOf(info)
  if (key === undefined) return
  // W2-F-07：run 计数/记录 + owner 归因由 run-registry 统一写入；
  // W2-F-10：同一 token 必须同时写 runningByParent 与 liveChildRunsByParent。
  const { runKey, owner } = registry.recordStart(key, info)
  pruneExpiredLiveChildren(key)
  let live = liveChildRunsByParent.get(key)
  if (live === undefined) {
    live = new Map()
    rememberSessionEntry(liveChildRunsByParent, key, live) // W2-F-12
  }
  live.set(runKey, {
    childId: typeof info?.id === 'string' && info.id !== '' ? info.id : undefined,
    startedAt: clock(),
    owner,
  })
}

/**
 * 回收 liveChildRunsByParent 里超过存活上限仍未 end 的孤儿（与 pruneExpiredRuns 同 TTL）。
 * @param {string} key
 * @returns {Map<string, {childId: string|undefined, startedAt: number}> | undefined}
 */
function pruneExpiredLiveChildren(key) {
  const bucket = liveChildRunsByParent.get(key)
  if (bucket === undefined) return undefined
  if (staleRunMs > 0) {
    const now = clock()
    for (const [runKey, entry] of bucket) {
      if (!Number.isFinite(entry?.startedAt) || now - entry.startedAt >= staleRunMs) bucket.delete(runKey)
    }
  }
  if (bucket.size === 0) {
    liveChildRunsByParent.delete(key)
    return undefined
  }
  return bucket
}

/**
 * 撤销某次**失败**的工具调用**自己起的** run（B1-P1-2 修复，与 gate.mjs 同构）。
 *
 * 宿主 dsh-subagent 的 rollbackUnpublished 路径会 emit start 但不补发 end，
 * 这是最常见的孤儿来源。工具调用抛错 + 该次调用 emit 过的 start = 确定的孤儿，
 * 可在本轮内立即回收，不必等 turn/start 或 TTL。
 *
 * 旧实现按「不在本调用进入时的快照里」删除 → 同批兄弟在本调用执行期间新起的
 * 合法 run 也被删掉（C2 实测：A 仍在跑，B 失败回滚后计数归零 → fail-open）。
 * 现在只删 owner === 本次调用 token 的 run；owner 由 AsyncLocalStorage 精确判定，
 * 无法归因（null）的 run 也不删。
 * @param {string} key
 * @param {string} token 本次调用的归属 token
 * @returns {number} 被撤销的 run 数
 */
function rollbackCallSpawns(key, token) {
  // W2-F-07：runningByParent 的 owner 归因回滚由 run-registry 统一实现。
  const rolledBack = registry.rollbackCallSpawns(key, token)
  // W2-F-10：live 表与 runningByParent 同一 owner 口径，必须同步撤销本次调用起的记录。
  const live = liveChildRunsByParent.get(key)
  if (live !== undefined) {
    for (const [runKey, entry] of live) {
      if (entry?.owner === token) live.delete(runKey)
    }
    if (live.size === 0) liveChildRunsByParent.delete(key)
  }
  return rolledBack
}

/**
 * subagent/end：按 runKey 精确对账（与 gate.mjs 同构）；重复 end 幂等。
 *
 * 有 runId → 精确删除 `r:<runId>`，重复/迟到 end 都是 no-op，不会把别的 run 抵消掉。
 * 无 runId → 先按 `i:<id>` 找；仍找不到则退化为「结束最早开始的那一路」，
 * 保住无 runId 环境（旧宿主 / 测试替身）下的串行语义。
 * @param {object} info
 */
function endRun(info) {
  const key = parentKeyOf(info)
  if (key === undefined) return
  // W2-F-07：run 表按 runKey 精确对账（重复 end 幂等）由 run-registry 统一实现。
  registry.recordEnd(key, info)
  pruneExpiredLiveChildren(key)
  deleteRunFromBucket(liveChildRunsByParent.get(key), info)
  if (liveChildRunsByParent.get(key)?.size === 0) liveChildRunsByParent.delete(key)
}

/**
 * 按 runKey 从一张 run 表里精确删除一次 end 对应的记录（V-ORCH ② 抽出共用）。
 *
 * 规则与旧 endRun 完全一致（不改既有语义）：
 *   · 有 runId → 精确删除 `r:<runId>`（重复/迟到 end 幂等）；
 *   · 无 runId → 先按 `i:<id>`；仍找不到则退化为「结束最早开始的那一路」，
 *     保住无 runId 环境（旧宿主 / 测试替身）下的串行语义。
 * @param {Map<string, {startedAt: number}> | undefined} bucket
 * @param {object} info subagent/end 事件载荷
 */
function deleteRunFromBucket(bucket, info) {
  if (bucket === undefined) return
  const runId = info?.runId
  if (typeof runId === 'string' && runId !== '') {
    bucket.delete('r:' + runId)
    return
  }
  const id = info?.id
  const matched = typeof id === 'string' && id !== '' && bucket.delete('i:' + id)
  if (matched) return
  let oldestKey
  let oldestAt = Number.POSITIVE_INFINITY
  for (const [candidateKey, entry] of bucket) {
    const startedAt = entry?.startedAt
    if (Number.isFinite(startedAt) && startedAt < oldestAt) {
      oldestAt = startedAt
      oldestKey = candidateKey
    }
  }
  if (oldestKey !== undefined) bucket.delete(oldestKey)
}

/** 清空全部状态（测试与卸载用）。**@internal 测试/诊断专用** */
export function resetTodoGateState() {
  todoSeenThisTurn = new Map()
  lastNoticeTurnBySession = new Map()
  registry.resetAll(true)
  warnedKeys = new Set()
  // V-ORCH（B2-2）：三张新表一并清空，避免跨测试/跨实例污染基线。
  todoSnapshotBySession = new Map()
  previousTurnSnapshotBySession = new Map()
  boardNoticeTurnBySession = new Map()
  boardCheckedTurnBySession = new Map()
  liveChildRunsByParent = new Map()
  // R2：callSeq 不归零（run-registry 内部保存）——旧调用的 finally 可能迟到。
}

/**
 * 读取某会话**当前已提交**的面板快照（V-ORCH ① 的基线；测试与诊断用）。
 *
 * 注意它读的是本闸的模块表（由 session/event 驱动），不是官方投影 ——
 * 两者在正常情况下同值，差异只在「投影服务不可用」的降级场景。
 * **@internal 测试/诊断专用**（生产 0 引用）。
 * @param {object|string} target session/agent 或 sessionKey
 * @returns {Array<{content: string, status: string}> | undefined}
 */
export function todoSnapshotOf(target) {
  const key = typeof target === 'string' ? target : sessionKeyOf(target)
  if (key === undefined) return undefined
  return todoSnapshotBySession.get(key)
}

/**
 * 读取跨轮存活的子会话 id 列表（V-ORCH ② 的判定输入；生产内部调用 + 测试诊断共用）。
 * @param {object|string} target session/agent 或 sessionKey
 * @returns {string[]}
 */
export function liveChildIds(target) {
  const key = typeof target === 'string' ? target : sessionKeyOf(target)
  if (key === undefined) return []
  const bucket = pruneExpiredLiveChildren(key)
  if (bucket === undefined) return []
  const out = []
  for (const entry of bucket.values()) {
    if (typeof entry?.childId === 'string' && entry.childId !== '') out.push(entry.childId)
  }
  return out
}

/**
 * 查询某 session 本轮是否已建立有效进度面板（测试与诊断用）。
 * **@internal 测试/诊断专用**（生产 0 引用）。
 * @param {object|string} target session/agent 或 sessionKey
 * @returns {boolean}
 */
export function hasTodoThisTurn(target) {
  const key = typeof target === 'string' ? target : sessionKeyOf(target)
  return key !== undefined && todoSeenThisTurn.get(key) === true
}

/**
 * 直接设置"本轮已写 todo"状态（供测试使用；生产由 session/event 驱动）。
 * **@internal 测试/诊断专用**（生产 0 引用）。
 * @param {object|string} target
 * @param {boolean} value
 */
export function setTodoSeen(target, value) {
  const key = typeof target === 'string' ? target : sessionKeyOf(target)
  if (key === undefined) return
  if (value) rememberSessionEntry(todoSeenThisTurn, key, true) // W2-F-12：同样受容量上限约束
  else todoSeenThisTurn.delete(key)
}

/**
 * 读取某 parentSession 本轮的**在途派发数**（测试与诊断用）。
 *
 * 在途 = 本轮已 emit start 且尚未 end 的 run（A-01/A-02：只算当前 turn、TTL 回收）
 *      + 已进入 tools/execute 但尚未返回、start 还没 emit 的派发（B1-P0-1）。
 *
 * 第二项是本轮修复的关键：真实时序下第 2 路进入判定时，第 1 路的 start 还在
 * resolveDirectory/materialize 的 await 链里 —— 不把它算进来，两道闸都会放行。
 * @param {object|string} target
 * @returns {number}
 */
export function runningCount(target) {
  const key = typeof target === 'string' ? target : sessionKeyOf(target)
  if (key === undefined) return 0
  return registry.runningCount(key)
}

/**
 * 读取某 parentSession 当前「已进入 tools/execute、尚未返回」的派发数（测试与诊断用）。
 *
 * 单独暴露它，是为了让测试能证明「在途占位的写入与 finally 释放」真的发生了
 * （runningCount 是两者之和，无法区分）。
 * @param {object|string} target
 * @returns {number}
 */
export function pendingDispatchCount(target) {
  const key = typeof target === 'string' ? target : sessionKeyOf(target)
  if (key === undefined) return 0
  return registry.pruneExpiredCalls(key)
}

/**
 * 安装进度面板硬闸。
 *
 * @param ctx cordis context
 * @param {{
 *   enabled?: boolean,
 *   staleRunMs?: number,
 *   runTtlMs?: number,
 *   sanityCap?: number,
 *   now?: () => number,
 * }} [options]
 *   enabled：false 时完全不跟踪、不拦截（测试用）。
 *   staleRunMs：孤儿 start 的存活上限，默认 30 分钟（与 gate.mjs 同名同默认）；
 *     runTtlMs 是等价别名，保留兼容早期探针。
 *   sanityCap：本轮在跑数逃生阀，超过即判 end 大面积丢失并降级放行，默认 32。
 *   now：可注入时钟（测试用）。
 * @returns {() => void} 卸载函数（调用方必须接线到 ctx.effect，见 R2-04 教训）
 */
/** 解析 installTodoGate 选项（原 install 头部逐字搬迁）。 */
function applyTodoGateOptions(options) {
  const enabled = options?.enabled !== false
  // 选项（非法值一律回落默认，避免把闸配成"永不拦"或"永远拦"；与 gate.mjs 同口径）
  const rawStale = Number(options?.staleRunMs ?? options?.runTtlMs)
  staleRunMs = Number.isFinite(rawStale) && rawStale > 0 ? rawStale : DEFAULT_STALE_RUN_MS
  sanityCap = Number.isFinite(options?.sanityCap) && options.sanityCap >= 1 ? options.sanityCap : DEFAULT_SANITY_CAP
  clock = typeof options?.now === 'function' ? options.now : () => Date.now()
  return enabled
}

/** 监听器卸载句柄收集器（与 gate.mjs / stuck.mjs 同款）。 */
function createTodoDisposerBag(ctx) {
  const disposers = []
  const listen = (event, listener) => {
    const off = ctx.on(event, listener)
    if (typeof off === 'function') disposers.push(off)
  }
  return { disposers, listen }
}

function makeTodoSessionHandler(enabled) {
  return (session, event) => {
    if (!enabled) return
    try {
      const key = sessionKeyOf(session)
      if (key === undefined) return
      // 先进入新轮：轮次 +1，并清掉上一轮遗留的运行记录（A-01/A-02）。
      if (event?.type === 'turn/start') beginNewTurn(key, event)
      if (event?.type === 'todo/write') {
        // E-02/A-04：占位 / 空面板不算「已建面板」，并把本轮状态重置为无面板。
        const written = event?.data?.todos
        if (isValidTodoPanel(written)) rememberSessionEntry(todoSeenThisTurn, key, true) // W2-F-12
        else todoSeenThisTurn.delete(key)
        // ── V-ORCH ①：记录**已提交**的面板作为下一份「上一快照」 ──
        //
        // 只在这里（session/event）更新，不在 tools/execute 里更新 —— 这是本闸
        // 「上一快照」存储位置的核心论证：session/event 只在事件**真正 append**
        // 之后才到，所以被拦下的写入永远不会污染基线；而 tools/execute 的拦截器
        // 是判定点，若在那里更新，一次被拒的写入也会推进基线（自证放行）。
        if (Array.isArray(written)) {
          rememberSessionEntry(todoSnapshotBySession, key, written.map((item) => ( // W2-F-12
            item !== null && typeof item === 'object'
              ? { content: String(item.content ?? ''), status: String(item.status ?? '') }
              : { content: '', status: '' }
          )))
        }
      } else if (event?.type === 'turn/start') {
        // 官方投影在 turn/start 时把 todos 置 null → 本闸同步重置
        todoSeenThisTurn.delete(key)
      }
    } catch { /* 状态跟踪失败不影响主流程 */ }
    }
}

function makeTodoStartHandler(enabled) {
  return (info) => {
    if (!enabled) return
    try { startRun(info) } catch { /* 生命周期统计失败不影响主流程 */ }
    }
}

function makeTodoEndHandler(enabled) {
  return (info) => {
    if (!enabled) return
    try { endRun(info) } catch { /* 同上 */ }
    }
}

function makeTodoDelegationGuard(ctx, enabled) {
  return async (exec, next) => {
    if (!enabled) return next()
    if (!isDelegationName(exec?.name)) return next()

    const agent = exec?.agent
    if (agent === null || typeof agent !== 'object') return next()

    let verdict
    let key
    // A-08 纪律（与 gate.mjs / dispatch-gate.mjs 同款）：会话标识读取与关态旁路的
    // next() 必须在判定 try 之外 —— 下游同步抛错若被判定 catch 吞掉，继续走判定 /
    // 占位会对 next() 二次调用（"next() called multiple times"，dispatch-gate 实测教训）。
    try {
      key = sessionKeyOf(agent)
    } catch (error) {
      try {
        ctx.logger?.warn?.('[team-preflight] todo gate check failed:', error?.message ?? error)
      } catch { /* logger 不可用也不影响放行 */ }
      return next()
    }
    if (key === undefined) return next()

    // 【1.3.0-dev 并发判断会话级开关】关态旁路：会话键取得之后、硬闸判定链之前。
    // 关态 = 本会话不启用判断层 → 进度硬闸不拦截，直接放行；状态跟踪监听器
    // （session/event 的 todo 状态 / 轮次 / run 记录）照常运转 —— 只旁路拦截判定，
    // 不旁路状态收集（关闸不关账，与 enabled:false 同族纪律）。
    // flowEnabledOf 内部已吞掉一切读取异常并折回模块默认（关）；这里再包一层兜底，
    // 任何读取异常一律按默认关处理 = 旁路。next() 放在 try 之外（见上方 A-08 纪律）。
    let flowOff = false
    try { flowOff = flowEnabledOf(ctx, key) === false } catch { flowOff = true }
    if (flowOff) return next()

    try {
      if (todoSeenThisTurn.get(key) === true) {
        // 本轮已有有效进度面板 → 放行
        verdict = { block: false }
      } else if (isConcurrencyConfirmed(key) === true || concurrencyGateUnavailable(key) === true) {
        // 用户已通过确认卡授权并发 → 本闸放行（与 gate.mjs 的 isConfirmed 语义对齐）
        // 未就绪（unavailable）时也放行：拿不到确认状态不该由本闸代替 gate 做否决
        verdict = { block: false }
      } else if (runningCount(key) >= 1) {
        // 本轮无有效 todo + 本轮已有子代理在跑 = 真并发 → 拦
        const running = runningCount(key)
        if (running > sanityCap) {
          // 逃生阀：一轮内不可能真有这么多并发，判为 end 大面积丢失的残留（与 gate.mjs 同口径）。
          warnOnce(ctx, 'sanity:' + key,
            'todo gate: 本轮在跑数 ' + running + ' 超过上限 ' + sanityCap
            + '，判为 end 丢失残留，本次降级放行（C3-01 逃生阀）')
          verdict = { block: false }
        } else {
          verdict = { block: true, running }
        }
      } else {
        // 单路派发：不拦（允许"先派一个探索、再规划"）
        verdict = { block: false }
      }
    } catch (error) {
      try {
        ctx.logger?.warn?.('[team-preflight] todo gate check failed:', error?.message ?? error)
      } catch { /* logger 不可用也不影响放行 */ }
      verdict = { block: false }
    }

    if (verdict.block) {
      // ── X10 修法二：文案防污染 ──
      //
      // 用户实测（6 路并发审计）：旧文案只说「建任务列表」，主 agent 便把 21 个
      // 共享任务的 subject 整个抄进 todo（22 项）——「本轮计划」全是子代理的活，
      // 面板对用户完全失去可读性。todo 的语义边界必须写进文案：
      //   · todo_write = 主会话自己的步骤（面板「本轮计划」节）
      //   · team_task_create = 子代理的活（面板「共享任务」节，子代理自己 claim）
      // 同时保留旧文案的全部锚点（todo_write / 不是二选一 / 单路派发不受本闸影响 /
      // 至少 2 条 / in_progress），已有测试与变异用例不得倒退。
      throw new Error(
        '并发派发被拦下：本轮还没有建立有效的进度面板。'
        + `检测到本轮已有 ${verdict.running} 路派发在进行中（已启动的子代理 + 正在启动的派发），用户看不到它们的进度。\n`
        + '请先调用 todo_write 建立任务列表（至少 2 条，且至少 1 条状态为 in_progress），再继续派发。\n'
        + '注意：todo_write 与 team_task_* 不是二选一——'
        + 'team_task_* 给子代理之间调度用，todo_write 才是给用户看的进度面板。\n'
        + 'todo_write 只记录主会话自己要做的步骤（如「派发 N 路审计」「回收验收各工位报告」「整合仲裁结论」）。\n'
        + '不要把子代理的任务清单复制进 todo —— 子代理的工作用 team_task_create 记录，由子代理自己 claim。\n'
        + '面板三节各司其职：当前派遣看子代理、共享任务看任务板、本轮计划看主会话自己的步骤。\n'
        + '同一轮内的首次派发（单路派发不受本闸影响）；从第 2 路起才要求进度面板。\n'
        + '本闸只统计本轮（同一轮 turn 内 start 或正在启动）的并发：上一轮的遗留子代理不计入本轮；'
        + '单个 run 超时（end 丢失）后会被自动回收，无需重启。',
      )
    }

    // ── 3b. 放行后：先占位（B1-P0-1），再进工具体；失败只回滚自己起的 run（B1-P1-2）──
    //
    // 占位必须与判定同一个同步段（中间不能有 await），否则同批两路仍会先判定后占位。
    if (key === undefined) return next()
    const call = beginCall(key)
    try {
      // B1-P1-2：工具体（含它 emit 的 subagent/start）跑在本次调用自己的异步上下文里，
      // start 监听器据此精确归因 owner → 兄弟的 run 不可能被失败一路误删。
      return await callContext.run(call, () => next())
    } catch (error) {
      // 宿主 rollbackUnpublished 路径会 emit start 但不补发 end：本次调用 emit 过的
      // run 随失败一起留下 → 立刻撤销（精确到 owner，不会再伤到同批兄弟）。
      try {
        const rolledBack = rollbackCallSpawns(key, call.token)
        if (rolledBack > 0) {
          warnOnce(ctx, 'rollback:' + key,
            'todo gate: 本次派发失败，撤销了本次调用自己起的 ' + rolledBack
            + ' 个 run 记录（宿主 rollbackUnpublished 不补发 end，C3-01）')
        }
      } catch { /* 兜底失败不改变原始错误 */ }
      throw error
    } finally {
      // 成功 / 抛错 / 被拒都要释放占位，否则一次失败就会把本会话永久锁死。
      endCall(key, call.token)
    }
    }
}

function makeTodoWriteGuard(ctx, enabled) {
  return async (exec, next) => {
    if (!enabled) return next()
    if (exec?.name !== TODO_WRITE_TOOL) return next()

    const agent = exec?.agent
    if (agent === null || typeof agent !== 'object') return next()
    const session = agent?.session
    const key = sessionKeyOf(agent)
    if (key === undefined) return next()

    let blockError
    try {
      blockError = evaluateTodoWriteCall(ctx, key, session, agent, exec?.arguments)
    } catch (error) {
      // 判定自身出错 → fail-open（宁可少拦，绝不把插件变成故障源）。
      try {
        ctx.logger?.warn?.('[team-preflight] todo gate: V-ORCH check failed:', error?.message ?? error)
      } catch { /* logger 不可用也不影响放行 */ }
      blockError = undefined
    }
    if (blockError !== undefined) throw blockError
    return next()
    }
}

function makeTodoOwnerBackfillGuard(ctx, enabled) {
  return async (exec, next) => {
    if (!enabled) return next()
    if (exec?.name !== TEAM_TASK_UPDATE_TOOL) return next()
    let outcome
    try {
      outcome = await applyCompleteOwnerBackfill(ctx, exec)
    } catch (error) {
      try {
        ctx.logger?.warn?.('[team-preflight] todo gate: task owner backfill failed:', error?.message ?? error)
      } catch { /* logger 不可用也不影响放行 */ }
      outcome = { handled: false }
    }
    // handled=true：我们在降级路径里自行完成了 complete，直接给出工具输出值。
    if (outcome !== null && typeof outcome === 'object' && outcome.handled === true) {
      return { value: outcome.value }
    }
    return next()
    }
}

function makeTodoPostExecuteNotice(ctx, enabled) {
  return async (exec, result, next) => {
    const downstream = await next()
    if (!enabled) return downstream
    if (!isDelegationName(exec?.name)) return downstream

    try {
      const agent = exec?.agent
      const key = sessionKeyOf(agent)
      if (key === undefined) return downstream
      if (todoSeenThisTurn.get(key) === true) return downstream
      // 只在该次委派成功时提醒（失败/被拒不提醒，避免噪音）。
      //
      // t4 F7（t3 报）：旧实现读 downstream?.isError —— 但 PostToolDecision 上**没有** isError
      // 字段，isError 在 ToolExecutionResult（post-execute 监听器第二参 result）上；本监听器签名是
      // (exec, result, next)，next() 返回的 downstream 才是 PostToolDecision（只有 kind / additionalContexts）。
      // 旧判定恒为 false → 失败委派照样注入「建进度面板」提醒，且把 (session,turn) 写进下面的
      // 去重表，同轮后续真正成功的委派反被去重吞掉（notice.mjs 在失败分支专门回滚去重，本闸没有）。
      // 现对齐 notice.mjs 的三来源判定（result.isError / result.error / downstream.kind==='block'）。
      const failed = result?.isError === true
        || result?.error !== undefined
        || downstream?.kind === 'block'
      // 失败直接返回；此判断在写去重表之前，天然不会污染去重（失败不占用本轮的提醒名额）。
      if (failed) return downstream

      // A-03：同一批 N 路派发会触发 N 次 post-execute；(sessionKey, turn) 去重后只提醒一次。
      const turn = currentTurnOf(key)
      if (lastNoticeTurnBySession.get(key) === turn) return downstream
      rememberSessionEntry(lastNoticeTurnBySession, key, turn) // W2-F-12

      return {
        ...downstream,
        additionalContexts: [
          ...(downstream.additionalContexts ?? []),
          // 完整 user 消息（id / role / source.kind 齐备）—— 裸对象会让宿主
          // 写出非法 user/message，整份会话历史从此加载失败（FIX6-MSGID）。
          // 文案已自带 <system-reminder> 包裹，故用 makeRawSnapshotMessage 不再二次包裹。
          makeRawSnapshotMessage(
            [{
              type: 'text',
              text: '<system-reminder>\n'
                + '本轮尚未建立进度面板：用户看不到子代理的进度。\n'
                + '请立即调用 todo_write 建立任务列表（至少 2 条，且至少 1 条状态为 in_progress），并在每个子代理结束时更新对应条目状态。\n'
                + 'todo_write 只记录主会话自己要做的步骤（如「派发 N 路审计」「回收验收各工位报告」「整合仲裁结论」）；'
                + '子代理的工作用 team_task_create 记录，不要把子代理的任务清单复制进 todo。\n'
                + '（team_task_* 是子代理之间的调度板，不是给用户看的进度面板。）\n'
                + '</system-reminder>',
            }],
            { form: 'snapshot' },
          ),
        ],
      }
    } catch (error) {
      try {
        ctx.logger?.warn?.('[team-preflight] todo gate notice failed:', error?.message ?? error)
      } catch { /* ignore */ }
      return downstream
    }
    }
}

/** 卸载清理（必须接线，见 R2-04 教训）。 */
function makeTodoDispose(disposers) {
  return () => {
    for (const off of disposers.splice(0)) {
      try { off() } catch { /* 监听器已随 ctx 销毁时忽略 */ }
    }
    todoSeenThisTurn = new Map()
    lastNoticeTurnBySession = new Map()
    registry.resetAll(true)
    warnedKeys = new Set()
    // V-ORCH（B2-2）：三张新表一并清空（与 resetTodoGateState 同口径）。
    todoSnapshotBySession = new Map()
    previousTurnSnapshotBySession = new Map()
    boardNoticeTurnBySession = new Map()
    boardCheckedTurnBySession = new Map()
    liveChildRunsByParent = new Map()
    // R2：callSeq 不归零（run-registry 内部保存）——dispose 后旧调用可能仍在飞。
    // 注入的选项随本次 install 一起失效：否则卸载后 runningCount() 仍在用已卸载实例的假时钟。
    staleRunMs = DEFAULT_STALE_RUN_MS
    sanityCap = DEFAULT_SANITY_CAP
    clock = () => Date.now()
  }
}

/**
 * 安装进度面板硬闸（装配层：选项 → 监听器 → dispose；各监听器职责见下方 make* 工厂）。
 * @param ctx cordis context
 * @param {{ enabled?: boolean, staleRunMs?: number, runTtlMs?: number, sanityCap?: number, now?: () => number }} [options]
 * @returns {() => void} 卸载函数（调用方必须接线到 ctx.effect，见 R2-04 教训）
 */
export function installTodoGate(ctx, options = {}) {
  const enabled = applyTodoGateOptions(options)
  const { disposers, listen } = createTodoDisposerBag(ctx)

  // ── 1. 跟踪 todo/write 与 turn/start（状态唯一来源）──
  listen('session/event', makeTodoSessionHandler(enabled))
  // ── 2. 跟踪子代理生命周期（Map<runId> 对账，A-02/C3-02 同源思路）──
  listen('subagent/start', makeTodoStartHandler(enabled))
  listen('subagent/end', makeTodoEndHandler(enabled))
  // ── 3. 硬闸：本轮真并发 + 本轮无有效 todo → 拦 ──
  listen('tools/execute', makeTodoDelegationGuard(ctx, enabled))
  // ── 3c. V-ORCH todo_write 硬校验（注册顺序契约：必须在委派闸之后）──
  listen('tools/execute', makeTodoWriteGuard(ctx, enabled))
  // ── 3d. B2-2 补强：team_task_update 的 complete 无人认领 → 自动补记 owner ──
  listen('tools/execute', makeTodoOwnerBackfillGuard(ctx, enabled))
  // ── 4. 软提醒：委派结束后本轮仍无有效 todo → 注入 notice（同一轮只一次，A-03）──
  listen('tools/post-execute', makeTodoPostExecuteNotice(ctx, enabled))

  // ── 5. 卸载清理（必须接线，见 R2-04 教训）──
  return makeTodoDispose(disposers)
}

