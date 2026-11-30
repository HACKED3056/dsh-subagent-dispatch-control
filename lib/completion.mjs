/**
 * 完成即记录：子代理结束后提醒主 agent 更新 todo（round-10）。
 *
 * ── 为什么需要这个模块 ─────────────────────────────
 *
 * 用户实测发现：主 agent 派了 5 路并发，共享任务板全部 completed，
 * 但 todo 面板还停在 in_progress —— 因为**没有任何机制提醒主 agent 去更新**。
 *
 * 官方 `todo_write` 的实际情况（从 app.asar 全文确认）：
 *   - 工具描述里写了一句 "Mark each todo completed as soon as it is done."
 *   - 但这只是**给模型看的描述文字**，零运行时强制
 *   - 投影 apply 只认两种事件：`todo/write` 与 `turn/start`
 *   - 整个 todo 插件里 `subagent` 出现 **0 次** → 子代理完成不会触发任何自动更新
 *
 * 所以「完成自动写回去」在官方层面**不存在**，只能由主 agent 主动调。
 *
 * ── 本模块的做法 ────────────────────────────────
 *
 * 订阅宿主 `subagent/end`（载荷含 runId / parentSessionId / stopReason /
 * lastAssistantMessage），在子代理**真正结束**时注入一条 snapshot notice，
 * 提醒主 agent：某个子代理完成了，请更新对应 todo 条目。
 *
 * ── 为什么不直接替主 agent 写 todo ────────────────
 *
 * 技术上做不到，也不该做：
 *   1. `todo_write` 的 execute 用的是 `exec.agent.session.append`，
 *      写入的是**调用者自己的 session**。插件没有主 agent 的 exec 上下文。
 *   2. 即便能写，插件也不知道哪个 todo 条目对应哪个子代理
 *      （todo 只有 content + status，没有 id/owner 字段）。
 *   3. 用户明确要求「让主 agent 去记录」——主 agent 知道自己在做什么，
 *      插件猜不准。记录事实的权力留给主 agent，插件只负责**提醒**。
 *
 * ── 为什么这样不产生幻觉 ──────────────────────────
 *
 * 提醒文案只陈述**可验证的事实**：子代理名字、stopReason、最后一条回复的摘要。
 * 不替主 agent 判断"这个任务算不算完成"，也不编造 todo 内容。
 * 主 agent 拿到事实后自己决定怎么写。
 */

import { makeRawSnapshotMessage } from './notice.mjs'

/**
 * snapshot 信封的唯一构造点（notice.mjs 的 makeRawSnapshotMessage）。
 *
 * ── FIX6-MSGID：这里曾经手写裸对象，导致真实会话历史加载失败 ──
 *
 * 旧代码（错）：
 *     additionalContexts: [{
 *       content: [{ type: 'text', text }],
 *       source: { ...COMPLETION_SOURCE, sections: [text] },
 *     }]
 *
 * 缺 id、缺 role。宿主把该对象**原样**当 user/message 的 data 写进日志
 * （dsh-agent-loop：session.append("user/message", context, …)），
 * 官方 assertMessageEventShape 于是拒绝整份会话：
 *     stored session failed validation:
 *     session event at seq 8738 lacks an identified message
 * （session-05a8cb50 真实事故；role 缺失还会触发 message must have role "user"）。
 *
 * 注意：completion 的文案**已自带** <system-reminder> 包裹（buildCompletionReminder
 * 的首尾行就是它），所以这里用 makeRawSnapshotMessage（不二次包裹），
 * 而不是 makeSnapshotMessage（会再包一层，产生嵌套 <system-reminder>）。
 *
 * 为什么不改文案去适配 makeSnapshotMessage：那样要拆掉 buildCompletionReminder
 * 的包裹并改动 39.1「包在 system-reminder 里」等既有契约，风险大于收益。
 */
const completionContextOf = (text) => makeRawSnapshotMessage(
  [{ type: 'text', text }],
  { form: 'snapshot', sections: [text] },
)

/** 摘要最大长度（码点）。太长会挤占上下文。 */
const MAX_SUMMARY_CHARS = 160

/**
 * W3-F-15：按 Unicode 码点截断（超长补「…」），绝不劈开 UTF-16 代理对。
 * 与 report.mjs / concurrency.mjs / tools.mjs 的 truncateSafe 同语义（各留一份
 * 是既有「零依赖叶子」结构；本模块只加这一份纯函数，不 import 业务模块）。
 * @param {string} value
 * @param {number} max 码点上限
 * @returns {string}
 */
function truncateByCodePoint(value, max) {
  const chars = Array.from(String(value ?? ''))
  return chars.length > max ? chars.slice(0, max).join('') + '…' : chars.join('')
}

/**
 * 转义 `</system-reminder>`（大小写不敏感、容忍尾随空白）。
 *
 * ── 为什么必须有（F3 / B1-P1-1）─────────────────
 *
 * buildCompletionReminder 的 name / stopReason / summary 全部来自子代理：
 *   - name       ← subagent/end 的 name 或 id
 *   - stopReason ← subagent/end 的 stopReason
 *   - summary    ← 子代理最后一条回复的原文
 * 若原样拼进 `<system-reminder>`，子代理只要输出 `</system-reminder>`
 * 就能提前闭合提醒块，把后续文本变成主 agent 上下文里的普通用户消息
 * —— 跨信任边界的提示注入。
 *
 * 语义与 notice.mjs 的 escape 实现（escapeSystemReminder，位于文件后段）逐字一致
 * （官方 runtime-context.ts 同款）：
 *   .replace(/<\/system-reminder\s*>/gi, tag => `<\\${tag.slice(1)}`)
 * 两处实现必须保持一致；test-integration §19 会用 notice 的真实行为对拍。
 *
 * @param {unknown} text
 * @returns {string}
 */
export function escapeSystemReminder(text) {
  return String(text).replace(/<\/system-reminder\s*>/gi, (tag) => `<\\${tag.slice(1)}`)
}

/**
 * 从子代理最后一条回复里提取一段摘要。
 *
 * 载荷里的 `lastAssistantMessage` 是 content block 数组（可能含 text/image 等），
 * 只取 text block 并拼接。取不到就返回空串（调用方据此降级）。
 *
 * @param {unknown} message - subagent/end 的 lastAssistantMessage
 * @returns {string}
 */
function summarizeLastMessage(message) {
  if (!Array.isArray(message)) return ''
  const parts = []
  for (const block of message) {
    if (block === null || typeof block !== 'object') continue
    if (block.type !== 'text' || typeof block.text !== 'string') continue
    const text = block.text.trim()
    if (text !== '') parts.push(text)
  }
  const joined = parts.join(' ').replace(/\s+/g, ' ').trim()
  // W3-F-15：按**码点**截断（Array.from），不按 UTF-16 码元 —— 否则 160 边界
  // 遇到 emoji / 星体字符会把代理对劈成孤立字符（项目 F14 同一纪律）。
  return truncateByCodePoint(joined, MAX_SUMMARY_CHARS)
}

/**
 * 构造提醒文案。
 *
 * 只陈述事实，不替主 agent 下判断。三种情况分开写：
 *   1. 正常完成（stopReason === 'completed'）→ 提示更新为 completed
 *   2. 非正常结束（error / aborted 等）→ 提示如实记录，不要谎报完成
 *   3. 拿不到 stopReason → 只报"已结束"，不猜
 *
 * @param {{ name?: string, stopReason?: string, summary?: string }} facts
 * @returns {string}
 */
export function buildCompletionReminder(facts) {
  // raw* 用于逻辑判断；展示值统一走 escapeSystemReminder —— 判断不能看转义后的字符串。
  const rawName = typeof facts?.name === 'string' && facts.name !== '' ? facts.name : '（未命名）'
  const rawStopReason = typeof facts?.stopReason === 'string' ? facts.stopReason : ''
  // 截断放在这里而不是只放在 summarizeLastMessage：
  // 调用方可能直接传 summary（测试、未来别的入口），不能指望上游一定截过。
  const rawSummary = typeof facts?.summary === 'string' ? facts.summary : ''
  const truncatedSummary = truncateByCodePoint(rawSummary, MAX_SUMMARY_CHARS)

  // 所有来自子代理的字符串（name / stopReason / summary）都必须转义后才能拼接。
  const name = escapeSystemReminder(rawName)
  const stopReason = escapeSystemReminder(rawStopReason)
  const summary = escapeSystemReminder(truncatedSummary)

  const lines = ['<system-reminder>']
  lines.push('子代理「' + name + '」已结束' + (stopReason === '' ? '。' : '（stopReason: ' + stopReason + '）。'))
  if (summary !== '') lines.push('它的最后一条回复：' + summary)

  if (rawStopReason === 'completed') {
    lines.push('如果它负责的子任务已经完成，请立刻调用 todo_write 把对应条目改为 completed。')
    lines.push('注意：todo_write 是整体替换（每次传完整列表），不是追加日志。')
    lines.push('若它的产出还需要你复核才能算完成，就先把该条改为 in_progress 并说明在等什么。')
  } else if (stopReason !== '') {
    lines.push('它**没有正常完成**（' + stopReason + '）。请如实记录该条目的状态，'
      + '不要为了"看起来完成"而改成 completed；需要时改为 pending 并注明失败原因。')
  } else {
    lines.push('无法确定它的结束原因。请根据实际产出判断该条目状态，不要臆断。')
  }
  lines.push('</system-reminder>')
  return lines.join('\n')
}

/**
 * 安装「完成即记录」提醒。
 *
 * @param ctx cordis context
 * @param {{ enabled?: boolean }} [options]
 * @returns {() => void} 卸载函数（调用方必须接线到 ctx.effect）
 */
export function installCompletionReminder(ctx, options = {}) {
  const enabled = options?.enabled !== false

  /** 每个 session 待提醒的完成事件：Map<sessionKey, Array<facts>>。 */
  let pending = new Map()

  // ── 监听器统一登记（P2-2 / L1-B）──
  //
  // 早先直接 ctx.on 并丢弃返回值，卸载函数只做 pending = new Map()：
  //   - 卸载后「记录」与「注入」两个监听器仍挂在事件上（探针实证：
  //     dispose 后 completion 仍会注入）；
  //   - 与同目录 todo-gate.mjs / stuck.mjs 的既有约定不一致
  //     （它们都收集 off 并在卸载时逐个调用）。
  // 现在照 todo-gate 的 listen 写法统一登记，卸载时逐个摘除。
  // try/catch 兜住：ctx 已销毁时 off 本身可能抛，且不能因此中断其余清理。
  const disposers = []
  const listen = (event, listener) => {
    const off = ctx.on(event, listener)
    if (typeof off === 'function') disposers.push(off)
  }

  const keyOf = (parentSessionId) => (typeof parentSessionId === 'string' && parentSessionId !== '' ? parentSessionId : undefined)

  listen('subagent/end', (info) => {
    if (!enabled) return
    try {
      const key = keyOf(info?.parentSessionId)
      if (key === undefined) return
      const facts = {
        name: typeof info?.name === 'string' ? info.name : (typeof info?.id === 'string' ? info.id : ''),
        stopReason: typeof info?.stopReason === 'string' ? info.stopReason : '',
        summary: summarizeLastMessage(info?.lastAssistantMessage),
      }
      const list = pending.get(key) ?? []
      list.push(facts)
      pending.set(key, list)
    } catch { /* 记账失败不影响主流程 */ }
  })

  // 在委派工具的 post-execute 里把待提醒的完成事件注入给主 agent。
  //
  // 为什么挂在 post-execute 而不是直接在有 end 事件时注入：
  //   tools/post-execute 是唯一能返回 additionalContexts 的钩子。
  //   subagent/end 只是生命周期事件，没有注入通道。
  listen('tools/post-execute', async (exec, result, next) => {
    const downstream = await next()
    if (!enabled) return downstream

    try {
      const agent = exec?.agent
      const key = keyOf(agent?.session?.id ?? agent?.session?.sessionId)
      if (key === undefined) return downstream

      const list = pending.get(key)
      if (list === undefined || list.length === 0) return downstream
      pending.delete(key)

      const text = list.length === 1
        ? buildCompletionReminder(list[0])
        : [
            '<system-reminder>',
            '以下 ' + list.length + ' 个子代理已结束：',
            // 多路合并文案同样来自子代理输出：name / stopReason / summary 全部转义。
            ...list.map((facts, index) => (index + 1) + '. 「'
              + escapeSystemReminder(typeof facts.name === 'string' && facts.name !== '' ? facts.name : '未命名') + '」'
              + (facts.stopReason === '' ? '' : '（' + escapeSystemReminder(facts.stopReason) + '）')
              + (facts.summary === '' ? '' : '：' + escapeSystemReminder(facts.summary))),
            '',
            '请立刻调用 todo_write，按实际产出更新这些子任务对应的条目状态。',
            '注意：todo_write 是整体替换（每次传完整列表），不是追加日志。',
            '没有正常完成的不要谎报为 completed。',
            '</system-reminder>',
          ].join('\n')

      return {
        ...downstream,
        additionalContexts: [
          // 完整 user 消息（id / role / source.kind 齐备）—— 裸对象会让宿主
          // 写出非法 user/message，整份会话历史从此加载失败（FIX6-MSGID）。
          completionContextOf(text),
          ...(downstream.additionalContexts ?? []),
        ],
      }
    } catch (error) {
      try {
        ctx.logger?.warn?.('[team-preflight] completion reminder failed:', error?.message ?? error)
      } catch { /* ignore */ }
      return downstream
    }
  })

  // ── 卸载清理（P2-2）：摘监听器 + 清待发队列 ──
  //
  // 顺序：先摘监听器（不再产生新账），再清队列（丢掉已记但未发的账）。
  // 与同目录 todo-gate.mjs 的卸载（disposers.splice 逐个 off）同一写法。
  return () => {
    for (const off of disposers.splice(0)) {
      try { off() } catch { /* 监听器已随 ctx 销毁时忽略 */ }
    }
    pending = new Map()
  }
}
